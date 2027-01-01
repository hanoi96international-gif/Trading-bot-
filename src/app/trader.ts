// Trades from the wallet of the app: swapping one token for another, and opening a new position in a pool of the
// pool finder (swap to the ratio the range needs, mint, stake at Aero). Everything is worked out and shown first;
// nothing is signed before the user confirmed it (and, with the app lock, gave the fingerprint or PIN). Every swap
// and mint carries a minimum the chain enforces, approvals are for the amount needed only.
import { Contract, type Provider, type TransactionReceipt, ZeroAddress, formatUnits, getAddress, parseUnits } from 'ethers';
import { lazyInterface } from '../lazy-interface.ts';
import { ERC20_ABI, GAUGE_ABI } from '../abis.ts';
import { AlgebraFarming, type IncentiveKey, approveForFarmingData, enterFarmingData, feesToVoters as poolFeesToVoters } from '../algebra-farming.ts';
import { isNoAnswer, nativeBalanceChange } from '../chain.ts';
import { isSilentService } from '../no-connection.ts';
import { sleep } from '../timers.ts';
import { chainInfo, chainLabel } from '../chains.ts';
import { dexAdapter, factoryOf, isV3Style } from '../dex-adapter.ts';
import { type DexId, FEE_POOL_KEY, PERMIT2, dexInfo, farmingDex, hasFeePools, keyedByTickSpacing, masterChefDex, onePoolPerPair } from '../dexes.ts';
import { type ApiGet, notifyNest, rewardServer } from '../nest.ts';
import { stakeData as chefStakeData } from '../masterchef.ts';
import {
  FABLES_HOOK_ABI,
  FablesLedger,
  depositCall as fablesDepositCall,
  rangeIdOf,
  stakeCall as fablesStakeCall,
} from '../fables.ts';
import {
  applySlippage,
  depositMinimums,
  estimateSwap,
  minimumAmounts,
  atScaleEnd,
  gridRangeNote,
  rangeFromPercent,
  refineSwap,
  sqrtPriceAtTick,
  sqrtPriceX96ToNumber,
  toBigIntFloor,
  valueInToken1,
  rangeShare,
} from '../math.ts';
import { tokenText } from '../numbers.ts';
import { type PricesElsewhere, knownStables, knownWeth } from '../prices.ts';
import {
  PERMIT2_EXPIRY_SECONDS,
  PERMIT2_SIGNATURE_SECONDS,
  permit2ApproveData,
  type SignedPermit,
  signPermit,
  withPositionManagerPermits,
  type HookFee,
  type PoolKey,
  DYNAMIC_FEE_FLAG,
  HookCostError,
  MAX_HOOK_SWAP_COST_PIPS,
  UniswapV4,
  hookLeavesLiquidityAlone,
  pipsText,
  candidateKeys,
  depositData,
  isNativeCurrency,
  keysForPair,
  nativePairs,
  DEPOSIT_PRICE_TOLERANCE_PERCENT,
  liquidityWithinBand,
  poolIdOf,
  sqrtPriceX96AtTick,
  swapData as v4SwapData,
} from '../uniswap-v4.ts';
import { type PoolDepth, algebraFeeShare, ramsesFeeShare, slotFeeShare } from '../gauge-pools.ts';
import { type BookMemory, PoolBooks, bookStyle } from '../pool-books.ts';
import type { MarketPool } from '../market-price.ts';
import { trustedToken } from '../fund-tokens.ts';
import type { RawCaller } from '../swap-quoter.ts';
import { listedTokens } from '../token-list.ts';
import { NoConnectionError } from '../no-connection.ts';
import { FEE_TIER_DEXES } from '../pool-check.ts';
import { BESIDE_WORDS, v4Held } from '../pool-factories.ts';
import { guessV4Key } from '../pool-verify.ts';
import { type PoolDoubt, SOLD_OUT, marketGap, priceDoubt } from '../pool-health.ts';
import { reasonOf } from '../readable.ts';
import { OWN_DEXES_CHAINS } from '../screener.ts';
import { type AggregatorId, type AggregatorRoute, type SwapAggregator, sourceName } from './aggregator.ts';
import { mintedPositions } from './browser-wallet.ts';
import { refusal, shortError, silence } from './chain-error.ts';
import { money, percent } from './dom.ts';
import { dexContractsOn } from './settings.ts';
import { tokenFlows } from './ledger.ts';
import { PoolMap } from './pool-map.ts';
import { type SaleResult, type Trial, type TrialResult, type TrialSwap, trySale, tryWays } from './swap-trial.ts';
import { type TxWatch, afterwards, approveCalls, sendAndWait } from './tx.ts';
import { type WalletHome, formatAmount, mostText } from './wallet-home.ts';

export class TradeError extends Error {}
/** The chain refuses the swap by this way (before it goes out, or in its block): nothing was swapped, another way may go. */
export class WayRefusedError extends TradeError {}
/** The swap would fail now, so nothing was sent, not even an allowance. */
export class NotSentError extends WayRefusedError {}
/**
 * The first of two steps is through and the second is not: what the first brought lies in the wallet. Whoever repeats
 * the whole trade by itself (a bot) would spend twice.
 */
export class HalfwayError extends TradeError {}
/** A Uniswap V4 pool whose hook keeps the bot out (or is not known): the finder leaves it out. */
export class HookedPoolError extends TradeError {}

const WETH_ABI = ['function deposit() payable', 'function withdraw(uint256 amount)'];
const NFT_APPROVE_ABI = ['function approve(address to, uint256 tokenId)'];
const weth9 = lazyInterface(WETH_ABI);
const nft = lazyInterface(NFT_APPROVE_ABI);
const gaugeIface = lazyInterface(GAUGE_ABI);
/** Below this share of the value a swap to the ratio is not worth its gas. */
const DUST_FRACTION = 0.001;
/** slot0() of a pool. */
const SLOT0_CALL = '0x3850c7bd';
const GLOBAL_STATE_CALL = '0xe76c01e4';
/** Rough gas of each step, only for the "at most" line and the balance check before anything is sent. */
const GAS = { wrap: 60_000n, approve: 70_000n, swap: 260_000n, unwrap: 60_000n, mint: 600_000n, stake: 450_000n };
/**
 * Gas a swap usually takes, to compare the ways (an aggregator names the gas of its route): one pool through the
 * DEX's router, at Uniswap V4 through the UniversalRouter; an approval, a signed Permit2 allowance in the swap,
 * wrapping and unwrapping the gas coin.
 */
const TYPICAL_GAS = { direct: 150_000n, directV4: 180_000n, aggregator: 250_000n, approve: 46_000n, permit: 35_000n, wrap: 45_000n, unwrap: 40_000n };
/** Tokens tried between two direct pools (the wrapped gas coin and stablecoins): each costs the quotes of two pools. */
const MAX_BETWEEN = 5;
/** Where a price is missing, a part of the amount is asked for as well (one of so many): it tells what the size costs. */
const IMPACT_PARTS = [100n, 10n];
/** Fewer units than this are too coarse to compare (1 % steps). */
const LEAST_UNITS = 100n;
/** Besides them, tokens the largest pools of the bought or sold token trade against (Ink: wMSTRx against wSPYx). */
const MAX_BETWEEN_MARKET = 3;
/** Uniswap V4 pools of a pair tried besides the usual keys, and the least money in one. */
const MAX_MARKET_KEYS = 4;
const MIN_MARKET_POOL_USD = 1_000;
/** An offer waits no longer than this for the key of such a pool (ms). */
const KEY_WAIT_MS = 4_000;
/** A pair is read ahead again only after this (ms): what it found is kept about as long (PoolMap). */
const AHEAD_MS = 4 * 60_000;
/** Direct pools offered beside each other: by hand, and for a bot (which only needs another if the first one fails). */
const POOLS_BY_HAND = 5;
const POOLS_FOR_BOTS = 3;
/** Ways through a token between that are offered. */
const BETWEEN_SHOWN = 3;
/** A pool that brings less than this part of the best one is no way anybody wants. */
const WORTH_SHOWING = 0.5;
/** Pools that refuse are shown with their reason, at most so many. */
const REFUSED_SHOWN = 3;
/** Other ways named in the line of the confirmation (the form lists them all). */
const COMPARED_SHOWN = 4;
/** Before the swap goes out it is played once more; no answer within this time does not hold it up. */
const LAST_TRIAL_MS = 12_000;
/** Buying a token and selling it at once may cost this part before the app says so. */
const ROUND_TRIP_LOSS = 0.1;
/** Where a sale brings back less than this part, buying is as good as giving the money away. */
const LEAST_BACK = 0.5;
/** What is bought is worth this many times what is paid only where a price is wrong, or as a bait. */
const TOO_GOOD = 1.2;
/** The slippage an aggregator is asked for where a token keeps part of what it brings, to measure what arrives. */
const TAXED_SLIPPAGE = 20;
/** For a trial: it is played now, whatever the clock of the node says. */
const NO_DEADLINE = 2n ** 40n;
export const DEFAULT_SLIPPAGE = 0.5;

export interface TokenRef {
  address: string;
  symbol: string;
  decimals: number;
}

/** A step that is reported while a trade runs. */
export type Progress = (text: string) => void;

// ------------------------------------------------------------------ swap

export interface SwapRequest {
  chainId: string;
  /** Token contract, or undefined for the gas coin (ETH). */
  tokenIn?: string;
  tokenOut?: string;
  /** Amount in whole tokens, as typed ("0,5" or "0.5"). */
  amount: string;
  slippagePercent?: number;
  /** Only to show what it would cost (a savings plan's form): the wallet need not hold the amount or its gas. */
  probe?: boolean;
  /**
   * Somebody looks at the ways and chooses: more of them are worked out, also through pools whose hook takes more than a
   * bot may pay (never taken by themselves), and what a token no list knows brings when it is sold again.
   */
  byHand?: boolean;
  /** The way chosen before (SwapQuote.id), taken again if it is still there. */
  way?: string;
}

/** What becomes of a swap's transactions (tx.ts, TxWatch); of two swaps in a row the first one is told as 'first'. */
export interface SwapWatch {
  signed?(hash: string, step: SwapStep, nonce: number): void;
  sent?(hash: string, step: SwapStep): void;
  refused?(hash: string, step: SwapStep): void;
}
export type SwapStep = 'first' | 'last';

const stepWatch = (watch: SwapWatch, step: SwapStep): TxWatch => ({
  signed: (hash, nonce) => watch.signed?.(hash, step, nonce),
  sent: (hash) => watch.sent?.(hash, step),
  refused: (hash) => watch.refused?.(hash, step),
});

export interface SwapResult {
  hashes: string[];
  swapHash: string;
  received: bigint;
  /** The swap is through, but a step after it is not (the coin bought lies in the wallet in its wrapped form). */
  note?: string;
}

/** Between two swaps the second one's price is asked for this often, with this pause. */
const READ_TRIES = 3;
const READ_PAUSE_MS = 2000;

/** One way of a swap as compared: a direct pool of the app or an aggregator. */
export interface SwapQuote {
  /** The same way has the same id in the next quote. */
  id: string;
  via: 'pool' | AggregatorId;
  /** "KyberSwap", "Velora", "Uniswap V3 0,05 %". */
  label: string;
  /** What it brings (undefined: no way there, see error). */
  amountOut?: bigint;
  /** What it brings after its gas, in the token bought (undefined: no prices to weigh the gas). */
  net?: bigint;
  /** What its gas costs at the gas price now, in dollars (undefined: no price of the gas coin). */
  gasUsd?: number;
  /** Why there is no way, or why the chain would refuse it (it cannot be chosen). */
  error?: string;
  /** The amount is what a trial at the chain brought (src/app/swap-trial.ts), not only what was quoted. */
  tried?: boolean;
  /** What a swap in its pools with a hook costs, in pips. */
  hookPips?: number;
  /** Why the app does not take it by itself: it can be chosen, with this sentence before the eyes. */
  caution?: string;
  /** It failed in the trial, but whether that holds for the wallet too could not be told. */
  doubt?: boolean;
  /** What is known of selling the token again right after the purchase (tokens no list knows only). */
  sale?: SaleResult;
  /** The way the app takes by itself: it brings the most after its gas. */
  best: boolean;
  /** The way of this plan. */
  chosen: boolean;
}

/** One pool of a direct way. */
export interface PoolLeg {
  dex: DexId;
  pool: string;
  key: number;
  /** Uniswap V4: the pool's key (`pool` is its id). */
  v4Key?: PoolKey;
}

export interface SwapPlan {
  chainId: string;
  /** When the ways were asked: an old offer promises less than the market gives by now. */
  at?: number;
  /** Through the app's direct pool, or an aggregator's route over all DEXes of the chain. */
  via: 'pool' | AggregatorId;
  /** The direct pool (via 'pool'; with `next`: the first of two). */
  dex?: DexId;
  pool?: string;
  key?: number;
  /** Uniswap V4: the pool's key (`pool` is its id). */
  v4Key?: PoolKey;
  /**
   * Direct pools in two steps, through a token between (ETH → USDG → NVDA): the token between, what the first pool
   * brings of it, and the second pool. Two transactions; the second goes out only while it still brings the minimum.
   */
  next?: PoolLeg & { mid: TokenRef; midOut: bigint };
  /** The aggregator's route (via an aggregator). */
  route?: AggregatorRoute;
  /** Token contracts; for the gas coin its wrapped form (direct pool) or the gas coin's own description. */
  tokenIn: TokenRef;
  tokenOut: TokenRef;
  /** The gas coin is sold or bought. */
  nativeIn: boolean;
  nativeOut: boolean;
  /** ETH in: wrap it first; ETH out: unwrap what the swap brings (direct pool only). */
  wrapIn: boolean;
  unwrapOut: boolean;
  amountIn: bigint;
  quoteOut: bigint;
  minOut: bigint;
  slippagePercent: number;
  symbolIn: string;
  symbolOut: string;
  /** Dollars per whole token paid and bought, from the wallet's prices (undefined: it has none). */
  usdIn?: number;
  usdOut?: number;
  /**
   * Where one of the two prices is missing: the share this amount brings less than a hundredth of it would by the same
   * kind of way (0.9: a tenth of the rate). Undefined with both prices, or if it could not be measured (`unmeasured`).
   */
  impact?: number;
  /**
   * A price is missing and `impact` could not be measured either: somebody was `silent` (asked again it may work), or
   * the amount is too `small` to compare it with a part of itself. Nobody has checked this offer then: the app's own
   * swaps (bots, payouts) stay undone.
   */
  unmeasured?: 'silent' | 'small';
  /** A Uniswap V4 pool of the way has a hook: what a swap costs there, and what of it the hook keeps. */
  hook?: HookFee;
  /** Short name of the way, for the history ("Aero CL100", "KyberSwap"). */
  wayLabel: string;
  /**
   * The least the router is told, where it counts otherwise than the wallet (a token that keeps part of a transfer, a hook
   * that takes more than the quoter says); undefined: `minOut`.
   */
  routerMin?: bigint;
  /** Uniswap V4: pay first, then swap what arrived (V4SwapInput.settleFirst). */
  settleFirst?: boolean;
  /** What the trial of the way at the chain said when it was offered. */
  tried?: 'goes' | 'doubt';
  /** The app takes none of the ways by itself: somebody has to choose one first. */
  mustChoose?: boolean;
  /** All ways that were asked, the best first. */
  quotes: SwapQuote[];
  /** Why the way taken brings fewer tokens than another one (its gas costs less); undefined if it brings the most. */
  wayNote?: string;
  lines: string[];
  /** The one of `lines` that names the other ways (a list of them beside it says the same). */
  compared?: string;
  warnings: string[];
}

// ------------------------------------------------------------------ new position

/** A pool of the pool finder the bot can manage. */
export interface PoolTarget {
  chainId: string;
  dex: DexId;
  tokens: readonly string[];
  /** Fee tier (Uniswap, PancakeSwap) or tick spacing (Aero), if the finder knows it. */
  fee?: number;
  tickSpacing?: number;
  /** Thena, KittenSwap: the pair's fee pool, not its farm pool. */
  feePool?: boolean;
  /** Uniswap V4: the pool itself, once known. */
  v4Key?: PoolKey;
  /** The pool contract (Uniswap V4: the pool id) a source named: exactly this pool, checked against the DEX. */
  address?: string;
}

export interface TraderOptions {
  /** Key of a Uniswap V4 pool the PositionManager does not know, from whoever names it (V4Keys); `tokens` and `createdAt` as the market has them. */
  v4KeyLookup?: (chainId: string, poolId: string, tokens: readonly [string, string], createdAt?: number) => Promise<PoolKey | undefined>;
  /** Nest: a new position is reported to Nest's server like its app does (the server counts the NEST from it). */
  apiGet?: ApiGet;
  /** The node of a chain for states of yesterday, if not the usual one (src/pool-books.ts). */
  pastNode?: (chainId: string) => Provider | undefined;
  /** The pools the market and the app's directory know of a token, the largest first. */
  marketPools?: (chainId: string, token: string) => Promise<readonly MarketPool[]>;
  /** The market did not answer which pools a token has, and nobody knows it from before. */
  marketSilent?: (chainId: string, token: string) => boolean;
  /** Remembers the pools' books where no node knows those of yesterday. */
  bookMemory?: BookMemory;
}

export interface PoolInfo {
  chainId: string;
  dex: DexId;
  /** Pool contract, or the pool id at Uniswap V4. */
  pool: string;
  key: number;
  /** Uniswap V4: the pool's key; its native coin is token0 as the wrapped token (WETH), like in the bot. */
  v4Key?: PoolKey;
  tickSpacing: number;
  /** Fee of the pool in millionths (Aero: the current dynamic fee). */
  fee: number;
  /** Uniswap V4 pool with a hook: what a swap there costs, and what of it the hook keeps. */
  hook?: HookFee;
  token0: TokenRef;
  token1: TokenRef;
  /** In the wallet; with ETH where one of the tokens is wrapped ETH (minus the gas reserve). */
  balance0: bigint;
  balance1: bigint;
  /** Wrapped ETH is token0 or token1 and the wallet holds ETH that can be wrapped. */
  ethFor?: 0 | 1;
  ethAvailable: bigint;
  /** Human price of token0 in token1. */
  price: number;
  tick: number;
  sqrtPriceX96: bigint;
  gauge?: string;
  /** Algebra farming (Blackhole, Thena): the pool's active farm, entered right after the mint if wanted. */
  farm?: { center: string; key: IncentiveKey; minimalPositionWidth: number; reward: string };
  /** The pool gives all swap fees to the voters (Algebra community fee 100 %): unfarmed it earns nothing. */
  feesToVoters?: boolean;
  /** Dollar prices, where known. */
  usd0?: number;
  usd1?: number;
  /** … as everybody but this pool names them. */
  elsewhere: PricesElsewhere;
}

/** Where a pool of the finder is, and its price. */
interface LocatedPool {
  pool: string;
  key: number;
  v4Key?: PoolKey;
  tickSpacing: number;
  fee: number;
  /** Uniswap V4 pool with a hook: what a swap there costs. */
  hook?: HookFee;
  sqrtPriceX96: bigint;
  tick: number;
  address0: string;
  address1: string;
}

export interface CreateRequest {
  info: PoolInfo;
  /** Amounts to use, in whole tokens as typed (empty: nothing of that token). */
  amount0: string;
  amount1: string;
  /** Range: ± this many percent around the price. */
  rangePercent: number;
  /** Stake in the gauge (Aero) or enter the farm (Blackhole, Thena) right after the mint. */
  stake: boolean;
  slippagePercent?: number;
}

export interface CreatePlan {
  info: PoolInfo;
  tickLower: number;
  tickUpper: number;
  priceLower: number;
  priceUpper: number;
  budget0: bigint;
  budget1: bigint;
  /** ETH to wrap before anything else. */
  wrap: bigint;
  swap?: { zeroForOne: boolean; amountIn: bigint; quoteOut: bigint; minOut: bigint };
  stake: boolean;
  slippagePercent: number;
  /**
   * The ±percent asked for. The pool's grid may give a wider range (a narrow one on a coarse grid with the price
   * near a step's bound); the bot keeps the wanted width for its rebalances, not the one this position got.
   */
  rangePercent: number;
  lines: string[];
  warnings: string[];
  /** Why the pool's price is off the market's or cannot be told (also a warning): a bot waits then. */
  priceDoubt?: string;
}

/** What speaks against the price of a pool that was just read (priceDoubt, src/pool-health.ts). */
export const poolDoubt = ({ price, usd0, usd1, elsewhere, hook, fee, token0, token1 }: PoolInfo): PoolDoubt | undefined =>
  priceDoubt(
    marketGap(price, elsewhere.usd0, elsewhere.usd1),
    hook?.totalPips ?? fee,
    // (no answer is not "nobody else has a price of it")
    [[token0.symbol, elsewhere.usd0, elsewhere.silent ? undefined : usd0], [token1.symbol, elsewhere.usd1, elsewhere.silent ? undefined : usd1]],
  );

