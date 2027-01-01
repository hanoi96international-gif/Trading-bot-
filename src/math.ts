// Range and swap calculations for a concentrated-liquidity position.
// Prices are "raw": token1 units per token0 unit, without decimal adjustment.
// Floating point is precise enough here: on-chain simulations and slippage limits
// guard every transaction, and these numbers only decide how much to swap.

export const MIN_TICK = -887272;
export const MAX_TICK = 887272;
const Q96 = 2 ** 96;

export function sqrtPriceAtTick(tick: number): number {
  return Math.pow(1.0001, tick / 2);
}

export function sqrtPriceX96ToNumber(sqrtPriceX96: bigint): number {
  return Number(sqrtPriceX96) / Q96;
}

/** The square roots of the price (times 2^96) at MIN_TICK and MAX_TICK, and how close to them is as good as there. */
const SCALE_ENDS = [4_295_128_739n, 1_461_446_703_485_210_103_287_273_052_203_988_822_378_723_970_342n] as const;
const NEAR_END_PERCENT = 102n;

/**
 * Whether a pool's price stands at an end of the scale: somebody bought all there was of one token, without a limit. What
 * still lies there belongs to no range (fees nobody collected), and who deposits gets no price.
 */
export function atScaleEnd(sqrtPriceX96: bigint): boolean {
  return sqrtPriceX96 > 0n && (sqrtPriceX96 * 100n < SCALE_ENDS[0] * NEAR_END_PERCENT || sqrtPriceX96 * NEAR_END_PERCENT > SCALE_ENDS[1] * 100n);
}

export function isInRange(tick: number, tickLower: number, tickUpper: number): boolean {
  return tick >= tickLower && tick < tickUpper;
}

/**
 * Least distance of the price to a bound of a new range, as a share of the tick spacing. Rounding a narrow range to
 * the pool's grid (Aero CL100 ≈ 1 % a step, CL200 ≈ 2 %) can put the price right next to a bound: the position
 * would leave its range at the slightest move and be rebalanced again at once (with ±0.5 % on CL100 the price could
 * sit 0.05 % below the upper bound). Closer than this, the range is placed around the price instead.
 */
export const RANGE_EDGE_SHARE = 0.2;

/**
 * Range set by distances from the current price: lower bound at price × (1 − below/100), upper bound at
 * price × (1 + above/100), both rounded to the tick spacing. The current tick is always inside the result, at least
 * a fifth of a spacing from either bound (RANGE_EDGE_SHARE): rounding that puts it closer places the range around
 * it, with as many grid steps as the distances span (a range of one step that cannot hold the price so far from its
 * bounds takes two, centred on it).
 */
