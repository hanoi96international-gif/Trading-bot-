// The key of a Uniswap V4 pool out of the past of its chain, with nodes that know only parts of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AbiCoder, zeroPadValue } from 'ethers';
import { type PastNode, birthOf, keyFromPast } from '../scripts/pool-keys.ts';
import { INITIALIZE, birthKey, blockAt, keyAtBirth } from '../src/pool-birth.ts';
import { pairKey, poolIdOf } from '../src/uniswap-v4.ts';

const MANAGER = '0x498581ff718922c3f8e6a244956af099b2652b2b';
const KEY = pairKey('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', '0xe908475f8beb7a138b0dc6eb5a05cb27068ffb9a', 0x800000, 5, '0xA4e6f5500E88691fDCB289Aa0E99067481434880');
const ID = poolIdOf(KEY).toLowerCase();
const HEAD = 76_000_000;
/** The chain sped up at block 50,000,000: from 2 seconds a block to a fifth of a second. */
const TURN = 50_000_000;
const timeOf = (block: number): number => (block < TURN ? 2 * block : 2 * TURN + Math.floor((block - TURN) / 5));
const BORN = 58_345_678;
const LOG = {
  address: MANAGER,
  topics: [INITIALIZE.getEvent('Initialize')!.topicHash, ID, zeroPadValue(KEY.currency0, 32), zeroPadValue(KEY.currency1, 32)],
  data: AbiCoder.defaultAbiCoder().encode(['uint24', 'int24', 'address', 'uint160', 'int24'], [KEY.fee, KEY.tickSpacing, KEY.hooks, 2n ** 96n, 0]),
};
const refuses = async (): Promise<never> => {
  throw new Error('HTTP 403: Archive requests require a personal token');
};

interface Knows {
  /** The oldest block it has. */
  blocks?: number;
  logs?: boolean;
  state?: boolean;
  receipts?: boolean;
}
function node({ blocks = 0, logs, state, receipts }: Knows, asked: string[] = []): PastNode {
  return {
    span: 50_000,
    provider: {
      getBlockNumber: async () => HEAD,
      getBlock: async (tag: number | 'latest') => {
        asked.push('block');
        const block = tag === 'latest' ? HEAD : tag;
        return block < blocks ? refuses() : { number: block, timestamp: timeOf(block) };
      },
      getLogs: async ({ fromBlock, toBlock }: { fromBlock: number; toBlock: number }) => {
        asked.push('logs');
        assert.ok(toBlock - fromBlock < 50_000 && fromBlock >= 1 && toBlock <= HEAD, `${fromBlock} bis ${toBlock}`);
        return logs ? (fromBlock <= BORN && BORN <= toBlock ? [LOG] : []) : refuses();
      },
    } as never,
    liveAt: async (id, block) => (state ? id === ID && block >= BORN : refuses()),
    logsOf: async (block) => (receipts ? (block === BORN ? [{ ...LOG, topics: ['0x12'] }, LOG] : []) : refuses()),
  };
}
const find = (nodes: PastNode[], since?: number) => keyFromPast({ poolId: ID, manager: MANAGER, nodes, ...(since ? { since } : {}) });

test('the block of a time is found although the pace of the chain changed', async () => {
  for (const block of [1_000_000, 49_999_000, 50_010_000, BORN, HEAD - 500]) {
    const asked: string[] = [];
    const found = await blockAt(node({}, asked).provider, timeOf(block));
    assert.ok(Math.abs(timeOf(found.block) - timeOf(block)) <= 30 && !found.forgotten, `${block}: ${found.block}`);
    assert.ok(asked.length < 45, `${asked.length} Abfragen`);
  }
  assert.deepEqual(await blockAt(node({}).provider, timeOf(HEAD) + 99), { block: HEAD });
  // a node that has only the newer blocks: its oldest one, said to be none of that time
  assert.deepEqual(await blockAt(node({ blocks: 62_500_000 }).provider, timeOf(BORN)), { block: 62_500_000, forgotten: true });
});

test('the blocks in which a pool began are halved to a width', async () => {
  const live = async (block: number) => block >= BORN;
  const birth = (await birthOf(live, HEAD, 1_000))!;
  assert.ok(birth.from <= BORN && BORN <= birth.to && birth.to - birth.from < 1_000);
  assert.deepEqual(await birthOf(live, HEAD, 1), { from: BORN, to: BORN });
  assert.equal(await birthOf(async () => false, HEAD, 1), undefined);
});

test('the key from the log of the creation: near the first trade, by the state, or from the receipts of the block', async () => {
  assert.deepEqual(await find([node({ logs: true })], timeOf(BORN) + 600), KEY, 'zehn Minuten vor dem ersten Handel');
  assert.deepEqual(await find([node({ logs: true })], timeOf(BORN) + 200_000), KEY, 'zwei Tage davor');
  assert.deepEqual(await find([node({ logs: true, state: true })]), KEY, 'ohne Zeitangabe');
  assert.deepEqual(await find([node({ logs: true }), node({ state: true })]), KEY, 'ein Knoten kennt den Zustand, der andere die Einträge');
  assert.deepEqual(await find([node({}), node({ state: true, receipts: true })], timeOf(BORN) + 600), KEY, 'nur die Quittungen des Blocks');
});

