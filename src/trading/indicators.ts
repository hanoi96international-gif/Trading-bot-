// Technical indicators of the trading bot (src/trading/). Every function takes whole series (oldest first) and returns
// a series of the same length; values a window cannot give yet are NaN. The formulas are the usual ones (Wilder's
// smoothing for RSI, ATR and ADX), so the entries of the library read the same numbers a chart would show.

export type Series = Float64Array;

function filled(length: number): Series {
  return new Float64Array(length).fill(Number.NaN);
}

/** Simple moving average of `n` values. */
export function sma(values: ArrayLike<number>, n: number): Series {
  const out = filled(values.length);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= n) sum -= values[i - n]!;
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

/** Exponential moving average (seeded with the simple average of the first `n` values). */
export function ema(values: ArrayLike<number>, n: number): Series {
  const out = filled(values.length);
  const k = 2 / (n + 1);
  let prev = Number.NaN;
  let seed = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!Number.isFinite(v)) continue;
    if (Number.isNaN(prev)) {
      seed += v;
      count++;
      if (count === n) {
        prev = seed / n;
        out[i] = prev;
      }
      continue;
    }
    prev = v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder's smoothing (RMA) of `n` values, seeded with their simple average. */
function rma(values: ArrayLike<number>, n: number, start = 0): Series {
  const out = filled(values.length);
  let prev = Number.NaN;
  let seed = 0;
  let count = 0;
  for (let i = start; i < values.length; i++) {
    const v = values[i]!;
    if (Number.isNaN(prev)) {
      seed += v;
      count++;
      if (count === n) {
        prev = seed / n;
        out[i] = prev;
      }
      continue;
    }
    prev = (prev * (n - 1) + v) / n;
    out[i] = prev;
  }
  return out;
}

/** Relative strength index (Wilder), 0 … 100. */
export function rsi(close: ArrayLike<number>, n: number): Series {
  const length = close.length;
  const gains = new Float64Array(length);
  const losses = new Float64Array(length);
  for (let i = 1; i < length; i++) {
    const change = close[i]! - close[i - 1]!;
    gains[i] = change > 0 ? change : 0;
    losses[i] = change < 0 ? -change : 0;
  }
  const up = rma(gains, n, 1);
  const down = rma(losses, n, 1);
  const out = filled(length);
  for (let i = 0; i < length; i++) {
    if (Number.isNaN(up[i]!) || Number.isNaN(down[i]!)) continue;
    out[i] = down[i] === 0 ? (up[i] === 0 ? 50 : 100) : 100 - 100 / (1 + up[i]! / down[i]!);
  }
  return out;
}

/** True range of each bar (the first bar: high − low). */
export function trueRange(high: ArrayLike<number>, low: ArrayLike<number>, close: ArrayLike<number>): Series {
  const out = new Float64Array(high.length);
  for (let i = 0; i < high.length; i++) {
    const range = high[i]! - low[i]!;
    out[i] = i === 0 ? range : Math.max(range, Math.abs(high[i]! - close[i - 1]!), Math.abs(low[i]! - close[i - 1]!));
  }
  return out;
}

/** Average true range (Wilder). */
export function atr(high: ArrayLike<number>, low: ArrayLike<number>, close: ArrayLike<number>, n: number): Series {
  return rma(trueRange(high, low, close), n);
}

/** Rolling standard deviation (population) of `n` values. */
export function stdev(values: ArrayLike<number>, n: number): Series {
  const out = filled(values.length);
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    sum += v;
    sumSq += v * v;
    if (i >= n) {
      const old = values[i - n]!;
      sum -= old;
      sumSq -= old * old;
    }
    if (i >= n - 1) out[i] = Math.sqrt(Math.max(0, sumSq / n - (sum / n) ** 2));
  }
  return out;
}

export interface Bands {
  mid: Series;
  upper: Series;
  lower: Series;
  /** (upper − lower) / mid. */
  width: Series;
}

/** Bollinger bands: simple average of `n` closes ± `k` standard deviations. */
export function bollinger(close: ArrayLike<number>, n: number, k: number): Bands {
  const mid = sma(close, n);
  const sd = stdev(close, n);
  const upper = filled(close.length);
  const lower = filled(close.length);
  const width = filled(close.length);
  for (let i = 0; i < close.length; i++) {
    if (Number.isNaN(mid[i]!)) continue;
    upper[i] = mid[i]! + k * sd[i]!;
    lower[i] = mid[i]! - k * sd[i]!;
    width[i] = mid[i]! > 0 ? (upper[i]! - lower[i]!) / mid[i]! : Number.NaN;
  }
  return { mid, upper, lower, width };
}

