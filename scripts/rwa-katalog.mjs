// Writes src/rwa-data.ts: tokenized ETFs, index tokens (baskets of coins or stocks), precious metals and commodities
// on the chains of the app, with their contract addresses and a snapshot of their liquidity on DEXes. Sources:
// CoinGecko's categories and its whole list of coins (with the addresses of each coin on every chain: the categories
// miss many funds of the issuers), Robinhood's token factory on Robinhood Chain and Coinbase's contract on Base (their
// funds CoinGecko does not list yet; scripts/robinhood-tokens.mjs, scripts/coinbase-tokens.mjs), the directory of pools
// (the funds of every issuer it has learned, proven at the issuers' contracts; scripts/gelernte-token.ts),
// DexScreener (liquidity and volume of the tokens on DEXes, every pool of each token, the liquidity on Solana;
// scripts/dexscreener.mjs), the pools' own contracts (which of them the bot can manage, scripts/rwa-pools.ts) and the
// index tokens' own contracts (what their basket holds: Reserve's folios, Index Coop's sets), read over public RPCs, and
// Jupiter's list of verified tokens (funds and metals that exist on Solana only; scripts/jupiter.mjs), DefiLlama's
// pools (the wrapped xStocks, and the liquidity on X Layer, which DexScreener does not know; scripts/wrapped-xstocks.mjs),
// and a few tokens entered by hand (scripts/weitere-token.mjs).
//
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/rwa-katalog.mjs [--nur-neue] [cache-folder]
//
// --nur-neue: only adds the funds the two issuers' chains have and the catalog has not, with their pools, corrects the
// liquidity of those whose pools do not count (against a token nobody knows, or with hardly any of the fund in them:
// src/screener.ts), and enters every pool the listed ones got since; everything else stays as it is (quick, and needs no
// CoinGecko).
// (tsx: the pool check uses the app's DEX code from src/.) Needs api.coingecko.com, api.dexscreener.com and the RPCs
// below. CoinGecko allows only a few requests a minute: the
// script waits between them and keeps every answer in the cache folder (default: a temporary folder), so a second run
// reads them from there (delete the folder for fresh data). scripts/token-liste.mjs shares the folder's answers.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RWA_POOLS as LAST_POOLS, RWA_TOKENS as LAST_TOKENS } from '../src/rwa-data.ts';
import { SOLANA_STOCKS } from '../src/solana-list-data.ts';
import { coinbaseTokens } from './coinbase-tokens.mjs';
import { dexscreenerTokens } from './dexscreener.mjs';
import { directoryOnSolana, directoryPools, directoryTokens, fundsForCatalog } from './gelernte-token.ts';
import { jupiterAssets } from './jupiter.mjs';
import { robinhoodTokens } from './robinhood-tokens.mjs';
import { FUND, PHYSICAL, isCompany, issuerOfCoin, leverageOf } from './rwa-namen.mjs';
import { readBaskets } from './rwa-koerbe.mjs';
import { checkPools } from './rwa-pools.ts';
import { solanaPools } from './solana-pools.ts';
import { quietPools } from './stille-pools.ts';
import { HAND_BASKETS_AT, HAND_TOKENS } from './weitere-token.mjs';
import { llamaLiquidity, wrappedXstocks } from './wrapped-xstocks.mjs';

/** Only the funds of Robinhood's and Coinbase's own chains the catalog does not have yet. */
const ONLY_NEW = process.argv.includes('--nur-neue');
const CACHE = process.argv.slice(2).find((argument) => !argument.startsWith('--')) ?? join(tmpdir(), 'rwa-katalog');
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
  'x-layer': { chainId: '196', network: 'x-layer' },
  mantle: { chainId: '5000', network: 'mantle' },
  hyperevm: { chainId: '999', network: 'hyperevm' },
};

/** Public RPCs of the chains whose pools are checked (rwa-pools.ts). */
const RPCS = {
  8453: 'https://mainnet.base.org',
  1: 'https://ethereum-rpc.publicnode.com',
  56: 'https://bsc-rpc.publicnode.com',
  42161: 'https://arb1.arbitrum.io/rpc',
  4663: 'https://rpc.mainnet.chain.robinhood.com',
  57073: 'https://rpc-gel.inkonchain.com',
};
/** Pools of the tokens from this liquidity on are checked and kept for the pool finder (RWA_POOLS). */
const POOL_MIN_USD = 1_000;

/** Categories whose coins are all taken (unless left out below). */
const CATEGORIES = [
  'tokenized-exchange-traded-funds-etfs',
  'tokenized-exchange-traded-product-etps',
  'tokenized-commodity-exchange-traded-products-etps',
  'tokenized-closed-end-funds-cefs',
  'tokenized-gold',
  'tokenized-silver',
  'tokenized-commodities',
  'tokenized-uranium',
];
/** Issuers' categories: only their funds are taken (they also hold single stocks). */
const ISSUER_CATEGORIES = [
  'ondo-tokenized-assets',
  'xstocks-ecosystem',
  'robinhood-chain-stocks-ecosystem',
  'bstocks-ecosystem',
  'anchored-ecosystem',
  'reality-ecosystem',
  'dinari-ecosystem',
  'backpack-securities-ecosystem',
  'wisdomtree-ecosystem',
  'superstate-ecosystem',
  'tokenized-stock',
];
/** Index tokens: baskets of coins (and a few of stocks). */
const INDEX_CATEGORIES = ['index-coin', 'reserve-ecosystem'];
/**
 * Tokens CoinGecko keeps in no category above: Backed's tokens of UCITS funds (the ETFs of European brokers) and the
 * index tokens with a known basket.
 */
const EXTRA_IDS = [
  'backed-cspx-core-s-p-500',
  'backed-ib01-treasury-bond-0-1yr',
  'backed-ibta-treasury-bond-1-3yr',
  'backed-erna-bond',
  'backed-ernx-bond',
  'backed-govies-0-6-months-euro',
  'backed-high-high-yield-corp-bond',
  'backed-swiss-domestic-government-bond-0-3',
  'backed-zpr1-1-3-month-t-bill',
  'global-x-dax-germany-xstock',
  'ishares-msci-france-xstock',
  'ishares-msci-germany-xstock',
  'ishares-msci-united-kingdom-xstock',
  'spdr-euro-stoxx-50-xstock',
  'vanguard-ftse-europe-etf-xstock',
  // gold and platinum tokens CoinGecko keeps in no category: PAXGy (PAXG that earns), Unitas Gold (XGLD, a pool with
  // XAUt on BNB Chain), Gram Platinum
  'paxgy',
  'unitas-gold',
  'gram-platinum',
  // Centrifuge's freely traded shares of two funds of Janus Henderson (S&P 500, CLOs), Theo's fund of short US
  // government bonds, Etherfuse's government bonds of Mexico and Brazil, Ondo's note on US government bonds, crude oil
  'defi-janus-henderson-anemoy-s-p500-fund-token',
  'defi-janus-henderson-anemoy-aaa-clo-fund',
  'theo-short-duration-us-treasury-fund',
  'cetes',
  'etherfuse-tesouro',
  'ondo-us-dollar-yield',
  'energy-substantiation-wti-crude-oil',
  // Centrifuge's freely traded share of New York Life's fund of US high-yield bonds
  'hyb-derwa',
];

