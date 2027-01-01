// What a pool looks like right now, before money goes in: how much of what its source counted is still there, and
// whether its price is the market's. A pool that was emptied trades little, so nobody moves its price back: whoever
// deposits there hands the difference to the first arbitrage trade.
import { inShown, shownSign } from './currency.ts';
import { type PoolDepth, depthDollars } from './gauge-pools.ts';
import { sqrtPriceX96ToNumber } from './math.ts';
import { EMPTIED_SHARE } from './pool-check.ts';
import type { FinderPool } from './pools.ts';

/** A pool's price may be off the market by its fee (no arbitrage pays below that) and this much more. */
export const OFF_MARKET = 0.02;

/** How far a pool's price (whole B per whole A) is from what the two dollar prices say: 0.05 = A is 5 % dearer there. */
export function marketGap(poolPrice: number, usdA: number | undefined, usdB: number | undefined): number | undefined {
  if (!(poolPrice > 0) || !Number.isFinite(poolPrice) || !usdA || !usdB || !(usdA > 0) || !(usdB > 0)) return undefined;
  return (poolPrice * usdB) / usdA - 1;
}

/** The gap is more than the pool's fee (in millionths) explains. */
export function isOffMarket(gap: number, feePips = 0): boolean {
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
  const heldUsd = depthDollars(depth);
  const gap = marketGap(price, ...(depth.elsewhere ?? [depth.usd0, depth.usd1]));
  return { ...(heldUsd !== undefined ? { heldUsd } : {}), ...(gap !== undefined ? { gap } : {}) };
}

/** What lies in a pool, in whole dollars or euros (cents only below 100). */
export function dollars(value: number): string {
  const shown = inShown(value);
  return `${shown.toLocaleString('de-DE', { maximumFractionDigits: shown < 100 ? 2 : 0 })} ${shownSign()}`;
}

/** "Im Pool liegen nur noch 60 $ statt 12.857 $", undefined while at least half is there. */
export function emptiedText(heldUsd: number | undefined, countedUsd: number | undefined): string | undefined {
  if (heldUsd === undefined || !countedUsd || heldUsd >= countedUsd * EMPTIED_SHARE) return undefined;
  return `Im Pool liegen nur noch ${dollars(heldUsd)} statt ${dollars(countedUsd)}`;
}

/**
 * What the source of a finder's pool counted, for the warning before money goes in: undefined where the check found the
 * pool alive with less (its source counts wrong, src/pool-check.ts).
 */
export function countedBefore(pool: FinderPool): number | undefined {
  if (!pool.check) return pool.tvlUsd;
  return pool.check.emptied ? pool.check.countedUsd : undefined;
}

/** The same as a warning before money goes in. */
export function emptiedWarning(heldUsd: number | undefined, countedUsd: number | undefined): string | undefined {
  const text = emptiedText(heldUsd, countedUsd);
  return text && `${text}. Das Geld, das die hohe APR verdient hat, ist abgezogen: Sie gilt nicht mehr.`;
}

export function offMarketWarning(gap: number): string {
  return `${offMarketText(gap)}. Was du hier einzahlst, tauschen andere zu diesem Preis heraus, und du verlierst die Differenz. Besser einen anderen Pool nehmen.`;
}

/** A pool at the end of the scale (atScaleEnd, src/math.ts): no range there has a price in it. */
export const SOLD_OUT = 'Dieser Pool ist leer gekauft: Einen der beiden Token hat jemand ganz herausgetauscht, einen Kurs hat er nicht mehr. Dort legt die App keine Position an.';

/** `names`: the tokens without a price of the market, or the pair; `alone`: only the pool itself names one worth anything. */
export function unpricedText(names: readonly string[], alone = false): string {
  const what = names.join(' und ');
  return alone
    ? `Außer diesem Pool nennt niemand einen brauchbaren Kurs von ${what}: Ob sein Preis stimmt, kann die App nicht prüfen`
    : `${names.length > 1 ? 'Die Marktkurse' : 'Den Marktkurs'} von ${what} kennt die App gerade nicht: Ob der Preis im Pool stimmt, kann sie nicht prüfen`;
}

export interface PoolDoubt {
  /** For a bot, which waits. */
  text: string;
  /** For a person. */
  warning: string;
  /**
   * The pool is the only market of a token worth its word, so nobody could speak against it: by DexScreener that is so for
   * one in three of the traded ones (31.12.2026: 1,255 of 3,904), and worth a word, but no alarm.
   */
  alone?: boolean;
}

/**
 * What speaks against the price of a pool before money goes in: it is off the market's, or a token has no price there (a
 * gap nobody can tell must not pass for none). The pool itself is no witness: `usd` is what the others say, `own` what the
 * app reckons the token at with the pool's own word.
 */
export function priceDoubt(
  gap: number | undefined,
  feePips: number | undefined,
  tokens: readonly (readonly [symbol: string, usd: number | undefined, own?: number | undefined])[],
): PoolDoubt | undefined {
  if (gap !== undefined) return isOffMarket(gap, feePips) ? { text: offMarketText(gap), warning: offMarketWarning(gap) } : undefined;
  const missing = tokens.filter(([, usd]) => !(usd !== undefined && usd > 0));
  const without = missing.length ? missing : tokens;
  const alone = without.every(([, , own]) => own !== undefined && own > 0);
  const text = unpricedText(without.map(([symbol]) => symbol), alone);
  return { text, warning: `${text}. Vergleich ihn vorher mit dem Kurs auf einer anderen Seite.`, ...(alone ? { alone } : {}) };
}
