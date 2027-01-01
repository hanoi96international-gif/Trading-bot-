// Uniswap V4 for the bot: pool keys and ids, the exact liquidity math of the contracts, the calls of the
// PositionManager (modifyLiquidities with a list of actions) and the UniversalRouter (V4_SWAP), and reading pools
// and positions through StateView. Sources: github.com/Uniswap/v4-core 1.0.2, v4-periphery 1.0.3 and
// universal-router 2.0.0 (the deployed versions). Newer routers (universal-router after 2.1, on Robinhood Chain)
// decode a swap with a per-hop minimum price (v4-periphery main, IV4Router.ExactInputSingleParams.minHopPriceX36):
// UniswapV4.init reads which one the chain has (routerChecksHopPrice).
//
// The native coin (currency address 0, ETH on most chains) is kept as WETH in the wallet: every amount the bot
// receives from a V4 pool is wrapped inside the same transaction and every amount it pays in is unwrapped there.
// So each token flow is an ERC-20 transfer in the receipt (exact, like at the V3 DEXes), the gas coin of the wallet
// is never touched, and leftovers stay in WETH.
import { AbiCoder, Contract, Interface, type Provider, ZeroAddress, getAddress, keccak256, toBeHex, zeroPadValue } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import { addressWord, numberWord } from './light-read.ts';
import {
  PERMIT2_ABI,
  UNISWAP_V4_KEYS,
  UNIVERSAL_ROUTER_ABI,
  V4_POSITION_MANAGER_ABI,
  V4_QUOTER_ABI,
  V4_STATE_VIEW_ABI,
} from './abis.ts';
import { contractNotYet } from './chain.ts';
import { chainInfo } from './chains.ts';
import { PERMIT2 } from './dexes.ts';

const coder = AbiCoder.defaultAbiCoder();

export interface PoolKey {
  /** Address 0 stands for the native coin. currency0 < currency1. */
  currency0: string;
  currency1: string;
  /** Fee in millionths (500 = 0.05 %). */
  fee: number;
  tickSpacing: number;
  hooks: string;
}

const KEY_TYPE = 'tuple(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)';

function keyTuple(key: PoolKey): [string, string, number, number, string] {
  return [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks];
}

/** PoolId: keccak256 of the ABI-encoded key (PoolIdLibrary). */
export function poolIdOf(key: PoolKey): string {
  const { currency0, currency1, fee, tickSpacing, hooks } = key;
  return keccak256(`0x${addressWord(currency0)}${addressWord(currency1)}${numberWord(fee)}${numberWord(tickSpacing)}${addressWord(hooks)}`);
}

/** The key of the pair (in any order) with the given fee and tick spacing; native coin as address 0. */
export function pairKey(a: string, b: string, fee: number, tickSpacing: number, hooks: string = ZeroAddress): PoolKey {
  const [currency0, currency1] = BigInt(a) < BigInt(b) ? [getAddress(a), getAddress(b)] : [getAddress(b), getAddress(a)];
  return { currency0, currency1, fee, tickSpacing, hooks: getAddress(hooks) };
}

/** What a list says of a pool's key beside its tokens (the pool directory, for pools without a position yet). */
export interface ListedV4Key {
  tokens: readonly [string, string];
  fee: number;
  tickSpacing: number;
  hooks: string;
}
const listedKeys = new Map<string, ListedV4Key>();

/** Notes the keys a list names, by pool id: a position manager only knows the pools it has a position in. */
export function listV4Keys(entries: Iterable<readonly [poolId: string, key: ListedV4Key]>): void {
  for (const [poolId, key] of entries) listedKeys.set(poolId, key);
}

/** The key a list names for a pool, if it is the pool's (it hashes to its id). */
function listedKey(poolId: string): PoolKey | undefined {
  const listed = listedKeys.get(poolId);
  if (!listed) return undefined;
  const key = pairKey(listed.tokens[0], listed.tokens[1], listed.fee, listed.tickSpacing, listed.hooks);
  return poolIdOf(key) === poolId ? key : undefined;
}

/**
 * The key of a pool from its parts and its two tokens, of which a list may name the wrapped coin (`weth`) where the pool
 * has the native one; undefined where neither hashes to its id.
 */
export function keyOfParts(poolId: string, [a, b]: readonly [string, string], { fee, tickSpacing, hooks }: { fee: number; tickSpacing: number; hooks: string }, weth?: string): PoolKey | undefined {
  return nativePairs(a, b, weth)
    .map(([x, y]) => pairKey(x, y, fee, tickSpacing, hooks))
    .find((key) => poolIdOf(key).toLowerCase() === poolId);
}

/** Two tokens as a list names them, and with the native coin where it names the wrapped one. */
export function nativePairs(a: string, b: string, weth?: string): [string, string][] {
  const native = (token: string) => (weth && token.toLowerCase() === weth.toLowerCase() ? ZeroAddress : token);
  return [[a, b], [native(a), native(b)]];
}

export function keyFromResult(value: { currency0: string; currency1: string; fee: bigint | number; tickSpacing: bigint | number; hooks: string }): PoolKey {
  return {
    currency0: getAddress(value.currency0),
    currency1: getAddress(value.currency1),
    fee: Number(value.fee),
    tickSpacing: Number(value.tickSpacing),
    hooks: getAddress(value.hooks),
  };
}

/**
 * The rights of a hook are the lowest 14 bits of its address (v4-core Hooks.sol). The lowest four are the "returns
 * delta" rights: with them a hook takes or adds tokens on every swap or liquidity change of the pool (beforeSwap,
 * afterSwap, afterAddLiquidity, afterRemoveLiquidity). Bits 8 to 11 call it before and after deposits and withdrawals,
 * where it can refuse (revert); bit 7 before a swap, where it can also set the fee of a pool with a dynamic one.
 */
const HOOK_RETURNS_DELTA_FLAGS = 0xfn;
const HOOK_SWAP_DELTA_FLAGS = 0xcn;
const HOOK_LIQUIDITY_FLAGS = 0xf03n;
const HOOK_BEFORE_SWAP_FLAG = 1n << 7n;
const HOOK_FLAG_NAMES: [bigint, string][] = [
  [1n << 3n, 'Tausche (vorher)'],
  [1n << 2n, 'Tausche (nachher)'],
  [1n << 1n, 'Einzahlungen'],
  [1n << 0n, 'Auszahlungen'],
];

/** The hook is never called for deposits and withdrawals: it can neither block them nor take anything of them. */
export function hookLeavesLiquidityAlone(hooks: string): boolean {
  return (BigInt(hooks) & HOOK_LIQUIDITY_FLAGS) === 0n;
}

/** The hook may take a part of every swap in the pool, on top of the pool's fee. */
export function hookTakesFromSwaps(hooks: string): boolean {
  return (BigInt(hooks) & HOOK_SWAP_DELTA_FLAGS) !== 0n;
}

/**
 * Why the bot does not manage a pool with this hook, undefined if it may: no hook, one without the rights to change
 * amounts, or one that may take from swaps but has no say at all in deposits and withdrawals (the money always comes
 * out as the pool has it; what a swap costs with the hook is measured before each one, see MAX_HOOK_SWAP_COST_PIPS).
 */
export function hookProblem(hooks: string): string | undefined {
  const bits = BigInt(hooks);
  if ((bits & HOOK_RETURNS_DELTA_FLAGS) === 0n || hookLeavesLiquidityAlone(hooks)) return undefined;
  const rights = HOOK_FLAG_NAMES.filter(([flag]) => (bits & flag) !== 0n).map(([, name]) => name);
  return (
    `Der Pool hat einen Hook (${getAddress(hooks)}), der die Beträge verändern darf (${rights.join(', ')}) und bei Ein- oder ` +
    'Auszahlungen mitredet. Solche Pools verwaltet der Bot nicht: der Hook könnte Token einbehalten oder eine Auszahlung sperren.'
  );
}

/**
 * True for a pool with the chain's own coin where nothing wraps that (Arc): the wallet holds the same dollars as the
 * token USDC, and the position manager cannot turn one into the other. Its pools with the token are ordinary ones.
 */
