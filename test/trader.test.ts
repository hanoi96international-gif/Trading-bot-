import assert from 'node:assert/strict';
import test from 'node:test';
import { rangeShare } from '../src/app/trader.ts';

// price 1 (raw units), range ±10 %: sqrt of the bounds
const sqrtA = Math.sqrt(0.9);
const sqrtB = Math.sqrt(1.1);

test('rangeShare: the position takes all of a budget in the ratio of the range, little of a one-sided one', () => {
  // amounts per unit of liquidity at price 1
  const per0 = 1 - 1 / sqrtB;
  const per1 = 1 - sqrtA;
  assert.ok(Math.abs(rangeShare(per0 * 1000, per1 * 1000, 1, sqrtA, sqrtB) - 1) < 1e-9, 'im Verhältnis: alles');
  assert.equal(rangeShare(0, 1000, 1, sqrtA, sqrtB), 0, 'nur ein Token: nichts');
  // a tenth of the right amount of token0: liquidity 100 of 1000, (per0 + per1) / (per0 + 10 per1) of the value
  const share = rangeShare(per0 * 100, per1 * 1000, 1, sqrtA, sqrtB);
  assert.ok(Math.abs(share - (per0 + per1) / (per0 + 10 * per1)) < 1e-9, String(share));
  // nothing to put in
  assert.equal(rangeShare(0, 0, 1, sqrtA, sqrtB), 1);
});
