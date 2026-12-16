// Writes src/rwa-data.ts: tokenized ETFs, precious metals and commodities on the chains of the app, with their
// contract addresses and a snapshot of their liquidity on DEXes. Sources: CoinGecko's categories (with the addresses
// of each coin on every chain) and GeckoTerminal (price, liquidity and volume of the tokens on DEXes).
//
//   NODE_USE_ENV_PROXY=1 node scripts/rwa-katalog.mjs [cache-folder]
//
// Needs api.coingecko.com and api.geckoterminal.com. Both limit the requests a minute: the script waits between
// them and keeps every answer in the cache folder (default: a temporary folder), so a second run reads them again
// from there (delete the folder for fresh data).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CACHE = process.argv[2] ?? join(tmpdir(), 'rwa-katalog');
mkdirSync(CACHE, { recursive: true });
const OUT = new URL('../src/rwa-data.ts', import.meta.url);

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

/** Categories whose coins are all taken (unless left out below). */
const CATEGORIES = [
  'tokenized-exchange-traded-funds-etfs',
  'tokenized-exchange-traded-product-etps',
  'tokenized-commodity-exchange-traded-products-etps',
  'tokenized-gold',
  'tokenized-silver',
  'tokenized-commodities',
  'tokenized-uranium',
];
/** Issuers' categories: only their funds are taken (they also hold single stocks). */
const ISSUER_CATEGORIES = ['ondo-tokenized-assets', 'xstocks-ecosystem', 'robinhood-chain-stocks-ecosystem', 'bstocks-ecosystem'];
const FUND = /\b(etf|etp|trust|fund|index|xstock of)\b|spdr|ishares|vanguard|invesco/i;

/** CoinGecko ids that are no commodity or fund (tokens of platforms, memes, unclear prices). */
const LEFT_OUT = new Set(['brickken', 'labs-on-gold', 'bingold-token', 'gold-dao', 'jersey-mike-s-subs-xstock', 'fundrise-innovation-fund-llc-xstock']);
/** Leveraged and inverse products: for trading over a day, not for holding (left out). */
const LEVERAGED = /\b(2x|3x|bull|bear|ultrapro|ultra|inverse|daily target|vix)\b|proshares short|short (qqq|s&p|bitcoin|dow)/i;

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

/** All coins of a category (250 a page). */
async function category(id) {
  const coins = [];
  for (let page = 1; page < 10; page++) {
    const list = await cached(`cg-${id}-${page}.json`, `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=${id}&per_page=250&page=${page}`, 25_000);
    if (!Array.isArray(list)) throw new Error(`${id}: ${JSON.stringify(list).slice(0, 200)}`);
    coins.push(...list);
    if (list.length < 250) break;
  }
  return coins;
}

const coins = new Map();
/** The categories each coin was found in (CoinGecko's "tokenized-gold" says more than a name like "GDollar"). */
const categoriesOf = new Map();
const found = (coin, id) => {
  coins.set(coin.id, coin);
  categoriesOf.set(coin.id, new Set([...(categoriesOf.get(coin.id) ?? []), id]));
};
for (const id of CATEGORIES) for (const coin of await category(id)) found(coin, id);
for (const id of ISSUER_CATEGORIES) for (const coin of await category(id)) if (FUND.test(coin.name) && !coins.has(coin.id)) found(coin, id);

// ------------------------------------------------------------------ issuer, kind and the fund's ticker

function issuerOf(coin) {
  const name = coin.name;
  const symbol = coin.symbol.toLowerCase();
  if (/ondo/i.test(name)) return 'ondo';
  if (/xstock/i.test(name)) return 'xstocks';
  if (/robinhood token/i.test(name)) return 'robinhood';
  if (/bstocks/i.test(name)) return 'bstocks';
  if (/dinari/i.test(name)) return 'dinari';
  if (/reality/i.test(name)) return 'reality';
  if (/^backed /i.test(name)) return 'backed';
  if (/st0x/i.test(name)) return 'st0x';
  if (/anchored/i.test(name)) return 'anchored';
  if (/backpack/i.test(name)) return 'backpack';
  if (/\beqx\b/i.test(name)) return 'eqx';
  if (symbol === 'paxg') return 'paxos';
  if (symbol === 'xaut' || symbol === 'xaut0') return 'tether';
  if (symbol === 'xaum' || symbol === 'xagm') return 'matrixdock';
  if (symbol === 'kau' || symbol === 'kag') return 'kinesis';
  if (symbol === 'dgld') return 'gtsa';
  if (symbol === 'vnxau') return 'vnx';
  return 'other';
}

