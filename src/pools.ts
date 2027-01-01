// Pool finder: the pools with the best yield on EVM chains, for BTC, ETH, XRP, stablecoins or any pair. The data is
// the yields list of DefiLlama (yields.llama.fi/pools: one entry per pool of most DEXes, with TVL and APY), read and
// filtered on the phone, together with the lists of more sources (KyberSwap, Merkl, GeckoTerminal; see
// pool-sources.ts). The finder shows only pools the bot can deposit into.
import { breathe } from './breathe.ts';
import { CHAINS } from './chains.ts';
import { COINBASE_CHAIN, coinbaseTokenNumber } from './coinbase-tokens.ts';
import { CURRENCY_CODES, currencyAt, currencyNamed, isCurrency } from './currencies.ts';
import { type DexId, dexContracts, dexInfo, hasFeePools, keyedByTickSpacing, onePoolPerPair } from './dexes.ts';
import { isStranger, trustedToken } from './fund-tokens.ts';
import { knownWeth, listedDollar } from './prices.ts';
import { tokenName } from './readable.ts';
import { type RwaKind, rwaPoolCategory, rwaTokenAt, rwaTokenOnSolana } from './rwa.ts';
import { matchesWords, meaningWords } from './search.ts';
import { reachOfRange } from './solana/meteora-dlmm.ts';
import { solanaStock, stockTokenAt } from './stock-tokens.ts';
import { listedToken } from './token-list.ts';
import type { HookFee } from './uniswap-v4.ts';

/** The list everything comes from (Yields.java reads it on Android). */
export const YIELDS_URL = 'https://yields.llama.fi/pools';
/** Pools with less money in them are left out (Yields.java filters the same). */
export const MIN_TVL_USD = 1_000;
/**
 * Higher APYs are left out: numbers like that come from a pool with almost nothing in it or a broken price. Below it
 * the finder shows "gambles" (GAMBLE_APY and more) with a warning. DefiLlama's own "outlier" flag is not used: it
 * also marks the biggest pools of new deployments (one day of history), exactly the ones with the best yields.
 */
export const MAX_APY = 100_000;
/** From this APR on a pool is a gamble: a new or tiny pool, a token that may be worth nothing tomorrow. */
export const GAMBLE_APY = 300;
/**
 * Pools with a higher fee tier (millionths: 30,000 = 3 %) are left out. Such pools are mostly traps (a fee of 50 % and
 * more), and every swap the bot makes in the pool to get the ratio of a range would pay that fee.
 */
export const MAX_FEE = 30_000;
/** With less history than this (days), the 30-day mean says little. */
export const MIN_DAYS_FOR_MEAN = 7;
/**
 * The 30-day mean counts only up to this many times the APR of the last days, plus MEAN_MARGIN points (the mirror of
 * isSpike: a mean that far above the last days is distorted or out of date, see meanDistorted).
 */
export const MEAN_FACTOR = 2;
export const MEAN_MARGIN = 10;

/** One entry of the yields list, only the fields the finder uses (Yields.java keeps just these). */
export interface YieldPool {
  /** DefiLlama's id of the pool (its page: defillama.com/yields/pool/<id>). */
  pool: string;
  chain: string;
  /** Slug of the protocol, e.g. "aero-slipstream", "uniswap-v3". */
  project: string;
  /** Tokens joined with "-", e.g. "WETH-USDC". */
  symbol: string;
  tvlUsd: number;
  apy?: number | null;
  apyBase?: number | null;
  apyReward?: number | null;
  apyMean30d?: number | null;
  /** Fee APY of the last 7 days. */
  apyBase7d?: number | null;
  /** Change of the APY in points over 1, 7 and 30 days. */
  apyPct1D?: number | null;
  apyPct7D?: number | null;
  apyPct30D?: number | null;
  volumeUsd1d?: number | null;
  volumeUsd7d?: number | null;
  /** How much the APY varies from day to day (DefiLlama's standard deviation; below 0.1 is very steady). */
  sigma?: number | null;
  /** "yes" if the pool's tokens can move apart (impermanent loss), "no" for pairs of the same value. */
  ilRisk?: string | null;
  stablecoin?: boolean | null;
  /** "multi" for a pool of two or more tokens, "single" for lending and staking. */
  exposure?: string | null;
  /** Fee tier or kind of pool, e.g. "0.05%" or "CL100 - dynamic fee". */
  poolMeta?: string | null;
  outlier?: boolean | null;
  /** Days of history DefiLlama has of the pool. */
  count?: number | null;
  /** Addresses of the tokens, in the order of the symbol. */
  underlyingTokens?: string[] | null;
}

/** Where the finder has a pool from. */
export type PoolSource = 'defillama' | 'kyberswap' | 'merkl' | 'geckoterminal' | 'chain' | 'dexscreener';

export const SOURCE_NAMES: Record<PoolSource, string> = {
  defillama: 'DefiLlama',
  kyberswap: 'KyberSwap',
  merkl: 'Merkl',
  geckoterminal: 'GeckoTerminal',
  chain: 'Chain',
  dexscreener: 'DexScreener',
};

/**
 * What a new position in a pool with a gauge (Aero, up.) would earn, read from the chain (src/gauge-pools.ts). Staked
 * it gets the rewards for its share of the staked liquidity at the price, unstaked the fees for its share of all the
 * liquidity there (less the voters' share): the narrower the range, the more liquidity per dollar, the bigger the share,
 * as long as the price stays inside. A position worth A next to liquidity worth M over the same width (at the price
 * now) gets the share A / (M + A).
 */
export interface GaugeAprs {
  /** As aero.xyz shows it: the rewards for the staked liquidity in the one tick spacing around the price (percent). */
  tick?: number;
  /** Rewards of the gauge in a year, in dollars (at the rate of the last day). */
  rewardsUsdYear?: number;
  /** Fees in a year that all the liquidity at the price would keep unstaked (after the voters' share), in dollars. */
  feesUsdYear?: number;
  /**
   * By ±percent around the price, as the bot opens the range (rounded to the tick spacing): the dollar value the
   * liquidity at the price would have over that width, the staked part and all of it. `bookedApr`: what a small
   * position of that width got in fees over the last day, by the pool's own books (percent, src/pool-books.ts).
   */
  ranges: { percent: number; stakedUsd: number; activeUsd: number; bookedApr?: number }[];
  /** `ranges` reckon with the liquidity that lay at the price over the last day (Aero's pool tape), not the moment's. */
  usual?: boolean;
  /** Liquidity at the price this moment against what `ranges` reckon with (1.5: half as much again; unset: the same). */
  momentShare?: number;
  /** The part of a swap that the unstaked liquidity keeps at the fee of this moment (0.0003: 0.03 %); some fees change. */
  feeKept?: number;
  /** Share of the liquidity at the price that is staked (0 … 1). */
  stakedShare: number;
  /** Symbol of the reward token (AERO, UP, CAKE, FABLES). */
  reward: string;
  /**
   * PancakeSwap's MasterChef: farmed ("staked") positions keep their fees, `stakedShare` is the farmed share (with the
   * veCAKE boosts of others: a position without a boost gets the APR shown). Fables: staked shares earn FABLES instead
   * of their fees, the same per dollar in range whatever the width (`flatApr`), capped by the Fee Credits of the
   * wallet's own staked fees. "algebra": an eternal farm of Algebra Integral (Supernova, Blackhole, Thena, KittenSwap)
   * read from the chain, a farmed position keeps its fees less the community fee (`lpFeeShare`, at most farms 0: all
   * fees go to the voters). Unset: an Aero-like gauge.
   */
  farm?: 'masterchef' | 'algebra' | 'fables';
  /**
   * PancakeSwap, Pharaoh, Ramses: the share of the swap fee the liquidity keeps (read at the pool), the rest goes to
   * the protocol or the voters. `feesUsdYear` is already after it.
   */
  lpFeeShare?: number;
  /** Pharaoh, Ramses: the pool's swap fee now, in millionths (`lpFeeShare` of it goes to the positions). */
  swapFee?: number;
  /** Staked APR in percent that does not depend on the width of the range (Fables: the in-range average). */
  flatApr?: number;
  /**
   * No gauge read from the chain (Uniswap, SushiSwap, Algebra, Pharaoh …, src/gauge-pools.ts poolDepthGauge): the fees
   * of the last day and the rewards a source counts, shared by the liquidity at the price. "farm": the rewards go to
   * positions in a farm (Blackhole, Thena); "position": to every position in range (Pharaoh, Merkl campaigns);
   * "gauge": to positions staked in a gauge whose rewards the app does not read from the chain here (Hybra).
   */
  plain?: 'farm' | 'position' | 'gauge';
  /** The rewards are the gauge's rate read from the chain (Pharaoh, Ramses), not a source's estimate. */
  rewardsFromChain?: boolean;
  /**
   * Meteora DLMM: a position lies on bins of `step` basis points; `counts` are the bins the bot opens for each width
   * of `ranges` (at least 3, at most 69), the APR is for exactly those.
   */
  bins?: { step: number; counts: number[] };
}

/** A farm whose positions keep their fees (PancakeSwap's MasterChef, Algebra's eternal farms), unlike Aero's gauges. */
export function farmKeepsFees(gauge: GaugeAprs | undefined): boolean {
  return gauge?.farm === 'masterchef' || gauge?.farm === 'algebra';
}

/** Widths of the finder's table "APR je Range" (± percent around the price), as src/gauge-pools.ts reads them. */
export const FINDER_RANGES = [0.5, 1.5, 3.5, 10] as const;

/**
 * A Fables pool's "gauge" from DefiLlama's APR of the staked liquidity in range ("in-range average"): Fables shares a
 * market's FABLES of an hour among the staked liquidity in range by its value, so every width gets the same APR while
 * the price stays inside. What a wallet gets is capped by the Fee Credits its own staked fees build (fables.fi).
 */
export function fablesGauge(apyReward: number): GaugeAprs {
  return {
    ranges: FINDER_RANGES.map((percent) => ({ percent, stakedUsd: 0, activeUsd: 0 })),
    stakedShare: 1,
    reward: 'FABLES',
    farm: 'fables',
    flatApr: apyReward,
  };
}

/** The size of the position the finder shows the APR of a range for. */
export const RANGE_APR_USD = 1000;

/**
 * APR in percent of a new position worth `amountUsd` ±percent around the price, staked (rewards) or unstaked (fees),
 * for the price as it is now and as long as it stays in the range. Between the widths read from the chain the money
 * already there grows with the width. Where the pool's books of the last day are known, the fees are what they say
 * for a small position; a larger one shares them with the money that must have been there for all the fees to come out
 * at that.
 */
