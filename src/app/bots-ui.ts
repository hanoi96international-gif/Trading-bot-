// The tab "Bots": the app's bots next to the position bots — savings plan, price orders, gas guard, yield optimizer
// and the harvest of Merkl rewards — with a test mode, limits per bot and an emergency stop. The rules are in
// src/bots.ts, the work on chain in src/app/bot-runner.ts.
import { getAddress } from 'ethers';
import {
  BOT_KIND_NAMES,
  BOT_MODE_NAMES,
  type BotKind,
  type BotMode,
  type BotSettings,
  type BotState,
  type BotToken,
  DEFAULT_LIMITS,
  NATIVE,
  ORDER_TYPE_NAMES,
  type OrderType,
  amountInput,
  botSummary,
  dollarText,
  everyText,
  isAlarm,
  isSell,
  newBotId,
  normalizeAmount,
  priceUsdText,
  tokenLabel,
} from '../bots.ts';
import { chainInfo, chainLabel } from '../chains.ts';
import { knownTokens } from '../prices.ts';
import type { BotRunner } from './bot-runner.ts';
import { whenText } from './bot-runner.ts';
import { type Child, append, h, money, numInput, parseNumber, relative } from './dom.ts';
import { type IconName, icon } from './icons.ts';
import { chainLogoUrl, inlineLogo } from './logos.ts';
import type { PoolFinderState } from './pool-finder.ts';
import { type AppSettings, knownChainIds } from './settings.ts';
import { DEFAULT_SLIPPAGE } from './trader.ts';
import type { WalletHome, WalletToken } from './wallet-home.ts';

export interface BotsViewHooks {
  runner: BotRunner;
  settings: AppSettings;
  wallet: WalletHome;
  finder(): PoolFinderState;
  /** Tokens of the wallet as last read (token choices of the forms). */
  walletTokens(): WalletToken[];
  /** Chains with positions (the first choices of the gas guard and the harvest). */
  positionChains(): string[];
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
}

const KIND_ICONS: Record<BotKind, IconName> = { dca: 'sprout', order: 'target', gas: 'fuel', yield: 'vault', harvest: 'gift' };

