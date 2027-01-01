// The numbers of the tab "ETFs & Aktien": funds, metals, baskets and stocks. On the EVM chains DexScreener names the price
// and the best pool of each token (30 tokens a call; a token whose pool does not count or holds far less than is known of
// the token is asked for alone, with all of its pools: src/screener.ts), on X Layer, which it does not know, GeckoTerminal,
// on Solana Jupiter (100 tokens a call). What the pools on Base hold is read from the chain, where DexScreener often loses
// count. What lies in all pools of a token together the app's own directory has counted (pool-listing.ts): the money of
// the best pool stands in for it until that is read.
// Read when the tab is shown and kept for an hour, also between starts of the app. What did not answer keeps its numbers
// of the last reading and is asked for again a minute later, by itself.
// Once a day it also looks for new tokens of Coinbase: they come every few days, faster than the lists of the app, and
// their addresses follow from a running number (src/coinbase-tokens.ts). Those a DEX trades join the tab.
// And once a day, while there is no directory of the day, it asks for the funds, metals and baskets of the catalog that
// had no pool when it was made: a pool can open any day (on 23.12.2026 five of about 900 had got one, CETES on Base with
// 92,000 $).
import { savedPairs } from '../saved.ts';
import { COINBASE_CHAIN, COINBASE_LAST_NUMBER, coinbaseTokenAddress, newestCoinbaseNumber } from '../coinbase-tokens.ts';
import { GECKO_API, geckoNetwork } from '../gecko-networks.ts';
import { onLearned } from '../learned-tokens.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../pool-sources.ts';
import { reasonOf } from '../readable.ts';
import { type RwaLive, type RwaToken, RWA_SOLANA, RWA_TOKENS, rwaKey, rwaTokenAt, withCounted } from '../rwa.ts';
import { bestPools, withReserves } from '../screener.ts';
import { foundCoinbaseToken, stockTokenAt, stockTokens } from '../stock-tokens.ts';
import { sleep } from '../timers.ts';
import type { AppPlatform } from './device.ts';

const STORAGE_KEY = 'stockMarket';
export const STOCKS_MAX_AGE_MS = 60 * 60_000;
/** What did not answer is asked for again after this long at the earliest (the tab asks at every drawing). */
const RETRY_AFTER_MS = 60_000;
const TIMEOUT_MS = 30_000;
/** Pause between two calls (DexScreener allows 300 a minute, the others get a few). */
const PAUSE_MS = 250;
/** Funds with at least this much in their pools when the catalog was made are asked for at each reading, the others once a day. */
const LISTED_MIN_USD = 1_000;
/** Tokens asked for alone in one reading at most (about 45 of 244 stocks on 22.12.2026); the others a minute later. */
const MOST_ALONE = 60;
/** A service that leaves this many calls in a row without an answer is not asked again in the same reading. */
const MOST_SILENT = 3;
/** Coinbase's new tokens are looked for this often … */
const SEARCH_AFTER_MS = 24 * 60 * 60_000;
/** … and listed from this liquidity on (below it a pool is one in name only). */
export const FOUND_MIN_USD = 1_000;

/** Who is asked, and for how many tokens at once. */
const PER_CALL = { jupiter: 100, dexscreener: 30, geckoterminal: 30 } as const;
type Service = keyof typeof PER_CALL;
/** Whose silence the tab tells about (GeckoTerminal is asked for the few tokens on X Layer alone). */
const NAMED: readonly [Service, string][] = [['dexscreener', 'DexScreener'], ['jupiter', 'Jupiter']];

const finite = (value: unknown): number | undefined => {
  const number = typeof value === 'string' && value.trim() ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isFinite(number) ? number : undefined;
};

export interface StockCall {
  service: Service;
  chainId: string;
  url: string;
  /** The tokens it asks for (on the EVM chains in small letters). */
  addresses: readonly string[];
  /** All pools of its one token, instead of one pool of each. */
  alone?: boolean;
  /** The most money one of its tokens has, as far as known: the calls go out in this order. */
  usd?: number;
}

const chunks = <T>(list: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, (index + 1) * size));

/** The calls for these tokens of an EVM chain. */
function chainCalls(chainId: string, tokens: readonly string[]): StockCall[] {
  const chain = DEXSCREENER_CHAINS[chainId];
  const service = chain ? 'dexscreener' : 'geckoterminal';
  const path = chain ? `${DEXSCREENER_API}/tokens/v1/${chain}` : `${GECKO_API}/networks/${geckoNetwork(chainId)}/tokens/multi`;
  return chunks(tokens, PER_CALL[service]).map((addresses) => ({ service, chainId, url: `${path}/${addresses.join(',')}`, addresses }));
}

