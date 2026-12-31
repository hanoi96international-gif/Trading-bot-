// The pool finder's list exactly as the app builds it (its own classes, wired as in src/app/main.ts), read live without
// a phone: all sources, all chains. Only the market's word on a token's price is left out: DexScreener's limit is for the
// pools of the directory (notes/apr-pruefung/kurse.ts asks it). For the pool directory (scripts/pool-verzeichnis.ts) and the checks in
// notes/apr-pruefung and notes/pool-suche. Reads only.
import { ChainPools, gaugeTargets } from '../src/app/chain-pools.ts';
import { DexPages } from '../src/app/dex-pages.ts';
import { FablesPools } from '../src/app/fables-pools.ts';
import { PoolFinder, type PoolFinderState } from '../src/app/pool-finder.ts';
import type { PoolListing } from '../src/app/pool-listing.ts';
import { RwaMarket } from '../src/app/rwa-market.ts';
import { DEFAULT_CONTRACTS, defaultSettings, knownChainIds, rpcFallbacksOf, rpcUrlOf } from '../src/app/settings.ts';
import { WalletHome, pastNodes } from '../src/app/wallet-home.ts';
import { knownWeth } from '../src/prices.ts';
import { dexContracts } from '../src/dexes.ts';
import { FABLES_CHAIN_ID, FablesLedger } from '../src/fables.ts';
import { PostRpcProvider } from '../src/app/platform.ts';
import { MAX_HOOK_SWAP_COST_PIPS, UniswapV4, hookLeavesLiquidityAlone } from '../src/uniswap-v4.ts';
import type { V4PoolInfo } from '../src/pool-sources.ts';
import type { AppPlatform } from '../src/app/device.ts';

const kept = new Map<string, string>();
const answer = async (url: string, init: RequestInit, timeoutMs: number) => {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  return { status: response.status, body: await response.text() };
};
export const post = (url: string, body: string, timeoutMs = 20_000) => answer(url, { method: 'POST', body, headers: { 'content-type': 'application/json' } }, timeoutMs);
export const platform = {
  storage: { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value), remove: (key: string) => void kept.delete(key) },
  post,
  request: (r: { method: string; url: string; body?: string; headers?: Record<string, string> }, timeoutMs: number) =>
    answer(r.url, { method: r.method, body: r.body, headers: { accept: 'application/json', ...(r.body ? { 'content-type': 'application/json' } : {}), ...r.headers } }, timeoutMs),
  yieldPools: async (timeoutMs: number) => {
    const { status, body } = await answer('https://yields.llama.fi/pools', {}, timeoutMs);
    return { status, body: JSON.stringify((JSON.parse(body) as { data: unknown[] }).data) };
  },
  backgroundStatus: () => undefined,
} as unknown as AppPlatform;

export const settings = defaultSettings();
export const contracts = DEFAULT_CONTRACTS;
export const wallet = new WalletHome({ engine: () => undefined, settings, contracts, post: post as never });
export const providerOf = (chainId: string) => new PostRpcProvider(rpcUrlOf(settings, chainId), post as never, BigInt(chainId), { fallbacks: rpcFallbacksOf(settings, chainId) });
/** Each public node of a chain by itself, none standing in for another. */
export const nodesOf = (chainId: string) => [rpcUrlOf(settings, chainId), ...rpcFallbacksOf(settings, chainId)].map((url) => new PostRpcProvider(url, post as never, BigInt(chainId)));
export const usdOf = async (chainId: string, token: string) => (await wallet.oracle(chainId))?.usd(token);

/** `listing`: the pool directory, as in the app (the program that makes it does without). Reads all sources and waits for the pages that come later (about 90 s: GeckoTerminal's pages pause). */
export async function finderList(longestMs = 200_000, listing?: PoolListing): Promise<PoolFinderState> {
  const started = Date.now();
  const v4 = new Map<string, UniswapV4>();
  const v4Pool = async (chainId: string, poolId: string): Promise<V4PoolInfo> => {
    const at = dexContracts('uniswap-v4', chainId);
    if (!at?.stateView) throw new Error('kein V4');
    if (!v4.has(chainId)) v4.set(chainId, new UniswapV4({ ...at, stateView: at.stateView }, providerOf(chainId)));
    const reader = v4.get(chainId)!;
    const key = await reader.poolKey(poolId.toLowerCase());
    if (!hookLeavesLiquidityAlone(key.hooks)) return key;
    const hook = await reader.hookFee(key);
    return hook && hook.totalPips <= MAX_HOOK_SWAP_COST_PIPS ? { ...key, hook } : key;
  };
  const quiet = () => undefined;
  const rwa = new RwaMarket(platform, quiet, undefined, undefined, undefined, v4Pool, listing);
  const pages = new DexPages(platform, v4Pool);
  const fables = new FablesPools(
    platform,
    () => (knownChainIds(settings).includes(FABLES_CHAIN_ID) ? providerOf(FABLES_CHAIN_ID) : undefined),
    (provider) => new FablesLedger(provider).pools(),
    knownWeth(FABLES_CHAIN_ID),
  );
  const chain = new ChainPools(() => gaugeTargets(settings, contracts), providerOf, usdOf, pastNodes(settings, post));
  const finder = new PoolFinder(platform, quiet, rwa, chain, v4Pool, pages, fables, undefined, listing);
  await finder.refresh();
  // the pages of the DEXes DefiLlama does not list come later
  let count = -1;
  let calm = 0;
  while (calm < 6 && Date.now() - started < longestMs) {
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    calm = finder.state().pools.length === count ? calm + 1 : 0;
    count = finder.state().pools.length;
  }
  return finder.state();
}
