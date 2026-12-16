// Writes src/token-list-data.ts: the well-known tokens of every chain of the app, for the swap's choice of tokens and
// the wallet's balances. Taken are the 500 largest coins by market value, dollar and euro stablecoins, and the
// tokenized stocks, funds, metals and commodities of the issuers CoinGecko lists (Robinhood, xStocks, Ondo, bStocks,
// Anchored, Dinari, Reality …), each with its contract on the chain as CoinGecko names it (tokens with the same name
// at other addresses are fakes and stay out). A token is kept where GeckoTerminal finds liquidity for it on DEXes; on
// chains without an aggregator of the app (Robinhood Chain, Ink, Arc) only the liquidity in pools of DEXes the app
// swaps in directly counts.
//
//   NODE_USE_ENV_PROXY=1 node scripts/token-liste.mjs [cache-folder]
//
// Needs api.coingecko.com and api.geckoterminal.com. Both limit the requests a minute: the script waits between them
// and keeps every answer in the cache folder (default: a temporary folder), so a second run reads them from there
// (delete the folder for fresh data). It shares the folder's CoinGecko answers with scripts/rwa-katalog.mjs.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CACHE = process.argv[2] ?? join(tmpdir(), 'rwa-katalog');
mkdirSync(CACHE, { recursive: true });
const OUT = new URL('../src/token-list-data.ts', import.meta.url);

/** CoinGecko's platform ids -> chain id of the app, and GeckoTerminal's network of each. */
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
};

/**
 * Networks where the app swaps only in its own pools (no aggregator there): GeckoTerminal's ids of the DEXes it
 * swaps in (Aero, Uniswap V3 and V4).
 */
const DIRECT_ONLY = {
  robinhood: /^(aero-slipstream|uniswap-v3|uniswap-v4)-robinhood$/,
  ink: /^(aero|velodrome|uniswap)/,
  arc: /^(aero|uniswap)/,
};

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
const STABLE_CATEGORIES = ['usd-stablecoin', 'eur-stablecoin'];
/** Liquidity a token needs on the chain, in dollars: coins and stablecoins have deep pools, stocks smaller ones. */
const MIN_LIQUIDITY = { crypto: 25_000, stable: 25_000, stock: 5_000, fund: 5_000, metal: 5_000, commodity: 5_000 };

const FUND = /\b(etf|etp|trust|fund|index|xstock of)\b|spdr|ishares|vanguard|invesco/i;
/** Leveraged and inverse products: for trading over a day, not for holding (left out). */
const LEVERAGED = /\b(2x|3x|5x|bull|bear|ultrapro|ultra|inverse|daily target|vix)\b|proshares short|short (qqq|s&p|bitcoin|dow)|\b1x (long|short)\b/i;

async function cached(name, url, waitMs) {
  const file = join(CACHE, name);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  for (let attempt = 0; attempt < 6; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, attempt ? 30_000 : waitMs));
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

const coinList = await cached('cg-coins-list.json', 'https://api.coingecko.com/api/v3/coins/list?include_platform=true', 0);
const platforms = new Map(coinList.map((coin) => [coin.id, coin.platforms ?? {}]));

/** All coins of a category (250 a page), as scripts/rwa-katalog.mjs reads them. */
async function category(id) {
  const coins = [];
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
for (const [id, kind] of Object.entries(METAL_CATEGORIES)) for (const coin of await category(id)) found(coin, FUND.test(coin.name) && kind === 'commodity' ? 'fund' : kind);
for (const id of FUND_CATEGORIES) for (const coin of await category(id)) found(coin, 'fund');
for (const id of STOCK_CATEGORIES) for (const coin of await category(id)) found(coin, FUND.test(coin.name) ? 'fund' : 'stock');
for (let page = 1; page <= MARKET_PAGES; page++) {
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
  if (/robinhood/i.test(name)) return 'robinhood';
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
    .replace(/\s*\((?:[^)]*\b(?:tokeni[sz]ed|robinhood|ondo|xstocks?|bstocks?|dinari|anchored|backed|reality|astocks?|rstocks?)\b[^)]*)\)/gi, ' ')
    .replace(/\b(?:robinhood (?:tokenized )?(?:stock|token)s?|ondo tokenized (?:stock|etf)s?|tokeni[sz]ed (?:stocks?|etfs?|equity)|xstocks?|astocks?|bstocks?)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[\s,-]+$/, '')
    .trim();
}

// ------------------------------------------------------------------ addresses on the chains of the app

