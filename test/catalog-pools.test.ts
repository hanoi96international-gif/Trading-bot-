// The pools the app was made with, for the pool finder while the app's own directory of pools is not there.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CatalogPools } from '../src/app/catalog-pools.ts';
import type { RwaPool } from '../src/rwa.ts';
import { useDelay } from '../src/timers.ts';

const known = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-pairs.json', import.meta.url), 'utf8')) as { pairs: { pairAddress: string }[] };
/** What DexScreener says of the pools a call asks for. */
const answerTo = (url: string): string => JSON.stringify({ ...known, pairs: known.pairs.filter(({ pairAddress }) => url.includes(pairAddress.toLowerCase())) });
const GLD: RwaPool = {
  chainId: '4663',
  address: '0x7a6a053eccf1446a2633e05aa6d40d09381997ec',
  dex: 'uniswap-v3',
  fee: 3000,
  tokens: ['0x5fc5360d0400a0fd4f2af552add042d716f1d168', '0xc9a981fee1f9dec688bb123ccdecc63d0debfc4e'],
};
const SPY: RwaPool = {
  chainId: '4663',
  address: '0xfe2a80bb5618fd14984b92ca6d45bf5ba67443ddb1435e28b2e48df2fc1526cd',
  dex: 'uniswap-v4',
  fee: 3000,
  tokens: ['0x117cc2133c37b721f49de2a7a74833232b3b4c0c', '0x5fc5360d0400a0fd4f2af552add042d716f1d168'],
};
/** Thirty pools more: the next one needs a second call. */
const MANY: RwaPool[] = Array.from({ length: 29 }, (_, index) => ({ ...GLD, address: `0x${(index + 1).toString(16).padStart(40, '0')}` }));

/** The phone with DexScreener behind it; `status` answers a call otherwise. */
function phone(status: (url: string) => number = () => 200) {
  const store = new Map<string, string>();
  const calls: string[] = [];
  const platform = {
    storage: { get: (key: string) => store.get(key), set: (key: string, value: string) => void store.set(key, value), remove: (key: string) => void store.delete(key) },
    request: async ({ url }: { url: string }) => {
      calls.push(url);
      const code = status(url);
      return { status: code, body: code === 200 ? answerTo(url) : '' };
    },
  };
  return { platform: platform as never, calls };
}

test('the pools of the catalog: read for the pool finder, kept for an hour and between starts, read again after an update of the app', async () => {
  const waits: number[] = [];
  useDelay(async (ms) => void waits.push(ms));
  try {
    let refused = false;
    // the first call is refused once ("too many calls")
    const { platform, calls } = phone(() => (refused ? 200 : ((refused = true), 429)));
    const pools = new CatalogPools(platform, [GLD], []);
    const seen: number[] = [];
    pools.onLoaded(() => seen.push(pools.pools().length));
    await pools.refresh();
    assert.deepEqual(calls, Array(2).fill(`https://api.dexscreener.com/latest/dex/pairs/robinhood/${GLD.address}`));
    assert.deepEqual(waits, [20_000], 'nach „zu viele Anfragen“ länger warten');
    assert.deepEqual(seen, [1]);
    assert.equal(pools.pools()[0]?.pair, 'USDG/GLD');
    await pools.refresh();
    const again = new CatalogPools(platform, [GLD], []);
    assert.equal(again.pools()[0]?.pair, 'USDG/GLD');
    await again.refresh();
    assert.equal(calls.length, 2, 'derselbe Katalog: noch frisch');
    // an update of the app with one pool more: asked at once, the kept ones stay until then
    const updated = new CatalogPools(platform, [GLD, SPY], []);
    assert.equal(updated.pools().length, 1);
    await updated.refresh();
    assert.equal(calls.length, 3);
    assert.deepEqual(updated.pools().map(({ pair }) => pair).sort(), ['SPY/USDG', 'USDG/GLD']);
    await updated.refresh();
    assert.equal(calls.length, 3, 'einmal gelesen reicht');
    await updated.refresh(0);
    assert.equal(calls.length, 4, 'auf Wunsch sofort');
  } finally {
    useDelay(undefined);
  }
});

