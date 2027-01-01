// What differs between the DEXes the bot manages positions on. Aero (Metadex Slipstream) and Uniswap V3 share the
// concentrated-liquidity design (Slipstream is a fork of Uniswap V3): positions, ticks, liquidity, decrease /
// collect / increase are the same. Different are the key of a pool (tick spacing or fee), the mint parameters,
// router and quoter, and the gauges (only Aero pools have one).
import { Contract, type Provider, type Result, ZeroAddress, getAddress } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import {
  ALGEBRA_FACTORY_ABI,
  ALGEBRA_POOL_ABI,
  ALGEBRA_POSITION_MANAGER_ABI,
  ALGEBRA_QUOTER_ABI,
  ALGEBRA_ROUTER_ABI,
  COMMON_POOL_ABI,
  FACTORY_ABI,
  INTEGRAL_FACTORY_ABI,
  INTEGRAL_POOL_ABI,
  INTEGRAL_POSITION_MANAGER_ABI,
  INTEGRAL_QUOTER_ABI,
  NEST_QUOTER_ABI,
  INTEGRAL_ROUTER_ABI,
  PANCAKE_FEE_TIERS,
  PANCAKE_ROUTER_ABI,
  PHARAOH_DEPLOYER_ABI,
  PHARAOH_FACTORY_ABI,
  PHARAOH_GAUGE_ABI,
  PHARAOH_POSITION_MANAGER_ABI,
  PHARAOH_QUOTER_ABI,
  PHARAOH_ROUTER_ABI,
  PHARAOH_TICK_SPACINGS,
  PHARAOH_VOTER_ABI,
  POOL_ABI,
  POSITION_MANAGER_ABI,
  QUOTER_ABI,
  ROUTER_ABI,
  SLIPSTREAM_QUOTER_ABI,
  UNISWAP_FACTORY_ABI,
  UNISWAP_FEE_TIERS,
  UNISWAP_POSITION_MANAGER_ABI,
  UNISWAP_QUOTER_ABI,
  UNISWAP_ROUTER_ABI,
  UNIVERSAL_ROUTER_ABI,
  V4_POSITION_MANAGER_ABI,
  V4_QUOTER_ABI,
} from './abis.ts';
import { type RawCaller, SWAP_QUOTER_ADDRESS, quoteWithCode } from './swap-quoter.ts';
import { isDefinite } from './apr.ts';
import { chefGaugeOf } from './masterchef.ts';
import { type DexId, FEE_POOL_KEY } from './dexes.ts';
import { marginalPriceAfter, MARGINAL_PART, priceAfter } from './uniswap-v4.ts';

export interface MintInput {
  token0: string;
  token1: string;
  /** Tick spacing (Aero) or fee (Uniswap): PoolMeta.key. */
  key: number;
  tickLower: number;
  tickUpper: number;
  amount0Desired: bigint;
  amount1Desired: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  recipient: string;
  deadline: bigint;
}

export interface SwapInput {
  tokenIn: string;
  tokenOut: string;
  /** Tick spacing (Aero) or fee (Uniswap) of the pool to swap in. */
  key: number;
  recipient: string;
  deadline: bigint;
  amountIn: bigint;
  amountOutMinimum: bigint;
}

export interface QuoteInput {
  pool: string;
  tokenIn: string;
  tokenOut: string;
  key: number;
  amountIn: bigint;
}

/** Where a read of the past asks: at that block. */
export interface AtBlock {
  blockTag?: number;
}

/** The view functions of a V3-style pool the bot reads (Algebra's are mapped onto these names). */
export interface PoolContract {
  slot0(): Promise<{ sqrtPriceX96: bigint; tick: bigint }>;
  /** Fee of a swap in millionths (Algebra: the current dynamic fee). */
  fee(): Promise<bigint>;
  liquidity(at?: AtBlock): Promise<bigint>;
  token0(): Promise<string>;
  token1(): Promise<string>;
  tickSpacing(): Promise<bigint>;
  feeGrowthGlobal0X128(at?: AtBlock): Promise<bigint>;
  feeGrowthGlobal1X128(at?: AtBlock): Promise<bigint>;
}

/** A contract call with a block only where one is given (ethers takes the overrides as an extra argument). */
const atBlock = (at: AtBlock | undefined): [] | [AtBlock] => (at?.blockTag !== undefined ? [{ blockTag: at.blockTag }] : []);

export interface DexAdapter {
  readonly id: DexId;
  /** Name for messages, e.g. "Aero" or "Uniswap V3". */
  readonly name: string;
  readonly positionManagerAbi: readonly string[];
  readonly factoryAbi: readonly string[];
  readonly routerAbi: readonly string[];
  readonly quoterAbi: readonly string[];
  /** Pools can have a gauge (staking for the reward token). */
  readonly gauges: boolean;
  /**
   * The gauges of the first Slipstream (up. on Robinhood Chain, a fork of Aerodrome's): earned() of one position,
   * the reward rate at the gauge, no minimum stake time and no tapes. Unset: Aero's Metadex gauges.
   */
  readonly classicGauges?: boolean;
  /**
   * Hybra (HyperEVM, with classicGauges): Blackhole's gauges on first-Slipstream pools (src/hybra.ts). withdraw pays
   * the rewards as rHYBR redeemed for HYBR, getReward goes through the GaugeManager, earned() answers only the
   * depositor, the reward period lies at the pool.
   */
  readonly hybraGauges?: boolean;
  /**
   * PancakeSwap V3: the farms of the MasterChef V3 (src/masterchef.ts). gaugeOf names the MasterChef of a pool whose
   * farm pays CAKE; a farmed position's NFT lies there (like in Aero's gauges) and keeps earning fees.
   */
  readonly masterChef?: boolean;
  /** One pool per pair (Algebra): no fee tier or tick spacing tells pools apart, the key is always 0. */
  readonly onePoolPerPair?: boolean;
  /** Next to the pair's default pool (key 0) there can be one of the DEX's fee pools (key FEE_POOL_KEY, dexes.ts). */
  readonly feePools?: boolean;
  /** The fee of a pool changes (Algebra, Pharaoh): shown as read from the pool, not as the key. */
  readonly dynamicFee?: boolean;
  /** The pool of a pair and key at the factory (ZeroAddress: none). */
  poolOf(factory: Contract, tokenA: string, tokenB: string, key: number): Promise<string>;
  /** The pool contract with the view functions of a Uniswap V3 pool. */
  pool(address: string, provider: Provider): PoolContract;
  /** The pool key of a position read from the position manager: tick spacing (Aero) or fee (Uniswap). */
  positionKey(position: Result): number;
  /** The key of a pool, read from the pool. */
  poolKey(pool: string, provider: Provider): Promise<number>;
  /** All keys the factory knows (to find pools of a pair, e.g. for prices or the reward swap). */
  keys(factory: Contract): Promise<number[]>;
  /** Gauge of a pool (ZeroAddress: none). */
  gaugeOf(pool: string, provider: Provider): Promise<string>;
  /**
   * The factory a position manager or router belongs to (factory(); Pharaoh: through its pool deployer). Undefined:
   * factory() of the contract.
   */
  factoryOf?(contract: string, provider: Provider): Promise<string>;
  /** Rewards a gauge pays to the positions themselves, without staking (Pharaoh). */
  positionRewards?: PositionRewards;
  /** Calldata of mint at the position manager. */
  mintData(input: MintInput): string;
  /** Static call of mint (expected amounts). */
  mintStatic(npm: Contract, input: MintInput, from: string): Promise<{ amount0: bigint; amount1: bigint }>;
  /** Calldata of the swap at the router (with its deadline). */
  swapData(input: SwapInput): string;
  /** Static call of the swap (expected output). */
  swapStatic(router: Contract, input: SwapInput, from: string): Promise<bigint>;
  quote(quoter: Contract, input: QuoteInput, from: string): Promise<{ amountOut: bigint; sqrtPriceX96After: bigint }>;
}

