// PancakeSwap V3 farms: the MasterChef V3 pays CAKE to positions whose NFT lies in it. Staking is a plain
// safeTransferFrom of the NFT to the MasterChef (onERC721Received books it for the sender); withdraw gives the NFT and
// the CAKE back, harvest pays the CAKE only. While farmed, the owner works through the MasterChef: it has the
// position manager's increaseLiquidity, decreaseLiquidity, collect and multicall with the same parameters (only the
// position's user may decrease and collect). A farmed position keeps earning its swap fees; there is no minimum stake
// time. Source: pancake-v3-contracts, projects/masterchef-v3/contracts/MasterChefV3.sol.
import { Contract, type Provider, ZeroAddress, getAddress } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import { FeeGrowthReader, type GaugeRatesReader, type PoolRates } from './apr.ts';
import { contractNotYet } from './chain.ts';
import { PANCAKE_MASTERCHEFS } from './dexes.ts';

export const MASTERCHEF_V3_ABI = [
  'function CAKE() view returns (address)',
  'function nonfungiblePositionManager() view returns (address)',
  'function balanceOf(address owner) view returns (uint256)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
  'function userPositionInfos(uint256 tokenId) view returns (uint128 liquidity, uint128 boostLiquidity, int24 tickLower, int24 tickUpper, uint256 rewardGrowthInside, uint256 reward, address user, uint256 pid, uint256 boostMultiplier)',
  'function v3PoolAddressPid(address pool) view returns (uint256)',
  'function poolInfo(uint256 pid) view returns (uint256 allocPoint, address v3Pool, address token0, address token1, uint24 fee, uint256 totalLiquidity, uint256 totalBoostLiquidity)',
  'function getLatestPeriodInfo(address pool) view returns (uint256 cakePerSecond, uint256 endTime)',
  'function pendingCake(uint256 tokenId) view returns (uint256)',
  'function harvest(uint256 tokenId, address to) returns (uint256)',
  'function withdraw(uint256 tokenId, address to) returns (uint256)',
  'function increaseLiquidity((uint256 tokenId, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) returns (uint256 amount0, uint256 amount1)',
  'function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) returns (uint256 amount0, uint256 amount1)',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
] as const;

/** The liquidity mining pool next to every farmed V3 pool: the farmed (boosted) liquidity at the current tick. */
export const LM_POOL_ABI = [
  'function lmLiquidity() view returns (uint128)',
  'function masterChef() view returns (address)',
] as const;

/** A PancakeSwap V3 pool knows its liquidity mining pool (ZeroAddress: never farmed). */
export const PANCAKE_POOL_LM_ABI = ['function lmPool() view returns (address)'] as const;

const SAFE_TRANSFER_ABI = ['function safeTransferFrom(address from, address to, uint256 tokenId)'] as const;

/** cakePerSecond of getLatestPeriodInfo carries 12 more decimals (PRECISION). */
export const CAKE_RATE_PRECISION = 10n ** 12n;
/** A farm's pid and allocation points are read again after this long (the owner sets them). */
const FARM_MAX_AGE_MS = 10 * 60_000;
const MAX_UINT128 = (1n << 128n) - 1n;

const chefIface = lazyInterface(MASTERCHEF_V3_ABI);
const transferIface = lazyInterface(SAFE_TRANSFER_ABI);

/** The MasterChefs the app trusts (any chain): a pool's lmPool may name another, that one is ignored. */
export const KNOWN_MASTERCHEFS: ReadonlySet<string> = new Set(Object.values(PANCAKE_MASTERCHEFS).map(({ masterChef }) => getAddress(masterChef)));

export interface ChefFarm {
  pid: bigint;
  allocPoint: bigint;
}

export interface ChefRates {
  /** CAKE (smallest unit) per second the pool's farm pays now; 0 after the end of the period. */
  cakePerSecond: number;
  /** Farmed (boosted) liquidity at the current tick. */
  lmLiquidity: bigint;
}

/** Calldata at the position manager that farms a position: the NFT goes to the MasterChef. */
export function stakeData(owner: string, masterChef: string, tokenId: bigint): string {
  return transferIface.encodeFunctionData('safeTransferFrom', [owner, masterChef, tokenId]);
}

