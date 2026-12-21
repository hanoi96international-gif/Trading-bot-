// Pool switcher: whether a position should move into a clearly better pool of the same pair on the same chain (or,
// if the user allows it, of the same pair of assets on another chain). Pure decisions (no network): the bot runner
// (src/app/bot-runner.ts) reads the position, the pool finder's list and the price of gas, and carries the move out
// (exit, the bridge for another chain, then a new position in the other pool).
import { type FinderPool, type PoolRef, betterPool, betterPoolElsewhere, comparableApy, sameAssetOf } from './pools.ts';

/** Another pool must stay clearly better this long before the bot moves (a day of a high APR is often a spike). */
export const SWITCH_HOLD_MS = 24 * 3_600_000;
/** The gain of a month must pay the costs of the move this many times. */
export const SWITCH_COST_COVER = 3;
/** Pools with less in them are left out (their APR moves with every deposit). */
export const SWITCH_MIN_TVL_USD = 250_000;
/** Gas of a move: out of the gauge, withdraw and collect, a swap to the ratio, two approvals, mint, stake. */
export const SWITCH_GAS = 1_500_000n;
/** Points of APR more another pool must pay by default (and a quarter more, see betterPool). */
export const SWITCH_DEFAULT_ADVANTAGE = 5;
/**
 * Another chain: the pool must hold this much (its APR is steadier) and pay half again and this many points more
 * than the best pool the position could move to on its own chain (bridging takes time and has its own risk). Measured
 * on DefiLlama's history Aug. 2025 – Oct. 2026: where Aero on Base paid clearly more than Uniswap on Arbitrum or
 * Ethereum for ETH/USDC, BTC/ETH and BTC/USDC, the lead mostly held for months (73–100 % of the days, runs of 60 to
 * 216 days); against OP it changed sides more often.
 */
export const CROSS_MIN_TVL_USD = 1_000_000;
export const CROSS_MIN_POINTS = 10;
/** Relay's fees as a share of the value when no quote is at hand (21.12.2026: USDC 0,01 %, ETH 0,08 %, WBTC → cbBTC 0,29 %). */
export const CROSS_BRIDGE_SHARE = 0.003;

export interface SwitchCandidate {
  current: FinderPool;
  better: FinderPool;
  /** APR (30-day mean where it counts) of both, in percent. */
  currentApr: number;
  betterApr: number;
  /** The better pool is on another chain (the tokens go there with Relay). */
  cross?: boolean;
}

/** The better pool for the position, if the finder knows its pool and another one pays clearly more. */
export function switchCandidate(pools: readonly FinderPool[], ref: PoolRef, minAdvantage = SWITCH_DEFAULT_ADVANTAGE): SwitchCandidate | undefined {
  const found = betterPool(pools, ref, SWITCH_MIN_TVL_USD, minAdvantage);
  if (!found) return undefined;
  return { ...found, currentApr: comparableApy(found.current), betterApr: comparableApy(found.better) };
}

/**
 * The pool a position should move to: the better one on its own chain, or (with `crossChains`, the chains the app
 * can reach) one of the same pair of assets on another chain that pays half again and CROSS_MIN_POINTS more than the
 * best it could have on its own chain (the position's pool or the better one there).
 */
export function chooseSwitch(
  pools: readonly FinderPool[],
  ref: PoolRef,
  minAdvantage = SWITCH_DEFAULT_ADVANTAGE,
  crossChains?: readonly string[],
): SwitchCandidate | undefined {
  const same = switchCandidate(pools, ref, minAdvantage);
  if (!crossChains?.length) return same;
  const elsewhere = betterPoolElsewhere(pools, ref, CROSS_MIN_TVL_USD, Math.max(CROSS_MIN_POINTS, minAdvantage), crossChains);
  if (!elsewhere) return same;
  const betterApr = comparableApy(elsewhere.better);
  if (same && (betterApr < same.betterApr * 1.5 || betterApr < same.betterApr + CROSS_MIN_POINTS)) return same;
  return { ...elsewhere, currentApr: comparableApy(elsewhere.current), betterApr, cross: true };
}

/**
 * Which token of the new chain each token of the old position becomes (by its asset: WETH → WETH, WBTC → cbBTC,
 * USDC.e → USDC). Undefined when the two pairs do not match one to one.
 */
