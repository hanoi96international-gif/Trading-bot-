// The Solana position bot (src/app/solana-positions.ts) with Meteora DLMM, end to end against the real program in
// LiteSVM with the app's own wallet and RPC code: open with USDC, rebalance after the price left the range (the old
// account is closed, a new one opened around the price), compound, increase, decrease, exit, and adding a position by
// its address. The bot's own rest is checked to the unit against the wallet.
// Before: NODE_USE_ENV_PROXY=1 npx tsx e2e/solana-artefakte.ts
import assert from 'node:assert/strict';
import { DEFAULT_WAIT_SECONDS, SolanaPositions, type SolanaSlot } from '../src/app/solana-positions.ts';
import { finalResult } from '../src/pnl.ts';
import type { SolanaSwapPlan } from '../src/app/solana-swap.ts';
import { type SolanaHolding, type SolanaTokenInfo, SolanaWallet } from '../src/app/solana-wallet.ts';
import { type SolanaKeypair, newSolanaKeypair } from '../src/solana/keys.ts';
import { type DlmmPair, type DlmmTokens, binPrice, parseDlmmPair, parseDlmmPosition, swapInPair } from '../src/solana/meteora-dlmm.ts';
import {
  NATIVE_SOL,
  USDC_MINT,
  WSOL_MINT,
  associatedTokenAddress,
  closeTokenAccount,
  createAssociatedTokenAccountIdempotent,
  setComputeUnitLimit,
  syncNative,
  transferSol,
} from '../src/solana/programs.ts';
import { SolanaRpc, sendAndConfirm } from '../src/solana/rpc.ts';
import { compileLegacyMessage, parseTransaction, transactionId, unsignedTransaction } from '../src/solana/tx.ts';
import { useDelay } from '../src/timers.ts';
import { METEORA_TEST_PAIRS, SOLANA_PROGRAMS, SvmChain } from './solana-svm.ts';

let passed = 0;
function ok(name: string): void {
  passed++;
  console.log(`✔ ${name}`);
}

const chain = new SvmChain(SOLANA_PROGRAMS);
useDelay(() => new Promise((resolve) => setImmediate(resolve)));
const clock = { now: Math.floor(Date.now() / 1000) * 1000 };
chain.setTime(clock.now / 1000);
function advance(ms: number): void {
  clock.now += ms;
  chain.setTime(Math.floor(clock.now / 1000));
}

const PAIR = METEORA_TEST_PAIRS.solUsdc;
const pairOf = (): DlmmPair => parseDlmmPair(PAIR, chain.get(PAIR)!.data);
const MARKET_BIN = pairOf().activeId;
const SOL_USD = binPrice(MARKET_BIN, 1) * 1e3;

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
        const price = mint === USDC_MINT ? 1 : mint === WSOL_MINT ? SOL_USD : undefined;
        if (price === undefined) return [];
        return [[mint, { mint, symbol: mint === USDC_MINT ? 'USDC' : 'SOL', decimals: mint === USDC_MINT ? 6 : 9, program: chain.get(mint)!.owner, usdPrice: price, verified: true } as SolanaTokenInfo]];
      }),
    ),
};

function tokensOf(owner: string, pair: DlmmPair): DlmmTokens {
  return { owner, pair, accountX: associatedTokenAddress(owner, pair.mintX, pair.programX), accountY: associatedTokenAddress(owner, pair.mintY, pair.programY) };
}

