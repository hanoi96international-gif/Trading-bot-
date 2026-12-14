// Pool finder: the pools with the best yield for BTC, ETH, XRP and stablecoins on EVM chains. The data is the
// yields list of DefiLlama (yields.llama.fi/pools: one entry per pool of most DEXes, with TVL and APY), read and
// filtered on the phone.
import { CHAINS } from './chains.ts';

/** The list everything comes from (Yields.java reads it on Android). */
export const YIELDS_URL = 'https://yields.llama.fi/pools';
/** Pools with less money in them are left out (Yields.java filters the same). */
export const MIN_TVL_USD = 50_000;

/** One entry of the yields list, only the fields the finder uses (Yields.java keeps just these). */
export interface YieldPool {
  /** DefiLlama's id of the pool (its page: defillama.com/yields/pool/<id>). */
  pool: string;
  chain: string;
  /** Slug of the protocol, e.g. "aerodrome-slipstream", "uniswap-v3". */
  project: string;
  /** Tokens joined with "-", e.g. "WETH-USDC". */
  symbol: string;
  tvlUsd: number;
  apy?: number | null;
  apyBase?: number | null;
  apyReward?: number | null;
  apyMean30d?: number | null;
  volumeUsd1d?: number | null;
  /** "multi" for a pool of two or more tokens, "single" for lending and staking. */
  exposure?: string | null;
  /** Fee tier or kind of pool, e.g. "0.05%" or "CL100". */
  poolMeta?: string | null;
  outlier?: boolean | null;
}

export type PoolCategory = 'btc' | 'eth' | 'xrp' | 'stable';

export const CATEGORY_NAMES: Record<PoolCategory, string> = {
  btc: 'BTC',
  eth: 'ETH',
  xrp: 'XRP',
  stable: 'Stables',
};

export interface FinderPool {
  id: string;
  chain: string;
  project: string;
  /** Name of the DEX for people, e.g. "Aerodrome Slipstream". */
  dex: string;
  /** Tokens joined with "/". */
  pair: string;
  poolMeta?: string;
  categories: PoolCategory[];
  /** E.g. "BTC/Stable", "ETH/ETH", "USD/EUR". */
  kind: string;
  tvlUsd: number;
  /** Total APY in percent (fees and rewards). */
  apy: number;
  apyBase?: number;
  apyReward?: number;
  apyMean30d?: number;
  volumeUsd1d?: number;
  /** An Aero pool (aero.xyz, Slipstream) on a chain of the app: the bot can manage a position there today. */
  managed: boolean;
  /** Page of the pool at DefiLlama. */
  url: string;
}

/** EVM chains as DefiLlama names them. */
const EVM_CHAINS = new Set([
  'Ethereum',
  'Base',
  'Arbitrum',
  'Optimism',
  'Polygon',
  'Polygon zkEVM',
  'BSC',
  'Avalanche',
  'Linea',
  'Scroll',
  'zkSync Era',
  'Blast',
  'Mantle',
  'Mode',
  'Sonic',
  'Unichain',
  'Ink',
  'Gnosis',
  'xDai',
  'Celo',
  'Fraxtal',
  'Berachain',
  'Sei',
  'Hyperliquid L1',
  'HyperEVM',
  'Taiko',
  'Lisk',
  'Soneium',
  'Abstract',
  'Katana',
  'Plasma',
  'Monad',
  'MegaETH',
  'Flare',
  'Kava',
  'Fantom',
  'Cronos',
  'Metis',
  'Manta',
  'Zircuit',
  'Swellchain',
  'World Chain',
  'Corn',
  'Core',
  'Rootstock',
  'Moonbeam',
  'Arbitrum Nova',
  'Boba',
  'Zora',
  'Robinhood Chain',
  'Arc',
]);

/** Chain names of the app (chains.ts) by DefiLlama's name, where they differ. */
const APP_CHAIN_NAMES: Record<string, string> = { Optimism: 'OP Mainnet' };

/** Slug starts of DEXes (pools to provide liquidity to); vaults, lending and yield aggregators are left out. */
const DEX_PREFIXES = [
  'uniswap',
  'aerodrome',
  'velodrome',
  'aero-',
  'pancakeswap',
  'sushiswap',
  'sushi-',
  'camelot',
  'curve',
  'balancer',
  'trader-joe',
  'joe-',
  'ramses',
  'pharaoh',
  'thena',
  'quickswap',
  'kodiak',
  'shadow',
  'algebra',
  'maverick',
  'fluid-dex',
  'ekubo',
  'solidly',
  'equalizer',
  'lynex',
  'nile',
  'nuri',
  'etherex',
  'blackhole',
  'hyperswap',
  'project-x',
  'swapx',
  'beets',
  'wagmi',
  'baseswap',
  'alienbase',
  'swapbased',
  'kim-',
  'syncswap',
  'izumi',
  'iziswap',
  'dackieswap',
  'spookyswap',
  'zyberswap',
  'hydrex',
  'katana',
  'woofi',
];

