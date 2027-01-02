import { COMPOUND_AUTO_MIN_HOURS, compoundTarget, hoursToTarget } from './compound-timing.ts';
import {
  Contract,
  type Provider,
  type TransactionReceipt,
  type TransactionRequest,
  ZeroAddress,
  ZeroHash,
  formatEther,
  formatUnits,
  getAddress,
  isError,
  parseUnits,
} from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import {
  ERC20_ABI,
  CLASSIC_GAUGE_ABI,
  GAUGE_ABI,
  GAUGE_FACTORY_ABI,
  POOL_ABI,
  POSITION_MANAGER_ABI,
  UNISWAP_FACTORY_ABI,
  UNISWAP_POSITION_MANAGER_ABI,
} from './abis.ts';
import {
  BlockGasError,
  type Chain,
  GasShortError,
  LaggingNodeError,
  PendingError,
  RevertedError,
  contractNotYet,
  describeError,
  gasAmountText,
  incomingTransfers,
  isNoAnswer,
  mintedTokenId,
  nativeBalanceChange,
  netTokenFlow,
} from './chain.ts';
import {
  type Apr,
  AprReader,
  ClassicGaugeReader,
  FeeGrowthReader,
  type GaugeRatesReader,
  type PoolRates,
  type Prices,
  REWARD_TOKENS,
  aprOf,
  isDefinite,
  liquidityUnitValue,
} from './apr.ts';
import { type Config, ConfigError } from './config.ts';
import { AUTO_RANGE_WIDTHS, bestNetRange, earningApr, learnSwapShare, netRange, rebalanceCosts } from './range-economics.ts';
import { AlgebraFarming, type IncentiveKey, claimTokens, feesToVoters } from './algebra-farming.ts';
import { type DexAdapter, UNISWAP_V3_ADAPTER, dexAdapter, factoryOf } from './dex-adapter.ts';
import { movesAsNamed } from './fund-tokens.ts';
import { FEE_POOL_KEY, PERMIT2, dexContracts, dexInfo, farmingDex, firstSlipstream, isOwnManager } from './dexes.ts';
import { convertEarnings, observe, paidIn, takenOut } from './earnings.ts';
import {
  ChefRatesReader,
  MasterChef,
  harvestAndCollectData,
  stakeData as chefStakeData,
  withdrawData as chefWithdrawData,
} from './masterchef.ts';
import { PENALTY_SAMPLES, REBALANCE_SECONDS, grossRewards, penaltyWaitPaysOff } from './gauge-rewards.ts';
import {
  amountsForLiquidity,
  applySlippage,
  depositMinimums,
  estimateSwap,
  humanPrice,
  isInRange,
  liquidityForAmountsNumber,
  minimumAmounts,
  RANGE_EDGE_SHARE,
  gridRangeNote,
  rangeFromPercent,
  rangeWidthPercent,
  refineSwap,
  sqrtPriceAtTick,
  sqrtPriceX96ToNumber,
  symmetricPercent,
  toBigIntFloor,
  valueInToken1,
  withdrawMinimums,
} from './math.ts';
import type { Notifier } from './notify.ts';
import {
  type Opening,
  type PnlValue,
  type PositionResult,
  addSample,
  bookForeignFlows,
  emptyStats,
  joinStats,
  positionResult,
  profitAndLoss,
  recordOpening,
  sampleOf,
  withRebalances,
  closeRecord,
  keepValue,
} from './pnl.ts';
import { type MarketPrice, marketPrices } from './market-price.ts';
import { PriceOracle, type PriceSource, type PricesElsewhere, movedAway } from './prices.ts';
import { isSilentService } from './no-connection.ts';
import { PRICE_LOSS, PRICE_WAIT_MS, type PriceDoubt, type TrustedPrices, afterOwnSwap, farPriceDoubt, nextDoubt, sameDoubt, strayed } from './price-trust.ts';
import { isOffMarket, marketGap, offMarketText } from './pool-health.ts';
import { SWAP_WAIT_MS, type SwapLimit, guardedSlippage, isSteadyPair, swapCost, swapDoubt, swapLimit } from './swap-guard.ts';
import { tokenText } from './numbers.ts';
import { signed } from './signed.ts';
import {
  type BotState,
  type GasTopUp,
  type HistoryEntry,
  type KnownPair,
  type PaidToken,
  type Payout,
  type PendingTx,
  type RebalanceState,
  type StateStore,
  type Stats,
  type StatsSample,
  type Step,
  type TxKind,
  emptyState,
  knownPair,
  lastReinvested,
} from './state.ts';
import { sleep } from './timers.ts';
import {
  type PoolKey,
  UniswapV4,
  amountsForLiquidityExact,
  depositData,
  type HookFee,
  hookFeeLines,
  hookProblem,
  hookTakesFromSwaps,
  pipsText,
  DYNAMIC_FEE_FLAG,
  MAX_HOOK_SWAP_COST_PIPS,
  HookCostError,
  PERMIT2_EXPIRY_SECONDS,
  PERMIT2_SIGNATURE_SECONDS,
  type SignedPermit,
  signPermit,
  withPositionManagerPermits,
  isNativeCurrency,
  isUnwrappable,
  DEPOSIT_PRICE_TOLERANCE_PERCENT,
  liquidityWithinBand,
  permit2ApproveData,
  tickAtSqrtPriceX96,
  sqrtPriceX96AtTick,
  swapData as v4SwapData,
  withdrawData,
} from './uniswap-v4.ts';
import {
  FABLES_HOOK_ABI,
  FABLES_STREAM,
  FablesLedger,
  FablesStream,
  type FablesRange,
  type FetchJson,
  type StreamOwed,
  type StreamSource,
  claimFeesCall as fablesClaimFeesCall,
  fablesPendingFees,
  depositCall as fablesDepositCall,
  shortRangeId,
  stakeCall as fablesStakeCall,
  streamClaimCall,
  unstakeCall as fablesUnstakeCall,
  withdrawCall as fablesWithdrawCall,
} from './fables.ts';
import { type ApiGet, NestRewards, claimCall as nestClaimCall, rewardServer } from './nest.ts';
import { MULTICALL3 } from './multicall.ts';
import { chainInfo } from './chains.ts';
import type { RawCaller } from './swap-quoter.ts';
import type { AggregatorRoute, SwapAggregator } from './app/aggregator.ts';
import { HybraGauges, stakedInGauge, claimData as hybraClaimData, depositData as hybraDepositData, withdrawData as hybraWithdrawData } from './hybra.ts';

/** A fee APR still being measured: the first reading looks back at the pool's fee growth of the past (src/apr.ts). */
const FEE_APR_PENDING =
  'Gebühren-APR: kommt mit der nächsten Prüfung, wenn der RPC ältere Blöcke kennt; sonst misst die App selbst, solange sie läuft (erster Wert nach etwa 10 Minuten).';
// decreaseLiquidity, collect, increaseLiquidity, multicall and approve are the same at Aero and Uniswap V3; mint,
// swaps and quotes go through the DEX adapter
const npmIface = lazyInterface(POSITION_MANAGER_ABI);
const gaugeIface = lazyInterface(GAUGE_ABI);
const classicGaugeIface = lazyInterface(CLASSIC_GAUGE_ABI);
const erc20Iface = lazyInterface(ERC20_ABI);
/** WETH of a chain (Robinhood Chain: aeWETH, Transfer events on deposit and withdraw like a mint and a burn). */
const wethIface = lazyInterface(['function deposit() payable', 'function withdraw(uint256 amount)']);
/**
 * Steps that take native ETH as it is (a Fables deposit pays it as value), bring more of it (the fees of a range) or do
 * not touch WETH (the reward swap sells the reward). The swap of a rebalance or compound wraps only before it sells
 * WETH (stepSwap): what it buys, and the ETH it leaves, go into the deposit without a wrap and an unwrap in between.
 */
const KEEP_NATIVE_STEPS: ReadonlySet<string> = new Set(['collect', 'swapReward', 'mint', 'increase']);

const MAX_UINT128 = (1n << 128n) - 1n;
/**
 * A reward is swapped into the pool's tokens only when it is worth at least this many times the gas of its approval and
 * swap; below that it stays in the wallet and goes with the next rewards (a narrow range rebalances often, each
 * time with a few cents of rewards).
 */
const REWARD_SWAP_GAS_FACTOR = 3;
/**
 * Gas a rebalance keeps in the wallet, in transactions of the bot: the rest of it (approvals, swaps, mint, a top-up,
 * the stake) and the first steps of the next one (unstake, withdraw), which run before there is a budget to buy gas.
 */
const GAS_REST_TXS = 9n;
/** A top-up from the budget buys gas for about this many transactions (a few rebalances). */
const GAS_TOP_UP_TXS = 30n;
/** At most this share of the budget, and at most so many dollars, go into one top-up. */
const GAS_TOP_UP_MAX_SHARE = 0.03;
const GAS_TOP_UP_MAX_USD = 25;
/** A top-up smaller than this is not worth its own transactions. */
const GAS_TOP_UP_MIN_USD = 0.05;
/** Top-ups after a step found too little gas, per operation. */
const GAS_TOP_UP_TRIES = 2;
/** Without gas (and no top-up possible) the operation looks again after this long. */
const GAS_WAIT_MS = 5 * 60_000;
/** Gas of a transaction of the bot before the receipts tell what one costs on the chain (between approval and mint). */
const TYPICAL_TX_GAS = 400_000n;
const DEADLINE_SECONDS = 600;
const MAX_FAILURES = 5;
/**
 * One run of an operation goes on through all its steps (approvals, top-ups, a few retries, waiting for a
 * transaction) instead of waiting for the next check after each problem: in the background the next check can come
 * minutes late (Android lets alarms in standby fire only now and then). It ends after this time; the app keeps the
 * phone awake as long as the run makes requests (CycleWatch.java). Ten minutes hold about ten transactions in
 * HyperEVM's big blocks.
 */
const RUN_BUDGET_MS = 10 * 60_000;
const MAX_ROUNDS = 60;
/** A transaction that waits for its block is sent again with higher fees at most this often (see Chain.speedUp). */
const MAX_SPEED_UPS = 4;
/** One look at a transaction that waits for its block waits at most this long for the receipt. */
const PENDING_LOOK_MS = 30_000;
/**
 * An earlier transaction of the wallet that is not mined holds every later one back (nonces go in order). After
 * this long it is replaced by an empty one, so the operation can go on.
 */
const BLOCKED_CANCEL_MS = 5 * 60_000;
/** Pauses before a failed step is tried again in the same run; after these the next check goes on. */
const RETRY_PAUSES_MS = [2_000, 4_000, 8_000, 15_000];
/** After MAX_FAILURES in a row the operation waits, each time longer, and then goes on by itself. */
const FAILURE_PAUSES_MS = [5 * 60_000, 15 * 60_000, 30 * 60_000, 60 * 60_000];
/** After so many tries in a row without an answer from the network the user hears that an operation hangs. */
const NO_ANSWER_NOTIFY = 15;
const MAX_REPLANS = 3;
/** A rebalance places its new range again around the price before the mint at most this often (see driftedToEdge). */
const MAX_RECENTRES = 2;
/**
 * Pause after the price left the planned range several times in a row (avoids swapping back and forth); a short
 * one first, longer ones if the price stays this jumpy.
 */
const REPLAN_PAUSES_MS = [3 * 60_000, 8 * 60_000, 15 * 60_000];
const STUCK_MS = 15 * 60_000;
/** A node may be this many blocks behind; further back it does not know its own block (see effective stake time). */
const MAX_NODE_LAG = 1000n;
/**
 * A transaction counts as replaced only if it still looks so this long after the first time: a node behind a
 * load balancer that lags a few blocks can show the nonce as used but not yet know the receipt. Sending the
 * step again in that moment would run it twice (a second swap).
 */
const DROPPED_CONFIRM_MS = 60_000;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const HEARTBEAT_MS = 10 * 60_000;
/** A dollar price that cannot be read now stays on the card this long (as last read). */
const LAST_PRICE_MS = HOUR_MS;
/** After a transaction of the bot a node may still show the position before it: no look for foreign changes that long. */
const OWN_TX_SETTLE_MS = 90_000;
/**
 * Swaps smaller than this share of the position value are skipped (the rest stays in the wallet). For a compound or
 * top-up the value of the position it adds to counts too, as long as most of the budget fits without the swap.
 */
const DUST_FRACTION = 0.001;
/**
 * What does not fit into a new position (the ratio changes with every bit the price moves, a lot in narrow
 * ranges) is swapped and paid in again while it is at least this share of the value, up to MAX_TOP_UPS rounds.
 */
const TOP_UP_SHARE = 0.003;
/** Share of the budget a new position must take at the price after the swap to the ratio; below, the swap is cut. */
const MIN_RANGE_SHARE = 0.9;
const MAX_TOP_UPS = 4;
/** Leftovers in the wallet of at least this share of the value go into the position without waiting. */
const LEFTOVER_SHARE = 0.03;
/** A try to pay in the leftovers that could not take them all is not repeated before this pause. */
const LEFTOVER_RETRY_MS = HOUR_MS;
/** Rough gas of a swap and an increase, to see whether a top-up is worth it. */
const TOP_UP_GAS = 600_000n;
/** Gas of the swap of an exit (with its approval), to weigh it against the value of what it swaps. */
const EXIT_SWAP_GAS = 300_000n;
/**
 * An exit swaps in the position's own pool only while that gives at most this much less than the price of the pool
 * (fee and price impact, percent): a thin pool would sell far below the price, the token then stays in the wallet.
 */
const EXIT_MAX_IMPACT_PERCENT = 5;
/** The same where no protection asked for it: by hand, and for two coins that stand for currencies. */
const EXIT_HAND_IMPACT_PERCENT = 3;
const EXIT_STEADY_IMPACT_PERCENT = 1;
/** Most a reward may lose against what it is worth when it is swapped (percent); else it stays in the wallet for now. */
const REWARD_MAX_LOSS_PERCENT = 3;
/** Rough gas of a compound, to see whether the fees or rewards are worth it. */
const COMPOUND_GAS_UNSTAKED = 900_000n;
const COMPOUND_GAS_STAKED = 2_200_000n;
/** "Automatisch (nach Gas)": prices and gas are looked at this often. */
const COMPOUND_AUTO_LOOK_MS = 5 * 60_000;
/**
 * Pools with a gauge settle emissions once per block (on stake, unstake and swaps that cross a tick) and relay
 * a report to the gauge tape with a 200k gas cap. An estimate made in a block in which the pool has already
 * settled misses that path, so these transactions get extra gas. Unused gas is not charged.
 */
const GAUGE_SETTLE_GAS = 300_000n;
const SETTLING_KINDS: ReadonlySet<TxKind> = new Set(['unstake', 'swap', 'swapReward', 'stake']);
/** Position NFTs looked at when searching the wallet for the position (newest first). */
const DISCOVERY_LIMIT = 200;

export const STEP_NAMES: Record<Step, string> = {
  unstake: 'aus dem Gauge holen',
  withdraw: 'Liquidität abziehen',
  collect: 'Gebühren einsammeln',
  swapReward: 'Rewards tauschen',
  swap: 'tauschen',
  mint: 'neue Position anlegen',
  increase: 'in die Position einzahlen',
  stake: 'Position staken',
  claim: 'Erträge abholen',
};

/** Wording of hints that tell the user where to change something. */
const HINTS = {
  cli: {
    observeMode: 'TESTMODUS',
    otherPosition: 'Trage eine andere POSITION_ID ein.',
    newPosition: 'Trage eine neue POSITION_ID ein, wenn der Bot weitermachen soll.',
    goLive: 'Mit TESTMODUS=nein in der .env führt der Bot das wirklich aus.',
    paused: 'Nach dem Beheben der Ursache neu starten.',
    resume: 'Behebe die Ursache und starte den Bot neu, er macht an derselben Stelle weiter.',
    widerRange: 'wähle eine größere RANGE_BREITE_PROZENT',
    dailyLimit: 'MAX_REBALANCES_PRO_TAG',
    openInObserveMode: 'Im TESTMODUS wird er nicht fortgesetzt.',
    goOnNow: 'Ein Neustart des Bots macht sofort weiter.',
    anyPrice: 'Trotzdem neu aufstellen geht nur in der App.',
    takePrice: 'Willst du nicht warten, beende den Bot: Die Tokens gehören dir, du kannst sie selbst anlegen.',
    sendGas: 'Sende etwas davon an die Wallet des Bots',
  },
  app: {
    observeMode: 'Nur beobachten',
    otherPosition: 'Füge in der App eine andere Position hinzu.',
    newPosition: 'Füge die neue Position in der App hinzu, wenn der Bot weitermachen soll.',
    goLive: 'Im Modus „Automatisch“ führt der Bot das wirklich aus.',
    paused: 'Nach dem Beheben der Ursache in der App auf „Fortsetzen“ tippen.',
    resume: 'Behebe die Ursache und tippe in der App auf „Fortsetzen“, der Bot macht an derselben Stelle weiter.',
    widerRange: 'stelle eine breitere Range ein',
    dailyLimit: '„Höchstens Rebalances in 24 h“ unter Optionen → Bot und Telegram',
    openInObserveMode: 'Er läuft nur im Modus „Automatisch“ weiter.',
    goOnNow: '„Jetzt weiter“ an der Position macht sofort weiter.',
    anyPrice: 'Soll er es trotzdem tun, tippe an der Position auf „Neu aufstellen“.',
    takePrice: '„Jetzt weiter“ an der Position nimmt den Preis, wie er ist.',
    sendGas: 'Bring etwas davon in dein Wallet (Reiter Swap → Bridge; ein Gas-Wächter im Reiter Bots kauft es künftig von selbst nach)',
  },
} as const;

export interface RebalancerOptions {
  /** Single status check: shows the plan at once instead of waiting WARTEZEIT_SEKUNDEN. */
  oneShot?: boolean;
  /** Where the user changes settings (command line or app); only changes the wording of hints. */
  ui?: 'cli' | 'app';
  /**
   * Fables: GET of a JSON file (the proofs of the emission stream, the same file for every wallet). Without it the bot
   * cannot claim FABLES (they stay claimable on fables.fi).
   */
  fetchJson?: FetchJson;
  /** Fables: where the proofs come from (the web app reaches only the copy on GitHub). Default: fables-proofs, then the copy. */
  fablesSources?: readonly StreamSource[];
  /**
   * Nest and Alandale: GET with status and body (the server's signed claim of the wallet's NEST or LUTE, and Nest's
   * reports of the bot's liquidity transactions). Without it the bot cannot claim them (they stay claimable on the
   * DEX's site).
   */
  apiGet?: ApiGet;
  /**
   * True in the web app: apiGet reaches only servers that allow other sites (CORS); Alandale's does not, its LUTE stay
   * claimable on app.alandale.xyz there.
   */
  inBrowser?: boolean;
  /** The wrapped gas coin of a test chain (PriceOracle.useWrappedGas). */
  wrappedGas?: string;
  /**
   * Aggregators (KyberSwap, Velora) that may swap the reward token when they bring clearly more than the DEX's own
   * pool, or when the DEX has no pool from the reward token to the pair (e.g. NOVA, whose liquidity is in Supernova's
   * basic pools). Without them the rewards are swapped only in the DEX's own pools, as before.
   */
  aggregators?: readonly SwapAggregator[];
  /**
   * Tokens a reward may be swapped over when the DEX has no pool from it to the pair (two swaps in its own pools).
   * Default: the wrapped gas coin and the dollar stablecoins of the chain (tests name their own).
   */
  rewardHubs?: readonly string[];
  /**
   * Annual volatility of the price of token0 in token1, by their symbols (the app: Hyperliquid's hourly candles of a
   * week, src/app/pair-volatility.ts): the range optimizer (Config.autoRange) needs it; undefined: unknown.
   */
  volatility?: (symbol0: string, symbol1: string) => Promise<number | undefined>;
  /** Asked right before an automatic rebalance: a protection of the position has reached its limit (it closes it instead). */
  guarded?: () => boolean;
}

export { AUTO_RANGE_WIDTHS };

/**
 * A reward is swapped over a hub token (two swaps) only when there is no direct pool to the pair or the way over the
 * hub brings this much more (the second swap costs gas and a second pool fee).
 */
export const REWARD_HUB_EDGE = 0.05;

/**
 * An aggregator swaps the reward token only if it brings this much more than the DEX's own pool (its transaction costs
 * more gas, and a direct pool is the simpler way).
 */
export const AGGREGATOR_REWARD_EDGE = 0.01;

/**
 * An aggregator's offer for the reward did not go through (a market maker took his price back, its server fell silent):
 * the DEX's own pools take the reward if they pay at most this much less. Else the aggregators are asked anew, up to
 * REWARD_OFFERS times in a row; then the reward stays in the wallet and the operation goes on, whose money lies idle.
 */
export const REWARD_OWN_LOSS = 0.05;
export const REWARD_OFFERS = 3;

/**
 * The swap into the new range's ratio goes over an aggregator (all pools of the chain, market makers) instead of the
 * position's own pool when it brings more. Measured with live quotes for 500 and 5,000 $ (22.12.2026): cbBTC/USDC on
 * Base +0.07 and +0.45 %, WETH/USDC on Base +0.04 and +0.23 %, WBTC/USDC on Polygon +0.13 and +0.40 %; nothing in
 * pools that are the pair's best market. A narrow range swaps half the position several times a day.
 */
export const SWAP_ROUTE_EDGE = 0.0001;
/** Without prices in dollars the gas is unknown: only for clearly more. */
const SWAP_ROUTE_EDGE_BLIND = 0.002;
/** What it brings must be worth this many times the gas it needs beyond a swap in one pool. */
const SWAP_ROUTE_GAS_FACTOR = 1.5;
/** Gas of a swap in the own pool. */
const POOL_SWAP_GAS = 160_000n;
/** A rebalance does not wait longer than this for the aggregators' offers. */
const SWAP_ROUTE_TIMEOUT_MS = 6_000;

type PlannedSwap = Pick<SwapDecision, 'zeroForOne' | 'amountIn'>;

/** An aggregator's offer for the pair's tokens that beats the own pool. */
interface PairRoute {
  aggregator: SwapAggregator;
  route: AggregatorRoute;
  zeroForOne: boolean;
  amountIn: bigint;
  /** What it brings more than the own pool (0.01 = 1 %). */
  gain: number;
}

/** Whether an offer that brings the share `gain` more is taken: `worth` is what it brings and its extra gas (dollars). */
export function routeWorthIt(gain: number, worth: { value: number; gas: number } | undefined): boolean {
  return worth ? gain >= SWAP_ROUTE_EDGE && worth.value > worth.gas * SWAP_ROUTE_GAS_FACTOR : gain >= SWAP_ROUTE_EDGE_BLIND;
}

/** A way of an aggregator for the reward token. */
interface RewardAggregatorRoute {
  aggregator: SwapAggregator;
  route: AggregatorRoute;
  tokenOut: TokenInfo;
  /** The DEX's own pools pay nearly as much (REWARD_OWN_LOSS): they do it where this offer does not go through. */
  ownDoes: boolean;
}

/** A range with its bounds as human prices (token1 per token0). */
export interface RangeView {
  tickLower: number;
  tickUpper: number;
  priceLower: number;
  priceUpper: number;
  /** (upper price / lower price − 1) × 100 */
  widthPercent: number;
}

/** Range presets the app shows with their APR (like aero.xyz). */
export const APR_PRESETS = [0.5, 1.5, 3.5];

export interface AprRange extends RangeView {
  below: number;
  above: number;
  aero?: number;
  fees?: number;
  /** Where the range comes from: preset, the start position, the manual setting or a value typed in the app. */
  source: 'vorschlag' | 'start' | 'manuell' | 'eingabe';
}

/** APR of the position and of possible ranges for the next rebalance. */
export interface AprView {
  updatedAt: number;
  rewardSymbol: string;
  /** What the position earns now: AERO if staked, fees if not, nothing out of range. */
  current: Apr & { earning: 'aero' | 'gebuehren' | 'nichts'; perDayUsd?: number; valueUsd?: number };
  ranges: AprRange[];
  /** Value the range figures are computed for (the position, or 1000 $ for an empty one). */
  referenceUsd?: number;
  /** Length of the measuring window of emissions and fees in hours. */
  windowHours?: number;
  /** The DEX has no gauges (Uniswap): only fees, no staking. */
  feesOnly?: boolean;
  /** No dollar price of the tokens: the APR is unknown, not 0. */
  noPrice?: boolean;
  notes: string[];
}

/** What the app shows about a position. Amounts and prices in human units. */
export interface PositionView {
  /** The APR could not be read, and there is no older one. */
  aprError?: string;
  tokenId: string;
  pool: string;
  token0: string;
  token1: string;
  /** Addresses of the two tokens and of the reward token (for the wallet's balance list). */
  tokenAddresses?: string[];
  tickSpacing: number;
  price: number;
  range: RangeView;
  inRange: boolean;
  empty: boolean;
  /** In this wallet or staked in the gauge for it; false: sent to another address (or staked for another one). */
  inWallet: boolean;
  staked: boolean;
  hasGauge: boolean;
  /** Fee tier of a Uniswap pool (millionths, 500 = 0.05 %); unset for Aero (its fees change). */
  feeTier?: number;
  /** The fee changes (Algebra): feeTier is the current one. */
  dynamicFee?: boolean;
  /** Uniswap V4 pool with a hook: what a swap there costs now and what of it the hook keeps. */
  hookFee?: HookFee;
  /** What the swaps of the last rebalances cost (share), once there was one. */
  swapShare?: number;
  /** The gauge pays the position itself, without staking (Pharaoh): open fees and rewards both count. */
  positionRewards?: boolean;
  /**
   * Staked means farmed (Algebra farming: Blackhole, Thena): the position stays in the wallet and keeps its fees
   * (usually none: the voters get them), the farm pays its reward token. Unfarmed it earns nothing on most pools.
   */
  farming?: boolean;
  /** Thena, KittenSwap: the position lies in the pair's fee pool (the fees are the liquidity's, no farm). */
  feePool?: boolean;
  amount0: number;
  amount1: number;
  /** Trading fees not collected yet (unstaked positions). */
  fees0: number;
  fees1: number;
  /** Value of position and open fees in token1. */
  value: number;
  /** Rewards the gauge would pay out now (staked positions only). */
  rewards?: number;
  /**
   * Rewards earned since staking that the gauge holds back until the end of its minimum stake time (earned() leaves
   * them out until then). Unstaking earlier forfeits them; unset outside the minimum stake time.
   */
  rewardsLocked?: number;
  /** Fees or rewards could not be read this time (RPC hiccup): unknown, not zero. */
  earningsUnknown?: boolean;
  rewardSymbol?: string;
  /**
   * Fables: `rewards` are those of an earlier settlement (no proofs file of the latest roots came): the least the wallet
   * earned, not claimable until a newer file comes.
   */
  rewardsAtLeast?: boolean;
  /** Fables: settlement the rewards are for (ms). */
  rewardsAsOf?: number;
  /** Why the rewards cannot be read (shown instead of a number). */
  rewardsNote?: string;
  start?: RangeView & { percent: number };
  /** Range the next rebalance would use at the current price. */
  next: RangeView & { manual: boolean; below: number; above: number };
  /** End of the minimum stake time; unstaking earlier forfeits the rewards. */
  penaltyEndBlock?: string;
  /** About when that block comes (ms), from the time of the blocks since staking. */
  penaltyEndAt?: number;
  /** Leftovers of the bot in the wallet (what did not fit into the position yet). */
  leftover0: number;
  leftover1: number;
  /** Dollar prices used for totalValue (unset without a dollar price). */
  usd0?: number;
  usd1?: number;
  rewardUsd?: number;
  /** Value of position, open fees, rewards and leftovers in the unit of the profit and loss. */
  totalValue?: number;
  unit?: string;
  pnl?: PnlValue[];
  apr?: AprView;
  updatedAt: number;
}

/** What an operation of the bot does (an increase is a compound that pays tokens of the wallet in as well). */
export type OperationKind = 'rebalance' | 'compound' | 'exit' | 'increase' | 'decrease' | 'claim';

export interface BotStatus {
  tokenId?: string;
  /** Last reading of the position; unset until the position the bot manages now was read. */
  position?: PositionView;
  /** "WETH/USDC": the pool's tokens (they stay the same across rebalances). */
  pair?: string;
  /** The tokens as last read, also in an earlier run of the app. */
  known?: KnownPair;
  outOfRangeSince?: number;
  /** Why the bot leaves a position outside its range for now: the price of its pool is not the market's, or nobody can say. */
  priceDoubt?: string;
  /** Why it leaves it there although the price is fine: the swap of the rebalance costs too much now (src/swap-guard.ts). */
  swapDoubt?: string;
  rebalance?: {
    kind: OperationKind;
    /** A compound started by the stake switch, with its target. */
    staking?: 'staken' | 'entstaken';
    step: Step;
    stepName: string;
    startedAt: number;
    manual: boolean;
    pendingTx?: string;
    retryAt?: number;
    /** Why it waits until retryAt ("zu wenig ETH für Gas", "5 Fehler beim Schritt …"). */
    retryReason?: string;
    /** It waits for the chain's gas coin: the user sends some (or a gas bot buys it). */
    gasShort?: { symbol: string; chain: string };
  };
  paused?: string;
  manualRequested: boolean;
  /** Stake switch asked for in the app and not started yet: true = stake, false = unstake. */
  stakeRequested?: boolean;
  /** Exit asked for and not started yet, or running. */
  exitRequested?: boolean;
  /**
   * Increase, decrease or claim asked for in the app and not started yet; `note` says what it waits for (the end of
   * the minimum stake time, say).
   */
  request?: { kind: 'increase' | 'decrease' | 'claim'; note?: string };
  /** The bot closed the position (exit): it is empty and leaves the app; `paid`: what it brought to the wallet. */
  exited?: { at: number; reason?: string; paid?: PaidToken[] };
  compound: {
    hours: number;
    last?: number;
    next?: number;
    requested: boolean;
    /** "Automatisch (nach Gas)": the earnings it waits for and those open now (dollars, at the last look). */
    auto?: boolean;
    targetUsd?: number;
    earnedUsd?: number;
  };
  leftover0?: number;
  leftover1?: number;
  gasEth?: number;
  /** Value samples for profit and loss (read only). */
  stats?: Readonly<Stats>;
  /** Profit or loss since the record began, across all rebalances; also while the position cannot be valued (`asOf`). */
  result?: PositionResult;
  history: {
    kind: OperationKind;
    at: number;
    oldTokenId: string;
    newTokenId: string;
    priceLower?: number;
    priceUpper?: number;
    manual: boolean;
    staking?: 'gestaked' | 'entstaked';
    /** Opened anew outside this app (another device, the DEX's page). */
    elsewhere?: boolean;
  }[];
}

/** The last things done with a position, newest first; `price`: the price at a tick, where the tokens are known. */
export function historyView(history: readonly HistoryEntry[], price: (tick: number) => number | undefined = () => undefined): BotStatus['history'] {
  return history
    .slice(-30)
    .reverse()
    .map((entry) => ({
      kind: entry.kind ?? 'rebalance',
      at: entry.at,
      oldTokenId: entry.oldTokenId,
      newTokenId: entry.newTokenId,
      priceLower: entry.priceLower ?? price(entry.tickLower),
      priceUpper: entry.priceUpper ?? price(entry.tickUpper),
      manual: entry.manual ?? false,
      staking: entry.staking,
      ...(entry.elsewhere ? { elsewhere: true } : {}),
    }));
}

interface TokenInfo {
  address: string;
  symbol: string;
  decimals: number;
}

interface PoolMeta {
  address: string;
  token0: TokenInfo;
  token1: TokenInfo;
  tickSpacing: number;
  /** Key of the pool at the factory and the router: tick spacing (Aero) or fee (Uniswap V3). */
  key: number;
  /** Uniswap V4: the pool's key (`address` is its id; a native coin is token0 as its wrapped token). */
  v4?: PoolKey;
}

interface PoolView {
  sqrtPriceX96: bigint;
  tick: number;
  fee: number;
}

/** Rates of a pool with Algebra farming: the farm in place of the gauge. */
interface FarmPoolRates extends PoolRates {
  /** The pool has no active farm. */
  noFarm?: boolean;
  /** The farm pays nothing now (no rate, or nothing left to pay). */
  farmEmpty?: boolean;
  /** Symbol of a bonus token the farm pays besides; `bonusCounted`: its value is in the APR (as the reward token). */
  bonus?: string;
  bonusCounted?: boolean;
  /** The pool gives all swap fees to the voters: the fees of a position are 0, farmed or not. */
  feesToVoters?: boolean;
}

interface PositionData {
  tokenId: bigint;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  tokensOwed0: bigint;
  tokensOwed1: bigint;
  pool: string;
  gauge: string;
  owner: string;
  staked: boolean;
  /** In this wallet, or staked in the gauge for this wallet (not for another one it was sent to). */
  mine: boolean;
}

/** The position manager does not know the position (any more): never minted here, or burned on aero.xyz. */
export class PositionGoneError extends ConfigError {
  constructor(
    message: string,
    readonly tokenId: string,
    /** What became of an open operation that needed the position (it ended, its tokens are in the wallet). */
    readonly note?: string,
  ) {
    super(note ? `${message} ${note}` : message);
  }
}

/** The position belongs to another wallet (sent away, or staked for another address). */
export class NotInWalletError extends ConfigError {
  constructor(
    message: string,
    readonly tokenId: string,
  ) {
    super(message);
  }
}

interface SwapDecision {
  zeroForOne: boolean;
  amountIn: bigint;
  /** Quoted output; undefined if the quoter was not available. */
  amountOut?: bigint;
  /** Price of the pool after the swap, by the quote (undefined without one). */
  sqrtPriceX96After?: bigint;
}

export class Rebalancer {
  private state: BotState = emptyState();
  private readonly npm: Contract;
  private readonly router: Contract;
  private readonly quoter: Contract;
  private factory?: Contract;
  private oracle?: PriceOracle;
  /** The dollar prices last read of the position's tokens, by address (see LAST_PRICE_MS). */
  private readonly lastPrices = new Map<string, { usd: number; at: number }>();
  /** The market's price of tokens the DEX's own pools do not price (DexScreener); undefined without a way to ask it. */
  private readonly market?: MarketPrice;
  private aprReader?: GaugeRatesReader;
  private feeReader?: FeeGrowthReader;
  private keyList?: number[];
  /** Pharaoh: the gauge of a pool that pays its positions (ZeroAddress: none), asked once per pool. */
  private rewardGauges = new Map<string, Promise<string>>();
  /**
   * Algebra Integral (Blackhole, Thena): staking is farming, the position stays in the wallet. Set at the start when
   * the position manager has a farming center.
   */
  private farming?: AlgebraFarming;
  /**
   * PancakeSwap V3: the MasterChef V3 of the chain (CAKE farms). A farmed position's NFT lies in it, like in Aero's
   * gauges, but it keeps earning fees and has no minimum stake time. Unset where the chain has none.
   */
  private chef?: MasterChef;
  /** Hybra: its gauges answer earned() only to the depositor and pay rHYBR, redeemed for HYBR (src/hybra.ts). */
  private hybra?: HybraGauges;
  /** Farm key of each position found farmed (fixed while it stays in that farm). */
  private readonly farmedKeys = new Map<bigint, IncentiveKey>();
  private readonly dex: DexAdapter;
  /** Uniswap V4: its contracts and calls (positions, pools and swaps work differently from the V3-style DEXes). */
  private readonly v4?: UniswapV4;
  /**
   * Fables: the ledgers of its hooks (a position is a range of a pool, its id the range id; pools, quotes and swaps go
   * through `v4`) and the emission stream (FABLES for the whole wallet, claimed with a proof of fables.fi's file).
   */
  private readonly fables?: FablesLedger;
  private readonly fablesStream?: FablesStream;
  /**
   * Nest: NEST for the whole wallet, counted by Nest's server and paid by its rewarder against the server's signature
   * (src/nest.ts). `nestWallet` marks the DEX, `nest` the way to the server (missing where it cannot be reached).
   */
  private readonly nestWallet: boolean;
  /** The web app (servers without CORS are out of reach). */
  private readonly inBrowser: boolean;
  private readonly wrappedGas?: string;
  private readonly nest?: NestRewards;
  private readonly tokens = new Map<string, TokenInfo>();
  private readonly pendingTokens = new Map<string, Promise<TokenInfo>>();
  private readonly pools = new Map<string, PoolMeta>();
  /** Gauge each position was last found staked in: its stake check goes out with the first reads. */
  private readonly positionGauges = new Map<bigint, string>();
  /** Factory of each gauge (fixed for a gauge). */
  private readonly gaugeFactories = new Map<string, Promise<string>>();
  private readonly gaugeVoters = new Map<string, Promise<string>>();
  /** Timestamps of blocks (stake times for the minimum stake time). */
  private readonly blockTimes = new Map<string, Promise<number>>();
  /** Highest block number read: a minimum stake time that ended before it has ended for good. */
  private knownBlock = 0n;
  /** Pool of each position read (fixed for a position). */
  private readonly positionPools = new Map<bigint, string>();
  private failures = 0;
  /** Tries in a row that failed for lack of an answer from the network (they never stop the bot). */
  private noAnswer = 0;
  private paused?: string;
  private previewShown = false;
  private compoundPreviewShown = false;
  private limitNotified = false;
  private quoterWarned = false;
  private lastHeartbeat = 0;
  /** When a repeated message was last logged, by key (messages with changing numbers keep one key). */
  private throttled = new Map<string, number>();
  private manualRequested = false;
  private compoundRequested = false;
  /** "Automatisch (nach Gas)": the last look at the earnings and the point they wait for (dollars). */
  private compoundLook?: { at: number; targetUsd?: number; earnedUsd?: number; nextAt?: number };
  /** Last compound started to pay in leftovers of the wallet (see leftoversDue). */
  private lastLeftoverTry = 0;
  /** Stake switch from the app: true = into the gauge (rewards), false = out of it (fees). */
  private stakeRequested?: boolean;
  /**
   * Exit asked for in the app: `to` is the pool's token the other one is swapped into (none: both stay), `zapTo` a
   * token outside the pool the app swaps everything into afterwards (see Payout).
   */
  private exitRequested?: { to?: string; reason?: string; zapTo?: string };
  /** Increase asked for in the app: tokens of the wallet to pay in (raw units); `now`: even in the minimum stake time. */
  private increaseRequested?: { amount0: bigint; amount1: bigint; now: boolean };
  /** Decrease asked for in the app (see requestDecrease). */
  private decreaseRequested?: { share: number; to?: string; zapTo?: string; now: boolean };
  /** Claim asked for in the app (see requestClaim). */
  private claimRequested?: { zapTo?: string };
  /** What a waiting increase, decrease or claim waits for (shown in the app). */
  private requestNote?: string;
  /** An automatic rebalance waits until then: a protection of the position is about to decide whether it closes it. */
  private holdUntil?: number;
  private readonly guarded?: () => boolean;
  private view?: PositionView;
  /** Value read last while the position held liquidity (samples are kept only once an hour). */
  private lastValue?: Stats['samples'][number];
  /** When the bot's last transaction on the position was mined. */
  private ownTxAt = 0;
  private readonly gasRecorded = new Set<string>();
  private readonly oneShot: boolean;
  private readonly hints: (typeof HINTS)['cli' | 'app'];
  private readonly aggregators: readonly SwapAggregator[];
  private readonly rewardHubs?: readonly string[];
  private readonly volatility?: (symbol0: string, symbol1: string) => Promise<number | undefined>;

  constructor(
    private readonly cfg: Config,
    private readonly chain: Chain,
    private readonly store: StateStore,
    private readonly out: Notifier,
    private readonly account: string,
    options: RebalancerOptions = {},
  ) {
    this.oneShot = options.oneShot ?? false;
    this.hints = HINTS[options.ui ?? 'cli'];
    this.aggregators = (options.aggregators ?? []).filter((aggregator) => aggregator.supports(chain.chainId.toString()));
    this.rewardHubs = options.rewardHubs?.map((address) => getAddress(address));
    this.volatility = options.volatility;
    this.guarded = options.guarded;
    const adapter = dexAdapter(cfg.dex);
    // a DEX that pays rewards to the positions on some chains only (Ramses V3: on HyperEVM, not on Robinhood Chain)
    this.dex =
      adapter.positionRewards && !(cfg.rewardToken ?? dexContracts(adapter.id, chain.chainId.toString())?.rewardToken)
        ? { ...adapter, positionRewards: undefined }
        : adapter;
    if (cfg.dex === 'uniswap-v4' || cfg.dex === 'fables') {
      this.v4 = new UniswapV4(
        { positionManager: cfg.positionManager, stateView: cfg.stateView ?? '', quoter: cfg.quoter, swapRouter: cfg.swapRouter },
        chain.provider,
      );
    }
    if (cfg.dex === 'fables') {
      this.fables = new FablesLedger(chain.provider);
      if (options.fetchJson) this.fablesStream = new FablesStream(chain.provider, options.fetchJson, undefined, undefined, options.fablesSources);
    }
    this.nestWallet = dexInfo(cfg.dex).walletRewards === true && (cfg.rewardToken ?? dexContracts(adapter.id, chain.chainId.toString())?.rewardToken) !== undefined;
    const server = rewardServer(adapter.id);
    if (this.nestWallet && server && options.apiGet && (server.cors || !options.inBrowser)) {
      this.nest = new NestRewards(chain.provider, options.apiGet, Date.now, server);
    }
    this.inBrowser = options.inBrowser === true;
    this.wrappedGas = options.wrappedGas;
    this.market = options.apiGet && marketPrices(options.apiGet).on(chain.chainId.toString());
    this.npm = new Contract(cfg.positionManager, this.dex.positionManagerAbi, chain.provider);
    this.router = new Contract(cfg.swapRouter, this.dex.routerAbi, chain.provider);
    this.quoter = new Contract(cfg.quoter, this.dex.quoterAbi, chain.provider);
  }

  async init(): Promise<void> {
    const provider = this.chain.provider;
    if (this.v4) {
      const problem = await this.v4.init(this.knownContracts ? this.chain.chainName : undefined);
      if (problem) throw new ConfigError(problem);
      this.oracle = await this.v4Oracle();
      this.feeReader = new FeeGrowthReader(provider, undefined, (poolId, blockTag) => this.v4!.feeGrowth(poolId, blockTag));
    } else {
      await this.initV3();
    }
    if (this.cfg.testChain) this.oracle?.useNames();
    if (this.wrappedGas) this.oracle?.useWrappedGas(this.wrappedGas);
    await this.initState();
  }

  /** The position manager is the one the app names for the DEX on this chain, and this is that chain (not a test's). */
  private get knownContracts(): boolean {
    return !this.cfg.testChain && this.cfg.rewardToken === undefined && isOwnManager(this.dex.id, this.chain.chainId.toString(), this.cfg.positionManager);
  }

  /** Aero, Uniswap V3 and their forks: position manager and router of one factory, prices from that factory. */
  private async initV3(): Promise<void> {
    const provider = this.chain.provider;
    // all three at once; the answers are looked at in the old order (no position manager comes first)
    const [code, npmFactory, routerFactory] = await Promise.allSettled([
      provider.getCode(this.cfg.positionManager),
      factoryOf(this.dex, this.cfg.positionManager, provider),
      factoryOf(this.dex, this.cfg.swapRouter, provider),
    ]);
    if (code.status === 'rejected') throw code.reason;
    if (code.value === '0x') {
      if (this.knownContracts) throw contractNotYet(this.chain.chainName, `den ${this.dex.name}-Position-Manager`);
      throw new ConfigError(
        `Auf ${this.chain.chainName} gibt es unter ${this.cfg.positionManager} keinen ${this.dex.name}-Position-Manager. Stimmt die RPC-URL?`,
      );
    }
    if (npmFactory.status === 'rejected') throw npmFactory.reason;
    const factoryAddress = getAddress(npmFactory.value);
    if (routerFactory.status === 'rejected') throw routerFactory.reason;
    if (getAddress(routerFactory.value) !== factoryAddress) {
      throw new ConfigError('Router und Position-Manager gehören zu verschiedenen Factories. Prüfe ROUTER_ADRESSE.');
    }
    this.factory = new Contract(factoryAddress, this.dex.factoryAbi, provider);
    this.oracle = new PriceOracle(
      provider,
      undefined,
      this.chain.chainId,
      undefined,
      [{ factory: this.factory, keys: (factory) => this.dex.keys(factory), dex: this.dex }],
      this.market,
    );
    if (farmingDex(this.dex.id)) {
      const contracts = dexContracts(this.dex.id, this.chain.chainId.toString());
      this.farming = await AlgebraFarming.connect(this.cfg.positionManager, provider, {
        reward: this.cfg.rewardToken ?? contracts?.rewardToken,
        bonus: contracts?.bonusRewardToken,
      });
    }
    if (this.dex.masterChef) {
      this.chef = await this.connectChef(provider);
      if (this.chef) this.aprReader = new ChefRatesReader(this.chef, provider);
    }
    if (this.aprReader) {
      // the MasterChef's reader, set above
    } else if (this.dex.gauges) {
      if (this.dex.hybraGauges) this.hybra = new HybraGauges(provider);
      this.aprReader = this.dex.classicGauges ? new ClassicGaugeReader(provider, undefined, this.hybra) : new AprReader(provider, factoryAddress);
    }
    else {
      const dex = this.dex;
      this.feeReader = new FeeGrowthReader(provider, undefined, (address, blockTag) => {
        const pool = dex.pool(address, provider);
        const at = { blockTag };
        return Promise.all([pool.liquidity(at), pool.feeGrowthGlobal0X128(at), pool.feeGrowthGlobal1X128(at)]);
      });
    }
  }

  /**
   * PancakeSwap V3: the chain's MasterChef, if it farms for this position manager. A chain without one (a test chain)
   * leaves the positions unfarmed; a node that does not answer is an ordinary error (the start is tried again).
   */
  private async connectChef(provider: Provider): Promise<MasterChef | undefined> {
    const chainId = this.chain.chainId.toString();
    const address = dexContracts(this.dex.id, chainId)?.masterChef;
    if (!address) return undefined;
    try {
      if ((await provider.getCode(address)) === '0x') {
        if (this.knownContracts) throw contractNotYet(this.chain.chainName, `den MasterChef von ${this.dex.name}`);
        return undefined;
      }
      return await MasterChef.connect(chainId, this.cfg.positionManager, provider, address);
    } catch (error) {
      if (isNoAnswer(error)) throw error;
      return undefined;
    }
  }

  /**
   * The gauge of a pool (ZeroAddress: none). PancakeSwap V3: the MasterChef while the pool's farm pays CAKE (its
   * allocation points are kept a few minutes), none without a MasterChef on the chain.
   */
  private async gaugeOf(pool: string): Promise<string> {
    if (this.chef) return (await this.chef.active(pool)) ? this.chef.address : ZeroAddress;
    if (this.dex.masterChef) return ZeroAddress;
    return this.dex.gaugeOf(pool, this.chain.provider);
  }

  /**
   * The contract that changes a position held by `holder`: the position manager, or the MasterChef that farms it (it
   * has the position manager's increaseLiquidity, decreaseLiquidity, collect and multicall for the position's user).
   */
  private managerFor(holder: string | undefined): { address: string; contract: Contract; name: string } {
    if (this.chef && holder === this.chef.address) return { address: this.chef.address, contract: this.chef.asPositionManager(), name: 'MasterChef' };
    return { address: this.cfg.positionManager, contract: this.npm, name: 'Position-Manager' };
  }

  /** Wording: Algebra's farms and the MasterChef are "Farm", Aero's gauges "Gauge". */
  private get farms(): boolean {
    return this.farming !== undefined || this.chef !== undefined;
  }

  /**
   * Prices for a Uniswap V4 position: its own hook-less pools (the native coin stands for WETH), then Uniswap V3 of
   * the chain where there is one.
   */
  private async v4Oracle(): Promise<PriceOracle> {
    const provider = this.chain.provider;
    const sources: PriceSource[] = [{ v4: { stateView: this.cfg.stateView!, quoter: this.cfg.quoter, weth: this.v4!.weth } }];
    const v3 = dexContracts('uniswap-v3', this.chain.chainId.toString());
    if (v3) {
      try {
        const factory = getAddress(await new Contract(v3.positionManager, UNISWAP_POSITION_MANAGER_ABI, provider).factory());
        sources.push({ factory: new Contract(factory, UNISWAP_FACTORY_ABI, provider), keys: (f) => UNISWAP_V3_ADAPTER.keys(f) });
      } catch (error) {
        if (isNoAnswer(error)) throw error;
      }
    }
    return new PriceOracle(provider, undefined, this.chain.chainId, undefined, sources, this.market);
  }

  /** The position's own pool prices its tokens too: its fee may be none of the usual ones the oracle looks for. */
  private learnPool(pool: string, meta: PoolMeta): void {
    const [token0, token1] = [meta.token0.address, meta.token1.address];
    if (!this.v4) this.oracle?.learnPool({ address: pool, token0, token1, dex: this.dex });
    else if (this.cfg.stateView) this.oracle?.learnPool({ v4: pool, stateView: this.cfg.stateView, token0, token1 });
  }

  private async initState(): Promise<void> {
    const provider = this.chain.provider;
    const oracle = this.oracle!;
    this.state = this.store.load();
    const chainId = this.chain.chainId.toString();
    const account = getAddress(this.account);
    const otherChain = this.state.chainId !== undefined && this.state.chainId !== chainId;
    const otherWallet = this.state.account !== undefined && this.state.account !== account;
    if (otherChain || otherWallet) {
      if (this.state.rebalance) {
        throw new ConfigError(
          `Hier ist noch ein Rebalance offen, der zu ${otherChain ? `Chain ${this.state.chainId}` : `Wallet ${this.state.account}`} gehört. ` +
            `Er kann nur dort fertig laufen: wechsle zurück zu ${otherChain ? 'diesem Netzwerk' : 'dieser Wallet'}.`,
        );
      }
      // another wallet or chain: nothing of the old state applies (position, leftovers, profit and loss)
      this.state = emptyState();
    }
    const configured = this.cfg.positionId?.toString();
    if (configured && configured !== this.state.configuredPositionId) {
      if (this.state.rebalance) {
        throw new ConfigError(
          `In ${this.cfg.stateFile} ist noch ein Rebalance von Position #${this.idText(this.state.rebalance.oldTokenId)} offen. ` +
            `Setze POSITION_ID wieder auf ${this.state.configuredPositionId ?? '(leer)'} und lass ihn fertig laufen.`,
        );
      }
      this.state = { ...emptyState(), configuredPositionId: configured, tokenId: configured };
    }
    this.state.chainId = chainId;
    this.state.account = account;
    if (!this.state.tokenId) {
      const found = await this.findPosition();
      this.state.tokenId = found.toString();
      this.out.log(`Position #${this.idText(found)} automatisch gefunden.`);
    }
    let position: PositionData;
    try {
      position = await this.readPosition(BigInt(this.state.tokenId));
    } catch (error) {
      position = this.withoutOldPosition(error);
    }
    if (!this.state.rebalance) await this.assertOwnership(position);
    if (this.state.pool && this.state.pool !== position.pool) {
      this.state.leftover0 = '0';
      this.state.leftover1 = '0';
    }
    this.state.pool = position.pool;
    // during an open rebalance this is still the old position, whose range is intact
    this.state.start ??= {
      tokenId: position.tokenId.toString(),
      tickLower: position.tickLower,
      tickUpper: position.tickUpper,
      at: Date.now(),
    };
    this.state.start.percent ??= symmetricPercent(this.state.start.tickLower, this.state.start.tickUpper);
    this.state.lastCompoundAt ??= Date.now();

    const [meta, pool, balance] = await Promise.all([
      this.poolMeta(position.pool),
      this.readPool(position.pool),
      provider.getBalance(this.account),
    ]);
    oracle.learn([meta.token0, meta.token1]);
    this.learnPool(position.pool, meta);
    if (!this.state.stats) {
      const dollars = (await oracle.usd(meta.token1.address)) !== undefined;
      this.state.stats = emptyStats(dollars ? 'USD' : meta.token1.symbol, Date.now());
    }
    this.save();

    this.out.log(
      `${this.dex.name}-Rebalancer auf ${this.chain.chainName} | Wallet ${this.account} | ` +
        (this.cfg.testMode ? `${this.hints.observeMode}: es werden keine Transaktionen gesendet` : 'LIVE: der Bot handelt selbst'),
    );
    this.out.log(
      `Position #${this.idText(position.tokenId)}: ${meta.token0.symbol}/${meta.token1.symbol}, ` +
        (this.fables
          ? `Fables, dynamische Gebühr, Tick-Spacing ${meta.tickSpacing}, ` +
            (position.staked
              ? 'gestakt (verdient FABLES statt Handelsgebühren)'
              : position.gauge !== ZeroAddress
                ? 'nicht gestakt (verdient Handelsgebühren)'
                : 'das Gauge des Pools verdient gerade nichts')
          : this.dex.gauges
          ? `Tick-Spacing ${meta.tickSpacing}, ${position.staked ? 'im Gauge gestakt' : 'nicht gestakt'}`
          : this.dex.dynamicFee
            ? `dynamische Gebühr (gerade ${formatNumber(pool.fee / 10_000)} %), Tick-Spacing ${meta.tickSpacing}` +
              (this.farming
                ? position.staked
                  ? ', in der Farm (gestakt)'
                  : position.gauge !== ZeroAddress
                    ? ', nicht in der Farm (verdient dann nichts: die Gebühren gehen an die Voter)'
                    : this.dex.feePools && meta.key === FEE_POOL_KEY
                      ? ', Gebühren-Pool ohne Farm (verdient Handelsgebühren)'
                      : ', der Pool hat gerade keine Farm'
                : '')
            : `${meta.v4 && (meta.key & DYNAMIC_FEE_FLAG) !== 0 ? 'Gebühr vom Hook' : `Gebührenstufe ${formatNumber(meta.key / 10_000)} %`}, Tick-Spacing ${meta.tickSpacing}` +
              (this.chef
                ? position.staked
                  ? `, in der ${this.rewardSymbol()}-Farm (gestakt)`
                  : position.gauge !== ZeroAddress
                    ? `, nicht in der ${this.rewardSymbol()}-Farm`
                    : `, der Pool hat gerade keine ${this.rewardSymbol()}-Farm`
                : '')),
    );
    this.out.log(this.describeRange(meta, pool, position.tickLower, position.tickUpper));
    if (meta.v4 && BigInt(meta.v4.hooks) !== 0n && !this.fables) {
      this.out.log(
        hookTakesFromSwaps(meta.v4.hooks)
          ? `Der Pool hat einen Hook (${meta.v4.hooks}), der bei Tauschen etwas nehmen darf, beim Ein- und Auszahlen hat er keine ` +
              `Rechte. Der Bot misst vor jedem Tausch, was er kostet, und tauscht über ${pipsText(MAX_HOOK_SWAP_COST_PIPS)} nicht.`
          : `Der Pool hat einen Hook (${meta.v4.hooks}) ohne Rechte an den Beträgen: er kann Ein- und Auszahlungen oder Tausche ` +
              'nur ablehnen, nicht verändern. Gebühr, Preis und Mindestbeträge prüft der Bot wie immer.',
      );
      const fee = await this.hookFee(meta);
      if (fee) this.out.log(hookFeeLines(fee)[0]!);
    }
    if (meta.v4 && isNativeCurrency(meta.v4.currency0)) {
      this.out.log(
        this.fables
          ? `Der Pool enthält natives ${nativeSymbol(meta.token0.symbol)}: der Bot wandelt dafür ${meta.token0.symbol} um und das ausgezahlte ` +
              `${nativeSymbol(meta.token0.symbol)} gleich wieder in ${meta.token0.symbol}, genau die Beträge des Pools (dein ` +
              `${nativeSymbol(meta.token0.symbol)} für Gas bleibt unberührt).`
          : `Der Pool enthält natives ${nativeSymbol(meta.token0.symbol)}: der Bot zahlt es aus ${meta.token0.symbol} ein und bekommt es als ` +
            `${meta.token0.symbol} zurück (dein ${nativeSymbol(meta.token0.symbol)} für Gas bleibt unberührt).`,
      );
    }
    this.out.log(`Range beim Rebalance: ${this.describeRangeSetting()}`);
    this.out.log(
      this.cfg.compoundAuto
        ? 'Auto-Compound: automatisch, sobald die Erträge den besten Punkt für das Gas erreichen (√(2 × Gas × Wert))'
        : this.cfg.compoundHours > 0
          ? `Auto-Compound: spätestens alle ${formatNumber(this.cfg.compoundHours)} h`
          : 'Auto-Compound: aus',
    );
    this.out.log(`Guthaben für Gas: ${formatUnits(balance, 18)}`);
    await this.buildView(position, meta, pool);
    const apr = this.view?.apr;
    if (apr && (apr.current.aero !== undefined || apr.current.fees !== undefined)) {
      this.out.log(
        `APR jetzt: ${apr.rewardSymbol}-Rewards (${this.farms ? 'in der Farm' : this.dex.positionRewards ? 'an der Position' : 'gestakt'}) ${formatApr(apr.current.aero)}, ` +
          `Handelsgebühren${this.farms || this.dex.positionRewards ? '' : ' (ungestakt)'} ${formatApr(apr.current.fees)}`,
      );
    }
    if (this.state.rebalance) {
      this.out.log(
        (this.state.rebalance.kind === 'exit' ? 'Das unterbrochene Auflösen wird fortgesetzt ' : `Ein unterbrochener ${this.operationName(this.state.rebalance)} wird fortgesetzt `) +
          `(Schritt: ${this.stepName(this.state.rebalance.step)}).`,
      );
    }
  }

  /** One check. Called every PRUEF_INTERVALL_SEKUNDEN. */
  async tick(): Promise<void> {
    if (this.paused) {
      this.heartbeat(`Bot ist angehalten (${this.paused}). ${this.hints.paused}`);
      return;
    }
    if (this.state.rebalance) {
      // what the user (or a protection bot) asked for runs in the observe mode as well
      if (this.cfg.testMode && !this.userOperation(this.state.rebalance)) {
        this.heartbeat(
          `Ein ${this.operationName(this.state.rebalance)} von Position #${this.idText(this.state.rebalance.oldTokenId)} ist offen ` +
            `(Schritt: ${this.stepName(this.state.rebalance.step)}). ${this.hints.openInObserveMode}`,
        );
        return;
      }
      await this.runRebalance();
      return;
    }

    const { position, meta, pool } = await this.observe();
    const manual = this.manualRequested;
    if (!position.mine) {
      // sent to another wallet (and maybe staked there): nothing here is the bot's to move any more
      this.dropRequests(`Position #${this.idText(position.tokenId)} gehört nicht mehr zu diesem Wallet`);
      this.manualRequested = false;
      this.compoundRequested = false;
      this.stakeRequested = undefined;
      this.exitRequested = undefined;
      this.throttledLog(
        `Position #${this.idText(position.tokenId)} gehört nicht mehr zur Wallet ${this.account}. ${this.hints.otherPosition}`,
        'not-in-wallet',
      );
      return;
    }
    if (position.liquidity === 0n) {
      this.dropRequests(`Position #${this.idText(position.tokenId)} hat keine Liquidität mehr`);
      this.manualRequested = false;
      this.compoundRequested = false;
      this.stakeRequested = undefined;
      this.exitRequested = undefined;
      this.heartbeat(
        this.state.exited
          ? `Position #${this.idText(position.tokenId)} ist aufgelöst, die Tokens liegen im Wallet.`
          : `Position #${this.idText(position.tokenId)} hat keine Liquidität mehr. ${this.hints.otherPosition}`,
      );
      return;
    }
    if (this.exitRequested) {
      await this.exit(position, meta, pool);
      return;
    }
    // asked for in the app: while one waits (for the end of the minimum stake time), nothing else starts
    if (this.decreaseRequested) {
      await this.decrease(position, meta, pool);
      if (this.state.rebalance || this.decreaseRequested) return;
    }
    if (this.claimRequested) {
      await this.claim(position, meta);
      if (this.state.rebalance || this.claimRequested) return;
    }
    if (this.increaseRequested) {
      await this.increase(position, meta, pool);
      if (this.state.rebalance || this.increaseRequested) return;
    }
    if (this.stakeRequested !== undefined) {
      await this.switchStake(position, meta, pool);
      if (this.state.rebalance || this.stakeRequested !== undefined) return;
    }

    const inRange = isInRange(pool.tick, position.tickLower, position.tickUpper);
    if (inRange && this.state.outOfRangeSince) {
      this.state.outOfRangeSince = undefined;
      this.previewShown = false;
      this.limitNotified = false;
      this.state.doubt = undefined;
      this.state.swapDoubt = undefined;
      this.save();
      await this.out.notify(`Position #${this.idText(position.tokenId)} ist wieder im Bereich, kein Rebalance nötig.`);
    }
    if (inRange && !manual) {
      if (await this.compoundDue(position, meta)) {
        await this.compound(position, meta, pool);
        if (this.state.rebalance) return;
      }
      this.heartbeat(`Im Bereich. ${this.describeRange(meta, pool, position.tickLower, position.tickUpper)}`);
      return;
    }

    const now = Date.now();
    if (!inRange && !this.state.outOfRangeSince) {
      this.state.outOfRangeSince = now;
      this.save();
      await this.out.notify(
        `⚠️ Position #${this.idText(position.tokenId)} (${meta.token0.symbol}/${meta.token1.symbol}) ist aus dem Bereich. ` +
          this.describeRange(meta, pool, position.tickLower, position.tickUpper),
      );
    }

    // seconds the position was in range since its stake (gauges with a minimum stake time), kept in the history
    let inRangeSeconds: number | undefined;
    if (manual) {
      // started by hand: no waiting time, no daily limit, the user decided
      if (position.staked) {
        const window = await this.penaltyWindow(position);
        if (window && window.blocksLeft > 0n) {
          this.out.warn(
            `Die Mindest-Stakezeit des Gauges läuft noch bis Block ${window.endBlock}: die seit dem Staken ` +
              `verdienten AERO-Rewards${this.forfeitText(position)} verfallen bei diesem Rebalance.`,
          );
        }
      }
    } else {
      const waitedSeconds = (now - this.state.outOfRangeSince!) / 1000;
      if (waitedSeconds < this.cfg.waitSeconds && !this.oneShot) {
        this.throttledLog(
          `Aus dem Bereich seit ${durationText(waitedSeconds)}. Rebalance nach ${durationText(this.cfg.waitSeconds)} ` +
            'ohne Unterbrechung, falls der Preis nicht zurückkommt.',
          'out-of-range-wait',
        );
        return;
      }
      if ((this.holdUntil !== undefined && now < this.holdUntil) || this.guarded?.()) {
        this.throttledLog('Der Positions-Schutz prüft gerade, ob er die Position auflöst: der Rebalance wartet darauf.', 'guard-hold');
        return;
      }

      const recent = this.state.history.filter((entry) => !entry.kind && now - entry.at < DAY_MS).length;
      if (this.cfg.maxRebalancesPerDay > 0 && recent >= this.cfg.maxRebalancesPerDay) {
        // a narrow range is left many times a day: the limit then keeps the position out of range for hours
        const narrow = symmetricPercent(position.tickLower, position.tickUpper) < 1.5;
        const message =
          `Tageslimit erreicht: ${recent} Rebalances in 24 h. Ich warte.` +
          (narrow ? ` Bei einer so engen Range ist das schnell erreicht: Höher stellen lässt es sich mit ${this.hints.dailyLimit}.` : '');
        if (!this.limitNotified) {
          this.limitNotified = true;
          await this.out.notify(message);
        } else {
          this.throttledLog(message);
        }
        return;
      }

      if (await this.waitsOutside(position, meta, pool, now)) return;

      if (position.staked) {
        const window = await this.penaltyWindow(position);
        if (window && window.blocksLeft > 0n) {
          const wait = await this.penaltyWait(window, now);
          inRangeSeconds = wait.earningSeconds;
          const left = wait.leftSeconds === undefined ? `bis Block ${window.endBlock}` : `noch ca. ${durationText(wait.leftSeconds)}`;
          // new positions start their own minimum stake time: said when that is why the bot waits (the rule before
          // 1.11.2, earned in range >= left, would have rebalanced)
          const share =
            wait.worth && wait.share !== undefined && (wait.earningSeconds ?? 0) < (wait.leftSeconds ?? 0)
              ? ` Die letzten Positionen blieben hier nur kurz im Bereich (ca. ${Math.round(wait.share * 100)} % der Zeit mit ` +
                'Ertrag): eine neue verlöre ihre Rewards in der eigenen Mindest-Stakezeit wahrscheinlich ebenso.'
              : '';
          if (wait.worth) {
            this.throttledLog(
              `Die Mindest-Stakezeit des Gauges läuft ${left}` +
                (wait.leftSeconds === undefined ? '' : ` (bis etwa ${clockTime(now + wait.leftSeconds * 1000)})`) +
                `. Ein Rebalance jetzt ließe die AERO-Rewards seit dem Staken${this.forfeitText(position)} verfallen` +
                (wait.earningSeconds === undefined ? '' : `, verdient in ca. ${durationText(wait.earningSeconds)} im Bereich`) +
                `. Warten kostet weniger, danach geht es sofort los.${share}`,
              'penalty-wait',
            );
            return;
          }
          this.throttledLog(
            `Die Mindest-Stakezeit des Gauges läuft ${left}. Warten lohnt nicht: die seit dem Staken verdienten ` +
              `AERO-Rewards${this.forfeitText(position)}` +
              (wait.earningSeconds === undefined ? '' : `, verdient in ca. ${durationText(wait.earningSeconds)} im Bereich,`) +
              ' sind weniger, als neue Positionen in der Wartezeit verdienen. Sie verfallen beim Rebalance.',
            'penalty-skip',
          );
        } else if (window) {
          // past the minimum stake time: only recorded, for the decision at the next positions
          inRangeSeconds = (await this.stakeTiming(window, now).catch(() => undefined))?.earningSeconds;
        }
      }
    }

    const stakeAfter =
      position.gauge !== ZeroAddress && (this.cfg.stake === 'ja' || (this.cfg.stake === 'auto' && position.staked));

    if (this.cfg.testMode) {
      this.manualRequested = false;
      await this.preview(position, meta, pool, stakeAfter, manual);
      return;
    }
    if (!(await this.gasAcceptable())) return; // a manual request stays queued
    if (await this.waitsForSwap(position, meta, pool, now, manual)) return;
    this.manualRequested = false;
    this.compoundRequested = false;

    this.state.doubt = undefined;
    this.state.swapDoubt = undefined;
    this.state.rebalance = {
      oldTokenId: position.tokenId.toString(),
      startedAt: now,
      pool: position.pool,
      gauge: position.gauge,
      stakeAfter,
      // Fables and Nest: the unstake step claims the wallet's FABLES or NEST first (a withdraw unstakes the shares itself)
      step: position.staked || this.fables || this.nest ? 'unstake' : 'withdraw',
      budget0: '0',
      budget1: '0',
      manual: manual || undefined,
      inRange: inRangeSeconds === undefined ? undefined : Math.round(inRangeSeconds),
      prices: [this.poolPrice(meta, pool), this.poolPrice(meta, pool)],
    };
    this.failures = 0;
    this.noAnswer = 0;
    this.save();
    await this.out.notify(
      `🔄 Starte ${manual ? 'manuellen ' : ''}Rebalance von Position #${this.idText(position.tokenId)} ` +
        `(${meta.token0.symbol}/${meta.token1.symbol}). Neue Range: ${this.describeRangeSetting()}.`,
    );
    await this.runRebalance();
  }

  /** Reads position and price for the status only, acts on nothing (positions switched off in the app). */
  async refresh(): Promise<void> {
    if (!this.state.tokenId) return;
    // (what it waited for says nothing about later: nobody looks at it now)
    if (this.state.doubt || this.state.swapDoubt) {
      this.state.doubt = undefined;
      this.state.swapDoubt = undefined;
      this.save();
    }
    try {
      await this.observe();
    } catch (error) {
      // the old position of an open rebalance may be gone already (see withoutOldPosition): the rebalance goes on
      if (!(error instanceof PositionGoneError) || !this.state.rebalance) throw error;
    }
  }

  /** Rebalance at the next check even if the position is in range. In test mode it shows the plan instead. */
  requestRebalance(): void {
    this.assertFree();
    this.manualRequested = true;
  }

  /** Compound at the next check, without waiting for the interval. */
  requestCompound(): void {
    this.assertFree();
    this.compoundRequested = true;
  }

  /**
   * Pays tokens of the wallet into the position at the next check (raw units of the pool's tokens; one of them may be
   * 0). It runs as a compound: the right part is swapped to the ratio of the range, open fees or rewards and the
   * leftovers go in as well, the range stays. A position in an Aero gauge has to leave it for that (the gauge cannot
   * add to a staked position): inside the minimum stake time the increase waits for its end, with `now` it goes on
   * and the rewards earned since the stake are forfeited. Runs in the observe mode as well and above the gas limit.
   */
  requestIncrease(amount0: bigint, amount1: bigint, options: { now?: boolean } = {}): void {
    this.assertFree();
    if (amount0 < 0n || amount1 < 0n || (amount0 === 0n && amount1 === 0n)) throw new Error('Kein Betrag zum Einzahlen angegeben.');
    this.wakeUp();
    this.increaseRequested = { amount0, amount1, now: options.now ?? false };
  }

  /**
   * Takes `share` percent (1 to 99) of the liquidity out at the next check, with all open fees; the position stays with
   * the rest (100 % is an exit). `to` (a token of the pool): the other token is swapped into it in the pool; `zapTo`
   * (another token, or "native"): the app swaps what was paid out into it afterwards (see takePayout). Staked in an
   * Aero gauge the position leaves it and goes back in; inside the minimum stake time that waits, unless `now`.
   */
  requestDecrease(share: number, options: { to?: string; zapTo?: string; now?: boolean } = {}): void {
    this.assertFree();
    if (!(share >= 1 && share <= 99)) throw new Error('Der Anteil muss zwischen 1 und 99 % liegen; 100 % heißt Auflösen.');
    this.wakeUp();
    this.decreaseRequested = {
      share,
      to: options.to && getAddress(options.to),
      zapTo: options.zapTo,
      now: options.now ?? false,
    };
  }

  /**
   * Pays the open fees and rewards to the wallet at the next check, without paying them in again; the position stays
   * as it is (staked stays staked). An Aero gauge forfeits the rewards when they are claimed inside the minimum stake
   * time: the claim waits for its end. `zapTo`: the app swaps what was paid out into this token afterwards.
   */
  requestClaim(options: { zapTo?: string } = {}): void {
    this.assertFree();
    this.wakeUp();
    this.claimRequested = { zapTo: options.zapTo };
  }

  /** Drops an increase, decrease or claim that waits (the button "Abbrechen" in the app). */
  cancelRequest(): boolean {
    const had = this.increaseRequested !== undefined || this.decreaseRequested !== undefined || this.claimRequested !== undefined;
    this.increaseRequested = undefined;
    this.decreaseRequested = undefined;
    this.claimRequested = undefined;
    this.requestNote = undefined;
    return had;
  }

  /** An operation the user asked for in the app (increase, decrease, claim, exit) waits or runs. */
  get userPending(): boolean {
    return (
      this.exitRequested !== undefined ||
      this.increaseRequested !== undefined ||
      this.decreaseRequested !== undefined ||
      this.claimRequested !== undefined ||
      (this.state.rebalance !== undefined && this.userOperation(this.state.rebalance))
    );
  }

  /**
   * What the last exit, decrease or claim paid out, if the user wants it swapped into another token (zap out): taken
   * once by the app, which keeps it until the swap is done.
   */
  takePayout(): Payout | undefined {
    const payout = this.state.payout;
    if (!payout) return undefined;
    this.state.payout = undefined;
    this.save();
    return payout;
  }

  /** Nothing else may be asked for while an operation runs or waits. */
  private assertFree(): void {
    if (this.state.rebalance) throw new Error(`Für diese Position läuft schon ein ${this.operationName(this.state.rebalance)}.`);
    if (this.exitRequested) throw new Error('Die Position wird gerade aufgelöst.');
    const waiting = this.increaseRequested ? 'Erhöhen' : this.decreaseRequested ? 'Verringern' : this.claimRequested ? 'Abholen' : undefined;
    if (waiting) throw new Error(`Für diese Position wartet schon ein ${waiting}. Brich es zuerst ab.`);
  }

  /** A request of the user goes on after a stop for failures (it is the user's decision). */
  private wakeUp(): void {
    this.paused = undefined;
    this.failures = 0;
    this.requestNote = undefined;
  }

  /** Requests of the app that can no longer run (the position left the wallet or is empty): the user is told. */
  private dropRequests(why: string): void {
    const what = this.increaseRequested ? 'Erhöhen' : this.decreaseRequested ? 'Verringern' : this.claimRequested ? 'Abholen' : undefined;
    if (!what) return;
    this.cancelRequest();
    this.out.warn(`${why}: das ${what} entfällt.`);
  }

  /** Asked for by the user (or a protection bot) in the app: runs in the observe mode and above the gas limit too. */
  private userOperation(rb: RebalanceState): boolean {
    return rb.kind === 'exit' || rb.kind === 'decrease' || rb.kind === 'claim' || rb.added0 !== undefined;
  }

  /**
   * Stake switch of the app: at the next check the position goes into the gauge (earns the reward token) or out of
   * it (earns trading fees). It runs as a compound, so open fees or rewards and the leftovers go in as well.
   */
  requestStake(stake: boolean): void {
    this.assertFree();
    this.stakeRequested = stake;
  }

  /**
   * Closes the position at the next check: out of the gauge or farm, all liquidity and fees out, the rewards
   * swapped into the pool's tokens, and with `to` (one of the pool's tokens) the other token swapped into it. Runs
   * in the observe mode as well (the user or a protection bot of the app asked for it) and above the gas limit.
   */
  requestExit(to?: string, reason?: string, zapTo?: string): void {
    if (this.state.rebalance) throw new Error(`Für diese Position läuft schon ein ${this.operationName(this.state.rebalance)}. Danach lässt sie sich auflösen.`);
    // a stop after failures must not keep the position open: the exit is the user's decision; it replaces a waiting
    // increase, decrease or claim
    this.cancelRequest();
    this.wakeUp();
    this.exitRequested = { to: to && getAddress(to), reason, zapTo };
  }

  /** An exit is asked for or runs. */
  get exitPending(): boolean {
    return this.exitRequested !== undefined || this.state.rebalance?.kind === 'exit';
  }

  /**
   * Holds an automatic rebalance back until `until` (undefined: no more): the protection of the position saw its
   * limit reached once and confirms it at its next check. Without the hold the position could be rebalanced into
   * the falling token right before it is closed (two swaps for nothing). Rebalances by hand do not wait.
   */
  holdRebalance(until: number | undefined): void {
    this.holdUntil = until;
  }

  /**
   * Continues after a stop caused by repeated errors or after the pause for a jumpy price. `anyPrice`: the user saw what
   * is wrong with the pool's price and goes on, so that of the next look is taken (a start of the computer's bot says no
   * such thing).
   */
  resume(anyPrice = true): void {
    this.paused = undefined;
    this.failures = 0;
    this.lastHeartbeat = 0;
    this.throttled.clear();
    const rb = this.state.rebalance;
    if (rb?.retryAt) {
      rb.retryAt = undefined;
      if (anyPrice && rb.doubt) rb.prices = undefined;
      this.save();
    }
  }

  get rebalanceOpen(): boolean {
    return this.state.rebalance !== undefined;
  }

  /** The open operation waits until then (after replans or failures). */
  get rebalanceRetryAt(): number | undefined {
    return this.state.rebalance?.retryAt;
  }

  get currentTokenId(): string | undefined {
    return this.state.tokenId;
  }

  /**
   * The position's two tokens and what of them the bot keeps in the wallet for it (the rest of its last rebalance or
   * compound, deposited later): other bots of the app leave that amount where it is.
   */
  walletTokens(): { token: string; reserved: bigint }[] {
    const meta = this.state.pool ? this.pools.get(this.state.pool) : undefined;
    if (!meta) return [];
    // the budget of an open operation lies in the wallet as well (a gas bot may act while it waits for gas)
    const rb = this.state.rebalance;
    const tokens = [
      { token: meta.token0.address, reserved: BigInt(this.state.leftover0) + (rb ? BigInt(rb.budget0) : 0n) },
      { token: meta.token1.address, reserved: BigInt(this.state.leftover1) + (rb ? BigInt(rb.budget1) : 0n) },
    ];
    const carry = this.state.rewardCarry;
    if (carry) tokens.push({ token: carry.token, reserved: BigInt(carry.amount) });
    return tokens;
  }

  /**
   * Value history for the list of ended positions, when the position leaves the app: the samples up to the last
   * value read while the position still held liquidity (closing it on aero.xyz leaves an empty one behind).
   */
  finalStats(): Stats | undefined {
    const stats = this.state.stats;
    if (!stats?.samples.length) return undefined;
    return closeRecord(stats, this.lastValue);
  }

  status(): BotStatus {
    const rb = this.state.rebalance;
    const meta = this.state.pool ? this.pools.get(this.state.pool) : undefined;
    const human = (amount: string, token: TokenInfo) => Number(formatUnits(BigInt(amount), token.decimals));
    const price = (tick: number) =>
      meta ? humanPrice(sqrtPriceAtTick(tick), meta.token0.decimals, meta.token1.decimals) : undefined;
    const hours = this.cfg.compoundHours;
    const clock = this.state.lastCompoundAt;
    // after a rebalance the view of the old position is never shown under the number of the new one
    const position = this.view && (this.view.tokenId === this.state.tokenId || this.state.rebalance) ? this.view : undefined;
    const known = knownPair(this.state.pair);
    return {
      tokenId: this.state.tokenId,
      position,
      pair: this.view ? `${this.view.token0}/${this.view.token1}` : known?.symbols.join('/'),
      known,
      outOfRangeSince: this.state.outOfRangeSince,
      priceDoubt: rb ? undefined : this.state.doubt?.text,
      swapDoubt: rb ? undefined : this.state.swapDoubt?.text,
      rebalance: rb && {
        kind: operationKind(rb),
        staking: rb.switchStake ? (rb.stakeAfter ? 'staken' : 'entstaken') : undefined,
        step: rb.step,
        stepName: this.stepName(rb.step),
        startedAt: rb.startedAt,
        manual: rb.manual ?? false,
        pendingTx: rb.pendingTx && this.chain.txLink(rb.pendingTx.hash),
        retryAt: rb.retryAt,
        retryReason: rb.retryAt ? rb.retryReason : undefined,
        gasShort: rb.gasShort ? { symbol: this.gasSymbol(), chain: this.chain.chainName } : undefined,
      },
      paused: this.paused,
      manualRequested: this.manualRequested,
      stakeRequested: this.stakeRequested,
      exitRequested: this.exitPending || undefined,
      request: this.increaseRequested
        ? { kind: 'increase', note: this.requestNote }
        : this.decreaseRequested
          ? { kind: 'decrease', note: this.requestNote }
          : this.claimRequested
            ? { kind: 'claim', note: this.requestNote }
            : undefined,
      exited: this.state.exited,
      compound: {
        hours,
        last: lastReinvested(this.state.history),
        next: this.cfg.compoundAuto ? this.compoundLook?.nextAt : hours > 0 && clock !== undefined ? clock + hours * HOUR_MS : undefined,
        requested: this.compoundRequested,
        ...(this.cfg.compoundAuto ? { auto: true, targetUsd: this.compoundLook?.targetUsd, earnedUsd: this.compoundLook?.earnedUsd } : {}),
      },
      leftover0: meta && human(this.state.leftover0, meta.token0),
      leftover1: meta && human(this.state.leftover1, meta.token1),
      gasEth: this.state.stats?.gasEth,
      stats: this.state.stats,
      result: withRebalances(
        positionResult(this.state.stats, Date.now(), position?.pnl?.length ? position.totalValue : undefined, this.lastValue),
        this.state.history,
      ),
      history: historyView(this.state.history, price),
    };
  }

  /** The position was just opened in the app: its record begins with what that took out of the wallet. */
  opened(opening: Opening): void {
    const { stats } = this.state;
    // the first look may have been faster
    if (stats?.samples.length) this.takeOpening(stats, opening, stats.samples[0]!.v);
    else this.state.opening = opening;
    this.save();
  }

  /** The opening into the record, and what it was into the log. */
  private takeOpening(stats: Stats, opening: Opening, value: number): void {
    const amount = (usd: number) => `${usd.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
    if (recordOpening(stats, opening, value)) this.out.log(`Gewinn/Verlust zählt ab dem Einsatz: ${amount(opening.usd)} aus dem Wallet, ${amount(value)} in der Position (Tausch und Gas sind die ersten Kosten).`);
    else this.out.log(`Gewinn/Verlust zählt ab dem ersten Wert (${amount(value)}): Aus dem Wallet gingen im selben Moment ${amount(opening.usd)}, das passt nicht zur Position.`);
  }

  /**
   * Goes on with the record of the position this one took the place of (closed and opened anew outside this app, or
   * moved to another pool): profit and loss keep their beginning, its rebalances stay in the history. False if the two
   * records do not fit (another unit, overlapping times, no value yet).
   */
  continueRecord(before: { stats: Stats; history: BotStatus['history']; tokenId?: string }, moved: boolean): boolean {
    const own = this.state.stats;
    const joined = own && joinStats(before.stats, own, moved);
    if (!joined) return false;
    const at = own.samples[0]!.t;
    const start = this.state.start;
    this.state.stats = joined;
    // the status lists the newest first, the state keeps the oldest first
    const earlier: HistoryEntry[] = [...before.history].reverse().map((entry) => ({
      ...(entry.kind === 'rebalance' ? {} : { kind: entry.kind }),
      at: entry.at,
      oldTokenId: entry.oldTokenId,
      newTokenId: entry.newTokenId,
      tickLower: 0,
      tickUpper: 0,
      priceLower: entry.priceLower ?? 0,
      priceUpper: entry.priceUpper ?? 0,
      manual: entry.manual,
      ...(entry.staking ? { staking: entry.staking } : {}),
      ...(entry.elsewhere ? { elsewhere: true } : {}),
    }));
    const tokenId = start?.tokenId ?? this.state.tokenId;
    if (tokenId && before.tokenId && before.tokenId !== tokenId && start) {
      earlier.push({ at, oldTokenId: before.tokenId, newTokenId: tokenId, tickLower: start.tickLower, tickUpper: start.tickUpper, elsewhere: true });
    }
    this.state.history = [...earlier, ...this.state.history];
    if (this.view?.pnl?.length && this.view.totalValue !== undefined) this.view.pnl = profitAndLoss(joined, this.view.totalValue, Date.now());
    if (this.lastValue) this.lastValue = sampleOf(joined, this.lastValue.v, this.lastValue.t);
    this.save();
    return true;
  }

  /** Reads the APR again (button and timer in the app), also for ranges typed in the app. */
  async refreshApr(extra: { below: number; above: number }[] = []): Promise<AprView | undefined> {
    // Aero's tapes and Algebra's farms tell their rates at once; measured fees alone need time (no button)
    if (!this.state.tokenId || !(this.aprReader || this.farming)) return undefined;
    const position = await this.readPosition(BigInt(this.state.tokenId));
    const meta = await this.poolMeta(position.pool);
    const pool = await this.readPool(position.pool);
    const apr = await this.aprView(position, meta, pool, extra);
    if (this.view && this.view.tokenId === position.tokenId.toString()) this.view.apr = apr;
    return apr;
  }

  // ---------------------------------------------------------------- compound

  /** What the position earns now, percent a year (from the APR view's dollars a day); undefined unknown. */
  private aprPercent(): number | undefined {
    const current = this.view?.apr?.current;
    if (!current?.perDayUsd || !current.valueUsd) return undefined;
    return ((current.perDayUsd * 365) / current.valueUsd) * 100;
  }

  /** True if fees or rewards should go back into the position now. */
  private async compoundDue(position: PositionData, meta: PoolMeta): Promise<boolean> {
    const manual = this.compoundRequested;
    const now = Date.now();
    // leftovers belong into the position: they do not wait for the compound interval (nor need it switched on)
    const leftovers = !manual && this.leftoversDue(meta, now);
    const auto = this.cfg.compoundAuto && !manual && !leftovers;
    if (!manual && !leftovers) {
      if (auto) {
        // at most every few hours, and a look at prices and gas every five minutes
        if (now - (this.state.lastCompoundAt ?? 0) < COMPOUND_AUTO_MIN_HOURS * HOUR_MS) return false;
        if (this.compoundLook && now - this.compoundLook.at < COMPOUND_AUTO_LOOK_MS) return false;
      } else {
        if (this.cfg.compoundHours <= 0) return false;
        if (now - (this.state.lastCompoundAt ?? 0) < this.cfg.compoundHours * HOUR_MS) return false;
      }
    }
    const view = this.view!;
    if (view.earningsUnknown) {
      this.throttledLog('Compound: Gebühren bzw. Rewards ließen sich gerade nicht lesen, ich versuche es beim nächsten Durchlauf.');
      return false;
    }
    const nothing =
      !leftovers &&
      (position.staked
        ? !((view.rewards ?? 0) + (view.rewardsLocked ?? 0) > 0 || ((this.farms || this.fables) && (view.fees0 > 0 || view.fees1 > 0)))
        : !(view.fees0 > 0 || view.fees1 > 0 || ((this.unstakedRewards || this.fables) && (view.rewards ?? 0) > 0)));
    if (nothing && auto) {
      this.compoundLook = { at: now, earnedUsd: 0 };
      return false;
    }
    if (nothing) {
      this.compoundRequested = false;
      this.state.lastCompoundAt = now;
      this.save();
      this.out.log(
        `Compound: ${position.staked ? `keine ${this.rewardSymbol()}-Rewards` : this.unstakedRewards ? `keine Gebühren und ${this.rewardSymbol()}-Rewards` : 'keine Gebühren'} zum Einzahlen, nächster Versuch in ` +
          `${formatNumber(this.cfg.compoundHours)} h.`,
      );
      return false;
    }
    if (position.staked) {
      const window = await this.penaltyWindow(position);
      if (window && window.blocksLeft > 0n) {
        if (manual) {
          this.compoundRequested = false;
          this.out.warn(`Compound erst nach der Mindest-Stakezeit (Block ${window.endBlock}), sonst verfallen die Rewards.`);
        } else {
          this.throttledLog(`Compound wartet auf das Ende der Mindest-Stakezeit (Block ${window.endBlock}).`);
        }
        return false;
      }
    }
    if (auto) {
      const worth = await this.compoundWorth(position, meta);
      if (!worth) {
        // without prices the schedule decides (the hours set before "automatisch")
        this.compoundLook = { at: now };
        const hours = this.cfg.compoundHours > 0 ? this.cfg.compoundHours : 24;
        if (now - (this.state.lastCompoundAt ?? 0) < hours * HOUR_MS) return false;
        this.out.log(`Compound: Dollarwert von Erträgen oder Gas unbekannt, ich compounde nach ${formatNumber(hours)} h wie geplant.`);
      } else {
        const target = Math.max(compoundTarget(worth.positionUsd, worth.gas), 2 * worth.gas);
        const hours = hoursToTarget(worth.positionUsd, worth.value, target, this.aprPercent());
        this.compoundLook = {
          at: now,
          targetUsd: target,
          earnedUsd: worth.value,
          ...(hours !== undefined && worth.value < target ? { nextAt: now + Math.max(hours * HOUR_MS, COMPOUND_AUTO_LOOK_MS) } : {}),
        };
        if (worth.value < target) return false;
        this.out.log(
          `Compound: Erträge ca. ${formatUsd(worth.value)} erreichen den besten Punkt für das Gas (ca. ${formatUsd(target)} bei ` +
            `${formatUsd(worth.gas)} Gas und ${formatUsd(worth.positionUsd)} in der Position).`,
        );
      }
    } else if (!manual) {
      const worth = await this.compoundWorth(position, meta);
      if (!worth) this.out.log('Compound: Dollarwert von Erträgen oder Gas unbekannt, ich compounde trotzdem nach Plan.');
      if (worth && worth.value < 2 * worth.gas) {
        this.throttledLog(
          `Compound lohnt sich noch nicht: Erträge ca. ${formatUsd(worth.value)}, Gas ca. ${formatUsd(worth.gas)}. ` +
            'Ich warte, bis mehr zusammengekommen ist.',
          'compound-not-worth',
        );
        return false;
      }
    }
    if (leftovers) this.lastLeftoverTry = now;
    return true;
  }

  /** True if the leftovers in the wallet are a noticeable share of the position's value: they belong into it. */
  private leftoversDue(meta: PoolMeta, now: number): boolean {
    const view = this.view;
    if (!view || view.empty || now - this.lastLeftoverTry < LEFTOVER_RETRY_MS) return false;
    const left =
      Number(formatUnits(BigInt(this.state.leftover0), meta.token0.decimals)) * view.price +
      Number(formatUnits(BigInt(this.state.leftover1), meta.token1.decimals));
    const held = view.amount0 * view.price + view.amount1;
    return left > 0 && left / (left + held) >= LEFTOVER_SHARE;
  }

  /** Dollar value of the open fees or rewards and of the gas a compound needs; undefined without prices. */
  private async compoundWorth(position: PositionData, meta: PoolMeta): Promise<{ value: number; gas: number; positionUsd: number } | undefined> {
    const oracle = this.oracle!;
    const view = this.view!;
    const weth = oracle.gasWethAddress;
    const ethUsd = weth ? await oracle.usd(weth).catch(() => undefined) : undefined;
    if (ethUsd === undefined) return undefined;
    const [usd0, usd1] = await Promise.all([
      oracle.usd(meta.token0.address).catch(() => undefined),
      oracle.usd(meta.token1.address).catch(() => undefined),
    ]);
    if (usd0 === undefined || usd1 === undefined) return undefined;
    // the leftovers in the wallet go in as well
    let value =
      Number(formatUnits(BigInt(this.state.leftover0), meta.token0.decimals)) * usd0 +
      Number(formatUnits(BigInt(this.state.leftover1), meta.token1.decimals)) * usd1;
    if (position.staked) {
      const reward = this.rewardTokenAddress();
      const usd = reward ? await oracle.usd(getAddress(reward)).catch(() => undefined) : undefined;
      if (usd === undefined) return undefined;
      value += (view.rewards ?? 0) * usd;
      // a farmed position keeps earning fees where the pool leaves some to the LPs (Fables: booked before the stake)
      if (this.farms || this.fables) value += view.fees0 * usd0 + view.fees1 * usd1;
    } else {
      value += view.fees0 * usd0 + view.fees1 * usd1;
      if ((this.unstakedRewards || this.fables) && (view.rewards ?? 0) > 0) {
        const reward = this.rewardTokenAddress();
        const usd = reward ? await oracle.usd(getAddress(reward)).catch(() => undefined) : undefined;
        if (usd === undefined) return undefined;
        value += view.rewards! * usd;
      }
    }
    // rewards kept in the wallet by an earlier rebalance (not worth their swap alone) go in with this compound
    const carry = this.state.rewardCarry;
    if (carry && BigInt(carry.amount) > 0n) {
      const decimals = await this.tokenInfo(carry.token).then((info) => info.decimals).catch(() => undefined);
      const usd = decimals === undefined ? undefined : await oracle.usd(getAddress(carry.token)).catch(() => undefined);
      if (decimals !== undefined && usd !== undefined) value += Number(formatUnits(BigInt(carry.amount), decimals)) * usd;
    }
    const baseFee = await this.chain.baseFee();
    const units = position.staked ? COMPOUND_GAS_STAKED : COMPOUND_GAS_UNSTAKED;
    const gas = Number(formatEther(units * (baseFee * 2n + parseUnits('0.01', 'gwei')))) * ethUsd;
    return { value, gas, positionUsd: view.amount0 * usd0 + view.amount1 * usd1 };
  }

  private async compound(position: PositionData, meta: PoolMeta, pool: PoolView): Promise<void> {
    const manual = this.compoundRequested;
    const view = this.view!;
    const fees = `Gebühren ${formatTokens(view.fees0)} ${meta.token0.symbol} und ${formatTokens(view.fees1)} ${meta.token1.symbol}`;
    const earned = position.staked
      ? `${formatTokens(view.rewards ?? 0)} ${view.rewardSymbol ?? this.rewardSymbol()}-Rewards` +
        ((this.farms || this.fables) && (view.fees0 > 0 || view.fees1 > 0) ? `, ${fees}` : '')
      : (this.unstakedRewards || this.fables) && (view.rewards ?? 0) > 0
        ? `${fees}, ${formatTokens(view.rewards!)} ${view.rewardSymbol ?? this.rewardSymbol()}-Rewards`
        : fees;
    const left0 = BigInt(this.state.leftover0);
    const left1 = BigInt(this.state.leftover1);
    const what =
      left0 > 0n || left1 > 0n
        ? `${earned} sowie der Rest im Wallet (${this.fmt(left0, meta.token0)} und ${this.fmt(left1, meta.token1)})`
        : earned;
    if (this.cfg.testMode) {
      this.compoundRequested = false;
      if (this.compoundPreviewShown && !manual) return;
      this.compoundPreviewShown = true;
      await this.out.notify(
        `${this.hints.observeMode}: Compound für Position #${this.idText(position.tokenId)} wäre fällig (${what}). ` +
          `Ein echter Lauf würde sie wieder in die Position einzahlen. ${this.hints.goLive}`,
      );
      return;
    }
    if (!(await this.gasAcceptable())) return;
    // the stake setting applies from the next compound on
    const stakeAfter =
      position.gauge !== ZeroAddress && (this.cfg.stake === 'ja' || (this.cfg.stake === 'auto' && position.staked));
    await this.beginCompound(position, meta, stakeAfter, { manual });
    this.compoundRequested = false;
    this.compoundPreviewShown = false;
    await this.out.notify(
      `🔁 Compound von Position #${this.idText(position.tokenId)}: ${what} werden wieder eingezahlt ` +
        `(${this.describeRange(meta, pool, position.tickLower, position.tickUpper)}).`,
    );
    await this.runRebalance();
  }

  /** Stores an open compound; it starts with the unstake or the collect of the fees. */
  private async beginCompound(
    position: PositionData,
    meta: PoolMeta,
    stakeAfter: boolean,
    flags: { manual?: boolean; switchStake?: boolean; added?: [bigint, bigint] },
  ): Promise<void> {
    const [balance0, balance1] = await this.balances(meta);
    const [added0, added1] = flags.added ?? [0n, 0n];
    this.state.rebalance = {
      kind: 'compound',
      oldTokenId: position.tokenId.toString(),
      newTokenId: position.tokenId.toString(),
      startedAt: Date.now(),
      pool: position.pool,
      gauge: position.gauge,
      stakeAfter,
      step: position.staked || this.fables || this.nest ? 'unstake' : 'collect',
      // leftovers of earlier rebalances go into the position as well (an increase adds tokens of the wallet)
      budget0: min(BigInt(this.state.leftover0) + added0, balance0).toString(),
      budget1: min(BigInt(this.state.leftover1) + added1, balance1).toString(),
      added0: flags.added ? added0.toString() : undefined,
      added1: flags.added ? added1.toString() : undefined,
      tickLower: position.tickLower,
      tickUpper: position.tickUpper,
      manual: flags.manual || undefined,
      switchStake: flags.switchStake || undefined,
    };
    this.state.leftover0 = '0';
    this.state.leftover1 = '0';
    this.failures = 0;
    this.noAnswer = 0;
    this.save();
  }

  /** Runs the stake switch asked for in the app (see requestStake). */
  private async switchStake(position: PositionData, meta: PoolMeta, pool: PoolView): Promise<void> {
    const stake = this.stakeRequested!;
    const reward = this.view?.rewardSymbol ?? this.rewardSymbol();
    if (position.gauge === ZeroAddress) {
      this.stakeRequested = undefined;
      this.out.warn(
        this.farms
          ? `Der Pool ${meta.token0.symbol}/${meta.token1.symbol} hat gerade keine Farm: Position #${this.idText(position.tokenId)} ` +
              'kann nicht gestakt werden.'
          : `Für den Pool ${meta.token0.symbol}/${meta.token1.symbol} gibt es kein Gauge: Position #${this.idText(position.tokenId)} ` +
              'kann nicht gestakt werden und verdient Handelsgebühren.',
      );
      return;
    }
    if (position.staked === stake) {
      this.stakeRequested = undefined;
      this.out.log(`Position #${this.idText(position.tokenId)} ist schon ${stake ? 'gestakt' : 'entstakt'}.`);
      return;
    }
    const what = this.chef
      ? stake
        ? `in die Farm bringen: sie verdient dann ${reward}-Rewards und weiter Handelsgebühren`
        : `aus der Farm nehmen: sie verdient dann nur noch Handelsgebühren, keine ${reward}-Rewards`
      : this.farming
      ? stake
        ? `in die Farm bringen: sie verdient dann ${reward}-Rewards`
        : `aus der Farm nehmen: sie verdient dann keine ${reward}-Rewards mehr (die Gebühren des Pools gehen an die Voter)`
      : stake
        ? `staken: sie verdient dann ${reward}-Rewards statt Handelsgebühren`
        : `entstaken: sie verdient dann Handelsgebühren statt ${reward}-Rewards`;
    if (this.cfg.testMode) {
      this.stakeRequested = undefined;
      await this.out.notify(`${this.hints.observeMode}: Position #${this.idText(position.tokenId)} würde ich jetzt ${what}. ${this.hints.goLive}`);
      return;
    }
    if (position.staked) {
      const window = await this.penaltyWindow(position);
      if (window && window.blocksLeft > 0n) {
        this.out.warn(
          `Die Mindest-Stakezeit des Gauges läuft noch bis Block ${window.endBlock}: die seit dem Staken ` +
            `verdienten ${reward}-Rewards${this.forfeitText(position)} verfallen beim Entstaken.`,
        );
      }
    }
    if (!(await this.gasAcceptable())) return; // the request stays queued
    await this.beginCompound(position, meta, stake, { manual: true, switchStake: true });
    this.stakeRequested = undefined;
    this.compoundRequested = false;
    await this.out.notify(
      `🔀 Position #${this.idText(position.tokenId)} (${meta.token0.symbol}/${meta.token1.symbol}) ${stake ? 'staken' : 'entstaken'}: ` +
        `${stake ? `verdient danach ${reward}-Rewards` : this.farming ? 'verdient danach keine Rewards' : 'verdient danach Handelsgebühren'}. Offene ` +
        `${position.staked ? `${reward}-Rewards` : 'Gebühren'} und der Rest im Wallet werden dabei wieder eingezahlt ` +
        `(${this.describeRange(meta, pool, position.tickLower, position.tickUpper)}).`,
    );
    await this.runRebalance();
  }

  /** Starts an exit asked for in the app (see requestExit). */
  private async exit(position: PositionData, meta: PoolMeta, pool: PoolView): Promise<void> {
    const request = this.exitRequested!;
    this.exitRequested = undefined;
    this.manualRequested = false;
    this.compoundRequested = false;
    this.stakeRequested = undefined;
    const target = request.to ? [meta.token0, meta.token1].find((token) => token.address.toLowerCase() === request.to!.toLowerCase()) : undefined;
    if (request.to && !target) {
      this.out.warn(`Auflösen abgebrochen: ${request.to} ist kein Token des Pools ${meta.token0.symbol}/${meta.token1.symbol}.`);
      return;
    }
    if (position.staked && !this.farms) {
      const window = await this.penaltyWindow(position);
      if (window && window.blocksLeft > 0n) {
        this.out.warn(
          `Die Mindest-Stakezeit des Gauges läuft noch bis Block ${window.endBlock}: die seit dem Staken ` +
            `verdienten ${this.rewardSymbol()}-Rewards${this.forfeitText(position)} verfallen beim Auflösen.`,
        );
      }
    }
    this.state.rebalance = {
      kind: 'exit',
      exitTo: target?.address,
      zapTo: target ? undefined : request.zapTo,
      exitReason: request.reason,
      oldTokenId: position.tokenId.toString(),
      startedAt: Date.now(),
      pool: position.pool,
      gauge: position.gauge,
      stakeAfter: false,
      // Fables and Nest: the unstake step claims the wallet's FABLES or NEST first (a withdraw unstakes the shares itself)
      step: position.staked || this.fables || this.nest ? 'unstake' : 'withdraw',
      budget0: '0',
      budget1: '0',
      tickLower: position.tickLower,
      tickUpper: position.tickUpper,
      manual: true,
    };
    this.failures = 0;
    this.noAnswer = 0;
    this.save();
    const other = target && (target === meta.token0 ? meta.token1 : meta.token0);
    await this.out.notify(
      `🚪 Löse Position #${this.idText(position.tokenId)} (${meta.token0.symbol}/${meta.token1.symbol}) auf` +
        (request.reason ? ` (${request.reason})` : '') +
        `: ${position.staked ? (this.farms ? 'aus der Farm, ' : 'aus dem Gauge, ') : ''}Liquidität und Erträge abziehen` +
        (other
          ? `, dann ${other.symbol} in ${target!.symbol} tauschen.`
          : request.zapTo
            ? ', dann alles in den gewählten Token tauschen.'
            : '; beide Token bleiben im Wallet.') +
        ` ${this.describeRange(meta, pool, position.tickLower, position.tickUpper)}.`,
    );
    await this.runRebalance();
  }

  /**
   * Inside the minimum stake time of an Aero gauge: true (and the user is told what it waits for) if `what` has to
   * wait for its end, false if it may go on (no window, past it, or `now`: then the forfeit is warned about).
   */
  private async waitsForStakeTime(position: PositionData, what: string, now: boolean): Promise<boolean> {
    if (!position.staked || this.farms) return false;
    const window = await this.penaltyWindow(position);
    if (!window || window.blocksLeft === 0n) return false;
    const reward = this.view?.rewardSymbol ?? this.rewardSymbol();
    if (now) {
      this.out.warn(
        `Die Mindest-Stakezeit des Gauges läuft noch bis Block ${window.endBlock}: die seit dem Staken verdienten ` +
          `${reward}-Rewards${this.forfeitText(position)} verfallen beim ${what}.`,
      );
      return false;
    }
    const timing = await this.stakeTiming(window, Date.now()).catch(() => undefined);
    // (just staked: the time of a block is not measured yet, and a block's number says nothing to the user)
    const until = timing?.leftSeconds === undefined ? '' : ` (bis ca. ${clockTime(Date.now() + timing.leftSeconds * 1000)})`;
    this.requestNote = `wartet auf das Ende der Mindest-Stakezeit${until}, sonst verfallen die ${reward}-Rewards`;
    this.throttledLog(`${what} von Position #${this.idText(position.tokenId)} ${this.requestNote}.`, `request-wait-${what}`);
    return true;
  }

  /** Starts an increase asked for in the app (see requestIncrease). */
  private async increase(position: PositionData, meta: PoolMeta, pool: PoolView): Promise<void> {
    const request = this.increaseRequested!;
    if (await this.waitsForStakeTime(position, 'Erhöhen', request.now)) return;
    const [balance0, balance1] = await this.balances(meta);
    // the leftovers of the position are its own already; the wallet may hold less by now (sent, swapped)
    const free0 = max0(balance0 - min(BigInt(this.state.leftover0), balance0));
    const free1 = max0(balance1 - min(BigInt(this.state.leftover1), balance1));
    const add0 = min(request.amount0, free0);
    const add1 = min(request.amount1, free1);
    this.increaseRequested = undefined;
    this.requestNote = undefined;
    this.manualRequested = false;
    this.compoundRequested = false;
    this.stakeRequested = undefined;
    if (add0 === 0n && add1 === 0n) {
      this.out.warn(
        `Erhöhen abgebrochen: im Wallet liegt kein ${meta.token0.symbol} und kein ${meta.token1.symbol} mehr dafür ` +
          '(außer dem Rest, der schon zur Position gehört).',
      );
      return;
    }
    await this.beginCompound(position, meta, position.staked, { manual: true, added: [add0, add1] });
    // profit and loss: the tokens paid in are no gain of the position
    await this.recordPoolPayout(meta, -add0, -add1, 'in', pool);
    this.save();
    const inRange = isInRange(pool.tick, position.tickLower, position.tickUpper);
    const parts = [add0 > 0n ? this.fmt(add0, meta.token0) : undefined, add1 > 0n ? this.fmt(add1, meta.token1) : undefined].filter(Boolean);
    await this.out.notify(
      `➕ Erhöhe Position #${this.idText(position.tokenId)} (${meta.token0.symbol}/${meta.token1.symbol}): ${parts.join(' und ')} ` +
        (inRange
          ? 'werden passend getauscht und eingezahlt, '
          : 'gehen hinein, soweit sie passen (der Preis ist außerhalb der Range, der Rest bleibt für den nächsten Rebalance), ') +
        `dazu offene Erträge und der Rest im Wallet. ${this.describeRange(meta, pool, position.tickLower, position.tickUpper)}.`,
    );
    await this.runRebalance();
  }

  /** Starts a decrease asked for in the app (see requestDecrease). */
  private async decrease(position: PositionData, meta: PoolMeta, pool: PoolView): Promise<void> {
    const request = this.decreaseRequested!;
    const target = request.to ? [meta.token0, meta.token1].find((token) => token.address.toLowerCase() === request.to!.toLowerCase()) : undefined;
    if (request.to && !target) {
      this.decreaseRequested = undefined;
      this.out.warn(`Verringern abgebrochen: ${request.to} ist kein Token des Pools ${meta.token0.symbol}/${meta.token1.symbol}.`);
      return;
    }
    if (await this.waitsForStakeTime(position, 'Verringern', request.now)) return;
    this.decreaseRequested = undefined;
    this.requestNote = undefined;
    this.manualRequested = false;
    this.compoundRequested = false;
    this.stakeRequested = undefined;
    // an Aero gauge cannot take liquidity out of a staked position: out of it and back in. A farmed position stays in
    // its farm (the farming center follows a change of the liquidity; the MasterChef decreases it itself).
    // Fables: the hook takes the shares out itself (unstaked ones first), the rest stays staked
    const viaGauge = position.staked && !this.farms && !this.fables;
    const share = Math.min(99, Math.max(1, Math.round(request.share)));
    this.state.rebalance = {
      kind: 'decrease',
      share,
      exitTo: target?.address,
      zapTo: target ? undefined : request.zapTo,
      oldTokenId: position.tokenId.toString(),
      newTokenId: position.tokenId.toString(),
      startedAt: Date.now(),
      pool: position.pool,
      gauge: position.gauge,
      stakeAfter: viaGauge,
      step: viaGauge ? 'unstake' : 'withdraw',
      budget0: '0',
      budget1: '0',
      tickLower: position.tickLower,
      tickUpper: position.tickUpper,
      manual: true,
    };
    this.failures = 0;
    this.noAnswer = 0;
    this.save();
    const other = target && (target === meta.token0 ? meta.token1 : meta.token0);
    await this.out.notify(
      `➖ Verringere Position #${this.idText(position.tokenId)} (${meta.token0.symbol}/${meta.token1.symbol}) um ${share} %: ` +
        `${viaGauge ? 'aus dem Gauge, ' : ''}${share} % der Liquidität und alle offenen Gebühren abziehen` +
        (other
          ? `, dann ${other.symbol} in ${target!.symbol} tauschen`
          : request.zapTo
            ? ', dann in den gewählten Token tauschen'
            : '; beide Token gehen in dein Wallet') +
        (viaGauge ? ', die Position wieder staken' : '') +
        `. ${this.describeRange(meta, pool, position.tickLower, position.tickUpper)}.`,
    );
    await this.runRebalance();
  }

  /** Starts a claim asked for in the app (see requestClaim). */
  private async claim(position: PositionData, meta: PoolMeta): Promise<void> {
    const request = this.claimRequested!;
    const view = this.view!;
    if (view.earningsUnknown) {
      this.requestNote = 'die Erträge ließen sich gerade nicht lesen, nächster Versuch beim nächsten Durchlauf';
      this.throttledLog(`Abholen: ${this.requestNote}.`, 'claim-unknown');
      return;
    }
    // claiming inside the minimum stake time of an Aero gauge forfeits the rewards: never worth it
    if (await this.waitsForStakeTime(position, 'Abholen', false)) return;
    this.claimRequested = undefined;
    this.requestNote = undefined;
    const reward = view.rewardSymbol ?? this.rewardSymbol();
    const rewards = view.rewards ?? 0;
    // in an Aero gauge only the gauge pays (the fees of a staked position go to the voters); farms keep the fees
    // Fables: fees booked for unstaked shares (or from before the stake) are the wallet's
    const inGauge = position.staked && !this.farms && !this.fables;
    const fees = !inGauge && (view.fees0 > 0 || view.fees1 > 0);
    if (!(rewards > 0) && !fees) {
      this.out.warn(`Position #${this.idText(position.tokenId)} hat gerade keine offenen Erträge zum Abholen.`);
      return;
    }
    this.manualRequested = false;
    this.compoundRequested = false;
    this.stakeRequested = undefined;
    this.state.rebalance = {
      kind: 'claim',
      zapTo: request.zapTo,
      oldTokenId: position.tokenId.toString(),
      newTokenId: position.tokenId.toString(),
      startedAt: Date.now(),
      pool: position.pool,
      gauge: position.gauge,
      stakeAfter: false,
      step: 'claim',
      budget0: '0',
      budget1: '0',
      tickLower: position.tickLower,
      tickUpper: position.tickUpper,
      manual: true,
    };
    this.failures = 0;
    this.noAnswer = 0;
    this.save();
    const what = [
      rewards > 0 ? `${formatTokens(rewards)} ${reward}` : undefined,
      fees ? `Gebühren ${formatTokens(view.fees0)} ${meta.token0.symbol} und ${formatTokens(view.fees1)} ${meta.token1.symbol}` : undefined,
    ].filter(Boolean);
    await this.out.notify(
      `💰 Hole die Erträge von Position #${this.idText(position.tokenId)} (${meta.token0.symbol}/${meta.token1.symbol}) ab: ${what.join(', ')}` +
        (request.zapTo ? ', danach in den gewählten Token tauschen.' : '; sie gehen so in dein Wallet.') +
        (position.staked ? ` Die Position bleibt ${this.farms ? 'in der Farm' : 'gestakt'}.` : ''),
    );
    await this.runRebalance();
  }

  /**
   * Claim: the gauge pays the rewards of the staked position (claimEmissions at Aero's gauges, getReward at up.), a
   * farm its rewards (collectRewards and claimReward at the farming center, the position stays farmed), the position
   * manager the fees (and Pharaoh's rewards). The farm goes first, then the fees, each in its own transaction.
   */
  private async stepClaim(rb: RebalanceState): Promise<void> {
    if (this.fables) {
      await this.claimFables(rb);
      return;
    }
    if (this.nest && !rb.claimedFarm) {
      // Nest: the wallet's NEST first (all its Nest positions), then the fees of the position
      if (await this.claimNest(rb, 'claim')) return;
      rb.claimedFarm = true;
      this.save();
    }
    const tokenId = BigInt(rb.oldTokenId);
    const holder = await this.holderOf(tokenId);
    if (!this.farming && rb.gauge !== ZeroAddress && holder === rb.gauge) {
      if (!(await this.stakedForMe(rb.gauge, tokenId))) {
        await this.abortIfGone(rb, tokenId, holder, true);
        return;
      }
      // the MasterChef pays the CAKE and, through it, the position's fees in one transaction
      // Hybra: only its GaugeManager pays the rewards of a staked position (as HYBR, the rHYBR redeemed)
      const to = this.hybra ? await this.hybra.manager(rb.gauge) : rb.gauge;
      const data = this.chef
        ? harvestAndCollectData(tokenId, this.account)
        : this.hybra
          ? hybraClaimData(rb.gauge, [tokenId])
          : this.dex.classicGauges
            ? classicGaugeIface.encodeFunctionData('getReward', [tokenId])
            : gaugeIface.encodeFunctionData('claimEmissions', [this.account, this.account, [tokenId]]);
      const label = this.chef
        ? `${this.rewardSymbol()}-Rewards und Gebühren abholen (die Position bleibt in der Farm)`
        : `${this.rewardSymbol()}-Rewards abholen (die Position bleibt gestakt)`;
      const receipt = await this.send(rb, 'claim', label, { to, data });
      await this.complete(rb, 'claim', receipt);
      return;
    }
    if (await this.abortIfGone(rb, tokenId, holder)) return;
    if (this.farming && !rb.claimedFarm) {
      const blockTag = this.chain.readTag;
      const key = (await this.farming.isFarmed(tokenId, blockTag)) ? await this.farming.farmedKey(tokenId, blockTag) : undefined;
      if (key) {
        // a claim pays the bonus token of the farm as well (nothing is reinvested)
        const receipt = await this.send(rb, 'claim', `${this.rewardSymbol()}-Rewards abholen (die Position bleibt in der Farm)`, {
          to: this.farming.center,
          data: this.farming.collectData(key, tokenId, this.account, claimTokens(key, true)),
        });
        await this.complete(rb, 'claim', receipt);
        return;
      }
      rb.claimedFarm = true;
      this.save();
    }
    if (this.v4) {
      // a change of 0 liquidity pays out the fees
      const meta = await this.poolMeta(rb.pool);
      const data = withdrawData({
        tokenId,
        liquidity: 0n,
        amount0Min: 0n,
        amount1Min: 0n,
        key: meta.v4!,
        weth: this.v4.weth,
        deadline: await this.deadline(),
      });
      const receipt = await this.send(rb, 'claim', 'Gebühren abholen', { to: this.cfg.positionManager, data });
      await this.complete(rb, 'claim', receipt);
      return;
    }
    const claim = await this.claimCall(rb.pool, tokenId);
    if (!claim && (await this.nothingToCollect(tokenId))) {
      await this.finishPayout(rb, rb.stakeAfter);
      return;
    }
    const collect = npmIface.encodeFunctionData('collect', [
      { tokenId, recipient: this.account, amount0Max: MAX_UINT128, amount1Max: MAX_UINT128 },
    ]);
    const receipt = await this.send(rb, 'claim', claim ? `Gebühren und ${this.dex.positionRewards!.symbol}-Rewards abholen` : 'Gebühren abholen', {
      to: this.cfg.positionManager,
      data: claim ? npmIface.encodeFunctionData('multicall', [[collect, claim]]) : collect,
    });
    await this.complete(rb, 'claim', receipt);
  }

  /** After the swap of an exit or a decrease (or none): the exit ends, a decrease puts the position back into its gauge. */
  private async afterPayoutSwap(rb: RebalanceState): Promise<void> {
    if (rb.kind === 'exit') {
      await this.finishExit(rb);
      return;
    }
    if (rb.stakeAfter) {
      rb.step = 'stake';
      this.save();
      return;
    }
    await this.finishPayout(rb, false);
  }

  /**
   * A decrease or a claim is done: what it paid out (the budget) is the wallet's own now, not leftovers of the bot.
   * Profit and loss count it as paid out; with `zapTo` the app swaps it into that token (takePayout).
   */
  private async finishPayout(rb: RebalanceState, staked: boolean): Promise<void> {
    const meta = await this.poolMeta(rb.pool);
    const [balance0, balance1] = await this.balances(meta);
    const got0 = min(BigInt(rb.budget0), balance0);
    const got1 = min(BigInt(rb.budget1), balance1);
    const kind = rb.kind === 'claim' ? ('claim' as const) : ('decrease' as const);
    await this.recordPoolPayout(meta, got0, got1, kind);
    const reward = rb.rewardKept && rb.rewardToken ? await this.tokenInfo(getAddress(rb.rewardToken)).catch(() => undefined) : undefined;
    const now = Date.now();
    this.state.history = [
      ...this.state.history,
      {
        kind,
        at: now,
        oldTokenId: rb.oldTokenId,
        newTokenId: rb.oldTokenId,
        tickLower: rb.tickLower ?? 0,
        tickUpper: rb.tickUpper ?? 0,
        manual: true,
      },
    ].slice(-100);
    this.state.rebalance = undefined;
    this.state.payout = this.payoutOf(rb, kind, meta, got0, got1, reward);
    this.save();
    await this.readNewPosition();
    const parts = [
      got0 > 0n ? this.fmt(got0, meta.token0) : undefined,
      got1 > 0n ? this.fmt(got1, meta.token1) : undefined,
      reward ? this.fmt(BigInt(rb.rewardKept!), reward) : undefined,
    ].filter(Boolean);
    const paid = parts.length ? `In dein Wallet: ${parts.join(', ')}.` : 'Es kam nichts heraus.';
    await this.out.notify(
      kind === 'claim'
        ? `✅ Erträge von Position #${this.idText(rb.oldTokenId)} abgeholt. ${paid}` + (this.state.payout ? ' Die App tauscht sie gleich in den gewählten Token.' : '')
        : `✅ Position #${this.idText(rb.oldTokenId)} ist um ${rb.share} % verringert${staked ? ' und wieder gestakt' : ''}. ${paid}` +
            (this.state.payout ? ' Die App tauscht das gleich in den gewählten Token.' : ''),
    );
  }

  /** What an exit, decrease or claim paid out, for the swap into `zapTo` (undefined without zapTo or without tokens). */
  private payoutOf(
    rb: RebalanceState,
    kind: Payout['kind'],
    meta: PoolMeta,
    got0: bigint,
    got1: bigint,
    reward: TokenInfo | undefined,
  ): Payout | undefined {
    if (!rb.zapTo) return undefined;
    const tokens = paidTokens(meta, got0, got1, reward, rb.rewardKept);
    return tokens.length ? { at: Date.now(), kind, zapTo: rb.zapTo, tokens } : undefined;
  }

  /**
   * Profit and loss: tokens of the pool that leave the position for the wallet (positive amounts) or come into it from
   * the wallet (negative), valued in the unit of the statistics. With the last price when none can be read now: unbooked
   * money would show as profit or loss for good. `kind`: paid in and taken out count for just holding as well, claimed
   * earnings do not.
   */
  private async recordPoolPayout(meta: PoolMeta, amount0: bigint, amount1: bigint, kind: 'in' | 'decrease' | 'claim', pool?: PoolView): Promise<void> {
    const stats = this.state.stats;
    if (!stats || (amount0 === 0n && amount1 === 0n)) return;
    const human0 = Number(formatUnits(amount0, meta.token0.decimals));
    const human1 = Number(formatUnits(amount1, meta.token1.decimals));
    const book = (price0: number, price1: number) => {
      const value = human0 * price0 + human1 * price1;
      stats.payout += value;
      if (!stats.earn) return;
      if (kind === 'in') paidIn(stats.earn, -human0, -human1, -value);
      else if (kind === 'decrease') takenOut(stats.earn, value, { price0, price1 });
    };
    if (stats.unit === 'USD') {
      const [usd0, usd1] = await Promise.all([this.usdNow(meta.token0.address), this.usdNow(meta.token1.address)]);
      if (usd0 !== undefined && usd1 !== undefined) book(usd0, usd1);
      return;
    }
    const now = pool ?? (await this.readPool(meta.address).catch(() => undefined));
    if (!now) return;
    book(humanPrice(sqrtPriceX96ToNumber(now.sqrtPriceX96), meta.token0.decimals, meta.token1.decimals), 1);
  }

  /** The last value of a position that is closed: what came out of it, after the swaps (its gas is booked already). */
  private async recordExit(meta: PoolMeta, got0: bigint, got1: bigint, now: number): Promise<void> {
    const stats = this.state.stats;
    if (!stats?.samples.length) return;
    let prices: [number | undefined, number | undefined];
    if (stats.unit === 'USD') prices = await Promise.all([this.usdNow(meta.token0.address), this.usdNow(meta.token1.address)]);
    else {
      // a pair without a dollar price: the record counts in token1, at the pool's price
      const pool = await this.readPool(meta.address).catch(() => undefined);
      prices = [pool && humanPrice(sqrtPriceX96ToNumber(pool.sqrtPriceX96), meta.token0.decimals, meta.token1.decimals), 1];
    }
    const [price0, price1] = prices;
    if (price0 === undefined || price1 === undefined) return;
    const value = Number(formatUnits(got0, meta.token0.decimals)) * price0 + Number(formatUnits(got1, meta.token1.decimals)) * price1;
    this.lastValue = sampleOf(stats, value, now);
    stats.samples.push(this.lastValue);
  }

  /** The operation's own swap moved the pool's price: that is nothing to wait out (src/price-trust.ts). */
  private trustOwnSwap(rb: RebalanceState, meta: PoolMeta, delta0: bigint, delta1: bigint): void {
    const { prices, swapPrice, swapTo } = rb;
    rb.swapTo = undefined;
    if (!prices || !swapPrice || delta0 === 0n || delta1 === 0n) return;
    const average = Math.abs(Number(formatUnits(delta1, meta.token1.decimals)) / Number(formatUnits(delta0, meta.token0.decimals)));
    rb.prices = afterOwnSwap(prices, swapPrice, average, delta0 > 0n, swapTo);
  }

  /** What a swap in the position's pool cost: what went in against what came out, at the pool's price right before it. */
  private async recordSwapCost(rb: RebalanceState, meta: PoolMeta, delta0: bigint, delta1: bigint): Promise<void> {
    const price = rb.swapPrice;
    rb.swapPrice = undefined;
    if (price === undefined) return;
    const [value0, value1] = [Number(formatUnits(delta0, meta.token0.decimals)) * price, Number(formatUnits(delta1, meta.token1.decimals))];
    const lost = -(value0 + value1);
    // a compound swaps little and more often: the range's reckoning is about rebalances
    if (rb.kind !== 'compound') this.state.swapShare = learnSwapShare(this.state.swapShare, lost, Math.max(-value0, -value1));
    const earn = this.state.stats?.earn;
    if (!earn) return;
    const unit = this.state.stats!.unit === 'USD' ? await this.usdNow(meta.token1.address) : 1;
    if (unit !== undefined && Number.isFinite(lost)) earn.swaps += lost * unit;
  }

  /**
   * Exit: the other token into the chosen one, in the position's own pool. Not when it is worth less than its gas,
   * nor when the pool would give much less than its price (thin): then it stays in the wallet and the user is told.
   */
  private async stepExitSwap(rb: RebalanceState): Promise<void> {
    const meta = await this.poolMeta(rb.pool);
    const target = rb.exitTo?.toLowerCase();
    if (!target) {
      await this.afterPayoutSwap(rb);
      return;
    }
    const zeroForOne = target === meta.token1.address.toLowerCase();
    const tokenIn = zeroForOne ? meta.token0 : meta.token1;
    const tokenOut = zeroForOne ? meta.token1 : meta.token0;
    const [balance0, balance1] = await this.balances(meta);
    const amountIn = zeroForOne ? min(BigInt(rb.budget0), balance0) : min(BigInt(rb.budget1), balance1);
    if (amountIn === 0n) {
      await this.afterPayoutSwap(rb);
      return;
    }
    const worth = await this.leftoverWorth(meta, zeroForOne ? amountIn : 0n, zeroForOne ? 0n : amountIn, EXIT_SWAP_GAS);
    if (worth && worth.value < 2 * worth.gas) {
      this.out.log(`${this.fmt(amountIn, tokenIn)} sind weniger wert als das Gas eines Tauschs: sie bleiben im Wallet.`);
      await this.afterPayoutSwap(rb);
      return;
    }
    const pool = await this.readPool(rb.pool);
    // somebody may have moved the price of a small pool (src/price-trust.ts): what the token brings elsewhere counts then
    const { usd0, usd1 } = await this.elsewhere(meta);
    const gap = marketGap(this.poolPrice(meta, pool), usd0, usd1);
    const cheap = gap !== undefined && isOffMarket(gap, pool.fee) && zeroForOne === gap < 0;
    const inPool = this.spotEstimate(pool, zeroForOne, amountIn);
    const spot = cheap ? toBigIntFloor(Number(inPool) * (gap < 0 ? 1 / (1 + gap) : 1 + gap), 1n << 255n) : inPool;
    // a protection gets the money out of a falling token; by hand there is time to look for a better way
    const most = rb.exitReason ? EXIT_MAX_IMPACT_PERCENT : this.limitOf(meta, pool).steady ? EXIT_STEADY_IMPACT_PERCENT : EXIT_HAND_IMPACT_PERCENT;
    const enough = (out: bigint) => out * 100n >= spot * BigInt(100 - most);
    let tooDear: HookCostError | undefined;
    const [quote, way] = await Promise.all([
      this.quote(meta, zeroForOne, amountIn).catch((error: unknown) => {
        if (!(error instanceof HookCostError)) throw error;
        tooDear = error;
        return undefined;
      }),
      this.pairRoute(rb, meta, pool, zeroForOne, amountIn),
    ]);
    if (way && enough(way.route.amountOut) && (await this.swapPairWith(rb, meta, pool, way))) return;
    if (tooDear) throw tooDear;
    const params = {
      tokenIn: tokenIn.address,
      tokenOut: tokenOut.address,
      key: meta.key,
      recipient: this.account,
      deadline: await this.deadline(),
      amountIn,
      amountOutMinimum: 0n,
    };
    let expectedOut = quote?.amountOut;
    if (expectedOut === undefined && !this.v4) {
      await this.ensureSpender(rb, tokenIn, this.cfg.swapRouter, amountIn, 'Router');
      expectedOut = await this.simulate(() => this.dex.swapStatic(this.router, params, this.account), {
        to: this.cfg.swapRouter,
        data: this.dex.swapData(params),
      });
    }
    // the spot price less the fee: what is missing beyond it is the price impact in this pool
    if (expectedOut === undefined || !enough(expectedOut)) {
      const loss = expectedOut === undefined || spot === 0n ? undefined : Number(((spot - expectedOut) * 10_000n) / spot) / 100;
      this.out.warn(
        (cheap ? `${offMarketText(gap)}: Der Pool ${meta.token0.symbol}/${meta.token1.symbol} ist kein guter Ort` : `Der Pool ${meta.token0.symbol}/${meta.token1.symbol} ist zu dünn`) +
          `, um ${this.fmt(amountIn, tokenIn)} zu tauschen` +
          (loss === undefined ? '' : ` (${loss.toLocaleString('de-DE', { maximumFractionDigits: 2 })} % unter dem ${cheap ? 'Marktpreis' : 'Preis'})`) +
          `. ${tokenIn.symbol} bleibt im Wallet; im Reiter Swap findet die App den besten Weg über alle DEXe.`,
      );
      await this.afterPayoutSwap(rb);
      return;
    }
    const permit = await this.ensureSpender(rb, tokenIn, this.cfg.swapRouter, amountIn, 'Router');
    params.amountOutMinimum = applySlippage(expectedOut, this.slippageFor(meta, pool, { zeroForOne, amountIn }, expectedOut));
    const label = `Tausche ${this.fmt(amountIn, tokenIn)} gegen mindestens ${this.fmt(params.amountOutMinimum, tokenOut)}`;
    const request = {
      to: this.cfg.swapRouter,
      data: this.v4
        ? v4SwapData({
            key: meta.v4!,
            zeroForOne,
            amountIn,
            amountOutMinimum: params.amountOutMinimum,
            weth: this.v4.weth,
            deadline: params.deadline,
            hopPrice: this.v4.hopPrice,
            permit,
          })
        : this.dex.swapData(params),
    };
    rb.swapPrice = this.poolPrice(meta, pool);
    const receipt = await this.sendSwap(rb, 'swap', label, request);
    await this.complete(rb, 'swap', receipt);
  }

  /** The exit is done: the tokens are the wallet's own now (no leftovers of the bot), the empty position leaves the app. */
  private async finishExit(rb: RebalanceState): Promise<void> {
    const meta = await this.poolMeta(rb.pool);
    const [balance0, balance1] = await this.balances(meta);
    const got0 = min(BigInt(rb.budget0), balance0);
    const got1 = min(BigInt(rb.budget1), balance1);
    const now = Date.now();
    this.state.history = [
      ...this.state.history,
      {
        kind: 'exit' as const,
        at: now,
        oldTokenId: rb.oldTokenId,
        newTokenId: rb.oldTokenId,
        tickLower: rb.tickLower ?? 0,
        tickUpper: rb.tickUpper ?? 0,
        manual: true,
      },
    ].slice(-100);
    const reward = rb.rewardKept && rb.rewardToken ? await this.tokenInfo(getAddress(rb.rewardToken)).catch(() => undefined) : undefined;
    await this.recordExit(meta, got0, got1, now);
    this.state.rebalance = undefined;
    this.state.leftover0 = '0';
    this.state.leftover1 = '0';
    this.state.outOfRangeSince = undefined;
    const paid = paidTokens(meta, got0, got1, reward, rb.rewardKept);
    this.state.exited = { at: now, reason: rb.exitReason, ...(paid.length ? { paid } : {}) };
    this.state.payout = this.payoutOf(rb, 'exit', meta, got0, got1, reward);
    this.save();
    const parts = [
      got0 > 0n ? this.fmt(got0, meta.token0) : undefined,
      got1 > 0n ? this.fmt(got1, meta.token1) : undefined,
      reward ? this.fmt(BigInt(rb.rewardKept!), reward) : undefined,
    ].filter(Boolean);
    await this.out.notify(
      `✅ Position #${this.idText(rb.oldTokenId)} (${meta.token0.symbol}/${meta.token1.symbol}) ist aufgelöst. ` +
        (parts.length ? `In deinem Wallet: ${parts.join(', ')}.` : 'Nichts übrig.') +
        (this.state.payout ? ' Die App tauscht das gleich in den gewählten Token.' : '') +
        ' Der Bot verwaltet sie nicht mehr, die App nimmt sie gleich aus der Liste.',
    );
  }

  // ---------------------------------------------------------------- rebalance steps

  private async runRebalance(): Promise<void> {
    const started = Date.now();
    let retries = 0;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const rb = this.state.rebalance;
      if (!rb || this.paused) return;
      if (rb.retryAt) {
        if (Date.now() < rb.retryAt) {
          this.throttledLog(
            `${this.operationName(rb)} pausiert bis ${clockTime(rb.retryAt)} (${rb.retryReason ?? 'Preis zu unruhig'}). ` +
              `${this.hints.goOnNow}`,
            'retry-at',
          );
          return;
        }
        rb.retryAt = undefined;
        rb.retryReason = undefined;
        this.save();
      }
      if (Date.now() - started > RUN_BUDGET_MS) {
        this.out.log(`${this.operationName(rb)} läuft schon ${durationText((Date.now() - started) / 1000)}, ich mache gleich weiter.`);
        return;
      }
      try {
        if (rb.pendingTx) {
          // not mined yet: this run waits for it (and sends it again with higher fees after a while) instead of
          // ending, since in the background the next check can come minutes late
          const looked = Date.now();
          if (!(await this.settlePending(rb)) && Date.now() - looked < 2000) await sleep(2000);
          continue;
        }
        // what the user asked for (an exit protects the money) does not wait for gas below the limit
        if (!this.userOperation(rb) && !(await this.gasAcceptable())) return;
        // the next step reads what the last transaction changed: an RPC that lags behind is waited for first
        await this.chain.caughtUp();
        // Fables pools with native ETH: what came in as ETH is WETH again before a step that works with WETH
        if (this.holdsNative(rb) && !this.keepsNative(rb)) {
          await this.wrapNative(rb);
          continue;
        }
        // gas for the rest of the operation: bought from the budget once it is in the wallet (see topUpNeeded)
        if (rb.gasTopUp) await this.stepGasTopUp(rb);
        else if (!rb.gasChecked && rb.gasCheckedStep !== rb.step && this.mayBuyGas(rb, false)) await this.checkGasForRest(rb);
        else switch (rb.step) {
          case 'unstake':
            await this.stepUnstake(rb);
            break;
          case 'withdraw':
            await this.stepWithdraw(rb);
            break;
          case 'collect':
            await this.stepCollect(rb);
            break;
          case 'swapReward':
            await this.stepSwapReward(rb);
            break;
          case 'swap':
            await this.stepSwap(rb);
            break;
          case 'mint':
            await this.stepMint(rb);
            break;
          case 'increase':
            await this.stepIncrease(rb);
            break;
          case 'stake':
            await this.stepStake(rb);
            break;
          case 'claim':
            await this.stepClaim(rb);
            break;
        }
        this.failures = 0;
        this.noAnswer = 0;
        retries = 0;
        rb.failurePauses = undefined;
        if (rb.gasShort) {
          rb.gasShort = undefined;
          rb.gasShortTold = undefined;
          this.save();
        }
      } catch (error) {
        if (error instanceof GasShortError) {
          // too little of the gas coin is no failure of the step: the rewards wait, gas comes from the budget, or the
          // operation waits for the user to send some (asking costs nothing: the transaction is not sent)
          await this.onGasShort(rb, error);
          if (this.paused || this.state.rebalance !== rb || rb.retryAt) return;
          continue;
        }
        if (error instanceof PendingError) {
          // sent, but no receipt yet (or no clear answer when sending): settlePending finds out what happened
          this.out.log('Transaktion noch nicht bestätigt, ich prüfe gleich weiter.');
          continue;
        }
        if (error instanceof SaveError) {
          this.out.warn(`${error.message}. Ich halte hier an und versuche es beim nächsten Durchlauf wieder.`);
          return;
        }
        const pause = RETRY_PAUSES_MS[retries];
        await this.handleFailure(rb, error, pause);
        if (pause === undefined || this.paused || this.state.rebalance !== rb || rb.retryAt) return;
        retries++;
        await sleep(pause);
      }
    }
  }

  private async stepUnstake(rb: RebalanceState): Promise<void> {
    if (this.fables) {
      await this.unstakeFables(rb);
      return;
    }
    if (this.nest && !rb.claimedFarm) {
      // Nest, first step of a rebalance, compound or exit: the wallet's NEST (the position itself is never staked)
      if (await this.claimNest(rb, 'unstake')) return;
      rb.claimedFarm = true;
      this.save();
    }
    if (this.nest) {
      rb.step = this.afterUnstake(rb);
      this.save();
      return;
    }
    if (this.farming) {
      await this.unfarm(rb, this.farming);
      return;
    }
    if (this.chef) {
      await this.leaveChef(rb, this.chef);
      return;
    }
    const tokenId = BigInt(rb.oldTokenId);
    const holder = await this.holderOf(tokenId);
    if (holder === rb.gauge && !(await this.stakedForMe(rb.gauge, tokenId))) {
      // unstaked by hand, sent away and staked there: the gauge would refuse to give it to this wallet
      await this.abortIfGone(rb, tokenId, holder, true);
      return;
    }
    if (holder !== rb.gauge) {
      // unstaked by hand: carry on with the next step, unless the position left the wallet too
      if (await this.abortIfGone(rb, tokenId, holder)) return;
      rb.step = rb.kind === 'compound' ? (rb.rewardAmount ? 'swapReward' : 'swap') : 'withdraw';
      this.save();
      return;
    }
    const receipt = await this.send(rb, 'unstake', `Position aus dem Gauge holen (${this.rewardSymbol()}-Rewards gehen an dein Wallet)`, {
      to: rb.gauge,
      // Hybra: the rewards come as rHYBR, redeemed for HYBR in the same call
      data: this.hybra ? hybraWithdrawData(tokenId) : gaugeIface.encodeFunctionData('withdraw', [tokenId]),
    });
    await this.complete(rb, 'unstake', receipt);
  }

  /**
   * Algebra farming: a rebalance (or a compound that ends unstaked) leaves the farm, a compound that stays staked
   * only collects the rewards (increaseLiquidity works in the farm). Both pay the rewards out in the same
   * transaction. A position that left the farm by hand goes on to the next step.
   */
  private async unfarm(rb: RebalanceState, farming: AlgebraFarming): Promise<void> {
    const tokenId = BigInt(rb.oldTokenId);
    if (await this.abortIfGone(rb, tokenId, await this.holderOf(tokenId))) return;
    const blockTag = this.chain.readTag;
    const key = (await farming.isFarmed(tokenId, blockTag)) ? await farming.farmedKey(tokenId, blockTag) : undefined;
    if (!key) {
      this.farmedKeys.delete(tokenId);
      rb.step = this.afterUnstake(rb);
      this.save();
      return;
    }
    const keep = rb.kind === 'compound' && rb.stakeAfter;
    const meta = await this.poolMeta(rb.pool);
    // the bonus token is paid out only where it goes into the position (Thena's WBNB in a WBNB pool, say): one
    // reward token is swapped per operation, another bonus stays booked at the farm (claimable on the DEX's site)
    const bonus = [meta.token0.address, meta.token1.address].includes(key.bonusRewardToken);
    const tokens = claimTokens(key, bonus);
    const symbol = this.rewardSymbol();
    const receipt = await this.send(
      rb,
      'unstake',
      keep ? `${symbol}-Rewards abholen (die Position bleibt in der Farm)` : `Position aus der Farm nehmen (${symbol}-Rewards gehen an dein Wallet)`,
      {
        to: farming.center,
        data: keep ? farming.collectData(key, tokenId, this.account, tokens) : farming.exitData(key, tokenId, this.account, tokens),
      },
    );
    await this.complete(rb, 'unstake', receipt);
  }

  /**
   * PancakeSwap V3: a rebalance (or a compound that ends unfarmed) takes the position out of the MasterChef (withdraw:
   * the NFT and its CAKE come back), a compound that stays farmed harvests the CAKE and collects the fees in one
   * multicall at the MasterChef, the position stays in. A position taken out by hand goes on to the next step.
   */
  private async leaveChef(rb: RebalanceState, chef: MasterChef): Promise<void> {
    const tokenId = BigInt(rb.oldTokenId);
    const holder = await this.holderOf(tokenId);
    if (holder !== chef.address) {
      if (await this.abortIfGone(rb, tokenId, holder)) return;
      rb.step = rb.kind === 'compound' ? 'collect' : 'withdraw';
      this.save();
      return;
    }
    if ((await chef.userOf(tokenId, this.chain.readTag)) !== this.account) {
      // taken out by hand, sent away and farmed there: the MasterChef would refuse it to this wallet
      await this.abortIfGone(rb, tokenId, holder, true);
      return;
    }
    const keep = rb.kind === 'compound' && rb.stakeAfter;
    const symbol = this.rewardSymbol();
    const receipt = await this.send(
      rb,
      'unstake',
      keep
        ? `${symbol}-Rewards und Gebühren abholen (die Position bleibt in der Farm)`
        : `Position aus der Farm nehmen (${symbol}-Rewards gehen an dein Wallet)`,
      { to: chef.address, data: keep ? harvestAndCollectData(tokenId, this.account) : chefWithdrawData(tokenId, this.account) },
    );
    await this.complete(rb, 'unstake', receipt);
  }

  /** The step after the unstake: the compound of a farmed position collects its fees first (it keeps earning them). */
  private afterUnstake(rb: RebalanceState): Step {
    if (rb.kind !== 'compound') return 'withdraw';
    // Algebra farming and Fables: a compound collects the fees next (a farmed position keeps them; Fables has fees
    // booked for unstaked shares)
    if (this.farming || this.fables || this.nest) return 'collect';
    // the MasterChef: a compound that stays farmed has its fees already, one that leaves collects them now
    if (this.chef && !rb.stakeAfter) return 'collect';
    return rb.rewardAmount ? 'swapReward' : 'swap';
  }

  private async stepWithdraw(rb: RebalanceState): Promise<void> {
    const tokenId = BigInt(rb.oldTokenId);
    const holder = await this.holderOf(tokenId);
    if (await this.abortIfGone(rb, tokenId, holder)) return;
    // a decrease of a position farmed in the MasterChef goes through it (the position stays farmed)
    const manager = this.managerFor(holder);
    if (this.fables) {
      await this.withdrawFables(rb, tokenId);
      return;
    }
    if (this.v4) {
      await this.withdrawV4(rb, tokenId);
      return;
    }
    const position = await this.npm.positions(tokenId);
    const liquidity: bigint = position.liquidity;
    if (liquidity === 0n && position.tokensOwed0 === 0n && position.tokensOwed1 === 0n) {
      // emptied outside the bot (e.g. by hand on aero.xyz): its tokens are no longer the bot's to move
      this.state.rebalance = undefined;
      this.state.outOfRangeSince = undefined;
      this.save();
      await this.out.notify(
        `Position #${this.idText(tokenId)} ist leer, sie wurde wohl von Hand aufgelöst. Ich breche den Rebalance ab und ` +
          `rühre die Tokens im Wallet nicht an. ${this.hints.newPosition}`,
      );
      return;
    }
    const deadline = await this.deadline();
    const calls: string[] = [];
    // a decrease takes its share of the liquidity (basis points), everything else all of it
    const remove = rb.kind === 'decrease' ? (liquidity * BigInt(Math.round((rb.share ?? 0) * 100))) / 10_000n : liquidity;
    if (remove > 0n) {
      const simulated = { tokenId, liquidity: remove, amount0Min: 0n, amount1Min: 0n, deadline };
      const [expected, pool] = await Promise.all([
        this.simulate(
          () => manager.contract.decreaseLiquidity.staticCall(simulated, { from: this.account }) as Promise<{ amount0: bigint; amount1: bigint }>,
          { to: manager.address, data: npmIface.encodeFunctionData('decreaseLiquidity', [simulated]) },
        ),
        this.readPool(rb.pool),
      ]);
      const mins = this.withdrawMins(expected, remove, pool, Number(position.tickLower), Number(position.tickUpper));
      calls.push(
        npmIface.encodeFunctionData('decreaseLiquidity', [
          { tokenId, liquidity: remove, amount0Min: mins.amount0, amount1Min: mins.amount1, deadline },
        ]),
      );
    }
    calls.push(
      npmIface.encodeFunctionData('collect', [
        { tokenId, recipient: this.account, amount0Max: MAX_UINT128, amount1Max: MAX_UINT128 },
      ]),
    );
    // Pharaoh: the position's rewards come with it (the old position stays as an empty NFT, so nothing is lost); a
    // decrease leaves them on the position that stays
    const claim = rb.kind === 'decrease' ? undefined : await this.claimCall(rb.pool, tokenId);
    const what = rb.kind === 'decrease' ? `${rb.share} % der Liquidität abziehen` : 'Liquidität abziehen';
    const receipt = await this.withOrWithoutClaim(
      rb,
      'withdraw',
      calls,
      claim,
      `${what}, Gebühren und ${this.dex.positionRewards?.symbol}-Rewards einsammeln`,
      `${what} und Gebühren einsammeln${manager.address === this.cfg.positionManager ? '' : ' (die Position bleibt in der Farm)'}`,
      tokenId,
      manager.address,
    );
    await this.complete(rb, 'withdraw', receipt);
  }

  /**
   * Sends the position manager's multicall of `calls`, with Pharaoh's/Ramses' claim of the position's rewards at the
   * end. Where the claim makes it larger than a block of the chain holds (a Ramses position on HyperEVM that has not
   * been touched for a while), it goes without: the rewards stay on the position and can be claimed on the DEX's site.
   */
  private async withOrWithoutClaim(
    rb: RebalanceState,
    kind: TxKind,
    calls: string[],
    claim: string | undefined,
    labelWithClaim: string,
    label: string,
    tokenId: bigint,
    to = this.cfg.positionManager,
  ): Promise<TransactionReceipt> {
    const request = (list: string[]) => ({
      to,
      data: list.length === 1 ? list[0]! : npmIface.encodeFunctionData('multicall', [list]),
    });
    if (!claim) return this.send(rb, kind, label, request(calls));
    try {
      return await this.send(rb, kind, labelWithClaim, request([...calls, claim]));
    } catch (error) {
      if (!(error instanceof BlockGasError)) throw error;
      const site = dexInfo(this.dex.id).url.replace(/^https:\/\/(www\.)?/, '');
      this.out.warn(
        `${error.message} Ohne das Abholen der ${this.dex.positionRewards!.symbol}-Rewards passt sie: Die Rewards bleiben ` +
          `an Position #${this.idText(tokenId)}, du kannst sie auf ${site} abholen.`,
      );
      return this.send(rb, kind, label, request(calls));
    }
  }

  /** Uniswap V4: decrease to 0 and take both tokens (the fees come with it); the native coin comes as WETH. */
  private async withdrawV4(rb: RebalanceState, tokenId: bigint): Promise<void> {
    const v4 = this.v4!;
    const position = await v4.position(tokenId);
    if (!position || position.liquidity === 0n) {
      // emptied outside the bot (by hand on app.uniswap.org): V4 pays fees with every change, nothing is left
      this.state.rebalance = undefined;
      this.state.outOfRangeSince = undefined;
      this.save();
      await this.out.notify(
        `Position #${this.idText(tokenId)} ist leer, sie wurde wohl von Hand aufgelöst. Ich breche den Rebalance ab und ` +
          `rühre die Tokens im Wallet nicht an. ${this.hints.newPosition}`,
      );
      return;
    }
    const meta = await this.poolMeta(rb.pool);
    const pool = await this.readPool(rb.pool);
    // a decrease takes its share of the liquidity (basis points), everything else all of it
    const remove =
      rb.kind === 'decrease' ? (position.liquidity * BigInt(Math.round((rb.share ?? 0) * 100))) / 10_000n : position.liquidity;
    const expected = amountsForLiquidityExact(
      remove,
      pool.sqrtPriceX96,
      sqrtPriceX96AtTick(position.tickLower),
      sqrtPriceX96AtTick(position.tickUpper),
      false,
    );
    const mins = this.withdrawMins(expected, remove, pool, position.tickLower, position.tickUpper);
    const data = withdrawData({
      tokenId,
      liquidity: remove,
      amount0Min: mins.amount0,
      amount1Min: mins.amount1,
      key: meta.v4!,
      weth: v4.weth,
      deadline: await this.deadline(),
    });
    const label = rb.kind === 'decrease' ? `${rb.share} % der Liquidität abziehen und Gebühren einsammeln` : 'Liquidität abziehen und Gebühren einsammeln';
    const receipt = await this.send(rb, 'withdraw', label, { to: this.cfg.positionManager, data });
    await this.complete(rb, 'withdraw', receipt);
  }

  private async stepCollect(rb: RebalanceState): Promise<void> {
    if (this.fables) {
      // after a withdraw the wallet holds no shares any more, but the fees booked for it: no check of the holder
      await this.collectFables(rb);
      return;
    }
    const holder = await this.holderOf(BigInt(rb.oldTokenId));
    if (await this.abortIfGone(rb, BigInt(rb.oldTokenId), holder)) return;
    if (this.v4) {
      // a change of 0 liquidity pays out the fees
      const meta = await this.poolMeta(rb.pool);
      const data = withdrawData({
        tokenId: BigInt(rb.oldTokenId),
        liquidity: 0n,
        amount0Min: 0n,
        amount1Min: 0n,
        key: meta.v4!,
        weth: this.v4.weth,
        deadline: await this.deadline(),
      });
      const receipt = await this.send(rb, 'collect', 'Gebühren einsammeln', { to: this.cfg.positionManager, data });
      await this.complete(rb, 'collect', receipt);
      return;
    }
    const collect = npmIface.encodeFunctionData('collect', [
      { tokenId: BigInt(rb.oldTokenId), recipient: this.account, amount0Max: MAX_UINT128, amount1Max: MAX_UINT128 },
    ]);
    if (this.farming && (await this.nothingToCollect(BigInt(rb.oldTokenId)))) {
      // the voters get all swap fees of most farmed pools: no transaction for nothing
      rb.step = rb.rewardAmount ? 'swapReward' : 'swap';
      this.save();
      return;
    }
    const claim = await this.claimCall(rb.pool, BigInt(rb.oldTokenId));
    const receipt = await this.withOrWithoutClaim(
      rb,
      'collect',
      [collect],
      claim,
      `Gebühren und ${this.dex.positionRewards?.symbol}-Rewards einsammeln`,
      'Gebühren einsammeln',
      BigInt(rb.oldTokenId),
      this.managerFor(holder).address,
    );
    await this.complete(rb, 'collect', receipt);
  }

  /** True if the position has no fees to collect (checked by a static call of collect). */
  private async nothingToCollect(tokenId: bigint): Promise<boolean> {
    const owed = (await this.npm.collect.staticCall(
      { tokenId, recipient: this.account, amount0Max: MAX_UINT128, amount1Max: MAX_UINT128 },
      { from: this.account, blockTag: this.chain.readTag },
    )) as { amount0: bigint; amount1: bigint };
    return owed.amount0 === 0n && owed.amount1 === 0n;
  }

  /** Swaps the AERO paid out on unstake into one of the pool's tokens (best direct pool), so it is reinvested. */
  private async stepSwapReward(rb: RebalanceState): Promise<void> {
    const meta = await this.poolMeta(rb.pool);
    if (rb.rewardHub && rb.rewardHubAmount !== undefined) {
      await this.swapHubReward(rb, meta);
      return;
    }
    // planned anew (a first swap over a hub that was planned but never sent is forgotten)
    rb.rewardHub = undefined;
    const reward = await this.tokenInfo(getAddress(rb.rewardToken!));
    // with the rewards of earlier operations that were not worth their swap yet
    const amount = await this.rewardAmountOf(rb, reward);
    if (rb.zapTo && amount > 0n) {
      // the app swaps the whole payout into the chosen token: a swap into the pool's tokens first would be one too many
      await this.recordPayout(reward, amount);
      rb.rewardKept = (BigInt(rb.rewardKept ?? '0') + amount).toString();
      rb.rewardAmount = undefined;
      this.dropCarry(reward.address);
      rb.step = 'swap';
      this.save();
      return;
    }
    if (this.fables && amount > 0n) {
      await this.swapFablesReward(rb, reward, amount, meta);
      return;
    }
    // a few cents of rewards (a narrow range rebalances often) are not worth the gas of their swap: kept for the next
    // rebalance (a compound, an exit or a decrease is there for the rewards: they go now)
    if (amount > 0n && rb.kind === undefined && !(await this.rewardWorthSwapping(rb, reward, amount))) return;
    const direct = amount > 0n ? await this.rewardRoute(reward, amount, meta) : undefined;
    const hub = amount > 0n ? await this.hubRewardRoute(reward, amount, meta, direct) : undefined;
    const { best: better, silent } = amount > 0n ? await this.aggregatorRewardRoute(reward, amount, meta, hub ?? direct) : {};
    const [best, into] = better ? [better.route.amountOut, better.tokenOut] : hub ? [hub.amountOut, hub.tokenOut] : [direct?.amountOut, direct?.tokenOut];
    const poor = best !== undefined && into ? await this.rewardLoss(reward, amount, into, best) : undefined;
    if (poor !== undefined) {
      await this.leaveReward(rb, reward, amount, `${this.fmt(amount, reward)} brächten beim Tausch gerade ${poor.toLocaleString('de-DE', { maximumFractionDigits: 1 })} % weniger, als sie wert sind.`);
      return;
    }
    if (better) {
      const failure = await this.swapRewardWith(rb, reward, amount, better);
      if (!failure) return;
      if (!better.ownDoes) return this.retryReward(rb, reward, amount, failure);
      this.out.warn(`Tausch über ${better.aggregator.name} ging nicht (${describeError(failure)}). Ich tausche in den Pools von ${this.dex.name}.`);
    } else if (silent && !direct && !hub) {
      return this.retryReward(rb, reward, amount, silent);
    }
    if (hub) {
      // first of two swaps: the reward into the hub token, the second follows in the same step
      rb.rewardHub = hub.hub.address;
      rb.rewardHubAmount = undefined;
      this.save();
      this.out.log(
        `Kein direkter Pool von ${reward.symbol} zu ${meta.token0.symbol} oder ${meta.token1.symbol}` +
          (direct ? ' mit gutem Kurs' : '') +
          `: Tausch in zwei Schritten über ${hub.hub.symbol} (erwartet ${this.fmt(hub.amountOut, hub.tokenOut)}).`,
      );
      await this.ensureAllowance(rb, reward, this.cfg.swapRouter, amount, 'Router');
      const params = {
        tokenIn: reward.address,
        tokenOut: hub.hub.address,
        key: hub.key,
        recipient: this.account,
        deadline: await this.deadline(),
        amountIn: amount,
        amountOutMinimum: applySlippage(hub.hubAmount, this.cfg.slippagePercent),
      };
      const label = `Tausche ${this.fmt(amount, reward)} gegen mindestens ${this.fmt(params.amountOutMinimum, hub.hub)} (1. Schritt)`;
      const receipt = await this.sendSwap(rb, 'swapReward', label, { to: this.cfg.swapRouter, data: this.dex.swapData(params) });
      await this.complete(rb, 'swapReward', receipt);
      return;
    }
    const route = direct;
    if (!route) {
      this.dropCarry(reward.address);
      if (amount > 0n) {
        await this.recordPayout(reward, amount);
        this.out.warn(
          `Für ${this.fmt(amount, reward)} gibt es keinen Pool zu ${meta.token0.symbol} oder ${meta.token1.symbol}` +
            ' (auch nicht über WETH oder einen Stablecoin). Die Rewards bleiben in deinem Wallet.',
        );
      }
      rb.rewardAmount = undefined;
      rb.step = 'swap';
      this.save();
      return;
    }
    await this.ensureAllowance(rb, reward, this.cfg.swapRouter, amount, 'Router');
    const params = {
      tokenIn: reward.address,
      tokenOut: route.tokenOut.address,
      key: route.key,
      recipient: this.account,
      deadline: await this.deadline(),
      amountIn: amount,
      amountOutMinimum: applySlippage(route.amountOut, this.cfg.slippagePercent),
    };
    const label = `Tausche ${this.fmt(amount, reward)} gegen mindestens ${this.fmt(params.amountOutMinimum, route.tokenOut)}`;
    const request = { to: this.cfg.swapRouter, data: this.dex.swapData(params) };
    const receipt = await this.sendSwap(rb, 'swapReward', label, request);
    await this.complete(rb, 'swapReward', receipt);
  }

  /**
   * Second swap of a reward that went over a hub token: what the first swap brought into token0 or token1 (planned
   * anew at today's price). Without a pool now the hub token stays in the wallet (booked as paid out).
   */
  private async swapHubReward(rb: RebalanceState, meta: PoolMeta): Promise<void> {
    const hub = await this.tokenInfo(getAddress(rb.rewardHub!));
    const balance: bigint = await new Contract(hub.address, ERC20_ABI, this.chain.provider).balanceOf(this.account, {
      blockTag: this.chain.readTag,
    });
    const amount = min(BigInt(rb.rewardHubAmount!), balance);
    const route = amount > 0n ? await this.rewardRoute(hub, amount, meta) : undefined;
    if (!route) {
      if (amount > 0n) {
        await this.recordPayout(hub, amount);
        this.out.warn(`Für ${this.fmt(amount, hub)} gibt es gerade keinen Pool zu ${meta.token0.symbol} oder ${meta.token1.symbol}. Sie bleiben in deinem Wallet.`);
      }
      rb.rewardHub = undefined;
      rb.rewardHubAmount = undefined;
      rb.rewardAmount = undefined;
      rb.step = 'swap';
      this.save();
      return;
    }
    await this.ensureAllowance(rb, hub, this.cfg.swapRouter, amount, 'Router');
    const params = {
      tokenIn: hub.address,
      tokenOut: route.tokenOut.address,
      key: route.key,
      recipient: this.account,
      deadline: await this.deadline(),
      amountIn: amount,
      amountOutMinimum: applySlippage(route.amountOut, this.cfg.slippagePercent),
    };
    const label = `Tausche ${this.fmt(amount, hub)} gegen mindestens ${this.fmt(params.amountOutMinimum, route.tokenOut)} (2. Schritt)`;
    const receipt = await this.sendSwap(rb, 'swapReward', label, { to: this.cfg.swapRouter, data: this.dex.swapData(params) });
    await this.complete(rb, 'swapReward', receipt);
  }

  private async stepSwap(rb: RebalanceState): Promise<void> {
    if (rb.kind === 'exit' || rb.kind === 'decrease') {
      await this.stepExitSwap(rb);
      return;
    }
    const meta = await this.poolMeta(rb.pool);
    const pool = await this.readPool(rb.pool);
    let range: { tickLower: number; tickUpper: number };
    // a compound and a top-up of the new position keep the range
    const fixed = rb.kind === 'compound' || rb.topUps !== undefined;
    if (!fixed && (await this.waitsForPrice(rb, meta, pool))) return;
    let old = { tickLower: 0, tickUpper: 0 };
    if (fixed) {
      range = { tickLower: rb.tickLower!, tickUpper: rb.tickUpper! };
    } else {
      // the old position only counts without a start or manual range; this rebalance emptied it, and it may even
      // be gone by now (burned by hand on aero.xyz)
      if (!this.cfg.range && this.state.start?.percent === undefined) {
        old = await this.positionTicks(BigInt(rb.oldTokenId));
      }
      if (this.cfg.autoRange && rb.autoPercent === undefined) {
        rb.autoPercent = (await this.chooseAutoPercent(rb, meta, pool)) ?? 0;
        this.save();
      }
      range = this.targetRange(pool.tick, meta, old.tickLower, old.tickUpper);
      rb.tickLower = range.tickLower;
      rb.tickUpper = range.tickUpper;
      this.save();
      const percents = this.rangePercents(old.tickLower, old.tickUpper);
      const note = gridRangeNote(percents.below, percents.above, range.tickLower, range.tickUpper, meta.tickSpacing);
      if (note) this.out.log(note);
    }
    const next: Step = fixed ? 'increase' : 'mint';
    if (BigInt(rb.budget0) === 0n && BigInt(rb.budget1) === 0n) {
      rb.step = next;
      this.save();
      return;
    }
    if (fixed && !isInRange(pool.tick, range.tickLower, range.tickUpper)) {
      // the price left the range during the compound: a swap now would be undone by the coming rebalance,
      // the increase takes what fits and keeps the rest as leftovers for that rebalance
      this.out.log('Der Preis ist gerade außerhalb der Range: kein Tausch, der nächste Rebalance verteilt den Rest.');
      rb.step = next;
      this.save();
      return;
    }

    // a compound or top-up adds a little to a position: a swap is worth its gas (and the approvals it needs) only
    // if it is noticeable against the whole position, not just against the little that is added
    const held = fixed ? await this.heldValue(rb, pool) : 0;
    // offers of the aggregators for the amount without any price impact, asked while the own pool's swap is planned
    const plain = estimateSwap(
      Number(rb.budget0),
      Number(rb.budget1),
      sqrtPriceX96ToNumber(pool.sqrtPriceX96),
      sqrtPriceAtTick(range.tickLower),
      sqrtPriceAtTick(range.tickUpper),
      pool.fee / 1_000_000,
    );
    const offered = this.pairRoute(rb, meta, pool, plain.zeroForOne, toBigIntFloor(plain.amountIn, BigInt(plain.zeroForOne ? rb.budget0 : rb.budget1)));
    let swap: SwapDecision | null;
    try {
      swap = await this.planSwap(meta, pool, range.tickLower, range.tickUpper, BigInt(rb.budget0), BigInt(rb.budget1), held);
    } catch (error) {
      if (!(error instanceof HookCostError)) throw error;
      // the hook of the own pool takes too much: only over an aggregator, else the step waits (tokens in the wallet)
      const around = await offered;
      if (around && (await this.tooDear(rb, meta, pool, around, around.route.amountOut, next))) return;
      if (around && (await this.swapPairWith(rb, meta, pool, around))) return;
      throw error;
    }
    const way = swap ? await offered : undefined;
    // the best offer there is, and it costs too much: the own pool takes more still
    if (way && (await this.tooDear(rb, meta, pool, way, way.route.amountOut, next))) return;
    // the own pool's price stays where it is: the range around the price now
    if (way && (await this.swapPairWith(rb, meta, pool, way))) return;
    if (!fixed && swap?.sqrtPriceX96After) {
      // The swap itself moves the price (a lot in a thin pool). A range around the price before it would start
      // off centre, or even miss the price, and the mint would have to plan again: centred on the price after it.
      const tickAfter = tickAtSqrtPriceX96(swap.sqrtPriceX96After);
      const centred = this.targetRange(tickAfter, meta, old.tickLower, old.tickUpper);
      if (
        (centred.tickLower !== range.tickLower || centred.tickUpper !== range.tickUpper) &&
        isInRange(pool.tick, centred.tickLower, centred.tickUpper)
      ) {
        const again = await this.planSwap(meta, pool, centred.tickLower, centred.tickUpper, BigInt(rb.budget0), BigInt(rb.budget1));
        if (again) {
          range = centred;
          swap = again;
          rb.tickLower = range.tickLower;
          rb.tickUpper = range.tickUpper;
          this.save();
        }
      }
    }
    if (swap) swap = await this.limitSwap(rb, meta, pool, range, swap);
    if (swap?.amountOut !== undefined && (await this.tooDear(rb, meta, pool, swap, swap.amountOut, next))) return;
    if (!swap) {
      this.out.log('Kein Swap nötig, das Verhältnis passt schon.');
      rb.swapDoubt = undefined;
      rb.step = next;
      this.save();
      return;
    }
    if (swap.zeroForOne && this.holdsNative(rb)) {
      // Fables with native ETH: the swap sells WETH, the ETH of the operation is WETH again first (then planned anew)
      await this.wrapNative(rb);
      return;
    }
    const tokenIn = swap.zeroForOne ? meta.token0 : meta.token1;
    const tokenOut = swap.zeroForOne ? meta.token1 : meta.token0;
    const permit = await this.ensureSpender(rb, tokenIn, this.cfg.swapRouter, swap.amountIn, 'Router');
    const params = {
      tokenIn: tokenIn.address,
      tokenOut: tokenOut.address,
      key: meta.key,
      recipient: this.account,
      deadline: await this.deadline(),
      amountIn: swap.amountIn,
      amountOutMinimum: 0n,
    };
    const expectedOut: bigint =
      swap.amountOut ??
      (this.v4
        ? this.spotEstimate(pool, swap.zeroForOne, swap.amountIn)
        : await this.simulate(() => this.dex.swapStatic(this.router, params, this.account), {
            to: this.cfg.swapRouter,
            data: this.dex.swapData(params),
          }));
    // (without a quoter only now it is known what comes out)
    if (swap.amountOut === undefined && (await this.tooDear(rb, meta, pool, swap, expectedOut, next))) return;
    params.amountOutMinimum = applySlippage(expectedOut, this.slippageFor(meta, pool, swap, expectedOut));
    const label = `Tausche ${this.fmt(swap.amountIn, tokenIn)} gegen mindestens ${this.fmt(params.amountOutMinimum, tokenOut)}`;
    const request = {
      to: this.cfg.swapRouter,
      data: this.v4
        ? v4SwapData({
            key: meta.v4!,
            zeroForOne: swap.zeroForOne,
            amountIn: swap.amountIn,
            amountOutMinimum: params.amountOutMinimum,
            weth: this.v4.weth,
            deadline: params.deadline,
            hopPrice: this.v4.hopPrice,
            permit,
          })
        : this.dex.swapData(params),
    };
    rb.swapPrice = this.poolPrice(meta, pool);
    rb.swapTo = swap.sqrtPriceX96After ? this.poolPrice(meta, { ...pool, sqrtPriceX96: swap.sqrtPriceX96After }) : undefined;
    const receipt = await this.sendSwap(rb, 'swap', label, request);
    await this.complete(rb, 'swap', receipt);
  }

  /** Swaps go out with the minimal priority fee first (MEV tax); a node that refuses gets the usual fee. */
  private async sendSwap(rb: RebalanceState, kind: TxKind, label: string, request: TransactionRequest) {
    try {
      return await this.send(rb, kind, label, request, rb.normalSwapTip ? undefined : this.swapPriorityFee());
    } catch (error) {
      if (rb.pendingTx || rb.normalSwapTip || !/underpriced|tip too low|fee too low|priority fee/i.test(describeError(error))) {
        throw error;
      }
      this.out.warn('Die Node nimmt den Swap mit minimaler Priority-Fee nicht an. Ich sende ihn mit der üblichen Fee.');
      rb.normalSwapTip = true;
      return await this.send(rb, kind, label, request);
    }
  }

  private async stepMint(rb: RebalanceState): Promise<void> {
    if (rb.newTokenId !== undefined) {
      // the new position exists already (state of an older version): pay into it instead
      rb.step = 'increase';
      this.save();
      return;
    }
    const meta = await this.poolMeta(rb.pool);
    const pool = await this.readPool(rb.pool);
    if (await this.waitsForPrice(rb, meta, pool)) return;
    if (this.driftedToEdge(rb, meta, pool.tick)) {
      // between the swap and now the price moved next to a bound of the planned range (approvals, a slow node, the
      // move itself): a position there would leave its range at once. Range and swap anew around the price.
      rb.recentres = (rb.recentres ?? 0) + 1;
      rb.step = 'swap';
      this.out.log(
        `Der Preis ist seit dem Tausch an den Rand des geplanten Bereichs gewandert (${this.describeTicks(meta, rb.tickLower!, rb.tickUpper!)}): ich lege den Bereich neu um den Preis.`,
      );
      this.save();
      return;
    }
    if (rb.tickLower === undefined || rb.tickUpper === undefined || !isInRange(pool.tick, rb.tickLower, rb.tickUpper)) {
      rb.replans = (rb.replans ?? 0) + 1;
      rb.step = 'swap';
      if (rb.replans > MAX_REPLANS) {
        const pause = REPLAN_PAUSES_MS[Math.min(rb.replanPauses ?? 0, REPLAN_PAUSES_MS.length - 1)]!;
        rb.replans = 0;
        rb.replanPauses = (rb.replanPauses ?? 0) + 1;
        rb.retryAt = Date.now() + pause;
        rb.retryReason = 'Preis zu unruhig';
        this.save();
        await this.out.notify(
          `Der Preis springt ständig aus dem neuen Bereich. Ich warte ${durationText(pause / 1000)} und plane dann neu ` +
            `(die Tokens liegen so lange im Wallet). Passiert das oft, ${this.hints.widerRange}.`,
        );
        return;
      }
      this.out.warn('Der Preis hat den geplanten Bereich schon wieder verlassen. Ich plane Bereich und Swap neu.');
      this.save();
      return;
    }
    const [balance0, balance1] = await this.balances(meta);
    const amount0 = min(BigInt(rb.budget0), balance0);
    const amount1 = min(BigInt(rb.budget1), balance1);
    if (amount0 === 0n && amount1 === 0n) throw new Error('Im Wallet liegen keine Tokens für die neue Position.');
    if (this.fables) {
      await this.depositFables(rb, meta, pool, amount0, amount1, 'mint');
      return;
    }
    if (this.v4) {
      await this.depositV4(rb, meta, pool, amount0, amount1, 'mint');
      return;
    }
    await this.ensureAllowance(rb, meta.token0, this.cfg.positionManager, amount0, 'Position-Manager');
    await this.ensureAllowance(rb, meta.token1, this.cfg.positionManager, amount1, 'Position-Manager');
    const params = {
      token0: meta.token0.address,
      token1: meta.token1.address,
      key: meta.key,
      tickLower: rb.tickLower,
      tickUpper: rb.tickUpper,
      amount0Desired: amount0,
      amount1Desired: amount1,
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: this.account,
      deadline: await this.deadline(),
    };
    const expected = await this.simulate(() => this.dex.mintStatic(this.npm, params, this.account), {
      to: this.cfg.positionManager,
      data: this.dex.mintData(params),
    });
    const mins = this.depositMins(expected, amount0, amount1, pool, rb.tickLower, rb.tickUpper);
    params.amount0Min = mins.amount0;
    params.amount1Min = mins.amount1;
    const receipt = await this.send(
      rb,
      'mint',
      `Neue Position anlegen: ${this.describeTicks(meta, rb.tickLower, rb.tickUpper)}`,
      { to: this.cfg.positionManager, data: this.dex.mintData(params) },
    );
    await this.complete(rb, 'mint', receipt);
  }

  /** Compound or top-up: pays the budget into the existing or the new position. */
  private async stepIncrease(rb: RebalanceState): Promise<void> {
    const meta = await this.poolMeta(rb.pool);
    const tokenId = BigInt(rb.newTokenId ?? rb.oldTokenId);
    // increaseLiquidity of the position manager does not check the owner: never pay into a position that
    // left the wallet meanwhile
    const holder = await this.holderOf(tokenId);
    if (await this.abortIfGone(rb, tokenId, holder)) return;
    // a position farmed in the MasterChef is paid into through it (it stays farmed; it takes the tokens itself)
    const manager = this.managerFor(holder);
    const [balance0, balance1] = await this.balances(meta);
    const amount0 = min(BigInt(rb.budget0), balance0);
    const amount1 = min(BigInt(rb.budget1), balance1);
    const params = {
      tokenId,
      amount0Desired: amount0,
      amount1Desired: amount1,
      amount0Min: 0n,
      amount1Min: 0n,
      deadline: await this.deadline(),
    };
    if (this.fables) {
      const pool = await this.readPool(rb.pool);
      if (await this.depositFables(rb, meta, pool, amount0, amount1, 'increase')) return;
      await this.keepAsLeftovers(rb);
      return;
    }
    if (this.v4) {
      const pool = await this.readPool(rb.pool);
      if (await this.depositV4(rb, meta, pool, amount0, amount1, 'increase', tokenId)) return;
      await this.keepAsLeftovers(rb);
      return;
    }
    let expected: { amount0: bigint; amount1: bigint } | undefined;
    const pool = await this.readPool(rb.pool);
    if (
      (amount0 > 0n || amount1 > 0n) &&
      !(
        liquidityForAmountsNumber(
          Number(amount0),
          Number(amount1),
          sqrtPriceX96ToNumber(pool.sqrtPriceX96),
          sqrtPriceAtTick(rb.tickLower!),
          sqrtPriceAtTick(rb.tickUpper!),
        ) >= 1
      )
    ) {
      // one token missing while the price is in the range (fees of a staked position, a swap too small to be worth
      // it): nothing fits, the position manager would refuse a deposit of zero liquidity
      this.out.log('Für eine Einzahlung fehlt einer der beiden Token, die Beträge bleiben als Rest im Wallet.');
      await this.keepAsLeftovers(rb);
      return;
    }
    if (amount0 > 0n || amount1 > 0n) {
      await this.ensureAllowance(rb, meta.token0, manager.address, amount0, manager.name);
      await this.ensureAllowance(rb, meta.token1, manager.address, amount1, manager.name);
      try {
        expected = await this.simulate(
          () => manager.contract.increaseLiquidity.staticCall(params, { from: this.account }) as Promise<{ amount0: bigint; amount1: bigint }>,
          { to: manager.address, data: npmIface.encodeFunctionData('increaseLiquidity', [params]) },
        );
      } catch (error) {
        const now = await this.readPool(rb.pool);
        if (isInRange(now.tick, rb.tickLower!, rb.tickUpper!)) throw error;
        // the price left the range meanwhile and the tokens do not fit: the rebalance will use them
        this.out.warn('Der Preis hat den Bereich verlassen, die Tokens bleiben für den Rebalance im Wallet.');
      }
    }
    if (!expected) {
      await this.keepAsLeftovers(rb);
      return;
    }
    const mins = this.depositMins(expected, amount0, amount1, pool, rb.tickLower!, rb.tickUpper!);
    params.amount0Min = mins.amount0;
    params.amount1Min = mins.amount1;
    const receipt = await this.send(
      rb,
      'increase',
      `In Position #${this.idText(tokenId)} einzahlen: ${this.fmt(expected.amount0, meta.token0)} und ${this.fmt(expected.amount1, meta.token1)}` +
        (manager.address === this.cfg.positionManager ? '' : ' (sie bleibt in der Farm)'),
      { to: manager.address, data: npmIface.encodeFunctionData('increaseLiquidity', [params]) },
    );
    await this.complete(rb, 'increase', receipt);
  }

  /** The budget did not fit into the position (price out of range): it stays in the wallet for the next rebalance. */
  private async keepAsLeftovers(rb: RebalanceState): Promise<void> {
    this.state.leftover0 = (BigInt(this.state.leftover0) + BigInt(rb.budget0)).toString();
    this.state.leftover1 = (BigInt(this.state.leftover1) + BigInt(rb.budget1)).toString();
    rb.budget0 = '0';
    rb.budget1 = '0';
    if (rb.stakeAfter) {
      rb.step = 'stake';
      this.save();
      return;
    }
    await this.finish(rb, false);
  }

  /**
   * Uniswap V4 mint or increase: V4 takes liquidity, not amounts. The liquidity the amounts pay for at every price
   * within a small band around the current one goes in (liquidityWithinBand); the amounts are the most it may take
   * (a price that moved further makes the transaction fail instead of paying in at a bad price). What the band
   * leaves over is paid in by a top-up. Returns false if nothing fits (increase only).
   */
  private async depositV4(
    rb: RebalanceState,
    meta: PoolMeta,
    pool: PoolView,
    amount0: bigint,
    amount1: bigint,
    kind: 'mint' | 'increase',
    tokenId?: bigint,
  ): Promise<boolean> {
    const v4 = this.v4!;
    if (amount0 === 0n && amount1 === 0n) return false;
    const sqrtA = sqrtPriceX96AtTick(rb.tickLower!);
    const sqrtB = sqrtPriceX96AtTick(rb.tickUpper!);
    const liquidity = liquidityWithinBand(
      pool.sqrtPriceX96,
      sqrtA,
      sqrtB,
      amount0,
      amount1,
      Math.min(this.cfg.slippagePercent, DEPOSIT_PRICE_TOLERANCE_PERCENT),
    );
    if (liquidity === 0n) {
      if (kind === 'mint') throw new Error('Die Tokens im Wallet reichen nicht für die neue Position.');
      if (isInRange(pool.tick, rb.tickLower!, rb.tickUpper!)) {
        this.out.log('Für eine Einzahlung fehlt einer der beiden Token, die Beträge bleiben als Rest im Wallet.');
      } else {
        this.out.warn('Der Preis hat den Bereich verlassen, die Tokens bleiben für den Rebalance im Wallet.');
      }
      return false;
    }
    const expected = amountsForLiquidityExact(liquidity, pool.sqrtPriceX96, sqrtA, sqrtB, true);
    // A pool with the native coin takes all of amount0 as WETH and gives back as WETH what the position did not need
    // (the price tolerance leaves some): allowing that rest (and a quarter more) now saves the top-up right after it
    // two approvals. ERC-20 tokens are only taken as needed, their allowance stays for the rest anyway.
    const spare0 = kind === 'mint' && isNativeCurrency(meta.v4!.currency0) && amount0 > expected.amount0 ? amount0 - expected.amount0 : 0n;
    const permit0 = await this.ensureSpender(rb, meta.token0, this.cfg.positionManager, amount0 + spare0 + spare0 / 4n, 'Position-Manager');
    const permit1 = await this.ensureSpender(rb, meta.token1, this.cfg.positionManager, amount1, 'Position-Manager');
    const request = {
      to: this.cfg.positionManager,
      data: withPositionManagerPermits(this.account, [permit0, permit1], depositData({
        key: meta.v4!,
        liquidity,
        amount0Max: amount0,
        amount1Max: amount1,
        weth: v4.weth,
        deadline: await this.deadline(),
        ...(kind === 'mint' ? { mint: { tickLower: rb.tickLower!, tickUpper: rb.tickUpper!, owner: this.account } } : { tokenId }),
      })),
    };
    if (kind === 'increase') {
      try {
        await this.simulate(() => this.chain.provider.call({ ...request, from: this.account }), request);
      } catch (error) {
        if (isNoAnswer(error)) throw error;
        const now = await this.readPool(rb.pool);
        if (isInRange(now.tick, rb.tickLower!, rb.tickUpper!)) throw error;
        this.out.warn('Der Preis hat den Bereich verlassen, die Tokens bleiben für den Rebalance im Wallet.');
        return false;
      }
    }
    const label =
      kind === 'mint'
        ? `Neue Position anlegen: ${this.describeTicks(meta, rb.tickLower!, rb.tickUpper!)}`
        : `In Position #${this.idText(tokenId!)} einzahlen: ${this.fmt(expected.amount0, meta.token0)} und ${this.fmt(expected.amount1, meta.token1)}`;
    const receipt = await this.send(rb, kind, label, request);
    await this.complete(rb, kind, receipt);
    return true;
  }

  private async stepStake(rb: RebalanceState): Promise<void> {
    if (this.fables) {
      await this.stakeFables(rb);
      return;
    }
    if (this.farming) {
      await this.enterFarm(rb, this.farming);
      return;
    }
    if (this.chef) {
      await this.enterChef(rb, this.chef);
      return;
    }
    const tokenId = BigInt(rb.newTokenId!);
    // at the block of the mint (or approval) at least: a lagging node does not know the new position yet
    const blockTag = this.chain.readTag;
    if (getAddress(await this.npm.ownerOf(tokenId, { blockTag })) === rb.gauge) {
      await this.finish(rb, true);
      return;
    }
    if (getAddress(await this.npm.getApproved(tokenId, { blockTag })) !== rb.gauge) {
      const approval = await this.send(rb, 'approve', 'Position für das Gauge freigeben', {
        to: this.cfg.positionManager,
        data: npmIface.encodeFunctionData('approve', [rb.gauge, tokenId]),
      });
      await this.complete(rb, 'approve', approval);
    }
    const receipt = await this.send(rb, 'stake', 'Position im Gauge staken', {
      to: rb.gauge,
      data: this.hybra ? hybraDepositData(tokenId) : gaugeIface.encodeFunctionData('deposit', [tokenId]),
    });
    await this.complete(rb, 'stake', receipt);
  }

  /**
   * PancakeSwap V3: the position goes into the MasterChef (safeTransferFrom of the NFT, no approval needed), if its
   * pool's farm pays CAKE. Without a farm it stays in the wallet and earns its fees.
   */
  private async enterChef(rb: RebalanceState, chef: MasterChef): Promise<void> {
    const tokenId = BigInt(rb.newTokenId!);
    // at the block of the mint (or the last step) at least: a lagging node does not know the new position yet
    const blockTag = this.chain.readTag;
    const owner = getAddress(await this.npm.ownerOf(tokenId, { blockTag }));
    if (owner === chef.address) {
      await this.finish(rb, true);
      return;
    }
    if (owner !== this.account) {
      await this.abortIfGone(rb, tokenId, owner);
      return;
    }
    if (!(await chef.active(rb.pool))) {
      this.out.warn(`Der Pool hat gerade keine CAKE-Farm: Position #${this.idText(tokenId)} bleibt im Wallet und verdient Handelsgebühren.`);
      await this.finish(rb, false);
      return;
    }
    const receipt = await this.send(rb, 'stake', `Position in die Farm bringen (verdient ${this.rewardSymbol()} und weiter Gebühren)`, {
      to: this.cfg.positionManager,
      data: chefStakeData(this.account, chef.address, tokenId),
    });
    await this.complete(rb, 'stake', receipt);
  }

  /**
   * Algebra farming: the position (it stays in the wallet) enters the active farm of its pool: the farming center is
   * let in at the position manager (once per position), then it enters. Without a farm the position stays unstaked.
   */
  private async enterFarm(rb: RebalanceState, farming: AlgebraFarming): Promise<void> {
    const tokenId = BigInt(rb.newTokenId!);
    // at the block of the mint (or approval) at least: a lagging node does not know the new position yet
    const blockTag = this.chain.readTag;
    if (await farming.isFarmed(tokenId, blockTag)) {
      await this.finish(rb, true);
      return;
    }
    const farm = await farming.activeFarm(rb.pool);
    if (!farm) {
      this.out.warn(`Der Pool hat gerade keine Farm: Position #${this.idText(tokenId)} bleibt ungestakt und verdient so nichts.`);
      await this.finish(rb, false);
      return;
    }
    if (rb.tickLower !== undefined && rb.tickUpper !== undefined && rb.tickUpper - rb.tickLower < farm.minimalPositionWidth) {
      this.out.warn(
        `Die Farm nimmt nur Positionen ab ${farm.minimalPositionWidth} Ticks Breite: Position #${this.idText(tokenId)} bleibt ungestakt. ` +
          'Stell eine breitere Range ein.',
      );
      await this.finish(rb, false);
      return;
    }
    if (!(await farming.approvedForFarming(tokenId, blockTag))) {
      const approval = await this.send(rb, 'approve', 'Position für die Farm freigeben', {
        to: this.cfg.positionManager,
        data: farming.approveData(tokenId),
      });
      await this.complete(rb, 'approve', approval);
    }
    let receipt: TransactionReceipt;
    try {
      receipt = await this.send(rb, 'stake', `Position in die Farm bringen (verdient ${this.rewardSymbol()})`, {
        to: farming.center,
        data: farming.enterData(farm.key, tokenId),
      });
    } catch (error) {
      // the farm may have ended or been replaced meanwhile: it is read again for the next try
      farming.forget(rb.pool);
      throw error;
    }
    await this.complete(rb, 'stake', receipt);
  }

  /** Applies the result of a confirmed transaction. Nothing is changed before all of it is understood. */
  private async complete(rb: RebalanceState, kind: TxKind, receipt: TransactionReceipt): Promise<void> {
    const meta = await this.poolMeta(rb.pool);
    const token0 = meta.token0.address;
    const token1 = meta.token1.address;
    // Fables pools with native ETH: token0 moves as ETH (no Transfer); what moved is read before anything is booked
    const native = this.nativeFables(meta) ? await this.nativeFlow(rb, kind, receipt, meta) : undefined;
    await this.recordGas(receipt);
    // what this changes is booked by the bot itself: it must not look like money that went in or out elsewhere
    this.ownTxAt = Date.now();
    if (this.state.stats) this.state.stats.look = undefined;
    this.chain.sendLock.report?.(receipt.hash, { kind, title: `${OPERATION_NAMES[operationKind(rb)]} ${meta.token0.symbol}/${meta.token1.symbol}` });
    switch (kind) {
      case 'approve':
        rb.pendingTx = undefined;
        break;
      case 'gasSwap': {
        rb.pendingTx = undefined;
        const top = rb.gasTopUp;
        if (!top?.token) break;
        const spent = max0(-netTokenFlow(receipt, top.token, this.account));
        const got = max0(netTokenFlow(receipt, top.weth, this.account));
        if (getAddress(top.token) === getAddress(token0)) rb.budget0 = max0(BigInt(rb.budget0) - spent).toString();
        else if (getAddress(top.token) === getAddress(token1)) rb.budget1 = max0(BigInt(rb.budget1) - spent).toString();
        rb.gasTopUp = { phase: 'unwrap', weth: top.weth, amount: got.toString() };
        const tokenIn = await this.tokenInfo(getAddress(top.token));
        this.out.log(`Für Gas getauscht: ${this.fmt(spent, tokenIn)} gegen ${this.fmt(got, await this.tokenInfo(top.weth))}`);
        break;
      }
      case 'gasUnwrap': {
        rb.pendingTx = undefined;
        const top = rb.gasTopUp;
        if (!top?.amount) break;
        const amount = BigInt(top.amount);
        if (top.fromBudget === 0) rb.budget0 = max0(BigInt(rb.budget0) - amount).toString();
        if (top.fromBudget === 1) rb.budget1 = max0(BigInt(rb.budget1) - amount).toString();
        rb.gasTopUp = undefined;
        rb.gasChecked = true;
        // the gas leaves the position (what it pays is booked as gas when it is used)
        const wethInfo = await this.tokenInfo(top.weth);
        await this.recordPayout(wethInfo, amount);
        this.out.log(`⛽ Gas aus dem Budget nachgekauft: ${gasAmountText(amount, this.gasSymbol())} sind jetzt im Wallet.`);
        break;
      }
      case 'wrap': {
        rb.pendingTx = undefined;
        const wrapped = netTokenFlow(receipt, token0, this.account);
        rb.wrapNative = undefined;
        rb.unwrapped = undefined;
        this.out.log(`${this.fmt(wrapped, meta.token0)} aus ${nativeSymbol(meta.token0.symbol)} zurück in ${meta.token0.symbol} umgewandelt`);
        break;
      }
      case 'unwrap': {
        rb.pendingTx = undefined;
        const unwrapped = max0(-netTokenFlow(receipt, token0, this.account));
        rb.unwrapped = (BigInt(rb.unwrapped ?? '0') + unwrapped).toString();
        this.out.log(`${this.fmt(unwrapped, meta.token0)} in ${nativeSymbol(meta.token0.symbol)} umgewandelt (für die Einzahlung)`);
        break;
      }
      case 'unstake': {
        if (this.nest && getAddress(receipt.to ?? ZeroAddress) === getAddress(this.nest.rewarder)) {
          // the rewarder pays the NEST to the wallet: into the budget where NEST is a token of the pool, else swapped
          // next (swapReward); the operation's next step follows
          rb.pendingTx = undefined;
          await this.takeWalletRewards(rb, receipt, token0, token1);
          this.afterNestClaim(receipt);
          rb.claimedFarm = true;
          break;
        }
        if (this.fables) {
          rb.pendingTx = undefined;
          if (getAddress(receipt.to ?? ZeroAddress) === FABLES_STREAM) {
            // the stream mints the FABLES to the wallet: into the budget where FABLES is a token of the pool, else
            // swapped next (swapReward); the unstake part of the step comes next
            await this.takeWalletRewards(rb, receipt, token0, token1);
            rb.claimedFarm = true;
          } else {
            rb.step = this.afterUnstake(rb);
          }
          break;
        }
        // fees still owed to the NFT are paid out on unstake, rewards come from elsewhere (minted by the voter)
        rb.pendingTx = undefined;
        rb.budget0 = (BigInt(rb.budget0) + netTokenFlow(receipt, token0, this.account, this.flowSource(rb))).toString();
        rb.budget1 = (BigInt(rb.budget1) + netTokenFlow(receipt, token1, this.account, this.flowSource(rb))).toString();
        await this.takeRewards(rb, receipt, token0, token1);
        rb.step = this.afterUnstake(rb);
        if (this.farming && rb.kind !== 'compound') this.farmedKeys.delete(BigInt(rb.oldTokenId));
        break;
      }
      case 'withdraw': {
        const got0 = native?.amount ?? netTokenFlow(receipt, token0, this.account, this.flowSource(rb));
        const got1 = netTokenFlow(receipt, token1, this.account, this.flowSource(rb));
        // the ETH is the operation's until it is wrapped (before the next step that works with WETH)
        if (native) this.addNative(rb, native.amount);
        const balances = await this.balances(meta);
        rb.pendingTx = undefined;
        this.reportToNest('decrease', receipt, rb.pool);
        if (this.dex.positionRewards) await this.takeRewards(rb, receipt, token0, token1);
        this.out.log(`Abgezogen: ${this.fmt(got0, meta.token0)} und ${this.fmt(got1, meta.token1)}`);
        if (rb.kind === 'decrease') {
          // the payout of a decrease is what came out; the leftovers stay the position's own
          rb.budget0 = min(BigInt(rb.budget0) + got0, balances[0]).toString();
          rb.budget1 = min(BigInt(rb.budget1) + got1, balances[1]).toString();
          rb.step = rb.rewardAmount ? 'swapReward' : 'swap';
          // Fables books the fees on withdraw: they are claimed next (nothing to claim, no transaction)
          if (this.fables) rb.step = 'collect';
          this.save();
          return;
        }
        this.addWithdrawn(rb, got0, got1, balances);
        if (this.fables) {
          rb.step = 'collect';
          this.save();
        }
        return;
      }
      case 'collect': {
        const got0 = native?.amount ?? netTokenFlow(receipt, token0, this.account, this.flowSource(rb));
        const got1 = netTokenFlow(receipt, token1, this.account, this.flowSource(rb));
        if (native) this.addNative(rb, native.amount);
        rb.pendingTx = undefined;
        rb.budget0 = (BigInt(rb.budget0) + got0).toString();
        rb.budget1 = (BigInt(rb.budget1) + got1).toString();
        this.out.log(`Gebühren eingesammelt: ${this.fmt(got0, meta.token0)} und ${this.fmt(got1, meta.token1)}`);
        if (this.dex.positionRewards) await this.takeRewards(rb, receipt, token0, token1);
        rb.step = rb.rewardAmount ? 'swapReward' : 'swap';
        break;
      }
      case 'swapReward': {
        if (rb.rewardHub && rb.rewardHubAmount === undefined) {
          // first of two swaps: what came in of the hub token is swapped into the pool's tokens next
          const hub = await this.tokenInfo(getAddress(rb.rewardHub));
          const got = max0(netTokenFlow(receipt, hub.address, this.account));
          rb.pendingTx = undefined;
          rb.rewardHubAmount = got.toString();
          rb.rewardAmount = undefined;
          if (rb.rewardToken) this.dropCarry(rb.rewardToken);
          rb.step = 'swapReward';
          this.out.log(`${this.rewardSymbol()} in ${hub.symbol} getauscht: ${this.fmt(got, hub)} (1. Schritt)`);
          break;
        }
        rb.rewardHub = undefined;
        rb.rewardHubAmount = undefined;
        const delta0 = netTokenFlow(receipt, token0, this.account);
        const delta1 = netTokenFlow(receipt, token1, this.account);
        rb.pendingTx = undefined;
        rb.budget0 = (BigInt(rb.budget0) + max0(delta0)).toString();
        rb.budget1 = (BigInt(rb.budget1) + max0(delta1)).toString();
        rb.rewardAmount = undefined;
        rb.rewardOffers = undefined;
        if (rb.rewardToken) this.dropCarry(rb.rewardToken);
        rb.step = 'swap';
        this.out.log(`${this.rewardSymbol()} getauscht: ${this.fmtSigned(delta0, meta.token0)}, ${this.fmtSigned(delta1, meta.token1)}`);
        break;
      }
      case 'swap': {
        rb.routeTried = undefined;
        const delta0 = netTokenFlow(receipt, token0, this.account);
        const delta1 = netTokenFlow(receipt, token1, this.account);
        rb.pendingTx = undefined;
        rb.budget0 = max0(BigInt(rb.budget0) + delta0).toString();
        rb.budget1 = max0(BigInt(rb.budget1) + delta1).toString();
        rb.swapDoubt = undefined;
        this.trustOwnSwap(rb, meta, delta0, delta1);
        await this.recordSwapCost(rb, meta, delta0, delta1);
        if (rb.kind === 'exit' || rb.kind === 'decrease') {
          this.out.log(`Getauscht: ${this.fmtSigned(delta0, meta.token0)}, ${this.fmtSigned(delta1, meta.token1)}`);
          await this.afterPayoutSwap(rb);
          return;
        }
        // a top-up pays into the position minted just before, it never mints another one
        rb.step = rb.kind === 'compound' || rb.topUps !== undefined ? 'increase' : 'mint';
        this.out.log(`Getauscht: ${this.fmtSigned(delta0, meta.token0)}, ${this.fmtSigned(delta1, meta.token1)}`);
        break;
      }
      case 'mint': {
        const tokenId = this.fables ? this.depositedRange(receipt, meta, rb) : mintedTokenId(receipt, this.cfg.positionManager, this.account);
        if (tokenId === undefined) throw new Error(`Neue Positions-ID nicht im Beleg ${receipt.hash} gefunden.`);
        const used0 = native?.amount ?? -netTokenFlow(receipt, token0, this.account);
        const used1 = -netTokenFlow(receipt, token1, this.account);
        rb.pendingTx = undefined;
        rb.newTokenId = tokenId.toString();
        if (native) this.afterNativeDeposit(rb, native.rest);
        this.reportToNest('add', receipt);
        this.state.leftover0 = max0(BigInt(rb.budget0) - used0).toString();
        this.state.leftover1 = max0(BigInt(rb.budget1) - used1).toString();
        rb.budget0 = '0';
        rb.budget1 = '0';
        this.out.log(`Neue Position #${this.idText(tokenId)}: ${this.fmt(used0, meta.token0)} und ${this.fmt(used1, meta.token1)} eingezahlt.`);
        await this.afterDeposit(rb);
        return;
      }
      case 'increase': {
        const used0 = native?.amount ?? -netTokenFlow(receipt, token0, this.account);
        const used1 = -netTokenFlow(receipt, token1, this.account);
        rb.pendingTx = undefined;
        rb.deposited = true;
        if (native) this.afterNativeDeposit(rb, native.rest);
        this.reportToNest('add', receipt);
        this.state.leftover0 = (BigInt(this.state.leftover0) + max0(BigInt(rb.budget0) - used0)).toString();
        this.state.leftover1 = (BigInt(this.state.leftover1) + max0(BigInt(rb.budget1) - used1)).toString();
        rb.budget0 = '0';
        rb.budget1 = '0';
        this.out.log(`Eingezahlt: ${this.fmt(used0, meta.token0)} und ${this.fmt(used1, meta.token1)}`);
        await this.afterDeposit(rb);
        return;
      }
      case 'stake':
        rb.pendingTx = undefined;
        await this.finish(rb, true);
        return;
      case 'claim': {
        rb.pendingTx = undefined;
        // the claim spends none of the pool's tokens: all that came in is paid out (fees, a reward in a pool token)
        const got0 = native?.amount ?? max0(netTokenFlow(receipt, token0, this.account));
        if (native) this.addNative(rb, native.amount);
        const got1 = max0(netTokenFlow(receipt, token1, this.account));
        rb.budget0 = (BigInt(rb.budget0) + got0).toString();
        rb.budget1 = (BigInt(rb.budget1) + got1).toString();
        for (const [token, amount] of incomingTransfers(receipt, this.account, [])) {
          if (amount === 0n || token === token0 || token === token1) continue;
          const info = await this.tokenInfo(token);
          rb.rewardToken = token;
          rb.rewardKept = (BigInt(rb.rewardKept ?? '0') + amount).toString();
          this.state.rewardToken ??= token;
          await this.recordPayout(info, amount);
          this.out.log(`${info.symbol}-Rewards erhalten: ${this.fmt(amount, info)}`);
        }
        if (got0 > 0n || got1 > 0n) this.out.log(`Erhalten: ${this.fmt(got0, meta.token0)} und ${this.fmt(got1, meta.token1)}`);
        if (this.nest && getAddress(receipt.to ?? ZeroAddress) === getAddress(this.nest.rewarder)) this.afterNestClaim(receipt);
        if ((this.farming || this.fables || this.nest) && !rb.claimedFarm) {
          // the farm (Fables: the stream, Nest: its rewarder) paid: the fees come next
          rb.claimedFarm = true;
          break;
        }
        // fees paid as ETH: wrapped first, then the claim step finds nothing more to claim and ends the operation
        if (this.holdsNative(rb)) break;
        await this.finishPayout(rb, rb.stakeAfter);
        return;
      }
    }
    this.save();
  }

  /**
   * After a mint or an increase: what did not fit is swapped and paid in as well while it is worth it, then the
   * position is staked or the operation ends. Nothing stays behind in the wallet that the position could take.
   */
  private async afterDeposit(rb: RebalanceState): Promise<void> {
    this.save();
    let topUp = false;
    for (let attempt = 1; ; attempt++) {
      try {
        topUp = await this.topUpDue(rb);
        break;
      } catch (error) {
        // a node just behind the deposit: asked again in a few seconds, or the rest would stay out of the position
        if (isNoAnswer(error) && attempt <= 3) {
          await sleep(2000 * attempt);
          continue;
        }
        this.out.warn(`Der Rest im Wallet ließ sich nicht prüfen (${describeError(error)}). Er bleibt für später.`);
        break;
      }
    }
    if (topUp) {
      const meta = await this.poolMeta(rb.pool);
      const [balance0, balance1] = await this.balances(meta);
      rb.budget0 = min(BigInt(this.state.leftover0), balance0).toString();
      rb.budget1 = min(BigInt(this.state.leftover1), balance1).toString();
      this.state.leftover0 = '0';
      this.state.leftover1 = '0';
      rb.topUps = (rb.topUps ?? 0) + 1;
      rb.step = 'swap';
      this.out.log(
        `Nicht alles hat gepasst: ${this.fmt(BigInt(rb.budget0), meta.token0)} und ${this.fmt(BigInt(rb.budget1), meta.token1)} ` +
          `werden passend getauscht und nachgelegt (Runde ${rb.topUps}).`,
      );
      this.save();
      return;
    }
    if (rb.stakeAfter) {
      rb.step = 'stake';
      this.save();
      return;
    }
    await this.finish(rb, false);
  }

  /** True if the leftovers are a noticeable share of the position and worth the gas of another swap and increase. */
  private async topUpDue(rb: RebalanceState): Promise<boolean> {
    if ((rb.topUps ?? 0) >= MAX_TOP_UPS || rb.tickLower === undefined || rb.tickUpper === undefined) return false;
    const left0 = BigInt(this.state.leftover0);
    const left1 = BigInt(this.state.leftover1);
    if (left0 === 0n && left1 === 0n) return false;
    const pool = await this.readPool(rb.pool);
    // out of range already: the coming rebalance takes the leftovers
    if (!isInRange(pool.tick, rb.tickLower, rb.tickUpper)) return false;
    const liquidity = await this.positionLiquidity(BigInt(rb.newTokenId ?? rb.oldTokenId));
    const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
    const held = amountsForLiquidity(
      Number(liquidity),
      sqrtP,
      sqrtPriceAtTick(rb.tickLower),
      sqrtPriceAtTick(rb.tickUpper),
    );
    const inPosition = valueInToken1(held.amount0, held.amount1, sqrtP);
    const left = valueInToken1(Number(left0), Number(left1), sqrtP);
    if (!(left / (inPosition + left) >= TOP_UP_SHARE)) return false;
    const worth = await this.leftoverWorth(await this.poolMeta(rb.pool), left0, left1, TOP_UP_GAS);
    return !worth || worth.value >= 2 * worth.gas;
  }

  /** Value (in token1 units) of what the position of this operation holds now; 0 if it cannot be read. */
  private async heldValue(rb: RebalanceState, pool: PoolView): Promise<number> {
    if (rb.tickLower === undefined || rb.tickUpper === undefined) return 0;
    try {
      const liquidity = await this.positionLiquidity(BigInt(rb.newTokenId ?? rb.oldTokenId));
      const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
      const held = amountsForLiquidity(Number(liquidity), sqrtP, sqrtPriceAtTick(rb.tickLower), sqrtPriceAtTick(rb.tickUpper));
      return valueInToken1(held.amount0, held.amount1, sqrtP);
    } catch (error) {
      if (isNoAnswer(error)) throw error;
      return 0;
    }
  }

  /** Dollar value of leftovers and the gas to pay them in; undefined without prices. */
  private async leftoverWorth(
    meta: PoolMeta,
    left0: bigint,
    left1: bigint,
    units: bigint,
  ): Promise<{ value: number; gas: number } | undefined> {
    const oracle = this.oracle;
    const weth = oracle?.gasWethAddress;
    if (!oracle || !weth) return undefined;
    const [ethUsd, usd0, usd1] = await Promise.all(
      [weth, meta.token0.address, meta.token1.address].map((address) => oracle.usd(address).catch(() => undefined)),
    );
    if (ethUsd === undefined || usd0 === undefined || usd1 === undefined) return undefined;
    const value =
      Number(formatUnits(left0, meta.token0.decimals)) * usd0 + Number(formatUnits(left1, meta.token1.decimals)) * usd1;
    const baseFee = await this.chain.baseFee();
    const gas = Number(formatEther(units * (baseFee * 2n + parseUnits('0.01', 'gwei')))) * ethUsd;
    return { value, gas };
  }

  /** Adds withdrawn tokens and earlier leftovers to the budget of the new position. */
  private addWithdrawn(rb: RebalanceState, got0: bigint, got1: bigint, [balance0, balance1]: [bigint, bigint]): void {
    rb.budget0 = min(BigInt(rb.budget0) + got0 + BigInt(this.state.leftover0), balance0).toString();
    rb.budget1 = min(BigInt(rb.budget1) + got1 + BigInt(this.state.leftover1), balance1).toString();
    this.state.leftover0 = '0';
    this.state.leftover1 = '0';
    rb.step = rb.rewardAmount ? 'swapReward' : 'swap';
    this.save();
  }

  private async finish(rb: RebalanceState, staked: boolean): Promise<void> {
    if (rb.kind === 'decrease' || rb.kind === 'claim') {
      await this.finishPayout(rb, staked);
      return;
    }
    if (this.holdsNative(rb)) {
      // Fables with native ETH: the leftovers are WETH again before the operation ends (the stake step ends it then)
      rb.step = 'stake';
      this.save();
      return;
    }
    const meta = await this.poolMeta(rb.pool);
    const newTokenId = rb.newTokenId!;
    const now = Date.now();
    const increase = rb.added0 !== undefined;
    this.state.history = [
      ...this.state.history,
      {
        kind: increase ? ('increase' as const) : rb.kind,
        at: now,
        oldTokenId: rb.oldTokenId,
        newTokenId,
        tickLower: rb.tickLower!,
        tickUpper: rb.tickUpper!,
        manual: rb.manual,
        staking: rb.switchStake ? (staked ? ('gestaked' as const) : ('entstaked' as const)) : undefined,
        inRange: rb.inRange,
      },
    ].slice(-100);
    this.state.tokenId = newTokenId;
    this.state.rebalance = undefined;
    // a rebalance reinvests fees and rewards as well
    this.state.lastCompoundAt = now;
    if (rb.kind !== 'compound') {
      this.state.outOfRangeSince = undefined;
      this.previewShown = false;
      this.limitNotified = false;
    }
    this.save();
    // the app shows the new position at once (with the message), not the old one until the next check
    await this.readNewPosition();
    const rest = `${this.fmt(BigInt(this.state.leftover0), meta.token0)} und ${this.fmt(BigInt(this.state.leftover1), meta.token1)}`;
    if (rb.switchStake) {
      const reward = this.view?.rewardSymbol ?? this.rewardSymbol();
      await this.out.notify(
        staked
          ? `✅ Position #${this.idText(newTokenId)} ist ${this.farms ? 'in der Farm' : 'gestakt'} und verdient jetzt ${reward}-Rewards. Rest im Wallet: ${rest}.`
          : this.farming
            ? `✅ Position #${this.idText(newTokenId)} ist aus der Farm und verdient jetzt keine ${reward}-Rewards mehr. Rest im Wallet: ${rest}.`
            : this.chef
            ? `✅ Position #${this.idText(newTokenId)} ist aus der Farm und verdient jetzt nur noch Handelsgebühren. Rest im Wallet: ${rest}.`
            : `✅ Position #${this.idText(newTokenId)} ist entstakt und verdient jetzt Handelsgebühren. Rest im Wallet: ${rest}.`,
      );
      return;
    }
    // nothing went in (a swap too small, one token missing, the price left the range): the budget waits as leftovers
    const stayed =
      'die Beträge bleiben als Rest im Wallet und gehen mit dem nächsten Compound oder Rebalance hinein. ' + `Rest im Wallet: ${rest}.`;
    if (increase && !rb.deposited) {
      await this.out.notify(`⚠️ Position #${this.idText(newTokenId)} ist nicht erhöht: Nichts passte hinein, ${stayed}`);
      return;
    }
    if (increase) {
      await this.out.notify(`✅ Position #${this.idText(newTokenId)}${staked ? (this.farms ? ' (in der Farm)' : ' (gestakt)') : ''} ist erhöht. Rest im Wallet: ${rest}.`);
      return;
    }
    if (rb.kind === 'compound' && !rb.deposited) {
      await this.out.notify(`✅ Compound fertig: In Position #${this.idText(newTokenId)} ging diesmal nichts hinein, ${stayed}`);
      return;
    }
    if (rb.kind === 'compound') {
      await this.out.notify(
        `✅ Compound fertig: Position #${this.idText(newTokenId)}${staked ? ' (gestakt)' : ''} ist aufgestockt. ` +
          `Rest im Wallet: ${rest}.`,
      );
      return;
    }
    await this.out.notify(
      `✅ Rebalance fertig. Neue Position #${this.idText(newTokenId)}${staked ? ' (gestakt)' : ''}: ` +
        `${this.describeTicks(meta, rb.tickLower!, rb.tickUpper!)}. Rest im Wallet für den nächsten Rebalance: ${rest}.`,
    );
  }

  /**
   * The position in the state does not exist any more: burned on aero.xyz after it was emptied. An open rebalance
   * that already withdrew it (or sent the withdrawal) needs only the new position, so it goes on with an empty
   * stand-in for the old one. Any other open operation ends here, its tokens stay in the wallet; the error stands.
   */
  private withoutOldPosition(error: unknown): PositionData {
    const rb = this.state.rebalance;
    if (!(error instanceof PositionGoneError) || !rb) throw error;
    const withdrawn = rb.step !== 'unstake' && (rb.step !== 'withdraw' || rb.pendingTx?.kind === 'withdraw');
    if ((rb.kind === undefined || rb.kind === 'exit') && withdrawn) {
      this.out.log(`Position #${this.idText(rb.oldTokenId)} gibt es nicht mehr (auf aero.xyz aufgelöst). Der Rebalance braucht sie nicht mehr.`);
      return {
        tokenId: BigInt(rb.oldTokenId),
        tickLower: rb.tickLower ?? this.state.start?.tickLower ?? 0,
        tickUpper: rb.tickUpper ?? this.state.start?.tickUpper ?? 0,
        liquidity: 0n,
        tokensOwed0: 0n,
        tokensOwed1: 0n,
        pool: rb.pool,
        gauge: rb.gauge,
        owner: ZeroAddress,
        staked: false,
        mine: false,
      };
    }
    this.state.leftover0 = (BigInt(this.state.leftover0) + BigInt(rb.budget0)).toString();
    this.state.leftover1 = (BigInt(this.state.leftover1) + BigInt(rb.budget1)).toString();
    this.state.rebalance = undefined;
    this.state.outOfRangeSince = undefined;
    this.save();
    throw new PositionGoneError(
      error.message,
      error.tokenId,
      `Der offene ${this.operationName(rb)} ist abgebrochen, seine Tokens liegen in deinem Wallet.`,
    );
  }

  /** Who holds the position now; undefined if it no longer exists (emptied and burned by hand on aero.xyz). */
  private async holderOf(tokenId: bigint, blockTag: number | 'latest' = 'latest'): Promise<string | undefined> {
    if (this.fables) return this.fablesHolder(tokenId, blockTag);
    try {
      return getAddress(await this.npm.ownerOf(tokenId, { blockTag }));
    } catch (error) {
      if (isError(error, 'CALL_EXCEPTION') && isInvalidTokenRevert(error.reason)) return undefined;
      throw error;
    }
  }

  /**
   * Ends the operation if the position left the wallet meanwhile: sent away, staked by hand on aero.xyz, or
   * emptied and burned there. The position manager would refuse to withdraw or collect (again and again), and
   * increaseLiquidity does not check the owner at all. Tokens the operation holds stay in the wallet as leftovers.
   */
  private async abortIfGone(
    rb: RebalanceState,
    tokenId: bigint,
    holder: string | undefined,
    stakedElsewhere = false,
  ): Promise<boolean> {
    if (holder === this.account) return false;
    // farmed in the MasterChef for this wallet: still the bot's (decrease, collect and increase go through it)
    if (!stakedElsewhere && this.chef && holder === this.chef.address && (await this.chef.userOf(tokenId, this.chain.readTag)) === this.account) {
      return false;
    }
    // Right after the wallet's own transaction (unstake, mint) a node that lags behind still shows the state before
    // it: the position in the gauge or not there at all. Asked again at the newest block, but never one before that
    // transaction (a node that does not know the block fails, and the step is tried again shortly): that answer
    // holds. The position may also have left the wallet after the transaction (sent away by hand).
    const pinned = this.chain.readTag;
    if (pinned !== 'latest') {
      const head = await this.chain.provider.getBlockNumber().catch((error: unknown) => {
        if (isNoAnswer(error)) throw error;
        return pinned;
      });
      const confirmed = await this.holderOf(tokenId, Math.max(head, pinned));
      if (confirmed === this.account) throw new LaggingNodeError(`Die Node kennt den Stand nach Block ${pinned} noch nicht.`);
      holder = confirmed;
    }
    this.state.leftover0 = (BigInt(this.state.leftover0) + BigInt(rb.budget0)).toString();
    this.state.leftover1 = (BigInt(this.state.leftover1) + BigInt(rb.budget1)).toString();
    this.state.rebalance = undefined;
    this.state.outOfRangeSince = undefined;
    this.save();
    const ownGauge = holder === rb.gauge && !stakedElsewhere;
    const where =
      holder === undefined
        ? `Position #${this.idText(tokenId)} gibt es nicht mehr (auf aero.xyz aufgelöst).`
        : stakedElsewhere
          ? `Position #${this.idText(tokenId)} ist für eine andere Wallet gestakt.`
          : ownGauge
            ? `Position #${this.idText(tokenId)} wurde inzwischen von Hand gestakt.`
            : `Position #${this.idText(tokenId)} ist nicht mehr im Wallet, sie gehört jetzt ${holder}.`;
    await this.out.notify(
      `${where} Ich breche den ${this.operationName(rb)} ab, die Tokens bleiben im Wallet.` +
        (ownGauge ? '' : ` ${this.hints.otherPosition}`),
    );
    return true;
  }

  /** Counts a failed step; `retryInMs`: it is tried again in this run after that pause (else at the next check). */
  private async handleFailure(rb: RebalanceState, error: unknown, retryInMs?: number): Promise<void> {
    const message = describeError(error);
    const again = retryInMs === undefined ? 'Neuer Versuch beim nächsten Durchlauf.' : `Neuer Versuch in ${Math.round(retryInMs / 1000)} s.`;
    if (isNoAnswer(error)) {
      // no answer from the network costs nothing and is no reason to stop: the step is simply tried again
      this.noAnswer++;
      if (this.noAnswer === NO_ANSWER_NOTIFY) {
        await this.out.notify(
          `⚠️ ${this.operationName(rb)} kommt seit ${this.noAnswer} Versuchen nicht weiter, das Netzwerk antwortet nicht ` +
            `(${message}). Ich versuche es weiter. Die Tokens liegen so lange im Wallet bzw. noch in der Position.`,
        );
      } else {
        this.throttledLog(`Schritt „${this.stepName(rb.step)}“: keine Antwort vom Netzwerk (${message}). ${again}`, 'no-answer');
      }
      return;
    }
    this.failures++;
    if (rb.step === 'stake' && this.failures >= 3) {
      const site = dexInfo(this.dex.id).url.replace(/^https:\/\/(www\.)?/, '');
      await this.out.notify(
        `Staking der Position klappt nicht (${message}). Sie bleibt ungestakt` +
          (this.farming ? '' : ' und verdient Handelsgebühren') +
          `; du kannst sie auf ${site} selbst staken.`,
      );
      await this.finish(rb, false);
      return;
    }
    if (this.failures >= MAX_FAILURES) {
      // no stop for good: the cause (a jumpy price, a node in trouble, too little ETH for gas) often goes away by
      // itself, and the tokens earn nothing in the wallet. The pauses grow, so a lasting cause costs little.
      const index = Math.min(rb.failurePauses ?? 0, FAILURE_PAUSES_MS.length - 1);
      rb.failurePauses = (rb.failurePauses ?? 0) + 1;
      rb.retryAt = Date.now() + FAILURE_PAUSES_MS[index]!;
      rb.retryReason = `${this.failures} Fehler beim Schritt „${this.stepName(rb.step)}“`;
      this.failures = 0;
      this.save();
      await this.out.notify(
        `❌ ${this.operationName(rb)} pausiert: ${rb.retryReason}. Letzter Fehler: ${message}. Die Tokens liegen in deinem ` +
          `Wallet bzw. noch in der Position. Ich versuche es um ${clockTime(rb.retryAt)} von selbst weiter. ${this.hints.goOnNow}`,
      );
      return;
    }
    this.out.warn(`Schritt „${this.stepName(rb.step)}“ fehlgeschlagen (${this.failures}/${MAX_FAILURES}): ${message}. ${again}`);
  }

  /** Looks up a transaction that was signed earlier (before a restart or a timeout). */
  private async settlePending(rb: RebalanceState): Promise<boolean> {
    const pending = rb.pendingTx!;
    const speedUpMs = await this.chain.speedUpAfterMs();
    const result = await this.chain.checkPending(pending, Math.min(PENDING_LOOK_MS, speedUpMs));
    switch (result.status) {
      case 'success':
        await this.complete(rb, pending.kind, result.receipt);
        return true;
      case 'reverted':
        await this.recordGas(result.receipt);
        rb.pendingTx = undefined;
        this.save();
        throw new RevertedError(pending.hash, this.chain.txLink(pending.hash));
      case 'dropped': {
        // replaced by our cancel transaction: that is certain, and its gas is paid
        const cancel = pending.cancelHash
          ? await this.chain.provider.getTransactionReceipt(pending.cancelHash).catch(() => null)
          : null;
        if (cancel) {
          await this.recordGas(cancel);
        } else {
          pending.droppedSince ??= Date.now();
          if (Date.now() - pending.droppedSince < DROPPED_CONFIRM_MS) {
            this.save();
            this.throttledLog(
              `Die Nonce von ${this.chain.txLink(pending.hash)} ist schon benutzt, die Node kennt die Transaktion aber ` +
                'nicht. Ich prüfe in einer Minute noch einmal, bevor ich den Schritt neu sende.',
              `dropped-${pending.hash}`,
            );
            return false;
          }
        }
        rb.pendingTx = undefined;
        // a swap with the minimal priority fee that never got in (busy chain): next time with the normal fee
        if (pending.kind === 'swap' || pending.kind === 'swapReward') rb.normalSwapTip = true;
        this.save();
        this.out.warn(`Transaktion ${pending.hash} wurde nicht ausgeführt. Ich sende den Schritt neu.`);
        return true;
      }
      case 'unconfirmed':
        pending.droppedSince = undefined;
        this.throttledLog(`Transaktion ${this.chain.txLink(pending.hash)} ist im Block, die Node liefert den Beleg noch nicht.`);
        return false;
      case 'pending': {
        pending.droppedSince = undefined;
        if (result.waitsFor !== undefined) {
          await this.unblock(rb, pending, result.waitsFor);
          return false;
        }
        pending.waitsFor = undefined;
        const now = Date.now();
        if (!pending.cancelSentAt && (pending.bumps ?? 0) < MAX_SPEED_UPS && now - (pending.bumpedAt ?? pending.sentAt) >= speedUpMs) {
          await this.speedUp(rb, pending);
          return false;
        }
        if (!pending.cancelSentAt && now - pending.sentAt > STUCK_MS) {
          const hash = await this.chain.cancel(pending);
          pending.cancelSentAt = Date.now();
          pending.cancelHash = hash;
          this.save();
          this.out.warn(`Transaktion hängt seit über 15 min. Ersatz-Transaktion zum Abbrechen: ${this.chain.txLink(hash)}`);
        } else {
          this.throttledLog(`Warte auf Bestätigung von ${this.chain.txLink(pending.hash)}`);
        }
        return false;
      }
    }
  }

  /**
   * The transaction waits for its block longer than usual: the fees it was signed with are too low by now (the base
   * fee rose, the blocks are full of transactions that pay more). It goes out again, same nonce and content, with
   * higher fees; whichever version is mined, settlePending finds it.
   */
  private async speedUp(rb: RebalanceState, pending: PendingTx): Promise<void> {
    const waited = durationText((Date.now() - pending.sentAt) / 1000);
    const result = await this.chain.speedUp(pending, (next) => {
      // stored before it goes out
      pending.replaced = [...(pending.replaced ?? []), next.hash];
      pending.bumps = (pending.bumps ?? 0) + 1;
      pending.bumpedAt = Date.now();
      this.save();
    });
    if (result.status === 'refused' && /nonce too low|nonce has already been used|already known/i.test(result.message)) {
      // one of the versions is in a block meanwhile: the next look finds its receipt
      this.out.log(`Transaktion ${this.chain.txLink(pending.hash)} ist inzwischen in einem Block, ich hole die Quittung.`);
      return;
    }
    if (result.status === 'refused') {
      this.out.warn(
        `Transaktion ${this.chain.txLink(pending.hash)} wartet seit ${waited} auf ihren Block. Mit höherer Gebühr nimmt ` +
          `die Node sie nicht an (${result.message}). Ich prüfe weiter.`,
      );
      return;
    }
    const next = result.tx;
    pending.replaced = [...(pending.replaced ?? []).filter((hash) => hash !== next.hash), pending.hash];
    pending.hash = next.hash;
    pending.raw = next.raw;
    pending.maxFeePerGas = next.maxFeePerGas;
    pending.maxPriorityFeePerGas = next.maxPriorityFeePerGas;
    // a swap waited with the minimal priority fee (busy chain): the further swaps of this operation pay the usual one
    if (pending.kind === 'swap' || pending.kind === 'swapReward') rb.normalSwapTip = true;
    this.save();
    this.out.log(
      `Transaktion nach ${waited} noch nicht im Block: mit höherer Gebühr neu gesendet (gleiche Transaktion, ` +
        `${formatUnits(BigInt(next.maxPriorityFeePerGas), 'gwei')} gwei Priority-Fee): ${this.chain.txLink(next.hash)}`,
    );
  }

  /**
   * An earlier transaction of the wallet (nonce `nonce`, sent by the app's browser, another bot of the app or
   * another wallet app with the same key) is not mined, and the bot's transaction waits behind it. After a while it
   * is replaced by an empty transaction to the own address, once.
   */
  private async unblock(rb: RebalanceState, pending: PendingTx, nonce: number): Promise<void> {
    const now = Date.now();
    if (pending.waitsFor?.nonce !== nonce) pending.waitsFor = { nonce, since: now };
    const blocked = pending.waitsFor;
    if (blocked.cancelSentAt || now - blocked.since < BLOCKED_CANCEL_MS) {
      this.save();
      this.throttledLog(
        `${this.chain.txLink(pending.hash)} wartet auf eine frühere Transaktion deiner Wallet (Nonce ${nonce}), die noch ` +
          'nicht im Block ist.',
        'waits-for',
      );
      return;
    }
    blocked.cancelSentAt = now;
    this.save();
    try {
      const hash = await this.chain.cancel({ nonce, maxFeePerGas: '0', maxPriorityFeePerGas: '0' });
      this.out.warn(
        `Eine frühere Transaktion deiner Wallet (Nonce ${nonce}) hängt seit über ${durationText((now - blocked.since) / 1000)} ` +
          `und hält den Schritt „${this.stepName(rb.step)}“ auf. Ich ersetze sie durch eine leere ` +
          `Transaktion: ${this.chain.txLink(hash)}`,
      );
    } catch (error) {
      this.out.warn(`Die hängende Transaktion mit Nonce ${nonce} ließ sich nicht ersetzen (${describeError(error)}). Ich warte weiter.`);
    }
  }

  private async send(
    rb: RebalanceState,
    kind: TxKind,
    label: string,
    request: TransactionRequest,
    priorityFeeWei?: bigint,
  ): Promise<TransactionReceipt> {
    try {
      return await this.chain.send(request, {
        label,
        priorityFeeWei,
        extraGas: SETTLING_KINDS.has(kind) ? GAUGE_SETTLE_GAS : 0n,
        onSigned: (tx) => {
          rb.pendingTx = { kind, ...tx, sentAt: Date.now() };
          this.save();
        },
        onBroadcastFailed: () => {
          rb.pendingTx = undefined;
          this.save();
        },
      });
    } catch (error) {
      if (error instanceof RevertedError) {
        if (error.receipt) await this.recordGas(error.receipt);
        rb.pendingTx = undefined;
        this.save();
      }
      throw error;
    }
  }

  private async ensureAllowance(
    rb: RebalanceState,
    token: TokenInfo,
    spender: string,
    amount: bigint,
    spenderName: string,
  ): Promise<void> {
    if (amount === 0n) return;
    const erc20 = new Contract(token.address, ERC20_ABI, this.chain.provider);
    // at the block of the last transaction: a lagging node would show the allowance before it and cost another one
    const current: bigint = await erc20.allowance(this.account, spender, { blockTag: this.chain.readTag });
    if (current >= amount) return;
    const approve = (value: bigint) => ({ to: token.address, data: erc20Iface.encodeFunctionData('approve', [spender, value]) });
    if (current > 0n) {
      try {
        await this.chain.provider.estimateGas({ ...approve(amount), from: this.account });
      } catch (error) {
        // no answer from the network is no refusal of the token: asked again later, without an extra transaction
        if (isNoAnswer(error)) throw error;
        // tokens like USDT only accept a new allowance after it was set to 0
        const reset = await this.send(rb, 'approve', `${token.symbol}-Freigabe zurücksetzen`, approve(0n));
        await this.complete(rb, 'approve', reset);
      }
    }
    const receipt = await this.send(rb, 'approve', `${token.symbol} für ${/^[A-Z][\w ]*(?:-Manager|-Hook|-Vertrag)$|^Router$/.test(spenderName) ? 'den ' : ''}${spenderName} freigeben`, approve(amount));
    await this.complete(rb, 'approve', receipt);
  }

  /**
   * Lets `spender` take `amount` of the token. Uniswap V4 takes tokens through Permit2: the token allows Permit2
   * (a transaction, only this amount), Permit2 allows the spender by a signature that goes with the step's
   * transaction (returned here; no transaction of its own). Undefined: the allowance is there already.
   */
  private async ensureSpender(
    rb: RebalanceState,
    token: TokenInfo,
    spender: string,
    amount: bigint,
    spenderName: string,
  ): Promise<SignedPermit | undefined> {
    if (!this.v4) {
      await this.ensureAllowance(rb, token, spender, amount, spenderName);
      return undefined;
    }
    if (amount === 0n) return undefined;
    await this.ensureAllowance(rb, token, PERMIT2, amount, 'Permit2-Vertrag');
    const deadline = await this.deadline();
    const now = Number(deadline) - DEADLINE_SECONDS;
    const current = await this.v4.permit2Allowance(this.account, token.address, spender, this.chain.readTag);
    if (current.amount >= amount && current.expiration > now + DEADLINE_SECONDS) return undefined;
    const permit = { token: token.address, amount, expiration: now + PERMIT2_SIGNATURE_SECONDS, nonce: current.nonce, spender, sigDeadline: deadline };
    if (this.chain.wallet && !(await this.accountHasCode())) return signPermit(this.chain.wallet, this.chain.chainId, permit);
    // A wallet with code (an EIP-7702 delegation): Permit2 checks the signature with that code (ERC-1271), which may
    // refuse it. The approval transaction works for every wallet.
    const receipt = await this.send(rb, 'approve', `${token.symbol} über Permit2 für den ${spenderName} freigeben`, {
      to: PERMIT2,
      data: permit2ApproveData(token.address, spender, amount, now + PERMIT2_EXPIRY_SECONDS),
    });
    await this.complete(rb, 'approve', receipt);
    return undefined;
  }

  private codeCheck?: { at: number; hasCode: Promise<boolean> };

  /** Whether the wallet has code (an EIP-7702 delegation), looked up every 10 minutes. */
  private accountHasCode(): Promise<boolean> {
    const now = Date.now();
    if (!this.codeCheck || now - this.codeCheck.at > 600_000) {
      const hasCode = this.chain.provider.getCode(this.account).then((code) => code !== '0x');
      hasCode.catch(() => {
        if (this.codeCheck?.hasCode === hasCode) this.codeCheck = undefined;
      });
      this.codeCheck = { at: now, hasCode };
    }
    return this.codeCheck.hasCode;
  }

  /**
   * Minimums of a mint or increase: fail only if the price moved by more than the slippage, not when a narrow
   * range takes a slightly different share of the tokens (see depositMinimums).
   */
  private depositMins(
    expected: { amount0: bigint; amount1: bigint },
    desired0: bigint,
    desired1: bigint,
    pool: PoolView,
    tickLower: number,
    tickUpper: number,
  ): { amount0: bigint; amount1: bigint } {
    const worst = depositMinimums(
      Number(desired0),
      Number(desired1),
      sqrtPriceX96ToNumber(pool.sqrtPriceX96),
      sqrtPriceAtTick(tickLower),
      sqrtPriceAtTick(tickUpper),
      this.cfg.slippagePercent,
    );
    return minimumAmounts(expected, worst, this.cfg.slippagePercent);
  }

  /** Minimums of taking liquidity out, in the same way. */
  private withdrawMins(
    expected: { amount0: bigint; amount1: bigint },
    liquidity: bigint,
    pool: PoolView,
    tickLower: number,
    tickUpper: number,
  ): { amount0: bigint; amount1: bigint } {
    const worst = withdrawMinimums(
      Number(liquidity),
      sqrtPriceX96ToNumber(pool.sqrtPriceX96),
      sqrtPriceAtTick(tickLower),
      sqrtPriceAtTick(tickUpper),
      this.cfg.slippagePercent,
    );
    return minimumAmounts(expected, worst, this.cfg.slippagePercent);
  }

  /** Where the withdrawn tokens of a V3-style pool come from; Uniswap V4 pays from the PoolManager and its PositionManager. */
  private flowSource(rb: RebalanceState): string | undefined {
    return this.v4 ? undefined : rb.pool;
  }

  /** The pool's price: whole token1 for one token0. */
  private poolPrice(meta: PoolMeta, pool: PoolView): number {
    return humanPrice(sqrtPriceX96ToNumber(pool.sqrtPriceX96), meta.token0.decimals, meta.token1.decimals);
  }

  /** What the pool's two tokens cost by the others. */
  private elsewhere(meta: PoolMeta): Promise<PricesElsewhere> {
    return this.oracle!.elsewhere(meta.address, meta.token0.address, meta.token1.address);
  }

  /**
   * What speaks against the pool's price of now (src/price-trust.ts): others name another one, or it is far beyond
   * `lower` … `upper` and nobody confirms it. Others are asked once it is far, or `anyway`.
   */
  private async priceDoubt(meta: PoolMeta, pool: PoolView, [lower, upper]: TrustedPrices, anyway = false): Promise<PriceDoubt | undefined> {
    const price = this.poolPrice(meta, pool);
    const share = strayed(price, lower, upper, pool.fee);
    if (share === undefined && !anyway) return undefined;
    const { usd0, usd1, silent } = await this.elsewhere(meta);
    const doubt = farPriceDoubt({ price, share, feePips: pool.fee, tokens: [[meta.token0.symbol, usd0], [meta.token1.symbol, usd1]], silent });
    // a test chain has no market, and mostly one pool
    return doubt?.forMs !== undefined && this.cfg.testChain ? undefined : doubt;
  }

  /** Outside its range, but the pool's price is one to wait out: the position stays; a message says so when it goes on. */
  private async waitsOutside(position: PositionData, meta: PoolMeta, pool: PoolView, now: number): Promise<boolean> {
    const price = (tick: number) => humanPrice(sqrtPriceAtTick(tick), meta.token0.decimals, meta.token1.decimals);
    const { kept, text, tell } = nextDoubt(this.state.doubt, await this.priceDoubt(meta, pool, [price(position.tickLower), price(position.tickUpper)], true), now);
    const same = sameDoubt(this.state.doubt, kept);
    this.state.doubt = kept;
    if (!same) this.save();
    if (!text) return false;
    const message = `${text}. ${PRICE_LOSS}: ` + (this.cfg.testMode ? 'Der Bot würde warten, bis der Preis passt.' : `Der Bot wartet, bis der Preis passt. ${this.hints.anyPrice}`);
    if (tell) await this.out.notify(`⏸ Position #${this.idText(position.tokenId)} (${meta.token0.symbol}/${meta.token1.symbol}): ${message}`);
    else this.throttledLog(message, 'price-doubt');
    return true;
  }

  /** Pauses a rebalance whose pool has such a price since it began (its tokens lie in the wallet). */
  private async waitsForPrice(rb: RebalanceState, meta: PoolMeta, pool: PoolView): Promise<boolean> {
    const price = this.poolPrice(meta, pool);
    const now = Date.now();
    const prices = rb.prices ?? [price, price];
    const { kept, text, tell } = nextDoubt(rb.doubt, await this.priceDoubt(meta, pool, prices), now);
    if (!text) {
      // (the one it began at stays the measure while the price is close to it: many small steps are a far one)
      if (!rb.prices || strayed(price, ...prices, pool.fee) !== undefined) rb.prices = [price, price];
      rb.doubt = undefined;
      return false;
    }
    rb.doubt = kept;
    rb.retryAt = now + PRICE_WAIT_MS;
    rb.retryReason = text;
    this.save();
    const message =
      `Rebalance von Position #${this.idText(rb.oldTokenId)} (${meta.token0.symbol}/${meta.token1.symbol}) wartet: ${text}. ${PRICE_LOSS}. ` +
      `Die Tokens liegen so lange im Wallet, ich sehe alle ${PRICE_WAIT_MS / 60_000} Minuten nach. ${this.hints.takePrice}`;
    if (tell) await this.out.notify(`⏸ ${message}`);
    else this.throttledLog(message, 'price-doubt');
    return true;
  }

  // ---------------------------------------------------------------- what a swap may cost (src/swap-guard.ts)

  private limitOf(meta: PoolMeta, pool: PoolView): SwapLimit {
    return swapLimit(isSteadyPair(this.chain.chainId.toString(), meta.token0, meta.token1), pool.fee);
  }

  /** What a swap of the pair's tokens loses against the pool's price of now, fee and price impact. */
  private costOf(pool: PoolView, { zeroForOne, amountIn }: PlannedSwap, out: bigint): number {
    return swapCost(Number(this.spotEstimate({ ...pool, fee: 0 }, zeroForOne, amountIn)), Number(out));
  }

  private slippageFor(meta: PoolMeta, pool: PoolView, swap: PlannedSwap, out: bigint): number {
    return guardedSlippage(this.costOf(pool, swap, out), this.limitOf(meta, pool), this.cfg.slippagePercent);
  }

  /**
   * Before a rebalance takes the position apart: would its swap cost too much now? Then the position stays as it is, and
   * the next look (half a minute later) plans the range anew around the price of then. By hand as well: nothing happens,
   * and a message says why.
   */
  private async waitsForSwap(position: PositionData, meta: PoolMeta, pool: PoolView, now: number, manual: boolean): Promise<boolean> {
    const { kept, text, tell } = nextDoubt(this.state.swapDoubt, await this.swapDoubtOf(position, meta, pool), now);
    const same = sameDoubt(this.state.swapDoubt, kept);
    this.state.swapDoubt = kept;
    if (!same) this.save();
    if (!text) return false;
    const name = `Position #${this.idText(position.tokenId)} (${meta.token0.symbol}/${meta.token1.symbol})`;
    const waits = `${text}. Die Position bleibt so lange, wie sie ist; ich sehe alle ${SWAP_WAIT_MS / 1000} Sekunden nach und stelle sie neu auf, sobald es günstig geht.`;
    if (manual) {
      this.manualRequested = false;
      await this.out.notify(`⏸ ${name} nicht neu aufgestellt. ${isInRange(pool.tick, position.tickLower, position.tickUpper) ? `${text}.` : waits}`);
    } else if (tell) await this.out.notify(`⏸ ${name}: ${waits}`);
    else this.throttledLog(waits, 'swap-doubt');
    return true;
  }

  private async swapDoubtOf(position: PositionData, meta: PoolMeta, pool: PoolView): Promise<PriceDoubt | undefined> {
    const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
    const held = amountsForLiquidity(Number(position.liquidity), sqrtP, sqrtPriceAtTick(position.tickLower), sqrtPriceAtTick(position.tickUpper));
    const limit = 1n << 255n;
    const budget0 = toBigIntFloor(held.amount0, limit) + position.tokensOwed0 + BigInt(this.state.leftover0);
    const budget1 = toBigIntFloor(held.amount1, limit) + position.tokensOwed1 + BigInt(this.state.leftover1);
    const range = this.targetRange(pool.tick, meta, position.tickLower, position.tickUpper);
    const plan = estimateSwap(Number(budget0), Number(budget1), sqrtP, sqrtPriceAtTick(range.tickLower), sqrtPriceAtTick(range.tickUpper), pool.fee / 1_000_000);
    const swap = { zeroForOne: plan.zeroForOne, amountIn: toBigIntFloor(plan.amountIn, plan.zeroForOne ? budget0 : budget1) };
    const worth = swap.zeroForOne ? Number(swap.amountIn) * sqrtP * sqrtP : Number(swap.amountIn);
    if (!(worth > valueInToken1(Number(budget0), Number(budget1), sqrtP) * DUST_FRACTION)) return undefined;
    let hook: HookCostError | undefined;
    const [own, way] = await Promise.all([
      this.quote(meta, swap.zeroForOne, swap.amountIn).catch((error: unknown) => {
        if (!(error instanceof HookCostError)) throw error;
        hook = error;
        return undefined;
      }),
      this.pairRoute({}, meta, pool, swap.zeroForOne, swap.amountIn),
    ]);
    const out = way?.route.amountOut ?? own?.amountOut;
    // (no quoter: what the swap brings is known right before it goes out, and looked at then)
    if (out === undefined) return hook && { text: describeError(hook).replace(/\.$/, '') };
    return swapDoubt(this.costOf(pool, swap, out), this.limitOf(meta, pool));
  }

  /**
   * In the middle of an operation: this swap costs too much now. A rebalance waits (its tokens lie in the wallet) and plans
   * range and swap anew with each look; what is added to a position goes in as far as it fits without the swap.
   */
  private async tooDear(rb: RebalanceState, meta: PoolMeta, pool: PoolView, swap: PlannedSwap, out: bigint, next: Step): Promise<boolean> {
    const now = Date.now();
    const { kept, text, tell } = nextDoubt(rb.swapDoubt, swapDoubt(this.costOf(pool, swap, out), this.limitOf(meta, pool)), now);
    if (!text) return false;
    if (next === 'increase') {
      this.out.warn(`${text}. Ich tausche nicht und zahle ein, was ohne den Tausch passt; der Rest bleibt für später im Wallet.`);
      rb.step = next;
      this.save();
      return true;
    }
    rb.swapDoubt = kept;
    rb.retryAt = now + SWAP_WAIT_MS;
    rb.retryReason = text;
    // (an aggregator that failed before is asked again)
    rb.routeTried = undefined;
    this.save();
    const message =
      `Rebalance von Position #${this.idText(rb.oldTokenId)} (${meta.token0.symbol}/${meta.token1.symbol}) wartet: ${text}. ` +
      `Die Tokens liegen so lange im Wallet; ich plane alle ${SWAP_WAIT_MS / 1000} Sekunden Range und Tausch neu und mache weiter, sobald es günstig geht.`;
    if (tell) await this.out.notify(`⏸ ${message}`);
    else this.throttledLog(message, 'swap-doubt');
    return true;
  }

  /**
   * How far the pool's price of now is off the market, for a question before money goes in by hand; undefined where it is
   * not, or nobody else names one.
   */
  async offMarket(): Promise<number | undefined> {
    if (!this.state.tokenId) return undefined;
    const position = await this.readPosition(BigInt(this.state.tokenId));
    const [meta, pool] = await Promise.all([this.poolMeta(position.pool), this.readPool(position.pool)]);
    const { usd0, usd1 } = await this.elsewhere(meta);
    const gap = marketGap(this.poolPrice(meta, pool), usd0, usd1);
    return gap !== undefined && isOffMarket(gap, pool.fee) ? gap : undefined;
  }

  /** Output of a swap at the current price less the pool fee (no price impact): only when the quoter fails. */
  private spotEstimate(pool: PoolView, zeroForOne: boolean, amountIn: bigint): bigint {
    const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
    const rate = zeroForOne ? sqrtP * sqrtP : 1 / (sqrtP * sqrtP);
    return toBigIntFloor(Number(amountIn) * rate * (1 - pool.fee / 1_000_000), 1n << 255n);
  }

  private async positionTicks(tokenId: bigint): Promise<{ tickLower: number; tickUpper: number }> {
    if (this.fables) {
      const range = await this.fablesRange(tokenId);
      return { tickLower: range.tickLower, tickUpper: range.tickUpper };
    }
    if (this.v4) {
      const position = await this.v4.position(tokenId);
      return position ? { tickLower: position.tickLower, tickUpper: position.tickUpper } : { tickLower: 0, tickUpper: 0 };
    }
    const position = await this.npm.positions(tokenId);
    return { tickLower: Number(position.tickLower), tickUpper: Number(position.tickUpper) };
  }

  private async positionLiquidity(tokenId: bigint): Promise<bigint> {
    const blockTag = this.chain.readTag;
    if (this.fables) return this.fables.shares(await this.fablesRange(tokenId), this.account, blockTag);
    if (this.v4) return (await this.npm.getPositionLiquidity(tokenId, { blockTag })) as bigint;
    return (await this.npm.positions(tokenId, { blockTag })).liquidity as bigint;
  }

  /**
   * A simulation of the next transaction (expected amounts). Shortly after the wallet's own transaction a node
   * behind it would let it fail (approval or tokens not there yet): then it is tried at that transaction's block,
   * and if it works there the step is tried again shortly instead of counting as a failure.
   */
  private async simulate<T>(run: () => Promise<T>, request: { to: string; data: string }): Promise<T> {
    try {
      return await run();
    } catch (error) {
      await this.chain.lagOrThrow(error, () => this.chain.provider.call({ ...request, from: this.account, blockTag: this.chain.readTag }));
      throw error;
    }
  }

  // ---------------------------------------------------------------- swap planning

  /** Decides direction and size of the swap so the budget matches the new range. Null if no swap is needed. */
  private async planSwap(
    meta: PoolMeta,
    pool: PoolView,
    tickLower: number,
    tickUpper: number,
    budget0: bigint,
    budget1: bigint,
    /** Value (in token1) already in the position the budget is added to. */
    held = 0,
  ): Promise<SwapDecision | null> {
    const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
    const sqrtA = sqrtPriceAtTick(tickLower);
    const sqrtB = sqrtPriceAtTick(tickUpper);
    const x0 = Number(budget0);
    const x1 = Number(budget1);
    const total = valueInToken1(x0, x1, sqrtP);
    if (!(total > 0)) throw new Error('Kein Guthaben für die neue Position.');

    const plan = estimateSwap(x0, x1, sqrtP, sqrtA, sqrtB, pool.fee / 1_000_000);
    const available = plan.zeroForOne ? budget0 : budget1;
    // the position's value only spares small swaps of a budget that mostly fits as it is (the rest waits as a
    // leftover); a budget that hardly fits without the swap (rewards swapped into one token, an increase with one
    // token) needs it whatever the position holds, or nothing would go in at all
    const fits = held > 0 ? fittingValue(x0, x1, sqrtP, sqrtA, sqrtB) : total;
    const dust = (fits * 2 >= total ? total + Math.max(held, 0) : total) * DUST_FRACTION;
    const isDust = (amount: bigint) =>
      amount === 0n || (plan.zeroForOne ? Number(amount) * sqrtP * sqrtP : Number(amount)) < dust;

    let amountIn = toBigIntFloor(plan.amountIn, available);
    let quoted: bigint | undefined;
    let priceAfter: bigint | undefined;
    for (let round = 0; round < 6; round++) {
      if (isDust(amountIn)) return null;
      const quote = await this.quote(meta, plan.zeroForOne, amountIn);
      if (!quote) return { zeroForOne: plan.zeroForOne, amountIn };
      quoted = quote.amountOut;
      priceAfter = quote.sqrtPriceX96After;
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
      if (diff * 2000n <= amountIn) break; // less than 0.05 % change
      amountIn = nextAmount;
      quoted = undefined;
      priceAfter = undefined;
    }
    if (isDust(amountIn)) return null;
    if (quoted === undefined) {
      const quote = await this.quote(meta, plan.zeroForOne, amountIn);
      quoted = quote?.amountOut;
      priceAfter = quote?.sqrtPriceX96After;
    }
    return { zeroForOne: plan.zeroForOne, amountIn, amountOut: quoted, sqrtPriceX96After: priceAfter || undefined };
  }

  /**
   * Thin pool (often the own position was much of its liquidity): the swap to the ratio would move the price out of
   * the new range (the mint could not happen and the next plan would swap back) or the position would take less
   * than MIN_RANGE_SHARE of the budget at the price after it. Then the swap is cut to the size that puts the most
   * value into the position, by quotes; the rest stays as leftovers, a top-up swaps it once arbitrage has moved the
   * price back (a swap in parts). Null if no swap at all puts the most in.
   */
  private async limitSwap(
    rb: RebalanceState,
    meta: PoolMeta,
    pool: PoolView,
    range: { tickLower: number; tickUpper: number },
    swap: SwapDecision,
  ): Promise<SwapDecision | null> {
    if (swap.amountOut === undefined || !swap.sqrtPriceX96After) return swap;
    const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
    const sqrtA = sqrtPriceAtTick(range.tickLower);
    const sqrtB = sqrtPriceAtTick(range.tickUpper);
    const x0 = Number(rb.budget0);
    const x1 = Number(rb.budget1);
    const total = valueInToken1(x0, x1, sqrtP);
    if (!(total > 0)) return swap;
    // Value of the position at the price before the swap, the price arbitrage brings back: liquidity minted at the
    // price after the own swap, valued where it will be. A swap that only pushes a thin pool towards one end of the
    // range (so the position takes mostly one token) gains nothing: the way back costs the position as much.
    const deposited = (amountIn: bigint, amountOut: bigint, after: bigint) => {
      const s = sqrtPriceX96ToNumber(after);
      if (!(s > sqrtA && s < sqrtB)) return 0;
      const y0 = swap.zeroForOne ? x0 - Number(amountIn) : x0 + Number(amountOut);
      const y1 = swap.zeroForOne ? x1 + Number(amountOut) : x1 - Number(amountIn);
      const back = amountsForLiquidity(liquidityForAmountsNumber(y0, y1, s, sqrtA, sqrtB), sqrtP, sqrtA, sqrtB);
      return valueInToken1(back.amount0, back.amount1, sqrtP);
    };
    const full = deposited(swap.amountIn, swap.amountOut, swap.sqrtPriceX96After);
    if (full >= MIN_RANGE_SHARE * total) return swap;

    // The planned amount may itself be off (the refinement does not settle when every amount moves the price a
    // lot). The swap moves the price towards the side the range then needs less of: the amount without any price
    // impact is the most worth trying.
    const available = swap.zeroForOne ? BigInt(rb.budget0) : BigInt(rb.budget1);
    const plain = toBigIntFloor(estimateSwap(x0, x1, sqrtP, sqrtA, sqrtB, pool.fee / 1_000_000).amountIn, available);
    const upper = plain > swap.amountIn ? plain : swap.amountIn;
    // golden-section search over the share of that amount, one quote per round
    type Candidate = { amountIn: bigint; amountOut: bigint; after: bigint; value: number };
    const tried = new Map<number, Candidate | undefined>();
    const at = async (t: number): Promise<Candidate | undefined> => {
      if (tried.has(t)) return tried.get(t);
      const amountIn = toBigIntFloor(Number(upper) * t, upper);
      let candidate: Candidate | undefined;
      if (amountIn > 0n) {
        const quote = await this.quote(meta, swap.zeroForOne, amountIn);
        if (quote) {
          candidate = { amountIn, ...quote, after: quote.sqrtPriceX96After, value: deposited(amountIn, quote.amountOut, quote.sqrtPriceX96After) };
        }
      }
      tried.set(t, candidate);
      return candidate;
    };
    const ratio = (Math.sqrt(5) - 1) / 2;
    let lo = 0;
    let hi = 1;
    let m1 = hi - ratio * (hi - lo);
    let m2 = lo + ratio * (hi - lo);
    for (let round = 0; round < 8; round++) {
      const [c1, c2] = [await at(m1), await at(m2)];
      if ((c1?.value ?? 0) >= (c2?.value ?? 0)) {
        hi = m2;
        m2 = m1;
        m1 = hi - ratio * (hi - lo);
      } else {
        lo = m1;
        m1 = m2;
        m2 = lo + ratio * (hi - lo);
      }
    }
    let best: Candidate = { amountIn: swap.amountIn, amountOut: swap.amountOut, after: swap.sqrtPriceX96After, value: full };
    for (const candidate of tried.values()) if (candidate && candidate.value > best.value) best = candidate;
    const without = deposited(0n, 0n, pool.sqrtPriceX96);
    const tokenIn = swap.zeroForOne ? meta.token0 : meta.token1;
    const chosen: SwapDecision | null =
      without >= best.value
        ? null
        : { zeroForOne: swap.zeroForOne, amountIn: best.amountIn, amountOut: best.amountOut, sqrtPriceX96After: best.after };
    const share = Math.max(best.value, without) / total;
    if (share >= MIN_RANGE_SHARE) {
      this.out.log(`Tausch an die Liquidität des Pools angepasst: ${chosen ? this.fmt(chosen.amountIn, tokenIn) : 'kein Tausch'} statt ${this.fmt(swap.amountIn, tokenIn)}.`);
      return chosen;
    }
    const impact = Math.abs(sqrtPriceX96ToNumber(best.after) ** 2 / sqrtP ** 2 - 1) * 100;
    const text =
      'Der Pool ist zu dünn für den ganzen Tausch ins Verhältnis: ' +
      (chosen
        ? `Ich tausche ${this.fmt(chosen.amountIn, tokenIn)} (bewegt den Preis um etwa ` +
          `${impact > 100 ? 'über 100' : impact.toFixed(1).replace('.', ',')} %), `
        : 'Ich tausche nicht, ') +
      `so kommen etwa ${Math.round(share * 100)} % des Betrags in die Position. Der Rest bleibt im Wallet und wird ` +
      'nachgelegt, sobald es passt. Besser: eine breitere Range oder ein Pool mit mehr Liquidität.';
    if (rb.thinPool) {
      this.out.warn(text);
    } else {
      rb.thinPool = true;
      this.save();
      await this.out.notify(text);
    }
    return chosen;
  }

  /**
   * The best offer of an aggregator for one of the pair's tokens against the other, if it brings more than the own pool
   * after its extra gas. Undefined without one, after a failed try, or when the answers take too long.
   */
  private async pairRoute(rb: Pick<RebalanceState, 'routeTried'>, meta: PoolMeta, pool: PoolView, zeroForOne: boolean, amountIn: bigint): Promise<PairRoute | undefined> {
    if (!this.aggregators.length || rb.routeTried || amountIn <= 0n) return undefined;
    const [tokenIn, tokenOut] = zeroForOne ? [meta.token0, meta.token1] : [meta.token1, meta.token0];
    const ask = async (): Promise<PairRoute | undefined> => {
      const chainId = this.chain.chainId.toString();
      const [own, ...routes] = await Promise.all([
        this.quote(meta, zeroForOne, amountIn).then(
          (quote) => quote?.amountOut ?? this.spotEstimate(pool, zeroForOne, amountIn),
          (error: unknown) => {
            // no swap in the own pool: an offer has to cost less than the most a hook may take
            if (error instanceof HookCostError) return this.spotEstimate({ ...pool, fee: MAX_HOOK_SWAP_COST_PIPS }, zeroForOne, amountIn);
            throw error;
          },
        ),
        ...this.aggregators.map(async (aggregator) => {
          try {
            const route = await aggregator.route(chainId, tokenIn.address, tokenOut.address, amountIn, { in: tokenIn.decimals, out: tokenOut.decimals });
            return route && { aggregator, route };
          } catch {
            return undefined;
          }
        }),
      ]);
      const offers: PairRoute[] = [];
      for (const offer of routes) {
        if (!offer || offer.route.amountOut <= own) continue;
        const more = offer.route.amountOut - own;
        const gain = own > 0n ? Number(more) / Number(own) : Infinity;
        const extraGas = offer.route.gas > POOL_SWAP_GAS ? offer.route.gas - POOL_SWAP_GAS : 0n;
        const worth = await this.leftoverWorth(meta, zeroForOne ? 0n : more, zeroForOne ? more : 0n, extraGas).catch(() => undefined);
        if (routeWorthIt(gain, worth)) offers.push({ ...offer, zeroForOne, amountIn, gain });
      }
      return offers.sort((a, b) => b.gain - a.gain)[0];
    };
    return Promise.race([ask().catch(() => undefined), sleep(SWAP_ROUTE_TIMEOUT_MS).then(() => undefined)]);
  }

  /**
   * Swaps the pair's token over an aggregator; its transaction is checked (router, tokens, amount, this wallet as the
   * receiver, the minimum) before it is signed. False if it did not go through: nothing was swapped then and the own
   * pool does it (`routeTried` holds that over a restart).
   */
  private async swapPairWith(rb: RebalanceState, meta: PoolMeta, pool: PoolView, way: PairRoute): Promise<boolean> {
    const { aggregator, route, zeroForOne, amountIn } = way;
    if (zeroForOne && this.holdsNative(rb)) return false;
    const [tokenIn, tokenOut] = zeroForOne ? [meta.token0, meta.token1] : [meta.token1, meta.token0];
    rb.routeTried = true;
    this.save();
    const slippage = this.slippageFor(meta, pool, way, route.amountOut);
    let receipt: TransactionReceipt;
    try {
      const tx = await aggregator.build(
        route,
        {
          tokenIn: tokenIn.address,
          tokenOut: tokenOut.address,
          amountIn,
          recipient: this.account,
          minOut: applySlippage(route.amountOut, slippage),
        },
        slippage,
        await this.deadline(),
      );
      await this.ensureAllowance(rb, tokenIn, tx.to, amountIn, aggregator.name);
      rb.swapPrice = this.poolPrice(meta, pool);
      rb.swapTo = undefined;
      const more = Number.isFinite(way.gain) ? ` (${formatNumber(Math.round(way.gain * 100_000) / 1000)} % mehr als im eigenen Pool)` : '';
      receipt = await this.sendSwap(
        rb,
        'swap',
        `Tausche ${this.fmt(amountIn, tokenIn)} über ${aggregator.name} gegen mindestens ${this.fmt(tx.minOut, tokenOut)}${more}`,
        { to: tx.to, data: tx.data },
      );
    } catch (error) {
      // a transaction that may still get in decides first
      if (rb.pendingTx) throw error;
      this.out.warn(`Tausch über ${aggregator.name} ging nicht (${describeError(error)}). Ich tausche im eigenen Pool.`);
      return false;
    }
    await this.complete(rb, 'swap', receipt);
    return true;
  }

  /**
   * The best way of an aggregator from the reward token to token0 or token1 (compared by value in token1), if it brings
   * at least AGGREGATOR_REWARD_EDGE more than the DEX's own pool or the DEX has none. An aggregator that knows no way is
   * left out, and one that does not answer (`silent`: what it failed with).
   */
  private async aggregatorRewardRoute(
    reward: TokenInfo,
    amount: bigint,
    meta: PoolMeta,
    direct: { tokenOut: TokenInfo; amountOut: bigint } | undefined,
  ): Promise<{ best?: RewardAggregatorRoute; silent?: unknown }> {
    if (!this.aggregators.length) return {};
    const pool = await this.readPool(meta.address);
    const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
    const valueOf = (tokenOut: TokenInfo, amountOut: bigint) => (tokenOut === meta.token1 ? Number(amountOut) : Number(amountOut) * sqrtP * sqrtP);
    const chainId = this.chain.chainId.toString();
    let silent: unknown;
    const found = await Promise.all(
      this.aggregators.flatMap((aggregator) =>
        [meta.token0, meta.token1].map(async (tokenOut) => {
          try {
            const route = await aggregator.route(chainId, reward.address, tokenOut.address, amount, { in: reward.decimals, out: tokenOut.decimals });
            return route && route.amountOut > 0n ? { aggregator, route, tokenOut, value: valueOf(tokenOut, route.amountOut) } : undefined;
          } catch (error) {
            if (isSilentService(error)) silent = error;
            return undefined;
          }
        }),
      ),
    );
    let best: (Omit<RewardAggregatorRoute, 'ownDoes'> & { value: number }) | undefined;
    for (const option of found) if (option && Number.isFinite(option.value) && (!best || option.value > best.value)) best = option;
    if (!best) return { silent };
    const directValue = direct ? valueOf(direct.tokenOut, direct.amountOut) : 0;
    return best.value > directValue * (1 + AGGREGATOR_REWARD_EDGE) ? { best: { ...best, ownDoes: directValue >= best.value * (1 - REWARD_OWN_LOSS) } } : {};
  }

  /**
   * Swaps the reward token over an aggregator: the transaction from its API is checked (router, tokens, amount, this
   * wallet as the receiver, the minimum) before it is signed. Returns why it did not go through: nothing was swapped then.
   */
  private async swapRewardWith(rb: RebalanceState, reward: TokenInfo, amount: bigint, way: RewardAggregatorRoute): Promise<Error | undefined> {
    const { aggregator, route, tokenOut } = way;
    const minOut = applySlippage(route.amountOut, this.cfg.slippagePercent);
    let tx: { to: string; data: string; value: bigint; minOut: bigint };
    try {
      tx = await aggregator.build(
        route,
        { tokenIn: reward.address, tokenOut: tokenOut.address, amountIn: amount, recipient: this.account, minOut },
        this.cfg.slippagePercent,
        await this.deadline(),
      );
    } catch (error) {
      if (isNoAnswer(error)) throw error;
      return error as Error;
    }
    if (tx.value !== 0n || tx.minOut < minOut) return new Error(`${aggregator.name} hat einen anderen Tausch gebaut als angefragt`);
    let receipt: TransactionReceipt;
    try {
      await this.ensureAllowance(rb, reward, tx.to, amount, aggregator.name);
      const label = `Tausche ${this.fmt(amount, reward)} über ${aggregator.name} gegen mindestens ${this.fmt(tx.minOut, tokenOut)}`;
      receipt = await this.sendSwap(rb, 'swapReward', label, { to: tx.to, data: tx.data });
    } catch (error) {
      // a transaction that may still get in decides first; a silent node, or too little gas, is no word about the offer
      if (rb.pendingTx || isNoAnswer(error) || error instanceof GasShortError || error instanceof SaveError) throw error;
      return error as Error;
    }
    await this.complete(rb, 'swapReward', receipt);
    return undefined;
  }

  /**
   * No offer for the reward went through, and the DEX's own pools are no way: asked anew with the next try of the step, but
   * the position does not wait for it for long. Then the reward stays in the wallet, for the next one's swap if there is one.
   */
  private async retryReward(rb: RebalanceState, reward: TokenInfo, amount: bigint, failure: unknown): Promise<void> {
    rb.rewardOffers = (rb.rewardOffers ?? 0) + 1;
    if (rb.rewardOffers < REWARD_OFFERS) {
      this.save();
      throw failure;
    }
    rb.rewardOffers = undefined;
    await this.leaveReward(rb, reward, amount, `${this.fmt(amount, reward)} ließen sich gerade nicht tauschen (${describeError(failure)}).`);
  }

  /** What the best offer for a reward brings less than it is worth, in percent, where that is too much; undefined: it is fine, or nobody names a price. */
  private async rewardLoss(reward: TokenInfo, amount: bigint, into: TokenInfo, out: bigint): Promise<number | undefined> {
    const [usdIn, usdOut] = await Promise.all([reward, into].map((token) => this.oracle?.usd(token.address).catch(() => undefined)));
    if (!usdIn || !usdOut) return undefined;
    const lost = swapCost(Number(formatUnits(amount, reward.decimals)) * usdIn, Number(formatUnits(out, into.decimals)) * usdOut) * 100;
    return lost > REWARD_MAX_LOSS_PERCENT ? lost : undefined;
  }

  /** The reward is not swapped now: it waits in the wallet for the next one's swap if there is one, and the operation goes on. */
  private async leaveReward(rb: RebalanceState, reward: TokenInfo, amount: bigint, said: string): Promise<void> {
    if (rb.kind === undefined || rb.kind === 'compound') {
      this.keepReward(rb, reward, amount, `${said} Ich behalte sie im Wallet und tausche sie mit den nächsten Rewards.`);
      return;
    }
    this.dropCarry(reward.address);
    await this.recordPayout(reward, amount);
    this.out.warn(`${said} Die Rewards bleiben in deinem Wallet.`);
    rb.rewardAmount = undefined;
    rb.step = 'swap';
    this.save();
  }

  /**
   * The reward over a hub token of the chain (WETH or a stablecoin) to token0 or token1, two swaps in the DEX's own
   * pools, when there is no direct pool or this way brings REWARD_HUB_EDGE more (compared by value in token1).
   */
  private async hubRewardRoute(
    reward: TokenInfo,
    amount: bigint,
    meta: PoolMeta,
    direct: { tokenOut: TokenInfo; amountOut: bigint } | undefined,
  ): Promise<{ hub: TokenInfo; key: number; hubAmount: bigint; tokenOut: TokenInfo; amountOut: bigint } | undefined> {
    if (this.v4 || !this.factory) return undefined;
    const skip = new Set([reward.address, meta.token0.address, meta.token1.address].map((address) => getAddress(address)));
    const candidates = (this.rewardHubs ?? [this.oracle?.gasWethAddress, ...(this.oracle?.stableAddresses() ?? [])])
      .filter((address): address is string => !!address)
      .map((address) => getAddress(address))
      .filter((address, index, list) => !skip.has(address) && list.indexOf(address) === index);
    if (!candidates.length) return undefined;
    const pool = await this.readPool(meta.address);
    const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
    const valueOf = (tokenOut: TokenInfo, amountOut: bigint) => (tokenOut === meta.token1 ? Number(amountOut) : Number(amountOut) * sqrtP * sqrtP);
    const keys = await this.poolKeys();
    const found = await Promise.all(
      candidates.map(async (address) => {
        try {
          // a hub without code (a test chain) or that is no token is left out
          const hub = await this.tokenInfo(address).catch(() => undefined);
          if (!hub) return undefined;
          let first: { key: number; amountOut: bigint } | undefined;
          for (const key of keys) {
            const pair = await this.dex.poolOf(this.factory!, reward.address, hub.address, key);
            if (pair === ZeroAddress || (await this.dex.pool(pair, this.chain.provider).liquidity()) === 0n) continue;
            const quote = await this.quoteIn({ pool: pair, tokenIn: reward.address, tokenOut: hub.address, key, amountIn: amount }, undefined, true);
            if (quote && quote.amountOut > 0n && (!first || quote.amountOut > first.amountOut)) first = { key, amountOut: quote.amountOut };
          }
          if (!first) return undefined;
          const second = await this.rewardRoute(hub, first.amountOut, meta);
          if (!second) return undefined;
          return { hub, key: first.key, hubAmount: first.amountOut, tokenOut: second.tokenOut, amountOut: second.amountOut, value: valueOf(second.tokenOut, second.amountOut) };
        } catch (error) {
          if (isNoAnswer(error)) throw error;
          return undefined;
        }
      }),
    );
    let best: ({ hub: TokenInfo; key: number; hubAmount: bigint; tokenOut: TokenInfo; amountOut: bigint } & { value: number }) | undefined;
    for (const option of found) if (option && Number.isFinite(option.value) && (!best || option.value > best.value)) best = option;
    if (!best) return undefined;
    const directValue = direct ? valueOf(direct.tokenOut, direct.amountOut) : 0;
    return best.value > directValue * (1 + REWARD_HUB_EDGE) ? best : undefined;
  }

  /** Best direct pool from the reward token to token0 or token1, compared by value in token1. */
  private async rewardRoute(
    reward: TokenInfo,
    amount: bigint,
    meta: PoolMeta,
  ): Promise<{ tokenOut: TokenInfo; key: number; amountOut: bigint } | undefined> {
    const pool = await this.readPool(meta.address);
    const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
    const keys = await this.poolKeys();
    // all pools to both tokens at once; ties go to token0 and the smaller key as before
    const routes = await Promise.all(
      [meta.token0, meta.token1].flatMap((tokenOut) =>
        keys.map(async (key) => {
          const address = await this.dex.poolOf(this.factory!, reward.address, tokenOut.address, key);
          if (address === ZeroAddress) return undefined;
          // a pool without liquidity at its price gives no quote (the quoter walks its empty ticks until it reverts,
          // e.g. Pharaoh's thin PHAR pools): left out without asking
          if ((await this.dex.pool(address, this.chain.provider).liquidity()) === 0n) return undefined;
          const quote = await this.quoteIn(
            { pool: address, tokenIn: reward.address, tokenOut: tokenOut.address, key, amountIn: amount },
            undefined,
            true,
          );
          if (!quote || quote.amountOut === 0n) return undefined;
          const value = tokenOut === meta.token1 ? Number(quote.amountOut) : Number(quote.amountOut) * sqrtP * sqrtP;
          return { tokenOut, key, amountOut: quote.amountOut, value };
        }),
      ),
    );
    let best: { tokenOut: TokenInfo; key: number; amountOut: bigint; value: number } | undefined;
    for (const route of routes) if (route && (!best || route.value > best.value)) best = route;
    return best;
  }

  /** Tick spacings (Aero) or fee tiers (Uniswap) the factory has pools for. */
  private async poolKeys(): Promise<number[]> {
    this.keyList ??= await this.dex.keys(this.factory!);
    return this.keyList;
  }

  private quote(meta: PoolMeta, zeroForOne: boolean, amountIn: bigint) {
    return this.quoteIn(
      {
        pool: meta.address,
        tokenIn: zeroForOne ? meta.token0.address : meta.token1.address,
        tokenOut: zeroForOne ? meta.token1.address : meta.token0.address,
        key: meta.key,
        amountIn,
      },
      meta.v4 && { key: meta.v4, zeroForOne },
    );
  }

  private async quoteIn(
    input: {
      pool: string;
      tokenIn: string;
      tokenOut: string;
      key: number;
      amountIn: bigint;
    },
    v4?: { key: PoolKey; zeroForOne: boolean },
    /** One of several candidate pools (reward route): a refusal only leaves this pool out, no warning. */
    candidate = false,
  ): Promise<{ amountOut: bigint; sqrtPriceX96After: bigint } | undefined> {
    try {
      if (this.v4) {
        if (!v4) return undefined;
        return await this.v4.quote(v4.key, v4.zeroForOne, input.amountIn, this.account);
      }
      return await this.dex.quote(this.quoter, input, this.account);
    } catch (error) {
      // without an answer the step is tried again: "no quote" would skip the pool (AERO left unswapped)
      if (isNoAnswer(error)) throw error;
      if (candidate) return undefined;
      // the hook of the pool takes too much right now: no swap there, the tokens stay in the wallet until it goes
      if (error instanceof HookCostError) throw error;
      if (!this.quoterWarned) {
        this.quoterWarned = true;
        this.out.warn(`Quoter nicht verfügbar (${describeError(error)}). Ich rechne ohne Preiswirkung des Swaps.`);
      }
      return undefined;
    }
  }

  // ---------------------------------------------------------------- test mode

  private async preview(
    position: PositionData,
    meta: PoolMeta,
    pool: PoolView,
    stakeAfter: boolean,
    manual: boolean,
  ): Promise<void> {
    if (this.previewShown && !manual) {
      this.throttledLog(`${this.hints.observeMode}: Ein Rebalance wäre jetzt fällig (Details siehe oben).`);
      return;
    }
    if (!manual) this.previewShown = true;
    const amounts = amountsForLiquidity(
      Number(position.liquidity),
      sqrtPriceX96ToNumber(pool.sqrtPriceX96),
      sqrtPriceAtTick(position.tickLower),
      sqrtPriceAtTick(position.tickUpper),
    );
    const limit = 1n << 255n;
    const budget0 = toBigIntFloor(amounts.amount0, limit) + position.tokensOwed0 + BigInt(this.state.leftover0);
    const budget1 = toBigIntFloor(amounts.amount1, limit) + position.tokensOwed1 + BigInt(this.state.leftover1);
    const range = this.targetRange(pool.tick, meta, position.tickLower, position.tickUpper);
    let swapText = 'kein Swap nötig';
    try {
      const swap = await this.planSwap(meta, pool, range.tickLower, range.tickUpper, budget0, budget1);
      if (swap) {
        const tokenIn = swap.zeroForOne ? meta.token0 : meta.token1;
        const tokenOut = swap.zeroForOne ? meta.token1 : meta.token0;
        const out = swap.amountOut === undefined ? '?' : this.fmt(swap.amountOut, tokenOut);
        swapText = `${this.fmt(swap.amountIn, tokenIn)} gegen ca. ${out}`;
      }
    } catch (error) {
      swapText = `Berechnung fehlgeschlagen: ${describeError(error)}`;
    }
    const reward = this.rewardSymbol();
    const steps = [
      position.staked
        ? this.farms
          ? `Position aus der Farm nehmen (${reward}-Rewards gehen an dein Wallet)`
          : `Position aus dem Gauge holen (${this.rewardSymbol()}-Rewards gehen an dein Wallet)`
        : undefined,
      `Liquidität abziehen: ca. ${this.fmt(budget0, meta.token0)} und ${this.fmt(budget1, meta.token1)}`,
      position.staked || this.dex.positionRewards ? `${reward}-Rewards in die Pool-Tokens tauschen` : undefined,
      `tauschen: ${swapText}`,
      `neue Position anlegen: ${this.describeTicks(meta, range.tickLower, range.tickUpper)} ` +
        `(${this.describeRangeSetting()})`,
      stakeAfter ? (this.farms ? 'neue Position in die Farm bringen' : 'neue Position im Gauge staken') : undefined,
    ].filter((step): step is string => step !== undefined);
    const headline = manual
      ? `${this.hints.observeMode}: Vorschau für Position #${this.idText(position.tokenId)}, es wird nichts gesendet.`
      : `${this.hints.observeMode}: Position #${this.idText(position.tokenId)} ist ` +
        `${this.oneShot ? '' : `seit über ${durationText(this.cfg.waitSeconds)} `}aus dem Bereich.`;
    await this.out.notify(
      [
        `${headline} Ein echter Lauf würde jetzt:`,
        ...steps.map((step, index) => `  ${index + 1}. ${step}`),
        this.hints.goLive,
      ].join('\n'),
    );
  }

  // ---------------------------------------------------------------- range

  /** Range for a new position at `tick`: the manual setting, otherwise the ±percent of the start position. */
  private targetRange(
    tick: number,
    meta: PoolMeta,
    fallbackLower: number,
    fallbackUpper: number,
  ): { tickLower: number; tickUpper: number } {
    const { below, above } = this.rangePercents(fallbackLower, fallbackUpper);
    return rangeFromPercent(tick, meta.tickSpacing, below, above);
  }

  /**
   * Range optimizer: the width of AUTO_RANGE_WIDTHS with the best net APR for the new position (its APR from the
   * pool's rates as in the table "Range & APR", less what its rebalances cost at the pair's volatility). Undefined
   * (the start's width) when the volatility or the rates are not known.
   */
  private async chooseAutoPercent(rb: RebalanceState, meta: PoolMeta, pool: PoolView): Promise<number | undefined> {
    try {
      // the volatility goes by the names: a token that only bears a coin's name does not move like it
      const named = this.cfg.testChain || this.wrappedGas || [meta.token0, meta.token1].every((token) => movesAsNamed(this.chain.chainId.toString(), token.address, token.symbol));
      const sigma = this.volatility && named ? await this.volatility(meta.token0.symbol, meta.token1.symbol) : undefined;
      if (sigma === undefined || !this.oracle) {
        this.out.log('Range automatisch: die Schwankung des Paars ist nicht bekannt, ich nehme die Breite vom Start.');
        return undefined;
      }
      const position = await this.readPosition(BigInt(rb.oldTokenId));
      const view = await this.aprView(position, meta, pool, AUTO_RANGE_WIDTHS.map((p) => ({ below: p, above: p })));
      const way = { staked: rb.stakeAfter === true, farms: this.farms, positionRewards: this.dex.positionRewards !== undefined };
      const costs = rebalanceCosts(pool.fee, this.chain.chainId, view.referenceUsd ?? 1000, this.state.swapShare);
      // a width whose APR is not known (no price, fees not measured yet) cannot be compared
      const known = (range: AprRange) =>
        way.positionRewards || (way.staked && way.farms)
          ? range.aero !== undefined || range.fees !== undefined
          : way.staked
            ? range.aero !== undefined
            : range.fees !== undefined;
      const rows = view.ranges
        .filter((range) => range.below === range.above && AUTO_RANGE_WIDTHS.includes(range.below) && known(range))
        .map((range) => netRange(range.below, earningApr(range.aero, range.fees, way), sigma, costs))
        .sort((a, b) => a.percent - b.percent);
      const best = bestNetRange(rows);
      if (!best) {
        this.out.log('Range automatisch: die APR je Breite ist gerade nicht bekannt, ich nehme die Breite vom Start.');
        return undefined;
      }
      const sign = (value: number) => signed(value, `${Math.round(Math.abs(value)).toLocaleString('de-DE')} %`);
      this.out.log(
        `Range automatisch: ±${formatNumber(best.percent)} % (netto ${sign(best.net)} im Jahr nach den Kosten der Rebalances; ` +
          `Schwankung des Paars ${Math.round(sigma * 100).toLocaleString('de-DE')} % im Jahr; ${rows.map((row) => `±${formatNumber(row.percent)} % ${sign(row.net)}`).join(', ')}).`,
      );
      return best.percent;
    } catch (error) {
      this.out.log(`Range automatisch: ${describeError(error)}. Ich nehme die Breite vom Start.`);
      return undefined;
    }
  }

  /**
   * The price sits next to a bound of the range planned for the new position (closer than RANGE_EDGE_SHARE of a
   * step, or of a fifth of a wider range), and a range planned now would be another one: worth placing it again
   * (at most MAX_RECENTRES times a rebalance, then it is minted as planned while the price is inside).
   */
  private driftedToEdge(rb: RebalanceState, meta: PoolMeta, tick: number): boolean {
    if (rb.kind !== undefined || rb.topUps !== undefined || rb.tickLower === undefined || rb.tickUpper === undefined) return false;
    if ((rb.recentres ?? 0) >= MAX_RECENTRES || !isInRange(tick, rb.tickLower, rb.tickUpper)) return false;
    const width = rb.tickUpper - rb.tickLower;
    const margin = Math.max(RANGE_EDGE_SHARE * meta.tickSpacing, width / 10);
    if (Math.min(tick - rb.tickLower, rb.tickUpper - tick) >= margin) return false;
    const fresh = this.targetRange(tick, meta, rb.tickLower, rb.tickUpper);
    return fresh.tickLower !== rb.tickLower || fresh.tickUpper !== rb.tickUpper;
  }

  private rangePercents(fallbackLower: number, fallbackUpper: number): { below: number; above: number } {
    // the range optimizer's choice of this rebalance (0: none, the start's width)
    const auto = this.cfg.autoRange ? this.state.rebalance?.autoPercent : undefined;
    if (auto) return { below: auto, above: auto };
    const manual = this.cfg.range;
    if (manual) return manual;
    const percent = this.state.start?.percent ?? symmetricPercent(fallbackLower, fallbackUpper);
    return { below: percent, above: percent };
  }

  private describeRangeSetting(): string {
    if (this.cfg.autoRange) {
      const percent = this.state.start?.percent;
      return `automatisch, die Breite mit der besten Netto-APR${percent === undefined ? '' : ` (ohne Daten ±${formatNumber(percent)} % wie beim Start)`}`;
    }
    const manual = this.cfg.range;
    if (manual) return `manuell, −${formatNumber(manual.below)} % / +${formatNumber(manual.above)} % um den Preis`;
    const percent = this.state.start?.percent;
    if (percent === undefined) return 'wie die alte Position';
    return `wie beim Start, ±${formatNumber(percent)} % um den Preis`;
  }

  // ---------------------------------------------------------------- status for the app

  /**
   * Reads the position right after a rebalance or compound. A node that lags behind may not know the new
   * position yet: then the app shows "being read" (status hides a view of another position) and the next check
   * comes soon.
   */
  private async readNewPosition(): Promise<void> {
    try {
      await this.observe();
    } catch (error) {
      this.out.log(`Die neue Position wird gleich gelesen (${describeError(error)}).`);
    }
  }

  private async observe(): Promise<{ position: PositionData; meta: PoolMeta; pool: PoolView }> {
    const tokenId = BigInt(this.state.tokenId!);
    // the pool of a position read before: its state is read together with the position
    const knownPool = this.positionPools.get(tokenId);
    const early = knownPool
      ? this.readPool(knownPool).then(
          (view) => ({ view }),
          (error: unknown) => ({ error }),
        )
      : undefined;
    const position = await this.readPosition(tokenId);
    const meta = await this.poolMeta(position.pool);
    let pool: PoolView;
    const read = early && knownPool === position.pool ? await early : undefined;
    if (read && 'view' in read) pool = read.view;
    else if (read) throw read.error;
    else pool = await this.readPool(position.pool);
    await this.buildView(position, meta, pool);
    return { position, meta, pool };
  }

  private async buildView(position: PositionData, meta: PoolMeta, pool: PoolView): Promise<void> {
    this.learnPool(position.pool, meta); // also after a move to another pool
    const hookFee = await this.hookFee(meta);
    const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
    const amounts = amountsForLiquidity(
      Number(position.liquidity),
      sqrtP,
      sqrtPriceAtTick(position.tickLower),
      sqrtPriceAtTick(position.tickUpper),
    );
    const dec0 = meta.token0.decimals;
    const dec1 = meta.token1.decimals;
    const amount0 = amounts.amount0 / 10 ** dec0;
    const amount1 = amounts.amount1 / 10 ** dec1;
    const price = humanPrice(sqrtP, dec0, dec1);
    const rangeView = (tickLower: number, tickUpper: number): RangeView => ({
      tickLower,
      tickUpper,
      priceLower: humanPrice(sqrtPriceAtTick(tickLower), dec0, dec1),
      priceUpper: humanPrice(sqrtPriceAtTick(tickUpper), dec0, dec1),
      widthPercent: rangeWidthPercent(tickLower, tickUpper),
    });

    // the reads of the view go out together (fees, rewards, prices, APR); none depends on another
    const stats = this.state.stats;
    const rewardAddress = this.rewardTokenAddress();
    const usd = (address: string) => this.oracle!.usd(address).catch(() => undefined);
    const usdAgain = (address: string) => this.oracle!.again(address).catch(() => undefined);
    const feesRead = (async () => {
      if (this.fables) {
        // Fables: fees booked for the wallet and what its unstaked shares earned since (the staked ones' go to the voters)
        if (position.liquidity === 0n && position.tokensOwed0 === 0n && position.tokensOwed1 === 0n) return { fees0: 0, fees1: 0, unknown: false };
        try {
          const owed = await this.fablesFees(await this.fablesRange(position.tokenId), 'latest');
          return { fees0: Number(formatUnits(owed.amount0, dec0)), fees1: Number(formatUnits(owed.amount1, dec1)), unknown: false };
        } catch {
          return { fees0: 0, fees1: 0, unknown: true };
        }
      }
      // a farmed position stays in the wallet and keeps its fees (most farmed pools give them all to the voters); one
      // in the MasterChef keeps them as well, its user collects them through it
      const inChef = this.chef !== undefined && position.staked && position.mine;
      if ((position.staked && !this.farming && !inChef) || position.liquidity === 0n || (position.owner !== this.account && !inChef)) {
        return { fees0: 0, fees1: 0, unknown: false };
      }
      try {
        const owed = this.v4
          ? await this.v4.feesOwed({ tokenId: position.tokenId, poolId: position.pool, tickLower: position.tickLower, tickUpper: position.tickUpper })
          : await (inChef ? this.chef!.asPositionManager() : this.npm).collect.staticCall(
              { tokenId: position.tokenId, recipient: this.account, amount0Max: MAX_UINT128, amount1Max: MAX_UINT128 },
              { from: this.account },
            );
        return { fees0: Number(formatUnits(owed.amount0, dec0)), fees1: Number(formatUnits(owed.amount1, dec1)), unknown: false };
      } catch {
        return { fees0: 0, fees1: 0, unknown: true }; // shown as 0, but the compound must not take it for "nothing to do"
      }
    })();
    const rewardRead = (async () => {
      const reward = rewardAddress ? await this.tokenInfo(getAddress(rewardAddress)).catch(() => undefined) : undefined;
      if (this.fables) {
        // FABLES are the wallet's (all its Fables positions), claimable once an hour's settlement is posted
        const rewardSymbol = reward?.symbol ?? this.rewardSymbol();
        if (!this.fablesStream) {
          return { reward, rewardSymbol, rewardsNote: 'Die Beweise von Fables erreicht der Bot hier nicht; die FABLES stehen auf fables.fi.', unknown: false };
        }
        try {
          const owed = await this.fablesOwed();
          return {
            reward,
            rewards: Number(formatUnits(owed?.amount ?? 0n, reward?.decimals ?? 18)),
            rewardSymbol,
            rewardsAtLeast: owed?.atLeast,
            rewardsAsOf: owed ? owed.asOf * 1000 : undefined,
            unknown: false,
          };
        } catch (error) {
          // shown as unknown, but the compound must not take it for "nothing to do"
          return { reward, rewardSymbol, rewardsNote: `Beweise von Fables gerade nicht lesbar (${describeError(error)}).`, unknown: true };
        }
      }
      if (this.nestWallet) {
        // Nest and Alandale: the NEST or LUTE of the whole wallet (all its positions on the DEX), as the server counts them
        const rewardSymbol = reward?.symbol ?? this.rewardSymbol();
        if (!this.nest) {
          const site = rewardServer(this.dex.id)?.site ?? 'der Seite des DEX';
          const where = this.inBrowser
            ? `In der Web-App erreicht der Bot den Server von ${this.dex.name} nicht (er erlaubt keine Abfragen aus dem Browser); die ${rewardSymbol} stehen auf ${site}, die Android-App und der Rechner-Bot holen sie ab.`
            : `Den Server von ${this.dex.name} erreicht der Bot hier nicht; die ${rewardSymbol} stehen auf ${site}.`;
          return { reward, rewardSymbol, rewardsNote: where, unknown: false };
        }
        try {
          const owed = await this.nest.owed(this.account);
          return { reward, rewards: Number(formatUnits(owed.amount, reward?.decimals ?? 18)), rewardSymbol, rewardsAsOf: owed.asOf, unknown: false };
        } catch (error) {
          // shown as unknown, but the compound must not take it for "nothing to do"
          return { reward, rewardSymbol, rewardsNote: `Server von ${this.dex.name} gerade nicht lesbar (${describeError(error)}).`, unknown: true };
        }
      }
      if (this.dex.positionRewards) {
        // Pharaoh: the gauge pays the position itself, no staking
        if (position.liquidity === 0n && !this.state.rebalance) return { reward, unknown: false };
        try {
          const earned = await this.positionEarned(position.pool, position.tokenId);
          return {
            reward,
            rewards: Number(formatUnits(earned, reward?.decimals ?? 18)),
            rewardSymbol: reward?.symbol ?? this.dex.positionRewards.symbol,
            unknown: false,
          };
        } catch {
          return { reward, unknown: true }; // shown as 0, but the compound must not take it for "nothing to do"
        }
      }
      if (!position.staked) return { reward, unknown: false };
      if (this.chef) {
        // the MasterChef has no minimum stake time: pendingCake is what harvest or withdraw pay now
        try {
          const earned = await this.chef.pendingCake(position.tokenId);
          return {
            reward,
            rewards: Number(formatUnits(earned, reward?.decimals ?? 18)),
            // the token calls itself "Cake"; the app writes CAKE like PancakeSwap does
            rewardSymbol: this.rewardSymbol(),
            unknown: false,
          };
        } catch {
          return { reward, unknown: true }; // shown as 0, but the compound must not take it for "nothing to do"
        }
      }
      if (this.farming) {
        try {
          const key = await this.farmKeyOf(position.tokenId);
          if (!key) return { reward, unknown: false };
          const earned = await this.farming.earned(key, position.tokenId, this.account).catch((error: unknown) => {
            this.farmedKeys.delete(position.tokenId);
            throw error;
          });
          return {
            reward,
            rewards: Number(formatUnits(earned.reward, reward?.decimals ?? 18)),
            rewardSymbol: reward?.symbol ?? this.rewardSymbol(),
            unknown: false,
          };
        } catch {
          return { reward, unknown: true }; // shown as 0, but the compound must not take it for "nothing to do"
        }
      }
      // Hybra: what the wallet gets, the rHYBR at the conversion rate (earned() answers only the depositor)
      const earning = this.hybra
        ? this.hybra.earned(position.gauge, position.tokenId, this.account).then((value) => {
            if (value === undefined) throw new Error('nicht für diese Wallet gestakt');
            return value;
          })
        : this.dex.classicGauges
          ? new Contract(position.gauge, CLASSIC_GAUGE_ABI, this.chain.provider).earned(this.account, position.tokenId)
          : new Contract(position.gauge, GAUGE_ABI, this.chain.provider).earned(this.account, [position.tokenId]);
      const [earned, window] = await Promise.all([
        earning.then(
          (value: bigint) => value,
          () => undefined,
        ),
        this.penaltyWindow(position, true),
      ]);
      const decimals = reward?.decimals ?? 18;
      // inside the minimum stake time earned() leaves out what the penalty would take (all of it at 100 %): the
      // amount without the penalty is read piece by piece, so the card shows what the position has earned
      const inWindow = window !== undefined && window.blocksLeft > 0n;
      const [gross, timing] =
        inWindow && earned !== undefined
          ? await Promise.all([
              this.grossRewardsOf(position).catch(() => undefined),
              this.stakeTiming(window, Date.now()).catch(() => undefined),
            ])
          : [undefined, undefined];
      return {
        reward,
        rewards: earned === undefined ? undefined : Number(formatUnits(earned, decimals)),
        rewardsLocked:
          gross !== undefined && earned !== undefined && gross > earned ? Number(formatUnits(gross - earned, decimals)) : undefined,
        rewardSymbol: earned === undefined ? undefined : (reward?.symbol ?? this.rewardSymbol()),
        penaltyEndBlock: inWindow ? window.endBlock.toString() : undefined,
        penaltyEndAt: timing?.leftSeconds === undefined ? undefined : Date.now() + timing.leftSeconds * 1000,
        unknown: earned === undefined,
      };
    })();
    // a price that cannot be read now only skips this sample: it must never stop the check of the range
    const pricesRead =
      stats
        ? Promise.all([usd(meta.token0.address), usd(meta.token1.address), rewardAddress ? usd(getAddress(rewardAddress)) : undefined])
        : Promise.resolve([undefined, undefined, undefined] as const);
    const aprRead = this.aprView(position, meta, pool).then(
      (view): { view?: AprView; error?: unknown } => ({ view }),
      (error: unknown): { view?: AprView; error?: unknown } => ({ error }),
    );
    const [fees, staking, kept, aprResult] = await Promise.all([feesRead, rewardRead, pricesRead, aprRead]);
    // the pool moved away from the kept prices (they live for a minute): read again, so a fall shows in the value at once
    const moved = movedAway(kept[0], kept[1], price);
    const prices = moved ? ([(await usdAgain(meta.token0.address)) ?? kept[0], (await usdAgain(meta.token1.address)) ?? kept[1], kept[2]] as const) : kept;
    const { fees0, fees1 } = fees;
    const { reward, rewards, rewardsLocked, rewardSymbol, rewardsAtLeast, rewardsAsOf, rewardsNote, penaltyEndBlock, penaltyEndAt } = staking as typeof staking & {
      rewards?: number;
      rewardsLocked?: number;
      rewardSymbol?: string;
      rewardsAtLeast?: boolean;
      rewardsAsOf?: number;
      rewardsNote?: string;
      penaltyEndBlock?: string;
      penaltyEndAt?: number;
    };
    const earningsUnknown = fees.unknown || staking.unknown;

    // value for profit and loss: position, open fees and rewards, leftovers in the wallet
    const now = Date.now();
    const left0 = Number(formatUnits(BigInt(this.state.leftover0), dec0));
    const left1 = Number(formatUnits(BigInt(this.state.leftover1), dec1));
    const total0 = amount0 + fees0 + left0;
    const total1 = amount1 + fees1 + left1;
    let totalValue: number | undefined;
    let pnl: PnlValue[] | undefined;
    let usd0: number | undefined;
    let usd1: number | undefined;
    let rewardUsd: number | undefined;
    // (with the last price the value stays on the card, but is not recorded)
    const stalePrice = prices[0] === undefined || prices[1] === undefined;
    if (stats) {
      if (stats.unit !== 'USD' && prices[0] !== undefined && prices[1] !== undefined) this.toDollars(stats, prices[1], meta.token1.symbol);
      if (stats.unit === 'USD') {
        [usd0, usd1] = [this.usdOrLast(meta.token0.address, prices[0]), this.usdOrLast(meta.token1.address, prices[1])];
        if (usd0 !== undefined && usd1 !== undefined) {
          totalValue = total0 * usd0 + total1 * usd1;
          // the rewards held back in the minimum stake time count as well: forfeiting them is a loss
          const allRewards = (rewards ?? 0) + (rewardsLocked ?? 0);
          rewardUsd = allRewards && reward ? prices[2] : undefined;
          if (allRewards && rewardUsd !== undefined) totalValue += allRewards * rewardUsd;
          // rewards kept in the wallet for a later swap are the position's as well
          const carry = this.state.rewardCarry;
          if (carry && rewardAddress && prices[2] !== undefined && getAddress(carry.token) === getAddress(rewardAddress)) {
            const info = await this.tokenInfo(getAddress(carry.token)).catch(() => undefined);
            if (info) totalValue += Number(formatUnits(BigInt(carry.amount), info.decimals)) * prices[2];
          }
        }
      } else {
        totalValue = total0 * price + total1;
      }
      const busy = this.state.rebalance !== undefined || position.liquidity === 0n;
      if (totalValue !== undefined && !busy) {
        // a value without the fees or rewards that could not be read is too low: shown, but not recorded
        const inUsd = stats.unit === 'USD';
        if (!earningsUnknown && !(inUsd && stalePrice)) {
          const price0 = inUsd ? usd0! : price;
          const price1 = inUsd ? usd1! : 1;
          if (now - this.ownTxAt < OWN_TX_SETTLE_MS) stats.look = undefined;
          else {
            // the user may have put money in, taken some out or collected on the DEX's page
            const moved = bookForeignFlows(stats, {
              id: position.tokenId.toString(),
              liquidity: position.liquidity.toString(),
              amount0,
              amount1,
              fees0,
              fees1,
              // rewards of the whole wallet (Fables, Nest): another position may have collected them
              rewards: rewardsAsOf !== undefined ? 0 : (rewards ?? 0),
              price0,
              price1,
              ...(inUsd && prices[2] !== undefined ? { priceReward: prices[2] } : {}),
            });
            if (moved) this.reportForeign(position, moved, stats.unit);
          }
          await this.valueGas(stats);
          stats.earn = observe(
            stats.earn,
            {
              open: { id: position.tokenId.toString(), fees0, fees1, rewards: (rewards ?? 0) + (rewardsLocked ?? 0) },
              total0,
              total1,
              price0,
              price1,
              ...(inUsd && prices[2] !== undefined ? { priceReward: prices[2] } : {}),
              value: totalValue,
            },
            now,
            stats.gas,
            stats.payout,
          );
          if (this.state.opening) {
            this.takeOpening(stats, this.state.opening, totalValue);
            this.state.opening = undefined;
            this.save();
          }
          this.lastValue = sampleOf(stats, totalValue, now);
          const kept = keepValue(stats, this.lastValue);
          const count = stats.samples.length;
          addSample(stats, totalValue, now);
          if (kept || stats.samples.length !== count || stats.samples[stats.samples.length - 1]?.t === now) this.save();
        }
        pnl = profitAndLoss(stats, totalValue, now);
      }
    }

    let apr = aprResult.view;
    if (!apr) {
      apr = this.view?.apr;
      this.throttledLog(`APR konnte nicht gelesen werden: ${describeError(aprResult.error)}`, 'apr-failed');
    }
    const start = this.state.start;
    const percents = this.rangePercents(position.tickLower, position.tickUpper);
    const next = rangeFromPercent(pool.tick, meta.tickSpacing, percents.below, percents.above);
    const aprError = apr ? undefined : describeError(aprResult.error);
    this.view = {
      ...(aprError !== undefined ? { aprError } : {}),
      tokenId: position.tokenId.toString(),
      pool: position.pool,
      token0: meta.token0.symbol,
      token1: meta.token1.symbol,
      tokenAddresses: [
        meta.token0.address,
        meta.token1.address,
        ...((this.dex.gauges || this.unstakedRewards || this.farms || this.fables) && this.rewardTokenAddress()
          ? [getAddress(this.rewardTokenAddress()!)]
          : []),
      ],
      tickSpacing: meta.tickSpacing,
      price,
      range: rangeView(position.tickLower, position.tickUpper),
      inRange: isInRange(pool.tick, position.tickLower, position.tickUpper),
      empty: position.liquidity === 0n,
      inWallet: position.mine,
      staked: position.staked,
      hasGauge: position.gauge !== ZeroAddress,
      // Algebra and Pharaoh: the fee the pool takes right now (it follows the volatility)
      // Fables: its hook sets the fee at every swap (the pool stores none; its key holds V4's marker of a dynamic fee)
      feeTier: this.dex.gauges || this.fables ? undefined : hookFee ? hookFee.lpPips : this.dex.dynamicFee ? pool.fee : meta.key,
      ...(hookFee ? { hookFee } : {}),
      swapShare: this.state.swapShare,
      dynamicFee: this.dex.dynamicFee || this.fables ? true : undefined,
      positionRewards: this.unstakedRewards || undefined,
      farming: this.farms || undefined,
      feePool: (this.dex.feePools && meta.key === FEE_POOL_KEY) || undefined,
      amount0,
      amount1,
      fees0,
      fees1,
      value: (amount0 + fees0) * price + amount1 + fees1,
      rewards,
      rewardsLocked,
      earningsUnknown,
      rewardSymbol,
      ...(rewardsAtLeast ? { rewardsAtLeast } : {}),
      ...(rewardsAsOf !== undefined ? { rewardsAsOf } : {}),
      ...(rewardsNote ? { rewardsNote } : {}),
      start: start && {
        ...rangeView(start.tickLower, start.tickUpper),
        percent: start.percent ?? symmetricPercent(start.tickLower, start.tickUpper),
      },
      next: { ...rangeView(next.tickLower, next.tickUpper), manual: this.cfg.range !== undefined, ...percents },
      penaltyEndBlock,
      penaltyEndAt,
      leftover0: left0,
      leftover1: left1,
      usd0,
      usd1,
      rewardUsd,
      totalValue,
      unit: stats?.unit,
      pnl,
      apr,
      updatedAt: now,
    };
    if (knownPair(this.state.pair)?.addresses.join() !== `${meta.token0.address},${meta.token1.address}`) {
      this.state.pair = { symbols: [meta.token0.symbol, meta.token1.symbol], addresses: [meta.token0.address, meta.token1.address] };
      this.save();
    }
  }

  private rewardTokenAddress(): string | undefined {
    const chainId = this.chain.chainId.toString();
    if (this.unstakedRewards || this.farming || this.chef || this.dex.classicGauges || this.fables) {
      return this.cfg.rewardToken ?? dexContracts(this.dex.id, chainId)?.rewardToken;
    }
    return this.cfg.rewardToken ?? this.state.rewardToken ?? REWARD_TOKENS[chainId];
  }

  /** Symbol of the token the position earns: AERO in the gauge, the farm's reward (BLACK, THE), Pharaoh's PHAR, NEST, LUTE. */
  private rewardSymbol(): string {
    const info = dexInfo(this.dex.id);
    return info.farming ?? this.dex.positionRewards?.symbol ?? (this.nestWallet ? info.positionRewards : undefined) ?? info.gaugeReward ?? 'AERO';
  }

  /** Rewards paid without staking: by the pool's gauge to the position (Pharaoh, Ramses) or for the whole wallet (Nest). */
  private get unstakedRewards(): boolean {
    return this.dex.positionRewards !== undefined || this.nestWallet;
  }

  /** Name of a step for the log and the app (Algebra farming: "Farm" instead of "Gauge"). */
  private stepName(step: Step): string {
    if (this.farms && step === 'unstake') return 'aus der Farm holen';
    if (this.farms && step === 'stake') return 'in die Farm bringen';
    return STEP_NAMES[step];
  }

  /**
   * Algebra farming: the key of the farm a position is in (undefined: not farmed). Kept while the position stays in
   * that farm; a failed read with it forgets it (left and entered again elsewhere by hand).
   */
  private async farmKeyOf(tokenId: bigint): Promise<IncentiveKey | undefined> {
    const known = this.farmedKeys.get(tokenId);
    if (known) return known;
    const key = await this.farming!.farmedKey(tokenId, this.chain.readTag);
    if (key) this.farmedKeys.set(tokenId, key);
    return key;
  }

  /** Pharaoh: the gauge that pays the positions of a pool (ZeroAddress: none). A failed read is asked again. */
  private rewardGaugeOf(pool: string): Promise<string> {
    const rewards = this.dex.positionRewards!;
    let gauge = this.rewardGauges.get(pool);
    if (!gauge) {
      gauge = rewards.gaugeOf(pool, this.chain.provider);
      this.rewardGauges.set(pool, gauge);
      gauge.catch(() => this.rewardGauges.delete(pool));
    }
    return gauge;
  }

  /** Pharaoh: the open rewards of a position in the reward token (0 without gauge or reward token). */
  private async positionEarned(pool: string, tokenId: bigint): Promise<bigint> {
    const rewards = this.dex.positionRewards;
    const token = this.rewardTokenAddress();
    if (!rewards || !token) return 0n;
    const gauge = await this.rewardGaugeOf(pool);
    if (gauge === ZeroAddress) return 0n;
    return rewards.earned(gauge, getAddress(token), tokenId, this.chain.provider);
  }

  /**
   * Pharaoh: the call at the position manager that pays the open rewards of a position, to go into the same
   * multicall as withdraw or collect; undefined if there is nothing to claim. A failed read leaves the rewards on the
   * position (they stay claimable, also later on phar.gg), the step goes on.
   */
  private async claimCall(pool: string, tokenId: bigint): Promise<string | undefined> {
    const rewards = this.dex.positionRewards;
    const token = this.rewardTokenAddress();
    if (!rewards || !token) return undefined;
    try {
      if ((await this.positionEarned(pool, tokenId)) === 0n) return undefined;
    } catch (error) {
      if (isNoAnswer(error)) throw error;
      this.out.warn(`${rewards.symbol}-Rewards von Position #${this.idText(tokenId)} ließen sich nicht lesen (${describeError(error)}). Sie bleiben an der Position.`);
      return undefined;
    }
    return rewards.claimData(tokenId, [getAddress(token)]);
  }

  /**
   * Rewards paid in this transaction (gauge on unstake, Pharaoh's getReward): a pool token goes into the budget,
   * the reward token is swapped later (swapReward).
   */
  private async takeRewards(rb: RebalanceState, receipt: TransactionReceipt, token0: string, token1: string): Promise<void> {
    for (const [token, amount] of incomingTransfers(receipt, this.account, [rb.pool])) {
      if (amount === 0n) continue;
      this.state.rewardToken = token;
      if (token === token0) rb.budget0 = (BigInt(rb.budget0) + amount).toString();
      else if (token === token1) rb.budget1 = (BigInt(rb.budget1) + amount).toString();
      else {
        rb.rewardToken = token;
        rb.rewardAmount = (BigInt(rb.rewardAmount ?? '0') + amount).toString();
      }
      const info = await this.tokenInfo(token);
      this.out.log(`${(this.dex.positionRewards || this.farms) && !this.chef ? info.symbol : this.rewardSymbol()}-Rewards erhalten: ${this.fmt(amount, info)}`);
    }
  }

  /** A dollar price that cannot be read right now: the one last read, for an hour. */
  private usdOrLast(address: string, value: number | undefined): number | undefined {
    const last = this.lastPrices.get(address);
    if (value !== undefined) this.lastPrices.set(address, { usd: value, at: Date.now() });
    return value ?? (last && Date.now() - last.at < LAST_PRICE_MS ? last.usd : undefined);
  }

  /** The dollar price for the books: the last one while none can be read. */
  private async usdNow(address: string): Promise<number | undefined> {
    return this.usdOrLast(address, await this.oracle!.usd(address).catch(() => undefined));
  }

  private async aprView(
    position: PositionData,
    meta: PoolMeta,
    pool: PoolView,
    extra: { below: number; above: number }[] = [],
  ): Promise<AprView> {
    const oracle = this.oracle!;
    const notes: string[] = [];
    const rewardAddress = this.rewardTokenAddress();
    const reward = rewardAddress ? await this.tokenInfo(getAddress(rewardAddress)).catch(() => undefined) : undefined;
    const usdOf = (address: string) => oracle.usd(address).then((value) => this.usdOrLast(address, value));
    const [rates, usd0, usd1, rewardUsd] = await Promise.all([
      this.farming ? this.farmRates(position) : this.dex.positionRewards ? this.positionRewardRates(position) : this.poolRates(position),
      usdOf(meta.token0.address),
      usdOf(meta.token1.address),
      reward ? oracle.usd(reward.address).catch(() => undefined) : Promise.resolve(undefined),
    ]);
    const view: AprView = {
      updatedAt: Date.now(),
      rewardSymbol: this.chef ? this.rewardSymbol() : (reward?.symbol ?? this.rewardSymbol()),
      current: { earning: 'nichts' },
      ranges: [],
      notes,
    };
    if (this.farming) {
      const farm = rates as FarmPoolRates;
      const symbol = view.rewardSymbol;
      if (farm.noFarm) notes.push(`Der Pool hat gerade keine Farm: keine ${symbol}-Rewards.`);
      else if (farm.farmEmpty) notes.push(`Die Farm des Pools hat nichts mehr zu verteilen: gerade keine ${symbol}-Rewards.`);
      else if (rewardUsd === undefined) notes.push(`${symbol}-APR: kein Dollarpreis für ${symbol} auf dieser Chain.`);
      if (farm.bonus) notes.push(farm.bonusCounted ? `Dazu zahlt die Farm einen Bonus in ${farm.bonus}; er steht mit seinem Dollarwert im ${symbol}-APR.` : `Dazu zahlt die Farm einen Bonus in ${farm.bonus} (nicht im APR: kein Dollarpreis).`);
      if (farm.feesToVoters) {
        notes.push(`Die Handelsgebühren des Pools gehen ganz an die Voter: Positionen verdienen nur ${symbol} in der Farm.`);
      } else if (rates.fees0PerSecond === undefined) {
        notes.push(FEE_APR_PENDING);
      }
    } else if (this.chef) {
      const symbol = view.rewardSymbol;
      if (position.gauge === ZeroAddress) notes.push(`Der Pool hat gerade keine ${symbol}-Farm: nur Handelsgebühren.`);
      else if (rates.emissionsPerSecond === 0) notes.push(`Die ${symbol}-Farm des Pools zahlt gerade nichts (die Tagesperiode ist abgelaufen).`);
      else if (rewardUsd === undefined) notes.push(`${symbol}-APR: kein Dollarpreis für ${symbol} auf dieser Chain.`);
      if (position.gauge !== ZeroAddress) {
        notes.push(
          `In der Farm verdient die Position ${symbol} und weiter ihre Handelsgebühren. Mit veCAKE-Boost (bis 2×) gibt es mehr ${symbol}; ` +
            'der Bot rechnet ohne Boost.',
        );
      }
      if (rates.fees0PerSecond === undefined) {
        notes.push(FEE_APR_PENDING);
      }
    } else if (!this.dex.gauges) {
      view.feesOnly = true;
      if (rates.fees0PerSecond === undefined) {
        notes.push(FEE_APR_PENDING);
      }
      if (this.fables) {
        notes.push(
          'Gestakte Anteile verdienen FABLES statt Handelsgebühren (die Gebühren gehen an die Voter), ungestakte die Gebühren ' +
            'abzüglich der Claim-Fee. FABLES werden nach dem Kapital im Bereich verteilt (gleich für jede Breite, solange der Preis ' +
            'drin ist), stündlich für die ganze Wallet abgerechnet und durch die Fee Credits gedeckelt; ihren APR zeigt der Pool-Finder.',
        );
      }
      if (this.dex.positionRewards) {
        const symbol = this.dex.positionRewards.symbol;
        notes.push(
          rates.emissionsPerSecond === undefined
            ? `Dazu kommen ${symbol}-Rewards des Gauges (oft der größte Teil des Ertrags); ihre Rate ließ sich gerade nicht lesen, hier nicht im APR. Der Bot holt sie bei jedem Rebalance und Compound ab.`
            : rates.emissionsPerSecond === 0
              ? `Das Gauge des Pools zahlt diese Woche keine ${symbol}.`
              : rewardUsd === undefined
                ? `${symbol}-APR: kein Dollarpreis für ${symbol} auf dieser Chain.`
                : `${symbol}-Rewards des Gauges (Rate dieser Woche, von der Chain gelesen) bekommt jede Position in der Range, auch ohne Staken, ` +
                  'geteilt mit der Liquidität am Preis; sie stehen im APR mit den Gebühren. Der Bot holt sie bei jedem Rebalance und Compound ab.',
        );
      }
      if (this.nestWallet) {
        notes.push(
          `In den Pools mit Emissionen gehen die Handelsgebühren an die Voter. Die Position verdient ${this.rewardSymbol()}, solange der Preis in ihrer ` +
            `Range liegt; die zählt der Server von ${this.dex.name} für die ganze Wallet (hier nicht messbar). Ihren APR zeigt der Pool-Finder ` +
            `(DefiLlama, Ø des Pools); der Bot holt die ${this.rewardSymbol()} bei jedem Rebalance und Compound ab.`,
        );
      }
    } else {
      const symbol = this.rewardSymbol();
      if (position.gauge === ZeroAddress) notes.push(`Der Pool hat kein Gauge: keine ${symbol}-Rewards, nur Handelsgebühren.`);
      else if (rates.emissionsPerSecond === undefined) notes.push(`${symbol}-APR: Zu diesem Gauge gibt es noch keine Daten.`);
      else if (rates.emissionsPerSecond === 0 && this.dex.classicGauges) notes.push(`Das Gauge verteilt gerade keine ${symbol}.`);
      else if (rewardUsd === undefined) notes.push(`${symbol}-APR: kein Dollarpreis für ${view.rewardSymbol} auf dieser Chain.`);
      if (this.hybra && position.gauge !== ZeroAddress) {
        notes.push('Hybra: Die Handelsgebühren gehen an die Voter (auch ungestakt verdient die Position keine). Die HYBR zählen, wie der Bot die rHYBR einlöst (gerade 80 %).');
      }
      if (rates.fees0PerSecond === undefined) {
        notes.push(
          this.dex.classicGauges
            ? FEE_APR_PENDING
            : 'Gebühren-APR: Zu diesem Pool gibt es keine Daten über den Handel.',
        );
      }
    }
    if (usd0 === undefined || usd1 === undefined) {
      notes.push(`Kein Dollarpreis für ${meta.token0.symbol}/${meta.token1.symbol}: APR nicht berechenbar.`);
      view.noPrice = true;
      return view;
    }
    const windows = [rates.emissionWindow, rates.feeWindow].filter((w): w is number => w !== undefined);
    if (windows.length) view.windowHours = Math.round(Math.min(...windows) / 360) / 10;
    const prices: Prices = {
      usd0,
      usd1,
      decimals0: meta.token0.decimals,
      decimals1: meta.token1.decimals,
      rewardUsd,
      rewardDecimals: reward?.decimals ?? 18,
    };
    const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
    const liquidity = Number(position.liquidity);
    const inRange = isInRange(pool.tick, position.tickLower, position.tickUpper);
    const ownValue = liquidity * liquidityUnitValue(sqrtP, position.tickLower, position.tickUpper, prices);
    // the pool's liquidity at the current tick without this position (a new range replaces it)
    const otherActive = rates.liquidity - (inRange ? liquidity : 0);
    // Pharaoh, Ramses: the gauge pays every position in range, so the rewards are shared like the fees
    const otherStaked = this.dex.positionRewards ? otherActive : rates.stakedLiquidity - (inRange && position.staked ? liquidity : 0);
    const current = aprOf(liquidity, ownValue, inRange, otherActive, otherStaked, rates, prices);
    const earning = liquidity === 0 || !inRange ? 'nichts' : position.staked ? 'aero' : 'gebuehren';
    // a farmed position keeps its swap fees besides the rewards (a position staked in Aero's gauge gives them up)
    const stakedApr = this.farms && current.aero !== undefined ? current.aero + (current.fees ?? 0) : current.aero;
    const feesApr = this.dex.positionRewards && current.fees !== undefined ? current.fees + (current.aero ?? 0) : current.fees;
    const earnedApr = earning === 'aero' ? stakedApr : earning === 'gebuehren' ? feesApr : 0;
    view.current = {
      ...current,
      earning,
      valueUsd: ownValue,
      perDayUsd: earnedApr === undefined ? undefined : (earnedApr / 100 / 365) * ownValue,
    };

    const reference = ownValue > 1 ? ownValue : 1000;
    view.referenceUsd = reference;
    const wanted: { below: number; above: number; source: AprRange['source'] }[] = APR_PRESETS.map((p) => ({
      below: p,
      above: p,
      source: 'vorschlag' as const,
    }));
    const startPercent = this.state.start?.percent;
    if (startPercent !== undefined) wanted.push({ below: startPercent, above: startPercent, source: 'start' });
    if (this.cfg.range) wanted.push({ ...this.cfg.range, source: 'manuell' });
    for (const range of extra) wanted.push({ ...range, source: 'eingabe' });
    const seen = new Set<string>();
    for (const range of wanted) {
      if (!(range.below > 0 && range.below < 100 && range.above > 0)) continue;
      const key = `${range.below.toFixed(4)}/${range.above.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ticks = rangeFromPercent(pool.tick, meta.tickSpacing, range.below, range.above);
      const unit = liquidityUnitValue(sqrtP, ticks.tickLower, ticks.tickUpper, prices);
      const hypothetical = unit > 0 ? reference / unit : 0;
      const apr = aprOf(hypothetical, reference, true, otherActive, otherStaked, rates, prices);
      view.ranges.push({
        ...this.rangeView(meta, ticks.tickLower, ticks.tickUpper),
        below: range.below,
        above: range.above,
        source: range.source,
        ...apr,
      });
    }
    return view;
  }

  /**
   * Algebra farming: the measured fees of the pool, and what its farm pays now with the liquidity farmed at the
   * current tick (the farm's virtual pool), in the terms of Aero's gauge (emissions to staked liquidity).
   */
  private async farmRates(position: PositionData): Promise<FarmPoolRates> {
    const farming = this.farming!;
    const [measured, farm, toVoters] = await Promise.all([
      this.poolRates(position),
      farming.activeFarm(position.pool),
      feesToVoters(position.pool, this.chain.provider).catch(() => false),
    ]);
    // all fees to the voters: nothing to measure, the fee growth of the pool stands still
    const fees: FarmPoolRates = toVoters
      ? { ...measured, fees0PerSecond: 0, fees1PerSecond: 0, feeWindow: undefined, feesToVoters: true }
      : measured;
    if (!farm) return { ...fees, noFarm: true };
    const rates = await farming.rates(farm);
    const bonusInfo = rates.bonusPerSecond > 0n ? await this.tokenInfo(farm.key.bonusRewardToken).catch(() => undefined) : undefined;
    const bonus = rates.bonusPerSecond > 0n ? (bonusInfo?.symbol ?? 'einem zweiten Token') : undefined;
    let emissions = rates.empty ? 0 : Number(rates.rewardPerSecond);
    let bonusCounted: boolean | undefined;
    // the bonus (Thena: WBNB) in the APR at its value, counted as reward tokens of the same worth
    if (!rates.empty && bonusInfo && this.oracle) {
      const [bonusUsd, rewardUsd, reward] = await Promise.all([
        this.oracle.usd(bonusInfo.address).catch(() => undefined),
        this.oracle.usd(farm.key.rewardToken).catch(() => undefined),
        this.tokenInfo(farm.key.rewardToken).catch(() => undefined),
      ]);
      if (bonusUsd !== undefined && rewardUsd !== undefined && rewardUsd > 0 && reward) {
        emissions += (Number(rates.bonusPerSecond) / 10 ** bonusInfo.decimals) * (bonusUsd / rewardUsd) * 10 ** reward.decimals;
        bonusCounted = true;
      }
    }
    return {
      ...fees,
      stakedLiquidity: Number(rates.liquidity),
      emissionsPerSecond: emissions,
      farmEmpty: (rates.empty || (rates.rewardPerSecond === 0n && rates.bonusPerSecond === 0n)) || undefined,
      bonus,
      bonusCounted,
    };
  }

  /**
   * Pharaoh, Ramses: the measured fees, and what the pool's gauge pays this week (rewardRate of the reward token) in the
   * terms of Aero's gauge, to all the liquidity at the price (every position in range earns, staked or not). A failed
   * read leaves the rewards out of the APR (the note says so).
   */
  private async positionRewardRates(position: PositionData): Promise<PoolRates> {
    const rewards = this.dex.positionRewards!;
    const token = this.rewardTokenAddress();
    const [measured, rate] = await Promise.all([
      this.poolRates(position),
      (async () => {
        if (!token) return undefined;
        const gauge = await this.rewardGaugeOf(position.pool);
        return gauge === ZeroAddress ? 0n : rewards.rewardRate(gauge, getAddress(token), this.chain.provider);
      })().catch((error: unknown) => {
        if (isNoAnswer(error)) throw error;
        return undefined;
      }),
    ]);
    return rate === undefined ? measured : { ...measured, emissionsPerSecond: Number(rate), stakedLiquidity: measured.liquidity };
  }

  /** Emission and fee rates of the position's pool: Aero's tapes, or measured fee growth at Uniswap. */
  private poolRates(position: PositionData): Promise<PoolRates> {
    if (this.feeReader) return this.feeReader.rates(position.pool);
    return this.aprReader!.rates(position.pool, position.gauge);
  }

  private rangeView(meta: PoolMeta, tickLower: number, tickUpper: number): RangeView {
    return {
      tickLower,
      tickUpper,
      priceLower: humanPrice(sqrtPriceAtTick(tickLower), meta.token0.decimals, meta.token1.decimals),
      priceUpper: humanPrice(sqrtPriceAtTick(tickUpper), meta.token0.decimals, meta.token1.decimals),
      widthPercent: rangeWidthPercent(tickLower, tickUpper),
    };
  }

  /** Gas of a confirmed transaction (plus the L1 data fee on OP-stack chains) for profit and loss. */
  private async recordGas(receipt: TransactionReceipt): Promise<void> {
    const stats = this.state.stats;
    // a step that failed after its transaction was confirmed processes the same receipt again
    if (this.gasRecorded.has(receipt.hash)) return;
    this.gasRecorded.add(receipt.hash);
    if (this.gasRecorded.size > 50) this.gasRecorded.delete(this.gasRecorded.values().next().value!);
    let wei = receipt.gasUsed * receipt.gasPrice;
    try {
      const raw = (await this.chain.provider.send('eth_getTransactionReceipt', [receipt.hash])) as { l1Fee?: string } | null;
      if (raw?.l1Fee) wei += BigInt(raw.l1Fee);
    } catch {
      // the L1 fee is small; without it the gas is a little too low
    }
    // what a transaction costs on this chain lately (how much gas the wallet must keep, see planGasTopUp)
    const last = this.state.txFeeWei === undefined ? undefined : BigInt(this.state.txFeeWei);
    this.state.txFeeWei = (last === undefined ? wei : (last * 3n + wei) / 4n).toString();
    if (!stats) return;
    const eth = Number(formatEther(wei));
    stats.gasEth += eth;
    stats.gasOpen = (stats.gasOpen ?? 0) + eth;
    await this.valueGas(stats);
  }

  /** Puts a price on gas that was paid while none was known (it stays open without one). */
  private async valueGas(stats: Stats): Promise<void> {
    if (!stats.gasOpen) return;
    const ethInUnit = await this.ethInUnit().catch(() => undefined);
    if (ethInUnit === undefined || !stats.gasOpen) return;
    stats.gas += stats.gasOpen * ethInUnit;
    stats.gasOpen = undefined;
  }

  /**
   * The record began in token1 because no dollar price could be read then: with one it goes on in dollars (as recorded
   * until now, at the price of now), so the position counts in the total again.
   */
  private toDollars(stats: Stats, usd: number, symbol: string): void {
    stats.unit = 'USD';
    stats.gas *= usd;
    stats.payout *= usd;
    const inDollars = (sample: StatsSample): StatsSample => ({
      t: sample.t,
      v: sample.v * usd,
      g: sample.g * usd,
      p: sample.p * usd,
      ...(sample.e === undefined ? {} : { e: sample.e * usd, h: (sample.h ?? 0) * usd }),
    });
    stats.samples = stats.samples.map(inDollars);
    if (stats.last) stats.last = inDollars(stats.last);
    if (stats.earn) convertEarnings(stats.earn, usd);
    if (this.lastValue) this.lastValue = inDollars(this.lastValue);
    this.save();
    this.out.log(`Gewinn/Verlust der Position jetzt in Dollar (bisher in ${symbol}, umgerechnet zum Kurs von jetzt).`);
  }

  /** Says what went in or out elsewhere and that it counts as such. */
  private reportForeign(position: PositionData, moved: { paid: number; taken: number; claimed: number }, unit: string): void {
    const amount = (value: number) =>
      `${value < 0.005 ? 'weniger als 0,01' : value.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${unit === 'USD' ? '$' : unit}`;
    const parts = [
      moved.paid ? `${amount(moved.paid)} eingezahlt` : undefined,
      moved.taken ? `${amount(moved.taken)} herausgenommen` : undefined,
      moved.claimed ? `Erträge von ${amount(moved.claimed)} abgeholt` : undefined,
    ].filter(Boolean);
    this.out.log(`Position #${this.idText(position.tokenId)} wurde außerhalb des Bots geändert: ${parts.join(', ')}. Das zählt nicht als Gewinn oder Verlust.`);
    this.save();
  }

  /** Rewards that stay in the wallet count as paid out (they leave the position). */
  private async recordPayout(token: TokenInfo, amount: bigint): Promise<void> {
    const stats = this.state.stats;
    if (!stats || stats.unit !== 'USD') return;
    const usd = await this.usdNow(token.address);
    if (usd !== undefined) stats.payout += Number(formatUnits(amount, token.decimals)) * usd;
  }

  private async ethInUnit(): Promise<number | undefined> {
    const oracle = this.oracle!;
    const weth = oracle.gasWethAddress;
    if (!weth || !this.state.stats) return undefined;
    if (this.state.stats.unit === 'USD') return this.usdNow(weth);
    const meta = this.state.pool ? this.pools.get(this.state.pool) : undefined;
    return meta?.token1.address === weth ? 1 : undefined;
  }

  // ---------------------------------------------------------------- reading

  private async findPosition(): Promise<bigint> {
    if (this.fables) {
      throw new ConfigError(
        'Fables-Positionen (Ranges im Ledger eines Hooks) lassen sich nicht über das Wallet aufzählen. Trage die Range-ID als ' +
          'POSITION_ID ein (die App findet sie über fables.fi).',
      );
    }
    if (this.v4) {
      throw new ConfigError(
        'Uniswap-V4-Positionen lassen sich nicht über das Wallet aufzählen. Trage POSITION_ID ein: die Nummer steht ' +
          'auf app.uniswap.org bei der Position (und in deren Adresse).',
      );
    }
    const candidates: bigint[] = [];
    const count = Number(await this.npm.balanceOf(this.account));
    // every rebalance leaves an empty NFT behind: look at the newest first (they are appended at the end)
    for (let index = count - 1; index >= Math.max(0, count - DISCOVERY_LIMIT); index--) {
      const tokenId: bigint = await this.npm.tokenOfOwnerByIndex(this.account, index);
      const position = await this.npm.positions(tokenId);
      if (position.liquidity === 0n) continue;
      if (this.cfg.poolAddress) {
        const pool = await this.dex.poolOf(this.factory!, position.token0, position.token1, this.dex.positionKey(position));
        if (pool !== this.cfg.poolAddress) continue;
      }
      candidates.push(tokenId);
    }
    if (this.chef) {
      // farmed positions lie in the MasterChef, which lists them per wallet
      for (const tokenId of await this.chef.positionsOf(this.account)) {
        const position = await this.npm.positions(tokenId);
        if (position.liquidity === 0n) continue;
        if (this.cfg.poolAddress) {
          const pool = await this.dex.poolOf(this.factory!, position.token0, position.token1, this.dex.positionKey(position));
          if (pool !== this.cfg.poolAddress) continue;
        }
        candidates.push(tokenId);
      }
    } else if (this.cfg.poolAddress) {
      const gauge = await this.dex.gaugeOf(this.cfg.poolAddress, this.chain.provider);
      if (gauge !== ZeroAddress) {
        // Hybra's gauges keep their depositors to themselves: the NFTs in the gauge, asked as this wallet
        const staked: bigint[] = this.hybra
          ? await stakedInGauge((data) => this.chain.provider.call({ to: MULTICALL3, data }), this.chain.provider as unknown as RawCaller, gauge, this.cfg.positionManager, this.account)
          : await new Contract(gauge, GAUGE_ABI, this.chain.provider).stakedValues(this.account);
        candidates.push(...staked);
      }
    }
    if (candidates.length === 1) return candidates[0]!;
    if (candidates.length === 0) {
      throw new ConfigError(
        `Keine Position gefunden. Trage POSITION_ID ein (die Nummer der Position bei ${this.dex.name}). ` +
          'Gestakte Positionen findet der Bot nur mit POSITION_ID oder POOL_ADRESSE.',
      );
    }
    throw new ConfigError(
      `Mehrere Positionen gefunden: ${candidates.map((id) => `#${this.idText(id)}`).join(', ')}. Trage die gewünschte als POSITION_ID ein.`,
    );
  }

  private async readPosition(tokenId: bigint): Promise<PositionData> {
    if (this.fables) return this.readPositionFables(tokenId);
    if (this.v4) return this.readPositionV4(tokenId);
    // the reads that need only the id (and the pool, once known) go out together; errors in the old order
    const knownPool = this.positionPools.get(tokenId);
    // staked last time: whether it is still staked for this wallet is asked along (used only if still in that gauge)
    const lastGauge = this.positionGauges.get(tokenId);
    const [positionRead, ownerRead, gaugeRead, stakedRead, farmedRead] = await Promise.allSettled([
      this.npm.positions(tokenId),
      this.npm.ownerOf(tokenId),
      knownPool && !this.farming ? this.gaugeOf(knownPool) : Promise.resolve(undefined),
      lastGauge ? this.stakedForMe(lastGauge, tokenId) : Promise.resolve(undefined),
      // Algebra farming: the position stays in the wallet, the position manager knows whether it is farmed
      this.farming ? this.farming.isFarmed(tokenId) : Promise.resolve(undefined),
    ]);
    let position;
    try {
      if (positionRead.status === 'rejected') throw positionRead.reason;
      position = positionRead.value;
    } catch (error) {
      // Only the position manager's own answer means "no such position" (revert "ID" = invalid token ID). A call
      // that failed without that reason (rate limit, timeout, node out of sync) is an ordinary error: retried.
      if (!isError(error, 'CALL_EXCEPTION') || !isInvalidTokenRevert(error.reason)) throw error;
      throw new PositionGoneError(
        this.dex.id === 'aero'
          ? `Position #${this.idText(tokenId)} gibt es im Aero-Position-Manager auf ${this.chain.chainName} nicht (mehr): falsche ` +
              'Nummer, auf aero.xyz aufgelöst, oder eine alte Position von Aerodrome oder Velodrome (die gehört zu „Aerodrome (alt)“ ' +
              'bzw. „Velodrome (alt)“).'
          : `Position #${this.idText(tokenId)} gibt es im ${this.dex.name}-Position-Manager auf ${this.chain.chainName} nicht (mehr): ` +
              'falsche Nummer, oder schon aufgelöst.',
        tokenId.toString(),
      );
    }
    // the pool of a position never changes (its tokens and key are fixed)
    const pool = knownPool ?? await this.dex.poolOf(this.factory!, position.token0, position.token1, this.dex.positionKey(position));
    if (pool !== ZeroAddress) this.positionPools.set(tokenId, pool);
    if (this.farming) {
      if (pool === ZeroAddress) {
        throw new ConfigError(
          `Position #${this.idText(tokenId)} liegt in einem Pool mit eigenem Deployer, den der Bot bei ${this.dex.name} nicht kennt: ` +
            'diesen Pool verwaltet er nicht.',
        );
      }
      if (ownerRead.status === 'rejected') throw ownerRead.reason;
      if (farmedRead.status === 'rejected') throw farmedRead.reason;
      const owner = getAddress(ownerRead.value);
      const staked = farmedRead.value === true;
      if (!staked) this.farmedKeys.delete(tokenId);
      // "gauge": the farming center, if the position is farmed or the pool has a farm to enter (else none)
      const farmed = staked || (await this.farming.activeFarm(pool)) !== undefined;
      return {
        tokenId,
        tickLower: Number(position.tickLower),
        tickUpper: Number(position.tickUpper),
        liquidity: position.liquidity,
        tokensOwed0: position.tokensOwed0,
        tokensOwed1: position.tokensOwed1,
        pool,
        gauge: farmed ? this.farming.center : ZeroAddress,
        owner,
        staked,
        mine: owner === this.account,
      };
    }
    if (gaugeRead.status === 'rejected') throw gaugeRead.reason;
    if (ownerRead.status === 'rejected') throw ownerRead.reason;
    const owner = getAddress(ownerRead.value);
    // a position in the MasterChef stays farmed there also after its pool's farm ended (it is taken out from there)
    const gauge = this.chef && owner === this.chef.address ? owner : (gaugeRead.value ?? (await this.gaugeOf(pool)));
    const staked = gauge !== ZeroAddress && owner === gauge;
    if (staked) this.positionGauges.set(tokenId, gauge);
    else this.positionGauges.delete(tokenId);
    let mine = owner === this.account;
    if (!mine && staked) {
      // the answer read along fits only the same gauge; a failed read is asked again on its own
      mine =
        lastGauge === gauge && stakedRead.status === 'fulfilled' && stakedRead.value !== undefined
          ? stakedRead.value
          : await this.stakedForMe(gauge, tokenId);
    }
    return {
      tokenId,
      tickLower: Number(position.tickLower),
      tickUpper: Number(position.tickUpper),
      liquidity: position.liquidity,
      tokensOwed0: position.tokensOwed0,
      tokensOwed1: position.tokensOwed1,
      pool,
      gauge,
      owner,
      staked,
      mine,
    };
  }

  private async readPositionV4(tokenId: bigint): Promise<PositionData> {
    const v4 = this.v4!;
    const [positionRead, ownerRead] = await Promise.allSettled([v4.position(tokenId), this.npm.ownerOf(tokenId)]);
    if (positionRead.status === 'rejected') throw positionRead.reason;
    const position = positionRead.value;
    if (!position) {
      throw new PositionGoneError(
        `Position #${this.idText(tokenId)} gibt es im Uniswap-V4-Position-Manager auf ${this.chain.chainName} nicht (mehr): falsche ` +
          'Nummer, oder bei Uniswap aufgelöst.',
        tokenId.toString(),
      );
    }
    const { key } = position;
    const hookRefused = hookProblem(key.hooks);
    if (hookRefused) throw new ConfigError(`Position #${this.idText(tokenId)}: ${hookRefused}`);
    if (isUnwrappable(this.chain.chainId.toString(), key)) {
      throw new ConfigError(`Position #${this.idText(tokenId)} liegt in einem Pool mit der eigenen Münze von ${this.chain.chainName}. Der Bot verwaltet dort nur Pools mit dem Token USDC.`);
    }
    if (isNativeCurrency(key.currency0) && getAddress(key.currency1) === v4.weth) {
      // the bot keeps the native coin as its wrapped token: both sides would be the same token in the wallet
      const wrapped = await this.tokenInfo(v4.weth);
      throw new ConfigError(`Position #${this.idText(tokenId)} liegt im Pool ${nativeSymbol(wrapped.symbol)}/${wrapped.symbol}: den verwaltet der Bot nicht.`);
    }
    if (ownerRead.status === 'rejected') throw ownerRead.reason;
    const owner = getAddress(ownerRead.value);
    this.positionPools.set(tokenId, position.poolId);
    return {
      tokenId,
      tickLower: position.tickLower,
      tickUpper: position.tickUpper,
      liquidity: position.liquidity,
      tokensOwed0: 0n,
      tokensOwed1: 0n,
      pool: position.poolId,
      gauge: ZeroAddress,
      owner,
      staked: false,
      mine: owner === this.account,
    };
  }

  // ---------------------------------------------------------------- Nest (NEST for the whole wallet)

  /**
   * Nest: claims the NEST the wallet earned (one claim pays those of all its Nest positions) as the step's transaction.
   * False when there is nothing to send: no NEST, the server did not answer or its signature is about to end, or the
   * claim would fail. The NEST stay claimable then (next operation, or on app.usenest.xyz); the operation goes on.
   */
  private async claimNest(rb: RebalanceState, step: 'unstake' | 'claim'): Promise<boolean> {
    const nest = this.nest!;
    let owed;
    try {
      owed = await nest.owed(this.account, true, this.chain.readTag);
    } catch (error) {
      if (isNoAnswer(error)) throw error;
      this.throttledLog(`${this.rewardSymbol()}-Rewards lassen sich gerade nicht abholen (${describeError(error)}). Sie bleiben abholbar.`, 'nest-claim');
      return false;
    }
    if (!owed.claim) return false;
    const request = { to: nest.rewarder, data: nestClaimCall(owed.claim) };
    try {
      await this.simulate(() => this.chain.provider.call({ ...request, from: this.account }), request);
    } catch (error) {
      if (isNoAnswer(error) || error instanceof LaggingNodeError) throw error;
      this.out.warn(`Die ${this.rewardSymbol()}-Rewards ließen sich nicht abholen (${describeError(error)}). Sie bleiben auf ${nest.server.site} abholbar.`);
      return false;
    }
    const reward = await this.tokenInfo(getAddress(this.rewardTokenAddress()!));
    const receipt = await this.send(rb, step, `${this.fmt(owed.amount, reward)}-Rewards abholen (für die ganze Wallet)`, request);
    await this.complete(rb, step, receipt);
    return true;
  }

  /** After a claim of NEST: the card asks the server again, and the server hears of the claim like from Nest's app. */
  private afterNestClaim(receipt: TransactionReceipt): void {
    this.nest?.forget(this.account);
    void this.nest?.notify('claim', receipt.hash, this.chain.chainId.toString());
  }

  /**
   * Nest's app reports each liquidity transaction to Nest's server, which counts the positions' NEST from them; the bot
   * does the same (best effort: a failed report changes nothing on the chain).
   */
  private reportToNest(kind: 'add' | 'decrease', receipt: TransactionReceipt, pool?: string): void {
    if (!this.nest) return;
    void this.nest.notify(kind, receipt.hash, this.chain.chainId.toString(), pool);
  }

  // ---------------------------------------------------------------- Fables (positions in the ledger of a V4 hook)

  /** Number of a position in texts: Fables' range ids have 78 digits, the short form names them. */
  private idText(id: bigint | string | number): string {
    return this.fables ? shortRangeId(BigInt(id)) : String(id);
  }

  /** Fables: the range of a position (pool, ticks, hook). A range no Fables hook knows is no position. */
  private async fablesRange(tokenId: bigint): Promise<FablesRange> {
    const range = await this.fables!.range(tokenId);
    if (!range) {
      throw new PositionGoneError(
        `Position #${this.idText(tokenId)} gibt es bei Fables auf ${this.chain.chainName} nicht: falsche Nummer, oder eine Range ohne Einzahlung.`,
        tokenId.toString(),
      );
    }
    this.v4!.rememberKey(range.key);
    return range;
  }

  /**
   * Fables: the wallet's shares of a range are its liquidity, the staked part makes it "staked". The "gauge" is the
   * hook while the pool's gauge earns (the hook refuses stakes otherwise) or while shares are staked. A range the
   * wallet has no shares in is an empty position of the wallet (like an NFT emptied by hand).
   */
  private async readPositionFables(tokenId: bigint): Promise<PositionData> {
    const fables = this.fables!;
    const range = await this.fablesRange(tokenId);
    const [holding, earning] = await Promise.all([fables.holding(range, this.account), fables.earning(range.poolId)]);
    this.positionPools.set(tokenId, range.poolId);
    return {
      tokenId,
      tickLower: range.tickLower,
      tickUpper: range.tickUpper,
      liquidity: holding.shares,
      tokensOwed0: holding.owed0,
      tokensOwed1: holding.owed1,
      pool: range.poolId,
      gauge: earning || holding.staked > 0n ? range.hook : ZeroAddress,
      owner: this.account,
      staked: holding.staked > 0n,
      mine: true,
    };
  }

  /** Fables pool whose currency0 is native ETH (the bot books it as WETH, like Uniswap V4). */
  private nativeFables(meta: PoolMeta): boolean {
    return !!this.fables && !!meta.v4 && isNativeCurrency(meta.v4.currency0);
  }

  /** ETH the operation holds as ETH (received and not wrapped yet, or unwrapped for a deposit). */
  private nativeHeld(rb: RebalanceState): bigint {
    return BigInt(rb.wrapNative ?? '0') + BigInt(rb.unwrapped ?? '0');
  }

  private holdsNative(rb: RebalanceState): boolean {
    return this.nativeHeld(rb) > 0n;
  }

  /** The step works with the operation's ETH as it is (see KEEP_NATIVE_STEPS); an exit's or decrease's swap does not. */
  private keepsNative(rb: RebalanceState): boolean {
    return KEEP_NATIVE_STEPS.has(rb.step) || (rb.step === 'swap' && rb.kind !== 'exit' && rb.kind !== 'decrease');
  }

  private addNative(rb: RebalanceState, amount: bigint): void {
    if (amount > 0n) rb.wrapNative = (BigInt(rb.wrapNative ?? '0') + amount).toString();
  }

  /** After a deposit with ETH as value: all ETH went with it; the hook's refund is wrapped before the next WETH step. */
  private afterNativeDeposit(rb: RebalanceState, refund: bigint): void {
    rb.unwrapped = undefined;
    rb.wrapNative = refund > 0n ? refund.toString() : undefined;
  }

  /**
   * Change of the wallet's ETH through a transaction, without its gas: the balance at its block minus the balance at
   * the block before, plus the fee. Undefined where that is not certain: another transaction of the wallet in the same
   * block, or a node that has no balances of older blocks.
   */
  private nativeDelta(receipt: TransactionReceipt): Promise<bigint | undefined> {
    return nativeBalanceChange(this.chain.provider, this.account, receipt);
  }

  /**
   * Fables pools with native ETH: how much token0 a transaction moved as ETH. Withdraw: the ETH received (the hook
   * reports no amounts; at most the range's liquidity all in token0). Fees: the hook's FeesClaimed. Deposit: the ETH the
   * hook kept of the value (it refunds the rest) and that rest. Undefined for transactions without ETH of the pool.
   */
  private async nativeFlow(
    rb: RebalanceState,
    kind: TxKind,
    receipt: TransactionReceipt,
    meta: PoolMeta,
  ): Promise<{ amount: bigint; rest: bigint } | undefined> {
    if (!['withdraw', 'collect', 'claim', 'mint', 'increase'].includes(kind)) return undefined;
    const hook = getAddress(meta.v4!.hooks);
    if (getAddress(receipt.to ?? ZeroAddress) !== hook) return undefined;
    const events = receipt.logs
      .filter((log) => getAddress(log.address) === hook)
      .map((log) => {
        try {
          return FABLES_HOOK_ABI.parseLog(log);
        } catch {
          return undefined;
        }
      });
    if (kind === 'collect' || kind === 'claim') {
      let amount = 0n;
      for (const event of events) if (event?.name === 'FeesClaimed' && getAddress(event.args.owner as string) === this.account) amount += event.args.amount0 as bigint;
      return { amount, rest: 0n };
    }
    const delta = await this.nativeDelta(receipt);
    if (kind === 'withdraw') {
      const range = await this.fablesRange(BigInt(rb.oldTokenId));
      let liquidity = 0n;
      for (const event of events) if (event?.name === 'Withdrawn' && getAddress(event.args.owner as string) === this.account) liquidity += event.args.liquidity as bigint;
      const sqrtA = sqrtPriceX96AtTick(range.tickLower);
      const most = amountsForLiquidityExact(liquidity, sqrtA, sqrtA, sqrtPriceX96AtTick(range.tickUpper), false).amount0;
      let amount = delta;
      if (amount === undefined) {
        // estimated from the price now (the exact amount is not readable): the wrap takes no more than the wallet holds
        const pool = await this.readPool(rb.pool);
        amount = amountsForLiquidityExact(liquidity, pool.sqrtPriceX96, sqrtA, sqrtPriceX96AtTick(range.tickUpper), false).amount0;
        this.out.warn(`Das abgezogene ${nativeSymbol(meta.token0.symbol)} ließ sich nicht genau lesen, ich rechne mit ${this.fmt(amount, meta.token0)}.`);
      }
      return { amount: amount < 0n ? 0n : amount > most ? most : amount, rest: 0n };
    }
    // a deposit: the value went to the hook, the unspent part came back
    const value = (await this.chain.provider.getTransaction(receipt.hash))?.value ?? this.nativeHeld(rb);
    let used = delta === undefined ? undefined : -delta;
    if (used === undefined) {
      const pool = await this.readPool(rb.pool);
      let liquidity = 0n;
      for (const event of events) if (event?.name === 'Deposited' && getAddress(event.args.owner as string) === this.account) liquidity += event.args.liquidity as bigint;
      used = amountsForLiquidityExact(liquidity, pool.sqrtPriceX96, sqrtPriceX96AtTick(rb.tickLower!), sqrtPriceX96AtTick(rb.tickUpper!), true).amount0;
      this.out.warn(`Das eingezahlte ${nativeSymbol(meta.token0.symbol)} ließ sich nicht genau lesen, ich rechne mit ${this.fmt(used, meta.token0)}.`);
    }
    if (used < 0n) used = 0n;
    if (used > value) used = value;
    return { amount: used, rest: value - used };
  }

  /**
   * Fables pools with native ETH: wraps the operation's ETH (what came out of the pool, a deposit's refund, ETH
   * unwrapped for a deposit that did not happen) into WETH. Never more than that: the wallet's own ETH for gas stays.
   */

  // ---------------------------------------------------------------- gas from the budget

  /** Symbol of the chain's gas coin (ETH, BNB, POL, ...). */
  private gasSymbol(): string {
    return chainInfo(this.chain.chainId)?.gasSymbol ?? 'ETH';
  }

  /** What a transaction of the bot costs on this chain: the average of the last receipts, else a typical one. */
  private async txFee(): Promise<bigint> {
    if (this.state.txFeeWei) return BigInt(this.state.txFeeWei);
    const [baseFee, tip] = await Promise.all([this.chain.baseFee(), this.chain.suggestedPriorityFee()]);
    return TYPICAL_TX_GAS * (baseFee + tip);
  }

  /**
   * Whether gas may be bought from the budget now: a rebalance (or, when a step found too little gas, a compound)
   * whose budget is in the wallet and not paid in yet. `reactive`: a step found too little gas (then also during the
   * mint and the top-ups of the new position). Not for Fables (the operation's ETH is part of the budget there) and not
   * for exits, decreases and claims (what they pay out is the user's).
   */
  private mayBuyGas(rb: RebalanceState, reactive: boolean): boolean {
    if (!this.oracle?.gasWethAddress || this.fables) return false;
    if (rb.kind !== undefined && (rb.kind !== 'compound' || !reactive)) return false;
    if (!reactive && rb.topUps !== undefined) return false;
    const steps: readonly Step[] = reactive ? ['swapReward', 'swap', 'mint', 'increase'] : ['swapReward', 'swap', 'mint'];
    if (!steps.includes(rb.step)) return false;
    return BigInt(rb.budget0) > 0n || BigInt(rb.budget1) > 0n;
  }

  /**
   * Once per rebalance, when its budget is in the wallet: does the gas coin in the wallet cover the rest of it and the
   * first steps of the next one (which come before a budget is there to buy gas from)? If not, a part of the budget
   * becomes gas (see planGasTopUp).
   */
  private async checkGasForRest(rb: RebalanceState): Promise<void> {
    // the budget may be one token only before the swap (the price left the range): without a pool from it to WETH the
    // check comes again after the swap (at the latest before the mint)
    const { plan, later } = await this.planGasTopUp(rb, false, rb.step !== 'mint');
    if (later) rb.gasCheckedStep = rb.step;
    else rb.gasChecked = true;
    if (plan) rb.gasTopUp = plan;
    this.save();
  }

  /**
   * Gas to buy from the budget: enough for about GAS_TOP_UP_TXS transactions, at most GAS_TOP_UP_MAX_SHARE of the
   * budget and GAS_TOP_UP_MAX_USD. WETH of the pair is unwrapped (one transaction); else the token with more of the
   * budget is swapped into WETH in a pool of the DEX and that is unwrapped. Undefined: nothing to buy (enough gas, or
   * `force` not set) or no way to (logged).
   */
  private async planGasTopUp(rb: RebalanceState, force: boolean, mayWait = false): Promise<{ plan?: GasTopUp; later?: boolean }> {
    const oracle = this.oracle!;
    const weth = getAddress(oracle.gasWethAddress!);
    const meta = await this.poolMeta(rb.pool);
    const symbol = this.gasSymbol();
    const [balance, fee] = await Promise.all([this.chain.provider.getBalance(this.account, this.chain.readTag), this.txFee()]);
    // twice the fee of a transaction: nodes check gas limit × fee cap, not what is paid
    const need = GAS_REST_TXS * fee * 2n;
    if (!force && balance >= need) return {};
    let buy = GAS_TOP_UP_TXS * fee * 2n - balance;
    if (buy < need) buy = need;
    const tokens = [meta.token0, meta.token1] as const;
    const budget = [BigInt(rb.budget0), BigInt(rb.budget1)];
    const [ethUsd, usd0, usd1] = await Promise.all([weth, meta.token0.address, meta.token1.address].map((address) => oracle.usd(address).catch(() => undefined)));
    const usd = [usd0, usd1];
    const wethIndex = tokens.findIndex((token) => getAddress(token.address) === weth);
    const priced = ethUsd !== undefined && usd0 !== undefined && usd1 !== undefined;
    const worth = (index: number) => Number(formatUnits(budget[index]!, tokens[index]!.decimals)) * (usd[index] ?? 0);
    const why = `Wenig ${symbol} für Gas (${gasAmountText(balance, symbol)}, der Rest des Ablaufs braucht bis zu ${gasAmountText(need, symbol)})`;
    if (priced) {
      const capUsd = Math.min(GAS_TOP_UP_MAX_USD, (worth(0) + worth(1)) * GAS_TOP_UP_MAX_SHARE);
      const cap = toBigIntFloor((capUsd / ethUsd) * 1e18, buy);
      if (cap < buy) buy = cap;
      if (Number(formatEther(buy)) * ethUsd < GAS_TOP_UP_MIN_USD) {
        this.out.log(`${why}, aber das Budget ist zu klein, um davon Gas zu kaufen.`);
        return {};
      }
    } else if (wethIndex >= 0) {
      const cap = (budget[wethIndex]! * BigInt(Math.round(GAS_TOP_UP_MAX_SHARE * 1000))) / 1000n;
      if (cap < buy) buy = cap;
    } else {
      this.out.log(`${why}, ohne Dollarpreise kann ich davon kein Gas aus dem Budget kaufen.`);
      return {};
    }
    if (buy <= 0n) return {};
    if (wethIndex >= 0 && budget[wethIndex]! >= buy) {
      this.out.log(`⛽ ${why}: ich wandle ${this.fmt(buy, tokens[wethIndex]!)} des Budgets in ${symbol} um.`);
      return { plan: { phase: 'unwrap', weth, amount: buy.toString(), fromBudget: wethIndex as 0 | 1 } };
    }
    if (!priced || this.v4) {
      if (mayWait && wethIndex >= 0) return { later: true };
      this.out.log(`${why}, einen Tausch in ${symbol} kann ich bei diesem Pool nicht planen.`);
      return {};
    }
    const wethInfo = await this.tokenInfo(weth);
    const order = [0, 1].filter((index) => index !== wethIndex).sort((a, b) => worth(b) - worth(a));
    for (const index of order) {
      const token = tokens[index]!;
      // a little more in for the pool's fee and the price impact
      const amountIn = toBigIntFloor(((Number(formatEther(buy)) * ethUsd! * 1.03) / usd[index]!) * 10 ** token.decimals, budget[index]!);
      if (amountIn === 0n || amountIn >= budget[index]!) continue;
      const route = await this.gasRoute(token, amountIn, weth);
      // a pool that gives far less than the prices say is too thin (or its price is off): not that one
      if (!route || route.amountOut * 100n < buy * 90n) continue;
      this.out.log(
        `⛽ ${why}: ich tausche ${this.fmt(amountIn, token)} des Budgets in ${this.fmt(route.amountOut, wethInfo)} und wandle sie in ${symbol} um ` +
          `(etwa ${formatUsd(Number(formatEther(route.amountOut)) * ethUsd!)}).`,
      );
      return { plan: { phase: 'swap', weth, token: token.address, amountIn: amountIn.toString(), key: route.key, expected: route.amountOut.toString() } };
    }
    if (mayWait) return { later: true };
    this.out.log(`${why}, es gibt keinen Pool von ${tokens.map((token) => token.symbol).join(' oder ')} zu ${wethInfo.symbol} für das Nachkaufen.`);
    return {};
  }

  /** Best pool of the DEX from `tokenIn` to the wrapped gas coin for `amountIn`. */
  private async gasRoute(tokenIn: TokenInfo, amountIn: bigint, weth: string): Promise<{ key: number; amountOut: bigint } | undefined> {
    const keys = await this.poolKeys();
    const routes = await Promise.all(
      keys.map(async (key) => {
        const address = await this.dex.poolOf(this.factory!, tokenIn.address, weth, key);
        if (address === ZeroAddress) return undefined;
        if ((await this.dex.pool(address, this.chain.provider).liquidity()) === 0n) return undefined;
        const quote = await this.quoteIn({ pool: address, tokenIn: tokenIn.address, tokenOut: weth, key, amountIn }, undefined, true);
        return quote && quote.amountOut > 0n ? { key, amountOut: quote.amountOut } : undefined;
      }),
    );
    let best: { key: number; amountOut: bigint } | undefined;
    for (const route of routes) if (route && (!best || route.amountOut > best.amountOut)) best = route;
    return best;
  }

  /** The open top-up: the swap into WETH, then the unwrap into the gas coin. */
  private async stepGasTopUp(rb: RebalanceState): Promise<void> {
    const top = rb.gasTopUp!;
    const symbol = this.gasSymbol();
    const weth = await this.tokenInfo(top.weth);
    const held = async (token: TokenInfo): Promise<bigint> =>
      new Contract(token.address, ERC20_ABI, this.chain.provider).balanceOf(this.account, { blockTag: this.chain.readTag });
    if (top.phase === 'swap') {
      const token = await this.tokenInfo(getAddress(top.token!));
      const amountIn = min(BigInt(top.amountIn!), await held(token));
      if (amountIn === 0n) {
        rb.gasTopUp = undefined;
        this.save();
        return;
      }
      await this.ensureAllowance(rb, token, this.cfg.swapRouter, amountIn, 'Router');
      const params = {
        tokenIn: token.address,
        tokenOut: weth.address,
        key: top.key!,
        recipient: this.account,
        deadline: await this.deadline(),
        amountIn,
        amountOutMinimum: applySlippage(BigInt(top.expected!), this.cfg.slippagePercent),
      };
      const label = `Für Gas: ${this.fmt(amountIn, token)} gegen mindestens ${this.fmt(params.amountOutMinimum, weth)} tauschen`;
      const receipt = await this.sendSwap(rb, 'gasSwap', label, { to: this.cfg.swapRouter, data: this.dex.swapData(params) });
      await this.complete(rb, 'gasSwap', receipt);
      return;
    }
    const amount = min(BigInt(top.amount!), await held(weth));
    if (amount === 0n) {
      rb.gasTopUp = undefined;
      this.save();
      return;
    }
    // WETH9 emits no Transfer on withdraw: the amount booked is the one sent
    top.amount = amount.toString();
    this.save();
    const request = { to: weth.address, data: wethIface.encodeFunctionData('withdraw', [amount]) };
    const receipt = await this.send(rb, 'gasUnwrap', `${this.fmt(amount, weth)} in ${symbol} umwandeln (Gas)`, request);
    await this.complete(rb, 'gasUnwrap', receipt);
  }

  /**
   * A step found too little of the gas coin (nothing sent). The reward swap waits (the rewards stay in the wallet and go
   * with the next ones), else gas is bought from the budget once more, else the operation waits for the user to send
   * some: told once, looked at again every few minutes, no failure (the five failures would only pause it longer).
   */
  private async onGasShort(rb: RebalanceState, error: GasShortError): Promise<void> {
    const symbol = this.gasSymbol();
    if (rb.step === 'swapReward' && !rb.gasTopUp && rb.rewardToken && rb.rewardHub === undefined) {
      const reward = await this.tokenInfo(getAddress(rb.rewardToken));
      const amount = await this.rewardAmountOf(rb, reward);
      this.keepReward(rb, reward, amount, `${error.message} Die ${reward.symbol}-Rewards bleiben vorerst im Wallet, ich tausche sie beim nächsten Mal mit.`);
      return;
    }
    if (!rb.gasTopUp && (rb.gasTopUpTries ?? 0) < GAS_TOP_UP_TRIES && this.mayBuyGas(rb, true)) {
      rb.gasTopUpTries = (rb.gasTopUpTries ?? 0) + 1;
      this.save();
      const { plan } = await this.planGasTopUp(rb, true);
      if (plan) {
        rb.gasTopUp = plan;
        rb.gasChecked = true;
        this.save();
        return;
      }
    }
    // a top-up that bought nothing yet is planned anew after the pause (the user may send gas meanwhile)
    if (rb.gasTopUp?.phase === 'swap') {
      rb.gasTopUp = undefined;
      rb.gasChecked = undefined;
    }
    rb.gasShort = true;
    rb.retryAt = Date.now() + GAS_WAIT_MS;
    rb.retryReason = `zu wenig ${symbol} für Gas`;
    const told = rb.gasShortTold;
    rb.gasShortTold = true;
    this.save();
    const text =
      `⛽ ${this.operationName(rb)} wartet: ${error.message} Die Tokens liegen in deinem Wallet bzw. noch in der Position. ` +
      `${this.hints.sendGas}, dann geht es von selbst weiter; ich schaue alle ${GAS_WAIT_MS / 60_000} Minuten nach. ${this.hints.goOnNow}`;
    if (told) this.throttledLog(text, 'gas-short');
    else await this.out.notify(text);
  }

  /** True while the open operation waits for the gas coin (a gas bot may buy it then, see Engine.chainWaitsForGas). */
  waitsForGas(): boolean {
    return this.state.rebalance?.gasShort === true;
  }

  /** The reward of the operation and the one kept from earlier ones (rewardCarry), at most what the wallet holds. */
  private async rewardAmountOf(rb: RebalanceState, reward: TokenInfo): Promise<bigint> {
    const balance: bigint = await new Contract(reward.address, ERC20_ABI, this.chain.provider).balanceOf(this.account, {
      blockTag: this.chain.readTag,
    });
    return min(BigInt(rb.rewardAmount ?? '0') + this.carriedReward(reward.address), balance);
  }

  /** Rewards of earlier operations kept in the wallet (rewardCarry) of this token; 0 for another one. */
  private carriedReward(token: string): bigint {
    const carry = this.state.rewardCarry;
    return carry && getAddress(carry.token) === getAddress(token) ? BigInt(carry.amount) : 0n;
  }

  /** The kept rewards of this token went into a swap or a payout. */
  private dropCarry(token: string): void {
    if (this.carriedReward(token) > 0n) this.state.rewardCarry = undefined;
  }

  /** The reward stays in the wallet, the operation goes on with its swap; the next reward swap takes it along. */
  private keepReward(rb: RebalanceState, reward: TokenInfo, amount: bigint, message: string): void {
    if (amount > 0n) this.state.rewardCarry = { token: reward.address, amount: amount.toString() };
    rb.rewardAmount = undefined;
    rb.step = 'swap';
    this.save();
    this.out.log(message);
  }

  /**
   * False, and the reward kept for the next time, when its swap (an approval and the swap) costs more than a third
   * of what it is worth. Without prices it is swapped as before.
   */
  private async rewardWorthSwapping(rb: RebalanceState, reward: TokenInfo, amount: bigint): Promise<boolean> {
    const oracle = this.oracle;
    const weth = oracle?.gasWethAddress;
    if (!oracle || !weth) return true;
    const [rewardUsd, ethUsd, fee] = await Promise.all([
      oracle.usd(reward.address).catch(() => undefined),
      oracle.usd(weth).catch(() => undefined),
      this.txFee(),
    ]);
    if (rewardUsd === undefined || ethUsd === undefined) return true;
    const value = Number(formatUnits(amount, reward.decimals)) * rewardUsd;
    const gas = Number(formatEther(fee * 2n)) * ethUsd;
    if (value >= REWARD_SWAP_GAS_FACTOR * gas) return true;
    this.keepReward(
      rb,
      reward,
      amount,
      `${this.fmt(amount, reward)} (etwa ${formatUsd(value)}) lohnen den Tausch noch nicht, er kostet etwa ${formatUsd(gas)} Gas. ` +
        'Ich behalte sie im Wallet und tausche sie mit den nächsten Rewards.',
    );
    return false;
  }

  private async wrapNative(rb: RebalanceState): Promise<void> {
    const meta = await this.poolMeta(rb.pool);
    let amount = this.nativeHeld(rb);
    const balance = await this.chain.provider.getBalance(this.account, this.chain.readTag);
    if (amount > balance) {
      this.out.warn(`Im Wallet liegen nur ${this.fmt(balance, meta.token0)} ${nativeSymbol(meta.token0.symbol)}, ich wandle diese um.`);
      amount = balance;
    }
    if (amount === 0n) {
      rb.wrapNative = undefined;
      rb.unwrapped = undefined;
      this.save();
      return;
    }
    const request = { to: meta.token0.address, data: wethIface.encodeFunctionData('deposit'), value: amount };
    const receipt = await this.send(rb, 'wrap', `${this.fmt(amount, meta.token0)} aus ${nativeSymbol(meta.token0.symbol)} in ${meta.token0.symbol} umwandeln`, request);
    await this.complete(rb, 'wrap', receipt);
  }

  /** Fables pools with native ETH: unwraps WETH of the budget until the operation holds `amount` as ETH. */
  private async unwrapFor(rb: RebalanceState, meta: PoolMeta, amount: bigint): Promise<void> {
    const missing = amount - this.nativeHeld(rb);
    if (missing <= 0n) return;
    const request = { to: meta.token0.address, data: wethIface.encodeFunctionData('withdraw', [missing]) };
    const receipt = await this.send(rb, 'unwrap', `${this.fmt(missing, meta.token0)} in ${nativeSymbol(meta.token0.symbol)} umwandeln (für die Einzahlung)`, request);
    await this.complete(rb, 'unwrap', receipt);
  }

  /** Fables: the wallet holds the position while it has shares of the range (undefined: withdrawn, by hand or by the bot). */
  private async fablesHolder(tokenId: bigint, blockTag: number | 'latest'): Promise<string | undefined> {
    const range = await this.fablesRange(tokenId);
    return (await this.fables!.shares(range, this.account, blockTag)) > 0n ? this.account : undefined;
  }

  /** Fees claimFees would pay now for the wallet's shares of the range (net of the claim fee). */
  private async fablesFees(range: FablesRange, blockTag: number | 'latest' = this.chain.readTag): Promise<{ amount0: bigint; amount1: bigint }> {
    const fables = this.fables!;
    const [holding, state, pending, claimFee] = await Promise.all([
      fables.holding(range, this.account, blockTag),
      fables.rangeState(range, blockTag),
      this.v4!.feesOwedAt(range.hook, ZeroHash, range.poolId, range.tickLower, range.tickUpper),
      fables.claimFeeBps(range),
    ]);
    return fablesPendingFees(holding, state, pending, claimFee);
  }

  /** FABLES the wallet can claim from the stream (undefined: no proofs file, see RebalancerOptions.fetchJson). */
  private async fablesOwed(forClaim = false): Promise<StreamOwed | undefined> {
    if (!this.fablesStream) return undefined;
    // a claim takes a file of the last hour at most: the stream accepts proofs of its latest few roots only
    const owed = await this.fablesStream.owed(this.account, forClaim ? 50 * 60_000 : undefined, forClaim ? this.chain.readTag : 'latest', this.state.fablesProof);
    // the wallet's leaf is kept: when no file comes (no network, the copy late), the card still shows what it earned
    if (owed.keep && (owed.keep.root !== this.state.fablesProof?.root) && BigInt(owed.keep.cumulative) >= BigInt(this.state.fablesProof?.cumulative ?? '0')) {
      this.state.fablesProof = owed.keep;
      try {
        this.save();
      } catch {
        // kept next time
      }
    }
    return owed;
  }

  /**
   * FABLES to claim before an operation: undefined when the proofs of fables.fi cannot be had (the web app cannot reach
   * them, or the file did not come or did not fit). The FABLES stay claimable then (next operation, or on fables.fi);
   * the operation goes on without them.
   */
  private async fablesClaimable(): Promise<StreamOwed | undefined> {
    if (!this.fablesStream) {
      this.throttledLog('FABLES-Rewards holt die App hier nicht ab (die Beweise von fables.fi sind nicht erreichbar). Sie bleiben auf fables.fi abholbar.', 'fables-proofs');
      return undefined;
    }
    try {
      return await this.fablesOwed(true);
    } catch (error) {
      if (isNoAnswer(error)) throw error;
      this.throttledLog(`FABLES-Rewards lassen sich gerade nicht abholen (${describeError(error)}). Sie bleiben abholbar.`, 'fables-proofs');
      return undefined;
    }
  }

  /**
   * Fables, first step of every operation but a decrease: the FABLES the wallet earned are claimed from the stream
   * (they go into the position like Aero's rewards; one claim takes those of all the wallet's Fables positions). A
   * compound that ends unstaked unstakes the shares (a withdraw unstakes them itself). No transaction for nothing.
   */
  private async unstakeFables(rb: RebalanceState): Promise<void> {
    const tokenId = BigInt(rb.oldTokenId);
    const range = await this.fablesRange(tokenId);
    if (!rb.claimedFarm) {
      const owed = await this.fablesClaimable();
      if (owed?.leaf && owed.amount > 0n) {
        const reward = await this.tokenInfo(getAddress(this.rewardTokenAddress()!));
        const request = { to: FABLES_STREAM, data: streamClaimCall(owed.leaf) };
        await this.simulate(() => this.chain.provider.call({ ...request, from: this.account }), request);
        const receipt = await this.send(rb, 'unstake', `${this.fmt(owed.amount, reward)}-Rewards abholen (für die ganze Wallet)`, request);
        await this.complete(rb, 'unstake', receipt);
        return;
      }
      rb.claimedFarm = true;
      this.save();
    }
    const holding = await this.fables!.holding(range, this.account, this.chain.readTag);
    if (rb.kind === 'compound' && !rb.stakeAfter && holding.staked > 0n) {
      const receipt = await this.send(rb, 'unstake', 'Position entstaken (verdient danach Handelsgebühren)', {
        to: range.hook,
        data: fablesUnstakeCall(range, holding.staked),
      });
      await this.complete(rb, 'unstake', receipt);
      return;
    }
    rb.step = this.afterUnstake(rb);
    this.save();
  }

  /**
   * Fables: withdraw the shares (staked ones are unstaked by the hook). Plain withdraw, never paused; the fees it books
   * are claimed next (collect). The tokens come from the PoolManager.
   */
  private async withdrawFables(rb: RebalanceState, tokenId: bigint): Promise<void> {
    const range = await this.fablesRange(tokenId);
    const holding = await this.fables!.holding(range, this.account, this.chain.readTag);
    if (holding.shares === 0n) {
      this.state.rebalance = undefined;
      this.state.outOfRangeSince = undefined;
      this.save();
      await this.out.notify(
        `Position #${this.idText(tokenId)} ist leer, sie wurde wohl auf fables.fi abgezogen. Ich breche den Rebalance ab und ` +
          `rühre die Tokens im Wallet nicht an. ${this.hints.newPosition}`,
      );
      return;
    }
    const pool = await this.readPool(rb.pool);
    const remove = rb.kind === 'decrease' ? (holding.shares * BigInt(Math.round((rb.share ?? 0) * 100))) / 10_000n : holding.shares;
    const expected = amountsForLiquidityExact(remove, pool.sqrtPriceX96, sqrtPriceX96AtTick(range.tickLower), sqrtPriceX96AtTick(range.tickUpper), false);
    const mins = this.withdrawMins(expected, remove, pool, range.tickLower, range.tickUpper);
    const data = fablesWithdrawCall(range, remove, this.account, mins.amount0, mins.amount1, await this.deadline());
    const label = rb.kind === 'decrease' ? `${rb.share} % der Liquidität abziehen` : 'Liquidität abziehen';
    const receipt = await this.send(rb, 'withdraw', label, { to: range.hook, data });
    await this.complete(rb, 'withdraw', receipt);
  }

  /**
   * Fables: claim the fees booked for the wallet in the range (after a withdraw, or in a compound). Nothing to claim:
   * no transaction. A claim the hook refuses (a paused pool) leaves the fees claimable on fables.fi and goes on.
   */
  private async collectFables(rb: RebalanceState): Promise<void> {
    const range = await this.fablesRange(BigInt(rb.oldTokenId));
    const next = (): void => {
      rb.step = rb.kind === 'decrease' || rb.kind === 'exit' ? (rb.rewardAmount ? 'swapReward' : 'swap') : rb.rewardAmount ? 'swapReward' : 'swap';
      this.save();
    };
    const fees = await this.fablesFees(range);
    if (fees.amount0 === 0n && fees.amount1 === 0n) {
      next();
      return;
    }
    const request = { to: range.hook, data: fablesClaimFeesCall(range, this.account, await this.fables!.claimFeeBps(range)) };
    try {
      await this.simulate(() => this.chain.provider.call({ ...request, from: this.account }), request);
    } catch (error) {
      if (isNoAnswer(error) || error instanceof LaggingNodeError) throw error;
      this.out.warn(`Die Gebühren der Range ließen sich nicht abholen (${describeError(error)}). Sie bleiben auf fables.fi abholbar.`);
      next();
      return;
    }
    const receipt = await this.send(rb, 'collect', 'Gebühren abholen', request);
    await this.complete(rb, 'collect', receipt);
  }

  /**
   * Fables mint or increase: the hook takes liquidity (shares) and the most it may take of each token, like a V4 mint
   * (liquidityWithinBand); the tokens are allowed to the hook itself (ERC-20 approval, only the amount). The new
   * position is the range of the new ticks. Returns false if nothing fits (increase only).
   */
  private async depositFables(
    rb: RebalanceState,
    meta: PoolMeta,
    pool: PoolView,
    amount0: bigint,
    amount1: bigint,
    kind: 'mint' | 'increase',
  ): Promise<boolean> {
    if (amount0 === 0n && amount1 === 0n) return false;
    const range = this.fables!.rangeOf(meta.v4!, rb.tickLower!, rb.tickUpper!);
    const sqrtA = sqrtPriceX96AtTick(range.tickLower);
    const sqrtB = sqrtPriceX96AtTick(range.tickUpper);
    const liquidity = liquidityWithinBand(pool.sqrtPriceX96, sqrtA, sqrtB, amount0, amount1, Math.min(this.cfg.slippagePercent, DEPOSIT_PRICE_TOLERANCE_PERCENT));
    if (liquidity === 0n) {
      if (kind === 'mint') throw new Error('Die Tokens im Wallet reichen nicht für die neue Position.');
      if (isInRange(pool.tick, range.tickLower, range.tickUpper)) {
        this.out.log('Für eine Einzahlung fehlt einer der beiden Token, die Beträge bleiben als Rest im Wallet.');
      } else {
        this.out.warn('Der Preis hat den Bereich verlassen, die Tokens bleiben für den Rebalance im Wallet.');
      }
      return false;
    }
    const expected = amountsForLiquidityExact(liquidity, pool.sqrtPriceX96, sqrtA, sqrtB, true);
    // a pool with native ETH takes token0 as value (the most it may take; the hook refunds the rest), WETH unwrapped for it
    const native = this.nativeFables(meta);
    if (native) await this.unwrapFor(rb, meta, amount0);
    else await this.ensureAllowance(rb, meta.token0, range.hook, amount0, 'Fables-Hook');
    await this.ensureAllowance(rb, meta.token1, range.hook, amount1, 'Fables-Hook');
    const value = native ? this.nativeHeld(rb) : 0n;
    const request = {
      to: range.hook,
      data: fablesDepositCall(range, liquidity, amount0, amount1, await this.deadline()),
      ...(native ? { value } : {}),
    };
    try {
      await this.simulate(() => this.chain.provider.call({ ...request, from: this.account }), request);
    } catch (error) {
      if (kind === 'mint' || isNoAnswer(error)) throw error;
      const now = await this.readPool(rb.pool);
      if (isInRange(now.tick, range.tickLower, range.tickUpper)) throw error;
      this.out.warn('Der Preis hat den Bereich verlassen, die Tokens bleiben für den Rebalance im Wallet.');
      return false;
    }
    const label =
      kind === 'mint'
        ? `Neue Position anlegen: ${this.describeTicks(meta, range.tickLower, range.tickUpper)}`
        : `In Position #${this.idText(range.id)} einzahlen: ${this.fmt(expected.amount0, meta.token0)} und ${this.fmt(expected.amount1, meta.token1)}`;
    const receipt = await this.send(rb, kind, label, request);
    await this.complete(rb, kind, receipt);
    return true;
  }

  /**
   * Fables and Nest: the FABLES or NEST a claim for the whole wallet paid go into the budget (a token of the pool) or are
   * swapped next.
   */
  private async takeWalletRewards(rb: RebalanceState, receipt: TransactionReceipt, token0: string, token1: string): Promise<void> {
    const reward = getAddress(this.rewardTokenAddress()!);
    for (const [token, amount] of incomingTransfers(receipt, this.account, [])) {
      if (amount === 0n || token !== reward) continue;
      this.state.rewardToken = token;
      if (token === token0) rb.budget0 = (BigInt(rb.budget0) + amount).toString();
      else if (token === token1) rb.budget1 = (BigInt(rb.budget1) + amount).toString();
      else {
        rb.rewardToken = token;
        rb.rewardAmount = (BigInt(rb.rewardAmount ?? '0') + amount).toString();
      }
      const info = await this.tokenInfo(token);
      this.out.log(`${info.symbol}-Rewards erhalten: ${this.fmt(amount, info)}`);
    }
  }

  /** Fables: the range a deposit paid into (its id is the new position), if the hook booked it for the wallet. */
  private depositedRange(receipt: TransactionReceipt, meta: PoolMeta, rb: RebalanceState): bigint | undefined {
    const range = this.fables!.rangeOf(meta.v4!, rb.tickLower!, rb.tickUpper!);
    for (const log of receipt.logs) {
      if (getAddress(log.address) !== range.hook) continue;
      const parsed = (() => {
        try {
          return FABLES_HOOK_ABI.parseLog(log);
        } catch {
          return undefined;
        }
      })();
      if (parsed?.name === 'Deposited' && getAddress(parsed.args.owner as string) === this.account && (parsed.args.rangeId as bigint) === range.id) {
        return range.id;
      }
    }
    return undefined;
  }

  /** Fables: FABLES into a token of the position through a Fables pool (UniversalRouter, Permit2), else kept in the wallet. */
  private async swapFablesReward(rb: RebalanceState, reward: TokenInfo, amount: bigint, meta: PoolMeta): Promise<void> {
    const route = await this.fablesRewardRoute(reward, amount, meta);
    if (!route) {
      await this.recordPayout(reward, amount);
      this.out.warn(`Für ${this.fmt(amount, reward)} gibt es keinen Fables-Pool zu ${meta.token0.symbol} oder ${meta.token1.symbol}. Die Rewards bleiben in deinem Wallet.`);
      rb.rewardAmount = undefined;
      rb.step = 'swap';
      this.save();
      return;
    }
    const v4 = this.v4!;
    const permit = await this.ensureSpender(rb, reward, this.cfg.swapRouter, amount, 'Router');
    const amountOutMinimum = applySlippage(route.amountOut, this.cfg.slippagePercent);
    const data = v4SwapData({
      key: route.key,
      zeroForOne: route.zeroForOne,
      amountIn: amount,
      amountOutMinimum,
      weth: v4.weth,
      deadline: await this.deadline(),
      hopPrice: v4.hopPrice,
      permit,
    });
    const label = `Tausche ${this.fmt(amount, reward)} gegen mindestens ${this.fmt(amountOutMinimum, route.tokenOut)}`;
    const receipt = await this.sendSwap(rb, 'swapReward', label, { to: this.cfg.swapRouter, data });
    await this.complete(rb, 'swapReward', receipt);
  }

  /** Fables: stake the unstaked shares of the new range, while the pool's gauge earns (else they stay unstaked). */
  private async stakeFables(rb: RebalanceState): Promise<void> {
    const tokenId = BigInt(rb.newTokenId!);
    const range = await this.fablesRange(tokenId);
    const fables = this.fables!;
    const [holding, earning] = await Promise.all([fables.holding(range, this.account, this.chain.readTag), fables.earning(range.poolId)]);
    const unstaked = holding.shares - holding.staked;
    if (!rb.stakeAfter) {
      // the operation ends unstaked (a pool with native ETH comes here after wrapping its leftovers)
      await this.finish(rb, holding.staked > 0n);
      return;
    }
    if (unstaked <= 0n) {
      await this.finish(rb, holding.shares > 0n);
      return;
    }
    if (!earning) {
      this.out.warn(`Das Gauge des Pools verdient gerade nichts: Position #${this.idText(tokenId)} bleibt ungestakt und verdient Handelsgebühren.`);
      await this.finish(rb, holding.staked > 0n);
      return;
    }
    const receipt = await this.send(rb, 'stake', `Position staken (verdient ${this.rewardSymbol()} statt Handelsgebühren)`, {
      to: range.hook,
      data: fablesStakeCall(range, unstaked, await fables.legacy(range.hook)),
    });
    await this.complete(rb, 'stake', receipt);
  }

  /** Fables claim: the stream's FABLES first (claimedFarm), then the fees of the range. */
  private async claimFables(rb: RebalanceState): Promise<void> {
    const range = await this.fablesRange(BigInt(rb.oldTokenId));
    if (!rb.claimedFarm) {
      const owed = await this.fablesClaimable();
      if (owed?.leaf && owed.amount > 0n) {
        const reward = await this.tokenInfo(getAddress(this.rewardTokenAddress()!));
        const request = { to: FABLES_STREAM, data: streamClaimCall(owed.leaf) };
        await this.simulate(() => this.chain.provider.call({ ...request, from: this.account }), request);
        const receipt = await this.send(rb, 'claim', `${this.fmt(owed.amount, reward)}-Rewards abholen (für die ganze Wallet)`, request);
        await this.complete(rb, 'claim', receipt);
        return;
      }
      rb.claimedFarm = true;
      this.save();
    }
    const fees = await this.fablesFees(range);
    if (fees.amount0 === 0n && fees.amount1 === 0n) {
      await this.finishPayout(rb, rb.stakeAfter);
      return;
    }
    const receipt = await this.send(rb, 'claim', 'Gebühren abholen', {
      to: range.hook,
      data: fablesClaimFeesCall(range, this.account, await this.fables!.claimFeeBps(range)),
    });
    await this.complete(rb, 'claim', receipt);
  }

  /**
   * Fables: the best pool of Fables from the reward (FABLES) to one of the position's tokens (the launch pool
   * USDG/FABLES, mostly); undefined if there is none with a quote.
   */
  private async fablesRewardRoute(
    reward: TokenInfo,
    amount: bigint,
    meta: PoolMeta,
  ): Promise<{ tokenOut: TokenInfo; key: PoolKey; zeroForOne: boolean; amountOut: bigint } | undefined> {
    const pool = await this.readPool(meta.address);
    const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
    const v4 = this.v4!;
    const candidates = (
      await Promise.all([meta.token0, meta.token1].map(async (tokenOut) => (await this.fables!.poolsFor(reward.address, tokenOut.address, v4.weth)).map((found) => ({ tokenOut, key: found.key }))))
    ).flat();
    const routes = await Promise.all(
      candidates.map(async ({ tokenOut, key }) => {
        const zeroForOne = getAddress(key.currency0) === reward.address;
        const quote = await this.quoteIn({ pool: meta.address, tokenIn: reward.address, tokenOut: tokenOut.address, key: 0, amountIn: amount }, { key, zeroForOne }, true);
        if (!quote || quote.amountOut === 0n) return undefined;
        const value = tokenOut === meta.token1 ? Number(quote.amountOut) : Number(quote.amountOut) * sqrtP * sqrtP;
        return { tokenOut, key, zeroForOne, amountOut: quote.amountOut, value };
      }),
    );
    let best: (typeof routes)[number];
    for (const route of routes) if (route && (!best || route.value > best.value)) best = route;
    return best;
  }

  private async stakedForMe(gauge: string, tokenId: bigint): Promise<boolean> {
    if (this.chef && gauge === this.chef.address) return (await this.chef.userOf(tokenId)) === this.account;
    if (this.hybra) return this.hybra.stakedFor(gauge, tokenId, this.account);
    return new Contract(gauge, GAUGE_ABI, this.chain.provider).stakedContains(this.account, tokenId);
  }

  private async assertOwnership(position: PositionData): Promise<void> {
    if (position.mine) return;
    const name = `Position #${this.idText(position.tokenId)}`;
    throw new NotInWalletError(
      (await this.inDeadGauge(position))
        ? `${name} liegt noch im alten Gauge. Das zahlt seit dem 22.10.2026 nichts mehr, sie verdient dort nichts: Hole sie auf ` +
            `${new URL(dexInfo(this.dex.id).url).hostname} heraus, dann kann der Bot sie verwalten.`
        : `${name} gehört nicht zur Wallet ${this.account}.`,
      position.tokenId.toString(),
    );
  }

  /** A position of the first Aerodrome or Velodrome this wallet once staked (`gauges` is off there: the bot leaves them alone). */
  private async inDeadGauge({ tokenId, pool }: PositionData): Promise<boolean> {
    if (!firstSlipstream(this.dex.id)) return false;
    try {
      const gauge = getAddress(await new Contract(pool, POOL_ABI, this.chain.provider).gauge!());
      return gauge !== ZeroAddress && (await new Contract(gauge, GAUGE_ABI, this.chain.provider).stakedContains!(this.account, tokenId)) === true;
    } catch (error) {
      if (isNoAnswer(error)) throw error;
      return false;
    }
  }

  /** What a swap costs in a Uniswap V4 pool with a hook (undefined: no hook, Fables, or not readable right now). */
  private async hookFee(meta: PoolMeta): Promise<HookFee | undefined> {
    if (!this.v4 || !meta.v4 || this.fables) return undefined;
    return this.v4.hookFee(meta.v4)?.catch(() => undefined);
  }

  private async readPool(address: string): Promise<PoolView> {
    if (this.v4) {
      const pool = await this.v4.slot0(address);
      // with a hook a swap costs what the hook makes of it, not the fee stored in the pool
      const key = this.pools.get(address)?.v4;
      const fee = key && !this.fables ? await this.v4.hookFee(key)?.catch(() => undefined) : undefined;
      return fee ? { ...pool, fee: fee.totalPips } : pool;
    }
    const pool = this.dex.pool(address, this.chain.provider);
    const [slot0, fee] = await Promise.all([pool.slot0(), pool.fee()]);
    return { sqrtPriceX96: slot0.sqrtPriceX96, tick: Number(slot0.tick), fee: Number(fee) };
  }

  private async poolMeta(address: string): Promise<PoolMeta> {
    const cached = this.pools.get(address);
    if (cached) return cached;
    if (this.v4) {
      const key = await this.v4.poolKey(address).catch(async (error: unknown) => {
        // Fables: a pool without positions of Uniswap's PositionManager is named by the registry of Fables
        const listed = this.fables && (await this.fables.pools()).find((pool) => pool.poolId === address.toLowerCase());
        if (!listed) throw error;
        this.v4!.rememberKey(listed.key);
        return listed.key;
      });
      const [token0, token1] = await Promise.all([
        this.tokenInfo(this.v4.bookToken(key.currency0)),
        this.tokenInfo(this.v4.bookToken(key.currency1)),
      ]);
      const meta: PoolMeta = {
        address,
        token0,
        token1,
        tickSpacing: key.tickSpacing,
        key: key.fee,
        v4: key,
      };
      this.pools.set(address, meta);
      return meta;
    }
    const pool = this.dex.pool(address, this.chain.provider);
    const [token0, token1, tickSpacing, key] = await Promise.all([
      pool.token0(),
      pool.token1(),
      pool.tickSpacing(),
      this.dex.poolKey(address, this.chain.provider),
    ]);
    const [info0, info1] = await Promise.all([this.tokenInfo(getAddress(token0)), this.tokenInfo(getAddress(token1))]);
    const meta: PoolMeta = {
      address,
      token0: info0,
      token1: info1,
      tickSpacing: Number(tickSpacing),
      key,
    };
    this.pools.set(address, meta);
    return meta;
  }

  private tokenInfo(address: string): Promise<TokenInfo> {
    const cached = this.tokens.get(address);
    if (cached) return Promise.resolve(cached);
    let pending = this.pendingTokens.get(address);
    if (!pending) {
      pending = this.readTokenInfo(address).finally(() => this.pendingTokens.delete(address));
      this.pendingTokens.set(address, pending);
    }
    return pending;
  }

  private async readTokenInfo(address: string): Promise<TokenInfo> {
    const token = new Contract(address, ERC20_ABI, this.chain.provider);
    const [symbolRead, decimalsRead] = await Promise.allSettled([token.symbol() as Promise<string>, token.decimals()]);
    let symbol = `${address.slice(0, 6)}…`;
    if (symbolRead.status === 'fulfilled') symbol = symbolRead.value;
    // only the token's own answer gets the short address (no symbol, or bytes32 instead of a string): after a
    // network error the next check asks again, the cache would keep the address for good
    else if (!isDefinite(symbolRead.reason)) throw symbolRead.reason;
    if (decimalsRead.status === 'rejected') throw decimalsRead.reason;
    const info = { address, symbol, decimals: Number(decimalsRead.value) };
    this.tokens.set(address, info);
    return info;
  }

  /** Balances of both tokens; right after a transaction of the wallet at its block (see Chain.readTag). */
  private async balances(meta: PoolMeta): Promise<[bigint, bigint]> {
    const blockTag = this.chain.readTag;
    const read = (token: TokenInfo) =>
      new Contract(token.address, ERC20_ABI, this.chain.provider).balanceOf(this.account, { blockTag }) as Promise<bigint>;
    const [balance0, balance1] = await Promise.all([read(meta.token0), read(meta.token1)]);
    // Fables with native ETH: the operation's ETH (not wrapped yet, or unwrapped for a deposit) is token0 as well
    const rb = this.state.rebalance;
    return [balance0 + (rb && this.nativeFables(meta) ? this.nativeHeld(rb) : 0n), balance1];
  }

  /** Minimum stake time of the gauge (unstaking earlier forfeits the AERO earned since staking). */
  private async penaltyWindow(
    position: PositionData,
    quiet = false,
  ): Promise<{ blocksLeft: bigint; blocksStaked: bigint; endBlock: bigint; depositBlock: bigint } | undefined> {
    // Algebra's farms and the first Slipstream (up.) have no minimum stake time
    if (this.farming || this.chef || this.dex.classicGauges || this.fables) return undefined;
    try {
      const provider = this.chain.provider;
      const gauge = new Contract(position.gauge, GAUGE_ABI, provider);
      // deposit block and penalty config in one round (the gauge's factory is read once)
      const [depositBlock, config] = await Promise.all([
        gauge.depositBlock(position.tokenId) as Promise<bigint>,
        this.gaugeFactoryOf(position.gauge).then(
          (factory) =>
            new Contract(factory, GAUGE_FACTORY_ABI, provider).effectivePenaltyConfig(position.gauge) as Promise<{
              minStakeBlocks: bigint;
              penaltyRate: bigint;
            }>,
        ),
      ]);
      if (config.penaltyRate === 0n || config.minStakeBlocks === 0n) return undefined;
      const endBlock = BigInt(depositBlock) + BigInt(config.minStakeBlocks);
      // block numbers only grow: once a block at or after the end was seen, the current one is not needed. Asked
      // with eth_blockNumber, not block.number in a call: Arbitrum's gauges count L2 blocks (ArbSys), its EVM L1 ones.
      if (this.knownBlock < endBlock) {
        const blockNumber = BigInt(await provider.getBlockNumber());
        // (Unichain's node said 0 for a while, 30.12.2026: the bot would wait for millions of blocks)
        if (blockNumber + MAX_NODE_LAG < BigInt(depositBlock)) throw new LaggingNodeError(`Die Node nennt Block ${blockNumber}, gestakt wurde in Block ${depositBlock}.`);
        if (blockNumber > this.knownBlock) this.knownBlock = blockNumber;
      }
      const now = this.knownBlock;
      return {
        blocksLeft: now < endBlock ? endBlock - now : 0n,
        blocksStaked: now - BigInt(depositBlock),
        endBlock,
        depositBlock: BigInt(depositBlock),
      };
    } catch (error) {
      // a network error is no "no minimum stake time": unstaking now could forfeit the rewards, so try again later
      if (!quiet && !isDefinite(error)) throw error;
      if (!quiet) this.throttledLog(`Mindest-Stakezeit konnte nicht geprüft werden: ${describeError(error)}`, 'penalty-unknown');
      return undefined;
    }
  }

  /**
   * Whether waiting for the end of the minimum stake time pays off. Unstaking earlier forfeits the AERO earned
   * since staking; the position earned them only while it was in range. Waiting costs what the new position would
   * earn meanwhile, at about the same rate. So it pays off if the position was in range for longer than the wait.
   */
  private async penaltyWait(
    window: { blocksLeft: bigint; blocksStaked: bigint; depositBlock: bigint },
    now: number,
  ): Promise<{ worth: boolean; leftSeconds?: number; earningSeconds?: number; share?: number }> {
    // (the gauge's earned() says 0 inside the window: it counts the penalty already, so it tells nothing here)
    const timing = await this.stakeTiming(window, now);
    if (timing.leftSeconds === undefined || timing.earningSeconds === undefined || timing.windowSeconds === undefined) {
      // without the time of the stake: the whole stake time counts as earning (the rule before 1.9.3)
      return { worth: window.blocksLeft <= window.blocksStaked };
    }
    // how long the last positions stayed in range (automatic rebalances of staked positions in the last week)
    const samples = this.state.history
      .filter((entry) => !entry.kind && !entry.manual && entry.inRange !== undefined && now - entry.at < 7 * DAY_MS)
      .slice(-PENALTY_SAMPLES)
      .map((entry) => entry.inRange!);
    const { worth, share } = penaltyWaitPaysOff({
      earning: timing.earningSeconds,
      left: timing.leftSeconds,
      window: timing.windowSeconds,
      delay: this.cfg.waitSeconds + REBALANCE_SECONDS,
      samples,
    });
    return { worth, leftSeconds: timing.leftSeconds, earningSeconds: timing.earningSeconds, share };
  }

  /**
   * Seconds since the stake, left in the minimum stake time and in range since the stake (until the position left
   * its range), from the time of the deposit block. Only stakedSeconds without a block rate (staked this block).
   */
  private async stakeTiming(
    window: { blocksLeft: bigint; blocksStaked: bigint; depositBlock: bigint },
    now: number,
  ): Promise<{ stakedSeconds?: number; leftSeconds?: number; earningSeconds?: number; windowSeconds?: number }> {
    let stakedAt: number | undefined;
    try {
      stakedAt = await this.blockTime(window.depositBlock);
    } catch (error) {
      if (!isNoAnswer(error) && !isDefinite(error)) throw error;
    }
    const blocksStaked = Number(window.blocksStaked);
    const stakedSeconds = stakedAt === undefined ? undefined : Math.max(0, now / 1000 - stakedAt);
    if (stakedSeconds === undefined || !(blocksStaked > 0) || !(stakedSeconds > 0)) return { stakedSeconds };
    const leftSeconds = (Number(window.blocksLeft) * stakedSeconds) / blocksStaked;
    const outSeconds = this.state.outOfRangeSince === undefined ? 0 : Math.max(0, (now - this.state.outOfRangeSince) / 1000);
    const earningSeconds = Math.max(0, stakedSeconds - outSeconds);
    return { stakedSeconds, leftSeconds, earningSeconds, windowSeconds: stakedSeconds + leftSeconds };
  }

  /** Rewards of a staked position before the early-unstake penalty (see gauge-rewards.ts). */
  private async grossRewardsOf(position: PositionData): Promise<bigint> {
    let voter = this.gaugeVoters.get(position.gauge);
    if (!voter) {
      voter = (new Contract(position.gauge, GAUGE_ABI, this.chain.provider).voter() as Promise<string>).then(getAddress);
      this.gaugeVoters.set(position.gauge, voter);
      voter.catch(() => this.gaugeVoters.delete(position.gauge));
    }
    const [voterAddress, factory] = await Promise.all([voter, this.gaugeFactoryOf(position.gauge)]);
    return grossRewards(this.chain.provider, position, voterAddress, factory);
  }

  /** " (ca. 1,85 AERO, etwa 0,90 $)": the rewards held back in the minimum stake time, as the last view read them. */
  private forfeitText(position: PositionData): string {
    const view = this.view;
    if (!view || view.tokenId !== position.tokenId.toString() || !(view.rewardsLocked && view.rewardsLocked > 0)) return '';
    const usd = view.rewardUsd === undefined ? '' : `, etwa ${formatUsd(view.rewardsLocked * view.rewardUsd)}`;
    return ` (ca. ${formatTokens(view.rewardsLocked)} ${view.rewardSymbol ?? 'AERO'}${usd})`;
  }

  /** Timestamp (s) of a block; kept, blocks do not change. */
  private blockTime(block: bigint): Promise<number> {
    const key = block.toString();
    let time = this.blockTimes.get(key);
    if (!time) {
      time = this.chain.provider.getBlock(block).then((found) => {
        if (!found) throw new LaggingNodeError(`Block ${block} ist der Node noch nicht bekannt.`);
        return found.timestamp;
      });
      this.blockTimes.set(key, time);
      time.catch(() => this.blockTimes.delete(key));
    }
    return time;
  }

  private gaugeFactoryOf(gaugeAddress: string): Promise<string> {
    let factory = this.gaugeFactories.get(gaugeAddress);
    if (!factory) {
      factory = (new Contract(gaugeAddress, GAUGE_ABI, this.chain.provider).gaugeFactory() as Promise<string>).then(getAddress);
      this.gaugeFactories.set(gaugeAddress, factory);
      // only an answer is kept: a failed read is asked again next time
      factory.catch(() => this.gaugeFactories.delete(gaugeAddress));
    }
    return factory;
  }

  private async gasAcceptable(): Promise<boolean> {
    if (this.cfg.maxGasGwei <= 0) return true;
    const baseFee = await this.chain.baseFee();
    if (baseFee <= parseUnits(this.cfg.maxGasGwei.toFixed(9), 'gwei')) return true;
    this.throttledLog(
      `Gas gerade zu teuer (${formatUnits(baseFee, 'gwei')} gwei, Grenze ${this.cfg.maxGasGwei} gwei). Ich warte.`,
      'gas-too-high',
    );
    return false;
  }

  private async deadline(): Promise<bigint> {
    const block = await this.chain.provider.getBlock('latest');
    const now = block?.timestamp ?? Math.floor(Date.now() / 1000);
    return BigInt(now + DEADLINE_SECONDS);
  }

  /**
   * Swaps go out with a priority fee of 1 wei (or SWAP_PRIORITY_FEE_GWEI): Aero charges an "MEV tax"
   * on swaps that pay more priority fee than ordinary users.
   */
  private swapPriorityFee(): bigint {
    const configured = parseUnits(this.cfg.swapPriorityFeeGwei.toFixed(9), 'gwei');
    return configured > 0n ? configured : 1n;
  }

  // ---------------------------------------------------------------- output

  private operationName(rb: RebalanceState): string {
    if (rb.switchStake) return 'Stake-Wechsel';
    return OPERATION_NAMES[operationKind(rb)];
  }

  private describeRange(meta: PoolMeta, pool: PoolView, tickLower: number, tickUpper: number): string {
    const price = humanPrice(sqrtPriceX96ToNumber(pool.sqrtPriceX96), meta.token0.decimals, meta.token1.decimals);
    return `Preis ${formatPrice(price)} ${meta.token1.symbol} je ${meta.token0.symbol}, Bereich ${this.describeTicks(meta, tickLower, tickUpper)}`;
  }

  private describeTicks(meta: PoolMeta, tickLower: number, tickUpper: number): string {
    const low = humanPrice(sqrtPriceAtTick(tickLower), meta.token0.decimals, meta.token1.decimals);
    const high = humanPrice(sqrtPriceAtTick(tickUpper), meta.token0.decimals, meta.token1.decimals);
    return `${formatPrice(low)} bis ${formatPrice(high)} ${meta.token1.symbol} je ${meta.token0.symbol}`;
  }

  private fmt(amount: bigint, token: TokenInfo): string {
    return `${formatAmount(amount, token.decimals)} ${token.symbol}`;
  }

  private fmtSigned(amount: bigint, token: TokenInfo): string {
    return `${amount > 0n ? '+' : amount < 0n ? '−' : ''}${this.fmt(amount < 0n ? -amount : amount, token)}`;
  }

  private heartbeat(message: string): void {
    if (Date.now() - this.lastHeartbeat < HEARTBEAT_MS) return;
    this.lastHeartbeat = Date.now();
    this.out.log(message);
  }

  /** Logs a repeated message at most every 5 minutes; key groups messages that differ only in numbers. */
  private throttledLog(message: string, key = message): void {
    const now = Date.now();
    const last = this.throttled.get(key);
    if (last !== undefined && now - last < 5 * 60_000) return;
    if (this.throttled.size > 50) this.throttled.clear();
    this.throttled.set(key, now);
    this.out.log(message);
  }

  private save(): void {
    try {
      this.store.save(this.state);
    } catch (error) {
      throw new SaveError(error);
    }
  }
}

const OPERATION_NAMES: Record<OperationKind, string> = {
  rebalance: 'Rebalance',
  compound: 'Compound',
  exit: 'Auflösen',
  increase: 'Erhöhen',
  decrease: 'Verringern',
  claim: 'Abholen',
};

/** Kind of an open operation as the app shows it (an increase is stored as a compound with added tokens). */
function operationKind(rb: { kind?: RebalanceState['kind']; added0?: string }): OperationKind {
  if (rb.kind === 'compound' && rb.added0 !== undefined) return 'increase';
  return rb.kind ?? 'rebalance';
}

/**
 * The state could not be saved. The run stops at once: a transaction sent after it would be missing from the state
 * after a restart (the bot would send a step twice or lose track of tokens).
 */
class SaveError extends Error {
  constructor(readonly reason: unknown) {
    super(`Zustand nicht gespeichert: ${describeError(reason)}`);
  }
}

function formatPrice(value: number): string {
  return value.toLocaleString('de-DE', { maximumSignificantDigits: 6 });
}

function formatNumber(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 2 });
}

function formatApr(value: number | undefined): string {
  return value === undefined ? 'unbekannt' : `${value.toLocaleString('de-DE', { maximumFractionDigits: value < 10 ? 2 : 0 })} %`;
}

function formatUsd(value: number): string {
  return `${value.toLocaleString('de-DE', { maximumFractionDigits: 2, minimumFractionDigits: 2 })} $`;
}

function formatAmount(amount: bigint, decimals: number): string {
  return formatTokens(Number(formatUnits(amount, decimals)));
}

/** A token amount in whole tokens: 6 significant digits, so 0.00075 WETH does not show as 0. */
function formatTokens(value: number): string {
  if (value !== 0 && Math.abs(value) < 0.000001) return 'unter 0,000001';
  return tokenText(value);
}

function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

function max0(value: bigint): bigint {
  return value > 0n ? value : 0n;
}

/**
 * Revert reason of the position manager for a token ID it does not know: "ID" from positions() (Uniswap-style
 * "Invalid token ID"), "ERC721: owner query for nonexistent token" from ownerOf().
 */
export function isInvalidTokenRevert(reason: string | null | undefined): boolean {
  return reason === 'ID' || reason === 'NOT_MINTED' || /invalid token|nonexistent token/i.test(reason ?? '');
}

/** "WETH" -> "ETH", "WBNB" -> "BNB": the native coin behind its wrapped token. */
export function nativeSymbol(wrapped: string): string {
  return /^W[A-Z]{2,}$/.test(wrapped) ? wrapped.slice(1) : wrapped;
}

/** Time of day as people read it (14:05). */
function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

/** "45 s", "5 min", "1,5 min": a waiting time as people say it. */
export function durationText(seconds: number): string {
  if (seconds < 120) return `${Math.round(seconds)} s`;
  return `${(seconds / 60).toLocaleString('de-DE', { maximumFractionDigits: 1 })} min`;
}

/** Checks while a position is out of range: it must stay out without a break for the whole waiting time. */
const OUT_OF_RANGE_CHECK_SECONDS = 15;
/** Checks while the price is close to the edge of the range, so leaving it is noticed within seconds. */
const NEAR_EDGE_CHECK_SECONDS = 20;
/** Close to the edge: within this share of the range width. */
const NEAR_EDGE_SHARE = 0.25;
/** Ranges narrower than 0.5 % count as close to the edge everywhere. */
const NARROW_RANGE = Math.log(1.005);

/**
 * Longest wait until the next check of an automatic position: out of range, the bot looks every 15 s and exactly
 * when the waiting time is over; near the edge every 20 s. Otherwise no limit (Infinity).
 */
export function watchDelay(status: BotStatus, waitSeconds: number, now: number): number {
  if (status.outOfRangeSince !== undefined) {
    const left = waitSeconds - (now - status.outOfRangeSince) / 1000;
    // waited long enough but no rebalance yet (daily limit, gas price, stake time): no hurry, but not too long
    if (left <= 0) return 2 * OUT_OF_RANGE_CHECK_SECONDS;
    return Math.max(2, Math.min(OUT_OF_RANGE_CHECK_SECONDS, left + 1));
  }
  const view = status.position;
  // not read yet (right after a rebalance a lagging node may not know the new position): soon again
  if (!view) return OUT_OF_RANGE_CHECK_SECONDS;
  if (view.empty || !view.inWallet) return Number.POSITIVE_INFINITY;
  if (!view.inRange) return OUT_OF_RANGE_CHECK_SECONDS;
  const { priceLower, priceUpper } = view.range;
  if (!(priceLower > 0 && priceUpper > priceLower && view.price > 0)) return Number.POSITIVE_INFINITY;
  // distances in ratios: the same for both directions of the price
  const width = Math.log(priceUpper / priceLower);
  const margin = Math.min(Math.log(view.price / priceLower), Math.log(priceUpper / view.price));
  // a narrow range (stable pairs) can be left within seconds from anywhere in it
  if (width < NARROW_RANGE || margin < width * NEAR_EDGE_SHARE) return NEAR_EDGE_CHECK_SECONDS;
  return Number.POSITIVE_INFINITY;
}

/** Value (in token1 units) of the part of a budget that fits into the range at this price without a swap. */
/** The tokens an exit, decrease or claim brought to the wallet (only those with something), the same token added up. */
function paidTokens(meta: PoolMeta, got0: bigint, got1: bigint, reward: TokenInfo | undefined, rewardKept: string | undefined): PaidToken[] {
  const tokens: PaidToken[] = [];
  const add = (token: TokenInfo, amount: bigint) => {
    if (amount <= 0n) return;
    const known = tokens.find((entry) => entry.address === token.address);
    if (known) known.amount = (BigInt(known.amount) + amount).toString();
    else tokens.push({ address: token.address, symbol: token.symbol, decimals: token.decimals, amount: amount.toString() });
  };
  add(meta.token0, got0);
  add(meta.token1, got1);
  if (reward && rewardKept) add(reward, BigInt(rewardKept));
  return tokens;
}

export function fittingValue(amount0: number, amount1: number, sqrtP: number, sqrtA: number, sqrtB: number): number {
  const liquidity = liquidityForAmountsNumber(amount0, amount1, sqrtP, sqrtA, sqrtB);
  if (!(liquidity > 0)) return 0;
  const fit = amountsForLiquidity(liquidity, sqrtP, sqrtA, sqrtB);
  return valueInToken1(Math.min(fit.amount0, amount0), Math.min(fit.amount1, amount1), sqrtP);
}
