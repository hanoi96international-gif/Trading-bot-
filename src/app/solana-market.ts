// What a range of a Solana position earns and costs, for the bot's "Range automatisch" and the table on the card: the
// fees of a pool's last day (Orca's and Raydium's APIs; Meteora has none any more: GeckoTerminal's volume times the
// pair's fee), its rewards from the chain, the liquidity at the price, and how much the pair moves (hourly candles of the
// pool itself from GeckoTerminal). The reckoning is the one of the EVM positions (src/range-economics.ts).
import { type BinDepth, type EarningPool, type PoolDepth, binDepthGauge, poolDepthGauge } from '../gauge-pools.ts';
import { emptyAtPrice, rangeApr } from '../pools.ts';
import { AUTO_RANGE_WIDTHS, type NetRange, bestNetRange, netRange, pairVolatility, swapCostOf } from '../range-economics.ts';
import { binsForPercent, percentOfBins } from '../solana/meteora-dlmm.ts';
import { type Candle, geckoOhlcvUrl, parseGeckoOhlcv } from '../trading/candles.ts';
import type { Requester } from './relay.ts';

const GECKO_SOLANA = 'solana';
/** Hourly candles of a week. */
const HOURS = 7 * 24;
const HOUR_MS = 3_600_000;
const KEEP_MS = HOUR_MS;
/** After a failed read (GeckoTerminal allows only some 30 calls a minute) it asks again after this. */
const RETRY_MS = 5 * 60_000;
/** Gas of a rebalance on Solana in dollars (four to six transactions with their priority fees). */
export const SOLANA_REBALANCE_USD = 0.1;

/** Hourly candles of Solana pools from GeckoTerminal, each kept an hour. */
export class SolanaCandles {
  private readonly kept = new Map<string, { at: number; candles: Promise<Candle[] | undefined>; failed?: boolean }>();

  constructor(
    private readonly requester: Requester | undefined,
    private readonly now: () => number = Date.now,
  ) {}

  /** Candles of one token of a pool in dollars (their volume in dollars too); undefined if they cannot be read. */
  of(pool: string, mint: string): Promise<Candle[] | undefined> {
    if (!this.requester) return Promise.resolve(undefined);
    const key = `${pool}:${mint}`;
    const kept = this.kept.get(key);
    if (kept && this.now() - kept.at < (kept.failed ? RETRY_MS : KEEP_MS)) return kept.candles;
    const entry: { at: number; candles: Promise<Candle[] | undefined>; failed?: boolean } = { at: this.now(), candles: this.read(pool, mint) };
    this.kept.set(key, entry);
    void entry.candles.then((candles) => {
      if (!candles) entry.failed = true;
    });
    return entry.candles;
  }

  private async read(pool: string, mint: string): Promise<Candle[] | undefined> {
    try {
      const response = await this.requester!({ method: 'GET', url: geckoOhlcvUrl(GECKO_SOLANA, pool, '1h', mint, HOURS) }, 20_000);
      if (response.status !== 200) return undefined;
      return parseGeckoOhlcv(JSON.parse(response.body), '1h', this.now());
    } catch {
      return undefined;
    }
  }

  /** Annual volatility of A in B from the pool's candles of the week (B a dollar stablecoin: of A alone). */
  async volatility(pool: string, mintA: string, mintB: string, dollarA: boolean, dollarB: boolean): Promise<number | undefined> {
    const [a, b] = await Promise.all([dollarA ? undefined : this.of(pool, mintA), dollarB ? undefined : this.of(pool, mintB)]);
    if ((!dollarA && !enough(a)) || (!dollarB && !enough(b))) return undefined;
    if (!a || !b) return a || b ? pairVolatility((a ?? b)!.map((candle) => candle.c), undefined, 1) : undefined;
    // both series on the same hours
    const other = new Map(b.map((candle) => [candle.t, candle.c]));
    const both = a.filter((candle) => other.has(candle.t));
    if (!enough(both)) return undefined;
    return pairVolatility(both.map((candle) => candle.c), both.map((candle) => other.get(candle.t)!), 1);
  }

