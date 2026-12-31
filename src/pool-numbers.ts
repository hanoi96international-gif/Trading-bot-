// What DexScreener says of a pool, and the directory's entry made of it and of what the chain says (src/pool-verify.ts).
// Shared by the program that makes the directory (scripts/pool-verzeichnis.ts) and the app's own look at the pools of
// one token (src/app/pool-lookup.ts).
import { CHAINS } from './chains.ts';
import { keyedByTickSpacing } from './dexes.ts';
import { isMoney, symbolAt, trustedToken } from './fund-tokens.ts';
import { paceOf } from './pool-check.ts';
import type { DirectoryPool } from './pool-directory.ts';
import type { VerifiedPool } from './pool-verify.ts';
import { knownWeth } from './prices.ts';
import { MOST_POOL_USD, isUnpriced, priceUnknown, provenUsd } from './screener.ts';

/** Pools with less in them are left out: a deposit of a hundred dollars would be a tenth of them. */
export const LEAST_POOL_USD = 1_000;
/** So much of a pool's money must lie in tokens the app knows (isMoney): a token nobody wants can have any price. */
export const KNOWN_POOL_USD = 500;
/**
 * What another source says lies in a pool may be this many times what does. DefiLlama goes on naming the money of a pool
 * everybody left: on 31.12.2026 474,499 $ for USDC/AVLT on HyperEVM with 559 $ in it. Of 542 pools the directory does not
 * have, 463 held at least a third of what their source said, 46 less than a twentieth.
 */
export const MOST_CLAIMED = 3;

export interface PoolNumbers {
  /** By token address (small letters). */
  symbols: ReadonlyMap<string, string>;
  tvlUsd: number;
  /** … of it in tokens the app knows (isMoney). */
  knownUsd: number;
  /** … and behind its price (screener.ts), where the source says how much lies on each side. */
  provenUsd?: number;
  /** What each token costs in this pool, in dollars, by address; missing where the source does not know it. */
  prices?: ReadonlyMap<string, number>;
  volumeUsd1d: number;
  /** Trading of the last 6 hours over the day's average. */
  recent?: number;
  createdAt?: number;
  /** The DEX as the source names it ("Uniswap V2"). */
  venue?: string;
  /** GeckoTerminal's (DexScreener does not know the chain). */
  gecko?: boolean;
  /** DexScreener has no price for it: it knows the pool, but none of the numbers count (isUnpriced). */
  unpriced?: boolean;
}

export interface NamedPool {
  /** Pool contract, or the pool id of a Uniswap V4 pool (small letters). */
  address: string;
  tokens: [string, string];
  numbers: PoolNumbers;
}

const lower = (value: unknown) => String(value ?? '').toLowerCase();
const NATIVE = /^0x0{40}$/;
/** A token as those who know prices call it: the coin of a chain, which pools of Uniswap V4 hold as address zero, costs what the wrapped one does. */
export const pricedAs = (chainId: string, token: string): string => (NATIVE.test(token) ? (knownWeth(chainId) ?? token) : token).toLowerCase();
const number = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/** A pair of DexScreener's answers. */
export function screenedPool(chainId: string, raw: unknown): NamedPool | undefined {
  const pair = raw as Record<string, any> | undefined;
  const [base, quote] = [lower(pair?.baseToken?.address), lower(pair?.quoteToken?.address)];
  const address = lower(pair?.pairAddress);
  if (!pair || !address || !base || !quote || base === quote) return undefined;
  const unpriced = isUnpriced(pair);
  const tvlUsd = number(pair.liquidity?.usd);
  const baseUsd = Math.min(tvlUsd, number(pair.liquidity?.base) * number(pair.priceUsd));
  const volumeUsd1d = unpriced ? 0 : number(pair.volume?.h24);
  const createdAt = number(pair.pairCreatedAt);
  const [first, inSecond] = [number(pair.priceUsd), number(pair.priceNative)];
  return {
    address,
    tokens: [base, quote],
    numbers: {
      symbols: new Map([[base, String(pair.baseToken.symbol ?? '')], [quote, String(pair.quoteToken.symbol ?? '')]]),
      tvlUsd,
      knownUsd: (isMoney(chainId, base) ? baseUsd : 0) + (isMoney(chainId, quote) ? tvlUsd - baseUsd : 0),
      ...(first > 0 && inSecond > 0 && !priceUnknown(pair) ? { prices: new Map([[base, first], [quote, first / inSecond]]), provenUsd: provenUsd(pair) } : {}),
      volumeUsd1d,
      ...(volumeUsd1d > 0 ? { recent: paceOf(number(pair.volume?.h6), volumeUsd1d) } : {}),
      ...(createdAt ? { createdAt } : {}),
      venue: venueName(pair.dexId, pair.labels),
      ...(unpriced ? { unpriced } : {}),
    },
  };
}

/**
 * DexScreener's numbers of a pool with the money that lies in it on the chain, where the two are apart: it adds up
 * deposits and withdrawals and loses count where the owner takes everything out and puts it back every hour
 * (27.12.2026: 323 $ for the pool of GMEc on Aero, which held 210,203 $; 423 thousand for USDC/cbZEC, which held 1.63
 * million). `amounts`: how much of each token lies in the pool (PoolPurse.amounts), at the prices of the pool, and where
 * one is far from what the token costs elsewhere (`market`, by `pricedAs`), at that: the price of a pool everybody left can
 * stand anywhere. `whole`: that is all there is of it (what the ticks of a Uniswap V4 pool say, the contract of a DEX the app knows). Then
 * nothing means that everybody left, however long DexScreener goes on naming what lay there: on 31.12.2026 180,304 $ for
 * USD3/USDC on Ethereum without one position, and 2.1 million for USDC/QUADRA on Base, whose hook lends its money to the
 * pool only while somebody trades.
 */
