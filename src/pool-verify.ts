// Which pool of the app a pool address is, read from its chain alone. The sources that name pools (DexScreener,
// GeckoTerminal) say neither the DEX for sure nor the fee nor what a Uniswap V4 hook may do. So: a V3-style pool belongs
// to the DEX whose factory names it for its tokens and key; a V4 pool needs its key, which must hash to the pool's id, and
// a hook with no say in deposits and withdrawals that takes a bearable part of a swap. Used by the pool directory
// (scripts/pool-verzeichnis.ts) and by the app when it looks up the pools of one token (src/app/pool-lookup.ts).
import { Contract, ZeroAddress, getAddress, type Provider } from 'ethers';
import { contractSaysNo } from './apr.ts';
import { isNoAnswer } from './chain.ts';
import { type DexAdapter, dexAdapter, factoryOf, isV3Style } from './dex-adapter.ts';
import { DEX_IDS, FEE_POOL_KEY, type DexId, dexContracts, keyedByTickSpacing } from './dexes.ts';
import { algebraFeeShare, ramsesFeeShare, slotFeeShare } from './gauge-pools.ts';
import { FEE_TIER_DEXES } from './pool-check.ts';
import { bookStyle } from './pool-books.ts';
import { MAX_FEE } from './pools.ts';
import { type HookFee, MAX_HOOK_SWAP_COST_PIPS, type PoolKey, UniswapV4, hookLeavesLiquidityAlone, isUnwrappable, pairKey, poolIdOf } from './uniswap-v4.ts';

export interface VerifiedPool {
  chainId: string;
  /** Pool contract, or the pool id of a Uniswap V4 pool (small letters). */
  address: string;
  dex: DexId;
  /** Fee of a swap in millionths (Uniswap V4 with a hook: the part of the positions). */
  fee: number;
  /** The share of it the pool leaves its positions, where the chain names it. */
  share?: number;
  tickSpacing?: number;
  /** The DEX's fee pool beside the pair's default one (KittenSwap, Thena). */
  feePool?: boolean;
  /** Token addresses in the pool's order (small letters; Uniswap V4: 0x0 for the native coin). */
  tokens: [string, string];
  /** The hook of a Uniswap V4 pool and what it takes. */
  hook?: HookFee;
  /** The key of a Uniswap V4 pool its position manager does not know. */
  key?: PoolKey;
}

/** Why the bot cannot manage a pool; `stumm`: the chain did not answer, nothing is known. */
export type Refusal =
  | 'stumm'
  | 'anderer DEX'
  | 'andere Bauart'
  | 'V2'
  | 'V4 nicht auf der Chain'
  | 'Schlüssel unbekannt'
  | 'Hook redet mit'
  | 'Hook nicht messbar'
  | 'Hook zu teuer'
  | 'Gebühr zu hoch'
  // (on Solana, scripts/solana-verzeichnis.ts)
  | 'Token mit Abzug'
  | 'keine Range';
export type Verdict = { pool: VerifiedPool; refused?: undefined } | { pool?: undefined; refused: Refusal; detail?: string };

const [HOUR, DAY] = [3_600_000, 86_400_000];
/** How long a refusal counts: what a pool is does not change, what a hook takes does. */
const REFUSED_FOR: Record<Refusal, number> = {
  stumm: 0,
  'anderer DEX': 30 * DAY,
  'andere Bauart': 90 * DAY,
  V2: 90 * DAY,
  'V4 nicht auf der Chain': 30 * DAY,
  'Schlüssel unbekannt': DAY,
  'Hook redet mit': 90 * DAY,
  'Hook nicht messbar': DAY,
  'Hook zu teuer': DAY,
  'Gebühr zu hoch': DAY,
  'Token mit Abzug': DAY,
  'keine Range': 90 * DAY,
};
/** What a pool leaves its positions, and a fee that changes, is read again after this time (a hook's every time). */
const VERIFIED_FOR = 3 * DAY;
/** A refusal said once is asked for again after this time: a node in trouble can say anything. */
const ONCE_FOR = 2 * HOUR;
/** Refusals the chain itself proved (the hook is in a key that hashes to the pool's id, the pair told its reserves). */
const PROVEN: ReadonlySet<Refusal> = new Set<Refusal>(['Hook redet mit', 'V2', 'V4 nicht auf der Chain']);
/** What a pool is stays: one that was the DEX's is no other kind of contract later. */
const LASTING: ReadonlySet<Refusal> = new Set<Refusal>(['anderer DEX', 'andere Bauart', 'V2', 'V4 nicht auf der Chain', 'Schlüssel unbekannt', 'Hook redet mit']);

