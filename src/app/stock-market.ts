// Live price, liquidity and volume for what the tab "ETF" shows besides the catalog's EVM tokens (rwa-market.ts):
// the tokenized stocks on the EVM chains from DexScreener (30 tokens a call, the pool with the most liquidity of each;
// X Layer, which it does not know, from GeckoTerminal) and everything on Solana, stocks, funds and metals, from Jupiter (100 tokens a call). Read when the tab is shown and
// kept for an hour, also between starts of the app; what did not answer keeps its numbers of the last reading.
import { type RwaLive, RWA_SOLANA, RWA_TOKENS, parseRwaLive, rwaKey, rwaLiveUrls } from '../rwa.ts';
import { stockTokens } from '../stock-tokens.ts';
import { sleep } from '../timers.ts';
import type { AppPlatform } from './device.ts';

const STORAGE_KEY = 'stockMarket';
export const STOCKS_MAX_AGE_MS = 60 * 60_000;
/** After a reading that brought nothing, the next one waits this long (the tab asks at every drawing). */
const RETRY_AFTER_MS = 60_000;
const TIMEOUT_MS = 30_000;
/** Pause between two calls (both services allow at least 60 a minute). */
const PAUSE_MS = 400;
const PER_SCREENER_CALL = 30;
const PER_JUPITER_CALL = 100;

/** DexScreener's names of the chains with tokenized stocks. */
const SCREENER_CHAINS: Record<string, string> = {
  '1': 'ethereum',
  '10': 'optimism',
  '56': 'bsc',
  '130': 'unichain',
  '137': 'polygon',
  '999': 'hyperevm',
  '4663': 'robinhood',
  '5000': 'mantle',
  '5042': 'arc',
  '8453': 'base',
  '42161': 'arbitrum',
  '43114': 'avalanche',
  '57073': 'ink',
};

const finite = (value: unknown): number | undefined => {
  const number = typeof value === 'string' && value.trim() ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isFinite(number) ? number : undefined;
};

export interface StockCall {
  chainId: string;
  url: string;
}

const chunks = <T>(list: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, (index + 1) * size));

/** The calls of one reading: Jupiter's first (most of the trading in stocks is on Solana), then DexScreener's. */
export function stockCalls(): StockCall[] {
  const mints = [...stockTokens(), ...RWA_TOKENS].flatMap((token) => (token.solana ? [token.solana.address] : []));
  const calls: StockCall[] = chunks([...new Set(mints)].sort(), PER_JUPITER_CALL).map((part) => ({
    chainId: RWA_SOLANA,
    url: `https://lite-api.jup.ag/tokens/v2/search?query=${part.join(',')}`,
  }));
  // the few on a chain without DexScreener: one call to GeckoTerminal, which allows only some a minute
  const others = stockTokens().map((token) => ({ ...token, chains: token.chains.filter(({ chainId }) => !SCREENER_CHAINS[chainId]) }));
  for (const { chainId, url } of rwaLiveUrls(others, 0)) calls.push({ chainId, url });
  const byChain = new Map<string, string[]>();
  for (const token of stockTokens()) for (const { chainId, address } of token.chains) byChain.set(chainId, [...(byChain.get(chainId) ?? []), address]);
  for (const [chainId, addresses] of byChain) {
    const chain = SCREENER_CHAINS[chainId];
    if (!chain) continue;
    for (const part of chunks(addresses.sort(), PER_SCREENER_CALL)) calls.push({ chainId, url: `https://api.dexscreener.com/tokens/v1/${chain}/${part.join(',')}` });
  }
  return calls;
}

/** Jupiter's answer: price, liquidity over all pools and the volume of a day by mint. */
export function parseJupiterTokens(raw: unknown): Map<string, RwaLive> {
  if (!Array.isArray(raw)) throw new Error('unerwartete Antwort');
  const out = new Map<string, RwaLive>();
  for (const token of raw as Record<string, unknown>[]) {
    if (typeof token?.id !== 'string') continue;
    const day = (token.stats24h ?? {}) as Record<string, unknown>;
    const price = finite(token.usdPrice);
    const volume = (finite(day.buyVolume) ?? 0) + (finite(day.sellVolume) ?? 0);
    out.set(rwaKey(RWA_SOLANA, token.id), {
      liquidityUsd: finite(token.liquidity) ?? 0,
      ...(price !== undefined && price > 0 ? { priceUsd: price } : {}),
      ...(volume > 0 ? { volumeUsd: volume } : {}),
    });
  }
  return out;
}