export interface CreateResult {
  tokenId: string;
  /** The mint. */
  hash: string;
  staked: boolean;
  /** Of the budget, left in the wallet (did not fit the ratio exactly). */
  rest0: bigint;
  rest1: bigint;
}

/** A pool of a direct way and what it brings for the amount asked. */
type PoolQuote = PoolLeg & {
  amountOut: bigint;
  /** Its hook takes from swaps: what this one costs there, in pips. */
  costPips?: number;
  /** … and that is more than a bot may pay. */
  tooDear?: boolean;
};

/** What the pools of a pair answered. */
interface PoolQuotes {
  /** The best first. */
  quotes: PoolQuote[];
  /** Uniswap V4 pools with money whose hook refuses the quoter: only a trial tells what a swap would bring. */
  silent: PoolLeg[];
  /** Why pools were left out for what their hook takes. */
  dear: string[];
}

/** A way with all that is needed to take it. */
type Way = SwapQuote & {
  legs?: readonly PoolLeg[];
  twoStep?: TwoStep;
  route?: AggregatorRoute;
  /** Gas of all its transactions, to compare it. */
  units?: bigint;
  /** … and of its swaps alone, as measured in the trial. */
  swapGas?: bigint;
  state?: 'goes' | 'doubt';
  routerMin?: bigint;
  settleFirst?: boolean;
  hook?: HookFee;
};

/** All that was found out for a request; from it a plan for any of its ways. */
interface Offer {
  request: SwapRequest;
  inRef?: TokenRef;
  outRef?: TokenRef;
  directIn?: TokenRef;
  directOut?: TokenRef;
  weth?: TokenRef;
  gasSymbol: string;
  decimalsIn: number;
  decimalsOut: number;
  amountIn: bigint;
  slippage: number;
  native: bigint;
  maxFee: bigint;
  gasCost: bigint;
  usdIn?: number;
  usdOut?: number;
  usdGas?: number;
  weighGas: boolean;
  /** The best first, those without an amount last. */
  ways: Way[];
  /** Some pools gave no answer, and no aggregator had a way. */
  unsure: boolean;
  at: number;
}

/** Two direct pools through a token between: the first brings `first.amountOut` of `mid`, the second the result. */
interface TwoStep {
  first: PoolQuote;
  second: PoolQuote;
  mid: TokenRef;
  /** The hook of the second pool refuses the quoter (`second` has no amount): only a trial tells what comes out. */
  silent?: boolean;
}

/** "Uniswap V3 0,05 %", "Aero CL100". */
function poolLabel(leg: PoolLeg): string {
  const hooked = leg.v4Key && leg.v4Key.hooks !== ZeroAddress && (leg.key & DYNAMIC_FEE_FLAG) === 0;
  return `${dexInfo(leg.dex).name} ${keyLabel(leg.dex, leg.key)}${hooked ? ' mit Hook' : ''}`;
}

const poolWayId = ({ dex, pool }: PoolLeg): string => `pool:${dex}:${pool.toLowerCase()}`;

/** Two pools of the same kind and fee (another hook, another grid) get a part of their address. */
function tellTwinsApart(ways: Way[]): void {
  const twins = ways.filter((way) => way.legs?.length === 1 && ways.some((other) => other !== way && other.label === way.label));
  for (const way of twins) way.label += ` (${way.legs![0]!.pool.slice(0, 6)}…${way.legs![0]!.pool.slice(-4)})`;
}

/** What a swap costs there is more than the app pays by itself. */
const isDear = (way: Pick<Way, 'hookPips'>): boolean => (way.hookPips ?? 0) > MAX_HOOK_SWAP_COST_PIPS;
const dearest = (costs: readonly (number | undefined)[]): number | undefined => costs.reduce((most, cost) => (cost !== undefined && cost > (most ?? -1) ? cost : most), undefined);
/** The best of these quotes (sorted) a bot would take, else the best of those that are too dear for one. */
const affordable = (quotes: readonly PoolQuote[]): PoolQuote | undefined => quotes.find(({ tooDear }) => !tooDear) ?? quotes[0];

/**
 * Gas of all transactions of a way, to compare it: its swaps as measured in the trial, else as such a swap usually takes;
 * each pool through its router (Uniswap V4: the approval for Permit2 and the signed Permit2 allowance in the swap), the
 * gas coin wrapped before, unwrapped after.
 */
function unitsOf({ legs = [], route, swapGas }: Way, paysToken: boolean, buysToken: boolean): bigint {
  if (route) return (swapGas ?? (route.gas > 0n ? route.gas : TYPICAL_GAS.aggregator)) + (paysToken ? TYPICAL_GAS.approve : 0n);
  const swaps = swapGas ?? legs.reduce((sum, leg) => sum + (leg.v4Key ? TYPICAL_GAS.directV4 : TYPICAL_GAS.direct), 0n);
  const allowances = legs.reduce((sum, leg) => sum + TYPICAL_GAS.approve + (leg.v4Key ? TYPICAL_GAS.permit : 0n), 0n);
  return swaps + allowances + (paysToken ? 0n : TYPICAL_GAS.wrap) + (buysToken ? 0n : TYPICAL_GAS.unwrap);
}

/** The slippage, in percent, that leaves at least `least` of `amount`. */
const slippageTo = (amount: bigint, least: bigint): number => (amount <= 0n || least >= amount ? 0 : Math.floor(Number(((amount - least) * 1_000_000n) / amount) / 100) / 100);

/** The pool alone, without its quote. */
function legOf({ dex, pool, key, v4Key }: PoolLeg): PoolLeg {
  return v4Key ? { dex, pool, key, v4Key } : { dex, pool, key };
}

/** A read, asked again once after a moment when the node did not answer (a public one refuses many questions at once). */
async function twice<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (!isNoAnswer(error)) throw error;
    await sleep(900);
    return read();
  }
}

export class Trader {
  /** Uniswap V4 per chain, checked once per provider (undefined where the app has none or it does not answer). */
  private readonly v4s = new Map<string, { provider: unknown; v4: Promise<UniswapV4 | undefined> }>();
  /** When readAhead looked at a pair. */
  private readonly aheadAt = new Map<string, number>();
  private readonly poolMaps = new Map<string, { provider: unknown; map: PoolMap }>();
  /** The pools' own books of the last day, where a chain's node or the app itself still knows them. */
  private readonly books: PoolBooks;
  /** Algebra farming per DEX and chain, connected once per provider (undefined: the DEX has none there). */
  private readonly farmings = new Map<string, { provider: unknown; farming: Promise<AlgebraFarming | undefined> }>();
  private readonly fablesLedgers = new Map<string, { provider: unknown; ledger: FablesLedger }>();
  /** What a plan was made of, to take another of its ways. */
  private readonly offers = new WeakMap<SwapPlan, Offer>();

  constructor(
    private readonly wallet: WalletHome,
    private readonly contracts: Parameters<typeof dexContractsOn>[2],
    /** Aggregators (KyberSwap, Velora): routes over all DEXes of a chain; every swap takes the best way. */
    private readonly aggregators: readonly SwapAggregator[] = [],
    private readonly options: TraderOptions = {},
  ) {
    this.books = new PoolBooks({ node: options.pastNode, memory: options.bookMemory });
  }

  // ---------------------------------------------------------------- swap

  /**
   * Finds the ways for a swap and works the best one out (nothing is sent): the app's direct pools of the chain and every
   * aggregator (KyberSwap, Velora) are asked at once, each pool's swap is played at the chain, and the way that brings the
   * most after its gas is taken. `request.byHand`: more ways, for somebody who chooses among them (chooseWay).
   */
  async prepareSwap(request: SwapRequest): Promise<SwapPlan> {
    const engine = this.wallet.requireEngine();
    const { chainId } = request;
    const byHand = request.byHand === true;
    const provider = this.wallet.provider(chainId);
    const gasSymbol = chainInfo(chainId)?.gasSymbol ?? 'ETH';
    const weth = await this.wrappedGas(chainId);
    // Arc pays gas in USDC, which has no wrapped coin: only an aggregator swaps it there
    const gasPrice = () => (weth ? this.usd(chainId, weth.address) : Promise.resolve(gasSymbol === 'USDC' ? 1 : undefined));
    const inRef = request.tokenIn ? await this.tokenRef(chainId, request.tokenIn) : undefined;
    const outRef = request.tokenOut ? await this.tokenRef(chainId, request.tokenOut) : undefined;
    const directIn = inRef ?? weth;
    const directOut = outRef ?? weth;
    if (!inRef && !outRef) throw new TradeError('Das ist zweimal derselbe Token.');
    if (inRef && outRef && inRef.address === outRef.address) throw new TradeError('Das ist zweimal derselbe Token.');
    if (directIn && directOut && directIn.address === directOut.address) {
      throw new TradeError(`${gasSymbol} und W${gasSymbol} sind gleich viel wert: dafür braucht es keinen Tausch.`);
    }
    const decimalsIn = inRef?.decimals ?? 18;
    const decimalsOut = outRef?.decimals ?? 18;
    const amountIn = parseAmount(request.amount, decimalsIn);
    const slippage = request.slippagePercent ?? DEFAULT_SLIPPAGE;
    // all ways at once: the app's direct pools and every aggregator of the chain, with the prices to weigh the gas;
    // where there is no aggregator, or a new one (Robinhood Chain), also two direct pools through a token between
    // (ETH → USDG → NVDA)
    const aggregators = this.aggregators.filter((aggregator) => aggregator.supports(chainId));
    const failures = new Map<AggregatorId, string>();
    let silent: { cause?: NoConnectionError } = {};
    // pools that gave no answer (which is not the same as no way)
    const missed: unknown[] = [];
    const mute: PoolLeg[] = [];
    const asking = Promise.all([
      directIn && directOut ? this.poolQuotes(chainId, directIn.address, directOut.address, amountIn, missed, byHand) : Promise.resolve(undefined),
      Promise.all(
        aggregators.map((aggregator) =>
          aggregator.route(chainId, inRef?.address, outRef?.address, amountIn, { in: decimalsIn, out: decimalsOut }).catch((error: unknown) => {
            failures.set(aggregator.id, (error as Error).message);
            silent = { ...silent, ...silence(error) };
            return undefined;
          }),
        ),
      ),
      Promise.all([
        inRef ? this.usd(chainId, inRef.address) : gasPrice(),
        outRef ? this.usd(chainId, outRef.address) : gasPrice(),
        gasPrice(),
      ]),
      directIn && directOut && this.ownStepsFirst(chainId)
        ? this.twoSteps(chainId, directIn.address, directOut.address, amountIn, weth?.address, missed, byHand, mute)
        : Promise.resolve(undefined),
    ]);
    // (asked while the wallet is looked at, which alone takes two rounds to the node; what it lacks is said first)
    asking.catch(() => undefined);
    const [native, balanceIn, { tip, maxFee }] = await Promise.all([
      provider.getBalance(engine.address),
      inRef && !request.probe ? this.heldBalance(chainId, inRef.address, engine.address) : Promise.resolve(0n),
      this.wallet.fees(provider),
    ]);
    const gas = (inRef ? 0n : GAS.wrap) + GAS.approve + GAS.swap + (outRef ? 0n : GAS.unwrap);
    const gasCost = gas * maxFee;
    if (request.probe) {
      // nothing is sent: what the wallet holds does not matter
    } else if (inRef) {
      if (amountIn > balanceIn) {
        throw new TradeError(`So viel ${inRef.symbol} hat die Wallet nicht (${formatAmount(balanceIn, decimalsIn)} ${inRef.symbol}).`);
      }
      if (gasCost > native) throw new TradeError(`Zu wenig ${gasSymbol} für das Gas auf ${chainLabel(chainId)}.`);
    } else if (amountIn + gasCost > native) {
      throw new TradeError(`So viel ${gasSymbol} hat die Wallet nicht, mit Gas (${formatAmount(native, 18)} ${gasSymbol}).`);
    }
    const [pools, routes, [usdIn, usdOut, usdGas], twoStepsFirst] = await asking;
    // elsewhere two direct pools are the way out only where nothing else found a way
    const twoSteps =
      twoStepsFirst ??
      (!pools?.quotes.length && directIn && directOut && aggregators.length && !OWN_DEXES_CHAINS.has(chainId) && routes.every((found) => !found)
        ? await this.twoSteps(chainId, directIn.address, directOut.address, amountIn, weth?.address, missed, byHand, mute)
        : []);
    const way = (id: string, via: Way['via'], label: string, more: Partial<Way>): Way => ({ id, via, label, best: false, chosen: false, ...more });
    const ways: Way[] = [];
    const most = pools?.quotes[0]?.amountOut ?? 0n;
    const worth = (pools?.quotes ?? []).filter(({ amountOut }) => Number(amountOut) >= Number(most) * WORTH_SHOWING);
    // those that are too dear for a bot do not push the others out
    for (const quote of [...worth.filter(({ tooDear }) => !tooDear).slice(0, byHand ? POOLS_BY_HAND : POOLS_FOR_BOTS), ...worth.filter(({ tooDear }) => tooDear).slice(0, REFUSED_SHOWN)]) {
      ways.push(way(poolWayId(quote), 'pool', poolLabel(quote), { legs: [legOf(quote)], amountOut: quote.amountOut, hookPips: quote.costPips }));
    }
    for (const leg of pools?.silent.slice(0, REFUSED_SHOWN) ?? []) ways.push(way(poolWayId(leg), 'pool', poolLabel(leg), { legs: [leg] }));
    if (!ways.length && directIn && directOut) {
      ways.push(way('pool', 'pool', 'Direkter Pool', { error: pools?.dear[0] ?? 'kein Pool der App mit genug Liquidität' }));
    }
    for (const twoStep of twoSteps.slice(0, byHand ? BETWEEN_SHOWN : 1)) {
      ways.push(
        way(`mid:${twoStep.mid.address.toLowerCase()}`, 'pool', `Über ${twoStep.mid.symbol}: ${poolLabel(twoStep.first)} → ${poolLabel(twoStep.second)}`, {
          legs: [legOf(twoStep.first), legOf(twoStep.second)],
          amountOut: twoStep.silent ? undefined : twoStep.second.amountOut,
          hookPips: dearest([twoStep.first.costPips, twoStep.second.costPips]),
          twoStep,
        }),
      );
    }
    aggregators.forEach((aggregator, index) => {
      const route = routes[index];
      ways.push(way(aggregator.id, aggregator.id, aggregator.name, route ? { amountOut: route.amountOut, route } : { error: failures.get(aggregator.id) ?? 'kein Weg' }));
    });
    tellTwinsApart(ways);
    const offer: Offer = {
      request,
      inRef,
      outRef,
      directIn,
      directOut,
      weth,
      gasSymbol,
      decimalsIn,
      decimalsOut,
      amountIn,
      slippage,
      native,
      maxFee,
      gasCost,
      usdIn,
      usdOut,
      usdGas,
      weighGas: false,
      ways,
      unsure: missed.length > 0 && routes.every((found) => !found),
      at: Date.now(),
    };
    if (!request.probe) await this.tryOffer(offer);
    // a pool whose hook refused the quoter and that was not tried has no amount
    for (const each of ways) if (each.amountOut === undefined) each.error ??= 'nennt keinen Betrag';
    // what a transaction pays per gas now (base fee and tip), in the token bought
    const perGas = maxFee > tip ? (maxFee - tip) / 2n + tip : maxFee;
    const gasInOut = (units: bigint): bigint | undefined => {
      const wei = units * perGas;
      if (!outRef || (weth && outRef.address === weth.address)) return wei;
      if (usdGas === undefined || usdOut === undefined || !(usdOut > 0)) return undefined;
      return toUnits((Number(formatUnits(wei, 18)) * usdGas) / usdOut, decimalsOut);
    };
    for (const each of ways) each.units = unitsOf(each, inRef !== undefined, outRef !== undefined);
    // the gas is weighed only where it can be for every way (else the amounts alone): ties go to the earlier way
    const usable = ways.filter((each) => each.amountOut !== undefined);
    const costs = usable.map((each) => gasInOut(each.units!));
    offer.weighGas = costs.every((cost) => cost !== undefined);
    usable.forEach((each, index) => {
      if (offer.weighGas) each.net = each.amountOut! - costs[index]!;
      if (usdGas !== undefined) each.gasUsd = Number(formatUnits(each.units! * perGas, 18)) * usdGas;
    });
    // the app takes by itself: what brings the most; one that failed in the trial only where there is no other; never one
    // that costs more than a bot may pay, and none to a token that could not be sold again
    // (nobody chooses for a bot: the quotes left out what is too dear for it)
    const rank = (each: Way) => (each.amountOut === undefined ? 3 : byHand && (isDear(each) || isTrap(each.sale)) ? 2 : each.state === 'doubt' ? 1 : 0);
    const brings = (each: Way) => (offer.weighGas ? each.net : each.amountOut) ?? 0n;
    ways.sort((a, b) => rank(a) - rank(b) || cmp(brings(b), brings(a)));
    const first = ways[0];
    if (!first || rank(first) === 3) {
      if (!weth && (!inRef || !outRef) && !aggregators.length) {
        throw new TradeError(`${gasSymbol} lässt sich auf ${chainLabel(chainId)} hier nicht tauschen. Nimm dafür W${gasSymbol}.`);
      }
      const symbols = `${inRef?.symbol ?? gasSymbol} → ${outRef?.symbol ?? gasSymbol}`;
      if (missed.length) {
        throw new TradeError(
          `${chainLabel(chainId)} antwortet gerade nicht auf alle Fragen. Ob es einen Weg für ${symbols} gibt, weiß die App deshalb nicht. Versuch es in einer Minute noch einmal.`,
          silence(missed[0]),
        );
      }
      // the pools of a token that is in no list come from the market alone (X Layer: GeckoTerminal takes 30 questions a minute)
      const unnamed = [outRef, inRef].find((ref) => ref && this.options.marketSilent?.(chainId, ref.address));
      const refused = ways.find((each) => each.legs && each.error);
      if (refused) {
        const unknown = silent.cause ? ` ${[...failures.values()].join(' ')}` : unnamed ? ` Welche Pools es für ${unnamed.symbol} sonst gibt, ließ sich gerade nicht nachsehen.` : '';
        throw new TradeError(`${symbols} geht auf ${chainLabel(chainId)} gerade nicht: ${refused.label} ${refused.error}.${unknown}`, silent);
      }
      if (unnamed) {
        throw new TradeError(
          `Welche Pools es für ${unnamed.symbol} auf ${chainLabel(chainId)} gibt, ließ sich gerade nicht nachsehen. Ob es einen Weg für ${symbols} gibt, weiß die App deshalb nicht. Versuch es in einer Minute noch einmal.`,
          { cause: new NoConnectionError('Der Kursdienst antwortet gerade nicht') },
        );
      }
      const asked = aggregators.length ? ` (weder ein direkter Pool noch über ${aggregators.map((aggregator) => aggregator.name).join(' oder ')})` : '';
      const reason = pools?.dear[0] ?? (mute[0] ? `Der Hook des Pools (${poolLabel(mute[0])}) lehnt die Preisabfrage ab.` : [...failures.values()][0]);
      throw new TradeError(`Kein Weg für ${symbols} auf ${chainLabel(chainId)} gefunden${asked}.${reason ? ` ${reason}` : ''}`, silent);
    }
    if (rank(first) < 2) first.best = true;
    const wanted = request.way === undefined ? undefined : ways.find((each) => each.id === request.way && each.amountOut !== undefined);
    return this.planOf(offer, wanted ?? first, { gone: request.way !== undefined && !wanted, mustChoose: !wanted && !first.best });
  }

  /** The same swap by another of its ways (SwapQuote.id); nothing is asked again. */
  async chooseWay(plan: SwapPlan, id: string): Promise<SwapPlan> {
    const offer = this.offerOf(plan);
    const way = offer.ways.find((each) => each.id === id && each.amountOut !== undefined);
    if (!way) throw new TradeError('Diesen Weg gibt es nicht mehr. Hol ein neues Angebot.');
    return this.planOf(offer, way);
  }

  /** The swap of a plan with the numbers of now: by the way somebody chose, else by the best one. */
  async renew(plan: SwapPlan): Promise<SwapPlan> {
    return this.prepareSwap({ ...this.offerOf(plan).request, way: plan.quotes.find((quote) => quote.chosen && !quote.best)?.id });
  }

  /**
   * The swap of a plan asked for anew after the way `failed` did not go: by the best of the others. By that way again only
   * where there is no other the app would take by itself.
   */
  async besides(plan: SwapPlan, failed: string | undefined): Promise<SwapPlan> {
    const fresh = await this.prepareSwap({ ...this.offerOf(plan).request, byHand: true, way: undefined });
    const other = fresh.quotes.find((quote) => quote.id !== failed && quote.amountOut !== undefined && !quote.caution && !isTrap(quote.sale));
    return other ? this.chooseWay(fresh, other.id) : fresh;
  }

  private offerOf(plan: SwapPlan): Offer {
    const offer = this.offers.get(plan);
    if (!offer) throw new TradeError('Diesen Tausch kennt die App nicht mehr. Hol ein neues Angebot.');
    return offer;
  }

