// Live price, liquidity and volume for what the tab "ETF" shows besides the catalog's EVM tokens (rwa-market.ts):
// the tokenized stocks on the EVM chains from DexScreener (30 tokens a call, one pool of each; a token whose pool does
// not count or holds far less than is known of the token is asked for alone, with all of its pools: src/screener.ts;
// X Layer, which DexScreener does not know, from GeckoTerminal) and everything on Solana, stocks, funds and metals, from
// Jupiter (100 tokens a call). What the pools on Base hold is read from the chain, where DexScreener often loses count.
// Read when the tab is shown and kept for an hour, also between starts of the app; what did not answer keeps its
// numbers of the last reading.
// Once a day it also looks for new tokens of Coinbase: they come every few days, faster than the lists of the app, and
// their addresses follow from a running number (src/coinbase-tokens.ts). Those a DEX trades join the tab.
// And once a day it asks for the funds, metals and baskets of the catalog that had no pool when it was made: a pool can
// open any day (on 23.12.2026 five of about 900 had got one, CETES on Base with 92,000 $). The others are read by
// rwa-market.ts.
import { savedPairs } from '../saved.ts';
import { COINBASE_CHAIN, COINBASE_LAST_NUMBER, coinbaseTokenAddress, newestCoinbaseNumber } from '../coinbase-tokens.ts';
import { type RwaLive, type RwaToken, RWA_LIVE_MIN_USD, RWA_SOLANA, RWA_TOKENS, parseRwaLive, rwaKey, rwaLiveUrls, rwaTokenAt } from '../rwa.ts';
import { type PoolSide, bestPools, withReserves } from '../screener.ts';
import { onLearned } from '../learned-tokens.ts';
import { foundCoinbaseToken, stockTokenAt, stockTokens } from '../stock-tokens.ts';
import { sleep } from '../timers.ts';
import type { AppPlatform, ApiRequest } from './device.ts';
import type { HttpResponse } from './platform.ts';

const STORAGE_KEY = 'stockMarket';
export const STOCKS_MAX_AGE_MS = 60 * 60_000;
/** After a reading that brought nothing, the next one waits this long (the tab asks at every drawing). */
const RETRY_AFTER_MS = 60_000;
const TIMEOUT_MS = 30_000;
/** Pause between two calls (DexScreener allows 300 a minute, Jupiter gets three calls). */
const PAUSE_MS = 250;
const PER_SCREENER_CALL = 30;
const PER_JUPITER_CALL = 100;
/** Tokens asked for alone in one reading at most (about 45 of 244 on 22.12.2026). */
const MOST_ALONE = 60;
/** Coinbase's new tokens are looked for this often … */
const SEARCH_AFTER_MS = 24 * 60 * 60_000;
/** … and listed from this liquidity on (below it a pool is one in name only). */
export const FOUND_MIN_USD = 1_000;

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
  /** The tokens a call to DexScreener asks for (small letters). */
  addresses?: readonly string[];
}

const chunks = <T>(list: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, (index + 1) * size));

const screenerCalls = (chainId: string, addresses: readonly string[]): StockCall[] =>
  chunks(addresses, PER_SCREENER_CALL).map((part) => ({
    chainId,
    url: `https://api.dexscreener.com/tokens/v1/${SCREENER_CHAINS[chainId]}/${part.join(',')}`,
    addresses: part,
  }));

/** The funds, metals and baskets without a pool when the catalog was made (rwa-market.ts reads the others), by chain. */
export function quietFunds(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { chains } of RWA_TOKENS) {
    for (const { chainId, address, liquidityUsd } of chains) {
      if (liquidityUsd < RWA_LIVE_MIN_USD && SCREENER_CHAINS[chainId]) out.set(chainId, [...(out.get(chainId) ?? []), address].sort());
    }
  }
  return out;
}

/**
 * The calls of one reading: Jupiter's first (most of the trading in stocks is on Solana), then DexScreener's. `found`
 * are the addresses of Coinbase's tokens on Base the app found itself, `awake` the funds that have got a pool since the
 * catalog was made (by chain).
 */
