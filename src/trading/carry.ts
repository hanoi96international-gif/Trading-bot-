// Funding carry on Hyperliquid: the coin is held as spot on HyperCore and shorted as a perp of the same size, so its
// price cancels out; what remains is the funding the longs pay the shorts (Hyperliquid's base rate alone is 0.01 % per
// 8 hours, 11 % a year). The bot keeps the capital in the coin whose funding paid best over the last weeks.
//
// Measured with Hyperliquid's hourly funding and daily candles from June 2023 to December 2026 (BTC, ETH, SOL; HYPE
// from December 2024), fees 0.07 % spot and 0.045 % perp plus 0.04 % slippage a leg: the rotation with leverage 2,
// 21 days of funding and a switch only for 4 points more on the capital made 13.4 % a year (2023 15.0 %, 2024 19.5 %,
// 2025 14.6 %, 2026 5.6 %), its largest fall below 1 %, no liquidation; leverage 3 was not better and was liquidated
// once (HYPE, 2025). Always in one coin: BTC 9.8 %, ETH 9.6 %, HYPE 12.2 % (leverage 2).

/** A coin of the carry: its perp and its spot token on HyperCore (Unit's tokens for BTC, ETH and SOL). */
export interface CarryCoin {
  coin: string;
  perp: string;
  spot: string;
}

export const CARRY_COINS: readonly CarryCoin[] = [
  { coin: 'BTC', perp: 'BTC', spot: 'UBTC' },
  { coin: 'ETH', perp: 'ETH', spot: 'UETH' },
  { coin: 'HYPE', perp: 'HYPE', spot: 'HYPE' },
  { coin: 'SOL', perp: 'SOL', spot: 'USOL' },
];

export function carryCoin(coin: string): CarryCoin | undefined {
  return CARRY_COINS.find((entry) => entry.coin === coin);
}

/** Leverage of the short: 1 keeps half the capital as margin, 2 a third (measured best; 3 was liquidated once). */
export const CARRY_LEVERAGES: readonly number[] = [1, 2];
/** Days of funding the choice looks at. */
export const CARRY_LOOK_DAYS = 21;
/** A switch to another coin only for this many points a year more on the capital (closing and opening both legs costs
 * about 0.26 % of it at 2×, and funding swings: a smaller edge switched back and forth in the measurement). */
export const CARRY_EDGE = 4;
/** Price move from the last balance at which the margin is brought back (a third of the way to liquidation at 2×). */
export const CARRY_REBALANCE: Readonly<Record<number, number>> = { 1: 0.4, 2: 0.25 };
/** The stop of the short at the exchange: this far above the price of the last balance (before the liquidation). */
export const CARRY_STOP: Readonly<Record<number, number>> = { 1: 0.6, 2: 0.35 };
/** Below this a leg would be under Hyperliquid's smallest order (10 $) at 2×. */
export const CARRY_MIN_BUDGET_USD = 50;
/** Costs of a leg: spot taker 0.07 %, perp taker 0.045 %, and slippage (for the paper book). */
export const CARRY_SPOT_COST = 0.0011;
export const CARRY_PERP_COST = 0.00085;
/** Highest price distance of an order from the price (it fills at once or not at all). */
export const CARRY_SLIPPAGE = 0.01;
/** The legs differ by more than this share (and 11 $): the next look evens them out. */
export const CARRY_LEG_TOLERANCE = 0.03;

/** Costs of a switch (both legs closed and opened again) as a share of the capital. */
export function switchCost(leverage: number): number {
  return 2 * spotShare(leverage) * (CARRY_SPOT_COST + CARRY_PERP_COST);
}

/** Share of the capital in the spot leg (and the size of the short) at `leverage`. */
export function spotShare(leverage: number): number {
  return leverage / (leverage + 1);
}

/** Funding of the hours as percent a year (hourly rates; positive: the shorts receive). */
export function fundingApr(rates: readonly number[]): number | undefined {
  if (!rates.length) return undefined;
  return (rates.reduce((sum, rate) => sum + rate, 0) / rates.length) * 24 * 365 * 100;
}

/** Hyperliquid answers fundingHistory with at most this many hours; the next page starts after the last one. */
export const FUNDING_PAGE = 500;

/** Hourly funding of a fundingHistory answer ([{ time, fundingRate }]) from `since` on, oldest first. */
export function parseFundingHistory(body: unknown, since: number): { time: number; rate: number }[] {
  if (!Array.isArray(body)) throw new Error('Hyperliquid: unerwartete Antwort (fundingHistory)');
  const rows: { time: number; rate: number }[] = [];
  for (const entry of body as { time?: unknown; fundingRate?: unknown }[]) {
    const time = Number(entry?.time);
    const rate = Number(entry?.fundingRate);
    if (Number.isFinite(time) && Number.isFinite(rate) && time >= since) rows.push({ time, rate });
  }
  return rows.sort((a, b) => a.time - b.time);
}

export interface CarryChoice {
  /** The coin the capital goes into; undefined: no carry (USDC waits). */
  coin?: string;
  /** Percent a year on the capital the choice expects (funding times the share of the short). */
  expected: number;
  why: string;
}