export function rangeApr(gauge: GaugeAprs, percent: number, amountUsd: number, staked: boolean): number | undefined {
  if (staked && gauge.flatApr !== undefined) return percent > 0 && amountUsd > 0 ? gauge.flatApr : undefined;
  const income = staked ? gauge.rewardsUsdYear : gauge.feesUsdYear;
  if (!(percent > 0) || !(amountUsd > 0)) return undefined;
  let nearest: GaugeAprs['ranges'][number] | undefined;
  for (const range of gauge.ranges) {
    if (!nearest || Math.abs(Math.log(range.percent / percent)) < Math.abs(Math.log(nearest.percent / percent))) nearest = range;
  }
  if (!nearest) return undefined;
  if (!staked && nearest.bookedApr !== undefined) {
    const small = nearest.bookedApr * (nearest.percent / percent);
    if (!(small > 0)) return 0;
    const others = income !== undefined && income > 0 ? income / (small / 100) : nearest.activeUsd * (percent / nearest.percent);
    return small * (others / (others + amountUsd));
  }
  if (income === undefined) return undefined;
  // nobody at the price: the fees of the day were earned by liquidity that is gone, the next trade would not come here
  // (ETH/LWT on Base read 25,821 % for every width). Rewards flow all the same, all to the one who is there.
  if (!staked && !(nearest.activeUsd > 0)) return undefined;
  const there = (staked ? nearest.stakedUsd : nearest.activeUsd) * (percent / nearest.percent);
  return (income / (there + amountUsd)) * 100;
}

/** No liquidity at the price just now, and no books of the last day: what a position would get of the fees nobody can say. */
export function emptyAtPrice(gauge: GaugeAprs): boolean {
  return gauge.feesUsdYear !== undefined && gauge.ranges.length > 0 && gauge.ranges.every((range) => !(range.activeUsd > 0) && range.bookedApr === undefined);
}

/**
 * The APR of a new position by the width of its range as one number each: what it gets the better way of holding it.
 * "both": fees and rewards together (a farm that leaves the fees, rewards for every position in range); an Aero-like
 * gauge pays staked positions the rewards ("staked") and unstaked ones the fees ("fees"): the one that brings more
 * at the width in the middle, for all widths. Undefined where nothing is known.
 */
export function bestRangeAprs(gauge: GaugeAprs, amountUsd: number): { way: 'both' | 'staked' | 'fees'; aprs: { percent: number; apr: number | undefined }[] } | undefined {
  const by = (staked: boolean) => gauge.ranges.map(({ percent }) => ({ percent, apr: rangeApr(gauge, percent, amountUsd, staked) }));
  const known = (list: { apr: number | undefined }[]) => list.length > 0 && list.every(({ apr }) => apr !== undefined && Number.isFinite(apr));
  const staked = by(true);
  const fees = by(false);
  if (known(staked) && known(fees)) {
    if (gauge.plain !== undefined || farmKeepsFees(gauge)) return { way: 'both', aprs: staked.map(({ percent, apr }, i) => ({ percent, apr: apr! + fees[i]!.apr! })) };
    const middle = Math.min(1, staked.length - 1);
    return staked[middle]!.apr! >= fees[middle]!.apr! ? { way: 'staked', aprs: staked } : { way: 'fees', aprs: fees };
  }
  if (known(staked)) return { way: 'staked', aprs: staked };
  return known(fees) ? { way: 'fees', aprs: fees } : undefined;
}

/** No pool leaves its positions more of a swap than this: a larger number is an error of a source. */
const MAX_FEE_KEPT = 0.1;

/**
 * What the fees of the last hour alone come to in a year (percent), for the same new position as `rangeApr` for the day:
 * the trading of that hour at the fee and with the liquidity of this moment. In pools whose fee changes an hour can be
 * a fraction of the day or many times it (notes/apr-pruefung/README.md, 24.12.2026). `kept`: the part of a swap the
 * positions get, where the gauge does not say; undefined while something is not known.
 */
export function hourApr(gauge: GaugeAprs, percent: number, amountUsd: number, hourUsd: number | undefined, kept = gauge.feeKept): number | undefined {
  if (hourUsd === undefined || !(hourUsd >= 0) || kept === undefined || !(kept > 0) || kept > MAX_FEE_KEPT || !(percent > 0) || !(amountUsd > 0)) return undefined;
  let nearest: GaugeAprs['ranges'][number] | undefined;
  for (const range of gauge.ranges) {
    if (!nearest || Math.abs(Math.log(range.percent / percent)) < Math.abs(Math.log(nearest.percent / percent))) nearest = range;
  }
  if (!nearest || !(nearest.activeUsd > 0)) return undefined;
  const there = nearest.activeUsd * (percent / nearest.percent) * (gauge.momentShare ?? 1);
  return ((hourUsd * 24 * 365 * kept) / (there + amountUsd)) * 100;
}

/** Reward campaign of Merkl on a pool: paid for positions in range held in the wallet, claimed at Merkl (overview). */
export interface MerklRewards {
  /** APR of the rewards in percent (on the liquidity Merkl counts). */
  apr: number;
  /** Dollars paid out a day. */
  dailyUsd?: number;
  /** End of the last campaign (ms). */
  endsAt?: number;
  /** Tokens it pays in. */
  symbols?: string[];
}

/**
 * Categories of the finder. Tokenized stocks, precious metals, commodities and funds (tokenized ETFs) are told by the
 * token's address (the token list of src/token-list.ts, the catalog of src/rwa.ts), never by its symbol: there are
 * fakes with the names of real ones. Every other token that is not a stablecoin counts as crypto (BTC, ETH, XRP,
 * AERO, memecoins …).
 */
export type PoolCategory = 'crypto' | 'stable' | 'stock' | 'metal' | 'commodity' | 'index' | 'etf';
/** What the finder can show: one category or every pair. */
export type PoolGroup = 'all' | PoolCategory;

export const CATEGORY_NAMES: Record<PoolCategory, string> = {
  crypto: 'Krypto',
  stable: 'Stables',
  stock: 'Aktien',
  metal: 'Edelmetalle',
  commodity: 'Rohstoffe',
  index: 'Krypto-Körbe',
  etf: 'ETFs',
};

export const GROUP_NAMES: Record<PoolGroup, string> = { all: 'Alle', ...CATEGORY_NAMES };

/** A token that keeps a part of every transfer (Token-2022 transfer fee). */
export interface TransferFeeNote {
  symbol: string;
  bps: number;
}

/** A coin that calls itself a dollar and is none (src/currencies.ts); `broken`: it was one and costs less now. */
export interface FalseDollar {
  symbol: string;
  broken: boolean;
}

/** Above this transfer fee (hundredths of a percent) the app puts no money into a pool. */
export const MAX_TRANSFER_FEE_BPS = 300;

/** The app opens no position in this pool because of a token's transfer fee: too high, or a pool of Meteora. */
export function transferFeeRefuses(pool: { solana?: SolanaClmmDex; transferFee?: TransferFeeNote }): boolean {
  return pool.transferFee !== undefined && (pool.transferFee.bps > MAX_TRANSFER_FEE_BPS || pool.solana === 'meteora');
}

/** The app opens no position in this pool: a token's transfer fee, or the pool itself (`shut`). */
export function staysOut(pool: Pick<FinderPool, 'solana' | 'transferFee' | 'shut'>): boolean {
  return pool.shut !== undefined || transferFeeRefuses(pool);
}

/** What a saved pool must have (src/saved.ts). */
export const POOL_FIELDS = { id: 'string', chain: 'string', project: 'string', dex: 'string', pair: 'string', categories: 'list', kind: 'string', tvlUsd: 'number', apy: 'number' } as const;

export interface FinderPool {
  id: string;
  chain: string;
  /** Chain id (decimal) if the app knows the chain. */
  chainId?: string;
  project: string;
  /** Name of the DEX for people, e.g. "PancakeSwap V3". */
  dex: string;
  /** Tokens joined with "/". */
  pair: string;
  /** Token addresses (EVM), in the order of the pair. */
  tokens?: string[];
  poolMeta?: string;
  /** Fee tier in millionths (Uniswap style: 500 = 0.05 %), if the pool has a fixed one. */
  fee?: number;
  /** Tick spacing of Aero pools ("CL50"). */
  tickSpacing?: number;
  /** Thena, KittenSwap: the pair's fee pool (fees for the liquidity, no farm), not its farm pool (dexes.ts hasFeePools). */
  feePool?: boolean;
  categories: PoolCategory[];
  /** E.g. "BTC/Stable", "ETH/ETH", "EUR/USD", "CHF/USD". */
  kind: string;
  tvlUsd: number;
  /** Total APY in percent (fees and rewards). */
  apy: number;
  apyBase?: number;
  apyReward?: number;
  apyMean30d?: number;
  apyBase7d?: number;
  /** Change of the APY in points over 7 days. */
  apyPct7D?: number;
  volumeUsd1d?: number;
  volumeUsd7d?: number;
  /** Day-to-day variation of the APY (see YieldPool.sigma). */
  sigma?: number;
  /** The tokens can move apart in price (impermanent loss). */
  ilRisk?: boolean;
  /** EVM chain id of the chain, also for chains the app has no network for (logos). */
  networkId?: string;
  /** Days of history at DefiLlama. */
  days?: number;
  /** The bot can manage a position in this pool (DEX and chain of the app). */
  bot?: DexId;
  /** A concentrated pool on Solana the app can open a position in (Orca whirlpool, Raydium CLMM); tokens are mints. */
  solana?: SolanaClmmDex;
  /** Page of the pool at its source (DefiLlama, KyberSwap, Merkl, GeckoTerminal). */
  url: string;
  /** Pool contract, or the pool id of a Uniswap V4 pool, where a source names it (DefiLlama does not). */
  address?: string;
  /** Uniswap V4 pool with a hook: what a swap there costs, as last measured (the cards read it anew). */
  hook?: HookFee;
  /** Solana: a token of the pool that keeps a part of every transfer (hundredths of a percent). */
  transferFee?: TransferFeeNote;
  /** The pool's tokens (as the pair names them) Jupiter has not checked (Solana), or that carry a famous name and are in no list (EVM), as last read for the card. */
  unchecked?: string[];
  /** The tokens of the pool that call themselves a dollar and are none (falseDollars), as last read for the card. */
  falseDollars?: FalseDollar[];
  /** Why the app opens no position in it, in a sentence (it knows no range), as last read for the card. */
  shut?: string;
  /** The sources that list the pool; the first is the one whose numbers are shown. Undefined: DefiLlama only. */
  sources?: PoolSource[];
  /** Fees of the last 24 hours in dollars (KyberSwap). */
  feesUsd1d?: number;
  /** Rewards of a Merkl campaign; already in apy and apyReward. */
  merkl?: MerklRewards;
  /** When the pool was created (ms, GeckoTerminal). */
  createdAt?: number;
  /** Among GeckoTerminal's trending pools: much trading right now. */
  trending?: boolean;
  /** APR by the width of the range, for pools with a gauge read from the chain (Aero, up.). */
  gauge?: GaugeAprs;
  /**
   * Supernova: DefiLlama's reward APR divides the rewards of a year by the value of the pool's liquidity in one tick
   * spacing at the price (like aero.xyz's narrowest range), not by the TVL. Kept here and not in apy and apyReward: the
   * app turns it into the rewards of a year once it read the pool's liquidity (src/gauge-pools.ts poolDepthGauge).
   */
  narrowReward?: number;
  /** The numbers were put right against the chain and the trading of now (src/pool-check.ts checkedPool). */
  check?: PoolCheck;
  /** QuickSwap, Camelot, Ramses: the share of the swap fee its liquidity gets, once read from the pool and taken off the fees. */
  lpShare?: number;
  /**
   * There is less in it than its source counted, and its trading slows down: the fees of the whole day, of which the APR
   * counts a part (src/pool-check.ts QUIET). The next look at the pool starts from them.
   */
  dayFeesUsd?: number;
}

