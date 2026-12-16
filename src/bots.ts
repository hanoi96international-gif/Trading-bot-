// Bots of the app: rules that act on their own, next to the position bots (rebalance, compound). This module holds
// their settings, their saved state and every decision that needs no network (when a bot is due, whether a price
// order fires, which vault is better, what fits the limits). src/app/bot-runner.ts reads the chain and carries the
// decisions out.

export type BotKind = 'dca' | 'order' | 'gas' | 'yield' | 'harvest';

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
};

export const BOT_MODE_NAMES: Record<BotMode, string> = { test: 'Testmodus', ask: 'Vorher fragen', auto: 'Automatisch' };

/** A token of a bot: its contract, or "native" for the coin the chain pays gas in. */
export type BotToken = string;
export const NATIVE = 'native';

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

export type BotSettings = DcaBot | OrderBot | GasBot | YieldBot | HarvestBot;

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
}

/** What a bot in the mode "ask" proposes; the app works it out again when the user confirms. */
export interface BotProposal {
  at: number;
  expiresAt: number;
  title: string;
  lines: string[];
  usd?: number;
}

export interface BotState {
  /** Next time the bot looks (savings plan, gas, vaults, rewards). */
  nextAt?: number;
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
  /** A limit was hit today: told once a day. */
  limitToldDay?: string;
  /** One price a day (dollars) of the token the bot watches, for the mean of 30 days: [time, price]. */
  prices: [number, number][];
  /** Order: the condition held at this check (it fires at the next one if it still holds). */
  armedAt?: number;
  /** Trailing stop: highest price since the start. */
  peakUsd?: number;
  /** Order: what is left to sell or spend once it fired (base units), cut into actions within the limits. */
  orderLeft?: string;
  /** Order: the whole amount when it fired (nothing sent yet while `orderLeft` is still this). */
  orderTotal?: string;
  /** The order is done (or the alarm was given): the bot stays for its history but does nothing more. */
  done?: boolean;
  /** Yield: the vault the bot parks in, and since when another one is clearly better. */
  vault?: ParkedVault;
  betterSince?: number;
  betterId?: string;
  /** Vaults that failed a check (no address, other token, lock): left out until then. */
  skip?: Record<string, number>;
  /** Savings plan: spent (whole tokens of tokenIn) and bought (whole tokens of tokenOut), and the dollars spent. */
  spent?: number;
  bought?: number;
  spentUsd?: number;
  pending?: BotProposal;
  /** A message told once a day ("<day>|<text>"), so a bot that waits does not repeat it at every check. */
  told?: string;
  /** Ernte-Bot: rewards claimed but not swapped yet (the swap failed or waits for the limits). */
  toSwap?: RewardToSwap[];
  /** Last price of the token the bot watches (dollars), for its card. */
  lastPrice?: number;
  history: BotAction[];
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
}

export interface ParkedVault {
  id: string;
  address: string;
  name: string;
  protocol: string;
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
};

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const nonNegative = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isToken = (value: unknown): value is string => value === NATIVE || (typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value));
const amountText = (value: unknown): boolean => typeof value === 'string' && /^\d+(\.\d+)?$/.test(normalizeAmount(value)) && Number(normalizeAmount(value)) > 0;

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
      if (!isToken(bot.tokenIn) || !isToken(bot.tokenOut)) fail('Bitte beide Token wählen.');
      if (bot.tokenIn.toLowerCase() === bot.tokenOut.toLowerCase()) fail('Zahlen und Kaufen ist derselbe Token.');
      if (!amountText(bot.amount)) fail('Bitte einen Betrag je Kauf eingeben.');
      if (!(bot.everyHours >= 1 && bot.everyHours <= 24 * 31)) fail('Der Abstand muss zwischen 1 Stunde und 31 Tagen liegen.');
      if (!nonNegative(bot.maxPriceUsd)) fail('Die Kaufgrenze muss 0 (keine) oder ein Preis sein.');
      return;
    case 'order':
      if (!isToken(bot.token) || !isToken(bot.quote)) fail('Bitte beide Token wählen.');
      if (bot.token.toLowerCase() === bot.quote.toLowerCase()) fail('Der Token und der Gegen-Token sind derselbe.');
      if (bot.type === 'trailing') {
        if (!(bot.trailPercent >= 0.5 && bot.trailPercent <= 50)) fail('Der Abstand des Trailing-Stops muss zwischen 0,5 und 50 % liegen.');
      } else if (!positive(bot.priceUsd)) fail('Bitte einen Auslösepreis eingeben.');
      if (bot.type === 'limit-buy' && !amountText(bot.buyAmount)) fail('Bitte eingeben, wie viel das Kauf-Limit ausgeben soll.');
      if (isSell(bot.type) && !(bot.sellPercent > 0 && bot.sellPercent <= 100)) fail('Der Anteil, der verkauft wird, muss zwischen 1 und 100 % liegen.');
      return;
    case 'gas':
      if (!bot.chains.length || bot.chains.some((chain) => !/^\d+$/.test(chain))) fail('Bitte mindestens eine Chain wählen.');
      if (!positive(bot.minUsd)) fail('Die Untergrenze muss über 0 $ liegen.');
      if (!(bot.targetUsd > bot.minUsd)) fail('Das Ziel muss über der Untergrenze liegen.');
      return;
    case 'yield':
      if (!isToken(bot.token) || bot.token === NATIVE) fail('Bitte den Token wählen, der geparkt wird.');
      if (!(typeof bot.keep === 'string' && (bot.keep.trim() === '' || /^\d+(\.\d+)?$/.test(normalizeAmount(bot.keep))))) fail('Bitte eingeben, wie viel im Wallet bleibt (oder leer lassen).');
      if (!nonNegative(bot.minAdvantage)) fail('Der Vorsprung für einen Wechsel muss 0 oder mehr Prozentpunkte sein.');
      if (!nonNegative(bot.minTvlUsd)) fail('Die Mindest-TVL muss 0 oder mehr sein.');
      return;
    case 'harvest':
      if (!bot.chains.length || bot.chains.some((chain) => !/^\d+$/.test(chain))) fail('Bitte mindestens eine Chain wählen.');
      if (!nonNegative(bot.minUsd)) fail('Die Mindestsumme muss 0 oder mehr sein.');
      if (!(bot.everyHours >= 1 && bot.everyHours <= 24 * 31)) fail('Der Abstand muss zwischen 1 Stunde und 31 Tagen liegen.');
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
    return typeof (bot as { id?: unknown }).id === 'string' && typeof kind === 'string' && kind in BOT_KIND_NAMES;
  });
}

