import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WORTH_KEEP_MS, WORTH_STEP_MS, type WorthHistory, type WorthNow, addWorth, parseWorth, withUnread, worthChange } from '../src/app/worth-history.ts';

const T0 = Date.UTC(2026, 11, 1);
const MIN = 60_000;
const HOUR = 60 * MIN;

const look = (base: Record<string, [number, number?]>, more: Partial<WorthNow> = {}): WorthNow => ({
  tokens: { 'evm:8453': Object.fromEntries(Object.entries(base).map(([token, [amount, usd]]) => [token, { amount, usd }])) },
  accounts: {},
  positions: [],
  ended: [],
  ...more,
});
const near = (actual: number, expected: number, text?: string) => assert.ok(Math.abs(actual - expected) < 0.006, `${text ?? ''} ${actual} statt ${expected}`);
/** The history after these looks, one an hour. */
const run = (looks: WorthNow[]) => looks.reduce<WorthHistory | undefined>((history, now, i) => addWorth(history, T0 + i * HOUR, now), undefined)!;
/** Profit or loss and payments over all of it. */
const all = (history: WorthHistory) => worthChange(history, T0 + 1_000 * HOUR)!;

test('Gesamtguthaben: Kursänderungen sind Gewinn, Ein- und Auszahlungen nicht', () => {
  let change = all(run([look({ eth: [1, 3000], usdc: [500, 1] }), look({ eth: [1, 3300], usdc: [500, 1] })]));
  near(change.change, 300);
  near(change.share, 300 / 3500);
  near(change.flow, 0);
  // 1.000 USDC arrive while ETH falls
  change = all(run([look({ eth: [1, 3000] }), look({ eth: [1, 2900], usdc: [1000, 1] })]));
  near(change.change, -100);
  near(change.flow, 1000);
  // sent away
  change = all(run([look({ eth: [2, 3000] }), look({ eth: [1, 3000] })]));
  near(change.change, 0);
  near(change.flow, -3000);
});

test('Gesamtguthaben: Tausche und Gas sind Kosten, keine Auszahlung', () => {
  // 1.000 USDC into ETH, 4 $ lost on the way
  let change = all(run([look({ eth: [1, 3000], usdc: [1000, 1] }), look({ eth: [1 + 996 / 3000, 3000] })]));
  near(change.change, -4);
  near(change.flow, 0);
  // the price moved a lot since the swap: gain, not money paid in
  change = all(run([look({ usdc: [1000, 1], eth: [1, 3000] }), look({ eth: [1 + 996 / 3000, 3600] })]));
  near(change.change, 600 + 996 * 1.2 - 1000);
  near(change.flow, 0);
  // into a token never held before, with the app: the app knows that it swapped
  const into = [look({ usdc: [1000, 1] }), look({ new: [100, 11] })];
  near(all(run([into[0]!, { ...into[1]!, swapped: true }])).change, 100);
  // only gas
  change = all(run([look({ eth: [1, 3000] }), look({ eth: [0.9999, 3000] })]));
  near(change.change, -0.3);
  near(change.flow, 0);
  // a small payment into a large wallet is one all the same
  change = all(run([look({ eth: [100, 3000] }), look({ eth: [100, 3000], usdc: [50, 1] })]));
  near(change.change, 0);
  near(change.flow, 50);
  // rewards claimed in the app are earnings, the same tokens out of nowhere are not
  near(all(run([look({ eth: [1, 3000] }), { ...look({ eth: [1, 3000], op: [20, 1] }), claimed: true }])).change, 20);
  near(all(run([look({ eth: [1, 3000] }), look({ eth: [1, 3000], op: [20, 1] })])).flow, 20);
});

test('Gesamtguthaben: Positionen zählen mit ihrem eigenen Ergebnis', () => {
  const at = (hour: number) => T0 + hour * HOUR;
  const position = (value: number | undefined, result: number, since = at(0.5)) => ({ id: 'p1', value, result, since });
  // opened in the app with 1.000 USDC, 5 $ of costs; then it earns; then a rebalance pays gas from the wallet
  const history = run([
    look({ usdc: [1000, 1], eth: [1, 3000] }),
    look({ eth: [1, 3000] }, { positions: [position(995, -5)] }),
    look({ eth: [1, 3000] }, { positions: [position(1010, 10)] }),
    look({ eth: [0.999, 3000] }, { positions: [position(1010, 7)] }),
    // rewards to the wallet, the position's record counts them as paid out
    look({ eth: [0.999, 3000], aero: [20, 1] }, { positions: [position(990, 7)] }),
  ]);
  const change = all(history);
  near(change.change, 7);
  near(change.flow, 0);
  // the position is closed into the wallet: its last costs count, nothing else
  const ended = { id: 'p1', endedAt: at(4.5), result: 3, since: at(0.5) };
  const closed = addWorth(history, at(5), look({ eth: [0.999, 3000], aero: [20, 1], usdc: [986, 1] }, { ended: [ended] }));
  near(all(closed).change, 3);
  near(all(closed).flow, 0);
  // a later position goes on with its record: the ended one left the list, nothing counts twice
  const on = addWorth(closed, at(6), look({ eth: [0.999, 3000], aero: [20, 1] }, { positions: [{ id: 'p2', value: 986, result: 3, since: at(0.5) }] }));
  near(all(on).change, 3);
  near(all(on).flow, 0);
});

