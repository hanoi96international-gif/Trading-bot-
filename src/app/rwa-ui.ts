// The ETF finder in the tab "Pools" (switch "ETFs & Aktien"): tokenized ETFs, index tokens (baskets of coins or
// stocks), precious metals and commodities on the chains of the app, from the catalog (src/rwa-data.ts: CoinGecko's
// lists, the tokens of the issuers and the baskets read from the index tokens' contracts) with the live price and
// liquidity of GeckoTerminal, and the tokenized stocks (src/stock-tokens.ts; live from DexScreener, on Solana from
// Jupiter), with those of Coinbase the app finds itself. Each token shows its pools that earn (the pool finder's APR)
// with "Im Bot anlegen"; "Kaufen" opens the swap with the token as the target, "Pools" the pool finder with the token's
// address. Below, the card "Auf Hyperliquid": the stock, index, ETF, commodity, currency and interest-rate markets of
// Hyperliquid (perps of the HIP-3 DEXes, stock, fund and gold tokens on HyperCore), only shown, with the same group and
// search.
import { symbolOn } from '../buyable.ts';
import { chainInfo, chainLabel } from '../chains.ts';
import {
  RWA_FUND_NOTE,
  RWA_GROUP_NAMES,
  RWA_ISSUERS,
  RWA_KIND_NAMES,
  RWA_SOLANA,
  RWA_STOCK_NOTE,
  RWA_TOKENS,
  RWA_TRADABLE_USD,
  RWA_WORLD_NOTE,
  type RwaFilter,
  type RwaGroup,
  type RwaIssuer,
  type RwaListed,
  type RwaMarketRow,
  type RwaLive,
  type RwaSolanaRow,
  type RwaTraders,
  type RwaSort,
  type RwaToken,
  geckoPoolUrl,
  hiddenIlliquid,
  leverageNote,
  onlyLearned,
  rankRwa,
  rwaLogoUrl,
  rwaProviders,
  rwaTokenAt,
} from '../rwa.ts';
import { RWA_SNAPSHOT_DATE } from '../rwa-data.ts';
import { HL_FUND_TYPE_NAMES, type HlMarket, type HlUnit, hlChange, hlFundingYearly, hlTradeUrl, rankHlMarkets } from '../hyperliquid-funds.ts';
import { type FundPool, fundPools, fundsListed, sp500Funds, worldAsked } from '../etf-pools.ts';
import type { UnmanagedPool } from '../pool-directory.ts';
import { ETF_POOL_MIN_TVL, ETF_POOL_SMALL_TVL, type EarningPool, FINDER_RANGES, type FinderPool, type GaugeAprs, type PoolEarns, WINDOW_NAMES, earningPools, earnsText, earnsThat, isGamble, shownWindow, tokensOf } from '../pools.ts';
import { feeStrips } from './hook-fee-ui.ts';
import { toneOf } from '../signed.ts';
import { append, compactDollars, compactUsd, dotted, h, num, percent, priceMoney, scrollPage } from './dom.ts';
import { headButton, moreSection } from './position-card.ts';
import { later } from './stages.ts';
import { unmanagedBox } from './unmanaged-ui.ts';
import { FilterPanel, earnsPick, finderField, finderPick, listHead, refreshButton, showReading, sortBar, tagChip } from './finder-controls.ts';
import { icon } from './icons.ts';
import { chainLogoUrl, dexLogoUrl, inlineLogo, pairLogos, tokenAvatar } from './logos.ts';
import type { HlFundsState } from './hl-funds.ts';
import type { RwaMarketState } from './rwa-market.ts';
import { rangeStrip } from './range-apr-ui.ts';
import { assetLogoUrl, stockTokenAt, stockTokens } from '../stock-tokens.ts';
import { TOKEN_LIST_DATE } from '../token-list.ts';
import { pipsText } from '../uniswap-v4.ts';
import { SOLSCAN } from './solana-ui.ts';
import type { StockMarketState } from './stock-market.ts';

export interface EtfViewHooks {
  market(): RwaMarketState;
  /** Live data of the stocks and of everything on Solana. */
  stocks(): StockMarketState;
  /** Reads it if it is older than an hour. */
  loadStocks(): void;
  /** Reads the live data again now. */
  refresh(): void;
  /** Opens the swap with this token as the target. */
  buy(token: RwaToken, market: RwaMarketRow): void;
  /** Opens the tab Swap at "Solana" with this token (its mint) as the target. */
  buySolana(token: RwaToken, mint: string): void;
  /** A savings plan that buys this token, on the chain where the wallet can pay for it. */
  savingsPlan(token: RwaToken): void;
  /** Pools of this token on Orca, Raydium and Meteora, to open a position there. */
  solanaPools(token: RwaToken, mint: string): void;
  /** Opens the pool finder searching for this token. */
  showPools(token: RwaToken): void;
  /** Its pools the bot cannot manage. */
  unmanaged(token: RwaToken): readonly UnmanagedPool[];
  /** A page in the phone's browser. */
  openUrl(url: string): void;
  /** The app can send transactions on this chain. */
  chainReady(chainId: string): boolean;
  /** Pools of the pool finder with this token that the bot can manage (on any of the token's chains). */
  pools(token: RwaToken): readonly FinderPool[];
  /** Looks whether the token has pools the lists do not have yet; they join by themselves. */
  lookUpPools(token: RwaToken): void;
  /** The pool finder reads its lists right now. */
  poolsLoading(): boolean;
  /** The pools now drawn (with their tokens the app reads what it cannot know from the lists). */
  poolsShown(pools: readonly FinderPool[]): void;
  /** What a new position gets in one of them by its range, as far as it is read (range-apr-ui.ts). */
  rangeAprs(pool: FinderPool): GaugeAprs | 'reading' | 'unread' | undefined;
  /** Jupiter's logo of a token on Solana, once it has been read. */
  logoOf(mint: string): string | undefined;
  /** Reads the pool finder's lists if they are old: the APR of the tokens' pools comes from there. */
  loadPools(): void;
  /** Hyperliquid's stock, index, ETF, commodity, currency and interest-rate markets. */
  hl(): HlFundsState;
  /** Reads Hyperliquid's markets if they are older than 15 minutes. */
  loadHl(): void;
  /** "Im Bot anlegen" in one of the token's pools. */
  createPosition(pool: FinderPool): void;
  /** The pool's page. */
  openPool(pool: FinderPool): void;
  changed(): void;
}

const sortNames: Record<RwaSort, string> = { liquidity: 'Liquidität', apr: 'APR', volume: 'Volumen 24 h', marketcap: 'Marktwert', name: 'Name' };
const SHOWN_STEP = 25;
/** Below this a token has a pool in name only: no buying, and the card says so. */
const MIN_POOL_USD = 1_000;
/** "Solana" too, which is no chain of the EVM kind. */
const placeLabel = (chainId: string): string => (chainId === RWA_SOLANA ? 'Solana' : chainLabel(chainId));
/** Pools that earn shown at first, above the tokens. */
const POOLS_FIRST = 5;
/** Markets of Hyperliquid shown at first … */
const HL_FIRST = 10;
/** … and more with each tap (there are over 200). */
const HL_MORE = 25;
/** Below this volume of a day the last price of a token on HyperCore can be days old (a perp follows its oracle). */
const HL_QUIET_USD = 1_000;

