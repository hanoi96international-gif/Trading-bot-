// What a pool's own books say of the last day: how much each unit of liquidity in range earned in swap fees, from the
// pool's fee growth now and at a block of 24 hours ago. It holds for every position whose range the price did not
// leave, whoever moved how much liquidity in between, and it is after everything the protocol or the voters take. On
// the past it also told best what the next 24 hours pay (notes/apr-pruefung/vorhersage.ts and ungestakt-probe.ts).
//
// Needs a node that still knows the state of 24 hours ago: the free nodes of Base, OP Mainnet, Unichain, Avalanche, Ink,
// X Layer, Mantle and Arc do (23.12.2026), those of Ethereum, Arbitrum, Polygon, BNB Chain, HyperEVM and Robinhood Chain
// do not, and Solana keeps no old states at all. There the app remembers the books of the pools it looks at (BookMemory)
// and has the same from the next day on; until then the fees of the day over the liquidity at the price have to do.
//
// The pool's counter also grows when one swap tears the price far away and the next brings it back, through ticks with
// next to nothing in them: a position around the price gets none of that (23.12.2026: 87 to 97 % of the day's growth in 3
// of 107 pools). At each tick in use the pool counts what was earned beyond it, for the positions that end there. So
// what the ticks next beyond ±10 % say of the day is taken off (nearer ones would also take off slow moves of the
// price, which the bot follows); a few on each side, because the count of a tick starts
// anew when it was given up and is used again (see around).
import type { Provider } from 'ethers';
import type { DexId } from './dexes.ts';
import { readMany } from './gauge-pools.ts';
import { lazyInterface } from './lazy-interface.ts';
import { MULTICALL3 } from './multicall.ts';
import { sleep } from './timers.ts';

const V3 = lazyInterface(['function feeGrowthGlobal0X128() view returns (uint256)', 'function feeGrowthGlobal1X128() view returns (uint256)']);
const ALGEBRA = lazyInterface(['function totalFeeGrowth0Token() view returns (uint256)', 'function totalFeeGrowth1Token() view returns (uint256)']);
const V4 = lazyInterface(['function getFeeGrowthGlobals(bytes32 id) view returns (uint256, uint256)']);
const V3_TICKS = lazyInterface(['function slot0() view returns (uint160)', 'function tickBitmap(int16 word) view returns (uint256)', 'function ticks(int24 tick) view returns (uint128)']);
const ALGEBRA_TICKS = lazyInterface(['function globalState() view returns (uint160)', 'function tickTable(int16 word) view returns (uint256)']);
const V4_TICKS = lazyInterface([
  'function getSlot0(bytes32 id) view returns (uint160)',
  'function getTickBitmap(bytes32 id, int16 word) view returns (uint256)',
  'function getTickInfo(bytes32 id, int24 tick) view returns (uint128)',
]);
/** Multicall3's getCurrentBlockTimestamp(). */
const TIMESTAMP = '0x0f28c97d';

const DAY = 86_400;
/** Blocks back for the first look at a chain's pace (and at whether its node keeps old states at all). */
const PACE_BLOCKS = 5_000;
/** The block of "24 hours ago" does as long as it is this old. */
const [YOUNGEST, OLDEST] = [23 * 3_600, 25 * 3_600];
/** A node without the old state (or that did not answer) is not asked again for so long. */
const NONE_MS = 30 * 60_000;
/** Nobody waits longer for the books than this (a node can take half a minute for an old state). */
const WAIT_MS = 8_000;
/** At most so many pools count as single ones (the finder's cards), not as a list. */
const FEW = 4;
/**
 * A price this many ticks away (±10 %) is no longer "around the price"; ticks further out than the second (±50 %) are
 * asked if there are no nearer ones, those within ±10 % (a stable pair) from the third (±1 %) on.
 */
const [AROUND, FAR, CLOSE] = [1_000, 4_000, 100];
/** Words of the tick bitmap (256 tick spacings each) looked through beyond that on each side: narrow spacings need more of them. */
const WORDS = 1;
const WORDS_NARROW = 3;
/** … and of a bitmap that has a bit for every tick (Algebra). */
const WORDS_SINGLE = 5;
/** Ticks asked on each side. */
const TICKS = 3;

