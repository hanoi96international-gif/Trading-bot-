// The tab "Bots": the app's bots next to the position bots — savings plan, price orders, gas guard, yield optimizer
// and the harvest of Merkl rewards — with a test mode, limits per bot and an emergency stop. The rules are in
// src/bots.ts, the work on chain in src/app/bot-runner.ts.
import { formatUnits, getAddress } from 'ethers';
import { readable } from '../readable.ts';
import {
  BOT_GUIDES,
  BOT_KIND_NAMES,
  BOT_MODE_NAMES,
  BotSettingsError,
  GUARD_LOSS_CHOICES,
  GUARD_GAIN_CHOICES,
  GUARD_TRIGGER_NAMES,
  type GuardTrigger,
  MAX_ACTIONS_PER_DAY,
  type BotKind,
  type BotMode,
  type BotSettings,
  type BotState,
  type BotToken,
  type YieldBot,
  CYCLE_DRAWDOWN_PERCENT,
  DEFAULT_LIMITS,
  NATIVE,
  ORDER_TYPE_NAMES,
  type OrderType,
  TRADER_TIMEFRAMES,
  amountInput,
  botExplanation,
  type DcaBot,
  dcaCovers,
  dcaFundsText,
  dcaTarget,
  dcaTurns,
  defaultRemindHours,
  remindHoursOf,
  botSummary,
  isFailing,
  stillHolds,
  dollarText,
  everyText,
  isAlarm,
  isSell,
  modeExplanation,
  newBotId,
  normalizeAmount,
  parks,
  storedAmount,
  portfolioCapital,
  percentText,
  priceUsdText,
  tokenLabel,
  traderCapital,
  usedToday,
} from '../bots.ts';
import type { Timeframe } from '../trading/candles.ts';
import {
  DEFAULT_PORTFOLIO_COINS,
  PORTFOLIO_COINS,
  PORTFOLIO_RISK_LONG,
  PORTFOLIO_RISK_NAMES,
  PORTFOLIO_RISK_WORDS,
  type PortfolioRisk,
  portfolioBudgetCheck,
  portfolioBudgetText,
  portfolioBuildDays,
  portfolioBuildText,
} from '../trading/portfolio.ts';
import { HYPERCORE_ID, SOLANA_RELAY_ID, chainInfo, chainLabel, explorerOf } from '../chains.ts';
import { isStableSymbol, knownTokens } from '../prices.ts';
import type { DexId } from '../dexes.ts';
import { type SolanaPoolRef, betterSolanaPool, comparableApy, poolVenue, solanaPoolName } from '../pools.ts';
import { SWITCH_DEFAULT_ADVANTAGE, SWITCH_MIN_TVL_USD, chooseSwitch } from '../pool-switch.ts';
import type { BotRunner } from './bot-runner.ts';
import { countdownText, exactWhenText, pointText, whenText } from './bot-runner.ts';
import { parkBlock, parkSwitch } from './park-ui.ts';
import { type Child, append, compactDollars as compactUsd, dollarMoney as money, dotted, exactInput, glue, h, num, pageScroller, parseNumber, relative, shortAddress } from './dom.ts';
import { tokenText, typedAmount, typedNumber } from '../numbers.ts';
import { signed } from '../signed.ts';
import { later } from './stages.ts';
import { backHeader } from './rows.ts';
import { LEVELS, mayTradeLive } from '../trading/learner.ts';
import { PERPS_LEVERAGES } from '../trading/portfolio-perps.ts';
import { CARRY_COINS, CARRY_LEVERAGES, CARRY_MIN_BUDGET_USD } from '../trading/carry.ts';
import { type IconName, icon } from './icons.ts';
import { chainLogoUrl, inlineLogo } from './logos.ts';
import type { PoolFinderState } from './pool-finder.ts';
import { type AppSettings, knownChainIds } from './settings.ts';
import { carryBlock } from './carry-ui.ts';
import { trustedToken } from '../fund-tokens.ts';
import { SOLANA_DOLLARS } from '../solana/programs.ts';
import type { Proven } from './unproven.ts';
import type { SolanaBotChoice } from './solana-ui.ts';
import type { SolanaTokenInfo } from './solana-wallet.ts';
import { type BuyableToken, assetAt, assetsOf, buyableTokens, coinKind, foundCoins, placeOn, sameCoinIn, symbolOn } from '../buyable.ts';
import type { RwaLive, RwaToken } from '../rwa.ts';
import { basketBlock, basketEditor } from './basket-ui.ts';
import { planSaleBlock } from './plan-sale-ui.ts';
import { type BuySearch, assetNotes, buyCostBox, buySearch } from './buy-choice-ui.ts';
import { parkedBox, portfolioBlock } from './portfolio-ui.ts';
import { traderBlock } from './trader-ui.ts';
import type { TaxToken } from './tax-ui.ts';
import { DEFAULT_SLIPPAGE } from './trader.ts';
import type { WalletHome, WalletToken } from './wallet-home.ts';

export interface BotsViewHooks {
  /** A card that could not be drawn: the reason goes into the log. */
  broken(what: string, error: unknown): void;
  runner: BotRunner;
  settings: AppSettings;
  wallet: WalletHome;
  finder(): PoolFinderState;
  /** Tokens of the wallet as last read (token choices of the forms). */
  walletTokens(): WalletToken[];
  /** Does a token on an EVM chain count as a dollar? By its address, as anyone can call a token USDC. */
  isDollar(chainId: string, address: string, symbol: string): boolean;
  /** Chains with positions (the first choices of the gas guard and the harvest). */
  positionChains(): string[];
  /** USDC on HyperCore that nothing uses (spot and perps), for the funding carry's hint. */
  coreUsdc?(): number | undefined;
  /** Rewards the wallet can claim at Merkl, by chain (for the harvest bot's hint). */
  merklRewards?(): readonly { chainId: string; usd: number }[];
  /** Positions of the app that a protection can watch (in the wallet, not empty). */
  positions(): BotPosition[];
  /** Dollar price of a token on Solana (Jupiter); `native` is SOL. */
  solanaPrice?(token: string): Promise<number | undefined>;
  /** Tokens on Solana for savings plans and price orders; undefined without a Solana wallet. */
  solanaTokens?(): SolanaBotChoice[] | undefined;
  /** Coins on Solana by their name, symbol or mint, as Jupiter knows them. */
  solanaSearch?(term: string): Promise<SolanaTokenInfo[]>;
  /** What a sale means for the tax (src/app/tax-ui.ts). */
  taxNote?(sale: TaxToken): HTMLElement | null;
  /** What worked with real money already (src/app/unproven.ts). */
  proven?: Proven;
  /** Everything the tab "ETF" lists, and its live data: what a savings plan can buy without holding it. */
  assets?(): { tokens: readonly RwaToken[]; live: ReadonlyMap<string, RwaLive> };
  toast(text: string, error?: boolean): void;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean): void;
  closeDialog(): void;
  /** Fingerprint or PIN, one trade at a time, each step as a message; balances read again afterwards. */
  runTrade(title: string, run: (progress: (text: string) => void) => Promise<void>): Promise<void>;
  confirm(title: string, text: string, action: string, onConfirm: () => void | Promise<void>): void;
  authenticate(title: string): Promise<boolean>;
  /** The background service runs (the bots run with it). */
  backgroundOn(): boolean;
  setBackground(on: boolean): void;
  folded(key: string, summary: string, ...content: Child[]): HTMLDetailsElement;
  openUrl(url: string): void;
  changed(): void;
  /** Another page of the tab is shown: from its top, or where the list stood before. */
  opened(at?: number): void;
  /** The stablecoin watch: its line in the list and its page. */
  peg: { line(): { text: string; tone: '' | 'warn' | 'bad' }; card(): HTMLElement };
}

/** What the form of a new bot starts with. */
export interface BotPreset {
  slotId?: string;
  crossChain?: boolean;
  chains?: string[];
  /** The token a savings plan buys (the tab "ETF"), and what happens once the bot is saved. */
  buy?: { chainId: string; token: BotToken; symbol: string };
  saved?: () => void;
}

/** A position of the app, for the protection's form. */
export interface BotPosition {
  slotId: string;
  chainId: string;
  /** "O/USDC". */
  pair: string;
  /** "#8428482". */
  label: string;
  /** `doubt`: it may only bear the name of a known coin (why): the protection swaps nothing into it. */
  tokens: { address: string; symbol: string; doubt?: string }[];
  /** Index of the pair's stablecoin, if it has one. */
  stable?: number;
  /** A pair without a stablecoin: the dollar token of its chain the loss stop swaps into. */
  dollar?: { address: string; symbol: string };
  /** What it made since its record began, with every rebalance, fees, rewards and costs (dollars, percent). */
  result?: { percent: number; amount: number; value: number; since: number };
  /** Fee of a swap in its pool (percent). */
  feePercent?: number;
  /** A position on Solana (its own bot keeps it). */
  solana?: boolean;
  /** Its pool on Solana, to compare it with the pool finder's (the pool switcher). */
  solanaRef?: SolanaPoolRef;
  /** Its pool (DEX and fee tier or tick spacing), to compare it with the pool finder's (the pool switcher). */
  ref?: { dex: DexId; fee?: number; tickSpacing?: number; feePool?: boolean; address?: string };
}

const KIND_ICONS: Record<BotKind, IconName> = { dca: 'sprout', order: 'target', gas: 'fuel', yield: 'vault', harvest: 'gift', guard: 'shield', switch: 'rebalance', trader: 'medal', portfolio: 'trend', carry: 'swap' };

/**
 * Order of the templates: the portfolio trader first (budget in, it trades on all chains), the learning trader, then
 * the money in positions (most of it is there), then idle money, then trading by rules.
 */
const TEMPLATE_ORDER: BotKind[] = ['portfolio', 'carry', 'trader', 'guard', 'switch', 'yield', 'harvest', 'dca', 'order', 'gas'];

/** Candle lengths of the learning trader in its form. */
const TIMEFRAME_CHOICES: Record<Timeframe, string> = {
  '1h': 'Stunden-Kerzen (schnell, mehr Rauschen)',
  '4h': '4-Stunden-Kerzen (empfohlen)',
  '1d': 'Tages-Kerzen (ruhig, wenige Trades)',
};

/** Risk of the portfolio trader in its form (its card switches it at any time). */
const PORTFOLIO_RISK_TEXTS: Record<PortfolioRisk, string> = {
  calm: 'Ruhig: weniger in stark schwankenden Coins (empfohlen)',
  normal: 'Normal: volle Anteile nach dem Trend',
};

/** "+107 % (höchstens 29 % Rückgang)": what a risk brought over the longest history. */
function riskResult(risk: PortfolioRisk): string {
  const { total, maxDrawdown } = PORTFOLIO_RISK_LONG[risk];
  return `+${num(total * 100, 0)} % (höchstens ${num(maxDrawdown * 100, 0)} % Rückgang)`;
}

/** Idle stablecoins worth parking (dollars), for the recommendation of the yield optimizer. */
const IDLE_STABLE_USD = 100;
/** Gas coin below this (dollars) on a chain with positions: the gas guard is recommended. */
const LOW_GAS_USD = 1;
/** Rewards at Merkl from this value on suggest the harvest bot (it claims from 5 $ on by default). */
const MERKL_FIT_USD = 1;

/** Choices of the savings plan's reminder (hours before a buy). */
const REMIND_CHOICES: [number, string][] = [
  [0, 'Keine'],
  [1, '1 Stunde vorher'],
  [3, '3 Stunden vorher'],
  [12, '12 Stunden vorher'],
  [24, '1 Tag vorher'],
  [72, '3 Tage vorher'],
];

const INTERVALS: [number, string][] = [
  [1, 'stündlich'],
  [4, 'alle 4 Stunden'],
  [12, 'alle 12 Stunden'],
  [24, 'täglich'],
  [72, 'alle 3 Tage'],
  [168, 'wöchentlich'],
  [336, 'alle 2 Wochen'],
  [720, 'alle 30 Tage'],
];

/** The form asks what a buy costs once nothing was typed for this long. */
const PROBE_WAIT_MS = 500;

interface TokenChoice {
  token: BotToken;
  symbol: string;
}

export class BotsView {
  /** Goes up with every change of the view itself (the runner has its own version). */
  version = 0;

  constructor(private readonly hooks: BotsViewHooks) {}

  /** The tab's content. */
  /** `first`: a card of the app itself on top of the bots (the stablecoin watch). */
  page(): Child[] {
    const { runner } = this.hooks;
    const bots = runner.list();
    const glued = (part: HTMLElement | null | undefined): HTMLElement | null => {
      if (part) glueUnits(part);
      return part ?? null;
    };
    const back = () => {
      this.leave();
      this.hooks.opened(this.listAt);
    };
    if (this.open === 'new') return [backHeader('Neuer Bot', back), glued(this.templatesCard()), later(() => glued(this.aboutCard()))];
    if (this.open === 'peg') return [backHeader('Stablecoin-Wächter', back), glued(this.hooks.peg.card())];
    const chosen = bots.find((bot) => bot.id === this.open);
    if (chosen) {
      return [
        backHeader(botTitle(chosen), back, runner.state(chosen.id).done ? undefined : this.botSwitch(chosen)),
        glued(this.waitsFor(chosen)),
        glued(this.safeCard(chosen)),
      ];
    }
    this.open = undefined;
    const create = h('button', { type: 'button', class: 'primary head-button new-bot', onclick: () => this.show('new') }, icon('plus'), 'Neuer Bot');
    const groups = this.groups(bots);
    return [
      h('header', { class: 'top' }, h('h1', {}, 'Bots'), bots.length ? create : null),
      bots.length ? glued(this.statusCard()) : null,
      glued(this.proposalsCard()),
      glued(this.pegRow()),
      ...groups.map(({ title, note, list, folded }) =>
        folded
          ? h('section', { class: 'card bots-group' }, h('details', { class: 'bots-finished' }, h('summary', {}, h('h2', {}, title), h('span', { class: 'card-sum' }, String(list.length))), h('ul', { class: 'bots-rows' }, ...list.map((bot) => glued(this.safeRow(bot))))))
          : h('section', { class: 'card bots-group' }, h('div', { class: 'card-head' }, h('h2', {}, title), h('span', { class: 'card-sum' }, note)), h('ul', { class: 'bots-rows' }, ...list.map((bot) => glued(this.safeRow(bot))))),
      ),
      ...(bots.length ? [] : [glued(this.templatesCard()), later(() => glued(this.aboutCard()))]),
    ];
  }

  /** The page of the tab that is open: the list (undefined), a bot by its id, the templates or the stablecoin watch. */
  private open?: string;
  /** Where the list stood when a page was opened from it. */
  private listAt = 0;

  /** For the page's memory: every page of the tab keeps its own place. */
  get view(): string {
    return this.open ?? '';
  }

  /** Back to the list; false if it is there already. */
  leave(): boolean {
    if (this.open === undefined) return false;
    this.open = undefined;
    this.version++;
    return true;
  }

  /** Opens a page of the tab: a bot by its id, 'new' or 'peg'. */
  show(page: string): void {
    if (this.open === undefined) this.listAt = pageScroller().scrollTop;
    this.open = page;
    this.version++;
    this.hooks.opened();
  }

  /** What acts with real money, what only calculates or reports, what is off and what is done. */
  private groups(bots: readonly BotSettings[]): { title: string; note: string; list: BotSettings[]; folded?: boolean }[] {
    const { runner } = this.hooks;
    const of = (bot: BotSettings): 'real' | 'paper' | 'off' | 'done' => {
      if (runner.state(bot.id).done) return 'done';
      if (!bot.enabled) return 'off';
      return this.withRealMoney(bot) ? 'real' : 'paper';
    };
    const list = (group: ReturnType<typeof of>) => bots.filter((bot) => of(bot) === group);
    return [
      { title: 'Mit echtem Geld', note: String(list('real').length), list: list('real') },
      { title: 'Ohne echtes Geld', note: 'sendet nichts', list: list('paper') },
      { title: 'Aus', note: String(list('off').length), list: list('off') },
      { title: 'Erledigt', note: '', list: list('done'), folded: true },
    ].filter((group) => group.list.length > 0);
  }

  /** It can send transactions now: neither the test mode nor a mere alarm nor a trader that still learns on paper. */
  private withRealMoney(bot: BotSettings): boolean {
    if (bot.mode === 'test' || isAlarmBot(bot)) return false;
    if (bot.kind !== 'trader') return true;
    const learner = this.hooks.runner.learner(bot.id);
    return learner !== undefined && (mayTradeLive(learner) || learner.position?.live === true);
  }

  /** The stablecoin watch as a line: yellow or red as soon as a price is missing or falls. */
  private pegRow(): HTMLElement {
    const { text, tone } = this.hooks.peg.line();
    return h(
      'button',
      { type: 'button', class: `peg-row${tone ? ` ${tone}` : ''}`, onclick: () => this.show('peg') },
      icon('shield'),
      h('span', { class: 'peg-row-text' }, h('strong', {}, 'Stablecoin-Wächter'), h('span', { class: 'small' }, text)),
      icon('chevron'),
    );
  }

  /** A line that cannot be drawn does not take the others with it: its page offers to throw the bot out. */
  private safeRow(bot: BotSettings): HTMLElement {
    try {
      return this.botRow(bot, this.hooks.runner.state(bot.id));
    } catch (error) {
      this.hooks.broken(BOT_KIND_NAMES[bot.kind], error);
      return h(
        'li',
        { class: 'bots-row broken', 'data-id': bot.id },
        h(
          'button',
          { type: 'button', class: 'bots-open', onclick: () => this.show(bot.id) },
          kindIcon(bot.kind),
          h('span', { class: 'bots-title' }, h('strong', {}, BOT_KIND_NAMES[bot.kind]), h('span', { class: 'small error' }, 'Lässt sich nicht anzeigen')),
        ),
      );
    }
  }

  /** One bot in the list: what it is, what it does or waits for, and its switch. A tap opens its page. */
  private botRow(bot: BotSettings, state: BotState): HTMLElement {
    const { text, tone } = this.rowText(bot, state);
    return h(
      'li',
      { class: `bots-row kind-${bot.kind}${bot.enabled ? '' : ' off'}${state.done ? ' finished' : ''}`, 'data-id': bot.id, 'data-key': bot.id },
      h(
        'button',
        { type: 'button', class: 'bots-open', 'aria-label': `${botTitle(bot)} öffnen`, onclick: () => this.show(bot.id) },
        kindIcon(bot.kind),
        h('span', { class: 'bots-title' }, h('strong', {}, botTitle(bot)), h('span', { class: `small bots-row-text${tone ? ` ${tone}` : ' muted'}` }, text)),
      ),
      state.done ? icon('chevron') : this.botSwitch(bot),
    );
  }

