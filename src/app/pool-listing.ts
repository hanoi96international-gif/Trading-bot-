// The app's own directory of pools (src/pool-directory.ts), read from GitHub, where a program puts a new one every few
// hours: every pool found of the tokenized funds, stocks and metals and of the finder's usual sources, with what was
// traded in it in the last 24 hours. The pool finder takes its pools and its numbers (pool-finder.ts), the tab "ETFs &
// Aktien" what lies in all pools of a fund together (stock-market.ts). Not kept between starts: it is read again in a
// second. Without it the app reads the pools it was made with one by one (catalog-pools.ts).
import {
  type ChainCount,
  type DirectoryPool,
  type PoolDirectory,
  type SolanaDirectoryPool,
  type UnmanagedPool,
  DIRECTORY_OLD_MS,
  DIRECTORY_URL,
  directoryEntry,
  entryKey,
  otherEntry,
  packTokens,
  readingDirectory,
  readTokens,
  renewed,
  renewedOnSolana,
  solanaDirectoryEntry,
} from '../pool-directory.ts';
import { inPieces, mapInPieces } from '../breathe.ts';
import type { DexId } from '../dexes.ts';
import { fundAddresses } from '../fund-tokens.ts';
import { learnTokens } from '../learned-tokens.ts';
import type { MarketPool } from '../market-price.ts';
import type { Refusal } from '../pool-verify.ts';
import type { FinderPool } from '../pools.ts';
import { type RwaLive, type RwaSolanaPool, RWA_SOLANA, rwaKey } from '../rwa.ts';
import { sleep } from '../timers.ts';
import { listV4Keys } from '../uniswap-v4.ts';
import type { AppPlatform } from './device.ts';

/** A new directory comes every few hours at most. */
export const LISTING_MAX_AGE_MS = 30 * 60_000;
/** While a page shows its numbers it is read again after this long, and after a failure a minute later. */
const SHOWN_MAX_AGE_MS = 60 * 60_000;
const RETRY_AFTER_MS = 60_000;
const TIMEOUT_MS = 30_000;
/** How long a swap waits for the first reading (the pools it finds without it are asked meanwhile). */
const SWAP_WAIT_MS = 8_000;
/** After a failure the next swap does not wait again. */
const SWAP_AGAIN_MS = 60_000;
/**
 * DefiLlama's names of the first Aerodrome and Velodrome. It names neither the address of a pool nor its factory, and an APR
 * far below the real one (src/pools.ts BOT_SLUGS): where the directory has the pools of the DEX, its own entries say it.
 */
const FIRST_SLIPSTREAM: Readonly<Record<string, DexId>> = { 'aerodrome-slipstream': 'aerodrome', 'velodrome-v3': 'velodrome' };
/** Where the tokens learned from it stay between starts: a fund of the wallet keeps its name without a network. */
const TOKENS_KEY = 'neueToken';
/**
 * A swap in these pools costs more than the app lets anyone pay (3 %), or nobody can say how much: what lies there is no
 * money one can trade a fund with (on 31.12.2026 1.3 of 57 million $, most of it beside meme coins on Robinhood Chain).
 */
const OUT_OF_REACH: ReadonlySet<Refusal> = new Set<Refusal>(['Gebühr zu hoch', 'Hook zu teuer', 'Hook nicht messbar', 'Schlüssel unbekannt']);
const NOTHING: ReadonlyMap<string, RwaLive> = new Map();

/** What lies in all pools of each fund, stock and metal, and is traded there in a day, with its largest pool. */
function sumsOf(pools: readonly (FinderPool & { reason?: Refusal })[]): ReadonlyMap<string, RwaLive> {
  const funds = fundAddresses();
  const out = new Map<string, RwaLive & { pool: FinderPool }>();
  for (const pool of pools) {
    if (!pool.chainId || (pool.reason && OUT_OF_REACH.has(pool.reason))) continue;
    for (const token of pool.tokens ?? []) {
      const key = rwaKey(pool.chainId, token);
      if (!funds.has(key)) continue;
      const sum = out.get(key);
      out.set(key, {
        liquidityUsd: (sum?.liquidityUsd ?? 0) + pool.tvlUsd,
        volumeUsd: (sum?.volumeUsd ?? 0) + (pool.volumeUsd1d ?? 0),
        pool: sum && sum.pool.tvlUsd >= pool.tvlUsd ? sum.pool : pool,
      });
    }
  }
  return out;
}

