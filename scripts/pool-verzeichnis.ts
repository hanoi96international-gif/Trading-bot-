// Makes the app's directory of pools (src/pool-directory.ts), every few hours in a GitHub Action
// (.github/workflows/pool-verzeichnis.yml).
// Which pools there are the chains say themselves: every DEX keeps a list of its pools there, and what lies in each the
// chain knows too (pool-scan/lesen.ts). Whose the tokens in them are that no list of the app has, the contracts of the
// issuers say (neue-token.ts). A pool those lists miss (nobody used the DEX's own position manager for it) comes from
// DexScreener, asked for every token, from GeckoTerminal where DexScreener is blind, from the logs and from the finder's
// usual sources. DexScreener says what was traded, GeckoTerminal where that says nothing. Each pool is checked on its
// chain (src/pool-verify.ts). On Solana the DEXes keep full lists of theirs with all numbers (solana-verzeichnis.ts).
// Writes pools.json (the app reads it) and zustand.json (what the next run need not ask again).
//   NODE_USE_ENV_PROXY=1 node --max-old-space-size=6000 --import tsx scripts/pool-verzeichnis.ts <out folder> [folder of the last run]
// With DETAILS=1 also herkunft.json: which source named which pool, and why one is not listed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isNoAnswer } from '../src/chain.ts';
import { CHAINS } from '../src/chains.ts';
import { currencyAt } from '../src/currencies.ts';
import { CURRENCY_TOKENS } from '../src/currency-data.ts';
import { type DexId, keyedByTickSpacing, onePoolPerPair } from '../src/dexes.ts';
import { readRates } from '../src/exchange-rates.ts';
import { fundAddresses, symbolAt, trustedToken } from '../src/fund-tokens.ts';
import { type LearnedToken, learnTokens, learnedTokens } from '../src/learned-tokens.ts';
import { type DirectoryPool, type Omission, type OtherPool, type PoolDirectory, type SolanaDirectoryPool, entryKey, packDirectory, readDirectory } from '../src/pool-directory.ts';
import { GECKO_POOLS, PoolPurse, factoryPools, geckoDexPath, geckoPoolsPath, everyToken, readGeckoPools, v4Numbers } from '../src/pool-factories.ts';
import { GECKO_API } from '../src/gecko-networks.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS, hasTwins } from '../src/pool-sources.ts';
import { KNOWN_POOL_USD, LEAST_POOL_USD, type PoolNumbers, listedPool, pricedAs, screenedPool, withHeld } from '../src/pool-numbers.ts';
import { type KeptVerdict, PoolVerifier, type Refusal, dexesOn, guessV4Key, keptVerdict, lastVerdicts, verdictCounts } from '../src/pool-verify.ts';
import type { FinderPool } from '../src/pools.ts';
import { knownWeth } from '../src/prices.ts';
import { RWA_SOLANA, RWA_TOKENS, type RwaSolanaPool } from '../src/rwa.ts';
import { MOST_POOL_USD } from '../src/screener.ts';
import { solanaStocks } from '../src/stock-tokens.ts';
import { listedToken } from '../src/token-list.ts';
import { type PoolKey, keysForPair, poolIdOf } from '../src/uniswap-v4.ts';
import { finderList, providerOf as nodeOf, nodesOf, usdOf } from './finder-list.ts';
import { type Node, namesOf } from './herausgeber.ts';
import { newOnSolana, newTokensOn, readSources } from './neue-token.ts';
import { type PastNode, keyFromPast, pastNodesOf } from './pool-keys.ts';
import { AGAINST_FUND, TURNS, Tally, amountsIn, demandsOf, isBlank, isForsaken, isIdle, isSoldOut, isTurnOf, largeEnough, lastNumbers, marketOf, parOf, rateIn, unfitBecause, withAmounts, withCounted } from './pool-scan/auswahl.ts';
import { type Coin, type ScannedPool, coinsOn, depthsV4, knownWorth, marketPrices, scanPools, slotsOn } from './pool-scan/lesen.ts';
import { type Reach, logNodeOf, poolsFromLogs } from './pool-logs.ts';
import { type KeptAccount, SOLANA_DEXES, type SolanaReadAt, solanaDirectory, stayingOf } from './solana-verzeichnis.ts';