/** Calldata at the MasterChef: the NFT and its CAKE go back to `to`. */
export function withdrawData(tokenId: bigint, to: string): string {
  return chefIface.encodeFunctionData('withdraw', [tokenId, to]);
}

/** Calldata at the MasterChef: CAKE of the position to `to`, the position stays farmed. */
export function harvestData(tokenId: bigint, to: string): string {
  return chefIface.encodeFunctionData('harvest', [tokenId, to]);
}

/** Calldata at the MasterChef: the swap fees of a farmed position to `to`. */
export function collectData(tokenId: bigint, to: string): string {
  return chefIface.encodeFunctionData('collect', [{ tokenId, recipient: to, amount0Max: MAX_UINT128, amount1Max: MAX_UINT128 }]);
}

/** Calldata at the MasterChef: CAKE and the swap fees in one transaction, the position stays farmed. */
export function harvestAndCollectData(tokenId: bigint, to: string): string {
  return chefIface.encodeFunctionData('multicall', [[harvestData(tokenId, to), collectData(tokenId, to)]]);
}

/** The MasterChef a pool's farm belongs to, if the app knows it (ZeroAddress: no farm, or one it does not trust). */
export async function masterChefOfPool(pool: string, provider: Provider): Promise<string> {
  const lmPool = getAddress(await new Contract(pool, PANCAKE_POOL_LM_ABI, provider).lmPool().catch(() => ZeroAddress));
  if (lmPool === ZeroAddress) return ZeroAddress;
  const chef = getAddress(await new Contract(lmPool, LM_POOL_ABI, provider).masterChef());
  return KNOWN_MASTERCHEFS.has(chef) ? chef : ZeroAddress;
}

/**
 * The farm of a pool, as the DEX adapter reports a gauge: the MasterChef if the pool has allocation points (CAKE to
 * earn), else ZeroAddress. Pools without allocation points still take positions, but pay nothing.
 */
export async function chefGaugeOf(pool: string, provider: Provider): Promise<string> {
  const chef = await masterChefOfPool(pool, provider);
  if (chef === ZeroAddress) return ZeroAddress;
  const farm = await readFarm(new Contract(chef, MASTERCHEF_V3_ABI, provider), pool);
  return farm.pid > 0n && farm.allocPoint > 0n ? chef : ZeroAddress;
}

async function readFarm(chef: Contract, pool: string): Promise<ChefFarm> {
  const pid: bigint = await chef.v3PoolAddressPid(pool);
  if (pid === 0n) return { pid, allocPoint: 0n };
  const info = await chef.poolInfo(pid);
  // the pid of a pool never changes; a wrong pool would be a broken MasterChef
  if (getAddress(info.v3Pool) !== getAddress(pool)) return { pid: 0n, allocPoint: 0n };
  return { pid, allocPoint: info.allocPoint as bigint };
}

/**
 * Ids of the positions `owner` has farmed in the MasterChef at `address` (none where it has no code: a test chain).
 * `chain`: the name of the chain it is known to be on, so a node without it is at fault (thrown).
 */
export async function farmedPositions(address: string, provider: Provider, owner: string, chain?: string): Promise<bigint[]> {
  if ((await provider.getCode(address)) === '0x') {
    if (chain) throw contractNotYet(chain, 'den MasterChef von PancakeSwap');
    return [];
  }
  return new MasterChef(address, provider).positionsOf(owner);
}

/** The MasterChef V3 of one chain, as the bot reads and calls it. */
export class MasterChef {
  readonly address: string;
  private readonly contract: Contract;
  private readonly farms = new Map<string, { at: number; farm: Promise<ChefFarm> }>();

  constructor(
    address: string,
    private readonly provider: Provider,
    private readonly clock: () => number = () => Date.now(),
  ) {
    this.address = getAddress(address);
    this.contract = new Contract(this.address, MASTERCHEF_V3_ABI, provider);
  }