export function moveTokenPairs<A extends { symbol: string }, B extends { symbol: string }>(from: readonly A[], to: readonly B[]): [A, B][] | undefined {
  if (from.length !== 2 || to.length !== 2) return undefined;
  const asset = (token: { symbol: string }) => sameAssetOf(token.symbol);
  const pairs: [A, B][] = [];
  for (const token of from) {
    const match = to.find((other) => asset(other) === asset(token));
    if (!match || pairs.some(([, taken]) => taken === match)) return undefined;
    pairs.push([token, match]);
  }
  return pairs;
}

/** What a move costs and brings, in dollars. */
export interface SwitchEconomics {
  /** More earned in a month in the other pool (at the same value). */
  gainMonthUsd: number;
  /** Gas of the move, the bridge (another chain) and the swap to the new pool's ratio (at most half the value, at its fee). */
  costUsd: number;
  /** The gain pays the costs SWITCH_COST_COVER times. */
  pays: boolean;
}

/**
 * Gain and costs of moving `valueUsd` from a pool paying `currentApr` to one paying `betterApr` (percent a year).
 * `feePips`: the new pool's fee in millionths, if known (else 0,3 %): the swap to its ratio pays it on at most half
 * the value, with a little price impact on top. `bridgeUsd`: Relay's fees of a move to another chain.
 */
export function switchEconomics(valueUsd: number, currentApr: number, betterApr: number, gasUsd: number, feePips?: number, bridgeUsd = 0): SwitchEconomics {
  const gainMonthUsd = (valueUsd * Math.max(0, betterApr - currentApr)) / 100 / 12;
  const fee = feePips !== undefined && Number.isFinite(feePips) && feePips >= 0 ? feePips / 1e6 : 0.003;
  const costUsd = gasUsd + Math.max(0, bridgeUsd) + (valueUsd / 2) * (fee + 0.0005);
  return { gainMonthUsd, costUsd, pays: gainMonthUsd >= SWITCH_COST_COVER * costUsd };
}

/**
 * Since when the candidate has been better (it keeps the time while the same pool stays the better one; another pool
 * starts the clock again), and whether it held long enough.
 */
export function switchHeld(
  memory: { betterId?: string; betterSince?: number },
  candidateId: string | undefined,
  now: number,
  holdMs = SWITCH_HOLD_MS,
): { betterId?: string; betterSince?: number; held: boolean } {
  if (!candidateId) return { betterId: undefined, betterSince: undefined, held: false };
  const since = memory.betterId === candidateId && memory.betterSince !== undefined ? memory.betterSince : now;
  return { betterId: candidateId, betterSince: since, held: now - since >= holdMs };
}

/** A token the exit paid out (raw amount as a decimal string). */
export interface MovedToken {
  address: string;
  symbol: string;
  decimals: number;
  amount: string;
}

/**
 * What goes into the new position: of each token of the pair what the exit paid, at most what the wallet holds. A
 * token the wallet has less of (spent by an earlier try's swap to the ratio) is made up with the other one at the
 * price (`price1Per0`: units of token1 per unit of token0, both raw), within what the wallet holds: so a second try
 * puts the same value in, not less, and never the wallet's other money.
 */
export function moveAmounts(
  paid0: bigint,
  paid1: bigint,
  balance0: bigint,
  balance1: bigint,
  price1Per0: number | undefined,
): { amount0: bigint; amount1: bigint } {
  let amount0 = paid0 < balance0 ? paid0 : balance0;
  let amount1 = paid1 < balance1 ? paid1 : balance1;
  if (price1Per0 !== undefined && Number.isFinite(price1Per0) && price1Per0 > 0) {
    const short0 = paid0 - amount0;
    const short1 = paid1 - amount1;
    if (short0 > 0n) {
      const extra = toBigInt(Number(short0) * price1Per0 * 1.01);
      const room = balance1 - amount1;
      amount1 += extra < room ? extra : room;
    } else if (short1 > 0n) {
      const extra = toBigInt((Number(short1) / price1Per0) * 1.01);
      const room = balance0 - amount0;
      amount0 += extra < room ? extra : room;
    }
  }
  return { amount0, amount1 };
}

function toBigInt(value: number): bigint {
  return Number.isFinite(value) && value > 0 ? BigInt(Math.floor(value)) : 0n;
}