/** What is kept of a verdict from one run of the pool directory to the next. */
export interface KeptVerdict {
  at: number;
  pool?: VerifiedPool;
  refused?: Refusal;
  /** Two runs got the same refusal: it counts for as long as such a thing lasts. */
  twice?: true;
}

/** The verdict needs no new look at the chain. */
export function verdictCounts(known: KeptVerdict | undefined, now: number): boolean {
  if (!known) return false;
  const age = now - known.at;
  if (known.refused) return age < (known.twice || PROVEN.has(known.refused) ? REFUSED_FOR[known.refused] : Math.min(ONCE_FOR, REFUSED_FOR[known.refused]));
  return known.pool !== undefined && !known.pool.hook && age < VERIFIED_FOR;
}

/** What to keep of a new verdict; undefined: what was known stays as it is, and is asked for again. */
export function keptVerdict(known: KeptVerdict | undefined, verdict: Verdict, now: number): KeptVerdict | undefined {
  if (verdict.pool) return { at: now, pool: { ...known?.pool, ...verdict.pool } };
  if (known && verdict.refused === 'stumm') return undefined;
  if (known?.pool && LASTING.has(verdict.refused)) return undefined;
  return { at: now, refused: verdict.refused, ...(known?.refused === verdict.refused ? { twice: true as const } : {}) };
}

/** The DEXes the app has on a chain, each with its position manager: with them "another DEX" is said. */
export const dexesOn = (chainId: string): string =>
  DEX_IDS.flatMap((dex) => {
    const contracts = dexContracts(dex, chainId);
    return contracts ? [`${dex} ${contracts.positionManager.toLowerCase()}`] : [];
  })
    .sort()
    .join(', ');

/**
 * The verdicts of the last run without those that only said "another DEX" on a chain where the app has other DEXes since
 * (`was`: dexesOn of that run). On 31.12.2026 66 pools of CommunityV3 with 19.7 million $ were still left out on the word
 * of a run before the app knew that DEX: said twice, it would have counted for 30 days.
 */
export function lastVerdicts(checked: Readonly<Record<string, KeptVerdict>>, was: Readonly<Record<string, string>>): Record<string, KeptVerdict> {
  const same = new Map<string, boolean>();
  const isSame = (chainId: string) => same.get(chainId) ?? same.set(chainId, was[chainId] === dexesOn(chainId)).get(chainId)!;
  return Object.fromEntries(Object.entries(checked).filter(([key, { refused }]) => refused !== 'anderer DEX' || isSame(key.split(':')[0]!)));
}

const POOL_ID = /^0x[0-9a-f]{64}$/;
const ADDRESS = /^0x[0-9a-f]{40}$/;
const ABI = ['function factory() view returns (address)', 'function getReserves() view returns (uint112,uint112,uint32)'];
const [SLOT0, GLOBAL_STATE] = ['0x3850c7bd', '0xe76c01e4'];

/** What the pool leaves its positions of the swap fee, where its DEX tells (Uniswap V4: the fee of the key is theirs). */
async function shareOf(dex: DexId, pool: string, provider: Provider): Promise<number | undefined> {
  if (dex === 'uniswap-v4') return 1;
  const algebra = bookStyle(dex) !== 'v3';
  const read = algebra ? algebraFeeShare : dex === 'ramses-v3' ? ramsesFeeShare : FEE_TIER_DEXES.has(dex) ? slotFeeShare : undefined;
  return read && provider.call({ to: pool, data: algebra ? GLOBAL_STATE : SLOT0 }).then(read).catch(() => undefined);
}

/** The fees and tick spacings Uniswap V4 pools are made with, for guessing a key (it proves itself by its hash). */
const GUESSED_FEES = [100, 200, 300, 400, 500, 800, 1_000, 1_500, 2_000, 2_500, 3_000, 5_000, 10_000, 20_000, 25_000, 30_000, 50_000, 0x800000];
const GUESSED_SPACINGS = [1, 2, 3, 4, 5, 6, 8, 10, 16, 20, 25, 30, 40, 50, 60, 100, 200, 400, 500, 600, 1_000];

/** The key of a V4 pool of these tokens by trying the usual fees, tick spacings and these hooks. */
export function guessV4Key(poolId: string, tokens: readonly [string, string], hooks: readonly string[] = [ZeroAddress]): PoolKey | undefined {
  for (const hook of hooks) {
    for (const fee of GUESSED_FEES) {
      for (const spacing of GUESSED_SPACINGS) {
        const key = pairKey(tokens[0], tokens[1], fee, spacing, hook);
        if (poolIdOf(key) === poolId) return key;
      }
    }
  }
  return undefined;
}