test('the pools of the catalog: a call without an answer costs no pool, and is made again at the next chance', async () => {
  const waits: number[] = [];
  useDelay(async (ms) => void waits.push(ms));
  try {
    let down = '';
    const { platform, calls } = phone((url) => (down && url.includes(down) ? 503 : 200));
    // two calls: the other thirty pools are all of the first
    const pools = new CatalogPools(platform, [SPY, ...MANY, GLD], []);
    await pools.refresh();
    assert.equal(calls.length, 2);
    assert.deepEqual(waits, [400], 'eine Pause zwischen den Aufrufen');
    assert.equal(pools.pools().length, 2);
    // the call for GLD alone fails: its numbers of the last reading stay beside those just read
    down = GLD.address;
    await pools.refresh(0);
    assert.deepEqual(pools.pools().map(({ pair }) => pair).sort(), ['SPY/USDG', 'USDG/GLD']);
    calls.length = 0;
    await pools.refresh();
    assert.equal(calls.length, 2, 'nicht erst in einer Stunde');
    // nobody answers: everything stays, and nobody is told
    down = 'dexscreener';
    let told = 0;
    pools.onLoaded(() => told++);
    await pools.refresh(0);
    assert.deepEqual([pools.pools().length, told], [2, 0]);
    // … also after a new start
    const again = new CatalogPools(platform, [SPY, ...MANY, GLD], []);
    assert.equal(again.pools().length, 2);
    calls.length = 0;
    await again.refresh();
    assert.equal(calls.length, 2);
    // all back: kept for an hour again
    down = '';
    await again.refresh();
    calls.length = 0;
    await again.refresh();
    assert.equal(calls.length, 0);
    // an app too old for the calls, and damaged data of the last start
    await new CatalogPools({ storage: { get: () => '{"updatedAt":1,"pools":[null,{"id":5}]}' } } as never, [GLD], []).refresh(0);
  } finally {
    useDelay(undefined);
  }
});

test('the pools of the catalog: none is asked for while the directory of pools is of today; an old one names more of them', async () => {
  useDelay(async () => undefined);
  try {
    const { platform, calls } = phone();
    let [fresh, onSolana] = [true, true];
    const listing = { fresh: () => fresh, freshOnSolana: () => onSolana, pools: () => [SPY], solanaPools: () => [] };
    const orca = { address: 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE', dex: 'orca' as const, fee: 400, tokens: ['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'] as [string, string] };
    const pools = new CatalogPools(platform, [GLD], [orca], undefined, listing as never);
    await pools.refresh(0);
    assert.deepEqual([calls.length, pools.pools().length], [0, 0]);
    // (the program that makes the directory may know today's pools on the EVM chains alone)
    onSolana = false;
    await pools.refresh();
    assert.deepEqual(calls.map((url) => /\/pairs\/(\w+)\//.exec(url)![1]), ['solana'], 'andere Pools zu fragen: gleich');
    fresh = false;
    calls.length = 0;
    await pools.refresh();
    assert.ok(calls[0]!.includes(GLD.address) && calls[0]!.includes(SPY.address), calls[0]);
    assert.deepEqual(pools.pools().map(({ pair }) => pair).sort(), ['SPY/USDG', 'USDG/GLD']);
  } finally {
    useDelay(undefined);
  }
});

test('the pools of the catalog: what a hook takes now is asked anew; with one that takes too much a pool goes, without an answer it stays', async () => {
  useDelay(async () => undefined);
  try {
    const hook = { hook: `0x${'8'.repeat(40)}`, lpPips: 3_000, hookPips: 1_000, totalPips: 4_000 };
    const hooked: RwaPool = { ...SPY, hook };
    const key = { currency0: SPY.tokens[0], currency1: SPY.tokens[1], fee: 0x800000, tickSpacing: 60, hooks: hook.hook };
    const read = async (v4Pool: () => Promise<unknown>) => {
      const pools = new CatalogPools(phone().platform, [GLD, hooked], [], v4Pool as never);
      const seen: number[] = [];
      pools.onLoaded(() => seen.push(pools.pools().length));
      await pools.refresh();
      const now = pools.pools().find(({ address }) => address === SPY.address);
      return [seen.join(), now?.hook?.lpPips, now?.hook?.totalPips];
    };
    assert.deepEqual(await read(async () => ({ ...key, hook: { ...hook, lpPips: 6_000, totalPips: 9_000 } })), ['2,2', 6_000, 9_000], 'erst die Pools, dann ihre Hooks');
    assert.deepEqual(await read(async () => key), ['2,1', undefined, undefined], 'nimmt inzwischen zu viel');
    assert.deepEqual(await read(async () => Promise.reject(new Error('stumm'))), ['2', 3_000, 4_000]);
  } finally {
    useDelay(undefined);
  }
});
