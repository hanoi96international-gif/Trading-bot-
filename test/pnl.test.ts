import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PnlSource, addSample, closeRecord, emptyStats, finalResult, joinStats, keepValue, positionResult, profitAndLoss, resultTotal, successorScore, sampleOf, settleGas, totalProfitAndLoss } from '../src/pnl.ts';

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

test('the result stays while a position cannot be valued: the last value known, with gas and payouts since', () => {
  const start = Date.UTC(2026, 11, 1);
  const stats = emptyStats('USD', start);
  addSample(stats, 1000, start);
  addSample(stats, 1030, start + 5 * HOUR);
  stats.gas += 2;
  const now = start + 6 * HOUR;
  const total = (result: ReturnType<typeof positionResult>) => result!.pnl.find((entry) => entry.key === 'gesamt')!.amount;
  // right after a start of the app nothing is read yet: the newest sample
  const kept = positionResult(stats, now);
  assert.equal(total(kept), 28);
  assert.equal(kept!.asOf, start + 5 * HOUR);
  assert.equal(kept!.since, start);
  // in the middle of a rebalance: the value just before it
  const busy = positionResult(stats, now, undefined, { t: now - 60_000, v: 1040 });
  assert.equal(total(busy), 38);
  assert.equal(busy!.asOf, now - 60_000);
  // read again: live
  const live = positionResult(stats, now, 1050);
  assert.equal(total(live), 48);
  assert.equal(live!.asOf, undefined);
  assert.equal(positionResult(emptyStats('USD', start), now, 5), undefined, 'ohne aufgezeichneten Wert kein Ergebnis');
  // the total counts positions with an older value too
  const sources = { list: [{ stats, current: kept!.value }], value: kept!.value, positions: 1, ended: 0, skipped: 0, older: 1 };
  const sum = resultTotal(sources, now)!;
  assert.equal(sum.pnl[sum.pnl.length - 1]!.amount, 28);
  assert.deepEqual([sum.value, sum.positions, sum.older], [1030, 1, 1]);
});

test('a position opened anew goes on with the record of the one before it', () => {
  const start = Date.UTC(2026, 11, 1);
  const before = emptyStats('USD', start);
  addSample(before, 1000, start);
  addSample(before, 1100, start + 10 * HOUR);
  before.gas = 3;
  before.payout = 5;
  const begin = start + 12 * HOUR;
  const after = (value: number) => {
    const stats = emptyStats('USD', begin);
    addSample(stats, value, begin);
    stats.gas = 1;
    addSample(stats, value + 10, begin + 2 * HOUR);
    return stats;
  };
  const amount = (stats: NonNullable<ReturnType<typeof joinStats>>, current: number) => profitAndLoss(stats, current, begin + 3 * HOUR).find((entry) => entry.key === 'gesamt')!.amount;
  // rebalanced on another device: 1.100 $ became 1.080 $ on the way, that is part of the result
  const same = joinStats(before, after(1080))!;
  assert.equal(same.samples.length, 4);
  assert.equal(same.since, start);
  assert.equal(amount(same, 1095), 1095 - 1000 + 5 - 3 - 1);
  // 800 $ more put in meanwhile: that is money, not a profit
  const more = joinStats(before, after(1900))!;
  assert.equal(amount(more, 1915), 1100 - 1000 + 5 - 3 + (1915 - 1900) - 1);
  // unless the bot moved the position itself: then whatever it lost on the way counts
  assert.equal(amount(joinStats(before, after(800), true)!, 815), 815 - 1000 + 5 - 3 - 1);
  assert.equal(joinStats(before, { ...after(1080), unit: 'WETH' }), undefined);
  assert.equal(joinStats(after(1080), before), undefined, 'die neue Aufzeichnung muss danach beginnen');
});

test('only a position that starts soon after the other one, with a similar value, takes its place', () => {
  const last = { t: 1000 * HOUR, v: 1000 };
  assert.ok(successorScore(last, { t: last.t + HOUR, v: 1010 })! < successorScore(last, { t: last.t + HOUR, v: 1300 })!);
  assert.equal(successorScore(last, { t: last.t - HOUR, v: 1000 }), undefined, 'gab es schon vorher');
  assert.equal(successorScore(last, { t: last.t + 8 * 24 * HOUR, v: 1000 }), undefined, 'eine Woche später');
  assert.equal(successorScore(last, { t: last.t + HOUR, v: 2100 }), undefined, 'mehr als doppelt so groß');
  assert.equal(successorScore(last, { t: last.t + HOUR, v: 450 }), undefined);
});

test('percentages of an interval that is only partly recorded relate to the money that was in, not to a sliver of it', () => {
  const now = 100 * DAY;
  const hour = DAY / 24;
  // two positions of 1,000 $ recorded for an hour, +10 $ each: +1 % in the last 24 hours, not +24 %
  const source = (): PnlSource => ({ stats: { ...emptyStats('USD', now - hour), samples: [{ t: now - hour, v: 1000, g: 0, p: 0 }] }, current: 1010 });
  const day = totalProfitAndLoss([source(), source()], now).find((entry) => entry.key === 'tag')!;
  assert.equal(day.amount, 20);
  assert.ok(Math.abs(day.percent! - 1) < 1e-9, String(day.percent));
  assert.equal(day.partial, true);
});

