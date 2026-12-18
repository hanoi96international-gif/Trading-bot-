// The vault finder in the tab "Pools" (switch "Vaults"): the best vaults and lending markets for one token across the
// EVM chains, with search, filters and "Empfohlen" (steady APY weighed with the money in the vault), the vaults the
// wallet deposited into ("Meine Vaults") with their value, and deposits and withdrawals for ERC-4626 vaults on the
// chains of the app (src/app/vault-trader.ts checks everything on chain first).
import { chainLabel } from '../chains.ts';
import {
  type FinderVault,
  VAULT_GROUP_NAMES,
  VAULT_KIND_NAMES,
  type VaultFilter,
  type VaultGroup,
  type VaultKind,
  type VaultSort,
  rankVaults,
  vaultDailyPer1000,
  vaultSteadyApy,
} from '../vaults.ts';
import { type Child, append, dateTime, h, money, num, percent } from './dom.ts';
import type { LogBuffer } from './engine.ts';
import { type IconName, icon } from './icons.ts';
import { chainLogoUrl, inlineLogo, protocolLogoUrl, tokenAvatar } from './logos.ts';
import type { SavedVault, VaultBook } from './my-vaults.ts';
import type { PoolDetailsClient } from './pool-details.ts';
import type { PoolFinderState } from './pool-finder.ts';
import type { VaultDepositPlan, VaultHolding, VaultInfo, VaultTrader, VaultWithdrawPlan } from './vault-trader.ts';
import type { WalletHistory } from './wallet-history.ts';
import { formatAmount } from './wallet-home.ts';

export interface VaultViewHooks {
  finder(): PoolFinderState;
  refresh(): void;
  trader: VaultTrader;
  book: VaultBook;
  poolDetails: PoolDetailsClient;
  /** APY and TVL over time (dialog), with a link to DefiLlama's page. */
  showHistory: (id: string, title: string, url: string) => void;
  history: WalletHistory;
  log: LogBuffer;
  toast(text: string, error?: boolean): void;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean): void;
  /** Fingerprint or PIN, one trade at a time, each step as a message; balances read again afterwards. */
  runTrade(title: string, run: (progress: (text: string) => void) => Promise<void>): Promise<void>;
  /** Opens a page (wallet sites in the app's browser, others in the phone's). */
  openPage(url: string): void;
  openUrl(url: string): void;
  /** A folded section that stays open across redraws. */
  folded(key: string, summary: string, ...content: Child[]): HTMLDetailsElement;
  /** The chain is set up in the app (Optionen → Netzwerke). */
  chainReady(chainId: string): boolean;
  /** Draw the page again. */
  changed(): void;
  errorText(error: unknown): string;
}

/** What a deposit goes into: a vault of the finder or one of "Meine Vaults". */
interface Target {
  chainId: string;
  address?: string;
  poolId?: string;
  asset?: string;
  name: string;
  protocol: string;
  project?: string;
  apy?: number;
  networkId?: string;
}

const HOLDINGS_MAX_AGE_MS = 120_000;

export class VaultView {
  /** Goes up with every change, part of the page's signature. */
  version = 0;
  readonly filter: VaultFilter = { group: 'all', minTvlUsd: 0, sort: 'score', query: '' };
  private shown = 25;
  private holdingsList?: VaultHolding[];
  private holdingsAt = 0;
  private holdingsLoading = false;

  constructor(private readonly hooks: VaultViewHooks) {}

  // ---------------------------------------------------------------- holdings

  /** Forgets the saved vaults (the wallet was removed). */
  clear(): void {
    this.hooks.book.clear();
    this.holdingsList = undefined;
    this.holdingsAt = 0;
    this.version++;
  }

  /** The saved vaults with their value (read again when older than two minutes). */
  holdings(): readonly VaultHolding[] {
    const saved = this.hooks.book.list();
    if (!saved.length) return [];
    this.loadHoldings(HOLDINGS_MAX_AGE_MS);
    return (this.holdingsList ?? saved.map((vault): VaultHolding => ({ vault, shares: 0n, assets: 0n }))).filter(
      (holding) => holding.shares > 0n || holding.error || !this.holdingsList,
    );
  }

  /** Dollar value of all vaults (those with a price). */
  holdingsUsd(): number {
    return this.holdings().reduce((sum, holding) => sum + (holding.usd ?? 0), 0);
  }

