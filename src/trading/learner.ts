// The learning part of the trading bot ("Road to Glory", src/trading/). At every closed candle it
// 1. tests every variant of the entry library on all candles (backtest with costs),
// 2. counts the trades each variant made after the forward start as its forward test (the variants were fixed before
//    those candles existed, so these trades are out of sample) and forgets old ones slowly,
// 3. scores each variant with a skeptical prior (a backtest trade counts only 0,3, because the backtest itself picked
//    the variant; spread shrunk towards that of all trades) and picks the champion: the best lower bound of the
//    expected return per trade, only if that bound is above zero after costs,
// 4. trains a small logistic regression per style that guesses from the market (trend, volatility, RSI …) whether an
//    entry wins; it may veto entries only after it guessed better than the base rate on trades it had not seen,
// 5. keeps the bot's own book (paper, later real money). Levels come only from that book: Rookie → Lehrling →
//    Trader (from here real money with part of the budget) → Profi → Glory; a level is lost again when the results
//    fall off or the drawdown gets too large.
// `replay` runs the same steps candle by candle over the past (a walk-forward test of the whole learner): what the bot
// would have learnt and earned, if it had started then. A new bot starts from that replay.
import type { Candle, Timeframe } from './candles.ts';
import { columns } from './candles.ts';
import { backtest, entryLevels, netReturn, type Costs, type Trade } from './backtest.ts';
import { CYCLE_VARIANT, allVariants, FAMILIES, Indicators, signalsFor, variantById, variantName, type Signals, type Style, type Variant } from './strategies.ts';
import {
  CYCLE_MIN_DAYS,
  CYCLE_RULE,
  type CycleRule,
  type CycleSeries,
  type Experience,
  type Knowledge,
  type Lesson,
  LESSON_COUNT,
  type MistakeKind,
  type Phase,
  REMEDIES,
  cycleSeries,
  cycleSignal,
  experienceOf,
  mistakeOf,
  phaseAt,
  runCycle,
  stakeOf,
} from './cycle.ts';
import { closeForAverages, closeToLose } from './portfolio.ts';
import { accAdd, accMerge, emptyAcc, deflatedSharpe, kelly, psr, summary, type Acc, type Summary } from './stats.ts';

/** Forgetting per trade (a trade 140 trades ago counts half). */
export const DECAY = 0.995;
/** Weight of a backtest trade against a forward trade. */
export const HISTORY_WEIGHT = 0.3;
/** Skeptical prior: like this many trades with no return (and the spread of all trades). */
export const PRIOR_TRADES = 10;
/** A variant needs this many trades (backtest and forward) before it can lead. */
export const MIN_TRADES = 8;
/** A new champion must beat the old one by this much per trade (0,1 percentage points). */
export const SWITCH_MARGIN = 0.001;
/** Fewer candles give no useful test (the long averages need 200). */
export const MIN_CANDLES = 300;
/** Real money only after this many trades of the bot's own after it was created (the rest may be from the replay). */
export const OWN_TRADES_FOR_LIVE = 5;
/** Trades of the bot's own book kept for the card. */
const KEPT_TRADES = 30;

export interface Level {
  name: string;
  /** Share of the budget per trade with real money (0 = paper only). */
  stake: number;
  /** Trades of the bot's own book. */
  trades: number;
  /** Probabilistic Sharpe ratio of the book: how sure its edge is real. */
  psr: number;
  profitFactor: number;
  text: string;
}

export const LEVELS: readonly Level[] = [
  { name: 'Rookie', stake: 0, trades: 0, psr: 0, profitFactor: 0, text: 'Testet alle Einstiege an den Kerzen und handelt nur auf dem Papier.' },
  { name: 'Lehrling', stake: 0, trades: 10, psr: 0, profitFactor: 0, text: '10 eigene Trades mit Gewinn nach Kosten. Weiter nur auf dem Papier.' },
  { name: 'Trader', stake: 0.25, trades: 20, psr: 0.95, profitFactor: 1.3, text: '20 Trades, zu 95 % sicher besser als Zufall: echtes Geld, höchstens 25 % des Budgets je Trade.' },
  { name: 'Profi', stake: 0.5, trades: 40, psr: 0.975, profitFactor: 1.4, text: '40 Trades, zu 97,5 % sicher: höchstens 50 % des Budgets je Trade.' },
  { name: 'Glory', stake: 1, trades: 80, psr: 0.99, profitFactor: 1.5, text: '80 Trades, zu 99 % sicher: bis zum ganzen Budget je Trade (höchstens ein Viertel-Kelly).' },
];

/** Level from which the bot trades with real money. */
export const LIVE_LEVEL = 2;

export interface Arm extends Acc {
  /** Exit time of the last trade counted. */
  last: number;
}

export interface LearnerPosition {
  variant: string;
  /** When the bot bought, and the open time of the signal candle. */
  entryAt: number;
  signalTime: number;
  /** Price in dollars per token at the entry. */
  entry: number;
  stop: number;
  /** 0 = no target. */
  target: number;
  /** Trailing stop in ATR (0 = none) and the ATR of the signal. */
  trail: number;
  atr: number;
  high: number;
  trailed?: boolean;
  /** Candles held and the limit (0 = none). */
  bars: number;
  maxBars: number;
  /** Bought with real money. */
  live: boolean;
  /** The filter's guess that this entry wins. */
  p?: number;
  /** Market cycle: share of the stake used (a wild coin gets less), it counts in the book. */
  weight?: number;
}

/** A daily close the bot waits for, and the newest close it is measured from. */
export type AwaitedClose = [at: number, close: number];
export interface CyclePlan {
  /** What is missing for a buy (nothing: the trends allow it), and what ends a trade. */
  buy: { coin?: AwaitedClose; market?: AwaitedClose };
  sell: { coin?: AwaitedClose; market?: AwaitedClose };
}

/** What the learning trader knows when it goes by the market cycle. */
export interface CycleState {
  rule: CycleRule;
  /** Phase after the newest candle, what followed it before, and the coin's volatility a year. */
  phase?: Phase;
  experience?: Experience;
  vol?: number;
  /** What it decided after the newest candle, in words (the card shows it until the next one). */
  why?: string;
  /** Its plan: the daily closes of the coin and of Bitcoin above which it buys, and those below which it sells. */
  plan?: CyclePlan;
  /** Losing trades of the book by their cause: how many, and the sum of their results. */
  mistakes: Partial<Record<MistakeKind, [count: number, sum: number]>>;
  wins: [count: number, sum: number];
  /** What the bot tried against its frequent mistakes, newest first. */
  lessons: Lesson[];
  /** Knowledge behind it: coins, weeks seen since the start, up to when. */
  coins: number;
  learnt: number;
  until: number;
}

/** What the bot runner brings for the market cycle: Bitcoin's trend by day, the shared knowledge and the tried remedies. */
export interface CycleInput {
  market: ReadonlyMap<number, number>;
  /** Bitcoin's daily closes, for the plan. */
  btc?: ArrayLike<number>;
  knowledge: Knowledge;
  remedies: Partial<Record<Lesson['kind'], Omit<Lesson, 'count'>>>;
}