/**
 * A pool and how it keeps its books: like Uniswap V3 (default), Algebra (its bitmap has a bit for every tick; the first
 * version, `algebra-1`, one per tick spacing like Uniswap's), or Uniswap V4 (`address`: the pool's id).
 */
export interface BookedPool {
  address: string;
  style?: 'v3' | 'algebra' | 'algebra-1' | 'v4';
  /** Uniswap V4: the StateView of the chain. */
  stateView?: string;
  /** With it what far-off swaps left in the counter is told apart. */
  tickSpacing?: number;
  /** What the fees of the day come to over the liquidity: the ticks are only asked if the counter says clearly more. */
  expected?: BookGrowth;
}

/** Fees a unit of liquidity in range earned a day, in raw units of each token. */
export interface BookGrowth {
  growth0: number;
  growth1: number;
  /** Only what a position around the price got; without it swaps that tore the price far away may be in it. */
  near?: true;
}

/** From this many times the expected growth on the ticks are asked. */
const LOOK_AT = 1.5;

/** The DEXes whose pools come from Algebra. */
const ALGEBRA_DEXES: ReadonlySet<DexId> = new Set<DexId>(['quickswap-v3', 'camelot-v3', 'supernova-cl', 'blackhole-clmm', 'thena-integral', 'nest-cl', 'kittenswap', 'alandale']);

/** How the pools of a DEX keep their books. */
export const bookStyle = (dex: DexId): NonNullable<BookedPool['style']> => (dex === 'uniswap-v4' ? 'v4' : dex === 'quickswap-v3' ? 'algebra-1' : ALGEBRA_DEXES.has(dex) ? 'algebra' : 'v3');

const isAlgebra = (pool: BookedPool): boolean => pool.style === 'algebra' || pool.style === 'algebra-1';

/** Where the readings are kept (the app's storage). */
interface BookStorage {
  get(key: string): string | undefined;
  set(key: string, value: string): void;
}

/** Readings of the books that count as "a day ago", and the one wanted. */
const [MEMORY_FROM_MS, MEMORY_TO_MS, MEMORY_WANTED_MS] = [18 * 3_600_000, 48 * 3_600_000, 24 * 3_600_000];
/** A pool's readings are kept this far apart, and of so many pools (those looked at last). */
const MEMORY_STEP_MS = 8 * 3_600_000;
const MEMORY_POOLS = 250;

/** The ticks in use asked on both sides of the price, the nearest first. */
interface Bounds {
  below: number[];
  above: number[];
}
type Pair = [number, number];
/** … with the pool's clock at that tick (seconds), where it has one: a tick below the price first used later than then shows it. */
type Timed = [number, number, seconds?: number];
/** What a unit of liquidity earned beyond each of these ticks up to now (undefined: not in use). */
interface Beyond {
  below: (Timed | undefined)[];
  above: (Timed | undefined)[];
}
/** A tick of a reading and what was earned beyond it. */
type Noted = [tick: number, beyond0: number, beyond1: number];

/**
 * A reading: when, and the growth of a unit of liquidity up to then in raw units of each token; where the pool's ticks
 * could be read also those around the price.
 */
export type Reading = [at: number, growth0: number, growth1: number, below?: Noted[], above?: Noted[]];

/** Remembers the books of the pools the app looks at, for the chains whose nodes keep no old states. */
export class BookMemory {
  private readings?: Map<string, Reading[]>;