/** Rewards of a position paid by the pool's gauge without staking; claimed by the owner at the position manager. */
export interface PositionRewards {
  /** Symbol of the main reward token, for messages ("PHAR"). */
  readonly symbol: string;
  /** Gauge of the pool (ZeroAddress: none). */
  gaugeOf(pool: string, provider: Provider): Promise<string>;
  /** Tokens the gauge pays out. */
  tokens(gauge: string, provider: Provider): Promise<string[]>;
  /** Open rewards of a position in one token. */
  earned(gauge: string, token: string, tokenId: bigint, provider: Provider): Promise<bigint>;
  /** What the gauge pays in a token per second this week, to all liquidity in range (raw units). */
  rewardRate(gauge: string, token: string, provider: Provider): Promise<bigint>;
  /** Calldata at the position manager that pays the rewards of a position in these tokens to its owner. */
  claimData(tokenId: bigint, tokens: string[]): string;
}

const FACTORY_GETTER_ABI = ['function factory() view returns (address)'] as const;

/** The factory of a position manager or router of this DEX. */
export async function factoryOf(adapter: DexAdapter, contract: string, provider: Provider): Promise<string> {
  if (adapter.factoryOf) return getAddress(await adapter.factoryOf(contract, provider));
  return getAddress(await new Contract(contract, FACTORY_GETTER_ABI, provider).factory());
}

async function v3PoolOf(factory: Contract, tokenA: string, tokenB: string, key: number): Promise<string> {
  return getAddress(await factory.getPool(tokenA, tokenB, key));
}

function v3Pool(address: string, provider: Provider): PoolContract {
  return new Contract(address, COMMON_POOL_ABI, provider) as unknown as PoolContract;
}

const aeroNpm = lazyInterface(POSITION_MANAGER_ABI);
const aeroRouter = lazyInterface(ROUTER_ABI);
const uniNpm = lazyInterface(UNISWAP_POSITION_MANAGER_ABI);
const uniRouter = lazyInterface(UNISWAP_ROUTER_ABI);
const pancakeRouter = lazyInterface(PANCAKE_ROUTER_ABI);

function aeroMintParams(input: MintInput) {
  return {
    token0: input.token0,
    token1: input.token1,
    tickSpacing: input.key,
    tickLower: input.tickLower,
    tickUpper: input.tickUpper,
    amount0Desired: input.amount0Desired,
    amount1Desired: input.amount1Desired,
    amount0Min: input.amount0Min,
    amount1Min: input.amount1Min,
    recipient: input.recipient,
    deadline: input.deadline,
    sqrtPriceX96: 0n,
  };
}

function aeroSwapParams(input: SwapInput) {
  return {
    tokenIn: input.tokenIn,
    tokenOut: input.tokenOut,
    tickSpacing: input.key,
    recipient: input.recipient,
    deadline: input.deadline,
    amountIn: input.amountIn,
    amountOutMinimum: input.amountOutMinimum,
    sqrtPriceLimitX96: 0n,
  };
}

export const AERO_ADAPTER: DexAdapter = {
  id: 'aero',
  name: 'Aero',
  positionManagerAbi: POSITION_MANAGER_ABI,
  factoryAbi: FACTORY_ABI,
  routerAbi: ROUTER_ABI,
  quoterAbi: QUOTER_ABI,
  gauges: true,
  poolOf: v3PoolOf,
  pool: v3Pool,
  positionKey: (position) => Number(position.tickSpacing),
  poolKey: async (pool, provider) => Number(await new Contract(pool, POOL_ABI, provider).tickSpacing()),
  keys: async (factory) => ((await factory.tickSpacings()) as bigint[]).map(Number),
  gaugeOf: async (pool, provider) => getAddress(await new Contract(pool, POOL_ABI, provider).gauge()),
  mintData: (input) => aeroNpm.encodeFunctionData('mint', [aeroMintParams(input)]),
  mintStatic: async (npm, input, from) => {
    const result = await npm.mint.staticCall(aeroMintParams(input), { from });
    return { amount0: result.amount0 as bigint, amount1: result.amount1 as bigint };
  },
  swapData: (input) => aeroRouter.encodeFunctionData('exactInputSingle', [aeroSwapParams(input)]),
  swapStatic: async (router, input, from) => (await router.exactInputSingle.staticCall(aeroSwapParams(input), { from })) as bigint,
  quote: async (quoter, input, from) => {
    const result = await quoter.quoteExactInputSingleV3.staticCall(input.pool, input.tokenIn, input.amountIn, 0n, { from });
    return { amountOut: result.amountOut as bigint, sqrtPriceX96After: result.sqrtPriceX96After as bigint };
  },
};

/**
 * up. (Robinhood Chain): a fork of the first Aerodrome Slipstream. Position manager, factory, router and pools as
 * Aero's (pools by tick spacing, mint with a start price, a gauge per pool), its own QuoterV2 (no MetaQuoter) and
 * the classic gauges (classicGauges).
 */
