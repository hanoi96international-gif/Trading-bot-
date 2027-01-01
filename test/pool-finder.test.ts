import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PoolFinder } from '../src/app/pool-finder.ts';
import type { PoolListing } from '../src/app/pool-listing.ts';
import type { FinderPool, GaugeAprs } from '../src/pools.ts';
import type { AppPlatform, ApiRequest } from '../src/app/device.ts';
import { DexPages } from '../src/app/dex-pages.ts';

const opportunities = readFileSync(new URL('./fixtures/merkl-opportunities.json', import.meta.url), 'utf8');
const ZERO = '0x0000000000000000000000000000000000000000';
const BOLD = '0x5d0ed52610c76d7bf729130ce7ddc0488b2f4bd0a0db1f12adbe6a32deaff893';

function platform(asked: string[]): AppPlatform {
  const store = new Map<string, string>();
  return {
    storage: { get: (key: string) => store.get(key), set: (key: string, value: string) => void store.set(key, value), remove: (key: string) => void store.delete(key) },
    // Merkl answers, KyberSwap and the others do not
    request: async (request: ApiRequest) => {
      asked.push(request.url);
      return request.url.startsWith('https://api.merkl.xyz/') ? { status: 200, body: opportunities } : { status: 503, body: '' };
    },
  } as unknown as AppPlatform;
}

test("pool finder: Merkl's Uniswap V4 pools are checked on the chain, KyberSwap is not needed for them", async () => {
  const asked: string[] = [];
  const looked: string[] = [];
  const finder = new PoolFinder(platform(asked), () => undefined, undefined, undefined, async (chainId, poolId) => {
    looked.push(`${chainId}:${poolId}`);
    // BOLD/USDC without a hook, ETH/AUTO with one that has a say in deposits
    return { currency0: '', currency1: '', fee: 3000, hooks: poolId === BOLD ? ZERO : '0x0000000000000000000000000000000000000ac4' };
  });
  await finder.refresh();
  assert.deepEqual(finder.state().pools.map((pool) => pool.pair).sort(), ['BOLD/USDC', 'PAXG/USDC', 'SPC/USDC']);
  assert.ok(looked.includes(`1:${BOLD}`));
  assert.equal(asked.filter((url) => url.includes('kyberswap') && url.toLowerCase().includes(BOLD)).length, 0, 'KyberSwap not asked for a pool the chain knows');

  // a hook the bot can live with: listed, with the positions' part of the fee and what a swap costs
  const hook = { hook: '0x00000000000000000000000000000000000010cc', lpPips: 3000, hookPips: 7000, totalPips: 10_000 };
  const hooked = new PoolFinder(platform([]), () => undefined, undefined, undefined, async () => ({ currency0: '', currency1: '', fee: 0x800000, hooks: hook.hook, hook }));
  await hooked.refresh();
  const bold = hooked.state().pools.find((pool) => pool.pair === 'BOLD/USDC')!;
  assert.deepEqual([bold.fee, bold.hook], [3000, hook]);

  // the chain does not know it and KyberSwap does not answer: left out, the others stay
  const without = new PoolFinder(platform([]), () => undefined, undefined, undefined, async () => {
    throw new Error('unknown pool');
  });
  await without.refresh();
  assert.deepEqual(without.state().pools.map((pool) => pool.pair).sort(), ['PAXG/USDC', 'SPC/USDC']);
});