export const isUnwrappable = (chainId: string, key: Pick<PoolKey, 'currency0'>): boolean => isNativeCurrency(key.currency0) && chainInfo(chainId)?.gasToken !== undefined;

/** A swap in a pool whose hook takes a part may cost this much in all (fee and hook, in millionths), else the bot does not swap there. */
export const MAX_HOOK_SWAP_COST_PIPS = 30_000;

/** What a swap costs in a pool with a hook right now, in millionths of the amount. */
export interface HookFee {
  hook: string;
  /** The part the positions of the pool get. */
  lpPips: number;
  /** The part the hook keeps on top (0: it takes nothing). */
  hookPips: number;
  /** All of it, with Uniswap's own fee where that is on. */
  totalPips: number;
}

/**
 * "0,7 %" of millionths, as the fee of a pool is written everywhere: two digits (0,36 % and not 0,4 %), and all of them
 * below a tenth of a percent, where two are not enough (stable coins: 0,0005 %, which would be "0 %").
 */
export function pipsText(pips: number): string {
  // (two digits, as the fee of a pool is written everywhere else: 0,36 % and not 0,4 %)
  return `${(pips / 10_000).toLocaleString('de-DE', { maximumFractionDigits: pips < 1_000 ? 4 : 2 })} %`;
}

/** What the fee of a pool with a hook means for whoever puts money in, in one sentence each. */
export function hookFeeLines(fee: HookFee): string[] {
  return fee.hookPips > 0
    ? [
        `Jeder Tausch in diesem Pool kostet ${pipsText(fee.totalPips)}: ${pipsText(fee.lpPips)} bekommen die Einzahler, ${pipsText(fee.hookPips)} behält der Betreiber des Hooks.`,
        'Das zahlst auch du, wenn die App beim Anlegen oder der Bot beim Rebalance in diesem Pool tauscht. Ein- und Auszahlen kostet nichts extra, und sperren kann der Hook es nicht.',
        `Der Betreiber kann seinen Anteil jederzeit ändern. Kostet ein Tausch über ${pipsText(MAX_HOOK_SWAP_COST_PIPS)}, tauscht die App dort nicht mehr.`,
      ]
    : [`Die Gebühr dieses Pools setzt ein Hook, sie kann sich ändern: gerade ${pipsText(fee.totalPips)} je Tausch. Beim Ein- und Auszahlen hat er keine Rechte.`];
}

/** The hook takes too much of a swap: nothing was swapped. */
export class HookCostError extends Error {}

/** How much less than the pool's price a quote brings, in millionths; undefined where the output is too small to tell. */
export function spotLossPips(sqrtPriceX96: bigint, zeroForOne: boolean, amountIn: bigint, amountOut: bigint): number | undefined {
  if (amountIn <= 0n || sqrtPriceX96 <= 0n) return undefined;
  const priceX192 = sqrtPriceX96 * sqrtPriceX96;
  const atPrice = zeroForOne ? (amountIn * priceX192) >> 192n : (amountIn << 192n) / priceX192;
  if (atPrice < 10_000n) return undefined;
  return amountOut >= atPrice ? 0 : Number(((atPrice - amountOut) * 1_000_000n) / atPrice);
}

/** PositionInfo of the PositionManager: 200 bits pool id prefix | 24 bits tickUpper | 24 bits tickLower | 8 bits subscriber. */
export function decodePositionInfo(info: bigint): { tickLower: number; tickUpper: number; hasSubscriber: boolean; poolIdPrefix: string } {
  const int24 = (value: bigint) => {
    const raw = Number(value & 0xffffffn);
    return raw >= 0x800000 ? raw - 0x1000000 : raw;
  };
  return {
    tickLower: int24(info >> 8n),
    tickUpper: int24(info >> 32n),
    hasSubscriber: (info & 0xffn) !== 0n,
    poolIdPrefix: toBeHex(info >> 56n, 25),
  };
}

export function isNativeCurrency(currency: string): boolean {
  return BigInt(currency) === 0n;
}

// ---------------------------------------------------------------- exact math (TickMath, SqrtPriceMath, LiquidityAmounts)

const Q96 = 1n << 96n;
const MAX_UINT256 = (1n << 256n) - 1n;
export const MIN_SQRT_PRICE = 4295128739n;
export const MAX_SQRT_PRICE = 1461446703485210103287273052203988822378723970342n;

/** TickMath.getSqrtPriceAtTick: the exact sqrt price (Q64.96) of a tick, as the pools compute it. */
/** TickMath.getTickAtSqrtPrice: the tick at or below a Q64.96 sqrt price (exact; the float estimate is corrected). */
export function tickAtSqrtPriceX96(sqrtPriceX96: bigint): number {
  const estimate = Math.floor((2 * Math.log(Number(sqrtPriceX96) / 2 ** 96)) / Math.log(1.0001));
  let tick = Math.min(Math.max(estimate, -887272), 887271);
  while (tick < 887271 && sqrtPriceX96AtTick(tick + 1) <= sqrtPriceX96) tick++;
  while (tick > -887272 && sqrtPriceX96AtTick(tick) > sqrtPriceX96) tick--;
  return tick;
}

export function sqrtPriceX96AtTick(tick: number): bigint {
  if (!Number.isInteger(tick) || Math.abs(tick) > 887272) throw new Error(`Tick ${tick} außerhalb des gültigen Bereichs`);
  const abs = BigInt(Math.abs(tick));
  let ratio = (abs & 0x1n) !== 0n ? 0xfffcb933bd6fad37aa2d162d1a594001n : 0x100000000000000000000000000000000n;
  const steps: [bigint, bigint][] = [
    [0x2n, 0xfff97272373d413259a46990580e213an],
    [0x4n, 0xfff2e50f5f656932ef12357cf3c7fdccn],
    [0x8n, 0xffe5caca7e10e4e61c3624eaa0941cd0n],
    [0x10n, 0xffcb9843d60f6159c9db58835c926644n],
    [0x20n, 0xff973b41fa98c081472e6896dfb254c0n],
    [0x40n, 0xff2ea16466c96a3843ec78b326b52861n],
    [0x80n, 0xfe5dee046a99a2a811c461f1969c3053n],
    [0x100n, 0xfcbe86c7900a88aedcffc83b479aa3a4n],
    [0x200n, 0xf987a7253ac413176f2b074cf7815e54n],
    [0x400n, 0xf3392b0822b70005940c7a398e4b70f3n],
    [0x800n, 0xe7159475a2c29b7443b29c7fa6e889d9n],
    [0x1000n, 0xd097f3bdfd2022b8845ad8f792aa5825n],
    [0x2000n, 0xa9f746462d870fdf8a65dc1f90e061e5n],
    [0x4000n, 0x70d869a156d2a1b890bb3df62baf32f7n],
    [0x8000n, 0x31be135f97d08fd981231505542fcfa6n],
    [0x10000n, 0x9aa508b5b7a84e1c677de54f3e99bc9n],
    [0x20000n, 0x5d6af8dedb81196699c329225ee604n],
    [0x40000n, 0x2216e584f5fa1ea926041bedfe98n],
    [0x80000n, 0x48a170391f7dc42444e8fa2n],
  ];
  for (const [bit, factor] of steps) if ((abs & bit) !== 0n) ratio = (ratio * factor) >> 128n;
  if (tick > 0) ratio = MAX_UINT256 / ratio;
  return (ratio >> 32n) + ((ratio & 0xffffffffn) === 0n ? 0n : 1n);
}

function mulDiv(a: bigint, b: bigint, d: bigint): bigint {
  return (a * b) / d;
}

function mulDivUp(a: bigint, b: bigint, d: bigint): bigint {
  const product = a * b;
  return product / d + (product % d === 0n ? 0n : 1n);
}

