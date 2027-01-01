// Bots of the app: rules that act on their own, next to the position bots (rebalance, compound). This module holds
// their settings, their saved state and every decision that needs no network (when a bot is due, whether a price
// order fires, which vault is better, what fits the limits). src/app/bot-runner.ts reads the chain and carries the
// decisions out. The learning trader keeps its learning in src/trading/ (this module only names its settings).
import { isPlain, savedEntries, withoutNulls } from './saved.ts';
import { signed } from './signed.ts';
import { type BasketPart, basketProblem } from './basket.ts';
import type { Timeframe } from './trading/candles.ts';
import { CARRY_COINS, CARRY_LEVERAGES, CARRY_MIN_BUDGET_USD } from './trading/carry.ts';
import type { EnterDecision } from './trading/learner.ts';
import { PORTFOLIO_COINS, type CoinSignal, type MarketRegime, type PortfolioReview, type PortfolioRisk, type RiskComparison } from './trading/portfolio.ts';
import { allVariants } from './trading/strategies.ts';

export type BotKind = 'dca' | 'order' | 'gas' | 'yield' | 'harvest' | 'guard' | 'switch' | 'trader' | 'portfolio' | 'carry';

/**
 * How a bot acts: "test" only works out what it would do (nothing is sent), "ask" proposes it and waits for the
 * user's confirmation in the app, "auto" sends it on its own within its limits.
 */
export type BotMode = 'test' | 'ask' | 'auto';

export const BOT_KIND_NAMES: Record<BotKind, string> = {
  dca: 'Sparplan',
  order: 'Kurs-Order',
  gas: 'Gas-Wächter',
  yield: 'Zins-Optimierer',
  harvest: 'Ernte-Bot',
  guard: 'Positions-Schutz',
  switch: 'Pool-Wechsler',
  trader: 'Lern-Trader',
  portfolio: 'Portfolio-Trader',
  carry: 'Funding-Carry',
};

export const BOT_MODE_NAMES: Record<BotMode, string> = { test: 'Testmodus', ask: 'Vorher fragen', auto: 'Automatisch' };

/** A token of a bot: its contract, or "native" for the coin the chain pays gas in. */
export type BotToken = string;
export const NATIVE = 'native';
/** Solana's id among the chains (SOLANA_RELAY_ID in chains.ts; this file imports nothing). */
export const SOLANA_CHAIN = '792703809';

interface BotCommon {
  id: string;
  kind: BotKind;
  /** Switched on (a bot that is off keeps its state). */
  enabled: boolean;
  mode: BotMode;
  chainId: string;
  /** Highest value of one action, in dollars. */
  maxTradeUsd: number;
  /** Highest value of all actions of a day, in dollars. */
  maxDayUsd: number;
  slippagePercent: number;
  createdAt: number;
  /** Symbols of the bot's tokens (contract in lower case, or "native"), saved with it for its card. */
  labels?: Record<string, string>;
}

/** Savings plan: buys `tokenOut` with `amount` of `tokenIn` every `everyHours`. */
export interface DcaBot extends BotCommon {
  kind: 'dca';
  tokenIn: BotToken;
  tokenOut: BotToken;
  /** Whole tokens of `tokenIn` per buy ("50"). */
  amount: string;
  everyHours: number;
  /** Buys only while the price of `tokenOut` is at most this (dollars); 0: always. */
  maxPriceUsd: number;
  /** More when the price is well below its mean of the last 30 days, less when well above. */
  dipBoost: boolean;
  /**
   * A message this many hours before each buy (0: none; missing: `defaultRemindHours`), with what the wallet holds for
   * it (since 1.52.0). Missing money is told without it too, a day before the buy at the latest.
   */
  remindHours?: number;
  /** Time of the first buy chosen by the user (since 1.52.0); without it the first buy comes at the first look. */
  startAt?: number;
  /**
   * Several tokens bought together, each with its share of `amount` (since 1.70.0; `tokenOut` is then the first one).
   * A price limit and the bigger buys in dips are for a single token only.
   */
  basket?: BasketPart[];
  /** The shares are equal (the form sets them when a token comes or goes). */
  basketEven?: boolean;
  /** Each buy goes where the basket lags behind its shares, so they hold without selling; else always the same shares. */
  basketHold?: boolean;
  /** What waits for the next buys lies in a vault meanwhile (since 2.3.0), at most `parkMost` whole tokens (missing: all of it). */
  park?: boolean;
  parkMost?: string;
}

/** A buy of a basket under way: one swap after the other, across restarts and while a trader of a token is closed. */
export interface BasketRun {
  at: number;
  /** The user confirmed the whole basket (mode "ask"). */
  confirmed?: boolean;
  /** It told that some parts wait. */
  told?: boolean;
  parts: BasketRunPart[];
}

export interface BasketRunPart {
  token: BotToken;
  /** Base units of `tokenIn`. */
  amount: string;
  usd?: number;
  /** "open": still to buy; "done"; "out": left out (`why`); "unknown": sent, but nobody knows whether it went through. */
  state: 'open' | 'done' | 'out' | 'unknown';
  /** Whole tokens bought. */
  got?: number;
  tries?: number;
  retryAt?: number;
  why?: string;
}

/** A sale of what a savings plan bought, as the user asked for it: one swap after the other, across restarts. */
export interface PlanSale {
  at: number;
  /** The share of each token that is sold (percent). */
  percent: number;
  /** What it is sold into: the token the plan pays with, and its name. */
  into: BotToken;
  symbol: string;
  /** It told that some parts wait. */
  told?: boolean;
  /** `amount`: base units of the token; `got`: whole tokens of `into`. */
  parts: BasketRunPart[];
}

/** What a basket plan spent on and bought of one token, and its last price. */
export interface BasketHolding {
  /** The contract as it is written (Solana's addresses know capital letters; missing: the key itself). */
  token?: BotToken;
  spent: number;
  spentUsd: number;
  bought: number;
  price?: number;
  pricedAt?: number;
}

/**
 * Price orders on the price of `token` in dollars: an alarm only, a limit buy (buys with `buyAmount` of `quote`
 * once the price is at most `priceUsd`), take-profit (sells at or above), stop-loss (sells at or below) and a
 * trailing stop (sells once the price fell `trailPercent` below its highest price since the start).
 */
export type OrderType = 'alarm-above' | 'alarm-below' | 'limit-buy' | 'take-profit' | 'stop-loss' | 'trailing';

export const ORDER_TYPE_NAMES: Record<OrderType, string> = {
  'alarm-above': 'Preisalarm über',
  'alarm-below': 'Preisalarm unter',
  'limit-buy': 'Kauf-Limit',
  'take-profit': 'Gewinnmitnahme',
  'stop-loss': 'Stop-Loss',
  trailing: 'Trailing-Stop',
};

export interface OrderBot extends BotCommon {
  kind: 'order';
  type: OrderType;
  token: BotToken;
  /** What the order pays with (limit buy) or sells into (the others): a stablecoin of the chain usually. */
  quote: BotToken;
  /** Trigger in dollars per `token` (unused by the trailing stop). */
  priceUsd: number;
  /** Trailing stop: distance below the highest price, in percent. */
  trailPercent: number;
  /** Sells: share of the token in the wallet when it fires, in percent. */
  sellPercent: number;
  /** Limit buy: whole tokens of `quote` to spend. */
  buyAmount: string;
  /** Limit buy: the money lies in a vault until the price is reached (since 2.3.0). */
  park?: boolean;
}

/** The bots whose money can lie in a vault until they buy. */
export type ParkingBot = DcaBot | OrderBot;

/** Its waiting money goes into a vault. */
export function parks(bot: BotSettings): bot is ParkingBot {
  return (bot.kind === 'dca' || (bot.kind === 'order' && bot.type === 'limit-buy')) && bot.park === true;
}

/** The token a savings plan or a price order to buy pays with. */
export function payToken(bot: ParkingBot): BotToken {
  return bot.kind === 'dca' ? bot.tokenIn : bot.quote;
}

/** Keeps enough of the gas coin on its chains: buys it with a stablecoin of the chain when it runs low. */
export interface GasBot extends BotCommon {
  kind: 'gas';
  chains: string[];
  /** Below this value (dollars) the bot buys … */
  minUsd: number;
  /** … up to this value. */
  targetUsd: number;
}

/** Parks a token that lies idle in the wallet in the best vault the app can deposit into, and moves when another earns clearly more. */
export interface YieldBot extends BotCommon {
  kind: 'yield';
  /** The token (contract) parked, a stablecoin of the chain usually. */
  token: string;
  /** Whole tokens that always stay in the wallet. */
  keep: string;
  /** Moves to another vault only when it earns this many points more (APY, steady over 30 days). */
  minAdvantage: number;
  /** Only vaults with at least this much deposited (dollars). */
  minTvlUsd: number;
  /** Counts reward APY (paid in other tokens, e.g. through Merkl) along with the base APY. */
  withRewards: boolean;
}

/** Claims the Merkl rewards of the wallet and swaps them into a stablecoin or the gas coin (or keeps them). */
export interface HarvestBot extends BotCommon {
  kind: 'harvest';
  chains: string[];
  /** Claims once the rewards of a chain are worth this much (dollars). */
  minUsd: number;
  target: 'keep' | 'stable' | 'native';
  everyHours: number;
}

/**
 * Protects a position of the app (the money in it, not the wallet): closes it once the price of one of its tokens
 * falls to a limit ("price") or `trailPercent` below its highest price since the bot started ("trailing"), and
 * sells that token into the other one of the pair (usually the stablecoin). The LP's stop-loss: a position that
 * keeps being rebalanced in a falling market buys more of the falling token at every rebalance.
 */
export interface GuardBot extends BotCommon {
  kind: 'guard';
  /** The position (slot id of the app; it stays the same across rebalances). */
  slotId: string;
  /** "O/USDC", saved with it for its card. */
  pair: string;
  trigger: GuardTrigger;
  /** The token of the pair whose price counts (contract). */
  token: string;
  /** The other token of the pair (contract): what the token is sold into. */
  other: string;
  /** Price trigger: closes at or below this price (dollars). */
  priceUsd: number;
  /** Trailing: closes once the price is this many percent below its highest price. */
  trailPercent: number;
  /** Sells the token into the other one of the pair (else both tokens stay in the wallet). */
  sell: boolean;
  /** Loss trigger: closes once the position lost this many percent … */
  lossPercent?: number;
  /** … or gained this many (takes the profit); one of the two is set, or both. */
  gainPercent?: number;
  /** … since its record began, or since the protection was set. */
  lossFrom?: 'start' | 'now';
  /** Loss trigger, a pair without a stablecoin: both tokens are swapped into this one (a dollar token of the chain). */
  zap?: string;
}

/** `loss`: the position's own result (a loss, a gain or either), over all its rebalances, with fees, rewards, gas and swaps. */
export type GuardTrigger = 'price' | 'trailing' | 'loss';

/** What a position made at one moment (dollars), as its record says. */
export interface GuardResult {
  /** Profit or loss since the record began. */
  amount: number;
  percent?: number;
  /** What it is worth now, and what was taken out (+) or put in (−) so far. */
  value: number;
  payout: number;
  /** Start of its record. */
  since?: number;
}

/**
 * Pool switcher: watches a position of the app and moves it into a clearly better pool of the same two tokens on the
 * same chain (another fee tier or DEX): the other pool must pay at least a quarter and `minAdvantage` points more APR
 * (30-day mean of the pool finder), for 24 hours, and a month's gain must pay the move three times. The move closes
 * the position (both tokens stay), then opens a new one with them in the other pool, with the old one's settings.
 */
export interface SwitchBot extends BotCommon {
  kind: 'switch';
  /** The position (slot id of the app); after a move the new position's. */
  slotId: string;
  /** "WETH/USDC", saved with it for its card. */
  pair: string;
  /** Points of APR another pool must pay more. */
  minAdvantage: number;
  /**
   * Also pools of the same pair of assets on other chains of the app: the tokens go there with Relay (bridge). Off
   * unless the user turns it on.
   */
  crossChain?: boolean;
}

/** One token of a move to another chain on its way with Relay (kept across restarts, so nothing is sent twice). */
export interface MoveBridge {
  /** The token the exit paid, on the old chain (raw amount: what is to be bridged). */
  from: { address: string; symbol: string; decimals: number; amount: string };
  /** The same asset on the new chain (a token of the new pool). */
  to: { address: string; symbol: string; decimals: number };
  /**
   * "sending": the deposit may be out (its answer not saved yet); "sent": Relay has it; "arrived": on the new chain;
   * "refund": Relay gave it back on the old chain; "skipped": too little to bridge.
   */
  state?: 'sending' | 'sent' | 'arrived' | 'refund' | 'skipped';
  /** Balance of the token on the old chain right before the deposit, and of `to` on the new chain (raw). */
  sentBefore?: string;
  before?: string;
  /** Raw amount sent and the amount Relay said would arrive. */
  sent?: string;
  expectedOut?: string;
  /** What arrived (raw, `to`). */
  arrived?: string;
  depositHash?: string;
  requestId?: string;
  statusPath?: string;
  /** Relay gives this token back as the gas coin (WETH as ETH): the wallet's coin right before the deposit (raw). */
  coinBefore?: string;
  /** Since when Relay calls it refunded (until the money is seen on the old chain). */
  refundedAt?: number;
  /** When it was sent (after an hour on its way it tells once). */
  at?: number;
  told?: boolean;
  /** Sends that failed (after a few it stays on the old chain). */
  tries?: number;
}

/** A move of the pool switcher, from the exit until the new position is in the app (kept across restarts). */
export interface PoolMove {
  /**
   * "exit": the old position is being closed; "bridge": its tokens go to the new chain (a move to another chain);
   * "create": the new one is opened with what the exit paid (on another chain: what arrived).
   */
  phase: 'exit' | 'bridge' | 'create';
  /** When the exit was asked for. */
  at: number;
  /** Slot of the old position. */
  slotId: string;
  /** "Aero CL100 → Uniswap V3 0,05 %". */
  title: string;
  target: MoveTarget;
  /** ±percent of the new position (the old one's width). */
  rangePercent: number;
  /** Stake the new position (gauge or farm) right after the mint. */
  stake: boolean;
  /** Settings of the old position, for the new one (mode, range, stake, compound, wait, slippage). */
  settings: Record<string, unknown>;
  /** What the exit brought to the wallet (raw amounts), once it is done. */
  paid?: { address: string; symbol: string; decimals: number; amount: string }[];
  /** Value of the old position when the move started (dollars). */
  usd?: number;
  /**
   * A move to another chain: the old chain, the old position's tokens (on it), the tokens on their way, and the old
   * pool (if nothing gets over, the position goes back in there).
   */
  fromChainId?: string;
  fromTokens?: string[];
  bridges?: MoveBridge[];
  back?: MoveTarget;
}

/** The pool a move goes to (what the trader needs to find it again). */
export interface MoveTarget {
  chainId: string;
  dex: string;
  tokens: string[];
  fee?: number;
  tickSpacing?: number;
  /** Thena, KittenSwap: the pair's fee pool. */
  feePool?: boolean;
  address?: string;
  /** Id of the pool in the finder. */
  poolId: string;
  /** "Uniswap V3 0,05 %". */
  name: string;
  /** APR (30-day mean) it was chosen with. */
  apr: number;
}

export const GUARD_TRIGGER_NAMES: Record<GuardTrigger, string> = { price: 'Kurs-Grenze', trailing: 'Nachlaufender Schutz', loss: 'Gewinn & Verlust' };
export const GUARD_LOSS_CHOICES = [5, 10, 15, 20];
export const GUARD_GAIN_CHOICES = [10, 20, 30, 50];

/**
 * The learning trader ("Road to Glory", src/trading/): tests a library of well-known entries (trend following,
 * breakouts, mean reversion, candle patterns, Fibonacci) on the candles of `token`, trades the one with a real edge
 * after costs, buying `token` with `quote` (a stablecoin) and selling it back, and keeps its own book. Real money
 * only from the level "Trader" of that book on, with a share of `budgetUsd`; spot only, no leverage, no shorts.
 */
export interface TraderBot extends BotCommon {
  kind: 'trader';
  /** The token traded (contract, or "native" for the gas coin). */
  token: BotToken;
  /** What the bot buys with and sells into: a stablecoin of the chain. */
  quote: string;
  /**
   * Money assigned to the bot (dollars of the stablecoin): it trades only with this and with what it earns with it.
   * Other bots leave it alone while the bot is not in the test mode. A new budget sets its capital anew.
   */
  budgetUsd: number;
  /** Length of a candle (by the market cycle always a day). */
  timeframe: Timeframe;
  /**
   * How it learns: by the market cycle (`src/trading/cycle.ts`, since 1.70.0, the default of new bots) or by the
   * library of entries (bots from before stay with it until the user switches them on their card).
   */
  method?: 'cycle' | 'patterns';
  /** Real money stops once the book lies this many percent below its peak after a trade with real money. */
  maxDrawdownPercent: number;
}

/**
 * The portfolio trader (src/trading/portfolio.ts): holds the chosen large coins while their trend points up, on any
 * of its chains, bought with the stablecoins there and sold back into them. Its budget is all it trades with.
 * `chainId` is the chain it shows first (the one with the most of its money when it was created).
 */
