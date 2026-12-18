// Chart analysis of one coin for the portfolio trader (src/trading/portfolio.ts): Fibonacci retracements of the swing
// of the last 200 days, support and resistance from them and from the 50/100/200-day averages, RSI, MACD, ADX and
// Bollinger bands, all from daily candles. The tools are the usual ones (src/trading/indicators.ts). Which of them
// decide is the rule's matter: measured on real daily candles (Hyperliquid, June 2021 to December 2026, 8, 9 and 16
// coins, 0,3 % costs per swap), none of them made the trend rule better in a way that held across coins, periods and
// both risks, so they inform (the card) and the review shows what each would have changed on the bot's own coins.
// Pure: no network.
import { adx, bollinger, macd, rsi, sma } from './indicators.ts';

/** Days of the swing the Fibonacci levels are drawn on. */
export const FIB_DAYS = 200;
/** The retracement ratios traders draw (0 and 1 are the swing's ends). */
export const FIB_RATIOS: readonly number[] = [0.236, 0.382, 0.5, 0.618, 0.786];

/** Daily candles of a coin, oldest first: open time, close, and high and low where the source gave them. */
export type DailyRow = readonly [t: number, close: number, high?: number, low?: number];

export interface FibLevel {
  /** 0.382 = the 38,2 % retracement. */
  ratio: number;
  price: number;
}

export interface FibSwing {
  high: number;
  low: number;
  /** Open time of the days of the high and the low. */
  highAt: number;
  lowAt: number;
  /** The high came after the low: the levels are pullbacks from the high; else recoveries from the low. */
  upswing: boolean;
  /** How far the close has come back from the swing's end: the pullback (upswing) or recovery (downswing), 0 … 1. */
  depth: number;
  levels: FibLevel[];
}

export interface ChartLevel {
  price: number;
  /** "Fibonacci 61,8 %", "200-Tage-Schnitt", "Hoch der 200 Tage". */
  name: string;
}

export interface CoinAnalysis {
  close: number;
  fib?: FibSwing;
  /** The nearest level under the close, and over it. */
  support?: ChartLevel;
  resistance?: ChartLevel;
  /** RSI(14), 0 … 100. */
  rsi?: number;
  /** MACD(12, 26, 9) and whether its histogram grew on the last day. */
  macd?: { line: number; signal: number; hist: number; rising: boolean };
  /** ADX(14) with its direction lines. */
  adx?: { adx: number; plusDi: number; minusDi: number };
  /** Bollinger(20, 2): where the close lies between the bands (0 = lower, 1 = upper). */
  bollinger?: { upper: number; lower: number; percentB: number };
  /** The moving averages of 50, 100 and 200 days. */
  averages: { days: number; price: number }[];
}

/** Highs and lows of the rows (the close where the source gave none). */
export function highsLows(rows: readonly DailyRow[]): { high: Float64Array; low: Float64Array; close: Float64Array } {
  const close = Float64Array.from(rows, (row) => row[1]);
  const high = Float64Array.from(rows, (row) => (row[2] !== undefined && row[2] >= row[1] ? row[2] : row[1]));
  const low = Float64Array.from(rows, (row) => (row[3] !== undefined && row[3] > 0 && row[3] <= row[1] ? row[3] : row[1]));
  return { high, low, close };
}

/** The swing of the `days` up to day `i` and its Fibonacci levels; undefined while fewer days or no range. */
export function fibSwing(t: ArrayLike<number>, high: ArrayLike<number>, low: ArrayLike<number>, close: number, i: number, days = FIB_DAYS): FibSwing | undefined {
  if (i + 1 < days) return undefined;
  let hi = -Infinity;
  let lo = Infinity;
  let hiAt = i;
  let loAt = i;
  for (let k = i - days + 1; k <= i; k++) {
    if (high[k]! > hi) {
      hi = high[k]!;
      hiAt = k;
    }
    if (low[k]! < lo) {
      lo = low[k]!;
      loAt = k;
    }
  }
  if (!(hi > lo)) return undefined;
  const range = hi - lo;
  const upswing = hiAt > loAt;
  const levels = FIB_RATIOS.map((ratio) => ({ ratio, price: upswing ? hi - ratio * range : lo + ratio * range }));
  const depth = Math.min(1, Math.max(0, upswing ? (hi - close) / range : (close - lo) / range));
  return { high: hi, low: lo, highAt: t[hiAt]!, lowAt: t[loAt]!, upswing, depth, levels };
}

const last = (series: Float64Array): number | undefined => {
  const value = series[series.length - 1]!;
  return Number.isFinite(value) ? value : undefined;
};

