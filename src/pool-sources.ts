// More sources for the pool finder than DefiLlama's yields list: KyberSwap's pool explorer (KyberSwap Earn: the pools
// with the highest APR, the most volume, the most fees, the steadiest and those with reward campaigns), Merkl (pools
// with reward campaigns, paid on top of the fees), GeckoTerminal (the pools with the most trading right now) and
// DexScreener (the live numbers of every pool of the ETF catalog's tokens the bot can manage, src/rwa.ts RWA_POOLS).
// They name each pool's address; DefiLlama does not, its entries are matched by chain, DEX, tokens and fee tier. All
// of them are read without a key; only pools the bot can deposit into are kept.
import { getAddress, isAddress } from 'ethers';
import { chainInfo } from './chains.ts';
import { type DexId, dexContracts, keyedByTickSpacing, onePoolPerPair } from './dexes.ts';
import { isMoney } from './fund-tokens.ts';
import { GECKO_API, GECKO_NETWORKS, geckoNetwork } from './gecko-networks.ts';
import {
  SAME_TVL,
  type FinderPool,
  type MerklRewards,
  type PoolSource,
  MAX_APY,
  MAX_FEE,
  MIN_TVL_USD,
  SOLANA_LP_SHARE,
  type SolanaClmmDex,
  classify,
  classifySolana,
  solanaPairName,
  depositable,
  dexName,
  feesPerDay,
  farmKeepsFees,
  meteoraBinStep,
  pairName,
} from './pools.ts';
import { knownWeth } from './prices.ts';
import { isRaydiumKind } from './solana/raydium-clmm.ts';
import type { RwaPool, RwaSolanaPool } from './rwa.ts';
import { MOST_POOL_USD, isUnpriced } from './screener.ts';
import type { HookFee } from './uniswap-v4.ts';

const ZERO = '0x0000000000000000000000000000000000000000';
/** How KyberSwap and others write the native coin. */
const NATIVE_E = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const POOL_ID = /^0x[0-9a-fA-F]{64}$/;
/** Pools with less money in them are left out: their APR says nothing (DefiLlama's list starts at 10,000 $). */
export const MIN_SOURCE_TVL_USD = 100;

// ------------------------------------------------------------------ chains

/** A source pool on an app chain, in a DEX the bot has contracts for there. */
function botOn(dex: DexId, chainId: string): boolean {
  return dexContracts(dex, chainId) !== undefined;
}

const finite = (value: unknown): number | undefined => {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
};

/** A token address as the finder keeps it: lower case, the native coin as address 0. */
function tokenAddress(value: unknown): string | undefined {
  if (typeof value !== 'string' || !ADDRESS.test(value)) return undefined;
  const lower = value.toLowerCase();
  return lower === NATIVE_E ? ZERO : lower;
}

/**
 * The tokens of a V3-style pool are ERC-20 tokens: where a list writes the native coin, the pool holds the wrapped one.
 * Uniswap V4 pools keep the native coin (address 0).
 */
function poolTokens(dex: DexId, chainId: string, tokens: string[]): string[] | undefined {
  if (dex === 'uniswap-v4') return tokens;
  const weth = knownWeth(chainId)?.toLowerCase();
  const mapped = tokens.map((token) => (token === ZERO ? weth : token));
  return mapped.every((token): token is string => token !== undefined) ? mapped : undefined;
}

/** "0.05%" in a pool's name -> 500 (millionths). */
export function feeInName(name: string): number | undefined {
  const match = /(\d+(?:[.,]\d+)?)\s*%/.exec(name);
  if (!match) return undefined;
  const fee = Math.round(Number(match[1]!.replace(',', '.')) * 10_000);
  return Number.isFinite(fee) ? fee : undefined;
}

/** One token named twice: whoever says so does not know the pool. */
export const hasTwins = (tokens: readonly string[]): boolean => new Set(tokens.map((token) => token.toLowerCase())).size < tokens.length;

/** The finder's entry of a pool a source names by its address. */
export function sourceEntry(fields: {
  source: PoolSource;
  chainId: string;
  dex: DexId;
  project: string;
  address: string;
  symbols: string[];
  tokens: string[];
  fee?: number;
  tvlUsd: number;
  apy: number;
  apyBase?: number;
  apyReward?: number;
  apyBase7d?: number;
  volumeUsd1d?: number;
  volumeUsd7d?: number;
  feesUsd1d?: number;
  merkl?: MerklRewards;
  createdAt?: number;
  trending?: boolean;
  hook?: HookFee;
  url: string;
}): FinderPool | undefined {
  const chain = chainInfo(fields.chainId)?.name;
  // (on 31.12.2026 KyberSwap named four pools of Uniswap V4 on Base as "ETH/ETH", both tokens the coin of the chain: their
  // second one was NOICE or H420, and 157 $ in one of them became 12 billion where an amount of it counted as ETH)
  if (hasTwins(fields.tokens)) return undefined;
  const kind = classify(fields.symbols.join('-'), fields.chainId, fields.tokens);
  if (!chain || !kind || !(fields.tvlUsd >= MIN_SOURCE_TVL_USD) || !(fields.apy <= MAX_APY)) return undefined;
  return {
    // the same id whichever source names the pool (favourites keep their pool)
    id: `${fields.chainId}:${fields.address.toLowerCase()}`,
    chain,
    chainId: fields.chainId,
    project: fields.project,
    dex: dexName(fields.project),
    pair: pairName(fields.symbols),
    tokens: fields.tokens,
    fee: onePoolPerPair(fields.dex) ? undefined : fields.fee,
    ...(fields.hook ? { hook: fields.hook } : {}),
    categories: kind.categories,
    kind: kind.kind,
    tvlUsd: fields.tvlUsd,
    apy: fields.apy,
    apyBase: fields.apyBase,
    apyReward: fields.apyReward,
    apyBase7d: fields.apyBase7d,
    volumeUsd1d: fields.volumeUsd1d,
    volumeUsd7d: fields.volumeUsd7d,
    networkId: fields.chainId,
    bot: fields.dex,
    url: fields.url,
    address: fields.address.toLowerCase(),
    sources: [fields.source],
    feesUsd1d: fields.feesUsd1d,
    merkl: fields.merkl,
    createdAt: fields.createdAt,
    trending: fields.trending,
  };
}

// ------------------------------------------------------------------ pages of a pool

const UNISWAP_SLUGS: Record<string, string> = {
  '1': 'ethereum', '10': 'optimism', '56': 'bnb', '130': 'unichain', '137': 'polygon', '4663': 'robinhood', '8453': 'base',
  '42161': 'arbitrum', '43114': 'avalanche',
};
const SUSHI_SLUGS: Record<string, string> = {
  '1': 'ethereum', '10': 'optimism', '56': 'bsc', '137': 'polygon', '8453': 'base', '42161': 'arbitrum', '43114': 'avalanche',
};

/** The pool's own page at its DEX, where its address is known and the DEX has pages by address (a few: at DexScreener). */
export function dexPoolUrl(pool: Pick<FinderPool, 'bot' | 'chainId' | 'address'>): string | undefined {
  const { bot, chainId, address } = pool;
  if (!bot || !chainId || !address) return undefined;
  switch (bot) {
    case 'uniswap-v3':
    case 'uniswap-v4':
      return UNISWAP_SLUGS[chainId] ? `https://app.uniswap.org/explore/pools/${UNISWAP_SLUGS[chainId]}/${address}` : undefined;
    case 'sushi-v3':
      return SUSHI_SLUGS[chainId] ? `https://www.sushi.com/${SUSHI_SLUGS[chainId]}/pool/v3/${address}` : undefined;
    case 'pancake-v3':
      return chainId === '56' ? `https://pancake.xyz/info/v3/pairs/${address}` : undefined;
    case 'aero':
      return `https://app.aero.xyz/pools/${chainId}-${address}`;
    case 'fables':
      return chainId === '4663' ? `https://www.fables.fi/deposit/${address}` : undefined;
    // their own pages would have to ask for the wallet first (src/app/browser-wallet.ts isWalletOrigin): the pool's numbers
    // and chart elsewhere, and the app itself opens a position there
    case 'community-v3':
    case 'agni':
    case 'aerodrome':
    case 'aerodrome-2':
    case 'aerodrome-3':
    case 'velodrome':
      return DEXSCREENER_CHAINS[chainId] ? `https://dexscreener.com/${DEXSCREENER_CHAINS[chainId]}/${address}` : undefined;
    default:
      return undefined;
  }
}

// ------------------------------------------------------------------ KyberSwap Earn

export const KYBER_EARN_API = 'https://earn-service.kyberswap.com/api/v1';

