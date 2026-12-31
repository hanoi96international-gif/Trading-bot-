// The pools on Solana for the app's directory (scripts/pool-verzeichnis.ts). Orca and Raydium keep full lists of theirs,
// with what lies in each and what was traded there; Meteora's come from DexScreener, asked for the funds, the currencies
// and the coins most pools are made of, and from their accounts. Which tokens are real says Jupiter's list of checked
// ones, as in the app. A pool with another token is listed where somebody else lists that coin, or where people trade it:
// on 31.12.2026 221 such pools held at least 2,500 $ of a checked token and had 1,000 $ traded in a day, 159 of them by
// programs alone (a "MONERO" that counted 46 million $).
import { mintInfoOf, parseOrcaPools, parseRaydiumPools, type SolanaPoolOffer } from '../src/app/solana-positions.ts';
import { currencyAt } from '../src/currencies.ts';
import { famousName, fundNamed } from '../src/fund-tokens.ts';
import type { OtherPool, SolanaDirectoryPool } from '../src/pool-directory.ts';
import { KNOWN_POOL_USD, LEAST_POOL_USD, venueName } from '../src/pool-numbers.ts';
import { DEXSCREENER_API } from '../src/pool-sources.ts';
import { MAX_FEE, MAX_TRANSFER_FEE_BPS } from '../src/pools.ts';
import { RWA_SOLANA, rwaTokenOnSolana } from '../src/rwa.ts';
import { decodeBase64 } from '../src/solana/base.ts';
import { METEORA_DLMM_PROGRAM, baseFeeRate, parseDlmmPair } from '../src/solana/meteora-dlmm.ts';
import { TOKEN_PROGRAM } from '../src/solana/programs.ts';
import { solanaStock } from '../src/stock-tokens.ts';
import { AGAINST_COIN, AGAINST_FUND, AGAINST_LISTED, isHollow, plainName } from './pool-scan/auswahl.ts';
import { SOLANA_PARTNERS, accounts } from './solana-pools.ts';

const DAY = 86_400_000;
type Get = (url: string) => Promise<any>;
const number = (value: unknown): number | undefined => (value !== undefined && value !== null && Number.isFinite(Number(value)) ? Number(value) : undefined);

// ------------------------------------------------------------------ the rules

/** What is known of a token: from the app's lists, from Jupiter and from its account. */
export interface SolanaToken {
  symbol?: string;
  /** Dollars of one, as wallets show it. */
  usd?: number;
  /** The app's lists or Jupiter vouch for it. */
  known: boolean;
  /** Not that, but somebody else lists it as a coin of its own. */
  listed?: boolean;
  /** A fund, stock, metal or currency. */
  fund?: boolean;
  /** What people (not programs) traded in it in a day, since when it can be bought, and whether Jupiter suspects it. */
  organicUsd1d?: number;
  since?: number;
  suspect?: boolean;
  /** The factor of the amounts shown (stocks after a dividend). */
  factor?: number;
  /** What it keeps of every transfer, in hundredths of a percent. */
  keptBps?: number;
  /** A program of its owner has a say in every transfer, or it keeps too much. */
  refused?: boolean;
}

export type SolanaPoolSeen = SolanaPoolOffer & { createdAt?: number };

export type SolanaVerdict =
  | { pool: SolanaDirectoryPool; tvlUsd: number; fund: boolean; out?: undefined }
  /** `other`: what the app says of it, for a pool of a fund, a stock, a metal or a currency. */
  | { pool?: undefined; tvlUsd: number; out: string; other?: OtherPool };

/** People must trade this part of what a pool with an unknown token has to have traded (demandsOf): programs buy the rest. */
const BY_PEOPLE = 0.1;