export function withHeld(chainId: string, named: PoolNumbers, amounts: ReadonlyMap<string, number>, whole = false, market: (token: string) => number | undefined = () => undefined): PoolNumbers {
  if (whole && [...amounts.values()].every((amount) => amount === 0)) return { ...named, tvlUsd: 0, knownUsd: 0 };
  const priceOf = (token: string): number => {
    const [here, elsewhere] = [named.prices?.get(token), trustedToken(chainId, token) ? market(pricedAs(chainId, token)) : undefined];
    return (elsewhere && !(here && isFair(here, elsewhere)) ? elsewhere : here) ?? NaN;
  };
  const worth = [...amounts].map(([token, amount]) => ({ token, usd: amount * priceOf(token) }));
  const sum = (list: typeof worth) => list.reduce((total, { usd }) => total + usd, 0);
  const tvlUsd = sum(worth);
  // (no price or one that is none, or nothing in the pool's own contract: some DEXes keep the tokens elsewhere)
  if (!(tvlUsd > 0 && tvlUsd <= MOST_POOL_USD) || (tvlUsd < named.tvlUsd * APART && named.tvlUsd < tvlUsd * APART)) return named;
  // (more only of tokens the app knows: a coin of one's own costs whatever its pool says, 524 billion $ in one)
  const known = worth.filter(({ token }) => isMoney(chainId, token));
  if (tvlUsd > named.tvlUsd && known.length < worth.length) return named;
  return { ...named, tvlUsd, knownUsd: sum(known) };
}
/** (what the positions have not collected yet lies in the contract too) */
const APART = 1.5;

/** A token may cost this many times more or less in a pool than elsewhere (nobody traded in some for days). */
const FAIR_TIMES = 2;
export const isFair = (here: number, elsewhere: number): boolean => here < elsewhere * FAIR_TIMES && here > elsewhere / FAIR_TIMES;

/**
 * Whether the money in the pool is worth what its price says. Who makes a pool of a stock and a coin of his own names
 * any price for the stock: on 27.12.2026 that was the only pool of 47 of Coinbase's stocks (0.12 of a share against 7,000
 * of the coin, "7,677 $"). So where the app knows only one of the two tokens, it must cost there about what it costs
 * elsewhere. `market`: the price of a token (`pricedAs`) elsewhere, undefined where nobody names one.
 */
export function fairlyPriced(chainId: string, { tokens, numbers }: Pick<NamedPool, 'tokens' | 'numbers'>, market: (token: string) => number | undefined): boolean {
  const lone = loneToken(chainId, tokens);
  if (!lone) return true;
  const [here, elsewhere] = [numbers.prices?.get(lone), market(pricedAs(chainId, lone))];
  return Boolean(here && elsewhere && isFair(here, elsewhere));
}

/** The token the app knows (isMoney), where it knows only one of the two. */
export function loneToken(chainId: string, tokens: readonly string[]): string | undefined {
  const known = tokens.filter((token) => isMoney(chainId, token));
  return known.length === 1 && tokens.length === 2 ? known[0] : undefined;
}

/** "Uniswap V2" of DexScreener's "uniswap" and ["v2"]; a DEX without a name goes by the address of its factory there. */
export function venueName(dexId: unknown, labels?: unknown): string {
  const id = String(dexId ?? '');
  if (!id || /^0x/i.test(id)) return 'DEX ohne Namen';
  // the DEX before it became aero.xyz, as the app names it too: here its V2 pools, whose farms are switched off since October 2026
  if (/^(aero|velo)drome$/i.test(id)) return `${id[0]!.toUpperCase()}${id.slice(1)} (alt)`;
  const kind = (Array.isArray(labels) ? labels : []).map(String).find((label) => /^(v\d|clmm|dlmm|cpmm)$/i.test(label));
  return `${id[0]!.toUpperCase()}${id.slice(1)}${kind ? ` ${kind.toUpperCase()}` : ''}`.slice(0, 40);
}

/** The directory's entry of a pool the chain has confirmed; undefined where nobody names its tokens. */
export function listedPool(pool: VerifiedPool, numbers: PoolNumbers): DirectoryPool | undefined {
  // (DexScreener calls the coin of every chain "ETH" in the pools of Uniswap V4, that of Avalanche too)
  const symbols = pool.tokens.map((token) => (NATIVE.test(token) ? CHAINS.find((chain) => chain.id === pool.chainId)?.gasSymbol : numbers.symbols.get(token) || symbolAt(pool.chainId, token)));
  if (!symbols[0] || !symbols[1]) return undefined;
  return {
    chainId: pool.chainId,
    address: pool.address,
    dex: pool.dex,
    fee: pool.fee,
    ...(pool.share !== undefined && pool.dex !== 'uniswap-v4' ? { share: pool.share } : {}),
    tokens: pool.tokens,
    symbols: [symbols[0], symbols[1]],
    tvlUsd: numbers.tvlUsd,
    volumeUsd1d: numbers.volumeUsd1d,
    ...(numbers.recent !== undefined ? { recent: numbers.recent } : {}),
    ...(numbers.createdAt !== undefined ? { createdAt: numbers.createdAt } : {}),
    ...(keyedByTickSpacing(pool.dex) && pool.tickSpacing !== undefined ? { tickSpacing: pool.tickSpacing } : {}),
    ...(pool.feePool ? { feePool: true } : {}),
    ...(pool.hook ? { hook: pool.hook } : {}),
    ...(pool.key ? { key: { fee: pool.key.fee, tickSpacing: pool.key.tickSpacing, hooks: pool.key.hooks } } : {}),
    ...(numbers.gecko ? { gecko: true } : {}),
  };
}
