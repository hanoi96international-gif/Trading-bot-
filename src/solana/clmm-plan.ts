// Plans of the Solana position bot without network: the range around a price, the swap that brings a budget into
// the range's ratio, the liquidity a budget pays for when the price moves a little before the transaction lands,
// and when a position counts as out of range.
import {
  type ClmmPool,
  type ClmmTickArray,
  amountsForLiquidity,
  liquidityForAmounts,
  priceOf,
  simulateSwap,
  sqrtPriceAtTick,
  tickForPrice,
} from './raydium-clmm.ts';

/** Tick range of ± `percent` around the pool's price, on the tick spacing (at least one spacing wide). */
export function rangeAround(pool: ClmmPool, percent: number): { tickLower: number; tickUpper: number } {
  const price = priceOf(pool.sqrtPriceX64, pool.decimals0, pool.decimals1);
  let tickLower = tickForPrice(price * (1 - percent / 100), pool.decimals0, pool.decimals1, pool.tickSpacing);
  let tickUpper = tickForPrice(price * (1 + percent / 100), pool.decimals0, pool.decimals1, pool.tickSpacing);
  // the current tick must lie inside: [lower, upper)
  const floor = Math.floor(pool.tickCurrent / pool.tickSpacing) * pool.tickSpacing;
  if (tickLower > floor) tickLower = floor;
  if (tickUpper <= pool.tickCurrent) tickUpper = floor + pool.tickSpacing;
  if (tickUpper <= tickLower) tickUpper = tickLower + pool.tickSpacing;
  return { tickLower, tickUpper };
}

export interface RatioSwap {
  /** True: token 0 is sold for token 1. */
  zeroForOne: boolean;
  amountIn: bigint;
  /** What the swap should bring at the pool's price after the fee (before price impact). */
  expectedOut: bigint;
}

/**
 * The swap after which the budget fits the range at the pool's price (fee `feeRate` in millionths). Undefined if
 * nothing (or less than `dustShare` of the value) has to move.
 */
export function ratioSwap(
  pool: ClmmPool,
  tickLower: number,
  tickUpper: number,
  budget0: bigint,
  budget1: bigint,
  feeRate: number,
  dustShare = 0.002,
): RatioSwap | undefined {
  const sqrt = Number(pool.sqrtPriceX64) / 2 ** 64;
  const price = sqrt * sqrt; // raw token 1 per raw token 0
  const keep = 1 - feeRate / 1_000_000;
  const b0 = Number(budget0);
  const b1 = Number(budget1);
  const value = b0 * price + b1;
  if (value <= 0) return undefined;
  let sell0 = 0;
  let sell1 = 0;
  if (pool.tickCurrent < tickLower) {
    sell1 = b1;
  } else if (pool.tickCurrent >= tickUpper) {
    sell0 = b0;
  } else {
    // ratio token 1 : token 0 of one unit of liquidity at this price
    const unit = 2n ** 64n;
    const [a0, a1] = amountsForLiquidity(pool.tickCurrent, pool.sqrtPriceX64, tickLower, tickUpper, unit, false);
    if (a0 === 0n) sell0 = b0;
    else {
      const ratio = Number(a1) / Number(a0);
      if (b0 * ratio > b1) sell0 = (b0 * ratio - b1) / (ratio + price * keep);
      else sell1 = (b1 - b0 * ratio) / (1 + (ratio * keep) / price);
    }
  }
  const zeroForOne = sell0 > 0;
  const amount = BigInt(Math.floor(zeroForOne ? Math.min(sell0, b0) : Math.min(sell1, b1)));
  const valueMoved = zeroForOne ? Number(amount) * price : Number(amount);
  if (amount <= 0n || valueMoved < value * dustShare) return undefined;
  const expectedOut = BigInt(Math.floor(zeroForOne ? Number(amount) * price * keep : (Number(amount) / price) * keep));
  return { zeroForOne, amountIn: amount, expectedOut };
}

export interface PlannedSwap extends RatioSwap {
  /** The pool as the swap leaves it (price, tick, liquidity). */
  poolAfter: ClmmPool;
  /** The range at the price after the swap. */
  tickLower: number;
  tickUpper: number;
}

/** Share of the value (in token 1) a position in the range holds as token 1 at the pool's price. */
function share1(pool: ClmmPool, tickLower: number, tickUpper: number): number {
  if (pool.tickCurrent < tickLower) return 0;
  if (pool.tickCurrent >= tickUpper) return 1;
  const [a0, a1] = amountsForLiquidity(pool.tickCurrent, pool.sqrtPriceX64, tickLower, tickUpper, 2n ** 80n, false);
  const sqrt = Number(pool.sqrtPriceX64) / 2 ** 64;
  const v0 = Number(a0) * sqrt * sqrt;
  const v1 = Number(a1);
  return v0 + v1 > 0 ? v1 / (v0 + v1) : 0.5;
}

/**
 * The swap after which the budget fits the range at the price the swap itself leaves behind: simulated through the
 * tick arrays (as the program swaps), the amount found by bisection. `range` gives the range for a pool state
 * (around the new price for a new position, fixed for an existing one). Undefined if nothing has to move.
 */