/** KyberSwap's exchanges of the DEXes the bot can manage, with DefiLlama's slug of each (names, logos). */
const KYBER_EXCHANGES: Record<string, { dex: DexId; project: string }> = {
  uniswapv3: { dex: 'uniswap-v3', project: 'uniswap-v3' },
  'uniswap-v4': { dex: 'uniswap-v4', project: 'uniswap-v4' },
  'pancake-v3': { dex: 'pancake-v3', project: 'pancakeswap-amm-v3' },
  'sushiswap-v3': { dex: 'sushi-v3', project: 'sushiswap-v3' },
  'camelot-v3': { dex: 'camelot-v3', project: 'camelot-v3' },
  'quickswap-v3': { dex: 'quickswap-v3', project: 'quickswap-v3' },
  // the three factories of the first Aerodrome on Base (45 of its pools compared with the chain on 31.12.2026: each of the
  // factory its name says; the fee is the one of the moment, a tick spacing is not named)
  aerodromecl: { dex: 'aerodrome', project: 'aerodrome-slipstream' },
  aerodromecl2: { dex: 'aerodrome-2', project: 'aerodrome-slipstream' },
  aerodromecl3: { dex: 'aerodrome-3', project: 'aerodrome-slipstream' },
};
/**
 * Asked for in a list of their own: among the others only the 5 with the highest APR of the 157 pools of the first Aerodrome
 * would come, and take the place of others (31.12.2026).
 */
const KYBER_APART: ReadonlySet<string> = new Set(['aerodromecl', 'aerodromecl2', 'aerodromecl3']);
/** App chains KyberSwap Earn lists pools of. */
const KYBER_CHAINS = ['1', '10', '56', '137', '8453', '42161', '43114', '4663'];

/**
 * The lists read from KyberSwap at each refresh: the highest APR (three pages, the gambles), the most fees and the
 * most volume (the big pools), the steadiest and those with reward campaigns, and of the first Aerodrome the pools with
 * the most fees. Each answer holds at most 100 pools.
 */
export function kyberListUrls(): string[] {
  const names = Object.keys(KYBER_EXCHANGES);
  const list = (params: Record<string, string>) =>
    `${KYBER_EARN_API}/explorer/pools?${new URLSearchParams({
      chainIds: KYBER_CHAINS.join(','),
      protocol: names.filter((name) => !KYBER_APART.has(name)).join(','),
      limit: '100',
      interval: '24h',
      tag: '',
      sortBy: '',
      orderBy: 'DESC',
      page: '1',
      ...params,
    })}`;
  return [
    list({ sortBy: 'apr' }),
    list({ sortBy: 'apr', page: '2' }),
    list({ sortBy: 'apr', page: '3' }),
    list({ sortBy: 'earn_fee' }),
    list({ sortBy: 'volume' }),
    list({ tag: 'low_volatility' }),
    list({ tag: 'farming_pool' }),
    list({ sortBy: 'earn_fee', protocol: names.filter((name) => KYBER_APART.has(name)).join(','), chainIds: '8453' }),
  ];
}

/** The pools of one of KyberSwap's lists the bot can deposit into. */
export function parseKyberPools(raw: unknown): FinderPool[] {
  const list = (raw as { data?: { pools?: unknown } } | undefined)?.data?.pools;
  if (!Array.isArray(list)) throw new Error('unerwartete Antwort');
  const result: FinderPool[] = [];
  for (const item of list as Record<string, unknown>[]) {
    const exchange = KYBER_EXCHANGES[String(item?.exchange)];
    const chainId = String((item?.chain as { id?: unknown } | undefined)?.id ?? '');
    const address = typeof item?.address === 'string' ? item.address : '';
    if (!exchange || !KYBER_CHAINS.includes(chainId) || !botOn(exchange.dex, chainId)) continue;
    if (!(exchange.dex === 'uniswap-v4' ? POOL_ID : ADDRESS).test(address)) continue;
    const rawTokens = Array.isArray(item.tokens) ? (item.tokens as { address?: unknown; symbol?: unknown }[]) : [];
    if (rawTokens.length !== 2) continue;
    const addresses = rawTokens.map((token) => tokenAddress(token?.address));
    const symbols = rawTokens.map((token) => (typeof token?.symbol === 'string' ? token.symbol.trim() : ''));
    if (addresses.some((token) => !token) || symbols.some((symbol) => !symbol)) continue;
    const tokens = poolTokens(exchange.dex, chainId, addresses as string[]);
    const tvl = finite(item.tvl);
    const all = finite(item.allApr1d) ?? finite(item.allApr) ?? finite(item.apr);
    const lp = finite(item.lpApr);
    if (!tokens || tvl === undefined || tvl <= 0 || all === undefined || all < 0) continue;
    // KyberSwap's APR holds the fees and the rewards of campaigns (Merkl)
    const reward = lp !== undefined && all > lp + 0.005 ? all - lp : undefined;
    const week = finite(item.allApr7d);
    const fees = kyberFeeApr(item, tvl, lp ?? all, week !== undefined ? Math.max(0, week - (reward ?? 0)) : undefined);
    const pool = sourceEntry({
      source: 'kyberswap',
      chainId,
      dex: exchange.dex,
      project: exchange.project,
      address,
      symbols,
      tokens,
      fee: finite(item.feeTier) !== undefined ? Math.round(finite(item.feeTier)! * 10_000) : undefined,
      tvlUsd: tvl,
      apy: fees.day + (reward ?? 0),
      apyBase: fees.day,
      apyReward: reward,
      apyBase7d: fees.week,
      volumeUsd1d: finite(item.volume1d) ?? finite(item.volume),
      volumeUsd7d: finite(item.volume7d),
      feesUsd1d: finite(item.earnFee),
      url: 'https://kyberswap.com/earn/pools',
    });
    if (pool) result.push(pool);
  }
  return result;
}

/**
 * The APR of a pool's fees from KyberSwap's numbers, of the last day and of the last 7 days. KyberSwap's own APR of
 * the fees (lpApr) is lower than the fees of a day × 365 / TVL where Uniswap's protocol fee takes a part of them
 * (Ethereum: a quarter; on other chains earnFee is already without it), but in young and small pools, above all of
 * Uniswap V4, often tens to hundreds of times what the fees pay (24,480 % for a pool whose fees of a day were 0.17 % of
 * its TVL, i.e. 61 %). The smaller of the two counts. For the week the fees of a dollar of volume of the last day
 * (else the fee tier) apply to the average volume of the 7 days.
 */
export function kyberFeeApr(
  item: Record<string, unknown>,
  tvl: number,
  lpApr: number,
  lpApr7d: number | undefined,
): { day: number; week?: number } {
  const earned = finite(item.earnFee);
  const volume = finite(item.volume1d) ?? finite(item.volume);
  const volumeWeek = finite(item.volume7d);
  const tier = finite(item.feeTier);
  const paid = earned !== undefined && earned >= 0 ? ((earned * 365) / tvl) * 100 : undefined;
  const day = paid !== undefined ? Math.min(lpApr, paid) : lpApr;
  if (lpApr7d === undefined) return { day };
  const feePerDollar = earned !== undefined && volume ? earned / volume : tier !== undefined ? tier / 100 : undefined;
  const paidWeek =
    feePerDollar !== undefined && volumeWeek !== undefined && volumeWeek >= 0 ? (((feePerDollar * volumeWeek) / 7) * 365 * 100) / tvl : undefined;
  return { day, week: paidWeek !== undefined ? Math.min(lpApr7d, paidWeek) : lpApr7d };
}

/** KyberSwap's details of one pool: for Uniswap V4 the parts of its key (fee, tick spacing, hook). */
export function kyberPoolUrl(chainId: string, address: string): string {
  return `${KYBER_EARN_API}/pools?${new URLSearchParams({ chainId, address })}`;
}

export interface V4KeyParts {
  fee: number;
  tickSpacing: number;
  hooks: string;
}

/** The fee, tick spacing and hook of a Uniswap V4 pool from KyberSwap's details; undefined if they are missing. */
export function parseKyberV4Key(raw: unknown): V4KeyParts | undefined {
  const data = (raw as { data?: { staticExtra?: unknown } } | undefined)?.data;
  let extra: Record<string, unknown> | undefined;
  try {
    extra = typeof data?.staticExtra === 'string' ? (JSON.parse(data.staticExtra) as Record<string, unknown>) : undefined;
  } catch {
    extra = undefined;
  }
  const fee = finite(extra?.fee);
  const tickSpacing = finite(extra?.tS);
  const hooks = typeof extra?.hooks === 'string' && isAddress(extra.hooks) ? getAddress(extra.hooks) : undefined;
  if (fee === undefined || tickSpacing === undefined || !hooks) return undefined;
  return { fee, tickSpacing, hooks };
}

// ------------------------------------------------------------------ Merkl

/**
 * Merkl's campaign types on pools of the bot's DEXes (their pools checked against the DEXes' factories on 22.12.2026).
 * Not UNISWAP_V4_SUBSCRIPTION: it pays only positions that signed up at the campaign's own contract, the bot's do not.
 */
