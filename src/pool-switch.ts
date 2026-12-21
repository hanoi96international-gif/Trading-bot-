// Pool switcher: whether a position should move into a clearly better pool of the same pair on the same chain. Pure
// decisions (no network): the bot runner (src/app/bot-runner.ts) reads the position, the pool finder's list and the
// price of gas, and carries the move out (exit, then a new position in the other pool).
import { type FinderPool, type PoolRef, betterPool, comparableApy } from './pools.ts';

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

export interface SwitchCandidate {
  current: FinderPool;
  better: FinderPool;
  /** APR (30-day mean where it counts) of both, in percent. */
  currentApr: number;
  betterApr: number;
}

/** The better pool for the position, if the finder knows its pool and another one pays clearly more. */
export function switchCandidate(pools: readonly FinderPool[], ref: PoolRef, minAdvantage = SWITCH_DEFAULT_ADVANTAGE): SwitchCandidate | undefined {
  const found = betterPool(pools, ref, SWITCH_MIN_TVL_USD, minAdvantage);
  if (!found) return undefined;
  return { ...found, currentApr: comparableApy(found.current), betterApr: comparableApy(found.better) };
}

/** What a move costs and brings, in dollars. */
export interface SwitchEconomics {
  /** More earned in a month in the other pool (at the same value). */
  gainMonthUsd: number;
  /** Gas of the move and the swap to the new pool's ratio (at most half the value, at its fee). */
  costUsd: number;
  /** The gain pays the costs SWITCH_COST_COVER times. */
  pays: boolean;
}

/**
 * Gain and costs of moving `valueUsd` from a pool paying `currentApr` to one paying `betterApr` (percent a year).
 * `feePips`: the new pool's fee in millionths, if known (else 0,3 %): the swap to its ratio pays it on at most half
 * the value, with a little price impact on top.
 */
export function switchEconomics(valueUsd: number, currentApr: number, betterApr: number, gasUsd: number, feePips?: number): SwitchEconomics {
  const gainMonthUsd = (valueUsd * Math.max(0, betterApr - currentApr)) / 100 / 12;
  const fee = feePips !== undefined && Number.isFinite(feePips) && feePips >= 0 ? feePips / 1e6 : 0.003;
  const costUsd = gasUsd + (valueUsd / 2) * (fee + 0.0005);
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
