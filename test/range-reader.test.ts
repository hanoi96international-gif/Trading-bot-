// The finder's APR by range of pools without a gauge: read in the background for the cards shown, kept a while.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEPTH_FRESH_MS, RangeReader, depthReadable, plainRewards } from '../src/app/range-reader.ts';
import type { PoolDepth } from '../src/gauge-pools.ts';
import type { FinderPool } from '../src/pools.ts';
import { sqrtPriceX96AtTick } from '../src/uniswap-v4.ts';

const pool = (id: string, extra: Partial<FinderPool> = {}): FinderPool =>
  ({
    id,
    chain: 'Base',
    chainId: '8453',
    project: 'uniswap-v3',
    dex: 'Uniswap V3',
    pair: 'WETH/USDC',
    tokens: ['0x4200000000000000000000000000000000000006', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'],
    categories: ['crypto'],
    kind: 'ETH/Stable',
    tvlUsd: 1_000_000,
    apy: 20,
    apyBase: 20,
    url: '',
    bot: 'uniswap-v3',
    ...extra,
  }) as FinderPool;

const depth: PoolDepth = { tick: 0, sqrtPriceX96: sqrtPriceX96AtTick(0), tickSpacing: 10, liquidity: 10n ** 12n, decimals0: 6, decimals1: 6, usd0: 1 };

test('which pools it reads: bot pools on an EVM chain without a gauge, not Aero or up. without the chain; Solana too', () => {
  assert.equal(depthReadable(pool('a')), true);
  assert.equal(depthReadable(pool('b', { gauge: { ranges: [], stakedShare: 0, reward: 'AERO' } })), false);
  assert.equal(depthReadable(pool('c', { bot: 'aero' })), false);
  assert.equal(depthReadable(pool('d', { bot: undefined })), false);
  assert.equal(depthReadable(pool('e', { chainId: undefined })), false);
  // Orca, Raydium and Meteora on Solana (src/app/solana-positions.ts poolDepth), with both mints
  assert.equal(depthReadable(pool('f', { solana: 'orca', bot: undefined, chainId: undefined })), true);
  assert.equal(depthReadable(pool('f2', { solana: 'meteora', bot: undefined, chainId: undefined, tokens: ['x'] })), false);
  assert.deepEqual(plainRewards(pool('g', { bot: 'pharaoh-v3' })), { symbol: 'PHAR', farm: false });
  assert.deepEqual(plainRewards(pool('h', { bot: 'blackhole-clmm' })), { symbol: 'BLACK', farm: true });
  assert.deepEqual(plainRewards(pool('i', { merkl: { apr: 5 } })), { symbol: 'Merkl', farm: false });
});

test('reads each shown pool once, a few at a time, tells the page, and again after a while', async () => {
  let now = 1_000_000;
  const asked: string[] = [];
  let running = 0;
  let most = 0;
  let changes = 0;
  const reader = new RangeReader(
    async (p) => {
      asked.push(p.id);
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      if (p.id === 'bad') throw new Error('kein Pool');
      return depth;
    },
    () => changes++,
    () => now,
  );
  const pools = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'bad'].map((id) => pool(id));
  reader.want(pools);
  assert.equal(reader.pending(pools[0]!), true);
  assert.equal(reader.gauge(pools[0]!), undefined);
  reader.want(pools);
  await reader.settled();
  assert.equal(asked.length, 7, 'each once');
  assert.ok(most <= 4, `höchstens 4 zugleich: ${most}`);
  assert.equal(reader.pending(pools[0]!), false);
  const gauge = reader.gauge(pools[0]!)!;
  assert.equal(gauge.plain, 'position');
  assert.equal(gauge.ranges.length, 4);
  assert.equal(reader.gauge(pools[6]!), undefined, 'a failed read: no table');
  await new Promise((resolve) => setTimeout(resolve, 450));
  assert.ok(changes >= 1 && changes < 7, `die Seite wird gebündelt benachrichtigt: ${changes}`);
  // fresh: not again; after a while again (a failure too)
  reader.want(pools);
  await reader.settled();
  assert.equal(asked.length, 7);
  now += DEPTH_FRESH_MS;
  reader.want(pools);
  await reader.settled();
  assert.equal(asked.length, 14);
});

test('fees put right without a word: the corrected pool is not corrected again and is read with its source\'s numbers', async () => {
  let now = 1_000_000;
  const asked: FinderPool[] = [];
  // the chain: a sixth of the 0.3 % fee goes to the protocol, 100,000 $ traded; the source has all of the fees
  const reader = new RangeReader(
    async (p) => {
      asked.push(p);
      return { ...depth, fee: 3_000, lpFeeShare: 5 / 6, live: { volumeUsd1d: 100_000, recent: 1 } };
    },
    () => undefined,
    () => now,
  );
  const listed = pool('p', { fee: 3_000, volumeUsd1d: 100_000, feesUsd1d: 300, apy: 10.95, apyBase: 10.95 });
  reader.want([listed]);
  await reader.settled();
  const right = reader.checked(listed);
  assert.equal(right.check, undefined);
  assert.equal(Math.round(right.feesUsd1d!), 250);
  assert.ok(Math.abs(right.apyBase! - 9.125) < 0.01, `${right.apyBase}`);
  // the page hands the corrected pool back
  assert.equal(reader.checked(right), right);
  now += DEPTH_FRESH_MS + 1;
  reader.want([right]);
  await reader.settled();
  assert.deepEqual([asked.length, asked[1] === listed], [2, true]);
});

test('a pool outside the list (a dialog): one reading, told when it is there, at once if it was read before', async () => {
  let reads = 0;
  const reader = new RangeReader(
    async () => {
      reads++;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return depth;
    },
    () => undefined,
  );
  const one = pool('dialog');
  await Promise.all([reader.readNow(one), reader.readNow(one)]);
  assert.equal(reads, 1);
  assert.equal(reader.gauge(one)?.ranges.length, 4);
  await reader.readNow(one);
  assert.equal(reads, 1, 'schon gelesen');
});