/** LiquidityAmounts.getLiquidityForAmounts: the most liquidity the amounts pay for at the sqrt price. */
export function liquidityForAmounts(sqrtP: bigint, sqrtA: bigint, sqrtB: bigint, amount0: bigint, amount1: bigint): bigint {
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  const for0 = (low: bigint, high: bigint) => (high > low ? mulDiv(amount0, mulDiv(low, high, Q96), high - low) : 0n);
  const for1 = (low: bigint, high: bigint) => (high > low ? mulDiv(amount1, Q96, high - low) : 0n);
  if (sqrtP <= sqrtA) return for0(sqrtA, sqrtB);
  if (sqrtP < sqrtB) {
    const l0 = for0(sqrtP, sqrtB);
    const l1 = for1(sqrtA, sqrtP);
    return l0 < l1 ? l0 : l1;
  }
  return for1(sqrtA, sqrtB);
}

/**
 * Price move a deposit at Uniswap V4 allows before it fails (in percent, at most the slippage setting). V4 takes
 * liquidity, not amounts: the liquidity must fit the amounts at every price the pool may have when the deposit is
 * mined. In a narrow range a tiny price move changes the share of each token a lot (0.01 % of price can mean 1 % of
 * a token), so this band costs a little of the amounts (paid in by a top-up), and a price beyond it stops the deposit.
 */
export const DEPOSIT_PRICE_TOLERANCE_PERCENT = 0.05;

/** The most liquidity the amounts pay for at every price within ±tolerancePercent of sqrtP. */
export function liquidityWithinBand(
  sqrtP: bigint,
  sqrtA: bigint,
  sqrtB: bigint,
  amount0: bigint,
  amount1: bigint,
  tolerancePercent: number,
): bigint {
  const share = Math.min(Math.max(tolerancePercent, 0), 50) / 100;
  const scale = 10n ** 12n;
  const low = (sqrtP * BigInt(Math.floor(Math.sqrt(1 - share) * 1e12))) / scale;
  const high = (sqrtP * BigInt(Math.ceil(Math.sqrt(1 + share) * 1e12)) + scale - 1n) / scale;
  // the liquidity for token0 grows with the price, the one for token1 shrinks: the ends of the band are the worst
  const atLow = liquidityForAmounts(low, sqrtA, sqrtB, amount0, amount1);
  const atHigh = liquidityForAmounts(high, sqrtA, sqrtB, amount0, amount1);
  const atPrice = liquidityForAmounts(sqrtP, sqrtA, sqrtB, amount0, amount1);
  let result = atLow < atHigh ? atLow : atHigh;
  if (atPrice < result) result = atPrice;
  return result;
}

/**
 * Token amounts behind `liquidity` at the sqrt price (SqrtPriceMath): rounded up as a deposit pays them (`roundUp`),
 * rounded down as a withdrawal gets them.
 */
export function amountsForLiquidityExact(
  liquidity: bigint,
  sqrtP: bigint,
  sqrtA: bigint,
  sqrtB: bigint,
  roundUp: boolean,
): { amount0: bigint; amount1: bigint } {
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  const div = roundUp ? mulDivUp : mulDiv;
  const amount0 = (low: bigint, high: bigint) => {
    if (high <= low || liquidity === 0n) return 0n;
    // liquidity · (high − low) / high / low, in Q96
    const numerator = (liquidity << 96n) * (high - low);
    return roundUp ? mulDivUp(mulDivUp(numerator, 1n, high), 1n, low) : numerator / high / low;
  };
  const amount1 = (low: bigint, high: bigint) => (high > low ? div(liquidity, high - low, Q96) : 0n);
  if (sqrtP <= sqrtA) return { amount0: amount0(sqrtA, sqrtB), amount1: 0n };
  if (sqrtP < sqrtB) return { amount0: amount0(sqrtP, sqrtB), amount1: amount1(sqrtA, sqrtP) };
  return { amount0: 0n, amount1: amount1(sqrtA, sqrtB) };
}

/** Fees a position earned since its last change: (inside now − inside then) · liquidity / 2^128, with wrap-around. */
export function feesEarned(liquidity: bigint, insideNow: bigint, insideLast: bigint): bigint {
  const delta = (insideNow - insideLast) & MAX_UINT256;
  return (delta * liquidity) >> 128n;
}

// ---------------------------------------------------------------- calls

/** Actions of the PositionManager and the V4 swap router (v4-periphery Actions.sol). */
export const ACTIONS = {
  INCREASE_LIQUIDITY: 0x00,
  DECREASE_LIQUIDITY: 0x01,
  MINT_POSITION: 0x02,
  SWAP_EXACT_IN_SINGLE: 0x06,
  SETTLE: 0x0b,
  SETTLE_ALL: 0x0c,
  TAKE: 0x0e,
  TAKE_ALL: 0x0f,
  TAKE_PAIR: 0x11,
  CLOSE_CURRENCY: 0x12,
  SWEEP: 0x14,
  WRAP: 0x15,
  UNWRAP: 0x16,
} as const;

/** Commands of the UniversalRouter (Commands.sol). */
export const COMMANDS = {
  PERMIT2_TRANSFER_FROM: 0x02,
  PERMIT2_PERMIT: 0x0a,
  WRAP_ETH: 0x0b,
  UNWRAP_WETH: 0x0c,
  V4_SWAP: 0x10,
} as const;

/** ActionConstants: the caller, the contract itself, its whole balance and "the open delta". */
export const MSG_SENDER = '0x0000000000000000000000000000000000000001';
export const ADDRESS_THIS = '0x0000000000000000000000000000000000000002';
export const CONTRACT_BALANCE = 1n << 255n;
const OPEN_DELTA = 0n;

class ActionList {
  readonly actions: number[] = [];
  readonly params: string[] = [];

  add(action: number, types: string[], values: unknown[]): this {
    this.actions.push(action);
    this.params.push(coder.encode(types, values));
    return this;
  }

  /** abi.encode(bytes actions, bytes[] params): the unlock data of modifyLiquidities and the input of V4_SWAP. */
  encode(): string {
    return coder.encode(['bytes', 'bytes[]'], [Uint8Array.from(this.actions), this.params]);
  }
}

const npmIface = lazyInterface(V4_POSITION_MANAGER_ABI);
const routerIface = lazyInterface(UNIVERSAL_ROUTER_ABI);

function modifyLiquidities(list: ActionList, deadline: bigint): string {
  return npmIface.encodeFunctionData('modifyLiquidities', [list.encode(), deadline]);
}

export interface WithdrawInput {
  tokenId: bigint;
  /** 0: only collects the fees. */
  liquidity: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  key: PoolKey;
  /** WETH of the PositionManager: the native coin of the pool is paid out as WETH. */
  weth: string;
  deadline: bigint;
}

/** Withdraws liquidity (and the fees, which V4 always pays out with it) to the caller. */
export function withdrawData(input: WithdrawInput): string {
  const { key } = input;
  const list = new ActionList().add(
    ACTIONS.DECREASE_LIQUIDITY,
    ['uint256', 'uint256', 'uint128', 'uint128', 'bytes'],
    [input.tokenId, input.liquidity, input.amount0Min, input.amount1Min, '0x'],
  );
  if (isNativeCurrency(key.currency0)) {
    // the coins come to the PositionManager, are wrapped there and the WETH goes to the caller
    list
      .add(ACTIONS.TAKE, ['address', 'address', 'uint256'], [ZeroAddress, ADDRESS_THIS, OPEN_DELTA])
      .add(ACTIONS.TAKE, ['address', 'address', 'uint256'], [key.currency1, MSG_SENDER, OPEN_DELTA])
      .add(ACTIONS.WRAP, ['uint256'], [CONTRACT_BALANCE])
      .add(ACTIONS.SWEEP, ['address', 'address'], [input.weth, MSG_SENDER]);
  } else {
    list.add(ACTIONS.TAKE_PAIR, ['address', 'address', 'address'], [key.currency0, key.currency1, MSG_SENDER]);
  }
  return modifyLiquidities(list, input.deadline);
}

export interface DepositInput {
  key: PoolKey;
  liquidity: bigint;
  /** Most the deposit may take of each token (for the native coin: the WETH it unwraps). */
  amount0Max: bigint;
  amount1Max: bigint;
  weth: string;
  deadline: bigint;
  /** A new position for `owner`, or more liquidity for `tokenId`. */
  mint?: { tickLower: number; tickUpper: number; owner: string };
  tokenId?: bigint;
}

