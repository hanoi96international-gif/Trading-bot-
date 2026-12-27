// The finder's APR by range for pools without a gauge read from the chain (Uniswap, SushiSwap, PancakeSwap without
// farm, QuickSwap, Camelot, Pharaoh, Blackhole, Thena, Ramses …): for the cards on screen it reads in the background the
// pool's price, tick spacing and the liquidity at the price (src/app/trader.ts poolDepth) and keeps them a while; the
// table itself comes from src/gauge-pools.ts poolDepthGauge with the pool's numbers of the moment. Orca's and Raydium's
// pools on Solana the same way (their ticks are Uniswap's), Meteora's pairs by their bins (binDepthGauge).
import { type BinDepth, type PlainRewards, type PoolDepth, binDepthGauge, depthDollars, poolDepthGauge } from '../gauge-pools.ts';
import { dexInfo } from '../dexes.ts';
import { checkedPool } from '../pool-check.ts';
import type { FinderPool, GaugeAprs } from '../pools.ts';
import type { HookFee } from '../uniswap-v4.ts';
import { WarnedPoolError } from './solana-positions.ts';
import { HookedPoolError } from './trader.ts';

/** How long a pool's liquidity counts as read. */
export const DEPTH_FRESH_MS = 10 * 60_000;
/** How long the numbers of a reading stand in for the source's; a pool on screen is read again before (DEPTH_FRESH_MS). */
export const CHECK_FRESH_MS = 30 * 60_000;
/** A reading that failed is tried again after this, then after twice as long each time, up to DEPTH_FRESH_MS. */
export const RETRY_MS = 45_000;
/** Pools read at the same time (their calls go out together through Multicall3). */
const PARALLEL = 4;
/** Results of a few reads go to the screen together. */
const NOTIFY_MS = 400;
/**
 * A long list takes a while to draw, on a slow phone more so: the next results wait this many times as long as the last
 * drawing took (and at most this long), or the page would do nothing but draw as long as pools are read.
 */
const DRAW_SHARE = 5;
const NOTIFY_MOST_MS = 5_000;
/**
 * Calls back when the browser is through with a drawing: laying out and painting a long list takes three times as long
 * as making it (27.12.2026: 211 pools, 300 ms of 400 after `onChange` had returned). Never in a page nobody sees.
 */
const whenPainted = (done: () => void): void => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(done, 0));
};

/** `liveMissing`: the liquidity is there, but nobody answered what was traded in the pool. */
export type DepthRead = (pool: FinderPool) => Promise<(PoolDepth | BinDepth) & { liveMissing?: boolean }>;

/**
 * A pool the reader can read: one the bot can open a position in, on an EVM chain without a gauge of its own, or on
 * Solana (Orca, Raydium, Meteora). Aero and up. without the chain's numbers stay out (their rewards go only to staked
 * liquidity, the fees only to the rest).
 */
export function depthReadable(pool: FinderPool): boolean {
  if (pool.solana) return !pool.gauge && pool.tokens?.length === 2;
  return (
    !pool.gauge &&
    pool.bot !== undefined &&
    pool.bot !== 'aero' &&
    pool.bot !== 'up' &&
    pool.chainId !== undefined &&
    !pool.solana &&
    pool.tokens?.length === 2
  );
}

/** Who gets the rewards a source counts for the pool: Algebra's farms, Pharaoh's positions, Merkl's campaigns. */
export function plainRewards(pool: FinderPool): PlainRewards {
  const info = pool.bot ? dexInfo(pool.bot) : undefined;
  if (info?.farming && !pool.feePool) return { symbol: info.farming, farm: true };
  // Hybra: the gauge pays staked positions (its rewards are not read from the chain here)
  if (pool.bot === 'hybra') return { symbol: info?.gaugeReward, farm: false, gauge: true };
  if (info?.positionRewards) return { symbol: info.positionRewards, farm: false };
  return { symbol: pool.merkl ? 'Merkl' : undefined, farm: false };
}

interface Read {
  at: number;
  depth?: PoolDepth | BinDepth;
  /** When its trading (`depth.live`) was read: it stays if a later reading gets none. */
  liveAt?: number;
  checked?: { from: FinderPool; to: FinderPool };
  /**
   * The last attempts failed, or got no answer about the trading: when the latest was, and how many in a row (numbers
   * read before stay until they are old).
   */
  failed?: { at: number; times: number };
  /** The bot cannot open a position in it (a Uniswap V4 pool whose hook has a say in withdrawals or takes too much). */
  closed?: boolean;
  /** The DEX that warns of the pool (Orca): its card says so and offers no position. */
  warnedBy?: string;
}