/** Keltner channel: EMA of `n` closes ± `mult` × ATR of `n` bars. */
export function keltner(high: ArrayLike<number>, low: ArrayLike<number>, close: ArrayLike<number>, n: number, mult: number): Bands {
  const mid = ema(close, n);
  const range = atr(high, low, close, n);
  const upper = filled(close.length);
  const lower = filled(close.length);
  const width = filled(close.length);
  for (let i = 0; i < close.length; i++) {
    if (Number.isNaN(mid[i]!) || Number.isNaN(range[i]!)) continue;
    upper[i] = mid[i]! + mult * range[i]!;
    lower[i] = mid[i]! - mult * range[i]!;
    width[i] = mid[i]! > 0 ? (upper[i]! - lower[i]!) / mid[i]! : Number.NaN;
  }
  return { mid, upper, lower, width };
}

export interface Macd {
  macd: Series;
  signal: Series;
  hist: Series;
}

export function macd(close: ArrayLike<number>, fast: number, slow: number, signalN: number): Macd {
  const f = ema(close, fast);
  const s = ema(close, slow);
  const line = filled(close.length);
  for (let i = 0; i < close.length; i++) if (!Number.isNaN(f[i]!) && !Number.isNaN(s[i]!)) line[i] = f[i]! - s[i]!;
  const signal = ema(line, signalN);
  const hist = filled(close.length);
  for (let i = 0; i < close.length; i++) if (!Number.isNaN(line[i]!) && !Number.isNaN(signal[i]!)) hist[i] = line[i]! - signal[i]!;
  return { macd: line, signal, hist };
}

/** Highest high and lowest low of the `n` bars before each bar (the bar itself not counted: a breakout crosses it). */
export function donchian(high: ArrayLike<number>, low: ArrayLike<number>, n: number): { upper: Series; lower: Series } {
  const upper = filled(high.length);
  const lower = filled(high.length);
  for (let i = n; i < high.length; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - n; j < i; j++) {
      if (high[j]! > hi) hi = high[j]!;
      if (low[j]! < lo) lo = low[j]!;
    }
    upper[i] = hi;
    lower[i] = lo;
  }
  return { upper, lower };
}

/** Stochastic oscillator: %K over `k` bars, smoothed by 3, and %D its average of `d`. */
export function stochastic(high: ArrayLike<number>, low: ArrayLike<number>, close: ArrayLike<number>, k: number, d: number): { k: Series; d: Series } {
  const raw = filled(close.length);
  for (let i = k - 1; i < close.length; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - k + 1; j <= i; j++) {
      if (high[j]! > hi) hi = high[j]!;
      if (low[j]! < lo) lo = low[j]!;
    }
    raw[i] = hi > lo ? ((close[i]! - lo) / (hi - lo)) * 100 : 50;
  }
  const slowK = smaSkipping(raw, 3);
  return { k: slowK, d: smaSkipping(slowK, d) };
}

/** Simple average that starts once the input has values (inputs that begin with NaN). */
function smaSkipping(values: Series, n: number): Series {
  const out = filled(values.length);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (Number.isNaN(v)) continue;
    sum += v;
    count++;
    if (count > n) sum -= values[i - n]!;
    if (count >= n) out[i] = sum / n;
  }
  return out;
}

export interface Adx {
  adx: Series;
  plusDi: Series;
  minusDi: Series;
}

/** Average directional index with +DI and −DI (Wilder). */
export function adx(high: ArrayLike<number>, low: ArrayLike<number>, close: ArrayLike<number>, n: number): Adx {
  const length = high.length;
  const plusDm = new Float64Array(length);
  const minusDm = new Float64Array(length);
  for (let i = 1; i < length; i++) {
    const up = high[i]! - high[i - 1]!;
    const down = low[i - 1]! - low[i]!;
    plusDm[i] = up > down && up > 0 ? up : 0;
    minusDm[i] = down > up && down > 0 ? down : 0;
  }
  const tr = trueRange(high, low, close);
  const smoothTr = rma(tr, n, 1);
  const smoothPlus = rma(plusDm, n, 1);
  const smoothMinus = rma(minusDm, n, 1);
  const plusDi = filled(length);
  const minusDi = filled(length);
  const dx = filled(length);
  for (let i = 0; i < length; i++) {
    if (Number.isNaN(smoothTr[i]!) || !(smoothTr[i]! > 0)) continue;
    plusDi[i] = (100 * smoothPlus[i]!) / smoothTr[i]!;
    minusDi[i] = (100 * smoothMinus[i]!) / smoothTr[i]!;
    const sum = plusDi[i]! + minusDi[i]!;
    dx[i] = sum > 0 ? (100 * Math.abs(plusDi[i]! - minusDi[i]!)) / sum : 0;
  }
  const first = dx.findIndex((v) => !Number.isNaN(v));
  const out = first < 0 ? filled(length) : rma(dx, n, first);
  return { adx: out, plusDi, minusDi };
}