/**
 * Mint or increase. ERC-20 tokens are paid from the caller through Permit2 (the PositionManager needs a Permit2
 * allowance). For the native coin, `amount0Max` WETH goes to the PoolManager and straight back to the
 * PositionManager, which unwraps it, pays what the position needs and returns the rest as WETH.
 */
export function depositData(input: DepositInput): string {
  const { key } = input;
  const native = isNativeCurrency(key.currency0);
  const list = new ActionList();
  if (native && input.amount0Max > 0n) {
    list
      .add(ACTIONS.SETTLE, ['address', 'uint256', 'bool'], [input.weth, input.amount0Max, true])
      .add(ACTIONS.TAKE, ['address', 'address', 'uint256'], [input.weth, ADDRESS_THIS, OPEN_DELTA])
      .add(ACTIONS.UNWRAP, ['uint256'], [input.amount0Max]);
  }
  if (input.mint) {
    list.add(
      ACTIONS.MINT_POSITION,
      [KEY_TYPE, 'int24', 'int24', 'uint256', 'uint128', 'uint128', 'address', 'bytes'],
      [keyTuple(key), input.mint.tickLower, input.mint.tickUpper, input.liquidity, input.amount0Max, input.amount1Max, input.mint.owner, '0x'],
    );
  } else {
    if (input.tokenId === undefined) throw new Error('depositData: tokenId oder mint fehlt');
    list.add(
      ACTIONS.INCREASE_LIQUIDITY,
      ['uint256', 'uint256', 'uint128', 'uint128', 'bytes'],
      [input.tokenId, input.liquidity, input.amount0Max, input.amount1Max, '0x'],
    );
  }
  // CLOSE_CURRENCY pays a debt or takes a credit (fees an increase collected): never fails on either sign
  list.add(ACTIONS.CLOSE_CURRENCY, ['address'], [key.currency0]).add(ACTIONS.CLOSE_CURRENCY, ['address'], [key.currency1]);
  if (native && input.amount0Max > 0n) {
    list.add(ACTIONS.WRAP, ['uint256'], [CONTRACT_BALANCE]).add(ACTIONS.SWEEP, ['address', 'address'], [input.weth, MSG_SENDER]);
  }
  return modifyLiquidities(list, input.deadline);
}

export interface V4SwapInput {
  key: PoolKey;
  zeroForOne: boolean;
  amountIn: bigint;
  amountOutMinimum: bigint;
  weth: string;
  deadline: bigint;
  /**
   * The router checks a minimum price per hop (universal-router after 2.1): its ExactInputSingleParams carry
   * minHopPriceX36 before hookData. Sent as 0 (no price check; amountOutMinimum still applies). A router decodes
   * only its own layout: the other one reverts without a reason.
   */
  hopPrice?: boolean;
  /** A signed Permit2 allowance for the router (PERMIT2_PERMIT before the swap) instead of an approval transaction. */
  permit?: SignedPermit;
  /**
   * Pays first and swaps what arrived: a token that keeps part of every transfer (a tax) brings the pool less than the
   * amount, and the usual order (swap, then pay what is owed) ends with a debt nobody pays (CurrencyNotSettled).
   */
  settleFirst?: boolean;
}

const SWAP_SINGLE_TYPE = `tuple(${KEY_TYPE} poolKey, bool zeroForOne, uint128 amountIn, uint128 amountOutMinimum, bytes hookData)`;
const SWAP_SINGLE_HOP_PRICE_TYPE =
  `tuple(${KEY_TYPE} poolKey, bool zeroForOne, uint128 amountIn, uint128 amountOutMinimum, uint256 minHopPriceX36, bytes hookData)`;

/** Selector of V4TooLittleReceivedPerHopSingle(uint256,uint256): only routers with the per-hop price check have it. */
const HOP_PRICE_ERROR = '4713c18b';

/** Whether a UniversalRouter (its runtime code) decodes swaps with the per-hop minimum price. */
export function routerChecksHopPrice(code: string): boolean {
  const hex = code.toLowerCase().replace(/^0x/, '');
  for (let at = hex.indexOf(HOP_PRICE_ERROR); at >= 0; at = hex.indexOf(HOP_PRICE_ERROR, at + 1)) {
    if (at % 2 === 0) return true;
  }
  return false;
}

/**
 * Swap of `amountIn` in one pool through the UniversalRouter; tokens are pulled through Permit2 (the router needs a
 * Permit2 allowance). The native coin goes in as WETH (unwrapped by the router) and comes out as WETH.
 */
export function swapData(input: V4SwapInput): string {
  const { key, zeroForOne } = input;
  const native = isNativeCurrency(key.currency0);
  const [currencyIn, currencyOut] = zeroForOne ? [key.currency0, key.currency1] : [key.currency1, key.currency0];
  // (the gas coin itself has no tax)
  const settleFirst = input.settleFirst === true && !(native && zeroForOne);
  const swap = new ActionList();
  if (settleFirst) swap.add(ACTIONS.SETTLE, ['address', 'uint256', 'bool'], [currencyIn, input.amountIn, true]);
  // an amount of 0 (OPEN_DELTA) is all that was paid in
  const amountIn = settleFirst ? OPEN_DELTA : input.amountIn;
  swap.add(
    ACTIONS.SWAP_EXACT_IN_SINGLE,
    [input.hopPrice ? SWAP_SINGLE_HOP_PRICE_TYPE : SWAP_SINGLE_TYPE],
    [
      input.hopPrice
        ? [keyTuple(key), zeroForOne, amountIn, input.amountOutMinimum, 0n, '0x']
        : [keyTuple(key), zeroForOne, amountIn, input.amountOutMinimum, '0x'],
    ],
  );
  const commands: number[] = [];
  const inputs: string[] = [];
  if (native && zeroForOne) {
    commands.push(COMMANDS.PERMIT2_TRANSFER_FROM, COMMANDS.UNWRAP_WETH);
    inputs.push(
      coder.encode(['address', 'address', 'uint160'], [input.weth, ADDRESS_THIS, input.amountIn]),
      coder.encode(['address', 'uint256'], [ADDRESS_THIS, input.amountIn]),
    );
    swap
      .add(ACTIONS.SETTLE, ['address', 'uint256', 'bool'], [ZeroAddress, OPEN_DELTA, false])
      .add(ACTIONS.TAKE_ALL, ['address', 'uint256'], [currencyOut, input.amountOutMinimum]);
    commands.push(COMMANDS.V4_SWAP);
    inputs.push(swap.encode());
  } else if (native) {
    if (!settleFirst) swap.add(ACTIONS.SETTLE_ALL, ['address', 'uint256'], [currencyIn, input.amountIn]);
    swap.add(ACTIONS.TAKE, ['address', 'address', 'uint256'], [ZeroAddress, ADDRESS_THIS, OPEN_DELTA]);
    commands.push(COMMANDS.V4_SWAP, COMMANDS.WRAP_ETH);
    inputs.push(swap.encode(), coder.encode(['address', 'uint256'], [MSG_SENDER, CONTRACT_BALANCE]));
  } else {
    if (!settleFirst) swap.add(ACTIONS.SETTLE_ALL, ['address', 'uint256'], [currencyIn, input.amountIn]);
    swap.add(ACTIONS.TAKE_ALL, ['address', 'uint256'], [currencyOut, input.amountOutMinimum]);
    commands.push(COMMANDS.V4_SWAP);
    inputs.push(swap.encode());
  }
  if (input.permit) {
    // the allowance first: the swap pulls the tokens through Permit2 right after it
    commands.unshift(COMMANDS.PERMIT2_PERMIT);
    inputs.unshift(coder.encode([PERMIT_SINGLE_TYPE, 'bytes'], [permitSingleTuple(input.permit), input.permit.signature]));
  }
  return routerIface.encodeFunctionData('execute', [Uint8Array.from(commands), inputs, input.deadline]);
}

// ---------------------------------------------------------------- reading

export interface V4Addresses {
  positionManager: string;
  stateView: string;
  quoter: string;
  /** The UniversalRouter. */
  swapRouter: string;
}

export interface V4Position {
  tokenId: bigint;
  key: PoolKey;
  poolId: string;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
}

