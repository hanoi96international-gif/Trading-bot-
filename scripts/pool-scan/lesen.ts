// Every pool with money of one chain, read from the DEXes themselves: each position manager keeps a numbered list of the
// pools (Uniswap V4: of the positions) and shows it to nobody. PoolScan.sol is put at its address for one eth_call at a
// time (a state override: nothing is sent, nothing published) and reads that list, thousands of pools a call. No index
// and no price service says here which pools there are. How it was found and what it misses: notes/pool-suche/README.md.
// Used by the pool directory (scripts/pool-verzeichnis.ts) and by zaehlen.ts, which counts one chain.
import { readFileSync } from 'node:fs';
import { AbiCoder, Contract, id as hashOf, keccak256, toBeHex } from 'ethers';
import type { PostRpcProvider } from '../../src/app/platform.ts';
import { contractSaysNo } from '../../src/apr.ts';
import { dexAdapter, factoryOf, isV3Style } from '../../src/dex-adapter.ts';
import { DEX_IDS, type DexId, dexContracts } from '../../src/dexes.ts';
import { isMoney } from '../../src/fund-tokens.ts';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from '../../src/multicall.ts';
import { everyToken } from '../../src/pool-factories.ts';
import { LEAST_POOL_USD } from '../../src/pool-numbers.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
import { knownWeth } from '../../src/prices.ts';
import { bestPools } from '../../src/screener.ts';
import { listedToken } from '../../src/token-list.ts';

const codes = JSON.parse(readFileSync(new URL('./codes.json', import.meta.url), 'utf8')) as Record<'PoolScan' | 'PoolScanV4' | 'PoolDepthV4', string>;
const NATIVE = '0x0000000000000000000000000000000000000000';
/** Pools (V4: positions) in one call: with more, the slower nodes give up. */
const POOLS_A_CALL = 3_000;
const POSITIONS_A_CALL = 8_000;
/** … and pools of Uniswap V4 whose ticks are gone through. */
const DEPTHS_A_CALL = 500;
/** So many words of ticks are looked at on each side of the price of such a pool, then only the outermost one. */
const TICK_WORDS = 128;
const TRIES = 8;

export interface ScannedPool {
  dex: DexId;
  /** Pool contract, or the pool id of a Uniswap V4 pool (small letters). */
  address: string;
  tokens: [string, string];
  /** Fee or tick spacing, as the list has it. */
  key: number;
  /** Uniswap V4: the rest of its key. */
  spacing?: number;
  hook?: string;
  /**
   * What the pool holds of both tokens (Uniswap V4: what its liquidity does, of the known ones only). Missing where no
   * node told it.
   */
  held?: [bigint, bigint];
  /** Uniswap V4, whose pools share one contract: the price and the liquidity there. */
  slot0?: bigint;
  liquidity?: bigint;
}

/** A token the app knows: its price in dollars where one is known, and its decimals. */
export interface Coin {
  usd?: number;
  decimals: number;
  /** A coin that calls itself a dollar and is none: what a pool holds of it does not count as known money (isMoney). */
  hollow?: boolean;
}

export interface ScanResult {
  pools: ScannedPool[];
  /** By DEX: how long its list is, how many of them hold that much, and of how many no node said a word. */
  lists: Map<DexId, { listed: number; found: number; silent: number }>;
}

async function each<T>(list: readonly T[], atOnce: number, run: (entry: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(atOnce, list.length) }, async () => {
      while (next < list.length) await run(list[next++]!);
    }),
  );
}

/**
 * What DexScreener says the tokens of a chain cost, 30 a call: the price of the pool it names for each, if enough stands
 * behind it. `silent`: it gave no answer for so many of them, whose price somebody else has to say (coinsOn).
 */
export async function marketPrices(chainId: string, tokens: readonly string[], ask: (url: string) => Promise<unknown>, silent: (tokens: number) => void = () => undefined): Promise<Map<string, number>> {
  const prices = new Map<string, number>();
  if (!DEXSCREENER_CHAINS[chainId]) return prices;
  await each(Array.from({ length: Math.ceil(tokens.length / 30) }, (_, turn) => tokens.slice(turn * 30, turn * 30 + 30)), 4, async (part) => {
    const raw = await ask(`${DEXSCREENER_API}/tokens/v1/${DEXSCREENER_CHAINS[chainId]}/${part.join(',')}`).catch(() => undefined);
    if (!Array.isArray(raw)) return silent(part.length);
    for (const [token, side] of bestPools(raw, chainId, part).best) if (side.priceUsd && side.provenUsd >= LEAST_POOL_USD) prices.set(token.toLowerCase(), side.priceUsd);
  });
  return prices;
}

