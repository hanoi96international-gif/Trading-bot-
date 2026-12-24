// The market cycle, the core of the learning trader since 1.70.0. Measured first (notes/lern-bot/README.md): picking
// among 344 known entries lost money on 60 coins whatever way it learnt; being in a coin only while its own trend and
// Bitcoin's point up did not, in three periods, the last one held back. So the bot learns about phases, not patterns:
// - a phase is the coin's trend (0 … 3 averages below the price), Bitcoin's trend (the same) and how much the coin swings;
// - the rule: in with at least two averages of both, out once the coin has fewer than two or Bitcoin none;
// - experience: what followed each phase over many coins and years (knowledge-data.ts), and every week since;
// - mistakes: each losing trade gets its cause; the remedy for the most frequent causes is tried on many coins, and the
//   rule changes only if it was better in both halves of the time on most of them.
import type { Candle } from './candles.ts';
import { sma } from './indicators.ts';
import { TREND_BAND, TREND_DAYS, trendSides } from './portfolio.ts';

export const DAY_MS = 86_400_000;
/** Annual volatility up to which the whole stake is used; above it the stake shrinks in proportion. */
export const CYCLE_VOL_CAP = 0.6;
/** Emergency stop below the entry: nearer ones cost money in the measurement (a trend needs room). */
export const CYCLE_STOP = 0.3;
/** Days of daily candles the rule needs before it can say anything. */
export const CYCLE_MIN_DAYS = 200;
const VOL_DAYS = 30;
/** What followed a phase is looked at this many days later. */
export const AFTER_DAYS = 10;
/** Skeptical prior of a phase: like this many weeks in which nothing happened. */
export const PRIOR_WEEKS = 26;

export interface CycleRule {
  /** Averages the coin must be above to buy (of three). */
  enter: 2 | 3;
  /** Sells once Bitcoin is above this many averages or fewer. */
  marketExit: 0 | 1;
  /** Trailing stop below the highest close since the entry (0 = none). */
  trail: number;
  stop: number;
}

export const CYCLE_RULE: Readonly<CycleRule> = { enter: 2, marketExit: 0, trail: 0, stop: CYCLE_STOP };

/** A coin day by day: its trend (-1 while an average is missing) and its volatility a year. */
export interface CycleSeries {
  t: number[];
  o: Float64Array;
  h: Float64Array;
  l: Float64Array;
  c: Float64Array;
  up: Int8Array;
  vol: Float64Array;
}

export function cycleSeries(candles: readonly Candle[]): CycleSeries {
  const pick = (key: 'o' | 'h' | 'l' | 'c') => Float64Array.from(candles, (candle) => candle[key]);
  const c = pick('c');
  const n = c.length;
  const sides = TREND_DAYS.map((days) => trendSides(c, sma(c, days), TREND_BAND));
  const up = new Int8Array(n);
  const vol = new Float64Array(n).fill(NaN);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    let count = 0;
    for (const side of sides) count = count < 0 || side[i]! < 0 ? -1 : count + side[i]!;
    up[i] = count;
    if (i > 0) sum += Math.log(c[i]! / c[i - 1]!) ** 2;
    if (i > VOL_DAYS) sum -= Math.log(c[i - VOL_DAYS]! / c[i - VOL_DAYS - 1]!) ** 2;
    if (i >= VOL_DAYS) vol[i] = Math.sqrt((Math.max(0, sum) / VOL_DAYS) * 365);
  }
  return { t: candles.map((candle) => candle.t), o: pick('o'), h: pick('h'), l: pick('l'), c, up, vol };
}

/** Bitcoin's trend by the open time of the daily candle. */
export function marketTrend(btc: CycleSeries): Map<number, number> {
  return new Map(btc.t.map((t, i) => [t, btc.up[i]!]));
}

export const stakeOf = (vol: number): number => (Number.isFinite(vol) && vol > CYCLE_VOL_CAP ? CYCLE_VOL_CAP / vol : 1);

// ------------------------------------------------------------------ phases and what followed them