export interface BookTrade {
  variant: string;
  entryAt: number;
  exitAt: number;
  entry: number;
  exit: number;
  ret: number;
  reason: string;
  live: boolean;
  /** Market cycle: the cause of a loss. */
  mistake?: MistakeKind;
  /** Market cycle: its course was looked at. */
  seen?: boolean;
}

export interface FilterModel {
  w: number[];
  /** Forward guesses made and their squared errors, and those of the base rate. */
  n: number;
  brier: number;
  baseBrier: number;
  /** All trades learnt from and the winners among them. */
  seen: number;
  wins: number;
}

export interface FilterState {
  trained: boolean;
  styles: Partial<Record<Style, FilterModel>>;
}

export interface TopEntry {
  id: string;
  name: string;
  score: number;
  /** Trades in the backtest and forward (weight). */
  n: number;
  forward: number;
  mean: number;
  winRate: number;
  profitFactor: number;
}

export interface LearnerSummary {
  /** Open time of the newest candle. */
  at: number;
  candles: number;
  from: number;
  variants: number;
  families: number;
  historyTrades: number;
  forwardTrades: number;
  /** Buy and hold over the candles (for comparison). */
  hold: number;
  /** Deflated Sharpe ratio of the best backtest against all variants tried, and how many counted. */
  dsr: number;
  trials: number;
  top: TopEntry[];
  champion?: TopEntry;
  filter: { n: number; useful: boolean; skill: number };
}

export interface ReplayInfo {
  /** Open time of the first candle the replay learnt forward from, and of the last one. */
  from: number;
  to: number;
  candles: number;
  /** Return of the book over the replay and of holding the token. */
  book: number;
  hold: number;
  trades: number;
  /** Highest level reached during the replay. */
  bestLevel: number;
}

export interface LearnerState {
  v: 1;
  /** When the bot was created (its own trades start here; earlier ones come from the replay). */
  bornAt: number;
  /** Trades entered from here on are the forward test. */
  forwardStart: number;
  /** Open time of the newest closed candle looked at. */
  evaluated: number;
  arms: Record<string, Arm>;
  champion?: string;
  level: number;
  levelSince: number;
  /** The bot's own trades (paper and real money), with forgetting, and the equity of these trades. */
  book: Acc;
  equity: number;
  peak: number;
  maxDrawdown: number;
  trades: BookTrade[];
  /** All trades of the book, and those closed since `bornAt`. */
  bookTrades: number;
  ownTrades: number;
  position?: LearnerPosition;
  filter: FilterState;
  /** The filter's guess and the base rate for forward trades still open, by "variant@entry time". */
  guesses: Record<string, [number, number]>;
  /** Entries up to this time got their guess. */
  guessedUntil: number;
  summary?: LearnerSummary;
  replay?: ReplayInfo;
  /** Real-money trading stopped (drawdown of real money too large) until the user starts it again. */
  halted?: string;
  /** Goes by the market cycle (since 1.70.0); without it by the entries of the library. */
  cycle?: CycleState;
}

export function newLearner(now: number, forwardStart = now): LearnerState {
  return {
    v: 1,
    bornAt: now,
    forwardStart,
    evaluated: 0,
    arms: {},
    level: 0,
    levelSince: now,
    book: emptyAcc(),
    equity: 1,
    peak: 1,
    maxDrawdown: 0,
    trades: [],
    bookTrades: 0,
    ownTrades: 0,
    filter: { trained: false, styles: {} },
    guesses: {},
    guessedUntil: 0,
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown, fallback = 0): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

function parseAcc(value: unknown): Acc {
  const o = isObject(value) ? value : {};
  return { n: finite(o.n), s1: finite(o.s1), s2: finite(o.s2), s3: finite(o.s3), s4: finite(o.s4), wins: finite(o.wins), gain: finite(o.gain), loss: finite(o.loss) };
}

/** Reads a stored learner (anything broken starts over). */
export function parseLearner(raw: string | undefined, now: number): LearnerState {
  if (!raw) return newLearner(now);
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return newLearner(now);
  }
  if (!isObject(value) || value.v !== 1) return newLearner(now);
  const state = { ...newLearner(now), ...(value as Partial<LearnerState>) } as LearnerState;
  state.book = parseAcc(state.book);
  const arms: Record<string, Arm> = {};
  if (isObject(state.arms)) for (const [id, arm] of Object.entries(state.arms)) if (isObject(arm)) arms[id] = { ...parseAcc(arm), last: finite(arm.last) };
  state.arms = arms;
  state.trades = Array.isArray(state.trades) ? state.trades.filter(isObject).slice(0, KEPT_TRADES) : [];
  if (!isObject(state.filter) || !isObject(state.filter.styles)) state.filter = { trained: false, styles: {} };
  if (state.position && (!isObject(state.position) || !(finite(state.position.entry) > 0))) state.position = undefined;
  state.level = Math.max(0, Math.min(LEVELS.length - 1, Math.floor(finite(state.level))));
  state.equity = finite(state.equity, 1);
  state.peak = finite(state.peak, 1);
  state.maxDrawdown = finite(state.maxDrawdown);
  state.ownTrades = finite(state.ownTrades);
  state.bookTrades = finite(state.bookTrades);
  state.guessedUntil = finite(state.guessedUntil);
  if (state.cycle && (!isObject(state.cycle) || !isObject(state.cycle.rule) || !isObject(state.cycle.mistakes) || !Array.isArray(state.cycle.lessons) || !Array.isArray(state.cycle.wins))) return newLearner(now);
  const guesses: Record<string, [number, number]> = {};
  if (isObject(state.guesses))
    for (const [key, g] of Object.entries(state.guesses)) if (Array.isArray(g) && g.length === 2) guesses[key] = [finite(g[0], 0.5), finite(g[1], 0.5)];
  state.guesses = guesses;
  return state;
}

const round = (x: number) => (Number.isFinite(x) ? Number(x.toPrecision(7)) : 0);

function roundAcc<T extends Acc>(acc: T): T {
  const out = { ...acc };
  for (const key of ['n', 's1', 's2', 's3', 's4', 'wins', 'gain', 'loss'] as const) out[key] = round(acc[key]);
  return out;
}

/** The learner as stored (numbers rounded to 7 digits). */
export function serializeLearner(state: LearnerState): string {
  const arms: Record<string, Arm> = {};
  for (const [id, arm] of Object.entries(state.arms)) arms[id] = roundAcc(arm);
  return JSON.stringify({ ...state, arms, book: roundAcc(state.book) });
}

// --- the filter -------------------------------------------------------------------------------------------------