test('a silent node is no answer, one that has nothing is', async () => {
  await assert.rejects(find([node({})], timeOf(BORN)), /403/);
  await assert.rejects(find([node({})]), /403/);
  const none: PastNode = { ...node({ logs: true }), liveAt: async () => false };
  assert.equal(await find([none]), undefined);
});

// ---- the app's own search: one node, around the time a source names (src/pool-birth.ts)

const REAL = JSON.parse(readFileSync(new URL('./fixtures/v4-schluessel.json', import.meta.url), 'utf8')) as { log: { address: string; topics: string[]; data: string }; block: number; time: number };
const XENO = { id: REAL.log.topics[1]!, manager: REAL.log.address, key: pairKey(`0x${'0'.repeat(40)}`, '0x69d144e18322b8e128c881f0947c76d4001fc9e9', 0, 10, '0xe6962a9523ae386c231b195892f0c6cd478ae8ec') };
/** X Layer on 31.12.2026: a block a second, a hundred blocks a search at most. `behind`: a second server that lacks the newest blocks. */
function xLayer({ span = 100, behind = 0, oldest = 0, born = REAL.block }: { span?: number; behind?: number; oldest?: number; born?: number } = {}) {
  const head = 79_967_080;
  const asked: string[] = [];
  const provider = {
    getBlockNumber: async () => head,
    getBlock: async (tag: number | 'latest') => {
      asked.push(`block ${tag}`);
      const block = tag === 'latest' ? head : tag;
      if (block > head - behind && tag !== 'latest') return null;
      if (block < oldest) throw new Error('HTTP 403: Archive requests require a personal token');
      return { number: block, timestamp: REAL.time + (block - REAL.block) };
    },
    getLogs: async ({ address, topics, fromBlock, toBlock }: { address: string; topics: string[]; fromBlock: number; toBlock: number }) => {
      asked.push(`logs ${fromBlock}`);
      assert.deepEqual([address, topics], [XENO.manager, [INITIALIZE.getEvent('Initialize')!.topicHash, XENO.id]]);
      if (toBlock - fromBlock >= span) throw new Error('eth_getLogs is limited to a 100 range');
      if (toBlock > head - behind) throw new Error('block range extends beyond current head block');
      return fromBlock <= born && born <= toBlock ? [REAL.log] : [];
    },
  };
  return { provider: provider as never, asked, head };
}

test('the key from the creation as X Layer has it: five questions, no search wider than the node allows', async () => {
  const chain = xLayer();
  assert.deepEqual(await keyAtBirth(chain.provider, '196', XENO.manager, XENO.id, REAL.time * 1000), XENO.key);
  assert.ok(chain.asked.length <= 5, chain.asked.join(', '));
  // DexScreener names the first trade, some minutes later
  assert.deepEqual(await keyAtBirth(xLayer().provider, '196', XENO.manager, XENO.id, (REAL.time + 180) * 1000), XENO.key);
  assert.equal(await keyAtBirth(xLayer({ born: 1 }).provider, '196', XENO.manager, XENO.id, REAL.time * 1000), undefined, 'nicht da');
});

test('two servers behind one address: the newest block is asked for as such, and none is searched the other may lack', async () => {
  // (Ink, 31.12.2026: "no such block" passed for "too old, forgotten", and the search went to the wrong end of the chain)
  const old = xLayer({ behind: 3 });
  assert.deepEqual(await keyAtBirth(old.provider, '196', XENO.manager, XENO.id, REAL.time * 1000), XENO.key);
  const young = xLayer({ behind: 3, born: 79_967_060 });
  assert.deepEqual(await keyAtBirth(young.provider, '196', XENO.manager, XENO.id, (REAL.time + 79_967_060 - REAL.block) * 1000), XENO.key);
});

test('a node that no longer has the blocks of that time does not know: no "there is none"', async () => {
  const short = xLayer({ oldest: 79_900_000 });
  await assert.rejects(keyAtBirth(short.provider, '196', XENO.manager, XENO.id, REAL.time * 1000), /nicht mehr/);
  assert.ok(!short.asked.some((what) => what.startsWith('logs')), 'an der falschen Stelle gesucht');
});

test('a log counts only if it is the pool manager\'s and its key has the id of the pool', () => {
  const { log } = REAL;
  assert.deepEqual(birthKey(XENO.id, XENO.manager, [{ ...log, topics: ['0x12'] }, log]), XENO.key);
  assert.equal(birthKey(XENO.id, MANAGER, [log]), undefined, 'ein anderer Vertrag');
  assert.equal(birthKey(XENO.id, XENO.manager, [{ ...log, data: log.data.replace(/0a0000/, '0b0000') }]), undefined, 'ein anderer Schlüssel');
});
