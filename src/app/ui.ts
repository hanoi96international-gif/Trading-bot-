// The app's screens: wallet setup, overview of the positions with APR, range, compound and profit/loss,
// dialogs for range and settings, log.
import { CHAINS, chainInfo, chainLabel } from '../chains.ts';
import type { PnlValue } from '../pnl.ts';
import type { AprRange, AprView, BotStatus, PositionView } from '../rebalancer.ts';
import { WalletInputError, accountFromPrivateKey, accountFromSeed, parseSeedPhrase, previewAccounts } from '../wallet.ts';
import type { AppPlatform, UpdateStatus } from './device.ts';
import {
  type Child,
  amount,
  append,
  clear,
  clock,
  dateTime,
  h,
  money,
  num,
  numInput,
  parseNumber,
  percent,
  price,
  relative,
  shortAddress,
  time,
} from './dom.ts';
import type { Engine, EngineStatus, FoundPosition, LogBuffer, LogEntry, SlotStatus } from './engine.ts';
import { type AppSettings, type RangeSetting, ValidationError, knownChainIds, maxGasOf } from './settings.ts';

const STATUS_MS = 2000;
const APR_MS = 30_000;
/** APR younger than this is not read again by the timer (each check reads it anyway). */
const APR_FRESH_MS = 25_000;
const DIALOG_APR_MS = 20_000;
/** While the app is on the screen, the positions are read again this often (also when the bot runs). */
const LIVE_MS = 15_000;

const MODE_LABELS = { aus: 'Aus', beobachten: 'Nur beobachten', automatisch: 'Automatisch' } as const;
const COMPOUND_CHOICES = [0, 1, 2, 4, 6, 8, 12, 24];
const RANGE_CHIPS = [0.5, 1.5, 3.5, 10];
const AERO_URL = 'https://aero.xyz';

type Tab = 'start' | 'positionen' | 'verlauf' | 'einstellungen';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'start', label: 'Übersicht', icon: '🏠' },
  { id: 'positionen', label: 'Positionen', icon: '💧' },
  { id: 'verlauf', label: 'Verlauf', icon: '🕘' },
  { id: 'einstellungen', label: 'Einstellungen', icon: '⚙️' },
];
/** Start of the warning before something stops an open rebalance or compound; the caller says until when. */
const OPEN_OPERATION_WARNING =
  'Gerade läuft ein Rebalance oder Compound. Er bleibt dann an dieser Stelle stehen: schon abgezogene Token liegen im Wallet,';

export interface UiHooks {
  platform: AppPlatform;
  settings: AppSettings;
  log: LogBuffer;
  saveSettings(): void;
  /** Creates the engine for a key (after the setup or at the start). */
  startEngine(privateKey: string): Engine;
  setRunning(running: boolean): void;
  /** Read all positions now: a check of the bot if it runs, otherwise reading only (skipped while one runs). */
  checkNow(): void;
  /** Applies changes of the app settings (throws ValidationError) and tells the background service. */
  updateAppSettings(patch: Record<string, unknown>): void;
  removeWallet(): Promise<void>;
}

