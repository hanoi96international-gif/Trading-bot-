// What the user pays in or takes out is neither profit nor loss, wherever it was done; what it costs on the way is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type EarningsLook, earningsView, observe } from '../src/earnings.ts';
import { addSample, bookForeignFlows, bookIncrease, emptyStats, joinStats, positionResult, recordOpening } from '../src/pnl.ts';
import type { PositionLook, Stats } from '../src/state.ts';

const T0 = Date.UTC(2026, 11, 1);
const HOUR = 3_600_000;
const near = (actual: number | undefined, expected: number, text?: string) => assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-6, `${text ?? ''} ${actual} statt ${expected}`);
const gain = (stats: Stats, now: number, value: number) => positionResult(stats, now, value)!.pnl.find((entry) => entry.key === 'gesamt')!.amount;
const look = (eth: number, usdc: number, price = 3000, fees1 = 0, liquidity = 1000, id = '1'): PositionLook => ({
  id,
  liquidity: String(liquidity),
  amount0: eth,
  amount1: usdc,
  fees0: 0,
  fees1,
  rewards: 0,
  price0: price,
  price1: 1,
});
const worth = (now: PositionLook) => now.amount0 * now.price0 + now.amount1 + now.fees1;
const observed = (stats: Stats, now: PositionLook, at: number) => {
  const seen: EarningsLook = { open: { id: now.id, fees0: 0, fees1: now.fees1, rewards: 0 }, total0: now.amount0, total1: now.amount1 + now.fees1, price0: now.price0, price1: 1, value: worth(now) };
  stats.earn = observe(stats.earn, seen, at, stats.gas, stats.payout);
};

test('Anlegen in der App: der Weg hinein ist der erste Verlust', () => {
  const stats = emptyStats('USD', T0);
  const first = look(1, 2985);
  observed(stats, first, T0 + 60_000);
  assert.ok(recordOpening(stats, { at: T0, usd: 6000 }, worth(first)));
  addSample(stats, worth(first), T0 + 60_000);
  near(gain(stats, T0 + 60_000, worth(first)), -15);
  assert.equal(stats.opened, true);
  const view = earningsView(stats.earn, worth(first), stats.gas, stats.payout, T0 + 60_000)!;
  near(view.entry, 15);
  near(view.result, -15);
  near(view.range, 0, 'der Rest ist nicht die Range');
  // a second time it changes nothing
  assert.equal(recordOpening(stats, { at: T0, usd: 9000 }, 1), false);
  // the first look was faster than the sum: it goes in front all the same
  const late = emptyStats('USD', T0);
  observed(late, first, T0 + 500);
  addSample(late, worth(first), T0 + 500);
  assert.ok(recordOpening(late, { at: T0, usd: 6000 }, worth(first)));
  near(gain(late, T0 + 60_000, worth(first)), -15);
  near(earningsView(late.earn, worth(first), late.gas, late.payout, T0 + 60_000)!.entry, 15);
  // something else moved in the wallet at the same time: not taken for the price of the position
  assert.equal(recordOpening(emptyStats('USD', T0), { at: T0, usd: 500 }, worth(first)), false);
  assert.equal(recordOpening(emptyStats('USD', T0), { at: T0, usd: 60_000 }, worth(first)), false);
});

test('Erhöhen: eingezahltes Geld ist kein Gewinn, seine Kosten sind Verlust', () => {
  const stats = emptyStats('USD', T0);
  observed(stats, look(1, 3000), T0);
  addSample(stats, 6000, T0);
  bookIncrease(stats, 1000, { amount0: 0.165, amount1: 499, value: 994 });
  const now = look(1.165, 3499);
  observed(stats, now, T0 + HOUR);
  near(gain(stats, T0 + HOUR, worth(now)), -6);
  const view = earningsView(stats.earn, worth(now), 0, stats.payout, T0 + HOUR)!;
  near(view.entry, 6);
  near(view.hold, 0);
  near(view.range, 0);
});

test('Außerhalb der App eingezahlt, herausgenommen, abgeholt: weder Gewinn noch Verlust', () => {
  const stats = emptyStats('USD', T0);
  addSample(stats, 6000, T0);
  assert.equal(bookForeignFlows(stats, look(1, 3000)), undefined, 'der erste Blick');
  // half as much again
  let moved = bookForeignFlows(stats, look(1.5, 4500, 3000, 0, 1500))!;
  near(moved.paid, 3000);
  near(gain(stats, T0 + HOUR, 9000), 0);
  // 20 $ of fees earned: profit, not booked as anything else
  assert.equal(bookForeignFlows(stats, look(1.5, 4500, 3000, 20, 1500)), undefined);
  near(gain(stats, T0 + HOUR, 9020), 20);
  // they are collected on the DEX's page, with a third of the liquidity
  moved = bookForeignFlows(stats, look(1, 3000, 3000, 0, 1000))!;
  near(moved.taken, 3000);
  near(moved.claimed, 20);
  near(gain(stats, T0 + HOUR, 6000), 20);
  // another position after a rebalance: nothing to compare with
  assert.equal(bookForeignFlows(stats, look(3, 9000, 3000, 0, 5000, '2')), undefined);
});

test('Nachfolger einer beendeten Position: dazugelegtes Geld zählt nicht als Gewinn, Kursänderung schon', () => {
  const before = emptyStats('USD', T0);
  addSample(before, 6000, T0);
  addSample(before, 6300, T0 + 2 * HOUR);
  before.look = look(1, 3300);
  const follow = (first: PositionLook) => {
    const after = emptyStats('USD', T0 + 3 * HOUR);
    addSample(after, worth(first), T0 + 3 * HOUR);
    after.look = first;
    return gain(joinStats(before, after)!, T0 + 3 * HOUR, worth(first));
  };
  // the same tokens at a higher price
  near(follow(look(1, 3300, 3200, 0, 1000, '2')), 500);
  // 600 $ more in it: under the old rule (20 %) that was a profit
  near(follow(look(1, 3900, 3000, 0, 1100, '2')), 300);
  // what the way over costs stays a loss
  near(follow(look(1, 3280, 3000, 0, 990, '2')), 280);
});