/** Names of the market features the filter reads (the last weight is the bias). */
export const FEATURE_NAMES = ['Trend', 'Steigung', 'Schwankung', 'RSI', 'ADX', 'Momentum', 'Bandbreite', 'Volumen'];
const FEATURES = FEATURE_NAMES.length + 1;
const LEARNING_RATE = 0.02;
const L2 = 0.01;
/** The filter may veto entries after this many forward guesses … */
const FILTER_MIN_GUESSES = 50;
/** … if its squared error is at least 3 % below that of the base rate. */
const FILTER_SKILL = 0.03;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** The market at candle i as numbers around −1 … 1; undefined while the long averages are not ready. */
export function marketFeatures(ind: Indicators, i: number): number[] | undefined {
  const { c, v } = ind.cols;
  const price = c[i]!;
  const trend = ind.sma(200)[i]!;
  const e50 = ind.ema(50);
  const atr = ind.atr(14)[i]!;
  const r = ind.rsi(14)[i]!;
  const a = ind.adx(14).adx[i]!;
  const m = ind.roc(20)[i]!;
  const width = ind.bollinger(20, 2).width[i]!;
  const vol = ind.volumeAverage(20)[i - 1];
  if (i < 10 || ![trend, e50[i]!, e50[i - 10]!, atr, r, a, m, width].every(Number.isFinite) || !(price > 0) || !(trend > 0)) return undefined;
  return [
    clamp(price / trend - 1, -0.5, 0.5) * 4,
    clamp(e50[i]! / e50[i - 10]! - 1, -0.3, 0.3) * 10,
    clamp(atr / price, 0, 0.2) * 20,
    (r - 50) / 25,
    (a - 25) / 15,
    clamp(m, -0.5, 0.5) * 4,
    clamp(width, 0, 1) * 5,
    vol !== undefined && vol > 0 && v[i]! > 0 ? clamp(Math.log(v[i]! / vol), -2, 2) : 0,
    1,
  ];
}

function newModel(): FilterModel {
  return { w: new Array<number>(FEATURES).fill(0), n: 0, brier: 0, baseBrier: 0, seen: 0, wins: 0 };
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-clamp(z, -30, 30)));

export function filterGuess(model: FilterModel, x: readonly number[]): number {
  let z = 0;
  for (let k = 0; k < FEATURES; k++) z += (model.w[k] ?? 0) * x[k]!;
  return sigmoid(z);
}

function learnFrom(model: FilterModel, x: readonly number[], won: boolean): void {
  const y = won ? 1 : 0;
  const p = filterGuess(model, x);
  for (let k = 0; k < FEATURES; k++) {
    const reg = k < FEATURES - 1 ? L2 * model.w[k]! : 0;
    model.w[k] = model.w[k]! - LEARNING_RATE * ((p - y) * x[k]! + reg);
  }
  model.seen++;
  model.wins += y;
}

/** The filter of a style has shown on unseen trades that it guesses better than the base rate. */
export function filterUseful(model: FilterModel | undefined): boolean {
  return !!model && model.n >= FILTER_MIN_GUESSES && model.brier <= (1 - FILTER_SKILL) * model.baseBrier;
}

// --- testing and scoring --------------------------------------------------------------------------------------------

interface Tested {
  variant: Variant;
  signals: Signals;
  trades: Trade[];
  /** Entry time and signal candle of the trade still open after the last candle. */
  open?: { entryTime: number; signalIndex: number };
  /** Backtest trades before the forward start (the prior). */
  history: Acc;
}

interface Scored {
  tested: Tested;
  combined: Acc;
  stats: Summary;
  score: number;
  count: number;
  forward: number;
}

/** Every variant on all candles (each trade depends only on candles up to its exit, so a replay may use them). */
function testAll(ind: Indicators, costs: Costs, forwardStart: number, memo: Map<string, Signals>): Tested[] {
  const atr = ind.atr(14);
  return allVariants().map((variant) => {
    const signals = signalsFor(ind, variant, memo);
    const { trades, open } = backtest(ind.cols, signals, atr, variant.exits, costs);
    let history = emptyAcc();
    for (const trade of trades) if (trade.entryTime < forwardStart) history = accAdd(history, trade.ret);
    return { variant, signals, trades, open: open && { entryTime: open.entryTime, signalIndex: open.signalIndex }, history };
  });
}

/** Spread of all trades of all variants on these candles (the prior spread of a variant with few trades). */
function pooledVariance(tested: readonly Tested[]): number {
  let n = 0;
  let s1 = 0;
  let s2 = 0;
  for (const t of tested)
    for (const trade of t.trades) {
      n++;
      s1 += trade.ret;
      s2 += trade.ret * trade.ret;
    }
  const variance = n > 1 ? s2 / n - (s1 / n) ** 2 : 0;
  return variance > 0 ? variance : 0.05 * 0.05;
}

/**
 * Lower bound of the expected return per trade: posterior mean (prior: PRIOR_TRADES trades with no return) minus
 * one standard error, the spread shrunk towards `priorVariance` the same way.
 */
export function scoreOf(combined: Acc, priorVariance: number, caution = 1): { score: number; stats: Summary } {
  const stats = summary(combined);
  const weight = PRIOR_TRADES + combined.n;
  const mean = combined.s1 / weight;
  const variance = (PRIOR_TRADES * priorVariance + combined.n * stats.sd * stats.sd) / weight;
  return { score: mean - caution * Math.sqrt(variance / weight), stats };
}

/** Standard errors the score takes off: 1, or 2 while the bot's last 10 trades lost money together (more care). */
export function cautionOf(state: LearnerState): number {
  const recent = state.trades.slice(0, 10);
  return recent.length >= 5 && recent.reduce((a, t) => a + t.ret, 0) < 0 ? 2 : 1;
}

function scoreAll(state: LearnerState, tested: readonly Tested[], priorVariance: number): Scored[] {
  const caution = cautionOf(state);
  return tested.map((t) => {
    const arm = state.arms[t.variant.id];
    const combined = accMerge(arm ?? emptyAcc(), t.history, HISTORY_WEIGHT);
    const { score, stats } = scoreOf(combined, priorVariance, caution);
    return { tested: t, combined, stats, score, count: t.history.n + (arm?.n ?? 0), forward: arm?.n ?? 0 };
  });
}

/** Picks the champion (changes `state.champion`): the best score above zero, a change only with a clear margin. */
function choose(state: LearnerState, scored: readonly Scored[]): { champion?: Scored; eligible: Scored[] } {
  const eligible = scored.filter((s) => s.count >= MIN_TRADES && s.score > 0).sort((a, b) => b.score - a.score);
  const current = scored.find((s) => s.tested.variant.id === state.champion);
  const best = eligible[0];
  if (!best) state.champion = undefined;
  else if (!current || !(current.count >= MIN_TRADES && current.score > 0) || best.score > current.score + SWITCH_MARGIN) state.champion = best.tested.variant.id;
  return { champion: scored.find((s) => s.tested.variant.id === state.champion), eligible };
}