/** Whether a pool goes into the directory, else why not; undefined for one too small to be counted, or of tokens nobody knows. */
export function judgeSolana(pool: SolanaPoolSeen, tokenOf: (mint: string) => SolanaToken | undefined, now: number): SolanaVerdict | undefined {
  const mints: [string, string] = [pool.mintA, pool.mintB];
  const tokens = mints.map(tokenOf);
  const stranger = tokens.findIndex((token) => !token?.known);
  if (tokens.every((token) => !token?.known)) return undefined;
  const worth = tokens.map((token, at) => (pool.held && token?.usd ? pool.held[at]! * (token.factor ?? 1) * token.usd : undefined));
  const [a, b] = worth;
  // (at the prices of the market, as the app counts it when it reads the pool; where one has none the DEX's own count, with
  // a token that is only listed at most twice what lies against it)
  const known = worth[1 - stranger] ?? 0;
  const tvlUsd = a !== undefined && b !== undefined ? a + b : stranger < 0 ? pool.tvlUsd : tokens[stranger]?.listed ? Math.min(pool.tvlUsd, 2 * known) : 0;
  const volumeUsd1d = pool.volumeUsd1d ?? 0;
  if (stranger >= 0) {
    const [knownUsd, token] = [known, tokens[stranger]];
    if (knownUsd < KNOWN_POOL_USD) return undefined;
    const symbol = token?.symbol ?? (stranger ? pool.symbolB : pool.symbolA);
    // ("GPRO/GPRO": the stock against a copy of it)
    if (!token?.listed && (famousName(symbol) || fundNamed(symbol))) return knownUsd >= LEAST_POOL_USD ? { out: 'Nachahmer', tvlUsd: knownUsd } : undefined;
    const wanted = token?.listed ? AGAINST_LISTED : tokens[1 - stranger]!.fund ? AGAINST_FUND : AGAINST_COIN;
    const alive =
      tvlUsd >= wanted.tvlUsd &&
      knownUsd >= wanted.knownUsd &&
      volumeUsd1d >= wanted.volumeUsd1d &&
      (token?.organicUsd1d ?? 0) >= wanted.volumeUsd1d * BY_PEOPLE &&
      (!wanted.days || (token?.since !== undefined && now - token.since >= wanted.days * DAY)) &&
      !token?.suspect;
    if (!alive) return knownUsd >= LEAST_POOL_USD ? { out: 'unbekannter Token', tvlUsd: knownUsd } : undefined;
    if (isHollow({ tvlUsd, knownUsd })) return { out: 'Geld nur in unbekannten Token', tvlUsd: knownUsd };
  }
  if (tvlUsd < LEAST_POOL_USD) return undefined;
  const symbols = [tokens[0]?.symbol ?? pool.symbolA, tokens[1]?.symbol ?? pool.symbolB].map((symbol) => symbol.trim()) as [string, string];
  if (!symbols.every(Boolean) || (stranger >= 0 && !plainName(symbols[stranger]!))) return { out: 'ohne Namen', tvlUsd };
  const fund = tokens.some((token) => token?.fund);
  const reason = refusalOf(pool, tokens);
  if (reason) {
    const other: OtherPool = { chainId: RWA_SOLANA, address: pool.address, venue: VENUES[pool.dex], tokens: mints, symbols, tvlUsd, volumeUsd1d, reason };
    return { out: reason, tvlUsd, ...(fund ? { other } : {}) };
  }
  const transferBps = tokens.map((token) => token?.keptBps ?? 0) as [number, number];
  return {
    fund,
    tvlUsd,
    pool: {
      address: pool.address,
      dex: pool.dex,
      fee: pool.feeRate,
      ...(pool.binStep !== undefined ? { binStep: pool.binStep } : {}),
      tokens: mints,
      ...(transferBps[0] + transferBps[1] > 0 ? { transferBps } : {}),
      symbols,
      tvlUsd,
      volumeUsd1d,
      ...(pool.feesUsd1d !== undefined ? { feesUsd1d: pool.feesUsd1d } : {}),
      ...(pool.weekUsd !== undefined ? { weekUsd: pool.weekUsd } : {}),
      ...(pool.createdAt !== undefined ? { createdAt: pool.createdAt } : {}),
    },
  };
}

