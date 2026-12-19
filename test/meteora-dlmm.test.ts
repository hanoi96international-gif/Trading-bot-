// Meteora DLMM: reading a real pair and bin array of mainnet, the arithmetic of bins and fees, and the instructions'
// data and accounts (the instructions themselves run against the real program in e2e/solana-meteora-test.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeBase64 } from '../src/solana/base.ts';
import { anchorDiscriminator } from '../src/solana/layout.ts';
import {
  METEORA_DLMM_PROGRAM,
  addLiquidity,
  binArrayIndex,
  binArraysFor,
  binAtPrice,
  binPrice,
  binsForPercent,
  bitmapExtensionFor,
  feeFraction,
  meteoraBinArrayAddress,
  parseDlmmBinArray,
  parseDlmmPair,
  percentOfBins,
  rangeAround,
  removeLiquidity,
  supportsLimitOrders,
} from '../src/solana/meteora-dlmm.ts';
import { USDC_MINT, WSOL_MINT } from '../src/solana/programs.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/meteora-sol-usdc.json', import.meta.url), 'utf8')) as {
  pair: { address: string; data: string };
  binArray: { address: string; data: string };
};
const pair = parseDlmmPair(fixture.pair.address, decodeBase64(fixture.pair.data));

test('Meteora: a real pair (SOL/USDC, bin step 1) and one of its bin arrays', () => {
  assert.equal(pair.mintX, WSOL_MINT);
  assert.equal(pair.mintY, USDC_MINT);
  assert.equal(pair.binStep, 1);
  assert.equal(pair.activeId, -28229);
  assert.equal(pair.status, 0);
  assert.deepEqual(pair.rewards, []);
  assert.equal(supportsLimitOrders(pair), true);
  // base fee 10000 × 1 × 10 = 0.01 %, plus the variable part from the volatility at that time
  assert.ok(feeFraction(pair) >= 0.0001 && feeFraction(pair) < 0.001, String(feeFraction(pair)));
  assert.equal(binArrayIndex(pair.activeId), -404);
  assert.equal(meteoraBinArrayAddress(pair.address, -404), fixture.binArray.address);

  const array = parseDlmmBinArray(fixture.binArray.address, decodeBase64(fixture.binArray.data), supportsLimitOrders(pair));
  assert.equal(array.index, -404);
  assert.equal(array.pair, pair.address);
  const active = array.bins.find((bin) => bin.id === pair.activeId)!;
  // the chain's price of the bin (Q64.64) is (1 + step)^id; raw USDC per lamport, about 59 $ per SOL
  const price = Number(active.priceX64) / 2 ** 64;
  assert.ok(Math.abs(price / binPrice(pair.activeId, 1) - 1) < 1e-9);
  assert.ok(price * 1e3 > 20 && price * 1e3 < 500);
  assert.equal(binAtPrice(price, 1), pair.activeId);
  // bins far below the price hold only USDC (the two accounts were read a few seconds apart, the price moved a little)
  assert.ok(array.bins.filter((bin) => bin.id < pair.activeId - 10 && bin.supply > 0n).every((bin) => bin.amountX === 0n));
});

test('Meteora: ranges in bins', () => {
  assert.deepEqual(rangeAround(100, 21), { lowerBinId: 90, upperBinId: 110 });
  assert.deepEqual(rangeAround(-5, 4), { lowerBinId: -6, upperBinId: -3 });
  // ±5 % at a bin step of 20 (0.2 %): 24 bins each side (1.002^24 = 1.049)
  assert.deepEqual(binsForPercent(5, 20), { side: 24, capped: false });
  // at a step of 1 one position of 70 bins holds only ±0.34 %
  assert.deepEqual(binsForPercent(5, 1), { side: 34, capped: true });
  assert.ok(Math.abs(percentOfBins(24, 20) - 4.910) < 0.01);
  assert.equal(binArrayIndex(-1), -1);
  assert.equal(binArrayIndex(-70), -1);
  assert.equal(binArrayIndex(-71), -2);
  assert.equal(binArrayIndex(69), 0);
  assert.deepEqual(
    binArraysFor(pair.address, -28240, -28200).map((a) => a.index),
    [-404, -403],
  );
  assert.equal(bitmapExtensionFor(pair.address, -28240, -28200), METEORA_DLMM_PROGRAM);
  assert.notEqual(bitmapExtensionFor(pair.address, -36_000, -35_900), METEORA_DLMM_PROGRAM);
});

test('Meteora: instruction data', () => {
  const tokens = { owner: pair.reserveX, pair, accountX: pair.reserveX, accountY: pair.reserveY };
  const add = addLiquidity(tokens, pair.oracle, -28220, -28200, 5n, 7n, 3);
  assert.deepEqual([...add.data.subarray(0, 8)], [...anchorDiscriminator('global', 'add_liquidity_by_strategy2')]);
  // amounts, active bin, slippage, range, strategy (SpotImBalanced = 6), 64 bytes of parameters, no hooks
  assert.equal(add.data.length, 8 + 8 + 8 + 4 + 4 + 4 + 4 + 1 + 64 + 4);
  assert.equal(add.data[8 + 8 + 8 + 4 + 4 + 4 + 4], 6);
  // the bin arrays of the range (-28220 is in -404, -28200 in -403) come last, writable
  assert.deepEqual(
    add.keys.slice(-2).map((key) => [key.pubkey, key.isWritable]),
    [
      [meteoraBinArrayAddress(pair.address, -404), true],
      [meteoraBinArrayAddress(pair.address, -403), true],
    ],
  );
  const remove = removeLiquidity(tokens, pair.oracle, -28220, -28200, 10_000);
  assert.deepEqual([...remove.data.subarray(0, 8)], [...anchorDiscriminator('global', 'remove_liquidity_by_range2')]);
  assert.equal(new DataView(remove.data.buffer, remove.data.byteOffset).getUint16(16, true), 10_000);
});
