// The pool finder of the app: reads DefiLlama's yields list (through the Java side), the lists of KyberSwap, Merkl
// and GeckoTerminal, and the pools with a gauge of Aero and up. and PancakeSwap's CAKE farms from the chains themselves
// (src/gauge-pools.ts; the farms' volume of the last day from DexScreener) at
// every start of the app and on the button "Aktualisieren". The merged list (only pools the bot can deposit into)
// stays in memory for the search; the best pools of each group are kept for the next start.
import { savedEntries } from '../saved.ts';
import { POOL_FIELDS, type FinderPool, type PoolSource, type YieldPool, SOURCE_NAMES, finderPools, keepBest, reclassify } from '../pools.ts';
import {
  type TrendingMark,
  dexscreenerPoolUrls,
  farmScreenerPools,
  geckoUrls,
  kyberListUrls,
  kyberPoolUrl,
  isHearsay,
  mergePools,
  merklUrl,
  parseGeckoPools,
  parseKyberPools,
  parseKyberV4Key,
  parseMerklPools,
  parseDexscreenerPools,
  type V4PoolInfo,
  v4LpPips,
} from '../pool-sources.ts';
import { MOST_CLAIMED } from '../pool-numbers.ts';
import { type FinderVault, finderVaults, keepBestVaults } from '../vaults.ts';
import type { AppPlatform, ApiRequest } from './device.ts';
import type { HttpResponse } from './platform.ts';
import type { CatalogPools } from './catalog-pools.ts';
import type { DexPages } from './dex-pages.ts';
import type { PoolListing } from './pool-listing.ts';
import type { FablesPools } from './fables-pools.ts';
import { type FablesFees, withFablesFees } from '../fables-fees.ts';
import { type SolStaking, solStaking } from '../solana/staking.ts';
import { CHAINS } from '../chains.ts';
import { RWA_SOLANA } from '../rwa.ts';
import { reasonOf } from '../readable.ts';
import { TOKEN_LIST_DATE } from '../token-list.ts';
import { BOT_DEX_IDS } from '../dexes.ts';

/** Version 1.13 keeps pools of more sources than DefiLlama and only those for the bot ("poolfinder2" is not read). */
const STORAGE_KEY = 'poolfinder3';
const OLD_STORAGE_KEYS = ['poolfinder', 'poolfinder2'];
/** The pools marked with a star (kept with their last data, so they show even when they drop out of the list). */
const FAVORITES_KEY = 'poolFavorites';
const MAX_FAVORITES = 100;
/** DefiLlama's list is several megabytes: on a slow mobile connection it takes a while. */
const TIMEOUT_MS = 90_000;
/** The other sources answer in a few hundred kilobytes. */
const SOURCE_TIMEOUT_MS = 30_000;
/** Pools kept per category and sort order between starts. */
const KEPT_PER_CATEGORY = 100;
/** Uniswap V4 pools of Merkl the chain does not know whose hook is looked up at KyberSwap, at most. */
const MAX_HOOK_LOOKUPS = 25;
const ZERO = '0x0000000000000000000000000000000000000000';
/**
 * The rules the kept list was made with: the app's chains and DEXes, the date of its lists of tokenized stocks and
 * funds (they set the groups of the pools) and a number raised when the filters change. A
 * list saved by an app with other rules is shown, but read again at once (an update that adds a chain shows its pools
 * at the next start, not only when the kept list is old).
 */
export const FINDER_RULES = `9|${TOKEN_LIST_DATE}|${CHAINS.map((chain) => chain.id).join(',')}|${BOT_DEX_IDS.join(',')}`;

export const POOL_SOURCES: readonly PoolSource[] = ['defillama', 'dexscreener', 'kyberswap', 'merkl', 'geckoterminal', 'chain'];

/** Reads the pools with a gauge from the chains (Aero on its chains, up. on Robinhood Chain). */
export interface ChainPoolReader {
  /** The pools of every chain that answered; `failed` names the others (with the reason). `came`: those of each as they come. */
  read(came?: (pools: readonly FinderPool[]) => void): Promise<{ pools: FinderPool[]; failed: string[] }>;
  /** These alone, as far as single pools can be read, before the others are. */
  few?(wanted: readonly FinderPool[], came: (pools: readonly FinderPool[]) => void): Promise<void>;
}