/**
 * Index tokens: their issuer and what they count as (what they hold: rwa-koerbe.mjs). Others of the index categories
 * count as baskets of coins without a basket read.
 */
const INDEX = {
  'cf-large-cap-index': { issuer: 'reserve', kind: 'index' },
  'coinmarketcap-20-index-dtf': { issuer: 'reserve', kind: 'index' },
  'bloomberg-galaxy-crypto-index': { issuer: 'reserve', kind: 'index' },
  'reserve-magnificent-7-dtf': { issuer: 'reserve', kind: 'usa' },
  'reserve-ai-infrastructure-dtf': { issuer: 'reserve', kind: 'sectors' },
  'reserve-ai-power-dtf': { issuer: 'reserve', kind: 'sectors' },
  'reserve-ai-photonics-dtf': { issuer: 'reserve', kind: 'sectors' },
  'reserve-robotics-dtf': { issuer: 'reserve', kind: 'sectors' },
  'reserve-ai-capacity-and-neocloud-dtf': { issuer: 'reserve', kind: 'sectors' },
  'defipulse-index': { issuer: 'indexcoop', kind: 'index' },
  'metaverse-index': { issuer: 'indexcoop', kind: 'index' },
  'bankless-bed-index': { issuer: 'indexcoop', kind: 'index' },
  'index-avalanche-defi': { issuer: 'indexcoop', kind: 'index' },
  'alongside-crypto-market-index': { issuer: 'alongside', kind: 'index' },
  'mag7-ssi': { issuer: 'sosovalue', kind: 'index' },
  'defi-ssi': { issuer: 'sosovalue', kind: 'index' },
  'meme-ssi': { issuer: 'sosovalue', kind: 'index' },
  'dynamic-crypto-index': { issuer: 'other', kind: 'index' },
  'ondo-magnificent-7-and-crypto-portfolio': { issuer: 'ondo', kind: 'index' },
};
/** Tokens of the index categories that hold no basket (governance tokens, stablecoins, yield tokens). */
const NOT_INDEX = /^(index-cooperative|reserve-rights-token|electronic-usd|reserve|eth-plus|hyusd|bsdeth|usd3|rsr|ethplus|.*-dao)$/;

/** CoinGecko ids that are no commodity or fund (tokens of platforms, memes, unclear prices). */
const LEFT_OUT = new Set(['brickken', 'labs-on-gold', 'bingold-token', 'gold-dao', 'jersey-mike-s-subs-xstock', 'fundrise-innovation-fund-llc-xstock']);

/** Funds that changed name and ticker: the search still finds the old ones. */
const RENAMED = {
  // 21Shares ended ARK's part on 15.12.2026: "ARK 21Shares Bitcoin ETF" (ARKB) is "21Shares Bitcoin ETF" (TBIT)
  ARKB: { ticker: 'TBIT', provider: '21Shares', name: (name) => name.replace(/ARK\s*21\s*(Shares)?\s*Bitcoin ETF/i, '21Shares Bitcoin ETF') },
};