test('pool finder: the DEX pages join the list page by page and are kept between starts', async () => {
  const pages = JSON.parse(readFileSync(new URL('./fixtures/gecko-pages.json', import.meta.url), 'utf8')) as Record<string, unknown>;
  const store = new Map<string, string>();
  const asked: string[] = [];
  let refusals = 1;
  const phone = {
    storage: { get: (key: string) => store.get(key), set: (key: string, value: string) => void store.set(key, value), remove: (key: string) => void store.delete(key) },
    request: async (request: ApiRequest) => {
      asked.push(request.url);
      const network = /networks\/([^/]+)\/dexes\/.*page=1&/.exec(request.url)?.[1];
      if (!request.url.includes('/dexes/')) return { status: 503, body: '' };
      // refused once for too many calls: the page is asked again
      if (network === 'bsc' && refusals-- > 0) return { status: 429, body: '' };
      // GeckoTerminal answers the V4 page of Ink, the pages of the other DEXes there are empty
      const page = network && (network !== 'unichain') && !request.url.includes('sushiswap') && !request.url.includes('pancakeswap-v3-robinhood') ? pages[network] : undefined;
      return { status: 200, body: JSON.stringify(page ?? { data: [] }) };
    },
  } as unknown as AppPlatform;
  const keys: string[] = [];
  const v4Key = async (chainId: string, poolId: string) => {
    keys.push(`${chainId}:${poolId.slice(0, 10)}`);
    const hooks = poolId.startsWith('0x92775802') ? '0xe449E013004DB4a5681E9622ca10c5Ba0eA610cc' : '0x0000000000000000000000000000000000000000';
    return { currency0: '0x2D270e6886d130D724215A266106e6832161EAEd', currency1: '0xaD09cD20e513e4D8Cb78036f77aB9AFde8555929', fee: 2500, tickSpacing: 50, hooks };
  };
  const reader = new DexPages(phone, v4Key, { between: 0, retry: 0 });
  const finder = new PoolFinder(phone, () => undefined, undefined, undefined, undefined, reader);
  await finder.refresh();
  await reader.refresh();
  const pairs = () => finder.state().pools.map((pool) => `${pool.pair} ${pool.bot}`).sort();
  const expected = ['GEOD/USDT quickswap-v3', 'O/USDT pancake-v3', 'PONS/WETH ramses-v3', 'SPY/USDG ramses-v3', 'khype/USDC uniswap-v4'];
  assert.deepEqual(pairs(), expected);
  assert.deepEqual(keys.sort(), ['57073:0x92775802', '57073:0xdeb0e93e'], 'the V4 pools with money in them, one has a hook');
  assert.equal(asked.filter((url) => url.includes('pancakeswap-v3-bsc/pools?page=1&')).length, 2);

  // younger than an hour: not read again, and there at the next start of the app
  const before = asked.length;
  await reader.refresh();
  const next = new DexPages(phone, v4Key, { between: 0, retry: 0 });
  assert.equal(next.pools().length, 5);
  await next.refresh();
  assert.equal(asked.length, before);

  // kept by a version of the app that left the V4 pools with a hook out: shown, but read again at once
  const kept = JSON.parse(phone.storage.get('dexPages')!) as { rules?: number };
  delete kept.rules;
  phone.storage.set('dexPages', JSON.stringify(kept));
  const updated = new DexPages(phone, v4Key, { between: 0, retry: 0 });
  assert.equal(updated.pools().length, 5);
  await updated.refresh();
  assert.ok(asked.length > before);
});