/** How a source did at the last reading. */
export interface SourceStatus {
  source: PoolSource;
  /** Pools of the source in the list (for the bot). */
  count?: number;
  /** Still being read. */
  loading?: boolean;
  error?: string;
  /** Said next to the count (chains that did not answer). */
  note?: string;
}

export interface PoolFinderState {
  pools: readonly FinderPool[];
  /** Vaults and lending markets of one token (the vault finder). */
  vaults: readonly FinderVault[];
  /** What staked SOL yields (liquid staking tokens on Solana). */
  solStaking: readonly SolStaking[];
  /** Time of the data shown (ms). */
  updatedAt?: number;
  /** Entries of DefiLlama's list that were looked at. */
  checked?: number;
  loading: boolean;
  /** Nothing could be read (or this app version cannot read the lists). */
  error?: string;
  /** Each source: how many pools, or why none. */
  sources: readonly SourceStatus[];
  /** False in an app whose Java side cannot read the lists yet. */
  supported: boolean;
}

interface Saved {
  /** FINDER_RULES of the app that saved it (missing before 1.25.1). */
  rules?: string;
  updatedAt: number;
  checked: number;
  pools: FinderPool[];
  vaults?: FinderVault[];
  solStaking?: SolStaking[];
  sources?: SourceStatus[];
}

/** What the sources brought in this reading so far. */
interface Got {
  llama?: FinderPool[];
  kyber?: FinderPool[];
  merkl?: FinderPool[];
  gecko?: FinderPool[];
  chain?: FinderPool[];
  /** Those of the chains that are read, while others are not: nothing is missing from the list for that. */
  chainSoFar?: readonly FinderPool[];
  /** DexScreener's numbers of the CAKE farms read from the chain (volume, fees of the last day). */
  screener?: FinderPool[];
  /** The pools the app was made with, of the tokenized metals, commodities, funds and stocks. */
  catalog?: readonly FinderPool[];
  /** GeckoTerminal's pools by volume of the DEXes DefiLlama does not list (dex-pages.ts). */
  pages?: readonly FinderPool[];
  /** What unstaked ranges of Fables' pools earn (fables-pools.ts). */
  fables?: readonly FablesFees[];
  trending?: TrendingMark[];
  /** The app's own directory of pools, with the numbers of the last 24 hours (pool-listing.ts). */
  listing?: Pick<PoolListing, 'entries' | 'renewed' | 'gone' | 'has'>;
  /** Pools the app looked up itself, for a token or an address searched for (pool-lookup.ts). */
  looked?: readonly FinderPool[];
}

/** The pools of the chains read within this time join the list together. */
const CHAINS_TOGETHER_MS = 1500;
/**
 * Putting the list together anew takes a phone a third of a second, and at the start a dozen sources answer within a few
 * seconds: afterwards it rests so many times as long as the last time took, and takes what came meanwhile in one go.
 * (Not for a computer that needs no time worth speaking of.)
 */
const RESTS = 4;
const NO_TIME_MS = 30;

/** Longest pause between two readings while nothing answers. */
const RETRY_MAX_MS = 5 * 60_000;

type Requester = (request: ApiRequest, timeoutMs: number) => Promise<HttpResponse>;

export class PoolFinder {
  private pools: FinderPool[] = [];
  private vaults: FinderVault[] = [];
  private staking: SolStaking[] = [];
  private updatedAt?: number;
  private checked?: number;
  private running?: Promise<void>;
  private error?: string;
  private sources: SourceStatus[] = [];
  /** How the sources came out at the last reading. */
  private statuses?: Map<PoolSource, SourceStatus>;
  private favoritePools = new Map<string, FinderPool>();
  /** What the sources brought at the last reading, and the list before it (the sources that read slowly join later). */
  private lastGot?: Got;
  private lastPrevious: readonly FinderPool[] = [];
  private readonly looked = new Map<string, FinderPool>();
  /** DexScreener's numbers of the farms at the last reading that answered (kept when it does not answer). */
  private lastScreener?: FinderPool[];
  /** After a reading nothing answered (no network): when the next one starts by itself, and how long it waits. */
  private retryTimer?: ReturnType<typeof setTimeout>;
  private retryMs: number;