export function rangeFromPercent(
  currentTick: number,
  tickSpacing: number,
  belowPercent: number,
  abovePercent: number,
): { tickLower: number; tickUpper: number } {
  if (!Number.isInteger(tickSpacing) || tickSpacing <= 0) throw new Error(`Ungültiges Tick-Spacing ${tickSpacing}`);
  if (!(belowPercent > 0 && belowPercent < 100)) throw new Error('Der Abstand nach unten muss zwischen 0 und 100 % liegen.');
  if (!(abovePercent > 0)) throw new Error('Der Abstand nach oben muss größer als 0 % sein.');
  const logBase = Math.log(1.0001);
  const lowerExact = currentTick + Math.log(1 - belowPercent / 100) / logBase;
  const upperExact = currentTick + Math.log(1 + abovePercent / 100) / logBase;
  const minTick = Math.ceil(MIN_TICK / tickSpacing) * tickSpacing;
  const maxTick = Math.floor(MAX_TICK / tickSpacing) * tickSpacing;
  const base = Math.floor(currentTick / tickSpacing) * tickSpacing;
  const clamp = (lower: number, upper: number) => {
    // `+ 0` turns -0 into 0
    let tickLower = Math.max(lower, minTick) + 0;
    const tickUpper = Math.min(upper, maxTick) + 0;
    if (tickUpper - tickLower < tickSpacing) tickLower = tickUpper - tickSpacing;
    return { tickLower, tickUpper };
  };
  // each bound to the nearest grid tick, the price kept inside
  const rounded = clamp(
    Math.min(Math.round(lowerExact / tickSpacing) * tickSpacing, base),
    Math.max(Math.round(upperExact / tickSpacing) * tickSpacing, base + tickSpacing),
  );
  const margin = RANGE_EDGE_SHARE * tickSpacing;
  const room = (range: { tickLower: number; tickUpper: number }) => Math.min(currentTick - range.tickLower, range.tickUpper - currentTick);
  if (room(rounded) >= margin) return rounded;
  // the price came too close to a bound: as many steps as the distances span, placed around their middle, the price
  // at least `margin` inside
  const steps = Math.max(1, Math.round((upperExact - lowerExact) / tickSpacing));
  const middle = (lowerExact + upperExact) / 2;
  const place = (count: number) => {
    let lower = Math.round((middle - (count * tickSpacing) / 2) / tickSpacing) * tickSpacing;
    if (currentTick - lower < margin) lower = Math.floor((currentTick - margin) / tickSpacing) * tickSpacing;
    if (lower + count * tickSpacing - currentTick < margin) lower = Math.ceil((currentTick + margin) / tickSpacing) * tickSpacing - count * tickSpacing;
    return { tickLower: lower, tickUpper: lower + count * tickSpacing };
  };
  let placed = place(steps);
  if (room(placed) < margin) {
    // one step cannot keep the price that far from both bounds: two, centred on the price (at least half a step
    // to either bound)
    const lower = Math.round(currentTick / tickSpacing) * tickSpacing - tickSpacing;
    placed = { tickLower: lower, tickUpper: lower + 2 * tickSpacing };
  }
  const result = clamp(placed.tickLower, placed.tickUpper);
  // at the limits of the tick range the price may not fit with the margin: the rounded range keeps it inside
  return isInRange(currentTick, result.tickLower, result.tickUpper) ? result : rounded;
}

/**
 * The range the pool's grid allows differs much from the one wanted (a narrow range on a coarse grid): a sentence
 * that says so, for the log and the plan. Undefined when it is about the wanted width.
 */
export function gridRangeNote(below: number, above: number, tickLower: number, tickUpper: number, tickSpacing: number): string | undefined {
  const wanted = (below + above) / 2;
  const got = symmetricPercent(tickLower, tickUpper);
  if (tickSpacing <= 1 || !(wanted > 0) || Math.abs(got - wanted) <= wanted * 0.25) return undefined;
  const step = (Math.pow(1.0001, tickSpacing) - 1) * 100;
  const text = (value: number) => value.toLocaleString('de-DE', { maximumFractionDigits: value < 1 ? 2 : 1 });
  return (
    `Gewünscht ±${text(wanted)} %, das Raster des Pools (${tickSpacing} Ticks ≈ ${text(step)} % je Schritt) ergibt ±${text(got)} %` +
    (got > wanted ? ', so liegt der Preis nicht am Rand der neuen Position.' : '.')
  );
}

/**
 * The ±percent of a range set around a price P as P × (1 − p) … P × (1 + p). Only the ratio of the bounds
 * matters, so the result is the same whichever token the price is quoted in.
 */
export function symmetricPercent(tickLower: number, tickUpper: number): number {
  const ratio = Math.pow(1.0001, tickUpper - tickLower);
  return Number.isFinite(ratio) ? Math.min(((ratio - 1) / (ratio + 1)) * 100, 99.99) : 99.99;
}

/** Price width of a range in percent: (upper price / lower price − 1) × 100. */
export function rangeWidthPercent(tickLower: number, tickUpper: number): number {
  return (Math.pow(1.0001, tickUpper - tickLower) - 1) * 100;
}

/**
 * Token1 needed per token0 (raw units) to add liquidity at sqrtP into [sqrtA, sqrtB].
 * 0 below the range (only token0 is needed), Infinity above it (only token1).
 */
export function requiredRatio(sqrtP: number, sqrtA: number, sqrtB: number): number {
  if (sqrtP <= sqrtA) return 0;
  if (sqrtP >= sqrtB) return Infinity;
  const perL0 = (sqrtB - sqrtP) / (sqrtP * sqrtB);
  const perL1 = sqrtP - sqrtA;
  return perL1 / perL0;
}

export interface SwapPlan {
  /** true: sell token0 for token1, false: sell token1 for token0 */
  zeroForOne: boolean;
  amountIn: number;
}

