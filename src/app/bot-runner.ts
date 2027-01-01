// Runs the app's bots (src/bots.ts) after each pass of the position bots: it reads prices, balances, vaults and
// Merkl rewards, decides with the rules of src/bots.ts and acts through the same checked ways as the buttons of the
// app (Trader for swaps, VaultTrader for vaults). In the mode "test" a bot only works out what it would do, in the
// mode "ask" it proposes that and waits for the user, in the mode "auto" it sends it within its limits.
//
// Rules every bot keeps: no action while a rebalance or compound is open on the chain (its tokens lie in the wallet
// then), never the rest a position bot keeps in the wallet, the limits of a day, the gas limit of the chain, no swap
// that loses clearly more value than the slippage allows, and after five failures in a row the bot stops.
import type { Proven } from './unproven.ts';
import type { SolLend } from '../solana/lending.ts';
import { Contract, type TransactionReceipt, formatUnits, getAddress, parseUnits } from 'ethers';
import { ERC20_ABI } from '../abis.ts';
import { isNoAnswer } from '../chain.ts';
import {
  emptyState,
  BOT_KIND_NAMES,
  BotSettingsError,
  type BotSettings,
  GUARD_TRIGGER_NAMES,
  type GuardBot,
  type MoveBridge,
  type MoveTarget,
  type PoolMove,
  type SwitchBot,
  type BotInFlight,
  type BotState,
  type BotToken,
  type BasketRunPart,
  type DcaBot,
  type DcaFunds,
  DCA_FUNDS_LOOK_MS,
  DCA_SHORT_REPEAT_MS,
  GAS_CHECK_MS,
  type GasBot,
  type HarvestBot,
  MAX_FAILURES,
  MAX_HISTORY,
  NATIVE,
  type ParkedVault,
  type ParkingBot,
  parks,
  payToken,
  ORDER_CHECK_MS,
  ORDER_DUST_USD,
  type PlanSale,
  ORDER_TYPE_NAMES,
  type OrderBot,
  type PortfolioBook,
  type PortfolioCash,
  type PortfolioBot,
  type PortfolioHolding,
  PROPOSAL_MS,
  type RewardToSwap,
  TRADER_COST_PER_SIDE,
  type BotAction,
  type TraderBot,
  type TraderMarket,
  type TraderOrder,
  type VaultChoice,
  YIELD_CHECK_MS,
  YIELD_SKIP_MS,
  type YieldBot,
  backoffMs,
  candleText,
  checkBot,
  type OrderCheck,
  checkGuard,
  checkGuardLoss,
  guardLoss,
  guardLossNote,
  guardReached,
  checkOrder,
  claimSelection,
  valueUsd as rewardUsd,
  amountLabel,
  dayKey,
  dcaCovers,
  dcaTarget,
  dcaFundsText,
  dcaNextLook,
  dcaNotice,
  dcaWatchTimes,
  dipFactor,
  dollarText,
  gasTopUpUsd,
  guardNote,
  isAlarm,
  isSell,
  limitProblem,
  meanPrice,
  nextSchedule,
  storedAmount,
  orderNote,
  parseState,
  percentText,
  tokenLabel,
  perpsLeverage,
  portfolioCapital,
  portfolioRuleKey,
  priceUsdText,
  recordAction,
  rollDay,
  roomUsd,
  samplePrice,
  traderCapital,
  traderTradeUsd,
  YIELD_MIN_USD,
  yieldStep,
  type CarryBook,
  type CarryBot,
  withRisk,
} from '../bots.ts';
import { signed } from '../signed.ts';
import { PARK_LOOK_MS, PARK_MIN_APY, PARK_MIN_TVL, PARK_MIN_USD, PARK_SWITCH_POINTS, type ParkForecast, buysAtOnce, fetchAmount, parkAmount, parkForecast, spendsAll } from '../park.ts';
import { buyShares, splitAmount } from '../basket.ts';
import { bookPlanSale, movePlanBook, planHoldings, saleProblem, saleText } from '../plan-book.ts';
import { nextUsMarketOpen } from '../buyable.ts';
import { famousName, isDollarAt, isStranger } from '../fund-tokens.ts';
import { isDollarToken } from '../pegs.ts';
import type { PositionResult } from '../pnl.ts';
import { HYPERCORE_ID, SOLANA_RELAY_ID, chainInfo, chainLabel } from '../chains.ts';
import { type SolanaBotWallet, SolanaShort, type SolanaSigned } from './solana-bot.ts';
import { SolanaSendError } from '../solana/rpc.ts';
import { SOLANA_DOLLARS } from '../solana/programs.ts';
import { SolanaPositionError, type SolanaPositions, solanaPoolRef, solanaRangeText } from './solana-positions.ts';
import { SOURCE_NAMES, SolanaSwapError, type SolanaSwapPlan } from './solana-swap.ts';
import {
  type CorePair,
  type CoreToken,
  HYPEREVM_ID,
  MIN_ORDER_USD,
  SPOT_ASSET_OFFSET,
  USDC_CORE_INDEX,
  USD_CLASS_TRANSFER_FIELDS,
  coreErrorText,
  coreNonce,
  exchangeBody,
  exchangeRequest,
  findPair,
  floorTo,
  infoRequest,
  orderAction,
  type OrderOutcome,
  parseExchange,
  parseOrderResult,
  parseSpotBalances,
  parseSpotMarket,
  signL1Action,
  signUserAction,
  spotPrice,
  usdClassTransferAction,
  wireNumber,
} from '../hypercore.ts';
import {
  CARRY_LEG_TOLERANCE,
  CARRY_LOOK_DAYS,
  CARRY_MIN_BUDGET_USD,
  CARRY_REBALANCE,
  CARRY_SLIPPAGE,
  CARRY_SPOT_COST,
  type CarryCoin,
  type CarryPaper,
  carryCoin,
  carryStopPx,
  chooseCarry,
  fundingApr,
  needsRebalance,
  paperClose,
  paperFunding,
  paperOpen,
  paperRebalance,
  paperValue,
  parseFundingHistory, FUNDING_PAGE,
  spotShare,
} from '../trading/carry.ts';
import {
  type PerpAsset,
  type PerpFill,
  type PerpOpenOrder,
  type PerpOrderWire,
  type PerpPosition,
  type PerpState,
  cancelAction,
  closedByFills,
  marketOrder,
  parseFills,
  parseOpenOrders,
  parseOrderStatuses,
  parsePerpMarket,
  parsePerpState,
  perpOrderAction,
  stopOrder,
  stopTrigger,
  updateLeverageAction,
  userFillsRequest,
} from '../hyperliquid-perps.ts';
import {
  PERPS_BASE_FUNDING_DAY,
  PERPS_COST_PER_SIDE,
  PERPS_MIN_ORDER_USD,
  PERPS_ORDER_SLIPPAGE,
  PERPS_TAKER_FEE,
  type PerpsMove,
  perpsMoves,
  perpsStopDistance,
  safeStopPx,
  stopBeyondLiquidation,
  stopIsStale,
} from '../trading/portfolio-perps.ts';
import { compactDollars, num } from './dom.ts';
import { asShown } from './page-memory.ts';
import type { HttpResponse } from '../http.ts';
import { isSilentService } from '../no-connection.ts';
import {
  MERKL_DISTRIBUTOR,
  claimedTokens,
  merklClaimData,
  merklRewardsUrl,
  openMerklRewards,
  parseMerklRewards,
  simulateMerklClaim,
} from '../merkl.ts';
import { knownTokens, knownWeth } from '../prices.ts';
import { type DexId, FEE_POOL_KEY, dexInfo, hasFeePools, isDexId, keyedByTickSpacing } from '../dexes.ts';
import { positionLabel } from '../fables.ts';
import { type FinderPool, MAX_TRANSFER_FEE_BPS, betterSolanaPool, comparableApy as comparableApyOf, findPool, findSolanaPool, meteoraBinStep, poolVenue, solanaPoolName } from '../pools.ts';
import { type LiveTrading, checkedPool } from '../pool-check.ts';
import { emptiedText, poolLook, priceDoubt } from '../pool-health.ts';
import type { PositionView } from '../rebalancer.ts';
import { CROSS_BRIDGE_SHARE, SWITCH_GAS, SWITCH_HOLD_MS, SWITCH_MIN_TVL_USD, chooseSwitch, moveAmounts, moveTokenPairs, switchEconomics, switchHeld } from '../pool-switch.ts';
import { type FinderVault, vaultSteadyApy } from '../vaults.ts';
import type { ApiRequest } from './device.ts';
import type { Engine, LogBuffer } from './engine.ts';
import type { VaultBook } from './my-vaults.ts';
import type { KeyValueStorage } from './platform.ts';
import type { PoolDetailsClient } from './pool-details.ts';
import type { PoolFinderState } from './pool-finder.ts';
import { type AppSettings, type ContractSettings, knownChainIds, maxGasOf, slotDex } from './settings.ts';
import { HalfwayError, type Progress, type SwapPlan, TradeError, type Trader, keyLabel, parseAmount } from './trader.ts';
import { tokenFlows } from './ledger.ts';
import { geckoNetwork } from '../gecko-networks.ts';
import { sleep } from '../timers.ts';
import { type TxWatch, afterwards, minedOf, sendAndWait } from './tx.ts';
import {
  type Candle,
  GECKO_MAX_CANDLES,
  TIMEFRAME_MS,
  cleanCandles,
  geckoOhlcvUrl,
  geckoTokenPoolsUrl,
  hyperliquidCandleRequest,
  hyperliquidContextsRequest,
  parseHyperliquidContexts,
  hyperliquidCoin,
  mergeCandles,
  parseGeckoOhlcv,
  parseGeckoTopPool,
  parseHyperliquidCandles,
} from '../trading/candles.ts';
import {
  CYCLE_MIN_DAYS,
  CYCLE_RULE,
  type CycleSeries,
  type Knowledge,
  REMEDIES,
  adoptLesson,
  cycleSeries,
  learnWeeks,
  marketTrend,
  tryRemedy,
} from '../trading/cycle.ts';
import { START_KNOWLEDGE } from '../trading/knowledge-data.ts';
import {
  type CycleInput,
  type Decision,
  type EnterDecision,
  LEVELS,
  LIVE_LEVEL,
  type LearnerState,
  MIN_CANDLES,
  OWN_TRADES_FOR_LIVE,
  type StepOptions,
  checkPrice,
  closePosition,
  learn,
  mayTradeLive,
  openPosition,
  parseLearner,
  replay,
  serializeLearner,
} from '../trading/learner.ts';
import { variantById, variantName } from '../trading/strategies.ts';
import type { DailyRow } from '../trading/analysis.ts';
import {
  KEPT_DAYS,
  PORTFOLIO_COST_PER_SIDE,
  PORTFOLIO_MIN_TRADE_USD,
  PERPS_STOP_SLIPPAGE,
  PORTFOLIO_RULE,
  type DailyCloses,
  type PerpsRun,
  PORTFOLIO_RISK_WORDS,
  PORTFOLIO_TOOLS,
  type CoinSignal,
  marketRegime,
  type PortfolioMove,
  type PortfolioReview,
  type PortfolioRisk,
  type PortfolioTool,
  REVIEW_DAYS,
  type RiskComparison,
  isWrappedGas,
  portfolioCoin,
  portfolioMoves,
  portfolioSignals,
  reviewPortfolio,
  signedWeight,
} from '../trading/portfolio.ts';
import type { BridgeInput, BridgePlan } from './bridge.ts';
import { isSilence, refusal, shortError, silence } from './chain-error.ts';
import { type BridgeQuote, type BridgeRequest, type BridgeStatus, isNativeToken } from './relay.ts';
import { type HookFee, pipsText } from '../uniswap-v4.ts';
import { type VaultInfo, type VaultTrader, costEarnedIn, roundTrip, sharesIn, vaultCostText } from './vault-trader.ts';
import { type WalletHome, formatAmount } from './wallet-home.ts';
import type { WalletHistory } from './wallet-history.ts';

type Requester = (request: ApiRequest, timeoutMs: number) => Promise<HttpResponse>;

/** A failure of a bot, readable for the user: counts towards the failures in a row. */
export class BotError extends Error {}

/** Hyperliquid answered and refused an action: nothing of it happened (unlike an answer that never came). */
class CoreRefusal extends BotError {}

/** Nothing to do now, for a reason the bot tells once a day (too little in the wallet, a limit): no failure. */
class BotSkip extends Error {}
/** The traders of a token are closed: looked at again when they open. */
class BotClosed extends BotSkip {}
/** The tokens of a move are no longer in the wallet: most likely an earlier try opened the position already. */
class MoveGone extends Error {}

/** "Uniswap V3 0,05 %" for a pool of the finder (its own name where the app does not know its fee or spacing). */
function finderPoolName(pool: FinderPool): string {
  const dex = pool.bot;
  if (dex) {
    const key = hasFeePools(dex) ? (pool.feePool ? FEE_POOL_KEY : 0) : keyedByTickSpacing(dex) ? pool.tickSpacing : pool.fee;
    if (key !== undefined) return `${dexInfo(dex).name} ${keyLabel(dex, key)}`;
  }
  return poolVenue(pool);
}

/** Value of a position in dollars: its tokens, open fees and rewards (undefined without prices). */
function positionUsd(view: PositionView): number | undefined {
  if (view.usd0 === undefined || view.usd1 === undefined) return undefined;
  return (view.amount0 + view.fees0) * view.usd0 + (view.amount1 + view.fees1) * view.usd1 + (view.rewards ?? 0) * (view.rewardUsd ?? 0);
}

/** A service gave no usable answer (no connection, rate limit, a server error): the next look may work. */
class BotNoAnswer extends BotError {}

/** An order's outcome, if the exchange named it: a refusal is an error, and no word about it "no answer" (never a refusal). */
function knownOutcome(outcome: OrderOutcome): OrderOutcome {
  if (outcome.lost) throw new BotNoAnswer(`HyperCore: ${outcome.error}. Der Bot sieht beim nächsten Mal im Konto nach, was daraus wurde.`);
  if (outcome.error) throw new BotError(coreErrorText(outcome.error));
  return outcome;
}

/** Waiting after looks without an answer of the network: 2, 5, then every 10 minutes (it never switches off). */
const OFFLINE_RETRY_MS = [2 * 60_000, 5 * 60_000, 10 * 60_000];
/** After this long without an answer, the bot tells it once (a guard or a stop cannot watch meanwhile). */
const OFFLINE_TELL_MS = 60 * 60_000;

/** A pass over all bots stops starting new ones after this (the next pass goes on). */
const RUN_BUDGET_MS = 4 * 60_000;
/** Actions worth less than this (dollars) are left out. */
const MIN_ACTION_USD = 1;
/** A vault that keeps more than this of the money, in and out again, is nothing for a bot (0.1 %). */
const BOT_VAULT_COST = 0.001;
/** Room of the day below this share of an action's limit is a stub of an earlier cut: the bot waits for the next day. */
const ROOM_STUB_SHARE = 0.01;
/** A swap may lose this much more value than its slippage (fees of the pools, gas of the route) before the bot refuses. */
const LOSS_ROOM_PERCENT = 1;
/** A buy that seems to bring this much more than it costs (percent) shows that a price is wrong, not a gift. */
const PRICE_DOUBT_PERCENT = 5;
/** A savings plan without a price of its token looks again after this time. */
const DCA_PRICE_RETRY_MS = 10 * 60_000;
/** A part of a basket that could not be bought is tried again after this time, this often in all, then left out. */
const BASKET_RETRY_MS = 10 * 60_000;
const BASKET_TRIES = 3;
/** A service that asks for a pause gets this long, the second time twice as long. */
const BUSY_PAUSE_MS = 3_000;
const BASKET_BREATH_MS = 1_200;
/** One look buys parts of a basket for at most this long, the rest goes on at the next one. */
const BASKET_PASS_MS = 3 * 60_000;
/** Swaps of the savings plan and the rewards wait while their gas would cost more than this share of their value. */
const MAX_GAS_SHARE = 0.05;
/** The gas guard may pay more for its swap: it buys what every later transaction needs. */
const MAX_GAS_SHARE_GAS_BOT = 0.15;
/** Gas a swap with its approval usually takes, to weigh it against the value. */
const SWAP_GAS = 300_000n;
/** Gas of moving between vaults (withdraw, approve, deposit). */
const MOVE_GAS = 1_000_000n;
/** The pool switcher looks at the finder's list this often, and reads it again when it is older than an hour. */
const SWITCH_CHECK_MS = 30 * 60_000;
/** Rebalanced on another device, a position goes and comes back as a new one: its protection and its switcher wait so long for it. */
const SUCCESSOR_WAIT_MS = 10 * 60_000;
const SWITCH_FINDER_MAX_AGE_MS = 60 * 60_000;
/** While its exit runs, a move looks again this soon. */
const MOVE_LOOK_MS = 15_000;
/** So long the new position of a move waits before the next look, while its pool's price is off the market's or cannot be told. */
const MOVE_WAIT_MS = 2 * 60_000;
/** Gas of one token's way with Relay (approval and deposit). */
const BRIDGE_TX_GAS = 400_000n;
/** A token on its way with Relay this long is told about (the bot keeps waiting). */
const MOVE_BRIDGE_WAIT_MS = 60 * 60_000;
/** After this many failed sends a token of a move stays on the old chain. */
const MOVE_BRIDGE_TRIES = 5;
/** Relay's fee has a fixed part: a bot's transfer may lose this much more than its share of the value. */
const BRIDGE_FEE_ROOM_USD = 1;
/** Less than this is not worth Relay's fee: it stays in the wallet. */
const MOVE_BRIDGE_MIN_USD = 1;
/** The gas coin a bot never sells: this many typical transactions stay in the wallet (for the positions too). */
const NATIVE_RESERVE_TXS = 20n;
/** Below this rate (percent a year) the yield bot puts nothing new into Jupiter Lend. */
const SOLANA_LEND_MIN_APY = 0.5;
/** Vaults with fewer days of data at DefiLlama are left out by the yield bot. */
const YIELD_MIN_DAYS = 14;
/** Test results that are the same as one of this age are not written again. */
const TEST_REPEAT_MS = 6 * 3_600_000;
/** A reward whose swap failed this often stays in the wallet. */
const MAX_SWAP_TRIES = 3;
/** Finder data older than this is asked for again before the yield bot decides. */
const FINDER_MAX_AGE_MS = 12 * 3_600_000;
/** Price orders read prices at most this old (the oracle keeps others a minute): two checks in a row are two reads. */
const ORDER_PRICE_MAX_AGE_MS = 5_000;
/** An automatic rebalance of a protected position waits this long once its protection's limit is reached. */
const GUARD_HOLD_MS = 3 * 60_000;
/** The protection swaps into no dollar token that is worth less than this. */
const WEAK_DOLLAR_USD = 0.97;
/** The learning trader keeps at most this many candles (4 hours: more than a year). */
export const TRADER_CANDLES = 2500;
/** It looks at a closed candle this long after its close (the sources need a moment for it). */
const CANDLE_SETTLE_MS = 90_000;
/** A candle that is not there yet is asked for again after this. */
const CANDLE_RETRY_MS = 3 * 60_000;
/** Candle sources that do not answer are asked again after this (an open position is watched meanwhile). */
const CANDLE_FAIL_MS = 5 * 60_000;
const CANDLE_TIMEOUT_MS = 30_000;
/** The largest pool of a token at GeckoTerminal is looked up again after this. */
const MARKET_MAX_AGE_MS = 7 * 86_400_000;
/** Pools with less liquidity give candles that are mostly noise (and swaps that cost too much). */
const TRADER_MIN_POOL_USD = 25_000;
/** Hyperliquid's coin is the token only if its price is this close to the app's (a token may just share the name). */
const SAME_COIN_RATIO = 0.15;
/** A trade with real money smaller than this (dollars) runs on paper. */
const TRADER_MIN_TRADE_USD = 10;
/** A price that cannot be read yet is asked for again after this. */
const NO_PRICE_RETRY_MS = 30_000;
/** Points of the book's curve kept for the card. */
const CURVE_POINTS = 120;
const DAY_MS = 86_400_000;
/** Between the coins' candle requests of the portfolio trader (Hyperliquid's limits). */
const CANDLE_PAUSE_MS = 250;
/**
 * Between its large requests (the review's years of days): Hyperliquid weighs a request of 1300 daily candles about
 * 40 of the 1200 an address may use a minute, so 37 coins at once ran into "429" on 19.12.2026; one every 2,5 s stays
 * below it. After a 429 it waits this long and asks once more.
 */
const CANDLE_LARGE_PAUSE_MS = 2_500;
const CANDLE_LIMIT_WAIT_MS = 15_000;
/** The page shows the portfolio traders' free money up to this old; after a failure it asks again this much later. */
const RESERVE_SHOWN_MS = 60_000;
const RESERVE_RETRY_MS = 15_000;
/** The portfolio trader's stored daily closes. */
const PORTFOLIO_CANDLES_KEY = 'portfolio-1d';
/** The learning traders by the market cycle: what they share, and Bitcoin's daily closes. */
const CYCLE_KEY = 'zyklus-wissen';
const CYCLE_BTC_KEY = 'zyklus-btc';
/** Large coins with a long history: the bots learn on from them, and try the remedies for their mistakes on them. */
export const CYCLE_COINS: readonly string[] = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'LINK', 'AVAX', 'AAVE', 'LTC', 'DOGE', 'UNI', 'ADA'];
const CYCLE_MIN_COINS = 8;
const CYCLE_ROUND_MS = 7 * 86_400_000;
const CYCLE_RETRY_MS = 6 * 3_600_000;

interface SharedCycle {
  knowledge: Knowledge;
  remedies: CycleInput['remedies'];
  /** When the last round over the coins worked out, and when one was tried last. */
  at: number;
  triedAt: number;
}
export { PORTFOLIO_MIN_TRADE_USD };
/** A bridge for the portfolio trader is given this long to arrive before it brings more. */
const BRIDGE_WAIT_MS = 20 * 60_000;
/** How often the portfolio trader values its coins (the kill switch) when the rule wants nothing. */
const PORTFOLIO_LOOK_MS = 5 * 60_000;
/** The portfolio trader parks its free money only in vaults this large (dollars, TVL) that ask for no waiting time. */
const PORTFOLIO_CASH_MIN_TVL = 5_000_000;
/**
 * It parks from this many dollars (50 before 1.32.0), and only if a month's interest pays the gas of putting in and
 * taking out 3 times.
 */
export const PORTFOLIO_CASH_MIN_USD = 10;
/** Interest the review counts on the free money before a vault is known (percent a year). */
const PORTFOLIO_CASH_ASSUMED_APY = 4;
/** Without a vault that fits (or with dear gas) it looks again after this long. */
const PORTFOLIO_PARK_LOOK_MS = 6 * 3_600_000;
const YEAR_MS = 365 * 24 * 3_600_000;
/** A vault that does not pay out now is asked again after this. */
const PARK_RETRY_MS = 15 * 60_000;
/** Into Jupiter Lend and back: two swaps on Solana (dollars, rather too much). */
const SOLANA_PARK_GAS_USD = 0.02;

/** "in 12 Wochen": how long waiting money lasts. */
export const daysText = (days: number): string => (days < 14 ? `${Math.max(1, Math.round(days))} ${Math.round(days) <= 1 ? 'Tag' : 'Tagen'}` : days < 70 ? `${Math.round(days / 7)} Wochen` : `${Math.round(days / 30.4)} Monaten`);

/** What the form shows about waiting money before it is switched on. */
export interface ParkPreview {
  name: string;
  protocol: string;
  apy: number;
  tvlUsd: number;
  symbol: string;
  /** Whole tokens that would go in now, and what lies in the wallet. */
  amount: number;
  loose: number;
  forecast: ParkForecast;
}
const PORTFOLIO_PAPER_LOOK_MS = 30 * 60_000;
/** A coin it cannot buy now (no stablecoin, no gas): it looks again after this. */
const PORTFOLIO_BLOCKED_MS = 15 * 60_000;
/** The review of the rule is worked out again after this (a month of new days). */
const PORTFOLIO_REVIEW_MS = 30 * DAY_MS;
/** A coin the wallet holds less of than the book counts as gone only when it is still short this much later. */
const PORTFOLIO_SHORT_MS = 60_000;

/** Why a position of the learning trader was closed, for its history. */
const EXIT_TEXTS: Record<string, string> = {
  stop: 'Stopp',
  trail: 'Trailing-Stopp',
  target: 'Ziel erreicht',
  signal: 'Ausstiegssignal',
  market: 'Bitcoin-Zyklus gekippt',
  time: 'Zeitlimit',
  reset: 'Lernstand fehlte',
};

export interface BotRunnerHooks {
  settings: AppSettings;
  /** What worked with real money already (src/app/unproven.ts). */
  proven?: Proven;
  contracts: ContractSettings;
  storage: KeyValueStorage;
  log: LogBuffer;
  wallet: WalletHome;
  trader: Trader;
  /** What was traded in a pool in the 24 hours up to now (DexScreener); undefined where nobody says. */
  liveTrading?(chainId: string, address: string | undefined): Promise<LiveTrading | undefined>;
  vaults: VaultTrader;
  vaultBook: VaultBook;
  poolDetails: PoolDetailsClient;
  history: WalletHistory;
  requester?: Requester;
  /** Pause between the portfolio trader's large candle requests (ms; tests set 0): Hyperliquid's limits. */
  candlePauseMs?: number;
  /** Pause (ms) after "too many requests" (tests: shorter). */
  busyPauseMs?: number;
  /** Relay, for the portfolio trader's stablecoins to another chain. */
  bridge?: BotBridge;
  /** The Solana positions, for their protection. */
  solana?: BotSolana;
  /** The Solana wallet, for savings plans and price orders there. */
  solanaWallet?: SolanaBotWallet;
  /** Vaults of the vault finder (DefiLlama). */
  finder(): PoolFinderState;
  /** Reads the finder's list again if it is older than this. */
  refreshFinder(maxAgeMs: number): void;
  /** A message on the phone (and on Telegram, if set up). */
  notify(title: string, text: string): void;
  saveSettings(): void;
  /** A bot's state changed: the open app draws it again. */
  changed(): void;
  /** A bot sent a transaction (or an order): the wallet reads its balances again. */
  walletMoved?(): void;
}

/** What the protection of a position needs of the Solana positions (src/app/solana-positions.ts). */
export type BotSolana = Pick<
  SolanaPositions,
  'list' | 'endedList' | 'view' | 'result' | 'guardLook' | 'requestExit' | 'exitPending' | 'holdRebalance' | 'look' | 'moving' | 'findPool' | 'lookAtMove' | 'priceDoubt' | 'requestMove' | 'askUnchecked'
>;

/** What the portfolio trader needs of the bridge (src/app/bridge.ts). */
export interface BotBridge {
  /** Asked before a bot sends money on its own: throws (nobody answered) while Relay has one of the chains, or many, switched off. */
  checkCalm(fromChainId: string, toChainId: string): Promise<void>;
  prepare(input: BridgeInput): Promise<BridgePlan>;
  /** `out`: each version of the deposit, before it goes out. */
  execute(plan: BridgePlan, progress: (text: string) => void, out?: (deposit: { hash: string }) => void): Promise<{ depositHash: string }>;
  /** Relay itself: a quote without the wallet's balance (the pool switcher asks before it closes) and the state of a transfer. */
  relay?: {
    quote(request: BridgeRequest): Promise<BridgeQuote>;
    status(quote: Pick<BridgeQuote, 'statusPath' | 'requestId'>): Promise<BridgeStatus>;
  };
}

/** How one step of a bot runs. */
interface StepContext {
  /** The mode it acts in: the bot's own, or "auto" when the user confirms a proposal. */
  mode: BotSettings['mode'];
  /** "Jetzt prüfen" or a confirmation: the schedule does not count. */
  force: boolean;
  /** The user confirmed the proposal (mode "ask"). */
  confirmed?: boolean;
  /** What was confirmed only moves waiting money into its vault or back. */
  park?: boolean;
  progress?: Progress;
}

/** What a bot would do: worked out with the prices of now, sent by `run`. */
/** Watches one transaction for the bot's record in flight. Called before anything goes out: no hash then means that at most an approval did. */
const keepTx = (keep: KeepSigned, more: Pick<BotInFlight, 'parked' | 'claimed' | 'out'> = {}, first?: () => void): TxWatch => {
  // (the second transaction of an action, out of one vault and into another, starts a record of its own)
  keep({
    tx: (kept) => {
      kept.last = [];
      kept.nonce = undefined;
    },
    ...more,
  });
  return {
    signed: (hash, nonce) => {
      first?.();
      keep({ tx: (kept) => Object.assign(kept, { last: [...kept.last, hash], nonce }) });
    },
    refused: (hash) => keep({ tx: (kept) => void (kept.last = kept.last.filter((each) => each !== hash)) }),
  };
};

/** The transactions of a swap, kept before each goes out. */
type KeptSwap = Pick<NonNullable<BotInFlight['swap']>, 'first' | 'last' | 'nonce'>;
const HALF_TEXT = 'Der erste von zwei Schritten ist durch, der zweite nicht. Der Token dazwischen liegt im Wallet; tausche ihn im Reiter Swap weiter.';

/** Keeps what a swap's transactions are before they go out, so that a bot whose app ended knows what became of them. */
type KeepSigned = (swap: (SolanaSigned & { amountIn: bigint }) | { plan: SwapPlan; change?: (hashes: KeptSwap) => void } | ({ tx: (kept: NonNullable<BotInFlight['tx']>) => void } & Pick<BotInFlight, 'parked' | 'claimed' | 'out'>)) => void;

interface BotPlan {
  chainId: string;
  /** "50 USDC → WETH kaufen". */
  title: string;
  /** Details for the proposal. */
  lines: string[];
  /** Value in dollars, if known. */
  usd?: number;
  /** The value counts for the limits (a claim of rewards does not: it only brings money in). */
  limited: boolean;
  /** Protects the wallet (a stop-loss): it runs even when gas is above the chain's limit. */
  urgent?: boolean;
  /** Buys the gas coin: it may run while the open rebalances of the chain wait for exactly that. */
  buysGas?: boolean;
  run(progress: Progress, signed: KeepSigned): Promise<{ text: string; usd?: number; hash?: string }>;
  /** After it ran (or was only worked out in the mode "test"): the bot's schedule and counters move on. */
  after?(outcome: 'done' | 'tested'): void;
  /** A part of a basket: its token (kept with the action under way); one message at the end tells of all parts. */
  part?: string;
  /** It sells what a savings plan bought (`part`: the token). */
  sale?: boolean;
  /** Waiting money of a savings plan or a price order goes into its vault, or comes out for a buy (then only the log tells). */
  park?: 'in' | 'out';
}

/** A part of a portfolio trader's free money in the wallet: a stablecoin on a chain. */
interface ReservePart {
  chainId: string;
  meta: TokenMeta;
  amount: bigint;
}

/** A portfolio trader's free money in the wallet (`workOutReserve`): where it lies, and what is missing. */
interface BotReserve {
  parts: Map<string, ReservePart>;
  /** Dollars it keeps outside coins and its vault, and what of it the wallet lacks. */
  wantedUsd: number;
  missingUsd: number;
}

/** For the card: what lies in the wallet for a portfolio trader. */
export interface PortfolioWalletView {
  at: number;
  parts: { chainId: string; address: string; symbol: string; amount: number }[];
  wantedUsd: number;
  missingUsd: number;
}

/** "8453:0xabc…" (lower case): a stablecoin of the portfolio trader's free money. */
export function spotKey(chainId: string, token: string): string {
  return `${chainId}:${token.toLowerCase()}`;
}

interface TokenMeta {
  token: BotToken;
  /** Contract (the wrapped coin's address is not used for the gas coin). */
  address?: string;
  symbol: string;
  decimals: number;
  /** Solana's scaled tokens (xStocks): shown amount = amount × this; prices are per shown token. */
  multiplier?: number;
}

/** A swap of a savings plan or a price order, worked out: on an EVM chain over the trader, on Solana over its wallet. */
interface BotSwap {
  amountIn: bigint;
  /** What the swap would bring now. */
  quoteOut: bigint;
  lines: string[];
  run(progress: Progress, signed: KeepSigned): Promise<{ text: string; hash: string; received: bigint }>;
}

/** One token of a savings plan's sale, for its form. */
export interface SaleOffer {
  token: BotToken;
  /** Whole tokens that would be sold; `short`: less than the plan bought, the rest is no longer free in the wallet. */
  amount: number;
  short?: boolean;
  probe?: BuyProbe;
  /** What the sale brings above what this much of it cost (dollars). */
  gainUsd?: number;
  error?: string;
}

/** What a buy of a savings plan or a price order would cost now, for its form: nothing is sent. */
export interface BuyProbe {
  /** What is paid, as wallets show it; `capped`: less than was asked for, the bot's limit for one action. */
  paid: number;
  symbolIn: string;
  capped: boolean;
  /** What comes in, as wallets show it. */
  out: number;
  symbolOut: string;
  /** Dollars paid and got, as far as both prices are known. */
  paidUsd?: number;
  gotUsd?: number;
  /** Without both prices: the share the amount brings less than a small one would (above `maxLossPercent` the bot refuses). */
  impact?: number;
  /** Without both prices, and what the size costs could not be measured either: the bot refuses. */
  unmeasured?: SwapPlan['unmeasured'];
  /** The token's price does not fit the pool: nobody can tell what the buy loses. */
  doubtful: boolean;
  /** What the gas costs, in dollars. */
  gasUsd?: number;
  /** The bot buys only where a swap loses at most this much of the value (percent). */
  maxLossPercent: number;
  /** The gas alone would keep the savings plan from buying. */
  gasTooHigh: boolean;
  /** "Uniswap V4 0,05 %". */
  way: string;
  /** A Uniswap V4 pool of the way has a hook. */
  hook?: HookFee;
  /** What the token keeps of every transfer, in hundredths of a percent (Solana). */
  transferFeeBps?: number;
  /** What comes on top, once or too small to count. */
  note?: string;
}

export function botStateKey(id: string): string {
  return `bot/${id}`;
}

/** What the learning trader learnt (src/trading/learner.ts), kept apart from its state: it is larger. */
export function learnerKey(id: string): string {
  return `botlearn/${id}`;
}

/** The learning trader's candles (it adds the new ones at each candle). */
export function candlesKey(id: string): string {
  return `botcandles/${id}`;
}

export class BotRunner {
  private busy = false;
  /** Bots the last pass did not reach within its time (they go first in the next one). */
  private leftOut = new Set<string>();
  private readonly states = new Map<string, BotState>();
  /** Who kept silent as a price was missing last ("chain:address", noPrice). */
  private readonly unpriced = new Map<string, unknown>();
  /** The portfolio traders' free money in the wallet (`workOutReserve`), until the next pass or transaction. */
  private reserve?: Promise<Map<string, BotReserve>>;
  /** The last one worked out, for the cards and the wallet (they draw without waiting). */
  private reserveShown?: { at: number; data: Map<string, BotReserve> };
  /** Counts what makes a reading on its way old: money moved, a bot changed. */
  private reserveTurn = 0;
  /** When working it out for the page failed last. */
  private reserveFailedAt?: number;
  private reserveLoading = false;
  private readonly learners = new Map<string, LearnerState | null>();
  /** What the learning traders by the market cycle share (kept in the storage). */
  private cycle?: SharedCycle;
  /** Plans that started to run (sent something): a failure after it is no longer a coin that could not be tried. */
  private planRuns = 0;
  /** Raised at every change of a bot or its state (the page's redraw). */
  version = 0;

  constructor(private readonly hooks: BotRunnerHooks) {}

  // ---------------------------------------------------------------- the bots and their state

  list(): BotSettings[] {
    return this.hooks.settings.bots ?? [];
  }

  find(id: string): BotSettings | undefined {
    return this.list().find((bot) => bot.id === id);
  }

  get halted(): boolean {
    return Boolean(this.hooks.settings.botsHalted);
  }

  /** A pass (or a confirmation) runs now. */
  get running(): boolean {
    return this.busy;
  }

  state(id: string): BotState {
    let state = this.states.get(id);
    if (!state) {
      const text = this.hooks.storage.get(botStateKey(id));
      state = parseState(text) ?? this.lostState(id, text!);
      this.states.set(id, state);
    }
    return state;
  }

  /**
   * A bot whose saved state cannot be read has forgotten what it bought and what it holds: starting over could buy
   * again. So it goes off and says why; the unreadable text stays for a look later.
   */
  private lostState(id: string, text: string): BotState {
    const why = 'Der gespeicherte Stand dieses Bots war nicht lesbar. Damit er nichts doppelt kauft, ist er ausgeschaltet. Sieh im Verlauf nach, was er schon getan hat, bevor du ihn wieder einschaltest: Er beginnt dann von vorn.';
    const state = { ...emptyState(), note: why, history: [{ at: Date.now(), test: false, ok: false, text: why }] };
    this.hooks.storage.set(`${botStateKey(id)}-defekt`, text);
    this.states.set(id, state);
    const bot = this.find(id);
    if (bot) {
      this.saveState(id, state);
      if (bot.enabled) {
        bot.enabled = false;
        this.hooks.saveSettings();
        this.tell(bot, why);
      }
    }
    return state;
  }

  /** Proposals of the mode "ask" that wait for the user. */
  proposals(now = Date.now()): { bot: BotSettings; state: BotState }[] {
    return this.list()
      .map((bot) => ({ bot, state: this.state(bot.id) }))
      .filter(({ bot, state }) => bot.enabled && state.pending && state.pending.expiresAt > now);
  }

  /** Adds a bot (checked); it starts at the next pass. */
  add(bot: BotSettings): void {
    checkBot(bot);
    const bots = this.list();
    if (bots.some((other) => other.id === bot.id)) throw new BotSettingsError('Diesen Bot gibt es schon.');
    this.hooks.settings.bots = [...bots, bot];
    this.states.delete(bot.id);
    this.hooks.storage.remove(botStateKey(bot.id));
    this.hooks.storage.remove(`${botStateKey(bot.id)}-defekt`);
    this.forgetLearner(bot.id);
    // a savings plan with a chosen first buy waits for it
    if (bot.kind === 'dca' && bot.startAt !== undefined && bot.startAt > Date.now()) {
      const state = this.state(bot.id);
      state.nextAt = bot.startAt;
      this.saveState(bot.id, state);
    }
    this.hooks.saveSettings();
    this.log(bot, 'info', `angelegt (${modeText(bot)}).`);
    this.forgetReserve();
    this.touch();
  }

  /** Saves changed settings of a bot. A price order starts anew (it fired, or the user changed its price). */
  update(bot: BotSettings): void {
    checkBot(bot);
    const bots = this.list();
    const index = bots.findIndex((other) => other.id === bot.id);
    if (index < 0) throw new BotSettingsError('Diesen Bot gibt es nicht mehr.');
    const before = bots[index]!;
    const state = this.state(bot.id);
    // the learning trader starts over with another market; what it bought with real money is sold first
    const newMarket =
      bot.kind === 'trader' &&
      (before.kind !== 'trader' || bot.chainId !== before.chainId || bot.token !== before.token || bot.quote !== before.quote || bot.timeframe !== before.timeframe || (bot.method === 'cycle') !== (before.method === 'cycle'));
    if (newMarket && state.holding) {
      throw new BotSettingsError('Der Bot hält noch Token aus einem Trade mit echtem Geld. Chain, Token und Kerzen lassen sich ändern, sobald er verkauft hat.');
    }
    if ((bot.kind === 'dca' || bot.kind === 'order') && (before.kind === 'dca' || before.kind === 'order')) {
      if (state.vault && (bot.chainId !== before.chainId || payToken(bot).toLowerCase() !== payToken(before).toLowerCase())) {
        throw new BotSettingsError(`In ${state.vault.name} liegt noch Geld dieses Bots. Schalte auf seiner Seite zuerst „Geld arbeitet bis zum Kauf“ aus: dann kommt es zurück, und Chain und Token lassen sich ändern.`);
      }
      // looked at anew: another amount, the switch
      state.parkLookAt = undefined;
      state.parkLoose = undefined;
      state.parkNote = undefined;
    }
    this.hooks.settings.bots = bots.map((other, at) => (at === index ? bot : other));
    state.pending = undefined;
    state.failures = 0;
    state.retryAt = undefined;
    state.lastError = undefined;
    state.told = undefined;
    if (bot.kind === 'order' || bot.kind === 'guard') {
      // a loss counted from when it was set goes on, also with another limit or mode (after it fired it starts anew)
      const goesOn = !state.done && bot.kind === 'guard' && before.kind === 'guard' && bot.trigger === 'loss' && before.trigger === 'loss' && bot.lossFrom === before.lossFrom && bot.slotId === before.slotId;
      if (!goesOn) state.lossBase = undefined;
      state.done = undefined;
      state.lostAt = undefined;
      state.orderLeft = undefined;
      state.orderTotal = undefined;
      state.armedAt = undefined;
      state.peakUsd = undefined;
    }
    if (bot.chainId !== before.chainId || (bot.kind === 'yield' && before.kind === 'yield' && bot.token !== before.token)) state.vault = undefined;
    if (bot.kind === 'trader') {
      if (state.trade?.action === 'enter') state.trade = undefined;
      if (newMarket) {
        this.forgetLearner(bot.id);
        state.market = undefined;
        state.curve = undefined;
        state.nextAt = undefined;
        state.watchPrice = undefined;
        state.trade = undefined;
      } else {
        // saving again starts the real money after the kill switch
        const learner = this.learner(bot.id);
        if (learner?.halted) {
          learner.halted = undefined;
          this.saveLearner(bot.id, learner);
        }
      }
      // a new budget is the bot's capital from now on (also while a trade is open)
      if (before.kind === 'trader' && bot.budgetUsd !== before.budgetUsd) {
        const capital = traderCapital(before, state).capital;
        state.capitalUsd = bot.budgetUsd;
        state.budgetSetUsd = bot.budgetUsd;
        note(state, { at: Date.now(), test: false, ok: true, text: `Budget zugewiesen: ${dollarText(bot.budgetUsd)} (Kapital vorher ${dollarText(capital)}).`, chainId: bot.chainId });
      }
    }
    if (bot.kind === 'portfolio') {
      this.portfolioChanged(bot, before, state);
      // saving again allows real money after the kill switch
      const book = state.portfolio;
      if (book?.halted) {
        book.halted = undefined;
        book.peakUsd = undefined;
      }
    }
    // a new schedule starts now
    if (bot.kind === 'harvest' && JSON.stringify(bot) !== JSON.stringify(before)) state.nextAt = undefined;
    // a savings plan keeps its turn (the new interval counts from it) unless the user chose another time to the minute
    if (bot.kind === 'dca' && before.kind === 'dca') {
      if (bot.startAt !== undefined && bot.startAt !== before.startAt && bot.startAt > Date.now()) {
        state.nextAt = bot.startAt;
        state.remindedFor = undefined;
      }
      // what a buy takes may have changed: the money is read again at the next look
      state.funds = undefined;
      // a buy under way ends with the basket it belongs to (what was bought stays booked)
      if (bot.chainId !== before.chainId || bot.tokenIn !== before.tokenIn || JSON.stringify(bot.basket) !== JSON.stringify(before.basket)) state.run = undefined;
      if (bot.chainId !== before.chainId) state.sale = undefined;
      movePlanBook(bot, before, state);
    }
    this.saveState(bot.id, state);
    this.hooks.saveSettings();
    this.log(bot, 'info', `geändert (${modeText(bot)}).`);
    this.forgetReserve();
    this.touch();
  }

  remove(id: string): void {
    const bot = this.find(id);
    if (!bot) return;
    this.hooks.settings.bots = this.list().filter((other) => other.id !== id);
    this.states.delete(id);
    this.hooks.storage.remove(botStateKey(id));
    this.hooks.storage.remove(`${botStateKey(id)}-defekt`);
    this.forgetLearner(id);
    this.hooks.saveSettings();
    this.log(bot, 'info', 'gelöscht.');
    this.forgetReserve();
    this.touch();
  }

  setEnabled(id: string, enabled: boolean): void {
    const bot = this.find(id);
    if (!bot || bot.enabled === enabled) return;
    bot.enabled = enabled;
    const state = this.state(id);
    if (enabled) {
      state.failures = 0;
      state.retryAt = undefined;
      state.lastError = undefined;
      // "Keine Verbindung (seit …)" of the time before it was off says nothing about now
      if (state.offlineSince !== undefined) state.note = undefined;
      state.offlineSince = undefined;
      state.offlineTries = undefined;
      state.offlineTold = undefined;
    } else state.pending = undefined;
    this.saveState(id, state);
    this.hooks.saveSettings();
    this.log(bot, 'info', enabled ? 'eingeschaltet.' : 'ausgeschaltet.');
    this.forgetReserve();
    this.touch();
  }

  /** Emergency stop of all bots (and its end). Open proposals are dropped. */
  setHalted(halted: boolean): void {
    if (this.halted === halted) return;
    this.hooks.settings.botsHalted = halted;
    if (halted) {
      for (const bot of this.list()) {
        const state = this.state(bot.id);
        if (state.pending) {
          state.pending = undefined;
          this.saveState(bot.id, state);
        }
      }
    }
    this.hooks.saveSettings();
    this.hooks.log.push('meldung', undefined, halted ? 'Bots: Not-Aus. Kein Bot handelt mehr, bis du sie wieder einschaltest.' : 'Bots: wieder an.');
    this.hooks.log.flush();
    this.touch();
  }

  /** Everything (the wallet leaves the app). */
  clearAll(): void {
    for (const bot of this.list()) {
      this.hooks.storage.remove(botStateKey(bot.id));
      this.hooks.storage.remove(`${botStateKey(bot.id)}-defekt`);
      this.forgetLearner(bot.id);
    }
    this.states.clear();
    this.hooks.settings.bots = [];
    this.hooks.settings.botsHalted = false;
    this.hooks.saveSettings();
    this.touch();
  }

  // ---------------------------------------------------------------- passes

  /**
   * One pass over the bots that are on (after each pass of the position bots). Returns the seconds until a bot
   * wants to look again, if that is sooner than the usual interval.
   */
  async run(): Promise<number | undefined> {
    if (this.busy || this.halted) return undefined;
    // (a sale the user asked for goes on also when the savings plan is switched off)
    const enabled = this.list().filter((bot) => this.active(bot));
    if (!enabled.length || !this.engineOrUndefined()) return undefined;
    // the bots a pass left out for its time go first in the next one (else the last ones of a long list never ran)
    const late = this.leftOut;
    const bots = [...enabled.filter((bot) => late.has(bot.id)), ...enabled.filter((bot) => !late.has(bot.id))];
    this.leftOut = new Set();
    this.busy = true;
    const started = Date.now();
    const { version } = this;
    try {
      for (const [index, bot] of bots.entries()) {
        // stopped or changed meanwhile (the user acts while a pass runs)
        if (this.halted || !this.active(bot) || !this.list().includes(bot)) continue;
        if (Date.now() - started > RUN_BUDGET_MS) {
          for (const rest of bots.slice(index)) this.leftOut.add(rest.id);
          break;
        }
        await this.runBot(bot, { mode: bot.mode, force: false });
      }
    } finally {
      this.busy = false;
      this.hooks.log.flush();
      // (a pass that changed nothing on the bots' pages draws nothing)
      if (this.version !== version) this.touch();
    }
    return this.wanted(Date.now());
  }

  /** On, or switched off with a sale of its savings still under way. */
  private active(bot: BotSettings): boolean {
    return bot.enabled || (bot.kind === 'dca' && this.state(bot.id).sale !== undefined);
  }

  /** "Jetzt prüfen": the bot runs now, whatever its schedule says. */
  async checkNow(id: string): Promise<void> {
    if (!this.find(id)) return;
    await this.waitIdle();
    // with its settings of now: they may have changed while a pass ran
    const bot = this.find(id);
    if (!bot) return;
    if (this.halted) throw new BotError('Der Not-Aus ist an.');
    this.busy = true;
    try {
      const state = this.state(id);
      state.retryAt = undefined;
      await this.runBot(bot, { mode: bot.mode, force: true });
    } finally {
      this.busy = false;
      this.hooks.log.flush();
      this.touch();
    }
  }

  /**
   * The user confirmed a proposal: the bot works it out again with the prices of now and sends it (as in the mode
   * "auto", within its limits). Returns what it did; throws if it cannot.
   */
  async confirm(id: string, progress: Progress): Promise<string> {
    const bot = this.find(id);
    const state = bot ? this.state(id) : undefined;
    if (!bot || !state?.pending) throw new BotError('Der Vorschlag ist nicht mehr offen.');
    await this.waitIdle();
    if (!state.pending) throw new BotError('Der Vorschlag ist nicht mehr offen.');
    if (this.halted) throw new BotError('Der Not-Aus ist an.');
    this.busy = true;
    const before = state.history[0];
    const { park } = state.pending;
    try {
      state.pending = undefined;
      state.retryAt = undefined;
      this.reserve = undefined;
      try {
        await this.step(bot, state, Date.now(), { mode: 'auto', force: true, confirmed: true, ...(park ? { park } : {}), progress });
      } catch (error) {
        if (error instanceof BotSkip) throw new BotError(error.message);
        await this.wentWrong(bot, state, error, Date.now());
        throw error;
      }
      state.failures = 0;
      state.lastError = undefined;
      const done = state.history[0];
      if (!done || done === before || !done.ok) throw new BotError(state.note ?? 'Gerade gibt es nichts zu tun.');
      return done.text;
    } finally {
      this.saveState(id, state);
      this.busy = false;
      this.hooks.log.flush();
      this.touch();
    }
  }

  /**
   * The user closes all positions of a perps trader with real money at once (before deleting it, or to get out): as
   * the kill switch does, one order after another, and the bot takes no real money until it is allowed again on its
   * card. Closing protects, so it runs also with the global kill switch on and without a proposal. Returns what it did.
   */
  async closePerps(id: string, progress: Progress): Promise<string> {
    const bot = this.find(id);
    if (!bot || bot.kind !== 'portfolio' || bot.venue !== 'perps') throw new BotSettingsError('Diesen Bot gibt es nicht mehr.');
    const state = this.state(id);
    const book = state.portfolio;
    if (!book || book.paper || !Object.keys(book.perps ?? {}).length) throw new BotError('Der Bot hält gerade keine Position mit echtem Geld.');
    await this.waitIdle();
    this.busy = true;
    try {
      if (!book.halted) {
        book.halted = 'Von dir ausgelöst: Der Bot schließt alle Positionen und nimmt kein echtes Geld mehr, bis du es auf seiner Seite wieder erlaubst.';
        note(state, { at: Date.now(), test: false, ok: true, text: 'Alle Positionen schließen (von dir ausgelöst).', chainId: HYPERCORE_ID });
      }
      state.pending = undefined;
      for (let round = 0; round < 3 * bot.coins.length + 3 && Object.keys(book.perps ?? {}).length; round++) {
        state.retryAt = undefined;
        try {
          await this.stepPortfolioPerps(bot, state, Date.now(), { mode: 'auto', force: true, confirmed: true, progress });
        } catch (error) {
          if (error instanceof BotSkip) break;
          await this.wentWrong(bot, state, error, Date.now());
          throw error;
        }
      }
      const left = Object.keys(book.perps ?? {});
      if (left.length) throw new BotError(`Noch offen: ${left.join(', ')}. ${state.note ?? ''} Der Bot versucht es beim nächsten Blick wieder.`.trim());
      state.failures = 0;
      state.lastError = undefined;
      state.note = portfolioNote(bot, book, Date.now(), state.nextAt);
      return 'Alle Positionen geschlossen. Der Bot nimmt kein echtes Geld mehr, bis du es auf seiner Seite wieder erlaubst.';
    } finally {
      this.saveState(id, state);
      this.busy = false;
      this.hooks.log.flush();
      this.touch();
    }
  }

  /** An order with real money went through: what the page calls untried until then is not any more. */
  private noteProven(id: string, state: BotState): void {
    const { proven } = this.hooks;
    const last = state.history[0];
    if (!proven || !last?.ok || last.test || last.paper || !last.usd) return;
    const bot = this.find(id);
    if (bot?.kind === 'carry') proven.mark('carry');
    else if (bot?.kind === 'portfolio' && bot.venue === 'perps') proven.mark('perps');
    else if (bot?.chainId === SOLANA_RELAY_ID && /\(Händler/.test(last.text)) proven.mark('traders');
  }

  /** Waits (up to a minute) for a pass of the bots that runs now to end. */
  private async waitIdle(): Promise<void> {
    const until = Date.now() + 60_000;
    while (this.busy) {
      if (Date.now() > until) throw new BotError('Die Bots laufen gerade. Gleich noch einmal versuchen.');
      await sleep(500);
    }
  }

  /** The user dropped a proposal: the bot waits for its next turn. */
  dismiss(id: string): void {
    const bot = this.find(id);
    const state = bot ? this.state(id) : undefined;
    if (!bot || !state?.pending) return;
    const { title, park } = state.pending;
    state.pending = undefined;
    // (waiting money that stays in the wallet costs no buy its turn)
    if (!park) this.missed(bot, state, Date.now());
    recordAction(state, { at: Date.now(), test: false, ok: false, text: `Vorschlag verworfen: ${title}` });
    this.saveState(id, state);
    this.touch();
  }

  /** Seconds until the first bot that is on wants to look again (at least 15). */
  wanted(now: number): number | undefined {
    if (this.halted) return undefined;
    let next = Infinity;
    for (const bot of this.list()) {
      if (!this.active(bot)) continue;
      const state = this.state(bot.id);
      if (state.done) continue;
      let at: number;
      if (state.pending && !state.pending.park && state.pending.expiresAt > now) at = state.pending.expiresAt;
      else if (state.retryAt !== undefined) at = state.retryAt;
      // a price order looks at every pass; one whose condition held is confirmed soon
      else if (bot.kind === 'order' || bot.kind === 'guard') at = state.armedAt !== undefined || state.orderLeft !== undefined ? now + ORDER_CHECK_MS : Infinity;
      // the learning trader watches an open position at every pass, else it waits for the next candle
      else if (bot.kind === 'trader') at = state.watchPrice || state.trade ? now + ORDER_CHECK_MS : (state.nextAt ?? now);
      // the portfolio trader makes one change of real money a pass while the rule wants more
      else if (bot.kind === 'portfolio') at = state.portfolio?.todo && !state.portfolio.paper ? now + ORDER_CHECK_MS : (state.nextAt ?? now);
      // the savings plan also looks before a buy: its reminder and the money for it
      else if (bot.kind === 'dca') at = state.run || state.sale ? now : dcaNextLook(bot, state, now);
      else at = state.nextAt ?? now;
      if (bot.kind === 'harvest' && state.toSwap?.length) at = Math.min(at, now + 60_000);
      next = Math.min(next, at);
    }
    return next === Infinity ? undefined : Math.max(15, Math.ceil((next - now) / 1000));
  }

  private async runBot(bot: BotSettings, ctx: StepContext): Promise<void> {
    // balances and books may have changed since the last bot looked
    this.reserve = undefined;
    const on = bot.enabled;
    const state = this.state(bot.id);
    // (its state could not be read: lostState has just switched it off)
    if (on && !bot.enabled) return;
    const now = Date.now();
    rollDay(state, now);
    if (state.done) return;
    if (state.pending && (!state.pending.park || state.pending.expiresAt <= now)) {
      if (state.pending.expiresAt > now) return; // waits for the user
      const { title, park } = state.pending;
      state.pending = undefined;
      recordAction(state, { at: now, test: false, ok: false, text: `Vorschlag ohne Antwort verfallen: ${title}` });
      if (!park) this.missed(bot, state, now);
      this.saveState(bot.id, state);
      return;
    }
    if (!ctx.force && state.retryAt !== undefined && state.retryAt > now) return;
    state.retryAt = undefined;
    state.lastCheckAt = now;
    try {
      await this.step(bot, state, now, ctx);
      state.failures = 0;
      state.lastError = undefined;
      this.online(bot, state);
    } catch (error) {
      if (error instanceof BotSkip) {
        // (on a holiday they stay closed in the exchange's usual hours: every half hour)
        if (error instanceof BotClosed) state.retryAt = Math.max(nextUsMarketOpen(now), now + 30 * 60_000);
        state.note = error.message;
        this.tellOnce(bot, state, error.message, now);
        this.online(bot, state);
      } else await this.wentWrong(bot, state, error, now);
    }
    this.saveState(bot.id, state);
  }

  private async step(bot: BotSettings, state: BotState, now: number, ctx: StepContext): Promise<void> {
    // an action of an earlier look that never got its result: first find out whether it went out
    if (state.inFlight && !(await this.settleInFlight(bot, state, now))) throw new BotSkip(state.note ?? 'Prüft die letzte Aktion.');
    // the portfolio trader leaves out on its own the chains the app does not know (and needs none on paper)
    const chains = bot.kind === 'gas' || bot.kind === 'harvest' ? bot.chains : bot.kind === 'portfolio' || bot.kind === 'carry' || bot.chainId === SOLANA_RELAY_ID ? [] : [bot.chainId];
    const known = knownChainIds(this.hooks.settings);
    for (const chainId of chains) if (!known.includes(chainId) && !(chainId === SOLANA_RELAY_ID && bot.kind === 'gas')) throw new BotError(`${chainLabel(chainId)} ist in der App nicht eingerichtet.`);
    switch (bot.kind) {
      case 'dca':
        return bot.chainId === SOLANA_RELAY_ID ? solanaStep(() => this.stepDca(bot, state, now, ctx)) : this.stepDca(bot, state, now, ctx);
      case 'order':
        return bot.chainId === SOLANA_RELAY_ID ? solanaStep(() => this.stepOrder(bot, state, now, ctx)) : this.stepOrder(bot, state, now, ctx);
      case 'gas':
        return this.stepGas(bot, state, now, ctx);
      case 'yield':
        return this.stepYield(bot, state, now, ctx);
      case 'harvest':
        return this.stepHarvest(bot, state, now, ctx);
      case 'guard':
        return this.stepGuard(bot, state, now, ctx);
      case 'switch':
        return this.stepSwitch(bot, state, now, ctx);
      case 'trader':
        return this.stepTrader(bot, state, now, ctx);
      case 'portfolio':
        return this.stepPortfolio(bot, state, now, ctx);
      case 'carry':
        return this.stepCarry(bot, state, now, ctx);
    }
  }

  // ---------------------------------------------------------------- savings plan

  private async stepDca(bot: DcaBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    if (state.sale) return this.sellOpen(bot, state, ctx);
    if (ctx.park) return this.parkWaiting(bot, state, now, ctx);
    if (bot.basket) return this.stepBasket(bot, state, now, ctx);
    if (!ctx.force && state.nextAt !== undefined && state.nextAt > now) {
      state.note = 'Wartet auf den nächsten Kauf (Termin darunter).';
      await this.watchDcaFunds(bot, state, now);
      await this.parkWaiting(bot, state, now, ctx);
      return;
    }
    // "Jetzt prüfen" before the planned turn is an extra run: the turn stays where it is
    const early = state.nextAt !== undefined && state.nextAt > now;
    // the schedule keeps the time of this turn, also when a proposal is confirmed later or lapses
    state.nextAt ??= now;
    const { chainId } = bot;
    const advance = () => {
      if (!early) state.nextAt = nextSchedule(state.nextAt ?? now, bot.everyHours, now);
    };
    const [inMeta, outMeta, priceIn, priceOut] = await Promise.all([
      this.meta(chainId, bot.tokenIn),
      this.meta(chainId, bot.tokenOut),
      this.usd(chainId, bot.tokenIn),
      this.usd(chainId, bot.tokenOut),
    ]);
    if (priceOut !== undefined) {
      samplePrice(state, priceOut, now);
      state.lastPrice = priceOut;
    }
    if (bot.maxPriceUsd > 0) {
      if (priceOut === undefined) throw await this.noPrice(chainId, bot.tokenOut, `Kein Kurs für ${outMeta.symbol}: die Kaufgrenze lässt sich nicht prüfen.`);
      if (priceOut > bot.maxPriceUsd) {
        advance();
        state.note = `${outMeta.symbol} kostet ${priceUsdText(priceOut)}, mehr als die Kaufgrenze ${priceUsdText(bot.maxPriceUsd)}: Kauf ausgelassen, nächster am ${exactWhenText(state.nextAt!)}.`;
        this.log(bot, 'info', state.note);
        return;
      }
    }
    const base = rawAmount(bot.amount, inMeta);
    let amount = base;
    let factor = bot.dipBoost && priceOut !== undefined ? dipFactor(priceOut, meanPrice(state, now)) : 1;
    if (factor !== 1) amount = (amount * BigInt(Math.round(factor * 100))) / 100n;
    if (priceIn !== undefined && ctx.mode !== 'test') {
      const cut = this.cutToRoom(bot, state, amount, inMeta.decimals, priceIn * (inMeta.multiplier ?? 1), now);
      if (cut === undefined) {
        advance();
        this.limitReached(bot, state, `Heute ist das Limit des Sparplans erreicht: Kauf ausgelassen, nächster am ${exactWhenText(state.nextAt!)}.`, now);
        return;
      }
      amount = cut;
    }
    const available = (await this.spendable(chainId, inMeta)) + ((await this.parkedNow(bot, state, now))?.amount ?? 0n);
    // more in a dip, but the wallet holds only the usual amount: then the usual amount (not nothing)
    const usual = state.vault ? spendsAll(base, available) : base;
    if (available < amount && factor > 1 && available >= usual) {
      this.log(bot, 'info', `Kurs unter dem Schnitt von 30 Tagen, aber für mehr reicht das ${inMeta.symbol} nicht: der normale Betrag.`);
      amount = usual;
      factor = 1;
    }
    if (state.vault) amount = spendsAll(amount, available);
    if (available < amount) {
      const turn = state.nextAt;
      advance();
      const have = shownAmount(available, inMeta);
      const need = shownAmount(amount, inMeta);
      state.funds = { at: now, symbol: inMeta.symbol, have, need, covers: dcaCovers(have, need), usd: priceIn };
      state.note = `Zu wenig ${inMeta.symbol} für den Kauf (${amountOf(available, inMeta)} von ${amountOf(amount, inMeta)}): ausgelassen, nächster am ${exactWhenText(state.nextAt!)}.`;
      this.log(bot, 'warnung', state.note);
      // told once in 12 hours (an hourly plan would else tell every hour); the warning before the buy counts
      const told = state.shortToldAt !== undefined && now - state.shortToldAt < DCA_SHORT_REPEAT_MS;
      if (!told && ctx.mode !== 'test') {
        state.shortToldFor = turn;
        state.shortToldAt = now;
        this.tell(bot, `${state.note} Fülle ${inMeta.symbol} auf ${chainLabel(chainId)} nach, damit der nächste Kauf klappt.`);
      }
      return;
    }
    // without both prices nobody can tell what a buy loses: on its own the bot waits for them, with a tap it buys
    if (ctx.mode === 'auto' && !ctx.confirmed && (priceIn === undefined || priceOut === undefined)) {
      state.retryAt = now + DCA_PRICE_RETRY_MS;
      throw new BotSkip(`Kein Kurs für ${priceOut === undefined ? outMeta.symbol : inMeta.symbol}: Automatisch kauft der Sparplan nur, wenn er prüfen kann, was der Kauf kostet. Er versucht es weiter.`);
    }
    const usdValue = priceIn !== undefined ? shownAmount(amount, inMeta) * priceIn : undefined;
    const money = await this.moneyForBuy(bot, state, amount, now, ctx);
    if (!money.go) return;
    if (money.there !== undefined) amount = spendsAll(amount, money.there);
    const plan = await this.botSwap(chainId, inMeta, outMeta, amount, bot.slippagePercent, priceIn, priceOut, BOT_KIND_NAMES.dca, () => advance(), money.probe);
    const gotUsd = priceOut !== undefined ? shownAmount(plan.quoteOut, outMeta) * priceOut : undefined;
    if (ctx.mode === 'auto' && !ctx.confirmed && (await this.priceDoubt(chainId, bot.tokenOut, usdValue, gotUsd))) {
      state.retryAt = now + DCA_PRICE_RETRY_MS;
      throw new BotSkip(`Der Kurs von ${outMeta.symbol} passt nicht zum Pool (${dollarText(usdValue!)} brächten angeblich ${dollarText(gotUsd!)}): Automatisch kauft der Sparplan nur, wenn er prüfen kann, was der Kauf kostet. Er versucht es weiter.`);
    }
    await this.weighGas(chainId, usdValue, MAX_GAS_SHARE, () => advance());
    const extra = factor > 1 ? ' (mehr: Kurs unter dem Schnitt von 30 Tagen)' : factor < 1 ? ' (weniger: Kurs über dem Schnitt von 30 Tagen)' : '';
    await this.act(bot, state, ctx, {
      chainId,
      title: `${amountOf(amount, inMeta)} ${inMeta.symbol} → ${outMeta.symbol}${extra}`,
      lines: money.line ? [money.line, ...plan.lines] : plan.lines,
      usd: usdValue,
      limited: true,
      run: async (progress, signed) => {
        const result = await plan.run(progress, signed);
        this.bookBuy(state, inMeta, outMeta, plan.amountIn, result.received, usdValue);
        return { text: result.text, usd: usdValue, hash: result.hash };
      },
      after: () => advance(),
    });
    // what is left for the next buys, for the card (and a warning a day ahead if it does not reach)
    if (ctx.mode !== 'test') state.funds = undefined;
    await this.watchDcaFunds(bot, state, Date.now()).catch(() => undefined);
  }

  /**
   * While a savings plan waits: reads now and then what the wallet holds for its next buys, reminds of a buy
   * `remindHours` before it and tells of missing money a day ahead (once a buy, at most once in 12 hours).
   */
  private async watchDcaFunds(bot: DcaBot, state: BotState, now: number): Promise<void> {
    const nextAt = state.nextAt;
    if (nextAt === undefined) return;
    const { remindAt, warnFrom } = dcaWatchTimes(bot, nextAt);
    const short = state.funds !== undefined && state.funds.covers < 1;
    const every = short ? DCA_FUNDS_LOOK_MS : DCA_FUNDS_LOOK_MS * 6;
    const stale = !state.funds || now - state.funds.at >= every || (now >= warnFrom && state.funds.at < warnFrom) || (remindAt !== undefined && now >= remindAt && state.funds.at < remindAt);
    if (stale) {
      // (the card of a basket shows its shares with the prices of now)
      if (bot.basket && state.parts) await this.basketValues(bot, state, now);
      try {
        state.funds = await this.dcaFunds(bot, state, now);
      } catch {
        // no answer: the card keeps the last numbers, the next look tries again
        if (state.funds) state.funds.at = now;
      }
    }
    const funds = state.funds;
    const notice = dcaNotice(bot, state, funds, now);
    if (notice === 'short' && funds) {
      state.shortToldFor = nextAt;
      state.shortToldAt = now;
      if (remindAt !== undefined && now >= remindAt) state.remindedFor = nextAt;
      this.tell(bot, `${dcaFundsText(bot, funds, nextAt, exactWhenText)} Fülle ${funds.symbol} auf ${chainLabel(bot.chainId)} nach.`);
    } else if (notice === 'remind') {
      state.remindedFor = nextAt;
      const tokenOut = bot.basket ? `den ${dcaTarget(bot)}` : (bot.labels?.[bot.tokenOut.toLowerCase()] ?? 'den Token');
      const amount = funds ? `${amountLabelOf(funds.need)} ${funds.symbol}` : `${amountLabel(bot.amount)} ${bot.labels?.[bot.tokenIn.toLowerCase()] ?? ''}`.trim();
      const dollars = funds?.usd !== undefined ? ` (≈ ${dollarText(funds.need * funds.usd)})` : '';
      const confirm = bot.mode === 'ask' ? ' Du bekommst dann einen Vorschlag zum Bestätigen.' : '';
      const cap = bot.maxPriceUsd > 0 && state.lastPrice !== undefined && state.lastPrice > bot.maxPriceUsd ? ` ${tokenOut} kostet gerade ${priceUsdText(state.lastPrice)}, mehr als die Kaufgrenze: so bleibt der Kauf aus.` : '';
      this.tell(bot, `Am ${exactWhenText(nextAt)} (${countdownText(nextAt, now)}) kauft der Sparplan ${tokenOut} für ${amount}${dollars}.${confirm}${cap}${funds ? ` ${dcaFundsText(bot, funds, nextAt, exactWhenText)}` : ''}`);
    } else if (remindAt !== undefined && now >= remindAt && state.remindedFor !== nextAt) {
      // the window opened without a message (test mode, missing money told just before): no reminder later on
      state.remindedFor = nextAt;
    }
  }

  /**
   * A savings plan with several tokens: at its turn the amount is cut by the shares into one swap each. Tested and
   * proposed as a whole; bought one after the other, kept across restarts (`state.run`). A part that cannot be bought
   * now does not hold up the others: a trader that is closed is waited for, a failure is tried again, then left out
   * (its money stays in the wallet). The turn itself moves on at the start, so the plan keeps its time of day.
   */
  private async stepBasket(bot: DcaBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    const { chainId } = bot;
    const basket = bot.basket!;
    const due = state.nextAt === undefined || state.nextAt <= now;
    // the next turn is here: what is still open of the last one is left out
    if (state.run && due && now - state.run.at > 60_000 && state.nextAt !== undefined && !ctx.confirmed) this.endBasket(bot, state, now, true);
    if (!state.run) {
      if (!ctx.force && !due) {
        state.note = 'Wartet auf den nächsten Kauf (Termin darunter).';
        await this.watchDcaFunds(bot, state, now);
        await this.parkWaiting(bot, state, now, ctx);
        return;
      }
      const turn = state.nextAt ?? now;
      state.nextAt ??= now;
      const advance = () => {
        if (due) state.nextAt = nextSchedule(turn, bot.everyHours, now);
      };
      const [inMeta, priceIn] = await Promise.all([this.meta(chainId, bot.tokenIn), this.usd(chainId, bot.tokenIn)]);
      let amount = rawAmount(bot.amount, inMeta);
      if (priceIn !== undefined && ctx.mode !== 'test') {
        const cut = this.cutToRoom(bot, state, amount, inMeta.decimals, priceIn * (inMeta.multiplier ?? 1), now);
        if (cut === undefined) {
          advance();
          this.limitReached(bot, state, `Heute ist das Limit des Sparplans erreicht: Kauf ausgelassen, nächster am ${exactWhenText(state.nextAt)}.`, now);
          return;
        }
        amount = cut;
      }
      const available = (await this.spendable(chainId, inMeta)) + ((await this.parkedNow(bot, state, now))?.amount ?? 0n);
      if (state.vault) amount = spendsAll(amount, available);
      if (available < amount) {
        advance();
        const have = shownAmount(available, inMeta);
        const need = shownAmount(amount, inMeta);
        state.funds = { at: now, symbol: inMeta.symbol, have, need, covers: dcaCovers(have, need), usd: priceIn };
        state.note = `Zu wenig ${inMeta.symbol} für den Kauf (${amountOf(available, inMeta)} von ${amountOf(amount, inMeta)}): ausgelassen, nächster am ${exactWhenText(state.nextAt)}.`;
        this.log(bot, 'warnung', state.note);
        const told = state.shortToldAt !== undefined && now - state.shortToldAt < DCA_SHORT_REPEAT_MS;
        if (!told && ctx.mode !== 'test') {
          state.shortToldFor = turn;
          state.shortToldAt = now;
          this.tell(bot, `${state.note} Fülle ${inMeta.symbol} auf ${chainLabel(chainId)} nach, damit der nächste Kauf klappt.`);
        }
        return;
      }
      if (ctx.mode === 'auto' && !ctx.confirmed && priceIn === undefined) {
        state.retryAt = now + DCA_PRICE_RETRY_MS;
        throw new BotSkip(`Kein Kurs für ${inMeta.symbol}: Automatisch kauft der Sparplan nur, wenn er prüfen kann, was der Kauf kostet. Er versucht es weiter.`);
      }
      const usdValue = priceIn !== undefined ? shownAmount(amount, inMeta) * priceIn : undefined;
      const shares = buyShares(basket, bot.basketHold ? await this.basketValues(bot, state, now) : undefined, usdValue);
      let amounts = splitAmount(amount, shares);
      const usdOf = (part: bigint) => (priceIn !== undefined ? shownAmount(part, inMeta) * priceIn : undefined);
      const title = `${amountOf(amount, inMeta)} ${inMeta.symbol} → ${dcaTarget(bot)}`;
      const money = await this.moneyForBuy(bot, state, amount, now, ctx);
      if (!money.go) return;
      if (money.there !== undefined && spendsAll(amount, money.there) < amount) amounts = splitAmount(money.there, shares);
      if (ctx.mode === 'test' || (ctx.mode === 'ask' && !ctx.confirmed)) {
        const lines: string[] = money.line ? [money.line] : [];
        for (const [index, part] of basket.entries()) {
          if (!(amounts[index]! > 0n)) continue;
          const pay = `${amountOf(amounts[index]!, inMeta)} ${inMeta.symbol}`;
          try {
            const meta = await this.meta(chainId, part.token);
            const priceOut = await this.usd(chainId, part.token);
            const plan = await this.patient(() => this.botSwap(chainId, inMeta, meta, amounts[index]!, bot.slippagePercent, priceIn, priceOut, BOT_KIND_NAMES.dca, undefined, money.probe));
            lines.push(`${pay} → etwa ${amountOf(plan.quoteOut, meta)} ${meta.symbol}`);
          } catch (error) {
            if (!(error instanceof BotSkip) && (await this.noConnection(bot, error))) throw error;
            lines.push(`${pay} → ${tokenLabel(bot, part.token)}: ${error instanceof BotClosed ? 'die Händler haben gerade zu, er holt es nach' : `geht gerade nicht (${errorText(error)})`}`);
          }
        }
        await this.act(bot, state, ctx, {
          chainId,
          title,
          lines,
          usd: usdValue,
          limited: true,
          run: () => Promise.reject(new BotError('Der Korb wird Token für Token gekauft.')),
          after: () => advance(),
        });
        await this.watchDcaFunds(bot, state, Date.now()).catch(() => undefined);
        return;
      }
      state.run = {
        at: now,
        ...(ctx.confirmed ? { confirmed: true } : {}),
        parts: basket.flatMap((part, index) => (amounts[index]! > 0n ? [{ token: part.token, amount: amounts[index]!.toString(), usd: usdOf(amounts[index]!), state: 'open' as const }] : [])),
      };
      advance();
      this.saveState(bot.id, state);
    }
    await this.buyBasket(bot, state, ctx);
  }

  /** Goes on with the parts of a basket that are still open; ends the buy once none is. */
  private async buyBasket(bot: DcaBot, state: BotState, ctx: StepContext): Promise<void> {
    const { chainId } = bot;
    const run = state.run!;
    const confirmed = run.confirmed || ctx.confirmed;
    // another mode meanwhile: nothing more goes out that the user did not allow
    if (bot.mode === 'test' || (bot.mode === 'ask' && !confirmed)) {
      state.run = undefined;
      return;
    }
    const started = Date.now();
    const [inMeta, priceIn] = await Promise.all([this.meta(chainId, bot.tokenIn), this.usd(chainId, bot.tokenIn)]);
    for (const part of run.parts) {
      const now = Date.now();
      if (this.halted) return;
      if (part.state !== 'open' || (part.retryAt !== undefined && part.retryAt > now && !ctx.force)) continue;
      if (now - started > BASKET_PASS_MS) {
        state.retryAt = now + ORDER_CHECK_MS;
        return;
      }
      const amount = BigInt(part.amount);
      let bought = false;
      let sending = false;
      // Jupiter answers about 60 requests a minute: a breath between two parts
      if (chainId === SOLANA_RELAY_ID && part !== run.parts[0]) await sleep(this.hooks.busyPauseMs ?? BASKET_BREATH_MS);
      try {
        // (inside: a token whose contract no longer answers holds up nothing but itself)
        const meta = await this.meta(chainId, part.token);
        const priceOut = await this.usd(chainId, part.token);
        // without both prices nobody can tell what the buy loses
        if (!confirmed && (priceOut === undefined || priceIn === undefined)) {
          const [token, { symbol }] = priceOut === undefined ? [part.token, meta] : [bot.tokenIn, inMeta];
          throw await this.noPrice(chainId, token, `Kein Kurs für ${symbol}: Automatisch kauft der Sparplan nur, wenn er prüfen kann, was der Kauf kostet.`);
        }
        const usd = priceIn !== undefined ? shownAmount(amount, inMeta) * priceIn : part.usd;
        const plan = await this.patient(() => this.botSwap(chainId, inMeta, meta, amount, bot.slippagePercent, priceIn, priceOut, BOT_KIND_NAMES.dca));
        const gotUsd = priceOut !== undefined ? shownAmount(plan.quoteOut, meta) * priceOut : undefined;
        if (!confirmed && (await this.priceDoubt(chainId, part.token, usd, gotUsd))) throw new BotError(`Der Kurs von ${meta.symbol} passt nicht zum Pool.`);
        await this.weighGas(chainId, usd, MAX_GAS_SHARE);
        sending = true;
        await this.act(bot, state, { ...ctx, mode: 'auto', ...(confirmed ? { confirmed: true } : {}) }, {
          chainId,
          title: `${amountOf(amount, inMeta)} ${inMeta.symbol} → ${meta.symbol} (Korb)`,
          lines: plan.lines,
          usd,
          limited: true,
          part: part.token,
          run: async (progress, signed) => {
            const result = await plan.run((text) => progress(`${meta.symbol}: ${text}`), signed);
            this.bookPart(state, inMeta, meta, plan.amountIn, result.received, usd, priceOut);
            part.got = shownAmount(result.received, meta);
            return { text: result.text, usd, hash: result.hash };
          },
          after: () => {
            bought = true;
            part.state = 'done';
            part.why = undefined;
          },
        });
        // not sent: a limit, the gas price or a rebalance holds the bot; it said so and set its next look
        if (!bought) return;
        this.saveState(bot.id, state);
      } catch (error) {
        // sent without a confirmation: the next look finds out what became of it
        if (state.inFlight) throw error;
        if (!(error instanceof BotSkip) && (await this.noConnection(bot, error))) throw error;
        if (error instanceof BotSkip && sending) return; // the chain is busy: later (act set the time)
        part.why = errorText(error);
        if (error instanceof BotClosed) part.retryAt = Math.max(nextUsMarketOpen(now), now + 30 * 60_000);
        // a service that wants a pause says nothing about the token: no try is counted
        else if (isBusyAnswer(error)) part.retryAt = now + 60_000;
        else {
          part.tries = (part.tries ?? 0) + 1;
          part.retryAt = now + BASKET_RETRY_MS;
          if (part.tries >= BASKET_TRIES) part.state = 'out';
        }
        this.log(bot, 'warnung', `${tokenLabel(bot, part.token)} im Korb noch nicht gekauft: ${part.why}`);
      }
    }
    this.endBasket(bot, state, Date.now(), false);
    if (!state.run) {
      state.funds = undefined;
      await this.watchDcaFunds(bot, state, Date.now()).catch(() => undefined);
    }
  }

  /** Tells what a buy of the basket brought, once nothing of it is open (`over`: what is still open is left out). */
  private endBasket(bot: DcaBot, state: BotState, now: number, over: boolean): void {
    const run = state.run!;
    const label = (part: BasketRunPart) => tokenLabel(bot, part.token);
    const open = run.parts.filter((part) => part.state === 'open');
    const done = run.parts.filter((part) => part.state === 'done');
    const bought = done.length ? `Korb gekauft: ${done.map((part) => `${part.got !== undefined ? `${amountLabelOf(part.got)} ` : ''}${label(part)}`).join(', ')}.` : 'Vom Korb ging nichts durch.';
    if (open.length && !over) {
      state.retryAt = Math.min(...open.map((part) => part.retryAt ?? now), state.nextAt ?? Infinity);
      const waits = `Noch offen: ${open.map((part) => `${label(part)} (${part.why ?? 'wartet'})`).join('; ')}. Er versucht es weiter.`;
      state.note = `${done.length ? `${bought} ` : ''}${waits}`;
      if (!run.told) this.tell(bot, state.note);
      run.told = true;
      return;
    }
    const left = run.parts.filter((part) => part.state === 'out' || (part.state === 'open' && over));
    const unknown = run.parts.filter((part) => part.state === 'unknown');
    const text = [
      bought,
      left.length ? `Ausgelassen: ${left.map((part) => `${label(part)} (${part.why ?? 'bis zum nächsten Kauf ging es nicht'})`).join('; ')}. Das Geld dafür bleibt im Wallet.` : '',
      unknown.length ? `Unklar: ${unknown.map(label).join(', ')}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    state.run = undefined;
    state.note = text;
    this.tell(bot, text);
  }

  // ---------------------------------------------------------------- selling what a savings plan bought

  /** What a sale of `percent` of everything the plan bought would bring and cost now, token by token; nothing is sent. */
  async saleOffer(id: string, percent: number, each: (part: SaleOffer) => void, stopped: () => boolean): Promise<void> {
    const bot = this.find(id);
    if (!bot || bot.kind !== 'dca') return;
    for (const [index, held] of planHoldings(bot, this.state(id)).entries()) {
      if (index && bot.chainId === SOLANA_RELAY_ID) await sleep(this.hooks.busyPauseMs ?? BASKET_BREATH_MS);
      if (stopped()) return;
      const offer: SaleOffer = { token: held.token, amount: (held.bought * percent) / 100 };
      try {
        const meta = await this.meta(bot.chainId, held.token);
        const { amount, short } = await this.saleAmount(bot, held.bought, percent, meta);
        Object.assign(offer, { amount: shownAmount(amount, meta), short });
        if (amount > 0n) offer.probe = await this.patient(() => this.probeOnce(bot.chainId, held.token, bot.tokenIn, amount, bot.slippagePercent, 0));
        // (what it cost: the share of the money that was paid for this much of it)
        if (offer.probe?.gotUsd !== undefined && held.spentUsd > 0) offer.gainUsd = offer.probe.gotUsd - held.spentUsd * Math.min(1, offer.amount / held.bought);
      } catch (error) {
        offer.error = errorText(solanaError(error));
      }
      if (stopped()) return;
      each(offer);
    }
  }

  /** The share of a token to sell in its units: never more than lies free in the wallet (`short`: it is less). */
  private async saleAmount(bot: DcaBot, bought: number, percent: number, meta: TokenMeta): Promise<{ amount: bigint; short: boolean }> {
    const wanted = toUnits((bought * percent) / 100 / (meta.multiplier ?? 1), meta.decimals);
    const free = await this.spendable(bot.chainId, meta, bot.id);
    // (what was bought is kept as a number, its last digits may be a little too high: rounded down, so that nothing of the
    // user's own goes with it; and all of it, if nothing but such a crumb would stay behind)
    const kept = wanted - wanted / 10n ** 14n;
    const crumb = percent >= 100 && free > kept && (free - kept) * 10n ** 12n <= wanted;
    return { amount: crumb || free < kept ? free : kept, short: free < wanted && Number(wanted - free) > Number(wanted) * 0.001 };
  }

  /**
   * The user sells what a savings plan bought, all of it or a share, into the token it pays with. Kept as `state.sale`,
   * so that it goes on after a restart, also when the plan is switched off. Returns what went through at once.
   */
  async sellPlan(id: string, percent: number, tokens: readonly BotToken[], progress: Progress): Promise<string> {
    await this.waitIdle();
    const bot = this.find(id);
    if (!bot || bot.kind !== 'dca') throw new BotSettingsError('Diesen Bot gibt es nicht mehr.');
    if (this.halted) throw new BotError('Der Not-Aus ist an.');
    const state = this.state(id);
    if (state.sale) throw new BotError('Es läuft schon ein Verkauf dieses Sparplans.');
    const wanted = new Set(tokens.map((token) => token.toLowerCase()));
    const held = planHoldings(bot, state).filter(({ token }) => wanted.has(token.toLowerCase()));
    const problem = saleProblem(percent, held.length);
    if (problem) throw new BotError(problem);
    this.busy = true;
    try {
      const into = await this.meta(bot.chainId, bot.tokenIn);
      const parts: PlanSale['parts'] = [];
      for (const { token, bought } of held) {
        const { amount } = await this.saleAmount(bot, bought, percent, await this.meta(bot.chainId, token));
        parts.push(amount > 0n ? { token, amount: amount.toString(), state: 'open' } : { token, amount: '0', state: 'out', why: 'liegt nicht mehr frei im Wallet' });
      }
      // what a buy under way still wants would be bought after its token was sold
      state.run = undefined;
      state.pending = undefined;
      state.retryAt = undefined;
      state.sale = { at: Date.now(), percent, into: bot.tokenIn, symbol: into.symbol, parts };
      this.saveState(id, state);
      try {
        await this.step(bot, state, Date.now(), { mode: 'auto', force: true, confirmed: true, progress });
      } catch (error) {
        if (error instanceof BotSkip) state.note = error.message;
        else if (await this.noConnection(bot, error)) this.offline(bot, state, error, Date.now());
        else throw error;
      }
      return state.note ?? 'Verkauf begonnen.';
    } finally {
      this.saveState(id, state);
      this.busy = false;
      this.hooks.log.flush();
      this.touch();
    }
  }

  /** The user gives up what a sale has not sold yet. */
  endSale(id: string): boolean {
    const bot = this.find(id);
    const state = bot ? this.state(id) : undefined;
    // (a swap on its way is booked first, as it went)
    if (!bot || bot.kind !== 'dca' || !state?.sale || state.inFlight || this.busy) return false;
    for (const part of state.sale.parts) if (part.state === 'open') Object.assign(part, { state: 'out', why: 'von dir beendet' });
    this.closeSale(bot, state);
    this.saveState(id, state);
    this.touch();
    return true;
  }

  /** Goes on with the tokens of a sale that are still open. The user confirmed it, so neither mode nor limits hold it. */
  private async sellOpen(bot: DcaBot, state: BotState, ctx: StepContext): Promise<void> {
    const { chainId } = bot;
    const sale = state.sale!;
    const started = Date.now();
    const into = await this.meta(chainId, sale.into);
    for (const part of sale.parts) {
      const now = Date.now();
      if (this.halted) return;
      if (part.state !== 'open' || (part.retryAt !== undefined && part.retryAt > now && !ctx.force)) continue;
      if (now - started > BASKET_PASS_MS) {
        state.retryAt = now + ORDER_CHECK_MS;
        state.note = saleText(sale, (token) => tokenLabel(bot, token), amountLabelOf, false);
        return;
      }
      let sold = false;
      let sending = false;
      if (chainId === SOLANA_RELAY_ID && part !== sale.parts[0]) await sleep(this.hooks.busyPauseMs ?? BASKET_BREATH_MS);
      try {
        const meta = await this.meta(chainId, part.token);
        const [price, priceInto, free] = await Promise.all([this.usd(chainId, part.token), this.usd(chainId, sale.into), this.spendable(chainId, meta, bot.id)]);
        const amount = free < BigInt(part.amount) ? free : BigInt(part.amount);
        if (!(amount > 0n)) {
          Object.assign(part, { state: 'out', why: 'liegt nicht mehr frei im Wallet' });
          continue;
        }
        const plan = await this.patient(() => this.botSwap(chainId, meta, into, amount, bot.slippagePercent, price, priceInto, BOT_KIND_NAMES.dca));
        const usd = price !== undefined ? shownAmount(amount, meta) * price : undefined;
        sending = true;
        await this.act(bot, state, { ...ctx, mode: 'auto', force: true, confirmed: true }, {
          chainId,
          title: `${amountOf(amount, meta)} ${meta.symbol} → ${into.symbol} (Verkauf)`,
          lines: plan.lines,
          usd,
          limited: false,
          part: part.token,
          sale: true,
          run: async (progress, signed) => {
            const result = await plan.run((text) => progress(`${meta.symbol}: ${text}`), signed);
            part.got = shownAmount(result.received, into);
            bookPlanSale(bot, state, part.token, shownAmount(plan.amountIn, meta), priceInto === undefined ? undefined : part.got * priceInto, sale.percent === 100, Date.now());
            return { text: result.text, usd, hash: result.hash };
          },
          after: () => {
            sold = true;
            part.state = 'done';
            part.why = undefined;
          },
        });
        if (!sold) return;
        this.saveState(bot.id, state);
      } catch (error) {
        // sent without a confirmation: the next look finds out what became of it
        if (state.inFlight) throw error;
        if (!(error instanceof BotSkip) && (await this.noConnection(bot, error))) throw error;
        if (error instanceof BotSkip && sending) return; // the chain is busy: later (act set the time)
        part.why = errorText(error);
        if (error instanceof BotClosed) part.retryAt = Math.max(nextUsMarketOpen(now), now + 30 * 60_000);
        else if (isBusyAnswer(error)) part.retryAt = now + 60_000;
        else {
          part.tries = (part.tries ?? 0) + 1;
          part.retryAt = now + BASKET_RETRY_MS;
          if (part.tries >= BASKET_TRIES) part.state = 'out';
        }
        this.log(bot, 'warnung', `${tokenLabel(bot, part.token)} noch nicht verkauft: ${part.why}`);
      }
    }
    const open = sale.parts.filter((part) => part.state === 'open');
    if (!open.length) {
      this.closeSale(bot, state);
      return;
    }
    state.retryAt = Math.min(...open.map((part) => part.retryAt ?? Date.now()));
    state.note = saleText(sale, (token) => tokenLabel(bot, token), amountLabelOf, false);
    if (!sale.told) this.tell(bot, state.note);
    sale.told = true;
  }

  private closeSale(bot: DcaBot, state: BotState): void {
    const sale = state.sale!;
    state.note = saleText(sale, (token) => tokenLabel(bot, token), amountLabelOf, true);
    // what it brought is the user's: it does not go straight into the plan's vault
    const got = sale.parts.reduce((sum, part) => sum + (part.got ?? 0), 0);
    if (got > 0 && sale.into.toLowerCase() === bot.tokenIn.toLowerCase()) state.parkKeep = (state.parkKeep ?? 0) + got;
    state.sale = undefined;
    state.retryAt = undefined;
    state.funds = undefined;
    this.tell(bot, state.note);
  }

  /** What each token of the basket that the plan bought is worth now; undefined where nobody names a price. */
  private async basketValues(bot: DcaBot, state: BotState, now: number): Promise<(number | undefined)[]> {
    return Promise.all(
      bot.basket!.map(async ({ token }) => {
        const held = state.parts?.[token.toLowerCase()];
        if (!held || !(held.bought > 0)) return 0;
        const price = await this.usd(bot.chainId, token).catch(() => undefined);
        if (price !== undefined) Object.assign(held, { price, pricedAt: now });
        return held.price === undefined ? undefined : held.bought * held.price;
      }),
    );
  }

  /** Adds a bought part to what the basket plan holds, and to its sums. */
  private bookPart(state: BotState, inMeta: TokenMeta, outMeta: TokenMeta, spent: bigint, bought: bigint, usd: number | undefined, price?: number): void {
    const parts = (state.parts ??= {});
    const held = (parts[String(outMeta.token).toLowerCase()] ??= { spent: 0, spentUsd: 0, bought: 0 });
    held.token = String(outMeta.token);
    held.spent += shownAmount(spent, inMeta);
    held.bought += shownAmount(bought, outMeta);
    held.spentUsd += usd ?? 0;
    if (price !== undefined) Object.assign(held, { price, pricedAt: Date.now() });
    state.spent = (state.spent ?? 0) + shownAmount(spent, inMeta);
    if (usd !== undefined) state.spentUsd = (state.spentUsd ?? 0) + usd;
  }

  /** Adds a buy to what the savings plan spent and bought so far. */
  private bookBuy(state: BotState, inMeta: TokenMeta, outMeta: TokenMeta, spent: bigint, bought: bigint, usd: number | undefined): void {
    state.spent = (state.spent ?? 0) + shownAmount(spent, inMeta);
    state.bought = (state.bought ?? 0) + shownAmount(bought, outMeta);
    if (usd !== undefined) state.spentUsd = (state.spentUsd ?? 0) + usd;
  }

  /** What the wallet holds for a savings plan's buys now, and what one buy takes (the factor of a dip and the limit per action). */
  private async dcaFunds(bot: DcaBot, state: BotState, now: number): Promise<DcaFunds> {
    const [inMeta, priceIn, priceOut] = await Promise.all([this.meta(bot.chainId, bot.tokenIn), this.usd(bot.chainId, bot.tokenIn), this.usd(bot.chainId, bot.tokenOut)]);
    const available = await this.spendable(bot.chainId, inMeta);
    let need = Number(storedAmount(bot.amount)) || 0;
    // a buy in a dip takes more when there is more, else the usual amount: only less above the mean counts here
    if (bot.dipBoost && priceOut !== undefined) need *= Math.min(1, dipFactor(priceOut, meanPrice(state, now)));
    if (priceIn !== undefined && priceIn > 0 && bot.mode !== 'test') need = Math.min(need, bot.maxTradeUsd / priceIn);
    const inVault = shownAmount((await this.parkedNow(bot, state, now))?.amount ?? 0n, inMeta);
    const have = shownAmount(available, inMeta) + inVault;
    return { at: now, symbol: inMeta.symbol, have, need, covers: dcaCovers(have, need), usd: priceIn, ...(inVault > 0 ? { parked: inVault } : {}) };
  }

  // ---------------------------------------------------------------- price orders

  private async stepOrder(bot: OrderBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    const { chainId } = bot;
    const [meta, quoteMeta, price, quotePrice] = await Promise.all([
      this.meta(chainId, bot.token),
      this.meta(chainId, bot.quote),
      this.usd(chainId, bot.token, ORDER_PRICE_MAX_AGE_MS),
      this.usd(chainId, bot.quote, ORDER_PRICE_MAX_AGE_MS),
    ]);
    if (price === undefined) {
      // Jupiter prices every token that trades: none is an answer that never came
      if (chainId === SOLANA_RELAY_ID) throw new BotNoAnswer(`Kein Kurs für ${meta.symbol} auf Solana.`);
      throw await this.noPrice(chainId, bot.token, `Kein Kurs für ${meta.symbol} auf ${chainLabel(chainId)}.`);
    }
    if (ctx.park) return this.parkWaiting(bot, state, now, ctx);
    state.lastPrice = price;
    samplePrice(state, price, now);
    const check = checkOrder(bot, state, price, now);
    state.note = orderNote(bot, meta.symbol, price, check, state.peakUsd);
    if (!check.fire) {
      if (ctx.confirmed) throw new BotSkip(`Die Bedingung gilt nicht mehr: ${state.note}`);
      // (once the price is reached the money stays where it is: the next look may buy)
      if (!check.holds) await this.parkWaiting(bot, state, now, ctx);
      return;
    }
    const why = `${ORDER_TYPE_NAMES[bot.type]}, Kurs ${priceUsdText(price)}`;
    if (isAlarm(bot.type)) {
      const text = `${ORDER_TYPE_NAMES[bot.type]}: ${meta.symbol} kostet ${priceUsdText(price)} (${bot.type === 'alarm-above' ? 'über' : 'unter'} ${priceUsdText(bot.priceUsd)}).`;
      recordAction(state, { at: now, test: false, ok: true, text, chainId });
      state.done = true;
      state.note = `Ausgelöst ${whenText(now, now)} bei ${priceUsdText(price)}.`;
      this.tell(bot, text);
      return;
    }
    const sell = isSell(bot.type);
    const inMeta = sell ? meta : quoteMeta;
    const outMeta = sell ? quoteMeta : meta;
    const inPrice = sell ? price : quotePrice;
    // what the order moves in all is fixed when it fires first; then one action within the limits at a time
    if (state.orderLeft === undefined) {
      const amount = sell
        ? ((await this.spendable(chainId, meta)) * BigInt(Math.round(bot.sellPercent * 100))) / 10_000n
        : rawAmount(bot.buyAmount, quoteMeta);
      state.orderLeft = amount.toString();
      state.orderTotal = state.orderLeft;
      this.log(bot, 'info', `ausgelöst (${why}): ${amountOf(amount, inMeta)} ${inMeta.symbol}.`);
    }
    const left = BigInt(state.orderLeft);
    const unitPrice = inPrice !== undefined ? inPrice * (inMeta.multiplier ?? 1) : undefined;
    const leftUsd = unitPrice !== undefined ? toNumber(left, inMeta.decimals) * unitPrice : undefined;
    if (left === 0n || (leftUsd !== undefined && leftUsd < ORDER_DUST_USD)) {
      this.finishOrder(bot, state, left === 0n && !state.history.some((entry) => entry.ok && !entry.test) ? `Nichts zu tun: kein ${inMeta.symbol} im Wallet.` : 'Ausgeführt.');
      return;
    }
    // a stop protects: it sells in steps of an action's limit, but never waits for the limit of the day (the price
    // may fall on meanwhile); a buy and a take-profit keep both limits
    const protective = bot.type === 'stop-loss' || bot.type === 'trailing';
    let amount = left;
    if (unitPrice !== undefined && ctx.mode !== 'test') {
      const cut = protective ? this.cutToAction(bot, amount, inMeta.decimals, unitPrice) : this.cutToRoom(bot, state, amount, inMeta.decimals, unitPrice, now);
      if (cut === undefined) {
        this.limitReached(bot, state, `Die Order wartet auf das Limit von morgen (${amountOf(left, inMeta)} ${inMeta.symbol} offen).`, now);
        return;
      }
      amount = cut;
    }
    // its money comes out of the vault, all of it at once
    const money: Awaited<ReturnType<BotRunner['moneyForBuy']>> = sell ? { go: true, probe: false } : await this.moneyForBuy(bot, state, amount, now, ctx);
    if (!money.go) return;
    // the wallet may hold less by now (sent away, a position took it)
    const spendable = await this.spendable(chainId, inMeta);
    if (amount > spendable && !money.probe) {
      if (state.vault && !sell && spendable === 0n) {
        state.retryAt = now + PARK_RETRY_MS;
        throw new BotSkip(`${state.vault.name} gibt gerade nichts heraus: die Order versucht es weiter.`);
      }
      amount = spendable;
    }
    if (amount === 0n || (unitPrice !== undefined && toNumber(amount, inMeta.decimals) * unitPrice < MIN_ACTION_USD)) {
      this.finishOrder(bot, state, `Beendet: kein ${inMeta.symbol} mehr im Wallet.`);
      return;
    }
    const usdValue = unitPrice !== undefined ? toNumber(amount, inMeta.decimals) * unitPrice : undefined;
    const plan = await this.botSwap(chainId, inMeta, outMeta, amount, bot.slippagePercent, inPrice, sell ? quotePrice : price, BOT_KIND_NAMES.order, undefined, money.probe);
    const verb = sell ? 'verkaufen' : 'kaufen';
    await this.act(bot, state, ctx, {
      chainId,
      title: `${amountOf(amount, inMeta)} ${inMeta.symbol} → ${outMeta.symbol} ${verb} (${why})`,
      lines: money.line ? [money.line, ...plan.lines] : plan.lines,
      usd: usdValue,
      limited: !protective,
      urgent: protective,
      run: async (progress, signed) => {
        const result = await plan.run(progress, signed);
        this.bookOrder(state, inMeta, plan.amountIn, unitPrice);
        return { text: result.text, usd: usdValue, hash: result.hash };
      },
      after: (outcome) => {
        if (outcome === 'tested') {
          state.done = true;
          state.orderLeft = undefined;
          state.orderTotal = undefined;
          state.note = `Im Testmodus ausgelöst bei ${priceUsdText(price)}. „Bearbeiten“ startet die Order neu.`;
        } else if (state.done) state.note = `Ausgeführt bei ${priceUsdText(price)}.`;
      },
    });
  }

  /** Takes a step off what the order still has to move; the order is done when only dust is left. */
  private bookOrder(state: BotState, inMeta: TokenMeta, moved: bigint, unitPrice: number | undefined): void {
    const rest = BigInt(state.orderLeft ?? '0') - moved;
    state.orderLeft = (rest > 0n ? rest : 0n).toString();
    const restUsd = unitPrice !== undefined ? toNumber(rest > 0n ? rest : 0n, inMeta.decimals) * unitPrice : undefined;
    if (rest > 0n && (restUsd === undefined || restUsd >= ORDER_DUST_USD)) return;
    state.done = true;
    state.orderLeft = undefined;
    state.orderTotal = undefined;
  }

  private finishOrder(bot: OrderBot, state: BotState, note: string): void {
    state.done = true;
    state.orderLeft = undefined;
    state.orderTotal = undefined;
    state.note = note;
    this.log(bot, 'info', note);
  }

  // ---------------------------------------------------------------- protection of a position

  private async stepGuard(bot: GuardBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    if (bot.chainId === SOLANA_RELAY_ID) return this.stepSolanaGuard(bot, state, now, ctx);
    const engine = this.engine();
    // the pool switcher moves the position: the protection follows it into its new slot
    if (this.moving(bot.slotId)) {
      engine.holdRebalance(bot.slotId, undefined);
      state.note = 'Die Position zieht gerade in einen anderen Pool um (Pool-Wechsler); danach schützt er die neue.';
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    const { slots, ended } = engine.status();
    const slot = slots.find((entry) => entry.id === bot.slotId);
    const status = slot?.bot;
    if (status?.exited) {
      engine.holdRebalance(bot.slotId, undefined);
      state.done = true;
      state.armedAt = undefined;
      state.note = `Die Position ist aufgelöst (${whenText(status.exited.at, now)}). Der Schutz ist beendet.`;
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    if (!slot || status?.position?.empty) {
      engine.holdRebalance(bot.slotId, undefined);
      return this.withoutPosition(bot, state, now, ctx, slot ? 'leer' : ended.find((entry) => entry.id === bot.slotId)?.reason);
    }
    state.lostAt = undefined;
    if (engine.exitPending(bot.slotId)) {
      state.note = 'Die Position wird gerade aufgelöst.';
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    if (slot.error) throw new BotSkip(`Die Position ist angehalten: ${slot.error}`);
    const view = status?.position;
    if (!view) throw new BotSkip('Die Position ist noch nicht gelesen.');
    const [address0, address1] = view.tokenAddresses ?? [];
    const index = [address0, address1].findIndex((address) => address !== undefined && address.toLowerCase() === bot.token.toLowerCase());
    if (index < 0 || ![address0, address1][1 - index] || [address0, address1][1 - index]!.toLowerCase() !== bot.other.toLowerCase()) {
      throw new BotError('Die Position hat andere Token als beim Anlegen des Schutzes. Bitte den Schutz neu anlegen.');
    }
    const symbol = index === 0 ? view.token0 : view.token1;
    const otherSymbol = index === 0 ? view.token1 : view.token0;
    const price = await this.usd(bot.chainId, bot.token, ORDER_PRICE_MAX_AGE_MS);
    let check: OrderCheck;
    let why: string;
    if (bot.trigger === 'loss') {
      const loss = this.lossOf(bot, state, slot.result, status?.stats?.payout, now, Boolean(status?.rebalance));
      if (!loss) {
        if (ctx.confirmed) throw new BotSkip(state.note ?? 'Das Ergebnis der Position ist gerade nicht bekannt.');
        return;
      }
      ({ check, why } = loss);
    } else {
      if (price === undefined) throw await this.noPrice(bot.chainId, bot.token, `Kein Kurs für ${symbol} auf ${chainLabel(bot.chainId)}.`);
      state.lastPrice = price;
      samplePrice(state, price, now);
      check = checkGuard(bot, state, price, now);
      state.note = guardNote(bot, symbol, price, check, state.peakUsd);
      why = `${GUARD_TRIGGER_NAMES[bot.trigger]}, ${symbol} ${priceUsdText(price)}`;
    }
    // while the limit is reached, an automatic rebalance waits for the confirmation (it would buy the falling token)
    engine.holdRebalance(bot.slotId, check.holds && ctx.mode !== 'test' ? now + GUARD_HOLD_MS : undefined);
    if (!check.fire) {
      if (ctx.confirmed) throw new BotSkip(`Die Bedingung gilt nicht mehr: ${state.note}`);
      return;
    }
    // the position's value at the price just read (the view's prices may be a minute old)
    const usd0 = index === 0 ? (price ?? view.usd0) : view.usd0;
    const usd1 = index === 1 ? (price ?? view.usd1) : view.usd1;
    const usd =
      usd0 !== undefined && usd1 !== undefined
        ? (view.amount0 + view.fees0) * usd0 + (view.amount1 + view.fees1) * usd1 + (view.rewards ?? 0) * (view.rewardUsd ?? 0)
        : undefined;
    const weak = await this.weakDollar(bot, otherSymbol);
    const [zap, sell] = weak ? [undefined, false] : [bot.zap, bot.sell];
    const lines = [
      `Auslöser: ${(state.note ?? why).replace(/ · erfüllt.*$/, '')}`,
      ...(weak ? [weak] : []),
      zap
        ? `Zieht die Liquidität ab, holt Gebühren und Rewards und tauscht alles in ${tokenLabel(bot, zap)}.`
        : sell
          ? `Zieht die Liquidität ab, holt Gebühren und Rewards und tauscht ${symbol} in ${otherSymbol}.`
          : `Zieht die Liquidität ab und holt Gebühren und Rewards; ${symbol} und ${otherSymbol} bleiben im Wallet.`,
      'Danach verwaltet der Bot die Position nicht mehr und stellt sie nicht neu auf.',
    ];
    if (view.rewardsLocked && view.rewardsLocked > 0) lines.push(`⚠ Mindest-Stakezeit läuft: ${view.rewardsLocked.toLocaleString('de-DE', { maximumSignificantDigits: 4 })} ${view.rewardSymbol ?? 'AERO'} verfallen.`);
    await this.act(bot, state, ctx, {
      chainId: bot.chainId,
      title: `${bot.pair} auflösen (${why})`,
      lines,
      usd,
      // it closes the whole position, whatever its value, and protects it: no limits, no gas limit
      limited: false,
      urgent: true,
      run: async () => {
        engine.requestExit(bot.slotId, sell && !zap ? bot.other : undefined, `Positions-Schutz: ${why}`, zap);
        return { text: `${bot.pair} wird aufgelöst (${why})${zap ? `, alles wird in ${tokenLabel(bot, zap)} getauscht` : sell ? `, ${symbol} wird in ${otherSymbol} getauscht` : ''}.${weak ? ` ${weak}` : ''}`, usd };
      },
      after: (outcome) => {
        state.done = true;
        state.armedAt = undefined;
        engine.holdRebalance(bot.slotId, undefined);
        state.note =
          outcome === 'tested'
            ? `Im Testmodus ausgelöst (${why}): die Position bleibt. „Bearbeiten“ startet den Schutz neu.`
            : `Ausgelöst (${why}): die Position wird aufgelöst (Fortschritt im Protokoll).`;
      },
    });
    // a proposal waits for the user: the position is not rebalanced meanwhile
    if (state.pending) engine.holdRebalance(bot.slotId, state.pending.expiresAt);
  }

  /**
   * The look at a position's result, for its limits of loss and gain (over all its rebalances, with fees, rewards, gas and swaps). Undefined
   * while the result is not from now: its tokens are on their way during a rebalance, or the chain does not answer.
   */
  private lossOf(bot: GuardBot, state: BotState, result: PositionResult | undefined, payout: number | undefined, now: number, running: boolean): { check: OrderCheck; why: string } | undefined {
    const total = result?.pnl.find((entry) => entry.key === 'gesamt');
    if (!result || !total || result.asOf !== undefined || running) {
      state.armedAt = undefined;
      state.note = running ? 'Ein Vorgang läuft: Gewinn und Verlust zählen wieder, wenn er fertig ist.' : 'Wartet auf den Wert der Position.';
      return undefined;
    }
    if (result.unit !== 'USD') {
      state.armedAt = undefined;
      state.note = 'Für diese Position fehlt ein Dollarkurs: Der Schutz kann gerade nicht rechnen.';
      return undefined;
    }
    const loss = guardLoss(bot, state, { amount: total.amount, percent: total.percent, value: result.value, payout: payout ?? 0, since: result.since }, now);
    if (!loss) {
      state.armedAt = undefined;
      state.note = 'Das Ergebnis der Position ist gerade nicht bekannt.';
      return undefined;
    }
    const check = checkGuardLoss(bot, state, loss, now);
    state.note = guardLossNote(bot, loss, check, bot.lossFrom === 'now' ? state.lossBase : undefined);
    const percent = percentText(Math.abs(Math.round(loss.percent * 10) / 10));
    return { check, why: loss.percent > 0 ? `Verlust-Stop, ${percent} Verlust` : `Gewinnmitnahme, ${percent} Gewinn` };
  }

  /**
   * Whether a protection of the position has reached its limit by what the position's bot just read. Asked right before a
   * rebalance: both run in the same pass, the positions first, and with no waiting time the bot would set the position up
   * anew in the falling market before the protection looks. The protection itself still confirms at two looks.
   */
  blocksRebalance(slotId: string): boolean {
    if (this.halted) return false;
    const now = Date.now();
    return this.list().some((bot) => {
      if (bot.kind !== 'guard' || !bot.enabled || bot.mode === 'test' || bot.slotId !== slotId) return false;
      const state = this.state(bot.id);
      // done, or dismissed for a while: the position is managed as before
      if (state.done || (state.retryAt ?? 0) > now) return false;
      let result: PositionResult | undefined;
      let payout: number | undefined;
      let price: number | undefined;
      if (bot.chainId === SOLANA_RELAY_ID) {
        const solana = this.hooks.solana;
        const slot = solana?.list.find((entry) => entry.id === slotId);
        const view = slot && solana!.view(slotId);
        result = slot && solana!.result(slot);
        payout = slot?.stats?.payout;
        price = [view?.tokenA, view?.tokenB].find((token) => token?.mint === bot.token)?.usdPrice;
      } else {
        const slot = this.engineOrUndefined()?.status().slots.find((entry) => entry.id === slotId);
        const view = slot?.bot?.position;
        result = slot?.result;
        payout = slot?.bot?.stats?.payout;
        price = view?.tokenAddresses?.[0]?.toLowerCase() === bot.token.toLowerCase() ? view?.usd0 : view?.usd1;
      }
      if (bot.trigger !== 'loss') return price !== undefined && price <= (bot.trigger === 'trailing' ? (state.peakUsd ?? price) * (1 - bot.trailPercent / 100) : bot.priceUsd);
      const total = result?.pnl.find((entry) => entry.key === 'gesamt');
      if (!result || !total || result.unit !== 'USD' || result.asOf !== undefined) return false;
      // (a copy: where the loss counts from is set by the protection's own look)
      const loss = guardLoss(bot, { ...state }, { amount: total.amount, percent: total.percent, value: result.value, payout: payout ?? 0, since: result.since }, now);
      return loss !== undefined && guardReached(bot, loss.percent) !== undefined;
    });
  }

  /**
   * The dollar token the protection would swap into has fallen itself (a position in it loses value by that alone), or it
   * only bears the name of a known coin and no list knows it (a fake "USDC" as the pair's other token: the real coin would
   * be sold for nothing). Nothing is swapped into it then. The sentence that says so, or undefined.
   */
  private async weakDollar(bot: GuardBot, otherSymbol: string): Promise<string | undefined> {
    const into = bot.zap ?? (bot.sell ? bot.other : undefined);
    const symbol = bot.zap ? tokenLabel(bot, bot.zap) : otherSymbol;
    if (!into) return undefined;
    const stays = 'Beide Token bleiben im Wallet, getauscht wird nichts.';
    if (bot.chainId === SOLANA_RELAY_ID) {
      if (!SOLANA_DOLLARS.has(into) && famousName(symbol) && (await this.hooks.solana?.askUnchecked([into]))?.unchecked.length) return `${symbol} ist bei Jupiter nicht geprüft und kann eine Fälschung sein: ${stays}`;
    } else if (this.hooks.contracts.wrappedGas === undefined && isStranger(bot.chainId, into, symbol)) {
      return `${symbol} steht in keiner Token-Liste der App und kann eine Fälschung sein: ${stays}`;
    }
    if (!isDollarToken(symbol)) return undefined;
    const usd = await this.usd(bot.chainId, into).catch(() => undefined);
    return usd !== undefined && usd < WEAK_DOLLAR_USD ? `${symbol} kostet selbst nur ${dollarText(usd)}: ${stays}` : undefined;
  }

  /** The protection of a position on Solana: the same rules, with its own bot closing the position. */
  private async stepSolanaGuard(bot: GuardBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    const solana = this.hooks.solana;
    if (!solana) throw new BotError('Diese App-Version kennt keine Solana-Positionen.');
    const slot = solana.list.find((entry) => entry.id === bot.slotId);
    if (!slot) return this.withoutPosition(bot, state, now, ctx, solana.endedList.find((entry) => entry.id === bot.slotId)?.reason);
    state.lostAt = undefined;
    if (solana.exitPending(bot.slotId)) {
      state.note = 'Die Position wird gerade aufgelöst.';
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    const { view, priceUsd: price } = await this.solanaAnswer(() => solana.guardLook(bot.slotId, bot.token));
    const [token, other] = view.tokenA.mint === bot.token ? [view.tokenA, view.tokenB] : [view.tokenB, view.tokenA];
    if (token.mint !== bot.token || other.mint !== bot.other) throw new BotError('Die Position hat andere Token als beim Anlegen des Schutzes. Bitte den Schutz neu anlegen.');
    if (!view.position && !slot.job) throw new BotError('Die Position gibt es auf Solana nicht mehr (dort geschlossen).');
    let check: OrderCheck;
    let why: string;
    if (bot.trigger === 'loss') {
      const loss = this.lossOf(bot, state, solana.result(slot), slot.stats?.payout, now, Boolean(slot.job));
      if (!loss) {
        if (ctx.confirmed) throw new BotSkip(state.note ?? 'Das Ergebnis der Position ist gerade nicht bekannt.');
        return;
      }
      ({ check, why } = loss);
    } else {
      if (price === undefined) throw new BotNoAnswer(`Kein Kurs für ${token.symbol} auf Solana.`);
      state.lastPrice = price;
      samplePrice(state, price, now);
      check = checkGuard(bot, state, price, now);
      state.note = guardNote(bot, token.symbol, price, check, state.peakUsd);
      why = `${GUARD_TRIGGER_NAMES[bot.trigger]}, ${token.symbol} ${priceUsdText(price)}`;
    }
    solana.holdRebalance(bot.slotId, check.holds && ctx.mode !== 'test' ? now + GUARD_HOLD_MS : undefined);
    if (!check.fire) {
      if (ctx.confirmed) throw new BotSkip(`Die Bedingung gilt nicht mehr: ${state.note}`);
      return;
    }
    const usd = view.valueUsd === undefined ? undefined : view.valueUsd + (view.earnedUsd ?? 0);
    const weak = await this.weakDollar(bot, other.symbol);
    const [zap, sell] = weak ? [undefined, false] : [bot.zap, bot.sell];
    await this.act(bot, state, ctx, {
      chainId: bot.chainId,
      title: `${bot.pair} auflösen (${why})`,
      lines: [
        `Auslöser: ${(state.note ?? why).replace(/ · erfüllt.*$/, '')}`,
        ...(weak ? [weak] : []),
        zap
          ? `Zieht die Liquidität ab, holt Gebühren und Rewards und tauscht alles in ${tokenLabel(bot, zap)}.`
          : sell
            ? `Zieht die Liquidität ab, holt Gebühren und Rewards und tauscht ${token.symbol} in ${other.symbol}.`
            : `Zieht die Liquidität ab und holt Gebühren und Rewards; ${token.symbol} und ${other.symbol} bleiben im Wallet.`,
        'Danach verwaltet der Bot die Position nicht mehr und stellt sie nicht neu auf.',
      ],
      usd,
      // it closes the whole position, whatever its value, and protects it: no limits
      limited: false,
      urgent: true,
      run: async () => {
        // the pass waits for it: the phone stays awake until the money is out
        await solana.requestExit(bot.slotId, zap ?? (sell ? bot.other : undefined), `Positions-Schutz: ${why}`);
        return { text: `${bot.pair} wird aufgelöst (${why})${zap ? `, alles wird in ${tokenLabel(bot, zap)} getauscht` : sell ? `, ${token.symbol} wird in ${other.symbol} getauscht` : ''}.${weak ? ` ${weak}` : ''}`, usd };
      },
      after: (outcome) => {
        state.done = true;
        state.armedAt = undefined;
        solana.holdRebalance(bot.slotId, undefined);
        state.note =
          outcome === 'tested'
            ? `Im Testmodus ausgelöst (${why}): die Position bleibt. „Bearbeiten“ startet den Schutz neu.`
            : `Ausgelöst (${why}): die Position wird aufgelöst (Fortschritt im Protokoll).`;
      },
    });
    // a proposal waits for the user: the position is not rebalanced meanwhile
    if (state.pending) solana.holdRebalance(bot.slotId, state.pending.expiresAt);
  }

  // ---------------------------------------------------------------- pool switcher

  private async stepSwitch(bot: SwitchBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    if (bot.chainId === SOLANA_RELAY_ID) return this.stepSolanaSwitch(bot, state, now, ctx);
    if (state.move) return this.continueMove(bot, state, state.move, now, ctx);
    if (!ctx.force && state.nextAt !== undefined && state.nextAt > now) return;
    state.nextAt = now + SWITCH_CHECK_MS;
    const engine = this.engine();
    const { slots, ended } = engine.status();
    const slot = slots.find((entry) => entry.id === bot.slotId);
    const status = slot?.bot;
    if (!slot || status?.exited || status?.position?.empty) {
      return this.withoutPosition(bot, state, now, ctx, status?.exited ? 'aufgelöst' : slot ? 'leer' : ended.find((entry) => entry.id === bot.slotId)?.reason);
    }
    state.lostAt = undefined;
    if (slot.error) throw new BotSkip(`Die Position ist angehalten: ${slot.error}`);
    const view = status?.position;
    const tokens = view?.tokenAddresses?.slice(0, 2);
    if (!view || !tokens || tokens.length < 2) throw new BotSkip('Die Position ist noch nicht gelesen.');
    const dex = slotDex(slot.settings);
    const ref = { chainId: slot.chainId, tokens, dex, fee: view.feeTier, tickSpacing: view.tickSpacing, feePool: view.feePool, address: view.pool };
    this.hooks.refreshFinder(SWITCH_FINDER_MAX_AGE_MS);
    const pools = this.hooks.finder().pools;
    const fromName = `${dexInfo(dex).name} ${keyLabel(dex, view.feePool ? FEE_POOL_KEY : keyedByTickSpacing(dex) ? view.tickSpacing : (view.feeTier ?? 0))}`;
    if (!findPool(pools, ref)) {
      Object.assign(state, switchHeld(state, undefined, now));
      state.note = pools.length
        ? `Der Pool-Finder kennt den Pool der Position (${fromName}) nicht (unter 1.000 $ TVL oder nicht in seinen Quellen): nichts zu vergleichen.`
        : 'Wartet auf die Liste des Pool-Finders.';
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    // other chains only where the app has a network and the bridge is there (and never HyperCore)
    const crossChains = bot.crossChain && this.hooks.bridge?.relay ? knownChainIds(this.hooks.settings).filter((id) => id !== slot.chainId && id !== HYPERCORE_ID) : undefined;
    const candidate = chooseSwitch(pools, ref, bot.minAdvantage, crossChains);
    const holdMs = this.hooks.contracts.switchHoldSeconds !== undefined ? this.hooks.contracts.switchHoldSeconds * 1000 : SWITCH_HOLD_MS;
    const held = switchHeld(state, candidate?.better.id, now, holdMs);
    state.betterId = held.betterId;
    state.betterSince = held.betterSince;
    const current = findPool(pools, ref)!;
    if (!candidate || !candidate.better.bot || !candidate.better.chainId || candidate.better.tokens?.length !== 2) {
      state.note = `Kein klar besserer Pool für ${bot.pair}${crossChains ? ' (auch auf den anderen Chains nicht)' : ''}: ${fromName} bringt Ø 30 Tage ${percentText(comparableApyOf(current))}.`;
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    const better = candidate.better;
    const targetDex = better.bot!;
    const toChain = better.chainId!;
    const cross = toChain !== slot.chainId;
    const toName = `${finderPoolName(better)}${cross ? ` auf ${chainLabel(toChain)}` : ''}`;
    const compare = `${toName} bringt Ø 30 Tage ${percentText(candidate.betterApr)} statt ${percentText(candidate.currentApr)} in ${fromName}`;
    if (!held.held) {
      state.note = `${compare}. Besser seit ${pointText(held.betterSince!, now)}; bleibt es ${holdMs === SWITCH_HOLD_MS ? '24 Stunden' : `${Math.round(holdMs / 1000)} Sekunden`} so, rechnet er den Umzug.`;
      state.nextAt = Math.min(state.nextAt ?? Infinity, held.betterSince! + holdMs);
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    const valueUsd = positionUsd(view);
    if (valueUsd === undefined) throw new BotSkip(`Kein Kurs für ${bot.pair}: der Wert der Position ist nicht bekannt.`);
    // the test chain's gas coin has no price of its own: its WETH stands in (as for the portfolio trader)
    const gasOn = async (chainId: string, units: bigint) =>
      (await this.gasUsd(chainId, units)) ?? (this.hooks.contracts.wrappedGas ? await this.gasUsd(chainId, units, this.hooks.contracts.wrappedGas) : undefined);
    // another chain: out of the old position and two deposits at Relay there, the new position on the new chain
    const gasHere = await gasOn(slot.chainId, cross ? SWITCH_GAS + 2n * BRIDGE_TX_GAS : SWITCH_GAS);
    const gasThere = cross ? await gasOn(toChain, SWITCH_GAS) : 0;
    if (gasHere === undefined || gasThere === undefined) {
      throw new BotSkip(`Kein Kurs für ${chainInfo(gasHere === undefined ? slot.chainId : toChain)?.gasSymbol ?? 'ETH'}: die Kosten des Umzugs sind nicht bekannt.`);
    }
    const gasUsd = gasHere + gasThere;
    const costText = cross ? 'Gas, Bridge und Tausch' : 'Gas und Tausch';
    const economicsWith = (bridgeUsd: number) => {
      const economics = switchEconomics(valueUsd, candidate.currentApr, candidate.betterApr, gasUsd, better.fee, bridgeUsd);
      return { economics, money: `Ein Monat brächte dort etwa ${dollarText(economics.gainMonthUsd)} mehr, der Umzug kostet etwa ${dollarText(economics.costUsd)} (${costText})` };
    };
    // Relay's fees are guessed until a quote comes (asked only once the move looks worth it)
    let { economics, money } = economicsWith(cross ? valueUsd * CROSS_BRIDGE_SHARE : 0);
    if (!economics.pays) {
      state.note = `${compare}. ${money}: lohnt sich erst ab dem Dreifachen.`;
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    if (engine.exitPending(bot.slotId) || status?.rebalance || status?.request || status?.stakeRequested !== undefined) {
      state.note = `${compare}. Wartet, bis der laufende Auftrag der Position fertig ist.`;
      state.nextAt = now + 60_000;
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    if (view.rewardsLocked && view.rewardsLocked > 0) {
      // closing now would forfeit the rewards since the stake
      state.note = `${compare}. Wartet auf das Ende der Mindest-Stakezeit${view.penaltyEndAt ? ` (${whenText(view.penaltyEndAt, now)})` : ''}, sonst verfielen ${view.rewardsLocked.toLocaleString('de-DE', { maximumSignificantDigits: 4 })} ${view.rewardSymbol ?? 'AERO'}.`;
      state.nextAt = Math.max(now + 60_000, view.penaltyEndAt ?? now + 5 * 60_000);
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    const rangePercent = Math.round(Math.max(view.next.below, view.next.above) * 100) / 100;
    const stake = slot.settings.stake === 'ja' || (slot.settings.stake === 'auto' && view.staked);
    // the new position keeps the old one's width: "like at the start" would be the new start's (the grid may widen it)
    const range = slot.settings.range.art === 'start' ? { art: 'manuell', unten: rangePercent, oben: rangePercent } : slot.settings.range;
    const settings = {
      mode: slot.settings.mode,
      range,
      stake: slot.settings.stake,
      // "automatisch" moves along (the patch takes 'auto')
      compoundHours: slot.settings.compoundAuto ? 'auto' : slot.settings.compoundHours,
      waitSeconds: slot.settings.waitSeconds,
      slippagePercent: slot.settings.slippagePercent,
    };
    const title = `${fromName} → ${toName}`;
    const target: MoveTarget = {
      chainId: toChain,
      dex: targetDex,
      tokens: [...better.tokens!],
      ...(better.fee !== undefined ? { fee: better.fee } : {}),
      ...(better.feePool ? { feePool: true } : {}),
      ...(better.tickSpacing !== undefined ? { tickSpacing: better.tickSpacing } : {}),
      ...(better.address ? { address: better.address } : {}),
      poolId: better.id,
      name: toName,
      apr: candidate.betterApr,
    };
    const poor = await this.poorTarget(target, better, candidate.currentApr + bot.minAdvantage, bot.pair);
    if (poor) {
      state.note = `${compare}. Dorthin zieht er nicht um: ${poor}.`;
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    let crossPart: Pick<PoolMove, 'fromChainId' | 'fromTokens' | 'bridges' | 'back'> | undefined;
    const bridgeLines: string[] = [];
    if (cross) {
      // the way over is asked before anything is closed: tokens that match, gas there, Relay's route and fees
      // (a confirmed proposal comes through here again: the way is asked anew right before the exit)
      const route = await this.crossRoute(bot, slot.chainId, tokens, view, target);
      if (typeof route === 'string') {
        state.note = `${compare}. ${route}`;
        if (ctx.confirmed) throw new BotSkip(state.note);
        return;
      }
      {
        ({ economics, money } = economicsWith(route.bridgeUsd));
        if (!economics.pays) {
          state.note = `${compare}. ${money}: lohnt sich erst ab dem Dreifachen.`;
          if (ctx.confirmed) throw new BotSkip(state.note);
          return;
        }
        bridgeLines.push(...route.lines);
        crossPart = {
          fromChainId: slot.chainId,
          fromTokens: [...tokens],
          bridges: route.bridges,
          back: {
            chainId: slot.chainId,
            dex,
            tokens: [...tokens],
            ...(view.feeTier !== undefined ? { fee: view.feeTier } : {}),
            tickSpacing: view.tickSpacing,
            ...(view.feePool ? { feePool: true } : {}),
            poolId: current.id,
            name: fromName,
            apr: candidate.currentApr,
          },
        };
      }
    }
    await this.act(bot, state, ctx, {
      chainId: slot.chainId,
      title: `${bot.pair} umziehen: ${title}`,
      lines: [
        `${compare} (TVL ${dollarText(better.tvlUsd)}, seit ${pointText(held.betterSince!, now)} klar besser).`,
        `${money}.`,
        cross
          ? `Löst die Position auf (beide Token bleiben im Wallet), bringt sie mit Relay nach ${chainLabel(toChain)} und legt sie in ${finderPoolName(better)} neu an: ±${String(rangePercent).replace('.', ',')} %${stake ? ', gestakt' : ''}, mit denselben Einstellungen.`
          : `Löst die Position auf (beide Token bleiben im Wallet) und legt genau diese Token in ${toName} neu an: ±${String(rangePercent).replace('.', ',')} %${stake ? ', gestakt' : ''}, mit denselben Einstellungen.`,
        ...bridgeLines,
        'Die APR des Pool-Finders ist der Schnitt aller Positionen eines Pools, nicht deine Range.',
      ],
      usd: valueUsd,
      // it moves the position's own money (not the wallet's): no limits
      limited: false,
      run: async () => {
        state.move = { phase: 'exit', at: Date.now(), slotId: bot.slotId, title, target, rangePercent, stake, settings, usd: valueUsd, ...(crossPart ?? {}) };
        try {
          engine.requestExit(bot.slotId, undefined, `Pool-Wechsler: Umzug nach ${toName}`);
        } catch (error) {
          state.move = undefined;
          throw new BotError(`Auflösen ging nicht: ${errorText(error)}`, silence(error));
        }
        this.saveState(bot.id, state);
        return {
          text: `${bot.pair} zieht um (${title}): erst wird aufgelöst, ${cross ? `dann mit Relay nach ${chainLabel(toChain)} gebracht und dort` : 'dann'} neu angelegt (Fortschritt im Protokoll).`,
          usd: valueUsd,
        };
      },
      after: (outcome) => {
        // the test tells it once a day, not at every look
        if (outcome === 'tested') state.betterSince = now;
      },
    });
  }

  /**
   * The pool switcher of a position on Solana: the same rules over the finder's pools on Orca, Raydium and Meteora. The
   * position's own bot moves it: its slot stays (with its settings, its protection and this switcher) and goes over to
   * the other pool, or back if that one does not take it.
   */
  private async stepSolanaSwitch(bot: SwitchBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    const solana = this.hooks.solana;
    if (!solana) throw new BotError('Diese App-Version kennt keine Solana-Positionen.');
    const skip = (note: string, nextAt?: number) => {
      state.note = note;
      if (nextAt !== undefined) state.nextAt = nextAt;
      if (ctx.confirmed) throw new BotSkip(note);
    };
    const slot = solana.list.find((entry) => entry.id === bot.slotId);
    if (!slot) return this.withoutPosition(bot, state, now, ctx, solana.endedList.find((entry) => entry.id === bot.slotId)?.reason);
    state.lostAt = undefined;
    const under = solana.moving(bot.slotId);
    if (under) return skip(`Umzug nach ${under.name} läuft (Fortschritt an der Karte der Position).`, now + 60_000);
    if (!ctx.force && state.nextAt !== undefined && state.nextAt > now) return;
    state.nextAt = now + SWITCH_CHECK_MS;
    this.hooks.refreshFinder(SWITCH_FINDER_MAX_AGE_MS);
    if (slot.job || solana.exitPending(bot.slotId)) return skip('Wartet, bis der laufende Vorgang der Position fertig ist.', now + 60_000);
    const view = await this.solanaAnswer(() => solana.look(bot.slotId));
    if (!view.position || view.position.liquidity === 0n) throw new BotError('Die Position gibt es auf Solana nicht mehr (dort geschlossen oder leer).');
    if (view.notOwned) throw new BotError('Das NFT der Position liegt nicht mehr in der Wallet.');
    const pools = this.hooks.finder().pools;
    const ref = solanaPoolRef(slot, view);
    const current = findSolanaPool(pools, ref);
    if (!current) {
      Object.assign(state, switchHeld(state, undefined, now));
      return skip(
        pools.length
          ? 'Der Pool der Position ist im Pool-Finder nicht eindeutig zu finden (Orca nennt bei mehreren Pools des Paars keine Gebühr): nichts zu vergleichen.'
          : 'Wartet auf die Liste des Pool-Finders.',
      );
    }
    const better = betterSolanaPool(pools, ref, SWITCH_MIN_TVL_USD, bot.minAdvantage)?.better;
    const holdMs = this.hooks.contracts.switchHoldSeconds !== undefined ? this.hooks.contracts.switchHoldSeconds * 1000 : SWITCH_HOLD_MS;
    const held = switchHeld(state, better?.id, now, holdMs);
    state.betterId = held.betterId;
    state.betterSince = held.betterSince;
    const currentApr = comparableApyOf(current);
    if (!better?.solana || !better.tokens) {
      // one that pays more but whose bins end before the range: said, so that nobody wonders about it
      const narrow = betterSolanaPool(pools, { ...ref, rangePercent: undefined }, SWITCH_MIN_TVL_USD, bot.minAdvantage)?.better;
      return skip(
        `Kein klar besserer Pool für ${bot.pair}: ${solanaPoolName(current)} bringt Ø 30 Tage ${percentText(currentApr)}.` +
          (narrow ? ` ${solanaPoolName(narrow)} brächte ${percentText(comparableApyOf(narrow))}, ist aber zu eng für die Range ${solanaRangeText(slot)}.` : ''),
      );
    }
    const betterApr = comparableApyOf(better);
    const compare = `${solanaPoolName(better)} bringt Ø 30 Tage ${percentText(betterApr)} statt ${percentText(currentApr)} in ${solanaPoolName(current)}`;
    if (!held.held) {
      return skip(
        `${compare}. Besser seit ${pointText(held.betterSince!, now)}; bleibt es ${holdMs === SWITCH_HOLD_MS ? '24 Stunden' : `${Math.round(holdMs / 1000)} Sekunden`} so, rechnet er den Umzug.`,
        Math.min(state.nextAt, held.betterSince! + holdMs),
      );
    }
    const valueUsd = view.valueUsd === undefined ? undefined : view.valueUsd + (view.earnedUsd ?? 0);
    if (valueUsd === undefined) throw new BotSkip(`Kein Kurs für ${bot.pair}: der Wert der Position ist nicht bekannt.`);
    const [mintA, mintB] = ref.mints;
    const hint = { feeRate: better.fee, tvlUsd: better.tvlUsd, binStep: meteoraBinStep(better), ...(better.address ? { address: better.address } : {}) };
    let look: Awaited<ReturnType<BotSolana['lookAtMove']>>;
    let doubt: Awaited<ReturnType<BotSolana['priceDoubt']>>;
    try {
      const pool = await solana.findPool(better.solana, mintA, mintB, hint);
      look = await solana.lookAtMove(bot.slotId, { dex: better.solana, pool });
      doubt = await solana.priceDoubt(better.solana, pool, look.feePips);
    } catch (error) {
      if (!(error instanceof SolanaPositionError) || isSilence(error)) throw new BotNoAnswer(error instanceof SolanaPositionError ? error.message : `Solana antwortet gerade nicht (${errorText(error)}).`);
      // the pool does not take this position: looked at again with the next check
      return skip(`${compare}. Umziehen geht dort nicht: ${error.message}`);
    }
    // its price is off the market or cannot be held against it: never moved to by itself (poorTarget on the EVM chains)
    if (doubt) return skip(`${compare}. Dorthin zieht er nicht um: ${doubt.text}.`);
    const sol = await this.usd(SOLANA_RELAY_ID, NATIVE);
    if (sol === undefined) throw new BotSkip('Kein Kurs für SOL: die Kosten des Umzugs sind nicht bekannt.');
    const economics = switchEconomics(valueUsd, currentApr, betterApr, (Number(look.lamports) / 1e9) * sol, look.feePips);
    const money = `Ein Monat brächte dort etwa ${dollarText(economics.gainMonthUsd)} mehr, der Umzug kostet etwa ${dollarText(economics.costUsd)} (Gebühren, Miete und Tausch)`;
    if (!economics.pays) return skip(`${compare}. ${money}: lohnt sich erst ab dem Dreifachen.`);
    const width = slot.autoRange ? 'Range automatisch' : solanaRangeText(slot);
    await this.act(bot, state, ctx, {
      chainId: bot.chainId,
      title: `${bot.pair} umziehen: ${look.back.name} → ${look.move.name}`,
      lines: [
        `${compare} (TVL ${dollarText(better.tvlUsd)}, seit ${pointText(held.betterSince!, now)} klar besser).`,
        `${money}.`,
        `Löst die Position auf und legt genau diese Token in ${look.move.name} neu an: ${width}, mit denselben Einstellungen.`,
        'Die APR des Pool-Finders ist der Schnitt aller Positionen eines Pools, nicht deine Range.',
      ],
      usd: valueUsd,
      // it moves the position's own money (not the wallet's): no limits
      limited: false,
      run: async () => {
        // the pass waits for it: the phone stays awake until the position is open again
        await solana.requestMove(bot.slotId, look, 'Pool-Wechsler');
        const done = !solana.moving(bot.slotId) && solana.list.some((entry) => entry.id === bot.slotId && entry.pool === look.move.pool);
        return { text: done ? `${bot.pair} ist umgezogen: ${look.back.name} → ${look.move.name}.` : `${bot.pair} zieht um: ${look.back.name} → ${look.move.name} (Fortschritt an der Karte der Position).`, usd: valueUsd };
      },
      after: (outcome) => {
        // the test tells it once a day, not at every look; the new pool starts its own comparison
        if (outcome === 'tested') state.betterSince = now;
        else {
          state.betterId = undefined;
          state.betterSince = undefined;
        }
      },
    });
  }

  /**
   * Why a pool is no place to move to although its source counts more there: most of its money is gone, with its money
   * and trading of now it earns less than `minApr`, or its price is off the market or cannot be held against it. Asked
   * right before the move; a pool nobody can read now is no place for money either (the position goes on where it is).
   */
  private async poorTarget(target: MoveTarget, pool: FinderPool, minApr: number, pair: string): Promise<string | undefined> {
    const depth = await this.hooks.trader
      .poolDepth({ chainId: target.chainId, dex: target.dex as DexId, tokens: target.tokens, fee: target.fee, tickSpacing: target.tickSpacing, feePool: target.feePool, address: target.address }, true)
      .catch(() => undefined);
    if (!depth) return 'Der Pool antwortet gerade nicht';
    // what a hook takes of swaps has to be seen before money goes in: never moved to by itself
    if (depth.hook && depth.hook.hookPips > 0) return `Der Hook des Pools nimmt ${pipsText(depth.hook.hookPips)} von jedem Tausch, dorthin zieht der Bot nicht von selbst`;
    const look = poolLook(depth);
    const live = await this.hooks.liveTrading?.(target.chainId, depth.address).catch(() => undefined);
    const now = checkedPool(pool, { heldUsd: look.heldUsd, fee: depth.fee, lpFeeShare: depth.lpFeeShare, live });
    if (now.check?.emptied) return emptiedText(look.heldUsd, pool.tvlUsd);
    if (now.check && pool.apy > 0) {
      // the mean of 30 days counts on the same money and trading as the day
      const apr = comparableApyOf(pool) * Math.min(1, now.apy / pool.apy);
      if (apr < minApr) return `Nachgeprüft bringt er nur etwa ${percentText(apr)}`;
    }
    return priceDoubt(look.gap, target.fee, [[pair, undefined]])?.text;
  }

  /** A read of a Solana position: gone or unreadable for good is a failure, no answer of a node is tried again. */
  private async solanaAnswer<T>(read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (error) {
      throw error instanceof SolanaPositionError ? new BotError(error.message, silence(error)) : new BotNoAnswer(`Solana antwortet gerade nicht (${errorText(error)}).`);
    }
  }

  /**
   * The way of a move to another chain, asked before the old position is closed: each token of the old pair has its
   * own asset in the new pool (WETH → WETH, WBTC → cbBTC), the wallet has gas there, and Relay quotes a route for
   * what the position holds now (its fees count to the costs). A text says why not.
   */
  private async crossRoute(
    bot: SwitchBot,
    fromChain: string,
    tokens: readonly string[],
    view: PositionView,
    target: MoveTarget,
  ): Promise<{ bridges: MoveBridge[]; bridgeUsd: number; lines: string[] } | string> {
    const relay = this.hooks.bridge?.relay;
    const toChain = target.chainId;
    const where = chainLabel(toChain);
    if (!relay) return 'Die Bridge ist in der App nicht da.';
    if (!isDexId(target.dex)) return `${target.dex} kennt diese App nicht.`;
    let info: Awaited<ReturnType<Trader['poolInfo']>>;
    try {
      info = await this.hooks.trader.poolInfo({
        chainId: toChain,
        dex: target.dex,
        tokens: target.tokens,
        ...(target.fee !== undefined ? { fee: target.fee } : {}),
        ...(target.tickSpacing !== undefined ? { tickSpacing: target.tickSpacing } : {}),
        ...(target.feePool ? { feePool: true } : {}),
        ...(target.address ? { address: target.address } : {}),
      });
    } catch (error) {
      return `Der Pool auf ${where} ist gerade nicht lesbar (${errorText(error)}).`;
    }
    const metas = await Promise.all(tokens.slice(0, 2).map((token) => this.meta(fromChain, token)));
    const pairs = moveTokenPairs(
      metas.map((meta) => ({ address: meta.address!, symbol: meta.symbol, decimals: meta.decimals })),
      [info.token0, info.token1],
    );
    if (!pairs) return `${metas.map((meta) => meta.symbol).join('/')} passt nicht eins zu eins zu ${info.token0.symbol}/${info.token1.symbol} auf ${where}.`;
    const gasThere = await this.hasGas(toChain).catch(() => undefined);
    if (gasThere === undefined) return `${where} antwortet gerade nicht: Ob dort Gas für die neue Position liegt, ist unbekannt.`;
    if (!gasThere) {
      return `Auf ${where} fehlt ${chainInfo(toChain)?.gasSymbol ?? 'ETH'} für das Gas der neuen Position: der Gas-Wächter oder die Bridge bringt welches hin.`;
    }
    const engine = this.engine();
    const held = [view.amount0 + view.fees0, view.amount1 + view.fees1];
    const prices = [view.usd0, view.usd1];
    const bridges: MoveBridge[] = [];
    const lines: string[] = [];
    let bridgeUsd = 0;
    for (const [index, [from, to]] of pairs.entries()) {
      bridges.push({ from: { ...from, amount: '0' }, to: { address: to.address, symbol: to.symbol, decimals: to.decimals } });
      const amount = toUnits(held[index] ?? 0, from.decimals);
      const value = (held[index] ?? 0) * (prices[index] ?? 0);
      if (amount <= 0n || value < MOVE_BRIDGE_MIN_USD) continue;
      let quote: BridgeQuote;
      try {
        await this.hooks.bridge!.checkCalm(fromChain, toChain);
        quote = await relay.quote({
          user: engine.address,
          recipient: engine.address,
          fromChainId: fromChain,
          toChainId: toChain,
          fromToken: from.address,
          toToken: to.address,
          amount,
          slippagePercent: bot.slippagePercent,
        });
      } catch (error) {
        return isSilence(error) ? `Ob Relay ${from.symbol} nach ${where} bringt, ist gerade offen (${errorText(error)}).` : `Relay findet gerade keinen Weg für ${from.symbol} nach ${where} (${errorText(error)}).`;
      }
      const fee = quote.usdIn !== undefined && quote.usdOut !== undefined ? Math.max(0, quote.usdIn - quote.usdOut) : value * CROSS_BRIDGE_SHARE;
      bridgeUsd += fee;
      lines.push(
        `Mit Relay: ${formatAmount(amount, from.decimals)} ${from.symbol} → ${formatAmount(quote.amountOut, to.decimals)} ${to.symbol} auf ${where}, Gebühren etwa ${dollarText(fee)}${quote.seconds ? `, etwa ${quote.seconds} s` : ''}.`,
      );
    }
    return { bridges, bridgeUsd, lines };
  }

  /** A move under way: the exit finishes, then the new position is opened with what it paid. */
  private async continueMove(bot: SwitchBot, state: BotState, move: PoolMove, now: number, ctx: StepContext): Promise<void> {
    const engine = this.engine();
    if (move.phase === 'exit') {
      const slot = engine.status().slots.find((entry) => entry.id === move.slotId);
      if (slot) {
        if (slot.bot?.exited || engine.exitPending(move.slotId)) {
          state.note = `Umzug ${move.title}: die Position wird aufgelöst (Fortschritt im Protokoll der Position).`;
          state.nextAt = now + MOVE_LOOK_MS;
          if (ctx.confirmed) throw new BotSkip(state.note);
          return;
        }
        // the exit is not asked for any more and did not happen (the position stopped with an error): nothing moved
        state.move = undefined;
        state.betterSince = now;
        state.note = `Umzug ${move.title} abgebrochen: die Position wurde nicht aufgelöst${slot.error ? ` (${slot.error})` : ''}. Sie bleibt, wie sie ist.`;
        this.tell(bot, state.note);
        return;
      }
      const ended = engine.status().ended.find((entry) => entry.id === move.slotId && entry.endedAt >= move.at);
      // the old position's own tokens (on another chain the new pool's tokens have other addresses)
      const own = move.fromTokens ?? move.target.tokens;
      const paid = ended?.paid?.filter((token) => own.some((address) => address.toLowerCase() === token.address.toLowerCase()));
      if (!paid?.length) {
        state.move = undefined;
        state.done = true;
        state.note = `Umzug ${move.title} abgebrochen: die Position ist nicht mehr in der App, ohne dass das Auflösen Token des Paars meldete. Was sie hatte, liegt im Wallet.`;
        this.tell(bot, state.note);
        return;
      }
      move.paid = paid;
      const paidText = paid.map((token) => `${formatAmount(BigInt(token.amount), token.decimals)} ${token.symbol}`).join(' + ');
      if (move.bridges && move.fromChainId && move.fromChainId !== move.target.chainId) {
        for (const item of move.bridges) item.from.amount = paid.find((token) => token.address.toLowerCase() === item.from.address.toLowerCase())?.amount ?? '0';
        move.phase = 'bridge';
        this.saveState(bot.id, state);
        this.log(bot, 'info', `Umzug ${move.title}: aufgelöst, ${paidText} im Wallet. Jetzt mit Relay nach ${chainLabel(move.target.chainId)}.`);
      } else {
        move.phase = 'create';
        this.saveState(bot.id, state);
        this.log(bot, 'info', `Umzug ${move.title}: aufgelöst, ${paidText} im Wallet. Jetzt die neue Position.`);
      }
    }
    if (move.phase === 'bridge') return this.bridgeMoved(bot, state, move, now, ctx);
    await this.createMoved(bot, state, move, now, ctx);
  }

  /**
   * A move to another chain: each token of the pair goes over with Relay (one deposit per look, kept before it is
   * sent), the bot waits until it arrived (by the wallet's balance there, or Relay's state), then opens the new
   * position with what arrived. A token that cannot be sent stays on the old chain; if nothing gets over, the position
   * goes back into its old pool.
   */
  private async bridgeMoved(bot: SwitchBot, state: BotState, move: PoolMove, now: number, ctx: StepContext): Promise<void> {
    const fromChain = move.fromChainId!;
    const toChain = move.target.chainId;
    const where = chainLabel(toChain);
    const items = move.bridges ?? [];
    for (const item of items) {
      if (item.state === 'sending') await this.settleMoveSend(fromChain, item);
      if (item.state === 'sent') await this.followMoveBridge(bot, move, toChain, item, now);
    }
    this.saveState(bot.id, state);
    const next = items.find((item) => item.state === undefined);
    if (next) return this.sendMoveBridge(bot, state, move, next, now, ctx);
    const open = items.filter((item) => item.state === 'sent' || item.state === 'sending');
    if (open.length) {
      state.note = `Umzug ${move.title}: ${open.map((item) => item.from.symbol).join(' und ')} ${open.length === 1 ? 'ist' : 'sind'} mit Relay unterwegs nach ${where}.`;
      state.nextAt = now + MOVE_LOOK_MS;
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    const label = (amount: string, token: { decimals: number; symbol: string }) => `${formatAmount(BigInt(amount), token.decimals)} ${token.symbol}`;
    const arrived = items.filter((item) => item.state === 'arrived' && BigInt(item.arrived ?? '0') > 0n);
    // what Relay gave back or could not take (dust under a dollar is not worth telling)
    const left = items.filter((item) => item.state === 'refund' || (item.state === 'skipped' && (item.tries ?? 0) >= MOVE_BRIDGE_TRIES));
    const leftText = left.map((item) => label(item.from.amount, item.from)).join(' + ');
    if (!arrived.length) {
      if (move.back) {
        // nothing went over: the tokens are on the old chain, the position goes back into its old pool
        const back = move.back;
        move.title = `${move.title} (zurück in ${back.name})`;
        move.target = back;
        move.fromChainId = undefined;
        move.fromTokens = undefined;
        move.bridges = undefined;
        move.back = undefined;
        move.phase = 'create';
        this.saveState(bot.id, state);
        this.log(bot, 'warnung', `Umzug nach ${where}: nichts kam mit Relay hinüber. Die Position kommt zurück in ${back.name} auf ${chainLabel(fromChain)}.`);
        this.tell(bot, `Die Bridge nach ${where} ging nicht: ${bot.pair} kommt zurück in ${back.name} auf ${chainLabel(fromChain)}.`);
        return this.createMoved(bot, state, move, now, ctx);
      }
      state.move = undefined;
      state.nextAt = now + SWITCH_CHECK_MS;
      state.note = `Umzug ${move.title} abgebrochen: nichts kam mit Relay nach ${where}. ${leftText || 'Die Token'} liegen auf ${chainLabel(fromChain)} im Wallet.`;
      this.tell(bot, state.note);
      return;
    }
    if (left.length) {
      const text = `Umzug ${move.title}: ${leftText} blieb auf ${chainLabel(fromChain)} im Wallet (Relay hat es nicht hinübergebracht); die neue Position bekommt, was ankam.`;
      this.log(bot, 'warnung', text);
      this.tell(bot, text);
    }
    move.paid = arrived.map((item) => ({ address: item.to.address, symbol: item.to.symbol, decimals: item.to.decimals, amount: item.arrived! }));
    move.phase = 'create';
    this.saveState(bot.id, state);
    this.hooks.proven?.mark('crossChain');
    this.log(bot, 'info', `Umzug ${move.title}: ${arrived.map((item) => label(item.arrived!, item.to)).join(' + ')} auf ${where} angekommen. Jetzt die neue Position.`);
    await this.createMoved(bot, state, move, now, ctx);
  }

  /** A deposit whose answer was not saved (the app ended): went it out? The old chain's balance tells. */
  private async settleMoveSend(fromChain: string, item: MoveBridge): Promise<void> {
    const have = await this.balance(fromChain, item.from.address);
    const before = BigInt(item.sentBefore ?? '0');
    const sent = BigInt(item.sent ?? item.from.amount);
    // most of it left the wallet: Relay has it (followed by its request and the balance on the new chain)
    item.state = have <= before - (sent * 98n) / 100n ? 'sent' : undefined;
  }

  /** A token on its way: arrived once the new chain's balance grew by (almost) what Relay said; a refund goes back. */
  private async followMoveBridge(bot: SwitchBot, move: PoolMove, toChain: string, item: MoveBridge, now: number): Promise<void> {
    const have = await this.balance(toChain, item.to.address).catch(() => undefined);
    const got = have === undefined ? 0n : have - BigInt(item.before ?? '0');
    const expected = BigInt(item.expectedOut ?? '0');
    // never more than Relay said (something else may have come in meanwhile)
    const take = (amount: bigint) => {
      const cap = expected > 0n ? (expected * 102n) / 100n : amount;
      item.state = 'arrived';
      item.arrived = (amount > cap ? cap : amount).toString();
    };
    if (expected > 0n && got >= (expected * 97n) / 100n) return take(got);
    const relay = this.hooks.bridge?.relay;
    if (relay && item.requestId) {
      const status = await relay.status({ requestId: item.requestId, statusPath: item.statusPath }).catch(() => undefined);
      if (status?.state === 'success' && got > 0n) return take(got);
      if (status?.state === 'refund') return this.takeMoveRefund(bot, move, item, now);
      if (status?.state === 'failure' && !item.told) {
        item.told = true;
        this.tell(bot, `Umzug ${move.title}: Relay meldet einen Fehler bei ${item.from.symbol} nach ${chainLabel(toChain)}${status.failReason ? ` (${status.failReason})` : ''}. Der Bot wartet auf die Rückerstattung${item.requestId ? `; Auftrag bei relay.link: ${item.requestId}` : ''}.`);
      }
    }
    if (!item.told && item.at !== undefined && now - item.at > MOVE_BRIDGE_WAIT_MS) {
      item.told = true;
      this.tell(bot, `Umzug ${move.title}: ${item.from.symbol} ist seit über einer Stunde mit Relay unterwegs nach ${chainLabel(toChain)} und noch nicht da. Der Bot wartet weiter (Stand bei relay.link${item.depositHash ? `, Transaktion ${item.depositHash.slice(0, 10)}…` : ''}).`);
    }
  }

  /**
   * Relay could not deliver and gave the money back on the old chain: the move goes on once it is there. WETH comes back
   * as ETH: it is wrapped again, for the old pool takes WETH. After an hour without a sign of it the move goes on too.
   */
  private async takeMoveRefund(bot: SwitchBot, move: PoolMove, item: MoveBridge, now: number): Promise<void> {
    const fromChain = move.fromChainId!;
    const sent = BigInt(item.sent ?? item.from.amount);
    const most = (sent * 80n) / 100n;
    item.refundedAt ??= now;
    const have = await this.balance(fromChain, item.from.address);
    const back = have - (BigInt(item.sentBefore ?? '0') - sent);
    if (item.coinBefore !== undefined && back < most) {
      const came = (await this.balance(fromChain, NATIVE)) - BigInt(item.coinBefore);
      if (came >= most) {
        await this.hooks.trader.wrapNative(fromChain, came < sent ? came : sent, () => undefined);
        this.log(bot, 'info', `Umzug ${move.title}: Relay hat ${item.from.symbol} auf ${chainLabel(fromChain)} als ${chainInfo(fromChain)?.gasSymbol ?? 'ETH'} zurückgegeben, wieder in ${item.from.symbol} umgewandelt.`);
        item.state = 'refund';
        return;
      }
    }
    if (back >= most || now - item.refundedAt > MOVE_BRIDGE_WAIT_MS) item.state = 'refund';
  }

  /** Sends one token of a move to the new chain with Relay: at most what the exit paid and what the wallet holds. */
  private async sendMoveBridge(bot: SwitchBot, state: BotState, move: PoolMove, item: MoveBridge, now: number, ctx: StepContext): Promise<void> {
    const bridge = this.hooks.bridge;
    const fromChain = move.fromChainId!;
    const toChain = move.target.chainId;
    const where = chainLabel(toChain);
    const paid = BigInt(item.from.amount);
    const have = await this.balance(fromChain, item.from.address);
    const amount = paid < have ? paid : have;
    const price = await this.usd(fromChain, item.from.address).catch(() => undefined);
    const value = price !== undefined ? toNumber(amount, item.from.decimals) * price : undefined;
    if (!bridge || amount <= 0n || (value !== undefined && value < MOVE_BRIDGE_MIN_USD)) {
      item.state = 'skipped';
      this.saveState(bot.id, state);
      state.nextAt = now;
      return;
    }
    const label = `${formatAmount(amount, item.from.decimals)} ${item.from.symbol}`;
    const failed = (error: unknown) => {
      item.tries = (item.tries ?? 0) + 1;
      const text = errorText(error);
      if (item.tries >= MOVE_BRIDGE_TRIES && item.state !== 'sending') {
        item.state = 'skipped';
        this.log(bot, 'warnung', `Umzug ${move.title}: ${label} kommt nicht mit Relay nach ${where} (${text}); es bleibt auf ${chainLabel(fromChain)}.`);
      } else {
        state.note = `Umzug ${move.title}: ${label} nach ${where} ging nicht (${text}). Nächster Versuch ${whenText(now + backoffMs(item.tries), now)}.`;
        state.nextAt = now + backoffMs(item.tries);
        this.log(bot, 'warnung', state.note);
      }
      this.saveState(bot.id, state);
    };
    await this.act(bot, state, { ...ctx, mode: ctx.mode === 'test' ? 'test' : 'auto' }, {
      chainId: fromChain,
      title: `${label} mit Relay nach ${where} (Umzug ${move.title})`,
      lines: [],
      usd: value,
      // the position's own tokens (not the wallet's), lying unused until they are over: no limits, no gas limit
      limited: false,
      urgent: true,
      run: async (progress) => {
        let plan: BridgePlan;
        try {
          await bridge.checkCalm(fromChain, toChain);
          plan = await bridge.prepare({
            from: { chainId: fromChain, address: item.from.address, symbol: item.from.symbol, decimals: item.from.decimals },
            to: { chainId: toChain, address: item.to.address, symbol: item.to.symbol, decimals: item.to.decimals },
            amount: formatUnits(amount, item.from.decimals),
            slippagePercent: bot.slippagePercent,
          });
        } catch (error) {
          throw new BotError(`Bridge nach ${where}: ${errorText(error)}`, silence(error));
        }
        this.checkBridge(plan, bot.slippagePercent, price, await this.usd(toChain, item.to.address).catch(() => undefined));
        const before = await this.balance(toChain, item.to.address);
        const asCoin = plan.quote?.refund !== undefined && plan.quote.refund.chainId === fromChain && isNativeToken(plan.quote.refund) && item.from.address !== NATIVE;
        const coin = asCoin ? await this.balance(fromChain, NATIVE) : undefined;
        // kept before the deposit: if the app ends now, the next look sees whether it went out and follows it
        Object.assign(item, {
          state: 'sending',
          sentBefore: have.toString(),
          before: before.toString(),
          sent: amount.toString(),
          coinBefore: coin?.toString(),
          refundedAt: undefined,
          ...(typeof plan.quote?.amountOut === 'bigint' ? { expectedOut: plan.quote.amountOut.toString() } : {}),
          ...(plan.quote?.requestId ? { requestId: plan.quote.requestId } : {}),
          ...(plan.quote?.statusPath ? { statusPath: plan.quote.statusPath } : {}),
          at: Date.now(),
        });
        this.saveState(bot.id, state);
        let result: { depositHash: string };
        try {
          result = await bridge.execute(plan, (text) => progress(text));
        } catch (error) {
          // a deposit that surely did not go out is sent again; else the next look checks the balance
          if (!/Keine Bestätigung/.test(errorText(error))) await this.settleMoveSend(fromChain, item).catch(() => undefined);
          throw error;
        }
        item.state = 'sent';
        item.depositHash = result.depositHash;
        this.saveState(bot.id, state);
        this.hooks.history.add({ at: Date.now(), chainId: fromChain, kind: 'bridge', title: `${label} → ${where}`, detail: `${BOT_KIND_NAMES.switch} · Relay`, hash: result.depositHash, status: 'ok', to: { chainId: toChain } });
        state.nextAt = Date.now() + MOVE_LOOK_MS;
        return { text: `Umzug ${move.title}: ${label} mit Relay nach ${where} geschickt.`, usd: value, hash: result.depositHash };
      },
    }).catch((error: unknown) => {
      if (error instanceof BotSkip) throw error;
      failed(error);
    });
  }

  /** Opens the new position of a move with what the exit paid, then takes it into the app with the old settings. */
  private async createMoved(bot: SwitchBot, state: BotState, move: PoolMove, now: number, ctx: StepContext): Promise<void> {
    const target = move.target;
    const finish = (note: string) => {
      state.move = undefined;
      state.betterId = undefined;
      state.betterSince = undefined;
      state.nextAt = now + SWITCH_CHECK_MS;
      state.note = note;
    };
    if (!isDexId(target.dex)) {
      finish(`Umzug ${move.title} abgebrochen: ${target.dex} kennt diese App nicht. Die Token liegen im Wallet.`);
      this.tell(bot, state.note!);
      return;
    }
    const dex = target.dex;
    const paidOf = (address: string) => BigInt(move.paid?.find((token) => token.address.toLowerCase() === address.toLowerCase())?.amount ?? '0');
    const trader = this.hooks.trader;
    const label = (amount: bigint, token: { decimals: number; symbol: string }) => `${formatAmount(amount, token.decimals)} ${token.symbol}`;
    // the second step of a move the user already confirmed (or that runs on its own): no new proposal
    await this.act(bot, state, { ...ctx, mode: ctx.mode === 'test' ? 'test' : 'auto' }, {
      chainId: target.chainId,
      title: `${bot.pair} in ${target.name} anlegen`,
      lines: [],
      usd: move.usd,
      limited: false,
      // the tokens lie unused in the wallet: the new position does not wait for the gas limit
      urgent: true,
      run: async (progress, signed) => {
        const info = await trader.poolInfo({
          chainId: target.chainId,
          dex,
          tokens: target.tokens,
          ...(target.fee !== undefined ? { fee: target.fee } : {}),
          ...(target.tickSpacing !== undefined ? { tickSpacing: target.tickSpacing } : {}),
        ...(target.feePool ? { feePool: true } : {}),
          ...(target.address ? { address: target.address } : {}),
        });
        const paid0 = paidOf(info.token0.address);
        const paid1 = paidOf(info.token1.address);
        const [balance0, balance1] = await Promise.all([this.balance(target.chainId, info.token0.address), this.balance(target.chainId, info.token1.address)]);
        const sqrt = Number(info.sqrtPriceX96) / 2 ** 96;
        const price1Per0 = sqrt * sqrt;
        const { amount0, amount1 } = moveAmounts(paid0, paid1, balance0, balance1, price1Per0);
        // a try before may have opened the position already (its answer got lost): then the tokens are gone
        const paidValue = Number(paid0) * price1Per0 + Number(paid1);
        const haveValue = Number(amount0) * price1Per0 + Number(amount1);
        if (paidValue > 0 && haveValue < paidValue * 0.5) {
          throw new MoveGone(`Im Wallet ist nur noch ${label(amount0, info.token0)} + ${label(amount1, info.token1)} von ${label(paid0, info.token0)} + ${label(paid1, info.token1)}`);
        }
        const plan = await trader.planCreate({
          info,
          amount0: amount0 > 0n ? formatUnits(amount0, info.token0.decimals) : '',
          amount1: amount1 > 0n ? formatUnits(amount1, info.token1.decimals) : '',
          rangePercent: move.rangePercent,
          stake: move.stake,
          ...(typeof move.settings.slippagePercent === 'number' ? { slippagePercent: move.settings.slippagePercent } : {}),
        });
        // the look at the pool before the exit may be minutes old (over a bridge, or after a restart, hours)
        if (plan.priceDoubt) {
          state.retryAt = Date.now() + MOVE_WAIT_MS;
          throw new BotSkip(`Umzug ${move.title}: Die neue Position wartet, ihre Token liegen im Wallet. ${plan.priceDoubt}.`);
        }
        let result: Awaited<ReturnType<Trader['create']>>;
        try {
          result = await trader.create(plan, progress, keepTx(signed));
        } catch (error) {
          const text = errorText(error);
          const open = /Keine Bestätigung/.test(text);
          throw new BotError(`Anlegen in ${target.name} ${open ? `noch ohne Ergebnis (${text}). Der Bot sieht nach, ob die Position trotzdem da ist.` : `hat nicht geklappt (${text}). Die Token liegen im Wallet; der Bot versucht es wieder.`}`, silence(error));
        }
        // from here on nothing may throw: the position exists, a second try would open another one
        const id = positionLabel(result.tokenId);
        const rest = [result.rest0 > 0n ? label(result.rest0, info.token0) : '', result.rest1 > 0n ? label(result.rest1, info.token1) : ''].filter(Boolean);
        const into = await this.takeMoved(bot, move, dex, result.tokenId, result.hash);
        return {
          text:
            `${bot.pair} ist umgezogen: neue Position #${id} in ${target.name}${result.staked ? ', gestakt' : ''}` +
            `${rest.length ? `; Rest im Wallet ${rest.join(' + ')}` : ''}.${into}`,
          usd: move.usd,
          hash: result.hash,
        };
      },
      after: (outcome) => {
        if (outcome === 'done') finish(state.note ?? `${bot.pair} ist umgezogen.`);
      },
    }).catch((error: unknown) => {
      if (!(error instanceof MoveGone)) throw error;
      finish(`Umzug ${move.title}: ${error.message}. Die neue Position wurde wohl schon angelegt; „Anlegen“ → „In der Wallet suchen“ im Reiter Positionen findet sie.`);
      this.tell(bot, state.note!);
    });
  }

  /** The new position of a move into the app, with the settings, bots and record of the old one. Returns what did not work. */
  private async takeMoved(bot: SwitchBot, move: PoolMove, dex: DexId, tokenId: string, hash: string): Promise<string> {
    const { target } = move;
    const engine = this.engine();
    this.hooks.history.add({ at: Date.now(), chainId: target.chainId, kind: 'position', title: `Position #${positionLabel(tokenId)} ${bot.pair} angelegt`, detail: `${BOT_KIND_NAMES.switch} · ${target.name}`, hash, status: 'ok' });
    try {
      const added = await engine.addPosition(target.chainId, tokenId, dex);
      try {
        engine.updatePosition(added.id, move.settings);
      } catch (error) {
        this.log(bot, 'warnung', `Einstellungen der alten Position nicht übernommen (${errorText(error)}): bitte in der Positionskarte prüfen.`);
      }
      this.retarget(move.slotId, added.id);
      // the position goes on in the other pool: its profit or loss too
      engine.follow(added.id, move.slotId);
      return '';
    } catch (error) {
      return ` Sie ist nicht in der App (${errorText(error)}): füge sie im Reiter Positionen unter „Anlegen“ mit der Nummer hinzu.`;
    }
  }

  /** The app ended while the new position of a move was opened: its receipt names it, and the move is done. */
  private async settleMint(bot: SwitchBot, state: BotState, move: PoolMove, receipt: TransactionReceipt, now: number): Promise<boolean> {
    const { target } = move;
    const dex = target.dex as DexId;
    const tokenId = this.hooks.trader.openedIn(target.chainId, dex, receipt);
    const into = tokenId === undefined ? ' „Anlegen“ → „In der Wallet suchen“ im Reiter Positionen findet sie.' : await this.takeMoved(bot, move, dex, tokenId, receipt.hash);
    const text = `${bot.pair} ist umgezogen: neue Position${tokenId === undefined ? '' : ` #${positionLabel(tokenId)}`} in ${target.name}.${into}`;
    state.inFlight = undefined;
    state.failures = 0;
    state.lastError = undefined;
    state.move = undefined;
    state.betterId = undefined;
    state.betterSince = undefined;
    state.nextAt = now + SWITCH_CHECK_MS;
    state.note = text;
    recordAction(state, { at: now, test: false, ok: true, text, usd: move.usd, chainId: target.chainId, hash: receipt.hash });
    this.tell(bot, text);
    return false;
  }

  /** A pool switcher is moving this position (its exit runs or its new position is not open yet). */
  private moving(slotId: string): boolean {
    return this.list().some((other) => other.kind === 'switch' && other.enabled && this.state(other.id).move?.slotId === slotId);
  }

  /**
   * The position of a protection or a pool switcher is not in the app any more (`reason`: why it left). Rebalanced on
   * another device it comes back as a new one within minutes (`follow`): so long the bot waits. Then it ends and says so,
   * unless the user or the app itself took the position out.
   */
  private withoutPosition(bot: GuardBot | SwitchBot, state: BotState, now: number, ctx: StepContext, reason = ''): void {
    const what = bot.kind === 'guard' ? 'Der Schutz' : 'Der Pool-Wechsler';
    const where = reason === 'leer' ? 'Die Position ist leer.' : 'Die Position ist nicht mehr in der App.';
    const own = /aufgelöst|von Hand/.test(reason);
    const until = (state.lostAt = Math.min(state.lostAt ?? now, now)) + SUCCESSOR_WAIT_MS;
    state.armedAt = undefined;
    if (!own && now < until) {
      state.nextAt = bot.kind === 'switch' ? now + 60_000 : undefined;
      state.note = `${where} ${what} wartet bis ${pointText(until, now)}, ob sie als neue wiederkommt (auf einem anderen Gerät neu aufgestellt).`;
    } else {
      state.done = true;
      state.note = `${where} ${what} ist beendet.`;
      if (!own) this.tell(bot, state.note);
    }
    if (ctx.confirmed) throw new BotSkip(state.note);
  }

  /**
   * A position goes on as another one (`name`), opened anew on another device or on the DEX's page: its protection and
   * its pool switcher go on with it, also if they had ended because it was gone.
   */
  follow(from: string, to: string, name: string): void {
    const followers = this.list().filter((bot) => (bot.kind === 'guard' || bot.kind === 'switch') && bot.slotId === from);
    if (!followers.length) return;
    this.retarget(from, to);
    for (const bot of followers) {
      const state = this.state(bot.id);
      if (state.lostAt !== undefined) state.done = state.lostAt = state.nextAt = undefined;
      state.note = `Die Position geht als ${name} weiter (auf einem anderen Gerät oder beim DEX neu aufgestellt), ${bot.kind === 'guard' ? 'der Schutz' : 'der Pool-Wechsler'} mit ihr.`;
      this.log(bot, 'info', state.note);
      this.saveState(bot.id, state);
    }
  }

  /** A transaction of a bot is out on this chain. */
  sendingOn(chainId: string): boolean {
    return this.list().some((bot) => this.state(bot.id).inFlight?.chainId === chainId);
  }

  /** Bots of a position (protection, switcher) follow it into its new slot after a move. */
  private retarget(from: string, to: string): void {
    let changed = false;
    for (const other of this.list()) {
      if ((other.kind === 'guard' || other.kind === 'switch') && other.slotId === from) {
        other.slotId = to;
        changed = true;
        if (other.kind === 'guard') this.engineOrUndefined()?.holdRebalance(from, undefined);
      }
    }
    if (changed) this.hooks.saveSettings();
  }

  // ---------------------------------------------------------------- gas

  private async stepGas(bot: GasBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    if (!ctx.force && state.nextAt !== undefined && state.nextAt > now) return;
    state.nextAt = now + GAS_CHECK_MS;
    const engine = this.engine();
    const notes: string[] = [];
    // a chain that fails (no route, its node down) leaves the others to their check: the bot protects all of them
    const failures: unknown[] = [];
    for (const chainId of bot.chains) {
      const onSolana = chainId === SOLANA_RELAY_ID;
      const gasSymbol = onSolana ? 'SOL' : (chainInfo(chainId)?.gasSymbol ?? 'ETH');
      const runs = this.planRuns;
      try {
        if (onSolana && this.solana().busy) {
          notes.push('Solana: wartet auf den Bot einer Position');
          state.nextAt = Math.min(state.nextAt, now + 60_000);
          continue;
        }
        // a rebalance that waits for the gas coin is what this bot is for: it buys with money the positions do not hold
        if (engine.chainBusy(chainId) && !engine.chainWaitsForGas(chainId)) {
          notes.push(`${chainLabel(chainId)}: wartet auf einen Rebalance`);
          state.nextAt = Math.min(state.nextAt, now + 60_000);
          continue;
        }
        const [native, price] = await Promise.all([this.balance(chainId, NATIVE), this.usd(chainId, NATIVE)]);
        if (price === undefined) {
          notes.push(`${chainLabel(chainId)}: kein Kurs für ${gasSymbol}`);
          continue;
        }
        const nativeMeta: TokenMeta = { token: NATIVE, symbol: gasSymbol, decimals: onSolana ? 9 : 18 };
        const haveUsd = toNumber(native, nativeMeta.decimals) * price;
        const wantUsd = gasTopUpUsd(haveUsd, bot);
        if (wantUsd === 0) {
          notes.push(`${chainLabel(chainId)}: ${dollarText(haveUsd)} ${gasSymbol}`);
          continue;
        }
        const buyUsd = ctx.mode === 'test' ? wantUsd : Math.min(wantUsd, roomUsd(bot, state, now));
        if (buyUsd < MIN_ACTION_USD) {
          this.limitReached(bot, state, `Wenig ${gasSymbol} auf ${chainLabel(chainId)} (${dollarText(haveUsd)}), aber das Limit des Tages ist erreicht.`, now);
          return;
        }
        // the stablecoin with the most in the wallet pays
        const stable = await this.richestStable(chainId, buyUsd);
        if (!stable) {
          throw new BotSkip(`Wenig ${gasSymbol} auf ${chainLabel(chainId)} (${dollarText(haveUsd)}) und kein Stablecoin mit ${dollarText(buyUsd)} im Wallet zum Nachkaufen.`);
        }
        const amount = toUnits(buyUsd, stable.decimals);
        const plan = await this.botSwap(chainId, stable, nativeMeta, amount, bot.slippagePercent, 1, price, BOT_KIND_NAMES.gas);
        await this.weighGas(chainId, buyUsd, MAX_GAS_SHARE_GAS_BOT);
        await this.act(bot, state, ctx, {
          chainId,
          title: `${formatAmount(amount, stable.decimals)} ${stable.symbol} → ${gasSymbol} auf ${chainLabel(chainId)} (Gas ${dollarText(haveUsd)}, unter ${dollarText(bot.minUsd)})`,
          lines: plan.lines,
          usd: buyUsd,
          limited: true,
          urgent: true,
          buysGas: true,
          run: async (progress, signed) => {
            const result = await plan.run(progress, signed);
            return { text: result.text, usd: buyUsd, hash: result.hash };
          },
          // one chain per pass: after a top-up the next chain comes soon
          after: (outcome) => {
            if (outcome === 'done') state.nextAt = Math.min(state.nextAt ?? now, Date.now() + 60_000);
          },
        });
        return;
      } catch (raw) {
        const error = onSolana ? solanaError(raw) : raw;
        // something went out (or a limit or proposal ends the pass): as before
        if (this.planRuns !== runs || error instanceof BotSkip) throw error;
        failures.push(error);
        notes.push(`${chainLabel(chainId)}: ${errorText(error)}`);
        this.log(bot, 'warnung', `${chainLabel(chainId)}: ${errorText(error)}`);
      }
    }
    // only when no chain could be checked it is a failure of the bot; else the card names the chain
    if (failures.length && failures.length === bot.chains.length) throw failures[0];
    if (failures.length) state.nextAt = Math.min(state.nextAt ?? Infinity, now + 15 * 60_000);
    state.note = notes.join(' · ');
  }

  // ---------------------------------------------------------------- vaults

  private async stepYield(bot: YieldBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    if (!ctx.force && state.nextAt !== undefined && state.nextAt > now) return;
    if (bot.chainId === SOLANA_RELAY_ID) return this.stepSolanaYield(bot, state, now, ctx);
    const { chainId } = bot;
    if (this.engine().chainBusy(chainId)) {
      state.note = 'Wartet, bis der Rebalance einer Position auf der Chain fertig ist.';
      state.nextAt = now + 2 * 60_000;
      return;
    }
    const finder = this.hooks.finder();
    if (!finder.updatedAt || now - finder.updatedAt > FINDER_MAX_AGE_MS) this.hooks.refreshFinder(FINDER_MAX_AGE_MS);
    if (!finder.vaults.length) {
      state.note = 'Wartet auf die Daten des Vault-Finders (DefiLlama).';
      state.nextAt = now + 10 * 60_000;
      return;
    }
    state.nextAt = now + YIELD_CHECK_MS;
    const meta = await this.meta(chainId, bot.token);
    const price = await this.usd(chainId, bot.token);
    if (price === undefined) throw await this.noPrice(chainId, bot.token, `Kein Kurs für ${meta.symbol} auf ${chainLabel(chainId)}.`);
    const skip = (state.skip ??= {});
    for (const [id, until] of Object.entries(skip)) if (until <= now) delete skip[id];
    // what lies idle in the wallet, and in the vault the bot parks in
    // "0" keeps nothing like an empty field (parseAmount takes only amounts above 0)
    const keepText = storedAmount(bot.keep);
    const keep = keepText && Number(keepText) > 0 ? parseAmount(keepText, meta.decimals) : 0n;
    const spendable = await this.spendable(chainId, meta);
    const idle = spendable > keep ? spendable - keep : 0n;
    let parked: VaultInfo | undefined;
    // only its own shares: a portfolio trader or the user may hold shares of the same vault
    let own = 0n;
    if (state.vault) {
      parked = await this.hooks.vaults.inspect(chainId, state.vault.address, meta.address);
      own = this.yieldShares(bot, state.vault, parked);
      if (own === 0n) {
        // the user took it out: the bot starts from the wallet
        state.vault = undefined;
        parked = undefined;
      }
    }
    const idleUsd = toNumber(idle, meta.decimals) * price;
    const parkedUsd = parked ? toNumber(sharesWorth(own, parked), meta.decimals) * price : 0;
    if (state.vault) {
      // the card shows what lies where at which rate
      state.vault.valueUsd = round2(parkedUsd);
      const current = this.vaultChoices(bot, state).find((choice) => choice.id === state.vault!.id);
      if (current) state.vault.apy = round2(current.apy);
    }
    const moveGasUsd = (await this.gasToWeigh(chainId, MOVE_GAS)) ?? 0;
    for (let attempt = 0; attempt < 3; attempt++) {
      const choices = this.vaultChoices(bot, state);
      const step = yieldStep({ bot, state, choices, idleUsd, parkedUsd, moveGasUsd, now });
      if (step.kind === 'stay') {
        state.note = step.note;
        return;
      }
      const target = choices.find((choice) => choice.id === step.into.id)!;
      let info: VaultInfo;
      try {
        info = await this.vaultInfo(chainId, target.vault, meta.address!);
      } catch (error) {
        // (nobody answered: the vault is no worse for it, the bot looks again in a few minutes)
        if (isSilence(error)) throw error;
        skip[target.id] = now + YIELD_SKIP_MS;
        this.log(bot, 'info', `${target.name} (${target.protocol}) übersprungen: ${shortError(error)}`);
        continue;
      }
      const dear = this.tooDear(info, target.apy);
      if (dear && target.id === state.vault?.id) {
        // its money lies there since before the app knew the fee: nothing more goes in, and it is not chased out either
        state.note = `Freies Geld bleibt im Wallet. ${dear}`;
        return;
      }
      if (dear) {
        skip[target.id] = now + YIELD_SKIP_MS;
        this.log(bot, 'info', `${target.name} (${target.protocol}) übersprungen: ${dear}`);
        continue;
      }
      if (step.kind === 'deposit') {
        let amount = idle;
        if (ctx.mode !== 'test') {
          const cut = this.cutToRoom(bot, state, amount, meta.decimals, price, now);
          if (cut === undefined) {
            this.limitReached(bot, state, 'Das Limit des Tages ist erreicht: der Bot parkt morgen weiter.', now);
            return;
          }
          amount = cut;
        }
        const plan = await this.hooks.vaults.planDeposit(info, formatUnits(amount, meta.decimals));
        if (plan.warnings.some((warning) => /gesperrt/i.test(warning))) {
          skip[target.id] = now + YIELD_SKIP_MS;
          this.log(bot, 'info', `${target.name} übersprungen: ${plan.warnings.join(' ')}`);
          continue;
        }
        const usdValue = toNumber(amount, meta.decimals) * price;
        await this.act(bot, state, ctx, {
          chainId,
          title: `${formatAmount(amount, meta.decimals)} ${meta.symbol} in ${target.name} (${target.protocol}, ${percentText(target.apy)}) parken`,
          lines: [...plan.lines, ...plan.warnings.map((warning) => `⚠ ${warning}`)],
          usd: usdValue,
          limited: true,
          run: async (progress, signed) => {
            const { parked, note } = this.parking(bot, state, target.vault, info, target.apy, plan.shares, usdValue);
            const result = await this.hooks.vaults.deposit(plan, progress, keepTx(signed, { parked }, note));
            this.bookParked(bot, state, chainId, parked, result.shares);
            const text = `${formatAmount(amount, meta.decimals)} ${meta.symbol} in ${target.name} geparkt (${target.protocol}, ${percentText(target.apy)})`;
            this.hooks.history.add({ at: Date.now(), chainId, kind: 'vault', title: text, detail: `${BOT_KIND_NAMES.yield} · ${target.protocol}`, hash: result.hash, status: 'ok' });
            return { text, usd: usdValue, hash: result.hash };
          },
        });
        return;
      }
      // move everything to the better vault: out of the old one, then into the new one in the same pass. The money
      // parked already moves whole (it is the bot's own; split by the limit of an action, a large sum could never
      // switch); what lies idle in the wallet comes along only within the limits, like a deposit
      const from = parked!;
      const fromName = state.vault?.name ?? from.name;
      let idleAlong = idle;
      if (ctx.mode !== 'test' && idle > 0n) idleAlong = this.cutToRoom(bot, state, idle, meta.decimals, price, now) ?? 0n;
      const total = sharesWorth(own, from) + idleAlong;
      const usdValue = toNumber(total, meta.decimals) * price;
      const out = await this.hooks.vaults.planWithdraw(from, true, '', false, own);
      await this.act(bot, state, ctx, {
        chainId,
        title: `Von ${fromName} nach ${target.name} wechseln (${target.protocol}, ${percentText(target.apy)}, ≈ ${dollarText(step.gain)} mehr im Monat)`,
        lines: [...out.lines, `Danach in ${target.name} einzahlen (${target.protocol}, ${percentText(target.apy)})`, ...out.warnings.map((warning) => `⚠ ${warning}`)],
        usd: usdValue,
        limited: false,
        run: async (progress, signed) => {
          const withdrawn = await this.hooks.vaults.withdraw(out, progress, keepTx(signed, { out: { vault: from.address, asset: meta.address! } }));
          // what the vault did not give back (lent out) stays its own; the user sees it under "Meine Vaults"
          if (withdrawn.burned < own) this.log(bot, 'info', `${fromName} gab nicht alles frei: ${formatAmount(own - withdrawn.burned, from.decimals)} Anteile bleiben dort (siehe „Meine Vaults“).`);
          // the interest of the old vault (known since 1.30.1) stays in the bot's sum
          const old = state.vault;
          const earned = (old?.earnedUsd ?? 0) + (old?.inUsd !== undefined && withdrawn.burned >= own ? toNumber(withdrawn.received, meta.decimals) * price - old.inUsd : 0);
          state.vault = undefined;
          // (the money is out: an app that ends now must not look for it in the old vault)
          this.saveState(bot.id, state);
          this.hooks.history.add({ at: Date.now(), chainId, kind: 'vault', title: `${formatAmount(withdrawn.received, meta.decimals)} ${meta.symbol} aus ${fromName} abgehoben`, detail: BOT_KIND_NAMES.yield, hash: withdrawn.hash, status: 'ok' });
          this.reserve = undefined;
          const fresh = await this.hooks.vaults.inspect(chainId, info.address, meta.address);
          const available = await this.spendable(chainId, meta);
          const free = available > keep ? available - keep : 0n;
          // what came out of the old vault and what may come along from the wallet, never more
          const amount = free < withdrawn.received + idleAlong ? free : withdrawn.received + idleAlong;
          const plan = await this.hooks.vaults.planDeposit(fresh, formatUnits(amount, meta.decimals));
          const { parked: into, note } = this.parking(bot, state, target.vault, fresh, target.apy, plan.shares, toNumber(amount, meta.decimals) * price);
          const result = await this.hooks.vaults.deposit(plan, progress, keepTx(signed, { parked: into }, note));
          this.bookParked(bot, state, chainId, into, result.shares);
          state.vault!.earnedUsd = round2(earned);
          const text = `${formatAmount(amount, meta.decimals)} ${meta.symbol} von ${fromName} nach ${target.name} gewechselt (${percentText(target.apy)})`;
          this.hooks.history.add({ at: Date.now(), chainId, kind: 'vault', title: text, detail: `${BOT_KIND_NAMES.yield} · ${target.protocol}`, hash: result.hash, status: 'ok' });
          return { text, usd: usdValue, hash: result.hash };
        },
      });
      return;
    }
    state.note = 'Die besten Vaults bestanden die Prüfung nicht; der Bot versucht es später wieder.';
    state.nextAt = now + 30 * 60_000;
  }

  /**
   * The yield optimizer on Solana: idle dollars go into Jupiter Lend (src/solana/lending.ts), a swap into its share
   * token at exactly its worth. There is one place per dollar token, so it never moves.
   */
  private async stepSolanaYield(bot: YieldBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    const solana = this.solana();
    if (solana.busy) {
      state.note = 'Wartet, bis der Bot einer Solana-Position fertig ist.';
      state.nextAt = now + 2 * 60_000;
      return;
    }
    state.nextAt = now + YIELD_CHECK_MS;
    const meta = await this.meta(bot.chainId, bot.token);
    let lend: SolLend | undefined;
    try {
      lend = (await solana.lend()).find((entry) => entry.asset === bot.token);
    } catch (error) {
      throw new BotNoAnswer(`Jupiter antwortet gerade nicht (${errorText(error)}).`);
    }
    if (!lend) throw new BotSkip(`Jupiter Lend nimmt ${meta.symbol} gerade nicht.`);
    const price = await this.usd(bot.chainId, bot.token);
    // (Jupiter prices every token that trades: none is an answer that never came)
    if (price === undefined) throw new BotNoAnswer(`Kein Kurs für ${meta.symbol} auf Solana.`);
    const share = await this.meta(bot.chainId, lend.mint);
    const shareUsd = lend.sharePrice * price;
    if (state.vault) {
      // only its own shares: the user may hold more of them, or have taken some out
      const held = await solana.balance(lend.mint);
      const own = BigInt(state.vault.shares ?? '0');
      const left = held < own ? held : own;
      if (left < own) this.leftVault(state, left);
      if (state.vault) {
        state.vault.valueUsd = round2(toNumber(left, share.decimals) * shareUsd);
        state.vault.apy = round2(lend.apy);
      }
    }
    const spendable = await this.spendable(bot.chainId, meta);
    const keepText = storedAmount(bot.keep);
    const keep = keepText && Number(keepText) > 0 ? parseAmount(keepText, meta.decimals) : 0n;
    const idle = spendable > keep ? spendable - keep : 0n;
    const parked = state.vault ? `Geparkt bei Jupiter Lend (${percentText(lend.apy)}).` : 'Nichts zu parken.';
    if (toNumber(idle, meta.decimals) * price < YIELD_MIN_USD) {
      state.note = parked;
      return;
    }
    if (lend.apy < SOLANA_LEND_MIN_APY) {
      state.note = `${parked} Jupiter Lend zahlt gerade nur ${percentText(lend.apy)}: der Bot zahlt nichts Neues ein.`;
      return;
    }
    let amount = idle;
    if (ctx.mode !== 'test') {
      const cut = this.cutToRoom(bot, state, amount, meta.decimals, price, now);
      if (cut === undefined) {
        this.limitReached(bot, state, 'Das Limit des Tages ist erreicht: der Bot parkt morgen weiter.', now);
        return;
      }
      amount = cut;
    }
    const plan = await this.botSwap(bot.chainId, meta, share, amount, bot.slippagePercent, price, shareUsd, BOT_KIND_NAMES.yield);
    const usd = toNumber(amount, meta.decimals) * price;
    await this.act(bot, state, ctx, {
      chainId: bot.chainId,
      title: `${amountOf(amount, meta)} ${meta.symbol} bei Jupiter Lend parken (${percentText(lend.apy)})`,
      lines: [...plan.lines, `${lend.symbol} ist dein Anteil: sein Wert in ${meta.symbol} wächst mit den Zinsen, „Zurück“ an der Solana-Karte tauscht ihn wieder.`],
      usd,
      limited: true,
      run: async (progress, signed) => {
        const result = await plan.run(progress, signed);
        this.bookSolanaLend(state, lend, result.received, usd);
        return { text: `${amountOf(amount, meta)} ${meta.symbol} bei Jupiter Lend geparkt (${percentText(lend.apy)})`, usd, hash: result.hash };
      },
    });
  }

  /** What went into Jupiter Lend joins the bot's own shares. */
  private bookSolanaLend(state: BotState, lend: Pick<SolLend, 'mint' | 'apy'>, received: bigint, usd: number): void {
    const before = state.vault?.address === lend.mint ? state.vault : undefined;
    state.vault = {
      id: `jupiter-lend-${lend.mint}`,
      address: lend.mint,
      name: 'Jupiter Lend',
      protocol: 'Jupiter Lend',
      shares: (BigInt(before?.shares ?? '0') + received).toString(),
      inUsd: round2((before?.inUsd ?? 0) + usd),
      valueUsd: round2((before?.valueUsd ?? 0) + usd),
      apy: round2(lend.apy),
      ...(before?.earnedUsd !== undefined ? { earnedUsd: before.earnedUsd } : {}),
    };
  }

  /** The user took shares out: what went in counts down with them, all gone ends the bot's part. */
  private leftVault(state: BotState, left: bigint): void {
    const vault = state.vault!;
    const own = BigInt(vault.shares ?? '0');
    if (left === 0n || own === 0n) {
      state.vault = undefined;
      return;
    }
    const part = Number(left) / Number(own);
    vault.shares = left.toString();
    vault.inUsd = round2((vault.inUsd ?? 0) * part);
  }

  /** Vaults the yield bot may use: the app can deposit, the token and chain match, enough TVL and days of data. */
  private vaultChoices(bot: YieldBot, state: BotState): (VaultChoice & { vault: FinderVault })[] {
    const token = bot.token.toLowerCase();
    return this.hooks
      .finder()
      .vaults.filter(
        (vault) =>
          vault.deposit &&
          vault.chainId === bot.chainId &&
          vault.asset?.toLowerCase() === token &&
          vault.tvlUsd >= bot.minTvlUsd &&
          (vault.days === undefined || vault.days >= YIELD_MIN_DAYS) &&
          !state.skip?.[vault.id],
      )
      .map((vault) => ({ id: vault.id, name: vault.name, protocol: vault.protocol, apy: countedApy(vault, bot.withRewards), tvlUsd: vault.tvlUsd, vault }));
  }

  /** The vault's address (DefiLlama's details) and its check on chain (ERC-4626 of the token, money in it). */
  private async vaultInfo(chainId: string, vault: FinderVault, token: string): Promise<VaultInfo> {
    const address = (await this.hooks.poolDetails.details(vault.id)).address;
    if (!address) throw new BotError('DefiLlama nennt keine Adresse des Vaults.');
    return this.hooks.vaults.inspect(chainId, address, token);
  }

  /** Why a bot leaves a vault alone that keeps a part of the money: it goes in and out often, the fee eats the yield. */
  private tooDear(info: VaultInfo, apy: number): string | undefined {
    if (!info.cost || roundTrip(info.cost) <= BOT_VAULT_COST) return undefined;
    const wait = costEarnedIn(info.cost, apy);
    return `Der Vault behält ${vaultCostText(info.cost)}${wait ? `, das ist erst nach ${wait} verdient` : ''}.`;
  }

  /** What the bot parks in a vault, for its record in flight and its book. "Meine Vaults" shows the vault from then on. */
  private parking(bot: YieldBot | PortfolioBot | ParkingBot, state: BotState, vault: FinderVault, info: VaultInfo, apy: number, shares: bigint, usd: number): { parked: NonNullable<BotInFlight['parked']>; note: () => void } {
    let before = 0n;
    if (bot.kind === 'portfolio') before = state.portfolio?.cash ? this.cashShares(state.portfolio.cash, info) : 0n;
    // more into the same vault adds to its own shares
    else if (state.vault && state.vault.address.toLowerCase() === info.address.toLowerCase()) before = state.vault.shares !== undefined ? BigInt(state.vault.shares) : bot.kind === 'yield' ? this.yieldShares(bot, state.vault, info) : 0n;
    const { address: asset, symbol: assetSymbol, decimals: assetDecimals } = info.asset;
    const entry = { address: info.address, name: vault.name, protocol: vault.protocol, poolId: vault.id, asset, assetSymbol, assetDecimals };
    return {
      parked: { vault: entry, apy: round2(apy), before: before.toString(), shares: shares.toString(), usd },
      note: () => this.hooks.vaultBook.add({ ...entry, chainId: info.chainId, project: vault.project, shareDecimals: info.decimals, apy: vault.apy }),
    };
  }

  /** Money that went into a vault, into the bot's book. */
  private bookParked(bot: BotSettings, state: BotState, chainId: string, { vault, apy, before, usd }: NonNullable<BotInFlight['parked']>, added: bigint): void {
    const shares = (BigInt(before) + added).toString();
    if (bot.kind === 'portfolio' && state.portfolio) {
      const book = state.portfolio;
      const cash: PortfolioCash = book.cash ?? {
        paper: false,
        chainId,
        name: vault.name,
        protocol: vault.protocol,
        poolId: vault.poolId,
        apy,
        at: Date.now(),
        address: vault.address,
        token: vault.asset,
        symbol: vault.assetSymbol,
        decimals: vault.assetDecimals,
        inUsd: 0,
      };
      cash.inUsd = round2((cash.inUsd ?? 0) + usd);
      cash.valueUsd = round2((cash.valueUsd ?? 0) + usd);
      this.debitSpot(book, chainId, vault.asset, usd);
      cash.shares = shares;
      book.cash = cash;
      return;
    }
    const same = state.vault && state.vault.address.toLowerCase() === vault.address.toLowerCase() ? state.vault : undefined;
    state.vault = {
      id: vault.poolId,
      address: vault.address,
      name: vault.name,
      protocol: vault.protocol,
      shares,
      // a vault of an older app knows nothing of what went in: then only from now on (its value counts as put in)
      inUsd: round2((same ? (same.inUsd ?? same.valueUsd ?? 0) : 0) + usd),
      valueUsd: round2((same?.valueUsd ?? 0) + usd),
      apy,
      earnedUsd: same?.earnedUsd,
    };
    // a new vault ends the wait for a better one; more money into the same vault does not (before 1.53.0 every
    // deposit started the day of waiting anew, and money coming in now and then kept the bot from ever switching)
    if (!same || same.id !== vault.poolId) {
      state.betterId = undefined;
      state.betterSince = undefined;
    }
  }

  // ---------------------------------------------------------------- Merkl rewards

  private async stepHarvest(bot: HarvestBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    // first the swaps of rewards claimed before (a swap failed or waited for the limits)
    if (state.toSwap?.length && ctx.mode !== 'test') {
      const done = await this.swapRewards(bot, state, ctx.progress ?? (() => undefined), now);
      if (done) return;
    }
    if (!ctx.force && state.nextAt !== undefined && state.nextAt > now) {
      state.note ??= `Nächste Ernte ${whenText(state.nextAt, now)}.`;
      return;
    }
    // "Jetzt prüfen" before the planned turn is an extra run: the turn stays where it is
    const early = state.nextAt !== undefined && state.nextAt > now;
    state.nextAt ??= now;
    const requester = this.hooks.requester;
    if (!requester) throw new BotError('Diese Version der App kann Merkl nicht abfragen. Bitte die App aktualisieren.');
    const engine = this.engine();
    const notes: string[] = [];
    const failures: unknown[] = [];
    let busy = false;
    for (const chainId of bot.chains) {
      if (engine.chainBusy(chainId)) {
        notes.push(`${chainLabel(chainId)}: wartet auf einen Rebalance`);
        busy = true;
        continue;
      }
      const runs = this.planRuns;
      try {
        const response = await requester({ method: 'GET', url: merklRewardsUrl(engine.address, chainId), headers: { accept: 'application/json' } }, 20_000).catch((error: unknown) => Promise.reject(new BotNoAnswer(`Merkl antwortet nicht (${errorText(error)}).`)));
        if (response.status === 429 || !response.status || response.status >= 500) throw new BotNoAnswer(`Merkl antwortet nicht (${response.status ? `HTTP ${response.status}` : 'keine Verbindung'}).`);
        if (response.status !== 200) throw new BotError(`Merkl antwortet mit HTTP ${response.status}.`);
        let body: unknown;
        try {
          body = JSON.parse(response.body) as unknown;
        } catch {
          throw new BotNoAnswer('Merkl: unlesbare Antwort.');
        }
        const { root, rewards } = parseMerklRewards(body, chainId, engine.address);
        if (!rewards.length) {
          notes.push(`${chainLabel(chainId)}: keine Rewards`);
          continue;
        }
        const distributor = this.hooks.contracts.merklDistributor ?? MERKL_DISTRIBUTOR;
        const provider = this.hooks.wallet.provider(chainId);
        const { root: onChainRoot, open } = await openMerklRewards(provider, distributor, engine.address, rewards);
        for (const reward of open) if (reward.price === undefined) reward.price = await this.usdOfAddress(chainId, reward.token);
        let { take, usd } = claimSelection(open, bot.minUsd);
        if (!take.length) {
          notes.push(`${chainLabel(chainId)}: ${dollarText(usd)} offen, holt ab ${dollarText(bot.minUsd)}`);
          continue;
        }
        // the proofs belong to Merkl's tree of now: when Merkl just updated its root, the claim waits a little
        if (root && onChainRoot.toLowerCase() !== root.toLowerCase()) {
          notes.push(`${chainLabel(chainId)}: Merkl aktualisiert gerade, gleich noch einmal`);
          busy = true;
          continue;
        }
        try {
          // a token that refuses its transfer does not hold back the others
          const passed = await simulateMerklClaim(provider, distributor, engine.address, take);
          if (passed.refused.length) {
            take = passed.take;
            usd = take.reduce((sum, reward) => sum + rewardUsd(reward), 0);
            this.log(bot, 'warnung', `${chainLabel(chainId)}: ${passed.refused.map((reward) => reward.symbol).join(', ')} lässt sich gerade nicht abholen, die übrigen Rewards schon.`);
          }
        } catch (error) {
          throw new BotError(...refusal('Merkl nimmt das Abholen nicht an', 'ob Merkl es annimmt', error));
        }
        if (usd < bot.minUsd) {
          notes.push(`${chainLabel(chainId)}: ${dollarText(usd)} abholbar, holt ab ${dollarText(bot.minUsd)}`);
          continue;
        }
        const data = merklClaimData(engine.address, take);
      const list = take.map((reward) => `${formatAmount(reward.claimable, reward.decimals)} ${reward.symbol}`).join(', ');
      const target = bot.target === 'stable' ? ' und in einen Stablecoin tauschen' : bot.target === 'native' ? ` und in ${chainInfo(chainId)?.gasSymbol ?? 'ETH'} tauschen` : '';
      await this.act(bot, state, ctx, {
        chainId,
        title: `Merkl-Rewards auf ${chainLabel(chainId)} abholen (${list}, ≈ ${dollarText(usd)})${target}`,
        lines: take.map((reward) => `${formatAmount(reward.claimable, reward.decimals)} ${reward.symbol}${reward.price !== undefined ? ` ≈ ${dollarText(toNumber(reward.claimable, reward.decimals) * reward.price)}` : ''}`),
        usd,
        limited: false,
        run: async (progress, signed) => {
          progress(`Hole die Merkl-Rewards auf ${chainLabel(chainId)} ab …`);
          const claimed = take.map(({ token, symbol, decimals, claimable, price }) => ({ token, symbol, decimals, amount: claimable.toString(), ...(price !== undefined ? { price } : {}) }));
          const receipt = await engine.sendLock(chainId).run(() => sendAndWait(this.hooks.wallet, chainId, { to: distributor, data }, (message) => new BotError(message), undefined, undefined, keepTx(signed, bot.target === 'keep' ? {} : { claimed })));
          const text = `Merkl-Rewards abgeholt: ${list} (≈ ${dollarText(usd)}, ${chainLabel(chainId)})`;
          this.hooks.history.add({ at: Date.now(), chainId, kind: 'claim', title: `Merkl-Rewards abgeholt (${list})`, detail: BOT_KIND_NAMES.harvest, hash: receipt.hash, status: 'ok' });
          if (bot.target !== 'keep') {
            // only what the claim brought is swapped, never more of the wallet's own; the token that came in, not the
            // wrapper Merkl may have named
            const swaps = await afterwards<RewardToSwap[]>(
              async () => (await claimedTokens(receipt.logs, engine.address, take, (token) => this.meta(chainId, token))).map(({ token, symbol, decimals, amount, price }) => ({ chainId, token, symbol, decimals, amount: amount.toString(), price, tries: 0 })),
              () => this.claimedRewards(chainId, claimed, receipt),
            );
            state.toSwap = [...(state.toSwap ?? []), ...swaps];
          }
          return { text, usd, hash: receipt.hash };
        },
      });
      if (state.pending) return; // the mode "ask": one proposal at a time
      if (state.toSwap?.length && ctx.mode !== 'test') await this.swapRewards(bot, state, ctx.progress ?? (() => undefined), Date.now());
      // a confirmed proposal was for this chain only: the others get their own at the next pass
      if (ctx.confirmed) return;
      } catch (error) {
        // a chain that fails (Merkl or its node) leaves the others to their turn
        if (this.planRuns !== runs || error instanceof BotSkip || ctx.confirmed) throw error;
        failures.push(error);
        notes.push(`${chainLabel(chainId)}: ${errorText(error)}`);
        this.log(bot, 'warnung', `${chainLabel(chainId)}: ${errorText(error)}`);
        busy = true;
      }
    }
    if (failures.length && failures.length === bot.chains.length) throw failures[0];
    if (notes.length) state.note = notes.join(' · ');
    // a chain that waits (rebalance, Merkl's update) is asked again soon, else at the next turn
    state.nextAt = busy ? now + 5 * 60_000 : early ? state.nextAt : nextSchedule(state.nextAt ?? now, bot.everyHours, now);
  }

  /** What a claim brought of the rewards it was for, by its receipt alone. */
  private claimedRewards(chainId: string, claimed: NonNullable<BotInFlight['claimed']>, receipt: Pick<TransactionReceipt, 'logs'>): RewardToSwap[] {
    const flows = tokenFlows(receipt, this.engine().address);
    return claimed.flatMap((reward) => {
      const got = flows.get(getAddress(reward.token)) ?? 0n;
      return got > 0n ? [{ chainId, ...reward, amount: (got < BigInt(reward.amount) ? got : BigInt(reward.amount)).toString(), tries: 0 }] : [];
    });
  }

  /**
   * Swaps claimed rewards into the target (a stablecoin or the gas coin), one after the other within the limits.
   * True if it did something (the pass of the bot ends there).
   */
  private async swapRewards(bot: HarvestBot, state: BotState, progress: Progress, now: number): Promise<boolean> {
    let acted = false;
    for (const reward of [...(state.toSwap ?? [])]) {
      const drop = (note?: string) => {
        state.toSwap = (state.toSwap ?? []).filter((entry) => entry !== reward);
        if (note) this.log(bot, 'info', note);
      };
      if (bot.target === 'keep') {
        drop();
        continue;
      }
      const { chainId } = reward;
      if (this.engine().chainBusy(chainId)) continue;
      if (reward.sent) {
        // its swap went out and the app ended (or got no confirmation): never a second one before its end is known
        const { how, receipt } = await this.becameOf(chainId, reward.sent, reward.sent.at, now);
        if (how === 'open') continue;
        const { amount: sold, title, at } = reward.sent;
        delete reward.sent;
        if (how === 'through') {
          acted = true;
          recordAction(state, { at: now, test: false, ok: true, text: `„${title}“ ging durch (die App wurde vor der Bestätigung beendet).`, usd: reward.price !== undefined ? toNumber(BigInt(sold), reward.decimals) * reward.price : undefined, chainId, hash: receipt!.hash });
          this.hooks.history.add({ at, chainId, kind: 'swap', title, detail: BOT_KIND_NAMES.harvest, hash: receipt!.hash, status: 'ok' });
          const left = BigInt(reward.amount) - BigInt(sold);
          if (left <= 0n) {
            drop();
            continue;
          }
          reward.amount = left.toString();
        } else if (how === 'half' || how === 'unclear') {
          const text = `„${title}“: ${how === 'half' ? HALF_TEXT : 'Unklar, ob der Tausch durchging. Bitte im Verlauf der Wallet nachsehen; der Bot tauscht ihn nicht noch einmal.'}`;
          recordAction(state, { at: now, test: false, ok: false, text, chainId });
          this.tell(bot, text);
          drop();
          continue;
        }
      }
      const balance = await this.balance(chainId, reward.token);
      let amount = BigInt(reward.amount) < balance ? BigInt(reward.amount) : balance;
      const meta: TokenMeta = { token: reward.token, address: reward.token, symbol: reward.symbol, decimals: reward.decimals };
      const target = bot.target === 'native' ? { token: NATIVE, symbol: chainInfo(chainId)?.gasSymbol ?? 'ETH', decimals: 18 } : await this.mainStable(chainId);
      if (!target) {
        drop(`Kein Stablecoin auf ${chainLabel(chainId)} bekannt: ${reward.symbol} bleibt im Wallet.`);
        continue;
      }
      if (target.token !== NATIVE && target.token.toLowerCase() === reward.token.toLowerCase()) {
        drop();
        continue;
      }
      const price = (await this.usdOfAddress(chainId, reward.token)) ?? reward.price;
      const value = price !== undefined ? toNumber(amount, reward.decimals) * price : undefined;
      if (amount === 0n || (value !== undefined && value < MIN_ACTION_USD)) {
        drop(amount === 0n ? undefined : `${formatAmount(amount, reward.decimals)} ${reward.symbol} (unter 1 $) bleiben im Wallet.`);
        continue;
      }
      if (price !== undefined) {
        const cut = this.cutToRoom(bot, state, amount, reward.decimals, price, now);
        if (cut === undefined) {
          this.limitReached(bot, state, 'Das Limit des Tages ist erreicht: die Rewards werden morgen getauscht.', now);
          return acted;
        }
        amount = cut;
      }
      const limit = limitProblem(bot, state, value === undefined ? undefined : toNumber(amount, reward.decimals) * price!, now);
      if (limit) {
        this.limitReached(bot, state, limit, now);
        return acted;
      }
      if (await this.gasCapProblem(chainId)) return acted;
      reward.tries++;
      let plan: SwapPlan;
      try {
        plan = await this.planSwap(chainId, meta, target, amount, bot.slippagePercent, price, await this.usd(chainId, target.token));
      } catch (error) {
        // (nobody answered: that was no try)
        if (isSilence(error)) reward.tries--;
        else if (reward.tries >= MAX_SWAP_TRIES) drop(`${reward.symbol} lässt sich nicht tauschen (${shortError(error)}): bleibt im Wallet.`);
        throw error;
      }
      let result: Awaited<ReturnType<BotRunner['swap']>>;
      try {
        result = await this.swap(plan, BOT_KIND_NAMES.harvest, progress, (kept) => {
          if (!('plan' in kept)) return;
          reward.sent ??= { at: Date.now(), first: [], last: [], amount: plan.amountIn.toString(), title: `${formatAmount(plan.amountIn, plan.tokenIn.decimals)} ${plan.symbolIn} → ${plan.symbolOut}` };
          kept.change?.(reward.sent);
          this.saveState(bot.id, state);
        });
        delete reward.sent;
      } catch (error) {
        // (without a confirmation, or half done, it stays: the next look finds out)
        if (!/Keine Bestätigung/.test(errorText(error)) && !(error instanceof HalfwayError)) delete reward.sent;
        // a swap that keeps failing (reverts, no route at the moment of sending) leaves the reward in the wallet after
        // a few tries, like one without a route (else the bot fails on it until it switches off)
        if (isSilence(error)) reward.tries--;
        else if (reward.tries >= MAX_SWAP_TRIES && !reward.sent) drop(`${reward.symbol} lässt sich nicht tauschen (${shortError(error)}): bleibt im Wallet.`);
        throw error;
      }
      const usdValue = price !== undefined ? toNumber(plan.amountIn, reward.decimals) * price : undefined;
      recordAction(state, { at: Date.now(), test: false, ok: true, text: result.text, usd: usdValue, chainId, hash: result.hash });
      this.tell(bot, result.text);
      const rest = BigInt(reward.amount) - plan.amountIn;
      if (rest > 0n && (price === undefined || toNumber(rest, reward.decimals) * price >= MIN_ACTION_USD)) {
        reward.amount = rest.toString();
        reward.tries = 0;
      } else drop();
      acted = true;
    }
    return acted;
  }

  // ---------------------------------------------------------------- learning trader

  /** What the learning trader learnt so far (undefined: it has not started yet). */
  learner(id: string): LearnerState | undefined {
    if (!this.learners.has(id)) {
      const raw = this.hooks.storage.get(learnerKey(id));
      const parsed = raw ? parseLearner(raw, Date.now()) : undefined;
      // a learner that never looked at a candle (or could not be read) starts over with the replay
      this.learners.set(id, parsed && parsed.evaluated > 0 ? parsed : null);
    }
    return this.learners.get(id) ?? undefined;
  }

  private saveLearner(id: string, learner: LearnerState): void {
    if (!this.find(id)) return; // deleted meanwhile
    this.learners.set(id, learner);
    this.hooks.storage.set(learnerKey(id), serializeLearner(learner));
  }

  private forgetLearner(id: string): void {
    this.learners.delete(id);
    this.hooks.storage.remove(learnerKey(id));
    this.hooks.storage.remove(candlesKey(id));
  }

  /**
   * The learning trader's kill switch (its book fell too far below its peak with real money): the user looked at it
   * and allows real money again. The level still decides whether and how much.
   */
  resumeLive(id: string): void {
    const bot = this.find(id);
    if (bot?.kind === 'portfolio') {
      const state = this.state(id);
      const book = state.portfolio;
      if (!book?.halted) return;
      book.halted = undefined;
      // the kill switch measures from the capital of now
      book.peakUsd = book.equityUsd;
      note(state, { at: Date.now(), test: false, ok: true, text: 'Echtes Geld wieder erlaubt (nach dem Not-Stopp).', chainId: bot.chainId });
      state.retryAt = undefined;
      this.saveState(id, state);
      this.log(bot, 'info', 'Echtes Geld wieder erlaubt.');
      this.touch();
      return;
    }
    if (!bot || bot.kind !== 'trader') throw new BotSettingsError('Diesen Bot gibt es nicht mehr.');
    const learner = this.learner(id);
    if (!learner?.halted) return;
    learner.halted = undefined;
    this.saveLearner(id, learner);
    const state = this.state(id);
    note(state, { at: Date.now(), test: false, ok: true, text: 'Echtes Geld wieder erlaubt (nach dem Stopp wegen des Rückgangs des Buchs).', chainId: bot.chainId });
    this.saveState(id, state);
    this.log(bot, 'info', 'Echtes Geld wieder erlaubt.');
    this.touch();
  }

  /** The vault of the finder with this id (DefiLlama's), for the cards: its TVL and rate. */
  finderVault(id: string): FinderVault | undefined {
    return this.hooks.finder().vaults.find((vault) => vault.id === id);
  }

  /** The vaults a portfolio trader could park its free money in now, the best first (rate without reward tokens). */
  cashChoices(id: string): (FinderVault & { counted: number })[] {
    const bot = this.find(id);
    if (!bot || bot.kind !== 'portfolio') return [];
    return this.cashVaults(bot, this.state(id));
  }

  /**
   * The portfolio trader's interest on free money, on or off (the user agrees on its card or in its form). Off: at
   * its next look the bot takes its own money out of the vault.
   */
  setParkCash(id: string, on: boolean): void {
    const bot = this.find(id);
    if (!bot || bot.kind !== 'portfolio') throw new BotSettingsError('Diesen Bot gibt es nicht mehr.');
    if (Boolean(bot.parkCash) === on) return;
    this.hooks.settings.bots = this.list().map((other) => (other.id === id ? { ...bot, parkCash: on } : other));
    const state = this.state(id);
    if (state.portfolio) state.portfolio.parkLookAt = undefined;
    state.retryAt = undefined;
    const text = on
      ? 'Zinsen auf freies Geld erlaubt: der Bot parkt sein freies Geld in einem großen Stablecoin-Vault, sobald nichts zu kaufen ist.'
      : 'Zinsen auf freies Geld ausgeschaltet: der Bot holt sein Geld aus dem Vault, es bleibt als Stablecoin im Wallet.';
    note(state, { at: Date.now(), test: bot.mode === 'test', ok: true, text, chainId: bot.chainId });
    this.saveState(id, state);
    this.hooks.saveSettings();
    this.log(bot, 'info', text);
    this.touch();
  }

  /**
   * The portfolio trader's risk, changed on its card whenever the user likes: also while it holds coins, is paused or
   * has stopped itself (the emergency stop stays on). The new targets show at once, it trades at its next look.
   */
  setRisk(id: string, risk: PortfolioRisk): void {
    const before = this.find(id);
    if (!before || before.kind !== 'portfolio') throw new BotSettingsError('Diesen Bot gibt es nicht mehr.');
    if (before.risk === risk) return;
    const bot = withRisk(before, risk);
    this.hooks.settings.bots = this.list().map((other) => (other.id === id ? bot : other));
    const state = this.state(id);
    // a proposal worked out with the other risk is void
    state.pending = undefined;
    state.retryAt = undefined;
    this.portfolioChanged(bot, before, state);
    this.saveState(id, state);
    this.hooks.saveSettings();
    this.forgetReserve();
    this.touch();
  }

  /**
   * Share of its capital the portfolio trader wants in coins today with each risk (perps: all positions together), from
   * the candles it has. Undefined before its first look.
   */
  riskShares(id: string): Record<PortfolioRisk, number> | undefined {
    const bot = this.find(id);
    if (!bot || bot.kind !== 'portfolio') return undefined;
    const closes = this.storedCloses(id);
    const share = (risk: PortfolioRisk): number | undefined => {
      const twin = withRisk(bot, risk);
      const signals = portfolioSignals(closes, twin.coins, risk);
      if (!signals.length) return undefined;
      if (twin.venue !== 'perps') return signals.reduce((sum, signal) => sum + signal.weight, 0);
      return signals.reduce((sum, signal) => sum + Math.abs(signedWeight(signal, risk, Boolean(twin.shorts))), 0) * perpsLeverage(twin);
    };
    const calm = share('calm');
    const normal = share('normal');
    return calm === undefined || normal === undefined ? undefined : { calm, normal };
  }

  /**
   * Assigns the learning trader a budget (again): its capital is this from now on, also while a trade is open (the
   * trade's cost counts in it). The results so far stay in its history.
   */
  setBudget(id: string, usd: number): void {
    const bot = this.find(id);
    if (!bot || (bot.kind !== 'trader' && bot.kind !== 'portfolio')) throw new BotSettingsError('Diesen Bot gibt es nicht mehr.');
    if (!(Number.isFinite(usd) && usd > 0)) throw new BotSettingsError('Bitte dem Bot ein Budget über 0 $ zuweisen.');
    const state = this.state(id);
    const before = bot.kind === 'trader' ? traderCapital(bot, state).capital : portfolioCapital(bot, state).capital;
    bot.budgetUsd = usd;
    state.capitalUsd = usd;
    state.budgetSetUsd = usd;
    if (bot.kind === 'portfolio' && state.portfolio) {
      // the kill switch measures from the new budget (and what the coins are worth on top of it)
      state.portfolio.peakUsd = usd + Math.max(0, (state.portfolio.investedUsd ?? 0) - portfolioCapital(bot, state).inCoins);
      state.portfolio.withdrawnUsd = undefined;
      state.retryAt = undefined;
    }
    note(state, { at: Date.now(), test: false, ok: true, text: `Budget zugewiesen: ${dollarText(usd)} (Kapital vorher ${dollarText(before)}).`, chainId: bot.chainId });
    this.saveState(id, state);
    this.hooks.saveSettings();
    this.log(bot, 'info', `Budget ${dollarText(usd)} zugewiesen (Kapital vorher ${dollarText(before)}).`);
    this.forgetReserve();
    this.touch();
  }

  /**
   * One look of the learning trader: at each closed candle it learns (the first time it replays the past) and
   * decides; between candles it watches the stop and the target of an open position. Below the level "Trader", and
   * in the test mode always, it trades on paper; else it buys and sells with real money within its budget.
   */
  private async stepTrader(bot: TraderBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    // a buy or sell with real money that waits (to be sent, or for the user in the mode "ask") goes first
    if (state.trade) return this.traderTrade(bot, state, state.trade, now, ctx);
    if (ctx.confirmed) throw new BotSkip('Der Vorschlag ist nicht mehr offen.');
    const { chainId } = bot;
    const opts = traderOptions(bot, now);
    const [meta, quoteMeta] = await Promise.all([this.meta(chainId, bot.token), this.meta(chainId, bot.quote)]);
    await this.checkTraderTokens(chainId, meta, quoteMeta);
    let learner = this.learner(bot.id);
    let decision: Decision | undefined;
    let candleProblem: string | undefined;
    let lastClose: number | undefined;
    // (a bot from before 2.1.1 has no plan to show yet: it does not wait for the next close to make one)
    const unplanned = Boolean(learner?.cycle?.phase && !learner.cycle.plan);
    if (!learner || ctx.force || unplanned || (state.nextAt ?? 0) <= now) {
      const tfMs = TIMEFRAME_MS[bot.timeframe];
      const closeAt = Math.floor(now / tfMs) * tfMs;
      try {
        const candles = await this.traderCandles(bot, meta, state, now);
        lastClose = candles[candles.length - 1]?.c;
        const needed = bot.method === 'cycle' ? CYCLE_MIN_DAYS : MIN_CANDLES;
        if (candles.length < needed) {
          state.nextAt = closeAt + tfMs + CANDLE_SETTLE_MS;
          throw new BotSkip(`Erst ${candles.length} Kerzen von ${meta.symbol} (${state.market?.label ?? 'Kursdaten'}): der Bot braucht ${needed}. Er versucht es nach der nächsten Kerze wieder.`);
        }
        if (bot.method === 'cycle') opts.cycle = await this.cycleInput(bot, candles[candles.length - 1]!.t, now);
        const levelBefore = learner?.level;
        if (!learner) learner = this.startLearner(bot, state, candles, opts, meta.symbol);
        else decision = learn(learner, candles, opts).decision;
        if (levelBefore !== undefined && learner.level !== levelBefore) this.levelChanged(bot, state, learner, levelBefore, now);
        // the newest closed candle may come a little late (GeckoTerminal): then the bot asks again soon
        const fresh = candles[candles.length - 1]!.t >= closeAt - tfMs;
        state.nextAt = fresh ? closeAt + tfMs + CANDLE_SETTLE_MS : now + CANDLE_RETRY_MS;
        this.saveLearner(bot.id, learner);
      } catch (error) {
        // without anything learnt there is nothing else to do; with it, an open position is still watched
        if (!learner || error instanceof BotSkip) throw error;
        candleProblem = `Kursdaten gerade nicht abrufbar (${errorText(error)}). Der Bot fragt in 5 Minuten wieder; eine offene Position prüft er weiter.`;
        state.nextAt = now + CANDLE_FAIL_MS;
      }
    }
    if (!learner) return;
    // the price of now: paper trades fill at it, stops and targets between candles are checked with it
    const price = (await this.usd(chainId, bot.token, learner.position ? ORDER_PRICE_MAX_AGE_MS : undefined)) ?? lastClose ?? state.lastPrice;
    if (price === undefined) return noPriceYet(state, meta.symbol, chainId, now);
    state.lastPrice = price;
    const position = learner.position;
    const hit = position ? checkPrice(learner, price) : undefined;
    if (position && (decision?.action === 'exit' || hit)) {
      const reason = decision?.action === 'exit' ? decision.reason : hit!;
      const why = decision?.action === 'exit' ? decision.why : `${EXIT_TEXTS[reason]}: ${meta.symbol} kostet ${priceUsdText(price)}.`;
      await this.traderExit(bot, state, learner, reason, why, price, now, ctx, meta.symbol);
    } else if (!position && decision?.action === 'enter') {
      await this.traderEnter(bot, state, learner, decision, price, now, ctx, meta.symbol);
    } else if (!position && state.holding && !state.trade) {
      // tokens of a trade with real money, but the learner lost its position (it started over): they are sold
      state.trade = { action: 'exit', at: now, why: 'Der Lernstand ist neu: der Bot verkauft, was er noch aus einem Trade hält.', reason: 'reset' };
      await this.traderTrade(bot, state, state.trade, now, ctx);
    }
    state.watchPrice = Boolean(learner.position);
    this.saveLearner(bot.id, learner);
    if (!state.trade && !state.pending) state.note = traderNote(learner, decision, price, meta.symbol, now);
    if (candleProblem) throw new BotSkip(candleProblem);
  }

  /** The learner's first look: it lives through the past candle by candle (where a new bot stands now). */
  private startLearner(bot: TraderBot, state: BotState, candles: Candle[], opts: StepOptions, symbol: string): LearnerState {
    const { state: learner, curve } = replay(candles, opts);
    state.curve = thinCurve(
      curve.map((point): [number, number, number] => [point.t, point.equity, point.level]),
      CURVE_POINTS,
    );
    const info = learner.replay;
    const text = info
      ? `Rückblick über ${info.candles} ${candleText(bot.timeframe)} (${dateText(info.from)} bis ${dateText(info.to)}): Buch ${signedPercent(info.book)}, ${symbol} halten ${signedPercent(info.hold)}, ${info.trades} Trades. Start als ${LEVELS[learner.level]!.name}.`
      : `Rückblick: zu wenige Kerzen von ${symbol}.`;
    note(state, { at: opts.now, test: true, paper: true, ok: true, text, chainId: bot.chainId });
    this.log(bot, 'info', text);
    return learner;
  }

  private levelChanged(bot: TraderBot, state: BotState, learner: LearnerState, before: number, now: number): void {
    const level = LEVELS[learner.level]!;
    const up = learner.level > before;
    let text = up ? `Road to Glory: Level ${level.name} erreicht. ${level.text}` : `Level gesunken auf ${level.name}: sein Buch erfüllt ${LEVELS[before]!.name} nicht mehr.`;
    if (up && learner.level >= LIVE_LEVEL) {
      text += bot.mode === 'test' ? ' Im Testmodus bleibt alles auf dem Papier.' : mayTradeLive(learner) ? '' : ` Echtes Geld nach ${OWN_TRADES_FOR_LIVE} eigenen Trades seit dem Anlegen.`;
    }
    note(state, { at: now, test: true, paper: true, ok: up, text, chainId: bot.chainId });
    this.tell(bot, text);
  }

  /** A buy: with real money when the level allows it and the mode is not the test mode, else on paper. */
  private async traderEnter(bot: TraderBot, state: BotState, learner: LearnerState, decision: EnterDecision, price: number, now: number, ctx: StepContext, symbol: string): Promise<void> {
    if (decision.live && ctx.mode !== 'test') {
      const capital = traderCapital(bot, state);
      if (traderTradeUsd(capital, decision.fraction) >= TRADER_MIN_TRADE_USD) {
        state.trade = { action: 'enter', at: now, why: decision.why, decision };
        return this.traderTrade(bot, state, state.trade, now, ctx);
      }
      return this.paperEnter(bot, state, learner, decision, price, now, symbol, capital.capital < TRADER_MIN_TRADE_USD ? 'Das Budget ist aufgebraucht: der Trade läuft auf dem Papier.' : 'Zu wenig freies Budget: der Trade läuft auf dem Papier.');
    }
    this.paperEnter(bot, state, learner, decision, price, now, symbol);
  }

  private paperEnter(bot: TraderBot, state: BotState, learner: LearnerState, decision: EnterDecision, price: number, now: number, symbol: string, why?: string): void {
    const position = openPosition(learner, decision, price, now, false);
    if (!position) return;
    const variant = variantById(decision.variant);
    const text =
      `Papier-Kauf: ${symbol} zu ${priceUsdText(price)} · Stopp ${priceUsdText(position.stop)}${position.target > 0 ? ` · Ziel ${priceUsdText(position.target)}` : ''}` +
      ` (${variant ? variantName(variant) : decision.variant})${why ? `. ${why}` : ''}`;
    note(state, { at: now, test: true, paper: true, ok: true, text, chainId: bot.chainId });
    this.log(bot, 'info', text);
    if (why) this.tellOnce(bot, state, why, now);
  }

  /** A sell: what the bot bought with real money is sold, a paper position is closed in its book. */
  private async traderExit(bot: TraderBot, state: BotState, learner: LearnerState, reason: string, why: string, price: number, now: number, ctx: StepContext, symbol: string): Promise<void> {
    if (learner.position?.live && state.holding) {
      state.trade = { action: 'exit', at: now, why, reason };
      return this.traderTrade(bot, state, state.trade, now, ctx);
    }
    this.paperExit(bot, state, learner, reason, price, now, symbol);
  }

  private paperExit(bot: TraderBot, state: BotState, learner: LearnerState, reason: string, price: number, now: number, symbol: string, extra?: string): void {
    const level = learner.level;
    const trade = closePosition(learner, price, reason, now, traderOptions(bot, now));
    if (!trade) return;
    this.curvePoint(state, learner, now);
    const text = `Papier-Verkauf: ${symbol} zu ${priceUsdText(price)} · ${signedPercent(trade.ret)} (${EXIT_TEXTS[reason] ?? reason})${extra ? `. ${extra}` : ''}`;
    note(state, { at: now, test: true, paper: true, ok: true, text, chainId: bot.chainId });
    this.log(bot, 'info', text);
    if (learner.level !== level) this.levelChanged(bot, state, learner, level, now);
  }

  /** Sends (or proposes, or in the test mode only notes) a buy or sell of the learning trader with real money. */
  private async traderTrade(bot: TraderBot, state: BotState, order: TraderOrder, now: number, ctx: StepContext): Promise<void> {
    const { chainId } = bot;
    const learner = this.learner(bot.id);
    const [meta, quoteMeta] = await Promise.all([this.meta(chainId, bot.token), this.meta(chainId, bot.quote)]);
    const [price, quotePrice] = await Promise.all([this.usd(chainId, bot.token, ORDER_PRICE_MAX_AGE_MS), this.usd(chainId, bot.quote, ORDER_PRICE_MAX_AGE_MS)]);
    // the budget is counted in dollars of the stablecoin
    const stable = quotePrice ?? 1;
    if (order.action === 'enter') {
      const decision = order.decision;
      // a buy is worth its signal only until the next candle
      if (!learner || !decision || learner.position || now - order.at > TIMEFRAME_MS[bot.timeframe]) {
        state.trade = undefined;
        if (ctx.confirmed) throw new BotSkip('Der Kauf ist nicht mehr aktuell: sein Signal ist älter als eine Kerze.');
        return;
      }
      if (price === undefined) return noPriceYet(state, meta.symbol, chainId, now);
      const paper = (why: string) => {
        state.trade = undefined;
        this.paperEnter(bot, state, learner, decision, price, now, meta.symbol, why);
        state.watchPrice = Boolean(learner.position);
        this.saveLearner(bot.id, learner);
      };
      // something for now only (money, a limit, gas): a trade by the market cycle lasts for months, so it is not taken
      // on paper instead; the signal holds as long as the trend, and the bot tries again after the next close
      const later = (why: string) => {
        if (bot.method !== 'cycle') return paper(`${why}: der Trade läuft auf dem Papier.`);
        state.trade = undefined;
        const text = `${why}. Der Kauf wartet: Nach dem nächsten Tagesschluss versucht er es wieder, solange der Trend nach oben zeigt.`;
        if (learner.cycle) learner.cycle.why = text;
        this.saveLearner(bot.id, learner);
        state.note = traderNote(learner, undefined, price, meta.symbol, now);
        this.tellOnce(bot, state, text, now);
        if (ctx.confirmed) throw new BotSkip(text);
      };
      // the level (or the kill switch) may have changed since the decision: then it stays on paper
      if (!mayTradeLive(learner)) return paper('Echtes Geld ist gerade nicht erlaubt: der Trade läuft auf dem Papier.');
      const capital = traderCapital(bot, state);
      let amount = toUnits(traderTradeUsd(capital, decision.fraction) / stable, quoteMeta.decimals);
      const cut = this.cutToRoom(bot, state, amount, quoteMeta.decimals, stable, now);
      if (cut === undefined) return later('Das Tageslimit des Bots ist erreicht');
      amount = cut;
      const available = await this.spendable(chainId, quoteMeta, bot.id);
      if (available < amount) amount = available;
      const usd = toNumber(amount, quoteMeta.decimals) * stable;
      if (usd < TRADER_MIN_TRADE_USD) {
        return later(`Zu wenig ${quoteMeta.symbol} im Wallet für den Kauf (${formatAmount(available, quoteMeta.decimals)} frei)`);
      }
      let plan: SwapPlan;
      try {
        plan = await this.planSwap(chainId, quoteMeta, meta, amount, bot.slippagePercent, stable, price);
        await this.weighGas(chainId, usd, MAX_GAS_SHARE);
      } catch (error) {
        if (error instanceof BotSkip) return bot.method === 'cycle' ? later(error.message.replace(/[.:]\s*$/, '')) : paper(`${error.message} Der Trade läuft auf dem Papier.`);
        throw error;
      }
      const variant = variantById(decision.variant);
      const share = capital.capital > 0 ? usd / capital.capital : 0;
      await this.act(bot, state, ctx, {
        chainId,
        title: `${meta.symbol} kaufen für ${formatAmount(amount, quoteMeta.decimals)} ${quoteMeta.symbol} (${variant ? variantName(variant) : 'Einstieg'})`,
        lines: [
          order.why,
          `Level ${LEVELS[learner.level]!.name}: ${percentText(share * 100)} des Kapitals von ${dollarText(capital.capital)}.`,
          'Stopp und Ziel setzt der Bot zum Kaufkurs; er prüft sie bei jedem Durchlauf.',
          ...swapLines(plan),
        ],
        usd,
        limited: true,
        run: async (progress, signed) => {
          const gas = (await this.gasUsd(chainId, SWAP_GAS).catch(() => undefined)) ?? 0;
          const result = await this.swap(plan, BOT_KIND_NAMES.trader, progress, signed);
          this.bookEntry(bot, state, learner, decision, result.received, plan.tokenOut.decimals, usd, gas, price);
          return { text: `Kauf: ${result.text}`, usd, hash: result.hash };
        },
        after: (outcome) => {
          // the test mode sends nothing: the buy runs on paper
          if (outcome === 'tested') paper('Im Testmodus läuft der Trade auf dem Papier.');
        },
      });
      return;
    }
    const reason = order.reason ?? 'signal';
    const holding = state.holding;
    const position = learner?.position;
    const close = (exit: number, extra?: string) => {
      state.trade = undefined;
      state.holding = undefined;
      if (learner && position) {
        this.paperExit(bot, state, learner, reason, exit, now, meta.symbol, extra);
        state.watchPrice = Boolean(learner.position);
        this.saveLearner(bot.id, learner);
      }
    };
    if (!holding) return close(price ?? position?.entry ?? 0);
    const want = BigInt(holding.amount);
    const free = await this.spendable(chainId, meta, bot.id);
    const amount = want < free ? want : free;
    if (amount === 0n || (price !== undefined && toNumber(amount, meta.decimals) * price < 0.5)) {
      // the tokens left the wallet (sent away, sold by hand): the trade ends at the price of now
      const text = `${meta.symbol} aus dem Trade ist nicht mehr im Wallet: der Bot beendet den Trade zum Kurs von jetzt.`;
      this.addProfit(bot, state, price !== undefined ? toNumber(want, meta.decimals) * price - holding.usd : 0);
      close(price ?? position?.entry ?? 0, text);
      this.tell(bot, text);
      return;
    }
    const plan = await this.planSwap(chainId, meta, quoteMeta, amount, bot.slippagePercent, price, stable);
    await this.act(bot, state, ctx, {
      chainId,
      title: `${formatAmount(amount, meta.decimals)} ${meta.symbol} verkaufen (${EXIT_TEXTS[reason] ?? reason})`,
      lines: [order.why, `Gekauft für ${dollarText(holding.usd)} (mit Gas).`, ...swapLines(plan)],
      usd: price !== undefined ? toNumber(amount, meta.decimals) * price : undefined,
      // it sells only what it bought itself; a stop must not wait for the limits of the day or for cheaper gas
      limited: false,
      urgent: reason === 'stop' || reason === 'trail',
      run: async (progress, signed) => {
        const gas = (await this.gasUsd(chainId, SWAP_GAS).catch(() => undefined)) ?? 0;
        const result = await this.swap(plan, BOT_KIND_NAMES.trader, progress, signed);
        const usdOut = toNumber(result.received, quoteMeta.decimals) * stable;
        const { profit, ret } = this.bookExit(bot, state, learner, reason, amount, usdOut, gas, price);
        return { text: `Verkauf: ${result.text} · ${signedPercent(ret)} (${signedDollars(profit)})`, usd: usdOut, hash: result.hash };
      },
      after: (outcome) => {
        // the test mode sends nothing: the tokens stay in the wallet, the bot stops managing them and closes on paper
        if (outcome === 'tested') close(price ?? holding.usd / Math.max(1e-18, toNumber(want, meta.decimals)), `Testmodus: ${meta.symbol} bleibt im Wallet, der Bot verwaltet es nicht mehr`);
      },
    });
  }

  /** A buy with real money: held from now on, the learner's position runs at its price. */
  private bookEntry(bot: TraderBot, state: BotState, learner: LearnerState, decision: EnterDecision, received: bigint, decimals: number, usd: number, gas: number, price: number): void {
    const tokens = toNumber(received, decimals);
    const at = Date.now();
    state.trade = undefined;
    state.holding = { amount: received.toString(), decimals, usd: usd + gas, at };
    openPosition(learner, decision, tokens > 0 ? usd / tokens : price, at, true);
    state.watchPrice = true;
    this.saveLearner(bot.id, learner);
  }

  /** A sale with real money: its result goes into the capital, the learner learns from it. */
  private bookExit(bot: TraderBot, state: BotState, learner: LearnerState | undefined, reason: string, amount: bigint, usdOut: number, gas: number, price: number | undefined): { profit: number; ret: number } {
    const holding = state.holding!;
    const want = BigInt(holding.amount);
    // the share of the holding sold (all of it, unless the wallet held less)
    const cost = holding.usd * (want > 0n ? Number(amount) / Number(want) : 1);
    const profit = usdOut - gas - cost;
    const ret = cost > 0 ? profit / cost : 0;
    const tokens = toNumber(amount, holding.decimals);
    const at = Date.now();
    state.trade = undefined;
    state.holding = undefined;
    this.addProfit(bot, state, profit);
    if (learner?.position) {
      const level = learner.level;
      closePosition(learner, tokens > 0 ? usdOut / tokens : (price ?? learner.position.entry), reason, at, traderOptions(bot, at), ret);
      this.curvePoint(state, learner, at);
      if (learner.level !== level) this.levelChanged(bot, state, learner, level, at);
      state.watchPrice = Boolean(learner.position);
      this.saveLearner(bot.id, learner);
    }
    return { profit, ret };
  }

  /** The result of a trade with real money changes the capital (and the bot's total). */
  private addProfit(bot: TraderBot, state: BotState, profit: number): void {
    const { capital } = traderCapital(bot, state);
    state.capitalUsd = Math.max(0, capital + profit);
    state.budgetSetUsd = bot.budgetUsd;
    state.profitUsd = (state.profitUsd ?? 0) + profit;
  }

  private curvePoint(state: BotState, learner: LearnerState, at: number): void {
    state.curve = thinCurve([...(state.curve ?? []), [at, Number(learner.equity.toPrecision(7)), learner.level]], CURVE_POINTS);
  }

  /** The stablecoin must be one the app knows (the budget is in dollars); the token must be none. */
  private async checkTraderTokens(chainId: string, meta: TokenMeta, quoteMeta: TokenMeta): Promise<void> {
    const oracle = await this.hooks.wallet.oracle(chainId).catch(() => undefined);
    if (!oracle) return;
    if (quoteMeta.address && !oracle.isStable(quoteMeta.address)) throw new BotError(`${quoteMeta.symbol} ist kein Stablecoin, den die App kennt: der Lern-Trader rechnet sein Budget in Dollar.`);
    if (meta.address && oracle.isStable(meta.address)) throw new BotError(`${meta.symbol} ist ein Stablecoin: sein Kurs schwankt kaum, da gibt es nichts zu handeln.`);
  }

  /**
   * What the learning traders by the market cycle share: Bitcoin's trend by day (needed up to `newest`, the newest
   * candle of the coin), the knowledge about the phases, and once a week a round over twelve large coins: what the weeks
   * since brought is added, and the remedies for the known mistakes are tried anew.
   */
  private async cycleInput(bot: TraderBot, newest: number, now: number): Promise<CycleInput> {
    const bitcoin = cycleSeries(await this.bitcoinDays(newest, now));
    const market = marketTrend(bitcoin);
    const shared = (this.cycle ??= this.storedCycle());
    if (now - shared.at >= CYCLE_ROUND_MS && now - shared.triedAt >= CYCLE_RETRY_MS) {
      shared.triedAt = now;
      const coins = new Map<string, CycleSeries>();
      for (const coin of CYCLE_COINS) {
        try {
          const candles = parseHyperliquidCandles(await this.apiJson(hyperliquidCandleRequest(coin, '1d', REVIEW_DAYS, now), 'Hyperliquid'), '1d', now);
          if (candles.length >= CYCLE_MIN_DAYS) coins.set(coin, cycleSeries(candles));
        } catch (error) {
          this.log(bot, 'info', `Lernrunde: Tageskerzen von ${coin} gerade nicht abrufbar (${errorText(error)}).`);
        }
        if (this.hooks.requester) await sleep(this.hooks.candlePauseMs ?? CANDLE_LARGE_PAUSE_MS);
      }
      // too few coins say too little: tried again in some hours
      if (coins.size >= CYCLE_MIN_COINS) {
        const weeks = learnWeeks(shared.knowledge, coins, market);
        for (const kind of Object.keys(REMEDIES) as (keyof typeof REMEDIES)[]) {
          const tried = tryRemedy(kind, CYCLE_RULE, coins, market, TRADER_COST_PER_SIDE);
          shared.remedies[kind] = { ...tried, halves: [round4(tried.halves[0]), round4(tried.halves[1])], adopted: adoptLesson(tried, shared.remedies[kind]?.adopted ?? false), at: now };
        }
        shared.at = now;
        this.log(bot, 'info', `Lernrunde über ${coins.size} Coins: ${weeks === 1 ? '1 neue Woche' : `${weeks} neue Wochen`} gelernt, vier Gegenmaßnahmen geprüft (${Object.values(shared.remedies).filter((lesson) => lesson?.adopted).length} übernommen).`);
      }
      this.hooks.storage.set(CYCLE_KEY, JSON.stringify(shared));
    }
    return { market, btc: bitcoin.c, knowledge: shared.knowledge, remedies: shared.remedies };
  }

  /** The knowledge about the market's phases, for the cards. */
  cycleKnowledge(): Knowledge {
    return (this.cycle ??= this.storedCycle()).knowledge;
  }

  private storedCycle(): SharedCycle {
    const fresh = (): SharedCycle => ({ knowledge: JSON.parse(JSON.stringify(START_KNOWLEDGE)) as Knowledge, remedies: {}, at: 0, triedAt: 0 });
    try {
      const kept = JSON.parse(this.hooks.storage.get(CYCLE_KEY) ?? 'null') as SharedCycle | null;
      // an update of the app brings newer knowledge than the phone gathered: it starts from there
      if (!kept?.knowledge?.cells || !kept.remedies || !(kept.knowledge.until >= START_KNOWLEDGE.until)) return fresh();
      return kept;
    } catch {
      return fresh();
    }
  }

  /** Bitcoin's daily closes, as far back as Hyperliquid goes; the days since the last look are added. */
  private async bitcoinDays(newest: number, now: number): Promise<Candle[]> {
    let rows: [number, number][] = [];
    try {
      const kept = JSON.parse(this.hooks.storage.get(CYCLE_BTC_KEY) ?? '[]') as unknown;
      if (Array.isArray(kept)) rows = kept.filter((row): row is [number, number] => Array.isArray(row) && row.length === 2 && Number(row[1]) > 0);
    } catch {
      rows = [];
    }
    const last = rows[rows.length - 1]?.[0];
    if (last === undefined || last < newest) {
      const count = last === undefined ? TRADER_CANDLES : Math.min(TRADER_CANDLES, Math.ceil((now - last) / DAY_MS) + 3);
      const merged = new Map(rows);
      for (const candle of parseHyperliquidCandles(await this.apiJson(hyperliquidCandleRequest('BTC', '1d', count, now), 'Hyperliquid'), '1d', now)) merged.set(candle.t, round8(candle.c));
      rows = [...merged].sort((a, b) => a[0] - b[0]).slice(-TRADER_CANDLES);
      this.hooks.storage.set(CYCLE_BTC_KEY, JSON.stringify(rows));
      if (!((rows[rows.length - 1]?.[0] ?? 0) >= newest)) throw new BotNoAnswer('Hyperliquid: Die Tageskerze von Bitcoin fehlt noch.');
    }
    return rows.map(([t, c]) => ({ t, o: c, h: c, l: c, c, v: 0 }));
  }

  /** Candles of the traded token: the stored ones and the new ones of its market (closed candles only). */
  private async traderCandles(bot: TraderBot, meta: TokenMeta, state: BotState, now: number): Promise<Candle[]> {
    let market = await this.traderMarket(bot, meta, state, now);
    let candles = await this.marketCandles(bot, market, now);
    if (market.source === 'hyperliquid') {
      // a token that only shares the coin's name (or a wrapped coin that lost its peg): its own pool counts
      const price = await this.usd(bot.chainId, bot.token);
      const close = candles[candles.length - 1]?.c;
      if (price !== undefined && close !== undefined && Math.abs(close / price - 1) > SAME_COIN_RATIO) {
        this.log(bot, 'info', `${meta.symbol} kostet ${priceUsdText(price)}, ${market.id} bei Hyperliquid ${priceUsdText(close)}: der Bot nimmt die Kerzen des Pools von ${meta.symbol}.`);
        state.market = { ...market, notCoin: market.id };
        market = await this.traderMarket(bot, meta, state, now);
        candles = await this.marketCandles(bot, market, now);
      }
    }
    state.market = market;
    this.hooks.storage.set(
      candlesKey(bot.id),
      JSON.stringify({ key: candleKey(bot, market), candles: candles.map((c) => [c.t, round8(c.o), round8(c.h), round8(c.l), round8(c.c), round8(c.v)]) }),
    );
    return candles;
  }

  /** Where the candles come from: Hyperliquid for its coins, else the token's largest pool at GeckoTerminal. */
  private async traderMarket(bot: TraderBot, meta: TokenMeta, state: BotState, now: number): Promise<TraderMarket> {
    const known = state.market;
    const coin = hyperliquidCoin(meta.symbol);
    if (coin && known?.notCoin !== coin) return known?.source === 'hyperliquid' && known.id === coin ? known : { source: 'hyperliquid', id: coin, label: `${coin} bei Hyperliquid`, at: now };
    const address = (meta.address ?? (await this.hooks.wallet.oracle(bot.chainId).catch(() => undefined))?.gasWethAddress ?? knownWeth(bot.chainId))?.toLowerCase();
    const network = geckoNetwork(bot.chainId);
    if (!network || !address) throw new BotError(`Für ${meta.symbol} auf ${chainLabel(bot.chainId)} gibt es keine Kursdaten (weder bei Hyperliquid noch bei GeckoTerminal).`);
    if (known?.source === 'gecko' && known.token === address && now - known.at < MARKET_MAX_AGE_MS) return known;
    const body = await this.apiJson({ method: 'GET', url: geckoTokenPoolsUrl(network, address), headers: { accept: 'application/json' } }, 'GeckoTerminal');
    const pool = parseGeckoTopPool(body, address);
    if (!pool) throw new BotError(`GeckoTerminal kennt keinen Pool mit ${meta.symbol} auf ${chainLabel(bot.chainId)}.`);
    if (pool.reserveUsd < TRADER_MIN_POOL_USD) {
      throw new BotError(`Der größte Pool von ${meta.symbol} (${pool.name}) hat nur ${dollarText(pool.reserveUsd)} Liquidität: zu wenig für verlässliche Kerzen und günstige Tausche.`);
    }
    return { source: 'gecko', id: pool.address.toLowerCase(), label: `${pool.name} bei GeckoTerminal`, network, token: address, at: now, notCoin: known?.notCoin };
  }

  private async marketCandles(bot: TraderBot, market: TraderMarket, now: number): Promise<Candle[]> {
    const tfMs = TIMEFRAME_MS[bot.timeframe];
    const stored = this.storedCandles(bot.id, candleKey(bot, market));
    const last = stored.length ? stored[stored.length - 1]!.t : undefined;
    const count = last === undefined ? TRADER_CANDLES : Math.min(TRADER_CANDLES, Math.ceil((now - last) / tfMs) + 3);
    let fresh: Candle[];
    if (market.source === 'hyperliquid') {
      fresh = parseHyperliquidCandles(await this.apiJson(hyperliquidCandleRequest(market.id, bot.timeframe, count, now), 'Hyperliquid'), bot.timeframe, now);
    } else {
      const url = geckoOhlcvUrl(market.network!, market.id, bot.timeframe, market.token!, Math.min(count, GECKO_MAX_CANDLES));
      fresh = parseGeckoOhlcv(await this.apiJson({ method: 'GET', url, headers: { accept: 'application/json' } }, 'GeckoTerminal'), bot.timeframe, now);
    }
    return cleanCandles(mergeCandles(stored, fresh, TRADER_CANDLES), tfMs, now);
  }

  private storedCandles(id: string, key: string): Candle[] {
    try {
      const raw = this.hooks.storage.get(candlesKey(id));
      if (!raw) return [];
      const data = JSON.parse(raw) as { key?: unknown; candles?: unknown };
      if (data.key !== key || !Array.isArray(data.candles)) return [];
      return data.candles
        .filter((row): row is number[] => Array.isArray(row) && row.length >= 6)
        .map((row) => ({ t: Number(row[0]), o: Number(row[1]), h: Number(row[2]), l: Number(row[3]), c: Number(row[4]), v: Number(row[5]) }));
    } catch {
      return [];
    }
  }

  /** A request to a data service (JSON). */
  private async apiJson(request: ApiRequest, source: string): Promise<unknown> {
    const requester = this.hooks.requester;
    if (!requester) throw new BotError('Diese Version der App kann keine Kursdaten laden. Bitte die App aktualisieren.');
    let response: HttpResponse;
    try {
      response = await requester(request, CANDLE_TIMEOUT_MS);
    } catch (error) {
      throw new BotNoAnswer(`${source} antwortet nicht (${errorText(error)}).`);
    }
    if (response.status === 429) throw new BotNoAnswer(`${source}: gerade zu viele Anfragen.`);
    if (!response.status || response.status >= 500) throw new BotNoAnswer(response.status ? `${source} antwortet mit HTTP ${response.status}.` : `${source} antwortet nicht.`);
    if (response.status < 200 || response.status >= 300) throw new BotError(`${source} antwortet mit HTTP ${response.status}.`);
    try {
      return JSON.parse(response.body) as unknown;
    } catch {
      throw new BotNoAnswer(`${source}: unlesbare Antwort.`);
    }
  }

  // ---------------------------------------------------------------- portfolio trader

  /**
   * One look of the portfolio trader: after each daily close it reads the coins' daily candles and works out the
   * rule (src/trading/portfolio.ts); at every pass it compares what it holds with the rule's targets and makes one
   * change (in the test mode all of them, on paper). It buys on the chain where the wallet has stablecoins and gas,
   * and brings stablecoins over Relay to a coin's chain where there are none.
   */
  private async stepPortfolio(bot: PortfolioBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    if (bot.venue === 'perps') return this.stepPortfolioPerps(bot, state, now, ctx);
    const paper = bot.mode === 'test';
    const book = (state.portfolio ??= { paper, holdings: {}, rule: PORTFOLIO_RULE });
    if (book.paper !== paper) this.portfolioModeChanged(bot, state, book, paper, now);
    if (book.rule !== PORTFOLIO_RULE) this.portfolioRuleChanged(bot, state, book, now);
    this.portfolioReviewDue(state, book, now);
    if ((!book.signals || unplanned(book.signals) || (ctx.force && !ctx.confirmed) || (state.nextAt ?? 0) <= now) && !(await this.portfolioDay(bot, state, book, now))) return;
    const signals = book.signals ?? [];
    if (!signals.length) {
      if (book.noData?.length === bot.coins.length) throw new BotSkip(`Hyperliquid liefert für ${book.noData.join(', ')} keine Tageskerzen: der Bot kann ${book.noData.length === 1 ? 'ihn' : 'sie'} nicht handeln.`);
      throw new BotSkip('Noch keine Kursdaten der Coins: der Bot versucht es in 5 Minuten wieder.');
    }
    const closeOf = new Map(signals.map((signal) => [signal.coin, signal.close]));
    // what each holding is worth now (on paper too: the price of now where it holds the coin, else the day's close)
    const values = new Map<string, number>();
    for (const [coin, holding] of Object.entries(book.holdings)) {
      const price = (await this.coinPriceNow(holding.chainId, holding.token)) ?? closeOf.get(coin) ?? holding.price;
      if (price !== undefined) holding.price = price;
      if (!book.paper) await this.checkHolding(bot, state, book, coin, holding, now);
      const kept = book.holdings[coin];
      if (kept) values.set(coin, toNumber(BigInt(kept.amount), kept.decimals) * (kept.price ?? 0));
    }
    if (book.paper) await this.paperInterest(bot, state, book, now);
    else if (book.cash) await this.readCash(bot, state, book, now);
    const capital = portfolioCapital(bot, state);
    const invested = [...values.values()].reduce((sum, value) => sum + value, 0);
    // interest in the vault counts as soon as it is there (it is booked when taken out)
    const unbooked = book.cash && !book.cash.paper ? (book.cash.valueUsd ?? book.cash.inUsd ?? 0) - (book.cash.inUsd ?? 0) : 0;
    const equity = capital.free + invested + unbooked;
    book.equityUsd = round2(equity);
    book.investedUsd = round2(invested);
    book.peakUsd = Math.max(book.peakUsd ?? capital.capital, equity);
    // the kill switch: everything is sold, no real money until the user allows it again
    const fall = book.peakUsd > 0 ? 1 - equity / book.peakUsd : 0;
    if (!book.halted && fall * 100 >= bot.maxDrawdownPercent) {
      book.halted =
        `Das Kapital liegt ${percentText(fall * 100)} unter seinem Höchststand (erlaubt sind ${percentText(bot.maxDrawdownPercent)}). ` +
        (book.paper ? 'Auf dem Papier verkauft der Bot alles.' : 'Der Bot verkauft alles und nimmt kein echtes Geld mehr, bis du es auf seiner Seite wieder erlaubst.');
      note(state, { at: now, test: book.paper, paper: book.paper, ok: false, text: `Not-Stopp: ${book.halted}`, chainId: bot.chainId });
      this.tell(bot, `Not-Stopp: ${book.halted}`);
    }
    const moves = portfolioMoves({ signals, coins: bot.coins, held: values, equityUsd: equity, minUsd: PORTFOLIO_MIN_TRADE_USD, sellAll: Boolean(book.halted) });
    book.todo = moves.length;
    const blocked: Record<string, string> = {};
    let acted = false;
    // the first failure of a coin that could not even be tried (the others go on; it counts when nothing else could)
    let failure: unknown;
    const buys = moves.filter((move) => move.action === 'buy');
    for (const move of moves) {
      const signal = signals.find((entry) => entry.coin === move.coin);
      if (book.paper) {
        this.paperMove(bot, state, book, move, (await this.paperPrice(bot, book, move.coin)) ?? signal?.close ?? book.holdings[move.coin]?.price, now);
        continue;
      }
      const runs = this.planRuns;
      try {
          if (move.action === 'sell') {
            await this.portfolioSell(bot, state, book, move, book.holdings[move.coin]?.price, now, ctx);
            acted = true;
            break;
          }
          const free = portfolioCapital(bot, state).free;
          if (free < PORTFOLIO_MIN_TRADE_USD) {
            blocked[move.coin] = `Das Budget ist im Einsatz (frei ${dollarText(free)}).`;
            continue;
          }
          // the free money lies in the vault: out with what all the buys of now need, in one go (one transaction and
          // its gas, not one per coin)
          const parked = book.cash && !book.cash.paper ? (book.cash.inUsd ?? 0) : 0;
          const outside = free - parked;
          if (parked > 0 && outside < Math.min(move.usd, free) - 1) {
            const wanted = buys.filter((buy) => !blocked[buy.coin]);
            const need = Math.min(wanted.reduce((sum, buy) => sum + buy.usd, 0), free) - Math.max(0, outside);
            await this.unparkCash(bot, state, book, need, `für den Kauf von ${wanted.map((buy) => buy.coin).join(', ')}`, now, ctx);
            acted = true;
            break;
          }
          const result = await this.portfolioBuy(bot, state, book, move, Math.min(move.usd, free), signal?.close, now, ctx);
          if (result === true) {
            acted = true;
            break;
          }
          blocked[move.coin] = result;
      } catch (error) {
        // something sent and then failed: the pass ends with it (the wallet changed)
        if (this.planRuns !== runs) throw error;
        // a coin that cannot be bought or sold now (gas too dear for the amount, no way to swap, a chain that does
        // not answer) leaves the others
        blocked[move.coin] = error instanceof BotSkip ? error.message : errorText(error);
        if (!(error instanceof BotSkip)) {
          failure ??= error;
          this.log(bot, 'warnung', `${move.coin} ${move.action === 'sell' ? 'verkaufen' : 'kaufen'}: ${errorText(error)}`);
        }
      }
    }
    book.blocked = Object.keys(blocked).length ? blocked : undefined;
    if (failure && !acted) throw failure;
    // the card shows the book as it is after the changes (paper ones at once, a real one until the next look)
    if (moves.length && (book.paper || acted)) {
      const inCoins = Object.values(book.holdings).reduce((sum, holding) => sum + toNumber(BigInt(holding.amount), holding.decimals) * (holding.price ?? 0), 0);
      book.investedUsd = round2(inCoins);
      book.equityUsd = round2(portfolioCapital(bot, state).free + inCoins + unbooked);
    }
    if (acted) return;
    // the free money: out of the vault after the kill switch or when switched off, else in once nothing is to buy
    if (!book.paper && book.cash && !book.cash.paper && (book.halted || !bot.parkCash)) {
      await this.unparkCash(bot, state, book, 'all', book.halted ? 'Not-Stopp' : 'Zinsen auf freies Geld ausgeschaltet', now, ctx);
      return;
    }
    if (!book.paper && bot.parkCash && !book.halted && !moves.some((move) => move.action === 'buy') && (await this.parkCash(bot, state, book, now, ctx))) return;
    if (ctx.confirmed) throw new BotSkip(Object.values(blocked)[0] ?? 'Es ist nichts mehr zu tun: der Vorschlag ist erledigt.');
    // what lies in the wallet for it, for the card (worked out once a pass)
    if (!book.paper) await this.portfolioReserve().catch(() => undefined);
    if (!state.pending) state.note = portfolioNote(bot, book, now, state.nextAt);
    // the value of the coins (for the kill switch) is looked at every few minutes; what cannot be bought now later
    const later = book.paper ? PORTFOLIO_PAPER_LOOK_MS : Object.keys(blocked).length ? PORTFOLIO_BLOCKED_MS : PORTFOLIO_LOOK_MS;
    state.retryAt = Math.min(now + later, state.nextAt ?? Infinity);
    if (state.retryAt <= now) state.retryAt = undefined;
  }

  // --- the portfolio trader on Hyperliquid's perpetuals (venue perps) -----------------------------------------------

  /** The review's settings for perps: the bot's leverage and shorts, funding at Hyperliquid's base rate, its stop. */
  private perpsReviewRun(bot: PortfolioBot, closes: ReadonlyMap<string, DailyCloses>): PerpsRun {
    const leverage = perpsLeverage(bot);
    const funding = new Map([...closes].map(([coin, rows]) => [coin, new Map(rows.map((row) => [row[0], PERPS_BASE_FUNDING_DAY]))]));
    return { leverage, shorts: Boolean(bot.shorts), funding, stop: perpsStopDistance(leverage) };
  }

  /**
   * The portfolio trader with leverage: the same daily rule, its coins held as perpetuals on Hyperliquid with the USDC
   * of the perps account; a short in a downtrend if wanted; a stop at the exchange for each position (it works while
   * the app sleeps). On paper in the test mode, with the exchange's prices, fees and funding.
   */
  private async stepPortfolioPerps(bot: PortfolioBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    const paper = bot.mode === 'test';
    const book = (state.portfolio ??= { paper, holdings: {}, rule: PORTFOLIO_RULE });
    if (book.paper !== paper) this.portfolioModeChanged(bot, state, book, paper, now);
    if (book.rule !== PORTFOLIO_RULE) this.portfolioRuleChanged(bot, state, book, now);
    this.portfolioReviewDue(state, book, now);
    if ((!book.signals || unplanned(book.signals) || (ctx.force && !ctx.confirmed) || (state.nextAt ?? 0) <= now) && !(await this.portfolioDay(bot, state, book, now))) return;
    const signals = book.signals ?? [];
    if (!signals.length) throw new BotSkip('Noch keine Kursdaten der Coins: der Bot versucht es in 5 Minuten wieder.');
    const market = parsePerpMarket(await this.coreInfo({ type: 'metaAndAssetCtxs' }));
    const held = (book.perps ??= {});
    const leverage = perpsLeverage(bot);
    const blocked: Record<string, string> = {};
    let account: PerpState | undefined;
    let orders: PerpOpenOrder[] = [];
    if (book.paper) this.paperPerpsLook(bot, state, book, market, now);
    else {
      const user = this.engine().address;
      const [answer, open] = await Promise.all([this.coreInfo({ type: 'clearinghouseState', user }), this.coreInfo({ type: 'frontendOpenOrders', user })]);
      account = parsePerpState(answer);
      orders = parseOpenOrders(open);
      await this.syncPerps(bot, state, book, account, market, blocked, now);
      book.account = { at: now, valueUsd: round2(account.accountValue), freeUsd: round2(account.withdrawable), maintenanceUsd: round2(account.maintenanceUsed) };
    }
    // what the positions are worth now, and the capital with their profit or loss
    const positions = new Map<string, number>();
    let unrealized = 0;
    let gross = 0;
    for (const [coin, position] of Object.entries(held)) {
      const mark = market.get(coin)?.markPx ?? position.markPx ?? position.entryPx;
      position.markPx = mark;
      positions.set(coin, position.size * mark);
      unrealized += position.size * (mark - position.entryPx);
      gross += Math.abs(position.size * mark);
    }
    const capital = portfolioCapital(bot, state).capital;
    const equity = Math.max(0, capital + unrealized);
    book.equityUsd = round2(equity);
    book.investedUsd = round2(gross);
    book.peakUsd = Math.max(book.peakUsd ?? capital, equity);
    const fall = book.peakUsd > 0 ? 1 - equity / book.peakUsd : 0;
    if (!book.halted && fall * 100 >= bot.maxDrawdownPercent) {
      book.halted =
        `Das Kapital liegt ${percentText(fall * 100)} unter seinem Höchststand (erlaubt sind ${percentText(bot.maxDrawdownPercent)}). ` +
        (book.paper ? 'Auf dem Papier schließt der Bot alle Positionen.' : 'Der Bot schließt alle Positionen und nimmt kein echtes Geld mehr, bis du es auf seiner Seite wieder erlaubst.');
      note(state, { at: now, test: book.paper, paper: book.paper, ok: false, text: `Not-Stopp: ${book.halted}`, chainId: HYPERCORE_ID });
      this.tell(bot, `Not-Stopp: ${book.halted}`);
    }
    // real money: its capital must lie in the perps account (the user's own positions there are left alone)
    if (account && !book.halted && account.accountValue < capital * 0.98 && !Object.keys(held).length) {
      blocked['*'] =
        `Im Perps-Konto auf Hyperliquid liegen ${dollarText(account.accountValue)}, das Budget ist ${dollarText(capital)}. ` +
        'USDC über „USDC zwischen Spot und Perps“ (Reiter Swap → Bridge, HyperCore) ins Perps-Konto bringen oder das Budget senken.';
    }
    for (const [coin, until] of Object.entries(book.stopped ?? {})) {
      if (until > now) blocked[coin] = `Stop an der Börse ausgelöst: ${coin} wieder nach der nächsten Tageskerze (${whenText(until, now)}).`;
      else delete book.stopped![coin];
    }
    const moves = blocked['*']
      ? []
      : perpsMoves({ signals, coins: bot.coins, risk: bot.risk, leverage, shorts: Boolean(bot.shorts), positions, equityUsd: equity, minUsd: PERPS_MIN_ORDER_USD, sellAll: Boolean(book.halted) });
    book.todo = moves.filter((move) => !blocked[move.coin]).length;
    let acted = false;
    for (const move of moves) {
      // a coin left out (its stop fired today, a position the bot did not open) keeps what it has
      if (blocked[move.coin] && !(book.halted && move.reduceOnly)) continue;
      const asset = market.get(move.coin);
      if (!asset || asset.delisted || asset.onlyIsolated) {
        blocked[move.coin] = 'Auf Hyperliquid gerade nicht handelbar (nur isolierte Marge oder vom Handel genommen).';
        continue;
      }
      if (book.paper) {
        this.paperPerpsFill(bot, state, book, move.coin, move.close ? -(held[move.coin]?.size ?? 0) : move.usd / asset.markPx, asset, move.why, now);
        continue;
      }
      if (!move.reduceOnly) {
        const margin = Math.abs(move.usd) / Math.max(1, Math.ceil(leverage));
        if (account && margin > account.withdrawable - 1) {
          blocked[move.coin] = `Zu wenig freie Marge im Perps-Konto (frei ${dollarText(account.withdrawable)}, nötig etwa ${dollarText(margin)}).`;
          continue;
        }
      }
      const result = await this.perpsTrade(bot, state, book, move, asset, leverage, ctx, now);
      if (result !== true) {
        blocked[move.coin] = result;
        continue;
      }
      acted = true;
      // one proposal at a time; with real money the next look (a few seconds) goes on with the account as it is then
      break;
    }
    book.blocked = Object.keys(blocked).length ? blocked : undefined;
    // the card shows the book as it is after the orders at once (real ones are read again at the next look)
    if (acted || (book.paper && moves.length)) {
      let value = 0;
      let open = 0;
      for (const [coin, position] of Object.entries(held)) {
        const mark = market.get(coin)?.markPx ?? position.markPx ?? position.entryPx;
        value += Math.abs(position.size * mark);
        open += position.size * (mark - position.entryPx);
      }
      book.investedUsd = round2(value);
      book.equityUsd = round2(Math.max(0, portfolioCapital(bot, state).capital + open));
    }
    // the stops at the exchange follow the positions (real money; they protect, so no limits and no proposal), also
    // right after an order: a new or larger position does not wait for the next look (in the background a minute) for it
    if (!book.paper && account) {
      await this.perpsStops(bot, state, book, market, orders, leverage, now);
      book.perpsSeenAt = Date.now();
    }
    if (acted) {
      state.retryAt = now + 5_000;
      return;
    }
    if (ctx.confirmed) throw new BotSkip(Object.values(blocked)[0] ?? 'Es ist nichts mehr zu tun: der Vorschlag ist erledigt.');
    if (!state.pending) state.note = portfolioNote(bot, book, now, state.nextAt);
    const later = book.paper ? PORTFOLIO_PAPER_LOOK_MS : PORTFOLIO_LOOK_MS;
    state.retryAt = Math.min(now + later, state.nextAt ?? Infinity);
    if (state.retryAt <= now) state.retryAt = undefined;
  }

  // ---------------------------------------------------------------- funding carry

  /**
   * Funding carry on Hyperliquid: on paper in the test mode, else with the USDC on HyperCore. Once a day it reads the
   * funding of the last weeks and chooses the coin; at every look it books the funding, evens out the legs, brings
   * the margin back after a large move, and keeps a stop at the exchange on the short. One change per look.
   */
  private async stepCarry(bot: CarryBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    const paper = bot.mode === 'test';
    let book = state.carry;
    if (!book || book.paper !== paper) {
      if (book && !book.paper && book.coin) {
        // real legs stay at the exchange when the bot goes to the test mode: the user is told where they are
        this.tell(bot, `Der Carry mit echtem Geld in ${book.coin} bleibt auf Hyperliquid offen (Spot und Short); der Testmodus rechnet nur auf dem Papier. Schließen: zurück auf „Automatisch“ oder auf app.hyperliquid.xyz.`);
      }
      book = state.carry = { paper, fundingUsd: 0, feesUsd: 0, ...(paper ? { cash: bot.budgetUsd, margin: 0, size: 0, refPx: 0 } : {}) };
    }
    if (!book.yields || (ctx.force && !ctx.confirmed) || (state.nextAt ?? 0) <= now) {
      book.yields = await this.carryYields(bot, now);
      book.yieldsAt = now;
      state.nextAt = now + DAY_MS;
    }
    const market = parsePerpMarket(await this.coreInfo({ type: 'metaAndAssetCtxs' }));
    if (paper) this.paperCarry(bot, state, book, market, now);
    else if (await this.realCarry(bot, state, book, market, now, ctx)) {
      state.retryAt = now + 5_000;
      return;
    }
    if (ctx.confirmed) throw new BotSkip(book.blocked ?? 'Es ist nichts mehr zu tun: der Vorschlag ist erledigt.');
    if (!state.pending) state.note = carryNote(bot, book);
    state.retryAt = now + (paper ? 15 * 60_000 : 5 * 60_000);
  }

  /** Funding of the last CARRY_LOOK_DAYS days per coin (percent a year); a coin Hyperliquid does not answer is left out. */
  private async carryYields(bot: CarryBot, now: number): Promise<Record<string, number>> {
    const since = now - CARRY_LOOK_DAYS * DAY_MS;
    const out: Record<string, number> = {};
    for (const coin of bot.coins) {
      const info = carryCoin(coin);
      if (!info) continue;
      // Hyperliquid answers 500 hours a page: three weeks are two pages
      const rates: number[] = [];
      for (let from = since, page = 0; page < 3; page++) {
        const rows = parseFundingHistory(await this.coreInfo({ type: 'fundingHistory', coin: info.perp, startTime: from }), from);
        rates.push(...rows.map((row) => row.rate));
        if (rows.length < FUNDING_PAGE) break;
        from = rows[rows.length - 1]!.time + 1;
      }
      // at least two weeks of hours: a coin listed lately is not judged on a few days
      const apr = rates.length >= 14 * 24 ? fundingApr(rates) : undefined;
      if (apr !== undefined) out[coin] = Math.round(apr * 100) / 100;
    }
    if (!Object.keys(out).length) throw new BotSkip('Hyperliquid nennt gerade kein Funding der Coins: der Bot versucht es in 5 Minuten wieder.');
    return out;
  }

  private paperCarry(bot: CarryBot, state: BotState, book: CarryBook, market: Map<string, PerpAsset>, now: number): void {
    const paper: CarryPaper = { cash: book.cash ?? bot.budgetUsd, margin: book.margin ?? 0, size: book.size ?? 0, refPx: book.refPx ?? 0 };
    const assetOf = (coin: string | undefined) => (coin ? market.get(carryCoin(coin)?.perp ?? coin) : undefined);
    const held = assetOf(book.coin);
    const say = (text: string) => note(state, { at: now, test: true, paper: true, ok: true, text, chainId: HYPERCORE_ID });
    if (book.coin && held && book.lookedAt) {
      book.fundingUsd += paperFunding(paper, held.funding, Math.max(0, now - book.lookedAt) / 3_600_000, held.markPx);
    }
    if (book.coin && held && needsRebalance(paper.refPx, held.markPx, bot.leverage)) {
      book.feesUsd += paperRebalance(paper, held.markPx, bot.leverage);
      say(`Papier: ${book.coin} hat sich mehr als ${percentText((CARRY_REBALANCE[bot.leverage] ?? 0.25) * 100)} bewegt, Marge und Größe ausgeglichen (${num(paper.size, 6)} ${book.coin} je Seite).`);
    }
    const choice = chooseCarry(book.yields ?? {}, book.coin, bot.leverage);
    book.why = choice.why;
    if (choice.coin !== book.coin) {
      if (book.coin && held) book.feesUsd += paperClose(paper, held.markPx);
      const next = assetOf(choice.coin);
      if (choice.coin && next) {
        book.feesUsd += paperOpen(paper, next.markPx, bot.leverage);
        say(`Papier: Carry in ${choice.coin} (${num(paper.size, 6)} ${choice.coin} gekauft und gleich groß short zu ${priceUsdText(next.markPx)}). ${choice.why}`);
      } else say(`Papier: Carry geschlossen, USDC wartet. ${choice.why}`);
      book.coin = choice.coin && next ? choice.coin : undefined;
    }
    Object.assign(book, paper);
    book.lookedAt = now;
    book.valueUsd = round2(paperValue(paper));
    carryCurve(book, now);
  }

  /** Real money: one change of the legs per look (true: something was sent or proposed). */
  private async realCarry(bot: CarryBot, state: BotState, book: CarryBook, market: Map<string, PerpAsset>, now: number, ctx: StepContext): Promise<boolean> {
    const user = this.engine().address;
    const [perpBody, spotBody, spotMeta, openBody] = await Promise.all([
      this.coreInfo({ type: 'clearinghouseState', user }),
      this.coreInfo({ type: 'spotClearinghouseState', user }),
      this.coreInfo({ type: 'spotMetaAndAssetCtxs' }),
      this.coreInfo({ type: 'frontendOpenOrders', user }),
    ]);
    const perps = parsePerpState(perpBody);
    const spot = parseSpotMarket(spotMeta);
    const balances = parseSpotBalances(spotBody);
    const free = (name: string) => {
      const entry = balances.find((balance) => balance.coin === name);
      return entry ? Math.max(0, Number(entry.total) - Number(entry.hold)) : 0;
    };
    book.spotUsdc = round2(free('USDC'));
    book.perpUsdc = round2(perps.withdrawable);
    book.blocked = undefined;
    const legs = (coin: string | undefined) => {
      const info = coin ? carryCoin(coin) : undefined;
      if (!info) return undefined;
      const asset = market.get(info.perp);
      const token = [...spot.tokens.values()].find((entry) => entry.name === info.spot);
      const pair = token ? findPair(spot, token.index, USDC_CORE_INDEX) : undefined;
      const position = perps.positions.find((entry) => entry.coin === info.perp);
      // the carry's own coins: its book, at most what is free (coins of the user on HyperCore stay out of it)
      const held = coin === book.coin ? Math.min(free(info.spot), book.size ?? 0) : 0;
      return asset && token && pair ? { info, asset, token, pair, position, short: Math.max(0, -(position?.size ?? 0)), held, wallet: free(info.spot) } : undefined;
    };
    // an opening whose answer got lost (no network, the app ended between the legs): its short is the carry's own
    if (book.opening && !book.coin) {
      const { coin, spotBefore, size } = book.opening;
      const info = carryCoin(coin);
      const position = info ? perps.positions.find((entry) => entry.coin === info.perp) : undefined;
      if (info && position && position.size < 0) {
        book.coin = coin;
        book.size = Math.min(size * 1.01, Math.max(0, free(info.spot) - spotBefore));
        book.refPx = position.entryPx;
        book.fundingSeen = 0;
        this.tell(bot, `Die Antwort auf das Öffnen des Carrys in ${coin} kam nicht an: Der ${info.perp}-Short an der Börse ist der des Bots, er gleicht die Spot-Seite jetzt an.`);
      }
      book.opening = undefined;
    }
    const current = legs(book.coin);
    // funding Hyperliquid booked for the short since the last look (negative fundingSinceOpen: received)
    if (current?.position) {
      const got = -current.position.fundingSinceOpen;
      book.fundingUsd = round2(book.fundingUsd + got - (book.fundingSeen ?? 0));
      book.fundingSeen = got;
    } else book.fundingSeen = 0;
    const capital = Math.max(0, bot.budgetUsd + book.fundingUsd - book.feesUsd);
    book.valueUsd = round2(capital);
    carryCurve(book, now);
    const act = (title: string, lines: string[], usd: number, limited: boolean, run: (progress: Progress) => Promise<{ text: string; usd?: number }>) =>
      this.act(bot, state, ctx, { chainId: HYPERCORE_ID, title, lines, usd, limited, urgent: !limited, run });

    if (current) {
      const { info, asset, held, short } = current;
      const dust = (size: number) => size * asset.markPx < 1;
      // the short is gone (its stop at the exchange, a liquidation or by hand) while the coin is still held: the
      // coin is sold too, the carry is over (the choice of the next day may open it again)
      if (short === 0 && !dust(held) && !book.closing) {
        await act(`${info.spot} verkaufen (Short von ${info.perp} ist geschlossen)`, ['Der Short wurde an der Börse geschlossen (Stop, Liquidation oder von Hand): ohne ihn trägt der Coin das Kursrisiko.'], held * asset.markPx, false, async (progress) => {
          const filled = await this.coreSpotOrder(current, false, held, progress);
          book.feesUsd = round2(book.feesUsd + filled.size * filled.avgPx * CARRY_SPOT_COST);
          this.endCarry(book);
          return { text: `${num(filled.size, current.token.szDecimals)} ${info.spot} zu ${priceUsdText(filled.avgPx)} verkauft: Carry beendet.`, usd: filled.size * filled.avgPx };
        });
        return true;
      }
      if (book.closing) {
        if (short > 0) {
          await act(`${info.perp}-Short schließen`, [book.why ?? 'Der Carry wird geschlossen.'], short * asset.markPx, false, async (progress) => {
            const filled = await this.corePerpOrder(asset, short, true, progress);
            book.feesUsd = round2(book.feesUsd + filled.size * filled.avgPx * PERPS_TAKER_FEE);
            return { text: `${info.perp}-Short geschlossen: ${num(filled.size, asset.szDecimals)} zu ${priceUsdText(filled.avgPx)}.`, usd: filled.size * filled.avgPx };
          });
          return true;
        }
        if (!dust(held)) {
          await act(`${info.spot} verkaufen (Carry schließen)`, [book.why ?? 'Der Carry wird geschlossen.'], held * asset.markPx, false, async (progress) => {
            const filled = await this.coreSpotOrder(current, false, held, progress);
            book.size = Math.max(0, held - filled.size);
            book.feesUsd = round2(book.feesUsd + filled.size * filled.avgPx * CARRY_SPOT_COST);
            return { text: `${num(filled.size, current.token.szDecimals)} ${info.spot} zu ${priceUsdText(filled.avgPx)} verkauft.`, usd: filled.size * filled.avgPx };
          });
          return true;
        }
        const next = book.next;
        this.endCarry(book);
        book.next = next;
      } else {
        await this.carryStop(bot, book, current, openBody);
        // the legs differ (a leg filled only in part, the app ended between them): the spot leg follows the short
        const gap = short - held;
        if (Math.abs(gap) > short * CARRY_LEG_TOLERANCE && Math.abs(gap) * asset.markPx >= MIN_ORDER_USD + 1) {
          await act(`${info.spot} ${gap > 0 ? 'kaufen' : 'verkaufen'} (Spot und Short gleich groß)`, [`Spot ${num(held, 6)}, Short ${num(short, 6)}: die Seiten werden angeglichen.`], Math.abs(gap) * asset.markPx, false, async (progress) => {
            const filled = await this.coreSpotOrder(current, gap > 0, Math.abs(gap), progress);
            book.size = gap > 0 ? held + filled.size : Math.max(0, held - filled.size);
            book.feesUsd = round2(book.feesUsd + filled.size * filled.avgPx * CARRY_SPOT_COST);
            return { text: `${num(filled.size, current.token.szDecimals)} ${info.spot} ${gap > 0 ? 'gekauft' : 'verkauft'}: Spot und Short gleich groß.`, usd: filled.size * filled.avgPx };
          });
          return true;
        }
        if (book.refPx && needsRebalance(book.refPx, asset.markPx, bot.leverage)) {
          await this.carryRebalance(bot, state, book, current, ctx);
          return true;
        }
      }
    }
    // the choice: stay, switch (close first) or open; a coin with a perps position of the user or another bot is left
    // out (Hyperliquid nets it with the carry's short in one position)
    const yields = { ...(book.yields ?? {}) };
    const foreign = Object.keys(yields).filter((coin) => coin !== book.coin && (legs(coin)?.position?.size ?? 0) !== 0);
    for (const coin of foreign) delete yields[coin];
    const choice = chooseCarry(yields, book.coin, bot.leverage);
    book.why = foreign.length ? `${choice.why} Ohne ${foreign.join(', ')}: dort ist schon eine Perps-Position offen (von dir oder einem anderen Bot).` : choice.why;
    if (book.coin && choice.coin !== book.coin) {
      book.closing = true;
      book.next = choice.coin;
      this.saveState(bot.id, state);
      return this.realCarry(bot, state, book, market, now, ctx);
    }
    const target = book.coin ? undefined : (book.next ?? choice.coin);
    if (!target) return false;
    const open = legs(target);
    if (!open) {
      book.blocked = `${target} ist auf Hyperliquid gerade nicht handelbar (Spot ${carryCoin(target)?.spot} oder Perp fehlt).`;
      return false;
    }
    if (open.position && open.position.size !== 0) {
      book.next = undefined;
      book.blocked = `Auf Hyperliquid ist schon eine ${target}-Position offen (von dir oder einem anderen Bot): der Carry nimmt ${target} nicht.`;
      return false;
    }
    const usdc = (book.spotUsdc ?? 0) + (book.perpUsdc ?? 0);
    // the spot buy may cost up to the slippage and its fee more than the price: that is kept back from the USDC
    let amount = Math.min(capital, (usdc - 1) / (1 + CARRY_SLIPPAGE + CARRY_SPOT_COST));
    const room = roomUsd(bot, state, now);
    amount = Math.min(amount, room);
    if (amount < CARRY_MIN_BUDGET_USD * 0.9) {
      book.blocked =
        usdc < CARRY_MIN_BUDGET_USD
          ? `Auf HyperCore liegen ${dollarText(usdc)} USDC (Spot und Perps); der Bot braucht etwa ${dollarText(capital)}. USDC über Reiter Swap → Bridge (HyperCore) hinbringen.`
          : `Limit erreicht (heute noch ${dollarText(room)} frei).`;
      return false;
    }
    await this.carryOpen(bot, state, book, open, amount, choice.why, ctx);
    return true;
  }

  private endCarry(book: CarryBook): void {
    book.coin = undefined;
    book.size = undefined;
    book.refPx = undefined;
    book.closing = undefined;
    book.next = undefined;
    book.fundingSeen = 0;
    book.stopOid = undefined;
    book.stopPx = undefined;
  }

  /** Opens the carry: margin into the perps account, the short, then the spot leg (the short goes again if it fails). */
  private async carryOpen(bot: CarryBot, state: BotState, book: CarryBook, legs: CarryLegs, amount: number, why: string, ctx: StepContext): Promise<void> {
    const { info, asset } = legs;
    const share = spotShare(bot.leverage);
    const size = floorTo((amount * share) / asset.markPx, Math.min(asset.szDecimals, legs.token.szDecimals));
    if (!(size * asset.markPx >= MIN_ORDER_USD)) {
      book.blocked = `Zu klein für Hyperliquid: ein Teil wäre ${dollarText(size * asset.markPx)} (mindestens ${dollarText(MIN_ORDER_USD)}).`;
      return;
    }
    const margin = amount - size * asset.markPx;
    await this.act(bot, state, ctx, {
      chainId: HYPERCORE_ID,
      title: `Funding-Carry in ${info.coin}: ${num(size, legs.token.szDecimals)} ${info.spot} kaufen und ${info.perp} gleich groß shorten (${dollarText(amount)})`,
      lines: [why, `Marge ${dollarText(margin)} im Perps-Konto (Hebel ${bot.leverage}×, Cross), Kurs ${priceUsdText(asset.markPx)}, Orders sofort oder gar nicht, höchstens ${percentText(CARRY_SLIPPAGE * 100)} vom Kurs.`],
      usd: amount,
      limited: true,
      run: async (progress) => {
        // the USDC where each leg needs it: the margin in the perps account, the rest for the spot buy
        const perpFree = book.perpUsdc ?? 0;
        const spotFree = book.spotUsdc ?? 0;
        const needSpot = size * asset.markPx * (1 + CARRY_SLIPPAGE + CARRY_SPOT_COST);
        if (perpFree < margin) await this.coreUsdTransfer(Math.min(margin - perpFree, Math.max(0, spotFree - needSpot)), true, progress);
        else if (spotFree < needSpot) await this.coreUsdTransfer(Math.min(needSpot - spotFree, Math.max(0, perpFree - margin)), false, progress);
        const want = Math.max(1, Math.min(asset.maxLeverage, Math.ceil(bot.leverage)));
        await this.coreAction(updateLeverageAction(asset.index, want, true));
        progress(`${info.perp} shorten …`);
        // saved before the short goes out: a lost answer must not leave it as a stranger's position without a stop
        book.opening = { coin: info.coin, size, spotBefore: legs.wallet, at: Date.now() };
        this.saveState(bot.id, state);
        const shortFill = await this.corePerpOrder(asset, size, false, progress);
        let spotFill: { size: number; avgPx: number };
        try {
          spotFill = await this.coreSpotOrder(legs, true, shortFill.size, progress);
        } catch (error) {
          // (nobody knows whether the spot leg was filled: `opening` stays, and the next look takes over the short and evens out
          // the spot side. To close the short here would leave coins the bot knows nothing of)
          if (error instanceof BotNoAnswer || isSilentService(error)) throw error;
          // without the spot leg the short would bet on falling prices: it goes again at once
          const back = await this.corePerpOrder(asset, shortFill.size, true, progress).then(() => true, () => false);
          // taken back: nothing is open; else the next look takes the short over and buys the spot leg
          if (back) book.opening = undefined;
          throw error;
        }
        book.opening = undefined;
        book.coin = info.coin;
        book.size = spotFill.size;
        book.refPx = shortFill.avgPx;
        book.next = undefined;
        book.feesUsd = round2(book.feesUsd + shortFill.size * shortFill.avgPx * PERPS_TAKER_FEE + spotFill.size * spotFill.avgPx * CARRY_SPOT_COST);
        book.fundingSeen = 0;
        return {
          text: `Carry in ${info.coin}: ${num(spotFill.size, legs.token.szDecimals)} ${info.spot} zu ${priceUsdText(spotFill.avgPx)} gekauft, ${info.perp} short zu ${priceUsdText(shortFill.avgPx)}.`,
          usd: spotFill.size * spotFill.avgPx,
        };
      },
    });
  }

  /** After a large move: the legs back to the share of the leverage (price up: spot sold into margin; down: the reverse). */
  private async carryRebalance(bot: CarryBot, state: BotState, book: CarryBook, legs: CarryLegs, ctx: StepContext): Promise<void> {
    const { info, asset, held } = legs;
    // the value of the legs at the last balance stays: price up, the spot sold pays the short's loss into the margin;
    // price down, the short's profit buys spot (the funding received stays as margin)
    const target = floorTo((held * (book.refPx ?? asset.markPx)) / asset.markPx, Math.min(asset.szDecimals, legs.token.szDecimals));
    const delta = target - held;
    const up = asset.markPx > (book.refPx ?? 0);
    if (Math.abs(delta) * asset.markPx < MIN_ORDER_USD) {
      book.refPx = asset.markPx;
      return;
    }
    await this.act(bot, state, ctx, {
      chainId: HYPERCORE_ID,
      title: `Carry ausgleichen: ${info.coin} ${up ? 'gestiegen' : 'gefallen'}, ${num(Math.abs(delta), legs.token.szDecimals)} ${info.spot} ${delta < 0 ? 'verkaufen' : 'kaufen'}`,
      lines: [`Kurs ${priceUsdText(asset.markPx)} statt ${priceUsdText(book.refPx ?? 0)}: ${up ? 'der Short braucht Marge' : 'der Short hat Gewinn, der Spot wird nachgekauft'}.`],
      usd: Math.abs(delta) * asset.markPx,
      limited: false,
      urgent: true,
      run: async (progress) => {
        if (delta < 0) {
          const sold = await this.coreSpotOrder(legs, false, -delta, progress);
          await this.coreUsdTransfer(sold.size * sold.avgPx * (1 - CARRY_SPOT_COST), true, progress);
          await this.corePerpOrder(asset, sold.size, true, progress);
          book.size = held - sold.size;
          book.feesUsd = round2(book.feesUsd + sold.size * sold.avgPx * (CARRY_SPOT_COST + PERPS_TAKER_FEE));
        } else {
          await this.coreUsdTransfer(delta * asset.markPx * (1 + CARRY_SLIPPAGE + CARRY_SPOT_COST), false, progress);
          const bought = await this.coreSpotOrder(legs, true, delta, progress);
          await this.corePerpOrder(asset, bought.size, false, progress);
          book.size = held + bought.size;
          book.feesUsd = round2(book.feesUsd + bought.size * bought.avgPx * (CARRY_SPOT_COST + PERPS_TAKER_FEE));
        }
        book.refPx = asset.markPx;
        return { text: `Carry in ${info.coin} ausgeglichen: ${num(book.size, legs.token.szDecimals)} ${info.spot} je Seite, Kurs ${priceUsdText(asset.markPx)}.`, usd: Math.abs(delta) * asset.markPx };
      },
    });
  }

  /** The short's stop at the exchange (no limits, no proposal: it only protects), placed again when the legs changed. */
  private async carryStop(bot: CarryBot, book: CarryBook, legs: CarryLegs, openBody: unknown): Promise<void> {
    const { asset, short, position } = legs;
    if (!(short > 0) || !book.refPx) return;
    const trigger = carryStopPx(book.refPx, bot.leverage, position?.liquidationPx);
    const orders = parseOpenOrders(openBody).filter((order) => order.coin === asset.name && order.reduceOnly && order.isTrigger);
    const mine = orders.find((order) => order.oid === book.stopOid);
    if (mine && Math.abs(mine.size - short) <= short * 0.01 && Math.abs((mine.triggerPx ?? 0) / trigger - 1) < 0.01) return;
    const answer = await this.coreAction(perpOrderAction([stopOrder(asset, -short, trigger)]));
    const [status] = parseOrderStatuses(answer);
    if (!status || status.error) {
      this.log(bot, 'warnung', `Stop für den ${asset.name}-Short nicht gesetzt: ${coreErrorText(status?.error ?? 'keine Antwort')}`);
      return;
    }
    // only its own stop goes (a stop of the user or another bot on the coin stays)
    const old = mine;
    book.stopOid = status.resting?.oid;
    book.stopPx = trigger;
    if (old?.oid !== undefined && old.oid !== book.stopOid) await this.coreAction(cancelAction([{ asset: asset.index, oid: old.oid }])).catch(() => undefined);
  }

  /** A perp order of the carry, at once or not at all; `close` only reduces the short. */
  private async corePerpOrder(asset: PerpAsset, size: number, close: boolean, progress: Progress): Promise<{ size: number; avgPx: number }> {
    progress(close ? `${asset.name}-Short verkleinern …` : `${asset.name} shorten …`);
    const answer = await this.coreAction(perpOrderAction([marketOrder(asset, close ? size : -size, CARRY_SLIPPAGE, close)]));
    const status = knownOutcome(parseOrderResult(answer));
    if (!status.filled) throw new BotError(`Hyperliquid hat die ${asset.name}-Order nicht ausgeführt (kein Gegenüber innerhalb von 1 %).`);
    return status.filled;
  }

  /** A spot order of the carry on HyperCore (the coin against USDC), at once or not at all. */
  private async coreSpotOrder(legs: CarryLegs, isBuy: boolean, size: number, progress: Progress): Promise<{ size: number; avgPx: number }> {
    const { pair, token, asset } = legs;
    const amount = floorTo(size, token.szDecimals);
    if (!(amount > 0)) throw new BotError(`Zu klein für die Schritte von ${token.name} auf HyperCore.`);
    const reference = pair.price ?? asset.markPx;
    progress(`${token.name} ${isBuy ? 'kaufen' : 'verkaufen'} …`);
    const answer = await this.coreAction(orderAction(SPOT_ASSET_OFFSET + pair.index, isBuy, spotPrice(reference * (isBuy ? 1 + CARRY_SLIPPAGE : 1 - CARRY_SLIPPAGE), token.szDecimals), wireNumber(amount, token.szDecimals)));
    const result = knownOutcome(parseOrderResult(answer));
    if (!result.filled) throw new BotError(`HyperCore hat die ${token.name}-Order nicht ausgeführt (kein Gegenüber innerhalb von 1 %).`);
    return result.filled;
  }

  /** USDC between the spot and the perps account on HyperCore (signed by the wallet like the HyperCore card does). */
  private async coreUsdTransfer(amount: number, toPerp: boolean, progress: Progress): Promise<void> {
    const value = floorTo(amount, 2);
    if (!(value >= 0.01)) return;
    progress(toPerp ? 'USDC ins Perps-Konto …' : 'USDC ins Spot-Konto …');
    const wallet = this.hooks.wallet;
    const signer = wallet.requireEngine().signerOn(wallet.provider(HYPEREVM_ID));
    const nonce = coreNonce();
    const action = usdClassTransferAction(wireNumber(value, 2), toPerp, nonce);
    const signature = await signUserAction(signer, action, 'HyperliquidTransaction:UsdClassTransfer', USD_CLASS_TRANSFER_FIELDS);
    const answer = parseExchange(await this.apiJson(exchangeRequest(exchangeBody(action, nonce, signature)), 'Hyperliquid'));
    if (!answer.ok) throw new CoreRefusal(coreErrorText(answer.error));
  }

  private async coreInfo(body: Record<string, unknown>): Promise<unknown> {
    return this.apiJson(infoRequest(body), 'Hyperliquid');
  }

  /** Signs an action with the wallet (as the HyperCore card does) and sends it; Hyperliquid's refusal as a BotError. */
  private async coreAction(action: Record<string, unknown>): Promise<unknown> {
    const wallet = this.hooks.wallet;
    const signer = wallet.requireEngine().signerOn(wallet.provider(HYPEREVM_ID));
    const nonce = coreNonce();
    const signature = await signL1Action(signer, action, nonce);
    const answer = parseExchange(await this.apiJson(exchangeRequest(exchangeBody(action, nonce, signature)), 'Hyperliquid'));
    if (!answer.ok) throw new CoreRefusal(coreErrorText(answer.error));
    return answer.data;
  }

  /**
   * The book against the perps account: a position that is gone was closed by its stop or by hand (booked at the
   * price of now), a smaller one was partly closed; a coin with a position the bot did not open is left out. Funding
   * Hyperliquid booked since the last look counts against the capital.
   */
  private async syncPerps(bot: PortfolioBot, state: BotState, book: PortfolioBook, account: PerpState, market: Map<string, PerpAsset>, blocked: Record<string, string>, now: number): Promise<void> {
    const held = book.perps!;
    const onExchange = new Map(account.positions.map((position) => [position.coin, position]));
    this.takeOverLostOrder(bot, state, book, onExchange, market, now);
    // a position that went or shrank without the bot (its stop fired, closed by hand): booked at the exchange's fills;
    // fills after the last look are new (its own orders filled before its end; 5 s for the clocks)
    const seen = (book.perpsSeenAt ?? book.account?.at ?? now - DAY_MS) + 5_000;
    const gone = Object.entries(held).some(([coin, position]) => {
      const there = onExchange.get(coin);
      return !there || Math.sign(there.size) !== Math.sign(position.size) || Math.abs(there.size) < Math.abs(position.size) - 10 ** -(market.get(coin)?.szDecimals ?? 6) / 2;
    });
    let fills: PerpFill[] | undefined;
    if (gone) {
      try {
        fills = parseFills(await this.coreInfo(userFillsRequest(this.engine().address, seen - 65_000)));
      } catch {
        fills = undefined; // without them: booked at the stop or the mark, as before
      }
    }
    for (const [coin, position] of Object.entries(held)) {
      const there = onExchange.get(coin);
      const step = 10 ** -(market.get(coin)?.szDecimals ?? 6);
      if (!there || Math.sign(there.size) !== Math.sign(position.size)) {
        const byStop = fills && position.stopOid !== undefined ? closedByFills(fills, coin, position.size, 0, position.stopOid) : undefined;
        const filled = byStop && byStop.size >= Math.abs(position.size) - step / 2 ? byStop : fills ? closedByFills(fills, coin, position.size, seen) : undefined;
        const exact = filled !== undefined && filled.size >= Math.abs(position.size) - step / 2;
        const price = exact
          ? filled.px
          : position.stopPx && market.get(coin) && (position.size > 0 ? market.get(coin)!.markPx <= position.stopPx * 1.02 : market.get(coin)!.markPx >= position.stopPx * 0.98)
            ? position.stopPx
            : (market.get(coin)?.markPx ?? position.markPx ?? position.entryPx);
        const profit = exact ? filled.profit : position.size * (price - position.entryPx) - Math.abs(position.size) * price * PERPS_TAKER_FEE;
        this.addPortfolioProfit(bot, state, profit);
        delete held[coin];
        // the coin opens again only after the next daily close (else the rule of yesterday would buy it at once)
        (book.stopped ??= {})[coin] = state.nextAt ?? now + DAY_MS;
        const text = `${coin}-Position ist nicht mehr im Perps-Konto (Stop an der Börse ausgelöst oder von Hand geschlossen): gebucht ${exact ? `zum Ausführungspreis ${priceUsdText(price)} laut Hyperliquid (nach Gebühren)` : `zu etwa ${priceUsdText(price)}`} · ${signedDollars(profit)}.`;
        note(state, { at: now, test: false, ok: profit >= 0, text, chainId: HYPERCORE_ID });
        this.tell(bot, text);
        continue;
      }
      if (Math.abs(there.size) < Math.abs(position.size) - step / 2) {
        const closed = position.size - there.size;
        const filled = fills ? closedByFills(fills, coin, position.size, seen) : undefined;
        const exact = filled !== undefined && Math.abs(filled.size - Math.abs(closed)) <= step;
        const price = market.get(coin)?.markPx ?? position.entryPx;
        this.addPortfolioProfit(bot, state, exact ? filled.profit : closed * (price - position.entryPx));
        position.size = there.size;
      } else if (Math.abs(there.size) > Math.abs(position.size) + step / 2) {
        blocked[coin] = `Im Perps-Konto ist die ${coin}-Position größer als die des Bots (von Hand dazugekauft?): er lässt ${coin} aus, bis es wieder passt.`;
      }
      position.liquidationPx = there.liquidationPx;
      // Hyperliquid counts funding since the position opened; the book takes what came since the last look
      if (position.fundingSeen === undefined) position.fundingSeen = there.fundingSinceOpen;
      const paid = there.fundingSinceOpen - position.fundingSeen;
      if (Math.abs(paid) > 1e-6) {
        position.fundingSeen = there.fundingSinceOpen;
        position.fundingUsd += paid;
        book.fundingUsd = round2((book.fundingUsd ?? 0) + paid);
        this.addPortfolioProfit(bot, state, -paid);
      }
      onExchange.delete(coin);
    }
    // positions of the bot's coins it did not open: not its own, left alone
    for (const coin of onExchange.keys()) {
      if (bot.coins.includes(coin)) blocked[coin] = `Im Perps-Konto liegt schon eine ${coin}-Position, die nicht vom Bot ist: er lässt ${coin} aus.`;
    }
  }

  /**
   * An order whose answer never came (the network dropped after it went out): what it filled is in the perps account.
   * A position that grew in the order's direction (at most by the order) or shrank by a reduce-only order is taken over
   * at the exchange's prices, so the bot keeps managing it (and sets its stop) instead of leaving it out as not its own.
   */
  private takeOverLostOrder(bot: PortfolioBot, state: BotState, book: PortfolioBook, onExchange: ReadonlyMap<string, PerpPosition>, market: Map<string, PerpAsset>, now: number): void {
    const sent = book.perpsOrder;
    if (!sent) return;
    book.perpsOrder = undefined;
    const held = book.perps!;
    const there = onExchange.get(sent.coin);
    const mine = held[sent.coin];
    const step = 10 ** -(market.get(sent.coin)?.szDecimals ?? 6);
    const bookSize = mine?.size ?? 0;
    const thereSize = there?.size ?? 0;
    const change = thereSize - bookSize;
    // the book moved on since (or nothing was filled): nothing to take over
    if (bookSize !== sent.before || Math.abs(change) < step / 2 || Math.sign(change) !== Math.sign(sent.size)) return;
    if (Math.abs(change) > Math.abs(sent.size) * 1.01 + step) return;
    const mark = market.get(sent.coin)?.markPx ?? there?.entryPx ?? mine?.entryPx ?? 0;
    let text: string;
    if (sent.reduceOnly) {
      if (!mine || Math.abs(thereSize) > Math.abs(bookSize) || Math.sign(thereSize) === -Math.sign(bookSize)) return;
      const profit = -change * (mark - mine.entryPx) - Math.abs(change) * mark * PERPS_TAKER_FEE;
      book.feesUsd = round2((book.feesUsd ?? 0) + Math.abs(change) * mark * PERPS_TAKER_FEE);
      this.addPortfolioProfit(bot, state, profit);
      if (Math.abs(thereSize) < step / 2) delete held[sent.coin];
      else mine.size = thereSize;
      text = `${sent.coin}-Perp: Die Antwort auf die Order kam nicht an, sie war aber ausgeführt (${num(Math.abs(change), 4)} ${sent.coin} zu etwa ${priceUsdText(mark)} · ${signedDollars(profit)}).`;
    } else {
      if (!there) return;
      const fee = Math.abs(change) * there.entryPx * PERPS_TAKER_FEE;
      book.feesUsd = round2((book.feesUsd ?? 0) + fee);
      this.addPortfolioProfit(bot, state, -fee);
      if (mine) {
        mine.size = thereSize;
        mine.entryPx = there.entryPx;
      } else held[sent.coin] = { size: thereSize, entryPx: there.entryPx, markPx: mark, at: now, fundingUsd: 0 };
      text = `${sent.coin}-Perp: Die Antwort auf die Order kam nicht an, sie war aber ausgeführt: Position ${thereSize > 0 ? 'long' : 'short'} ${dollarText(Math.abs(thereSize) * mark)} übernommen (Einstieg ${priceUsdText(there.entryPx)}).`;
    }
    note(state, { at: now, test: false, ok: true, text, usd: Math.abs(change) * mark, chainId: HYPERCORE_ID });
    this.log(bot, 'warnung', text);
  }

  /** Paper: funding since the last look at the exchange's rate, and a stop the price ran through (closed at its price, a little worse). */
  private paperPerpsLook(bot: PortfolioBot, state: BotState, book: PortfolioBook, market: Map<string, PerpAsset>, now: number): void {
    const held = book.perps!;
    for (const [coin, position] of Object.entries(held)) {
      const asset = market.get(coin);
      if (!asset) continue;
      const hours = Math.max(0, (now - position.at) / 3_600_000);
      const paid = position.size * asset.markPx * asset.funding * hours;
      position.at = now;
      position.fundingUsd += paid;
      book.fundingUsd = round2((book.fundingUsd ?? 0) + paid);
      this.addPortfolioProfit(bot, state, -paid);
      if (position.stopPx && (position.size > 0 ? asset.markPx <= position.stopPx : asset.markPx >= position.stopPx)) {
        const price = position.stopPx * (position.size > 0 ? 1 - PERPS_STOP_SLIPPAGE : 1 + PERPS_STOP_SLIPPAGE);
        this.paperPerpsFill(bot, state, book, coin, -position.size, { ...asset, markPx: price, midPx: price }, 'Stop ausgelöst', now);
        (book.stopped ??= {})[coin] = state.nextAt ?? now + DAY_MS;
      }
    }
  }

  /** A fill on paper at the mark price with the taker fee and a little for the book. */
  private paperPerpsFill(bot: PortfolioBot, state: BotState, book: PortfolioBook, coin: string, size: number, asset: PerpAsset, why: string, now: number): void {
    const rounded = Math.sign(size) * floorTo(Math.abs(size), asset.szDecimals);
    if (!rounded) return;
    const price = asset.markPx * (rounded > 0 ? 1 + (PERPS_COST_PER_SIDE - PERPS_TAKER_FEE) : 1 - (PERPS_COST_PER_SIDE - PERPS_TAKER_FEE));
    const before = book.perps![coin];
    const reducing = before !== undefined && Math.sign(before.size) !== Math.sign(rounded);
    const profit = this.bookPerpsFill(bot, state, book, coin, rounded, price, now);
    const position = book.perps![coin];
    if (position) position.stopPx = stopTrigger(asset.markPx, position.size, perpsStopDistance(perpsLeverage(bot)));
    const result = reducing ? ` · ${signedDollars(profit)}` : ` · Gebühr ${dollarText(Math.abs(profit))}`;
    const text = `Papier: ${coin}-Perp ${rounded > 0 ? 'kaufen' : 'verkaufen'} ${num(Math.abs(rounded), asset.szDecimals)} zu ${priceUsdText(price)} (${dollarText(Math.abs(rounded) * price)}, ${why})${result}.`;
    note(state, { at: now, test: true, paper: true, ok: !reducing || profit >= 0, text, usd: Math.abs(rounded) * price, chainId: HYPERCORE_ID });
    this.log(bot, 'info', text);
  }

  /** Books a fill (coins signed, average price): a new or larger position, or a smaller one with its profit; returns that profit after the fee. */
  private bookPerpsFill(bot: PortfolioBot, state: BotState, book: PortfolioBook, coin: string, size: number, price: number, now: number): number {
    const held = book.perps!;
    const fee = Math.abs(size) * price * PERPS_TAKER_FEE;
    book.feesUsd = round2((book.feesUsd ?? 0) + fee);
    const position = held[coin];
    let profit = -fee;
    if (!position) held[coin] = { size, entryPx: price, markPx: price, at: now, fundingUsd: 0 };
    else if (Math.sign(position.size) === Math.sign(size)) {
      position.entryPx = (position.size * position.entryPx + size * price) / (position.size + size);
      position.size += size;
    } else {
      const closed = Math.sign(position.size) * Math.min(Math.abs(size), Math.abs(position.size));
      profit += closed * (price - position.entryPx);
      position.size -= closed;
      if (Math.abs(position.size) * price < 0.5) delete held[coin];
    }
    this.addPortfolioProfit(bot, state, profit);
    return round2(profit);
  }

  /** One order with real money (IOC within 1 % of the book's middle), through the mode's proposal and limits. */
  private async perpsTrade(bot: PortfolioBot, state: BotState, book: PortfolioBook, move: PerpsMove, asset: PerpAsset, leverage: number, ctx: StepContext, now: number): Promise<true | string> {
    const position = book.perps![move.coin];
    let size = move.close ? -(position?.size ?? 0) : move.usd / asset.markPx;
    // new exposure in steps within the limits (as the spot trader buys); closing and lowering go whole
    if (!move.reduceOnly) {
      const room = roomUsd(bot, state, now);
      if (room < PERPS_MIN_ORDER_USD) return `Limit erreicht (heute noch ${dollarText(room)} frei).`;
      if (Math.abs(size) * asset.markPx > room) size = (size * room) / (Math.abs(size) * asset.markPx);
    }
    if (!(floorTo(Math.abs(size), asset.szDecimals) > 0)) return 'Zu klein für die Schritte des Coins auf Hyperliquid.';
    const want = Math.max(1, Math.min(asset.maxLeverage, Math.ceil(leverage)));
    const side = size > 0 ? 'kaufen' : 'verkaufen';
    await this.act(bot, state, ctx, {
      chainId: HYPERCORE_ID,
      title: `${move.coin}-Perp ${side} für etwa ${dollarText(Math.abs(size) * asset.markPx)} (${move.why})`,
      lines: [
        `Hyperliquid, Kurs ${priceUsdText(asset.markPx)}, Order sofort oder gar nicht, höchstens ${percentText(PERPS_ORDER_SLIPPAGE * 100)} vom Kurs.`,
        move.reduceOnly ? 'Verkleinert oder schließt die Position nur.' : `Hebel des Kapitals ${num(leverage, 1)}×, Marge über das ganze Perps-Konto (Cross), Stop an der Börse ${percentText(perpsStopDistance(leverage) * 100)} vom Kurs.`,
      ],
      usd: Math.abs(size) * asset.markPx,
      // closing and lowering protect; only new exposure counts for the limits
      limited: !move.reduceOnly,
      urgent: true,
      run: async () => {
        if (!move.reduceOnly && (book.leverageSet ??= {})[move.coin] !== want) {
          await this.coreAction(updateLeverageAction(asset.index, want, true));
          book.leverageSet[move.coin] = want;
        }
        // kept before it goes out: if its answer gets lost, the next look takes over what it filled (syncPerps)
        book.perpsOrder = { coin: move.coin, size, reduceOnly: move.reduceOnly, before: book.perps![move.coin]?.size ?? 0, at: Date.now() };
        this.saveState(bot.id, state);
        let answer: unknown;
        try {
          answer = await this.coreAction(perpOrderAction([marketOrder(asset, size, PERPS_ORDER_SLIPPAGE, move.reduceOnly)]));
        } catch (error) {
          if (error instanceof CoreRefusal) book.perpsOrder = undefined;
          throw error;
        }
        const outcome = parseOrderResult(answer);
        // (an answer that does not say what became of it: the next look takes over what it filled)
        if (!outcome.lost) book.perpsOrder = undefined;
        const status = knownOutcome(outcome);
        if (!status.filled) throw new BotError('Hyperliquid hat die Order nicht ausgeführt (kein Gegenüber innerhalb von 1 %).');
        const filled = Math.sign(size) * status.filled.size;
        const profit = this.bookPerpsFill(bot, state, book, move.coin, filled, status.filled.avgPx, Date.now());
        const left = book.perps![move.coin];
        const where = left ? `Position ${left.size > 0 ? 'long' : 'short'} ${dollarText(Math.abs(left.size) * status.filled.avgPx)}` : 'Position geschlossen';
        return { text: `${move.coin}-Perp ${side}: ${num(status.filled.size, asset.szDecimals)} zu ${priceUsdText(status.filled.avgPx)} · ${where}${move.reduceOnly ? ` · ${signedDollars(profit)}` : ''}`, usd: status.filled.size * status.filled.avgPx };
      },
    });
    return true;
  }

  /**
   * The stops at the exchange: one reduce-only stop market order per position, as large as the position, placed again
   * when the position changed or the price moved its way by a third of the distance; stops of closed positions go.
   */
  private async perpsStops(bot: PortfolioBot, state: BotState, book: PortfolioBook, market: Map<string, PerpAsset>, orders: PerpOpenOrder[], leverage: number, now: number): Promise<void> {
    const held = book.perps!;
    const distance = perpsStopDistance(leverage);
    const cancels: { asset: number; oid: number }[] = [];
    // a stop that moves is placed anew first and the old one cancelled only once the new one rests (cancelled first, a
    // failed placing on a weak network left the position without any stop until the next look)
    const place: { coin: string; order: PerpOrderWire; px: number; old?: { asset: number; oid: number } }[] = [];
    const mine = new Set<number>();
    for (const [coin, position] of Object.entries(held)) {
      const asset = market.get(coin);
      if (!asset) continue;
      const order = orders.find((entry) => entry.oid === position.stopOid);
      const sizeFits = order !== undefined && Math.abs(order.size - Math.abs(position.size)) < 10 ** -asset.szDecimals / 2;
      const unsafe = stopBeyondLiquidation(position.size, position.stopPx, position.liquidationPx);
      if (order && sizeFits && !unsafe && !stopIsStale(asset.markPx, position.size, position.stopPx, distance)) {
        mine.add(order.oid);
        continue;
      }
      const px = safeStopPx(asset.markPx, position.size, distance, position.liquidationPx);
      if (px !== stopTrigger(asset.markPx, position.size, distance)) {
        this.log(bot, 'warnung', `Stop für ${coin} näher am Kurs als üblich (${priceUsdText(px)}): die Liquidation liegt bei ${priceUsdText(position.liquidationPx!)} (Marge über das ganze Perps-Konto).`);
      }
      place.push({ coin, order: stopOrder(asset, position.size, px), px, old: order ? { asset: asset.index, oid: order.oid } : undefined });
    }
    // stops the bot placed for positions that are gone
    for (const order of orders) {
      const own = Object.values(held).some((position) => position.stopOid === order.oid);
      if (!own && order.isTrigger && order.reduceOnly && book.stopOids?.includes(order.oid) && market.get(order.coin)) cancels.push({ asset: market.get(order.coin)!.index, oid: order.oid });
    }
    try {
      if (place.length) {
        const statuses = parseOrderStatuses(await this.coreAction(perpOrderAction(place.map((entry) => entry.order))));
        place.forEach((entry, i) => {
          const status = statuses[i];
          const position = held[entry.coin]!;
          if (status?.resting?.oid !== undefined) {
            position.stopOid = status.resting.oid;
            position.stopPx = Number(entry.order.t && 'trigger' in entry.order.t ? entry.order.t.trigger.triggerPx : entry.px);
            if (entry.old) cancels.push(entry.old);
          } else {
            // the old stop (if any) keeps guarding the position until a new one rests
            if (entry.old) mine.add(entry.old.oid);
            this.log(bot, 'warnung', `Stop für ${entry.coin} an der Börse nicht gesetzt: ${coreErrorText(status?.error ?? 'keine Antwort')}${entry.old ? '; der bisherige bleibt' : ''}.`);
          }
        });
      }
      if (cancels.length) await this.coreAction(cancelAction(cancels));
      cancels.length = 0;
    } catch (error) {
      this.log(bot, 'warnung', `Stops an der Börse gerade nicht gesetzt (${errorText(error)}); der Bot versucht es beim nächsten Blick.`);
    }
    // stops it could not cancel stay its own: the next look cancels them (they belong to no position any more)
    book.stopOids = [...Object.values(held).flatMap((position) => (position.stopOid !== undefined ? [position.stopOid] : [])), ...cancels.map((cancel) => cancel.oid)];
    void now;
    void state;
  }

  /**
   * The app brought a newer rule (src/trading/portfolio.ts, PORTFOLIO_RULE): the signals and the review were worked
   * out with the old one, so the bot reads the candles again (now with highs and lows) and reviews anew; what it holds
   * stays and follows the new targets.
   */
  private portfolioRuleChanged(bot: PortfolioBot, state: BotState, book: PortfolioBook, now: number): void {
    const old = book.rule;
    book.rule = PORTFOLIO_RULE;
    book.signals = undefined;
    book.review = undefined;
    book.risks = undefined;
    book.blocked = undefined;
    state.nextAt = undefined;
    // a bot that never had signals (created a moment ago with an older app) needs no word about it
    if (old === undefined && !Object.keys(book.holdings).length && !book.curve) return;
    const text =
      'Neue Regel: Durchschnitte von 40, 80 und 160 Tagen statt 50, 100 und 200, und ein Coin wechselt die Seite eines Durchschnitts erst 2 % darüber oder darunter ' +
      '(weniger Hin und Her). Im Rückblick seit Juni 2021 brachte das mehr bei fast gleichem Rückgang. Der Bot rechnet den Rückblick neu, was er hält, folgt den neuen Zielen.';
    note(state, { at: now, test: false, ok: true, text, chainId: bot.chainId });
    this.log(bot, 'info', text);
  }

  /**
   * The review is worked out again at this look: an older app made it without both risks, or it ends a month ago (the
   * card shows the rule over the newest days).
   */
  private portfolioReviewDue(state: BotState, book: PortfolioBook, now: number): void {
    if (!book.review || (book.risks && now - book.review.to <= PORTFOLIO_REVIEW_MS)) return;
    book.review = undefined;
    state.nextAt = undefined;
  }

  /** The targets with the bot's settings of now, from the candles it has (what the traders with leverage expect stays). */
  private storedSignals(bot: PortfolioBot, book: PortfolioBook): CoinSignal[] | undefined {
    if (!book.signals) return undefined;
    const before = new Map(book.signals.map((signal) => [signal.coin, signal]));
    const signals = portfolioSignals(this.storedCloses(bot.id), bot.coins, bot.risk);
    for (const signal of signals) {
      const { funding, openInterestUsd } = before.get(signal.coin) ?? {};
      if (funding !== undefined) Object.assign(signal, { funding, openInterestUsd });
    }
    return signals.length ? signals : undefined;
  }

  /** The review with both risks, for the choice on the card (leverage above 1× only with the calm one). */
  private riskComparison(bot: PortfolioBot, closes: ReadonlyMap<string, DailyCloses>, review: PortfolioReview): RiskComparison {
    const other = withRisk(bot, bot.risk === 'calm' ? 'normal' : 'calm');
    const run =
      other.venue === 'perps'
        ? reviewPortfolio(closes, other.coins, other.risk, PERPS_COST_PER_SIDE, undefined, 0, [], { perps: this.perpsReviewRun(other, closes) })
        : reviewPortfolio(closes, other.coins, other.risk, PORTFOLIO_COST_PER_SIDE, undefined, 0);
    return {
      from: review.from,
      to: review.to,
      [bot.risk]: { total: review.total, maxDrawdown: review.maxDrawdown },
      ...(run ? { [other.risk]: { total: run.total, maxDrawdown: run.maxDrawdown } } : {}),
    };
  }

  /** The test mode was switched on or off: the paper and the real holdings are two separate books. */
  private portfolioModeChanged(bot: PortfolioBot, state: BotState, book: PortfolioBook, paper: boolean, now: number, why?: string): void {
    const coins = Object.keys(book.holdings);
    if (coins.length) {
      const text = why
        ? `${why}: ${coins.join(', ')} aus früheren Käufen ${coins.length === 1 ? 'bleibt' : 'bleiben'} im Wallet; der Bot verwaltet ${coins.length === 1 ? 'es' : 'sie'} nicht mehr.`
        : paper
        ? `Testmodus: ${coins.join(', ')} aus echten Käufen ${coins.length === 1 ? 'bleibt' : 'bleiben'} im Wallet; der Bot verwaltet ${coins.length === 1 ? 'es' : 'sie'} nicht mehr und rechnet auf dem Papier weiter.`
        : 'Ab jetzt echtes Geld: das Papier-Depot ist aufgelöst, der Bot kauft nach seiner Regel mit dem Budget.';
      note(state, { at: now, test: false, ok: true, text, chainId: bot.chainId });
      this.log(bot, 'info', text);
    }
    if (book.cash && !book.cash.paper) {
      const text = `Testmodus: das freie Geld bleibt in ${book.cash.name} (${chainLabel(book.cash.chainId)}, unter „Meine Vaults“); der Bot verwaltet es nicht mehr.`;
      note(state, { at: now, test: false, ok: true, text, chainId: book.cash.chainId });
      this.log(bot, 'info', text);
    }
    const positions = Object.keys(book.perps ?? {});
    if (positions.length && !book.paper) {
      const text = `${why ?? 'Testmodus'}: die ${positions.join(', ')}-Positionen im Perps-Konto auf Hyperliquid bleiben offen (mit ihren Stops an der Börse); der Bot verwaltet sie nicht mehr. Schließen kannst du sie auf app.hyperliquid.xyz.`;
      note(state, { at: now, test: false, ok: true, text, chainId: HYPERCORE_ID });
      this.log(bot, 'info', text);
    }
    book.perps = undefined;
    book.leverageSet = undefined;
    book.fundingUsd = undefined;
    book.feesUsd = undefined;
    book.account = undefined;
    book.stopOids = undefined;
    book.stopped = undefined;
    book.perpsOrder = undefined;
    book.cash = undefined;
    book.interestUsd = undefined;
    book.parkLookAt = undefined;
    book.parkNote = undefined;
    // a new book: its money starts in its source again
    book.spots = undefined;
    book.holdings = {};
    book.paper = paper;
    book.halted = undefined;
    book.peakUsd = bot.budgetUsd;
    book.curve = undefined;
    book.withdrawnUsd = undefined;
    state.capitalUsd = bot.budgetUsd;
    state.budgetSetUsd = bot.budgetUsd;
  }

  /** The user saved the portfolio trader: other coins or risk mean a new rule, another budget a new capital. */
  private portfolioChanged(bot: PortfolioBot, before: BotSettings, state: BotState): void {
    const book = state.portfolio;
    const old = before.kind === 'portfolio' ? before : undefined;
    if (old && (old.venue ?? 'spot') !== (bot.venue ?? 'spot') && book) {
      // another place to trade: a new book (positions and coins it holds stay where they are)
      this.portfolioModeChanged(bot, state, book, bot.mode === 'test', Date.now(), bot.venue === 'perps' ? 'Ab jetzt auf Hyperliquid' : 'Ab jetzt auf DEXen');
    }
    if (old && old.risk !== bot.risk) {
      const lowered = perpsLeverage(old) > 1 && perpsLeverage(bot) === 1;
      const text =
        `Risiko „${PORTFOLIO_RISK_WORDS[bot.risk]}“ statt „${PORTFOLIO_RISK_WORDS[old.risk]}“${lowered ? `, Hebel 1× statt ${num(perpsLeverage(old), 1)}×` : ''}: ` +
        `der Bot passt beim nächsten Durchlauf an, was er hält.`;
      note(state, { at: Date.now(), test: bot.mode === 'test', paper: bot.mode === 'test', ok: true, text, chainId: bot.chainId });
      this.log(bot, 'info', text);
    }
    if (!old || portfolioRuleKey(old) !== portfolioRuleKey(bot)) {
      if (book) {
        // only the risk is another one: the new targets come from the candles it has, and what both risks brought stays
        const riskOnly = old !== undefined && portfolioRuleKey({ ...old, risk: bot.risk }) === portfolioRuleKey(bot);
        book.signals = riskOnly ? this.storedSignals(bot, book) : undefined;
        if (!riskOnly) book.risks = undefined;
        book.review = undefined;
        book.blocked = undefined;
      }
      state.nextAt = undefined;
      // coins it holds but no longer trades stay in the wallet: the bot sells only what it manages
      for (const coin of Object.keys(book?.holdings ?? {})) {
        if (bot.coins.includes(coin)) continue;
        note(state, { at: Date.now(), test: book!.paper, paper: book!.paper, ok: true, text: `${coin} ist nicht mehr dabei: ${book!.paper ? 'auf dem Papier verkauft' : 'bleibt im Wallet, der Bot verwaltet es nicht mehr'}.`, chainId: bot.chainId });
        if (book!.paper) {
          const holding = book!.holdings[coin]!;
          this.addPortfolioProfit(bot, state, toNumber(BigInt(holding.amount), holding.decimals) * (holding.price ?? 0) * (1 - PORTFOLIO_COST_PER_SIDE) - holding.usd);
        }
        delete book!.holdings[coin];
      }
    }
    if (old && old.budgetUsd !== bot.budgetUsd) {
      const capital = portfolioCapital(old, state).capital;
      state.capitalUsd = bot.budgetUsd;
      state.budgetSetUsd = bot.budgetUsd;
      if (book) {
        book.peakUsd = undefined;
        book.withdrawnUsd = undefined;
      }
      note(state, { at: Date.now(), test: false, ok: true, text: `Budget zugewiesen: ${dollarText(bot.budgetUsd)} (Kapital vorher ${dollarText(capital)}).`, chainId: bot.chainId });
    }
    // another source: its free money is kept (and parked) from there now; what it brought elsewhere stays its
    const sourceKey = (entry?: PortfolioBot) => (entry?.source ? spotKey(entry.source.chainId, entry.source.token) : '');
    if (old && sourceKey(old) !== sourceKey(bot)) {
      const text = bot.source
        ? `Geld aus ${bot.source.symbol ?? 'Stablecoin'} auf ${chainLabel(bot.source.chainId)}: dort legt der Bot sein freies Geld zurück und kauft nur damit.`
        : 'Geld aus: automatisch, aus den Stablecoins seiner Chains (die größten zuerst).';
      note(state, { at: Date.now(), test: false, ok: true, text, chainId: bot.source?.chainId ?? bot.chainId });
      if (book) {
        book.parkLookAt = undefined;
        book.parkNote = undefined;
        book.blocked = undefined;
      }
    }
  }

  /**
   * After a daily close: the coins' candles, the rule's signals (and the review of a new bot). False: the user changed
   * or deleted the bot while the candles came in, nothing was worked out (the next look does it with the new settings).
   */
  private async portfolioDay(bot: PortfolioBot, state: BotState, book: PortfolioBook, now: number): Promise<boolean> {
    const ruleKey = portfolioRuleKey(bot);
    const dayStart = Math.floor(now / DAY_MS) * DAY_MS;
    const stored = this.storedCloses(bot.id);
    const full = !book.review;
    const closes = new Map<string, DailyRow[]>();
    const failed: string[] = [];
    const noData: string[] = [];
    let silent: BotNoAnswer | undefined;
    // Bitcoin always: its 200-day average tells the market (the card, the review's market tool)
    const load = bot.coins.includes('BTC') ? bot.coins : [...bot.coins, 'BTC'];
    for (const coin of load) {
      const have = stored.get(coin) ?? [];
      const last = have.length ? have[have.length - 1]![0] : undefined;
      // yesterday's candle is there already (a look after a start): nothing to ask for
      if (!full && last !== undefined && last >= dayStart - DAY_MS) {
        closes.set(coin, have);
        continue;
      }
      const count = full || last === undefined ? REVIEW_DAYS : Math.min(REVIEW_DAYS, Math.ceil((now - last) / DAY_MS) + 3);
      try {
        let body: unknown;
        try {
          body = await this.apiJson(hyperliquidCandleRequest(coin, '1d', count, now), 'Hyperliquid');
        } catch (error) {
          if (!(error instanceof BotError && /zu viele Anfragen/.test(error.message))) throw error;
          await sleep(this.hooks.candlePauseMs ?? CANDLE_LIMIT_WAIT_MS);
          body = await this.apiJson(hyperliquidCandleRequest(coin, '1d', count, now), 'Hyperliquid');
        }
        const merged = new Map(have.map((row) => [row[0], row]));
        for (const candle of parseHyperliquidCandles(body, '1d', now)) merged.set(candle.t, [candle.t, candle.c, candle.h, candle.l]);
        closes.set(coin, [...merged.values()].sort((a, b) => a[0] - b[0]));
        // Hyperliquid answered without a single day: it has no market of this coin
        if (!merged.size && bot.coins.includes(coin)) noData.push(coin);
      } catch (error) {
        if (error instanceof BotNoAnswer) silent = error;
        if (bot.coins.includes(coin)) failed.push(coin);
        if (have.length) closes.set(coin, have);
        this.log(bot, 'info', `Tageskerzen von ${coin} gerade nicht abrufbar (${errorText(error)}).`);
      }
      if (this.hooks.requester) await sleep(this.hooks.candlePauseMs ?? (count > 200 ? CANDLE_LARGE_PAUSE_MS : CANDLE_PAUSE_MS));
    }
    // not one day of any coin, now or kept: the card says why (it said "Noch keine Kursdaten" for as long as it lasted)
    if (silent && !closes.size) throw silent;
    const signals = portfolioSignals(closes, bot.coins, bot.risk);
    // funding and open interest of the coins' perpetuals: what traders with leverage expect (information only)
    if (signals.length) {
      try {
        const contexts = parseHyperliquidContexts(await this.apiJson(hyperliquidContextsRequest(), 'Hyperliquid'));
        for (const signal of signals) {
          const context = contexts.get(signal.coin);
          if (!context) continue;
          signal.funding = context.funding;
          signal.openInterestUsd = Math.round(context.openInterestUsd);
        }
      } catch (error) {
        this.log(bot, 'info', `Funding von Hyperliquid gerade nicht abrufbar (${errorText(error)}).`);
      }
    }
    const current = this.find(bot.id);
    if (!current) return false;
    this.hooks.storage.set(
      candlesKey(bot.id),
      JSON.stringify({
        key: PORTFOLIO_CANDLES_KEY,
        closes: Object.fromEntries([...closes].map(([coin, rows]) => [coin, rows.slice(-KEPT_DAYS).map(([t, c, h, l]) => (h !== undefined && l !== undefined ? [t, round8(c), round8(h), round8(l)] : [t, round8(c)]))])),
      }),
    );
    // the risk switched on the card, other coins: the old settings would undo what the user just chose
    if (current.kind !== 'portfolio' || portfolioRuleKey(current) !== ruleKey) {
      state.note = 'Einstellungen geändert: der Bot rechnet gleich neu.';
      return false;
    }
    book.market = marketRegime(closes.get('BTC') ?? []) ?? book.market;
    if (full) {
      this.freshFinder(now);
      const cashApy = book.cash?.apy ?? this.cashVaults(bot, state)[0]?.counted ?? PORTFOLIO_CASH_ASSUMED_APY;
      const perps = bot.venue === 'perps' ? this.perpsReviewRun(bot, closes) : undefined;
      const review = perps
        ? reviewPortfolio(closes, bot.coins, bot.risk, PERPS_COST_PER_SIDE, undefined, 120, [], { perps })
        : reviewPortfolio(closes, bot.coins, bot.risk, PORTFOLIO_COST_PER_SIDE, undefined, 120, Object.keys(PORTFOLIO_TOOLS) as PortfolioTool[], { cashApy: round2(cashApy) });
      // a review without some of the coins would say something else than the rule does: it waits for all of them
      if (review && failed.length) this.log(bot, 'info', `Rückblick folgt, sobald die Tageskerzen von ${failed.join(', ')} da sind.`);
      else if (review && perps) {
        // the same coins on spot, for the comparison on the card
        const spot = reviewPortfolio(closes, bot.coins, bot.risk, PORTFOLIO_COST_PER_SIDE, review.from - DAY_MS, 0);
        if (spot && review.perps) review.perps.spot = { total: spot.total, maxDrawdown: spot.maxDrawdown };
        book.review = review;
        book.risks = this.riskComparison(bot, closes, review);
        const text =
          `Rückblick über ${review.days} Tage (${dateText(review.from)} bis ${dateText(review.to)}) auf Hyperliquid mit Hebel ${num(perps.leverage, 1)}×${perps.shorts ? ' und Shorts' : ''}: ` +
          `${signedPercent(review.total)} (höchstens ${percentText(review.maxDrawdown * 100)} unter dem Höchststand), Funding ${signedPercent(-review.perps!.fundingPaid)} des Startkapitals` +
          `${spot ? `; dieselben Coins ohne Hebel auf DEXen ${signedPercent(spot.total)} (höchstens ${percentText(spot.maxDrawdown * 100)} darunter)` : ''}. ` +
          `Kosten ${percentText(PERPS_COST_PER_SIDE * 100)} je Order, Funding mit Hyperliquids Grundsatz (0,01 % je 8 Stunden), Stop an der Börse ${percentText(perpsStopDistance(perps.leverage) * 100)} vom Kurs.`;
        note(state, { at: now, test: true, paper: true, ok: true, text, chainId: HYPERCORE_ID });
        this.log(bot, 'info', text);
      } else if (review) {
        book.review = review;
        book.risks = this.riskComparison(bot, closes, review);
        const text =
          `Rückblick über ${review.days} Tage (${dateText(review.from)} bis ${dateText(review.to)}): die Regel ${signedPercent(review.total)} (höchstens ${percentText(review.maxDrawdown * 100)} unter dem Höchststand), ` +
          `die Coins nur halten ${signedPercent(review.hold)} (höchstens ${percentText(review.holdDrawdown * 100)} darunter). Nach Kosten von ${percentText(PORTFOLIO_COST_PER_SIDE * 100)} je Tausch.`;
        note(state, { at: now, test: true, paper: true, ok: true, text, chainId: bot.chainId });
        this.log(bot, 'info', text);
        if (review.tools?.length) {
          const tools = review.tools.map((entry) => `${PORTFOLIO_TOOLS[entry.tool].name} ${signedPercent(entry.total)}`).join(', ');
          this.log(bot, 'info', `Zusatz-Werkzeuge im Rückblick (entscheiden nicht mit): ${tools}; die Regel allein ${signedPercent(review.total)}.`);
        }
        if (review.cash) this.log(bot, 'info', `Mit ${percentText(review.cash.apy)} Zinsen auf das freie Geld: ${signedPercent(review.cash.total)} statt ${signedPercent(review.total)}.`);
      }
    }
    if (signals.length) {
      book.signals = signals;
      const equity = portfolioCapital(bot, state).free + Object.values(book.holdings).reduce((sum, holding) => sum + toNumber(BigInt(holding.amount), holding.decimals) * (holding.price ?? 0), 0);
      book.curve = thinCurve([...(book.curve ?? []), [now, round2(equity)]], CURVE_POINTS);
    }
    // the newest closed day must be yesterday's; else (the source lags, a coin did not answer) it asks again soon
    const fresh = signals.length === bot.coins.length && signals.every((signal) => signal.t >= dayStart - DAY_MS);
    const young = bot.coins.filter((coin) => (closes.get(coin)?.length ?? 0) > 0 && !signals.some((signal) => signal.coin === coin));
    // coins Hyperliquid has no market of, and coins too young for the averages: the card says so, the bot does not ask
    // for them again and again (a coin without a market is asked for again at the next daily close)
    const before = book.noData?.join() ?? '';
    book.noData = noData.length ? noData : undefined;
    book.young = young.length ? Object.fromEntries(young.map((coin) => [coin, closes.get(coin)!.length])) : undefined;
    if (noData.length && noData.join() !== before) {
      const text = `Hyperliquid liefert für ${noData.join(', ')} keine Tageskerzen: der Bot kann ${noData.length === 1 ? 'diesen Coin' : 'diese Coins'} nicht handeln und lässt ${noData.length === 1 ? 'ihn' : 'sie'} aus.`;
      note(state, { at: now, test: book.paper, paper: book.paper, ok: false, text, chainId: bot.chainId });
      this.log(bot, 'warnung', text);
    }
    const settled = !failed.length && young.length + signals.length + noData.length === bot.coins.length;
    state.nextAt = fresh || settled ? dayStart + DAY_MS + CANDLE_SETTLE_MS : now + CANDLE_FAIL_MS;
    return true;
  }

  /** The stored daily candles: [time, close] (before 1.29.0) or [time, close, high, low]. */
  private storedCloses(id: string): Map<string, DailyRow[]> {
    try {
      const raw = this.hooks.storage.get(candlesKey(id));
      const data = raw ? (JSON.parse(raw) as { key?: unknown; closes?: Record<string, unknown> }) : undefined;
      if (!data || data.key !== PORTFOLIO_CANDLES_KEY || !data.closes) return new Map();
      const out = new Map<string, DailyRow[]>();
      for (const [coin, rows] of Object.entries(data.closes)) {
        if (!Array.isArray(rows)) continue;
        out.set(
          coin,
          rows
            .filter((row): row is number[] => Array.isArray(row) && row.length >= 2 && Number(row[1]) > 0)
            .map((row): DailyRow => {
              const high = Number(row[2]);
              const low = Number(row[3]);
              return row.length >= 4 && high > 0 && low > 0 ? [Number(row[0]), Number(row[1]), high, low] : [Number(row[0]), Number(row[1])];
            }),
        );
      }
      return out;
    } catch {
      return new Map();
    }
  }

  /** A buy or sell on paper (the test mode): at the day's close, with the costs of a swap. */
  private paperMove(bot: PortfolioBot, state: BotState, book: PortfolioBook, move: PortfolioMove, price: number | undefined, now: number): void {
    if (!(price !== undefined && price > 0)) return;
    const coin = portfolioCoin(move.coin);
    if (move.action === 'buy') {
      const usd = Math.min(move.usd, portfolioCapital(bot, state).free);
      if (usd < PORTFOLIO_MIN_TRADE_USD) return;
      const held = book.holdings[move.coin];
      const venue = held ? undefined : (coin?.venues.find((entry) => bot.chains.includes(entry.chainId)) ?? coin?.venues[0]);
      const holding: PortfolioHolding = held ?? { chainId: venue?.chainId ?? bot.chainId, token: venue?.token ?? '', symbol: venue?.symbol ?? move.coin, amount: '0', decimals: 18, usd: 0, at: now };
      const tokens = (usd * (1 - PORTFOLIO_COST_PER_SIDE)) / price;
      holding.amount = (BigInt(holding.amount) + toUnits(tokens, 18)).toString();
      holding.usd += usd;
      holding.price = price;
      book.holdings[move.coin] = holding;
      const text = `Papier-Kauf: ${move.coin} für ${dollarText(usd)} zu ${priceUsdText(price)} (${move.why}).`;
      note(state, { at: now, test: true, paper: true, ok: true, text, usd, chainId: holding.chainId });
      this.log(bot, 'info', text);
      return;
    }
    const holding = book.holdings[move.coin];
    if (!holding) return;
    const held = BigInt(holding.amount);
    const amount = shareOf(held, move.share);
    const usdOut = toNumber(amount, holding.decimals) * price * (1 - PORTFOLIO_COST_PER_SIDE);
    const cost = holding.usd * (held > 0n ? Number(amount) / Number(held) : 1);
    this.addPortfolioProfit(bot, state, usdOut - cost);
    this.takeOut(book, move.coin, amount, cost);
    const text = `Papier-Verkauf: ${move.coin} für ${dollarText(usdOut)} zu ${priceUsdText(price)} · ${signedDollars(usdOut - cost)} (${move.why}).`;
    note(state, { at: now, test: true, paper: true, ok: usdOut >= cost, text, usd: usdOut, chainId: holding.chainId });
    this.log(bot, 'info', text);
  }

  /** A coin's dollar price of now on a chain where the bot holds or buys it (undefined: the chain is not set up, no price). */
  private async coinPriceNow(chainId: string, token: string): Promise<number | undefined> {
    if (!knownChainIds(this.hooks.settings).includes(chainId)) return undefined;
    const address = isWrappedGas({ chainId, token, symbol: '' })
      ? (this.hooks.contracts.wrappedGas ?? (await this.hooks.wallet.oracle(chainId).catch(() => undefined))?.gasWethAddress)
      : token;
    if (!address) return undefined;
    const price = await this.usdOfAddress(chainId, address);
    return price !== undefined && Number.isFinite(price) && price > 0 ? price : undefined;
  }

  /** On paper: the price of now where the bot holds the coin, else on the first of its chains that has it. */
  private paperPrice(bot: PortfolioBot, book: PortfolioBook, coin: string): Promise<number | undefined> {
    const held = book.holdings[coin];
    const venue = held ?? portfolioCoin(coin)?.venues.find((entry) => bot.chains.includes(entry.chainId));
    return venue ? this.coinPriceNow(venue.chainId, venue.token) : Promise.resolve(undefined);
  }

  /**
   * Real money: the wallet still holds what the book says (other bots' coins of the same token aside). A shortfall
   * seen again a minute later (not during a rebalance on the chain) lowers the book: the coins were sold or sent away
   * by hand and are no longer the bot's.
   */
  private async checkHolding(bot: PortfolioBot, state: BotState, book: PortfolioBook, coin: string, holding: PortfolioHolding, now: number): Promise<void> {
    if (this.engine().chainBusy(holding.chainId)) return;
    let have: bigint;
    try {
      const meta = await this.meta(holding.chainId, holding.token);
      const balance = await this.balance(holding.chainId, meta.token);
      const others = this.traderReserved(holding.chainId, meta, bot.id);
      have = balance > others ? balance - others : 0n;
    } catch {
      return;
    }
    const held = BigInt(holding.amount);
    // dust of rounding and a value under half a dollar do not count
    const missing = held > have ? held - have : 0n;
    const dust = held / 200n;
    if (missing <= dust || (holding.price !== undefined && toNumber(missing, holding.decimals) * holding.price < 0.5)) {
      holding.shortSince = undefined;
      return;
    }
    if (holding.shortSince === undefined) {
      holding.shortSince = now;
      return;
    }
    if (now - holding.shortSince < PORTFOLIO_SHORT_MS) return;
    holding.shortSince = undefined;
    const where = `${holding.symbol} (${coin}) auf ${chainLabel(holding.chainId)}`;
    const text = have === 0n ? `${where} ist nicht mehr im Wallet` : `Von ${where} liegen nur noch ${formatAmount(have, holding.decimals)} im Wallet (der Bot zählte ${formatAmount(held, holding.decimals)})`;
    this.coinsGone(bot, state, book, coin, missing, holding.price, now, text);
  }

  /**
   * Coins of the bot left the wallet by hand: they are no longer its. Its result counts them as if sold at the price
   * of now; its capital is lower by their cost and its peak by their value (a withdrawal, not a loss: the kill switch
   * must not fire for it, and its free money in stablecoins stays as it is).
   */
  private coinsGone(bot: PortfolioBot, state: BotState, book: PortfolioBook, coin: string, amount: bigint, price: number | undefined, now: number, what: string): void {
    const holding = book.holdings[coin];
    if (!holding) return;
    const held = BigInt(holding.amount);
    const part = held > 0n && amount < held ? Number(amount) / Number(held) : 1;
    const cost = holding.usd * part;
    const value = price !== undefined ? toNumber(amount < held ? amount : held, holding.decimals) * price : cost;
    const { capital } = portfolioCapital(bot, state);
    state.capitalUsd = Math.max(0, capital - cost);
    state.budgetSetUsd = bot.budgetUsd;
    state.profitUsd = (state.profitUsd ?? 0) + (value - cost);
    book.withdrawnUsd = round2((book.withdrawnUsd ?? 0) + value);
    if (book.peakUsd !== undefined) book.peakUsd = Math.max(0, book.peakUsd - value);
    if (part >= 1) delete book.holdings[coin];
    else this.takeOut(book, coin, amount, cost);
    const text = `${what}: der Bot zählt ${part >= 1 ? 'es' : 'den Rest'} nicht mehr (Wert ${dollarText(value)}, gekauft für ${dollarText(cost)}). Sein Kapital sinkt um diesen Teil, sein Ergebnis zählt ihn mit.`;
    note(state, { at: now, test: false, ok: false, text, chainId: holding.chainId });
    this.log(bot, 'warnung', text);
    this.tell(bot, text);
  }

  /** A coin bought: into the book, its stablecoin out of it. */
  private bookPortfolioBuy(book: PortfolioBook, chainId: string, buy: Omit<NonNullable<BotInFlight['buy']>, 'before'>, got: bigint, gas: number, at: number): void {
    const holding: PortfolioHolding = book.holdings[buy.coin] ?? { chainId, token: buy.token, symbol: buy.symbol, amount: '0', decimals: buy.decimals, usd: 0, at };
    holding.amount = (BigInt(holding.amount) + got).toString();
    holding.usd += buy.usd + gas;
    if (buy.price !== undefined) holding.price = buy.price;
    book.holdings[buy.coin] = holding;
    this.debitSpot(book, chainId, buy.stable, buy.usd);
  }

  /** A coin (or a part of it) sold: out of the book, the money into its stablecoin. Returns the profit. */
  private bookPortfolioSale(bot: PortfolioBot, state: BotState, book: PortfolioBook, coin: string, amount: bigint, usdOut: number, gas: number, stable: string | undefined): number {
    const holding = book.holdings[coin];
    if (!holding) return 0;
    const held = BigInt(holding.amount);
    const cost = holding.usd * (held > 0n ? Number(amount) / Number(held) : 1);
    const profit = usdOut - gas - cost;
    this.addPortfolioProfit(bot, state, profit);
    this.takeOut(book, coin, amount, cost);
    this.creditSpot(bot, book, holding.chainId, stable, usdOut);
    return profit;
  }

  /** Lowers a holding by what was sold (and its cost); an emptied holding goes. */
  private takeOut(book: PortfolioBook, coin: string, amount: bigint, cost: number): void {
    const holding = book.holdings[coin];
    if (!holding) return;
    const left = BigInt(holding.amount) - amount;
    if (left <= 0n) delete book.holdings[coin];
    else {
      holding.amount = left.toString();
      holding.usd = Math.max(0, holding.usd - cost);
    }
  }

  private addPortfolioProfit(bot: PortfolioBot, state: BotState, profit: number): void {
    const { capital } = portfolioCapital(bot, state);
    state.capitalUsd = Math.max(0, capital + profit);
    state.budgetSetUsd = bot.budgetUsd;
    state.profitUsd = (state.profitUsd ?? 0) + profit;
  }

  /** A sell with real money: the coin goes back into the main stablecoin of its chain. */
  private async portfolioSell(bot: PortfolioBot, state: BotState, book: PortfolioBook, move: PortfolioMove, price: number | undefined, now: number, ctx: StepContext): Promise<void> {
    const holding = book.holdings[move.coin]!;
    const { chainId } = holding;
    const meta = await this.meta(chainId, holding.token);
    const held = BigInt(holding.amount);
    const want = shareOf(held, move.share);
    const free = await this.spendable(chainId, meta, bot.id);
    const amount = want < free ? want : free;
    if (amount === 0n || (price !== undefined && toNumber(amount, meta.decimals) * price < 0.5)) {
      // the coins left the wallet (sent away, sold by hand): no longer the bot's
      this.coinsGone(bot, state, book, move.coin, held, price, now, `${meta.symbol} (${move.coin}) ist nicht mehr im Wallet auf ${chainLabel(chainId)}`);
      return;
    }
    const stable = await this.mainStable(chainId);
    if (!stable) throw new BotError(`Auf ${chainLabel(chainId)} kennt die App keinen Stablecoin, in den der Bot ${meta.symbol} verkaufen kann.`);
    const plan = await this.planSwap(chainId, meta, stable, amount, bot.slippagePercent, price, 1);
    await this.act(bot, state, ctx, {
      chainId,
      title: `${formatAmount(amount, meta.decimals)} ${meta.symbol} verkaufen auf ${chainLabel(chainId)} (${move.coin}: ${move.why})`,
      lines: [`Gekauft für ${dollarText(holding.usd)} (mit Gas).`, ...swapLines(plan)],
      usd: price !== undefined ? toNumber(amount, meta.decimals) * price : undefined,
      // it sells only what it bought itself; the kill switch must not wait for the limits or for cheaper gas
      limited: false,
      urgent: Boolean(book.halted),
      run: async (progress, signed) => {
        const gas = (await this.gasUsd(chainId, SWAP_GAS).catch(() => undefined)) ?? 0;
        if (state.inFlight) state.inFlight.sell = { coin: move.coin, stable: stable.address!, decimals: stable.decimals };
        const result = await this.swap(plan, BOT_KIND_NAMES.portfolio, progress, signed);
        const usdOut = toNumber(result.received, stable.decimals);
        const profit = this.bookPortfolioSale(bot, state, book, move.coin, amount, usdOut, gas, stable.address);
        return { text: `Verkauf ${move.coin}: ${result.text} · ${signedDollars(profit)}`, usd: usdOut, hash: result.hash };
      },
    });
  }

  /**
   * A buy with real money on the chain where the wallet has stablecoins for it (and gas). Returns true when it acted
   * (sent, proposed, tested or hit a limit), else why it cannot buy the coin now.
   */
  private async portfolioBuy(bot: PortfolioBot, state: BotState, book: PortfolioBook, move: PortfolioMove, usdWanted: number, close: number | undefined, now: number, ctx: StepContext): Promise<true | string> {
    const choice = await this.portfolioVenue(bot, book, move.coin, usdWanted);
    if ('problem' in choice) {
      if (choice.bridgeTo) return this.portfolioBridge(bot, state, book, move.coin, choice.bridgeTo, usdWanted, now, ctx);
      return choice.problem;
    }
    const { chainId, meta, stable } = choice;
    let amount = toUnits(usdWanted, stable.decimals);
    if (amount > stable.balance) amount = stable.balance;
    const cut = this.cutToRoom(bot, state, amount, stable.decimals, 1, now);
    if (cut === undefined) {
      this.limitReached(bot, state, limitProblem(bot, state, MIN_ACTION_USD, now) ?? 'Das Tageslimit des Bots ist erreicht: er kauft morgen weiter.', now);
      return true;
    }
    amount = cut;
    const usd = toNumber(amount, stable.decimals);
    if (usd < PORTFOLIO_MIN_TRADE_USD) return `Zu wenig ${stable.symbol} auf ${chainLabel(chainId)} (${dollarText(usd)}).`;
    const price = (await this.usdOfAddress(chainId, meta.address!)) ?? close;
    const plan = await this.planSwap(chainId, stable, meta, amount, bot.slippagePercent, 1, price);
    await this.weighGas(chainId, usd, MAX_GAS_SHARE);
    await this.act(bot, state, ctx, {
      chainId,
      title: `${move.coin} kaufen für ${formatAmount(amount, stable.decimals)} ${stable.symbol} auf ${chainLabel(chainId)} (${move.why})`,
      lines: [`Kapital ${dollarText(book.equityUsd ?? portfolioCapital(bot, state).capital)}, Anteil von ${move.coin} ${percentText(100 * (book.signals?.find((signal) => signal.coin === move.coin)?.slot ?? 1 / bot.coins.length))} (gleich verteilt wären es ${percentText(100 / bot.coins.length)}).`, ...swapLines(plan)],
      usd,
      limited: true,
      run: async (progress, signed) => {
        const gas = (await this.gasUsd(chainId, SWAP_GAS).catch(() => undefined)) ?? 0;
        // what the wallet holds of the coin before: an answer lost after the swap is taken into the book from it
        if (state.inFlight) {
          const before = await this.balance(chainId, meta.address!);
          state.inFlight.buy = { coin: move.coin, token: meta.address!, symbol: meta.symbol, decimals: meta.decimals, before: before.toString(), usd, price, stable: stable.address! };
          this.saveState(bot.id, state);
        }
        const result = await this.swap(plan, BOT_KIND_NAMES.portfolio, progress, signed);
        this.bookPortfolioBuy(book, chainId, { coin: move.coin, token: meta.address!, symbol: meta.symbol, decimals: meta.decimals, usd, price, stable: stable.address! }, result.received, gas, Date.now());
        return { text: `Kauf ${move.coin}: ${result.text}`, usd, hash: result.hash };
      },
    });
    return true;
  }

  /**
   * Where to buy a coin: on the chain of what the bot already holds of it, else on the chain of the coin with the
   * most stablecoins in the wallet (and gas for the swap). Without one: the chain to bring stablecoins to.
   */
  private async portfolioVenue(
    bot: PortfolioBot,
    book: PortfolioBook,
    coin: string,
    usd: number,
  ): Promise<{ chainId: string; meta: TokenMeta; stable: TokenMeta & { balance: bigint } } | { problem: string; bridgeTo?: string }> {
    const known = knownChainIds(this.hooks.settings);
    const held = book.holdings[coin];
    const venues = (portfolioCoin(coin)?.venues ?? []).filter((venue) => bot.chains.includes(venue.chainId) && known.includes(venue.chainId) && (!held || held.chainId === venue.chainId));
    if (!venues.length) return { problem: held ? `${coin} liegt auf ${chainLabel(held.chainId)}, die der Bot nicht mehr nutzen soll.` : `${coin} gibt es auf keiner der gewählten Chains.` };
    const options: { chainId: string; meta: TokenMeta; stable?: TokenMeta & { balance: bigint }; usd: number; gas: boolean }[] = [];
    const problems: string[] = [];
    for (const venue of venues) {
      try {
        const token = isWrappedGas(venue) ? (this.hooks.contracts.wrappedGas ?? (await this.hooks.wallet.oracle(venue.chainId))?.gasWethAddress) : venue.token;
        if (!token) continue;
        const [meta, stables, gas] = await Promise.all([this.meta(venue.chainId, token), this.stables(venue.chainId, bot.id), this.hasGas(venue.chainId)]);
        const pool = await this.ownStables(bot, venue.chainId, stables.filter((entry) => entry.address?.toLowerCase() !== meta.address?.toLowerCase()));
        const stable = pool.sort((a, b) => toNumber(b.balance, b.decimals) - toNumber(a.balance, a.decimals))[0];
        options.push({ chainId: venue.chainId, meta, stable, usd: stable ? toNumber(stable.balance, stable.decimals) : 0, gas });
      } catch (error) {
        problems.push(`${chainLabel(venue.chainId)}: ${errorText(error)}`);
        this.log(bot, 'info', `${coin} auf ${chainLabel(venue.chainId)} gerade nicht prüfbar (${errorText(error)}).`);
      }
    }
    // no chain of the coin could be looked at: say why (not "no gas", which nobody checked)
    if (!options.length && problems.length) return { problem: `${coin} gerade nicht prüfbar (${problems.join('; ')}).` };
    const usable = options.filter((option) => option.gas && option.stable && option.usd >= PORTFOLIO_MIN_TRADE_USD);
    // enough for the whole buy first, then the most
    const best = usable.find((option) => option.usd >= usd) ?? usable.sort((a, b) => b.usd - a.usd)[0];
    if (best) return { chainId: best.chainId, meta: best.meta, stable: best.stable! };
    const withGas = options.find((option) => option.gas);
    if (!withGas) {
      const names = venues.map((venue) => chainLabel(venue.chainId)).join(', ');
      return { problem: `Für ${coin} fehlt Gas auf ${names}.` };
    }
    return { problem: `Kein Stablecoin auf ${chainLabel(withGas.chainId)} für ${coin}.`, bridgeTo: withGas.chainId };
  }

  /**
   * With a source (`bot.source`) a portfolio trader pays only with its own free money: the stablecoins kept for it in
   * the wallet, at most as much as is kept. Without one: whatever other bots leave (as before 1.32.0).
   */
  private async ownStables(bot: PortfolioBot, chainId: string, stables: (TokenMeta & { balance: bigint })[]): Promise<(TokenMeta & { balance: bigint })[]> {
    if (!bot.source) return stables;
    const own = await Promise.all(stables.map((stable) => this.ownReserve(bot.id, chainId, stable.address!)));
    return stables.map((stable, index) => ({ ...stable, balance: stable.balance < own[index]! ? stable.balance : own[index]! })).filter((stable) => stable.balance > 0n);
  }

  /** Brings stablecoins over Relay to a coin's chain (from the chain with the most of them). True when it acted. */
  private async portfolioBridge(bot: PortfolioBot, state: BotState, book: PortfolioBook, coin: string, toChain: string, usd: number, now: number, ctx: StepContext): Promise<true | string> {
    const bridge = this.hooks.bridge;
    const where = chainLabel(toChain);
    if (!bridge) return `Kein Stablecoin auf ${where} für ${coin}.`;
    if (book.bridge && now - book.bridge.at < BRIDGE_WAIT_MS) return `Stablecoins für ${book.bridge.coin} sind über Relay unterwegs nach ${chainLabel(book.bridge.toChain)}.`;
    const known = knownChainIds(this.hooks.settings);
    let source: { chainId: string; stable: TokenMeta & { balance: bigint }; usd: number } | undefined;
    for (const chainId of bot.chains) {
      if (chainId === toChain || !known.includes(chainId)) continue;
      try {
        if (!(await this.hasGas(chainId))) continue;
        for (const stable of await this.ownStables(bot, chainId, await this.stables(chainId, bot.id))) {
          const value = toNumber(stable.balance, stable.decimals);
          if (!source || value > source.usd) source = { chainId, stable, usd: value };
        }
      } catch {
        // a chain that does not answer is left out
      }
    }
    if (!source || source.usd < PORTFOLIO_MIN_TRADE_USD) {
      return bot.source
        ? `Kein Stablecoin auf ${where} für ${coin}, und für den Bot liegen im Wallet keine ${dollarText(PORTFOLIO_MIN_TRADE_USD)} ${bot.source.symbol ?? 'Stablecoins'} auf ${chainLabel(bot.source.chainId)}.`
        : `Kein Stablecoin auf ${where} für ${coin}, und auf den anderen Chains auch nicht genug.`;
    }
    const target = await this.mainStable(toChain);
    if (!target?.address) return `Auf ${where} kennt die App keinen Stablecoin.`;
    // a little more than the buy: Relay's fee comes off
    let amount = toUnits(usd * 1.01 + 0.5, source.stable.decimals);
    if (amount > source.stable.balance) amount = source.stable.balance;
    const cut = this.cutToRoom(bot, state, amount, source.stable.decimals, 1, now);
    if (cut === undefined) {
      this.limitReached(bot, state, 'Das Tageslimit des Bots ist erreicht.', now);
      return true;
    }
    amount = cut;
    const value = toNumber(amount, source.stable.decimals);
    const from = { chainId: source.chainId, address: source.stable.address!, symbol: source.stable.symbol, decimals: source.stable.decimals };
    const to = { chainId: toChain, address: target.address, symbol: target.symbol, decimals: target.decimals };
    let plan: BridgePlan;
    try {
      await bridge.checkCalm(from.chainId, toChain);
      plan = await bridge.prepare({ from, to, amount: formatUnits(amount, source.stable.decimals), slippagePercent: bot.slippagePercent });
    } catch (error) {
      throw new BotError(`Bridge nach ${where}: ${errorText(error)}`, silence(error));
    }
    this.checkBridge(plan, bot.slippagePercent, 1, 1);
    const fromChain = source.chainId;
    await this.act(bot, state, ctx, {
      chainId: fromChain,
      title: `${formatAmount(amount, from.decimals)} ${from.symbol} von ${chainLabel(fromChain)} nach ${where} bringen (für ${coin})`,
      lines: [...plan.lines, ...plan.warnings.map((warning) => `⚠ ${warning}`)],
      usd: value,
      limited: true,
      run: async (progress) => {
        // booked before the deposit goes out: an app that ends then does not bring the money over a second time
        const old = { bridge: book.bridge, spots: book.spots && { ...book.spots } };
        const booked = (hash: string) => {
          const first = book.bridge === old.bridge;
          book.bridge = { at: Date.now(), fromChain, toChain, usd: value, hash, coin };
          if (!first) return;
          // its free money is on the other chain now (less Relay's fee)
          this.debitSpot(book, fromChain, from.address, value);
          const arrives = typeof plan.quote?.amountOut === 'bigint' ? toNumber(plan.quote.amountOut, to.decimals) : value;
          this.creditSpot(bot, book, toChain, to.address, Math.min(value, arrives));
        };
        let result: { depositHash: string };
        try {
          result = await bridge.execute(plan, (text) => progress(text), ({ hash }) => {
            booked(hash);
            this.saveState(bot.id, state);
          });
        } catch (error) {
          // (without a confirmation it stays booked: the money may be on its way)
          if (!/Keine Bestätigung/.test(errorText(error))) Object.assign(book, old);
          throw error;
        }
        booked(result.depositHash);
        const title = `${formatAmount(amount, from.decimals)} ${from.symbol} → ${where}`;
        this.hooks.history.add({ at: Date.now(), chainId: fromChain, kind: 'bridge', title, detail: `${BOT_KIND_NAMES.portfolio} · Relay`, hash: result.depositHash, status: 'ok', to: { chainId: toChain, token: to.address } });
        return { text: `Bridge: ${title} über Relay (für ${coin})`, usd: value, hash: result.depositHash };
      },
    });
    return true;
  }

  // ---------------------------------------------------------------- the portfolio trader's free money

  /**
   * Vaults for the free money: the app can deposit, a stablecoin, on a chain of the bot (and the given token), large
   * (PORTFOLIO_CASH_MIN_TVL), at least YIELD_MIN_DAYS of data; best rate first (without reward tokens).
   */
  private cashVaults(bot: PortfolioBot, state: BotState, chainId?: string, token?: string): (FinderVault & { counted: number })[] {
    return this.hooks
      .finder()
      .vaults.filter(
        (vault) =>
          vault.deposit &&
          vault.group === 'stable' &&
          vault.chainId !== undefined &&
          // (the free money is dollars: a vault for euros or francs would take their course with it)
          isDollarAt(this.hooks.contracts.wrappedGas === undefined ? vault.chainId : undefined, vault.asset, vault.assetSymbol ?? vault.symbol) &&
          bot.chains.includes(vault.chainId) &&
          (chainId === undefined || vault.chainId === chainId) &&
          (token === undefined || vault.asset?.toLowerCase() === token.toLowerCase()) &&
          vault.tvlUsd >= PORTFOLIO_CASH_MIN_TVL &&
          (vault.days === undefined || vault.days >= YIELD_MIN_DAYS) &&
          (state.skip?.[vault.id] ?? 0) <= Date.now(),
      )
      .map((vault) => ({ ...vault, counted: countedApy(vault, false) }))
      .filter((vault) => vault.counted > 0)
      .sort((a, b) => b.counted - a.counted);
  }

  /** The finder's vaults, loaded again when they are old. */
  private freshFinder(now: number): void {
    const finder = this.hooks.finder();
    if (!finder.updatedAt || now - finder.updatedAt > FINDER_MAX_AGE_MS) this.hooks.refreshFinder(FINDER_MAX_AGE_MS);
  }

  /** On paper: the free money earns the rate of the best vault the bot could use (added at each look). */
  private async paperInterest(bot: PortfolioBot, state: BotState, book: PortfolioBook, now: number): Promise<void> {
    if (!bot.parkCash) {
      book.cash = undefined;
      return;
    }
    this.freshFinder(now);
    let best: (FinderVault & { counted: number }) | undefined = this.cashVaults(bot, state)[0];
    // with real money it leaves a vault that keeps a part of the money alone: on paper it must not earn its rate either
    while (best && best.id !== book.cash?.poolId) {
      const id: string = best.id;
      const info: VaultInfo | undefined = await this.vaultInfo(best.chainId!, best, best.asset!).catch(() => undefined);
      const dear = info && this.tooDear(info, best.counted);
      if (!dear) break;
      (state.skip ??= {})[id] = now + YIELD_SKIP_MS;
      this.log(bot, 'info', `${best.name} (${best.protocol}) übersprungen: ${dear}`);
      best = this.cashVaults(bot, state).find((vault) => vault.id !== id);
    }
    const cash = book.cash?.paper ? book.cash : undefined;
    if (cash && now > cash.at) {
      const free = portfolioCapital(bot, state).free;
      const interest = (free * cash.apy) / 100 * ((now - cash.at) / YEAR_MS);
      if (interest > 0) {
        this.addPortfolioProfit(bot, state, interest);
        book.interestUsd = (book.interestUsd ?? 0) + interest;
      }
      cash.at = now;
    }
    if (best) {
      book.cash = { paper: true, chainId: best.chainId!, name: best.name, protocol: best.protocol, poolId: best.id, apy: round2(best.counted), at: cash?.at ?? now };
    }
  }

  /** Real money: what the shares in the vault are worth now (for the capital and the card). */
  private async readCash(bot: PortfolioBot, state: BotState, book: PortfolioBook, now: number): Promise<void> {
    const cash = book.cash;
    if (!cash || cash.paper || !cash.address || cash.decimals === undefined) return;
    try {
      const info = await this.hooks.vaults.inspect(cash.chainId, cash.address, cash.token);
      const own = this.cashShares(cash, info);
      if (own === 0n) {
        // taken out by hand: the money is back in the wallet, as free money of the bot
        const text = `${cash.name} hält nichts mehr für den Bot (von Hand abgehoben?): das freie Geld zählt wieder als Stablecoin im Wallet.`;
        note(state, { at: now, test: false, ok: false, text, chainId: cash.chainId });
        this.log(bot, 'info', text);
        book.cash = undefined;
        return;
      }
      // its own shares only: the yield optimizer or the user may hold shares of the same vault
      cash.valueUsd = round2(toNumber(sharesWorth(own, info), cash.decimals));
      const finderVault = this.hooks.finder().vaults.find((vault) => vault.id === cash.poolId);
      if (finderVault) cash.apy = round2(countedApy(finderVault, false));
    } catch (error) {
      this.log(bot, 'info', `${cash.name} gerade nicht lesbar (${errorText(error)}).`);
    }
  }

  /**
   * Real money: parks the free money (what the bot's budget has outside coins and outside the vault) in the best large
   * stablecoin vault on a chain of the bot where the wallet holds that stablecoin. True when it acted.
   */
  private async parkCash(bot: PortfolioBot, state: BotState, book: PortfolioBook, now: number, ctx: StepContext): Promise<boolean> {
    if (book.parkLookAt !== undefined && book.parkLookAt > now && !ctx.force) return false;
    const room = portfolioCapital(bot, state).free - (book.cash?.inUsd ?? 0);
    if (room < PORTFOLIO_CASH_MIN_USD) {
      if (!book.cash) book.parkNote = { at: now, text: `Unter ${dollarText(PORTFOLIO_CASH_MIN_USD)} freiem Geld parkt er nicht (frei sind ${dollarText(Math.max(0, room))}).` };
      return false;
    }
    this.freshFinder(now);
    const later = (why: string): false => {
      book.parkLookAt = now + PORTFOLIO_PARK_LOOK_MS;
      book.parkNote = { at: now, text: why.charAt(0).toUpperCase() + why.slice(1) };
      this.log(bot, 'info', `Freies Geld nicht geparkt: ${why}`);
      return false;
    };
    if (!this.hooks.finder().vaults.length) return later('die Daten des Vault-Finders fehlen noch.');
    // the vault in use takes more; else the stablecoin (and chain) with the most money that has a vault
    type Option = { chainId: string; stable: TokenMeta & { balance: bigint }; vault: FinderVault & { counted: number }; usd: number };
    let option: Option | undefined;
    const chains = book.cash ? [book.cash.chainId] : bot.source ? [bot.source.chainId] : bot.chains.filter((chainId) => knownChainIds(this.hooks.settings).includes(chainId));
    for (const chainId of chains) {
      try {
        if (this.engine().chainBusy(chainId) || !(await this.hasGas(chainId))) continue;
        for (const stable of await this.ownStables(bot, chainId, await this.stables(chainId, bot.id))) {
          if (book.cash && stable.address?.toLowerCase() !== book.cash.token?.toLowerCase()) continue;
          if (!book.cash && bot.source && stable.address?.toLowerCase() !== bot.source.token.toLowerCase()) continue;
          const vault = book.cash ? this.cashVaults(bot, state, chainId, stable.address).find((entry) => entry.id === book.cash!.poolId) : this.cashVaults(bot, state, chainId, stable.address)[0];
          const usd = Math.min(room, toNumber(stable.balance, stable.decimals));
          if (!vault || usd < PORTFOLIO_CASH_MIN_USD) continue;
          if (!option || usd * vault.counted > option.usd * option.vault.counted) option = { chainId, stable, vault, usd };
        }
      } catch (error) {
        this.log(bot, 'info', `${chainLabel(chainId)} gerade nicht prüfbar (${errorText(error)}).`);
      }
    }
    if (!option) {
      return later(
        bot.source
          ? `kein großer Vault für ${bot.source.symbol ?? 'den Stablecoin'} auf ${chainLabel(bot.source.chainId)} (ab 5 Mio. $, mindestens 14 Tage Daten), oder dort liegt gerade kein Gas.`
          : 'kein großer Stablecoin-Vault für die Stablecoins im Wallet (ab 5 Mio. $, mindestens 14 Tage Daten).',
      );
    }
    const { chainId, stable, vault, usd } = option;
    const month = (usd * vault.counted) / 100 / 12;
    let info: VaultInfo;
    try {
      const gas = (await this.gasToWeigh(chainId, MOVE_GAS)) ?? 0;
      if (month < 3 * gas) return later(`${dollarText(month)} Zinsen im Monat lohnen das Gas (${dollarText(gas)} rein und raus) nicht.`);
      info = await this.vaultInfo(chainId, vault, stable.address!);
    } catch (error) {
      // (nobody answered: the vault is no worse for it, the next look asks again)
      if (isSilence(error)) {
        book.parkNote = { at: now, text: `Gerade nicht prüfbar, ob ${vault.name} (${vault.protocol}) das freie Geld nimmt (${errorText(error)}). Der Bot fragt beim nächsten Blick wieder.` };
        return false;
      }
      (state.skip ??= {})[vault.id] = now + YIELD_SKIP_MS;
      this.log(bot, 'info', `${vault.name} (${vault.protocol}) übersprungen: ${shortError(error)}`);
      return false;
    }
    const dear = this.tooDear(info, vault.counted);
    if (dear) {
      (state.skip ??= {})[vault.id] = now + YIELD_SKIP_MS;
      this.log(bot, 'info', `${vault.name} (${vault.protocol}) übersprungen: ${dear}`);
      return false;
    }
    let amount = toUnits(usd, stable.decimals);
    if (amount > stable.balance) amount = stable.balance;
    const plan = await this.hooks.vaults.planDeposit(info, formatUnits(amount, stable.decimals));
    if (plan.warnings.some((warning) => /gesperrt/i.test(warning))) {
      (state.skip ??= {})[vault.id] = now + YIELD_SKIP_MS;
      this.log(bot, 'info', `${vault.name} übersprungen: ${plan.warnings.join(' ')}`);
      return false;
    }
    book.parkLookAt = undefined;
    book.parkNote = undefined;
    const value = toNumber(amount, stable.decimals);
    await this.act(bot, state, ctx, {
      chainId,
      title: `${formatAmount(amount, stable.decimals)} ${stable.symbol} freies Geld in ${vault.name} parken (${vault.protocol}, ${percentText(vault.counted)} Zinsen)`,
      lines: [`Bis zum nächsten Kauf verdient das freie Geld des Portfolio-Traders Zinsen; vor einem Kauf holt er das Nötige wieder heraus.`, ...plan.lines, ...plan.warnings.map((warning) => `⚠ ${warning}`)],
      usd: value,
      // the bot's own money into a vault and back: no trade, the limits are for buying and selling
      limited: false,
      run: async (progress, signed) => {
        const { parked, note } = this.parking(bot, state, vault, info, vault.counted, plan.shares, value);
        const result = await this.hooks.vaults.deposit(plan, progress, keepTx(signed, { parked }, note));
        this.bookParked(bot, state, chainId, parked, result.shares);
        const text = `${formatAmount(amount, stable.decimals)} ${stable.symbol} freies Geld in ${vault.name} geparkt (${vault.protocol}, ${percentText(vault.counted)})`;
        this.hooks.history.add({ at: Date.now(), chainId, kind: 'vault', title: text, detail: `${BOT_KIND_NAMES.portfolio} · ${vault.protocol}`, hash: result.hash, status: 'ok' });
        return { text, usd: value, hash: result.hash };
      },
    });
    return true;
  }

  /** Real money: takes `usd` (or everything) of the free money out of the vault; the interest it brought is profit. */
  private async unparkCash(bot: PortfolioBot, state: BotState, book: PortfolioBook, usd: number | 'all', why: string, now: number, ctx: StepContext): Promise<void> {
    const cash = book.cash!;
    const decimals = cash.decimals ?? 6;
    const info = await this.hooks.vaults.inspect(cash.chainId, cash.address!, cash.token);
    const own = this.cashShares(cash, info);
    if (own === 0n) {
      book.cash = undefined;
      const text = `${cash.name} hält nichts mehr für den Bot (von Hand abgehoben?): das freie Geld zählt wieder als Stablecoin im Wallet.`;
      note(state, { at: now, test: false, ok: false, text, chainId: cash.chainId });
      this.log(bot, 'info', text);
      return;
    }
    // only its own shares: what the yield optimizer or the user hold in the same vault stays there
    const ownAssets = sharesWorth(own, info);
    const value = toNumber(ownAssets, decimals);
    // a little more than the buy (rounding of the vault), and all of it if hardly anything would stay
    const wanted = usd === 'all' ? value : usd * 1.01 + 1;
    const all = wanted >= value - PORTFOLIO_CASH_MIN_USD / 2;
    const amount = all ? ownAssets : toUnits(wanted, decimals);
    const plan = await this.hooks.vaults.planWithdraw(info, all, all ? '' : formatUnits(amount, decimals), false, own);
    await this.act(bot, state, ctx, {
      chainId: cash.chainId,
      title: `${all ? 'Das freie Geld' : `${formatAmount(amount, decimals)} ${cash.symbol ?? ''}`.trim()} aus ${cash.name} holen (${why})`,
      lines: [...plan.lines, ...plan.warnings.map((warning) => `⚠ ${warning}`)],
      usd: toNumber(plan.assets, decimals),
      limited: false,
      urgent: Boolean(book.halted),
      run: async (progress, signed) => {
        const result = await this.hooks.vaults.withdraw(plan, progress, keepTx(signed, { out: { vault: info.address, asset: info.asset.address } }));
        const received = toNumber(result.received, decimals);
        const interest = this.bookCashOut(bot, state, book, cash, result.burned, received);
        const text = `${formatAmount(result.received, decimals)} ${cash.symbol ?? ''} aus ${cash.name} geholt (${why}) · Zinsen ${signedDollars(interest)}`;
        this.hooks.history.add({ at: Date.now(), chainId: cash.chainId, kind: 'vault', title: text, detail: `${BOT_KIND_NAMES.portfolio} · ${cash.protocol}`, hash: result.hash, status: 'ok' });
        return { text, usd: received, hash: result.hash };
      },
    });
  }

  /** What came out of the portfolio trader's vault, into its book; returns the interest in it. */
  private bookCashOut(bot: PortfolioBot, state: BotState, book: PortfolioBook, cash: PortfolioCash, burned: bigint, received: number): number {
    const own = BigInt(cash.shares ?? '0');
    const inUsd = cash.inUsd ?? 0;
    const left = own > burned ? own - burned : 0n;
    // the part of what was put in that came back, and the interest on it
    const cost = left === 0n || own === 0n ? inUsd : (inUsd * Number(burned)) / Number(own);
    const interest = received - cost;
    this.addPortfolioProfit(bot, state, interest);
    book.interestUsd = (book.interestUsd ?? 0) + interest;
    cash.inUsd = round2(inUsd - cost);
    cash.valueUsd = round2(Math.max(0, (cash.valueUsd ?? 0) - received));
    cash.shares = left.toString();
    if (left === 0n) book.cash = undefined;
    this.creditSpot(bot, book, cash.chainId, cash.token, received);
    return interest;
  }

  /** A withdrawal found out later (the app ended before its confirmation): booked as at once, from the receipt. */
  private async settleOut(bot: BotSettings, state: BotState, chainId: string, out: NonNullable<BotInFlight['out']>, receipt: TransactionReceipt): Promise<void> {
    const flows = tokenFlows(receipt, this.engine().address);
    const burned = -(flows.get(getAddress(out.vault)) ?? 0n);
    const received = flows.get(getAddress(out.asset)) ?? 0n;
    if (burned <= 0n) return;
    const meta = await this.meta(chainId, out.asset);
    const amount = toNumber(received > 0n ? received : 0n, meta.decimals);
    const cash = state.portfolio?.cash;
    if (bot.kind === 'portfolio' && state.portfolio && cash) this.bookCashOut(bot, state, state.portfolio, cash, burned, amount);
    else this.bookOut(state, burned, amount * ((await this.usd(chainId, meta.token).catch(() => undefined)) ?? 1));
  }

  // ---------------------------------------------------------------- money that waits for a buy ("Geld arbeitet bis zum Kauf")

  /** Out of the vault of a savings plan, a price order or the yield optimizer: its shares, what went in and the interest. */
  private bookOut(state: BotState, burned: bigint, receivedUsd: number): number {
    const vault = state.vault;
    if (!vault) return 0;
    const own = BigInt(vault.shares ?? '0');
    const left = own > burned ? own - burned : 0n;
    const inUsd = vault.inUsd ?? 0;
    const cost = left === 0n ? inUsd : (inUsd * Number(burned)) / Number(own);
    const interest = receivedUsd - cost;
    state.parkEarnedUsd = (state.parkEarnedUsd ?? 0) + interest;
    if (left === 0n) state.vault = undefined;
    else Object.assign(vault, { shares: left.toString(), inUsd: round2(inUsd - cost), valueUsd: round2(Math.max(0, (vault.valueUsd ?? 0) - receivedUsd)) });
    return interest;
  }

  /**
   * What the waiting money in the vault is worth now, in base units of the token the bot pays with (its own shares only:
   * the user or another bot may hold more of the same vault). Undefined: nothing lies in one.
   */
  private async parkedNow(bot: ParkingBot, state: BotState, now: number): Promise<{ amount: bigint; own: bigint; info?: VaultInfo; lend?: SolLend } | undefined> {
    const { vault } = state;
    if (!vault) return undefined;
    const { chainId } = bot;
    const meta = await this.meta(chainId, payToken(bot));
    const price = (await this.usd(chainId, meta.token)) ?? 1;
    const own = BigInt(vault.shares ?? '0');
    let held: bigint;
    let info: VaultInfo | undefined;
    let lend: SolLend | undefined;
    if (chainId === SOLANA_RELAY_ID) {
      const solana = this.solana();
      lend = (await solana.lend()).find((entry) => entry.mint === vault.address);
      if (!lend) throw new BotNoAnswer(`Jupiter Lend nennt den Kurs seiner Anteile an ${meta.symbol} gerade nicht.`);
      held = await solana.balance(lend.mint);
    } else {
      info = await this.hooks.vaults.inspect(chainId, vault.address, meta.address);
      held = info.shares;
    }
    const left = held < own ? held : own;
    if (left < own) {
      this.leftVault(state, left);
      const text = `${vault.name} hält ${left === 0n ? 'nichts mehr' : 'weniger'} für den Bot (von Hand abgehoben?): das Geld zählt wieder als ${meta.symbol} im Wallet.`;
      note(state, { at: now, test: false, ok: false, text, chainId });
      this.log(bot, 'info', text);
    }
    if (left === 0n) {
      state.vault = undefined;
      return undefined;
    }
    const amount = info ? sharesWorth(left, info) : toUnits(toNumber(left, (await this.meta(chainId, lend!.mint)).decimals) * lend!.sharePrice, meta.decimals);
    vault.valueUsd = round2(toNumber(amount, meta.decimals) * price);
    const known = lend?.apy ?? this.hooks.finder().vaults.filter((entry) => entry.id === vault.id).map((entry) => countedApy(entry, false))[0];
    if (known !== undefined) vault.apy = round2(known);
    return { amount, own: left, ...(info ? { info } : {}), ...(lend ? { lend } : {}) };
  }

  /** Vaults for waiting money: of exactly the token the bot pays with, large, two weeks of data; the best rate first (without reward tokens). */
  private parkChoices(chainId: string, token: string, state?: BotState): (FinderVault & { counted: number })[] {
    const now = Date.now();
    return this.hooks
      .finder()
      .vaults.filter(
        (vault) =>
          vault.deposit &&
          vault.chainId === chainId &&
          vault.asset?.toLowerCase() === token.toLowerCase() &&
          vault.tvlUsd >= PARK_MIN_TVL &&
          (vault.days === undefined || vault.days >= YIELD_MIN_DAYS) &&
          (state?.skip?.[vault.id] ?? 0) <= now,
      )
      .map((vault) => ({ ...vault, counted: countedApy(vault, false) }))
      .filter((vault) => vault.counted >= PARK_MIN_APY)
      .sort((a, b) => b.counted - a.counted);
  }

  /** Gas of one deposit and one withdrawal together (dollars); undefined while the gas coin has no price. */
  async parkGasUsd(chainId: string): Promise<number | undefined> {
    return chainId === SOLANA_RELAY_ID ? SOLANA_PARK_GAS_USD : this.gasUsd(chainId, MOVE_GAS);
  }

  /** The same to decide with: a silent chain throws, it is not free. */
  private async parkGasToWeigh(chainId: string): Promise<number> {
    return chainId === SOLANA_RELAY_ID ? SOLANA_PARK_GAS_USD : ((await this.gasToWeigh(chainId, MOVE_GAS)) ?? 0);
  }

  /** What the waiting money would bring and cost, for the form: worked out before anything is sent. Throws with a sentence where there is no vault. */
  async parkPreview(question: { id: string; chainId: string; token: BotToken; amount?: string; buyAmount?: string; everyHours?: number }): Promise<ParkPreview> {
    const { id, chainId, token } = question;
    const [meta, price] = await Promise.all([this.meta(chainId, token), this.usd(chainId, token)]);
    if (price === undefined) throw await this.noPrice(chainId, token, `Kein Kurs für ${meta.symbol}.`);
    if (!meta.address) throw new BotError(`${meta.symbol} selbst nimmt kein Vault an.`);
    const whole = question.amount ? Number(storedAmount(question.amount)) || 0 : undefined;
    const free = await this.spendable(chainId, meta);
    const loose = shownAmount(free, meta);
    const plan = question.everyHours !== undefined;
    const room = shownAmount(this.parkRoom({ id, kind: plan ? 'dca' : 'order', chainId, amount: question.buyAmount, everyHours: question.everyHours }, meta, price, free, 0n, 0n), meta);
    const amount = Math.min(whole ?? loose, loose, room);
    const place = await this.parkPlace(chainId, meta);
    if (typeof place === 'string') throw new BotError(place);
    const gasUsd = await this.parkGasToWeigh(chainId);
    const buyUsd = question.buyAmount ? (Number(storedAmount(question.buyAmount)) || 0) * price : undefined;
    return { ...place, symbol: meta.symbol, amount, loose, forecast: parkForecast({ usd: amount * price, apy: place.apy, gasUsd, ...(buyUsd ? { buyUsd, everyHours: question.everyHours } : {}) }) };
  }

  /** The best place for waiting money, checked on the chain; a sentence if there is none. */
  private async parkPlace(chainId: string, meta: TokenMeta, state?: BotState): Promise<{ name: string; protocol: string; apy: number; tvlUsd: number; vault?: FinderVault & { counted: number }; info?: VaultInfo; lend?: SolLend } | string> {
    if (chainId === SOLANA_RELAY_ID) {
      const lend = (await this.solana().lend()).find((entry) => entry.asset === meta.token);
      if (!lend) return `Jupiter Lend nimmt ${meta.symbol} nicht an.`;
      if (lend.apy < PARK_MIN_APY) return `Jupiter Lend zahlt für ${meta.symbol} gerade nur ${percentText(lend.apy)}.`;
      return { name: 'Jupiter Lend', protocol: 'Jupiter Lend', apy: lend.apy, tvlUsd: lend.total, lend };
    }
    const now = Date.now();
    this.freshFinder(now);
    if (!this.hooks.finder().vaults.length) return 'Die Daten des Vault-Finders fehlen noch.';
    const skipped: BotState = state ?? { ...emptyState() };
    for (let tries = 0; tries < 4; tries++) {
      const vault = this.parkChoices(chainId, meta.address!, skipped)[0];
      if (!vault) break;
      let why: string | undefined;
      try {
        const info = await this.vaultInfo(chainId, vault, meta.address!);
        why = this.tooDear(info, vault.counted);
        if (!why) return { name: vault.name, protocol: vault.protocol, apy: vault.counted, tvlUsd: vault.tvlUsd, vault, info };
      } catch (error) {
        if (isSilence(error)) throw error;
        why = shortError(error);
      }
      (skipped.skip ??= {})[vault.id] = now + YIELD_SKIP_MS;
      this.hooks.log.push('info', undefined, `Bots: ${vault.name} (${vault.protocol}) übersprungen: ${why}`);
    }
    return `Kein passender Vault für ${meta.symbol} auf ${chainLabel(chainId)} (ab ${compactDollars(PARK_MIN_TVL)}, mindestens ${YIELD_MIN_DAYS} Tage Daten, ohne Gebühr beim Ein- und Auszahlen).`;
  }

  /**
   * A savings plan or a price order waits: its money goes into a vault, once a day at most, and after the first time
   * only what has been lying in the wallet for a day (what has just come in may be meant for something else).
   */
  private async parkWaiting(bot: ParkingBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    if (!parks(bot)) {
      // switched off in the form: the money comes back
      if (state.vault && ctx.mode !== 'test' && (ctx.force || (state.parkLookAt ?? 0) <= now)) {
        state.parkLookAt = now + 3_600_000;
        await this.fetchParked(bot, state, 'all', '„Geld arbeitet bis zum Kauf“ ist ausgeschaltet', now, ctx);
      }
      return;
    }
    if (!ctx.force && state.parkLookAt !== undefined && state.parkLookAt > now) return;
    if (ctx.mode === 'test') {
      state.parkNote = state.vault ? `Im Testmodus bewegt er nichts: Das Geld liegt weiter in ${state.vault.name}.` : 'Im Testmodus bleibt das Geld im Wallet.';
      state.parkLookAt = now + PARK_LOOK_MS;
      return;
    }
    const waits = state.note;
    try {
      // (no answer: in an hour again, the buys go on)
      state.parkLookAt = now + 3_600_000;
      await this.parkNow(bot, state, now, ctx);
    } catch (error) {
      if (ctx.confirmed) throw error;
      if (error instanceof BotSkip) state.retryAt = undefined;
      state.parkNote = `Gerade nicht geparkt: ${errorText(error)}`;
      this.log(bot, 'info', state.parkNote);
      // sent without a confirmation: the next look finds out what became of it
      if (state.inFlight) throw error;
    }
    // (the card goes on telling what the bot waits for; what was parked stands in its history)
    if (!state.pending && waits !== undefined) state.note = waits;
  }

  /**
   * How much of a token one bot may have in its vault at most (base units), so that the others that pay with the same
   * money still find theirs: price orders and the gas guard keep all of theirs in the wallet, the savings plans share
   * the rest by what they spend in a day. A price order leaves every plan its next buy.
   */
  private parkRoom(bot: Pick<ParkingBot, 'id' | 'kind' | 'chainId'> & { amount?: string; everyHours?: number }, meta: TokenMeta, price: number, loose: bigint, parked: bigint, keep: bigint): bigint {
    const unit = meta.multiplier ?? 1;
    const whole = (amount: bigint) => toNumber(amount, meta.decimals) * unit;
    const perDay = (plan: { amount?: string; everyHours?: number }) => ((Number(storedAmount(plan.amount ?? '')) || 0) * 24) / Math.max(1, plan.everyHours ?? 24);
    let [others, rates, elsewhere] = [0, 0, 0];
    for (const other of this.list()) {
      if (other.id === bot.id || !other.enabled || other.mode === 'test') continue;
      const state = this.state(other.id);
      if (state.done) continue;
      if (other.kind === 'gas' && meta.token !== NATIVE && other.chains.includes(bot.chainId)) {
        others += other.targetUsd / price;
        continue;
      }
      if (other.kind !== 'dca' && !(other.kind === 'order' && other.type === 'limit-buy')) continue;
      if (other.chainId !== bot.chainId || payToken(other).toLowerCase() !== meta.token.toLowerCase()) continue;
      const has = state.vault ? (state.vault.valueUsd ?? state.vault.inUsd ?? 0) / price : 0;
      const need = Number(storedAmount(other.kind === 'order' ? other.buyAmount : other.amount)) || 0;
      if (other.kind === 'order' || bot.kind === 'order') others += Math.max(0, need - has);
      else {
        rates += perDay(other);
        elsewhere += has;
      }
    }
    const mine = perDay(bot);
    const share = rates > 0 && mine > 0 ? mine / (mine + rates) : 1;
    const room = (whole(loose + parked - keep) + elsewhere - others) * share;
    // (nobody else: exactly what is there)
    return others === 0 && share === 1 ? loose + parked : room > 0 ? toUnits(room / unit, meta.decimals) : 0n;
  }

  private async parkNow(bot: ParkingBot, state: BotState, now: number, ctx: StepContext): Promise<void> {
    const { chainId } = bot;
    const meta = await this.meta(chainId, payToken(bot));
    const price = await this.usd(chainId, meta.token);
    if (price === undefined) throw await this.noPrice(chainId, meta.token, `Kein Kurs für ${meta.symbol}.`);
    const loose = await this.spendable(chainId, meta);
    const parked = await this.parkedNow(bot, state, now);
    const first = state.parkLoose === undefined || ctx.force;
    const before = first ? undefined : BigInt(state.parkLoose!);
    const seen = () => {
      state.parkLookAt = now + PARK_LOOK_MS;
      state.parkLoose = loose.toString();
    };
    // what a sale brought the user stays outside, as long as it lies there
    let keep = state.parkKeep ? toUnits(state.parkKeep / (meta.multiplier ?? 1), meta.decimals) : 0n;
    if (keep > loose) keep = loose;
    state.parkKeep = keep > 0n ? shownAmount(keep, meta) : undefined;
    const buy = bot.kind === 'dca' ? rawAmount(bot.amount, meta) : undefined;
    const inVault = parked?.amount ?? 0n;
    const wish = bot.kind === 'order' ? rawAmount(bot.buyAmount, meta) : bot.parkMost ? rawAmount(bot.parkMost, meta) : loose + inVault;
    // the other bots that pay with the same token find their money in the wallet
    const room = this.parkRoom(bot, meta, price, loose, inVault, keep);
    const most = room < wish ? room : wish;
    const possible = parkAmount({ loose, before, parked: parked?.amount ?? 0n, most, keep });
    if (toNumber(possible, meta.decimals) * price < PARK_MIN_USD && !parked) {
      seen();
      state.parkNote = room < wish && room < loose ? 'Was im Wallet liegt, brauchen deine anderen Bots: es bleibt dort.' : `Unter ${dollarText(PARK_MIN_USD)} legt er nichts in einen Vault.`;
      return;
    }
    const place = await this.parkPlace(chainId, meta, state);
    if (typeof place === 'string') {
      seen();
      state.parkNote = place;
      if (!parked) this.log(bot, 'info', `Geld wartet im Wallet: ${place}`);
      return;
    }
    const gasUsd = await this.parkGasToWeigh(chainId);
    const plan = (usd: number, apy: number) => parkForecast({ usd, apy, gasUsd, ...(bot.kind === 'dca' ? { buyUsd: shownAmount(buy!, meta) * price, everyHours: bot.everyHours } : {}) });
    if (parked && place.vault && place.vault.id !== state.vault!.id) {
      const current = this.hooks.finder().vaults.find((vault) => vault.id === state.vault!.id);
      const rate = current ? countedApy(current, false) : (state.vault!.apy ?? 0);
      const worth = toNumber(parked.amount, meta.decimals) * price;
      if (place.apy >= rate + PARK_SWITCH_POINTS && plan(worth, place.apy - rate).pays) {
        // out of the old one now, into the better one at the next look
        const went = await this.fetchParked(bot, state, 'all', `${place.name} zahlt ${percentText(place.apy)} statt ${percentText(rate)}`, now, ctx);
        state.parkLookAt = went ? now + ORDER_CHECK_MS : now + 3_600_000;
        if (went) state.parkLoose = undefined;
        return;
      }
    }
    // several buys at once come out where the gas is dear: that much stays outside
    const atOnce = plan(1, place.apy).atOnce;
    if (buy !== undefined && atOnce > 1) keep += buy * BigInt(atOnce - 1);
    let amount = parkAmount({ loose, before, parked: parked?.amount ?? 0n, most, keep });
    const usd = toNumber(amount, meta.decimals) * price;
    if (usd < PARK_MIN_USD) {
      seen();
      state.parkNote = undefined;
      return;
    }
    const forecast = plan(usd, place.apy);
    if (!forecast.pays) {
      seen();
      state.parkNote = `Lohnt nicht: etwa ${dollarText(forecast.interestUsd)} Zinsen gegen ${dollarText(forecast.gasUsd)} Gas.`;
      return;
    }
    // more goes into the vault that is there (its place in the finder, checked on the chain above for a new one)
    const same = parked && chainId !== SOLANA_RELAY_ID ? this.parkChoices(chainId, meta.address!, state).find((vault) => vault.id === state.vault!.id) : undefined;
    if (parked && chainId !== SOLANA_RELAY_ID && !same) {
      seen();
      state.parkNote = `${state.vault!.name} erfüllt gerade nicht, was der Bot von einem Vault verlangt (ab ${compactDollars(PARK_MIN_TVL)}, mindestens ${percentText(PARK_MIN_APY)}): er legt nichts Neues hinein.`;
      return;
    }
    if (amount > loose) amount = loose;
    const what = `${amountOf(amount, meta)} ${meta.symbol}`;
    const until = bot.kind === 'dca' ? 'bis zu den nächsten Käufen' : 'bis zum Kauf';
    const lines = [`${until.charAt(0).toUpperCase()}${until.slice(1)} bringt das Geld Zinsen; vor dem Kauf holt der Bot es wieder heraus.`, `Etwa ${dollarText(forecast.interestUsd)} Zinsen in ${daysText(forecast.days)}, Gas zusammen etwa ${dollarText(forecast.gasUsd)}.`];
    const done = () => {
      state.parkLookAt = now + PARK_LOOK_MS;
      state.parkLoose = (loose - amount).toString();
      state.parkNote = undefined;
      state.funds = undefined;
    };
    if (ctx.mode === 'ask' && !ctx.confirmed) seen();
    if (place.lend) {
      const { lend } = place;
      const share = await this.meta(chainId, lend.mint);
      const swap = await this.botSwap(chainId, meta, share, amount, bot.slippagePercent, price, lend.sharePrice * price, BOT_KIND_NAMES[bot.kind]);
      await this.act(bot, state, ctx, {
        chainId,
        title: `${what} ${until} bei Jupiter Lend parken (${percentText(lend.apy)})`,
        lines: [...lines, ...swap.lines],
        usd,
        limited: false,
        park: 'in',
        run: async (progress, signed) => {
          const result = await swap.run(progress, signed);
          this.bookSolanaLend(state, lend, result.received, usd);
          return { text: `${what} ${until} bei Jupiter Lend geparkt (${percentText(lend.apy)})`, usd, hash: result.hash };
        },
        after: done,
      });
      return;
    }
    const vault = same ?? place.vault!;
    const info = same ? parked!.info! : place.info!;
    const deposit = await this.hooks.vaults.planDeposit(info, formatUnits(amount, meta.decimals));
    if (deposit.warnings.some((warning) => /gesperrt/i.test(warning))) {
      (state.skip ??= {})[vault.id] = now + YIELD_SKIP_MS;
      state.parkLookAt = now + ORDER_CHECK_MS;
      this.log(bot, 'info', `${vault.name} übersprungen: ${deposit.warnings.join(' ')}`);
      return;
    }
    await this.act(bot, state, ctx, {
      chainId,
      title: `${what} ${until} in ${vault.name} parken (${vault.protocol}, ${percentText(vault.counted)})`,
      lines: [...lines, ...deposit.lines, ...deposit.warnings.map((warning) => `⚠ ${warning}`)],
      usd,
      // the bot's own money into a vault and back: no trade, the limits are for buying and selling
      limited: false,
      park: 'in',
      run: async (progress, signed) => {
        const { parked: into, note: noteVault } = this.parking(bot, state, vault, info, vault.counted, deposit.shares, usd);
        const result = await this.hooks.vaults.deposit(deposit, progress, keepTx(signed, { parked: into }, noteVault));
        this.bookParked(bot, state, chainId, into, result.shares);
        const text = `${what} ${until} in ${vault.name} geparkt (${vault.protocol}, ${percentText(vault.counted)})`;
        this.hooks.history.add({ at: Date.now(), chainId, kind: 'vault', title: text, detail: `${BOT_KIND_NAMES[bot.kind]} · ${vault.protocol}`, hash: result.hash, status: 'ok' });
        return { text, usd, hash: result.hash };
      },
      after: done,
    });
  }

  /**
   * Takes waiting money out of the vault: `need` base units (all of it if hardly anything would stay), or everything.
   * Whether it came: false, if the bot has to wait (the reason stands in its note). A vault that pays nothing now is
   * asked again later, the buy keeps its turn.
   */
  private async fetchParked(bot: ParkingBot, state: BotState, need: bigint | 'all', why: string, now: number, ctx: StepContext): Promise<boolean> {
    const parked = await this.parkedNow(bot, state, now);
    if (!parked) return true;
    const { chainId } = bot;
    const meta = await this.meta(chainId, payToken(bot));
    const price = (await this.usd(chainId, meta.token)) ?? 1;
    const { name, protocol } = state.vault!;
    const all = need === 'all' || need >= parked.amount;
    let came = false;
    const text = (received: bigint, interest: number) => `${amountOf(received, meta)} ${meta.symbol} aus ${name} geholt (${why})${Math.abs(interest) >= 0.005 ? ` · Zinsen ${signedDollars(interest)}` : ''}`;
    const title = `${all ? `Das geparkte ${meta.symbol}` : `${amountOf(need as bigint, meta)} ${meta.symbol}`} aus ${name} holen (${why})`;
    const plan = { chainId, title, limited: false, park: 'out' as const, after: (outcome: 'done' | 'tested') => void (came = outcome === 'done') };
    if (parked.lend) {
      const share = await this.meta(chainId, parked.lend.mint);
      // (a little more than the buy needs: the share's price at the swap may differ by a rounding)
      let shares = all ? parked.own : (parked.own * (need as bigint) * 1005n) / (parked.amount * 1000n);
      if (shares > parked.own) shares = parked.own;
      const swap = await this.botSwap(chainId, share, meta, shares, bot.slippagePercent, parked.lend.sharePrice * price, price, BOT_KIND_NAMES[bot.kind]);
      await this.act(bot, state, ctx, {
        ...plan,
        lines: swap.lines,
        usd: toNumber(parked.amount, meta.decimals) * price * (Number(shares) / Number(parked.own)),
        run: async (progress, signed) => {
          const result = await swap.run(progress, signed);
          const usd = toNumber(result.received, meta.decimals) * price;
          return { text: text(result.received, this.bookOut(state, shares, usd)), usd, hash: result.hash };
        },
      });
      return came;
    }
    const info = parked.info!;
    let out: Awaited<ReturnType<VaultTrader['planWithdraw']>>;
    try {
      out = await this.hooks.vaults.planWithdraw(info, all, all ? '' : formatUnits(need as bigint, meta.decimals), false, parked.own);
    } catch (error) {
      if (isSilence(error) || !(error instanceof TradeError)) throw error;
      state.retryAt = now + PARK_RETRY_MS;
      throw new BotSkip(`${name} gibt das Geld gerade nicht heraus (${error.message}). Der Bot versucht es weiter; der Kauf behält seinen Termin.`);
    }
    await this.act(bot, state, ctx, {
      ...plan,
      lines: [...out.lines, ...out.warnings.map((warning) => `⚠ ${warning}`)],
      usd: toNumber(out.assets, meta.decimals) * price,
      run: async (progress, signed) => {
        const result = await this.hooks.vaults.withdraw(out, progress, keepTx(signed, { out: { vault: info.address, asset: info.asset.address } }));
        const usd = toNumber(result.received, meta.decimals) * price;
        const done = text(result.received, this.bookOut(state, result.burned, usd));
        this.hooks.history.add({ at: Date.now(), chainId, kind: 'vault', title: done, detail: `${BOT_KIND_NAMES[bot.kind]} · ${protocol}`, hash: result.hash, status: 'ok' });
        return { text: done, usd, hash: result.hash };
      },
    });
    return came;
  }

  /**
   * A buy is about to happen and its money lies (partly) in the vault: out with it first, in the same pass. Returns
   * whether the buy may go on; `probe`: only a proposal or a test, the money stays where it is and is counted as there;
   * `there`: what lies in the wallet now that some came out.
   */
  private async moneyForBuy(bot: ParkingBot, state: BotState, need: bigint, now: number, ctx: StepContext): Promise<{ go: boolean; probe: boolean; line?: string; there?: bigint }> {
    if (!state.vault) return { go: true, probe: false };
    const { chainId } = bot;
    const meta = await this.meta(chainId, payToken(bot));
    const loose = await this.spendable(chainId, meta);
    if (loose >= need) return { go: true, probe: false };
    const { name } = state.vault;
    if (ctx.mode === 'test' || (ctx.mode === 'ask' && !ctx.confirmed)) return { go: true, probe: true, line: `Vorher holt er ${amountOf(need - loose, meta)} ${meta.symbol} aus ${name}` };
    const parked = await this.parkedNow(bot, state, now);
    const price = (await this.usd(chainId, meta.token)) ?? 1;
    const gasUsd = (await this.parkGasUsd(chainId)) ?? 0;
    const atOnce = bot.kind === 'dca' ? buysAtOnce({ buyUsd: shownAmount(need, meta) * price, everyHours: bot.everyHours, apy: state.vault?.apy ?? 0, gasUsd }) : 1;
    const crumbs = price > 0 ? toUnits(PARK_MIN_USD / 2 / price, meta.decimals) : 0n;
    const amount = fetchAmount({ need, loose, parked: parked?.amount ?? 0n, atOnce, crumbs });
    if (amount === 0n) return { go: true, probe: false };
    const went = await this.fetchParked(bot, state, bot.kind === 'order' ? 'all' : amount, 'für den Kauf', now, ctx);
    return went ? { go: true, probe: false, there: await this.spendable(chainId, meta) } : { go: false, probe: false };
  }

  /** The user switches the waiting money's vault on or off on the bot's page; off brings everything back at once. */
  async setPark(id: string, on: boolean, progress: Progress = () => undefined): Promise<string> {
    const find = () => this.find(id) as ParkingBot | undefined;
    if (!find()) throw new BotSettingsError('Diesen Bot gibt es nicht mehr.');
    await this.waitIdle();
    const bot = find();
    if (!bot) throw new BotSettingsError('Diesen Bot gibt es nicht mehr.');
    const state = this.state(id);
    if (Boolean(bot.park) !== on) this.hooks.settings.bots = this.list().map((other) => (other.id === id ? { ...bot, park: on } : other));
    state.parkLookAt = undefined;
    state.parkLoose = undefined;
    state.parkNote = undefined;
    if (state.pending?.park) state.pending = undefined;
    this.hooks.saveSettings();
    this.saveState(id, state);
    if (on || !state.vault) {
      this.log(bot, 'info', on ? '„Geld arbeitet bis zum Kauf“ eingeschaltet.' : '„Geld arbeitet bis zum Kauf“ ausgeschaltet.');
      this.touch();
      return on ? 'Eingeschaltet: Beim nächsten Durchlauf legt der Bot das wartende Geld in einen Vault.' : 'Ausgeschaltet: Das Geld bleibt im Wallet.';
    }
    this.busy = true;
    try {
      const now = Date.now();
      if (state.inFlight && !(await this.settleInFlight(bot, state, now))) throw new BotError(state.note ?? 'Eine Transaktion ist noch offen.');
      const went = await this.fetchParked(find()!, state, 'all', '„Geld arbeitet bis zum Kauf“ ist ausgeschaltet', now, { mode: 'auto', force: true, confirmed: true, park: true, progress });
      if (!went) throw new BotError(state.note ?? 'Gerade nicht möglich.');
      state.funds = undefined;
      return state.note ?? 'Das Geld liegt wieder im Wallet.';
    } catch (error) {
      throw error instanceof BotSkip ? new BotError(error.message) : error;
    } finally {
      this.saveState(id, state);
      this.busy = false;
      this.hooks.log.flush();
      this.touch();
    }
  }

  /**
   * The portfolio trader's own shares of its vault, at most what the wallet holds. A book of 1.30.0 knew none: then
   * the dollars it put in, at the vault's price now (the rest of the wallet's shares belongs to others).
   */
  private cashShares(cash: PortfolioCash, info: VaultInfo): bigint {
    let own = cash.shares !== undefined ? BigInt(cash.shares) : sharesFor(toUnits(cash.inUsd ?? 0, cash.decimals ?? info.asset.decimals), info);
    if (own > info.shares) own = info.shares;
    cash.shares = own.toString();
    return own;
  }

  /**
   * The yield optimizer's own shares of its vault, at most what the wallet holds. Before 1.30.1 it knew none: then
   * the wallet's shares without those of the portfolio traders in the same vault.
   */
  private yieldShares(bot: YieldBot, vault: ParkedVault, info: VaultInfo): bigint {
    let own: bigint;
    if (vault.shares !== undefined) own = BigInt(vault.shares);
    else {
      let others = 0n;
      for (const other of this.list()) {
        if (other.kind === 'dca' || other.kind === 'order') {
          const theirs = this.state(other.id).vault;
          if (theirs && other.chainId === bot.chainId && theirs.address.toLowerCase() === info.address.toLowerCase()) others += BigInt(theirs.shares ?? '0');
        }
        if (other.kind !== 'portfolio') continue;
        const cash = this.state(other.id).portfolio?.cash;
        if (!cash || cash.paper || cash.chainId !== bot.chainId || cash.address?.toLowerCase() !== info.address.toLowerCase()) continue;
        others += cash.shares !== undefined ? BigInt(cash.shares) : sharesFor(toUnits(cash.inUsd ?? 0, cash.decimals ?? info.asset.decimals), info);
      }
      own = info.shares > others ? info.shares - others : 0n;
    }
    if (own > info.shares) own = info.shares;
    vault.shares = own.toString();
    return own;
  }

  /** The wallet has gas for a few swaps on the chain. */
  private async hasGas(chainId: string): Promise<boolean> {
    const provider = this.hooks.wallet.provider(chainId);
    const [balance, { maxFee }] = await Promise.all([this.balance(chainId, NATIVE), this.hooks.wallet.fees(provider)]);
    return balance >= SWAP_GAS * 3n * maxFee;
  }

  // ---------------------------------------------------------------- acting

  /** Test, propose or send a plan, by the mode; within the limits, the gas limit and only while the chain is free. */
  private async act(bot: BotSettings, state: BotState, ctx: StepContext, plan: BotPlan): Promise<void> {
    const now = Date.now();
    if (ctx.mode === 'test') {
      const limit = plan.limited ? limitProblem(bot, state, plan.usd, now) : undefined;
      const text = `Test: ${plan.title}${limit ? `. Echt nicht: ${limit}` : ''}`;
      const repeated = state.history.some((entry) => entry.test && entry.text === text && now - entry.at < TEST_REPEAT_MS);
      if (!repeated) recordAction(state, { at: now, test: true, ok: !limit, text, usd: plan.usd, chainId: plan.chainId });
      state.note = text;
      plan.after?.('tested');
      return;
    }
    // what protects or only brings money in (a stop, closing, an exit, a claim) is never held back by the limits, not
    // even by the number of actions a day
    const limit = plan.limited ? limitProblem(bot, state, plan.usd, now) : undefined;
    if (limit) {
      this.limitReached(bot, state, limit, now);
      return;
    }
    const engine = this.engine();
    if (plan.chainId === SOLANA_RELAY_ID && bot.kind !== 'guard' && this.hooks.solanaWallet?.busy) {
      state.note = 'Wartet, bis der Bot einer Solana-Position fertig ist.';
      state.retryAt = now + 60_000;
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    if (engine.chainBusy(plan.chainId) && !(plan.buysGas && engine.chainWaitsForGas(plan.chainId))) {
      state.note = 'Wartet, bis der Rebalance einer Position auf der Chain fertig ist.';
      state.retryAt = now + 60_000;
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    const gas = plan.urgent ? undefined : await this.gasCapProblem(plan.chainId);
    if (gas) {
      state.note = `${gas} Der Bot wartet.`;
      state.retryAt = now + 5 * 60_000;
      if (ctx.confirmed) throw new BotSkip(state.note);
      return;
    }
    // stopped, switched off, changed or deleted while the prices came in: nothing goes out with the settings of before
    if (!ctx.confirmed && (this.halted || !this.list().includes(bot) || (!bot.enabled && !ctx.force))) {
      state.note = 'Während der Prüfung geändert oder angehalten: nichts gesendet.';
      state.retryAt = now + ORDER_CHECK_MS;
      return;
    }
    if (ctx.mode === 'ask' && !ctx.confirmed) {
      state.pending = { at: now, expiresAt: now + PROPOSAL_MS, title: plan.title, lines: plan.lines, usd: plan.usd, ...(plan.park ? { park: true } : {}) };
      state.note = 'Wartet auf deine Bestätigung (Reiter Bots).';
      this.tell(bot, `Vorschlag: ${plan.title}. Bestätige ihn in der App unter „Bots“ (gilt eine Stunde).`);
      return;
    }
    // kept before it runs (Hyperliquid's orders keep their own record): if the app ends now, the next look does not
    // send it again blindly (settleInFlight)
    if (plan.chainId !== HYPERCORE_ID && plan.chainId !== SOLANA_RELAY_ID) {
      const nonce = await (async () => this.hooks.wallet.provider(plan.chainId).getTransactionCount(engine.address, 'latest'))().catch(() => undefined);
      // (without it nobody could tell later whether it went out; a node that is silent here could not send it either)
      if (nonce === undefined) throw new BotNoAnswer(`${chainLabel(plan.chainId)} antwortet gerade nicht: nichts gesendet, er versucht es gleich wieder.`);
      state.inFlight = { at: now, chainId: plan.chainId, title: plan.title, usd: plan.usd, limited: Boolean(plan.limited), nonce, ...(plan.part ? { part: plan.part } : {}), ...(plan.sale ? { sale: true } : {}), ...(plan.park ? { park: plan.park } : {}) };
      this.saveState(bot.id, state);
    }
    let done: Awaited<ReturnType<BotPlan['run']>>;
    this.planRuns++;
    try {
      done = await plan.run(ctx.progress ?? (() => undefined), (sent) => {
        if ('tx' in sent) {
          if (!state.inFlight) return;
          sent.tx((state.inFlight.tx ??= { last: [] }));
          if (sent.parked) state.inFlight.parked = sent.parked;
          if (sent.claimed) state.inFlight.claimed = sent.claimed;
          if (sent.out) state.inFlight.out = sent.out;
          else if (sent.parked) state.inFlight.out = undefined;
          this.saveState(bot.id, state);
          return;
        }
        if ('plan' in sent) {
          if (!state.inFlight) return;
          const { amountIn, quoteOut, nativeOut, tokenOut } = sent.plan;
          state.inFlight.swap ??= { first: [], last: [], amountIn: amountIn.toString(), expected: quoteOut.toString(), ...(nativeOut ? {} : { tokenOut: tokenOut.address }) };
          sent.change?.(state.inFlight.swap);
          this.saveState(bot.id, state);
          return;
        }
        // Solana has no nonce: the signature is kept before the transaction goes out
        state.inFlight = {
          at: now,
          chainId: plan.chainId,
          title: plan.title,
          usd: plan.usd,
          limited: Boolean(plan.limited),
          nonce: 0,
          ...(plan.part ? { part: plan.part } : {}),
          ...(plan.sale ? { sale: true } : {}),
          ...(plan.park ? { park: plan.park } : {}),
          solana: { signature: sent.signature, lastValidBlockHeight: sent.lastValidBlockHeight, amountIn: sent.amountIn.toString(), received: sent.received.toString() },
        };
        this.saveState(bot.id, state);
      });
    } catch (error) {
      const flight = state.inFlight;
      if (error instanceof HalfwayError && flight) {
        // the first of two swaps is through: doing both again would spend twice
        state.inFlight = undefined;
        this.bookUnclear(bot, state, flight, error.message, now);
        return;
      }
      // a clear failure (refused, reverted, nothing sent) is booked as one; only "no confirmation" leaves it open
      if (!/Keine Bestätigung/.test(errorText(error))) state.inFlight = undefined;
      throw error;
    } finally {
      // the wallet (and a book) changed: the free money of the portfolio traders is worked out again (the cards show
      // the old one until then)
      this.reserve = undefined;
      this.reserveTurn++;
      if (this.reserveShown) this.reserveShown = { ...this.reserveShown, at: 0 };
      this.hooks.walletMoved?.();
    }
    state.inFlight = undefined;
    // (a sale of the user's savings leaves the plan's own limit for its buys alone)
    recordAction(state, { at: Date.now(), test: false, ok: true, text: done.text, usd: done.usd ?? plan.usd, chainId: plan.chainId, hash: done.hash }, !plan.sale && !plan.park);
    state.note = done.text;
    plan.after?.('done');
    // (money that comes out of the vault for a buy: the buy tells)
    if (plan.part || plan.park === 'out') this.log(bot, 'info', done.text);
    else this.tell(bot, done.text);
  }

  /**
   * An action of an earlier look whose result was never booked (the app ended while it ran, or it got no
   * confirmation). The wallet's nonce tells: unchanged, nothing went out and the bot goes on; a transaction still
   * open, it waits (up to half an hour); a newer nonce, something was mined, most likely the action: it counts for the
   * limits, the user is told to look at the wallet's history, and the bot does not do it again at once (a savings plan
   * takes its next turn, the others wait half an hour). Returns whether the bot may go on now.
   */
  private async settleInFlight(bot: BotSettings, state: BotState, now: number): Promise<boolean> {
    const flight = state.inFlight!;
    if (flight.solana) return this.settleSolana(bot, state, flight, flight.solana, now);
    const swap = flight.swap ?? (flight.tx && { ...flight.tx, first: [], amountIn: '0', expected: '0' });
    const waits = `Wartet auf eine offene Transaktion der Wallet auf ${chainLabel(flight.chainId)} (von „${flight.title}“?).`;
    if (swap) {
      let became: Awaited<ReturnType<BotRunner['becameOf']>>;
      try {
        became = await this.becameOf(flight.chainId, swap, flight.at, now);
      } catch {
        state.note = `Prüft, ob „${flight.title}“ durchging: ${chainLabel(flight.chainId)} antwortet gerade nicht.`;
        state.retryAt = now + 60_000;
        return false;
      }
      if (became.how === 'open') {
        state.note = waits;
        state.retryAt = now + 60_000;
        return false;
      }
      if (became.receipt && flight.tx) {
        if (bot.kind === 'switch' && state.move) return this.settleMint(bot, state, state.move, became.receipt, now);
        if (flight.parked) this.bookParked(bot, state, flight.chainId, flight.parked, sharesIn(became.receipt, flight.parked.vault.address, this.engine().address) ?? BigInt(flight.parked.shares));
        if (flight.claimed) state.toSwap = [...(state.toSwap ?? []), ...this.claimedRewards(flight.chainId, flight.claimed, became.receipt)];
        if (flight.out) await this.settleOut(bot, state, flight.chainId, flight.out, became.receipt);
        return this.tellSettled(bot, state, flight, became.receipt.hash, now);
      } else if (became.receipt) {
        const got = swap.tokenOut ? tokenFlows(became.receipt, this.engine().address).get(getAddress(swap.tokenOut)) : undefined;
        await this.bookSettled(bot, state, flight, BigInt(swap.amountIn), got !== undefined && got > 0n ? got : BigInt(swap.expected), now);
        return this.tellSettled(bot, state, flight, became.receipt.hash, now);
      }
      state.inFlight = undefined;
      if (became.how === 'half') return this.bookUnclear(bot, state, flight, `„${flight.title}“: ${HALF_TEXT} Es zählt fürs Tageslimit.`, now);
      if (became.how !== 'unclear') {
        const why = became.how === 'failed' ? 'ist auf der Chain gescheitert (bezahlt wurde nur das Gas)' : 'ging nicht raus (die App endete vorher)';
        this.log(bot, 'info', `„${flight.title}“ ${why}; der Bot macht normal weiter.`);
        return true;
      }
    } else {
      const provider = this.hooks.wallet.provider(flight.chainId);
      const { address } = this.engine();
      let latest: number;
      let pending: number;
      try {
        [latest, pending] = await Promise.all([provider.getTransactionCount(address, 'latest'), provider.getTransactionCount(address, 'pending')]);
      } catch {
        state.note = `Prüft, ob „${flight.title}“ durchging: ${chainLabel(flight.chainId)} antwortet gerade nicht.`;
        state.retryAt = now + 60_000;
        return false;
      }
      if (pending > latest && now - flight.at < 30 * 60_000) {
        state.note = waits;
        state.retryAt = now + 60_000;
        return false;
      }
      state.inFlight = undefined;
      if (latest <= flight.nonce) {
        this.log(bot, 'info', `„${flight.title}“ ging nicht raus (die App endete, bevor etwas gesendet war); der Bot macht normal weiter.`);
        return true;
      }
    }
    const buy = flight.buy;
    if (bot.kind === 'portfolio' && buy && state.portfolio && !state.portfolio.paper) {
      // the coin that came in since is the buy's (at most a little more than it could bring): into the book, so the
      // bot does not buy it a second time
      const have = await this.balance(flight.chainId, buy.token).catch(() => undefined);
      const expected = buy.price ? toUnits((buy.usd / buy.price) * 1.05, buy.decimals) : undefined;
      let got = have === undefined ? 0n : have - BigInt(buy.before);
      if (expected !== undefined && got > expected) got = expected;
      if (got > 0n) {
        this.bookPortfolioBuy(state.portfolio, flight.chainId, buy, got, 0, flight.at);
        const taken = `„${flight.title}“ ging durch, die Bestätigung kam nicht an: ${formatAmount(got, buy.decimals)} ${buy.symbol} sind neu im Wallet und im Buch des Bots.`;
        // (a successful action counts for the limits in recordAction)
        recordAction(state, { at: now, test: false, ok: true, text: taken, usd: buy.usd, chainId: flight.chainId });
        this.tell(bot, taken);
        return true;
      }
    }
    return this.bookUnclear(bot, state, flight, `Unklar, ob „${flight.title}“ ausgeführt wurde (die App wurde dabei beendet oder bekam keine Bestätigung). Bitte im Verlauf der Wallet nachsehen; es zählt fürs Tageslimit.`, now);
  }

  /**
   * An action that went out, but not as planned or without anyone knowing its end: it counts as if it went through, the
   * user is told, and the bot does not do it again at once. Returns whether the bot may go on now.
   */
  private bookUnclear(bot: BotSettings, state: BotState, flight: BotInFlight, text: string, now: number): boolean {
    recordAction(state, { at: now, test: false, ok: false, text, usd: flight.usd, chainId: flight.chainId });
    // as if it went out: the limits of the day count it
    if (flight.limited) {
      rollDay(state, now);
      state.dayActions++;
      state.dayUsd += flight.usd ?? 0;
    }
    if (bot.kind === 'trader' && state.trade?.action === 'enter') {
      // a buy of the learning trader is not sent again: its signal holds for a whole candle, so it would buy twice;
      // what it may have bought lies in the wallet without the bot managing it
      state.trade = undefined;
      const kept = `${text} Der Lern-Trader kauft nicht noch einmal; falls der Kauf durchging, liegen die Token im Wallet und er verwaltet sie nicht.`;
      this.tell(bot, kept);
      state.retryAt = now + 30 * 60_000;
      state.note = kept;
      return false;
    }
    this.tell(bot, text);
    if (flight.park) {
      // waiting money, no buy: the turn stays, the vault tells at the next look what lies in it
      state.retryAt = now + 2 * 60_000;
      state.note = text;
      return false;
    }
    const part = flight.part && (flight.sale ? state.sale : state.run)?.parts.find((entry) => entry.token.toLowerCase() === flight.part!.toLowerCase());
    if (part) {
      // the other parts of the basket go on; this one is not bought (or sold) a second time
      part.state = 'unknown';
      part.why = /Schritt/.test(text) ? 'nur der erste von zwei Schritten ging durch' : 'unklar, ob der Tausch durchging';
      return true;
    }
    if (bot.kind === 'dca') {
      state.nextAt = nextSchedule(state.nextAt ?? flight.at, bot.everyHours, now);
      state.note = `${text} Nächster Kauf ${whenText(state.nextAt, now)}.`;
    } else {
      state.retryAt = now + 30 * 60_000;
      state.note = text;
    }
    return false;
  }

  /**
   * What became of a swap whose transactions were kept before they went out: by their receipts, else by the wallet's
   * numbers (`nonce`: of the last of them). "never": none of them went out, at most an approval did. "half": the first
   * of two swaps is through, the second is not. "open": it may still come. No answer of the chain is thrown.
   */
  private async becameOf(chainId: string, swap: KeptSwap, at: number, now: number): Promise<{ how: 'through' | 'half' | 'failed' | 'open' | 'never' | 'unclear'; receipt?: TransactionReceipt }> {
    const provider = this.hooks.wallet.provider(chainId);
    const { address } = this.engine();
    const [last, first, latest, pending] = await Promise.all([
      minedOf(provider, swap.last),
      minedOf(provider, swap.first),
      provider.getTransactionCount(address, 'latest'),
      provider.getTransactionCount(address, 'pending'),
    ]);
    if (last?.status === 1) return { how: 'through', receipt: last };
    const begun = first?.status === 1;
    if (begun && (last || !swap.last.length)) return { how: 'half' };
    if (last || (first && !begun)) return { how: 'failed' };
    if (pending > latest && now - at < 30 * 60_000) return { how: 'open' };
    if (swap.nonce === undefined || latest <= swap.nonce) return { how: begun ? 'half' : 'never' };
    // (its number is used up, but no receipt: the node may not know the newest block yet)
    return { how: now - at < 2 * 60_000 ? 'open' : 'unclear' };
  }

  /** Books a swap found out later as the bot would have done at once. */
  private async bookSettled(bot: BotSettings, state: BotState, flight: BotInFlight, amountIn: bigint, received: bigint, now: number): Promise<void> {
    if (bot.kind === 'dca' && flight.part && flight.sale) {
      const sale = state.sale;
      const [meta, intoMeta] = await Promise.all([this.meta(bot.chainId, flight.part), this.meta(bot.chainId, sale?.into ?? bot.tokenIn)]);
      const price = await this.usd(bot.chainId, String(intoMeta.token)).catch(() => undefined);
      const got = shownAmount(received, intoMeta);
      bookPlanSale(bot, state, flight.part, shownAmount(amountIn, meta), price === undefined ? undefined : got * price, sale?.percent === 100, now);
      const part = sale?.parts.find((entry) => entry.token.toLowerCase() === flight.part!.toLowerCase());
      if (part) Object.assign(part, { state: 'done', got });
    } else if (bot.kind === 'dca' && flight.part) {
      const [inMeta, outMeta] = await Promise.all([this.meta(bot.chainId, bot.tokenIn), this.meta(bot.chainId, flight.part)]);
      this.bookPart(state, inMeta, outMeta, amountIn, received, flight.usd);
      const part = state.run?.parts.find((entry) => entry.token.toLowerCase() === flight.part!.toLowerCase());
      if (part) Object.assign(part, { state: 'done', got: shownAmount(received, outMeta) });
    } else if (bot.kind === 'dca') {
      const [inMeta, outMeta] = await Promise.all([this.meta(bot.chainId, bot.tokenIn), this.meta(bot.chainId, bot.tokenOut)]);
      this.bookBuy(state, inMeta, outMeta, amountIn, received, flight.usd);
      // an extra run ("Jetzt prüfen") left the planned turn where it is
      if ((state.nextAt ?? 0) <= now) state.nextAt = nextSchedule(state.nextAt ?? flight.at, bot.everyHours, now);
    } else if (bot.kind === 'order') {
      const inMeta = await this.meta(bot.chainId, isSell(bot.type) ? bot.token : bot.quote);
      const shown = shownAmount(amountIn, inMeta);
      this.bookOrder(state, inMeta, amountIn, flight.usd !== undefined && shown > 0 ? (flight.usd / shown) * (inMeta.multiplier ?? 1) : undefined);
    } else if (bot.kind === 'portfolio' && state.portfolio) {
      const gas = (await this.gasUsd(flight.chainId, SWAP_GAS).catch(() => undefined)) ?? 0;
      if (flight.buy) this.bookPortfolioBuy(state.portfolio, flight.chainId, flight.buy, received, gas, flight.at);
      else if (flight.sell) this.bookPortfolioSale(bot, state, state.portfolio, flight.sell.coin, amountIn, toNumber(received, flight.sell.decimals), gas, flight.sell.stable);
    } else if (bot.kind === 'trader' && state.trade) {
      const learner = this.learner(bot.id);
      const [meta, quoteMeta, quotePrice, gas] = await Promise.all([this.meta(bot.chainId, bot.token), this.meta(bot.chainId, bot.quote), this.usd(bot.chainId, bot.quote).catch(() => undefined), this.gasUsd(flight.chainId, SWAP_GAS).catch(() => undefined)]);
      const { decision, reason } = state.trade;
      if (state.trade.action === 'exit') {
        if (state.holding) this.bookExit(bot, state, learner, reason ?? 'signal', amountIn, toNumber(received, quoteMeta.decimals) * (quotePrice ?? 1), gas ?? 0, undefined);
      } else if (learner && decision) this.bookEntry(bot, state, learner, decision, received, meta.decimals, flight.usd ?? toNumber(amountIn, quoteMeta.decimals), gas ?? 0, 0);
    }
  }

  private tellSettled(bot: BotSettings, state: BotState, flight: BotInFlight, hash: string, now: number): boolean {
    state.inFlight = undefined;
    // it worked: the missing confirmation was no failure
    state.failures = 0;
    state.lastError = undefined;
    const text = `„${flight.title}“ ging durch (die App wurde vor der Bestätigung beendet).`;
    recordAction(state, { at: now, test: false, ok: true, text, usd: flight.usd, chainId: flight.chainId, hash }, !flight.sale && !flight.park);
    const kind = flight.claimed ? 'claim' : flight.parked || flight.out || flight.park || bot.kind === 'yield' ? 'vault' : 'swap';
    this.hooks.history.add({ at: flight.at, chainId: flight.chainId, kind, title: flight.title, detail: BOT_KIND_NAMES[bot.kind], hash, status: 'ok' });
    state.note = text;
    this.tell(bot, text);
    // booked: the next look is a new one
    return false;
  }

  /**
   * A swap on Solana that was signed when the app ended: its signature tells for certain what became of it. Through: it
   * is booked like any other; failed or expired: nothing moved, the bot goes on.
   */
  private async settleSolana(bot: BotSettings, state: BotState, flight: BotInFlight, sent: NonNullable<BotInFlight['solana']>, now: number): Promise<boolean> {
    const wait = (note: string) => {
      state.note = note;
      state.retryAt = now + 60_000;
      return false;
    };
    let outcome: Awaited<ReturnType<SolanaBotWallet['outcome']>>;
    try {
      outcome = await this.solana().outcome(sent);
    } catch {
      return wait(`Prüft, ob „${flight.title}“ durchging: Solana antwortet gerade nicht.`);
    }
    if (outcome === 'open') return wait(`Wartet auf die Bestätigung von „${flight.title}“.`);
    if (outcome === 'nothing') {
      state.inFlight = undefined;
      this.log(bot, 'info', `„${flight.title}“ wurde nicht ausgeführt (abgelaufen oder gescheitert); der Bot macht normal weiter.`);
      return true;
    }
    if (flight.park === 'out') {
      const token = await this.meta(bot.chainId, payToken(bot as ParkingBot));
      const price = await this.usd(bot.chainId, token.token).catch(() => undefined);
      this.bookOut(state, BigInt(sent.amountIn), toNumber(BigInt(sent.received), token.decimals) * (price ?? 1));
    } else if (bot.kind === 'yield' || flight.park === 'in') {
      const lend = await this.solana().lend().then((list) => list.find((entry) => entry.asset === (bot.kind === 'yield' ? bot.token : payToken(bot as ParkingBot))), () => undefined);
      if (!lend) return wait(`„${flight.title}“ ging durch; der Bot wartet auf Jupiters Angaben, um es zu buchen.`);
      this.bookSolanaLend(state, lend, BigInt(sent.received), flight.usd ?? 0);
    } else await this.bookSettled(bot, state, flight, BigInt(sent.amountIn), BigInt(sent.received), now);
    return this.tellSettled(bot, state, flight, sent.signature, now);
  }

  /** The Solana wallet for a savings plan or price order there. */
  private solana(): SolanaBotWallet {
    const wallet = this.hooks.solanaWallet;
    if (!wallet?.ready) throw new BotError('In der App ist keine Solana-Wallet eingerichtet (Übersicht → Solana).');
    return wallet;
  }

  /** Does the work again after a pause, twice at most, when a service said there were too many requests. */
  private async patient<T>(work: () => Promise<T>): Promise<T> {
    for (let tries = 1; ; tries++) {
      try {
        return await work();
      } catch (error) {
        if (tries > 2 || !isBusyAnswer(error)) throw error;
        await sleep(tries * (this.hooks.busyPauseMs ?? BUSY_PAUSE_MS));
      }
    }
  }

  /** Works out a swap of a savings plan or a price order, on an EVM chain or on Solana. */
  private async botSwap(
    chainId: string,
    tokenIn: TokenMeta,
    tokenOut: TokenMeta,
    amount: bigint,
    slippagePercent: number,
    usdIn: number | undefined,
    usdOut: number | undefined,
    botName: string,
    onShortage?: () => void,
    // its money is not in the wallet yet: worked out all the same (a proposal, a test), never sent
    probe = false,
  ): Promise<BotSwap> {
    if (chainId !== SOLANA_RELAY_ID) {
      const plan = await this.planSwap(chainId, tokenIn, tokenOut, amount, slippagePercent, usdIn, usdOut, onShortage, probe);
      return { amountIn: plan.amountIn, quoteOut: plan.quoteOut, lines: swapLines(plan), run: (progress, signed) => this.swap(plan, botName, progress, signed) };
    }
    const solana = this.solana();
    let plan: SolanaSwapPlan;
    try {
      plan = await (probe ? solana.probe(tokenIn.token, tokenOut.token, amount, slippagePercent) : solana.plan(tokenIn.token, tokenOut.token, amount, slippagePercent));
    } catch (error) {
      if (error instanceof SolanaShort) {
        onShortage?.();
        throw new BotSkip(error.message);
      }
      if (error instanceof SolanaSwapError && error.closed) throw new BotClosed(`${error.message} Der Bot holt es nach, sobald sie wieder handeln.`);
      throw error instanceof SolanaSwapError ? new BotError(error.message, silence(error)) : error;
    }
    const { transferFeeBps } = await solana.token(tokenOut.token);
    if (transferFeeBps && transferFeeBps > MAX_TRANSFER_FEE_BPS) {
      throw new BotError(`${tokenOut.symbol} behält ${percentText(transferFeeBps / 100)} von jeder Bewegung: Über ${percentText(MAX_TRANSFER_FEE_BPS / 100)} kauft der Bot nicht.`);
    }
    const best = plan.quotes[0]!;
    // (a trader's offer brings the market's value of both sides: a token without a pool has only an old price)
    const got = shownAmount(best.outAmount, tokenOut);
    this.checkLoss(shownAmount(amount, tokenIn), got, slippagePercent, best.usd ? best.usd.in / shownAmount(amount, tokenIn) : usdIn, best.usd ? best.usd.out / got : usdOut);
    if (!best.usd && (usdIn === undefined || usdOut === undefined)) this.checkImpact(...solanaImpact(plan), slippagePercent);
    return {
      amountIn: amount,
      quoteOut: best.outAmount,
      lines: [
        `${amountOf(amount, tokenIn)} ${tokenIn.symbol} auf Solana tauschen`,
        `Du bekommst etwa ${amountOf(best.outAmount, tokenOut)} ${tokenOut.symbol}, mindestens ${amountOf(best.minOut, tokenOut)}`,
        `Über ${SOURCE_NAMES[best.source]}${best.route ? ` (${best.route})` : ''}`,
      ],
      run: async (progress, signed) => {
        const result = await solana.swap(plan, progress, (sent) => signed({ ...sent, amountIn: amount }));
        const text = `${amountOf(amount, tokenIn)} ${tokenIn.symbol} → ${amountOf(result.received, tokenOut)} ${tokenOut.symbol} (${result.way})`;
        this.hooks.history.add({ at: Date.now(), chainId: SOLANA_RELAY_ID, kind: 'swap', title: text, detail: `${botName} · ${result.way}`, hash: result.signature, status: 'ok' });
        return { text, hash: result.signature, received: result.received };
      },
    };
  }

  /**
   * What a buy would cost now, whatever the wallet holds (for the form); throws with a sentence where there is no way.
   * `limitUsd`: the bot buys for at most this much at once.
   */
  probeBuy(chainId: string, tokenIn: BotToken, tokenOut: BotToken, amount: string, slippagePercent: number, limitUsd = 0): Promise<BuyProbe> {
    return this.patient(() => this.probeOnce(chainId, tokenIn, tokenOut, amount, slippagePercent, limitUsd));
  }

  /** `amount`: as people type it, or in the token's units. */
  private async probeOnce(chainId: string, tokenIn: BotToken, tokenOut: BotToken, amount: string | bigint, slippagePercent: number, limitUsd: number): Promise<BuyProbe> {
    const [inMeta, outMeta, usdIn, usdOut] = await Promise.all([this.meta(chainId, tokenIn), this.meta(chainId, tokenOut), this.usd(chainId, tokenIn), this.usd(chainId, tokenOut)]);
    const whole = typeof amount === 'bigint' ? amount : rawAmount(amount, inMeta);
    const wholeUsd = usdIn !== undefined ? shownAmount(whole, inMeta) * usdIn : undefined;
    const capped = limitUsd > 0 && wholeUsd !== undefined && wholeUsd > limitUsd;
    const raw = capped ? (whole * BigInt(Math.floor((limitUsd / wholeUsd) * 1e9))) / 1_000_000_000n : whole;
    const paidUsd = capped ? limitUsd : wholeUsd;
    const known = async (out: number, market?: { in: number; out: number }) => ({
      doubtful: !market && (await this.priceDoubt(chainId, tokenOut, paidUsd, usdOut !== undefined ? out * usdOut : undefined)),
      paid: shownAmount(raw, inMeta),
      symbolIn: inMeta.symbol,
      capped,
      out,
      symbolOut: outMeta.symbol,
      ...(market ? { paidUsd: market.in, gotUsd: market.out } : paidUsd !== undefined && usdOut !== undefined ? { paidUsd, gotUsd: out * usdOut } : {}),
      maxLossPercent: maxLossPercent(slippagePercent),
    });
    if (chainId === SOLANA_RELAY_ID) {
      const [plan, { transferFeeBps }] = await Promise.all([this.solana().probe(tokenIn, tokenOut, raw, slippagePercent), this.solana().token(tokenOut)]);
      const best = plan.quotes[0]!;
      const [bySize, unmeasured] = best.usd || (usdIn !== undefined && usdOut !== undefined) ? [] : solanaImpact(plan);
      const impact = { ...(bySize !== undefined ? { impact: bySize } : {}), ...(unmeasured ? { unmeasured } : {}) };
      return { ...(await known(shownAmount(best.outAmount, outMeta), best.usd)), ...impact, gasTooHigh: false, way: `${SOURCE_NAMES[best.source]}${best.route ? ` (${best.route})` : ''}`, ...(transferFeeBps ? { transferFeeBps } : {}), note: 'Dazu kommt auf Solana weniger als 1 Cent Gebühr, beim ersten Kauf eines Tokens einmal etwa 0,002 SOL Pfand für sein Konto.' };
    }
    const plan = await this.hooks.trader.prepareSwap({
      chainId,
      tokenIn: tokenIn === NATIVE ? undefined : tokenIn,
      tokenOut: tokenOut === NATIVE ? undefined : tokenOut,
      amount: formatUnits(raw, inMeta.decimals),
      slippagePercent,
      probe: true,
    });
    const usualGas = paidUsd !== undefined ? await this.gasUsd(chainId, SWAP_GAS).catch(() => undefined) : undefined;
    const gasUsd = plan.quotes.find((quote) => quote.chosen)?.gasUsd;
    return {
      ...(await known(shownAmount(plan.quoteOut, outMeta))),
      ...(gasUsd !== undefined ? { gasUsd } : {}),
      gasTooHigh: usualGas !== undefined && paidUsd !== undefined && usualGas > paidUsd * MAX_GAS_SHARE,
      way: plan.wayLabel,
      ...(plan.impact !== undefined ? { impact: plan.impact } : {}),
      ...(plan.unmeasured ? { unmeasured: plan.unmeasured } : {}),
      ...(plan.hook ? { hook: plan.hook } : {}),
    };
  }

  /** A buy seems to bring clearly more than it costs: the price is wrong. Not so with a main token: there one pool is better. */
  private async priceDoubt(chainId: string, tokenOut: BotToken, paidUsd: number | undefined, gotUsd: number | undefined): Promise<boolean> {
    if (paidUsd === undefined || gotUsd === undefined || !(gotUsd > paidUsd * (1 + PRICE_DOUBT_PERCENT / 100)) || tokenOut === NATIVE) return false;
    if (chainId === SOLANA_RELAY_ID) return true;
    const oracle = await this.hooks.wallet.oracle(chainId).catch(() => undefined);
    return !oracle?.isMain?.(tokenOut);
  }

  /** Works out a swap; refuses one that loses clearly more value than the slippage allows. */
  private async planSwap(
    chainId: string,
    tokenIn: TokenMeta,
    tokenOut: TokenMeta,
    amount: bigint,
    slippagePercent: number,
    usdIn: number | undefined,
    usdOut: number | undefined,
    onShortage?: () => void,
    probe = false,
  ): Promise<SwapPlan> {
    let plan: SwapPlan;
    try {
      plan = await this.hooks.trader.prepareSwap({
        chainId,
        tokenIn: tokenIn.token === NATIVE ? undefined : tokenIn.token,
        tokenOut: tokenOut.token === NATIVE ? undefined : tokenOut.token,
        amount: formatUnits(amount, tokenIn.decimals),
        slippagePercent,
        ...(probe ? { probe } : {}),
      });
    } catch (error) {
      // too little in the wallet (or for gas) is a state of the wallet, not a failure of the bot
      if (error instanceof TradeError && /^(So viel|Zu wenig)/.test(error.message)) {
        onShortage?.();
        throw new BotSkip(error.message);
      }
      throw error instanceof TradeError ? new BotError(error.message, silence(error)) : error;
    }
    this.checkLoss(toNumber(plan.amountIn, plan.tokenIn.decimals), toNumber(plan.quoteOut, plan.tokenOut.decimals), slippagePercent, usdIn, usdOut);
    this.checkImpact(plan.impact, plan.unmeasured, slippagePercent);
    return plan;
  }

  /**
   * Where a price is missing: refuses a swap that is too large for its pools (the share it brings less than a small
   * one), and one nobody could measure: a number that is missing must not switch the check off.
   */
  private checkImpact(impact: number | undefined, unmeasured: SwapPlan['unmeasured'], slippagePercent: number): void {
    if (unmeasured === 'silent') throw new BotNoAnswer('Für einen der Token fehlt der Kurs, und was der Tausch kostet, ließ sich gerade nicht nachrechnen (keine Antwort). Der Bot tauscht so nicht.');
    if (unmeasured) throw new BotError('Für einen der Token fehlt der Kurs, und was der Tausch kostet, lässt sich nicht nachrechnen. Der Bot tauscht so nicht.');
    const maxLoss = maxLossPercent(slippagePercent);
    if (impact === undefined || impact * 100 <= maxLoss) return;
    throw new BotError(
      `Der Tausch brächte ${percentText(Math.round(impact * 1000) / 10)} weniger, als es für einen kleinen Betrag gäbe (erlaubt sind ${percentText(maxLoss)}). Der Bot tauscht nicht.`,
    );
  }

  /**
   * Refuses a transfer over Relay that loses clearly more value than the slippage allows: by the app's prices, else by
   * Relay's own. It is always the same asset on two chains, so one price does for both, and without any the amounts
   * themselves are compared. Relay's fee has a fixed part: a dollar more is allowed.
   */
  private checkBridge(plan: BridgePlan, slippagePercent: number, usdIn: number | undefined, usdOut: number | undefined): void {
    const { quote, input } = plan;
    const amountIn = toNumber(quote.amountIn, input.from.decimals);
    const amountOut = toNumber(quote.amountOut, input.to.decimals);
    const both = usdIn !== undefined && usdOut !== undefined;
    const relays = quote.usdIn !== undefined && quote.usdIn > 0 && quote.usdOut !== undefined;
    const one = usdIn ?? usdOut;
    const [valueIn, valueOut] = both ? [amountIn * usdIn, amountOut * usdOut] : relays ? [quote.usdIn!, quote.usdOut!] : [amountIn * (one ?? 1), amountOut * (one ?? 1)];
    const inDollars = both || relays || one !== undefined;
    const maxLoss = maxLossPercent(slippagePercent);
    if (valueOut >= valueIn * (1 - maxLoss / 100) - (inDollars ? BRIDGE_FEE_ROOM_USD : 0)) return;
    const values = inDollars ? `${dollarText(valueIn)} → ${dollarText(valueOut)}` : `${amountLabelOf(amountIn)} → ${amountLabelOf(amountOut)} ${input.to.symbol}`;
    throw new BotError(`Die Bridge brächte ${percentText(Math.round((1 - valueOut / valueIn) * 1000) / 10)} weniger Wert (${values}; erlaubt sind ${percentText(maxLoss)}${inDollars ? ` und ${dollarText(BRIDGE_FEE_ROOM_USD)}` : ''}). Der Bot schickt so nichts.`);
  }

  /** Refuses a swap that loses clearly more value than the slippage allows (whole tokens, dollars per token). */
  private checkLoss(amountIn: number, amountOut: number, slippagePercent: number, usdIn: number | undefined, usdOut: number | undefined): void {
    if (usdIn === undefined || usdOut === undefined) return;
    const valueIn = amountIn * usdIn;
    const valueOut = amountOut * usdOut;
    const maxLoss = maxLossPercent(slippagePercent);
    if (valueIn > 0 && valueOut < valueIn * (1 - maxLoss / 100)) {
      throw new BotError(
        `Der Tausch brächte ${percentText((1 - valueOut / valueIn) * 100)} weniger Wert (${dollarText(valueIn)} → ${dollarText(valueOut)}; erlaubt sind ${percentText(maxLoss)}). Der Bot tauscht nicht.`,
      );
    }
  }

  /** Sends a swap and writes it into the wallet's history. `keep`: its transactions, before each goes out. */
  private async swap(plan: SwapPlan, botName: string, progress: Progress, keep?: KeepSigned): Promise<{ text: string; hash: string; received: bigint }> {
    // (from now on: no hash kept means that no swap went out)
    keep?.({ plan });
    const result = await this.hooks.trader.swap(plan, progress, {
      signed: (hash, step, nonce) =>
        keep?.({
          plan,
          change: (hashes) => {
            hashes[step].push(hash);
            hashes.nonce = nonce;
          },
        }),
      refused: (hash, step) => keep?.({ plan, change: (hashes) => void (hashes[step] = hashes[step].filter((each) => each !== hash)) }),
    });
    const title = `${formatAmount(plan.amountIn, plan.tokenIn.decimals)} ${plan.symbolIn} → ${formatAmount(result.received, plan.tokenOut.decimals)} ${plan.symbolOut} (${plan.wayLabel})`;
    this.hooks.history.add({ at: Date.now(), chainId: plan.chainId, kind: 'swap', title, detail: `${botName} · ${plan.wayLabel}`, hash: result.swapHash, status: 'ok' });
    const text = result.note ? `${title}. ${result.note}` : title;
    return { text, hash: result.swapHash, received: result.received };
  }

  /** Throws a skip while the gas of a swap would cost more than `share` of its value. */
  private async weighGas(chainId: string, valueUsd: number | undefined, share: number, onSkip?: () => void): Promise<void> {
    // a swap on Solana costs a few cents at most
    if (valueUsd === undefined || !(valueUsd > 0) || chainId === SOLANA_RELAY_ID) return;
    const gas = await this.gasToWeigh(chainId, SWAP_GAS);
    if (gas === undefined || gas <= valueUsd * share) return;
    onSkip?.();
    throw new BotSkip(`Das Gas (≈ ${dollarText(gas)}) wäre ${percentText((gas / valueUsd) * 100)} des Betrags von ${dollarText(valueUsd)}: ausgelassen.`);
  }

  /** Base fee above the chain's gas limit (Optionen → Netzwerke): the text, else undefined. */
  private async gasCapProblem(chainId: string): Promise<string | undefined> {
    if (chainId === SOLANA_RELAY_ID) return undefined;
    const max = maxGasOf(this.hooks.settings, chainId);
    if (!(max > 0)) return undefined;
    const block = await this.hooks.wallet.provider(chainId).getBlock('latest');
    const baseFee = block?.baseFeePerGas ?? 0n;
    if (baseFee <= parseUnits(max.toFixed(9), 'gwei')) return undefined;
    return `Gas gerade zu teuer auf ${chainLabel(chainId)} (${Number(formatUnits(baseFee, 'gwei')).toLocaleString('de-DE', { maximumSignificantDigits: 3 })} gwei, Grenze ${max} gwei).`;
  }

  /**
   * Dollars a transaction of `units` gas costs on the chain now (half the highest fee, as usually paid). `priced`: the
   * token whose price stands for the gas coin's (the test chain's WETH, whose gas coin has no price of its own).
   */
  async gasUsd(chainId: string, units: bigint, priced: BotToken = NATIVE): Promise<number | undefined> {
    const provider = this.hooks.wallet.provider(chainId);
    const [{ tip, maxFee }, price] = await Promise.all([this.hooks.wallet.fees(provider), this.usd(chainId, priced)]);
    const perGas = maxFee > tip ? (maxFee - tip) / 2n + tip : maxFee;
    return price === undefined ? undefined : toNumber(units * perGas, 18) * price;
  }

  /**
   * The amount cut to what is left of the limits today; undefined when only a stub is left (below a dollar or 1 % of
   * an action's limit: the 0,1 % a cut leaves below the day's limit). Before 1.53.0 such a stub cut an order to less
   * than a dollar, and the order ended as if the wallet were empty.
   */
  private cutToRoom(bot: BotSettings, state: BotState, amount: bigint, decimals: number, price: number, now: number): bigint | undefined {
    return this.cutTo(bot, roomUsd(bot, state, now), amount, decimals, price);
  }

  /** Cut to the limit of an action only (what protects never waits for the limit of the day). */
  private cutToAction(bot: BotSettings, amount: bigint, decimals: number, price: number): bigint | undefined {
    return this.cutTo(bot, bot.maxTradeUsd, amount, decimals, price);
  }

  private cutTo(bot: BotSettings, room: number, amount: bigint, decimals: number, price: number): bigint | undefined {
    const value = toNumber(amount, decimals) * price;
    if (value <= room) return amount;
    if (room < Math.max(MIN_ACTION_USD, bot.maxTradeUsd * ROOM_STUB_SHARE) || !(price > 0)) return undefined;
    // a little below the room: the value at the time of sending may differ by a rounding
    const cut = toUnits((room * 0.999) / price, decimals);
    return cut > 0n && toNumber(cut, decimals) * price >= MIN_ACTION_USD ? cut : undefined;
  }

  // ---------------------------------------------------------------- wallet, prices, tokens

  /**
   * What a bot may use of a token: the balance minus what the position bots keep in the wallet for their positions,
   * what the trading bots keep for themselves (the learning traders' free budget, the coins they bought, the portfolio
   * traders' free money in stablecoins) and for the gas coin minus the gas of the next transactions. `self`: the bot
   * that asks (its own share is its to use).
   */
  private async spendable(chainId: string, meta: TokenMeta, self?: string): Promise<bigint> {
    if (chainId === SOLANA_RELAY_ID) return this.solana().free(meta.token);
    const kept = this.traderReserved(chainId, meta, self);
    if (meta.token === NATIVE) {
      const provider = this.hooks.wallet.provider(chainId);
      const [balance, { maxFee }] = await Promise.all([this.balance(chainId, NATIVE), this.hooks.wallet.fees(provider)]);
      const reserve = NATIVE_RESERVE_TXS * SWAP_GAS * maxFee + kept;
      return balance > reserve ? balance - reserve : 0n;
    }
    const [balance, portfolios] = await Promise.all([this.balance(chainId, meta.token), this.portfolioReserved(chainId, meta, self)]);
    const reserved = (this.engine().positionTokensOn(chainId).get(meta.token.toLowerCase()) ?? 0n) + kept + portfolios;
    return balance > reserved ? balance - reserved : 0n;
  }

  /** Portfolio traders with real money whose free money lies (partly) in the wallet. */
  private walletPortfolios(): PortfolioBot[] {
    return this.list().filter((bot): bot is PortfolioBot => {
      // the perps trader's money lies on HyperCore, not in the wallet's stablecoins
      if (bot.kind !== 'portfolio' || !bot.enabled || bot.mode === 'test' || bot.venue === 'perps') return false;
      const book = this.state(bot.id).portfolio;
      return Boolean(book && !book.paper);
    });
  }

  /** What the portfolio traders (but `self`) keep of a stablecoin on the chain as their free money. */
  private async portfolioReserved(chainId: string, meta: TokenMeta, self?: string): Promise<bigint> {
    if (meta.token === NATIVE || !meta.address) return 0n;
    if (!this.walletPortfolios().some((bot) => bot.id !== self && bot.chains.includes(chainId))) return 0n;
    const oracle = await this.hooks.wallet.oracle(chainId).catch(() => undefined);
    if (!oracle?.isStable(meta.address)) return 0n;
    const key = spotKey(chainId, meta.address);
    let kept = 0n;
    for (const [id, reserve] of await this.portfolioReserve()) if (id !== self) kept += reserve.parts.get(key)?.amount ?? 0n;
    return kept;
  }

  /** What a portfolio trader keeps for itself of a stablecoin (its free money there). */
  private async ownReserve(id: string, chainId: string, token: string): Promise<bigint> {
    return (await this.portfolioReserve()).get(id)?.parts.get(spotKey(chainId, token))?.amount ?? 0n;
  }

  /** The portfolio traders' free money in the wallet, worked out once a pass (and again after each transaction). */
  private portfolioReserve(): Promise<Map<string, BotReserve>> {
    if (!this.reserve) {
      const reserve = this.workOutReserve();
      // a chain that did not answer: no guess, the next ask reads again
      reserve.catch(() => {
        if (this.reserve === reserve) this.reserve = undefined;
      });
      this.reserve = reserve;
    }
    return this.reserve;
  }

  /**
   * Each portfolio trader's free money (its budget outside coins and outside its vault) is a number of dollars, not a
   * token. It keeps them first where it brought or got money itself (`spots`), then in its source (`bot.source`);
   * without a source in the stablecoins of its chains, the largest first (where it buys first). All after what the
   * position bots, the learning traders and the portfolio traders before it keep. Per bot: chain:token → amount.
   */
  private async workOutReserve(): Promise<Map<string, BotReserve>> {
    const turn = this.reserveTurn;
    const result = new Map<string, BotReserve>();
    const known = knownChainIds(this.hooks.settings);
    const left = new Map<string, ReservePart>();
    const loaded = new Set<string>();
    for (const bot of this.walletPortfolios()) {
      const state = this.state(bot.id);
      const book = state.portfolio!;
      const parked = book.cash && !book.cash.paper ? (book.cash.inUsd ?? 0) : 0;
      const wantedUsd = Math.max(0, portfolioCapital(bot, state).free - parked);
      let usd = wantedUsd;
      const chains = bot.chains.filter((chainId) => known.includes(chainId));
      await Promise.all(
        chains
          .filter((chainId) => !loaded.has(chainId))
          .map(async (chainId) => {
            loaded.add(chainId);
            const positions = this.engine().positionTokensOn(chainId);
            for (const meta of await this.stableMetas(chainId)) {
              const balance = await this.balance(chainId, meta.token);
              const taken = (positions.get(meta.token.toLowerCase()) ?? 0n) + this.traderReserved(chainId, meta);
              left.set(spotKey(chainId, meta.address!), { chainId, meta, amount: balance > taken ? balance - taken : 0n });
            }
          }),
      );
      const parts = new Map<string, ReservePart>();
      const take = (key: string, dollars: number): void => {
        const entry = left.get(key);
        if (!entry || !(dollars > 0) || entry.amount <= 0n || !chains.includes(entry.chainId)) return;
        const wanted = toUnits(dollars, entry.meta.decimals);
        const amount = wanted < entry.amount ? wanted : entry.amount;
        if (amount <= 0n) return;
        parts.set(key, { chainId: entry.chainId, meta: entry.meta, amount: (parts.get(key)?.amount ?? 0n) + amount });
        entry.amount -= amount;
        usd -= toNumber(amount, entry.meta.decimals);
      };
      for (const [key, dollars] of Object.entries(book.spots ?? {})) take(key, Math.min(dollars, usd));
      if (bot.source) take(spotKey(bot.source.chainId, bot.source.token), usd);
      else {
        const options = [...left.entries()]
          .filter(([, entry]) => chains.includes(entry.chainId) && entry.amount > 0n)
          .sort(([, a], [, b]) => toNumber(b.amount, b.meta.decimals) - toNumber(a.amount, a.meta.decimals));
        for (const [key] of options) {
          if (!(usd > 0.005)) break;
          take(key, usd);
        }
      }
      result.set(bot.id, { parts, wantedUsd, missingUsd: usd > 0.01 ? usd : 0 });
    }
    // (money moved or a bot changed while it was worked out: shown, but worked out again soon)
    this.reserveShown = { at: this.reserveTurn === turn ? Date.now() : 0, data: result };
    return result;
  }

  /**
   * For the card: what lies in the wallet for a portfolio trader (its free money), as last worked out. Older than a
   * minute (or never worked out): it is worked out again in the background, and the page is drawn anew then.
   */
  portfolioWallet(id: string): PortfolioWalletView | undefined {
    this.refreshReserveShown();
    const shown = this.reserveShown;
    const reserve = shown?.data.get(id);
    if (!shown || !reserve) return undefined;
    return {
      at: shown.at,
      parts: [...reserve.parts.values()]
        .map((part) => ({ chainId: part.chainId, address: part.meta.address!, symbol: part.meta.symbol, amount: toNumber(part.amount, part.meta.decimals) }))
        // a rest of rounding is no money worth naming
        .filter((part) => part.amount >= 0.005)
        .sort((a, b) => b.amount - a.amount),
      wantedUsd: reserve.wantedUsd,
      missingUsd: reserve.missingUsd,
    };
  }

  /**
   * For the wallet's list: what of a token the bots keep for themselves (the portfolio traders' free money and coins,
   * the learning traders' budget and coins), with the names of the bots. Nothing for bots in the test mode or off.
   */
  walletReserved(chainId: string, address: string, decimals: number): { amount: bigint; bots: string[] } {
    this.refreshReserveShown();
    const token = address.toLowerCase();
    let amount = 0n;
    const bots = new Set<string>();
    for (const [id, reserve] of this.reserveShown?.data ?? []) {
      const part = reserve.parts.get(spotKey(chainId, token));
      if (!part || part.amount <= 0n) continue;
      amount += part.amount;
      const bot = this.find(id);
      if (bot) bots.add(BOT_KIND_NAMES[bot.kind]);
    }
    for (const bot of this.list()) {
      if (!bot.enabled || bot.mode === 'test') continue;
      const state = this.state(bot.id);
      let kept = 0n;
      if (bot.kind === 'trader' && bot.chainId === chainId) {
        if (bot.quote.toLowerCase() === token) kept += toUnits(traderCapital(bot, state).free, decimals);
        if (state.holding && bot.token.toLowerCase() === token) kept += BigInt(state.holding.amount);
      }
      if (bot.kind === 'portfolio' && state.portfolio && !state.portfolio.paper) {
        for (const holding of Object.values(state.portfolio.holdings)) if (holding.chainId === chainId && holding.token.toLowerCase() === token) kept += BigInt(holding.amount);
      }
      if (kept > 0n) {
        amount += kept;
        bots.add(BOT_KIND_NAMES[bot.kind]);
      }
    }
    return { amount, bots: [...bots] };
  }

  /** Works out the portfolio traders' free money again for the page, at most once a minute. */
  private refreshReserveShown(): void {
    if (this.reserveLoading || (this.reserveShown && Math.abs(Date.now() - this.reserveShown.at) < RESERVE_SHOWN_MS)) return;
    if (!this.walletPortfolios().length) {
      if (this.reserveShown?.data.size !== 0) this.reserveShown = { at: Date.now(), data: new Map() };
      return;
    }
    if (!this.engineOrUndefined()) return;
    // a chain that does not answer: not again with every drawing (each answer draws, and each drawing asks here)
    if (this.reserveFailedAt !== undefined && Math.abs(Date.now() - this.reserveFailedAt) < RESERVE_RETRY_MS) return;
    this.reserveLoading = true;
    // always anew, never `portfolioReserve()`: what a pass worked out holds for that pass, however old it is. That
    // answer came at once, was still too old for the page and was asked for again, without end: the app stood still.
    void this.workOutReserve()
      .then(
        () => (this.reserveFailedAt = undefined),
        () => (this.reserveFailedAt = Date.now()),
      )
      .finally(() => {
        this.reserveLoading = false;
        this.touch();
      });
  }

  /** Books money of a portfolio trader that went into a stablecoin other than its source (a sell, a bridge, out of the vault). */
  private creditSpot(bot: PortfolioBot, book: PortfolioBook, chainId: string, token: string | undefined, usd: number): void {
    if (!token || !(usd > 0)) return;
    const key = spotKey(chainId, token);
    if (bot.source && spotKey(bot.source.chainId, bot.source.token) === key) return;
    const spots = (book.spots ??= {});
    spots[key] = round2((spots[key] ?? 0) + usd);
  }

  /** Money of a portfolio trader that left a stablecoin (a buy, a bridge, into the vault): first what it had there. */
  private debitSpot(book: PortfolioBook, chainId: string, token: string | undefined, usd: number): void {
    if (!token || !book.spots) return;
    const key = spotKey(chainId, token);
    const had = book.spots[key];
    if (had === undefined) return;
    const rest = round2(had - usd);
    if (rest > 0.01) book.spots[key] = rest;
    else delete book.spots[key];
    if (!Object.keys(book.spots).length) book.spots = undefined;
  }

  /**
   * What the learning traders (but `self`) keep of a token for themselves: the free part of their budget in their
   * stablecoin (a dollar a token) and the tokens of their open trade. Only traders that trade with real money (on,
   * not in the test mode): other bots leave this alone.
   */
  private traderReserved(chainId: string, meta: TokenMeta, self?: string): bigint {
    let kept = 0n;
    const token = meta.token.toLowerCase();
    for (const bot of this.list()) {
      if (bot.kind !== 'trader' || bot.id === self || !bot.enabled || bot.mode === 'test' || bot.chainId !== chainId) continue;
      const state = this.state(bot.id);
      if (bot.quote.toLowerCase() === token) kept += toUnits(traderCapital(bot, state).free, meta.decimals);
      if (state.holding && bot.token.toLowerCase() === token) kept += BigInt(state.holding.amount);
    }
    // what a move of the pool switcher took out of the old position is for its new one (on another chain: what is still
    // to be sent on the old chain, what arrived on the new one)
    for (const bot of this.list()) {
      if (bot.kind !== 'switch' || bot.id === self) continue;
      const move = this.state(bot.id).move;
      if (move?.phase === 'bridge') {
        for (const item of move.bridges ?? []) {
          const waits = item.state === undefined || item.state === 'sending' || item.state === 'refund';
          if (waits && move.fromChainId === chainId && item.from.address.toLowerCase() === token) kept += BigInt(item.from.amount);
          if (item.state === 'arrived' && move.target.chainId === chainId && item.to.address.toLowerCase() === token) kept += BigInt(item.arrived ?? '0');
        }
        continue;
      }
      if (move?.phase !== 'create' || move.target.chainId !== chainId) continue;
      for (const paid of move.paid ?? []) if (paid.address.toLowerCase() === token) kept += BigInt(paid.amount);
    }
    // the coins the portfolio traders bought with real money are theirs to sell
    for (const bot of this.list()) {
      if (bot.kind !== 'portfolio' || bot.id === self || !bot.enabled) continue;
      const book = this.state(bot.id).portfolio;
      if (!book || book.paper) continue;
      for (const holding of Object.values(book.holdings)) if (holding.chainId === chainId && holding.token.toLowerCase() === token) kept += BigInt(holding.amount);
    }
    return kept;
  }

  private async balance(chainId: string, token: BotToken): Promise<bigint> {
    if (chainId === SOLANA_RELAY_ID) return this.solana().balance(token);
    const engine = this.engine();
    const provider = this.hooks.wallet.provider(chainId);
    // (what the user just sent away, or got, counts at once: a buy with money that is gone would fail)
    return engine
      .sendLock(chainId)
      .readNow(provider, async (blockTag) =>
        token === NATIVE ? provider.getBalance(engine.address, blockTag) : ((await new Contract(token, ERC20_ABI, provider).balanceOf(engine.address, { blockTag })) as bigint),
      );
  }

  private async meta(chainId: string, token: BotToken): Promise<TokenMeta> {
    if (chainId === SOLANA_RELAY_ID) {
      const { symbol, decimals, multiplier } = await this.solana().token(token);
      return { token, symbol, decimals, ...(multiplier !== 1 ? { multiplier } : {}) };
    }
    if (token === NATIVE) return { token, symbol: chainInfo(chainId)?.gasSymbol ?? 'ETH', decimals: 18 };
    const address = getAddress(token);
    const meta = await this.hooks.wallet.token(chainId, address);
    if (!meta) throw new BotError(`${address} ist auf ${chainLabel(chainId)} kein Token.`);
    // stablecoins and WETH are the oracle's anchors; a test chain has its own (on the app's chains only the known ones
    // count: a token that merely calls itself "USDC" is not worth a dollar)
    if (!knownTokens(chainId).length) (await this.hooks.wallet.oracle(chainId).catch(() => undefined))?.learn([{ address, ...meta }]);
    return { token: address, address, ...meta };
  }

  /** Dollar price of a token of the bot (the gas coin: its wrapped form). */
  private async usd(chainId: string, token: BotToken, maxAgeMs?: number): Promise<number | undefined> {
    // (without an answer of Jupiter it throws: the bot tries again soon, solanaStep)
    if (chainId === SOLANA_RELAY_ID) return this.solana().usd(token, maxAgeMs);
    if (token === NATIVE) {
      const weth = await this.gasWeth(chainId);
      return weth ? this.usdOfAddress(chainId, weth, maxAgeMs) : undefined;
    }
    return this.usdOfAddress(chainId, token, maxAgeMs);
  }

  private async gasWeth(chainId: string): Promise<string | undefined> {
    return (await this.hooks.wallet.oracle(chainId).catch(() => undefined))?.gasWethAddress;
  }

  private async usdOfAddress(chainId: string, address: string, maxAgeMs?: number): Promise<number | undefined> {
    const key = `${chainId}:${address.toLowerCase()}`;
    try {
      const oracle = await this.hooks.wallet.oracle(chainId);
      const usd = await oracle?.usd(getAddress(address), maxAgeMs);
      this.unpriced.set(key, usd === undefined ? oracle?.unanswered(address) : undefined);
      return usd;
    } catch (error) {
      this.unpriced.set(key, error);
      return undefined;
    }
  }

  /**
   * "Kein Kurs", just after `usd` had none. Where a node or the market kept silent about it, that is no connection and no
   * failure: a price order or the protection of a position must not switch itself off for it after five looks.
   */
  private async noPrice(chainId: string, token: BotToken, text: string): Promise<BotError> {
    const address = token === NATIVE ? await this.gasWeth(chainId) : token;
    return new BotError(text, silence(address && this.unpriced.get(`${chainId}:${address.toLowerCase()}`)));
  }

  /** The gas in dollars for a decision about money. Undefined where the gas coin has no price; throws where nobody told it. */
  private async gasToWeigh(chainId: string, units: bigint): Promise<number | undefined> {
    const gas = await this.gasUsd(chainId, units);
    if (gas !== undefined) return gas;
    const unknown = await this.noPrice(chainId, NATIVE, `Kein Kurs für ${chainInfo(chainId)?.gasSymbol ?? 'ETH'}: Was das Gas auf ${chainLabel(chainId)} kostet, lässt sich gerade nicht prüfen.`);
    if (isSilence(unknown)) throw unknown;
    return undefined;
  }

  /** Stablecoins the app knows on the chain (and the positions' and bots' tokens that are stablecoins). */
  private async stableMetas(chainId: string): Promise<TokenMeta[]> {
    if (chainId === SOLANA_RELAY_ID) return Promise.all((await this.solana().dollars()).map((mint) => this.meta(chainId, mint)));
    const oracle = await this.hooks.wallet.oracle(chainId).catch(() => undefined);
    if (!oracle) return [];
    const candidates = new Set<string>(knownTokens(chainId).map((address) => address.toLowerCase()));
    for (const token of this.engine().positionTokensOn(chainId).keys()) candidates.add(token);
    for (const bot of this.list()) for (const token of botTokens(bot)) if (token !== NATIVE && bot.chainId === chainId) candidates.add(token.toLowerCase());
    // a portfolio trader's source and where it brought money (stablecoins the price list may not name)
    for (const bot of this.list()) {
      if (bot.kind !== 'portfolio') continue;
      if (bot.source?.chainId === chainId) candidates.add(bot.source.token.toLowerCase());
      for (const key of Object.keys(this.state(bot.id).portfolio?.spots ?? {})) if (key.startsWith(`${chainId}:`)) candidates.add(key.slice(chainId.length + 1));
    }
    const metas = await Promise.all([...candidates].map((token) => this.meta(chainId, token).catch(() => undefined)));
    return metas.filter((meta): meta is TokenMeta => meta !== undefined && oracle.isStable(meta.address!));
  }

  /** The stablecoins of the chain with what a bot (`self`) may use of them. */
  private async stables(chainId: string, self?: string): Promise<(TokenMeta & { balance: bigint })[]> {
    return (await this.stableBalances(chainId, self)).list;
  }

  /** `silent`: why a balance did not come (it stands in the list as 0); none at all is an error, not an empty wallet. */
  private async stableBalances(chainId: string, self?: string): Promise<{ list: (TokenMeta & { balance: bigint })[]; silent?: unknown }> {
    const stables = await this.stableMetas(chainId);
    const reads = await Promise.allSettled(stables.map((meta) => this.spendable(chainId, meta, self)));
    const silent = (reads.find((read) => read.status === 'rejected') as PromiseRejectedResult | undefined)?.reason as unknown;
    if (reads.length && reads.every((read) => read.status === 'rejected')) throw silent;
    return { list: stables.map((meta, index) => ({ ...meta, balance: reads[index]!.status === 'fulfilled' ? (reads[index] as PromiseFulfilledResult<bigint>).value : 0n })), ...(silent === undefined ? {} : { silent }) };
  }

  /** The stablecoin with the most in the wallet, if it has at least `usd` dollars. */
  private async richestStable(chainId: string, usd: number): Promise<(TokenMeta & { balance: bigint }) | undefined> {
    const { list, silent } = await this.stableBalances(chainId);
    const best = list.sort((a, b) => toNumber(b.balance, b.decimals) - toNumber(a.balance, a.decimals))[0];
    if (best && toNumber(best.balance, best.decimals) >= usd) return best;
    // (the one that did not answer may have it)
    if (silent !== undefined) throw silent;
    return undefined;
  }

  /** The stablecoin rewards are swapped into: USDC where the app knows it, else the first known one. */
  private async mainStable(chainId: string): Promise<TokenMeta | undefined> {
    const stables = await this.stableMetas(chainId);
    return stables.find((stable) => /^USDC$/i.test(stable.symbol)) ?? stables[0];
  }

  /** The bots only ever act for the bot's account: their wallet is the one of its engine. */
  private engine(): Engine {
    return this.hooks.wallet.requireEngine() as Engine;
  }

  private engineOrUndefined(): Engine | undefined {
    try {
      return this.engine();
    } catch {
      return undefined;
    }
  }

  // ---------------------------------------------------------------- telling and failing

  /** A look that threw: one more of the five failures, or none where nobody answered (then it looks again soon). */
  private async wentWrong(bot: BotSettings, state: BotState, error: unknown, now: number): Promise<void> {
    if (await this.noConnection(bot, error)) return this.offline(bot, state, error, now);
    this.online(bot, state);
    this.failed(bot, state, error, now);
  }

  private failed(bot: BotSettings, state: BotState, error: unknown, now: number): void {
    const text = errorText(error);
    state.failures++;
    state.lastError = text;
    lookAgainAt(bot, state, now + backoffMs(state.failures));
    const last = state.history[0];
    if (!(last && !last.ok && last.text === `Fehler: ${text}`)) recordAction(state, { at: now, test: bot.mode === 'test', ok: false, text: `Fehler: ${text}` });
    this.log(bot, 'warnung', `${text} (Fehler ${state.failures} von ${MAX_FAILURES}, nächster Versuch ${whenText(state.retryAt!, now)})`);
    if (state.failures >= MAX_FAILURES) {
      bot.enabled = false;
      state.retryAt = undefined;
      this.hooks.saveSettings();
      this.tell(bot, `Nach ${MAX_FAILURES} Fehlern in Folge ausgeschaltet: ${text}`);
    }
  }

  /**
   * True if the look failed because the network gave no answer: the error says so, or the bot's chain does not answer
   * either (a missing price or reply of a phone without network). Refusals and reverts are real failures.
   */
  private async noConnection(bot: BotSettings, error: unknown): Promise<boolean> {
    if (error instanceof BotSettingsError || error instanceof CoreRefusal) return false;
    if (error instanceof BotNoAnswer || isNoAnswer(error) || isSilentService(error)) return true;
    if (bot.chainId === SOLANA_RELAY_ID && this.hooks.solanaWallet) return !(await this.hooks.solanaWallet.reachable());
    const known = knownChainIds(this.hooks.settings);
    const chainId = known.includes(bot.chainId) ? bot.chainId : known[0];
    if (!chainId) return false;
    try {
      const answer = this.hooks.wallet.provider(chainId).send('eth_blockNumber', []);
      answer.catch(() => undefined);
      await Promise.race([answer, sleep(15_000).then(() => Promise.reject(new Error('timeout')))]);
      return false;
    } catch {
      return true;
    }
  }

  /** A look without an answer of the network: no failure, the bot tries again in a few minutes. */
  private offline(bot: BotSettings, state: BotState, error: unknown, now: number): void {
    const text = errorText(error);
    state.offlineSince ??= now;
    state.offlineTries = (state.offlineTries ?? 0) + 1;
    // (a real failure before keeps its own text: "Fehler 2 von 5" must not name the silent service)
    if (state.failures === 0) state.lastError = text;
    lookAgainAt(bot, state, now + OFFLINE_RETRY_MS[Math.min(state.offlineTries, OFFLINE_RETRY_MS.length) - 1]!);
    const next = `Nächster Versuch ${whenText(state.retryAt!, now)}.`;
    state.note = `Keine Verbindung (seit ${pointText(state.offlineSince, now)}): ${text} ${next}`;
    if (state.offlineTries === 1) this.log(bot, 'info', `keine Antwort aus dem Netz: ${text} ${next}`);
    if (now - state.offlineSince >= OFFLINE_TELL_MS && !state.offlineTold) {
      state.offlineTold = true;
      this.tell(bot, `Seit ${pointText(state.offlineSince, now)} keine Verbindung: Der Bot kann gerade nichts prüfen und versucht es alle paar Minuten wieder. Letzte Meldung: ${text}`);
    }
  }

  /** The network answers again after looks without an answer. */
  private online(bot: BotSettings, state: BotState): void {
    if (state.offlineSince === undefined) return;
    if (state.offlineTold) this.tell(bot, 'Verbindung wieder da: Der Bot prüft wieder wie gewohnt.');
    else this.log(bot, 'info', 'Verbindung wieder da.');
    state.offlineSince = undefined;
    state.offlineTries = undefined;
    state.offlineTold = undefined;
    if (state.failures === 0) state.lastError = undefined;
  }

  /** A proposal was dropped or not answered: the bot waits for its next turn. */
  private missed(bot: BotSettings, state: BotState, now: number): void {
    switch (bot.kind) {
      case 'dca':
      case 'harvest':
        // a proposal of "Jetzt prüfen" before the planned turn leaves that turn as it is
        if (state.nextAt === undefined || state.nextAt <= now) state.nextAt = nextSchedule(state.nextAt ?? now, bot.everyHours, now);
        break;
      case 'order':
        // nothing of it was sent yet: it starts over (the condition must hold twice again, the amount anew)
        if (state.orderLeft !== undefined && state.orderLeft === state.orderTotal) {
          state.orderLeft = undefined;
          state.orderTotal = undefined;
        }
        state.armedAt = undefined;
        state.retryAt = now + 3_600_000;
        break;
      case 'gas':
        state.nextAt = now + 6 * GAS_CHECK_MS;
        break;
      case 'yield':
        state.nextAt = now + YIELD_CHECK_MS;
        break;
      case 'guard':
        // dropped: the position is managed as before, the protection looks again in an hour
        state.armedAt = undefined;
        state.retryAt = now + 3_600_000;
        if (bot.chainId === SOLANA_RELAY_ID) this.hooks.solana?.holdRebalance(bot.slotId, undefined);
        else this.engineOrUndefined()?.holdRebalance(bot.slotId, undefined);
        break;
      case 'switch':
        // dropped: proposed again after a day if the other pool stays better
        state.betterSince = now;
        break;
      case 'portfolio':
      case 'carry':
        // the rule still wants it: proposed again in a while
        state.retryAt = now + 15 * 60_000;
        break;
      case 'trader':
        // a buy waits for no one (its signal passed); a sell is proposed again in a while
        if (state.trade?.action === 'enter') state.trade = undefined;
        else if (state.trade) state.retryAt = now + 15 * 60_000;
        break;
    }
  }

  private limitReached(bot: BotSettings, state: BotState, text: string, now: number): void {
    state.note = text;
    // looks again in a while (a new day starts the limits anew), not at every pass
    state.retryAt = Math.max(state.retryAt ?? 0, now + 30 * 60_000);
    const day = dayKey(now);
    if (state.limitToldDay === day) return;
    state.limitToldDay = day;
    this.tell(bot, text);
  }

  /** Tells something once a day (a bot that waits for the same reason does not repeat it at every check). */
  private tellOnce(bot: BotSettings, state: BotState, text: string, now: number): void {
    const key = `${dayKey(now)}|${text}`;
    if (state.told === key) return;
    state.told = key;
    this.tell(bot, text);
  }

  /** A message on the phone and in the protocol. */
  private tell(bot: BotSettings, text: string): void {
    this.log(bot, 'meldung', text);
    this.hooks.notify(`${BOT_KIND_NAMES[bot.kind]} · ${chainLabel(bot.chainId)}`, text);
  }

  private log(bot: BotSettings, level: 'info' | 'warnung' | 'meldung', text: string): void {
    this.hooks.log.push(level, undefined, `Bot ${BOT_KIND_NAMES[bot.kind]}: ${text}`);
  }

  private saveState(id: string, state: BotState): void {
    this.noteProven(id, state);
    if (!this.find(id)) return; // deleted meanwhile
    this.hooks.storage.set(botStateKey(id), JSON.stringify(state));
    const shown = JSON.stringify(state, stateShown);
    if (this.shownStates.get(id) === shown) return;
    this.shownStates.set(id, shown);
    this.version++;
  }

  /** A bot or its budget changed: the money kept for the portfolio traders is worked out again. */
  private forgetReserve(): void {
    this.reserve = undefined;
    this.reserveShown = undefined;
    this.reserveFailedAt = undefined;
    this.reserveTurn++;
  }

  /** Each bot's state as its page showed it last (`stateShown`). */
  private readonly shownStates = new Map<string, string>();

  private touch(): void {
    this.version++;
    this.hooks.changed();
  }
}

// ------------------------------------------------------------------ helpers

/** A bot's state as its page shows it: times to the minute, numbers as they are read, not when it looked last. */
function stateShown(key: string, value: unknown): unknown {
  if (key === 'lastCheckAt') return undefined;
  if (typeof value === 'number' && /(?:^a|A)t$/.test(key)) return Math.floor(value / 60_000);
  return asShown(key, value);
}

/** "HTTP 429": the service answers, but wants a pause (Jupiter without a key: about 60 requests a minute). */
export function isBusyAnswer(error: unknown): boolean {
  return /HTTP 429|zu viele Anfragen|too many requests|rate limit/i.test(errorText(error));
}

/** The tokens a bot works with (for the stablecoins the gas guard may pay with, and the wallet's list). */
export function botTokens(bot: BotSettings): BotToken[] {
  switch (bot.kind) {
    case 'dca':
      return bot.basket ? [bot.tokenIn, ...bot.basket.map((part) => part.token)] : [bot.tokenIn, bot.tokenOut];
    case 'order':
      return [bot.token, bot.quote];
    case 'yield':
      return [bot.token];
    case 'trader':
      return [bot.token, bot.quote];
    default:
      return [];
  }
}

/** The APY the yield bot compares: steady over 30 days, with or without the rewards paid in other tokens. */
export function countedApy(vault: FinderVault, withRewards: boolean): number {
  const steady = vaultSteadyApy(vault);
  return withRewards ? steady : Math.min(vault.apyBase ?? vault.apy, steady);
}

/** The learner's options of a bot: its candles, the costs of a swap and its limit for the fall of its book. */
function traderOptions(bot: TraderBot, now: number): StepOptions {
  return { timeframe: bot.timeframe, costs: { perSide: TRADER_COST_PER_SIDE }, maxDrawdown: bot.maxDrawdownPercent / 100, now };
}

/** Storage key of a market's candles (other market or length: the stored candles do not count). */
function candleKey(bot: TraderBot, market: TraderMarket): string {
  return `${market.source}:${market.id}:${bot.timeframe}`;
}

/** What the learning trader does now, for its card. */
export function traderNote(learner: LearnerState, decision: Decision | undefined, price: number, symbol: string, now: number): string {
  const level = LEVELS[learner.level]!.name;
  const halted = learner.halted ? ' · echtes Geld gestoppt' : '';
  const position = learner.position;
  if (position) {
    return (
      `${level}${halted} · hält ${symbol} (${position.live ? 'echtes Geld' : 'Papier'}) seit ${pointText(position.entryAt, now)}: ` +
      `Kauf ${priceUsdText(position.entry)}, jetzt ${priceUsdText(price)} (${signedPercent(price / position.entry - 1)}), Stopp ${priceUsdText(position.stop)}` +
      `${position.target > 0 ? `, Ziel ${priceUsdText(position.target)}` : ''}.`
    );
  }
  if (learner.cycle) return `${level}${halted} · ${learner.cycle.why ?? 'Wartet auf den nächsten Tagesschluss.'}`;
  if (decision?.action === 'none' && decision.why !== 'Keine neue Kerze.') return `${level}${halted} · ${decision.why}`;
  const champion = learner.summary?.champion;
  return `${level}${halted} · ${champion ? `Wartet auf ein Signal von ${champion.name}.` : 'Kein Einstieg hat nach Kosten einen belastbaren Vorteil. Der Bot wartet und lernt weiter.'}`;
}

/** At most `max` points, spread evenly; the newest stays. */
export function thinCurve<T>(points: T[], max: number): T[] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  const out: T[] = [];
  for (let i = 0; i < max - 1; i++) out.push(points[Math.round(i * step)]!);
  out.push(points[points.length - 1]!);
  return out;
}

/** An entry of the history that does not count for the limits (paper trades, the learner's notes, a new budget). */
function note(state: BotState, action: BotAction): void {
  state.history.unshift(action);
  if (state.history.length > MAX_HISTORY) state.history.length = MAX_HISTORY;
}

/** "+2,8 %", "−1,25 %" (a share: 0,028). */
export function signedPercent(share: number): string {
  return signed(share, percentText(Math.abs(share) * 100));
}

function signedDollars(value: number): string {
  return signed(value, dollarText(Math.abs(value)));
}

function dateText(at: number): string {
  return new Date(at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

function round8(value: number): number {
  return Number.isFinite(value) ? Number(value.toPrecision(8)) : 0;
}

function modeText(bot: BotSettings): string {
  return bot.mode === 'test' ? 'Testmodus' : bot.mode === 'ask' ? 'fragt vorher' : 'automatisch';
}

/** A swap may lose this much of the value (percent): the slippage and some room, at least 2 %. */
function maxLossPercent(slippagePercent: number): number {
  return Math.max(2, slippagePercent + LOSS_ROOM_PERCENT);
}

function swapLines(plan: SwapPlan): string[] {
  return [...plan.lines, ...plan.warnings.map((warning) => `⚠ ${warning}`)];
}

/** Whole tokens for a message ("1.250", "0,0125"). */
function amountLabelOf(value: number): string {
  const digits = value >= 1 ? 2 : Math.min(8, 3 - Math.floor(Math.log10(Math.max(value, 1e-12))));
  return amountLabel(value.toFixed(digits).replace(/\.?0+$/, ''));
}

/** An amount as text, as wallets show it. */
function amountOf(amount: bigint, meta: TokenMeta): string {
  return meta.multiplier === undefined ? formatAmount(amount, meta.decimals) : amountLabelOf(shownAmount(amount, meta));
}

/** A bot's stored amount in the token's units (Solana's scaled tokens: people type what wallets show). */
function rawAmount(text: string, meta: TokenMeta): bigint {
  const amount = parseAmount(storedAmount(text), meta.decimals);
  return meta.multiplier === undefined ? amount : BigInt(Math.floor(Number(amount) / meta.multiplier));
}

/** A look of a bot on Solana: what the wallet lacks is no failure, and neither are nodes or Jupiter without an answer. */
async function solanaStep(step: () => Promise<void>): Promise<void> {
  try {
    await step();
  } catch (error) {
    throw solanaError(error);
  }
}

function solanaError(error: unknown): unknown {
  if (error instanceof SolanaShort) return new BotSkip(error.message);
  if (error instanceof BotError || error instanceof BotSkip || error instanceof BotSettingsError || error instanceof SolanaSendError) return error;
  if (isSilentService(error) || /antwortet|HTTP (?:0|429|5\d\d)|Kein Solana-Knoten/.test(errorText(error))) return new BotNoAnswer(`Solana antwortet gerade nicht (${errorText(error)}).`);
  return error;
}

/**
 * What a swap on Solana moves its price, where a price is missing. The best offer may not say (Relay); one that brings
 * less moves it at least as much. Else why nobody can tell.
 */
function solanaImpact(plan: Pick<SolanaSwapPlan, 'quotes' | 'failed'>): [number | undefined, SwapPlan['unmeasured']] {
  const said = plan.quotes.find((quote) => quote.priceImpactPct !== undefined)?.priceImpactPct;
  return said !== undefined ? [Math.abs(said) / 100, undefined] : [undefined, plan.failed.some((source) => source.silent) ? 'silent' : 'small'];
}

/** Whole tokens as wallets show them (Solana's scaled tokens by their factor). */
function shownAmount(amount: bigint, meta: TokenMeta): number {
  return toNumber(amount, meta.decimals) * (meta.multiplier ?? 1);
}

function toNumber(amount: bigint, decimals: number): number {
  return Number(formatUnits(amount, decimals));
}

/** Whole tokens in units of the token (0 for nonsense). */
function toUnits(value: number, decimals: number): bigint {
  if (!Number.isFinite(value) || value <= 0 || value >= 1e20) return 0n;
  return parseUnits(value.toFixed(Math.min(decimals, 18)), decimals);
}

/** "Mo., 21.12.2026, 09:00 Uhr": a buy's exact time, to the minute. */
export function exactWhenText(at: number): string {
  const date = new Date(at);
  const day = date.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return `${day}, ${time} Uhr`;
}

/** "in 18 Std. 42 Min.", "in 3 Tagen 4 Std.", "in 5 Min.". */
export function countdownText(at: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((at - now) / 60_000));
  if (minutes < 1) return 'jetzt';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  if (days > 0) return `in ${days} ${days === 1 ? 'Tag' : 'Tagen'}${hours ? ` ${hours} Std.` : ''}`;
  if (hours > 0) return `in ${hours} Std.${rest ? ` ${rest} Min.` : ''}`;
  return `in ${rest} Min.`;
}

/** "um 14:35", "morgen 09:00", "am 20.12. 09:00". */
export function whenText(at: number, now = Date.now()): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (dayKey(at) === dayKey(now)) return `um ${time}`;
  if (dayKey(at) === dayKey(now + 86_400_000)) return `morgen ${time}`;
  return `am ${date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })} ${time}`;
}

/** The same after "seit" and "bis": "14:35", "20.12. 09:00" (it said "seit um 14:35"). */
export function pointText(at: number, now = Date.now()): string {
  return whenText(at, now).replace(/^(?:um|am) /, '');
}

/**
 * When a look that went wrong is done again. The bots that look only every so often set that time before they work, so it
 * comes forward too: until 2.3.2 the next look found nothing due, did nothing and counted as one that went well. The yield
 * optimizer stood still for six hours after one silent node, said "Verbindung wieder da" meanwhile, and could never reach
 * the five failures that switch a bot off.
 */
function lookAgainAt(bot: BotSettings, state: BotState, at: number): void {
  state.retryAt = at;
  if (state.nextAt !== undefined && (bot.kind === 'gas' || bot.kind === 'yield' || bot.kind === 'switch')) state.nextAt = Math.min(state.nextAt, at);
}

/**
 * No price for the token right now (the price oracle reads its pools anew after a start): no failure, the bot tries
 * again in half a minute.
 */
function noPriceYet(state: BotState, symbol: string, chainId: string, now: number): never {
  state.retryAt = now + NO_PRICE_RETRY_MS;
  throw new BotSkip(`Gerade kein Kurs für ${symbol} auf ${chainLabel(chainId)}: der Bot versucht es in einer halben Minute wieder.`);
}

function errorText(error: unknown): string {
  if (error instanceof BotError || error instanceof TradeError || error instanceof BotSettingsError) return error.message;
  return shortError(error);
}

/** What `shares` of the wallet's shares are worth in the vault's token (the vault prices all shares alike). */
function sharesWorth(shares: bigint, info: VaultInfo): bigint {
  if (shares >= info.shares) return info.assets;
  return info.shares > 0n ? (info.assets * shares) / info.shares : 0n;
}

/** Shares that are worth `amount` of the vault's token at its price now (by the wallet's shares). */
function sharesFor(amount: bigint, info: VaultInfo): bigint {
  return info.assets > 0n ? (amount * info.shares) / info.assets : 0n;
}

/** The legs of a carry on Hyperliquid as the account has them now. */
interface CarryLegs {
  info: CarryCoin;
  asset: PerpAsset;
  token: CoreToken;
  pair: CorePair;
  position?: PerpPosition;
  /** Coins shorted (positive) and the carry's own spot coins (its book, at most what is free). */
  short: number;
  held: number;
  /** The coin's free spot balance (the carry's and the user's). */
  wallet: number;
}

/** A point a day for the card's line (value of the carry). */
function carryCurve(book: CarryBook, now: number): void {
  if (book.valueUsd === undefined) return;
  const curve = (book.curve ??= []);
  const last = curve[curve.length - 1];
  if (last && now - last[0] < DAY_MS) last[1] = book.valueUsd;
  else curve.push([now, book.valueUsd]);
  if (curve.length > 400) curve.splice(0, curve.length - 400);
}

/** The card's status line of the carry. */
function carryNote(bot: CarryBot, book: CarryBook): string {
  const paper = book.paper ? 'Papier: ' : '';
  if (book.blocked) return `${paper}${book.blocked}`;
  const earned = `Funding bisher ${dollarText(book.fundingUsd)}, Gebühren ${dollarText(book.feesUsd)}.`;
  if (!book.coin) return `${paper}Kein Carry offen. ${book.why ?? ''} ${earned}`.trim();
  const apr = book.yields?.[book.coin];
  return `${paper}Carry in ${book.coin}${book.closing ? ' wird geschlossen' : ''}${apr !== undefined ? ` (Funding zuletzt ${percentText(apr)} im Jahr, aufs Kapital etwa ${percentText(apr * spotShare(bot.leverage))})` : ''}. ${earned}`;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** `share` (0..1) of an amount; all of it at 1 (no rounding left behind). */
function shareOf(amount: bigint, share: number): bigint {
  if (share >= 0.9999) return amount;
  if (!(share > 0)) return 0n;
  return (amount * BigInt(Math.round(share * 1_000_000))) / 1_000_000n;
}

/** Signals from before 2.1.1 do not say at which close they change (each has a next step up or down). */
function unplanned(signals: readonly CoinSignal[]): boolean {
  return signals.some((signal) => signal.next === undefined && signal.lose === undefined);
}

/** The portfolio trader's line under its name: what it holds and when it looks again. */
export function portfolioNote(bot: PortfolioBot, book: PortfolioBook, now: number, nextAt?: number): string {
  if (book.halted) return `Not-Stopp: ${book.halted}`;
  if (bot.venue === 'perps') {
    const positions = Object.entries(book.perps ?? {}).map(([coin, position]) => `${coin} ${position.size > 0 ? 'long' : 'short'}`);
    const parts = [positions.length ? `${book.paper ? 'Auf dem Papier: ' : 'Hält '}${positions.join(', ')}` : book.paper ? 'Auf dem Papier noch keine Position' : 'Hält gerade keine Position'];
    const blocked = Object.entries(book.blocked ?? {});
    if (blocked.length) parts.push(blocked[0]![0] === '*' ? blocked[0]![1] : `ausgelassen: ${blocked.map(([coin]) => coin).join(', ')}`);
    if (nextAt !== undefined && nextAt > now) parts.push(`nächste Tageskerze ${whenText(nextAt, now)}`);
    return `${parts.join(' · ')}.`;
  }
  const held = Object.keys(book.holdings);
  const signals = book.signals ?? [];
  const wanted = signals.filter((signal) => signal.weight > 0).map((signal) => signal.coin);
  const equity = book.equityUsd ?? bot.budgetUsd;
  // wanted, but its part is too small for a swap: without a word it looked as if the bot forgot to buy
  const small = signals.filter((signal) => signal.weight > 0 && !book.holdings[signal.coin] && !book.blocked?.[signal.coin] && signal.weight * equity < PORTFOLIO_MIN_TRADE_USD).map((signal) => signal.coin);
  const parts = [
    held.length ? `${book.paper ? 'Auf dem Papier: ' : 'Hält '}${held.join(', ')}` : book.paper ? 'Auf dem Papier noch nichts gekauft' : 'Hält gerade nichts',
    wanted.length ? `Regel will ${wanted.length} von ${bot.coins.length} ${bot.coins.length === 1 ? 'Coin' : 'Coins'}` : signals.length ? 'Regel: alle Coins im Abwärtstrend, das Geld bleibt in Stablecoins' : 'wartet auf Kursdaten',
  ];
  const blocked = Object.keys(book.blocked ?? {});
  if (small.length) parts.push(`${small.join(', ')} ausgelassen: Anteil unter ${dollarText(PORTFOLIO_MIN_TRADE_USD)}`);
  if (blocked.length) parts.push(`nicht kaufbar: ${blocked.join(', ')}`);
  if (nextAt !== undefined && nextAt > now) parts.push(`nächste Tageskerze ${whenText(nextAt, now)}`);
  return `${parts.join(' · ')}.`;
}