const MERKL_TYPES: Record<string, { dex: DexId; project: string }> = {
  UNISWAP_V3: { dex: 'uniswap-v3', project: 'uniswap-v3' },
  UNISWAP_V4: { dex: 'uniswap-v4', project: 'uniswap-v4' },
  PANCAKESWAP: { dex: 'pancake-v3', project: 'pancakeswap-amm-v3' },
  SUSHI_SWAP: { dex: 'sushi-v3', project: 'sushiswap-v3' },
  HYPERSWAP: { dex: 'hyperswap-v3', project: 'hyperswap-v3' },
  PROJECT_X: { dex: 'project-x', project: 'project-x' },
  PHARAOH: { dex: 'pharaoh-v3', project: 'pharaoh-v3' },
  FLUXION: { dex: 'fluxion', project: 'fluxion-network' },
  QUICKSWAP_ALGEBRA: { dex: 'quickswap-v3', project: 'quickswap-v3' },
};
const MERKL_CHAINS = ['1', '10', '56', '130', '137', '196', '999', '4663', '5000', '8453', '42161', '43114', '57073'];

/** Merkl's running campaigns on pools of the DEXes the bot can manage. */
export function merklUrl(): string {
  return `https://api.merkl.xyz/v4/opportunities?${new URLSearchParams({
    status: 'LIVE',
    action: 'POOL',
    chainId: MERKL_CHAINS.join(','),
    type: Object.keys(MERKL_TYPES).join(','),
    items: '100',
    page: '0',
  })}`;
}

/** Merkl's campaigns as pools: the APR of the rewards, on top of the fees (which Merkl does not count). */
export function parseMerklPools(raw: unknown): FinderPool[] {
  if (!Array.isArray(raw)) throw new Error('unerwartete Antwort');
  const result: FinderPool[] = [];
  for (const item of raw as Record<string, unknown>[]) {
    const type = MERKL_TYPES[String(item?.type)];
    const chainId = String(item?.chainId ?? '');
    const address = typeof item?.identifier === 'string' ? item.identifier : '';
    if (!type || !MERKL_CHAINS.includes(chainId) || !botOn(type.dex, chainId)) continue;
    if (!(type.dex === 'uniswap-v4' ? POOL_ID : ADDRESS).test(address)) continue;
    const rawTokens = Array.isArray(item.tokens) ? (item.tokens as Record<string, unknown>[]) : [];
    if (rawTokens.length !== 2) continue;
    const addresses = rawTokens.map((token) => (token?.isNative === true ? ZERO : tokenAddress(token?.address)));
    const symbols = rawTokens.map((token) => {
      const symbol = token?.displaySymbol ?? token?.symbol;
      return typeof symbol === 'string' ? symbol.trim() : '';
    });
    if (addresses.some((token) => !token) || symbols.some((symbol) => !symbol)) continue;
    const tokens = poolTokens(type.dex, chainId, addresses as string[]);
    const tvl = finite(item.tvl);
    const apr = finite(item.apr);
    if (!tokens || tvl === undefined || tvl <= 0 || apr === undefined || apr <= 0) continue;
    const end = finite(item.latestCampaignEnd);
    const name = typeof item.name === 'string' ? item.name : '';
    const merkl: MerklRewards = { apr, dailyUsd: finite(item.dailyRewards), endsAt: end !== undefined && Number.isFinite(end * 1000) ? end * 1000 : undefined, symbols: rewardSymbols(item) };
    const pool = sourceEntry({
      source: 'merkl',
      chainId,
      dex: type.dex,
      project: type.project,
      address,
      symbols,
      tokens,
      // pools keyed by tick spacing have a changing fee: the number in the name is no key
      fee: keyedByTickSpacing(type.dex) ? undefined : feeInName(name),
      tvlUsd: tvl,
      apy: apr,
      apyReward: apr,
      merkl,
      url: `https://app.merkl.xyz/opportunities/${chainSlug(item.chain) ?? chainId}/${String(item.type)}/${address}`,
    });
    if (pool) result.push(pool);
  }
  return result;
}

/** Tokens a campaign pays in ("USDG"), from the day's rewards by token. */
function rewardSymbols(item: Record<string, unknown>): string[] | undefined {
  const parts = (item.rewardsRecord as { breakdowns?: unknown } | undefined)?.breakdowns;
  const symbols = (Array.isArray(parts) ? parts : []).flatMap((part) => {
    const token = (part as { token?: { symbol?: unknown; displaySymbol?: unknown } })?.token;
    const symbol = token?.displaySymbol ?? token?.symbol;
    return typeof symbol === 'string' && /^[\w.₮$+-]{1,20}$/.test(symbol) ? [symbol] : [];
  });
  return symbols.length ? [...new Set(symbols)] : undefined;
}

function chainSlug(chain: unknown): string | undefined {
  const name = (chain as { name?: unknown } | undefined)?.name;
  return typeof name === 'string' && /^[\w -]+$/.test(name) ? name.toLowerCase().replace(/\s+/g, '') : undefined;
}

// ------------------------------------------------------------------ GeckoTerminal

/** The networks whose trending pools the finder reads (the others only have their DEX pages, GECKO_PAGES). */
const TRENDING_NETWORKS = ['eth', 'optimism', 'bsc', 'polygon_pos', 'base', 'arbitrum', 'avax', 'robinhood', 'hyperevm'];

/**
 * GeckoTerminal's ids of the DEXes the bot can manage, with DefiLlama's slug of each. Not Aero and the first Aerodrome and
 * Velodrome (their pools are told apart by tick spacing, which GeckoTerminal does not name) and not
 * Uniswap V4 (no fee in the name): their trending pools only mark the entries of the other sources.
 */
const GECKO_DEXES: Record<string, { dex: DexId; project: string }> = {
  uniswap_v3: { dex: 'uniswap-v3', project: 'uniswap-v3' },
  'uniswap-v3-base': { dex: 'uniswap-v3', project: 'uniswap-v3' },
  uniswap_v3_optimism: { dex: 'uniswap-v3', project: 'uniswap-v3' },
  uniswap_v3_arbitrum: { dex: 'uniswap-v3', project: 'uniswap-v3' },
  uniswap_v3_polygon_pos: { dex: 'uniswap-v3', project: 'uniswap-v3' },
  'uniswap-v3-avalanche': { dex: 'uniswap-v3', project: 'uniswap-v3' },
  'uniswap-bsc': { dex: 'uniswap-v3', project: 'uniswap-v3' },
  'pancakeswap-v3-ethereum': { dex: 'pancake-v3', project: 'pancakeswap-amm-v3' },
  'pancakeswap-v3-bsc': { dex: 'pancake-v3', project: 'pancakeswap-amm-v3' },
  'pancakeswap-v3-arbitrum': { dex: 'pancake-v3', project: 'pancakeswap-amm-v3' },
  'pancakeswap-v3-base': { dex: 'pancake-v3', project: 'pancakeswap-amm-v3' },
  'sushiswap-v3-ethereum': { dex: 'sushi-v3', project: 'sushiswap-v3' },
  'sushiswap-v3-optimism': { dex: 'sushi-v3', project: 'sushiswap-v3' },
  'sushiswap-v3-bsc': { dex: 'sushi-v3', project: 'sushiswap-v3' },
  'sushiswap-v3-polygon': { dex: 'sushi-v3', project: 'sushiswap-v3' },
  'sushiswap-v3-base': { dex: 'sushi-v3', project: 'sushiswap-v3' },
  'sushiswap-v3-arbitrum': { dex: 'sushi-v3', project: 'sushiswap-v3' },
  'sushiswap-v3-avalanche': { dex: 'sushi-v3', project: 'sushiswap-v3' },
  'sushiswap-v3-robinhood': { dex: 'sushi-v3', project: 'sushiswap-v3' },
  'camelot-v3': { dex: 'camelot-v3', project: 'camelot-v3' },
  quickswap_v3: { dex: 'quickswap-v3', project: 'quickswap-v3' },
  'uniswap-v3-robinhood': { dex: 'uniswap-v3', project: 'uniswap-v3' },
  'uniswap-v3-unichain': { dex: 'uniswap-v3', project: 'uniswap-v3' },
  'uniswap-v3-x-layer': { dex: 'uniswap-v3', project: 'uniswap-v3' },
  'uniswap-v3-arc': { dex: 'uniswap-v3', project: 'uniswap-v3' },
  // (Uniswap V3 on Ink was deployed by Reservoir)
  'reservoir-v3-ink': { dex: 'uniswap-v3', project: 'uniswap-v3' },
  'hyperswap-v3': { dex: 'hyperswap-v3', project: 'hyperswap-v3' },
  'pancakeswap-v3-robinhood': { dex: 'pancake-v3', project: 'pancakeswap-amm-v3' },
  'ramses-v3-robinhood': { dex: 'ramses-v3', project: 'ramses-v3' },
  communityv3: { dex: 'community-v3', project: 'communityv3' },
  'agni-finance': { dex: 'agni', project: 'agni-finance' },
};

/** GeckoTerminal's ids of Uniswap V4 where the finder reads its pages: fee and hook come from the chain (GeckoV4Pool). */
const GECKO_V4 = new Set(['uniswap-v4-ink', 'uniswap-v4-unichain', 'uniswap-v4-x-layer']);

