// Makes the app's directory of pools (src/pool-directory.ts), every few hours in a GitHub Action
// (.github/workflows/pool-verzeichnis.yml): the pools of every tokenized fund, stock and metal of the app from
// DexScreener, those DexScreener cuts off (30 a token) from the factories of the DEXes and from GeckoTerminal, and the
// pools of the finder's usual sources with their numbers of now. Each pool is checked on its chain once (src/pool-verify.ts).
// Writes pools.json (the app reads it) and zustand.json (what the next run need not ask again).
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/pool-verzeichnis.ts <out folder> [folder of the last run]      (10 to 20 min)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Interface, getAddress } from 'ethers';
import { type DexId, keyedByTickSpacing, onePoolPerPair } from '../src/dexes.ts';
import { fundAddresses, trustedToken } from '../src/fund-tokens.ts';
import { type DirectoryPool, type PoolDirectory, packDirectory, readDirectory } from '../src/pool-directory.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS, GECKO_API } from '../src/pool-sources.ts';
import { KNOWN_POOL_USD, LEAST_POOL_USD, type PoolNumbers, listedPool, screenedPool } from '../src/pool-numbers.ts';
import { type Refusal, PoolVerifier, type VerifiedPool, guessV4Key } from '../src/pool-verify.ts';
import type { FinderPool } from '../src/pools.ts';
import { knownWeth } from '../src/prices.ts';
import { RWA_TOKENS } from '../src/rwa.ts';
import { SOLANA_STOCKS } from '../src/solana-list-data.ts';
import { type PoolKey, keysForPair, pairKey, poolIdOf } from '../src/uniswap-v4.ts';
import { finderList, providerOf as nodeOf } from './finder-list.ts';
import { type SolanaCatalogPool, solanaPools } from './solana-pools.ts';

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
  checked: Record<string, { at: number; pool?: VerifiedPool; refused?: Refusal }>;
  /** Address of the pool of an entry that names none ("chain|dex|tokens|key"); '' where there is none. */
  located: Record<string, string>;
  /** The volume of up to 7 days before, one a day: [time, dollars]. */
  days: Record<string, [number, number][]>;
  solana?: SolanaCatalogPool[];
}
const read = <T>(file: string): T | undefined => {
  try {
    return last && existsSync(`${last}/${file}`) ? (JSON.parse(readFileSync(`${last}/${file}`, 'utf8')) as T) : undefined;
  } catch {
    return undefined;
  }
};
const before = read<State>('zustand.json');
const state: State = { at: started, checked: before?.checked ?? {}, located: before?.located ?? {}, days: before?.days ?? {}, solana: before?.solana };
let earlier: PoolDirectory | undefined;
try {
  earlier = readDirectory(read('pools.json'));
} catch {
  // the first run
}
/** How long a refusal counts: what a pool is does not change, what a hook takes does. */
const GOOD_FOR: Record<Refusal, number> = {
  stumm: 0,
  'anderer DEX': 30 * DAY,
  'andere Bauart': 90 * DAY,
  V2: 90 * DAY,
  'V4 nicht auf der Chain': 30 * DAY,
  'Schlüssel unbekannt': DAY,
  'Hook redet mit': 90 * DAY,
  'Hook nicht messbar': DAY,
  'Hook zu teuer': DAY,
  'Gebühr zu hoch': DAY,
};
/** What a pool leaves its positions, and a fee that changes, is read again after this time (a hook's at every run). */
const POOL_GOOD_FOR = 3 * DAY;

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
    known.tokens ??= entry.tokens;
    // DexScreener's numbers count (GeckoTerminal misses trades), where it has any
    if (entry.numbers && (!known.numbers || (known.numbers.gecko && !entry.numbers.gecko))) known.numbers = entry.numbers;
  }
};

const funds = fundAddresses();

/** A pair of DexScreener's answers. */
function screened(chainId: string, pair: unknown, fund: boolean): void {
  const pool = screenedPool(chainId, pair);
  if (pool) add({ chainId, fund, ...pool });
}

// 1. every pool DexScreener knows of each token; it names 30 at most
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