  private rowText(bot: BotSettings, state: BotState): { text: string; tone: '' | 'warn' | 'busy' } {
    const now = Date.now();
    if (state.done) return { text: state.note ?? 'Erledigt.', tone: '' };
    if (state.pending) return { text: 'Wartet auf deine Bestätigung', tone: 'busy' };
    if (isFailing(state)) return { text: `Fehler ${state.failures} von 5: ${state.lastError}`, tone: 'warn' };
    if (bot.enabled && state.offlineSince !== undefined) return { text: `Keine Verbindung (seit ${pointText(state.offlineSince, now)})`, tone: 'warn' };
    if (!bot.enabled || bot.mode === 'test') {
      const holds = stillHolds(state);
      if (holds) return { text: `${bot.enabled ? 'Testmodus' : 'Aus'}, hält aber noch ${holds}`, tone: 'warn' };
    }
    if (!bot.enabled) return { text: botSummary(bot), tone: '' };
    if (state.portfolio?.halted) return { text: `Not-Stopp: ${state.portfolio.halted}`, tone: 'warn' };
    const mode = bot.mode === 'test' && !isAlarmBot(bot) ? 'Testmodus · ' : bot.mode === 'ask' ? 'Fragt vorher · ' : '';
    switch (bot.kind) {
      case 'dca': {
        if (state.funds !== undefined && state.funds.covers < 1 && bot.mode !== 'test') return { text: `Zu wenig ${state.funds.symbol} für den nächsten Kauf`, tone: 'warn' };
        const what = `${amountText(Number(storedAmount(bot.amount)) || 0)} ${tokenLabel(bot, bot.tokenIn)} → ${dcaTarget(bot)}`;
        return { text: `${mode}${what}${state.nextAt !== undefined && state.nextAt > now ? ` · ${soonText(state.nextAt, now)}` : ''}`, tone: '' };
      }
      case 'yield':
        return { text: `${mode}${state.vault ? `${dollarText(state.vault.valueUsd ?? state.vault.inUsd ?? 0)} in ${state.vault.name}${state.vault.apy !== undefined ? ` · ${percentText(state.vault.apy)}` : ''}` : botSummary(bot)}`, tone: '' };
      case 'trader': {
        const learner = this.hooks.runner.learner(bot.id);
        if (learner?.halted) return { text: learner.halted, tone: 'warn' };
        const live = this.withRealMoney(bot);
        return { text: `${mode}${tokenLabel(bot, bot.token)}${learner ? ` · Level ${LEVELS[learner.level]?.name ?? learner.level}` : ''}${live || bot.mode === 'test' ? '' : ', übt auf dem Papier'}`, tone: '' };
      }
      case 'harvest':
      case 'gas':
        return { text: `${mode}${state.note ?? botSummary(bot)}`, tone: '' };
      default:
        return { text: `${mode}${botSummary(bot)}`, tone: '' };
    }
  }

  /** On or off; a bot that acts on its own goes on only with fingerprint or PIN. */
  private botSwitch(bot: BotSettings): HTMLElement {
    const { runner } = this.hooks;
    const enabled = h('input', { type: 'checkbox', checked: bot.enabled, 'aria-label': `${BOT_KIND_NAMES[bot.kind]} an` });
    enabled.addEventListener('change', () => {
      const turnOn = enabled.checked;
      if (turnOn && bot.mode === 'auto') {
        void this.hooks.authenticate('Bot einschalten').then((ok) => {
          if (ok) runner.setEnabled(bot.id, true);
          else {
            enabled.checked = false;
            this.hooks.toast('Nicht bestätigt: der Bot bleibt aus.', true);
          }
        });
        return;
      }
      runner.setEnabled(bot.id, turnOn);
    });
    return h('label', { class: 'switch bots-switch' }, enabled, h('span', { class: 'slider' }));
  }

  /** Mode of the bot, changed on its page: acting on its own is explained and confirmed first, like in its form. */
  private modeBox(bot: BotSettings): HTMLElement | null {
    if (isAlarmBot(bot)) return h('p', { class: 'small muted bots-mode-text' }, modeExplanation(bot));
    const pick = (mode: BotSettings['mode']) => {
      const next = { ...bot, mode } as BotSettings;
      const save = () => {
        try {
          this.check(next);
          this.hooks.runner.update(next);
          this.hooks.toast(`Gespeichert: ${BOT_MODE_NAMES[mode]}.`);
        } catch (error) {
          this.hooks.toast(readable((error as Error).message), true);
        }
      };
      if (mode === 'test') {
        save();
        return;
      }
      const what = bot.kind === 'carry' ? 'carry' : bot.kind === 'portfolio' && bot.venue === 'perps' ? 'perps' : bot.kind === 'switch' && bot.crossChain ? 'crossChain' : undefined;
      this.hooks.openDialog(
        mode === 'auto' ? 'Automatisch handeln?' : 'Vorher fragen?',
        [
          h('p', {}, modeExplanation(next)),
          bot.kind === 'guard' || bot.kind === 'switch' ? null : h('p', { class: 'small' }, `Seine Limits: bis ${dollarText(bot.maxTradeUsd)} je Aktion, ${dollarText(bot.maxDayUsd)} am Tag. Ändern: „Bearbeiten“.`),
          what ? (this.hooks.proven?.note(what) ?? null) : null,
        ],
        mode === 'auto' ? 'Ja, automatisch' : 'Ja, vorher fragen',
        () => {
          if (mode !== 'auto') {
            save();
            return true;
          }
          void this.hooks.authenticate('Bot automatisch handeln lassen').then((ok) => {
            if (!ok) {
              this.hooks.toast('Nicht bestätigt: nichts geändert.', true);
              return;
            }
            save();
            this.hooks.closeDialog();
          });
          return false;
        },
      );
    };
    return h(
      'div',
      { class: 'bots-mode-line' },
      h(
        'div',
        { class: 'segmented', role: 'group', 'aria-label': 'Modus des Bots' },
        ...(Object.keys(BOT_MODE_NAMES) as BotSettings['mode'][]).map((mode) =>
          h('button', { type: 'button', class: mode === bot.mode ? 'active' : '', 'aria-pressed': String(mode === bot.mode), onclick: () => (mode === bot.mode ? undefined : pick(mode)) }, BOT_MODE_NAMES[mode]),
        ),
      ),
      h('p', { class: 'small muted bots-mode-text' }, modeExplanation(bot)),
    );
  }

  /** A bot whose entry cannot be shown does not take the others with it, and it can be thrown out. */
  private safeCard(bot: BotSettings): HTMLElement {
    try {
      return this.botCard(bot, this.hooks.runner.state(bot.id));
    } catch (error) {
      const name = BOT_KIND_NAMES[bot.kind];
      this.hooks.broken(name, error);
      return h(
        'section',
        { class: 'card broken' },
        h('h2', {}, name),
        h('p', { class: 'error small' }, 'Dieser Bot lässt sich nicht anzeigen. Die anderen laufen weiter, der Grund steht im Protokoll (Verlauf, die Uhr oben auf der Übersicht).'),
        h('button', { type: 'button', class: 'danger', onclick: () => this.hooks.confirm(`${name} löschen?`, 'Der Bot und sein Verlauf werden aus der App entfernt. Was er gekauft hat, bleibt im Wallet.', 'Löschen', () => {
          this.hooks.runner.remove(bot.id);
          this.leave();
          this.hooks.opened();
        }) }, 'Löschen'),
      );
    }
  }

  /** Something on the tab needs a look (a proposal waits, a bot stopped with an error). */
  attention(): boolean {
    const runner = this.hooks.runner;
    if (runner.proposals().length || this.shortPlans().length) return true;
    return runner.list().some((bot) => runner.state(bot.id).failures > 0);
  }

  /** For the overview: proposals that wait for the user. */
  proposalCount(): number {
    return this.hooks.runner.proposals().length;
  }

  // ---------------------------------------------------------------- status and emergency stop

