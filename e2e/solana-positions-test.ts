// The Solana position bot (src/app/solana-positions.ts) end to end against the real programs of Orca and Raydium in
// LiteSVM, with the app's own wallet and RPC code: open with one token, rebalance after the price left the range
// (Orca keeps the NFT, Raydium opens a new one), compound, increase, decrease, exit; a crash mid-rebalance whose
// transaction the node has forgotten; a lagging node; a pool Raydium switched off; finding the positions again.
// The bot's own accounting is checked to the unit: what it keeps as its rest is exactly what is in the wallet beyond
// the user's own money.
// Before: NODE_USE_ENV_PROXY=1 npx tsx e2e/solana-artefakte.ts
import assert from 'node:assert/strict';
import { DEFAULT_WAIT_SECONDS, SolanaPositions, type SolanaSlot } from '../src/app/solana-positions.ts';
import { finalResult } from '../src/pnl.ts';
import type { SolanaSwapPlan } from '../src/app/solana-swap.ts';
import { type SolanaHolding, type SolanaTokenInfo, SolanaWallet } from '../src/app/solana-wallet.ts';
import type { PostFn } from '../src/http.ts';
import type { ClmmPool } from '../src/solana/clmm.ts';
import { priceOfSqrt, sqrtPriceAtTick, tickArrayStart } from '../src/solana/clmm-math.ts';
import { type SolanaKeypair, newSolanaKeypair } from '../src/solana/keys.ts';
import {
  NATIVE_SOL,
  TOKEN_2022_PROGRAM,
  USDC_MINT,
  WSOL_MINT,
  associatedTokenAddress,
  closeTokenAccount,
  createAssociatedTokenAccountIdempotent,
  setComputeUnitLimit,
  syncNative,
  transferSol,
} from '../src/solana/programs.ts';
import { RAYDIUM_TICKS_PER_ARRAY, parseRaydiumPool, parseRaydiumPosition, raydiumPositionAddress, raydiumTickArrayAddress } from '../src/solana/raydium-clmm.ts';
import { SolanaRpc, sendAndConfirm } from '../src/solana/rpc.ts';
import { compileLegacyMessage, parseTransaction, transactionId, unsignedTransaction } from '../src/solana/tx.ts';
import { orcaPositionAddress, parseOrcaPool, parseOrcaPosition } from '../src/solana/whirlpool.ts';
import { useDelay } from '../src/timers.ts';
import { poolSwap, swapStops } from './solana-swaps.ts';
import { METEORA_TEST_PAIRS, SOLANA_PROGRAMS, SvmChain, TEST_POOLS } from './solana-svm.ts';

let passed = 0;
function ok(name: string): void {
  passed++;
  console.log(`✔ ${name}`);
}

const chain = new SvmChain(SOLANA_PROGRAMS);
// the bot waits for confirmations with the app's timer: here at once (the chain confirms each send immediately)
useDelay(() => new Promise((resolve) => setImmediate(resolve)));
const clock = { now: chain.time * 1000 };
function advance(ms: number): void {
  clock.now += ms;
  chain.setTime(Math.floor(clock.now / 1000));
}

function readPool(address: string, dex: 'orca' | 'raydium'): ClmmPool {
  const data = chain.get(address)!.data;
  return dex === 'orca' ? parseOrcaPool(address, data) : parseRaydiumPool(dex, address, data);
}

const poolSolUsd = () => priceOfSqrt(readPool(TEST_POOLS.solUsdc.address, 'raydium').sqrtPrice, 9, 6);
const SOL_USD = poolSolUsd();
/** What SOL costs elsewhere: a scenario that moves its pool lets the market follow, else the bot waits for the two to agree. */
let solMarket = SOL_USD;

/** Jupiter's token list as the wallet sees it: prices of USDC and SOL (the bot derives the other side from the pool). */
const tokens = {
  // (Jupiter knows every token of this test and has checked it)
  unchecked: () => false,
  available: false,
  holdings: async () => [],
  known: () => undefined,
  remember: () => undefined,
  info: async (mints: string[]) =>
    new Map(
      mints.flatMap((mint): [string, SolanaTokenInfo][] => {
        const price = mint === USDC_MINT ? 1 : mint === WSOL_MINT ? solMarket : undefined;
        if (price === undefined) return [];
        const symbol = mint === USDC_MINT ? 'USDC' : 'SOL';
        return [[mint, { mint, symbol, decimals: mint === USDC_MINT ? 6 : 9, program: chain.get(mint)!.owner, usdPrice: price, verified: true } as SolanaTokenInfo]];
      }),
    ),
};

/**
 * Swaps for the bot directly in its pool (the app's trader asks Jupiter, Raydium and Relay; the bot only needs the
 * trader's interface: prepare, and swap that reports the signed transaction and what it brings before it goes out).
 */
function poolTrader(wallet: () => SolanaWallet, owner: SolanaKeypair, poolAddress: string, dex: 'orca' | 'raydium') {
  /** The pool a swap goes through: the bot's own, for SOL (the fees) one of the sold token with SOL. */
  const wayOf = (holding: SolanaHolding, out: string) => {
    const [sell, buy] = [holding.mint, out].map((mint) => (mint === NATIVE_SOL ? WSOL_MINT : mint)) as [string, string];
    const own = readPool(poolAddress, dex);
    const inOwn = [sell, buy].every((mint) => mint === own.mintA || mint === own.mintB);
    const via = inOwn ? { address: poolAddress, dex } : sell === USDC_MINT ? TEST_POOLS.solUsdc : TEST_POOLS.solQqqx;
    const pool = readPool(via.address, via.dex);
    assert.ok([sell, buy].every((mint) => mint === pool.mintA || mint === pool.mintB), 'ein Pool für den Tausch');
    return { sell, buy, pool };
  };
  return {
    // the bot compares every offer with the market price: here the price of the pool the swap goes through is the market
    prepare: async (holding: SolanaHolding, out: string, amount: bigint) => {
      const { sell, pool } = wayOf(holding, out);
      const price = (Number(pool.sqrtPrice) / 2 ** 64) ** 2;
      const outAmount = BigInt(Math.floor((sell === pool.mintA ? Number(amount) * price : Number(amount) / price) * 0.997));
      return { holding, out, amount, quotes: [{ outAmount }] } as unknown as SolanaSwapPlan;
    },
    swap: async (
      plan: SolanaSwapPlan,
      onStatus?: (text: string) => void,
      onSigned?: (sent: { signature: string; lastValidBlockHeight: number; received: bigint }) => void,
    ) => {
      const { holding, out, amount } = plan as unknown as { holding: SolanaHolding; out: string; amount: bigint };
      const { sell, buy, pool } = wayOf(holding, out);
      const programA = chain.get(pool.mintA)!.owner;
      const programB = chain.get(pool.mintB)!.owner;
      const address = owner.address;
      const wsol = associatedTokenAddress(address, WSOL_MINT);
      const solInvolved = sell === WSOL_MINT || buy === WSOL_MINT;
      const instructions = [
        setComputeUnitLimit(1_400_000),
        createAssociatedTokenAccountIdempotent(address, address, pool.mintA, programA),
        createAssociatedTokenAccountIdempotent(address, address, pool.mintB, programB),
        ...(sell === WSOL_MINT ? [transferSol(address, wsol, amount), syncNative(wsol)] : []),
        poolSwap({ owner: address, pool, programA, programB, aToB: sell === pool.mintA, amount, exists: (account) => chain.get(account) !== undefined }),
        ...(solInvolved ? [closeTokenAccount(wsol, address, address)] : []),
      ];
      const rpc = wallet().rpc;
      const { blockhash, lastValidBlockHeight } = await rpc.latestBlockhash();
      const unsigned = unsignedTransaction(compileLegacyMessage(address, instructions, blockhash));
      const target = buy === WSOL_MINT ? address : associatedTokenAddress(address, buy, buy === pool.mintA ? programA : programB);
      const before = await rpc.accounts([target]);
      const simulation = await rpc.simulate(unsigned, [target]);
      assert.equal(simulation.err, null, `Tausch in der Simulation: ${JSON.stringify(simulation.err)} ${simulation.logs.slice(-3).join(' ')}`);
      const amountOf = (account: (typeof before)[number]) =>
        !account ? 0n : buy === WSOL_MINT ? account.lamports : new DataView(account.data.buffer, account.data.byteOffset).getBigUint64(64, true);
      const received = amountOf(simulation.accounts[0]) - amountOf(before[0]) + (buy === WSOL_MINT ? 5_000n : 0n);
      const signed = wallet().sign(parseTransaction(unsigned));
      onSigned?.({ signature: transactionId(signed), lastValidBlockHeight, received });
      const signature = await sendAndConfirm(rpc, signed, lastValidBlockHeight, onStatus);
      return { signature, source: 'jupiter' as const, received, costLamports: 0n };
    },
  };
}

