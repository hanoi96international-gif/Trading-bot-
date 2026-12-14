// What differs between the DEXes the bot manages positions on. Aero (Metadex Slipstream) and Uniswap V3 share the
// concentrated-liquidity design (Slipstream is a fork of Uniswap V3): positions, ticks, liquidity, decrease /
// collect / increase are the same. Different are the key of a pool (tick spacing or fee), the mint parameters,
// router and quoter, and the gauges (only Aero pools have one).
import { Contract, Interface, type Provider, type Result, ZeroAddress, getAddress } from 'ethers';
import {
  FACTORY_ABI,
  POOL_ABI,
  POSITION_MANAGER_ABI,
  QUOTER_ABI,
  ROUTER_ABI,
  UNISWAP_FACTORY_ABI,
  UNISWAP_FEE_TIERS,
  UNISWAP_POSITION_MANAGER_ABI,
  UNISWAP_QUOTER_ABI,
  UNISWAP_ROUTER_ABI,
} from './abis.ts';
import { isDefinite } from './apr.ts';
import { type DexId, dexInfo } from './dexes.ts';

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

export const UNISWAP_V3_ADAPTER: DexAdapter = {
  id: 'uniswap-v3',
  name: 'Uniswap V3',
  positionManagerAbi: UNISWAP_POSITION_MANAGER_ABI,
  factoryAbi: UNISWAP_FACTORY_ABI,
  routerAbi: UNISWAP_ROUTER_ABI,
  quoterAbi: UNISWAP_QUOTER_ABI,
  gauges: false,
  positionKey: (position) => Number(position.fee),
  poolKey: async (pool, provider) => Number(await new Contract(pool, POOL_ABI, provider).fee()),
  keys: async (factory) => {
    // the four standard tiers plus any the factory enabled later is not listable: the standard ones suffice
    const keys: number[] = [];
    for (const fee of UNISWAP_FEE_TIERS) {
      try {
        if (Number(await factory.feeAmountTickSpacing(fee)) > 0) keys.push(fee);
      } catch (error) {
        if (!isDefinite(error)) throw error;
      }
    }
    return keys;
  },
  gaugeOf: async () => ZeroAddress,
  mintData: (input) => uniNpm.encodeFunctionData('mint', [uniMintParams(input)]),
  mintStatic: async (npm, input, from) => {
    const result = await npm.mint.staticCall(uniMintParams(input), { from });
    return { amount0: result.amount0 as bigint, amount1: result.amount1 as bigint };
  },
  // SwapRouter02's exactInputSingle has no deadline: multicall(deadline, [swap]) reverts after it
  swapData: (input) =>
    uniRouter.encodeFunctionData('multicall(uint256,bytes[])', [
      input.deadline,
      [uniRouter.encodeFunctionData('exactInputSingle', [uniSwapParams(input)])],
    ]),
  swapStatic: async (router, input, from) => (await router.exactInputSingle.staticCall(uniSwapParams(input), { from })) as bigint,
  quote: async (quoter, input, from) => {
    const result = await quoter.quoteExactInputSingle.staticCall(
      { tokenIn: input.tokenIn, tokenOut: input.tokenOut, amountIn: input.amountIn, fee: input.key, sqrtPriceLimitX96: 0n },
      { from },
    );
    return { amountOut: result.amountOut as bigint, sqrtPriceX96After: result.sqrtPriceX96After as bigint };
  },
};

export function dexAdapter(id: DexId | undefined): DexAdapter {
  return dexInfo(id).id === 'uniswap-v3' ? UNISWAP_V3_ADAPTER : AERO_ADAPTER;
}
