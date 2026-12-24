// The library of known entries (src/trading/): setups traders use, each with a few common parameter sets and a few
// ways out (stop under the entry, target, trailing stop, time limit). Every combination is one variant the learner
// tests on the candles; spot only and long only: an entry buys the token, an exit sells it back for the stablecoin.
// Signals are read at the close of a candle and filled at the open of the next one, so no variant sees the future.
import type { Columns } from './candles.ts';
import {
  adx,
  atr,
  bollinger,
  donchian,
  ema,
  highest,
  keltner,
  lowest,
  macd,
  roc,
  rsi,
  sma,
  stochastic,
  supertrend,
  swings,
  zscore,
  type Series,
} from './indicators.ts';

export type Style = 'trend' | 'breakout' | 'reversion' | 'pattern' | 'fibonacci';

export interface Signals {
  /** 1 at a candle whose close says: buy at the next open. */
  entry: Uint8Array;
  /** 1 at a candle whose close says: sell at the next open. */
  exit: Uint8Array;
  /** Stop of an entry at that candle from the chart (under the swing), for exits with `structure`. */
  stop?: Float64Array;
  /** Target of an entry at that candle from the chart (the swing high), for exits with `structure`. */
  target?: Float64Array;
}

/** How a trade ends besides the exit signal. ATR multiples use the ATR(14) of the signal candle; 0 = not used. */
export interface ExitRules {
  stopAtr: number;
  targetAtr: number;
  trailAtr: number;
  /** Sell after this many candles (0 = no limit). */
  maxBars: number;
  /** Use the stop and target of the signal (Fibonacci: under the swing low, at the swing high). */
  structure?: boolean;
}

export interface Family {
  id: string;
  name: string;
  style: Style;
  /** What the entry is, in one or two sentences. */
  text: string;
  /** Parameter sets (each one gives variants with all exits of the style). */
  grid: readonly (readonly number[])[];
  /** How the parameters read in a name ("9/21"). */
  label(params: readonly number[]): string;
  signals(ind: Indicators, params: readonly number[]): Signals;
}

export interface Variant {
  /** Stable id: family, parameters, exit ("ema-cross:9-21:A"). */
  id: string;
  family: Family;
  params: readonly number[];
  exitCode: string;
  exits: ExitRules;
}

const EXITS: Record<Style, Record<string, ExitRules>> = {
  trend: {
    A: { stopAtr: 2, targetAtr: 0, trailAtr: 0, maxBars: 0 },
    B: { stopAtr: 3, targetAtr: 0, trailAtr: 3, maxBars: 0 },
    C: { stopAtr: 2, targetAtr: 4, trailAtr: 0, maxBars: 0 },
    D: { stopAtr: 1.5, targetAtr: 0, trailAtr: 2, maxBars: 60 },
  },
  breakout: {
    A: { stopAtr: 2, targetAtr: 0, trailAtr: 0, maxBars: 0 },
    B: { stopAtr: 3, targetAtr: 0, trailAtr: 3, maxBars: 0 },
    C: { stopAtr: 2, targetAtr: 4, trailAtr: 0, maxBars: 0 },
    D: { stopAtr: 1.5, targetAtr: 0, trailAtr: 2, maxBars: 60 },
  },
  reversion: {
    A: { stopAtr: 2, targetAtr: 0, trailAtr: 0, maxBars: 12 },
    B: { stopAtr: 3, targetAtr: 0, trailAtr: 0, maxBars: 24 },
    C: { stopAtr: 1.5, targetAtr: 2, trailAtr: 0, maxBars: 24 },
    D: { stopAtr: 2.5, targetAtr: 3.5, trailAtr: 0, maxBars: 48 },
  },
  pattern: {
    A: { stopAtr: 1.5, targetAtr: 3, trailAtr: 0, maxBars: 40 },
    B: { stopAtr: 2, targetAtr: 4, trailAtr: 0, maxBars: 60 },
    C: { stopAtr: 2, targetAtr: 0, trailAtr: 2.5, maxBars: 60 },
    D: { stopAtr: 1, targetAtr: 2, trailAtr: 0, maxBars: 20 },
  },
  fibonacci: {
    A: { stopAtr: 2, targetAtr: 0, trailAtr: 0, maxBars: 60, structure: true },
    B: { stopAtr: 2, targetAtr: 0, trailAtr: 2.5, maxBars: 60, structure: true },
    C: { stopAtr: 2, targetAtr: 4, trailAtr: 0, maxBars: 60 },
    D: { stopAtr: 2, targetAtr: 0, trailAtr: 0, maxBars: 30, structure: true },
  },
};

export function exitRules(style: Style, code: string): ExitRules | undefined {
  return EXITS[style][code];
}

/** Indicators of one candle series, each computed once and shared by all variants. */
export class Indicators {
  readonly n: number;
  private readonly memo = new Map<string, unknown>();