export class AppUi {
  private engine?: Engine;
  private readonly main = h('main', { class: 'screen' });
  private readonly toastBox = h('div', { class: 'toasts', role: 'status' });
  private dialog?: HTMLElement;
  private dialogClosed?: () => void;
  private statusTimer?: ReturnType<typeof setInterval>;
  private aprTimer?: ReturnType<typeof setInterval>;
  private liveTimer?: ReturnType<typeof setInterval>;
  /** The app went to the background (Android onPause): no reading and no rendering until it is back. */
  private paused = false;
  private signature = '';
  private logShown = 40;
  private readonly openDetails = new Set<string>();
  private addValue = '';
  private addChain = CHAINS[0]!.id;
  private found?: FoundPosition[];
  private adding = false;
  /** The app's browser covers the page: dialogs wait until it is closed. */
  private browserOpen = false;
  /** "Nach Updates suchen" was tapped: its answer comes as a message. */
  private checkingUpdate = false;
  private lastUpdateMessage?: string;
  /** The new version a message was shown for while the app was open (once per version). */
  private announcedUpdate?: number;
  /** Positions opened in the browser whose settings the user has not chosen yet. */
  private readonly newPositions: string[] = [];
  private tab: Tab = 'start';
  /** Element to scroll to after the next render (a position card). */
  private scrollTarget?: string;
  /** The app asked for the notification permission once in this run. */
  private notificationsAsked = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly hooks: UiHooks,
  ) {
    append(this.root, [this.main, this.toastBox]);
    document.addEventListener('visibilitychange', () => this.onVisible());
  }

  // ---------------------------------------------------------------- setup

  showSetup(): void {
    this.stopTimers();
    this.tab = 'start';
    this.main.classList.remove('with-tabs');
    this.closeDialog(false);
    this.engine = undefined;
    this.hooks.platform.setSecure(true);
    clear(this.main);
    const keyInput = secretField(3, 'Privater Schlüssel (64 Zeichen, mit oder ohne 0x)', 'Privater Schlüssel');
    const seedInput = secretField(4, '12 oder 24 Wörter, durch Leerzeichen getrennt', 'Seed-Phrase');
    const accounts = h('div', { class: 'accounts' });
    const message = h('p', { class: 'error', role: 'alert' });
    let chosen: { address: string; privateKey: string } | undefined;
    let mode: 'key' | 'seed' = 'key';

    const keyPane = h('div', {}, keyInput);
    const seedPane = h('div', { class: 'hidden' }, seedInput, accounts);
    const tabKey = h('button', { class: 'tab active', type: 'button' }, 'Privater Schlüssel');
    const tabSeed = h('button', { class: 'tab', type: 'button' }, 'Seed-Phrase');
    const selectTab = (next: 'key' | 'seed') => {
      mode = next;
      chosen = undefined;
      message.textContent = '';
      tabKey.classList.toggle('active', next === 'key');
      tabSeed.classList.toggle('active', next === 'seed');
      keyPane.classList.toggle('hidden', next !== 'key');
      seedPane.classList.toggle('hidden', next !== 'seed');
    };
    tabKey.addEventListener('click', () => selectTab('key'));
    tabSeed.addEventListener('click', () => selectTab('seed'));

    let shown = 0;
    let mnemonic: ReturnType<typeof parseSeedPhrase> | undefined;
    const moreButton = h('button', { type: 'button', class: 'link hidden' }, 'Weitere Konten');
    const showAccounts = (more: boolean) => {
      message.textContent = '';
      let phrase: ReturnType<typeof parseSeedPhrase>;
      try {
        phrase = mnemonic ?? parseSeedPhrase(seedInput.value);
      } catch (error) {
        message.textContent = errorText(error);
        return;
      }
      mnemonic = phrase;
      if (!more) {
        clear(accounts);
        shown = 0;
        chosen = undefined;
      }
      for (const account of previewAccounts(phrase, 5, shown)) {
        const radio = h('input', { type: 'radio', name: 'konto', value: String(account.index) });
        radio.addEventListener('change', () => {
          chosen = accountFromSeed(phrase, account.index);
        });
        accounts.appendChild(
          h('label', { class: 'account' }, radio, h('span', {}, `Konto ${account.index + 1}`), h('code', {}, shortAddress(account.address))),
        );
      }
      shown += 5;
      moreButton.classList.remove('hidden');
    };
    moreButton.addEventListener('click', () => showAccounts(true));
    seedInput.addEventListener('input', () => {
      mnemonic = undefined;
      chosen = undefined;
      clear(accounts);
      moreButton.classList.add('hidden');
    });
    append(seedPane, [
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'button', class: 'secondary', onclick: () => showAccounts(false) }, 'Konten anzeigen'),
        moreButton,
      ),
    ]);

    const save = h('button', { type: 'button', class: 'primary wide' }, 'Speichern und weiter');
    save.addEventListener('click', () => {
      message.textContent = '';
      try {
        const account = mode === 'key' ? accountFromPrivateKey(keyInput.value) : chosen;
        if (!account) throw new WalletInputError('Lass dir die Konten anzeigen und wähle eins aus.');
        this.hooks.platform.vault.save(account.privateKey);
        keyInput.value = '';
        seedInput.value = '';
        mnemonic = undefined;
        chosen = undefined;
        this.showDashboard(this.hooks.startEngine(account.privateKey));
        this.toast(`Wallet ${shortAddress(account.address)} gespeichert.`);
      } catch (error) {
        message.textContent = errorText(error);
      }
    });

    append(this.main, [
      h('header', { class: 'top' }, h('h1', {}, 'Aero-Bot einrichten')),
      h(
        'section',
        { class: 'card note' },
        h(
          'p',
          {},
          'Nimm am besten ein eigenes Konto nur für den Bot: mit den Positionen, die er verwalten soll, und etwas ETH (auf Arc USDC) für Gas auf jeder Chain, auf der du Positionen hast.',
        ),
        h(
          'p',
          {},
          'Der Schlüssel bleibt verschlüsselt auf diesem Handy (Android-Keystore) und lässt sich nicht wieder anzeigen. Von einer Seed-Phrase wird nur der Schlüssel des gewählten Kontos gespeichert, nicht die Phrase. Der Bot sendet von sich aus nur Transaktionen für deine Positionen; alles, was du im Browser der App auf aero.xyz machst, bestätigst du selbst.',
        ),
      ),
      h('section', { class: 'card' }, h('div', { class: 'tabs' }, tabKey, tabSeed), keyPane, seedPane, message, save),
    ]);
  }

  // ---------------------------------------------------------------- overview

  showDashboard(engine: Engine): void {
    this.engine = engine;
    this.hooks.platform.setSecure(false);
    this.render(true);
    this.startTimers();
    void this.refreshAprAll();
    this.refreshLive(0);
  }

  /** Shows the current state (after each check, every few seconds and when the app comes to the front). */
  update(force = false): void {
    if (this.engine && !this.hidden() && !this.dialog) this.render(force);
  }

  /** The app came to the front again (Android onResume, also after a permission dialog): show and read now. */
  resumed(): void {
    this.paused = false;
    this.onVisible();
  }

  /** The app went to the background. */
  pausedByHost(): void {
    this.paused = true;
  }

  private hidden(): boolean {
    return this.paused || document.visibilityState === 'hidden' || this.hooks.platform.backgroundStatus()?.appVisible === false;
  }

  /**
   * Reads the positions again if the last reading is older than `maxAgeMs`: every few seconds while the app is on
   * the screen, at once when it comes to the front. Not while the browser covers the app (aero.xyz reads over the same
   * connection), it reads again when the browser is closed.
   */
  private refreshLive(maxAgeMs = LIVE_MS - 2000): void {
    const engine = this.engine;
    if (!engine || this.hidden() || this.browserOpen) return;
    const last = engine.lastRead;
    if (last !== undefined && Date.now() - last < maxAgeMs) return;
    this.hooks.checkNow();
  }

  private render(force = false): void {
    const engine = this.engine;
    if (!engine || isEditing(document.activeElement, this.main)) return;
    const status = engine.status();
    const background = this.hooks.platform.backgroundStatus();
    const update = this.hooks.platform.updateStatus();
    const settings = this.hooks.settings;
    const signature = JSON.stringify([
      this.tab,
      status,
      background,
      update,
      settings.running,
      settings.keepAwake,
      settings.intervalSeconds,
      this.found,
      this.logShown,
      this.hooks.log.lastId(),
      Math.floor(Date.now() / 30_000), // relative times
    ]);
    if (!force && signature === this.signature) return;
    this.signature = signature;
    const scroll = window.scrollY;
    clear(this.main);
    this.main.classList.add('with-tabs');
    let content: Child[];
    switch (this.tab) {
      case 'positionen':
        content = [
          pageHeader('Positionen'),
          status.slots.length ? readAt(status) : null,
          ...status.slots.map((slot) => this.slotCard(slot)),
          this.aeroCard(status),
          this.addCard(),
        ];
        break;
      case 'verlauf':
        content = [pageHeader('Verlauf'), this.historyCard(status), this.endedCard(status), this.logCard(status)];
        break;
      case 'einstellungen':
        content = [pageHeader('Einstellungen'), this.backgroundCard(status, false), ...this.settingsCards(status, update)];
        break;
      default:
        content = [
          this.header(status),
          update ? this.updateCard(update, status) : null,
          this.notificationCard(),
          this.backgroundCard(status, true),
          this.positionsSummary(status),
          this.recentCard(status),
          this.aeroCard(status),
          this.totalCard(status),
        ];
    }
    append(this.main, [...content, this.tabBar(status, update)]);
    const target = this.scrollTarget ? document.getElementById(this.scrollTarget) : null;
    this.scrollTarget = undefined;
    if (target) target.scrollIntoView();
    else window.scrollTo(0, scroll);
  }

  /** Switches to a tab (from its button, the overview or after a new position). */
  private showTab(tab: Tab, scrollTo?: string): void {
    const changed = tab !== this.tab;
    this.tab = tab;
    this.scrollTarget = scrollTo;
    if (changed && !scrollTo) window.scrollTo(0, 0);
    this.render(true);
    if (changed && !scrollTo) window.scrollTo(0, 0);
  }

  private tabBar(status: EngineStatus, update: UpdateStatus | undefined): HTMLElement {
    const background = this.hooks.platform.backgroundStatus();
    // a dot where something needs a look: a position with a problem, an update or a missing permission
    const attention: Record<Tab, boolean> = {
      start: Boolean(update?.available), // the update card is at the top there
      positionen: status.slots.some((slot) => slot.error || slot.ending || slot.bot?.paused),
      verlauf: false,
      einstellungen: Boolean(background && (!background.notifications || !background.batteryOptimizationOff || !background.exactAlarms)),
    };
    return h(
      'nav',
      { class: 'tabbar', role: 'tablist', 'aria-label': 'Bereiche' },
      ...TABS.map((tab) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: tab.id === this.tab ? 'active' : '',
            'aria-selected': String(tab.id === this.tab),
            onclick: () => this.showTab(tab.id),
          },
          h('span', { class: 'tab-icon' }, tab.icon),
          h('span', { class: 'tab-label' }, tab.label),
          attention[tab.id] ? h('span', { class: 'tab-dot' }) : null,
        ),
      ),
    );
  }

  /** All positions in short: tap one to see it in the tab "Positionen". */
  private positionsSummary(status: EngineStatus): HTMLElement {
    const card = h(
      'section',
      { class: 'card' },
      h(
        'div',
        { class: 'row space' },
        h('h2', {}, 'Positionen'),
        status.slots.length ? h('button', { type: 'button', class: 'link', onclick: () => this.showTab('positionen') }, 'Alle ansehen') : null,
      ),
      status.slots.length ? readAt(status) : null,
    );
    if (!status.slots.length) {
      card.appendChild(
        h(
          'p',
          { class: 'small muted' },
          'Noch keine Position. Lege eine im Browser auf aero.xyz an (unten „Öffnen“) oder füge unter „Positionen“ eine vorhandene hinzu.',
        ),
      );
      return card;
    }
    for (const slot of status.slots) {
      const view = slot.bot?.position;
      const current = view?.apr?.current;
      const apr = current?.earning === 'aero' ? current.aero : current?.earning === 'gebuehren' ? current.fees : undefined;
      const value = view?.totalValue !== undefined && view.unit ? money(view.totalValue, view.unit) : '';
      card.appendChild(
        h(
          'button',
          { type: 'button', class: 'summary-row', onclick: () => this.showTab('positionen', `slot-${slot.id}`) },
          h(
            'span',
            { class: 'summary-main' },
            h('strong', {}, view ? `${view.token0}/${view.token1} ${slot.label}` : slot.label),
            h('span', { class: 'small muted' }, `${slot.chainName} · ${MODE_LABELS[slot.settings.mode]}`),
          ),
          h(
            'span',
            { class: 'summary-side' },
            badge(slot),
            h('span', { class: 'small muted' }, [value, apr !== undefined ? `APR ${percent(apr)}` : ''].filter(Boolean).join(' · ')),
          ),
        ),
      );
    }
    return card;
  }

  /** Rebalances and compounds of all positions, also of ended ones, newest first. */
  private historyEntries(status: EngineStatus): HistoryItem[] {
    const all: HistoryItem[] = [];
    for (const slot of status.slots) {
      const view = slot.bot?.position;
      const pair = view ? `${view.token0}/${view.token1}` : undefined;
      for (const entry of slot.bot?.history ?? []) all.push({ pair, chainName: slot.chainName, entry });
    }
    for (const ended of status.ended) {
      for (const entry of ended.history) all.push({ pair: ended.pair, chainName: ended.chainName, entry, ended: true });
    }
    return all.sort((a, b) => b.entry.at - a.entry.at);
  }

  private historyLine({ pair: pairName, chainName, entry, ended }: HistoryItem): HTMLElement {
    const pair = pairName ? `${pairName} · ` : '';
    return h(
      'li',
      {},
      h('span', { class: 'when' }, dateTime(entry.at)),
      ' ',
      h('strong', {}, `${entry.kind === 'compound' ? 'Compound' : 'Rebalance'}${entry.manual ? ' (von Hand)' : ''}`),
      ` ${pair}${chainName}: `,
      entry.kind === 'compound' ? `#${entry.newTokenId}` : `#${entry.oldTokenId} → #${entry.newTokenId}`,
      entry.kind !== 'compound' && entry.priceLower !== undefined ? ` (${price(entry.priceLower)} – ${price(entry.priceUpper)})` : '',
      ended ? h('span', { class: 'muted' }, ' · beendet') : null,
    );
  }

  /** The last three on the overview. */
  private recentCard(status: EngineStatus): HTMLElement | null {
    const entries = this.historyEntries(status).slice(0, 3);
    if (!entries.length) return null;
    return h(
      'section',
      { class: 'card' },
      h(
        'div',
        { class: 'row space' },
        h('h2', {}, 'Zuletzt'),
        h('button', { type: 'button', class: 'link', onclick: () => this.showTab('verlauf') }, 'Ganzer Verlauf'),
      ),
      h('ul', { class: 'history' }, ...entries.map((item) => this.historyLine(item))),
    );
  }

  private historyCard(status: EngineStatus): HTMLElement {
    const entries = this.historyEntries(status);
    return h(
      'section',
      { class: 'card' },
      h('h2', {}, 'Rebalances und Compounds'),
      entries.length
        ? h('ul', { class: 'history' }, ...entries.slice(0, 100).map((item) => this.historyLine(item)))
        : h(
            'p',
            { class: 'small muted' },
            'Noch keine. Sobald der Bot eine Position rebalanced oder compoundet, steht es hier, und du bekommst eine Benachrichtigung aufs Handy.',
          ),
    );
  }

  /** Without notifications the user does not learn that a position was rebalanced. */
  private notificationCard(): HTMLElement | null {
    const background = this.hooks.platform.backgroundStatus();
    if (!background || background.notifications) return null;
    return h(
      'section',
      { class: 'card warn-card' },
      h('h2', {}, 'Benachrichtigungen sind aus'),
      h(
        'p',
        { class: 'small' },
        'Ohne sie erfährst du nicht, wenn der Bot rebalanced, compoundet oder ein Problem hat.',
      ),
      h('button', { type: 'button', class: 'primary', onclick: () => this.hooks.platform.requestNotifications() }, 'Benachrichtigungen erlauben'),
    );
  }

  /** Once per run, when the bot starts to act: the system question for notifications (or their settings). */
  private askNotifications(): void {
    const background = this.hooks.platform.backgroundStatus();
    if (!background || background.notifications || this.notificationsAsked) return;
    this.notificationsAsked = true;
    this.hooks.platform.requestNotifications();
  }

  /** Tab "Einstellungen": bot and Telegram, networks, app version and updates, wallet. */
  private settingsCards(status: EngineStatus, update: UpdateStatus | undefined): HTMLElement[] {
    const settings = this.hooks.settings;
    const removeWallet = h('button', { type: 'button', class: 'danger' }, 'Wallet entfernen');
    removeWallet.addEventListener('click', () => {
      const open = this.engine?.rebalanceOpen();
      this.confirm(
        'Wallet aus der App entfernen?',
        'Der Schlüssel wird von diesem Handy gelöscht und alle Positionen werden aus der App entfernt. Positionen und Guthaben auf der Chain bleiben, wie sie sind.' +
          (open ? ' Achtung: Gerade läuft ein Rebalance oder Compound. Was schon abgezogen ist, bleibt dann in der Wallet, bis du es selbst wieder einzahlst.' : ''),
        'Entfernen',
        async () => {
          try {
            await this.hooks.removeWallet();
            this.toast('Wallet entfernt.');
          } catch (error) {
            this.toast(errorText(error), true);
          }
        },
      );
    });
    const checked = update?.checkedAt ? ` · zuletzt geprüft ${dateTime(update.checkedAt)}` : '';
    return [
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Bot und Telegram'),
        h(
          'p',
          { class: 'small muted' },
          `Prüft alle ${num(settings.intervalSeconds, 0)} s, höchstens ${settings.maxRebalancesPerDay || 'beliebig viele'} Rebalances in 24 h. Telegram: ${
            settings.telegramToken && settings.telegramChatId ? 'eingerichtet' : 'aus'
          }.`,
        ),
        h('button', { type: 'button', class: 'secondary', onclick: () => this.settingsDialog() }, 'Bot und Telegram einstellen'),
      ),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Netzwerke'),
        h(
          'p',
          { class: 'small muted' },
          'RPC-URL und höchste Gasgebühr je Chain. Eine eigene RPC-URL (Alchemy, QuickNode o. ä.) ist zuverlässiger als die öffentliche.',
        ),
        h('button', { type: 'button', class: 'secondary', onclick: () => this.networksDialog() }, 'Netzwerke einstellen'),
      ),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'App'),
        h(
          'p',
          { class: 'small muted' },
          `Version ${this.hooks.platform.appVersion()}${update?.available ? ` · Version ${update.latestName ?? ''} ist da` : ''}${checked}`,
        ),
        update
          ? h(
              'div',
              { class: 'actions' },
              update.available
                ? h('button', { type: 'button', class: 'primary', onclick: () => this.showTab('start') }, 'Zum Update')
                : null,
              h(
                'button',
                {
                  type: 'button',
                  class: 'secondary',
                  disabled: update.state !== 'idle' && update.state !== 'permission',
                  onclick: () => {
                    this.checkingUpdate = true;
                    this.hooks.platform.updateCheck();
                    this.toast('Suche nach Updates …');
                  },
                },
                update.state === 'checking' ? 'Suche …' : 'Nach Updates suchen',
              ),
            )
          : null,
      ),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Wallet'),
        h(
          'button',
          {
            type: 'button',
            class: 'link break',
            title: 'Adresse kopieren',
            onclick: () => {
              this.hooks.platform.copyText(status.address);
              this.toast('Adresse kopiert.');
            },
          },
          status.address,
        ),
        h('p', { class: 'small muted' }, 'Tippen kopiert die Adresse. Der Schlüssel lässt sich nicht anzeigen.'),
        removeWallet,
      ),
    ];
  }

  private header(status: EngineStatus): HTMLElement {
    const chains = h('div', { class: 'chains' });
    for (const chain of status.chains) {
      const state = chain.connected ? 'ok' : chain.error ? 'bad' : 'idle';
      chains.appendChild(
        h(
          'span',
          { class: 'chain', title: chain.error ?? (chain.connected ? 'verbunden' : 'verbindet …') },
          h('span', { class: `dot ${state}` }),
          `${chain.name}${chain.balance === undefined ? '' : ` · ${amount(Number(chain.balance))} ${chain.gasSymbol}`}`,
        ),
      );
    }
    return h(
      'header',
      { class: 'top' },
      h('h1', {}, 'Aero-Bot'),
      h(
        'div',
        { class: 'sub' },
        h(
          'button',
          {
            class: 'link',
            type: 'button',
            title: 'Adresse kopieren',
            onclick: () => {
              this.hooks.platform.copyText(status.address);
              this.toast('Adresse kopiert.');
            },
          },
          shortAddress(status.address),
        ),
        status.chains.length ? null : h('span', { class: 'muted' }, 'noch keine Position'),
      ),
      status.chains.length ? chains : null,
      status.networkError ? h('p', { class: 'error small' }, `Netzwerk: ${status.networkError}`) : null,
    );
  }

  /** A new version of the app: what is new and one button; download, checks and installer come from Updater.java. */
  private updateCard(update: UpdateStatus, status: EngineStatus): HTMLElement | null {
    if (!update.available) return null;
    const busy = update.state === 'checking' || update.state === 'downloading' || update.state === 'installing';
    const notes = update.notes.length ? h('ul', { class: 'notes small' }, ...update.notes.map((note) => h('li', {}, note))) : null;
    let progress: HTMLElement | null = null;
    if (update.state === 'downloading') {
      const fill = h('div', { class: 'fill' });
      // CSSOM, not a style attribute: the page's CSP allows no inline styles
      fill.style.width = `${Math.max(2, Math.min(100, update.progress))}%`;
      progress = h(
        'div',
        { class: 'progress small' },
        `Lädt … ${update.progress} %${update.size ? ` von ${(update.size / 1_048_576).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB` : ''}`,
        h('div', { class: 'bar' }, fill),
      );
    } else if (update.state === 'installing') {
      progress = h('div', { class: 'progress small' }, 'Geprüft. Android fragt jetzt, ob die App aktualisiert werden soll: „Aktualisieren“ bzw. „Installieren“ tippen.');
    } else if (update.state === 'permission') {
      progress = h(
        'div',
        { class: 'progress small' },
        'Einmalig: In den Einstellungen „Apps aus dieser Quelle installieren“ für Aero-Bot erlauben und zurück in die App. Dann geht das Update von selbst weiter.',
      );
    }
    return h(
      'section',
      { class: 'card update' },
      h(
        'div',
        { class: 'row space' },
        h('h2', {}, 'Update verfügbar'),
        h(
          'button',
          { type: 'button', class: 'primary', disabled: busy, onclick: () => this.installUpdate(status) },
          'Jetzt aktualisieren',
        ),
      ),
      h('p', {}, `Version ${update.latestName ?? '?'} ist da, du hast ${update.currentName}.`),
      notes,
      progress,
      update.error ? h('p', { class: 'error small' }, update.error) : null,
      h(
        'p',
        { class: 'small muted' },
        'Die App lädt die neue Version von GitHub, prüft Prüfsumme und Signatur und übergibt sie an Android. Einstellungen, Schlüssel und Positionen bleiben; die App startet neu und der Bot läuft danach von selbst weiter.',
      ),
    );
  }

  private installUpdate(status: EngineStatus): void {
    const open = status.slots.filter((slot) => this.engine?.positionRebalanceOpen(slot.id)).map((slot) => slot.label);
    const go = () => {
      this.hooks.platform.updateInstall();
      this.update(true);
    };
    if (!open.length) {
      go();
      return;
    }
    this.confirm(
      'Gerade läuft ein Rebalance',
      `Bei ${open.join(', ')} ist ein Rebalance oder Compound noch nicht fertig. Das Update startet die App neu; der Bot macht danach an derselben Stelle weiter. Sicherer ist es, ihn erst fertig laufen zu lassen.`,
      'Trotzdem aktualisieren',
      go,
    );
  }

  /** Updater.java changed something: show it; the answer to "Nach Updates suchen" as a message. */
  updateChanged(): void {
    const update = this.hooks.platform.updateStatus();
    if (update && update.state === 'idle') {
      if (this.checkingUpdate) {
        this.checkingUpdate = false;
        if (update.error) this.toast(update.error, true);
        else if (update.available) this.toast(`Version ${update.latestName ?? ''} ist da.`);
        else if (update.message) this.toast(update.message);
      } else if (update.available && update.latestCode !== this.announcedUpdate) {
        // found by the automatic look while the app is open
        this.toast(`Update verfügbar: Version ${update.latestName ?? ''}. In der Übersicht oben „Jetzt aktualisieren“.`);
      } else if (update.message && update.message !== this.lastUpdateMessage) {
        this.toast(update.message);
      }
      if (update.available) this.announcedUpdate = update.latestCode;
      this.lastUpdateMessage = update.message;
    }
    this.update(true);
  }

  /** The way to aero.xyz: open positions there with this wallet, they come into the app by themselves. */
  private aeroCard(status: EngineStatus): HTMLElement {
    return h(
      'section',
      { class: 'card aero' },
      h(
        'div',
        { class: 'row space' },
        h('h2', {}, 'aero.xyz'),
        h('button', { type: 'button', class: 'primary', onclick: () => this.openBrowser() }, 'Öffnen'),
      ),
      h(
        'p',
        { class: 'small muted' },
        status.slots.length
          ? 'Im Browser der App bist du mit dieser Wallet angemeldet. Neue Positionen, die du dort anlegst, erscheinen hier von selbst.'
          : 'Lege deine Position im Browser der App auf aero.xyz an (Base, Ethereum, Robinhood Chain und alle anderen Aero-Chains). Du bist dort mit dieser Wallet angemeldet; die Position erscheint danach hier und du stellst ein, wie der Bot sie rebalanced.',
      ),
    );
  }

  private openBrowser(url = AERO_URL): void {
    this.browserOpen = true;
    this.hooks.platform.openBrowser(url);
  }

  /** Overview (`compact`): the switch and what is missing. Settings: permissions, keep awake, manufacturer hint. */
  private backgroundCard(status: EngineStatus, compact: boolean): HTMLElement {
    const settings = this.hooks.settings;
    const background = this.hooks.platform.backgroundStatus();
    const running = h('input', { type: 'checkbox', checked: settings.running, 'aria-label': 'Bot im Hintergrund' });
    const setRunning = (on: boolean) =>
      this.act(() => {
        this.hooks.setRunning(on);
        if (on) this.askNotifications();
        return on
          ? 'Der Bot läuft jetzt im Hintergrund, auch wenn die App geschlossen ist.'
          : 'Bot ist aus: es wird nichts mehr geprüft oder gesendet.';
      });
    running.addEventListener('change', () => {
      if (!running.checked && this.engine?.rebalanceOpen()) {
        running.checked = true; // stays on unless confirmed
        this.confirm('Bot ausschalten?', `${OPEN_OPERATION_WARNING} bis du den Bot wieder einschaltest.`, 'Trotzdem ausschalten', () =>
          setRunning(false),
        );
        return;
      }
      setRunning(running.checked);
    });
    const awake = h('input', { type: 'checkbox', checked: settings.keepAwake, 'aria-label': 'Handy wach halten' });
    awake.addEventListener('change', () => {
      this.act(() => {
        this.hooks.updateAppSettings({ keepAwake: awake.checked });
        return awake.checked ? 'Das Handy bleibt wach, solange der Bot läuft.' : 'Das Handy darf wieder schlafen.';
      });
    });
    const permissions = background
      ? [
          { label: 'Benachrichtigungen', ok: background.notifications, action: 'Erlauben', run: () => this.hooks.platform.requestNotifications() },
          {
            label: 'Akku-Optimierung aus (läuft auch im Standby)',
            ok: background.batteryOptimizationOff,
            action: 'Ausschalten',
            run: () => this.hooks.platform.requestBatteryExemption(),
          },
          { label: 'Genaue Weckzeiten', ok: background.exactAlarms, action: 'Erlauben', run: () => this.hooks.platform.requestExactAlarms() },
        ]
      : [];
    if (compact) {
      // the notifications have their own card above
      const missing = permissions.filter((entry) => !entry.ok && entry.label !== 'Benachrichtigungen');
      return h(
        'section',
        { class: 'card' },
        switchRow('Bot im Hintergrund', running),
        h(
          'p',
          { class: 'small muted' },
          settings.running
            ? `Prüft alle ${num(settings.intervalSeconds, 0)} s über WLAN oder mobile Daten, auch bei geschlossener App. Letzte Prüfung: ${time(status.lastCycleAt)}.`
            : 'Aus: es wird nichts geprüft und nichts gesendet. Die Anzeige liest nur die Daten.',
        ),
        ...missing.map((entry) => permissionRow(entry.label, entry.ok, entry.action, entry.run)),
      );
    }
    const card = h('section', { class: 'card' }, h('h2', {}, 'Hintergrund und Berechtigungen'));
    if (background) {
      append(card, permissions.map((entry) => permissionRow(entry.label, entry.ok, entry.action, entry.run)));
      card.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'small-button',
            onclick: () => {
              this.hooks.platform.notify(
                '✅ Rebalanced · Test',
                'So meldet sich die App nach einem Rebalance. Kommt diese Nachricht an, klappen die Benachrichtigungen.',
              );
              this.toast(
                this.hooks.platform.backgroundStatus()?.notifications
                  ? 'Test-Benachrichtigung gesendet. Schau in die Benachrichtigungsleiste.'
                  : 'Benachrichtigungen sind aus: zuerst „Erlauben“ tippen.',
                !this.hooks.platform.backgroundStatus()?.notifications,
              );
            },
          },
          'Test-Benachrichtigung senden',
        ),
      );
    }
    append(card, [
      switchRow('Handy wach halten', awake),
      h(
        'p',
        { class: 'small muted' },
        'Reagiert auch im Tiefschlaf sofort, braucht aber deutlich mehr Akku. Ohne: im Tiefschlaf prüft Android eventuell nur alle 10–15 Minuten.',
      ),
      this.details(
        'hersteller',
        'Hinweis für Xiaomi, Samsung, Huawei, Oppo …',
        h(
          'p',
          { class: 'small' },
          'Manche Hersteller beenden Apps im Hintergrund trotzdem. Stell dann in den App-Einstellungen unter Akku „Keine Einschränkungen“ ein und erlaube „Autostart“, falls es das gibt.',
        ),
        h('button', { type: 'button', class: 'small-button', onclick: () => this.hooks.platform.openAppSettings() }, 'App-Einstellungen öffnen'),
      ),
    ]);
    return card;
  }

  private totalCard(status: EngineStatus): HTMLElement | null {
    const total = status.total;
    if (!total) return null;
    const parts = [
      `Wert jetzt ${money(total.value)}`,
      `${total.positions} ${total.positions === 1 ? 'Position' : 'Positionen'}`,
      total.ended ? `dazu ${total.ended} beendete` : '',
    ].filter(Boolean);
    return h(
      'section',
      { class: 'card' },
      h('h2', {}, 'Gewinn/Verlust aller Positionen'),
      h('p', { class: 'small muted' }, parts.join(' · ')),
      pnlTable(total.pnl, total.unit, total.ended > 0),
      total.ended
        ? h(
            'button',
            { type: 'button', class: 'link', onclick: () => this.showTab('verlauf', 'beendet') },
            'Beendete Positionen ansehen',
          )
        : null,
      total.skipped ? h('p', { class: 'small muted' }, `${total.skipped} Position(en) ohne Dollarkurs sind nicht enthalten.`) : null,
    );
  }

  /** Positions that left the app, with their result: it stays in the total. */
  private endedCard(status: EngineStatus): HTMLElement | null {
    if (!status.ended.length) return null;
    return h(
      'section',
      { class: 'card', id: 'beendet' },
      h('h2', {}, 'Beendete Positionen'),
      h(
        'p',
        { class: 'small muted' },
        'Ihr Ergebnis zählt weiter in „Gewinn/Verlust aller Positionen“: vom ersten bis zum letzten gelesenen Wert, inkl. Gebühren und Rewards, abzüglich Gas.',
      ),
      h(
        'ul',
        { class: 'history' },
        ...status.ended.map((entry) => {
          const result = entry.result;
          const cls = result ? (result.amount > 0 ? 'good' : result.amount < 0 ? 'bad' : '') : '';
          return h(
            'li',
            {},
            h('strong', {}, `${entry.pair ? `${entry.pair} ` : ''}${entry.label}`),
            ` · ${entry.chainName}`,
            h('br'),
            result
              ? h('span', { class: cls }, `${money(result.amount, entry.unit ?? 'USD', true)} (${percent(result.percent, true)})`)
              : h('span', { class: 'muted' }, 'kein Wert aufgezeichnet'),
            result ? ` · ${dateTime(result.from)} bis ${dateTime(result.to)}` : '',
            h('br'),
            h('span', { class: 'small muted' }, `Beendet ${dateTime(entry.endedAt)}: ${entry.reason}`),
            ' ',
            h(
              'button',
              {
                type: 'button',
                class: 'link small',
                onclick: () =>
                  this.confirm(
                    'Aus der Liste löschen?',
                    `${entry.pair ? `${entry.pair} ` : ''}${entry.label} verschwindet aus dieser Liste und zählt nicht mehr im Gewinn/Verlust aller Positionen.`,
                    'Löschen',
                    () => {
                      this.engine?.removeEnded(entry.id, entry.endedAt);
                      this.update(true);
                    },
                  ),
              },
              'Löschen',
            ),
          );
        }),
      ),
    );
  }

  private slotCard(slot: SlotStatus): HTMLElement {
    const bot = slot.bot;
    const view = bot?.position;
    const title = view ? `${slot.label} · ${view.token0}/${view.token1}` : slot.label;
    const card = h(
      'section',
      { class: 'card position', id: `slot-${slot.id}` },
      h('div', { class: 'row space' }, h('h2', {}, title), badge(slot)),
      h('p', { class: 'small muted chain-name' }, slot.chainName),
    );

    const modes = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Modus' });
    for (const mode of ['aus', 'beobachten', 'automatisch'] as const) {
      modes.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: slot.settings.mode === mode ? 'active' : '',
            onclick: () => {
              if (slot.settings.mode === mode) return;
              if (slot.settings.mode === 'automatisch' && this.engine!.positionRebalanceOpen(slot.id)) {
                // only "Automatisch" finishes an open rebalance
                this.confirm(
                  `Auf „${MODE_LABELS[mode]}“ stellen?`,
                  `${OPEN_OPERATION_WARNING} bis du wieder auf „Automatisch“ stellst.`,
                  'Trotzdem umstellen',
                  () => this.setMode(slot.id, mode),
                );
              } else if (mode === 'automatisch') {
                this.confirm(
                  'Automatisch handeln?',
                  'Der Bot sendet dann selbst Transaktionen: Rebalance, wenn die Position außerhalb der Range ist, und Auto-Compound. Lass ihn vorher am besten eine Weile „Nur beobachten“.',
                  'Ja, automatisch',
                  () => this.setMode(slot.id, mode),
                );
              } else {
                this.setMode(slot.id, mode);
              }
            },
          },
          MODE_LABELS[mode],
        ),
      );
    }
    card.appendChild(modes);

    if (slot.ending) {
      card.appendChild(
        h(
          'p',
          { class: 'warning' },
          `${slot.ending.reason} Bestätigt sich das, nimmt die App sie von selbst heraus (frühestens ${time(slot.ending.removeAfter)}). ` +
            `Auf der Chain ändert das nichts.${view ? ' Die Zahlen unten sind der letzte bekannte Stand.' : ''}`,
        ),
      );
    }
    if (slot.error) card.appendChild(h('p', { class: 'error' }, slot.error));
    if (bot?.paused) card.appendChild(h('p', { class: 'error' }, `Angehalten: ${bot.paused}`));
    if (slot.lastError) card.appendChild(h('p', { class: 'warning small' }, slot.lastError));
    if (bot?.rebalance) {
      const rb = bot.rebalance;
      card.appendChild(
        h(
          'p',
          { class: 'progress' },
          `${rb.kind === 'compound' ? 'Compound' : 'Rebalance'} läuft seit ${time(rb.startedAt)}: ${rb.stepName}`,
          rb.retryAt ? ` (Pause bis ${time(rb.retryAt)})` : '',
          rb.pendingTx?.startsWith('https://') ? this.linkButton(rb.pendingTx, 'Transaktion ansehen') : null,
        ),
      );
    }

    if (view && bot) {
      append(card, [
        h(
          'div',
          { class: 'grid' },
          kv('Preis', `${price(view.price)} ${view.token1} je ${view.token0}`),
          kv('Range jetzt', `${price(view.range.priceLower)} – ${price(view.range.priceUpper)}`),
          kv('Status', view.empty ? 'leer' : view.inRange ? 'im Bereich' : 'außerhalb der Range'),
          kv('Wert', view.totalValue !== undefined && view.unit ? money(view.totalValue, view.unit) : `${amount(view.value)} ${view.token1}`),
          kv('Bestand', `${amount(view.amount0)} ${view.token0} + ${amount(view.amount1)} ${view.token1}`),
          view.staked
            ? kv('Offene Rewards', view.rewards === undefined ? '–' : `${amount(view.rewards)} ${view.rewardSymbol ?? 'AERO'}`)
            : kv('Offene Gebühren', `${amount(view.fees0)} ${view.token0} + ${amount(view.fees1)} ${view.token1}`),
          kv('Gestaked', view.staked ? 'ja (verdient AERO)' : view.hasGauge ? 'nein (verdient Gebühren)' : 'kein Gauge'),
          view.penaltyEndBlock ? kv('Mindest-Stakezeit bis', `Block ${view.penaltyEndBlock}`) : null,
        ),
        this.aprBlock(slot, view),
        this.rangeBlock(slot, view),
        this.compoundBlock(slot, bot),
        view.pnl?.length ? h('h3', {}, `Gewinn/Verlust (${view.unit === 'USD' ? 'US-Dollar' : view.unit})`) : null,
        view.pnl?.length ? pnlTable(view.pnl, view.unit) : null,
      ]);
    } else if (!slot.error && !slot.ending) {
      card.appendChild(h('p', { class: 'muted' }, 'Daten werden gelesen …'));
    }

    const actions = h('div', { class: 'actions' });
    if (slot.error || bot?.paused) {
      actions.appendChild(
        h('button', { type: 'button', class: 'primary', onclick: () => this.act(() => this.engine!.resume(slot.id), 'Fortgesetzt.') }, 'Fortsetzen'),
      );
    }
    if (view && !bot?.rebalance && !slot.ending) {
      actions.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            onclick: () => {
              if (!this.botRunning()) return;
              this.confirm(
                'Jetzt neu aufstellen?',
                slot.settings.mode === 'automatisch'
                  ? 'Der Bot zieht die Liquidität ab und legt die Position mit der eingestellten Range um den aktuellen Preis neu an, auch wenn sie gerade im Bereich ist.'
                  : 'Im Modus „Nur beobachten“ zeigt der Bot im Protokoll nur, was er tun würde.',
                'Neu aufstellen',
                () => this.act(() => this.engine!.requestRebalance(slot.id)),
              );
            },
          },
          'Jetzt neu aufstellen',
        ),
      );
    }
    actions.appendChild(h('button', { type: 'button', class: 'secondary', onclick: () => this.slotSettingsDialog(slot) }, 'Einstellungen'));
    actions.appendChild(
      h(
        'button',
        {
          type: 'button',
          class: 'danger-link',
          onclick: () => {
            const open = this.engine!.positionRebalanceOpen(slot.id);
            this.confirm(
              'Position entfernen?',
              open
                ? 'Bei dieser Position ist ein Rebalance oder Compound noch nicht fertig. Entfernst du sie jetzt, bleiben die schon abgezogenen Token im Wallet liegen und der Bot kümmert sich nicht mehr darum. Lass ihn besser erst fertig laufen.'
                : 'Der Bot verwaltet sie dann nicht mehr. Die Position selbst bleibt, wie sie ist.',
              open ? 'Trotzdem entfernen' : 'Entfernen',
              () => this.act(() => this.engine!.removePosition(slot.id, open), 'Entfernt.'),
            );
          },
        },
        'Entfernen',
      ),
    );
    card.appendChild(actions);

    if (bot?.history.length) {
      const list = h('ul', { class: 'history' });
      for (const entry of bot.history.slice(0, 10)) {
        list.appendChild(
          h(
            'li',
            {},
            `${dateTime(entry.at)} ${entry.kind === 'compound' ? 'Compound' : 'Rebalance'}${entry.manual ? ' (von Hand)' : ''}: `,
            entry.kind === 'compound' ? `#${entry.newTokenId}` : `#${entry.oldTokenId} → #${entry.newTokenId}`,
            entry.kind !== 'compound' && entry.priceLower !== undefined ? ` (${price(entry.priceLower)} – ${price(entry.priceUpper)})` : '',
          ),
        );
      }
      card.appendChild(this.details(`verlauf-${slot.id}`, 'Verlauf', list));
    }
    return card;
  }

  private aprBlock(slot: SlotStatus, view: PositionView): HTMLElement {
    const apr = view.apr;
    const refresh = h('button', { type: 'button', class: 'icon', title: 'APR neu lesen', 'aria-label': 'APR neu lesen' }, '↻');
    refresh.addEventListener('click', async () => {
      refresh.disabled = true;
      refresh.classList.add('spin');
      try {
        await this.engine!.refreshApr(slot.id);
      } catch (error) {
        this.toast(errorText(error), true);
      }
      this.render(true);
    });
    if (!apr) {
      return h('div', { class: 'block apr' }, h('div', { class: 'row space' }, h('h3', {}, 'APR'), refresh), h('p', { class: 'muted' }, 'Wird gelesen …'));
    }
    const cell = (label: string, value: number | undefined, active: boolean) =>
      h(
        'div',
        { class: `apr-cell${active ? ' active' : ''}` },
        h('span', { class: 'label' }, label),
        h('strong', {}, value === undefined ? '–' : percent(value)),
        active ? h('span', { class: 'label' }, 'verdient gerade') : null,
      );
    const current = apr.current;
    return h(
      'div',
      { class: 'block apr' },
      h('div', { class: 'row space' }, h('h3', {}, 'APR live'), h('span', { class: 'small muted row' }, `Stand ${clock(apr.updatedAt)}`, refresh)),
      h(
        'div',
        { class: 'apr-cells' },
        cell(`${apr.rewardSymbol}-Rewards (gestaked)`, current.aero, current.earning === 'aero'),
        cell('Gebühren (ungestaked)', current.fees, current.earning === 'gebuehren'),
      ),
      h(
        'p',
        { class: 'small muted' },
        current.earning === 'nichts'
          ? 'Die Position verdient gerade nichts (außerhalb der Range oder leer).'
          : `Verdient gerade ${current.earning === 'aero' ? `${apr.rewardSymbol}-Rewards` : 'Handelsgebühren'}${
              current.perDayUsd !== undefined ? `, etwa ${money(current.perDayUsd)} pro Tag` : ''
            }.${apr.windowHours ? ` Gemessen über die letzten ${num(apr.windowHours, 1)} h.` : ''}`,
      ),
      ...apr.notes.map((note) => h('p', { class: 'small muted' }, note)),
    );
  }

  private rangeBlock(slot: SlotStatus, view: PositionView): HTMLElement {
    const range = slot.settings.range;
    const text =
      range.art === 'manuell'
        ? `manuell: −${num(range.unten)} % / +${num(range.oben)} % um den Preis`
        : `wie beim Start: ±${num(view.start?.percent ?? view.next.below)} % um den Preis`;
    return h(
      'div',
      { class: 'block' },
      h(
        'div',
        { class: 'row space' },
        h('h3', {}, 'Range beim Rebalance'),
        h('button', { type: 'button', class: 'small-button', onclick: () => this.rangeDialog(slot) }, 'Range & APR'),
      ),
      h('p', {}, text),
      h('p', { class: 'small muted' }, `Neue Range beim aktuellen Preis: ${price(view.next.priceLower)} – ${price(view.next.priceUpper)} ${view.token1}`),
    );
  }

  private compoundBlock(slot: SlotStatus, bot: BotStatus): HTMLElement {
    const compound = bot.compound;
    const next = compound.next && compound.next > Date.now() ? relative(compound.next) : 'fällig';
    const text =
      compound.hours > 0
        ? `spätestens alle ${compound.hours} h · letzter ${compound.last ? relative(compound.last) : '–'} · nächster ${next}`
        : 'aus';
    return h(
      'div',
      { class: 'block' },
      h(
        'div',
        { class: 'row space' },
        h('h3', {}, 'Auto-Compound'),
        bot.rebalance
          ? null
          : h(
              'button',
              {
                type: 'button',
                class: 'small-button',
                onclick: () => {
                  if (this.botRunning()) this.act(() => this.engine!.requestCompound(slot.id));
                },
              },
              'Jetzt compounden',
            ),
      ),
      h('p', {}, text),
      bot.gasEth ? h('p', { class: 'small muted' }, `Gas bisher: ${amount(bot.gasEth)} ${chainInfo(slot.chainId)?.gasSymbol ?? 'ETH'}`) : null,
    );
  }

  private addCard(): HTMLElement {
    const input = h('input', {
      type: 'text',
      inputmode: 'numeric',
      placeholder: 'Nummer, z. B. 12345',
      autocomplete: 'off',
      value: this.addValue,
      'aria-label': 'Positionsnummer',
    });
    input.addEventListener('input', () => {
      this.addValue = input.value;
    });
    const chain = h(
      'select',
      { 'aria-label': 'Netzwerk der Position' },
      ...knownChainIds(this.hooks.settings).map((id) => h('option', { value: id, selected: id === this.addChain }, chainLabel(id))),
    );
    chain.addEventListener('change', () => {
      this.addChain = chain.value;
    });
    const card = h(
      'section',
      { class: 'card' },
      h('h2', {}, 'Vorhandene Position hinzufügen'),
      h(
        'p',
        { class: 'small muted' },
        'Für Positionen, die du nicht im Browser der App angelegt hast. Die Nummer steht auf aero.xyz bei der Position. Gestakte Positionen findet die Suche nicht, die gehen nur mit Nummer.',
      ),
      h('label', { class: 'field' }, 'Netzwerk', chain),
      h('div', { class: 'row' }, input, h('button', { type: 'button', class: 'primary', onclick: () => void this.add(chain.value, input.value) }, 'Hinzufügen')),
      h('button', { type: 'button', class: 'link', onclick: () => void this.search() }, 'Ungestakte Positionen der Wallet auf allen Chains suchen'),
    );
    if (this.found?.length) {
      const list = h('div', { class: 'found' });
      for (const entry of this.found) {
        list.appendChild(
          h(
            'button',
            { type: 'button', class: 'secondary', onclick: () => void this.add(entry.chainId, entry.id) },
            `${entry.chainName} #${entry.id} ${entry.pair} ${entry.inRange ? '(im Bereich)' : '(außerhalb)'}`,
          ),
        );
      }
      card.appendChild(list);
    }
    return card;
  }

  private async add(chainId: string, id: string): Promise<void> {
    if (this.adding || !this.engine) return;
    this.adding = true;
    this.toast('Position wird geladen …');
    try {
      const slot = await this.engine.addPosition(chainId, id);
      this.addValue = '';
      this.found = this.found?.filter((entry) => entry.id !== id || entry.chainId !== chainId);
      this.toast('Position hinzugefügt.');
      void this.refreshAprAll();
      this.newPosition(slot.id);
    } catch (error) {
      this.toast(errorText(error), true);
    } finally {
      this.adding = false;
      this.render(true);
    }
  }

  private async search(): Promise<void> {
    if (!this.engine) return;
    this.toast('Suche Positionen der Wallet auf allen Chains …');
    try {
      const { found, failed } = await this.engine.findPositions();
      this.found = found;
      if (failed.length) this.toast(`Nicht erreichbar: ${failed.join(', ')}.`, true);
      else if (!found.length) this.toast('Keine weiteren ungestakten Positionen gefunden.');
    } catch (error) {
      this.toast(errorText(error), true);
    }
    this.render(true);
  }

  // ---------------------------------------------------------------- new positions

  /** A position came into the app: ask how the bot should manage it (once the browser is closed). */
  newPosition(slotId: string): void {
    if (!this.newPositions.includes(slotId)) this.newPositions.push(slotId);
    this.showNextNewPosition();
  }

  /** Back from the browser to the app. */
  browserClosed(): void {
    this.browserOpen = false;
    this.update(true);
    this.refreshLive(5000);
    this.showNextNewPosition();
  }

  private showNextNewPosition(): void {
    if (this.browserOpen || this.dialog || !this.engine) return;
    for (;;) {
      const id = this.newPositions.shift();
      if (!id) return;
      const slot = this.engine.status().slots.find((entry) => entry.id === id);
      if (slot) {
        this.newPositionDialog(slot);
        return;
      }
    }
  }

  private newPositionDialog(slot: SlotStatus): void {
    const engine = this.engine!;
    const view = slot.bot?.position;
    const auto = h('input', { type: 'radio', name: 'modus', checked: true });
    const watch = h('input', { type: 'radio', name: 'modus' });
    const startRadio = h('input', { type: 'radio', name: 'range', checked: true });
    const manualRadio = h('input', { type: 'radio', name: 'range' });
    const below = h('input', { type: 'text', inputmode: 'decimal', value: '', 'aria-label': 'Abstand nach unten in Prozent' });
    const above = h('input', { type: 'text', inputmode: 'decimal', value: '', 'aria-label': 'Abstand nach oben in Prozent' });
    const manualFields = h('div', { class: 'row' }, h('label', { class: 'field' }, 'unten −%', below), h('label', { class: 'field' }, 'oben +%', above));
    const syncFields = () => manualFields.classList.toggle('disabled', !manualRadio.checked);
    for (const input of [startRadio, manualRadio]) input.addEventListener('change', syncFields);
    for (const input of [below, above]) {
      input.addEventListener('input', () => {
        manualRadio.checked = true;
        syncFields();
      });
    }
    syncFields();
    const chips = h(
      'div',
      { class: 'chips' },
      ...RANGE_CHIPS.map((p) =>
        h(
          'button',
          {
            type: 'button',
            class: 'chip',
            onclick: () => {
              manualRadio.checked = true;
              below.value = numInput(p);
              above.value = numInput(p);
              syncFields();
            },
          },
          `±${num(p)} %`,
        ),
      ),
    );
    const stake = h(
      'select',
      { 'aria-label': 'Erträge' },
      h('option', { value: 'auto', selected: true }, 'wie jetzt (gestaked bleibt gestaked)'),
      h('option', { value: 'ja' }, `${view?.rewardSymbol ?? 'AERO'}-Rewards (staken)`),
      h('option', { value: 'nein' }, 'Handelsgebühren (nicht staken)'),
    );
    const compound = h(
      'select',
      { 'aria-label': 'Auto-Compound' },
      ...COMPOUND_CHOICES.map((hours) => h('option', { value: String(hours), selected: hours === 24 }, hours === 0 ? 'aus' : `spätestens alle ${hours} h`)),
    );
    const message = h('p', { class: 'error' });
    const start = view?.start;
    const pair = view ? ` · ${view.token0}/${view.token1}` : '';
    this.openDialog(
      `Neue Position ${slot.label}${pair}`,
      [
        h('p', { class: 'small muted' }, `${slot.chainName}. Wie soll der Bot sie verwalten?`),
        h('h3', {}, 'Modus'),
        h('label', { class: 'option' }, auto, h('span', {}, 'Automatisch: der Bot rebalanced und compoundet selbst')),
        h('label', { class: 'option' }, watch, h('span', {}, 'Nur beobachten: zeigt im Protokoll, was er tun würde')),
        h('h3', {}, 'Range beim Rebalance'),
        h('label', { class: 'option' }, startRadio, h('span', {}, `Wie jetzt: ${start ? `±${num(start.percent)} %` : 'gleiche Breite wie die Position'}`)),
        h('label', { class: 'option' }, manualRadio, h('span', {}, 'Andere Breite um den Preis')),
        manualFields,
        chips,
        h('label', { class: 'field' }, 'Erträge', stake),
        h('label', { class: 'field' }, 'Auto-Compound (Erträge wieder einzahlen)', compound),
        h(
          'p',
          { class: 'small muted' },
          'Läuft die Position aus der Range, zieht der Bot die Liquidität ab, tauscht passend und legt sie mit dieser Breite um den aktuellen Preis neu an. Alles lässt sich später unter „Range & APR“ und „Einstellungen“ ändern.',
        ),
        message,
      ],
      'Übernehmen',
      () => {
        try {
          let range: RangeSetting = { art: 'start' };
          if (manualRadio.checked) {
            const b = parseNumber(below.value);
            const a = parseNumber(above.value);
            if (!(b > 0 && b < 90 && a > 0 && a <= 1000)) throw new ValidationError('Trag unten und oben den Abstand vom Preis in % ein, z. B. 1,5 und 1,5.');
            range = { art: 'manuell', unten: b, oben: a };
          }
          const mode = auto.checked ? 'automatisch' : 'beobachten';
          engine.updatePosition(slot.id, { range, stake: stake.value, compoundHours: Number(compound.value), mode });
          this.tab = 'positionen';
          this.scrollTarget = `slot-${slot.id}`;
          if (mode === 'automatisch') this.askNotifications();
          if (mode === 'automatisch' && !this.hooks.settings.running) {
            this.hooks.setRunning(true);
            this.toast('Gespeichert. Der Bot läuft jetzt im Hintergrund und kümmert sich um die Position.');
          } else {
            this.toast(mode === 'automatisch' ? 'Gespeichert. Der Bot kümmert sich jetzt um die Position.' : 'Gespeichert. Der Bot beobachtet die Position.');
          }
          return true;
        } catch (error) {
          message.textContent = errorText(error);
          return false;
        }
      },
      () => setTimeout(() => this.showNextNewPosition(), 0),
    );
  }

  private logCard(status: EngineStatus): HTMLElement {
    const several = status.chains.length > 1;
    const labels = new Map(status.slots.map((slot) => [slot.id, several ? `${slot.label} (${slot.chainName})` : slot.label]));
    // entries of positions that are no longer in the app keep the name they had when written
    const entries = this.hooks.log.since(0).slice(-this.logShown).reverse();
    return h(
      'section',
      { class: 'card' },
      h('h2', {}, 'Protokoll'),
      h('p', { class: 'small muted' }, 'Jeder Schritt des Bots und des Browsers, das Neueste oben.'),
      h('ul', { class: 'log' }, ...entries.map((entry) => logLine(entry, labels))),
      h(
        'button',
        {
          type: 'button',
          class: 'link',
          onclick: () => {
            this.logShown += 100;
            this.render(true);
          },
        },
        'Ältere Einträge',
      ),
    );
  }

  // ---------------------------------------------------------------- dialogs

  private rangeDialog(slot: SlotStatus): void {
    const engine = this.engine!;
    const current = slot.settings.range;
    const below = h('input', {
      type: 'text',
      inputmode: 'decimal',
      value: current.art === 'manuell' ? numInput(current.unten, 4) : '',
      'aria-label': 'Abstand nach unten in Prozent',
    });
    const above = h('input', {
      type: 'text',
      inputmode: 'decimal',
      value: current.art === 'manuell' ? numInput(current.oben, 4) : '',
      'aria-label': 'Abstand nach oben in Prozent',
    });
    const startRadio = h('input', { type: 'radio', name: 'range', checked: current.art === 'start' });
    const manualRadio = h('input', { type: 'radio', name: 'range', checked: current.art === 'manuell' });
    const manualFields = h('div', { class: 'row' }, h('label', { class: 'field' }, 'unten −%', below), h('label', { class: 'field' }, 'oben +%', above));
    const stake = h(
      'select',
      { 'aria-label': 'Erträge' },
      h('option', { value: 'auto', selected: slot.settings.stake === 'auto' }, 'wie bisher (gestaked bleibt gestaked)'),
      h('option', { value: 'ja', selected: slot.settings.stake === 'ja' }, 'AERO-Rewards (staken)'),
      h('option', { value: 'nein', selected: slot.settings.stake === 'nein' }, 'Handelsgebühren (nicht staken)'),
    );
    const table = h('div', { class: 'apr-table' }, h('p', { class: 'muted' }, 'APR wird gelesen …'));
    const stamp = h('span', { class: 'small muted' });
    const message = h('p', { class: 'error' });

    const readManual = (): { below: number; above: number } | undefined => {
      const b = parseNumber(below.value);
      const a = parseNumber(above.value);
      return b > 0 && b < 100 && a > 0 && a <= 1000 ? { below: b, above: a } : undefined;
    };
    const choice = (): RangeSetting => {
      if (startRadio.checked) return { art: 'start' };
      const manual = readManual();
      if (!manual) throw new ValidationError('Trag unten und oben den Abstand vom Preis in % ein, z. B. 0,5 und 0,5.');
      return { art: 'manuell', unten: manual.below, oben: manual.above };
    };
    const syncFields = () => manualFields.classList.toggle('disabled', !manualRadio.checked);

    const rows: { range: AprRange; row: HTMLElement }[] = [];
    const highlight = () => {
      const manual = readManual();
      for (const { range, row } of rows) {
        const selected =
          range.source === 'start'
            ? startRadio.checked
            : manualRadio.checked && manual !== undefined && near(range.below, manual.below) && near(range.above, manual.above);
        row.classList.toggle('selected', selected);
      }
    };
    const pick = (range: AprRange) => {
      if (range.source === 'start') {
        startRadio.checked = true;
      } else {
        manualRadio.checked = true;
        below.value = numInput(range.below, 4);
        above.value = numInput(range.above, 4);
      }
      syncFields();
      highlight();
    };
    const renderTable = (apr: AprView | undefined) => {
      clear(table);
      rows.length = 0;
      if (!apr) {
        table.appendChild(h('p', { class: 'muted' }, 'Keine Daten (Netzwerk?).'));
        stamp.textContent = '';
        return;
      }
      stamp.textContent = `Stand ${clock(apr.updatedAt)}`;
      table.appendChild(
        h('div', { class: 'apr-row head' }, h('span', {}, 'Range'), h('span', {}, `${apr.rewardSymbol}-APR`), h('span', {}, 'Gebühren-APR')),
      );
      for (const range of apr.ranges) {
        const label = near(range.below, range.above) ? `±${num(range.below)} %` : `−${num(range.below)} / +${num(range.above)} %`;
        const tag = { start: 'Start', manuell: 'eingestellt', eingabe: 'Eingabe', vorschlag: '' }[range.source];
        const row = h(
          'button',
          { type: 'button', class: 'apr-row', onclick: () => pick(range) },
          h('span', {}, h('strong', {}, label), tag ? h('em', {}, ` ${tag}`) : null, h('small', {}, `${price(range.priceLower)} – ${price(range.priceUpper)}`)),
          h('span', {}, percent(range.aero)),
          h('span', {}, percent(range.fees)),
        );
        rows.push({ range, row });
        table.appendChild(row);
      }
      highlight();
      table.appendChild(
        h(
          'p',
          { class: 'small muted' },
          `Schätzung für ${money(apr.referenceUsd)} Einsatz mit der Liquidität und den Kursen von jetzt, solange der Preis in der Range bleibt. ${apr.rewardSymbol}-Rewards gibt es nur gestaked, Gebühren nur ungestaked. Je enger die Range, desto höher die APR, aber desto öfter wird rebalanced.`,
        ),
      );
      for (const note of apr.notes) table.appendChild(h('p', { class: 'small muted' }, note));
    };

    let loading = false;
    let again = false;
    let closed = false;
    const loadApr = async () => {
      if (closed) return;
      if (loading) {
        // the input changed during a read: read again with it afterwards
        again = true;
        return;
      }
      loading = true;
      stamp.textContent = 'liest …';
      try {
        const manual = readManual();
        renderTable(await engine.refreshApr(slot.id, manualRadio.checked && manual ? [manual] : []));
        message.textContent = '';
      } catch (error) {
        message.textContent = errorText(error);
        stamp.textContent = '';
      } finally {
        loading = false;
      }
      if (again) {
        again = false;
        void loadApr();
      }
    };
    for (const input of [startRadio, manualRadio]) {
      input.addEventListener('change', () => {
        syncFields();
        highlight();
        if (manualRadio.checked && readManual()) void loadApr();
      });
    }
    for (const input of [below, above]) {
      input.addEventListener('change', () => {
        manualRadio.checked = true;
        syncFields();
        void loadApr();
      });
    }
    syncFields();
    const chips = h(
      'div',
      { class: 'chips' },
      ...RANGE_CHIPS.map((p) =>
        h(
          'button',
          {
            type: 'button',
            class: 'chip',
            onclick: () => {
              manualRadio.checked = true;
              below.value = numInput(p);
              above.value = numInput(p);
              syncFields();
              void loadApr();
            },
          },
          `±${num(p)} %`,
        ),
      ),
    );
    const timer = setInterval(() => {
      if (!loading && !this.hidden()) void loadApr();
    }, DIALOG_APR_MS);
    const start = slot.bot?.position?.start;
    this.openDialog(
      `Range & APR · ${slot.label}`,
      [
        h('label', { class: 'option' }, startRadio, h('span', {}, `Wie beim Start: ${start ? `±${num(start.percent)} %` : 'Breite der ersten Position'}`)),
        h('label', { class: 'option' }, manualRadio, h('span', {}, 'Manuell')),
        manualFields,
        chips,
        h(
          'div',
          { class: 'row space' },
          h('h3', {}, 'APR je Range'),
          h('span', { class: 'row' }, stamp, h('button', { type: 'button', class: 'icon', 'aria-label': 'APR neu lesen', onclick: () => void loadApr() }, '↻')),
        ),
        table,
        h('label', { class: 'field' }, 'Erträge (gilt ab dem nächsten Rebalance oder Compound)', stake),
        h(
          'p',
          { class: 'small muted' },
          'Die Range gilt ab dem nächsten Rebalance. Die laufende Position bleibt, wie sie ist (außer du stellst sie mit „Jetzt neu aufstellen“ sofort neu auf).',
        ),
        message,
      ],
      'Speichern',
      () => {
        try {
          engine.updatePosition(slot.id, { range: choice(), stake: stake.value });
          this.toast('Gespeichert. Gilt ab dem nächsten Rebalance.');
          return true;
        } catch (error) {
          message.textContent = errorText(error);
          return false;
        }
      },
      () => {
        closed = true;
        clearInterval(timer);
      },
    );
    void loadApr();
  }

  private slotSettingsDialog(slot: SlotStatus): void {
    const s = slot.settings;
    const compound = h(
      'select',
      { 'aria-label': 'Auto-Compound' },
      ...COMPOUND_CHOICES.map((hours) => h('option', { value: String(hours), selected: s.compoundHours === hours }, hours === 0 ? 'aus' : `spätestens alle ${hours} h`)),
    );
    if (!COMPOUND_CHOICES.includes(s.compoundHours)) {
      compound.appendChild(h('option', { value: String(s.compoundHours), selected: true }, `spätestens alle ${s.compoundHours} h`));
    }
    const wait = h('input', { type: 'number', min: '0', max: '86400', value: String(s.waitSeconds), inputmode: 'numeric' });
    const slippage = h('input', { type: 'text', inputmode: 'decimal', value: numInput(s.slippagePercent, 2) });
    const message = h('p', { class: 'error' });
    this.openDialog(
      `Einstellungen · ${slot.label}`,
      [
        h('label', { class: 'field' }, 'Auto-Compound (Gebühren bzw. AERO wieder einzahlen)', compound),
        h(
          'p',
          { class: 'small muted' },
          'Nach der eingestellten Zeit zahlt der Bot die Erträge wieder ein, sobald sie mindestens doppelt so viel wert sind wie das Gas. „Jetzt compounden“ ignoriert diese Grenze.',
        ),
        h('label', { class: 'field' }, 'Wartezeit außerhalb der Range vor dem Rebalance (Sekunden)', wait),
        h(
          'p',
          { class: 'small muted' },
          'So lange muss der Preis ohne Unterbrechung außerhalb der Range liegen. Kommt er vorher zurück, beginnt die Zeit neu. Standard: 60 s.',
        ),
        h('label', { class: 'field' }, 'Slippage (%)', slippage),
        message,
      ],
      'Speichern',
      () => {
        try {
          this.engine!.updatePosition(slot.id, {
            compoundHours: Number(compound.value),
            waitSeconds: wait.value,
            slippagePercent: slippage.value,
          });
          this.toast('Gespeichert.');
          return true;
        } catch (error) {
          message.textContent = errorText(error);
          return false;
        }
      },
    );
  }

  private settingsDialog(): void {
    const settings = this.hooks.settings;
    const interval = h('input', { type: 'number', min: '30', max: '3600', value: String(settings.intervalSeconds), inputmode: 'numeric' });
    const perDay = h('input', { type: 'number', min: '0', max: '1000', value: String(settings.maxRebalancesPerDay), inputmode: 'numeric' });
    const token = h('input', {
      type: 'password',
      placeholder: settings.telegramToken ? 'gespeichert (leer lassen = behalten)' : 'optional',
      autocomplete: 'off',
    });
    const chat = h('input', { type: 'text', value: settings.telegramChatId ?? '', placeholder: 'optional', autocomplete: 'off' });
    const message = h('p', { class: 'error' });
    const apply = () => {
      const values: Record<string, unknown> = {
        intervalSeconds: interval.value,
        maxRebalancesPerDay: perDay.value,
        telegramChatId: chat.value,
      };
      if (token.value.trim()) values.telegramToken = token.value;
      this.hooks.updateAppSettings(values);
    };
    const test = h('button', { type: 'button', class: 'secondary' }, 'Speichern und Telegram testen');
    test.addEventListener('click', async () => {
      message.textContent = '';
      try {
        apply();
        const sent = await this.engine!.testTelegram();
        this.toast(sent ? 'Telegram-Testnachricht gesendet.' : 'Telegram hat nicht geklappt, siehe Protokoll.', !sent);
      } catch (error) {
        message.textContent = errorText(error);
      }
    });
    this.openDialog(
      'Bot und Telegram',
      [
        h('label', { class: 'field' }, 'Prüfintervall in Sekunden (30 bis 3600)', interval),
        h('label', { class: 'field' }, 'Höchstens Rebalances in 24 h (0 = kein Limit)', perDay),
        h('label', { class: 'field' }, 'Telegram-Bot-Token (optional)', token),
        h('label', { class: 'field' }, 'Telegram-Chat-ID (optional)', chat),
        h('div', { class: 'actions' }, test),
        message,
      ],
      'Speichern',
      () => {
        try {
          apply();
          this.toast('Gespeichert.');
          return true;
        } catch (error) {
          message.textContent = errorText(error);
          return false;
        }
      },
    );
  }

  private networksDialog(): void {
    const settings = this.hooks.settings;
    const rows: { id: string; rpc: HTMLInputElement; gas: HTMLInputElement }[] = [];
    const content: HTMLElement[] = [
      h('p', { class: 'small muted' }, 'Leer lassen für die Voreinstellung. Höchste Base-Fee: 0 = keine Grenze.'),
    ];
    for (const id of knownChainIds(settings)) {
      const info = chainInfo(id);
      const own = settings.chains[id];
      const rpc = h('input', { type: 'url', value: own?.rpcUrl ?? '', placeholder: info?.rpcUrl ?? 'https://…', autocomplete: 'off', 'aria-label': `RPC-URL ${chainLabel(id)}` });
      const gas = h('input', {
        type: 'text',
        inputmode: 'decimal',
        value: own?.maxGasGwei === undefined ? '' : numInput(own.maxGasGwei, 4),
        placeholder: numInput(maxGasOf({ ...settings, chains: {} }, id), 4),
        'aria-label': `Höchste Base-Fee ${chainLabel(id)} in gwei`,
      });
      rows.push({ id, rpc, gas });
      content.push(
        h(
          'div',
          { class: 'network' },
          h('h3', {}, chainLabel(id)),
          h('label', { class: 'field' }, 'RPC-URL', rpc),
          h('label', { class: 'field' }, 'Höchste Base-Fee (gwei)', gas),
        ),
      );
    }
    const message = h('p', { class: 'error' });
    content.push(message);
    this.openDialog('Netzwerke', content, 'Speichern', () => {
      try {
        for (const row of rows) {
          const own = settings.chains[row.id];
          const rpcChanged = row.rpc.value.trim() !== (own?.rpcUrl ?? '');
          const gasChanged = row.gas.value.trim() !== (own?.maxGasGwei === undefined ? '' : numInput(own.maxGasGwei, 4));
          if (!rpcChanged && !gasChanged) continue;
          const patch: Record<string, unknown> = {};
          if (rpcChanged) patch.rpcUrl = row.rpc.value;
          if (gasChanged) patch.maxGasGwei = row.gas.value;
          try {
            this.engine!.updateChainSettings(row.id, patch);
          } catch (error) {
            throw new ValidationError(`${chainLabel(row.id)}: ${errorText(error)}`);
          }
        }
        this.toast('Gespeichert.');
        return true;
      } catch (error) {
        message.textContent = errorText(error);
        return false;
      }
    });
  }

  private confirm(title: string, text: string, action: string, onConfirm: () => void | Promise<void>): void {
    this.openDialog(title, [h('p', {}, text)], action, () => {
      void onConfirm();
      return true;
    });
  }

  private openDialog(title: string, content: Child[], action: string, onAction: () => boolean, onClose?: () => void): void {
    this.closeDialog(false);
    const box = h(
      'div',
      { class: 'overlay' },
      h(
        'div',
        { class: 'dialog', role: 'dialog', 'aria-label': title },
        h('h2', {}, title),
        ...content,
        h(
          'div',
          { class: 'actions end' },
          h('button', { type: 'button', class: 'secondary', onclick: () => this.closeDialog(true) }, 'Abbrechen'),
          h(
            'button',
            {
              type: 'button',
              class: 'primary',
              onclick: () => {
                // the action may have opened the next dialog already
                if (onAction() && this.dialog === box) this.closeDialog(true);
              },
            },
            action,
          ),
        ),
      ),
    );
    this.dialog = box;
    this.dialogClosed = onClose;
    this.root.appendChild(box);
    document.body.classList.add('modal');
  }

  private closeDialog(render: boolean): void {
    const closed = this.dialogClosed;
    this.dialogClosed = undefined;
    closed?.();
    this.dialog?.remove();
    this.dialog = undefined;
    document.body.classList.remove('modal');
    if (render) this.render(true);
  }

  /** Back button of the phone: closes an open dialog. True if there was one. */
  back(): boolean {
    if (this.dialog) {
      this.closeDialog(true);
      return true;
    }
    if (this.engine && this.tab !== 'start') {
      this.showTab('start');
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- helpers

  private setMode(id: string, mode: string): void {
    this.act(() => {
      this.engine!.updatePosition(id, { mode });
      if (mode === 'automatisch') this.askNotifications();
      if (mode === 'automatisch' && !this.hooks.settings.running) return 'Modus gespeichert. Schalte unter „Übersicht“ noch „Bot im Hintergrund“ ein.';
      return 'Modus gespeichert.';
    });
  }

  /** Actions that send transactions need the running bot. */
  private botRunning(): boolean {
    if (this.hooks.settings.running) return true;
    this.toast('Schalte zuerst unter „Übersicht“ „Bot im Hintergrund“ ein.', true);
    return false;
  }

  private act(action: () => unknown, success?: string): void {
    try {
      const result = action();
      const text = typeof result === 'string' ? result : success;
      if (text) this.toast(text);
    } catch (error) {
      this.toast(errorText(error), true);
    }
    this.render(true);
  }

  private details(key: string, summary: string, ...content: Child[]): HTMLDetailsElement {
    const element = h('details', {}, h('summary', {}, summary), ...content);
    element.open = this.openDetails.has(key);
    element.addEventListener('toggle', () => {
      if (element.open) this.openDetails.add(key);
      else this.openDetails.delete(key);
    });
    return element;
  }

  private linkButton(url: string, text: string): HTMLElement {
    return h('button', { type: 'button', class: 'link', onclick: () => this.hooks.platform.openUrl(url) }, ` ${text}`);
  }

  toast(text: string, error = false): void {
    const item = h('div', { class: `toast${error ? ' bad' : ''}` }, text);
    this.toastBox.appendChild(item);
    // at most two at a time, so they never pile up over a dialog
    while (this.toastBox.children.length > 2) this.toastBox.firstElementChild!.remove();
    setTimeout(() => item.remove(), error ? 7000 : 3500);
  }

  private async refreshAprAll(): Promise<void> {
    const engine = this.engine;
    if (!engine || this.hidden()) return;
    for (const slot of engine.status().slots) {
      const apr = slot.bot?.position?.apr;
      if (slot.error || (apr && Date.now() - apr.updatedAt < APR_FRESH_MS)) continue;
      try {
        await engine.refreshApr(slot.id);
      } catch {
        // the next check shows the problem
      }
    }
    this.update();
  }

  private startTimers(): void {
    this.stopTimers();
    this.statusTimer = setInterval(() => this.update(), STATUS_MS);
    this.aprTimer = setInterval(() => void this.refreshAprAll(), APR_MS);
    this.liveTimer = setInterval(() => this.refreshLive(), LIVE_MS);
  }

  private stopTimers(): void {
    clearInterval(this.statusTimer);
    clearInterval(this.aprTimer);
    clearInterval(this.liveTimer);
  }

  private onVisible(): void {
    if (this.hidden() || !this.engine) return;
    this.update(true);
    this.refreshLive(5000);
    void this.refreshAprAll();
  }
}

function secretField(rows: number, placeholder: string, label: string): HTMLTextAreaElement {
  const field = h('textarea', { rows, placeholder, autocomplete: 'off', spellcheck: false, 'aria-label': label, class: 'secret' });
  // no capital letters, corrections or learned words from the keyboard
  field.setAttribute('autocapitalize', 'off');
  field.setAttribute('autocorrect', 'off');
  return field;
}

function switchRow(label: string, input: HTMLInputElement): HTMLElement {
  return h('label', { class: 'switch' }, h('span', { class: 'big' }, label), input, h('span', { class: 'slider' }));
}

function permissionRow(label: string, ok: boolean, action: string, onClick: () => void): HTMLElement {
  return h(
    'div',
    { class: 'perm' },
    h('span', { class: ok ? 'good' : 'bad' }, ok ? '✓' : '!'),
    h('span', {}, label),
    ok ? null : h('button', { type: 'button', class: 'small-button', onclick: onClick }, action),
  );
}

function pageHeader(title: string): HTMLElement {
  return h('header', { class: 'top' }, h('h1', {}, title));
}

function badge(slot: SlotStatus): HTMLElement {
  const bot = slot.bot;
  const view = bot?.position;
  if (slot.ending) return h('span', { class: 'badge warn' }, 'Nicht mehr da');
  if (slot.error || bot?.paused) return h('span', { class: 'badge bad' }, 'Angehalten');
  if (bot?.rebalance) return h('span', { class: 'badge busy' }, bot.rebalance.kind === 'compound' ? 'Compound läuft' : 'Rebalance läuft');
  if (!view) return h('span', { class: 'badge' }, '…');
  if (view.empty) return h('span', { class: 'badge bad' }, 'Leer');
  return view.inRange ? h('span', { class: 'badge ok' }, 'Im Bereich') : h('span', { class: 'badge warn' }, 'Außerhalb');
}

/** When the positions were read last (they are read again every few seconds while the app is open). */
function readAt(status: EngineStatus): HTMLElement {
  return h(
    'p',
    { class: 'small muted' },
    status.lastReadAt ? `Stand ${clock(status.lastReadAt)} · liest alle ${LIVE_MS / 1000} s neu, solange die App offen ist` : 'Wird gelesen …',
  );
}

/** A rebalance or compound in the history, of a managed or an ended position. */
interface HistoryItem {
  pair?: string;
  chainName: string;
  entry: BotStatus['history'][number];
  ended?: boolean;
}

function kv(label: string, value: string): HTMLElement {
  return h('div', { class: 'kv' }, h('span', { class: 'label' }, label), h('span', {}, value));
}

function pnlTable(list: PnlValue[] | undefined, unit: string | undefined, withEnded = false): HTMLElement {
  const table = h('div', { class: 'pnl' });
  for (const entry of list ?? []) {
    const cls = entry.amount > 0 ? 'good' : entry.amount < 0 ? 'bad' : '';
    table.appendChild(
      h(
        'div',
        { class: 'pnl-row' },
        h('span', {}, entry.label, entry.partial ? h('sup', {}, '*') : null),
        h('span', { class: cls }, money(entry.amount, unit ?? 'USD', true)),
        h('span', { class: `${cls} small` }, percent(entry.percent, true)),
      ),
    );
  }
  if (list?.some((entry) => entry.partial)) {
    table.appendChild(h('p', { class: 'small muted' }, '* Aufzeichnung ist jünger als der Zeitraum: seit Beginn der Aufzeichnung.'));
  }
  table.appendChild(
    h(
      'p',
      { class: 'small muted' },
      `Wertänderung inkl. Kursänderung, Gebühren und Rewards, abzüglich Gas${withEnded ? ', mit den beendeten Positionen' : ''}.`,
    ),
  );
  return table;
}

function logLine(entry: LogEntry, labels: Map<string, string>): HTMLElement {
  const who = entry.slot ? labels.get(entry.slot) ?? entry.label ?? entry.slot : undefined;
  return h('li', { class: entry.level }, h('time', {}, dateTime(entry.at)), ' ', who ? h('strong', {}, `${who} `) : null, entry.text);
}

/** True while the user types in a field of the page (a new rendering would throw the input away). */
function isEditing(element: Element | null, container: HTMLElement): boolean {
  if (!element || !container.contains(element)) return false;
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
  return element instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(element.type);
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6;
}

export function errorText(error: unknown): string {
  if (error instanceof ValidationError || error instanceof WalletInputError) return error.message;
  return error instanceof Error ? error.message : String(error);
}