  constructor(
    private readonly platform: AppPlatform,
    /** `inTurn`: something came in that nobody tapped for just now; it may wait for its turn (src/app/draw-pace.ts). */
    private readonly onChange: (inTurn?: boolean) => void,
    /** The pools the app was made with, for the time without the directory (the yields lists miss most of them). */
    private readonly catalog?: CatalogPools,
    /** The pools with a gauge read from the chains: all of Aero and up., with the APR by range. */
    private readonly chain?: ChainPoolReader,
    /** Key of a Uniswap V4 pool as its position manager has it, with its hook's fee; throws where it is unknown. */
    private readonly v4Pool?: (chainId: string, poolId: string) => Promise<V4PoolInfo>,
    /** The pools of the DEXes DefiLlama does not list, read page by page (they join the list as they come). */
    private readonly pages?: DexPages,
    /** The fees of Fables' pools (DefiLlama names only their FABLES). */
    private readonly fables?: FablesPools,
    private readonly firstRetryMs = 15_000,
    /** The app's own directory: every pool found, with numbers of today for the pools of all sources. */
    private readonly listing?: PoolListing,
  ) {
    this.retryMs = firstRetryMs;
    for (const key of OLD_STORAGE_KEYS) {
      try {
        if (platform.storage.get(key) !== undefined) platform.storage.remove(key);
      } catch {
        // the old list only takes room
      }
    }
    try {
      const text = platform.storage.get(STORAGE_KEY);
      if (text) {
        const saved = JSON.parse(text) as Saved;
        if (Array.isArray(saved.pools)) {
          // made with other rules: shown (in the groups of now) until the new reading, which starts at once
          const pools = savedEntries<FinderPool>(saved.pools, POOL_FIELDS);
          this.pools = saved.rules === FINDER_RULES ? pools : pools.map(reclassify);
          this.vaults = savedEntries<FinderVault>(saved.vaults, { id: 'string', chain: 'string', project: 'string', protocol: 'string', kind: 'string', name: 'string', symbol: 'string', group: 'string', tvlUsd: 'number', apy: 'number', url: 'string' });
          this.staking = savedEntries<SolStaking>(saved.solStaking, { mint: 'string', symbol: 'string', name: 'string', tvlUsd: 'number', apy: 'number' });
          this.updatedAt = saved.rules === FINDER_RULES ? saved.updatedAt : undefined;
          this.checked = saved.checked;
          this.sources = savedEntries<SourceStatus>(saved.sources, { source: 'string' });
        }
      }
    } catch {
      // nothing usable saved: the next refresh reads it again
    }
    try {
      // (chosen by hand: one that an older version saved with fewer fields stays)
      for (const pool of savedEntries<FinderPool>(JSON.parse(platform.storage.get(FAVORITES_KEY) ?? '[]'), { id: 'string' })) this.favoritePools.set(pool.id, typeof pool.project === 'string' && typeof pool.chain === 'string' && typeof pool.pair === 'string' ? reclassify(pool) : pool);
    } catch {
      // no favourites
    }
    catalog?.onLoaded(() => this.takeLatePools());
    pages?.onLoaded(() => this.takeLatePools());
    fables?.onLoaded(() => this.takeLatePools());
    listing?.onLoaded(() => {
      // (read again by itself after a failure: the reading that failed is over by then)
      this.statuses?.set('dexscreener', { source: 'dexscreener' });
      this.takeLatePools();
    });
  }

  /** The list has this pool (by its chain and address, or its Uniswap V4 id; on Solana by RWA_SOLANA). */
  has(chainId: string, address: string): boolean {
    if (chainId === RWA_SOLANA) return this.pools.some((pool) => pool.solana && pool.address === address);
    return this.pools.some((pool) => pool.chainId === chainId && pool.address?.toLowerCase() === address);
  }

