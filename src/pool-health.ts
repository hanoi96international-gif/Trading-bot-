// What a pool looks like right now, before money goes in: how much of what its source counted is still there, and
// whether its price is the market's. A pool that was emptied trades little, so nobody moves its price back: whoever
// deposits there hands the difference to the first arbitrage trade.
import { type PoolDepth, heldDollars } from './gauge-pools.ts';
import { sqrtPriceX96ToNumber } from './math.ts';
import { isEmptied } from './pools.ts';

/** A pool's price may be off the market by its fee (no arbitrage pays below that) and this much more. */
export const OFF_MARKET = 0.02;

/** How far a pool's price (whole B per whole A) is from what the two dollar prices say: 0.05 = A is 5 % dearer there. */
export function marketGap(poolPrice: number, usdA: number | undefined, usdB: number | undefined): number | undefined {
  if (!(poolPrice > 0) || !Number.isFinite(poolPrice) || !usdA || !usdB || !(usdA > 0) || !(usdB > 0)) return undefined;
  return (poolPrice * usdB) / usdA - 1;
}

/** The gap is more than the pool's fee (in millionths) explains. */
export function isOffMarket(gap: number | undefined, feePips = 0): boolean {
  if (gap === undefined) return false;
  // a dynamic fee's flag (Uniswap V4: 0x800000) is no fee
  const fee = feePips > 0 && feePips < 1_000_000 ? feePips / 1_000_000 : 0;
  // the same distance both ways: half the price is as far off as double
  return Math.abs(Math.log(1 + gap)) > Math.log(1 + OFF_MARKET + fee);
}

export function offMarketText(gap: number): string {
  const percent = Math.abs(gap) * 100;
  const text = percent >= 1_000 ? 'mehr als 1.000' : percent.toLocaleString('de-DE', { maximumFractionDigits: percent < 10 ? 1 : 0 });
  return `Der Preis im Pool liegt etwa ${text} % ${gap > 0 ? 'über' : 'unter'} dem Marktpreis`;
}

export interface PoolLook {
  /** What the pool holds now, in dollars (undefined at Uniswap V4 or without prices). */
  heldUsd?: number;
  /** See marketGap. */
  gap?: number;
}

/** The look at a pool read on an EVM chain (Trader.poolDepth). */
export function poolLook(depth: PoolDepth): PoolLook {
  const root = sqrtPriceX96ToNumber(depth.sqrtPriceX96);
  const price = root * root * 10 ** (depth.decimals0 - depth.decimals1);
  const heldUsd =
    depth.held0 !== undefined && depth.held1 !== undefined
      ? heldDollars({ amount: depth.held0, decimals: depth.decimals0, usd: depth.usd0 }, { amount: depth.held1, decimals: depth.decimals1, usd: depth.usd1 }, price)
      : undefined;
  const gap = marketGap(price, depth.usd0, depth.usd1);
  return { ...(heldUsd !== undefined && Number.isFinite(heldUsd) ? { heldUsd } : {}), ...(gap !== undefined ? { gap } : {}) };
}

function dollars(value: number): string {
  return `${value.toLocaleString('de-DE', { maximumFractionDigits: value < 100 ? 2 : 0 })} $`;
}

/** "Im Pool liegen nur noch 60 $ statt 12.857 $", undefined while at least half is there. */
export function emptiedText(heldUsd: number | undefined, countedUsd: number | undefined): string | undefined {
  if (heldUsd === undefined || !countedUsd || !isEmptied({ heldUsd, countedUsd })) return undefined;
  return `Im Pool liegen nur noch ${dollars(heldUsd)} statt ${dollars(countedUsd)}`;
}

/** The same as a warning before money goes in. */
export function emptiedWarning(heldUsd: number | undefined, countedUsd: number | undefined): string | undefined {
  const text = emptiedText(heldUsd, countedUsd);
  return text && `${text}. Das Geld, das die hohe APR verdient hat, ist abgezogen: Sie gilt nicht mehr.`;
}

export function offMarketWarning(gap: number): string {
  return `${offMarketText(gap)}. Was du hier einzahlst, tauschen andere zu diesem Preis heraus, und du verlierst die Differenz. Besser einen anderen Pool nehmen.`;
}
