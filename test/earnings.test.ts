import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Earnings, type EarningsLook, accrued, earningsView, observe, paidIn, sumEarnings, takenOut } from '../src/earnings.ts';
import { addSample, earnedWithin, emptyStats, joinStats, positionResult, resultTotal } from '../src/pnl.ts';
import type { Stats } from '../src/state.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const near = (actual: number | undefined, expected: number, text?: string) => assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-6, `${text ?? ''} ${actual} statt ${expected}`);

/** A look at a position of ETH and USDC. */
function look(change: Partial<{ id: string; eth: number; usdc: number; fees0: number; fees1: number; rewards: number; price: number; aero: number | undefined }> = {}): EarningsLook {
  const { id = '1', eth = 1, usdc = 2000, fees0 = 0, fees1 = 0, rewards = 0, price = 2000 } = change;
  const aero = 'aero' in change ? change.aero : 1;
  const total0 = eth + fees0;
  const total1 = usdc + fees1;
  return {
    open: { id, fees0, fees1, rewards },
    total0,
    total1,
    price0: price,
    price1: 1,
    ...(aero === undefined ? {} : { priceReward: aero }),
    value: total0 * price + total1 + rewards * (aero ?? 0),
  };
}

test('open earnings grow until they are collected; a small step back is a correction', () => {
  assert.equal(accrued(10, 12), 2);
  assert.equal(accrued(10, 1), 1, 'collected, one more since');
  near(accrued(10, 9.9), -0.1);
  assert.equal(accrued(0, 0), 0);
});

test('fees, rewards, costs, range and price add up to the result, also over a rebalance', () => {
  let record = observe(undefined, look({ fees1: 5 }), 0, 1, 0);
  assert.equal(record.fees, 0, 'what was open before the record is not earned in it');
  record = observe(record, look({ fees1: 9, rewards: 3 }), HOUR, 1, 0);
  near(record.fees, 4);
  near(record.rewards, 3);
  // the price rises: the position sold ETH, holding would have gained more
  record = observe(record, look({ eth: 0.5, usdc: 3050, fees1: 11, rewards: 6, price: 2200 }), 10 * HOUR, 1, 0);
  near(record.hold, 200, 'one held ETH, 200 dollars more');
  // rebalance: a new position with the money, 3 dollars of gas, 2 dollars lost in the swap
  record.swaps += 2;
  record = observe(record, look({ id: '2', eth: 0.9, usdc: 2184, fees1: 1, price: 2200 }), 12 * HOUR, 4, 0);
  near(record.fees, 7);
  near(record.rewards, 6);
  const value = 0.9 * 2200 + 2185;
  const view = earningsView(record, value, 4, 0, 12 * HOUR)!;
  near(view.earned, 13);
  near(view.gas, 3);
  near(view.result, value - 4005 - 3);
  near(view.hold + view.earned - view.gas - view.swaps + view.range, view.result, 'the parts add up');
  near(view.versusHold, view.result - 200);
  assert.ok(view.range < 0);
  // 13 dollars on about 4,100 in half a day
  assert.ok(view.apr! > 200 && view.apr! < 250, String(view.apr));
});

test('rewards without a price wait for one', () => {
  let record = observe(undefined, look({ rewards: 5, aero: undefined }), 0, 0, 0);
  record = observe(record, look({ rewards: 8, aero: undefined }), HOUR, 0, 0);
  assert.equal(record.rewards, 0);
  record = observe(record, look({ rewards: 9, aero: 2 }), 2 * HOUR, 0, 0);
  near(record.rewards, 18);
});