  /** Why no bot runs at all, on the list and on the page of every bot: it said "Startet beim nächsten Durchlauf", and none came. */
  private standing(): HTMLElement | null {
    if (this.hooks.runner.halted) return h('div', { class: 'alert warn bots-standing' }, 'Der Not-Aus ist an: Kein Bot handelt, auch dieser nicht. Du schaltest ihn auf der Liste der Bots wieder aus.');
    if (this.hooks.backgroundOn()) return null;
    return h(
      'div',
      { class: 'alert warn bots-standing' },
      'Die Bots laufen zusammen mit dem Bot im Hintergrund, und der ist aus.',
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'small-button', onclick: () => this.hooks.setBackground(true) }, 'Hintergrund einschalten')),
    );
  }

  private statusCard(): HTMLElement {
    const runner = this.hooks.runner;
    const bots = runner.list();
    const on = bots.filter((bot) => bot.enabled && !runner.state(bot.id).done);
    const halted = runner.halted;
    const today = bots.reduce(
      (sum, bot) => {
        const state = runner.state(bot.id);
        if (state.day !== todayKey()) return sum;
        return { actions: sum.actions + state.dayActions, usd: sum.usd + state.dayUsd };
      },
      { actions: 0, usd: 0 },
    );
    const active = h('input', { type: 'checkbox', checked: !halted, 'aria-label': 'Bots aktiv' });
    active.addEventListener('change', () => {
      if (!active.checked) {
        runner.setHalted(true);
        this.hooks.toast('Not-Aus: kein Bot handelt mehr.');
        return;
      }
      void this.hooks.authenticate('Bots wieder einschalten').then((ok) => {
        if (ok) {
          runner.setHalted(false);
          this.hooks.toast('Bots wieder an.');
        } else {
          active.checked = false;
          this.hooks.toast('Nicht bestätigt: der Not-Aus bleibt an.', true);
        }
      });
    });
    const doing = `Heute ${today.actions} ${today.actions === 1 ? 'Aktion' : 'Aktionen'}${today.usd > 0 ? ` · ${dollarText(today.usd)} bewegt` : ''}`;
    return h(
      'section',
      { class: `card bots-status${halted ? ' halted' : ''}` },
      h(
        'label',
        { class: 'switch' },
        h(
          'span',
          { class: 'big' },
          halted ? 'Not-Aus: alle Bots stehen' : on.length ? `${on.length} ${on.length === 1 ? 'Bot' : 'Bots'} an` : 'Kein Bot an',
          h('span', { class: 'switch-sub' }, doing),
        ),
        active,
        h('span', { class: 'slider' }),
      ),
      h('p', { class: 'small muted' }, halted ? 'Einschalten geht nur mit Fingerabdruck oder PIN.' : 'Ausschalten = Not-Aus: Sofort handelt kein Bot mehr.'),
      on.length && !halted ? this.standing() : null,
    );
  }

  // ---------------------------------------------------------------- proposals (mode "ask")

  /** The proposal of one bot, on its page. */
  private waitsFor(bot: BotSettings): HTMLElement | null {
    return this.proposalsCard(bot.id);
  }

  private proposalsCard(only?: string): HTMLElement | null {
    const runner = this.hooks.runner;
    const list = runner.proposals().filter(({ bot }) => only === undefined || bot.id === only);
    if (!list.length) return null;
    return h(
      'section',
      { class: 'card bots-proposals' },
      h('h2', {}, list.length === 1 ? 'Ein Vorschlag wartet' : `${list.length} Vorschläge warten`),
      ...list.map(({ bot, state }) => {
        const pending = state.pending!;
        return h(
          'div',
          { class: 'bots-proposal', 'data-id': bot.id },
          h(
            'div',
            { class: 'row space' },
            h('span', { class: 'logo-line small muted' }, kindIcon(bot.kind), `${BOT_KIND_NAMES[bot.kind]} · ${chainLabel(bot.chainId)}`),
            h('span', { class: 'small muted' }, `gilt bis ${pointText(pending.expiresAt)}`),
          ),
          h('p', { class: 'big bots-proposal-title' }, pending.title),
          pending.lines.length ? h('ul', { class: 'bots-lines small' }, ...pending.lines.map((line) => h('li', {}, line))) : null,
          h(
            'div',
            { class: 'actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'primary',
                onclick: () =>
                  void this.hooks.runTrade('Vorschlag ausführen', async (progress) => {
                    const text = await runner.confirm(bot.id, progress);
                    this.hooks.toast(`Ausgeführt: ${text}`);
                  }),
              },
              'Ausführen',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'secondary',
                onclick: () => {
                  runner.dismiss(bot.id);
                  this.hooks.toast('Vorschlag verworfen.');
                },
              },
              'Verwerfen',
            ),
          ),
        );
      }),
    );
  }

  // ---------------------------------------------------------------- one bot

  private botCard(bot: BotSettings, state: BotState): HTMLElement {
    const runner = this.hooks.runner;
    const title = bot.kind === 'order' ? ORDER_TYPE_NAMES[bot.type] : BOT_KIND_NAMES[bot.kind];
    const chains = bot.kind === 'gas' || bot.kind === 'harvest' || bot.kind === 'portfolio' ? bot.chains : [bot.chainId];
    const now = Date.now();
    // (nothing runs while the emergency stop is on or the background is off: that stands on the page of the bot, too)
    const standing = bot.enabled && !state.done ? this.standing() : null;
    const standText = state.note ?? (state.done ? 'Erledigt.' : !bot.enabled ? 'Aus.' : state.lastError ? 'Noch ohne Ergebnis.' : standing ? 'Noch nicht gestartet.' : 'Startet beim nächsten Durchlauf.');
    const stand = h(
      'div',
      { class: `bots-note${state.done ? ' done' : state.note ? '' : ' muted'}` },
      state.done ? icon('check') : null,
      h('span', { class: 'bots-note-text' }, h('span', { class: 'bots-label' }, state.done ? 'Erledigt' : 'Stand'), standText),
    );
    const error =
      isFailing(state)
        ? h(
            'p',
            { class: 'error small bots-error' },
            `Fehler ${state.failures} von 5: ${state.lastError}${state.retryAt && bot.enabled ? ` Nächster Versuch ${whenText(state.retryAt, now)}.` : ''}`,
          )
        : null;
    const nextText = state.nextAt !== undefined ? whenText(state.nextAt, now) : '';
    const next =
      bot.enabled && !state.done && !state.pending && state.nextAt !== undefined && state.nextAt > now && bot.kind !== 'order' && bot.kind !== 'guard' && bot.kind !== 'dca' && !state.note?.includes(nextText)
        ? h('span', { class: 'small muted' }, `nächste Prüfung ${nextText}`)
        : null;
    const explanation = botExplanation(bot, { chainName: chainLabel, gasSymbol: (chainId) => (chainId === SOLANA_RELAY_ID ? 'SOL' : (chainInfo(chainId)?.gasSymbol ?? 'ETH')) });
    const about = this.hooks.folded(`bots-about-${bot.id}`, state.done ? 'Was er tat' : 'Was er tut', h('ul', { class: 'bots-lines small' }, ...explanation.map((line) => h('li', {}, line))));
    const limits = this.limitsBlock(bot, state, now);
    const facts = this.botFacts(bot, state);
    const holds = !bot.enabled || bot.mode === 'test' ? stillHolds(state) : undefined;
    return h(
      'section',
      { class: `card bots-card kind-${bot.kind}${bot.enabled ? '' : ' off'}${state.done ? ' finished' : ''}`, 'data-id': bot.id },
      h('p', { class: 'bots-summary' }, botSummary(bot)),
      h(
        'div',
        { class: 'bots-meta' },
        isAlarmBot(bot) ? h('span', { class: 'badge' }, 'Nur Meldung') : null,
        ...chains.map((chainId) => h('span', { class: 'bots-chain' }, inlineLogo(chainLogoUrl(chainId)), chainLabel(chainId))),
      ),
      standing,
      stand,
      holds
        ? h(
            'p',
            { class: 'small warning bots-holds' },
            `Er ${bot.enabled ? 'ist im Testmodus' : 'ist aus'}, hält aber noch ${holds}. Solange das so bleibt, sieht er nicht danach: kein Stopp, kein Verkauf, kein Wechsel.`,
          )
        : null,
      error,
      bot.kind === 'trader' ? traderBlock(bot, state, runner.learner(bot.id), this.hooks) : null,
      bot.kind === 'portfolio' ? portfolioBlock(bot, state, this.hooks) : null,
      bot.kind === 'carry' ? carryBlock(bot, state) : null,
      bot.kind === 'yield' && state.vault ? this.yieldParked(bot, state) : null,
      bot.kind === 'dca' ? this.dcaPlanBlock(bot, state, now) : null,
      bot.kind === 'dca' || bot.kind === 'order' ? parkBlock(bot, state, this.hooks) : null,
      bot.kind === 'dca' && bot.basket ? basketBlock(bot, state.parts, state.run, state.sold !== undefined) : null,
      bot.kind === 'dca' ? planSaleBlock(bot, state, this.hooks) : null,
      facts,
      state.done ? null : this.modeBox(bot),
      state.done ? null : limits,
      about,
      h(
        'div',
        { class: 'actions bots-actions' },
        // (one that is done has nothing to look at: "Bearbeiten" starts it again)
        state.done ? null : h(
          'button',
          {
            type: 'button',
            class: 'small-button',
            disabled: !bot.enabled || runner.halted,
            onclick: () => {
              this.hooks.toast('Prüfe …');
              runner
                .checkNow(bot.id)
                .then(() => {
                  const after = runner.state(bot.id);
                  this.hooks.toast(isFailing(after) ? after.lastError! : (after.note ?? 'Geprüft.'), isFailing(after));
                })
                .catch((caught: unknown) => this.hooks.toast((caught as Error).message, true));
            },
          },
          icon('play'),
          'Jetzt prüfen',
        ),
        h('button', { type: 'button', class: 'secondary small-button', onclick: () => this.editDialog(bot.kind, bot) }, icon('edit'), 'Bearbeiten'),
        h(
          'button',
          {
            type: 'button',
            class: 'secondary small-button',
            'aria-label': `${title} löschen`,
            onclick: () =>
              this.hooks.confirm(
                `${title} löschen?`,
                bot.kind === 'guard'
                  ? 'Der Schutz und sein Verlauf werden aus der App entfernt. Die Position bleibt und wird weiter verwaltet, nur ohne Schutz.'
                  : bot.kind === 'switch'
                    ? state.move
                      ? 'Er zieht gerade um: ohne ihn bleiben die Token des Umzugs im Wallet, bis du sie selbst anlegst. Der Bot und sein Verlauf werden aus der App entfernt.'
                      : 'Der Pool-Wechsler und sein Verlauf werden aus der App entfernt. Die Position bleibt und wird weiter verwaltet.'
                  : bot.kind === 'trader'
                    ? 'Der Bot, sein Lernstand und sein Verlauf werden aus der App entfernt. Was er mit echtem Geld gekauft hat, bleibt im Wallet.'
                    : bot.kind === 'portfolio' && bot.venue === 'perps'
                      ? Object.keys(state.portfolio?.perps ?? {}).length && !state.portfolio?.paper
                        ? `Der Bot und sein Verlauf werden aus der App entfernt. Seine Positionen (${Object.keys(state.portfolio!.perps!).join(', ')}) bleiben auf Hyperliquid offen, mit ihren Stops an der Börse, und niemand verwaltet sie mehr; Funding läuft weiter. Vorher schließen: „Alle Positionen schließen“ auf seiner Seite.`
                        : 'Der Bot und sein Verlauf werden aus der App entfernt. Das USDC bleibt im Perps-Konto auf Hyperliquid.'
                    : bot.kind === 'portfolio'
                      ? 'Der Bot und sein Verlauf werden aus der App entfernt. Die Coins, die er mit echtem Geld gekauft hat, bleiben im Wallet (verkauft wird nichts).'
                    : state.vault
                      ? `Er hält noch Geld in ${state.vault.name}: Es bleibt dort, und niemand holt es mehr zum Kauf. Abheben kannst du es auch danach${bot.chainId === SOLANA_RELAY_ID ? ': es steht als eigener Token im Wallet' : ' unter „Meine Vaults“'}. Der Bot und sein Verlauf werden aus der App entfernt.`
                      : 'Der Bot und sein Verlauf werden aus der App entfernt. Was er gekauft hat, bleibt im Wallet.',
                'Löschen',
                () => {
                  runner.remove(bot.id);
                  this.leave();
                  this.hooks.opened();
                  this.hooks.toast('Bot gelöscht.');
                },
              ),
          },
          icon('trash'),
        ),
        next,
      ),
      state.history.length ? this.hooks.folded(`bots-history-${bot.id}`, `Verlauf (${state.history.length})`, this.historyList(state)) : null,
    );
  }

  /** The bot's limits and what it used of them today (shown only; alarms and the protection have none). */
  private limitsBlock(bot: BotSettings, state: BotState, now: number): HTMLElement | null {
    if (isAlarmBot(bot)) return null;
    if (bot.kind === 'guard') {
      return h('p', { class: 'small muted bots-limits-text' }, 'Ohne Limits: er löst die ganze Position auf, auch wenn Gas gerade teuer ist.');
    }
    if (bot.kind === 'switch') {
      return h(
        'p',
        { class: 'small muted bots-limits-text' },
        state.move
          ? `Umzug ${state.move.title}: ${
              state.move.phase === 'exit'
                ? 'die Position wird aufgelöst'
                : state.move.phase === 'bridge'
                  ? `die Token sind mit Relay unterwegs nach ${chainLabel(state.move.target.chainId)}`
                  : 'die neue Position wird angelegt'
            } (seit ${pointText(state.move.at, now)}).`
          : 'Ohne Limits: er zieht die ganze Position um, nur mit ihren eigenen Token; das Gas zahlt das Wallet.',
      );
    }
    const used = usedToday(state, now);
    const share = bot.maxDayUsd > 0 ? Math.min(1, used.usd / bot.maxDayUsd) : 0;
    const bar = h('span', { class: 'bots-usage-bar' }, h('span', { class: 'bots-usage-fill' }));
    (bar.firstElementChild as HTMLElement).style.width = `${Math.round(share * 100)}%`;
    return h(
      'div',
      { class: 'bots-usage' },
      h(
        'div',
        { class: 'row space' },
        h('span', { class: 'bots-label' }, 'Limits heute'),
        h('span', { class: 'small' }, `${dollarText(used.usd)} von ${dollarText(bot.maxDayUsd)}`),
      ),
      bar,
      h(
        'span',
        { class: 'small muted' },
        `je Aktion bis ${dollarText(bot.maxTradeUsd)} · ${used.actions} von ${MAX_ACTIONS_PER_DAY} Aktionen${bot.kind === 'harvest' ? ' · Abholen zählt nicht' : ''}`,
      ),
    );
  }

  /** The yield optimizer's vault: where, how much went in, what it is worth, at which rate. */
  private yieldParked(bot: YieldBot, state: BotState): HTMLElement {
    const vault = state.vault!;
    const finder = this.hooks.runner.finderVault(vault.id);
    const value = vault.valueUsd ?? 0;
    return parkedBox(
      {
        name: vault.name,
        protocol: vault.protocol,
        chainId: bot.chainId,
        inUsd: vault.inUsd,
        valueUsd: value,
        apy: vault.apy ?? (finder ? (bot.withRewards ? finder.apy : (finder.apyBase ?? finder.apy)) : 0),
        earnedUsd: vault.inUsd !== undefined ? (vault.earnedUsd ?? 0) + value - vault.inUsd : vault.earnedUsd,
        tvlUsd: finder?.tvlUsd,
      },
      'yield-parked',
    );
  }

  /**
   * Savings plan: the next debit to the minute (weekday, date, time), what it takes, the turns after it, how far the
   * free money reaches and the reminder; a warning when the money is too little.
   */
  private dcaPlanBlock(bot: DcaBot, state: BotState, now: number): HTMLElement | null {
    if (state.done) return null;
    const tokenIn = tokenLabel(bot, bot.tokenIn);
    const tokenOut = dcaTarget(bot);
    if (!bot.enabled) return h('div', { class: 'bots-dca-next off' }, h('span', { class: 'bots-label' }, 'Nächste Abbuchung'), h('span', { class: 'small muted' }, 'Keine: der Sparplan ist aus.'));
    const nextAt = state.nextAt;
    const label = bot.mode === 'test' ? 'Nächster Testkauf (nichts wird abgebucht)' : bot.mode === 'ask' ? 'Nächste Abbuchung (nach deiner Bestätigung)' : 'Nächste Abbuchung';
    const funds = state.funds;
    const need = funds?.need ?? (Number(storedAmount(bot.amount)) || 0);
    const dollars = funds?.usd !== undefined ? ` (≈ ${dollarText(need * funds.usd)})` : '';
    const what = `${amountText(need)} ${tokenIn} → ${tokenOut}${dollars}`;
    const later = nextAt !== undefined && nextAt > now ? dcaTurns(bot, nextAt, 4).slice(1) : [];
    const remind = remindHoursOf(bot);
    const short = funds !== undefined && funds.covers < 1;
    return h(
      'div',
      { class: `bots-dca-next${short ? ' short' : ''}` },
      h('span', { class: 'bots-label' }, label),
      nextAt !== undefined && nextAt > now
        ? h('strong', { class: 'bots-dca-when' }, exactWhenText(nextAt))
        : h('strong', { class: 'bots-dca-when' }, state.pending ? 'Wartet auf deine Bestätigung' : 'Bei der nächsten Prüfung'),
      h('span', { class: 'small' }, `${what}${nextAt !== undefined && nextAt > now ? ` · ${countdownText(nextAt, now)}` : ''}`),
      later.length ? h('span', { class: 'small muted bots-dca-later' }, `Danach: ${later.map((at) => exactWhenText(at).replace(/\.\d{4},/, '.,').replace(/ /g, '\u00a0')).join(' · ')}`) : null,
      funds
        ? short
          ? h('div', { class: 'alert warn small bots-dca-short', role: 'status' }, h('strong', {}, 'Guthaben reicht nicht. '), dcaFundsText(bot, funds, nextAt, exactWhenText), h('span', { class: 'muted' }, ` Stand ${relative(funds.at)}.`))
          : h('span', { class: 'small muted bots-dca-funds' }, `${dcaFundsText(bot, funds, nextAt, exactWhenText)} Stand ${relative(funds.at)}.`)
        : null,
      h(
        'span',
        { class: 'small muted' },
        `${remind > 0 && bot.mode !== 'test' ? `Erinnerung ${remindLabel(remind)} vorher. ` : ''}Geplant auf die Minute; im Tiefschlaf des Handys kann der Kauf bis zu ein paar Minuten später kommen${this.hooks.backgroundOn() ? '' : ' (der Bot im Hintergrund ist aus: Gekauft wird erst, wenn er an ist)'}.`,
      ),
    );
  }

  /** Savings plans with real money whose free money is too little for their next buy (overview and tab dot). */
  shortPlans(): { bot: DcaBot; state: BotState }[] {
    const runner = this.hooks.runner;
    return runner
      .list()
      .filter((bot): bot is DcaBot => bot.kind === 'dca' && bot.enabled && bot.mode !== 'test')
      .map((bot) => ({ bot, state: runner.state(bot.id) }))
      .filter(({ state }) => !state.done && state.funds !== undefined && state.funds.covers < 1);
  }

  /** What the bot did so far, by its kind. */
  private botFacts(bot: BotSettings, state: BotState): HTMLElement | null {
    const facts: string[] = [];
    switch (bot.kind) {
      case 'dca':
        if (state.bought && (state.spent || state.spentUsd)) {
          const inSym = tokenLabel(bot, bot.tokenIn);
          const outSym = tokenLabel(bot, bot.tokenOut);
          facts.push(`Gekauft: ${amountText(state.bought)} ${outSym} für ${state.spent ? `${amountText(state.spent)} ${inSym}` : dollarText(state.spentUsd!)}`);
          if (state.spentUsd) facts.push(`Ø ${priceUsdText(state.spentUsd / state.bought)} je ${outSym}`);
        }
        break;
      case 'yield':
        // the vault with its numbers stands above (yieldParked)
        if (state.vault && state.vault.valueUsd === undefined) facts.push(`Geparkt in ${state.vault.name} (${state.vault.protocol})`);
        break;
      case 'harvest':
        if (state.toSwap?.length) facts.push(`Noch zu tauschen: ${state.toSwap.map((reward) => reward.symbol).join(', ')}`);
        break;
      default:
        break;
    }
    const last = state.history.find((entry) => entry.ok && !entry.test);
    if (last) facts.push(`Zuletzt ${relative(last.at)}`);
    return facts.length ? h('p', { class: 'small muted bots-facts' }, facts.join(' · ')) : null;
  }

  private historyList(state: BotState): HTMLElement {
    return h(
      'ul',
      { class: 'bots-history' },
      ...state.history.map((entry) => {
        const explorer = entry.hash && entry.chainId ? explorerOf(entry.chainId) : undefined;
        return h(
          'li',
          { class: entry.test ? 'test' : entry.ok ? 'ok' : 'failed' },
          h('span', { class: 'bots-history-icon', 'aria-hidden': 'true' }, icon(entry.test ? (entry.paper ? 'trend' : 'search') : entry.ok ? 'check' : 'close')),
          h(
            'span',
            { class: 'bots-history-main' },
            h('span', {}, entry.text),
            h(
              'span',
              { class: 'small muted' },
              dotted([relative(entry.at), entry.usd !== undefined ? dollarText(entry.usd) : '', entry.test && (entry.paper ? 'Papier, nichts gesendet' : 'Test, nichts gesendet')]),
            ),
          ),
          explorer
            ? h(
                'button',
                { type: 'button', class: 'icon-button', title: 'Im Explorer', 'aria-label': 'Im Explorer öffnen', onclick: () => this.hooks.openUrl(`${explorer}/tx/${entry.hash}`) },
                icon('external'),
              )
            : null,
        );
      }),
    );
  }

  // ---------------------------------------------------------------- new bots

  private templatesCard(): HTMLElement {
    const fits = this.recommendations();
    const order = [...TEMPLATE_ORDER].sort((a, b) => Number(fits.has(b)) - Number(fits.has(a)));
    return h(
      'section',
      { class: 'card bots-templates' },
      h('p', { class: 'small muted' }, 'Jeder neue Bot startet im Testmodus: er zeigt nur, was er tun würde. Handeln lässt du ihn erst, wenn du den Modus änderst.'),
      h(
        'ul',
        { class: 'bots-template-list' },
        ...order.map((kind) => {
          const fit = fits.get(kind);
          return h(
            'li',
            { class: `bots-template-row${fit ? ' fits' : ''}`, 'data-id': kind },
            h(
              'div',
              { class: 'bots-template-head' },
              kindIcon(kind),
              h(
                'span',
                { class: 'bots-title' },
                h('strong', {}, BOT_KIND_NAMES[kind]),
              ),
              h(
                'button',
                { type: 'button', class: 'bots-template small-button', 'aria-label': `${BOT_KIND_NAMES[kind]} anlegen`, onclick: () => this.editDialog(kind) },
                icon('plus'),
                'Anlegen',
              ),
            ),
            h('p', { class: 'small muted bots-template-short' }, BOT_GUIDES[kind].short),
            fit ? h('span', { class: 'bots-fit small' }, icon('star'), fit) : null,
            this.hooks.folded(`bots-how-${kind}`, 'So arbeitet er', guideList(kind)),
          );
        }),
      ),
    );
  }

  /**
   * Bots that fit the wallet as last read, with the reason: a protection for positions with a token that can fall,
   * the yield optimizer for idle stablecoins, the gas guard where the gas coin runs low next to positions.
   */
  private recommendations(): Map<BotKind, string> {
    const out = new Map<BotKind, string>();
    const bots = this.hooks.runner.list();
    const unguarded = this.hooks
      .positions()
      .filter((position) => position.tokens.length === 2 && !bots.some((bot) => bot.kind === 'guard' && bot.slotId === position.slotId));
    if (unguarded.length) {
      const pairs = [...new Set(unguarded.map((position) => position.pair))];
      const names = pairs.slice(0, 2);
      out.set('guard', `Passt zu dir: ${unguarded.length === 1 ? `deine Position ${names[0]} hat` : `${unguarded.length} Positionen (${names.join(', ')}${pairs.length > 2 ? ' …' : ''}) haben`} noch keinen Schutz.`);
    }
    // a position whose pair has a clearly better pool (the finder's 30-day mean) and no switcher yet
    for (const position of this.hooks.positions()) {
      if (bots.some((bot) => bot.kind === 'switch' && bot.slotId === position.slotId)) continue;
      const candidate = this.betterFor(position);
      if (!candidate) continue;
      out.set(
        'switch',
        `Passt zu dir: für ${position.pair} gibt es einen klar besseren Pool (${candidate.name}: Ø 30 Tage ${percentText(candidate.betterApr)} statt ${percentText(candidate.currentApr)}).`,
      );
      break;
    }
    const tokens = this.hooks.walletTokens();
    const idle = tokens.filter((token) => token.address && this.hooks.isDollar(token.chainId, token.address, token.symbol) && (token.usd ?? 0) >= IDLE_STABLE_USD);
    if (idle.length && !bots.some((bot) => bot.kind === 'yield')) {
      const best = idle.reduce((a, b) => ((b.usd ?? 0) > (a.usd ?? 0) ? b : a));
      out.set('yield', `Passt zu dir: ${best.symbol} für ${money(best.usd ?? 0)} liegt ohne Zinsen auf ${chainLabel(best.chainId)}.`);
    } else if (!bots.some((bot) => bot.kind === 'yield')) {
      const best = (this.hooks.solanaTokens?.() ?? []).filter((choice) => choice.stable && (choice.usd ?? 0) >= IDLE_STABLE_USD).sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0))[0];
      if (best) out.set('yield', `Passt zu dir: ${best.symbol} für ${money(best.usd ?? 0)} liegt ohne Zinsen auf Solana.`);
    }
    const low = this.hooks
      .positionChains()
      .filter((chainId) => {
        const native = tokens.find((token) => token.chainId === chainId && !token.address);
        return native?.usd !== undefined && native.usd < LOW_GAS_USD;
      });
    const sol = this.hooks.positions().some((position) => position.solana) ? this.hooks.solanaTokens?.()?.find((choice) => choice.token === NATIVE) : undefined;
    if (sol?.usd !== undefined && sol.usd < LOW_GAS_USD) low.push(SOLANA_RELAY_ID);
    if (low.length && !bots.some((bot) => bot.kind === 'gas')) out.set('gas', `Passt zu dir: wenig Gas auf ${low.map((chainId) => chainLabel(chainId)).join(', ')}.`);
    const lying = (this.hooks.merklRewards?.() ?? []).filter((chain) => chain.usd >= MERKL_FIT_USD && !bots.some((bot) => bot.kind === 'harvest' && bot.chains.includes(chain.chainId)));
    if (lying.length) {
      out.set('harvest', `Passt zu dir: ${money(lying.reduce((sum, chain) => sum + chain.usd, 0))} Rewards liegen bei Merkl (${lying.map((chain) => chainLabel(chain.chainId)).join(', ')}).`);
    }
    const core = this.hooks.coreUsdc?.();
    if (core !== undefined && core >= IDLE_STABLE_USD && !bots.some((bot) => bot.kind === 'carry')) {
      out.set('carry', `Passt zu dir: ${money(core)} USDC liegen auf HyperCore; der Funding-Carry verdient dort das Funding der Longs.`);
    }
    return out;
  }

  private aboutCard(): HTMLElement {
    return h(
      'section',
      { class: 'card muted-card' },
      this.hooks.folded(
        'bots-about',
        'So schützen sich die Bots',
        h(
          'ul',
          { class: 'bots-lines small' },
          h('li', {}, 'Testmodus: der Bot rechnet alles mit echten Kursen durch, sendet aber nichts. „Vorher fragen“: er schlägt vor, du bestätigst mit Fingerabdruck oder PIN. „Automatisch“: er handelt allein, aber nur innerhalb seiner Limits je Aktion und je Tag (höchstens 24 Aktionen am Tag).'),
          h('li', {}, 'Getauscht wird über denselben Weg wie im Reiter Swap: die direkten Pools aller DEXe und die Aggregatoren KyberSwap und Velora, der beste nach Gas; auf Solana (Sparplan und Kurs-Order) Jupiter, Raydium und Relay. Verlöre ein Tausch deutlich mehr Wert als die Slippage, tauscht der Bot nicht.'),
          h('li', {}, 'Läuft gerade ein Rebalance auf der Chain, warten die Bots. Was die Positionen als Rest im Wallet halten, fassen sie nicht an, und vom Gas-Coin bleibt immer genug für weitere Transaktionen.'),
          h('li', {}, 'Nach 5 Fehlern in Folge schaltet sich ein Bot aus und meldet sich. Der Schalter „Bots aktiv“ ist der Not-Aus für alle.'),
          h('li', {}, 'Die Bots laufen mit dem Bot im Hintergrund (Übersicht). Preis-Orders prüfen bei jedem Durchlauf (im Hintergrund jede Minute) und lösen erst aus, wenn die Bedingung zweimal hintereinander gilt.'),
        ),
      ),
    );
  }

  /** The form of a bot: new (from a template) or to change one. */
  editDialog(kind: BotKind, existing?: BotSettings, preset?: BotPreset): void {
    const settings = this.hooks.settings;
    const chains = knownChainIds(settings);
    // savings plans, price orders, the gas guard and the yield optimizer also run on Solana, with the Solana wallet of the app
    const onSolana =
      (kind === 'dca' || kind === 'order' || kind === 'gas' || kind === 'yield') &&
      (this.hooks.solanaTokens?.() !== undefined || existing?.chainId === SOLANA_RELAY_ID || (existing?.kind === 'gas' && existing.chains.includes(SOLANA_RELAY_ID)));
    const base = existing ?? this.defaults(kind, chains, preset);
    const message = h('p', { class: 'error small', role: 'alert' });
    const labels: Record<string, string> = { ...(base.labels ?? {}) };

    // ------------------------------------------------ common fields
    const chainSelect = h(
      'select',
      { 'aria-label': 'Chain' },
      ...[...chains, ...(onSolana ? [SOLANA_RELAY_ID] : [])].map((chainId) => h('option', { value: chainId, selected: chainId === base.chainId }, chainLabel(chainId))),
    );
    let mode: BotMode = base.mode;
    const modeButtons = (['test', 'ask', 'auto'] as BotMode[]).map((value) =>
      h('button', { type: 'button', class: value === mode ? 'active' : '', 'aria-label': `Modus ${BOT_MODE_NAMES[value]}` }, BOT_MODE_NAMES[value]),
    );
    const modeHint = h('p', { class: 'small muted' });
    const showMode = () => {
      modeButtons.forEach((button, index) => button.classList.toggle('active', (['test', 'ask', 'auto'] as BotMode[])[index] === mode));
      modeHint.textContent =
        mode === 'test'
          ? 'Testmodus: rechnet mit echten Kursen durch und zeigt im Verlauf, was er getan hätte. Nichts wird gesendet.'
          : mode === 'ask'
            ? 'Vorher fragen: der Bot schlägt jede Aktion vor (Benachrichtigung), du führst sie im Reiter Bots aus.'
            : 'Automatisch: der Bot handelt allein, innerhalb seiner Limits. Du bestätigst das einmal mit Fingerabdruck oder PIN.';
    };
    modeButtons.forEach((button, index) =>
      button.addEventListener('click', () => {
        mode = (['test', 'ask', 'auto'] as BotMode[])[index]!;
        showMode();
      }),
    );
    showMode();
    const maxTrade = moneyInput(base.maxTradeUsd, 'Höchstens je Aktion in Dollar');
    const maxDay = moneyInput(base.maxDayUsd, 'Höchstens am Tag in Dollar');
    const slippage = h('input', { type: 'text', inputmode: 'decimal', value: exactInput(base.slippagePercent), 'aria-label': 'Slippage in Prozent', autocomplete: 'off' });
    const alarmOnly = () => kind === 'order' && isAlarm(orderType.value as OrderType);

    // ------------------------------------------------ kind fields
    const body = h('div', { class: 'bots-form-body' });
    type Prefer = 'stable' | 'native';
    const tokenSelects: {
      select: HTMLSelectElement;
      value: BotToken | undefined;
      native: boolean;
      filter?: (choice: TokenChoice) => boolean;
      prefer?: Prefer;
      /** Only the stablecoins the prices know, or none of them. */
      stables?: 'only' | 'none';
      /** The search over everything that trades on the chain. */
      search?: BuySearch;
    }[] = [];
    const tokenSelect = (label: string, value: BotToken | undefined, native = true, filter?: (choice: TokenChoice) => boolean, prefer?: Prefer, stables?: 'only' | 'none') => {
      // until the list is loaded the bot's own token stays chosen (saving early keeps it)
      const known = value ? labels[value.toLowerCase()] : undefined;
      const select = h('select', { 'aria-label': label }, h('option', { value: known ? value! : '' }, known ?? 'Lade Token …'));
      tokenSelects.push({ select, value, native, filter, prefer, stables });
      return select;
    };
    const fillTokens = async () => {
      const chainId = chainSelect.value;
      const extra = tokenSelects.map((entry) => entry.value).filter((token): token is string => Boolean(token && token !== NATIVE));
      const choices = await this.tokenChoices(chainId, extra, labels);
      const stable = tokenSelects.some((entry) => entry.prefer === 'stable') ? await this.preferredStable(chainId, choices) : undefined;
      const oracle = tokenSelects.some((entry) => entry.stables) ? await this.hooks.wallet.oracle(chainId).catch(() => undefined) : undefined;
      const isStable = (choice: TokenChoice) => choice.token !== NATIVE && Boolean(oracle?.isStable(choice.token));
      if (chainSelect.value !== chainId) return; // changed meanwhile
      for (const entry of tokenSelects) {
        const list = choices.filter(
          (choice) =>
            (entry.native || choice.token !== NATIVE) &&
            (!entry.filter || entry.filter(choice)) &&
            (!entry.stables || !oracle || (entry.stables === 'only') === isStable(choice)),
        );
        // chosen in the search while the list was read
        const picked = entry.search && entry.value;
        if (picked && !list.some((choice) => sameToken(choice.token, picked))) list.push({ token: picked, symbol: labels[picked.toLowerCase()] ?? shortAddress(picked) });
        // the token chosen before (if this chain has it), the bot's own, else a sensible one: not twice the gas coin
        const shown = list.some((choice) => sameToken(choice.token, entry.select.value)) ? entry.select.value : undefined;
        const current = shown || entry.value || (entry.prefer === 'stable' ? stable : entry.prefer === 'native' ? NATIVE : undefined);
        entry.select.replaceChildren(
          ...list.map((choice) => h('option', { value: choice.token, selected: sameToken(choice.token, current) }, choice.symbol)),
        );
        for (const choice of list) labels[choice.token.toLowerCase()] = choice.symbol;
        entry.select.dispatchEvent(new Event('change'));
      }
    };
    const assets = () => this.hooks.assets?.() ?? { tokens: assetsOf(), live: new Map<string, RwaLive>() };
    const onChain: ((from: string, to: string) => void)[] = [];
    let shownChain = chainSelect.value;
    chainSelect.addEventListener('change', () => {
      const { tokens, live } = assets();
      for (const entry of tokenSelects) {
        // the same fund or share on the other chain, where it trades there
        const asset = entry.search && assetAt(tokens, shownChain, entry.select.value);
        const place = asset && placeOn(asset, chainSelect.value, live);
        entry.value = place?.address;
        if (place) labels[place.address.toLowerCase()] = symbolOn(asset, chainSelect.value, place.address);
        entry.search?.close();
      }
      for (const move of onChain) move(shownChain, chainSelect.value);
      shownChain = chainSelect.value;
      void fillTokens();
    });
    /** The search under a choice of a token: what it finds is added to the choice and chosen. */
    const searchFor = (select: HTMLSelectElement): HTMLElement => {
      const entry = tokenSelects.find((candidate) => candidate.select === select)!;
      entry.search = buySearch(
        () => this.buyable(chainSelect.value),
        () => chainLabel(chainSelect.value),
        (token) => {
          entry.value = token.address;
          labels[token.address.toLowerCase()] = token.symbol;
          let option = [...select.options].find((candidate) => sameToken(candidate.value, token.address));
          if (!option) select.append((option = h('option', { value: token.address }, token.symbol)));
          select.value = option.value;
          select.dispatchEvent(new Event('change'));
        },
        undefined,
        (term) => this.moreCoins(chainSelect.value, term),
      );
      return entry.search.element;
    };
    /** What a buy costs now, asked again whenever the form changes, and what to know of the token. */
    const costOf = (tokenIn: HTMLSelectElement, tokenOut: HTMLSelectElement, amount: HTMLInputElement, startsAt?: () => number): { element: HTMLElement; refresh(): void } => {
      const notes = h('div', { class: 'buy-notes' });
      const box = h('div', { class: 'buy-cost-holder' });
      let asked = 0;
      let last = '';
      let timer: ReturnType<typeof setTimeout> | undefined;
      const refresh = () => {
        const chainId = chainSelect.value;
        const [paid, bought] = [tokenIn.value, tokenOut.value];
        notes.replaceChildren(...assetNotes(bought ? assetAt(assets().tokens, chainId, bought) : undefined, startsAt?.()));
        const value = normalizeAmount(amount.value);
        const slip = parseNumber(slippage.value);
        const limit = parseNumber(maxTrade.value);
        const question = [chainId, paid, bought, value, slip, limit].join('|');
        if (question === last) return;
        last = question;
        const mine = ++asked;
        clearTimeout(timer);
        if (!paid || !bought || paid === bought || !(Number(value) > 0)) {
          box.replaceChildren();
          return;
        }
        const symbol = tokenOut.selectedOptions[0]?.textContent ?? '';
        box.replaceChildren(h('p', { class: 'small muted buy-cost-wait' }, 'Prüfe, was ein Kauf kostet …'));
        timer = setTimeout(() => {
          this.hooks.runner.probeBuy(chainId, paid, bought, value, slip > 0 ? slip : DEFAULT_SLIPPAGE, limit).then(
            (probe) => {
              if (mine === asked) box.replaceChildren(buyCostBox(probe, symbol, kind === 'order'));
            },
            (error: unknown) => {
              if (mine !== asked) return;
              // asked again with the next change, also with the same numbers
              last = '';
              box.replaceChildren(h('div', { class: 'buy-cost bad', role: 'status' }, h('strong', {}, `${symbol} lässt sich hier gerade nicht kaufen`), h('p', { class: 'small' }, (error as Error).message)));
            },
          );
        }, PROBE_WAIT_MS);
      };
      for (const element of [tokenIn, tokenOut]) element.addEventListener('change', refresh);
      for (const element of [amount, slippage, maxTrade]) element.addEventListener('input', refresh);
      return { element: h('div', {}, notes, box), refresh };
    };

    // an amount typed in a token: the field names the token, a line under it shows its dollars (and the limit per action)
    const amountShows: (() => void)[] = [];
    const tokenAmount = (label: string, input: HTMLInputElement, select: HTMLSelectElement, limitText?: (usd: number, limit: number) => string) => {
      const title = h('span', {}, label);
      const usd = h('span', { class: 'small muted bots-amount-usd', role: 'status' });
      let asked = 0;
      const show = () => {
        const token = select.value;
        const symbol = token ? select.selectedOptions[0]?.textContent : undefined;
        title.textContent = symbol ? `${label} in ${symbol}` : label;
        const mine = ++asked;
        const value = Number(normalizeAmount(input.value));
        if (!token || !(value > 0) || !Number.isFinite(value)) {
          usd.textContent = '';
          return;
        }
        const chainId = chainSelect.value;
        void this.priceOf(chainId, token).then((price) => {
          if (mine !== asked) return;
          if (price === undefined) {
            usd.textContent = '';
            return;
          }
          const dollars = value * price;
          const limit = parseNumber(maxTrade.value);
          const over = limitText && limit > 0 && dollars > limit ? limitText(dollars, limit) : '';
          usd.textContent = glue(`≈ ${money(dollars)}${over ? ` · ${over}` : ''}`);
          usd.classList.toggle('warning', Boolean(over));
        });
      };
      input.addEventListener('input', show);
      select.addEventListener('change', show);
      amountShows.push(show);
      return h('label', { class: 'field' }, title, input, usd);
    };
    maxTrade.addEventListener('input', () => amountShows.forEach((show) => show()));

    const orderType = h(
      'select',
      { 'aria-label': 'Art der Order' },
      ...(Object.keys(ORDER_TYPE_NAMES) as OrderType[]).map((type) =>
        h('option', { value: type, selected: base.kind === 'order' && base.type === type }, ORDER_TYPE_NAMES[type]),
      ),
    );
    const chainChips = this.chainChips(base.kind === 'gas' || base.kind === 'harvest' || base.kind === 'portfolio' ? base.chains : [base.chainId], kind === 'gas' && onSolana ? [...chains, SOLANA_RELAY_ID] : chains);
    let build: () => BotSettings;

    switch (kind) {
      case 'dca': {
        const dca = base.kind === 'dca' ? base : undefined;
        const tokenIn = tokenSelect('Zahlen mit', dca?.tokenIn, true, undefined, 'stable');
        const tokenOut = tokenSelect('Kaufen', dca?.tokenOut, true, undefined, 'native');
        const amount = h('input', { type: 'text', inputmode: 'decimal', value: amountInput(dca?.amount ?? ''), placeholder: '50', 'aria-label': 'Betrag je Kauf', autocomplete: 'off' });
        // one token, or a basket of several with their shares
        let many = dca?.basket !== undefined;
        const paid = () => {
          const symbol = tokenIn.selectedOptions[0]?.textContent ?? '';
          const value = Number(normalizeAmount(amount.value)) || 0;
          // the bot buys for at most its limit per action at once
          const limit = parseNumber(maxTrade.value);
          return { token: tokenIn.value, symbol, amount: this.paysInDollars(chainSelect.value, tokenIn.value, symbol) && limit > 0 ? Math.min(value, limit) : value };
        };
        const editor = basketEditor(dca, {
          tokens: () => this.basketTokens(chainSelect.value),
          chain: () => ({ id: chainSelect.value, name: chainLabel(chainSelect.value) }),
          labels,
          pay: paid,
          startsAt: () => firstBuyAt(),
          more: (term) => this.moreCoins(chainSelect.value, term),
          probe: (token, part) => this.hooks.runner.probeBuy(chainSelect.value, tokenIn.value, token, normalizeAmount(part.toFixed(6).replace('.', ',')), parseNumber(slippage.value) > 0 ? parseNumber(slippage.value) : DEFAULT_SLIPPAGE),
        });
        onChain.push((from, to) => {
          const { tokens, live } = assets();
          const coins = this.basketTokens(to);
          editor.moveTo((token) => {
            const asset = assetAt(tokens, from, token);
            const place = asset && placeOn(asset, to, live);
            if (place) return { token: place.address, symbol: symbolOn(asset, to, place.address) };
            const symbol = labels[token.toLowerCase()];
            const coin = asset ? undefined : sameCoinIn(coins, symbol);
            return coin && { token: coin.address, symbol: coin.symbol };
          });
        });
        const every = h('select', { 'aria-label': 'Wie oft' }, ...INTERVALS.map(([hours, text]) => h('option', { value: String(hours), selected: hours === (dca?.everyHours ?? 24) }, text)));
        const maxPrice = h('input', { type: 'text', inputmode: 'decimal', value: dca?.maxPriceUsd ? exactInput(dca.maxPriceUsd) : '', placeholder: 'keine', 'aria-label': 'Kaufgrenze in Dollar', autocomplete: 'off' });
        const dip = h('input', { type: 'checkbox', checked: dca?.dipBoost ?? false, 'aria-label': 'Mehr bei Rücksetzern' });
        // the reminder: shorter than the time between two buys (a plan from before 1.52.0 shows the one it has)
        const remind = h('select', { 'aria-label': 'Erinnerung vor dem Kauf' });
        let remindChosen = dca ? remindHoursOf(dca) : undefined;
        const fillRemind = () => {
          const hours = Number(every.value);
          const allowed = REMIND_CHOICES.filter(([value]) => value < hours);
          const wanted = remindChosen ?? defaultRemindHours(hours);
          const pick = allowed.some(([value]) => value === wanted) ? wanted : (allowed.filter(([value]) => value <= wanted).pop()?.[0] ?? 0);
          remind.replaceChildren(...allowed.map(([value, text]) => h('option', { value: String(value), selected: value === pick }, text)));
        };
        remind.addEventListener('change', () => (remindChosen = Number(remind.value)));
        every.addEventListener('change', fillRemind);
        fillRemind();
        // when the first (or, for a plan that runs, the next) buy comes: at once, as planned, or at a time to the minute
        const planned = existing ? this.hooks.runner.state(existing.id).nextAt : undefined;
        const keepPlan = planned !== undefined && planned > Date.now();
        const startMode = h(
          'select',
          { 'aria-label': existing ? 'Nächster Kauf' : 'Erster Kauf' },
          keepPlan ? h('option', { value: 'keep', selected: true }, `Wie geplant: ${exactWhenText(planned!)}`) : h('option', { value: 'now', selected: true }, 'Sofort'),
          h('option', { value: 'at' }, 'Zu einem Termin …'),
        );
        const tomorrowNine = new Date();
        tomorrowNine.setDate(tomorrowNine.getDate() + 1);
        tomorrowNine.setHours(9, 0, 0, 0);
        const startInput = h('input', { type: 'datetime-local', value: localDateTime(keepPlan ? planned! : tomorrowNine.getTime()), 'aria-label': 'Termin des Kaufs', step: '60' });
        const startField = field('Termin (Datum und Uhrzeit)', startInput);
        const showStart = () => (startField.hidden = startMode.value !== 'at');
        const firstBuyAt = () => (startMode.value === 'keep' && planned !== undefined ? planned : startMode.value === 'at' ? new Date(startInput.value).getTime() || Date.now() : Date.now());
        startMode.addEventListener('change', showStart);
        showStart();
        // how far the free money of the wallet reaches (the bot itself also leaves what positions and other bots keep)
        const cover = h('p', { class: 'small muted bots-dca-cover', role: 'status' });
        const showCover = () => {
          const held =
            chainSelect.value === SOLANA_RELAY_ID
              ? undefined
              : this.hooks.walletTokens().find((token) => token.chainId === chainSelect.value && (tokenIn.value === NATIVE ? token.address === undefined : token.address !== undefined && sameToken(tokenIn.value, token.address)));
          const per = Number(normalizeAmount(amount.value));
          if (!tokenIn.value || !(per > 0)) {
            cover.textContent = '';
            return;
          }
          const symbol = tokenIn.selectedOptions[0]?.textContent ?? '';
          const have =
            chainSelect.value === SOLANA_RELAY_ID
              ? (this.hooks.solanaTokens?.()?.find((choice) => choice.token === tokenIn.value)?.amount ?? 0)
              : held
                ? Number(formatUnits(held.amount, held.decimals))
                : 0;
          const covers = dcaCovers(have, per);
          cover.textContent = glue(
            covers < 1
              ? `Im Wallet: ${amountText(have)} ${symbol}, zu wenig für einen Kauf. Fülle ${symbol} nach, sonst lässt er die Käufe aus (er meldet sich vorher).`
              : `Im Wallet: ${amountText(have)} ${symbol}, reicht für ${covers === 1 ? '1 Kauf' : `${covers} Käufe`}.`,
          );
          cover.classList.toggle('warning', covers < 1);
        };
        amount.addEventListener('input', showCover);
        tokenIn.addEventListener('change', showCover);
        const cost = costOf(tokenIn, tokenOut, amount, firstBuyAt);
        for (const element of [startMode, startInput]) element.addEventListener('change', () => (many ? editor.refresh() : cost.refresh()));
        const buyField = field('Kaufen', tokenOut);
        const search = searchFor(tokenOut);
        const capField = field('Kaufgrenze (Preis in $, leer = immer)', maxPrice);
        const dipLine = switchLine('Mehr bei Rücksetzern', dip, '1,5-fach, wenn der Kurs 10 % unter dem Schnitt von 30 Tagen liegt, halb so viel 20 % darüber. Im Rückblick meist 1 bis 2,5 % günstiger; der Betrag je Kauf schwankt dann zwischen der Hälfte und dem 1,5-Fachen.');
        const parkMost = h('input', { type: 'text', inputmode: 'decimal', value: amountInput(dca?.parkMost ?? ''), placeholder: 'alles', 'aria-label': 'Höchstens im Vault', autocomplete: 'off' });
        const park = parkSwitch(
          this.hooks.runner,
          dca && existing ? dca : undefined,
          base.id,
          () => ({ chainId: chainSelect.value, token: tokenIn.value, symbol: tokenIn.selectedOptions[0]?.textContent ?? '', amount: normalizeAmount(amount.value), everyHours: Number(every.value), most: parkMost.value.trim() ? normalizeAmount(parkMost.value) : undefined }),
          tokenAmount('Höchstens im Vault', parkMost, tokenIn),
        );
        for (const element of [tokenIn, every]) element.addEventListener('change', park.refresh);
        for (const element of [amount, parkMost]) element.addEventListener('input', park.refresh);
        const what = h('div', { class: 'segmented basket-or-token' });
        const showWhat = () => {
          what.replaceChildren(
            ...([[false, 'Ein Token'], [true, 'Korb aus mehreren']] as const).map(([value, text]) =>
              h(
                'button',
                {
                  type: 'button',
                  class: many === value ? 'active' : '',
                  'aria-pressed': String(many === value),
                  onclick: () => {
                    if (many === value) return;
                    many = value;
                    // a fund chosen before is the first one of the basket
                    if (many && !editor.parts().length && dca?.tokenOut && sameToken(dca.tokenOut, tokenOut.value)) editor.add(tokenOut.value, tokenOut.selectedOptions[0]?.textContent ?? '');
                    showWhat();
                  },
                },
                text,
              ),
            ),
          );
          for (const element of [buyField, search, cost.element, capField, dipLine]) element.hidden = many;
          editor.element.hidden = !many;
          if (many) editor.refresh();
          else cost.refresh();
        };
        for (const element of [amount, slippage, maxTrade]) element.addEventListener('input', () => many && editor.refresh());
        tokenIn.addEventListener('change', () => many && editor.refresh());
        append(body, [
          // (no label around buttons: a tap on its text would press the first one)
          h('div', { class: 'field' }, h('span', {}, 'Was gekauft wird'), what),
          h('div', { class: 'bots-two' }, field('Zahlen mit', tokenIn), buyField),
          search,
          editor.element,
          h(
            'div',
            { class: 'bots-two' },
            tokenAmount('Betrag je Kauf', amount, tokenIn, (_usd, limit) => `über „Höchstens je Aktion“: gekauft wird je Kauf für höchstens ${dollarText(limit)}`),
            field('Wie oft', every),
          ),
          cover,
          cost.element,
          field(existing ? 'Nächster Kauf' : 'Erster Kauf', startMode),
          startField,
          h('p', { class: 'small muted' }, 'Ab dem Termin kauft er im gewählten Abstand, immer zur selben Uhrzeit.'),
          field('Erinnerung vor dem Kauf', remind),
          h('p', { class: 'small muted' }, 'Eine Benachrichtigung vor jedem Kauf, mit dem freien Guthaben dafür. Fehlt Geld, meldet er sich auch ohne Erinnerung, bis zu einen Tag vorher.'),
          capField,
          dipLine,
          park.element,
        ]);
        showWhat();
        park.refresh();
        build = () => ({
          ...common(),
          kind: 'dca',
          tokenIn: tokenIn.value,
          tokenOut: many ? (editor.parts()[0]?.token ?? '') : tokenOut.value,
          ...(many ? { basket: editor.parts(), basketEven: editor.even(), basketHold: editor.hold() } : {}),
          amount: typedText(amount.value),
          everyHours: Number(every.value),
          maxPriceUsd: !many && maxPrice.value.trim() ? typedNumber(maxPrice.value) : 0,
          dipBoost: !many && dip.checked,
          remindHours: Number(remind.value) || 0,
          ...(park.on() ? { park: true, ...(parkMost.value.trim() ? { parkMost: typedText(parkMost.value) } : {}) } : {}),
          startAt: startAtOf(startMode.value, startInput.value, dca?.startAt),
        });
        break;
      }
      case 'order': {
        const order = base.kind === 'order' ? base : undefined;
        const token = tokenSelect('Token', order?.token, true, undefined, 'native');
        const quote = tokenSelect('Gegen-Token', order?.quote, true, undefined, 'stable');
        const priceInput = h('input', { type: 'text', inputmode: 'decimal', value: order?.priceUsd ? exactInput(order.priceUsd) : '', placeholder: '0', 'aria-label': 'Auslösepreis in Dollar', autocomplete: 'off' });
        const now = h('p', { class: 'small muted bots-price-now' });
        const trail = h('input', { type: 'text', inputmode: 'decimal', value: exactInput(order?.trailPercent ?? 5), 'aria-label': 'Abstand in Prozent', autocomplete: 'off' });
        const sellPercent = h('input', { type: 'text', inputmode: 'decimal', value: exactInput(order?.sellPercent ?? 100), 'aria-label': 'Anteil in Prozent', autocomplete: 'off' });
        const buyAmount = h('input', { type: 'text', inputmode: 'decimal', value: amountInput(order?.buyAmount ?? ''), placeholder: '100', 'aria-label': 'Betrag des Kaufs', autocomplete: 'off' });
        const priceField = field('Auslösepreis in $ je Token', priceInput);
        const trailField = field('Abstand unter dem Höchstkurs (%)', trail);
        const sellField = field('Anteil, der verkauft wird (%)', sellPercent);
        const buyField = tokenAmount('Betrag des Kaufs', buyAmount, quote, (_usd, limit) => `über „Höchstens je Aktion“: der Bot kauft in Schritten von höchstens ${dollarText(limit)}`);
        const quoteField = field('Gegen-Token', quote);
        const orderSearch = searchFor(token);
        const cost = costOf(quote, token, buyAmount);
        const park = parkSwitch(this.hooks.runner, order && existing ? order : undefined, base.id, () => ({ chainId: chainSelect.value, token: quote.value, symbol: quote.selectedOptions[0]?.textContent ?? '', amount: normalizeAmount(buyAmount.value) }));
        quote.addEventListener('change', park.refresh);
        buyAmount.addEventListener('input', park.refresh);
        const positionHint = h(
          'div',
          { class: 'alert info small bots-order-hint' },
          'Verkauft nur freie Token im Wallet, nie die in deinen Positionen. Für Geld in einer Position nimm den Positions-Schutz.',
          h(
            'div',
            { class: 'actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'small-button secondary',
                onclick: () => {
                  this.hooks.closeDialog();
                  this.editDialog('guard');
                },
              },
              icon('shield'),
              'Positions-Schutz anlegen',
            ),
          ),
        );
        const showType = () => {
          const type = orderType.value as OrderType;
          positionHint.classList.toggle('hidden', !isSell(type) || !this.hooks.positions().length);
          priceField.classList.toggle('hidden', type === 'trailing');
          trailField.classList.toggle('hidden', type !== 'trailing');
          sellField.classList.toggle('hidden', !isSell(type));
          buyField.classList.toggle('hidden', type !== 'limit-buy');
          cost.element.classList.toggle('hidden', type !== 'limit-buy');
          park.element.classList.toggle('hidden', type !== 'limit-buy');
          // only what the wallet holds can be sold
          orderSearch.classList.toggle('hidden', isSell(type));
          quoteField.classList.toggle('hidden', isAlarm(type));
          quoteField.querySelector('span')!.textContent = type === 'limit-buy' ? 'Bezahlen mit' : 'Verkaufen in';
          limitsBox.classList.toggle('hidden', isAlarm(type));
          modeBox.classList.toggle('hidden', isAlarm(type));
        };
        orderType.addEventListener('change', showType);
        token.addEventListener('change', () => {
          now.textContent = '';
          const chainId = chainSelect.value;
          const value = token.value;
          if (!value) return;
          void this.priceOf(chainId, value).then((usd) => {
            if (usd !== undefined && token.value === value) now.textContent = glue(`Kurs jetzt: ${priceUsdText(usd)}`);
          });
        });
        append(body, [
          field('Art', orderType),
          positionHint,
          h('div', { class: 'bots-two' }, field('Token', token), quoteField),
          orderSearch,
          priceField,
          now,
          trailField,
          sellField,
          buyField,
          cost.element,
          park.element,
        ]);
        park.refresh();
        queueMicrotask(showType);
        build = () => {
          const type = orderType.value as OrderType;
          return {
            ...common(),
            kind: 'order',
            type,
            token: token.value,
            quote: quote.value,
            priceUsd: type === 'trailing' ? 0 : typedNumber(priceInput.value),
            trailPercent: typedNumber(trail.value),
            sellPercent: typedNumber(sellPercent.value),
            buyAmount: typedText(buyAmount.value),
            ...(type === 'limit-buy' && park.on() ? { park: true } : {}),
          };
        };
        break;
      }
      case 'gas': {
        const gas = base.kind === 'gas' ? base : undefined;
        const min = moneyInput(gas?.minUsd ?? 3, 'Untergrenze in Dollar');
        const target = moneyInput(gas?.targetUsd ?? 10, 'Auffüllen bis in Dollar');
        append(body, [
          h('div', { class: 'field' }, h('span', {}, 'Chains'), chainChips.element),
          h('div', { class: 'bots-two' }, field('Nachkaufen unter ($)', min), field('Auffüllen bis ($)', target)),
          h('p', { class: 'small muted' }, 'Bezahlt wird mit dem Stablecoin, von dem am meisten im Wallet liegt.'),
        ]);
        build = () => {
          const picked = chainChips.value();
          return { ...common(picked[0]), kind: 'gas', chains: picked, minUsd: parseNumber(min.value), targetUsd: parseNumber(target.value) };
        };
        break;
      }
      case 'yield': {
        const yieldBot = base.kind === 'yield' ? base : undefined;
        const vaultCount = (choice: TokenChoice) =>
          this.hooks.finder().vaults.filter((vault) => vault.deposit && vault.chainId === chainSelect.value && vault.asset?.toLowerCase() === choice.token.toLowerCase()).length;
        // Solana: dollars go to Jupiter Lend, there is nothing to choose between
        const lends = () => chainSelect.value === SOLANA_RELAY_ID;
        const dollar = (choice: TokenChoice) => (this.hooks.solanaTokens?.() ?? []).some((entry) => entry.stable && entry.token === choice.token);
        const token = tokenSelect('Token', yieldBot?.token, false, (choice) => (lends() ? dollar(choice) : vaultCount(choice) > 0), 'stable');
        const keep = h('input', { type: 'text', inputmode: 'decimal', value: amountInput(yieldBot?.keep ?? ''), placeholder: '0', 'aria-label': 'Bleibt im Wallet', autocomplete: 'off' });
        const advantage = h('input', { type: 'text', inputmode: 'decimal', value: exactInput(yieldBot?.minAdvantage ?? 1), 'aria-label': 'Wechsel ab Prozentpunkten', autocomplete: 'off' });
        const tvl = h(
          'select',
          { 'aria-label': 'Mindest-TVL' },
          ...[0, 100_000, 1_000_000, 10_000_000, 100_000_000].map((value) =>
            h('option', { value: String(value), selected: value === (yieldBot?.minTvlUsd ?? 1_000_000) }, value === 0 ? 'jede' : `ab ${compactUsd(value)}`),
          ),
        );
        const rewards = h('input', { type: 'checkbox', checked: yieldBot?.withRewards ?? false, 'aria-label': 'Reward-APY mitzählen' });
        const count = h('p', { class: 'small muted' });
        const evmOnly = [
          field('Wechsel ab (Prozentpunkte)', advantage),
          field('Nur Vaults mit TVL', tvl),
          switchLine('Reward-APY mitzählen', rewards, 'Aus: nur der Grundzins zählt (Rewards in anderen Token schwanken und müssen abgeholt werden).'),
        ];
        token.addEventListener('change', () => {
          const n = token.value ? vaultCount({ token: token.value, symbol: '' }) : 0;
          for (const part of evmOnly) part.classList.toggle('hidden', lends());
          count.textContent = lends()
            ? 'Verleiht bei Jupiter Lend (jlUSDC, jlUSDT, jlUSDG), ein Tausch ohne Verlust; der Zins steht an der Solana-Karte der Übersicht.'
            : token.value
            ? `${n} Vault${n === 1 ? '' : 's'} im Vault-Finder, in die die App einzahlen kann.`
            : this.hooks.finder().vaults.length
              ? 'Auf dieser Chain kennt der Vault-Finder keinen Vault, in den die App einzahlen kann.'
              : 'Der Vault-Finder hat noch keine Daten (Finden → Vaults).';
        });
        append(body, [
          field('Token, der geparkt wird', token),
          count,
          h('div', { class: 'bots-two' }, tokenAmount('Bleibt im Wallet', keep, token), evmOnly[0]!),
          ...evmOnly.slice(1),
        ]);
        build = () => ({
          ...common(),
          kind: 'yield',
          token: token.value,
          keep: typedText(keep.value),
          minAdvantage: typedNumber(advantage.value),
          minTvlUsd: Number(tvl.value),
          withRewards: rewards.checked,
        });
        break;
      }
      case 'harvest': {
        const harvest = base.kind === 'harvest' ? base : undefined;
        const min = moneyInput(harvest?.minUsd ?? 5, 'Abholen ab Dollar');
        const every = h('select', { 'aria-label': 'Wie oft' }, ...INTERVALS.filter(([hours]) => hours >= 4).map(([hours, text]) => h('option', { value: String(hours), selected: hours === (harvest?.everyHours ?? 24) }, text)));
        let target = harvest?.target ?? 'stable';
        const targets: [typeof target, string][] = [
          ['stable', 'Stablecoin'],
          ['native', 'Gas-Coin'],
          ['keep', 'Behalten'],
        ];
        const targetButtons = targets.map(([value, text]) => {
          const button = h('button', { type: 'button', class: value === target ? 'active' : '', 'aria-label': `Rewards: ${text}` }, text);
          button.addEventListener('click', () => {
            target = value;
            targetButtons.forEach((other, index) => other.classList.toggle('active', targets[index]![0] === target));
          });
          return button;
        });
        append(body, [
          h('div', { class: 'field' }, h('span', {}, 'Chains'), chainChips.element),
          h('div', { class: 'bots-two' }, field('Abholen ab ($)', min), field('Wie oft', every)),
          h('div', { class: 'field' }, h('span', {}, 'Rewards tauschen in'), h('div', { class: 'segmented compact' }, ...targetButtons)),
          h('p', { class: 'small muted' }, 'Merkl zahlt Rewards für viele Pools und Vaults (z. B. Morpho). Der Bot fragt Merkl, prüft den Stand am Vertrag und holt alle Token einer Chain in einer Transaktion ab.'),
        ]);
        build = () => {
          const picked = chainChips.value();
          return { ...common(picked[0]), kind: 'harvest', chains: picked, minUsd: parseNumber(min.value), target, everyHours: Number(every.value) };
        };
        break;
      }
      case 'guard': {
        const guard = base.kind === 'guard' ? base : undefined;
        const positions = this.hooks.positions();
        // a protection whose position left the app keeps it in the list (saving it again is refused below)
        if (guard && !positions.some((position) => position.slotId === guard.slotId)) {
          positions.push({
            slotId: guard.slotId,
            chainId: guard.chainId,
            pair: guard.pair,
            label: '(nicht mehr in der App)',
            tokens: [
              { address: guard.token, symbol: tokenLabel(guard, guard.token) },
              { address: guard.other, symbol: tokenLabel(guard, guard.other) },
            ],
          });
        }
        const positionSelect = h(
          'select',
          { 'aria-label': 'Position' },
          ...positions.map((position) =>
            h('option', { value: position.slotId, selected: position.slotId === (base.kind === 'guard' ? base.slotId : '') }, `${position.pair} ${position.label} · ${chainLabel(position.chainId)}`),
          ),
        );
        const current = () => positions.find((position) => position.slotId === positionSelect.value);
        let trigger: GuardTrigger = guard?.trigger ?? 'loss';
        const triggers: GuardTrigger[] = ['loss', 'price', 'trailing'];
        const triggerButtons = triggers.map((value) => {
          const button = h('button', { type: 'button', class: value === trigger ? 'active' : '', 'aria-label': `Auslöser ${GUARD_TRIGGER_NAMES[value]}` }, GUARD_TRIGGER_NAMES[value]);
          button.addEventListener('click', () => {
            trigger = value;
            showTrigger();
          });
          return button;
        });
        const tokenPick = h('select', { 'aria-label': 'Token, dessen Kurs zählt' });
        const priceInput = h('input', { type: 'text', inputmode: 'decimal', value: guard?.priceUsd ? exactInput(guard.priceUsd) : '', placeholder: '0', 'aria-label': 'Kurs-Grenze in Dollar', autocomplete: 'off' });
        const trail = h('input', { type: 'text', inputmode: 'decimal', value: exactInput(guard?.trailPercent ?? 15), 'aria-label': 'Abstand zum Höchstkurs in Prozent', autocomplete: 'off' });
        const now = h('p', { class: 'small muted bots-price-now' });
        const sell = h('input', { type: 'checkbox', checked: guard?.sell ?? true, 'aria-label': 'In den anderen Token tauschen' });
        const sellTitle = h('span', { class: 'big' });
        const sellSub = h('span', { class: 'switch-sub' });
        sellTitle.append('Tauschen', sellSub);
        const sellDoubt = h('p', { class: 'small warning bots-sell-doubt' });
        let wantSell = sell.checked;
        sell.addEventListener('change', () => (wantSell = sell.checked));
        const priceField = field('Auflösen bei Kurs (in $) oder darunter', priceInput);
        const trailField = field('Abstand unter dem Höchstkurs (%)', trail);
        // the position's own result, whatever its tokens do: a loss, a gain or either
        const limitInput = (value: number | undefined, label: string) =>
          h('input', { type: 'text', inputmode: 'decimal', value: value === undefined ? '' : exactInput(value), placeholder: 'aus', 'aria-label': label, autocomplete: 'off' });
        const byResult = guard?.trigger === 'loss';
        const loss = limitInput(byResult ? guard!.lossPercent : 10, 'Verlust in Prozent');
        const gain = limitInput(byResult ? guard!.gainPercent : undefined, 'Gewinn in Prozent');
        const limitChips = (input: HTMLInputElement, name: string, choices: number[]) =>
          h(
            'div',
            { class: 'bots-loss-chips' },
            ...[...choices, undefined].map((value) =>
              h('button', { type: 'button', class: 'secondary small', 'aria-label': `${name} ${value === undefined ? 'aus' : `${value} %`}`, onclick: () => {
                input.value = value === undefined ? '' : String(value);
                showLoss();
              } }, value === undefined ? 'Aus' : `${value} %`),
            ),
          );
        const lossFrom = h(
          'select',
          { 'aria-label': 'Gewinn und Verlust zählen ab' },
          h('option', { value: 'start', selected: guard?.lossFrom !== 'now' }, 'Ab Beginn der Position'),
          h('option', { value: 'now', selected: guard?.lossFrom === 'now' }, 'Ab jetzt'),
        );
        const lossNow = h('div', { class: 'bots-loss-now' });
        const lossFields = h('div', { class: 'bots-loss' }, field('Auflösen ab diesem Verlust (%)', loss), limitChips(loss, 'Verlust', GUARD_LOSS_CHOICES), field('Auflösen ab diesem Gewinn (%)', gain), limitChips(gain, 'Gewinn', GUARD_GAIN_CHOICES), field('Gewinn und Verlust zählen', lossFrom), lossNow);
        /** The dollar token everything ends in: the pair's own, or the chain's. */
        const dollarOf = (position: BotPosition | undefined) => (position?.stable !== undefined ? position.tokens[position.stable] : position?.dollar);
        const showLoss = () => {
          const position = current();
          const limit = parseNumber(loss.value);
          const goal = parseNumber(gain.value);
          const { result } = position ?? {};
          const dollar = dollarOf(position);
          const fromNow = lossFrom.value === 'now';
          const hit = fromNow || !result ? undefined : limit > 0 && -result.percent >= limit ? 'verloren' : goal > 0 && result.percent >= goal ? 'gewonnen' : undefined;
          const fee = result && position?.feePercent !== undefined ? (result.value * position.feePercent) / 100 : undefined;
          lossNow.replaceChildren(
            ...[
              result
                ? h(
                    'p',
                    { class: 'big' },
                    `Jetzt ${signed(result.percent, percentText(Math.abs(Math.round(result.percent * 100) / 100)))} (${signed(result.amount, dollarText(Math.abs(result.amount)))})`,
                  )
                : h('p', { class: 'small warning' }, 'Das Ergebnis dieser Position ist gerade nicht bekannt. Der Schutz wartet, bis es gelesen ist.'),
              limit > 0 && result ? h('p', { class: 'small' }, glue(fromNow ? `Löst auf, wenn ab jetzt etwa ${dollarText((result.value * limit) / 100)} verloren sind.` : `Löst auf, sobald der Verlust ${percentText(limit)} erreicht.`)) : null,
              goal > 0 && result
                ? h('p', { class: 'small' }, glue(fromNow ? `Nimmt den Gewinn mit, wenn ab jetzt etwa ${dollarText((result.value * goal) / 100)} dazugekommen sind.` : `Nimmt den Gewinn mit, sobald er ${percentText(goal)} erreicht.`))
                : null,
              limit > 0 || goal > 0 ? null : h('p', { class: 'small warning' }, 'Trag einen Verlust, einen Gewinn oder beides ein.'),
              hit ? h('p', { class: 'alert warn small' }, `So viel hat die Position schon ${hit}: Er würde sofort auflösen. Nimm eine höhere Grenze oder „Ab jetzt“.`) : null,
              h('p', { class: 'small muted' }, 'Zählt alles mit: Kurse, Gebühren, Rewards, jeden Rebalance, Gas und Tauschkosten. Ein- und Auszahlungen zählen nicht als Gewinn oder Verlust. Positionen aus der Zeit vor Version 1.68.0 können beim Beginn ungenau sein; dann nimm „Ab jetzt“.'),
              dollar
                ? h(
                    'p',
                    { class: 'bots-loss-cost' },
                    glue(`Danach liegt alles in ${dollar.symbol}. Kosten dabei: Gas und Tauschgebühr${fee !== undefined ? `, höchstens etwa ${dollarText(fee * (position!.stable === undefined ? 2 : 1))}` : ''}.`),
                  )
                : h('p', { class: 'small warning' }, 'Auf dieser Chain kennt die App keinen Dollar-Token: Beide Token bleiben im Wallet.'),
            ].flatMap((line) => line ?? []),
          );
        };
        loss.addEventListener('input', showLoss);
        gain.addEventListener('input', showLoss);
        lossFrom.addEventListener('change', showLoss);
        const otherOf = (position: BotPosition | undefined, token: string) => position?.tokens.find((entry) => entry.address.toLowerCase() !== token.toLowerCase());
        const showPrice = () => {
          now.textContent = '';
          const position = current();
          const token = tokenPick.value;
          if (!position || !token) return;
          const symbol = tokenPick.selectedOptions[0]?.textContent ?? '';
          const other = otherOf(position, token);
          sellTitle.firstChild!.textContent = `In ${other?.symbol ?? 'den anderen Token'} tauschen`;
          // said here, not only when the protection goes off
          sell.disabled = other?.doubt !== undefined;
          sell.checked = wantSell && !sell.disabled;
          sellDoubt.textContent = other?.doubt ? `⚠ ${other.doubt} Darin tauscht der Schutz nichts: Beide Token bleiben nach dem Auflösen im Wallet.` : '';
          sellSub.textContent = `Aus: ${symbol} und ${other?.symbol ?? 'der andere Token'} bleiben nach dem Auflösen im Wallet.`;
          void this.priceOf(position.chainId, token).then((usd) => {
            if (usd === undefined || tokenPick.value !== token) return;
            const trailNumber = parseNumber(trail.value);
            now.textContent = glue(
              trigger === 'trailing' && trailNumber > 0 && trailNumber < 100
                ? `Kurs jetzt: ${priceUsdText(usd)} · würde heute bei ${priceUsdText(usd * (1 - trailNumber / 100))} auslösen`
                : `Kurs jetzt: ${priceUsdText(usd)}`,
            );
          });
        };
        const fillTokens = () => {
          const position = current();
          const keep = tokenPick.value;
          // the token that can fall: not the pair's stablecoin
          const preferred =
            guard && position?.slotId === guard.slotId
              ? guard.token
              : position && position.tokens.length === 2
                ? position.tokens[position.stable === 0 ? 1 : 0]!.address
                : undefined;
          const chosen = position?.tokens.some((entry) => sameToken(entry.address, keep)) ? keep : preferred;
          tokenPick.replaceChildren(
            ...(position?.tokens ?? []).map((entry) => h('option', { value: entry.address, selected: sameToken(entry.address, chosen) }, entry.symbol)),
          );
          showPrice();
        };
        const tokenField = field('Token, dessen Kurs zählt', tokenPick);
        const sellLine = h('label', { class: 'switch' }, sellTitle, sell, h('span', { class: 'slider' }));
        const showTrigger = () => {
          triggerButtons.forEach((button, index) => button.classList.toggle('active', triggers[index] === trigger));
          priceField.classList.toggle('hidden', trigger !== 'price');
          trailField.classList.toggle('hidden', trigger !== 'trailing');
          lossFields.classList.toggle('hidden', trigger !== 'loss');
          for (const part of [tokenField, now, sellLine, sellDoubt]) part.classList.toggle('hidden', trigger === 'loss');
          showPrice();
          showLoss();
        };
        positionSelect.addEventListener('change', fillTokens);
        tokenPick.addEventListener('change', showPrice);
        trail.addEventListener('input', showPrice);
        append(body, [
          positions.length
            ? field('Position', positionSelect)
            : h('p', { class: 'alert warn small' }, 'Noch keine Position in der App. Lege erst eine an (unter „Finden“).'),
          h('div', { class: 'field' }, h('span', {}, 'Auslösen bei'), h('div', { class: 'segmented compact bots-triggers' }, ...triggerButtons)),
          lossFields,
          tokenField,
          priceField,
          trailField,
          now,
          sellLine,
          sellDoubt,
          h(
            'p',
            { class: 'small muted' },
            'Beim Auslösen zieht die App die ganze Liquidität ab, holt Gebühren und Rewards und nimmt die Position aus der Liste. Der Tausch nutzt den Pool der Position (auf Solana das beste Angebot von Jupiter, Raydium und Relay) und unterbleibt, wenn er mehr als 5 % unter dem Marktkurs läge.',
          ),
        ]);
        fillTokens();
        showTrigger();
        build = () => {
          const position = current();
          if (!position) throw new Error('Bitte eine Position wählen.');
          const token = tokenPick.value;
          const other = otherOf(position, token);
          if (!token || !other) throw new Error('Bitte den Token wählen, dessen Kurs zählt.');
          for (const entry of position.tokens) labels[entry.address.toLowerCase()] = entry.symbol;
          if (trigger === 'loss') {
            const dollar = position.stable === undefined ? position.dollar : undefined;
            // (a protection whose position is not read right now keeps what it was set to)
            const zap = dollar?.address ?? (position.stable === undefined ? guard?.zap : undefined);
            if (dollar) labels[dollar.address.toLowerCase()] = dollar.symbol;
            const lossPercent = loss.value.trim() ? typedNumber(loss.value) : undefined;
            const gainPercent = gain.value.trim() ? typedNumber(gain.value) : undefined;
            const from = lossFrom.value === 'now' ? 'now' : 'start';
            const made = from === 'start' ? position.result?.percent : undefined;
            const already = made === undefined ? undefined : lossPercent! > 0 && -made >= lossPercent! ? 'verloren' : gainPercent! > 0 && made >= gainPercent! ? 'gewonnen' : undefined;
            if (already) throw new Error(`So viel hat die Position schon ${already}: Er würde sofort auflösen. Bitte eine höhere Grenze oder „Ab jetzt“ wählen.`);
            const falling = position.stable !== undefined ? position.tokens[1 - position.stable]! : (position.tokens.find((entry) => sameToken(entry.address, token)) ?? position.tokens[0]!);
            return {
              ...common(position.chainId),
              kind: 'guard',
              slotId: position.slotId,
              pair: position.pair,
              trigger,
              token: falling.address,
              other: otherOf(position, falling.address)!.address,
              priceUsd: 0,
              trailPercent: typedNumber(trail.value) || 15,
              sell: position.stable !== undefined,
              ...(lossPercent !== undefined ? { lossPercent } : {}),
              ...(gainPercent !== undefined ? { gainPercent } : {}),
              lossFrom: from,
              ...(zap ? { zap } : {}),
            };
          }
          return {
            ...common(position.chainId),
            kind: 'guard',
            slotId: position.slotId,
            pair: position.pair,
            trigger,
            token,
            other: other.address,
            priceUsd: trigger === 'price' ? typedNumber(priceInput.value) : 0,
            trailPercent: typedNumber(trail.value),
            sell: sell.checked,
          };
        };
        break;
      }
      case 'switch': {
        const switcher = base.kind === 'switch' ? base : undefined;
        const positions = this.hooks.positions();
        if (existing && switcher && !positions.some((position) => position.slotId === switcher.slotId)) {
          positions.push({ slotId: switcher.slotId, chainId: switcher.chainId, pair: switcher.pair, label: '(nicht mehr in der App)', tokens: [] });
        }
        const positionSelect = h(
          'select',
          { 'aria-label': 'Position' },
          ...positions.map((position) =>
            h('option', { value: position.slotId, selected: position.slotId === (switcher?.slotId ?? '') }, `${position.pair} ${position.label} · ${chainLabel(position.chainId)}`),
          ),
        );
        const current = () => positions.find((position) => position.slotId === positionSelect.value);
        const advantage = h('input', { type: 'text', inputmode: 'decimal', value: exactInput(switcher?.minAdvantage ?? SWITCH_DEFAULT_ADVANTAGE), 'aria-label': 'Vorsprung in Prozentpunkten', autocomplete: 'off' });
        const cross = h('input', { type: 'checkbox', checked: switcher?.crossChain ?? false, 'aria-label': 'Auch auf anderen Chains' });
        const now = h('p', { class: 'small muted bots-switch-now' });
        const crossLine = switchLine(
          'Auch auf anderen Chains',
          cross,
          'Zahlt dasselbe Paar auf einer anderen Chain anderthalbmal und mindestens 10 Punkte mehr (ab 1 Mio. $ TVL), bringt er die Token mit Relay hin. Die Gebühren der Bridge zählen zu den Kosten; dort braucht die Wallet etwas Gas.',
        );
        const showNow = () => {
          const position = current();
          now.textContent = '';
          // Solana's bridge way is not the switcher's: there only pools on Solana count
          crossLine.classList.toggle('hidden', Boolean(position?.solana));
          if (!position?.ref && !position?.solanaRef) return;
          const points = parseNumber(advantage.value);
          const abroad = cross.checked && !position.solana;
          const chains = abroad ? knownChainIds(settings).filter((id) => id !== position.chainId) : undefined;
          const candidate = this.betterFor(position, Number.isFinite(points) && points > 0 ? points : SWITCH_DEFAULT_ADVANTAGE, chains);
          now.textContent = glue(
            candidate
              ? `Jetzt besser: ${candidate.name} mit Ø 30 Tage ${percentText(candidate.betterApr)} statt ${percentText(candidate.currentApr)}. Bleibt das 24 Stunden so und lohnt es nach Kosten, zieht er um.`
              : `Gerade ist kein Pool desselben Paars klar besser${abroad ? ', auch auf den anderen Chains nicht' : ''} (oder der Pool-Finder kennt den Pool der Position nicht).`,
          );
        };
        positionSelect.addEventListener('change', showNow);
        advantage.addEventListener('input', showNow);
        cross.addEventListener('change', showNow);
        append(body, [
          positions.length
            ? field('Position', positionSelect)
            : h('p', { class: 'alert warn small' }, 'Noch keine Position in der App. Lege erst eine an (unter „Finden“).'),
          field('Vorsprung (Prozentpunkte APR, Ø 30 Tage)', advantage),
          crossLine,
          now,
          h(
            'p',
            { class: 'small muted' },
            'Ein anderer Pool muss außerdem ein Viertel mehr bringen und mindestens 250 Tsd. $ TVL haben. Beim Umzug löst die App die Position auf und legt genau diese Token im anderen Pool neu an, mit gleicher Breite, Staken und denselben Einstellungen.',
          ),
        ]);
        showNow();
        build = () => {
          const position = current();
          if (!position) throw new Error('Bitte eine Position wählen.');
          return {
            ...common(position.chainId),
            kind: 'switch',
            slotId: position.slotId,
            pair: position.pair,
            minAdvantage: typedNumber(advantage.value),
            ...(cross.checked && !position.solana ? { crossChain: true } : {}),
          };
        };
        break;
      }
    }

    if (kind === 'portfolio') {
      const portfolio = base.kind === 'portfolio' ? base : undefined;
      const picked = new Set(portfolio?.coins ?? DEFAULT_PORTFOLIO_COINS);
      const coinChips = h(
        'div',
        { class: 'chips portfolio-coin-chips' },
        ...PORTFOLIO_COINS.map((coin) => {
          const chip = h(
            'button',
            {
              type: 'button',
              class: `chip${picked.has(coin.id) ? ' selected' : ''}`,
              'aria-pressed': String(picked.has(coin.id)),
              'aria-label': coin.id,
              title: `${coin.name} · ${coin.venues.map((venue) => `${venue.symbol} auf ${chainLabel(venue.chainId)}`).join(', ')}`,
            },
            coin.id,
          );
          chip.addEventListener('click', () => {
            if (picked.has(coin.id)) picked.delete(coin.id);
            else picked.add(coin.id);
            chip.classList.toggle('selected', picked.has(coin.id));
            chip.setAttribute('aria-pressed', String(picked.has(coin.id)));
            showMissing();
            showBudget();
          });
          return chip;
        }),
      );
      // picked coins none of the picked chains has: their share would stay free
      const missing = h('p', { class: 'small portfolio-coin-missing', role: 'status' });
      const showMissing = () => {
        const chains = chainChips.value();
        const lacking = PORTFOLIO_COINS.filter((coin) => picked.has(coin.id) && !coin.venues.some((venue) => chains.includes(venue.chainId)));
        missing.hidden = !lacking.length;
        missing.textContent = lacking.length
          ? `Nicht auf den gewählten Chains: ${lacking.map((coin) => `${coin.id} (${[...new Set(coin.venues.map((venue) => chainLabel(venue.chainId)))].join(', ')})`).join(', ')}. ` +
            'Wähle eine dieser Chains dazu, sonst bleibt der Anteil frei.'
          : '';
      };
      // the chips of the chains change their choice before the click reaches the row
      chainChips.element.addEventListener('click', showMissing);
      showMissing();
      const budget = moneyInput(portfolio?.budgetUsd ?? 1000, 'Budget in Dollar');
      // where its money comes from: a stablecoin of the wallet on one of its chains (new bots: the largest), or automatic
      const source = h('select', { 'aria-label': 'Geld aus' }, h('option', { value: '' }, 'Automatisch: Stablecoins seiner Chains, die meisten zuerst'));
      type SourceChoice = { chainId: string; token: string; symbol: string; amount: number };
      let sourceChoices: SourceChoice[] = [];
      const keyOf = (choice: { chainId: string; token: string }) => `${choice.chainId}:${choice.token.toLowerCase()}`;
      // a bot that exists keeps what it has (also "automatic"); a new one starts with the largest stablecoin
      let wantedSource = existing?.kind === 'portfolio' ? (existing.source ? keyOf(existing.source) : '') : undefined;
      const budgetHint = h('p', { class: 'small portfolio-budget-hint', role: 'status' });
      const showBudget = () => {
        const usd = parseNumber(budget.value);
        const coins = picked.size;
        const lines: string[] = [];
        const check = Number.isFinite(usd) && usd > 0 && coins ? portfolioBudgetCheck(usd, coins) : undefined;
        const small = check ? portfolioBudgetText(check, usd, coins, dollarText) : undefined;
        if (small) lines.push(small);
        // the limits of the form: a large budget or many coins take more than a day to buy
        const dayUsd = parseNumber(maxDay.value);
        const build = check && Number.isFinite(dayUsd) ? portfolioBuildText(portfolioBuildDays(usd, coins, parseNumber(maxTrade.value), dayUsd, MAX_ACTIONS_PER_DAY), dayUsd, MAX_ACTIONS_PER_DAY, dollarText) : undefined;
        if (build) lines.push(build);
        const chosen = sourceChoices.find((choice) => keyOf(choice) === source.value);
        if (chosen && Number.isFinite(usd) && usd > 0) {
          const amount = chosen.amount.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          lines.push(
            `Sein freies Geld (was nicht in Coins steckt) legt er in ${chosen.symbol} auf ${chainLabel(chosen.chainId)} für sich zurück; dort liegen ${amount} ${chosen.symbol}.` +
              (!existing && chosen.amount < usd ? ` Es fehlen ${dollarText(usd - chosen.amount)}: er kauft dann nur mit dem, was da ist.` : ''),
          );
        } else if (!source.value && Number.isFinite(usd) && usd > 0) {
          lines.push('Automatisch: Er legt sein freies Geld in den Stablecoins seiner Chains zurück, die meisten zuerst; welche genau, zeigt seine Karte.');
        }
        budgetHint.textContent = lines.join(' ');
        budgetHint.hidden = !lines.length;
        budgetHint.classList.toggle('alert', Boolean(small && check && (check.level === 'never' || check.level === 'some')));
        budgetHint.classList.toggle('warn', Boolean(small && check && (check.level === 'never' || check.level === 'some')));
      };
      budget.addEventListener('input', showBudget);
      maxTrade.addEventListener('input', showBudget);
      maxDay.addEventListener('input', showBudget);
      source.addEventListener('change', () => {
        wantedSource = source.value;
        showBudget();
      });
      const fillSources = async () => {
        const chains = chainChips.value();
        const tokens = this.hooks.walletTokens().filter((token) => token.address !== undefined && chains.includes(token.chainId));
        const found: SourceChoice[] = [];
        for (const chainId of [...new Set(tokens.map((token) => token.chainId))]) {
          const oracle = await this.hooks.wallet.oracle(chainId).catch(() => undefined);
          const onChain = tokens.filter((token) => token.chainId === chainId);
          // the stablecoins the prices know; only without any of them those called like one (a test chain)
          const known = onChain.filter((token) => oracle?.isStable(token.address!));
          for (const token of known.length ? known : onChain.filter((token) => this.hooks.isDollar(chainId, token.address!, token.symbol))) {
            found.push({ chainId, token: token.address!, symbol: token.symbol, amount: Number(token.amount) / 10 ** token.decimals });
          }
        }
        // the source a bot has stays a choice, also when the wallet holds none of it now
        if (portfolio?.source && chains.includes(portfolio.source.chainId) && !found.some((choice) => keyOf(choice) === keyOf(portfolio.source!))) {
          found.push({ chainId: portfolio.source.chainId, token: portfolio.source.token, symbol: portfolio.source.symbol ?? 'Stablecoin', amount: 0 });
        }
        found.sort((a, b) => b.amount - a.amount);
        sourceChoices = found;
        const want = wantedSource ?? (found[0] ? keyOf(found[0]) : '');
        source.replaceChildren(
          h('option', { value: '' }, 'Automatisch: Stablecoins seiner Chains, die meisten zuerst'),
          ...found.map((choice) =>
            h(
              'option',
              { value: keyOf(choice), selected: keyOf(choice) === want },
              `${choice.symbol} auf ${chainLabel(choice.chainId)} · ${choice.amount.toLocaleString('de-DE', { maximumFractionDigits: 2 })} im Wallet`,
            ),
          ),
        );
        if (!found.some((choice) => keyOf(choice) === want)) source.value = '';
        showBudget();
      };
      chainChips.element.addEventListener('click', () => void fillSources());
      void fillSources();
      const risk = h(
        'select',
        { 'aria-label': 'Risiko' },
        ...(Object.keys(PORTFOLIO_RISK_NAMES) as PortfolioRisk[]).map((value) => h('option', { value, selected: value === (portfolio?.risk ?? 'calm') }, PORTFOLIO_RISK_TEXTS[value])),
      );
      const drawdown = h('input', { type: 'text', inputmode: 'decimal', value: exactInput(portfolio?.maxDrawdownPercent ?? 35), 'aria-label': 'Not-Stopp ab Rückgang in Prozent', autocomplete: 'off' });
      const capital = portfolio ? portfolioCapital(portfolio, this.hooks.runner.state(portfolio.id)) : undefined;
      // interest on free money only with the user's consent: off until the box is ticked
      const park = h('input', { type: 'checkbox', checked: portfolio ? Boolean(portfolio.parkCash) : false, 'aria-label': 'Freies Geld verzinsen' });
      // where it trades: the DEXes of its chains (spot), or Hyperliquid's perpetuals with leverage (since 1.50.0)
      const venue = h(
        'select',
        { 'aria-label': 'Handelt auf' },
        h('option', { value: 'spot', selected: portfolio?.venue !== 'perps' }, 'DEXen (Spot, ohne Hebel)'),
        h('option', { value: 'perps', selected: portfolio?.venue === 'perps' }, 'Hyperliquid Perps (Hebel, Short)'),
      );
      const leverage = h(
        'select',
        { 'aria-label': 'Hebel' },
        ...PERPS_LEVERAGES.map((value) => h('option', { value: String(value), selected: value === (portfolio?.leverage ?? 1) }, `${num(value, 1)}×`)),
      );
      const shorts = h('input', { type: 'checkbox', checked: Boolean(portfolio?.shorts), 'aria-label': 'Short im Abwärtstrend' });
      const perpsHint = h('p', { class: 'small portfolio-perps-hint', role: 'status' });
      const riskHint = h('p', { class: 'small portfolio-risk-hint hidden', role: 'status' });
      const perpsBox = h(
        'div',
        { class: 'portfolio-perps-fields' },
        h('div', { class: 'bots-two' }, field('Hebel', leverage), h('div', {})),
        switchLine(
          'Short im Abwärtstrend',
          shorts,
          'Ein Coin unter seinen Durchschnitten wird nicht nur verkauft, sondern short gehalten: 3/3 voll long, 2/3 ein Drittel long, 1/3 ein Drittel short, 0/3 voll short (gemessen besser als ein Short nur unter allen Durchschnitten).',
        ),
        perpsHint,
        h(
          'p',
          { class: 'small muted' },
          'Gemessen mit Hyperliquids Kerzen seit Juli 2021, 9 Coins, „Ruhig“, nach Kosten und mit Hyperliquids Grundsatz als Funding (11 % im Jahr): DEXen +107 % (höchstens −29 %); Perps 1× +79 % (−31 %), 2× +158 % (−53 %), 3× +119 % (−74 %); mit Shorts 1× +136 % (−35 %), 2× +300 % (−61 %). ' +
            'Seit 2025 (fallender Markt): DEXen +20 %, mit Shorts 1× +74 %, 2× +184 % (−25 %). Mit „Normal“ fiel das Kapital mit Hebel um 60 bis 97 %: Hebel über 1× deshalb nur mit „Ruhig“. Keine Liquidation in diesen Jahren bei höchstens 3×.',
        ),
        h(
          'p',
          { class: 'small muted' },
          'Er handelt mit dem USDC im Perps-Konto auf Hyperliquid (Marge über das ganze Konto, Cross): erst über „USDC zwischen Spot und Perps“ (Reiter Swap → Bridge, HyperCore) einzahlen. Jede Position bekommt einen Stop an der Börse (80 % des Wegs zur Liquidation durch den Hebel: 3× 27 %, 2× 40 %, sonst 50 % vom Kurs); er wirkt auch, wenn die App schläft. Positionen im Konto, die nicht vom Bot sind, fasst er nicht an.',
        ),
      );
      const spotFields = h('div', { class: 'portfolio-spot-fields' });
      // the choice of the risk always works: more leverage than 1× needs the calm one, so it goes back to 1×
      let lowered = false;
      const showVenue = () => {
        const perps = venue.value === 'perps';
        perpsBox.classList.toggle('hidden', !perps);
        spotFields.classList.toggle('hidden', perps);
        const lev = Number(leverage.value);
        const fall = 'mit „Normal“ und Hebel fiel das Kapital im Rückblick um 60 bis 97 %.';
        perpsHint.textContent = perps && risk.value !== 'calm' ? (lev > 1 ? `Hebel über 1× nur mit dem Risiko „Ruhig“: ${fall}` : lowered ? `Der Hebel steht jetzt auf 1×: ${fall}` : '') : '';
        perpsHint.classList.toggle('warn', Boolean(perpsHint.textContent));
        // the emergency stop would have sold everything in 2022; a bot's own review, from 2023 on, does not know that
        const stop = parseNumber(drawdown.value);
        const fell = PORTFOLIO_RISK_LONG[risk.value as PortfolioRisk].maxDrawdown * 100;
        riskHint.textContent = !perps && stop < fell ? `Der Not-Stopp steht bei ${num(stop, 1)} %: Von 2021 bis 2023 fiel „${PORTFOLIO_RISK_WORDS[risk.value as PortfolioRisk]}“ um bis zu ${num(fell, 0)} %. Dann verkauft er alles und wartet auf dich. Höchstens 60 % sind möglich.` : '';
        riskHint.classList.toggle('hidden', !riskHint.textContent);
      };
      venue.addEventListener('change', showVenue);
      leverage.addEventListener('change', showVenue);
      drawdown.addEventListener('input', showVenue);
      risk.addEventListener('change', () => {
        lowered = risk.value === 'normal' && Number(leverage.value) > 1;
        if (lowered) leverage.value = '1';
        showVenue();
      });
      append(body, [
        field('Handelt auf', venue),
        h('div', { class: 'field' }, h('span', {}, 'Coins'), coinChips),
        h(
          'p',
          { class: 'small muted' },
          'Jeder Coin bekommt einen Teil des Budgets: ruhige Coins mehr, stark schwankende weniger (höchstens das Doppelte des gleichen Teils). Wie viel er davon hält, sagt sein Trend. ' +
            'Vorgewählt sind die 9 Coins, mit denen die Regel gemessen ist; mit mehr Coins (etwa XRP, SOL, DOGE) war der Rückblick seit 2021 meist schlechter. ' +
            'XRP, SOL, DOGE, ADA, LTC, TRX, DOT und NEAR kauft er als Binance-Peg-Token auf der BNB Chain (XRP auch als cbXRP auf Base).',
        ),
        perpsBox,
        spotFields,
        h('label', { class: 'field' }, h('span', {}, 'Budget in $'), budget),
        h(
          'p',
          { class: 'small muted' },
          capital
            ? `Kapital jetzt ${dollarText(capital.capital)}. Ein neues Budget setzt das Kapital auf diesen Betrag.`
            : 'Der Bot handelt nur mit diesem Budget und dem, was er damit verdient. Ändern geht jederzeit („Budget ändern“ auf seiner Seite).',
        ),
        h('div', { class: 'bots-two' }, field('Risiko', risk), field('Not-Stopp ab Rückgang (%)', drawdown)),
        riskHint,
        h(
          'p',
          { class: 'small muted' },
          `Auf DEXen seit Juli 2021 (9 Coins, nach Kosten): „Ruhig“ ${riskResult('calm')}, „Normal“ ${riskResult('normal')}. Wechseln kannst du jederzeit, direkt auf seiner Seite.`,
        ),
      ]);
      append(spotFields, [
        h('div', { class: 'field' }, h('span', {}, 'Chains, auf denen er kauft'), chainChips.element),
        missing,
        h('p', { class: 'small muted' }, 'Er kauft jeden Coin auf einer dieser Chains, wo Stablecoins und Gas im Wallet liegen; fehlen dort Stablecoins, bringt er welche über Relay von einer anderen hin.'),
        field('Geld aus', source),
        budgetHint,
        switchLine(
          'Freies Geld verzinsen',
          park,
          'Nur mit deiner Zustimmung: Was von seinem Budget gerade nicht in Coins steckt, legt er in einem großen Stablecoin-Vault des Vault-Finders an (ab 5 Mio. $, ohne Sperrfrist, gleicher Stablecoin) und holt es vor einem Kauf zurück. ' +
            'Er nimmt nur sein eigenes Budget und zählt nur seine eigenen Anteile; andere Bots (auch der Zins-Optimierer) fassen sein freies Geld nicht an. ' +
            'Im Rückblick seit Juli 2021 machten 4 % Zinsen im Jahr mit „Ruhig“ aus +107 % etwa +141 %. Risiko: Ein Vault ist ein Vertrag und kann wie jeder Vertrag Fehler haben.',
        ),
      ]);
      showVenue();
      build = () => ({
        ...common(chainChips.value()[0] ?? chainSelect.value),
        kind: 'portfolio',
        parkCash: venue.value === 'perps' ? false : park.checked,
        coins: PORTFOLIO_COINS.map((coin) => coin.id).filter((id) => picked.has(id)),
        chains: venue.value === 'perps' ? [] : chainChips.value(),
        ...(venue.value === 'perps' ? { venue: 'perps' as const, leverage: Number(leverage.value), shorts: shorts.checked } : { venue: 'spot' as const }),
        source: (() => {
          const chosen = sourceChoices.find((choice) => keyOf(choice) === source.value);
          return chosen ? { chainId: chosen.chainId, token: chosen.token, symbol: chosen.symbol } : undefined;
        })(),
        budgetUsd: parseNumber(budget.value),
        risk: risk.value as PortfolioRisk,
        maxDrawdownPercent: typedNumber(drawdown.value),
      });
    }

    if (kind === 'carry') {
      const carry = base.kind === 'carry' ? base : undefined;
      const picked = new Set(carry?.coins ?? CARRY_COINS.map((coin) => coin.coin));
      const coinChips = h(
        'div',
        { class: 'chips carry-coin-chips' },
        ...CARRY_COINS.map((coin) => {
          const chip = h(
            'button',
            { type: 'button', class: `chip${picked.has(coin.coin) ? ' selected' : ''}`, 'aria-pressed': String(picked.has(coin.coin)), 'aria-label': coin.coin, title: `Spot ${coin.spot}, Perp ${coin.perp}` },
            coin.coin,
          );
          chip.addEventListener('click', () => {
            if (picked.has(coin.coin)) picked.delete(coin.coin);
            else picked.add(coin.coin);
            chip.classList.toggle('selected', picked.has(coin.coin));
            chip.setAttribute('aria-pressed', String(picked.has(coin.coin)));
          });
          return chip;
        }),
      );
      const budget = moneyInput(carry?.budgetUsd ?? 1000, 'Budget in Dollar');
      const leverage = h(
        'select',
        { 'aria-label': 'Hebel des Shorts' },
        ...CARRY_LEVERAGES.map((value) =>
          h('option', { value: String(value), selected: value === (carry?.leverage ?? 2) }, value === 1 ? '1× (Hälfte als Marge, ruhiger)' : '2× (ein Drittel als Marge, gemessen am besten)'),
        ),
      );
      append(body, [
        h('label', { class: 'field' }, h('span', {}, 'Budget in $'), budget),
        h('p', { class: 'small muted' }, `Das USDC muss auf HyperCore liegen (Spot- oder Perps-Konto; Reiter Swap → Bridge, HyperCore). Ab ${CARRY_MIN_BUDGET_USD} $.`),
        field('Hebel des Shorts', leverage),
        h('div', { class: 'field' }, h('span', {}, 'Coins, zwischen denen er wählt'), coinChips),
        h('p', { class: 'small muted' }, 'BTC, ETH und SOL hält er als UBTC, UETH und USOL (Token von Unit auf HyperCore), HYPE direkt.'),
      ]);
      build = () => ({
        ...common(HYPERCORE_ID),
        kind: 'carry',
        coins: CARRY_COINS.map((coin) => coin.coin).filter((coin) => picked.has(coin)),
        leverage: Number(leverage.value),
        budgetUsd: parseNumber(budget.value),
      });
    }

    if (kind === 'trader') {
      const trader = base.kind === 'trader' ? base : undefined;
      const token = tokenSelect('Token, den der Bot handelt', trader?.token, true, undefined, 'native', 'none');
      const quote = tokenSelect('Kauft mit (Stablecoin)', trader?.quote, false, undefined, 'stable', 'only');
      const budget = moneyInput(trader?.budgetUsd ?? 500, 'Budget in Dollar');
      const budgetHint = h('span', { class: 'small muted bots-amount-usd', role: 'status' });
      const timeframe = h(
        'select',
        { 'aria-label': 'Kerzen' },
        ...TRADER_TIMEFRAMES.map((value) => h('option', { value, selected: value === (trader?.timeframe ?? '4h') }, TIMEFRAME_CHOICES[value])),
      );
      const method = h(
        'select',
        { 'aria-label': 'Wie er lernt' },
        h('option', { value: 'cycle', selected: trader?.method === 'cycle' }, 'Nach Marktzyklen (empfohlen)'),
        h('option', { value: 'patterns', selected: trader !== undefined && trader.method !== 'cycle' }, 'Nach bekannten Einstiegen (Muster)'),
      );
      const candlesField = field('Kerzen', timeframe);
      const methodHint = h('p', { class: 'small muted' });
      const showMethod = () => {
        const cycle = method.value === 'cycle';
        candlesField.hidden = cycle;
        methodHint.textContent = cycle
          ? 'Dabei, solange der Trend des Coins und der von Bitcoin nach oben zeigen. Am besten mit einem großen Coin: gemessen +24 % im Jahr im Schnitt über 13 große Coins seit 2020 (Halten +6 %), mit Rückgängen von im Schnitt 61 %.'
          : '344 bekannte Einstiege. An 60 Coins gemessen lag der Bot damit im Schnitt 18 % im Minus und blieb auf dem Papier: nur zum Zuschauen.';
      };
      method.addEventListener('change', showMethod);
      showMethod();
      const drawdown = h('input', { type: 'text', inputmode: 'decimal', value: exactInput(trader?.maxDrawdownPercent ?? CYCLE_DRAWDOWN_PERCENT), 'aria-label': 'Echtes Geld stoppen ab Rückgang in Prozent', autocomplete: 'off' });
      const showBudget = () => {
        const symbol = quote.value ? (quote.selectedOptions[0]?.textContent ?? '') : '';
        const held = this.hooks.walletTokens().find((entry) => entry.chainId === chainSelect.value && entry.address !== undefined && sameToken(entry.address, quote.value));
        const value = parseNumber(budget.value);
        const limit = parseNumber(maxTrade.value);
        const parts: string[] = [];
        if (symbol) parts.push(`Frei im Wallet: ${amountText(held ? Number(held.amount) / 10 ** held.decimals : 0)} ${symbol}`);
        if (value > 0 && limit > 0 && value > limit) parts.push(`je Trade höchstens ${dollarText(limit)} (Limit je Aktion)`);
        budgetHint.textContent = glue(parts.join(' · '));
      };
      quote.addEventListener('change', showBudget);
      budget.addEventListener('input', showBudget);
      maxTrade.addEventListener('input', showBudget);
      const capital = trader ? traderCapital(trader, this.hooks.runner.state(trader.id)) : undefined;
      append(body, [
        h('div', { class: 'bots-two' }, field('Token, den der Bot handelt', token), field('Kauft mit (Stablecoin)', quote)),
        h('label', { class: 'field' }, h('span', {}, 'Budget in $'), budget, budgetHint),
        h(
          'p',
          { class: 'small muted' },
          capital
            ? `Kapital jetzt ${dollarText(capital.capital)}. Ein neues Budget setzt das Kapital auf diesen Betrag. Ändern geht jederzeit, auch auf seiner Seite („Budget ändern“).`
            : 'Der Bot handelt nur mit diesem Budget und dem, was er damit verdient. Du kannst es jederzeit ändern („Budget ändern“ auf seiner Seite).',
        ),
        field('Wie er lernt', method),
        methodHint,
        h('div', { class: 'bots-two' }, candlesField, field('Echtes Geld stoppen ab Rückgang (%)', drawdown)),
        h(
          'p',
          { class: 'small muted' },
          'Kursdaten: Hyperliquid für große Coins (BTC, ETH, SOL, HYPE …), sonst der größte Pool des Tokens bei GeckoTerminal. Beim ersten Durchlauf spielt der Bot die Vergangenheit durch (Rückblick); das dauert einige Sekunden.',
        ),
      ]);
      build = () => ({
        ...common(),
        kind: 'trader',
        token: token.value,
        quote: quote.value,
        budgetUsd: parseNumber(budget.value),
        method: method.value === 'cycle' ? 'cycle' : 'patterns',
        timeframe: method.value === 'cycle' ? '1d' : (timeframe.value as Timeframe),
        maxDrawdownPercent: typedNumber(drawdown.value),
      });
    }

    const limitsBox = h(
      'div',
      { class: 'bots-limits' },
      h('div', { class: 'bots-two' }, field('Höchstens je Aktion ($)', maxTrade), field('Höchstens am Tag ($)', maxDay)),
      kind === 'yield' ? null : field('Slippage (%)', slippage),
    );
    // alarms and the protection have no limits of their own: the saved ones stay
    const noLimits = () => alarmOnly() || kind === 'guard' || kind === 'switch';
    const common = (chainId = chainSelect.value) => ({
      id: base.id,
      enabled: existing?.enabled ?? true,
      mode,
      chainId,
      maxTradeUsd: noLimits() ? Math.max(1, base.maxTradeUsd) : parseNumber(maxTrade.value),
      maxDayUsd: noLimits() ? Math.max(1, base.maxDayUsd) : parseNumber(maxDay.value),
      slippagePercent: noLimits() ? base.slippagePercent : typedNumber(slippage.value),
      createdAt: base.createdAt,
      labels: { ...labels },
    });

    // never done with real money yet: said as soon as the form leaves the test mode
    const firstTry = h('div', {});
    const showFirstTry = () => {
      const perps = kind === 'portfolio' && body.querySelector<HTMLSelectElement>('[aria-label="Handelt auf"]')?.value === 'perps';
      const cross = kind === 'switch' && body.querySelector<HTMLInputElement>('[aria-label="Auch auf anderen Chains"]')?.checked;
      const what = kind === 'carry' ? 'carry' : perps ? 'perps' : cross ? 'crossChain' : undefined;
      const note = what && mode !== 'test' ? this.hooks.proven?.note(what) : undefined;
      firstTry.replaceChildren(...(note ? [note] : []));
    };
    body.addEventListener('change', showFirstTry);
    for (const button of modeButtons) button.addEventListener('click', showFirstTry);
    showFirstTry();
    const modeBox = h(
      'div',
      { class: 'bots-mode-box' },
      h('div', { class: 'field' }, h('span', {}, 'Modus'), h('div', { class: 'segmented compact bots-modes' }, ...modeButtons)),
      modeHint,
      firstTry,
    );
    const multiChain = kind === 'gas' || kind === 'harvest' || kind === 'portfolio' || kind === 'carry';
    if (kind === 'guard' || kind === 'switch') limitsBox.classList.add('hidden');
    this.hooks.openDialog(
      existing ? `${BOT_KIND_NAMES[kind]} bearbeiten` : `${BOT_KIND_NAMES[kind]} anlegen`,
      [
        guideBox(kind, !existing && !preset),
        multiChain || kind === 'guard' || kind === 'switch' ? null : field('Chain', chainSelect),
        body,
        modeBox,
        limitsBox,
        message,
      ],
      existing ? 'Speichern' : 'Anlegen',
      () => {
        message.textContent = '';
        let bot: BotSettings;
        try {
          bot = build();
          // keep only the labels of the bot's tokens
          bot.labels = Object.fromEntries(Object.entries(bot.labels ?? {}).filter(([token]) => usesToken(bot, token)));
          this.check(bot);
        } catch (error) {
          message.textContent = readable((error as Error).message);
          return false;
        }
        const save = () => {
          try {
            if (existing) this.hooks.runner.update(bot);
            else {
              this.hooks.runner.add(bot);
              // (its line in the list tells more now than the templates)
              if (this.open === 'new') this.leave();
            }
          } catch (error) {
            message.textContent = readable((error as Error).message);
            return false;
          }
          this.hooks.toast(
            existing
              ? 'Gespeichert.'
              : `${BOT_KIND_NAMES[kind]} angelegt${bot.mode === 'test' && !isAlarmBot(bot) ? ' (Testmodus)' : ''}.${this.hooks.backgroundOn() ? '' : ' Er läuft, sobald der Bot im Hintergrund an ist.'}`,
          );
          this.version++;
          // after the dialog is closed
          if (preset?.saved) setTimeout(preset.saved, 0);
          return true;
        };
        // acting on its own is confirmed once, like a transaction, and so is money that goes into a vault
        if (bot.mode === 'auto' && (existing?.mode !== 'auto' || (parks(bot) && !parks(existing)))) {
          void this.hooks.authenticate('Bot automatisch handeln lassen').then((ok) => {
            if (!ok) {
              message.textContent = 'Nicht bestätigt: nichts gespeichert.';
              return;
            }
            if (save()) this.hooks.closeDialog();
          });
          return false;
        }
        return save();
      },
    );
    void fillTokens();
  }

  /** Checks of the form that need more than the settings (src/bots.ts checks the rest when saving). */
  private check(bot: BotSettings): void {
    if (bot.kind === 'order' && !isAlarm(bot.type) && !bot.quote) throw new Error('Bitte den Gegen-Token wählen.');
    if (bot.kind === 'guard') {
      if (!this.hooks.positions().some((position) => position.slotId === bot.slotId)) throw new Error('Die Position ist nicht mehr in der App.');
      const twin = this.hooks.runner.list().find((other) => other.kind === 'guard' && other.slotId === bot.slotId && other.id !== bot.id && !this.hooks.runner.state(other.id).done);
      if (twin) throw new Error('Diese Position hat schon einen Positions-Schutz. Bearbeite ihn, statt einen zweiten anzulegen.');
    }
    if (bot.kind === 'switch') {
      if (!this.hooks.positions().some((position) => position.slotId === bot.slotId)) throw new Error('Die Position ist nicht mehr in der App.');
      const twin = this.hooks.runner.list().find((other) => other.kind === 'switch' && other.slotId === bot.slotId && other.id !== bot.id && !this.hooks.runner.state(other.id).done);
      if (twin) throw new Error('Diese Position hat schon einen Pool-Wechsler. Bearbeite ihn, statt einen zweiten anzulegen.');
    }
    if (bot.kind === 'yield' && !bot.token) throw new Error('Auf dieser Chain gibt es keinen Token mit einem Vault, in den die App einzahlen kann.');
    if (bot.kind === 'portfolio' && bot.venue !== 'perps' && !bot.chains.length) throw new Error('Bitte mindestens eine Chain wählen.');
    if (bot.kind === 'trader') {
      if (!bot.quote) throw new Error('Auf dieser Chain kennt die App keinen Stablecoin im Wallet. Wähle eine andere Chain.');
      if (!bot.token) throw new Error('Bitte den Token wählen, den der Bot handelt.');
    }
  }

  private defaults(kind: BotKind, chains: string[], preset?: BotPreset): BotSettings {
    const positionChains = this.hooks.positionChains().filter((chainId) => chains.includes(chainId));
    const chainId = positionChains[0] ?? (chains.includes('8453') ? '8453' : chains[0]!);
    const common = {
      id: newBotId(kind),
      enabled: true,
      mode: 'test' as const,
      chainId,
      ...DEFAULT_LIMITS[kind],
      slippagePercent: DEFAULT_SLIPPAGE,
      createdAt: Date.now(),
    };
    switch (kind) {
      case 'dca':
        return {
          ...common,
          ...(preset?.buy ? { chainId: preset.buy.chainId, labels: { [preset.buy.token.toLowerCase()]: preset.buy.symbol } } : {}),
          kind,
          tokenIn: '',
          tokenOut: preset?.buy?.token ?? '',
          amount: '',
          // a fund is bought by the week, a coin by the day
          everyHours: preset?.buy ? 168 : 24,
          maxPriceUsd: 0,
          dipBoost: false,
        };
      case 'order':
        return { ...common, kind, type: 'take-profit', token: '', quote: '', priceUsd: 0, trailPercent: 5, sellPercent: 100, buyAmount: '' };
      case 'gas':
        return { ...common, kind, chains: positionChains.length ? positionChains : [chainId], minUsd: 3, targetUsd: 10 };
      case 'yield':
        return { ...common, kind, token: '', keep: '', minAdvantage: 1, minTvlUsd: 1_000_000, withRewards: false };
      case 'harvest':
        // the chains where rewards lie already, else those of the positions
        return { ...common, kind, chains: preset?.chains?.length ? preset.chains.filter((id) => chains.includes(id)) : positionChains.length ? positionChains : [chainId], minUsd: 5, target: 'stable', everyHours: 24 };
      case 'trader':
        return { ...common, kind, token: '', quote: '', budgetUsd: 500, method: 'cycle', timeframe: '1d', maxDrawdownPercent: CYCLE_DRAWDOWN_PERCENT };
      case 'portfolio': {
        // the chains of the default coins the app knows (the user picks fewer if the wallet is elsewhere)
        const usable = chains.filter((id) => PORTFOLIO_COINS.some((coin) => DEFAULT_PORTFOLIO_COINS.includes(coin.id) && coin.venues.some((venue) => venue.chainId === id)));
        return { ...common, kind, coins: [...DEFAULT_PORTFOLIO_COINS], chains: usable.length ? usable : [chainId], budgetUsd: 1000, risk: 'calm', maxDrawdownPercent: 35, parkCash: false };
      }
      case 'carry':
        return { ...common, kind, chainId: HYPERCORE_ID, coins: CARRY_COINS.map((coin) => coin.coin), leverage: 2, budgetUsd: 1000 };
      case 'guard': {
        // the position asked for, else the first one without a protection
        const positions = this.hooks.positions();
        const guarded = new Set(this.hooks.runner.list().flatMap((bot) => (bot.kind === 'guard' ? [bot.slotId] : [])));
        const position = positions.find((entry) => entry.slotId === preset?.slotId) ?? positions.find((entry) => !guarded.has(entry.slotId)) ?? positions[0];
        return {
          ...common,
          kind,
          chainId: position?.chainId ?? chainId,
          slotId: position?.slotId ?? '',
          pair: position?.pair ?? '',
          trigger: 'loss',
          token: '',
          other: '',
          priceUsd: 0,
          trailPercent: 15,
          sell: true,
          lossPercent: 10,
          lossFrom: 'start',
        };
      }
      case 'switch': {
        // the position asked for, else the first one without a switcher
        const positions = this.hooks.positions();
        const watched = new Set(this.hooks.runner.list().flatMap((bot) => (bot.kind === 'switch' ? [bot.slotId] : [])));
        const position = positions.find((entry) => entry.slotId === preset?.slotId) ?? positions.find((entry) => !watched.has(entry.slotId)) ?? positions[0];
        return {
          ...common,
          kind,
          chainId: position?.chainId ?? chainId,
          slotId: position?.slotId ?? '',
          pair: position?.pair ?? '',
          minAdvantage: SWITCH_DEFAULT_ADVANTAGE,
          ...(preset?.crossChain ? { crossChain: true } : {}),
        };
      }
    }
  }

  /** Chips to pick several chains (gas guard, harvest). */
  private chainChips(selected: string[], chains: string[]): { element: HTMLElement; value(): string[] } {
    const picked = new Set(selected.filter((chainId) => chains.includes(chainId)));
    const element = h(
      'div',
      { class: 'chips bots-chain-chips' },
      ...chains.map((chainId) => {
        const chip = h(
          'button',
          { type: 'button', class: `chip${picked.has(chainId) ? ' selected' : ''}`, 'aria-pressed': String(picked.has(chainId)), 'aria-label': chainLabel(chainId) },
          inlineLogo(chainLogoUrl(chainId)),
          chainLabel(chainId),
        );
        chip.addEventListener('click', () => {
          if (picked.has(chainId)) picked.delete(chainId);
          else picked.add(chainId);
          chip.classList.toggle('selected', picked.has(chainId));
          chip.setAttribute('aria-pressed', String(picked.has(chainId)));
        });
        return chip;
      }),
    );
    return { element, value: () => chains.filter((chainId) => picked.has(chainId)) };
  }

  /** The gas coin, the wallet's tokens on the chain and the ones the app knows there. */
  private async tokenChoices(chainId: string, extra: string[], labels: Record<string, string> = {}): Promise<TokenChoice[]> {
    if (chainId === SOLANA_RELAY_ID) {
      const known = (this.hooks.solanaTokens?.() ?? []).map(({ token, symbol }) => ({ token, symbol }));
      // a token of the bot that is no longer in the wallet stays in its form
      return [...known, ...extra.filter((token) => !known.some((choice) => choice.token === token)).map((token) => ({ token, symbol: labels[token.toLowerCase()] ?? `${token.slice(0, 4)}…` }))];
    }
    const out: TokenChoice[] = [{ token: NATIVE, symbol: chainInfo(chainId)?.gasSymbol ?? 'ETH' }];
    const seen = new Set<string>([NATIVE]);
    const add = (token: string, symbol: string) => {
      const key = token.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ token: getAddress(token), symbol });
    };
    for (const token of this.hooks.walletTokens()) if (token.chainId === chainId && token.address) add(token.address, token.symbol);
    const addresses = [...knownTokens(chainId), ...extra].filter((address) => !seen.has(address.toLowerCase()));
    const metas = await Promise.all(addresses.map((address) => this.hooks.wallet.token(chainId, address).catch(() => null)));
    addresses.forEach((address, index) => {
      const meta = metas[index];
      if (meta) add(address, meta.symbol);
    });
    return out;
  }

  /** What a savings plan or price order can buy on a chain without holding it. */
  private buyable(chainId: string): BuyableToken[] {
    const { tokens, live } = this.hooks.assets?.() ?? { tokens: assetsOf(), live: undefined };
    const coins = chainId === SOLANA_RELAY_ID ? (this.hooks.solanaTokens?.() ?? []).filter((choice) => !choice.stable) : [];
    return buyableTokens(chainId, tokens, live, coins);
  }

  /** Coins beyond the app's own list: Jupiter's checked ones on Solana (the lists of the other chains hold theirs). */
  private moreCoins(chainId: string, term: string): Promise<BuyableToken[]> | undefined {
    if (chainId !== SOLANA_RELAY_ID || !this.hooks.solanaSearch) return undefined;
    const ask = () => this.hooks.solanaSearch!(term);
    // (a short pause helps when Jupiter wants one)
    return ask()
      .catch(() => new Promise((resolve) => setTimeout(resolve, 2_500)).then(ask))
      .then((found) => foundCoins(found, this.buyable(chainId), (mint, symbol) => SOLANA_DOLLARS.has(mint) || isStableSymbol(symbol)));
  }

  /** What a basket can hold: all of that, the gas coin and the coins that lie in the wallet (dollar tokens left out). */
  private basketTokens(chainId: string): BuyableToken[] {
    const list = this.buyable(chainId);
    if (chainId === SOLANA_RELAY_ID) return list;
    const seen = new Set(list.map((token) => token.address.toLowerCase()));
    const gas = chainInfo(chainId)?.gasSymbol ?? 'ETH';
    const more: BuyableToken[] = [{ chainId, address: NATIVE, symbol: gas, name: `${gas} (Gas-Coin der Chain)`, kind: 'crypto', liquidityUsd: 0, text: `${gas} gas-coin krypto`.toLowerCase() }];
    for (const token of this.hooks.walletTokens()) {
      if (token.chainId !== chainId || !token.address || seen.has(token.address.toLowerCase()) || this.hooks.isDollar(chainId, token.address, token.symbol)) continue;
      seen.add(token.address.toLowerCase());
      const { kind, words } = coinKind(chainId, token.address);
      more.push({ chainId, address: getAddress(token.address), symbol: token.symbol, name: 'Im Wallet', kind, liquidityUsd: 0, ...(trustedToken(chainId, token.address) ? {} : { unchecked: true as const }), text: `${token.symbol} wallet ${words} ${token.address}`.toLowerCase() });
    }
    return [...list, ...more];
  }

  /** Is the token a bot pays with worth a dollar apiece? */
  private paysInDollars(chainId: string, token: string, symbol: string): boolean {
    return chainId === SOLANA_RELAY_ID ? SOLANA_DOLLARS.has(token) : token.startsWith('0x') && this.hooks.isDollar(chainId, token, symbol);
  }

  /** The stablecoin a new bot pays with: the one with the most in the wallet on the chain, else the first one known. */
  private async preferredStable(chainId: string, choices: TokenChoice[]): Promise<BotToken | undefined> {
    if (chainId === SOLANA_RELAY_ID) {
      const dollars = (this.hooks.solanaTokens?.() ?? []).filter((choice) => choice.stable);
      return [...dollars].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0))[0]?.token;
    }
    const oracle = await this.hooks.wallet.oracle(chainId).catch(() => undefined);
    const tokens = choices.filter((choice) => choice.token !== NATIVE);
    // the stablecoins the prices know; only without any of them one that is called like one (a test chain)
    const known = tokens.filter((choice) => oracle?.isStable(choice.token));
    const stables = known.length ? known : tokens.filter((choice) => this.hooks.isDollar(chainId, choice.token, choice.symbol));
    const held = (choice: TokenChoice) =>
      this.hooks.walletTokens().find((token) => token.chainId === chainId && token.address !== undefined && sameToken(choice.token, token.address))?.usd ?? 0;
    return [...stables].sort((a, b) => held(b) - held(a))[0]?.token;
  }

  /** A clearly better pool of the position's pair in the pool finder right now. */
  private betterFor(position: BotPosition, minAdvantage?: number, crossChains?: string[]): { name: string; betterApr: number; currentApr: number } | undefined {
    const { pools } = this.hooks.finder();
    if (position.solanaRef) {
      const found = betterSolanaPool(pools, position.solanaRef, SWITCH_MIN_TVL_USD, minAdvantage);
      return found && { name: solanaPoolName(found.better), betterApr: comparableApy(found.better), currentApr: comparableApy(found.current) };
    }
    if (!position.ref) return undefined;
    const ref = { chainId: position.chainId, tokens: position.tokens.map((token) => token.address), ...position.ref };
    const found = chooseSwitch(pools, ref, minAdvantage, crossChains);
    if (!found) return undefined;
    const { better } = found;
    return {
      name: `${poolVenue(better)}${found.cross ? ` auf ${better.chain}` : ''}`,
      betterApr: found.betterApr,
      currentApr: found.currentApr,
    };
  }

  private async priceOf(chainId: string, token: BotToken): Promise<number | undefined> {
    try {
      if (chainId === SOLANA_RELAY_ID) return await this.hooks.solanaPrice?.(token);
      const oracle = await this.hooks.wallet.oracle(chainId);
      const address = token === NATIVE ? oracle?.gasWethAddress : token;
      return address ? await oracle?.usd(address) : undefined;
    } catch {
      return undefined;
    }
  }
}