  constructor(readonly cols: Columns) {
    this.n = cols.length;
  }

  private get<T>(key: string, make: () => T): T {
    if (!this.memo.has(key)) this.memo.set(key, make());
    return this.memo.get(key) as T;
  }

  ema(n: number): Series {
    return this.get(`ema${n}`, () => ema(this.cols.c, n));
  }
  sma(n: number): Series {
    return this.get(`sma${n}`, () => sma(this.cols.c, n));
  }
  rsi(n: number): Series {
    return this.get(`rsi${n}`, () => rsi(this.cols.c, n));
  }
  atr(n = 14): Series {
    return this.get(`atr${n}`, () => atr(this.cols.h, this.cols.l, this.cols.c, n));
  }
  bollinger(n: number, k: number) {
    return this.get(`bb${n}-${k}`, () => bollinger(this.cols.c, n, k));
  }
  keltner(n: number, mult: number) {
    return this.get(`kc${n}-${mult}`, () => keltner(this.cols.h, this.cols.l, this.cols.c, n, mult));
  }
  macd(fast: number, slow: number, signal: number) {
    return this.get(`macd${fast}-${slow}-${signal}`, () => macd(this.cols.c, fast, slow, signal));
  }
  donchian(n: number) {
    return this.get(`dc${n}`, () => donchian(this.cols.h, this.cols.l, n));
  }
  stochastic(k: number, d: number) {
    return this.get(`st${k}-${d}`, () => stochastic(this.cols.h, this.cols.l, this.cols.c, k, d));
  }
  adx(n: number) {
    return this.get(`adx${n}`, () => adx(this.cols.h, this.cols.l, this.cols.c, n));
  }
  supertrend(n: number, mult: number) {
    return this.get(`stt${n}-${mult}`, () => supertrend(this.cols.h, this.cols.l, this.cols.c, n, mult));
  }
  roc(n: number): Series {
    return this.get(`roc${n}`, () => roc(this.cols.c, n));
  }
  zscore(n: number): Series {
    return this.get(`z${n}`, () => zscore(this.cols.c, n));
  }
  highestHigh(n: number): Series {
    return this.get(`hh${n}`, () => highest(this.cols.h, n));
  }
  lowestLow(n: number): Series {
    return this.get(`ll${n}`, () => lowest(this.cols.l, n));
  }
  highestClose(n: number): Series {
    return this.get(`hc${n}`, () => highest(this.cols.c, n));
  }
  volumeAverage(n: number): Series {
    return this.get(`va${n}`, () => sma(this.cols.v, n));
  }
  swings(n: number) {
    return this.get(`sw${n}`, () => swings(this.cols.h, this.cols.l, n));
  }
}

const ok = (x: number) => !Number.isNaN(x);

/** a crosses above b at i. */
function crossUp(a: ArrayLike<number>, b: ArrayLike<number>, i: number): boolean {
  return i > 0 && ok(a[i]!) && ok(b[i]!) && ok(a[i - 1]!) && ok(b[i - 1]!) && a[i]! > b[i]! && a[i - 1]! <= b[i - 1]!;
}

/** a crosses above the level at i. */
function crossAbove(a: ArrayLike<number>, level: number, i: number): boolean {
  return i > 0 && ok(a[i]!) && ok(a[i - 1]!) && a[i]! > level && a[i - 1]! <= level;
}

function signalsOf(n: number, entry: (i: number) => boolean, exit: (i: number) => boolean): Signals {
  const s: Signals = { entry: new Uint8Array(n), exit: new Uint8Array(n) };
  for (let i = 1; i < n; i++) {
    if (entry(i)) s.entry[i] = 1;
    if (exit(i)) s.exit[i] = 1;
  }
  return s;
}

const never = () => false;

/** Typical price series and the commodity channel index. */
function cci(cols: Columns, n: number): Series {
  const tp = new Float64Array(cols.length);
  for (let i = 0; i < cols.length; i++) tp[i] = (cols.h[i]! + cols.l[i]! + cols.c[i]!) / 3;
  const mean = sma(tp, n);
  const out = new Float64Array(cols.length).fill(Number.NaN);
  for (let i = n - 1; i < cols.length; i++) {
    let dev = 0;
    for (let j = i - n + 1; j <= i; j++) dev += Math.abs(tp[j]! - mean[i]!);
    dev /= n;
    if (dev > 0) out[i] = (tp[i]! - mean[i]!) / (0.015 * dev);
  }
  return out;
}

/** Williams %R over n candles (−100 … 0). */
function williams(cols: Columns, n: number): Series {
  const hh = highest(cols.h, n);
  const ll = lowest(cols.l, n);
  const out = new Float64Array(cols.length).fill(Number.NaN);
  for (let i = 0; i < cols.length; i++) if (hh[i]! > ll[i]!) out[i] = ((hh[i]! - cols.c[i]!) / (hh[i]! - ll[i]!)) * -100;
  return out;
}

