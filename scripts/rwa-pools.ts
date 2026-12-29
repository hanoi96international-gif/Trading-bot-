// For scripts/rwa-katalog.mjs: which DEX pools of the catalog's tokens the bot can manage. DexScreener names every
// pool of a token with its DEX ("uniswap", labels "v3"/"v4"), but not its fee tier and not whether a Uniswap V4 pool
// has a hook. Each pool is therefore checked on its chain: a V3-style pool belongs to a DEX of the app when its
// factory() is that DEX's factory (whatever DexScreener calls it), a V4 pool when the app's PositionManager knows its
// key (poolKeys) and its hook has no say in deposits and withdrawals; what such a hook takes of a swap is measured. The
// fee read there makes the pool finder's APR (volume × fee / liquidity) from DexScreener's live numbers in the app
// (src/rwa.ts, RWA_POOLS).
import { Contract, JsonRpcProvider, Network, getAddress, isError, type Provider } from 'ethers';
import { contractSaysNo } from '../src/apr.ts';
import { isNoAnswer } from '../src/chain.ts';
import { DEX_IDS, type DexId, dexContracts, keyedByTickSpacing } from '../src/dexes.ts';
import { dexAdapter, factoryOf, isV3Style } from '../src/dex-adapter.ts';
import { type HookFee, MAX_HOOK_SWAP_COST_PIPS, UniswapV4, hookLeavesLiquidityAlone } from '../src/uniswap-v4.ts';

/** A pool of DexScreener's answer (token-pairs). */
export interface ScreenedPair {
  chainId: string;
  address: string;
  dexId: string;
  labels: string[];
  liquidityUsd: number;
}

/** A pool the bot can manage, as the catalog keeps it. */
export interface CheckedPool {
  chainId: string;
  /** Pool contract, or the pool id of a Uniswap V4 pool (small letters). */
  address: string;
  dex: DexId;
  /** Fee of a swap for the liquidity providers in millionths, read when the catalog was made. */
  fee: number;
  /** Tick spacing where the DEX keys its pools by it (Aero, up., Pharaoh, Ramses, Blackhole). */
  tickSpacing?: number;
  /** Token addresses in the pool's order (small letters; Uniswap V4: 0x0 for the native coin). */
  tokens: [string, string];
  /** Uniswap V4 with a hook: what a swap costs (`fee` is the part of the positions). */
  hook?: HookFee;
}

const POOL_ABI = [
  'function factory() view returns (address)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
];

const providers = new Map<string, Provider>();
function providerOf(chainId: string, rpcs: Record<string, string>): Provider | undefined {
  const url = rpcs[chainId];
  if (!url) return undefined;
  let provider = providers.get(chainId);
  if (!provider) {
    provider = new JsonRpcProvider(url, Network.from(Number(chainId)), { staticNetwork: true, batchMaxCount: 20 });
    providers.set(chainId, provider);
  }
  return provider;
}

/** The chain's own word (no such function, a pool nobody knows), not that of a node that is busy: ethers calls both CALL_EXCEPTION. */
const isAnswer = (error: unknown): boolean => contractSaysNo(error) || (!isError(error, 'CALL_EXCEPTION') && /unbekannt|could not decode/i.test(error instanceof Error ? error.message : ''));

async function retry<T>(read: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (attempt >= 3 || isAnswer(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
    }
  }
}

/** The factory of each V3-style DEX of the app on a chain (by its position manager). */
const factories = new Map<string, Promise<Map<string, DexId>>>();
function factoriesOn(chainId: string, provider: Provider): Promise<Map<string, DexId>> {
  let known = factories.get(chainId);
  if (!known) {
    known = (async () => {
      const out = new Map<string, DexId>();
      for (const dex of DEX_IDS) {
        const contracts = dexContracts(dex, chainId);
        if (!contracts || !isV3Style(dex)) continue;
        try {
          out.set(await retry(() => factoryOf(dexAdapter(dex), contracts.positionManager, provider)), dex);
        } catch (error) {
          console.error(`Factory von ${dex} auf ${chainId}: ${(error as Error).message}`);
        }
      }
      return out;
    })();
    factories.set(chainId, known);
  }
  return known;
}

