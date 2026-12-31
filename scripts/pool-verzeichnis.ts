// Makes the app's directory of pools (src/pool-directory.ts), every few hours in a GitHub Action
// (.github/workflows/pool-verzeichnis.yml).
// Which pools there are the chains say themselves: every DEX keeps a list of its pools there, and what lies in each the
// chain knows too (pool-scan/lesen.ts). Whose the tokens in them are that no list of the app has, the contracts of the
// issuers say (neue-token.ts). A pool those lists miss (nobody used the DEX's own position manager for it) comes from
// DexScreener, the factories, the logs, GeckoTerminal and the finder's usual sources. DexScreener says what was traded,
// GeckoTerminal where that says nothing. Each pool is checked on its chain (src/pool-verify.ts). On Solana the DEXes keep
// full lists of theirs with all numbers (solana-verzeichnis.ts).
// Writes pools.json (the app reads it) and zustand.json (what the next run need not ask again).
//   NODE_USE_ENV_PROXY=1 node --max-old-space-size=6000 --import tsx scripts/pool-verzeichnis.ts <out folder> [folder of the last run]
// With DETAILS=1 also herkunft.json: which source named which pool, and why one is not listed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isNoAnswer } from '../src/chain.ts';
import { CHAINS } from '../src/chains.ts';
import { currencyAt } from '../src/currencies.ts';
import { CURRENCY_TOKENS } from '../src/currency-data.ts';
import { type DexId, keyedByTickSpacing, onePoolPerPair } from '../src/dexes.ts';
import { fundAddresses, trustedToken } from '../src/fund-tokens.ts';
import { type LearnedToken, learnTokens, learnedTokens } from '../src/learned-tokens.ts';
import { DIRECTORY_OLD_MS, type DirectoryPool, type OtherPool, type PoolDirectory, type SolanaDirectoryPool, packDirectory, readDirectory } from '../src/pool-directory.ts';
import { GECKO_POOLS, PoolPurse, factoryPools, geckoPoolsPath, everyToken, partnersOn, readGeckoPools, v4Numbers } from '../src/pool-factories.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS, GECKO_API } from '../src/pool-sources.ts';
import { KNOWN_POOL_USD, LEAST_POOL_USD, type PoolNumbers, listedPool, pricedAs, screenedPool, withHeld } from '../src/pool-numbers.ts';
import { type KeptVerdict, PoolVerifier, guessV4Key, keptVerdict, verdictCounts } from '../src/pool-verify.ts';
import type { FinderPool } from '../src/pools.ts';
import { knownWeth } from '../src/prices.ts';
import { RWA_SOLANA, RWA_TOKENS, type RwaSolanaPool } from '../src/rwa.ts';
import { solanaStocks } from '../src/stock-tokens.ts';
import { type PoolKey, keysForPair, poolIdOf } from '../src/uniswap-v4.ts';
import { finderList, providerOf as nodeOf, usdOf } from './finder-list.ts';
import { type Node, namesOf } from './herausgeber.ts';
import { newOnSolana, newTokensOn, readSources } from './neue-token.ts';
import { type PastNode, keyFromPast, pastNodesOf } from './pool-keys.ts';
import { Tally, amountsIn, countedNumbers, demandsOf, isAlive, largeEnough, rateIn, unfitBecause } from './pool-scan/auswahl.ts';
import { type Coin, type ScannedPool, coinsOn, depthsV4, knownWorth, marketPrices, scanPools } from './pool-scan/lesen.ts';
import { type Reach, poolsFromLogs, widestSpan } from './pool-logs.ts';
import { type KeptAccount, solanaDirectory } from './solana-verzeichnis.ts';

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
  /** Address of the pool of an entry that names none ("chain|dex|tokens|key"); '' where there is none. */
  located: Record<string, string>;
  /** The volume of up to 7 days before, one a day: [time, dollars]. */
  days: Record<string, [number, number][]>;
  /** The funds' pools on Solana without numbers (for apps up to 2.3.2), when that chain was read last, and what was read of accounts there. */
  solana?: RwaSolanaPool[];
  solanaAt?: number;
  accounts?: Record<string, KeptAccount>;
  /** The blocks of each chain that were searched for new pools (pool-logs.ts). */
  reach?: Record<string, Reach>;
  /** The pools those logs named: their tokens, and how often in a row and when last they held next to nothing. */
  logged?: Record<string, { tokens: [string, string]; small?: [number, number]; spacing?: number }>;
  /** The tokens of the issuers with a pool that some list of the app did not have: kept, as an older app may not have them. */
  tokens?: LearnedToken[];
  /** Who made a token, by "chain:address" (neue-token.ts). */
  makers?: Record<string, string>;
}
const read = <T>(file: string): T | undefined => {
  try {
    return last && existsSync(`${last}/${file}`) ? (JSON.parse(readFileSync(`${last}/${file}`, 'utf8')) as T) : undefined;
  } catch {
    return undefined;
  }
};
const before = read<State>('zustand.json');
const state: State = { at: started, checked: before?.checked ?? {}, located: before?.located ?? {}, days: before?.days ?? {}, solana: before?.solana, solanaAt: before?.solanaAt, accounts: before?.accounts ?? {}, reach: before?.reach ?? {}, logged: before?.logged ?? {}, tokens: before?.tokens ?? [], makers: before?.makers ?? {} };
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