test('money paid in or taken out is no result of holding either', () => {
  let record = observe(undefined, look(), 0, 0, 0);
  paidIn(record, 0.5, 1000, 2000);
  record = observe(record, look({ eth: 1.5, usdc: 3000 }), HOUR, 0, -2000);
  near(record.hold, 0);
  let view = earningsView(record, 6000, 0, -2000, HOUR)!;
  near(view.result, 0);
  near(view.versusHold, 0);
  // half of it out at a price 10 % higher, then the price goes back
  record = observe(record, look({ eth: 1.5, usdc: 3000, price: 2200 }), 2 * HOUR, 0, -2000);
  near(record.hold, 300);
  takenOut(record, 3150, { price0: 2200, price1: 1 });
  record = observe(record, look({ eth: 0.75, usdc: 1500, price: 2200 }), 3 * HOUR, 0, 1150);
  near(record.hold, 300, 'taking out changes nothing');
  record = observe(record, look({ eth: 0.75, usdc: 1500, price: 2000 }), 4 * HOUR, 0, 1150);
  near(record.hold, 150, 'only the half still held lost');
  view = earningsView(record, 3000, 0, 1150, 4 * HOUR)!;
  near(view.result, 150);
  near(view.versusHold, 0);
  // only the value of a deposit is known (Solana): more of the same mix
  takenOut(record, -3000, { price0: 2000, price1: 1 });
  near(record.holding.amount0, 1.5);
});

function recorded(looks: { at: number; look: EarningsLook }[], unit = 'USD'): Stats {
  const stats = emptyStats(unit, looks[0]!.at);
  for (const { at, look: one } of looks) {
    stats.earn = observe(stats.earn, one, at, stats.gas, stats.payout);
    addSample(stats, one.value, at);
  }
  return stats;
}

test('the record goes on in the position that follows, in another pool or on another device', () => {
  const before = recorded([
    { at: 0, look: look() },
    { at: 2 * HOUR, look: look({ fees1: 10, price: 2100 }) },
  ]);
  const after = recorded([
    { at: 3 * HOUR, look: look({ id: '7', eth: 1, usdc: 2005, price: 2100 }) },
    { at: 5 * HOUR, look: look({ id: '7', eth: 1, usdc: 2005, fees1: 4, price: 2200 }) },
  ]);
  const joined = joinStats(before, after, true)!;
  const earn = joined.earn as Earnings;
  near(earn.fees, 14);
  near(earn.hold, 200);
  assert.equal(earn.since, 0);
  const result = positionResult(joined, 5 * HOUR, 4209)!;
  near(result.earnings!.result, 209);
  near(result.earnings!.versusHold, 9, 'ten and four earned, five lost on the way');
  assert.deepEqual(
    joined.samples.map((sample) => sample.e),
    [0, 10, 10, 14],
  );
  // it goes on after that
  joined.earn = observe(joined.earn, look({ id: '7', eth: 1, usdc: 2005, fees1: 6, price: 2100 }), 6 * HOUR, joined.gas, joined.payout);
  near(joined.earn.fees, 16);
  near(joined.earn.hold, 100);
  // a record of an older version has no earnings: they begin with the later one
  const old = { ...before, samples: before.samples.map(({ t, v, g, p }) => ({ t, v, g, p })) };
  delete old.earn;
  const younger = joinStats(old, after, true)!;
  near(younger.earn!.fees, 4);
  assert.equal(younger.earn!.since, 3 * HOUR);
  near(positionResult(younger, 5 * HOUR, 4209)!.earnings!.result, 104);
});

test('what was earned in the last day, and all positions together', () => {
  const stats = recorded(Array.from({ length: 73 }, (_, i) => ({ at: i * HOUR, look: look({ fees1: i }) })));
  near(earnedWithin(stats, DAY, 72 * HOUR), 24);
  near(earnedWithin(stats, 30 * DAY, 72 * HOUR), 72);
  assert.equal(earnedWithin(emptyStats('USD', 0), DAY, HOUR), undefined);
  const other = recorded([
    { at: 0, look: look() },
    { at: 72 * HOUR, look: look({ fees1: 8 }) },
  ]);
  const total = resultTotal({ list: [{ stats, current: 4072 }, { stats: other, current: 4008 }], value: 8080, positions: 2, ended: 0, skipped: 0, older: 0 }, 72 * HOUR)!;
  near(total.earnings!.earned, 80);
  near(total.earnings!.versusHold, 80);
  // 80 dollars on 8,000 in three days
  assert.ok(total.earnings!.apr! > 115 && total.earnings!.apr! < 125, String(total.earnings!.apr));
  assert.equal(sumEarnings([]), undefined);
});