export interface Phase {
  /** Averages below the price: the coin's, Bitcoin's (0 … 3). */
  up: number;
  market: number;
  /** 0 calm (below 60 % a year), 1 lively (to 100 %), 2 wild. */
  swing: 0 | 1 | 2;
}

export const phaseKey = (phase: Phase): string => `${phase.up}${phase.market}${phase.swing}`;

export function phaseAt(series: CycleSeries, market: ReadonlyMap<number, number>, i: number): Phase | undefined {
  const up = series.up[i];
  const btc = market.get(series.t[i]!);
  const vol = series.vol[i]!;
  if (up === undefined || up < 0 || btc === undefined || btc < 0 || !Number.isFinite(vol)) return undefined;
  return { up, market: btc, swing: vol < 0.6 ? 0 : vol < 1 ? 1 : 2 };
}

/** Weeks seen, the sum of their mean results and the weeks that ended up: per phase. */
export type PhaseCells = Record<string, [weeks: number, sum: number, positive: number]>;

export interface Knowledge {
  /** Coins the start came from, and the first day of it. */
  coins: number;
  from: number;
  /** Everything up to this time is counted (open time of a daily candle, a Monday). */
  until: number;
  cells: PhaseCells;
  /** Weeks added since the start, and the losing and winning weeks among them. */
  learnt: number;
}

/** Monday 00:00 UTC of the week of `t`. */
export const weekOf = (t: number): number => Math.floor((t / DAY_MS + 3) / 7) * 7 * DAY_MS - 3 * DAY_MS;

/**
 * Adds the weeks after `until` whose outcome is known: for each phase the mean result over all coins that were in it
 * that week (coins move together, so a week counts once, not once per coin). Changes and returns `knowledge`.
 */
export function learnWeeks(knowledge: Knowledge, coins: ReadonlyMap<string, CycleSeries>, market: ReadonlyMap<number, number>): number {
  const weeks = new Map<number, Map<string, [number, number]>>();
  let newest = 0;
  for (const series of coins.values()) newest = Math.max(newest, series.t[series.t.length - 1] ?? 0);
  // the whole week and the days after it must be over
  const last = weekOf(newest - AFTER_DAYS * DAY_MS);
  for (const series of coins.values()) {
    for (let i = 0; i + AFTER_DAYS < series.t.length; i++) {
      const t = series.t[i]!;
      const week = weekOf(t);
      if (week < knowledge.until || week >= last || series.t[i + AFTER_DAYS]! - t !== AFTER_DAYS * DAY_MS) continue;
      const phase = phaseAt(series, market, i);
      if (!phase) continue;
      const cells = weeks.get(week) ?? new Map<string, [number, number]>();
      weeks.set(week, cells);
      const key = phaseKey(phase);
      const cell = cells.get(key) ?? [0, 0];
      cells.set(key, [cell[0] + 1, cell[1] + Math.max(-0.5, Math.min(1, series.c[i + AFTER_DAYS]! / series.c[i]! - 1))]);
    }
  }
  for (const cells of weeks.values())
    for (const [key, [n, sum]] of cells) {
      const cell = (knowledge.cells[key] ??= [0, 0, 0]);
      cell[0]++;
      cell[1] += sum / n;
      if (sum > 0) cell[2]++;
    }
  if (last > knowledge.until) knowledge.until = last;
  knowledge.learnt += weeks.size;
  return weeks.size;
}

export interface Experience {
  weeks: number;
  /** Expected result of the next days (the prior pulls it towards nothing), and the plain mean. */
  expected: number;
  mean: number;
  positive: number;
}

export function experienceOf(knowledge: Pick<Knowledge, 'cells'>, phase: Phase): Experience {
  const [weeks, sum, positive] = knowledge.cells[phaseKey(phase)] ?? [0, 0, 0];
  return { weeks, expected: sum / (weeks + PRIOR_WEEKS), mean: weeks > 0 ? sum / weeks : 0, positive: weeks > 0 ? positive / weeks : 0 };
}

// ------------------------------------------------------------------ the rule over the past

export type CycleExit = 'signal' | 'market' | 'stop' | 'trail';