export class PoolListing {
  private directory?: PoolDirectory;
  private byAddress = new Map<string, DirectoryPool>();
  private onSolana = new Map<string, SolanaDirectoryPool>();
  /** Pools other sources name and in which nothing real lies (PoolDirectory.blanks). */
  private blanks: ReadonlySet<string> = new Set();
  /** The DEXes it has pools of, as "chain:dex". */
  private dexes: ReadonlySet<string> = new Set();
  private finderEntries: FinderPool[] = [];
  private otherEntries: UnmanagedPool[] = [];
  private sums = NOTHING;
  private readAt?: number;
  /** When a reading last failed. */
  private failedAt?: number;
  private running?: Promise<string | undefined>;
  /** When a swap last had to do without it. */
  private missedAt?: number;
  private readonly listeners: (() => void)[] = [];

  constructor(
    private readonly platform: Pick<AppPlatform, 'request' | 'storage'>,
    private readonly now: () => number = Date.now,
  ) {
    try {
      learnTokens(readTokens(JSON.parse(platform.storage.get(TOKENS_KEY) ?? '[]')));
    } catch {
      // learned again with the first reading
    }
  }

  onLoaded(listener: () => void): void {
    this.listeners.push(listener);
  }

  /** When the numbers were read. */
  get at(): number | undefined {
    return this.directory?.at;
  }

  /** Its numbers are of today: nobody else need be asked for them. */
  fresh(): boolean {
    return this.directory !== undefined && this.now() - this.directory.at < DIRECTORY_OLD_MS;
  }

  /** Its pools on the EVM chains, and those of the funds and stocks on Solana. */
  pools(): readonly DirectoryPool[] {
    return this.directory?.pools ?? [];
  }

  solanaPools(): readonly RwaSolanaPool[] {
    return this.directory?.solana ?? [];
  }

  /** It has today's numbers of the pools on Solana, too (a directory of an older program names only the funds' there). */
  freshOnSolana(): boolean {
    return this.fresh() && this.onSolana.size > 0;
  }

  /** The finder's entries of its pools; an old directory's numbers do not count any more, only which pools there are (pools). */
  entries(): FinderPool[] {
    return this.fresh() ? this.finderEntries : [];
  }

  /** What was found on each chain, and why some of it is not in the list. */
  counts(): readonly ChainCount[] {
    return this.directory?.counts ?? [];
  }

  /** Pools of the funds, stocks and metals the bot cannot manage, with the reason. */
  others(): readonly UnmanagedPool[] {
    return this.fresh() ? this.otherEntries : [];
  }

  /**
   * What lies in all pools of each fund, stock and metal on the EVM chains (rwaKey), those the bot cannot manage too;
   * nothing while its numbers are not of today.
   */
  counted(): ReadonlyMap<string, RwaLive> {
    return this.fresh() ? this.sums : NOTHING;
  }

  /** The pool with the directory's numbers of the last 24 hours, where it has any. */
  renewed(pool: FinderPool): FinderPool {
    if (!pool.address || !this.fresh()) return pool;
    if (pool.solana) {
      const now = this.onSolana.get(pool.address);
      return now ? renewedOnSolana(pool, now) : pool;
    }
    const now = pool.chainId ? this.byAddress.get(`${pool.chainId}:${pool.address.toLowerCase()}`) : undefined;
    return now ? renewed(pool, now) : pool;
  }

  /**
   * A pool on Solana that DefiLlama lists and the directory does not, which read the DEXes' own lists to the end: nothing
   * lies in it any more, the bot cannot manage it, or it is one of a token nobody vouches for (the token's address in the
   * search brings those that are left, with the warning). On 31.12.2026 these were 845 of DefiLlama's 2,080. The DEXes did
   * not have 418 of them any more, most of a "TRC20" or a "MONERO" whose maker had taken the money out; in the others lay
   * tokens nobody trades, or ones their makers trade with themselves ("TRC20/USDC, 53 %").
   * On the other chains the directory names what it looked for and found empty or made up (PoolDirectory.blanks). A pool with
   * rewards of its own stays: little lies in it as long as few know of them.
   */
  gone(pool: FinderPool): boolean {
    if (pool.solana) return !pool.address && this.freshOnSolana();
    if (!pool.chainId || pool.gauge || pool.merkl || !this.fresh()) return false;
    if (pool.address) return this.blanks.has(`${pool.chainId}:${pool.address.toLowerCase()}`);
    const first = FIRST_SLIPSTREAM[pool.project];
    return first ? this.dexes.has(`${pool.chainId}:${first}`) : this.blanks.size > 0 && this.blanks.has(entryKey(pool) ?? '');
  }