interface Bot {
  positions: SolanaPositions;
  wallet: SolanaWallet;
  logs: string[];
  storage: Map<string, string>;
}

/** The bot as the app sets it up, over its own RPC (`post` may be a crashing or lagging node). */
function startBot(owner: SolanaKeypair, poolAddress: string, dex: 'orca' | 'raydium', storage = new Map<string, string>(), post: PostFn = chain.post): Bot {
  const wallet = new SolanaWallet(new SolanaRpc(post, ['http://svm']), tokens as never, owner);
  const logs: string[] = [];
  const positions = new SolanaPositions({
    storage: { get: (key) => storage.get(key), set: (key, value) => void storage.set(key, value), remove: (key) => void storage.delete(key) },
    requester: undefined,
    log: (level, text) => {
      logs.push(`[${level}] ${text}`);
      if (process.env.LOG) console.log(`  [${level}] ${text}`);
    },
    changed: () => undefined,
    now: () => clock.now,
    quickRetryMs: [1, 1],
  });
  positions.attach(wallet, poolTrader(() => wallet, owner, poolAddress, dex) as never);
  return { positions, wallet, logs, storage };
}

/** A stranger who trades in the pools: fees for the positions, and moves the price out of their range. */
const stranger = newSolanaKeypair();
chain.airdrop(stranger.address, 50_000_000_000n);
const strangerFunded = new Set<string>();
function strangerSwap(poolAddress: string, dex: 'orca' | 'raydium', aToB: boolean, amount: bigint, sqrtPriceLimit?: bigint): void {
  const pool = readPool(poolAddress, dex);
  const programA = chain.get(pool.mintA)!.owner;
  const programB = chain.get(pool.mintB)!.owner;
  if (!strangerFunded.has(poolAddress)) {
    chain.fund(stranger, pool.mintA, programA, chain.tokenAmount(pool.vaultA) * 20n);
    chain.fund(stranger, pool.mintB, programB, chain.tokenAmount(pool.vaultB) * 20n);
    strangerFunded.add(poolAddress);
  }
  const ix = poolSwap({ owner: stranger.address, pool, programA, programB, aToB, amount, exists: (account) => chain.get(account) !== undefined, sqrtPriceLimit });
  try {
    chain.send(stranger, [setComputeUnitLimit(1_400_000), ix]);
  } catch (error) {
    if (process.env.DEBUG_SWAP) console.log('swap', { tick: pool.tickCurrent, aToB, amount, limit: sqrtPriceLimit, keys: ix.keys.slice(13).map((key) => key.pubkey) });
    throw error;
  }
}

/** Pushes the price below the position's range (sales of token A, the last one stops three tick spacings under it). */
function priceBelow(slotPool: string, dex: 'orca' | 'raydium', tickLower: number): void {
  const pool = readPool(slotPool, dex);
  for (const stop of swapStops(pool, sqrtPriceAtTick(tickLower - 3 * pool.tickSpacing, dex))) strangerSwap(slotPool, dex, true, chain.tokenAmount(pool.vaultA) * 10n, stop);
  assert.ok(readPool(slotPool, dex).tickCurrent < tickLower, 'Preis unter der Range');
}

/** The other way: strangers buy until the price is above the range. */
function priceAbove(slotPool: string, dex: 'orca' | 'raydium', tickUpper: number): void {
  const pool = readPool(slotPool, dex);
  for (const stop of swapStops(pool, sqrtPriceAtTick(tickUpper + 3 * pool.tickSpacing, dex))) strangerSwap(slotPool, dex, false, chain.tokenAmount(pool.vaultB) * 100n, stop);
  assert.ok(readPool(slotPool, dex).tickCurrent >= tickUpper, 'Preis über der Range');
}

/** Trades back and forth inside the range until the position has `usd` of earnings. */
async function earn(bot: Bot, slot: SolanaSlot, usd: number): Promise<void> {
  const pool = readPool(slot.pool, slot.dex);
  // back and forth within ±0.5 % of the price now (a large pool's next tick arrays may not be in the snapshot)
  const center = pool.sqrtPrice;
  for (let round = 0; round < 120; round++) {
    const view = await bot.positions.read(slot);
    if ((view.earnedUsd ?? 0) >= usd) return;
    strangerSwap(slot.pool, slot.dex, true, chain.tokenAmount(pool.vaultA) / 20n, (center * 9975n) / 10000n);
    strangerSwap(slot.pool, slot.dex, false, chain.tokenAmount(pool.vaultB) / 20n, (center * 10025n) / 10000n);
  }
  assert.fail('keine Erträge');
}

function walletAmount(owner: string, mint: string): bigint {
  if (mint === WSOL_MINT) return chain.get(owner)?.lamports ?? 0n;
  const program = chain.get(mint)!.owner;
  return chain.tokenAmount(associatedTokenAddress(owner, mint, program));
}

function positionOf(slot: SolanaSlot) {
  const address = slot.dex === 'orca' ? orcaPositionAddress(slot.mint) : raydiumPositionAddress('raydium', slot.mint);
  const account = chain.get(address);
  if (!account) return undefined;
  return slot.dex === 'orca' ? parseOrcaPosition(address, account.data) : parseRaydiumPosition('raydium', address, account.data);
}

/** The bot's rest of a token is exactly what the wallet holds beyond the user's own money. */
function assertBotRest(slot: SolanaSlot, owner: string, user: { a: bigint; b: bigint }, label: string): void {
  const pool = readPool(slot.pool, slot.dex);
  for (const [side, mint, rest] of [
    ['A', pool.mintA, slot.leftoverA],
    ['B', pool.mintB, slot.leftoverB],
  ] as const) {
    if (mint === WSOL_MINT) continue; // SOL also pays fees and rents
    const own = side === 'A' ? user.a : user.b;
    assert.equal(walletAmount(owner, mint) - BigInt(rest ?? '0'), own, `${label}: Rest des Bots ${side} passt genau`);
  }
}