export interface PortfolioBot extends BotCommon {
  kind: 'portfolio';
  /** Coins it may hold (ids of PORTFOLIO_COINS). */
  coins: string[];
  /** Chains it may trade on (the coins are bought where the wallet has stablecoins and gas). */
  chains: string[];
  budgetUsd: number;
  risk: PortfolioRisk;
  /** Everything is sold, and no real money is used any more, once its capital lies this many percent below its peak. */
  maxDrawdownPercent: number;
  /**
   * The money not in coins earns interest in a large stablecoin vault of the vault finder (taken out before a buy).
   * Only with the user's consent (a switch in the form, a button on the card); off for new bots since 1.30.1.
   * Undefined: off.
   */
  parkCash?: boolean;
  /**
   * Where its money lies in the wallet at the start: one stablecoin on one of its chains ("USDC auf Base", since
   * 1.32.0). It keeps its free money there (and where it brought or got money itself: `PortfolioBook.spots`), buys
   * and bridges only from it. Undefined: the stablecoins of its chains, the largest first (as before 1.32.0).
   */
  source?: PortfolioSource;
  /**
   * Where it trades (since 1.50.0): `spot` buys the coins on the DEXes of its chains (as before), `perps` holds them as
   * perpetuals on Hyperliquid (HyperCore) with the USDC of the perps account, with leverage and a stop at the
   * exchange for each position. Undefined: spot.
   */
  venue?: PortfolioVenue;
  /** Perps: the capital times this is the most its positions are worth together (1 … 3). */
  leverage?: number;
  /** Perps: a coin below all its averages is held short (its slot), not only sold. */
  shorts?: boolean;
}

export type PortfolioVenue = 'spot' | 'perps';

/**
 * Funding carry on Hyperliquid (since 1.54.0): holds a coin as spot on HyperCore and shorts its perp by the same size,
 * so the price cancels out and the funding the longs pay is earned; the capital goes into the coin whose funding paid
 * best over the last three weeks (src/trading/carry.ts). Its chain is HyperCore (HYPERCORE_ID).
 */
export interface CarryBot extends BotCommon {
  kind: 'carry';
  budgetUsd: number;
  /** Leverage of the short: 1 (half the capital as margin) or 2 (a third). */
  leverage: number;
  /** Coins it may use (CARRY_COINS). */
  coins: string[];
}

/** What the funding carry holds and earned (in BotState.carry). */
export interface CarryBook {
  /** The book is only on paper (test mode). */
  paper: boolean;
  /** The coin the carry is in (undefined: the USDC waits). */
  coin?: string;
  /** Coins held as spot, and shorted as a perp (the same size). */
  size?: number;
  /** Price at the opening or the last balance of the legs. */
  refPx?: number;
  /** Paper: USDC not in the carry, and the short's margin with its funding. */
  cash?: number;
  margin?: number;
  /** When the paper book booked its funding last. */
  lookedAt?: number;
  /** Funding received and fees paid since the start (dollars). */
  fundingUsd: number;
  feesUsd: number;
  /** Funding of the last weeks per coin (percent a year), when it was read, and the choice made from it. */
  yields?: Record<string, number>;
  yieldsAt?: number;
  why?: string;
  /** Value of the carry now (dollars), and a point a day for the card's line. */
  valueUsd?: number;
  curve?: [number, number][];
  /** Real money: the legs are being closed (a switch or the funding turned): the next look finishes it. */
  closing?: boolean;
  /** Real money: the coin a switch goes into once the old carry is closed. */
  next?: string;
  /** Funding Hyperliquid booked for the short at the last look (to count what came in since). */
  fundingSeen?: number;
  /** The stop of the short at the exchange (order id and trigger). */
  stopOid?: number;
  stopPx?: number;
  /** Why it waits (no USDC on HyperCore, a leg too small …). */
  blocked?: string;
  /**
   * Real money: an opening on its way (saved before the short is sent, cleared when both legs are booked). An answer
   * lost to the network or an app that ended between the legs leaves it: the next look takes the short over as the
   * carry's own (it is not a stranger's position) and evens out the spot leg. `spotBefore`: the coin's free spot
   * before (coins of the user are not the carry's).
   */
  opening?: { coin: string; size: number; spotBefore: number; at: number };
  /** Hyperliquid's account: USDC in the spot and the perps account at the last look. */
  spotUsdc?: number;
  perpUsdc?: number;
}

/** The perps trader: leverage between 1 and 3 (src/trading/portfolio-perps.ts, PERPS_MAX_LEVERAGE). */
export function perpsLeverage(bot: Pick<PortfolioBot, 'venue' | 'leverage'>): number {
  return bot.venue === 'perps' ? Math.min(3, Math.max(1, bot.leverage ?? 1)) : 1;
}

/**
 * The portfolio trader's settings with another risk. More leverage than 1× needs the calm one (checkBot), so with the
 * normal risk it goes back to 1×: the change itself always works.
 */
export function withRisk(bot: PortfolioBot, risk: PortfolioRisk): PortfolioBot {
  return { ...bot, risk, ...(risk === 'normal' && perpsLeverage(bot) > 1 ? { leverage: 1 } : {}) };
}

/** What the portfolio trader's targets and its review depend on: once this changes, both are worked out anew. */
export function portfolioRuleKey(bot: PortfolioBot): string {
  return [bot.venue ?? 'spot', perpsLeverage(bot), Boolean(bot.shorts), bot.coins.join(), bot.risk].join('|');
}

/** The stablecoin the portfolio trader's money comes from. */
export interface PortfolioSource {
  chainId: string;
  /** Contract of the stablecoin. */
  token: string;
  symbol?: string;
}

export type BotSettings = DcaBot | OrderBot | GasBot | YieldBot | HarvestBot | GuardBot | SwitchBot | TraderBot | PortfolioBot | CarryBot;

// ------------------------------------------------------------------ state

/** One thing a bot did (or, in the test mode, would have done). */
export interface BotAction {
  at: number;
  /** Only worked out in the test mode: nothing was sent. */
  test: boolean;
  ok: boolean;
  /** "50 USDC → 0,0166 WETH über KyberSwap". */
  text: string;
  /** Value moved, in dollars. */
  usd?: number;
  chainId?: string;
  hash?: string;
  /** A trade of the learning trader on paper (nothing sent), or a note of its learning. */
  paper?: boolean;
}

/** What a bot in the mode "ask" proposes; the app works it out again when the user confirms. */
/** What the wallet holds for a savings plan's next buys (read while it waits). */
export interface DcaFunds {
  at: number;
  symbol: string;
  /** Whole tokens of `tokenIn` the bot may spend now (the wallet less what positions and other bots keep). */
  have: number;
  /** Whole tokens one buy takes now (with the factor of a dip and cut to the limit per action). */
  need: number;
  /** Buys the money covers. */
  covers: number;
  /** Dollars of one whole token of `tokenIn`, if known. */
  usd?: number;
  /** How much of `have` lies in the plan's vault. */
  parked?: number;
}

export interface BotProposal {
  at: number;
  expiresAt: number;
  title: string;
  lines: string[];
  usd?: number;
  /** It only moves waiting money into its vault or out of it: the bot goes on with its work meanwhile. */
  park?: boolean;
}

/** A real action of a bot on its way: kept before it runs, gone once its result is booked. */
export interface BotInFlight {
  at: number;
  chainId: string;
  title: string;
  usd?: number;
  /** Counts for the limits. */
  limited: boolean;
  /** The wallet's nonce on the chain before the action (its transactions get this one and the next). */
  nonce: number;
  /**
   * A buy of the portfolio trader: the coin's balance before it. A buy that went out unconfirmed is taken into the book
   * from what came in since (else the bot would buy the coin a second time).
   */
  buy?: { coin: string; token: string; symbol: string; decimals: number; before: string; usd: number; price?: number; stable: string };
  /**
   * One transaction that is no swap, kept before it goes out (as `swap`): the pool switcher opens its new position,
   * money goes into a vault (`parked`), or rewards are fetched that are swapped afterwards (`claimed`).
   */
  tx?: { last: string[]; nonce?: number };
  claimed?: { token: string; symbol: string; decimals: number; amount: string; price?: number }[];
  /** Into which vault, how many shares it should give, and how many of the bot's own were there before. */
  parked?: { vault: { address: string; name: string; protocol: string; poolId: string; asset: string; assetSymbol: string; assetDecimals: number }; apy: number; before: string; shares: string; usd: number };
  /** Money comes out of this vault: how many shares went and what came is read from the receipt. */
  out?: { vault: string; asset: string };
  /** Waiting money of a savings plan or a price order on its way into its vault, or back: no buy of it is lost by that. */
  park?: 'in' | 'out';
  /** A sale of the portfolio trader: the coin, and the stablecoin it goes into. */
  sell?: { coin: string; stable: string; decimals: number };
  /** Savings plan with a basket: the token this swap buys; with `sale` the token of a savings plan it sells. */
  part?: string;
  sale?: boolean;
  /**
   * A swap on an EVM chain (since 2.0.1): the hashes of its transactions, kept before each goes out (`first`: of two
   * swaps in a row the first one). They tell for certain what became of it; without any only an approval went out.
   * `expected`: what it brings, base units of `tokenOut` (none: the gas coin), booked if the receipt does not tell.
   */
  swap?: { first: string[]; last: string[]; nonce?: number; amountIn: string; expected: string; tokenOut?: string };
  /** A swap on Solana, once it was signed: its signature tells whether it went through, the amounts are booked then. */
  solana?: { signature: string; lastValidBlockHeight: number; amountIn: string; received: string };
}

export interface BotState {
  /** Next time the bot looks (savings plan, gas, vaults, rewards). */
  nextAt?: number;
  /**
   * A real action that was running when the app ended (or got no confirmation): the next look finds out from the
   * wallet's nonce whether something went out, instead of doing it again.
   */
  inFlight?: BotInFlight;
  lastCheckAt?: number;
  /** What the bot is waiting for, for its card ("Kurs 3.210 $, kauft unter 3.000 $"). */
  note?: string;
  /** Day (local date) of the counters below. */
  day?: string;
  dayUsd: number;
  dayActions: number;
  /** Failures in a row; after the last one the bot waits until `retryAt`. */
  failures: number;
  retryAt?: number;
  lastError?: string;
  /**
   * Since when the bot got no answer from the network (no connection, the node down, a rate limit): such looks do not
   * count as failures and never switch it off; it tries again every few minutes (since 1.52.0).
   */
  offlineSince?: number;
  offlineTries?: number;
  offlineTold?: boolean;
  /** A limit was hit today: told once a day. */
  limitToldDay?: string;
  /** One price a day (dollars) of the token the bot watches, for the mean of 30 days: [time, price]. */
  prices: [number, number][];
  /** Order: the condition held at this check (it fires at the next one if it still holds). */
  armedAt?: number;
  /** Trailing stop and trailing protection: highest price since the start. */
  /** Loss trigger counted from when it was set: the position's result, value and payouts then. */
  lossBase?: { at: number; amount: number; value: number; payout: number };
  peakUsd?: number;
  /** Order: what is left to sell or spend once it fired (base units), cut into actions within the limits. */
  orderLeft?: string;
  /** Order: the whole amount when it fired (nothing sent yet while `orderLeft` is still this). */
  orderTotal?: string;
  /** The order is done (or the alarm was given): the bot stays for its history but does nothing more. */
  done?: boolean;
  /** Protection, pool switcher: since then its position is not in the app any more (it may come back as a new one). */
  lostAt?: number;
  /** Yield: the vault the bot parks in, and since when another one is clearly better. */
  vault?: ParkedVault;
  /**
   * Savings plan and price order with their waiting money in a vault (`vault`): when it looks next whether money lies
   * idle, what lay in the wallet at the last look (base units), what stays outside (whole tokens a sale brought), why nothing
   * goes in, and the interest taken out so far (dollars).
   */
  parkLookAt?: number;
  parkLoose?: string;
  parkKeep?: number;
  parkNote?: string;
  parkEarnedUsd?: number;
  betterSince?: number;
  betterId?: string;
  /** Vaults that failed a check (no address, other token, lock): left out until then. */
  skip?: Record<string, number>;
  /** Savings plan: spent (whole tokens of tokenIn) and bought (whole tokens of tokenOut), and the dollars spent. */
  spent?: number;
  /** Savings plan: what the wallet holds for the next buys, read while it waits (since 1.52.0). */
  funds?: DcaFunds;
  /** Savings plan with a basket: the buy under way, and what it bought of each token so far (contract in small letters). */
  run?: BasketRun;
  parts?: Record<string, BasketHolding>;
  /** Savings plan: a sale under way, and what all sales brought so far (dollars, and how much of it is gain). */
  sale?: PlanSale;
  sold?: { at: number; usd: number; gainUsd: number };
  /** Savings plan: the buy (its planned time) it reminded of. */
  remindedFor?: number;
  /** Savings plan: the buy whose missing money it told of, and when (at most one message in 12 hours). */
  shortToldFor?: number;
  shortToldAt?: number;
  bought?: number;
  spentUsd?: number;
  pending?: BotProposal;
  /** A message told once a day ("<day>|<text>"), so a bot that waits does not repeat it at every check. */
  told?: string;
  /** Ernte-Bot: rewards claimed but not swapped yet (the swap failed or waits for the limits). */
  toSwap?: RewardToSwap[];
  /** Last price of the token the bot watches (dollars), for its card. */
  lastPrice?: number;
  /** Lern-Trader: tokens it bought with real money and still holds (base units), and what they cost in dollars. */
  holding?: TraderHolding;
  /** Lern-Trader: its capital now (the budget plus the results of its trades with real money; a trade's cost included). */
  capitalUsd?: number;
  /** Lern-Trader: the budget the capital was set to last (a new budget in the settings sets the capital anew). */
  budgetSetUsd?: number;
  /** Lern-Trader: result of all its trades with real money, in dollars (gas included). */
  profitUsd?: number;
  /** Lern-Trader: a buy or sell with real money that waits to be sent (in the mode "ask": for the user). */
  trade?: TraderOrder;
  /** Lern-Trader: where its candles come from. */
  market?: TraderMarket;
  /** Lern-Trader: a position is open, its stop and target are checked at every pass. */
  watchPrice?: boolean;
  /** Lern-Trader: equity of its book over time for its card ([time, equity, level]; replay first). */
  curve?: [number, number, number][];
  /** Portfolio-Trader: its holdings, the rule's signals and its review. */
  portfolio?: PortfolioBook;
  /** Funding carry: its legs, funding and fees. */
  carry?: CarryBook;
  /** Pool-Wechsler: the move it is in the middle of. */
  move?: PoolMove;
  history: BotAction[];
}

/** What the portfolio trader holds of one coin (on the chain it bought it on). */
export interface PortfolioHolding {
  chainId: string;
  token: string;
  symbol: string;
  /** Base units. */
  amount: string;
  decimals: number;
  /** Dollars it cost (with the gas of the swaps); less after a part was sold. */
  usd: number;
  at: number;
  /** Last price seen (dollars), for the card and the paper book. */
  price?: number;
  /**
   * Real money: since when the wallet holds less of the coin than the book (sold or sent by hand). A shortfall seen
   * again a minute later lowers the book (a node that lags behind a swap must not).
   */
  shortSince?: number;
}

export interface PortfolioBook {
  /** Holdings on paper (the test mode): nothing of it is in the wallet. */
  paper: boolean;
  holdings: Record<string, PortfolioHolding>;
  /** The rule after the last daily close. */
  signals?: CoinSignal[];
  /** Coins the bot cannot buy right now, and why ("kein USDC auf einer Chain mit BTC"). */
  blocked?: Record<string, string>;
  /** Highest capital (dollars) since the budget was set: the kill switch measures from it. */
  peakUsd?: number;
  /** Capital and value in coins at the last pass, for the card. */
  equityUsd?: number;
  investedUsd?: number;
  /** The kill switch fired: it sells everything and uses no real money until the user allows it again. */
  halted?: string;
  /** The rule over the past, worked out when the bot was created (and once a month). */
  review?: PortfolioReview;
  /**
   * The rule over the days of the review with each risk (since 1.66.0). It stays when only the risk changes, so the
   * card compares both at once; other coins, another venue or leverage clear it with the review.
   */
  risks?: RiskComparison;
  /** Capital over time ([time, dollars]). */
  curve?: [number, number][];
  /** Money on its way to another chain over Relay. */
  bridge?: { at: number; fromChain: string; toChain: string; usd: number; hash?: string; coin: string };
  /** Changes the rule wants at the last pass (the card shows "n Schritte offen"). */
  todo?: number;
  /** Version of the rule the signals and the review were worked out with (PORTFOLIO_RULE; undefined: before 1.29.0). */
  rule?: number;
  /** Where the money not in coins earns interest (`parkCash`). */
  cash?: PortfolioCash;
  /** Interest earned on the money not in coins so far (dollars; on paper with the vault's rate). */
  interestUsd?: number;
  /** Not before this time does the bot look again for a vault to park in (none fitted, or the gas was too dear). */
  parkLookAt?: number;
  /** Why the free money is not parked now (for the card), since 1.32.0. */
  parkNote?: { at: number; text: string };
  /**
   * Dollars of its free money in stablecoins other than its source: what it brought there over Relay or got for coins
   * it sold ("chainId:token" in lower case → dollars). Its free money is kept there first, the rest in the source.
   */
  spots?: Record<string, number>;
  /** Bitcoin against its 200-day average after the last daily close (the market on the card). */
  market?: MarketRegime;
  /**
   * Dollars of coins that left the wallet by hand (sold or sent elsewhere), at their price then: they are no longer
   * the bot's, its capital and its peak are lower by them, its result counts them (since 1.49.0).
   */
  withdrawnUsd?: number;
  /** Coins without daily candles at Hyperliquid (it cannot trade them), and coins with too few days yet (days). */
  noData?: string[];
  young?: Record<string, number>;
  /** Perps (`venue` perps): its positions on Hyperliquid by coin, on paper in the test mode. */
  perps?: Record<string, PerpsHolding>;
  /** Perps: the whole-number leverage set at the exchange per coin (cross margin). */
  leverageSet?: Record<string, number>;
  /** Perps: funding paid so far (dollars; negative: received), and the fees of its orders. */
  fundingUsd?: number;
  feesUsd?: number;
  /** Perps: the perps account at the last look (real money), for the card. */
  account?: { at: number; valueUsd: number; freeUsd: number; maintenanceUsd: number };
  /** Perps: the stops at the exchange the bot placed (it cancels only these). */
  stopOids?: number[];
  /** Perps: a coin whose stop fired opens again only after this time (the next daily close), by coin. */
  stopped?: Record<string, number>;
  /** Perps: end of the last look with real money (its own orders filled before it); later fills are new to the bot. */
  perpsSeenAt?: number;
  /**
   * Perps: an order sent with real money whose answer has not been booked yet (kept before it goes out). If the answer
   * got lost (the network dropped after the exchange filled it), the next look takes over the position it made.
   */
  perpsOrder?: PerpsOrderSent;
}

