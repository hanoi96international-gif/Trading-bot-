// Live data of the tokenized ETFs, metals and commodities (the tab "ETF" and the pool finder): price, liquidity and
// the pool with the most liquidity of each token of the catalog that had liquidity when it was made, from
// GeckoTerminal ("tokens/multi", 30 tokens a call), and the numbers of every pool of these tokens the bot can manage
// (the catalog's RWA_POOLS, the Uniswap V4 pools with a hook HOOK_POOLS, on Solana RWA_SOLANA_POOLS) from DexScreener ("pairs", 30 pools a call). GeckoTerminal allows few calls a minute
// without a key: the calls go one after the other with a pause, a refused one is tried once more after a longer
// pause, and the answers are kept for an hour (also between starts of the app). DexScreener allows far more; its
// calls come first. Of the pools on the EVM chains the app's own directory (pool-listing.ts) has these numbers already:
// while it is of today, only Solana's pools are asked for.
import { savedEntries, savedPairs } from '../saved.ts';
import { POOL_FIELDS, type FinderPool } from '../pools.ts';
import { dexscreenerPoolUrls, dexscreenerPools, dexscreenerSolanaUrls, type V4PoolInfo, parseDexscreenerPools, parseDexscreenerSolana, parseGeckoTopPools, withHookNow } from '../pool-sources.ts';
import { HOOK_POOLS } from '../hook-pool-data.ts';
import type { PoolListing } from './pool-listing.ts';
import { RWA_POOLS, RWA_SOLANA_POOLS, type RwaLive, type RwaPool, type RwaSolanaPool, parseRwaLive, rwaLiveUrls } from '../rwa.ts';
import { sleep } from '../timers.ts';
import type { AppPlatform, ApiRequest } from './device.ts';

const STORAGE_KEY = 'rwaMarket';
/** Data younger than this is not read again. */
export const RWA_MAX_AGE_MS = 60 * 60_000;
const TIMEOUT_MS = 30_000;
/** Pause between two calls, and before the second try of a refused one. */
const PAUSE_MS = 2_500;
const RETRY_PAUSE_MS = 20_000;
/** Pools whose hooks are asked at the same time. */
const HOOKS_AT_ONCE = 5;
/** Pause between two of DexScreener's calls (it allows about 300 a minute). */
const SCREENER_PAUSE_MS = 400;

export interface RwaMarketState {
  live: ReadonlyMap<string, RwaLive>;
  /** Time of the data shown (ms). */
  updatedAt?: number;
  loading: boolean;
  /** Calls done and planned of the running reading. */
  done: number;
  total: number;
  /** Nothing could be read. */
  error?: string;
  /** False in an app whose Java side cannot make the calls. */
  supported: boolean;
}

interface Saved {
  updatedAt: number;
  live: [string, RwaLive][];
  pools: FinderPool[];
  /** What was asked for (askedFor): an update of the app may bring more pools. */
  asked?: string;
}

export class RwaMarket {
  private live = new Map<string, RwaLive>();
  private pools: FinderPool[] = [];
  private updatedAt?: number;
  private running?: Promise<void>;
  private error?: string;
  private done = 0;
  private total = 0;
  private readonly loaded: (() => void)[] = [];
  /** What was asked for at the last reading (askedFor): other pools or tokens by now, and it is read again, however young it is. */
  private askedBefore?: string;
  /** Ends the wait before GeckoTerminal's calls: the tab "ETF" was opened. */
  private hurry?: () => void;
  /** Waiting for that: nothing is loading, a tap on "Aktualisieren" goes on at once. */
  private waiting = false;

  constructor(
    private readonly platform: AppPlatform,
    private readonly onChange: () => void,
    private readonly pauseMs = PAUSE_MS,
    private readonly catalogPools: readonly RwaPool[] = [...RWA_POOLS, ...HOOK_POOLS],
    private readonly solanaPools: readonly RwaSolanaPool[] = RWA_SOLANA_POOLS,
    /** Key of a Uniswap V4 pool with what its hook takes now; throws where the chain does not tell. */
    private readonly v4Pool?: (chainId: string, poolId: string) => Promise<V4PoolInfo>,
    /** The directory of pools: the pools found since the app was made, with their numbers. */
    private readonly listing?: Pick<PoolListing, 'pools' | 'solanaPools' | 'fresh' | 'freshOnSolana'>,
  ) {
    try {
      const text = platform.storage.get(STORAGE_KEY);
      if (text) {
        const saved = JSON.parse(text) as Saved;
        if (Array.isArray(saved.live) && typeof saved.updatedAt === 'number') {
          this.live = new Map(savedPairs<RwaLive>(saved.live, { liquidityUsd: 'number' }));
          this.pools = savedEntries<FinderPool>(saved.pools, POOL_FIELDS);
          this.updatedAt = saved.updatedAt;
          this.askedBefore = saved.asked ?? '';
        }
      }
    } catch {
      // read again at the next refresh
    }
  }