  constructor(
    private readonly storage: BookStorage,
    private readonly key: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** The ticks of the reading of about a day ago (what is beyond them now is wanted), and whether the next note is kept. */
  look(pool: string): { since?: Bounds; due: boolean } {
    const own = this.own(pool);
    const [, , , below, above] = this.past(own) ?? [];
    const ticks = (notes: Noted[]) => notes.map(([tick]) => tick);
    return { ...(below && above ? { since: { below: ticks(below), above: ticks(above) } } : {}), due: this.due(own) };
  }

  /**
   * Notes a pool's growth of now, with what lies beyond the ticks around the price (`ticks`) if known; returns what a
   * unit of liquidity earned a day since the reading of about a day ago: near the price if what lies beyond the ticks
   * of that reading now is given (`since`, see look).
   */
  note(pool: string, growth0: number, growth1: number, { ticks, since }: { ticks?: Bounds & { beyond: Beyond }; since?: Beyond } = {}): BookGrowth | undefined {
    if (!Number.isFinite(growth0) || !Number.isFinite(growth1)) return undefined;
    const now = this.now();
    const own = this.own(pool);
    const past = this.past(own);
    if (this.due(own)) {
      const all = this.readings!;
      const noted = (side: 'below' | 'above') => ticks!.beyond[side].flatMap((pair, index): Noted[] => (pair ? [[ticks![side][index]!, pair[0], pair[1]]] : []));
      own.push(ticks ? [now, growth0, growth1, noted('below'), noted('above')] : [now, growth0, growth1]);
      all.delete(pool);
      all.set(pool, own);
      while (all.size > MEMORY_POOLS) all.delete(all.keys().next().value!);
      this.storage.set(this.key, JSON.stringify([...all]));
    }
    // (a counter that went back wrapped around, or is another pool's: nothing to go by)
    if (!past || growth0 < past[1] || growth1 < past[2]) return undefined;
    const days = (now - past[0]) / (DAY * 1000);
    const whole: Pair = [growth0 - past[1], growth1 - past[2]];
    const [, , , below, above] = past;
    const grown = (ticks: (Timed | undefined)[], notes: Noted[]) =>
      notes.map(([, before0, before1], index): Grown | undefined => {
        const now = ticks[index];
        return now && { pair: [now[0] - before0, now[1] - before1], anew: startedAnew([now[0] - past[1], now[1] - past[2], now[2]], whole, past[0] / 1000) };
      });
    // (numbers this large were subtracted: their last digits are lost)
    const near = since && below && above ? around(whole, grown(since.below, below), grown(since.above, above), [growth0 * 1e-12, growth1 * 1e-12]) : undefined;
    const [grown0, grown1] = near ?? whole;
    return { growth0: grown0 / days, growth1: grown1 / days, ...(near ? { near: true as const } : {}) };
  }

  /** A pool's readings of the last two days (a clock put back: readings of the future are of no use). */
  private own(pool: string): Reading[] {
    const now = this.now();
    return ((this.readings ??= this.load()).get(pool) ?? []).filter(([at]) => at <= now && now - at <= MEMORY_TO_MS);
  }

  private past(own: readonly Reading[]): Reading | undefined {
    const now = this.now();
    const off = ([at]: Reading) => Math.abs(now - at - MEMORY_WANTED_MS);
    return own.filter(([at]) => now - at >= MEMORY_FROM_MS).sort((a, b) => off(a) - off(b))[0];
  }

  private due(own: readonly Reading[]): boolean {
    const last = own[own.length - 1];
    return !last || this.now() - last[0] >= MEMORY_STEP_MS;
  }

  private load(): Map<string, Reading[]> {
    try {
      const list = JSON.parse(this.storage.get(this.key) ?? '[]') as [string, Reading[]][];
      return new Map(list.filter(([pool, readings]) => typeof pool === 'string' && Array.isArray(readings) && readings.every(isReading)));
    } catch {
      return new Map();
    }
  }
}

const isReading = (reading: Reading): boolean => {
  const [at, growth0, growth1, below = [], above = []] = reading;
  return [at, growth0, growth1].every(Number.isFinite) && [below, above].every((notes) => Array.isArray(notes) && notes.every((note) => Array.isArray(note) && note.length === 3 && note.every(Number.isFinite)));
};

type BooksProvider = Pick<Provider, 'getBlockNumber' | 'call'>;

interface Moment {
  block: number;
  /** Time of the block, and the chain's clock less this device's (seconds). */
  at: number;
  skew: number;
}

export class PoolBooks {
  private readonly moments = new Map<string, Promise<Moment | undefined>>();
  private readonly none = new Map<string, number>();

  private readonly now: () => number;

  constructor(
    private readonly options: {
      /** The node to ask for old states where the chain's usual one is bad at it; undefined: the usual one. */
      node?: (chainId: string) => BooksProvider | undefined;
      /** Remembers the books where no node knows the old ones. */
      memory?: BookMemory;
      now?: () => number;
    } = {},
  ) {
    this.now = options.now ?? Date.now;
  }

