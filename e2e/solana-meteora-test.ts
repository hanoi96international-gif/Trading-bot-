// The app's Meteora DLMM instructions (src/solana/meteora-dlmm.ts) against the real program (LiteSVM, mainnet
// snapshot of two pairs: SOL/USDC and the Token-2022 xStock SPYx against wrapped SOL): new bin arrays, a position of
// 21 bins, adding liquidity, swaps through it, fees as computed, claiming, removing, closing. Amounts are checked
// against the pair's reserves and the owner's accounts.
// Before: NODE_USE_ENV_PROXY=1 npx tsx e2e/solana-artefakte.ts
import assert from 'node:assert/strict';
import { newSolanaKeypair, type SolanaKeypair } from '../src/solana/keys.ts';
import {
  type DlmmBin,
  type DlmmPair,
  type DlmmTokens,
  BIN_ARRAY_BYTES,
  addLiquidity,
  binArrayIndex,
  binArraysFor,
  claimFees,
  closePosition,
  initializeBinArray,
  initializePosition,
  meteoraBinArrayAddress,
  parseDlmmBinArray,
  parseDlmmPair,
  parseDlmmPosition,
  positionHoldings,
  rangeAround,
  removeLiquidity,
  supportsLimitOrders,
  swapInPair,
} from '../src/solana/meteora-dlmm.ts';
import { WSOL_MINT, associatedTokenAddress, setComputeUnitLimit } from '../src/solana/programs.ts';
import { METEORA_TEST_PAIRS, SOLANA_PROGRAMS, SvmChain } from './solana-svm.ts';

let passed = 0;
function ok(name: string): void {
  passed++;
  console.log(`✔ ${name}`);
}

const chain = new SvmChain(SOLANA_PROGRAMS);
// the pairs were read later than the other snapshot: their clock must not run backwards
chain.setTime(Math.floor(Date.now() / 1000));

function pairOf(address: string): DlmmPair {
  return parseDlmmPair(address, chain.get(address)!.data);
}

function binsOf(pair: DlmmPair, lower: number, upper: number): Map<number, DlmmBin> {
  const out = new Map<number, DlmmBin>();
  for (const array of binArraysFor(pair.address, lower, upper)) {
    const account = chain.get(array.address);
    if (!account) continue;
    for (const bin of parseDlmmBinArray(array.address, account.data, supportsLimitOrders(pair)).bins) out.set(bin.id, bin);
  }
  return out;
}

function tokensOf(owner: SolanaKeypair, pair: DlmmPair): DlmmTokens {
  return {
    owner: owner.address,
    pair,
    accountX: associatedTokenAddress(owner.address, pair.mintX, pair.programX),
    accountY: associatedTokenAddress(owner.address, pair.mintY, pair.programY),
  };
}

const near = (actual: bigint, expected: bigint, slack: bigint, what: string) =>
  assert.ok(actual >= expected - slack && actual <= expected + slack, `${what}: ${actual} statt ${expected} (±${slack})`);