const [out = 'dist/pool-daten', last] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const started = Date.now();
const say = (...text: unknown[]) => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(5)} s `, ...text);
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ------------------------------------------------------------------ what the last run left

interface State {
  at: number;
  /** By "chain:address": the pool, or why the bot cannot manage it, and when that was read. */
  checked: Record<string, KeptVerdict>;
  /** The DEXes of the app on each chain in the run that wrote those (dexesOn). */
  dexes?: Record<string, string>;
  /** Address of the pool of an entry that names none (entryKey). */
  located: Record<string, string>;
  /** The volume of up to 7 days before, one a day: [time, dollars]. */
  days: Record<string, [number, number][]>;
  /** The funds' pools on Solana without numbers (for apps up to 2.3.2), when the list of each DEX there came last, and what was read of accounts there. */
  solana?: RwaSolanaPool[];
  solanaRead?: SolanaReadAt;
  accounts?: Record<string, KeptAccount>;
  /** The blocks of each chain that were searched for new pools (pool-logs.ts). */
  reach?: Record<string, Reach>;
  /** The pools those logs named: their tokens, and how often in a row and when last they held next to nothing. */
  logged?: Record<string, { tokens: [string, string]; small?: [number, number]; spacing?: number }>;
  /** What the log of its creation said of a pool of Uniswap V4 against a coin nobody lists, which only GeckoTerminal names. */
  keys?: Record<string, { tokens: [string, string]; spacing: number }>;
  /** The tokens of the issuers with a pool that some list of the app did not have: kept, as an older app may not have them. */
  tokens?: LearnedToken[];
  /** Who made a token, by "chain:address" (neue-token.ts). */
  makers?: Record<string, string>;
  /** Which part of the coins only others list this run asks DexScreener for (isTurnOf). */
  turn?: number;
}
const read = <T>(file: string): T | undefined => {
  try {
    return last && existsSync(`${last}/${file}`) ? (JSON.parse(readFileSync(`${last}/${file}`, 'utf8')) as T) : undefined;
  } catch {
    return undefined;
  }
};
const before = read<State>('zustand.json');
const state: State = { at: started, checked: lastVerdicts(before?.checked ?? {}, before?.dexes ?? {}), dexes: Object.fromEntries(CHAINS.map(({ id }) => [id, dexesOn(id)])), located: Object.fromEntries(Object.entries(before?.located ?? {}).filter(([, address]) => address)), days: before?.days ?? {}, solana: before?.solana, solanaRead: before?.solanaRead ?? {}, accounts: before?.accounts ?? {}, reach: before?.reach ?? {}, logged: before?.logged ?? {}, keys: before?.keys ?? {}, tokens: before?.tokens ?? [], makers: before?.makers ?? {}, turn: ((before?.turn ?? -1) + 1) % TURNS };
let earlier: PoolDirectory | undefined;
try {
  earlier = readDirectory(read('pools.json'));
} catch {
  // the first run
}

// ------------------------------------------------------------------ asking

/** Calls one after the other at a pace, tried again where refused. */
class Asker {
  private next = 0;
  refused = 0;
  constructor(private readonly gapMs: number, private readonly tries = 4) {}
  async json(url: string): Promise<any> {
    for (let attempt = 1; ; attempt++) {
      const at = Math.max(this.next, Date.now());
      this.next = at + this.gapMs;
      await pause(at - Date.now());
      const response = await fetch(url, { signal: AbortSignal.timeout(25_000) }).catch(() => undefined);
      if (response?.status === 200) {
        const data = await response.json().catch(() => undefined);
        if (data !== undefined) return data;
      }
      if (response?.status === 404) return undefined;
      if (attempt >= this.tries) throw new Error(`HTTP ${response?.status ?? 'ohne Antwort'}: ${url}`);
      if (response?.status === 429) {
        this.refused++;
        this.next = Math.max(this.next, Date.now() + 15_000);
      } else await pause(1_500 * attempt);
    }
  }
}
const screener = new Asker(210);
const gecko = new Asker(2_200, 3);
/** Orca's and Raydium's own services, and Jupiter's, which lets nobody ask fast. */
const dexes = new Asker(100);
const jupiter = new Asker(2_300);

async function each<T>(list: readonly T[], atOnce: number, run: (entry: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      while (next < list.length) await run(list[next++]!);
    }),
  );
}

const nodes = new Map<string, ReturnType<typeof nodeOf>>();
const node = (chainId: string) => nodes.get(chainId) ?? nodes.set(chainId, nodeOf(chainId)).get(chainId)!;

// ------------------------------------------------------------------ the pools the sources name

type Source = 'Listen der DEXe' | 'DexScreener' | 'DexScreener, fremd gelistet' | 'Factorys' | 'Logs' | 'GeckoTerminal' | 'Quellen der App' | 'letztes Verzeichnis';
interface Found {
  chainId: string;
  address: string;
  /** A pool of a tokenized fund, stock or metal, or of a coin of another currency than the dollar. */
  fund: boolean;
  tokens?: [string, string];
  numbers?: PoolNumbers;
  /** What the chain says lies in it, in whole tokens, by address. */
  held?: Map<string, number>;
  /** … and its price there: so many of the second token for one of the first. */
  rate?: number;
  /** What of it lies in tokens the app knows, as the chain's own list counted it, in dollars. */
  countedUsd?: number;
  /** DexScreener knows it, but has no price for it, so no numbers either (isUnpriced). */
  unpriced?: boolean;
  /** The pool's own contract holds none of its tokens: empty, or a DEX that keeps them elsewhere. */
  bare?: boolean;
  /** They are those of the last run: nobody answered this time. */
  stayed?: boolean;
  /** Who names it. */
  by: Set<Source>;
}
const found = new Map<string, Found>();
const lower = (value: unknown) => String(value ?? '').toLowerCase();
const add = (by: Source, named: Omit<Found, 'by'>) => {
  // (who names one token twice does not know the other)
  const entry = named.tokens && hasTwins(named.tokens) ? { ...named, tokens: undefined } : named;
  const key = `${entry.chainId}:${entry.address}`;
  const known = found.get(key);
  if (!known) found.set(key, { ...entry, by: new Set([by]) });
  else {
    known.by.add(by);
    known.fund ||= entry.fund;
    known.held ??= entry.held;
    known.rate ??= entry.rate;
    known.countedUsd ??= entry.countedUsd;
    known.tokens ??= entry.tokens;
    known.unpriced ||= entry.unpriced;
    // DexScreener's numbers count (GeckoTerminal misses trades), where it has any
    if (entry.numbers && (!known.numbers || (known.numbers.gecko && !entry.numbers.gecko))) known.numbers = entry.numbers;
  }
};
/** A pair of DexScreener's answers. */
function screened(by: Source, chainId: string, pair: unknown): void {
  const pool = screenedPool(chainId, pair);
  if (pool) add(by, { chainId, fund: isFund(chainId, pool.tokens), address: pool.address, tokens: pool.tokens, ...(pool.numbers.unpriced ? { unpriced: true } : { numbers: pool.numbers }) });
}

// the tokens of the issuers that got their first pool since the lists of the app were made: they count as the others
learnTokens(state.tokens!);
let funds = fundAddresses();
const isFund = (chainId: string, tokens: readonly string[]) => tokens.some((token) => funds.has(`${chainId}:${token}`) || currencyAt(chainId, token) !== undefined);

// 1. the chains themselves (30.12.2026: 1,326 pools of tokens the app knows were missing in all other sources, among them
// USDG/USDC on X Layer with 3 million $, and those of Uniswap V4 on Polygon, Arbitrum, OP Mainnet and Avalanche altogether)
interface Scan {
  pools: ScannedPool[];
  /** The tokens the app knows, with their prices. */
  coins: ReadonlyMap<string, Coin>;
  /** Symbol and decimals of every token in the pools, as its contract says. */
  said: ReadonlyMap<string, { symbol: string; decimals?: number }>;
}
const scans = new Map<string, Scan>();
const sources = readSources(node, state.makers!, say);
const rates = readRates((feed, data) => node(feed.chainId).call({ to: feed.address, data }));
const fresh: LearnedToken[] = [];
/** The coins others list (CoinGecko) and the app does not know, in the pools of the lists; so many this run asks DexScreener for. */
let [foreignSeen, foreignAsked] = [0, 0];
async function askChain(chainId: string, name: string): Promise<void> {
  let theirs: string[] = [];
  try {
    const provider = node(chainId);
    let unpriced = 0;
    const market = await marketPrices(chainId, everyToken(chainId), (url) => screener.json(url), (tokens) => void (unpriced += tokens));
    const coins = await coinsOn(chainId, provider, usdOf, market, parOf(chainId, await rates));
    const lines: string[] = [];
    const { pools } = await scanPools({ chainId, provider, coins, leastUsd: KNOWN_POOL_USD, keep: (pool) => knownWorth(pool, coins) >= KNOWN_POOL_USD, say: (text) => void lines.push(text) });
    say(`Listen der DEXe, ${name}: ${pools.length} Pools mit mindestens ${KNOWN_POOL_USD} $ in bekannten Token; ${coins.size} Token, ${[...coins.values()].filter(({ usd }) => usd).length} mit Kurs${unpriced ? `, zu ${unpriced} schwieg DexScreener` : ''}; ${lines.join('; ')}`);
    // whose the others in them are, and what all of them are called
    const [seen, strangers] = [new Set<string>(), new Map<string, number>()];
    for (const pool of pools) {
      for (const token of pool.tokens) {
        if (/^0x0{40}$/.test(token)) continue;
        if (trustedToken(chainId, token)) seen.add(token);
        else strangers.set(token, (strangers.get(token) ?? 0) + knownWorth(pool, coins));
      }
    }
    const [{ tokens, named, open, mute }, own] = await Promise.all([newTokensOn(chainId, provider as unknown as Node, strangers, await sources), namesOf(provider as unknown as Node, [...seen])]);
    fresh.push(...tokens);
    scans.set(chainId, { pools, coins, said: new Map([...named, ...own.named].map((token) => [token.address, token])) });
    const { listed } = await sources;
    const known = new Set(tokens.map(({ address }) => address));
    theirs = [...strangers.keys()].filter((token) => listed.has(`${chainId}:${token}`) && !known.has(token));
    const names = (list: readonly { symbol: string }[]) => list.slice(0, 40).map(({ symbol }) => symbol).join(', ');
    if (strangers.size) say(`Token, ${name}: ${strangers.size} unbekannte, davon ${tokens.length} eines Herausgebers${tokens.length ? ` (${names(tokens)})` : ''}${open.length ? `, ${open.length} mit seinem Bauplan, für die niemand bürgt (${open.slice(0, 20).map(({ issuer, symbol, address }) => `${issuer} ${symbol} ${address}`).join(', ')})` : ''}${mute + own.mute ? `, ${mute + own.mute} Fragen ohne Antwort` : ''}`);
  } catch (error) {
    say(`Listen der DEXe, ${name}: nicht gelesen, ${(error as Error).message.slice(0, 200)}`);
  }
  // (a pool of such a coin another contract made is in no list of a position manager either)
  const turn = theirs.filter((token) => isTurnOf(token, state.turn!)).map((address) => ({ chainId, address }));
  [foreignSeen, foreignAsked] = [foreignSeen + theirs.length, foreignAsked + turn.length];
  await pairsOf(turn, 'DexScreener, fremd gelistet');
}

// 2. meanwhile every pool DexScreener knows of each token of the app; it names 30 at most
/** Asks for the pools of these tokens: how many calls got no answer, and how many lists were cut off. */
async function pairsOf(tokens: readonly { chainId: string; address: string }[], by: Source = 'DexScreener'): Promise<{ asked: number; silent: number; cut: number }> {
  const askable = tokens.filter((token) => DEXSCREENER_CHAINS[token.chainId]);
  let [silent, cut] = [0, 0];
  await each(askable, 8, async (token) => {
    try {
      const pairs = (await screener.json(`${DEXSCREENER_API}/token-pairs/v1/${DEXSCREENER_CHAINS[token.chainId]}/${token.address}`)) as unknown[];
      if (!Array.isArray(pairs)) return;
      for (const pair of pairs) screened(by, token.chainId, pair);
      if (pairs.length >= 30) cut++;
    } catch {
      silent++;
    }
  });
  return { asked: askable.length, silent, cut };
}
async function askScreener(tokens: readonly { chainId: string; address: string }[]): Promise<void> {
  const { asked, silent, cut } = await pairsOf([...new Map(tokens.map((token) => [`${token.chainId}:${token.address}`, token])).values()]);
  say(`DexScreener: ${asked} Token gefragt, ${silent} ohne Antwort, ${screener.refused}-mal gebremst, ${found.size} Pools, ${cut} Listen abgeschnitten`);
  if (silent > asked / 4 && asked > 100) throw new Error('DexScreener antwortet kaum: Das alte Verzeichnis bleibt.');
}
/**
 * Where DexScreener names no pool of a DEX: Uniswap V4 on three chains and all of X Layer (90 million $ a day together on
 * 31.12.2026; step 8 says so aloud where a run finds another). GeckoTerminal has pages of each DEX, the busiest pools first.
 */
const UNSEEN = [['42161', 'uniswap-v4-arbitrum'], ['137', 'uniswap-v4-polygon'], ['196', 'uniswap-v3-x-layer'], ['196', 'uniswap-v4-x-layer'], ['10', 'uniswap-v4-optimism']] as const;
async function askGeckoPages(): Promise<void> {
  const open = new Set<(typeof UNSEEN)[number]>(UNSEEN);
  let [pages, silent, named] = [0, 0, 0];
  for (let page = 1; page <= 10; page++) {
    for (const list of [...open]) {
      const [chainId, dex] = list;
      const raw = await gecko.json(`${GECKO_API}${geckoDexPath(chainId, dex, page)}`).catch(() => undefined);
      pages++;
      if (!raw) {
        silent++;
        continue;
      }
      let busy = false;
      for (const [address, numbers] of readGeckoPools(chainId, raw)) {
        const tokens = [...numbers.symbols.keys()].sort() as [string, string];
        if (tokens.length !== 2) continue;
        busy ||= numbers.volumeUsd1d >= AGAINST_FUND.volumeUsd1d;
        named++;
        add('GeckoTerminal', { chainId, address, fund: isFund(chainId, tokens), tokens, numbers });
      }
      // (the quiet ones the lists of the chain name)
      if (!busy) open.delete(list);
    }
  }
  say(`GeckoTerminal, wo DexScreener blind ist: ${pages} Seiten, ${silent} ohne Antwort, ${named} Pools`);
}
await Promise.all([
  askScreener(CHAINS.flatMap(({ id }) => everyToken(id).map((address) => ({ chainId: id, address })))),
  askGeckoPages(),
  newOnSolana((url) => screener.json(url), LEAST_POOL_USD).then(
    (tokens) => {
      fresh.push(...tokens);
      say(`Token, Solana: ${tokens.length} bei Jupiter geprüfte, die den Listen fehlen (${tokens.map(({ symbol }) => symbol).join(', ')})`);
    },
    (error: Error) => say(`Token, Solana: ${error.message.slice(0, 160)}`),
  ),
  ...CHAINS.map(({ id, name }) => askChain(id, name)),
]);

say(`Fremd gelistete Coins: ${foreignSeen} in den Pools, ${foreignAsked} davon in diesem Lauf gefragt`);
// from here on the new tokens are the app's own
learnTokens([...new Map([...state.tokens!, ...fresh].map((token) => [`${token.chainId}:${token.address}`, token])).values()]);
funds = fundAddresses();
await askScreener(fresh);
/** The coins CoinGecko lists, by "chain:address"; where it does not answer those of the last directory. */
const listed = await sources.then((said) =>
  said.listed.size ? said.listed : new Set([...(earlier?.pools ?? []), ...(earlier?.onSolana ?? []).map(({ tokens }) => ({ chainId: RWA_SOLANA, tokens }))].flatMap((pool) => pool.tokens.map((token) => `${pool.chainId}:${token}`))),
);
const listedMints = new Set([...listed].flatMap((key) => (key.startsWith(`${RWA_SOLANA}:`) ? [key.slice(RWA_SOLANA.length + 1)] : [])));
// (beside all that follows; where a DEX there is silent its pools stay those of the last run for a day)
const mints = [...new Set([...RWA_TOKENS.flatMap((token) => token.solana?.address ?? []), ...solanaStocks().map(([mint]) => mint), ...learnedTokens().flatMap((token) => (token.chainId === RWA_SOLANA ? [token.address] : [])), ...Object.values(CURRENCY_TOKENS).flatMap((chains) => chains[RWA_SOLANA] ?? [])])];
const solanaRead = solanaDirectory({ get: (url) => dexes.json(url), screener: (url) => screener.json(url), jupiter: (url) => jupiter.json(url), gecko: (url) => gecko.json(url), mints, listed: listedMints, kept: state.accounts!, now: started, say }).catch(
  (error: Error) => void say(`Solana: ${error.message.slice(0, 200)}`),
);
for (const entry of found.values()) if (entry.tokens) entry.fund ||= isFund(entry.chainId, entry.tokens);
/** Pools of the lists with too little in them for a token nobody vouches for: only counted. */
const small: { chainId: string; usd: number }[] = [];
for (const [chainId, { pools, coins, said }] of scans) {
  let [own, others] = [0, 0];
  for (const pool of pools) {
    const { tokens } = pool;
    const strange = demandsOf(chainId, tokens, listed) !== undefined;
    const usd = knownWorth(pool, coins);
    if (!largeEnough(chainId, pool, coins, listed)) {
      if (strange && usd >= LEAST_POOL_USD) small.push({ chainId, usd });
      continue;
    }
    const decimalsOf = (token: string) => coins.get(token)?.decimals ?? said.get(token)?.decimals;
    const [held, rate] = [amountsIn(pool, decimalsOf), rateIn(pool.slot0, [decimalsOf(tokens[0]), decimalsOf(tokens[1])])];
    // (of a Uniswap V4 pool only the known side is counted so far)
    add('Listen der DEXe', { chainId, address: pool.address, fund: isFund(chainId, tokens), tokens, countedUsd: usd, ...(held && !(strange && pool.dex === 'uniswap-v4') ? { held } : {}), ...(rate ? { rate } : {}) });
    if (strange) others++;
    else own++;
  }
  say(`${CHAINS.find(({ id }) => id === chainId)!.name}: ${own} Pools aus bekannten Token, ${others} mit einem unbekannten`);
}

// 3. the logs of the chains name every pool ever made of the funds' tokens (with another token the app knows: thousands of
// meme coins are paired with a stock, of which DexScreener names the largest). The first runs read the past piece by
// piece, the later ones what is new
const verifier = new PoolVerifier(node, (chainId, poolId, tokens) => keyFromLog(chainId, poolId, tokens));
const managers = new Map<string, Promise<string>>();
/** Uniswap V4's pool manager on a chain. */
const managerOn = (chainId: string): Promise<string> => managers.get(chainId) ?? managers.set(chainId, verifier.v4On(chainId)!.npm.poolManager!() as Promise<string>).get(chainId)!;
/** The hooks seen in the pools of a chain: a pool of the same maker mostly has the same. */
const hooksOf = new Map<string, Set<string>>();
for (const { pool } of Object.values(state.checked)) if (pool?.hook) (hooksOf.get(pool.chainId) ?? hooksOf.set(pool.chainId, new Set()).get(pool.chainId)!).add(pool.hook.hook);
const keyNodes = new Map<string, Promise<PastNode[]>>();
/** The nodes that may know how a V4 pool of a chain began. */
const pastOn = (chainId: string): Promise<PastNode[]> => {
  const known = keyNodes.get(chainId) ?? managerOn(chainId).then((manager) => pastNodesOf(chainId, manager));
  keyNodes.set(chainId, known);
  known.catch(() => keyNodes.delete(chainId));
  return known;
};
/** The key of a V4 pool from the log of its creation (scripts/pool-keys.ts). */
async function keyFromLog(chainId: string, poolId: string, tokens?: readonly [string, string]): Promise<PoolKey | undefined> {
  const hooks = hooksOf.get(chainId);
  const guessed = tokens && hooks ? guessV4Key(poolId, tokens, [...hooks]) : undefined;
  if (guessed) return guessed;
  if (!verifier.v4On(chainId)) return undefined;
  const created = found.get(`${chainId}:${poolId}`)?.numbers?.createdAt;
  return keyFromPast({ poolId, manager: await managerOn(chainId), nodes: await pastOn(chainId), ...(created ? { since: created / 1000 } : {}) });
}
/**
 * Chains whose logs are not searched: those without Uniswap V4, and HyperEVM (its node let two to five searches of 1,000
 * blocks a minute through, while the chain makes 60 blocks). There the factories are asked for every pair of a fund with a
 * token of the app instead: 22 seconds, and the past is in it.
 */
const isLogless = (chainId: string): boolean => chainId === '999' || !verifier.v4On(chainId);
async function askFactories(chains: readonly string[]): Promise<void> {
  let more = 0;
  const mute: string[] = [];
  await each(chains, 6, async (chainId) => {
    const tokens = [...funds.values()].filter((token) => token.chainId === chainId).map(({ address }) => address);
    // (pairs a busy node did not answer for are asked for again later)
    const { pools, silent } = await factoryPools(verifier, chainId, tokens, everyToken(chainId), 40, [5_000, 20_000, 45_000]);
    if (silent) mute.push(`${chainId}: ${silent}`);
    for (const [address, pair] of pools) {
      if (!found.has(`${chainId}:${address}`)) more++;
      add('Factorys', { chainId, address, fund: isFund(chainId, pair), tokens: pair });
    }
  });
  say(`Factorys statt Logs (${chains.join(', ')}): ${more} weitere Pools${mute.length ? `; Paare ohne Antwort je Chain: ${mute.join(', ')}` : ''}`);
}
const fromLogs: string[] = [];
async function searchLogs(): Promise<void> {
  const LOG_CALLS_MS = 4 * 60_000;
  const searched: string[] = [];
  const chains = [...new Set([...funds.values()].map((token) => token.chainId))].filter((chainId) => CHAINS.some(({ id }) => id === chainId));
  const logless = chains.filter(isLogless);
  for (const chainId of logless) delete state.reach![chainId];
  const asking = askFactories(logless);
  await each(chains.filter((chainId) => !logless.includes(chainId)), 6, async (chainId) => {
    const tokens = [...funds.values()].filter((token) => token.chainId === chainId).map((token) => token.address);
    try {
      const manager = await managerOn(chainId);
      const factories = [...(await verifier.factoriesOn(chainId)).keys()];
      const { provider, span } = await logNodeOf(node(chainId), nodesOf(chainId), manager);
      const until = Date.now() + LOG_CALLS_MS;
      let lostBlocks = 0;
      let behind = 0;
      let problem: string | undefined;
      while (Date.now() < until) {
        const before = state.reach![chainId];
        const { pools, reach, head, lost, trouble } = await poolsFromLogs({ provider, manager, factories, tokens, span, reach: before, windows: 80, until });
        state.reach![chainId] = reach;
        for (const { address, tokens: sides, spacing } of pools) {
          if (sides.every((side) => trustedToken(chainId, side))) state.logged![`${chainId}:${address}`] ??= { tokens: sides, ...(spacing ? { spacing } : {}) };
        }
        lostBlocks += lost ?? 0;
        [behind, problem] = [head - reach.high, trouble];
        if ((reach.done && !behind) || (before && before.low === reach.low && before.high === reach.high)) break;
      }
      searched.push(`${chainId} ${state.reach![chainId]!.done ? 'so weit der Knoten zurückreicht' : `ab Block ${state.reach![chainId]!.low}`}`);
      // (said aloud: two chains stood still for two days, and every run looked fine)
      if (lostBlocks) say(`Logs auf ${chainId}: ${lostBlocks} Blöcke seit dem letzten Lauf hat der Knoten nicht mehr`);
      // (less than one search is what the chain made while its past was read)
      if (behind && (problem || behind > span)) say(`Logs auf ${chainId}: ${behind} neue Blöcke noch nicht gelesen${problem ? `: ${problem.slice(0, 160)}` : ''}`);
    } catch (error) {
      say(`Logs auf ${chainId}: nicht gelesen, ${(error as Error).message.slice(0, 200)}`);
    }
  });
  await asking;
  // an empty one is asked for after 1, 2, 4 … days again
  for (const [key, { tokens, small: [times, at] = [0, 0] }] of Object.entries(state.logged!)) {
    if (found.has(key) || started - at < (times ? Math.min(30, 2 ** (times - 1)) * DAY - HOUR : 0)) continue;
    const [chainId, address] = key.split(':') as [string, string];
    add('Logs', { chainId, address, fund: isFund(chainId, tokens), tokens });
    fromLogs.push(key);
  }
  say(`Logs der Chains: ${fromLogs.length} weitere Pools; ${searched.join(', ')}`);
}

// (the chains answer beside the other services; GeckoTerminal's pages above are read by now, which the finder's list asks for too)
const [list] = await Promise.all([finderList(), searchLogs()]);

// 4. the finder's usual list; most of its entries name no address, the chain does
const usual = list.pools.filter((pool) => pool.chainId && pool.bot && pool.tokens?.length === 2 && !(pool.gauge && pool.sources?.[0] === 'chain'));
say(`Liste der App: ${list.pools.length} Pools, davon ${usual.length} zum Nachlesen; ${list.sources.map((source) => `${source.source} ${source.count ?? source.error}`).join(', ')}`);
/** The pool of an entry on its chain; '' where there is none with liquidity at the price. */
async function locate(pool: FinderPool): Promise<string | undefined> {
  const [chainId, dex] = [pool.chainId!, pool.bot as DexId];
  const [a, b] = pool.tokens as [string, string];
  if (dex === 'fables') return undefined;
  if (dex === 'uniswap-v4') {
    const v4 = verifier.v4On(chainId);
    if (!v4) return undefined;
    const pools = await Promise.all(
      keysForPair(a, b, knownWeth(chainId), pool.fee).map(async (key) => ({ id: poolIdOf(key).toLowerCase(), liquidity: (await v4.stateView.getLiquidity!(poolIdOf(key))) as bigint })),
    );
    const best = pools.sort((x, y) => (y.liquidity > x.liquidity ? 1 : -1))[0];
    return best && best.liquidity > 0n ? best.id : '';
  }
  const key = keyedByTickSpacing(dex) ? pool.tickSpacing : onePoolPerPair(dex) ? (pool.feePool ? 1 : 0) : pool.fee;
  if (key === undefined) return undefined;
  return (await verifier.poolOf(chainId, dex, a, b, key)) ?? '';
}
let located = 0;
/** Where the pool of each entry is; none for those nobody answered about. */
const where = new Map<FinderPool, string>();
await each(usual, 60, async (pool) => {
  let address = pool.address?.toLowerCase();
  if (!address) {
    const key = entryKey(pool)!;
    address = state.located[key];
    if (address === undefined) {
      address = await locate(pool).catch(() => undefined);
      if (address) {
        state.located[key] = address;
        located++;
      }
    }
  }
  if (address !== undefined) where.set(pool, address);
  const tokens = pool.tokens!.map(lower) as [string, string];
  if (address) add('Quellen der App', { chainId: pool.chainId!, address, fund: isFund(pool.chainId!, tokens), tokens });
});
say(`${located} Adressen auf der Chain gefunden, ${[...where.values()].filter((address) => !address).length} Einträge ohne Pool`);
// pools an earlier run found stay asked for: a source can leave one out for a day
for (const pool of earlier?.pools ?? []) add('letztes Verzeichnis', { chainId: pool.chainId, address: pool.address, fund: isFund(pool.chainId, pool.tokens), tokens: pool.tokens });

// 5. DexScreener's numbers of the pools without any
const bare = new Map<string, string[]>();
for (const { chainId, address, numbers } of found.values()) if (!numbers && DEXSCREENER_CHAINS[chainId]) bare.set(chainId, [...(bare.get(chainId) ?? []), address]);
const calls = [...bare].flatMap(([chainId, addresses]) => Array.from({ length: Math.ceil(addresses.length / 30) }, (_, turn) => ({ chainId, part: addresses.slice(turn * 30, turn * 30 + 30) })));
/** Pools it was silent about: not the same as pools it does not know. */
const unanswered = new Set<string>();
await each(calls, 8, async ({ chainId, part }) => {
  try {
    const raw = await screener.json(`${DEXSCREENER_API}/latest/dex/pairs/${DEXSCREENER_CHAINS[chainId]}/${part.join(',')}`);
    for (const pair of raw?.pairs ?? []) {
      const pool = screenedPool(chainId, pair);
      const entry = pool && found.get(`${chainId}:${pool.address}`);
      if (!entry) continue;
      if (pool.numbers.unpriced) entry.unpriced = true;
      else entry.numbers ??= pool.numbers;
      entry.tokens ??= pool.tokens;
    }
  } catch {
    for (const address of part) unanswered.add(`${chainId}:${address}`);
  }
});
say(`Zahlen: ${calls.length} Abfragen, ${[...bare.values()].flat().length - unanswered.size} Pools gefragt, ${[...bare].reduce((sum, [chainId, list]) => sum + list.filter((address) => found.get(`${chainId}:${address}`)!.numbers).length, 0)} mit Zahlen${unanswered.size ? `, ${unanswered.size} ohne Antwort` : ''}`);

// 6. what lies in them says the chain: DexScreener's money is wrong for some (withHeld), and a pool in which nobody trades
// it forgets after a day or two. What was traded in those, and where it is blind, says GeckoTerminal
/** The kinds of pools DexScreener names on a chain: those with a contract of their own, those of Uniswap V4. */
const kindOf = ({ chainId, address }: Pick<Found, 'chainId' | 'address'>) => `${chainId} ${address.length === 66 ? 'V4' : 'V3'}`;
/** So many of the pools in the chain's own lists DexScreener has numbers of, by their kind: [those, all]. */
const shares = new Map<string, [number, number]>();
for (const entry of found.values()) {
  if (!entry.by.has('Listen der DEXe')) continue;
  const [there, all] = shares.get(kindOf(entry)) ?? [0, 0];
  shares.set(kindOf(entry), [there + (entry.numbers && !entry.numbers.gecko ? 1 : 0), all + 1]);
}
/** It names hardly any of a kind: that it is silent about a pool says nothing there. */
const isBlind = (kind: string): boolean => (([there, all]) => there * 10 < all)(shares.get(kind) ?? [0, 0]);
{
  const read = new Set(UNSEEN.map(([chainId, dex]) => `${chainId} ${/v4/.test(dex) ? 'V4' : 'V3'}`));
  const kinds = [...shares].sort(([a], [b]) => a.localeCompare(b, 'de', { numeric: true }));
  say(`DexScreener kennt von den Pools der Listen: ${kinds.map(([kind, [there, all]]) => `${kind} ${there} von ${all}${isBlind(kind) ? (read.has(kind) ? ' (blind)' : ' (BLIND, und keine Seiten von GeckoTerminal: UNSEEN ergänzen)') : ''}`).join(', ')}`);
}
/** What a pool needs to be listed, if one of its tokens is unknown (scripts/pool-scan/auswahl.ts). */
const wantedOf = ({ chainId, tokens }: Found) => (tokens ? demandsOf(chainId, tokens, listed) : undefined);
const dropped = (entry: Found): boolean =>
  isIdle({ ...entry, silent: unanswered.has(`${entry.chainId}:${entry.address}`) || (!entry.numbers && (entry.unpriced || isBlind(kindOf(entry)) || !DEXSCREENER_CHAINS[entry.chainId])) }, wantedOf(entry), started);
/** A pool other sources of the app name and nobody else has numbers of: the app shows what they say, unless the chain counts another thing (isBlank). */
const unsaid = ({ numbers, by }: Found): boolean => !numbers && by.has('Quellen der App');
/** Whether a pool only the chain has counted needs to be asked about its trading: not with little money in it and a token nobody knows. */
const quiet = (entry: Found, { tvlUsd, knownUsd }: PoolNumbers): boolean => tvlUsd < LEAST_POOL_USD || dropped({ ...entry, numbers: undefined, countedUsd: entry.countedUsd ?? knownUsd });
const symbolOf = (chainId: string) => (token: string) => scans.get(chainId)?.said.get(token)?.symbol;
const digitsOf = (chainId: string) => (token: string) => (/^0x0{40}$/.test(token) ? 18 : (scans.get(chainId)?.coins.get(token)?.decimals ?? scans.get(chainId)?.said.get(token)?.decimals));
/** What a token costs: what is traded says it (marketOf), else what the app and its currency do. */
const pars = await rates;
const priced = (chainId: string, token: string) => scans.get(chainId)?.coins.get(token)?.usd ?? parOf(chainId, pars)(token);
let market = marketOf(found.values(), priced);
const priceOf = (chainId: string) => (token: string) => market.get(`${chainId}:${pricedAs(chainId, token)}`) ?? priced(chainId, token);
/** What lies in a pool of Uniswap V4 its ticks say, all pools share one contract, and what it trades at; `tokens` in the pool's order. Nothing is set where no node answered. */
async function weighV4(chainId: string, open: readonly { entry: Found; spacing: number; tokens: readonly [string, string] }[]): Promise<void> {
  if (!open.length) return;
  // (the decimals of a token no pool of the lists holds: 3.85 billion $ of false gold went through unweighed)
  const bare = [...new Set(open.flatMap(({ tokens }) => tokens.filter((token) => digitsOf(chainId)(token) === undefined)))];
  const [held, slots, { named }] = await Promise.all([
    depthsV4(node(chainId), await managerOn(chainId), open.map(({ entry, spacing }) => ({ address: entry.address, spacing, sides: [true, true] as const }))).catch(() => new Map<string, [bigint, bigint]>()),
    slotsOn(chainId, node(chainId), open.map(({ entry }) => entry.address)),
    bare.length ? namesOf(node(chainId) as unknown as Node, bare) : { named: [] },
  ]);
  const digits = new Map(named.map(({ address, decimals }) => [address, decimals]));
  const decimalsOf = (token: string) => digitsOf(chainId)(token) ?? digits.get(token);
  for (const { entry, tokens } of open) {
    entry.held = amountsIn({ tokens: [...tokens], held: held.get(entry.address) }, decimalsOf);
    entry.rate ??= rateIn(slots.get(entry.address), [decimalsOf(tokens[0]), decimalsOf(tokens[1])]);
  }
}
{
  const before = new Map(earlier?.pools.map((pool) => [`${pool.chainId}:${pool.address}`, pool]));
  // whoever names a pool of Uniswap V4: DexScreener goes on naming the money of one everybody left (withHeld)
  let [weighed, unknown, fromLog] = [0, 0, 0];
  await Promise.all(
    CHAINS.map(async ({ id: chainId }) => {
      const v4 = verifier.v4On(chainId);
      const entries = [...found].filter(([, entry]) => entry.chainId === chainId && entry.address.length === 66 && !entry.held && (unsaid(entry) || !dropped(entry)));
      if (!v4 || !entries.length) return;
      const scanned = new Map(scans.get(chainId)?.pools.map((pool) => [pool.address, pool]));
      const open: Parameters<typeof weighV4>[1][number][] = [];
      const keyless: typeof entries = [];
      await each(entries, 40, async ([key, entry]) => {
        const own = scanned.get(entry.address);
        const checked = state.checked[key]?.pool;
        const noted = state.logged![key];
        // which tokens it holds, and in which order, the chain says: a source may name WETH where the pool holds the coin itself
        let known = own?.spacing ? { spacing: own.spacing, tokens: own.tokens } : checked?.tickSpacing ? { spacing: checked.tickSpacing, tokens: checked.tokens } : noted?.spacing ? { spacing: noted.spacing, tokens: noted.tokens } : state.keys![key];
        if (!known) {
          const made = await v4.poolKey(entry.address).catch(() => entry.tokens && guessV4Key(entry.address, entry.tokens));
          if (made) known = { spacing: made.tickSpacing, tokens: [lower(made.currency0), lower(made.currency1)] };
        }
        if (!known) {
          // (in which of its tokens the money GeckoTerminal names lies, the ticks alone say)
          if (entry.numbers?.gecko && wantedOf(entry)) keyless.push([key, entry]);
          else unknown++;
          return;
        }
        entry.tokens = known.tokens;
        open.push({ entry, ...known });
      });
      await each(keyless, 8, async ([key, entry]) => {
        const made = await keyFromLog(chainId, entry.address, entry.tokens).catch(() => undefined);
        if (!made) return void unknown++;
        const known = { spacing: made.tickSpacing, tokens: [lower(made.currency0), lower(made.currency1)] as [string, string] };
        state.keys![key] = known;
        entry.tokens = known.tokens;
        open.push({ entry, ...known });
        fromLog++;
      });
      await weighV4(chainId, open);
      weighed += open.length;
    }),
  );
  for (const key of Object.keys(state.keys!)) if (!found.has(key)) delete state.keys![key];
  say(`Uniswap V4: ${weighed} Pools nach ihren Ticks gezählt${fromLog ? `, ${fromLog} mit einem Schlüssel aus den Logs` : ''}${unknown ? `, ${unknown} mit noch unbekanntem Tick-Abstand` : ''}`);
  let [money, corrected] = [0, 0];
  const mute: string[] = [];
  const purses = new Map<string, PoolPurse>();
  const purseOn = (chainId: string) =>
    purses.get(chainId) ?? purses.set(chainId, new PoolPurse(node(chainId), chainId, async (token) => priceOf(chainId)(token.toLowerCase()) ?? (await usdOf(chainId, token)))).get(chainId)!;
  // (a coin nobody names a price of costs what its pool says; those of Uniswap V4 have theirs from weighV4)
  await Promise.all(
    CHAINS.map(async ({ id }) => {
      const open = [...found.values()].filter((entry) => entry.chainId === id && entry.address.length === 42 && entry.held && !entry.rate && entry.numbers?.gecko && !dropped(entry) && [...entry.held.keys()].some((token) => !priceOf(id)(token)));
      const slots = await slotsOn(id, node(id), open.map(({ address }) => address));
      for (const entry of open) entry.rate = rateIn(slots.get(entry.address), [...entry.held!.keys()].map(digitsOf(id)) as [number | undefined, number | undefined]);
    }),
  );
  const wanted: Found[] = [];
  const ofChain = new Map<string, Found[]>();
  for (const [key, entry] of found) {
    if (!entry.tokens || (dropped(entry) && !unsaid(entry))) continue;
    if (entry.held) {
      const named = entry.numbers;
      const real = withAmounts(entry.chainId, entry, entry.held, priceOf(entry.chainId), symbolOf(entry.chainId));
      if (real) entry.numbers = real;
      if (named) {
        if (real !== named) corrected++;
        continue;
      }
      if (real) {
        if (quiet(entry, real)) continue;
        money++;
        wanted.push(entry);
        continue;
      }
    }
    // (of those without numbers the ones of a fund, the ones a list on the chain or another source of the app names and those of the last directory)
    if (entry.numbers ? entry.address.length === 42 : entry.fund || unsaid(entry) || entry.by.has('Listen der DEXe') || before.has(key)) ofChain.set(entry.chainId, [...(ofChain.get(entry.chainId) ?? []), entry]);
  }
  const looked = [...ofChain.values()].flat().length;
  await Promise.all(
    [...ofChain].map(async ([chainId, entries]) => {
      const purse = purseOn(chainId);
      const v4 = verifier.v4On(chainId);
      const look = async (entry: Found) => {
        if (entry.address.length === 66) {
          // (the pools of Uniswap V4 share one contract: GeckoTerminal is asked what lies in this one, else its ticks tell)
          if (v4 && ((await v4.stateView.getLiquidity!(entry.address)) as bigint) > 0n) wanted.push(entry);
          return;
        }
        const [a, b] = entry.tokens!;
        const amounts = await purse.amounts(entry.address, [a, b]);
        entry.bare = [...amounts.values()].every((amount) => amount === 0);
        if (entry.numbers && !entry.numbers.gecko) {
          const held = withHeld(chainId, entry.numbers, amounts, false, priceOf(chainId));
          if (held !== entry.numbers) corrected++;
          entry.numbers = held;
          return;
        }
        // (GeckoTerminal does not say which of the two tokens its money lies in)
        const counted = entry.bare ? undefined : await purse.look(entry.address, funds.has(`${chainId}:${a}`) ? [a, b] : [b, a]);
        if (entry.numbers) {
          if (counted) entry.numbers = withCounted(entry.numbers, counted);
          return;
        }
        entry.numbers = counted;
        if (!counted || quiet(entry, counted)) return;
        money++;
        wanted.push(entry);
      };
      // (a node that is too busy for one is asked again, more slowly each time; one that is down does not hold up the run)
      const end = Date.now() + 6 * 60_000;
      let left = entries;
      for (const [wait, atOnce] of [[0, 12], [15_000, 4], [45_000, 1]] as const) {
        if (!left.length) break;
        await pause(wait);
        const silent: Found[] = [];
        await each(left, atOnce, async (entry) => {
          try {
            if (Date.now() > end) silent.push(entry);
            else await look(entry);
          } catch (error) {
            // (a contract that says no has answered)
            if (isNoAnswer(error)) silent.push(entry);
          }
        });
        left = silent;
      }
      if (left.length) mute.push(`${left.length} auf ${chainId}`);
    }),
  );
  say(`Auf der Chain nachgesehen: ${looked} Pools einzeln, ${money} mit Geld, die DexScreener nicht kennt, ${corrected} mit anderem Bestand als dort${mute.length ? `, ohne Antwort: ${mute.join(', ')}` : ''}`);
  // where DexScreener is blind first, then the largest: what is left when the time is up counts as not traded
  const worth = (entry: Found) => (isBlind(kindOf(entry)) ? 1e15 : 0) + (entry.numbers?.tvlUsd ?? 1e12);
  const waiting = new Map<string, Found[]>();
  for (const entry of wanted.sort((a, b) => worth(b) - worth(a))) waiting.set(entry.chainId, [...(waiting.get(entry.chainId) ?? []), entry]);
  const parts = [...waiting].flatMap(([chainId, entries]) => Array.from({ length: Math.ceil(entries.length / GECKO_POOLS) }, (_, turn) => ({ chainId, part: entries.slice(turn * GECKO_POOLS, (turn + 1) * GECKO_POOLS) })));
  parts.sort((a, b) => worth(b.part[0]!) - worth(a.part[0]!));
  const geckoUntil = Date.now() + 8 * 60_000;
  let [asked, named, silent, stayed, counted, keyless, unasked] = [0, 0, 0, 0, 0, 0, 0];
  await each(parts, 3, async ({ chainId, part }) => {
    const path = geckoPoolsPath(chainId, part.map(({ address }) => address));
    const late = !path || Date.now() > geckoUntil;
    const answer = late ? undefined : await gecko.json(`${GECKO_API}${path}`).catch(() => undefined);
    if (late) unasked += part.length;
    else {
      asked++;
      if (!answer) silent++;
    }
    const read = readGeckoPools(chainId, answer);
    const mute = new Set<Found>();
    await each(part, 6, async (entry) => {
      if (entry.numbers || entry.address.length !== 66) return;
      const at = `${chainId}:${entry.address}`;
      const noted = state.logged![at];
      entry.numbers = await v4Numbers(verifier, purseOn(chainId), chainId, entry.address, entry.tokens!, state.checked[at]?.pool?.tickSpacing ?? noted?.spacing, async () => {
        const spacing = (await keyFromLog(chainId, entry.address, entry.tokens))?.tickSpacing;
        if (!spacing) keyless++;
        else if (noted) noted.spacing = spacing;
        return spacing;
      }).catch(() => void mute.add(entry));
      if (entry.numbers?.tvlUsd) counted++;
    });
    for (const entry of part) {
      const numbers = read.get(entry.address);
      // (no answer is no empty pool: the chain said there is liquidity at its price, so the last numbers stay)
      const last = entry.numbers || (answer && !mute.has(entry)) ? undefined : before.get(`${chainId}:${entry.address}`);
      if (last) {
        entry.numbers = lastNumbers(last);
        entry.stayed = true;
        stayed++;
      }
      if (!numbers) continue;
      named++;
      // (the money is the chain's where that says it)
      entry.numbers = entry.numbers ? { ...entry.numbers, volumeUsd1d: numbers.volumeUsd1d, ...(numbers.createdAt ? { createdAt: numbers.createdAt } : {}) } : numbers;
    }
  });
  // no node said in which of its two tokens the money lies that GeckoTerminal names: what the last run counted stays
  for (const [key, entry] of found) {
    const [last, now] = [before.get(key), entry.numbers];
    if (!last || !now?.gecko || now.knownUsd || !now.tvlUsd || entry.bare || !wantedOf(entry) || dropped(entry)) continue;
    [entry.numbers, entry.stayed] = [lastNumbers(last), true];
    stayed++;
  }
  say(`GeckoTerminal: ${wanted.length} Pools, ${asked} Abfragen, ${silent} ohne Antwort, ${named} Pools dort bekannt, ${wanted.filter(({ numbers }) => numbers?.volumeUsd1d).length} davon gehandelt${unasked ? `, ${unasked} nicht mehr gefragt` : ''}; ${counted} Pools von Uniswap V4 einzeln nach ihren Ticks gezählt${keyless ? `, ${keyless} mit unbekanntem Tick-Abstand` : ''}${stayed ? `, ${stayed} mit den Zahlen vom letzten Mal` : ''}`);
}
for (const key of fromLogs) {
  const [entry, usd] = [state.logged![key]!, found.get(key)?.numbers?.tvlUsd ?? 0];
  if (usd >= LEAST_POOL_USD) delete entry.small;
  else entry.small = [(entry.small?.[0] ?? 0) + 1, started];
}

// ------------------------------------------------------------------ on the chain

market = marketOf(found.values(), priced);
{
  // which pools were looked at was decided at the prices known before: where those were far off, some are missing
  const off = [...market].flatMap(([key, usd]) => {
    const [chainId, token] = key.split(':') as [string, string];
    const before = scans.get(chainId)?.coins.get(token)?.usd;
    return before && Math.max(before / usd, usd / before) > 1.5 ? [`${listedToken(chainId, token)?.symbol ?? token} (${chainId}) ${before.toPrecision(3)} $ statt ${usd.toPrecision(3)} $`] : [];
  });
  say(`Kurse: ${market.size} Token gehandelt, ${off.length} davon vorher um mehr als die Hälfte anders geschätzt${off.length ? `: ${off.slice(0, 40).join(', ')}` : ''}`);
}
const tally = new Tally();
const rich = [...found.entries()].filter(([, entry]) => (entry.numbers?.tvlUsd ?? 0) >= LEAST_POOL_USD);
/** Why a pool with money does not even get to the chain, by its key (`DETAILS`). */
const unfit = new Map<string, Omission | Refusal>();
const judged = { listed, market: (chainId: string, token: string) => priceOf(chainId)(token), now: started };
const isFit = ([key, entry]: [string, Found]): boolean => {
  const reason = unfitBecause({ ...entry, numbers: entry.numbers! }, judged);
  // (a sum no pool holds is an error of this program: every way to it so far led to one)
  if (entry.numbers!.tvlUsd > MOST_POOL_USD) say(`FALSCH GEZÄHLT: ${key} mit ${entry.numbers!.tvlUsd.toPrecision(3)} $, genannt von ${[...entry.by].join(', ')}`);
  if (reason) {
    tally.out(entry.chainId, reason, Math.min(entry.numbers!.tvlUsd, MOST_POOL_USD));
    unfit.set(key, reason);
  }
  return !reason;
};
const large = rich.filter(isFit);
for (const { chainId, usd } of small) tally.out(chainId, 'unbekannter Token', usd);
// (nothing more was asked about those in which nobody trades: the list of the chain said what lies in them)
for (const [key, entry] of found) {
  if (entry.numbers || (entry.countedUsd ?? 0) < LEAST_POOL_USD || !dropped(entry)) continue;
  tally.out(entry.chainId, 'unbekannter Token', entry.countedUsd!);
  unfit.set(key, 'unbekannter Token');
}
let [asked, corrected] = [0, 0];
const now = Date.now();
const byChain = new Map<string, typeof large>();
for (const entry of large) byChain.set(entry[1].chainId, [...(byChain.get(entry[1].chainId) ?? []), entry]);
await Promise.all(
  [...byChain].map(async ([chainId, entries]) => {
    const check = async (list: typeof large, atOnce: number): Promise<typeof large> => {
      const silent: typeof large = [];
      await verifier.factoriesOn(chainId).catch(() => undefined);
      await each(list, atOnce, async (entry) => {
        const [key, { address, tokens }] = entry;
        const known = state.checked[key];
        if (verdictCounts(known, now)) return;
        asked++;
        const verdict = await verifier.verify(chainId, address, tokens);
        if (verdict.refused === 'stumm') silent.push(entry);
        const kept = keptVerdict(known, verdict, now);
        if (!kept) return;
        if (known?.refused && kept.pool) corrected++;
        state.checked[key] = kept;
        if (verdict.pool?.hook) (hooksOf.get(chainId) ?? hooksOf.set(chainId, new Set()).get(chainId)!).add(verdict.pool.hook.hook);
      });
      return silent;
    };
    // a node that was asked too fast answers a while later (27.12.2026: 172 of 3,974 pools were silent at first)
    let left = await check(entries, 12);
    // … and one that is down for minutes later still (the same day the one of Robinhood Chain left 681 pools without an
    // answer for two minutes, and with them half of the funds)
    for (const [wait, atOnce, least] of [[10_000, 4, 1], [30_000, 2, 1], [45_000, 1, 1], [180_000, 6, 20], [300_000, 6, 20], [600_000, 6, 20]] as const) {
      if (left.length < least || Date.now() - started > 65 * 60_000) break;
      await pause(wait);
      left = await check(left, atOnce);
    }
    if (left.length) say(`${chainId}: ${left.length} Pools ohne Antwort der Chain`);
  }),
);
say(`${asked} Pools auf ihrer Chain geprüft${corrected ? `, ${corrected} davon waren vorher abgelehnt` : ''}`);
/** Listed after all? Not one that turned out to be empty, with too little in it, or another one than its source said. */
const gone = new Set<string>();
{
  let other = 0;
  for (const [key, entry] of large) {
    const tokens = state.checked[key]?.pool?.tokens;
    if (!tokens || (entry.tokens && tokens.every((token) => entry.tokens!.includes(token)))) continue;
    // (which tokens a pool holds the chain has said now: no source that had it wrong gets one past the rules)
    other++;
    entry.tokens = tokens;
    if (!isFit([key, entry])) gone.add(key);
  }
  if (other) say(`${other} Pools mit anderen Token als genannt, ${gone.size} davon fallen damit heraus`);
}
// the tick spacing of some pools of Uniswap V4 only this check found: now their ticks say what lies in them, too
{
  const late = large.filter(([key, entry]) => entry.address.length === 66 && !gone.has(key) && !entry.held && !entry.stayed && state.checked[key]?.pool?.tickSpacing !== undefined);
  await Promise.all(
    CHAINS.map(({ id }) => weighV4(id, late.filter(([, entry]) => entry.chainId === id).map(([key, entry]) => ({ entry, spacing: state.checked[key]!.pool!.tickSpacing!, tokens: state.checked[key]!.pool!.tokens })))),
  );
  let less = 0;
  for (const [key, entry] of late) {
    if (!entry.held) continue;
    const real = withHeld(entry.chainId, entry.numbers!, entry.held, true, priceOf(entry.chainId));
    if (real === entry.numbers) continue;
    less++;
    entry.numbers = real;
    if (real.tvlUsd < LEAST_POOL_USD || !isFit([key, entry])) gone.add(key);
  }
  // (a pool of a DEX the app knows keeps its tokens in its own contract: with nothing in it, nothing is there)
  for (const [key, entry] of large) if (entry.bare && state.checked[key]?.pool) gone.add(key);
  if (late.length || gone.size) say(`Uniswap V4: ${late.length} Pools mit erst jetzt bekanntem Tick-Abstand gezählt, ${less} mit anderem Bestand; ${gone.size} Pools leer oder zu klein`);
}
// a pool everybody left can stand at any price (isForsaken), one that was bought out at none (isSoldOut)
{
  let read = 0;
  const [left, alive]: { text: string; usd: number }[][] = [[], []];
  await Promise.all(
    [...byChain].map(async ([chainId, entries]) => {
      const open = entries.flatMap(([key, entry]) => {
        const tokens = gone.has(key) ? undefined : state.checked[key]?.pool?.tokens;
        const [usd, digits] = [tokens?.map(priceOf(chainId)), tokens?.map(digitsOf(chainId))];
        return usd && digits ? [{ key, entry, usd: [usd[0], usd[1]] as const, digits: [digits[0], digits[1]] as const }] : [];
      });
      const slots = await slotsOn(chainId, node(chainId), open.map(({ entry }) => entry.address));
      for (const { key, entry, usd, digits } of open) {
        const [slot, rate] = [slots.get(entry.address), rateIn(slots.get(entry.address), digits)];
        if (slot) read++;
        const { symbols, tvlUsd, volumeUsd1d } = entry.numbers!;
        const soldOut = isSoldOut(slot);
        if (!soldOut && !isForsaken(rate, usd, 0)) continue;
        const names = state.checked[key]!.pool!.tokens.map((token) => symbols.get(token) || token.slice(0, 8)).join('/');
        const apart = soldOut ? 'am Ende der Skala' : `${((rate! * usd[1]!) / usd[0]!).toPrecision(3)}-fach`;
        const text = { usd: tvlUsd, text: `${names} ${key} (${apart}, ${Math.round(tvlUsd)} $ darin, ${Math.round(volumeUsd1d)} $ am Tag)` };
        if (!soldOut && !isForsaken(rate, usd, volumeUsd1d)) {
          alive!.push(text);
          continue;
        }
        left!.push(text);
        tally.out(chainId, 'Kurs neben dem Markt', tvlUsd);
        unfit.set(key, 'Kurs neben dem Markt');
        gone.add(key);
      }
    }),
  );
  const largest = (list: { text: string; usd: number }[]) => (list.length ? `: ${list.sort((a, b) => b.usd - a.usd).slice(0, 30).map(({ text }) => text).join(', ')}` : '');
  say(`Kurs gegen den Markt: ${read} Pools gelesen, ${left!.length} verlassen und weit daneben${largest(left!)}`);
  if (alive!.length) say(`Weit neben dem Markt und trotzdem gehandelt, bleiben drin: ${alive!.length}${largest(alive!)}`);
}

// ------------------------------------------------------------------ the directory

const pools: DirectoryPool[] = [];
const others: OtherPool[] = [];
/** Pools of DEXes the app cannot manage: named one by one where they hold a fund, a stock, a metal or a currency, not counted. */
const FOREIGN = new Set<string>(['anderer DEX', 'andere Bauart', 'V2', 'V4 nicht auf der Chain']);
const foreign = new Tally();
/** The mean volume of a day, from one reading a day over a week (none before the third). */
function weekOf(key: string, volumeUsd1d: number): { weekUsd?: number } {
  const days = (state.days[key] ?? []).filter(([at]) => now - at < 7.5 * DAY);
  if (!days.length || now - days[days.length - 1]![0] >= 23 * HOUR) days.push([now, Math.round(volumeUsd1d)]);
  state.days[key] = days;
  return days.length >= 3 ? { weekUsd: days.reduce((sum, [, volume]) => sum + volume, 0) / days.length } : {};
}
let fundPools = 0;
for (const [key, entry] of large) {
  if (gone.has(key)) continue;
  const { chainId, address, fund, tokens, numbers } = entry;
  const { pool, refused = 'stumm' } = state.checked[key] ?? { refused: 'stumm' as const };
  const usd = numbers!.tvlUsd;
  if (!pool) {
    if (FOREIGN.has(refused)) {
      if (fund) foreign.out(chainId, refused, usd);
    } else tally.out(chainId, refused, usd);
    if (!fund) continue;
    const symbols = tokens?.map((token) => numbers!.symbols.get(token) || symbolAt(chainId, token) || '');
    if (refused !== 'stumm' && numbers!.knownUsd >= KNOWN_POOL_USD && symbols?.[0] && symbols[1]) {
      others.push({ chainId, address, venue: numbers!.venue ?? 'DEX ohne Namen', tokens: tokens!, symbols: [symbols[0], symbols[1]], tvlUsd: usd, volumeUsd1d: numbers!.volumeUsd1d, reason: refused });
    }
    continue;
  }
  if (fund && numbers!.knownUsd < KNOWN_POOL_USD) {
    tally.out(chainId, 'Geld nur in unbekannten Token', usd);
    continue;
  }
  const listed = listedPool(pool, numbers!);
  if (!listed) {
    tally.out(chainId, 'ohne Namen', usd);
    continue;
  }
  tally.listed(chainId);
  if (fund) fundPools++;
  pools.push({ ...listed, ...weekOf(key, numbers!.volumeUsd1d) });
}

// Solana: a DEX whose list did not come keeps its pools of the last run for a day
const solana = await solanaRead;
const stay = stayingOf(earlier, solana?.silent ?? SOLANA_DEXES, state.solanaRead!, started, solana?.seen);
const onSolana: SolanaDirectoryPool[] = [...(solana?.pools ?? []).map((pool) => (pool.weekUsd !== undefined ? pool : { ...pool, ...weekOf(`${RWA_SOLANA}:${pool.address}`, pool.volumeUsd1d) })), ...stay.pools];
others.push(...(solana?.others ?? []), ...stay.others);
for (const _ of onSolana) tally.listed(RWA_SOLANA);
if (solana) {
  state.solana = [
    ...solana.pools.filter(({ address }) => solana.funds.has(address)).map(({ address, dex, fee, binStep, tokens, transferBps }) => ({ address, dex, fee, ...(binStep !== undefined ? { binStep } : {}), tokens, ...(transferBps ? { transferBps } : {}) })),
    ...(state.solana ?? []).filter(({ dex, address }) => solana.silent.includes(dex) && !solana.seen.has(address)),
  ];
  for (const dex of SOLANA_DEXES) if (!solana.silent.includes(dex)) state.solanaRead![dex] = started;
  for (const { address, reason, tvlUsd } of solana.out) {
    tally.out(RWA_SOLANA, reason, tvlUsd);
    unfit.set(`${RWA_SOLANA}:${address}`, reason);
  }
}
say(`Solana: ${onSolana.length} Pools${solana ? `, ${solana.funds.size} davon mit einem Fonds, einer Aktie, einem Metall oder einer Währung` : ''}${stay.pools.length ? `; ${stay.pools.length} vom letzten Mal` : ''}`);
{
  const there = new Set([...found.keys(), ...onSolana.map(({ address }) => `${RWA_SOLANA}:${address}`)]);
  for (const key of Object.keys(state.days)) if (!there.has(key) && !(key.startsWith(`${RWA_SOLANA}:`) && (!solana || solana.silent.length))) delete state.days[key];
}

if (earlier && pools.length < earlier.pools.length * 0.6) throw new Error(`Nur ${pools.length} Pools statt ${earlier.pools.length}: Das alte Verzeichnis bleibt.`);
// of the new tokens those with a pool in it, and what an earlier run gave out
const traded = new Set([...[...pools, ...others].flatMap((pool) => pool.tokens.map((token) => `${pool.chainId}:${token}`)), ...[...onSolana, ...(state.solana ?? [])].flatMap((pool) => pool.tokens.map((token) => `${RWA_SOLANA}:${token}`))]);
const given = new Set(state.tokens!.map((token) => `${token.chainId}:${token.address}`));
const best = new Map<string, number>();
for (const pool of [...pools, ...others]) for (const token of pool.tokens) best.set(`${pool.chainId}:${token}`, Math.max(best.get(`${pool.chainId}:${token}`) ?? 0, pool.tvlUsd));
state.tokens = learnedTokens()
  .filter(({ chainId, address }) => traded.has(`${chainId}:${address}`) || given.has(`${chainId}:${address}`))
  .map((token) => ({ ...token, liquidityUsd: Math.round(token.chainId === RWA_SOLANA ? token.liquidityUsd : (best.get(`${token.chainId}:${token.address}`) ?? 0)) }));
say(`Token außerhalb der Listen: ${state.tokens.length}, davon neu ${state.tokens.length - given.size}: ${state.tokens.filter(({ chainId, address }) => !given.has(`${chainId}:${address}`)).slice(0, 60).map((token) => `${token.symbol} (${token.chainId})`).join(', ')}`);
// what the finder's other sources name and the app had better not show
const inIt = new Set(pools.map(({ chainId, address }) => `${chainId}:${address}`));
const blanks = new Set<string>();
for (const [pool, address] of where) {
  const key = `${pool.chainId}:${address}`;
  const entry = found.get(key);
  if (address ? !inIt.has(key) && entry && isBlank({ ...entry, claimedUsd: pool.tvlUsd, why: unfit.get(key) ?? state.checked[key]?.refused }) : true) blanks.add(pool.address ? key : entryKey(pool)!);
}
say(`Von den ${usual.length} Einträgen der anderen Quellen ${blanks.size} leer, erfunden oder nicht zu verwalten`);
const counts = tally.ids().map((chainId) => {
  const { listed, out } = tally.chain(chainId);
  return { chainId, listed, out: out.map(({ reason, count, usd }) => ({ reason, count, tvlUsd: usd })) };
});
const packed = packDirectory({ at: now, pools, others, onSolana, solana: state.solana ?? [], tokens: state.tokens, counts, blanks: [...blanks] });
writeFileSync(`${out}/pools.json`, JSON.stringify(packed));
writeFileSync(`${out}/zustand.json`, JSON.stringify(state));
readDirectory(JSON.parse(readFileSync(`${out}/pools.json`, 'utf8')));
console.log(`\n${pools.length} Pools im Verzeichnis, ${fundPools} davon mit einem Fonds, einer Aktie, einem Metall oder einer Währung, dazu ${onSolana.length} auf Solana; ${Math.round(JSON.stringify(packed).length / 1024)} KB`);
const line = (count: number, usd: number, text: string) => `${String(count).padStart(6)} ${String(Math.round(usd / 1000)).padStart(9)} Tsd. $  ${text}`;
for (const { reason, count, usd } of tally.reasons()) console.log(line(count, usd, `nicht: ${reason}`));
for (const { reason, count, usd } of foreign.reasons()) console.log(line(count, usd, `mit einem Fonds, einer Aktie, einem Metall oder einer Währung, nicht verwaltbar: ${reason}`));
for (const chainId of tally.ids()) {
  const { listed, out } = tally.chain(chainId);
  console.log(`${(chainId === RWA_SOLANA ? 'Solana' : (CHAINS.find(({ id }) => id === chainId)?.name ?? chainId)).padEnd(16)} ${String(listed).padStart(5)} im Verzeichnis; nicht: ${out.map(({ reason, count }) => `${count} ${reason}`).join(', ')}`);
}
// which source is needed for what
const bySource = new Map<Source, { named: number; listed: number; alone: string[] }>();
for (const [key, { by }] of found) {
  for (const source of by) {
    const entry = bySource.get(source) ?? bySource.set(source, { named: 0, listed: 0, alone: [] }).get(source)!;
    entry.named++;
    if (!inIt.has(key)) continue;
    entry.listed++;
    // (the last directory is no source of its own)
    if ([...by].filter((name) => name !== 'letztes Verzeichnis').length === (source === 'letztes Verzeichnis' ? 0 : 1)) entry.alone.push(key);
  }
}
for (const [source, { named, listed, alone }] of bySource) console.log(`${source}: ${named} Pools genannt, ${listed} davon im Verzeichnis, ${alone.length} nur von dort`);
if (process.env.DETAILS) writeFileSync(`${out}/herkunft.json`, JSON.stringify([...found].filter(([key, { numbers }]) => (numbers?.tvlUsd ?? 0) >= LEAST_POOL_USD || unfit.has(key)).map(([key, { by, tokens, numbers, countedUsd = 0, fund, chainId, held }]) => ({ key, by: [...by], in: inIt.has(key), fund, tokens, ...(held ? { sides: [...held].map(([token, amount]) => Math.round(amount * (priceOf(chainId)(token) ?? numbers?.prices?.get(token) ?? 0))) } : {}), tvl: Math.round(numbers?.tvlUsd ?? countedUsd), known: Math.round(numbers?.knownUsd ?? countedUsd), vol: Math.round(numbers?.volumeUsd1d ?? 0), created: numbers?.createdAt, why: unfit.get(key) ?? state.checked[key]?.refused }))));
process.exit(0);