  /** Pools looked up by hand (a token or an address searched for) join the list until the app ends. */
  add(pools: readonly FinderPool[]): void {
    if (!pools.length) return;
    for (const pool of pools) this.looked.set(pool.id, pool);
    this.lastGot ??= {};
    this.takeLatePools(true);
  }

  /** Asked for alone in this reading (chain and address). */
  private readonly askedFirst = new Set<string>();

  /**
   * The pools on the screen: what their gauges pay is read before that of the 1,500 others, as long as those are not read
   * (until 2.3.3 the cards of Aero's pools stood without an APR by range for 20 seconds and more).
   */
  first(pools: readonly FinderPool[]): void {
    const got = this.lastGot;
    if (!this.chain?.few || !got || got.chain || !this.statuses?.get('chain')?.loading) return;
    const next = pools.filter((pool) => !pool.gauge && (pool.bot === 'aero' || pool.bot === 'up') && pool.address !== undefined && !this.askedFirst.has(pool.id));
    if (!next.length) return;
    for (const pool of next) this.askedFirst.add(pool.id);
    void this.chain.few(next, (found) => {
      if (got.chain || this.lastGot !== got) return;
      got.chainSoFar = [...new Map([...(got.chainSoFar ?? []), ...found].map((pool) => [pool.id, pool])).values()];
      this.takeSoon(got, this.lastPrevious);
    });
  }

  /** New pools of the sources that read slowly: they join the list at once (not only at the next reading). */
  private takeLatePools(now = false): void {
    if (!this.lastGot) return;
    this.lastGot.catalog = this.catalog?.pools();
    this.lastGot.pages = this.pages?.pools();
    this.lastGot.fables = this.fables?.fees();
    this.lastGot.listing = this.listing;
    this.lastGot.looked = [...this.looked.values()];
    if (now) this.take(this.lastGot, this.lastPrevious);
    else this.takeSoon(this.lastGot, this.lastPrevious);
  }

  private soon?: ReturnType<typeof setTimeout>;
  private restUntil = 0;

  /** As `take`, a moment later where the last time was only just now. */
  private takeSoon(got: Got, previous: readonly FinderPool[]): void {
    const wait = this.restUntil - performance.now();
    if (wait <= 0) return this.take(got, previous);
    this.soon ??= setTimeout(() => this.take(this.lastGot ?? got, this.lastPrevious), wait);
  }

  /** The list of what has come in so far, and how many pools each source has in it. */
  private take(got: Got, previous: readonly FinderPool[]): void {
    clearTimeout(this.soon);
    this.soon = undefined;
    const began = performance.now();
    this.pools = compose(got, previous);
    const took = performance.now() - began;
    this.restUntil = took > NO_TIME_MS ? performance.now() + RESTS * took : 0;
    const { statuses } = this;
    if (statuses) {
      this.sources = POOL_SOURCES.filter((source) => statuses.has(source)).map((source) => {
        const status = statuses.get(source)!;
        return status.loading || status.error ? status : { ...status, count: this.pools.filter((pool) => pool.sources?.includes(source)).length };
      });
    }
    this.onChange(true);
  }

  /** The pools by their tokens (chain id and address), built again when the list changes. */
  private index?: { pools: readonly FinderPool[]; byToken: Map<string, FinderPool[]> };

  /** The pools of the whole list with a token (chain id and contract address; RWA_SOLANA and the mint). */
  poolsWith(chainId: string, address: string): readonly FinderPool[] {
    if (this.index?.pools !== this.pools) {
      const byToken = new Map<string, FinderPool[]>();
      for (const pool of this.pools) {
        const chain = pool.solana ? RWA_SOLANA : pool.chainId;
        if (!chain || !pool.tokens) continue;
        for (const token of pool.tokens) {
          const key = `${chain}:${token.toLowerCase()}`;
          const list = byToken.get(key);
          if (list) list.push(pool);
          else byToken.set(key, [pool]);
        }
      }
      this.index = { pools: this.pools, byToken };
    }
    return this.index.byToken.get(`${chainId}:${address.toLowerCase()}`) ?? [];
  }