function run(name: string, address: string, amountX: bigint, amountY: bigint, swapY: bigint): void {
  const owner = newSolanaKeypair();
  const trader = newSolanaKeypair();
  chain.airdrop(owner.address, 20_000_000_000n);
  chain.airdrop(trader.address, 20_000_000_000n);
  let pair = pairOf(address);
  chain.fund(owner, pair.mintX, pair.programX, amountX);
  chain.fund(owner, pair.mintY, pair.programY, amountY);
  chain.fund(trader, pair.mintX, pair.programX, amountX * 4n);
  chain.fund(trader, pair.mintY, pair.programY, swapY * 4n);
  const mine = tokensOf(owner, pair);

  // 1. bin arrays of the range that do not exist yet, a position of 21 bins, liquidity on both sides
  const { lowerBinId, upperBinId } = rangeAround(pair.activeId, 21);
  const created = binArraysFor(address, lowerBinId, upperBinId).filter((array) => !chain.get(array.address));
  for (const array of created) chain.send(owner, [setComputeUnitLimit(1_000_000), initializeBinArray(address, array.index, owner.address)]);
  const position = newSolanaKeypair();
  const reserveX = chain.tokenAmount(pair.reserveX);
  const reserveY = chain.tokenAmount(pair.reserveY);
  chain.send(
    owner,
    [
      setComputeUnitLimit(600_000),
      initializePosition(owner.address, position.address, address, lowerBinId, upperBinId - lowerBinId + 1),
      addLiquidity(mine, position.address, lowerBinId, upperBinId, amountX, amountY, 3),
    ],
    [position],
  );
  const paidX = amountX - chain.tokenAmount(mine.accountX);
  const paidY = amountY - chain.tokenAmount(mine.accountY);
  assert.equal(chain.tokenAmount(pair.reserveX) - reserveX, paidX, 'Reserve X wie gezahlt');
  assert.equal(chain.tokenAmount(pair.reserveY) - reserveY, paidY, 'Reserve Y wie gezahlt');
  // "ImBalanced": each side takes all of its token (only rounding stays)
  near(paidX, amountX, 100n, 'X eingezahlt');
  near(paidY, amountY, 100n, 'Y eingezahlt');
  let read = parseDlmmPosition(position.address, chain.get(position.address)!.data);
  assert.equal(read.owner, owner.address);
  assert.equal(read.pair, address);
  assert.equal(read.lowerBinId, lowerBinId);
  assert.equal(read.upperBinId, upperBinId);
  pair = pairOf(address);
  let held = positionHoldings(pair, read, binsOf(pair, lowerBinId, upperBinId), BigInt(chain.time));
  assert.equal(held.missing, 0);
  // the active bin holds both tokens: what goes in there is shared out in its mix, the value stays
  const active = binsOf(pair, pair.activeId, pair.activeId).get(pair.activeId)!;
  const price = Number(active.priceX64) / 2 ** 64;
  const value = (x: bigint, y: bigint) => Number(x) * price + Number(y);
  const worth = value(held.x, held.y) / value(paidX, paidY);
  // (the program hands out shares at the bin's price; in a real bin they can be worth a little more than that by now)
  const perShare = (value(active.amountX, active.amountY) * 2 ** 64) / Number(active.supply);
  assert.ok(worth > 0.997 && worth <= Math.max(1, perShare) + 1e-6, `Wert der Position ${worth} des Eingezahlten (Anteil am aktiven Bin ${perShare})`);
  ok(`${name}: ${created.length} Bin-Array(s) angelegt, Position mit 21 Bins, ${paidX} X und ${paidY} Y eingezahlt, gelesen wie in der Reserve (Wert ${(worth * 100).toFixed(3)} %)`);

  // 2. a swap in each direction through the range: fees for the position
  const theirs = tokensOf(trader, pair);
  chain.setTime(chain.time + 5);
  chain.send(trader, [setComputeUnitLimit(600_000), swapInPair(theirs, false, swapY, 0n)]);
  pair = pairOf(address);
  const gotX = chain.tokenAmount(theirs.accountX) - amountX * 4n;
  assert.ok(gotX > 0n, 'Tausch Y → X');
  chain.setTime(chain.time + 5);
  chain.send(trader, [setComputeUnitLimit(600_000), swapInPair({ ...theirs, pair }, true, gotX, 0n)]);
  pair = pairOf(address);
  read = parseDlmmPosition(position.address, chain.get(position.address)!.data);
  held = positionHoldings(pair, read, binsOf(pair, lowerBinId, upperBinId), BigInt(chain.time));
  assert.ok(held.feeX > 0n && held.feeY > 0n, `Gebühren in beiden Token (${held.feeX}, ${held.feeY})`);
  ok(`${name}: zwei Tausche durch die Range, offene Gebühren ${held.feeX} X und ${held.feeY} Y`);

  // 3. claiming pays what the app computed
  const beforeX = chain.tokenAmount(mine.accountX);
  const beforeY = chain.tokenAmount(mine.accountY);
  chain.send(owner, [setComputeUnitLimit(600_000), claimFees({ ...mine, pair }, position.address, lowerBinId, upperBinId)]);
  near(chain.tokenAmount(mine.accountX) - beforeX, held.feeX, 21n, 'Gebühren X');
  near(chain.tokenAmount(mine.accountY) - beforeY, held.feeY, 21n, 'Gebühren Y');
  ok(`${name}: Gebühren abgeholt, wie gerechnet`);

  // 4. all out, then closed: the owner gets the amounts the app read, and the rent back
  pair = pairOf(address);
  read = parseDlmmPosition(position.address, chain.get(position.address)!.data);
  held = positionHoldings(pair, read, binsOf(pair, lowerBinId, upperBinId), BigInt(chain.time));
  const outX = chain.tokenAmount(mine.accountX);
  const outY = chain.tokenAmount(mine.accountY);
  const lamports = chain.get(owner.address)!.lamports;
  chain.send(owner, [
    setComputeUnitLimit(600_000),
    removeLiquidity({ ...mine, pair }, position.address, lowerBinId, upperBinId, 10_000),
    closePosition(owner.address, position.address),
  ]);
  const backX = chain.tokenAmount(mine.accountX) - outX;
  const backY = chain.tokenAmount(mine.accountY) - outY;
  near(backX, held.x + held.feeX, 30n, 'X zurück');
  near(backY, held.y + held.feeY, 30n, 'Y zurück');
  assert.equal(chain.get(position.address), undefined, 'Position geschlossen');
  assert.ok(chain.get(owner.address)!.lamports > lamports, 'Miete zurück');
  const sol = pair.mintX === WSOL_MINT || pair.mintY === WSOL_MINT ? ' (gewrapptes SOL)' : '';
  ok(`${name}: alles abgezogen${sol} (${backX} X, ${backY} Y wie gelesen), Position geschlossen, Miete zurück`);
}

