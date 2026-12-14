// The pool finder of the app: reads DefiLlama's yields list (through the Java side) at every start of the app and
// on the button "Aktualisieren". The whole filtered list stays in memory for the search; the best pools of each
// group are kept for the next start.
import { type FinderPool, type YieldPool, finderPools, keepBest } from '../pools.ts';
import { type FinderVault, finderVaults, keepBestVaults } from '../vaults.ts';
import type { AppPlatform } from './device.ts';

/** Version 1.4 keeps other fields than 1.3 ("poolfinder"), whose saved list is not read any more. */
const STORAGE_KEY = 'poolfinder2';
/** The pools marked with a star (kept with their last data, so they show even when they drop out of the list). */
const FAVORITES_KEY = 'poolFavorites';
const MAX_FAVORITES = 100;
const OLD_STORAGE_KEY = 'poolfinder';
/** The list is several megabytes: on a slow mobile connection it takes a while. */
const TIMEOUT_MS = 90_000;
/** Pools kept per category and sort order between starts. */
const KEPT_PER_CATEGORY = 100;

export interface PoolFinderState {
  pools: readonly FinderPool[];
  /** Vaults and lending markets of one token (the vault finder). */
  vaults: readonly FinderVault[];
  /** Time of the data shown (ms). */
  updatedAt?: number;
  /** Liquidity pools in the list that were looked at. */
  checked?: number;
  loading: boolean;
  error?: string;
  /** False in an app whose Java side cannot read the list yet. */
  supported: boolean;
}

interface Saved {
  updatedAt: number;
  checked: number;
  pools: FinderPool[];
  /** Since 1.9.0. */
  vaults?: FinderVault[];
}

export class PoolFinder {
  private pools: FinderPool[] = [];
  private vaults: FinderVault[] = [];
  private updatedAt?: number;
  private checked?: number;
  private running?: Promise<void>;
  private error?: string;
  private favoritePools = new Map<string, FinderPool>();

  constructor(
    private readonly platform: AppPlatform,
    private readonly onChange: () => void,
  ) {
    try {
      if (platform.storage.get(OLD_STORAGE_KEY) !== undefined) platform.storage.remove(OLD_STORAGE_KEY);
    } catch {
      // the old list only takes room
    }
    try {
      const text = platform.storage.get(STORAGE_KEY);
      if (text) {
        const saved = JSON.parse(text) as Saved;
        if (Array.isArray(saved.pools)) {
          this.pools = saved.pools;
          this.vaults = Array.isArray(saved.vaults) ? saved.vaults : [];
          this.updatedAt = saved.updatedAt;
          this.checked = saved.checked;
        }
      }
    } catch {
      // nothing usable saved: the next refresh reads it again
    }
    try {
      const list = JSON.parse(platform.storage.get(FAVORITES_KEY) ?? '[]') as FinderPool[];
      if (Array.isArray(list)) for (const pool of list) if (pool && typeof pool.id === 'string') this.favoritePools.set(pool.id, pool);
    } catch {
      // no favourites
    }
  }

  /** Ids of the pools with a star. */
  favorites(): ReadonlySet<string> {
    return new Set(this.favoritePools.keys());
  }

  isFavorite(id: string): boolean {
    return this.favoritePools.has(id);
  }

  /** Star on or off; true if the pool is a favourite now. */
  toggleFavorite(pool: FinderPool): boolean {
    const on = !this.favoritePools.has(pool.id);
    if (on) {
      if (this.favoritePools.size >= MAX_FAVORITES) return false;
      this.favoritePools.set(pool.id, pool);
    } else {
      this.favoritePools.delete(pool.id);
    }
    this.saveFavorites();
    this.onChange();
    return on;
  }

  private saveFavorites(): void {
    try {
      this.platform.storage.set(FAVORITES_KEY, JSON.stringify([...this.favoritePools.values()]));
    } catch {
      // kept for this run of the app
    }
  }

  /** The list with the favourites that are not in it (any more) at their last known data. */
  private withFavorites(pools: readonly FinderPool[]): readonly FinderPool[] {
    if (!this.favoritePools.size) return pools;
    const ids = new Set(pools.map((pool) => pool.id));
    const missing = [...this.favoritePools.values()].filter((pool) => !ids.has(pool.id));
    return missing.length ? [...pools, ...missing] : pools;
  }

  state(): PoolFinderState {
    return {
      pools: this.withFavorites(this.pools),
      vaults: this.vaults,
      updatedAt: this.updatedAt,
      checked: this.checked,
      loading: this.running !== undefined,
      error: this.error,
      supported: this.platform.yieldPools !== undefined,
    };
  }

  /** Reads the list again unless the data is younger than `maxAgeMs`. */
  refreshIfOlder(maxAgeMs: number): void {
    if (this.updatedAt !== undefined && Date.now() - this.updatedAt < maxAgeMs) return;
    void this.refresh();
  }

  /** Reads the list now; a second call while it runs waits for the same reading. */
  refresh(): Promise<void> {
    if (this.running) return this.running;
    const load = this.platform.yieldPools;
    if (!load) {
      this.error = 'Diese App-Version kann die Pool-Liste noch nicht laden. Bitte die App aktualisieren.';
      this.onChange();
      return Promise.resolve();
    }
    this.running = (async () => {
      try {
        const response = await load(TIMEOUT_MS);
        if (response.status !== 200) throw new Error(`DefiLlama antwortet mit HTTP ${response.status}.`);
        const list = JSON.parse(response.body) as YieldPool[];
        if (!Array.isArray(list)) throw new Error('Unerwartete Antwort von DefiLlama.');
        const all = finderPools(list);
        this.pools = all;
        this.vaults = finderVaults(list);
        // the stars keep the newest data of their pools
        let changed = false;
        for (const pool of all) {
          if (this.favoritePools.has(pool.id)) {
            this.favoritePools.set(pool.id, pool);
            changed = true;
          }
        }
        if (changed) this.saveFavorites();
        this.checked = list.length;
        this.updatedAt = Date.now();
        this.error = undefined;
        const saved: Saved = {
          updatedAt: this.updatedAt,
          checked: this.checked,
          pools: keepBest(all, KEPT_PER_CATEGORY),
          vaults: keepBestVaults(this.vaults),
        };
        try {
          this.platform.storage.set(STORAGE_KEY, JSON.stringify(saved));
        } catch {
          // shown now, read again at the next start
        }
      } catch (error) {
        this.error = `Pool-Liste nicht geladen: ${error instanceof Error ? error.message : String(error)}`;
      } finally {
        this.running = undefined;
        this.onChange();
      }
    })();
    this.onChange();
    return this.running;
  }
}