/**
 * DEXes of the bot DefiLlama has no pools of (22.12.2026, checked with its list): GeckoTerminal's pools with the most
 * volume of the last day, 20 a page. PancakeSwap V3 on BNB Chain (without a CAKE farm), Uniswap V3 on Unichain and V4 on
 * Ink and X Layer, Ramses V3 and PancakeSwap V3 on Robinhood Chain, QuickSwap V3 and SushiSwap V3 on Polygon; Unichain's
 * V4 pools DefiLlama has only a few of. SushiSwap on OP Mainnet is left out (its largest pool holds 50,000 $).
 */
export const GECKO_PAGES: readonly { network: string; dex: string; pages: number }[] = [
  { network: 'robinhood', dex: 'ramses-v3-robinhood', pages: 2 },
  { network: 'unichain', dex: 'uniswap-v3-unichain', pages: 1 },
  { network: 'bsc', dex: 'pancakeswap-v3-bsc', pages: 5 },
  { network: 'ink', dex: 'uniswap-v4-ink', pages: 2 },
  { network: 'x-layer', dex: 'uniswap-v4-x-layer', pages: 1 },
  { network: 'unichain', dex: 'uniswap-v4-unichain', pages: 1 },
  { network: 'polygon_pos', dex: 'quickswap_v3', pages: 1 },
  { network: 'polygon_pos', dex: 'sushiswap-v3-polygon', pages: 1 },
  { network: 'robinhood', dex: 'pancakeswap-v3-robinhood', pages: 1 },
];

/** The page of a pool on GeckoTerminal, for DEXes without pool pages of their own (up.). */
export function geckoPoolUrl(chainId: string, address: string): string | undefined {
  const network = geckoNetwork(chainId);
  return network ? `https://www.geckoterminal.com/${network}/pools/${address.toLowerCase()}` : undefined;
}

/** The trending pools of each network (20 a page, the API allows 30 calls a minute). */
export function geckoUrls(): { network: string; url: string }[] {
  return TRENDING_NETWORKS.map((network) => ({ network, url: `${GECKO_API}/networks/${network}/trending_pools?page=1` }));
}

/** The calls for the pages of GECKO_PAGES: the first page of every DEX before the further ones. */
export function geckoPageUrls(): { network: string; url: string }[] {
  const urls: { network: string; page: number; url: string }[] = [];
  for (const { network, dex, pages } of GECKO_PAGES) {
    for (let page = 1; page <= pages; page++) {
      urls.push({ network, page, url: `${GECKO_API}/networks/${network}/dexes/${dex}/pools?page=${page}&sort=h24_volume_usd_desc` });
    }
  }
  return urls.sort((a, b) => a.page - b.page).map(({ network, url }) => ({ network, url }));
}

/** A trending pool, also of a DEX the finder does not take it from (it marks the entry of another source). */
export interface TrendingMark {
  chainId: string;
  address: string;
}

type GeckoPoolItem = { attributes?: Record<string, unknown>; relationships?: Record<string, { data?: { id?: unknown } }> };

/**
 * GeckoTerminal's trending pools of one network: pools of the DEXes the bot can manage with the fee in their name,
 * with the APR of the fees of the last 24 hours (volume × fee / TVL), and the addresses of all trending pools.
 */
export function parseGeckoPools(raw: unknown, network: string): { pools: FinderPool[]; trending: TrendingMark[] } {
  const list = (raw as { data?: unknown } | undefined)?.data;
  if (!Array.isArray(list)) throw new Error('unerwartete Antwort');
  const chainId = GECKO_NETWORKS[network];
  const pools: FinderPool[] = [];
  const trending: TrendingMark[] = [];
  if (!chainId) return { pools, trending };
  for (const item of list as GeckoPoolItem[]) {
    const address = typeof item?.attributes?.address === 'string' ? item.attributes.address : '';
    if (ADDRESS.test(address) || POOL_ID.test(address)) trending.push({ chainId, address: address.toLowerCase() });
    const pool = geckoPool(item, network, chainId, true);
    if (pool) pools.push(pool);
  }
  return { pools, trending };
}

/** A Uniswap V4 pool of a GeckoTerminal page: its fee and hook are not named, the chain knows them by the pool id. */
export interface GeckoV4Pool {
  chainId: string;
  network: string;
  /** Pool id. */
  address: string;
  symbols: [string, string];
  tokens: [string, string];
  tvlUsd: number;
  volumeUsd1d: number;
  createdAt?: number;
}

/**
 * One page of a DEX's pools at GeckoTerminal: the entries of the V3-style pools (at least `minTvlUsd`: the pages go by
 * volume, down to pools with nothing in them), and the Uniswap V4 pools still to be asked on the chain.
 */
export function parseGeckoPage(raw: unknown, network: string, minTvlUsd = MIN_TVL_USD): { pools: FinderPool[]; v4: GeckoV4Pool[] } {
  const list = (raw as { data?: unknown } | undefined)?.data;
  if (!Array.isArray(list)) throw new Error('unerwartete Antwort');
  const chainId = GECKO_NETWORKS[network];
  const pools: FinderPool[] = [];
  const v4: GeckoV4Pool[] = [];
  if (!chainId) return { pools, v4 };
  for (const item of list as GeckoPoolItem[]) {
    const attributes = item?.attributes ?? {};
    const tvlUsd = finite(attributes.reserve_in_usd);
    if (tvlUsd === undefined || tvlUsd < minTvlUsd) continue;
    if (!GECKO_V4.has(String(item?.relationships?.dex?.data?.id ?? ''))) {
      const pool = geckoPool(item, network, chainId, false);
      if (pool) pools.push(pool);
      continue;
    }
    const read = geckoPair(item);
    const address = typeof attributes.address === 'string' ? attributes.address.toLowerCase() : '';
    const volumeUsd1d = finite((attributes.volume_usd as Record<string, unknown> | undefined)?.h24);
    if (!read || !POOL_ID.test(address) || volumeUsd1d === undefined) continue;
    const created = typeof attributes.pool_created_at === 'string' ? Date.parse(attributes.pool_created_at) : NaN;
    v4.push({ chainId, network, address, symbols: read.symbols, tokens: read.tokens, tvlUsd, volumeUsd1d, ...(Number.isFinite(created) ? { createdAt: created } : {}) });
  }
  return { pools, v4 };
}

/** Key of a Uniswap V4 pool as its chain has it; with a hook the bot can live with, what a swap costs there. */
export interface V4PoolInfo {
  currency0: string;
  currency1: string;
  fee: number;
  hooks: string;
  hook?: HookFee;
}

/** The part of the fee the positions of a V4 pool get, in millionths; undefined for a pool the bot does not manage. */
export function v4LpPips(info: Pick<V4PoolInfo, 'fee' | 'hooks' | 'hook'>): number | undefined {
  const pips = info.hooks === ZERO ? info.fee : info.hook?.lpPips;
  return pips !== undefined && pips <= MAX_FEE ? pips : undefined;
}

/**
 * A pool of the catalog with what its hook takes now (such a fee can change by the hour): the APR counts the volume of
 * the last day at the part the positions get now. Undefined where the hook takes too much by now.
 */
export function withHookNow(pool: FinderPool, info: V4PoolInfo): FinderPool | undefined {
  const fee = v4LpPips(info);
  if (fee === undefined) return undefined;
  if (!info.hook || !pool.fee) return pool;
  const times = (value: number | undefined) => (value === undefined ? undefined : (value * fee) / pool.fee!);
  return { ...pool, fee, hook: info.hook, apy: times(pool.apy)!, apyBase: times(pool.apyBase), feesUsd1d: times(pool.feesUsd1d) };
}

/**
 * The finder's entry of a V4 pool with the key the chain has of it: without a hook and with a fixed fee, or with a
 * hook the bot can live with (`key.hook`: it has no say in deposits and withdrawals, and what it takes of a swap is
 * measured). The liquidity gets all of the pool's fee; Uniswap's own and the hook's part come on top.
 */
export function geckoV4Entry(pool: GeckoV4Pool, key: V4PoolInfo): FinderPool | undefined {
  const fee = v4LpPips(key);
  if (fee === undefined) return undefined;
  const weth = knownWeth(pool.chainId)?.toLowerCase();
  const norm = (token: string) => (token === ZERO && weth ? weth : token.toLowerCase());
  const currencies = [key.currency0.toLowerCase(), key.currency1.toLowerCase()];
  // GeckoTerminal may name the pool's native coin as the wrapped one: the pool's own currencies, in its order
  const tokens = pool.tokens.map((token) => currencies.find((currency) => norm(currency) === norm(token)));
  if (!tokens[0] || !tokens[1] || tokens[0] === tokens[1]) return undefined;
  const fees = (pool.volumeUsd1d * fee) / 1_000_000;
  const apy = (fees / pool.tvlUsd) * 365 * 100;
  return sourceEntry({
    source: 'geckoterminal',
    chainId: pool.chainId,
    dex: 'uniswap-v4',
    project: 'uniswap-v4',
    address: pool.address,
    symbols: [...pool.symbols],
    tokens: tokens as string[],
    fee,
    hook: key.hook,
    tvlUsd: pool.tvlUsd,
    apy,
    apyBase: apy,
    volumeUsd1d: pool.volumeUsd1d,
    feesUsd1d: fees,
    createdAt: pool.createdAt,
    url: `https://www.geckoterminal.com/${pool.network}/pools/${pool.address}`,
  });
}

