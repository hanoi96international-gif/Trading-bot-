// What the pools' books say of the last day (src/pool-books.ts) against what a real position earned on a local chain,
// with swaps that tear the price far away and bring it back: used by uniswap-test.ts and uniswap-v4-test.ts.
import assert from 'node:assert/strict';
import type { JsonRpcProvider } from 'ethers';
import { MULTICALL3 } from '../src/multicall.ts';
import { MULTICALL3_CODE } from '../src/multicall3-code.ts';
import { type BookGrowth, BookMemory, type BookedPool, PoolBooks } from '../src/pool-books.ts';

interface BooksCase {
  provider: JsonRpcProvider;
  /** With positions around `centre`: with ticks a little beyond ±10 %, some further out, and a wide one. */
  pool: BookedPool;
  centre: number;
  move: (tick: number) => Promise<void>;
  /** Gives up the position with the nearest ticks beyond ±10 % and opens it again: its ticks start to count anew. */
  reopen?: () => Promise<void>;
  /** Fees the position with the nearest ticks that `reopen` leaves alone earned up to a block. */
  earned: (block: number) => Promise<[bigint, bigint]>;
  liquidity: bigint;
}

const HOUR = 3_600;
/** anvil keeps the state of a few hundred blocks: long blocks, which PoolBooks sees as `STEPS` each. */
const BLOCK_SECONDS = 360;
const STEPS = 20;

export async function checkPoolBooks({ provider, pool, centre, move, reopen, earned, liquidity }: BooksCase): Promise<string> {
  await provider.send('anvil_setCode', [MULTICALL3, MULTICALL3_CODE]);
  // one second a block whatever the machine is busy with: Algebra's fee follows the time between the swaps
  const steady = () => provider.send('anvil_setBlockTimestampInterval', [1]);
  const pass = async (hours: number) => {
    await provider.send('anvil_removeBlockTimestampInterval', []);
    await provider.send('anvil_mine', [`0x${((hours * HOUR) / BLOCK_SECONDS).toString(16)}`, `0x${BLOCK_SECONDS.toString(16)}`]);
    await steady();
  };
  await steady();
  await move(centre - 40);
  await move(centre + 20);
  await pass(4);
  await move(centre + 60);
  await pass(6);
  await move(centre + 15_000);
  await move(centre - 15_000);
  await move(centre);
  await reopen?.();
  await pass(6);
  await move(centre - 80);
  await move(centre + 40);
  await pass(6);
  await move(centre + 90);
  await pass(5);

  const head = (await provider.getBlock('latest'))!;
  // the block of a day ago lies before the first of these swaps
  let past = head;
  while (head.timestamp - past.timestamp < 24 * HOUR) past = (await provider.getBlock(past.number - 1))!;
  assert.ok(head.timestamp - past.timestamp < 25 * HOUR, `Block von vor 24 Stunden (${head.timestamp - past.timestamp} s)`);
  const [then, now] = [await earned(past.number), await earned(head.number)];
  const real = [0, 1].map((side) => (Number(now[side]! - then[side]!) * 24 * HOUR) / (head.timestamp - past.timestamp));
  assert.ok(real.every((amount) => amount > 0), `die Position hat Gebühren verdient (${real.join(', ')})`);
  const got = (growth: BookGrowth) => [growth.growth0, growth.growth1].map((value) => value * Number(liquidity));
  const matches = (growth: BookGrowth | undefined, name: string) => {
    assert.ok(growth?.near, `${name}: Grenzen gefunden`);
    // (the block taken as a day ago may be one of these long blocks older)
    got(growth).forEach((amount, side) => assert.ok(Math.abs(amount / real[side]! - 1) < 0.005, `${name}: Token ${side} ${amount} statt ${real[side]}`));
  };

  // a node that keeps old states
  const clock = () => head.timestamp * 1000;
  const node = {
    getBlockNumber: async () => head.number * STEPS,
    call: ({ blockTag, ...tx }: { blockTag?: number | 'latest' }) => provider.call({ ...tx, blockTag: typeof blockTag === 'number' ? Math.floor(blockTag / STEPS) : head.number }),
  } as never;
  const [near] = await new PoolBooks({ now: clock }).growth('31337', node, [pool]);
  matches(near, 'alter Stand');
  const [whole] = await new PoolBooks({ now: clock }).growth('31337', node, [{ ...pool, tickSpacing: undefined }]);
  assert.equal(whole?.near, undefined);
  const times = got(whole!).map((amount, side) => amount / real[side]!);
  if (process.env.BUECHER) console.log('Verhältnis', times);
  assert.ok(Math.min(...times) > 5, `der ganze Zähler zählt die Ausreißer mit (${times.join(', ')})`);

  // a node without: the app's own readings of then and now
  const kept = new Map<string, string>();
  const storage = { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value) };
  const at = async (block: { number: number; timestamp: number }) => {
    const view = { getBlockNumber: async () => 100, call: (tx: object) => provider.call({ ...tx, blockTag: block.number }) };
    const time = () => block.timestamp * 1000;
    return (await new PoolBooks({ memory: new BookMemory(storage, 'poolBooks', time), now: time }).growth('31337', view as never, [pool]))[0];
  };
  assert.equal(await at(past), undefined);
  matches(await at(head), 'eigener Stand von gestern');
  return `Verdienst einer Position an einem Tag auf 0,5 % getroffen, der ganze Zähler des Pools nennt das ${times.map((value) => value.toFixed(0)).join('- bzw. ')}-Fache (Preis kurz weit weggerissen${reopen ? ', Tick neu angelegt' : ''})`;
}
