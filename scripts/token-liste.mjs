// Writes src/token-list-data.ts: the well-known tokens of every chain of the app, for the swap's choice of tokens and
// the wallet's balances. Taken are the 500 largest coins by market value, dollar and euro stablecoins, and the
// tokenized stocks, funds, metals and commodities of the issuers CoinGecko lists (Robinhood, xStocks, Ondo, bStocks,
// Anchored, Dinari, Reality …), each with its contract on the chain as CoinGecko names it (tokens with the same name
// at other addresses are fakes and stay out). A token is kept where DexScreener finds liquidity for it on DEXes
// (scripts/dexscreener.mjs), on X Layer, which DexScreener does not know, DefiLlama (scripts/wrapped-xstocks.mjs, also
// the wrapped xStocks CoinGecko does not list); on chains without an aggregator of the app (Robinhood Chain, Ink, Arc)
// only the liquidity in pools of DEXes the app swaps in directly counts (Uniswap V3 and V4, Aero). For a stock or fund
// it is its best pool against a known token (src/screener.ts), as the app shows it: hundreds of meme coins are launched
// against stocks, and some "pools" hold hardly any of the stock. CoinGecko lists new tokens late: those of Robinhood's
// factory and of Coinbase's contract come from their chains too (scripts/robinhood-tokens.mjs,
// scripts/coinbase-tokens.mjs).
//
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/token-liste.mjs [--nur-neue] [cache-folder]
//
// --nur-neue: only adds the tokens the two chains have and the list has not, and reads the liquidity of the listed
// stocks and funds anew; all other rows stay as they are (quick, and needs no CoinGecko). Else it needs
// api.coingecko.com, api.dexscreener.com and the RPCs for the decimals. CoinGecko allows only a few requests a minute:
// the script waits between them and keeps every answer in the cache folder (default: a temporary folder), so a second
// run reads them from there (delete the folder for fresh data). It shares the folder with scripts/rwa-katalog.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Interface } from 'ethers';
import { stockTicker } from '../src/stock-tokens.ts';
import { coinbaseTokens } from './coinbase-tokens.mjs';
import { DEXSCREENER_CHAINS, appDex, dexscreenerTokens } from './dexscreener.mjs';
import { robinhoodTokens } from './robinhood-tokens.mjs';
import { FUND, isCompany, leverageOf } from './rwa-namen.mjs';
import { llamaLiquidity, wrappedXstocks } from './wrapped-xstocks.mjs';

/** Only the tokens of Robinhood's and Coinbase's own chains the list does not have yet. */
const ONLY_NEW = process.argv.includes('--nur-neue');
const CACHE = process.argv.slice(2).find((argument) => !argument.startsWith('--')) ?? join(tmpdir(), 'rwa-katalog');
mkdirSync(CACHE, { recursive: true });
const OUT = new URL('../src/token-list-data.ts', import.meta.url);

/** CoinGecko's platform ids -> chain id of the app. */
const CHAINS = {
  ethereum: { chainId: '1', network: 'eth' },
  base: { chainId: '8453', network: 'base' },
  'arbitrum-one': { chainId: '42161', network: 'arbitrum' },
  'optimistic-ethereum': { chainId: '10', network: 'optimism' },
  'binance-smart-chain': { chainId: '56', network: 'bsc' },
  'polygon-pos': { chainId: '137', network: 'polygon_pos' },
  avalanche: { chainId: '43114', network: 'avax' },
  unichain: { chainId: '130', network: 'unichain' },
  ink: { chainId: '57073', network: 'ink' },
  robinhood: { chainId: '4663', network: 'robinhood' },
  arc: { chainId: '5042', network: 'arc' },
  'x-layer': { chainId: '196', network: 'x-layer' },
  mantle: { chainId: '5000', network: 'mantle' },
  hyperevm: { chainId: '999', network: 'hyperevm' },
};

/** Chains where the app swaps only in its own pools (no aggregator there): only their liquidity counts. */
const DIRECT_ONLY_CHAINS = new Set(['4663', '57073', '5042', '999', '5000']);