export class PoolVerifier {
  private readonly factories = new Map<string, Promise<Map<string, DexId>>>();
  private readonly v4s = new Map<string, UniswapV4>();

  constructor(
    private readonly providerOf: (chainId: string) => Provider,
    /** Finds the key of a Uniswap V4 pool its position manager does not know; what it names is checked by its hash. */
    private readonly keyOf?: (chainId: string, poolId: string, tokens?: readonly [string, string], createdAt?: number) => Promise<PoolKey | undefined>,
  ) {}

  /** The factory of each V3-style DEX of the app on a chain. Throws where one did not answer (its pools would seem foreign). */
  factoriesOn(chainId: string): Promise<Map<string, DexId>> {
    let known = this.factories.get(chainId);
    if (!known) {
      const provider = this.providerOf(chainId);
      known = Promise.all(
        DEX_IDS.flatMap((dex) => {
          const contracts = dexContracts(dex, chainId);
          return contracts && isV3Style(dex) ? [factoryOf(dexAdapter(dex), contracts.positionManager, provider).then((factory) => [getAddress(factory), dex] as const)] : [];
        }),
      ).then((entries) => new Map(entries));
      known.catch(() => this.factories.delete(chainId));
      this.factories.set(chainId, known);
    }
    return known;
  }

  v4On(chainId: string): UniswapV4 | undefined {
    let v4 = this.v4s.get(chainId);
    const contracts = dexContracts('uniswap-v4', chainId);
    if (!v4 && contracts?.stateView) this.v4s.set(chainId, (v4 = new UniswapV4({ ...contracts, stateView: contracts.stateView }, this.providerOf(chainId))));
    return v4;
  }

  /** `tokens` and `createdAt` (ms): the pool's as the source names them (they help to find the key of a V4 pool). Never throws. */
  async verify(chainId: string, address: string, tokens?: readonly [string, string], createdAt?: number): Promise<Verdict> {
    const id = address.toLowerCase();
    try {
      if (POOL_ID.test(id)) return await this.verifyV4(chainId, id, tokens, createdAt);
      return ADDRESS.test(id) ? await this.verifyV3(chainId, id) : { refused: 'andere Bauart' };
    } catch (error) {
      return { refused: 'stumm', detail: error instanceof Error ? error.message.slice(0, 80) : String(error) };
    }
  }

  private async verifyV3(chainId: string, address: string): Promise<Verdict> {
    const provider = this.providerOf(chainId);
    const contract = new Contract(address, ABI, provider);
    let factory: string;
    try {
      factory = getAddress((await contract.factory!()) as string);
    } catch (error) {
      // "no such function": another kind of pool. Anything else is a node that did not answer
      if (contractSaysNo(error)) return { refused: 'andere Bauart' };
      throw error;
    }
    const dex = (await this.factoriesOn(chainId)).get(factory);
    if (!dex) {
      const v2 = await contract.getReserves!().then(() => true, (error: unknown) => {
        if (contractSaysNo(error)) return false;
        throw error;
      });
      return { refused: v2 ? 'V2' : 'anderer DEX', detail: factory };
    }
    const adapter = dexAdapter(dex);
    const pool = adapter.pool(address, provider);
    const [token0, token1, fee, spacing, share, key] = await Promise.all([
      pool.token0(),
      pool.token1(),
      pool.fee().then(Number),
      pool.tickSpacing().then(Number),
      shareOf(dex, address, provider),
      adapter.onePoolPerPair && !adapter.feePools ? 0 : adapter.poolKey(address, provider),
    ]);
    if (!(await this.named(adapter, factory, provider, token0, token1, Number(key), address))) return { refused: 'anderer DEX', detail: 'die Factory nennt einen anderen Pool' };
    if (!(fee <= MAX_FEE)) return { refused: 'Gebühr zu hoch', detail: String(fee) };
    return {
      pool: {
        chainId,
        address,
        dex,
        fee,
        ...(share !== undefined ? { share } : {}),
        ...(keyedByTickSpacing(dex) ? { tickSpacing: spacing } : {}),
        ...(adapter.feePools && Number(key) === FEE_POOL_KEY ? { feePool: true } : {}),
        tokens: [token0.toLowerCase(), token1.toLowerCase()],
      },
    };
  }

  /** The factory itself names the pool for its tokens and key: a contract that only says it is the factory's does not count. */
  private async named(adapter: DexAdapter, factory: string, provider: Provider, token0: string, token1: string, key: number, address: string): Promise<boolean> {
    if (key < 0) return false;
    const listed = await adapter.poolOf(new Contract(factory, adapter.factoryAbi, provider), token0, token1, key);
    return listed.toLowerCase() === address;
  }