export class RangeReader {
  /**
   * Goes up when results are to be drawn (part of the page's signature). Not with every result: the page is asked to draw
   * for many reasons, and each time it would find something new to show, however long the last drawing took.
   */
  version = 0;
  private readonly depths = new Map<string, Read>();
  private readonly waiting = new Map<string, FinderPool>();
  private readonly reading = new Set<string>();
  private readonly told = new Map<string, (() => void)[]>();
  private notifyTimer?: ReturnType<typeof setTimeout>;
  /** No drawing before this (performance.now). */
  private quietUntil = 0;
  /** The pools on screen, for the attempts after a failure (retry). */
  private shown: readonly FinderPool[] = [];

  constructor(
    private readonly read: DepthRead,
    private readonly onChange: () => void,
    private readonly now: () => number = Date.now,
    /** Told of all the pools about to be read, one after the other: what can be asked for in one go. */
    private readonly ahead?: (pools: readonly FinderPool[]) => void,
    private readonly painted: (done: () => void) => void = whenPainted,
  ) {}

  /** The table of a pool once its liquidity is read (with the pool's numbers of now), for the finder's widths or others. */
  gauge(pool: FinderPool, widths?: readonly number[]): GaugeAprs | undefined {
    const depth = this.depths.get(pool.id)?.depth;
    if (!depth) return undefined;
    const now = this.checked(pool);
    return 'binStep' in depth ? binDepthGauge(depth, now, plainRewards(pool), widths) : poolDepthGauge(depth, now, plainRewards(pool), widths);
  }

  /** What a swap costs in a pool with a hook, as last read (undefined: not read, or no hook). */
  hook(pool: FinderPool): HookFee | undefined {
    const depth = this.depths.get(pool.id)?.depth;
    return depth && 'liquidity' in depth ? depth.hook : undefined;
  }

  /** The last hour of a pool read here: what was traded, and the part of a swap its positions keep (0.0003: 0.03 %). */
  hour(pool: FinderPool): { hourUsd?: number; kept?: number } | undefined {
    const depth = this.depths.get(pool.id)?.depth;
    if (!depth) return undefined;
    const { fee, lpFeeShare } = 'liquidity' in depth ? depth : {};
    // (without the fee of the pool itself: the fees of the day over its trading, both of one source)
    const day = depth.live?.volumeUsd1d;
    const kept = fee ? (fee / 1_000_000) * (lpFeeShare ?? 1) : day && depth.live?.feesUsd1d !== undefined ? depth.live.feesUsd1d / day : undefined;
    return { hourUsd: depth.live?.hourUsd, kept };
  }

  /** The pool with its numbers put right by the last reading (src/pool-check.ts), or as it is. */
  checked(pool: FinderPool): FinderPool {
    const known = this.depths.get(pool.id);
    if (known?.warnedBy) {
      if (pool.warnedBy) return pool;
      if (known.checked?.from !== pool) known.checked = { from: pool, to: { ...pool, warnedBy: known.warnedBy } };
      return known.checked.to;
    }
    // (small corrections carry no `check`: the pool put right is known by itself)
    if (!known?.depth || pool.check || known.checked?.to === pool || this.now() - known.at >= CHECK_FRESH_MS) return pool;
    if (known.checked?.from !== pool) {
      const heldUsd = 'binStep' in known.depth ? known.depth.heldUsd : depthDollars(known.depth);
      const { fee, lpFeeShare } = 'liquidity' in known.depth ? known.depth : {};
      known.checked = { from: pool, to: checkedPool(pool, { heldUsd, fee, lpFeeShare, live: known.depth.live }) };
    }
    return known.checked.to;
  }

  /** The list with what the readings put right, without pools the bot cannot open; the same list before the first one. */
  checkedAll(pools: readonly FinderPool[]): readonly FinderPool[] {
    if (!this.depths.size) return pools;
    return pools.flatMap((pool) => (this.depths.get(pool.id)?.closed ? [] : [this.checked(pool)]));
  }

  /** The pool's liquidity is being read or waits for its turn, the first time (a new attempt after a failure is not told). */
  pending(pool: FinderPool): boolean {
    return this.underway(pool.id) && !this.depths.get(pool.id)?.failed;
  }

  private underway(id: string): boolean {
    return this.reading.has(id) || this.waiting.has(id);
  }