/** The largest coins by market value: 250 a page. */
const MARKET_PAGES = 2;
const STOCK_CATEGORIES = [
  'robinhood-chain-stocks-ecosystem',
  'tokenized-stock',
  'xstocks-ecosystem',
  'ondo-tokenized-assets',
  'bstocks-ecosystem',
  'anchored-ecosystem',
  'dinari-ecosystem',
  'reality-ecosystem',
  'tokenized-pre-ipo-stocks',
];
const FUND_CATEGORIES = [
  'tokenized-exchange-traded-funds-etfs',
  'tokenized-exchange-traded-product-etps',
  'tokenized-commodity-exchange-traded-products-etps',
];
const METAL_CATEGORIES = { 'tokenized-gold': 'metal', 'tokenized-silver': 'metal', 'tokenized-commodities': 'commodity' };
const STABLE_CATEGORIES = ['usd-stablecoin', 'eur-stablecoin', 'bridged-usdc', 'bridged-usdt', 'bridged-dai'];
/** Wrapped and bridged coins (WETH, WBTC, cbBTC, wstETH …): CoinGecko leaves them out of its ranking by market value. */
const WRAPPED_CATEGORIES = ['wrapped-tokens', 'bridged-weth', 'bridged-wbtc'];
/** Liquidity a token needs on the chain, in dollars: coins and stablecoins have deep pools, stocks smaller ones. */
const MIN_LIQUIDITY = { crypto: 25_000, stable: 25_000, stock: 5_000, fund: 5_000, metal: 5_000, commodity: 5_000 };

/** A fund by its name (the rules of the ETF catalog): no company such as "Northern Trust", but leveraged ones too. */
const isFund = (name) => (FUND.test(name) || leverageOf(name) !== undefined) && !isCompany(name);

/** An answer from the cache folder, else read from `url` (or by the function given instead) and kept there. */
async function cached(name, url, waitMs) {
  const file = join(CACHE, name);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  if (typeof url === 'function') {
    const value = await url();
    writeFileSync(file, JSON.stringify(value));
    return value;
  }
  // CoinGecko answers 429 for minutes once it throttles: up to 12 tries, a minute apart
  for (let attempt = 0; attempt < 12; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, attempt ? 60_000 : waitMs));
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    if (response.status === 429 || response.status >= 500) {
      console.error(`${response.status} ${url}, warte …`);
      continue;
    }
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    const body = await response.json();
    writeFileSync(file, JSON.stringify(body));
    return body;
  }
  throw new Error(`keine Antwort: ${url}`);
}

const coinList = ONLY_NEW ? [] : await cached('cg-coins-list.json', 'https://api.coingecko.com/api/v3/coins/list?include_platform=true', 0);
const platforms = new Map(coinList.map((coin) => [coin.id, coin.platforms ?? {}]));

/** All coins of a category (250 a page), as scripts/rwa-katalog.mjs reads them. */
async function category(id) {
  const coins = [];
  if (ONLY_NEW) return coins;
  for (let page = 1; page < 12; page++) {
    const list = await cached(`cg-${id}-${page}.json`, `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=${id}&per_page=250&page=${page}`, 25_000);
    if (!Array.isArray(list)) throw new Error(`${id}: ${JSON.stringify(list).slice(0, 200)}`);
    coins.push(...list);
    if (list.length < 250) break;
  }
  return coins;
}

/** Each coin with the kinds it was found as; the first of KIND_ORDER wins. */
const KIND_ORDER = ['stable', 'metal', 'commodity', 'fund', 'stock', 'crypto'];
const coins = new Map();
const kindsOf = new Map();
const found = (coin, kind) => {
  coins.set(coin.id, coins.get(coin.id) ?? coin);
  kindsOf.set(coin.id, new Set([...(kindsOf.get(coin.id) ?? []), kind]));
};
for (const id of STABLE_CATEGORIES) for (const coin of await category(id)) found(coin, 'stable');
for (const [id, kind] of Object.entries(METAL_CATEGORIES)) for (const coin of await category(id)) found(coin, isFund(coin.name) && kind === 'commodity' ? 'fund' : kind);
for (const id of FUND_CATEGORIES) for (const coin of await category(id)) found(coin, 'fund');
for (const id of STOCK_CATEGORIES) for (const coin of await category(id)) found(coin, isFund(coin.name) ? 'fund' : 'stock');
for (const id of WRAPPED_CATEGORIES) for (const coin of await category(id)) found(coin, 'crypto');
for (let page = 1; page <= (ONLY_NEW ? 0 : MARKET_PAGES); page++) {
  const list = await cached(
    `cg-markets-${page}.json`,
    `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=${page}`,
    25_000,
  );
  for (const coin of list) found(coin, 'crypto');
}
const kindOf = (id) => KIND_ORDER.find((kind) => kindsOf.get(id)?.has(kind)) ?? 'crypto';

// ------------------------------------------------------------------ issuer and a short name

