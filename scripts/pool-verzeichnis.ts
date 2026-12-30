// Makes the app's directory of pools (src/pool-directory.ts), every few hours in a GitHub Action
// (.github/workflows/pool-verzeichnis.yml): every pool with money of a token the app knows from the lists the DEXes
// keep on their chains (pool-scan/lesen.ts). What such a list does not have (a pool nobody used the DEX's own position
// manager for) comes from DexScreener, the factories of the DEXes, the logs and GeckoTerminal, and from the finder's usual
// sources. DexScreener says what was traded. Each pool is checked on its chain once (src/pool-verify.ts).
// Writes pools.json (the app reads it) and zustand.json (what the next run need not ask again).
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/pool-verzeichnis.ts <out folder> [folder of the last run]      (10 to 20 min)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isNoAnswer } from '../src/chain.ts';
import { CHAINS } from '../src/chains.ts';
import { type DexId, keyedByTickSpacing, onePoolPerPair } from '../src/dexes.ts';
import { fundAddresses, trustedToken } from '../src/fund-tokens.ts';
import { type LearnedToken, learnTokens, learnedTokens } from '../src/learned-tokens.ts';
import { type DirectoryPool, type OtherPool, type PoolDirectory, packDirectory, readDirectory } from '../src/pool-directory.ts';
import { GECKO_POOLS, PoolPurse, factoryPools, geckoPoolsPath, everyToken, partnersOn, readGeckoPools, v4Numbers } from '../src/pool-factories.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS, GECKO_API } from '../src/pool-sources.ts';
import { KNOWN_POOL_USD, LEAST_POOL_USD, type PoolNumbers, fairlyPriced, listedPool, screenedPool, withHeld } from '../src/pool-numbers.ts';
import { type KeptVerdict, PoolVerifier, guessV4Key, keptVerdict, verdictCounts } from '../src/pool-verify.ts';
import type { FinderPool } from '../src/pools.ts';
import { knownWeth } from '../src/prices.ts';
import { RWA_SOLANA, RWA_TOKENS } from '../src/rwa.ts';
import { SOLANA_STOCKS } from '../src/solana-list-data.ts';
import { type PoolKey, keysForPair, poolIdOf } from '../src/uniswap-v4.ts';
import { finderList, providerOf as nodeOf, usdOf } from './finder-list.ts';
import { newTokens } from './neue-token.ts';
import { bestPools } from '../src/screener.ts';
import { type PastNode, keyFromPast, pastNodesOf } from './pool-keys.ts';
import { type ScannedPool, coinsOn, knownWorth, scanPools } from './pool-scan/lesen.ts';
import { type Reach, poolsFromLogs, widestSpan } from './pool-logs.ts';
import { SOLANA_PARTNERS, type SolanaCatalogPool, solanaPools } from './solana-pools.ts';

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
  solana?: SolanaCatalogPool[];
  /** The blocks of each chain that were searched for new pools (pool-logs.ts). */
  reach?: Record<string, Reach>;
  /** The pools those logs named: their tokens, and how often in a row and when last they held next to nothing. */
  logged?: Record<string, { tokens: [string, string]; small?: [number, number]; spacing?: number }>;
  /** The tokens of the issuers with a pool that some list of the app did not have: kept, as an older app may not have them. */
  tokens?: LearnedToken[];
  /** How often the directory was made. */
  runs?: number;
}
const read = <T>(file: string): T | undefined => {
  try {
    return last && existsSync(`${last}/${file}`) ? (JSON.parse(readFileSync(`${last}/${file}`, 'utf8')) as T) : undefined;
  } catch {
    return undefined;
  }
};
const before = read<State>('zustand.json');
const state: State = { at: started, checked: before?.checked ?? {}, located: before?.located ?? {}, days: before?.days ?? {}, solana: before?.solana, reach: before?.reach ?? {}, logged: before?.logged ?? {}, tokens: before?.tokens ?? [], runs: (before?.runs ?? 0) + 1 };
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