  /**
   * Plays the ways of an offer at the chain and writes into them what came of it: what really arrives, or why the chain
   * would refuse. The pools always; an aggregator's transaction only for tokens no list knows (it has to be built for
   * that, and their failures come from such tokens); it is played before it is sent in any case.
   */
  private async tryOffer(offer: Offer): Promise<void> {
    const { inRef, outRef, directIn, directOut, amountIn, slippage, ways, request } = offer;
    const { chainId } = request;
    const me = this.wallet.requireEngine().address;
    const node = this.wallet.provider(chainId) as unknown as Partial<RawCaller>;
    const listed = (token: TokenRef | undefined) => !token || trustedToken(chainId, token.address);
    const trials = new Map<Way, Trial>();
    const cautions = new Map<Way, string[]>();
    const enter = (way: Way, trial: Trial, result: TrialResult, quoted = way.amountOut) => {
      if (result.kind === 'fails' || (result.kind === 'doubt' && quoted === undefined)) {
        way.amountOut = undefined;
        way.error = `würde scheitern: ${result.reason}`;
      } else if (result.kind === 'doubt') {
        way.state = 'doubt';
        cautions.set(way, [`In der Probe an der Chain ist dieser Weg gescheitert (${result.reason}). Ob das auch für deine Wallet gilt, ließ sich nicht prüfen. Scheitert er wirklich, kostet das nur Gas.`]);
      } else if (result.kind === 'goes') {
        way.state = 'goes';
        way.tried = true;
        way.amountOut = result.out;
        way.swapGas = result.gas;
        // the router counts what leaves the pool, the wallet what arrives: each is held to its own number
        if (!result.bent && quoted !== undefined && quoted > result.out && way.legs) way.routerMin = applySlippage(quoted, slippage);
        if (result.settleFirst) way.settleFirst = true;
        trials.set(way, { ...trial, swaps: trial.swaps.map((swap) => ({ ...swap, minOut: 0n, ...(result.settleFirst ? { settleFirst: true } : {}) })) });
      }
    };
    const inPools = async () => {
      const own = ways.filter((way) => way.legs && way.error === undefined);
      const built = await Promise.all(
        own.map(async (way) => {
          const least = [...(way.twoStep ? [applySlippage(way.twoStep.first.amountOut, slippage)] : []), way.amountOut === undefined ? 0n : applySlippage(way.amountOut, slippage)];
          const tokens = [directIn!, ...(way.twoStep ? [way.twoStep.mid] : []), directOut!].map(({ address }) => address);
          return this.poolTrial(chainId, way.legs!, tokens, amountIn, least, { wrap: !inRef, expected: way.twoStep?.first.amountOut }).catch(() => undefined);
        }),
      );
      const played = own.flatMap((way, index) => (built[index] ? [{ way, trial: built[index] }] : []));
      const results = await tryWays(node, me, played.map(({ trial }) => trial));
      played.forEach(({ way, trial }, index) => enter(way, trial, results[index]!));
    };
    const overAggregators = async () => {
      if (listed(inRef) && listed(outRef)) return;
      await Promise.all(
        ways.map(async (way) => {
          if (!way.route) return;
          const { route } = way;
          const played = async (percent: number) => {
            const trial = await this.routeTrial(route, inRef, outRef, applySlippage(route.amountOut, percent), percent);
            return trial && { trial, result: (await tryWays(node, me, [trial]))[0]! };
          };
          const first = await played(slippage);
          if (!first) return;
          // (a token that keeps part of a transfer: less arrives than the slippage allows; measured with more room)
          const again = first.result.kind === 'fails' || first.result.kind === 'doubt' ? await played(TAXED_SLIPPAGE) : undefined;
          const { trial, result } = again?.result.kind === 'goes' ? again : first;
          enter(way, trial, result);
        }),
      );
    };
    const hooks = async () => {
      await Promise.all(
        ways.map(async (way) => {
          if (way.legs) way.hook = await this.hookOf(chainId, way.legs);
        }),
      );
    };
    await Promise.all([inPools(), overAggregators(), hooks()]);
    const v4 = ways.some((way) => way.legs?.some((leg) => leg.v4Key)) ? await this.v4(chainId) : undefined;
    for (const way of ways) {
      const key = way.legs?.length === 1 ? way.legs[0]!.v4Key : undefined;
      way.hookPips ??= way.hook?.totalPips;
      // a hook that answers no quoter: what it takes, told by the price of the pool
      if (v4 && key && key.hooks !== ZeroAddress && way.tried && way.hookPips === undefined) {
        way.hookPips = await v4.spotLoss(key, v4.bookToken(key.currency0) === getAddress(directIn!.address), amountIn, way.amountOut!).catch(() => undefined);
      }
      const said = [
        ...(request.byHand && isDear(way) ? [`Ein Tausch in diesem Pool kostet ${pipsText(way.hookPips!)}, das bestimmt sein Hook. Über ${pipsText(MAX_HOOK_SWAP_COST_PIPS)} nimmt die App einen Weg nie von selbst.`] : []),
        ...(cautions.get(way) ?? []),
      ];
      if (said.length && way.amountOut !== undefined) way.caution = said.join(' ');
    }
    // could it be sold again? Asked for a token no list knows, of the ways that go
    if (request.byHand && outRef && !listed(outRef)) {
      const goes = ways.filter((way) => trials.has(way));
      const sales = await Promise.all(goes.map((way) => this.saleOf(offer, way, trials.get(way)!, goes).catch(() => undefined)));
      goes.forEach((way, index) => {
        way.sale = saleAnywhere(sales[index], way.amountOut!, goes.map((other, at) => ({ bought: other.amountOut!, sale: sales[at] })));
      });
    }
  }

  /** The swaps in the app's pools as a trial: `tokens` from the one paid to the one bought, `least` of each swap. */
  private async poolTrial(
    chainId: string,
    legs: readonly PoolLeg[],
    tokens: readonly string[],
    amountIn: bigint,
    least: readonly bigint[],
    { wrap, expected, settleFirst }: { wrap: boolean; expected?: bigint; settleFirst?: boolean },
  ): Promise<Trial> {
    const swaps = await Promise.all(
      legs.map(async (leg, index) => ({
        ...(await this.legSwap(chainId, leg, tokens[index]!, tokens[index + 1]!, least[index]!)),
        ...(index && expected !== undefined ? { expected } : {}),
        ...(settleFirst && leg.v4Key ? { settleFirst } : {}),
      })),
    );
    return { ...(wrap ? { wrap: tokens[0]! } : {}), amountIn, swaps };
  }

  /** One swap in one pool, as swapInPool sends it. */
  private async legSwap(chainId: string, leg: PoolLeg, tokenIn: string, tokenOut: string, minOut: bigint): Promise<TrialSwap> {
    const { swapRouter: to } = dexContractsOn(leg.dex, chainId, this.contracts);
    if (leg.v4Key) {
      const key = leg.v4Key;
      const v4 = await this.needV4(chainId);
      const zeroForOne = v4.bookToken(key.currency0) === getAddress(tokenIn);
      return {
        tokenIn,
        tokenOut,
        to,
        permit2: true,
        minOut,
        bends: true,
        data: (amountIn, amountOutMinimum, settleFirst) => v4SwapData({ key, zeroForOne, amountIn, amountOutMinimum, weth: v4.weth, deadline: NO_DEADLINE, hopPrice: v4.hopPrice, settleFirst }),
      };
    }
    const recipient = this.wallet.requireEngine().address;
    return {
      tokenIn,
      tokenOut,
      to,
      minOut,
      bends: true,
      data: (amountIn, amountOutMinimum) => dexAdapter(leg.dex).swapData({ tokenIn, tokenOut, key: leg.key, recipient, deadline: NO_DEADLINE, amountIn, amountOutMinimum }),
    };
  }

  /** An aggregator's transaction as a trial (undefined: it does not build one now). */
  private async routeTrial(route: AggregatorRoute, tokenIn: TokenRef | undefined, tokenOut: TokenRef | undefined, minOut: bigint, slippagePercent: number): Promise<Trial | undefined> {
    const aggregator = this.aggregators.find((candidate) => candidate.id === route.aggregator);
    try {
      const tx = await aggregator!.build(
        route,
        { tokenIn: tokenIn?.address, tokenOut: tokenOut?.address, amountIn: route.amountIn, recipient: this.wallet.requireEngine().address, minOut },
        slippagePercent,
        await this.deadline(route.chainId),
      );
      return { amountIn: route.amountIn, swaps: [{ tokenIn: tokenIn?.address, tokenOut: tokenOut?.address, to: tx.to, data: () => tx.data, minOut, bends: false }] };
    } catch {
      return undefined;
    }
  }

  /** What a sale of the token right after the purchase by this way would bring: in the same pool, for an aggregator in the best one. */
  private async saleOf(offer: Offer, way: Way, buy: Trial, goes: readonly Way[]): Promise<SaleResult | undefined> {
    const { chainId } = offer.request;
    const node = this.wallet.provider(chainId) as unknown as Partial<RawCaller>;
    const me = this.wallet.requireEngine().address;
    const { directIn, directOut, inRef, outRef } = offer;
    const bought = way.amountOut!;
    const [leg] = (way.legs ?? goes.find((other) => other.legs?.length === 1)?.legs ?? []).slice(-1);
    if (leg && directIn && directOut) {
      const back = way.twoStep?.mid.address ?? directIn.address;
      return trySale(node, me, { buy, bought, paid: way.twoStep?.first.amountOut ?? offer.amountIn }, await this.legSwap(chainId, leg, directOut.address, back, 0n));
    }
    const aggregator = this.aggregators.find((candidate) => candidate.id === way.route?.aggregator);
    const amount = (bought * 999n) / 1000n;
    const route = await aggregator?.route(chainId, outRef?.address, inRef?.address, amount, { in: offer.decimalsOut, out: offer.decimalsIn });
    const sell = route && (await this.routeTrial(route, outRef, inRef, applySlippage(route.amountOut, TAXED_SLIPPAGE), TAXED_SLIPPAGE));
    return sell && trySale(node, me, { buy, bought, paid: offer.amountIn }, { ...sell.swaps[0]!, fixed: amount });
  }

  /** The plan for one way of an offer. `gone`: the way asked for is not there any more; `mustChoose`: none is taken by itself. */
  private async planOf(offer: Offer, taken: Way, { gone = false, mustChoose = false } = {}): Promise<SwapPlan> {
    const { inRef, outRef, directIn, directOut, weth, gasSymbol, decimalsIn, decimalsOut, amountIn, slippage, native, maxFee, gasCost, usdIn, usdOut, usdGas, weighGas, ways, request } = offer;
    const { chainId } = request;
    const { route, twoStep, legs } = taken;
    // two pools: a second approval and swap, paid in gas as well; and a hook can need more than a swap usually does
    const usual = GAS.swap * BigInt(legs?.length ?? 1);
    const measured = ((taken.swapGas ?? 0n) * 13n) / 10n;
    const wayGas = gasCost + (twoStep ? (GAS.approve + GAS.swap) * maxFee : 0n) + (measured > usual ? (measured - usual) * maxFee : 0n);
    if (!route && wayGas > gasCost && !request.probe && (inRef ? wayGas > native : amountIn + wayGas > native)) {
      throw new TradeError(`Zu wenig ${gasSymbol} für das Gas ${twoStep ? 'der zwei Schritte ' : ''}auf ${chainLabel(chainId)}.`);
    }
    const gasRef = (address: string | undefined): TokenRef => ({ address: address ?? ZeroAddress, symbol: gasSymbol, decimals: 18 });
    const tokenIn = route ? (inRef ?? gasRef(weth?.address)) : directIn!;
    const tokenOut = route ? (outRef ?? gasRef(weth?.address)) : directOut!;
    const quoteOut = taken.amountOut!;
    const minOut = applySlippage(quoteOut, slippage);
    const symbolIn = inRef ? inRef.symbol : gasSymbol;
    const symbolOut = outRef ? outRef.symbol : gasSymbol;
    const best = ways.find((way) => way.best);
    const warnings: string[] = [];
    if (gone) warnings.push('Den Weg, den du gewählt hattest, gibt es für diesen Betrag gerade nicht. Jetzt steht hier der beste.');
    if (offer.unsure && taken.via === 'pool') {
      warnings.push('Nicht alle Pools haben geantwortet: Vielleicht gibt es einen besseren Weg. Kommt dir der Preis schlecht vor, hol in einer Minute ein neues Angebot.');
    }
    const sale = taken.sale && saleWarning(taken.sale, symbolOut);
    if (sale) warnings.push(sale);
    if (usdIn !== undefined && usdOut !== undefined) {
      const valueIn = Number(formatUnits(amountIn, decimalsIn)) * usdIn;
      const valueOut = Number(formatUnits(quoteOut, decimalsOut)) * usdOut;
      if (valueIn > 0 && valueOut < valueIn * 0.97) {
        warnings.push(`Du bekommst etwa ${Math.round((1 - valueOut / valueIn) * 100)} % weniger Wert, als du gibst (${isDear(taken) ? 'vor allem durch den Hook des Pools' : 'wenig Liquidität oder ein großer Betrag'}).`);
      } else if (valueIn > 0 && valueOut > valueIn * TOO_GOOD) {
        warnings.push(`Nach den Kursen wäre das weit mehr wert, als du gibst. Geschenkt gibt es nichts: Ein Kurs stimmt nicht, oder ${symbolOut} ist ein Köder. Verlass dich nicht auf den angezeigten Wert.`);
      }
    }
    const bySize =
      usdIn === undefined || usdOut === undefined ? await this.impactOf(chainId, taken, { inRef, outRef, directIn, directOut, decimalsIn, decimalsOut }, amountIn) : undefined;
    const impact = typeof bySize === 'number' ? bySize : undefined;
    if (usdIn === undefined || usdOut === undefined) {
      if (impact !== undefined && impact > 0.03) {
        warnings.push(`Du bekommst etwa ${Math.round(impact * 100)} % weniger, als es für einen kleinen Betrag gäbe: Für so viel ist zu wenig Liquidität da.`);
      }
      warnings.push(
        `Den Dollarkurs von ${usdOut === undefined ? symbolOut : symbolIn} kennt die App nicht: Ob das Angebot gut ist, kann sie nicht prüfen. Vergleich es vorher mit dem Kurs auf einer anderen Seite.`,
      );
    }
    const { hook } = taken;
    if (taken.caution) warnings.push(taken.caution);
    else if (hook && hook.hookPips > 0) {
      warnings.push(`Dieser Pool hat einen Hook: Ein Tausch kostet dort ${pipsText(hook.totalPips)}, davon behält der Betreiber des Hooks ${pipsText(hook.hookPips)}.`);
    }
    // the way taken, what it brings more than the next best (or less than the best), and how the others compare
    const others = ways.filter((way) => way !== taken);
    const rival = (taken.best ? undefined : best) ?? others.find((way) => way.amountOut !== undefined);
    const lead = rival ? (taken.best ? leadText : behindText)(taken, rival, weighGas, decimalsOut, usdOut) : '';
    const name = taken.best ? 'Bester Weg' : 'Gewählter Weg';
    let way: string;
    if (route) {
      const sources = route.sources.map(sourceName);
      way = `${name}: ${taken.label} über ${sources.slice(0, 4).join(', ') || 'mehrere Pools'}${sources.length > 4 ? ' …' : ''}${lead}`;
    } else if (twoStep) {
      const { mid, first, second } = twoStep;
      way =
        `${name}: in zwei Schritten über ${mid.symbol} auf ${chainLabel(chainId)}: ${poolLabel(first)} (${symbolIn} → ${mid.symbol}), ` +
        `dann ${poolLabel(second)} (${mid.symbol} → ${symbolOut})${lead}`;
    } else {
      way = `${name}: direkt im Pool ${taken.label} auf ${chainLabel(chainId)}${lead}`;
    }
    const lines = [
      `${formatAmount(amountIn, decimalsIn)} ${symbolIn} tauschen${dollarsText(amountIn, decimalsIn, usdIn)}`,
      `Du bekommst etwa ${formatAmount(quoteOut, decimalsOut)} ${symbolOut}${dollarsText(quoteOut, decimalsOut, usdOut)}, mindestens ${formatAmount(minOut, decimalsOut)}${dollarsText(minOut, decimalsOut, usdOut)} (Slippage ${slippage.toLocaleString('de-DE')} %)`,
      way,
    ];
    if (twoStep) {
      lines.push(
        `Zwei Transaktionen nacheinander. Brächte der zweite Schritt nach dem ersten weniger als das Minimum, geht er nicht raus: Dann bleibt das ${twoStep.mid.symbol} im Wallet.`,
      );
    }
    let comparedLine: string | undefined;
    if (others.length) {
      const compared = others
        .slice(0, COMPARED_SHOWN)
        .map((other) => (other.amountOut !== undefined ? `${other.label} ${formatAmount(other.amountOut, decimalsOut)}` : reasonOf(other.label, shortReason(other.error))));
      if (others.length > COMPARED_SHOWN) compared.push(`${others.length - COMPARED_SHOWN} weitere`);
      lines.push((comparedLine = `Verglichen: ${compared.join(' · ')}`));
    }
    const routeGas = route && route.gas > 0n ? route.gas : GAS.swap;
    const gasShown = route ? ((measured > routeGas ? measured : routeGas) + (inRef ? GAS.approve : 0n)) * maxFee : wayGas;
    lines.push(`Gas: ${mostText(gasShown, gasSymbol, true)}${dollarsText(gasShown, 18, usdGas)}`);
    const quotes = ways.map((each): SwapQuote => {
      const { id, via, label, amountOut, net, gasUsd, error, tried, hookPips, caution, state, sale: resale } = each;
      return { id, via, label, amountOut, net, gasUsd, error, tried, hookPips, caution, doubt: state === 'doubt' ? true : undefined, sale: resale, best: each.best, chosen: each === taken && !mustChoose };
    });
    const note = taken.best ? wayNote(quotes, decimalsOut, symbolOut, usdOut) : undefined;
    if (note) lines.push(note);
    const plan: SwapPlan = {
      chainId,
      at: offer.at,
      via: taken.via,
      ...(legs ? { dex: legs[0]!.dex, pool: legs[0]!.pool, key: legs[0]!.key, v4Key: legs[0]!.v4Key } : { dex: undefined, pool: undefined, key: undefined, v4Key: undefined }),
      next: twoStep ? { ...legs![1]!, mid: twoStep.mid, midOut: twoStep.first.amountOut } : undefined,
      route,
      tokenIn,
      tokenOut,
      nativeIn: !inRef,
      nativeOut: !outRef,
      wrapIn: !route && !inRef,
      unwrapOut: !route && !outRef,
      amountIn,
      quoteOut,
      minOut,
      slippagePercent: slippage,
      symbolIn,
      symbolOut,
      usdIn,
      usdOut,
      ...(impact !== undefined ? { impact } : {}),
      ...(typeof bySize === 'string' ? { unmeasured: bySize } : {}),
      ...(hook ? { hook } : {}),
      ...(taken.routerMin !== undefined ? { routerMin: taken.routerMin } : {}),
      ...(taken.settleFirst ? { settleFirst: true } : {}),
      ...(taken.state ? { tried: taken.state } : {}),
      ...(mustChoose ? { mustChoose } : {}),
      wayLabel: taken.label,
      quotes,
      wayNote: note,
      lines,
      ...(comparedLine ? { compared: comparedLine } : {}),
      warnings,
    };
    this.offers.set(plan, offer);
    return plan;
  }