/** From this share on two sources count the same money in a pool (prices and the hour differ a little). */
export const SAME_TVL = 0.8;

/** What a pool's source said where the numbers shown are others. */
export interface PoolCheck {
  countedUsd: number;
  countedApy: number;
  /** The source's volume of a day, if the volume shown is another one. */
  countedVolumeUsd?: number;
  /** Most of the money the source counted is gone, and the trading with it: the source's APR no longer holds. */
  emptied: boolean;
}

/** Chains that are surely no EVM chains (their token addresses are no 0x addresses, or no EVM wallet works). */
const NON_EVM = new Set([
  'Solana', 'Sui', 'TON', 'Starknet', 'Osmosis', 'Cardano', 'Aptos', 'MultiversX', 'ICP', 'Polkadot', 'XRPL',
  'Aleo', 'Neo', 'Proton', 'Algorand', 'Obyte', 'Move', 'Alephium', 'Stellar', 'Near', 'Waves', 'Bitcoincash',
  'Tron', 'Bitcoin', 'Tezos', 'Fuel', 'Radix', 'Cosmos', 'Injective', 'Sei Cosmos', 'Hydration', 'Dexalot',
  'Hedera', 'Kasplex', 'Igra', 'Eclipse', 'Sonic SVM', 'Bifrost', 'Mixin', 'EOS', 'Wax', 'Vechain', 'Ergo',
  'Kadena', 'Zilliqa', 'Elrond', 'Terra', 'Terra2', 'Secret', 'Juno', 'Neutron', 'Archway', 'Kujira', 'Thorchain',
  'Mayachain', 'Ripple', 'Hyperliquid', 'Aptos Move',
]);

/** Chain ids of the app by DefiLlama's chain name. */
const APP_CHAIN_IDS: Record<string, string> = {
  ...Object.fromEntries(CHAINS.map((chain) => [chain.name, chain.id])),
  Optimism: '10',
  'OP Mainnet': '10',
  BSC: '56',
  Binance: '56',
  Xlayer: '196',
  'Hyperliquid L1': '999',
};

/** EVM chain ids of DefiLlama's chain names (for the logos of the tokens on chains the app has no network for). */
const NETWORK_IDS: Record<string, string> = {
  Ethereum: '1', BSC: '56', Base: '8453', 'Hyperliquid L1': '999', HyperEVM: '999', Ink: '57073', 'Robinhood Chain': '4663',
  Arbitrum: '42161', Avalanche: '43114', Sei: '1329', Stable: '988', Plasma: '9745', Arc: '5042', Linea: '59144',
  Monad: '143', Xlayer: '196', Polygon: '137', Tempo: '4217', 'Plume Mainnet': '98866', Gnosis: '100', 'OP Mainnet': '10',
  Optimism: '10', Bob: '60808', Cronos: '25', Berachain: '80094', Flare: '14', Fraxtal: '252', Mantle: '5000',
  Katana: '747474', Etherlink: '42793', Sonic: '146', Celo: '42220', MegaETH: '4326', Unichain: '130', 'X Layer': '196', Kava: '2222',
  Flow: '747', Fantom: '250', Rootstock: '30', RSK: '30', CORE: '1116', Scroll: '534352', 'ZKsync Era': '324',
  Conflux: '1030', Boba: '288', Astar: '592', Hemi: '43111', 'Cronos zkEVM': '388', 'World Chain': '480', Manta: '169',
  Metis: '1088', Telos: '40', Shape: '360', Rollux: '570', Opbnb: '204', Taiko: '167000', Soneium: '1868',
  'XRPL EVM': '1440000', Mode: '34443', Blast: '81457', Zora: '7777777', Abstract: '2741', Lisk: '1135', Moonbeam: '1284',
};

/** Slug starts of DEXes (pools to provide liquidity to); vaults, lending and yield aggregators are left out. */
const DEX_PREFIXES = [
  'uniswap', 'aerodrome', 'velodrome', 'aero-', 'pancakeswap', 'sushiswap', 'sushi-', 'camelot', 'curve-dex',
  'balancer', 'trader-joe', 'joe-', 'ramses', 'pharaoh', 'thena', 'quickswap', 'kodiak', 'shadow', 'algebra',
  'maverick', 'fluid-dex', 'ekubo', 'solidly', 'equalizer', 'lynex', 'nile', 'nuri', 'etherex', 'blackhole',
  'hyperswap', 'project-x', 'swapx', 'beets-dex', 'wagmi', 'baseswap', 'alienbase', 'alien-base', 'swapbased',
  'kim-', 'syncswap', 'izumi', 'iziswap', 'dackieswap', 'spookyswap', 'zyberswap', 'hydrex', 'katana', 'woofi',
  'vvs-', 'fluxion', 'sparkdex', 'hybra', 'supernova', 'alandale', 'kittenswap', 'hercules', 'icarus', 'shapeswap', 'smardex',
  'oswap', 'zkswap', 'pangolin', 'mdex', 'kyberswap', 'nest-', 'satsuma', 'metropolis', 'sovryn', 'clipper',
  'velocore', 'swapr', 'honeyswap', 'spiritswap', 'beamswap', 'stellaswap', 'ubeswap', 'mento', 'fables', 'communityv3',
];

const BTC = new Set([
  'BTC', 'WBTC', 'CBBTC', 'TBTC', 'BTCB', 'BTC.B', 'LBTC', 'SOLVBTC', 'XSOLVBTC', 'UNIBTC', 'EBTC', 'FBTC',
  'PUMPBTC', 'ENZOBTC', 'UBTC', 'KBTC', 'MBTC', 'IBTC', 'SBTC', 'BTCN', 'STBTC', 'OBTC', 'WBTC.E', 'TBTC.E',
  'BTC.E', 'LOMBARDBTC', 'BBTC', 'HBTC', 'WRBTC', 'RBTC', 'CBTC',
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
  'FDUSD', 'TUSD', 'USDP', 'MIM', 'DOLA', 'MUSD', 'USDZ', 'USDA', 'USD+', 'AXLUSDC', 'BUSD', 'EUSD', 'MSUSD',
  'SCUSD', 'USDF', 'USDH', 'USDTB', 'AUSD', 'WUSDM', 'USDM', 'DEUSD', 'SDEUSD', 'RUSD', 'USR', 'USDO', 'CUSD',
  'USDL', 'YUSD', 'APXUSD', 'USDAI', 'SUSDAI', 'USDHL', 'FEUSD', 'USDB', 'USDBC', 'USD1',
]);
/** Dollars that earn interest: worth more than one by now, and no stablecoin in the list of tokens. */
const SAVED_USD = new Set(['SUSDE', 'SUSDS', 'SFRXUSD', 'SCUSD', 'SDEUSD', 'SUSDAI', 'USD0++', 'WUSDM', 'SDAI']);

/** BTC, ETH, XRP, a currency by its code (USD, EUR, CHF …: isCurrency) or "other". */
export type Asset = string;

/** What a token stands for (WETH, stETH -> ETH; USDC, DAI -> USD; ZCHF -> CHF), by its symbol. */
export function assetOf(symbol: string): Asset {
  const s = symbol.trim().toUpperCase();
  if (BTC.has(s)) return 'BTC';
  if (ETH.has(s)) return 'ETH';
  if (XRP.has(s)) return 'XRP';
  if (USD.has(s)) return 'USD';
  return currencyNamed(s) ?? 'other';
}

/**
 * The same by its address where the app knows that, for anyone can call a token USDC or EURC: a coin of a currency and
 * what the list of tokens says of it. A token no list has goes by its name, unless that is one everybody knows or that of
 * a dollar.
 */
export function assetOfToken(chainId: string | undefined, address: string | undefined, symbol: string): Asset {
  if (!address) return assetOf(symbol);
  const currency = currencyAt(chainId, address);
  if (currency) return currency;
  const listed = listedToken(chainId, address);
  if (listed?.kind === 'stable') return 'USD';
  if (listed) {
    const asset = assetOf(listed.symbol);
    // (a dollar the list calls no stablecoin lost it, or earns interest)
    return !isCurrency(asset) || SAVED_USD.has(listed.symbol.toUpperCase()) ? asset : 'other';
  }
  if (isStranger(chainId, address, symbol)) return 'other';
  const asset = assetOf(symbol);
  // no name makes a currency: a coin called USDM had a pool of 20 million dollars on Ethereum, 6.5 billion pieces of one
  // wallet (on Solana every other currency is known by its mint, but the dollars are too many for a list)
  return !isCurrency(asset) || (asset === 'USD' && listedDollar(chainId, address) === undefined) ? asset : 'other';
}