/** Symbols and token addresses of a pool ("WETH / USDC 0.05%"), base first. */
function geckoPair(item: GeckoPoolItem): { symbols: [string, string]; tokens: [string, string] } | undefined {
  const name = typeof item?.attributes?.name === 'string' ? item.attributes.name : '';
  const symbols = name
    .replace(/\s+\d+(?:[.,]\d+)?\s*%\s*$/, '')
    .split(/\s+\/\s+/)
    .map((symbol) => symbol.trim());
  const tokens = ['base_token', 'quote_token'].map((side) => {
    const id = item?.relationships?.[side]?.data?.id;
    return typeof id === 'string' ? tokenAddress(id.slice(id.lastIndexOf('_') + 1)) : undefined;
  });
  if (symbols.length !== 2 || symbols.some((symbol) => !symbol) || tokens.some((token) => !token)) return undefined;
  return { symbols: symbols as [string, string], tokens: tokens as [string, string] };
}

function geckoPool(item: GeckoPoolItem, network: string, chainId: string, trending: boolean): FinderPool | undefined {
  const attributes = item?.attributes ?? {};
  const address = typeof attributes.address === 'string' ? attributes.address : '';
  const dex = GECKO_DEXES[String(item?.relationships?.dex?.data?.id ?? '')];
  if (!dex || !ADDRESS.test(address) || !botOn(dex.dex, chainId)) return undefined;
  const name = typeof attributes.name === 'string' ? attributes.name : '';
  const fee = feeInName(name);
  const read = geckoPair(item);
  if (!read) return undefined;
  if (fee === undefined && !onePoolPerPair(dex.dex)) return undefined;
  const { symbols } = read;
  const tokens = poolTokens(dex.dex, chainId, read.tokens);
  const tvl = finite(attributes.reserve_in_usd);
  const volume = finite((attributes.volume_usd as Record<string, unknown> | undefined)?.h24);
  if (!tokens || tvl === undefined || tvl <= 0 || volume === undefined || fee === undefined) return undefined;
  // what the liquidity keeps of the fees (the protocol takes a share)
  const fees = ((volume * fee) / 1_000_000) * lpShare(dex.dex, fee, chainId);
  const apy = (fees / tvl) * 365 * 100;
  const created = typeof attributes.pool_created_at === 'string' ? Date.parse(attributes.pool_created_at) : NaN;
  return sourceEntry({
    source: 'geckoterminal',
    chainId,
    dex: dex.dex,
    project: dex.project,
    address,
    symbols,
    tokens,
    fee,
    tvlUsd: tvl,
    apy,
    apyBase: apy,
    volumeUsd1d: volume,
    feesUsd1d: fees,
    createdAt: Number.isFinite(created) ? created : undefined,
    trending: trending || undefined,
    url: `https://www.geckoterminal.com/${network}/pools/${address.toLowerCase()}`,
  });
}

/**
 * The share of a swap's fee the pool leaves the liquidity, by DEX, chain and fee tier: read on 22.12.2026 at the two
 * largest pools of each tier (slot0.feeProtocol, Algebra's communityFee), and the same as in DefiLlama's fee APRs (its
 * fees over volume times fee). GeckoTerminal and DexScreener name the volume only.
 * - Uniswap V3: a quarter to the protocol up to 0.05 %, a sixth above (nothing on Avalanche and Unichain).
 * - PancakeSwap V3: 12 %, on BNB Chain 33 % at 0.01 %, 34 % at 0.05 %, 32 % else (the CAKE farms read it at the pool).
 *   Agni the same as on BNB Chain (31.12.2026, all 16 of its larger pools).
 * - SushiSwap, Fluxion, Ramses on Robinhood Chain: a quarter. Project X: a seventh. HyperSwap: a sixth. QuickSwap,
 *   Camelot: 15 %.
 */
export function lpShare(dex: DexId, fee: number, chainId: string): number {
  switch (dex) {
    case 'uniswap-v3':
      return chainId === '43114' || chainId === '130' ? 1 : fee <= 500 ? 3 / 4 : 5 / 6;
    case 'pancake-v3':
    case 'agni':
      return dex === 'pancake-v3' && chainId !== '56' ? 0.88 : fee === 100 ? 0.67 : fee === 500 ? 0.66 : 0.68;
    case 'sushi-v3':
    case 'fluxion':
      return 3 / 4;
    case 'ramses-v3':
      return chainId === '4663' ? 3 / 4 : 1;
    case 'project-x':
      return 6 / 7;
    case 'hyperswap-v3':
      return 5 / 6;
    case 'quickswap-v3':
    case 'camelot-v3':
      return 0.85;
    default:
      return 1;
  }
}

// ------------------------------------------------------------------ DexScreener (pools of the ETF catalog, CAKE farms)

export const DEXSCREENER_API = 'https://api.dexscreener.com';

/** DexScreener's names of the chains of the app. */
export const DEXSCREENER_CHAINS: Record<string, string> = {
  '1': 'ethereum',
  '8453': 'base',
  '42161': 'arbitrum',
  '10': 'optimism',
  '56': 'bsc',
  '137': 'polygon',
  '43114': 'avalanche',
  '130': 'unichain',
  '57073': 'ink',
  '4663': 'robinhood',
  '5042': 'arc',
  '5000': 'mantle',
  '999': 'hyperevm',
};

/** DefiLlama's project of each DEX (the finder names DEXes by it). */
export const DEX_PROJECTS: Record<DexId, string> = {
  aero: 'aero-slipstream',
  'uniswap-v3': 'uniswap-v3',
  'uniswap-v4': 'uniswap-v4',
  'pancake-v3': 'pancakeswap-amm-v3',
  'sushi-v3': 'sushiswap-v3',
  fluxion: 'fluxion-network',
  'project-x': 'project-x',
  'hyperswap-v3': 'hyperswap-v3',
  'quickswap-v3': 'quickswap-v3',
  'camelot-v3': 'camelot-v3',
  'pharaoh-v3': 'pharaoh-v3',
  'ramses-v3': 'ramses-v3',
  'blackhole-clmm': 'blackhole-clmm',
  'thena-integral': 'thena-integral',
  kittenswap: 'kittenswap-algebra',
  'nest-cl': 'nest-cl',
  hybra: 'hybra-v4',
  'supernova-cl': 'supernova-cl',
  alandale: 'alandale-v3',
  'community-v3': 'communityv3',
  agni: 'agni-finance',
  aerodrome: 'aerodrome-slipstream',
  'aerodrome-2': 'aerodrome-slipstream',
  'aerodrome-3': 'aerodrome-slipstream',
  velodrome: 'velodrome-v3',
  up: 'up',
  fables: 'fables',
};

/**
 * Pools whose live numbers come from DexScreener: all of the catalog's but those with a gauge read from the chain
 * (Aero, up.: their APR is the rewards of staking, not the fees).
 */
export function dexscreenerPools(pools: readonly RwaPool[]): RwaPool[] {
  return pools.filter((pool) => pool.dex !== 'aero' && pool.dex !== 'up' && DEXSCREENER_CHAINS[pool.chainId] !== undefined);
}

/** DexScreener's calls for the live numbers of pools: up to 30 pools of one chain each. */
export function dexscreenerPoolUrls(pools: readonly Pick<RwaPool, 'chainId' | 'address'>[]): { chainId: string; url: string }[] {
  const byChain = new Map<string, string[]>();
  for (const pool of pools) byChain.set(pool.chainId, [...(byChain.get(pool.chainId) ?? []), pool.address]);
  const urls: { chainId: string; url: string }[] = [];
  for (const [chainId, addresses] of [...byChain].sort(([a], [b]) => a.localeCompare(b))) {
    const chain = DEXSCREENER_CHAINS[chainId];
    if (!chain) continue;
    const sorted = [...new Set(addresses)].sort();
    for (let start = 0; start < sorted.length; start += 30) {
      urls.push({ chainId, url: `${DEXSCREENER_API}/latest/dex/pairs/${chain}/${sorted.slice(start, start + 30).join(',')}` });
    }
  }
  return urls;
}

/** A pool DexScreener is asked about: the catalog's, or a CAKE farm read from the chain (with its share of the fee). */
export type ScreenerPool = RwaPool & { lpFeeShare?: number };

/**
 * The CAKE farms of the chain's list as pools to ask DexScreener about (by "chainId:address"): DefiLlama has no
 * PancakeSwap V3 pools on BNB Chain, so their volume and fees come from there.
 */