/** Contracts of Uniswap V4 on one chain, and what the bot reads from them. */
export class UniswapV4 {
  readonly npm: Contract;
  readonly stateView: Contract;
  readonly quoter: Contract;
  readonly router: Contract;
  readonly permit2: Contract;
  /** Wrapped native coin of the PositionManager (WETH, WBNB …): stands for the native coin in the wallet. */
  weth = '';
  /** The UniversalRouter decodes swaps with a per-hop minimum price (`V4SwapInput.hopPrice`). */
  hopPrice = false;
  private readonly keys = new Map<string, PoolKey>();
  private readonly hookFees = new Map<string, { at: number; fee: Promise<HookFee> }>();
  private manager?: Promise<string>;

  constructor(
    readonly addresses: V4Addresses,
    readonly provider: Provider,
  ) {
    this.npm = new Contract(addresses.positionManager, V4_POSITION_MANAGER_ABI, provider);
    this.stateView = new Contract(addresses.stateView, V4_STATE_VIEW_ABI, provider);
    this.quoter = new Contract(addresses.quoter, V4_QUOTER_ABI, provider);
    this.router = new Contract(addresses.swapRouter, UNIVERSAL_ROUTER_ABI, provider);
    this.permit2 = new Contract(PERMIT2, PERMIT2_ABI, provider);
  }

  /**
   * Checks that all contracts belong to the same PoolManager; returns a German error text or undefined. `chain`: the name of
   * the chain these contracts are known to be on, so a node without them is at fault (thrown).
   */
  async init(chain?: string): Promise<string | undefined> {
    const { positionManager, stateView, quoter, swapRouter } = this.addresses;
    if (!stateView || !quoter || !swapRouter) return 'Für Uniswap V4 fehlen StateView, Quoter oder Universal Router.';
    if ((await this.provider.getCode(positionManager)) === '0x') {
      if (chain) throw contractNotYet(chain, 'den Uniswap V4-Position-Manager');
      return `Unter ${positionManager} gibt es keinen Uniswap-V4-Position-Manager. Stimmt die RPC-URL?`;
    }
    const [manager, viewManager, quoterManager, routerManager, permit2, weth, routerCode] = await Promise.all([
      this.npm.poolManager(),
      this.stateView.poolManager(),
      this.quoter.poolManager(),
      this.router.poolManager(),
      this.npm.permit2(),
      this.npm.WETH9(),
      this.provider.getCode(swapRouter),
    ]);
    const pm = getAddress(manager);
    if (getAddress(viewManager) !== pm || getAddress(quoterManager) !== pm || getAddress(routerManager) !== pm) {
      return 'StateView, Quoter, Router und Position-Manager von Uniswap V4 gehören zu verschiedenen PoolManagern.';
    }
    if (getAddress(permit2) !== getAddress(PERMIT2)) return `Der Uniswap-V4-Position-Manager nutzt ein unbekanntes Permit2 (${permit2}).`;
    this.weth = getAddress(weth);
    this.hopPrice = routerChecksHopPrice(routerCode);
    return undefined;
  }

  /** The contract that holds the money of all pools; asked again where it was not answered. */
  poolManager(): Promise<string> {
    this.manager ??= (this.npm.poolManager() as Promise<string>).catch((error: unknown) => {
      this.manager = undefined;
      throw error;
    });
    return this.manager;
  }

  /** The token the wallet holds for a currency of a pool: WETH for the native coin. */
  bookToken(currency: string): string {
    return isNativeCurrency(currency) ? this.weth : getAddress(currency);
  }

  /** The position, or undefined if the PositionManager does not know it (never minted, or burned). */
  async position(tokenId: bigint): Promise<V4Position | undefined> {
    const [{ poolKey, info }, liquidity] = await Promise.all([
      this.npm.getPoolAndPositionInfo(tokenId) as Promise<{ poolKey: Parameters<typeof keyFromResult>[0]; info: bigint }>,
      this.npm.getPositionLiquidity(tokenId) as Promise<bigint>,
    ]);
    if (BigInt(info) === 0n || Number(poolKey.tickSpacing) === 0) return undefined;
    const key = keyFromResult(poolKey);
    const poolId = poolIdOf(key);
    this.keys.set(poolId, key);
    const decoded = decodePositionInfo(BigInt(info));
    return { tokenId, key, poolId, tickLower: decoded.tickLower, tickUpper: decoded.tickUpper, liquidity };
  }

  /** Remembers the key of a pool (a Fables hook names it for its ranges). */
  rememberKey(key: PoolKey): void {
    this.keys.set(poolIdOf(key), key);
  }

  /** Key of a pool by id (known from a position or a list, or stored in the PositionManager for its positions' pools). */
  async poolKey(poolId: string): Promise<PoolKey> {
    const cached = this.keys.get(poolId) ?? listedKey(poolId);
    if (cached) return cached;
    const stored = await this.npm.poolKeys(poolId.slice(0, 2 + 50));
    const key = keyFromResult(stored);
    if (key.tickSpacing === 0 || poolIdOf(key) !== poolId) throw new Error(`Uniswap-V4-Pool ${poolId} ist unbekannt.`);
    this.keys.set(poolId, key);
    return key;
  }

  /**
   * Price, tick and the fee a swap pays: the LP fee plus Uniswap's protocol fee where it is switched on (the larger
   * of both directions; the LPs earn only the LP fee).
   */
  async slot0(poolId: string): Promise<{ sqrtPriceX96: bigint; tick: number; fee: number }> {
    const slot0 = await this.stateView.getSlot0(poolId);
    const protocolFee = Number(slot0.protocolFee);
    const lpFee = Number(slot0.lpFee);
    return {
      sqrtPriceX96: slot0.sqrtPriceX96 as bigint,
      tick: Number(slot0.tick),
      fee: Math.max(swapFeePips(protocolFee, lpFee, true), swapFeePips(protocolFee, lpFee, false)),
    };
  }

  /** Fees the position earned and would get with its next change (V4 pays them out with every change). */
  async feesOwed(position: Pick<V4Position, 'tokenId' | 'poolId' | 'tickLower' | 'tickUpper'>): Promise<{ amount0: bigint; amount1: bigint }> {
    const salt = zeroPadValue(toBeHex(position.tokenId), 32);
    return this.feesOwedAt(this.addresses.positionManager, salt, position.poolId, position.tickLower, position.tickUpper);
  }

  /** Fees a liquidity position of the PoolManager (owner and salt) earned since its last change. */
  async feesOwedAt(owner: string, salt: string, poolId: string, tickLower: number, tickUpper: number): Promise<{ amount0: bigint; amount1: bigint }> {
    const [info, inside] = await Promise.all([
      this.stateView.getPositionInfo(poolId, owner, tickLower, tickUpper, salt),
      this.stateView.getFeeGrowthInside(poolId, tickLower, tickUpper),
    ]);
    const liquidity = info.liquidity as bigint;
    return {
      amount0: feesEarned(liquidity, inside.feeGrowthInside0X128 as bigint, info.feeGrowthInside0LastX128 as bigint),
      amount1: feesEarned(liquidity, inside.feeGrowthInside1X128 as bigint, info.feeGrowthInside1LastX128 as bigint),
    };
  }

  /** Active liquidity and global fee growth of a pool (for the fee APR). */
  /** Active liquidity and fee growth of a pool, now or at a past block. */
  async feeGrowth(poolId: string, blockTag?: number): Promise<[bigint, bigint, bigint]> {
    const at = blockTag !== undefined ? [{ blockTag }] : [];
    const [liquidity, globals] = await Promise.all([this.stateView.getLiquidity(poolId, ...at), this.stateView.getFeeGrowthGlobals(poolId, ...at)]);
    return [liquidity as bigint, globals.feeGrowthGlobal0 as bigint, globals.feeGrowthGlobal1 as bigint];
  }

