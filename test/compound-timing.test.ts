import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compoundTarget, hoursToTarget } from '../src/compound-timing.ts';

test('compound target: sqrt(2 × gas × value), nothing without gas or value', () => {
  // 10.000 $ on Ethereum with 7 $ gas a compound: at about 374 $ of earnings
  assert.ok(Math.abs(compoundTarget(10_000, 7) - Math.sqrt(140_000)) < 1e-9);
  assert.ok(Math.abs(compoundTarget(300, 0.07) - Math.sqrt(42)) < 1e-9);
  assert.equal(compoundTarget(0, 7), 0);
  assert.equal(compoundTarget(10_000, 0), 0);
  assert.equal(compoundTarget(Number.NaN, 7), 0);
});

test('hours to the target from the APR', () => {
  // 8.760 $ at 100 % earn 1 $ an hour: 10 $ missing are 10 hours
  assert.equal(hoursToTarget(8_760, 5, 15, 100), 10);
  assert.equal(hoursToTarget(8_760, 20, 15, 100), 0);
  assert.equal(hoursToTarget(8_760, 5, 15, undefined), undefined);
  assert.equal(hoursToTarget(8_760, 5, 15, 0), undefined);
});
