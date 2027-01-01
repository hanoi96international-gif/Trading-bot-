// The finder's APR by range of pools without a gauge: read in the background for the cards shown, kept a while.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DrawPace } from '../src/app/draw-pace.ts';
import { CHECK_FRESH_MS, DEPTH_FRESH_MS, RETRY_MS, RangeReader, depthReadable, plainRewards } from '../src/app/range-reader.ts';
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

test('reads each shown pool once, a screen of them at a time, tells the page, and again after a while', async () => {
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
  assert.equal(most, 7, 'alle sieben zugleich: einer nach dem anderen brauchte am Handy eine halbe Minute');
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

test('a longer list waits for its turn, and loses it when another one is shown; a dialog waits on', async () => {
  const asked: string[] = [];
  let running = 0;
  let most = 0;
  const reader = new RangeReader(
    async (p) => {
      asked.push(p.id);
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 20));
      running--;
      return depth;
    },
    () => undefined,
  );
  const many = Array.from({ length: 100 }, (_, i) => pool(`alt${i}`));
  reader.want(many);
  const dialog = reader.readNow(many[99]!);
  const next = [pool('neu1'), pool('neu2'), many[0]!];
  reader.want(next);
  assert.equal(reader.pending(next[0]!), true);
  assert.equal(reader.pending(many[60]!), false, 'nicht mehr zu sehen, nicht mehr gefragt');
  await dialog;
  await reader.settled();
  assert.equal(most, 30);
  assert.equal(asked.length, 33, `30 waren unterwegs, dazu der Dialog und die zwei neuen: ${asked.length}`);
  assert.deepEqual(asked.slice(30).sort(), ['alt99', 'neu1', 'neu2']);
  assert.equal(reader.pending(next[0]!), false);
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

test('a reading that failed is tried again soon, later and later, and says so once; numbers read before stay', async () => {
  let now = 1_000_000;
  let works = false;
  let reads = 0;
  const reader = new RangeReader(
    async () => {
      reads++;
      if (!works) throw new Error('zu viele Anfragen');
      return depth;
    },
    () => undefined,
    () => now,
  );
  const one = pool('p');
  const step = async (ms: number) => {
    now += ms;
    reader.retry();
    const pending = reader.pending(one);
    await reader.settled();
    return pending;
  };
  reader.want([one]);
  await reader.settled();
  assert.deepEqual([reads, reader.version, reader.gauge(one)], [1, 1, undefined]);
  assert.equal(await step(RETRY_MS - 1), false);
  assert.equal(reads, 1, 'nicht sofort wieder');
  // the second attempt fails as well: the card keeps saying "not readable" and the page is not drawn again
  assert.equal(await step(1), false, 'kein „liest …“ dazwischen');
  assert.deepEqual([reads, reader.version], [2, 1]);
  await step(RETRY_MS);
  assert.equal(reads, 2, 'der dritte Versuch wartet doppelt so lange');
  works = true;
  await step(RETRY_MS);
  assert.deepEqual([reads, reader.version, reader.gauge(one)?.ranges.length], [3, 2, 4]);
  // read once and not readable later: the numbers stay for half an hour
  works = false;
  now += DEPTH_FRESH_MS;
  reader.want([one]);
  await reader.settled();
  assert.deepEqual([reads, reader.version, reader.gauge(one)?.ranges.length], [4, 2, 4]);
  now += CHECK_FRESH_MS;
  await step(0);
  assert.deepEqual([reads, reader.version, reader.gauge(one)], [5, 3, undefined]);
  // never more than one attempt in ten minutes after many failures
  for (let i = 0; i < 6; i++) await step(DEPTH_FRESH_MS);
  assert.equal(reads, 11);
  await step(DEPTH_FRESH_MS - 1);
  assert.equal(reads, 11);
});

test('no answer about the trading: the APR stands there, the trading is asked for again soon and the last one stays', async () => {
  let now = 1_000_000;
  let answers = false;
  let reads = 0;
  const live = { volumeUsd1d: 90_000, recent: 1, hourUsd: 100 };
  const reader = new RangeReader(
    async () => {
      reads++;
      return answers ? { ...depth, live } : { ...depth, live: undefined, liveMissing: true };
    },
    () => undefined,
    () => now,
  );
  const one = pool('p');
  reader.want([one]);
  await reader.settled();
  assert.deepEqual([reads, reader.gauge(one)?.ranges.length, reader.hour(one)?.hourUsd], [1, 4, undefined]);
  answers = true;
  now += RETRY_MS;
  reader.retry();
  await reader.settled();
  assert.deepEqual([reads, reader.hour(one)?.hourUsd], [2, 100], 'nach 45 Sekunden nachgeholt');
  now += RETRY_MS;
  reader.retry();
  assert.equal(reads, 2, 'danach ist nichts mehr offen');
  // silent at a later reading: what was read before stays, but not for more than half an hour
  answers = false;
  now += DEPTH_FRESH_MS;
  reader.want([one]);
  await reader.settled();
  assert.deepEqual([reads, reader.hour(one)?.hourUsd], [3, 100]);
  now += CHECK_FRESH_MS;
  reader.retry();
  await reader.settled();
  assert.deepEqual([reads, reader.hour(one)?.hourUsd], [4, undefined]);
});

test('all the pools about to be read are named at once, each only once', async () => {
  const told: string[][] = [];
  const reader = new RangeReader(
    async () => depth,
    () => undefined,
    Date.now,
    (pools) => told.push(pools.map(({ id }) => id)),
  );
  const list = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => pool(id));
  reader.want(list);
  reader.want([...list, pool('g')]);
  await reader.settled();
  reader.want(list);
  // (a single one asks for itself)
  assert.deepEqual(told, [['a', 'b', 'c', 'd', 'e', 'f']]);
});

test('the results of a long list come in larger lots the longer the page takes to draw them', async () => {
  const draws: number[] = [];
  const reader = new RangeReader(
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      throw new Error('stumm');
    },
    () => {
      // (a drawing that takes 200 ms)
      const from = performance.now();
      while (performance.now() - from < 200);
      draws.push(from);
    },
  );
  reader.want(Array.from({ length: 600 }, (_, i) => pool(`p${i}`)));
  await reader.settled();
  await new Promise((resolve) => setTimeout(resolve, 1_100));
  assert.ok(draws.length >= 2 && draws.length <= 4, `${draws.length}-mal gezeichnet`);
  draws.slice(1).forEach((at, i) => assert.ok(at - draws[i]! >= 1_150, `nach ${Math.round(at - draws[i]!)} ms`));
});