// ------------------------------------------------------------------ helpers

/** When, what, how it protects you, an example and who it is for: the guide of a kind of bot. */
function guideList(kind: BotKind): HTMLElement {
  const guide = BOT_GUIDES[kind];
  const rows: [string, string][] = [
    ['Wann', guide.when],
    ['Was', guide.what],
    ['Schutz', guide.safety],
    ['Beispiel', guide.example],
    ['Für wen', guide.fits],
  ];
  return h('dl', { class: 'bots-guide-list small' }, ...rows.flatMap(([term, text]) => [h('dt', {}, term), h('dd', {}, text)]));
}

/** The guide in the form: open for a new bot of the tab, closed where a button at a position or token asked for one. */
function guideBox(kind: BotKind, open: boolean): HTMLDetailsElement {
  const box = h('details', { class: 'bots-guide' }, h('summary', {}, 'So arbeitet er'), guideList(kind));
  box.open = open;
  return box;
}

/** "Mo., 08:17 Uhr" in the next days, else with the date. */
function soonText(at: number, now: number): string {
  const text = exactWhenText(at);
  return at - now < 6 * 86_400_000 ? text.replace(/ \d\d\.\d\d\.\d{4},/, '') : text.replace(/\.\d{4},/, '.,');
}

/** What a bot is called: an order by its type, the trader on perps by its leverage. */
function botTitle(bot: BotSettings): string {
  if (bot.kind === 'order') return ORDER_TYPE_NAMES[bot.type];
  if (bot.kind === 'portfolio' && bot.venue === 'perps') return `${BOT_KIND_NAMES.portfolio} (Perps)`;
  return BOT_KIND_NAMES[bot.kind];
}

