// Vault finder: where a single token earns the most, safely enough. The data is the same yields list of DefiLlama
// as the pool finder (Yields.java keeps the single-token entries with at least MIN_VAULT_TVL_USD of them); this
// part keeps the lending markets, savings and strategy vaults of known protocols on EVM chains.
import { isDoubtfulDollar, isCurrency } from './currencies.ts';
import { type YieldPool, appChainId, assetOfToken, assetOf, displayChain, isEvm, networkIdOf } from './pools.ts';

/** Vaults with less money in them are left out (Yields.java filters the same). */
export const MIN_VAULT_TVL_USD = 100_000;
/** Higher APYs are left out: a vault paying that much is about to be drained or a reward that ends tomorrow. */
export const MAX_VAULT_APY = 200;

/** Lending market (supply), strategy or savings vault, fixed rate until a date (Pendle PT). */
export type VaultKind = 'lending' | 'vault' | 'fixed';

export const VAULT_KIND_NAMES: Record<VaultKind, string> = {
  lending: 'Verleihen',
  vault: 'Vault',
  fixed: 'Festzins',
};

export type VaultGroup = 'all' | 'stable' | 'eth' | 'btc' | 'other';

export const VAULT_GROUP_NAMES: Record<VaultGroup, string> = {
  all: 'Alle',
  stable: 'Stables',
  eth: 'ETH',
  btc: 'BTC',
  other: 'Andere',
};

interface Protocol {
  name: string;
  kind: VaultKind;
  /** Its vaults are ERC-4626 (deposit and redeem of one token): the app can deposit itself, after checking on chain. */
  erc4626?: boolean;
}

/**
 * The protocols the finder shows (DefiLlama's slugs): well-known lending markets and vault curators without KYC.
 * Tokenized funds (BUIDL, Ondo, ...), CeDeFi and liquid staking are left out on purpose.
 */
const PROTOCOLS: Record<string, Protocol> = {
  'aave-v3': { name: 'Aave V3', kind: 'lending' },
  'aave-v4': { name: 'Aave V4', kind: 'lending' },
  'compound-v3': { name: 'Compound V3', kind: 'lending' },
  'compound-v2': { name: 'Compound V2', kind: 'lending' },
  'fluid-lending': { name: 'Fluid', kind: 'lending', erc4626: true },
  sparklend: { name: 'SparkLend', kind: 'lending' },
  'venus-core-pool': { name: 'Venus', kind: 'lending' },
  'moonwell-lending': { name: 'Moonwell', kind: 'lending' },
  dolomite: { name: 'Dolomite', kind: 'lending' },
  'curve-llamalend': { name: 'Curve LlamaLend', kind: 'lending' },
  'silo-v2': { name: 'Silo', kind: 'lending' },
  fraxlend: { name: 'Fraxlend', kind: 'lending' },
  exactly: { name: 'Exactly', kind: 'lending' },
  'benqi-lending': { name: 'Benqi', kind: 'lending' },
  'hyperlend-pooled': { name: 'HyperLend', kind: 'lending' },
  gearbox: { name: 'Gearbox', kind: 'lending' },
  'morpho-blue': { name: 'Morpho', kind: 'vault', erc4626: true },
  'euler-v2': { name: 'Euler', kind: 'vault', erc4626: true },
  'yearn-finance': { name: 'Yearn', kind: 'vault', erc4626: true },
  'spark-savings': { name: 'Spark Savings', kind: 'vault', erc4626: true },
  'sky-lending': { name: 'Sky', kind: 'vault', erc4626: true },
  'ipor-fusion': { name: 'IPOR Fusion', kind: 'vault', erc4626: true },
  'harvest-finance': { name: 'Harvest', kind: 'vault', erc4626: true },
  // YO: withdraw() is closed and redeem() may only queue; Superform's SuperVaults redeem asynchronously
  'yo-protocol': { name: 'YO', kind: 'vault' },
  superform: { name: 'Superform', kind: 'vault' },
  beefy: { name: 'Beefy', kind: 'vault' },
  lagoon: { name: 'Lagoon', kind: 'vault' },
  concrete: { name: 'Concrete', kind: 'vault' },
  veda: { name: 'Veda', kind: 'vault' },
  upshift: { name: 'Upshift', kind: 'vault' },
  'mellow-core': { name: 'Mellow', kind: 'vault' },
  'stake-dao-yield': { name: 'Stake DAO', kind: 'vault' },
  'convex-finance': { name: 'Convex', kind: 'vault' },
  yieldnest: { name: 'YieldNest', kind: 'vault' },
  'ether.fi-liquid': { name: 'ether.fi Liquid', kind: 'vault' },
  autofinance: { name: 'Auto Finance', kind: 'vault' },
  'hyperbeat-earn': { name: 'Hyperbeat', kind: 'vault' },
  'cian-yield-layer': { name: 'CIAN', kind: 'vault' },
  'pendle-v2': { name: 'Pendle', kind: 'fixed' },
};