  /**
   * Sends the swap (after the user confirmed it): wrap, approve, swap, unwrap, one after the other. In two pools the
   * second swap goes out only if it still brings the minimum for what the first one brought. `watch` hears of the swap
   * while it goes out, of every version of it; of two swaps the first is told as 'first'.
   */
  async swap(plan: SwapPlan, progress: Progress, watch?: SwapWatch): Promise<SwapResult> {
    if (plan.mustChoose) throw new NotSentError('Für diesen Tausch nimmt die App keinen Weg von selbst. Wähl erst einen aus.');
    const last = watch && stepWatch(watch, 'last');
    if (plan.via !== 'pool') return this.swapViaAggregator(plan, progress, last);
    const engine = this.wallet.requireEngine();
    const { chainId } = plan;
    const first: PoolLeg = { dex: plan.dex!, pool: plan.pool!, key: plan.key!, v4Key: plan.v4Key };
    const least = plan.routerMin ?? plan.minOut;
    const hashes: string[] = [];
    return engine.sendLock(chainId).run(async () => {
      const { next: then, settleFirst } = plan;
      const tokens = [plan.tokenIn, ...(then ? [then.mid] : []), plan.tokenOut].map(({ address }) => address);
      const mins = [...(then ? [applySlippage(then.midOut, plan.slippagePercent)] : []), least];
      await this.lastTrial(plan, progress, () => this.poolTrial(chainId, then ? [first, then] : [first], tokens, plan.amountIn, mins, { wrap: plan.wrapIn, expected: then?.midOut, settleFirst }));
      if (plan.wrapIn) {
        progress(`${plan.symbolIn} in ${plan.tokenIn.symbol} umwandeln …`);
        hashes.push(await this.send(chainId, plan.tokenIn.address, weth9.encodeFunctionData('deposit'), plan.amountIn));
      }
      let done: { hash: string; received: bigint };
      const next = plan.next;
      try {
        if (next) {
          const { mid } = next;
          const step = await this.swapInPool(chainId, first, plan.tokenIn, mid, plan.amountIn, applySlippage(next.midOut, plan.slippagePercent), progress, hashes, watch && stepWatch(watch, 'first'), settleFirst);
          done = await this.secondStep(plan, next, step.received, progress, hashes, last);
        } else {
          done = await this.swapInPool(chainId, first, plan.tokenIn, plan.tokenOut, plan.amountIn, least, progress, hashes, last, settleFirst);
        }
      } catch (error) {
        if (!plan.wrapIn || error instanceof HalfwayError || !(error instanceof Error)) throw error;
        const text = `${error.message} ${await this.unwrapAgain(plan, /Keine Bestätigung/.test(error.message))}`;
        throw error instanceof WayRefusedError ? new WayRefusedError(text, silence(error)) : new TradeError(text, silence(error));
      }
      const received = done.received;
      let note: string | undefined;
      if (plan.unwrapOut && received > 0n) {
        progress(`${plan.tokenOut.symbol} in ${plan.symbolOut} umwandeln …`);
        try {
          hashes.push(await this.send(chainId, plan.tokenOut.address, weth9.encodeFunctionData('withdraw', [received])));
        } catch (error) {
          // the swap itself is through: no failure, or a bot would do it again
          note = `Das Umwandeln in ${plan.symbolOut} hat nicht geklappt (${(error as Error).message}): Es liegt als ${plan.tokenOut.symbol} im Wallet, gleich viel wert.`;
          progress(note);
        }
      }
      return { hashes, swapHash: done.hash, received, ...(note ? { note } : {}) };
    });
  }

  /** The second of two swaps, with all the first one brought, if it still brings the minimum; else a HalfwayError. */
  private async secondStep(plan: SwapPlan, next: NonNullable<SwapPlan['next']>, amount: bigint, progress: Progress, hashes: string[], watch?: TxWatch): Promise<{ hash: string; received: bigint }> {
    const { chainId, tokenOut } = plan;
    const { mid } = next;
    const least = plan.routerMin ?? plan.minOut;
    const left = `${formatAmount(amount, mid.decimals)} ${mid.symbol} liegen im Wallet; tausche sie neu, wenn du willst.`;
    let again: bigint | undefined;
    for (let tries = 0; tries < READ_TRIES && again === undefined; tries++) {
      if (tries) await sleep(READ_PAUSE_MS);
      again = await this.quoteLeg(chainId, next, mid.address, tokenOut.address, amount);
    }
    if (again === undefined) throw new HalfwayError(`Der erste Schritt ist durch, für den zweiten antwortet ${chainLabel(chainId)} gerade nicht. ${left}`);
    if (again < least) throw new HalfwayError(`Der erste Schritt ist durch, der zweite brächte jetzt weniger als das Minimum (der Kurs hat sich bewegt). ${left}`);
    try {
      return await this.swapInPool(chainId, next, mid, tokenOut, amount, least, progress, hashes, watch, plan.settleFirst);
    } catch (error) {
      throw new HalfwayError(`Der erste Schritt ist durch, der zweite nicht: ${(error as Error).message} ${/Keine Bestätigung/.test((error as Error).message) ? 'Sieh im Wallet nach, ob er noch durchgeht.' : left}`);
    }
  }

  /**
   * The way once more as it goes out now, before the coin is wrapped or an allowance paid: prices move and hooks change
   * their mind. Stops it only where it is certain, or where it went when it was offered; a silent node stops nothing. The
   * router's least does not count what a token keeps on the way into the wallet: what arrives there is held to the promise.
   */
  private async lastTrial(plan: SwapPlan, progress: Progress, trialOf: () => Promise<Trial>): Promise<void> {
    progress('Probiere den Tausch an der Chain aus (kostet nichts) …');
    const node = this.wallet.provider(plan.chainId) as unknown as Partial<RawCaller>;
    let result: TrialResult | undefined;
    try {
      [result] = await tryWays(node, this.wallet.requireEngine().address, [await trialOf()], { exact: true, patienceMs: LAST_TRIAL_MS });
    } catch {
      return;
    }
    const reason =
      result?.kind === 'fails' || (result?.kind === 'doubt' && plan.tried === 'goes')
        ? `Der Tausch würde gerade scheitern: ${result.reason}`
        : result?.kind === 'goes' && result.out < plan.minOut
          ? `Es kämen jetzt nur ${formatAmount(result.out, plan.nativeOut ? 18 : plan.tokenOut.decimals)} ${plan.symbolOut} in der Wallet an, weniger als das Minimum`
          : undefined;
    if (reason) throw new NotSentError(`${reason}. Die App hat nichts gesendet, getauscht ist nichts und bezahlt auch nichts.`);
  }

  /** The coin was wrapped for a swap that did not happen: back into the coin, so the wallet is as before. */
  private async unwrapAgain(plan: SwapPlan, open: boolean): Promise<string> {
    const amount = formatAmount(plan.amountIn, 18);
    // (the swap may still go through: it needs the wrapped coin)
    if (open) return `${amount} ${plan.symbolIn} liegen dafür als ${plan.tokenIn.symbol} bereit.`;
    try {
      await this.send(plan.chainId, plan.tokenIn.address, weth9.encodeFunctionData('withdraw', [plan.amountIn]));
      return `Deine ${amount} ${plan.symbolIn} sind zurück.`;
    } catch {
      return `${amount} ${plan.symbolIn} liegen jetzt als ${plan.tokenIn.symbol} im Wallet, gleich viel wert.`;
    }
  }

  /**
   * What a confirmed transaction brought. It is through: a node that is silent right after it must not make it look
   * like a failure (a bot would do it again). So the balance is asked for a few times, then the receipt itself tells.
   */
  private async brought(read: () => Promise<bigint>, receipt: TransactionReceipt, token: string | undefined, expected: bigint): Promise<bigint> {
    return afterwards(read, () => (token && tokenFlows(receipt, this.wallet.requireEngine().address).get(getAddress(token))) || expected);
  }

  /** One swap in one pool of the app (approval of the amount, then the router): what it brought, by the balance. */
  private async swapInPool(
    chainId: string,
    leg: PoolLeg,
    tokenIn: TokenRef,
    tokenOut: TokenRef,
    amountIn: bigint,
    minOut: bigint,
    progress: Progress,
    hashes: string[],
    watch?: TxWatch,
    settleFirst?: boolean,
  ): Promise<{ hash: string; received: bigint }> {
    const engine = this.wallet.requireEngine();
    const contracts = dexContractsOn(leg.dex, chainId, this.contracts);
    let permit: SignedPermit | undefined;
    if (leg.v4Key) {
      const approved = await this.approveV4(chainId, tokenIn, contracts.swapRouter, amountIn, progress);
      hashes.push(...approved.hashes);
      permit = approved.permit;
    } else {
      const approve = await this.approve(chainId, tokenIn, contracts.swapRouter, amountIn, progress);
      if (approve) hashes.push(approve);
    }
    const before = await this.heldBalance(chainId, tokenOut.address, engine.address);
    progress(`Tausche ${formatAmount(amountIn, tokenIn.decimals)} ${tokenIn.symbol} …`);
    const deadline = await this.deadline(chainId);
    const data = leg.v4Key
      ? await this.v4SwapCall(chainId, leg.v4Key, tokenIn.address, amountIn, minOut, deadline, permit, settleFirst)
      : dexAdapter(leg.dex).swapData({
          tokenIn: tokenIn.address,
          tokenOut: tokenOut.address,
          key: leg.key,
          recipient: engine.address,
          deadline,
          amountIn,
          amountOutMinimum: minOut,
        });
    const receipt = await this.sendForReceipt(chainId, contracts.swapRouter, data, 0n, watch);
    hashes.push(receipt.hash);
    const received = await this.brought(async () => (await this.balanceOf(chainId, tokenOut.address, engine.address)) - before, receipt, tokenOut.address, minOut);
    return { hash: receipt.hash, received };
  }

  /** What one pool brings for an amount now (undefined: the quote failed). */
  private async quoteLeg(chainId: string, leg: PoolLeg, tokenIn: string, tokenOut: string, amountIn: bigint): Promise<bigint | undefined> {
    const from = this.wallet.requireEngine().address;
    try {
      if (leg.v4Key) {
        const v4 = await this.v4(chainId);
        if (!v4) return undefined;
        const zeroForOne = v4.bookToken(leg.v4Key.currency0) === getAddress(tokenIn);
        return (await v4.quote(leg.v4Key, zeroForOne, amountIn, from, false)).amountOut;
      }
      const contracts = dexContractsOn(leg.dex, chainId, this.contracts);
      const adapter = dexAdapter(leg.dex);
      const quoter = new Contract(contracts.quoter, adapter.quoterAbi, this.wallet.provider(chainId));
      return (await adapter.quote(quoter, { pool: leg.pool, tokenIn, tokenOut, key: leg.key, amountIn }, from)).amountOut;
    } catch {
      return undefined;
    }
  }

  /**
   * What a swap loses by its size, from a hundredth of it by the same way (a tenth where a hundredth is too little to
   * tell); else why it could not be measured.
   */
  private async impactOf(
    chainId: string,
    way: { via: SwapQuote['via']; amountOut?: bigint; hookPips?: number; twoStep?: TwoStep },
    pair: { inRef?: TokenRef; outRef?: TokenRef; directIn?: TokenRef; directOut?: TokenRef; decimalsIn: number; decimalsOut: number },
    amountIn: bigint,
  ): Promise<number | 'silent' | 'small'> {
    const aggregator = this.aggregators.find((candidate) => candidate.id === way.via);
    const missed: unknown[] = [];
    let silent = false;
    for (const parts of IMPACT_PARTS) {
      const part = amountIn / parts;
      if (part < LEAST_UNITS || !way.amountOut) continue;
      let small: bigint | undefined;
      try {
        if (aggregator) {
          const { inRef, outRef, decimalsIn, decimalsOut } = pair;
          small = (await aggregator.route(chainId, inRef?.address, outRef?.address, part, { in: decimalsIn, out: decimalsOut }))?.amountOut;
        } else if (pair.directIn && pair.directOut) {
          const between = way.twoStep?.mid.address;
          // (a way over a dear hook is measured there as well)
          const best = async (from: string, to: string, amount: bigint) => affordable((await this.poolQuotes(chainId, from, to, amount, missed, isDear(way))).quotes);
          const first = await best(pair.directIn.address, between ?? pair.directOut.address, part);
          small = between && first ? (await best(between, pair.directOut.address, first.amountOut))?.amountOut : first?.amountOut;
        }
      } catch (error) {
        silent ||= isSilentService(error) || isNoAnswer(error);
        continue;
      }
      if (small !== undefined && small >= LEAST_UNITS) return lostBySize(amountIn, way.amountOut, part, small);
    }
    return silent || missed.length ? 'silent' : 'small';
  }

  /** The tokens a swap in two steps may go through: the coin of the chain, its dollars, and what the market pairs the two with. */
  private async tokensBetween(chainId: string, tokenIn: string, tokenOut: string, weth: string | undefined): Promise<string[]> {
    const exclude = new Set([getAddress(tokenIn), getAddress(tokenOut)]);
    // the oracle's stablecoins: the chain's known ones and those it learned from the wallet (test chains)
    const oracle = await this.wallet.oracle(chainId).catch(() => undefined);
    const stables = oracle?.stableAddresses?.() ?? knownStables(chainId);
    const usual = [...new Set([...(weth ? [getAddress(weth)] : []), ...stables.map((address) => getAddress(address))])]
      .filter((address) => !exclude.has(address))
      .slice(0, MAX_BETWEEN);
    const fresh = (addresses: readonly string[]) => addresses.filter((address) => !exclude.has(address) && !usual.includes(address));
    // where the market does not know the token's pools, the chain's largest tokens (X Layer: shares against xBTC, wSPYx)
    const market = fresh(await this.marketBetween(chainId, tokenIn, tokenOut));
    const more = market.length ? market : fresh(listedTokens(chainId).filter((token) => token.kind !== 'stable').map((token) => getAddress(token.address)));
    return [...usual, ...more.slice(0, MAX_BETWEEN_MARKET)];
  }

  /** Whether an offer on this chain looks for two steps through the app's own pools from the start. */
  private ownStepsFirst(chainId: string): boolean {
    return OWN_DEXES_CHAINS.has(chainId) || !this.aggregators.some((aggregator) => aggregator.supports(chainId));
  }

  /**
   * Reads what an offer for the pair asks for whatever the amount: the tokens, their prices, the pools of the DEXes, those
   * of the tokens between. Called as soon as both tokens stand in the form, so that the first offer does not wait for it.
   * Nothing depends on it: what fails here the offer asks for itself.
   */
  async readAhead(chainId: string, tokenIn: string | undefined, tokenOut: string | undefined): Promise<void> {
    const id = [chainId, tokenIn ?? '', tokenOut ?? ''].join('|').toLowerCase();
    if (Date.now() - (this.aheadAt.get(id) ?? 0) < AHEAD_MS) return;
    this.aheadAt.set(id, Date.now());
    try {
      const provider = this.wallet.provider(chainId);
      const weth = await this.wrappedGas(chainId);
      const [own, other] = await Promise.all([tokenIn, tokenOut].map((token) => (token ? this.tokenRef(chainId, token) : Promise.resolve(weth))));
      if (!own || !other || own.address === other.address) return;
      const v4 = this.v4(chainId);
      const pools = async (a: string, b: string): Promise<unknown> => {
        const keys = v4.then((found) => found && this.marketKeys(chainId, found, a, b, candidateKeys(a, b, found.weth)));
        return Promise.all([this.poolMap(chainId, provider).poolsOf(a, b), keys]);
      };
      const between = this.ownStepsFirst(chainId) ? this.tokensBetween(chainId, own.address, other.address, weth?.address) : Promise.resolve([]);
      await Promise.all([
        pools(own.address, other.address),
        between.then((mids) => Promise.all(mids.flatMap((mid) => [pools(own.address, mid), pools(mid, other.address)]))),
        this.wallet.fees(provider),
        ...[own, other, ...(weth ? [weth] : [])].map(({ address }) => this.usd(chainId, address)),
      ]);
    } catch {
      this.aheadAt.delete(id);
    }
  }

  /**
   * Direct ways through one token between, the wrapped gas coin or a stablecoin of the chain, the best first: the best
   * pool to it, then the best pool from it for what the first one brings. For tokens that trade against one of them only
   * (the stock tokens of Robinhood Chain against USDG or WETH). `byHand`: see poolQuotes. `mute` gets the pools of a first
   * step whose hook refused the quoter: what would go into the second is not known then.
   */
  private async twoSteps(chainId: string, tokenIn: string, tokenOut: string, amountIn: bigint, weth: string | undefined, missed: unknown[], byHand = false, mute: PoolLeg[] = []): Promise<TwoStep[]> {
    const between = await this.tokensBetween(chainId, tokenIn, tokenOut, weth);
    const tries = await Promise.all(
      between.map(async (mid) => {
        // (by hand a pool with a dear hook goes here too: what was bought there over two steps could not be sold otherwise)
        const begin = await this.poolQuotes(chainId, tokenIn, mid, amountIn, missed, byHand);
        const first = affordable(begin.quotes);
        if (!first || first.amountOut === 0n) {
          mute.push(...begin.silent);
          return undefined;
        }
        const { quotes, silent } = await this.poolQuotes(chainId, mid, tokenOut, first.amountOut, missed, byHand);
        const second = affordable(quotes);
        if (second && second.amountOut > 0n) return { first, second, mid };
        return silent[0] ? { first, second: { ...silent[0], amountOut: 0n }, mid, silent: true } : undefined;
      }),
    );
    const found = tries.filter((each) => each !== undefined).sort((a, b) => cmp(b.second.amountOut, a.second.amountOut));
    const most = Number(found[0]?.second.amountOut ?? 0n);
    const steps = await Promise.all(
      found
        .filter(({ second, silent }) => silent || Number(second.amountOut) >= most * WORTH_SHOWING)
        .slice(0, BETWEEN_SHOWN)
        .map(async ({ mid, ...way }) => this.tokenRef(chainId, mid).then((ref): TwoStep => ({ ...way, mid: ref }), () => undefined)),
    );
    return steps.filter((step) => step !== undefined);
  }

  /** An aggregator: the transaction is built now and checked (receiver, amount, minimum), then approve and swap. */
  private async swapViaAggregator(plan: SwapPlan, progress: Progress, watch?: TxWatch): Promise<SwapResult> {
    const engine = this.wallet.requireEngine();
    const { chainId } = plan;
    const aggregator = this.aggregators.find((candidate) => candidate.id === plan.route?.aggregator);
    if (!aggregator || !plan.route) throw new TradeError(`${plan.wayLabel} ist nicht verfügbar.`);
    const hashes: string[] = [];
    const provider = this.wallet.provider(chainId);
    return engine.sendLock(chainId).run(async () => {
      progress(`Hole die Transaktion von ${aggregator.name} …`);
      let tx;
      try {
        tx = await aggregator.build(
          plan.route!,
          {
            tokenIn: plan.nativeIn ? undefined : plan.tokenIn.address,
            tokenOut: plan.nativeOut ? undefined : plan.tokenOut.address,
            amountIn: plan.amountIn,
            recipient: engine.address,
            minOut: plan.minOut,
          },
          // (less arrives than the route names, as a token keeps part of a transfer: the least follows what arrives)
          plan.quoteOut < plan.route!.amountOut ? Math.max(plan.slippagePercent, slippageTo(plan.route!.amountOut, plan.minOut)) : plan.slippagePercent,
          await this.deadline(chainId),
        );
      } catch (error) {
        throw new NotSentError((error as Error).message, silence(error));
      }
      const { to, data } = tx;
      await this.lastTrial(plan, progress, async () => ({
        amountIn: plan.amountIn,
        swaps: [{ tokenIn: plan.nativeIn ? undefined : plan.tokenIn.address, tokenOut: plan.nativeOut ? undefined : plan.tokenOut.address, to, data: () => data, minOut: plan.minOut, bends: false }],
      }));
      if (!plan.nativeIn) {
        const approve = await this.approve(chainId, plan.tokenIn, tx.to, plan.amountIn, progress);
        if (approve) hashes.push(approve);
      }
      const balance = () =>
        plan.nativeOut
          ? provider.getBalance(engine.address, engine.sendLock(chainId).readTag)
          : this.balanceOf(chainId, plan.tokenOut.address, engine.address);
      const before = await this.heldBalance(chainId, plan.nativeOut ? undefined : plan.tokenOut.address, engine.address);
      progress(`Tausche ${formatAmount(plan.amountIn, plan.tokenIn.decimals)} ${plan.symbolIn} über ${aggregator.name} …`);
      const receipt = await this.sendForReceipt(chainId, tx.to, tx.data, tx.value, watch);
      hashes.push(receipt.hash);
      // the gas coin bought: the fee of the swap itself came out of the same balance
      const fee = plan.nativeOut ? receipt.gasUsed * receipt.gasPrice : 0n;
      const received = await this.brought(async () => (await balance()) - before + fee, receipt, plan.nativeOut ? undefined : plan.tokenOut.address, plan.minOut);
      return { hashes, swapHash: receipt.hash, received };
    });
  }

  /** Most of the gas coin a swap can use: the balance minus the gas of wrap, approve and swap, with room. */
  async maxNative(chainId: string): Promise<bigint> {
    const engine = this.wallet.requireEngine();
    const provider = this.wallet.provider(chainId);
    const [native, { maxFee }] = await Promise.all([provider.getBalance(engine.address), this.wallet.fees(provider)]);
    const reserve = ((GAS.wrap + GAS.approve + GAS.swap) * maxFee * 3n) / 2n;
    return native > reserve ? native - reserve : 0n;
  }