test('laying out and painting counts as drawing too: the next results wait for it', async () => {
  const draws: number[] = [];
  const reader = new RangeReader(
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      throw new Error('stumm');
    },
    () => void draws.push(performance.now()),
    Date.now,
    undefined,
    // (made at once, on the screen after 200 ms)
    new DrawPace((done) => void setTimeout(done, 200)),
  );
  reader.want(Array.from({ length: 600 }, (_, i) => pool(`p${i}`)));
  await reader.settled();
  await new Promise((resolve) => setTimeout(resolve, 1_100));
  assert.ok(draws.length >= 2 && draws.length <= 4, `${draws.length}-mal gezeichnet`);
  draws.slice(1).forEach((at, i) => assert.ok(at - draws[i]! >= 1_150, `nach ${Math.round(at - draws[i]!)} ms`));
});

test('results wait for their drawing, also when the page is drawn for another reason meanwhile', async () => {
  const seen: number[] = [];
  const reader = new RangeReader(
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return depth;
    },
    () => void seen.push(reader.version),
  );
  reader.want(Array.from({ length: 8 }, (_, i) => pool(`p${i}`)));
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.ok(reader.gauge(pool('p0')), 'gelesen');
  assert.equal(reader.version, 0, 'aber noch nichts Neues für die Seite');
  await reader.settled();
  assert.deepEqual(seen, [1]);
});