  state(): RwaMarketState {
    return {
      live: this.live,
      updatedAt: this.updatedAt,
      loading: this.running !== undefined && !this.waiting,
      done: this.done,
      total: this.total,
      error: this.error,
      supported: this.platform.request !== undefined,
    };
  }

  /** Called after each reading that brought data (the pool finder takes the new pools). */
  onLoaded(listener: () => void): void {
    this.loaded.push(listener);
  }

  /**
   * Pools of the DEXes the bot can manage (pool finder): those GeckoTerminal named as the most liquid of a token, and
   * all of the catalog's with DexScreener's numbers.
   */
  topPools(): readonly FinderPool[] {
    return this.pools;
  }

  /** The pools on the EVM chains to ask DexScreener about: none while the directory has their numbers of today. */
  private asked(): RwaPool[] {
    if (this.listing?.fresh()) return [];
    const pools = new Map([...(this.listing?.pools() ?? []), ...this.catalogPools].map((pool) => [`${pool.chainId}:${pool.address}`, pool as RwaPool]));
    return dexscreenerPools([...pools.values()]);
  }

  private askedOnSolana(): RwaSolanaPool[] {
    if (this.listing?.freshOnSolana()) return [];
    return [...new Map([...(this.listing?.solanaPools() ?? []), ...this.solanaPools].map((pool) => [pool.address, pool])).values()];
  }

  /** The pools and tokens asked for in one short text (FNV-1a over the calls). */
  private askedFor(): string {
    const urls = [
      ...dexscreenerPoolUrls(this.asked()).map(({ url }) => url),
      ...dexscreenerSolanaUrls(this.askedOnSolana()),
      ...rwaLiveUrls().map(({ url }) => url),
    ].join(' ');
    let hash = 0x811c9dc5;
    for (let index = 0; index < urls.length; index++) hash = Math.imul(hash ^ urls.charCodeAt(index), 0x01000193) >>> 0;
    return hash.toString(16);
  }