/** Aroon up and down over n candles (0 … 100). */
function aroon(cols: Columns, n: number): { up: Series; down: Series } {
  const up = new Float64Array(cols.length).fill(Number.NaN);
  const down = new Float64Array(cols.length).fill(Number.NaN);
  for (let i = n; i < cols.length; i++) {
    let hiAt = i;
    let loAt = i;
    for (let j = i - n; j <= i; j++) {
      if (cols.h[j]! >= cols.h[hiAt]!) hiAt = j;
      if (cols.l[j]! <= cols.l[loAt]!) loAt = j;
    }
    up[i] = (100 * (n - (i - hiAt))) / n;
    down[i] = (100 * (n - (i - loAt))) / n;
  }
  return { up, down };
}

/** Parabolic SAR (Wilder): the stop line and whether it is under the price (uptrend). */
function parabolicSar(cols: Columns, start: number, max: number): { sar: Series; up: Uint8Array } {
  const n = cols.length;
  const sar = new Float64Array(n).fill(Number.NaN);
  const up = new Uint8Array(n);
  if (n < 2) return { sar, up };
  let trendUp = cols.c[1]! >= cols.c[0]!;
  let ep = trendUp ? Math.max(cols.h[0]!, cols.h[1]!) : Math.min(cols.l[0]!, cols.l[1]!);
  let value = trendUp ? Math.min(cols.l[0]!, cols.l[1]!) : Math.max(cols.h[0]!, cols.h[1]!);
  let af = start;
  for (let i = 1; i < n; i++) {
    if (i > 1) {
      value += af * (ep - value);
      if (trendUp) value = Math.min(value, cols.l[i - 1]!, cols.l[i - 2]!);
      else value = Math.max(value, cols.h[i - 1]!, cols.h[i - 2]!);
      if (trendUp && cols.l[i]! < value) {
        trendUp = false;
        value = ep;
        ep = cols.l[i]!;
        af = start;
      } else if (!trendUp && cols.h[i]! > value) {
        trendUp = true;
        value = ep;
        ep = cols.h[i]!;
        af = start;
      } else if (trendUp && cols.h[i]! > ep) {
        ep = cols.h[i]!;
        af = Math.min(max, af + start);
      } else if (!trendUp && cols.l[i]! < ep) {
        ep = cols.l[i]!;
        af = Math.min(max, af + start);
      }
    }
    sar[i] = value;
    up[i] = trendUp ? 1 : 0;
  }
  return { sar, up };
}

/** Heikin-Ashi open and close. */
function heikinAshi(cols: Columns): { open: Series; close: Series } {
  const open = new Float64Array(cols.length);
  const close = new Float64Array(cols.length);
  for (let i = 0; i < cols.length; i++) {
    close[i] = (cols.o[i]! + cols.h[i]! + cols.l[i]! + cols.c[i]!) / 4;
    open[i] = i === 0 ? (cols.o[0]! + cols.c[0]!) / 2 : (open[i - 1]! + close[i - 1]!) / 2;
  }
  return { open, close };
}

/** Ichimoku: conversion and base line now; the cloud at a candle was drawn `base` candles earlier (26 in 9/26/52). */
function ichimoku(ind: Indicators, conv: number, base: number, spanB: number): { tenkan: Series; kijun: Series; cloudTop: Series } {
  const { h, l } = ind.cols;
  const mid = (n: number) => {
    const hh = highest(h, n);
    const ll = lowest(l, n);
    const out = new Float64Array(h.length).fill(Number.NaN);
    for (let i = 0; i < h.length; i++) if (ok(hh[i]!) && ok(ll[i]!)) out[i] = (hh[i]! + ll[i]!) / 2;
    return out;
  };
  const tenkan = mid(conv);
  const kijun = mid(base);
  const b = mid(spanB);
  const cloudTop = new Float64Array(h.length).fill(Number.NaN);
  for (let i = base; i < h.length; i++) {
    const j = i - base;
    const a = (tenkan[j]! + kijun[j]!) / 2;
    if (ok(a) && ok(b[j]!)) cloudTop[i] = Math.max(a, b[j]!);
  }
  return { tenkan, kijun, cloudTop };
}

const body = (cols: Columns, i: number) => Math.abs(cols.c[i]! - cols.o[i]!);
const green = (cols: Columns, i: number) => cols.c[i]! > cols.o[i]!;
const red = (cols: Columns, i: number) => cols.c[i]! < cols.o[i]!;