test('pool finder: started without a network it reads the lists again by itself', async () => {
  const asked: string[] = [];
  const online = platform(asked);
  let down = true;
  const offline = { ...online, request: async (request: ApiRequest, timeoutMs: number) => (down ? { status: 0, body: '' } : online.request!(request, timeoutMs)) } as AppPlatform;
  const finder = new PoolFinder(offline, () => undefined, undefined, undefined, async () => ({ currency0: '', currency1: '', fee: 3000, hooks: ZERO }), undefined, undefined, 20);
  await finder.refresh();
  assert.match(finder.state().error ?? '', /Pool-Listen nicht geladen/);
  down = false;
  for (let i = 0; i < 100 && finder.state().error; i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(finder.state().error, undefined);
  assert.ok(finder.state().pools.length >= 3);
  // it answered: no more readings by itself
  const count = asked.length;
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(asked.length, count);
});

const AERO_POOLS = [1, 2, 3].map((n) => `0x${String(n).repeat(40)}`);
/** An Aero pool of Base as the directory names it, or (with its gauge) as the app reads it from the chain. */
const aero = (address: string, rewards?: number): FinderPool => ({
  id: `8453:${address}`,
  chain: 'Base',
  chainId: '8453',
  address,
  project: 'aero-slipstream',
  dex: 'Aerodrome',
  pair: 'WETH/USDC',
  tokens: ['0x4200000000000000000000000000000000000006', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'],
  categories: ['crypto'],
  kind: 'ETH/Stable',
  tvlUsd: 1_000_000,
  apy: 20,
  apyBase: 20,
  tickSpacing: Number(address[2]),
  url: '',
  bot: 'aero',
  sources: [rewards === undefined ? 'dexscreener' : 'chain'],
  ...(rewards === undefined ? {} : { gauge: { ranges: [], stakedShare: 0.5, reward: 'AERO', rewardsUsdYear: rewards } as unknown as GaugeAprs }),
}) as FinderPool;
const directory = (pools: readonly FinderPool[]) => ({ entries: () => pools, gone: () => false, has: () => true, renewed: (pool: FinderPool) => pool, refresh: async () => undefined, fresh: () => true, onLoaded: () => undefined, counted: () => undefined }) as unknown as PoolListing;
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test('pool finder: the pools on screen are asked for before all others, and the last gauges stay until the chain is read', async () => {
  const first: string[][] = [];
  let few: (pools: readonly FinderPool[]) => void = () => undefined;
  let chain: (answer: { pools: FinderPool[]; failed: string[] }) => void = () => undefined;
  let came: ((pools: readonly FinderPool[]) => void) | undefined;
  const reader = {
    read: (tell?: (pools: readonly FinderPool[]) => void) => ((came = tell), new Promise<{ pools: FinderPool[]; failed: string[] }>((resolve) => (chain = resolve))),
    few: async (wanted: readonly FinderPool[], tell: (pools: readonly FinderPool[]) => void) => (first.push(wanted.map((pool) => pool.address!)), void (few = tell)),
  };
  const listed = AERO_POOLS.map((address) => aero(address));
  const finder = new PoolFinder(platform([]), () => undefined, undefined, reader, undefined, undefined, undefined, undefined, directory(listed));
  const gauges = () => finder.state().pools.filter((pool) => pool.bot === 'aero').map((pool) => pool.gauge?.rewardsUsdYear);
  finder.first(listed);
  assert.equal(first.length, 0, 'ohne Durchgang nichts zu fragen');
  const reading = finder.refresh();
  await tick();
  assert.deepEqual(gauges(), [undefined, undefined, undefined]);
  finder.first(finder.state().pools.slice(0, 2));
  finder.first(finder.state().pools.slice(0, 2));
  assert.equal(first.length, 1, 'jeder nur einmal');
  assert.equal(first[0]!.length, 2);
  const [asked] = first[0]!;
  few([aero(asked!, 7)]);
  await tick();
  assert.deepEqual(finder.state().pools.find((pool) => pool.address === asked)!.gauge!.rewardsUsdYear, 7);
  assert.equal(finder.state().loading, true, 'und der große Durchgang läuft noch');
  chain({ pools: AERO_POOLS.map((address) => aero(address, 100)), failed: [] });
  await reading;
  assert.deepEqual(gauges(), [100, 100, 100]);
  // (an answer that comes after the whole reading is older than it)
  few([aero(asked!, 8)]);
  await tick();
  assert.deepEqual(gauges(), [100, 100, 100]);
  finder.first(listed);
  assert.equal(first.length, 1, 'alles gelesen');

  // the next reading: what the directory does not say stays, a chain that answers first is shown at once
  const again = finder.refresh();
  await tick();
  assert.deepEqual(gauges(), [100, 100, 100], 'bis 2.3.3 waren die Karten hier leer');
  came!([aero(AERO_POOLS[1]!, 200)]);
  await new Promise((resolve) => setTimeout(resolve, 1_700));
  assert.deepEqual(gauges().sort(), [100, 100, 200]);
  // (an answer to the reading before this one)
  few([aero(asked!, 8)]);
  await tick();
  assert.deepEqual(gauges().sort(), [100, 100, 200]);
  chain({ pools: [aero(AERO_POOLS[0]!, 300), aero(AERO_POOLS[1]!, 300)], failed: [] });
  await again;
  // the third has no gauge any more
  assert.deepEqual(gauges().sort(), [300, 300, undefined]);
});

test('pool finder: a list that takes long to put together is not put together anew for each source', async () => {
  let drawn = 0;
  let busy = 0;
  const slow = directory([]);
  // (40 ms each time the list is put together)
  slow.entries = () => {
    const from = performance.now();
    while (performance.now() - from < 40);
    busy++;
    return [];
  };
  let chain: (answer: { pools: FinderPool[]; failed: string[] }) => void = () => undefined;
  const reader = { read: () => new Promise<{ pools: FinderPool[]; failed: string[] }>((resolve) => (chain = resolve)) };
  const finder = new PoolFinder(platform([]), () => drawn++, undefined, reader, async () => ({ currency0: '', currency1: '', fee: 3000, hooks: ZERO }), undefined, undefined, undefined, slow);
  const reading = finder.refresh();
  await tick();
  for (let i = 0; i < 10; i++) await tick();
  const sources = busy;
  assert.ok(sources <= 2, `${sources}-mal zusammengestellt`);
  // looked up by hand: at once
  finder.add([aero(AERO_POOLS[2]!)]);
  assert.equal(busy, sources + 1);
  assert.ok(finder.state().pools.some((pool) => pool.address === AERO_POOLS[2]));
  chain({ pools: [aero(AERO_POOLS[0]!, 5)], failed: [] });
  await reading;
  assert.equal(finder.state().pools.find((pool) => pool.address === AERO_POOLS[0])?.gauge?.rewardsUsdYear, 5, 'am Ende steht alles da');
  assert.ok(finder.state().pools.length >= 5);
});