  /** Ids of the pools with a star. */
  favorites(): ReadonlySet<string> {
    return new Set(this.favoritePools.keys());
  }

  isFavorite(id: string): boolean {
    return this.favoritePools.has(id);
  }

  /** Star on or off; true if the pool is a favourite now. */
  toggleFavorite(pool: FinderPool): boolean {
    const on = !this.favoritePools.has(pool.id);
    if (on) {
      if (this.favoritePools.size >= MAX_FAVORITES) return false;
      this.favoritePools.set(pool.id, pool);
    } else {
      this.favoritePools.delete(pool.id);
    }
    this.saveFavorites();
    this.onChange();
    return on;
  }

  private saveFavorites(): void {
    try {
      this.platform.storage.set(FAVORITES_KEY, JSON.stringify([...this.favoritePools.values()]));
    } catch {
      // kept for this run of the app
    }
  }

  /** The list with the favourites that are not in it (any more) at their last known data. */
  private withFavorites(pools: readonly FinderPool[]): readonly FinderPool[] {
    if (!this.favoritePools.size) return pools;
    const ids = new Set(pools.map((pool) => pool.id));
    const missing = [...this.favoritePools.values()].filter((pool) => !ids.has(pool.id) && (pool.bot !== undefined || pool.solana !== undefined));
    return missing.length ? [...pools, ...missing] : pools;
  }

  state(): PoolFinderState {
    return {
      pools: this.withFavorites(this.pools),
      vaults: this.vaults,
      solStaking: this.staking,
      updatedAt: this.updatedAt,
      checked: this.checked,
      loading: this.running !== undefined,
      error: this.error,
      sources: this.sources,
      supported: this.platform.yieldPools !== undefined || this.platform.request !== undefined || this.chain !== undefined,
    };
  }

  /** Reads the lists again unless the data is younger than `maxAgeMs`. */
  refreshIfOlder(maxAgeMs: number): void {
    if (this.updatedAt !== undefined && Date.now() - this.updatedAt < maxAgeMs) return;
    void this.refresh();
  }

