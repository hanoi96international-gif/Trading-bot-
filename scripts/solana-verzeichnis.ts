// The pools on Solana for the app's directory (scripts/pool-verzeichnis.ts). The DEXes there keep full lists of theirs,
// with what was traded in each and what lies there; Byreal's are read from the chain. DexScreener, asked for the funds, the currencies and the coins
// most pools are made of, names the pools of other DEXes. Which tokens are real says Jupiter's list of checked ones, as in
// the app. A pool with another token is listed where somebody else lists that coin, or where people trade it:
// on 31.12.2026 221 such pools held at least 2,500 $ of a checked token and had 1,000 $ traded in a day, 159 of them by
// programs alone (a "MONERO" that counted 46 million $).
import { PANCAKE_PAGE, byrealPoolsIn, chainOffers, meteoraListUrl, mintInfoOf, parseMeteoraPools, parseOrcaPools, parseRaydiumPools, raydiumListUrl, type SolanaPoolOffer } from '../src/app/solana-positions.ts';
import { GECKO_TRADING, LIVE_SOLANA } from '../src/app/live-trading.ts';
import { currencyAt } from '../src/currencies.ts';
import { famousName, fundNamed } from '../src/fund-tokens.ts';
import type { LiveTrading } from '../src/pool-check.ts';
import { DIRECTORY_OLD_MS, type Omission, type OtherPool, type PoolDirectory, type SolanaDirectoryPool } from '../src/pool-directory.ts';
import { GECKO_POOLS } from '../src/pool-factories.ts';
import { KNOWN_POOL_USD, LEAST_POOL_USD, venueName } from '../src/pool-numbers.ts';
import type { Refusal } from '../src/pool-verify.ts';
import { DEXSCREENER_API } from '../src/pool-sources.ts';
import { MAX_FEE, MAX_TRANSFER_FEE_BPS, SOLANA_DEX_NAMES, SOLANA_LP_SHARE } from '../src/pools.ts';
import { RWA_SOLANA, rwaTokenOnSolana } from '../src/rwa.ts';
import { isUnpriced } from '../src/screener.ts';
import { decodeBase64 } from '../src/solana/base.ts';
import { TOKEN_PROGRAM } from '../src/solana/programs.ts';
import { RAYDIUM_POOL_BYTES, raydiumProgram } from '../src/solana/raydium-clmm.ts';
import { solanaStock } from '../src/stock-tokens.ts';
import { AGAINST_COIN, AGAINST_FUND, AGAINST_LISTED, isForsaken, isHollow, plainName } from './pool-scan/auswahl.ts';
import { SOLANA_PARTNERS, accounts, programAccounts } from './solana-pools.ts';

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

export type SolanaVerdict =
  | { pool: SolanaDirectoryPool; tvlUsd: number; fund: boolean; out?: undefined }
  /** `other`: what the app says of it, for a pool of a fund, a stock, a metal or a currency. */
  | { pool?: undefined; tvlUsd: number; out: Refusal | Omission; other?: OtherPool };

/** People must trade this part of what a pool with an unknown token has to have traded (demandsOf): programs buy the rest. */
const BY_PEOPLE = 0.1;