export function parseState(text: string | undefined): BotState {
  if (!text) return emptyState();
  try {
    const parsed = JSON.parse(text) as Partial<BotState>;
    return { ...emptyState(), ...parsed, prices: Array.isArray(parsed.prices) ? parsed.prices : [], history: Array.isArray(parsed.history) ? parsed.history : [] };
  } catch {
    return emptyState();
  }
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

/** Adds an action to the history; one that was sent counts for the limits of the day (a test does not). */
export function recordAction(state: BotState, action: BotAction): void {
  rollDay(state, action.at);
  if (action.ok && !action.test) {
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
  let next = planned + period;
  if (next <= now) next += Math.ceil((now - next) / period + 1e-9) * period;
  return next;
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
  if (!holds) {
    state.armedAt = undefined;
    return { holds, fire: false, stopUsd };
  }
  // an order that fired already (cut into several actions) sells on without waiting again
  if (state.orderLeft !== undefined) return { holds, fire: true, stopUsd };
  const fire = state.armedAt !== undefined && now - state.armedAt >= ORDER_CHECK_MS / 2;
  if (state.armedAt === undefined) state.armedAt = now;
  return { holds, fire, stopUsd };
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

/** A stored amount to read ("45403.5" → "45.403,5"), digit for digit. */
export function amountLabel(text: string): string {
  const amount = normalizeAmount(text);
  if (!/^\d+(\.\d+)?$/.test(amount)) return text;
  const [whole, fraction] = amount.split('.') as [string, string | undefined];
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return fraction ? `${grouped},${fraction}` : grouped;
}

/** A stored amount for a form field: decimal comma, no thousands dots ("45403.5" → "45403,5"). */
export function amountInput(text: string): string {
  return normalizeAmount(text).replace('.', ',');
}

/** One line on what the bot does ("50 USDC → WETH täglich"). */
export function botSummary(bot: BotSettings): string {
  switch (bot.kind) {
    case 'dca':
      return (
        `${amountLabel(bot.amount)} ${tokenLabel(bot, bot.tokenIn)} → ${tokenLabel(bot, bot.tokenOut)} ${everyText(bot.everyHours)}` +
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
      return `Parkt ${tokenLabel(bot, bot.token)} im besten Vault${bot.keep.trim() ? `, ${amountLabel(bot.keep)} ${tokenLabel(bot, bot.token)} bleiben im Wallet` : ''}`;
    case 'harvest':
      return (
        `Holt Merkl-Rewards ab ${dollarText(bot.minUsd)} ab, ${everyText(bot.everyHours)}` +
        (bot.target === 'stable' ? ', tauscht in einen Stablecoin' : bot.target === 'native' ? ', tauscht in den Gas-Coin' : '')
      );
  }
  return BOT_KIND_NAMES[(bot as BotSettings).kind];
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
  return `${value.toLocaleString('de-DE', { minimumFractionDigits: value < 100 ? 2 : 0, maximumFractionDigits: value < 100 ? 2 : 0 })} $`;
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