  /** Dollars swapped in the pool in the last 24 full hours. */
  async volume(pool: string, mint: string): Promise<number | undefined> {
    const candles = await this.of(pool, mint);
    if (!candles?.length) return undefined;
    const from = this.now() - 25 * HOUR_MS;
    return candles.reduce((sum, candle) => (candle.t >= from ? sum + candle.v : sum), 0);
  }
}

function enough(candles: readonly unknown[] | undefined): boolean {
  return (candles?.length ?? 0) >= 24;
}

export interface SolanaRange {
  /** ± in percent (Meteora: what the bins it opens really cover). */
  percent: number;
  /** APR while the price is inside: fees and rewards. */
  apr: number;
  /** After what the rebalances cost (undefined: the pair's volatility is not known). */
  net?: NetRange;
}

export interface SolanaRangeTable {
  rows: SolanaRange[];
  /** The width with the best net APR (undefined without the volatility). */
  best?: NetRange;
  /** The row of the position's range as it is now (only for a position in range). */
  own?: SolanaRange;
  /** The range `own` was reckoned for (its ticks or bins). */
  range?: string;
  sigma?: number;
  feesUsdDay?: number;
  rewardsUsdYear?: number;
  valueUsd: number;
  at: number;
}

export interface SolanaRangeInput {
  depth: PoolDepth | BinDepth;
  /** Fee of a swap in millionths; what the position's own swaps cost lately (share), if there was one. */
  feePips: number;
  /** What the tokens' transfer fees add to it (as if the swap cost it). */
  transferPips?: number;
  swapShare?: number;
  feesUsdDay?: number;
  rewardsUsdYear?: number;
  sigma?: number;
  /** Value of the position (its own part of the fees shrinks the APR; the gas counts against it). */
  valueUsd: number;
  widths?: readonly number[];
  now: number;
}

/** The APR and net APR of a position by width; undefined if neither fees nor rewards of the pool are known. */
export function solanaRangeTable(input: SolanaRangeInput): SolanaRangeTable | undefined {
  const { depth, feesUsdDay, rewardsUsdYear, sigma } = input;
  if (feesUsdDay === undefined && !rewardsUsdYear) return undefined;
  const value = input.valueUsd > 0 ? input.valueUsd : 1000;
  let widths = [...new Set(input.widths ?? AUTO_RANGE_WIDTHS)].sort((a, b) => a - b);
  if ('binStep' in depth) {
    // what the bot really opens for a width: whole bins, at most 34 each side
    const sides = [...new Set(widths.map((width) => binsForPercent(width, depth.binStep).side))];
    widths = sides.map((side) => percentOfBins(side, depth.binStep));
  }
  // the rewards of a year as an APR on 100 $, the way the finder's pools name them
  const pool: EarningPool = { apy: 0, tvlUsd: 100, feesUsd1d: feesUsdDay ?? 0, ...(rewardsUsdYear ? { apyReward: rewardsUsdYear } : {}) };
  const plain = { symbol: 'Rewards', farm: false };
  const gauge = 'binStep' in depth ? binDepthGauge(depth, pool, plain, widths) : poolDepthGauge(depth, pool, plain, widths);
  // (nobody at the price: the fees say nothing about any width)
  if (!gauge || (emptyAtPrice(gauge) && !rewardsUsdYear)) return undefined;
  const costs = { swapCost: swapCostOf(input.feePips, input.swapShare) + (input.transferPips ?? 0) / 1_000_000, gasShare: SOLANA_REBALANCE_USD / value };
  const rows = widths.map((percent): SolanaRange => {
    const apr = (rangeApr(gauge, percent, value, false) ?? 0) + (rangeApr(gauge, percent, value, true) ?? 0);
    return { percent, apr, ...(sigma !== undefined ? { net: netRange(percent, apr, sigma, costs) } : {}) };
  });
  return { rows, best: bestNetRange(rows.flatMap((row) => (row.net ? [row.net] : []))), sigma, feesUsdDay, rewardsUsdYear, valueUsd: value, at: input.now };
}