/** Tokens of a DefiLlama symbol ("WETH-USDC", sometimes with spaces or "/"). */
export function tokensOf(symbol: string): string[] {
  return symbol
    .split(/\s*[-/]\s*/)
    .map((token) => token.trim())
    .filter(Boolean);
}

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** The DEXes on Solana the app has positions for. */
export const SOLANA_DEX_IDS = ['orca', 'raydium', 'meteora', 'byreal', 'pancake'] as const;
export type SolanaClmmDex = (typeof SOLANA_DEX_IDS)[number];
export const SOLANA_DEX_NAMES: Record<SolanaClmmDex, string> = { orca: 'Orca', raydium: 'Raydium', meteora: 'Meteora', byreal: 'Byreal', pancake: 'PancakeSwap' };
/** "Orca, Raydium, Meteora, Byreal oder PancakeSwap" */
export const solanaDexNames = (word: 'und' | 'oder', dexes: readonly SolanaClmmDex[] = SOLANA_DEX_IDS): string => {
  const names = dexes.map((dex) => SOLANA_DEX_NAMES[dex]);
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1]}`;
};
export const isSolanaDex = (dex: unknown): dex is SolanaClmmDex => (SOLANA_DEX_IDS as readonly unknown[]).includes(dex);

/**
 * DefiLlama's Solana pools the app can open a position in: Orca's whirlpools ("orca-dex" lists only those),
 * Raydium's concentrated pools ("raydium-amm" with poolMeta "Concentrated - 0.05%"; "Standard" and "Legacy" are
 * the constant-product AMMs) and Meteora's DLMM pairs ("meteora-dlmm", poolMeta "0.1% - binStep 10").
 */
export function solanaDex(pool: Pick<YieldPool, 'chain' | 'project'> & { poolMeta?: string | null }): SolanaClmmDex | undefined {
  if (pool.chain !== 'Solana') return undefined;
  const slug = pool.project.toLowerCase();
  if (slug === 'orca-dex') return 'orca';
  if (slug === 'raydium-amm' && /^concentrated\b/i.test(pool.poolMeta ?? '')) return 'raydium';
  if (slug === 'meteora-dlmm') return 'meteora';
  // (DefiLlama lists neither's pools; these are the names the app's own entries go by)
  if (slug === 'byreal') return 'byreal';
  if (slug === 'pancakeswap-solana') return 'pancake';
  return undefined;
}

/** Bin step of a Meteora pair as DefiLlama names it in poolMeta ("1% - binStep 400"). */
export function meteoraBinStep(pool: { poolMeta?: string | null }): number | undefined {
  const found = /\bbinStep\s*(\d+)/i.exec(pool.poolMeta ?? '');
  const step = found ? Number(found[1]) : undefined;
  return step !== undefined && step > 0 && step < 65_536 ? step : undefined;
}

/** A pool on an EVM chain: known non-EVM chains and pools with other than 0x token addresses are left out. */
export function isEvm(pool: YieldPool): boolean {
  if (NON_EVM.has(pool.chain)) return false;
  const tokens = pool.underlyingTokens;
  // without addresses the chain name decides: every chain of DefiLlama not known as non-EVM
  return !Array.isArray(tokens) || tokens.length === 0 || tokens.every((token) => typeof token === 'string' && EVM_ADDRESS.test(token));
}

function isDex(project: string): boolean {
  const slug = project.toLowerCase();
  return DEX_PREFIXES.some((prefix) => slug.startsWith(prefix) || slug === prefix.replace(/-$/, ''));
}

/** Names of DEXes whose slug does not read well. */
const DEX_NAMES: Record<string, string> = {
  'pancakeswap-amm': 'PancakeSwap V2',
  'pancakeswap-amm-v4': 'PancakeSwap Infinity',
  'quickswap-dex': 'QuickSwap',
  'orca-dex': 'Orca',
  'meteora-dlmm': 'Meteora',
  'raydium-amm': 'Raydium',
  byreal: 'Byreal',
  'pancakeswap-solana': 'PancakeSwap',
  'aerodrome-slipstream': dexInfo('aerodrome').name,
  'velodrome-v3': dexInfo('velodrome').name,
};

/**
 * DefiLlama's slugs of the DEXes the bot can manage. Not the first Aerodrome's and Velodrome's: DefiLlama names neither the
 * address of a pool nor which of Aerodrome's three factories it is of, and its APRs are far too low (31.12.2026: 1.4 % for
 * WETH/USDC, whose fees of a day are 13.5 % a year at KyberSwap). Their pools come from the app's own directory and from
 * KyberSwap.
 */
const BOT_SLUGS: Record<string, DexId> = {
  'aero-slipstream': 'aero',
  'uniswap-v3': 'uniswap-v3',
  'uniswap-v4': 'uniswap-v4',
  'pancakeswap-amm-v3': 'pancake-v3',
  'sushiswap-v3': 'sushi-v3',
  'fluxion-network': 'fluxion',
  'camelot-v3': 'camelot-v3',
  'quickswap-v3': 'quickswap-v3',
  'pharaoh-v3': 'pharaoh-v3',
  'ramses-v3': 'ramses-v3',
  // Ramses on HyperEVM (DefiLlama names its pools there "ramses-cl-v2"; the contracts are Ramses V3's)
  'ramses-cl-v2': 'ramses-v3',
  'project-x': 'project-x',
  'hyperswap-v3': 'hyperswap-v3',
  'blackhole-clmm': 'blackhole-clmm',
  'thena-integral': 'thena-integral',
  'kittenswap-algebra': 'kittenswap',
  'nest-cl': 'nest-cl',
  'hybra-v4': 'hybra',
  'supernova-cl': 'supernova-cl',
  'alandale-v3': 'alandale',
  communityv3: 'community-v3',
  'agni-finance': 'agni',
  up: 'up',
  fables: 'fables',
};

/** The app's own name of a DEX it manages ("aero-slipstream" -> "Aero"), else from the slug: "joe-v2.2" -> "Joe V2.2". */
export function dexName(project: string): string {
  const slug = project.toLowerCase();
  const known = BOT_SLUGS[slug] ? dexInfo(BOT_SLUGS[slug]).name : DEX_NAMES[slug];
  if (known) return known;
  return project
    .split('-')
    .map((part) => (/^v\d+(\.\d+)?$/i.test(part) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(' ');
}

/** EVM chain id of DefiLlama's chain name, also of chains the app has no network for (logos). */
export function networkIdOf(chain: string): string | undefined {
  return NETWORK_IDS[chain];
}

/** Chain id of the app for DefiLlama's chain name. */
export function appChainId(chain: string): string | undefined {
  return APP_CHAIN_IDS[chain];
}

/** DefiLlama's names that the app shows by the name of its own chain (the other sources use the app's names). */
const SHOWN_CHAIN_NAMES: Record<string, string> = { BSC: 'BNB Chain', Optimism: 'OP Mainnet', Xlayer: 'X Layer', 'Hyperliquid L1': 'HyperEVM' };

/** The name the finders show for a chain of DefiLlama ("Hyperliquid L1" → "HyperEVM"). */
export function displayChain(chain: string): string {
  return SHOWN_CHAIN_NAMES[chain] ?? chain;
}

/** Other words the search finds a chain by (its gas coin, its old or company name). */
const CHAIN_SEARCH_WORDS: Record<string, string> = {
  '999': 'HYPERLIQUID HYPE',
  '196': 'XLAYER OKX OKB',
  '56': 'BNB BSC BINANCE',
  '10': 'OPTIMISM',
  '137': 'MATIC POL',
  '43114': 'AVAX',
  '5000': 'MNT',
};

/**
 * The DEX adapter of the bot that can manage a position in this pool: the concentrated pools of the new Aero
 * (Metadex Slipstream, "aero-slipstream"; not those of the first Aerodrome and Velodrome, see BOT_SLUGS),
 * Uniswap V3 and V4, PancakeSwap V3, SushiSwap V3, Camelot V3 (Algebra), Pharaoh V3, Blackhole CLMM and Thena Integral
 * (Algebra Integral), each on the chains the app has its contracts for. Uniswap V4 pools whose hook sets the fee
 * (DefiLlama: "Dynamic fee (hook)", "… (hook)") are not for the bot from this source: it names neither the pool's
 * address nor the hook, so nobody can tell what the hook may do. Those the bot can manage come with their address
 * from the app's own list (src/hook-pool-data.ts). Not for the bot either are the pools of Thena and KittenSwap
 * without farm rewards: those come from other deployers (pools with their own fees, often managed by vaults) that the
 * bot does not know.
 */
export function botDex(
  pool: Pick<YieldPool, 'project' | 'chain'> & { poolMeta?: string | null; apyReward?: number | null; symbol?: string },
): DexId | undefined {
  const chainId = appChainId(pool.chain);
  if (!chainId) return undefined;
  const dex = BOT_SLUGS[pool.project.toLowerCase()];
  // a fee of 0 at DefiLlama is a pool whose hook sets the fee
  if (dex === 'uniswap-v4' && (/hook|dynamic/i.test(pool.poolMeta ?? '') || poolKeyOf(pool.poolMeta).fee === 0)) return undefined;
  if (dex === 'supernova-cl' && !(typeof pool.apyReward === 'number' && pool.apyReward > 0)) return undefined;
  return dex && dexContracts(dex, chainId) ? dex : undefined;
}

/**
 * The bot can open a position in the pool from the finder: a DEX and chain of the app, both token addresses, a fee
 * tier of at most MAX_FEE.
 */
export function depositable(pool: FinderPool): boolean {
  if (pool.solana) return pool.tokens?.length === 2 && Number.isFinite(pool.apy) && pool.apy <= MAX_APY;
  return (
    pool.bot !== undefined &&
    pool.chainId !== undefined &&
    pool.tokens?.length === 2 &&
    (pool.fee === undefined || pool.fee <= MAX_FEE) &&
    Number.isFinite(pool.apy) &&
    pool.apy <= MAX_APY
  );
}

/** What DefiLlama says about a pool, as shown: "CL50" for "CL50 - dynamic fee". */
export function poolMetaText(pool: { poolMeta?: string | null }): string {
  // (DefiLlama writes "0.05%")
  return (pool.poolMeta ?? '')
    .replace(/\s*-\s*dynamic fee$/i, '')
    .replace(/(\d+(?:\.\d+)?)\s*%/g, (_, fee: string) => `${Number(fee).toLocaleString('de-DE', { maximumFractionDigits: 4 })}\u00a0%`);
}

/** "Aero CL50": the DEX and the kind of a pool of the finder. */
export function poolVenue(pool: { dex: string; poolMeta?: string | null }): string {
  return `${pool.dex} ${poolMetaText(pool)}`.trim();
}

/** Fee tier ("0.05%" -> 500) and tick spacing ("CL50 - dynamic fee" -> 50) from DefiLlama's poolMeta. */
export function poolKeyOf(poolMeta: string | null | undefined): { fee?: number; tickSpacing?: number } {
  const meta = poolMeta ?? '';
  const key: { fee?: number; tickSpacing?: number } = {};
  // "CL50" is a tick spacing, Pharaoh's "CL 0.08%" only names the fee
  const spacing = /\bCL\s*-?\s*(\d+)(?![\d.,%])/i.exec(meta);
  if (spacing) key.tickSpacing = Number(spacing[1]);
  const fee = /(\d+(?:\.\d+)?)\s*%/.exec(meta);
  if (fee) key.fee = Math.round(Number(fee[1]) * 10_000);
  return key;
}

const finite = (value: number | null | undefined): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const scaled = (value: number | undefined, factor: number): number | undefined => (value === undefined ? undefined : value * factor);

/** How the kind of a pool names a token of the catalog of tokenized assets. */
const RWA_LABELS: Record<RwaKind, string> = {
  gold: 'Gold',
  silver: 'Silber',
  pgm: 'Platin',
  energy: 'Öl',
  commodities: 'Rohstoff',
  world: 'ETF',
  usa: 'ETF',
  europe: 'ETF',
  regions: 'ETF',
  sectors: 'ETF',
  bonds: 'ETF',
  crypto: 'ETF',
  index: 'Index',
  stock: 'Aktie',
  preipo: 'Aktie',
  other: 'ETF',
};

/**
 * Categories of a pool and a short description of its pair; undefined for a single token. With the chain and the
 * token addresses (in the order of the symbols) tokenized stocks, metals, commodities and funds are recognized.
 */
export function classify(
  symbol: string,
  chainId?: string,
  addresses?: readonly string[],
  find: (address: string) => ReturnType<typeof rwaTokenAt> = (address) => rwaTokenAt(chainId, address),
  isStock: (address: string) => boolean = (address) => isStockToken(chainId, address),
): { categories: PoolCategory[]; kind: string } | undefined {
  const tokens = tokensOf(symbol);
  if (tokens.length < 2) return undefined;
  const found = (addresses ?? []).map(find);
  const inOrder = addresses?.length === tokens.length;
  // the catalog's token of each symbol, when the addresses are in the order of the symbols
  const funds = inOrder ? found : tokens.map(() => undefined);
  const stocks = (addresses ?? []).map((address, index) => !found[index] && isStock(address));
  const stockAt = (index: number) => inOrder && stocks[index] === true;
  const assets = tokens.map((token, index) => (funds[index] || stockAt(index) ? 'other' : inOrder ? assetOfToken(chainId, addresses[index], token) : assetOf(token)));
  const categories: PoolCategory[] = [];
  // crypto: a coin that is no stablecoin, fund or stock (also when the addresses are missing or out of order)
  // (addresses out of order with a fund or stock among them: only the coins the symbol names surely)
  const unsure = !inOrder && (found.some(Boolean) || stocks.some(Boolean));
  if (assets.some((asset, index) => !isCurrency(asset) && !funds[index] && !stockAt(index) && !(unsure && asset === 'other'))) categories.push('crypto');
  if (assets.every(isCurrency)) categories.push('stable');
  if (stocks.some(Boolean)) categories.push('stock');
  for (const fund of found) {
    const category = fund && rwaPoolCategory(fund.kind);
    if (category && !categories.includes(category)) categories.push(category);
  }
  const label = (asset: Asset, index: number): string => {
    const fund = funds[index];
    if (fund) return RWA_LABELS[fund.kind];
    if (stockAt(index)) return 'Aktie';
    if (asset === 'USD') return categories.includes('stable') ? asset : 'Stable';
    return asset === 'other' ? 'Andere' : asset;
  };
  const labels = [...new Set(assets.map(label))].sort(kindOrder);
  return { categories, kind: labels.length === 1 ? `${labels[0]}/${labels[0]}` : labels.join('/') };
}

/** A tokenized stock on an EVM chain: one of the lists, or a token of Coinbase they do not have yet. */
function isStockToken(chainId: string | undefined, address: string): boolean {
  const listed = listedToken(chainId, address);
  return listed ? listed.kind === 'stock' : stockTokenAt(chainId, address) !== undefined || (chainId === COINBASE_CHAIN && coinbaseTokenNumber(address) !== undefined);
}

/** classify for a Solana pool: tokenized funds, metals and stocks by their mint. */
export function classifySolana(symbol: string, mints: readonly string[]): { categories: PoolCategory[]; kind: string } | undefined {
  return classify(symbol, undefined, mints, rwaTokenOnSolana, (mint) => solanaStock(mint) !== undefined);
}

/** "WETH/USDC": the names two tokens give themselves, which can be anything (a line of advertising, a slash). */
export function pairName(symbols: readonly string[]): string {
  return symbols.map((symbol) => tokenName(symbol).replaceAll('/', '-')).join('/');
}

/** SOL is wrapped in every pool of Solana; the sources write "WSOL" or "SOL", the app one of them. */
export function solanaPairName(symbols: readonly string[]): string {
  return pairName(symbols.map((symbol) => (symbol === 'WSOL' ? 'SOL' : symbol)));
}

/** Names, categories and kind of a pool again, with the rules of now (a list or favourite saved by an older app). */
export function reclassify(saved: FinderPool): FinderPool {
  const pool = { ...saved, dex: dexName(saved.project), chain: displayChain(saved.chain), ...(saved.solana ? { pair: solanaPairName(saved.pair.split('/')) } : {}) };
  const symbol = pool.pair.replaceAll('/', '-');
  const kind = pool.solana ? classifySolana(symbol, pool.tokens ?? []) : classify(symbol, pool.chainId, pool.tokens);
  return kind ? { ...pool, ...kind } : pool;
}

const KIND_ORDER = ['BTC', 'ETH', 'XRP', 'Aktie', 'Gold', 'Silber', 'Platin', 'Öl', 'Rohstoff', 'Index', 'ETF', ...CURRENCY_CODES.filter((code) => code !== 'USD'), 'USD', 'Stable', 'Andere'];
function kindOrder(a: string, b: string): number {
  return KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b);
}

/**
 * The pools of the yields list the finder shows: liquidity pools of DEXes on EVM chains with at least MIN_TVL_USD
 * and a known APY of at most MAX_APY.
 */
export function finderPools(list: readonly YieldPool[]): FinderPool[] {
  const result: FinderPool[] = [];
  for (const pool of list) {
    if (!pool || typeof pool.pool !== 'string' || typeof pool.symbol !== 'string' || typeof pool.project !== 'string') continue;
    if (typeof pool.chain !== 'string') continue;
    if (pool.exposure && pool.exposure !== 'multi') continue;
    const onSolana = solanaDex(pool);
    if (!onSolana && (!isEvm(pool) || !isDex(pool.project))) continue;
    const tvl = finite(pool.tvlUsd);
    if (tvl === undefined || tvl < MIN_TVL_USD) continue;
    // Orca, Raydium: DefiLlama counts the whole swap fee, the liquidity gets a part of it (Meteora's are that part)
    const lpPart = onSolana && onSolana !== 'meteora' ? SOLANA_LP_SHARE[onSolana] : 1;
    const apyBase = scaled(finite(pool.apyBase), lpPart);
    // Hybra: the rewards at what redeeming the rHYBR gives (HYBRA_REDEEM_SHARE)
    const hybra = pool.project.toLowerCase() === 'hybra-v4';
    const share = hybra ? HYBRA_REDEEM_SHARE : 1;
    const llamaReward = finite(pool.apyReward);
    // Supernova: DefiLlama's reward APR is over one tick spacing (narrowReward), the app counts it once it read the pool
    const narrow = pool.project.toLowerCase() === 'supernova-cl';
    const apyReward = llamaReward === undefined || narrow ? undefined : llamaReward * share;
    const apy = hybra || narrow || (lpPart < 1 && apyBase !== undefined)
      ? apyBase !== undefined || apyReward !== undefined || narrow ? (apyBase ?? 0) + (apyReward ?? 0) : undefined
      : (finite(pool.apy) ?? (apyBase !== undefined || apyReward !== undefined ? (apyBase ?? 0) + (apyReward ?? 0) : undefined));
    if (apy === undefined || apy < 0 || apy > MAX_APY) continue;
    const address = onSolana ? SOLANA_ADDRESS : EVM_ADDRESS;
    const tokens = Array.isArray(pool.underlyingTokens) && pool.underlyingTokens.every((t) => typeof t === 'string' && address.test(t))
      ? pool.underlyingTokens
      : undefined;
    if (onSolana && tokens?.length !== 2) continue;
    const kind = onSolana ? classifySolana(pool.symbol, tokens!) : classify(pool.symbol, appChainId(pool.chain), tokens);
    if (!kind) continue;
    const days = finite(pool.count);
    const sigma = finite(pool.sigma);
    result.push({
      id: pool.pool,
      chain: displayChain(pool.chain),
      chainId: appChainId(pool.chain),
      project: pool.project,
      dex: dexName(pool.project),
      pair: (onSolana ? solanaPairName : pairName)(tokensOf(pool.symbol)),
      tokens,
      poolMeta: pool.poolMeta ?? undefined,
      ...poolKeyOf(pool.poolMeta),
      categories: kind.categories,
      kind: kind.kind,
      tvlUsd: tvl,
      apy,
      apyBase,
      apyReward,
      // the mean is of fees and rewards together: the part of the fees as it is today
      apyMean30d: narrow ? undefined : scaled(finite(pool.apyMean30d), hybra ? share : lpPart < 1 && apyBase !== undefined && apy > 0 ? apy / (apyBase / lpPart + (apyReward ?? 0)) : 1),
      apyBase7d: scaled(finite(pool.apyBase7d), lpPart),
      apyPct7D: finite(pool.apyPct7D),
      volumeUsd1d: finite(pool.volumeUsd1d),
      volumeUsd7d: finite(pool.volumeUsd7d),
      sigma: sigma === undefined ? undefined : Math.round(sigma * 1000) / 1000,
      ilRisk: pool.ilRisk === 'yes' ? true : pool.ilRisk === 'no' ? false : undefined,
      networkId: NETWORK_IDS[pool.chain],
      days,
      bot: onSolana ? undefined : botDex(pool),
      // DefiLlama's entries of these DEXes without rewards are the fee pools (checked on-chain, dex-adapter.ts)
      ...(!onSolana && hasFeePools(botDex(pool)) && !(apyReward !== undefined && apyReward > 0) ? { feePool: true } : {}),
      ...(onSolana ? { solana: onSolana } : {}),
      ...(pool.project.toLowerCase() === 'fables' && apyReward !== undefined ? { gauge: fablesGauge(apyReward) } : {}),
      ...(narrow && llamaReward !== undefined && llamaReward > 0 ? { narrowReward: llamaReward } : {}),
      url: `https://defillama.com/yields/pool/${encodeURIComponent(pool.pool)}`,
      sources: ['defillama'],
    });
  }
  return result;
}