function issuerOf(coin, kind) {
  const name = coin.name;
  if (kind === 'crypto' || kind === 'stable') return '';
  if (/ondo/i.test(name)) return 'ondo';
  if (/xstock/i.test(name)) return 'xstocks';
  if (/coinbase tokenized/i.test(name)) return 'coinbase';
  if (/robinhood/i.test(name) && !/^robinhood markets\b|^robinhood \(/i.test(name)) return 'robinhood';
  if (/bstocks?/i.test(name)) return 'bstocks';
  if (/dinari/i.test(name)) return 'dinari';
  if (/reality/i.test(name)) return 'reality';
  if (/^backed /i.test(name)) return 'backed';
  if (/st0x/i.test(name)) return 'st0x';
  if (/anchored|astock/i.test(name)) return 'anchored';
  if (/backpack/i.test(name)) return 'backpack';
  if (/\beqx\b/i.test(name)) return 'eqx';
  return '';
}

/** "NVIDIA (Robinhood Tokenized Stock)" -> "NVIDIA". */
function shortName(name) {
  return name
    .replace(/&amp;/g, '&')
    .replace(/\s*\((?:[^)]*\b(?:tokeni[sz]ed|robinhood|ondo|xstocks?|bstocks?|dinari|anchored|backed|reality|astocks?|rstocks?|coinbase)\b[^)]*)\)/gi, ' ')
    .replace(/\b(?:robinhood (?:tokenized )?(?:stock|token)s?|ondo tokenized (?:stock|etf)s?|tokeni[sz]ed (?:stocks?|etfs?|equity)|xstocks?|astocks?|bstocks?)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    // "NVIDIA • Robinhood Token", "Coinbase Global Inc ST0x", "Wrapped Tesla xStock"
    .replace(/\s+st0x$/i, '')
    .replace(/[\s,•-]+$/, '')
    .trim();
}

// ------------------------------------------------------------------ addresses on the chains of the app

const candidates = new Map(); // network:address -> { coin, kind, chain }
for (const coin of coins.values()) {
  const kind = kindOf(coin.id);
  for (const [platform, address] of Object.entries(platforms.get(coin.id) ?? {})) {
    const chain = CHAINS[platform];
    if (!chain || !/^0x[0-9a-fA-F]{40}$/.test(address ?? '')) continue;
    const key = `${chain.network}:${address.toLowerCase()}`;
    const before = candidates.get(key);
    // one contract under two coins (a bridged copy listed twice): the larger coin, by market value
    if (before && (before.coin.market_cap ?? 0) >= (coin.market_cap ?? 0)) continue;
    candidates.set(key, { coin, kind, chain, address: address.toLowerCase() });
  }
}
// the wrapped xStocks: what the pools on X Layer, Mantle and HyperEVM hold instead of the xStocks
const chainOf = (chainId) => Object.values(CHAINS).find((entry) => entry.chainId === chainId);
for (const wrapped of ONLY_NEW ? [] : await wrappedXstocks(cached, coinList)) {
  const chain = chainOf(wrapped.chainId);
  const key = `${chain?.network}:${wrapped.address}`;
  if (!chain || !wrapped.symbol) continue;
  const coin = coins.get(wrapped.coin) ?? coinList.find((entry) => entry.id === wrapped.coin);
  const kind = coins.has(coin.id) ? kindOf(coin.id) : isFund(coin.name) ? 'fund' : 'stock';
  candidates.set(key, { coin, kind, chain, address: wrapped.address, symbol: wrapped.symbol });
}
// what the two issuers' own chains have and CoinGecko does not list (yet)
const last = lastList();
for (const [chainId, issuer, tokens] of [
  ['4663', 'robinhood', await cached('robinhood-factory.json', robinhoodTokens)],
  // made, but none issued yet: nobody can hold one
  ['8453', 'coinbase', (await cached('coinbase-tokens.json', coinbaseTokens)).filter((token) => token.supply > 0)],
]) {
  const chain = chainOf(chainId);
  const known = new Set(ONLY_NEW ? (last[chainId] ?? []).map((row) => row[0]) : []);
  for (const { address, symbol, name } of tokens) {
    const key = `${chain.network}:${address}`;
    if (candidates.has(key) || known.has(address)) continue;
    candidates.set(key, { coin: { symbol, name }, kind: isFund(name.replace(/\s*•.*$/, '')) ? 'fund' : 'stock', chain, address, symbol, issuer });
  }
}
// the listed stocks and funds keep their rows and get the liquidity of today
const isAsset = (kind) => kind === 'stock' || kind === 'fund';
for (const [chainId, rows] of Object.entries(ONLY_NEW ? last : {})) {
  const chain = chainOf(chainId);
  for (const row of rows) if (isAsset(row[4])) candidates.set(`${chain.network}:${row[0]}`, { row, kind: row[4], chain, address: row[0] });
}
console.log(`${coins.size} Coins, ${candidates.size} Verträge auf den Chains der App`);