/** Swaps for the bot in the pair itself (the app's trader asks Jupiter and others; the bot only needs its interface). */
function pairTrader(wallet: () => SolanaWallet, owner: SolanaKeypair) {
  return {
    // the exit compares the offer with the market price: here the price of the pair is the market
    prepare: async (holding: SolanaHolding, out: string, amount: bigint) => {
      const price = binPrice(pairOf().activeId, pairOf().binStep);
      const outAmount = BigInt(Math.floor((holding.mint === NATIVE_SOL ? Number(amount) * price : Number(amount) / price) * 0.997));
      return { holding, out, amount, quotes: [{ outAmount }] } as unknown as SolanaSwapPlan;
    },
    swap: async (
      plan: SolanaSwapPlan,
      onStatus?: (text: string) => void,
      onSigned?: (sent: { signature: string; lastValidBlockHeight: number; received: bigint }) => void,
    ) => {
      const { holding, out, amount } = plan as unknown as { holding: SolanaHolding; out: string; amount: bigint };
      const sell = holding.mint === NATIVE_SOL ? WSOL_MINT : holding.mint;
      const buy = out === NATIVE_SOL ? WSOL_MINT : out;
      const pair = pairOf();
      const address = owner.address;
      const wsol = associatedTokenAddress(address, WSOL_MINT);
      const instructions = [
        setComputeUnitLimit(1_400_000),
        createAssociatedTokenAccountIdempotent(address, address, pair.mintX, pair.programX),
        createAssociatedTokenAccountIdempotent(address, address, pair.mintY, pair.programY),
        ...(sell === WSOL_MINT ? [transferSol(address, wsol, amount), syncNative(wsol)] : []),
        swapInPair(tokensOf(address, pair), sell === pair.mintX, amount, 0n),
        closeTokenAccount(wsol, address, address),
      ];
      const rpc = wallet().rpc;
      const { blockhash, lastValidBlockHeight } = await rpc.latestBlockhash();
      const unsigned = unsignedTransaction(compileLegacyMessage(address, instructions, blockhash));
      const target = buy === WSOL_MINT ? address : associatedTokenAddress(address, buy, buy === pair.mintX ? pair.programX : pair.programY);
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
}

function startBot(owner: SolanaKeypair): Bot {
  const storage = new Map<string, string>();
  const wallet = new SolanaWallet(new SolanaRpc(chain.post, ['http://svm']), tokens as never, owner);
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
  positions.attach(wallet, pairTrader(() => wallet, owner) as never);
  return { positions, wallet, logs };
}

/** A stranger who trades in the pair: fees for the position, and the price out of its range. */
const stranger = newSolanaKeypair();
chain.airdrop(stranger.address, 10_000_000_000n);
{
  const pair = pairOf();
  chain.fund(stranger, WSOL_MINT, pair.programX, 2_000_000_000_000n);
  chain.fund(stranger, USDC_MINT, pair.programY, 200_000_000_000n);
}
function strangerSwap(xForY: boolean, amount: bigint): void {
  chain.send(stranger, [setComputeUnitLimit(1_400_000), swapInPair(tokensOf(stranger.address, pairOf()), xForY, amount, 0n, 3)]);
}

function positionOf(slot: SolanaSlot) {
  const account = chain.get(slot.mint);
  return account ? parseDlmmPosition(slot.mint, account.data) : undefined;
}

const usdcOf = (owner: string) => chain.tokenAmount(associatedTokenAddress(owner, USDC_MINT, chain.get(USDC_MINT)!.owner));

async function scenario(): Promise<void> {
  const owner = newSolanaKeypair();
  chain.airdrop(owner.address, 5_000_000_000n);
  chain.fund(owner, USDC_MINT, chain.get(USDC_MINT)!.owner, 2_500_000_000n);
  const bot = startBot(owner);
  const steps: string[] = [];
  // 2.000 USDC, ±2 % (at a bin step of 1 one account holds ±0.34 %: 69 bins)
  const slot = await bot.positions.create({ dex: 'meteora', pool: PAIR, amountA: 0n, amountB: 2_000_000_000n, rangePercent: 2, mode: 'automatisch' }, (text) => steps.push(text));
  let position = positionOf(slot)!;
  let pair = pairOf();
  assert.equal(position.owner, owner.address);
  assert.equal(position.upperBinId - position.lowerBinId + 1, 69, 'eine Position mit 69 Bins');
  assert.ok(position.lowerBinId <= pair.activeId && pair.activeId <= position.upperBinId, 'Position um den Preis');
  assert.ok(steps.includes('Lege die Position an …'));
  const usdcLeft = usdcOf(owner.address);
  assert.ok(usdcLeft >= 500_000_000n && usdcLeft < 520_000_000n, `USDC danach ${usdcLeft}`);
  let view = await bot.positions.read(slot);
  assert.ok(view.inRange && (view.valueUsd ?? 0) > 1_950 && (view.valueUsd ?? 0) < 2_010, `Wert ${view.valueUsd}`);
  const user = usdcOf(owner.address);
  ok(`Meteora SOL/USDC: mit 2.000 USDC angelegt (getauscht, 69 Bins um den Preis), Wert ${view.valueUsd!.toFixed(2)} $`);

  // the price leaves the range: after 10 minutes the bot closes the account and opens a new one around the price
  const oldAddress = slot.mint;
  // in steps until the price is below the range (how far 120 SOL move it depends on the liquidity of the snapshot)
  for (let i = 0; i < 8 && pairOf().activeId >= position.lowerBinId; i++) strangerSwap(true, 120_000_000_000n);
  pair = pairOf();
  assert.ok(pair.activeId < position.lowerBinId, `Preis unter der Range (${pair.activeId} < ${position.lowerBinId})`);
  await bot.positions.run();
  assert.ok(slot.outSince, 'außerhalb bemerkt');
  advance(DEFAULT_WAIT_SECONDS * 1000 + 1_000);
  await bot.positions.run();
  assert.equal(slot.job, undefined, `Rebalance fertig (${slot.lastError ?? ''})`);
  assert.notEqual(slot.mint, oldAddress, 'neues Positionskonto');
  assert.equal(chain.get(oldAddress), undefined, 'altes Konto geschlossen');
  position = positionOf(slot)!;
  pair = pairOf();
  assert.ok(position.lowerBinId <= pair.activeId && pair.activeId <= position.upperBinId, 'neue Range um den Preis');
  assert.equal(usdcOf(owner.address) - BigInt(slot.leftoverB ?? '0'), user, 'Rest des Bots in USDC genau im Wallet');
  view = await bot.positions.read(slot);
  const restUsd = Number(slot.leftoverB ?? 0) / 1e6 + (Number(slot.leftoverA ?? 0) / 1e9) * SOL_USD;
  assert.ok(restUsd < (view.valueUsd ?? 0) * 0.02, `Rest ${restUsd.toFixed(2)} $ von ${view.valueUsd?.toFixed(2)} $`);
  ok(`Meteora SOL/USDC: Rebalance (altes Konto geschlossen, neues um den Preis), Rest ${restUsd.toFixed(2)} $ und genau im Wallet`);

  // fees, then the compound after its hours
  for (let round = 0; round < 200 && ((await bot.positions.read(slot)).earnedUsd ?? 0) < 1.5; round++) {
    strangerSwap(true, 8_000_000_000n);
    strangerSwap(false, 480_000_000n);
  }
  view = await bot.positions.read(slot);
  assert.ok((view.earnedUsd ?? 0) >= 1.5, `Gebühren ${view.earnedUsd}`);
  const shares = (p: ReturnType<typeof positionOf>) => p!.bins.reduce((sum, bin) => sum + bin.share, 0n);
  const before = shares(positionOf(slot));
  bot.positions.update(slot.id, { compoundAuto: false });
  advance(slot.compoundHours * 3_600_000 + 1_000);
  await bot.positions.run();
  assert.equal(slot.job, undefined, `Compound fertig (${slot.lastError ?? ''})`);
  assert.ok(shares(positionOf(slot)) > before, 'mehr Anteile');
  assert.equal(slot.lastCompoundAt, clock.now, 'Compound vermerkt');
  assert.equal(usdcOf(owner.address) - BigInt(slot.leftoverB ?? '0'), user, 'Rest nach dem Compound genau im Wallet');
  ok(`Meteora SOL/USDC: Compound (${view.earnedUsd!.toFixed(2)} $ Gebühren abgeholt und in dieselbe Position)`);

  // 300 USDC more; 50 % out; then everything (the account closes)
  const restBefore = { a: slot.leftoverA, b: slot.leftoverB };
  const sharesBefore = shares(positionOf(slot));
  const usdcBefore = usdcOf(owner.address);
  await bot.positions.increase(slot.id, 0n, 300_000_000n, () => undefined);
  assert.ok(shares(positionOf(slot)) > sharesBefore, 'erhöht');
  assert.deepEqual({ a: slot.leftoverA, b: slot.leftoverB }, restBefore, 'Rest des Bots unverändert');
  const used = usdcBefore - usdcOf(owner.address);
  assert.ok(used <= 300_000_000n && used > 290_000_000n, `USDC genommen: ${used}`);
  ok(`Meteora SOL/USDC: um 300 USDC erhöht (${(Number(used) / 1e6).toFixed(2)} USDC genommen)`);
  const full = positionOf(slot)!;
  await bot.positions.decrease(slot.id, 5_000, () => undefined);
  const half = positionOf(slot)!;
  half.bins.forEach((bin, i) => assert.ok(bin.share <= full.bins[i]!.share - full.bins[i]!.share / 2n + 1n, `Bin ${bin.id} halbiert`));
  const address = slot.mint;
  await bot.positions.exit(slot.id, () => undefined);
  assert.equal(bot.positions.list.length, 0, 'aus der App');
  assert.equal(chain.get(address), undefined, 'Konto geschlossen');
  ok('Meteora SOL/USDC: 50 % abgezogen, dann aufgelöst (Konto geschlossen, Miete zurück)');

  // a position the wallet opened elsewhere: added by its address
  const other = await bot.positions.create({ dex: 'meteora', pool: PAIR, amountA: 0n, amountB: 200_000_000n, rangePercent: 0.2, mode: 'beobachten' }, () => undefined);
  const otherAddress = other.mint;
  bot.positions.remove(other.id);
  const found = await bot.positions.locate(otherAddress);
  assert.deepEqual(found, { dex: 'meteora', mint: otherAddress, pool: PAIR });
  const added = await bot.positions.add(found);
  assert.equal(added.mode, 'beobachten');
  assert.ok(added.rangePercent > 0 && added.rangePercent <= 0.35, `Range ±${added.rangePercent} %`);
  const stranger2 = newSolanaKeypair();
  const foreign = startBot(stranger2);
  await assert.rejects(foreign.positions.add(found), /gehört nicht/);
  ok(`Meteora SOL/USDC: Position per Adresse gefunden und übernommen (Nur beobachten, ±${added.rangePercent} %), fremde Wallet abgelehnt`);

  // the app on a new device: the search finds the open position from the wallet's transactions (the closed ones not)
  const fresh = startBot(owner);
  const discovered = await fresh.positions.discover();
  assert.deepEqual(discovered, [{ dex: 'meteora', mint: otherAddress, pool: PAIR }], 'genau die offene Position');
  await fresh.positions.add(discovered[0]!);
  assert.deepEqual(await fresh.positions.discover(), [], 'schon in der App: nicht noch einmal');
  // a stranger's wallet does not find it
  assert.deepEqual(await startBot(stranger2).positions.discover(), []);
  ok('Meteora SOL/USDC: Suche der Wallet findet die offene Position aus ihren Transaktionen, geschlossene nicht, eine fremde Wallet nichts');
}

/**
 * The profit or loss the app shows against what the wallet really gained or lost: all its tokens and SOL, the position
 * and the rent that lies in its account. The price of SOL stands still, so only costs and fees may move either.
 */
async function resultScenario(): Promise<void> {
  const owner = newSolanaKeypair();
  chain.airdrop(owner.address, 20_000_000_000n);
  chain.fund(owner, USDC_MINT, chain.get(USDC_MINT)!.owner, 3_000_000_000n);
  const bot = startBot(owner);
  const wealth = async (slot?: SolanaSlot) => {
    const wrapped = chain.get(associatedTokenAddress(owner.address, WSOL_MINT))?.lamports ?? 0n;
    const account = slot && chain.get(slot.mint);
    const view = account ? await bot.positions.read(slot!) : undefined;
    const sol = Number(chain.get(owner.address)!.lamports + wrapped + (account?.lamports ?? 0n)) / 1e9;
    return sol * SOL_USD + Number(usdcOf(owner.address)) / 1e6 + (view ? view.valueUsd! + view.earnedUsd! : 0);
  };
  // the trades above moved the pool away from the market: back to it, or its swaps would bring a gain
  for (let i = 0; i < 4_000 && pairOf().activeId < MARKET_BIN; i++) strangerSwap(false, 100_000_000n);
  const start = await wealth();
  const range = { below: 0.1, above: 0.25 };
  const look = await bot.positions.createLook('meteora', PAIR, range);
  const slot = await bot.positions.create({ dex: 'meteora', pool: PAIR, amountA: 0n, amountB: 1_000_000_000n, rangePercent: 0.3, range, mode: 'automatisch' }, () => undefined);
  const made = await bot.positions.read(slot);
  assert.equal(made.rentLamports, look.rent, 'Miete der Position wie im Formular');
  assert.equal(positionOf(slot)!.upperBinId - positionOf(slot)!.lowerBinId + 1, look.bins, 'Bins wie im Formular');
  assert.deepEqual([look.bins, look.capped], [36, false]);
  // more than 69 bins: cut to them, in the same proportion, and said so
  const wide = await bot.positions.createLook('meteora', PAIR, { below: 1, above: 3 });
  assert.ok(wide.capped && wide.bins === 69 && Math.abs(wide.real.above / wide.real.below - 3) < 0.3, JSON.stringify(wide.real));
  const shown = () => bot.positions.result(slot)!.pnl.find((entry) => entry.key === 'gesamt')!.amount;
  const check = async (what: string) => {
    const real = (await wealth(slot)) - start;
    if (process.env.LOG) console.log(`  ${what}: App ${shown().toFixed(3)} $, wirklich ${real.toFixed(3)} $`);
    assert.ok(Math.abs(shown() - real) < 0.25, `${what}: die App zeigt ${shown().toFixed(2)} $, wirklich sind es ${real.toFixed(2)} $`);
    return real;
  };
  const opened = await check('nach dem Anlegen');
  assert.ok(opened < 0, 'das Anlegen kostet etwas');
  ok(`Meteora SOL/USDC, Gewinn/Verlust nach dem Anlegen: ${shown().toFixed(2)} $, so viel fehlt der Wallet wirklich`);
  for (let round = 0; round < 3; round++) {
    const position = positionOf(slot)!;
    for (let i = 0; i < 12 && pairOf().activeId >= position.lowerBinId && pairOf().activeId <= position.upperBinId; i++) strangerSwap(round % 2 === 0, round % 2 === 0 ? 60_000_000_000n : 4_000_000_000n);
    await bot.positions.run();
    advance(DEFAULT_WAIT_SECONDS * 1000 + 1_000);
    await bot.positions.run();
    assert.equal(slot.job, undefined, `Rebalance fertig (${slot.lastError ?? ''})`);
    advance(200_000);
    await check(`nach Rebalance ${round + 1}`);
  }
  ok(`Meteora SOL/USDC, nach drei Rebalances: ${shown().toFixed(2)} $, wie in der Wallet (die Miete des Kontos ist kein Gewinn)`);
  await bot.positions.increase(slot.id, 0n, 500_000_000n, () => undefined);
  advance(200_000);
  await check('nach dem Erhöhen');
  await bot.positions.decrease(slot.id, 4_000, () => undefined);
  advance(200_000);
  await check('nach dem Verringern');
  for (let i = 0; i < 6; i++) {
    strangerSwap(true, 3_000_000_000n);
    strangerSwap(false, 180_000_000n);
  }
  await bot.positions.read(slot);
  advance(200_000);
  await bot.positions.collect(slot.id, () => undefined);
  advance(200_000);
  await check('nach dem Abholen');
  ok(`Meteora SOL/USDC, nach Erhöhen, Verringern und Abholen: ${shown().toFixed(2)} $, wie in der Wallet`);
  await bot.positions.exit(slot.id, () => undefined, USDC_MINT);
  const real = (await wealth()) - start;
  const final = finalResult(bot.positions.endedList[0]!.stats)!.amount;
  assert.ok(Math.abs(final - real) < 0.25, `nach dem Auflösen: die App zeigt ${final.toFixed(2)} $, wirklich sind es ${real.toFixed(2)} $`);
  ok(`Meteora SOL/USDC, aufgelöst in USDC: Endergebnis ${final.toFixed(2)} $, wie in der Wallet (${real.toFixed(2)} $)`);
}

await scenario();
await resultScenario();
console.log(`\n${passed} ✔ (Meteora-Positionen)`);