// ---------------------------------------------------------------- Orca: GLDx/USDC

async function orcaScenario(): Promise<void> {
  const { address } = TEST_POOLS.gldx;
  const owner = newSolanaKeypair();
  chain.airdrop(owner.address, 2_000_000_000n);
  let pool = readPool(address, 'orca');
  const usdcSide = pool.mintA === USDC_MINT ? 'A' : 'B';
  const gldx = usdcSide === 'A' ? pool.mintB : pool.mintA;
  // the user has 1.500 USDC and some GLDx of their own; 1.000 USDC go into the position
  chain.fund(owner, USDC_MINT, chain.get(USDC_MINT)!.owner, 1_500_000_000n);
  chain.fund(owner, gldx, chain.get(gldx)!.owner, 12_345_678n);
  const bot = startBot(owner, address, 'orca');
  const steps: string[] = [];
  const slot = await bot.positions.create(
    { dex: 'orca', pool: address, amountA: usdcSide === 'A' ? 1_000_000_000n : 0n, amountB: usdcSide === 'B' ? 1_000_000_000n : 0n, rangePercent: 2, mode: 'automatisch' },
    (text) => steps.push(text),
  );
  let position = positionOf(slot)!;
  pool = readPool(address, 'orca');
  assert.ok(position.liquidity > 0n && position.tickLower <= pool.tickCurrent && pool.tickCurrent < position.tickUpper, 'Position um den Preis');
  assert.ok(steps.includes('Lege die Position an …'));
  // the user's own money stays: of the USDC at most 1.000 left, the GLDx only grew by the swap's rest
  const usdcLeft = walletAmount(owner.address, USDC_MINT);
  assert.ok(usdcLeft >= 500_000_000n && usdcLeft < 510_000_000n, `USDC danach ${usdcLeft}`);
  assert.equal(slot.leftoverA, undefined, 'der Rest beim Anlegen gehört dem Nutzer');
  const user = { a: walletAmount(owner.address, pool.mintA), b: walletAmount(owner.address, pool.mintB) };
  const mint = slot.mint;
  ok(`Orca GLDx/USDC: mit 1.000 USDC angelegt (getauscht, Range ±2 %), ${bot.logs.length} Meldungen`);

  // the price leaves the range: after 10 minutes the bot moves the same position to a new range around the price
  priceBelow(address, 'orca', position.tickLower);
  await bot.positions.run();
  assert.equal(slot.job, undefined);
  assert.ok(slot.outSince, 'außerhalb bemerkt');
  advance(DEFAULT_WAIT_SECONDS * 1000 + 1_000);
  await bot.positions.run();
  assert.equal(slot.job, undefined, `Rebalance fertig (${slot.lastError ?? ''})`);
  assert.equal(slot.mint, mint, 'Orca: dasselbe NFT');
  position = positionOf(slot)!;
  pool = readPool(address, 'orca');
  assert.ok(position.liquidity > 0n && position.tickLower <= pool.tickCurrent && pool.tickCurrent < position.tickUpper, 'neue Range um den Preis');
  assertBotRest(slot, owner.address, user, 'Rebalance');
  const view = await bot.positions.read(slot);
  const restUsd = (Number(slot.leftoverA ?? 0) / 10 ** view.tokenA.decimals) * (view.tokenA.usdPrice ?? 0) + (Number(slot.leftoverB ?? 0) / 10 ** view.tokenB.decimals) * (view.tokenB.usdPrice ?? 0);
  assert.ok(restUsd < (view.valueUsd ?? 0) * 0.02, `Rest ${restUsd.toFixed(2)} $ von ${view.valueUsd?.toFixed(2)} $`);
  assert.ok(slot.history.some((entry) => /Neue Range um den Preis/.test(entry.text)));
  ok(`Orca GLDx/USDC: Rebalance in die neue Range (gleiches NFT), Rest des Bots ${restUsd.toFixed(2)} $ und genau im Wallet`);

  // earnings: "automatisch" waits for the best point for the fees (some 11 $ here), then the compound by the hours
  const recordBefore = structuredClone(slot.stats!.earn!);
  await earn(bot, slot, 2);
  const before = positionOf(slot)!.liquidity;
  // "Verdient" grows by exactly what is open in the position now
  // (less what was open at the look before: booked already)
  const openNow = await bot.positions.read(slot);
  const openBefore = recordBefore.open.fees0 * (openNow.tokenA.usdPrice ?? 0) + recordBefore.open.fees1 * (openNow.tokenB.usdPrice ?? 0);
  const grown = slot.stats!.earn!.fees - recordBefore.fees;
  assert.ok(Math.abs(grown - ((openNow.earnedUsd ?? 0) - openBefore)) < 0.05, `verdient ${grown}, offen ${openNow.earnedUsd}, vorher ${openBefore}`);
  advance(slot.compoundHours * 3_600_000 + 1_000);
  await bot.positions.run();
  const look = bot.positions.compoundLook(slot.id)!;
  assert.ok(slot.compoundAuto && look.earnedUsd >= 2 && look.targetUsd > look.earnedUsd, `wartet auf ${look.targetUsd.toFixed(2)} $ (gerade ${look.earnedUsd.toFixed(2)} $)`);
  assert.equal(positionOf(slot)!.liquidity, before, 'noch kein Compound');
  bot.positions.update(slot.id, { compoundAuto: false });
  await bot.positions.run();
  assert.equal(slot.job, undefined, `Compound fertig (${slot.lastError ?? ''})`);
  assert.ok(positionOf(slot)!.liquidity > before, 'mehr Liquidität');
  assert.ok(slot.lastCompoundAt === clock.now, 'Compound vermerkt');
  assertBotRest(slot, owner.address, user, 'Compound');
  await bot.positions.read(slot);
  const recordAfter = structuredClone(slot.stats!.earn!);
  assert.ok(recordAfter.fees >= recordBefore.fees + grown - 0.01 && recordAfter.fees < recordBefore.fees + grown + 1, `nach dem Compound nicht doppelt gezählt: ${recordAfter.fees}`);
  ok('Orca GLDx/USDC: Compound (Gebühren abgeholt, getauscht, in dieselbe Position)');

  // the user puts 300 USDC more in; the bot's rest stays the bot's
  const restBefore = { a: slot.leftoverA, b: slot.leftoverB };
  const liquidityBefore = positionOf(slot)!.liquidity;
  const usdcBefore = walletAmount(owner.address, USDC_MINT);
  await bot.positions.increase(slot.id, usdcSide === 'A' ? 300_000_000n : 0n, usdcSide === 'B' ? 300_000_000n : 0n, () => undefined);
  assert.ok(positionOf(slot)!.liquidity > liquidityBefore, 'erhöht');
  assert.deepEqual({ a: slot.leftoverA, b: slot.leftoverB }, restBefore, 'Rest des Bots unverändert');
  const usedUsdc = usdcBefore - walletAmount(owner.address, USDC_MINT);
  assert.ok(usedUsdc <= 300_000_000n && usedUsdc > 290_000_000n, `USDC genommen: ${usedUsdc}`);
  // money put in is no profit: holding would have it as well
  await bot.positions.read(slot);
  const putIn = slot.stats!.earn!.holding;
  assert.ok(Math.abs(putIn.start - putIn.paid - (recordAfter.holding.start - recordAfter.holding.paid) - 300) < 8, `Halten samt Einzahlung: ${JSON.stringify([recordAfter.holding, putIn])}`);
  ok(`Orca GLDx/USDC: um 300 USDC erhöht (${(Number(usedUsdc) / 1e6).toFixed(2)} USDC genommen)`);

  // 50 % out, then the rest (closes the position)
  const full = positionOf(slot)!.liquidity;
  await bot.positions.decrease(slot.id, 5_000, () => undefined);
  assert.equal(positionOf(slot)!.liquidity, full - (full * 5_000n) / 10_000n, 'halbe Liquidität');
  await bot.positions.exit(slot.id, () => undefined);
  assert.equal(bot.positions.list.length, 0, 'aus der App');
  assert.equal(chain.get(orcaPositionAddress(mint)), undefined, 'Position geschlossen');
  assert.equal(chain.get(associatedTokenAddress(owner.address, mint, TOKEN_2022_PROGRAM)), undefined, 'NFT-Konto geschlossen');
  ok('Orca GLDx/USDC: 50 % abgezogen, dann aufgelöst (Position und NFT geschlossen)');
}

