// The pools of some tokens from the logs of their creation: Uniswap V4's pool manager and the factories of the V3-style
// DEXes name both tokens of every pool they make, so nothing is missed that a list of sources cuts off (DexScreener names
// 30 pools a token). How far a node lets one search differs (100 to 100,000 blocks a call); some keep no old logs. So
// each run reads what is new since the last one and then goes further back, as far as its number of calls reaches. What a
// node threw away between two runs (BNB Chain keeps 75 minutes) is left behind and counted, a node that counts the requests
// (HyperEVM) is asked slowly.
import { Interface, type Provider, zeroPadValue } from 'ethers';

/** The blocks a chain was searched in. */
export interface Reach {
  low: number;
  high: number;
  /** The node gives nothing older, or the chain's start is reached. */
  done?: boolean;
}

export interface LoggedPool {
  /** Pool contract, or the pool id of a Uniswap V4 pool (small letters). */
  address: string;
  tokens: [string, string];
  /** The tick spacing of a Uniswap V4 pool, which its creation names and hardly anybody else. */
  spacing?: number;
}

export const INITIALIZE = new Interface([
  'event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)',
]);
const TOPIC = INITIALIZE.getEvent('Initialize')!.topicHash;
const SPANS = [100_000, 50_000, 10_000, 1_000, 100];
const message = (error: unknown): string => `${error instanceof Error ? error.message : String(error)}`;
const tooFar = (error: unknown): boolean => /block range|spans \d+ blocks|ranges? over \d+ blocks|range (is )?too|limited to a|exceed|too many (results|logs)|query returned more/i.test(message(error));
/** The node no longer has what so old a block is asked for. */
export const noHistory = (error: unknown): boolean => /archive|pruned|missing trie|history|not available/i.test(message(error));
/** The node counts the requests of this address. */
const limited = (error: unknown): boolean => /rate.?limit|(request|usage) limit|too many requests|\b429\b/i.test(message(error));
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Lets every request through until the node says that it counts them, then one at a time with a pause between, longer if it still does. */
class Pace {
  private gap = 0;
  private free = 0;
  private slowedAt = -Infinity;

  constructor(private readonly firstMs: number) {}

  /** Waits for its turn; what it returns goes to `slower`. */
  async turn(): Promise<number> {
    if (this.gap) {
      const now = performance.now();
      const at = Math.max(now, this.free);
      this.free = at + this.gap;
      if (at > now) await pause(at - now);
    }
    return performance.now();
  }

  /** The request of this turn was refused. (Those sent before the last slowing down say nothing new.) */
  slower(turn: number): void {
    if (turn < this.slowedAt) return;
    this.gap = this.gap ? Math.min(this.gap * 1.5, this.firstMs * 40) : this.firstMs;
    this.slowedAt = performance.now();
    this.free = Math.max(this.free, this.slowedAt + 4 * this.gap);
  }
}

/**
 * The widest search the chain's node answers (its newest blocks). Throws, with what the node said last, while it refuses
 * to be asked and where even the smallest search gets nothing: that is no "this chain has no logs" but another node that
 * stands in for a moment and gives none (29.12.2026: BNB Chain was left out of a run without a word). So it is asked
 * again after a while, longer in all than the app leaves a busy node alone (two minutes).
 */
export async function widestSpan(provider: Provider, address: string, waitMs = 1_000, rounds = 3): Promise<number> {
  let last: unknown;
  for (let round = 1; round <= rounds; round++) {
    if (round > 1) await pause(45 * waitMs * (round - 1));
    const head = await provider.getBlockNumber();
    for (const span of SPANS) {
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await provider.getLogs({ address, topics: [TOPIC, `0x${'11'.repeat(32)}`], fromBlock: Math.max(1, head - span + 1), toBlock: head });
          return span;
        } catch (error) {
          last = error;
          if (tooFar(error) || noHistory(error)) break;
          // (says nothing about the span: a smaller one would only mean ten times as many requests)
          if (limited(error) && attempt === 3) throw error;
          await pause((limited(error) ? 4 : 1) * waitMs * attempt);
        }
      }
    }
  }
  throw new Error(`der Knoten gibt keine Logs her: ${message(last)}`);
}

