// The pools the app was made with, of the tokenized ETFs, stocks, metals and commodities (RWA_POOLS, on Solana
// RWA_SOLANA_POOLS) and the Uniswap V4 pools with a hook (HOOK_POOLS), with DexScreener's numbers of today (30 pools a
// call), for the pool finder: the lists of yields miss most of them. The app's own directory (pool-listing.ts) names them
// all with their numbers: while it is of today nothing is asked for here; an old one still names pools the app was not made
// with. The answers are kept for an hour (also between starts of the app).
import { savedEntries } from '../saved.ts';
import { POOL_FIELDS, type FinderPool } from '../pools.ts';
import { dexscreenerPoolUrls, dexscreenerPools, dexscreenerSolanaUrls, type V4PoolInfo, parseDexscreenerPools, parseDexscreenerSolana, withHookNow } from '../pool-sources.ts';
import { HOOK_POOLS } from '../hook-pool-data.ts';
import type { PoolListing } from './pool-listing.ts';
import { RWA_POOLS, RWA_SOLANA_POOLS, type RwaPool, type RwaSolanaPool } from '../rwa.ts';
import { sleep } from '../timers.ts';
import type { AppPlatform } from './device.ts';

const STORAGE_KEY = 'rwaMarket';
/** Numbers younger than this are not read again. */
const MAX_AGE_MS = 60 * 60_000;
const TIMEOUT_MS = 30_000;
/** Pause between two calls (DexScreener allows about 300 a minute), and before the second try of a refused one. */
const PAUSE_MS = 400;
const RETRY_PAUSE_MS = 20_000;
/** Pools whose hooks are asked at the same time. */
const HOOKS_AT_ONCE = 5;

interface Saved {
  updatedAt: number;
  pools: FinderPool[];
  /** What was asked for (askedFor): an update of the app may bring more pools. */
  asked?: string;
}

export class CatalogPools {
  private read: FinderPool[] = [];
  private updatedAt?: number;
  private running?: Promise<void>;
  private readonly loaded: (() => void)[] = [];
  /** What was asked for at the last reading (askedFor): other pools by now, and it is read again, however young it is. */
  private askedBefore?: string;

  constructor(
    private readonly platform: Pick<AppPlatform, 'storage' | 'request'>,
    private readonly catalog: readonly RwaPool[] = [...RWA_POOLS, ...HOOK_POOLS],
    private readonly solana: readonly RwaSolanaPool[] = RWA_SOLANA_POOLS,
    /** Key of a Uniswap V4 pool with what its hook takes now; throws where the chain does not tell. */
    private readonly v4Pool?: (chainId: string, poolId: string) => Promise<V4PoolInfo>,
    private readonly listing?: Pick<PoolListing, 'pools' | 'solanaPools' | 'fresh' | 'freshOnSolana'>,
  ) {
    try {
      const saved = JSON.parse(platform.storage.get(STORAGE_KEY) ?? 'null') as Saved | null;
      if (saved && typeof saved.updatedAt === 'number') {
        this.read = savedEntries<FinderPool>(saved.pools, POOL_FIELDS);
        this.updatedAt = saved.updatedAt;
        this.askedBefore = saved.asked ?? '';
      }
    } catch {
      // read again at the next refresh
    }
  }

  /** Called after each reading that brought something (the pool finder takes the new pools). */
  onLoaded(listener: () => void): void {
    this.loaded.push(listener);
  }

  pools(): readonly FinderPool[] {
    return this.read;
  }

  /** The pools on the EVM chains to ask for: none while the directory has their numbers of today. */
  private asked(): RwaPool[] {
    if (this.listing?.fresh()) return [];
    const pools = new Map([...(this.listing?.pools() ?? []), ...this.catalog].map((pool) => [`${pool.chainId}:${pool.address}`, pool as RwaPool]));
    return dexscreenerPools([...pools.values()]);
  }

  private askedOnSolana(): RwaSolanaPool[] {
    if (this.listing?.freshOnSolana()) return [];
    return [...new Map([...(this.listing?.solanaPools() ?? []), ...this.solana].map((pool) => [pool.address, pool])).values()];
  }

  /** The calls of a reading. */
  private calls(): { url: string; parse: (raw: unknown) => FinderPool[] }[] {
    const pools = this.asked();
    const known = new Map(pools.map((pool) => [`${pool.chainId}:${pool.address}`, pool]));
    const solana = this.askedOnSolana();
    const onSolana = new Map(solana.map((pool) => [pool.address, pool]));
    return [
      ...dexscreenerPoolUrls(pools).map(({ chainId, url }) => ({ url, parse: (raw: unknown) => parseDexscreenerPools(raw, chainId, known) })),
      ...dexscreenerSolanaUrls(solana).map((url) => ({ url, parse: (raw: unknown) => parseDexscreenerSolana(raw, onSolana) })),
    ];
  }

  /** Reads the numbers unless they are younger than `maxAgeMs`; waits for a reading that runs. */
  refresh(maxAgeMs = MAX_AGE_MS): Promise<void> {
    if (this.running) return this.running;
    if (!this.platform.request) return Promise.resolve();
    const calls = this.calls();
    const askedFor = shortOf(calls.map(({ url }) => url).join(' '));
    if (this.updatedAt !== undefined && Date.now() - this.updatedAt < maxAgeMs && this.askedBefore === askedFor) return Promise.resolve();
    this.running = (async () => {
      const read = new Map<string, FinderPool>();
      const failed: string[] = [];
      for (const [index, { url, parse }] of calls.entries()) {
        if (index > 0) await sleep(PAUSE_MS);
        try {
          for (const pool of parse(await this.get(url))) read.set(pool.id, pool);
        } catch {
          failed.push(url);
        }
      }
      if (calls.length && failed.length === calls.length) return;
      // the pools of a call without an answer keep their last numbers
      for (const pool of this.read) if (pool.address && !read.has(pool.id) && failed.some((url) => url.includes(pool.address!))) read.set(pool.id, pool);
      this.take(read);
      if (await this.hooksNow(read)) this.take(read);
      this.updatedAt = Date.now();
      // (they are asked for again at the next chance, not only after an hour)
      this.askedBefore = failed.length ? undefined : askedFor;
      try {
        const saved: Saved = { updatedAt: this.updatedAt, pools: this.read, ...(this.askedBefore ? { asked: this.askedBefore } : {}) };
        this.platform.storage.set(STORAGE_KEY, JSON.stringify(saved));
      } catch {
        // shown now, read again at the next start
      }
    })().finally(() => (this.running = undefined));
    return this.running;
  }

  private take(read: ReadonlyMap<string, FinderPool>): void {
    this.read = [...read.values()];
    for (const listener of this.loaded) listener();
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

  /** One call; refused for too many calls ("429"): once more after a pause. */
  private async get(url: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      const response = await this.platform.request!({ method: 'GET', url }, TIMEOUT_MS);
      if (response.status === 429 && attempt === 0) {
        await sleep(RETRY_PAUSE_MS);
        continue;
      }
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      return JSON.parse(response.body);
    }
  }
}

/** A long text in a few characters (FNV-1a). */
function shortOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
  return hash.toString(16);
}