interface Found {
  chainId: string;
  address: string;
  /** A pool of a tokenized fund, stock or metal (else one of the finder's usual sources). */
  fund: boolean;
  tokens?: [string, string];
  numbers?: PoolNumbers;
  /** They are those of the last run: nobody answered this time. */
  stayed?: boolean;
  /** From the DEX's own list on the chain, with that much money in it. */
  scanned?: boolean;
  /** Only that list names it, and one of its tokens is in no list of the app: it has to be large and traded (STRANGE). */
  strange?: boolean;
}
const found = new Map<string, Found>();
const lower = (value: unknown) => String(value ?? '').toLowerCase();
const number = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const add = (entry: Found) => {
  const key = `${entry.chainId}:${entry.address}`;
  const known = found.get(key);
  if (!known) found.set(key, entry);
  else {
    known.fund ||= entry.fund;
    known.scanned ||= entry.scanned;
    // (named by another source too: that source's rules count)
    known.strange &&= entry.strange;
    known.tokens ??= entry.tokens;
    // DexScreener's numbers count (GeckoTerminal misses trades), where it has any
    if (entry.numbers && (!known.numbers || (known.numbers.gecko && !entry.numbers.gecko))) known.numbers = entry.numbers;
  }
};

// 0. the tokens that got their first pool since the lists of the app were made: from here on they count as the others
learnTokens(state.tokens!);
const fresh = await newTokens({ screener: (url) => screener.json(url), gecko: (url) => gecko.json(url), node, each, say }, state.runs!).catch((error: Error) => {
  say(`Neue Token: ${error.message.slice(0, 160)}`);
  return [];
});
learnTokens([...new Map([...state.tokens!, ...fresh].map((token) => [`${token.chainId}:${token.address}`, token])).values()]);

const funds = fundAddresses();

/** A pair of DexScreener's answers. */
function screened(chainId: string, pair: unknown, fund: boolean): void {
  const pool = screenedPool(chainId, pair);
  if (pool) add({ chainId, fund, ...pool });
}

// 1. the chains themselves: the position manager of every DEX has a list of all pools anybody ever used it for, and the
// chain says what lies in each (30.12.2026: 1,326 pools of tokens the app knows were missing here, among them USDG/USDC on
// X Layer with 3 million $, and those of Uniswap V4 on Polygon, Arbitrum, OP Mainnet and Avalanche altogether)
/**
 * A pool with a token nobody vouches for: so much of the known one in it (Uniswap V4: at most, from its liquidity), and in
 * all, a day's trading and days since it was made. (Of 33,000 such pools on 12 chains 185 were that large on 30.12.2026,
 * none of Uniswap V4 with less than 4,000 $ on a side.)
 */