/** The ticker of the fund a token follows ("SPYon" -> "SPY"). */
function tickerOf(coin, issuer) {
  const symbol = coin.symbol.toUpperCase();
  switch (issuer) {
    case 'ondo':
      return symbol.replace(/ON$/, '');
    case 'xstocks':
      return symbol.replace(/X$/, '');
    case 'bstocks':
      return symbol.replace(/B$/, '');
    case 'reality':
      return symbol.replace(/^R/, '');
    case 'st0x':
      return symbol.replace(/^WT/, '');
    case 'backed':
      return symbol.replace(/^B/, '');
    case 'anchored':
      return symbol.replace(/^A/, '');
    case 'eqx':
      return symbol.replace(/^EQ/, '');
    case 'robinhood':
    case 'dinari':
    case 'backpack':
      return symbol;
    default:
      return undefined;
  }
}

/** Funds by the ticker they follow, where the name does not say it ("SPY (bStocks Tokenized Stock)"). */
const TICKER_KINDS = {
  usa: 'SPY IVV VOO SPYM SPLG QQQ QQQM VTI ITOT SCHB SCHX RSP IWM IWB IWF IWD DIA MDY IJH IJR VUG VTV SCHD SPMO MTUM QUAL USMV VIG DGRO NOBL OEF',
  world: 'URTH ACWI VT IOO EFA IEFA VEA VXUS',
  regions: 'EEM IEMG VWO FXI MCHI KWEB EWJ EWY EWT EWZ EWG EWU INDA KSTR',
  bonds: 'SGOV BIL SHV TLT IEF SHY AGG BND TIP LQD HYG',
};
const TICKER_KIND = new Map(Object.entries(TICKER_KINDS).flatMap(([kind, list]) => list.split(' ').map((ticker) => [ticker, kind])));

function kindOf(coin, ticker) {
  const name = coin.name.toLowerCase();
  const categories = categoriesOf.get(coin.id) ?? new Set();
  if (/miners|rare earth|uranium|copper|commodit|emerald|agricult|\bmetals?\b/.test(name)) return 'commodities';
  if (ticker && TICKER_KIND.has(ticker)) return TICKER_KIND.get(ticker);
  if (categories.has('tokenized-gold')) return 'gold';
  if (categories.has('tokenized-silver')) return 'silver';
  if (categories.has('tokenized-uranium')) return 'commodities';
  if (/gold/.test(name) || coin.symbol.toLowerCase() === 'paxg' || coin.symbol.toLowerCase().startsWith('xau')) return 'gold';
  if (/silver/.test(name) || ['kag', 'xagm'].includes(coin.symbol.toLowerCase())) return 'silver';
  if (/platinum|palladium/.test(name)) return 'pgm';
  if (/\boil\b|brent|natural gas/.test(name)) return 'energy';
  if (categories.has('tokenized-commodities') && !FUND.test(coin.name)) return 'commodities';
  if (/bitcoin|ethereum|\bether\b|crypto/.test(name)) return 'crypto';
  if (/bond|treasury|t-bill|tips|clo\b|income|floating rate|aggregate|money market|high yield|\bib01\b|\bibta\b|\$ treasury/.test(name)) return 'bonds';
  if (/\bworld\b|acwi|eafe|total international|ex-us/.test(name)) return 'world';
  if (/emerging|china|japan|korea|taiwan|brazil|india|star market|country rotation|international/.test(name)) return 'regions';
  if (/s&p 500|sp500|s&p500|nasdaq|qqq|russell|total stock|total us|total market|mid ?cap|small[- ]cap|large cap|dow jones|value etf|growth|dividend|factor|momentum|core s&p|us equity|vanguard xstock|sharia/.test(name)) return 'usa';
  return 'sectors';
}

// ------------------------------------------------------------------ addresses on the chains of the app

const entries = [];
for (const coin of coins.values()) {
  if (LEFT_OUT.has(coin.id) || LEVERAGED.test(coin.name) || /^wrapped /i.test(coin.name)) continue;
  const chains = [];
  for (const [platform, address] of Object.entries(platforms.get(coin.id) ?? {})) {
    const chain = CHAINS[platform];
    if (chain && /^0x[0-9a-fA-F]{40}$/.test(address ?? '')) chains.push({ ...chain, address: address.toLowerCase() });
  }
  if (!chains.length) continue;
  const issuer = issuerOf(coin);
  const ticker = tickerOf(coin, issuer);
  entries.push({ coin, issuer, kind: kindOf(coin, ticker), ticker, chains });
}

