// The wrapped xStocks ("wNVDAx", Backed's ERC-4626 wrapper of an xStock) and the liquidity on the chains DexScreener
// does not know (X Layer), for the scripts that write the catalogs. CoinGecko lists the xStocks themselves, not their
// wrappers, which is what the pools on X Layer, Ink, Mantle and HyperEVM hold. Candidates come from DefiLlama's pools;
// one counts only if its contract names an xStock CoinGecko lists as its asset(): anyone can copy a name. DefiLlama does
// not know every pool (on 23.12.2026 none of the eight shares on Ink), but a wrapper mostly has the same address on
// every chain: those known on one are tried on all.
import { ethers } from 'ethers';
import { RPCS } from './rpc.mjs';
import { HAND_TOKENS } from './weitere-token.mjs';

const POOLS_URL = 'https://yields.llama.fi/pools';
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
/** DefiLlama's name of the chain → id and RPC; `known`: only wrappers of the other chains are tried there. */
const CHAINS = {
  Xlayer: { chainId: '196', rpc: 'https://rpc.xlayer.tech' },
  Ink: { chainId: '57073', rpc: 'https://rpc-gel.inkonchain.com' },
  Mantle: { chainId: '5000', rpc: 'https://rpc.mantle.xyz' },
  'Hyperliquid L1': { chainId: '999', rpc: 'https://rpc.hyperliquid.xyz/evm' },
  // here the xStocks themselves have the pools of old, the wrappers a few new ones: not looked for by name
  Ethereum: { chainId: '1', rpc: RPCS[1], known: true },
  BSC: { chainId: '56', rpc: RPCS[56], known: true },
};
const ERC4626 = new ethers.Interface(['function asset() view returns (address)', 'function symbol() view returns (string)', 'function decimals() view returns (uint8)']);
const MULTICALL = new ethers.Interface(['function aggregate3(tuple(address target, bool allowFailure, bytes callData)[] calls) payable returns (tuple(bool success, bytes returnData)[])']);

async function llamaPools(cached) {
  const body = await cached('llama-pools.json', POOLS_URL, 250);
  const list = Array.isArray(body) ? body : body.data;
  if (!Array.isArray(list)) throw new Error('DefiLlama: unerwartete Antwort');
  return list;
}

/** Dollars in the pools of each token on a chain by DefiLlama ("Xlayer"), by address in small letters. */
export async function llamaLiquidity(cached, chain) {
  const out = new Map();
  for (const pool of await llamaPools(cached)) {
    if (pool.chain !== chain || pool.exposure === 'single' || !Array.isArray(pool.underlyingTokens)) continue;
    for (const token of new Set(pool.underlyingTokens.map((address) => String(address).toLowerCase()))) out.set(token, (out.get(token) ?? 0) + (pool.tvlUsd ?? 0));
  }
  return out;
}

async function multicall(rpc, calls) {
  const provider = new ethers.JsonRpcProvider(rpc, undefined, { batchMaxCount: 1 });
  const out = [];
  for (let start = 0; start < calls.length; start += 90) {
    const part = calls.slice(start, start + 90).map(({ target, name }) => ({ target, allowFailure: true, callData: ERC4626.encodeFunctionData(name) }));
    const answer = await provider.call({ to: MULTICALL3, data: MULTICALL.encodeFunctionData('aggregate3', [part]) });
    for (const [success, data] of MULTICALL.decodeFunctionResult('aggregate3', answer)[0]) out.push(success ? data : undefined);
  }
  provider.destroy();
  return out;
}

/**
 * The wrapped xStocks: chain, address, symbol, decimals, CoinGecko's id of the xStock and the dollars in their pools
 * as far as DefiLlama knows them. `platforms` is CoinGecko's id → { platform: address } of all coins, `names` its id → name.
 */
export async function wrappedXstocks(cached, coinList) {
  const xstocks = new Map();
  for (const coin of coinList) {
    if (!/xstock/i.test(coin.name)) continue;
    for (const address of Object.values(coin.platforms ?? {})) if (/^0x[0-9a-fA-F]{40}$/.test(address ?? '')) xstocks.set(address.toLowerCase(), coin.id);
  }
  const pools = await llamaPools(cached);
  const candidates = new Set(HAND_TOKENS.filter(({ issuer }) => issuer === 'xstocks').flatMap(({ chains }) => Object.values(chains)));
  for (const pool of pools) {
    if (!CHAINS[pool.chain] || CHAINS[pool.chain].known || !Array.isArray(pool.underlyingTokens) || !/(^|-)w[a-z.]+x(-|$)/i.test(pool.symbol ?? '')) continue;
    for (const token of pool.underlyingTokens) if (/^0x[0-9a-fA-F]{40}$/.test(token ?? '') && !/^0x0+$/.test(token)) candidates.add(token.toLowerCase());
  }
  const list = [...candidates].sort();
  const out = [];
  for (const [chain, { chainId, rpc }] of Object.entries(CHAINS)) {
    const liquidity = await llamaLiquidity(cached, chain);
    const fields = ['asset', 'symbol', 'decimals'];
    const key = `wrapped-${chainId}-${ethers.id(list.join(',')).slice(2, 14)}.json`;
    const answers = await cached(key, () => multicall(rpc, list.flatMap((target) => fields.map((name) => ({ target, name })))));
    list.forEach((address, index) => {
      const read = (at) => {
        try {
          return ERC4626.decodeFunctionResult(fields[at], answers[index * fields.length + at])[0];
        } catch {
          return undefined;
        }
      };
      const asset = read(0);
      const coin = asset && xstocks.get(asset.toLowerCase());
      if (!coin) return;
      out.push({ chainId, address, symbol: read(1), decimals: Number(read(2) ?? 18), coin, liquidityUsd: Math.round(liquidity.get(address) ?? 0) });
    });
  }
  return out.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}