  /**
   * What every direct pool of a pair among the DEXes of the chain brings. `missed` gets what the node did not answer, also
   * not when asked again. `byHand`: also Uniswap V4 pools whose hook takes more than a bot may pay, and those whose hook
   * refuses the quoter.
   */
  private async poolQuotes(chainId: string, tokenIn: string, tokenOut: string, amountIn: bigint, missed: unknown[], byHand = false): Promise<PoolQuotes> {
    const silent: PoolLeg[] = [];
    const dear: string[] = [];
    const provider = this.wallet.provider(chainId);
    const from = this.wallet.requireEngine().address;
    type Quote = PoolQuote;
    // all DEXes and all their pools at once (the reads are bundled by the provider); ties go to the earlier one
    const v3Quotes = async (): Promise<(Quote | undefined)[]> => {
      const { pools, missed: silentPools } = await this.poolMap(chainId, provider).poolsOf(tokenIn, tokenOut);
      missed.push(...silentPools);
      const quoters = new Map([...new Set(pools.map(({ dex }) => dex))].map((dex) => [dex, new Contract(dexContractsOn(dex, chainId, this.contracts).quoter, dexAdapter(dex).quoterAbi, provider)]));
      return Promise.all(
        pools.map(async ({ dex, pool, key }) => {
          try {
            const { amountOut } = await twice(() => dexAdapter(dex).quote(quoters.get(dex)!, { pool, tokenIn, tokenOut, key, amountIn }, from));
            return { dex, pool, key, amountOut };
          } catch (error) {
            // a pool without enough liquidity for the amount (the quote reverts) is skipped
            if (isNoAnswer(error)) missed.push(error);
            return undefined;
          }
        }),
      );
    };
    // Uniswap V4: its hook-less pools of the pair with the usual fees, the native coin standing for WETH, and those the
    // market knows besides (another fee, a hook: what it takes is in the quote, and the minimum holds against it)
    const v4Quotes = async (): Promise<(Quote | undefined)[]> => {
      const v4 = await this.v4(chainId);
      if (!v4) return [];
      const quoteOf = async (key: PoolKey): Promise<Quote | undefined> => {
        const leg = { dex: 'uniswap-v4' as const, pool: poolIdOf(key), key: key.fee, v4Key: key };
        try {
          return await twice(async () => {
            if ((await v4.stateView.getLiquidity(leg.pool)) === 0n) return undefined;
            const zeroForOne = v4.bookToken(key.currency0) === getAddress(tokenIn);
            const { amountOut, hookCostPips, tooDear } = await v4.quote(key, zeroForOne, amountIn, from, false, byHand);
            const costPips = tooDear ?? hookCostPips;
            return { ...leg, amountOut, ...(costPips !== undefined ? { costPips } : {}), ...(tooDear !== undefined ? { tooDear: true } : {}) };
          });
        } catch (error) {
          if (isNoAnswer(error)) missed.push(error);
          else if (error instanceof HookCostError) dear.push(error.message);
          else if (byHand && key.hooks !== ZeroAddress) silent.push(leg);
          return undefined;
        }
      };
      const usual = candidateKeys(tokenIn, tokenOut, v4.weth);
      const more = this.marketKeys(chainId, v4, tokenIn, tokenOut, usual).then((keys) => Promise.all(keys.map(quoteOf)));
      return (await Promise.all([Promise.all(usual.map(quoteOf)), more])).flat();
    };
    const all = await Promise.all([v3Quotes(), v4Quotes()]);
    const quotes = all.flat().filter((quote) => quote !== undefined);
    return { quotes: quotes.sort((a, b) => cmp(b.amountOut, a.amountOut)), silent, dear };
  }

  /** The pools of the DEXes on a chain by pair, kept for a few minutes (a new provider: another node, asked anew). */
  private poolMap(chainId: string, provider: Provider): PoolMap {
    const known = this.poolMaps.get(chainId);
    if (known?.provider === provider) return known.map;
    const map = new PoolMap(
      provider,
      (dex) => {
        const { positionManager, quoter } = dexContractsOn(dex, chainId, this.contracts);
        return quoter ? positionManager : '';
      },
      twice,
    );
    this.poolMaps.set(chainId, { provider, map });
    return map;
  }

  /** What a swap costs in the pools of a way that have a hook (the dearest of them); undefined without one. */
  private async hookOf(chainId: string, legs: readonly PoolLeg[]): Promise<HookFee | undefined> {
    const hooked = legs.flatMap((leg) => (leg.v4Key && leg.v4Key.hooks !== ZeroAddress ? [leg.v4Key] : []));
    if (!hooked.length) return undefined;
    const v4 = await this.v4(chainId);
    const fees = await Promise.all(hooked.map(async (key) => v4?.hookFee(key)?.catch(() => undefined)));
    return fees.filter((fee): fee is HookFee => fee !== undefined).sort((a, b) => b.totalPips - a.totalPips)[0];
  }

  /** The market's pools of a token; none of the chain's main tokens (they have thousands). */
  private async marketPoolsOf(chainId: string, token: string): Promise<readonly MarketPool[]> {
    const main = [knownWeth(chainId), ...knownStables(chainId)];
    if (!this.options.marketPools || main.some((known) => known?.toLowerCase() === token.toLowerCase())) return [];
    return this.options.marketPools(chainId, token).catch(() => []);
  }

  /** Keys of the largest Uniswap V4 pools of a pair the market knows, without the `usual` ones. */
  private async marketKeys(chainId: string, v4: UniswapV4, tokenIn: string, tokenOut: string, usual: readonly PoolKey[]): Promise<PoolKey[]> {
    const booked = (token: string) => v4.bookToken(getAddress(token)).toLowerCase();
    const pair = [tokenIn, tokenOut].map((token) => token.toLowerCase()).sort().join();
    const found = (await Promise.all([this.marketPoolsOf(chainId, tokenOut), this.marketPoolsOf(chainId, tokenIn)])).flat();
    const known = new Set(usual.map((key) => poolIdOf(key).toLowerCase()));
    const ids = new Map<string, MarketPool>();
    for (const pool of found) {
      if (pool.address.length !== 66 || pool.liquidityUsd < MIN_MARKET_POOL_USD || known.has(pool.address)) continue;
      if (pool.tokens.map(booked).sort().join() === pair) ids.set(pool.address, pool);
    }
    const keys = await Promise.all(
      [...ids.values()]
        .sort((a, b) => b.liquidityUsd - a.liquidityUsd)
        .slice(0, MAX_MARKET_KEYS)
        .map(async (pool): Promise<PoolKey | undefined> => {
          // (an offer waits for others only so long: what they say later the next one has)
          return v4.poolKey(pool.address).catch(() => Promise.race([this.unlistedKey(chainId, v4, pool), sleep(KEY_WAIT_MS).then(() => undefined)]));
        }),
    );
    return keys.filter((key): key is PoolKey => key !== undefined);
  }

  /**
   * The key of a Uniswap V4 pool its PositionManager does not know (its positions were made by others): one of the usual
   * ones, else what KyberSwap or the log of its creation says (V4Keys). Its hash proves it either way.
   */
  private async unlistedKey(chainId: string, v4: UniswapV4, { address: id, tokens, createdAt }: Pick<MarketPool, 'address' | 'tokens' | 'createdAt'>): Promise<PoolKey | undefined> {
    for (const pair of nativePairs(...tokens, v4.weth)) {
      const guessed = guessV4Key(id, pair);
      if (guessed) return guessed;
    }
    const key = await this.options.v4KeyLookup?.(chainId, id, tokens, createdAt).catch(() => undefined);
    return key && poolIdOf(key).toLowerCase() === id ? key : undefined;
  }

  /** Tokens the largest pools of two tokens trade against, to go through them. */
  private async marketBetween(chainId: string, tokenIn: string, tokenOut: string): Promise<string[]> {
    const lists = await Promise.all([this.marketPoolsOf(chainId, tokenOut), this.marketPoolsOf(chainId, tokenIn)]);
    const counters = lists.flatMap((pools, index) => {
      const own = [tokenOut, tokenIn][index]!.toLowerCase();
      return pools.filter((pool) => pool.liquidityUsd >= MIN_MARKET_POOL_USD).map((pool) => ({ token: pool.tokens.find((token) => token !== own)!, usd: pool.liquidityUsd }));
    });
    return [...new Set(counters.filter(({ token }) => token && token !== ZeroAddress).sort((a, b) => b.usd - a.usd).map(({ token }) => getAddress(token)))];
  }

  // ---------------------------------------------------------------- new position

  /** Address of the pool (with the most liquidity, if the key is not known; V4: its pool id); for its page. */
  async poolAddress(target: PoolTarget): Promise<string> {
    const contracts = dexContractsOn(target.dex, target.chainId, this.contracts);
    if (!contracts.positionManager) throw new TradeError(`${dexInfo(target.dex).name} gibt es für den Bot auf ${chainLabel(target.chainId)} nicht.`);
    if (target.tokens.length !== 2) throw new TradeError('Die Token-Adressen des Pools sind nicht bekannt.');
    return (await this.locate(target, contracts.positionManager)).pool;
  }

  /** Reads the pool of a finder entry and what the wallet holds of its tokens. */
  async poolInfo(target: PoolTarget): Promise<PoolInfo> {
    const engine = this.wallet.requireEngine();
    const { chainId, dex } = target;
    const contracts = dexContractsOn(dex, chainId, this.contracts);
    if (!contracts.positionManager) throw new TradeError(`${dexInfo(dex).name} gibt es für den Bot auf ${chainLabel(chainId)} nicht.`);
    if (target.tokens.length !== 2) throw new TradeError('Die Token-Adressen des Pools sind nicht bekannt.');
    const provider = this.wallet.provider(chainId);
    const found = await this.locate(target, contracts.positionManager);
    if (atScaleEnd(found.sqrtPriceX96)) throw new TradeError(SOLD_OUT);
    const { address0, address1 } = found;
    const [token0, token1] = await Promise.all([this.tokenRef(chainId, address0), this.tokenRef(chainId, address1)]);
    const [raw0, raw1, native, weth, { maxFee }] = await Promise.all([
      this.heldBalance(chainId, token0.address, engine.address),
      this.heldBalance(chainId, token1.address, engine.address),
      provider.getBalance(engine.address),
      this.wrappedGas(chainId),
      this.wallet.fees(provider),
    ]);
    const ethFor = weth?.address === token0.address ? 0 : weth?.address === token1.address ? 1 : undefined;
    const reserve = (GAS.mint + GAS.stake + GAS.swap + 3n * GAS.approve) * maxFee * 2n;
    const ethAvailable = ethFor !== undefined && native > reserve ? native - reserve : 0n;
    const adapter = isV3Style(dex) ? dexAdapter(dex) : undefined;
    // PancakeSwap: the "gauge" is the chain's MasterChef while the pool's farm pays CAKE (not on a test chain's own
    // contracts, which have no MasterChef)
    const gauge = adapter?.masterChef
      ? contracts.masterChef
        ? await adapter
            .gaugeOf(found.pool, provider)
            .then((chef) => (chef !== ZeroAddress && getAddress(chef) === getAddress(contracts.masterChef!) ? chef : ZeroAddress))
            .catch(() => ZeroAddress)
        : ZeroAddress
      : adapter?.gauges
        ? await adapter.gaugeOf(found.pool, provider).catch(() => ZeroAddress)
        : dex === 'fables'
          ? // Fables: shares are staked in the pool's hook, once votes made the market's gauge earn
            await this.fablesLedger(chainId)
              .earning(found.pool)
              .then((earning) => (earning ? found.v4Key!.hooks : ZeroAddress))
              .catch(() => ZeroAddress)
          : ZeroAddress;
    const { farm, feesToVoters } = farmingDex(dex)
      ? await this.farmOf(chainId, dex, found.pool)
      : dexInfo(dex).walletRewards
        ? // Nest: pools with NEST emissions give all swap fees to the voters (community fee 100 %)
          { farm: undefined, feesToVoters: await poolFeesToVoters(found.pool, provider).catch(() => undefined) }
        : { farm: undefined, feesToVoters: undefined };
    const sqrtPriceX96 = found.sqrtPriceX96;
    const sqrtP = sqrtPriceX96ToNumber(sqrtPriceX96);
    const [[usd0, usd1], elsewhere] = await Promise.all([
      this.poolPrices(chainId, dex, found, token0.address, token1.address),
      this.pricesElsewhere(chainId, found.pool, token0.address, token1.address),
    ]);
    return {
      chainId,
      dex,
      pool: found.pool,
      key: found.key,
      v4Key: found.v4Key,
      tickSpacing: found.tickSpacing,
      fee: found.fee,
      ...(found.hook ? { hook: found.hook } : {}),
      token0,
      token1,
      balance0: raw0 + (ethFor === 0 ? ethAvailable : 0n),
      balance1: raw1 + (ethFor === 1 ? ethAvailable : 0n),
      ethFor,
      ethAvailable,
      price: sqrtP * sqrtP * 10 ** (token0.decimals - token1.decimals),
      tick: found.tick,
      sqrtPriceX96,
      gauge: gauge === ZeroAddress ? undefined : gauge,
      farm,
      feesToVoters,
      usd0,
      usd1,
      elsewhere,
    };
  }

  /**
   * The pool a source named (found like for "Im Bot anlegen") with its price, tick spacing and the liquidity at the
   * price, for the finder's APR by range. Reads nothing of the wallet. `doubted`: also what the others say of its price.
   */
  async poolDepth(target: PoolTarget, doubted = false): Promise<PoolDepth> {
    const { chainId, dex } = target;
    const contracts = dexContractsOn(dex, chainId, this.contracts);
    if (!contracts.positionManager) throw new TradeError(`${dexInfo(dex).name} gibt es für den Bot auf ${chainLabel(chainId)} nicht.`);
    if (target.tokens.length !== 2) throw new TradeError('Die Token-Adressen des Pools sind nicht bekannt.');
    const found = await this.locate(target, contracts.positionManager);
    const liquidity = isV3Style(dex)
      ? dexAdapter(dex).pool(found.pool, this.wallet.provider(chainId)).liquidity()
      : this.needV4(chainId).then((v4) => {
          return v4.stateView.getLiquidity(found.pool) as Promise<bigint>;
        });
    // what the pool holds now (Uniswap V4 keeps the tokens of all its pools in one place: DexScreener tells there, below)
    const holds = (token: string) =>
      isV3Style(dex) ? (new Contract(token, ERC20_ABI, this.wallet.provider(chainId)).balanceOf(found.pool) as Promise<bigint>).catch(() => undefined) : undefined;
    // what the positions get of the swap fee differs from pool to pool; in Uniswap V4 the fee of the key is all theirs
    // (Uniswap's own comes on top of it)
    const algebra = dex === 'quickswap-v3' || dex === 'camelot-v3';
    const readShare = algebra ? algebraFeeShare : dex === 'ramses-v3' ? ramsesFeeShare : dex !== 'uniswap-v4' && FEE_TIER_DEXES.has(dex) ? slotFeeShare : undefined;
    const feeShare = readShare
      ? this.wallet.provider(chainId).call({ to: found.pool, data: algebra ? GLOBAL_STATE_CALL : SLOT0_CALL }).then(readShare).catch(() => undefined)
      : dex === 'uniswap-v4'
        ? 1
        : undefined;
    const [active, token0, token1, held0, held1, lpFeeShare, [growth]] = await Promise.all([
      liquidity,
      this.tokenRef(chainId, found.address0),
      this.tokenRef(chainId, found.address1),
      holds(found.address0),
      holds(found.address1),
      feeShare,
      dex === 'fables' ? [] : this.books.growth(chainId, this.wallet.provider(chainId), [{ address: found.pool, style: bookStyle(dex), stateView: contracts.stateView, tickSpacing: found.tickSpacing }]),
    ]);
    const [[usd0, usd1], elsewhere, beside] = await Promise.all([
      this.poolPrices(chainId, dex, found, token0.address, token1.address),
      doubted ? this.pricesElsewhere(chainId, found.pool, token0.address, token1.address) : undefined,
      // DexScreener goes on naming what lay in a Uniswap V4 pool everybody left (31.12.2026: 2.1 million $ in USDC/QUADRA
      // on Base, whose hook lends its money only while somebody trades): with nothing at the price, its ticks tell
      dex === 'uniswap-v4' && active === 0n && contracts.stateView
        ? v4Held(contracts.stateView, this.wallet.provider(chainId), found.pool, found.tickSpacing, { beside: BESIDE_WORDS }).catch(() => undefined)
        : undefined,
    ]);
    const [in0, in1] = beside ? [beside.held0, beside.held1].map((amount) => BigInt(Math.round(amount))) : [held0, held1];
    return {
      tick: found.tick,
      sqrtPriceX96: found.sqrtPriceX96,
      tickSpacing: found.tickSpacing,
      liquidity: active,
      decimals0: token0.decimals,
      decimals1: token1.decimals,
      ...(usd0 !== undefined ? { usd0 } : {}),
      ...(usd1 !== undefined ? { usd1 } : {}),
      ...(elsewhere ? { elsewhere: [elsewhere.usd0, elsewhere.usd1] } : {}),
      ...(in0 !== undefined && in1 !== undefined ? { held0: in0, held1: in1 } : {}),
      address: found.pool,
      fee: found.fee,
      ...(found.hook ? { hook: found.hook } : {}),
      ...(lpFeeShare !== undefined ? { lpFeeShare } : {}),
      ...(growth ? { growth } : {}),
    };
  }

  /**
   * Algebra farming: the active farm of a pool (none if it cannot be read: the position can enter later from its
   * card) and whether the pool gives all swap fees to the voters.
   */
  private async farmOf(chainId: string, dex: DexId, pool: string): Promise<Pick<PoolInfo, 'farm' | 'feesToVoters'>> {
    const provider = this.wallet.provider(chainId);
    const contracts = dexContractsOn(dex, chainId, this.contracts);
    let entry = this.farmings.get(`${dex}:${chainId}`);
    if (!entry || entry.provider !== provider) {
      const farming = AlgebraFarming.connect(contracts.positionManager, provider, {
        reward: contracts.rewardToken,
        bonus: contracts.bonusRewardToken,
      });
      entry = { provider, farming };
      this.farmings.set(`${dex}:${chainId}`, entry);
      farming.catch(() => this.farmings.delete(`${dex}:${chainId}`));
    }
    const [farm, toVoters] = await Promise.all([
      entry.farming.then((farming) => farming && farming.activeFarm(pool).then((found) => found && { farming, found })).catch(() => undefined),
      poolFeesToVoters(pool, provider).catch(() => undefined),
    ]);
    return {
      farm: farm?.found && {
        center: farm.farming.center,
        key: farm.found.key,
        minimalPositionWidth: farm.found.minimalPositionWidth,
        reward: dexInfo(dex).farming ?? 'Rewards',
      },
      feesToVoters: toVoters,
    };
  }

  /**
   * The V3-style pool: the one a source named (checked against the DEX's factory), else the pair's pool of the
   * given fee tier or tick spacing, else the pair's pool with the most liquidity.
   */
  private async locateV3(target: PoolTarget, positionManager: string): Promise<LocatedPool> {
    const { chainId, dex } = target;
    const provider = this.wallet.provider(chainId);
    const adapter = dexAdapter(dex);
    const factory = new Contract(await factoryOf(adapter, positionManager, provider), adapter.factoryAbi, provider);
    let found: { pool: string; key?: number } | undefined;
    if (target.address) {
      found = { pool: getAddress(target.address) };
    } else {
      const wanted = adapter.onePoolPerPair ? 0 : adapter.feePools ? (target.feePool ? FEE_POOL_KEY : 0) : keyedByTickSpacing(dex) ? target.tickSpacing : target.fee;
      const keys = wanted !== undefined ? [wanted] : await adapter.keys(factory);
      // without a known key: the pool of the pair with the most liquidity
      const pools = await Promise.all(
        keys.map(async (key) => {
          const pool = await adapter.poolOf(factory, target.tokens[0], target.tokens[1], key);
          if (pool === ZeroAddress) return undefined;
          const liquidity = await adapter.pool(pool, provider).liquidity();
          return { pool, key, liquidity };
        }),
      );
      let best: { pool: string; key: number; liquidity: bigint } | undefined;
      for (const pool of pools) if (pool && (!best || pool.liquidity > best.liquidity)) best = pool;
      if (!best) throw new TradeError('Den Pool gibt es auf der Chain nicht (mehr).');
      found = best;
    }
    const poolContract = adapter.pool(found.pool, provider);
    let read: [{ sqrtPriceX96: bigint; tick: bigint }, bigint, bigint, string, string];
    try {
      read = (await Promise.all([
        poolContract.slot0(),
        poolContract.fee(),
        poolContract.tickSpacing(),
        poolContract.token0(),
        poolContract.token1(),
      ])) as typeof read;
    } catch (error) {
      // (a node that is silent says nothing about the pool)
      if (target.address && !isNoAnswer(error)) throw new TradeError(`Unter ${found.pool} antwortet kein Pool von ${dexInfo(dex).name}.`);
      throw error;
    }
    const [slot0, fee, spacing, address0, address1] = read;
    let key = found.key;
    if (key === undefined) {
      // a pool a source named: the DEX's factory must name it for its tokens and key, and it must hold the pair
      key = adapter.onePoolPerPair ? 0 : adapter.feePools ? await adapter.poolKey(found.pool, provider) : keyedByTickSpacing(dex) ? Number(spacing) : Number(fee);
      const listed = key < 0 ? ZeroAddress : await adapter.poolOf(factory, address0, address1, key);
      if (listed === ZeroAddress || getAddress(listed) !== found.pool) {
        throw new TradeError(`Der Pool ${found.pool} gehört nicht zu ${dexInfo(dex).name} auf ${chainLabel(chainId)}.`);
      }
      const weth = knownWeth(chainId)?.toLowerCase();
      const norm = (token: string) => (/^0x0{40}$|^0xe{40}$/i.test(token) && weth ? weth : token.toLowerCase());
      const wanted = new Set(target.tokens.map(norm));
      if (!wanted.has(norm(address0)) || !wanted.has(norm(address1))) throw new TradeError('Der Pool hat andere Token als in der Liste angegeben.');
    }
    return {
      pool: found.pool,
      key,
      tickSpacing: Number(spacing),
      fee: Number(fee),
      sqrtPriceX96: slot0.sqrtPriceX96 as bigint,
      tick: Number(slot0.tick),
      address0,
      address1,
    };
  }