export const UP_ADAPTER: DexAdapter = {
  ...AERO_ADAPTER,
  id: 'up',
  name: 'Up',
  quoterAbi: SLIPSTREAM_QUOTER_ABI,
  classicGauges: true,
  quote: async (quoter, input, from) => {
    const result = await quoter.quoteExactInputSingle.staticCall(
      { tokenIn: input.tokenIn, tokenOut: input.tokenOut, amountIn: input.amountIn, tickSpacing: input.key, sqrtPriceLimitX96: 0n },
      { from },
    );
    return { amountOut: result.amountOut as bigint, sqrtPriceX96After: result.sqrtPriceX96After as bigint };
  },
};

/**
 * The first Aerodrome and Velodrome Slipstream, the original up. was copied from: the same calls, but no staking. Their
 * gauges ended on 22.10.2026, so a position earns its share of the swap fees, which the factory's fee module changes.
 */
function firstSlipstreamAdapter(id: DexId, name: string): DexAdapter {
  const { classicGauges: _none, ...rest } = UP_ADAPTER;
  return { ...rest, id, name, gauges: false, dynamicFee: true, gaugeOf: async () => ZeroAddress };
}
export const AERODROME_ADAPTER: DexAdapter = firstSlipstreamAdapter('aerodrome', 'Aerodrome (alt)');
export const AERODROME_2_ADAPTER: DexAdapter = firstSlipstreamAdapter('aerodrome-2', 'Aerodrome (alt)');
export const AERODROME_3_ADAPTER: DexAdapter = firstSlipstreamAdapter('aerodrome-3', 'Aerodrome (alt)');
export const VELODROME_ADAPTER: DexAdapter = firstSlipstreamAdapter('velodrome', 'Velodrome (alt)');

/**
 * Hybra (HyperEVM): position manager, factory, router and pools of the first Aerodrome Slipstream (pools by tick
 * spacing, mint with a start price, a gauge per pool), Blackhole's gauges (hybraGauges) and no quoter on the chain:
 * the app's own (src/swap-quoter.ts; the pools call uniswapV3SwapCallback).
 */
export const HYBRA_ADAPTER: DexAdapter = {
  ...AERO_ADAPTER,
  id: 'hybra',
  name: 'Hybra',
  quoterAbi: SLIPSTREAM_QUOTER_ABI,
  classicGauges: true,
  hybraGauges: true,
  quote: async (quoter, input, from) =>
    ownQuote(quoter, input, from),
};

function uniMintParams(input: MintInput) {
  return {
    token0: input.token0,
    token1: input.token1,
    fee: input.key,
    tickLower: input.tickLower,
    tickUpper: input.tickUpper,
    amount0Desired: input.amount0Desired,
    amount1Desired: input.amount1Desired,
    amount0Min: input.amount0Min,
    amount1Min: input.amount1Min,
    recipient: input.recipient,
    deadline: input.deadline,
  };
}

function uniSwapParams(input: SwapInput) {
  return {
    tokenIn: input.tokenIn,
    tokenOut: input.tokenOut,
    fee: input.key,
    recipient: input.recipient,
    amountIn: input.amountIn,
    amountOutMinimum: input.amountOutMinimum,
    sqrtPriceLimitX96: 0n,
  };
}

/** Fee tiers the factory has enabled among the standard ones (more cannot be listed). */
async function enabledFees(factory: Contract, tiers: readonly number[]): Promise<number[]> {
  // all tiers at once; a refused one is left out, a network error is reported as before (in the order of the tiers)
  const results = await Promise.allSettled(tiers.map((fee) => factory.feeAmountTickSpacing(fee) as Promise<bigint>));
  const keys: number[] = [];
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      if (Number(result.value) > 0) keys.push(tiers[index]!);
    } else if (!isDefinite(result.reason)) {
      throw result.reason;
    }
  });
  return keys;
}

/** Uniswap V3 and its forks: positions and pools keyed by fee, no gauges, QuoterV2. */
function feeKeyedAdapter(
  id: DexId,
  name: string,
  tiers: readonly number[],
  router: { abi: readonly string[]; data(input: SwapInput): string; staticCall(router: Contract, input: SwapInput, from: string): Promise<bigint> },
): DexAdapter {
  return {
    id,
    name,
    positionManagerAbi: UNISWAP_POSITION_MANAGER_ABI,
    factoryAbi: UNISWAP_FACTORY_ABI,
    routerAbi: router.abi,
    quoterAbi: UNISWAP_QUOTER_ABI,
    gauges: false,
    poolOf: v3PoolOf,
    pool: v3Pool,
    positionKey: (position) => Number(position.fee),
    poolKey: async (pool, provider) => Number(await new Contract(pool, POOL_ABI, provider).fee()),
    keys: (factory) => enabledFees(factory, tiers),
    gaugeOf: async () => ZeroAddress,
    mintData: (input) => uniNpm.encodeFunctionData('mint', [uniMintParams(input)]),
    mintStatic: async (npm, input, from) => {
      const result = await npm.mint.staticCall(uniMintParams(input), { from });
      return { amount0: result.amount0 as bigint, amount1: result.amount1 as bigint };
    },
    swapData: router.data,
    swapStatic: router.staticCall,
    quote: async (quoter, input, from) => {
      if (isOwnQuoter(quoter)) return ownQuote(quoter, input, from);
      const result = await quoter.quoteExactInputSingle.staticCall(
        { tokenIn: input.tokenIn, tokenOut: input.tokenOut, amountIn: input.amountIn, fee: input.key, sqrtPriceLimitX96: 0n },
        { from },
      );
      return { amountOut: result.amountOut as bigint, sqrtPriceX96After: result.sqrtPriceX96After as bigint };
    },
  };
}

export const UNISWAP_V3_ADAPTER: DexAdapter = feeKeyedAdapter('uniswap-v3', 'Uniswap V3', UNISWAP_FEE_TIERS, {
  abi: UNISWAP_ROUTER_ABI,
  // SwapRouter02's exactInputSingle has no deadline: multicall(deadline, [swap]) reverts after it
  data: (input) =>
    uniRouter.encodeFunctionData('multicall(uint256,bytes[])', [
      input.deadline,
      [uniRouter.encodeFunctionData('exactInputSingle', [uniSwapParams(input)])],
    ]),
  staticCall: async (router, input, from) => (await router.exactInputSingle.staticCall(uniSwapParams(input), { from })) as bigint,
});

function pancakeSwapParams(input: SwapInput) {
  return { ...uniSwapParams(input), deadline: input.deadline };
}

