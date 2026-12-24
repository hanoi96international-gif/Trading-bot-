// The market cycle of the learning trader: phases, the rule over the past, knowledge, mistakes and their remedies.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Candle } from '../src/trading/candles.ts';
import {
  CYCLE_RULE,
  type CycleSeries,
  DAY_MS,
  type Knowledge,
  adoptLesson,
  cycleSeries,
  cycleSignal,
  experienceOf,
  learnWeeks,
  marketTrend,
  mistakeOf,
  runCycle,
  stakeOf,
  tryRemedy,
  weekOf,
} from '../src/trading/cycle.ts';
import { START_KNOWLEDGE } from '../src/trading/knowledge-data.ts';
import { type CycleInput, type StepOptions, checkPrice, closePosition, learn, mayTradeLive, openPosition, parseLearner, replay, serializeLearner } from '../src/trading/learner.ts';

const T0 = Date.UTC(2022, 0, 3);
/** A walk with trends up and down that last some months, the same for the same seed. */
function walk(seed: number, days: number, swing = 0.03): Candle[] {
  let x = seed;
  const random = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648) - 0.5;
  const out: Candle[] = [];
  let price = 100;
  for (let i = 0; i < days; i++) {
    const drift = 0.006 * Math.sin((i / 95 + seed / 7) * Math.PI);
    const o = price;
    const c = o * (1 + drift + random() * 2 * swing);
    out.push({ t: T0 + i * DAY_MS, o, h: Math.max(o, c) * (1 + Math.abs(random()) * swing), l: Math.min(o, c) * (1 - Math.abs(random()) * swing), c, v: 1 });
    price = c;
  }
  return out;
}
const btc = walk(3, 1400, 0.02);
const market = marketTrend(cycleSeries(btc));
const knowledge = (): Knowledge => ({ coins: 5, from: T0, until: T0, cells: {}, learnt: 0 });
const input = (): CycleInput => ({ market, knowledge: knowledge(), remedies: {} });
const options = (now: number, cycle = input()): StepOptions => ({ timeframe: '1d', costs: { perSide: 0.003 }, maxDrawdown: 0.4, now, cycle });

test('Zyklus: Trend als Zahl der Schnitte, Schwankung, kein Blick in die Zukunft', () => {
  const up = cycleSeries(Array.from({ length: 220 }, (_, i) => ({ t: T0 + i * DAY_MS, o: 100 + i, h: 101 + i, l: 99 + i, c: 100 + i, v: 1 })));
  assert.equal(up.up[158], -1, 'erst mit 160 Tagen');
  assert.equal(up.up[219], 3);
  const all = cycleSeries(walk(5, 700));
  const part = cycleSeries(walk(5, 700).slice(0, 500));
  assert.deepEqual([...all.up.slice(0, 500)], [...part.up]);
  assert.ok(Math.abs(all.vol[499]! - part.vol[499]!) < 1e-9);
  assert.equal(stakeOf(0.3), 1);
  assert.ok(Math.abs(stakeOf(1.2) - 0.5) < 1e-9);
});

test('Zyklus: rein mit zwei Schnitten bei Coin und Bitcoin, raus darunter', () => {
  assert.equal(cycleSignal(CYCLE_RULE, 2, 2), 'enter');
  assert.equal(cycleSignal(CYCLE_RULE, 3, 1), 'hold');
  assert.equal(cycleSignal(CYCLE_RULE, 1, 3), 'exit');
  assert.equal(cycleSignal(CYCLE_RULE, 3, 0), 'exit-market');
  assert.equal(cycleSignal({ ...CYCLE_RULE, enter: 3 }, 2, 3), 'hold');
  assert.equal(cycleSignal({ ...CYCLE_RULE, marketExit: 1 }, 3, 1), 'exit-market');
});

test('Zyklus: der Rückblick ist derselbe, ob die Zukunft bekannt ist oder nicht, und rechnet Kosten', () => {
  const series = cycleSeries(walk(13, 1400));
  const whole = runCycle(series, market, CYCLE_RULE, 0.003);
  const part = runCycle(cycleSeries(walk(13, 1400).slice(0, 900)), market, CYCLE_RULE, 0.003);
  assert.ok(whole.trades.length > 5);
  assert.deepEqual(whole.trades.slice(0, part.trades.length), part.trades);
  assert.deepEqual(whole.equity.slice(0, part.equity.length - 1), part.equity.slice(0, -1));
  const free = runCycle(series, market, CYCLE_RULE, 0);
  assert.ok(free.equity.at(-1)!.v > whole.equity.at(-1)!.v);
  // the book is the product of its trades
  const product = whole.trades.reduce((value, trade) => value * (1 + trade.stake * trade.ret), 1);
  if (!whole.open) assert.ok(Math.abs(product - whole.equity.at(-1)!.v) < 1e-9);
});

