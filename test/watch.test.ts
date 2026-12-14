import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type BotStatus, type PositionView, durationText, watchDelay } from '../src/rebalancer.ts';

function status(price: number, lower: number, upper: number, outOfRangeSince?: number): BotStatus {
  const position = {
    price,
    range: { priceLower: lower, priceUpper: upper },
    inRange: price >= lower && price < upper,
    empty: false,
    inWallet: true,
  } as unknown as PositionView;
  return { position, outOfRangeSince, manualRequested: false, compound: { hours: 24, requested: false }, history: [] };
}

test('out of range: checks every 15 s and exactly when the 60 s are over', () => {
  const now = 1_000_000;
  assert.equal(watchDelay(status(1.1, 1, 1.05, now), 60, now), 15);
  // 50 s waited: next check right after the remaining 10 s
  assert.equal(watchDelay(status(1.1, 1, 1.05, now - 50_000), 60, now), 11);
  assert.equal(watchDelay(status(1.1, 1, 1.05, now - 59_500), 60, now), 2);
  // waited long enough, no rebalance (daily limit, gas): every 30 s
  assert.equal(watchDelay(status(1.1, 1, 1.05, now - 120_000), 60, now), 30);
  // seen out of range, not yet marked (observe → automatic)
  assert.equal(watchDelay(status(1.1, 1, 1.05), 60, now), 15);
});

test('near the edge of the range every 20 s, in the middle no limit', () => {
  const now = 0;
  assert.equal(watchDelay(status(1.0247, 1, 1.05), 60, now), Number.POSITIVE_INFINITY);
  assert.equal(watchDelay(status(1.002, 1, 1.05), 60, now), 20);
  assert.equal(watchDelay(status(1.048, 1, 1.05), 60, now), 20);
  // narrow stable range (0.07 %): from anywhere in it
  assert.equal(watchDelay(status(1.07567, 1.0753, 1.07605), 60, now), 20);
  assert.equal(watchDelay(status(1.0247, 1, 1.05), 60, now), Number.POSITIVE_INFINITY);
  // not read yet (new position after a rebalance): soon
  assert.equal(watchDelay({ manualRequested: false, compound: { hours: 24, requested: false }, history: [] }, 60, now), 15);
});

test('waiting times as people say them', () => {
  assert.equal(durationText(60), '60 s');
  assert.equal(durationText(12.4), '12 s');
  assert.equal(durationText(300), '5 min');
  assert.equal(durationText(150), '2,5 min');
});