/** Trains the filter once on the backtest trades before the forward start. */
function trainFilter(state: LearnerState, tested: readonly Tested[], ind: Indicators): void {
  if (state.filter.trained) return;
  const past = tested
    .flatMap((t) => t.trades.filter((trade) => trade.entryTime < state.forwardStart).map((trade) => ({ style: t.variant.family.style, trade })))
    .sort((a, b) => a.trade.exitTime - b.trade.exitTime);
  for (let epoch = 0; epoch < 2; epoch++)
    for (const { style, trade } of past) {
      const x = marketFeatures(ind, trade.signalIndex);
      if (!x) continue;
      learnFrom((state.filter.styles[style] ??= newModel()), x, trade.ret > 0);
    }
  // the base rate counts each trade once
  for (const model of Object.values(state.filter.styles))
    if (model) {
      model.seen = Math.round(model.seen / 2);
      model.wins = Math.round(model.wins / 2);
    }
  state.filter.trained = true;
}

/**
 * Counts the forward trades that closed up to `until` (open time of a candle) into the arms. The filter guesses each
 * forward trade when it is entered (knowing only trades closed before), and learns from it when it closes; the
 * guesses wait in `state.guesses`. Otherwise trades with the same entry and another exit would tell the filter the
 * answer. Returns how many trades closed.
 */
function absorb(state: LearnerState, tested: readonly Tested[], ind: Indicators, until: number, cursors?: Int32Array): number {
  type Event = { time: number; exit: boolean; t: Tested; trade: Pick<Trade, 'entryTime' | 'signalIndex'> & Partial<Trade> };
  const events: Event[] = [];
  tested.forEach((t, k) => {
    const lastExit = state.arms[t.variant.id]?.last ?? 0;
    let j = cursors ? cursors[k]! : 0;
    for (; j < t.trades.length; j++) {
      const trade = t.trades[j]!;
      if (trade.entryTime > until) break;
      if (trade.entryTime >= state.forwardStart) {
        if (trade.entryTime > state.guessedUntil) events.push({ time: trade.entryTime, exit: false, t, trade });
        if (trade.exitTime <= until && trade.exitTime > lastExit) events.push({ time: trade.exitTime, exit: true, t, trade });
      }
      if (trade.exitTime > until) break;
    }
    if (cursors) cursors[k] = j;
    const open = t.open;
    if (j === t.trades.length && open && open.entryTime <= until && open.entryTime >= state.forwardStart && open.entryTime > state.guessedUntil)
      events.push({ time: open.entryTime, exit: false, t, trade: open });
  });
  // at the same time the entries come first: a trade entered at an open does not know what closes in that candle
  events.sort((a, b) => a.time - b.time || Number(a.exit) - Number(b.exit));
  let closed = 0;
  for (const { exit, t, trade } of events) {
    const style = t.variant.family.style;
    const key = `${t.variant.id}@${trade.entryTime}`;
    const x = marketFeatures(ind, trade.signalIndex);
    const model = (state.filter.styles[style] ??= newModel());
    if (!exit) {
      if (x) state.guesses[key] = [round(filterGuess(model, x)), round((model.wins + 1) / (model.seen + 2))];
      continue;
    }
    const ret = trade.ret!;
    const arm = state.arms[t.variant.id];
    state.arms[t.variant.id] = { ...accAdd(arm ?? emptyAcc(), ret, DECAY), last: trade.exitTime! };
    closed++;
    const guess = state.guesses[key];
    delete state.guesses[key];
    if (guess) {
      const y = ret > 0 ? 1 : 0;
      model.n++;
      model.brier += (guess[0] - y) ** 2;
      model.baseBrier += (guess[1] - y) ** 2;
    }
    if (x) learnFrom(model, x, ret > 0);
  }
  state.guessedUntil = Math.max(state.guessedUntil, until);
  return closed;
}

function topEntry(s: Scored): TopEntry {
  return {
    id: s.tested.variant.id,
    name: variantName(s.tested.variant),
    score: round(s.score),
    n: round(s.count),
    forward: round(s.forward),
    mean: round(s.stats.mean),
    winRate: round(s.stats.winRate),
    profitFactor: Number.isFinite(s.stats.profitFactor) ? round(s.stats.profitFactor) : 99,
  };
}

function summarize(state: LearnerState, ind: Indicators, tested: readonly Tested[], scored: readonly Scored[], eligible: readonly Scored[], last: number): LearnerSummary {
  const cols = ind.cols;
  const tried = tested.filter((t) => t.history.n >= 10).map((t) => summary(t.history));
  let dsr = 0;
  if (tried.length > 1) {
    const mean = tried.reduce((a, s) => a + s.sharpe, 0) / tried.length;
    const variance = tried.reduce((a, s) => a + (s.sharpe - mean) ** 2, 0) / (tried.length - 1);
    dsr = deflatedSharpe(tried.reduce((a, b) => (b.sharpe > a.sharpe ? b : a)), tried.length, variance);
  } else if (tried.length === 1) dsr = psr(tried[0]!);
  const models = Object.values(state.filter.styles).filter((m): m is FilterModel => !!m);
  const brier = models.reduce((a, m) => a + m.brier, 0);
  const baseBrier = models.reduce((a, m) => a + m.baseBrier, 0);
  const champion = scored.find((s) => s.tested.variant.id === state.champion);
  return {
    at: cols.t[last]!,
    candles: last + 1,
    from: cols.t[0]!,
    variants: tested.length,
    families: FAMILIES.length,
    historyTrades: tested.reduce((a, t) => a + t.history.n, 0),
    forwardTrades: round(Object.values(state.arms).reduce((a, arm) => a + arm.n, 0)),
    hold: round(cols.c[last]! / cols.o[0]! - 1),
    dsr: round(dsr),
    trials: tried.length,
    top: eligible.slice(0, 5).map(topEntry),
    champion: champion ? topEntry(champion) : undefined,
    filter: { n: models.reduce((a, m) => a + m.n, 0), useful: models.some(filterUseful), skill: round(baseBrier > 0 ? 1 - brier / baseBrier : 0) },
  };
}

/** Break-even hit rate of a variant: the share of winners it needs with its average win and loss. */
export function breakEvenWinRate(stats: Summary): number {
  const win = stats.avgWin;
  const loss = -stats.avgLoss;
  return win > 0 && loss > 0 ? loss / (win + loss) : 0.5;
}

// --- deciding -------------------------------------------------------------------------------------------------------

export interface StepOptions {
  timeframe: Timeframe;
  costs: Costs;
  /** Largest fall of the book (0,2 = 20 %) a level from Trader up allows. */
  maxDrawdown: number;
  now: number;
  /** Goes by the market cycle with this (daily candles). */
  cycle?: CycleInput;
}

export type ExitWhy = 'signal' | 'market' | 'time' | 'stop' | 'trail' | 'target';

export type Decision =
  | { action: 'none'; why: string }
  | {
      action: 'enter';
      variant: string;
      /** ATR and chart levels of the signal candle; stop and target are set at the fill price. */
      atr: number;
      chartStop?: number;
      chartTarget?: number;
      signalTime: number;
      p?: number;
      /** With real money, and the share of the budget. */
      live: boolean;
      fraction: number;
      /** Market cycle: share of the stake (the coin's volatility). */
      weight?: number;
      why: string;
    }
  | { action: 'exit'; reason: ExitWhy; why: string };