/** An order of the portfolio trader on its way to Hyperliquid. */
export interface PerpsOrderSent {
  coin: string;
  /** Coins asked for, signed (negative: sell). */
  size: number;
  reduceOnly: boolean;
  /** The book's position before (coins, signed; 0: none). */
  before: number;
  at: number;
}

/** A position of the portfolio trader on Hyperliquid's perpetuals. */
export interface PerpsHolding {
  /** Coins, signed (negative: short). */
  size: number;
  entryPx: number;
  /** Mark price at the last look. */
  markPx?: number;
  at: number;
  /** Funding of this position booked so far (dollars; real: Hyperliquid's own count since it opened). */
  fundingUsd: number;
  /** Real money: Hyperliquid's funding since the position opened at the last look (the next look books the change). */
  fundingSeen?: number;
  /** Liquidation price the exchange gives (real money). */
  liquidationPx?: number;
  /** The stop at the exchange (on paper: worked out at each look): its trigger price and order. */
  stopPx?: number;
  stopOid?: number;
}

/** The vault the portfolio trader parks its free money in. */
export interface PortfolioCash {
  /** On paper (the test mode): the interest is worked out with the vault's rate, nothing is sent. */
  paper: boolean;
  chainId: string;
  name: string;
  protocol: string;
  /** DefiLlama's id of the vault. */
  poolId: string;
  /** Interest per year (percent, without reward tokens). */
  apy: number;
  /** Paper: when the interest was added last. */
  at: number;
  /** Real money: the vault's address and its stablecoin. */
  address?: string;
  token?: string;
  symbol?: string;
  decimals?: number;
  /** Real money: dollars put in and not yet taken out (the interest is what the vault holds above them). */
  inUsd?: number;
  /** Real money: what the shares are worth at the last look (dollars). */
  valueUsd?: number;
  /**
   * Real money: the bot's own shares of the vault (base units). Only these count and are taken out: the yield
   * optimizer, another bot or the user may hold shares of the same vault. Undefined in books of 1.30.0.
   */
  shares?: string;
}

export interface TraderHolding {
  /** Base units of the token bought. */
  amount: string;
  decimals: number;
  /** Dollars paid (the stablecoin spent and the gas of the swap). */
  usd: number;
  at: number;
}

export interface TraderOrder {
  action: 'enter' | 'exit';
  at: number;
  /** "Einstieg: EMA-Kreuz 9/21 · Stopp 2 ATR." */
  why: string;
  /** Enter: what the learner decided (the variant, ATR and chart levels of the signal, the share of the budget). */
  decision?: EnterDecision;
  /** Exit: stop, trail, target, signal, time. */
  reason?: string;
}

export interface TraderMarket {
  /** "hyperliquid": the coin's market there; "gecko": the largest DEX pool of the token at GeckoTerminal. */
  source: 'hyperliquid' | 'gecko';
  /** Hyperliquid coin ("ETH") or the pool's address. */
  id: string;
  /** Hyperliquid's coin of this name had another price than the token: the token's own pool counts. */
  notCoin?: string;
  /** "ETH bei Hyperliquid", "AERO / USDC bei GeckoTerminal". */
  label: string;
  network?: string;
  /** The token whose price the candles show (GeckoTerminal). */
  token?: string;
  at: number;
}

/** A claimed reward that still has to be swapped: only what the claim brought, never more of the wallet's own. */
export interface RewardToSwap {
  chainId: string;
  token: string;
  symbol: string;
  decimals: number;
  /** Base units. */
  amount: string;
  /** Merkl's price (dollars), for tokens the app has no pool price for. */
  price?: number;
  tries: number;
  /** Its swap was signed and nobody has seen its end yet: the transactions (first and second step), kept before they went out. */
  sent?: { at: number; first: string[]; last: string[]; nonce?: number; amount: string; title: string };
}

export interface ParkedVault {
  id: string;
  address: string;
  name: string;
  protocol: string;
  /**
   * The bot's own shares (base units): a portfolio trader or the user may hold shares of the same vault, the yield
   * optimizer counts and moves only these. Undefined before 1.30.1.
   */
  shares?: string;
  /** Dollars put into this vault (since 1.30.1; a switch carries what came out of the old one). */
  inUsd?: number;
  /** What its own shares were worth at the last look (dollars). */
  valueUsd?: number;
  /** The interest per year it counted for the vault at the last look (percent). */
  apy?: number;
  /** Interest of the vaults before this one, taken out at a switch (dollars). */
  earnedUsd?: number;
}

/** The bot's last looks failed; not while a service or the network is silent, that is no failure ("Keine Verbindung"). */
export function isFailing(state: BotState): boolean {
  return state.failures > 0 && Boolean(state.lastError) && state.offlineSince === undefined;
}

/**
 * Real money a bot still has at work, in words ("einen offenen Trade (120 $)"): said where a bot is switched off or only
 * tests, because then nobody looks after it (no stop, no target, no better vault).
 */
export function stillHolds(state: BotState): string | undefined {
  const worth = (usd: number | undefined) => (usd !== undefined && usd >= 0.01 ? ` (${dollarText(usd)})` : '');
  const parts: string[] = [];
  if (state.holding && BigInt(state.holding.amount) > 0n) parts.push(`einen offenen Trade${worth(state.holding.usd)}`);
  if (state.vault) parts.push(`Geld in ${state.vault.name}${worth(state.vault.valueUsd ?? state.vault.inUsd)}`);
  const book = state.portfolio;
  if (book && !book.paper) {
    const perps = Object.keys(book.perps ?? {});
    const coins = Object.values(book.holdings).filter((held) => BigInt(held.amount) > 0n);
    if (perps.length) parts.push(`${perps.length === 1 ? 'eine Position' : `${perps.length} Positionen`} auf Hyperliquid`);
    if (coins.length) parts.push(`${coins.map((held) => held.symbol).join(', ')}${worth(coins.reduce((sum, held) => sum + held.usd, 0))}`);
  }
  if (state.carry && !state.carry.paper && state.carry.coin) parts.push(`einen Carry in ${state.carry.coin}${worth(state.carry.valueUsd)}`);
  if (state.move) parts.push('einen halben Umzug');
  return parts.length ? parts.join(' und ') : undefined;
}

export function emptyState(): BotState {
  return { dayUsd: 0, dayActions: 0, failures: 0, prices: [], history: [] };
}

/** Actions a bot may take in a day, whatever their value. */
export const MAX_ACTIONS_PER_DAY = 24;
/** History kept per bot. */
export const MAX_HISTORY = 40;
/** Failures in a row before a bot is switched off (and the user told). */
export const MAX_FAILURES = 5;
/** A proposal of the mode "ask" waits this long for the user. */
export const PROPOSAL_MS = 60 * 60_000;
/** Price orders look at most this often (the app's cycle may come more often while it is open). */
export const ORDER_CHECK_MS = 20_000;
/** Two looks at a position's loss are at least this far apart before it is closed. */
const LOSS_CONFIRM_MS = 30_000;
/** A record that began after the protection was set and was not joined with the old one by then counts anew. */
const RECORD_JOIN_MS = 30 * 60_000;
export const GAS_CHECK_MS = 10 * 60_000;
export const YIELD_CHECK_MS = 6 * 3_600_000;
/** Another vault must stay this long clearly better before the yield bot moves. */
export const YIELD_BETTER_FOR_MS = 24 * 3_600_000;
/** A vault that failed a check is left out this long. */
export const YIELD_SKIP_MS = 24 * 3_600_000;
/** Below this the yield bot neither deposits nor moves (dollars). */
export const YIELD_MIN_USD = 20;
/** The savings plan raises or lowers its amount only with prices of this many days. */
export const DIP_MIN_SAMPLES = 7;
/** Wallet rests of an order below this (dollars) count as done. */
export const ORDER_DUST_USD = 1;

// ------------------------------------------------------------------ defaults and checks

export class BotSettingsError extends Error {}

let counter = 0;

export function newBotId(kind: BotKind, now = Date.now()): string {
  counter = (counter + 1) % 1000;
  return `bot-${kind}-${now.toString(36)}${counter.toString(36)}`;
}

/** Limits a new bot starts with (the user changes them in its form). */
export const DEFAULT_LIMITS: Record<BotKind, { maxTradeUsd: number; maxDayUsd: number }> = {
  dca: { maxTradeUsd: 250, maxDayUsd: 500 },
  order: { maxTradeUsd: 1000, maxDayUsd: 2500 },
  gas: { maxTradeUsd: 25, maxDayUsd: 60 },
  yield: { maxTradeUsd: 10_000, maxDayUsd: 25_000 },
  harvest: { maxTradeUsd: 1000, maxDayUsd: 2500 },
  // the protection closes the whole position, whatever its value: no limits of its own (kept for the type)
  guard: { maxTradeUsd: 1_000_000_000, maxDayUsd: 1_000_000_000 },
  // the switcher moves the whole position (its own money, not the wallet's): no limits of its own either
  switch: { maxTradeUsd: 1_000_000_000, maxDayUsd: 1_000_000_000 },
  trader: { maxTradeUsd: 1000, maxDayUsd: 3000 },
  // building the portfolio up takes one swap per coin: a day must hold the whole budget
  portfolio: { maxTradeUsd: 1000, maxDayUsd: 5000 },
  // opening the carry is one action with the whole budget
  carry: { maxTradeUsd: 2000, maxDayUsd: 5000 },
};

/** Costs the learning trader counts per buy and per sell (pool fee, price impact and gas of a swap): 0,3 %. */
export const TRADER_COST_PER_SIDE = 0.003;
/** By the market cycle a book falls further between its highs: real money stops this far below the peak. */
export const CYCLE_DRAWDOWN_PERCENT = 40;
/** Candle lengths of the learning trader. */
export const TRADER_TIMEFRAMES: readonly Timeframe[] = ['1h', '4h', '1d'];

/** The learning trader's capital: what it has now, what lies in its open trade and what is free for the next one. */
export function traderCapital(bot: Pick<TraderBot, 'budgetUsd'>, state: Pick<BotState, 'capitalUsd' | 'budgetSetUsd' | 'holding'>): { capital: number; inTrade: number; free: number } {
  const capital = state.capitalUsd !== undefined && state.budgetSetUsd === bot.budgetUsd ? state.capitalUsd : bot.budgetUsd;
  const inTrade = state.holding?.usd ?? 0;
  return { capital, inTrade, free: Math.max(0, capital - inTrade) };
}

/** Dollars of the next trade with real money: the level's share of the capital, at most what is free. */
export function traderTradeUsd(capital: { capital: number; free: number }, fraction: number): number {
  if (!(fraction > 0)) return 0;
  return Math.max(0, Math.min(capital.free, capital.capital * fraction));
}

/**
 * The portfolio trader's money: its capital (budget plus results), what it paid for what it holds and what is free.
 * Paper holdings count only for a bot in the test mode.
 */
export function portfolioCapital(bot: Pick<PortfolioBot, 'budgetUsd'>, state: Pick<BotState, 'capitalUsd' | 'budgetSetUsd' | 'portfolio'>): { capital: number; inCoins: number; free: number } {
  const capital = state.capitalUsd !== undefined && state.budgetSetUsd === bot.budgetUsd ? state.capitalUsd : bot.budgetUsd;
  const inCoins = Object.values(state.portfolio?.holdings ?? {}).reduce((sum, holding) => sum + holding.usd, 0);
  return { capital, inCoins, free: Math.max(0, capital - inCoins) };
}

/** "4-Stunden-Kerzen". */
export function candleText(timeframe: Timeframe): string {
  return timeframe === '1h' ? 'Stunden-Kerzen' : timeframe === '4h' ? '4-Stunden-Kerzen' : 'Tages-Kerzen';
}

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const nonNegative = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
/** A token's mint on Solana (base58: the protection of a Solana position, savings plans and price orders there). */
const isMint = (value: unknown): value is string => typeof value === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
const isToken = (value: unknown): value is string => value === NATIVE || (typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value));
/** A token of the chain: the gas coin, an EVM contract, on Solana a mint. */
const tokenOn = (chainId: string, value: unknown): value is string =>
  value === NATIVE || (chainId === SOLANA_CHAIN ? isMint(value) : isToken(value));
const amountText = (value: unknown): boolean => typeof value === 'string' && /^\d+(\.\d+)?$/.test(storedAmount(value)) && Number(storedAmount(value)) > 0;

