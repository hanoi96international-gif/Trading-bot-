import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeWorthIt } from '../src/rebalancer.ts';

test('way of an aggregator: taken when it brings more than its extra gas', () => {
  // 0.05 % more of 2,500 $ against 0.01 $ of gas
  assert.equal(routeWorthIt(0.0005, { value: 1.25, gas: 0.01 }), true);
  // the gas eats the better price (half as much again is asked for)
  assert.equal(routeWorthIt(0.0005, { value: 1.25, gas: 1 }), false);
  // a difference inside the noise of two quotes
  assert.equal(routeWorthIt(0.00005, { value: 5, gas: 0 }), false);
  // worse than the own pool
  assert.equal(routeWorthIt(-0.001, { value: -2, gas: 0 }), false);
});

test('way of an aggregator without dollar prices: only a clear advantage', () => {
  assert.equal(routeWorthIt(0.0005, undefined), false);
  assert.equal(routeWorthIt(0.002, undefined), true);
});