type Source = 'Listen der DEXe' | 'DexScreener' | 'Factorys' | 'Logs' | 'GeckoTerminal' | 'Quellen der App' | 'letztes Verzeichnis';
interface Found {
  chainId: string;
  address: string;
  /** A pool of a tokenized fund, stock or metal, or of a coin of another currency than the dollar. */
  fund: boolean;
  tokens?: [string, string];
  numbers?: PoolNumbers;
  /** What the chain says lies in it, in whole tokens, by address. */
  held?: Map<string, number>;
  /** … and its price there (Uniswap V4): so many of the second token for one of the first. */
  rate?: number;
  /** They are those of the last run: nobody answered this time. */
  stayed?: boolean;
  /** Who names it. */
  by: Set<Source>;
}
const found = new Map<string, Found>();
const lower = (value: unknown) => String(value ?? '').toLowerCase();
const number = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const add = (by: Source, entry: Omit<Found, 'by'>) => {
  const key = `${entry.chainId}:${entry.address}`;
  const known = found.get(key);
  if (!known) found.set(key, { ...entry, by: new Set([by]) });
  else {
    known.by.add(by);
    known.fund ||= entry.fund;
    known.held ??= entry.held;
    known.rate ??= entry.rate;
    known.tokens ??= entry.tokens;
    // DexScreener's numbers count (GeckoTerminal misses trades), where it has any
    if (entry.numbers && (!known.numbers || (known.numbers.gecko && !entry.numbers.gecko))) known.numbers = entry.numbers;
  }
};
/** A pair of DexScreener's answers. */
function screened(by: Source, chainId: string, pair: unknown): void {
  const pool = screenedPool(chainId, pair);
  if (pool) add(by, { chainId, fund: isFund(chainId, pool.tokens), ...pool });
}

// the tokens of the issuers that got their first pool since the lists of the app were made: they count as the others
learnTokens(state.tokens!);
let funds = fundAddresses();
const isFund = (chainId: string, tokens: readonly string[]) => tokens.some((token) => funds.has(`${chainId}:${token}`) || currencyAt(chainId, token) !== undefined);
const currencies = Object.values(CURRENCY_TOKENS).flatMap((chains) => Object.entries(chains).flatMap(([chainId, tokens]) => (chainId === RWA_SOLANA ? [] : tokens.map((address) => ({ chainId, address })))));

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
const fresh: LearnedToken[] = [];
async function askChain(chainId: string, name: string): Promise<void> {
  try {
    const provider = node(chainId);
    const coins = await coinsOn(chainId, provider, usdOf, await marketPrices(chainId, everyToken(chainId), (url) => screener.json(url)));
    const lines: string[] = [];
    const { pools } = await scanPools({ chainId, provider, coins, leastUsd: KNOWN_POOL_USD, keep: (pool) => knownWorth(pool, coins) >= KNOWN_POOL_USD, say: (text) => void lines.push(text) });
    say(`Listen der DEXe, ${name}: ${pools.length} Pools mit mindestens ${KNOWN_POOL_USD} $ in bekannten Token; ${coins.size} Token, ${[...coins.values()].filter(({ usd }) => usd).length} mit Kurs; ${lines.join('; ')}`);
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
    const names = (list: readonly { symbol: string }[]) => list.slice(0, 40).map(({ symbol }) => symbol).join(', ');
    if (strangers.size) say(`Token, ${name}: ${strangers.size} unbekannte, davon ${tokens.length} eines Herausgebers${tokens.length ? ` (${names(tokens)})` : ''}${open.length ? `, ${open.length} mit seinem Bauplan, für die niemand bürgt (${open.slice(0, 20).map(({ issuer, symbol, address }) => `${issuer} ${symbol} ${address}`).join(', ')})` : ''}${mute + own.mute ? `, ${mute + own.mute} Fragen ohne Antwort` : ''}`);
  } catch (error) {
    say(`Listen der DEXe, ${name}: nicht gelesen, ${(error as Error).message.slice(0, 200)}`);
  }
}

