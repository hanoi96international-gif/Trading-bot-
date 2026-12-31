// Every pool ever made of a token, from the logs of its creation: piece by piece, and never a gap that counts as searched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type Provider, id, zeroPadValue } from 'ethers';
import { type Reach, logNodeOf, poolsFromLogs, widestSpan } from '../scripts/pool-logs.ts';
import { INITIALIZE } from '../src/pool-birth.ts';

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

test('logs: the tick spacing of a Uniswap V4 pool comes with it, hardly anybody else names it', async () => {
  const { data, topics } = INITIALIZE.encodeEventLog('Initialize', [ONE, USDG, TOKEN, 8_388_608, 200, `0x${'0c'.repeat(20)}`, 2n ** 96n, -5]);
  const provider = node(() => 1_000, [{ block: 900, address: MANAGER, topics: topics as string[], data }, v3(800, PLAIN)]);
  const { pools } = await poolsFromLogs({ ...search, provider, span: 1_000, windows: 1 });
  assert.deepEqual(new Map(pools.map((pool) => [pool.address, pool.spacing])), new Map([[ONE, 200], [PLAIN, undefined]]));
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

test('logs: what the node threw away since the last run is left behind, not asked for in every run again', async () => {
  // BNB Chain: a node that keeps 10,000 blocks, runs that are hours apart. Asked piece by piece from the oldest on, the
  // first piece is gone every time (27.12.2026: two days without a single new pool, and no word of it)
  let head = 100_000;
  const logs = [v4(97_500, ONE), v4(498_700, TWO), v4(500_000, THREE)];
  const provider = {
    getBlockNumber: async () => head,
    getLogs: (search: never) => node(() => head, logs, { oldest: head - 2_000 }).getLogs(search),
  } as unknown as Provider;
  const first = await poolsFromLogs({ ...search, provider, span: 1_000, windows: 5 });
  assert.equal(first.reach.high, 100_000);
  head = 500_000;
  const second = await poolsFromLogs({ ...search, provider, span: 1_000, windows: 5, reach: first.reach });
  assert.deepEqual(second.pools.map((pool) => pool.address).sort(), [TWO, THREE].sort(), 'was der Knoten noch hat, wird gelesen');
  assert.equal(second.reach.high, 500_000);
  assert.ok(second.lost! > 390_000 && second.lost! < 400_000, `verloren: ${second.lost}`);
  head = 500_900;
  const third = await poolsFromLogs({ ...search, provider, span: 1_000, windows: 5, reach: second.reach });
  assert.equal(third.reach.high, 500_900);
  assert.equal(third.lost, undefined);
});

test('logs: a node that gives nothing at all has not lost anything', async () => {
  const provider = node(() => 9_000, [v4(5_500, ONE)], { oldest: Infinity });
  const { pools, reach, lost, trouble } = await poolsFromLogs({ ...search, provider, span: 1_000, windows: 5, reach: { low: 4_000, high: 5_000 } });
  assert.deepEqual([pools, reach.high, lost], [[], 5_000, undefined], 'nächstes Mal wieder ab dort');
  assert.match(trouble!, /Archive/);
});

test('logs: a node that counts the requests is asked slowly instead of not at all', async () => {
  // HyperEVM answered "rate limited" to four at once and was given up in every run
  const logs = [v4(1_500, ONE), v4(7_200, TWO)];
  const plain = node(() => 8_000, logs);
  let [last, refused] = [0, 0];
  const provider = {
    getBlockNumber: async () => 8_000,
    getLogs: async (search: never) => {
      const now = performance.now();
      if (now - last < 4) {
        refused++;
        throw new Error('rate limited');
      }
      last = now;
      return plain.getLogs(search);
    },
  } as unknown as Provider;
  const { pools, reach } = await poolsFromLogs({ ...search, provider, span: 1_000, windows: 10, waitMs: 12 });
  assert.deepEqual(pools.map((pool) => pool.address).sort(), [ONE, TWO].sort());
  assert.deepEqual(reach, { low: 1, high: 8_000, done: true });
  assert.ok(refused > 0, 'der Knoten hat wirklich gebremst');
});

test('logs: a node that lets hardly anything through does not hold up the run', async () => {
  const provider = node(() => 90_000, [v4(89_500, ONE)], { fail: (from) => from < 89_001 });
  const started = Date.now();
  const { reach, head, trouble } = await poolsFromLogs({ ...search, provider, span: 1_000, windows: 80, waitMs: 60, until: started + 400, reach: { low: 80_000, high: 88_000 } });
  assert.ok(Date.now() - started < 1_500, `${Date.now() - started} ms`);
  assert.deepEqual([reach.high, head], [88_000, 90_000], 'nächstes Mal wieder ab dort');
  assert.match(trouble!, /rate limited/);
});

test('logs: how much a node lets one search, in the words of each', async () => {
  for (const words of ['requested range too large', 'query exceeds max block range 1000', 'exceed maximum block range: 1000', 'eth_getLogs is limited to a 1,000 range', 'ranges over 1000 blocks are not supported on free plan']) {
    const provider = { getBlockNumber: async () => 500_000, getLogs: async ({ fromBlock, toBlock }: { fromBlock: number; toBlock: number }) => {
      if (toBlock - fromBlock + 1 > 1_000) throw new Error(words);
      return [];
    } } as unknown as Provider;
    const started = Date.now();
    assert.equal(await widestSpan(provider, MANAGER), 1_000);
    assert.ok(Date.now() - started < 500, `„${words}“ ist eine Antwort, kein Aussetzer`);
  }
});

test('logs: a node that refuses to be asked does not make the search ten times as long', async () => {
  let asked = 0;
  const provider = { getBlockNumber: async () => 500_000, getLogs: async () => {
    asked++;
    throw new Error('rate limited');
  } } as unknown as Provider;
  await assert.rejects(widestSpan(provider, MANAGER, 1), /rate limited/);
  assert.equal(asked, 3);
});

test('logs: each node of a chain is asked by itself, and the one that lets the widest search is searched', async () => {
  // Base on 31.12.2026: one node counts the requests, one gives a hundred blocks, one fifty thousand, one has a daily limit
  const counts = new Map<Provider, number>();
  const answers = (span: number, words = 'exceed maximum block range') => {
    const provider = { getBlockNumber: async () => 500_000, getLogs: async ({ fromBlock, toBlock }: { fromBlock: number; toBlock: number }) => {
      counts.set(provider, (counts.get(provider) ?? 0) + 1);
      if (toBlock - fromBlock + 1 > span) throw new Error(words);
      return [];
    } } as unknown as Provider;
    return provider;
  };
  const busy = answers(0, 'request limit reached');
  const [narrow, wide, twin, spent, none] = [answers(100, 'ranges over 100 blocks are not supported on free plan'), answers(50_000), answers(50_000), answers(0, "You've reached the usage limit for your current plan."), answers(0, 'limit exceeded')];
  assert.deepEqual(await logNodeOf(busy, [busy, narrow, wide, twin, spent, none], MANAGER, 1), { provider: wide, span: 50_000 });
  // (nobody is asked for longer than it takes to know: the others wait for it)
  assert.deepEqual([busy, narrow, wide, twin, spent, none].map((provider) => counts.get(provider)), [3, 5, 2, 2, 3, 5]);
  // none answers at once: the usual one, asked again after a while
  let asked = 0;
  const later = { ...busy, getLogs: async () => {
    if (++asked < 9) throw new Error('limit exceeded');
    return [];
  } } as unknown as Provider;
  const patient = await logNodeOf(later, [busy, spent], MANAGER, 1);
  assert.deepEqual([patient.provider === later, patient.span], [true, 1_000]);
  await assert.rejects(logNodeOf(busy, [busy], MANAGER, 1), /request limit reached/);
});

test('logs: a node standing in that gives no logs at all is not the end of the chain', async () => {
  // BNB Chain, 29.12.2026: the node was busy, the next one says "limit exceeded" to every search, however small
  let asked = 0;
  const standing = (answersFrom: number) => ({ getBlockNumber: async () => 500_000, getLogs: async ({ fromBlock, toBlock }: { fromBlock: number; toBlock: number }) => {
    if (++asked < answersFrom) throw new Error('limit exceeded');
    if (toBlock - fromBlock + 1 > 10_000) throw new Error('Archive requests require a personal token');
    return [];
  } }) as unknown as Provider;
  assert.equal(await widestSpan(standing(7), MANAGER, 1), 10_000, 'der eigene Knoten antwortet wieder');
  asked = 0;
  await assert.rejects(widestSpan(standing(Infinity), MANAGER, 1), /keine Logs her: limit exceeded/, 'das wird gesagt, nicht verschwiegen');
  assert.equal(asked, 15);
});
