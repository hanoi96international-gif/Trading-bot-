// Every pool ever made of a token, from the logs of its creation: piece by piece, and never a gap that counts as searched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type Provider, id, zeroPadValue } from 'ethers';
import { INITIALIZE, type Reach, poolsFromLogs, widestSpan } from '../scripts/pool-logs.ts';

const TOKEN = '0xe7e553cd128f0011777323a0b44a7b96ea1cb540';
const USDG = '0xe343167631d89b6ffc58b88d6b7fb0228795491d';
const MANAGER = `0x${'4a'.repeat(20)}`;
const FACTORY = `0x${'fa'.repeat(20)}`;
const TOPIC = INITIALIZE.getEvent('Initialize')!.topicHash;
const pad = (address: string) => zeroPadValue(address, 32);
interface Log { block: number; address: string; topics: string[]; data: string }
const v4 = (block: number, poolId: string, a = USDG, b = TOKEN): Log => ({ block, address: MANAGER, topics: [TOPIC, poolId, pad(a), pad(b)], data: '0x' });
const v3 = (block: number, pool: string, a = USDG, b = TOKEN): Log => ({ block, address: FACTORY, topics: [id('PoolCreated(address,address,uint24,int24,address)'), pad(a), pad(b), pad('0x01'.padEnd(42, '0'))], data: `0x${'00'.repeat(31)}0a${pad(pool).slice(2)}` });

/** A node with these logs that lets a search have `span` blocks and keeps logs from `oldest` on. */
function node(head: () => number, logs: Log[], { span = 1_000, oldest = 0, fail = () => false }: { span?: number; oldest?: number; fail?: (from: number) => boolean } = {}): Provider {
  return {
    getBlockNumber: async () => head(),
    getLogs: async ({ address, topics, fromBlock, toBlock }: { address: string | string[]; topics: (string | string[] | null)[]; fromBlock: number; toBlock: number }) => {
      if (toBlock - fromBlock + 1 > span) throw new Error(`exceed maximum block range: ${span}`);
      if (fromBlock < oldest) throw new Error('Archive requests require a personal token');
      if (fail(fromBlock)) throw new Error('rate limited');
      const of = [address].flat().map((entry) => entry.toLowerCase());
      return logs.filter((log) => log.block >= fromBlock && log.block <= toBlock && of.includes(log.address) && topics.every((wanted, place) => wanted === null || [wanted].flat().includes(log.topics[place]!)));
    },
  } as unknown as Provider;
}
const search = { manager: MANAGER, factories: [FACTORY], tokens: [TOKEN], waitMs: 1 };
const [ONE, TWO, THREE] = ['1', '2', '3'].map((digit) => `0x${digit.repeat(64)}`) as [string, string, string];
const PLAIN = `0x${'77'.repeat(20)}`;

test('logs: pools of Uniswap V4 and of the V3 factories, whichever side the token is on', async () => {
  const provider = node(() => 5_000, [v4(4_900, ONE), v4(4_800, TWO, TOKEN, USDG), v3(4_700, PLAIN), v4(4_600, THREE, USDG, MANAGER)]);
  assert.equal(await widestSpan(provider, MANAGER), 1_000);
  const { pools, reach } = await poolsFromLogs({ ...search, provider, span: 1_000, windows: 2 });
  assert.deepEqual(pools.map((pool) => pool.address).sort(), [ONE, TWO, PLAIN].sort());
  assert.deepEqual(pools.find((pool) => pool.address === PLAIN)!.tokens, [USDG, TOKEN]);
  assert.deepEqual(reach, { low: 3_001, high: 5_000 });
});

test('logs: each run reads what is new, then goes further back until nothing is left', async () => {
  let head = 5_000;
  const provider = node(() => head, [v4(1_500, ONE), v4(5_600, TWO), v4(200, THREE)], { oldest: 1_001 });
  let state: Reach | undefined;
  const run = async (windows: number) => {
    const { pools, reach } = await poolsFromLogs({ ...search, provider, span: 1_000, windows, reach: state });
    state = reach;
    return pools.map((pool) => pool.address);
  };
  assert.deepEqual(await run(2), []);
  head = 6_100;
  assert.deepEqual(await run(3), [TWO], 'zuerst das Neue (zwei Stücke), dann eines weiter zurück');
  assert.deepEqual(state, { low: 2_001, high: 6_100 });
  assert.deepEqual(await run(5), [ONE]);
  assert.deepEqual(state, { low: 1_001, high: 6_100, done: true }, 'Älteres gibt der Knoten nicht her');
  assert.deepEqual(await run(5), []);
});

test('logs: a piece the node did not answer is asked for again next time', async () => {
  let broken = true;
  const provider = node(() => 5_000, [v4(3_500, ONE), v4(1_500, TWO)], { fail: (from) => broken && from === 3_001 });
  const first = await poolsFromLogs({ ...search, provider, span: 1_000, windows: 5 });
  assert.deepEqual(first.pools.map((pool) => pool.address), [TWO]);
  assert.deepEqual(first.reach, { low: 4_001, high: 5_000 }, 'nur der lückenlose Teil gilt als gelesen');
  broken = false;
  const second = await poolsFromLogs({ ...search, provider, span: 1_000, windows: 5, reach: first.reach });
  assert.deepEqual(second.pools.map((pool) => pool.address).sort(), [ONE, TWO].sort());
  assert.deepEqual(second.reach, { low: 1, high: 5_000, done: true });
});