export function planSwap(params: {
  pool: ClmmPool;
  /** Tick arrays in both directions around the price (as many as the swap instruction gets). */
  arrays: ClmmTickArray[];
  feeRate: number;
  budget0: bigint;
  budget1: bigint;
  range: (pool: ClmmPool) => { tickLower: number; tickUpper: number };
  dustShare?: number;
}): PlannedSwap | undefined {
  const { pool, arrays, feeRate, budget0, budget1, range } = params;
  const start = range(pool);
  const first = ratioSwap(pool, start.tickLower, start.tickUpper, budget0, budget1, feeRate, params.dustShare);
  if (!first) return undefined;
  const zeroForOne = first.zeroForOne;
  const max = zeroForOne ? budget0 : budget1;
  // tick arrays the swap walks through (the ones on its side of the price)
  const span = 60 * pool.tickSpacing;
  const current = Math.floor(pool.tickCurrent / span) * span;
  const usable = arrays.filter((array) => (zeroForOne ? array.startTickIndex <= current : array.startTickIndex >= current));
  // excess of the token being sold after selling `amount` (in token 1): > 0 means sell more
  const excess = (amount: bigint): { value: number; plan?: PlannedSwap } => {
    if (amount === 0n) return { value: 1 };
    const sim = simulateSwap(pool, usable, zeroForOne, amount, feeRate);
    if (!sim.complete || sim.amountOut <= 0n) return { value: -1 };
    const after: ClmmPool = { ...pool, sqrtPriceX64: sim.sqrtPriceX64, tickCurrent: sim.tickCurrent, liquidity: sim.liquidity };
    const r = range(after);
    const b0 = zeroForOne ? budget0 - amount : budget0 + sim.amountOut;
    const b1 = zeroForOne ? budget1 + sim.amountOut : budget1 - amount;
    const sqrt = Number(sim.sqrtPriceX64) / 2 ** 64;
    const v0 = Number(b0) * sqrt * sqrt;
    const v1 = Number(b1);
    const want1 = share1(after, r.tickLower, r.tickUpper) * (v0 + v1);
    const value = zeroForOne ? (want1 - v1) / (v0 + v1) : (v1 - want1) / (v0 + v1);
    return { value, plan: { zeroForOne, amountIn: amount, expectedOut: sim.amountOut, poolAfter: after, tickLower: r.tickLower, tickUpper: r.tickUpper } };
  };
  let low = 0n;
  let high = max;
  let best: PlannedSwap | undefined;
  const top = excess(high);
  if (top.value >= 0 && top.plan) best = top.plan;
  else {
    for (let i = 0; i < 48 && high - low > 1n; i++) {
      const mid = (low + high) / 2n;
      const result = excess(mid);
      if (result.value > 0) {
        low = mid;
        if (result.plan) best = result.plan;
      } else high = mid;
      if (Math.abs(result.value) < 1e-7 && result.plan) {
        best = result.plan;
        break;
      }
    }
  }
  if (!best) return undefined;
  const sqrt = Number(pool.sqrtPriceX64) / 2 ** 64;
  const valueMoved = zeroForOne ? Number(best.amountIn) * sqrt * sqrt : Number(best.amountIn);
  const value = Number(budget0) * sqrt * sqrt + Number(budget1);
  if (valueMoved < value * (params.dustShare ?? 0.002)) return undefined;
  return best;
}

/**
 * Liquidity the budget pays for even if the price moves by up to `bandPpm` (millionths) either way before the
 * transaction runs: the program then asks for more of one token, at most the budget.
 */
export function liquidityWithinBand(pool: ClmmPool, tickLower: number, tickUpper: number, budget0: bigint, budget1: bigint, bandPpm = 1_000): bigint {
  const lower = sqrtPriceAtTick(tickLower);
  const upper = sqrtPriceAtTick(tickUpper);
  let best: bigint | undefined;
  for (const factor of [-1, 0, 1]) {
    // sqrt moves by half the price move
    let sqrt = (pool.sqrtPriceX64 * BigInt(2_000_000 + factor * bandPpm)) / 2_000_000n;
    if (sqrt < lower) sqrt = lower;
    if (sqrt > upper) sqrt = upper;
    const tick = sqrt <= lower ? tickLower - 1 : sqrt >= upper ? tickUpper : pool.tickCurrent;
    const liquidity = liquidityForAmounts(tick, sqrt, tickLower, tickUpper, budget0, budget1);
    if (best === undefined || liquidity < best) best = liquidity;
  }
  return best ?? 0n;
}

/** True if the pool's price is outside the position's range (the position earns nothing). */
export function outOfRange(pool: Pick<ClmmPool, 'tickCurrent'>, tickLower: number, tickUpper: number): boolean {
  return pool.tickCurrent < tickLower || pool.tickCurrent >= tickUpper;
}

/** Minimum of a swap or withdrawal after `slippageBps`. */
export function withSlippage(amount: bigint, slippageBps: number): bigint {
  return (amount * BigInt(10_000 - slippageBps)) / 10_000n;
}