export const FAMILIES: readonly Family[] = [
  {
    id: 'ema-cross',
    name: 'EMA-Kreuz',
    style: 'trend',
    text: 'Die schnelle EMA kreuzt die langsame nach oben (bei 50/200 das „Golden Cross“); raus, wenn sie zurückkreuzt.',
    grid: [[9, 21], [12, 26], [20, 50], [21, 55], [50, 200]],
    label: ([f, s]) => `${f}/${s}`,
    signals(ind, [f, s]) {
      const fast = ind.ema(f!);
      const slow = ind.ema(s!);
      return signalsOf(ind.n, (i) => crossUp(fast, slow, i), (i) => crossUp(slow, fast, i));
    },
  },
  {
    id: 'rsi-dip',
    name: 'RSI-Rücksetzer im Aufwärtstrend',
    style: 'reversion',
    text: 'Über dem langen Durchschnitt fällt der RSI(14) unter eine Schwelle und dreht wieder darüber: Kauf des Rücksetzers; raus, wenn der RSI hoch steht.',
    grid: [[30, 65, 200], [35, 65, 200], [40, 70, 200], [30, 65, 100], [35, 70, 100], [40, 60, 50]],
    label: ([lo, hi, t]) => `${lo}/${hi} über SMA ${t}`,
    signals(ind, [lo, hi, t]) {
      const r = ind.rsi(14);
      const trend = ind.sma(t!);
      const c = ind.cols.c;
      return signalsOf(ind.n, (i) => c[i]! > trend[i]! && crossAbove(r, lo!, i), (i) => r[i]! >= hi!);
    },
  },
  {
    id: 'connors-rsi2',
    name: 'RSI-2 nach Connors',
    style: 'reversion',
    text: 'Über der SMA 200 (bzw. 100) ist der RSI(2) extrem tief: kurzer Rücksetzer im Trend; raus, wenn der Kurs über der SMA 5 schließt.',
    grid: [[5, 200], [10, 200], [5, 100], [10, 100]],
    label: ([x, t]) => `RSI(2) < ${x}, SMA ${t}`,
    signals(ind, [x, t]) {
      const r = ind.rsi(2);
      const trend = ind.sma(t!);
      const exitLine = ind.sma(5);
      const c = ind.cols.c;
      return signalsOf(ind.n, (i) => c[i]! > trend[i]! && r[i]! < x!, (i) => c[i]! > exitLine[i]!);
    },
  },
  {
    id: 'bb-revert',
    name: 'Bollinger-Rückkehr',
    style: 'reversion',
    text: 'Der Kurs schließt unter dem unteren Bollinger-Band und kommt wieder hinein; raus an der Mittellinie.',
    grid: [[20, 2, 0], [20, 2.5, 0], [20, 2, 200], [50, 2, 0]],
    label: ([n, k, t]) => `${n}/${String(k).replace('.', ',')}${t ? ` über SMA ${t}` : ''}`,
    signals(ind, [n, k, t]) {
      const bb = ind.bollinger(n!, k!);
      const trend = t ? ind.sma(t) : undefined;
      const c = ind.cols.c;
      return signalsOf(ind.n, (i) => crossUp(c, bb.lower, i) && (!trend || c[i]! > trend[i]!), (i) => c[i]! >= bb.mid[i]!);
    },
  },
  {
    id: 'bb-squeeze',
    name: 'Bollinger-Squeeze-Ausbruch',
    style: 'breakout',
    text: 'Die Bänder sind so eng wie lange nicht (Squeeze), dann schließt der Kurs über dem oberen Band; raus unter der Mittellinie.',
    grid: [[20, 50], [20, 100], [20, 0]],
    label: ([n, m]) => (m ? `${n}, enger als ${m} Kerzen` : `${n}, ohne Squeeze`),
    signals(ind, [n, m]) {
      const bb = ind.bollinger(n!, 2);
      const c = ind.cols.c;
      const narrow = m ? lowest(bb.width, m) : undefined;
      const squeezed = (i: number) => {
        if (!narrow) return true;
        for (let j = Math.max(0, i - 5); j <= i; j++) if (bb.width[j]! <= narrow[j]! * 1.1) return true;
        return false;
      };
      return signalsOf(ind.n, (i) => crossUp(c, bb.upper, i) && squeezed(i), (i) => c[i]! < bb.mid[i]!);
    },
  },
  {
    id: 'donchian',
    name: 'Donchian-Ausbruch (Turtle)',
    style: 'breakout',
    text: 'Schlusskurs über dem höchsten Hoch der letzten n Kerzen (Turtle-Regel); raus unter dem tiefsten Tief der letzten m Kerzen.',
    grid: [[20, 10], [55, 20], [10, 5], [100, 50]],
    label: ([n, m]) => `${n}/${m}`,
    signals(ind, [n, m]) {
      const up = ind.donchian(n!).upper;
      const down = ind.donchian(m!).lower;
      const c = ind.cols.c;
      return signalsOf(ind.n, (i) => crossUp(c, up, i), (i) => c[i]! < down[i]!);
    },
  },
  {
    id: 'macd',
    name: 'MACD-Kreuz',
    style: 'trend',
    text: 'Die MACD-Linie kreuzt ihre Signallinie nach oben (wahlweise nur unter der Nulllinie); raus beim Kreuz nach unten.',
    grid: [[12, 26, 9, 0], [12, 26, 9, 1], [8, 21, 5, 0], [19, 39, 9, 0]],
    label: ([f, s, g, below]) => `${f}/${s}/${g}${below ? ' unter null' : ''}`,
    signals(ind, [f, s, g, below]) {
      const m = ind.macd(f!, s!, g!);
      return signalsOf(ind.n, (i) => crossUp(m.macd, m.signal, i) && (!below || m.macd[i]! < 0), (i) => crossUp(m.signal, m.macd, i));
    },
  },
  {
    id: 'supertrend',
    name: 'Supertrend-Wende',
    style: 'trend',
    text: 'Der Supertrend springt unter den Kurs (Wechsel in den Aufwärtstrend); raus, wenn er wieder darüber springt.',
    grid: [[10, 3], [10, 2], [14, 2.5], [20, 4]],
    label: ([n, m]) => `${n}/${String(m).replace('.', ',')}`,
    signals(ind, [n, m]) {
      const st = ind.supertrend(n!, m!);
      return signalsOf(ind.n, (i) => st.up[i] === 1 && st.up[i - 1] === 0 && ok(st.line[i - 1]!), (i) => st.up[i] === 0 && st.up[i - 1] === 1);
    },
  },
  {
    id: 'stoch',
    name: 'Stochastik aus dem Überverkauft',
    style: 'reversion',
    text: '%K kreuzt %D nach oben, während beide unter der Schwelle (überverkauft) liegen; raus über 80.',
    grid: [[14, 3, 20], [14, 3, 30], [5, 3, 20]],
    label: ([k, d, lvl]) => `${k}/${d} unter ${lvl}`,
    signals(ind, [k, d, lvl]) {
      const st = ind.stochastic(k!, d!);
      return signalsOf(ind.n, (i) => crossUp(st.k, st.d, i) && st.k[i - 1]! < lvl! && st.d[i]! < lvl!, (i) => st.k[i]! > 80);
    },
  },
  {
    id: 'momentum',
    name: 'Momentum (ROC)',
    style: 'trend',
    text: 'Die Kursänderung über n Kerzen steigt über eine Schwelle, über dem langen Durchschnitt; raus, wenn sie negativ wird.',
    grid: [[10, 3], [20, 5], [50, 10], [20, 0]],
    label: ([n, p]) => `${n} Kerzen > ${p} %`,
    signals(ind, [n, p]) {
      const r = ind.roc(n!);
      const trend = ind.sma(200);
      const c = ind.cols.c;
      return signalsOf(ind.n, (i) => crossAbove(r, p! / 100, i) && c[i]! > trend[i]!, (i) => r[i]! < 0);
    },
  },
  {
    id: 'ema-pullback',
    name: 'Rücksetzer an die EMA im Trend',
    style: 'pattern',
    text: 'Im Aufwärtstrend (EMA über der langen) setzt der Kurs an die EMA zurück und schließt grün darüber.',
    grid: [[20, 100], [20, 200], [50, 200], [10, 50]],
    label: ([f, t]) => `EMA ${f} über EMA ${t}`,
    signals(ind, [f, t]) {
      const fast = ind.ema(f!);
      const trend = ind.ema(t!);
      const { c, l } = ind.cols;
      return signalsOf(
        ind.n,
        (i) => fast[i]! > trend[i]! && c[i]! > trend[i]! && l[i]! <= fast[i]! && c[i]! > fast[i]! && green(ind.cols, i),
        (i) => c[i]! < trend[i]!,
      );
    },
  },
  {
    id: 'fibonacci',
    name: 'Fibonacci-Rücksetzer',
    style: 'fibonacci',
    text: 'Nach einem Anstieg (Tief vor Hoch in den letzten n Kerzen) berührt der Kurs das Fibonacci-Niveau und schließt darüber; Stopp unter dem Tief des Schwungs, Ziel das Hoch.',
    grid: [[40, 0.5], [40, 0.618], [40, 0.786], [40, 0.886], [80, 0.5], [80, 0.618], [80, 0.786], [80, 0.886]],
    label: ([n, f]) => `${String(f).replace('.', ',')} über ${n} Kerzen`,
    signals(ind, [n, f]) {
      const sw = ind.swings(n!);
      const range = ind.atr(14);
      const { c, l } = ind.cols;
      const s = signalsOf(
        ind.n,
        (i) => {
          if (!sw.upswing[i] || !ok(range[i]!)) return false;
          const hi = sw.hi[i]!;
          const lo = sw.lo[i]!;
          if (hi - lo < 4 * range[i]!) return false;
          const level = hi - f! * (hi - lo);
          return l[i]! <= level && c[i]! > level && c[i]! < hi;
        },
        never,
      );
      s.stop = new Float64Array(ind.n).fill(Number.NaN);
      s.target = new Float64Array(ind.n).fill(Number.NaN);
      for (let i = 0; i < ind.n; i++) {
        if (!s.entry[i]) continue;
        s.stop[i] = sw.lo[i]! - 0.5 * range[i]!;
        s.target[i] = sw.hi[i]!;
      }
      return s;
    },
  },
  {
    id: 'volume-breakout',
    name: 'Ausbruch mit Volumen',
    style: 'breakout',
    text: 'Schlusskurs über dem höchsten Schluss der letzten n Kerzen bei mindestens k-fachem Durchschnittsvolumen; raus unter der EMA 20.',
    grid: [[20, 1.5], [20, 2.5], [50, 1.5], [50, 2.5]],
    label: ([n, k]) => `${n} Kerzen, Volumen × ${String(k).replace('.', ',')}`,
    signals(ind, [n, k]) {
      const top = ind.highestClose(n!);
      const avg = ind.volumeAverage(20);
      const exitLine = ind.ema(20);
      const { c, v } = ind.cols;
      return signalsOf(ind.n, (i) => c[i]! > top[i - 1]! && avg[i - 1]! > 0 && v[i]! >= k! * avg[i - 1]!, (i) => c[i]! < exitLine[i]!);
    },
  },
  {
    id: 'adx-di',
    name: 'ADX-Trend (DI-Kreuz)',
    style: 'trend',
    text: '+DI kreuzt −DI nach oben, während der ADX einen Trend zeigt; raus, wenn −DI wieder oben ist.',
    grid: [[14, 20], [14, 25], [14, 30]],
    label: ([n, t]) => `ADX(${n}) > ${t}`,
    signals(ind, [n, t]) {
      const a = ind.adx(n!);
      return signalsOf(ind.n, (i) => crossUp(a.plusDi, a.minusDi, i) && a.adx[i]! > t!, (i) => crossUp(a.minusDi, a.plusDi, i));
    },
  },
  {
    id: 'keltner',
    name: 'Keltner-Ausbruch',
    style: 'breakout',
    text: 'Schlusskurs über dem oberen Keltner-Kanal (EMA plus ATR); raus unter der Mittellinie.',
    grid: [[20, 1.5], [20, 2], [50, 2]],
    label: ([n, m]) => `${n}/${String(m).replace('.', ',')}`,
    signals(ind, [n, m]) {
      const kc = ind.keltner(n!, m!);
      const c = ind.cols.c;
      return signalsOf(ind.n, (i) => crossUp(c, kc.upper, i), (i) => c[i]! < kc.mid[i]!);
    },
  },
  {
    id: 'inside-bar',
    name: 'Inside-Bar-Ausbruch',
    style: 'pattern',
    text: 'Eine Kerze liegt ganz in der vorigen (Inside Bar), die nächste schließt über ihrem Hoch.',
    grid: [[0], [50]],
    label: ([t]) => (t ? `über EMA ${t}` : 'ohne Trendfilter'),
    signals(ind, [t]) {
      const trend = t ? ind.ema(t) : undefined;
      const { h, l, c } = ind.cols;
      return signalsOf(
        ind.n,
        (i) => i >= 2 && h[i - 1]! <= h[i - 2]! && l[i - 1]! >= l[i - 2]! && c[i]! > h[i - 1]! && (!trend || c[i]! > trend[i]!),
        never,
      );
    },
  },
  {
    id: 'engulfing',
    name: 'Bullish Engulfing',
    style: 'pattern',
    text: 'Eine grüne Kerze umschließt den Körper der roten davor, nach einem Rückgang bzw. als Rücksetzer im Aufwärtstrend.',
    grid: [[0], [200]],
    label: ([t]) => (t ? `über SMA ${t}` : 'nach Rückgang'),
    signals(ind, [t]) {
      const trend = t ? ind.sma(t) : undefined;
      const short = ind.ema(20);
      const cols = ind.cols;
      return signalsOf(
        ind.n,
        (i) =>
          red(cols, i - 1) &&
          green(cols, i) &&
          cols.o[i]! <= cols.c[i - 1]! &&
          cols.c[i]! >= cols.o[i - 1]! &&
          body(cols, i) > body(cols, i - 1) &&
          (trend ? cols.c[i]! > trend[i]! : cols.c[i - 1]! < short[i - 1]!),
        never,
      );
    },
  },
  {
    id: 'zscore',
    name: 'Z-Score-Rückkehr',
    style: 'reversion',
    text: 'Der Kurs liegt mehr als k Standardabweichungen unter seinem Durchschnitt und dreht zurück; raus am Durchschnitt.',
    grid: [[20, 2], [20, 2.5], [50, 2], [50, 2.5]],
    label: ([n, k]) => `${n} Kerzen, −${String(k).replace('.', ',')} σ`,
    signals(ind, [n, k]) {
      const z = ind.zscore(n!);
      return signalsOf(ind.n, (i) => crossAbove(z, -k!, i), (i) => z[i]! >= 0);
    },
  },
  {
    id: 'ichimoku',
    name: 'Ichimoku (Tenkan/Kijun über der Wolke)',
    style: 'trend',
    text: 'Tenkan-sen kreuzt Kijun-sen nach oben, der Kurs steht über der Wolke; raus beim Kreuz nach unten.',
    grid: [[9, 26, 52], [20, 60, 120]],
    label: ([a, b, s]) => `${a}/${b}/${s}`,
    signals(ind, [a, b, s]) {
      const ich = ichimoku(ind, a!, b!, s!);
      const c = ind.cols.c;
      return signalsOf(ind.n, (i) => crossUp(ich.tenkan, ich.kijun, i) && c[i]! > ich.cloudTop[i]!, (i) => crossUp(ich.kijun, ich.tenkan, i));
    },
  },
  {
    id: 'hammer',
    name: 'Hammer nach Rückgang',
    style: 'pattern',
    text: 'Langer unterer Docht (mindestens doppelter Körper) unter der EMA 20 bei RSI unter 45; wahlweise erst, wenn die nächste Kerze über dem Hoch schließt.',
    grid: [[0], [1]],
    label: ([confirm]) => (confirm ? 'mit Bestätigung' : 'sofort'),
    signals(ind, [confirm]) {
      const cols = ind.cols;
      const short = ind.ema(20);
      const r = ind.rsi(14);
      const isHammer = (i: number) => {
        const range = cols.h[i]! - cols.l[i]!;
        if (!(range > 0)) return false;
        const b = body(cols, i);
        const lower = Math.min(cols.o[i]!, cols.c[i]!) - cols.l[i]!;
        const upper = cols.h[i]! - Math.max(cols.o[i]!, cols.c[i]!);
        return lower >= 2 * b && upper <= 0.3 * range && b > 0 && cols.c[i]! < short[i]! && r[i]! < 45;
      };
      return signalsOf(ind.n, (i) => (confirm ? isHammer(i - 1) && cols.c[i]! > cols.h[i - 1]! : isHammer(i)), never);
    },
  },
  {
    id: 'three-soldiers',
    name: 'Drei weiße Soldaten',
    style: 'pattern',
    text: 'Drei grüne Kerzen mit höheren Schlusskursen, jede öffnet im Körper der vorigen und schließt nahe ihrem Hoch, nach einem Rückgang.',
    grid: [[20]],
    label: () => 'nach Rückgang',
    signals(ind, [n]) {
      const cols = ind.cols;
      const short = ind.ema(n!);
      const strong = (i: number) => green(cols, i) && cols.c[i]! >= cols.h[i]! - 0.3 * (cols.h[i]! - cols.l[i]!);
      return signalsOf(
        ind.n,
        (i) =>
          i >= 3 &&
          strong(i) &&
          strong(i - 1) &&
          strong(i - 2) &&
          cols.c[i]! > cols.c[i - 1]! &&
          cols.c[i - 1]! > cols.c[i - 2]! &&
          cols.o[i]! >= cols.o[i - 1]! &&
          cols.o[i]! <= cols.c[i - 1]! &&
          cols.o[i - 1]! >= cols.o[i - 2]! &&
          cols.o[i - 1]! <= cols.c[i - 2]! &&
          cols.c[i - 3]! < short[i - 3]!,
        never,
      );
    },
  },
  {
    id: 'heikin-ashi',
    name: 'Heikin-Ashi-Wende',
    style: 'trend',
    text: 'Nach mehreren roten Heikin-Ashi-Kerzen kommt eine grüne ohne unteren Docht (starker Wechsel); raus bei der nächsten roten.',
    grid: [[2], [3]],
    label: ([k]) => `nach ${k} roten`,
    signals(ind, [k]) {
      const ha = heikinAshi(ind.cols);
      const l = ind.cols.l;
      const haGreen = (i: number) => ha.close[i]! > ha.open[i]!;
      return signalsOf(
        ind.n,
        (i) => {
          if (i < k! + 1 || !haGreen(i)) return false;
          for (let j = i - k!; j < i; j++) if (haGreen(j)) return false;
          // no lower wick: the low of the Heikin-Ashi candle is its body
          return l[i]! >= Math.min(ha.open[i]!, ha.close[i]!);
        },
        (i) => !haGreen(i) && haGreen(i - 1),
      );
    },
  },
  {
    id: 'psar',
    name: 'Parabolic-SAR-Wende',
    style: 'trend',
    text: 'Der Parabolic SAR springt unter den Kurs; raus, wenn er wieder darüber springt.',
    grid: [[0.02, 0.2], [0.01, 0.1]],
    label: ([a, m]) => `${String(a).replace('.', ',')}/${String(m).replace('.', ',')}`,
    signals(ind, [a, m]) {
      const ps = parabolicSar(ind.cols, a!, m!);
      return signalsOf(ind.n, (i) => i > 2 && ps.up[i] === 1 && ps.up[i - 1] === 0, (i) => ps.up[i] === 0 && ps.up[i - 1] === 1);
    },
  },
  {
    id: 'cci',
    name: 'CCI über −100',
    style: 'reversion',
    text: 'Der Commodity Channel Index kreuzt −100 von unten; raus über +100.',
    grid: [[20], [40]],
    label: ([n]) => `CCI(${n})`,
    signals(ind, [n]) {
      const x = cci(ind.cols, n!);
      return signalsOf(ind.n, (i) => crossAbove(x, -100, i), (i) => x[i]! >= 100);
    },
  },
  {
    id: 'williams',
    name: 'Williams %R aus dem Überverkauft',
    style: 'reversion',
    text: 'Williams %R steigt über −80 (aus dem Überverkauft); raus über −20.',
    grid: [[14], [28]],
    label: ([n]) => `%R(${n})`,
    signals(ind, [n]) {
      const w = williams(ind.cols, n!);
      return signalsOf(ind.n, (i) => crossAbove(w, -80, i), (i) => w[i]! >= -20);
    },
  },
  {
    id: 'aroon',
    name: 'Aroon-Kreuz',
    style: 'trend',
    text: 'Aroon-Up kreuzt Aroon-Down nach oben und steht über 70; raus beim Kreuz nach unten.',
    grid: [[25], [50]],
    label: ([n]) => `Aroon(${n})`,
    signals(ind, [n]) {
      const a = aroon(ind.cols, n!);
      return signalsOf(ind.n, (i) => crossUp(a.up, a.down, i) && a.up[i]! >= 70, (i) => crossUp(a.down, a.up, i));
    },
  },
];

