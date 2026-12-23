import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PoolFinder } from '../src/app/pool-finder.ts';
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
