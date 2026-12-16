// The ETF finder in the tab "Pools" (switch "ETF"): tokenized ETFs, precious metals and commodities on the chains of
// the app, from the catalog (src/rwa-data.ts: CoinGecko's lists and the tokens of the issuers) with the live price
// and liquidity of GeckoTerminal. "Kaufen" opens the swap with the token as the target, "Pools" the pool finder with
// the token's address.
import { chainInfo, chainLabel } from '../chains.ts';
import {
  RWA_FUND_NOTE,
  RWA_GROUP_NAMES,
  RWA_ISSUERS,
  RWA_KIND_NAMES,
  RWA_TRADABLE_USD,
  RWA_WORLD_NOTE,
  type RwaFilter,
  type RwaGroup,
  type RwaIssuer,
  type RwaListed,
  type RwaMarketRow,
  type RwaSort,
  type RwaToken,
  geckoPoolUrl,
  hiddenIlliquid,
  rankRwa,
  rwaLogoUrl,
} from '../rwa.ts';
import { RWA_SNAPSHOT_DATE, RWA_TOKENS } from '../rwa-data.ts';
import { h, num } from './dom.ts';
import { type IconName, icon } from './icons.ts';
import { chainLogoUrl, inlineLogo, tokenAvatar } from './logos.ts';
import type { RwaMarketState } from './rwa-market.ts';

export interface EtfViewHooks {
  market(): RwaMarketState;
  /** Reads the live data again now. */
  refresh(): void;
  /** Opens the swap with this token as the target. */
  buy(token: RwaToken, market: RwaMarketRow): void;
  /** Opens the pool finder searching for this token. */
  showPools(token: RwaToken, market: RwaMarketRow): void;
  /** A page in the phone's browser. */
  openUrl(url: string): void;
  /** The app can send transactions on this chain. */
  chainReady(chainId: string): boolean;
  changed(): void;
}

const SHOWN_STEP = 25;

export class EtfView {
  /** Changes when the list should be drawn again (part of the tab's signature). */
  version = 0;
  private readonly filter: RwaFilter = { group: 'all', tradableOnly: true, sort: 'liquidity' };
  private shown = SHOWN_STEP;

  constructor(private readonly hooks: EtfViewHooks) {}

  /** Search set from outside (the pool finder's hint). */
  search(query: string, group: RwaGroup = 'all'): void {
    this.filter.query = query;
    this.filter.group = group;
    this.shown = SHOWN_STEP;
    this.version++;
  }