let variantList: Variant[] | undefined;

/** All variants of the library (families × parameter sets × exits of their style). */
export function allVariants(): readonly Variant[] {
  if (variantList) return variantList;
  const list: Variant[] = [];
  for (const family of FAMILIES)
    for (const params of family.grid)
      for (const [exitCode, exits] of Object.entries(EXITS[family.style]))
        list.push({ id: `${family.id}:${params.join('-')}:${exitCode}`, family, params, exitCode, exits });
  variantList = list;
  return list;
}

/** Not one of the library: the entry by the market cycle (cycle.ts), so its trades have a name in the book. */
export const CYCLE_VARIANT: Variant = {
  id: 'cycle',
  family: { id: 'cycle', name: 'Marktzyklus', style: 'trend', text: 'Dabei, solange der Trend des Coins und der von Bitcoin nach oben zeigen.', grid: [], label: () => '', signals: () => ({ entry: new Uint8Array(0), exit: new Uint8Array(0) }) as unknown as Signals },
  params: [],
  exitCode: '',
  exits: { stopAtr: 0, targetAtr: 0, trailAtr: 0, maxBars: 0, structure: true },
};

export function variantById(id: string): Variant | undefined {
  if (id === CYCLE_VARIANT.id) return CYCLE_VARIANT;
  return allVariants().find((v) => v.id === id);
}