// 2. the pools of the cut lists the factories know: among these tokens, and with the coins most pools are made of
const verifier = new PoolVerifier(node, (chainId, poolId, tokens) => keyFromLog(chainId, poolId, tokens));
const partners = new Map<string, Map<string, number>>();
for (const { chainId, tokens } of found.values()) {
  const own = partners.get(chainId) ?? partners.set(chainId, new Map()).get(chainId)!;
  for (const token of tokens ?? []) if (trustedToken(chainId, token)) own.set(token, (own.get(token) ?? 0) + 1);
}
let fromFactories = 0;
for (const chainId of new Set(cut.map((token) => token.chainId))) {
  const hubs = [...partners.get(chainId)!].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([token]) => token);
  const own = cut.filter((token) => token.chainId === chainId).map((token) => token.address);
  const pairs = new Map<string, [string, string]>();
  for (const a of own) for (const b of new Set([...hubs, ...own])) if (a !== b) pairs.set([a, b].sort().join(), [a, b]);
  const weth = knownWeth(chainId);
  const v4 = verifier.v4On(chainId);
  try {
    await each([...pairs.values()], 40, async ([a, b]) => {
      const pools = await verifier.poolsOfPair(chainId, a, b);
      const keys = v4 ? keysForPair(a, b, weth) : [];
      const live = await Promise.all(keys.map(async (key) => ((await v4!.slot0(poolIdOf(key)).catch(() => undefined))?.sqrtPriceX96 ? poolIdOf(key).toLowerCase() : undefined)));
      for (const address of [...pools, ...live]) {
        if (!address || found.has(`${chainId}:${address}`)) continue;
        fromFactories++;
        add({ chainId, address, fund: true, tokens: [a, b] });
      }
    });
  } catch (error) {
    say(`Factorys auf ${chainId}: ${(error as Error).message.slice(0, 120)}`);
  }
}
say(`Factorys: ${fromFactories} weitere Pools`);

// 3. GeckoTerminal's pools of the tokens DexScreener cuts off, and of X Layer, which it does not know: a few minutes at most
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
      for (const pool of (raw?.data ?? []) as any[]) {
        const tokens = [pool.relationships?.base_token?.data?.id, pool.relationships?.quote_token?.data?.id].map((id) => lower(String(id ?? '').split('_').pop())) as [string, string];
        const [chainId, address, tvlUsd] = [token.chainId, lower(pool.attributes?.address), number(pool.attributes?.reserve_in_usd)];
        if (!address || tvlUsd < LEAST_POOL_USD || !tokens[0] || !tokens[1]) continue;
        if (!found.has(`${chainId}:${address}`)) geckoNew++;
        const names = String(pool.attributes?.name ?? '').split(' / ');
        const created = Date.parse(pool.attributes?.pool_created_at ?? '');
        add({
          chainId,
          address,
          fund: true,
          tokens,
          // DexScreener's numbers are asked for below where it knows the chain
          ...(DEXSCREENER_CHAINS[chainId] ? {} : { numbers: { symbols: new Map([[tokens[0], names[0] ?? ''], [tokens[1], (names[1] ?? '').replace(/\s+[\d.]+%$/, '')]]), tvlUsd, knownUsd: tokens.some((side) => trustedToken(chainId, side)) ? tvlUsd : 0, volumeUsd1d: number(pool.attributes?.volume_usd?.h24), gecko: true, ...(created ? { createdAt: created } : {}) } }),
        });
      }
    } catch {
      // the next run asks again
    }
  }
}
say(`GeckoTerminal: ${geckoPages} Seiten, ${geckoNew} weitere Pools`);

// 4. the finder's usual list; most of its entries name no address, the chain does
const list = await finderList();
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
for (const pool of earlier?.pools ?? []) add({ chainId: pool.chainId, address: pool.address, fund: false, tokens: pool.tokens });

// 5. DexScreener's numbers of the pools without any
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

// ------------------------------------------------------------------ on the chain

const INITIALIZE = new Interface(['event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)']);
/** The hooks seen in the pools of a chain: a pool of the same maker mostly has the same. */
const hooksOf = new Map<string, Set<string>>();
for (const { pool } of Object.values(state.checked)) if (pool?.hook) (hooksOf.get(pool.chainId) ?? hooksOf.set(pool.chainId, new Set()).get(pool.chainId)!).add(pool.hook.hook);
const poolManagers = new Map<string, Promise<string>>();
const clocks = new Map<string, Promise<{ head: number; at: number; pace: number }>>();
/** The key of a V4 pool from the log of its creation, near the time the source names. */
async function keyFromLog(chainId: string, poolId: string, tokens?: readonly [string, string]): Promise<PoolKey | undefined> {
  const hooks = hooksOf.get(chainId);
  const guessed = tokens && hooks ? guessV4Key(poolId, tokens, [...hooks]) : undefined;
  if (guessed) return guessed;
  const created = found.get(`${chainId}:${poolId}`)?.numbers?.createdAt;
  const v4 = verifier.v4On(chainId);
  if (!created || !v4) return undefined;
  const provider = node(chainId);
  let clock = clocks.get(chainId);
  if (!clock) {
    clock = (async () => {
      const head = await provider.getBlockNumber();
      const back = Math.min(100_000, head - 1);
      const [at, then] = await Promise.all([provider.getBlock(head), provider.getBlock(head - back)]);
      return { head, at: at!.timestamp, pace: (at!.timestamp - then!.timestamp) / back };
    })();
    clocks.set(chainId, clock);
  }
  const { head, at, pace } = await clock;
  const wanted = created / 1000;
  // closer in a few steps: the pace of a chain changes over the months
  let block = Math.max(1, Math.round(head - (at - wanted) / pace));
  for (let step = 0; step < 6; step++) {
    const read = await provider.getBlock(block);
    if (!read) return undefined;
    const off = read.timestamp - wanted;
    if (Math.abs(off) <= Math.max(30, pace * 50)) break;
    block = Math.min(head, Math.max(1, block - Math.round(off / pace)));
  }
  const manager = poolManagers.get(chainId) ?? poolManagers.set(chainId, v4.npm.poolManager!() as Promise<string>).get(chainId)!;
  const span = 450;
  const logs = await provider.getLogs({ address: await manager, topics: [INITIALIZE.getEvent('Initialize')!.topicHash, poolId], fromBlock: Math.max(1, block - span), toBlock: Math.min(head, block + span) });
  const event = logs[0] && INITIALIZE.parseLog(logs[0]);
  return event ? pairKey(getAddress(event.args.currency0), getAddress(event.args.currency1), Number(event.args.fee), Number(event.args.tickSpacing), event.args.hooks) : undefined;
}

