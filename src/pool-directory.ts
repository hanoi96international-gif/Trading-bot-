// The app's own directory of pools: every pool of the tokenized funds, stocks and metals and the largest pools of each
// DEX, found by several sources, each checked on its chain, with what was traded in it in the 24 hours before the
// reading. scripts/pool-verzeichnis.ts makes it every few hours (a GitHub Action, .github/workflows/pool-verzeichnis.yml)
// and puts it on the branch pool-daten; the app reads it from there (src/app/pool-listing.ts). So a new pool is in the app
// without an update of the app, and the fee APRs are of today everywhere (DefiLlama's lag up to a day).
//
// Nothing here is trusted with money: a position is opened in the pool the chain names for tokens and fee, the key of a
// Uniswap V4 pool must hash to the pool's id (src/uniswap-v4.ts listV4Key), and no bot buys a token only the directory
// names (src/learned-tokens.ts).
import { DEX_IDS, type DexId, dexContracts, keyedByTickSpacing, onePoolPerPair } from './dexes.ts';
import { chainInfo } from './chains.ts';
import { type LearnedToken, provenToken } from './learned-tokens.ts';
import { type FinderPool, MAX_FEE, classify, classifySolana, isSolanaDex, pairName, solanaPairName } from './pools.ts';
import { checkedPool } from './pool-check.ts';
import { DEXSCREENER_CHAINS, DEX_PROJECTS, geckoPoolUrl, lpShare, solanaEntry, sourceEntry } from './pool-sources.ts';
import type { Reading } from './pool-books.ts';
import type { Refusal } from './pool-verify.ts';
import { type RwaSolanaPool, RWA_ISSUERS, RWA_SOLANA } from './rwa.ts';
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
  /** The DEX's fee pool beside the pair's default one (KittenSwap, Thena). */
  feePool?: boolean;
  hook?: HookFee;
  key?: ListedKey;
  /** The numbers are GeckoTerminal's (DexScreener does not know the chain). */
  gecko?: boolean;
}

/** Why the bot cannot manage a pool (src/pool-verify.ts), in the order the file counts them. */
export const DIRECTORY_REFUSALS = [
  'anderer DEX',
  'andere Bauart',
  'V2',
  'V4 nicht auf der Chain',
  'Schlüssel unbekannt',
  'Hook redet mit',
  'Hook nicht messbar',
  'Hook zu teuer',
  'Gebühr zu hoch',
  'Token mit Abzug',
  'keine Range',
] as const satisfies readonly Refusal[];

/** Why the program that makes the directory (scripts/pool-scan/auswahl.ts) leaves out a pool the bot could manage. */
export type Omission = 'unbekannter Token' | 'Nachahmer' | 'Kurs nur aus diesem Pool' | 'Kurs neben dem Markt' | 'Geld nur in unbekannten Token' | 'ohne Namen';

/** A pool of a fund, stock or metal the bot cannot manage: the app names it with the reason, so that nobody has to wonder. */
export interface OtherPool {
  /** An EVM chain, or RWA_SOLANA. */
  chainId: string;
  address: string;
  /** The DEX as DexScreener names it ("Uniswap V2"). */
  venue: string;
  tokens: [string, string];
  symbols: [string, string];
  tvlUsd: number;
  volumeUsd1d: number;
  reason: (typeof DIRECTORY_REFUSALS)[number];
}

/** A pool on Solana the app can open a position in, with what its DEX itself says of its day. */
export interface SolanaDirectoryPool extends RwaSolanaPool {
  symbols: [string, string];
  tvlUsd: number;
  volumeUsd1d: number;
  /** What its positions got of the day's fees, where that is not the volume at the pool's fee: some move with the market. */
  feesUsd1d?: number;
  /** The mean volume of a day over the last 7. */
  weekUsd?: number;
  createdAt?: number;
}

/** The pools of a chain with money in them that were found, and why some of them are not listed. */
export interface ChainCount {
  /** An EVM chain, or RWA_SOLANA. */
  chainId: string;
  listed: number;
  /** The reasons, the most frequent first: a Refusal, an Omission, or one a later program came up with. */
  out: { reason: string; count: number; tvlUsd: number }[];
}

