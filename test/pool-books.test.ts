// What the pools' own books say of the last day (src/pool-books.ts), and the APR by range from it (src/pools.ts rangeApr).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Interface } from 'ethers';
import { type PoolDepth, poolDepthGauge } from '../src/gauge-pools.ts';
import { sqrtPriceAtTick } from '../src/math.ts';
import { MULTICALL3 } from '../src/multicall.ts';
import { BookMemory, PoolBooks, bookStyle } from '../src/pool-books.ts';
import { type GaugeAprs, emptyAtPrice, rangeApr } from '../src/pools.ts';

const DAY = 86_400;
const Q128 = 2n ** 128n;
const at = (number: number) => `0x${number.toString(16).padStart(40, '0')}`;
const multicall = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) view returns ((bool success, bytes returnData)[] returnData)']);
const word = (value: bigint) => `0x${BigInt.asUintN(256, value).toString(16).padStart(64, '0')}`;
const near = (value: number | undefined, wanted: number, share = 0.001) => assert.ok(Math.abs(value! / wanted - 1) < share, `${value} ≈ ${wanted}`);

/** A chain with a block every `pace` seconds; pools grow by a fixed amount of fees per unit of liquidity each second. */
function chain({ pace = 2, head = 1_000_000, keeps = Infinity, stuck = false }: { pace?: number; head?: number; keeps?: number; stuck?: boolean } = {}) {
  let now = 1_800_000_000;
  const start = now - head * pace;
  const calls: { to: string; block: number | 'latest' }[] = [];
  const state = { down: false };
  const provider = {
    getBlockNumber: async () => head + Math.floor((now - 1_800_000_000) / pace),
    call: async ({ to, data, blockTag = 'latest' }: { to: string; data: string; blockTag?: number | 'latest' }) => {
      calls.push({ to, block: blockTag });
      if (state.down) throw new Error('missing trie node');
      const newest = head + Math.floor((now - 1_800_000_000) / pace);
      const block = blockTag === 'latest' || stuck ? newest : blockTag;
      if (newest - block > keeps) throw new Error('missing trie node');
      const time = start + block * pace;
      const answer = (target: string, callData: string): string => {
        if (callData === '0x0f28c97d') return word(BigInt(time));
        const selector = callData.slice(0, 10);
        const grown = (perDay: bigint) => word((perDay * Q128 * BigInt(time - 1_800_000_000 + 3_600)) / BigInt(DAY)); // wraps around an hour before now
        if (target === at(1)) return selector === '0xf3058399' ? grown(3n) : selector === '0x46141319' ? grown(7n) : '0x'; // Uniswap V3
        if (target === at(2)) return selector === '0x6378ae44' ? grown(11n) : selector === '0xecdecf42' ? grown(0n) : '0x'; // Algebra
        if (target === at(4)) return `${grown(2n)}${grown(4n).slice(2)}`; // Uniswap V4's StateView
        if (target === at(5)) return `${word(0n)}${word(0n).slice(2)}`; // … of a chain where the pool is new
        return '0x';
      };
      if (to !== MULTICALL3 || data === '0x0f28c97d') return answer(to, data);
      const [list] = multicall.decodeFunctionData('aggregate3', data) as unknown as [[string, boolean, string][]];
      return multicall.encodeFunctionResult('aggregate3', [list.map(([target, , callData]) => [true, answer(target.toLowerCase(), callData)])]);
    },
  };
  return { provider: provider as never, calls, state, pass: (seconds: number) => (now += seconds), clock: () => now * 1000 };
}

test('growth of the last day by style of the pool: Uniswap V3, Algebra, Uniswap V4; none for a pool younger than a day', async () => {
  const { provider, clock, calls, pass } = chain();
  const books = new PoolBooks({ now: clock });
  const pools = [{ address: at(1) }, { address: at(2), style: 'algebra' as const }, { address: word(9n), style: 'v4' as const, stateView: at(4) }, { address: at(3) }, { address: word(9n), style: 'v4' as const, stateView: at(5) }];
  const growth = await books.growth('8453', provider, pools);
  near(growth[0]!.growth0, 3);
  near(growth[0]!.growth1, 7);
  assert.deepEqual([Math.round(growth[1]!.growth0 * 1e3), growth[1]!.growth1], [11_000, 0]);
  near(growth[2]!.growth1, 4);
  assert.deepEqual(growth.slice(3), [undefined, undefined]);
  // the block of yesterday is looked for once, until it is more than 25 hours old
  const blocks = () => calls.filter(({ block }) => block !== 'latest').map(({ block }) => block);
  const first = blocks();
  calls.length = 0;
  pass(1_800);
  near((await books.growth('8453', provider, [{ address: at(1) }]))[0]!.growth0, 3);
  assert.deepEqual(blocks(), [first.at(-1)]);
  pass(3 * 3_600);
  calls.length = 0;
  near((await books.growth('8453', provider, [{ address: at(1) }]))[0]!.growth0, 3);
  assert.ok(blocks().length > 1);
  assert.deepEqual(['uniswap-v4', 'quickswap-v3', 'pancake-v3', 'aero', 'blackhole-clmm'].map((dex) => bookStyle(dex as never)), ['v4', 'algebra-1', 'v3', 'v3', 'algebra']);
});

