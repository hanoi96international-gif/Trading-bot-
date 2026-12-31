// The pools of the app's DEXes by pair, for the offers of a swap: which DEX of the chain has a pool of the pair, by which key
// (fee tier, tick spacing, deployer), and does it hold anything. An offer asks for up to ten pairs at a dozen DEXes, several
// hundred questions with the same answer a minute later: kept for a while, so another amount costs only the quotes.
import { Contract, type Provider, ZeroAddress, getAddress } from 'ethers';
import { isNoAnswer } from '../chain.ts';
import { dexAdapter, factoryOf, isV3Style } from '../dex-adapter.ts';
import { BOT_DEX_IDS, type DexId } from '../dexes.ts';

/** A pair's pools are read anew after this: a new one, or one that was empty, is there a few minutes later. */
const PAIR_MS = 5 * 60_000;
/** Which factory a DEX has and which keys its pools have: a new fee tier is rare. */
const FACTORY_MS = 60 * 60_000;
/** Pairs kept, the oldest go first. */
const MOST_PAIRS = 200;

export interface PoolOfPair {
  dex: DexId;
  pool: string;
  key: number;
}

interface FactoryOfDex {
  factory: Contract;
  keys: number[];
}

export class PoolMap {
  private readonly factories = new Map<DexId, { until: number; found: Promise<FactoryOfDex | undefined> }>();
  private readonly pairs = new Map<string, { until: number; pools: Promise<{ pools: PoolOfPair[]; missed: unknown[] }> }>();

  constructor(
    private readonly provider: Provider,
    /** Position manager of a DEX on this chain ('': the DEX is not there). */
    private readonly managerOf: (dex: DexId) => string,
    /** Asks once more after a moment where nobody answered. */
    private readonly twice: <T>(read: () => Promise<T>) => Promise<T>,
    private readonly now: () => number = Date.now,
  ) {}

  /** The pools of a pair that hold something; `missed`: what nobody answered (then nothing is kept). */
  async poolsOf(tokenA: string, tokenB: string): Promise<{ pools: PoolOfPair[]; missed: unknown[] }> {
    const id = [tokenA, tokenB].map((token) => token.toLowerCase()).sort().join('|');
    const known = this.pairs.get(id);
    if (known && known.until > this.now()) return known.pools;
    const entry = { until: this.now() + PAIR_MS, pools: this.read(getAddress(tokenA), getAddress(tokenB)) };
    this.pairs.delete(id);
    this.pairs.set(id, entry);
    for (const oldest of this.pairs.keys()) {
      if (this.pairs.size <= MOST_PAIRS) break;
      this.pairs.delete(oldest);
    }
    // a pair without any pool is asked for every time: it may be a token of today
    const { pools, missed } = await entry.pools;
    if ((missed.length || !pools.length) && this.pairs.get(id) === entry) this.pairs.delete(id);
    return { pools, missed };
  }

  private async read(tokenA: string, tokenB: string): Promise<{ pools: PoolOfPair[]; missed: unknown[] }> {
    const missed: unknown[] = [];
    const found = await Promise.all(
      BOT_DEX_IDS.filter((dex) => isV3Style(dex) && this.managerOf(dex)).map(async (dex) => {
        const adapter = dexAdapter(dex);
        const at = await this.factory(dex, missed);
        return Promise.all(
          (at?.keys ?? []).map(async (key): Promise<PoolOfPair | undefined> => {
            try {
              return await this.twice(async () => {
                const pool = await adapter.poolOf(at!.factory, tokenA, tokenB, key);
                if (pool === ZeroAddress || (await adapter.pool(pool, this.provider).liquidity()) === 0n) return undefined;
                return { dex, pool, key };
              });
            } catch (error) {
              if (isNoAnswer(error)) missed.push(error);
              return undefined;
            }
          }),
        );
      }),
    );
    return { pools: found.flat().filter((pool) => pool !== undefined), missed };
  }

  /** Undefined: the DEX is not on this chain (a test chain has only some), or nobody answered (told in `missed`, asked again next time). */
  private async factory(dex: DexId, missed: unknown[]): Promise<FactoryOfDex | undefined> {
    let entry = this.factories.get(dex);
    if (!entry || entry.until <= this.now()) {
      entry = { until: this.now() + FACTORY_MS, found: this.readFactory(dex) };
      this.factories.set(dex, entry);
    }
    try {
      return await entry.found;
    } catch (error) {
      if (isNoAnswer(error)) {
        missed.push(error);
        entry.until = 0;
      } else entry.until = Math.min(entry.until, this.now() + PAIR_MS);
      return undefined;
    }
  }

  private readFactory(dex: DexId): Promise<FactoryOfDex> {
    const adapter = dexAdapter(dex);
    return this.twice(async () => {
      const factory = new Contract(await factoryOf(adapter, this.managerOf(dex), this.provider), adapter.factoryAbi, this.provider);
      return { factory, keys: await adapter.keys(factory) };
    });
  }
}