test('Gesamtguthaben: eine vorhandene Position kommt dazu wie eingezahltes Geld, alte Ergebnisse zählen nicht nach', () => {
  const history = run([look({ usdc: [100, 1] }), look({ usdc: [100, 1] }, { positions: [{ id: 'x', value: 5000, result: 700, since: T0 - 50 * HOUR }] })]);
  // it was there before, only not in the app: no payment, and the line was that much higher all along
  near(all(history).change, 0);
  near(all(history).flow, 0);
  assert.deepEqual(history.points.map(([, value]) => value), [5100, 5100]);
  // opened and closed between two looks
  const short = run([look({ usdc: [1000, 1] }), look({ usdc: [988, 1] }, { ended: [{ id: 'y', endedAt: T0 + 50 * MIN, result: -12, since: T0 + 10 * MIN }] })]);
  near(all(short).change, -12);
  near(all(short).flow, 0);
});

test('Gesamtguthaben: was gerade nicht lesbar ist, behält seinen Wert', () => {
  const first: WorthNow = { ...look({ usdc: [100, 1] }), positions: [{ id: 'p', value: 1000, result: 10, since: T0 }] };
  first.tokens.solana = { sol: { amount: 10, usd: 60 } };
  let history = addWorth(undefined, T0, first);
  // Solana and the position do not answer, a price is missing
  history = addWorth(history, T0 + HOUR, { ...look({ usdc: [100, undefined] }), positions: [{ id: 'p', result: 10, since: T0 }] });
  assert.deepEqual(history.points[1], [T0 + HOUR, 1700, 0]);
  // they answer again: only the prices since then
  const later: WorthNow = { ...look({ usdc: [100, 1] }), positions: [{ id: 'p', value: 1020, result: 30, since: T0 }] };
  later.tokens.solana = { sol: { amount: 10, usd: 61 } };
  history = addWorth(history, T0 + 2 * HOUR, later);
  assert.deepEqual(history.points[2], [T0 + 2 * HOUR, 1730, 30]);
});

test('Gesamtguthaben: eine Bridge unterwegs ist keine Auszahlung', () => {
  const step = (first: number, second: number): WorthNow => {
    const now = look({ usdc: [first, 1] });
    now.tokens['evm:10'] = { usdc: { amount: second, usd: 1 } };
    return now;
  };
  const sent = run([step(1000, 50), step(500, 50)]);
  near(all(sent).flow, -500);
  const arrived = addWorth(sent, T0 + 1.5 * HOUR, step(500, 548));
  near(all(arrived).change, -2);
  near(all(arrived).flow, 0);
  // a chain read for the first time brings what lies there: no gain
  const found = addWorth(arrived, T0 + 3 * HOUR, { ...step(500, 548), tokens: { ...step(500, 548).tokens, 'evm:137': { usdc: { amount: 300, usd: 1 } } } });
  near(all(found).change, -2);
  near(all(found).flow, 0);
  // a token whose price is known only now
  const priced = run([look({ usdc: [100, 1], odd: [50, undefined] }), look({ usdc: [100, 1], odd: [50, 2] }), look({ usdc: [150, 1], odd: [50, 3] })]);
  near(all(priced).change, 50);
  near(all(priced).flow, 50);
  assert.equal(priced.points[0]![1], 200);
});

test('Gesamtguthaben: Konten auf HyperCore', () => {
  const at = (usdc: number, perps: number) => ({ ...look({ usdc: [usdc, 1] }), accounts: { perps } });
  // paid into perps, then the account gains
  const history = run([at(1000, 200), at(600, 600), at(600, 640)]);
  near(all(history).change, 40);
  near(all(history).flow, 0);
});

test('Gesamtguthaben: ein Punkt je halbe Stunde, alte gehen, unlesbare und alte Aufzeichnungen beginnen neu', () => {
  let history = addWorth(undefined, T0, look({ usdc: [1000, 1] }));
  history = addWorth(history, T0 + 5 * MIN, look({ usdc: [1000, 1.001] }));
  history = addWorth(history, T0 + 10 * MIN, look({ usdc: [1000, 1.002] }));
  assert.deepEqual(history.points, [
    [T0, 1000, 0],
    [T0 + 10 * MIN, 1002, 2],
  ]);
  history = addWorth(history, T0 + WORTH_STEP_MS + MIN, look({ usdc: [1000, 1.01] }));
  assert.equal(history.points.length, 3);
  const later = addWorth(history, T0 + WORTH_KEEP_MS + 20 * MIN, look({ usdc: [1000, 1.1] }));
  assert.ok(later.points.every(([t]) => t >= T0 + 20 * MIN));
  near(later.points.at(-1)![2], 100);
  assert.deepEqual(parseWorth(JSON.stringify(history)), history);
  assert.equal(parseWorth('{bad'), undefined);
  // up to 1.67.0 payments counted as profit: not to be told apart any more
  assert.equal(parseWorth(JSON.stringify({ key: 'a', points: [[T0, 1000]] })), undefined);
});