// 2. meanwhile every pool DexScreener knows of each fund, stock, metal and currency; it names 30 at most
const cut: { chainId: string; address: string }[] = [];
async function askScreener(tokens: readonly { chainId: string; address: string }[]): Promise<void> {
  const askable = tokens.filter((token) => DEXSCREENER_CHAINS[token.chainId]);
  let silent = 0;
  await each(askable, 8, async (token) => {
    try {
      const pairs = (await screener.json(`${DEXSCREENER_API}/token-pairs/v1/${DEXSCREENER_CHAINS[token.chainId]}/${token.address}`)) as unknown[];
      if (!Array.isArray(pairs)) return;
      for (const pair of pairs) screened('DexScreener', token.chainId, pair);
      if (pairs.length >= 30) cut.push(token);
    } catch {
      silent++;
    }
  });
  say(`DexScreener: ${askable.length} Token gefragt, ${silent} ohne Antwort, ${screener.refused}-mal gebremst, ${found.size} Pools, ${cut.length} Listen abgeschnitten`);
  if (silent > askable.length / 4 && askable.length > 100) throw new Error('DexScreener antwortet kaum: Das alte Verzeichnis bleibt.');
}
await Promise.all([
  askScreener([...funds.values(), ...currencies]),
  newOnSolana((url) => screener.json(url), LEAST_POOL_USD).then(
    (tokens) => {
      fresh.push(...tokens);
      say(`Token, Solana: ${tokens.length} bei Jupiter geprüfte, die den Listen fehlen (${tokens.map(({ symbol }) => symbol).join(', ')})`);
    },
    (error: Error) => say(`Token, Solana: ${error.message.slice(0, 160)}`),
  ),
  ...CHAINS.map(({ id, name }) => askChain(id, name)),
]);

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
const solanaRead = solanaDirectory({ get: (url) => dexes.json(url), screener: (url) => screener.json(url), jupiter: (url) => jupiter.json(url), mints, listed: listedMints, kept: state.accounts!, now: started, say }).catch(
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
    if (!largeEnough(chainId, pool, coins, listed)) {
      const usd = knownWorth(pool, coins);
      if (strange && usd >= LEAST_POOL_USD) small.push({ chainId, usd });
      continue;
    }
    const decimalsOf = (token: string) => coins.get(token)?.decimals ?? said.get(token)?.decimals;
    const [held, rate] = [amountsIn(pool, decimalsOf), rateIn(pool.slot0, [decimalsOf(tokens[0]), decimalsOf(tokens[1])])];
    // (of a Uniswap V4 pool only the known side is counted so far)
    add('Listen der DEXe', { chainId, address: pool.address, fund: isFund(chainId, tokens), tokens, ...(held && !(strange && pool.dex === 'uniswap-v4') ? { held } : {}), ...(rate ? { rate } : {}) });
    if (strange) others++;
    else own++;
  }
  say(`${CHAINS.find(({ id }) => id === chainId)!.name}: ${own} Pools aus bekannten Token, ${others} mit einem unbekannten`);
}