/**
 * What the liquidity gets of the swap fee on Solana, read from the DEXes' APIs on 23.12.2026: Orca keeps 13 %, Raydium
 * 16 % (12 % protocol, 4 % fund), Meteora a tenth (31.12.2026); Byreal 20 % and PancakeSwap 16 % by their pools'
 * configs on the chain (01.01.2027). DefiLlama's fee APRs are the whole fee over the TVL at
 * the first two (volume times fee gives them exactly in the median of 200 and 523 pools); Meteora's are already without
 * its part.
 */
export const SOLANA_LP_SHARE: Record<SolanaClmmDex, number> = { orca: 0.87, raydium: 0.84, meteora: 0.9, byreal: 0.8, pancake: 0.84 };

/**
 * Hybra pays rHYBR, which the bot redeems for HYBR at rHYBR's conversion rate (fixedConversionRate, 80 % since the
 * start, read on-chain 19.12.2026; the bot reads it at every APR of a position). DefiLlama counts every rHYBR as one
 * HYBR: the finder shows what the bot gets.
 */
export const HYBRA_REDEEM_SHARE = 0.8;

/** The entry comes from DefiLlama's list (it has DefiLlama's id: history, page, pool details). */
export function fromLlama(pool: FinderPool): boolean {
  return !pool.sources || pool.sources[0] === 'defillama';
}