  /**
   * The Uniswap V4 pool of the pair without hook (the bot manages no pool with hook): the known key, else the fee
   * tier of the finder or the usual ones, the one with the most liquidity. Its native coin counts as WETH.
   */
  private locate(target: PoolTarget, positionManager: string): Promise<LocatedPool> {
    if (target.dex === 'fables') return this.locateFables(target);
    return target.dex === 'uniswap-v4' ? this.locateV4(target) : this.locateV3(target, positionManager);
  }

  /** Fables' ledger of the chain (kept per provider). */
  private fablesLedger(chainId: string): FablesLedger {
    const provider = this.wallet.provider(chainId);
    let entry = this.fablesLedgers.get(chainId);
    if (!entry || entry.provider !== provider) {
      entry = { provider, ledger: new FablesLedger(provider) };
      this.fablesLedgers.set(chainId, entry);
    }
    return entry.ledger;
  }

  /**
   * A Fables pool of the pair from Fables' registry (the one named, else the one with the most liquidity). In a pool
   * with native ETH the wallet's WETH stands for it (unwrapped for the deposit, see mintFables).
   */
  private async locateFables(target: PoolTarget): Promise<LocatedPool> {
    const v4 = await this.needV4(target.chainId);
    const ledger = this.fablesLedger(target.chainId);
    const wanted = target.v4Key ? poolIdOf(target.v4Key) : target.address?.toLowerCase();
    const listed = (await ledger.poolsFor(target.tokens[0]!, target.tokens[1]!, v4.weth)).filter((pool) => !wanted || pool.poolId === wanted);
    const pools = await Promise.all(
      listed.map(async ({ key, poolId }) => {
        const [slot0, liquidity] = await Promise.all([v4.slot0(poolId), v4.stateView.getLiquidity(poolId) as Promise<bigint>]);
        return slot0.sqrtPriceX96 === 0n ? undefined : { key, poolId, liquidity, slot0 };
      }),
    );
    let found: NonNullable<(typeof pools)[number]> | undefined;
    for (const pool of pools) if (pool && (!found || pool.liquidity > found.liquidity)) found = pool;
    if (!found) throw new TradeError('Diesen Pool gibt es bei Fables nicht (oder er ist nicht mehr aktiv).');
    const { key, poolId, slot0 } = found;
    v4.rememberKey(key);
    return {
      pool: poolId,
      key: key.fee,
      v4Key: key,
      tickSpacing: key.tickSpacing,
      // the dynamic fee now (with Uniswap's protocol fee), not the marker of the key
      fee: slot0.fee,
      sqrtPriceX96: slot0.sqrtPriceX96,
      tick: slot0.tick,
      // native ETH as WETH, as the wallet holds it
      address0: v4.bookToken(key.currency0),
      address1: v4.bookToken(key.currency1),
    };
  }

  private async locateV4(target: PoolTarget): Promise<LocatedPool> {
    const v4 = await this.needV4(target.chainId);
    const keys = target.v4Key
      ? [target.v4Key]
      : target.address
        ? [await this.v4KeyOf(target, v4)]
        : keysForPair(target.tokens[0]!, target.tokens[1]!, v4.weth, target.fee);
    const pools = await Promise.all(
      keys.map(async (key) => {
        const poolId = poolIdOf(key);
        const [slot0, liquidity] = await Promise.all([v4.slot0(poolId), v4.stateView.getLiquidity(poolId) as Promise<bigint>]);
        return slot0.sqrtPriceX96 === 0n ? undefined : { key, liquidity, sqrtPriceX96: slot0.sqrtPriceX96, tick: slot0.tick };
      }),
    );
    let found: { key: PoolKey; liquidity: bigint; sqrtPriceX96: bigint; tick: number } | undefined;
    for (const pool of pools) if (pool && (!found || pool.liquidity > found.liquidity)) found = pool;
    if (!found) {
      throw new HookedPoolError(
        'Diesen Uniswap-V4-Pool gibt es nur mit einem Hook, und die Quelle nennt nicht, welcher es ist. Dort legt die App keine Position an.',
      );
    }
    const { key } = found;
    const hook = await this.hookFeeOf(v4, key);
    return {
      pool: poolIdOf(key),
      key: key.fee,
      v4Key: key,
      tickSpacing: key.tickSpacing,
      // what the positions get of a swap (a hook may set it anew for every one)
      fee: hook?.lpPips ?? key.fee,
      ...(hook ? { hook } : {}),
      sqrtPriceX96: found.sqrtPriceX96,
      tick: found.tick,
      address0: v4.bookToken(key.currency0),
      address1: getAddress(key.currency1),
    };
  }

  /** What a swap costs in a pool with a hook: no position without knowing it, and none where it is too much. */
  private async hookFeeOf(v4: UniswapV4, key: PoolKey): Promise<HookFee | undefined> {
    let fee: HookFee | undefined;
    try {
      fee = await v4.hookFee(key);
    } catch (error) {
      if (isNoAnswer(error)) throw error;
      throw new HookedPoolError(`Was der Hook dieses Pools bei einem Tausch nimmt, lässt sich nicht messen (${shortError(error)}). Dort legt die App keine Position an.`, silence(error));
    }
    if (fee && fee.totalPips > MAX_HOOK_SWAP_COST_PIPS) {
      throw new HookedPoolError(
        `Ein Tausch in diesem Pool kostet gerade ${pipsText(fee.totalPips)}, davon behält der Hook ${pipsText(fee.hookPips)}. Über ${pipsText(MAX_HOOK_SWAP_COST_PIPS)} legt die App dort keine Position an.`,
      );
    }
    return fee;
  }

  /**
   * Key of the Uniswap V4 pool a source named by its id: stored in the PositionManager for pools with positions,
   * else unlistedKey; checked against the id, and only without a hook or with one that has no say in deposits and
   * withdrawals (hookLeavesLiquidityAlone).
   */
  private async v4KeyOf(target: PoolTarget, v4: UniswapV4): Promise<PoolKey> {
    const id = target.address!.toLowerCase();
    const key = await v4.poolKey(id).catch(() => this.unlistedKey(target.chainId, v4, { address: id, tokens: target.tokens as [string, string] }));
    if (!key || poolIdOf(key) !== id) throw new TradeError('Diesen Uniswap-V4-Pool findet die App nicht (sein Schlüssel ist unbekannt).');
    if (!hookLeavesLiquidityAlone(key.hooks)) {
      throw new HookedPoolError(
        'Dieser Uniswap-V4-Pool hat einen Hook, der bei Ein- oder Auszahlungen mitredet: Er könnte eine Auszahlung sperren. Dort legt die App keine Position an.',
      );
    }
    return key;
  }

  /** Works out range, swap and mint for a new position: nothing is sent. */
  async planCreate(request: CreateRequest): Promise<CreatePlan> {
    const engine = this.wallet.requireEngine();
    const { info } = request;
    const chainId = info.chainId;
    const provider = this.wallet.provider(chainId);
    const gasSymbol = chainInfo(chainId)?.gasSymbol ?? 'ETH';
    if (!(request.rangePercent > 0 && request.rangePercent < 100)) throw new TradeError('Die Range muss zwischen 0 und 100 % liegen.');
    const budget0 = request.amount0.trim() ? parseAmount(request.amount0, info.token0.decimals) : 0n;
    const budget1 = request.amount1.trim() ? parseAmount(request.amount1, info.token1.decimals) : 0n;
    if (budget0 === 0n && budget1 === 0n) throw new TradeError('Gib einen Betrag für mindestens einen der beiden Token ein.');
    // fresh balances and price (the dialog may have been open a while)
    const fresh = await this.poolInfo({
      chainId,
      dex: info.dex,
      tokens: [info.token0.address, info.token1.address],
      fee: info.key,
      tickSpacing: info.key,
      v4Key: info.v4Key,
      address: info.v4Key ? undefined : info.pool,
    });
    if (budget0 > fresh.balance0) throw new TradeError(`So viel ${info.token0.symbol} hat die Wallet nicht (${formatAmount(fresh.balance0, info.token0.decimals)}).`);
    if (budget1 > fresh.balance1) throw new TradeError(`So viel ${info.token1.symbol} hat die Wallet nicht (${formatAmount(fresh.balance1, info.token1.decimals)}).`);
    const raw = [
      await this.heldBalance(chainId, info.token0.address, engine.address),
      await this.heldBalance(chainId, info.token1.address, engine.address),
    ];
    const wrap = fresh.ethFor === undefined ? 0n : max0((fresh.ethFor === 0 ? budget0 : budget1) - raw[fresh.ethFor]!);

    const range = rangeFromPercent(fresh.tick, fresh.tickSpacing, request.rangePercent, request.rangePercent);
    const gridNote = gridRangeNote(request.rangePercent, request.rangePercent, range.tickLower, range.tickUpper, fresh.tickSpacing);
    const sqrtP = sqrtPriceX96ToNumber(fresh.sqrtPriceX96);
    const sqrtA = sqrtPriceAtTick(range.tickLower);
    const sqrtB = sqrtPriceAtTick(range.tickUpper);
    const slippage = request.slippagePercent ?? DEFAULT_SLIPPAGE;
    const ratio = await this.planRatio(fresh, budget0, budget1, sqrtP, sqrtA, sqrtB);
    // the swap runs in this pool: in a thin pool it moves the price, past the range the position would take only
    // one token and the other would stay in the wallet
    const impact = ratio ? Math.abs((ratio.sqrtPriceAfter / sqrtP) ** 2 - 1) * 100 : 0;
    const advice = 'Weniger einsetzen, eine breitere Range wählen, beide Token mitbringen oder einen größeren Pool nehmen.';
    if (ratio && !(ratio.sqrtPriceAfter > sqrtA && ratio.sqrtPriceAfter < sqrtB)) {
      throw new TradeError(`Der Pool hat zu wenig Liquidität für diesen Betrag: Der Tausch ins Verhältnis schöbe den Preis ${impactText(impact)} aus der Range. ${advice}`);
    }
    // what the position takes at the price after the swap (the rest stays in the wallet): where even a small swap
    // moves the price a lot, the swap that keeps the price in the range is too small to bring the ratio
    const share = ratio
      ? rangeShare(
          Number(ratio.zeroForOne ? budget0 - ratio.amountIn : budget0 + ratio.quoteOut),
          Number(ratio.zeroForOne ? budget1 + ratio.quoteOut : budget1 - ratio.amountIn),
          ratio.sqrtPriceAfter,
          sqrtA,
          sqrtB,
        )
      : rangeShare(Number(budget0), Number(budget1), sqrtP, sqrtA, sqrtB);
    if (share < 0.9) {
      throw new TradeError(
        `Der Pool hat zu wenig Liquidität für diesen Betrag: In die Position käme nur etwa ${formatPercent(share * 100)} davon${impact >= 1 ? ` (der Tausch ins Verhältnis bewegt den Preis ${impactText(impact)})` : ''}. ${advice}`,
      );
    }
    const swap = ratio
      ? { zeroForOne: ratio.zeroForOne, amountIn: ratio.amountIn, quoteOut: ratio.quoteOut, minOut: applySlippage(ratio.quoteOut, slippage) }
      : undefined;
    const warnings: string[] = [];
    // a farm takes only positions of a minimal width (in ticks)
    const narrow = fresh.farm !== undefined && range.tickUpper - range.tickLower < fresh.farm.minimalPositionWidth;
    if (request.stake && narrow) {
      warnings.push(`Die Farm nimmt nur Positionen ab ${fresh.farm!.minimalPositionWidth} Ticks Breite: diese Range ist zu eng, die Position bliebe ungestakt.`);
    }
    const stake = request.stake && (fresh.gauge !== undefined || (fresh.farm !== undefined && !narrow));
    const { maxFee } = await this.wallet.fees(provider);
    // Uniswap V4 takes tokens through Permit2: two approvals per token
    const approve = fresh.v4Key ? 2n * GAS.approve : GAS.approve;
    // Fables with native ETH: WETH is unwrapped for the deposit and the hook's refund wrapped back
    const nativeFables = fresh.dex === 'fables' && !!fresh.v4Key && isNativeCurrency(fresh.v4Key.currency0);
    const gas =
      (wrap > 0n ? GAS.wrap : 0n) +
      (swap ? approve + GAS.swap : 0n) +
      2n * approve +
      GAS.mint +
      (stake ? GAS.stake : 0n) +
      (nativeFables ? GAS.unwrap + GAS.wrap : 0n);
    const native = await provider.getBalance(engine.address);
    if (wrap + gas * maxFee > native) throw new TradeError(`Zu wenig ${gasSymbol} für das Gas auf ${chainLabel(chainId)}.`);
    const decimalsShift = 10 ** (fresh.token0.decimals - fresh.token1.decimals);
    const priceLower = Math.pow(1.0001, range.tickLower) * decimalsShift;
    const priceUpper = Math.pow(1.0001, range.tickUpper) * decimalsShift;
    const t0 = fresh.token0;
    const t1 = fresh.token1;
    const valueUsd =
      fresh.usd0 !== undefined && fresh.usd1 !== undefined
        ? Number(formatUnits(budget0, t0.decimals)) * fresh.usd0 + Number(formatUnits(budget1, t1.decimals)) * fresh.usd1
        : undefined;
    const lines = [
      `${dexInfo(fresh.dex).name} ${t0.symbol}/${t1.symbol} ${keyLabel(fresh.dex, fresh.key)} auf ${chainLabel(chainId)}`,
      depositLine([budget0, budget1], [t0, t1], valueUsd),
      `Range ±${request.rangePercent.toLocaleString('de-DE')} %: ${formatPrice(priceLower)} – ${formatPrice(priceUpper)} ${t1.symbol} je ${t0.symbol} (jetzt ${formatPrice(fresh.price)})`,
      ...(gridNote ? [gridNote] : []),
    ];
    if (wrap > 0n) lines.push(`Erst ${formatAmount(wrap, 18)} ${gasSymbol} in W${gasSymbol} umwandeln`);
    if (swap) {
      const [tin, tout] = swap.zeroForOne ? [t0, t1] : [t1, t0];
      lines.push(
        `Ins Verhältnis tauschen: ${formatAmount(swap.amountIn, tin.decimals)} ${tin.symbol} gegen mindestens ${formatAmount(swap.minOut, tout.decimals)} ${tout.symbol}`,
      );
    }
    // Pharaoh and Ramses (where its gauges pay): rewards to the position itself, no staking
    const positionReward = dexContractsOn(fresh.dex, chainId, this.contracts).rewardToken ? dexInfo(fresh.dex).positionRewards : undefined;
    lines.push(stakeLine(fresh, stake, positionReward));
    lines.push(`Gas: ${mostText(gas * maxFee, gasSymbol, true)}`);
    const doubt = poolDoubt(fresh);
    if (doubt?.alone) lines.push(`${doubt.text}.`);
    else if (doubt) warnings.push(doubt.warning);
    if (request.rangePercent < 1) warnings.push('Sehr enge Range: der Preis verlässt sie oft, jeder Rebalance kostet Gas und Tauschgebühren.');
    if (impact >= 1) {
      warnings.push(`Wenig Liquidität: Der Tausch ins Verhältnis bewegt den Preis im Pool ${impactText(impact)}; das kostet entsprechend.`);
    }
    return {
      info: fresh,
      tickLower: range.tickLower,
      tickUpper: range.tickUpper,
      priceLower,
      priceUpper,
      budget0,
      budget1,
      wrap,
      swap,
      stake,
      slippagePercent: slippage,
      rangePercent: request.rangePercent,
      lines,
      warnings,
      ...(doubt ? { priceDoubt: doubt.text } : {}),
    };
  }

  /** The swap that brings the budget to the ratio of the range (as the bot plans it at a rebalance). */
  private async planRatio(
    info: PoolInfo,
    budget0: bigint,
    budget1: bigint,
    sqrtP: number,
    sqrtA: number,
    sqrtB: number,
  ): Promise<{ zeroForOne: boolean; amountIn: bigint; quoteOut: bigint; sqrtPriceAfter: number } | undefined> {
    const x0 = Number(budget0);
    const x1 = Number(budget1);
    const total = valueInToken1(x0, x1, sqrtP);
    const plan = estimateSwap(x0, x1, sqrtP, sqrtA, sqrtB, (info.hook?.totalPips ?? info.fee) / 1_000_000);
    const available = plan.zeroForOne ? budget0 : budget1;
    const isDust = (amount: bigint) =>
      amount === 0n || (plan.zeroForOne ? Number(amount) * sqrtP * sqrtP : Number(amount)) < total * DUST_FRACTION;
    let amountIn = toBigIntFloor(plan.amountIn, available);
    let quoted: { amountOut: bigint; sqrtPriceX96After: bigint } | undefined;
    for (let round = 0; round < 6; round++) {
      if (isDust(amountIn)) return undefined;
      const quote = await this.quotePool(info, plan.zeroForOne, amountIn);
      quoted = quote;
      const next = refineSwap(
        x0,
        x1,
        { zeroForOne: plan.zeroForOne, amountIn: Number(amountIn) },
        Number(quote.amountOut),
        sqrtPriceX96ToNumber(quote.sqrtPriceX96After),
        sqrtA,
        sqrtB,
      );
      const nextAmount = toBigIntFloor(next.amountIn, available);
      const diff = nextAmount > amountIn ? nextAmount - amountIn : amountIn - nextAmount;
      if (diff * 2000n <= amountIn) break;
      amountIn = nextAmount;
      quoted = undefined;
    }
    if (isDust(amountIn)) return undefined;
    quoted ??= await this.quotePool(info, plan.zeroForOne, amountIn);
    return {
      zeroForOne: plan.zeroForOne,
      amountIn,
      quoteOut: quoted.amountOut,
      sqrtPriceAfter: sqrtPriceX96ToNumber(quoted.sqrtPriceX96After),
    };
  }

  private async quotePool(info: PoolInfo, zeroForOne: boolean, amountIn: bigint) {
    const contracts = dexContractsOn(info.dex, info.chainId, this.contracts);
    const [tokenIn, tokenOut] = zeroForOne ? [info.token0, info.token1] : [info.token1, info.token0];
    try {
      if (info.v4Key) {
        const v4 = await this.v4(info.chainId);
        if (!v4) throw new Error('keine Antwort');
        return await v4.quote(info.v4Key, zeroForOne, amountIn, this.wallet.requireEngine().address);
      }
      const adapter = dexAdapter(info.dex);
      const quoter = new Contract(contracts.quoter, adapter.quoterAbi, this.wallet.provider(info.chainId));
      return await adapter.quote(
        quoter,
        { pool: info.pool, tokenIn: tokenIn.address, tokenOut: tokenOut.address, key: info.key, amountIn },
        this.wallet.requireEngine().address,
      );
    } catch (error) {
      // an empty pool (no liquidity at the price): no swap goes through, the quoter only says "Unexpected error"
      if (!isNoAnswer(error) && (await this.activeLiquidity(info).catch(() => undefined)) === 0n) {
        throw new TradeError(
          `Im Pool ${info.token0.symbol}/${info.token1.symbol} (${keyLabel(info.dex, info.key)}) von ${dexInfo(info.dex).name} liegt am aktuellen Kurs keine Liquidität: Ein Tausch dort geht nicht. Nimm eine andere Gebührenstufe oder einen anderen DEX mit Liquidität.`,
        );
      }
      throw new TradeError(`Der Quoter von ${dexInfo(info.dex).name} antwortet nicht: ${shortError(error)}`, silence(error));
    }
  }

  /** The pool's liquidity in range at the current price (Uniswap V4: of the pool id). */
  private async activeLiquidity(info: PoolInfo): Promise<bigint> {
    if (info.v4Key) {
      const v4 = await this.v4(info.chainId);
      if (!v4) throw new Error('keine Antwort');
      return (await v4.stateView.getLiquidity(info.pool)) as bigint;
    }
    return (await dexAdapter(info.dex).pool(info.pool, this.wallet.provider(info.chainId)).liquidity()) as bigint;
  }