/** Why a trade lost, from its course. */
export type MistakeKind = 'crash' | 'gaveback' | 'falsestart' | 'market' | 'faded';

export interface CycleTrade {
  entryT: number;
  exitT: number;
  entry: number;
  exit: number;
  ret: number;
  stake: number;
  reason: CycleExit;
  days: number;
  /** Best close since the entry and the worst day, as returns. */
  best: number;
  worst: number;
}

export interface CycleRun {
  trades: CycleTrade[];
  /** Value of the book at each close (1 at the start), from the first day the rule can decide. */
  equity: { t: number; v: number }[];
  open?: { entryT: number; entry: number; stake: number; high: number; days: number };
}

/** What the rule says after the close of day i. */
export function cycleSignal(rule: Readonly<CycleRule>, up: number, market: number): 'enter' | 'exit' | 'exit-market' | 'hold' {
  if (up < 2) return 'exit';
  if (market <= rule.marketExit) return 'exit-market';
  return up >= rule.enter && market >= 2 ? 'enter' : 'hold';
}

/** The rule walked over the days: decides at a close, trades at the next open, stops inside a day; costs per side. */
export function runCycle(series: CycleSeries, market: ReadonlyMap<number, number>, rule: Readonly<CycleRule>, perSide: number, from = 0, to = series.t.length): CycleRun {
  const out: CycleRun = { trades: [], equity: [] };
  let cash = 1;
  let open: (NonNullable<CycleRun['open']> & { best: number; worst: number }) | undefined;
  const close = (i: number, price: number, reason: CycleExit) => {
    const ret = (price * (1 - perSide)) / open!.entry - 1;
    out.trades.push({ entryT: open!.entryT, exitT: series.t[i]!, entry: open!.entry, exit: price, ret, stake: open!.stake, reason, days: open!.days, best: open!.best, worst: open!.worst });
    cash *= 1 + open!.stake * ret;
    open = undefined;
  };
  for (let i = Math.max(1, from); i < to; i++) {
    const up = series.up[i - 1]!;
    const btc = market.get(series.t[i - 1]!);
    if (up < 0 || btc === undefined || btc < 0 || !Number.isFinite(series.vol[i - 1]!)) continue;
    const signal = cycleSignal(rule, up, btc);
    if (open && (signal === 'exit' || signal === 'exit-market')) close(i, series.o[i]!, signal === 'exit' ? 'signal' : 'market');
    else if (!open && signal === 'enter') open = { entryT: series.t[i]!, entry: series.o[i]! * (1 + perSide), stake: stakeOf(series.vol[i - 1]!), high: series.o[i]!, days: 0, best: 0, worst: 0 };
    if (open) {
      const fresh = open.days === 0;
      const trail = rule.trail > 0 ? open.high * (1 - rule.trail) : 0;
      const stop = Math.max(open.entry * (1 - rule.stop), trail);
      open.days++;
      open.worst = Math.min(open.worst, series.c[i]! / (fresh ? series.o[i]! : series.c[i - 1]!) - 1);
      if (series.l[i]! <= stop) close(i, !fresh && series.o[i]! < stop ? series.o[i]! : stop, stop === trail && trail > 0 ? 'trail' : 'stop');
      else {
        open.high = Math.max(open.high, series.c[i]!);
        open.best = Math.max(open.best, series.c[i]! / open.entry - 1);
      }
    }
    out.equity.push({ t: series.t[i]!, v: open ? cash * (1 + open.stake * (series.c[i]! / open.entry - 1)) : cash });
  }
  if (open) out.open = { entryT: open.entryT, entry: open.entry, stake: open.stake, high: open.high, days: open.days };
  return out;
}

// ------------------------------------------------------------------ mistakes and lessons

export const FALSE_START_DAYS = 14;
export const GAVE_BACK = 0.15;
export const CRASH_DAY = -0.12;

