// Live data of the tokenized ETFs, metals and commodities (the tab "ETF" and the pool finder): price, liquidity and
// the pool with the most liquidity of each token of the catalog that had liquidity when it was made, from
// GeckoTerminal ("tokens/multi", 30 tokens a call). GeckoTerminal allows few calls a minute without a key: the calls go
// one after the other with a pause, a refused one is tried once more after a longer pause, and the answers are kept
// for an hour (also between starts of the app).
import { type FinderPool } from '../pools.ts';
import { parseGeckoTopPools } from '../pool-sources.ts';
import { type RwaLive, parseRwaLive, rwaLiveUrls } from '../rwa.ts';
import { sleep } from '../timers.ts';
import type { AppPlatform, ApiRequest } from './device.ts';

const STORAGE_KEY = 'rwaMarket';
/** Data younger than this is not read again. */
export const RWA_MAX_AGE_MS = 60 * 60_000;
const TIMEOUT_MS = 30_000;
/** Pause between two calls, and before the second try of a refused one. */
const PAUSE_MS = 2_500;
const RETRY_PAUSE_MS = 20_000;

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

  constructor(
    private readonly platform: AppPlatform,
    private readonly onChange: () => void,
    private readonly pauseMs = PAUSE_MS,
  ) {
    try {
      const text = platform.storage.get(STORAGE_KEY);
      if (text) {
        const saved = JSON.parse(text) as Saved;
        if (Array.isArray(saved.live) && typeof saved.updatedAt === 'number') {
          this.live = new Map(saved.live);
          this.pools = Array.isArray(saved.pools) ? saved.pools : [];
          this.updatedAt = saved.updatedAt;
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
      loading: this.running !== undefined,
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

  /** Pools of the DEXes the bot can manage that GeckoTerminal named as the most liquid of a token (pool finder). */
  topPools(): readonly FinderPool[] {
    return this.pools;
  }

  /** Reads the data unless it is younger than `maxAgeMs`; waits for a reading that runs. */
  refresh(maxAgeMs = RWA_MAX_AGE_MS): Promise<void> {
    if (this.running) return this.running;
    if (this.updatedAt !== undefined && Date.now() - this.updatedAt < maxAgeMs) return Promise.resolve();
    const request = this.platform.request;
    if (!request) {
      this.error = 'Diese App-Version kann die Kurse noch nicht laden. Bitte die App aktualisieren.';
      this.onChange();
      return Promise.resolve();
    }
    const calls = rwaLiveUrls();
    this.done = 0;
    this.total = calls.length;
    const live = new Map<string, RwaLive>();
    const pools = new Map<string, FinderPool>();
    let failed: string | undefined;
    let answered = 0;
    this.running = (async () => {
      try {
        for (const [index, call] of calls.entries()) {
          if (index > 0) await sleep(this.pauseMs);
          try {
            const raw = await this.get(request.bind(this.platform), call.url);
            for (const [key, value] of parseRwaLive(raw, call.chainId)) live.set(key, value);
            answered++;
            for (const pool of parseGeckoTopPools(raw, call.network)) pools.set(pool.id, pool);
          } catch (error) {
            failed = error instanceof Error ? error.message : String(error);
          }
          this.done = index + 1;
          // what came so far replaces the old data of these tokens
          for (const [key, value] of live) this.live.set(key, value);
          this.onChange();
        }
        if (!answered && calls.length) {
          this.error = `Kurse nicht geladen: ${failed ?? 'keine Antwort'}.`;
          return;
        }
        this.error = undefined;
        this.live = live;
        this.pools = [...pools.values()];
        this.updatedAt = Date.now();
        try {
          const saved: Saved = { updatedAt: this.updatedAt, live: [...live], pools: this.pools };
          this.platform.storage.set(STORAGE_KEY, JSON.stringify(saved));
        } catch {
          // shown now, read again at the next start
        }
        for (const listener of this.loaded) listener();
      } finally {
        this.running = undefined;
        this.onChange();
      }
    })();
    this.onChange();
    return this.running;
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
