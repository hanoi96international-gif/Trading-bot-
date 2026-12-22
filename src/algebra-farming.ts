// Eternal farming of Algebra Integral (Blackhole CLMM, Thena Integral): what "staked" means on these DEXes. The
// position stays in the wallet; the position manager marks it as farmed (tokenFarmedIn) and reports every change of
// its liquidity to the farming center, which leaves and enters the farm again with the new liquidity (rewards earned
// so far are booked to the owner at the eternal farming). The farming center enters and leaves farms (owner or
// approved), collects the rewards of a position and pays booked rewards out (claimReward, amount 0 = all), and it is
// a multicall: leaving or collecting and paying out go in one transaction. A farm (incentive) is keyed by reward
// token, bonus reward token, pool and nonce; the pool's plugin names its active farm (the virtual pool). Blackhole's
// eternal farming tells the key of a pool; Thena's does not, there the nonces are tried (keccak of the key = the
// incentive id) until the incentive of the active virtual pool comes up. Swap fees of these pools go to the voters
// (community fee 100 %): unfarmed positions earn nothing.
import { AbiCoder, Contract, type Provider, ZeroAddress, getAddress, keccak256 } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import {
  ETERNAL_FARMING_ABI,
  FARMING_CENTER_ABI,
  FARMING_PLUGIN_ABI,
  INTEGRAL_POOL_ABI,
  INTEGRAL_POSITION_MANAGER_ABI,
  POOL_INCENTIVE_KEY_ABI,
  VIRTUAL_POOL_ABI,
} from './abis.ts';
import { isDefinite } from './apr.ts';

export interface IncentiveKey {
  rewardToken: string;
  bonusRewardToken: string;
  pool: string;
  nonce: bigint;
}

/** An active farm of a pool. */
export interface Farm {
  key: IncentiveKey;
  /** keccak256 of the key: the id of the incentive. */
  id: string;
  virtualPool: string;
  /** Narrower positions cannot enter (ticks). */
  minimalPositionWidth: number;
}

/** What a farm pays per second and the farmed liquidity at the current tick (raw units). */
export interface FarmRates {
  /** Reward token per second (the bonus added when it is the same token). */
  rewardPerSecond: bigint;
  /** Bonus token per second when it is another token. */
  bonusPerSecond: bigint;
  /** The farm has nothing left to pay out (reserve 0): its rate earns nothing. */
  empty: boolean;
  liquidity: bigint;
}

const npmIface = lazyInterface(INTEGRAL_POSITION_MANAGER_ABI);
const centerIface = lazyInterface(FARMING_CENTER_ABI);
const coder = AbiCoder.defaultAbiCoder();

/** The id of an incentive (IncentiveId.compute of Algebra: keccak256(abi.encode(key))). */
export function incentiveId(key: IncentiveKey): string {
  return keccak256(
    coder.encode(['address', 'address', 'address', 'uint256'], [key.rewardToken, key.bonusRewardToken, key.pool, key.nonce]),
  );
}

function keyTuple(key: IncentiveKey): [string, string, string, bigint] {
  return [key.rewardToken, key.bonusRewardToken, key.pool, key.nonce];
}

function toKey(result: { rewardToken: string; bonusRewardToken: string; pool: string; nonce: bigint }): IncentiveKey {
  return {
    rewardToken: getAddress(result.rewardToken),
    bonusRewardToken: getAddress(result.bonusRewardToken),
    pool: getAddress(result.pool),
    nonce: BigInt(result.nonce),
  };
}

/**
 * The pool gives all swap fees to the voters (community fee 100 %, Algebra's denominator is 1000): positions earn
 * only in the farm.
 */
export async function feesToVoters(pool: string, provider: Provider): Promise<boolean> {
  const state = (await new Contract(pool, INTEGRAL_POOL_ABI, provider).globalState()) as { communityFee: bigint };
  return Number(state.communityFee) >= 1000;
}

/** Calldata at the position manager: lets the farming center farm the position (the owner sends it). */
export function approveForFarmingData(tokenId: bigint, center: string): string {
  return npmIface.encodeFunctionData('approveForFarming', [tokenId, true, center]);
}

/** Calldata at the farming center: the position enters the farm of this key. */
export function enterFarmingData(key: IncentiveKey, tokenId: bigint): string {
  return centerIface.encodeFunctionData('enterFarming', [keyTuple(key), tokenId]);
}

/** The reward tokens to pay out: the main one, and the bonus when it is another token and wanted. */
export function claimTokens(key: IncentiveKey, bonus: boolean): string[] {
  return bonus && key.bonusRewardToken !== key.rewardToken && key.bonusRewardToken !== ZeroAddress
    ? [key.rewardToken, key.bonusRewardToken]
    : [key.rewardToken];
}

