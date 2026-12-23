import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WORTH_KEEP_MS, WORTH_STEP_MS, type WorthPart, addWorth, moneyMoved, parseWorth, worthChange } from '../src/app/worth-history.ts';

const T0 = Date.UTC(2026, 11, 1);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Tokens at a price each: key → [amount, price]. */
const tokens = (list: Record<string, [number, number]>): WorthPart[] => Object.entries(list).map(([key, [amount, price]]) => ({ key, usd: amount * price, amount }));
const position = (id: string, usd: number, gain: number): WorthPart => ({ key: `pos:${id}`, usd, gain });
/** Only dollars of one source without amounts: every change is a gain. */
const usd = (value: number): WorthPart[] => [{ key: 'vault:1', usd: value }];
const near = (value: number, wanted: number, text: string) => assert.ok(Math.abs(value - wanted) < 0.011, `${text}: ${value} statt ${wanted}`);

test('worth history: a point every half hour, the newest value moves along', () => {
  let history = addWorth(undefined, usd(1000), T0);
  history = addWorth(history, usd(1001), T0 + 5 * MIN);
  // within the half hour after the first point the last one moves along
  history = addWorth(history, usd(1002), T0 + 10 * MIN);
  assert.deepEqual(history.points, [
    [T0, 1000],
    [T0 + 10 * MIN, 1002],
  ]);
  history = addWorth(history, usd(1010), T0 + WORTH_STEP_MS + MIN);
  assert.equal(history.points.length, 3);
  // old points go
  const later = addWorth(history, usd(1100), T0 + WORTH_KEEP_MS + 20 * MIN);
  assert.ok(later.points.every(([t]) => t >= T0 + 20 * MIN));
  assert.deepEqual(parseWorth(JSON.stringify(history)), history);
  assert.equal(parseWorth('{bad'), undefined);
});

test('worth history: the change over a span, from the start of a younger line', () => {
  let history = addWorth(undefined, usd(1000), T0);
  for (let hour = 1; hour <= 72; hour++) history = addWorth(history, usd(1000 + hour), T0 + hour * HOUR);
  const now = T0 + 72 * HOUR;
  const day = worthChange(history, now, DAY)!;
  assert.equal(day.change, 24);
  assert.ok(Math.abs(day.share - 24 / 1048) < 1e-12);
  assert.equal(day.since, T0 + 48 * HOUR);
  assert.equal(day.moved, 0);
  // the line is younger than a week: from its first point
  const week = worthChange(history, now, 7 * DAY)!;
  assert.equal(week.since, T0);
  assert.equal(week.change, 72);
  assert.equal(worthChange(addWorth(undefined, usd(1), T0), now, 1000), undefined);
});

test('worth history: the start of the app reads chain after chain: the line goes on, nothing of it is a gain or loss', () => {
  const all = { '8453:eth': [1, 3000], '42161:eth': [0.5, 3000], 'solana:sol': [10, 200] } as Record<string, [number, number]>;
  let history = addWorth(undefined, tokens(all), T0);
  history = addWorth(history, tokens(all), T0 + DAY);
  // a start of the app the next day: first Base alone, then Arbitrum, then Solana; ETH rose by 1 %
  const risen = { '8453:eth': [1, 3030], '42161:eth': [0.5, 3030], 'solana:sol': [10, 200] } as Record<string, [number, number]>;
  const only = (...keys: string[]) => tokens(Object.fromEntries(keys.map((key) => [key, risen[key]!])));
  const at = T0 + 2 * DAY;
  history = addWorth(history, only('8453:eth'), at);
  near(worthChange(history, at, DAY)!.change, 30, 'nur Base gelesen');
  history = addWorth(history, only('8453:eth', '42161:eth'), at + 2_000);
  history = addWorth(history, only('8453:eth', '42161:eth', 'solana:sol'), at + 4_000);
  assert.equal(history.points[0]![0], T0, 'der Verlauf bleibt');
  const change = worthChange(history, at + 4_000, DAY)!;
  assert.equal(change.since, T0 + DAY);
  // (what a chain gained while the app was closed is seen on the chain read first only)
  assert.ok(change.change >= 29.9 && change.change <= 45.1, String(change.change));
  assert.ok(Math.abs(change.moved) < 16);
});

