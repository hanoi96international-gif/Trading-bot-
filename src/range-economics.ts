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

/** Widths (±%) the range optimizer chooses from at a rebalance. */
export const AUTO_RANGE_WIDTHS = [0.5, 1, 1.5, 2.5, 3.5, 5, 10, 20];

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

/** How a position earns: staked in a gauge or farm, a farm keeping the fees, rewards paid to every position in range. */
export interface EarningWay {
  staked: boolean;
  /** Algebra farms (Blackhole, Thena): a farmed position keeps its fees besides the rewards. */
  farms?: boolean;
  /** Pharaoh, Ramses: the gauge pays every position in range, staking or not. */
  positionRewards?: boolean;
}

/** APR (percent) a range earns while in range, from the reward APR and the fee APR of the table "Range & APR". */
export function earningApr(rewards: number | undefined, fees: number | undefined, way: EarningWay): number {
  const r = rewards ?? 0;
  const f = fees ?? 0;
  if (way.positionRewards) return r + f;
  if (way.staked) return way.farms ? r + f : r;
  return f;
}

/** A swap costs at least this much of the reckoning, whatever the last ones cost (0.0001 = 0.01 %). */
const LEAST_SWAP_COST = 0.0001;
/** A single swap counts at most as this much: a price that jumped between the look and the swap is no cost. */
const MOST_SWAP_COST = 0.03;

/**
 * Share of the value a swap costs: what the position's last rebalances paid (learnSwapShare) or, before the first one,
 * the pool's own fee plus some price impact. Since the swap takes the best way over all pools it costs far less in the
 * big pairs: 0 to 0.015 % for WETH, BTC and BNB against dollars, 0.04 to 0.2 % for AERO, CAKE or VIRTUAL (250 to
 * 7,500 $, 22.12.2026, notes/bot-ideen/tauschkosten.ts).
 */
export function swapCostOf(feePips: number, learned?: number): number {
  return learned === undefined ? feePips / 1_000_000 + 0.0002 : Math.max(LEAST_SWAP_COST, learned);
}

/** The running average of what the swaps of a position cost, with one more: `lost` of `traded` (same unit). */
export function learnSwapShare(before: number | undefined, lost: number, traded: number): number | undefined {
  if (!(traded > 0) || !Number.isFinite(lost)) return before;
  const share = Math.min(MOST_SWAP_COST, Math.max(0, lost / traded));
  return before === undefined ? share : before * 0.7 + share * 0.3;
}

/**
 * What a rebalance costs: half the value is swapped and about seven transactions are sent (some 0.35 $ on the L2s, 8 $
 * on Ethereum). `learned`: what the position's own swaps cost lately.
 */
export function rebalanceCosts(feePips: number, chainId: number | bigint | string, valueUsd: number, learned?: number): RangeCosts {
  const gasUsd = String(chainId) === '1' ? 8 : 0.35;
  return { swapCost: swapCostOf(feePips, learned), gasShare: gasUsd / (valueUsd > 1 ? valueUsd : 1000) };
}