/** Whether a pool goes into the directory, else why not; undefined for one too small to be counted, or of tokens nobody knows. */
export function judgeSolana(pool: SolanaPoolOffer, tokenOf: (mint: string) => SolanaToken | undefined, now: number): SolanaVerdict | undefined {
  const mints: [string, string] = [pool.mintA, pool.mintB];
  const tokens = mints.map(tokenOf);
  const stranger = tokens.findIndex((token) => !token?.known);
  if (tokens.every((token) => !token?.known)) return undefined;
  // (dollars of one of each, counted the way the DEX does)
  const usd = tokens.map((token) => (token?.usd ? token.usd * (pool.heldAsShown ? 1 : (token.factor ?? 1)) : undefined)) as [number | undefined, number | undefined];
  const worth = usd.map((one, at) => (pool.held && one ? pool.held[at]! * one : undefined));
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
  if (isForsaken(pool.rate, usd, volumeUsd1d)) return { out: 'Kurs neben dem Markt', tvlUsd };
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

type SolanaDex = SolanaPoolOffer['dex'];
const VENUES: Record<SolanaDex, string> = { orca: 'Orca', raydium: 'Raydium CLMM', meteora: 'Meteora DLMM', byreal: 'Byreal', pancake: 'PancakeSwap CLMM' };
/** The DEX as DexScreener names it (it does not know Byreal). */
const SCREENED: Partial<Record<string, SolanaDex>> = { orca: 'orca', raydium: 'raydium', meteora: 'meteora', pancakeswap: 'pancake' };
/** The DEXes on Solana whose lists are read. */
export const SOLANA_DEXES = Object.keys(VENUES) as SolanaDex[];

/** Why the app opens no position in it. */
function refusalOf(pool: SolanaPoolOffer, tokens: readonly (SolanaToken | undefined)[]): OtherPool['reason'] | undefined {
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
export async function orcaPools(get: Get): Promise<SolanaPoolOffer[]> {
  const out = new Map<string, SolanaPoolOffer>();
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

/** All of Raydium's concentrated pools with some money in them (or PancakeSwap's). */
export async function raydiumPools(get: Get, dex: 'raydium' | 'pancake' = 'raydium'): Promise<SolanaPoolOffer[]> {
  const out = new Map<string, SolanaPoolOffer>();
  for (let page = 1; ; page++) {
    const answer = await get(raydiumListUrl(dex, dex === 'pancake' ? PANCAKE_PAGE : 1000, page));
    const [before, pools] = [out.size, parseRaydiumPools(answer)];
    for (const pool of pools) out.set(pool.address, pool);
    if (out.size === before || !(answer?.data?.hasNextPage || page < Number(answer?.pagination?.totalPages)) || pools[pools.length - 1]!.tvlUsd < LEAST_COUNTED_USD) break;
  }
  if (!out.size) throw new Error(`${SOLANA_DEX_NAMES[dex]} nennt keine Pools`);
  return [...out.values()];
}

/** A DEX of which only a part was read: its other pools stay as they were (stayingOf). */
export class PartlySilent extends Error {
  constructor(
    message: string,
    readonly pools: SolanaPoolOffer[],
  ) {
    super(message);
  }
}

/** So often GeckoTerminal is asked for what it did not answer, a minute apart: it counts the questions of a minute, and the finder's sources ask it at the same time. */
const GECKO_ROUNDS = 8;

/**
 * All of Byreal's pools with something in them, from the chain. What was traded in them says GeckoTerminal (DexScreener does
 * not know Byreal); of those it does not answer for nothing is said: pools without trade would be a mistake. (On 1 January
 * 2027 one refused question of five left the whole DEX out of the directory.)
 */
export async function byrealPools({
  gecko,
  read = accounts,
  program = programAccounts,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: Pick<SolanaAsk, 'gecko' | 'read' | 'program' | 'wait'>): Promise<SolanaPoolOffer[]> {
  const pools = byrealPoolsIn(await program(raydiumProgram('byreal'), RAYDIUM_POOL_BYTES));
  const offers = (await chainOffers(pools, async (addresses) => (await read(addresses)).map((account) => (account ? { owner: account.owner, data: decodeBase64(account.data[0]) } : undefined)))).filter(({ held }) =>
    held!.some((amount) => amount > 0),
  );
  if (!offers.length) throw new Error('Byreal nennt keine Pools');
  const traded = new Map<string, LiveTrading>();
  let open = Array.from({ length: Math.ceil(offers.length / GECKO_POOLS) }, (_, part) => offers.slice(part * GECKO_POOLS, (part + 1) * GECKO_POOLS));
  const said: SolanaPoolOffer[] = [];
  let trouble = '';
  for (let round = 0; open.length && round < GECKO_ROUNDS; round++) {
    if (round) await wait(60_000);
    const silent: SolanaPoolOffer[][] = [];
    for (const part of open) {
      try {
        const answer = await gecko(GECKO_TRADING.url(LIVE_SOLANA, part.map(({ address }) => address).join(',')));
        // (an answer that is none: an excuse in place of the list)
        if (!Array.isArray((answer as { data?: unknown } | undefined)?.data)) throw new Error('unerwartete Antwort');
        for (const [address, live] of GECKO_TRADING.parse(answer)) traded.set(address, live);
        said.push(...part);
      } catch (error) {
        trouble = (error as Error).message;
        silent.push(part);
      }
    }
    open = silent;
  }
  if (!traded.size) throw new Error(`GeckoTerminal kennt keinen Pool von Byreal${trouble ? `: ${trouble}` : ''}`);
  const told = said.map((offer) => {
    const volumeUsd1d = traded.get(offer.address.toLowerCase())?.volumeUsd1d ?? 0;
    return { ...offer, volumeUsd1d, feesUsd1d: (volumeUsd1d * offer.feeRate * SOLANA_LP_SHARE.byreal) / 1_000_000 };
  });
  if (open.length) throw new PartlySilent(`${open.flat().length} von ${offers.length} Pools ohne Umsatz von GeckoTerminal: ${trouble}`, told);
  return told;
}

/** All of Meteora's DLMM pools with some money in them. */
export async function meteoraPools(get: Get): Promise<SolanaPoolOffer[]> {
  const out = new Map<string, SolanaPoolOffer>();
  for (let page = 1; ; page++) {
    const answer = await get(meteoraListUrl(`tvl>${LEAST_COUNTED_USD}`, 1000, page));
    const [before, pools] = [out.size, parseMeteoraPools(answer)];
    for (const pool of pools) out.set(pool.address, pool);
    if (out.size === before || page >= Number(answer?.pages)) break;
  }
  if (!out.size) throw new Error('Meteora nennt keine Pools');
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
    if (![pair?.pairAddress, ...tokens].every((address) => typeof address === 'string' && MINT.test(address)) || tokens[0] === tokens[1] || isUnpriced(pair)) return [];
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

/** What the last runs read of tokens' accounts, by address (factor, part kept, refused); asked for again after a few days. */
export interface KeptAccount {
  at: number;
  factor?: number;
  keptBps?: number;
  refused?: true;
}
const ACCOUNT_FOR = 3 * DAY;
type Kept = Record<string, KeptAccount>;

/** Reads those of the tokens' accounts that are not known, or not for days, into `kept`. */
async function readMints(addresses: Iterable<string>, kept: Kept, now: number): Promise<number> {
  const asked = [...new Set(addresses)].filter((address) => !kept[address] || now - kept[address].at > ACCOUNT_FOR);
  const read = await accounts(asked);
  for (const [at, address] of asked.entries()) {
    const account = read[at];
    const info = account ? mintInfoOf({ owner: account.owner, data: decodeBase64(account.data[0]) } as never) : undefined;
    kept[address] = { at: now, ...(info?.uiMultiplier !== undefined ? { factor: info.uiMultiplier } : {}), ...(info?.transferFee ? { keptBps: info.transferFee.bps } : {}), ...(info?.blocked ? { refused: true as const } : {}) };
  }
  return asked.length;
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
  out: { address: string; reason: Refusal | Omission; tvlUsd: number }[];
  /** The DEXes whose list did not come, or not all of it: what stays of theirs says stayingOf. */
  silent: SolanaDex[];
  /** Every pool that was read, whatever became of it. */
  seen: ReadonlySet<string>;
}

/** When the list of each DEX came last (ms). */
export type SolanaReadAt = Partial<Record<SolanaDex, number>>;

/**
 * What of the last directory stays: the pools of the DEXes that are silent this time, for a day (all of them: nothing was
 * read at all), less those `seen` this time all the same.
 */
export function stayingOf(last: PoolDirectory | undefined, silent: readonly SolanaDex[], readAt: SolanaReadAt, now: number, seen: ReadonlySet<string> = new Set()): { pools: SolanaDirectoryPool[]; others: OtherPool[] } {
  const young = silent.filter((dex) => now - (readAt[dex] ?? 0) < DIRECTORY_OLD_MS);
  // ("Raydium CPMM" is a pool of Raydium the app cannot manage, "Pumpswap" one of a DEX it does not read)
  const stays = (venue: string): boolean => {
    const dex = SOLANA_DEXES.find((name) => venue.toLowerCase().startsWith(name));
    return dex ? young.includes(dex) : silent.length === SOLANA_DEXES.length && young.length > 0;
  };
  return {
    pools: (last?.onSolana ?? []).filter(({ dex, address }) => young.includes(dex) && !seen.has(address)),
    others: (last?.others ?? []).filter(({ chainId, venue, address }) => chainId === RWA_SOLANA && stays(venue) && !seen.has(address)),
  };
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
  /** GeckoTerminal, at its pace. */
  gecko: Get;
  /** Read Byreal's pools and what lies in them (the tests play them). */
  program?: typeof programAccounts;
  read?: typeof accounts;
  /** Waits so many ms (the tests do not). */
  wait?: (ms: number) => Promise<void>;
}

/** The list of each DEX. */
const LISTS: Record<SolanaDex, (ask: SolanaAsk) => Promise<SolanaPoolOffer[]>> = {
  orca: ({ get }) => orcaPools(get),
  raydium: ({ get }) => raydiumPools(get),
  meteora: ({ get }) => meteoraPools(get),
  byreal: byrealPools,
  pancake: ({ get }) => raydiumPools(get, 'pancake'),
};

/** Reads the pools of all the DEXes; one that does not answer is named (`silent`). Throws where Jupiter, DexScreener or all of them are silent: nothing can be said then. */
export async function solanaDirectory(ask: SolanaAsk): Promise<SolanaReading> {
  const { screener, jupiter, mints, listed, kept, now, say } = ask;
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
  const mute: SolanaDex[] = [];
  // (one that breaks off in the middle has not said what else there is: silent, too)
  const listOf = (dex: SolanaDex, list: (typeof LISTS)[SolanaDex]): Promise<SolanaPoolOffer[]> =>
    list(ask).catch((error: Error) => {
      mute.push(dex);
      const some = error instanceof PartlySilent ? error.pools : [];
      say(`Solana: ${some.length ? 'nicht alles' : 'keine Liste'} von ${VENUES[dex]}: ${error.message.slice(0, 160)}`);
      return some;
    });
  const [checked, lists] = await Promise.all([jupiter(`${JUPITER}/tag?query=verified`), Promise.all(SOLANA_DEXES.map((dex) => listOf(dex, LISTS[dex]))), screen()]);
  if (!Array.isArray(checked) || !checked.length) throw new Error('Jupiter: unerwartete Antwort');
  if (mute.length === SOLANA_DEXES.length) throw new Error('keine der Börsen antwortet');
  if (silent > asked.length / 4) throw new Error('DexScreener antwortet kaum');
  const seen = [...new Map(lists.flat().map((pool) => [pool.address, pool])).values()];
  say(`Solana: ${SOLANA_DEXES.map((dex, at) => `${lists[at]!.length} Pools bei ${SOLANA_DEX_NAMES[dex]}`).join(', ')} (${asked.length} Token gefragt${silent ? `, ${silent} ohne Antwort` : ''})`);

  // what Jupiter knows of the tokens: the checked ones at once, the others of the pools worth a look a hundred at a time
  const told = new Map<string, Record<string, any>>(checked.map((token: Record<string, any>) => [token.id, token]));
  const known = (mint: string) => isFund(mint) || told.get(mint)?.isVerified === true || SOLANA_PARTNERS.includes(mint);
  // (without the factor of a scaled token, which is not read yet: ten times as much may lie in the pool)
  const worthIt = (pool: SolanaPoolOffer, at: 0 | 1): boolean => {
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
  const read = await readMints(newer, kept, now);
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
  const reading: SolanaReading = { pools: [], funds: new Set(), others: [], out: [], silent: mute, seen: new Set(seen.map(({ address }) => address)) };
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
  for (const pair of pairs.values()) {
    // (every pool of PancakeSwap has a range there: one its list leaves out is none the app could not manage)
    if (SCREENED[pair.dex] === 'pancake') continue;
    // (which of its pools the app can manage says the list of a DEX only)
    if (reading.seen.has(pair.address) || (SCREENED[pair.dex] && mute.includes(SCREENED[pair.dex]!)) || !pair.tokens.some(isFund) || !pair.symbols.every(plainName)) continue;
    const knownUsd = pair.tokens.reduce((sum, mint, at) => sum + (known(mint) ? (pair.held?.[at] ?? 0) * (kept[mint]?.factor ?? 1) * (number(told.get(mint)?.usdPrice) ?? 0) : 0), 0);
    if (pair.tvlUsd < LEAST_POOL_USD || knownUsd < KNOWN_POOL_USD) continue;
    reading.others.push({ chainId: RWA_SOLANA, address: pair.address, venue: venueName(pair.dex, pair.labels), tokens: pair.tokens, symbols: pair.symbols, tvlUsd: pair.tvlUsd, volumeUsd1d: pair.volumeUsd1d, reason: SCREENED[pair.dex] ? 'keine Range' : 'anderer DEX' });
  }
  return reading;
}