  loadHoldings(maxAgeMs = 0): void {
    const saved = this.hooks.book.list();
    if (this.holdingsLoading || !saved.length || Date.now() - this.holdingsAt < maxAgeMs) return;
    this.holdingsLoading = true;
    this.holdingsAt = Date.now();
    void this.hooks.trader
      .holdings(saved.filter((vault) => this.hooks.chainReady(vault.chainId)))
      .then((list) => {
        this.holdingsList = list;
      })
      .catch(() => undefined)
      .finally(() => {
        this.holdingsLoading = false;
        this.version++;
        this.hooks.changed();
      });
  }

  /** "Meine Vaults": value, APY now (from the finder) and the buttons; null without any. */
  myVaultsCard(): HTMLElement | null {
    const list = this.holdings();
    if (!list.length) return null;
    const vaults = this.hooks.finder().vaults;
    return h(
      'section',
      { class: 'card my-vaults' },
      h('div', { class: 'row space' }, h('h2', {}, 'Meine Vaults'), h('strong', {}, money(this.holdingsUsd()))),
      h(
        'ul',
        { class: 'wallet-tokens' },
        ...list.map((holding) => {
          const { vault } = holding;
          const listed = vault.poolId ? vaults.find((entry) => entry.id === vault.poolId) : undefined;
          const apy = listed?.apy ?? vault.apy;
          return h(
            'li',
            { class: 'wallet-token my-vault' },
            tokenAvatar(vault.assetSymbol, vault.chainId, vault.asset),
            h(
              'span',
              { class: 'wallet-symbol' },
              h('strong', {}, vault.name),
              h('span', { class: 'small muted' }, `${vault.protocol} · ${chainLabel(vault.chainId)}${apy !== undefined ? ` · APY ${percent(apy)}` : ''}`),
            ),
            h(
              'span',
              { class: 'wallet-values' },
              h('span', { class: 'wallet-usd' }, holding.error ? '–' : holding.usd === undefined ? '…' : money(holding.usd)),
              h(
                'span',
                { class: 'wallet-amount small muted' },
                holding.error ? 'nicht lesbar' : `${formatAmount(holding.assets, vault.assetDecimals)} ${vault.assetSymbol}`,
              ),
            ),
            h(
              'span',
              { class: 'my-vault-actions' },
              h(
                'button',
                { type: 'button', class: 'small-button', onclick: () => this.depositDialog(savedTarget(vault, apy)) },
                'Einzahlen',
              ),
              h('button', { type: 'button', class: 'secondary small-button', onclick: () => this.withdrawDialog(vault) }, 'Abheben'),
            ),
          );
        }),
      ),
      this.holdingsLoading ? h('p', { class: 'small muted' }, 'liest …') : null,
    );
  }

  // ---------------------------------------------------------------- finder

