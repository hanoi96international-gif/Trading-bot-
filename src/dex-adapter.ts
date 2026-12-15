// What differs between the DEXes the bot manages positions on. Aero (Metadex Slipstream) and Uniswap V3 share the
// concentrated-liquidity design (Slipstream is a fork of Uniswap V3): positions, ticks, liquidity, decrease /
// collect / increase are the same. Different are the key of a pool (tick spacing or fee), the mint parameters,
// router and quoter, and the gauges (only Aero pools have one).
import { Contract, Interface, type Provider, type Result, ZeroAddress, getAddress } from 'ethers';
import {
  FACTORY_ABI,
  PANCAKE_FEE_TIERS,
  PANCAKE_ROUTER_ABI,
  POOL_ABI,
  POSITION_MANAGER_ABI,
  QUOTER_ABI,
  ROUTER_ABI,
  UNISWAP_FACTORY_ABI,
  UNISWAP_FEE_TIERS,
  UNISWAP_POSITION_MANAGER_ABI,
  UNISWAP_QUOTER_ABI,
  UNISWAP_ROUTER_ABI,
  UNIVERSAL_ROUTER_ABI,
  V4_POSITION_MANAGER_ABI,
  V4_QUOTER_ABI,
} from './abis.ts';
import { isDefinite } from './apr.ts';
import type { DexId } from './dexes.ts';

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
  /** The pool key of a position read from the position manager: tick spacing (Aero) or fee (Uniswap). */
  positionKey(position: Result): number;
  /** The key of a pool, read from the pool. */
  poolKey(pool: string, provider: Provider): Promise<number>;
  /** All keys the factory knows (to find pools of a pair, e.g. for prices or the reward swap). */
  keys(factory: Contract): Promise<number[]>;
  /** Gauge of a pool (ZeroAddress: none). */
  gaugeOf(pool: string, provider: Provider): Promise<string>;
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

const aeroNpm = new Interface(POSITION_MANAGER_ABI);
const aeroRouter = new Interface(ROUTER_ABI);
const uniNpm = new Interface(UNISWAP_POSITION_MANAGER_ABI);
const uniRouter = new Interface(UNISWAP_ROUTER_ABI);
const pancakeRouter = new Interface(PANCAKE_ROUTER_ABI);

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

export const PANCAKE_V3_ADAPTER: DexAdapter = feeKeyedAdapter('pancake-v3', 'PancakeSwap V3', PANCAKE_FEE_TIERS, {
  abi: PANCAKE_ROUTER_ABI,
  data: (input) => pancakeRouter.encodeFunctionData('exactInputSingle', [pancakeSwapParams(input)]),
  staticCall: async (router, input, from) => (await router.exactInputSingle.staticCall(pancakeSwapParams(input), { from })) as bigint,
});

/** SushiSwap V3: Uniswap V3's fee tiers, the first SwapRouter (deadline in the parameters, like PancakeSwap's). */
export const SUSHI_V3_ADAPTER: DexAdapter = feeKeyedAdapter('sushi-v3', 'SushiSwap V3', UNISWAP_FEE_TIERS, {
  abi: PANCAKE_ROUTER_ABI,
  data: (input) => pancakeRouter.encodeFunctionData('exactInputSingle', [pancakeSwapParams(input)]),
  staticCall: async (router, input, from) => (await router.exactInputSingle.staticCall(pancakeSwapParams(input), { from })) as bigint,
});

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

/** The adapter of a DEX; an unknown id is refused (it would otherwise run Aero's calls against other contracts). */
export function dexAdapter(id: DexId | undefined): DexAdapter {
  switch (id ?? 'aero') {
    case 'aero':
      return AERO_ADAPTER;
    case 'uniswap-v3':
      return UNISWAP_V3_ADAPTER;
    case 'pancake-v3':
      return PANCAKE_V3_ADAPTER;
    case 'sushi-v3':
      return SUSHI_V3_ADAPTER;
    case 'uniswap-v4':
      return UNISWAP_V4_ADAPTER;
    default:
      throw new Error(`Unbekannter DEX ${String(id)}`);
  }
}

/** DEXes whose positions sit in a V3-style position manager (positions(), tokenOfOwnerByIndex, factory). */
export function isV3Style(id: DexId | undefined): boolean {
  return (id ?? 'aero') !== 'uniswap-v4';
}
