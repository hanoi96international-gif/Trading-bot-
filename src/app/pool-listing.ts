// The app's own directory of pools (src/pool-directory.ts), read from GitHub, where a program puts a new one every few
// hours: every pool found of the tokenized funds, stocks and metals and of the finder's usual sources, with what was
// traded in it in the last 24 hours. The pool finder takes its pools and its numbers (pool-finder.ts). Not kept between
// starts: it is read again in a second. Without it the app reads the pools it was made with one by one (rwa-market.ts).
import { type DirectoryPool, type PoolDirectory, type UnmanagedPool, DIRECTORY_OLD_MS, DIRECTORY_URL, directoryEntry, otherEntry, packTokens, readDirectory, readTokens, renewed } from '../pool-directory.ts';
import { learnTokens } from '../learned-tokens.ts';
import type { MarketPool } from '../market-price.ts';
import type { FinderPool } from '../pools.ts';
import type { RwaSolanaPool } from '../rwa.ts';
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
  private finderEntries: FinderPool[] = [];
  private onSolana: RwaSolanaPool[] = [];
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

  /** Its pools on the EVM chains, and on Solana (whose numbers DexScreener has). */
  pools(): readonly DirectoryPool[] {
    return this.directory?.pools ?? [];
  }

  solanaPools(): readonly RwaSolanaPool[] {
    return this.onSolana;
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
    const now = this.fresh() && pool.chainId && pool.address ? this.byAddress.get(`${pool.chainId}:${pool.address.toLowerCase()}`) : undefined;
    return now ? renewed(pool, now) : pool;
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
    return this.byAddress.has(`${chainId}:${address.toLowerCase()}`);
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
    this.finderEntries = directory.pools.map(directoryEntry).filter((entry): entry is FinderPool => entry !== undefined);
    this.otherEntries = directory.others.map(otherEntry).filter((entry): entry is UnmanagedPool => entry !== undefined);
    this.onSolana = directory.solana;
    listV4Keys(directory.pools.flatMap((pool) => (pool.key ? [[pool.address, { tokens: pool.tokens, ...pool.key }] as const] : [])));
    for (const listener of this.listeners) listener();
    return this.fresh() ? undefined : 'das Verzeichnis ist alt';
  }
}