/**
 * Where the capital goes: the coin whose funding paid most over the last weeks, times the share of the short. It
 * stays in the coin it is in unless another one brings CARRY_EDGE points more, and leaves when its funding was not
 * positive (then the USDC waits for a better time).
 */
export function chooseCarry(yields: Readonly<Record<string, number | undefined>>, current: string | undefined, leverage: number, edge = CARRY_EDGE): CarryChoice {
  const share = spotShare(leverage);
  const onCapital = (coin: string) => (yields[coin] === undefined ? undefined : yields[coin]! * share);
  let best: string | undefined;
  for (const coin of Object.keys(yields)) {
    const value = onCapital(coin);
    if (value !== undefined && value > 0 && (best === undefined || value > onCapital(best)!)) best = coin;
  }
  const now = current ? onCapital(current) : 0;
  const pct = (value: number) => `${value.toFixed(1).replace('.', ',')} %`;
  if (current && (now === undefined || now <= 0)) {
    if (best && best !== current) return { coin: best, expected: onCapital(best)!, why: `Funding von ${current} zuletzt nicht positiv, ${best} zahlte ${pct(yields[best]!)} im Jahr.` };
    return { expected: 0, why: `Funding von ${current} zuletzt nicht positiv: der Bot schließt und wartet mit USDC.` };
  }
  if (!best) return current ? { coin: current, expected: now ?? 0, why: `Bleibt in ${current}.` } : { expected: 0, why: 'Kein Coin zahlte zuletzt positives Funding: USDC wartet.' };
  if (!current) return { coin: best, expected: onCapital(best)!, why: `${best} zahlte zuletzt ${pct(yields[best]!)} Funding im Jahr, aufs Kapital etwa ${pct(onCapital(best)!)}.` };
  if (best !== current && onCapital(best)! > now! + edge) {
    return { coin: best, expected: onCapital(best)!, why: `${best} bringt aufs Kapital etwa ${pct(onCapital(best)!)} statt ${pct(now!)} mit ${current}.` };
  }
  return { coin: current, expected: now!, why: `Bleibt in ${current} (etwa ${pct(now!)} aufs Kapital).` };
}

/** Whether the price left the band around the last balance, so the margin and the legs are brought back. */
export function needsRebalance(refPx: number, markPx: number, leverage: number): boolean {
  const band = CARRY_REBALANCE[leverage] ?? CARRY_REBALANCE[2]!;
  return refPx > 0 && Math.abs(markPx / refPx - 1) > band;
}

/** Trigger of the short's stop at the exchange (above the price: a short loses when the price rises). */
export function carryStopPx(refPx: number, leverage: number, liquidationPx?: number): number {
  const stop = refPx * (1 + (CARRY_STOP[leverage] ?? CARRY_STOP[2]!));
  // never at or beyond the liquidation (it would come too late): 3 % before it
  return liquidationPx !== undefined && liquidationPx > 0 ? Math.min(stop, liquidationPx * 0.97) : stop;
}

/**
 * The carry on paper: USDC (`cash`), the short's margin with its funding (`margin`), the spot leg of `size` coins and
 * the short of the same size, both from `refPx`. Its value is margin + size × refPx (the coin's price cancels out).
 */
export interface CarryPaper {
  cash: number;
  margin: number;
  size: number;
  refPx: number;
}

export function paperValue(paper: CarryPaper): number {
  return paper.cash + paper.margin + paper.size * paper.refPx;
}

/** Opens the carry with all the cash at `price` (fees of both legs paid). */
export function paperOpen(paper: CarryPaper, price: number, leverage: number): number {
  const spot = paper.cash * spotShare(leverage);
  const fees = spot * (CARRY_SPOT_COST + CARRY_PERP_COST);
  paper.size = spot / price;
  paper.refPx = price;
  paper.margin = paper.cash - spot - fees;
  paper.cash = 0;
  return fees;
}

/** Closes it at `price`: the short's profit or loss and the spot leg cancel out, the fees are paid. */
export function paperClose(paper: CarryPaper, price: number): number {
  const fees = paper.size * price * (CARRY_SPOT_COST + CARRY_PERP_COST);
  paper.cash += paper.margin + paper.size * paper.refPx - fees;
  paper.margin = 0;
  paper.size = 0;
  paper.refPx = 0;
  return fees;
}

/** Brings the legs back to the share of the leverage at `price` (only what moves pays fees). */
export function paperRebalance(paper: CarryPaper, price: number, leverage: number): number {
  const value = paper.margin + paper.size * paper.refPx;
  const size = (value * spotShare(leverage)) / price;
  const fees = Math.abs(size - paper.size) * price * (CARRY_SPOT_COST + CARRY_PERP_COST);
  paper.margin = value - size * price - fees;
  paper.size = size;
  paper.refPx = price;
  return fees;
}

/** Funding of `hours` at the hourly `rate` on the short (positive rate: received). */
export function paperFunding(paper: CarryPaper, rate: number, hours: number, price: number): number {
  const paid = paper.size * price * rate * hours;
  paper.margin += paid;
  return paid;
}