/** The APR of the last days: the higher of the APR now and that of the last 7 days (fees of 7 days, rewards now). */
function recentApy(pool: FinderPool): number {
  return Math.max(pool.apy, pool.apyBase7d !== undefined ? pool.apyBase7d + (pool.apyReward ?? 0) : 0);
}

/**
 * DefiLlama's 30-day mean does not fit the last days: more than MEAN_FACTOR times the APR now and of the last 7 days
 * (plus MEAN_MARGIN points). The mean counts every day the same, also the days a pool held next to nothing (a day at
 * 25,000 % on 100 $ weighs more than a month at 3 % on 19,000 $), and rewards that have ended since. The APR of the
 * last days is the better guess then; the mean is left out (shown struck through).
 */
export function meanDistorted(pool: FinderPool): boolean {
  if (pool.apyMean30d === undefined || (pool.days !== undefined && pool.days < MIN_DAYS_FOR_MEAN)) return false;
  return pool.apyMean30d > MEAN_FACTOR * recentApy(pool) + MEAN_MARGIN;
}

/** The 30-day mean, if there is enough history for it to mean something and it fits the last days. */
export function steadyApy(pool: FinderPool): number | undefined {
  if (pool.apyMean30d === undefined) return undefined;
  if (pool.days !== undefined && pool.days < MIN_DAYS_FOR_MEAN) return undefined;
  if (meanDistorted(pool)) return undefined;
  return pool.apyMean30d;
}

/** The APY now is far above the 30-day mean: often a short spike (a big trade, a new reward round). */
export function isSpike(pool: FinderPool): boolean {
  const mean = steadyApy(pool);
  return mean !== undefined && pool.apy > 2 * mean + 10;
}

/** Over which time the APR is shown and sorted: now (24 h), the last 7 days or the 30-day mean. */
export type ApyWindow = '24h' | '7d' | '30d';

export const WINDOW_NAMES: Record<ApyWindow, string> = { '24h': '24 h', '7d': '7 T', '30d': '30 T' };

/**
 * The window whose APR a pool shows for the one asked for: the 30-day mean where it counts (steadyApy), else the 7 days
 * where a source has them, else the APR now. The card names the window shown, not the one asked for.
 */
export function shownWindow(pool: FinderPool, window: ApyWindow | undefined): ApyWindow {
  if (window === '30d' && steadyApy(pool) !== undefined) return '30d';
  if ((window === '30d' || window === '7d') && pool.apyBase7d !== undefined) return '7d';
  return '24h';
}

/** The APR over a window, as far as the sources have it (see shownWindow). */
export function windowApy(pool: FinderPool, window: ApyWindow | undefined): number {
  switch (shownWindow(pool, window)) {
    case '30d':
      return steadyApy(pool)!;
    case '7d':
      return pool.apyBase7d! + (pool.apyReward ?? 0);
    default:
      return pool.apy;
  }
}

/**
 * What 1,000 $ in the pool earn a day at the APR of the window (average of the whole pool). The 1,000 $ join the
 * pool's money and share its earnings: in a pool of 2,000 $ they get a third, not half of it more.
 */
export function dailyPer1000(pool: FinderPool, window?: ApyWindow): number {
  const tvl = Math.max(pool.tvlUsd, 0);
  return ((windowApy(pool, window) / 100) * 1000 / 365) * (tvl / (tvl + 1000));
}

/** Fees the whole pool earned in a day (dollars): KyberSwap's number, else from the fee APR and the TVL. */
export function feesPerDay(pool: Pick<FinderPool, 'feesUsd1d' | 'apyBase' | 'apyReward' | 'apy' | 'tvlUsd'>): number {
  if (pool.feesUsd1d !== undefined) return pool.feesUsd1d;
  // without a fee APR the total less the rewards (DefiLlama names only the rewards of some farms: Thena)
  const base = pool.apyBase ?? (pool.apyReward !== undefined ? Math.max(pool.apy - pool.apyReward, 0) : pool.apy);
  return ((base / 100) * pool.tvlUsd) / 365;
}

/** A very high APR: a new or tiny pool, a token that may be worth nothing tomorrow. */
export function isGamble(pool: FinderPool): boolean {
  return pool.apy >= GAMBLE_APY;
}

/** Quick selections like on KyberSwap's pool list. */
export type PoolTag = 'highlight' | 'high' | 'gamble' | 'solid' | 'steady' | 'farming';

export const TAG_NAMES: Record<PoolTag, string> = {
  highlight: 'Hervorgehoben',
  high: 'Hohe APR',
  gamble: 'Gambles',
  solid: 'Solide Erträge',
  steady: 'Geringe Schwankung',
  farming: 'Farming',
};

/**
 * Which quick selections a pool belongs to. Hervorgehoben: much money, a good steady APR and real trading;
 * Hohe APR: 50 % and more with some money in the pool; Gambles: GAMBLE_APY and more, whatever the pool holds;
 * Solide Erträge: a month of history and at least 8 % without a spike; Geringe Schwankung: an APR that hardly moves
 * (DefiLlama's sigma at most 0.1) over two weeks; Farming: pays rewards on top of the fees (also Merkl campaigns).
 */
export function poolTags(pool: FinderPool): PoolTag[] {
  const tags: PoolTag[] = [];
  const steady = comparableApy(pool);
  const days = pool.days ?? 0;
  if (pool.tvlUsd >= 1_000_000 && steady >= 15 && !isSpike(pool) && days >= 7 && (pool.volumeUsd1d ?? 0) >= 100_000) tags.push('highlight');
  if (pool.apy >= 50 && pool.tvlUsd >= 50_000) tags.push('high');
  if (isGamble(pool)) tags.push('gamble');
  if (pool.tvlUsd >= 1_000_000 && days >= 30 && steady >= 8 && !isSpike(pool)) tags.push('solid');
  if (pool.sigma !== undefined && pool.sigma <= 0.1 && days >= 14 && pool.tvlUsd >= 100_000) tags.push('steady');
  if (paysRewards(pool)) tags.push('farming');
  return tags;
}

/** What a pool earns: swap fees alone, or a farming token too (or instead: Aero's gauges). */
export type PoolEarns = 'fees' | 'rewards';

export const EARNS_NAMES: Record<PoolEarns, string> = { fees: 'Nur Gebühren', rewards: 'Mit Farming-Token' };

type Earning = Pick<FinderPool, 'apyReward' | 'merkl' | 'narrowReward' | 'gauge' | 'bot'>;

/** The pool pays a token on top of the fees or for staking: a gauge, a farm or a campaign of Merkl. */
export function paysRewards(pool: Earning): boolean {
  return [pool.apyReward, pool.merkl?.apr, pool.narrowReward, pool.gauge?.rewardsUsdYear, pool.gauge?.flatApr].some((paid) => (paid ?? 0) > 0);
}

/** Nest, Alandale: all fees go to the voters, a position earns the DEX's token alone. */
const rewardsAlone = (pool: Earning): boolean => pool.bot !== undefined && dexInfo(pool.bot).walletRewards === true;

/** The pool fits the choice "Nur Gebühren" or "Mit Farming-Token" (undefined: no choice). */
export function earnsThat(pool: Earning, earns: PoolEarns | undefined): boolean {
  return earns === undefined || (paysRewards(pool) || rewardsAlone(pool)) === (earns === 'rewards');
}

/** What a position of the pool earns, in words: "nur Gebühren", "Gebühren + CAKE", "Gebühren oder AERO". */
export function earnsText(pool: Earning): string {
  if (!paysRewards(pool)) return rewardsAlone(pool) ? `nur ${dexInfo(pool.bot!).positionRewards}, gerade keine bekannt` : 'nur Gebühren';
  const dex = pool.bot ? dexInfo(pool.bot) : undefined;
  const campaign = pool.merkl?.symbols?.slice(0, 2).join(', ');
  const own = pool.gauge?.reward || (dex && (dex.farming ?? dex.gaugeReward ?? dex.positionRewards ?? (dex.gauges ? 'AERO' : undefined)));
  // staked in a gauge of Aero's kind a position gets the token instead of its fees, elsewhere both
  const instead = dex?.gauges && !dex.farming && !dex.positionRewards;
  return rewardsAlone(pool) ? `nur ${own}` : `Gebühren ${instead ? 'oder' : '+'} ${own || campaign || 'Rewards'}`;
}

/**
 * For "Empfohlen": a steady APR (at most 100 % counts) weighed with the money in the pool (nothing below 10,000 $)
 * and the history behind the numbers; spikes count with their mean only, gambles hardly at all.
 */
export function poolScore(pool: FinderPool): number {
  const apy = Math.min(comparableApy(pool), 100);
  const money = Math.max(0, Math.log10(Math.max(pool.tvlUsd, 1)) - 4);
  const days = pool.days;
  const history = days === undefined ? 0.4 : days >= 30 ? 1 : days >= 7 ? 0.8 : 0.5;
  return apy * money * history;
}