  /**
   * Output of a swap and the price after it. The V4 quoter does not tell the price after: it comes from the marginal
   * rate of a second quote for 0.1 % more (exact across initialized ticks, which the price of one quote with the
   * liquidity in range is not), else from the liquidity in range. `withPriceAfter` false: one quote only. Where a hook
   * takes more than MAX_HOOK_SWAP_COST_PIPS it throws a HookCostError; with `anyCost` the answer says so instead
   * (`tooDear`: what the swap costs there), for somebody who chooses the way himself.
   */
  async quote(
    key: PoolKey,
    zeroForOne: boolean,
    amountIn: bigint,
    from: string,
    withPriceAfter = true,
    anyCost = false,
  ): Promise<{ amountOut: bigint; sqrtPriceX96After: bigint; hookCostPips?: number; tooDear?: number }> {
    const poolId = poolIdOf(key);
    const quoteOf = (amount: bigint) =>
      this.quoter.quoteExactInputSingle
        .staticCall({ poolKey: keyTuple(key), zeroForOne, exactAmount: amount, hookData: '0x' }, { from })
        .then((result: { amountOut: bigint }) => result.amountOut as bigint);
    const extra = amountIn / MARGINAL_PART > 0n ? amountIn / MARGINAL_PART : 1n;
    // a dynamic fee (Fables …) is the hook's at every swap, not the pool's stored one: read it off a small quote
    const takes = hookTakesFromSwaps(key.hooks);
    const dynamic = takes || (withPriceAfter && (key.fee & DYNAMIC_FEE_FLAG) !== 0);
    const small = amountIn / FEE_PROBE_PART > 0n ? amountIn / FEE_PROBE_PART : 1n;
    const [amountOut, slot0, liquidity, more, probe] = await Promise.all([
      quoteOf(amountIn),
      this.stateView.getSlot0(poolId),
      this.stateView.getLiquidity(poolId) as Promise<bigint>,
      // a second quote that fails (too little liquidity for more) leaves the estimate from the liquidity in range
      withPriceAfter ? quoteOf(amountIn + extra).catch(() => undefined) : undefined,
      dynamic ? quoteOf(small).catch(() => undefined) : undefined,
    ]);
    const sqrtPriceX96 = slot0.sqrtPriceX96 as bigint;
    const implied = probe === undefined ? undefined : impliedFeePips(sqrtPriceX96, liquidity, zeroForOne, small, probe);
    const fee = implied ?? swapFeePips(Number(slot0.protocolFee), Number(slot0.lpFee), zeroForOne);
    const marginal =
      more === undefined ? undefined : marginalPriceAfter(sqrtPriceX96, zeroForOne, extra, more - amountOut, fee);
    const sqrtPriceX96After = marginal ?? priceAfter(sqrtPriceX96, liquidity, zeroForOne, amountOut);
    if (!takes) return { amountOut, sqrtPriceX96After };
    // what a swap costs here with the hook's part: off the small quote, which hardly moves the price; and the whole
    // amount may bring no less than the price after it says (a hook could charge big swaps more)
    const hookCostPips = (probe === undefined ? undefined : spotLossPips(sqrtPriceX96, zeroForOne, small, probe)) ?? spotLossPips(sqrtPriceX96, zeroForOne, amountIn, amountOut);
    const worst = zeroForOne ? (sqrtPriceX96After < sqrtPriceX96 ? sqrtPriceX96After : sqrtPriceX96) : sqrtPriceX96After > sqrtPriceX96 ? sqrtPriceX96After : sqrtPriceX96;
    const cost = Math.max(hookCostPips ?? 0, spotLossPips(worst, zeroForOne, amountIn, amountOut) ?? 0);
    if (cost > MAX_HOOK_SWAP_COST_PIPS && !anyCost) {
      throw new HookCostError(
        `Der Hook des Pools nimmt gerade zu viel: Ein Tausch dort kostet ${(cost / 10_000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %. ` +
          `Über ${MAX_HOOK_SWAP_COST_PIPS / 10_000} % tauscht der Bot in diesem Pool nicht.`,
      );
    }
    return { amountOut, sqrtPriceX96After, ...(hookCostPips !== undefined ? { hookCostPips } : {}), ...(cost > MAX_HOOK_SWAP_COST_PIPS ? { tooDear: cost } : {}) };
  }

  /** What a swap brings less than the price of the pool now promises, in pips (undefined: too small to tell). */
  async spotLoss(key: PoolKey, zeroForOne: boolean, amountIn: bigint, amountOut: bigint): Promise<number | undefined> {
    return spotLossPips((await this.stateView.getSlot0(poolIdOf(key))).sqrtPriceX96 as bigint, zeroForOne, amountIn, amountOut);
  }

  /**
   * The fee of a pool's positions in millionths. A dynamic one is the hook's: it names it when asked before a swap (as
   * the PoolManager asks it), else the one stored in the pool counts.
   */
  async lpFee(key: PoolKey): Promise<number> {
    if ((key.fee & DYNAMIC_FEE_FLAG) === 0) return key.fee;
    const slot0 = await this.stateView.getSlot0(poolIdOf(key));
    const stored = Number(slot0.lpFee);
    if ((BigInt(key.hooks) & HOOK_BEFORE_SWAP_FLAG) === 0n) return stored;
    try {
      const manager = await this.poolManager();
      const data = BEFORE_SWAP_ABI.encodeFunctionData('beforeSwap', [manager, keyTuple(key), [true, -1_000_000n, MIN_SQRT_PRICE + 1n], '0x']);
      const answer = await this.provider.call({ to: key.hooks, from: manager, data });
      const fee = Number(BEFORE_SWAP_ABI.decodeFunctionResult('beforeSwap', answer)[2]);
      return (fee & OVERRIDE_FEE_FLAG) !== 0 ? fee & 0x3fffff & ~OVERRIDE_FEE_FLAG : stored;
    } catch {
      return stored;
    }
  }

  /**
   * What a swap costs in a pool with a hook now (undefined: no hook): the fee the positions get and, measured by a
   * small quote each way, what the hook takes on top. Kept for HOOK_FEE_MS. Throws if the pool cannot be quoted.
   */
  hookFee(key: PoolKey): Promise<HookFee> | undefined {
    if (key.hooks === ZeroAddress) return undefined;
    const poolId = poolIdOf(key);
    const known = this.hookFees.get(poolId);
    if (known && Date.now() - known.at < HOOK_FEE_MS) return known.fee;
    const fee = this.readHookFee(key, poolId);
    this.hookFees.set(poolId, { at: Date.now(), fee });
    fee.catch(() => this.hookFees.delete(poolId));
    return fee;
  }

  private async readHookFee(key: PoolKey, poolId: string): Promise<HookFee> {
    const [slot0, liquidity, lpPips] = await Promise.all([this.stateView.getSlot0(poolId), this.stateView.getLiquidity(poolId) as Promise<bigint>, this.lpFee(key)]);
    const protocolFee = Number(slot0.protocolFee);
    const poolPips = Math.max(swapFeePips(protocolFee, lpPips, true), swapFeePips(protocolFee, lpPips, false));
    if (!hookTakesFromSwaps(key.hooks)) return { hook: key.hooks, lpPips, hookPips: 0, totalPips: poolPips };
    const sqrtPriceX96 = slot0.sqrtPriceX96 as bigint;
    // amounts that move the price by a hundredth of a percent
    const amounts: [boolean, bigint][] = [
      [true, (liquidity << 96n) / sqrtPriceX96 / 20_000n],
      [false, (liquidity * sqrtPriceX96) / 20_000n >> 96n],
    ];
    const read = await Promise.allSettled(
      amounts.map(async ([zeroForOne, amountIn]) => {
        const amountOut = (await this.quoter.quoteExactInputSingle.staticCall({ poolKey: keyTuple(key), zeroForOne, exactAmount: amountIn, hookData: '0x' })).amountOut as bigint;
        return impliedFeePips(sqrtPriceX96, liquidity, zeroForOne, amountIn, amountOut) ?? spotLossPips(sqrtPriceX96, zeroForOne, amountIn, amountOut);
      }),
    );
    const costs = read.flatMap((entry) => (entry.status === 'fulfilled' && entry.value !== undefined ? [entry.value] : []));
    if (!costs.length) throw (read.find((entry) => entry.status === 'rejected') as PromiseRejectedResult | undefined)?.reason ?? new Error('keine Liquidität am Preis');
    // a hook may charge one way only: the dearer one counts; a hundredth of a percent is rounding
    const totalPips = Math.max(poolPips, Math.round(Math.max(...costs) / 100) * 100);
    const hookPips = totalPips - poolPips;
    return { hook: key.hooks, lpPips, hookPips: hookPips > 100 ? hookPips : 0, totalPips };
  }