  /**
   * The pools of a token, the one with the most money first, also of an old directory (which pools there are does not
   * age): DexScreener leaves out those nobody traded in for a day or two.
   */
  async poolsOf(chainId: string, token: string): Promise<readonly MarketPool[]> {
    if (!this.directory && this.platform.request && !(this.missedAt !== undefined && this.now() - this.missedAt < SWAP_AGAIN_MS)) {
      await Promise.race([this.refresh(), sleep(SWAP_WAIT_MS)]);
      if (!this.directory) this.missedAt = this.now();
    }
    const wanted = token.toLowerCase();
    return this.pools()
      .filter((pool) => pool.chainId === chainId && pool.tokens.includes(wanted))
      .map((pool) => ({ address: pool.address, tokens: pool.tokens, liquidityUsd: pool.tvlUsd }))
      .sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  }

  /** Its pools of a DEX on Solana with today's numbers; none while they are older. */
  onSolanaDex(dex: string): SolanaDirectoryPool[] {
    return this.fresh() ? [...this.onSolana.values()].filter((pool) => pool.dex === dex) : [];
  }

  has(chainId: string, address: string): boolean {
    return chainId === RWA_SOLANA ? this.onSolana.has(address) : this.byAddress.has(`${chainId}:${address.toLowerCase()}`);
  }

  /** Reads the directory unless it was read a short while ago; returns what went wrong. Never throws. */
  refresh(maxAgeMs = LISTING_MAX_AGE_MS): Promise<string | undefined> {
    if (this.running) return this.running;
    if (this.readAt !== undefined && this.now() - this.readAt < maxAgeMs) return Promise.resolve(undefined);
    this.running = this.read()
      .catch((error: unknown) => {
        this.failedAt = this.now();
        return error instanceof Error ? error.message : String(error);
      })
      .finally(() => (this.running = undefined));
    return this.running;
  }

  /** Called every few seconds while a page shows its numbers: they stay of today, and a failure does not last. */
  keepFresh(): void {
    if (this.failedAt === undefined || this.now() - this.failedAt >= RETRY_AFTER_MS) void this.refresh(SHOWN_MAX_AGE_MS);
  }

  private async read(): Promise<string | undefined> {
    const response = await this.platform.request!({ method: 'GET', url: `${DIRECTORY_URL}/pools.json` }, TIMEOUT_MS);
    if (response.status !== 200) throw new Error(`HTTP ${response.status || 'ohne Antwort'}`);
    let raw: unknown;
    try {
      raw = JSON.parse(response.body);
    } catch {
      throw new Error('unlesbare Antwort');
    }
    // (in pieces: in one go the page stood still for about a second on a phone, at every start)
    const directory = await inPieces(readingDirectory(raw));
    this.readAt = this.now();
    // (GitHub's servers may answer with an older copy than the one before)
    if (this.directory && directory.at < this.directory.at) return undefined;
    // (first: what the entries below count as depends on it)
    if (learnTokens(directory.tokens)) this.platform.storage.set(TOKENS_KEY, JSON.stringify(packTokens(directory.tokens)));
    const finderEntries = [...(await mapInPieces(directory.pools, directoryEntry)), ...(await mapInPieces(directory.onSolana, solanaDirectoryEntry))];
    const otherEntries = await mapInPieces(directory.others, otherEntry);
    // (all at once: who asks meanwhile gets the whole of the one before)
    this.directory = directory;
    this.byAddress = new Map(directory.pools.map((pool) => [`${pool.chainId}:${pool.address}`, pool]));
    this.onSolana = new Map(directory.onSolana.map((pool) => [pool.address, pool]));
    this.blanks = new Set(directory.blanks);
    this.dexes = new Set(directory.pools.map((pool) => `${pool.chainId}:${pool.dex}`));
    this.finderEntries = finderEntries;
    this.otherEntries = otherEntries;
    this.sums = sumsOf([...this.finderEntries, ...this.otherEntries]);
    listV4Keys(directory.pools.flatMap((pool) => (pool.key ? [[pool.address, { tokens: pool.tokens, ...pool.key }] as const] : [])));
    for (const listener of this.listeners) listener();
    return this.fresh() ? undefined : 'das Verzeichnis ist alt';
  }
}