test('worth history: a deposit is no gain, a transfer away no loss, the price and the swap are', () => {
  let history = addWorth(undefined, tokens({ eth: [1, 3000], usdc: [100, 1] }), T0);
  // 500 USDC come in while ETH falls by 1 %
  history = addWorth(history, tokens({ eth: [1, 2970], usdc: [600, 1] }), T0 + HOUR);
  let change = worthChange(history, T0 + HOUR)!;
  near(change.change, -30, 'Einzahlung');
  near(change.moved, 500, 'eingezahlt');
  // the chart does not jump: before the deposit as if it had been there
  assert.deepEqual(change.points.map(([, value]) => value), [3600, 3570]);
  // 200 USDC sent away
  history = addWorth(history, tokens({ eth: [1, 2970], usdc: [400, 1] }), T0 + 2 * HOUR);
  change = worthChange(history, T0 + 2 * HOUR)!;
  near(change.change, -30, 'Überweisung');
  near(change.moved, 300, 'beides zusammen');
  // 297 USDC into 0.099 ETH (worth 294.03): the swap cost 2.97
  history = addWorth(history, tokens({ eth: [1.099, 2970], usdc: [103, 1] }), T0 + 3 * HOUR);
  near(worthChange(history, T0 + 3 * HOUR)!.change, -32.97, 'Tausch');
  // into a token the wallet did not have
  history = addWorth(history, tokens({ eth: [1.099, 2970], usdc: [3, 1], spyx: [0.1, 995] }), T0 + 4 * HOUR);
  near(worthChange(history, T0 + 4 * HOUR)!.change, -33.47, 'Tausch in einen neuen Token');
});

test('worth history: positions opened, rebalanced, closed and found are money moved, their result counts', () => {
  const eth = (amount: number): [number, number] => [amount, 3000];
  let history = addWorth(undefined, tokens({ eth: eth(1) }), T0);
  // a position with 1500 $, opening it cost 3 $ and 0.6 $ of gas
  history = addWorth(history, [...tokens({ eth: eth(0.4998) }), position('a', 1497, -3.6)], T0 + HOUR);
  near(worthChange(history, T0 + HOUR)!.change, -3.6, 'Anlegen');
  near(worthChange(history, T0 + HOUR)!.moved, 0, 'nichts von außen');
  // it earns 10 $, a deposit of 20 $ in ETH comes in at the same time
  history = addWorth(history, [...tokens({ eth: eth(0.4998 + 20 / 3000) }), position('a', 1507, 6.4)], T0 + 2 * HOUR);
  near(worthChange(history, T0 + 2 * HOUR)!.change, 6.4, 'Ertrag neben einer Einzahlung');
  // another one is found that was there before (added to the app): no gain
  history = addWorth(history, [...tokens({ eth: eth(0.4998 + 20 / 3000) }), position('a', 1507, 6.4), position('b', 800, 0)], T0 + 3 * HOUR);
  near(worthChange(history, T0 + 3 * HOUR)!.change, 6.4, 'gefundene Position');
  // closed: its tokens come back
  history = addWorth(history, [...tokens({ eth: eth(0.4998 + 20 / 3000), usdc: [1506, 1] }), position('b', 800, 0)], T0 + 4 * HOUR);
  near(worthChange(history, T0 + 4 * HOUR)!.change, 5.4, 'aufgelöst');
});

test('worth history: a history of an older version goes on; its last step counts as money when it is large', () => {
  const old = parseWorth(JSON.stringify({ key: '[["8453"]]|true|false|0', points: [[T0, 1000], [T0 + HOUR, 1010]] }))!;
  assert.deepEqual(old, { points: [[T0, 1000], [T0 + HOUR, 1010]] });
  near(worthChange(addWorth(old, usd(1020), T0 + DAY), T0 + DAY)!.change, 20, 'kleiner Schritt');
  near(worthChange(addWorth(old, usd(2020), T0 + DAY), T0 + DAY)!.change, 10, 'großer Schritt');
});

test('worth history: from the point nearest to the start of the span', () => {
  let history = addWorth(undefined, usd(1000), T0);
  history = addWorth(history, usd(1100), T0 + 5 * DAY);
  history = addWorth(history, usd(1110), T0 + 5 * DAY + 20 * HOUR);
  // 24 h before the end lies 4 days after the first point, but only 4 h before the second
  const change = worthChange(history, T0 + 5 * DAY + 20 * HOUR, DAY)!;
  assert.deepEqual([change.since, change.change], [T0 + 5 * DAY, 10]);
});

test('worth history: a price that is missing for a moment is no loss', () => {
  const before = { eth: [3000, 1, null] as [number, number, null], x: [50, 5, null] as [number, number, null] };
  assert.equal(moneyMoved(before, tokens({ eth: [1, 3000] })), -50);
});