const VENUES: Record<SolanaPoolOffer['dex'], string> = { orca: 'Orca', raydium: 'Raydium CLMM', meteora: 'Meteora DLMM' };

/** Why the app opens no position in it. */
function refusalOf(pool: SolanaPoolSeen, tokens: readonly (SolanaToken | undefined)[]): OtherPool['reason'] | undefined {
  if (pool.splash) return 'keine Range';
  const kept = Math.max(...tokens.map((token) => token?.keptBps ?? 0));
  // (Meteora's deposits by bins do not know such a fee)
  if (tokens.some((token) => token?.refused) || kept > MAX_TRANSFER_FEE_BPS || (kept > 0 && pool.dex === 'meteora')) return 'Token mit Abzug';
  return pool.feeRate > MAX_FEE ? 'Gebühr zu hoch' : undefined;
}

// ------------------------------------------------------------------ the lists of the DEXes

/** So much must a DEX count in a pool to be looked at: its own count is wrong by the factor of a scaled token (NFLXx: ten times). */
const LEAST_COUNTED_USD = 100;

/** All of Orca's pools with some money in them. */
export async function orcaPools(get: Get): Promise<SolanaPoolSeen[]> {
  const out = new Map<string, SolanaPoolSeen>();
  for (let next = ''; ; ) {
    const answer = await get(`https://api.orca.so/v2/solana/pools?size=1000&sortBy=tvl&sortDirection=desc&minTvl=${LEAST_COUNTED_USD}${next ? `&next=${encodeURIComponent(next)}` : ''}`);
    const [before, page] = [out.size, parseOrcaPools(answer)];
    for (const pool of page) out.set(pool.address, pool);
    next = answer?.meta?.cursor?.next ?? '';
    if (!next || out.size === before) break;
  }
  if (!out.size) throw new Error('Orca nennt keine Pools');
  return [...out.values()];
}

/** All of Raydium's concentrated pools with some money in them. */
export async function raydiumPools(get: Get): Promise<SolanaPoolSeen[]> {
  const out = new Map<string, SolanaPoolSeen>();
  for (let page = 1; ; page++) {
    const answer = await get(`https://api-v3.raydium.io/pools/info/list?poolType=concentrated&poolSortField=liquidity&sortType=desc&pageSize=1000&page=${page}`);
    const [before, pools] = [out.size, parseRaydiumPools(answer)];
    for (const pool of pools) out.set(pool.address, pool);
    if (out.size === before || !answer?.data?.hasNextPage || pools[pools.length - 1]!.tvlUsd < LEAST_COUNTED_USD) break;
  }
  if (!out.size) throw new Error('Raydium nennt keine Pools');
  return [...out.values()];
}

/** A pair as DexScreener describes it. */
interface ScreenedPair {
  address: string;
  dex: string;
  labels: string[];
  tokens: [string, string];
  symbols: [string, string];
  /** What lies in it, in whole tokens. */
  held?: [number, number];
  tvlUsd: number;
  volumeUsd1d: number;
  createdAt?: number;
}

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export function screenedPairs(raw: unknown): ScreenedPair[] {
  return (Array.isArray(raw) ? (raw as Record<string, any>[]) : []).flatMap((pair) => {
    const tokens = [pair?.baseToken?.address, pair?.quoteToken?.address] as [string, string];
    if (![pair?.pairAddress, ...tokens].every((address) => typeof address === 'string' && MINT.test(address)) || tokens[0] === tokens[1]) return [];
    const held = [number(pair.liquidity?.base), number(pair.liquidity?.quote)];
    const createdAt = number(pair.pairCreatedAt);
    return [
      {
        address: pair.pairAddress as string,
        dex: String(pair.dexId ?? ''),
        labels: (Array.isArray(pair.labels) ? pair.labels : []).map(String),
        tokens,
        symbols: [String(pair.baseToken.symbol ?? ''), String(pair.quoteToken.symbol ?? '')] as [string, string],
        ...(held.every((amount) => amount !== undefined) ? { held: held as [number, number] } : {}),
        tvlUsd: number(pair.liquidity?.usd) ?? 0,
        volumeUsd1d: number(pair.volume?.h24) ?? 0,
        ...(createdAt ? { createdAt } : {}),
      },
    ];
  });
}