/** First estimate of the swap that brings (x0, x1) to the ratio the new range needs, at the current price. */
export function estimateSwap(
  x0: number,
  x1: number,
  sqrtP: number,
  sqrtA: number,
  sqrtB: number,
  feeFraction: number,
): SwapPlan {
  const price = sqrtP * sqrtP;
  const ratio = requiredRatio(sqrtP, sqrtA, sqrtB);
  const keep = 1 - feeFraction;
  if (ratio === Infinity) return { zeroForOne: true, amountIn: x0 };
  if (ratio === 0) return { zeroForOne: false, amountIn: x1 };
  if (x1 < ratio * x0) {
    const d = (ratio * x0 - x1) / (ratio + price * keep);
    return { zeroForOne: true, amountIn: clamp(d, 0, x0) };
  }
  const d = (x1 - ratio * x0) / (1 + (ratio * keep) / price);
  return { zeroForOne: false, amountIn: clamp(d, 0, x1) };
}

/**
 * Improves a swap estimate with a quote: `amountOut` is what `amountIn` really yields and
 * `sqrtAfter` is the pool price after the swap, where the new position will be minted.
 */
export function refineSwap(
  x0: number,
  x1: number,
  plan: SwapPlan,
  amountOut: number,
  sqrtAfter: number,
  sqrtA: number,
  sqrtB: number,
): SwapPlan {
  if (!(plan.amountIn > 0) || !(amountOut > 0)) return plan;
  // The quoted swap pushes the price past the far end of the new range (narrow range, thin pool): it is too big,
  // and the formula below has no answer there (ratio 0 or ∞). Try half as much; the caller quotes again.
  if (plan.zeroForOne ? sqrtAfter <= sqrtA : sqrtAfter >= sqrtB) {
    return { zeroForOne: plan.zeroForOne, amountIn: plan.amountIn / 2 };
  }
  const rate = amountOut / plan.amountIn; // tokenOut per tokenIn
  const ratio = requiredRatio(sqrtAfter, sqrtA, sqrtB);
  let d: number;
  if (plan.zeroForOne) {
    d = ratio === Infinity ? x0 : (ratio * x0 - x1) / (ratio + rate);
    return { zeroForOne: true, amountIn: clamp(d, 0, x0) };
  }
  d = ratio === 0 ? x1 : (x1 - ratio * x0) / (1 + ratio * rate);
  return { zeroForOne: false, amountIn: clamp(d, 0, x1) };
}

/** Value of (amount0, amount1) expressed in raw token1 units. */
export function valueInToken1(amount0: number, amount1: number, sqrtP: number): number {
  return amount0 * sqrtP * sqrtP + amount1;
}

/** Token amounts (raw units) behind `liquidity` in [sqrtA, sqrtB] at the sqrt price sqrtP. */
export function amountsForLiquidity(
  liquidity: number,
  sqrtP: number,
  sqrtA: number,
  sqrtB: number,
): { amount0: number; amount1: number } {
  if (sqrtP <= sqrtA) return { amount0: (liquidity * (sqrtB - sqrtA)) / (sqrtA * sqrtB), amount1: 0 };
  if (sqrtP >= sqrtB) return { amount0: 0, amount1: liquidity * (sqrtB - sqrtA) };
  return { amount0: (liquidity * (sqrtB - sqrtP)) / (sqrtP * sqrtB), amount1: liquidity * (sqrtP - sqrtA) };
}

/** Liquidity that (amount0, amount1) pay for in [sqrtA, sqrtB] at sqrtP (what a deposit takes: all of one token). */
export function liquidityForAmountsNumber(amount0: number, amount1: number, sqrtP: number, sqrtA: number, sqrtB: number): number {
  if (sqrtP <= sqrtA) return (amount0 * sqrtA * sqrtB) / (sqrtB - sqrtA);
  if (sqrtP >= sqrtB) return amount1 / (sqrtB - sqrtA);
  return Math.min((amount0 * sqrtP * sqrtB) / (sqrtB - sqrtP), amount1 / (sqrtP - sqrtA));
}