  /** Permit2 allowance of `owner` for `token` to `spender`, 0 once expired. */
  async permit2Allowance(
    owner: string,
    token: string,
    spender: string,
    blockTag: number | 'latest' = 'latest',
  ): Promise<{ amount: bigint; expiration: number; nonce: number }> {
    const result = await this.permit2.allowance(owner, token, spender, { blockTag });
    return { amount: result.amount as bigint, expiration: Number(result.expiration), nonce: Number(result.nonce) };
  }
}

/** The second quote asks for this part more (1/1000 = 0.1 %). */
export const MARGINAL_PART = 1000n;
/** What a hook takes is asked again after this long. */
const HOOK_FEE_MS = 5 * 60_000;
/** beforeSwap answers with the fee of this swap where this bit is set (LPFeeLibrary.OVERRIDE_FEE_FLAG). */
const OVERRIDE_FEE_FLAG = 0x400000;
const BEFORE_SWAP_ABI = new Interface([
  'function beforeSwap(address sender, tuple(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) key, tuple(bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96) params, bytes hookData) returns (bytes4, int256, uint24)',
]);
/** A key's fee with this bit is dynamic: the hook sets it (LPFeeLibrary.DYNAMIC_FEE_FLAG). */
export const DYNAMIC_FEE_FLAG = 0x800000;
/** The quote that tells a dynamic fee is for this part of the amount (small enough to cross no tick). */
const FEE_PROBE_PART = 100n;
/** Below this many units of output difference the marginal rate is too coarse. */
const MARGINAL_MIN_OUT = 10_000n;
const PIPS = 1_000_000n;

/**
 * Fee a swap pays in pips: the LP fee and the protocol fee of the direction (12 bits each in `protocolFee`), as
 * ProtocolFeeLibrary.calculateSwapFee of v4-core computes it.
 */
export function swapFeePips(protocolFee: number, lpFee: number, zeroForOne: boolean): number {
  const protocol = zeroForOne ? protocolFee & 0xfff : (protocolFee >> 12) & 0xfff;
  const lp = lpFee & 0xffffff;
  return protocol + lp - Math.floor((protocol * lp) / 1_000_000);
}

/**
 * Sqrt price at the end of a swap from the marginal rate: `extraOut` more for `extraIn` more input is the price
 * there, less the fee. Undefined if the difference is too small to be exact. Never beyond the price before.
 */
export function marginalPriceAfter(
  sqrtPriceX96: bigint,
  zeroForOne: boolean,
  extraIn: bigint,
  extraOut: bigint,
  feePips: number,
): bigint | undefined {
  if (extraIn <= 0n || extraOut < MARGINAL_MIN_OUT || feePips >= 1_000_000) return undefined;
  const keep = PIPS - BigInt(feePips);
  // price = token1 per token0: zeroForOne pays token0 and gets token1, the other way round the inverse
  const priceX192 = zeroForOne
    ? (extraOut * PIPS << 192n) / (extraIn * keep)
    : (extraIn * keep << 192n) / (extraOut * PIPS);
  const after = sqrtBig(priceX192);
  if (after <= 0n) return undefined;
  return zeroForOne ? (after < sqrtPriceX96 ? after : sqrtPriceX96) : after > sqrtPriceX96 ? after : sqrtPriceX96;
}

function sqrtBig(value: bigint): bigint {
  if (value < 2n) return value;
  let x = BigInt(Math.floor(Math.sqrt(Number(value))));
  // Newton steps from the float estimate
  for (;;) {
    const next = (x + value / x) >> 1n;
    if (next >= x && next - x <= 1n) return next * next <= value ? next : x;
    if (x >= next && x - next <= 1n) return x * x <= value ? x : next;
    x = next;
  }
}

/**
 * The fee in pips a quote of `amountIn` → `amountOut` paid, from the pool's price and liquidity in range (no tick
 * crossed): the input that moves the price as far as the output did, against the input. Undefined where the output is
 * too small to tell it (rounding) or the numbers do not fit.
 */
export function impliedFeePips(sqrtPriceX96: bigint, liquidity: bigint, zeroForOne: boolean, amountIn: bigint, amountOut: bigint): number | undefined {
  if (liquidity === 0n || amountIn <= 0n || amountOut < 1000n) return undefined;
  const L = Number(liquidity);
  const sqrtP = Number(sqrtPriceX96) / 2 ** 96;
  const out = Number(amountOut);
  let used: number;
  if (zeroForOne) {
    // token1 out moves √P down by Δy / L; token0 in (after the fee) is L·(1/√P' − 1/√P)
    const next = sqrtP - out / L;
    if (!(next > 0)) return undefined;
    used = L * (1 / next - 1 / sqrtP);
  } else {
    // token0 out moves 1/√P up by Δx / L; token1 in (after the fee) is L·(√P' − √P)
    const inverse = 1 / sqrtP - out / L;
    if (!(inverse > 0)) return undefined;
    used = L * (1 / inverse - sqrtP);
  }
  const fee = Math.round((1 - used / Number(amountIn)) * 1_000_000);
  return Number.isFinite(fee) && fee >= 0 && fee < 1_000_000 ? fee : undefined;
}

/** Sqrt price after taking `amountOut` out of a pool with `liquidity` in range (no tick crossed). */
export function priceAfter(sqrtPriceX96: bigint, liquidity: bigint, zeroForOne: boolean, amountOut: bigint): bigint {
  if (liquidity === 0n) return zeroForOne ? MIN_SQRT_PRICE : MAX_SQRT_PRICE;
  if (zeroForOne) {
    // token1 out: Δ√P = Δy / L
    const next = sqrtPriceX96 - (amountOut << 96n) / liquidity;
    return next > MIN_SQRT_PRICE ? next : MIN_SQRT_PRICE;
  }
  // token0 out: Δ(1/√P) = −Δx / L, so √P' = L·√P / (L − Δx·√P)
  const denominator = (liquidity << 96n) - amountOut * sqrtPriceX96;
  if (denominator <= 0n) return MAX_SQRT_PRICE;
  const next = ((liquidity << 96n) * sqrtPriceX96) / denominator;
  return next < MAX_SQRT_PRICE ? next : MAX_SQRT_PRICE;
}

/** The usual hook-less pools of a pair (for prices); the native coin counts for WETH as well. */
export function candidateKeys(a: string, b: string, weth?: string): PoolKey[] {
  const variants: [string, string][] = [[a, b]];
  if (weth) {
    const w = getAddress(weth);
    if (getAddress(a) === w) variants.push([ZeroAddress, b]);
    if (getAddress(b) === w) variants.push([a, ZeroAddress]);
  }
  const keys: PoolKey[] = [];
  for (const [x, y] of variants) for (const { fee, tickSpacing } of UNISWAP_V4_KEYS) keys.push(pairKey(x, y, fee, tickSpacing));
  return keys;
}

/**
 * Hook-less pools of a pair a pool list names (DefiLlama writes the native coin as address 0): the native coin and
 * its wrapped token both, and for a fee outside the usual four the tick spacing the Uniswap app gives it
 * (fee / 50, at least 1). ETH/WETH itself is no pair.
 */
export function keysForPair(a: string, b: string, weth: string | undefined, fee?: number): PoolKey[] {
  const w = weth ? getAddress(weth) : undefined;
  const sides = (token: string): string[] => {
    if (isNativeCurrency(token)) return w ? [ZeroAddress, w] : [ZeroAddress];
    const address = getAddress(token);
    return address === w ? [w, ZeroAddress] : [address];
  };
  const tiers =
    fee === undefined
      ? UNISWAP_V4_KEYS
      : [...UNISWAP_V4_KEYS.filter((key) => key.fee === fee), { fee, tickSpacing: Math.max(1, Math.round(fee / 50)) }];
  const keys: PoolKey[] = [];
  const seen = new Set<string>();
  for (const x of sides(a)) {
    for (const y of sides(b)) {
      const pair = new Set([x, y]);
      if (pair.size < 2 || (w && pair.has(w) && pair.has(ZeroAddress))) continue;
      for (const { fee: f, tickSpacing } of tiers) {
        const key = pairKey(x, y, f, tickSpacing);
        const id = poolIdOf(key);
        if (!seen.has(id)) keys.push(key);
        seen.add(id);
      }
    }
  }
  return keys;
}

