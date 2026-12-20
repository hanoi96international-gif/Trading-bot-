// What a range of a concentrated-liquidity position earns after what its rebalances cost. A position earns its APR
// while the price is in range; meanwhile arbitrage trades against it (loss versus rebalancing, LVR: Milionis,
// Moallemi, Roughgarden, Zhang 2022): ℓ = σ²/2 · P² · |x'(P)| a year. For a position of value V with bounds
// P·(1 − w) and P·(1 + w) around the price P that is V · σ² / (4 · (2 − √(1 − w) − 1/√(1 + w))): the narrower the
// range, the more of it. Each time the price leaves the range, the bot rebalances: the loss is locked in, half the
// value is swapped (pool fee and price impact) and gas is paid. A Brownian price leaves ±a (a = ln(1 + w)) after a²/σ²
// on average. Checked against hourly candles of Hyperliquid (May to December 2026): ETH ±1.5 % 565 % a year in the
// simulation, 16.7 · σ² = 600 % by the formula with ETH's σ of the period.

/** Seconds a rebalance keeps the position out of the market (waiting time, transactions): no APR meanwhile. */
export const REBALANCE_OUT_SECONDS = 90;
const YEAR_SECONDS = 365 * 86_400;

/** LVR of a ±w range per unit of σ² (σ: annual volatility of the price of one token in the other), share of the value. */
export function lvrPerVariance(w: number): number {
  return 1 / (4 * (2 - Math.sqrt(1 - w) - 1 / Math.sqrt(1 + w)));
}

/** How often a year the price leaves a ±w range around it (and the bot rebalances), for annual volatility σ. */
export function rebalancesPerYear(w: number, sigma: number): number {
  const a = Math.log(1 + w);
  return (sigma * sigma) / (a * a);
}

export interface RangeCosts {
  /** Share of the swapped value lost to the pool fee and price impact (0.0007 = 0.07 %). */
  swapCost: number;
  /** Gas of one rebalance as a share of the position's value. */
  gasShare: number;
}

export interface NetRange {
  /** ± in percent. */
  percent: number;
  /** APR while in range, percent. */
  apr: number;
  /** APR after LVR, swaps and gas, percent a year of the value (negative: loses against holding). */
  net: number;
  lvr: number;
  costs: number;
  rebalances: number;
  /** Share of the time in range (the rest: waiting and rebalancing). */
  inRange: number;
}

/** Net APR of a ±percent range with `apr` (percent) while in range, for annual volatility σ (0.6 = 60 %). */
export function netRange(percent: number, apr: number, sigma: number, costs: RangeCosts): NetRange {
  const w = percent / 100;
  const rebalances = rebalancesPerYear(w, sigma);
  const inRange = Math.max(0, 1 - (rebalances * REBALANCE_OUT_SECONDS) / YEAR_SECONDS);
  const lvr = sigma * sigma * lvrPerVariance(w) * 100;
  const cost = rebalances * (0.5 * costs.swapCost + costs.gasShare) * 100;
  return { percent, apr, net: apr * inRange - lvr - cost, lvr, costs: cost, rebalances, inRange };
}

/**
 * Annual volatility of a price from closes `hours` apart (log returns), e.g. hourly closes of the last days. Below
 * a few returns: undefined.
 */
export function annualVolatility(closes: readonly number[], hours: number): number | undefined {
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1]! > 0 && closes[i]! > 0) returns.push(Math.log(closes[i]! / closes[i - 1]!));
  }
  if (returns.length < 12) return undefined;
  const mean = returns.reduce((sum, r) => sum + r, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance * ((365 * 24) / hours));
}

/** Volatility of the price of one token in the other from both tokens' closes in dollars (same times). */
export function pairVolatility(closesA: readonly number[], closesB: readonly number[] | undefined, hours: number): number | undefined {
  if (!closesB) return annualVolatility(closesA, hours);
  const n = Math.min(closesA.length, closesB.length);
  const ratio: number[] = [];
  for (let i = 0; i < n; i++) ratio.push(closesA[closesA.length - n + i]! / closesB[closesB.length - n + i]!);
  return annualVolatility(ratio, hours);
}

/** The range with the best net APR (undefined if none is given). */
export function bestNetRange(ranges: readonly NetRange[]): NetRange | undefined {
  let best: NetRange | undefined;
  for (const range of ranges) if (!best || range.net > best.net) best = range;
  return best;
}