/** The first SwapRouter of Uniswap V3, which PancakeSwap V3 and most copies kept: the deadline is one of the parameters. */
const FIRST_ROUTER: Parameters<typeof feeKeyedAdapter>[3] = {
  abi: PANCAKE_ROUTER_ABI,
  data: (input) => pancakeRouter.encodeFunctionData('exactInputSingle', [pancakeSwapParams(input)]),
  staticCall: async (router, input, from) => (await router.exactInputSingle.staticCall(pancakeSwapParams(input), { from })) as bigint,
};

export const PANCAKE_V3_ADAPTER: DexAdapter = {
  ...feeKeyedAdapter('pancake-v3', 'PancakeSwap V3', PANCAKE_FEE_TIERS, FIRST_ROUTER),
  masterChef: true,
  // the "gauge" of a pool is the MasterChef while its farm pays CAKE
  gaugeOf: chefGaugeOf,
};

/** SushiSwap V3: Uniswap V3's fee tiers. */
export const SUSHI_V3_ADAPTER: DexAdapter = feeKeyedAdapter('sushi-v3', 'SushiSwap V3', UNISWAP_FEE_TIERS, FIRST_ROUTER);

/** Fluxion (Mantle): fee tiers 0.05/0.3/1 % only. */
export const FLUXION_FEE_TIERS: readonly number[] = [500, 3000, 10000];
export const FLUXION_ADAPTER: DexAdapter = feeKeyedAdapter('fluxion', 'Fluxion', FLUXION_FEE_TIERS, FIRST_ROUTER);

/** CommunityV3 (Ethereum): 25 fee tiers from 0.01 to 5 % (asked of the factory 31.12.2026). */
export const COMMUNITY_V3_FEE_TIERS: readonly number[] = [100, 500, ...Array.from({ length: 20 }, (_, index) => (index + 1) * 1_000), 30_000, 40_000, 50_000];
export const COMMUNITY_V3_ADAPTER: DexAdapter = {
  ...feeKeyedAdapter('community-v3', 'CommunityV3', COMMUNITY_V3_FEE_TIERS, FIRST_ROUTER),
  // nobody can add or change a tier any more (the factory has no owner): not asked for each time
  keys: async () => [...COMMUNITY_V3_FEE_TIERS],
};

/** Agni (Mantle): PancakeSwap V3's fee tiers, no farms. */
export const AGNI_ADAPTER: DexAdapter = feeKeyedAdapter('agni', 'Agni', PANCAKE_FEE_TIERS, FIRST_ROUTER);

/** Project X and HyperSwap V3 (HyperEVM): no quoter on the chain. Project X has a fifth fee tier of 2 % (tick spacing 400). */
export const PROJECT_X_FEE_TIERS: readonly number[] = [100, 500, 3000, 10000, 20000];
export const PROJECT_X_ADAPTER: DexAdapter = feeKeyedAdapter('project-x', 'Project X', PROJECT_X_FEE_TIERS, FIRST_ROUTER);
export const HYPERSWAP_V3_ADAPTER: DexAdapter = feeKeyedAdapter('hyperswap-v3', 'HyperSwap V3', UNISWAP_FEE_TIERS, FIRST_ROUTER);

const algebraNpm = lazyInterface(ALGEBRA_POSITION_MANAGER_ABI);
const algebraRouter = lazyInterface(ALGEBRA_ROUTER_ABI);

/**
 * An Algebra pool behind the names of a Uniswap V3 pool: globalState holds price, tick and the current fee (Camelot:
 * the fee of the swap token0 → token1 first, the other direction after it), totalFeeGrowth is the fee growth.
 */
function algebraPool(address: string, provider: Provider): PoolContract {
  const pool = new Contract(address, ALGEBRA_POOL_ABI, provider);
  const state = () => pool.globalState() as Promise<{ price: bigint; tick: bigint; fee: bigint }>;
  return {
    slot0: async () => {
      const { price, tick } = await state();
      return { sqrtPriceX96: price, tick };
    },
    fee: async () => (await state()).fee,
    liquidity: (at) => pool.liquidity(...atBlock(at)),
    token0: () => pool.token0(),
    token1: () => pool.token1(),
    tickSpacing: () => pool.tickSpacing(),
    feeGrowthGlobal0X128: (at) => pool.totalFeeGrowth0Token(...atBlock(at)),
    feeGrowthGlobal1X128: (at) => pool.totalFeeGrowth1Token(...atBlock(at)),
  };
}

function algebraMintParams(input: MintInput) {
  return {
    token0: input.token0,
    token1: input.token1,
    tickLower: input.tickLower,
    tickUpper: input.tickUpper,
    amount0Desired: input.amount0Desired,
    amount1Desired: input.amount1Desired,
    amount0Min: input.amount0Min,
    amount1Min: input.amount1Min,
    recipient: input.recipient,
    deadline: input.deadline,
  };
}

function algebraSwapParams(input: SwapInput) {
  return {
    tokenIn: input.tokenIn,
    tokenOut: input.tokenOut,
    recipient: input.recipient,
    deadline: input.deadline,
    amountIn: input.amountIn,
    amountOutMinimum: input.amountOutMinimum,
    limitSqrtPrice: 0n,
  };
}

/**
 * Algebra (QuickSwap V3, Camelot V3): one pool per pair with a dynamic fee, no gauges. Its quoter gives no price
 * after the swap: like Uniswap V4's, a second quote for 0.1 % more gives the marginal price at the end of the swap
 * (the estimate from the liquidity in range where that is too coarse).
 */