/** The cause of a losing trade; undefined for one that won. */
export function mistakeOf(trade: Pick<CycleTrade, 'ret' | 'reason' | 'days' | 'best' | 'worst'>): MistakeKind | undefined {
  if (!(trade.ret < 0)) return undefined;
  if (trade.worst <= CRASH_DAY) return 'crash';
  if (trade.best >= GAVE_BACK) return 'gaveback';
  if (trade.days <= FALSE_START_DAYS) return 'falsestart';
  return trade.reason === 'market' ? 'market' : 'faded';
}

/** What would have helped against a cause. "faded" is the price of following a trend: nothing to change. */
export const REMEDIES: Readonly<Record<Exclude<MistakeKind, 'faded'>, { text: string; change: Partial<CycleRule> }>> = {
  falsestart: { text: 'erst kaufen, wenn alle drei Schnitte überschritten sind', change: { enter: 3 } },
  gaveback: { text: 'Gewinne mit einem nachlaufenden Stopp (25 %) sichern', change: { trail: 0.25 } },
  market: { text: 'schon verkaufen, wenn Bitcoin nur noch über einem Schnitt liegt', change: { marketExit: 1 } },
  crash: { text: 'einen engeren Notstopp setzen (15 %)', change: { stop: 0.15 } },
};

export interface Lesson {
  kind: Exclude<MistakeKind, 'faded'>;
  /** Losing trades with this cause in the bot's book. */
  count: number;
  /** Percentage points a year the remedy would have made, on average over the coins: first and second half of the time. */
  halves: [number, number];
  /** Coins it was better on, of how many. */
  better: number;
  of: number;
  adopted: boolean;
  at: number;
}

/** The remedy must bring this much a year in both halves … */
export const LESSON_MARGIN = 0.03;
/** … and be better on this share of the coins. */
export const LESSON_SHARE = 0.6;
/** Causes seen this often are looked into. */
export const LESSON_COUNT = 3;

const perYear = (equity: CycleRun['equity']): number | undefined => {
  const years = equity.length / 365;
  return years >= 0.75 ? Math.log(equity[equity.length - 1]!.v / equity[0]!.v) / years : undefined;
};

/** Tries a remedy on many coins against the rule without it, each half of the time on its own. */
export function tryRemedy(kind: Lesson['kind'], rule: Readonly<CycleRule>, coins: ReadonlyMap<string, CycleSeries>, market: ReadonlyMap<number, number>, perSide: number, to = Infinity): Omit<Lesson, 'count' | 'at' | 'adopted'> {
  const { change } = REMEDIES[kind];
  const plain: CycleRule = { ...rule };
  for (const key of Object.keys(change) as (keyof CycleRule)[]) (plain as unknown as Record<string, number>)[key] = CYCLE_RULE[key];
  const changed: CycleRule = { ...plain, ...change };
  const sums: [number, number] = [0, 0];
  const counts: [number, number] = [0, 0];
  let better = 0;
  let of = 0;
  for (const series of coins.values()) {
    const end = to === Infinity ? series.t.length : series.t.filter((t) => t < to).length;
    const start = series.up.findIndex((up) => up >= 0);
    if (start < 0 || end - start < 550) continue;
    const half = Math.floor((start + end) / 2);
    let all = 0;
    for (const [part, from, until] of [[0, start, half], [1, half, end]] as const) {
      const a = perYear(runCycle(series, market, changed, perSide, from, until).equity);
      const b = perYear(runCycle(series, market, plain, perSide, from, until).equity);
      if (a === undefined || b === undefined) continue;
      sums[part] += a - b;
      counts[part]++;
      all += a - b;
    }
    of++;
    if (all > 0) better++;
  }
  return { kind, halves: [counts[0] ? sums[0] / counts[0] : 0, counts[1] ? sums[1] / counts[1] : 0], better, of };
}

/** Whether a remedy becomes part of the rule; one that already is stays while it does not lose. */
export function adoptLesson(lesson: Pick<Lesson, 'halves' | 'better' | 'of'>, already: boolean): boolean {
  if (lesson.of < 5) return already;
  const worst = Math.min(...lesson.halves);
  const share = lesson.better / lesson.of;
  return already ? worst > 0 && share >= 0.5 : worst >= LESSON_MARGIN && share >= LESSON_SHARE;
}