test('Gesamtguthaben: Gewinn über einen Zeitraum, mit dem wirklichen Beginn', () => {
  let history = addWorth(undefined, T0, look({ eth: [1, 1000] }));
  for (let hour = 1; hour <= 72; hour++) history = addWorth(history, T0 + hour * HOUR, look({ eth: [1, 1000 + hour] }));
  const now = T0 + 72 * HOUR;
  const day = worthChange(history, now, 24 * HOUR)!;
  near(day.change, 24);
  near(day.share, 24 / 1048);
  assert.equal(day.since, T0 + 48 * HOUR);
  // the line is younger than a week: from its first point
  const week = worthChange(history, now, 7 * 24 * HOUR)!;
  assert.equal(week.since, T0);
  near(week.change, 72);
  assert.equal(worthChange(addWorth(undefined, T0, look({ eth: [1, 1] })), now, 1000), undefined);
  // the app was closed for four days: "24 h" begins at the first look after them when that is nearer
  let gap = run([look({ eth: [1, 1000] }), look({ eth: [1, 1010] })]);
  for (const hour of [84, 90, 96]) gap = addWorth(gap, T0 + hour * HOUR, look({ eth: [1, 1010 + hour] }));
  assert.equal(worthChange(gap, T0 + 96 * HOUR, 24 * HOUR)!.since, T0 + 84 * HOUR);
  // money paid in counts in full as long as it is in
  const paid = run([look({ eth: [1, 1000] }), look({ eth: [1, 1000], usdc: [1000, 1] }), look({ eth: [1, 1150], usdc: [1000, 1] })]);
  near(all(paid).share, 150 / 2000);
  // a large payment just now, and a small gain since: a share of that money, not of the little there was before
  let fresh = run([look({ eth: [0.1, 1000] })]);
  for (let hour = 1; hour <= 23; hour++) fresh = addWorth(fresh, T0 + hour * HOUR, look({ eth: [0.1, 1000] }));
  fresh = addWorth(fresh, T0 + 24 * HOUR, look({ eth: [0.1, 1000], btc: [0.1, 100_000] }));
  fresh = addWorth(fresh, T0 + 25 * HOUR, look({ eth: [0.1, 1000], btc: [0.1, 101_000] }));
  const since = worthChange(fresh, T0 + 25 * HOUR, 24 * HOUR)!;
  near(since.change, 100);
  assert.ok(Math.abs(since.share - 100 / 10_100) < 1e-6, String(since.share));
  // paid and gained within one step of the line: the same
  const once = worthChange(run([look({ eth: [0.1, 1000] }), look({ eth: [0.1, 2000], btc: [0.1, 100_000] })]), T0 + HOUR)!;
  assert.ok(Math.abs(once.share - 100 / 10_100) < 1e-6, String(once.share));
  // taken out: what was in on average counts, else a small rest would make huge percentages
  const out = run([look({ eth: [10, 1000] }), look({ eth: [10, 1000] }), look({ eth: [1, 1100] })]);
  near(all(out).share, all(out).change / 10_000);
  // the chart leaves the payment out
  assert.deepEqual(all(paid).points.map(([, value]) => value), [2000, 2000, 2150]);
});

test('Gesamtguthaben: was nach einem Neustart noch nicht gelesen ist, ist nicht ausgezahlt', () => {
  // 77,533 $ were really paid out before; 74,111 $ of dollars are held all along
  const before = run([look({ gas: [1, 3000], usdc: [74_111, 1], aero: [77_533, 1] }), look({ gas: [1, 3000], usdc: [74_111, 1] })]);
  const whole = look({ gas: [1, 3000], usdc: [74_111, 1] });
  // the first reading after the start holds the gas coin only: the app does not know the other tokens yet
  const partly = look({ gas: [1, 3000] });
  const over = (first: WorthNow) => all(addWorth(addWorth(before, T0 + 3 * HOUR, first), T0 + 3 * HOUR + 2000, whole));
  // taken for gone, the dollars came back as the other half of the wrong payment: 3,422 $ of loss that never was
  near(over(partly).change, -3422);
  const kept = { ...partly, tokens: { 'evm:8453': withUnread(partly.tokens['evm:8453']!, before.look.tokens['evm:8453'], (token) => token === 'gas') } };
  near(over(kept).change, 0);
  near(over(kept).flow, -77_533);
  near(addWorth(before, T0 + 3 * HOUR, kept).points.at(-1)![1], 77_111, 'der Wert bleibt');
  // answered with nothing: that is gone
  assert.deepEqual(withUnread({ gas: { amount: 1 } }, { usdc: [5, 1] }, () => true), { gas: { amount: 1 } });
});
