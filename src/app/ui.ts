// The app's screens: wallet setup, overview of the positions with APR, range, compound and profit/loss,
// dialogs for range and settings, log.
import qrcode from 'qrcode-generator';
import LOGO from '../assets/logo.webp';
import { CHAINS, chainInfo, chainLabel } from '../chains.ts';
import type { PnlValue } from '../pnl.ts';
import {
  CATEGORY_NAMES,
  type FinderPool,
  GROUP_NAMES,
  type PoolCategory,
  type PoolFilter,
  type PoolGroup,
  type PoolSort,
  isSpike,
  rankPools,
  steadyApy,
} from '../pools.ts';
import { type DexId, dexInfo } from '../dexes.ts';
import type { AprRange, AprView, BotStatus, PositionView } from '../rebalancer.ts';
import { WalletInputError, accountFromPrivateKey, accountFromSeed, parseSeedPhrase, previewAccounts } from '../wallet.ts';
import type { AppPlatform, LockStatus, UpdateStatus } from './device.ts';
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
import type { PoolFinder } from './pool-finder.ts';
import { SendError, type WalletBalances, type WalletToken, WalletHome, formatAmount } from './wallet-home.ts';
import { type AppSettings, type ContractSettings, type RangeSetting, ValidationError, dexChainIds, knownChainIds, maxGasOf, slotDex } from './settings.ts';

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