export interface PoolDirectory {
  /** When the numbers were read (ms). */
  at: number;
  pools: DirectoryPool[];
  /** What the bot cannot manage. */
  others: OtherPool[];
  /** The pools on Solana, of all tokens, with their numbers. */
  onSolana: SolanaDirectoryPool[];
  /** Those of the tokenized funds and stocks among them without numbers: what apps up to 2.3.2 know of Solana. */
  solana: RwaSolanaPool[];
  /** Tokens of the known issuers with a pool that the lists of the app this was made with do not have. */
  tokens: LearnedToken[];
  /** By chain (none in the files of the program before 2.3.3). */
  counts?: ChainCount[];
  /**
   * Pools the finder's other sources name and in which nothing real lies: "chain:address", or the key of an entry without an
   * address (entryKey). On 31.12.2026 DefiLlama had USD3/USDC with 237 % and APXUSD/USDC with 251 % a year on Ethereum, both
   * without one position, and KyberSwap 263,667 $ in a pool that held 354 $ and a coin of its maker.
   */
  blanks?: string[];
}

/** What tells a pool of an entry that does not name its address: chain, DEX, tokens, and the fee or what else the DEX goes by. */
export const entryKey = (pool: Pick<FinderPool, 'chainId' | 'bot' | 'tokens' | 'fee' | 'tickSpacing' | 'feePool'>): string | undefined =>
  pool.chainId && pool.bot && pool.tokens?.length === 2
    ? `${pool.chainId}|${pool.bot}|${pool.tokens.map((token) => token.toLowerCase()).sort().join('|')}|${keyedByTickSpacing(pool.bot) ? pool.tickSpacing : onePoolPerPair(pool.bot) ? (pool.feePool ? 1 : 0) : pool.fee}`
    : undefined;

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
  /** The DEX's fee pool beside the pair's default one. */
  f?: 1;
  /** Solana: the positions' fees of the day, Meteora's bin step, what the tokens keep of a transfer. */
  e?: number;
  b?: number;
  x?: [number, number];
}
/** DEX, address, the two tokens (their place in the chain's list), fee, TVL, volume, more. */
type Row = [string, string, number, number, number, number, number, More?];
/** DEX, address, the two tokens, TVL, volume, why not. */
type OtherRow = [string, string, number, number, number, number, number];
interface Packed {
  v: number;
  at: number;
  chains: Record<string, { t: [string, string][]; p: Row[]; o?: OtherRow[] }>;
  solana: RwaSolanaPool[];
  /** Chain, address, symbol, name, issuer, 1 for a fund, dollars, factor. */
  n?: TokenRow[];
  /** Chain, pools listed, and of those that are not the reason, how many, and the dollars in them. */
  counts?: [string, number, [string, number, number][]][];
  blanks?: string[];
}
type TokenRow = [string, string, string, string, string, 0 | 1, number, number?];

const HOUR = 3_600_000;
const short = (value: number, digits = 4) => Number(value.toPrecision(digits));