export interface FinderVault {
  /** DefiLlama's id (also of its details: link and address). */
  id: string;
  chain: string;
  /** Chain id of the app, if the app has this chain. */
  chainId?: string;
  /** EVM chain id (logos), also of chains the app has no network for. */
  networkId?: string;
  project: string;
  protocol: string;
  kind: VaultKind;
  /** Name of the vault: its own name where DefiLlama has one ("yoUSD", "Autopilot"), else its symbol. */
  name: string;
  /** DefiLlama's symbol (the token for lending markets, the share for most vaults). */
  symbol: string;
  /** The token one deposits, as far as it can be told from the symbol (e.g. "USDC"). */
  assetSymbol?: string;
  /** Address of the token one deposits. */
  asset?: string;
  group: Exclude<VaultGroup, 'all'>;
  tvlUsd: number;
  apy: number;
  apyBase?: number;
  apyReward?: number;
  apyMean30d?: number;
  apyPct7D?: number;
  sigma?: number;
  days?: number;
  /** The app can deposit into it (ERC-4626 on a chain of the app; checked on chain before). */
  deposit?: boolean;
  /** Page of the vault at DefiLlama. */
  url: string;
}

const finite = (value: number | null | undefined): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** Tokens a vault symbol can end in ("SIRLOINUSDC" -> USDC), longest first. */
const ASSET_ENDINGS = [
  'USDT0', 'USD₮0', 'CRVUSD', 'FRXUSD', 'PYUSD', 'RLUSD', 'WSTETH', 'CBBTC', 'WEETH', 'USDC', 'USDT', 'USDS', 'USDE',
  'WETH', 'WBTC', 'TBTC', 'LBTC', 'EURC', 'AUSD', 'USDG', 'BOLD', 'DAI', 'GHO', 'ETH', 'BTC',
];

function assetSymbolOf(symbol: string, kind: VaultKind): string | undefined {
  const upper = symbol.trim().toUpperCase();
  if (kind === 'lending' || assetOf(upper) !== 'other') return symbol.trim();
  return ASSET_ENDINGS.find((ending) => upper.endsWith(ending) && upper.length > ending.length);
}

function groupOf(pool: YieldPool, assetSymbol: string | undefined, token: string | undefined): FinderVault['group'] {
  // (DefiLlama still calls a dollar stable that lost it: deUSD, sUSD)
  if (isDoubtfulDollar(appChainId(pool.chain!), token)) return 'other';
  const named = assetOf(assetSymbol ?? pool.symbol);
  // (what the vault takes, by its contract; its name where no list knows that)
  const asset = named === 'other' || isCurrency(named) ? assetOfToken(appChainId(pool.chain!), token, assetSymbol ?? pool.symbol) : named;
  if (pool.stablecoin === true || isCurrency(asset)) return 'stable';
  const upper = pool.symbol.toUpperCase();
  if (asset === 'BTC' || upper.includes('BTC')) return 'btc';
  if (asset === 'ETH' || upper.includes('ETH')) return 'eth';
  return 'other';
}

