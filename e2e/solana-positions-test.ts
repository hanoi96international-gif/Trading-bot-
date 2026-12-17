// The Solana position bot (src/app/solana-positions.ts) against the real Raydium CLMM program in LiteSVM: create,
// rebalance after the price left the range, compound, decrease, collect, exit; a pool with SOL (wrap and unwrap).
// Before: npx tsx e2e/solana-artefakte.ts
import assert from 'node:assert/strict';
import { SolanaPositions, type SolanaSlot } from '../src/app/solana-positions.ts';
import type { SolanaTokenInfo } from '../src/app/solana-wallet.ts';
import { newSolanaKeypair, type SolanaKeypair } from '../src/solana/keys.ts';
import {
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
  USDC_MINT,
  WSOL_MINT,
  associatedTokenAddress,
  createAssociatedTokenAccountIdempotent,
  setComputeUnitLimit,
} from '../src/solana/programs.ts';
import * as clmm from '../src/solana/raydium-clmm.ts';
import { SolanaRpc } from '../src/solana/rpc.ts';
import { type Instruction, compileLegacyMessage, signTransaction, signWithAll } from '../src/solana/tx.ts';
import { RAYDIUM_PROGRAMS, SvmChain, TEST_POOLS } from './solana-svm.ts';

const QQQX = 'Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ';
let passed = 0;
function ok(name: string): void {
  passed++;
  console.log(`✔ ${name}`);
}

const chain = new SvmChain(RAYDIUM_PROGRAMS);
const rpc = new SolanaRpc(chain.post, ['http://svm']);
const wallet = newSolanaKeypair();
chain.airdrop(wallet.address, 20_000_000_000n);
let now = chain.snapshotTime * 1000;
const store = new Map<string, string>();
const notes: string[] = [];
const PRICES: Record<string, number> = { [QQQX]: 651, [USDC_MINT]: 1, [WSOL_MINT]: 125 };
const SPYX = 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';
PRICES[SPYX] = 690;

const bot = new SolanaPositions({
  rpc,
  signer: () => ({ address: wallet.address, sign: (transaction) => signTransaction(transaction, wallet) }),
  storage: { get: (key) => store.get(key), set: (key, value) => void store.set(key, value), remove: (key) => void store.delete(key) },
  prices: async (mints) =>
    new Map(mints.map((mint) => [mint, { mint, symbol: mint.slice(0, 4), name: '', decimals: 0, usdPrice: PRICES[mint], verified: true } as SolanaTokenInfo])),
  log: (level, text) => {
    if (process.env.LOG) console.log(`  [${level}] ${text}`);
  },
  notify: (title, text) => void notes.push(`${title}: ${text}`),
  now: () => now,
});

function sendAs(who: SolanaKeypair, instructions: Instruction[]): void {
  chain.execute(signWithAll(compileLegacyMessage(who.address, [setComputeUnitLimit(800_000), ...instructions], chain.svm.latestBlockhash()), [who]));
}

function fund(owner: SolanaKeypair, mint: string, program: string, amount: bigint): string {
  sendAs(owner, [createAssociatedTokenAccountIdempotent(owner.address, owner.address, mint, program)]);
  const account = associatedTokenAddress(owner.address, mint, program);
  chain.setTokenAmount(account, amount);
  return account;
}

async function readPool(address: string): Promise<clmm.ClmmPool> {
  const [account] = await rpc.accounts([address]);
  return clmm.parsePool(address, account!.data);
}

const trader = newSolanaKeypair();
chain.airdrop(trader.address, 5_000_000_000n);
async function swap(poolAddress: string, programs: [string, string], zeroForOne: boolean, amount: bigint): Promise<void> {
  const pool = await readPool(poolAddress);
  const tokens: clmm.PoolTokens = { pool, program0: programs[0], program1: programs[1] };
  const starts = clmm.swapTickArrayStarts(pool, zeroForOne, 5);
  const arrays = starts.map((start) => clmm.tickArrayAddress(pool.address, start)).filter((address) => chain.get(address));
  const extension = clmm.bitmapExtensionAddress(pool.address);
  sendAs(trader, [
    clmm.swapInstruction({
      owner: trader.address,
      tokens,
      config: pool.ammConfig,
      zeroForOne,
      amount,
      minimumOut: 0n,
      tickArrays: arrays.slice(0, 4),
      bitmapExtension: chain.get(extension) ? extension : undefined,
    }),
  ]);
}

function valueUsd(slot: SolanaSlot): number {
  const view = bot.view(slot.id)!;
  return view.valueUsd!;
}