  /**
   * Reads the data unless it is younger than `maxAgeMs`; waits for a reading that runs. `before`: calls to GeckoTerminal
   * that come first (it allows few a minute). DexScreener's pools do not wait for them, nor does a reading that a call
   * without `before` asks for (the tab "ETF").
   */
  refresh(maxAgeMs = RWA_MAX_AGE_MS, before?: Promise<unknown>): Promise<void> {
    if (this.running) {
      if (!before) this.hurry?.();
      return this.running;
    }
    if (this.updatedAt !== undefined && Date.now() - this.updatedAt < maxAgeMs && this.askedBefore === this.askedFor()) return Promise.resolve();
    const request = this.platform.request;
    if (!request) {
      this.error = 'Diese App-Version kann die Kurse noch nicht laden. Bitte die App aktualisieren.';
      this.onChange();
      return Promise.resolve();
    }
    const calls = rwaLiveUrls();
    const askedFor = this.askedFor();
    const screened = this.asked();
    const known = new Map(screened.map((pool) => [`${pool.chainId}:${pool.address}`, pool]));
    const solanaPools = this.askedOnSolana();
    const onSolana = new Map(solanaPools.map((pool) => [pool.address, pool]));
    const screenerCalls = [
      ...dexscreenerPoolUrls(screened).map(({ chainId, url }) => ({ url, parse: (raw: unknown) => parseDexscreenerPools(raw, chainId, known) })),
      ...dexscreenerSolanaUrls(solanaPools).map((url) => ({ url, parse: (raw: unknown) => parseDexscreenerSolana(raw, onSolana) })),
    ];
    this.done = 0;
    this.total = screenerCalls.length + calls.length;
    const live = new Map<string, RwaLive>();
    const pools = new Map<string, FinderPool>();
    const screenedPools = new Map<string, FinderPool>();
    let failed: string | undefined;
    let answered = 0;
    let geckoAnswered = 0;
    let screenerAnswered = 0;
    const poolsBefore = this.pools;
    const geckoFree = before && Promise.race([before.catch(() => undefined), new Promise<void>((resolve) => (this.hurry = resolve))]);
    this.running = (async () => {
      try {
        for (const [index, call] of screenerCalls.entries()) {
          if (index > 0) await sleep(SCREENER_PAUSE_MS);
          try {
            const raw = await this.get(request.bind(this.platform), call.url);
            for (const pool of call.parse(raw)) screenedPools.set(pool.id, pool);
            answered++;
            screenerAnswered++;
          } catch (error) {
            failed = error instanceof Error ? error.message : String(error);
          }
          this.done = index + 1;
        }
        // the pool finder gets these at once (GeckoTerminal's calls take a minute or more)
        if (screenedPools.size) {
          this.pools = [...this.pools.filter((pool) => !screenedPools.has(pool.id) && pool.sources?.[0] !== 'dexscreener'), ...screenedPools.values()];
          for (const listener of this.loaded) listener();
          if (await this.hooksNow(screenedPools)) {
            this.pools = this.pools.flatMap((pool) => (pool.hook && pool.sources?.[0] === 'dexscreener' ? (screenedPools.get(pool.id) ?? []) : pool));
            for (const listener of this.loaded) listener();
          }
        }
        if (calls.length && geckoFree) {
          this.waiting = true;
          this.onChange();
          await geckoFree;
          this.waiting = false;
        }
        for (const [index, call] of calls.entries()) {
          if (index > 0) await sleep(this.pauseMs);
          try {
            const raw = await this.get(request.bind(this.platform), call.url);
            for (const [key, value] of parseRwaLive(raw, call.chainId)) live.set(key, value);
            answered++;
            geckoAnswered++;
            for (const pool of parseGeckoTopPools(raw, call.network)) pools.set(pool.id, pool);
          } catch (error) {
            failed = error instanceof Error ? error.message : String(error);
          }
          this.done = screenerCalls.length + index + 1;
          // what came so far replaces the old data of these tokens
          for (const [key, value] of live) this.live.set(key, value);
          this.onChange();
        }
        if (!answered && calls.length + screenerCalls.length) {
          this.error = `Kurse nicht geladen: ${failed ?? 'keine Antwort'}.`;
          return;
        }
        // without GeckoTerminal's answers the prices of the last reading stay (DexScreener brought the pools)
        this.error = geckoAnswered || !calls.length ? undefined : `Kurse nicht geladen: ${failed ?? 'keine Antwort'}.`;
        if (geckoAnswered || !calls.length) this.live = live;
        // DexScreener's numbers first where both name a pool: GeckoTerminal had 109 of the 301 thousand $ traded in
        // wQQQx/USDG on Ink on 27.12.2026, DexScreener all of it (notes/pool-suche)
        for (const [id, pool] of screenedPools) pools.set(id, pool);
        // without any of DexScreener's answers its pools of the last reading stay (it was not asked: the directory has them)
        if (!screenerAnswered && screenerCalls.length) for (const pool of poolsBefore) if (pool.sources?.[0] === 'dexscreener' && !pools.has(pool.id)) pools.set(pool.id, pool);
        this.pools = [...pools.values()];
        this.updatedAt = Date.now();
        // (asked again at the next chance if DexScreener, which has the new pools, did not answer)
        if (screenerAnswered || !screenerCalls.length) this.askedBefore = askedFor;
        try {
          const saved: Saved = { updatedAt: this.updatedAt, live: [...this.live], pools: this.pools, ...(this.askedBefore === askedFor ? { asked: askedFor } : {}) };
          this.platform.storage.set(STORAGE_KEY, JSON.stringify(saved));
        } catch {
          // shown now, read again at the next start
        }
        for (const listener of this.loaded) listener();
      } finally {
        this.running = undefined;
        this.hurry = undefined;
        this.waiting = false;
        this.onChange();
      }
    })();
    this.onChange();
    return this.running;
  }

  /** What the hooks of these pools take now, a few at a time; a pool whose hook takes too much goes. True: something changed. */
  private async hooksNow(pools: Map<string, FinderPool>): Promise<boolean> {
    const hooked = [...pools.values()].filter((pool) => pool.hook && pool.chainId && pool.address);
    if (!this.v4Pool || !hooked.length) return false;
    let changed = false;
    await Promise.all(
      Array.from({ length: HOOKS_AT_ONCE }, async () => {
        for (let pool = hooked.pop(); pool; pool = hooked.pop()) {
          const info = await this.v4Pool!(pool.chainId!, pool.address!).catch(() => undefined);
          // no answer: the catalog's numbers stay
          if (!info) continue;
          const now = withHookNow(pool, info);
          if (now) pools.set(pool.id, now);
          else pools.delete(pool.id);
          changed = true;
        }
      }),
    );
    return changed;
  }

  /** One call; refused for too many calls ("429"): once more after a longer pause. */
  private async get(request: (call: ApiRequest, timeoutMs: number) => Promise<{ status: number; body: string }>, url: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      const response = await request({ method: 'GET', url }, TIMEOUT_MS);
      if (response.status === 429 && attempt === 0) {
        await sleep(RETRY_PAUSE_MS);
        continue;
      }
      if (response.status !== 200) throw new Error(response.status === 429 ? 'zu viele Anfragen, später noch einmal' : `HTTP ${response.status || 'ohne Antwort'}`);
      try {
        return JSON.parse(response.body);
      } catch {
        throw new Error('unlesbare Antwort');
      }
    }
  }
}
