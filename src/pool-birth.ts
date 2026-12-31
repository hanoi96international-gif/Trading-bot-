// The key of a Uniswap V4 pool (fee, tick spacing, hook) that neither its position manager nor a list names: it stands in
// the log of the pool's creation, and when that was GeckoTerminal says to the second, DexScreener by the first trade. On
// 31.12.2026 75 of the 186 pools of Uniswap V4 traded on X Layer were such ones, with 13.6 of 28.8 million $ a day: launch
// pads put the money in through a hook of their own, not through the position manager.
import { type Provider, getAddress } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import { type PoolKey, pairKey, poolIdOf } from './uniswap-v4.ts';

export const INITIALIZE = lazyInterface([
  'event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)',
]);
export const BIRTH = '0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438'; // the topic of Initialize
/** The node no longer has what so old a block is asked for. */
export const noHistory = (error: unknown): boolean => /archive|pruned|missing trie|history|not available/i.test(error instanceof Error ? error.message : String(error));

/** So many blocks one search of the logs spans: the app's node of every chain allows that (31.12.2026), X Layer's only a hundred. */
const SPAN = 900;
const SPANS: Readonly<Record<string, number>> = { '196': 100 };
/** The windows searched, in spans from the block of that time: DexScreener's first trade comes after the creation. */
const TURNS = [0, -1, -2, 1];

/** A server behind the address of a node may be some blocks behind the one that answered last: it refuses to search blocks it has not seen. */
export const LAG = 5;

type Blocks = Pick<Provider, 'getBlock'>;

/**
 * The newest block. Asked for as such, not by the number the node names for it: another server behind the same address may
 * not have that one yet, and its "no such block" passed for "too old, forgotten" (Ink, 31.12.2026: one search in eight).
 */
export async function newestBlock(provider: Blocks): Promise<{ number: number; timestamp: number }> {
  const block = await provider.getBlock('latest');
  if (!block) throw new Error('der Knoten nennt seinen neuesten Block nicht');
  return block;
}

/**
 * The block of a time (seconds), to half a minute. Narrowed from both sides: the pace of a chain changes (Base went from
 * 2 seconds a block to a fifth of that), an estimate from today's pace alone jumps to and fro. A block the node no longer
 * has counts as too old; where it has none of that time (`forgotten`), it is the oldest one it has.
 */
export async function blockAt(provider: Blocks, time: number, newest?: { number: number; timestamp: number }): Promise<{ block: number; forgotten?: true }> {
  const { number: head, timestamp: now } = newest ?? (await newestBlock(provider));
  const read = (block: number): Promise<number | undefined> =>
    provider.getBlock(block).then(
      (found) => found?.timestamp,
      (error) => {
        if (noHistory(error)) return undefined;
        throw error;
      },
    );
  if (time >= now) return { block: head };
  let above = { block: head, time: now };
  let below: { block: number; time?: number } = { block: 0 };
  let next = Math.max(1, head - 100_000);
  for (let step = 0; step < 60 && above.block - below.block > 1; step++) {
    const guess = Math.min(above.block - 1, Math.max(below.block + 1, next));
    const at = await read(guess);
    if (at !== undefined && Math.abs(at - time) <= 30) return { block: guess };
    if (at !== undefined && at > time) {
      const pace = (above.time - at) / (above.block - guess);
      above = { block: guess, time: at };
      next = guess - Math.ceil((at - time) / Math.max(pace, 0.01));
    } else below = { block: guess, time: at };
    // every other step in the middle: straight lines alone creep along where the pace changed
    if (below.block > 0 || next < 1) next = step % 2 || below.time === undefined ? Math.floor((above.block + below.block) / 2) : below.block + Math.round(((time - below.time) / (above.time - below.time)) * (above.block - below.block));
  }
  return { block: above.block, ...(below.block > 0 && below.time === undefined ? { forgotten: true as const } : {}) };
}

/** … where it has to be one of that time: a node without those blocks does not know what was in them. */
export async function blockThen(provider: Blocks, time: number, newest: { number: number; timestamp: number }): Promise<number> {
  const { block, forgotten } = await blockAt(provider, time, newest);
  if (forgotten) throw new Error('der Knoten hat die Blöcke jener Zeit nicht mehr (history)');
  return block;
}

/**
 * The key from the log of the creation, looked for around the time a source names (`createdAt`, ms); undefined where the
 * node answers and it is not there, throws where it does not know. The pool's id proves the key.
 */
export async function keyAtBirth(provider: Pick<Provider, 'getBlock' | 'getLogs'>, chainId: string, manager: string, poolId: string, createdAt: number): Promise<PoolKey | undefined> {
  const span = SPANS[chainId] ?? SPAN;
  const newest = await newestBlock(provider);
  const block = await blockThen(provider, createdAt / 1000, newest);
  for (const turn of TURNS) {
    const fromBlock = Math.max(1, block - Math.floor(span / 2) + turn * span);
    const toBlock = Math.min(newest.number - LAG, fromBlock + span - 1);
    if (fromBlock > toBlock) continue;
    const key = birthKey(poolId, manager, await provider.getLogs({ address: manager, topics: [BIRTH, poolId], fromBlock, toBlock }));
    if (key) return key;
  }
  return undefined;
}

/** The key the log of a pool's creation names, if it is among these. */
export function birthKey(poolId: string, manager: string, logs: readonly { address: string; topics: readonly string[]; data: string }[]): PoolKey | undefined {
  const log = logs.find(({ address, topics }) => address.toLowerCase() === manager.toLowerCase() && topics[0] === BIRTH && topics[1]?.toLowerCase() === poolId);
  const event = log && INITIALIZE.parseLog(log);
  const key = event && pairKey(getAddress(event.args.currency0), getAddress(event.args.currency1), Number(event.args.fee), Number(event.args.tickSpacing), event.args.hooks);
  return key && poolIdOf(key) === poolId ? key : undefined;
}