type Tab = 'start' | 'positionen' | 'dexe' | 'pools' | 'verlauf' | 'einstellungen';
const TABS: { id: Tab; label: string; short?: string; icon: string }[] = [
  { id: 'start', label: 'Übersicht', icon: '🏠' },
  { id: 'positionen', label: 'Aero', icon: '💧' },
  { id: 'dexe', label: 'DEXe', icon: '🦄' },
  { id: 'pools', label: 'Pools', icon: '🔎' },
  { id: 'verlauf', label: 'Verlauf', icon: '🕘' },
  { id: 'einstellungen', label: 'Einstellungen', short: 'Optionen', icon: '⚙️' },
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
  /** Pool finder: best pools for BTC, ETH, XRP and stables (reads at every start of the app). */
  poolFinder: PoolFinder;
  /** Contracts of the DEXes (Aero's by default, a test chain's own). */
  contracts: ContractSettings;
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
  /** Filters of the pool finder (for this run of the app). */
  private poolFilter: PoolFilter = { group: 'all', minTvlUsd: 50_000, sort: 'apy', botOnly: false, query: '' };
  private poolsShown = 25;
  /** Element to scroll to after the next render (a position card). */
  private scrollTarget?: string;
  /** The app asked for the notification permission once in this run. */
  private notificationsAsked = false;
  /** Wallet part: balances, receiving and sending. */
  private readonly wallet: WalletHome;
  private balances?: WalletBalances;
  private balancesLoading = false;
  /** Chains whose balances the overview reads (those with positions, Base, and every chain a balance was found on). */
  private readonly walletChains = new Set<string>(['8453']);

  constructor(
    private readonly root: HTMLElement,
    private readonly hooks: UiHooks,
  ) {
    append(this.root, [this.main, this.toastBox]);
    document.addEventListener('visibilitychange', () => this.onVisible());
    this.wallet = new WalletHome({
      engine: () => this.engine,
      settings: hooks.settings,
      contracts: hooks.contracts,
      post: hooks.platform.post,
    });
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
      h('header', { class: 'top' }, brand('Conan Money einrichten')),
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
      this.poolSignature(),
      this.balancesSignature(),
      this.hooks.platform.lockStatus(),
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
      case 'positionen': {
        const slots = status.slots.filter((slot) => slotDex(slot.settings) === 'aero');
        content = [
          pageHeader('Aero-Positionen'),
          slots.length ? readAt(status) : null,
          ...slots.map((slot) => this.slotCard(slot)),
          this.aeroCard(slots.length > 0),
          this.addCard('aero'),
        ];
        break;
      }
      case 'dexe': {
        const slots = status.slots.filter((slot) => slotDex(slot.settings) !== 'aero');
        content = [
          pageHeader('Andere DEXe'),
          slots.length ? readAt(status) : null,
          ...slots.map((slot) => this.slotCard(slot)),
          this.uniswapCard(slots.length > 0),
          this.addCard('uniswap-v3'),
        ];
        break;
      }
      case 'pools':
        content = [pageHeader('Pool-Finder'), this.poolFinderCard()];
        break;
      case 'verlauf':
        content = [pageHeader('Verlauf'), this.historyCard(status), this.endedCard(status), this.logCard(status)];
        break;
      case 'einstellungen':
        content = [
          pageHeader('Einstellungen'),
          this.securityCard(),
          this.backgroundCard(status, false),
          ...this.settingsCards(status, update),
        ];
        break;
      default:
        content = [
          this.header(status),
          this.walletCard(status),
          update ? this.updateCard(update, status) : null,
          this.notificationCard(),
          this.backgroundCard(status, true),
          this.positionsSummary(status),
          this.recentCard(status),
          this.aeroCard(status.slots.length > 0),
          this.totalCard(status),
          this.bestPoolsCard(),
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
      positionen: status.slots.some((slot) => slotDex(slot.settings) === 'aero' && (slot.error || slot.ending || slot.bot?.paused)),
      dexe: status.slots.some((slot) => slotDex(slot.settings) !== 'aero' && (slot.error || slot.ending || slot.bot?.paused)),
      pools: false,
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
            'aria-label': tab.label,
            onclick: () => this.showTab(tab.id),
          },
          h('span', { class: 'tab-icon', 'aria-hidden': 'true' }, tab.icon),
          h('span', { class: 'tab-label', 'aria-hidden': 'true' }, tab.short ?? tab.label),
          attention[tab.id] ? h('span', { class: 'tab-dot' }) : null,
        ),
      ),
    );
  }

  private poolSignature(): unknown {
    const state = this.hooks.poolFinder.state();
    return [state.updatedAt, state.loading, state.error, state.pools.length, this.poolFilter, this.poolsShown];
  }

  /** Pool finder: the best pools across the EVM chains, with search, filters and the refresh button. */
  private poolFinderCard(): HTMLElement {
    const finder = this.hooks.poolFinder;
    const state = finder.state();
    const filter = this.poolFilter;
    const set = (patch: Partial<PoolFilter>) => {
      Object.assign(filter, patch);
      this.poolsShown = 25;
      this.render(true);
    };
    const refresh = h(
      'button',
      { type: 'button', class: 'secondary', disabled: state.loading || !state.supported, onclick: () => void finder.refresh() },
      state.loading ? 'Lädt …' : 'Aktualisieren',
    );
    const groups = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Kategorie' });
    for (const group of Object.keys(GROUP_NAMES) as PoolGroup[]) {
      groups.appendChild(
        h(
          'button',
          { type: 'button', class: filter.group === group ? 'active' : '', onclick: () => set({ group }) },
          GROUP_NAMES[group],
        ),
      );
    }
    const search = h('input', {
      type: 'search',
      class: 'pool-search',
      placeholder: 'Token, DEX oder Chain suchen, z. B. EURC',
      value: filter.query ?? '',
      autocomplete: 'off',
      autocapitalize: 'characters',
      enterkeyhint: 'search',
      spellcheck: false,
      'aria-label': 'Pools suchen',
    }) as HTMLInputElement;
    // the list follows the typing; render() skips while the field has the focus, so it is redrawn here
    let typing: ReturnType<typeof setTimeout> | undefined;
    search.addEventListener('input', () => {
      clearTimeout(typing);
      typing = setTimeout(() => {
        filter.query = search.value;
        this.poolsShown = 25;
        const list = this.main.querySelector('.pool-results');
        if (list) list.replaceWith(this.poolResults(state.pools));
      }, 250);
    });
    search.addEventListener('change', () => set({ query: search.value }));
    const chains = [...new Set(state.pools.map((pool) => pool.chain))].sort((a, b) => a.localeCompare(b));
    const dexes = [...new Set(state.pools.map((pool) => pool.dex))].sort((a, b) => a.localeCompare(b));
    const select = (label: string, value: string, options: [string, string][], onPick: (value: string) => void) =>
      h(
        'label',
        { class: 'field' },
        label,
        h(
          'select',
          { onchange: (event: Event) => onPick((event.target as HTMLSelectElement).value) },
          ...options.map(([key, text]) => h('option', { value: key, selected: key === value }, text)),
        ),
      );
    const botOnly = h('input', { type: 'checkbox', checked: Boolean(filter.botOnly), 'aria-label': 'Nur Pools für den Bot' }) as HTMLInputElement;
    botOnly.addEventListener('change', () => set({ botOnly: botOnly.checked }));
    return h(
      'section',
      { class: 'card pool-finder' },
      h(
        'div',
        { class: 'row space' },
        h(
          'span',
          { class: 'small muted' },
          state.updatedAt
            ? `Stand ${dateTime(state.updatedAt)}${state.checked ? ` · ${num(state.checked, 0)} Pools geprüft` : ''}`
            : state.loading
              ? 'Die Pool-Liste wird geladen …'
              : 'Noch keine Daten.',
        ),
        refresh,
      ),
      state.error ? h('p', { class: 'warning small' }, state.error) : null,
      search,
      groups,
      h(
        'div',
        { class: 'pool-filters' },
        select('Chain', filter.chain ?? '', [['', 'alle Chains'], ...chains.map((chain): [string, string] => [chain, chain])], (chain) =>
          set({ chain: chain || undefined }),
        ),
        select('DEX', filter.dex ?? '', [['', 'alle DEXe'], ...dexes.map((dex): [string, string] => [dex, dex])], (dex) =>
          set({ dex: dex || undefined }),
        ),
        select(
          'TVL ab',
          String(filter.minTvlUsd ?? 0),
          [10_000, 50_000, 250_000, 1_000_000, 10_000_000].map((value): [string, string] => [String(value), compactUsd(value)]),
          (value) => set({ minTvlUsd: Number(value) }),
        ),
        select(
          'Sortieren',
          filter.sort ?? 'apy',
          [
            ['apy', 'APR jetzt'],
            ['apy30', 'APR Ø 30 Tage'],
            ['fees', 'nur Gebühren-APR'],
            ['tvl', 'TVL'],
            ['volume', 'Volumen 24 h'],
          ],
          (sort) => set({ sort: sort as PoolSort }),
        ),
      ),
      switchRow('Nur Pools, die der Bot verwalten kann', botOnly),
      this.poolResults(state.pools),
      h(
        'details',
        {},
        h('summary', {}, 'Wie die APR zu lesen ist'),
        h(
          'p',
          { class: 'small muted' },
          'Quelle: DefiLlama, alle großen DEXes auf EVM-Chains, neu geladen bei jedem Start der App. Die APR ist ein ' +
            'Durchschnitt über alle Positionen im Pool: Gebühren für die ganze Liquidität, Rewards (z. B. AERO) für die ' +
            'gestakte. Eine enge Range verdient ein Vielfaches davon, solange der Preis drin bleibt; die Live-APR deiner ' +
            'eigenen Range siehst du in der Positionskarte.',
        ),
        h(
          'p',
          { class: 'small muted' },
          '„gerade hoch“: die APR liegt weit über dem 30-Tage-Schnitt, oft nur kurz (ein großer Trade, eine neue ' +
            'Reward-Runde). „Bot-fähig“: Aero (neue Pools) und Uniswap V3 auf Base, Ethereum, Arbitrum und OP Mainnet.',
        ),
      ),
    );
  }

  /** The ranked list of the pool finder (replaced on its own while the user types a search). */
  private poolResults(pools: readonly FinderPool[]): HTMLElement {
    const filter = this.poolFilter;
    const ranked = rankPools(pools, filter);
    const box = h('div', { class: 'pool-results' });
    if (!ranked.length) {
      box.appendChild(
        h(
          'p',
          { class: 'muted' },
          pools.length
            ? filter.query
              ? `Kein Pool passt zu „${filter.query.trim()}“ mit diesen Filtern.`
              : 'Keine Pools für diese Auswahl.'
            : this.hooks.poolFinder.state().loading
              ? 'Lädt …'
              : 'Noch keine Pools geladen.',
        ),
      );
      return box;
    }
    const list = h('ol', { class: 'pool-list' });
    ranked.slice(0, this.poolsShown).forEach((pool, index) => list.appendChild(this.poolRow(pool, index + 1)));
    box.appendChild(h('p', { class: 'small muted' }, `${num(ranked.length, 0)} Pools`));
    box.appendChild(list);
    if (ranked.length > this.poolsShown) {
      box.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            onclick: () => {
              this.poolsShown += 25;
              this.render(true);
            },
          },
          `Mehr anzeigen (${num(ranked.length - this.poolsShown, 0)} weitere)`,
        ),
      );
    }
    return box;
  }

  private poolRow(pool: FinderPool, rank: number): HTMLElement {
    const steady = steadyApy(pool);
    const dex = pool.bot ? dexInfo(pool.bot) : undefined;
    const split = [
      pool.apyBase !== undefined ? `Gebühren ${percent(pool.apyBase)}` : '',
      pool.apyReward ? `Rewards ${percent(pool.apyReward)}` : '',
    ].filter(Boolean);
    return h(
      'li',
      { class: 'pool' },
      h(
        'div',
        { class: 'pool-head' },
        h('span', { class: 'pool-rank' }, `${rank}`),
        h('div', { class: 'pool-name' }, h('strong', {}, pool.pair), h('span', { class: 'small muted' }, `${pool.dex} · ${pool.chain}`)),
        h('div', { class: 'pool-apr' }, h('strong', { class: 'good' }, percent(pool.apy)), h('span', { class: 'small muted' }, 'APR')),
      ),
      h(
        'div',
        { class: 'pool-tags' },
        pool.poolMeta ? h('span', { class: 'badge' }, pool.poolMeta) : null,
        h('span', { class: 'badge' }, pool.kind),
        pool.bot ? h('span', { class: 'badge ok' }, 'Bot-fähig') : null,
        isSpike(pool) ? h('span', { class: 'badge warn' }, 'gerade hoch') : null,
      ),
      h(
        'div',
        { class: 'pool-stats' },
        h('span', {}, h('span', { class: 'muted' }, 'Ø 30 T '), steady !== undefined ? percent(steady) : pool.days !== undefined ? `erst ${num(pool.days, 0)} T Daten` : '–'),
        h('span', {}, h('span', { class: 'muted' }, 'TVL '), compactUsd(pool.tvlUsd)),
        h('span', {}, h('span', { class: 'muted' }, 'Vol. 24 h '), pool.volumeUsd1d ? compactUsd(pool.volumeUsd1d) : '–'),
      ),
      split.length ? h('div', { class: 'small muted' }, split.join(' + ')) : null,
      h(
        'div',
        { class: 'pool-actions' },
        dex
          ? h(
              'button',
              { type: 'button', class: 'secondary small-button', onclick: () => this.openBrowser(dex.url) },
              `Bei ${dex.name} anlegen`,
            )
          : null,
        h('button', { type: 'button', class: 'link', onclick: () => this.hooks.platform.openUrl(pool.url) }, 'DefiLlama'),
      ),
    );
  }

  /** The best pool of each category on the overview, a tap opens the finder. */
  private bestPoolsCard(): HTMLElement | null {
    const state = this.hooks.poolFinder.state();
    if (!state.pools.length) return null;
    const rows = (Object.keys(CATEGORY_NAMES) as PoolCategory[]).map((category) => {
      const best = rankPools(state.pools, { group: category, minTvlUsd: 250_000, sort: 'apy30' })[0];
      const steady = best ? (steadyApy(best) ?? best.apy) : undefined;
      return h(
        'button',
        {
          type: 'button',
          class: 'best-pool',
          onclick: () => {
            this.poolFilter = { ...this.poolFilter, group: category, sort: 'apy30', minTvlUsd: 250_000, query: '' };
            this.showTab('pools');
          },
        },
        h('span', { class: 'summary-main' }, h('strong', {}, CATEGORY_NAMES[category]), h('span', { class: 'small muted' }, best ? `${best.pair} · ${best.dex} · ${best.chain}` : 'nichts gefunden')),
        h('span', { class: 'summary-side' }, steady !== undefined ? h('strong', {}, percent(steady)) : null),
      );
    });
    return h(
      'section',
      { class: 'card' },
      h('div', { class: 'row space' }, h('h2', {}, 'Beste Pools (Ø 30 Tage)'), h('span', { class: 'small muted' }, state.updatedAt ? clock(state.updatedAt) : '')),
      ...rows,
      h('p', { class: 'small muted' }, 'Ab 250 Tsd. $ TVL, alle EVM-Chains. Mehr im Reiter „Pools“.'),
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
        status.slots.length
          ? h('button', { type: 'button', class: 'link', onclick: () => this.showTab(status.slots.every((slot) => slotDex(slot.settings) !== 'aero') ? 'dexe' : 'positionen') }, 'Alle ansehen')
          : null,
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
          { type: 'button', class: 'summary-row', onclick: () => this.showTab(tabOf(slot), `slot-${slot.id}`) },
          h(
            'span',
            { class: 'summary-main' },
            h('strong', {}, view ? `${view.token0}/${view.token1} ${slot.label}` : slot.label),
            h('span', { class: 'small muted' }, `${dexLabel(slot)}${slot.chainName} · ${MODE_LABELS[slot.settings.mode]}`),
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
      h('strong', {}, `${operationLabel(entry)}${entry.manual && !entry.staking ? ' (von Hand)' : ''}`),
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
          if (!(await this.authenticate('Wallet entfernen'))) return;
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

  // ---------------------------------------------------------------- wallet: balances, receive, send

  private balancesSignature(): unknown {
    const b = this.balances;
    return [this.balancesLoading, b?.updatedAt, b?.tokens.length];
  }

  /** Reads the balances again if they are older than `maxAgeMs` (only while the overview is on the screen). */
  private loadBalances(maxAgeMs = 120_000, chains?: string[]): void {
    const engine = this.engine;
    if (!engine || this.balancesLoading || this.hidden()) return;
    if (!chains && this.balances && Date.now() - this.balances.updatedAt < maxAgeMs) return;
    const status = engine.status();
    for (const chain of status.chains) this.walletChains.add(chain.id);
    const extra = new Map<string, string[]>();
    for (const slot of status.slots) {
      const addresses = slot.bot?.position?.tokenAddresses;
      if (!addresses || !slot.chainId) continue;
      extra.set(slot.chainId, [...(extra.get(slot.chainId) ?? []), ...addresses]);
    }
    const ids = (chains ?? [...this.walletChains]).filter((id) => knownChainIds(this.hooks.settings).includes(id));
    this.balancesLoading = true;
    this.update();
    void this.wallet
      .balances(ids, extra)
      .then((balances) => {
        for (const token of balances.tokens) this.walletChains.add(token.chainId);
        this.balances = balances;
      })
      .catch((error) => this.toast(`Guthaben: ${errorText(error)}`, true))
      .finally(() => {
        this.balancesLoading = false;
        this.update(true);
      });
  }

  private walletCard(status: EngineStatus): HTMLElement {
    setTimeout(() => this.loadBalances(), 0);
    const balances = this.balances;
    const rows = h('ul', { class: 'wallet-tokens' });
    for (const token of balances?.tokens ?? []) {
      rows.appendChild(
        h(
          'li',
          { class: 'wallet-token' },
          h('span', { class: 'wallet-symbol' }, token.symbol, h('span', { class: 'muted small' }, ` · ${chainLabel(token.chainId)}`)),
          h('span', { class: 'wallet-amount' }, formatAmount(token.amount, token.decimals)),
          h('span', { class: 'wallet-usd muted' }, token.usd === undefined ? '–' : money(token.usd)),
        ),
      );
    }
    const state = this.balancesLoading
      ? 'Lese Guthaben …'
      : balances
        ? `Stand ${time(balances.updatedAt)}${balances.failed.length ? ` · nicht erreichbar: ${balances.failed.join(', ')}` : ''}`
        : '';
    return h(
      'section',
      { class: 'card wallet-card' },
      h(
        'div',
        { class: 'wallet-head' },
        h('h2', {}, 'Wallet'),
        h(
          'button',
          {
            type: 'button',
            class: 'link',
            title: 'Adresse kopieren',
            onclick: () => {
              this.hooks.platform.copyText(status.address);
              this.toast('Adresse kopiert.');
            },
          },
          shortAddress(status.address),
        ),
      ),
      h('div', { class: 'wallet-total' }, balances ? money(balances.totalUsd) : '…'),
      h('p', { class: 'small muted' }, 'Guthaben im Wallet, ohne die Positionen.'),
      h(
        'div',
        { class: 'actions wallet-actions' },
        h('button', { type: 'button', class: 'primary', onclick: () => this.receiveDialog(status.address) }, '⬇ Empfangen'),
        h('button', { type: 'button', class: 'primary', onclick: () => this.sendDialog() }, '⬆ Senden'),
      ),
      balances && !balances.tokens.length && !this.balancesLoading
        ? h('p', { class: 'small muted' }, 'Kein Guthaben auf den gelesenen Chains.')
        : rows,
      h(
        'div',
        { class: 'wallet-foot' },
        h('span', { class: 'small muted' }, state),
        h(
          'button',
          {
            type: 'button',
            class: 'link small',
            disabled: this.balancesLoading,
            onclick: () => this.loadBalances(0, knownChainIds(this.hooks.settings)),
          },
          'Alle Chains lesen',
        ),
      ),
    );
  }

  private receiveDialog(address: string): void {
    const groups = address.slice(2).match(/.{1,4}/g)!.join(' ');
    this.openDialog(
      'Empfangen',
      [
        h('div', { class: 'qr' }, qrSvg(address)),
        h('p', { class: 'mono center address-groups' }, `0x ${groups}`),
        h(
          'p',
          { class: 'small muted' },
          'Dieselbe Adresse gilt auf Base, Ethereum, Arbitrum, OP Mainnet und allen anderen EVM-Chains. Achte beim Senden darauf, die richtige Chain zu wählen: Token auf einer Chain, die die App nicht liest, siehst du hier nicht.',
        ),
      ],
      'Adresse kopieren',
      () => {
        this.hooks.platform.copyText(address);
        this.toast('Adresse kopiert.');
        return true;
      },
    );
  }

  private sendDialog(): void {
    const tokens = (this.balances?.tokens ?? []).filter((token) => token.amount > 0n);
    if (!tokens.length) {
      this.toast(this.balances ? 'Kein Guthaben zum Senden.' : 'Guthaben wird noch gelesen …', true);
      this.loadBalances(0);
      return;
    }
    const select = h('select', { 'aria-label': 'Token' });
    tokens.forEach((token, index) => {
      const option = h('option', { value: String(index) }, `${token.symbol} · ${chainLabel(token.chainId)} (${formatAmount(token.amount, token.decimals)})`);
      select.appendChild(option);
    });
    const to = h('input', {
      type: 'text',
      placeholder: '0x… Adresse des Empfängers',
      'aria-label': 'Empfänger',
      autocomplete: 'off',
      spellcheck: false,
      autocapitalize: 'off',
    });
    const amountInput = h('input', {
      type: 'text',
      inputmode: 'decimal',
      placeholder: 'Betrag',
      'aria-label': 'Betrag',
      autocomplete: 'off',
    });
    const message = h('p', { class: 'error small' });
    const chosen = () => tokens[Number(select.value)]!;
    const max = h('button', { type: 'button', class: 'secondary small-button' }, 'Max');
    max.addEventListener('click', async () => {
      const token = chosen();
      try {
        amountInput.value = token.address
          ? formatUnitsPlain(token.amount, token.decimals)
          : await this.wallet.maxNative(token.chainId, to.value);
      } catch (error) {
        message.textContent = errorText(error);
      }
    });
    let busy = false;
    this.openDialog(
      'Senden',
      [
        h('label', { class: 'field' }, h('span', {}, 'Token und Chain'), select),
        h('label', { class: 'field' }, h('span', {}, 'An'), to),
        h('div', { class: 'field' }, h('span', {}, 'Betrag'), h('div', { class: 'row-input' }, amountInput, max)),
        message,
        h(
          'p',
          { class: 'small muted' },
          'Prüfe die Adresse Zeichen für Zeichen: eine Überweisung lässt sich nicht zurückholen. Im nächsten Schritt siehst du alles noch einmal.',
        ),
      ],
      'Weiter',
      () => {
        if (busy) return false;
        busy = true;
        message.textContent = '';
        const token = chosen();
        const request = { chainId: token.chainId, token: token.address, to: to.value, amount: amountInput.value };
        void this.wallet
          .prepareSend(request)
          .then((plan) => this.confirmSend(plan))
          .catch((error) => {
            message.textContent = error instanceof SendError ? error.message : errorText(error);
          })
          .finally(() => {
            busy = false;
          });
        return false;
      },
    );
  }

  private confirmSend(plan: Awaited<ReturnType<WalletHome['prepareSend']>>): void {
    this.openDialog(
      'Überweisung bestätigen',
      [
        ...plan.lines.map((line, index) => h('p', { class: index === 0 ? 'big' : 'small break' }, line)),
        ...plan.warnings.map((warning) => h('p', { class: 'warning small' }, `⚠ ${warning}`)),
      ],
      'Jetzt senden',
      () => {
        void (async () => {
          if (!(await this.authenticate('Überweisung bestätigen'))) {
            this.toast('Nicht bestätigt: nichts gesendet.', true);
            return;
          }
          try {
            const hash = await this.wallet.send(plan);
            const text = `Gesendet: ${formatAmount(plan.amount, plan.decimals)} ${plan.symbol} auf ${chainLabel(plan.chainId)} an ${plan.to}: ${hash}`;
            this.hooks.log.push('meldung', undefined, text);
            this.hooks.log.flush();
            this.toast(`${formatAmount(plan.amount, plan.decimals)} ${plan.symbol} gesendet. Warte auf die Bestätigung …`);
            const ok = await this.wallet.confirmed(plan.chainId, hash);
            if (ok === false) this.toast('Die Überweisung ist fehlgeschlagen (siehe Verlauf).', true);
            else if (ok) this.toast(`${formatAmount(plan.amount, plan.decimals)} ${plan.symbol} sind angekommen.`);
            this.hooks.log.push(ok === false ? 'warnung' : 'info', undefined, ok === false ? `Überweisung fehlgeschlagen: ${hash}` : `Überweisung bestätigt: ${hash}`);
            this.hooks.log.flush();
            this.loadBalances(0);
          } catch (error) {
            this.toast(error instanceof SendError ? error.message : errorText(error), true);
          }
        })();
        return true;
      },
    );
  }

  /**
   * Fingerprint, face or PIN before a transfer or removing the wallet, if the app lock asks for it (Einstellungen →
   * Sicherheit). True if confirmed or not needed.
   */
  private async authenticate(title: string): Promise<boolean> {
    const lock = this.hooks.platform.lockStatus();
    if (!lock || !lock.available || !lock.confirmTransactions) return true;
    return this.hooks.platform.authenticate(title);
  }

  // ---------------------------------------------------------------- security

  private securityCard(): HTMLElement | null {
    const lock = this.hooks.platform.lockStatus();
    if (!lock) return null;
    const apply = async (next: Omit<LockStatus, 'available'>, weaker: boolean) => {
      // switching protection off needs the owner too
      if (weaker && lock.available && !(await this.hooks.platform.authenticate('Sicherheit ändern'))) {
        this.render(true);
        return;
      }
      this.hooks.platform.setLock(next);
      this.toast('Gespeichert.');
      setTimeout(() => this.render(true), 100);
    };
    const current = { enabled: lock.enabled, timeoutSeconds: lock.timeoutSeconds, confirmTransactions: lock.confirmTransactions };
    const enabled = h('input', { type: 'checkbox', checked: lock.enabled, disabled: !lock.available, 'aria-label': 'App-Sperre' });
    enabled.addEventListener('change', () => void apply({ ...current, enabled: enabled.checked }, !enabled.checked));
    const confirmTx = h('input', {
      type: 'checkbox',
      checked: lock.confirmTransactions,
      disabled: !lock.available,
      'aria-label': 'Überweisungen bestätigen',
    });
    confirmTx.addEventListener('change', () => void apply({ ...current, confirmTransactions: confirmTx.checked }, !confirmTx.checked));
    const timeout = h('select', { 'aria-label': 'Sperren nach', disabled: !lock.available || !lock.enabled });
    for (const [seconds, label] of [
      [0, 'sofort'],
      [60, '1 Minute'],
      [300, '5 Minuten'],
      [900, '15 Minuten'],
      [3600, '1 Stunde'],
    ] as const) {
      const option = h('option', { value: String(seconds) }, label);
      if (seconds === lock.timeoutSeconds) option.selected = true;
      timeout.appendChild(option);
    }
    timeout.addEventListener('change', () => {
      const seconds = Number(timeout.value);
      void apply({ ...current, timeoutSeconds: seconds }, seconds > lock.timeoutSeconds);
    });
    return h(
      'section',
      { class: 'card security' },
      h('h2', {}, 'Sicherheit'),
      lock.available
        ? null
        : h(
            'p',
            { class: 'warning small' },
            '⚠ Auf dem Handy ist keine Displaysperre eingerichtet. Richte in den Android-Einstellungen eine PIN, ein Muster oder einen Fingerabdruck ein: erst dann kann die App sich sperren und Überweisungen absichern.',
          ),
      switchRow('App-Sperre (Fingerabdruck, Gesicht oder PIN)', enabled),
      h('label', { class: 'field' }, h('span', {}, 'Sperren nach'), timeout),
      switchRow('Überweisungen, Transaktionen im Browser und „Wallet entfernen“ bestätigen', confirmTx),
      h(
        'p',
        { class: 'small muted' },
        'Die App sperrt sich beim Öffnen und nach der gewählten Zeit im Hintergrund; der Bot läuft gesperrt weiter. In der Übersicht der zuletzt benutzten Apps zeigt Android bei eingeschalteter Sperre kein Bild der App. Der Schlüssel liegt verschlüsselt im Android-Keystore und lässt sich nicht anzeigen.',
      ),
    );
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
      brand('Conan Money'),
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
        'Einmalig: In den Einstellungen „Apps aus dieser Quelle installieren“ für Conan Money erlauben und zurück in die App. Dann geht das Update von selbst weiter.',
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
  /** Uniswap V3 in the browser of the app (the wallet of the app works there), and what the bot does with it. */
  private uniswapCard(hasPositions: boolean): HTMLElement {
    const chains = dexChainIds(this.hooks.settings, 'uniswap-v3', this.hooks.contracts).map((id) => chainLabel(id));
    return h(
      'section',
      { class: 'card aero' },
      h(
        'div',
        { class: 'row space' },
        h('h2', {}, 'Uniswap V3'),
        h('button', { type: 'button', class: 'primary', onclick: () => this.openBrowser(dexInfo('uniswap-v3').url) }, 'Öffnen'),
      ),
      h(
        'p',
        { class: 'small muted' },
        hasPositions
          ? 'Im Browser der App bist du auf app.uniswap.org mit dieser Wallet angemeldet. Neue V3-Positionen, die du dort anlegst, erscheinen hier von selbst.'
          : `Lege im Browser der App auf app.uniswap.org eine V3-Position an (${chains.join(', ')}). Du bist dort mit dieser Wallet angemeldet; die Position erscheint danach hier und der Bot rebalanced und compoundet sie wie bei Aero.`,
      ),
      h(
        'p',
        { class: 'small muted' },
        'Uniswap-Pools haben kein Gauge: die Position verdient Handelsgebühren, Staken gibt es nicht. Nur V3-Positionen; V4 kommt später.',
      ),
    );
  }

  private aeroCard(hasPositions: boolean): HTMLElement {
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
        hasPositions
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
      h('p', { class: 'small muted chain-name' }, `${dexLabel(slot)}${slot.chainName}`),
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
          `${rb.staking ? (rb.staking === 'staken' ? 'Staken' : 'Entstaken') : rb.kind === 'compound' ? 'Compound' : 'Rebalance'} läuft seit ${time(rb.startedAt)}: ${rb.stepName}`,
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
          dexInfo(slotDex(slot.settings)).gauges
            ? kv(
                'Gestaked',
                view.staked ? `ja (verdient ${view.rewardSymbol ?? 'AERO'})` : view.hasGauge ? 'nein (verdient Gebühren)' : 'kein Gauge',
              )
            : kv('Gebührenstufe', view.feeTier !== undefined ? `${num(view.feeTier / 10_000, 2)} %` : '–'),
          view.penaltyEndBlock ? kv('Mindest-Stakezeit bis', `Block ${view.penaltyEndBlock}`) : null,
        ),
        valueBlock(view),
        this.aprBlock(slot, view, bot),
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
            `${dateTime(entry.at)} ${operationLabel(entry)}${entry.manual && !entry.staking ? ' (von Hand)' : ''}: `,
            entry.kind === 'compound' ? `#${entry.newTokenId}` : `#${entry.oldTokenId} → #${entry.newTokenId}`,
            entry.kind !== 'compound' && entry.priceLower !== undefined ? ` (${price(entry.priceLower)} – ${price(entry.priceUpper)})` : '',
          ),
        );
      }
      card.appendChild(this.details(`verlauf-${slot.id}`, 'Verlauf', list));
    }
    return card;
  }

  private aprBlock(slot: SlotStatus, view: PositionView, bot: BotStatus): HTMLElement {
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
      return h(
        'div',
        { class: 'block apr' },
        h('div', { class: 'row space' }, h('h3', {}, 'APR'), refresh),
        h('p', { class: 'muted' }, 'Wird gelesen …'),
        apr === undefined && !dexInfo(slotDex(slot.settings)).gauges ? null : this.stakeSwitch(slot, view, bot),
      );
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
      apr.feesOnly
        ? h('div', { class: 'apr-cells' }, cell('Handelsgebühren', current.fees, current.earning === 'gebuehren'))
        : h(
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
      apr.feesOnly ? null : this.stakeSwitch(slot, view, bot),
      ...apr.notes.map((note) => h('p', { class: 'small muted' }, note)),
    );
  }

  /** Switch between staked (rewards of the gauge) and unstaked (trading fees). */
  private stakeSwitch(slot: SlotStatus, view: PositionView, bot: BotStatus): HTMLElement {
    const reward = view.rewardSymbol ?? 'AERO';
    if (!view.hasGauge) {
      return h('p', { class: 'small muted' }, 'Für diesen Pool gibt es kein Gauge: die Position verdient nur Handelsgebühren.');
    }
    const switching = bot.rebalance?.staking;
    const wanted = switching ? switching === 'staken' : bot.stakeRequested;
    const target = wanted ?? view.staked;
    const live = slot.settings.mode === 'automatisch';
    const group = h('div', { class: 'segmented stake-switch', role: 'group', 'aria-label': 'Erträge' });
    for (const stake of [true, false]) {
      const button = h(
        'button',
        {
          type: 'button',
          class: target === stake ? 'active' : '',
          onclick: () => {
            if (target === stake || bot.rebalance || wanted !== undefined) return;
            if (slot.settings.mode === 'aus') {
              this.toast('Die Position ist ausgeschaltet. Wähle erst einen Modus.', true);
              return;
            }
            if (!this.botRunning()) return;
            this.confirm(
              stake ? `Jetzt staken (${reward}-Rewards)?` : 'Jetzt entstaken (Gebühren)?',
              [
                stake
                  ? `Der Bot sammelt die offenen Gebühren ein, zahlt sie mit dem Rest im Wallet wieder ein und staket die Position im Gauge. Danach verdient sie ${reward}-Rewards statt Handelsgebühren.`
                  : `Der Bot holt die Position aus dem Gauge. Die ${reward}-Rewards gehen an dein Wallet, werden getauscht und mit dem Rest im Wallet wieder eingezahlt. Danach verdient die Position Handelsgebühren statt ${reward}-Rewards.`,
                !stake && view.penaltyEndBlock
                  ? ` Achtung: die Mindest-Stakezeit läuft bis Block ${view.penaltyEndBlock}. Vorher verfallen die ${reward}-Rewards seit dem Staken.`
                  : '',
                stake ? ' Nach dem Staken gilt die Mindest-Stakezeit des Gauges: wer vorher entstaked, verliert die Rewards seitdem.' : '',
                ' Dafür sind ein paar Transaktionen nötig (Gas).',
                slot.settings.stake !== 'auto' ? ' Die Einstellung „Erträge“ für den nächsten Rebalance wird angepasst.' : '',
                live ? '' : ' Im Modus „Nur beobachten“ zeigt der Bot im Protokoll nur, was er tun würde.',
              ].join(''),
              stake ? 'Staken' : 'Entstaken',
              () => this.act(() => this.engine!.requestStake(slot.id, stake)),
            );
          },
        },
        stake ? `${reward}-Rewards (staken)` : 'Gebühren (entstaken)',
      );
      group.appendChild(button);
    }
    const current = view.apr?.current;
    let hint = '';
    if (switching || wanted !== undefined) {
      hint = `${target ? 'Staken' : 'Entstaken'} ${switching ? 'läuft' : 'ist angefordert'} (Fortschritt im Protokoll).`;
    } else if (current?.aero !== undefined && current.fees !== undefined) {
      const better = current.aero >= current.fees;
      if (better !== view.staked) {
        hint =
          `${better ? `${reward}-Rewards` : 'Gebühren'} bringen gerade mehr: ${percent(better ? current.aero : current.fees)} ` +
          `statt ${percent(better ? current.fees : current.aero)} APR.`;
      }
    }
    return h(
      'div',
      { class: 'stake-block' },
      h('span', { class: 'label' }, 'Erträge'),
      group,
      hint ? h('p', { class: 'small muted' }, hint) : null,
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

  private addCard(dex: DexId): HTMLElement {
    const chainIds = dexChainIds(this.hooks.settings, dex, this.hooks.contracts);
    const selected = chainIds.includes(this.addChain) ? this.addChain : chainIds[0];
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
      ...chainIds.map((id) => h('option', { value: id, selected: id === selected }, chainLabel(id))),
    );
    chain.addEventListener('change', () => {
      this.addChain = chain.value;
    });
    const card = h(
      'section',
      { class: 'card' },
      h('h2', {}, dex === 'aero' ? 'Vorhandene Position hinzufügen' : 'Vorhandene Uniswap-V3-Position hinzufügen'),
      h(
        'p',
        { class: 'small muted' },
        dex === 'aero'
          ? 'Für Positionen, die du nicht im Browser der App angelegt hast. Die Nummer steht auf aero.xyz bei der Position. Gestakte Positionen findet die Suche nicht, die gehen nur mit Nummer.'
          : 'Für V3-Positionen dieser Wallet, die du nicht im Browser der App angelegt hast. Die Nummer steht auf app.uniswap.org bei der Position (und in deren Adresse).',
      ),
      h('label', { class: 'field' }, 'Netzwerk', chain),
      h('div', { class: 'row' }, input, h('button', { type: 'button', class: 'primary', onclick: () => void this.add(chain.value, input.value, dex) }, 'Hinzufügen')),
      h(
        'button',
        { type: 'button', class: 'link', onclick: () => void this.search(dex) },
        dex === 'aero' ? 'Ungestakte Positionen der Wallet auf allen Chains suchen' : 'Uniswap-Positionen der Wallet auf allen Chains suchen',
      ),
    );
    const found = this.found?.filter((entry) => entry.dex === dex);
    if (found?.length) {
      const list = h('div', { class: 'found' });
      for (const entry of found) {
        list.appendChild(
          h(
            'button',
            { type: 'button', class: 'secondary', onclick: () => void this.add(entry.chainId, entry.id, dex) },
            `${entry.chainName} #${entry.id} ${entry.pair} ${entry.inRange ? '(im Bereich)' : '(außerhalb)'}`,
          ),
        );
      }
      card.appendChild(list);
    }
    return card;
  }

  private async add(chainId: string, id: string, dex: DexId = 'aero'): Promise<void> {
    if (this.adding || !this.engine) return;
    this.adding = true;
    this.toast('Position wird geladen …');
    try {
      const slot = await this.engine.addPosition(chainId, id, dex);
      this.addValue = '';
      this.found = this.found?.filter((entry) => entry.id !== id || entry.chainId !== chainId || entry.dex !== dex);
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

  private async search(dex: DexId = 'aero'): Promise<void> {
    if (!this.engine) return;
    this.toast('Suche Positionen der Wallet auf allen Chains …');
    try {
      const { found, failed } = await this.engine.findPositions(dex);
      this.found = [...(this.found ?? []).filter((entry) => entry.dex !== dex), ...found];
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
        dexInfo(slotDex(slot.settings)).gauges ? h('label', { class: 'field' }, 'Erträge', stake) : null,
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
        dexInfo(slotDex(slot.settings)).gauges
          ? h('label', { class: 'field' }, 'Erträge (gilt ab dem nächsten Rebalance oder Compound)', stake)
          : null,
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
        h(
          'label',
          { class: 'field' },
          dexInfo(slotDex(slot.settings)).gauges ? 'Auto-Compound (Gebühren bzw. AERO wieder einzahlen)' : 'Auto-Compound (Gebühren wieder einzahlen)',
          compound,
        ),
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

/** QR code of `text` as SVG (dark modules on white, with the quiet zone). */
function qrSvg(text: string): SVGSVGElement {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const count = code.getModuleCount();
  const size = count + 8;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `QR-Code: ${text}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  const background = document.createElementNS(ns, 'rect');
  background.setAttribute('width', String(size));
  background.setAttribute('height', String(size));
  background.setAttribute('fill', '#ffffff');
  svg.appendChild(background);
  let d = '';
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) if (code.isDark(row, col)) d += `M${col + 4} ${row + 4}h1v1h-1z`;
  }
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#000000');
  svg.appendChild(path);
  return svg;
}

/** Whole units without grouping, for an input field ("0.5", not "0,5"). */
function formatUnitsPlain(value: bigint, decimals: number): string {
  const text = value.toString().padStart(decimals + 1, '0');
  const whole = text.slice(0, text.length - decimals);
  const fraction = text.slice(text.length - decimals).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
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

/** "850 Tsd. $", "12,3 Mio. $", "1,2 Mrd. $". */
/** The tab a position is shown in. */
function tabOf(slot: SlotStatus): Tab {
  return slotDex(slot.settings) === 'aero' ? 'positionen' : 'dexe';
}

/** "Uniswap V3 · " before the chain of positions that are not Aero's. */
function dexLabel(slot: SlotStatus): string {
  const dex = slotDex(slot.settings);
  return dex === 'aero' ? '' : `${dexInfo(dex).name} · `;
}

function compactUsd(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${num(value / 1e9, 1)} Mrd. $`;
  if (abs >= 1e6) return `${num(value / 1e6, 1)} Mio. $`;
  if (abs >= 1e3) return `${num(value / 1e3, 0)} Tsd. $`;
  return money(value);
}

function pageHeader(title: string): HTMLElement {
  return h('header', { class: 'top' }, h('h1', {}, title));
}

/** "Rebalance", "Compound" or, for a compound of the stake switch, "Gestaked"/"Entstaked". */
function operationLabel(entry: { kind: 'rebalance' | 'compound'; staking?: 'gestaked' | 'entstaked' }): string {
  if (entry.staking) return entry.staking === 'gestaked' ? 'Gestaked' : 'Entstaked';
  return entry.kind === 'compound' ? 'Compound' : 'Rebalance';
}

function badge(slot: SlotStatus): HTMLElement {
  const bot = slot.bot;
  const view = bot?.position;
  if (slot.ending) return h('span', { class: 'badge warn' }, 'Nicht mehr da');
  if (slot.error || bot?.paused) return h('span', { class: 'badge bad' }, 'Angehalten');
  if (bot?.rebalance) {
    const rb = bot.rebalance;
    const name = rb.staking ? (rb.staking === 'staken' ? 'Staken' : 'Entstaken') : rb.kind === 'compound' ? 'Compound' : 'Rebalance';
    return h('span', { class: 'badge busy' }, `${name} läuft`);
  }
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

/**
 * Value of the position and what it is made of: tokens in the position, the bot's rest in the wallet (what did
 * not fit yet) and open fees or rewards, each in dollars when prices are known.
 */
function valueBlock(view: PositionView): HTMLElement {
  const usd = view.unit === 'USD' && view.usd0 !== undefined && view.usd1 !== undefined;
  const unit = usd ? 'USD' : view.token1;
  const worth = (amount0: number, amount1: number) =>
    usd ? amount0 * view.usd0! + amount1 * view.usd1! : amount0 * view.price + amount1;
  const tokens = (amount0: number, amount1: number) => {
    const one = (value: number, symbol: string, price: number | undefined) =>
      `${amount(value)} ${symbol}${usd && price !== undefined ? ` (${money(value * price)})` : ''}`;
    return `${one(amount0, view.token0, view.usd0)} + ${one(amount1, view.token1, view.usd1)}`;
  };
  const inPosition = worth(view.amount0, view.amount1);
  const rest = worth(view.leftover0, view.leftover1);
  const fees = view.staked ? 0 : worth(view.fees0, view.fees1);
  const rewards = view.staked && usd && view.rewards !== undefined && view.rewardUsd !== undefined ? view.rewards * view.rewardUsd : undefined;
  const total = view.totalValue !== undefined && view.unit === unit ? view.totalValue : inPosition + rest + fees + (rewards ?? 0);
  const share = (value: number) => (total > 0 ? ` · ${percent((value / total) * 100)}` : '');
  const row = (label: string, value: string, detail: string, note?: string) =>
    h(
      'div',
      { class: 'part' },
      h('span', { class: 'label' }, label),
      h('strong', {}, value),
      h('span', { class: 'small' }, detail),
      note ? h('span', { class: 'small muted' }, note) : null,
    );
  const restShare = total > 0 ? rest / total : 0;
  return h(
    'div',
    { class: 'block value' },
    h('div', { class: 'row space' }, h('h3', {}, 'Wert'), h('strong', { class: 'total' }, money(total, unit))),
    h(
      'div',
      { class: 'parts' },
      row('In der Position', `${money(inPosition, unit)}${share(inPosition)}`, tokens(view.amount0, view.amount1)),
      rest > 0
        ? row(
            'Rest im Wallet',
            `${money(rest, unit)}${share(rest)}`,
            tokens(view.leftover0, view.leftover1),
            restShare >= 0.03
              ? 'Hat beim Anlegen nicht ins Verhältnis gepasst. Der Bot zahlt ihn von selbst nach.'
              : 'Kleiner Rest, kommt beim nächsten Compound oder Rebalance mit hinein.',
          )
        : null,
      view.staked
        ? row(
            'Offene Rewards',
            rewards !== undefined ? `${money(rewards)}${share(rewards)}` : '–',
            view.rewards === undefined ? 'nicht lesbar' : `${amount(view.rewards)} ${view.rewardSymbol ?? 'AERO'}`,
          )
        : row('Offene Gebühren', `${money(fees, unit)}${share(fees)}`, tokens(view.fees0, view.fees1)),
    ),
  );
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

/** The name of the app with its logo (the photo of Conan) as the heading of a screen. */
function brand(text: string): HTMLElement {
  return h('h1', { class: 'brand' }, h('img', { class: 'brand-logo', src: LOGO, alt: '', 'aria-hidden': 'true' }), text);
}