  private async verifyV4(chainId: string, poolId: string, tokens?: readonly [string, string], createdAt?: number): Promise<Verdict> {
    const v4 = this.v4On(chainId);
    if (!v4) return { refused: 'V4 nicht auf der Chain' };
    let key: PoolKey;
    let found: PoolKey | undefined;
    try {
      key = await v4.poolKey(poolId);
    } catch (error) {
      if (!/unbekannt/.test(error instanceof Error ? error.message : '')) throw error;
      // (the pools of other DEXes built like Uniswap V4 have such ids too, as Calamari's on Ink)
      if (!(await v4.slot0(poolId)).sqrtPriceX96) return { refused: 'anderer DEX', detail: 'nicht bei Uniswap V4' };
      found = (tokens && guessV4Key(poolId, tokens)) ?? (await this.keyOf?.(chainId, poolId, tokens, createdAt));
      if (!found || poolIdOf(found) !== poolId) return { refused: 'Schlüssel unbekannt' };
      key = found;
      v4.rememberKey(key);
    }
    if (isUnwrappable(chainId, key)) return { refused: 'andere Bauart', detail: 'die eigene Münze der Chain' };
    if (!hookLeavesLiquidityAlone(key.hooks)) return { refused: 'Hook redet mit', detail: key.hooks };
    let hook: HookFee | undefined;
    try {
      hook = await v4.hookFee(key);
    } catch (error) {
      if (contractSaysNo(error) || /keine Liquidität/.test(String(error))) return { refused: 'Hook nicht messbar', detail: key.hooks };
      throw error;
    }
    if (hook && (hook.totalPips > MAX_HOOK_SWAP_COST_PIPS || hook.lpPips === 0)) return { refused: 'Hook zu teuer', detail: `${key.hooks} ${hook.totalPips}` };
    const fee = hook?.lpPips ?? key.fee;
    if (!(fee <= MAX_FEE)) return { refused: 'Gebühr zu hoch', detail: String(fee) };
    return {
      pool: {
        chainId,
        address: poolId,
        dex: 'uniswap-v4',
        fee,
        tickSpacing: key.tickSpacing,
        tokens: [key.currency0.toLowerCase(), key.currency1.toLowerCase()],
        ...(hook ? { hook } : {}),
        ...(found ? { key: found } : {}),
      },
    };
  }

  /** The pools of a pair in every V3-style DEX of the app on a chain, by their addresses. Throws where the node does not answer. */
  async poolsOfPair(chainId: string, tokenA: string, tokenB: string, only?: readonly DexId[]): Promise<string[]> {
    const provider = this.providerOf(chainId);
    const factories = await this.factoriesOn(chainId);
    const found = await Promise.all(
      [...factories].map(async ([address, dex]) => {
        if (only && !only.includes(dex)) return [];
        const adapter = dexAdapter(dex);
        const factory = new Contract(address, adapter.factoryAbi, provider);
        const keys = adapter.onePoolPerPair ? (adapter.feePools ? [0, FEE_POOL_KEY] : [0]) : await this.keysOf(chainId, dex, () => adapter.keys(factory));
        return Promise.all(
          keys.map((key) =>
            adapter.poolOf(factory, tokenA, tokenB, key).catch((error: unknown) => {
              if (isNoAnswer(error)) throw error; // (not the same as "no pool")
              return ZeroAddress;
            }),
          ),
        );
      }),
    );
    return found.flat().filter((pool) => pool !== ZeroAddress).map((pool) => pool.toLowerCase());
  }

  /** The pool of a pair and key at a DEX's factory; undefined: none. */
  async poolOf(chainId: string, dex: DexId, tokenA: string, tokenB: string, key: number): Promise<string | undefined> {
    const factory = [...(await this.factoriesOn(chainId))].find(([, id]) => id === dex)?.[0];
    if (!factory) return undefined;
    const adapter = dexAdapter(dex);
    const pool = await adapter.poolOf(new Contract(factory, adapter.factoryAbi, this.providerOf(chainId)), tokenA, tokenB, key);
    return pool === ZeroAddress ? undefined : pool.toLowerCase();
  }

  private readonly keys = new Map<string, Promise<number[]>>();
  private keysOf(chainId: string, dex: DexId, read: () => Promise<number[]>): Promise<number[]> {
    const at = `${chainId}:${dex}`;
    let known = this.keys.get(at);
    if (!known) {
      known = read();
      known.catch(() => this.keys.delete(at));
      this.keys.set(at, known);
    }
    return known;
  }
}