// ---------------------------------------------------------------- Permit2

/** Permit2 allowances for Uniswap V4 last this long (only the amount of the step, used up by it). */
export const PERMIT2_EXPIRY_SECONDS = 7 * 24 * 3600;
/**
 * A signed Permit2 allowance goes with the transaction that uses it: an hour is plenty (what a step left of it, like
 * the rest a native pool hands back, is gone after that; a new signature costs nothing).
 */
export const PERMIT2_SIGNATURE_SECONDS = 3600;
const permit2Iface = lazyInterface(PERMIT2_ABI);

/** Permit2.approve: `spender` may take `amount` of `token` from the caller until `expiration` (unix seconds). */
export function permit2ApproveData(token: string, spender: string, amount: bigint, expiration: number): string {
  return permit2Iface.encodeFunctionData('approve', [token, spender, amount, expiration]);
}

/**
 * A Permit2 allowance as a signature (EIP-712, IAllowanceTransfer.PermitSingle): `spender` may take `amount` of
 * `token` until `expiration`; it uses up the nonce of (owner, token, spender) and is valid until `sigDeadline`. It goes
 * with the transaction that uses it (no approval transaction of its own).
 */
export interface SignedPermit {
  token: string;
  amount: bigint;
  /** Unix seconds. */
  expiration: number;
  nonce: number;
  spender: string;
  sigDeadline: bigint;
  signature: string;
}

const PERMIT_SINGLE_TYPE = 'tuple(tuple(address token, uint160 amount, uint48 expiration, uint48 nonce) details, address spender, uint256 sigDeadline)';

function permitSingleTuple(permit: SignedPermit) {
  return [[permit.token, permit.amount, permit.expiration, permit.nonce], permit.spender, permit.sigDeadline];
}

/** The EIP-712 data a wallet signs for a Permit2 allowance (domain without version, as Permit2 defines it). */
export function permit2TypedData(chainId: bigint, permit: Omit<SignedPermit, 'signature'>) {
  return {
    domain: { name: 'Permit2', chainId, verifyingContract: PERMIT2 },
    types: {
      PermitSingle: [
        { name: 'details', type: 'PermitDetails' },
        { name: 'spender', type: 'address' },
        { name: 'sigDeadline', type: 'uint256' },
      ],
      PermitDetails: [
        { name: 'token', type: 'address' },
        { name: 'amount', type: 'uint160' },
        { name: 'expiration', type: 'uint48' },
        { name: 'nonce', type: 'uint48' },
      ],
    },
    value: {
      details: { token: permit.token, amount: permit.amount, expiration: permit.expiration, nonce: permit.nonce },
      spender: permit.spender,
      sigDeadline: permit.sigDeadline,
    },
  };
}

/** Something that signs EIP-712 data (an ethers Wallet). */
export interface TypedDataSigner {
  signTypedData(
    domain: Record<string, unknown>,
    types: Record<string, { name: string; type: string }[]>,
    value: Record<string, unknown>,
  ): Promise<string>;
}

export async function signPermit(signer: TypedDataSigner, chainId: bigint, permit: Omit<SignedPermit, 'signature'>): Promise<SignedPermit> {
  const { domain, types, value } = permit2TypedData(chainId, permit);
  return { ...permit, signature: await signer.signTypedData(domain, types, value) };
}

/**
 * A call of the PositionManager with Permit2 allowances from signatures: multicall(permit…, call). Its
 * Permit2Forwarder returns a failed permit instead of reverting (someone sent the signature first): the call still
 * runs and fails only if the allowance is really missing. Without permits the call as it is.
 */
export function withPositionManagerPermits(owner: string, permits: readonly (SignedPermit | undefined)[], data: string): string {
  const signed = permits.filter((permit): permit is SignedPermit => !!permit);
  if (signed.length === 0) return data;
  const calls = signed.map((permit) => npmIface.encodeFunctionData('permit', [owner, permitSingleTuple(permit), permit.signature]));
  return npmIface.encodeFunctionData('multicall', [[...calls, data]]);
}

// ---------------------------------------------------------------- finding positions

const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

export interface OwnedPositions {
  /** Positions the owner holds now, newest first. */
  ids: bigint[];
  /** All of them found (as many as the PositionManager counts for the owner). */
  complete: boolean;
}

/** Block ranges a log search tries, largest first, when an RPC refuses a range without naming its limit. */
const LOG_SPANS = [500_000, 100_000, 50_000, 10_000, 5_000, 1_000] as const;

/**
 * The largest block range an RPC names in its refusal ("exceed maximum block range: 50000", "limited to a 10,000
 * range", "block range greater than 1000 max"), if it is smaller than the refused one.
 */
export function namedLogLimit(error: unknown, refused: number): number | undefined {
  const inner = (error as { error?: { message?: unknown }; info?: { error?: { message?: unknown } } } | undefined) ?? {};
  const message = String(inner.error?.message ?? inner.info?.error?.message ?? (error as Error | undefined)?.message ?? '');
  if (!/range/i.test(message)) return undefined;
  const limits = (message.match(/\d[\d,]*/g) ?? [])
    .map((text) => Number(text.replace(/,/g, '')))
    .filter((value) => value >= 100 && value < refused);
  return limits.length ? Math.max(...limits) : undefined;
}

/**
 * Positions of `owner` in a V4 PositionManager, found through its Transfer logs (V4 positions cannot be listed by
 * index). Public RPCs answer log requests only for limited block ranges (1.000 to over 100.000 blocks) and some only
 * for recent blocks: the search starts wide, takes the limit an RPC names (or the next smaller range), goes back
 * `maxRequests` answered ranges and says whether it found everything.
 */
export async function findOwnedPositions(
  provider: Provider,
  positionManager: string,
  owner: string,
  options: { maxRequests?: number; span?: number; maxRefusals?: number } = {},
): Promise<OwnedPositions> {
  const npm = new Contract(positionManager, V4_POSITION_MANAGER_ABI, provider);
  const me = getAddress(owner);
  const count = Number(await npm.balanceOf(me));
  if (count === 0) return { ids: [], complete: true };
  const ids: bigint[] = [];
  const seen = new Set<bigint>();
  let span = options.span ?? LOG_SPANS[0];
  let to = await provider.getBlockNumber();
  let answered = 0;
  let refused = 0;
  // wide ranges: 16 answers go back far enough; narrow ones (1.000 blocks on Unichain) get more requests
  while (answered < (options.maxRequests ?? (span >= 50_000 ? 16 : 40)) && to >= 0 && ids.length < count) {
    const from = Math.max(0, to - span + 1);
    let logs: readonly { topics: readonly string[] }[];
    try {
      logs = await provider.getLogs({ address: positionManager, topics: [TRANSFER_TOPIC, null, zeroPadValue(me, 32)], fromBlock: from, toBlock: to });
    } catch (error) {
      // a range the RPC does not answer: its named limit or the next smaller range; older blocks may be refused
      // whatever the range (no archive), so the refusals are limited too
      const next = namedLogLimit(error, span) ?? LOG_SPANS.find((each) => each < span);
      if (next === undefined || ++refused > (options.maxRefusals ?? 6)) break;
      span = next;
      continue;
    }
    answered++;
    const fresh: bigint[] = [];
    for (const log of [...logs].reverse()) {
      const id = BigInt(log.topics[3]!);
      if (!seen.has(id)) fresh.push(id);
      seen.add(id);
    }
    // still the owner's (not sold or burned since), asked together
    const owners = await Promise.all(fresh.map((id) => npm.ownerOf(id).then(getAddress, () => undefined)));
    fresh.forEach((id, index) => owners[index] === me && ids.push(id));
    to = from - 1;
  }
  return { ids, complete: ids.length >= count };
}
