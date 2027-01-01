// What Orca Whirlpool and Raydium CLMM (with Byreal and PancakeSwap, made from its source) have in common: a pool with a square root price in Q64.64, positions owned
// through an NFT (the mint), ticks in arrays of fixed width, fees and up to three rewards per unit of liquidity.
// The app reads both into these shapes; whirlpool.ts and raydium-clmm.ts know the programs' own layouts.
import { earnedSince, growthInside } from './clmm-math.ts';

export type ClmmDex = 'orca' | 'raydium' | 'byreal' | 'pancake';

export interface ClmmReward {
  /** Slot of the reward in the pool (0…2). */
  index: number;
  mint: string;
  vault: string;
  /** Growth per unit of liquidity (Q64.64) at the last update of the pool. */
  growthGlobal: bigint;
  emissionsPerSecondX64: bigint;
  /** Unix seconds of the last update of `growthGlobal`. */
  updatedAt: bigint;
  /** Unix seconds after which nothing is emitted any more (Raydium). */
  endsAt?: bigint;
}

export interface ClmmPool {
  dex: ClmmDex;
  address: string;
  /** Token A of Orca, token 0 of Raydium. */
  mintA: string;
  mintB: string;
  vaultA: string;
  vaultB: string;
  tickSpacing: number;
  /** Swap fee in millionths (3000 = 0.3 %); that of Raydium's kind comes from the pool's config, unless Byreal's pool has one of its own. */
  feeRate?: number;
  /** Byreal: the fee moves with the market and the size of a trade, `feeRate` is only the part that stays (SOL/USDC: 0.0001 %). */
  movingFee?: true;
  liquidity: bigint;
  sqrtPrice: bigint;
  tickCurrent: number;
  feeGrowthGlobalA: bigint;
  feeGrowthGlobalB: bigint;
  /** Rewards with a mint (empty slots left out). */
  rewards: ClmmReward[];
  /** Raydium: decimals kept in the pool; Orca: read from the mints. */
  decimalsA?: number;
  decimalsB?: number;
  /** Raydium: the config holding the fee; Orca: the WhirlpoolsConfig. */
  config: string;
  /** Raydium: the observation account the pool writes to. */
  observation?: string;
  /** Raydium: actions switched off for the pool, one bit each (see `raydiumAllows`). */
  status?: number;
}

export interface ClmmPosition {
  dex: ClmmDex;
  /** The position account (PDA of the mint). */
  address: string;
  /** Mint of the NFT that owns the position. */
  mint: string;
  pool: string;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  feeCheckpointA: bigint;
  feeCheckpointB: bigint;
  feeOwedA: bigint;
  feeOwedB: bigint;
  /** Per reward slot of the pool. */
  rewards: { checkpoint: bigint; owed: bigint }[];
}

/** What a tick keeps about the growth below or above it. */
export interface TickGrowth {
  feeOutsideA: bigint;
  feeOutsideB: bigint;
  rewardsOutside: bigint[];
}

const U128 = 1n << 128n;

/** Reward growth of the pool brought forward to `now` (the pool updates it only when someone uses it). */
export function rewardGrowthNow(pool: ClmmPool, reward: ClmmReward, now: bigint): bigint {
  const until = reward.endsAt !== undefined && reward.endsAt < now ? reward.endsAt : now;
  if (pool.liquidity === 0n || until <= reward.updatedAt) return reward.growthGlobal;
  const added = (reward.emissionsPerSecondX64 * (until - reward.updatedAt)) / pool.liquidity;
  return (reward.growthGlobal + added) % U128;
}

/**
 * Fees and rewards a position could collect now: what it is owed plus what it earned since its checkpoint, from the
 * pool's global growth and the growth outside its two ticks (read from the tick arrays).
 */
export function pendingEarnings(
  pool: ClmmPool,
  position: ClmmPosition,
  lower: TickGrowth,
  upper: TickGrowth,
  nowSeconds: bigint,
): { feeA: bigint; feeB: bigint; rewards: { mint: string; amount: bigint }[] } {
  const inside = (global: bigint, below: bigint, above: bigint) =>
    growthInside(pool.tickCurrent, position.tickLower, position.tickUpper, global, below, above);
  const feeA = position.feeOwedA + earnedSince(position.liquidity, inside(pool.feeGrowthGlobalA, lower.feeOutsideA, upper.feeOutsideA), position.feeCheckpointA);
  const feeB = position.feeOwedB + earnedSince(position.liquidity, inside(pool.feeGrowthGlobalB, lower.feeOutsideB, upper.feeOutsideB), position.feeCheckpointB);
  const rewards = pool.rewards.map((reward) => {
    const slot = position.rewards[reward.index] ?? { checkpoint: 0n, owed: 0n };
    const growth = rewardGrowthNow(pool, reward, nowSeconds);
    const earned = earnedSince(position.liquidity, inside(growth, lower.rewardsOutside[reward.index] ?? 0n, upper.rewardsOutside[reward.index] ?? 0n), slot.checkpoint);
    return { mint: reward.mint, amount: slot.owed + earned };
  });
  return { feeA, feeB, rewards };
}