test('no books: a node without old states, one that ignores the block, a young chain; asked again only after half an hour', async () => {
  for (const kind of [{ keeps: 128 }, { stuck: true }, { head: 400 }]) {
    const { provider, clock, calls, pass } = chain(kind);
    const books = new PoolBooks({ now: clock });
    assert.deepEqual(await books.growth('1', provider, [{ address: at(1) }]), [undefined], JSON.stringify(kind));
    const asked = calls.length;
    await books.growth('1', provider, [{ address: at(1) }]);
    assert.equal(calls.length, asked);
    pass(1_801);
    await books.growth('1', provider, [{ address: at(1) }]);
    assert.ok(calls.length > asked || 'head' in kind);
  }
  // a chain whose usual node is bad at it: another one is asked
  const good = chain();
  const bad = chain({ keeps: 128 });
  const books = new PoolBooks({ node: (chainId) => (chainId === '43114' ? good.provider : undefined), now: good.clock });
  near((await books.growth('43114', bad.provider, [{ address: at(1) }]))[0]!.growth0, 3);
  assert.equal(bad.calls.length, 0);
});

test('a slow node: the card waits a few seconds at most, then does without the books', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const never = { getBlockNumber: () => new Promise(() => undefined), call: () => new Promise(() => undefined) };
  let answer: unknown = 'wartet';
  void new PoolBooks().growth('43114', never as never, [{ address: at(1) }]).then((growth) => (answer = growth));
  t.mock.timers.tick(7_000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(answer, 'wartet');
  t.mock.timers.tick(1_500);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(answer, [undefined]);
});

test("no old states: the app's own readings, from the next day on (Ethereum, BNB Chain, Solana …)", async () => {
  const kept = new Map<string, string>();
  const storage = { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value) };
  const { provider, clock, pass } = chain({ keeps: 128 });
  const app = () => new PoolBooks({ memory: new BookMemory(storage, 'books', clock), now: clock });
  let books = app();
  const read = async () => (await books.growth('1', provider, [{ address: at(1) }]))[0];
  assert.equal(await read(), undefined);
  pass(10 * 3_600);
  assert.equal(await read(), undefined, 'zehn Stunden sind noch kein Tag');
  // the app was closed in between
  books = app();
  pass(13 * 3_600);
  const day = await read();
  near(day!.growth0, 3);
  near(day!.growth1, 7);
  // a list of many pools is not remembered
  assert.deepEqual(await books.growth('1', provider, Array.from({ length: 5 }, () => ({ address: at(1) }))), Array(5).fill(undefined));

  // the reading nearest to 24 hours counts, at most 48 hours old; a counter that went back tells nothing
  let now = 1_800_000_000_000;
  const memory = new BookMemory(storage, 'solana', () => now);
  const hour = 3_600_000;
  const notes = [[0, 100], [19, 119], [30, 200], [44, 270]].map(([hours, growth]) => {
    now = 1_800_000_000_000 + hours! * hour;
    return memory.note('P', growth!, 5)?.growth0;
  });
  // 19 h: 19 since the first; 30 h: 100 in 30 h; 44 h: 151 since the reading 25 h ago
  assert.deepEqual(notes.map((note) => note && Math.round(note * 100) / 100), [undefined, 24, 80, 144.96]);
  assert.equal(memory.note('P', 1, 5), undefined);
  now += 60 * hour;
  assert.equal(memory.note('P', 900, 5), undefined);
  // only the pools looked at last
  for (let i = 0; i < 300; i++) memory.note(`Q${i}`, 1, 1);
  const stored = JSON.parse(kept.get('solana')!) as [string, unknown][];
  assert.deepEqual([stored.length, stored[0]![0], stored.at(-1)![0]], [250, 'Q50', 'Q299']);
  // a broken note is an empty one
  kept.set('solana', '{"a":');
  assert.equal(new BookMemory(storage, 'solana', () => now).note('P', 1, 1), undefined);
});

