// The app's own directory of pools: every pool of the tokenized funds, stocks and metals and the largest pools of each
// DEX, found by several sources, each checked on its chain, with what was traded in it in the 24 hours before the
// reading. scripts/pool-verzeichnis.ts makes it every few hours (a GitHub Action, .github/workflows/pool-verzeichnis.yml)
// and puts it on the branch pool-daten; the app reads it from there (src/app/pool-listing.ts). So a new pool is in the app
// without an update of the app, and the fee APRs are of today everywhere (DefiLlama's lag up to a day).
//
// Nothing here is trusted with money: a position is opened in the pool the chain names for tokens and fee, and the key
// of a Uniswap V4 pool must hash to the pool's id (src/uniswap-v4.ts listV4Key).
import { DEX_IDS, type DexId, dexContracts, keyedByTickSpacing } from './dexes.ts';
import { type FinderPool, MAX_FEE } from './pools.ts';
import { checkedPool } from './pool-check.ts';
import { DEXSCREENER_CHAINS, DEX_PROJECTS, geckoPoolUrl, lpShare, sourceEntry } from './pool-sources.ts';
import type { Reading } from './pool-books.ts';
import type { RwaSolanaPool } from './rwa.ts';
import type { HookFee } from './uniswap-v4.ts';

/** The branch with the directory (raw.githubusercontent.com lets every site read it). */
export const DIRECTORY_URL = 'https://raw.githubusercontent.com/hanoi96international-gif/Trading-bot-/pool-daten';
/** A directory older than this no longer stands in for the app's own readings (the Action did not run). */
export const DIRECTORY_OLD_MS = 20 * 3_600_000;
const VERSION = 1;

/** The rest of a Uniswap V4 pool's key, for pools its position manager does not know yet (nobody has a position there). */
export interface ListedKey {
  fee: number;
  tickSpacing: number;
  hooks: string;
}

export interface DirectoryPool {
  chainId: string;
  /** Pool contract, or the pool id of a Uniswap V4 pool (small letters). */
  address: string;
  dex: DexId;
  /** Fee of a swap in millionths (Uniswap V4 with a hook: the part of the positions). */
  fee: number;
  /** The share of it the pool leaves its positions, where the chain names it. */
  share?: number;
  tokens: [string, string];
  symbols: [string, string];
  tvlUsd: number;
  volumeUsd1d: number;
  /** Trading of the last 6 hours over the day's average. */
  recent?: number;
  /** The mean volume of a day, over as many of the last 7 days as were read (3 at least). */
  weekUsd?: number;
  createdAt?: number;
  tickSpacing?: number;
  hook?: HookFee;
  key?: ListedKey;
  /** The numbers are GeckoTerminal's (DexScreener does not know the chain). */
  gecko?: boolean;
}

export interface PoolDirectory {
  /** When the numbers were read (ms). */
  at: number;
  pools: DirectoryPool[];
  /** The pools of the tokenized funds and stocks on Solana the app can open a position in (DexScreener has their numbers). */
  solana: RwaSolanaPool[];
}

/** What of a pool is only written where there is something to say. */
interface More {
  s?: number;
  r?: number;
  w?: number;
  c?: number;
  t?: number;
  h?: [string, number, number, number];
  k?: [number, number, string];
  g?: 1;
}
/** DEX, address, the two tokens (their place in the chain's list), fee, TVL, volume, more. */
type Row = [string, string, number, number, number, number, number, More?];
interface Packed {
  v: number;
  at: number;
  chains: Record<string, { t: [string, string][]; p: Row[] }>;
  solana: RwaSolanaPool[];
}

const HOUR = 3_600_000;
const short = (value: number, digits = 4) => Number(value.toPrecision(digits));

