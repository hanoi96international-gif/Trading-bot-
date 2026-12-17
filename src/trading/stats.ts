// Statistics of the trading bot (src/trading/): summaries of trade returns, the probabilistic and the deflated Sharpe
// ratio (Bailey and López de Prado: how sure a result is better than chance, after trying many variants) and a Kelly
// fraction for the stake. Returns are net fractions per trade (0,02 = +2 % after costs).

/** Standard normal distribution function (Abramowitz/Stegun 7.1.26, error below 1,5e-7). */
export function normCdf(x: number): number {
  if (x === Infinity) return 1;
  if (x === -Infinity) return 0;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/** Inverse of the standard normal distribution function (Acklam, relative error below 1,2e-9). */
export function normInv(p: number): number {
  if (!(p > 0 && p < 1)) return p <= 0 ? -Infinity : Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const low = 0.02425;
  if (p < low) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  if (p > 1 - low) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) / (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
}

/**
 * Running sums of trade returns, optionally with forgetting: each new trade first multiplies the old sums by `decay`
 * (0,995 = a trade 140 trades ago counts half). Enough for mean, spread, skewness, kurtosis and the profit factor.
 */
export interface Acc {
  /** Weight of all trades (with forgetting less than their count). */
  n: number;
  s1: number;
  s2: number;
  s3: number;
  s4: number;
  /** Weight of the winning trades. */
  wins: number;
  /** Sum of gains and of losses (positive). */
  gain: number;
  loss: number;
}

export function emptyAcc(): Acc {
  return { n: 0, s1: 0, s2: 0, s3: 0, s4: 0, wins: 0, gain: 0, loss: 0 };
}

export function accAdd(acc: Acc, r: number, decay = 1): Acc {
  const k = decay;
  return {
    n: acc.n * k + 1,
    s1: acc.s1 * k + r,
    s2: acc.s2 * k + r * r,
    s3: acc.s3 * k + r * r * r,
    s4: acc.s4 * k + r * r * r * r,
    wins: acc.wins * k + (r > 0 ? 1 : 0),
    gain: acc.gain * k + (r > 0 ? r : 0),
    loss: acc.loss * k + (r < 0 ? -r : 0),
  };
}

/** Merges two sums, the second with weight w (history counts less than trades after the start). */
export function accMerge(a: Acc, b: Acc, w = 1): Acc {
  return {
    n: a.n + w * b.n,
    s1: a.s1 + w * b.s1,
    s2: a.s2 + w * b.s2,
    s3: a.s3 + w * b.s3,
    s4: a.s4 + w * b.s4,
    wins: a.wins + w * b.wins,
    gain: a.gain + w * b.gain,
    loss: a.loss + w * b.loss,
  };
}

export function accOf(returns: readonly number[]): Acc {
  let acc = emptyAcc();
  for (const r of returns) acc = accAdd(acc, r);
  return acc;
}

export interface Summary {
  n: number;
  mean: number;
  sd: number;
  skew: number;
  /** Kurtosis (a normal distribution has 3). */
  kurt: number;
  winRate: number;
  /** Gains / losses (Infinity without a loss, 0 without a gain). */
  profitFactor: number;
  /** Mean / spread per trade. */
  sharpe: number;
  avgWin: number;
  avgLoss: number;
}

export function summary(acc: Acc): Summary {
  const n = acc.n;
  if (!(n > 0)) return { n: 0, mean: 0, sd: 0, skew: 0, kurt: 3, winRate: 0, profitFactor: 0, sharpe: 0, avgWin: 0, avgLoss: 0 };
  const mean = acc.s1 / n;
  const e2 = acc.s2 / n;
  const e3 = acc.s3 / n;
  const e4 = acc.s4 / n;
  const m2 = Math.max(0, e2 - mean * mean);
  const m3 = e3 - 3 * mean * e2 + 2 * mean ** 3;
  const m4 = e4 - 4 * mean * e3 + 6 * mean * mean * e2 - 3 * mean ** 4;
  const sd = Math.sqrt(m2);
  const tiny = sd < 1e-12;
  const losses = n - acc.wins;
  return {
    n,
    mean,
    sd,
    skew: tiny ? 0 : m3 / sd ** 3,
    kurt: tiny ? 3 : Math.max(1, m4 / (m2 * m2)),
    winRate: acc.wins / n,
    profitFactor: acc.loss > 0 ? acc.gain / acc.loss : acc.gain > 0 ? Infinity : 0,
    sharpe: tiny ? (mean > 0 ? 10 : mean < 0 ? -10 : 0) : mean / sd,
    avgWin: acc.wins > 0 ? acc.gain / acc.wins : 0,
    avgLoss: losses > 0 ? -acc.loss / losses : 0,
  };
}

/**
 * Probabilistic Sharpe ratio: how likely the true Sharpe ratio (per trade) is above `benchmark`, given n trades with
 * this skewness and kurtosis. 0,95 = 95 % sure.
 */
export function psr(s: Pick<Summary, 'n' | 'sharpe' | 'skew' | 'kurt'>, benchmark = 0): number {
  if (!(s.n > 1)) return 0.5;
  const sr = s.sharpe;
  const denom = 1 - s.skew * sr + ((s.kurt - 1) / 4) * sr * sr;
  if (!(denom > 0)) return sr > benchmark ? 1 : 0;
  return normCdf(((sr - benchmark) * Math.sqrt(s.n - 1)) / Math.sqrt(denom));
}

const EULER_GAMMA = 0.5772156649015329;

/** The Sharpe ratio the best of `trials` variants reaches by luck alone, if their Sharpe ratios vary by `variance`. */
export function expectedMaxSharpe(trials: number, variance: number): number {
  if (!(trials > 1) || !(variance > 0)) return 0;
  return Math.sqrt(variance) * ((1 - EULER_GAMMA) * normInv(1 - 1 / trials) + EULER_GAMMA * normInv(1 - 1 / (trials * Math.E)));
}

/** Deflated Sharpe ratio: the PSR of the best variant against what the best of all tried variants gets by luck. */
export function deflatedSharpe(best: Pick<Summary, 'n' | 'sharpe' | 'skew' | 'kurt'>, trials: number, variance: number): number {
  return psr(best, expectedMaxSharpe(trials, variance));
}

/** Kelly fraction for trades with this mean and spread (maximises the expected log growth; small returns). */
export function kelly(mean: number, sd: number): number {
  const denom = sd * sd + mean * mean;
  return denom > 0 ? mean / denom : 0;
}