/** What the last runs read of accounts, by address; asked for again after a few days. */
export interface KeptAccount {
  at: number;
  /** A token: factor, part kept, refused. */
  factor?: number;
  keptBps?: number;
  refused?: true;
  /** A pair of Meteora: tokens in its order, bin step, fee; none for one that is switched off. */
  pair?: { tokens: [string, string]; binStep: number; fee: number };
}
const ACCOUNT_FOR = 3 * DAY;
type Kept = Record<string, KeptAccount>;

/** Reads those of the accounts that are not known, or not for days, into `kept`. */
async function readAccounts(addresses: Iterable<string>, kept: Kept, now: number, parse: (address: string, account: { owner: string; data: Uint8Array }) => Omit<KeptAccount, 'at'> | undefined): Promise<number> {
  const asked = [...new Set(addresses)].filter((address) => !kept[address] || now - kept[address].at > ACCOUNT_FOR);
  const read = await accounts(asked);
  for (const [at, address] of asked.entries()) {
    const account = read[at];
    const parsed = account ? parse(address, { owner: account.owner, data: decodeBase64(account.data[0]) }) : undefined;
    kept[address] = { at: now, ...parsed };
  }
  return asked.length;
}

const readMint = (_address: string, account: { owner: string; data: Uint8Array }): Omit<KeptAccount, 'at'> | undefined => {
  const info = mintInfoOf({ ...account } as never);
  if (!info) return undefined;
  return { ...(info.uiMultiplier !== undefined ? { factor: info.uiMultiplier } : {}), ...(info.transferFee ? { keptBps: info.transferFee.bps } : {}), ...(info.blocked ? { refused: true as const } : {}) };
};
const readPair = (address: string, account: { owner: string; data: Uint8Array }): Omit<KeptAccount, 'at'> | undefined => {
  if (account.owner !== METEORA_DLMM_PROGRAM) return undefined;
  const pair = parseDlmmPair(address, account.data);
  return pair.status === 0 ? { pair: { tokens: [pair.mintX, pair.mintY], binStep: pair.binStep, fee: Number(baseFeeRate(pair)) / 1000 } } : undefined;
};

/** Meteora's pairs of DexScreener's list as the DEXes' own lists name theirs. */
async function meteoraPools(pairs: readonly ScreenedPair[], kept: Kept, now: number): Promise<SolanaPoolSeen[]> {
  const wanted = pairs.filter((pair) => pair.dex === 'meteora' && pair.labels.some((label) => /^DLMM/i.test(label)) && pair.tvlUsd >= KNOWN_POOL_USD);
  await readAccounts(wanted.map(({ address }) => address), kept, now, readPair);
  return wanted.flatMap(({ address, tokens, symbols, held, tvlUsd, volumeUsd1d, createdAt }) => {
    const pair = kept[address]?.pair;
    if (!pair) return [];
    const turned = pair.tokens[0] !== tokens[0];
    const inOrder = <T>([first, second]: readonly [T, T]): [T, T] => (turned ? [second, first] : [first, second]);
    const [symbolA, symbolB] = inOrder(symbols);
    return [
      {
        dex: 'meteora' as const,
        address,
        mintA: pair.tokens[0],
        mintB: pair.tokens[1],
        symbolA,
        symbolB,
        feeRate: pair.fee,
        binStep: pair.binStep,
        tvlUsd,
        volumeUsd1d,
        ...(held ? { held: inOrder(held) } : {}),
        ...(createdAt !== undefined ? { createdAt } : {}),
      },
    ];
  });
}

// ------------------------------------------------------------------ all together