const large = [...found.entries()].filter(([, entry]) => (entry.numbers?.tvlUsd ?? 0) >= LEAST_POOL_USD);
let asked = 0;
const now = Date.now();
const byChain = new Map<string, typeof large>();
for (const entry of large) byChain.set(entry[1].chainId, [...(byChain.get(entry[1].chainId) ?? []), entry]);
await Promise.all(
  [...byChain].map(async ([chainId, entries]) => {
    await verifier.factoriesOn(chainId).catch(() => undefined);
    await each(entries, 12, async ([key, { address, tokens }]) => {
      const known = state.checked[key];
      const age = now - (known?.at ?? 0);
      if (known?.refused ? age < GOOD_FOR[known.refused] : known?.pool && !known.pool.hook && age < POOL_GOOD_FOR) return;
      asked++;
      const verdict = await verifier.verify(chainId, address, tokens);
      // a chain that does not answer: what is known of the pool stays
      if (verdict.refused === 'stumm' && known) return;
      state.checked[key] = { at: now, ...(verdict.pool ? { pool: { ...known?.pool, ...verdict.pool } } : { refused: verdict.refused }) };
      if (verdict.pool?.hook) (hooksOf.get(chainId) ?? hooksOf.set(chainId, new Set()).get(chainId)!).add(verdict.pool.hook.hook);
    });
  }),
);
say(`${asked} Pools auf ihrer Chain geprüft`);

// ------------------------------------------------------------------ the directory

const pools: DirectoryPool[] = [];
const reasons = new Map<string, { count: number; usd: number }>();
const note = (reason: string, usd: number) => {
  const entry = reasons.get(reason) ?? reasons.set(reason, { count: 0, usd: 0 }).get(reason)!;
  entry.count++;
  entry.usd += usd;
};
let fundPools = 0;
for (const [key, { fund, numbers }] of large) {
  const { pool, refused } = state.checked[key] ?? { refused: 'stumm' as const };
  const usd = numbers!.tvlUsd;
  if (!pool) {
    if (fund) note(refused ?? 'stumm', usd);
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
const PARTNERS = ['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH', '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', 'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB', 'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr', 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn'];
const mints = [...new Set([...RWA_TOKENS.map((token) => token.solana?.address), ...SOLANA_STOCKS.map((row) => row[0])].filter((mint): mint is string => mint !== undefined))];
try {
  state.solana = await solanaPools(mints, new Set([...PARTNERS, ...mints]), LEAST_POOL_USD, (_name, url) => screener.json(url));
} catch (error) {
  say(`Solana: ${(error as Error).message.slice(0, 160)}`);
}
say(`Solana: ${state.solana?.length ?? 0} Pools von ${mints.length} Token`);

if (earlier && pools.length < earlier.pools.length * 0.6) throw new Error(`Nur ${pools.length} Pools statt ${earlier.pools.length}: Das alte Verzeichnis bleibt.`);
const packed = packDirectory({ at: now, pools, solana: state.solana ?? [] });
writeFileSync(`${out}/pools.json`, JSON.stringify(packed));
writeFileSync(`${out}/zustand.json`, JSON.stringify(state));
readDirectory(JSON.parse(readFileSync(`${out}/pools.json`, 'utf8')));
console.log(`\n${pools.length} Pools im Verzeichnis, ${fundPools} davon mit einem Fonds, einer Aktie oder einem Metall; ${Math.round(JSON.stringify(packed).length / 1024)} KB`);
for (const [reason, { count, usd }] of [...reasons].sort((a, b) => b[1].usd - a[1].usd)) console.log(`${String(count).padStart(5)} ${String(Math.round(usd / 1000)).padStart(8)} Tsd. $  nicht: ${reason}`);
process.exit(0);