export function farmScreenerPools(pools: readonly FinderPool[]): Map<string, ScreenerPool> {
  const known = new Map<string, ScreenerPool>();
  for (const pool of pools) {
    if (!farmKeepsFees(pool.gauge) || !pool.chainId || !pool.address || pool.fee === undefined || pool.tokens?.length !== 2) continue;
    if (!pool.bot || DEXSCREENER_CHAINS[pool.chainId] === undefined) continue;
    const address = pool.address.toLowerCase();
    known.set(`${pool.chainId}:${address}`, {
      chainId: pool.chainId,
      address,
      dex: pool.bot,
      fee: pool.fee,
      tokens: [pool.tokens[0]!.toLowerCase(), pool.tokens[1]!.toLowerCase()],
      ...(pool.gauge?.lpFeeShare !== undefined ? { lpFeeShare: pool.gauge.lpFeeShare } : {}),
    });
  }
  return known;
}

type ScreenerPair = {
  pairAddress?: unknown;
  baseToken?: { address?: unknown; symbol?: unknown };
  quoteToken?: { address?: unknown; symbol?: unknown };
  liquidity?: { usd?: unknown };
  volume?: { h24?: unknown };
  pairCreatedAt?: unknown;
};

/**
 * DexScreener's answer for pools of one chain (`known`: the catalog's pools by "chainId:address"): the finder's
 * entries, the APR from the last day's volume and the fee kept in the catalog (fees only, like GeckoTerminal's).
 */
export function parseDexscreenerPools(raw: unknown, chainId: string, known: ReadonlyMap<string, ScreenerPool>): FinderPool[] {
  const pairs = (raw as { pairs?: unknown } | undefined)?.pairs;
  if (pairs === null) return [];
  if (!Array.isArray(pairs)) throw new Error('unerwartete Antwort');
  const chain = DEXSCREENER_CHAINS[chainId];
  const out: FinderPool[] = [];
  for (const pair of pairs as ScreenerPair[]) {
    const address = typeof pair?.pairAddress === 'string' ? pair.pairAddress.toLowerCase() : '';
    const pool = known.get(`${chainId}:${address}`);
    if (!pool || !chain || isUnpriced(pair)) continue;
    const symbolOf = new Map<string, string>();
    for (const side of [pair.baseToken, pair.quoteToken]) {
      if (typeof side?.address === 'string' && typeof side.symbol === 'string') symbolOf.set(side.address.toLowerCase(), side.symbol);
    }
    const symbols = pool.tokens.map((token) => symbolOf.get(token));
    if (symbols.some((symbol) => !symbol)) continue;
    const tvl = finite(pair.liquidity?.usd);
    const volume = finite(pair.volume?.h24) ?? 0;
    if (tvl === undefined || tvl <= 0) continue;
    // what the liquidity keeps: the share read at the pool, else the DEX's
    const fees = ((volume * pool.fee) / 1_000_000) * (pool.lpFeeShare ?? lpShare(pool.dex, pool.fee, chainId));
    const apy = (fees / tvl) * 365 * 100;
    const created = finite(pair.pairCreatedAt);
    const entered = sourceEntry({
      source: 'dexscreener',
      chainId,
      dex: pool.dex,
      project: DEX_PROJECTS[pool.dex],
      address: pool.address,
      symbols: symbols as string[],
      tokens: [...pool.tokens],
      fee: pool.fee,
      hook: pool.hook,
      tvlUsd: tvl,
      apy,
      apyBase: apy,
      volumeUsd1d: volume,
      feesUsd1d: fees,
      createdAt: created,
      url: `https://dexscreener.com/${chain}/${pool.address}`,
    });
    if (entered) {
      if (pool.tickSpacing !== undefined) entered.tickSpacing = pool.tickSpacing;
      out.push(entered);
    }
  }
  return out;
}

/** DefiLlama's project of each DEX on Solana, and how it names the kind of pool ("Concentrated - 0.25%"). */
const SOLANA_PROJECTS: Record<SolanaClmmDex, string> = {
  orca: 'orca-dex',
  raydium: 'raydium-amm',
  meteora: 'meteora-dlmm',
  byreal: 'byreal',
  pancake: 'pancakeswap-solana',
};

/** DexScreener's calls for the catalog's pools on Solana, up to 30 each. */
export function dexscreenerSolanaUrls(pools: readonly Pick<RwaSolanaPool, 'address'>[]): string[] {
  const addresses = [...new Set(pools.map((pool) => pool.address))].sort();
  const urls: string[] = [];
  for (let start = 0; start < addresses.length; start += 30) urls.push(`${DEXSCREENER_API}/latest/dex/pairs/solana/${addresses.slice(start, start + 30).join(',')}`);
  return urls;
}

/**
 * DexScreener's answer for the catalog's pools on Solana (addresses are case-sensitive there): the finder's entries,
 * the APR from the last day's volume and the fee read from the pool, as far as the liquidity gets it. Written like
 * DefiLlama's entries of these DEXes, so that everything that reads them reads these too.
 */
export function parseDexscreenerSolana(raw: unknown, known: ReadonlyMap<string, RwaSolanaPool>): FinderPool[] {
  const pairs = (raw as { pairs?: unknown } | undefined)?.pairs;
  if (pairs === null) return [];
  if (!Array.isArray(pairs)) throw new Error('unerwartete Antwort');
  const out: FinderPool[] = [];
  for (const pair of pairs as ScreenerPair[]) {
    const pool = typeof pair?.pairAddress === 'string' ? known.get(pair.pairAddress) : undefined;
    if (!pool || isUnpriced(pair)) continue;
    const symbols = pool.tokens.map((mint) => [pair.baseToken, pair.quoteToken].find((side) => side?.address === mint)?.symbol);
    if (!symbols.every((symbol): symbol is string => typeof symbol === 'string' && symbol !== '')) continue;
    const tvl = finite(pair.liquidity?.usd);
    const entry = tvl === undefined ? undefined : solanaEntry(pool, { symbols, tvlUsd: tvl, volumeUsd1d: finite(pair.volume?.h24) ?? 0, createdAt: finite(pair.pairCreatedAt) });
    if (entry) out.push(entry);
  }
  return out;
}

/** What is known of a pool's day on Solana. */
export interface SolanaNumbers {
  symbols: readonly string[];
  tvlUsd: number;
  volumeUsd1d: number;
  /** The positions' part of the fees, where the DEX names it; else the volume at the pool's fee counts. */
  feesUsd1d?: number;
  /** The mean volume of a day over the last 7. */
  weekUsd?: number;
  createdAt?: number;
}

/** The finder's entry of a pool on Solana, written like DefiLlama's of these DEXes; undefined for one too small or without a kind. */
export function solanaEntry(pool: RwaSolanaPool, { symbols, tvlUsd, volumeUsd1d, feesUsd1d, weekUsd, createdAt }: SolanaNumbers): FinderPool | undefined {
  if (!(tvlUsd >= MIN_SOURCE_TVL_USD)) return undefined;
  const kind = classifySolana(symbols.join('-'), pool.tokens);
  const fees = feesUsd1d ?? ((volumeUsd1d * pool.fee) / 1_000_000) * SOLANA_LP_SHARE[pool.dex];
  const apy = (fees / tvlUsd) * 365 * 100;
  if (!kind || !(apy <= MAX_APY)) return undefined;
  const percent = `${pool.fee / 10_000}%`;
  const project = SOLANA_PROJECTS[pool.dex];
  const taker = pool.transferBps ? pool.transferBps.indexOf(Math.max(...pool.transferBps)) : -1;
  // (DexScreener does not know Byreal: its page of such a pool is empty)
  const elsewhere = pool.dex === 'byreal';
  return {
    id: `solana:${pool.address}`,
    chain: 'Solana',
    project,
    dex: dexName(project),
    pair: solanaPairName(symbols),
    tokens: [...pool.tokens],
    ...(isRaydiumKind(pool.dex) ? { poolMeta: `Concentrated - ${percent}` } : pool.dex === 'meteora' ? { poolMeta: `${percent} - binStep ${pool.binStep}` } : {}),
    fee: pool.fee,
    categories: kind.categories,
    kind: kind.kind,
    tvlUsd,
    apy,
    apyBase: apy,
    // (the week at the part of the volume the day's fees were)
    ...(weekUsd !== undefined ? { volumeUsd7d: weekUsd * 7, ...(volumeUsd1d > 0 ? { apyBase7d: (((fees / volumeUsd1d) * weekUsd) / tvlUsd) * 36_500 } : {}) } : {}),
    volumeUsd1d,
    feesUsd1d: fees,
    createdAt,
    ...(taker >= 0 ? { transferFee: { symbol: symbols[taker]!, bps: pool.transferBps![taker]! } } : {}),
    solana: pool.dex,
    url: elsewhere ? `https://www.geckoterminal.com/solana/pools/${pool.address}` : `https://dexscreener.com/solana/${pool.address}`,
    address: pool.address,
    sources: [elsewhere ? 'geckoterminal' : 'dexscreener'],
  };
}