/**
 * The one node of a chain whose logs are searched, and how far one search reaches there: each of `alone` is asked by
 * itself, the widest counts (the first of equals). Asked in turns like everything else, a chain gave what the busy one
 * and its stand-ins had in common: of Base 100 blocks a search on 31.12.2026, so nothing of the day was read, while one
 * of its nodes allows 50,000. Where none answers at once, `usual` is asked with patience.
 */
export async function logNodeOf(usual: Provider, alone: readonly Provider[], address: string, waitMs = 1_000): Promise<{ provider: Provider; span: number }> {
  const answers = await Promise.all(alone.map((provider) => widestSpan(provider, address, waitMs, 1).then((span) => ({ provider, span }), () => undefined)));
  const best = answers.reduce((most, answer) => (answer && answer.span > (most?.span ?? 0) ? answer : most), undefined);
  return best ?? { provider: usual, span: await widestSpan(usual, address, waitMs) };
}

export interface LogSearch {
  provider: Provider;
  /** Uniswap V4's pool manager and the factories of the V3-style DEXes; one of the two at least. */
  manager?: string;
  factories: readonly string[];
  tokens: readonly string[];
  span: number;
  reach?: Reach;
  /** So many windows at most in one run. */
  windows: number;
  atOnce?: number;
  /** A search that failed is tried again after this long, then twice and three times as long (ms). */
  waitMs?: number;
  /** From then on (Date.now) nothing more is asked: a node that lets through five searches a minute would take hours. */
  until?: number;
}

export interface LogsFound {
  pools: LoggedPool[];
  reach: Reach;
  /** The newest block when it began: a `reach.high` below it means that some of the new blocks are still to be read. */
  head: number;
  /** So many blocks since the last run the node no longer has: what was made in them only the other sources name. */
  lost?: number;
  /** The first answer that was none. */
  trouble?: string;
}