/**
 * Least amounts a deposit of (amount0, amount1) into [sqrtA, sqrtB] takes while the price stays within
 * ±slippagePercent of sqrtP. A deposit takes all of one token and what fits of the other: less of token0 the higher
 * the price, less of token1 the lower. In a narrow range a tiny price move changes that share a lot (in a ±1 %
 * range 0.01 % of price moves 1 % of a token), so minimums of "expected less slippage" fail at once; these fail
 * only if the price itself moved by more than the slippage.
 */
export function depositMinimums(
  amount0: number,
  amount1: number,
  sqrtP: number,
  sqrtA: number,
  sqrtB: number,
  slippagePercent: number,
): { amount0: number; amount1: number } {
  const { high, low } = priceBand(sqrtP, slippagePercent);
  const at = (sqrt: number) => amountsForLiquidity(liquidityForAmountsNumber(amount0, amount1, sqrt, sqrtA, sqrtB), sqrt, sqrtA, sqrtB);
  return { amount0: Math.min(at(high).amount0, amount0), amount1: Math.min(at(low).amount1, amount1) };
}

/** Least amounts taking `liquidity` out of [sqrtA, sqrtB] pays while the price stays within ±slippagePercent of sqrtP. */
export function withdrawMinimums(
  liquidity: number,
  sqrtP: number,
  sqrtA: number,
  sqrtB: number,
  slippagePercent: number,
): { amount0: number; amount1: number } {
  const { high, low } = priceBand(sqrtP, slippagePercent);
  return { amount0: amountsForLiquidity(liquidity, high, sqrtA, sqrtB).amount0, amount1: amountsForLiquidity(liquidity, low, sqrtA, sqrtB).amount1 };
}

function priceBand(sqrtP: number, slippagePercent: number): { high: number; low: number } {
  const share = Math.min(Math.max(slippagePercent, 0), 99) / 100;
  return { high: sqrtP * Math.sqrt(1 + share), low: sqrtP * Math.sqrt(1 - share) };
}

/**
 * Minimum amounts for a deposit or withdrawal: the expected amounts less the slippage, or the amounts at a price
 * moved by the slippage (`atWorstPrice`) if those are lower (narrow ranges). A tiny margin covers rounding.
 */
export function minimumAmounts(
  expected: { amount0: bigint; amount1: bigint },
  atWorstPrice: { amount0: number; amount1: number },
  slippagePercent: number,
): { amount0: bigint; amount1: bigint } {
  const pick = (amount: bigint, worst: number) => {
    const bySlippage = applySlippage(amount, slippagePercent);
    const byPrice = toBigIntFloor(worst * (1 - 1e-6), amount);
    return byPrice < bySlippage ? byPrice : bySlippage;
  };
  return { amount0: pick(expected.amount0, atWorstPrice.amount0), amount1: pick(expected.amount1, atWorstPrice.amount1) };
}

/** Human price of token0 in token1 for a raw sqrt price. */
export function humanPrice(sqrtP: number, decimals0: number, decimals1: number): number {
  return sqrtP * sqrtP * Math.pow(10, decimals0 - decimals1);
}

export function applySlippage(amount: bigint, slippagePercent: number): bigint {
  const bps = BigInt(Math.round(slippagePercent * 100));
  return (amount * (10_000n - bps)) / 10_000n;
}

/** Converts a non-negative float to bigint, rounding down, never above `max`. */
export function toBigIntFloor(value: number, max: bigint): bigint {
  if (!Number.isFinite(value) || value <= 0) return 0n;
  const result = BigInt(Math.floor(value));
  return result > max ? max : result;
}

function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Share of the value (0…1) that a position in [sqrtA, sqrtB] takes from x0/x1 at the price sqrtP (raw units, the
 * square root of token1 per token0); the rest would stay in the wallet.
 */
export function rangeShare(x0: number, x1: number, sqrtP: number, sqrtA: number, sqrtB: number): number {
  const total = x0 * sqrtP * sqrtP + x1;
  if (!(total > 0)) return 1;
  const s = Math.min(Math.max(sqrtP, sqrtA), sqrtB);
  const per0 = 1 / s - 1 / sqrtB;
  const per1 = s - sqrtA;
  const liquidity = Math.min(per0 > 0 ? x0 / per0 : Infinity, per1 > 0 ? x1 / per1 : Infinity);
  if (!Number.isFinite(liquidity)) return 1;
  return Math.min(1, (liquidity * per0 * sqrtP * sqrtP + liquidity * per1) / total);
}