/**
 * Leaves out of `pools` (on Solana, with their addresses) those of the list so far (`llama`), whose entries have a
 * history: each such entry gets the address, the fee and what a token keeps of a transfer. DefiLlama names no address.
 * Raydium's and Meteora's pools are told by fee and bin step, Orca's by the money in them; of several the closest ones
 * belong together, each entry once. (On 31.12.2026 that was the pool whose fee DefiLlama's own numbers tell in 241 of
 * 245 cases, the other four had the same money to a hair: there the fee decides.)
 */
export function newOnSolana(llama: readonly FinderPool[], pools: readonly FinderPool[]): FinderPool[] {
  const key = (pool: FinderPool) => `${pool.solana}|${[...(pool.tokens ?? [])].sort().join('|')}`;
  const known = new Map(llama.flatMap((pool) => (pool.solana && pool.address ? [[pool.address, pool] as const] : [])));
  const open = new Map<string, FinderPool[]>();
  for (const pool of llama) if (pool.solana && !pool.address) open.set(key(pool), [...(open.get(key(pool)) ?? []), pool]);
  const meets = (entry: FinderPool, pool: FinderPool): number | undefined => {
    const apart = Math.abs(Math.log((entry.tvlUsd + 1) / (pool.tvlUsd + 1)));
    if (entry.fee !== undefined) return entry.fee === pool.fee && meteoraBinStep(entry) === meteoraBinStep(pool) ? apart : undefined;
    // (a trade since DefiLlama's reading moves the money a little, not by half)
    if (apart >= Math.log(2)) return undefined;
    const fee = entry.volumeUsd1d && pool.fee ? feesPerDay(entry) / entry.volumeUsd1d / ((pool.fee / 1_000_000) * SOLANA_LP_SHARE[pool.solana!]) : 0;
    return apart + (fee > 0 ? 0.05 * Math.min(2, Math.abs(Math.log(fee))) : 0.1);
  };
  const pairs = pools
    .filter((pool) => !known.has(pool.address ?? ''))
    .flatMap((pool) => (open.get(key(pool)) ?? []).flatMap((entry) => ({ entry, pool, apart: meets(entry, pool) })))
    .filter((pair): pair is typeof pair & { apart: number } => pair.apart !== undefined)
    .sort((a, b) => a.apart - b.apart);
  const taken = new Set<FinderPool>();
  const found = new Map<FinderPool, FinderPool>();
  for (const { entry, pool } of pairs) {
    if (taken.has(entry) || found.has(pool)) continue;
    taken.add(entry);
    found.set(pool, entry);
  }
  return pools.filter((pool) => {
    const same = known.get(pool.address ?? '') ?? found.get(pool);
    if (!same) return true;
    same.address ??= pool.address;
    same.fee ??= pool.fee;
    if (pool.transferFee) same.transferFee ??= pool.transferFee;
    return false;
  });
}

// ------------------------------------------------------------------ merge

/** The keys of the sources' entries: these stay the same while the list is put together again with every source that answers. */
const pairKeys = new WeakMap<FinderPool, string>();
/** What tells pools apart: chain, DEX and the tokens (any order). */
function pairKey(pool: FinderPool): string | undefined {
  if (!pool.chainId || !pool.bot || pool.tokens?.length !== 2) return undefined;
  let key = pairKeys.get(pool);
  if (key === undefined) {
    const [a, b] = [pool.tokens[0]!.toLowerCase(), pool.tokens[1]!.toLowerCase()];
    pairKeys.set(pool, (key = `${pool.chainId}|${pool.bot}|${a < b ? a : b}|${a < b ? b : a}`));
  }
  return key;
}

/**
 * The DefiLlama entry of a pool a source names by address: same chain, DEX and tokens, and the same fee tier (Aero
 * and Pharaoh: tick spacing, which of the other sources only the chain names; one pool per pair at Algebra). KyberSwap
 * counts Uniswap's protocol fee into a V4 pool's fee, which is at most 0.1 % more than the pool's own. DefiLlama rounds a
 * V4 pool's fee to 0.01 %, and what it says of one whose hook changes the fee is another number than the one measured:
 * such a pool is told by its money alone. Where two pools of a pair have the same fee, the money tells them apart too.
 */
function matchLlama(candidates: FinderPool[] | undefined, pool: FinderPool): FinderPool | undefined {
  if (!candidates?.length || !pool.bot) return undefined;
  if (onePoolPerPair(pool.bot)) {
    const same = candidates.filter((candidate) => !candidate.feePool === !pool.feePool);
    return same.length === 1 ? same[0] : undefined;
  }
  // pools read from the chain know their tick spacing, DefiLlama names it ("CL100 - dynamic fee")
  if (keyedByTickSpacing(pool.bot) && pool.tickSpacing !== undefined) {
    const same = candidates.find((candidate) => candidate.tickSpacing === pool.tickSpacing);
    if (same || pool.sources?.[0] !== 'chain') return same;
    // a pool read from the chain whose DefiLlama entry names no tick spacing (Pharaoh, Ramses: "CL 0.05%", Hybra:
    // "Dynamic-fee CL"): the entry of the pair with about the same TVL
    let best: FinderPool | undefined;
    for (const candidate of candidates) {
      if (candidate.tickSpacing !== undefined || !(candidate.tvlUsd > 0) || !(pool.tvlUsd > 0)) continue;
      const off = Math.abs(Math.log(candidate.tvlUsd / pool.tvlUsd));
      if (off <= Math.log(1.5) && (!best || off < Math.abs(Math.log(best.tvlUsd / pool.tvlUsd)))) best = candidate;
    }
    return best;
  }
  if (pool.fee === undefined || pool.bot === 'aero' || pool.bot === 'pharaoh-v3' || pool.bot === 'ramses-v3') return undefined;
  if (pool.bot === 'uniswap-v4') {
    const rounded = Math.round(pool.fee / 100) * 100;
    let best: FinderPool | undefined;
    for (const candidate of candidates) {
      if (candidate.fee === undefined || (candidate.fee !== rounded && (candidate.fee > pool.fee || pool.fee > candidate.fee + 1000))) continue;
      // DefiLlama does not say which of its pools have a hook: beside one without, it is told by its money
      if (pool.hook && (candidate.fee !== pool.fee || !sameMoney(candidate, pool))) continue;
      if (!best || candidate.fee > best.fee! || (candidate.fee === best.fee && apart(candidate, pool) < apart(best, pool))) best = candidate;
    }
    if (best || !pool.hook) return best;
    const near = candidates.filter((candidate) => apart(candidate, pool) <= Math.log(1.05));
    return near.sort((a, b) => apart(a, pool) - apart(b, pool))[0];
  }
  return candidates.find((candidate) => candidate.fee === pool.fee);
}

/** How far the TVL of two entries is apart (0: the same; the logarithm of how many times). */
const apart = (a: FinderPool, b: FinderPool): number => (a.tvlUsd > 0 && b.tvlUsd > 0 ? Math.abs(Math.log(a.tvlUsd / b.tvlUsd)) : Infinity);
/** Two sources count about the same TVL (at most half as much again). */
const sameMoney = (a: FinderPool, b: FinderPool): boolean => apart(a, b) <= Math.log(1.5);

/**
 * DefiLlama's numbers of a pool the app read from the chain, where the chain says otherwise. Its rewards: they are the
 * gauge's rate over the TVL, on 23.12.2026 in the median the same as DefiLlama's on Aero, Blackhole, Thena, KittenSwap
 * and Supernova. But DefiLlama keeps the numbers of small pools for days (USDC/cbBTC on Ethereum 416 % instead of 62 %)
 * and has single ones wrong (HYBR/WHYPE 332 % instead of 6 %). No rate at all may be the hour before the new week's.
 */
function takeChain(target: FinderPool, other: FinderPool): void {
  if (other.sources?.[0] !== 'chain' || target.sources?.[0] !== 'defillama' || !(other.tvlUsd > 0) || !(target.tvlUsd > 0)) return;
  takeChainTvl(target, other);
  const year = other.gauge?.rewardsUsdYear;
  if (!year) return;
  const reward = (year / target.tvlUsd) * 100;
  const shown = target.apyReward ?? 0;
  if (shown * SAME_TVL <= reward && reward * SAME_TVL <= shown) return;
  target.apy += reward - shown;
  target.apyReward = reward;
}

/** A DefiLlama entry of Pharaoh or Ramses the chain was not read for: no numbers worth showing (see ownNumbers). */
const unread = (pool: FinderPool): boolean =>
  (pool.bot === 'pharaoh-v3' || pool.bot === 'ramses-v3') && pool.sources?.[0] === 'defillama' && !pool.gauge?.rewardsFromChain;

/**
 * Two tokens the app does not know (isMoney), and only GeckoTerminal counts dollars in the pool: it takes the one's price from the
 * other. QUSD/M1 on Polygon had 2,853 million $ that way on 29.12.2026, the largest pool of the whole list, and
 * DexScreener names neither a price nor any money for it. (The other lists check their prices; it was one pool of 6,920.)
 */