// ------------------------------------------------------------------ liquidity on DEXes (DexScreener)

/** Decimals from the token's contract, where the script has an RPC of the chain (else the app reads them itself). */
const RPCS = {
  8453: 'https://mainnet.base.org',
  1: 'https://ethereum-rpc.publicnode.com',
  56: 'https://bsc-rpc.publicnode.com',
  42161: 'https://arb1.arbitrum.io/rpc',
  10: 'https://mainnet.optimism.io',
  137: 'https://polygon-bor-rpc.publicnode.com',
  43114: 'https://avalanche-c-chain-rpc.publicnode.com',
  4663: 'https://rpc.mainnet.chain.robinhood.com',
  57073: 'https://rpc-gel.inkonchain.com',
  196: 'https://rpc.xlayer.tech',
  5000: 'https://rpc.mantle.xyz',
  999: 'https://rpc.hypurrscan.io',
};
const ERC20 = new Interface(['function decimals() view returns (uint8)']);
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const AGGREGATE = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) returns ((bool success, bytes returnData)[])']);
/** Decimals of the chain's tokens, 100 in one call over Multicall3; missing where the RPC or the token does not answer. */
async function decimalsOn(chainId, addresses) {
  const out = new Map();
  if (!RPCS[chainId]) return out;
  for (let i = 0; i < addresses.length; i += 100) {
    const part = addresses.slice(i, i + 100);
    const calls = part.map((target) => ({ target, allowFailure: true, callData: ERC20.encodeFunctionData('decimals') }));
    try {
      const response = await fetch(RPCS[chainId], {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: MULTICALL3, data: AGGREGATE.encodeFunctionData('aggregate3', [calls]) }, 'latest'] }),
      });
      const [results] = AGGREGATE.decodeFunctionResult('aggregate3', (await response.json()).result);
      results.forEach(({ success, returnData }, index) => {
        const value = success && returnData.length === 66 ? Number(BigInt(returnData)) : undefined;
        if (value !== undefined && value <= 36) out.set(part[index], value);
      });
    } catch (error) {
      console.warn(`Nachkommastellen auf ${chainId}: ${error.message}`);
    }
  }
  return out;
}

// tokens of the last list that CoinGecko's ranking dropped meanwhile: they stay while their pools are deep enough
for (const [chainId, rows] of Object.entries(ONLY_NEW ? {} : last)) {
  const chain = chainOf(chainId);
  for (const row of rows) {
    const key = `${chain?.network}:${row[0]}`;
    if (chain && !candidates.has(key)) candidates.set(key, { last: row, coin: { symbol: row[1], name: row[2] }, kind: row[4], chain, address: row[0] });
  }
}