const STRANGE = { knownUsd: 2_500, v4Usd: 8_000, tvlUsd: 10_000, volumeUsd1d: 1_000, days: 3 };
/** The pools with a token in no list of the app: DexScreener is asked whether anybody trades in them. */
const strange = new Map<string, Map<string, ScannedPool>>();
/** What DexScreener says the tokens of a chain cost, 30 a call. */
async function marketOf(chainId: string, tokens: readonly string[]): Promise<Map<string, number>> {
  const prices = new Map<string, number>();
  if (!DEXSCREENER_CHAINS[chainId]) return prices;
  await each(Array.from({ length: Math.ceil(tokens.length / 30) }, (_, turn) => tokens.slice(turn * 30, turn * 30 + 30)), 4, async (part) => {
    const raw = await screener.json(`${DEXSCREENER_API}/tokens/v1/${DEXSCREENER_CHAINS[chainId]}/${part.join(',')}`).catch(() => undefined);
    for (const [token, side] of bestPools(raw, chainId, part).best) if (side.priceUsd && side.liquidityUsd >= LEAST_POOL_USD) prices.set(token.toLowerCase(), side.priceUsd);
  });
  return prices;
}
/** The tokens of a scanned pool as the other sources name them: the wrapped coin for the chain's own. */
const wrappedTokens = (chainId: string, tokens: readonly [string, string]) => tokens.map((token) => (/^0x0{40}$/.test(token) ? (knownWeth(chainId)?.toLowerCase() ?? token) : token)) as [string, string];
async function askChain(chainId: string, name: string): Promise<void> {
  try {
    const coins = await coinsOn(chainId, node(chainId), usdOf, await marketOf(chainId, everyToken(chainId)));
    const enough = (pool: ScannedPool): boolean => {
      const usd = knownWorth(pool, coins);
      // (what really lies at the price of a V4 pool step 8 asks)
      if (pool.tokens.every((token) => trustedToken(chainId, token))) return usd >= (pool.tokens.every((token) => coins.get(token)?.usd) ? LEAST_POOL_USD : KNOWN_POOL_USD);
      return usd >= (pool.held ? STRANGE.knownUsd : STRANGE.v4Usd);
    };
    const lines: string[] = [];
    const { pools } = await scanPools({ chainId, provider: node(chainId), coins, leastUsd: KNOWN_POOL_USD, keep: enough, say: (text) => void lines.push(text) });
    let own = 0;
    const others = new Map<string, ScannedPool>();
    for (const pool of pools) {
      if (!pool.tokens.every((token) => trustedToken(chainId, token))) {
        others.set(pool.address, pool);
        continue;
      }
      own++;
      const tokens = wrappedTokens(chainId, pool.tokens);
      add({ chainId, address: pool.address, fund: tokens.some((token) => funds.has(`${chainId}:${token}`)), tokens, scanned: true });
    }
    strange.set(chainId, others);
    say(`Listen der DEXe, ${name}: ${own} Pools aus bekannten Token, ${others.size} mit einem unbekannten; ${coins.size} Token, ${[...coins.values()].filter(({ usd }) => usd).length} mit Kurs; ${lines.join('; ')}`);
  } catch (error) {
    say(`Listen der DEXe, ${name}: nicht gelesen, ${(error as Error).message.slice(0, 200)}`);
  }
}
/** Of the pools with an unknown token those in which there is something going on. */
async function askStrange(): Promise<void> {
  let [asked, mute, taken] = [0, 0, 0];
  const jobs = [...strange].flatMap(([chainId, pools]) => {
    const addresses = [...pools.keys()].filter((address) => !found.has(`${chainId}:${address}`));
    asked += addresses.length;
    return Array.from({ length: Math.ceil(addresses.length / 30) }, (_, turn) => ({ chainId, part: addresses.slice(turn * 30, turn * 30 + 30) }));
  });
  await each(jobs, 6, async ({ chainId, part }) => {
    // (X Layer is unknown to DexScreener: what has enough of a known token goes on, GeckoTerminal says what was traded)
    if (!DEXSCREENER_CHAINS[chainId]) {
      for (const address of part) {
        const pool = strange.get(chainId)!.get(address)!;
        add({ chainId, address, fund: false, tokens: wrappedTokens(chainId, pool.tokens), strange: true });
      }
      return;
    }
    try {
      const raw = await screener.json(`${DEXSCREENER_API}/latest/dex/pairs/${DEXSCREENER_CHAINS[chainId]}/${part.join(',')}`);
      for (const pair of raw?.pairs ?? []) {
        const pool = screenedPool(chainId, pair);
        if (!pool || !isAlive(pool.numbers)) continue;
        taken++;
        add({ chainId, fund: false, ...pool, strange: true });
      }
    } catch {
      mute++;
    }
  });
  say(`Pools mit einem unbekannten Token: ${asked} gefragt, ${taken} mit Geld und Handel${mute ? `, ${mute} Abfragen ohne Antwort` : ''}`);
}
const isAlive = ({ tvlUsd, volumeUsd1d, createdAt }: PoolNumbers) => tvlUsd >= STRANGE.tvlUsd && volumeUsd1d >= STRANGE.volumeUsd1d && !(createdAt && started - createdAt < STRANGE.days * DAY);
await Promise.all(CHAINS.map(({ id, name }) => askChain(id, name)));