const BTC = new Set([
  'BTC', 'WBTC', 'CBBTC', 'TBTC', 'BTCB', 'BTC.B', 'LBTC', 'SOLVBTC', 'XSOLVBTC', 'UNIBTC', 'EBTC', 'FBTC',
  'PUMPBTC', 'ENZOBTC', 'UBTC', 'KBTC', 'MBTC', 'IBTC', 'SBTC', 'BTCN', 'STBTC', 'OBTC', 'WBTC.E', 'TBTC.E',
  'BTC.E', 'LOMBARDBTC', 'BBTC', 'HBTC', 'WRBTC', 'RBTC',
]);
const ETH = new Set([
  'ETH', 'WETH', 'STETH', 'WSTETH', 'WEETH', 'EETH', 'CBETH', 'RETH', 'EZETH', 'RSETH', 'WRSETH', 'METH', 'CMETH',
  'SFRXETH', 'FRXETH', 'OETH', 'WOETH', 'SUPEROETHB', 'WSUPEROETHB', 'ETHX', 'OSETH', 'PUFETH', 'SWETH', 'ANKRETH',
  'WETH.E', 'AWETH', 'MSETH', 'BSDETH', 'YETH', 'TETH', 'WBETH', 'RSWETH', 'AGETH', 'LSETH', 'SUPERETH', 'WSUPERETH',
]);
const XRP = new Set(['XRP', 'WXRP', 'UXRP', 'CBXRP', 'XRPL', 'AXLXRP', 'FXRP']);
const USD = new Set([
  'USDC', 'USDT', 'DAI', 'USDBC', 'USDC.E', 'USDT.E', 'USDT0', 'USD₮0', 'USD₮', 'USDE', 'SUSDE', 'USDS', 'SUSDS',
  'CRVUSD', 'GHO', 'LUSD', 'BOLD', 'FRAX', 'FRXUSD', 'SFRXUSD', 'PYUSD', 'USD0', 'USD0++', 'RLUSD', 'USDG', 'USDX',
  'FDUSD', 'TUSD', 'USDP', 'MIM', 'DOLA', 'MUSD', 'USDZ', 'USDA', 'USD+', 'USDBC', 'AXLUSDC', 'BUSD', 'EUSD', 'MSUSD',
  'SCUSD', 'USDF', 'USDH', 'USDTB', 'AUSD', 'WUSDM', 'USDM', 'DEUSD', 'SDEUSD', 'RUSD', 'USR', 'USDO', 'CUSD',
  'USDL', 'YUSD', 'APXUSD', 'USDAI', 'SUSDAI', 'USDHL', 'FEUSD', 'USOL',
]);
const EUR = new Set(['EURC', 'EURE', 'EURA', 'AGEUR', 'EURS', 'EUROC', 'EURCV', 'EUROP', 'EURT', 'CEUR', 'EURR', 'EURI']);

type Asset = 'BTC' | 'ETH' | 'XRP' | 'USD' | 'EUR' | 'other';

function assetOf(symbol: string): Asset {
  const s = symbol.trim().toUpperCase();
  if (BTC.has(s)) return 'BTC';
  if (ETH.has(s)) return 'ETH';
  if (XRP.has(s)) return 'XRP';
  if (USD.has(s)) return 'USD';
  if (EUR.has(s)) return 'EUR';
  return 'other';
}

/** Tokens of a DefiLlama symbol ("WETH-USDC", sometimes with spaces or "/"). */
export function tokensOf(symbol: string): string[] {
  return symbol
    .split(/\s*[-/]\s*/)
    .map((token) => token.trim())
    .filter(Boolean);
}

function isEvm(chain: string): boolean {
  return EVM_CHAINS.has(chain);
}

function isDex(project: string): boolean {
  const slug = project.toLowerCase();
  return DEX_PREFIXES.some((prefix) => slug.startsWith(prefix) || slug === prefix.replace(/-$/, ''));
}