/**
 * The tokens the app knows on a chain with what they cost: DexScreener's price where it has one (`market`), else that of
 * the chain's own pools, else what a coin is meant to be worth (`par`, auswahl.ts). The native coin counts as the wrapped one.
 */
export async function coinsOn(
  chainId: string,
  provider: PostRpcProvider,
  usdOf: (chainId: string, token: string) => Promise<number | undefined>,
  market: ReadonlyMap<string, number> = new Map(),
  par: (token: string) => number | undefined = () => undefined,
): Promise<Map<string, Coin>> {
  const coins = new Map<string, Coin>();
  await each(everyToken(chainId), 40, async (token) => {
    const listed = listedToken(chainId, token)?.decimals;
    const decimals = listed ?? Number(await new Contract(token, ['function decimals() view returns (uint8)'], provider).decimals!().catch(() => 18));
    const usd = market.get(token) ?? (await usdOf(chainId, token).catch(() => undefined)) ?? par(token);
    coins.set(token, { decimals, ...(usd ? { usd } : {}), ...(isMoney(chainId, token) ? {} : { hollow: true }) });
  });
  const wrapped = coins.get(knownWeth(chainId)?.toLowerCase() ?? '');
  if (wrapped) coins.set(NATIVE, wrapped);
  return coins;
}

/**
 * What the known tokens in a pool are worth. Uniswap V4 where only the liquidity at the price is known: at most this
 * much, as if it went over all prices (no range holds more of it there).
 */
export function knownWorth(pool: ScannedPool, coins: ReadonlyMap<string, Coin>): number {
  const sides = pool.tokens.map((token, at) => {
    const coin = coins.get(token);
    if (!coin?.usd || coin.hollow) return undefined;
    let amount: number;
    if (pool.held) amount = Number(pool.held[at]);
    else {
      const root = Number((pool.slot0 ?? 0n) & ((1n << 160n) - 1n)) / 2 ** 96;
      if (!(root > 0)) return 0;
      amount = at === 0 ? Number(pool.liquidity ?? 0n) / root : Number(pool.liquidity ?? 0n) * root;
    }
    return (amount / 10 ** coin.decimals) * coin.usd;
  });
  const known = sides.filter((usd): usd is number => usd !== undefined);
  if (!known.length) return 0;
  // (V4: both sides are worth the same there; an absurd price makes one of them look huge)
  return pool.held ? known.reduce((sum, usd) => sum + usd, 0) : Math.min(...known) * 2;
}

const word = (value: bigint | number | string): string => BigInt(value).toString(16).padStart(64, '0');
const addressIn = (text: string): string => `0x${text.slice(24)}`;
const coder = AbiCoder.defaultAbiCoder();

/** Asks again after a while where the node did not answer (HyperEVM's turns away who asks too fast). */
async function patiently<T>(run: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await run();
    } catch (error) {
      if (tries >= TRIES || contractSaysNo(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.min(20_000, 2_000 * (tries + 1))));
    }
  }
}

/** 1/sqrt(1.0001)^(2^i) in 128.128 fixed point, i = 0 … 19: the square root of the price at any tick is made of these. */
export const TICK_ROOTS: readonly bigint[] = (() => {
  const square = (10_000n << 512n) / 10_001n;
  let root = 1n << 256n;
  for (let i = 0; i < 300; i++) root = (root + square / root) >> 1n;
  const roots: bigint[] = [];
  for (let i = 0; i < 20; i++) {
    roots.push(root >> 128n);
    root = (root * root) >> 256n;
  }
  return roots;
})();

/** One call of a contract of PoolScan.sol put at an address, tried again where the node was busy; undefined: too much at once. */
async function callWith(provider: PostRpcProvider, at: string, code: string, data: string): Promise<string | undefined> {
  for (let tries = 0; ; tries++) {
    try {
      return (await provider.send('eth_call', [{ to: at, data }, 'latest', { [at]: { code } }])) as string;
    } catch (error) {
      const text = (error as Error).message;
      const busy = /rate|too many requests|request limit/i.test(text);
      if (!busy && /missing revert data|gas|timeout|timed out|aborted|exceed|limit/i.test(text)) return undefined;
      if (tries >= TRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.min(20_000, 1_500 * (tries + 1))));
    }
  }
}