export type EnterDecision = Extract<Decision, { action: 'enter' }>;

/** What to do after candle `last` (the position is managed by the variant that opened it). */
function decide(state: LearnerState, ind: Indicators, champion: Scored | undefined, last: number, memo: Map<string, Signals>): Decision {
  const cols = ind.cols;
  const pos = state.position;
  if (pos) {
    const variant = variantById(pos.variant);
    const signals = variant ? signalsFor(ind, variant, memo) : undefined;
    if (signals?.exit[last]) return { action: 'exit', reason: 'signal', why: `Ausstiegssignal von ${variant ? variantName(variant) : pos.variant}.` };
    if (pos.maxBars > 0 && pos.bars >= pos.maxBars) return { action: 'exit', reason: 'time', why: `Zeitlimit: ${pos.bars} Kerzen gehalten.` };
    return { action: 'none', why: 'Hält die Position.' };
  }
  if (!champion) return { action: 'none', why: 'Kein Einstieg hat nach Kosten einen belastbaren Vorteil. Der Bot wartet und lernt weiter.' };
  const variant = champion.tested.variant;
  const signals = champion.tested.signals;
  if (!signals.entry[last]) return { action: 'none', why: `Wartet auf ein Signal von ${variantName(variant)}.` };
  const atr = ind.atr(14)[last]!;
  if (!entryLevels(cols.c[last]!, atr, variant.exits, signals.stop?.[last], signals.target?.[last])) return { action: 'none', why: 'Signal ohne sinnvollen Stopp.' };
  const x = marketFeatures(ind, last);
  const model = state.filter.styles[variant.family.style];
  const p = x && model ? filterGuess(model, x) : undefined;
  const needed = breakEvenWinRate(champion.stats);
  if (p !== undefined && filterUseful(model) && p < needed)
    return { action: 'none', why: `Signal von ${variantName(variant)}, aber der Filter schätzt die Trefferchance auf ${Math.round(p * 100)} % (nötig ${Math.round(needed * 100)} %).` };
  const live = mayTradeLive(state);
  return {
    action: 'enter',
    variant: variant.id,
    atr,
    chartStop: signals.stop?.[last],
    chartTarget: signals.target?.[last],
    signalTime: cols.t[last]!,
    p,
    live,
    fraction: live ? stakeFraction(state.level, champion.stats) : 0,
    why: `Einstieg: ${variantName(variant)}.`,
  };
}

/** The level allows real money, the bot has its own trades since it was created and was not stopped. */
export function mayTradeLive(state: LearnerState): boolean {
  // the cycle's rule was fixed before the bot saw the coin, so its walk over the past needs no proof by own trades (an
  // entry picked among hundreds does)
  return state.level >= LIVE_LEVEL && (state.cycle !== undefined || state.ownTrades >= OWN_TRADES_FOR_LIVE) && !state.halted;
}

function trailStop(pos: LearnerPosition): void {
  if (!(pos.trail > 0)) return;
  const trail = pos.high - pos.trail * pos.atr;
  if (trail > pos.stop) {
    pos.stop = trail;
    pos.trailed = true;
  }
}

/** Share of the budget for a trade with real money: the level's share, at most a quarter Kelly, at least 10 %. */
export function stakeFraction(level: number, stats: Summary): number {
  const share = LEVELS[level]?.stake ?? 0;
  if (!(share > 0)) return 0;
  const quarterKelly = kelly(stats.mean, stats.sd) / 4;
  return Math.max(0.1, Math.min(share, quarterKelly > 0 ? quarterKelly : 0.1));
}

export interface StepResult {
  decision: Decision;
  /** Forward trades of all variants that were new at this step. */
  newForward: number;
}

/**
 * Learns from the candles (oldest first, closed only) and decides what to do after the newest one. Changes `state`.
 * Does nothing new if the newest candle was already looked at. A stop or target that the candles since the last look
 * reached (the app slept) gives an exit too.
 */
export function learn(state: LearnerState, candles: readonly Candle[], opts: StepOptions): StepResult {
  if (opts.cycle) return { decision: learnCycle(state, candles, opts.cycle), newForward: 0 };
  const cols = columns(candles);
  const n = cols.length;
  if (n < MIN_CANDLES) return { decision: { action: 'none', why: `Erst ${n} Kerzen da, der Test braucht ${MIN_CANDLES}.` }, newForward: 0 };
  const lastTime = cols.t[n - 1]!;
  if (lastTime <= state.evaluated) return { decision: { action: 'none', why: 'Keine neue Kerze.' }, newForward: 0 };
  const ind = new Indicators(cols);
  const memo = new Map<string, Signals>();
  const tested = testAll(ind, opts.costs, state.forwardStart, memo);
  trainFilter(state, tested, ind);
  const newForward = absorb(state, tested, ind, lastTime);
  const scored = scoreAll(state, tested, pooledVariance(tested));
  const { champion, eligible } = choose(state, scored);
  state.summary = summarize(state, ind, tested, scored, eligible, n - 1);
  const pos = state.position;
  let exit: Decision | undefined;
  if (pos) {
    for (let i = 0; i < n; i++) {
      if (cols.t[i]! <= Math.max(state.evaluated, pos.signalTime)) continue;
      pos.bars++;
      if (cols.l[i]! <= pos.stop) exit ??= { action: 'exit', reason: pos.trailed ? 'trail' : 'stop', why: 'Der Kurs hat den Stopp erreicht.' };
      if (pos.target > 0 && cols.h[i]! >= pos.target) exit ??= { action: 'exit', reason: 'target', why: 'Der Kurs hat das Ziel erreicht.' };
      if (cols.h[i]! > pos.high) pos.high = cols.h[i]!;
      trailStop(pos);
    }
  }
  state.evaluated = lastTime;
  return { decision: exit ?? decide(state, ind, champion, n - 1, memo), newForward };
}

/** Opens the bot's position after a fill at `price` (paper or real). */
export function openPosition(state: LearnerState, decision: EnterDecision, price: number, now: number, live: boolean): LearnerPosition | undefined {
  const variant = variantById(decision.variant);
  if (!variant) return undefined;
  const levels =
    variant.id === CYCLE_VARIANT.id
      ? price > 0
        ? { stop: price * (1 - (state.cycle?.rule.stop ?? CYCLE_RULE.stop)), target: Infinity }
        : undefined
      : entryLevels(price, decision.atr, variant.exits, decision.chartStop, decision.chartTarget);
  if (!levels) return undefined;
  state.position = {
    variant: variant.id,
    entryAt: now,
    signalTime: decision.signalTime,
    entry: price,
    stop: levels.stop,
    target: Number.isFinite(levels.target) ? levels.target : 0,
    trail: variant.exits.trailAtr,
    atr: decision.atr,
    high: price,
    bars: 0,
    maxBars: variant.exits.maxBars,
    live,
    p: decision.p,
    ...(decision.weight !== undefined ? { weight: decision.weight } : {}),
  };
  return state.position;
}