// ---------------------------------------------------------------- Raydium: QQQx/USDC, crash mid-rebalance

async function raydiumScenario(): Promise<void> {
  const { address } = TEST_POOLS.qqqx;
  const owner = newSolanaKeypair();
  chain.airdrop(owner.address, 2_000_000_000n);
  let pool = readPool(address, 'raydium');
  const qqqx = pool.mintA === USDC_MINT ? pool.mintB : pool.mintA;
  const qqqxSide = pool.mintA === qqqx ? 'A' : 'B';
  chain.fund(owner, qqqx, chain.get(qqqx)!.owner, 300_000_000n); // 3 QQQx (8 decimals)
  chain.fund(owner, USDC_MINT, chain.get(USDC_MINT)!.owner, 77_000_000n); // the user's own
  const storage = new Map<string, string>();
  const first = startBot(owner, address, 'raydium', storage);
  const slot = await first.positions.create(
    { dex: 'raydium', pool: address, amountA: qqqxSide === 'A' ? 200_000_000n : 0n, amountB: qqqxSide === 'B' ? 200_000_000n : 0n, rangePercent: 2, mode: 'automatisch' },
    () => undefined,
  );
  const oldMint = slot.mint;
  let position = positionOf(slot)!;
  const user = { a: walletAmount(owner.address, pool.mintA), b: walletAmount(owner.address, pool.mintB) };
  ok('Raydium QQQx/USDC: mit 2 QQQx angelegt');

  // Raydium switched taking out off in this pool: the bot waits and says why
  priceBelow(address, 'raydium', position.tickLower);
  const poolAccount = chain.get(address)!;
  const blocked = Uint8Array.from(poolAccount.data);
  const statusOffset = 389; // the pool's status byte (raydium-clmm.ts)
  assert.equal(blocked[statusOffset], 0);
  blocked[statusOffset] = 0b10; // bit 1: decrease liquidity off
  chain.set(address, { ...poolAccount, data: blocked });
  await first.positions.run();
  advance(DEFAULT_WAIT_SECONDS * 1000 + 1_000);
  await first.positions.run();
  assert.equal(slot.job, undefined, 'kein Rebalance, solange der Pool gesperrt ist');
  assert.match(first.positions.error(slot.id) ?? '', /Raydium hat in diesem Pool gerade gesperrt: Abziehen/);
  await assert.rejects(first.positions.decrease(slot.id, 2_500, () => undefined), /gesperrt: Abziehen/);
  blocked[statusOffset] = 0;
  chain.set(address, { ...chain.get(address)!, data: blocked });
  ok('Raydium QQQx/USDC: Pool mit gesperrtem Abziehen: der Bot wartet und sagt warum');

  // the app dies right after the withdrawal went out; the node forgets the signature and the blockhash expires
  let sends = 0;
  let dead = false;
  const dying: PostFn = async (url, body, timeout) => {
    if (dead) return new Promise(() => undefined);
    const method = (JSON.parse(body) as { method: string }).method;
    const answer = await chain.post(url, body, timeout);
    if (method === 'sendTransaction' && ++sends === 1) dead = true;
    return answer;
  };
  const dyingBot = startBot(owner, address, 'raydium', storage, dying);
  void dyingBot.positions.run();
  for (let i = 0; i < 10_000 && !dead; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(dead, 'die Abhebung ging raus');
  const stored = JSON.parse(storage.get('solanaPositions')!)[0] as SolanaSlot;
  assert.equal(stored.job?.step, 'withdraw');
  assert.ok(stored.job?.out?.signature, 'die Transaktion ist vor dem Senden gespeichert');
  assert.equal(chain.get(raydiumPositionAddress('raydium', oldMint)), undefined, 'auf der Chain ist sie gelandet');
  chain.forgetStatuses();
  chain.advanceHeight(500);

  const second = startBot(owner, address, 'raydium', storage);
  const again = second.positions.list[0]!;
  await second.positions.run();
  assert.equal(again.job, undefined, `Rebalance nach dem Neustart fertig (${again.lastError ?? ''})`);
  assert.notEqual(again.mint, oldMint, 'Raydium: neue Position (neues NFT)');
  position = positionOf(again)!;
  pool = readPool(address, 'raydium');
  assert.ok(position.liquidity > 0n && position.tickLower <= pool.tickCurrent && pool.tickCurrent < position.tickUpper, 'neue Range um den Preis');
  assert.equal(chain.get(associatedTokenAddress(owner.address, oldMint, TOKEN_2022_PROGRAM)), undefined, 'altes NFT-Konto geschlossen');
  assertBotRest(again, owner.address, user, 'Rebalance nach Absturz');
  ok('Raydium QQQx/USDC: Absturz nach dem Abziehen, Knoten kennt die Signatur nicht mehr: Kette entscheidet, nichts doppelt, neue Position');

  // finding the positions of the wallet again (a new installation)
  const fresh = startBot(owner, address, 'raydium');
  const found = await fresh.positions.discover();
  assert.deepEqual(
    found.map((entry) => [entry.dex, entry.pool, entry.mint]),
    [['raydium', address, again.mint]],
  );
  await second.positions.exit(again.id, () => undefined);
  assert.equal(chain.get(raydiumPositionAddress('raydium', again.mint)), undefined);
  ok('Raydium QQQx/USDC: Position über die Token-Konten der Wallet gefunden, dann aufgelöst');
}

// ---------------------------------------------------------------- Orca with SOL, over a lagging node

async function lagScenario(): Promise<void> {
  const { address } = TEST_POOLS.solQqqx;
  const owner = newSolanaKeypair();
  chain.airdrop(owner.address, 6_000_000_000n);
  let pool = readPool(address, 'orca');
  const solSide = pool.mintA === WSOL_MINT ? 'A' : 'B';
  const other = solSide === 'A' ? pool.mintB : pool.mintA;
  chain.fund(owner, other, chain.get(other)!.owner, 4_321n); // the user's own
  chain.lagReads = 4;
  try {
    const bot = startBot(owner, address, 'orca');
    const slot = await bot.positions.create(
      { dex: 'orca', pool: address, amountA: solSide === 'A' ? 3_000_000_000n : 0n, amountB: solSide === 'B' ? 3_000_000_000n : 0n, rangePercent: 1, mode: 'automatisch' },
      () => undefined,
    );
    let position = positionOf(slot)!;
    const solLeft = walletAmount(owner.address, WSOL_MINT);
    assert.ok(solLeft > 2_900_000_000n && solLeft < 3_100_000_000n, `SOL danach ${solLeft}`);
    assert.equal(chain.get(associatedTokenAddress(owner.address, WSOL_MINT)), undefined, 'kein Wrapped-SOL-Konto übrig');
    const user = { a: walletAmount(owner.address, pool.mintA), b: walletAmount(owner.address, pool.mintB) };
    ok('Orca SOL/QQQx über einen hinkenden Knoten: mit 3 SOL angelegt (verpackt und entpackt)');

    const mint = slot.mint;
    priceBelow(address, 'orca', position.tickLower);
    // the lagging node shows the old price for a few reads: the bot notices a little later
    for (let i = 0; i < 4 && slot.outSince === undefined; i++) await bot.positions.run();
    assert.ok(slot.outSince, 'außerhalb bemerkt');
    advance(DEFAULT_WAIT_SECONDS * 1000 + 1_000);
    await bot.positions.run();
    for (let i = 0; i < 3 && slot.job; i++) {
      // a step that failed on old data pauses; the next round goes on
      slot.retryAt = undefined;
      await bot.positions.run();
    }
    assert.equal(slot.job, undefined, `Rebalance fertig (${slot.lastError ?? ''})`);
    assert.equal(slot.mint, mint);
    position = positionOf(slot)!;
    pool = readPool(address, 'orca');
    assert.ok(position.liquidity > 0n && position.tickLower <= pool.tickCurrent && pool.tickCurrent < position.tickUpper, 'neue Range um den Preis');
    assertBotRest(slot, owner.address, user, 'Rebalance über hinkenden Knoten');
    assert.equal(chain.get(associatedTokenAddress(owner.address, WSOL_MINT)), undefined, 'kein Wrapped-SOL-Konto übrig');
    ok('Orca SOL/QQQx über einen hinkenden Knoten: Rebalance, Rest des Bots genau (Budget aus den Simulationen, nicht aus Guthaben)');
    chain.lagReads = 0;
    await bot.positions.exit(slot.id, () => undefined);
    ok('Orca SOL/QQQx: aufgelöst');
  } finally {
    chain.lagReads = 0;
  }
}

// ---------------------------------------------------------------- Raydium with SOL and a running reward

async function raydiumSolScenario(): Promise<void> {
  const { address } = TEST_POOLS.solUsdc;
  chain.reviveRaydiumRewards(address);
  const owner = newSolanaKeypair();
  chain.airdrop(owner.address, 1_000_000_000n);
  let pool = readPool(address, 'raydium');
  const usdcSide = pool.mintA === USDC_MINT ? 'A' : 'B';
  chain.fund(owner, USDC_MINT, chain.get(USDC_MINT)!.owner, 800_000_000n);
  const bot = startBot(owner, address, 'raydium');
  const slot = await bot.positions.create(
    { dex: 'raydium', pool: address, amountA: usdcSide === 'A' ? 600_000_000n : 0n, amountB: usdcSide === 'B' ? 600_000_000n : 0n, rangePercent: 3, mode: 'automatisch' },
    () => undefined,
  );
  let position = positionOf(slot)!;
  assert.equal(chain.get(associatedTokenAddress(owner.address, WSOL_MINT)), undefined, 'kein Wrapped-SOL-Konto übrig');
  const user = { a: walletAmount(owner.address, pool.mintA), b: walletAmount(owner.address, pool.mintB) };
  ok('Raydium SOL/USDC: mit 600 USDC angelegt');

  // a day of trades and rewards, then the compound (fees in; the reward token goes to the wallet)
  await earn(bot, slot, 1.5);
  const reward = pool.rewards.find((entry) => entry.emissionsPerSecondX64 > 0n);
  const rewardBefore = reward ? walletAmount(owner.address, reward.mint) : 0n;
  const before = position.liquidity;
  bot.positions.update(slot.id, { compoundAuto: false });
  advance(slot.compoundHours * 3_600_000 + 1_000);
  await bot.positions.run();
  assert.equal(slot.job, undefined, `Compound fertig (${slot.lastError ?? ''})`);
  position = positionOf(slot)!;
  assert.ok(position.liquidity > before, 'mehr Liquidität');
  if (reward) assert.ok(walletAmount(owner.address, reward.mint) > rewardBefore, 'Reward im Wallet');
  assertBotRest(slot, owner.address, user, 'Compound');
  ok(`Raydium SOL/USDC: Compound${reward ? ', Reward abgeholt' : ''}`);

  // out of range: closed and opened again (SOL wrapped and unwrapped in the same transactions)
  const oldMint = slot.mint;
  const { liquidity } = position;
  priceBelow(address, 'raydium', position.tickLower);
  await bot.positions.run();
  advance(DEFAULT_WAIT_SECONDS * 1000 + 1_000);
  await bot.positions.run();
  // somebody moved only this pool, SOL costs elsewhere what it did: the position stays as it is
  assert.match(slot.doubt?.text ?? '', /unter dem Marktpreis/);
  assert.deepEqual([slot.job, slot.mint, positionOf(slot)!.liquidity], [undefined, oldMint, liquidity], 'der Bot wartet, bis der Preis passt');
  // the market goes there, too: on with it
  solMarket = poolSolUsd();
  await bot.positions.run();
  assert.equal(slot.job, undefined, `Rebalance fertig (${slot.lastError ?? ''})`);
  assert.notEqual(slot.mint, oldMint);
  position = positionOf(slot)!;
  pool = readPool(address, 'raydium');
  assert.ok(position.liquidity > 0n && position.tickLower <= pool.tickCurrent && pool.tickCurrent < position.tickUpper, 'neue Range um den Preis');
  assertBotRest(slot, owner.address, user, 'Rebalance');
  assert.equal(chain.get(associatedTokenAddress(owner.address, WSOL_MINT)), undefined, 'kein Wrapped-SOL-Konto übrig');
  await bot.positions.exit(slot.id, () => undefined);
  ok('Raydium SOL/USDC: nur der Pool weggeschoben: der Bot wartet; mit dem Markt: Rebalance (neue Position), aufgelöst');

  // a wide range (±20 %): both of its tick arrays are new; their rent is asked at the chain, allowed and paid
  const rent = chain.svm.minimumBalanceForRentExemption(10_240n);
  const solBefore = walletAmount(owner.address, WSOL_MINT);
  const wide = await bot.positions.create(
    { dex: 'raydium', pool: address, amountA: usdcSide === 'A' ? 100_000_000n : 0n, amountB: usdcSide === 'B' ? 100_000_000n : 0n, rangePercent: 20, mode: 'beobachten' },
    () => undefined,
  );
  const widePosition = positionOf(wide)!;
  pool = readPool(address, 'raydium');
  const arrays = [widePosition.tickLower, widePosition.tickUpper].map((tick) => raydiumTickArrayAddress('raydium', address, tickArrayStart(tick, pool.tickSpacing, RAYDIUM_TICKS_PER_ARRAY)));
  assert.ok(arrays.every((array) => chain.get(array)?.lamports === rent), 'beide Tick-Arrays neu angelegt');
  const paid = solBefore - walletAmount(owner.address, WSOL_MINT);
  // the swap's SOL went in (a rest below 0,5 % stays with the user), the rest of the SOL paid rents and fees
  assert.equal(wide.job, undefined, `angelegt (${wide.lastError ?? ''})`);
  assert.ok(widePosition.liquidity > 0n && paid > 0n && paid < 2n * rent + 30_000_000n, `SOL bezahlt ${paid}`);
  await bot.positions.exit(wide.id, () => undefined);
  ok(`Raydium SOL/USDC: ±20 % mit zwei neuen Tick-Arrays angelegt (Miete je ${(Number(rent) / 1e9).toFixed(4)} SOL von der Chain, Wallet −${(Number(paid) / 1e9).toFixed(4)} SOL), aufgelöst`);
}

// ---------------------------------------------------------------- moving to another DEX (the pool switcher)

async function moveScenario(): Promise<void> {
  const { address } = TEST_POOLS.solUsdc;
  const pair = METEORA_TEST_PAIRS.solUsdc;
  const owner = newSolanaKeypair();
  chain.airdrop(owner.address, 1_000_000_000n);
  const pool = readPool(address, 'raydium');
  const usdcSide = pool.mintA === USDC_MINT ? 'A' : 'B';
  chain.fund(owner, USDC_MINT, chain.get(USDC_MINT)!.owner, 700_000_000n);
  const bot = startBot(owner, address, 'raydium');
  const slot = await bot.positions.create(
    { dex: 'raydium', pool: address, amountA: usdcSide === 'A' ? 600_000_000n : 0n, amountB: usdcSide === 'B' ? 600_000_000n : 0n, rangePercent: 0.35, mode: 'automatisch' },
    () => undefined,
  );
  bot.positions.update(slot.id, { waitSeconds: 300 });
  const oldAddress = raydiumPositionAddress('raydium', slot.mint);
  const before = (await bot.positions.read(slot)).valueUsd!;
  // the user's own: 100 USDC and what the opening left
  const own = walletAmount(owner.address, USDC_MINT);

  // 69 bins of one hundredth of a percent reach ±0,34 %: a wider position is not taken there
  bot.positions.update(slot.id, { rangePercent: 3 });
  await assert.rejects(bot.positions.lookAtMove(slot.id, { dex: 'meteora', pool: pair }), /höchstens ±0,34 %, die Position hat ±3 %/);
  bot.positions.update(slot.id, { rangePercent: 0.35 });

  const solBefore = walletAmount(owner.address, WSOL_MINT);
  const look = await bot.positions.lookAtMove(slot.id, { dex: 'meteora', pool: pair });
  await bot.positions.requestMove(slot.id, look, 'Pool-Wechsler');
  assert.equal(slot.job, undefined, `umgezogen (${slot.lastError ?? ''}): ${slot.history.map((entry) => entry.text).join(' | ')}`);
  assert.deepEqual([slot.dex, slot.pool, slot.mode, slot.rangePercent, slot.waitSeconds], ['meteora', pair, 'automatisch', 0.35, 300]);
  assert.equal(chain.get(oldAddress), undefined, 'die alte Position ist geschlossen');
  const inPair = await bot.positions.read(slot);
  assert.ok(inPair.inRange && inPair.valueUsd! > before * 0.985 && inPair.valueUsd! < before * 1.01, `Wert ${inPair.valueUsd} nach ${before}`);
  assert.equal(walletAmount(owner.address, USDC_MINT) - BigInt((usdcSide === 'A' ? slot.leftoverA : slot.leftoverB) ?? '0'), own, 'das eigene USDC des Nutzers bleibt');
  assert.equal(chain.get(associatedTokenAddress(owner.address, WSOL_MINT)), undefined, 'kein Wrapped-SOL-Konto übrig');
  const sol = walletAmount(owner.address, WSOL_MINT);
  assert.ok(sol > solBefore - 120_000_000n, `SOL ${solBefore} → ${sol}`);
  ok(`Umzug Raydium → Meteora (SOL/USDC): ${before.toFixed(0)} $ → ${inPair.valueUsd!.toFixed(0)} $, Einstellungen bleiben, eigenes Geld unberührt`);

  const account = slot.mint;
  await bot.positions.requestMove(slot.id, await bot.positions.lookAtMove(slot.id, { dex: 'raydium', pool: address }), 'Pool-Wechsler');
  assert.equal(slot.job, undefined, `zurück (${slot.lastError ?? ''}): ${slot.history.map((entry) => entry.text).join(' | ')}`);
  assert.deepEqual([slot.dex, slot.pool], ['raydium', address]);
  assert.equal(chain.get(account), undefined, 'das Konto bei Meteora ist geschlossen');
  const back = await bot.positions.read(slot);
  assert.ok(positionOf(slot)!.liquidity > 0n && back.inRange && back.valueUsd! > before * 0.97, `Wert ${back.valueUsd}`);
  await bot.positions.exit(slot.id, () => undefined);
  assert.equal(bot.positions.list.length, 0);
  ok(`Umzug Meteora → Raydium (SOL/USDC): ${back.valueUsd!.toFixed(0)} $, danach aufgelöst`);
}

// ---------------------------------------------------------------- hardly any SOL, then a protection that fires

async function lowSolScenario(): Promise<void> {
  const { address } = TEST_POOLS.qqqx;
  const owner = newSolanaKeypair();
  chain.airdrop(owner.address, 1_000_000_000n);
  let pool = readPool(address, 'raydium');
  const usdcSide = pool.mintA === USDC_MINT ? 'A' : 'B';
  const other = usdcSide === 'A' ? pool.mintB : pool.mintA;
  chain.fund(owner, USDC_MINT, chain.get(USDC_MINT)!.owner, 500_000_000n);
  const bot = startBot(owner, address, 'raydium');
  const slot = await bot.positions.create(
    { dex: 'raydium', pool: address, amountA: usdcSide === 'A' ? 500_000_000n : 0n, amountB: usdcSide === 'B' ? 500_000_000n : 0n, rangePercent: 2, mode: 'automatisch' },
    () => undefined,
  );
  const user = { a: walletAmount(owner.address, pool.mintA), b: walletAmount(owner.address, pool.mintB) };
  // the wallet's SOL goes elsewhere: 0,002 SOL are left, the rent of the closed position comes back on top
  chain.send(owner, [transferSol(owner.address, stranger.address, walletAmount(owner.address, WSOL_MINT) - 2_005_000n)]);
  priceBelow(address, 'raydium', positionOf(slot)!.tickLower);
  await bot.positions.run();
  advance(DEFAULT_WAIT_SECONDS * 1000 + 1_000);
  await bot.positions.run();
  assert.equal(slot.job, undefined, `Rebalance fertig (${slot.lastError ?? ''})`);
  assert.ok(slot.history.some((entry) => /SOL für die Gebühren gekauft/.test(entry.text)), slot.history.map((entry) => entry.text).join(' | '));
  const position = positionOf(slot)!;
  pool = readPool(address, 'raydium');
  assert.ok(position.liquidity > 0n && position.tickLower <= pool.tickCurrent && pool.tickCurrent < position.tickUpper, 'neue Range um den Preis');
  assertBotRest(slot, owner.address, user, 'Rebalance mit SOL-Kauf');
  const sol = walletAmount(owner.address, WSOL_MINT);
  assert.ok(sol > 25_000_000n && sol < 80_000_000n, `SOL danach ${sol}`);
  ok(`Raydium QQQx/USDC mit 0,002 SOL: der Bot kauft SOL aus dem Budget und rebalanced (danach ${(Number(sol) / 1e9).toFixed(4)} SOL im Wallet)`);

  // the protection closes the position and swaps the other token (with the bot's rest of it) into USDC
  const usdc = walletAmount(owner.address, USDC_MINT);
  const own = usdcSide === 'A' ? user.b : user.a;
  await bot.positions.requestExit(slot.id, USDC_MINT, 'Positions-Schutz: Test');
  assert.equal(bot.positions.list.length, 0, `aus der App (${slot.lastError ?? ''})`);
  assert.equal(chain.get(raydiumPositionAddress('raydium', slot.mint)), undefined, 'Position geschlossen');
  assert.equal(walletAmount(owner.address, other), own, 'nur die eigenen Token des Nutzers bleiben');
  assert.ok(walletAmount(owner.address, USDC_MINT) > usdc + 440_000_000n, 'alles in USDC');
  ok('Raydium QQQx/USDC: der Positions-Schutz löst auf und tauscht alles in USDC');
}

// ---------------------------------------------------------------- Raydium: a token that keeps 0.5 % of every transfer

async function transferFeeScenario(): Promise<void> {
  const { address } = TEST_POOLS.quantumSol;
  const owner = newSolanaKeypair();
  chain.airdrop(owner.address, 5_200_000_000n);
  let pool = readPool(address, 'raydium');
  const solSide = pool.mintA === WSOL_MINT ? 'A' : 'B';
  const quantum = solSide === 'A' ? pool.mintB : pool.mintA;
  chain.fund(owner, quantum, chain.get(quantum)!.owner, 7_654n); // the user's own
  const bot = startBot(owner, address, 'raydium');
  const [fee] = await bot.positions.transferFees(pool.mintA, pool.mintB);
  assert.deepEqual(fee, { mint: quantum, bps: 50 });
  const slot = await bot.positions.create(
    { dex: 'raydium', pool: address, amountA: solSide === 'A' ? 5_000_000_000n : 0n, amountB: solSide === 'B' ? 5_000_000_000n : 0n, rangePercent: 2, mode: 'automatisch' },
    () => undefined,
  );
  const user = { a: walletAmount(owner.address, pool.mintA), b: walletAmount(owner.address, pool.mintB) };
  let position = positionOf(slot)!;
  assert.ok(position.liquidity > 0n);
  const view = await bot.positions.read(slot);
  assert.equal((solSide === 'A' ? view.tokenB : view.tokenA).transferFee?.bps, 50);
  const start = view.valueUsd!;
  const paid = 5 * SOL_USD;
  assert.ok(start > paid * 0.94 && start < paid, `Wert nach dem Anlegen ${start.toFixed(2)} $ von ${paid.toFixed(2)} $`);
  ok(`Raydium QUANTUM/SOL (Token nimmt 0,5 % je Transfer): mit 5 SOL angelegt, ${((1 - start / paid) * 100).toFixed(2)} % Kosten (kleiner Pool)`);

  await earn(bot, slot, 1.2);
  const oldMint = slot.mint;
  bot.positions.update(slot.id, { compoundAuto: false });
  advance(slot.compoundHours * 3_600_000 + 1_000);
  await bot.positions.run();
  assert.equal(slot.job, undefined, `Compound fertig (${slot.lastError ?? ''})`);
  assert.ok(positionOf(slot)!.liquidity > position.liquidity, 'Erträge eingezahlt');
  assertBotRest(slot, owner.address, user, 'Compound mit Transfergebühr');
  ok('Raydium QUANTUM/SOL: Compound, Rest des Bots genau');

  priceBelow(address, 'raydium', position.tickLower);
  await bot.positions.run();
  advance(DEFAULT_WAIT_SECONDS * 1000 + 1_000);
  await bot.positions.run();
  assert.equal(slot.job, undefined, `Rebalance fertig (${slot.lastError ?? ''})`);
  assert.notEqual(slot.mint, oldMint);
  position = positionOf(slot)!;
  pool = readPool(address, 'raydium');
  assert.ok(position.liquidity > 0n && position.tickLower <= pool.tickCurrent && pool.tickCurrent < position.tickUpper, 'neue Range um den Preis');
  assertBotRest(slot, owner.address, user, 'Rebalance mit Transfergebühr');
  ok('Raydium QUANTUM/SOL: Rebalance, Rest des Bots genau');
  await bot.positions.exit(slot.id, () => undefined);
  assert.equal(bot.positions.list.length, 0);
  ok('Raydium QUANTUM/SOL: aufgelöst');
}

// ---------------------------------------------------------------- profit and loss against the wallet

/**
 * What the app shows as profit or loss against what the user really has (wallet, position, its rent), after each step:
 * opening with a swap, rebalances over new accounts, compound, increase, decrease, collect, exit.
 */
async function resultScenario(): Promise<void> {
  const OWN_SOL = 20_000_000_000n;
  for (const [name, dex, address] of [
    ['Raydium SOL/USDC', 'raydium', TEST_POOLS.solUsdc.address],
    ['Orca GLDx/USDC', 'orca', TEST_POOLS.gldx.address],
    ['Raydium QQQx/USDC', 'raydium', TEST_POOLS.qqqx.address],
  ] as const) {
    const owner = newSolanaKeypair();
    chain.airdrop(owner.address, OWN_SOL);
    chain.fund(owner, USDC_MINT, chain.get(USDC_MINT)!.owner, 3_000_000_000n);
    const bot = startBot(owner, address, dex);
    const first = readPool(address, dex);
    const usdcIsA = first.mintA === USDC_MINT;
    const other = usdcIsA ? first.mintB : first.mintA;
    const usdc = (amount: bigint) => ({ amountA: usdcIsA ? amount : 0n, amountB: usdcIsA ? 0n : amount });
    const priceNow = () => {
      const decimals = chain.get(other)!.data[44]!;
      const raw = priceOfSqrt(readPool(address, dex).sqrtPrice, usdcIsA ? 6 : decimals, usdcIsA ? decimals : 6);
      return usdcIsA ? 1 / raw : raw;
    };
    // what did not fit when the position was opened lies in the wallet as the user's own from then on: what becomes of its
    // price is no result of the position (2 January 2027: 0.14 SOL, 40 cents after three moves of the price)
    const kept = { sol: OWN_SOL, other: 0 };
    const wealth = async (slot?: SolanaSlot, otherUsd = priceNow()) => {
      const view = slot && positionOf(slot) ? await bot.positions.read(slot) : undefined;
      let sol = chain.get(owner.address)!.lamports;
      const program = chain.get(first.mintA)!.owner;
      if (view) {
        const accounts = [dex === 'orca' ? orcaPositionAddress(slot!.mint) : raydiumPositionAddress('raydium', slot!.mint), slot!.mint, associatedTokenAddress(owner.address, slot!.mint, TOKEN_2022_PROGRAM)];
        sol += accounts.reduce((sum, account) => sum + (chain.get(account)?.lamports ?? 0n), 0n);
      }
      // the rent of token accounts that stay open is the user's as well
      for (const mint of [first.mintA, first.mintB]) if (mint !== WSOL_MINT) sol += chain.get(associatedTokenAddress(owner.address, mint, chain.get(mint)?.owner ?? program))?.lamports ?? 0n;
      own = { sol, other: other === WSOL_MINT ? 0 : Number(walletAmount(owner.address, other)) / 10 ** chain.get(other)!.data[44]! };
      const held = (own.other - kept.other) * otherUsd;
      // (only what came or went counts at the price of now: that the user's own SOL costs less is no result of the position)
      return (Number(sol - kept.sol) / 1e9) * solMarket + Number(walletAmount(owner.address, USDC_MINT)) / 1e6 + held + (view ? view.valueUsd! + view.earnedUsd! : 0);
    };
    let own = { ...kept };
    let start = await wealth();
    // what the form says before anything is sent, with more room above the price than below
    const range = { below: 0.8, above: 1.6 };
    const look = await bot.positions.createLook(dex, address, range);
    const slot = await bot.positions.create({ dex, pool: address, ...usdc(1_000_000_000n), rangePercent: 1, range, mode: 'automatisch' }, () => undefined);
    const made = await bot.positions.read(slot);
    // (the NFT's name holds an address, whose text is a character longer or shorter)
    assert.ok(Math.abs(Number(made.rentLamports) / Number(look.rent) - 1) < 0.005, `${name}: Miete ${made.rentLamports}, im Formular ${look.rent}`);
    assert.ok(Math.abs(made.lower! / look.lower - 1) < 0.002 && Math.abs(made.upper! / look.upper - 1) < 0.002, `${name}: Range ${made.lower} bis ${made.upper}, im Formular ${look.lower} bis ${look.upper}`);
    assert.ok(Math.abs(look.real.below - 0.8) < 0.15 && Math.abs(look.real.above - 1.6) < 0.15, JSON.stringify(look.real));
    assert.ok(slot.rangeBelow === 0.8 && slot.rangeAbove === 1.6 && slot.rangePercent > 0.8 && slot.rangePercent < 1.6);
    const shown = () => bot.positions.result(slot)!.pnl.find((entry) => entry.key === 'gesamt')!.amount;
    const seen: string[] = [];
    const check = async (what: string) => {
      const real = (await wealth(slot)) - start;
      seen.push(`${what} ${shown().toFixed(2)}`);
      if (process.env.LOG) console.log(`  ${what}: App ${shown().toFixed(3)} $, wirklich ${real.toFixed(3)} $`);
      assert.ok(Math.abs(shown() - real) < 0.3, `${name}, ${what}: die App zeigt ${shown().toFixed(2)} $, wirklich sind es ${real.toFixed(2)} $`);
    };
    await check('angelegt');
    const opened = (await wealth(slot)) - start;
    if (!slot.leftoverA && !slot.leftoverB) {
      Object.assign(kept, own);
      start = (await wealth(slot)) - opened;
    }
    // Three ranges in a row the price moves to where the pool of the snapshot has money: nearly all of it in its first token
    // (30.12.2026: 160,000 $ of GLDx against 8,000 USDC) lies above the price, and below it the pool would run dry.
    const worthA = (Number(chain.tokenAmount(first.vaultA)) * (Number(first.sqrtPrice) / 2 ** 64) ** 2) / Number(chain.tokenAmount(first.vaultB));
    for (let round = 1; round <= 3; round++) {
      if (worthA > 4) priceAbove(address, dex, positionOf(slot)!.tickUpper);
      else priceBelow(address, dex, positionOf(slot)!.tickLower);
      if (other === WSOL_MINT) solMarket = poolSolUsd();
      // the range is planned around the price before the bot's own swap: how far that swap moves the price depends on how
      // deep the pool was on the day of the snapshot
      const { price: planned } = await bot.positions.read(slot);
      await bot.positions.run();
      advance(DEFAULT_WAIT_SECONDS * 1000 + 1_000);
      await bot.positions.run();
      assert.equal(slot.job, undefined, `Rebalance fertig (${slot.lastError ?? ''})`);
      const { price, lower, upper } = await bot.positions.read(slot);
      assert.ok(Math.abs((1 - lower! / planned) * 100 - 0.8) < 0.15 && Math.abs((upper! / planned - 1) * 100 - 1.6) < 0.15, `${name}: nach dem Rebalance wieder −0,8 / +1,6 %: ${[lower, planned, upper].join(' ')}`);
      assert.ok(price > lower! && price < upper!, `${name}: der Preis liegt nach dem Tausch des Bots in der Range: ${[lower, price, upper].join(' ')}`);
      advance(200_000);
      await check(`Rebalance ${round}`);
    }
    await bot.positions.increase(slot.id, usdc(500_000_000n).amountA, usdc(500_000_000n).amountB, () => undefined);
    advance(200_000);
    await check('erhöht');
    await earn(bot, slot, 1);
    await check('nach Tauschen anderer');
    bot.positions.update(slot.id, { compoundAuto: false });
    advance(slot.compoundHours * 3_600_000 + 1_000);
    await bot.positions.run();
    assert.equal(slot.job, undefined, `Compound fertig (${slot.lastError ?? ''})`);
    advance(200_000);
    await check('Compound');
    await earn(bot, slot, 0.5);
    advance(200_000);
    await bot.positions.collect(slot.id, () => undefined);
    advance(200_000);
    await check('abgeholt');
    // last: from here on the wallet holds some of the other token, whose price is not the position's result (the exit's
    // own swap moves it)
    await bot.positions.decrease(slot.id, 4_000, () => undefined);
    advance(200_000);
    await check('verringert');
    const price = priceNow();
    await bot.positions.exit(slot.id, () => undefined, USDC_MINT);
    const real = (await wealth(undefined, price)) - start;
    const final = finalResult(bot.positions.endedList[0]!.stats)!.amount;
    if (process.env.LOG) console.log(`  aufgelöst: App ${final.toFixed(3)} $, wirklich ${real.toFixed(3)} $`);
    assert.ok(Math.abs(final - real) < 0.3, `${name}, aufgelöst: die App zeigt ${final.toFixed(2)} $, wirklich sind es ${real.toFixed(2)} $`);
    ok(`${name}: Gewinn/Verlust stimmt bei jedem Schritt mit dem Vermögen überein (${seen.join(', ')}, aufgelöst ${final.toFixed(2)} $)`);
  }
}

// first: the prices of the two pools are still those of the same moment
const scenarios = { moveScenario, orcaScenario, lowSolScenario, raydiumScenario, raydiumSolScenario, lagScenario, transferFeeScenario, resultScenario };
// ONLY=transferFee: one of them alone. resultScenario only that way (npm run e2e:solana does): the others leave the
// pools where the snapshot has no tick arrays for more large trades.
for (const [name, run] of Object.entries(scenarios)) if (process.env.ONLY ? name.startsWith(process.env.ONLY) : run !== resultScenario) await run();
console.log(`${passed} Prüfungen grün`);
