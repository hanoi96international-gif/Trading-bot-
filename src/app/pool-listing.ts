// The app's own directory of pools (src/pool-directory.ts), read from GitHub, where a program puts a new one every few
// hours: every pool found of the tokenized funds, stocks and metals and of the finder's usual sources, with what was
// traded in it in the last 24 hours. The pool finder takes its pools and its numbers (pool-finder.ts). Not kept between
// starts: it is read again in a second. Without it the app reads the pools it was made with one by one (rwa-market.ts).
import {
  type DirectoryPool,
  type PoolDirectory,
  type SolanaDirectoryPool,
  type UnmanagedPool,
  DIRECTORY_OLD_MS,
  DIRECTORY_URL,
  directoryEntry,
  otherEntry,
  packTokens,
  readDirectory,
  readTokens,
  renewed,
  renewedOnSolana,
  solanaDirectoryEntry,
} from '../pool-directory.ts';
import { learnTokens } from '../learned-tokens.ts';
import type { MarketPool } from '../market-price.ts';
import type { FinderPool } from '../pools.ts';
import { type RwaSolanaPool, RWA_SOLANA } from '../rwa.ts';
import { sleep } from '../timers.ts';
import { listV4Keys } from '../uniswap-v4.ts';
import type { AppPlatform } from './device.ts';

/** A new directory comes every few hours at most. */
export const LISTING_MAX_AGE_MS = 30 * 60_000;
const TIMEOUT_MS = 30_000;
/** How long a swap waits for the first reading (the pools it finds without it are asked meanwhile). */
const SWAP_WAIT_MS = 8_000;
/** After a failure the next swap does not wait again. */
const SWAP_AGAIN_MS = 60_000;
/** Where the tokens learned from it stay between starts: a fund of the wallet keeps its name without a network. */
const TOKENS_KEY = 'neueToken';

export class PoolListing {
  private directory?: PoolDirectory;
  private byAddress = new Map<string, DirectoryPool>();
  private onSolana = new Map<string, SolanaDirectoryPool>();
  /** The tokens of those: ones somebody vouches for. */
  private solanaMints: ReadonlySet<string> = new Set();
  private finderEntries: FinderPool[] = [];
  private otherEntries: UnmanagedPool[] = [];
  private readAt?: number;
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

  /** Pools of the funds, stocks and metals the bot cannot manage, with the reason. */
  others(): readonly UnmanagedPool[] {
    return this.fresh() ? this.otherEntries : [];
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
   * A pool of Orca or Raydium that DefiLlama still lists though there is hardly any money in it: the DEXes' own lists,
   * read to the end for the directory, do not have it, and its tokens are ones they would have it for. (On 31.12.2026
   * DefiLlama counted 48,002 $ in a pool of JLP and WETH that held 42 $.)
   */
  gone(pool: FinderPool): boolean {
    return (pool.solana === 'orca' || pool.solana === 'raydium') && !pool.address && this.freshOnSolana() && pool.tokens !== undefined && pool.tokens.every((mint) => this.solanaMints.has(mint));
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

  has(chainId: string, address: string): boolean {
    return chainId === RWA_SOLANA ? this.onSolana.has(address) : this.byAddress.has(`${chainId}:${address.toLowerCase()}`);
  }

  /** Reads the directory unless it was read a short while ago; returns what went wrong. Never throws. */
  refresh(maxAgeMs = LISTING_MAX_AGE_MS): Promise<string | undefined> {
    if (this.running) return this.running;
    if (this.readAt !== undefined && this.now() - this.readAt < maxAgeMs) return Promise.resolve(undefined);
    this.running = this.read()
      .catch((error: unknown) => (error instanceof Error ? error.message : String(error)))
      .finally(() => (this.running = undefined));
    return this.running;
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
    const directory = readDirectory(raw);
    // (GitHub's servers may answer with an older copy than the one before)
    if (this.directory && directory.at < this.directory.at) return undefined;
    this.readAt = this.now();
    this.directory = directory;
    // (first: what the entries below count as depends on it)
    if (learnTokens(directory.tokens)) this.platform.storage.set(TOKENS_KEY, JSON.stringify(packTokens(directory.tokens)));
    this.byAddress = new Map(directory.pools.map((pool) => [`${pool.chainId}:${pool.address}`, pool]));
    this.onSolana = new Map(directory.onSolana.map((pool) => [pool.address, pool]));
    this.solanaMints = new Set(directory.onSolana.flatMap((pool) => pool.tokens));
    this.finderEntries = [...directory.pools.map(directoryEntry), ...directory.onSolana.map(solanaDirectoryEntry)].filter((entry): entry is FinderPool => entry !== undefined);
    this.otherEntries = directory.others.map(otherEntry).filter((entry): entry is UnmanagedPool => entry !== undefined);
    listV4Keys(directory.pools.flatMap((pool) => (pool.key ? [[pool.address, { tokens: pool.tokens, ...pool.key }] as const] : [])));
    for (const listener of this.listeners) listener();
    return this.fresh() ? undefined : 'das Verzeichnis ist alt';
  }
}