/** Stop, trailing stop or target reached at this price (checked between candles); moves the trailing stop up. */
export function checkPrice(state: LearnerState, price: number): 'stop' | 'trail' | 'target' | undefined {
  const pos = state.position;
  if (!pos || !(price > 0)) return undefined;
  if (price > pos.high) {
    pos.high = price;
    trailStop(pos);
  }
  if (price <= pos.stop) return pos.trailed ? 'trail' : 'stop';
  if (pos.target > 0 && price >= pos.target) return 'target';
  return undefined;
}

/**
 * Closes the position: books the trade (with `ret` the real result of a trade with real money, else the price
 * change after costs) and updates the level.
 */
export function closePosition(state: LearnerState, price: number, reason: string, now: number, opts: Pick<StepOptions, 'costs' | 'maxDrawdown'>, ret?: number): BookTrade | undefined {
  const pos = state.position;
  if (!pos) return undefined;
  const result = ret ?? netReturn(pos.entry, price, opts.costs);
  const trade: BookTrade = { variant: pos.variant, entryAt: pos.entryAt, exitAt: now, entry: pos.entry, exit: price, ret: round(result), reason, live: pos.live };
  state.position = undefined;
  state.book = accAdd(state.book, result, DECAY);
  state.equity *= 1 + (pos.weight ?? 1) * result;
  state.peak = Math.max(state.peak, state.equity);
  state.maxDrawdown = Math.max(state.maxDrawdown, 1 - state.equity / state.peak);
  state.trades = [trade, ...state.trades].slice(0, KEPT_TRADES);
  state.bookTrades++;
  if (now >= state.bornAt) state.ownTrades++;
  // (what it said after the last close was "holds")
  if (state.cycle && (reason === 'stop' || reason === 'trail')) state.cycle.why = 'Nach dem Notstopp wartet er auf den nächsten Tagesschluss und prüft den Trend neu.';
  // a loss with real money that takes the book too far below its peak stops the real money (kill switch)
  const drawdown = currentDrawdown(state);
  if (trade.live && drawdown > opts.maxDrawdown && !state.halted) {
    state.halted = `Das Buch liegt ${percent(drawdown)} unter seinem Höchststand (erlaubt sind ${percent(opts.maxDrawdown)}). Kein echtes Geld mehr, bis du es auf seiner Seite wieder erlaubst.`;
  }
  updateLevel(state, now, opts.maxDrawdown);
  return trade;
}

/** How far the book is below its peak now (0,1 = 10 %); it recovers with new highs. */
export function currentDrawdown(state: Pick<LearnerState, 'equity' | 'peak'>): number {
  return state.peak > 0 && state.equity < state.peak ? 1 - state.equity / state.peak : 0;
}

function percent(share: number): string {
  return `${(share * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`;
}

/**
 * The book (`count` trades) earns level `index`. With `relax` (keeping a level the bot has) the bar is a bit lower:
 * one trade less per 10, PSR and profit factor 0,1 lower, as Lehrling a mean down to −0,1 percentage points per trade.
 */
function meets(index: number, count: number, book: Summary, bookPsr: number, drawdown: number, maxDrawdown: number, relax: boolean): boolean {
  const level = LEVELS[index]!;
  if (index === 0) return true;
  if (count < level.trades * (relax ? 0.9 : 1)) return false;
  if (index === 1) return book.mean > (relax ? -0.001 : 0);
  const slack = relax ? 0.1 : 0;
  return bookPsr >= level.psr - slack && book.profitFactor >= level.profitFactor - slack && drawdown <= maxDrawdown;
}

/** Highest level the book earns; the current one stays while it holds with some slack (no jumping back and forth). */
export function updateLevel(state: LearnerState, now: number, maxDrawdown: number): void {
  const book = summary(state.book);
  const bookPsr = psr(book);
  let earned = 0;
  // the drawdown of now counts (a hole of long ago that the book climbed out of does not block it for ever)
  const drawdown = currentDrawdown(state);
  for (let i = 1; i < LEVELS.length; i++) if (meets(i, state.bookTrades, book, bookPsr, drawdown, maxDrawdown, false)) earned = i;
  let next = earned;
  if (earned < state.level && meets(state.level, state.bookTrades, book, bookPsr, drawdown, maxDrawdown, true)) next = state.level;
  if (next !== state.level) {
    state.level = next;
    state.levelSince = now;
  }
}

export interface Progress {
  level: Level;
  next?: Level;
  /** Have and need for the next level. */
  trades: [number, number];
  psr: [number, number];
  profitFactor: [number, number];
  drawdown: [number, number];
}

export function progress(state: LearnerState, maxDrawdown: number): Progress {
  const book = summary(state.book);
  const next = LEVELS[state.level + 1];
  return {
    level: LEVELS[state.level]!,
    next,
    trades: [state.bookTrades, next?.trades ?? 0],
    psr: [book.n > 1 ? psr(book) : 0, next?.psr ?? 0],
    profitFactor: [Number.isFinite(book.profitFactor) ? book.profitFactor : 99, next?.profitFactor ?? 0],
    drawdown: [currentDrawdown(state), maxDrawdown],
  };
}

// --- replay -----------------------------------------------------------------------------------------------------

export interface ReplayResult {
  state: LearnerState;
  /** Book equity and level after each candle of the replay (open time of the candle). */
  curve: { t: number; equity: number; level: number }[];
}

/**
 * The whole learner walked forward over the past: it starts at candle `start` (default: half of the candles, at
 * least MIN_CANDLES) knowing only the backtest before it, then lives through every later candle as the bot would
 * have — learning from the trades that close, choosing champions, trading on paper at the next open. The returned
 * state is where the bot would stand now; a new bot starts from it (its own trades still start at `now`).
 */