// 3. the pools of the cut lists the factories know: among these tokens, and with the coins most pools are made of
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
const partners = new Map<string, Map<string, number>>();
for (const { chainId, tokens } of found.values()) {
  const own = partners.get(chainId) ?? partners.set(chainId, new Map()).get(chainId)!;
  for (const token of (tokens ?? []).map((side) => pricedAs(chainId, side))) if (trustedToken(chainId, token)) own.set(token, (own.get(token) ?? 0) + 1);
}
/** The pools the factories name that no source did; pairs a busy node did not answer for are asked for again later. */
async function askFactories(what: string, asks: readonly (readonly [chainId: string, tokens: readonly string[], partners: readonly string[]])[]): Promise<void> {
  let more = 0;
  const mute: string[] = [];
  await each(asks, 6, async ([chainId, tokens, others]) => {
    const { pools, silent: pairs } = await factoryPools(verifier, chainId, tokens, others, 40, [5_000, 20_000, 45_000]);
    if (pairs) mute.push(`${chainId}: ${pairs}`);
    for (const [address, pair] of pools) {
      if (found.has(`${chainId}:${address}`)) continue;
      more++;
      add('Factorys', { chainId, address, fund: isFund(chainId, pair), tokens: pair });
    }
  });
  say(`Factorys, ${what}: ${more} weitere Pools${mute.length ? `; Paare ohne Antwort je Chain: ${mute.join(', ')}` : ''}`);
}
await askFactories(
  'abgeschnittene Listen',
  [...new Set(cut.map((token) => token.chainId))].map((chainId) => {
    const hubs = [...partners.get(chainId)!].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([token]) => token);
    const own = cut.filter((token) => token.chainId === chainId).map((token) => token.address);
    return [chainId, own, [...new Set([...hubs, ...own])]] as const;
  }),
);

// … and of every other token with the coins of its chain: DexScreener leaves out a pool in which nobody traded for a day
// or two, however much lies in it, and does not know X Layer (27.12.2026: 90 pools, wTSLAx/USDC there with 1.5 million $)
const byFund = new Map<string, string[]>();
for (const { chainId, address } of funds.values()) byFund.set(chainId, [...(byFund.get(chainId) ?? []), address]);
await askFactories(
  'alle Token',
  [...byFund].map(([chainId, tokens]) => {
    const seen = [...(partners.get(chainId) ?? [])].filter(([token]) => !funds.has(`${chainId}:${token}`)).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([token]) => token);
    // (without Uniswap V4 the factories know every pool there is, so all pairs are asked for: the node of HyperEVM lets two to
    // five searches of its logs through a minute, of 1,000 blocks each, and never got to the end of them)
    return [chainId, tokens, verifier.v4On(chainId) ? partnersOn(chainId, seen) : everyToken(chainId)] as const;
  }),
);

// 4. the logs of the chains name every pool ever made of these tokens (with another token the app knows: thousands of
// meme coins are paired with a stock, of which DexScreener names the largest). The first runs read the past piece by
// piece, the later ones what is new
/** How many blocks a node lets one search. */
const spans = new Map<string, number>();
const fromLogs: string[] = [];
async function searchLogs(): Promise<void> {
  const LOG_CALLS_MS = 4 * 60_000;
  const searched: string[] = [];
  const chains = [...new Set([...funds.values()].map((token) => token.chainId))];
  const paired = chains.filter((chainId) => !verifier.v4On(chainId));
  for (const chainId of paired) delete state.reach![chainId];
  await each(chains.filter((chainId) => !paired.includes(chainId)), 6, async (chainId) => {
    const tokens = [...funds.values()].filter((token) => token.chainId === chainId).map((token) => token.address);
    try {
      const provider = node(chainId);
      const manager = await managerOn(chainId);
      const factories = [...(await verifier.factoriesOn(chainId)).keys()];
      const span = await widestSpan(provider, manager);
      spans.set(chainId, span);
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
      if (behind) say(`Logs auf ${chainId}: ${behind} neue Blöcke noch nicht gelesen${problem ? `: ${problem.slice(0, 160)}` : ''}`);
    } catch (error) {
      say(`Logs auf ${chainId}: nicht gelesen, ${(error as Error).message.slice(0, 200)}`);
    }
  });
  // an empty one is asked for after 1, 2, 4 … days again
  for (const [key, { tokens, small: [times, at] = [0, 0] }] of Object.entries(state.logged!)) {
    if (found.has(key) || started - at < (times ? Math.min(30, 2 ** (times - 1)) * DAY - HOUR : 0)) continue;
    const [chainId, address] = key.split(':') as [string, string];
    add('Logs', { chainId, address, fund: isFund(chainId, tokens), tokens });
    fromLogs.push(key);
  }
  say(`Logs der Chains: ${fromLogs.length} weitere Pools; ${searched.join(', ')}${paired.length ? `; ohne Logs, weil die Factorys nach jedem Paar gefragt sind: ${paired.join(', ')}` : ''}`);
}