// ------------------------------------------------------------------ liquidity on DEXes (GeckoTerminal)

const byNetwork = new Map();
for (const entry of entries) for (const chain of entry.chains) byNetwork.set(chain.network, [...(byNetwork.get(chain.network) ?? []), chain.address]);
const market = new Map();
for (const [network, addresses] of byNetwork) {
  const unique = [...new Set(addresses)].sort();
  for (let start = 0; start < unique.length; start += 30) {
    const part = unique.slice(start, start + 30);
    const body = await cached(
      `gt-${network}-${start / 30}.json`,
      `https://api.geckoterminal.com/api/v2/networks/${network}/tokens/multi/${part.join(',')}?include=top_pools`,
      6_000,
    );
    const pools = new Map((body.included ?? []).map((pool) => [pool.id, pool]));
    for (const token of body.data ?? []) {
      const a = token.attributes;
      const top = (token.relationships?.top_pools?.data ?? []).map((ref) => pools.get(ref.id)).find(Boolean);
      market.set(`${network}:${a.address.toLowerCase()}`, {
        symbol: a.symbol,
        reserve: Number(a.total_reserve_in_usd) || 0,
        volume: Number(a.volume_usd?.h24) || 0,
        price: Number(a.price_usd) || undefined,
        dex: top?.relationships?.dex?.data?.id,
      });
    }
  }
}

// ------------------------------------------------------------------ write

const rounded = (value) => (value >= 1000 ? Math.round(value) : Math.round(value * 100) / 100);
const out = entries
  .map(({ coin, issuer, kind, ticker, chains }) => {
    const listed = chains.map((chain) => ({ chain, live: market.get(`${chain.network}:${chain.address}`) }));
    // GeckoTerminal mostly has the symbol as the contract writes it ("SPYon"), CoinGecko in small letters; all small
    // letters is upper case, Ondo's "on" stays small
    const written = listed.map(({ live }) => live?.symbol).find((s) => s && s.toLowerCase() === coin.symbol.toLowerCase() && /[A-Z]/.test(s));
    const symbol = written ?? (issuer === 'ondo' && /on$/i.test(coin.symbol) ? `${coin.symbol.slice(0, -2).toUpperCase()}on` : coin.symbol.toUpperCase());
    const image = /\/coins\/images\/(\d+\/)(?:thumb|small|large)\/([^?]+)/.exec(coin.image ?? '');
    return {
      id: coin.id,
      symbol,
      name: coin.name.replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(),
      issuer,
      kind,
      ...(ticker ? { ticker } : {}),
      ...(coin.market_cap ? { marketCapUsd: Math.round(coin.market_cap) } : {}),
      ...(image ? { image: `${image[1]}small/${image[2]}` } : {}),
      chains: listed
        .map(({ chain, live }) => ({
          chainId: chain.chainId,
          address: chain.address,
          liquidityUsd: rounded(live?.reserve ?? 0),
          ...(live?.volume ? { volumeUsd: rounded(live.volume) } : {}),
        }))
        .sort((a, b) => b.liquidityUsd - a.liquidityUsd),
    };
  })
  .sort((a, b) => Math.max(...b.chains.map((c) => c.liquidityUsd)) - Math.max(...a.chains.map((c) => c.liquidityUsd)) || a.id.localeCompare(b.id));

const today = new Date().toISOString().slice(0, 10);
writeFileSync(
  OUT,
  `// Generated by scripts/rwa-katalog.mjs on ${today} from CoinGecko (categories, addresses) and GeckoTerminal\n` +
    `// (liquidity on DEXes at that time). Do not edit by hand: run the script again.\n` +
    `import type { RwaToken } from './rwa.ts';\n\n` +
    `export const RWA_SNAPSHOT_DATE = '${today}';\n\n` +
    `export const RWA_TOKENS: readonly RwaToken[] = ${JSON.stringify(out, null, 1).replace(/\n\s*/g, ' ').replace(/\{ "id"/g, '\n  { "id"')};\n`,
);
const kinds = {};
for (const entry of out) kinds[entry.kind] = (kinds[entry.kind] ?? 0) + 1;
console.log(`${out.length} Token geschrieben (${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ')}), davon ${out.filter((e) => e.chains[0].liquidityUsd >= 10_000).length} mit mindestens 10 Tsd. $ Liquidität`);