/** What traders take for a token without a pool, for its card. */
function tradersText(traders: RwaTraders): string {
  const hours = traders.hours ? 'nur zu US-Börsenzeiten, Mo–Fr etwa 15:30 bis 22 Uhr' : '';
  const cost = traders.lossPercent !== undefined ? `kaufen und wieder verkaufen kostet etwa ${num(traders.lossPercent, 2)}\u00a0%` : '';
  return ` zum festen Preis (${[cost, hours].filter(Boolean).join(', ')})`;
}

export class EtfView {
  /** Changes when the list should be drawn again (part of the tab's signature). */
  version = 0;
  // all tokens by default, the traded ones first: most ETFs (all of Europe's) have no DEX pool yet, and a list that hid
  // them looked as if they did not exist
  private readonly filter: RwaFilter = { group: 'all', tradableOnly: false, sort: 'liquidity' };
  private shown = SHOWN_STEP;
  private readonly panel = new FilterPanel();
  private hlShown = HL_FIRST;
  private allPools = false;
  /** The DEX chosen for "Pools nach APR" (empty: all). */
  private poolDex = '';
  /** What the pools of "Pools nach APR" are to earn (undefined: all). */
  private poolEarns?: PoolEarns;

  constructor(private readonly hooks: EtfViewHooks) {}

  private merged?: { funds: ReadonlyMap<string, RwaLive>; stocks: ReadonlyMap<string, RwaLive>; size: number; live: ReadonlyMap<string, RwaLive> };

  /** The live data of both sources (the catalog's map grows while it is read). */
  private live(): ReadonlyMap<string, RwaLive> {
    const funds = this.hooks.market().live;
    const stocks = this.hooks.stocks().live;
    if (this.merged?.funds !== funds || this.merged.stocks !== stocks || this.merged.size !== funds.size) {
      this.merged = { funds, stocks, size: funds.size, live: new Map([...funds, ...stocks]) };
    }
    return this.merged.live;
  }

  private listed?: { found: readonly RwaToken[]; catalog: readonly RwaToken[]; tokens: readonly RwaToken[] };

  /** Everything the tab lists: the catalog's funds, metals and commodities, the stocks, and what the app found itself. */
  private tokens(): readonly RwaToken[] {
    const { found } = this.hooks.stocks();
    // (the catalog grows when the directory of pools names a new token)
    if (this.listed?.found !== found || this.listed.catalog !== RWA_TOKENS) this.listed = { found, catalog: RWA_TOKENS, tokens: [...RWA_TOKENS, ...stockTokens(), ...found] };
    return this.listed.tokens;
  }

  /** APR of a token's best pool (for the choice "Mit Ertrag" and the order by APR). */
  private readonly aprOf = (token: RwaToken): number | undefined => earningPools(this.hooks.pools(token))[0]?.apr;

  /** Search set from outside (the pool finder's hint). */
  search(query: string, group: RwaGroup = 'all'): void {
    this.filter.query = query;
    this.filter.group = group;
    this.shown = SHOWN_STEP;
    this.hlShown = HL_FIRST;
    this.version++;
  }

  private setFilter(patch: Partial<RwaFilter>): void {
    Object.assign(this.filter, patch);
    this.shown = SHOWN_STEP;
    this.hlShown = HL_FIRST;
    this.allPools = false;
    this.version++;
    this.hooks.changed();
  }