  /** The vault finder: search, groups, kinds, filters and the ranked list. */
  finderCard(): HTMLElement {
    const state = this.hooks.finder();
    const filter = this.filter;
    const set = (patch: Partial<VaultFilter>) => {
      Object.assign(filter, patch);
      this.shown = 25;
      this.version++;
      this.hooks.changed();
    };
    const refresh = h(
      'button',
      {
        type: 'button',
        class: `icon-button${state.loading ? ' spin' : ''}`,
        title: 'Aktualisieren',
        'aria-label': 'Aktualisieren',
        disabled: state.loading || !state.supported,
        onclick: () => this.hooks.refresh(),
      },
      icon('refresh'),
    );
    const groups = h('div', { class: 'segmented groups vault-groups', role: 'group', 'aria-label': 'Token' });
    for (const group of Object.keys(VAULT_GROUP_NAMES) as VaultGroup[]) {
      groups.appendChild(
        h('button', { type: 'button', class: filter.group === group ? 'active' : '', onclick: () => set({ group }) }, VAULT_GROUP_NAMES[group]),
      );
    }
    // quick selections like in the pool finder: the kind, without reward tokens, only what the app can deposit into
    const chip = (label: string, symbol: IconName, on: boolean, toggle: () => void, name = label) =>
      h(
        'button',
        { type: 'button', class: `tag-chip${on ? ' active' : ''}`, 'aria-label': name, 'aria-pressed': String(on), onclick: toggle },
        icon(symbol),
        h('span', {}, label),
      );
    const kindIcons: Record<VaultKind, IconName> = { lending: 'wallet', vault: 'vault', fixed: 'lock' };
    const kinds = h('div', { class: 'tag-chips vault-kinds', role: 'group', 'aria-label': 'Art' });
    kinds.appendChild(
      chip('In der App einzahlbar', 'plus', Boolean(filter.depositOnly), () => set({ depositOnly: !filter.depositOnly }), 'Nur in der App einzahlbar'),
    );
    for (const kind of Object.keys(VAULT_KIND_NAMES) as VaultKind[]) {
      kinds.appendChild(chip(VAULT_KIND_NAMES[kind], kindIcons[kind], filter.kind === kind, () => set({ kind: filter.kind === kind ? undefined : kind })));
    }
    kinds.appendChild(chip('Ohne Reward-Token', 'shield', Boolean(filter.noRewards), () => set({ noRewards: !filter.noRewards })));
    const search = h('input', {
      type: 'search',
      class: 'pool-search',
      placeholder: 'Token, Protokoll oder Chain',
      value: filter.query ?? '',
      autocomplete: 'off',
      autocapitalize: 'characters',
      enterkeyhint: 'search',
      spellcheck: false,
      'aria-label': 'Vaults suchen',
    }) as HTMLInputElement;
    let typing: ReturnType<typeof setTimeout> | undefined;
    search.addEventListener('input', () => {
      clearTimeout(typing);
      typing = setTimeout(() => {
        filter.query = search.value;
        this.shown = 25;
        const list = document.querySelector('.vault-results');
        if (list) list.replaceWith(this.results(state.vaults));
      }, 250);
    });
    search.addEventListener('change', () => {
      if (search.value !== filter.query) set({ query: search.value });
    });
    const chains = [...new Set(state.vaults.map((vault) => vault.chain))].sort((a, b) => a.localeCompare(b));
    const protocols = [...new Set(state.vaults.map((vault) => vault.protocol))].sort((a, b) => a.localeCompare(b));
    const select = (label: string, value: string, options: [string, string][], onPick: (value: string) => void) =>
      h(
        'label',
        { class: 'field' },
        label,
        h(
          'select',
          { 'aria-label': label, onchange: (event: Event) => onPick((event.target as HTMLSelectElement).value) },
          ...options.map(([key, text]) => h('option', { value: key, selected: key === value }, text)),
        ),
      );
    // chain and protocol as pills with the logo of the choice, like in the pool finder
    const slugs = new Map(state.vaults.map((vault) => [vault.protocol, vault.project]));
    const pick = (label: string, logo: string | undefined, fallback: IconName, value: string, options: [string, string][], onPick: (value: string) => void) =>
      h(
        'label',
        { class: `finder-pick${value ? ' chosen' : ''}` },
        logo ? inlineLogo(logo, label === 'Chain' ? undefined : 'dex') : icon(fallback),
        h(
          'select',
          { 'aria-label': label, onchange: (event: Event) => onPick((event.target as HTMLSelectElement).value) },
          ...options.map(([key, text]) => h('option', { value: key, selected: key === value }, text)),
        ),
        icon('down'),
      );
    const sortNames: Record<VaultSort, string> = {
      score: 'Empfohlen (APY × TVL)',
      apy: 'APY jetzt',
      apy30: 'APY Ø 30 Tage',
      base: 'nur Basis-APY',
      tvl: 'TVL',
    };
    const sortLabels: Record<VaultSort, string> = { score: 'Empfohlen', apy: 'APY', apy30: 'Ø 30 T', base: 'Basis', tvl: 'TVL' };
    const current = filter.sort ?? 'score';
    const sorts = h('div', { class: 'segmented compact sorts', role: 'group', 'aria-label': 'Sortierung' });
    for (const sort of Object.keys(sortLabels) as VaultSort[]) {
      const active = current === sort;
      sorts.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: active ? 'active' : '',
            'aria-label': `Sortieren nach ${sortNames[sort]}`,
            'aria-pressed': String(active),
            // a second tap on the chosen order turns it round
            onclick: () => set(active ? { ascending: !filter.ascending } : { sort, ascending: false }),
          },
          sortLabels[sort],
          active && sort !== 'score' ? h('span', { class: 'sort-arrow' }, filter.ascending ? '↑' : '↓') : null,
        ),
      );
    }
    const directionName = filter.ascending ? 'niedrig → hoch' : 'hoch → niedrig';
    const direction = h(
      'button',
      {
        type: 'button',
        class: `sort-direction${filter.ascending ? ' up' : ''}`,
        'aria-label': `Reihenfolge ${directionName}, umdrehen`,
        onclick: () => set({ ascending: !filter.ascending }),
      },
      icon('sort'),
      h('span', {}, filter.ascending ? 'Niedrig zuerst' : 'Hoch zuerst'),
    );
    const chosen = [filter.minTvlUsd ? `TVL ab ${compact(filter.minTvlUsd)}` : 'jede TVL', `${sortNames[current]} ${directionName}`].join(' · ');
    return h(
      'section',
      { class: 'card pool-finder vault-finder' },
      h('div', { class: 'finder-top' }, h('div', { class: 'search-box' }, icon('search'), search), refresh),
      state.error ? h('p', { class: 'alert warn small' }, state.error) : null,
      kinds,
      groups,
      h(
        'div',
        { class: 'finder-picks' },
        pick(
          'Chain',
          filter.chain ? chainLogoUrl(filter.chain) : undefined,
          'globe',
          filter.chain ?? '',
          [['', 'Alle Chains'], ...chains.map((chain): [string, string] => [chain, chain])],
          (chain) => set({ chain: chain || undefined }),
        ),
        pick(
          'Protokoll',
          filter.protocol && slugs.get(filter.protocol) ? protocolLogoUrl(slugs.get(filter.protocol)!) : undefined,
          'vault',
          filter.protocol ?? '',
          [['', 'Alle Protokolle'], ...protocols.map((name): [string, string] => [name, name])],
          (name) => set({ protocol: name || undefined }),
        ),
      ),
      h('div', { class: 'sort-bar' }, sorts),
      h('div', { class: 'list-head' }, h('span', { class: 'small muted' }, filter.depositOnly ? 'Nur Vaults, in die die App einzahlt' : 'Alle Vaults und Märkte'), direction),
      this.hooks.folded(
        'vault-filter',
        `Weitere Filter: ${chosen}`,
        h(
          'div',
          { class: 'pool-filters' },
          select(
            'TVL ab',
            String(filter.minTvlUsd ?? 0),
            [0, 1_000_000, 10_000_000, 100_000_000].map((value): [string, string] => [String(value), value ? compact(value) : 'alle (ab 100 Tsd. $)']),
            (value) => set({ minTvlUsd: Number(value) }),
          ),
          select('Sortieren', current, Object.entries(sortNames) as [string, string][], (sort) => set({ sort: sort as VaultSort })),
          select(
            'Reihenfolge',
            filter.ascending ? 'up' : 'down',
            [
              ['down', 'hoch → niedrig'],
              ['up', 'niedrig → hoch'],
            ],
            (value) => set({ ascending: value === 'up' }),
          ),
        ),
      ),
      this.results(state.vaults),
      h(
        'p',
        { class: 'small muted finder-state' },
        state.updatedAt
          ? `Stand ${dateTime(state.updatedAt)} · ${num(state.vaults.length, 0)} Vaults und Märkte · Quelle DefiLlama`
          : state.loading
            ? 'Die Liste wird geladen …'
            : 'Noch keine Daten.',
      ),
      h(
        'details',
        { class: 'finder-help' },
        h('summary', { class: 'small muted' }, 'Was die Vaults sind'),
        h(
          'p',
          { class: 'small muted' },
          'Ein Vault nimmt einen Token (z. B. USDC) und verleiht ihn oder setzt ihn nach einer Strategie ein; du bekommst ' +
            'Anteile, die mit dem Ertrag wachsen, und kein Impermanent Loss. „Verleihen“: direkt in einen Lending-Markt ' +
            '(Aave, Compound, Fluid). „Vault“: ein Kurator verteilt auf mehrere Märkte oder Strategien (Morpho, Euler, ' +
            'Yearn). „Festzins“: ein fester Zins bis zu einem Datum (Pendle PT).',
        ),
        h(
          'p',
          { class: 'small muted' },
          'Quelle: DefiLlama, bekannte Protokolle ohne KYC auf EVM-Chains, ab 100 Tsd. $ TVL. „Empfohlen“ nimmt die ' +
            'kleinere von APY jetzt und Ø 30 Tage und gewichtet mit dem Geld im Vault. Risiken bleiben: Fehler im Vertrag, ' +
            'Ausfälle von Krediten, und bei starker Nachfrage ist das Geld eines Vaults zeitweise verliehen und nicht sofort ' +
            'abhebbar. Reward-Token (z. B. MORPHO) schwanken im Preis.',
        ),
        h(
          'p',
          { class: 'small muted' },
          '„Einzahlen“ in der App: nur Vaults nach ERC-4626 auf den Chains der App. Die App prüft vorher auf der Chain, ' +
            'dass der Vault den Token aus der Liste verwaltet und Geld hält, rechnet die Anteile vor, simuliert die ' +
            'Einzahlung und gibt nur den Betrag frei.',
        ),
      ),
    );
  }

  private results(vaults: readonly FinderVault[]): HTMLElement {
    const ranked = rankVaults(vaults, this.filter);
    const box = h('div', { class: 'vault-results' });
    if (!ranked.length) {
      box.appendChild(
        h(
          'p',
          { class: 'muted empty-list' },
          vaults.length
            ? this.filter.query
              ? `Kein Vault passt zu „${this.filter.query.trim()}“ mit diesen Filtern.`
              : 'Keine Vaults für diese Auswahl.'
            : this.hooks.finder().loading
              ? 'Lädt …'
              : 'Noch keine Vaults geladen (tippe auf Aktualisieren).',
        ),
      );
      return box;
    }
    const list = h('ol', { class: 'vault-list' });
    for (const vault of ranked.slice(0, this.shown)) list.appendChild(this.row(vault));
    box.appendChild(h('p', { class: 'small muted pool-count' }, `${num(ranked.length, 0)} ${ranked.length === 1 ? 'Vault' : 'Vaults'}`));
    box.appendChild(list);
    if (ranked.length > this.shown) {
      box.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'secondary more-pools',
            onclick: () => {
              this.shown += 25;
              this.version++;
              this.hooks.changed();
            },
          },
          `Mehr anzeigen (${num(ranked.length - this.shown, 0)} weitere)`,
        ),
      );
    }
    return box;
  }

  private row(vault: FinderVault): HTMLElement {
    const steady = vaultSteadyApy(vault);
    const base = vault.apyBase ?? 0;
    const reward = vault.apyReward ?? 0;
    const deposit = vault.deposit && vault.chainId && this.hooks.chainReady(vault.chainId);
    // the APY in its parts like at the pools: interest of the protocol, reward tokens on top
    let split: HTMLElement | null = null;
    if (vault.apyBase !== undefined || reward > 0) {
      const bar = h('div', { class: 'apr-bar', 'aria-hidden': 'true' });
      if (base + reward > 0) {
        const fees = h('span', { class: 'fees' });
        fees.style.width = `${(100 * base) / (base + reward)}%`;
        const rewards = h('span', { class: 'rewards' });
        rewards.style.width = `${(100 * reward) / (base + reward)}%`;
        append(bar, [fees, rewards]);
      }
      split = h(
        'div',
        { class: 'apr-split' },
        bar,
        h(
          'div',
          { class: 'apr-legend small' },
          h('span', { class: 'legend fees' }, `Basis ${percent(base)}`),
          reward > 0 ? h('span', { class: 'legend rewards' }, `Rewards ${percent(reward)}`) : null,
        ),
      );
    }
    const stat = (label: string, value: string, className = '') =>
      h('div', { class: `pool-stat ${className}`.trim() }, h('span', { class: 'pool-stat-label' }, label), h('strong', {}, value));
    const asset = vault.assetSymbol ?? vault.symbol;
    return h(
      'li',
      { class: 'vault' },
      h(
        'div',
        { class: 'pool-head' },
        h('span', { class: 'pool-logos' }, tokenAvatar(asset, vault.networkId, vault.asset)),
        h(
          'div',
          { class: 'pool-name' },
          h('div', { class: 'pool-pair' }, h('strong', {}, vault.name), h('span', { class: 'fee-pill' }, VAULT_KIND_NAMES[vault.kind])),
          h(
            'div',
            { class: 'pool-venue small muted' },
            inlineLogo(protocolLogoUrl(vault.project), 'dex', vault.protocol),
            h('span', { class: 'pool-venue-text' }, `${vault.protocol} · ${vault.chain}`),
          ),
        ),
        h('div', { class: 'pool-apr' }, h('strong', { class: 'good' }, percent(vault.apy)), h('span', { class: 'small muted' }, 'APY')),
      ),
      split,
      h(
        'div',
        { class: 'pool-stats' },
        stat('TVL', compact(vault.tvlUsd)),
        stat('Ø 30 Tage', vault.apyMean30d !== undefined ? percent(steady) : '–'),
        stat('1.000 $ → /Tag', `≈ ${money(vaultDailyPer1000(vault))}`, 'earn'),
        stat('Token', vault.assetSymbol ?? '–'),
        stat('Art', VAULT_KIND_NAMES[vault.kind]),
        stat('Daten', vault.days !== undefined ? `${num(vault.days, 0)} Tage` : '–'),
      ),
      h(
        'div',
        { class: 'pool-actions' },
        deposit
          ? h(
              'button',
              { type: 'button', class: 'small-button vault-deposit', onclick: () => this.depositDialog(finderTarget(vault)) },
              icon('plus'),
              'Einzahlen',
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            class: 'secondary small-button open-pool',
            'aria-label': `Vault bei ${vault.protocol} öffnen`,
            onclick: (event: Event) => void this.openVaultPage(vault, event.currentTarget as HTMLButtonElement),
          },
          'Zum Vault',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'secondary small-button icon-only vault-history',
            'aria-label': 'Verlauf',
            title: 'Verlauf',
            onclick: () => this.hooks.showHistory(vault.id, `Verlauf ${vault.name}`, vault.url),
          },
          icon('clock'),
        ),
      ),
      h(
        'div',
        { class: 'pool-foot small muted' },
        'Quelle: ',
        h('button', { type: 'button', class: 'link', onclick: () => this.hooks.openPage(vault.url) }, 'DefiLlama'),
        deposit ? ' · einzahlbar in der App (ERC-4626)' : '',
      ),
    );
  }

  /** The vault's own page at its protocol (DefiLlama's link), else DefiLlama's page of it. */
  private async openVaultPage(vault: FinderVault, button?: HTMLButtonElement): Promise<void> {
    const label = button?.textContent ?? '';
    if (button) {
      button.disabled = true;
      button.textContent = 'Öffnet …';
    }
    try {
      const url = (await this.hooks.poolDetails.details(vault.id).catch(() => undefined))?.url;
      if (url) this.hooks.openPage(url);
      else this.hooks.openUrl(vault.url);
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = label;
      }
    }
  }

  // ---------------------------------------------------------------- deposit

  private depositDialog(target: Target): void {
    if (!this.hooks.chainReady(target.chainId)) {
      this.hooks.toast(`${chainLabel(target.chainId)} ist in der App nicht eingerichtet (Optionen → Netzwerke).`, true);
      return;
    }
    const status = h('p', { class: 'small muted' }, 'Lese den Vault …');
    const body = h('div', { class: 'create-body' });
    const message = h('p', { class: 'error small' });
    const input = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': 'Betrag', autocomplete: 'off' }) as HTMLInputElement;
    const value = h('p', { class: 'small muted create-value' });
    let info: VaultInfo | undefined;
    input.addEventListener('input', () => {
      if (!info || info.usd === undefined) return;
      const typed = Number(input.value.replace(/\s/g, '').replace(',', '.'));
      value.textContent = Number.isFinite(typed) && typed > 0 ? `≈ ${money(typed * info.usd)}` : '';
    });
    this.hooks.openDialog(
      `Einzahlen · ${target.name}`,
      [
        h(
          'p',
          { class: 'small muted logo-line' },
          target.project ? inlineLogo(protocolLogoUrl(target.project)) : null,
          inlineLogo(chainLogoUrl(target.chainId)),
          `${target.protocol} · ${chainLabel(target.chainId)}${target.apy !== undefined ? ` · APY ${percent(target.apy)}` : ''}`,
        ),
        status,
        body,
        message,
      ],
      'Weiter',
      () => {
        if (!info) return false;
        message.textContent = '';
        const read = info;
        void this.hooks.trader
          .planDeposit(read, input.value)
          .then((plan) => this.confirmDeposit(plan, target))
          .catch((error) => {
            message.textContent = this.hooks.errorText(error);
          });
        return false;
      },
    );
    void (async () => {
      const address = target.address ?? (target.poolId ? (await this.hooks.poolDetails.details(target.poolId)).address : undefined);
      if (!address) throw new Error('DefiLlama nennt keine Adresse dieses Vaults. Bitte auf der Seite des Vaults einzahlen („Zum Vault“).');
      return this.hooks.trader.inspect(target.chainId, address, target.asset);
    })()
      .then((read) => {
        info = read;
        status.textContent = `${read.name} (${read.symbol}) · im Vault ${formatAmount(read.totalAssets, read.asset.decimals)} ${read.asset.symbol}`;
        const max = h('button', { type: 'button', class: 'secondary small-button' }, 'Max');
        max.addEventListener('click', () => {
          input.value = plain(read.balance + (read.ethAvailable ?? 0n), read.asset.decimals);
          input.dispatchEvent(new Event('input'));
        });
        append(body, [
          h(
            'div',
            { class: 'field' },
            h(
              'span',
              { class: 'logo-line' },
              tokenAvatar(read.asset.symbol, read.chainId, read.asset.address),
              `${read.asset.symbol} (im Wallet ${formatAmount(read.balance, read.asset.decimals)}${read.ethAvailable ? ` + ${formatAmount(read.ethAvailable, 18)} ETH` : ''})`,
            ),
            h('div', { class: 'row-input' }, input, max),
          ),
          value,
          read.shares > 0n
            ? h('p', { class: 'small muted' }, `Schon im Vault: ${formatAmount(read.assets, read.asset.decimals)} ${read.asset.symbol}.`)
            : null,
          read.ethAvailable
            ? h('p', { class: 'small muted' }, `ETH zählt mit: die App wandelt es vorher in ${read.asset.symbol} um (etwas bleibt fürs Gas).`)
            : null,
          h('p', { class: 'small muted' }, 'Du bekommst Anteile am Vault; ihr Wert wächst mit dem Ertrag. Abheben jederzeit unter „Meine Vaults“, solange der Vault genug frei hat.'),
        ]);
      })
      .catch((error) => {
        status.textContent = '';
        message.textContent = this.hooks.errorText(error);
      });
  }

  private confirmDeposit(plan: VaultDepositPlan, target: Target): void {
    this.hooks.openDialog(
      'In den Vault einzahlen?',
      [
        ...plan.lines.map((line, index) => h('p', { class: index === 0 ? 'big' : 'small break' }, line)),
        ...plan.warnings.map((warning) => h('p', { class: 'warning small' }, `⚠ ${warning}`)),
        h('p', { class: 'small muted' }, 'Es folgen bis zu drei Transaktionen (Umwandeln, Freigabe, Einzahlen). Bricht eine ab, bleiben die Token im Wallet.'),
      ],
      'Jetzt einzahlen',
      () => {
        void this.hooks.runTrade('In Vault einzahlen', async (progress) => {
          const { info } = plan;
          const result = await this.hooks.trader.deposit(plan, progress);
          this.hooks.book.add({
            chainId: info.chainId,
            address: info.address,
            name: target.name,
            protocol: target.protocol,
            project: target.project,
            poolId: target.poolId,
            asset: info.asset.address,
            assetSymbol: info.asset.symbol,
            assetDecimals: info.asset.decimals,
            shareDecimals: info.decimals,
            apy: target.apy,
          });
          const title = `${formatAmount(plan.amount, info.asset.decimals)} ${info.asset.symbol} in ${target.name} eingezahlt`;
          this.hooks.history.add({ at: Date.now(), chainId: info.chainId, kind: 'vault', title, detail: `${target.protocol} · ${formatAmount(result.shares, info.decimals)} ${info.symbol}`, hash: result.hash, status: 'ok' });
          this.hooks.log.push('meldung', undefined, `Vault: ${title} (${target.protocol}, ${chainLabel(info.chainId)}): ${result.hash}`);
          this.hooks.toast(`${title}.`);
          this.holdingsAt = 0;
          this.loadHoldings();
        });
        return true;
      },
    );
  }

  // ---------------------------------------------------------------- withdraw

  private withdrawDialog(vault: SavedVault): void {
    if (!this.hooks.chainReady(vault.chainId)) {
      this.hooks.toast(`${chainLabel(vault.chainId)} ist in der App nicht eingerichtet (Optionen → Netzwerke).`, true);
      return;
    }
    const status = h('p', { class: 'small muted' }, 'Lese den Vault …');
    const body = h('div', { class: 'create-body' });
    const message = h('p', { class: 'error small' });
    const all = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Alles abheben' }) as HTMLInputElement;
    const input = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': 'Betrag', autocomplete: 'off', disabled: true }) as HTMLInputElement;
    const unwrap = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Als ETH auszahlen' }) as HTMLInputElement;
    all.addEventListener('change', () => {
      input.disabled = all.checked;
    });
    let info: VaultInfo | undefined;
    this.hooks.openDialog(
      `Abheben · ${vault.name}`,
      [h('p', { class: 'small muted' }, `${vault.protocol} · ${chainLabel(vault.chainId)}`), status, body, message],
      'Weiter',
      () => {
        if (!info) return false;
        message.textContent = '';
        const read = info;
        void this.hooks.trader
          .planWithdraw(read, all.checked, input.value, unwrap.checked)
          .then((plan) => this.confirmWithdraw(plan, vault))
          .catch((error) => {
            message.textContent = this.hooks.errorText(error);
          });
        return false;
      },
    );
    void this.hooks.trader
      .inspect(vault.chainId, vault.address)
      .then((read) => {
        info = read;
        status.textContent = `Im Vault: ${formatAmount(read.assets, read.asset.decimals)} ${read.asset.symbol}${read.usd !== undefined ? ` (≈ ${money((Number(read.assets) / 10 ** read.asset.decimals) * read.usd)})` : ''}`;
        append(body, [
          switchRow('Alles abheben', all),
          h('div', { class: 'field' }, h('span', {}, `Betrag in ${read.asset.symbol}`), input),
          read.ethAvailable !== undefined
            ? switchRow('Als ETH auszahlen', unwrap, `${read.asset.symbol} wird danach in ETH umgewandelt`)
            : null,
        ]);
      })
      .catch((error) => {
        status.textContent = '';
        message.textContent = this.hooks.errorText(error);
      });
  }

  private confirmWithdraw(plan: VaultWithdrawPlan, vault: SavedVault): void {
    this.hooks.openDialog(
      'Aus dem Vault abheben?',
      [
        ...plan.lines.map((line, index) => h('p', { class: index === 0 ? 'big' : 'small break' }, line)),
        ...plan.warnings.map((warning) => h('p', { class: 'warning small' }, `⚠ ${warning}`)),
      ],
      'Jetzt abheben',
      () => {
        void this.hooks.runTrade('Aus Vault abheben', async (progress) => {
          const { info } = plan;
          const result = await this.hooks.trader.withdraw(plan, progress);
          const title = `${formatAmount(result.received, info.asset.decimals)} ${info.asset.symbol} aus ${vault.name} abgehoben`;
          this.hooks.history.add({ at: Date.now(), chainId: info.chainId, kind: 'vault', title, detail: vault.protocol, hash: result.hash, status: 'ok' });
          this.hooks.log.push('meldung', undefined, `Vault: ${title} (${vault.protocol}, ${chainLabel(info.chainId)}): ${result.hash}`);
          this.hooks.toast(`${title}.`);
          const left = await this.hooks.trader.inspect(info.chainId, info.address).catch(() => undefined);
          if (left && left.shares === 0n) this.hooks.book.remove(info.chainId, info.address);
          this.holdingsAt = 0;
          this.loadHoldings();
        });
        return true;
      },
    );
  }
}