/** Order of the templates: what earns most for idle money first. */
const TEMPLATES: { kind: BotKind; text: string }[] = [
  { kind: 'yield', text: 'Parkt herumliegende Stablecoins im Vault mit dem besten Zins und wechselt, wenn ein anderer klar mehr bringt.' },
  { kind: 'harvest', text: 'Holt Merkl-Rewards automatisch ab und tauscht sie in einen Stablecoin oder in Gas.' },
  { kind: 'dca', text: 'Kauft regelmäßig für einen festen Betrag, auf Wunsch mehr bei Rücksetzern.' },
  { kind: 'order', text: 'Kauf-Limit, Gewinnmitnahme, Stop-Loss, Trailing-Stop oder nur ein Preisalarm.' },
  { kind: 'gas', text: 'Kauft Gas nach, bevor es für Rebalances und Tausche ausgeht.' },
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

interface TokenChoice {
  token: BotToken;
  symbol: string;
}

export class BotsView {
  /** Goes up with every change of the view itself (the runner has its own version). */
  version = 0;

  constructor(private readonly hooks: BotsViewHooks) {}

  /** The tab's content. */
  page(): Child[] {
    const runner = this.hooks.runner;
    const bots = runner.list();
    const parts = [
      this.statusCard(),
      this.proposalsCard(),
      ...bots.map((bot) => this.botCard(bot, runner.state(bot.id))),
      this.templatesCard(bots.length === 0),
      this.aboutCard(),
    ];
    for (const part of parts) if (part) glueUnits(part);
    return parts;
  }

  /** Something on the tab needs a look (a proposal waits, a bot stopped with an error). */
  attention(): boolean {
    const runner = this.hooks.runner;
    if (runner.proposals().length) return true;
    return runner.list().some((bot) => runner.state(bot.id).failures > 0);
  }

  /** For the overview: proposals that wait for the user. */
  proposalCount(): number {
    return this.hooks.runner.proposals().length;
  }

  // ---------------------------------------------------------------- status and emergency stop

  private statusCard(): HTMLElement {
    const runner = this.hooks.runner;
    const bots = runner.list();
    const on = bots.filter((bot) => bot.enabled);
    const halted = runner.halted;
    const background = this.hooks.backgroundOn();
    const today = bots.reduce(
      (sum, bot) => {
        const state = runner.state(bot.id);
        if (state.day !== todayKey()) return sum;
        return { actions: sum.actions + state.dayActions, usd: sum.usd + state.dayUsd };
      },
      { actions: 0, usd: 0 },
    );
    const testing = on.filter((bot) => bot.mode === 'test' && !isAlarmBot(bot)).length;
    const badge = halted
      ? h('span', { class: 'badge bad' }, 'Not-Aus')
      : !on.length
        ? h('span', { class: 'badge' }, 'Keine aktiv')
        : !background
          ? h('span', { class: 'badge warn' }, 'Hintergrund aus')
          : h('span', { class: 'badge ok' }, 'Läuft');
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
    const summary = bots.length
      ? `${on.length} von ${bots.length} Bot${bots.length === 1 ? '' : 's'} an${testing ? ` · ${testing} im Testmodus` : ''}`
      : 'Noch kein Bot angelegt';
    return h(
      'section',
      { class: `card bots-status${halted ? ' halted' : ''}` },
      h(
        'div',
        { class: 'bots-hero' },
        h('span', { class: 'bots-hero-icon', 'aria-hidden': 'true' }, icon('bot')),
        h('span', { class: 'bots-hero-text' }, h('strong', {}, 'Automatik'), h('span', { class: 'small muted' }, summary)),
        badge,
      ),
      h(
        'div',
        { class: 'bots-stats' },
        stat('Heute', `${today.actions} Aktion${today.actions === 1 ? '' : 'en'}`),
        stat('Heute bewegt', dollarText(today.usd)),
        stat('Vorschläge', String(runner.proposals().length)),
      ),
      h(
        'label',
        { class: 'switch' },
        h(
          'span',
          { class: 'big' },
          'Bots aktiv',
          h('span', { class: 'switch-sub' }, halted ? 'Not-Aus ist an: kein Bot handelt.' : 'Aus = Not-Aus: sofort handelt kein Bot mehr.'),
        ),
        active,
        h('span', { class: 'slider' }),
      ),
      !background && on.length && !halted
        ? h(
            'div',
            { class: 'alert warn' },
            'Die Bots laufen zusammen mit dem Bot im Hintergrund, und der ist aus.',
            h('div', { class: 'actions' }, h('button', { type: 'button', class: 'small-button', onclick: () => this.hooks.setBackground(true) }, 'Hintergrund einschalten')),
          )
        : null,
    );
  }

  // ---------------------------------------------------------------- proposals (mode "ask")

  private proposalsCard(): HTMLElement | null {
    const runner = this.hooks.runner;
    const list = runner.proposals();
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
            h('span', { class: 'small muted' }, `gilt bis ${whenText(pending.expiresAt).replace(/^um /, '')}`),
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
    const title = bot.kind === 'order' ? ORDER_TYPE_NAMES[bot.type] : BOT_KIND_NAMES[bot.kind];
    const chains = bot.kind === 'gas' || bot.kind === 'harvest' ? bot.chains : [bot.chainId];
    const modeClass = bot.mode === 'auto' ? 'ok' : bot.mode === 'ask' ? 'busy' : 'warn';
    const now = Date.now();
    const status = state.done
      ? h('p', { class: 'bots-note done' }, icon('check'), state.note ?? 'Erledigt.')
      : state.note
        ? h('p', { class: 'bots-note' }, state.note)
        : h('p', { class: 'bots-note muted' }, bot.enabled ? 'Startet beim nächsten Durchlauf.' : 'Aus.');
    const error =
      state.failures > 0 && state.lastError
        ? h(
            'p',
            { class: 'error small bots-error' },
            `Fehler ${state.failures} von 5: ${state.lastError}${state.retryAt && bot.enabled ? ` Nächster Versuch ${whenText(state.retryAt, now)}.` : ''}`,
          )
        : null;
    const nextText = state.nextAt !== undefined ? whenText(state.nextAt, now) : '';
    const next =
      bot.enabled && !state.done && !state.pending && state.nextAt !== undefined && state.nextAt > now && bot.kind !== 'order' && !state.note?.includes(nextText)
        ? h('span', { class: 'small muted' }, `nächste Prüfung ${nextText}`)
        : null;
    return h(
      'section',
      { class: `card bots-card kind-${bot.kind}${bot.enabled ? '' : ' off'}`, 'data-id': bot.id },
      h(
        'div',
        { class: 'bots-head' },
        kindIcon(bot.kind),
        h('span', { class: 'bots-title' }, h('strong', {}, title), h('span', { class: 'small muted' }, botSummary(bot))),
        h('label', { class: 'switch bots-switch' }, enabled, h('span', { class: 'slider' })),
      ),
      h(
        'div',
        { class: 'bots-meta' },
        isAlarmBot(bot) ? h('span', { class: 'badge' }, 'Nur Meldung') : h('span', { class: `badge ${modeClass}` }, BOT_MODE_NAMES[bot.mode]),
        ...chains.map((chainId) => h('span', { class: 'bots-chain' }, inlineLogo(chainLogoUrl(chainId)), chainLabel(chainId))),
        isAlarmBot(bot) ? null : h('span', { class: 'small muted' }, `bis ${dollarText(bot.maxTradeUsd)} je Aktion · ${dollarText(bot.maxDayUsd)} am Tag`),
      ),
      status,
      this.botFacts(bot, state),
      error,
      h(
        'div',
        { class: 'actions bots-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'small-button',
            disabled: !bot.enabled || runner.halted || state.done,
            onclick: () => {
              this.hooks.toast('Prüfe …');
              runner
                .checkNow(bot.id)
                .then(() => {
                  const after = runner.state(bot.id);
                  this.hooks.toast(after.lastError && after.failures ? after.lastError : (after.note ?? 'Geprüft.'), Boolean(after.lastError && after.failures));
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
              this.hooks.confirm(`${title} löschen?`, 'Der Bot und sein Verlauf werden aus der App entfernt. Was er gekauft oder geparkt hat, bleibt im Wallet bzw. im Vault.', 'Löschen', () => {
                runner.remove(bot.id);
                this.hooks.toast('Bot gelöscht.');
              }),
          },
          icon('trash'),
        ),
        next,
      ),
      state.history.length ? this.hooks.folded(`bots-history-${bot.id}`, `Verlauf (${state.history.length})`, this.historyList(state)) : null,
    );
  }

  /** What the bot did so far, by its kind. */
  private botFacts(bot: BotSettings, state: BotState): HTMLElement | null {
    const facts: string[] = [];
    switch (bot.kind) {
      case 'dca':
        if (state.spent && state.bought) {
          const inSym = tokenLabel(bot, bot.tokenIn);
          const outSym = tokenLabel(bot, bot.tokenOut);
          facts.push(`Gekauft: ${amountText(state.bought)} ${outSym} für ${amountText(state.spent)} ${inSym}`);
          if (state.spentUsd) facts.push(`Ø ${priceUsdText(state.spentUsd / state.bought)} je ${outSym}`);
        }
        break;
      case 'yield':
        if (state.vault) facts.push(`Geparkt in ${state.vault.name} (${state.vault.protocol})`);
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
        const explorer = entry.hash && entry.chainId ? chainInfo(entry.chainId)?.explorer : undefined;
        return h(
          'li',
          { class: entry.test ? 'test' : entry.ok ? 'ok' : 'failed' },
          h('span', { class: 'bots-history-icon', 'aria-hidden': 'true' }, icon(entry.test ? 'search' : entry.ok ? 'check' : 'close')),
          h(
            'span',
            { class: 'bots-history-main' },
            h('span', {}, entry.text),
            h('span', { class: 'small muted' }, [relative(entry.at), entry.usd !== undefined ? dollarText(entry.usd) : '', entry.test ? 'Test, nichts gesendet' : ''].filter(Boolean).join(' · ')),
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

  private templatesCard(first: boolean): HTMLElement {
    return h(
      'section',
      { class: 'card bots-templates' },
      h('h2', {}, first ? 'Ersten Bot anlegen' : 'Neuen Bot anlegen'),
      h('p', { class: 'small muted' }, 'Jeder neue Bot startet im Testmodus: er zeigt nur, was er tun würde. Handeln lässt du ihn erst, wenn du den Modus änderst.'),
      h(
        'div',
        { class: 'bots-template-grid' },
        ...TEMPLATES.map(({ kind, text }) =>
          h(
            'button',
            { type: 'button', class: 'bots-template', 'aria-label': `${BOT_KIND_NAMES[kind]} anlegen`, onclick: () => this.editDialog(kind) },
            kindIcon(kind),
            h('strong', {}, BOT_KIND_NAMES[kind]),
            h('span', { class: 'small muted' }, text),
          ),
        ),
      ),
    );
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
          h('li', {}, 'Getauscht wird über denselben Weg wie im Reiter Swap: die direkten Pools aller DEXe und die Aggregatoren KyberSwap und Velora, der beste nach Gas. Verlöre ein Tausch deutlich mehr Wert als die Slippage, tauscht der Bot nicht.'),
          h('li', {}, 'Läuft gerade ein Rebalance auf der Chain, warten die Bots. Was die Positionen als Rest im Wallet halten, fassen sie nicht an, und vom Gas-Coin bleibt immer genug für weitere Transaktionen.'),
          h('li', {}, 'Nach 5 Fehlern in Folge schaltet sich ein Bot aus und meldet sich. Der Schalter „Bots aktiv“ ist der Not-Aus für alle.'),
          h('li', {}, 'Die Bots laufen mit dem Bot im Hintergrund (Übersicht). Preis-Orders prüfen bei jedem Durchlauf (im Hintergrund jede Minute) und lösen erst aus, wenn die Bedingung zweimal hintereinander gilt.'),
        ),
      ),
    );
  }

  /** The form of a bot: new (from a template) or to change one. */
  editDialog(kind: BotKind, existing?: BotSettings): void {
    const settings = this.hooks.settings;
    const chains = knownChainIds(settings);
    const base = existing ?? this.defaults(kind, chains);
    const message = h('p', { class: 'error small', role: 'alert' });
    const labels: Record<string, string> = { ...(base.labels ?? {}) };

    // ------------------------------------------------ common fields
    const chainSelect = h(
      'select',
      { 'aria-label': 'Chain' },
      ...chains.map((chainId) => h('option', { value: chainId, selected: chainId === base.chainId }, chainLabel(chainId))),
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
    const slippage = h('input', { type: 'text', inputmode: 'decimal', value: numInput(base.slippagePercent), 'aria-label': 'Slippage in Prozent', autocomplete: 'off' });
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
    }[] = [];
    const tokenSelect = (label: string, value: BotToken | undefined, native = true, filter?: (choice: TokenChoice) => boolean, prefer?: Prefer) => {
      // until the list is loaded the bot's own token stays chosen (saving early keeps it)
      const known = value ? labels[value.toLowerCase()] : undefined;
      const select = h('select', { 'aria-label': label }, h('option', { value: known ? value! : '' }, known ?? 'Lade Token …'));
      tokenSelects.push({ select, value, native, filter, prefer });
      return select;
    };
    const fillTokens = async () => {
      const chainId = chainSelect.value;
      const extra = tokenSelects.map((entry) => entry.value).filter((token): token is string => Boolean(token && token !== NATIVE));
      const choices = await this.tokenChoices(chainId, extra);
      const stable = tokenSelects.some((entry) => entry.prefer === 'stable') ? await this.preferredStable(chainId, choices) : undefined;
      if (chainSelect.value !== chainId) return; // changed meanwhile
      for (const entry of tokenSelects) {
        const list = choices.filter((choice) => (entry.native || choice.token !== NATIVE) && (!entry.filter || entry.filter(choice)));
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
    chainSelect.addEventListener('change', () => {
      for (const entry of tokenSelects) entry.value = undefined;
      void fillTokens();
    });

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
    const chainChips = this.chainChips(base.kind === 'gas' || base.kind === 'harvest' ? base.chains : [base.chainId], chains);
    let build: () => BotSettings;

    switch (kind) {
      case 'dca': {
        const dca = base.kind === 'dca' ? base : undefined;
        const tokenIn = tokenSelect('Zahlen mit', dca?.tokenIn, true, undefined, 'stable');
        const tokenOut = tokenSelect('Kaufen', dca?.tokenOut, true, undefined, 'native');
        const amount = h('input', { type: 'text', inputmode: 'decimal', value: amountInput(dca?.amount ?? ''), placeholder: '50', 'aria-label': 'Betrag je Kauf', autocomplete: 'off' });
        const every = h('select', { 'aria-label': 'Wie oft' }, ...INTERVALS.map(([hours, text]) => h('option', { value: String(hours), selected: hours === (dca?.everyHours ?? 24) }, text)));
        const maxPrice = h('input', { type: 'text', inputmode: 'decimal', value: dca?.maxPriceUsd ? numInput(dca.maxPriceUsd) : '', placeholder: 'keine', 'aria-label': 'Kaufgrenze in Dollar', autocomplete: 'off' });
        const dip = h('input', { type: 'checkbox', checked: dca?.dipBoost ?? false, 'aria-label': 'Mehr bei Rücksetzern' });
        append(body, [
          h('div', { class: 'bots-two' }, field('Zahlen mit', tokenIn), field('Kaufen', tokenOut)),
          h(
            'div',
            { class: 'bots-two' },
            tokenAmount('Betrag je Kauf', amount, tokenIn, (_usd, limit) => `über „Höchstens je Aktion“: gekauft wird je Kauf für höchstens ${dollarText(limit)}`),
            field('Wie oft', every),
          ),
          field('Kaufgrenze (Preis in $, leer = immer)', maxPrice),
          switchLine('Mehr bei Rücksetzern', dip, '1,5-fach, wenn der Kurs 10 % unter dem Schnitt von 30 Tagen liegt, halb so viel 20 % darüber.'),
        ]);
        build = () => ({
          ...common(),
          kind: 'dca',
          tokenIn: tokenIn.value,
          tokenOut: tokenOut.value,
          amount: normalizeAmount(amount.value),
          everyHours: Number(every.value),
          maxPriceUsd: maxPrice.value.trim() ? parseNumber(maxPrice.value) : 0,
          dipBoost: dip.checked,
        });
        break;
      }
      case 'order': {
        const order = base.kind === 'order' ? base : undefined;
        const token = tokenSelect('Token', order?.token, true, undefined, 'native');
        const quote = tokenSelect('Gegen-Token', order?.quote, true, undefined, 'stable');
        const priceInput = h('input', { type: 'text', inputmode: 'decimal', value: order?.priceUsd ? numInput(order.priceUsd, 6) : '', placeholder: '0', 'aria-label': 'Auslösepreis in Dollar', autocomplete: 'off' });
        const now = h('p', { class: 'small muted bots-price-now' });
        const trail = h('input', { type: 'text', inputmode: 'decimal', value: numInput(order?.trailPercent ?? 5), 'aria-label': 'Abstand in Prozent', autocomplete: 'off' });
        const sellPercent = h('input', { type: 'text', inputmode: 'decimal', value: numInput(order?.sellPercent ?? 100), 'aria-label': 'Anteil in Prozent', autocomplete: 'off' });
        const buyAmount = h('input', { type: 'text', inputmode: 'decimal', value: amountInput(order?.buyAmount ?? ''), placeholder: '100', 'aria-label': 'Betrag des Kaufs', autocomplete: 'off' });
        const priceField = field('Auslösepreis in $ je Token', priceInput);
        const trailField = field('Abstand unter dem Höchstkurs (%)', trail);
        const sellField = field('Anteil, der verkauft wird (%)', sellPercent);
        const buyField = tokenAmount('Betrag des Kaufs', buyAmount, quote, (_usd, limit) => `über „Höchstens je Aktion“: der Bot kauft in Schritten von höchstens ${dollarText(limit)}`);
        const quoteField = field('Gegen-Token', quote);
        const showType = () => {
          const type = orderType.value as OrderType;
          priceField.classList.toggle('hidden', type === 'trailing');
          trailField.classList.toggle('hidden', type !== 'trailing');
          sellField.classList.toggle('hidden', !isSell(type));
          buyField.classList.toggle('hidden', type !== 'limit-buy');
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
          h('div', { class: 'bots-two' }, field('Token', token), quoteField),
          priceField,
          now,
          trailField,
          sellField,
          buyField,
        ]);
        queueMicrotask(showType);
        build = () => {
          const type = orderType.value as OrderType;
          return {
            ...common(),
            kind: 'order',
            type,
            token: token.value,
            quote: quote.value,
            priceUsd: type === 'trailing' ? 0 : parseNumber(priceInput.value),
            trailPercent: parseNumber(trail.value),
            sellPercent: parseNumber(sellPercent.value),
            buyAmount: normalizeAmount(buyAmount.value),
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
        const token = tokenSelect('Token', yieldBot?.token, false, (choice) => vaultCount(choice) > 0);
        const keep = h('input', { type: 'text', inputmode: 'decimal', value: amountInput(yieldBot?.keep ?? ''), placeholder: '0', 'aria-label': 'Bleibt im Wallet', autocomplete: 'off' });
        const advantage = h('input', { type: 'text', inputmode: 'decimal', value: numInput(yieldBot?.minAdvantage ?? 1), 'aria-label': 'Wechsel ab Prozentpunkten', autocomplete: 'off' });
        const tvl = h(
          'select',
          { 'aria-label': 'Mindest-TVL' },
          ...[0, 100_000, 1_000_000, 10_000_000, 100_000_000].map((value) =>
            h('option', { value: String(value), selected: value === (yieldBot?.minTvlUsd ?? 1_000_000) }, value === 0 ? 'jede' : `ab ${compactDollars(value)}`),
          ),
        );
        const rewards = h('input', { type: 'checkbox', checked: yieldBot?.withRewards ?? false, 'aria-label': 'Reward-APY mitzählen' });
        const count = h('p', { class: 'small muted' });
        token.addEventListener('change', () => {
          const n = token.value ? vaultCount({ token: token.value, symbol: '' }) : 0;
          count.textContent = token.value
            ? `${n} Vault${n === 1 ? '' : 's'} im Vault-Finder, in die die App einzahlen kann.`
            : this.hooks.finder().vaults.length
              ? 'Auf dieser Chain kennt der Vault-Finder keinen Vault, in den die App einzahlen kann.'
              : 'Der Vault-Finder hat noch keine Daten (Reiter Pools → Vaults).';
        });
        append(body, [
          field('Token, der geparkt wird', token),
          count,
          h('div', { class: 'bots-two' }, tokenAmount('Bleibt im Wallet', keep, token), field('Wechsel ab (Prozentpunkte)', advantage)),
          field('Nur Vaults mit TVL', tvl),
          switchLine('Reward-APY mitzählen', rewards, 'Aus: nur der Grundzins zählt (Rewards in anderen Token schwanken und müssen abgeholt werden).'),
        ]);
        build = () => ({
          ...common(),
          kind: 'yield',
          token: token.value,
          keep: normalizeAmount(keep.value),
          minAdvantage: parseNumber(advantage.value),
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
    }

    const limitsBox = h(
      'div',
      { class: 'bots-limits' },
      h('div', { class: 'bots-two' }, field('Höchstens je Aktion ($)', maxTrade), field('Höchstens am Tag ($)', maxDay)),
      kind === 'yield' ? null : field('Slippage (%)', slippage),
    );
    const common = (chainId = chainSelect.value) => ({
      id: base.id,
      enabled: existing?.enabled ?? true,
      mode,
      chainId,
      maxTradeUsd: alarmOnly() ? Math.max(1, base.maxTradeUsd) : parseNumber(maxTrade.value),
      maxDayUsd: alarmOnly() ? Math.max(1, base.maxDayUsd) : parseNumber(maxDay.value),
      slippagePercent: parseNumber(slippage.value),
      createdAt: base.createdAt,
      labels: { ...labels },
    });

    const modeBox = h(
      'div',
      { class: 'bots-mode-box' },
      h('div', { class: 'field' }, h('span', {}, 'Modus'), h('div', { class: 'segmented compact bots-modes' }, ...modeButtons)),
      modeHint,
    );
    const multiChain = kind === 'gas' || kind === 'harvest';
    this.hooks.openDialog(
      existing ? `${BOT_KIND_NAMES[kind]} bearbeiten` : `${BOT_KIND_NAMES[kind]} anlegen`,
      [
        h('p', { class: 'small muted' }, TEMPLATES.find((template) => template.kind === kind)!.text),
        multiChain ? null : field('Chain', chainSelect),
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
          message.textContent = (error as Error).message;
          return false;
        }
        const save = () => {
          try {
            if (existing) this.hooks.runner.update(bot);
            else this.hooks.runner.add(bot);
          } catch (error) {
            message.textContent = (error as Error).message;
            return false;
          }
          this.hooks.toast(
            existing
              ? 'Gespeichert.'
              : `${BOT_KIND_NAMES[kind]} angelegt${bot.mode === 'test' && !isAlarmBot(bot) ? ' (Testmodus)' : ''}.${this.hooks.backgroundOn() ? '' : ' Er läuft, sobald der Bot im Hintergrund an ist.'}`,
          );
          this.version++;
          return true;
        };
        // acting on its own is confirmed once, like a transaction
        if (bot.mode === 'auto' && existing?.mode !== 'auto') {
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
    if (bot.kind === 'yield' && !bot.token) throw new Error('Auf dieser Chain gibt es keinen Token mit einem Vault, in den die App einzahlen kann.');
  }

  private defaults(kind: BotKind, chains: string[]): BotSettings {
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
        return { ...common, kind, tokenIn: '', tokenOut: '', amount: '', everyHours: 24, maxPriceUsd: 0, dipBoost: false };
      case 'order':
        return { ...common, kind, type: 'take-profit', token: '', quote: '', priceUsd: 0, trailPercent: 5, sellPercent: 100, buyAmount: '' };
      case 'gas':
        return { ...common, kind, chains: positionChains.length ? positionChains : [chainId], minUsd: 3, targetUsd: 10 };
      case 'yield':
        return { ...common, kind, token: '', keep: '', minAdvantage: 1, minTvlUsd: 1_000_000, withRewards: false };
      case 'harvest':
        return { ...common, kind, chains: positionChains.length ? positionChains : [chainId], minUsd: 5, target: 'stable', everyHours: 24 };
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
  private async tokenChoices(chainId: string, extra: string[]): Promise<TokenChoice[]> {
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

  /** The stablecoin a new bot pays with: the one with the most in the wallet on the chain, else the first one known. */
  private async preferredStable(chainId: string, choices: TokenChoice[]): Promise<BotToken | undefined> {
    const oracle = await this.hooks.wallet.oracle(chainId).catch(() => undefined);
    const tokens = choices.filter((choice) => choice.token !== NATIVE);
    // the stablecoins the prices know; only without any of them one that is called like one (a test chain)
    const known = tokens.filter((choice) => oracle?.isStable(choice.token));
    const stables = known.length ? known : tokens.filter((choice) => /^(USDC|USDBC|USDT|USDT0|DAI|USDS)$/i.test(choice.symbol));
    const held = (choice: TokenChoice) =>
      this.hooks.walletTokens().find((token) => token.chainId === chainId && token.address !== undefined && sameToken(choice.token, token.address))?.usd ?? 0;
    return [...stables].sort((a, b) => held(b) - held(a))[0]?.token;
  }

  private async priceOf(chainId: string, token: BotToken): Promise<number | undefined> {
    try {
      const oracle = await this.hooks.wallet.oracle(chainId);
      const address = token === NATIVE ? oracle?.gasWethAddress : token;
      return address ? await oracle?.usd(address) : undefined;
    } catch {
      return undefined;
    }
  }
}

// ------------------------------------------------------------------ helpers

function kindIcon(kind: BotKind): HTMLElement {
  return h('span', { class: `bots-icon kind-${kind}`, 'aria-hidden': 'true' }, icon(KIND_ICONS[kind]));
}

function stat(label: string, value: string): HTMLElement {
  return h('span', { class: 'bots-stat' }, h('span', { class: 'small muted' }, label), h('strong', {}, value));
}

function field(label: string, control: HTMLElement): HTMLElement {
  return h('label', { class: 'field' }, h('span', {}, label), control);
}

function switchLine(label: string, input: HTMLInputElement, sub: string): HTMLElement {
  return h('label', { class: 'switch' }, h('span', { class: 'big' }, label, h('span', { class: 'switch-sub' }, sub)), input, h('span', { class: 'slider' }));
}

function moneyInput(value: number, label: string): HTMLInputElement {
  return h('input', { type: 'text', inputmode: 'decimal', value: numInput(value), 'aria-label': label, autocomplete: 'off' });
}

function sameToken(a: string, b: string | undefined): boolean {
  return b !== undefined && a.toLowerCase() === b.toLowerCase();
}

function usesToken(bot: BotSettings, token: string): boolean {
  const key = token.toLowerCase();
  switch (bot.kind) {
    case 'dca':
      return key === bot.tokenIn.toLowerCase() || key === bot.tokenOut.toLowerCase();
    case 'order':
      return key === bot.token.toLowerCase() || key === bot.quote.toLowerCase();
    case 'yield':
      return key === bot.token.toLowerCase();
    default:
      return false;
  }
}

function isAlarmBot(bot: BotSettings): boolean {
  return bot.kind === 'order' && isAlarm(bot.type);
}

/** A number and its unit, "$" or "%", stay on one line ("3.001,95 $" broke before the "$" on narrow cards), "Ø" too. */
const UNIT_GAP = /(\d) ([$%])/g;

function glue(text: string): string {
  return text.replace(UNIT_GAP, '$1\u00a0$2').replace(/Ø /g, 'Ø\u00a0');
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

function amountText(value: number): string {
  return value.toLocaleString('de-DE', { maximumSignificantDigits: 6 });
}

function compactDollars(value: number): string {
  if (value >= 1e6) return `${(value / 1e6).toLocaleString('de-DE')} Mio. $`;
  return `${(value / 1e3).toLocaleString('de-DE')} Tsd. $`;
}

function todayKey(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export { everyText };