function kindIcon(kind: BotKind): HTMLElement {
  return h('span', { class: `bots-icon kind-${kind}`, 'aria-hidden': 'true' }, icon(KIND_ICONS[kind]));
}

function field(label: string, control: HTMLElement): HTMLElement {
  return h('label', { class: 'field' }, h('span', {}, label), control);
}

function switchLine(label: string, input: HTMLInputElement, sub: string): HTMLElement {
  return h('label', { class: 'switch' }, h('span', { class: 'big' }, label, h('span', { class: 'switch-sub' }, sub)), input, h('span', { class: 'slider' }));
}

function moneyInput(value: number, label: string): HTMLInputElement {
  return h('input', { type: 'text', inputmode: 'decimal', value: exactInput(value), 'aria-label': label, autocomplete: 'off' });
}

function sameToken(a: string, b: string | undefined): boolean {
  return b !== undefined && a.toLowerCase() === b.toLowerCase();
}

function usesToken(bot: BotSettings, token: string): boolean {
  const key = token.toLowerCase();
  switch (bot.kind) {
    case 'dca':
      return key === bot.tokenIn.toLowerCase() || key === bot.tokenOut.toLowerCase() || Boolean(bot.basket?.some((part) => part.token.toLowerCase() === key));
    case 'order':
      return key === bot.token.toLowerCase() || key === bot.quote.toLowerCase();
    case 'yield':
      return key === bot.token.toLowerCase();
    case 'guard':
      return key === bot.token.toLowerCase() || key === bot.other.toLowerCase();
    case 'trader':
      return key === bot.token.toLowerCase() || key === bot.quote.toLowerCase();
    default:
      return false;
  }
}