export function packDirectory(directory: PoolDirectory): Packed {
  const chains: Packed['chains'] = {};
  const places = new Map<string, number>();
  const byTvl = <T extends { tvlUsd: number; address: string }>(pools: readonly T[]): T[] => [...pools].sort((a, b) => b.tvlUsd - a.tvlUsd || a.address.localeCompare(b.address));
  const placesOf = (pool: Pick<OtherPool, 'chainId' | 'tokens' | 'symbols'>) => {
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
    return { chain, place };
  };
  for (const pool of byTvl(directory.pools)) {
    const { chain, place } = placesOf(pool);
    const more: More = {
      ...(pool.share !== undefined ? { s: short(pool.share) } : {}),
      ...(pool.recent !== undefined ? { r: short(pool.recent, 2) } : {}),
      ...(pool.weekUsd !== undefined ? { w: Math.round(pool.weekUsd) } : {}),
      ...(pool.createdAt !== undefined ? { c: Math.round(pool.createdAt / HOUR) } : {}),
      ...(pool.tickSpacing !== undefined ? { t: pool.tickSpacing } : {}),
      ...(pool.hook ? { h: [pool.hook.hook, pool.hook.lpPips, pool.hook.hookPips, pool.hook.totalPips] as [string, number, number, number] } : {}),
      ...(pool.key ? { k: [pool.key.fee, pool.key.tickSpacing, pool.key.hooks] as [number, number, string] } : {}),
      ...(pool.gecko ? { g: 1 as const } : {}),
      ...(pool.feePool ? { f: 1 as const } : {}),
    };
    chain.p.push([pool.dex, pool.address, place(0), place(1), pool.fee, Math.round(pool.tvlUsd), Math.round(pool.volumeUsd1d), ...(Object.keys(more).length ? [more] : [])] as Row);
  }
  for (const pool of byTvl(directory.others)) {
    const { chain, place } = placesOf(pool);
    (chain.o ??= []).push([pool.venue, pool.address, place(0), place(1), Math.round(pool.tvlUsd), Math.round(pool.volumeUsd1d), DIRECTORY_REFUSALS.indexOf(pool.reason)]);
  }
  // (apps up to 2.3.2 pass over these: they know no DEX of that name)
  for (const pool of byTvl(directory.onSolana)) {
    const { chain, place } = placesOf({ ...pool, chainId: RWA_SOLANA });
    const more: More = {
      ...(pool.feesUsd1d !== undefined ? { e: short(pool.feesUsd1d) } : {}),
      ...(pool.weekUsd !== undefined ? { w: Math.round(pool.weekUsd) } : {}),
      ...(pool.createdAt !== undefined ? { c: Math.round(pool.createdAt / HOUR) } : {}),
      ...(pool.binStep !== undefined ? { b: pool.binStep } : {}),
      ...(pool.transferBps ? { x: pool.transferBps } : {}),
    };
    chain.p.push([pool.dex, pool.address, place(0), place(1), pool.fee, Math.round(pool.tvlUsd), Math.round(pool.volumeUsd1d), ...(Object.keys(more).length ? [more] : [])] as Row);
  }
  const tokens = packTokens(directory.tokens);
  const counts = directory.counts?.map(({ chainId, listed, out }): NonNullable<Packed['counts']>[number] => [chainId, listed, out.map(({ reason, count, tvlUsd }) => [reason, count, Math.round(tvlUsd)])]);
  return { v: VERSION, at: directory.at, chains, solana: [...directory.solana].sort((a, b) => a.address.localeCompare(b.address)), ...(tokens.length ? { n: tokens } : {}), ...(counts?.length ? { counts } : {}), ...(directory.blanks?.length ? { blanks: [...directory.blanks].sort() } : {}) };
}

export const packTokens = (tokens: readonly LearnedToken[]): TokenRow[] =>
  [...tokens]
    .sort((a, b) => a.chainId.localeCompare(b.chainId) || a.address.localeCompare(b.address))
    .map(({ chainId, address, symbol, name, issuer, fund, liquidityUsd, leverage }) => [chainId, address, symbol, name, issuer, fund ? 1 : 0, Math.round(liquidityUsd), ...((leverage !== undefined ? [leverage] : []) as [number?])]);

const ADDRESS = /^0x[0-9a-f]{40}$/;
const POOL_ID = /^0x[0-9a-f]{64}$/;
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const count = (value: unknown): value is number => number(value) && value >= 0;

/** The directory of a downloaded file; entries that make no sense are left out. Throws if it is none at all. */
export function readDirectory(raw: unknown): PoolDirectory {
  const reading = readingDirectory(raw);
  for (;;) {
    const step = reading.next();
    if (step.done) return step.value;
  }
}