export function packDirectory(directory: PoolDirectory): Packed {
  const chains: Packed['chains'] = {};
  const places = new Map<string, number>();
  for (const pool of [...directory.pools].sort((a, b) => b.tvlUsd - a.tvlUsd || a.address.localeCompare(b.address))) {
    const chain = (chains[pool.chainId] ??= { t: [], p: [] });
    const place = (side: 0 | 1) => {
      const key = `${pool.chainId}:${pool.tokens[side]}`;
      let at = places.get(key);
      if (at === undefined) {
        at = chain.t.push([pool.tokens[side], pool.symbols[side]]) - 1;
        places.set(key, at);
      }
      return at;
    };
    const more: More = {
      ...(pool.share !== undefined ? { s: short(pool.share) } : {}),
      ...(pool.recent !== undefined ? { r: short(pool.recent, 2) } : {}),
      ...(pool.weekUsd !== undefined ? { w: Math.round(pool.weekUsd) } : {}),
      ...(pool.createdAt !== undefined ? { c: Math.round(pool.createdAt / HOUR) } : {}),
      ...(pool.tickSpacing !== undefined ? { t: pool.tickSpacing } : {}),
      ...(pool.hook ? { h: [pool.hook.hook, pool.hook.lpPips, pool.hook.hookPips, pool.hook.totalPips] as [string, number, number, number] } : {}),
      ...(pool.key ? { k: [pool.key.fee, pool.key.tickSpacing, pool.key.hooks] as [number, number, string] } : {}),
      ...(pool.gecko ? { g: 1 as const } : {}),
    };
    chain.p.push([pool.dex, pool.address, place(0), place(1), pool.fee, Math.round(pool.tvlUsd), Math.round(pool.volumeUsd1d), ...(Object.keys(more).length ? [more] : [])] as Row);
  }
  return { v: VERSION, at: directory.at, chains, solana: [...directory.solana].sort((a, b) => a.address.localeCompare(b.address)) };
}

const ADDRESS = /^0x[0-9a-f]{40}$/;
const POOL_ID = /^0x[0-9a-f]{64}$/;
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const count = (value: unknown): value is number => number(value) && value >= 0;

/** The directory of a downloaded file; entries that make no sense are left out. Throws if it is none at all. */
export function readDirectory(raw: unknown): PoolDirectory {
  const packed = raw as Partial<Packed> | undefined;
  if (packed?.v !== VERSION || !number(packed.at) || typeof packed.chains !== 'object' || !packed.chains) throw new Error('unlesbares Pool-Verzeichnis');
  const pools: DirectoryPool[] = [];
  for (const [chainId, chain] of Object.entries(packed.chains)) {
    if (!Array.isArray(chain?.t) || !Array.isArray(chain?.p)) continue;
    for (const row of chain.p) {
      const pool = Array.isArray(row) ? readRow(chainId, chain.t, row) : undefined;
      if (pool) pools.push(pool);
    }
  }
  return { at: packed.at, pools, solana: Array.isArray(packed.solana) ? packed.solana.filter(isSolanaPool) : [] };
}

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const isMint = (value: unknown): boolean => typeof value === 'string' && MINT.test(value);
const isSolanaPool = (pool: RwaSolanaPool | undefined): boolean =>
  isMint(pool?.address) &&
  ['orca', 'raydium', 'meteora'].includes(pool!.dex) &&
  count(pool!.fee) &&
  Array.isArray(pool!.tokens) &&
  pool!.tokens.length === 2 &&
  pool!.tokens.every(isMint) &&
  (pool!.dex !== 'meteora' || (count(pool!.binStep) && pool!.binStep! > 0)) &&
  (pool!.transferBps === undefined || (Array.isArray(pool!.transferBps) && pool!.transferBps.length === 2 && pool!.transferBps.every(count)));

function readRow(chainId: string, tokens: readonly unknown[], [name, address, at0, at1, fee, tvlUsd, volumeUsd1d, more = {}]: Row): DirectoryPool | undefined {
  const dex = DEX_IDS.find((id) => id === name);
  if (!dex || !dexContracts(dex, chainId)) return undefined;
  if (typeof address !== 'string' || !(dex === 'uniswap-v4' ? POOL_ID : ADDRESS).test(address)) return undefined;
  const own = [tokens[at0], tokens[at1]].map((token) => (Array.isArray(token) && ADDRESS.test(String(token[0])) && typeof token[1] === 'string' && token[1] ? (token as [string, string]) : undefined));
  if (!own[0] || !own[1] || own[0][0] === own[1][0]) return undefined;
  if (!count(fee) || fee > MAX_FEE || !count(tvlUsd) || !count(volumeUsd1d)) return undefined;
  const { s, r, w, c, t, h, k, g } = (typeof more === 'object' && more) || {};
  if (h && !(ADDRESS.test(String(h[0]).toLowerCase()) && h.slice(1).every(count))) return undefined;
  if (k && !(number(k[0]) && number(k[1]) && ADDRESS.test(String(k[2]).toLowerCase()))) return undefined;
  return {
    chainId,
    address,
    dex,
    fee,
    tokens: [own[0][0], own[1][0]],
    symbols: [own[0][1], own[1][1]],
    tvlUsd,
    volumeUsd1d,
    ...(count(s) && s <= 1 ? { share: s } : {}),
    ...(count(r) ? { recent: r } : {}),
    ...(count(w) ? { weekUsd: w } : {}),
    ...(count(c) ? { createdAt: c * HOUR } : {}),
    ...(count(t) ? { tickSpacing: t } : {}),
    ...(h ? { hook: { hook: h[0], lpPips: h[1], hookPips: h[2], totalPips: h[3] } } : {}),
    ...(k ? { key: { fee: k[0], tickSpacing: k[1], hooks: k[2] } } : {}),
    ...(g ? { gecko: true } : {}),
  };
}