/** An answer from the cache folder, else read from `url` (or by the function given instead) and kept there. */
async function cached(name, url, waitMs, init) {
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
    const response = await fetch(url, { headers: { accept: 'application/json' }, ...init });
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

const hashOf = (text) => createHash('sha1').update(text).digest('hex').slice(0, 12);

const coinList = ONLY_NEW ? [] : await cached('cg-coins-list.json', 'https://api.coingecko.com/api/v3/coins/list?include_platform=true', 0);
const platforms = new Map(coinList.map((coin) => [coin.id, coin.platforms ?? {}]));

/** All coins of a category (250 a page). */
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

const coins = new Map();
/** The categories each coin was found in (CoinGecko's "tokenized-gold" says more than a name like "GDollar"). */
const categoriesOf = new Map();
const found = (coin, id) => {
  coins.set(coin.id, coin);
  categoriesOf.set(coin.id, new Set([...(categoriesOf.get(coin.id) ?? []), id]));
};
for (const id of CATEGORIES) for (const coin of await category(id)) found(coin, id);
for (const id of ISSUER_CATEGORIES) for (const coin of await category(id)) if (FUND.test(coin.name) && !coins.has(coin.id)) found(coin, id);
/** Of CoinGecko's index category only what is a basket by its name (it also holds platform tokens like SOSO). */
const BASKET_NAME = /\b(index|dtf|basket)\b|\.ssi$/i;
for (const id of INDEX_CATEGORIES) {
  for (const coin of await category(id)) {
    if (NOT_INDEX.test(coin.id)) continue;
    if (INDEX[coin.id] || (id === 'index-coin' && (BASKET_NAME.test(coin.name) || /\.ssi$/i.test(coin.symbol)))) found(coin, 'index');
  }
}
/** Funds of the issuers in CoinGecko's whole list that no category above holds (by name, on a chain of the app). */
const listed = coinList.filter((coin) => {
  if (coins.has(coin.id) || LEFT_OUT.has(coin.id)) return false;
  const name = coin.name.replace(/&amp;/g, '&');
  if (!issuerOfCoin(coin) || !(FUND.test(name) || PHYSICAL.test(name) || leverageOf(name) !== undefined) || isCompany(name)) return false;
  return Object.entries(coin.platforms ?? {}).some(([platform, address]) => (CHAINS[platform] || platform === 'solana') && address);
});
console.log(`Aus der ganzen Liste: ${listed.length} Fonds ohne Kategorie`);
const extraIds = ONLY_NEW ? [] : [...new Set([...EXTRA_IDS, ...Object.keys(INDEX), ...listed.map((coin) => coin.id)])].filter((id) => !coins.has(id));
for (let start = 0; start < extraIds.length; start += 100) {
  const part = extraIds.slice(start, start + 100);
  const list = await cached(
    `cg-ids-${hashOf(part.join(','))}.json`,
    `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${part.join(',')}&per_page=250`,
    25_000,
  );
  for (const coin of list) found(coin, INDEX[coin.id] ? 'index' : 'extra');
}

// ------------------------------------------------------------------ issuer, kind, provider and the fund's ticker

function issuerOf(coin) {
  if (INDEX[coin.id]) return INDEX[coin.id].issuer;
  const name = coin.name;
  const symbol = coin.symbol.toLowerCase();
  if (coin.id === 'ondo-us-dollar-yield') return 'ondo-usdy';
  const said = issuerOfCoin(coin);
  if (said) return said;
  if (/ondo/i.test(name)) return 'ondo';
  if (/xstock/i.test(name)) return 'xstocks';
  if (/coinbase tokenized/i.test(name)) return 'coinbase';
  if (/robinhood/i.test(name) && !/^robinhood markets\b|^robinhood \(/i.test(name)) return 'robinhood';
  if (/bstocks/i.test(name)) return 'bstocks';
  if (/dinari/i.test(name)) return 'dinari';
  if (/reality/i.test(name)) return 'reality';
  if (/^backed /i.test(name)) return 'backed';
  if (/st0x/i.test(name)) return 'st0x';
  if (/anchored|astock/i.test(name)) return 'anchored';
  if (/backpack/i.test(name)) return 'backpack';
  if (/\beqx\b/i.test(name)) return 'eqx';
  if (/\bdtf\b|^reserve /i.test(name)) return 'reserve';
  if (/anemoy|\bderwa\b/i.test(`${name} ${coin.id}`)) return 'centrifuge';
  if (/^theo short/i.test(name)) return 'theo';
  if (/etherfuse/i.test(name)) return 'etherfuse';
  if (/index coop|defi pulse|metaverse index|bankless .*index/i.test(name)) return 'indexcoop';
  if (/\.ssi$/i.test(symbol)) return 'sosovalue';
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
  // Ondo's note on US government bonds follows no fund
  if (coin.id === 'ondo-us-dollar-yield') return undefined;
  const symbol = coin.symbol.toUpperCase();
  switch (issuer) {
    case 'ondo':
      return symbol.replace(/ON$/, '');
    case 'xstocks':
      // (the wrapped ones are written "wSPYx"; CoinGecko's small letters say nothing: "wmtx" is Walmart)
      return coin.symbol.replace(/^w(?=[A-Z])/, '').replace(/x$/i, '').toUpperCase();
    case 'bstocks':
      return symbol.replace(/B$/, '');
    case 'coinbase':
      return symbol.replace(/C$/, '');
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
  // JEPQ, JEPI, IQQQ, DIVO and INCE hold stocks, whatever "Income" in their names says: no bonds
  usa: 'SPY IVV VOO UVXY VIXY SVXY SPYM SPLG QQQ QQQM VTI ITOT SCHB SCHX RSP IWM IWB IWF IWD DIA MDY IJH IJR VUG VTV SCHD SPMO MTUM QUAL USMV VIG DGRO NOBL OEF CSPX JEPQ JEPI IQQQ DIVO INCE USPX SPYSHIELD',
  world: 'URTH ACWI VT IOO EFA IEFA VEA VXUS SCHF',
  europe: 'VGK FEZ EZU IEV IEUR HEDJ EWG EWQ EWU EWI EWP EWL EWN EWD EUFN DAX FLGR',
  regions: 'EEM IEMG VWO FXI MCHI KWEB EWJ EWY EWT EWZ INDA KSTR ARGT ECH',
  bonds: 'SGOV BIL SHV TLT IEF SHY AGG BND TIP LQD HYG IB01 IBTA ERNA ERNX C3M HIGH CSBGC3 ZPR1 SPSK BOXX TBLL SRLN BRTR',
  // options on single stocks (MSTY: on Strategy) and other bets, whatever "Income" in their names says
  sectors: 'MSTY YMAX KWIN SPRE',
  commodities: 'PDBC WEAT BWET',
  // Hashdex' Bitcoin fund, named after its trust ("Hashdex Commodities Trust")
  crypto: 'DEFI',
};
const TICKER_KIND = new Map(Object.entries(TICKER_KINDS).flatMap(([kind, list]) => list.split(' ').map((ticker) => [ticker, kind])));

const KIND_BY_ID = {
  'defi-janus-henderson-anemoy-s-p500-fund-token': 'usa',
  'ondo-us-dollar-yield': 'bonds',
  cetes: 'bonds',
  'etherfuse-tesouro': 'bonds',
  'energy-substantiation-wti-crude-oil': 'energy',
  'hyb-derwa': 'bonds',
};

function kindOf(coin, ticker) {
  if (KIND_BY_ID[coin.id]) return KIND_BY_ID[coin.id];
  if (INDEX[coin.id]) return INDEX[coin.id].kind;
  const name = coin.name.toLowerCase();
  const categories = categoriesOf.get(coin.id) ?? new Set();
  if (categories.has('index')) return 'index';
  if (ticker && TICKER_KIND.has(ticker)) return TICKER_KIND.get(ticker);
  if (/miners|rare earth|uranium|copper|commodit|emerald|agricult|\bmetals?\b/.test(name)) return 'commodities';
  if (categories.has('tokenized-gold')) return 'gold';
  if (categories.has('tokenized-silver')) return 'silver';
  if (categories.has('tokenized-uranium')) return 'commodities';
  if (/gold/.test(name) || coin.symbol.toLowerCase().startsWith('paxg') || coin.symbol.toLowerCase().startsWith('xau')) return 'gold';
  if (/silver/.test(name) || ['kag', 'xagm'].includes(coin.symbol.toLowerCase())) return 'silver';
  if (/platinum|palladium/.test(name)) return 'pgm';
  if (/precious metals/.test(name)) return 'gold';
  if (/\boil\b|brent|natural gas/.test(name)) return 'energy';
  if (categories.has('tokenized-commodities') && !FUND.test(coin.name)) return 'commodities';
  if (/bitcoin|ethereum|\bether\b|crypto|solana|\bxrp\b/.test(name)) return 'crypto';
  if (/bond|treasury|t-bill|tips|clo\b|income|floating rate|aggregate|money market|high yield|govies|\$ treasury/.test(name)) return 'bonds';
  if (/europe|euro stoxx|eurozone|germany|\bdax\b|france|united kingdom|\buk\b|italy|spain|switzerland|netherlands|sweden/.test(name)) return 'europe';
  if (/\bworld\b|acwi|eafe|total international|ex-us/.test(name)) return 'world';
  if (/emerging|china|japan|korea|taiwan|brazil|india|star market|country rotation|international/.test(name)) return 'regions';
  if (/s&p 500|sp500|s&p500|nasdaq|qqq|russell|total stock|total us|total market|mid ?cap|small[- ]cap|large cap|dow jones|value etf|growth|dividend|factor|momentum|core s&p|us equity|vanguard xstock|sharia/.test(name)) return 'usa';
  return 'sectors';
}

/** Who runs the fund ("iShares"), from the name or the ticker. */
const PROVIDER_NAMES = [
  [/ishares|blackrock/i, 'iShares'],
  [/spdr|select sector|state street/i, 'SPDR'],
  [/vanguard/i, 'Vanguard'],
  [/invesco|powershares/i, 'Invesco'],
  [/21\s*shares/i, '21Shares'],
  [/\bark\b/i, 'ARK'],
  [/vaneck/i, 'VanEck'],
  [/global x/i, 'Global X'],
  [/wisdomtree/i, 'WisdomTree'],
  [/schwab/i, 'Schwab'],
  [/proshares/i, 'ProShares'],
  [/franklin/i, 'Franklin Templeton'],
  [/fidelity/i, 'Fidelity'],
  [/grayscale/i, 'Grayscale'],
  [/bitwise/i, 'Bitwise'],
  [/amundi/i, 'Amundi'],
  [/xtrackers/i, 'Xtrackers'],
  [/j\.?p\.? ?morgan/i, 'JPMorgan'],
  [/pimco/i, 'PIMCO'],
  [/sprott/i, 'Sprott'],
  [/first trust/i, 'First Trust'],
  [/janus/i, 'Janus Henderson'],
  [/t\.? ?rowe/i, 'T. Rowe Price'],
  [/united states (oil|natural gas|copper|brent)|uscf|us copper/i, 'USCF'],
  [/direxion/i, 'Direxion'],
  [/defiance/i, 'Defiance'],
  [/roundhill/i, 'Roundhill'],
  [/yieldmax/i, 'YieldMax'],
  [/dimensional/i, 'Dimensional'],
  [/kraneshares/i, 'KraneShares'],
  [/pacer/i, 'Pacer'],
  [/goldman/i, 'Goldman Sachs'],
  [/coinshares/i, 'CoinShares'],
  [/abrdn|aberdeen/i, 'abrdn'],
  [/tema /i, 'Tema'],
];
const TICKER_PROVIDERS = {
  SPDR: 'SPY SPYM SPLG GLD GLDM DIA MDY XLK XLF XLE XLV XLY XLP XLI XLB XLU XLRE XLC SPDW SPEM KRE XBI XOP XME FEZ BIL SPMO ZPR1',
  iShares:
    'IVV IWM IWB IWF IWD IJH IJR EFA IEFA IEMG EEM EWJ EWY EWT EWZ EWG EWU EWQ EWI EWP EWL EWN EWD EZU IEV IEUR INDA MCHI FXI SLV IAU IBIT ETHA TLT IEF SHY AGG TIP LQD HYG SGOV SHV ITOT URTH ACWI IOO USMV MTUM QUAL OEF DGRO CSPX IB01 IBTA ERNA ERNX HIGH CSBGC3',
  Vanguard: 'VOO VTI VT VEA VWO VXUS VGK VUG VTV VIG BND VB VO VYM VNQ',
  Invesco: 'QQQ QQQM RSP DBC PDBC',
  Schwab: 'SCHB SCHX SCHD',
  '21Shares': 'TBIT ARKB',
  'Global X': 'DAX URA COPX',
  VanEck: 'GDX GDXJ SMH',
  Grayscale: 'GBTC ETHE',
  Fidelity: 'FBTC',
  Bitwise: 'BITB',
  ProShares: 'TQQQ SQQQ NOBL',
  USCF: 'USO UNG CPER BNO',
  'T. Rowe Price': 'TTEQ',
  KraneShares: 'KWEB KSTR',
  WisdomTree: 'HEDJ',
  // UCITS funds of Backed's tokens
  Amundi: 'C3M',
};
const TICKER_PROVIDER = new Map(
  Object.entries(TICKER_PROVIDERS).flatMap(([provider, list]) => list.split(' ').map((ticker) => [ticker, provider])),
);

function providerOf(coin, ticker, issuer) {
  if (issuer === 'reserve' || issuer === 'indexcoop' || issuer === 'alongside' || issuer === 'sosovalue') return undefined;
  for (const [pattern, provider] of PROVIDER_NAMES) if (pattern.test(coin.name)) return provider;
  return ticker ? TICKER_PROVIDER.get(ticker) : undefined;
}

// ------------------------------------------------------------------ addresses on the chains of the app

/** The token's mint on Solana. */
const solanaAddress = (coin) => {
  const address = coin.solana ?? platforms.get(coin.id)?.solana;
  return typeof address === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address) ? address : undefined;
};

/** The wrapped xStocks of a fund ('wSPYx'): what the pools on X Layer, Mantle and HyperEVM hold. */
const wrappedOf = new Map();
for (const wrapped of ONLY_NEW ? [] : await wrappedXstocks(cached, coinList)) wrappedOf.set(wrapped.coin, [...(wrappedOf.get(wrapped.coin) ?? []), wrapped]);

const entries = [];
for (const coin of coins.values()) {
  if (LEFT_OUT.has(coin.id) || /^wrapped /i.test(coin.name) || isCompany(coin.name.replace(/&amp;/g, '&'))) continue;
  const chains = [];
  for (const [platform, address] of Object.entries(platforms.get(coin.id) ?? {})) {
    const chain = CHAINS[platform];
    if (chain && /^0x[0-9a-fA-F]{40}$/.test(address ?? '')) chains.push({ ...chain, address: address.toLowerCase() });
  }
  for (const wrapped of wrappedOf.get(coin.id) ?? []) {
    const chain = Object.values(CHAINS).find((entry) => entry.chainId === wrapped.chainId);
    if (chain && !chains.some((entry) => entry.chainId === wrapped.chainId && entry.address === wrapped.address)) chains.push({ ...chain, address: wrapped.address, symbol: wrapped.symbol });
  }
  // a token only on Solana counts too (its liquidity there decides when the catalog is written)
  if (!chains.length && !solanaAddress(coin)) continue;
  const issuer = issuerOf(coin);
  let ticker = tickerOf(coin, issuer);
  let name = coin.name.replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  let formerly;
  let provider = providerOf(coin, ticker, issuer);
  const renamed = ticker && RENAMED[ticker];
  if (renamed) {
    formerly = ticker;
    ticker = renamed.ticker;
    provider = renamed.provider;
    name = renamed.name(name);
  }
  const kind = kindOf(coin, ticker);
  // Backed's bTokens follow UCITS funds (bCSPX: iShares Core S&P 500 UCITS ETF); single stocks are no funds
  const ucits = /ucits/i.test(coin.name) || (issuer === 'backed' && ticker !== undefined && TICKER_KIND.has(ticker));
  const leverage = leverageOf(name, ticker);
  entries.push({ coin, issuer, kind, ticker, name, formerly, provider, ucits, leverage, chains });
}

// ------------------------------------------------------------------ funds of Robinhood's factory and Coinbase's contract

/**
 * Robinhood's tokens on Robinhood Chain all come from one factory, Coinbase's on Base from one contract, and both can
 * be read there in full. CoinGecko lists new ones late (NASA, DRAM, JEPQ, BND and RVI were missing on 16.12.2026, all
 * of Coinbase's funds on 22.12.2026): the funds among them join from the chains.
 */
for (const { issuer, chain, name: place, read } of [
  { issuer: 'robinhood', chain: CHAINS.robinhood, name: 'Robinhood Chain', read: () => cached('robinhood-factory.json', robinhoodTokens) },
  // made, but none issued yet: nobody can hold one
  { issuer: 'coinbase', chain: CHAINS.base, name: 'Base (Coinbase)', read: async () => (await cached('coinbase-tokens.json', coinbaseTokens)).filter((token) => token.supply > 0) },
]) {
  const known = [...(ONLY_NEW ? LAST_TOKENS : []), ...entries].flatMap((entry) => entry.chains.filter((row) => row.chainId === chain.chainId).map((row) => row.address));
  const listed = new Set(known);
  let added = 0;
  try {
    for (const token of await read()) {
      // "Tema Space Innovators ETF • Robinhood Token": the fund by its name (single stocks are left out)
      const fund = token.name.replace(/\s*•\s*Robinhood Token$/i, '');
      if (listed.has(token.address) || !(FUND.test(fund) || leverageOf(fund) !== undefined) || isCompany(fund)) continue;
      const coin = { id: `${issuer === 'robinhood' ? 'robinhood-chain' : issuer}-${token.symbol.toLowerCase()}`, symbol: token.symbol, name: token.name };
      const ticker = tickerOf(coin, issuer);
      entries.push({
        coin,
        issuer,
        kind: kindOf(coin, ticker),
        ticker,
        name: token.name,
        provider: providerOf(coin, ticker, issuer),
        ucits: false,
        leverage: leverageOf(fund, ticker),
        fromChain: true,
        chains: [{ ...chain, address: token.address }],
      });
      listed.add(token.address);
      added++;
    }
    console.log(`${place}: ${added} Fonds dazu`);
  } catch (error) {
    // without the chain the catalog still has CoinGecko's tokens of the issuer
    console.error(`${place}: ${error.message}`);
  }
}

// ------------------------------------------------------------------ what none of these sources has

/** What the baskets entered by hand hold (their contracts tell it in no way read here). */
const handBaskets = new Map();
{
  const before = [...(ONLY_NEW ? LAST_TOKENS : []), ...entries];
  const known = new Set(before.flatMap((entry) => entry.chains.map((row) => `${row.chainId}:${row.address}`)));
  const ids = new Set(before.map((entry) => entry.id ?? entry.coin.id));
  for (const { id, symbol, name, issuer, provider: by, chains: contracts, solana, solanaIcon, group, basket } of HAND_TOKENS.filter((token) => token.kind !== 'stock')) {
    const chains = Object.entries(contracts).map(([chainId, address]) => ({ ...Object.values(CHAINS).find((chain) => chain.chainId === chainId), address }));
    if (ids.has(id) || chains.some((row) => known.has(`${row.chainId}:${row.address}`))) continue;
    // the symbol as the contract says it ("deHYB")
    const coin = { id, symbol, name, exact: true, ...(solana ? { solana } : {}), ...(solanaIcon ? { solanaIcon } : {}) };
    // a basket follows no fund ("MAG7", "GTA6" are no tickers)
    const ticker = basket ? undefined : tickerOf(coin, issuer);
    const provider = by ?? (basket ? undefined : providerOf(coin, ticker, issuer));
    entries.push({ coin, issuer, kind: group ?? kindOf(coin, ticker), ticker, name, provider, ucits: false, leverage: basket ? undefined : leverageOf(name, ticker), fromChain: true, chains });
    if (basket) handBaskets.set(id, { basket, basketAt: HAND_BASKETS_AT });
  }
}

// ------------------------------------------------------------------ what the directory of pools has learned since

{
  const rows = [...entries].map((entry) => ({ entry, symbol: entry.coin.symbol, issuer: entry.issuer, ticker: entry.ticker, chains: entry.chains.map(({ chainId, address }) => ({ chainId, address, liquidityUsd: 0 })) }));
  const { joined, fresh } = fundsForCatalog(await directoryTokens(), [...rows, ...LAST_TOKENS]);
  // (the catalog's own rows are written from: they get the chain, and its liquidity is read below like that of the others)
  for (const { fund, chain } of joined) (fund.entry?.chains ?? fund.chains).push(fund.entry ? { ...Object.values(CHAINS).find(({ chainId }) => chainId === chain.chainId), address: chain.address, symbol: chain.symbol } : chain);
  for (const { fund } of joined) fund.chains?.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  for (const { chainId, address, symbol, name, issuer, leverage } of fresh) {
    const coin = { id: `${issuer}-${symbol.toLowerCase()}`, symbol, name, exact: true };
    const ticker = tickerOf(coin, issuer);
    entries.push({ coin, issuer, kind: kindOf(coin, ticker), ticker, name, provider: providerOf(coin, ticker, issuer), ucits: false, leverage: leverage ?? leverageOf(name, ticker), fromChain: true, chains: [{ ...Object.values(CHAINS).find((chain) => chain.chainId === chainId), address }] });
  }
  console.log(`Pool-Verzeichnis: ${joined.length} Fonds auf einer Chain mehr, ${fresh.length} neu${[...joined.map(({ chain, fund }) => ` ${chain.symbol ?? fund.symbol} (${chain.chainId})`), ...fresh.map(({ symbol, chainId }) => ` ${symbol} (${chainId})`)].join()}`);
}

// ------------------------------------------------------------------ Solana: funds and metals only Jupiter lists

const jupiterLiquidity = new Map();
{
  const listed = new Set(entries.map((entry) => solanaAddress(entry.coin)).filter(Boolean));
  let added = 0;
  for (const asset of ONLY_NEW ? [] : await jupiterAssets(cached, POOL_MIN_USD)) {
    if (asset.kind === 'stock' || asset.kind === 'preipo') continue;
    jupiterLiquidity.set(asset.mint, asset.liquidityUsd);
    if (listed.has(asset.mint)) continue;
    const coin = { id: `solana-${asset.symbol.toLowerCase()}`, symbol: asset.symbol, name: asset.fullName, solana: asset.mint, solanaIcon: asset.icon, market_cap: asset.marketCapUsd };
    const ticker = asset.kind === 'fund' ? tickerOf(coin, asset.issuer) : undefined;
    entries.push({
      coin,
      issuer: asset.issuer,
      kind: kindOf(coin, ticker),
      ticker,
      name: asset.fullName,
      provider: providerOf(coin, ticker, asset.issuer),
      ucits: false,
      leverage: leverageOf(asset.name, ticker),
      fromChain: true,
      chains: [],
    });
    added++;
    console.log(`Solana (Jupiter): ${asset.symbol} ${asset.fullName} ${asset.liquidityUsd} $`);
  }
  console.log(`Solana: ${added} Fonds und Metalle dazu`);
}

// ------------------------------------------------------------------ liquidity on DEXes (DexScreener)

// only pools against tokens the app knows count, as far as they hold the fund: one with none but a pool against a
// made-up "DDD" is not traded
const byChain = new Map();
// (those of the last catalog too: what it has stays, see below)
for (const { chains } of [...entries, ...(ONLY_NEW ? [] : LAST_TOKENS)]) {
  for (const { chainId, address } of chains) if (!byChain.get(chainId)?.includes(address)) byChain.set(chainId, [...(byChain.get(chainId) ?? []), address]);
}
const market = new Map();
for (const [address, reserve] of ONLY_NEW ? [] : await llamaLiquidity(cached, 'Xlayer')) market.set(`196:${address}`, { reserve });
/** Every pool of the tokens from POOL_MIN_USD on (checked below). */
const screenedPairs = [];
for (const [chainId, addresses] of byChain) {
  for (const [address, token] of await dexscreenerTokens(cached, chainId, addresses)) {
    market.set(`${chainId}:${address}`, { symbol: token.symbol, reserve: token.known, volume: token.volume });
    for (const pair of token.pairs ?? []) if (pair.liquidityUsd >= POOL_MIN_USD) screenedPairs.push({ chainId, ...pair });
  }
}

// … and those DexScreener does not name: a pool nobody traded in for a day or two, and all of X Layer
await Promise.all(
  [...(ONLY_NEW ? [] : byChain)].map(async ([chainId, addresses]) => {
    const named = new Set(screenedPairs.filter((pair) => pair.chainId === chainId).map((pair) => pair.address.toLowerCase()));
    const quiet = await quietPools(chainId, addresses, named, POOL_MIN_USD).catch((error) => {
      console.error(`Pools ohne Handel auf ${chainId} nicht gelesen: ${error.message}`);
      return [];
    });
    if (quiet.length) console.log(`${chainId}: ${quiet.length} Pools ohne Handel, zusammen ${Math.round(quiet.reduce((sum, pool) => sum + pool.liquidityUsd, 0) / 1000)} Tsd. $`);
    const sums = new Map();
    for (const { address, token, liquidityUsd } of quiet) {
      screenedPairs.push({ chainId, address, dexId: '', labels: [], liquidityUsd });
      sums.set(token, (sums.get(token) ?? 0) + liquidityUsd);
    }
    for (const [token, usd] of sums) {
      const known = market.get(`${chainId}:${token}`);
      // (DefiLlama's sum on X Layer has them already)
      market.set(`${chainId}:${token}`, { ...known, reserve: chainId === '196' ? Math.max(known?.reserve ?? 0, usd) : (known?.reserve ?? 0) + usd });
    }
  }),
);

// … and those it leaves out because a token has more than the 30 pools it names (SPY on Robinhood Chain)
const named = new Set(screenedPairs.map(({ chainId, address }) => `${chainId}:${address.toLowerCase()}`));
let beyond = 0;
for (const { chainId, address, tokens, tvlUsd } of await directoryPools()) {
  if (tvlUsd < POOL_MIN_USD || named.has(`${chainId}:${address}`) || !tokens.some((token) => byChain.get(chainId)?.includes(token.toLowerCase()))) continue;
  screenedPairs.push({ chainId, address, dexId: '', labels: [], liquidityUsd: tvlUsd });
  beyond += 1;
}
console.log(`${beyond} Pools dazu aus dem Verzeichnis`);

/** The app reads the live numbers of tokens from this liquidity on (RWA_LIVE_MIN_USD in src/rwa.ts). */
const LIVE_MIN_USD = 1_000;
if (ONLY_NEW) {
  const rows = LAST_TOKENS.flatMap((token) => token.chains.map((chain) => ({ token, chain })));
  for (const chainId of new Set(rows.map(({ chain }) => chain.chainId))) {
    const here = rows.filter(({ chain }) => chain.chainId === chainId);
    // every pool of the tokens with one: new ones join the catalog's
    const tokens = await dexscreenerTokens(cached, chainId, here.map(({ chain }) => chain.address));
    for (const { token, chain } of here) {
      const live = tokens.get(chain.address);
      if (!live) continue;
      // those the catalog has were checked before
      for (const pair of live.pairs) if (pair.liquidityUsd >= POOL_MIN_USD && !LAST_POOLS.some((pool) => pool.chainId === chainId && pool.address === pair.address.toLowerCase())) screenedPairs.push({ chainId, ...pair });
      if (chain.liquidityUsd < LIVE_MIN_USD) {
        // the app reads the live numbers every hour only of tokens the catalog knows with a pool: one has opened since
        if (live.known < LIVE_MIN_USD) continue;
        console.log(`erster Pool auf ${chainId}: ${token.symbol} (${Math.round(live.known)} $)`);
        chain.liquidityUsd = Math.round(live.known);
        if (live.volume) chain.volumeUsd = Math.round(live.volume);
      } else if (live.known < LIVE_MIN_USD && live.liquidity >= LIVE_MIN_USD) {
        console.log(`kein echter Pool auf ${chainId}: ${token.symbol} (${Math.round(live.liquidity)} $, ${live.pairs.length} Pools)`);
        chain.liquidityUsd = Math.round(live.known);
        delete chain.volumeUsd;
      } else continue;
      token.chains.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
    }
  }
}

// ------------------------------------------------------------------ pools the bot can manage (checked on the chains)

const cachedPool = async (name, read) => {
  const file = join(CACHE, name);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const value = await read();
  writeFileSync(file, JSON.stringify(value));
  return value;
};
// fees above 3 % (some V4 pools ask up to 50 %) are traps: the pool finder leaves them out too (MAX_FEE)
const checked = (await checkPools(screenedPairs, RPCS, cachedPool)).filter((pool) => pool.fee <= 30_000);
// (a pool checked once stays the same contract, whatever lies in it today)
const kept = LAST_POOLS.filter((pool) => !checked.some((other) => other.chainId === pool.chainId && other.address === pool.address));
if (ONLY_NEW) {
  for (const pool of checked) console.log(`neuer Pool: ${pool.chainId} ${pool.dex} ${pool.address} ${pool.tokens.join('/')} ${pool.fee / 10_000} %`);
}
const pools = [...kept, ...checked].sort(
  (a, b) => a.chainId.localeCompare(b.chainId) || a.address.localeCompare(b.address),
);
console.log(`Pools: ${screenedPairs.length} ab ${POOL_MIN_USD} $ bei DexScreener, davon ${checked.length} für den Bot`);

// ------------------------------------------------------------------ Solana

/** Liquidity of the tokens on Solana by their mint address (case matters there): sum over pools, the DEXes. */
async function solanaLiquidity(addresses) {
  const out = new Map();
  const unique = [...new Set(addresses)].sort();
  for (let start = 0; start < unique.length; start += 30) {
    const part = unique.slice(start, start + 30);
    const pairs = await cached(`ds-tokens-solana-${hashOf(part.join(','))}.json`, `https://api.dexscreener.com/tokens/v1/solana/${part.join(',')}`, 250);
    for (const pair of Array.isArray(pairs) ? pairs : []) {
      for (const side of [pair.baseToken, pair.quoteToken]) {
        if (!part.includes(side?.address)) continue;
        const entry = out.get(side.address) ?? { liquidity: 0, dexes: new Set() };
        entry.liquidity += Number(pair.liquidity?.usd) || 0;
        if (pair.dexId) entry.dexes.add(pair.dexId);
        out.set(side.address, entry);
      }
    }
  }
  return out;
}
const solana = await solanaLiquidity([...entries.map((entry) => solanaAddress(entry.coin)), ...(ONLY_NEW ? [] : LAST_TOKENS).map((token) => token.solana?.address)].filter(Boolean));

// ------------------------------------------------------------------ baskets of index tokens (their contracts)

const today = new Date().toISOString().slice(0, 10);
const baskets = new Map(handBaskets);
for (const [id, basket] of await readBaskets(entries.map(({ coin, chains }) => ({ id: coin.id, chains })))) baskets.set(id, { basket, basketAt: today });

// ------------------------------------------------------------------ write

/** The symbol as the issuers write it, where no DEX knows the token ("vtx" -> "VTx", "bcspx" -> "bCSPX"). */
function writtenSymbol(symbol, issuer) {
  const upper = symbol.toUpperCase();
  if (issuer === 'ondo' && /on$/i.test(symbol)) return `${upper.slice(0, -2)}on`;
  if (issuer === 'xstocks' && /x$/i.test(symbol)) return `${upper.slice(0, -1)}x`;
  if (issuer === 'backed' && /^b/i.test(symbol)) return `b${upper.slice(1)}`;
  if (issuer === 'anchored' && /^a/i.test(symbol)) return `a${upper.slice(1)}`;
  if (issuer === 'reality' && /^r/i.test(symbol)) return `r${upper.slice(1)}`;
  if (issuer === 'coinbase' && /c$/i.test(symbol)) return `${upper.slice(0, -1)}c`;
  return upper;
}

/** The most liquidity of a token on one chain. */
const most = (token) => Math.max(token.solana?.liquidityUsd ?? 0, ...token.chains.map((chain) => chain.liquidityUsd));
const rounded = (value) => (value >= 1000 ? Math.round(value) : Math.round(value * 100) / 100);
const written = entries
  .map(({ coin, issuer, kind, ticker, name, formerly, provider, ucits, leverage, fromChain, chains }) => {
    const listed = chains.map((chain) => ({ chain, live: market.get(`${chain.chainId}:${chain.address}`) }));
    // GeckoTerminal mostly has the symbol as the contract writes it ("SPYon"), CoinGecko in small letters; all small
    // letters is upper case, Ondo's "on" stays small
    const onChain = listed.map(({ live }) => live?.symbol).find((s) => s && s.toLowerCase() === coin.symbol.toLowerCase() && /[A-Z]/.test(s));
    const symbol = onChain ?? (coin.exact ? coin.symbol : writtenSymbol(coin.symbol, issuer));
    const image = /\/coins\/images\/(\d+\/)(?:thumb|small|large)\/([^?]+)/.exec(coin.image ?? '');
    const basket = baskets.get(coin.id);
    const onSolana = solanaAddress(coin);
    const solanaLive = onSolana ? solana.get(onSolana) : undefined;
    const solanaUsd = onSolana ? Math.max(solanaLive?.liquidity ?? 0, jupiterLiquidity.get(onSolana) ?? 0) : 0;
    return {
      id: coin.id,
      symbol,
      name,
      issuer,
      kind,
      ...(ticker ? { ticker } : {}),
      ...(provider ? { provider } : {}),
      ...(ucits ? { ucits: true } : {}),
      ...(leverage !== undefined ? { leverage } : {}),
      ...(formerly ? { formerly } : {}),
      ...basket,
      ...(coin.market_cap ? { marketCapUsd: Math.round(coin.market_cap) } : {}),
      ...(image ? { image: `${image[1]}small/${image[2]}` } : {}),
      ...(coin.solanaIcon ? { solanaIcon: coin.solanaIcon } : {}),
      ...(fromChain ? { fromChain: true } : {}),
      // only where it trades there (most of the issuers' tokens exist on Solana without a pool)
      ...(onSolana && solanaUsd >= POOL_MIN_USD
        ? {
            solana: {
              address: onSolana,
              liquidityUsd: rounded(solanaUsd),
              ...(solanaLive?.dexes.size ? { dexes: [...solanaLive.dexes].sort() } : {}),
            },
          }
        : {}),
      chains: listed
        .map(({ chain, live }) => ({
          chainId: chain.chainId,
          address: chain.address,
          liquidityUsd: rounded(live?.reserve ?? 0),
          ...(live?.volume ? { volumeUsd: rounded(live.volume) } : {}),
          ...(chain.symbol && chain.symbol !== symbol ? { symbol: chain.symbol } : {}),
        }))
        .sort((a, b) => b.liquidityUsd - a.liquidityUsd)
        // one contract a chain, of an xStock and its wrapper both where both have a pool
        .filter((row, index, rows) => row.liquidityUsd >= POOL_MIN_USD || rows.findIndex((other) => other.chainId === row.chainId) === index),
    };
  })
  // a token only on Solana, and a leveraged fund (hundreds of them, almost none traded), only where it trades
  .filter((token) => (token.chains.length || token.solana) && (token.leverage === undefined || most(token) >= POOL_MIN_USD || lastOf(token)));
/**
 * The catalog of before stays: somebody may hold one of its tokens, and its names and groups were looked at by hand,
 * while CoinGecko's change from day to day (on 27.12.2026 a run of its own would have dropped twelve funds without a
 * pool that day, and called TLTc "TLTC"). A run adds to it and brings the numbers up to date.
 */
function merged() {
  const fresh = new Map(LAST_TOKENS.map((token) => [token.id, []]));
  const added = [];
  for (const token of written) (fresh.get(lastOf(token)?.id) ?? added).push(token);
  const places = (token) => token.chains.map((chain) => `${chain.chainId}:${chain.address}`);
  return [
    ...LAST_TOKENS.map((token) => {
      const [now, ...more] = fresh.get(token.id);
      const known = new Set(places(token));
      const chains = [...token.chains, ...[now, ...more].flatMap((entry) => entry?.chains ?? []).filter((chain) => !known.has(`${chain.chainId}:${chain.address}`))].map((chain) => {
        const live = market.get(`${chain.chainId}:${chain.address}`);
        const symbol = chain.symbol ?? now?.chains.find((entry) => entry.chainId === chain.chainId && entry.address === chain.address)?.symbol;
        return { chainId: chain.chainId, address: chain.address, liquidityUsd: rounded(live?.reserve ?? 0), ...(live?.volume ? { volumeUsd: rounded(live.volume) } : {}), ...(symbol ? { symbol } : {}) };
      });
      const mint = token.solana?.address;
      const usd = mint ? Math.max(solana.get(mint)?.liquidity ?? 0, jupiterLiquidity.get(mint) ?? 0) : 0;
      const there = mint ? { solana: now?.solana?.address === mint ? now.solana : { ...token.solana, liquidityUsd: rounded(usd) } } : now?.solana ? { solana: now.solana } : {};
      const { basket, basketAt } = now?.basket ? now : token;
      return {
        ...token,
        ...(basket ? { basket, basketAt } : {}),
        ...(now?.marketCapUsd ? { marketCapUsd: now.marketCapUsd } : {}),
        ...(token.image || !now?.image ? {} : { image: now.image }),
        ...there,
        chains: chains.sort((a, b) => b.liquidityUsd - a.liquidityUsd),
      };
    }),
    ...added,
  ];
}
/** The token of the last catalog at one of these addresses. */
function lastOf({ id, chains, solana: there }) {
  return (
    LAST_TOKENS.find((token) => (there && token.solana?.address === there.address) || token.chains.some((chain) => chains.some((row) => row.chainId === chain.chainId && row.address === chain.address))) ??
    LAST_TOKENS.find((token) => token.id === id)
  );
}
const out = (ONLY_NEW ? [...LAST_TOKENS, ...written] : merged()).sort((a, b) => most(b) - most(a) || a.id.localeCompare(b.id));
// a fund without a logo of its own gets that of another issuer's token on the same fund
const logos = new Map();
for (const token of out) if (token.ticker && token.image && !logos.has(token.ticker)) logos.set(token.ticker, token.image);
for (const token of written) if (token.ticker && !token.image && !token.solanaIcon && logos.has(token.ticker)) token.image = logos.get(token.ticker);

// ------------------------------------------------------------------ pools on Solana the app can open a position in

/** The other token of a pool that counts: SOL, dollars, euros, bitcoin, staked SOL, the catalog's own and stocks. */
const PARTNERS = [
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH',
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo',
  'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB',
  'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr',
  'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij',
  'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
];
const solanaMints = out.map((token) => token.solana?.address).filter(Boolean);
const solanaCatalogPools = await solanaPools(solanaMints, new Set([...PARTNERS, ...solanaMints, ...SOLANA_STOCKS.map((row) => row[0])]), POOL_MIN_USD, cached, await directoryOnSolana());
console.log(`Solana: ${solanaCatalogPools.length} Pools von ${solanaMints.length} Token`);

writeFileSync(
  OUT,
  `// Generated by scripts/rwa-katalog.mjs on ${today} from CoinGecko (categories, addresses), DexScreener (liquidity\n` +
    `// on DEXes and on Solana at that time, the tokens' pools), the pools' contracts (those the bot can manage) and the\n` +
    `// index tokens' contracts (baskets). Do not edit by hand: run the script again.\n` +
    `import type { RwaPool, RwaSolanaPool, RwaToken } from './rwa.ts';\n\n` +
    `export const RWA_SNAPSHOT_DATE = '${today}';\n\n` +
    `export const RWA_TOKENS: readonly RwaToken[] = ${JSON.stringify(out, null, 1).replace(/\n\s*/g, ' ').replace(/\{ "id"/g, '\n  { "id"')};\n\n` +
    `/** Pools of these tokens the bot can manage (checked on the chains), from ${POOL_MIN_USD} $ liquidity on. */\n` +
    `export const RWA_POOLS: readonly RwaPool[] = ${JSON.stringify(pools, null, 1).replace(/\n\s*/g, ' ').replace(/\{ "chainId"/g, '\n  { "chainId"')};\n\n` +
    `/** Pools of these tokens on Solana the app can open a position in, from ${POOL_MIN_USD} $ liquidity on. */\n` +
    `export const RWA_SOLANA_POOLS: readonly RwaSolanaPool[] = ${JSON.stringify(solanaCatalogPools, null, 1).replace(/\n\s*/g, ' ').replace(/\{ "address"/g, '\n  { "address"')};\n`,
);
const kinds = {};
for (const entry of out) kinds[entry.kind] = (kinds[entry.kind] ?? 0) + 1;
console.log(`Gehebelt: ${out.filter((e) => e.leverage !== undefined).map((e) => `${e.symbol} ${e.leverage}×`).join(', ')}`);
console.log(
  `${out.length} Token geschrieben (${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ')}), ` +
    `davon ${out.filter((e) => most(e) >= 10_000).length} mit mindestens 10 Tsd. $ Liquidität, ` +
    `${baskets.size} mit Korb, ${out.filter((e) => e.provider).length} mit Anbieter, ` +
    `${out.filter((e) => e.solana?.liquidityUsd).length} mit Liquidität auf Solana, ${pools.length} Pools für den Bot`,
);