/** apy and apy30 by the APR, fees by the fee APR only, earn by the dollars the pool earned in a day. */
export type PoolSort = 'score' | 'apy' | 'apy30' | 'fees' | 'earn' | 'tvl' | 'volume';

/** A token by its addresses: "chain:address" in small letters, Solana's chain is "solana". */
export interface Holding {
  name: string;
  at: ReadonlySet<string>;
}
/** One of the pool's tokens is it. */
const holds = (pool: FinderPool, { at }: Holding): boolean => (pool.tokens ?? []).some((token) => at.has(`${pool.solana ? 'solana' : pool.chainId}:${token.toLowerCase()}`));

export interface PoolFilter {
  group: PoolGroup;
  /** A quick selection, or the pools marked as favourites. */
  tag?: PoolTag | 'favorites';
  /** Only pools that earn fees alone, or only those that pay a farming token; undefined: both. */
  earns?: PoolEarns;
  /** Ids of the favourite pools (for tag "favorites"). */
  favorites?: ReadonlySet<string>;
  /** Window of the APR shown and sorted by ("apy"); default: now. */
  window?: ApyWindow;
  /** DefiLlama name of the chain; undefined: all EVM chains. */
  chain?: string;
  /** Name of the DEX (FinderPool.dex); undefined: all. */
  dex?: string;
  /** Only pools of stablecoins with a coin of this currency ("CHF"); of dollars alone for "USD", nearly every pool has one. */
  currency?: string;
  minTvlUsd?: number;
  /** Only pools the bot can manage. */
  botOnly?: boolean;
  /** Only pools with this token, on every chain it is on (tab "ETF": "Alle 41 Pools"). */
  holding?: Holding;
  /** Words that must each be found in the pair, the DEX or the chain (e.g. "eurc usdc"). */
  query?: string;
  /** What else a search finds a pool by, in small letters: the names of the funds in it (fund-tokens.ts). */
  wordsOf?: (pool: FinderPool) => string;
  sort?: PoolSort;
  /** Smallest first (default: largest first). */
  ascending?: boolean;
}

function sortKey(pool: FinderPool, sort: PoolSort | undefined, window?: ApyWindow): number {
  switch (sort) {
    case 'score':
      return poolScore(pool);
    case 'tvl':
      return pool.tvlUsd;
    case 'apy30':
      return comparableApy(pool);
    case 'fees':
      return pool.apyBase ?? 0;
    case 'earn':
      return feesPerDay(pool);
    case 'volume':
      return pool.volumeUsd1d ?? 0;
    default:
      return windowApy(pool, window);
  }
}

function matches(pool: FinderPool, words: readonly string[], also: string): boolean {
  if (!words.length) return true;
  const tokens = pool.pair.toUpperCase().split('/');
  // (the slug too: "slipstream", "clmm")
  const text = `${pool.dex} ${pool.project} ${pool.chain} ${CHAIN_SEARCH_WORDS[pool.chainId ?? ''] ?? ''} ${pool.kind} ${pool.poolMeta ?? ''}`.toUpperCase();
  const addresses = [...(pool.tokens ?? []), pool.address ?? ''].map((address) => address.toUpperCase());
  return words.every((word) =>
    // the address of a token or of the pool (or its start, at least 0x and 6 characters; on Solana the whole one)
    /^0X[0-9A-F]{6,64}$/.test(word)
      ? addresses.some((address) => address.startsWith(word))
      : /^[1-9A-Z]{32,44}$/.test(word)
        ? addresses.includes(word)
        : tokens.some((token) => token.includes(word)) || text.includes(word) || (also !== '' && matchesWords(also, [word.toLowerCase()])),
  );
}

/** The currencies of a pool of stablecoins, by their codes ("CHF/USD"); none for any other pool. */
export function currenciesOf(pool: Pick<FinderPool, 'categories' | 'kind'>): string[] {
  return pool.categories.includes('stable') ? [...new Set(pool.kind.split('/'))].filter(isCurrency) : [];
}

const inCurrency = (pool: FinderPool, currency: string): boolean => {
  const own = currenciesOf(pool);
  return currency === 'USD' ? own.length === 1 && own[0] === 'USD' : own.includes(currency);
};

/** The currencies pools of stablecoins are in and how many pools each has (as PoolFilter.currency finds them), in the order of the app. */
export function currencyCounts(pools: readonly FinderPool[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const code of CURRENCY_CODES) counts.set(code, 0);
  for (const pool of pools) for (const code of currenciesOf(pool)) if (inCurrency(pool, code)) counts.set(code, counts.get(code)! + 1);
  for (const [code, count] of counts) if (!count) counts.delete(code);
  return counts;
}

/** The pools of a group, best first. Sorting by the 30-day mean puts steady pools before short spikes. */
export function rankPools(pools: readonly FinderPool[], filter: PoolFilter): FinderPool[] {
  const words = meaningWords(
    (filter.query ?? '')
      .toUpperCase()
      .split(/[\s/,-]+/)
      .filter(Boolean),
  );
  return pools
    .filter(
      (pool) =>
        (filter.group === 'all' || pool.categories.includes(filter.group)) &&
        (!filter.tag ||
          (filter.tag === 'favorites' ? Boolean(filter.favorites?.has(pool.id)) : poolTags(pool).includes(filter.tag))) &&
        earnsThat(pool, filter.earns) &&
        (!filter.holding || holds(pool, filter.holding)) &&
        (!filter.chain || pool.chain === filter.chain) &&
        (!filter.dex || pool.dex === filter.dex) &&
        (!filter.currency || inCurrency(pool, filter.currency)) &&
        pool.tvlUsd >= (filter.minTvlUsd ?? 0) &&
        (!filter.botOnly || pool.bot !== undefined || pool.solana !== undefined) &&
        matches(pool, words, (words.length && filter.wordsOf?.(pool)) || ''),
    )
    .sort((a, b) => {
      // pools known to be emptied since their source counted them: last, whatever the order
      const emptied = Number(Boolean(a.check?.emptied)) - Number(Boolean(b.check?.emptied));
      if (emptied) return emptied;
      const order = sortKey(b, filter.sort, filter.window) - sortKey(a, filter.sort, filter.window);
      return (filter.ascending ? -order : order) || b.tvlUsd - a.tvlUsd;
    });
}

const SORTS: PoolSort[] = ['score', 'apy', 'apy30', 'fees', 'earn', 'tvl', 'volume'];

/**
 * What the app keeps between starts: the best pools of each group for every sort order, and the pools the bot can
 * manage. Until the next reading (at every start), filters and the search work on this part of the list. A hundred orders
 * of 11,000 pools: in one piece the page of a phone stood still for a second.
 */
export async function keepBest(pools: readonly FinderPool[], perGroup = 100): Promise<FinderPool[]> {
  const kept = new Map<string, FinderPool>();
  const keep = async (filter: PoolFilter) => {
    await breathe();
    for (const pool of rankPools(pools, filter).slice(0, perGroup)) kept.set(pool.id, pool);
  };
  for (const group of Object.keys(GROUP_NAMES) as PoolGroup[]) {
    for (const sort of SORTS) await keep({ group, sort });
    // the other way round too: lowest APR and smallest pools first
    for (const sort of ['apy', 'tvl'] as PoolSort[]) await keep({ group, sort, ascending: true });
    await keep({ group, botOnly: true });
  }
  for (const tag of Object.keys(TAG_NAMES) as PoolTag[]) await keep({ group: 'all', tag, sort: 'score' });
  // (few pools are in francs or pounds: among all stablecoins they would not be the best of any order)
  for (const currency of currencyCounts(pools).keys()) await keep({ group: 'stable', currency, sort: 'tvl' });
  return [...kept.values()];
}

/** A pool the bot manages, as the finder can recognise it. */
export interface PoolRef {
  /** Chain id (decimal). */
  chainId: string;
  /** Addresses of its two tokens (any order, any case). */
  tokens: readonly string[];
  dex: DexId;
  /** Fee tier (Uniswap, PancakeSwap) or tick spacing (Aero): what tells pools of the same pair apart. */
  fee?: number;
  tickSpacing?: number;
  /** Thena, KittenSwap: the position lies in the pair's fee pool. */
  feePool?: boolean;
  /** The pool contract (Uniswap V4: the pool id), if known: an entry with this address is surely the position's. */
  address?: string;
}

/** APR for comparing pools: the 30-day mean where it counts, else that of the last 7 days, else the APR now. */
export function comparableApy(pool: FinderPool): number {
  return windowApy(pool, '30d');
}

/**
 * A pool counts as earning for a token (tab "ETF") from this much TVL on. The baskets of DiversiFi have pools of 3,000
 * to 7,000 $ (the only ones on a basket of quantum stocks): shown, marked as small below ETF_POOL_SMALL_TVL.
 */
export const ETF_POOL_MIN_TVL = 3_000;
/** Below this a deposit of a few hundred dollars lowers the pool's APR itself, and its APR is the luck of a few trades. */
export const ETF_POOL_SMALL_TVL = 25_000;

/** A pool of a token that earns, with the APR it is shown and compared with. */
export interface EarningPool {
  pool: FinderPool;
  apr: number;
  /** The other token is a dollar or euro stablecoin (the usual pair: the token's price in dollars). */
  stable: boolean;
}

/**
 * The pools of a token that earn: the bot can manage them, they have at least ETF_POOL_MIN_TVL; the highest APR first
 * (the 30-day mean where it counts, else the last days), the bigger pool first among equals. A gamble APR (isGamble) of
 * a fund's pool is much trading over little money, not a worthless coin: listed too, the views mark it.
 */
export function earningPools(pools: readonly FinderPool[]): EarningPool[] {
  return pools
    .filter((pool) => (pool.bot !== undefined || pool.solana !== undefined) && pool.tvlUsd >= ETF_POOL_MIN_TVL && !staysOut(pool))
    .map((pool) => ({
      pool,
      apr: comparableApy(pool),
      stable: tokensOf(pool.pair).some((symbol, index) => ['USD', 'EUR'].includes(assetOfToken(pool.solana ? undefined : pool.chainId, pool.tokens?.[index], symbol))),
    }))
    .filter((entry) => entry.apr > 0)
    .sort((a, b) => b.apr - a.apr || b.pool.tvlUsd - a.pool.tvlUsd);
}

/**
 * Same chain and token pair. The native coin (address 0 at DefiLlama, in Uniswap V4 pools) counts as the chain's
 * wrapped coin: the bot keeps it as WETH, so an ETH/USDC pool of V4 compares with WETH/USDC elsewhere.
 */
