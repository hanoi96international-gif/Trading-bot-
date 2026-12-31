// The key of a Uniswap V4 pool (fee, tick spacing, hook) its position manager does not know, because somebody else put the
// money in (a launch pad's own hook): KyberSwap's details of the pool name it on the chains whose V4 pools it has, else the
// log of its creation does (src/pool-birth.ts). Each pool is looked up once; its key then counts for the whole app.
import { GECKO_API } from '../gecko-networks.ts';
import { keyAtBirth } from '../pool-birth.ts';
import { geckoPoolsPath, readGeckoPools } from '../pool-factories.ts';
import { kyberPoolUrl, parseKyberV4Key } from '../pool-sources.ts';
import { knownWeth } from '../prices.ts';
import { type PoolKey, type UniswapV4, keyOfParts, listV4Keys } from '../uniswap-v4.ts';
import type { Requester } from './aggregator.ts';

/** The chains whose Uniswap V4 pools KyberSwap has (31.12.2026): elsewhere its answer only costs a second. */
const KYBER_V4: ReadonlySet<string> = new Set(['1', '56', '4663', '8453', '42161']);
const TIMEOUT_MS = 10_000;
/** A pool whose key nobody names is looked up again after this long, where somebody did not answer after the shorter time. */
const AGAIN_MS = 10 * 60_000;
const SILENT_MS = 60_000;

export class V4Keys {
  private readonly asked = new Map<string, { until: number; key: Promise<PoolKey | undefined> }>();

  constructor(
    private readonly request: Requester | undefined,
    private readonly v4On: (chainId: string) => UniswapV4 | undefined,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * The key of a pool, proven by its id; undefined where nobody names it. `tokens` and `createdAt` (ms) as a source of the
   * pool has them, small letters in `poolId`. Never throws.
   */
  of(chainId: string, poolId: string, tokens?: readonly [string, string], createdAt?: number): Promise<PoolKey | undefined> {
    const at = `${chainId}:${poolId}`;
    const known = this.asked.get(at);
    if (known && this.now() < known.until) return known.key;
    const entry = { until: Infinity, key: Promise.resolve<PoolKey | undefined>(undefined) };
    entry.key = this.find(chainId, poolId, tokens, createdAt).then(
      (key) => {
        entry.until = key ? Infinity : this.now() + AGAIN_MS;
        return key;
      },
      () => {
        entry.until = this.now() + SILENT_MS;
        return undefined;
      },
    );
    this.asked.set(at, entry);
    return entry.key;
  }

  private async find(chainId: string, poolId: string, tokens?: readonly [string, string], createdAt?: number): Promise<PoolKey | undefined> {
    const v4 = this.v4On(chainId);
    // (other DEXes built like Uniswap V4 have such ids too, as Calamari on Ink: 8 of 22 pools without a key there)
    if (!v4 || !(await v4.slot0(poolId)).sqrtPriceX96) return undefined;
    const key = (tokens && (await this.fromKyber(chainId, poolId, tokens).catch(() => undefined))) ?? (await this.fromChain(v4, chainId, poolId, createdAt));
    if (key) listV4Keys([[poolId, { tokens: [key.currency0, key.currency1], fee: key.fee, tickSpacing: key.tickSpacing, hooks: key.hooks }]]);
    return key;
  }

  private async fromKyber(chainId: string, poolId: string, tokens: readonly [string, string]): Promise<PoolKey | undefined> {
    if (!this.request || !KYBER_V4.has(chainId)) return undefined;
    const answer = await this.request({ method: 'GET', url: kyberPoolUrl(chainId, poolId), headers: { accept: 'application/json' } }, TIMEOUT_MS);
    const parts = answer.status === 200 ? parseKyberV4Key(JSON.parse(answer.body)) : undefined;
    return parts && keyOfParts(poolId, tokens, parts, knownWeth(chainId));
  }

  private async fromChain(v4: UniswapV4, chainId: string, poolId: string, createdAt?: number): Promise<PoolKey | undefined> {
    const born = createdAt ?? (await this.bornAt(chainId, poolId));
    return born ? keyAtBirth(v4.provider, chainId, await v4.poolManager(), poolId, born) : undefined;
  }

  /** When the pool was created, from GeckoTerminal; undefined where it does not know the pool. */
  private async bornAt(chainId: string, poolId: string): Promise<number | undefined> {
    const path = geckoPoolsPath(chainId, [poolId]);
    if (!path || !this.request) return undefined;
    const answer = await this.request({ method: 'GET', url: `${GECKO_API}${path}` }, TIMEOUT_MS);
    if (answer.status !== 200) throw new Error(`GeckoTerminal antwortet mit HTTP ${answer.status}`);
    return readGeckoPools(chainId, JSON.parse(answer.body)).get(poolId)?.createdAt;
  }
}