test('a position that cannot be read: money taken out (or put in) since its last value is no profit (or loss)', () => {
  const start = Date.UTC(2026, 11, 1);
  const stats = emptyStats('USD', start);
  addSample(stats, 5000, start);
  addSample(stats, 5050, start + 5 * HOUR);
  const amount = (result: ReturnType<typeof positionResult>) => result!.pnl.find((entry) => entry.key === 'gesamt')!.amount;
  // 1,800 $ went to the wallet, then the app starts without a network
  stats.payout += 1800;
  const kept = positionResult(stats, start + 6 * HOUR)!;
  assert.equal(amount(kept), 50);
  assert.equal(kept.value, 3250, 'der Wert ohne das Entnommene');
  assert.equal(kept.asOf, start + 5 * HOUR);
  // the value just before a rebalance is newer than the last sample and knows its payouts
  assert.equal(amount(positionResult(stats, start + 6 * HOUR, undefined, { t: start + 5.5 * HOUR, v: 3260, p: 1800 })), 60);
  // put in: the same the other way round
  stats.payout -= 1000;
  assert.equal(positionResult(stats, start + 7 * HOUR)!.value, 4250);
  assert.equal(amount(positionResult(stats, start + 7 * HOUR)), 50);
  // all of it taken out: nothing below zero
  stats.payout += 9000;
  assert.equal(positionResult(stats, start + 7 * HOUR)!.value, 0);
});

test('gas paid while no price was known is named, and kept when two records are joined', () => {
  const start = Date.UTC(2026, 11, 1);
  const first = emptyStats('USD', start);
  addSample(first, 100, start);
  assert.equal(positionResult(first, start + HOUR)!.gasOpen, undefined);
  first.gasOpen = 0.002;
  assert.equal(positionResult(first, start + HOUR)!.gasOpen, 0.002);
  const second = emptyStats('USD', start + HOUR);
  addSample(second, 101, start + HOUR);
  second.gasOpen = 0.001;
  assert.ok(Math.abs(joinStats(first, second)!.gasOpen! - 0.003) < 1e-12);
});

test('gas without a price stays in the total of all positions, by coin: never a zero', () => {
  const at = Date.UTC(2026, 11, 1);
  const source = (coin: string, gasOpen?: number): PnlSource => {
    const stats = emptyStats('USD', at);
    addSample(stats, 100, at);
    if (gasOpen) stats.gasOpen = gasOpen;
    return { stats, current: 100, coin };
  };
  const total = (list: PnlSource[]) => resultTotal({ list, value: 100, positions: list.length, ended: 0, skipped: 0, older: 0 }, at + HOUR)!;
  assert.equal(total([source('ETH')]).gasOpen, undefined);
  assert.deepEqual(total([source('ETH', 0.25), source('BNB', 0.5), source('ETH', 0.5)]).gasOpen, { ETH: 0.75, BNB: 0.5 });
});

test('the last value read is kept for a restart, but not saved at every look', () => {
  const at = Date.UTC(2026, 11, 1);
  const minute = 60_000;
  const stats = emptyStats('USD', at);
  addSample(stats, 1000, at);
  assert.equal(keepValue(stats, sampleOf(stats, 1000, at)), true);
  assert.equal(keepValue(stats, sampleOf(stats, 1001, at + minute)), false, 'kaum bewegt');
  assert.equal(keepValue(stats, sampleOf(stats, 1040, at + 2 * minute)), true, 'deutlich bewegt');
  assert.equal(keepValue(stats, sampleOf(stats, 1040, at + 6 * minute)), false);
  assert.equal(keepValue(stats, sampleOf(stats, 1040, at + 7 * minute)), true, 'nach fünf Minuten');
  // money taken out changes what the value means: kept at once
  stats.payout += 1;
  assert.equal(keepValue(stats, sampleOf(stats, 1039, at + 8 * minute)), true);
  assert.equal(stats.samples.length, 1);
  // after a restart: that value, not the first one
  const saved = JSON.parse(JSON.stringify(stats)) as typeof stats;
  const result = positionResult(saved, at + 30 * minute)!;
  assert.equal(result.asOf, at + 8 * minute);
  assert.equal(result.pnl.find((entry) => entry.key === 'gesamt')!.amount, 40);
  // an ended position's last sample is its last value, also when only the saved record is left
  const closed = closeRecord(saved);
  assert.deepEqual(closed.samples.map((sample) => sample.v), [1000, 1039]);
  assert.equal(closed.last, undefined);
  assert.equal(finalResult(closed)!.amount, 40);
  assert.equal(saved.samples.length, 1, 'eine Kopie');
  // taken up by the position that follows, on the joined record's terms
  const next = emptyStats('USD', at + HOUR);
  addSample(next, 1039, at + HOUR);
  keepValue(next, sampleOf(next, 1050, at + HOUR + minute));
  const joined = joinStats(closed, next, true)!;
  assert.equal(joined.last!.v, 1050);
  assert.equal(joined.last!.p, 1);
});

test('gas of an ended position gets its price afterwards, once', () => {
  const at = Date.UTC(2026, 11, 1);
  const stats = emptyStats('USD', at);
  addSample(stats, 100, at);
  addSample(stats, 110, at + HOUR);
  stats.gasOpen = 0.001;
  assert.equal(finalResult(stats)!.amount, 10);
  assert.equal(settleGas(stats, 0), false, 'ohne Kurs bleibt es offen');
  assert.equal(settleGas(stats, 3000), true);
  assert.equal(finalResult(stats)!.amount, 7);
  assert.equal(stats.gasOpen, undefined);
  assert.equal(settleGas(stats, 3000), false);
  assert.equal(finalResult(stats)!.amount, 7);
  const total = resultTotal({ list: [{ stats }], value: 0, positions: 0, ended: 1, skipped: 0, older: 0 }, at + 2 * HOUR)!;
  assert.equal(total.gasOpen, undefined);
  assert.equal(total.pnl.find((entry) => entry.key === 'gesamt')!.amount, 7);
});
