// The portfolio trader on Hyperliquid's perpetuals: the same trend rule (src/trading/portfolio.ts) with leverage, a
// short in a downtrend if wanted, and a stop at the exchange for each position. Only the decisions live here (no
// network): what to change, how far the stop lies.

import { REBALANCE_BAND, signedWeight, type CoinSignal, type PortfolioRisk } from './portfolio.ts';

/** Leverages to choose from (the capital times this is the most it holds in positions). */
export const PERPS_LEVERAGES: readonly number[] = [1, 1.5, 2, 3];
export const PERPS_MAX_LEVERAGE = 3;
/** Taker fee of Hyperliquid's lowest tier (0,045 %) and a little for the book: what the review counts per side. */
export const PERPS_COST_PER_SIDE = 0.001;
export const PERPS_TAKER_FEE = 0.00045;
/** Hyperliquid's base funding (its interest part, 0,01 % per 8 hours) for a day: what the review counts for longs. */
export const PERPS_BASE_FUNDING_DAY = 0.0003;
/** An order at once may fill this far from the middle of the book (IOC with a limit), no further. */
export const PERPS_ORDER_SLIPPAGE = 0.01;
/** Hyperliquid refuses orders under 10 $; the bot keeps a little over it. */
export const PERPS_MIN_ORDER_USD = 11;

/**
 * Distance of the stop at the exchange from the price: a guard against liquidation while the app sleeps, not a tool
 * of the rule (in the review closer stops cost more than they saved): 80 % of the way to where the leverage alone
 * would liquidate a position (3×: 26,7 %, 2×: 40 %), at most 50 %.
 */
export function perpsStopDistance(leverage: number): number {
  return Math.min(0.5, 0.8 / Math.max(1, leverage));
}

/** A stop lies too far from where it should since the price moved its way: placed again from a third of the distance. */
export function stopIsStale(markPx: number, size: number, stopPx: number | undefined, distance: number): boolean {
  if (stopPx === undefined) return true;
  const wanted = size > 0 ? markPx * (1 - distance) : markPx * (1 + distance);
  return Math.abs(wanted - stopPx) / markPx > distance / 3 && (size > 0 ? wanted > stopPx : wanted < stopPx);
}

/** Room kept between the stop and the liquidation price (share of that price): the stop must fire first. */
export const STOP_LIQUIDATION_MARGIN = 0.03;

/**
 * The stop of a position: its distance from the price, but never beyond the liquidation price. With cross margin the
 * account's other positions, or less USDC in it, move the liquidation closer than the leverage alone would.
 */
export function safeStopPx(markPx: number, size: number, distance: number, liquidationPx?: number): number {
  const px = size > 0 ? markPx * (1 - distance) : markPx * (1 + distance);
  if (!liquidationPx || !(liquidationPx > 0)) return px;
  return size > 0 ? Math.max(px, liquidationPx * (1 + STOP_LIQUIDATION_MARGIN)) : Math.min(px, liquidationPx * (1 - STOP_LIQUIDATION_MARGIN));
}

/** A stop that would no longer fire before the liquidation (the liquidation price moved up to it or past it). */
export function stopBeyondLiquidation(size: number, stopPx: number | undefined, liquidationPx: number | undefined): boolean {
  if (stopPx === undefined || !liquidationPx || !(liquidationPx > 0)) return false;
  return size > 0 ? stopPx < liquidationPx * (1 + STOP_LIQUIDATION_MARGIN / 2) : stopPx > liquidationPx * (1 - STOP_LIQUIDATION_MARGIN / 2);
}

/** A change of one coin's position on perpetuals. */
export interface PerpsMove {
  coin: string;
  /** Change of the position's value in dollars, signed (positive: buy). */
  usd: number;
  /** Lowers or closes the position only (never opens the other way). */
  reduceOnly: boolean;
  /** Closes the whole position (a sell signal, a flip to short, the kill switch). */
  close: boolean;
  /** "Trend 0/3: short", "Trend 3/3 → Ziel 100 % seines Anteils × 2". */
  why: string;
  /** Target of the position after the move (dollars, signed). */
  target: number;
}

/**
 * What to change now: each coin's target (signed weight × leverage × capital) against its position. As on spot, a coin
 * changes only once the gap is a quarter of an equal share (times the leverage) and never for less than `minUsd`; a
 * flip from long to short (or back) closes first and opens the other way as its own move. Lowering comes first (it
 * frees margin).
 */
export function perpsMoves(args: {
  signals: readonly CoinSignal[];
  coins: readonly string[];
  risk: PortfolioRisk;
  leverage: number;
  shorts: boolean;
  /** Value of each coin's position now (dollars, signed). */
  positions: ReadonlyMap<string, number>;
  equityUsd: number;
  minUsd: number;
  sellAll?: boolean;
}): PerpsMove[] {
  const { signals, coins, positions, equityUsd, minUsd } = args;
  const leverage = Math.min(PERPS_MAX_LEVERAGE, Math.max(1, args.leverage));
  const share = coins.length ? 1 / coins.length : 0;
  const band = Math.max(minUsd, REBALANCE_BAND * share * equityUsd * leverage);
  const lower: PerpsMove[] = [];
  const raise: PerpsMove[] = [];
  const bySignal = new Map(signals.map((signal) => [signal.coin, signal]));
  for (const coin of new Set([...coins, ...positions.keys()])) {
    const value = positions.get(coin) ?? 0;
    const signal = bySignal.get(coin);
    const target = args.sellAll || !coins.includes(coin) ? 0 : signal ? signedWeight(signal, args.risk, args.shorts) * leverage * equityUsd : undefined;
    if (target === undefined) continue;
    const trend = signal ? `Trend ${signal.up}/${signal.of}` : 'nicht mehr in der Liste';
    const side = target > 0 ? 'long' : 'short';
    const why = args.sellAll ? 'Not-Stopp' : target === 0 ? `${trend}: schließen` : `${trend}: ${side} ${Math.round((Math.abs(target) / Math.max(equityUsd, 1e-9)) * 100)} % des Kapitals`;
    // a flip or a sell: the position closes whole first
    if (value !== 0 && (target === 0 || Math.sign(target) !== Math.sign(value))) {
      if (Math.abs(value) >= 1) lower.push({ coin, usd: -value, reduceOnly: true, close: true, why: target === 0 ? why : `${trend}: ${value > 0 ? 'long' : 'short'} schließen`, target: 0 });
      if (Math.abs(target) >= minUsd) raise.push({ coin, usd: target, reduceOnly: false, close: false, why, target });
      continue;
    }
    const gap = target - value;
    if (Math.abs(gap) < band) continue;
    const move: PerpsMove = { coin, usd: gap, reduceOnly: Math.abs(target) < Math.abs(value), close: false, why, target };
    (move.reduceOnly ? lower : raise).push(move);
  }
  lower.sort((a, b) => Math.abs(b.usd) - Math.abs(a.usd));
  raise.sort((a, b) => Math.abs(b.usd) - Math.abs(a.usd));
  return [...lower, ...raise];
}

/** The most the positions may be worth together with this capital and leverage (and what the margin allows). */
export function perpsExposureCap(equityUsd: number, leverage: number): number {
  return Math.max(0, equityUsd) * Math.min(PERPS_MAX_LEVERAGE, Math.max(1, leverage));
}