/** How long the active farm of a pool is kept before it is asked again (a farm may end or be replaced). */
const FARM_MAX_AGE_MS = 10 * 60_000;

export class AlgebraFarming {
  private readonly npm: Contract;
  private readonly centerContract: Contract;
  private readonly eternal: Contract;
  /** Active farm per pool (undefined: none), with the time it was read. */
  private readonly farms = new Map<string, { at: number; farm: Promise<Farm | undefined> }>();
  /** Keys found by trying the nonces, per virtual pool (fixed for a farm). */
  private readonly foundKeys = new Map<string, IncentiveKey>();

  private constructor(
    readonly positionManager: string,
    /** The farming center: enters and leaves farms, pays the rewards. */
    readonly center: string,
    readonly eternalFarming: string,
    private readonly provider: Provider,
    /** Reward and bonus token of the farms, to try the nonces with (Thena). */
    private readonly tokens: { reward?: string; bonus?: string },
    private readonly now: () => number,
  ) {
    this.npm = new Contract(positionManager, INTEGRAL_POSITION_MANAGER_ABI, provider);
    this.centerContract = new Contract(center, FARMING_CENTER_ABI, provider);
    this.eternal = new Contract(eternalFarming, ETERNAL_FARMING_ABI, provider);
  }

  /** The farming of a position manager; undefined if it has none (farming center 0). */
  static async connect(
    positionManager: string,
    provider: Provider,
    tokens: { reward?: string; bonus?: string } = {},
    now: () => number = () => Date.now(),
  ): Promise<AlgebraFarming | undefined> {
    const center = getAddress(await new Contract(positionManager, INTEGRAL_POSITION_MANAGER_ABI, provider).farmingCenter());
    if (center === ZeroAddress) return undefined;
    const eternal = getAddress(await new Contract(center, FARMING_CENTER_ABI, provider).eternalFarming());
    return new AlgebraFarming(getAddress(positionManager), center, eternal, provider, tokens, now);
  }

  /** The position is in a farm of this farming center. */
  async isFarmed(tokenId: bigint, blockTag: number | 'latest' = 'latest'): Promise<boolean> {
    return getAddress(await this.npm.tokenFarmedIn(tokenId, { blockTag })) === this.center;
  }

  /** The key of the farm a position is in (undefined: not farmed here). */
  async farmedKey(tokenId: bigint, blockTag: number | 'latest' = 'latest'): Promise<IncentiveKey | undefined> {
    const id = (await this.centerContract.deposits(tokenId, { blockTag })) as string;
    if (BigInt(id) === 0n) return undefined;
    return toKey(await this.centerContract.incentiveKeys(id, { blockTag }));
  }

  /** The active farm of a pool (undefined: none); kept a few minutes. A failed read is asked again next time. */
  activeFarm(pool: string): Promise<Farm | undefined> {
    const address = getAddress(pool);
    const cached = this.farms.get(address);
    if (cached && this.now() - cached.at < FARM_MAX_AGE_MS) return cached.farm;
    const farm = this.readFarm(address);
    this.farms.set(address, { at: this.now(), farm });
    farm.catch(() => this.farms.delete(address));
    return farm;
  }

  /** Forgets the farm of a pool (after entering it failed: it may have ended). */
  forget(pool: string): void {
    this.farms.delete(getAddress(pool));
  }

  private async readFarm(pool: string): Promise<Farm | undefined> {
    const plugin = getAddress(await new Contract(pool, INTEGRAL_POOL_ABI, this.provider).plugin());
    if (plugin === ZeroAddress) return undefined;
    let virtualPool: string;
    try {
      virtualPool = getAddress(await new Contract(plugin, FARMING_PLUGIN_ABI, this.provider).incentive());
    } catch (error) {
      // a plugin without farming
      if (isDefinite(error)) return undefined;
      throw error;
    }
    if (virtualPool === ZeroAddress) return undefined;
    const key = await this.keyOf(pool, virtualPool);
    if (!key) return undefined;
    const id = incentiveId(key);
    const incentive = await this.eternal.incentives(id);
    if (incentive.deactivated || getAddress(incentive.virtualPoolAddress) !== virtualPool) return undefined;
    return { key, id, virtualPool, minimalPositionWidth: Number(incentive.minimalPositionWidth) };
  }