test('the APR by range from the books: what a small position got, a larger one shares it', () => {
  // price 1, both tokens 1 $, 18 decimals; 1e24 units of liquidity at the price, fees 100 $ a day by the source
  const depth: PoolDepth = { tick: 0, sqrtPriceX96: 1n << 96n, tickSpacing: 10, liquidity: 10n ** 24n, decimals0: 18, decimals1: 18, usd0: 1, usd1: 1 };
  const numbers = { tvlUsd: 100_000, apy: 36.5, apyBase: 36.5, feesUsd1d: 100 };
  const pool = numbers as never;
  const plain = poolDepthGauge(depth, pool, { farm: false })!;
  // on average twice as much lay there over the day: a unit earned half of 100 $ / 1e24
  const growth = { growth0: 2.5e-5, growth1: 2.5e-5 };
  assert.equal(rangeApr(poolDepthGauge({ ...depth, liquidity: 0n }, pool, { farm: false })!, 3.5, 1_000, false), undefined, 'niemand am Kurs: keine Zahl');
  // nor in a pool nobody is in any more (0 $), whatever its books say of the day
  const left = poolDepthGauge({ ...depth, liquidity: 0n, growth }, { tvlUsd: 0, apy: 0, apyBase: 0, feesUsd1d: 0 } as never, { farm: false })!;
  assert.deepEqual([emptyAtPrice(left), rangeApr(left, 3.5, 1_000, false)], [true, undefined]);
  // a dollar of a million at the price: as good as nobody; the same dollars in a small pool are what there is
  const crumbs = plain.ranges.map(({ activeUsd }) => activeUsd);
  assert.equal(emptyAtPrice(poolDepthGauge(depth, { ...numbers, tvlUsd: crumbs.at(-1)! * 20_000 }, { farm: false })!), true);
  assert.equal(emptyAtPrice(poolDepthGauge(depth, { ...numbers, tvlUsd: crumbs.at(-1)! * 5_000 }, { farm: false })!), false);
  const booked = poolDepthGauge({ ...depth, growth }, pool, { farm: false })!;
  near(rangeApr(booked, 3.5, 1, false)! / rangeApr(plain, 3.5, 1, false)!, 0.5, 0.01);
  const { tickUpper } = { tickUpper: 340 };
  const worth = 2 * (sqrtPriceAtTick(tickUpper) - 1); // dollars per 1e18 units over ±3.5 % (rounded to the spacing)
  near(rangeApr(booked, 3.5, 1, false), ((5e-5 * 365) / worth) * 100, 0.03);
  // a position as large as all that lay there gets half of the fees
  const others = 2 * booked.ranges.find((range) => range.percent === 3.5)!.activeUsd;
  near(rangeApr(booked, 3.5, others, false), ((100 * 365) / (2 * others)) * 100, 0.01);
  // no fees known from a source: the books alone
  const alone = poolDepthGauge({ ...depth, growth }, { ...(pool as object), feesUsd1d: 0, apyBase: 0, apy: 0 } as never, { farm: false })!;
  near(alone.feesUsdYear, 50 * 365);
  near(rangeApr(alone, 3.5, 1, false)! / rangeApr(booked, 3.5, 1, false)!, 1, 0.01);
  // all fees to the voters, or nobody traded: 0, whatever the source counts
  assert.equal(rangeApr(poolDepthGauge({ ...depth, growth: { growth0: 0, growth1: 0 } }, pool, { farm: false })!, 3.5, 1_000, false), 0);
  // far more than the fees of the day: swaps that tore the price away, not what a position got; unless its ticks were asked
  const torn = { growth0: 3e-4, growth1: 3e-4 };
  near(rangeApr(poolDepthGauge({ ...depth, growth: torn }, pool, { farm: false })!, 3.5, 1, false)! / rangeApr(plain, 3.5, 1, false)!, 1);
  near(rangeApr(poolDepthGauge({ ...depth, growth: { ...torn, near: true } }, pool, { farm: false })!, 3.5, 1, false)! / rangeApr(plain, 3.5, 1, false)!, 6, 0.01);
  // next to nothing at the price for a while makes the growth of a unit endless: never more than all fees of the pool
  const endless: GaugeAprs = { feesUsdYear: 3_650, ranges: [{ percent: 3.5, stakedUsd: 0, activeUsd: 5, bookedApr: 1e17 }], stakedShare: 1, reward: '' };
  near(rangeApr(endless, 3.5, 1_000, false), 365);
  // half the width: twice the liquidity per dollar
  near(rangeApr({ ...endless, ranges: [{ percent: 3.5, stakedUsd: 0, activeUsd: 5, bookedApr: 10 }] }, 1.75, 0.01, false), 20);
});