async function main(): Promise<void> {
  const qqqxAccount = fund(wallet, QQQX, TOKEN_2022_PROGRAM, 5n * 10n ** 8n);
  const usdcAccount = fund(wallet, USDC_MINT, TOKEN_PROGRAM, 4_000n * 10n ** 6n);
  fund(trader, QQQX, TOKEN_2022_PROGRAM, 2_000n * 10n ** 8n);
  fund(trader, USDC_MINT, TOKEN_PROGRAM, 2_000_000n * 10n ** 6n);

  // create: 3 QQQx and 2,000 USDC, ±2 %; the bot swaps into the ratio in the pool, then opens
  let slot = await bot.create({ pool: TEST_POOLS.qqqx, amount0: 3n * 10n ** 8n, amount1: 2_000n * 10n ** 6n, rangePercent: 2, mode: 'auto', symbols: ['QQQx', 'USDC'] });
  await bot.continueRun(slot);
  assert.equal(slot.run, undefined, `Anlegen fertig (${slot.run?.error})`);
  assert.ok(slot.nftMint, 'NFT der Position');
  await bot.refresh();
  let view = bot.view(slot.id)!;
  assert.ok(view.inRange && view.position!.liquidity > 0n);
  const used0 = 5n * 10n ** 8n - chain.tokenAmount(qqqxAccount);
  const used1 = 4_000n * 10n ** 6n - chain.tokenAmount(usdcAccount);
  assert.ok(used0 <= 3n * 10n ** 8n && used1 <= 2_000n * 10n ** 6n, 'nie mehr als der Betrag');
  const startValue = 3 * 651 + 2_000;
  assert.ok(view.valueUsd! > startValue * 0.985, `fast alles in der Position (${view.valueUsd!.toFixed(2)} von ${startValue} $)`);
  ok(`Angelegt: ${view.valueUsd!.toFixed(2)} $ von ${startValue} $ in der Position, Range ${view.priceLower!.toFixed(2)}…${view.priceUpper!.toFixed(2)}`);

  // the price leaves the range (a large sale of QQQx): after a minute the bot rebalances on its own
  const firstMint = slot.nftMint!;
  for (let i = 0; i < 6; i++) await swap(TEST_POOLS.qqqx, [TOKEN_2022_PROGRAM, TOKEN_PROGRAM], true, 300n * 10n ** 8n);
  let pool = await readPool(TEST_POOLS.qqqx);
  const price = clmm.priceOf(pool.sqrtPriceX64, pool.decimals0, pool.decimals1);
  PRICES[QQQX] = price;
  await bot.run();
  assert.equal(bot.view(slot.id)!.inRange, false);
  assert.ok(slot.outSince !== undefined && !slot.run, 'wartet erst eine Minute');
  const before = valueUsd(slot);
  now += 61_000;
  await bot.run();
  slot = bot.slot(slot.id)!;
  assert.equal(slot.run, undefined, `Rebalance fertig (${slot.run?.error})`);
  assert.notEqual(slot.nftMint, firstMint, 'neue Position');
  assert.equal(chain.get(clmm.positionAddress(firstMint)), undefined, 'alte Position geschlossen');
  await bot.refresh();
  view = bot.view(slot.id)!;
  assert.ok(view.inRange, 'wieder in der Range');
  assert.ok(view.valueUsd! > before * 0.99, `Wert erhalten (${view.valueUsd!.toFixed(2)} statt ${before.toFixed(2)} $)`);
  assert.ok(notes.some((note) => note.includes('rebalanced')));
  ok(`Rebalance nach Preissturz auf ${price.toFixed(2)}: ${before.toFixed(2)} $ → ${view.valueUsd!.toFixed(2)} $, neue Range ${view.priceLower!.toFixed(2)}…${view.priceUpper!.toFixed(2)}`);

  // compound: trades in the range earn fees; after the hour the bot puts them back in
  bot.update(slot.id, { compoundHours: 1 });
  // round trips: buy QQQx with USDC, sell what came back (the price ends where it was, less the fees)
  const traderQqqx = associatedTokenAddress(trader.address, QQQX, TOKEN_2022_PROGRAM);
  for (let i = 0; i < 6; i++) {
    const held = chain.tokenAmount(traderQqqx);
    await swap(TEST_POOLS.qqqx, [TOKEN_2022_PROGRAM, TOKEN_PROGRAM], false, 10_000n * 10n ** 6n);
    await swap(TEST_POOLS.qqqx, [TOKEN_2022_PROGRAM, TOKEN_PROGRAM], true, chain.tokenAmount(traderQqqx) - held);
  }
  await bot.refresh();
  if (process.env.LOG) {
    const v = bot.view(slot.id)!;
    console.log(`  Preis ${v.price?.toFixed(2)}, Range ${v.priceLower?.toFixed(2)}…${v.priceUpper?.toFixed(2)}, in Range ${v.inRange}, Gebühren ${v.feesUsd}`);
  }
  const liquidityBefore = bot.view(slot.id)!.position!.liquidity;
  const fees = bot.view(slot.id)!.feesUsd!;
  assert.ok(fees > 1, `Gebühren ${fees}`);
  now += 3_700_000;
  await bot.run();
  assert.equal(slot.run, undefined, `Compound fertig (${slot.run?.error})`);
  await bot.refresh();
  assert.ok(bot.view(slot.id)!.position!.liquidity > liquidityBefore, 'mehr Liquidität');
  assert.ok(bot.view(slot.id)!.feesUsd! < 0.01, 'Gebühren eingezahlt');
  ok(`Compound: ${fees.toFixed(2)} $ Gebühren wieder in der Position`);

  // decrease 50 %, collect, exit: everything back in the wallet
  const held0 = chain.tokenAmount(qqqxAccount);
  bot.request(slot.id, 'decrease', { shareBps: 5_000 });
  await bot.continueRun(slot);
  await bot.refresh();
  assert.ok(chain.tokenAmount(qqqxAccount) > held0 || bot.view(slot.id)!.amount0 === 0n);
  ok('Verringert um 50 %');
  bot.request(slot.id, 'exit');
  await bot.continueRun(slot);
  assert.equal(slot.closed, true);
  assert.equal(chain.get(clmm.positionAddress(slot.nftMint ?? firstMint)), undefined);
  assert.equal(bot.list().length, 0);
  ok('Aufgelöst: Position geschlossen, Token im Wallet');

  // a pool with SOL: SPYx/SOL, paid with native SOL; at the end no wrapped SOL is left
  const solPool = await readPool(TEST_POOLS.spyxSol);
  const spyxSide = solPool.mint0 === SPYX ? 0 : 1;
  fund(wallet, SPYX, TOKEN_2022_PROGRAM, 2n * 10n ** 8n);
  const lamports = chain.get(wallet.address)!.lamports;
  const amounts: [bigint, bigint] = spyxSide === 0 ? [2n * 10n ** 8n, 5n * 10n ** 9n] : [5n * 10n ** 9n, 2n * 10n ** 8n];
  const symbols: [string, string] = spyxSide === 0 ? ['SPYx', 'SOL'] : ['SOL', 'SPYx'];
  let solSlot = await bot.create({ pool: TEST_POOLS.spyxSol, amount0: amounts[0], amount1: amounts[1], rangePercent: 5, mode: 'watch', symbols });
  await bot.continueRun(solSlot);
  assert.equal(solSlot.run, undefined, `Anlegen SOL-Pool fertig (${solSlot.run?.error})`);
  const spent = lamports - chain.get(wallet.address)!.lamports;
  assert.ok(spent <= 5n * 10n ** 9n + 200_000_000n, `höchstens 5 SOL und Miete (${spent})`);
  const wsolAccount = associatedTokenAddress(wallet.address, WSOL_MINT, TOKEN_PROGRAM);
  assert.equal(chain.get(wsolAccount), undefined, 'kein Wrapped SOL übrig');
  ok(`SOL-Pool angelegt mit nativem SOL (${Number(spent) / 1e9} SOL ausgegeben), Rest wieder als SOL`);
  // a rebalance by hand in the SOL pool (the wrapped SOL of the old position goes straight into the new one)
  const solMint = solSlot.nftMint;
  bot.update(solSlot.id, { rangePercent: 3 });
  bot.request(solSlot.id, 'rebalance');
  await bot.continueRun(solSlot);
  solSlot = bot.slot(solSlot.id)!;
  assert.equal(solSlot.run, undefined, `Rebalance SOL-Pool fertig (${solSlot.run?.error})`);
  assert.notEqual(solSlot.nftMint, solMint);
  await bot.refresh();
  assert.ok(bot.view(solSlot.id)!.inRange);
  ok('SOL-Pool rebalanced (±3 %)');
  bot.request(solSlot.id, 'exit');
  await bot.continueRun(solSlot);
  solSlot = bot.slot(solSlot.id)!;
  assert.equal(solSlot.closed, true);
  assert.equal(chain.get(wsolAccount), undefined, 'Auszahlung als SOL');
  assert.ok(chain.get(wallet.address)!.lamports > lamports - 200_000_000n, 'SOL zurück');
  ok('SOL-Pool aufgelöst, Auszahlung als natives SOL');
}

await main();
console.log(`${passed} Prüfungen grün`);