  /**
   * Opens the position (after the user confirmed it): wrap, swap to the ratio, mint, stake. Stops at the first
   * step that fails: what was done stays done (tokens in the wallet, never lost). `watch` hears of the transaction that
   * opens it: an app that ends then finds the position in its receipt (`openedIn`).
   */
  async create(plan: CreatePlan, progress: Progress, watch?: TxWatch): Promise<CreateResult> {
    const engine = this.wallet.requireEngine();
    const { info } = plan;
    const chainId = info.chainId;
    const contracts = dexContractsOn(info.dex, chainId, this.contracts);
    const adapter = info.v4Key ? undefined : dexAdapter(info.dex);
    const me = engine.address;
    return engine.sendLock(chainId).run(async () => {
      let budget0 = plan.budget0;
      let budget1 = plan.budget1;
      if (plan.wrap > 0n) {
        const weth = info.ethFor === 0 ? info.token0 : info.token1;
        progress(wrapText(chainId, plan.wrap, weth.symbol));
        await this.send(chainId, weth.address, weth9.encodeFunctionData('deposit'), plan.wrap);
      }
      if (plan.swap) {
        const { zeroForOne, amountIn, minOut } = plan.swap;
        const [tokenIn, tokenOut] = zeroForOne ? [info.token0, info.token1] : [info.token1, info.token0];
        const permit = info.v4Key ? (await this.approveV4(chainId, tokenIn, contracts.swapRouter, amountIn, progress)).permit : undefined;
        if (!info.v4Key) await this.approve(chainId, tokenIn, contracts.swapRouter, amountIn, progress);
        const before = await this.heldBalance(chainId, tokenOut.address, me);
        progress(`Ins Verhältnis tauschen: ${formatAmount(amountIn, tokenIn.decimals)} ${tokenIn.symbol} …`);
        const deadline = await this.deadline(chainId);
        const swapped = await this.sendForReceipt(
          chainId,
          contracts.swapRouter,
          info.v4Key
            ? await this.v4SwapCall(chainId, info.v4Key, tokenIn.address, amountIn, minOut, deadline, permit)
            : adapter!.swapData({
                tokenIn: tokenIn.address,
                tokenOut: tokenOut.address,
                key: info.key,
                recipient: me,
                deadline,
                amountIn,
                amountOutMinimum: minOut,
              }),
        );
        const got = await this.brought(async () => (await this.balanceOf(chainId, tokenOut.address, me)) - before, swapped, tokenOut.address, minOut);
        if (zeroForOne) {
          budget0 -= amountIn;
          budget1 += got;
        } else {
          budget1 -= amountIn;
          budget0 += got;
        }
      }
      const [balance0, balance1] = await Promise.all([
        this.balanceOf(chainId, info.token0.address, me),
        this.balanceOf(chainId, info.token1.address, me),
      ]);
      const amount0 = budget0 < balance0 ? budget0 : balance0;
      const amount1 = budget1 < balance1 ? budget1 : balance1;
      const receipt =
        info.dex === 'fables'
          ? await this.mintFables(plan, amount0, amount1, progress, watch)
          : info.v4Key
            ? await this.mintV4(plan, amount0, amount1, progress, watch)
            : await this.mintV3(plan, amount0, amount1, progress, watch);
      // Fables: no NFT, the position is the wallet's shares of the range
      const ids = info.dex === 'fables' ? fablesDeposited(receipt.logs, info, plan, me) : mintedPositions(receipt.logs, contracts.positionManager, me);
      if (!ids.length) throw new TradeError('Die neue Position ist in der Transaktion nicht zu finden. „Anlegen“ → „In der Wallet suchen“ im Reiter Positionen findet sie.');
      const tokenId = ids[0]!;
      // Nest's server counts the NEST from the reports of its app; Alandale's counts the positions itself
      if (rewardServer(info.dex)?.notices && this.options.apiGet) void notifyNest(this.options.apiGet, 'add', receipt.hash, chainId);
      let staked = false;
      if (plan.stake && info.farm) {
        try {
          progress('In die Farm bringen …');
          await this.send(chainId, contracts.positionManager, approveForFarmingData(BigInt(tokenId), info.farm.center));
          await this.send(chainId, info.farm.center, enterFarmingData(info.farm.key, BigInt(tokenId)));
          staked = true;
        } catch (error) {
          // the position exists: the bot can farm it later (switch in the position card)
          progress(`Farmen hat nicht geklappt (${error instanceof Error ? error.message : String(error)}). Die Position ist angelegt, in die Farm geht sie später über die Positionskarte.`);
        }
      } else if (plan.stake && info.gauge && info.dex === 'fables') {
        try {
          // the shares stay in the wallet, staked in the hook (it pays FABLES instead of the fees)
          progress('Staken …');
          const ledger = this.fablesLedger(chainId);
          const range = { key: info.v4Key!, hook: info.gauge, tickLower: plan.tickLower, tickUpper: plan.tickUpper };
          const holding = await ledger.holding({ ...range, id: BigInt(tokenId), hook: info.gauge, poolId: info.pool }, me);
          await this.send(chainId, info.gauge, fablesStakeCall(range, holding.shares - holding.staked, await ledger.legacy(info.gauge)));
          staked = true;
        } catch (error) {
          progress(`Staken hat nicht geklappt (${error instanceof Error ? error.message : String(error)}). Die Position ist angelegt, staken geht später in der Positionskarte.`);
        }
      } else if (plan.stake && info.gauge && masterChefDex(info.dex)) {
        try {
          // the NFT goes to the MasterChef, which farms it for this wallet (no approval needed)
          progress('In die Farm bringen …');
          await this.send(chainId, contracts.positionManager, chefStakeData(me, info.gauge, BigInt(tokenId)));
          staked = true;
        } catch (error) {
          progress(`Farmen hat nicht geklappt (${error instanceof Error ? error.message : String(error)}). Die Position ist angelegt, in die Farm geht sie später über die Positionskarte.`);
        }
      } else if (plan.stake && info.gauge) {
        try {
          progress('Im Gauge staken …');
          await this.send(chainId, contracts.positionManager, nft.encodeFunctionData('approve', [info.gauge, BigInt(tokenId)]));
          await this.send(chainId, info.gauge, gaugeIface.encodeFunctionData('deposit', [BigInt(tokenId)]));
          staked = true;
        } catch (error) {
          // the position exists: the bot can stake it later (switch in the position card)
          progress(`Staken hat nicht geklappt (${error instanceof Error ? error.message : String(error)}). Die Position ist angelegt, staken geht später in der Positionskarte.`);
        }
      }
      // (the position exists: a silent node only means that nobody knows the rest just now, it lies in the wallet)
      const [after0, after1] = await Promise.all([
        this.balanceOf(chainId, info.token0.address, me).catch(() => 0n),
        this.balanceOf(chainId, info.token1.address, me).catch(() => 0n),
      ]);
      return {
        tokenId,
        hash: receipt.hash,
        staked,
        rest0: min(max0(budget0 - (balance0 - after0)), after0),
        rest1: min(max0(budget1 - (balance1 - after1)), after1),
      };
    });
  }

  /** The number of the position a transaction of the wallet opened (undefined: Fables, whose positions have none). */
  openedIn(chainId: string, dex: DexId, receipt: Pick<TransactionReceipt, 'logs'>): string | undefined {
    if (dex === 'fables') return undefined;
    return mintedPositions(receipt.logs, dexContractsOn(dex, chainId, this.contracts).positionManager, this.wallet.requireEngine().address)[0];
  }

  // ---------------------------------------------------------------- helpers

  /** Mint at a V3-style DEX: approvals of the amounts, then mint with minimums from a simulation. */
  private async mintV3(plan: CreatePlan, amount0: bigint, amount1: bigint, progress: Progress, watch?: TxWatch) {
    const { info } = plan;
    const chainId = info.chainId;
    const contracts = dexContractsOn(info.dex, chainId, this.contracts);
    const adapter = dexAdapter(info.dex);
    const me = this.wallet.requireEngine().address;
    await this.approve(chainId, info.token0, contracts.positionManager, amount0, progress);
    await this.approve(chainId, info.token1, contracts.positionManager, amount1, progress);
    const npm = new Contract(contracts.positionManager, adapter.positionManagerAbi, this.wallet.provider(chainId));
    const params = {
      token0: info.token0.address,
      token1: info.token1.address,
      key: info.key,
      tickLower: plan.tickLower,
      tickUpper: plan.tickUpper,
      amount0Desired: amount0,
      amount1Desired: amount1,
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: me,
      deadline: await this.deadline(chainId),
    };
    let expected: { amount0: bigint; amount1: bigint };
    const slot0 = adapter.pool(info.pool, this.wallet.provider(chainId)).slot0();
    try {
      expected = await adapter.mintStatic(npm, params, me);
    } catch (error) {
      throw new TradeError(...refusal('Die Position ließe sich so nicht anlegen', 'ob sich die Position so anlegen lässt', error));
    }
    // a narrow range takes a different share of the tokens at the slightest price move: the minimums allow a price
    // move up to the slippage, not only that much less of each token
    const worst = depositMinimums(
      Number(amount0),
      Number(amount1),
      sqrtPriceX96ToNumber((await slot0).sqrtPriceX96),
      sqrtPriceAtTick(plan.tickLower),
      sqrtPriceAtTick(plan.tickUpper),
      plan.slippagePercent,
    );
    const mins = minimumAmounts(expected, worst, plan.slippagePercent);
    params.amount0Min = mins.amount0;
    params.amount1Min = mins.amount1;
    progress('Position anlegen …');
    return this.sendForReceipt(chainId, contracts.positionManager, adapter.mintData(params), 0n, watch);
  }

  /**
   * Mint at Uniswap V4: the liquidity the amounts pay for at the current price, less the slippage; the amounts are
   * the most it may take (a price that moved further makes it fail). Tokens go through Permit2, the native coin
   * of the pool is paid as WETH (unwrapped and the rest wrapped back in the same transaction).
   */
  private async mintV4(plan: CreatePlan, amount0: bigint, amount1: bigint, progress: Progress, watch?: TxWatch) {
    const { info } = plan;
    const chainId = info.chainId;
    const key = info.v4Key!;
    const contracts = dexContractsOn(info.dex, chainId, this.contracts);
    const me = this.wallet.requireEngine().address;
    const v4 = await this.needV4(chainId);
    const permit0 = (await this.approveV4(chainId, info.token0, contracts.positionManager, amount0, progress)).permit;
    const permit1 = (await this.approveV4(chainId, info.token1, contracts.positionManager, amount1, progress)).permit;
    const { sqrtPriceX96 } = await v4.slot0(info.pool);
    // fits the amounts within a small price band (see liquidityWithinBand); beyond it the mint fails
    const liquidity = liquidityWithinBand(
      sqrtPriceX96,
      sqrtPriceX96AtTick(plan.tickLower),
      sqrtPriceX96AtTick(plan.tickUpper),
      amount0,
      amount1,
      Math.min(plan.slippagePercent, DEPOSIT_PRICE_TOLERANCE_PERCENT),
    );
    if (liquidity === 0n) throw new TradeError('Die Beträge reichen für diese Range nicht.');
    const data = withPositionManagerPermits(
      me,
      [permit0, permit1],
      depositData({
        key,
        liquidity,
        amount0Max: amount0,
        amount1Max: amount1,
        weth: v4.weth,
        deadline: await this.deadline(chainId),
        mint: { tickLower: plan.tickLower, tickUpper: plan.tickUpper, owner: me },
      }),
    );
    try {
      await this.wallet.provider(chainId).call({ to: contracts.positionManager, data, from: me });
    } catch (error) {
      throw new TradeError(...refusal('Die Position ließe sich so nicht anlegen', 'ob sich die Position so anlegen lässt', error));
    }
    progress('Position anlegen …');
    return this.sendForReceipt(chainId, contracts.positionManager, data, 0n, watch);
  }

  /**
   * Deposit at Fables: the hook takes the tokens (approved to it, the amounts at most) for shares of the range, the
   * liquidity the amounts pay for within a small price band. A pool with native ETH takes token0 as value: the WETH is
   * unwrapped for it, and the ETH the hook refunds is wrapped back (exactly that, read from the wallet's balance).
   */
  private async mintFables(plan: CreatePlan, amount0: bigint, amount1: bigint, progress: Progress, watch?: TxWatch) {
    const { info } = plan;
    const chainId = info.chainId;
    const key = info.v4Key!;
    const me = this.wallet.requireEngine().address;
    const v4 = await this.needV4(chainId);
    const native = isNativeCurrency(key.currency0);
    if (!native) await this.approve(chainId, info.token0, key.hooks, amount0, progress);
    await this.approve(chainId, info.token1, key.hooks, amount1, progress);
    const { sqrtPriceX96 } = await v4.slot0(info.pool);
    const liquidity = liquidityWithinBand(
      sqrtPriceX96,
      sqrtPriceX96AtTick(plan.tickLower),
      sqrtPriceX96AtTick(plan.tickUpper),
      amount0,
      amount1,
      Math.min(plan.slippagePercent, DEPOSIT_PRICE_TOLERANCE_PERCENT),
    );
    if (liquidity === 0n) throw new TradeError('Die Beträge reichen für diese Range nicht.');
    const data = fablesDepositCall({ key, hook: key.hooks, tickLower: plan.tickLower, tickUpper: plan.tickUpper }, liquidity, amount0, amount1, await this.deadline(chainId));
    const value = native ? amount0 : 0n;
    if (native && amount0 > 0n) {
      progress(`${formatAmount(amount0, info.token0.decimals)} ${info.token0.symbol} in ETH umwandeln …`);
      await this.send(chainId, info.token0.address, weth9.encodeFunctionData('withdraw', [amount0]));
    }
    try {
      await this.wallet.provider(chainId).call({ to: key.hooks, data, from: me, value });
    } catch (error) {
      if (value > 0n) await this.send(chainId, info.token0.address, weth9.encodeFunctionData('deposit'), value);
      throw new TradeError(...refusal('Die Position ließe sich so nicht anlegen', 'ob sich die Position so anlegen lässt', error));
    }
    progress('Position anlegen …');
    const receipt = await this.sendForReceipt(chainId, key.hooks, data, value, watch);
    if (value > 0n) {
      // the hook refunds what the liquidity did not take: back into WETH, so it counts as the rest of the position
      const change = await nativeBalanceChange(this.wallet.provider(chainId), me, receipt);
      const refund = change === undefined ? 0n : change + value;
      if (change === undefined) progress('Den Rest an ETH ließ sich nicht genau lesen, er bleibt als ETH im Wallet.');
      else if (refund > 0n) {
        progress(`Rest von ${formatAmount(refund, 18)} ETH zurück in ${info.token0.symbol} umwandeln …`);
        await this.send(chainId, info.token0.address, weth9.encodeFunctionData('deposit'), refund < value ? refund : value);
      }
    }
    return receipt;
  }

  /** Uniswap V4 of the chain (contracts checked once per provider), or undefined. */
  private v4(chainId: string): Promise<UniswapV4 | undefined> {
    const provider = this.wallet.provider(chainId);
    let entry = this.v4s.get(chainId);
    if (!entry || entry.provider !== provider) {
      const contracts = dexContractsOn('uniswap-v4', chainId, this.contracts);
      const v4 = (async () => {
        if (!contracts.positionManager || !contracts.stateView) return undefined;
        const found = new UniswapV4(
          { positionManager: contracts.positionManager, stateView: contracts.stateView, quoter: contracts.quoter, swapRouter: contracts.swapRouter },
          provider,
        );
        return (await found.init()) === undefined ? found : undefined;
      })();
      entry = { provider, v4 };
      this.v4s.set(chainId, entry);
      // no answer from the network: ask again next time
      v4.catch(() => {
        if (this.v4s.get(chainId) === entry) this.v4s.delete(chainId);
      });
    }
    return entry.v4.catch(() => undefined);
  }

  /** The chain's Uniswap V4 for what cannot go on without it; a bot waits for a silent node (isSilentService). */
  private async needV4(chainId: string): Promise<UniswapV4> {
    const v4 = await this.v4(chainId);
    if (!v4) throw new TradeError(`Uniswap V4 antwortet auf ${chainLabel(chainId)} gerade nicht.`, { cause: new NoConnectionError('Uniswap V4') });
    return v4;
  }

  /** The UniversalRouter call of a swap in a V4 pool; `tokenIn` is a wallet token (WETH for the native coin). */
  private async v4SwapCall(
    chainId: string,
    key: PoolKey,
    tokenIn: string,
    amountIn: bigint,
    minOut: bigint,
    deadline: bigint,
    permit?: SignedPermit,
    settleFirst?: boolean,
  ): Promise<string> {
    const v4 = await this.needV4(chainId);
    const zeroForOne = v4.bookToken(key.currency0) === getAddress(tokenIn);
    return v4SwapData({ key, zeroForOne, amountIn, amountOutMinimum: minOut, weth: v4.weth, deadline, hopPrice: v4.hopPrice, permit, settleFirst });
  }

  /**
   * Uniswap V4 takes tokens through Permit2: the token allows Permit2 (a transaction, this amount only) and Permit2
   * allows the spender by a signature that goes with the swap or mint (`permit`, none if the allowance is there).
   */
  private async approveV4(
    chainId: string,
    token: TokenRef,
    spender: string,
    amount: bigint,
    progress: Progress,
  ): Promise<{ hashes: string[]; permit?: SignedPermit }> {
    if (amount === 0n) return { hashes: [] };
    const hashes: string[] = [];
    const first = await this.approve(chainId, token, PERMIT2, amount, progress);
    if (first) hashes.push(first);
    const v4 = await this.needV4(chainId);
    const engine = this.wallet.requireEngine();
    const deadline = await this.deadline(chainId);
    const now = Number(deadline) - 600;
    // the nonce only grows: the higher of the block of the last own transaction (a lagging node) and the newest
    const readTag = engine.sendLock(chainId).readTag;
    const [atTx, newest] = await Promise.all([
      readTag === 'latest' ? undefined : v4.permit2Allowance(engine.address, token.address, spender, readTag),
      v4.permit2Allowance(engine.address, token.address, spender),
    ]);
    const current = atTx && atTx.nonce > newest.nonce ? atTx : newest;
    if (current.amount >= amount && current.expiration > now + 600) return { hashes };
    if ((await this.wallet.provider(chainId).getCode(engine.address)) !== '0x') {
      // a wallet with code (an EIP-7702 delegation): Permit2 would check a signature with that code (ERC-1271), which
      // may refuse it; the approval transaction works for every wallet
      progress(`${token.symbol} über Permit2 freigeben …`);
      hashes.push(await this.send(chainId, PERMIT2, permit2ApproveData(token.address, spender, amount, now + PERMIT2_EXPIRY_SECONDS)));
      return { hashes };
    }
    progress(`${token.symbol} über Permit2 freigeben (Signatur, keine Transaktion) …`);
    const permit = await signPermit(engine.signerOn(this.wallet.provider(chainId)), BigInt(chainId), {
      token: token.address,
      amount,
      expiration: now + PERMIT2_SIGNATURE_SECONDS,
      nonce: current.nonce,
      spender,
      sigDeadline: deadline,
    });
    return { hashes, permit };
  }

  /**
   * The wrapped gas coin of the chain (WETH, WBNB, WAVAX …) as the pools hold it; undefined if the app knows none.
   * A pool with WETH takes the gas coin only wrapped: wrapNative and unwrapNative convert 1:1, without a swap.
   */
  wrappedGasToken(chainId: string): Promise<TokenRef | undefined> {
    return this.wrappedGas(chainId);
  }

  /** Wraps `amount` of the gas coin (ETH → WETH), inside the send lock of the chain; returns the hash. */
  async wrapNative(chainId: string, amount: bigint, progress: Progress): Promise<string> {
    const weth = await this.wrappedGas(chainId);
    if (!weth) throw new TradeError(`Auf ${chainLabel(chainId)} kennt die App den verpackten Gas-Coin nicht.`);
    return this.wallet.requireEngine().sendLock(chainId).run(async () => {
      progress(wrapText(chainId, amount, weth.symbol));
      return this.send(chainId, weth.address, weth9.encodeFunctionData('deposit'), amount);
    });
  }

  /** Unwraps `amount` of the wrapped gas coin (WETH → ETH), inside the send lock of the chain; returns the hash. */
  async unwrapNative(chainId: string, amount: bigint, progress: Progress, watch?: TxWatch): Promise<string> {
    const weth = await this.wrappedGas(chainId);
    if (!weth) throw new TradeError(`Auf ${chainLabel(chainId)} kennt die App den verpackten Gas-Coin nicht.`);
    const gasSymbol = chainInfo(chainId)?.gasSymbol ?? 'ETH';
    return this.wallet.requireEngine().sendLock(chainId).run(async () => {
      progress(`${formatAmount(amount, weth.decimals)} ${weth.symbol} in ${gasSymbol} umwandeln …`);
      return (await this.sendForReceipt(chainId, weth.address, weth9.encodeFunctionData('withdraw', [amount]), 0n, watch)).hash;
    });
  }

  /** What the wallet holds of a token (at the block of its last transaction while that is recent). */
  walletBalance(chainId: string, token: string): Promise<bigint> {
    return this.heldBalance(chainId, getAddress(token), this.wallet.requireEngine().address);
  }

