import assert from 'node:assert/strict';
import test from 'node:test';
import { historyStats, inPeriod, niceMax, parseHistory } from '../src/app/apy-chart.ts';

const day = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000).toISOString();

test('parseHistory keeps days with APY and TVL, sorted, and drops broken entries', () => {
  const points = parseHistory({
    status: 'success',
    data: [
      { timestamp: day(2), tvlUsd: 300, apy: 3, apyBase: 2, apyReward: 1 },
      { timestamp: day(0), tvlUsd: 100, apy: 5, apyBase: 5, apyReward: null },
      { timestamp: 'kein Datum', tvlUsd: 1, apy: 1 },
      { timestamp: day(1), tvlUsd: null, apy: 4 },
      { timestamp: day(3), tvlUsd: 400, apy: 'viel' },
    ],
  });
  assert.deepEqual(
    points.map((point) => [point.apy, point.tvlUsd, point.apyReward]),
    [
      [5, 100, undefined],
      [3, 300, 1],
    ],
  );
  assert.deepEqual(parseHistory({ status: 'error' }), []);
  assert.deepEqual(parseHistory(undefined), []);
});

test('inPeriod counts back from the newest day, historyStats sums it up', () => {
  const points = parseHistory({ data: Array.from({ length: 100 }, (_, n) => ({ timestamp: day(n), tvlUsd: 1000 + n * 10, apy: n % 10 })) });
  assert.equal(inPeriod(points, '30d').length, 30);
  assert.equal(inPeriod(points, '90d').length, 90);
  assert.equal(inPeriod(points, '1y').length, 100);
  assert.equal(inPeriod([], 'all').length, 0);
  const stats = historyStats(inPeriod(points, '30d'))!;
  assert.equal(stats.now, 9);
  assert.equal(stats.min, 0);
  assert.equal(stats.max, 9);
  assert.equal(stats.mean, 4.5);
  assert.ok(Math.abs(stats.tvlChange! - (1990 / 1700 - 1)) < 1e-12);
  assert.equal(historyStats([]), undefined);
});

test('niceMax rounds the top of the axis up to 1, 2, 2.5 or 5 times a power of ten', () => {
  assert.equal(niceMax(7.3), 10);
  assert.equal(niceMax(1.8), 2);
  assert.equal(niceMax(2.2), 2.5);
  assert.equal(niceMax(43), 50);
  assert.equal(niceMax(120_000_000), 200_000_000);
  assert.equal(niceMax(0), 1);
});