/** DexScreener's answer: each token's pool with the most liquidity (the price only where the token is its base). */
export function parseScreenerTokens(raw: unknown, chainId: string): Map<string, RwaLive> {
  if (!Array.isArray(raw)) throw new Error('unerwartete Antwort');
  const out = new Map<string, RwaLive>();
  for (const pair of raw as Record<string, any>[]) {
    const address = pair?.baseToken?.address;
    if (typeof address !== 'string') continue;
    const key = rwaKey(chainId, address);
    const liquidityUsd = finite(pair.liquidity?.usd) ?? 0;
    if (liquidityUsd < (out.get(key)?.liquidityUsd ?? 0)) continue;
    const price = finite(pair.priceUsd);
    const volume = finite(pair.volume?.h24);
    out.set(key, { liquidityUsd, ...(price !== undefined && price > 0 ? { priceUsd: price } : {}), ...(volume ? { volumeUsd: volume } : {}) });
  }
  return out;
}

export interface StockMarketState {
  live: ReadonlyMap<string, RwaLive>;
  updatedAt?: number;
  loading: boolean;
  error?: string;
}

interface Saved {
  updatedAt: number;
  live: [string, RwaLive][];
}

export class StockMarket {
  /** Changes with every new data (part of the tab's signature). */
  version = 0;
  private live = new Map<string, RwaLive>();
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
      const saved = JSON.parse(platform.storage.get(STORAGE_KEY) ?? 'null') as Saved | null;
      if (saved && Array.isArray(saved.live) && typeof saved.updatedAt === 'number') {
        this.live = new Map(saved.live);
        this.updatedAt = saved.updatedAt;
      }
    } catch {
      // read again at the next refresh
    }
  }

  state(): StockMarketState {
    return { live: this.live, updatedAt: this.updatedAt, loading: this.running !== undefined, error: this.error };
  }

  /** Reads the numbers unless they are younger than `maxAgeMs` or a reading failed a minute ago (0: now). */
  refresh(maxAgeMs = STOCKS_MAX_AGE_MS): Promise<void> {
    if (this.running) return this.running;
    const now = Date.now();
    if (this.updatedAt !== undefined && now - this.updatedAt < maxAgeMs) return Promise.resolve();
    if (maxAgeMs > 0 && this.failedAt !== undefined && now - this.failedAt < RETRY_AFTER_MS) return Promise.resolve();
    const request = this.platform.request?.bind(this.platform);
    // an app too old for the calls says so already (rwa-market.ts)
    if (!request) return Promise.resolve();
    this.running = (async () => {
      const live = new Map(this.live);
      let answered = 0;
      let failed: string | undefined;
      try {
        for (const [index, call] of stockCalls().entries()) {
          if (index > 0) await sleep(this.pauseMs);
          try {
            const response = await request({ method: 'GET', url: call.url }, TIMEOUT_MS);
            if (response.status !== 200) throw new Error(`HTTP ${response.status || 'ohne Antwort'}`);
            const raw = JSON.parse(response.body) as unknown;
            const part =
              call.chainId === RWA_SOLANA
                ? parseJupiterTokens(raw)
                : SCREENER_CHAINS[call.chainId]
                  ? parseScreenerTokens(raw, call.chainId)
                  : parseRwaLive(raw, call.chainId);
            for (const [key, value] of part) live.set(key, value);
            answered++;
          } catch (error) {
            failed = error instanceof Error ? error.message : String(error);
          }
        }
        if (!answered) {
          this.error = `Kurse der Aktien nicht geladen: ${failed ?? 'keine Antwort'}.`;
          this.failedAt = Date.now();
          return;
        }
        this.live = live;
        this.error = undefined;
        this.failedAt = undefined;
        this.updatedAt = Date.now();
        try {
          const saved: Saved = { updatedAt: this.updatedAt, live: [...live] };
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
}