/** The rows by chain as the last run wrote them (plain JSON arrays in the file). */
function lastList() {
  const out = {};
  if (!existsSync(OUT)) return out;
  let chainId;
  for (const line of readFileSync(OUT, 'utf8').split('\n')) {
    chainId = /^  '(\d+)': \[$/.exec(line)?.[1] ?? chainId;
    const row = /^    (\[.*\]),$/.exec(line)?.[1];
    if (chainId && row) (out[chainId] ??= []).push(JSON.parse(row));
  }
  return out;
}

const byChain = new Map();
for (const entry of candidates.values()) byChain.set(entry.chain.chainId, [...(byChain.get(entry.chain.chainId) ?? []), entry.address]);
const market = new Map();
for (const [address, liquidity] of ONLY_NEW ? [] : await llamaLiquidity(cached, 'Xlayer')) market.set(`196:${address}`, { liquidity });
for (const [chainId, addresses] of byChain) {
  const directOnly = DIRECT_ONLY_CHAINS.has(chainId);
  const tokens = await dexscreenerTokens(
    cached,
    chainId,
    addresses,
    directOnly ? appDex : undefined,
    Math.min(...Object.values(MIN_LIQUIDITY)) / 5,
    Math.max(...Object.values(MIN_LIQUIDITY)),
  );
  for (const [address, token] of tokens) {
    market.set(`${chainId}:${address}`, { symbol: token.symbol, liquidity: directOnly ? token.directLiquidity : token.liquidity, counted: token.counted });
  }
  process.stdout.write(`${chainId} `);
}
console.log('');

// ------------------------------------------------------------------ write

const rowsByChain = ONLY_NEW ? last : {};
/** What counts of a token's liquidity; undefined where nobody knows it (X Layer: DefiLlama tells only the sum). */
const liquidityOf = ({ chain, address, kind }) => {
  const live = market.get(`${chain.chainId}:${address}`);
  return live && isAsset(kind) ? (live.counted ?? live.liquidity) : live?.liquidity;
};
for (const entry of candidates.values()) {
  // DexScreener names no pool of it (it knows all of these chains): none is left
  if (entry.row && DEXSCREENER_CHAINS[entry.chain.chainId]) entry.row[7] = Math.round(liquidityOf(entry) ?? 0);
}
const listed = [...candidates.values()].filter((entry) => !entry.row && (liquidityOf(entry) ?? 0) >= MIN_LIQUIDITY[entry.kind]);
const decimalsByChain = {};
for (const chainId of new Set(listed.map(({ chain }) => chain.chainId))) {
  decimalsByChain[chainId] = await decimalsOn(chainId, listed.filter(({ chain }) => chain.chainId === chainId).map(({ address }) => address));
}
for (const entry of listed) {
  const { coin, kind, chain, address, last: before, symbol: written, issuer } = entry;
  const live = { symbol: market.get(`${chain.chainId}:${address}`).symbol, liquidity: liquidityOf(entry) };
  // -1: the app reads the decimals from the contract
  const decimals = decimalsByChain[chain.chainId].get(address) ?? -1;
  if (before) {
    (rowsByChain[chain.chainId] ??= []).push([...before.slice(0, 3), decimals, ...before.slice(4, 7), Math.round(live.liquidity)]);
    continue;
  }
  // the symbol as the contract writes it ("NVDAon"); CoinGecko has small letters
  const symbol = written ? written : live.symbol && live.symbol.toLowerCase() === coin.symbol.toLowerCase() ? live.symbol : coin.symbol.toUpperCase();
  const image = /\/coins\/images\/(\d+\/)(?:thumb|small|large)\/([^?]+)/.exec(coin.image ?? '');
  const row = [
    address,
    symbol.replace(/\s+/g, ' ').trim(),
    (kind === 'stock' ? shortName(coin.name).replace(/^wrapped\s+/i, '') : shortName(coin.name)) || symbol,
    decimals,
    kind,
    issuer ?? issuerOf(coin, kind),
    image ? `${image[1]}small/${image[2]}` : '',
    Math.round(live.liquidity),
  ];
  (rowsByChain[chain.chainId] ??= []).push(row);
  if (ONLY_NEW) console.log(`neu auf ${chain.chainId}: ${row[1]} ${row[2]} (${kind}, ${row[7]} $)`);
}
// a stock or fund without a logo of its own gets that of another issuer's token on the same share
const logos = new Map();
const assetRows = Object.values(rowsByChain).flat().filter((row) => row[5] && (row[4] === 'stock' || row[4] === 'fund'));
for (const row of [...assetRows].sort((a, b) => b[7] - a[7])) if (row[6] && !logos.has(stockTicker(row[1], row[5]))) logos.set(stockTicker(row[1], row[5]), row[6]);
for (const row of assetRows) row[6] ||= logos.get(stockTicker(row[1], row[5])) ?? '';
for (const rows of Object.values(rowsByChain)) rows.sort((a, b) => b[7] - a[7] || a[1].localeCompare(b[1]));

const today = new Date().toISOString().slice(0, 10);
const chainIds = Object.keys(rowsByChain).sort((a, b) => Number(a) - Number(b));
writeFileSync(
  OUT,
  `// Generated by scripts/token-liste.mjs on ${today} from CoinGecko (coins, addresses, logos) and DexScreener\n` +
    `// (liquidity on DEXes); decimals from the contracts. Do not edit by hand: run the script again.\n` +
    `import type { ListedTokenRow } from './token-list.ts';\n\n` +
    `export const TOKEN_LIST_DATE = '${today}';\n\n` +
    `/** Per chain: [address, symbol, name, decimals (-1: unknown), kind, issuer, logo, liquidity in dollars], most liquid first. */\n` +
    `export const TOKEN_LIST: Readonly<Record<string, readonly ListedTokenRow[]>> = {\n` +
    chainIds.map((chainId) => `  '${chainId}': [\n${rowsByChain[chainId].map((row) => `    ${JSON.stringify(row)},`).join('\n')}\n  ],`).join('\n') +
    `\n};\n`,
);
for (const chainId of chainIds) {
  const kinds = {};
  for (const row of rowsByChain[chainId]) kinds[row[4]] = (kinds[row[4]] ?? 0) + 1;
  console.log(`${chainId}: ${rowsByChain[chainId].length} Token (${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ')})`);
}