/** Supertrend: the line under the price in an uptrend (up = true), over it in a downtrend. */
export function supertrend(high: ArrayLike<number>, low: ArrayLike<number>, close: ArrayLike<number>, n: number, mult: number): { line: Series; up: Uint8Array } {
  const range = atr(high, low, close, n);
  const line = filled(close.length);
  const up = new Uint8Array(close.length);
  let upperBand = Number.NaN;
  let lowerBand = Number.NaN;
  let trendUp = true;
  for (let i = 0; i < close.length; i++) {
    if (Number.isNaN(range[i]!)) continue;
    const mid = (high[i]! + low[i]!) / 2;
    const basicUpper = mid + mult * range[i]!;
    const basicLower = mid - mult * range[i]!;
    const prevClose = i > 0 ? close[i - 1]! : close[i]!;
    upperBand = Number.isNaN(upperBand) || basicUpper < upperBand || prevClose > upperBand ? basicUpper : upperBand;
    lowerBand = Number.isNaN(lowerBand) || basicLower > lowerBand || prevClose < lowerBand ? basicLower : lowerBand;
    if (trendUp && close[i]! < lowerBand) trendUp = false;
    else if (!trendUp && close[i]! > upperBand) trendUp = true;
    line[i] = trendUp ? lowerBand : upperBand;
    up[i] = trendUp ? 1 : 0;
  }
  return { line, up };
}

/** Rate of change over `n` bars, as a fraction (0,05 = +5 %). */
export function roc(close: ArrayLike<number>, n: number): Series {
  const out = filled(close.length);
  for (let i = n; i < close.length; i++) if (close[i - n]! > 0) out[i] = close[i]! / close[i - n]! - 1;
  return out;
}

/** How many standard deviations the close is away from its average of `n` closes. */
export function zscore(close: ArrayLike<number>, n: number): Series {
  const mean = sma(close, n);
  const sd = stdev(close, n);
  const out = filled(close.length);
  for (let i = 0; i < close.length; i++) if (sd[i]! > 0) out[i] = (close[i]! - mean[i]!) / sd[i]!;
  return out;
}

/** Highest value of the `n` bars up to and including each bar. */
export function highest(values: ArrayLike<number>, n: number): Series {
  const out = filled(values.length);
  for (let i = n - 1; i < values.length; i++) {
    let hi = -Infinity;
    for (let j = i - n + 1; j <= i; j++) if (values[j]! > hi) hi = values[j]!;
    out[i] = hi;
  }
  return out;
}

/** Lowest value of the `n` bars up to and including each bar. */
export function lowest(values: ArrayLike<number>, n: number): Series {
  const out = filled(values.length);
  for (let i = n - 1; i < values.length; i++) {
    let lo = Infinity;
    for (let j = i - n + 1; j <= i; j++) if (values[j]! < lo) lo = values[j]!;
    out[i] = lo;
  }
  return out;
}

/**
 * The last swing before each bar: the highest high and the lowest low of the `n` bars before it, and whether the high
 * came after the low (an upswing, whose retracement a Fibonacci entry buys).
 */
export function swings(high: ArrayLike<number>, low: ArrayLike<number>, n: number): { hi: Series; lo: Series; upswing: Uint8Array } {
  const hi = filled(high.length);
  const lo = filled(high.length);
  const upswing = new Uint8Array(high.length);
  for (let i = n; i < high.length; i++) {
    let hiValue = -Infinity;
    let loValue = Infinity;
    let hiAt = -1;
    let loAt = -1;
    for (let j = i - n; j < i; j++) {
      if (high[j]! >= hiValue) {
        hiValue = high[j]!;
        hiAt = j;
      }
      if (low[j]! <= loValue) {
        loValue = low[j]!;
        loAt = j;
      }
    }
    hi[i] = hiValue;
    lo[i] = loValue;
    upswing[i] = hiAt > loAt ? 1 : 0;
  }
  return { hi, lo, upswing };
}
