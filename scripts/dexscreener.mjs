// DexScreener for the scripts that write the catalogs (rwa-katalog.mjs, token-liste.mjs): liquidity, volume and
// price of tokens on DEXes. Its API answers about 300 requests a minute (GeckoTerminal's few a minute made a run take
// an hour). A first pass asks for 30 tokens at once and learns which have any pool; only those are asked for all of
// their pools (the liquidity of a token is the sum over its pools, like GeckoTerminal's total reserve).
import { createHash } from 'node:crypto';
import { poolSide } from '../src/screener.ts';

/** DexScreener's names of the chains of the app. */
export const DEXSCREENER_CHAINS = {
  1: 'ethereum',
  8453: 'base',
  42161: 'arbitrum',
  10: 'optimism',
  56: 'bsc',
  137: 'polygon',
  43114: 'avalanche',
  130: 'unichain',
  57073: 'ink',
  4663: 'robinhood',
  5042: 'arc',
  5000: 'mantle',
  999: 'hyperevm',
};

/** Pause between two requests: about 240 a minute, below DexScreener's limit. */
const PAUSE_MS = 250;
const hashOf = (text) => createHash('sha1').update(text).digest('hex').slice(0, 12);

/**
 * Liquidity of tokens on one chain: per address (small letters) the sum over its pools, the volume of a day, the price
 * of a pool where it is the base token, its symbol and name as the contract writes them, and its pools (`pairs`:
 * address, DexScreener's DEX id and labels, liquidity). `known` is the sum over the pools against tokens the app knows
 * (src/screener.ts; hundreds of meme coins are launched against stocks, and some pools are bait), `counted` the liquidity
 * the app shows for a stock: the best of these pools, as far as it holds the token. `direct` keeps only pools of DEXes the app swaps in itself (chains without an aggregator): it gets
 * DexScreener's DEX id and labels ("v3").
 * Tokens whose pool of the first pass has less than `minFirstUsd` are not asked for further; without `direct`, those
 * with `enoughUsd` in that pool neither (its numbers stand for the token). `cached(name, url, waitMs)` is the script's
 * cache of answers.
 */
export async function dexscreenerTokens(cached, chainId, addresses, direct, minFirstUsd = 0, enoughUsd = Infinity) {
  const chain = DEXSCREENER_CHAINS[chainId];
  const out = new Map();
  if (!chain) return out;
  const unique = [...new Set(addresses.map((address) => address.toLowerCase()))].sort();
  // first pass: 30 at once, one pool each: which tokens are traded at all (and how much in that pool)
  const traded = new Map();
  for (let start = 0; start < unique.length; start += 30) {
    const part = unique.slice(start, start + 30);
    const pairs = await cached(`ds-tokens-${chain}-${hashOf(part.join(','))}.json`, `https://api.dexscreener.com/tokens/v1/${chain}/${part.join(',')}`, PAUSE_MS);
    for (const pair of Array.isArray(pairs) ? pairs : []) {
      for (const side of [pair.baseToken, pair.quoteToken]) {
        const address = side?.address?.toLowerCase();
        if (!address || !part.includes(address)) continue;
        const liquidity = Number(pair.liquidity?.usd) || 0;
        if (liquidity < (traded.get(address)?.liquidity ?? -1)) continue;
        const pool = poolSide(pair, String(chainId), address);
        const sure = pool.known && !pool.lopsided;
        traded.set(address, { liquidity, sure, symbol: side.symbol, name: side.name, volume: Number(pair.volume?.h24) || 0, base: side === pair.baseToken, price: Number(pair.priceUsd) || undefined });
      }
    }
  }
  // second pass: every pool of each traded token (from `minFirstUsd` in the pool of the first pass on); without
  // `direct`, a token whose first pool alone has `enoughUsd` keeps that pool's numbers (a lower bound)
  for (const address of unique) {
    const first = traded.get(address);
    if (!first || first.liquidity < minFirstUsd) continue;
    if (!direct && first.sure && first.liquidity >= enoughUsd) {
      out.set(address, {
        symbol: first.symbol,
        name: first.name,
        liquidity: first.liquidity,
        known: first.liquidity,
        counted: first.liquidity,
        directLiquidity: 0,
        volume: first.volume,
        price: first.base ? first.price : undefined,
        top: undefined,
        pairs: [],
      });
      continue;
    }
    const pairs = await cached(`ds-pairs-${chain}-${address}.json`, `https://api.dexscreener.com/token-pairs/v1/${chain}/${address}`, PAUSE_MS);
    const token = { symbol: undefined, name: undefined, liquidity: 0, known: 0, counted: 0, directLiquidity: 0, volume: 0, price: undefined, top: undefined, pairs: [] };
    for (const pair of Array.isArray(pairs) ? pairs : []) {
      const base = pair.baseToken?.address?.toLowerCase() === address;
      const side = base ? pair.baseToken : pair.quoteToken?.address?.toLowerCase() === address ? pair.quoteToken : undefined;
      if (!side) continue;
      token.symbol ??= side.symbol;
      token.name ??= side.name;
      const liquidity = Number(pair.liquidity?.usd) || 0;
      token.liquidity += liquidity;
      token.volume += Number(pair.volume?.h24) || 0;
      const inApp = direct?.(pair.dexId ?? '', pair.labels ?? []) ?? false;
      if (inApp) token.directLiquidity += liquidity;
      const pool = poolSide(pair, String(chainId), address);
      if (pool.known) token.known += liquidity;
      if (pool.known && (inApp || !direct)) token.counted = Math.max(token.counted, pool.liquidityUsd);
      if (base && token.price === undefined && Number(pair.priceUsd) > 0) token.price = Number(pair.priceUsd);
      if (typeof pair.pairAddress === 'string') token.pairs.push({ address: pair.pairAddress, dexId: pair.dexId ?? '', labels: pair.labels ?? [], liquidityUsd: liquidity });
      if (!token.top || liquidity > token.top.liquidity) {
        token.top = { address: pair.pairAddress, dex: pair.dexId, name: `${pair.baseToken?.symbol}/${pair.quoteToken?.symbol}`, liquidity };
      }
    }
    out.set(address, token);
  }
  return out;
}

/**
 * The DEXes the app swaps in itself, as DexScreener names them: Uniswap V3 and V4, Aero (Slipstream), HyperEVM's
 * (Project X, HyperSwap V3, Ramses, Nest, Hybra, KittenSwap) and Mantle's Fluxion (DexScreener names it by its factory).
 */
export function appDex(dexId, labels) {
  if (dexId === 'uniswap') return labels.includes('v3') || labels.includes('v4');
  if (dexId === 'hyperswap') return labels.includes('v3');
  if (/^(prjx|ramses|nest|hybra-finance|kittenswap|fluxion|0xf883162ed9c7e8ef604214c964c678e40c9b737c)$/i.test(dexId)) return true;
  return /^(aero|aerodrome|aerodrome-slipstream|velodrome|velodrome-slipstream)$/.test(dexId);
}