/** The same row by row, for who has something else to do in between (inPieces): ten thousand rows keep a phone busy. */
export function* readingDirectory(raw: unknown): Generator<void, PoolDirectory> {
  const packed = raw as Partial<Packed> | undefined;
  if (packed?.v !== VERSION || !number(packed.at) || typeof packed.chains !== 'object' || !packed.chains) throw new Error('unlesbares Pool-Verzeichnis');
  const pools: DirectoryPool[] = [];
  const others: OtherPool[] = [];
  const onSolana: SolanaDirectoryPool[] = [];
  for (const [chainId, chain] of Object.entries(packed.chains)) {
    if (!Array.isArray(chain?.t) || !Array.isArray(chain?.p)) continue;
    if (chainId === RWA_SOLANA) {
      for (const row of chain.p) {
        const pool = Array.isArray(row) ? readSolanaRow(chain.t, row) : undefined;
        if (pool) onSolana.push(pool);
        yield;
      }
    } else {
      for (const row of chain.p) {
        const pool = Array.isArray(row) ? readRow(chainId, chain.t, row) : undefined;
        if (pool) pools.push(pool);
        yield;
      }
    }
    for (const row of Array.isArray(chain.o) ? chain.o : []) {
      const pool = Array.isArray(row) ? readOther(chainId, chain.t, row) : undefined;
      if (pool) others.push(pool);
      yield;
    }
  }
  return {
    at: packed.at,
    pools,
    others,
    onSolana,
    solana: Array.isArray(packed.solana) ? packed.solana.filter(isSolanaPool) : [],
    tokens: readTokens(packed.n),
    ...(Array.isArray(packed.counts) ? { counts: readCounts(packed.counts) } : {}),
    ...(Array.isArray(packed.blanks) ? { blanks: packed.blanks.filter((key) => typeof key === 'string' && BLANK.test(key)) } : {}),
  };
}
const BLANK = /^\d+(:0x[0-9a-f]{40}([0-9a-f]{24})?|\|[a-z0-9-]+(\|0x[0-9a-f]{40}){2}\|\w+)$/;

const readCounts = (rows: readonly unknown[]): ChainCount[] =>
  rows.flatMap((row) => {
    const [chainId, listed, out] = Array.isArray(row) ? (row as unknown[]) : [];
    if (typeof chainId !== 'string' || !count(listed) || !Array.isArray(out)) return [];
    return [{ chainId, listed, out: (out as unknown[]).flatMap((entry) => (Array.isArray(entry) && text(entry[0], 40) && count(entry[1]) && count(entry[2]) ? [{ reason: entry[0], count: entry[1], tvlUsd: entry[2] }] : [])) }];
  });

const TEXT = /^[\p{L}\p{N}][^\p{C}<>]*$/u;
const text = (value: unknown, most: number): value is string => typeof value === 'string' && value.length <= most && TEXT.test(value);

/** The new tokens of a file: only of issuers the app knows, at an address of a chain it knows. */
export function readTokens(rows: unknown): LearnedToken[] {
  return (Array.isArray(rows) ? (rows as unknown[]) : []).flatMap((row) => {
    if (!Array.isArray(row)) return [];
    const [chainId, address, symbol, name, issuer, fund, liquidityUsd, leverage] = row as TokenRow;
    const placed = chainId === RWA_SOLANA ? isMint(address) : chainInfo(chainId) !== undefined && typeof address === 'string' && ADDRESS.test(address);
    if (!placed || !text(symbol, 20) || !text(name, 90) || !Object.prototype.hasOwnProperty.call(RWA_ISSUERS, issuer) || issuer === 'other' || !count(liquidityUsd)) return [];
    // Coinbase's tokens tell themselves by their address
    if (issuer === 'coinbase' && !provenToken(chainId, address)) return [];
    // (a leveraged fund never without its warning)
    if (leverage !== undefined && !(number(leverage) && leverage !== 0 && Math.abs(leverage) <= 10)) return [];
    return [{ chainId, address, symbol, name, issuer, fund: fund === 1, liquidityUsd, ...(leverage !== undefined ? { leverage } : {}) }];
  });
}

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const isMint = (value: unknown): boolean => typeof value === 'string' && MINT.test(value);
const isSolanaPool = (pool: RwaSolanaPool | undefined): boolean =>
  isMint(pool?.address) &&
  isSolanaDex(pool!.dex) &&
  count(pool!.fee) &&
  Array.isArray(pool!.tokens) &&
  pool!.tokens.length === 2 &&
  pool!.tokens.every(isMint) &&
  (pool!.dex !== 'meteora' || (count(pool!.binStep) && pool!.binStep! > 0)) &&
  (pool!.transferBps === undefined || (Array.isArray(pool!.transferBps) && pool!.transferBps.length === 2 && pool!.transferBps.every(count)));

