// Rewards of a staked Aero position before the gauge's early-unstake penalty, and when waiting out the minimum
// stake time pays off.
//
// Aero's CLGauge pays the emissions a position earned since staking only after its minimum stake time
// (effectivePenaltyConfig: minStakeBlocks, penaltyRate in millionths). Unstaking earlier forfeits penaltyRate of
// them, and earned() already takes that share off: with a penalty of 100 % it says 0 for the whole window (on Base
// 1500 blocks, about 50 minutes, for some gauges). grossRewards reads the same pieces earned() reads and computes
// the amount without the penalty, the way CLGauge.earned and _earned do (Solidity 0.7: the growth wraps).
import { Contract, type Provider, ZeroAddress } from 'ethers';
import { GAUGE_ABI, GAUGE_FACTORY_ABI, LEAF_VOTER_ABI, POOL_ABI } from './abis.ts';

const Q128 = 1n << 128n;
const MOD = 1n << 256n;
const MAX_PIPS = 1_000_000n;

/** The pool's reward growth with the emissions the voter holds for the gauge but has not settled into the pool. */
export function projectedRewardGrowth(global: bigint, stakedLiquidity: bigint, projectedShare: bigint, lastShare: bigint): bigint {
  if (stakedLiquidity === 0n || projectedShare <= lastShare) return global;
  return (global + ((projectedShare - lastShare) * Q128) / stakedLiquidity) % MOD;
}

/** Emissions of a position from its reward growth inside now and at its checkpoint (the difference wraps). */
export function accruedReward(insideNow: bigint, insideThen: bigint, liquidity: bigint): bigint {
  return ((((insideNow - insideThen) % MOD) + MOD) % MOD) * liquidity / Q128;
}

/** What is left of a reward after the referral share the gauge takes off (none without a referral). */
export function afterReferral(reward: bigint, referral: string, share: bigint): bigint {
  if (share === 0n || referral === ZeroAddress) return reward;
  return reward - (reward * share) / MAX_PIPS;
}

export interface StakedPosition {
  gauge: string;
  pool: string;
  tokenId: bigint;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
}

/**
 * Emissions the position earned since its last checkpoint (staking or claiming), after the referral share and
 * before the early-unstake penalty: what the gauge pays once the minimum stake time is over. The voter and the
 * gauge factory are the gauge's own (voter(), gaugeFactory()).
 */
export async function grossRewards(
  provider: Provider,
  position: StakedPosition,
  voter: string,
  gaugeFactory: string,
): Promise<bigint> {
  const gauge = new Contract(position.gauge, GAUGE_ABI, provider);
  const pool = new Contract(position.pool, POOL_ABI, provider);
  // one round: simple calls without a sender, the app sends them as one Multicall3 request
  const [lastShare, insideThen, global, stakedLiquidity, projectedShare, referral] = await Promise.all([
    gauge.lastCumulativeRewardShare() as Promise<bigint>,
    gauge.rewardGrowthInside(position.tokenId) as Promise<bigint>,
    pool.rewardGrowthGlobalX128() as Promise<bigint>,
    pool.stakedLiquidity() as Promise<bigint>,
    new Contract(voter, LEAF_VOTER_ABI, provider).projectedCumulativeRewardShare(position.gauge) as Promise<bigint>,
    new Contract(gaugeFactory, GAUGE_FACTORY_ABI, provider).referralConfig(position.gauge) as Promise<[string, bigint]>,
  ]);
  const growth = projectedRewardGrowth(
    BigInt(global),
    BigInt(stakedLiquidity),
    BigInt(projectedShare),
    BigInt(lastShare),
  );
  const insideNow: bigint = await pool.getRewardGrowthInside(position.tickLower, position.tickUpper, growth);
  return afterReferral(accruedReward(BigInt(insideNow), BigInt(insideThen), position.liquidity), referral[0], BigInt(referral[1]));
}

/** Seconds a rebalance takes from its start to the new position staked (for the estimate below). */
export const REBALANCE_SECONDS = 120;
/** Earlier positions the estimate looks at (newest first). */
export const PENALTY_SAMPLES = 8;

/**
 * Whether to wait for the end of the minimum stake time before a rebalance (the position is out of range).
 *
 * Rebalancing now forfeits what the position earned since staking (about `earning` seconds in range). Waiting
 * delays everything after it by `left` seconds: it costs `left` seconds of what positions bring in the long run.
 * That is less than a full rate: a new position starts its own minimum stake time, and one that leaves its range
 * after X seconds in it earns X in a cycle of at least the whole window. `samples` are the seconds earlier
 * positions stayed in range; the current one and one position that lasts the whole window (so that a single
 * early exit does not decide alone) count as well. `delay` is how long a position stays out of range before the
 * rebalance starts plus the rebalance itself.
 *
 * Before 1.11.2 the rule was `earning >= left` (a full rate): with a narrow range in a volatile pool every new
 * position left its range inside its own window too, and its rewards were forfeited again and again.
 */
export function penaltyWaitPaysOff(input: {
  earning: number;
  left: number;
  window: number;
  delay: number;
  samples: number[];
}): { worth: boolean; share: number } {
  const { earning, left, window, delay } = input;
  if (!(earning > 0)) return { worth: false, share: 1 };
  const all = [...input.samples.filter((x) => Number.isFinite(x) && x >= 0), earning, window];
  let inRange = 0;
  let cycle = 0;
  for (const x of all) {
    inRange += x;
    cycle += Math.max(x + delay, window, 1);
  }
  const share = Math.min(1, inRange / cycle);
  return { worth: earning >= share * left, share };
}