// 5. GeckoTerminal's pools of the tokens DexScreener cuts off, and of X Layer, which it does not know: a few minutes at most
async function askGecko(): Promise<void> {
  const GECKO: Record<string, string> = { '1': 'eth', '10': 'optimism', '56': 'bsc', '137': 'polygon_pos', '8453': 'base', '42161': 'arbitrum', '43114': 'avax', '4663': 'robinhood', '999': 'hyperevm', '130': 'unichain', '57073': 'ink', '196': 'x-layer', '5000': 'mantle', '5042': 'arc' };
  const geckoUntil = Date.now() + 6 * 60_000;
  let [geckoNew, geckoPages] = [0, 0];
  const geckoTokens = [...[...funds.values()].filter((token) => token.chainId === '196'), ...cut];
  for (const page of [1, 2, 3, 4]) {
    for (const token of geckoTokens) {
      if (Date.now() > geckoUntil) break;
      try {
        const raw = await gecko.json(`${GECKO_API}/networks/${GECKO[token.chainId]}/tokens/${token.address}/pools?page=${page}`);
        geckoPages++;
        const numbers = readGeckoPools(token.chainId, raw);
        for (const pool of (raw?.data ?? []) as any[]) {
          const tokens = [pool.relationships?.base_token?.data?.id, pool.relationships?.quote_token?.data?.id].map((id) => lower(String(id ?? '').split('_').pop())) as [string, string];
          const [chainId, address, tvlUsd] = [token.chainId, lower(pool.attributes?.address), number(pool.attributes?.reserve_in_usd)];
          if (!address || tvlUsd < LEAST_POOL_USD || !tokens[0] || !tokens[1]) continue;
          if (!found.has(`${chainId}:${address}`)) geckoNew++;
          const own = numbers.get(address);
          add('GeckoTerminal', {
            chainId,
            address,
            fund: isFund(chainId, tokens),
            tokens,
            // DexScreener's numbers are asked for below where it knows the chain
            ...(DEXSCREENER_CHAINS[chainId] || !own ? {} : { numbers: own }),
          });
        }
      } catch {
        // the next run asks again
      }
    }
  }
  say(`GeckoTerminal: ${geckoPages} Seiten, ${geckoNew} weitere Pools`);
}

// (the chains answer beside the other services; the finder's list asks GeckoTerminal too, so that waits for it)
const [list] = await Promise.all([
  finderList().then(async (read) => {
    await askGecko();
    return read;
  }),
  searchLogs(),
]);

// 6. the finder's usual list; most of its entries name no address, the chain does
const usual = list.pools.filter((pool) => pool.chainId && pool.bot && pool.tokens?.length === 2 && !(pool.gauge && pool.sources?.[0] === 'chain'));
say(`Liste der App: ${list.pools.length} Pools, davon ${usual.length} zum Nachlesen; ${list.sources.map((source) => `${source.source} ${source.count ?? source.error}`).join(', ')}`);
const locateKey = (pool: FinderPool) => `${pool.chainId}|${pool.bot}|${pool.tokens!.map(lower).sort().join('|')}|${keyedByTickSpacing(pool.bot) ? pool.tickSpacing : onePoolPerPair(pool.bot) ? (pool.feePool ? 1 : 0) : pool.fee}`;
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
await each(usual, 60, async (pool) => {
  let address = pool.address?.toLowerCase();
  if (!address) {
    const key = locateKey(pool);
    address = state.located[key];
    if (address === undefined) {
      const read = await locate(pool).catch(() => undefined);
      if (read !== undefined) {
        state.located[key] = address = read;
        if (read) located++;
      }
    }
  }
  const tokens = pool.tokens!.map(lower) as [string, string];
  if (address) add('Quellen der App', { chainId: pool.chainId!, address, fund: isFund(pool.chainId!, tokens), tokens });
});
say(`${located} Adressen auf der Chain gefunden`);
// pools an earlier run found stay asked for: a source can leave one out for a day
for (const pool of earlier?.pools ?? []) add('letztes Verzeichnis', { chainId: pool.chainId, address: pool.address, fund: isFund(pool.chainId, pool.tokens), tokens: pool.tokens });