  /**
   * What the next transactions take out of the wallet, in dollars: call it before them with every token they touch, and
   * what it returns afterwards. Swaps, approvals and gas are in it, tokens left over are not. Undefined without a price.
   */
  async watchSpending(chainId: string, tokens: readonly string[]): Promise<() => Promise<number | undefined>> {
    const me = this.wallet.requireEngine().address;
    const list = [...new Set(tokens.map((token) => getAddress(token)))];
    const before = { native: await this.heldBalance(chainId, undefined, me), held: await Promise.all(list.map((token) => this.heldBalance(chainId, token, me))) };
    const read = async () => {
      const [native, ...held] = await Promise.all([
        this.wallet.provider(chainId).getBalance(me, this.wallet.requireEngine().sendLock(chainId).readTag),
        ...list.map((token) => this.balanceOf(chainId, token, me)),
      ]);
      return { native: native!, held };
    };
    return async () => {
      try {
        const after = await read();
        const weth = this.contracts.wrappedGas ?? (await this.wallet.oracle(chainId).catch(() => undefined))?.gasWethAddress ?? knownWeth(chainId);
        let usd = 0;
        const add = async (spent: bigint, token: string | undefined, decimals: number) => {
          if (spent === 0n) return;
          const price = token && (await this.usd(chainId, token));
          if (!price) throw new TradeError('Kein Kurs.');
          usd += Number(formatUnits(spent, decimals)) * price;
        };
        // gas without a price is left out (cents); had more of the coin gone in, the bot would not take the sum
        await add(before.native - after.native, weth, 18).catch(() => undefined);
        for (const [i, token] of list.entries()) await add(before.held[i]! - after.held[i]!, token, (await this.tokenRef(chainId, token)).decimals);
        return usd;
      } catch {
        return undefined; // the record begins with the first value then
      }
    };
  }

  private async wrappedGas(chainId: string): Promise<TokenRef | undefined> {
    const oracle = await this.wallet.oracle(chainId);
    const address = oracle?.gasWethAddress ?? knownWeth(chainId);
    if (!address) return undefined;
    try {
      return await this.tokenRef(chainId, address);
    } catch {
      return undefined;
    }
  }

  private async tokenRef(chainId: string, address: string): Promise<TokenRef> {
    const checked = getAddress(address);
    const meta = await this.wallet.token(chainId, checked);
    if (!meta) throw new TradeError(`Den Token ${checked} gibt es auf ${chainLabel(chainId)} nicht.`);
    return { address: checked, ...meta };
  }

  private async usd(chainId: string, address: string): Promise<number | undefined> {
    try {
      return await (await this.wallet.oracle(chainId))?.usd(address);
    } catch {
      return undefined;
    }
  }

  /** Dollar prices of a pool's tokens; the pool itself is one source of them (its fee may be none of the usual ones). */
  private async poolPrices(chainId: string, dex: DexId, found: LocatedPool, token0: string, token1: string): Promise<[number | undefined, number | undefined]> {
    const oracle = await this.wallet.oracle(chainId).catch(() => undefined);
    if (isV3Style(dex)) oracle?.learnPool({ address: found.pool, token0, token1, dex: dexAdapter(dex) });
    else {
      const { stateView } = dexContractsOn(dex, chainId, this.contracts);
      if (stateView) oracle?.learnPool({ v4: found.pool, stateView, token0, token1 });
    }
    return Promise.all([this.usd(chainId, token0), this.usd(chainId, token1)]);
  }

  /** The same by everybody but the pool, whose own price is in question. */
  private async pricesElsewhere(chainId: string, pool: string, token0: string, token1: string): Promise<PricesElsewhere> {
    const oracle = await this.wallet.oracle(chainId).catch(() => undefined);
    return oracle ? oracle.elsewhere(pool, token0, token1) : { silent: true };
  }

  /** At the block of the wallet's last transaction while it is recent: a lagging node would show the amount before it. */
  private async balanceOf(chainId: string, token: string, account: string): Promise<bigint> {
    const blockTag = this.wallet.requireEngine().sendLock(chainId).readTag;
    return (await new Contract(token, ERC20_ABI, this.wallet.provider(chainId)).balanceOf(account, { blockTag })) as bigint;
  }

  /**
   * What the wallet holds now (undefined: the gas coin), for "is there enough", the amounts offered and to tell what an
   * own transaction brings: at the newest block, never one older than the wallet's last transaction. At the block of
   * that one, tokens that came in since would count as brought by the next (they went into a new position beside what
   * the user had typed). After the transaction: balanceOf.
   */
  private async heldBalance(chainId: string, token: string | undefined, account: string): Promise<bigint> {
    const provider = this.wallet.provider(chainId);
    return this.wallet
      .requireEngine()
      .sendLock(chainId)
      .readNow(provider, async (blockTag) =>
        token ? ((await new Contract(token, ERC20_ABI, provider).balanceOf(account, { blockTag })) as bigint) : provider.getBalance(account, blockTag),
      );
  }

  /** Approval of exactly what the next step needs (none if enough is approved already). */
  private async approve(chainId: string, token: TokenRef, spender: string, amount: bigint, progress: Progress): Promise<string | undefined> {
    const me = this.wallet.requireEngine().address;
    let hash: string | undefined;
    for (const data of await approveCalls(this.wallet.provider(chainId), me, token.address, spender, amount)) {
      progress(`${token.symbol} freigeben …`);
      hash = await this.send(chainId, token.address, data);
    }
    return hash;
  }

  private async deadline(chainId: string): Promise<bigint> {
    const block = await this.wallet.provider(chainId).getBlock('latest');
    return BigInt(block?.timestamp ?? Math.floor(Date.now() / 1000)) + 600n;
  }

  private async send(chainId: string, to: string, data: string, value = 0n): Promise<string> {
    return (await this.sendForReceipt(chainId, to, data, value)).hash;
  }

  /** Signs and sends one transaction and waits until it is mined; throws if it failed. Inside the send lock. */
  private sendForReceipt(chainId: string, to: string, data: string, value = 0n, watch?: TxWatch) {
    return sendAndWait(this.wallet, chainId, { to, data, value }, (message, refused) => (refused ? new WayRefusedError(message) : new TradeError(message)), undefined, undefined, watch);
  }
}

/**
 * The range a Fables deposit gave the wallet shares of: its hook's Deposited event for this wallet, checked against
 * the range the plan asked for (the id is the hash of pool and ticks).
 */
function fablesDeposited(logs: readonly { address: string; topics: readonly string[]; data: string }[], info: PoolInfo, plan: CreatePlan, me: string): string[] {
  const wanted = rangeIdOf(info.pool, plan.tickLower, plan.tickUpper);
  for (const log of logs) {
    if (getAddress(log.address) !== getAddress(info.v4Key!.hooks)) continue;
    const parsed = (() => {
      try {
        return FABLES_HOOK_ABI.parseLog({ topics: [...log.topics], data: log.data });
      } catch {
        return null;
      }
    })();
    if (parsed?.name === 'Deposited' && getAddress(parsed.args.owner as string) === getAddress(me) && (parsed.args.rangeId as bigint) === wanted) {
      return [wanted.toString()];
    }
  }
  return [];
}

/** What goes into a new position, and what that is worth where both tokens have a price. */
export const depositLine = ([amount0, amount1]: readonly [bigint, bigint], [t0, t1]: readonly [TokenRef, TokenRef], usd: number | undefined): string =>
  `Einsatz: ${formatAmount(amount0, t0.decimals)} ${t0.symbol} + ${formatAmount(amount1, t1.decimals)} ${t1.symbol}${usd === undefined ? '' : ` (≈ ${money(usd)})`}`;

/** Said while the coin of a chain is wrapped: BNB on BNB Chain, not ETH. */
export const wrapText = (chainId: string, amount: bigint, wrapped: string): string => `${formatAmount(amount, 18)} ${chainInfo(chainId)?.gasSymbol ?? 'ETH'} in ${wrapped} umwandeln …`;

/** What the new position earns: in the gauge or farm, or not staked. */
function stakeLine(info: PoolInfo, stake: boolean, positionReward?: string): string {
  if (info.dex === 'fables') {
    if (stake) return 'Danach staken: verdient FABLES statt Handelsgebühren (die Anteile bleiben in deinem Wallet, abziehen geht jederzeit)';
    return info.gauge ? 'Nicht staken: verdient Handelsgebühren' : 'Der Markt verdient gerade keine FABLES (keine Stimmen): verdient Handelsgebühren';
  }
  if (dexInfo(info.dex).walletRewards) {
    // Nest: NEST for the wallet while in range, counted by Nest's server
    const fees = info.feesToVoters ? 'die Handelsgebühren dieses Pools gehen an die Voter' : 'dazu Handelsgebühren';
    return `Verdient ${positionReward ?? 'Rewards'} für deine Wallet, solange der Preis in der Range ist (ohne Staken; ${fees}). Der Bot holt sie beim Rebalance und Compound ab`;
  }
  if (positionReward && !info.gauge && !info.farm) return `Verdient Handelsgebühren und ${positionReward}-Rewards (ohne Staken; der Bot holt sie beim Rebalance ab)`;
  if (masterChefDex(info.dex)) {
    const reward = dexInfo(info.dex).farming ?? 'CAKE';
    if (stake) return `Danach in die Farm bringen: verdient ${reward}-Rewards und weiter Handelsgebühren (das NFT liegt dann im MasterChef)`;
    return info.gauge ? 'Nicht in die Farm: verdient nur Handelsgebühren' : `Der Pool hat gerade keine ${reward}-Farm: verdient Handelsgebühren`;
  }
  if (info.farm || farmingDex(info.dex)) {
    const reward = info.farm?.reward ?? dexInfo(info.dex).farming ?? 'Rewards';
    const without = info.feesToVoters
      ? 'verdient so nichts (die Handelsgebühren des Pools gehen an die Voter)'
      : 'verdient nur Handelsgebühren';
    if (stake) return `Danach in die Farm bringen: verdient ${reward}-Rewards (die Position bleibt in deinem Wallet)`;
    return info.farm ? `Nicht in die Farm: ${without}` : `Der Pool hat gerade keine Farm: ${without}`;
  }
  if (info.dex === 'hybra') {
    // Hybra: unstaked positions earn no fees (unstakedFee 100 %), staked ones' fees go to the voters
    if (stake) return 'Danach im Gauge staken: verdient HYBR (als rHYBR, die der Bot beim Abholen in HYBR einlöst, gerade zu 80 %)';
    return info.gauge ? 'Nicht staken: verdient so nichts (die Handelsgebühren des Pools gehen an die Voter)' : 'Der Pool hat kein Gauge: verdient nichts';
  }
  return stake ? 'Danach im Gauge staken: verdient Rewards statt Gebühren' : info.gauge ? 'Nicht staken: verdient Handelsgebühren' : 'Verdient Handelsgebühren (kein Gauge)';
}

/** "0.3 %" for a fee tier, "CL100" for a tick spacing, "dyn. Gebühr" for Algebra's one pool per pair. */
export function keyLabel(dex: DexId, key: number): string {
  // Fables: every pool has a dynamic fee (the key holds V4's marker 0x800000)
  // Thena, KittenSwap: the pair's fee pool next to its farm pool
  if (hasFeePools(dex) && key === FEE_POOL_KEY) return 'ohne Farm, dyn. Gebühr';
  if (onePoolPerPair(dex) || dex === 'fables') return 'dyn. Gebühr';
  // Uniswap V4: the hook sets the fee
  if (dex === 'uniswap-v4' && (key & DYNAMIC_FEE_FLAG) !== 0) return 'Gebühr vom Hook';
  return keyedByTickSpacing(dex) ? `CL${key}` : pipsText(key);
}

/** An amount typed by the user ("0,5" or "0.5") in units of the token; throws TradeError if it is none or not above 0. */
export function parseAmount(text: string, decimals: number): bigint {
  let amount: bigint;
  try {
    amount = parseUnits(text.trim().replace(/\s/g, '').replace(',', '.'), decimals);
  } catch {
    throw new TradeError(`Der Betrag ist keine Zahl mit höchstens ${decimals} Nachkommastellen.`);
  }
  if (amount <= 0n) throw new TradeError('Der Betrag muss größer als 0 sein.');
  return amount;
}

function formatPrice(value: number): string {
  return value.toLocaleString('de-DE', { maximumSignificantDigits: 6 });
}

function max0(value: bigint): bigint {
  return value > 0n ? value : 0n;
}

function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

/** "um etwa 3,2 %", or "um über 100 %" (an empty pool would show absurd numbers). */
function impactText(percent: number): string {
  return percent > 100 ? 'um über 100 %' : `um etwa ${formatPercent(percent)}`;
}

/** 1.234 -> "1,2 %". */
function formatPercent(value: number): string {
  return `${value.toLocaleString('de-DE', { maximumFractionDigits: value < 10 ? 1 : 0 })} %`;
}

function cmp(a: bigint, b: bigint): number {
  return a > b ? 1 : a < b ? -1 : 0;
}

/** Whole tokens of an amount (a number, for dollars). */
function wholeTokens(amount: bigint, decimals: number): number {
  return Number(formatUnits(amount, decimals));
}

/** " (≈ 1,36 $)" for an amount of a token with a price, else nothing. */
function dollarsText(amount: bigint, decimals: number, usd: number | undefined): string {
  return usd === undefined ? '' : ` (≈ ${money(wholeTokens(amount, decimals) * usd)})`;
}

/** What the way taken brings more than the next best: in dollars when the token bought has a price, else in percent. */
export function leadText(best: SwapQuote, runnerUp: SwapQuote, afterGas: boolean, decimalsOut: number, usdOut: number | undefined): string {
  const ours = afterGas ? best.net! : best.amountOut!;
  const theirs = afterGas ? runnerUp.net! : runnerUp.amountOut!;
  const after = afterGas ? ', nach Gas' : '';
  if (ours <= theirs) return ` (gleich viel wie ${runnerUp.label}${after})`;
  if (usdOut !== undefined) return ` (${money(wholeTokens(ours - theirs, decimalsOut) * usdOut)} mehr als ${runnerUp.label}${after})`;
  if (theirs <= 0n) return '';
  // (a way through a nearly empty pool: "14.735.451 % mehr" says nothing)
  if (ours >= theirs * 10n) return ` (über ${runnerUp.label} käme nicht einmal ein Zehntel davon an)`;
  return ` (${percent((Number(ours) / Number(theirs) - 1) * 100)} mehr als ${runnerUp.label}${after})`;
}

/** What a way brings, before and after its gas. */
export type Brings = Pick<SwapQuote, 'amountOut' | 'net'>;

/** How much less a way brings than another ("2,00 $ weniger"): in dollars when the token bought has a price, else in percent. */
export function gapText(way: Brings, other: Brings, afterGas: boolean, decimalsOut: number, usdOut: number | undefined): string {
  const ours = (afterGas ? way.net : way.amountOut)!;
  const theirs = (afterGas ? other.net : other.amountOut)!;
  if (ours === theirs) return 'gleich viel';
  const gap = ours > theirs ? ours - theirs : theirs - ours;
  const word = ours > theirs ? 'mehr' : 'weniger';
  if (usdOut !== undefined) return `${money(wholeTokens(gap, decimalsOut) * usdOut)} ${word}`;
  // (nothing is left of the other one after its gas: no share to name)
  return theirs > 0n ? `${percent((Number(gap) / Number(theirs)) * 100)} ${word}` : '';
}

/** What a way somebody chose brings less than the one the app would take. */
export function behindText(chosen: SwapQuote, best: SwapQuote, afterGas: boolean, decimalsOut: number, usdOut: number | undefined): string {
  const gap = gapText(chosen, best, afterGas, decimalsOut, usdOut);
  return gap ? ` (${gap} ${gap === 'gleich viel' ? 'wie' : 'als'} ${best.label}${afterGas ? ', nach Gas' : ''})` : '';
}

/**
 * Could a token be sold again that one way bought? `own` is the answer of its own pool. A hook can bar the sale in its
 * pool alone: where another way of the offer brings the token back into money, it can be sold there.
 */
export function saleAnywhere(own: SaleResult | undefined, bought: bigint, ways: readonly { bought: bigint; sale?: SaleResult }[]): SaleResult | undefined {
  if (!own || !isTrap(own)) return own;
  let best = own.kind === 'sells' ? own : undefined;
  for (const { bought: there, sale } of ways) {
    if (sale?.kind !== 'sells') continue;
    const back = Math.min(1, (sale.back * Number(bought)) / Number(there));
    if (!best || back > best.back) best = { ...sale, back };
  }
  // (another way that gave no answer: nobody knows whether it goes there)
  return best ?? (own.kind === 'fails' && ways.some(({ sale }) => !sale || sale.kind === 'unknown') ? { ...own, sure: false } : own);
}

/**
 * A token nobody can sell again, or only for next to nothing: the app never buys one by itself. (Ink, 31.12.2026: a pool
 * with 1.9 million $ of trading a day whose hook lets everybody buy at its price and keeps 99.9 % of a sale.)
 */
export function isTrap(sale: SaleResult | undefined): boolean {
  return sale?.kind === 'fails' || (sale?.kind === 'sells' && sale.back < LEAST_BACK);
}

/** The part of the money lost by buying and selling at once, in whole percent; 100 only where nothing at all comes back. */
export const lostPercent = (back: number): number => Math.floor((1 - back) * 100);

/** What to say of selling the token bought again; undefined where nothing speaks against it. */
export function saleWarning(sale: SaleResult, symbol: string): string | undefined {
  if (sale.kind === 'fails') {
    return sale.sure
      ? `${symbol} ließ sich in der Probe an der Chain nach dem Kauf nicht wieder verkaufen, auch eine Stunde später nicht (${sale.reason}). Das ist sehr wahrscheinlich eine Falle: Dein Geld wäre weg.`
      : `${symbol} ließ sich in der Probe an der Chain gleich nach dem Kauf nicht wieder verkaufen (${sale.reason}). Manche Token sperren das nur für kurze Zeit, bei einer Falle geht es nie.`;
  }
  if (sale.kind !== 'sells') return undefined;
  if (isTrap(sale)) return `Verkaufst du ${symbol} gleich wieder, sind ${lostPercent(sale.back)} % deines Geldes weg. So war es in der Probe an der Chain. Das ist sehr wahrscheinlich eine Falle.`;
  if (1 - sale.back > ROUND_TRIP_LOSS) return `Kaufen und gleich wieder verkaufen kostet bei ${symbol} zusammen etwa ${Math.round((1 - sale.back) * 100)} % (Gebühren, Hook und was der Token selbst einbehält).`;
  return sale.later ? `${symbol} lässt sich direkt nach dem Kauf nicht verkaufen, eine Stunde später ging es in der Probe an der Chain.` : undefined;
}

/** The share an amount brings less than its smaller part's rate promises (0 where it brings as much or more). */
export function lostBySize(amountIn: bigint, amountOut: bigint, partIn: bigint, partOut: bigint): number {
  const promised = (partOut * amountIn) / partIn;
  return promised <= amountOut ? 0 : Number(((promised - amountOut) * 1_000_000n) / promised) / 1_000_000;
}

/**
 * Why the way taken brings fewer tokens than another way asked: the ways are compared after their gas, and the other
 * one's gas costs more than it brings extra. Undefined when the way taken also brings the most before gas.
 */
export function wayNote(quotes: readonly SwapQuote[], decimalsOut: number, symbolOut: string, usdOut?: number): string | undefined {
  const best = quotes.find((quote) => quote.best);
  if (best?.amountOut === undefined || best.net === undefined) return undefined;
  const more = quotes
    .filter((quote) => !quote.best && quote.amountOut !== undefined && quote.net !== undefined && quote.amountOut > best.amountOut!)
    .sort((a, b) => cmp(b.amountOut!, a.amountOut!))[0];
  if (!more) return undefined;
  // differences of a few gas units are tiny: six significant digits, never "< 0,000001"
  const value = (amount: bigint) =>
    usdOut !== undefined
      ? money(wholeTokens(amount, decimalsOut) * usdOut)
      : `${tokenText(wholeTokens(amount, decimalsOut))} ${symbolOut}`;
  // the gas of each way as weighed, in the token bought
  const gasMore = more.amountOut! - more.net! - (best.amountOut - best.net);
  return `${best.label} bringt nach Abzug des Gases am meisten: ${more.label} gibt ${value(more.amountOut! - best.amountOut)} mehr, sein Gas kostet aber ${value(gasMore)} mehr.`;
}

/** The first sentence of an error, short enough for the comparison line. */
function shortReason(text: string | undefined): string {
  if (!text) return 'kein Weg';
  const first = text.split('. ')[0]!.replace(/\.$/, '');
  return first.length > 80 ? `${first.slice(0, 77)} …` : first;
}

/** Whole tokens in units of the token (undefined if it is no number or absurdly large). */
function toUnits(value: number, decimals: number): bigint | undefined {
  if (!Number.isFinite(value) || value < 0 || value >= 1e20) return undefined;
  return parseUnits(value.toFixed(decimals), decimals);
}
