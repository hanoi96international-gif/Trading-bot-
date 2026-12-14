import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addSample, emptyStats, finalResult, profitAndLoss, totalProfitAndLoss } from '../src/pnl.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

test('samples are taken at most once an hour', () => {
  const stats = emptyStats('USD', 0);
  addSample(stats, 100, 0);
  addSample(stats, 101, HOUR - 1);
  addSample(stats, 102, HOUR);
  assert.deepEqual(
    stats.samples.map((sample) => sample.v),
    [100, 102],
  );
});

test('profit and loss: value change plus payouts minus gas since the start of each interval', () => {
  const stats = emptyStats('USD', 0);
  const start = 0;
  addSample(stats, 1000, start);
  // after 10 days: 2 $ gas paid, 5 $ rewards paid out
  stats.gas = 2;
  stats.payout = 5;
  addSample(stats, 1040, start + 9 * DAY);
  stats.gas = 3;
  const now = start + 10 * DAY;
  const pnl = Object.fromEntries(profitAndLoss(stats, 1050, now).map((entry) => [entry.key, entry]));
  // day: base is the sample of day 9 (1040, gas 2, payout 5)
  assert.equal(pnl.tag!.amount, 1050 - 1040 - 1);
  assert.equal(pnl.tag!.partial, false);
  // week: the latest sample at or before day 3 is the first one
  assert.equal(pnl.woche!.amount, 1050 - 1000 + 5 - 3);
  assert.equal(pnl.monat!.partial, true);
  assert.equal(pnl.gesamt!.amount, 52);
  assert.equal(pnl.gesamt!.base, 1000);
  assert.ok(Math.abs(pnl.gesamt!.percent! - 5.2) < 1e-9);
  assert.equal(pnl.gesamt!.partial, false);
});

test('old samples are thinned to one a day, the first one stays', () => {
  const stats = emptyStats('USD', 0);
  for (let hour = 0; hour <= 24 * 20; hour++) addSample(stats, 1000 + hour, hour * HOUR);
  const now = 20 * DAY;
  assert.equal(stats.samples[0]!.t, 0);
  const older = stats.samples.filter((sample) => now - sample.t > 2 * DAY);
  // one per day plus the first sample
  assert.ok(older.length <= 20, `${older.length} old samples`);
  const recent = stats.samples.filter((sample) => now - sample.t <= 2 * DAY);
  assert.equal(recent.length, 49);
  assert.equal(profitAndLoss(stats, 2000, now).find((entry) => entry.key === 'gesamt')!.amount, 1000);
});

test('after years of samples the cap still keeps the first one (base of "Gesamt")', () => {
  const stats = emptyStats('USD', 0);
  for (let day = 0; day <= 1100; day++) addSample(stats, 1000 + day, day * DAY);
  const now = 1100 * DAY;
  assert.ok(stats.samples.length <= 1000, `${stats.samples.length} samples`);
  assert.equal(stats.samples[0]!.t, 0);
  const gesamt = profitAndLoss(stats, 3000, now).find((entry) => entry.key === 'gesamt')!;
  assert.equal(gesamt.base, 1000);
  assert.equal(gesamt.amount, 2000);
});

test('total over positions adds amounts and bases', () => {
  const a = emptyStats('USD', 0);
  addSample(a, 100, 0);
  const b = emptyStats('USD', 0);
  addSample(b, 300, 0);
  const now = 2 * DAY;
  const total = totalProfitAndLoss([{ stats: a, current: 110 }, { stats: b, current: 290 }], now);
  const all = total.find((entry) => entry.key === 'gesamt')!;
  assert.equal(all.amount, 0);
  assert.equal(all.base, 400);
  assert.equal(total.find((entry) => entry.key === 'woche')!.partial, true);
  assert.equal(total.find((entry) => entry.key === 'tag')!.partial, false);
  assert.deepEqual(profitAndLoss(emptyStats('USD', 0), 5, now), []);
  assert.deepEqual(totalProfitAndLoss([{ stats: emptyStats('USD', 0), current: 5 }], now), []);
});

test('ended positions keep counting: their result stays in the intervals it falls into', () => {
  // A: 100 $ from day 0, ended on day 10 at 110 $ (2 $ gas); B: the money went on into B on day 10, now 115 $
  const a = emptyStats('USD', 0);
  addSample(a, 100, 0);
  a.gas = 2;
  addSample(a, 110, 10 * DAY);
  const b = emptyStats('USD', 10 * DAY);
  addSample(b, 110, 10 * DAY);
  const now = 20 * DAY;
  const total = Object.fromEntries(totalProfitAndLoss([{ stats: a }, { stats: b, current: 115 }], now).map((entry) => [entry.key, entry]));
  // all: +10 − 2 (A) + 5 (B)
  assert.equal(total.gesamt!.amount, 13);
  // the money counts once: 100 $ for the first half, 110 $ for the second (Modified Dietz)
  assert.ok(Math.abs(total.gesamt!.percent! - (13 / (100 - 110 * 0.5 + 110 * 0.5)) * 100) < 1e-9, String(total.gesamt!.percent));
  // last week: only B (A ended before)
  assert.equal(total.woche!.amount, 5);
  assert.equal(total.tag!.amount, 5);
  assert.equal(total.monat!.amount, 13);
  assert.equal(total.monat!.partial, true);
  assert.deepEqual(finalResult(a), { amount: 8, percent: 8, from: 0, to: 10 * DAY });
  assert.equal(finalResult(emptyStats('USD', 0)), undefined);
});