  /** The MasterChef of a chain if the position manager there is the one it farms for (undefined: none). */
  static async connect(chainId: string, positionManager: string, provider: Provider, address?: string): Promise<MasterChef | undefined> {
    const known = address ?? PANCAKE_MASTERCHEFS[chainId]?.masterChef;
    if (!known) return undefined;
    const chef = new MasterChef(known, provider);
    const npm = getAddress(await chef.contract.nonfungiblePositionManager());
    return npm === getAddress(positionManager) ? chef : undefined;
  }

  /** The wallet a farmed position belongs to (ZeroAddress: not in this MasterChef). */
  async userOf(tokenId: bigint, blockTag?: number | 'latest'): Promise<string> {
    const info = await this.contract.userPositionInfos(tokenId, blockTag === undefined ? {} : { blockTag });
    return getAddress(info.user);
  }

  /** CAKE the position would get now (harvest or withdraw). */
  async pendingCake(tokenId: bigint): Promise<bigint> {
    return this.contract.pendingCake(tokenId);
  }

  /** The pool's farm (pid 0: none); kept FARM_MAX_AGE_MS, a failed read is asked again. */
  farmOf(pool: string): Promise<ChefFarm> {
    const key = getAddress(pool);
    const known = this.farms.get(key);
    if (known && this.clock() - known.at < FARM_MAX_AGE_MS) return known.farm;
    const farm = readFarm(this.contract, key);
    this.farms.set(key, { at: this.clock(), farm });
    farm.catch(() => this.farms.delete(key));
    return farm;
  }

  /** True if the pool's farm pays CAKE (allocation points above 0). */
  async active(pool: string): Promise<boolean> {
    const farm = await this.farmOf(pool);
    return farm.pid > 0n && farm.allocPoint > 0n;
  }

  /** What the pool's farm pays now and to how much farmed liquidity at the current tick. */
  async rates(pool: string): Promise<ChefRates> {
    const lmPool = getAddress(await new Contract(pool, PANCAKE_POOL_LM_ABI, this.provider).lmPool());
    const [period, lmLiquidity] = await Promise.all([
      this.contract.getLatestPeriodInfo(pool) as Promise<[bigint, bigint]>,
      lmPool === ZeroAddress ? Promise.resolve(0n) : (new Contract(lmPool, LM_POOL_ABI, this.provider).lmLiquidity() as Promise<bigint>),
    ]);
    const [perSecond, endTime] = period;
    // the liquidity mining pool pays only until the end of the current period (it is renewed every day)
    const running = Number(endTime) * 1000 > this.clock();
    return { cakePerSecond: running ? Number(perSecond) / Number(CAKE_RATE_PRECISION) : 0, lmLiquidity };
  }

  /** Ids of the positions `owner` has in the MasterChef. */
  async positionsOf(owner: string): Promise<bigint[]> {
    const count = Number(await this.contract.balanceOf(owner));
    return Promise.all(Array.from({ length: count }, (_, index) => this.contract.tokenOfOwnerByIndex(owner, index) as Promise<bigint>));
  }

  /** The MasterChef as a contract with the position manager's functions it has too (static calls of a farmed position). */
  asPositionManager(): Contract {
    return this.contract;
  }
}

/**
 * APR rates of a PancakeSwap V3 pool with a CAKE farm: fees measured from the pool's fee growth (all active
 * liquidity earns them, farmed or not), CAKE per second of the farm over the farmed liquidity at the current tick. A
 * position farmed without a veCAKE boost counts once; a boosted one (up to 2×) gets more than shown.
 */
export class ChefRatesReader implements GaugeRatesReader {
  private readonly feeGrowth: FeeGrowthReader;

  constructor(
    private readonly chef: MasterChef,
    provider: Provider,
    clock: () => number = () => Date.now(),
  ) {
    this.feeGrowth = new FeeGrowthReader(provider, clock);
  }

  async rates(poolAddress: string, gaugeAddress: string): Promise<PoolRates> {
    const [fees, farm] = await Promise.all([
      this.feeGrowth.rates(poolAddress),
      gaugeAddress === ZeroAddress ? Promise.resolve(undefined) : this.chef.rates(poolAddress),
    ]);
    if (!farm) return fees;
    return { ...fees, stakedLiquidity: Number(farm.lmLiquidity), emissionsPerSecond: farm.cakePerSecond };
  }
}