function finderTarget(vault: FinderVault): Target {
  return {
    chainId: vault.chainId!,
    poolId: vault.id,
    asset: vault.asset,
    name: vault.name,
    protocol: vault.protocol,
    project: vault.project,
    apy: vault.apy,
    networkId: vault.networkId,
  };
}

function savedTarget(vault: SavedVault, apy: number | undefined): Target {
  return {
    chainId: vault.chainId,
    address: vault.address,
    poolId: vault.poolId,
    asset: vault.asset,
    name: vault.name,
    protocol: vault.protocol,
    project: vault.project,
    apy,
  };
}

/** A switch with its label (same as in ui.ts). */
function switchRow(label: string, input: HTMLInputElement, sub?: string): HTMLElement {
  return h(
    'label',
    { class: 'switch' },
    h('span', { class: 'big' }, label, sub ? h('span', { class: 'switch-sub' }, sub) : null),
    input,
    h('span', { class: 'slider' }),
  );
}

/** 1.234.567 -> "1,2 Mio. $". */
function compact(value: number): string {
  if (value >= 1e9) return `${num(value / 1e9, 1)} Mrd. $`;
  if (value >= 1e6) return `${num(value / 1e6, 1)} Mio. $`;
  if (value >= 1e3) return `${num(value / 1e3, 0)} Tsd. $`;
  return `${num(value, 0)} $`;
}

/** An amount for an input field (dot as decimal separator, no grouping). */
function plain(value: bigint, decimals: number): string {
  const text = value.toString().padStart(decimals + 1, '0');
  const whole = text.slice(0, text.length - decimals);
  const fraction = text.slice(text.length - decimals).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}