function algebraAdapter(id: DexId, name: string): DexAdapter {
  return {
    id,
    name,
    positionManagerAbi: ALGEBRA_POSITION_MANAGER_ABI,
    factoryAbi: ALGEBRA_FACTORY_ABI,
    routerAbi: ALGEBRA_ROUTER_ABI,
    quoterAbi: ALGEBRA_QUOTER_ABI,
    gauges: false,
    onePoolPerPair: true,
    dynamicFee: true,
    poolOf: async (factory, tokenA, tokenB) => getAddress(await factory.poolByPair(tokenA, tokenB)),
    pool: algebraPool,
    positionKey: () => 0,
    poolKey: async () => 0,
    keys: async () => [0],
    gaugeOf: async () => ZeroAddress,
    mintData: (input) => algebraNpm.encodeFunctionData('mint', [algebraMintParams(input)]),
    mintStatic: async (npm, input, from) => {
      const result = await npm.mint.staticCall(algebraMintParams(input), { from });
      return { amount0: result.amount0 as bigint, amount1: result.amount1 as bigint };
    },
    swapData: (input) => algebraRouter.encodeFunctionData('exactInputSingle', [algebraSwapParams(input)]),
    swapStatic: async (router, input, from) => (await router.exactInputSingle.staticCall(algebraSwapParams(input), { from })) as bigint,
    quote: async (quoter, input, from) => {
      const quoteOf = (amount: bigint) =>
        quoter.quoteExactInputSingle
          .staticCall(input.tokenIn, input.tokenOut, amount, 0n, { from })
          .then((result: { amountOut: bigint; fee: bigint }) => result);
      const pool = algebraPool(input.pool, quoter.runner as Provider);
      const extra = input.amountIn / MARGINAL_PART > 0n ? input.amountIn / MARGINAL_PART : 1n;
      const [quoted, slot0, liquidity, more] = await Promise.all([
        quoteOf(input.amountIn),
        pool.slot0(),
        pool.liquidity(),
        // a second quote that fails (too little liquidity for more) leaves the estimate from the liquidity in range
        quoteOf(input.amountIn + extra).catch(() => undefined),
      ]);
      const zeroForOne = BigInt(input.tokenIn) < BigInt(input.tokenOut);
      const marginal =
        more === undefined
          ? undefined
          : marginalPriceAfter(slot0.sqrtPriceX96, zeroForOne, extra, more.amountOut - quoted.amountOut, Number(quoted.fee));
      return {
        amountOut: quoted.amountOut,
        sqrtPriceX96After: marginal ?? priceAfter(slot0.sqrtPriceX96, liquidity, zeroForOne, quoted.amountOut),
      };
    },
  };
}

/** QuickSwap V3 on Polygon (Algebra 1.0). */
export const QUICKSWAP_V3_ADAPTER: DexAdapter = algebraAdapter('quickswap-v3', 'QuickSwap V3');

/** Camelot V3 on Arbitrum (Algebra 1.9: tick spacing per pool, fees by direction). */
export const CAMELOT_V3_ADAPTER: DexAdapter = algebraAdapter('camelot-v3', 'Camelot V3');

const pharaohNpm = lazyInterface(PHARAOH_POSITION_MANAGER_ABI);
const pharaohRouter = lazyInterface(PHARAOH_ROUTER_ABI);

function pharaohMintParams(input: MintInput) {
  const { sqrtPriceX96: _none, ...params } = aeroMintParams(input);
  return params;
}

/**
 * Pharaoh V3 (Ramses V3 fork, Avalanche): pools keyed by tick spacing with Aero's router and quoter parameters, a
 * dynamic fee, no staking. The gauge of a pool pays PHAR to the positions themselves; the owner claims it with
 * getReward at the position manager (the bot does so together with the fees).
 */
export const PHARAOH_V3_ADAPTER: DexAdapter = {
  id: 'pharaoh-v3',
  name: 'Pharaoh V3',
  positionManagerAbi: PHARAOH_POSITION_MANAGER_ABI,
  factoryAbi: PHARAOH_FACTORY_ABI,
  routerAbi: PHARAOH_ROUTER_ABI,
  quoterAbi: PHARAOH_QUOTER_ABI,
  gauges: false,
  dynamicFee: true,
  poolOf: v3PoolOf,
  pool: v3Pool,
  positionKey: (position) => Number(position.tickSpacing),
  poolKey: async (pool, provider) => Number(await new Contract(pool, POOL_ABI, provider).tickSpacing()),
  keys: async (factory) => {
    const fees = await Promise.all(PHARAOH_TICK_SPACINGS.map((spacing) => factory.tickSpacingInitialFee(spacing) as Promise<bigint>));
    return PHARAOH_TICK_SPACINGS.filter((_, i) => fees[i] > 0n);
  },
  gaugeOf: async () => ZeroAddress,
  factoryOf: async (contract, provider) => {
    const deployer = getAddress(await new Contract(contract, ['function deployer() view returns (address)'], provider).deployer());
    return getAddress(await new Contract(deployer, PHARAOH_DEPLOYER_ABI, provider).RamsesV3Factory());
  },
  positionRewards: {
    symbol: 'PHAR',
    gaugeOf: async (pool, provider) => {
      const factory = getAddress(await new Contract(pool, FACTORY_GETTER_ABI, provider).factory());
      const voter = getAddress(await new Contract(factory, PHARAOH_FACTORY_ABI, provider).voter());
      return getAddress(await new Contract(voter, PHARAOH_VOTER_ABI, provider).gaugeForPool(pool));
    },
    tokens: async (gauge, provider) =>
      ((await new Contract(gauge, PHARAOH_GAUGE_ABI, provider).getRewardTokens()) as string[]).map((token) => getAddress(token)),
    earned: async (gauge, token, tokenId, provider) =>
      (await new Contract(gauge, PHARAOH_GAUGE_ABI, provider).earned(token, tokenId)) as bigint,
    rewardRate: async (gauge, token, provider) => (await new Contract(gauge, PHARAOH_GAUGE_ABI, provider).rewardRate(token)) as bigint,
    claimData: (tokenId, tokens) => pharaohNpm.encodeFunctionData('getReward', [tokenId, tokens]),
  },
  mintData: (input) => pharaohNpm.encodeFunctionData('mint', [pharaohMintParams(input)]),
  mintStatic: async (npm, input, from) => {
    const result = await npm.mint.staticCall(pharaohMintParams(input), { from });
    return { amount0: result.amount0 as bigint, amount1: result.amount1 as bigint };
  },
  swapData: (input) => pharaohRouter.encodeFunctionData('exactInputSingle', [aeroSwapParams(input)]),
  swapStatic: async (router, input, from) => (await router.exactInputSingle.staticCall(aeroSwapParams(input), { from })) as bigint,
  quote: async (quoter, input, from) => {
    const result = await quoter.quoteExactInputSingle.staticCall(
      { tokenIn: input.tokenIn, tokenOut: input.tokenOut, amountIn: input.amountIn, tickSpacing: input.key, sqrtPriceLimitX96: 0n },
      { from },
    );
    return { amountOut: result.amountOut as bigint, sqrtPriceX96After: result.sqrtPriceX96After as bigint };
  },
};