/** DefiLlama's own name of the vault, where its poolMeta is one (not a market note like "USDC-pool" or "id 3"). */
function ownName(pool: YieldPool, kind: VaultKind): string | undefined {
  const meta = (pool.poolMeta ?? '').trim();
  if (!meta || kind === 'lending' || meta.length > 48) return undefined;
  if (kind === 'fixed') return /^For buying (PT-.+)$/i.exec(meta)?.[1];
  if (/^(id \d+|null|[A-Z0-9]+-pool)$/i.test(meta)) return undefined;
  return meta;
}

/** The single-token entries of the yields list that the vault finder shows. */
export function finderVaults(list: readonly YieldPool[]): FinderVault[] {
  const result: FinderVault[] = [];
  for (const pool of list) {
    if (!pool || typeof pool.pool !== 'string' || typeof pool.symbol !== 'string' || typeof pool.project !== 'string') continue;
    if (typeof pool.chain !== 'string' || pool.exposure !== 'single') continue;
    const protocol = PROTOCOLS[pool.project];
    if (!protocol || !isEvm(pool)) continue;
    const tvl = finite(pool.tvlUsd);
    if (tvl === undefined || tvl < MIN_VAULT_TVL_USD) continue;
    const apyBase = finite(pool.apyBase);
    const apyReward = finite(pool.apyReward);
    const apy = finite(pool.apy) ?? (apyBase ?? 0) + (apyReward ?? 0);
    // without a yield it is collateral of a market (Morpho, Compound) or a vault that pays nothing now
    if (!(apy > 0.05) || apy > MAX_VAULT_APY) continue;
    // Pendle: only the fixed rate of a PT, not the pool's liquidity
    if (protocol.kind === 'fixed' && !/^For buying PT-/i.test(pool.poolMeta ?? '')) continue;
    const tokens = Array.isArray(pool.underlyingTokens) ? pool.underlyingTokens : [];
    const asset = tokens.length === 1 && typeof tokens[0] === 'string' && /^0x[0-9a-fA-F]{40}$/.test(tokens[0]) ? tokens[0] : undefined;
    const assetSymbol = assetSymbolOf(pool.symbol, protocol.kind);
    const chainId = appChainId(pool.chain);
    const days = finite(pool.count);
    const sigma = finite(pool.sigma);
    result.push({
      id: pool.pool,
      chain: displayChain(pool.chain),
      chainId,
      networkId: networkIdOf(pool.chain),
      project: pool.project,
      protocol: protocol.name,
      kind: protocol.kind,
      name: ownName(pool, protocol.kind) ?? pool.symbol.trim(),
      symbol: pool.symbol.trim(),
      assetSymbol,
      asset,
      group: groupOf(pool, assetSymbol, asset),
      tvlUsd: tvl,
      apy,
      apyBase,
      apyReward,
      apyMean30d: finite(pool.apyMean30d),
      apyPct7D: finite(pool.apyPct7D),
      sigma: sigma === undefined ? undefined : Math.round(sigma * 1000) / 1000,
      days,
      deposit: protocol.erc4626 === true && chainId !== undefined && asset !== undefined ? true : undefined,
      url: `https://defillama.com/yields/pool/${encodeURIComponent(pool.pool)}`,
    });
  }
  return result;
}

/** The 30-day mean where there are a week of data, else the APY now. */
export function vaultSteadyApy(vault: FinderVault): number {
  if (vault.apyMean30d === undefined || (vault.days !== undefined && vault.days < 7)) return vault.apy;
  return vault.apyMean30d;
}

/** Interest of a day for 1,000 $ at the APY now. */
export function vaultDailyPer1000(vault: FinderVault): number {
  return (vault.apy / 100) * 1000 / 365;
}