function isAlarmBot(bot: BotSettings): boolean {
  return bot.kind === 'order' && isAlarm(bot.type);
}

/** An amount typed for a bot, as it is stored; what can be read in two ways is asked about first. */
function typedText(text: string): string {
  typedAmount(text);
  return normalizeAmount(text);
}

/** glue() for every text of a card (notes, history, proposals, summaries), wherever it comes from. */
function glueUnits(root: Node): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue;
    if (!text || !text.includes(' ')) continue;
    const glued = glue(text);
    if (glued !== text) node.nodeValue = glued;
  }
}

/** A time for a datetime-local field ("2026-12-21T09:00", local time). */
function localDateTime(at: number): string {
  const date = new Date(at);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The savings plan's chosen first (or next) buy: a time in the future, or what it had (`keep`/`now`). */
function startAtOf(mode: string, value: string, before: number | undefined): number | undefined {
  if (mode !== 'at') return mode === 'keep' ? before : undefined;
  const at = new Date(value).getTime();
  if (!value || !Number.isFinite(at)) throw new BotSettingsError('Bitte Datum und Uhrzeit des Kaufs wählen.');
  if (at < Date.now() + 30_000) throw new BotSettingsError('Der Termin liegt in der Vergangenheit: bitte eine spätere Zeit wählen.');
  if (at > Date.now() + 366 * 86_400_000) throw new BotSettingsError('Der Termin liegt mehr als ein Jahr voraus.');
  return at;
}

/** "12 Stunden", "1 Tag". */
function remindLabel(hours: number): string {
  return REMIND_CHOICES.find(([value]) => value === hours)?.[1].replace(' vorher', '') ?? `${hours} Stunden`;
}

function amountText(value: number): string {
  return tokenText(value);
}

function todayKey(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export { everyText };