export function stockCalls(found: readonly string[] = [], awake: ReadonlyMap<string, readonly string[]> = new Map()): StockCall[] {
  const mints = [...stockTokens(), ...RWA_TOKENS].flatMap((token) => (token.solana ? [token.solana.address] : []));
  const calls: StockCall[] = chunks([...new Set(mints)].sort(), PER_JUPITER_CALL).map((part) => ({
    chainId: RWA_SOLANA,
    url: `https://lite-api.jup.ag/tokens/v2/search?query=${part.join(',')}`,
  }));
  // the few on a chain without DexScreener: one call to GeckoTerminal, which allows only some a minute
  const others = stockTokens().map((token) => ({ ...token, chains: token.chains.filter(({ chainId }) => !SCREENER_CHAINS[chainId]) }));
  for (const { chainId, url } of rwaLiveUrls(others, 0)) calls.push({ chainId, url });
  const byChain = new Map<string, string[]>([...awake].map(([chainId, addresses]) => [chainId, [...addresses]]));
  if (found.length) byChain.set(COINBASE_CHAIN, [...(byChain.get(COINBASE_CHAIN) ?? []), ...found]);
  for (const token of stockTokens()) for (const { chainId, address } of token.chains) byChain.set(chainId, [...(byChain.get(chainId) ?? []), address]);
  for (const [chainId, addresses] of byChain) if (SCREENER_CHAINS[chainId]) calls.push(...screenerCalls(chainId, addresses.sort()));
  return calls;
}