/**
 * What really lies in pools of Uniswap V4 (all of them share one contract): the liquidity of every range, tick by tick.
 * Only the `sides` asked for are counted. By the pool's id; one that no node said anything about is missing.
 */
export async function depthsV4(provider: PostRpcProvider, manager: string, pools: readonly { address: string; spacing: number; sides: readonly [boolean, boolean] }[], atOnce = 4): Promise<Map<string, [bigint, bigint]>> {
  const held = new Map<string, [bigint, bigint]>();
  const head = TICK_ROOTS.map(word).join('') + word(TICK_WORDS);
  const read = async (part: typeof pools): Promise<void> => {
    const data = `0x${head}${part.map(({ address, spacing, sides }) => address.slice(2) + word(BigInt(spacing) | (BigInt((sides[0] ? 1 : 0) | (sides[1] ? 2 : 0)) << 24n))).join('')}`;
    const result = await callWith(provider, manager, codes.PoolDepthV4, data).catch(() => null);
    if (result === null) return;
    if (result === undefined) {
      if (part.length === 1) return;
      const middle = part.length >> 1;
      await read(part.slice(0, middle));
      return read(part.slice(middle));
    }
    const words = result.slice(2).match(/.{64}/g) ?? [];
    for (const [i, pool] of part.entries()) if (words[i]) held.set(pool.address, [BigInt(`0x${words[i]!.slice(0, 32)}`), BigInt(`0x${words[i]!.slice(32)}`)]);
  };
  const parts = Array.from({ length: Math.ceil(pools.length / DEPTHS_A_CALL) }, (_, turn) => pools.slice(turn * DEPTHS_A_CALL, (turn + 1) * DEPTHS_A_CALL));
  await each(parts, atOnce, read);
  return held;
}

/** slot0() and, on DEXes built on Algebra, globalState(), whose first word is the price; Uniswap V4's pools share one contract, whose reader says it. */
const PRICE_CALLS = ['slot0()', 'globalState()'].map((call) => hashOf(call).slice(0, 10));
const V4_PRICE_CALL = hashOf('getSlot0(bytes32)').slice(0, 10);
const PRICES_A_CALL = 200;

/** Where the price of each pool stands at this moment (`rateIn`), by address; missing where no node or no pool said it. */
export async function slotsOn(chainId: string, provider: Pick<PostRpcProvider, 'call'>, addresses: readonly string[]): Promise<Map<string, bigint>> {
  const slots = new Map<string, bigint>();
  const view = dexContracts('uniswap-v4', chainId)?.stateView;
  const calls = addresses.flatMap((address) =>
    address.length === 66 ? (view ? [{ address, to: view, data: `${V4_PRICE_CALL}${address.slice(2)}` }] : []) : PRICE_CALLS.map((data) => ({ address, to: address, data })),
  );
  const parts = Array.from({ length: Math.ceil(calls.length / PRICES_A_CALL) }, (_, turn) => calls.slice(turn * PRICES_A_CALL, (turn + 1) * PRICES_A_CALL));
  await each(parts, 4, async (part) => {
    const answers = await patiently(async () => decodeAggregate3(await provider.call({ to: MULTICALL3, data: aggregate3Data(part) }), part.length)).catch(() => undefined);
    for (const [at, { address }] of part.entries()) {
      const answer = answers?.[at];
      const first = answer?.success && answer.returnData.length >= 66 ? BigInt(answer.returnData.slice(0, 66)) : 0n;
      if (first > 0n && !slots.has(address)) slots.set(address, first);
    }
  });
  return slots;
}

/** The table of the tokens whose money counts, as the contract reads it. */
export function tableOf(coins: ReadonlyMap<string, Coin>, leastUsd: number, native: boolean): string {
  const rows: bigint[] = [];
  for (const [token, { usd, decimals, hollow }] of coins) {
    if (hollow || (token === NATIVE && !native)) continue;
    const amount = usd ? (leastUsd / usd) * 10 ** decimals : 1;
    // (96 bits hold no more than 7.9e28)
    rows.push((BigInt(token) << 96n) | BigInt(Math.max(1, Math.floor(Math.min(amount, 7e28)))));
  }
  let size = 256;
  while (size < rows.length * 2 + 2) size *= 2;
  return word(size) + word(rows.length) + rows.map(word).join('');
}

/**
 * Where a position manager keeps its list of pools, and how long it is. The counter stands two slots on, in the younger
 * build of Velodrome (Ink, Unichain) three. Undefined: not found (another build).
 */