/** The provider behind a contract's runner, for a raw call (a signer's provider, or the provider itself). */
function rawCaller(contract: Contract): RawCaller {
  const runner = contract.runner as (Partial<RawCaller> & { provider?: Partial<RawCaller> | null }) | null;
  const caller = typeof runner?.send === 'function' ? runner : runner?.provider;
  if (!caller || typeof caller.send !== 'function') throw new Error('Kein RPC für den Quoter.');
  return caller as RawCaller;
}

/** The chain has no quoter of the DEX: the app's own (src/swap-quoter.ts) runs at an empty address inside eth_call. */
function isOwnQuoter(quoter: Contract): boolean {
  return getAddress(String(quoter.target)) === SWAP_QUOTER_ADDRESS;
}

function ownQuote(quoter: Contract, input: QuoteInput, from: string): Promise<{ amountOut: bigint; sqrtPriceX96After: bigint }> {
  return quoteWithCode(rawCaller(quoter), input.pool, BigInt(input.tokenIn) < BigInt(input.tokenOut), input.amountIn, from);
}

/**
 * Ramses V3 (ramses.xyz): Pharaoh's code. On Robinhood Chain without rewards (its voter is 0) and without a quoter on
 * the chain: the quote runs the code of src/swap-quoter.ts at an empty address inside eth_call. On HyperEVM with a
 * QuoterV2 and gauges that pay RAM to the positions (Pharaoh's rewards: earned per position, getReward at the
 * position manager).
 */
export const RAMSES_V3_ADAPTER: DexAdapter = {
  ...PHARAOH_V3_ADAPTER,
  id: 'ramses-v3',
  name: 'Ramses V3',
  positionRewards: {
    ...PHARAOH_V3_ADAPTER.positionRewards!,
    symbol: 'RAM',
    gaugeOf: async (pool, provider) => {
      const factory = getAddress(await new Contract(pool, FACTORY_GETTER_ABI, provider).factory());
      const voter = getAddress(await new Contract(factory, PHARAOH_FACTORY_ABI, provider).voter());
      // Robinhood Chain: no voter, no gauges
      if (voter === ZeroAddress) return ZeroAddress;
      return getAddress(await new Contract(voter, PHARAOH_VOTER_ABI, provider).gaugeForPool(pool));
    },
  },
  quote: async (quoter, input, from) =>
    isOwnQuoter(quoter)
      ? ownQuote(quoter, input, from)
      : PHARAOH_V3_ADAPTER.quote(quoter, input, from),
};

const integralNpm = lazyInterface(INTEGRAL_POSITION_MANAGER_ABI);
const integralRouter = lazyInterface(INTEGRAL_ROUTER_ABI);

/** Key of a pool whose deployer the adapter does not know (Thena's own pools, e.g.): no pool for the bot. */
export const UNKNOWN_KEY = -1;

/**
 * An Algebra Integral pool behind the names of a Uniswap V3 pool: price and tick from globalState, the fee of the
 * next swap from fee() (the plugin's dynamic fee; the last one if fee() is missing), totalFeeGrowth as fee growth.
 */
function integralPool(address: string, provider: Provider): PoolContract {
  const pool = new Contract(address, INTEGRAL_POOL_ABI, provider);
  const state = () => pool.globalState() as Promise<{ price: bigint; tick: bigint; lastFee: bigint }>;
  return {
    slot0: async () => {
      const { price, tick } = await state();
      return { sqrtPriceX96: price, tick };
    },
    fee: async () => {
      try {
        return (await pool.fee()) as bigint;
      } catch (error) {
        if (!isDefinite(error)) throw error;
        return (await state()).lastFee;
      }
    },
    liquidity: (at) => pool.liquidity(...atBlock(at)),
    token0: () => pool.token0(),
    token1: () => pool.token1(),
    tickSpacing: () => pool.tickSpacing(),
    feeGrowthGlobal0X128: (at) => pool.totalFeeGrowth0Token(...atBlock(at)),
    feeGrowthGlobal1X128: (at) => pool.totalFeeGrowth1Token(...atBlock(at)),
  };
}

/**
 * Algebra Integral 1.2 (Blackhole CLMM, Thena Integral): pools come from the factory's default deployer (key 0,
 * poolByPair, one per pair) or from custom deployers (here one per tick spacing: the key is the tick spacing). Mint,
 * router and quoter take the pool's deployer (address 0 for default pools); the QuoterV2 gives the price after the
 * swap. Swap fees are dynamic and go to the voters; the reward token comes from farming (src/algebra-farming.ts).
 */