const isFund = (mint: string) => rwaTokenOnSolana(mint) !== undefined || solanaStock(mint) !== undefined || currencyAt(RWA_SOLANA, mint) !== undefined;
const JUPITER = 'https://lite-api.jup.ag/tokens/v2';
/** Jupiter names so many tokens at once at most. */
const AT_ONCE = 100;

export interface SolanaReading {
  pools: SolanaDirectoryPool[];
  /** Those of them with a fund, a stock, a metal or a currency. */
  funds: Set<string>;
  others: OtherPool[];
  /** Every pool that stays out, with the reason. */
  out: { address: string; reason: string; tvlUsd: number }[];
}

export interface SolanaAsk {
  get: Get;
  /** DexScreener's own pace. */
  screener: Get;
  jupiter: Get;
  /** The mints DexScreener is asked for, beside the coins most pools are made of. */
  mints: readonly string[];
  /** The mints of the coins somebody else lists. */
  listed: ReadonlySet<string>;
  /** Read before (part of the state of the runs). */
  kept: Kept;
  now: number;
  say(text: string): void;
}

/** Reads the pools of all three DEXes; throws where Jupiter or a DEX does not answer (the last directory's stay then). */
export async function solanaDirectory({ get, screener, jupiter, mints, listed, kept, now, say }: SolanaAsk): Promise<SolanaReading> {
  const asked = [...new Set([...mints, ...SOLANA_PARTNERS])];
  const pairs = new Map<string, ScreenedPair>();
  let silent = 0;
  const screen = async (): Promise<void> => {
    let next = 0;
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        while (next < asked.length) {
          const raw = await screener(`${DEXSCREENER_API}/token-pairs/v1/solana/${asked[next++]!}`).catch(() => void silent++);
          for (const pair of screenedPairs(raw)) pairs.set(pair.address, pair);
        }
      }),
    );
  };
  const [checked, orca, raydium] = await Promise.all([jupiter(`${JUPITER}/tag?query=verified`), orcaPools(get), raydiumPools(get), screen()]);
  if (!Array.isArray(checked) || !checked.length) throw new Error('Jupiter: unerwartete Antwort');
  if (silent > asked.length / 4) throw new Error('DexScreener antwortet kaum');
  const meteora = await meteoraPools([...pairs.values()], kept, now);
  const seen = [...new Map([...orca, ...raydium, ...meteora].map((pool) => [pool.address, pool])).values()];
  say(`Solana: ${orca.length} Pools bei Orca, ${raydium.length} bei Raydium, ${meteora.length} bei Meteora (${asked.length} Token gefragt${silent ? `, ${silent} ohne Antwort` : ''})`);

  // what Jupiter knows of the tokens: the checked ones at once, the others of the pools worth a look a hundred at a time
  const told = new Map<string, Record<string, any>>(checked.map((token: Record<string, any>) => [token.id, token]));
  const known = (mint: string) => isFund(mint) || told.get(mint)?.isVerified === true || SOLANA_PARTNERS.includes(mint);
  // (without the factor of a scaled token, which is not read yet: ten times as much may lie in the pool)
  const worthIt = (pool: SolanaPoolSeen, at: 0 | 1): boolean => {
    const [mint, other] = at ? [pool.mintB, pool.mintA] : [pool.mintA, pool.mintB];
    const [usd, wanted] = [number(told.get(mint)?.usdPrice), listed.has(other) ? AGAINST_LISTED : isFund(mint) ? AGAINST_FUND : AGAINST_COIN];
    return (pool.volumeUsd1d ?? 0) >= wanted.volumeUsd1d && (usd === undefined || (pool.held?.[at] ?? 0) * usd >= wanted.knownUsd / 10);
  };
  const nameless = new Set<string>();
  for (const pool of seen) {
    const [a, b] = [known(pool.mintA), known(pool.mintB)];
    if ((!a && !b) || (a !== b && !worthIt(pool, a ? 0 : 1))) continue;
    for (const mint of [pool.mintA, pool.mintB]) if (!told.has(mint)) nameless.add(mint);
  }
  const strange = [...nameless];
  for (let at = 0; at < strange.length; at += AT_ONCE) {
    const answer = await jupiter(`${JUPITER}/search?query=${strange.slice(at, at + AT_ONCE).join(',')}`);
    for (const token of Array.isArray(answer) ? answer : []) if (typeof token?.id === 'string') told.set(token.id, token);
  }

  // what a token keeps of a transfer stands in its account, and only the newer token program knows such a thing
  const both = seen.filter((pool) => (known(pool.mintA) || known(pool.mintB)) && (told.has(pool.mintA) || isFund(pool.mintA)) && (told.has(pool.mintB) || isFund(pool.mintB)));
  const newer = both.flatMap((pool) => [pool.mintA, pool.mintB].filter((mint) => told.get(mint)?.tokenProgram !== TOKEN_PROGRAM));
  const read = await readAccounts(newer, kept, now, readMint);
  say(`Solana: ${strange.length} ungeprüfte Token bei Jupiter gefragt, ${read} Konten von Token gelesen`);

  const tokenOf = (mint: string): SolanaToken | undefined => {
    const [token, account] = [told.get(mint), kept[mint]];
    if (!token && !isFund(mint)) return undefined;
    const day = token?.stats24h;
    const since = Date.parse(token?.firstPool?.createdAt ?? '');
    return {
      ...(typeof token?.symbol === 'string' ? { symbol: token.symbol } : {}),
      ...(number(token?.usdPrice) ? { usd: Number(token!.usdPrice) } : {}),
      known: known(mint),
      ...(listed.has(mint) ? { listed: true } : {}),
      ...(isFund(mint) ? { fund: true } : {}),
      organicUsd1d: (number(day?.buyOrganicVolume) ?? 0) + (number(day?.sellOrganicVolume) ?? 0),
      ...(Number.isFinite(since) ? { since } : {}),
      ...(token?.audit?.isSus === true ? { suspect: true } : {}),
      ...(account?.factor !== undefined ? { factor: account.factor } : {}),
      ...(account?.keptBps !== undefined ? { keptBps: account.keptBps } : {}),
      ...(account?.refused ? { refused: true } : {}),
    };
  };
  const reading: SolanaReading = { pools: [], funds: new Set(), others: [], out: [] };
  for (const pool of seen) {
    const verdict = judgeSolana(pool, tokenOf, now);
    if (!verdict) continue;
    if (verdict.pool) {
      reading.pools.push(verdict.pool);
      if (verdict.fund) reading.funds.add(verdict.pool.address);
    } else {
      reading.out.push({ address: pool.address, reason: verdict.out, tvlUsd: verdict.tvlUsd });
      if (verdict.other) reading.others.push(verdict.other);
    }
  }
  // … and what the app cannot manage at all: the funds' pools of other DEXes and without a range
  const own = new Set(seen.map(({ address }) => address));
  for (const pair of pairs.values()) {
    if (own.has(pair.address) || !pair.tokens.some(isFund) || !pair.symbols.every(plainName)) continue;
    const knownUsd = pair.tokens.reduce((sum, mint, at) => sum + (known(mint) ? (pair.held?.[at] ?? 0) * (kept[mint]?.factor ?? 1) * (number(told.get(mint)?.usdPrice) ?? 0) : 0), 0);
    if (pair.tvlUsd < LEAST_POOL_USD || knownUsd < KNOWN_POOL_USD) continue;
    reading.others.push({ chainId: RWA_SOLANA, address: pair.address, venue: venueName(pair.dex, pair.labels), tokens: pair.tokens, symbols: pair.symbols, tvlUsd: pair.tvlUsd, volumeUsd1d: pair.volumeUsd1d, reason: ['orca', 'raydium', 'meteora'].includes(pair.dex) ? 'keine Range' : 'anderer DEX' });
  }
  return reading;
}