  /** The growth of the last day for each pool; undefined where it cannot be read (in time). Never throws. */
  async growth(chainId: string, usual: BooksProvider, pools: readonly BookedPool[]): Promise<(BookGrowth | undefined)[]> {
    const nothing = pools.map(() => undefined);
    if (!pools.length) return nothing;
    const reading =
      (this.none.get(chainId) ?? 0) > this.now()
        ? this.remembered(chainId, usual, pools)
        : this.read(chainId, this.options.node?.(chainId) ?? usual, pools).then((read) => read ?? this.remembered(chainId, usual, pools));
    return Promise.race([reading, sleep(WAIT_MS).then(() => nothing)]);
  }

  /** The growth since the app's own reading of about a day ago (single pools, not whole lists). */
  private async remembered(chainId: string, provider: BooksProvider, pools: readonly BookedPool[]): Promise<(BookGrowth | undefined)[]> {
    const { memory } = this.options;
    if (!memory || pools.length > FEW) return pools.map(() => undefined);
    return Promise.all(
      pools.map(async (pool) => {
        const key = `${chainId}:${pool.address.toLowerCase()}`;
        const read = reader(provider, 1);
        const { since, due } = memory.look(key);
        const [bounds] = due ? await boundsOf([read], [pool]) : [];
        const [[now], [beyond], [before]] = await Promise.all([countersOf(read, [pool]), beyondOf(read, [pool], [bounds]), beyondOf(read, [pool], [since])]);
        if (!now) return undefined;
        const [growth0, growth1] = [Number(now[0]) / 2 ** 128, Number(now[1]) / 2 ** 128];
        return memory.note(key, growth0, growth1, { ...(bounds && beyond ? { ticks: { ...bounds, beyond: numbers(beyond) } } : {}), ...(before ? { since: numbers(before) } : {}) });
      }),
    );
  }

  /** From the state of 24 hours ago; undefined: this chain's node has none. */
  private async read(chainId: string, provider: BooksProvider, pools: readonly BookedPool[]): Promise<(BookGrowth | undefined)[] | undefined> {
    try {
      const moment = await this.moment(chainId, provider);
      if (!moment) return undefined;
      const [atPast, atNow] = [reader(provider, pools.length, moment.block), reader(provider, pools.length)];
      const [past, present] = await Promise.all([countersOf(atPast, pools), countersOf(atNow, pools)]);
      const days = (this.now() / 1000 + moment.skew - moment.at) / DAY;
      const grown = (from: Words, to: Words) => [0, 1].map((side) => Number(BigInt.asUintN(256, to[side as 0 | 1] - from[side as 0 | 1])) / 2 ** 128) as Pair;
      const wholes = pools.map((pool, index): Pair | undefined => {
        const [then, now] = [past[index], present[index]];
        // (a pool younger than a day: nothing there then; Uniswap V4 answers zeros for a pool that does not exist)
        return then && now && !(pool.style === 'v4' && then[0] === 0n && then[1] === 0n) ? grown(then, now) : undefined;
      });
      const more = (whole: Pair, expected: BookGrowth) => whole[0] / days > LOOK_AT * expected.growth0 || whole[1] / days > LOOK_AT * expected.growth1;
      const looked = pools.map((pool, index) => (wholes[index] && (!pool.expected || more(wholes[index], pool.expected)) ? pool : { ...pool, tickSpacing: undefined }));
      const bounds = await boundsOf([atNow, atPast], looked);
      const [beyondThen, beyondNow] = await Promise.all([beyondOf(atPast, pools, bounds), beyondOf(atNow, pools, bounds)]);
      return wholes.map((whole, index) => {
        if (!whole) return undefined;
        const [before, after] = [beyondThen[index], beyondNow[index]];
        const beyond = (side: 'below' | 'above') =>
          before![side].map((words, k): Grown | undefined => {
            const later = after![side][k];
            return words && later && { pair: grown(words, later), anew: startedAnew([...grown(past[index]!, later), later[2]], whole, moment.at) };
          });
        const near = before && after ? around(whole, beyond('below'), beyond('above'), [0, 0]) : undefined;
        const [growth0, growth1] = near ?? whole;
        return { growth0: growth0 / days, growth1: growth1 / days, ...(near ? { near: true as const } : {}) };
      });
    } catch {
      this.moments.delete(chainId);
      this.none.set(chainId, this.now() + NONE_MS);
      return undefined;
    }
  }