function algebraIntegralAdapter(
  id: DexId,
  name: string,
  options: { deployers: Readonly<Record<number, string>>; defaultPools: boolean },
): DexAdapter {
  const deployers = new Map(Object.entries(options.deployers).map(([key, deployer]) => [Number(key), getAddress(deployer)]));
  const keyOf = new Map([...deployers].map(([key, deployer]) => [deployer, key]));
  const keys = [...(options.defaultPools ? [0] : []), ...[...deployers.keys()].sort((a, b) => a - b)];
  /** Deployer of the pools of a key: address 0 for the default pools. */
  const deployerOf = (key: number): string => {
    if (key === 0 && options.defaultPools) return ZeroAddress;
    const deployer = deployers.get(key);
    if (!deployer) throw new Error(`${name}: keine Pools mit dem Schlüssel ${key}.`);
    return deployer;
  };
  const poolOf = async (factory: Contract, tokenA: string, tokenB: string, key: number): Promise<string> => {
    if (key === 0 && options.defaultPools) return getAddress(await factory.poolByPair(tokenA, tokenB));
    const deployer = deployers.get(key);
    return deployer ? getAddress(await factory.customPoolByPair(deployer, tokenA, tokenB)) : ZeroAddress;
  };
  const mintParams = (input: MintInput) => ({
    token0: input.token0,
    token1: input.token1,
    deployer: deployerOf(input.key),
    tickLower: input.tickLower,
    tickUpper: input.tickUpper,
    amount0Desired: input.amount0Desired,
    amount1Desired: input.amount1Desired,
    amount0Min: input.amount0Min,
    amount1Min: input.amount1Min,
    recipient: input.recipient,
    deadline: input.deadline,
  });
  const swapParams = (input: SwapInput) => ({
    tokenIn: input.tokenIn,
    tokenOut: input.tokenOut,
    deployer: deployerOf(input.key),
    recipient: input.recipient,
    deadline: input.deadline,
    amountIn: input.amountIn,
    amountOutMinimum: input.amountOutMinimum,
    limitSqrtPrice: 0n,
  });
  return {
    id,
    name,
    positionManagerAbi: INTEGRAL_POSITION_MANAGER_ABI,
    factoryAbi: INTEGRAL_FACTORY_ABI,
    routerAbi: INTEGRAL_ROUTER_ABI,
    quoterAbi: INTEGRAL_QUOTER_ABI,
    gauges: false,
    onePoolPerPair: deployers.size === 0 || undefined,
    dynamicFee: true,
    poolOf,
    pool: integralPool,
    positionKey: (position) => {
      const deployer = getAddress(position.deployer as string);
      if (deployer === ZeroAddress) return options.defaultPools ? 0 : UNKNOWN_KEY;
      return keyOf.get(deployer) ?? UNKNOWN_KEY;
    },
    poolKey: async (pool, provider) => {
      // the key is the pool's deployer: the factory has to name this pool for it (a custom deployer may use any
      // tick spacing, and a default pool may have the tick spacing of a custom deployer)
      const contract = new Contract(pool, [...INTEGRAL_POOL_ABI, ...FACTORY_GETTER_ABI], provider);
      const [token0, token1, spacing, factoryAddress] = await Promise.all([
        contract.token0() as Promise<string>,
        contract.token1() as Promise<string>,
        contract.tickSpacing() as Promise<bigint>,
        contract.factory() as Promise<string>,
      ]);
      const factory = new Contract(factoryAddress, INTEGRAL_FACTORY_ABI, provider);
      const candidates = [...new Set([...(deployers.has(Number(spacing)) ? [Number(spacing)] : []), ...keys])];
      const found = await Promise.all(candidates.map((key) => poolOf(factory, token0, token1, key)));
      const index = found.findIndex((address) => address === getAddress(pool));
      return index < 0 ? UNKNOWN_KEY : candidates[index]!;
    },
    keys: async () => keys,
    gaugeOf: async () => ZeroAddress,
    mintData: (input) => integralNpm.encodeFunctionData('mint', [mintParams(input)]),
    mintStatic: async (npm, input, from) => {
      const result = await npm.mint.staticCall(mintParams(input), { from });
      return { amount0: result.amount0 as bigint, amount1: result.amount1 as bigint };
    },
    swapData: (input) => integralRouter.encodeFunctionData('exactInputSingle', [swapParams(input)]),
    swapStatic: async (router, input, from) => (await router.exactInputSingle.staticCall(swapParams(input), { from })) as bigint,
    quote: async (quoter, input, from) => {
      const result = await quoter.quoteExactInputSingle.staticCall(
        { tokenIn: input.tokenIn, tokenOut: input.tokenOut, deployer: deployerOf(input.key), amountIn: input.amountIn, limitSqrtPrice: 0n },
        { from },
      );
      return { amountOut: result.amountOut as bigint, sqrtPriceX96After: result.sqrtPriceX96After as bigint };
    },
  };
}

/**
 * Blackhole CLMM (Avalanche): no default pools, a custom deployer per tick spacing (CustomPoolDeployer, found from
 * the pools of the factory and checked on-chain, December 2026). Rewards in BLACK by farming.
 */
export const BLACKHOLE_DEPLOYERS: Readonly<Record<number, string>> = {
  1: '0xDcFccf2e8c4EfBba9127B80eAc76c5A122125d29',
  50: '0x58b05074D52D1a84D8FfDAddA3c1b652e8C56994',
  200: '0x5D433A94A4a2aA8f9AA34D8D15692Dc2E9960584',
};
export const BLACKHOLE_ADAPTER: DexAdapter = algebraIntegralAdapter('blackhole-clmm', 'Blackhole', { deployers: BLACKHOLE_DEPLOYERS, defaultPools: false });

/**
 * Deployers of the fee pools (dexes.ts hasFeePools): found from the newest 6,000 positions of each position manager,
 * checked at the factories (customPoolByPair) for every pool DefiLlama lists without rewards (22.12.2026: four of Thena,
 * two of KittenSwap, their plugins with a dynamic fee and no say in deposits: pluginConfig 193).
 */
const THENA_FEE_DEPLOYER = '0xF807462b5ce54A89e2F5B847D8281030eAfE241B';
const KITTEN_FEE_DEPLOYER = '0xBA7E994915Fa95A534905DC9E2067d08Bb2b19e1';

/**
 * Thena Integral (BSC): its farms run on the default pools (one per pair, rewards in THE), its fee pools of some
 * pairs come from a deployer of their own (key FEE_POOL_KEY).
 */
export const THENA_ADAPTER: DexAdapter = {
  ...algebraIntegralAdapter('thena-integral', 'Thena', { deployers: { [FEE_POOL_KEY]: THENA_FEE_DEPLOYER }, defaultPools: true }),
  feePools: true,
};

const KITTEN_BASE: DexAdapter = {
  ...algebraIntegralAdapter('kittenswap', 'KittenSwap', { deployers: { [FEE_POOL_KEY]: KITTEN_FEE_DEPLOYER }, defaultPools: true }),
  feePools: true,
};

/**
 * KittenSwap (HyperEVM): Algebra Integral 1.2 like Thena, farms on the default pools (rewards in KITTEN). Without a
 * quoter on the chain the quote runs the code of src/swap-quoter.ts at an empty address inside eth_call (it answers
 * the pool's algebraSwapCallback and reads the price from globalState).
 */
export const KITTENSWAP_ADAPTER: DexAdapter = {
  ...KITTEN_BASE,
  quote: async (quoter, input, from) =>
    isOwnQuoter(quoter)
      ? ownQuote(quoter, input, from)
      : KITTEN_BASE.quote(quoter, input, from),
};

/** Supernova's custom deployers by tick spacing. */
export const SUPERNOVA_DEPLOYERS: Readonly<Record<number, string>> = {
  1: '0xC815B4E0aBAe3155F8f4F9E404f17c9Fa6928eB8',
  10: '0x1C798614ef4C6A8F8a1aaB25785714933E59E963',
  50: '0x44Acd9579650D300EbBEAc2E483b97FdCACdDDC0',
  200: '0x42F5Ecd6497d42E093dE05BEC73E33CeB82493Da',
};
const SUPERNOVA_BASE = algebraIntegralAdapter('supernova-cl', 'Supernova', { deployers: SUPERNOVA_DEPLOYERS, defaultPools: false });

/**
 * Supernova CL (Ethereum): Algebra Integral 1.2 like Blackhole, a custom deployer per tick spacing (found from all
 * positions of its position manager, every pool of a deployer has the same tick spacing; checked on-chain 19.12.2026),
 * rewards in NOVA by farming. No quoter on the chain: quotes run the code of src/swap-quoter.ts like KittenSwap's.
 */
