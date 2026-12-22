// The finder's APR by range for pools without a gauge read from the chain (Uniswap, SushiSwap, PancakeSwap without
// farm, QuickSwap, Camelot, Pharaoh, Blackhole, Thena, Ramses …): for the cards on screen it reads in the background the
// pool's price, tick spacing and the liquidity at the price (src/app/trader.ts poolDepth) and keeps them a while; the
// table itself comes from src/gauge-pools.ts poolDepthGauge with the pool's numbers of the moment. Orca's and Raydium's
// pools on Solana the same way (their ticks are Uniswap's), Meteora's pairs by their bins (binDepthGauge).
import { type BinDepth, type PlainRewards, type PoolDepth, binDepthGauge, poolDepthGauge } from '../gauge-pools.ts';
import { dexInfo } from '../dexes.ts';
import { type FinderPool, type GaugeAprs, isEmptied } from '../pools.ts';

/** How long a pool's liquidity counts as read (a failure too: no new attempt before). */
export const DEPTH_FRESH_MS = 10 * 60_000;
/** How long a pool found to be emptied ranks last: after that it takes its place again and is read anew once shown. */
export const EMPTIED_FRESH_MS = 30 * 60_000;
/** Pools read at the same time (their calls go out together through Multicall3). */
const PARALLEL = 4;
/** Results of a few reads go to the screen together. */
const NOTIFY_MS = 400;

export type DepthRead = (pool: FinderPool) => Promise<PoolDepth | BinDepth>;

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

export class RangeReader {
  /** Goes up with every result (part of the page's signature). */
  version = 0;
  private readonly depths = new Map<string, { at: number; depth?: PoolDepth | BinDepth }>();
  private readonly waiting = new Map<string, FinderPool>();
  private readonly reading = new Set<string>();
  private notifyTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly read: DepthRead,
    private readonly onChange: () => void,
    private readonly now: () => number = Date.now,
  ) {}

  /** The table of a pool once its liquidity is read (with the pool's numbers of now), for the finder's widths or others. */
  gauge(pool: FinderPool, widths?: readonly number[]): GaugeAprs | undefined {
    const depth = this.depths.get(pool.id)?.depth;
    if (!depth) return undefined;
    return 'binStep' in depth ? binDepthGauge(depth, pool, plainRewards(pool), widths) : poolDepthGauge(depth, pool, plainRewards(pool), widths);
  }

  /** The pools among `pools` that a reading of the last half hour found emptied since their source counted them. */
  emptied(pools: readonly FinderPool[]): ReadonlySet<string> {
    const ids = new Set<string>();
    if (!this.depths.size) return ids;
    const since = this.now() - EMPTIED_FRESH_MS;
    for (const pool of pools) {
      const known = this.depths.get(pool.id);
      if (known?.depth && known.at > since && isEmptied(this.gauge(pool)?.drained)) ids.add(pool.id);
    }
    return ids;
  }

  /** The pool's liquidity is being read or waits for its turn. */
  pending(pool: FinderPool): boolean {
    return this.reading.has(pool.id) || this.waiting.has(pool.id);
  }

  /** Reads the pools shown that are not read yet (or not for a while); the first ones first. */
  want(pools: readonly FinderPool[]): void {
    const now = this.now();
    for (const pool of pools) {
      if (!depthReadable(pool) || this.reading.has(pool.id) || this.waiting.has(pool.id)) continue;
      const known = this.depths.get(pool.id);
      if (known && now - known.at < DEPTH_FRESH_MS) continue;
      this.waiting.set(pool.id, pool);
    }
    this.pump();
  }

  /** Resolves once nothing is read or waiting (tests). */
  async settled(): Promise<void> {
    while (this.reading.size || this.waiting.size) await new Promise((resolve) => setTimeout(resolve, 5));
  }

  private pump(): void {
    while (this.reading.size < PARALLEL && this.waiting.size) {
      const [id, pool] = this.waiting.entries().next().value as [string, FinderPool];
      this.waiting.delete(id);
      this.reading.add(id);
      void this.read(pool)
        .then(
          (depth) => this.depths.set(id, { at: this.now(), depth }),
          () => this.depths.set(id, { at: this.now() }),
        )
        .finally(() => {
          this.reading.delete(id);
          this.version++;
          this.notify();
          this.pump();
        });
    }
  }

  private notify(): void {
    if (this.notifyTimer) return;
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = undefined;
      this.onChange();
    }, NOTIFY_MS);
  }
}
