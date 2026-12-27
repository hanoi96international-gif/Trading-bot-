// The key of a Uniswap V4 pool out of the past of its chain, with nodes that know only parts of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AbiCoder, zeroPadValue } from 'ethers';
import { INITIALIZE } from '../scripts/pool-logs.ts';
import { type PastNode, birthOf, blockAt, keyFromPast } from '../scripts/pool-keys.ts';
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
      getBlock: async (block: number) => {
        asked.push('block');
        return block < blocks ? refuses() : { timestamp: timeOf(block) };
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
    assert.ok(Math.abs(timeOf(found) - timeOf(block)) <= 30, `${block}: ${found}`);
    assert.ok(asked.length < 45, `${asked.length} Abfragen`);
  }
  assert.equal(await blockAt(node({}).provider, timeOf(HEAD) + 99), HEAD);
  // a node that has only the newer blocks: its oldest one
  assert.equal(await blockAt(node({ blocks: 62_500_000 }).provider, timeOf(BORN)), 62_500_000);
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