/** Checks a bot's settings before they are saved; throws with a sentence for the user. */
export function checkBot(bot: BotSettings): void {
  const fail = (text: string): never => {
    throw new BotSettingsError(text);
  };
  if (!/^\d+$/.test(bot.chainId)) fail('Bitte eine Chain wählen.');
  if (!positive(bot.maxTradeUsd)) fail('Der Höchstbetrag je Aktion muss über 0 $ liegen.');
  if (!positive(bot.maxDayUsd)) fail('Der Höchstbetrag am Tag muss über 0 $ liegen.');
  if (bot.maxDayUsd < bot.maxTradeUsd) fail('Der Höchstbetrag am Tag darf nicht unter dem je Aktion liegen.');
  if (!(bot.slippagePercent >= 0.05 && bot.slippagePercent <= 5)) fail('Die Slippage muss zwischen 0,05 und 5 % liegen.');
  switch (bot.kind) {
    case 'dca':
      if (bot.basket) {
        if (!tokenOn(bot.chainId, bot.tokenIn)) fail('Bitte wählen, womit der Sparplan zahlt.');
        if (!bot.basket.every((part) => tokenOn(bot.chainId, part.token))) fail('Ein Token des Korbs gibt es auf dieser Chain nicht.');
        const problem = basketProblem(bot.basket, bot.tokenIn);
        if (problem) fail(problem);
      }
      if (![bot.tokenIn, bot.tokenOut].every((token) => tokenOn(bot.chainId, token))) fail('Bitte beide Token wählen.');
      if (bot.tokenIn.toLowerCase() === bot.tokenOut.toLowerCase()) fail('Zahlen und Kaufen ist derselbe Token.');
      if (!amountText(bot.amount)) fail('Bitte einen Betrag je Kauf eingeben.');
      if (!(bot.everyHours >= 1 && bot.everyHours <= 24 * 31)) fail('Der Abstand muss zwischen 1 Stunde und 31 Tagen liegen.');
      if (!nonNegative(bot.maxPriceUsd)) fail('Die Kaufgrenze muss 0 (keine) oder ein Preis sein.');
      if (bot.remindHours !== undefined && !(Number.isFinite(bot.remindHours) && bot.remindHours >= 0 && bot.remindHours <= 24 * 7)) fail('Die Erinnerung muss zwischen 0 und 7 Tagen vor dem Kauf liegen.');
      if ((bot.remindHours ?? 0) >= bot.everyHours) fail('Die Erinnerung muss nach dem Kauf davor kommen: bitte kürzer als den Abstand der Käufe wählen.');
      if (bot.startAt !== undefined && !(Number.isFinite(bot.startAt) && bot.startAt > 0)) fail('Bitte eine gültige Zeit für den ersten Kauf wählen.');
      if (bot.park !== undefined && typeof bot.park !== 'boolean') fail('Die Einstellung „Geld arbeitet bis zum Kauf“ ist ungültig.');
      if (bot.parkMost !== undefined && !amountText(bot.parkMost)) fail('Bitte eingeben, wie viel höchstens im Vault liegen soll.');
      return;
    case 'order':
      if (![bot.token, bot.quote].every((token) => tokenOn(bot.chainId, token))) fail('Bitte beide Token wählen.');
      if (bot.token.toLowerCase() === bot.quote.toLowerCase()) fail('Der Token und der Gegen-Token sind derselbe.');
      if (bot.type === 'trailing') {
        if (!(bot.trailPercent >= 0.5 && bot.trailPercent <= 50)) fail('Der Abstand des Trailing-Stops muss zwischen 0,5 und 50 % liegen.');
      } else if (!positive(bot.priceUsd)) fail('Bitte einen Auslösepreis eingeben.');
      if (bot.type === 'limit-buy' && !amountText(bot.buyAmount)) fail('Bitte eingeben, wie viel das Kauf-Limit ausgeben soll.');
      if (isSell(bot.type) && !(bot.sellPercent > 0 && bot.sellPercent <= 100)) fail('Der Anteil, der verkauft wird, muss zwischen 1 und 100 % liegen.');
      if (bot.park !== undefined && typeof bot.park !== 'boolean') fail('Die Einstellung „Geld arbeitet bis zum Kauf“ ist ungültig.');
      return;
    case 'gas':
      if (!bot.chains.length || bot.chains.some((chain) => !/^\d+$/.test(chain))) fail('Bitte mindestens eine Chain wählen.');
      if (!positive(bot.minUsd)) fail('Die Untergrenze muss über 0 $ liegen.');
      if (!(bot.targetUsd > bot.minUsd)) fail('Das Ziel muss über der Untergrenze liegen.');
      return;
    case 'yield':
      if (!tokenOn(bot.chainId, bot.token) || bot.token === NATIVE) fail('Bitte den Token wählen, der geparkt wird.');
      if (!(typeof bot.keep === 'string' && (bot.keep.trim() === '' || /^\d+(\.\d+)?$/.test(storedAmount(bot.keep))))) fail('Bitte eingeben, wie viel im Wallet bleibt (oder leer lassen).');
      if (!nonNegative(bot.minAdvantage)) fail('Der Vorsprung für einen Wechsel muss 0 oder mehr Prozentpunkte sein.');
      if (!nonNegative(bot.minTvlUsd)) fail('Die Mindest-TVL muss 0 oder mehr sein.');
      return;
    case 'harvest':
      if (!bot.chains.length || bot.chains.some((chain) => !/^\d+$/.test(chain))) fail('Bitte mindestens eine Chain wählen.');
      if (!nonNegative(bot.minUsd)) fail('Die Mindestsumme muss 0 oder mehr sein.');
      if (!(bot.everyHours >= 1 && bot.everyHours <= 24 * 31)) fail('Der Abstand muss zwischen 1 Stunde und 31 Tagen liegen.');
      return;
    case 'guard':
      if (!bot.slotId) fail('Bitte eine Position wählen.');
      if (![bot.token, bot.other].every((token) => (isToken(token) && token !== NATIVE) || isMint(token))) fail('Bitte den Token wählen, dessen Kurs zählt.');
      if (bot.token.toLowerCase() === bot.other.toLowerCase()) fail('Bitte den Token wählen, dessen Kurs zählt.');
      if (bot.trigger === 'price') {
        if (!positive(bot.priceUsd)) fail('Bitte eine Kurs-Grenze eingeben.');
      } else if (bot.trigger === 'trailing') {
        if (!(bot.trailPercent >= 1 && bot.trailPercent <= 90)) fail('Der Abstand zum Höchststand muss zwischen 1 und 90 % liegen.');
      } else if (bot.trigger === 'loss') {
        if (bot.lossPercent === undefined && bot.gainPercent === undefined) fail('Bitte eingeben, ab wie viel Verlust (zwischen 1 und 90 %) oder Gewinn er auflöst.');
        if (bot.lossPercent !== undefined && !(bot.lossPercent >= 1 && bot.lossPercent <= 90)) fail('Der Verlust muss zwischen 1 und 90 % liegen.');
        if (bot.gainPercent !== undefined && !(bot.gainPercent >= 1 && bot.gainPercent <= 1000)) fail('Der Gewinn muss zwischen 1 und 1000 % liegen.');
        if (bot.zap !== undefined && !((isToken(bot.zap) && bot.zap !== NATIVE) || isMint(bot.zap))) fail('Bitte wählen, in was am Ende getauscht wird.');
      } else fail('Bitte wählen, wann der Schutz auslöst.');
      return;
    case 'switch':
      if (!bot.slotId) fail('Bitte eine Position wählen.');
      if (!(Number.isFinite(bot.minAdvantage) && bot.minAdvantage >= 1 && bot.minAdvantage <= 100)) fail('Der Vorsprung muss zwischen 1 und 100 Prozentpunkten liegen.');
      return;
    case 'trader':
      if (!isToken(bot.token)) fail('Bitte den Token wählen, den der Bot handelt.');
      if (!isToken(bot.quote) || bot.quote === NATIVE) fail('Bitte den Stablecoin wählen, mit dem der Bot kauft.');
      if (bot.token.toLowerCase() === bot.quote.toLowerCase()) fail('Der Token und der Stablecoin sind derselbe.');
      if (!positive(bot.budgetUsd)) fail('Bitte dem Bot ein Budget über 0 $ zuweisen.');
      if (!TRADER_TIMEFRAMES.includes(bot.timeframe)) fail('Bitte die Länge der Kerzen wählen.');
      if (bot.method === 'cycle' && bot.timeframe !== '1d') fail('Marktzyklen liest der Bot an Tageskerzen.');
      if (!(bot.maxDrawdownPercent >= 5 && bot.maxDrawdownPercent <= 50)) fail('Der erlaubte Rückgang des Buchs muss zwischen 5 und 50 % liegen.');
      return;
    case 'portfolio':
      if (!Array.isArray(bot.coins) || !bot.coins.length) fail('Bitte mindestens einen Coin wählen.');
      if (bot.coins.some((coin) => !PORTFOLIO_COINS.some((known) => known.id === coin))) fail('Ein gewählter Coin ist der App nicht bekannt.');
      if (new Set(bot.coins).size !== bot.coins.length) fail('Ein Coin ist doppelt gewählt.');
      if (bot.venue !== undefined && bot.venue !== 'spot' && bot.venue !== 'perps') fail('Bitte wählen, wo der Bot handelt.');
      if (bot.venue === 'perps') {
        if (!(typeof bot.leverage === 'number' && bot.leverage >= 1 && bot.leverage <= 3)) fail('Der Hebel muss zwischen 1 und 3 liegen.');
        // measured (July 2021 to December 2026): with "Normal" 1,5× fell by 59 to 73 %, 2× by 72 to 83 %, 3× by over 90 %
        if ((bot.leverage ?? 1) > 1 && bot.risk !== 'calm') fail('Hebel über 1× nur mit dem Risiko „Ruhig“: mit „Normal“ und Hebel fiel das Kapital im Rückblick seit 2021 um 60 bis 97 %.');
        if (bot.shorts !== undefined && typeof bot.shorts !== 'boolean') fail('Die Einstellung „Short im Abwärtstrend“ ist ungültig.');
        if (!positive(bot.budgetUsd)) fail('Bitte dem Bot ein Budget über 0 $ zuweisen.');
        if (bot.risk !== 'calm' && bot.risk !== 'normal') fail('Bitte das Risiko wählen.');
        if (!(bot.maxDrawdownPercent >= 10 && bot.maxDrawdownPercent <= 60)) fail('Der Not-Stopp muss zwischen 10 und 60 % Rückgang liegen.');
        return;
      }
      if (!Array.isArray(bot.chains) || !bot.chains.length || bot.chains.some((chain) => !/^\d+$/.test(chain))) fail('Bitte mindestens eine Chain wählen.');
      if (!bot.coins.some((coin) => PORTFOLIO_COINS.find((known) => known.id === coin)!.venues.some((venue) => bot.chains.includes(venue.chainId)))) {
        fail('Keiner der Coins ist auf den gewählten Chains zu haben.');
      }
      if (!positive(bot.budgetUsd)) fail('Bitte dem Bot ein Budget über 0 $ zuweisen.');
      if (bot.risk !== 'calm' && bot.risk !== 'normal') fail('Bitte das Risiko wählen.');
      if (bot.source !== undefined) {
        if (!bot.source || !/^\d+$/.test(bot.source.chainId) || !/^0x[0-9a-fA-F]{40}$/.test(bot.source.token)) fail('Bitte wählen, aus welchem Stablecoin das Geld kommt.');
        if (!bot.chains.includes(bot.source.chainId)) fail('Die Chain, aus der das Geld kommt, muss eine der gewählten Chains sein.');
      }
      if (!(bot.maxDrawdownPercent >= 10 && bot.maxDrawdownPercent <= 60)) fail('Der Not-Stopp muss zwischen 10 und 60 % Rückgang liegen.');
      if (bot.parkCash !== undefined && typeof bot.parkCash !== 'boolean') fail('Die Einstellung „Freies Geld verzinsen“ ist ungültig.');
      return;
    case 'carry':
      if (!Array.isArray(bot.coins) || !bot.coins.length) fail('Bitte mindestens einen Coin wählen.');
      if (bot.coins.some((coin) => !CARRY_COINS.some((known) => known.coin === coin))) fail('Ein gewählter Coin ist der App für den Carry nicht bekannt.');
      if (new Set(bot.coins).size !== bot.coins.length) fail('Ein Coin ist doppelt gewählt.');
      if (!CARRY_LEVERAGES.includes(bot.leverage)) fail('Der Hebel des Shorts muss 1 oder 2 sein.');
      if (!(bot.budgetUsd >= CARRY_MIN_BUDGET_USD)) fail(`Bitte ein Budget ab ${CARRY_MIN_BUDGET_USD} $ (darunter wäre ein Teil kleiner als Hyperliquids kleinste Order).`);
      return;
  }
}

export function isSell(type: OrderType): boolean {
  return type === 'take-profit' || type === 'stop-loss' || type === 'trailing';
}

export function isAlarm(type: OrderType): boolean {
  return type === 'alarm-above' || type === 'alarm-below';
}

/** Bots read from the saved settings: unknown or broken entries are left out (never a reason not to start). */
export function loadBots(value: unknown): BotSettings[] {
  if (!Array.isArray(value)) return [];
  return value.filter((bot): bot is BotSettings => {
    if (!bot || typeof bot !== 'object') return false;
    const kind = (bot as { kind?: unknown }).kind;
    if (typeof (bot as { id?: unknown }).id !== 'string' || typeof kind !== 'string' || !(kind in BOT_KIND_NAMES)) return false;
    // tokens and the chain are texts: an entry with something else would stop every page that names them
    return ['chainId', 'token', 'tokenIn', 'tokenOut', 'quote'].every((key) => ['string', 'undefined'].includes(typeof (bot as Record<string, unknown>)[key]));
  });
}