export function replay(candles: readonly Candle[], opts: StepOptions, startAt?: number): ReplayResult {
  if (opts.cycle) return replayCycle(candles, opts, opts.cycle);
  const cols = columns(candles);
  const n = cols.length;
  const start = Math.max(Math.min(MIN_CANDLES, n - 1), Math.min(n - 1, startAt ?? Math.floor(n / 2)));
  const state = newLearner(opts.now, cols.t[start]!);
  const curve: ReplayResult['curve'] = [];
  if (n < MIN_CANDLES) return { state, curve };
  const ind = new Indicators(cols);
  const memo = new Map<string, Signals>();
  const tested = testAll(ind, opts.costs, state.forwardStart, memo);
  trainFilter(state, tested, ind);
  const prior = pooledVariance(tested);
  const cursors = new Int32Array(tested.length);
  let closed = 0;
  let scoredAt = 0;
  let pending: Decision | undefined;
  let champion: Scored | undefined;
  let eligible: Scored[] = [];
  let scored: Scored[] = [];
  let bestLevel = 0;
  for (let i = start; i < n; i++) {
    const t = cols.t[i]!;
    const close = (price: number, reason: string) => {
      closePosition(state, price, reason, t, opts);
      closed++;
    };
    // fills at the open of this candle
    if (pending?.action === 'exit') close(cols.o[i]!, pending.reason);
    else if (pending?.action === 'enter') openPosition(state, pending, cols.o[i]!, t, false);
    pending = undefined;
    // stops and targets inside the candle (a gap through them fills at the open)
    const pos = state.position;
    if (pos) {
      const fresh = pos.entryAt === t;
      if (!fresh && cols.o[i]! <= pos.stop) close(cols.o[i]!, pos.trailed ? 'trail' : 'stop');
      else if (!fresh && pos.target > 0 && cols.o[i]! >= pos.target) close(cols.o[i]!, 'target');
      else if (cols.l[i]! <= pos.stop) close(pos.stop, pos.trailed ? 'trail' : 'stop');
      else if (pos.target > 0 && cols.h[i]! >= pos.target) close(pos.target, 'target');
      else {
        pos.bars++;
        if (cols.h[i]! > pos.high) pos.high = cols.h[i]!;
        trailStop(pos);
      }
    }
    // learn from the trades that closed, pick the champion, decide for the next open
    const booked = closed;
    if (absorb(state, tested, ind, t, cursors) > 0 || i === start || !scored.length || booked !== scoredAt) {
      scoredAt = booked;
      scored = scoreAll(state, tested, prior);
      ({ champion, eligible } = choose(state, scored));
    }
    if (i < n - 1) pending = decide(state, ind, champion, i, memo);
    state.evaluated = t;
    bestLevel = Math.max(bestLevel, state.level);
    const mark = state.position ? 1 + netReturn(state.position.entry, cols.c[i]!, opts.costs) : 1;
    curve.push({ t, equity: round(state.equity * mark), level: state.level });
  }
  state.summary = summarize(state, ind, tested, scored, eligible, n - 1);
  const book = curve.length ? curve[curve.length - 1]!.equity - 1 : 0;
  state.replay = {
    from: cols.t[start]!,
    to: cols.t[n - 1]!,
    candles: n - start,
    book: round(book),
    hold: round(cols.c[n - 1]! / cols.o[start]! - 1),
    trades: closed,
    bestLevel,
  };
  // the open replay position stays: the bot manages it from now on (on paper)
  state.ownTrades = 0;
  return { state, curve };
}

// --- the market cycle ---------------------------------------------------------------------------------------------

/** The bot's rule: the measured one, and the remedies for its frequent mistakes that held on many coins. */
function ruleOf(lessons: readonly Lesson[]): CycleRule {
  return lessons.reduce<CycleRule>((rule, lesson) => (lesson.adopted ? { ...rule, ...REMEDIES[lesson.kind].change } : rule), { ...CYCLE_RULE });
}

/** Counts the causes of the losses, and looks up what the remedy for the frequent ones would have done. */
function review(cycle: CycleState, input: CycleInput): void {
  const kinds = (Object.keys(REMEDIES) as Lesson['kind'][]).filter((kind) => (cycle.mistakes[kind]?.[0] ?? 0) >= LESSON_COUNT);
  cycle.lessons = kinds
    .flatMap((kind) => {
      const tried = input.remedies[kind];
      return tried ? [{ ...tried, count: cycle.mistakes[kind]![0] }] : [];
    })
    .sort((a, b) => b.count - a.count);
  cycle.rule = ruleOf(cycle.lessons);
  cycle.coins = input.knowledge.coins;
  cycle.learnt = input.knowledge.learnt;
  cycle.until = input.knowledge.until;
}

function newCycle(): CycleState {
  return { rule: { ...CYCLE_RULE }, mistakes: {}, wins: [0, 0], lessons: [], coins: 0, learnt: 0, until: 0 };
}

function count(cycle: CycleState, ret: number, mistake: MistakeKind | undefined): void {
  if (mistake) {
    const [n, sum] = cycle.mistakes[mistake] ?? [0, 0];
    cycle.mistakes[mistake] = [n + 1, round(sum + ret)];
  } else cycle.wins = [cycle.wins[0] + 1, round(cycle.wins[1] + ret)];
}

/** Looks at the course of the trades that closed since the last candle: which of them were mistakes, and why. */
function studyTrades(state: LearnerState, cycle: CycleState, series: CycleSeries): void {
  for (const trade of state.trades) {
    if (trade.variant !== CYCLE_VARIANT.id || trade.seen) continue;
    let best = 0;
    let worst = 0;
    let days = 0;
    for (let i = 1; i < series.t.length; i++) {
      // the days that ended while it was open
      const close = series.t[i]! + TIMEFRAME_DAY;
      if (close <= trade.entryAt || series.t[i]! > trade.exitAt) continue;
      days++;
      best = Math.max(best, series.c[i]! / trade.entry - 1);
      worst = Math.min(worst, series.c[i]! / (days === 1 ? trade.entry : series.c[i - 1]!) - 1);
    }
    trade.seen = true;
    trade.mistake = mistakeOf({ ret: trade.ret, reason: trade.reason === 'market' ? 'market' : trade.reason === 'stop' ? 'stop' : trade.reason === 'trail' ? 'trail' : 'signal', days, best, worst });
    count(cycle, trade.ret, trade.mistake);
  }
}

const TIMEFRAME_DAY = 86_400_000;
const averages = (n: number) => (n === 1 ? '1 von 3 Schnitten' : `${n} von 3 Schnitten`);

/** One look at a new daily candle: mistakes, knowledge, then the rule. */
function learnCycle(state: LearnerState, candles: readonly Candle[], input: CycleInput): Decision {
  const n = candles.length;
  if (n < CYCLE_MIN_DAYS) return { action: 'none', why: `Erst ${n} Tageskerzen da, der Zyklus braucht ${CYCLE_MIN_DAYS}.` };
  const last = candles[n - 1]!;
  if (last.t <= state.evaluated) {
    // (a bot from before the app said what it waits for)
    if (state.cycle && !state.cycle.plan) state.cycle.plan = planOf(state.cycle, cycleSeries(candles), input);
    return { action: 'none', why: 'Keine neue Kerze.' };
  }
  const cycle = (state.cycle ??= newCycle());
  const series = cycleSeries(candles);
  studyTrades(state, cycle, series);
  review(cycle, input);
  const pos = state.position;
  let exit: Decision | undefined;
  if (pos) {
    for (let i = 0; i < n; i++) {
      if (series.t[i]! <= Math.max(state.evaluated, pos.signalTime)) continue;
      pos.bars++;
      if (series.l[i]! <= pos.stop) exit ??= { action: 'exit', reason: pos.trailed ? 'trail' : 'stop', why: 'Der Kurs hat den Stopp erreicht.' };
      if (series.c[i]! > pos.high) pos.high = series.c[i]!;
      const trail = cycle.rule.trail > 0 ? pos.high * (1 - cycle.rule.trail) : 0;
      if (trail > pos.stop) Object.assign(pos, { stop: trail, trailed: true });
    }
  }
  state.evaluated = last.t;
  const phase = phaseAt(series, input.market, n - 1);
  cycle.phase = phase;
  cycle.vol = Number.isFinite(series.vol[n - 1]!) ? round(series.vol[n - 1]!) : undefined;
  cycle.experience = phase && experienceOf(input.knowledge, phase);
  const decision = exit ?? decideCycle(state, cycle, series, n - 1);
  cycle.why = decision.why;
  cycle.plan = planOf(cycle, series, input);
  return decision;
}