function exitText(exits: ExitRules): string {
  const parts: string[] = [];
  const x = (n: number) => String(n).replace('.', ',');
  parts.push(exits.structure ? 'Stopp unter dem Schwung' : `Stopp ${x(exits.stopAtr)} ATR`);
  if (exits.structure && exits.targetAtr === 0) parts.push('Ziel Hoch des Schwungs');
  if (exits.targetAtr > 0) parts.push(`Ziel ${x(exits.targetAtr)} ATR`);
  if (exits.trailAtr > 0) parts.push(`nachgezogen ${x(exits.trailAtr)} ATR`);
  if (exits.maxBars > 0) parts.push(`höchstens ${exits.maxBars} Kerzen`);
  return parts.join(', ');
}

/** "EMA-Kreuz 9/21 · Stopp 2 ATR". */
export function variantName(variant: Variant): string {
  if (variant.id === CYCLE_VARIANT.id) return variant.family.name;
  return `${variant.family.name} ${variant.family.label(variant.params)} · ${exitText(variant.exits)}`;
}

/** The exits of a variant in words. */
export function variantExitText(variant: Variant): string {
  return exitText(variant.exits);
}

/** Signals of every parameter set of a family, computed once (variants share them). */
export function signalsFor(ind: Indicators, variant: Variant, memo: Map<string, Signals>): Signals {
  const key = `${variant.family.id}:${variant.params.join('-')}`;
  let s = memo.get(key);
  if (!s) {
    s = variant.family.signals(ind, variant.params);
    memo.set(key, s);
  }
  return s;
}