  /** Read long enough ago, or it failed and it is time for another attempt. */
  private due({ at, failed }: Read): boolean {
    return failed ? this.now() - failed.at >= Math.min(DEPTH_FRESH_MS, RETRY_MS * 2 ** (failed.times - 1)) : this.now() - at >= DEPTH_FRESH_MS;
  }

  /** Tries the pools on screen again whose reading failed (called every few seconds while the page is open). */
  retry(): void {
    const failed = this.shown.filter((pool) => this.depths.get(pool.id)?.failed);
    if (failed.length) this.ask(failed);
  }

  /** Reads the pools shown that are not read yet (or not for a while); the first ones first. */
  want(pools: readonly FinderPool[]): void {
    this.shown = pools;
    this.ask(pools);
  }

  private ask(pools: readonly FinderPool[]): void {
    const next: FinderPool[] = [];
    for (const pool of pools) {
      if (!depthReadable(pool) || this.underway(pool.id)) continue;
      const known = this.depths.get(pool.id);
      if (known && !this.due(known)) continue;
      // with the numbers of its source, not those of the last check: they tell the pool from the others of its pair
      this.waiting.set(pool.id, known?.checked && (pool.check || known.checked.to === pool) ? known.checked.from : pool);
      next.push(pool);
    }
    if (next.length > 1) this.ahead?.(next);
    this.pump();
  }

  /** Reads one pool outside the list (a dialog's); resolves once it is read, at once if it was read before. */
  async readNow(pool: FinderPool): Promise<void> {
    this.ask([pool]);
    if (!this.underway(pool.id)) return;
    await new Promise<void>((resolve) => this.told.set(pool.id, [...(this.told.get(pool.id) ?? []), resolve]));
  }

  /** Resolves once nothing is read or waiting, and the page was told of all of it (tests). */
  async settled(): Promise<void> {
    while (this.reading.size || this.waiting.size || this.notifyTimer) await new Promise((resolve) => setTimeout(resolve, 5));
  }

  private pump(): void {
    while (this.reading.size < PARALLEL && this.waiting.size) {
      const [id, pool] = this.waiting.entries().next().value as [string, FinderPool];
      this.waiting.delete(id);
      this.reading.add(id);
      void this.read(pool)
        .then(
          ({ liveMissing, ...depth }) => {
            const now = this.now();
            if (!liveMissing) {
              this.depths.set(id, { at: now, depth, liveAt: now });
              return true;
            }
            // the check of the pool and "Letzte Stunde" need the trading: the last one read stays, and it is asked for soon
            const before = this.depths.get(id);
            const kept = before?.liveAt !== undefined && now - before.liveAt < CHECK_FRESH_MS ? before.depth?.live : undefined;
            this.depths.set(id, {
              at: now,
              depth: kept ? { ...depth, live: { ...kept, ...depth.live } } : depth,
              liveAt: kept && before?.liveAt,
              failed: { at: now, times: (before?.failed?.times ?? 0) + 1 },
            });
            return true;
          },
          (error: unknown) => {
            const now = this.now();
            if (error instanceof HookedPoolError) {
              this.depths.set(id, { at: now, closed: true });
              return true;
            }
            const before = this.depths.get(id);
            if (error instanceof WarnedPoolError) {
              this.depths.set(id, { at: now, warnedBy: error.by });
              return !before?.warnedBy;
            }
            const kept = (before?.depth || before?.warnedBy) && now - before.at < CHECK_FRESH_MS;
            this.depths.set(id, { ...(kept ? before : { at: now }), failed: { at: now, times: (before?.failed?.times ?? 0) + 1 } });
            // (nothing new on the page: it said "not readable" before, or still shows the numbers it has)
            return !kept && !(before?.failed && !before.depth);
          },
        )
        .then((news) => {
          this.reading.delete(id);
          for (const tell of this.told.get(id) ?? []) tell();
          this.told.delete(id);
          if (news) this.notify();
          this.pump();
        });
    }
  }

  private notify(): void {
    if (this.notifyTimer) return;
    this.notifyTimer = setTimeout(
      () => {
        this.notifyTimer = undefined;
        // (the last drawing took longer than it looked when this was set)
        if (performance.now() < this.quietUntil) return this.notify();
        const from = performance.now();
        const drawn = () => {
          const now = performance.now();
          this.quietUntil = now + Math.min(NOTIFY_MOST_MS, DRAW_SHARE * (now - from));
        };
        this.version++;
        this.onChange();
        drawn();
        this.painted(drawn);
      },
      Math.max(NOTIFY_MS, Math.ceil(this.quietUntil - performance.now())),
    );
  }
}