  /** The block of about 24 hours ago, looked for once in a while; undefined: this chain has no such past. */
  private async moment(chainId: string, provider: BooksProvider): Promise<Moment | undefined> {
    const known = this.moments.get(chainId);
    if (known) {
      const moment = await known;
      const age = moment ? this.now() / 1000 + moment.skew - moment.at : 0;
      if (moment && age >= YOUNGEST && age <= OLDEST) return moment;
      if (this.moments.get(chainId) !== known) return this.moments.get(chainId);
    }
    const looking = this.find(provider);
    this.moments.set(chainId, looking);
    const moment = await looking;
    if (!moment) this.none.set(chainId, this.now() + NONE_MS);
    return moment;
  }

  private async find(provider: BooksProvider): Promise<Moment | undefined> {
    const timeAt = async (blockTag: number | 'latest') => Number(BigInt(await provider.call({ to: MULTICALL3, data: TIMESTAMP, blockTag })));
    const head = await provider.getBlockNumber();
    if (head <= PACE_BLOCKS) return undefined;
    const [latest, before] = await Promise.all([timeAt('latest'), timeAt(head - PACE_BLOCKS)]);
    const skew = latest - this.now() / 1000;
    // a node that answers with its newest state whatever block is asked for (HyperEVM) knows no past
    let pace = (latest - before) / PACE_BLOCKS;
    for (let round = 0; round < 4; round++) {
      if (!(pace > 0)) return undefined;
      const block = head - Math.round(DAY / pace);
      if (block <= 0) return undefined;
      const at = await timeAt(block);
      const age = latest - at;
      if (age > YOUNGEST + 900 && age < OLDEST - 900) return { block, at, skew };
      pace = age / (head - block);
    }
    return undefined;
  }
}

/** Two counters of a pool, in units of 2^-128 and modulo 2^256 (at a tick with its clock, see Timed). */
type Words = [bigint, bigint, seconds?: number];
interface BeyondWords {
  below: (Words | undefined)[];
  above: (Words | undefined)[];
}
const numbers = ({ below, above }: BeyondWords): Beyond => {
  const value = (word: bigint) => Number(BigInt.asIntN(256, word)) / 2 ** 128;
  const all = (side: (Words | undefined)[]) => side.map((words): Timed | undefined => words && [value(words[0]), value(words[1]), words[2]]);
  return { below: all(below), above: all(above) };
};

type Call = { to: string; data: string };
type Read = (calls: Call[]) => Promise<(string | undefined)[]>;

/** Reads at a block (without: now); of a few pools now with the other calls of the app, through its provider's own batches. */
function reader(provider: BooksProvider, pools: number, blockTag?: number): Read {
  if (blockTag !== undefined || pools > FEW) return (calls) => (calls.length ? readMany((data) => provider.call({ to: MULTICALL3, data, ...(blockTag !== undefined ? { blockTag } : {}) }), calls) : Promise.resolve([]));
  return (calls) => Promise.all(calls.map((call) => provider.call(call).then((data) => (data === '0x' ? undefined : data), () => undefined)));
}

/** The 32-byte words of an answer. */
const wordsOf = (answer: string | undefined): bigint[] => (answer?.slice(2).match(/.{64}/g) ?? []).map((word) => BigInt(`0x${word}`));

/** The growth of a unit of liquidity up to the block read, for each pool. */
async function countersOf(read: Read, pools: readonly BookedPool[]): Promise<([bigint, bigint] | undefined)[]> {
  const answers = await read(
    pools.flatMap((pool): Call[] => {
      if (pool.style === 'v4') return [{ to: pool.stateView!, data: V4.encodeFunctionData('getFeeGrowthGlobals', [pool.address]) }];
      const names = isAlgebra(pool) ? (['totalFeeGrowth0Token', 'totalFeeGrowth1Token'] as const) : (['feeGrowthGlobal0X128', 'feeGrowthGlobal1X128'] as const);
      return names.map((name) => ({ to: pool.address, data: (isAlgebra(pool) ? ALGEBRA : V3).encodeFunctionData(name) }));
    }),
  );
  let at = 0;
  return pools.map((pool) => {
    // one answer of two words, or two answers of one
    const own = answers.slice(at, (at += pool.style === 'v4' ? 1 : 2));
    const words = own.some((answer) => answer === undefined) ? [] : own.flatMap(wordsOf);
    return words.length >= 2 ? [words[0]!, words[1]!] : undefined;
  });
}

const slotCall = (pool: BookedPool): Call =>
  pool.style === 'v4'
    ? { to: pool.stateView!, data: V4_TICKS.encodeFunctionData('getSlot0', [pool.address]) }
    : { to: pool.address, data: isAlgebra(pool) ? ALGEBRA_TICKS.encodeFunctionData('globalState') : V3_TICKS.encodeFunctionData('slot0') };
/** The tick of the price: the second word everywhere. */
const tickOf = (answer: string | undefined): number | undefined => {
  const word = wordsOf(answer)[1];
  return word === undefined ? undefined : Number(BigInt.asIntN(24, word));
};

/**
 * For each pool a few ticks in use on both sides of the price: the next ones beyond ±10 %, on a side without any the
 * last ones before that; undefined where a side has none. With several readers: in use at all of their blocks.
 */
async function boundsOf(reads: readonly Read[], pools: readonly BookedPool[]): Promise<(Bounds | undefined)[]> {
  const able = pools.map((pool) => (pool.tickSpacing ?? 0) > 0);
  const slots = await reads[0]!(pools.filter((_, index) => able[index]).map(slotCall));
  let at = 0;
  const looks = pools.map((pool, index) => {
    const tick = able[index] ? tickOf(slots[at++]) : undefined;
    if (tick === undefined) return undefined;
    // ticks from one bit of the bitmap to the next
    const spacing = pool.style === 'algebra' ? 1 : pool.tickSpacing!;
    const more = pool.style === 'algebra' ? WORDS_SINGLE : spacing < 10 ? WORDS_NARROW : WORDS;
    const word = (value: number) => Math.floor(value / spacing) >> 8;
    const [from, to] = [word(tick - AROUND) - more, word(tick + AROUND) + more];
    return { pool, spacing, tick, words: Array.from({ length: to - from + 1 }, (_, k) => from + k) };
  });
  const calls = looks.flatMap((look) =>
    look
      ? look.words.map((word) =>
          look.pool.style === 'v4'
            ? { to: look.pool.stateView!, data: V4_TICKS.encodeFunctionData('getTickBitmap', [look.pool.address, word]) }
            : { to: look.pool.address, data: isAlgebra(look.pool) ? ALGEBRA_TICKS.encodeFunctionData('tickTable', [word]) : V3_TICKS.encodeFunctionData('tickBitmap', [word]) },
        )
      : [],
  );
  const bitmaps = await Promise.all(reads.map((read) => read(calls)));
  at = 0;
  return looks.map((look) => {
    if (!look) return undefined;
    const used: number[] = [];
    for (const word of look.words) {
      const map = bitmaps.map((answers) => wordsOf(answers[at])[0] ?? 0n).reduce((both, own) => both & own);
      at++;
      for (let bit = 0; bit < 256 && map >> BigInt(bit) !== 0n; bit++) if ((map >> BigInt(bit)) & 1n) used.push((word * 256 + bit) * look.spacing);
    }
    // the nearest first; where all lie within ±10 % the outermost
    const side = (ticks: number[]) => {
      const off = (tick: number) => Math.abs(tick - look.tick);
      const beyond = ticks.filter((tick) => off(tick) >= AROUND).sort((a, b) => off(a) - off(b));
      const near = beyond.filter((tick) => off(tick) <= FAR);
      return (near.length ? near : beyond.length ? beyond : ticks.filter((tick) => off(tick) >= CLOSE).sort((a, b) => off(b) - off(a))).slice(0, TICKS);
    };
    const bounds = { below: side(used.filter((tick) => tick <= look.tick)), above: side(used.filter((tick) => tick > look.tick)) };
    return bounds.below.length && bounds.above.length ? bounds : undefined;
  });
}

/** For each pool what a unit of liquidity earned beyond its ticks up to the block read; undefined where the price was not between them. */
async function beyondOf(read: Read, pools: readonly BookedPool[], bounds: readonly (Bounds | undefined)[]): Promise<(BeyondWords | undefined)[]> {
  const asked = pools.flatMap((pool, index) => (bounds[index] ? [{ pool, ...bounds[index]! }] : []));
  if (!asked.length) return pools.map(() => undefined);
  const answers = await read(
    asked.flatMap(({ pool, below, above }) => [
      slotCall(pool),
      ...[...below, ...above].map((tick) =>
        pool.style === 'v4' ? { to: pool.stateView!, data: V4_TICKS.encodeFunctionData('getTickInfo', [pool.address, tick]) } : { to: pool.address, data: V3_TICKS.encodeFunctionData('ticks', [tick]) },
      ),
    ]),
  );
  let at = 0;
  return bounds.map((own) => {
    if (!own) return undefined;
    const tick = tickOf(answers[at++]);
    // (a tick counts what lies on its side the price is not on; the price beyond a tick: nothing to go by there)
    const side = (ticks: number[], beyond: (each: number) => boolean) => ticks.map((each) => (beyond(each) ? undefined : outsideOf(answers[at + ticks.indexOf(each)])));
    const below = side(own.below, (each) => tick === undefined || tick < each);
    at += own.below.length;
    const above = side(own.above, (each) => tick === undefined || tick >= each);
    at += own.above.length;
    return { below, above };
  });
}

/** What a pool counts beyond a tick in use. */
function outsideOf(answer: string | undefined): Words | undefined {
  const words = wordsOf(answer);
  if (words.length < 4 || words[0] === 0n) return undefined;
  // without a clock: Uniswap V4 (four words) and Algebra Integral (six, the neighbours of the tick before the counters)
  if (words.length === 4 || words.length === 6) return [words[words.length - 2]!, words[words.length - 1]!];
  // Slipstream (Aero) has the staked liquidity before the counters
  const from = words.length === 10 ? 3 : 2;
  return [words[from]!, words[from + 1]!, Number(words[words.length - 2]!)];
}

/** What a tick counted beyond it since a reading; `anew`: whether it was given up and used again in between (undefined: may be). */
interface Grown {
  pair: Pair;
  anew: boolean | undefined;
}

/**
 * Whether a tick below the price was given up and used again since `then`: its clock starts as if all time so far lay
 * below it, and its counters (`since`: less the pool's of then) as if all growth did. Without a clock that is only
 * certain where it cannot be.
 */
function startedAnew([since0, since1, seconds]: Timed, whole: Pair, then: number): boolean | undefined {
  if (seconds !== undefined) return seconds > then;
  const slack = 1.000001;
  return since0 >= 0 && since1 >= 0 && since0 <= whole[0] * slack && since1 <= whole[1] * slack ? undefined : false;
}

/**
 * The part of a growth that fell around the price: without what its ticks counted beyond them in the same time. The
 * nearest ones see the most, so of a side the tick that says most counts. Above the price a tick that started anew (at
 * zero) says too little, never too much. Below it says too much: left out; where none is certain, what at least two
 * say. Undefined if a side says nothing that can be.
 */
function around(whole: Pair, below: (Grown | undefined)[], above: (Grown | undefined)[], lost: Pair): Pair | undefined {
  const slack = [0, 1].map((k) => whole[k]! * 1e-6 + lost[k]!);
  const possible = (ticks: (Grown | undefined)[]) =>
    ticks.filter((tick): tick is Grown => tick !== undefined && [0, 1].every((k) => tick.pair[k]! >= -slack[k]! && tick.pair[k]! <= whole[k]! + slack[k]!));
  const each = (ticks: Grown[], pick: (...values: number[]) => number) => (ticks.length ? ([0, 1].map((k) => Math.max(0, pick(...ticks.map(({ pair }) => pair[k]!)))) as Pair) : undefined);
  const lower = possible(below).filter(({ anew }) => anew !== true);
  const certain = lower.filter(({ anew }) => anew === false);
  const under = certain.length ? each(certain, Math.max) : lower.length > 1 ? each(lower, Math.min) : undefined;
  const over = each(possible(above), Math.max);
  return under && over ? ([0, 1].map((k) => Math.max(0, whole[k]! - under[k]! - over[k]!)) as Pair) : undefined;
}