// 2. every pool DexScreener knows of each fund, stock and metal; it names 30 at most
const askable = [...funds.values()].filter((token) => DEXSCREENER_CHAINS[token.chainId]);
const cut: typeof askable = [];
let silent = 0;
await each(askable, 8, async (token) => {
  try {
    const pairs = (await screener.json(`${DEXSCREENER_API}/token-pairs/v1/${DEXSCREENER_CHAINS[token.chainId]}/${token.address}`)) as unknown[];
    if (!Array.isArray(pairs)) return;
    for (const pair of pairs) screened(token.chainId, pair, true);
    if (pairs.length >= 30) cut.push(token);
  } catch {
    silent++;
  }
});
say(`DexScreener: ${askable.length} Token gefragt, ${silent} ohne Antwort, ${screener.refused}-mal gebremst, ${found.size} Pools, ${cut.length} Listen abgeschnitten`);
if (silent > askable.length / 4) throw new Error('DexScreener antwortet kaum: Das alte Verzeichnis bleibt.');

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
  for (const token of tokens ?? []) if (trustedToken(chainId, token)) own.set(token, (own.get(token) ?? 0) + 1);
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
      add({ chainId, address, fund: true, tokens: pair });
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
    add({ chainId, address, fund: true, tokens });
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
          add({
            chainId,
            address,
            fund: true,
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
  askStrange(),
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
  if (address) add({ chainId: pool.chainId!, address, fund: false, tokens: pool.tokens!.map(lower) as [string, string] });
});
say(`${located} Adressen auf der Chain gefunden`);
// pools an earlier run found stay asked for: a source can leave one out for a day
for (const pool of earlier?.pools ?? []) add({ chainId: pool.chainId, address: pool.address, fund: pool.tokens.some((token) => funds.has(`${pool.chainId}:${token}`)), tokens: pool.tokens });

// 7. DexScreener's numbers of the pools without any
const bare = new Map<string, string[]>();
for (const { chainId, address, numbers } of found.values()) if (!numbers && DEXSCREENER_CHAINS[chainId]) bare.set(chainId, [...(bare.get(chainId) ?? []), address]);
const calls = [...bare].flatMap(([chainId, addresses]) => Array.from({ length: Math.ceil(addresses.length / 30) }, (_, turn) => ({ chainId, part: addresses.slice(turn * 30, turn * 30 + 30) })));
let quiet = 0;
await each(calls, 8, async ({ chainId, part }) => {
  try {
    const raw = await screener.json(`${DEXSCREENER_API}/latest/dex/pairs/${DEXSCREENER_CHAINS[chainId]}/${part.join(',')}`);
    for (const pair of raw?.pairs ?? []) screened(chainId, pair, false);
  } catch {
    quiet++;
  }
});
say(`Zahlen: ${calls.length} Abfragen, ${quiet} ohne Antwort`);

