// The market's dollar price of a token from DexScreener (price of the pool with the most money behind it), for tokens the
// pools the app looks at itself (prices.ts) do not price, or only with next to no money in them.
import { NoConnectionError, busyCause } from './no-connection.ts';
import { bestPools, isUnpriced } from './screener.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from './pool-sources.ts';
import { sleep } from './timers.ts';

export interface MarketQuote {
  usd: number;
  /** The money behind it in the pool it comes from (PoolSide.provenUsd). */
  liquidityUsd: number;
}

/**
 * The market's price of a token of one chain, not older than `maxAgeMs` (a minute by default); undefined if the market
 * does not know it, throws if it does not answer.
 */
export type MarketPrice = (address: string, maxAgeMs?: number) => Promise<MarketQuote | undefined>;

/** A pool of a token as DexScreener lists it. */
export interface MarketPool {
  /** Pool contract, at Uniswap V4 the pool's id (small letters). */
  address: string;
  /** Its two tokens in small letters (Uniswap V4's native coin: the zero address). */
  tokens: [string, string];
  liquidityUsd: number;
}

type Get = (url: string) => Promise<{ status: number; body: string }>;

/** A price is asked again after this time, a token without one after the longer one. */
const PRICE_MS = 60_000;
const UNKNOWN_MS = 10 * 60_000;
/** The pools of a token change slowly: which it has is asked again after this time. */
const POOLS_MS = 10 * 60_000;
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
  private readonly pools = new Map<string, { at: number; pools: MarketPool[] }>();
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

  /** The pools of a token, the one with the most money first (at most 30); none where the market does not answer. */
  async poolsOf(chainId: string, token: string): Promise<readonly MarketPool[]> {
    if (!DEXSCREENER_CHAINS[chainId]) return [];
    const address = token.toLowerCase();
    const key = `${chainId}:${address}`;
    const kept = this.pools.get(key);
    if (kept && this.now() - kept.at < POOLS_MS) return kept.pools;
    // the same answer has the price: it is kept with it
    await this.quote(chainId, address, 0).catch(() => undefined);
    return this.pools.get(key)?.pools ?? [];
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
    if (this.now() < this.pausedUntil) throw new NoConnectionError('DexScreener antwortet gerade nicht');
    let raw: unknown;
    try {
      const answer = await Promise.race([
        this.get(`${DEXSCREENER_API}/token-pairs/v1/${DEXSCREENER_CHAINS[chainId]}/${address}`),
        sleep(ANSWER_MS).then(() => undefined),
      ]);
      if (!answer) throw new NoConnectionError('DexScreener antwortet nicht');
      if (answer.status !== 200) throw new Error(`DexScreener antwortet mit HTTP ${answer.status}`, busyCause(answer.status));
      raw = parsed(answer.body);
      this.pauseMs = PAUSE_MS;
    } catch (error) {
      this.pausedUntil = this.now() + this.pauseMs;
      this.pauseMs = Math.min(MAX_PAUSE_MS, this.pauseMs * 2);
      throw error;
    }
    this.pools.set(`${chainId}:${address}`, { at: this.now(), pools: marketPools(raw) });
    const side = bestPools(raw, chainId, [address]).best.get(address);
    return side?.priceUsd !== undefined && side.provenUsd >= MIN_LIQUIDITY_USD ? { usd: side.priceUsd, liquidityUsd: side.provenUsd } : undefined;
  }
}

/** An answer that is no JSON comes from something on the way there (a login page of a hotel's network), not from DexScreener. */
function parsed(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new NoConnectionError('DexScreener antwortet mit etwas anderem als Kursen');
  }
}

/** Two lists of a token's pools as one: the first one's numbers, the second one's pools it does not have. */
export function mergedPools(first: readonly MarketPool[], second: readonly MarketPool[]): MarketPool[] {
  const known = new Set(first.map((pool) => pool.address));
  return [...first, ...second.filter((pool) => !known.has(pool.address))].sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}

/** The pools of an answer of DexScreener. */
export function marketPools(raw: unknown): MarketPool[] {
  if (!Array.isArray(raw)) return [];
  const pools: MarketPool[] = [];
  for (const pair of raw as { pairAddress?: unknown; baseToken?: { address?: unknown }; quoteToken?: { address?: unknown }; liquidity?: { usd?: unknown } }[]) {
    const [address, base, quote] = [pair?.pairAddress, pair?.baseToken?.address, pair?.quoteToken?.address].map((value) => (typeof value === 'string' ? value.toLowerCase() : ''));
    const liquidityUsd = Number(pair?.liquidity?.usd);
    // (the money in one it has no price for says the directory)
    if (isUnpriced(pair)) continue;
    if (!/^0x([0-9a-f]{40}|[0-9a-f]{64})$/.test(address!) || !/^0x[0-9a-f]{40}$/.test(base!) || !/^0x[0-9a-f]{40}$/.test(quote!)) continue;
    pools.push({ address: address!, tokens: [base!, quote!], liquidityUsd: Number.isFinite(liquidityUsd) ? liquidityUsd : 0 });
  }
  return pools.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}