  finderCard(): HTMLElement {
    const state = this.hooks.market();
    const filter = this.filter;
    // the APR of the pools comes from the pool finder's lists
    this.hooks.loadPools();
    this.hooks.loadStocks();
    this.hooks.loadHl();
    const set = (patch: Partial<RwaFilter>) => this.setFilter(patch);
    const refresh = refreshButton('Kurse aktualisieren', state, () => this.hooks.refresh());
    const search = h('input', {
      type: 'search',
      class: 'pool-search',
      placeholder: 'ETF oder Aktie',
      value: filter.query ?? '',
      autocomplete: 'off',
      enterkeyhint: 'search',
      spellcheck: false,
      'aria-label': 'ETFs suchen',
    }) as HTMLInputElement;
    const applySearch = () => {
      filter.query = search.value;
      this.shown = SHOWN_STEP;
      this.hlShown = HL_FIRST;
      this.allPools = false;
      this.refreshResults();
    };
    let typing: ReturnType<typeof setTimeout> | undefined;
    search.addEventListener('input', () => {
      clearTimeout(typing);
      typing = setTimeout(applySearch, 250);
    });
    // leaving the field by a tap on a button: only the list is drawn anew, else the tap would be lost
    search.addEventListener('change', () => {
      // the timer of the last key would fold a list again that was opened ("Mehr") right after Enter
      clearTimeout(typing);
      if (search.value !== (filter.query ?? '')) applySearch();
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
    const chips = h(
      'div',
      { class: 'tag-chips etf-chips', role: 'group', 'aria-label': 'Auswahl' },
      tagChip('Handelbar', 'wave', Boolean(filter.tradableOnly), () => set({ tradableOnly: !filter.tradableOnly }), 'Nur handelbare'),
      tagChip('Mit Ertrag', 'sprout', Boolean(filter.withYield), () => set({ withYield: !filter.withYield }), 'Nur mit Pool, der Ertrag bringt'),
      ...([['KI', 'Künstliche Intelligenz'], ['Quanten', 'Quanten']] as const).map(([label, query]) => {
        const on = (filter.query ?? '').trim().toLowerCase() === query.toLowerCase();
        return tagChip(label, 'layers', on, () => set({ query: on ? '' : query, group: on ? filter.group : 'all' }), `Fonds und Aktien zu ${query}`);
      }),
      tagChip('Krypto-Körbe', 'dice', filter.group === 'index', () => set({ group: filter.group === 'index' ? 'all' : 'index' })),
      tagChip('Edelmetalle', 'medal', filter.group === 'metals', () => set({ group: filter.group === 'metals' ? 'all' : 'metals' })),
      tagChip('S&P 500', 'trend', /s&p 500/i.test(filter.query ?? ''), () => {
        const on = /s&p 500/i.test(filter.query ?? '');
        set({ query: on ? '' : 'S&P 500', group: on ? filter.group : 'all' });
      }),
    );
    const tokens = this.tokens();
    const chains = [RWA_SOLANA, ...new Set(tokens.flatMap((token) => token.chains.map((chain) => chain.chainId)))].sort((a, b) =>
      placeLabel(a).localeCompare(placeLabel(b)),
    );
    const issuers = [...new Set(tokens.map((token) => token.issuer))].sort((a, b) => RWA_ISSUERS[a].name.localeCompare(RWA_ISSUERS[b].name));
    const providers = rwaProviders();
    const sortLabels: Record<RwaSort, string> = { liquidity: 'Liquidität', apr: 'APR', volume: 'Volumen', marketcap: 'Marktwert', name: 'Name' };
    const current = filter.sort ?? 'liquidity';
    const more = this.panel.parts(
      [
        ...(filter.issuer ? [{ label: `Emittent ${RWA_ISSUERS[filter.issuer].name}`, clear: () => set({ issuer: undefined }) }] : []),
        ...(filter.tradableOnly ? [{ label: 'Handelbar', clear: () => set({ tradableOnly: false }) }] : []),
        ...(filter.withYield ? [{ label: 'Mit Ertrag', clear: () => set({ withYield: false }) }] : []),
      ],
      chips,
      sortBar<RwaSort>({
        sorts: (Object.keys(sortLabels) as RwaSort[]).map((sort): [RwaSort, string, string] => [sort, sortLabels[sort], sortNames[sort]]),
        current,
        ascending: Boolean(filter.ascending),
        onSort: (sort) => set({ sort, ascending: sort === 'name' }),
        onTurn: () => set({ ascending: !filter.ascending }),
      }),
      h(
        'div',
        { class: 'pool-filters' },
        finderField(
          'Emittent',
          filter.issuer ?? '',
          [['', 'Alle Emittenten'], ...issuers.map((issuer): [string, string] => [issuer, RWA_ISSUERS[issuer].name])],
          (issuer) => set({ issuer: (issuer || undefined) as RwaIssuer | undefined }),
        ),
      ),
    );
    const stocks = this.hooks.stocks();
    return h(
      'section',
      { class: 'card pool-finder etf-finder' },
      h('div', { class: 'finder-top' }, h('div', { class: 'search-box' }, icon('search'), search), more.button, refresh),
      state.error ? h('p', { class: 'alert warn small' }, state.error) : null,
      stocks.error ? h('p', { class: 'alert warn small' }, stocks.error) : null,
      more.panel,
      groups,
      filter.group === 'world' ? h('p', { class: 'alert info small etf-world-note' }, RWA_WORLD_NOTE) : null,
      h(
        'div',
        { class: 'finder-picks' },
        finderPick(
          'Chain',
          filter.chain && chainLogoUrl(filter.chain) ? inlineLogo(chainLogoUrl(filter.chain)) : icon('globe'),
          filter.chain ?? '',
          [['', 'Alle Chains'], ...chains.map((chain): [string, string] => [chain, placeLabel(chain)])],
          (chain) => set({ chain: chain || undefined }),
        ),
        finderPick(
          'Fonds',
          icon('layers'),
          filter.provider ?? '',
          [['', 'Alle Fonds'], ...providers.map((provider): [string, string] => [provider, provider])],
          (provider) => set({ provider: provider || undefined }),
        ),
      ),
      more.chips,
      this.results(),
      h('p', { class: 'small muted finder-state' }, this.stateLine()),
      h(
        'details',
        { class: 'finder-help' },
        h('summary', { class: 'small muted' }, 'Was tokenisierte ETFs und Aktien sind'),
        h('p', { class: 'small muted' }, RWA_FUND_NOTE),
        h('p', { class: 'small muted' }, RWA_STOCK_NOTE),
        h(
          'p',
          { class: 'small muted' },
          'Aktien stehen hier ab 5.000 $ Liquidität auf den EVM-Chains und ab 1.000 $ auf Solana. Die Emittenten bieten ' +
            'Tausende weitere an, die an keinem DEX gehandelt werden. Neue Token von Coinbase sucht die App einmal am Tag ' +
            'selbst auf Base (ab 1.000 $ Liquidität); die der anderen Emittenten kommen mit dem nächsten Update, bis dahin ' +
            'findet der Swap sie über die Adresse. Fonds nur für zugelassene Anleger (etwa BUIDL von BlackRock) fehlen mit ' +
            'Absicht: Du könntest sie nicht kaufen.',
        ),
        h(
          'p',
          { class: 'small muted' },
          'Edelmetalle: Ein Gold-Token wie PAXG oder XAUt steht für eine Feinunze in einem Tresor des Emittenten und lässt ' +
            'sich dort einlösen; auch hier hältst du eine Forderung, kein Metall im eigenen Besitz.',
        ),
        h(
          'p',
          { class: 'small muted' },
          '„Fonds“ ist der Anbieter des ETFs (iShares, SPDR, Vanguard, 21Shares …), „Emittent“ der Herausgeber des Tokens ' +
            '(Ondo, xStocks, Robinhood …): Denselben ETF gibt es oft von mehreren Emittenten, auf verschiedenen Chains.',
        ),
        h(
          'p',
          { class: 'small muted' },
          '„Mit Ertrag“: Token mit einem Pool, den der Bot verwalten kann, ab ' +
            `${compactDollars(ETF_POOL_MIN_TVL)} TVL. Die APR kommt aus dem Pool-Finder (Ø 30 Tage, wo es ihn gibt, ` +
            'sonst die letzten Tage). Einzahlen geht auch nur mit dem ETF-Token: Die App tauscht den passenden Teil in den ' +
            'anderen Token. Einseitiges Staking mit Zins gibt es für ETF-Token nicht: Lending-Märkte wie Aave oder Morpho ' +
            'nehmen Gold- und Aktien-Token nur als Sicherheit, ohne Zins.',
        ),
        h(
          'p',
          { class: 'small muted' },
          `„Handelbar“ zeigt nur Token mit mindestens ${compactDollars(RWA_TRADABLE_USD)} Liquidität in DEX-Pools auf einer Chain ` +
            'der App oder auf Solana. Die meisten Token werden vor allem beim Emittenten gehandelt (so alle europäischen ' +
            'ETFs): Sie stehen ohne den Chip unten in der Liste, mit dem Hinweis, wo man sie bekommt. Auf den DEXen der App ' +
            'ist bei kleiner Liquidität schon ein Kauf von einigen hundert Dollar teuer (die App zeigt den Kurs vor dem ' +
            'Tausch). Nur über die Adresse aus der Liste: Es gibt Fälschungen mit den Namen echter ETFs.',
        ),
      ),
    );
  }

  /** The lists alone, drawn again (the search above them keeps its focus). */
  refreshResults(): void {
    document.querySelector('.etf-results')?.replaceWith(this.results());
    document.querySelector('.hl-card')?.replaceWith(this.hlCard());
  }

  /** Where the reading of the prices stands, while the search has the focus. */
  refreshReading(): void {
    showReading(document, this.hooks.market(), { 'finder-state': this.stateLine() });
  }

  private stateLine(): string {
    const state = this.hooks.market();
    const stocks = this.hooks.stocks();
    const count = stockTokens().length + stocks.found.length;
    return (
      (state.loading
        ? `Kurse werden geladen (${num(state.done, 0)} von ${num(state.total, 0)}) …`
        : state.live.size > 0 && state.updatedAt
          ? `Kurse und Liquidität von GeckoTerminal, Stand ${new Date(state.updatedAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}`
          : `Liquidität vom ${RWA_SNAPSHOT_DATE.split('-').reverse().join('.')} (Kurse noch nicht geladen)`) +
      (stocks.loading ? ' · Aktien und Solana werden geladen …' : stocks.updatedAt ? ' · Aktien von DexScreener, Solana von Jupiter' : '') +
      ` · ${num(RWA_TOKENS.length, 0)} Fonds, Metalle und Körbe und ${num(count, 0)} Aktien aus den Listen von CoinGecko, Jupiter und der Emittenten` +
      ` (${TOKEN_LIST_DATE.split('-').reverse().join('.')})` +
      (stocks.found.length ? `, davon ${num(stocks.found.length, 0)} neu auf Base gefunden` : '')
    );
  }

  private results(): HTMLElement {
    const live = this.live();
    const listed = rankRwa(this.filter, live, placeLabel, this.tokens(), this.aprOf);
    const box = h('div', { class: 'etf-results' });
    const hidden = hiddenIlliquid(this.filter, live, placeLabel, this.aprOf, this.tokens());
    if (this.filter.withYield && this.hooks.poolsLoading() && !listed.length) {
      box.appendChild(h('p', { class: 'muted empty-list' }, 'Die Pool-Listen werden geladen …'));
      return box;
    }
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
    box.appendChild(this.topPools(listed.map((entry) => entry.token)));
    const traded = listed.filter((entry) => entry.liquidityUsd >= RWA_TRADABLE_USD || entry.solana?.traders).length;
    const sort = this.filter.sort ?? 'liquidity';
    box.appendChild(
      listHead(
        `${num(listed.length, 0)} Token${hidden ? ` · ${num(hidden, 0)} ohne Liquidität ausgeblendet` : ` · ${num(traded, 0)} handelbar`}`,
        sort === 'liquidity' ? '' : sort,
        (Object.keys(sortNames) as RwaSort[]).map((key): [string, string] => [key === 'liquidity' ? '' : key, sortNames[key]]),
        (key) => this.setFilter({ sort: (key || 'liquidity') as RwaSort, ascending: key === 'name' }),
      ),
    );
    const list = h('ol', { class: 'etf-list' });
    append(list, listed.slice(0, this.shown).map((entry, index) => (index < 2 ? this.row(entry) : later(() => this.row(entry)))));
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

  /** "ETF-Pools nach APR": the pools that earn on the funds of the choice, above the tokens. */
  private topPools(tokens: readonly RwaToken[]): HTMLElement {
    const filter = this.filter;
    const onChain = (pool: FinderPool) => !filter.chain || (pool.solana ? RWA_SOLANA : pool.chainId) === filter.chain;
    let pools = fundPools(fundsListed(tokens, filter.group, filter.query), this.hooks.pools, onChain);
    let note: string | null = null;
    if (!pools.length && worldAsked(tokens, filter.group)) {
      pools = fundPools(sp500Funds(this.tokens()), this.hooks.pools, onChain);
      // the group "Welt" says why above; a search for such a fund has no other place for it
      if (pools.length) note = filter.group === 'world' ? '' : 'Auf einen Welt-ETF gibt es keinen Pool mit Ertrag. Am nächsten kommen Pools auf den S&P 500: Der MSCI World besteht zu gut 70\u00a0% aus US-Aktien.';
    }
    const any = pools.length > 0;
    pools = pools.filter(({ pool }) => earnsThat(pool, this.poolEarns));
    const dexes = [...new Set(pools.map(({ pool }) => pool.dex))].sort((a, b) => a.localeCompare(b));
    // (a choice from another group of funds, without a pool there, counts as none)
    const dex = dexes.includes(this.poolDex) ? this.poolDex : '';
    if (dex) pools = pools.filter(({ pool }) => pool.dex === dex);
    const box = h('section', { class: 'etf-top', 'aria-label': 'Pools nach APR' });
    if (!any) {
      if (this.hooks.poolsLoading()) box.appendChild(h('p', { class: 'small muted' }, 'Die Pools mit Ertrag werden geladen …'));
      return box;
    }
    const shown = this.allPools ? pools : pools.slice(0, POOLS_FIRST);
    this.hooks.poolsShown(shown.map(({ pool }) => pool));
    const picked = () => {
      this.allPools = false;
      this.version++;
      this.hooks.changed();
    };
    const pickDex = (name: string) => {
      this.poolDex = name;
      picked();
    };
    const pickEarns = (earns: PoolEarns | undefined) => {
      this.poolEarns = earns;
      picked();
    };
    const dexPick = finderPick('DEX', dex ? inlineLogo(dexLogoUrl(dex), 'dex') : null, dex, [['', 'Alle DEXe'], ...dexes.map((name): [string, string] => [name, name])], pickDex, true);
    const parts = [
      h('div', { class: 'etf-top-head' }, icon('sprout'), h('h3', {}, note !== null ? 'S&P-500-Pools' : 'Pools nach APR'), h('span', { class: 'small muted' }, num(pools.length, 0)), dexPick),
      note ? h('p', { class: 'small muted' }, note) : null,
      earnsPick(this.poolEarns, pickEarns),
      pools.length
        ? h('ol', { class: 'etf-top-list' }, ...shown.map((entry) => this.topPool(entry)))
        : h('p', { class: 'small muted empty-list' }, this.poolEarns === 'fees' ? 'Kein Pool davon verdient nur Gebühren.' : 'Kein Pool davon zahlt gerade einen Farming-Token.'),
      pools.length > POOLS_FIRST
        ? h(
            'button',
            {
              type: 'button',
              class: 'secondary small-button etf-top-more',
              onclick: () => {
                this.allPools = !this.allPools;
                this.version++;
                this.hooks.changed();
              },
            },
            this.allPools ? 'Weniger zeigen' : `Alle ${num(pools.length, 0)} Pools`,
          )
        : null,
    ];
    for (const part of parts) if (part) box.appendChild(part);
    return box;
  }

  private topPool({ token, pool, apr, stable }: FundPool): HTMLElement {
    const key = pool.tickSpacing ? `CL${pool.tickSpacing}` : pool.fee ? pipsText(pool.fee) : '';
    const more = moreSection(`etf-top-${pool.id}`, () => [
      h(
        'p',
        // (the row itself names the pair, the DEX and the TVL)
        { class: 'small muted etf-top-facts' },
        [stable ? 'Paar mit Stablecoin' : '', key ? `Pool ${key}` : '', pool.chainId && !pool.solana ? chainLabel(pool.chainId) : pool.chain].filter(Boolean).join(' · '),
      ),
      h(
        'div',
        { class: 'etf-pool-actions' },
        h(
          'button',
          { type: 'button', class: 'small-button etf-top-create', 'aria-label': `Im Bot anlegen: ${pool.pair} ${pool.dex}`, onclick: () => this.hooks.createPosition(pool) },
          icon('plus'),
          'Im Bot anlegen',
        ),
        h('button', { type: 'button', class: 'secondary small-button etf-top-open', 'aria-label': `Pool ${pool.pair} öffnen`, onclick: () => this.hooks.openPool(pool) }, 'Zum Pool'),
      ),
    ]);
    const warnings = [pool.tvlUsd < ETF_POOL_SMALL_TVL ? 'kleiner Pool' : '', isGamble(pool) ? 'schwankt stark' : '', token.leverage !== undefined ? 'gehebelt' : ''].filter(Boolean);
    return h(
      'li',
      { class: 'etf-top-pool', 'data-key': `top-${pool.id}` },
      headButton(
        more.button,
        { class: 'pool-head' },
        h('span', { class: 'pool-logos' }, pairLogos(tokensOf(pool.pair), 'small', pool.chainId, pool.tokens, this.solanaLogos(pool), pool.solana ? 'solana' : pool.chainId)),
        h(
          'div',
          { class: 'pool-name etf-top-name' },
          h('strong', {}, token.name),
          h('span', { class: 'small muted pool-venue-text' }, `${pool.pair} · ${pool.dex}`),
        ),
        h('div', { class: 'pool-apr etf-top-apr' }, h('span', { class: 'small muted' }, 'Pool-Schnitt'), h('strong', {}, percent(apr)), h('span', { class: 'small muted' }, `APR ${WINDOW_NAMES[shownWindow(pool, '30d')]}`)),
      ),
      ...feeStrips(pool),
      warnings.length ? h('p', { class: 'small warning pool-note' }, `Vorsicht: ${warnings.join(', ')}`) : null,
      rangeStrip(this.hooks.rangeAprs(pool), FINDER_RANGES, pool.tvlUsd, earnsText(pool)),
      more.body,
    );
  }

  /**
   * The card "Auf Hyperliquid" under the finder: Hyperliquid's markets of the chosen group and search (an empty element
   * where a choice of the finder belongs to the catalog only: chain other than HyperEVM, fund, issuer, yield).
   */
  hlCard(): HTMLElement {
    const filter = this.filter;
    if ((filter.chain && filter.chain !== '999') || filter.issuer || filter.provider || filter.withYield) return h('div', { class: 'hl-card' });
    const state = this.hooks.hl();
    const markets = rankHlMarkets(state.markets, { group: filter.group, query: filter.query });
    const delisted = rankHlMarkets(state.markets, { group: filter.group, query: filter.query, withDelisted: true }).length - markets.length;
    const perps = markets.filter((market) => market.venue === 'perp').length;
    const list = h('ol', { class: 'hl-list' });
    for (const market of markets.slice(0, this.hlShown)) list.appendChild(this.hlRow(market));
    const stamp = state.updatedAt ? new Date(state.updatedAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : undefined;
    return h(
      'section',
      { class: 'card hl-card' },
      h('div', { class: 'hl-head' }, inlineLogo(chainLogoUrl('999')) ?? icon('layers'), h('h2', {}, 'Auf Hyperliquid')),
      h(
        'p',
        { class: 'small muted' },
        'Aktien, Indizes, ETFs, Rohstoffe, Zinsen und Währungen als Perps (Derivate mit Hebel) und als Token auf HyperCore. Gehandelt wird auf ' +
          'Hyperliquid mit einem Konto dort, nicht in der App.',
      ),
      markets.length
        ? h(
            'p',
            { class: 'small muted hl-count' },
            `${num(markets.length, 0)} ${markets.length === 1 ? 'Markt' : 'Märkte'} auf Hyperliquid · ${num(perps, 0)} ${perps === 1 ? 'Perp' : 'Perps'}, ` +
              `${num(markets.length - perps, 0)} Token auf HyperCore` +
              (delisted ? ` · ${num(delisted, 0)} eingestellte ausgeblendet` : ''),
          )
        : h(
            'p',
            { class: 'muted hl-empty' },
            state.loading && !state.markets.length
              ? 'Die Märkte von Hyperliquid werden geladen …'
              : state.markets.length
                ? filter.query
                  ? `Auf Hyperliquid passt nichts zu „${filter.query.trim()}“.`
                  : 'Auf Hyperliquid nichts für diese Auswahl.'
                : 'Noch keine Märkte von Hyperliquid geladen.',
          ),
      markets.length ? list : null,
      markets.length > this.hlShown
        ? h(
            'button',
            {
              type: 'button',
              class: 'secondary hl-more',
              onclick: () => {
                this.hlShown += HL_MORE;
                this.version++;
                this.hooks.changed();
              },
            },
            `Mehr von Hyperliquid (${num(markets.length - this.hlShown, 0)} weitere)`,
          )
        : null,
      h(
        'p',
        { class: 'small muted hl-state' },
        state.loading
          ? 'Märkte von Hyperliquid werden geladen …'
          : state.error
            ? state.error
            : stamp
              ? `Kurse, Volumen und Funding von Hyperliquid, Stand ${stamp}`
              : '',
      ),
      h(
        'details',
        { class: 'hl-help' },
        h('summary', { class: 'small muted' }, 'Was Perps auf Hyperliquid sind'),
        h(
          'p',
          { class: 'small muted' },
          'Ein Perp ist ein Terminkontrakt ohne Laufzeit: Du hältst keinen Fonds und kein Metall, sondern eine Wette auf den ' +
            'Kurs, mit Hebel. Damit der Kurs dem Vorbild folgt, zahlen Käufer und Verkäufer einander stündlich eine ' +
            'Finanzierungsrate (Funding, hier aufs Jahr gerechnet; positiv: Käufer zahlen). Mit Hebel verliert man schnell ' +
            'alles, was man einsetzt (Liquidation).',
        ),
        h(
          'p',
          { class: 'small muted' },
          'Die Märkte mit Präfix (xyz:, para: …) betreiben eigene Börsen auf Hyperliquid (HIP-3, zum Beispiel XYZ und Paragon); ' +
            'sie bestimmen den Kurs über ihr eigenes Orakel und zahlen in ihrer Sicherheit (USDC, USDH …). Außerhalb der ' +
            'Börsenzeiten kann der Kurs springen.',
        ),
        h(
          'p',
          { class: 'small muted' },
          'Auch der Perp auf eine Aktie ist keine Aktie: kein Stimmrecht, keine Einlösung, Dividenden höchstens nach den Regeln ' +
            'des Betreibers. Aktien aus Japan, Korea, China und Indien rechnen die Betreiber in Dollar um: Der Kurs folgt also ' +
            'auch der Währung. „Vorbörslich“ sind Firmen, die noch an keiner Börse notiert sind: Dort bildet vor allem der ' +
            'Handel auf Hyperliquid selbst den Kurs.',
        ),
        h(
          'p',
          { class: 'small muted' },
          'Die Token auf HyperCore sind echte Token, die man halten und auf HyperEVM bringen kann. Bei manchen ist unklar, wer ' +
            'sie ausgibt; die Zeile sagt es. Die App handelt auf Hyperliquid nicht: Der Knopf „Hyperliquid“ zeigt den Markt ' +
            'im Browser des Handys.',
        ),
      ),
    );
  }

  private hlRow(market: HlMarket): HTMLElement {
    const stat = (label: string, value: string, className = '') =>
      h('div', { class: `pool-stat ${className}`.trim() }, h('span', { class: 'pool-stat-label' }, label), h('strong', {}, value));
    const change = hlChange(market);
    const funding = hlFundingYearly(market);
    const title = market.label ?? market.ticker;
    // PAXG and XAUt are coins with a bundled logo; the others go by the ticker of a share or fund
    const share = market.type !== 'commodity';
    const catalog = market.evmAddress ? (rwaTokenAt('999', market.evmAddress) ?? stockTokenAt('999', market.evmAddress)) : undefined;
    const notes = [
      market.note,
      market.type === 'preipo' ? 'Noch an keiner Börse: Es gibt keinen amtlichen Kurs, ihn bildet vor allem der Handel auf Hyperliquid selbst.' : undefined,
      market.venue === 'spot' && market.volumeUsd < HL_QUIET_USD ? 'Zuletzt kaum gehandelt: Der Kurs kann alt sein.' : undefined,
    ].filter(Boolean);
    const explorer = chainInfo('999')?.explorer;
    const stats =
      market.venue === 'perp'
        ? [
            stat('Volumen 24 h', market.volumeUsd > 0 ? compactUsd(market.volumeUsd) : '–'),
            stat('Open Interest', market.openInterestUsd ? compactUsd(market.openInterestUsd) : '–'),
            stat('Funding p. a.', funding !== undefined ? percent(funding) : '–', funding !== undefined && funding < 0 ? 'earn' : ''),
            stat('Hebel bis', market.maxLeverage ? `${num(market.maxLeverage, 0)}×` : '–'),
            stat('Folgt', HL_FUND_TYPE_NAMES[market.type]),
            stat('Sicherheit', market.collateral ?? '–'),
          ]
        : [
            stat('Volumen 24 h', market.volumeUsd > 0 ? compactUsd(market.volumeUsd) : '–'),
            stat('Gehandelt gegen', market.quote ?? 'USDC'),
            stat('Auf HyperEVM', market.evmAddress ? 'ja' : 'nein'),
          ];
    const lever = market.leverage ? leverageNote(market.leverage) : undefined;
    return h(
      'li',
      // the key keeps the row when the list is sorted anew (page-memory.ts)
      { class: 'hl-market', 'data-key': `hl:${market.id}` },
      h(
        'div',
        { class: 'pool-head' },
        h('span', { class: 'pool-logos' }, tokenAvatar(title, '999', market.evmAddress, share ? hlLogoUrl(market) : undefined, true, share)),
        h(
          'div',
          { class: 'pool-name' },
          h(
            'div',
            { class: 'pool-pair' },
            h('strong', {}, title),
            h('span', { class: 'fee-pill' }, market.kind === 'other' || market.type === 'cryptoIndex' ? HL_FUND_TYPE_NAMES[market.type] : RWA_KIND_NAMES[market.kind]),
            h('span', { class: `hl-venue ${market.venue}` }, market.venue === 'perp' ? 'Perp' : 'Spot'),
          ),
          h('div', { class: 'pool-venue small muted' }, h('span', { class: 'pool-venue-text' }, `${market.name} · ${market.dexName}`)),
        ),
        h(
          'div',
          { class: 'pool-apr' },
          h('strong', {}, market.priceUsd !== undefined ? hlPrice(market.priceUsd, market.unit) : '–'),
          h(
            'span',
            { class: `small ${change === undefined ? 'muted' : toneOf(percent(change, true))}` },
            change === undefined ? 'Kurs' : `${percent(change, true)} 24 h`,
          ),
        ),
      ),
      h('div', { class: 'pool-stats' }, ...stats),
      lever ? h('p', { class: 'small hl-lever' }, icon('info'), lever) : null,
      notes.length ? h('p', { class: 'small muted hl-note' }, notes.join(' ')) : null,
      market.warning ? h('p', { class: 'small hl-warning' }, icon('shield'), market.warning) : null,
      h(
        'div',
        { class: 'pool-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'small-button hl-open',
            'aria-label': `${market.name} (${market.id}) auf Hyperliquid öffnen`,
            onclick: () => this.hooks.openUrl(hlTradeUrl(market)),
          },
          icon('external'),
          'Hyperliquid',
        ),
        catalog
          ? h(
              'button',
              {
                type: 'button',
                class: 'secondary small-button hl-catalog',
                'aria-label': `${catalog.symbol} auf HyperEVM im ETF-Katalog`,
                onclick: () => {
                  this.search(market.evmAddress!);
                  this.hooks.changed();
                  scrollPage();
                },
              },
              'HyperEVM',
            )
          : null,
        market.evmAddress && explorer
          ? h(
              'button',
              {
                type: 'button',
                class: 'secondary small-button icon-only hl-explorer',
                'aria-label': `${title} auf HyperEVM im Explorer`,
                title: 'Vertrag auf HyperEVM im Explorer',
                onclick: () => this.hooks.openUrl(`${explorer}/token/${market.evmAddress}`),
              },
              icon('external'),
            )
          : null,
      ),
    );
  }

  /** "Korb: BTC 42 % · ETH 25 % · …": what one token of an index holds (read from its contract with the catalog). */
  private basketLine(token: RwaToken): HTMLElement {
    const parts = token.basket ?? [];
    const shown = parts.slice(0, 8);
    const rest = parts.slice(8).reduce((sum, part) => sum + part.share, 0);
    return h(
      'p',
      { class: 'small etf-basket' },
      h('span', { class: 'muted' }, 'Korb: '),
      shown.map((part) => `${part.symbol} ${share(part.share)}`).join(' · '),
      rest > 0 ? ` · ${parts.length - shown.length} weitere ${share(rest)}` : '',
      h('span', { class: 'muted' }, ` (Stand ${(token.basketAt ?? RWA_SNAPSHOT_DATE).split('-').reverse().join('.')})`),
    );
  }

  /** The token's liquidity on Solana (catalog), with a button to buy it there with the app's Solana wallet. */
  private solanaLine(token: RwaToken, solana: RwaSolanaRow): HTMLElement {
    const dexes = (solana.dexes ?? []).map((dex) => dex.charAt(0).toUpperCase() + dex.slice(1));
    return h(
      'div',
      { class: 'small etf-solana' },
      inlineLogo(chainLogoUrl('solana')) ?? '',
      h(
        'span',
        {},
        // no pool: traders name a fixed price
        h('strong', {}, solana.traders ? 'Solana: Händler' : `Solana: ${compactUsd(solana.liquidityUsd)}`),
        solana.traders ? tradersText(solana.traders) : dexes.length ? ` Liquidität (${dexes.join(', ')})` : ' Liquidität',
        solana.live && !solana.traders ? null : h('span', { class: 'muted' }, ` · Stand ${RWA_SNAPSHOT_DATE.split('-').reverse().join('.')}`),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'small-button etf-buy-solana',
          'aria-label': `${token.symbol} auf Solana kaufen`,
          onclick: () => this.hooks.buySolana(token, solana.address),
        },
        'Auf Solana kaufen',
      ),
      solana.traders
        ? null
        : h(
            'button',
            {
              type: 'button',
              class: 'small-button etf-solana-pools',
              'aria-label': `Pools mit ${token.symbol} auf Solana`,
              onclick: () => this.hooks.solanaPools(token, solana.address),
            },
            'Pools auf Solana',
          ),
    );
  }

  private solanaLogos(pool: FinderPool): (string | undefined)[] | undefined {
    return pool.solana ? pool.tokens?.map((mint) => this.hooks.logoOf(mint)) : undefined;
  }

  /** The token's pools that earn (the bot can manage them), with "Im Bot anlegen" and the way in with one token. */
  private yieldBox(token: RwaToken): HTMLElement {
    this.hooks.lookUpPools(token);
    const pools = earningPools(this.hooks.pools(token));
    const loading = this.hooks.poolsLoading();
    const best = pools.slice(0, 3);
    if (best.length) this.hooks.poolsShown(best.map(({ pool }) => pool));
    const poolRow = ({ pool, apr }: EarningPool) => {
      const key = pool.tickSpacing ? `CL${pool.tickSpacing}` : pool.fee ? pipsText(pool.fee) : '';
      const chain = pool.chainId && !pool.solana ? chainLabel(pool.chainId) : pool.chain;
      const warnings = [pool.tvlUsd < ETF_POOL_SMALL_TVL ? 'kleiner Pool' : '', isGamble(pool) ? 'schwankt stark' : ''].filter(Boolean);
      return h(
        'li',
        { class: 'etf-pool', 'data-key': pool.id },
        h(
          'div',
          { class: 'etf-pool-head' },
          pairLogos(tokensOf(pool.pair), 'small', pool.chainId, pool.tokens, this.solanaLogos(pool)),
          h(
            'div',
            { class: 'etf-pool-main' },
            h('strong', {}, pool.pair),
            h('span', { class: 'small muted' }, dotted([pool.dex, key, chain])),
            h('span', { class: 'small muted' }, `Pool-Schnitt ${percent(apr)} (${WINDOW_NAMES[shownWindow(pool, '30d')]})`),
          ),
        ),
        ...feeStrips(pool),
        warnings.length ? h('p', { class: 'small warning pool-note' }, `Vorsicht: ${warnings.join(', ')}`) : null,
        rangeStrip(this.hooks.rangeAprs(pool), FINDER_RANGES, pool.tvlUsd, earnsText(pool)),
        h(
          'div',
          { class: 'etf-pool-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'small-button etf-create',
              'aria-label': `Im Bot anlegen: ${pool.pair} ${pool.dex}`,
              onclick: () => this.hooks.createPosition(pool),
            },
            icon('plus'),
            'Im Bot anlegen',
          ),
          h(
            'button',
            { type: 'button', class: 'secondary small-button etf-open-pool', 'aria-label': `Pool ${pool.pair} öffnen`, onclick: () => this.hooks.openPool(pool) },
            'Zum Pool',
          ),
        ),
      );
    };
    return h(
      'div',
      { class: 'etf-yield' },
      h('div', { class: 'etf-yield-head' }, icon('sprout'), h('strong', {}, 'Pools mit Ertrag')),
      best.length
        ? h('ul', { class: 'etf-pool-list' }, ...best.map(poolRow))
        : h(
            'p',
            { class: 'small muted' },
            loading
              ? 'Die Pool-Listen werden geladen …'
              : `Kein Pool mit Ertrag, den der Bot verwalten kann (ab ${compactDollars(ETF_POOL_MIN_TVL)} TVL). „Pools“ zeigt alle Pools mit dem Token.`,
          ),
      best.length
        ? h(
            'p',
            { class: 'small muted' },
            `Einzahlen geht auch nur mit ${token.symbol}: Die App tauscht den passenden Teil in den anderen Token des Pools. ` +
              (pools.length > best.length ? `${num(pools.length - best.length, 0)} weitere unter „Pools“.` : ''),
          )
        : null,
      unmanagedBox(this.hooks.unmanaged(token), (url) => this.hooks.openUrl(url)),
    );
  }

  private row(entry: RwaListed): HTMLElement {
    const { token, markets, solana } = entry;
    // a token only on Solana has no market here: its line "Solana" buys it and shows its pools
    const best: RwaMarketRow | undefined = markets[0];
    const issuer = RWA_ISSUERS[token.issuer];
    // ("Andere" is a choice of the filter, not a name)
    const known = token.issuer !== 'other';
    // the chain's sign, the price and the explorer are those of the place where it is traded most
    const place = !best || (solana && (solana.liquidityUsd > best.liquidityUsd || (solana.traders && best.liquidityUsd < MIN_POOL_USD))) ? RWA_SOLANA : best.chainId;
    const evmPrice = markets.find((market) => market.priceUsd !== undefined)?.priceUsd;
    const price = place === RWA_SOLANA ? (solana?.priceUsd ?? evmPrice) : (evmPrice ?? solana?.priceUsd);
    const stat = (label: string, value: string, className = '') =>
      h('div', { class: `pool-stat ${className}`.trim() }, h('span', { class: 'pool-stat-label' }, label), h('strong', {}, value));
    const hasPool = entry.liquidityUsd >= MIN_POOL_USD;
    const all = this.hooks.pools(token).length;
    const tradable = best !== undefined && best.liquidityUsd >= MIN_POOL_USD && this.hooks.chainReady(best.chainId);
    const explorer = place === RWA_SOLANA ? `${SOLSCAN}/token/${solana?.address ?? ''}` : `${chainInfo(place)?.explorer ?? ''}/token/${best!.address}`;
    const nameThere = (market: { chainId: string; address: string }) => {
      const name = symbolOn(token, market.chainId, market.address);
      return name === token.symbol ? undefined : name;
    };
    const chainRows = markets.slice(0, 4).map((market) =>
      h(
        'li',
        { class: 'etf-market' },
        inlineLogo(chainLogoUrl(market.chainId)) ?? '',
        h('span', { class: 'etf-market-chain' }, chainLabel(market.chainId), nameThere(market) ? h('span', { class: 'muted' }, ` als ${nameThere(market)}`) : null),
        h('span', { class: `etf-market-liq${market.liquidityUsd >= RWA_TRADABLE_USD ? ' good' : ''}` }, market.liquidityUsd > 0 ? compactUsd(market.liquidityUsd) : 'keine Liquidität'),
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
    const more = moreSection(`etf-${token.id}`, () => [
      h(
        'div',
        { class: 'pool-stats' },
        stat('Liquidität', entry.liquidityUsd > 0 ? compactUsd(entry.liquidityUsd) : '–', entry.liquidityUsd >= RWA_TRADABLE_USD ? 'earn' : ''),
        stat('Volumen 24 h', entry.volumeUsd > 0 ? compactUsd(entry.volumeUsd) : '–'),
        stat('Marktwert', token.marketCapUsd ? compactUsd(token.marketCapUsd) : '–'),
        stat('Emittent', known ? issuer.name : 'wenig bekannt'),
        stat(issuer.fund ? 'Folgt' : 'Art', token.basket ? 'Korb' : (token.ticker ?? RWA_KIND_NAMES[token.kind])),
        token.provider ? stat('Fonds', token.provider) : stat('Chains', num(token.chains.length + (token.solana ? 1 : 0), 0)),
      ),
      token.basket ? this.basketLine(token) : null,
      token.formerly ? h('p', { class: 'small muted etf-renamed' }, `Früher ${token.formerly}: Name und Ticker hat der Anbieter geändert.`) : null,
      chainRows.length ? h('ul', { class: 'etf-markets', 'aria-label': 'Chains' }, ...chainRows) : null,
      solana && (solana.liquidityUsd > 0 || solana.traders) ? this.solanaLine(token, solana) : null,
      hasPool
        ? this.yieldBox(token)
        : h(
            'p',
            { class: 'small etf-untraded' },
            icon('info'),
            solana?.traders
              ? 'Kein Pool, also auch kein Ertrag aus Gebühren. Kaufen und verkaufen geht auf Solana zum festen Preis eines Händlers, einmalig oder als Sparplan.'
              : `Noch kein DEX-Pool ${entry.liquidityUsd > 0 ? `mit nennenswerter Liquidität (der größte hat ${compactUsd(entry.liquidityUsd)})` : 'auf den Chains der App'}: hier nicht zu kaufen. Ausgabe und Handel über ${known ? issuer.name : 'den Emittenten'}` +
              (issuer.url ? ` (${issuer.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')})` : '') +
              '; sobald es einen Pool gibt, zeigt die App ihn hier.',
          ),
      onlyLearned(token) ? h('p', { class: 'small etf-new' }, icon('info'), 'Neu seit dem letzten Update der App. Von Hand kaufen geht schon, die Bots kaufen ihn erst nach dem nächsten Update.') : null,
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
        !onlyLearned(token) && (tradable || (solana && (solana.liquidityUsd >= MIN_POOL_USD || solana.traders)))
          ? h(
              'button',
              { type: 'button', class: `${tradable ? 'secondary ' : ''}small-button etf-plan`, 'aria-label': `Sparplan für ${token.symbol}`, onclick: () => this.hooks.savingsPlan(token) },
              icon('sprout'),
              'Sparplan',
            )
          : null,
        all || (best && best.liquidityUsd > 0)
          ? h(
              'button',
              { type: 'button', class: 'secondary small-button etf-pools', 'aria-label': `Pools mit ${token.symbol}`, onclick: () => this.hooks.showPools(token) },
              all > 1 ? `Alle ${num(all, 0)} Pools` : 'Pools',
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            class: 'secondary small-button icon-only etf-explorer',
            'aria-label': 'Vertrag im Explorer',
            title: 'Vertrag im Explorer',
            onclick: () => this.hooks.openUrl(explorer),
          },
          icon('external'),
        ),
      ),
      h(
        'details',
        { class: 'etf-issuer' },
        h('summary', { class: 'small muted' }, known ? `Emittent ${issuer.name}: was der Token ist` : 'Was der Token ist'),
        h('p', { class: 'small muted' }, issuer.note),
        h(
          'p',
          { class: 'small muted' },
          'Quellen: ',
          token.fromChain
            ? h(
                'button',
                { type: 'button', class: 'link', onclick: () => this.hooks.openUrl(explorer) },
                `${placeLabel(place)} (Vertrag)`,
              )
            : h('button', { type: 'button', class: 'link', onclick: () => this.hooks.openUrl(`https://www.coingecko.com/de/munze/${token.id}`) }, 'CoinGecko'),
          issuer.url ? ' · ' : '',
          issuer.url ? h('button', { type: 'button', class: 'link', onclick: () => this.hooks.openUrl(issuer.url!) }, issuer.name) : null,
        ),
      ),
    ]);
    return h(
      'li',
      // the key keeps an opened note with its token when the list is sorted anew (page-memory.ts)
      { class: 'etf', 'data-key': token.id },
      headButton(
        more.button,
        { class: 'pool-head' },
        h('span', { class: 'pool-logos' }, tokenAvatar(token.symbol, place, place === RWA_SOLANA ? undefined : best?.address, rwaLogoUrl(token) ?? assetLogoUrl(token.ticker), true, isShare(token))),
        h(
          'div',
          { class: 'pool-name' },
          h('div', { class: 'pool-pair' }, h('strong', {}, token.symbol), h('span', { class: 'fee-pill' }, RWA_KIND_NAMES[token.kind]), token.leverage !== undefined ? h('span', { class: 'fee-pill etf-lever-pill' }, 'Gehebelt') : null),
          h('div', { class: 'pool-venue small muted' }, h('span', { class: 'pool-venue-text' }, token.name)),
        ),
        h(
          'div',
          { class: 'pool-apr' },
          h('strong', {}, price !== undefined ? usd(price) : '–'),
          h('span', { class: 'small muted' }, price === undefined ? (this.hooks.market().loading || this.hooks.stocks().loading ? 'lädt …' : 'kein Kurs') : entry.liquidityUsd > 0 ? `${compactUsd(entry.liquidityUsd)} im Pool` : solana?.traders ? 'über Händler' : 'nicht handelbar'),
        ),
      ),
      // what makes it dangerous stays in sight
      token.leverage !== undefined ? h('p', { class: 'small etf-lever' }, icon('info'), leverageNote(token.leverage)) : null,
      issuer.warning ? h('p', { class: 'small etf-lever etf-warning' }, icon('info'), issuer.warning) : null,
      more.body,
    );
  }
}

/** A part of a basket: "42 %", "0,8 %". */
function share(value: number): string {
  return `${num(value * 100, value < 0.1 ? 1 : 0)} %`;
}

/** The token goes by the ticker of a share or fund (not a metal, commodity or index token with a symbol of its own). */
const isShare = (token: RwaToken): boolean => token.ticker !== undefined || token.kind === 'stock' || token.kind === 'preipo';

/** The logo of the share or fund a market follows, from a tokenized one. */
const hlLogoUrl = (market: HlMarket): string | undefined => assetLogoUrl(market.asset) ?? assetLogoUrl(market.ticker) ?? assetLogoUrl(market.label);

/** A price: always two decimals ("135,30 $"), four below a dollar, none for big values. */
function usd(value: number): string {
  return priceMoney(value, 4);
}

/** The price of a market of Hyperliquid in what it counts: dollars, index points, percent, a company's value … */
function hlPrice(value: number, unit: HlUnit | undefined): string {
  switch (unit) {
    case 'points':
      return `${num(value, value >= 1_000 ? 0 : 2)} Pkt.`;
    case 'percent':
      return `${num(value, 2)} %`;
    case 'billions':
      return `${num(value, value >= 1_000 ? 0 : 1)} Mrd. $`;
    case 'currency':
      return `${num(value, 4)} $`;
    case 'yen':
      return `${num(value, 2)} ¥`;
    case 'won':
      return `${num(value, 0)} ₩`;
    default:
      return usd(value);
  }
}