/** What the bot waits for: the closes that let it buy, and those that make it sell. */
function planOf(cycle: CycleState, series: CycleSeries, input: CycleInput): CyclePlan | undefined {
  if (!cycle.phase) return undefined;
  const awaited = (closes: ArrayLike<number>, at: number | undefined): AwaitedClose | undefined => (at === undefined ? undefined : [round(at), closes[closes.length - 1]!]);
  const pair = (coin: number | undefined, market: number | undefined): CyclePlan['buy'] => ({
    ...(coin !== undefined ? { coin: awaited(series.c, coin)! } : {}),
    ...(market !== undefined ? { market: awaited(input.btc!, market)! } : {}),
  });
  const btc = input.btc?.length ? input.btc : undefined;
  return {
    buy: pair(closeForAverages(series.c, cycle.rule.enter), btc && closeForAverages(btc, 2)),
    sell: pair(closeToLose(series.c, 1), btc && closeToLose(btc, cycle.rule.marketExit)),
  };
}

function decideCycle(state: LearnerState, cycle: CycleState, series: CycleSeries, i: number): Decision {
  const phase = cycle.phase;
  if (!phase) return { action: 'none', why: 'Für den Marktzyklus fehlen noch Kerzen (Coin oder Bitcoin).' };
  const signal = cycleSignal(cycle.rule, phase.up, phase.market);
  if (state.position) {
    if (signal === 'exit') return { action: 'exit', reason: 'signal', why: `Der Trend ist gebrochen: Der Kurs liegt nur noch über ${averages(phase.up)}.` };
    if (signal === 'exit-market') return { action: 'exit', reason: 'market', why: `Bitcoins Zyklus ist gekippt: Er liegt nur noch über ${averages(phase.market)}.` };
    return { action: 'none', why: 'Hält die Position: Der Zyklus zeigt weiter nach oben.' };
  }
  if (signal !== 'enter') {
    return {
      action: 'none',
      why:
        phase.up < cycle.rule.enter
          ? `Wartet: Der Coin liegt über ${averages(phase.up)}, gekauft wird ab ${cycle.rule.enter}.`
          : `Wartet auf Bitcoin: Er liegt über ${averages(phase.market)}, gekauft wird ab 2.`,
    };
  }
  const experience = cycle.experience!;
  if (experience.weeks >= PHASE_WEEKS && experience.expected <= 0) {
    return { action: 'none', why: `Der Trend zeigt nach oben, aber diese Marktphase brachte bisher nichts (${experience.weeks} Wochen, im Schnitt ${percent(experience.mean).replace('-', '−')} in 10 Tagen). Der Bot wartet.` };
  }
  const weight = round(stakeOf(series.vol[i]!));
  const live = mayTradeLive(state);
  return {
    action: 'enter',
    variant: CYCLE_VARIANT.id,
    atr: series.c[i]!,
    signalTime: series.t[i]!,
    live,
    fraction: live ? (LEVELS[state.level]?.stake ?? 0) * weight : 0,
    weight,
    why: `Einstieg: Der Coin liegt über ${averages(phase.up)}, Bitcoin über ${averages(phase.market)}${weight < 1 ? `; er schwankt stark, deshalb nur ${percent(weight)} des Einsatzes` : ''}.`,
  };
}

/** A phase seen for fewer weeks than this says nothing yet: the rule alone decides. */
const PHASE_WEEKS = 20;

/** The cycle's rule walked over the coin's past: the book a new bot starts with. The knowledge has no say here: it knows the end. */
function replayCycle(candles: readonly Candle[], opts: StepOptions, input: CycleInput): ReplayResult {
  const series = cycleSeries(candles);
  const n = candles.length;
  const run = runCycle(series, input.market, CYCLE_RULE, opts.costs.perSide);
  const first = run.equity[0]?.t ?? series.t[n - 1]!;
  const state = newLearner(opts.now, first);
  const cycle = (state.cycle = newCycle());
  const curve: ReplayResult['curve'] = [];
  let k = 0;
  let bestLevel = 0;
  for (const point of run.equity) {
    for (; k < run.trades.length && run.trades[k]!.exitT <= point.t; k++) {
      const trade = run.trades[k]!;
      const mistake = mistakeOf(trade);
      state.book = accAdd(state.book, trade.ret, DECAY);
      state.equity *= 1 + trade.stake * trade.ret;
      state.peak = Math.max(state.peak, state.equity);
      state.maxDrawdown = Math.max(state.maxDrawdown, 1 - state.equity / state.peak);
      state.trades = [{ variant: CYCLE_VARIANT.id, entryAt: trade.entryT, exitAt: trade.exitT, entry: trade.entry, exit: trade.exit, ret: round(trade.ret), reason: trade.reason, live: false, seen: true, ...(mistake ? { mistake } : {}) }, ...state.trades].slice(0, KEPT_TRADES);
      state.bookTrades++;
      count(cycle, trade.ret, mistake);
      updateLevel(state, trade.exitT, opts.maxDrawdown);
      bestLevel = Math.max(bestLevel, state.level);
    }
    curve.push({ t: point.t, equity: round(point.v), level: state.level });
  }
  if (run.open) {
    state.position = {
      variant: CYCLE_VARIANT.id,
      entryAt: run.open.entryT,
      signalTime: series.t[n - 1]!,
      entry: run.open.entry,
      stop: run.open.entry * (1 - CYCLE_RULE.stop),
      target: 0,
      trail: 0,
      atr: 0,
      high: run.open.high,
      bars: run.open.days,
      maxBars: 0,
      live: false,
      weight: round(run.open.stake),
    };
  }
  state.evaluated = series.t[n - 1]!;
  review(cycle, input);
  const phase = phaseAt(series, input.market, n - 1);
  cycle.phase = phase;
  cycle.vol = Number.isFinite(series.vol[n - 1]!) ? round(series.vol[n - 1]!) : undefined;
  cycle.experience = phase && experienceOf(input.knowledge, phase);
  cycle.why = decideCycle(state, cycle, series, n - 1).why;
  cycle.plan = planOf(cycle, series, input);
  const from = Math.max(0, series.t.indexOf(first));
  state.replay = {
    from: first,
    to: series.t[n - 1]!,
    candles: run.equity.length,
    book: round((curve[curve.length - 1]?.equity ?? 1) - 1),
    hold: round(series.c[n - 1]! / series.o[from]! - 1),
    trades: run.trades.length,
    bestLevel,
  };
  return { state, curve };
}