/**
 * What staked liquidity in range of the Fables pool of a pair earns (percent a year): DefiLlama counts the FABLES of the
 * last settled week over the staked liquidity in range, the same for every width; it has one pool per pair. The bot
 * cannot read it (emissions are settled off-chain); undefined without exactly one such pool in the finder.
 */
export function fablesPoolApr(pools: readonly FinderPool[], chainId: string, tokens: readonly string[]): number | undefined {
  const same = pools.filter((pool) => pool.bot === 'fables' && pool.gauge?.farm === 'fables' && samePair(pool, chainId, tokens));
  return same.length === 1 ? same[0]!.apyReward : undefined;
}

/**
 * What liquidity of the pool of a pair earns in NEST or LUTE (Nest, Alandale: percent a year, DefiLlama: the pool's
 * rewards over its whole TVL, so a position in range earns more). One pool per pair; undefined without exactly one in
 * the finder.
 */
export function nestPoolApr(pools: readonly FinderPool[], chainId: string, tokens: readonly string[], dex: DexId = 'nest-cl'): number | undefined {
  const same = pools.filter((pool) => pool.bot === dex && samePair(pool, chainId, tokens));
  return same.length === 1 ? same[0]!.apyReward : undefined;
}

export function samePair(pool: FinderPool, chainId: string, tokens: readonly string[]): boolean {
  if (pool.chainId !== chainId || pool.tokens?.length !== 2 || tokens.length < 2) return false;
  const weth = knownWeth(chainId)?.toLowerCase();
  const norm = (token: string) => {
    const lower = token.toLowerCase();
    return weth && BigInt(lower) === 0n ? weth : lower;
  };
  const want = tokens.slice(0, 2).map(norm).sort();
  const have = pool.tokens.map(norm).sort();
  return want[0] === have[0] && want[1] === have[1];
}

/** The finder's entry of a pool: same chain, DEX, token pair and fee tier or tick spacing. */
export function findPool(pools: readonly FinderPool[], ref: PoolRef): FinderPool | undefined {
  const address = ref.address?.toLowerCase();
  const exact = address && pools.find((pool) => pool.chainId === ref.chainId && pool.address === address);
  if (exact) return exact;
  if (ref.dex === 'pharaoh-v3' || ref.dex === 'ramses-v3') {
    // DefiLlama names only the (dynamic) fee of a Pharaoh pool, not its tick spacing: only a pair with one pool there
    // is surely the position's own
    const same = pools.filter((pool) => pool.bot === ref.dex && samePair(pool, ref.chainId, ref.tokens));
    return same.length === 1 ? same[0] : undefined;
  }
  return pools.find(
    (pool) =>
      pool.bot === ref.dex &&
      samePair(pool, ref.chainId, ref.tokens) &&
      !pool.feePool === !ref.feePool &&
      (onePoolPerPair(ref.dex) || (keyedByTickSpacing(ref.dex) ? pool.tickSpacing === ref.tickSpacing : pool.fee === ref.fee)),
  );
}

/** Symbols that stand for the same asset on different chains (wrapped and bridged versions). */
const SAME_ASSET: Record<string, string> = {
  WETH: 'ETH',
  'WETH.E': 'ETH',
  'USDC.E': 'USDC',
  USDBC: 'USDC',
  'USDT.E': 'USDT',
  USDT0: 'USDT',
  WBTC: 'BTC',
  'WBTC.E': 'BTC',
  'BTC.B': 'BTC',
  BTCB: 'BTC',
  CBBTC: 'BTC',
};

/** The pair of a pool by asset, independent of the chain: "ETH/USDC" for WETH-USDC.e. */
export function assetPair(pool: FinderPool): string {
  return pool.pair
    .split(/[/-]/)
    .map(sameAssetOf)
    .sort()
    .join('/');
}

/** The asset a token symbol stands for across chains ("WETH" → "ETH", "cbBTC" → "BTC", "USDC.e" → "USDC"). */
export function sameAssetOf(symbol: string): string {
  const upper = symbol.trim().toUpperCase();
  return SAME_ASSET[upper] ?? upper;
}

/**
 * The same pair of assets on another chain of the app, in a pool the bot can manage, that paid much more: at least
 * half again and `minPoints` (10) points more APR (30-day mean; bridging costs and takes time), with at least
 * `minTvlUsd`; only on `chains` if given.
 */
export function betterPoolElsewhere(
  pools: readonly FinderPool[],
  ref: PoolRef,
  minTvlUsd = 1_000_000,
  minPoints = 10,
  chains?: readonly string[],
): { current: FinderPool; better: FinderPool } | undefined {
  const current = findPool(pools, ref);
  if (!current) return undefined;
  const pair = assetPair(current);
  const base = comparableApy(current);
  let best: FinderPool | undefined;
  for (const pool of pools) {
    if (!pool.chainId || pool.chainId === ref.chainId || pool.bot === undefined || pool.tvlUsd < minTvlUsd) continue;
    if (chains && !chains.includes(pool.chainId)) continue;
    if (pool.tokens?.length !== 2 || assetPair(pool) !== pair) continue;
    // the pairs are compared by their names: only between tokens the app's lists know (a "USDC" may be anything)
    if (!pool.tokens.every((token) => trustedToken(pool.chainId!, token))) continue;
    const apy = comparableApy(pool);
    if (apy < base * 1.5 || apy < base + minPoints) continue;
    if (!best || apy > comparableApy(best)) best = pool;
  }
  return best ? { current, better: best } : undefined;
}

/**
 * A pool of the same two tokens on the same chain that the bot can manage too, and that paid clearly more:
 * at least a quarter and `minPoints` (5) points more APR (30-day mean), with at least `minTvlUsd` in it. Undefined when the
 * finder does not know the position's own pool (nothing to compare with) or none is better.
 */
export function betterPool(
  pools: readonly FinderPool[],
  ref: PoolRef,
  minTvlUsd = 250_000,
  minPoints = 5,
): { current: FinderPool; better: FinderPool } | undefined {
  const current = findPool(pools, ref);
  if (!current) return undefined;
  const base = comparableApy(current);
  let best: FinderPool | undefined;
  for (const pool of pools) {
    if (pool.id === current.id || pool.bot === undefined || pool.tvlUsd < minTvlUsd) continue;
    if (!samePair(pool, ref.chainId, ref.tokens)) continue;
    const apy = comparableApy(pool);
    if (apy < base * 1.25 || apy < base + minPoints) continue;
    if (!best || apy > comparableApy(best)) best = pool;
  }
  return best ? { current, better: best } : undefined;
}

/** A position's pool on Solana, for the comparison with the finder's: tokens as mints (SOL as WSOL). */
export interface SolanaPoolRef {
  dex: SolanaClmmDex;
  mints: readonly [string, string];
  /** The pool itself: an entry with this address is surely the position's. */
  address?: string;
  /** Fee in millionths (Orca, Raydium). */
  feeRate?: number;
  /** Meteora: the step between two bins. */
  binStep?: number;
  /** The position's range each side (none: automatic): pairs of Meteora whose bins end long before it do not count. */
  rangePercent?: number;
}

/**
 * Like `betterPool` on Solana: another pool of the pair on a DEX of the app that paid clearly more (30-day
 * mean). DefiLlama names neither address nor fee of Orca's pools: with several of the pair and no directory of pools the
 * position's own is not known, and there is nothing to compare with.
 */
export function betterSolanaPool(pools: readonly FinderPool[], ref: SolanaPoolRef, minTvlUsd = 250_000, minPoints = 5): { current: FinderPool; better: FinderPool } | undefined {
  const current = findSolanaPool(pools, ref);
  if (!current) return undefined;
  const base = comparableApy(current);
  const better = solanaPairPools(pools, ref)
    .filter((pool) => pool.id !== current.id && pool.tvlUsd >= minTvlUsd && takesRange(pool, ref.rangePercent) && comparableApy(pool) >= Math.max(base * 1.25, base + minPoints))
    .sort((a, b) => comparableApy(b) - comparableApy(a))[0];
  return better ? { current, better } : undefined;
}

/** Small bins (0.04 %) end at ±1.4 % with the 69 bins of a position: such a pool does not take a wide range. */
function takesRange(pool: FinderPool, rangePercent: number | undefined): boolean {
  const step = pool.solana === 'meteora' ? meteoraBinStep(pool) : undefined;
  return rangePercent === undefined || step === undefined || reachOfRange(rangePercent, step).enough;
}

function solanaPairPools(pools: readonly FinderPool[], ref: SolanaPoolRef): FinderPool[] {
  const want = [...ref.mints].sort().join();
  return pools.filter((pool) => pool.solana !== undefined && pool.tokens?.length === 2 && [...pool.tokens].sort().join() === want);
}

/** The finder's entry of a position's pool on Solana, if it can be told from the others of the pair. */
export function findSolanaPool(pools: readonly FinderPool[], ref: SolanaPoolRef): FinderPool | undefined {
  const all = solanaPairPools(pools, ref).filter((pool) => pool.solana === ref.dex);
  const named = ref.address ? all.find((pool) => pool.address === ref.address) : undefined;
  if (named) return named;
  // (one with another address is another pool)
  const same = ref.address ? all.filter((pool) => !pool.address) : all;
  const own = same.filter((pool) =>
    ref.dex === 'meteora' ? ref.binStep !== undefined && meteoraBinStep(pool) === ref.binStep : pool.fee !== undefined && ref.feeRate !== undefined && pool.fee === ref.feeRate,
  );
  // DefiLlama names no fee for Orca's pools (the small ones of DexScreener have theirs)
  const nameless = ref.dex === 'meteora' ? [] : same.filter((pool) => pool.fee === undefined);
  const unnamed = nameless.length === 1 ? nameless[0] : undefined;
  // two entries of one kind (two pools with the same bin step) do not tell which one is the position's
  return own.length === 1 ? own[0] : unnamed;
}

/** "Meteora 0,1 % · Bin-Schritt 10", "Raydium 0,04 %", "Orca". */
export function solanaPoolName(pool: Pick<FinderPool, 'dex' | 'poolMeta'>): string {
  const meta = pool.poolMeta?.replace(/^Concentrated - /i, '').replace(/binStep/i, 'Bin-Schritt').replace(/(\d)\.(\d+)\s?%/g, '$1,$2 %').replace(/ - /g, ' · ');
  return `${pool.dex}${meta ? ` ${meta}` : ''}`;
}
