// Live data of Hyperliquid's stock, index, ETF, commodity, currency and interest-rate markets for the tab "ETF" (see
// src/hyperliquid-funds.ts): HyperCore's spot market (the stock, fund and gold tokens, and the names of the margin
// tokens), the list of perp DEXes, what they say about their markets (category and shown name), then the markets of
// Hyperliquid's own perp DEX and of each builder-deployed one, one call after the other with a short pause. A DEX that
// did not answer keeps its markets of the last reading. Kept for 15 minutes (also between starts of the app).
import { savedEntries } from '../saved.ts';
import {
  type HlAnnotation,
  type HlMarket,
  hlInfoRequest,
  parseAnnotations,
  parsePerpDexs,
  parsePerpMarkets,
  parseSpotFunds,
  perpCoins,
  spotTokenNames,
} from '../hyperliquid-funds.ts';
import { sleep } from '../timers.ts';
import type { AppPlatform, ApiRequest } from './device.ts';
import type { HttpResponse } from './platform.ts';

const STORAGE_KEY = 'hlFunds';
/** Format of the saved data: data of another format is read anew. */
const FORMAT = 2;
/** Data younger than this is not read again. */
export const HL_FUNDS_MAX_AGE_MS = 15 * 60_000;
/** After a reading that brought nothing, the next one waits this long (the tab asks at every drawing). */
const RETRY_AFTER_MS = 60_000;
const TIMEOUT_MS = 20_000;
/** Pause between two calls (Hyperliquid allows 1.200 weight a minute; these calls weigh 20 each). */
const PAUSE_MS = 300;
/** Pause before the second try of a call refused for too many calls. */
const RETRY_PAUSE_MS = 5_000;

export interface HlFundsState {
  markets: readonly HlMarket[];
  /** Time of the data shown (ms). */
  updatedAt?: number;
  loading: boolean;
  /** Nothing could be read. */
  error?: string;
  /** False in an app whose Java side cannot make the calls. */
  supported: boolean;
}

interface Saved {
  format: number;
  updatedAt: number;
  markets: HlMarket[];
}

export class HlFunds {
  /** Changes with every new data (part of the tab's signature). */
  version = 0;
  private markets: HlMarket[] = [];
  private updatedAt?: number;
  private running?: Promise<void>;
  private error?: string;
  private failedAt?: number;

  constructor(
    private readonly platform: AppPlatform,
    private readonly onChange: () => void,
    private readonly pauseMs = PAUSE_MS,
  ) {
    try {
      const text = platform.storage.get(STORAGE_KEY);
      if (text) {
        const saved = JSON.parse(text) as Saved;
        if (saved.format === FORMAT && Array.isArray(saved.markets) && typeof saved.updatedAt === 'number') {
          this.markets = savedEntries<HlMarket>(saved.markets, { id: 'string', venue: 'string', dex: 'string', ticker: 'string', name: 'string', kind: 'string', type: 'string', volumeUsd: 'number' });
          this.updatedAt = saved.updatedAt;
        }
      }
    } catch {
      // read again at the next refresh
    }
  }

  state(): HlFundsState {
    return {
      markets: this.markets,
      updatedAt: this.updatedAt,
      loading: this.running !== undefined,
      error: this.error,
      supported: this.platform.request !== undefined,
    };
  }

  /**
   * Reads the markets unless the data is younger than `maxAgeMs` or a reading failed a minute ago (0: now); waits for
   * a reading that runs.
   */
  refresh(maxAgeMs = HL_FUNDS_MAX_AGE_MS): Promise<void> {
    if (this.running) return this.running;
    const now = Date.now();
    if (this.updatedAt !== undefined && now - this.updatedAt < maxAgeMs) return Promise.resolve();
    if (maxAgeMs > 0 && this.failedAt !== undefined && now - this.failedAt < RETRY_AFTER_MS) return Promise.resolve();
    const request = this.platform.request;
    if (!request) {
      this.error = 'Diese App-Version kann die Märkte von Hyperliquid noch nicht laden. Bitte die App aktualisieren.';
      this.failedAt = now;
      this.version++;
      this.onChange();
      return Promise.resolve();
    }
    const ask = (body: Record<string, unknown>) => this.post(request.bind(this.platform), body);
    this.running = (async () => {
      const before = this.markets;
      const markets: HlMarket[] = [];
      /** DEXes ("spot" for HyperCore's spot market) whose answer came. */
      const answered = new Set<string>();
      let failed: string | undefined;
      let tokenNames: Map<number, string> | undefined;
      const attempt = async (what: () => Promise<void>) => {
        try {
          await what();
        } catch (error) {
          failed = error instanceof Error ? error.message : String(error);
        }
      };
      try {
        await attempt(async () => {
          const body = await ask({ type: 'spotMetaAndAssetCtxs' });
          tokenNames = spotTokenNames(body);
          markets.push(...parseSpotFunds(body));
          answered.add('spot');
        });
        let dexes: { name: string; fullName: string }[] = [];
        await sleep(this.pauseMs);
        await attempt(async () => {
          dexes = parsePerpDexs(await ask({ type: 'perpDexs' }));
        });
        // without them the tables of src/hyperliquid-funds.ts still know most markets
        let annotations: Map<string, HlAnnotation> | undefined;
        let coins: Set<string> | undefined;
        await sleep(this.pauseMs);
        try {
          annotations = parseAnnotations(await ask({ type: 'perpConciseAnnotations' }));
        } catch {
          // the next reading asks again
        }
        // without the list: the DEXes of the last reading
        if (!dexes.length) {
          const known = new Map(before.filter((market) => market.venue === 'perp' && market.dex).map((market) => [market.dex, market.dexName]));
          dexes = [...known].map(([name, fullName]) => ({ name, fullName }));
        }
        for (const dex of [{ name: '', fullName: 'Hyperliquid' }, ...dexes]) {
          await sleep(this.pauseMs);
          await attempt(async () => {
            const body = await ask(dex.name ? { type: 'metaAndAssetCtxs', dex: dex.name } : { type: 'metaAndAssetCtxs' });
            // Hyperliquid's own comes first: its coins tell a stock from a coin with the same ticker
            if (!dex.name) coins = perpCoins(body);
            markets.push(...parsePerpMarkets(body, dex.name, dex.fullName, tokenNames, { annotations, coins }));
            answered.add(dex.name);
          });
        }
        if (!answered.size) {
          this.error = `Märkte von Hyperliquid nicht geladen: ${failed ?? 'keine Antwort'}.`;
          this.failedAt = Date.now();
          return;
        }
        // a DEX without an answer keeps its markets of the last reading
        for (const market of before) if (!answered.has(market.dex) && !markets.some((known) => known.id === market.id)) markets.push(market);
        this.markets = markets;
        this.error = undefined;
        this.failedAt = undefined;
        this.updatedAt = Date.now();
        try {
          const saved: Saved = { format: FORMAT, updatedAt: this.updatedAt, markets };
          this.platform.storage.set(STORAGE_KEY, JSON.stringify(saved));
        } catch {
          // shown now, read again at the next start
        }
      } finally {
        this.running = undefined;
        this.version++;
        this.onChange();
      }
    })();
    this.version++;
    this.onChange();
    return this.running;
  }

  /** One call; refused for too many calls ("429"): once more after a pause. */
  private async post(request: (call: ApiRequest, timeoutMs: number) => Promise<HttpResponse>, body: Record<string, unknown>): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      const response = await request(hlInfoRequest(body), TIMEOUT_MS);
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