// 7. DexScreener's numbers of the pools without any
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
      entry.numbers ??= pool.numbers;
      entry.tokens ??= pool.tokens;
    }
  } catch {
    for (const address of part) unanswered.add(`${chainId}:${address}`);
  }
});
say(`Zahlen: ${calls.length} Abfragen, ${[...bare.values()].flat().length - unanswered.size} Pools gefragt, ${[...bare].reduce((sum, [chainId, list]) => sum + list.filter((address) => found.get(`${chainId}:${address}`)!.numbers).length, 0)} mit Zahlen${unanswered.size ? `, ${unanswered.size} ohne Antwort` : ''}`);

// 8. what lies in them says the chain: DexScreener's money is wrong for some (withHeld), and a pool in which nobody trades
// it forgets after a day or two. What was traded in those, and on X Layer, says GeckoTerminal
/** What a pool needs to be listed, if one of its tokens is unknown (scripts/pool-scan/auswahl.ts). */
const wantedOf = ({ chainId, tokens }: Found) => (tokens ? demandsOf(chainId, tokens, listed) : undefined);
/** A token nobody lists, and by DexScreener too little money or trading: nothing more is asked about it. */
const isIdle = (entry: Found): boolean => {
  const [wanted, { numbers }] = [wantedOf(entry), entry];
  if (!wanted?.volumeUsd1d || unanswered.has(`${entry.chainId}:${entry.address}`)) return false;
  if (!numbers) return DEXSCREENER_CHAINS[entry.chainId] !== undefined;
  // (of the two only its count of the money is ever wrong)
  const most = numbers.volumeUsd1d >= wanted.volumeUsd1d ? Infinity : numbers.tvlUsd;
  return !isAlive({ ...numbers, tvlUsd: most, knownUsd: most }, wanted, started);
};
{
  const before = new Map(earlier?.pools.map((pool) => [`${pool.chainId}:${pool.address}`, pool]));
  const symbolOf = (chainId: string) => (token: string) => scans.get(chainId)?.said.get(token)?.symbol;
  const priceOf = (chainId: string) => (token: string) => scans.get(chainId)?.coins.get(token)?.usd;
  // pools of Uniswap V4 with an unknown token: how much of that lies in them (the ticks are gone through once more)
  await Promise.all(
    [...scans].map(async ([chainId, { pools, coins, said }]) => {
      const open = pools.flatMap((pool) => {
        const entry = pool.dex === 'uniswap-v4' ? found.get(`${chainId}:${pool.address}`) : undefined;
        return entry && !entry.held && !isIdle(entry) ? [{ pool, entry }] : [];
      });
      if (!open.length || !verifier.v4On(chainId)) return;
      const held = await depthsV4(node(chainId), await managerOn(chainId), open.map(({ pool }) => ({ address: pool.address, spacing: pool.spacing!, sides: [true, true] as const }))).catch(() => new Map<string, [bigint, bigint]>());
      for (const { pool, entry } of open) entry.held = amountsIn({ tokens: pool.tokens, held: held.get(pool.address) ?? undefined }, (token) => coins.get(token)?.decimals ?? said.get(token)?.decimals);
    }),
  );
  let [money, corrected] = [0, 0];
  const mute: string[] = [];
  const purses = new Map<string, PoolPurse>();
  const purseOn = (chainId: string) => purses.get(chainId) ?? purses.set(chainId, new PoolPurse(node(chainId), chainId, (token) => usdOf(chainId, token))).get(chainId)!;
  const wanted: Found[] = [];
  const ofChain = new Map<string, Found[]>();
  for (const [key, entry] of found) {
    if (!entry.tokens || isIdle(entry)) continue;
    if (entry.held) {
      if (entry.numbers) {
        const real = withHeld(entry.chainId, entry.numbers, entry.held);
        if (real !== entry.numbers) corrected++;
        entry.numbers = real;
        continue;
      }
      entry.numbers = countedNumbers(entry.chainId, entry.held, priceOf(entry.chainId), symbolOf(entry.chainId), entry.rate);
      if (entry.numbers) {
        money++;
        wanted.push(entry);
        continue;
      }
    }
    // (of those without numbers the ones of a fund, the ones a list on the chain names and those of the last directory)
    if (entry.numbers ? entry.address.length === 42 : entry.fund || entry.by.has('Listen der DEXe') || before.has(key)) ofChain.set(entry.chainId, [...(ofChain.get(entry.chainId) ?? []), entry]);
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
        if (entry.numbers) {
          const held = withHeld(chainId, entry.numbers, await purse.amounts(entry.address, [a, b]));
          if (held !== entry.numbers) corrected++;
          entry.numbers = held;
          return;
        }
        entry.numbers = await purse.look(entry.address, funds.has(`${chainId}:${a}`) ? [a, b] : [b, a]);
        if ((entry.numbers?.tvlUsd ?? 0) < LEAST_POOL_USD) return;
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
  // where DexScreener is blind first, then the largest: what is left when the time is up counts as not traded (it knows
  // no pool of X Layer, and none of Uniswap V4 on Arbitrum, Polygon and OP Mainnet: 90 million $ a day on 31.12.2026)
  const kindOf = ({ chainId, address }: Found) => `${chainId} ${address.length}`;
  const seen = new Set([...found.values()].filter(({ numbers }) => numbers && !numbers.gecko).map(kindOf));
  const worth = (entry: Found) => (seen.has(kindOf(entry)) ? 0 : 1e15) + (entry.numbers?.tvlUsd ?? 1e12);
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
      if (entry.numbers || read.has(entry.address) || entry.address.length !== 66) return;
      const at = `${chainId}:${entry.address}`;
      const noted = state.logged![at];
      entry.numbers = await v4Numbers(verifier, purseOn(chainId), chainId, entry.address, entry.tokens!, state.checked[at]?.pool?.tickSpacing ?? noted?.spacing, async () => {
        const spacing = (await keyFromLog(chainId, entry.address, entry.tokens))?.tickSpacing;
        if (!spacing) keyless++;
        else if (noted) noted.spacing = spacing;
        return spacing;
      }).catch(() => void mute.add(entry));
      if (entry.numbers) counted++;
    });
    for (const entry of part) {
      const numbers = read.get(entry.address);
      // (no answer is no empty pool: the chain said there is liquidity in it, so the last numbers stay)
      const last = entry.numbers || (answer && !mute.has(entry)) ? undefined : before.get(`${chainId}:${entry.address}`);
      if (last) {
        const { tokens, symbols, tvlUsd, volumeUsd1d, createdAt } = last;
        entry.numbers = { symbols: new Map([[tokens[0], symbols[0]], [tokens[1], symbols[1]]]), tvlUsd, knownUsd: tvlUsd, volumeUsd1d, gecko: true, ...(createdAt ? { createdAt } : {}) };
        entry.stayed = true;
        stayed++;
      }
      if (!numbers) continue;
      named++;
      // (the money is the chain's where that says it)
      entry.numbers = entry.numbers ? { ...entry.numbers, volumeUsd1d: numbers.volumeUsd1d, ...(numbers.createdAt ? { createdAt: numbers.createdAt } : {}) } : numbers;
    }
  });
  say(`GeckoTerminal: ${wanted.length} Pools, ${asked} Abfragen, ${silent} ohne Antwort, ${named} Pools dort bekannt, ${wanted.filter(({ numbers }) => numbers?.volumeUsd1d).length} davon gehandelt${unasked ? `, ${unasked} nicht mehr gefragt` : ''}; ${counted} Pools von Uniswap V4 einzeln nach ihren Ticks gezählt${keyless ? `, ${keyless} mit unbekanntem Tick-Abstand` : ''}${stayed ? `, ${stayed} mit den Zahlen vom letzten Mal` : ''}`);
}
for (const key of fromLogs) {
  const [entry, usd] = [state.logged![key]!, found.get(key)?.numbers?.tvlUsd ?? 0];
  if (usd >= LEAST_POOL_USD) delete entry.small;
  else entry.small = [(entry.small?.[0] ?? 0) + 1, started];
}