test('Zyklus: der Notstopp verkauft in einem Sturz, eine Lücke zum Eröffnungskurs', () => {
  const candles = Array.from({ length: 300 }, (_, i) => ({ t: T0 + i * DAY_MS, o: 100 + i, h: 101 + i, l: 99.5 + i, c: 100.9 + i, v: 1 }));
  const at = 290;
  candles[at] = { ...candles[at]!, o: 100, h: 101, l: 90, c: 95 };
  const flat = new Map(candles.map((candle) => [candle.t, 3]));
  const run = runCycle(cycleSeries(candles), flat, CYCLE_RULE, 0);
  // bought near 260, stop 30 % below: the day opens far under it
  const stop = run.trades.find((trade) => trade.reason === 'stop')!;
  assert.ok(stop, JSON.stringify(run.trades));
  assert.equal(stop.exit, 100);
});

test('Wissen: jede Woche zählt einmal, nur wenn ihr Ausgang bekannt ist, und nie doppelt', () => {
  const coins = new Map<string, CycleSeries>([['A', cycleSeries(walk(5, 900))], ['B', cycleSeries(walk(7, 900))]]);
  const all = knowledge();
  const weeks = learnWeeks(all, coins, market);
  assert.ok(weeks > 90 && all.learnt === weeks);
  assert.equal(all.until, weekOf(T0 + (899 - 10) * DAY_MS));
  assert.equal(new Date(all.until).getUTCDay(), 1, 'ein Montag');
  const before = JSON.stringify(all.cells);
  assert.equal(learnWeeks(all, coins, market), 0);
  assert.equal(JSON.stringify(all.cells), before);
  // in two steps the same as at once
  const steps = knowledge();
  learnWeeks(steps, new Map([['A', cycleSeries(walk(5, 900).slice(0, 600))], ['B', cycleSeries(walk(7, 900).slice(0, 600))]]), market);
  learnWeeks(steps, coins, market);
  assert.deepEqual(Object.keys(steps.cells).sort(), Object.keys(all.cells).sort());
  for (const [key, cell] of Object.entries(all.cells)) assert.ok(Math.abs(cell[1] - steps.cells[key]![1]) < 1e-9 && cell[0] === steps.cells[key]![0], key);
  // the start knowledge: 63 coins, Bitcoin's full uptrend better than its full downtrend
  assert.ok(START_KNOWLEDGE.coins >= 60 && Object.keys(START_KNOWLEDGE.cells).length === 48);
  const mean = (btcTrend: number) => [0, 1, 2, 3].flatMap((up) => ([0, 1, 2] as const).map((swing) => experienceOf(START_KNOWLEDGE, { up, market: btcTrend, swing }).expected)).reduce((a, b) => a + b, 0) / 12;
  assert.ok(mean(3) > 0.015 && mean(0) < 0);
});

test('Fehler: jede Ursache wird erkannt, ein Gewinn ist keiner', () => {
  const trade = { ret: -0.05, reason: 'signal' as const, days: 30, best: 0.02, worst: -0.05 };
  assert.equal(mistakeOf({ ...trade, ret: 0.01 }), undefined);
  assert.equal(mistakeOf({ ...trade, worst: -0.2 }), 'crash');
  assert.equal(mistakeOf({ ...trade, best: 0.3 }), 'gaveback');
  assert.equal(mistakeOf({ ...trade, days: 6 }), 'falsestart');
  assert.equal(mistakeOf({ ...trade, reason: 'market' }), 'market');
  assert.equal(mistakeOf(trade), 'faded');
});