async function checkV3(pair: ScreenedPair, provider: Provider): Promise<CheckedPool | undefined> {
  const pool = new Contract(pair.address, POOL_ABI, provider);
  let factory: string;
  try {
    factory = getAddress(await retry(() => pool.factory() as Promise<string>));
  } catch (error) {
    // (no answer at all is told below, and asked for again in the next run)
    if (!isAnswer(error)) throw error;
    return undefined;
  }
  const dex = (await factoriesOn(pair.chainId, provider)).get(factory);
  if (!dex) return undefined;
  const adapter = dexAdapter(dex);
  const contract = adapter.pool(pair.address, provider);
  const [token0, token1, fee, key] = await Promise.all([
    retry(() => contract.token0()),
    retry(() => contract.token1()),
    retry(() => contract.fee()),
    retry(() => adapter.poolKey(pair.address, provider)),
  ]);
  const keyed = keyedByTickSpacing(dex);
  return {
    chainId: pair.chainId,
    address: pair.address.toLowerCase(),
    dex,
    fee: Number(fee),
    ...(keyed ? { tickSpacing: Number(key) } : {}),
    tokens: [token0.toLowerCase(), token1.toLowerCase()],
  };
}

const v4s = new Map<string, UniswapV4>();
async function checkV4(pair: ScreenedPair, provider: Provider): Promise<CheckedPool | undefined> {
  const contracts = dexContracts('uniswap-v4', pair.chainId);
  if (!contracts?.stateView) return undefined;
  let v4 = v4s.get(pair.chainId);
  if (!v4) {
    v4 = new UniswapV4(contracts as ConstructorParameters<typeof UniswapV4>[0], provider);
    v4s.set(pair.chainId, v4);
  }
  const id = pair.address.toLowerCase();
  let key;
  try {
    key = await retry(() => v4!.poolKey(id));
  } catch (error) {
    if (!isAnswer(error)) throw error;
    // no position of the app's PositionManager in this pool yet: its key (and hook) is not known
    return undefined;
  }
  if (!hookLeavesLiquidityAlone(key.hooks)) return undefined;
  let hook: HookFee | undefined;
  try {
    hook = await retry(async () => v4!.hookFee(key));
  } catch (error) {
    if (isNoAnswer(error)) throw error;
    // a hook whose cost cannot be measured (it refuses the quote, or nothing is in range)
    return undefined;
  }
  // too dear, or the hook keeps everything and the positions earn nothing
  if (hook && (hook.totalPips > MAX_HOOK_SWAP_COST_PIPS || hook.lpPips === 0)) return undefined;
  return {
    chainId: pair.chainId,
    address: id,
    dex: 'uniswap-v4',
    fee: hook?.lpPips ?? key.fee,
    ...(hook ? { hook } : {}),
    tokens: [key.currency0.toLowerCase(), key.currency1.toLowerCase()],
  };
}

/**
 * The pools of `pairs` the bot can manage (pools on chains without an RPC in `rpcs` are skipped), each checked once;
 * `cached(name, read)` keeps the answers of earlier runs.
 */
export async function checkPools(
  pairs: readonly ScreenedPair[],
  rpcs: Record<string, string>,
  cached: (name: string, read: () => Promise<CheckedPool | null>) => Promise<CheckedPool | null>,
): Promise<CheckedPool[]> {
  const out: CheckedPool[] = [];
  const seen = new Set<string>();
  for (const pair of pairs) {
    const id = `${pair.chainId}:${pair.address.toLowerCase()}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const provider = providerOf(pair.chainId, rpcs);
    if (!provider) continue;
    const v4 = /^0x[0-9a-fA-F]{64}$/.test(pair.address);
    if (!v4 && !/^0x[0-9a-fA-F]{40}$/.test(pair.address)) continue;
    try {
      const checked = await cached(`pool-${pair.chainId}-${pair.address.toLowerCase()}.json`, async () =>
        (await (v4 ? checkV4(pair, provider) : checkV3(pair, provider))) ?? null,
      );
      if (checked) out.push(checked);
    } catch (error) {
      console.error(`Pool ${id}: ${(error as Error).message}`);
    }
  }
  return out;
}