  /** The key of the farm with this virtual pool: from the eternal farming (Blackhole), else by trying the nonces. */
  private async keyOf(pool: string, virtualPool: string): Promise<IncentiveKey | undefined> {
    const known = this.foundKeys.get(virtualPool);
    if (known) return known;
    try {
      const key = toKey(await new Contract(this.eternalFarming, POOL_INCENTIVE_KEY_ABI, this.provider).incentiveKeys(pool));
      if (key.pool === pool) {
        const incentive = await this.eternal.incentives(incentiveId(key));
        if (getAddress(incentive.virtualPoolAddress) === virtualPool) {
          this.foundKeys.set(virtualPool, key);
          return key;
        }
      }
    } catch (error) {
      // Thena's eternal farming has no key per pool
      if (!isDefinite(error)) throw error;
    }
    const { reward, bonus } = this.tokens;
    if (!reward) return undefined;
    const count = Number(await this.eternal.numOfIncentives());
    // the usual bonus token first, then the reward token itself and none; per bonus token all nonces at once, newest
    // first, at most 100 at a time (the provider bundles them)
    const bonuses = [...new Set([bonus ?? reward, reward, ZeroAddress].map((token) => getAddress(token)))];
    for (const bonusToken of bonuses) {
      for (let start = 0; start < count; start += 100) {
        const part = Array.from({ length: Math.min(100, count - start) }, (_, i) => ({
          rewardToken: getAddress(reward),
          bonusRewardToken: bonusToken,
          pool,
          nonce: BigInt(count - 1 - start - i),
        }));
        const incentives = await Promise.all(part.map((key) => this.eternal.incentives(incentiveId(key))));
        const index = incentives.findIndex((incentive) => getAddress(incentive.virtualPoolAddress) === virtualPool);
        if (index >= 0) {
          this.foundKeys.set(virtualPool, part[index]!);
          return part[index];
        }
      }
    }
    return undefined;
  }

  /**
   * Rewards of a farmed position: earned in the farm since it was last collected, plus what is booked to the owner and
   * not paid out yet (booked on every change of the liquidity; the owner's balance, for all of its positions).
   */
  async earned(key: IncentiveKey, tokenId: bigint, owner: string): Promise<{ reward: bigint; bonus: bigint }> {
    const tokens = claimTokens(key, true);
    const [info, ...booked] = await Promise.all([
      this.eternal.getRewardInfo(keyTuple(key), tokenId) as Promise<{ reward: bigint; bonusReward: bigint }>,
      ...tokens.map((token) => this.eternal.rewards(owner, token) as Promise<bigint>),
    ]);
    const sameToken = tokens.length === 1;
    return {
      reward: info.reward + (sameToken && key.bonusRewardToken === key.rewardToken ? info.bonusReward : 0n) + booked[0]!,
      bonus: sameToken ? 0n : info.bonusReward + booked[1]!,
    };
  }

  /** Reward rates and farmed liquidity of a farm (for the APR). */
  async rates(farm: Farm): Promise<FarmRates> {
    const virtualPool = new Contract(farm.virtualPool, VIRTUAL_POOL_ABI, this.provider);
    const [rates, reserves, liquidity] = await Promise.all([
      virtualPool.rewardRates() as Promise<{ rate0: bigint; rate1: bigint }>,
      virtualPool.rewardReserves() as Promise<{ reserve0: bigint; reserve1: bigint }>,
      virtualPool.currentLiquidity() as Promise<bigint>,
    ]);
    const same = farm.key.bonusRewardToken === farm.key.rewardToken;
    return {
      rewardPerSecond: rates.rate0 + (same ? rates.rate1 : 0n),
      bonusPerSecond: same ? 0n : rates.rate1,
      empty: reserves.reserve0 === 0n && (!same || reserves.reserve1 === 0n),
      liquidity,
    };
  }

  /** The farming center may enter the farm for the position (set by the owner at the position manager). */
  async approvedForFarming(tokenId: bigint, blockTag: number | 'latest' = 'latest'): Promise<boolean> {
    return getAddress(await this.npm.farmingApprovals(tokenId, { blockTag })) === this.center;
  }

  /** Calldata at the position manager: lets the farming center farm the position. */
  approveData(tokenId: bigint): string {
    return approveForFarmingData(tokenId, this.center);
  }

  /** Calldata at the farming center: enters the farm. */
  enterData(key: IncentiveKey, tokenId: bigint): string {
    return enterFarmingData(key, tokenId);
  }

  /** Calldata at the farming center: leaves the farm and pays all booked rewards in these tokens to `to`. */
  exitData(key: IncentiveKey, tokenId: bigint, to: string, tokens: string[]): string {
    return centerIface.encodeFunctionData('multicall', [
      [
        centerIface.encodeFunctionData('exitFarming', [keyTuple(key), tokenId]),
        ...tokens.map((token) => centerIface.encodeFunctionData('claimReward', [token, to, 0n])),
      ],
    ]);
  }

  /** Calldata at the farming center: collects the rewards of the position (it stays in the farm) and pays them out. */
  collectData(key: IncentiveKey, tokenId: bigint, to: string, tokens: string[]): string {
    return centerIface.encodeFunctionData('multicall', [
      [
        centerIface.encodeFunctionData('collectRewards', [keyTuple(key), tokenId]),
        ...tokens.map((token) => centerIface.encodeFunctionData('claimReward', [token, to, 0n])),
      ],
    ]);
  }
}