  /** The app often starts before the phone has a network: read again soon, not only when the app comes back. */
  private retryLater(): void {
    this.retryTimer = setTimeout(() => {
      // in the background the lists wait for the app to come back (refreshIfOlder)
      if (this.platform.backgroundStatus?.()?.appVisible !== false) void this.refresh();
    }, this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
    // Node (unit tests) must not stay alive for it; browsers have no unref
    (this.retryTimer as { unref?: () => void }).unref?.();
  }

  /** Reads all sources now; a second call while it runs waits for the same reading. */
  refresh(): Promise<void> {
    if (this.running) return this.running;
    clearTimeout(this.retryTimer);
    const load = this.platform.yieldPools;
    const request = this.platform.request ? (call: ApiRequest, timeoutMs: number) => this.platform.request!(call, timeoutMs) : undefined;
    if (!load && !request && !this.chain) {
      this.error = 'Diese App-Version kann die Pool-Listen noch nicht laden. Bitte die App aktualisieren.';
      this.onChange();
      return Promise.resolve();
    }
    const previous = this.pools;
    const got: Got = { catalog: this.catalog?.pools(), pages: this.pages?.pools(), fables: this.fables?.fees(), listing: this.listing, looked: [...this.looked.values()] };
    this.lastGot = got;
    this.lastPrevious = previous;
    this.askedFirst.clear();
    const statuses = new Map<PoolSource, SourceStatus>(POOL_SOURCES.map((source) => [source, { source, loading: true }]));
    this.statuses = statuses;
    const missing = (source: PoolSource, message: string) => statuses.set(source, { source, error: message });
    // what has come in so far, shown soon (the sources still loading keep their pools of the last reading)
    const show = () => this.takeSoon(got, previous);
    const llama = load
      ? (async () => {
          try {
            const response = await load(TIMEOUT_MS);
            if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
            const list = JSON.parse(response.body) as YieldPool[];
            if (!Array.isArray(list)) throw new Error('unerwartete Antwort');
            got.llama = finderPools(list);
            this.vaults = finderVaults(list);
            this.staking = solStaking(list);
            this.checked = list.length;
            statuses.set('defillama', { source: 'defillama' });
          } catch (error) {
            missing('defillama', reason(error));
          }
          show();
        })()
      : Promise.resolve(missing('defillama', 'braucht eine neuere App-Version')).then(() => undefined);
    const kyber = request
      ? (async () => {
          try {
            got.kyber = await this.loadKyber(request);
            statuses.set('kyberswap', { source: 'kyberswap' });
          } catch (error) {
            missing('kyberswap', reason(error));
          }
          show();
        })()
      : Promise.resolve(missing('kyberswap', 'braucht eine neuere App-Version')).then(() => undefined);
    const merkl = request
      ? (async () => {
          try {
            const pools = await this.loadMerkl(request);
            // Uniswap V4: only pools the bot can manage; KyberSwap's list has none with a hook, the others are looked up
            await kyber;
            got.merkl = await this.manageableV4(request, pools, got.kyber ?? []);
            statuses.set('merkl', { source: 'merkl' });
          } catch (error) {
            missing('merkl', reason(error));
          }
          show();
        })()
      : Promise.resolve(missing('merkl', 'braucht eine neuere App-Version')).then(() => undefined);
    const gecko = request
      ? (async () => {
          try {
            const { pools, trending } = await this.loadGecko(request);
            got.gecko = pools;
            got.trending = trending;
            statuses.set('geckoterminal', { source: 'geckoterminal' });
          } catch (error) {
            missing('geckoterminal', reason(error));
          }
          show();
        })()
      : Promise.resolve(missing('geckoterminal', 'braucht eine neuere App-Version')).then(() => undefined);
    const chain = this.chain
      ? (async () => {
          try {
            let soon: ReturnType<typeof setTimeout> | undefined;
            const { pools, failed } = await this.chain!.read((found) => {
              got.chainSoFar = [...new Map([...(got.chainSoFar ?? []), ...found].map((pool) => [pool.id, pool])).values()];
              // (the list is put together anew with each: those of a second together)
              soon ??= setTimeout(() => {
                soon = undefined;
                if (!got.chain) show();
              }, CHAINS_TOGETHER_MS);
            }).finally(() => clearTimeout(soon));
            if (!pools.length && failed.length) throw new Error(failed.join(', '));
            got.chain = pools;
            statuses.set('chain', { source: 'chain', ...(failed.length ? { note: `ohne ${failed.join(', ')}` } : {}) });
            show();
            // the CAKE farms: their volume and fees of the last day from DexScreener (DefiLlama has no PancakeSwap V3
            // pools on BNB Chain)
            if (request) got.screener = (await this.loadScreener(request, pools)) ?? this.lastScreener;
          } catch (error) {
            missing('chain', reason(error));
          }
          show();
        })()
      : Promise.resolve(missing('chain', 'braucht eine neuere App-Version')).then(() => undefined);
    // the directory comes first of what the others need: with its numbers DexScreener is not asked pool by pool
    const listing =
      request && this.listing
        ? this.listing.refresh().then((problem) => {
            statuses.set('dexscreener', { source: 'dexscreener', ...(problem ? { error: problem } : {}) });
            show();
          })
        : Promise.resolve(void statuses.delete('dexscreener'));
    // not waited for, their pools come in when they are there (takeLatePools): GeckoTerminal's pages after its trending
    // pools (it allows few calls a minute), the catalog's pools at once from DexScreener
    if (request) {
      void this.fables?.refresh();
      void Promise.all([gecko, listing]).then(() => (this.listing?.fresh() ? undefined : this.pages?.refresh()));
      void listing.then(() => this.catalog?.refresh());
    }
    this.running = (async () => {
      try {
        await Promise.all([llama, kyber, merkl, gecko, chain, listing]);
        if (this.soon) this.take(got, previous);
        const answered = [...statuses.values()].filter((status) => !status.error);
        if (!answered.length) {
          this.error = `Pool-Listen nicht geladen: ${[...statuses.values()].map(({ source, error }) => reasonOf(SOURCE_NAMES[source], error ?? '')).join(' · ')}.`;
          this.retryLater();
          return;
        }
        this.error = undefined;
        this.retryMs = this.firstRetryMs;
        this.updatedAt = Date.now();
        // the stars keep the newest data of their pools
        let changed = false;
        for (const pool of this.pools) {
          if (this.favoritePools.has(pool.id)) {
            this.favoritePools.set(pool.id, pool);
            changed = true;
          }
        }
        if (changed) this.saveFavorites();
        const saved: Saved = {
          rules: FINDER_RULES,
          updatedAt: this.updatedAt,
          checked: this.checked ?? 0,
          pools: await keepBest(this.pools, KEPT_PER_CATEGORY),
          vaults: keepBestVaults(this.vaults),
          solStaking: this.staking,
          sources: this.sources,
        };
        try {
          this.platform.storage.set(STORAGE_KEY, JSON.stringify(saved));
        } catch {
          // shown now, read again at the next start
        }
      } finally {
        this.running = undefined;
        this.onChange();
      }
    })();
    this.onChange();
    return this.running;
  }

  /** KyberSwap's lists: an answer that fails is left out, only none at all is an error. */
  private async loadKyber(request: Requester): Promise<FinderPool[]> {
    const lists = await Promise.allSettled(kyberListUrls().map((url) => getJson(request, url).then(parseKyberPools)));
    const pools = new Map<string, FinderPool>();
    for (const list of lists) if (list.status === 'fulfilled') for (const pool of list.value) pools.set(pool.id, pool);
    if (!pools.size) {
      const failed = lists.find((list): list is PromiseRejectedResult => list.status === 'rejected');
      throw failed ? failed.reason : new Error('keine Pools');
    }
    return [...pools.values()];
  }

  /** DexScreener's numbers of the farms among the pools read from the chain; undefined if it did not answer. */
  private async loadScreener(request: Requester, pools: readonly FinderPool[]): Promise<FinderPool[] | undefined> {
    const known = farmScreenerPools(pools);
    if (!known.size) return [];
    const found: FinderPool[] = [];
    let answered = false;
    for (const { chainId, url } of dexscreenerPoolUrls([...known.values()])) {
      try {
        found.push(...parseDexscreenerPools(await getJson(request, url), chainId, known));
        answered = true;
      } catch {
        // the other calls may still answer
      }
    }
    if (!answered) return undefined;
    this.lastScreener = found;
    return found;
  }

  private async loadMerkl(request: Requester): Promise<FinderPool[]> {
    return parseMerklPools(await getJson(request, merklUrl()));
  }

  private async loadGecko(request: Requester): Promise<{ pools: FinderPool[]; trending: TrendingMark[] }> {
    const lists = await Promise.allSettled(geckoUrls().map(({ network, url }) => getJson(request, url).then((raw) => parseGeckoPools(raw, network))));
    const pools: FinderPool[] = [];
    const trending: TrendingMark[] = [];
    for (const list of lists) {
      if (list.status !== 'fulfilled') continue;
      pools.push(...list.value.pools);
      trending.push(...list.value.trending);
    }
    if (!trending.length) {
      const failed = lists.find((list): list is PromiseRejectedResult => list.status === 'rejected');
      throw failed ? failed.reason : new Error('keine Pools');
    }
    return { pools, trending };
  }

  /**
   * Merkl's Uniswap V4 pools without a hook or with one the bot can live with: those in KyberSwap's list (it lists V4
   * pools without hook only), the others by the key the chain has of them, or else looked up at KyberSwap. A pool
   * nobody knows is left out (its hook could keep the bot out).
   */
  private async manageableV4(request: Requester, pools: FinderPool[], kyber: readonly FinderPool[]): Promise<FinderPool[]> {
    const known = new Set(kyber.map((pool) => pool.id));
    let lookups = 0;
    const checked = await Promise.all(
      pools.map(async (pool) => {
        if (pool.bot !== 'uniswap-v4' || known.has(pool.id)) return pool;
        if (!pool.chainId || !pool.address) return undefined;
        const info = await this.v4Pool?.(pool.chainId, pool.address).catch(() => undefined);
        if (info !== undefined) {
          const fee = v4LpPips(info);
          if (fee === undefined) return undefined;
          return info.hook ? { ...pool, fee, hook: info.hook } : pool;
        }
        if (++lookups > MAX_HOOK_LOOKUPS) return undefined;
        try {
          const key = parseKyberV4Key(await getJson(request, kyberPoolUrl(pool.chainId, pool.address)));
          return key && key.hooks === ZERO ? pool : undefined;
        } catch {
          return undefined;
        }
      }),
    );
    return checked.filter((pool): pool is FinderPool => pool !== undefined);
  }
}

/** The merged list; sources that did not answer (yet) keep their pools of the last reading. */
function compose(got: Got, previous: readonly FinderPool[]): FinderPool[] {
  const have = new Set<PoolSource>();
  if (got.llama) have.add('defillama');
  if (got.kyber) have.add('kyberswap');
  if (got.merkl) have.add('merkl');
  if (got.gecko) have.add('geckoterminal');
  if (got.chain) have.add('chain');
  // the catalog's pools, once read: one DefiLlama lists by now would stay a second time
  const { listing } = got;
  const listed = listing?.entries() ?? [];
  if (got.catalog?.length || listed.length) have.add('dexscreener');
  // (the program that makes the directory has none, and takes what every source names)
  const hidden = (pool: FinderPool) => listing !== undefined && (listing.gone(pool) || (isHearsay(pool) && !listing.has(pool.chainId!, pool.address!)));
  /** What the app has read of a pool itself counts more than what others say of it. */
  const looked = new Map(got.looked?.map((pool) => [pool.id, pool]));
  const ownOf = (pool: FinderPool) => {
    const own = pool.address ? looked.get(`${pool.chainId}:${pool.address.toLowerCase()}`) : undefined;
    return own && (hidden(pool) || (!pool.gauge && pool.tvlUsd > own.tvlUsd * MOST_CLAIMED)) ? own : undefined;
  };
  const merged = mergePools(
    got.llama ?? [],
    [got.chain ?? [...(got.chainSoFar ?? [])], got.screener ?? [], got.kyber ?? [], got.gecko ?? [], [...(got.pages ?? [])], [...(got.catalog ?? [])], listed, [...(got.looked ?? [])], got.merkl ?? []],
    got.trending ?? [],
  ).flatMap((pool) => ownOf(pool) ?? (hidden(pool) ? [] : (listing?.renewed(pool) ?? pool)));
  if (!got.chain) {
    // the directory names them as well, without what their gauge pays and the APR by range: until the chain is read anew,
    // the last reading stays (until 2.3.3 each new reading left the cards of Aero's pools empty for 20 seconds and more)
    const before = new Map(previous.flatMap((pool) => (pool.gauge && pool.sources?.includes('chain') ? [[pool.id, pool] as const] : [])));
    if (before.size) merged.forEach((pool, index) => (merged[index] = (!pool.gauge && before.get(pool.id)) || pool));
  }
  const ids = new Set(merged.map((pool) => pool.id));
  const carried = previous.filter((pool) => !ids.has(pool.id) && !hidden(pool) && (pool.bot !== undefined || pool.solana !== undefined) && (pool.sources ?? ['defillama']).every((source) => !have.has(source)));
  return withFablesFees([...merged, ...carried], got.fables ?? []);
}

async function getJson(request: Requester, url: string): Promise<unknown> {
  const response = await request({ method: 'GET', url }, SOURCE_TIMEOUT_MS);
  if (response.status !== 200) throw new Error(response.status === 429 ? 'zu viele Anfragen, später noch einmal' : `HTTP ${response.status || 'ohne Antwort'}`);
  try {
    return JSON.parse(response.body);
  } catch {
    throw new Error('unlesbare Antwort');
  }
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
