// What DexScreener says of a pool, and the directory's entry made of it and of what the chain says (src/pool-verify.ts).
// Shared by the program that makes the directory (scripts/pool-verzeichnis.ts) and the app's own look at the pools of
// one token (src/app/pool-lookup.ts).
import { CHAINS } from './chains.ts';
import { keyedByTickSpacing } from './dexes.ts';
import { trustedToken } from './fund-tokens.ts';
import { paceOf } from './pool-check.ts';
import type { DirectoryPool } from './pool-directory.ts';
import type { VerifiedPool } from './pool-verify.ts';
import { knownWeth } from './prices.ts';

/** Pools with less in them are left out: a deposit of a hundred dollars would be a tenth of them. */
export const LEAST_POOL_USD = 1_000;
/** So much of a pool's money must lie in tokens the app knows: a token nobody wants can have any price. */
export const KNOWN_POOL_USD = 500;

export interface PoolNumbers {
  /** By token address (small letters). */
  symbols: ReadonlyMap<string, string>;
  tvlUsd: number;
  /** … of it in tokens the app knows. */
  knownUsd: number;
  volumeUsd1d: number;
  /** Trading of the last 6 hours over the day's average. */
  recent?: number;
  createdAt?: number;
  /** The DEX as the source names it ("Uniswap V2"). */
  venue?: string;
  /** GeckoTerminal's (DexScreener does not know the chain). */
  gecko?: boolean;
}

export interface NamedPool {
  /** Pool contract, or the pool id of a Uniswap V4 pool (small letters). */
  address: string;
  tokens: [string, string];
  numbers: PoolNumbers;
}

const lower = (value: unknown) => String(value ?? '').toLowerCase();
const number = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/** A pair of DexScreener's answers. */
export function screenedPool(chainId: string, raw: unknown): NamedPool | undefined {
  const pair = raw as Record<string, any> | undefined;
  const [base, quote] = [lower(pair?.baseToken?.address), lower(pair?.quoteToken?.address)];
  const address = lower(pair?.pairAddress);
  if (!pair || !address || !base || !quote || base === quote) return undefined;
  const tvlUsd = number(pair.liquidity?.usd);
  const baseUsd = Math.min(tvlUsd, number(pair.liquidity?.base) * number(pair.priceUsd));
  const volumeUsd1d = number(pair.volume?.h24);
  const createdAt = number(pair.pairCreatedAt);
  return {
    address,
    tokens: [base, quote],
    numbers: {
      symbols: new Map([[base, String(pair.baseToken.symbol ?? '')], [quote, String(pair.quoteToken.symbol ?? '')]]),
      tvlUsd,
      knownUsd: (trustedToken(chainId, base) ? baseUsd : 0) + (trustedToken(chainId, quote) ? tvlUsd - baseUsd : 0),
      volumeUsd1d,
      ...(volumeUsd1d > 0 ? { recent: paceOf(number(pair.volume?.h6), volumeUsd1d) } : {}),
      ...(createdAt ? { createdAt } : {}),
      venue: venueName(pair.dexId, pair.labels),
    },
  };
}

/** "Uniswap V2" of DexScreener's "uniswap" and ["v2"]; a DEX without a name goes by the address of its factory there. */
export function venueName(dexId: unknown, labels?: unknown): string {
  const id = String(dexId ?? '');
  if (!id || /^0x/i.test(id)) return 'DEX ohne Namen';
  // the DEX before it became aero.xyz: its farms are switched off since October 2026 (the app manages the new one)
  if (/^(aero|velo)drome$/i.test(id)) return `${id[0]!.toUpperCase()}${id.slice(1)} (alt)`;
  const kind = (Array.isArray(labels) ? labels : []).map(String).find((label) => /^(v\d|clmm|dlmm|cpmm)$/i.test(label));
  return `${id[0]!.toUpperCase()}${id.slice(1)}${kind ? ` ${kind.toUpperCase()}` : ''}`.slice(0, 40);
}

/** The directory's entry of a pool the chain has confirmed; undefined where nobody names its tokens. */
export function listedPool(pool: VerifiedPool, numbers: PoolNumbers): DirectoryPool | undefined {
  const symbols = pool.tokens.map((token) => {
    const own = numbers.symbols.get(token);
    if (own || !/^0x0{40}$/.test(token)) return own;
    // the native coin of a V4 pool goes by the wrapped one at DexScreener
    return numbers.symbols.get(lower(knownWeth(pool.chainId)))?.replace(/^W(?=[A-Z])/, '') ?? CHAINS.find((chain) => chain.id === pool.chainId)?.gasSymbol;
  });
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