/** Addresses of Coinbase's tokens up to this number that neither the catalog nor the list of stocks holds. */
export function unlistedCoinbase(lastNumber: number): string[] {
  return Array.from({ length: lastNumber }, (_, index) => coinbaseTokenAddress(index + 1)).filter(
    (address) => !rwaTokenAt(COINBASE_CHAIN, address) && !stockTokenAt(COINBASE_CHAIN, address),
  );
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

const NO_POOL: PoolSide = { symbol: '', name: '', liquidityUsd: 0, provenUsd: 0, counts: false, lopsided: false };

const liveOf = ({ liquidityUsd, priceUsd, volumeUsd }: PoolSide): RwaLive => ({
  liquidityUsd,
  ...(priceUsd !== undefined ? { priceUsd } : {}),
  ...(volumeUsd !== undefined ? { volumeUsd } : {}),
});

type Request = (call: ApiRequest, timeoutMs: number) => Promise<HttpResponse>;

/** What one reading or search knows, and what it has done so far. */
interface Pass {
  /** Liquidity to expect of a token (its rwaKey); `named`: the answer has a pool of it. */
  expected: (key: string, named: boolean) => number;
  /** Tokens asked for alone. */
  alone: number;
  /** Base did not answer: not asked again. */
  silent: boolean;
}

/** A token of Coinbase the app found itself: address (small letters), symbol, name, liquidity in dollars. */
type FoundRow = [address: string, symbol: string, name: string, liquidityUsd: number];

export interface StockMarketState {
  live: ReadonlyMap<string, RwaLive>;
  /** Coinbase's tokens on Base the lists of the app do not have. */
  found: readonly RwaToken[];
  updatedAt?: number;
  loading: boolean;
  error?: string;
}

interface Saved {
  updatedAt: number;
  live: [string, RwaLive][];
  found?: FoundRow[];
  /** When Coinbase's new tokens were looked for, and the highest number then. */
  searchedAt?: number;
  lastNumber?: number;
  /** When the funds without a pool were asked for. */
  quietAt?: number;
}

export class StockMarket {
  /** Changes with every new data (part of the tab's signature). */
  version = 0;
  private live = new Map<string, RwaLive>();
  private updatedAt?: number;
  private running?: Promise<void>;
  private searching?: Promise<void>;
  private asking?: Promise<void>;
  private error?: string;
  private failedAt?: number;
  private found: FoundRow[] = [];
  private foundTokens: readonly RwaToken[] = [];
  private searchedAt?: number;
  private quietAt?: number;
  private lastNumber = COINBASE_LAST_NUMBER;

  constructor(
    /** The app's storage and its requests, those to Jupiter over the right door (jupiter.ts). */
    private readonly platform: Pick<AppPlatform, 'storage' | 'request'>,
    private readonly onChange: () => void,
    private readonly pauseMs = PAUSE_MS,
    /** One eth_call on Base. */
    private readonly baseCall?: (to: string, data: string) => Promise<string>,
  ) {
    // what the directory of pools names from now on is in the lists, not here a second time
    onLearned(() => this.setFound(this.found));
    try {
      const saved = JSON.parse(platform.storage.get(STORAGE_KEY) ?? 'null') as Saved | null;
      if (saved && Array.isArray(saved.live) && typeof saved.updatedAt === 'number') {
        this.live = new Map(savedPairs<RwaLive>(saved.live, { liquidityUsd: 'number' }));
        this.updatedAt = saved.updatedAt;
        this.lastNumber = Math.max(COINBASE_LAST_NUMBER, saved.lastNumber ?? 0);
        this.searchedAt = saved.searchedAt;
        this.quietAt = saved.quietAt;
        if (Array.isArray(saved.found)) this.setFound(saved.found);
      }
    } catch {
      // read again at the next refresh
    }
  }

  state(): StockMarketState {
    return { live: this.live, found: this.foundTokens, updatedAt: this.updatedAt, loading: this.running !== undefined, error: this.error };
  }

  /** One call: the body of the answer. */
  private async ask(request: Request, url: string): Promise<unknown> {
    const response = await request({ method: 'GET', url }, TIMEOUT_MS);
    if (response.status !== 200) throw new Error(`HTTP ${response.status || 'ohne Antwort'}`);
    return JSON.parse(response.body) as unknown;
  }

  /** One call to DexScreener; on Base with what the pools hold on the chain, where it answers. */
  private async askPools(request: Request, chainId: string, url: string, pass: Pass): Promise<unknown> {
    const raw = await this.ask(request, url);
    if (chainId !== COINBASE_CHAIN || !this.baseCall || pass.silent) return raw;
    try {
      return await withReserves(raw, this.baseCall);
    } catch {
      pass.silent = true;
      return raw;
    }
  }

  /**
   * One call to DexScreener: the best pool of each asked token, without liquidity where it has none that counts. Where
   * the answer names a doubtful pool, or one with less than half of the liquidity to expect, all pools of that token are
   * looked at; without an answer to that the token is missing in the result, if nothing is sure about it.
   */
  private async screen(request: Request, call: StockCall, pass: Pass): Promise<Map<string, PoolSide>> {
    const asked = call.addresses!;
    const { best, unsure } = bestPools(await this.askPools(request, call.chainId, call.url, pass), call.chainId, asked);
    // an answer without any token is no news about them
    if (!best.size && !unsure.size) return best;
    for (const address of asked) {
      const pool = best.get(address);
      const low = (pool?.liquidityUsd ?? 0) < pass.expected(rwaKey(call.chainId, address), pool !== undefined || unsure.has(address)) / 2;
      if (!low && !unsure.has(address)) {
        if (!pool) best.set(address, NO_POOL);
        continue;
      }
      if (low) best.delete(address);
      if (pass.alone >= MOST_ALONE) continue;
      pass.alone++;
      await sleep(this.pauseMs);
      try {
        const raw = await this.askPools(request, call.chainId, `https://api.dexscreener.com/token-pairs/v1/${SCREENER_CHAINS[call.chainId]}/${address}`, pass);
        best.set(address, bestPools(raw, call.chainId, [address]).best.get(address) ?? NO_POOL);
      } catch {
        // the number of the last reading stays, or that of the first answer
      }
    }
    return best;
  }

  private setFound(rows: readonly FoundRow[]): void {
    // an update of the app lists some of them itself
    this.found = rows.filter(([address]) => !rwaTokenAt(COINBASE_CHAIN, address) && !stockTokenAt(COINBASE_CHAIN, address));
    this.foundTokens = this.found.map((row) => foundCoinbaseToken(...row));
  }

  private save(): void {
    if (this.updatedAt === undefined) return;
    try {
      const saved: Saved = {
        updatedAt: this.updatedAt,
        live: [...this.live],
        ...(this.found.length ? { found: this.found } : {}),
        ...(this.searchedAt !== undefined ? { searchedAt: this.searchedAt, lastNumber: this.lastNumber } : {}),
        ...(this.quietAt !== undefined ? { quietAt: this.quietAt } : {}),
      };
      this.platform.storage.set(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // shown now, read again at the next start
    }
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
      const read = new Map<string, RwaLive>();
      const listed = new Map(stockTokens().flatMap((token) => token.chains.map((chain) => [rwaKey(chain.chainId, chain.address), chain.liquidityUsd] as const)));
      const pass: Pass = { expected: (key) => Math.max(listed.get(key) ?? 0, this.live.get(key)?.liquidityUsd ?? 0), alone: 0, silent: false };
      let answered = 0;
      let failed: string | undefined;
      try {
        for (const [index, call] of stockCalls(this.found.map(([address]) => address), this.awake()).entries()) {
          if (index > 0) await sleep(this.pauseMs);
          try {
            if (call.addresses) {
              for (const [address, pool] of await this.screen(request, call, pass)) read.set(rwaKey(call.chainId, address), liveOf(pool));
            } else {
              const raw = await this.ask(request, call.url);
              for (const [key, value] of call.chainId === RWA_SOLANA ? parseJupiterTokens(raw) : parseRwaLive(raw, call.chainId)) read.set(key, value);
            }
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
        this.live = new Map([...this.live, ...read]);
        this.error = undefined;
        this.failedAt = undefined;
        this.updatedAt = Date.now();
        this.save();
      } finally {
        this.running = undefined;
        this.version++;
        this.onChange();
      }
      // in the background: the numbers above are shown already
      void this.search().then(() => this.askQuiet());
    })();
    this.version++;
    this.onChange();
    return this.running;
  }

  /** The funds without a pool in the catalog that have one now, by chain. */
  private awake(): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const [chainId, addresses] of quietFunds()) {
      const now = addresses.filter((address) => (this.live.get(rwaKey(chainId, address))?.liquidityUsd ?? 0) >= FOUND_MIN_USD);
      if (now.length) out.set(chainId, now);
    }
    return out;
  }

  /** Asks for the funds the catalog knows without a pool, unless it did so within a day: those with one now show it. */
  askQuiet(maxAgeMs = SEARCH_AFTER_MS): Promise<void> {
    if (this.asking) return this.asking;
    const request = this.platform.request?.bind(this.platform);
    if (!request || (this.quietAt !== undefined && Date.now() - this.quietAt < maxAgeMs)) return Promise.resolve();
    this.asking = (async () => {
      const pass: Pass = { expected: () => 0, alone: 0, silent: false };
      const read = new Map<string, RwaLive>();
      let complete = true;
      try {
        for (const [chainId, addresses] of quietFunds()) {
          for (const call of screenerCalls(chainId, addresses)) {
            await sleep(this.pauseMs);
            try {
              for (const [address, pool] of await this.screen(request, call, pass)) {
                const key = rwaKey(chainId, address);
                // the hundreds without a pool are not kept
                if (pool.liquidityUsd >= FOUND_MIN_USD || this.live.has(key)) read.set(key, liveOf(pool));
              }
            } catch {
              // asked again after the next reading
              complete = false;
            }
          }
        }
        if (complete) this.quietAt = Date.now();
        this.live = new Map([...this.live, ...read]);
        this.save();
      } finally {
        this.asking = undefined;
        this.version++;
        this.onChange();
      }
    })();
    return this.asking;
  }

  /** Looks for Coinbase's new tokens on Base unless it did so within a day; those a DEX trades join the state. */
  search(maxAgeMs = SEARCH_AFTER_MS): Promise<void> {
    if (this.searching) return this.searching;
    const request = this.platform.request?.bind(this.platform);
    if (!request || (this.searchedAt !== undefined && Date.now() - this.searchedAt < maxAgeMs)) return Promise.resolve();
    this.searching = (async () => {
      try {
        // without the chain's answer: the numbers known so far
        const lastNumber = this.baseCall ? await newestCoinbaseNumber(this.baseCall, this.lastNumber).catch(() => this.lastNumber) : this.lastNumber;
        const before = new Map(this.found.map((row) => [row[0], row]));
        const rows: FoundRow[] = [];
        const read = new Map<string, RwaLive>();
        // a token with too little in the named pool may have a better one
        const pass: Pass = { expected: (key, named) => Math.max(this.live.get(key)?.liquidityUsd ?? 0, named ? 2 * FOUND_MIN_USD : 0), alone: 0, silent: false };
        let complete = true;
        for (const call of screenerCalls(COINBASE_CHAIN, unlistedCoinbase(lastNumber))) {
          await sleep(this.pauseMs);
          try {
            for (const [address, pool] of await this.screen(request, call, pass)) {
              if (pool.liquidityUsd < FOUND_MIN_USD || !pool.symbol) continue;
              rows.push([address, pool.symbol, pool.name, pool.liquidityUsd]);
              read.set(rwaKey(COINBASE_CHAIN, address), liveOf(pool));
            }
          } catch {
            // these keep what the last search found; the next reading looks again
            complete = false;
            for (const address of call.addresses!) if (before.has(address)) rows.push(before.get(address)!);
          }
        }
        this.lastNumber = lastNumber;
        if (complete) this.searchedAt = Date.now();
        this.live = new Map([...this.live, ...read]);
        this.setFound(rows);
        this.save();
      } finally {
        this.searching = undefined;
        this.version++;
        this.onChange();
      }
    })();
    return this.searching;
  }
}