const candidates = new Map(); // network:address -> { coin, kind, chain }
for (const coin of coins.values()) {
  const kind = kindOf(coin.id);
  if (kind !== 'stable' && kind !== 'crypto' && LEVERAGED.test(coin.name)) continue;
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
console.log(`${coins.size} Coins, ${candidates.size} Verträge auf den Chains der App`);

// ------------------------------------------------------------------ liquidity on DEXes (GeckoTerminal)

const byNetwork = new Map();
for (const entry of candidates.values()) byNetwork.set(entry.chain.network, [...(byNetwork.get(entry.chain.network) ?? []), entry.address]);
const market = new Map();
for (const [network, addresses] of byNetwork) {
  const unique = [...new Set(addresses)].sort();
  for (let start = 0; start < unique.length; start += 30) {
    const part = unique.slice(start, start + 30);
    const hash = createHash('sha1').update(part.join(',')).digest('hex').slice(0, 12);
    const body = await cached(
      `tl-gt-${network}-${hash}.json`,
      `https://api.geckoterminal.com/api/v2/networks/${network}/tokens/multi/${part.join(',')}?include=top_pools`,
      6_000,
    );
    const pools = new Map((body.included ?? []).map((pool) => [pool.id, pool]));
    for (const token of body.data ?? []) {
      const a = token.attributes;
      const top = (token.relationships?.top_pools?.data ?? []).map((ref) => pools.get(ref.id)).filter(Boolean);
      const direct = DIRECT_ONLY[network];
      const liquidity = direct
        ? top.filter((pool) => direct.test(pool.relationships?.dex?.data?.id ?? '')).reduce((sum, pool) => sum + (Number(pool.attributes?.reserve_in_usd) || 0), 0)
        : Number(a.total_reserve_in_usd) || 0;
      market.set(`${network}:${a.address.toLowerCase()}`, {
        symbol: a.symbol,
        name: a.name,
        decimals: Number.isInteger(a.decimals) ? a.decimals : undefined,
        liquidity,
      });
    }
    process.stdout.write('.');
  }
}
console.log('');

// ------------------------------------------------------------------ write

const byChain = {};
for (const [key, { coin, kind, chain, address }] of candidates) {
  const live = market.get(key);
  if (!live || live.decimals === undefined || live.liquidity < MIN_LIQUIDITY[kind]) continue;
  // the symbol as the contract writes it ("NVDAon"); CoinGecko has small letters
  const symbol = live.symbol && live.symbol.toLowerCase() === coin.symbol.toLowerCase() ? live.symbol : coin.symbol.toUpperCase();
  const image = /\/coins\/images\/(\d+\/)(?:thumb|small|large)\/([^?]+)/.exec(coin.image ?? '');
  const row = [
    address,
    symbol.replace(/\s+/g, ' ').trim(),
    shortName(coin.name) || symbol,
    live.decimals,
    kind,
    issuerOf(coin, kind),
    image ? `${image[1]}small/${image[2]}` : '',
    Math.round(live.liquidity),
  ];
  (byChain[chain.chainId] ??= []).push(row);
}
for (const rows of Object.values(byChain)) rows.sort((a, b) => b[7] - a[7] || a[1].localeCompare(b[1]));

const today = new Date().toISOString().slice(0, 10);
const chainIds = Object.keys(byChain).sort((a, b) => Number(a) - Number(b));
writeFileSync(
  OUT,
  `// Generated by scripts/token-liste.mjs on ${today} from CoinGecko (coins, addresses, logos) and GeckoTerminal\n` +
    `// (liquidity on DEXes, decimals). Do not edit by hand: run the script again.\n` +
    `import type { ListedTokenRow } from './token-list.ts';\n\n` +
    `export const TOKEN_LIST_DATE = '${today}';\n\n` +
    `/** Per chain: [address, symbol, name, decimals, kind, issuer, logo, liquidity in dollars], the most liquid first. */\n` +
    `export const TOKEN_LIST: Readonly<Record<string, readonly ListedTokenRow[]>> = {\n` +
    chainIds.map((chainId) => `  '${chainId}': [\n${byChain[chainId].map((row) => `    ${JSON.stringify(row)},`).join('\n')}\n  ],`).join('\n') +
    `\n};\n`,
);
for (const chainId of chainIds) {
  const kinds = {};
  for (const row of byChain[chainId]) kinds[row[4]] = (kinds[row[4]] ?? 0) + 1;
  console.log(`${chainId}: ${byChain[chainId].length} Token (${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ')})`);
}
