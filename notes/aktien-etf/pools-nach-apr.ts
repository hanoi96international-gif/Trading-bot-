// What the tab "ETF" lists now as "Pools nach APR", read live with the app's own code: DefiLlama's pools, the catalog's
// pools and the Uniswap V4 pools with a hook from DexScreener (GeckoTerminal is left out: a minute of calls), what the
// hooks take from the chains. For everything, and for a world, AI and quantum fund.
// NODE_USE_ENV_PROXY=1 npx tsx notes/aktien-etf/pools-nach-apr.ts
import { JsonRpcProvider } from 'ethers';
import { RwaMarket } from '../../src/app/rwa-market.ts';
import { dexContracts } from '../../src/dexes.ts';
import { fundPools, fundsListed, sp500Funds } from '../../src/etf-pools.ts';
import { mergePools } from '../../src/pool-sources.ts';
import { type FinderPool, finderPools, isGamble } from '../../src/pools.ts';
import { RWA_SOLANA, RWA_TOKENS, type RwaToken, rankRwa } from '../../src/rwa.ts';
import { MAX_HOOK_SWAP_COST_PIPS, UniswapV4, hookLeavesLiquidityAlone } from '../../src/uniswap-v4.ts';

const RPC: Record<string, string> = {
  '1': 'https://ethereum-rpc.publicnode.com',
  '8453': 'https://base-rpc.publicnode.com',
  '56': 'https://bsc-rpc.publicnode.com',
  '42161': 'https://arb1.arbitrum.io/rpc',
  '137': 'https://polygon-bor-rpc.publicnode.com',
  '130': 'https://mainnet.unichain.org',
  '4663': 'https://rpc.mainnet.chain.robinhood.com',
  '43114': 'https://avalanche-c-chain-rpc.publicnode.com',
  '10': 'https://mainnet.optimism.io',
};
const readers = new Map<string, UniswapV4>();
let hooks = 0;
const v4Pool = async (chainId: string, poolId: string) => {
  let reader = readers.get(chainId);
  if (!reader) {
    const contracts = dexContracts('uniswap-v4', chainId)!;
    reader = new UniswapV4({ ...contracts, stateView: contracts.stateView! }, new JsonRpcProvider(RPC[chainId], Number(chainId), { staticNetwork: true, batchMaxCount: 1 }));
    readers.set(chainId, reader);
  }
  const key = await reader.poolKey(poolId.toLowerCase());
  if (!hookLeavesLiquidityAlone(key.hooks)) return key;
  const hook = await reader.hookFee(key);
  hooks++;
  return hook && hook.totalPips <= MAX_HOOK_SWAP_COST_PIPS ? { ...key, hook } : key;
};
const platform = {
  storage: { get: () => null, set: () => undefined, remove: () => undefined },
  request: async (call: { url: string }) => {
    // GeckoTerminal's calls take a minute and more: nothing from there here
    if (call.url.includes('geckoterminal')) return { status: 200, body: '{"data":[],"included":[]}' };
    const response = await fetch(call.url);
    return { status: response.status, body: await response.text() };
  },
};
const market = new RwaMarket(platform as never, () => undefined, 0, undefined, undefined, v4Pool);
const [llama] = await Promise.all([fetch('https://yields.llama.fi/pools').then((response) => response.json()) as Promise<any>, market.refresh()]);
const pools = mergePools(finderPools(llama.data), [[...market.topPools()]]);
const byToken = new Map<string, FinderPool[]>();
for (const pool of pools) for (const token of pool.tokens ?? []) byToken.set(`${pool.solana ? RWA_SOLANA : pool.chainId}:${token.toLowerCase()}`, [...(byToken.get(`${pool.solana ? RWA_SOLANA : pool.chainId}:${token.toLowerCase()}`) ?? []), pool]);
const poolsOf = (token: RwaToken) => [
  ...token.chains.flatMap((chain) => byToken.get(`${chain.chainId}:${chain.address.toLowerCase()}`) ?? []),
  ...(token.solana ? (byToken.get(`${RWA_SOLANA}:${token.solana.address.toLowerCase()}`) ?? []) : []),
];
const show = (title: string, tokens: readonly RwaToken[], rows = 14) => {
  const found = fundPools(tokens, poolsOf);
  console.log(`\n${title}: ${found.length} Pools`);
  for (const { token, pool, apr } of found.slice(0, rows)) {
    const extra = [pool.hook ? `Hook ${pool.hook.totalPips / 10_000} % je Tausch` : '', pool.transferFee ? `Transfer ${pool.transferFee.bps / 100} %` : '', isGamble(pool) ? 'schwankt' : ''].filter(Boolean).join(', ');
    console.log(`${apr.toFixed(1).padStart(8)} %  ${token.symbol.slice(0, 12).padEnd(13)}${pool.pair.slice(0, 18).padEnd(19)}${pool.dex.padEnd(22)}${pool.chain.padEnd(17)}${String(Math.round(pool.tvlUsd)).padStart(9)} $  ${pool.sources?.join('+')} ${extra}`);
  }
};
const hooked = pools.filter((pool) => pool.hook);
console.log(`${pools.length} Pools, ${hooked.length} mit Hook, ${hooks} davon an der Chain gefragt`);
for (const pool of [...hooked].sort((a, b) => b.apy - a.apy)) console.log(`${pool.apy.toFixed(1).padStart(8)} %  ${(pool.bot ?? '').padEnd(12)}${pool.pair.padEnd(20)}${pool.chain.padEnd(17)}${String(Math.round(pool.tvlUsd)).padStart(9)} $  LP ${pool.fee! / 10_000} % gesamt ${pool.hook!.totalPips / 10_000} %`);
show('Alle Fonds', fundsListed(RWA_TOKENS, 'all', undefined), 30);
const asked = (query: string) => rankRwa({ group: 'all', tradableOnly: false, sort: 'liquidity', query }, new Map()).map((entry) => entry.token);
show('KI', asked('Künstliche Intelligenz'), 20);
show('Quanten', asked('Quanten'));
show('Welt', RWA_TOKENS.filter((token) => token.kind === 'world'));
show('S&P 500', sp500Funds(RWA_TOKENS));