/** What the positions of a pool get of a dollar traded there. */
export const keptOf = (pool: Pick<DirectoryPool, 'fee' | 'share' | 'dex' | 'chainId'>): number => (pool.fee / 1_000_000) * (pool.dex === 'uniswap-v4' ? 1 : (pool.share ?? lpShare(pool.dex, pool.fee, pool.chainId)));

/** The finder's entry of a pool of the directory (fees only: rewards come from the sources that know them). */
export function directoryEntry(pool: DirectoryPool): FinderPool | undefined {
  const chain = DEXSCREENER_CHAINS[pool.chainId];
  const url = pool.gecko || !chain ? geckoPoolUrl(pool.chainId, pool.address) : `https://dexscreener.com/${chain}/${pool.address}`;
  if (!url) return undefined;
  const fees = pool.volumeUsd1d * keptOf(pool);
  const apr = (usd: number) => (pool.tvlUsd > 0 ? (usd * 36_500) / pool.tvlUsd : 0);
  const entry = sourceEntry({
    source: pool.gecko ? 'geckoterminal' : 'dexscreener',
    chainId: pool.chainId,
    dex: pool.dex,
    project: DEX_PROJECTS[pool.dex],
    address: pool.address,
    symbols: [...pool.symbols],
    tokens: [...pool.tokens],
    fee: pool.fee,
    hook: pool.hook,
    tvlUsd: pool.tvlUsd,
    apy: apr(fees),
    apyBase: apr(fees),
    ...(pool.weekUsd !== undefined ? { apyBase7d: apr(pool.weekUsd * keptOf(pool)), volumeUsd7d: pool.weekUsd * 7 } : {}),
    volumeUsd1d: pool.volumeUsd1d,
    feesUsd1d: fees,
    createdAt: pool.createdAt,
    url,
  });
  if (entry && pool.tickSpacing !== undefined && keyedByTickSpacing(pool.dex)) entry.tickSpacing = pool.tickSpacing;
  // (the fees are reckoned with it already: pool-check.ts must not take it off again)
  if (entry && pool.share !== undefined) entry.lpShare = pool.share;
  return entry;
}

/**
 * A pool of the finder with the directory's numbers of its last 24 hours: DefiLlama's are of a day that ended up to a
 * day ago (on Sunday 27.12.2026 the volumes of the stock pools on Robinhood Chain were twice those of the day itself),
 * and GeckoTerminal had 109 of the 301 thousand $ traded in wQQQx/USDG on Ink. Rewards, history and means stay.
 */
export function renewed(pool: FinderPool, now: DirectoryPool): FinderPool {
  if (pool.sources?.[0] === 'chain' && pool.gauge) return pool;
  const { check, ...rest } = checkedPool(pool, {
    heldUsd: now.tvlUsd,
    fee: now.fee,
    lpFeeShare: now.dex === 'uniswap-v4' ? 1 : now.share,
    live: { volumeUsd1d: now.volumeUsd1d, tvlUsd: now.tvlUsd, ...(now.recent !== undefined ? { recent: now.recent } : {}) },
  });
  return check?.emptied ? { ...rest, check } : rest;
}

// ------------------------------------------------------------------ books

/**
 * Readings of the books of a chain's pools (src/pool-books.ts BookMemory) of about a day ago, for the chains whose nodes
 * keep no old states: with them "APR je Range" says what the last 24 hours paid from the first look on.
 */
export interface PackedBooks {
  v: number;
  at: number;
  /** By pool address. */
  b: Record<string, Reading[]>;
}

export const booksUrl = (chainId: string): string => `${DIRECTORY_URL}/books-${chainId}.json`;
/** The chains whose books are published: their free nodes know no state of a day ago. */
export const BOOK_CHAINS: readonly string[] = ['1', '42161', '137', '56', '999', '4663'];
