// The pools of some tokens from the logs of their creation: Uniswap V4's pool manager and the factories of the V3-style
// DEXes name both tokens of every pool they make, so nothing is missed that a list of sources cuts off (DexScreener names
// 30 pools a token). How far a node lets one search differs (100 to 100,000 blocks a call); some keep no old logs. So
// each run reads what is new since the last one and then goes further back, as far as its number of calls reaches.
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
}

export const INITIALIZE = new Interface([
  'event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)',
]);
const TOPIC = INITIALIZE.getEvent('Initialize')!.topicHash;
const SPANS = [100_000, 50_000, 10_000, 1_000, 100];
const message = (error: unknown): string => `${error instanceof Error ? error.message : String(error)}`;
const tooFar = (error: unknown): boolean => /block range|spans \d+ blocks|range is too|limited to a|exceed|too many (results|logs)|query returned more/i.test(message(error));
/** The node no longer has what so old a block is asked for. */
export const noHistory = (error: unknown): boolean => /archive|pruned|missing trie|history|not available/i.test(message(error));
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The widest search the chain's node answers (its newest blocks); undefined: none. */
export async function widestSpan(provider: Provider, address: string): Promise<number | undefined> {
  const head = await provider.getBlockNumber();
  for (const span of SPANS) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await provider.getLogs({ address, topics: [TOPIC, `0x${'11'.repeat(32)}`], fromBlock: Math.max(1, head - span + 1), toBlock: head });
        return span;
      } catch (error) {
        if (tooFar(error) || noHistory(error)) break;
        await pause(1_000 * attempt);
      }
    }
  }
  return undefined;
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
}

/** The pools made of `tokens` in the blocks not searched yet, newest first; `reach` is what is searched now. */
export async function poolsFromLogs({ provider, manager, factories, tokens, span, reach, windows, atOnce = 4, waitMs = 1_500 }: LogSearch): Promise<{ pools: LoggedPool[]; reach: Reach }> {
  const head = await provider.getBlockNumber();
  const known: Reach = reach ? { ...reach } : { low: head + 1, high: head };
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
    for (let attempt = 1; ; attempt++) {
      try {
        const logs = (await Promise.all(searches.map((search) => provider.getLogs({ ...search, fromBlock, toBlock } as never)))).flat();
        for (const log of logs) {
          const v4 = manager !== undefined && log.address.toLowerCase() === manager.toLowerCase();
          if (v4 && log.topics[0] !== TOPIC) continue;
          const sides = (v4 ? log.topics.slice(2, 4) : log.topics.slice(1, 3)).map((topic) => `0x${topic.slice(26)}`.toLowerCase());
          // (a factory's event names the new pool last: Uniswap's, Aero's, Ramses' and Algebra's)
          const address = v4 ? log.topics[1]!.toLowerCase() : `0x${log.data.slice(-40)}`.toLowerCase();
          if (sides.length !== 2 || !sides.some((side) => wanted.has(side)) || (!v4 && (log.data.length < 66 || /^0x0{24}/.test(address)))) continue;
          found.set(address, { address, tokens: [sides[0]!, sides[1]!] });
        }
        outcome[index] = 'read';
        return;
      } catch (error) {
        if (noHistory(error)) {
          outcome[index] = 'none';
          return;
        }
        if (attempt >= 4) {
          outcome[index] = 'failed';
          return;
        }
        await pause(waitMs * attempt);
      }
    }
  };
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      while (next < parts.length) await readPart(next++);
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
  return { pools: [...found.values()], reach: known };
}