const outOfThinAir = ({ sources, chainId, tokens }: FinderPool): boolean =>
  sources?.length === 1 && sources[0] === 'geckoterminal' && chainId !== undefined && tokens?.length === 2 && !tokens.some((token) => isMoney(chainId, token));

/**
 * Whether GeckoTerminal alone names a pool, against a token nobody knows: it counts that token at whatever its maker made it
 * cost. Of 29 such pools eight held next to nothing on 31.12.2026: Pilly/USDG on Robinhood Chain 0 $ of 1,009 million (the
 * largest pool of the whole list), JPG/USDC on Polygon 212 $ of 2.2 million. Of the 74 with two known tokens all were right.
 * The app shows such a pool once somebody has looked at it on its chain (pool-finder.ts).
 */
export const isHearsay = ({ sources, chainId, tokens }: FinderPool): boolean =>
  sources?.length === 1 && sources[0] === 'geckoterminal' && chainId !== undefined && tokens?.length === 2 && !tokens.every((token) => isMoney(chainId, token));

/**
 * Pharaoh and Ramses: DefiLlama's APRs are not the pools' (on 23.12.2026 SAVAX/WAVAX 30 % rewards instead of 0.5 %, and
 * single fee APRs more than 100 times the whole swap fee; its 30-day mean there 1,435 %). So the rewards are the
 * gauge's, the fees the volume times the fee and the share the pool leaves its positions, all read from the chain, and
 * there is no mean.
 */
function ownNumbers(pool: FinderPool): void {
  const gauge = pool.gauge;
  if (!gauge?.rewardsFromChain || !(pool.tvlUsd > 0)) return;
  const { swapFee, lpFeeShare } = gauge;
  const fees =
    lpFeeShare === 0
      ? 0
      : pool.volumeUsd1d !== undefined && swapFee !== undefined && lpFeeShare !== undefined
        ? ((pool.volumeUsd1d * swapFee) / 1_000_000) * lpFeeShare
        : undefined;
  pool.feesUsd1d = fees;
  pool.apyBase = fees === undefined ? undefined : (fees * 36_500) / pool.tvlUsd;
  pool.apyReward = gauge.rewardsUsdYear === undefined ? undefined : (gauge.rewardsUsdYear / pool.tvlUsd) * 100;
  pool.apy = (pool.apyBase ?? 0) + (pool.apyReward ?? 0);
  if (fees) pool.gauge = { ...gauge, feesUsdYear: fees * 365 };
  delete pool.apyMean30d;
  delete pool.apyBase7d;
}

/**
 * DefiLlama's TVL of a pool the app read from the chain is another one: the chain's counts, with its APRs (WETH/VVV on
 * Aero 4.7 million $ at DefiLlama on 23.12.2026, 2.5 million $ on the chain; its rewards then earn twice as much).
 * Fees the chain's reading does not know stay DefiLlama's: spread over more money, but never more APR for less (the
 * money may have left with its part of the fees, as in src/pool-check.ts).
 */
function takeChainTvl(target: FinderPool, other: FinderPool): void {
  const ratio = target.tvlUsd / other.tvlUsd;
  if (ratio >= SAME_TVL && ratio <= 1 / SAME_TVL) return;
  const scaled = (apr: number | undefined) => (apr === undefined ? undefined : apr * ratio);
  const apyBase = other.apyBase ?? (ratio < 1 ? scaled(target.apyBase) : target.apyBase);
  const apyReward = other.apyReward ?? scaled(target.apyReward);
  target.apy = apyBase === undefined && apyReward === undefined ? target.apy * ratio : (apyBase ?? 0) + (apyReward ?? 0);
  if (apyBase !== undefined) target.apyBase = apyBase;
  if (apyReward !== undefined) target.apyReward = apyReward;
  if (other.feesUsd1d !== undefined) target.feesUsd1d = other.feesUsd1d;
  target.tvlUsd = other.tvlUsd;
}

/** Adds what another source knows of the same pool; the numbers of the first source stay. */
function enrich(target: FinderPool, other: FinderPool): void {
  const source = other.sources?.[0];
  if (source && !target.sources?.includes(source)) target.sources = [...(target.sources ?? ['defillama']), source];
  target.address ??= other.address;
  target.hook ??= other.hook;
  takeChain(target, other);
  target.feesUsd1d ??= other.feesUsd1d;
  target.volumeUsd1d ??= other.volumeUsd1d;
  target.volumeUsd7d ??= other.volumeUsd7d;
  target.createdAt ??= other.createdAt;
  target.tickSpacing ??= other.tickSpacing;
  if (other.feePool) target.feePool = true;
  target.gauge ??= other.gauge;
  // a pool read from the chain without its fees (PancakeSwap's CAKE farms): the other source's fees of the last day
  // over the chain's TVL (the same money the CAKE APR is counted on), else its fee APR
  if (target.sources?.[0] === 'chain' && target.apyBase === undefined) {
    const apyBase =
      other.feesUsd1d !== undefined && Number.isFinite(other.feesUsd1d) && target.tvlUsd > 0
        ? ((other.feesUsd1d * 365) / target.tvlUsd) * 100
        : other.apyBase;
    if (apyBase !== undefined && Number.isFinite(apyBase)) {
      target.apyBase = apyBase >= 100 ? Math.round(apyBase) : Math.round(apyBase * 100) / 100;
      target.apy += target.apyBase;
    }
  }
  if (target.gauge && target.gauge.feesUsdYear === undefined && farmKeepsFees(target.gauge) && other.feesUsd1d !== undefined) {
    target.gauge = { ...target.gauge, feesUsdYear: other.feesUsd1d * 365 };
  }
  if (other.trending) target.trending = true;
  if (other.merkl) target.merkl = other.merkl;
}

/**
 * One list of all sources: DefiLlama's pools (history, 30-day mean) first, the pools of the other sources matched to
 * them by address or by chain, DEX, tokens and fee tier (Aero: tick spacing), the rest as entries of their own (give
 * `others` with the pools read from the chain first, whose addresses the other sources then find, and the sources of
 * fee APRs before Merkl, whose entries have only the rewards). Rewards of a Merkl campaign
 * are added to the APR of an entry whose source does not count them (DefiLlama, GeckoTerminal). Trending marks of
 * GeckoTerminal mark the entries with the same address. Only pools the bot can deposit into are kept.
 */
export function mergePools(llama: readonly FinderPool[], others: readonly FinderPool[][], trending: readonly TrendingMark[] = []): FinderPool[] {
  const result: FinderPool[] = [];
  const byAddress = new Map<string, FinderPool>();
  const byPair = new Map<string, FinderPool[]>();
  const addressKey = (chainId: string | undefined, address: string | undefined) =>
    chainId && address ? `${chainId}|${address.toLowerCase()}` : undefined;
  // (whoever names it: no pool holds a billion)
  const real = (pool: FinderPool) => depositable(pool) && pool.tvlUsd <= MOST_POOL_USD;
  for (const pool of llama) {
    if (!real(pool)) continue;
    const copy: FinderPool = { ...pool, sources: pool.sources ?? ['defillama'] };
    result.push(copy);
    const key = pairKey(pool);
    if (!key) continue;
    const same = byPair.get(key);
    if (same) same.push(copy);
    else byPair.set(key, [copy]);
  }
  for (const list of others) {
    const onSolana = list.filter((pool) => pool.solana && real(pool));
    if (onSolana.length) result.push(...newOnSolana(result, onSolana).map((pool) => ({ ...pool, sources: [...(pool.sources ?? [])] })));
    for (const pool of list) {
      if (pool.solana || !real(pool)) continue;
      const key = addressKey(pool.chainId, pool.address);
      let target = key ? byAddress.get(key) : undefined;
      if (!target) {
        const pair = pairKey(pool);
        // a DefiLlama entry stands for one pool: the first address that matches it
        const free = pair ? byPair.get(pair)?.filter(({ address }) => address === undefined || address === pool.address) : undefined;
        target = matchLlama(free, pool);
      }
      if (target) {
        enrich(target, pool);
      } else {
        target = { ...pool, sources: [...(pool.sources ?? [])] };
        result.push(target);
      }
      if (key) byAddress.set(key, target);
    }
  }
  for (const mark of trending) {
    const pool = byAddress.get(`${mark.chainId}|${mark.address}`);
    if (pool) pool.trending = true;
  }
  for (const pool of result) ownNumbers(pool);
  const shown = result.filter((pool) => !unread(pool) && !outOfThinAir(pool));
  // Merkl's rewards on top where the shown numbers do not have them yet
  for (const pool of shown) {
    const primary = pool.sources?.[0] ?? 'defillama';
    if (!pool.merkl || primary === 'merkl' || primary === 'kyberswap') continue;
    if (primary === 'defillama' && (pool.apyReward ?? 0) > 0) continue;
    pool.apyReward = (pool.apyReward ?? 0) + pool.merkl.apr;
    pool.apy += pool.merkl.apr;
  }
  return shown;
}