/** The pools made of `tokens` in the blocks not searched yet, newest first; `reach` is what is searched now. */
export async function poolsFromLogs({ provider, manager, factories, tokens, span, reach, windows, atOnce = 4, waitMs = 1_500, until = Infinity }: LogSearch): Promise<LogsFound> {
  const head = await provider.getBlockNumber();
  const known: Reach = reach ? { ...reach } : { low: head + 1, high: head };
  const pace = new Pace(waitMs / 6);
  let trouble: string | undefined;
  let lost: number | undefined;
  /** Asks again unless the node says that it has nothing so old; throws what it said last. */
  const ask = async (search: object): Promise<{ address: string; topics: readonly string[]; data: string }[]> => {
    for (let [failed, refused] = [0, 0]; ; ) {
      const turn = await pace.turn();
      if (Date.now() >= until) throw new Error(trouble ?? 'keine Zeit mehr');
      try {
        return await provider.getLogs(search as never);
      } catch (error) {
        if (!noHistory(error)) {
          if (limited(error)) {
            pace.slower(turn);
            trouble ??= message(error);
            if (++refused < 12) continue;
          } else if (++failed < 4) {
            await pause(waitMs * failed);
            continue;
          }
        }
        trouble ??= message(error);
        throw error;
      }
    }
  };

  // between two runs the node may have thrown away the first of the new blocks. They would be asked for in every run from
  // now on, and nothing after them: the search goes on at the oldest block it still has
  if (reach && known.high < head) {
    const has = async (block: number): Promise<boolean> => {
      try {
        await ask({ address: manager ?? factories[0], topics: [TOPIC], fromBlock: block, toBlock: block });
        return true;
      } catch (error) {
        if (noHistory(error)) return false;
        throw error;
      }
    };
    try {
      if (!(await has(known.high + 1)) && (await has(head))) {
        const step = Math.max(1, Math.floor(span / 20));
        let [kept, gone] = [0, Math.ceil((head - known.high) / step)]; // steps back from the newest block
        while (gone - kept > 1) {
          const middle = Math.floor((kept + gone) / 2);
          if (await has(head - middle * step)) kept = middle;
          else gone = middle;
        }
        // (a step less: the chain goes on while this reads)
        const from = head - Math.max(0, kept - 1) * step;
        lost = from - 1 - known.high;
        known.high = from - 1;
        known.done = true;
        trouble = undefined;
      }
    } catch {
      // asked again below, piece by piece
    }
  }
  const parts: { from: number; to: number; newer: boolean }[] = [];
  // what is new first, the oldest of it first: a run cut short leaves no gap
  for (let from = known.high + 1; from <= head && parts.length < windows; from += span) parts.push({ from, to: Math.min(head, from + span - 1), newer: true });
  for (let to = known.low - 1; to > 0 && !known.done && parts.length < windows; to -= span) parts.push({ from: Math.max(1, to - span + 1), to, newer: false });
  const pads = tokens.map((token) => zeroPadValue(token, 32));
  const wanted = new Set(tokens.map((token) => token.toLowerCase()));
  const found = new Map<string, LoggedPool>();
  const outcome: ('read' | 'none' | 'failed')[] = [];
  let next = 0;
  const readPart = async (index: number): Promise<void> => {
    const { from: fromBlock, to: toBlock } = parts[index]!;
    const all = [...(manager ? [manager] : []), ...factories];
    const searches = [
      { address: all, topics: [null, null, pads] },
      ...(manager ? [{ address: manager, topics: [TOPIC, null, null, pads] }] : []),
      ...(factories.length ? [{ address: [...factories], topics: [null, pads] }] : []),
    ];
    try {
      const logs = (await Promise.all(searches.map((search) => ask({ ...search, fromBlock, toBlock })))).flat();
      for (const log of logs) {
        const v4 = manager !== undefined && log.address.toLowerCase() === manager.toLowerCase();
        if (v4 && log.topics[0] !== TOPIC) continue;
        const sides = (v4 ? log.topics.slice(2, 4) : log.topics.slice(1, 3)).map((topic) => `0x${topic.slice(26)}`.toLowerCase());
        // (a factory's event names the new pool last: Uniswap's, Aero's, Ramses' and Algebra's)
        const address = v4 ? log.topics[1]!.toLowerCase() : `0x${log.data.slice(-40)}`.toLowerCase();
        if (sides.length !== 2 || !sides.some((side) => wanted.has(side)) || (!v4 && (log.data.length < 66 || /^0x0{24}/.test(address)))) continue;
        const spacing = v4 && log.data.length > 130 ? Number(INITIALIZE.parseLog({ topics: [...log.topics], data: log.data })?.args.tickSpacing) : 0;
        found.set(address, { address, tokens: [sides[0]!, sides[1]!], ...(spacing > 0 ? { spacing } : {}) });
      }
      outcome[index] = 'read';
    } catch (error) {
      outcome[index] = noHistory(error) ? 'none' : 'failed';
    }
  };
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      while (next < parts.length && Date.now() < until) await readPart(next++);
    }),
  );
  // only an unbroken stretch counts as searched: the rest is asked for again
  for (const newer of [true, false]) {
    for (const [index, part] of parts.entries()) {
      if (part.newer !== newer) continue;
      if (outcome[index] !== 'read') {
        if (!newer && outcome[index] === 'none') known.done = true;
        break;
      }
      if (newer) known.high = part.to;
      else known.low = part.from;
      if (known.low <= 1) known.done = true;
    }
  }
  return { pools: [...found.values()], reach: known, head, ...(lost ? { lost } : {}), ...(trouble ? { trouble } : {}) };
}
