// The key of a Uniswap V4 pool (fee, tick spacing, hook) that no position manager and no source names: it stands in the
// log of the pool's creation. Where that is, the time of its first trade says roughly; else the state of the chain does:
// halving the blocks between those that know the pool and those that do not takes some 20 to 27 calls. Public nodes
// differ in what they still know of the past, so several are asked. For scripts/pool-verzeichnis.ts.
import { Contract, type Provider, isError, toQuantity } from 'ethers';
import { PostRpcProvider } from '../src/app/platform.ts';
import { dexContracts } from '../src/dexes.ts';
import { BIRTH, LAG, birthKey, blockThen, newestBlock } from '../src/pool-birth.ts';
import type { PoolKey } from '../src/uniswap-v4.ts';
import { nodesOf, post, providerOf } from './finder-list.ts';
import { logNodeOf } from './pool-logs.ts';

/** Public nodes that know more of the past than a chain's usual one, asked after it, and the span they allow (27.12.2026). */
const PAST_NODES: Record<string, { url: string; span: number }> = {
  '1': { url: 'https://rpc.mevblocker.io', span: 10_000 },
  '8453': { url: 'https://mainnet.base.org', span: 2_000 },
};

export interface PastNode {
  provider: Pick<Provider, 'getLogs' | 'getBlock' | 'getBlockNumber'>;
  /** So many blocks one search of its logs may span. */
  span: number;
  /** The pool has a price at this block. Throws where the node does not say. */
  liveAt: (poolId: string, block: number) => Promise<boolean>;
  /** The logs of one block from its receipts: some nodes give those where they refuse a search of old logs. */
  logsOf: (block: number) => Promise<readonly PlainLog[]>;
}
type PlainLog = { address: string; topics: readonly string[]; data: string };

/** The nodes to ask for the past of a chain. They are their own: one that refuses an old block is left alone for a while. */
export async function pastNodesOf(chainId: string, manager: string): Promise<PastNode[]> {
  const usual = providerOf(chainId);
  const past = PAST_NODES[chainId];
  const older = past && new PostRpcProvider(past.url, post as never, BigInt(chainId));
  const readers = [
    // (what a chain's nodes say of its state they say in turns, its logs the one that gives most of them)
    { provider: usual, logs: await logNodeOf(usual, nodesOf(chainId), manager).catch(() => ({ provider: usual, span: 900 })) },
    ...(older ? [{ provider: older, logs: { provider: older, span: past.span } }] : []),
  ];
  return readers.map(({ provider, logs }) => {
    const view = new Contract(dexContracts('uniswap-v4', chainId)!.stateView!, ['function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24, uint24, uint24)'], provider);
    return {
      ...logs,
      liveAt: async (poolId, block) => {
        try {
          return ((await view.getSlot0!(poolId, { blockTag: block })).sqrtPriceX96 as bigint) > 0n;
        } catch (error) {
          // before this contract was there, there was no pool either
          if (isError(error, 'BAD_DATA') && error.value === '0x') return false;
          throw error;
        }
      },
      logsOf: async (block) => ((await provider.send('eth_getBlockReceipts', [toQuantity(block)])) as { logs: PlainLog[] }[]).flatMap((receipt) => receipt.logs),
    } satisfies PastNode;
  });
}

export interface KeySearch {
  poolId: string;
  /** Uniswap V4's pool manager. */
  manager: string;
  /** In the order they are asked. */
  nodes: readonly PastNode[];
  /** When a source says the pool began (seconds): mostly its first trade, some minutes after its creation. */
  since?: number;
}

/** The blocks (more than `after`, no more than `width`) in which `liveAt` turns true; undefined where it is not true at the head. */
export async function birthOf(liveAt: (block: number) => Promise<boolean>, head: number, width: number, after = 0): Promise<{ from: number; to: number } | undefined> {
  if (!(await liveAt(head))) return undefined;
  let [from, to] = [after, head];
  while (to - from > width) {
    const middle = Math.floor((from + to) / 2);
    if (await liveAt(middle)) to = middle;
    else from = middle;
  }
  return { from: from + 1, to };
}

/** Undefined where the nodes answered and it is not to be found; throws where the last of them did not answer. */
export async function keyFromPast({ poolId, manager, nodes, since }: KeySearch): Promise<PoolKey | undefined> {
  let problem: unknown;
  /** Each node's answer in turn until one has any. */
  const first = async <T>(ask: (node: PastNode) => Promise<T | undefined>): Promise<T | undefined> => {
    for (const node of nodes) {
      try {
        const answer = await ask(node);
        problem = undefined;
        if (answer !== undefined) return answer;
      } catch (error) {
        problem = error;
      }
    }
    return undefined;
  };
  const search = async (provider: PastNode['provider'], from: number, to: number): Promise<PoolKey | undefined> =>
    keyIn(await provider.getLogs({ address: manager, topics: [BIRTH, poolId], fromBlock: Math.max(1, from), toBlock: to }));
  const keyIn = (logs: readonly PlainLog[]): PoolKey | undefined => birthKey(poolId, manager, logs);
  // around the first trade; the creation comes before it, so rather in the blocks before
  const around = (turns: readonly number[]): Promise<PoolKey | undefined> =>
    first(async ({ provider, span }) => {
      const newest = await newestBlock(provider);
      const [head, block] = [newest.number - LAG, await blockThen(provider, since!, newest)];
      for (const turn of turns) {
        const from = block + turn * span - Math.floor(span * 0.8);
        if (from > head || from + span <= 1) continue;
        const key = await search(provider, from, Math.min(head, from + span - 1));
        if (key) return key;
      }
      return undefined;
    });
  const near = since ? await around([0, -1, -2, 1]) : undefined;
  if (near) return near;
  // one node may know the state of then and another one its logs
  const width = Math.min(...nodes.map(({ span }) => span));
  const birth = await first(async ({ provider, liveAt }) => birthOf((block) => liveAt(poolId, block), await provider.getBlockNumber(), width));
  const key =
    birth &&
    ((await first(({ provider }) => search(provider, birth.from, birth.to))) ??
      (await first(async ({ liveAt, logsOf }) => {
        const block = await birthOf((at) => liveAt(poolId, at), birth.to, 1, birth.from - 1);
        return block && keyIn(await logsOf(block.to));
      })));
  if (key) return key;
  // no node says when the pool began: further back from the first trade (some pools wait for it for weeks)
  const far = since && !birth ? await around(Array.from({ length: 40 }, (_, turn) => -3 - turn)) : undefined;
  if (!far && problem) throw problem;
  return far;
}
