// GeckoTerminal's pools by volume of the DEXes DefiLlama has no pools of (src/pool-sources.ts GECKO_PAGES: PancakeSwap V3
// on BNB Chain, Uniswap V3 on Unichain, Ramses V3 on Robinhood Chain …), for the pool finder. The API allows few calls a
// minute without a key: one page after the other with a pause, a refused one once more after a longer pause, and the
// answers are kept for an hour (also between starts of the app). Of the Uniswap V4 pools the chain names fee and hook.
import { POOL_FIELDS } from '../pools.ts';
import { savedEntries } from '../saved.ts';
import type { FinderPool } from '../pools.ts';
import { type GeckoV4Pool, type V4PoolInfo, geckoPageUrls, geckoV4Entry, parseGeckoPage } from '../pool-sources.ts';
import { sleep } from '../timers.ts';
import type { AppPlatform } from './device.ts';

const STORAGE_KEY = 'dexPages';
/** Pages younger than this are not read again. */
export const DEX_PAGES_MAX_AGE_MS = 60 * 60_000;
/** Some pages did not answer: read again after this time. */
const PARTIAL_AGE_MS = 5 * 60_000;
const TIMEOUT_MS = 30_000;
/** Pause between two calls, and before the second try of a refused one. */
const PAUSE_MS = 2_500;
const RETRY_PAUSE_MS = 20_000;

/** Which pools the pages' reader takes; another number in the kept pools: read again (2: Uniswap V4 pools with a hook too). */
const RULES = 2;

interface Saved {
  updatedAt: number;
  rules?: number;
  pools: FinderPool[];
}

export class DexPages {
  private kept: FinderPool[] = [];
  private updatedAt?: number;
  private running?: Promise<void>;
  private readonly listeners: (() => void)[] = [];

  constructor(
    private readonly platform: AppPlatform,
    /** Key of a Uniswap V4 pool as its position manager has it, with its hook's fee; throws where it is unknown. */
    private readonly v4Pool: (chainId: string, poolId: string) => Promise<V4PoolInfo>,
    private readonly pauses: { between: number; retry: number } = { between: PAUSE_MS, retry: RETRY_PAUSE_MS },
  ) {
    try {
      const saved = JSON.parse(platform.storage.get(STORAGE_KEY) ?? 'null') as Saved | null;
      if (saved && Array.isArray(saved.pools) && typeof saved.updatedAt === 'number') {
        this.kept = savedEntries<FinderPool>(saved.pools, POOL_FIELDS);
        if (saved.rules === RULES) this.updatedAt = saved.updatedAt;
      }
    } catch {
      // read again at the next refresh
    }
  }

  /** Called whenever pools came in (after every page). */
  onLoaded(listener: () => void): void {
    this.listeners.push(listener);
  }

  pools(): readonly FinderPool[] {
    return this.kept;
  }

  /** Reads the pages unless they are younger than `maxAgeMs`; waits for a reading that runs. */
  refresh(maxAgeMs = DEX_PAGES_MAX_AGE_MS): Promise<void> {
    if (this.running) return this.running;
    if (this.updatedAt !== undefined && Date.now() - this.updatedAt < maxAgeMs) return Promise.resolve();
    if (!this.platform.request) return Promise.resolve();
    this.running = this.read().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async read(): Promise<void> {
    const found = new Map<string, FinderPool>();
    let answered = 0;
    const calls = geckoPageUrls();
    for (const [index, { network, url }] of calls.entries()) {
      if (index > 0) await sleep(this.pauses.between);
      let page: ReturnType<typeof parseGeckoPage>;
      try {
        page = parseGeckoPage(await this.get(url), network);
      } catch {
        // the pools of this page keep their numbers of the last reading
        continue;
      }
      answered++;
      const fresh = [...page.pools, ...(await this.v4Entries(page.v4))];
      for (const pool of fresh) found.set(pool.id, pool);
      if (!fresh.length) continue;
      const ids = new Set(fresh.map((pool) => pool.id));
      this.kept = [...this.kept.filter((pool) => !ids.has(pool.id)), ...fresh];
      for (const listener of this.listeners) listener();
    }
    if (!answered) return;
    // all pages read: what is in none of them any more goes, else it stays for this time
    if (answered === calls.length) this.kept = [...found.values()];
    this.updatedAt = Date.now() - (answered === calls.length ? 0 : DEX_PAGES_MAX_AGE_MS - PARTIAL_AGE_MS);
    try {
      const saved: Saved = { updatedAt: this.updatedAt, rules: RULES, pools: this.kept };
      this.platform.storage.set(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // shown now, read again at the next start
    }
    for (const listener of this.listeners) listener();
  }

  /** The V4 pools the bot can manage, with the fee the chain names; one the chain does not know is left out. */
  private async v4Entries(pools: readonly GeckoV4Pool[]): Promise<FinderPool[]> {
    const entries = await Promise.all(
      pools.map(async (pool) => {
        try {
          return geckoV4Entry(pool, await this.v4Pool(pool.chainId, pool.address));
        } catch {
          return undefined;
        }
      }),
    );
    return entries.filter((entry): entry is FinderPool => entry !== undefined);
  }

  /** One call; refused for too many calls ("429"): once more after a longer pause. */
  private async get(url: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      const response = await this.platform.request!({ method: 'GET', url }, TIMEOUT_MS);
      if (response.status === 429 && attempt === 0) {
        await sleep(this.pauses.retry);
        continue;
      }
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      return JSON.parse(response.body);
    }
  }
}