export async function listOf(provider: Pick<PostRpcProvider, 'getStorage'>, manager: string): Promise<{ slot: number; end: number; deployers: boolean } | undefined> {
  const read = async (slot: bigint | number) => BigInt(await provider.getStorage(manager, toBeHex(slot, 32)));
  const isAddress = (value: bigint) => value > 1n << 100n;
  for (let slot = 10; slot <= 20; slot++) {
    for (const on of [2, 3]) {
      // the number of the next pool (80 bits) above that of the next position (176 bits)
      const counter = await read(slot + on);
      const end = Number(counter >> 176n);
      if (!(end > 0 && end < 1e9 && (counter & ((1n << 176n) - 1n)) > 0n)) continue;
      const at = BigInt(keccak256(coder.encode(['uint256', 'uint256'], [1n, slot])));
      const [a, b, c] = (await Promise.all([0n, 1n, 2n].map((offset) => read(at + offset)))) as [bigint, bigint, bigint];
      if (isAddress(b)) return { slot, end, deployers: isAddress(c) && b >> 160n === 0n && (a === 0n || isAddress(a)) };
    }
  }
  return undefined;
}

/** The selector the factory of a DEX finds a pool by. */
function selectorsOf(factoryAbi: readonly string[], deployers: boolean): string {
  const byPair = hashOf('poolByPair(address,address)').slice(2, 10);
  if (deployers) return byPair + hashOf('customPoolByPair(address,address,address)').slice(2, 10);
  if (factoryAbi.some((line) => /poolByPair/.test(line))) return byPair;
  const getPool = factoryAbi.filter((line) => /getPool\(/.test(line)).join();
  return hashOf(/int24/.test(getPool.replaceAll('uint24', '')) && !/uint24/.test(getPool) ? 'getPool(address,address,int24)' : 'getPool(address,address,uint24)').slice(2, 10);
}

/** Reads the entries `from` … `to` of a list, in pieces a node answers; how many got no answer. */
async function readList(provider: PostRpcProvider, manager: string, code: string, head: string, tail: string, from: number, to: number, piece: number, atOnce: number, take: (words: string[]) => void): Promise<number> {
  let size = piece;
  let silent = 0;
  const read = async (low: number, high: number, tries = 0): Promise<void> => {
    try {
      const data = `0x${head}${word(low)}${word(high)}${tail}`;
      const result = (await provider.send('eth_call', [{ to: manager, data }, 'latest', { [manager]: { code } }])) as string;
      const words = result.slice(2).match(/.{64}/g) ?? [];
      for (let i = 0; i + 5 <= words.length; i += 5) take(words.slice(i, i + 5));
    } catch (error) {
      const text = (error as Error).message;
      const busy = /rate|too many requests|request limit/i.test(text);
      // too much at once: half of it, twice
      if (!busy && high - low > 20 && /missing revert data|gas|timeout|timed out|aborted|exceed|limit/i.test(text)) {
        size = Math.min(size, Math.ceil((high - low) / 2));
        const middle = Math.floor((low + high) / 2);
        await read(low, middle);
        return read(middle, high);
      }
      if (tries >= TRIES) {
        silent += high - low;
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(20_000, 1_500 * (tries + 1))));
      return read(low, high, tries + 1);
    }
  };
  let next = from;
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      while (next < to) {
        const low = next;
        next = Math.min(to, low + size);
        await read(low, next);
      }
    }),
  );
  return silent;
}

/**
 * All pools of a chain that hold at least `leastUsd` of one of the `coins`, from the lists of the app's DEXes there.
 * `say` hears what each list gave, also that one could not be read: a silent list must not look like an empty one.
 */