export const SUPERNOVA_ADAPTER: DexAdapter = {
  ...SUPERNOVA_BASE,
  quote: async (quoter, input, from) =>
    isOwnQuoter(quoter)
      ? ownQuote(quoter, input, from)
      : SUPERNOVA_BASE.quote(quoter, input, from),
};

/**
 * Nest CL (HyperEVM): position manager and router of Algebra 1.x (no deployer), pools of Algebra Integral (fee() is the
 * plugin's dynamic fee; at the pools with emissions the community fee is 1000, so all swap fees go to the voters), its
 * QuoterV2 gives the price after the swap. No gauges or farms for the positions: NEST is paid for the whole wallet by
 * Nest's GaugeRewarder (src/nest.ts).
 */
export const NEST_CL_ADAPTER: DexAdapter = {
  ...algebraAdapter('nest-cl', 'Nest'),
  quoterAbi: NEST_QUOTER_ABI,
  pool: integralPool,
  quote: async (quoter, input, from) => {
    const result = await quoter.quoteExactInputSingle.staticCall(
      { tokenIn: input.tokenIn, tokenOut: input.tokenOut, amountIn: input.amountIn, limitSqrtPrice: 0n },
      { from },
    );
    return { amountOut: result.amountOut as bigint, sqrtPriceX96After: result.sqrtPriceX96After as bigint };
  },
};

/**
 * Alandale (Robinhood Chain): built like Nest (position manager and router of Algebra 1.x, pools of Algebra Integral,
 * all swap fees of the pools with a gauge to the voters, LUTE for the whole wallet by its GaugeRewarder, src/nest.ts).
 * No quoter on the chain: quotes run the app's own quoter in eth_call (it answers Algebra's callback).
 */
const ALANDALE_BASE: DexAdapter = { ...algebraAdapter('alandale', 'Alandale'), pool: integralPool };
export const ALANDALE_ADAPTER: DexAdapter = {
  ...ALANDALE_BASE,
  quote: async (quoter, input, from) =>
    isOwnQuoter(quoter)
      ? ownQuote(quoter, input, from)
      : ALANDALE_BASE.quote(quoter, input, from),
};

function v4Only(what: string): never {
  throw new Error(`Uniswap V4: ${what} läuft über src/uniswap-v4.ts, nicht über den V3-Adapter.`);
}

/**
 * Uniswap V4: name, ABIs and "no gauges" for the rebalancer. Pools have no address and no factory, positions and
 * swaps take other calls: src/uniswap-v4.ts does all of that; these V3-style functions refuse.
 */
export const UNISWAP_V4_ADAPTER: DexAdapter = {
  id: 'uniswap-v4',
  name: 'Uniswap V4',
  positionManagerAbi: V4_POSITION_MANAGER_ABI,
  factoryAbi: [],
  routerAbi: UNIVERSAL_ROUTER_ABI,
  quoterAbi: V4_QUOTER_ABI,
  gauges: false,
  poolOf: async () => v4Only('poolOf'),
  pool: () => v4Only('pool'),
  positionKey: () => v4Only('positionKey'),
  poolKey: async () => v4Only('poolKey'),
  keys: async () => v4Only('keys'),
  gaugeOf: async () => ZeroAddress,
  mintData: () => v4Only('mint'),
  mintStatic: async () => v4Only('mint'),
  swapData: () => v4Only('swap'),
  swapStatic: async () => v4Only('swap'),
  quote: async () => v4Only('quote'),
};

/**
 * Fables: pools of Uniswap V4 with Fables' hooks, positions in the hooks' ledgers (src/fables.ts). Like Uniswap V4 for
 * the V3-style functions; the gauges are Fables' own (stake in the hook, FABLES from the stream).
 */
export const FABLES_ADAPTER: DexAdapter = { ...UNISWAP_V4_ADAPTER, id: 'fables', name: 'Fables' };

/** The adapter of a DEX; an unknown id is refused (it would otherwise run Aero's calls against other contracts). */
export function dexAdapter(id: DexId | undefined): DexAdapter {
  switch (id ?? 'aero') {
    case 'aero':
      return AERO_ADAPTER;
    case 'up':
      return UP_ADAPTER;
    case 'uniswap-v3':
      return UNISWAP_V3_ADAPTER;
    case 'pancake-v3':
      return PANCAKE_V3_ADAPTER;
    case 'sushi-v3':
      return SUSHI_V3_ADAPTER;
    case 'fluxion':
      return FLUXION_ADAPTER;
    case 'community-v3':
      return COMMUNITY_V3_ADAPTER;
    case 'agni':
      return AGNI_ADAPTER;
    case 'aerodrome':
      return AERODROME_ADAPTER;
    case 'aerodrome-2':
      return AERODROME_2_ADAPTER;
    case 'aerodrome-3':
      return AERODROME_3_ADAPTER;
    case 'velodrome':
      return VELODROME_ADAPTER;
    case 'project-x':
      return PROJECT_X_ADAPTER;
    case 'hyperswap-v3':
      return HYPERSWAP_V3_ADAPTER;
    case 'uniswap-v4':
      return UNISWAP_V4_ADAPTER;
    case 'fables':
      return FABLES_ADAPTER;
    case 'quickswap-v3':
      return QUICKSWAP_V3_ADAPTER;
    case 'camelot-v3':
      return CAMELOT_V3_ADAPTER;
    case 'pharaoh-v3':
      return PHARAOH_V3_ADAPTER;
    case 'ramses-v3':
      return RAMSES_V3_ADAPTER;
    case 'blackhole-clmm':
      return BLACKHOLE_ADAPTER;
    case 'thena-integral':
      return THENA_ADAPTER;
    case 'nest-cl':
      return NEST_CL_ADAPTER;
    case 'kittenswap':
      return KITTENSWAP_ADAPTER;
    case 'hybra':
      return HYBRA_ADAPTER;
    case 'supernova-cl':
      return SUPERNOVA_ADAPTER;
    case 'alandale':
      return ALANDALE_ADAPTER;
    default:
      throw new Error(`Unbekannter DEX ${String(id)}`);
  }
}

/** DEXes whose positions sit in a V3-style position manager (positions(), tokenOfOwnerByIndex, factory). */
export function isV3Style(id: DexId | undefined): boolean {
  const dex = id ?? 'aero';
  return dex !== 'uniswap-v4' && dex !== 'fables';
}