// ------------------------------------------------------------------ on the chain

/** What a token costs elsewhere: in its largest pool of two tokens the app knows (fairlyPriced). */
const market = new Map<string, { usd: number; tvlUsd: number }>();
for (const { chainId, tokens, numbers } of found.values()) {
  if (!numbers?.prices || !tokens?.every((token) => trustedToken(chainId, token))) continue;
  for (const [token, usd] of numbers.prices) {
    const key = `${chainId}:${pricedAs(chainId, token)}`;
    if (numbers.tvlUsd > (market.get(key)?.tvlUsd ?? 0)) market.set(key, { usd, tvlUsd: numbers.tvlUsd });
  }
}
const tally = new Tally();
const rich = [...found.entries()].filter(([, entry]) => (entry.numbers?.tvlUsd ?? 0) >= LEAST_POOL_USD);
/** Why a pool with money does not even get to the chain, by its key (`DETAILS`). */
const unfit = new Map<string, string>();
const judged = { listed, market: (chainId: string, token: string) => market.get(`${chainId}:${token}`)?.usd, now: started };
const large = rich.filter(([key, entry]) => {
  const reason = unfitBecause({ ...entry, numbers: entry.numbers! }, judged);
  if (reason) {
    tally.out(entry.chainId, reason, entry.numbers!.tvlUsd);
    unfit.set(key, reason);
  }
  return !reason;
});
for (const { chainId, usd } of small) tally.out(chainId, 'unbekannter Token', usd);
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
  const { chainId, address, fund, tokens, numbers } = entry;
  const { pool, refused = 'stumm' } = state.checked[key] ?? { refused: 'stumm' as const };
  const usd = numbers!.tvlUsd;
  if (!pool) {
    if (FOREIGN.has(refused)) {
      if (fund) foreign.out(chainId, refused, usd);
    } else tally.out(chainId, refused, usd);
    if (!fund) continue;
    const symbols = tokens?.map((token) => numbers!.symbols.get(token) ?? '');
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

// Solana
let onSolana: SolanaDirectoryPool[] = [];
const solana = await solanaRead;
if (solana) {
  onSolana = solana.pools.map((pool) => (pool.weekUsd !== undefined ? pool : { ...pool, ...weekOf(`${RWA_SOLANA}:${pool.address}`, pool.volumeUsd1d) }));
  others.push(...solana.others);
  state.solana = solana.pools.filter(({ address }) => solana.funds.has(address)).map(({ address, dex, fee, binStep, tokens, transferBps }) => ({ address, dex, fee, ...(binStep !== undefined ? { binStep } : {}), tokens, ...(transferBps ? { transferBps } : {}) }));
  state.solanaAt = started;
  for (const _ of onSolana) tally.listed(RWA_SOLANA);
  for (const { address, reason, tvlUsd } of solana.out) {
    tally.out(RWA_SOLANA, reason, tvlUsd);
    unfit.set(`${RWA_SOLANA}:${address}`, reason);
  }
  say(`Solana: ${onSolana.length} Pools, ${solana.funds.size} davon mit einem Fonds, einer Aktie, einem Metall oder einer Währung`);
} else if (earlier && started - (state.solanaAt ?? 0) < DIRECTORY_OLD_MS) {
  onSolana = earlier.onSolana;
  others.push(...earlier.others.filter(({ chainId }) => chainId === RWA_SOLANA));
  for (const _ of onSolana) tally.listed(RWA_SOLANA);
  say(`Solana: ${onSolana.length} Pools vom letzten Mal`);
}
{
  const there = new Set([...found.keys(), ...onSolana.map(({ address }) => `${RWA_SOLANA}:${address}`)]);
  for (const key of Object.keys(state.days)) if (!there.has(key) && !(key.startsWith(`${RWA_SOLANA}:`) && !solana)) delete state.days[key];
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
const counts = tally.ids().map((chainId) => {
  const { listed, out } = tally.chain(chainId);
  return { chainId, listed, out: out.map(({ reason, count, usd }) => ({ reason, count, tvlUsd: usd })) };
});
const packed = packDirectory({ at: now, pools, others, onSolana, solana: state.solana ?? [], tokens: state.tokens, counts });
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
const inIt = new Set(pools.map(({ chainId, address }) => `${chainId}:${address}`));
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
if (process.env.DETAILS) writeFileSync(`${out}/herkunft.json`, JSON.stringify([...found].filter(([, { numbers }]) => (numbers?.tvlUsd ?? 0) >= LEAST_POOL_USD).map(([key, { by, tokens, numbers, fund }]) => ({ key, by: [...by], in: inIt.has(key), fund, tokens, tvl: Math.round(numbers!.tvlUsd), known: Math.round(numbers!.knownUsd), vol: Math.round(numbers!.volumeUsd1d), created: numbers!.createdAt, why: unfit.get(key) ?? state.checked[key]?.refused }))));
process.exit(0);