// 8. what no source has numbers of: the chain says what lies in it, GeckoTerminal what was traded. Of the others
// the chain is asked too: DexScreener's money is wrong for some (withHeld)
{
  const before = new Map(earlier?.pools.map((pool) => [`${pool.chainId}:${pool.address}`, pool]));
  const ofChain = new Map<string, Found[]>();
  // (of the pools without numbers those of a fund, those the chain itself named and those of the last directory: DexScreener
  // drops a pool after a day or two without a trade, its money is still there; 12 pools fell out that way on 29.12.2026)
  for (const [key, entry] of found) if (entry.tokens && (entry.numbers ? entry.address.length === 42 : entry.fund || entry.scanned || entry.strange || before.has(key))) ofChain.set(entry.chainId, [...(ofChain.get(entry.chainId) ?? []), entry]);
  const purses = new Map<string, PoolPurse>();
  const purseOn = (chainId: string) => purses.get(chainId) ?? purses.set(chainId, new PoolPurse(node(chainId), chainId, (token) => usdOf(chainId, token))).get(chainId)!;
  const wanted = new Map<string, Found[]>();
  let [money, corrected] = [0, 0];
  const mute: string[] = [];
  await Promise.all(
    [...ofChain].map(async ([chainId, entries]) => {
      const purse = purseOn(chainId);
      const v4 = verifier.v4On(chainId);
      const ask: Found[] = [];
      const look = async (entry: Found) => {
        if (entry.address.length === 66) {
          // (the pools of Uniswap V4 share one contract: GeckoTerminal is asked what lies in this one, else its ticks tell)
          if (v4 && ((await v4.stateView.getLiquidity!(entry.address)) as bigint) > 0n) ask.push(entry);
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
        ask.push(entry);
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
      if (ask.length) wanted.set(chainId, ask);
    }),
  );
  let [asked, named, silent, stayed, counted, keyless] = [0, 0, 0, 0, 0, 0];
  for (const [chainId, entries] of wanted) {
    for (let from = 0; from < entries.length; from += GECKO_POOLS) {
      const part = entries.slice(from, from + GECKO_POOLS);
      const path = geckoPoolsPath(chainId, part.map(({ address }) => address));
      if (!path) break;
      asked++;
      const answer = await gecko.json(`${GECKO_API}${path}`).catch(() => undefined);
      if (!answer) silent++;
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
    }
  }
  say(`Auf der Chain nachgesehen: ${money} Pools mit Geld, ${corrected} mit anderem Bestand als bei DexScreener${mute.length ? `, ohne Antwort: ${mute.join(', ')}` : ''}; GeckoTerminal: ${asked} Abfragen, ${silent} ohne Antwort, ${named} Pools; ${counted} Pools von Uniswap V4 nach ihren Ticks gezählt${keyless ? `, ${keyless} mit unbekanntem Tick-Abstand` : ''}${stayed ? `, ${stayed} mit den Zahlen vom letzten Mal` : ''}`);
}
for (const key of fromLogs) {
  const [entry, usd] = [state.logged![key]!, found.get(key)?.numbers?.tvlUsd ?? 0];
  if (usd >= LEAST_POOL_USD) delete entry.small;
  else entry.small = [(entry.small?.[0] ?? 0) + 1, started];
}

// ------------------------------------------------------------------ on the chain

const large = [...found.entries()].filter(([, entry]) => (entry.numbers?.tvlUsd ?? 0) >= LEAST_POOL_USD);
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
const reasons = new Map<string, { count: number; usd: number }>();
const note = (reason: string, usd: number) => {
  const entry = reasons.get(reason) ?? reasons.set(reason, { count: 0, usd: 0 }).get(reason)!;
  entry.count++;
  entry.usd += usd;
};
let fundPools = 0;
/** What a token costs elsewhere: in its largest pool of two tokens the app knows (fairlyPriced). */
const market = new Map<string, { usd: number; tvlUsd: number }>();
for (const { chainId, tokens, numbers } of found.values()) {
  if (!numbers?.prices || !tokens?.every((token) => trustedToken(chainId, token))) continue;
  for (const [token, usd] of numbers.prices) if (numbers.tvlUsd > (market.get(`${chainId}:${token}`)?.tvlUsd ?? 0)) market.set(`${chainId}:${token}`, { usd, tvlUsd: numbers.tvlUsd });
}
for (const [key, { chainId, address, fund, tokens, numbers, stayed, strange: unknown }] of large) {
  const { pool, refused = 'stumm' } = state.checked[key] ?? { refused: 'stumm' as const };
  const usd = numbers!.tvlUsd;
  if (unknown && !(isAlive(numbers!) && numbers!.knownUsd >= STRANGE.knownUsd)) {
    note('unbekannter Token, kaum Geld oder Handel', usd);
    continue;
  }
  if ((fund || unknown) && tokens && !stayed && !fairlyPriced(chainId, { tokens, numbers: numbers! }, (token) => market.get(`${chainId}:${token}`)?.usd)) {
    note('Kurs nur aus diesem Pool', usd);
    continue;
  }
  if (!pool) {
    if (!fund) continue;
    note(refused, usd);
    const symbols = tokens?.map((token) => numbers!.symbols.get(token) ?? '');
    if (refused !== 'stumm' && numbers!.knownUsd >= KNOWN_POOL_USD && symbols?.[0] && symbols[1]) {
      others.push({ chainId, address, venue: numbers!.venue ?? 'DEX ohne Namen', tokens: tokens!, symbols: [symbols[0], symbols[1]], tvlUsd: usd, volumeUsd1d: numbers!.volumeUsd1d, reason: refused });
    }
    continue;
  }
  if (fund && numbers!.knownUsd < KNOWN_POOL_USD) {
    note('Geld nur in unbekannten Token', usd);
    continue;
  }
  const listed = listedPool(pool, numbers!);
  if (!listed) {
    if (fund) note('ohne Namen', usd);
    continue;
  }
  const days = (state.days[key] ?? []).filter(([at]) => now - at < 7.5 * DAY);
  if (!days.length || now - days[days.length - 1]![0] >= 23 * HOUR) days.push([now, Math.round(numbers!.volumeUsd1d)]);
  state.days[key] = days;
  if (fund) fundPools++;
  pools.push({ ...listed, ...(days.length >= 3 ? { weekUsd: days.reduce((sum, [, volume]) => sum + volume, 0) / days.length } : {}) });
}
for (const key of Object.keys(state.days)) if (!found.has(key)) delete state.days[key];

// Solana: which pools there are; the app asks DexScreener for their numbers
const mints = [...new Set([...RWA_TOKENS.map((token) => token.solana?.address), ...SOLANA_STOCKS.map((row) => row[0]), ...learnedTokens().flatMap((token) => (token.chainId === RWA_SOLANA ? [token.address] : []))].filter((mint): mint is string => mint !== undefined))];
try {
  state.solana = await solanaPools(mints, new Set([...SOLANA_PARTNERS, ...mints]), LEAST_POOL_USD, (_name, url) => screener.json(url));
} catch (error) {
  say(`Solana: ${(error as Error).message.slice(0, 160)}`);
}
say(`Solana: ${state.solana?.length ?? 0} Pools von ${mints.length} Token`);

if (earlier && pools.length < earlier.pools.length * 0.6) throw new Error(`Nur ${pools.length} Pools statt ${earlier.pools.length}: Das alte Verzeichnis bleibt.`);
// of the new tokens those with a pool in it, and what an earlier run gave out
const traded = new Set([...[...pools, ...others].flatMap((pool) => pool.tokens.map((token) => `${pool.chainId}:${token}`)), ...(state.solana ?? []).flatMap((pool) => pool.tokens.map((token) => `${RWA_SOLANA}:${token}`))]);
const given = new Set(state.tokens!.map((token) => `${token.chainId}:${token.address}`));
const best = new Map<string, number>();
for (const pool of [...pools, ...others]) for (const token of pool.tokens) best.set(`${pool.chainId}:${token}`, Math.max(best.get(`${pool.chainId}:${token}`) ?? 0, pool.tvlUsd));
state.tokens = learnedTokens()
  .filter(({ chainId, address }) => traded.has(`${chainId}:${address}`) || given.has(`${chainId}:${address}`))
  .map((token) => ({ ...token, liquidityUsd: Math.round(token.chainId === RWA_SOLANA ? token.liquidityUsd : (best.get(`${token.chainId}:${token.address}`) ?? 0)) }));
say(`Token außerhalb der Listen: ${state.tokens.length}, davon neu ${state.tokens.length - given.size}: ${state.tokens.filter(({ chainId, address }) => !given.has(`${chainId}:${address}`)).slice(0, 60).map((token) => `${token.symbol} (${token.chainId})`).join(', ')}`);
const packed = packDirectory({ at: now, pools, others, solana: state.solana ?? [], tokens: state.tokens });
writeFileSync(`${out}/pools.json`, JSON.stringify(packed));
writeFileSync(`${out}/zustand.json`, JSON.stringify(state));
readDirectory(JSON.parse(readFileSync(`${out}/pools.json`, 'utf8')));
console.log(`\n${pools.length} Pools im Verzeichnis, ${fundPools} davon mit einem Fonds, einer Aktie oder einem Metall; ${Math.round(JSON.stringify(packed).length / 1024)} KB`);
for (const [reason, { count, usd }] of [...reasons].sort((a, b) => b[1].usd - a[1].usd)) console.log(`${String(count).padStart(5)} ${String(Math.round(usd / 1000)).padStart(8)} Tsd. $  nicht: ${reason}`);
process.exit(0);