const aloneCall = (chainId: string, address: string, usd: number): StockCall => ({
  service: 'dexscreener',
  chainId,
  url: `${DEXSCREENER_API}/token-pairs/v1/${DEXSCREENER_CHAINS[chainId]}/${address}`,
  addresses: [address],
  alone: true,
  usd,
});

/** The funds, metals and baskets without a pool when the catalog was made, by chain. */
export function quietFunds(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { chains } of RWA_TOKENS) {
    for (const { chainId, address, liquidityUsd } of chains) {
      if (liquidityUsd < LISTED_MIN_USD && DEXSCREENER_CHAINS[chainId]) out.set(chainId, [...(out.get(chainId) ?? []), address].sort());
    }
  }
  return out;
}

/**
 * The calls for the numbers of everything the tab lists: Jupiter's first (most of the trading in stocks is on Solana),
 * then those for the tokens with the most money, so that the top of the list has its prices first. `more` are tokens the
 * lists do not have or had no pool of (by chain), `wanted` leaves out what need not be asked for, `held` is the money of
 * today, where the directory of pools knows it (the lists say what it was when they were made).
 */
export function stockCalls(more: ReadonlyMap<string, readonly string[]> = new Map(), wanted: (key: string) => boolean = () => true, held: (key: string) => number = () => 0): StockCall[] {
  const mints = new Set([...stockTokens(), ...RWA_TOKENS].flatMap(({ solana }) => (solana && wanted(rwaKey(RWA_SOLANA, solana.address)) ? [solana.address] : [])));
  const onSolana = chunks([...mints].sort(), PER_CALL.jupiter).map(
    (addresses): StockCall => ({ service: 'jupiter', chainId: RWA_SOLANA, url: `https://lite-api.jup.ag/tokens/v2/search?query=${addresses.join(',')}`, addresses }),
  );
  const byChain = new Map<string, Map<string, number>>();
  const want = (chainId: string, address: string, usd: number): void => {
    if (!wanted(rwaKey(chainId, address))) return;
    const tokens = byChain.get(chainId) ?? new Map<string, number>();
    byChain.set(chainId, tokens.set(address, Math.max(usd, held(rwaKey(chainId, address)), tokens.get(address) ?? 0)));
  };
  for (const { chains } of stockTokens()) for (const { chainId, address, liquidityUsd } of chains) want(chainId, address, liquidityUsd);
  // (X Layer's few without a pool fit into the calls for the others)
  for (const { chains } of RWA_TOKENS) for (const { chainId, address, liquidityUsd } of chains) if (liquidityUsd >= LISTED_MIN_USD || !DEXSCREENER_CHAINS[chainId]) want(chainId, address, liquidityUsd);
  for (const [chainId, addresses] of more) for (const address of addresses) want(chainId, address, 0);
  const onChains = [...byChain].flatMap(([chainId, tokens]) => {
    const richest = [...tokens].sort(([a, first], [b, second]) => second - first || a.localeCompare(b)).map(([address]) => address);
    return chainCalls(chainId, richest).map((call) => ({ ...call, usd: tokens.get(call.addresses[0]!)! }));
  });
  return [...onSolana, ...onChains.sort((a, b) => b.usd - a.usd)];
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

/** GeckoTerminal's answer for the tokens of a chain: price, liquidity over all pools and the volume of a day. */
export function parseGeckoTokens(raw: unknown, chainId: string): Map<string, RwaLive> {
  const list = (raw as { data?: unknown } | undefined)?.data;
  if (!Array.isArray(list)) throw new Error('unerwartete Antwort');
  const out = new Map<string, RwaLive>();
  for (const token of list as { attributes?: Record<string, unknown> }[]) {
    const { address, price_usd, total_reserve_in_usd, volume_usd } = token?.attributes ?? {};
    if (typeof address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(address)) continue;
    const price = finite(price_usd);
    const volume = finite((volume_usd as Record<string, unknown> | undefined)?.h24);
    out.set(rwaKey(chainId, address), {
      liquidityUsd: finite(total_reserve_in_usd) ?? 0,
      ...(price !== undefined && price > 0 ? { priceUsd: price } : {}),
      ...(volume !== undefined ? { volumeUsd: volume } : {}),
    });
  }
  return out;
}

/** What was read of a token, with its name where DexScreener told it. */
interface Quote extends RwaLive {
  symbol?: string;
  name?: string;
}

const liveOf = ({ liquidityUsd, priceUsd, volumeUsd }: Quote): RwaLive => ({
  liquidityUsd,
  ...(priceUsd !== undefined ? { priceUsd } : {}),
  ...(volumeUsd !== undefined ? { volumeUsd } : {}),
});
const livesOf = (read: ReadonlyMap<string, Quote>): [string, RwaLive][] => [...read].map(([key, quote]) => [key, liveOf(quote)]);

/** What one reading knows of the tokens it asks for, and what happens to its answers. */
interface Pass {
  /** The money to expect in the best pool of a token (its rwaKey); `named`: the answer has a pool of it. */
  expected: (key: string, named: boolean) => number;
  /** What a call brought, right away. */
  take: (read: ReadonlyMap<string, Quote>) => void;
  /** So many calls are done, of so many known by now. */
  step?: (done: number, total: number) => void;
  /** Base did not answer: not asked again. */
  silentBase?: boolean;
}

/** What came of the calls of a reading. */
interface Outcome {
  /** The tokens somebody answered for (rwaKey), with or without a pool. */
  heard: ReadonlySet<string>;
  /** The services asked: undefined, or why none of their calls was answered. */
  asked: ReadonlyMap<Service, string | undefined>;
  /** Every call was answered. */
  complete: boolean;
}

/** A token of Coinbase the app found itself: address (small letters), symbol, name, liquidity in dollars. */
type FoundRow = [address: string, symbol: string, name: string, liquidityUsd: number];

export interface StockMarketState {
  live: ReadonlyMap<string, RwaLive>;
  /** Coinbase's tokens on Base the lists of the app do not have. */
  found: readonly RwaToken[];
  /** When the numbers of each service were read; one that did not answer since keeps its time. */
  readAt: ReadonlyMap<Service, number>;
  loading: boolean;
  /** Calls done and planned of the running reading. */
  done: number;
  total: number;
  /** Tokens nobody answered for yet, or too many of them had to be asked for alone: they are asked for a minute later. */
  missing: number;
  error?: string;
  /** False in an app whose Java side cannot make the calls. */
  supported: boolean;
}

interface Saved {
  /** When everything was read the last time. */
  updatedAt: number;
  live: [string, RwaLive][];
  /** (Missing up to version 2.3.2: all of it at `updatedAt`.) */
  readAt?: [Service, number][];
  /** Somebody did not answer: the next start reads all of it again. */
  open?: boolean;
  found?: FoundRow[];
  /** When Coinbase's new tokens were looked for, and the highest number then. */
  searchedAt?: number;
  lastNumber?: number;
  /** When the funds without a pool were asked for. */
  quietAt?: number;
}

const NOTHING: ReadonlyMap<string, RwaLive> = new Map();

export class StockMarket {
  /** Changes with every new data (part of the tab's signature). */
  version = 0;
  private live = new Map<string, RwaLive>();
  /** The live data with the directory's money, made again when one of the two changes. */
  private shown?: { live: ReadonlyMap<string, RwaLive>; counted: ReadonlyMap<string, RwaLive>; both: ReadonlyMap<string, RwaLive> };
  private updatedAt?: number;
  private readAt: ReadonlyMap<Service, number> = new Map();
  /** When it last tried, or looked whether there is anything to ask for. */
  private triedAt?: number;
  /** The tokens somebody answered for since the last whole reading began (rwaKey); the others are asked for again. */
  private heard: ReadonlySet<string> = new Set();
  /** So many tokens are left to ask for. */
  private missing = 0;
  private readonly silent = new Map<Service, string>();
  private done = 0;
  private total = 0;
  private running?: Promise<void>;
  private searching?: Promise<void>;
  private asking?: Promise<void>;
  private found: FoundRow[] = [];
  private foundTokens: readonly RwaToken[] = [];
  private searchedAt?: number;
  private quietAt?: number;
  private lastNumber = COINBASE_LAST_NUMBER;

  constructor(
    /** The app's storage and its requests, those to Jupiter over the right door (jupiter.ts). */
    private readonly platform: Pick<AppPlatform, 'storage' | 'request'>,
    /** `inTurn`: something came in that nobody tapped for just now; it may wait for its turn (draw-pace.ts). */
    private readonly onChange: (inTurn?: boolean) => void,
    private readonly pauseMs = PAUSE_MS,
    /** One eth_call on Base. */
    private readonly baseCall?: (to: string, data: string) => Promise<string>,
    /** What lies in all pools of a token, where the directory of the day has counted it (PoolListing.counted). */
    private readonly counted: () => ReadonlyMap<string, RwaLive> = () => NOTHING,
  ) {
    // what the directory of pools names from now on is in the lists, not here a second time
    onLearned(() => this.setFound(this.found));
    try {
      const saved = JSON.parse(platform.storage.get(STORAGE_KEY) ?? 'null') as Saved | null;
      if (saved && Array.isArray(saved.live) && typeof saved.updatedAt === 'number') {
        this.live = new Map(savedPairs<RwaLive>(saved.live, { liquidityUsd: 'number' }));
        if (!saved.open) this.heard = new Set(this.live.keys());
        this.updatedAt = saved.updatedAt;
        this.readAt = new Map(Array.isArray(saved.readAt) ? saved.readAt.filter((entry) => typeof entry?.[1] === 'number') : NAMED.map(([service]) => [service, saved.updatedAt] as const));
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
    const counted = this.counted();
    if (this.shown?.live !== this.live || this.shown.counted !== counted) this.shown = { live: this.live, counted, both: withCounted(this.live, counted) };
    return {
      live: this.shown.both,
      found: this.foundTokens,
      readAt: this.readAt,
      loading: this.running !== undefined,
      done: this.done,
      total: this.total,
      missing: this.missing,
      error: this.problem(),
      supported: this.platform.request !== undefined,
    };
  }

  private problem(): string | undefined {
    if (!this.platform.request) return 'Diese App-Version kann die Kurse noch nicht laden. Bitte die App aktualisieren.';
    const silent = NAMED.flatMap(([service, name]) => (this.silent.has(service) ? [reasonOf(name, this.silent.get(service)!)] : []));
    return silent.length ? `Kurse nicht geladen (${silent.join(' · ')}).` : undefined;
  }

  /** One call: the body of the answer, on Base with what the pools hold on the chain, where it answers. */
  private async ask({ service, chainId, url }: StockCall, pass: Pass): Promise<unknown> {
    const response = await this.platform.request!({ method: 'GET', url }, TIMEOUT_MS);
    if (response.status !== 200) throw new Error(`HTTP ${response.status || 'ohne Antwort'}`);
    const raw = JSON.parse(response.body) as unknown;
    if (service !== 'dexscreener' || chainId !== COINBASE_CHAIN || !this.baseCall || pass.silentBase) return raw;
    try {
      return await withReserves(raw, this.baseCall);
    } catch {
      pass.silentBase = true;
      return raw;
    }
  }

  /**
   * One call to DexScreener: the best pool of each asked token, without liquidity where it has none that counts. `doubtful`
   * are the tokens to ask for alone: the answer names a pool of theirs that does not count, or one with less than half of
   * the money to expect. Nothing is said of the latter until then.
   */
  private async screen(call: StockCall, pass: Pass): Promise<{ read: Map<string, Quote>; doubtful: string[] }> {
    const { best, unsure } = bestPools(await this.ask(call, pass), call.chainId, call.addresses);
    const read = new Map<string, Quote>();
    const doubtful: string[] = [];
    // an answer without any token is no news about them
    if (!call.alone && !best.size && !unsure.size) return { read, doubtful };
    for (const address of call.addresses) {
      const key = rwaKey(call.chainId, address);
      const pool = best.get(address);
      const low = !call.alone && (pool?.liquidityUsd ?? 0) < pass.expected(key, pool !== undefined || unsure.has(address)) / 2;
      const unclear = !call.alone && unsure.has(address);
      if (low || unclear) doubtful.push(address);
      if (!low && (pool || !unclear)) read.set(key, pool ?? { liquidityUsd: 0 });
    }
    return { read, doubtful };
  }

  private async answer(call: StockCall, pass: Pass): Promise<{ read: ReadonlyMap<string, Quote>; doubtful: readonly string[] }> {
    if (call.service === 'dexscreener') return this.screen(call, pass);
    const raw = await this.ask(call, pass);
    return { read: call.service === 'jupiter' ? parseJupiterTokens(raw) : parseGeckoTokens(raw, call.chainId), doubtful: [] };
  }

  /** Makes the calls one after the other, those for the doubtful tokens where their money puts them. */
  private async read(calls: readonly StockCall[], pass: Pass): Promise<Outcome> {
    const queue = [...calls];
    const heard = new Set<string>();
    const asked = new Map<Service, string | undefined>();
    const inVain = new Map<Service, number>();
    let [alone, complete] = [0, true];
    for (let index = 0; index < queue.length; index++) {
      const call = queue[index]!;
      if ((inVain.get(call.service) ?? 0) >= MOST_SILENT) continue;
      if (index > 0) await sleep(this.pauseMs);
      try {
        const { read, doubtful } = await this.answer(call, pass);
        for (const address of call.addresses) if (!doubtful.includes(address)) heard.add(rwaKey(call.chainId, address));
        for (const address of doubtful) {
          if (alone++ >= MOST_ALONE) break;
          // not at the end: a card at the top of the list would wait for its price until all others have theirs
          const usd = pass.expected(rwaKey(call.chainId, address), false);
          const at = queue.findIndex((next, place) => place > index && (next.usd ?? 0) < usd);
          queue.splice(at < 0 ? queue.length : at, 0, aloneCall(call.chainId, address, usd));
        }
        asked.set(call.service, undefined);
        inVain.delete(call.service);
        pass.take(read);
      } catch (error) {
        complete = false;
        inVain.set(call.service, (inVain.get(call.service) ?? 0) + 1);
        // (one answer is enough for a service that is there)
        if (!asked.has(call.service) || asked.get(call.service) !== undefined) asked.set(call.service, error instanceof Error ? error.message : String(error));
      }
      pass.step?.(index + 1, queue.length);
    }
    return { heard, asked, complete };
  }

  private keep(read: Iterable<[string, RwaLive]>): void {
    this.live = new Map([...this.live, ...read]);
    this.version++;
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
        readAt: [...this.readAt],
        ...(this.missing ? { open: true } : {}),
        ...(this.found.length ? { found: this.found } : {}),
        ...(this.searchedAt !== undefined ? { searchedAt: this.searchedAt, lastNumber: this.lastNumber } : {}),
        ...(this.quietAt !== undefined ? { quietAt: this.quietAt } : {}),
      };
      this.platform.storage.set(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // shown now, read again at the next start
    }
  }

  /**
   * Reads the numbers of all tokens if they are older than `maxAgeMs`, else those nobody answered for or that came to the
   * lists since; at most once a minute (0: all of them, now).
   */
  refresh(maxAgeMs = STOCKS_MAX_AGE_MS): Promise<void> {
    if (this.running) return this.running;
    const now = Date.now();
    if (!this.platform.request || (maxAgeMs > 0 && this.triedAt !== undefined && now - this.triedAt < RETRY_AFTER_MS)) return Promise.resolve();
    this.triedAt = now;
    const young = this.heard.size > 0 && this.updatedAt !== undefined && now - this.updatedAt < maxAgeMs;
    const counted = this.counted();
    const calls = stockCalls(this.more(), young ? (key) => !this.heard.has(key) : undefined, (key) => counted.get(key)?.pool?.tvlUsd ?? 0);
    if (!calls.length) return Promise.resolve();
    const listed = new Map([...stockTokens(), ...RWA_TOKENS].flatMap(({ chains }) => chains.map(({ chainId, address, liquidityUsd }) => [rwaKey(chainId, address), liquidityUsd] as const)));
    const pass: Pass = {
      expected: (key) => counted.get(key)?.pool?.tvlUsd ?? Math.max(listed.get(key) ?? 0, this.live.get(key)?.liquidityUsd ?? 0),
      take: (read) => this.keep(livesOf(read)),
      step: (done, total) => {
        [this.done, this.total] = [done, total];
        this.version++;
        this.onChange(true);
      },
    };
    [this.done, this.total] = [0, calls.length];
    this.running = (async () => {
      try {
        const { heard, asked } = await this.read(calls, pass);
        this.triedAt = Date.now();
        // the few asked for later say nothing of a service that answered for the others, nor of the age of their prices
        const whole = [...asked].filter(([service]) => !young || this.silent.has(service));
        this.readAt = new Map([...this.readAt, ...whole.filter(([, why]) => why === undefined).map(([service]) => [service, this.triedAt!] as const)]);
        for (const [service, why] of whole) why === undefined ? this.silent.delete(service) : this.silent.set(service, why);
        if (!heard.size) return;
        this.heard = young ? new Set([...this.heard, ...heard]) : heard;
        this.missing = calls.flatMap(({ chainId, addresses }) => addresses.filter((address) => !heard.has(rwaKey(chainId, address)))).length;
        if (!young) this.updatedAt = this.triedAt;
        this.save();
        // in the background: the numbers above are shown already
        void this.search().then(() => this.askQuiet());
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

  /** Tokens to ask for beside those of the lists: Coinbase's the app found itself, and the funds that have got a pool since. */
  private more(): Map<string, string[]> {
    const counted = this.counted();
    const out = new Map<string, string[]>([[COINBASE_CHAIN, this.found.map(([address]) => address)]]);
    for (const [chainId, addresses] of quietFunds()) {
      const awake = addresses.filter((address) => {
        const key = rwaKey(chainId, address);
        return Math.max(this.live.get(key)?.liquidityUsd ?? 0, counted.get(key)?.liquidityUsd ?? 0) >= FOUND_MIN_USD;
      });
      if (awake.length) out.set(chainId, [...(out.get(chainId) ?? []), ...awake]);
    }
    return out;
  }

  /**
   * Asks for the funds the catalog knows without a pool, unless it did so within a day: those with one now show it. Not
   * while the directory is of today: it knows them all.
   */
  askQuiet(maxAgeMs = SEARCH_AFTER_MS): Promise<void> {
    if (this.asking) return this.asking;
    if (!this.platform.request || this.counted().size || (this.quietAt !== undefined && Date.now() - this.quietAt < maxAgeMs)) return Promise.resolve();
    this.asking = (async () => {
      try {
        const { heard, complete } = await this.read([...quietFunds()].flatMap(([chainId, addresses]) => chainCalls(chainId, addresses)), {
          expected: () => 0,
          // the hundreds without a pool are not kept
          take: (read) => this.keep(livesOf(read).filter(([key, { liquidityUsd }]) => liquidityUsd >= FOUND_MIN_USD || this.live.has(key))),
        });
        this.heard = new Set([...this.heard, ...heard]);
        // (else it asks again after the next reading)
        if (complete) this.quietAt = Date.now();
        this.save();
      } finally {
        this.asking = undefined;
        this.version++;
        this.onChange(true);
      }
    })();
    return this.asking;
  }

  /** Looks for Coinbase's new tokens on Base unless it did so within a day; those a DEX trades join the state. */
  search(maxAgeMs = SEARCH_AFTER_MS): Promise<void> {
    if (this.searching) return this.searching;
    if (!this.platform.request || (this.searchedAt !== undefined && Date.now() - this.searchedAt < maxAgeMs)) return Promise.resolve();
    this.searching = (async () => {
      try {
        // without the chain's answer: the numbers known so far
        const lastNumber = this.baseCall ? await newestCoinbaseNumber(this.baseCall, this.lastNumber).catch(() => this.lastNumber) : this.lastNumber;
        const traded = new Map<string, { row: FoundRow; live: RwaLive }>();
        const { heard, complete } = await this.read(chainCalls(COINBASE_CHAIN, unlistedCoinbase(lastNumber)), {
          // a token with too little in the named pool may have a better one
          expected: (key, named) => Math.max(this.live.get(key)?.liquidityUsd ?? 0, named ? 2 * FOUND_MIN_USD : 0),
          take: (read) => {
            for (const [key, quote] of read) {
              const { symbol, name, liquidityUsd } = quote;
              if (liquidityUsd >= FOUND_MIN_USD && symbol) traded.set(key, { row: [key.split(':')[1]!, symbol, name ?? symbol, liquidityUsd], live: liveOf(quote) });
              else traded.delete(key);
            }
          },
        });
        // those nobody answered for keep what the last search found; the next reading looks again
        const kept = this.found.filter(([address]) => !heard.has(rwaKey(COINBASE_CHAIN, address)) && !traded.has(rwaKey(COINBASE_CHAIN, address)));
        this.lastNumber = lastNumber;
        this.heard = new Set([...this.heard, ...heard]);
        if (complete) this.searchedAt = Date.now();
        this.keep([...traded].map(([key, { live }]) => [key, live]));
        this.setFound([...[...traded.values()].map(({ row }) => row), ...kept]);
        this.save();
      } finally {
        this.searching = undefined;
        this.version++;
        this.onChange(true);
      }
    })();
    return this.searching;
  }
}