/** "aerodrome-slipstream" -> "Aerodrome Slipstream", "uniswap-v3" -> "Uniswap V3". */
export function dexName(project: string): string {
  return project
    .split('-')
    .map((part) => (/^v\d+$/i.test(part) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(' ');
}

function isAeroPool(pool: YieldPool): boolean {
  const slug = pool.project.toLowerCase();
  const aero = slug.startsWith('aerodrome') || slug.startsWith('velodrome') || slug === 'aero' || slug.startsWith('aero-');
  // only the concentrated pools (Slipstream): the bot manages ranges, not the old full-range pools
  const concentrated = /slipstream|-cl\b|-v3\b|-v4\b/.test(slug) || /^CL\d/i.test(pool.poolMeta ?? '');
  const appChain = APP_CHAIN_NAMES[pool.chain] ?? pool.chain;
  return aero && concentrated && CHAINS.some((chain) => chain.name === appChain);
}

const finite = (value: number | null | undefined): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** Category of a pool and a short description of its pair; undefined if it fits none of the categories. */
export function classify(symbol: string): { categories: PoolCategory[]; kind: string } | undefined {
  const tokens = tokensOf(symbol);
  if (tokens.length < 2) return undefined;
  const assets = tokens.map(assetOf);
  const categories: PoolCategory[] = [];
  if (assets.includes('BTC')) categories.push('btc');
  if (assets.includes('ETH')) categories.push('eth');
  if (assets.includes('XRP')) categories.push('xrp');
  if (assets.every((asset) => asset === 'USD' || asset === 'EUR')) categories.push('stable');
  if (!categories.length) return undefined;
  const label = (asset: Asset): string => {
    if (asset === 'USD' || asset === 'EUR') return categories.includes('stable') ? asset : 'Stable';
    return asset === 'other' ? 'Andere' : asset;
  };
  const labels = [...new Set(assets.map(label))].sort(kindOrder);
  return { categories, kind: labels.length === 1 ? `${labels[0]}/${labels[0]}` : labels.join('/') };
}

const KIND_ORDER = ['BTC', 'ETH', 'XRP', 'EUR', 'USD', 'Stable', 'Andere'];
function kindOrder(a: string, b: string): number {
  return KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b);
}

/**
 * The pools of the yields list the finder shows: liquidity pools of DEXes on EVM chains in one of the categories,
 * with at least MIN_TVL_USD and a known APY; DefiLlama's outliers (absurd APYs of tiny or broken pools) are left out.
 */
export function finderPools(list: readonly YieldPool[]): FinderPool[] {
  const result: FinderPool[] = [];
  for (const pool of list) {
    if (!pool || typeof pool.pool !== 'string' || typeof pool.symbol !== 'string' || typeof pool.project !== 'string') continue;
    if (pool.exposure && pool.exposure !== 'multi') continue;
    if (!isEvm(pool.chain) || !isDex(pool.project) || pool.outlier) continue;
    const tvl = finite(pool.tvlUsd);
    if (tvl === undefined || tvl < MIN_TVL_USD) continue;
    const apyBase = finite(pool.apyBase);
    const apyReward = finite(pool.apyReward);
    const apy = finite(pool.apy) ?? (apyBase !== undefined || apyReward !== undefined ? (apyBase ?? 0) + (apyReward ?? 0) : undefined);
    if (apy === undefined || apy < 0) continue;
    const kind = classify(pool.symbol);
    if (!kind) continue;
    result.push({
      id: pool.pool,
      chain: pool.chain,
      project: pool.project,
      dex: dexName(pool.project),
      pair: tokensOf(pool.symbol).join('/'),
      poolMeta: pool.poolMeta ?? undefined,
      categories: kind.categories,
      kind: kind.kind,
      tvlUsd: tvl,
      apy,
      apyBase,
      apyReward,
      apyMean30d: finite(pool.apyMean30d),
      volumeUsd1d: finite(pool.volumeUsd1d),
      managed: isAeroPool(pool),
      url: `https://defillama.com/yields/pool/${encodeURIComponent(pool.pool)}`,
    });
  }
  return result;
}

export type PoolSort = 'apy' | 'apy30' | 'tvl';

export interface PoolFilter {
  category: PoolCategory;
  /** DefiLlama name of the chain; undefined: all EVM chains. */
  chain?: string;
  minTvlUsd?: number;
  /** Only Aero pools the bot can manage today. */
  managedOnly?: boolean;
  sort?: PoolSort;
}

/** The pools of a category, best first. Sorting by the 30-day mean puts steady pools before short spikes. */
export function rankPools(pools: readonly FinderPool[], filter: PoolFilter): FinderPool[] {
  const key = (pool: FinderPool) =>
    filter.sort === 'tvl' ? pool.tvlUsd : filter.sort === 'apy30' ? (pool.apyMean30d ?? pool.apy) : pool.apy;
  return pools
    .filter(
      (pool) =>
        pool.categories.includes(filter.category) &&
        (!filter.chain || pool.chain === filter.chain) &&
        pool.tvlUsd >= (filter.minTvlUsd ?? 0) &&
        (!filter.managedOnly || pool.managed),
    )
    .sort((a, b) => key(b) - key(a) || b.tvlUsd - a.tvlUsd);
}

/** What the app keeps between starts: the best pools of each category (enough for every filter). */
export function keepBest(pools: readonly FinderPool[], perCategory = 150): FinderPool[] {
  const kept = new Map<string, FinderPool>();
  for (const category of Object.keys(CATEGORY_NAMES) as PoolCategory[]) {
    for (const sort of ['apy', 'apy30', 'tvl'] as const) {
      for (const pool of rankPools(pools, { category, sort }).slice(0, perCategory)) kept.set(pool.id, pool);
    }
    // the Aero pools of the category in any case: the bot can use them
    for (const pool of rankPools(pools, { category, managedOnly: true }).slice(0, perCategory)) kept.set(pool.id, pool);
  }
  return [...kept.values()];
}