/** Two different tokens of the chain's list. */
function tokenPair(tokens: readonly unknown[], places: readonly [number, number], address = ADDRESS): [[string, string], [string, string]] | undefined {
  const [a, b] = places.map((at) => tokens[at]).map((token) => (Array.isArray(token) && address.test(String(token[0])) && typeof token[1] === 'string' && token[1] ? (token as [string, string]) : undefined));
  return a && b && a[0] !== b[0] ? [a, b] : undefined;
}

function readSolanaRow(tokens: readonly unknown[], [dex, address, at0, at1, fee, tvlUsd, volumeUsd1d, more = {}]: Row): SolanaDirectoryPool | undefined {
  const own = tokenPair(tokens, [at0, at1], MINT);
  if (!own || !count(tvlUsd) || !count(volumeUsd1d)) return undefined;
  const { e, w, c, b, x } = (typeof more === 'object' && more) || {};
  const pool: RwaSolanaPool = { address, dex: dex as RwaSolanaPool['dex'], fee, tokens: [own[0][0], own[1][0]], ...(b !== undefined ? { binStep: b } : {}), ...(x !== undefined ? { transferBps: x } : {}) };
  if (!isSolanaPool(pool)) return undefined;
  return {
    ...pool,
    symbols: [own[0][1], own[1][1]],
    tvlUsd,
    volumeUsd1d,
    ...(count(e) ? { feesUsd1d: e } : {}),
    ...(count(w) ? { weekUsd: w } : {}),
    ...(count(c) ? { createdAt: c * HOUR } : {}),
  };
}

function readOther(chainId: string, tokens: readonly unknown[], [venue, address, at0, at1, tvlUsd, volumeUsd1d, why]: OtherRow): OtherPool | undefined {
  const onSolana = chainId === RWA_SOLANA;
  const [own, reason] = [tokenPair(tokens, [at0, at1], onSolana ? MINT : ADDRESS), DIRECTORY_REFUSALS[why]];
  if (!own || !reason || typeof venue !== 'string' || !venue || venue.length > 40 || !(onSolana ? isMint(address) : typeof address === 'string' && (ADDRESS.test(address) || POOL_ID.test(address)))) return undefined;
  if (!count(tvlUsd) || !count(volumeUsd1d)) return undefined;
  return { chainId, address, venue, tokens: [own[0][0], own[1][0]], symbols: [own[0][1], own[1][1]], tvlUsd, volumeUsd1d, reason };
}

function readRow(chainId: string, tokens: readonly unknown[], [name, address, at0, at1, fee, tvlUsd, volumeUsd1d, more = {}]: Row): DirectoryPool | undefined {
  const dex = DEX_IDS.find((id) => id === name);
  if (!dex || !dexContracts(dex, chainId)) return undefined;
  if (typeof address !== 'string' || !(dex === 'uniswap-v4' ? POOL_ID : ADDRESS).test(address)) return undefined;
  const own = tokenPair(tokens, [at0, at1]);
  if (!own) return undefined;
  if (!count(fee) || fee > MAX_FEE || !count(tvlUsd) || !count(volumeUsd1d)) return undefined;
  const { s, r, w, c, t, h, k, g, f } = (typeof more === 'object' && more) || {};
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
    ...(f ? { feePool: true } : {}),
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
  if (entry && pool.feePool) entry.feePool = true;
  // (the fees are reckoned with it already: pool-check.ts must not take it off again)
  if (entry && pool.share !== undefined) entry.lpShare = pool.share;
  return entry;
}

/** The same of a pool on Solana. */
export const solanaDirectoryEntry = ({ symbols, tvlUsd, volumeUsd1d, feesUsd1d, weekUsd, createdAt, ...pool }: SolanaDirectoryPool): FinderPool | undefined =>
  solanaEntry(pool, { symbols, tvlUsd, volumeUsd1d, feesUsd1d, weekUsd, createdAt });