/** The saved state of a bot: empty for a new one, undefined if there is one that cannot be read (it knew what was bought). */
export function parseState(text: string | undefined): BotState | undefined {
  if (text === undefined) return emptyState();
  let parsed: unknown;
  try {
    parsed = withoutNulls(JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
  if (!isPlain(parsed)) return undefined;
  const count = (key: 'dayUsd' | 'dayActions' | 'failures') => (Number.isFinite(parsed[key]) ? (parsed[key] as number) : 0);
  return {
    ...emptyState(),
    ...(parsed as Partial<BotState>),
    dayUsd: count('dayUsd'),
    dayActions: count('dayActions'),
    failures: count('failures'),
    prices: Array.isArray(parsed.prices) ? (parsed.prices as [number, number][]).filter((entry) => Array.isArray(entry) && entry.length === 2 && entry.every(Number.isFinite)) : [],
    history: savedEntries<BotAction>(parsed.history, { at: 'number', text: 'string' }),
  };
}

// ------------------------------------------------------------------ decisions

/** Local date of a time ("2026-12-16"), the unit of the day limits. */
export function dayKey(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** The counters of today (a new day starts them at 0). */
export function rollDay(state: BotState, now: number): void {
  const day = dayKey(now);
  if (state.day === day) return;
  state.day = day;
  state.dayUsd = 0;
  state.dayActions = 0;
}

/**
 * Whether an action of `usd` dollars fits the bot's limits today. Without a price (`usd` undefined) only the number
 * of actions counts.
 */
export function limitProblem(bot: BotSettings, state: BotState, usd: number | undefined, now: number): string | undefined {
  rollDay(state, now);
  if (state.dayActions >= MAX_ACTIONS_PER_DAY) return `Heute schon ${MAX_ACTIONS_PER_DAY} Aktionen: der Bot macht morgen weiter.`;
  if (usd === undefined) return undefined;
  if (usd > bot.maxTradeUsd * 1.001) return `${dollarText(usd)} liegt über dem Höchstbetrag je Aktion (${dollarText(bot.maxTradeUsd)}).`;
  if (state.dayUsd + usd > bot.maxDayUsd * 1.001) {
    return `Mit ${dollarText(usd)} käme der Bot heute über seinen Höchstbetrag am Tag (${dollarText(bot.maxDayUsd)}, schon ${dollarText(state.dayUsd)}).`;
  }
  return undefined;
}

/** Room left today and per action (dollars): an action is cut to this. */
export function roomUsd(bot: BotSettings, state: BotState, now: number): number {
  rollDay(state, now);
  return Math.max(0, Math.min(bot.maxTradeUsd, bot.maxDayUsd - state.dayUsd));
}

/** Adds an action to the history; one that was sent counts for the limits of the day (a test does not, nor what the user did by hand). */
export function recordAction(state: BotState, action: BotAction, counts = true): void {
  rollDay(state, action.at);
  if (action.ok && !action.test && counts) {
    state.dayActions++;
    state.dayUsd += action.usd ?? 0;
  }
  state.history.unshift(action);
  if (state.history.length > MAX_HISTORY) state.history.length = MAX_HISTORY;
}

/** Waiting time after failures in a row: 5 min, 15 min, 1 h, 4 h. */
export function backoffMs(failures: number): number {
  const steps = [5, 15, 60, 240];
  return steps[Math.min(Math.max(failures, 1), steps.length) - 1]! * 60_000;
}

/** Next time of a schedule after `now`: the planned time plus whole periods (missed ones are not made up). */
export function nextSchedule(planned: number | undefined, everyHours: number, now: number): number {
  const period = everyHours * 3_600_000;
  if (planned === undefined || !Number.isFinite(planned)) return now + period;
  // whole days keep the time of day on the clock, also across a change to or from summer time (since 1.52.0)
  if (everyHours % 24 === 0) {
    const days = everyHours / 24;
    let next = addLocalDays(planned, days);
    if (next <= now) {
      // a long gap (the phone was off): jump to just before now (one turn short, for an hour of summer time), then on
      const jump = Math.max(0, Math.floor((now - next) / period) - 1);
      if (jump) next = addLocalDays(next, days * jump);
      while (next <= now) next = addLocalDays(next, days);
    }
    return next;
  }
  let next = planned + period;
  if (next <= now) next += Math.ceil((now - next) / period + 1e-9) * period;
  return next;
}

/** The same time of day `days` calendar days later (local time: 09:00 stays 09:00 across summer time). */
export function addLocalDays(at: number, days: number): number {
  const date = new Date(at);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

/** Keeps one price a day (the newest of the day), at most 45 days. */
export function samplePrice(state: BotState, usd: number, now: number): void {
  if (!(usd > 0)) return;
  const day = dayKey(now);
  const last = state.prices[state.prices.length - 1];
  if (last && dayKey(last[0]) === day) last[1] = usd;
  else state.prices.push([now, usd]);
  const cutoff = now - 45 * 86_400_000;
  while (state.prices.length && state.prices[0]![0] < cutoff) state.prices.shift();
}

/** Mean price of the last 30 days, if there are enough days. */
export function meanPrice(state: BotState, now: number): number | undefined {
  const cutoff = now - 30 * 86_400_000;
  const recent = state.prices.filter(([at]) => at >= cutoff);
  if (recent.length < DIP_MIN_SAMPLES) return undefined;
  return recent.reduce((sum, [, usd]) => sum + usd, 0) / recent.length;
}

/**
 * Factor on the savings plan's amount: 1.5 when the price is at least 10 % below its 30-day mean, 0.5 when at least
 * 20 % above, else 1 (and 1 without enough days of prices).
 */
export function dipFactor(price: number, mean: number | undefined): number {
  if (mean === undefined || !(price > 0) || !(mean > 0)) return 1;
  if (price <= mean * 0.9) return 1.5;
  if (price >= mean * 1.2) return 0.5;
  return 1;
}

/** "12 Stunden", "1 Tag", "1 Stunde". */
export function remindText(hours: number): string {
  if (hours >= 24 && hours % 24 === 0) return hours === 24 ? '1 Tag' : `${hours / 24} Tage`;
  return hours === 1 ? '1 Stunde' : `${hours} Stunden`;
}

/** Hours before a buy a new savings plan reminds of it: half a day, or less with buys close together. */
export function defaultRemindHours(everyHours: number): number {
  return everyHours >= 24 ? 12 : everyHours >= 12 ? 3 : everyHours >= 4 ? 1 : 0;
}

/** Hours before a buy the plan reminds of it (plans from before 1.52.0, without a choice, remind as a new one would). */
export function remindHoursOf(bot: DcaBot): number {
  const hours = bot.remindHours ?? defaultRemindHours(bot.everyHours);
  return hours < bot.everyHours ? hours : 0;
}

/** The next `count` buys of a savings plan from its next turn (for the card: the exact dates). */
export function dcaTurns(bot: DcaBot, nextAt: number, count: number): number[] {
  const days = bot.everyHours % 24 === 0 ? bot.everyHours / 24 : 0;
  return Array.from({ length: Math.max(0, count) }, (_, k) => (days ? addLocalDays(nextAt, k * days) : nextAt + k * bot.everyHours * 3_600_000));
}

/** Missing money is told this long before a buy at the latest (with a reminder further ahead, from then). */
export const DCA_SHORT_WARN_MS = 24 * 3_600_000;
/** A savings plan reads its money at most this often while it waits. */
export const DCA_FUNDS_LOOK_MS = 30 * 60_000;
/** Missing money is told at most once in this time (a plan that buys every hour would else tell every hour). */
export const DCA_SHORT_REPEAT_MS = 12 * 3_600_000;

/** Buys that `have` covers at `need` a buy (a tiny rest under a thousandth does not make a buy miss). */
export function dcaCovers(have: number, need: number): number {
  if (!(need > 0)) return 0;
  return Math.max(0, Math.floor(have / need + 1e-9));
}

/** When a savings plan looks at its money and reminds: the reminder's time and the start of the warning of missing money. */
export function dcaWatchTimes(bot: DcaBot, nextAt: number): { remindAt?: number; warnFrom: number } {
  const hours = remindHoursOf(bot);
  const remindAt = hours > 0 ? nextAt - hours * 3_600_000 : undefined;
  return { remindAt, warnFrom: Math.min(nextAt - DCA_SHORT_WARN_MS, remindAt ?? Infinity) };
}

/** What a savings plan tells before a buy: nothing, the reminder, or that money is missing. */
export function dcaNotice(bot: DcaBot, state: BotState, funds: DcaFunds | undefined, now: number): 'remind' | 'short' | undefined {
  const nextAt = state.nextAt;
  if (nextAt === undefined || nextAt <= now || bot.mode === 'test' || !bot.enabled) return undefined;
  const { remindAt, warnFrom } = dcaWatchTimes(bot, nextAt);
  const short = funds !== undefined && funds.covers < 1;
  if (short && now >= warnFrom && state.shortToldFor !== nextAt && (state.shortToldAt === undefined || now - state.shortToldAt >= DCA_SHORT_REPEAT_MS)) return 'short';
  if (remindAt !== undefined && now >= remindAt && state.remindedFor !== nextAt && !short) return 'remind';
  return undefined;
}

/**
 * When a savings plan wants to look next: at its buy, at the reminder before it, and inside the day before the buy
 * every half hour while money is missing (every three hours while it reaches), to see a top-up in time.
 */
export function dcaNextLook(bot: DcaBot, state: BotState, now: number): number {
  const nextAt = state.nextAt ?? now;
  // the test mode tells nothing ahead: it looks at its turn (its card reads the money at the looks of the other bots)
  if (nextAt <= now || bot.mode === 'test') return nextAt;
  const { remindAt, warnFrom } = dcaWatchTimes(bot, nextAt);
  let at = nextAt;
  if (remindAt !== undefined && state.remindedFor !== nextAt) at = Math.min(at, Math.max(remindAt, now));
  const funds = state.funds;
  const every = funds && funds.covers < 1 ? DCA_FUNDS_LOOK_MS : DCA_FUNDS_LOOK_MS * 6;
  const fundsAt = !funds ? now : funds.at < warnFrom ? warnFrom : funds.at + every;
  at = Math.min(at, Math.max(fundsAt, now));
  // its waiting money: whether something lies idle in the wallet
  if (parks(bot) || state.vault) at = Math.min(at, Math.max(state.parkLookAt ?? now, now));
  return at;
}

/** "Frei im Wallet: 250 USDC, reicht für 2 Käufe (der letzte morgen 14:00)." / "Zu wenig USDC …". `when(at)`: a time in words. */
export function dcaFundsText(bot: DcaBot, funds: DcaFunds, nextAt: number | undefined, when: (at: number) => string): string {
  const have = `${amountLabel(trimNumber(funds.have))} ${funds.symbol}`;
  const need = `${amountLabel(trimNumber(funds.need))} ${funds.symbol}`;
  if (funds.covers < 1) {
    const missing = `${amountLabel(trimNumber(Math.max(0, funds.need - funds.have)))} ${funds.symbol}`;
    return `Zu wenig ${funds.symbol} für den nächsten Kauf${nextAt !== undefined ? ` (${when(nextAt)})` : ''}: frei sind ${have}, ein Kauf braucht ${need}. Es fehlen ${missing}; ohne Nachschub lässt er den Kauf aus.`;
  }
  const last = nextAt !== undefined ? dcaTurns(bot, nextAt, funds.covers).pop() : undefined;
  const reach = funds.covers === 1 ? 'reicht nur noch für den nächsten Kauf' : `reicht für ${funds.covers} Käufe${last !== undefined ? ` (der letzte: ${when(last)})` : ''}`;
  return `${funds.parked ? `Frei: ${have} (davon ${amountLabel(trimNumber(funds.parked))} im Vault)` : `Frei im Wallet: ${have}`}, ${reach}.`;
}

/** A number of whole tokens for the texts: 2 decimals from 100 on, 4 from 1, else 4 significant digits ("12.5", "0.000123"). */
function trimNumber(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  const digits = value >= 100 ? 2 : value >= 1 ? 4 : Math.min(8, 3 - Math.floor(Math.log10(value)));
  return value.toFixed(digits).replace(/\.?0+$/, '');
}

export interface OrderCheck {
  /** The condition holds now. */
  holds: boolean;
  /** Fire now: it held at the check before too (one price alone never fires an order). */
  fire: boolean;
  /** Trailing stop: the price it sells at, from the highest price so far. */
  stopUsd?: number;
}

/**
 * Whether a price order fires at `price` (dollars). The condition must hold at two checks in a row: one strange
 * price (a pool pushed for a block, a lagging node) does not fire it. Updates the trailing stop's highest price.
 */
export function checkOrder(bot: OrderBot, state: BotState, price: number, now: number): OrderCheck {
  let holds: boolean;
  let stopUsd: number | undefined;
  switch (bot.type) {
    case 'alarm-above':
    case 'take-profit':
      holds = price >= bot.priceUsd;
      break;
    case 'alarm-below':
    case 'limit-buy':
    case 'stop-loss':
      holds = price <= bot.priceUsd;
      break;
    case 'trailing': {
      state.peakUsd = Math.max(state.peakUsd ?? price, price);
      stopUsd = state.peakUsd * (1 - bot.trailPercent / 100);
      holds = price <= stopUsd;
      break;
    }
  }
  // an order that fired already (cut into several actions) sells on without waiting again
  if (holds && state.orderLeft !== undefined) return { holds, fire: true, stopUsd };
  return { holds, fire: confirmed(state, holds, now), stopUsd };
}

/** The condition held at a check before as well, at least half a check interval ago: it fires now. */
function confirmed(state: BotState, holds: boolean, now: number, apartMs = ORDER_CHECK_MS / 2): boolean {
  if (!holds) {
    state.armedAt = undefined;
    return false;
  }
  const fire = state.armedAt !== undefined && now - state.armedAt >= apartMs;
  if (state.armedAt === undefined) state.armedAt = now;
  return fire;
}

/**
 * Whether the protection of a position fires at `price` (dollars) of its token: at or below the limit, or at or
 * below its highest price less `trailPercent` (kept in `peakUsd`). Like a price order, only when it held at two
 * checks in a row. `stopUsd` is the price it fires at.
 */
export function checkGuard(bot: GuardBot, state: BotState, price: number, now: number): OrderCheck {
  let stopUsd: number;
  if (bot.trigger === 'trailing') {
    state.peakUsd = Math.max(state.peakUsd ?? price, price);
    stopUsd = state.peakUsd * (1 - bot.trailPercent / 100);
  } else stopUsd = bot.priceUsd;
  const holds = price <= stopUsd;
  return { holds, fire: confirmed(state, holds, now), stopUsd };
}

/**
 * How much the position lost, in percent of the money in it (negative: it gained). Since the protection was set: from
 * the result and the value it had then (kept in `state.lossBase`), with what was put in later.
 */
export function guardLoss(bot: GuardBot, state: BotState, result: GuardResult, now: number): { percent: number; amount: number } | undefined {
  if (bot.lossFrom !== 'now') return result.percent === undefined ? undefined : { percent: -result.percent, amount: result.amount };
  // moved to another pool: its new record is joined with the old one within minutes; until then nothing is known
  if (state.lossBase && (result.since ?? 0) > state.lossBase.at) {
    if (now - result.since! < RECORD_JOIN_MS) return undefined;
    state.lossBase = undefined;
  }
  state.lossBase ??= { at: now, amount: result.amount, value: result.value, payout: result.payout };
  const { lossBase } = state;
  const amount = result.amount - lossBase.amount;
  const money = lossBase.value + Math.max(0, lossBase.payout - result.payout);
  return money > 0 ? { percent: (-amount / money) * 100, amount } : undefined;
}

/** Which limit of the loss trigger a result has reached (`percent`: what was lost, negative what was gained). */
export function guardReached(bot: GuardBot, percent: number): 'loss' | 'gain' | undefined {
  if (percent >= (bot.lossPercent ?? Infinity) - 1e-9) return 'loss';
  return -percent >= (bot.gainPercent ?? Infinity) - 1e-9 ? 'gain' : undefined;
}

/** "10 % Verlust", "20 % Gewinn" or both with "oder". */
export function guardLimits(bot: GuardBot): string {
  return [bot.lossPercent === undefined ? '' : `${percentText(bot.lossPercent)} Verlust`, bot.gainPercent === undefined ? '' : `${percentText(bot.gainPercent)} Gewinn`].filter(Boolean).join(' oder ');
}

/** "10 % verloren", "20 % gewonnen" or both with "oder". */
function guardWon(bot: GuardBot): string {
  return [bot.lossPercent === undefined ? '' : `${percentText(bot.lossPercent)} verloren`, bot.gainPercent === undefined ? '' : `${percentText(bot.gainPercent)} gewonnen`].filter(Boolean).join(' oder ');
}

/**
 * Whether the loss trigger fires: like the prices, only when it held at two checks in a row, here so far apart that a
 * price that jumped for one block does not close a position.
 */
export function checkGuardLoss(bot: GuardBot, state: BotState, loss: { percent: number }, now: number): OrderCheck {
  const holds = guardReached(bot, loss.percent) !== undefined;
  return { holds, fire: confirmed(state, holds, now, LOSS_CONFIRM_MS) };
}

/** "Verlust 3,2 % (−32,10 $) seit Beginn · löst bei 5 % aus" */
export function guardLossNote(bot: GuardBot, loss: { percent: number; amount: number }, check: OrderCheck, base?: { at: number }): string {
  const part = Math.abs(Math.round(loss.percent * 100) / 100);
  const amount = signed(loss.amount, dollarText(Math.abs(loss.amount)));
  // (a cent up or down is neither)
  const result = part ? `${loss.percent > 0 ? 'Verlust' : 'Gewinn'} ${percentText(part)} (${amount})` : `Ohne Gewinn oder Verlust${Math.abs(loss.amount) >= 0.005 ? ` (${amount})` : ''}`;
  const since = base ? `seit ${new Date(base.at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}` : 'seit Beginn';
  return `${result} ${since} · löst bei ${guardLimits(bot)} aus${check.holds && !check.fire ? ' · erfüllt, wird bei der nächsten Prüfung bestätigt' : ''}`;
}

/** What the protection waits for, for its card ("O 0,9120 $ · löst bei 0,80 $ aus"). */
export function guardNote(bot: GuardBot, symbol: string, price: number, check: OrderCheck, peakUsd?: number): string {
  const now = `${symbol} ${priceUsdText(price)}`;
  const rule =
    bot.trigger === 'trailing'
      ? `Höchstkurs ${priceUsdText(peakUsd ?? price)}, löst bei ${priceUsdText(check.stopUsd ?? price)} aus`
      : `löst bei ${priceUsdText(bot.priceUsd)} oder darunter aus`;
  return `${now} · ${rule}${check.holds && !check.fire ? ' · erfüllt, wird bei der nächsten Prüfung bestätigt' : ''}`;
}

/** Dollars of the gas coin to buy on a chain: none while it has at least `minUsd`, else up to `targetUsd`. */
export function gasTopUpUsd(currentUsd: number, bot: Pick<GasBot, 'minUsd' | 'targetUsd'>): number {
  if (currentUsd >= bot.minUsd) return 0;
  return Math.max(0, bot.targetUsd - currentUsd);
}

/** A vault the yield bot may use, with the yield it counts. */
export interface VaultChoice {
  id: string;
  name: string;
  protocol: string;
  /** The yield the bot compares (percent a year). */
  apy: number;
  tvlUsd: number;
}

export type YieldStep =
  | { kind: 'stay'; note: string }
  | { kind: 'deposit'; into: VaultChoice }
  | { kind: 'move'; from: string; into: VaultChoice; gain: number };

/**
 * What the yield bot does with its vault: deposit the idle amount (into the vault it parks in, or the best one
 * when it parks in none), or move everything once another vault earned clearly more (`minAdvantage` points) for a
 * day and the extra yield of a month pays the gas several times. `parkedUsd` is what lies in the current vault.
 */
export function yieldStep(args: {
  bot: Pick<YieldBot, 'minAdvantage'>;
  state: BotState;
  choices: readonly VaultChoice[];
  idleUsd: number;
  parkedUsd: number;
  moveGasUsd: number;
  now: number;
}): YieldStep {
  const { bot, state, choices, idleUsd, parkedUsd, moveGasUsd, now } = args;
  const best = [...choices].sort((a, b) => b.apy - a.apy || b.tvlUsd - a.tvlUsd)[0];
  const parked = state.vault && parkedUsd >= YIELD_MIN_USD ? state.vault : undefined;
  const current = parked ? choices.find((choice) => choice.id === parked.id) : undefined;
  if (!best) return { kind: 'stay', note: 'Kein passender Vault in den Daten des Pool-Finders.' };
  let note: string | undefined;
  const forget = () => {
    state.betterId = undefined;
    state.betterSince = undefined;
  };
  if (parked && best.id !== parked.id) {
    // a vault that left the list (TVL fell, no longer offered) is left for the best one at once
    const lead = best.apy - (current?.apy ?? 0);
    if (current === undefined || lead >= bot.minAdvantage) {
      if (state.betterId !== best.id) {
        state.betterId = best.id;
        state.betterSince = now;
      }
      const gain = ((parkedUsd + idleUsd) * lead) / 100 / 12;
      const waited = current === undefined || now - (state.betterSince ?? now) >= YIELD_BETTER_FOR_MS;
      if (waited && gain >= moveGasUsd * 3) return { kind: 'move', from: parked.id, into: best, gain };
      note = waited
        ? `${best.name} bringt ${points(lead)} mehr, aber im Monat (≈ ${dollarText(gain)}) nicht genug für das Gas des Wechsels.`
        : `${best.name} bringt gerade ${points(lead)} mehr; der Bot wechselt, wenn das einen Tag lang hält.`;
    } else forget();
  } else forget();
  if (idleUsd >= YIELD_MIN_USD) {
    // one vault at a time: what lies in a vault that left the list is moved first, not split
    if (parked && !current) return { kind: 'stay', note: note ?? 'Wartet auf den Wechsel des Vaults.' };
    return { kind: 'deposit', into: current ?? best };
  }
  return { kind: 'stay', note: note ?? (current ? `Geparkt in ${current.name} (${percentText(current.apy)}).` : 'Nichts zu parken.') };
}

export interface MerklClaimable {
  token: string;
  symbol: string;
  decimals: number;
  /** Cumulative amount of the tree (what the claim names) and what is claimable now. */
  amount: bigint;
  claimable: bigint;
  price?: number;
  proofs: string[];
}

/** Rewards worth claiming: each at least 0.10 $ (or without a price), together at least `minUsd`. */
export function claimSelection(rewards: readonly MerklClaimable[], minUsd: number): { take: MerklClaimable[]; usd: number } {
  const take = rewards.filter((reward) => reward.claimable > 0n && (reward.price === undefined || valueUsd(reward) >= 0.1));
  const usd = take.reduce((sum, reward) => sum + valueUsd(reward), 0);
  return usd >= minUsd && take.length ? { take, usd } : { take: [], usd };
}

export function valueUsd(reward: Pick<MerklClaimable, 'claimable' | 'decimals' | 'price'>): number {
  if (reward.price === undefined) return 0;
  return (Number(reward.claimable) / 10 ** reward.decimals) * reward.price;
}

// ------------------------------------------------------------------ texts

/** What a savings plan buys: its token, or the basket with its tokens. */
export function dcaTarget(bot: DcaBot): string {
  if (!bot.basket) return tokenLabel(bot, bot.tokenOut);
  const names = bot.basket.map((part) => tokenLabel(bot, part.token));
  return `Korb (${names.length > 4 ? `${names.slice(0, 3).join(', ')} und ${names.length - 3} weitere` : names.join(', ')})`;
}

/** Symbol of a token of the bot (saved with it), else a short address. */
export function tokenLabel(bot: Pick<BotCommon, 'labels'>, token: BotToken): string {
  const label = bot.labels?.[token.toLowerCase()];
  if (label) return label;
  return token === NATIVE ? 'Gas-Coin' : `${token.slice(0, 6)}…${token.slice(-4)}`;
}

/**
 * An amount typed into a bot's form as the bot stores it: "1.000" (German thousands) is "1000", "1.234,5" and
 * "1234,5" are "1234.5", "0.5" stays. Like the number fields of the app (parseDecimal): a dot before exactly three
 * digits groups thousands. Text that is no amount comes back without spaces (checkBot refuses it).
 */
export function normalizeAmount(text: string): string {
  let t = text.replace(/\s/g, ''); // \s covers the no-break spaces of copied numbers too
  const comma = t.lastIndexOf(',');
  const dot = t.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) t = comma > dot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (comma >= 0) {
    if (t.indexOf(',') === comma) t = t.replace(',', '.');
  } else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return t;
}

/**
 * An amount as a bot keeps it, plain text with a dot: "1.234" is one and a bit there, never a thousand. (Reading it with
 * `normalizeAmount` again, as up to 2.0.0, bought a thousand times as much for amounts with exactly three decimals.)
 * Bots from before 1.64.0 kept what was typed: a comma, or thousands in groups, still tell those apart.
 */
export function storedAmount(text: string): string {
  const t = text.replace(/\s/g, '');
  return t.includes(',') || t.indexOf('.') !== t.lastIndexOf('.') ? normalizeAmount(t) : t;
}

/** The amount in a form's field as a number while it is typed ("12,"), for what stands beside it; 0: none ("1e99", "-5"). */
export function amountSoFar(text: string): number {
  const amount = normalizeAmount(text);
  return /^(\d+\.?\d*|\.\d+)$/.test(amount) ? Number(amount) : 0;
}

/** A stored amount to read ("45403.5" → "45.403,5"), digit for digit. */
export function amountLabel(text: string): string {
  const amount = storedAmount(text);
  if (!/^\d+(\.\d+)?$/.test(amount)) return text;
  const [whole, fraction] = amount.split('.') as [string, string | undefined];
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return fraction ? `${grouped},${fraction}` : grouped;
}

/** A stored amount for a form field: decimal comma, no thousands dots ("45403.5" → "45403,5"). */
export function amountInput(text: string): string {
  return storedAmount(text).replace('.', ',');
}

/** One line on what the bot does ("50 USDC → WETH täglich"). */
export function botSummary(bot: BotSettings): string {
  switch (bot.kind) {
    case 'dca':
      return (
        `${amountLabel(bot.amount)} ${tokenLabel(bot, bot.tokenIn)} → ${dcaTarget(bot)} ${everyText(bot.everyHours)}` +
        (bot.maxPriceUsd > 0 ? `, nur bis ${priceUsdText(bot.maxPriceUsd)}` : '') +
        (bot.dipBoost ? ', mehr bei Rücksetzern' : '')
      );
    case 'order': {
      const token = tokenLabel(bot, bot.token);
      const quote = tokenLabel(bot, bot.quote);
      switch (bot.type) {
        case 'alarm-above':
          return `Meldet, wenn ${token} über ${priceUsdText(bot.priceUsd)} steigt`;
        case 'alarm-below':
          return `Meldet, wenn ${token} unter ${priceUsdText(bot.priceUsd)} fällt`;
        case 'limit-buy':
          return `Kauft ${token} für ${amountLabel(bot.buyAmount)} ${quote}, sobald ${token} höchstens ${priceUsdText(bot.priceUsd)} kostet`;
        case 'take-profit':
          return `Verkauft ${percentText(bot.sellPercent)} der ${token} in ${quote}, sobald ${token} ${priceUsdText(bot.priceUsd)} erreicht`;
        case 'stop-loss':
          return `Verkauft ${percentText(bot.sellPercent)} der ${token} in ${quote}, wenn ${token} auf ${priceUsdText(bot.priceUsd)} fällt`;
        case 'trailing':
          return `Verkauft ${percentText(bot.sellPercent)} der ${token} in ${quote}, wenn ${token} ${percentText(bot.trailPercent)} unter seinen Höchstkurs fällt`;
      }
      break;
    }
    case 'gas':
      return `Kauft Gas nach, sobald es unter ${dollarText(bot.minUsd)} fällt (bis ${dollarText(bot.targetUsd)})`;
    case 'yield':
      return `Parkt ${tokenLabel(bot, bot.token)} ${bot.chainId === SOLANA_CHAIN ? 'bei Jupiter Lend' : 'im besten Vault'}${bot.keep.trim() ? `, ${amountLabel(bot.keep)} ${tokenLabel(bot, bot.token)} bleiben im Wallet` : ''}`;
    case 'harvest':
      return (
        `Holt Merkl-Rewards ab ${dollarText(bot.minUsd)} ab, ${everyText(bot.everyHours)}` +
        (bot.target === 'stable' ? ', tauscht in einen Stablecoin' : bot.target === 'native' ? ', tauscht in den Gas-Coin' : '')
      );
    case 'guard': {
      const token = tokenLabel(bot, bot.token);
      const when =
        bot.trigger === 'loss'
          ? `sie ${guardWon(bot)} hat (${bot.lossFrom === 'now' ? 'ab dem Einschalten' : 'ab Beginn'}, mit Rebalances und Rewards)`
          : bot.trigger === 'trailing'
            ? `${token} ${percentText(bot.trailPercent)} unter seinen Höchstkurs fällt`
            : `${token} auf ${priceUsdText(bot.priceUsd)} fällt`;
      return `Löst ${bot.pair} auf, wenn ${when}${bot.zap ? `, und tauscht alles in ${tokenLabel(bot, bot.zap)}` : bot.sell ? `, und tauscht in ${tokenLabel(bot, bot.other)}` : ''}`;
    }
    case 'switch':
      return `Zieht ${bot.pair} in einen besseren Pool um${bot.crossChain ? ', auch auf andere Chains' : ''} (ab ${String(bot.minAdvantage).replace('.', ',')} Punkten mehr APR)`;
    case 'trader':
      return `${tokenLabel(bot, bot.token)}/${tokenLabel(bot, bot.quote)} ${bot.method === 'cycle' ? 'nach Marktzyklen' : `mit ${candleText(bot.timeframe)}`}, Budget ${dollarText(bot.budgetUsd)}`;
    case 'portfolio':
      if (bot.venue === 'perps') return `${bot.coins.join(', ')} auf Hyperliquid, Hebel ${String(perpsLeverage(bot)).replace('.', ',')}×${bot.shorts ? ' mit Shorts' : ''}, Budget ${dollarText(bot.budgetUsd)}`;
      return `${bot.coins.join(', ')} über ${bot.chains.length} ${bot.chains.length === 1 ? 'Chain' : 'Chains'}, Budget ${dollarText(bot.budgetUsd)}`;
    case 'carry':
      return `Funding von ${bot.coins.join(', ')} auf Hyperliquid, Short ${bot.leverage}×, Budget ${dollarText(bot.budgetUsd)}`;
  }
  return BOT_KIND_NAMES[(bot as BotSettings).kind];
}

/** How a kind of bot works, for its template and its form: when it looks, what it does, how it protects you. */
export interface BotGuide {
  /** One sentence for the list of templates. */
  short: string;
  when: string;
  what: string;
  safety: string;
  example: string;
  /** Who it is for (and who not). */
  fits: string;
}

export const BOT_GUIDES: Record<BotKind, BotGuide> = {
  carry: {
    short:
      'Verdient das Funding auf Hyperliquid, ohne auf den Kurs zu wetten: hält einen Coin und shortet ihn gleich groß. Gemessen seit 2023 etwa 13 % im Jahr, nie mehr als 1 % Rückgang.',
    when:
      'Liest einmal am Tag das Funding der letzten drei Wochen von BTC, ETH, HYPE und SOL. Bei jedem Durchlauf (im Hintergrund etwa jede Minute) prüft er Kurs, Marge und den Stop an der Börse.',
    what:
      'Wer auf Hyperliquid mit Perps long ist, zahlt den Shorts meist Funding: schon der Grundzins sind 0,01 % je 8 Stunden (11 % im Jahr), in Anstiegen oft viel mehr. Der Bot kauft den Coin im Spot-Konto von HyperCore und shortet den Perp gleich groß: Steigt der Kurs, verliert der Short, was der Coin gewinnt, und umgekehrt. Übrig bleibt das Funding. Er nimmt den Coin, der zuletzt am meisten zahlte, und wechselt nur, wenn ein anderer aufs Kapital mindestens 4 Punkte im Jahr mehr bringt (ein Wechsel kostet etwa 0,3 % des Kapitals). War das Funding seines Coins zuletzt nicht positiv und keins besser, schließt er und wartet mit USDC.',
    safety:
      'Er braucht dein USDC auf HyperCore (Reiter Swap → Bridge, HyperCore). Bei Hebel 2 liegt ein Drittel als Marge im Perps-Konto, zwei Drittel stecken im Coin; bei Hebel 1 je die Hälfte. Bewegt sich der Kurs 25 % (bei Hebel 1: 40 %), gleicht er Marge und Größe neu aus. Dazu hat der Short einen Stop an der Börse, der vor der Liquidation schließt, auch wenn die App schläft; danach verkauft er den Coin. Risiken, die er nicht wegnimmt: Hyperliquid selbst, die Token UBTC, UETH und USOL (von Unit verwahrt), und Zeiten mit niedrigem oder negativem Funding (2026 brachte er nur etwa 5 %).',
    example:
      '1.000 $ mit Hebel 2 in HYPE: 667 $ HYPE im Spot-Konto, 667 $ HYPE short, 333 $ Marge. Bei 15 % Funding im Jahr kommen etwa 100 $ im Jahr (27 Cent am Tag). Mit echten Daten von Juni 2023 bis Dezember 2026: 13,4 % im Jahr (2023 15 %, 2024 19,5 %, 2025 14,6 %, 2026 5,6 %), der größte Rückgang unter 1 %. Immer nur BTC hätte 9,8 % gebracht.',
    fits:
      'Für Geld, das in USDC Zinsen bringen soll, mehr als ein Stablecoin-Vault, ohne Kursrisiko. Nichts für Geld, das du bald brauchst: Ein Wechsel kostet Gebühren, und das Funding kann wochenlang niedrig sein. Kein Bot kann Gewinne versprechen.',
  },
  portfolio: {
    short:
      'Budget freigeben, den Rest macht der Bot: hält Bitcoin, Ethereum und andere große Coins, solange ihr Trend steigt, und verkauft sie, wenn er dreht. Auf allen deinen Chains.',
    when:
      'Rechnet einmal am Tag nach dem Tagesschluss (UTC) mit den Tageskerzen von Hyperliquid. Danach kauft oder verkauft er einen Coin je Durchlauf (im Hintergrund etwa jede Minute), bis alles stimmt.',
    what:
      'Jeder Coin bekommt einen Anteil des Kapitals: ruhige Coins (Gold, Bitcoin) mehr, stark schwankende weniger, nach der Schwankung der letzten 60 Tage und höchstens das Doppelte des gleichen Anteils. Davon hält er so viel, wie der Kurs über seinen Durchschnitten von 40, 80 und 160 Tagen liegt: über allen den ganzen Anteil, über zwei davon zwei Drittel, über einem ein Drittel, unter allen nichts. Die Seite eines Durchschnitts wechselt erst, wenn der Kurs 2 % darüber oder darunter schließt; so kauft und verkauft er nicht bei jedem Wackeln. Mit dem Risiko „Ruhig“ nimmt er weniger von Coins, die stark schwanken, mit „Normal“ den vollen Anteil; wechseln kannst du jederzeit auf seiner Seite. Gekauft wird auf der Chain, auf der dein Wallet Stablecoins und Gas hat; fehlen sie dort, wo es den Coin gibt, schickt er Stablecoins über Relay hin. Was nicht in Coins steckt, parkt er auf Wunsch in einem großen Stablecoin-Vault und verdient Zinsen; vor einem Kauf holt er das Nötige heraus. Wahlweise hält er die Coins als Perps auf Hyperliquid, mit Hebel (1 bis 3×) und auf Wunsch short im Abwärtstrend. Je Coin zeigt die Karte eine Analyse mit Fibonacci-Stufen, Unterstützung und Widerstand, RSI, MACD, ADX, Bollinger und dem Funding auf Hyperliquid, dazu die Bitcoin-Marktlage; sie entscheiden nicht mit.',
    safety:
      'Er handelt nur mit seinem Budget und dem, was er damit verdient; andere Bots fassen seine Coins nicht an. Sein Geld kommt aus dem Stablecoin, den du unter „Geld aus“ wählst (etwa USDC auf Base); die Karte zeigt, was im Wallet für ihn zurückgelegt ist. Er ändert einen Coin erst, wenn das Ziel ein Viertel des gleichen Anteils entfernt ist (weniger Tausche), und nie unter 10 $: Mit weniger als 10 $ je Coin kauft er also kaum etwas. Fällt sein Kapital um den eingestellten Rückgang unter den Höchststand, verkauft er alles und nimmt kein echtes Geld mehr, bis du es erlaubst. Auf DEXen nur Kaufen und Verkaufen; Hebel und Short nur, wenn du „Hyperliquid Perps“ wählst (Hebel bis 3×, über 1× nur mit „Ruhig“, mit einem Stop an der Börse je Position).',
    example:
      '1.000 $ auf 9 Coins: gleich verteilt wären es 111 $ je Coin; nach der Schwankung bekam Gold (PAXG) im Dezember 2026 222 $, BTC 111 $ und UNI 73 $. Steht BTC über allen drei Durchschnitten, hält er BTC für seinen ganzen Anteil; fällt der Kurs unter den 40-Tage-Schnitt, verkauft er ein Drittel davon. Mit echten Kursen von Juli 2021 bis Dezember 2026: „Ruhig“ +107 % bei höchstens 29 % Rückgang, „Normal“ +142 % bei 42 %; mit 4 % Zinsen auf das freie Geld +141 bzw. +177 %; die Coins nur zu halten +58 % bei 79 % Rückgang.',
    fits:
      'Für alle, die Geld in Krypto halten wollen, aber nicht jeden Absturz mitmachen. In einem starken Anstieg verdient er weniger als bloßes Halten, weil er erst kauft, wenn der Trend steht. Kein Bot kann Gewinne versprechen.',
  },
  trader: {
    short:
      'Handelt einen Coin nach dem Marktzyklus: dabei, solange der Trend des Coins und der von Bitcoin nach oben zeigen, sonst im Stablecoin. Bringt Erfahrung aus 63 Coins seit 2014 mit, lernt jede Woche dazu, benennt die Ursache jedes Verlusts und steigt Level für Level auf: Road to Glory.',
    when:
      'Rechnet einmal am Tag nach dem Tagesschluss (gegen 1 oder 2 Uhr nachts). Den Notstopp einer offenen Position prüft er bei jedem Durchlauf (im Hintergrund etwa jede Minute).',
    what:
      'Kauft den Coin mit dem Stablecoin, wenn beide Kurse über mindestens zwei ihrer Durchschnitte von 40, 80 und 160 Tagen liegen und diese Marktphase bisher etwas brachte. Verkauft, wenn der Trend bricht oder Bitcoins Zyklus kippt. Jede Woche lernt er aus zwölf großen Coins dazu und prüft Gegenmittel für seine häufigsten Fehler. Wer mag, wählt statt der Zyklen die 344 bekannten Einstiege von früher (zum Zuschauen: gemessen verloren sie).',
    safety:
      'Er handelt nur mit dem Budget, das du ihm zuweist, und beginnt auf dem Papier. Echtes Geld erst ab Level Trader (20 Trades im eigenen Buch samt Rückblick, zu 95 % sicher besser als Zufall, Profitfaktor 1,3), dann mit einem Teil des Budgets. Nur Kaufen und Verkaufen, kein Hebel, kein Leerverkauf. Liegt das Buch nach einem Verlust zu weit unter dem Höchststand, stoppt das echte Geld, bis du ihn neu startest.',
    example:
      'ETH gegen USDC mit einem Budget von 500 $: der Bot spielt zuerst die letzten Jahre durch und zeigt sein Buch gegen Halten. Gibt das Buch es her, kauft er im Aufwärtstrend mit echtem Geld (zuerst höchstens 125 $ je Trade), sonst auf dem Papier. Gewinne erhöhen sein Kapital, Verluste senken es.',
    fits:
      'Für alle, die einen großen Coin (BTC, ETH, SOL, BNB …) nicht durch jeden Absturz tragen wollen. Etwa vier Trades im Jahr, rund zwei von drei davon mit kleinem Verlust. Für kleine Coins half es im Schnitt kaum.',
  },
  guard: {
    short: 'Stop-Loss und Gewinnmitnahme für eine Position: löst sie auf, wenn sie zu viel verloren oder genug gewonnen hat (mit allen Rebalances, Gebühren und Rewards) oder ein Token zu stark fällt, und tauscht in den Stablecoin.',
    when:
      'Prüft bei jedem Durchlauf (im Hintergrund etwa jede Minute) den Kurs, höchstens 5 Sekunden alt. Er löst aus, wenn die Grenze bei zwei Prüfungen mindestens 10 Sekunden auseinander erreicht ist; bis dahin wartet ein automatischer Rebalance der Position. Bei „Gewinn & Verlust“ zählt das Ergebnis der Position statt des Kurses, und die zwei Prüfungen liegen mindestens 30 Sekunden auseinander.',
    what:
      'Nimmt die Position aus Gauge oder Farm, zieht die ganze Liquidität ab, holt Gebühren und Rewards und tauscht den fallenden Token in den anderen (meist den Stablecoin). „Gewinn & Verlust“ tauscht immer in einen Dollar-Token, auch wenn das Paar keinen hat. Danach verwaltet die App die Position nicht mehr und stellt sie nicht neu auf; sie steht unter „Beendete Positionen“.',
    safety:
      'Handelt auch über der Gasgrenze der Chain. Läge der Tausch mehr als 5 % unter dem Marktkurs (zu dünner Pool), bleibt der Token im Wallet und du bekommst eine Meldung. In der Mindest-Stakezeit eines Aero-Gauges verfallen die offenen AERO.',
    example: 'O/USDC mit Grenze 0,80 $ für O: fällt O darauf, liegt danach alles als USDC im Wallet, statt dass jeder Rebalance weiteres USDC in O tauscht. Oder mit 10 % Verlust und 20 % Gewinn: Was zuerst kommt, beendet die Position in USDC.',
    fits:
      'Für Positionen mit einem schwankenden Token gegen einen Stablecoin. Ein Rebalance in einem fallenden Markt kauft jedes Mal mehr vom fallenden Token: der Schutz begrenzt diesen Verlust.',
  },
  switch: {
    short: 'Zieht eine Position von selbst in einen klar besseren Pool desselben Paars um (andere Gebührenstufe oder DEX), wenn sich der Umzug nach Kosten deutlich lohnt.',
    when:
      'Prüft alle 30 Minuten die Liste des Pool-Finders. Ein anderer Pool muss 24 Stunden am Stück klar besser sein, bevor er umzieht.',
    what:
      'Vergleicht den Pool der Position mit allen Pools desselben Paars auf derselben Chain, die die App verwalten kann (ab 250 Tsd. $ TVL): Zählt ein anderer im Schnitt von 30 Tagen mindestens ein Viertel und die eingestellten Punkte mehr APR, rechnet er, was ein Monat dort mehr bringt. Auf Solana sind das die Pools von Orca, Raydium, Meteora, Byreal und PancakeSwap. Deckt das die Kosten des Umzugs (Gas für Auflösen und Anlegen, Tausch ins neue Verhältnis) dreimal, löst er die Position auf (beide Token bleiben) und legt sie mit genau diesen Token im anderen Pool neu an, mit derselben Breite, Staken und denselben Einstellungen. Ein Positions-Schutz der alten Position gilt danach für die neue.',
    safety:
      'Er nimmt nur, was das Auflösen ausgezahlt hat, nie anderes Geld des Wallets; andere Bots fassen diese Token bis zum Anlegen nicht an. In der Mindest-Stakezeit eines Aero-Gauges wartet er (sonst verfielen die AERO). Klappt das Anlegen nicht, versucht er es wieder; die Token liegen solange im Wallet, du bekommst eine Meldung. Die APR des Pool-Finders ist der Schnitt aller Positionen eines Pools, nicht deine Range: Ein Umzug bringt im Schnitt mehr, nicht in jeder Woche.',
    example:
      'WETH/USDC mit 5.000 $ in einem Pool mit 20 % APR, ein anderer zahlt seit Wochen 32 %: ein Monat bringt dort 50 $ mehr, der Umzug kostet auf Base etwa 8 $ (Gas und Tausch). 50 $ sind mehr als dreimal 8 $: nach 24 Stunden zieht er um.',
    fits:
      'Für Positionen, die länger laufen sollen. Für kleine Positionen oder auf Ethereum (teures Gas) lohnt sich ein Umzug selten; dann wartet er einfach. Mit „Auch auf anderen Chains“ bringt er die Position auch auf eine andere Chain, wenn dasselbe Paar dort lange klar mehr zahlt (oft Aero auf Base, gemessen über 14 Monate): mit Relay, die Gebühren der Bridge zählen mit.',
  },
  yield: {
    short: 'Parkt freie Stablecoins im Vault mit dem besten Zins und wechselt, wenn ein anderer klar mehr bringt.',
    when: 'Prüft alle 6 Stunden.',
    what:
      'Wählt aus den Vaults des Vault-Finders, in die die App einzahlen kann: gleicher Token, TVL ab der Grenze, mindestens 14 Tage Daten. Er zählt den niedrigeren Wert aus Grundzins und Schnitt, Rewards nur, wenn eingeschaltet. Eingezahlt wird ab 20 $. Auf Solana (Chain „Solana“) verleiht er die Dollar bei Jupiter Lend, dort gibt es je Token nur diesen einen Ort.',
    safety:
      'Er wechselt erst, wenn ein anderer Vault 24 Stunden lang um den eingestellten Vorsprung besser ist und der Mehrertrag eines Monats mindestens das Dreifache des Gases ist. Ein Wechsel nimmt das schon Geparkte ganz mit, neues Geld aus dem Wallet nur im Rahmen der Limits. „Bleibt im Wallet“ und den Rest der Positionen rührt er nicht an.',
    example: '1.000 USDC zu 6 % statt untätig im Wallet: etwa 5 $ im Monat.',
    fits: 'Für Stablecoins, die länger untätig im Wallet liegen. Geld in Positionen betrifft er nicht.',
  },
  harvest: {
    short: 'Holt Merkl-Rewards ab (z. B. aus Morpho-Vaults oder Pools mit Kampagnen) und tauscht sie auf Wunsch.',
    when: 'Prüft jede gewählte Chain im eingestellten Abstand.',
    what:
      'Fragt Merkl nach offenen Rewards, prüft sie am Vertrag und holt alles ab der Mindestsumme in einer Transaktion. Danach tauscht er in einen Stablecoin oder den Gas-Coin, oder er behält die Token.',
    safety: 'Er holt nur ab, wenn der Stand von Merkl zum Vertrag passt. Getauscht wird nur, was das Abholen gebracht hat, innerhalb der Limits.',
    example: 'Ein Morpho-Vault zahlt MORPHO: der Bot holt sie einmal am Tag ab, sobald sie 5 $ wert sind, und tauscht sie in USDC.',
    fits: 'Nur wenn du Merkl-Rewards bekommst. AERO, PHAR, BLACK und THE deiner Positionen holt der Rebalancer selbst ab (Compound).',
  },
  dca: {
    short: 'Kauft in festen Abständen für einen festen Betrag: einen Token oder deinen eigenen Korb aus ETFs, Aktien, Edelmetallen und Krypto, gleichmäßig oder nach deiner Aufteilung.',
    when: 'Der erste Kauf kommt bei der ersten Prüfung nach dem Anlegen, danach im gewählten Abstand. Verpasste Termine (Handy aus) holt er nicht nach. Auf Wunsch erinnert er vorher (z. B. 12 Stunden vor dem Kauf) und sagt, ob das Guthaben reicht.',
    what:
      'Mit „Korb aus mehreren“ stellst du bis zu zwölf Token frei zusammen: gleichmäßig verteilt oder jeder mit eigenem Anteil, auf Wunsch gleicht jeder Kauf aus, was zurückliegt. Von selbst verkauft er nie; mit „Verkaufen“ auf seiner Seite gibst du alles oder einen Teil zurück, was das kostet, steht vorher da. Kaufen kann er alles, was auf der Chain handelt, auch wenn du es noch nicht hast: Im Formular suchst du nach ETF, Aktie, Metall oder Korb, oder du tippst unter „Finden“ bei „ETFs, Aktien“ auf „Sparplan“. Was ein Kauf kostet (Gebühr, Kurs des Tauschs, Gas, Hook- und Transfergebühren), steht groß im Formular, bevor du ihn anlegst. Tauscht den Betrag über den besten Weg (direkte Pools aller DEXe, KyberSwap, Velora). Mit „Mehr bei Rücksetzern“ kauft er das 1,5-Fache, wenn der Kurs mindestens 10 % unter dem Schnitt der letzten 30 Tage liegt, und die Hälfte, wenn er 20 % darüber liegt (sobald er 7 Tageskurse kennt). Nachgerechnet (Dezember 2026, BTC, ETH, SOL, BNB, LINK, AVAX ab 2021 bis 2025, täglich und wöchentlich): im Mittel 1 bis 2,5 % günstigerer Durchschnittskurs, nur in sehr steilen Anstiegen teurer (SOL 2021).',
    safety: 'Über der Kaufgrenze und bei zu wenig Guthaben lässt er den Kauf aus. Verlöre der Tausch mehr als 2 % (oder deine Slippage plus 1 %), kauft er nicht, ebenso automatisch ohne verlässlichen Kurs. Fehlt Geld, meldet er das schon bis zu einen Tag vor dem Kauf, damit du nachfüllen kannst. Das Gas darf höchstens 5 % des Betrags kosten. Der Betrag wird auf die Limits je Aktion und je Tag gekürzt.',
    example: '50 USDC wöchentlich in ETH: nach einem Jahr 2.600 USDC, verteilt auf 52 Kurse statt alles an einem Tag.',
    fits: 'Für langfristiges Ansparen in einen Token, an den du glaubst. Er macht keinen Gewinn aus Schwankungen, er glättet nur den Einstiegskurs.',
  },
  order: {
    short: 'Kauf-Limit, Gewinnmitnahme, Stop-Loss, Trailing-Stop oder nur ein Preisalarm, auch für ETFs und Aktien.',
    when: 'Prüft bei jedem Durchlauf (im Hintergrund etwa jede Minute) mit Kursen, die höchstens 5 Sekunden alt sind. Er löst aus, wenn die Bedingung bei zwei Prüfungen mindestens 10 Sekunden auseinander gilt.',
    what:
      'Verkauft den gewählten Anteil eines Tokens im Wallet oder kauft für den eingetragenen Betrag. Große Orders gehen in Schritten innerhalb der Limits, danach ist die Order erledigt. Ein Preisalarm meldet sich einmal und handelt nicht.',
    safety:
      'Token, die in deinen Positionen stecken, verkauft er nie, nur freie Token im Wallet. Stop-Loss und Trailing-Stop handeln auch über der Gasgrenze der Chain und warten nicht auf das Limit des Tages (nur in Schritten von „Höchstens je Aktion“). Verlöre der Tausch mehr als die Slippage, tauscht er nicht.',
    example: 'Trailing-Stop 10 % auf ETH: steigt ETH von 3.000 $ auf 3.600 $, verkauft er bei 3.240 $.',
    fits: 'Für Token, die frei im Wallet liegen. Für Geld in einer Position nimm den Positions-Schutz.',
  },
  gas: {
    short: 'Kauft den Gas-Coin nach, bevor er für Rebalances und Tausche ausgeht.',
    when: 'Prüft alle 10 Minuten die gewählten Chains und handelt auf einer Chain je Durchlauf.',
    what: 'Liegt weniger Gas-Coin als die Untergrenze (in Dollar) im Wallet, kauft er bis zum Ziel nach. Er bezahlt mit dem Stablecoin, von dem am meisten im Wallet liegt.',
    safety: 'Handelt auch über der Gasgrenze der Chain. Das Gas des Kaufs darf höchstens 15 % des Betrags kosten. Ohne Stablecoin im Wallet meldet er sich einmal am Tag.',
    example: 'Untergrenze 3 $, Ziel 10 $: liegt auf Base nur noch ETH für 2 $ im Wallet, kauft er ETH für 8 $.',
    fits: 'Wenn deine Positionen auf Chains mit teurerem Gas laufen. Auf Base kostet ein Rebalance meist nur Cent: dort reichen ein paar Dollar ETH lange.',
  },
};

/** Names of the chains and their gas coins, for the explanations (src/bots.ts imports nothing). */
export interface ExplainContext {
  chainName(chainId: string): string;
  gasSymbol(chainId: string): string;
}

/** What the bot does with its settings, in whole sentences (the card's "Was er tut"). */
export function botExplanation(bot: BotSettings, ctx: ExplainContext): string[] {
  const chain = ctx.chainName(bot.chainId);
  const list = (chains: string[]) => {
    const names = chains.map((chainId) => ctx.chainName(chainId));
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}` : (names[0] ?? chain);
  };
  switch (bot.kind) {
    case 'dca': {
      const tokenIn = tokenLabel(bot, bot.tokenIn);
      const tokenOut = tokenLabel(bot, bot.tokenOut);
      const out = bot.basket
        ? [
            `Kauft ${everyText(bot.everyHours)} für ${amountLabel(bot.amount)} ${tokenIn} auf ${chain} einen Korb: ${bot.basket.map((part) => `${percentText(Math.round(part.weight * 10) / 10)} ${tokenLabel(bot, part.token)}`).join(', ')}.`,
            bot.basketHold
              ? 'Er hält die Aufteilung: Was zurückliegt, bekommt vom nächsten Kauf mehr, was vorne liegt weniger. Von selbst verkauft er nie.'
              : 'Jeder Kauf wird gleich aufgeteilt, egal wie die Kurse laufen. Von selbst verkauft er nie.',
            'Jeder Token ist ein eigener Tausch. Geht einer gerade nicht (kein Weg, Börse zu), kauft er die anderen und versucht diesen später noch einmal.',
          ]
        : [`Kauft ${everyText(bot.everyHours)} ${tokenOut} für ${amountLabel(bot.amount)} ${tokenIn} auf ${chain}.`];
      if (bot.maxPriceUsd > 0) out.push(`Kostet ${tokenOut} mehr als ${priceUsdText(bot.maxPriceUsd)}, lässt er den Kauf aus.`);
      if (bot.dipBoost) out.push('Liegt der Kurs mindestens 10 % unter dem Schnitt von 30 Tagen, kauft er das 1,5-Fache, 20 % darüber die Hälfte.');
      if (parks(bot)) out.push(`Was auf die nächsten Käufe wartet, legt er in einen Vault${bot.parkMost ? ` (höchstens ${amountLabel(bot.parkMost)} ${tokenIn})` : ''} und holt es zum Kauf wieder heraus.`);
      const remind = remindHoursOf(bot);
      if (remind > 0 && bot.mode !== 'test') out.push(`${remindText(remind)} vor jedem Kauf erinnert er dich und sagt, ob das freie ${tokenIn} dafür reicht.`);
      out.push(`Fehlt ${tokenIn} im Wallet, meldet er das bis zu einen Tag vorher${bot.mode === 'test' ? ' (nicht im Testmodus)' : ''} und lässt den Kauf aus, wenn bis dahin nichts kommt${bot.chainId === SOLANA_CHAIN ? '. 0,03 SOL bleiben immer für Gebühren im Wallet.' : '; das Gas darf höchstens 5 % des Betrags kosten.'}`);
      return out;
    }
    case 'order': {
      const token = tokenLabel(bot, bot.token);
      const quote = tokenLabel(bot, bot.quote);
      const share = bot.sellPercent >= 100 ? 'alle freien' : `${percentText(bot.sellPercent)} der freien`;
      const out: string[] = [];
      switch (bot.type) {
        case 'alarm-above':
          out.push(`Meldet sich einmal, sobald ${token} auf ${chain} ${priceUsdText(bot.priceUsd)} oder mehr kostet. Er handelt nicht.`);
          break;
        case 'alarm-below':
          out.push(`Meldet sich einmal, sobald ${token} auf ${chain} ${priceUsdText(bot.priceUsd)} oder weniger kostet. Er handelt nicht.`);
          break;
        case 'limit-buy':
          out.push(`Kauft ${token} für ${amountLabel(bot.buyAmount)} ${quote} auf ${chain}, sobald ${token} höchstens ${priceUsdText(bot.priceUsd)} kostet.`);
          out.push('Ist der Betrag größer als das Limit je Aktion, kauft er in Schritten.');
          if (parks(bot)) out.push('Bis dahin liegt das Geld in einem Vault und bringt Zinsen.');
          break;
        case 'take-profit':
          out.push(`Verkauft ${share} ${token} im Wallet in ${quote}, sobald ${token} ${priceUsdText(bot.priceUsd)} oder mehr kostet (${chain}).`);
          break;
        case 'stop-loss':
          out.push(`Verkauft ${share} ${token} im Wallet in ${quote}, sobald ${token} auf ${priceUsdText(bot.priceUsd)} oder darunter fällt (${chain}).`);
          break;
        case 'trailing':
          out.push(`Merkt sich den Höchstkurs von ${token} seit dem Start und verkauft ${share} ${token} im Wallet in ${quote}, sobald der Kurs ${percentText(bot.trailPercent)} darunter liegt (${chain}).`);
          break;
      }
      if (isSell(bot.type)) out.push(`${token} in deinen Positionen bleibt unberührt.`);
      out.push('Er löst aus, wenn die Bedingung bei zwei Prüfungen mindestens 10 Sekunden auseinander gilt; danach ist die Order erledigt.');
      return out;
    }
    case 'gas': {
      const symbols = [...new Set(bot.chains.map((chainId) => ctx.gasSymbol(chainId)))].join('/');
      return [
        `Prüft alle 10 Minuten ${list(bot.chains)}. Liegt dort ${symbols} für weniger als ${dollarText(bot.minUsd)} im Wallet, kauft er bis ${dollarText(bot.targetUsd)} nach.`,
        'Er bezahlt mit dem Stablecoin, von dem am meisten im Wallet liegt.',
      ];
    }
    case 'yield': {
      const token = tokenLabel(bot, bot.token);
      if (bot.chainId === SOLANA_CHAIN) {
        return [
          `Schaut alle 6 Stunden, ob ${token} ab 20 $ frei in der Solana-Wallet liegt, und verleiht es bei Jupiter Lend${bot.keep.trim() ? `; ${amountLabel(bot.keep)} ${token} bleiben im Wallet` : ''}.`,
          'Das ist ein Tausch in den Anteil (jlUSDC, jlUSDT, jlUSDG) genau zu dessen Wert; sein Wert wächst mit den Zinsen.',
          'Zurück holst du es an der Solana-Karte der Übersicht („Zurück“). Was der Bot einer Position braucht, bleibt liegen.',
        ];
      }
      return [
        `Parkt ${token} auf ${chain} im Vault mit dem höchsten Zins${bot.keep.trim() ? `; ${amountLabel(bot.keep)} ${token} bleiben im Wallet` : ''}.`,
        `Nur Vaults ${bot.minTvlUsd > 0 ? `ab ${dollarText(bot.minTvlUsd)} TVL` : 'jeder Größe'}${bot.withRewards ? ', Rewards zählen mit' : ', nur der Grundzins zählt'}.`,
        `Er wechselt, wenn ein anderer Vault 24 Stunden lang mindestens ${points(bot.minAdvantage)} besser ist.`,
      ];
    }
    case 'harvest':
      return [
        `Fragt ${everyText(bot.everyHours)} auf ${list(bot.chains)} nach Merkl-Rewards und holt sie ab, sobald zusammen mindestens ${dollarText(bot.minUsd)} offen sind.`,
        bot.target === 'stable' ? 'Danach tauscht er sie in einen Stablecoin.' : bot.target === 'native' ? 'Danach tauscht er sie in den Gas-Coin.' : 'Die Token bleiben im Wallet.',
      ];
    case 'guard': {
      const token = tokenLabel(bot, bot.token);
      const other = tokenLabel(bot, bot.other);
      return [
        bot.trigger === 'loss'
          ? `Löst ${bot.pair} auf ${chain} auf, sobald die Position ${guardWon(bot)} hat, gerechnet ${bot.lossFrom === 'now' ? 'ab dem Einschalten' : 'ab Beginn'}: Kurse, Gebühren, Rewards, alle Rebalances, Gas und Tauschkosten.`
          : bot.trigger === 'trailing'
          ? `Merkt sich den Höchstkurs von ${token} seit dem Start und löst ${bot.pair} auf ${chain} auf, sobald der Kurs ${percentText(bot.trailPercent)} darunter liegt.`
          : `Löst ${bot.pair} auf ${chain} auf, sobald ${token} ${priceUsdText(bot.priceUsd)} oder weniger kostet.`,
        bot.zap
          ? `Danach tauscht er beide Token in ${tokenLabel(bot, bot.zap)}.`
          : bot.sell
            ? `Danach tauscht er ${token} in ${other}; ${other} bleibt im Wallet.`
            : `${token} und ${other} bleiben danach im Wallet.`,
        'Damit ist der Schutz erledigt: die App verwaltet die Position nicht mehr und stellt sie nicht neu auf.',
      ];
    }
    case 'switch':
      return [
        `Vergleicht ${bot.pair} auf ${chain} alle 30 Minuten mit den anderen Pools desselben Paars im Pool-Finder (ab 250 Tsd. $ TVL).`,
        `Zahlt einer im Schnitt von 30 Tagen ein Viertel und mindestens ${String(bot.minAdvantage).replace('.', ',')} Punkte mehr APR, und das 24 Stunden lang, rechnet er Mehrertrag eines Monats gegen die Kosten des Umzugs.`,
        'Deckt der Mehrertrag die Kosten dreimal, löst er die Position auf und legt sie mit denselben Token im besseren Pool neu an (gleiche Breite, Staken und Einstellungen).',
        ...(bot.crossChain
          ? ['Auch andere Chains: zahlt dasselbe Paar dort anderthalbmal und mindestens 10 Punkte mehr (ab 1 Mio. $ TVL), bringt er die Token mit Relay hin; die Gebühren der Bridge zählen zu den Kosten. Auf der neuen Chain braucht die Wallet etwas Gas.']
          : []),
        'Danach beobachtet er die neue Position weiter.',
      ];
    case 'trader': {
      const token = tokenLabel(bot, bot.token);
      const quote = tokenLabel(bot, bot.quote);
      if (bot.method === 'cycle') {
        return [
          `Handelt ${token} gegen ${quote} auf ${chain} nach dem Marktzyklus: Er kauft, wenn der Kurs von ${token} und der von Bitcoin über mindestens zwei ihrer drei Durchschnitte (40, 80, 160 Tage) liegen.`,
          `Er verkauft, sobald ${token} nur noch über einem liegt oder Bitcoin über keinem, dazu ein Notstopp 30 % unter dem Kaufkurs. Entschieden wird einmal am Tag nach dem Tagesschluss, der Stopp bei jedem Durchlauf geprüft.`,
          'Vor jedem Kauf sieht er nach, was diese Marktphase bisher brachte (63 Coins seit 2014, jede Woche lernt er dazu). Brachte sie nichts, wartet er.',
          'Jeder Verlust bekommt eine Ursache. Für häufige Ursachen prüft er ein Gegenmittel an zwölf großen Coins und übernimmt es nur, wenn es in beiden Hälften der Zeit und bei den meisten Coins half.',
          `Handelt nur mit seinem Budget von ${dollarText(bot.budgetUsd)} und dem, was er damit verdient. Echtes Geld erst ab Level Trader: höchstens 25 % seines Kapitals (Profi 50 %, Glory 100 %), bei stark schwankenden Coins weniger.`,
          `Liegt das Buch nach einem Trade mit echtem Geld ${percentText(bot.maxDrawdownPercent)} unter seinem Höchststand, stoppt das echte Geld.`,
        ];
      }
      return [
        `Lernt aus ${candleText(bot.timeframe)} von ${token} und handelt ${token} gegen ${quote} auf ${chain}.`,
        `Testet ${allVariants().length} Varianten bekannter Einstiege und kauft nur, wenn eine nach Kosten (${percentText(TRADER_COST_PER_SIDE * 100)} je Kauf und Verkauf) einen belastbaren Vorteil hat.`,
        `Handelt nur mit seinem Budget von ${dollarText(bot.budgetUsd)} und dem, was er damit verdient; andere Bots fassen es nicht an, solange er nicht im Testmodus ist.`,
        'Echtes Geld erst ab Level Trader: je Trade höchstens 25 % seines Kapitals (Profi 50 %, Glory 100 %), dazu höchstens ein Viertel-Kelly und mindestens 10 %.',
        `Liegt das Buch nach einem Trade mit echtem Geld ${percentText(bot.maxDrawdownPercent)} unter seinem Höchststand, stoppt das echte Geld.`,
      ];
    }
    case 'portfolio': {
      const coins = bot.coins.length;
      return [
        coins === 1
          ? `Hält ${bot.coins[0]}: höchstens das ganze Kapital von ${dollarText(bot.budgetUsd)} (Budget und was er damit verdient).`
          : `Hält ${bot.coins.join(', ')}: jeder Coin bekommt einen Anteil des Kapitals von ${dollarText(bot.budgetUsd)} (Budget und was er damit verdient), ruhige mehr und stark schwankende weniger, höchstens ${percentText(Math.min(100, 200 / coins))} (gleich verteilt wären es ${percentText(100 / coins)}).`,
        'Davon hält er so viel, wie der Kurs über seinen Durchschnitten von 40, 80 und 160 Tagen liegt (0, ein, zwei oder drei Drittel); die Seite wechselt erst 2 % darüber oder darunter. Er rechnet einmal am Tag nach dem Tagesschluss.',
        'Fibonacci, Unterstützung und Widerstand, RSI, MACD, ADX und Bollinger zeigt er je Coin als Analyse; sie entscheiden nicht mit (gemessen hat keins die Regel verlässlich verbessert).',
        bot.risk === 'calm'
          ? 'Ruhig: schwankt ein Coin mehr als 50 % im Jahr, nimmt er entsprechend weniger davon.'
          : 'Normal: der Anteil hängt nur vom Trend ab.',
        bot.venue === 'perps'
          ? `Hält die Coins als Perps auf Hyperliquid mit dem USDC im Perps-Konto: Hebel ${String(perpsLeverage(bot)).replace('.', ',')}× (die Positionen zusammen höchstens so viel mal das Kapital)${bot.shorts ? ', unter den Durchschnitten short (3/3 long … 0/3 short)' : ', ohne Shorts'}. Jede Position bekommt einen Stop an der Börse; Funding und Gebühren zählt er mit.`
          : `Kauft auf ${list(bot.chains)}, wo das Wallet Stablecoins und Gas hat; fehlen sie, schickt er Stablecoins über Relay auf die Chain des Coins.`,
        bot.venue === 'perps'
          ? 'Gemessen seit 2021: der Hebel macht die Rückgänge zwei- bis dreimal so tief, mit „Normal“ 60 bis 97 %. Deshalb Hebel über 1× nur mit „Ruhig“.'
          : bot.parkCash
          ? 'Mit deiner Zustimmung parkt er, was nicht in Coins steckt, in einem großen Stablecoin-Vault (ab 5 Mio. $, ohne Sperrfrist) und verdient Zinsen; vor einem Kauf holt er das Nötige heraus. Er zählt und holt nur seine eigenen Anteile am Vault.'
          : 'Was nicht in Coins steckt, bleibt als Stablecoin im Wallet (ohne Zinsen); Zinsen nur, wenn du „Freies Geld verzinsen“ erlaubst.',
        'Sein freies Geld fassen andere Bots nicht an (auch der Zins-Optimierer nicht): für sie ist es im Wallet gesperrt.',
        'Bitcoin-Marktlage und Funding der Coins zeigt die Karte als Information; sie entscheiden nicht mit.',
        `Fällt sein Kapital ${percentText(bot.maxDrawdownPercent)} unter den Höchststand, verkauft er alles und nimmt kein echtes Geld mehr, bis du es erlaubst.`,
      ];
    }
    case 'carry': {
      const share = bot.leverage / (bot.leverage + 1);
      return [
        `Legt ${dollarText(bot.budgetUsd)} auf Hyperliquid an: ${percentText(share * 100)} in den Coin im Spot-Konto und genauso viel short als Perp, ${percentText((1 - share) * 100)} als Marge im Perps-Konto. Der Kurs hebt sich auf, das Funding bleibt.`,
        `Wählt aus ${bot.coins.join(', ')} einmal am Tag den Coin, dessen Funding in den letzten 3 Wochen am meisten zahlte; wechselt nur für mindestens 4 Punkte im Jahr mehr aufs Kapital.`,
        `Gleicht Marge und Größe aus, wenn sich der Kurs ${percentText((bot.leverage === 1 ? 0.4 : 0.25) * 100)} bewegt hat; der Stop an der Börse schließt den Short vor der Liquidation, dann verkauft er auch den Coin.`,
        'Neues Geld zählt für die Limits je Aktion und Tag; Schließen, Ausgleichen und der Stop nicht.',
      ];
    }
  }
}

/** What the bot's mode means for it. */
export function modeExplanation(bot: BotSettings): string {
  if (bot.kind === 'order' && isAlarm(bot.type)) return 'Nur Meldung: meldet sich einmal, wenn der Kurs erreicht ist, und handelt nicht.';
  if (bot.kind === 'portfolio') {
    switch (bot.mode) {
      case 'test':
        return 'Testmodus: rechnet jeden Tag mit echten Kursen und hält die Coins nur auf dem Papier. Es wird nichts gesendet.';
      case 'ask':
        return 'Vorher fragen: schlägt jeden Kauf und Verkauf mit einer Benachrichtigung vor (gilt eine Stunde); du führst ihn im Reiter Bots aus.';
      case 'auto':
        return 'Automatisch: kauft und verkauft allein, innerhalb der Limits. Den Not-Stopp löst er auch über der Gasgrenze aus.';
    }
  }
  if (bot.kind === 'carry') {
    switch (bot.mode) {
      case 'test':
        return 'Testmodus: rechnet mit den echten Kursen und dem echten Funding von Hyperliquid auf dem Papier. Es wird nichts gesendet.';
      case 'ask':
        return 'Vorher fragen: schlägt jede Änderung der Seiten mit einer Benachrichtigung vor (gilt eine Stunde); den Stop des Shorts an der Börse setzt er selbst.';
      case 'auto':
        return 'Automatisch: öffnet, wechselt, gleicht aus und schließt allein, innerhalb der Limits.';
    }
  }
  if (bot.kind === 'trader') {
    switch (bot.mode) {
      case 'test':
        return 'Testmodus: lernt und handelt nur auf dem Papier, auch wenn er Level Trader erreicht. Es wird nichts gesendet.';
      case 'ask':
        return 'Vorher fragen: unter Level Trader handelt er auf dem Papier; danach schlägt er jeden Kauf und Verkauf mit einer Benachrichtigung vor (gilt eine Stunde).';
      case 'auto':
        return 'Automatisch: unter Level Trader handelt er auf dem Papier; danach kauft und verkauft er allein, innerhalb der Limits.';
    }
  }
  switch (bot.mode) {
    case 'test':
      return bot.kind === 'guard'
        ? 'Testmodus: meldet, wann er die Position aufgelöst hätte. Die Position bleibt.'
        : bot.kind === 'switch'
          ? 'Testmodus: meldet, wann und wohin er umgezogen wäre. Die Position bleibt.'
        : 'Testmodus: rechnet mit echten Kursen und schreibt in den Verlauf, was er getan hätte. Es wird nichts gesendet.';
    case 'ask':
      return 'Vorher fragen: schlägt jede Aktion mit einer Benachrichtigung vor. Du führst sie im Reiter Bots mit Fingerabdruck oder PIN aus; ein Vorschlag gilt eine Stunde.';
    case 'auto':
      return bot.kind === 'guard'
        ? 'Automatisch: löst die Position allein auf, sobald die Grenze erreicht ist.'
        : bot.kind === 'switch'
          ? 'Automatisch: zieht allein um, sobald sich der Umzug lohnt.'
          : 'Automatisch: handelt allein, innerhalb der Limits.';
  }
}

/** Used of the limits today (shown only; the counters move on at the bot's next action). */
export function usedToday(state: BotState, now: number): { usd: number; actions: number } {
  return state.day === dayKey(now) ? { usd: state.dayUsd, actions: state.dayActions } : { usd: 0, actions: 0 };
}

/** What a price order waits for, for its card ("WETH 3.210,00 $ · verkauft ab 3.500,00 $"). */
export function orderNote(bot: OrderBot, symbol: string, price: number, check: OrderCheck, peakUsd?: number): string {
  const now = `${symbol} ${priceUsdText(price)}`;
  let rule: string;
  switch (bot.type) {
    case 'alarm-above':
      rule = `meldet ab ${priceUsdText(bot.priceUsd)}`;
      break;
    case 'alarm-below':
      rule = `meldet bei ${priceUsdText(bot.priceUsd)} oder darunter`;
      break;
    case 'limit-buy':
      rule = `kauft bei ${priceUsdText(bot.priceUsd)} oder darunter`;
      break;
    case 'take-profit':
      rule = `verkauft ab ${priceUsdText(bot.priceUsd)}`;
      break;
    case 'stop-loss':
      rule = `verkauft bei ${priceUsdText(bot.priceUsd)} oder darunter`;
      break;
    case 'trailing':
      rule = `Höchstkurs ${priceUsdText(peakUsd ?? price)}, verkauft bei ${priceUsdText(check.stopUsd ?? price)}`;
      break;
  }
  return `${now} · ${rule}${check.holds && !check.fire ? ' · erfüllt, wird bei der nächsten Prüfung bestätigt' : ''}`;
}

/** A token price in dollars: cents from 1 $ on, else four significant digits ("3.512,40 $", "0,001234 $"). */
export function priceUsdText(value: number): string {
  const options: Intl.NumberFormatOptions = value >= 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 };
  return `${value.toLocaleString('de-DE', options)} $`;
}

export function dollarText(value: number): string {
  // less than a cent with its own digits, as on the page ("0,002 $"): a cost is never written as nothing
  const abs = Math.abs(value);
  const text =
    abs > 0 && abs < 0.01
      ? `${abs.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: Math.min(6, 1 - Math.floor(Math.log10(abs))) })}\u00a0$`
      : `${abs.toLocaleString('de-DE', { minimumFractionDigits: abs < 100 ? 2 : 0, maximumFractionDigits: abs < 100 ? 2 : 0 })} $`;
  // (what reads as zero has no sign)
  return value < 0 && /[1-9]/.test(text) ? `−${text}` : text;
}

export function percentText(value: number): string {
  return `${value.toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`;
}

function points(value: number): string {
  return `${value.toLocaleString('de-DE', { maximumFractionDigits: 2 })} Prozentpunkte`;
}

/** "täglich", "alle 12 Stunden", "wöchentlich", "alle 3 Tage". */
export function everyText(hours: number): string {
  if (hours === 24) return 'täglich';
  if (hours === 168) return 'wöchentlich';
  if (hours === 1) return 'stündlich';
  if (hours % 24 === 0) return `alle ${hours / 24} Tage`;
  return `alle ${hours} Stunden`;
}