/**
 * For "Empfohlen": the lower of the APY now and its mean (a spike or a reward about to end counts little), weighed
 * with the money in the vault and its history. A vault of 10 M $ with 6 % comes before one of 200 k$ with 9 %.
 */
export function vaultScore(vault: FinderVault): number {
  const apy = Math.min(vault.apy, vaultSteadyApy(vault));
  const days = vault.days ?? 0;
  const history = days >= 30 ? 1 : days >= 7 ? 0.8 : 0.5;
  return apy * Math.log10(Math.max(vault.tvlUsd, 10_000)) ** 2 * history;
}

export type VaultSort = 'score' | 'apy' | 'apy30' | 'base' | 'tvl';

export interface VaultFilter {
  group: VaultGroup;
  kind?: VaultKind;
  /** DefiLlama name of the chain. */
  chain?: string;
  /** Name of the protocol (FinderVault.protocol). */
  protocol?: string;
  minTvlUsd?: number;
  /** Only vaults the app can deposit into. */
  depositOnly?: boolean;
  /** Only yield without reward tokens. */
  noRewards?: boolean;
  query?: string;
  sort?: VaultSort;
  /** Lowest first (APY, TVL …) instead of highest. */
  ascending?: boolean;
}

function sortKey(vault: FinderVault, sort: VaultSort | undefined): number {
  switch (sort) {
    case 'apy':
      return vault.apy;
    case 'apy30':
      return vaultSteadyApy(vault);
    case 'base':
      return vault.apyBase ?? 0;
    case 'tvl':
      return vault.tvlUsd;
    default:
      return vaultScore(vault);
  }
}

function matches(vault: FinderVault, words: string[]): boolean {
  if (!words.length) return true;
  const text = `${vault.name} ${vault.symbol} ${vault.assetSymbol ?? ''} ${vault.protocol} ${vault.chain} ${VAULT_KIND_NAMES[vault.kind]}`.toUpperCase();
  const asset = vault.asset?.toUpperCase() ?? '';
  return words.every((word) => (/^0X[0-9A-F]{6,40}$/.test(word) ? asset.startsWith(word) : text.includes(word)));
}

/** The vaults of a selection, best first (or lowest first with `ascending`). */
export function rankVaults(vaults: readonly FinderVault[], filter: VaultFilter): FinderVault[] {
  const words = (filter.query ?? '')
    .toUpperCase()
    .split(/[\s/,]+/)
    .filter(Boolean);
  return vaults
    .filter(
      (vault) =>
        (filter.group === 'all' || vault.group === filter.group) &&
        (!filter.kind || vault.kind === filter.kind) &&
        (!filter.chain || vault.chain === filter.chain) &&
        (!filter.protocol || vault.protocol === filter.protocol) &&
        vault.tvlUsd >= (filter.minTvlUsd ?? 0) &&
        (!filter.depositOnly || vault.deposit === true) &&
        (!filter.noRewards || !(vault.apyReward ?? 0)) &&
        matches(vault, words),
    )
    .sort((a, b) => {
      const order = sortKey(b, filter.sort) - sortKey(a, filter.sort);
      return (filter.ascending ? -order : order) || b.tvlUsd - a.tvlUsd;
    });
}

/** What the app keeps between starts: the best vaults of each group for every sort order. */
export function keepBestVaults(vaults: readonly FinderVault[], perGroup = 60): FinderVault[] {
  const kept = new Map<string, FinderVault>();
  for (const group of Object.keys(VAULT_GROUP_NAMES) as VaultGroup[]) {
    for (const sort of ['score', 'apy', 'apy30', 'tvl'] as VaultSort[]) {
      for (const vault of rankVaults(vaults, { group, sort }).slice(0, perGroup)) kept.set(vault.id, vault);
    }
    for (const vault of rankVaults(vaults, { group, depositOnly: true }).slice(0, perGroup)) kept.set(vault.id, vault);
  }
  return [...kept.values()];
}