/** An entry like the finder's, for its filters and its search; the bot does nothing with it. */
export function otherEntry(pool: OtherPool): UnmanagedPool | undefined {
  const onSolana = pool.chainId === RWA_SOLANA;
  const chain = onSolana ? 'solana' : DEXSCREENER_CHAINS[pool.chainId];
  const url = chain ? `https://dexscreener.com/${chain}/${pool.address}` : geckoPoolUrl(pool.chainId, pool.address);
  const name = onSolana ? 'Solana' : chainInfo(pool.chainId)?.name;
  const kind = onSolana ? classifySolana(pool.symbols.join('-'), pool.tokens) : classify(pool.symbols.join('-'), pool.chainId, pool.tokens);
  if (!url || !name || !kind) return undefined;
  return {
    id: `${pool.chainId}:${pool.address}`,
    chain: name,
    ...(onSolana ? {} : { chainId: pool.chainId, networkId: pool.chainId }),
    project: pool.venue,
    dex: pool.venue,
    pair: (onSolana ? solanaPairName : pairName)(pool.symbols),
    tokens: pool.tokens,
    categories: kind.categories,
    kind: kind.kind,
    tvlUsd: pool.tvlUsd,
    apy: 0,
    volumeUsd1d: pool.volumeUsd1d,
    address: pool.address,
    url,
    reason: pool.reason,
  };
}
export type UnmanagedPool = FinderPool & Pick<OtherPool, 'reason'>;

/**
 * A pool of the finder with the directory's numbers of its last 24 hours: DefiLlama's are of a day that ended up to a
 * day ago (on Sunday 27.12.2026 the volumes of the stock pools on Robinhood Chain were twice those of the day itself),
 * and GeckoTerminal had 109 of the 301 thousand $ traded in wQQQx/USDG on Ink. Rewards, history and means stay. The fee
 * is the pool's own as well: KyberSwap's of Uniswap V4 pools has Uniswap's part in it, GeckoTerminal's is the one in the
 * pool's name, DefiLlama's of pools that change it an old one (29.12.2026: another one in 112 of 2,922 pools).
 */
export function renewed(pool: FinderPool, now: DirectoryPool): FinderPool {
  if (pool.sources?.[0] === 'chain' && pool.gauge) return pool;
  // (the finder reads what a hook takes itself, later than the directory did)
  const fee = (pool.hook ?? now.hook)?.lpPips ?? now.fee;
  // (most of the list are the directory's own entries: their numbers are these already)
  if (pool.tvlUsd === now.tvlUsd && pool.volumeUsd1d === now.volumeUsd1d && pool.feesUsd1d === now.volumeUsd1d * keptOf(now) && pool.fee === fee) return pool;
  const { check, ...rest } = checkedPool(pool, {
    heldUsd: now.tvlUsd,
    fee: now.fee,
    lpFeeShare: now.dex === 'uniswap-v4' ? 1 : now.share,
    live: { volumeUsd1d: now.volumeUsd1d, tvlUsd: now.tvlUsd, ...(now.recent !== undefined ? { recent: now.recent } : {}) },
  });
  return { ...rest, fee, ...(check?.emptied ? { check } : {}) };
}

/** The same on Solana, where the DEXes say themselves what their positions got of the day's fees. */
export function renewedOnSolana(pool: FinderPool, now: SolanaDirectoryPool): FinderPool {
  const { tvlUsd, volumeUsd1d, feesUsd1d } = now;
  if (pool.tvlUsd === tvlUsd && pool.volumeUsd1d === volumeUsd1d && pool.feesUsd1d === feesUsd1d && pool.fee === now.fee) return pool;
  const { check, ...rest } = checkedPool(pool, { heldUsd: tvlUsd, live: { volumeUsd1d, tvlUsd, ...(feesUsd1d !== undefined ? { feesUsd1d } : {}) } });
  return { ...rest, fee: pool.fee ?? now.fee, ...(check?.emptied ? { check } : {}) };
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