export async function scanPools(options: {
  chainId: string;
  provider: PostRpcProvider;
  coins: ReadonlyMap<string, Coin>;
  leastUsd: number;
  only?: (dex: DexId) => boolean;
  /** Which of them to keep (Base has 420,000 pools of Uniswap V4 with some liquidity: all of them fill the memory). */
  keep?: (pool: ScannedPool) => boolean;
  say?: (text: string) => void;
}): Promise<ScanResult> {
  const { chainId, provider, coins, leastUsd, only = () => true, keep = () => true, say = () => undefined } = options;
  const found = new Map<string, ScannedPool>();
  const take = (pool: ScannedPool) => {
    if (keep(pool)) found.set(pool.address, pool);
  };
  const lists: ScanResult['lists'] = new Map();
  const report = (dex: DexId, listed: number, count: number, silent: number, started: number) => {
    lists.set(dex, { listed, found: count, silent });
    say(`${dex}: ${listed} ${dex === 'uniswap-v4' ? 'Positionen' : 'Pools'}, ${count} mit Geld${silent ? `, ${silent} ohne Antwort` : ''} (${Math.round((Date.now() - started) / 1000)} s)`);
  };
  const table = tableOf(coins, leastUsd, false);
  for (const dex of DEX_IDS) {
    const contracts = dexContracts(dex, chainId);
    if (!contracts || !isV3Style(dex) || !only(dex)) continue;
    const started = Date.now();
    const manager = contracts.positionManager;
    const adapter = dexAdapter(dex);
    try {
      const [factory, list] = await patiently(() => Promise.all([factoryOf(adapter, manager, provider), listOf(provider, manager)]));
      if (!list) {
        say(`${dex}: Liste nicht gefunden`);
        continue;
      }
      let count = 0;
      const head = word(BigInt(list.slot) | (list.deployers ? 1n << 255n : 0n));
      const tail = word(factory) + selectorsOf(adapter.factoryAbi, list.deployers).padEnd(64, '0') + table;
      const silent = await readList(provider, manager, codes.PoolScan, head, tail, 1, list.end, POOLS_A_CALL, 4, (words) => {
        const address = addressIn(words[2]!);
        count++;
        take({ dex, address, tokens: [addressIn(words[0]!), addressIn(words[1]!)], key: parseInt(words[0]!.slice(18, 24), 16), held: [BigInt(`0x${words[3]}`), BigInt(`0x${words[4]}`)] });
      });
      report(dex, list.end - 1, count, silent, started);
    } catch (error) {
      say(`${dex}: nicht gelesen, ${(error as Error).message.slice(0, 160)}`);
    }
  }
  const v4 = dexContracts('uniswap-v4', chainId);
  if (v4 && only('uniswap-v4')) {
    const started = Date.now();
    try {
      const npm = new Contract(v4.positionManager, ['function nextTokenId() view returns (uint256)', 'function poolManager() view returns (address)'], provider);
      const [end, manager] = await patiently(() => Promise.all([npm.nextTokenId!().then(Number) as Promise<number>, npm.poolManager!() as Promise<string>]));
      const pools = new Map<string, ScannedPool>();
      // (positionInfo in slot 9, poolKeys in slot 10: the same build everywhere)
      const silent = await readList(provider, v4.positionManager, codes.PoolScanV4, word(9), word(10) + word(manager) + tableOf(coins, leastUsd, true), 1, end, POSITIONS_A_CALL, 3, (words) => {
        const [a, b, hook] = [addressIn(words[0]!), addressIn(words[1]!), addressIn(words[2]!)];
        const key = parseInt(words[1]!.slice(18, 24), 16);
        const raw = parseInt(words[1]!.slice(12, 18), 16);
        const spacing = raw >= 0x800000 ? raw - 0x1000000 : raw;
        const address = keccak256(coder.encode(['address', 'address', 'uint24', 'int24', 'address'], [a, b, key, spacing, hook]));
        if (!pools.has(address)) pools.set(address, { dex: 'uniswap-v4', address, tokens: [a, b], key, spacing, hook, slot0: BigInt(`0x${words[3]}`), liquidity: BigInt(`0x${words[4]}`) });
      });
      const counting = Date.now();
      const held = await depthsV4(provider, manager, [...pools.values()].map(({ address, spacing, tokens }) => ({ address, spacing: spacing!, sides: [coins.has(tokens[0]), coins.has(tokens[1])] as const })));
      let real = 0;
      for (const pool of pools.values()) {
        const own = held.get(pool.address);
        if (own) pool.held = own;
        if (knownWorth(pool, coins) >= leastUsd) real++;
        take(pool);
      }
      report('uniswap-v4', end - 1, real, silent, started);
      say(`uniswap-v4: ${pools.size} Pools mit Liquidität am Kurs, nach ihren Ticks gezählt in ${Math.round((Date.now() - counting) / 1000)} s${held.size < pools.size ? `, ${pools.size - held.size} ohne Antwort` : ''}`);
    } catch (error) {
      say(`uniswap-v4: nicht gelesen, ${(error as Error).message.slice(0, 160)}`);
    }
  }
  return { pools: [...found.values()], lists };
}