  finderCard(): HTMLElement {
    const state = this.hooks.market();
    const filter = this.filter;
    const set = (patch: Partial<RwaFilter>) => {
      Object.assign(filter, patch);
      this.shown = SHOWN_STEP;
      this.version++;
      this.hooks.changed();
    };
    const refresh = h(
      'button',
      {
        type: 'button',
        class: `icon-button${state.loading ? ' spin' : ''}`,
        title: 'Kurse aktualisieren',
        'aria-label': 'Kurse aktualisieren',
        disabled: state.loading || !state.supported,
        onclick: () => this.hooks.refresh(),
      },
      icon('refresh'),
    );
    const search = h('input', {
      type: 'search',
      class: 'pool-search',
      placeholder: 'ETF, Ticker, Gold, Emittent oder Adresse',
      value: filter.query ?? '',
      autocomplete: 'off',
      enterkeyhint: 'search',
      spellcheck: false,
      'aria-label': 'ETFs suchen',
    }) as HTMLInputElement;
    let typing: ReturnType<typeof setTimeout> | undefined;
    search.addEventListener('input', () => {
      clearTimeout(typing);
      typing = setTimeout(() => {
        filter.query = search.value;
        this.shown = SHOWN_STEP;
        const list = document.querySelector('.etf-results');
        if (list) list.replaceWith(this.results());
      }, 250);
    });
    search.addEventListener('change', () => {
      if (search.value !== filter.query) set({ query: search.value });
    });
    const groups = h('div', { class: 'segmented groups wide etf-groups', role: 'group', 'aria-label': 'Art' });
    for (const group of Object.keys(RWA_GROUP_NAMES) as RwaGroup[]) {
      groups.appendChild(
        h(
          'button',
          { type: 'button', class: filter.group === group ? 'active' : '', 'aria-pressed': String(filter.group === group), onclick: () => set({ group }) },
          RWA_GROUP_NAMES[group],
        ),
      );
    }
    const chip = (label: string, symbol: IconName, on: boolean, toggle: () => void, name = label) =>
      h(
        'button',
        { type: 'button', class: `tag-chip${on ? ' active' : ''}`, 'aria-label': name, 'aria-pressed': String(on), onclick: toggle },
        icon(symbol),
        h('span', {}, label),
      );
    const chips = h(
      'div',
      { class: 'tag-chips etf-chips', role: 'group', 'aria-label': 'Auswahl' },
      chip('Handelbar', 'wave', Boolean(filter.tradableOnly), () => set({ tradableOnly: !filter.tradableOnly }), 'Nur handelbare'),
      chip('Edelmetalle', 'medal', filter.group === 'metals', () => set({ group: filter.group === 'metals' ? 'all' : 'metals' })),
      chip('S&P 500', 'trend', /s&p 500/i.test(filter.query ?? ''), () => {
        const on = /s&p 500/i.test(filter.query ?? '');
        set({ query: on ? '' : 'S&P 500', group: on ? filter.group : 'all' });
      }),
    );
    const chains = [...new Set(RWA_TOKENS.flatMap((token) => token.chains.map((chain) => chain.chainId)))].sort((a, b) =>
      chainLabel(a).localeCompare(chainLabel(b)),
    );
    const issuers = [...new Set(RWA_TOKENS.map((token) => token.issuer))].sort((a, b) => RWA_ISSUERS[a].name.localeCompare(RWA_ISSUERS[b].name));
    const pick = (label: string, logo: string | undefined, fallback: IconName, value: string, options: [string, string][], onPick: (value: string) => void) =>
      h(
        'label',
        { class: `finder-pick${value ? ' chosen' : ''}` },
        logo ? inlineLogo(logo) : icon(fallback),
        h(
          'select',
          { 'aria-label': label, onchange: (event: Event) => onPick((event.target as HTMLSelectElement).value) },
          ...options.map(([key, text]) => h('option', { value: key, selected: key === value }, text)),
        ),
        icon('down'),
      );
    const sortNames: Record<RwaSort, string> = { liquidity: 'Liquidität', volume: 'Volumen 24 h', marketcap: 'Marktwert', name: 'Name' };
    const sortLabels: Record<RwaSort, string> = { liquidity: 'Liquidität', volume: 'Volumen', marketcap: 'Marktwert', name: 'Name' };
    const current = filter.sort ?? 'liquidity';
    const sorts = h('div', { class: 'segmented compact sorts', role: 'group', 'aria-label': 'Sortierung' });
    for (const sort of Object.keys(sortLabels) as RwaSort[]) {
      const active = current === sort;
      sorts.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: active ? 'active' : '',
            'aria-label': `Sortieren nach ${sortNames[sort]}`,
            'aria-pressed': String(active),
            onclick: () => set(active ? { ascending: !filter.ascending } : { sort, ascending: sort === 'name' }),
          },
          sortLabels[sort],
          active ? h('span', { class: 'sort-arrow' }, filter.ascending ? '↑' : '↓') : null,
        ),
      );
    }
    const live = state.live.size > 0;
    return h(
      'section',
      { class: 'card pool-finder etf-finder' },
      h('div', { class: 'finder-top' }, h('div', { class: 'search-box' }, icon('search'), search), refresh),
      state.error ? h('p', { class: 'alert warn small' }, state.error) : null,
      chips,
      groups,
      filter.group === 'world' ? h('p', { class: 'alert info small etf-world-note' }, RWA_WORLD_NOTE) : null,
      h(
        'div',
        { class: 'finder-picks' },
        pick(
          'Chain',
          filter.chain ? chainLogoUrl(filter.chain) : undefined,
          'globe',
          filter.chain ?? '',
          [['', 'Alle Chains'], ...chains.map((chain): [string, string] => [chain, chainLabel(chain)])],
          (chain) => set({ chain: chain || undefined }),
        ),
        pick(
          'Emittent',
          undefined,
          'shield',
          filter.issuer ?? '',
          [['', 'Alle Emittenten'], ...issuers.map((issuer): [string, string] => [issuer, RWA_ISSUERS[issuer].name])],
          (issuer) => set({ issuer: (issuer || undefined) as RwaIssuer | undefined }),
        ),
      ),
      h('div', { class: 'sort-bar' }, sorts),
      this.results(),
      h(
        'p',
        { class: 'small muted finder-state' },
        state.loading
          ? `Kurse werden geladen (${num(state.done, 0)} von ${num(state.total, 0)}) …`
          : live && state.updatedAt
            ? `Kurse und Liquidität von GeckoTerminal, Stand ${new Date(state.updatedAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}`
            : `Liquidität vom ${RWA_SNAPSHOT_DATE.split('-').reverse().join('.')} (Kurse noch nicht geladen)`,
        ` · ${num(RWA_TOKENS.length, 0)} Token aus den Listen von CoinGecko und der Emittenten`,
      ),
      h(
        'details',
        { class: 'finder-help' },
        h('summary', { class: 'small muted' }, 'Was tokenisierte ETFs sind'),
        h('p', { class: 'small muted' }, RWA_FUND_NOTE),
        h(
          'p',
          { class: 'small muted' },
          'Edelmetalle: Ein Gold-Token wie PAXG oder XAUt steht für eine Feinunze in einem Tresor des Emittenten und lässt ' +
            'sich dort einlösen; auch hier hältst du eine Forderung, kein Metall im eigenen Besitz.',
        ),
        h(
          'p',
          { class: 'small muted' },
          `„Handelbar“: auf einer Chain der App mindestens ${compact(RWA_TRADABLE_USD)} Liquidität in DEX-Pools. Die meisten ` +
            'Token werden vor allem beim Emittenten oder auf Solana gehandelt; auf den DEXen der App ist bei kleiner ' +
            'Liquidität schon ein Kauf von einigen hundert Dollar teuer (die App zeigt den Kurs vor dem Tausch). Nur über ' +
            'die Adresse aus der Liste: Es gibt Fälschungen mit den Namen echter ETFs.',
        ),
      ),
    );
  }

  private results(): HTMLElement {
    const state = this.hooks.market();
    const listed = rankRwa(this.filter, state.live, chainLabel);
    const box = h('div', { class: 'etf-results' });
    const hidden = hiddenIlliquid(this.filter, state.live, chainLabel);
    if (!listed.length) {
      box.appendChild(
        h(
          'p',
          { class: 'muted empty-list' },
          this.filter.query ? `Nichts passt zu „${this.filter.query.trim()}“ mit diesen Filtern.` : 'Nichts für diese Auswahl.',
          hidden ? ` ${num(hidden, 0)} ohne nennenswerte Liquidität sind ausgeblendet (Chip „Handelbar“).` : '',
        ),
      );
      return box;
    }
    box.appendChild(
      h(
        'p',
        { class: 'small muted pool-count' },
        `${num(listed.length, 0)} ${listed.length === 1 ? 'Token' : 'Token'}`,
        hidden ? ` · ${num(hidden, 0)} ohne Liquidität ausgeblendet` : '',
      ),
    );
    const list = h('ol', { class: 'etf-list' });
    for (const entry of listed.slice(0, this.shown)) list.appendChild(this.row(entry));
    box.appendChild(list);
    if (listed.length > this.shown) {
      box.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'secondary more-pools',
            onclick: () => {
              this.shown += SHOWN_STEP;
              this.version++;
              this.hooks.changed();
            },
          },
          `Mehr anzeigen (${num(listed.length - this.shown, 0)} weitere)`,
        ),
      );
    }
    return box;
  }

  private row(entry: RwaListed): HTMLElement {
    const { token, markets } = entry;
    const best = markets[0]!;
    const issuer = RWA_ISSUERS[token.issuer];
    const price = markets.find((market) => market.priceUsd !== undefined)?.priceUsd;
    const stat = (label: string, value: string, className = '') =>
      h('div', { class: `pool-stat ${className}`.trim() }, h('span', { class: 'pool-stat-label' }, label), h('strong', {}, value));
    const tradable = best.liquidityUsd >= 1_000 && this.hooks.chainReady(best.chainId);
    const chainRows = markets.slice(0, 4).map((market) =>
      h(
        'li',
        { class: 'etf-market' },
        inlineLogo(chainLogoUrl(market.chainId)) ?? '',
        h('span', { class: 'etf-market-chain' }, chainLabel(market.chainId)),
        h('span', { class: `etf-market-liq${market.liquidityUsd >= RWA_TRADABLE_USD ? ' good' : ''}` }, market.liquidityUsd > 0 ? compact(market.liquidityUsd) : 'keine Liquidität'),
        market.pool && geckoPoolUrl(market.chainId, market.pool.address)
          ? h(
              'button',
              {
                type: 'button',
                class: 'link etf-market-pool',
                'aria-label': `Pool ${market.pool.name} auf GeckoTerminal`,
                onclick: () => this.hooks.openUrl(geckoPoolUrl(market.chainId, market.pool!.address)!),
              },
              market.pool.name.replace(/\s+\d+(?:[.,]\d+)?\s*%$/, ''),
            )
          : null,
      ),
    );
    return h(
      'li',
      // the key keeps an opened note with its token when the list is sorted anew (page-memory.ts)
      { class: 'etf', 'data-key': token.id },
      h(
        'div',
        { class: 'pool-head' },
        h('span', { class: 'pool-logos' }, tokenAvatar(token.symbol, best.chainId, best.address, rwaLogoUrl(token))),
        h(
          'div',
          { class: 'pool-name' },
          h('div', { class: 'pool-pair' }, h('strong', {}, token.symbol), h('span', { class: 'fee-pill' }, RWA_KIND_NAMES[token.kind])),
          h('div', { class: 'pool-venue small muted' }, h('span', { class: 'pool-venue-text' }, token.name)),
        ),
        h(
          'div',
          { class: 'pool-apr' },
          h('strong', {}, price !== undefined ? usd(price) : '–'),
          h('span', { class: 'small muted' }, price !== undefined ? 'Kurs' : 'kein Kurs'),
        ),
      ),
      h(
        'div',
        { class: 'pool-stats' },
        stat('Liquidität', best.liquidityUsd > 0 ? compact(best.liquidityUsd) : '–', best.liquidityUsd >= RWA_TRADABLE_USD ? 'earn' : ''),
        stat('Volumen 24 h', entry.volumeUsd > 0 ? compact(entry.volumeUsd) : '–'),
        stat('Marktwert', token.marketCapUsd ? compact(token.marketCapUsd) : '–'),
        stat('Emittent', issuer.name),
        stat(issuer.fund ? 'Folgt' : 'Art', token.ticker ?? RWA_KIND_NAMES[token.kind]),
        stat('Chains', num(token.chains.length, 0)),
      ),
      h('ul', { class: 'etf-markets', 'aria-label': 'Chains' }, ...chainRows),
      h(
        'div',
        { class: 'pool-actions' },
        tradable
          ? h(
              'button',
              { type: 'button', class: 'small-button etf-buy', 'aria-label': `${token.symbol} kaufen`, onclick: () => this.hooks.buy(token, best) },
              icon('swap'),
              'Kaufen',
            )
          : null,
        best.liquidityUsd > 0
          ? h(
              'button',
              { type: 'button', class: 'secondary small-button etf-pools', 'aria-label': `Pools mit ${token.symbol}`, onclick: () => this.hooks.showPools(token, best) },
              'Pools',
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            class: 'secondary small-button icon-only etf-explorer',
            'aria-label': 'Vertrag im Explorer',
            title: 'Vertrag im Explorer',
            onclick: () => {
              const explorer = chainInfo(best.chainId)?.explorer;
              if (explorer) this.hooks.openUrl(`${explorer}/token/${best.address}`);
            },
          },
          icon('external'),
        ),
      ),
      h(
        'details',
        { class: 'etf-issuer' },
        h('summary', { class: 'small muted' }, `Emittent ${issuer.name}: was der Token ist`),
        h('p', { class: 'small muted' }, issuer.note),
        h(
          'p',
          { class: 'small muted' },
          'Quellen: ',
          h('button', { type: 'button', class: 'link', onclick: () => this.hooks.openUrl(`https://www.coingecko.com/de/munze/${token.id}`) }, 'CoinGecko'),
          issuer.url ? ' · ' : '',
          issuer.url ? h('button', { type: 'button', class: 'link', onclick: () => this.hooks.openUrl(issuer.url!) }, issuer.name) : null,
        ),
      ),
    );
  }
}

/** A price: cents for small, no cents for big values. */
function usd(value: number): string {
  return value >= 10_000 ? `${num(value, 0)} $` : value >= 1 ? `${num(value, 2)} $` : `${num(value, 4)} $`;
}

/** 1.234.567 -> "1,2 Mio. $". */
function compact(value: number): string {
  if (value >= 1e9) return `${num(value / 1e9, 1)} Mrd. $`;
  if (value >= 1e6) return `${num(value / 1e6, 1)} Mio. $`;
  if (value >= 1e3) return `${num(value / 1e3, 0)} Tsd. $`;
  return `${num(value, 0)} $`;
}