/** The analysis after the newest close; undefined without rows. */
export function analyseCoin(rows: readonly DailyRow[]): CoinAnalysis | undefined {
  if (!rows.length) return undefined;
  const { high, low, close } = highsLows(rows);
  const i = rows.length - 1;
  const price = close[i]!;
  const t = rows.map((row) => row[0]);
  const fib = fibSwing(t, high, low, price, i);
  const averages = [50, 100, 200].flatMap((days) => {
    const value = last(sma(close, days));
    return value === undefined ? [] : [{ days, price: value }];
  });
  const levels: ChartLevel[] = averages.map((avg) => ({ price: avg.price, name: `${avg.days}-Tage-Schnitt` }));
  if (fib) {
    for (const level of fib.levels) levels.push({ price: level.price, name: `Fibonacci ${ratioText(level.ratio)}` });
    levels.push({ price: fib.high, name: `Hoch der ${FIB_DAYS} Tage` }, { price: fib.low, name: `Tief der ${FIB_DAYS} Tage` });
  }
  const below = levels.filter((level) => level.price < price).sort((a, b) => b.price - a.price)[0];
  const above = levels.filter((level) => level.price > price).sort((a, b) => a.price - b.price)[0];
  const out: CoinAnalysis = { close: price, averages };
  if (fib) out.fib = fib;
  if (below) out.support = below;
  if (above) out.resistance = above;
  const strength = last(rsi(close, 14));
  if (strength !== undefined) out.rsi = strength;
  const m = macd(close, 12, 26, 9);
  const line = last(m.macd);
  const signal = last(m.signal);
  const hist = last(m.hist);
  if (line !== undefined && signal !== undefined && hist !== undefined) {
    const before = m.hist[i - 1]!;
    out.macd = { line, signal, hist, rising: Number.isFinite(before) ? hist > before : false };
  }
  const trend = adx(high, low, close, 14);
  const a = last(trend.adx);
  const plus = last(trend.plusDi);
  const minus = last(trend.minusDi);
  if (a !== undefined && plus !== undefined && minus !== undefined) out.adx = { adx: a, plusDi: plus, minusDi: minus };
  const bands = bollinger(close, 20, 2);
  const upper = last(bands.upper);
  const lower = last(bands.lower);
  if (upper !== undefined && lower !== undefined && upper > lower) out.bollinger = { upper, lower, percentB: (price - lower) / (upper - lower) };
  return out;
}

/** "38,2 %". */
export function ratioText(ratio: number): string {
  return `${(ratio * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`;
}

/** Between which Fibonacci levels the close lies: "zwischen 38,2 % und 50 %", "über 78,6 %", "unter 23,6 %". */
export function fibZone(depth: number): string {
  const ratios = FIB_RATIOS;
  if (depth < ratios[0]!) return `unter ${ratioText(ratios[0]!)}`;
  for (let k = 0; k < ratios.length - 1; k++) if (depth < ratios[k + 1]!) return `zwischen ${ratioText(ratios[k]!)} und ${ratioText(ratios[k + 1]!)}`;
  return `über ${ratioText(ratios[ratios.length - 1]!)}`;
}

/** The analysis in plain words, one line per tool (the card's "Analyse"). */
export function analysisLines(a: CoinAnalysis, money: (usd: number) => string, date: (at: number) => string): { tool: string; text: string }[] {
  const lines: { tool: string; text: string }[] = [];
  if (a.fib) {
    const f = a.fib;
    const move = f.upswing ? `Anstieg von ${money(f.low)} (${date(f.lowAt)}) auf ${money(f.high)} (${date(f.highAt)})` : `Fall von ${money(f.high)} (${date(f.highAt)}) auf ${money(f.low)} (${date(f.lowAt)})`;
    const where = f.upswing
      ? `der Kurs hat ${ratioText(f.depth)} davon wieder abgegeben (${fibZone(f.depth)})`
      : `der Kurs hat ${ratioText(f.depth)} davon wieder aufgeholt (${fibZone(f.depth)})`;
    lines.push({ tool: 'Fibonacci', text: `${move}: ${where}.` });
    // one level a line (the card keeps the line breaks)
    const levels = f.levels.map((level) => `${ratioText(level.ratio)}: ${money(level.price)}`).join('\n');
    lines.push({ tool: 'Fibonacci-Stufen', text: levels });
  }
  if (a.support || a.resistance) {
    const parts = [a.support ? `Unterstützung ${money(a.support.price)} (${a.support.name})` : 'keine Unterstützung darunter', a.resistance ? `Widerstand ${money(a.resistance.price)} (${a.resistance.name})` : 'kein Widerstand darüber (neues Hoch)'];
    lines.push({ tool: 'Kursmarken', text: parts.join('\n') });
  }
  if (a.rsi !== undefined) {
    // read as shown: a RSI of 69,6 shows as 70 and counts as overbought
    const value = Math.round(a.rsi);
    const reading = value >= 70 ? 'überkauft' : value <= 30 ? 'überverkauft' : value >= 50 ? 'Schwung eher aufwärts' : 'Schwung eher abwärts';
    lines.push({ tool: 'RSI (14)', text: `${value}: ${reading}` });
  }
  if (a.macd) {
    const reading = `${a.macd.line > a.macd.signal ? 'über' : 'unter'} der Signallinie, ${a.macd.line > 0 ? 'über' : 'unter'} null`;
    lines.push({ tool: 'MACD', text: `${reading}; Abstand ${a.macd.rising ? 'wächst' : 'schrumpft'}` });
  }
  if (a.adx) {
    const value = Math.round(a.adx.adx);
    const strength = value < 20 ? 'kein klarer Trend' : value < 40 ? 'Trend' : 'starker Trend';
    const direction = a.adx.plusDi > a.adx.minusDi ? 'aufwärts' : 'abwärts';
    lines.push({ tool: 'ADX (14)', text: `${value}: ${strength}${value >= 20 ? ` ${direction}` : ''}` });
  }
  if (a.bollinger) {
    const b = a.bollinger.percentB;
    const reading = b > 1 ? 'über dem oberen Band' : b < 0 ? 'unter dem unteren Band' : b >= 0.5 ? 'obere Hälfte der Bänder' : 'untere Hälfte der Bänder';
    lines.push({ tool: 'Bollinger (20, 2)', text: `${reading} (${money(a.bollinger.lower)} bis ${money(a.bollinger.upper)})` });
  }
  return lines;
}
