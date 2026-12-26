import assert from 'node:assert/strict';
import test from 'node:test';
import { axisRoom, historyStats, inPeriod, niceMax, parseHistory } from '../src/app/apy-chart.ts';
import { compactUsd, dotted, glue } from '../src/app/dom.ts';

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

test('the axis of a chart has room for its longest number', () => {
  assert.equal(axisRoom(['0 %', '25 %', '50 %']), 44);
  assert.ok(axisRoom(['0 $', '2,5 Mio. $', '5 Mio. $']) >= 60);
  assert.ok(axisRoom([compactUsd(0), compactUsd(250_000), compactUsd(500_000)]) >= 60);
  assert.equal(compactUsd(0), '0 $');
});

test('compactUsd: kurze Beträge, auch an den Grenzen', () => {
  assert.equal(compactUsd(883.4), '883 $');
  assert.equal(compactUsd(12.345), '12,35 $');
  assert.equal(compactUsd(850_000), '850 Tsd. $');
  assert.equal(compactUsd(999_700), '1 Mio. $', 'nicht „1.000 Tsd. $“');
  assert.equal(compactUsd(999_960_000), '1 Mrd. $');
  assert.equal(compactUsd(12_345_678), '12,3 Mio. $');
});

test('glue: Zahl und Einheit bleiben in einer Zeile', () => {
  const _ = '\u00a0';
  assert.equal(glue('TVL 3,1 Mio. $, 45,70 $ und 12 %'), `TVL 3,1${_}Mio.${_}$, 45,70${_}$ und 12${_}%`);
  assert.equal(glue('letzter vor 8 min, in 21 h, etwa 40 s'), `letzter vor 8${_}min, in 21${_}h, etwa 40${_}s`);
  assert.equal(glue('1 mindestens, 2 hinten, 3 sofort'), '1 mindestens, 2 hinten, 3 sofort');
  assert.equal(glue('Ø 30 Tage'), `Ø${_}30 Tage`);
});

test('facts in one line break after a dot, never inside a time', () => {
  assert.equal(dotted(['Aero CL100', 'Base', 'vor 5 min']), 'Aero CL100\u00a0· Base\u00a0· vor\u00a05\u00a0min');
  assert.equal(dotted(['', undefined, false, 'WETH/USDC', '26.12., 10:15']), 'WETH/USDC\u00a0· 26.12.,\u00a010:15');
  // (a long fact stays breakable, also one that begins with a number)
  assert.equal(dotted(['12 Token mit einem langen Namen auf Base']), '12 Token mit einem langen Namen auf Base');
});
