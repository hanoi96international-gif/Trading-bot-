// The market's dollar price of a token from DexScreener (price of its best pool), for tokens the pools the app looks at
// itself (prices.ts) do not price, or only with next to no money in them. Used for display and cost estimates only.
import { bestPools } from './screener.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from './pool-sources.ts';
import { sleep } from './timers.ts';

export interface MarketQuote {
  usd: number;
  /** The money in the pool the price comes from. */
  liquidityUsd: number;
}

/**
 * The market's price of a token of one chain, not older than `maxAgeMs` (a minute by default); undefined if the market
 * does not know it, throws if it does not answer.
 */
export type MarketPrice = (address: string, maxAgeMs?: number) => Promise<MarketQuote | undefined>;

type Get = (url: string) => Promise<{ status: number; body: string }>;

/** A price is asked again after this time, a token without one after the longer one. */
const PRICE_MS = 60_000;
const UNKNOWN_MS = 10 * 60_000;
/** After an error (rate limit, no network) no further question for this long, twice as long after each further one. */
const PAUSE_MS = 30_000;
const MAX_PAUSE_MS = 10 * 60_000;
/** The bot waits for these prices: no longer than this. */
const ANSWER_MS = 6_000;
/** A price that cannot be read again stays this long: better than none, or than the one of a pool with nothing in it. */
const KEEP_MS = 60 * 60_000;
/** A pool with less money in it than this says nothing about a price. */
const MIN_LIQUIDITY_USD = 1_000;

const READERS = new WeakMap<Get, MarketPrices>();

/** One reader for all chains and bots that share a way to fetch: each token is asked once a minute at most. */
export function marketPrices(get: Get): MarketPrices {
  let reader = READERS.get(get);
  if (!reader) READERS.set(get, (reader = new MarketPrices(get)));
  return reader;
}

export class MarketPrices {
  private readonly known = new Map<string, { at: number; quote?: MarketQuote }>();
  private readonly asking = new Map<string, Promise<MarketQuote | undefined>>();
  private pausedUntil = 0;
  private pauseMs = PAUSE_MS;

  constructor(
    private readonly get: Get,
    private readonly now: () => number = Date.now,
  ) {}

  /** The market of a chain; undefined where DexScreener does not know the chain. */
  on(chainId: string): MarketPrice | undefined {
    return DEXSCREENER_CHAINS[chainId] ? (address, maxAgeMs) => this.quote(chainId, address.toLowerCase(), maxAgeMs) : undefined;
  }

  private quote(chainId: string, address: string, maxAgeMs = PRICE_MS): Promise<MarketQuote | undefined> {
    const key = `${chainId}:${address}`;
    const last = this.known.get(key);
    if (last && this.now() - last.at < (last.quote ? maxAgeMs : UNKNOWN_MS)) return Promise.resolve(last.quote);
    let asked = this.asking.get(key);
    if (!asked) {
      asked = this.read(chainId, address)
        .then((quote) => {
          this.known.set(key, { at: this.now(), quote });
          return quote;
        })
        .catch((error: unknown) => {
          if (last?.quote && this.now() - last.at < KEEP_MS) return last.quote;
          throw error;
        })
        .finally(() => this.asking.delete(key));
      this.asking.set(key, asked);
    }
    return asked;
  }

  private async read(chainId: string, address: string): Promise<MarketQuote | undefined> {
    if (this.now() < this.pausedUntil) throw new Error('DexScreener antwortet gerade nicht');
    let raw: unknown;
    try {
      const answer = await Promise.race([
        this.get(`${DEXSCREENER_API}/token-pairs/v1/${DEXSCREENER_CHAINS[chainId]}/${address}`),
        sleep(ANSWER_MS).then(() => undefined),
      ]);
      if (answer?.status !== 200) throw new Error(answer ? `DexScreener antwortet mit HTTP ${answer.status}` : 'DexScreener antwortet nicht');
      raw = JSON.parse(answer.body);
      this.pauseMs = PAUSE_MS;
    } catch (error) {
      this.pausedUntil = this.now() + this.pauseMs;
      this.pauseMs = Math.min(MAX_PAUSE_MS, this.pauseMs * 2);
      throw error;
    }
    const side = bestPools(raw, chainId, [address]).best.get(address);
    return side?.priceUsd !== undefined && side.liquidityUsd >= MIN_LIQUIDITY_USD ? { usd: side.priceUsd, liquidityUsd: side.liquidityUsd } : undefined;
  }
}