run('SOL/USDC (Bin-Schritt 1)', METEORA_TEST_PAIRS.solUsdc, 2_000_000_000n, 150_000_000n, 300_000_000n);
run('SPYx/SOL (Token-2022, Bin-Schritt 20)', METEORA_TEST_PAIRS.spyxSol, 20_000_000n, 2_000_000_000n, 1_000_000_000n);
// a bin array that does not exist yet (the snapshot has the ones around the price; further out some are missing)
{
  const pair = pairOf(METEORA_TEST_PAIRS.spyxSol);
  const funder = newSolanaKeypair();
  chain.airdrop(funder.address, 1_000_000_000n);
  const index = Array.from({ length: 40 }, (_, i) => binArrayIndex(pair.activeId) + 9 + i).find((i) => !chain.get(meteoraBinArrayAddress(pair.address, i)))!;
  const address = meteoraBinArrayAddress(pair.address, index);
  // more than the default 200,000 compute units (it writes the 70 bins with their prices)
  chain.send(funder, [setComputeUnitLimit(1_000_000), initializeBinArray(pair.address, index, funder.address)]);
  const units = chain.lastLogs.map((line) => /LBUZ\S+ consumed (\d+)/.exec(line)?.[1]).find(Boolean);
  const account = chain.get(address)!;
  assert.equal(account.data.length, BIN_ARRAY_BYTES);
  const array = parseDlmmBinArray(address, account.data, supportsLimitOrders(pair));
  assert.equal(array.index, index);
  assert.equal(array.pair, pair.address);
  assert.equal(array.bins[0]!.id, index * 70);
  assert.ok(array.bins.every((bin) => bin.supply === 0n));
  ok(`Bin-Array ${index} angelegt (Miete ${account.lamports} Lamports), gelesen mit Index und Paar, ${units} Compute Units`);
}

console.log(`\n${passed} ✔ (Meteora DLMM)`);