test('Gegenmittel: übernommen nur, wenn es in beiden Hälften und bei den meisten Coins half', () => {
  assert.equal(adoptLesson({ halves: [0.05, 0.04], better: 8, of: 12 }, false), true);
  assert.equal(adoptLesson({ halves: [0.2, 0.01], better: 12, of: 12 }, false), false, 'nur früher gut');
  assert.equal(adoptLesson({ halves: [0.05, 0.04], better: 5, of: 12 }, false), false, 'nur bei wenigen Coins');
  assert.equal(adoptLesson({ halves: [0.05, 0.04], better: 3, of: 3 }, false), false, 'zu wenige Coins');
  assert.equal(adoptLesson({ halves: [0.01, 0.01], better: 7, of: 12 }, true), true, 'bleibt, solange es nicht schadet');
  assert.equal(adoptLesson({ halves: [0.05, -0.01], better: 7, of: 12 }, true), false);
  const coins = new Map([5, 7, 11, 13, 17].map((seed) => [`${seed}`, cycleSeries(walk(seed, 1400))]));
  const tried = tryRemedy('falsestart', CYCLE_RULE, coins, market, 0.003);
  assert.equal(tried.of, 5);
  // compared with the rule without it, also once it is part of the rule
  assert.deepEqual(tryRemedy('falsestart', { ...CYCLE_RULE, enter: 3 }, coins, market, 0.003), tried);
});

test('Lern-Trader: Tag für Tag gelernt ergibt dieselben Trades wie der Rückblick', () => {
  const candles = walk(13, 1400);
  const from = 700;
  const started = replay(candles.slice(0, from), options(candles[from - 1]!.t + DAY_MS)).state;
  let state = started;
  let pending: ReturnType<typeof learn>['decision'] | undefined;
  for (let i = from; i < candles.length; i++) {
    const candle = candles[i]!;
    const now = candle.t + 60_000;
    // the decision of the last close is carried out at the open, the stop inside the day
    if (pending?.action === 'enter') openPosition(state, pending, candle.o, now, false);
    else if (pending?.action === 'exit') closePosition(state, candle.o, pending.reason, now, options(now));
    if (state.position && checkPrice(state, candle.l) === 'stop') closePosition(state, Math.min(candle.o, state.position.stop), 'stop', now, options(now));
    // kept over restarts
    state = parseLearner(serializeLearner(state), now);
    pending = learn(state, candles.slice(0, i + 1), options(candle.t + DAY_MS)).decision;
  }
  const whole = runCycle(cycleSeries(candles), market, CYCLE_RULE, 0.003);
  assert.equal(state.bookTrades, whole.trades.length);
  assert.ok(Math.abs(state.equity - whole.trades.reduce((value, trade) => value * (1 + trade.stake * trade.ret), 1)) < 0.01 * state.equity, `${state.equity}`);
  const counted = Object.values(state.cycle!.mistakes).reduce((sum, [n]) => sum + n, 0) + state.cycle!.wins[0];
  assert.ok(whole.trades.length - counted <= 1, 'jeder Trade wurde angesehen');
  assert.deepEqual(state.cycle!.rule, CYCLE_RULE);
});

test('Lern-Trader: eine Phase, die bisher nichts brachte, lässt ihn warten; echtes Geld nur mit Level', () => {
  const candles = walk(13, 1400);
  const whole = runCycle(cycleSeries(candles), market, CYCLE_RULE, 0.003);
  const entry = candles.findIndex((candle) => candle.t === whole.trades[4]!.entryT);
  const state = replay(candles.slice(0, entry - 1), options(0)).state;
  const good = learn(structuredClone(state), candles.slice(0, entry), options(0)).decision;
  assert.equal(good.action, 'enter');
  assert.ok(good.action === 'enter' && good.live === false && good.fraction === 0);
  const bad = input();
  for (let up = 0; up < 4; up++) for (let btcTrend = 0; btcTrend < 4; btcTrend++) for (const swing of [0, 1, 2]) bad.knowledge.cells[`${up}${btcTrend}${swing}`] = [100, -1, 30];
  const wait = learn(structuredClone(state), candles.slice(0, entry), options(0, bad)).decision;
  assert.equal(wait.action, 'none');
  assert.match(wait.why, /diese Marktphase brachte bisher nichts \(100 Wochen/);
  const live = { ...structuredClone(state), level: 2, ownTrades: 0 };
  assert.equal(mayTradeLive(live), true);
  assert.equal(mayTradeLive({ ...live, cycle: undefined }), false, 'ausgesuchte Einstiege brauchen eigene Trades');
  const real = learn(live, candles.slice(0, entry), options(0)).decision;
  assert.ok(real.action === 'enter' && real.live && real.fraction > 0 && real.fraction <= 0.25);
});
