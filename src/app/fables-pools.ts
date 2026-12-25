// The fees of Fables' pools for the pool finder (src/fables-fees.ts), read after the other sources and kept for half an
// hour, also between starts of the app.
import { savedEntries } from '../saved.ts';
import type { Provider } from 'ethers';
import { dexContracts } from '../dexes.ts';
import { FABLES_CHAIN_ID, type FablesPool } from '../fables.ts';
import { type FablesFees, readFablesFees } from '../fables-fees.ts';
import type { AppPlatform } from './device.ts';

const STORAGE_KEY = 'fablesFees';
const MAX_AGE_MS = 30 * 60_000;
const TIMEOUT_MS = 30_000;

export class FablesPools {
  private kept: FablesFees[] = [];
  private readAt?: number;
  private running?: Promise<void>;
  private readonly listeners: (() => void)[] = [];

  constructor(
    private readonly platform: AppPlatform,
    /** A provider of Robinhood Chain; undefined where the app has none (tests). */
    private readonly connect: () => Provider | undefined,
    private readonly registry: (provider: Provider) => Promise<readonly FablesPool[]>,
    private readonly weth?: string,
  ) {
    try {
      const saved = JSON.parse(platform.storage.get(STORAGE_KEY) ?? 'null') as { readAt: number; fees: FablesFees[] } | null;
      if (saved && typeof saved.readAt === 'number' && Array.isArray(saved.fees)) {
        this.readAt = saved.readAt;
        this.kept = savedEntries<FablesFees>(saved.fees, { poolId: 'string', tokens: 'list', symbols: 'list', tvlUsd: 'number', volumeUsd1d: 'number', feesUsd1d: 'number' });
      }
    } catch {
      // read again at the next refresh
    }
  }

  onLoaded(listener: () => void): void {
    this.listeners.push(listener);
  }

  fees(): readonly FablesFees[] {
    return this.kept;
  }

  /** Reads them unless they are fresh; a failed reading keeps the last ones. */
  refresh(): Promise<void> {
    if (this.running) return this.running;
    if (this.readAt !== undefined && Date.now() - this.readAt < MAX_AGE_MS) return Promise.resolve();
    this.running = this.read()
      .catch(() => undefined)
      .finally(() => {
        this.running = undefined;
      });
    return this.running;
  }

  private async read(): Promise<void> {
    const request = this.platform.request;
    const contracts = dexContracts('fables', FABLES_CHAIN_ID) ?? dexContracts('uniswap-v4', FABLES_CHAIN_ID);
    const provider = request && contracts?.poolManager && contracts.stateView ? this.connect() : undefined;
    if (!request || !provider || !contracts?.poolManager || !contracts.stateView) return;
    try {
      const fees = await readFablesFees(
        provider,
        await this.registry(provider),
        { poolManager: contracts.poolManager, stateView: contracts.stateView, weth: this.weth },
        async (url) => {
          const response = await this.platform.request!({ method: 'GET', url }, TIMEOUT_MS);
          if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
          return JSON.parse(response.body) as unknown;
        },
      );
      if (!fees.length) return;
      this.kept = fees;
      this.readAt = Date.now();
      this.platform.storage.set(STORAGE_KEY, JSON.stringify({ readAt: this.readAt, fees }));
      for (const listener of this.listeners) listener();
    } finally {
      provider.destroy();
    }
  }
}
