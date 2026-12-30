import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkedPool } from '../src/pool-check.ts';
import { type DirectoryPool, type OtherPool, directoryEntry, keptOf, otherEntry, packDirectory, readDirectory, renewed } from '../src/pool-directory.ts';
import { PoolListing } from '../src/app/pool-listing.ts';
import { PoolFinder } from '../src/app/pool-finder.ts';
import { RwaMarket } from '../src/app/rwa-market.ts';
import type { AppPlatform } from '../src/app/device.ts';
import { type FinderPool, rankPools } from '../src/pools.ts';
import { mergedPools } from '../src/market-price.ts';
import { venueName } from '../src/pool-numbers.ts';
import { mergePools } from '../src/pool-sources.ts';
import { keyOfListed } from './pool-directory-helpers.ts';

const USDG = '0xe343167631d89b6ffc58b88d6b7fb0228795491d';
const WSPYX = '0xe7e553cd128f0011777323a0b44a7b96ea1cb540';
const WQQQX = '0x4c1ae29c159838fc1b224636e28e086eb69101f7';
const POOL = '0x06fb000fe9c6505eb3b2cdf52445d8c7d5690f47';

const pool = (more: Partial<DirectoryPool> = {}): DirectoryPool => ({
  chainId: '57073',
  address: POOL,
  dex: 'uniswap-v3',
  fee: 500,
  share: 0.75,
  tokens: [USDG, WSPYX],
  symbols: ['USDG', 'wSPYx'],
  tvlUsd: 60_000,
  volumeUsd1d: 200_000,
  ...more,
});

test('directory: what is written is read again, with everything of a pool', () => {
  const hooked = keyOfListed();
  const { share: _share, ...whole } = pool();
  const pools = [pool(), { ...whole, ...hooked, recent: 0.5, weekUsd: 90_000, createdAt: 1_798_300_800_000, tvlUsd: 500_000 }];
  const solana = [{ address: '7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm', dex: 'meteora' as const, fee: 2_000, binStep: 20, tokens: ['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'] as [string, string] }];
  const others: OtherPool[] = [{ chainId: '57073', address: `0x${'ab'.repeat(20)}`, venue: 'Uniswap V2', tokens: pool().tokens, symbols: pool().symbols, tvlUsd: 9_000, volumeUsd1d: 12, reason: 'V2' }];
  const read = readDirectory(JSON.parse(JSON.stringify(packDirectory({ at: 1_798_355_000_000, pools, others, solana, tokens: [] }))));
  assert.equal(read.at, 1_798_355_000_000);
  // the largest first
  assert.deepEqual(read.pools, [pools[1], pools[0]]);
  assert.deepEqual(read.solana, solana);
  assert.deepEqual(read.others, others);
});

test('directory: a DEX\'s fee pool goes with the entry of the fee pool, not with the one with the farm', () => {
  const HYPE = '0x5555555555555555555555555555555555555555';
  const USDC = '0xb88339cb7199b77e23db6e890353e22632ba630f';
  const listed = pool({ chainId: '999', dex: 'kittenswap', fee: 1_000, share: 0.5, tokens: [HYPE, USDC], symbols: ['WHYPE', 'USDC'], tvlUsd: 1_070_000, feePool: true });
  const [read] = readDirectory(JSON.parse(JSON.stringify(packDirectory({ at: 1, pools: [listed], others: [], solana: [], tokens: [] })))).pools;
  assert.equal(read!.feePool, true);
  const entry = directoryEntry(read!)!;
  const llama = (id: string, tvlUsd: number, feePool?: boolean): FinderPool => ({ ...entry, id, address: undefined, sources: ['defillama'], tvlUsd, feePool });
  const merged = mergePools([llama('farm', 207_000), llama('fees', 1_068_000, true)], [[entry]]);
  assert.deepEqual(merged.map((one) => [one.id, one.address]), [['farm', undefined], ['fees', POOL]]);
});

test('directory: entries that make no sense are left out, another file is refused', () => {
  const packed = packDirectory({ at: 1, pools: [pool()], others: [], solana: [], tokens: [] });
  const broken = structuredClone(packed) as unknown as { chains: Record<string, { p: unknown[][] }> };
  const row = broken.chains['57073']!.p[0]!;
  broken.chains['57073']!.p.push(['kein-dex', ...row.slice(1)], [row[0], '0x12', ...row.slice(2)], [...row.slice(0, 2), 0, 0, ...row.slice(4)], [...row.slice(0, 2), 0, 9, ...row.slice(4)], [...row.slice(0, 5), -1, 0], null as never);
  assert.equal(readDirectory(broken).pools.length, 1);
  assert.throws(() => readDirectory({ v: 99, at: 1, chains: {} }), /unlesbar/);
  assert.throws(() => readDirectory('404: Not Found'), /unlesbar/);
  // a pool of a DEX the app has no contracts of on that chain
  assert.equal(readDirectory(packDirectory({ at: 1, pools: [pool({ dex: 'ramses-v3' })], others: [], solana: [], tokens: [] })).pools.length, 0);
});

test('directory: the APR is the fees of the last 24 hours the positions keep over the money in the pool', () => {
  const entry = directoryEntry(pool())!;
  // 200,000 $ at 0.05 %, three quarters of it for the positions: 75 $ a day on 60,000 $
  assert.ok(Math.abs(entry.apy - (75 * 36_500) / 60_000) < 1e-9);
  assert.equal(entry.id, `57073:${POOL}`);
  assert.deepEqual([entry.pair, entry.bot, entry.sources, entry.apyReward], ['USDG/wSPYx', 'uniswap-v3', ['dexscreener'], undefined]);
  assert.equal(entry.categories.includes('etf'), true, 'steht bei den Fonds');
  // without a share read at the pool the DEX's usual one; Uniswap V4's fee is all theirs
  assert.equal(keptOf(pool({ share: undefined })), 0.000375);
  assert.equal(keptOf(pool({ dex: 'uniswap-v4', share: undefined })), 0.0005);
});

test('directory: a pool of another source gets its numbers of today, and keeps the rest', () => {
  const llama: FinderPool = { ...directoryEntry(pool())!, id: 'llama', sources: ['defillama'], tvlUsd: 60_000, volumeUsd1d: 700_000, apyBase: 160, apyReward: 5, apy: 165, apyMean30d: 42, feesUsd1d: 263 };
  const now = renewed(llama, pool());
  assert.equal(now.volumeUsd1d, 200_000);
  assert.ok(Math.abs(now.apyBase! - 45.625) < 1e-6, String(now.apyBase));
  assert.deepEqual([now.apyReward, now.apyMean30d, now.id], [5, 42, 'llama']);
  assert.ok(Math.abs(now.apy - 50.625) < 1e-6);
  assert.equal(now.check, undefined, 'kein Hinweis: das ist nur die neuere Zahl');
  // the money is gone since the source counted it
  assert.equal(renewed(llama, pool({ tvlUsd: 300, volumeUsd1d: 0, recent: 0 })).check?.emptied, true);
});

test("directory: the fee named is the pool's own, and a second look changes nothing", () => {
  const live = (now: DirectoryPool) => ({ heldUsd: now.tvlUsd, fee: now.fee, lpFeeShare: now.dex === 'uniswap-v4' ? 1 : now.share, live: { volumeUsd1d: now.volumeUsd1d, tvlUsd: now.tvlUsd, recent: now.recent } });
  const cases: [Partial<FinderPool>, DirectoryPool][] = [
    // Ramses changes it, GeckoTerminal has the one in the pool's name
    [{ bot: 'ramses-v3', chainId: '4663', sources: ['geckoterminal'], fee: 10_000 }, pool({ chainId: '4663', dex: 'ramses-v3', fee: 800, share: 0.75, tvlUsd: 384_072, volumeUsd1d: 1_555_907, recent: 1.1 })],
    // KyberSwap's has Uniswap's own part in it
    [{ bot: 'uniswap-v4', sources: ['kyberswap'], fee: 6 }, pool({ dex: 'uniswap-v4', fee: 5, share: undefined, recent: 0.9 })],
    // less in it than counted, and hardly traded
    [{ bot: 'uniswap-v4', sources: ['defillama'], fee: 500, tvlUsd: 100_000 }, pool({ dex: 'uniswap-v4', share: undefined, recent: 0.12 })],
    [{ sources: ['defillama'], tvlUsd: 100_000 }, pool({ recent: 0.05 })],
  ];
  for (const [entry, now] of cases) {
    const before: FinderPool = { ...directoryEntry(now)!, volumeUsd1d: 180_000, apy: 100, apyBase: 100, lpShare: undefined, ...entry };
    const first = renewed(before, now);
    assert.equal(first.fee, now.fee);
    assert.equal(first.check, undefined);
    const again = checkedPool(first, live(now));
    assert.ok(Math.abs(again.apy - first.apy) <= first.apy * 0.001, `${entry.bot ?? 'uniswap-v3'}: ${first.apy} → ${again.apy}`);
    assert.ok(Math.abs(renewed(first, now).apy - first.apy) <= first.apy * 0.001);
  }
  // what a hook takes the finder read itself, later than the directory
  const hook = { hook: `0x${'8'.repeat(40)}`, lpPips: 1_800, hookPips: 200, totalPips: 2_000 };
  assert.equal(renewed({ ...directoryEntry(pool())!, bot: 'uniswap-v4', hook }, pool({ dex: 'uniswap-v4', hook: { ...hook, lpPips: 3_000 } })).fee, 1_800);
});

const answer = (body: unknown, status = 200) => ({ status, body: typeof body === 'string' ? body : JSON.stringify(body) });
function platformOf(answers: (url: string) => { status: number; body: string }): { platform: AppPlatform; calls: string[] } {
  const calls: string[] = [];
  const kept = new Map<string, string>();
  return {
    calls,
    platform: {
      storage: { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value), remove: (key: string) => void kept.delete(key) },
      request: async ({ url }: { url: string }) => {
        calls.push(url);
        return answers(url);
      },
    } as unknown as AppPlatform,
  };
}

test('listing: its pools join the finder at once, DexScreener is not asked pool by pool while it is of today', async () => {
  const now = Date.now();
  const file = packDirectory({ at: now - 3_600_000, pools: [pool(), pool({ ...keyOfListed(), tokens: [USDG, WQQQX], symbols: ['USDG', 'wQQQx'] })], others: [], solana: [], tokens: [] });
  const { platform, calls } = platformOf((url) => (url.endsWith('/pools.json') ? answer(file) : answer('', 503)));
  const listing = new PoolListing(platform);
  const rwa = new RwaMarket(platform, () => undefined, 0, undefined, [], undefined, listing);
  const finder = new PoolFinder(platform, () => undefined, rwa, undefined, undefined, undefined, undefined, 60_000, listing);
  await finder.refresh();
  assert.deepEqual(finder.state().pools.map((entry) => entry.pair).sort(), ['USDG/wQQQx', 'USDG/wSPYx']);
  assert.deepEqual(finder.state().sources.find((source) => source.source === 'dexscreener'), { source: 'dexscreener', count: 2 });
  assert.equal(finder.state().error, undefined, 'eine Quelle hat geantwortet');
  assert.equal(finder.poolsWith('57073', WSPYX).length, 1);
  assert.equal(calls.filter((url) => url.includes('dexscreener.com')).length, 0);
});

test('listing: an old directory still names the pools, their numbers come from DexScreener', async () => {
  const file = packDirectory({ at: Date.now() - 30 * 3_600_000, pools: [pool()], others: [], solana: [], tokens: [] });
  const pair = { pairAddress: POOL, baseToken: { address: WSPYX, symbol: 'wSPYx' }, quoteToken: { address: USDG, symbol: 'USDG' }, liquidity: { usd: 50_000 }, volume: { h24: 100_000 } };
  const { platform, calls } = platformOf((url) => (url.endsWith('/pools.json') ? answer(file) : url.includes('/pairs/ink/') ? answer({ pairs: [pair] }) : answer('', 503)));
  const listing = new PoolListing(platform);
  const rwa = new RwaMarket(platform, () => undefined, 0, [], [], undefined, listing);
  const finder = new PoolFinder(platform, () => undefined, rwa, undefined, undefined, undefined, undefined, 60_000, listing);
  await finder.refresh();
  for (let turn = 0; turn < 50 && !finder.state().pools.length; turn++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(calls.filter((url) => url.includes('/pairs/ink/')).length, 1);
  assert.deepEqual(finder.state().pools.map((entry) => [entry.pair, entry.tvlUsd]), [['USDG/wSPYx', 50_000]]);
  assert.match(finder.state().sources.find((source) => source.source === 'dexscreener')!.error!, /alt/);
});

test('listing: a swap finds the pools DexScreener leaves out, waits for the first reading and does not ask in circles', async () => {
  let down = true;
  let now = Date.now();
  const small = pool({ ...keyOfListed(), tokens: [USDG, WSPYX], symbols: ['USDG', 'wSPYx'], tvlUsd: 1_500 });
  // (an old directory: which pools there are does not age)
  const { platform, calls } = platformOf(() => (down ? answer('', 503) : answer(packDirectory({ at: now - 30 * 3_600_000, pools: [small, pool(), pool({ address: `0x${'9'.repeat(40)}`, tokens: [USDG, WQQQX] })], others: [], solana: [], tokens: [] }))));
  const listing = new PoolListing(platform, () => now);
  assert.deepEqual(await listing.poolsOf('57073', WSPYX), []);
  assert.deepEqual(await listing.poolsOf('57073', WSPYX), []);
  assert.equal(calls.length, 1, 'eine Minute lang nicht noch einmal');
  down = false;
  now += 61_000;
  const found = await listing.poolsOf('57073', WSPYX.toUpperCase().replace('0X', '0x'));
  assert.deepEqual(found.map((entry) => entry.address), [POOL, small.address]);
  assert.deepEqual(await listing.poolsOf('1', WSPYX), []);
  assert.equal(calls.length, 2);
  // DexScreener's numbers win where it knows the pool
  const merged = mergedPools([{ ...found[1]!, liquidityUsd: 9 }], found);
  assert.deepEqual(merged.map((entry) => [entry.address, entry.liquidityUsd]), [[POOL, found[0]!.liquidityUsd], [small.address, 9]]);
});

test('listing: an older copy than the last one does not replace it', async () => {
  let at = Date.now() - 3_600_000;
  const { platform } = platformOf(() => answer(packDirectory({ at, pools: [pool()], others: [], solana: [], tokens: [] })));
  const listing = new PoolListing(platform);
  assert.equal(await listing.refresh(), undefined);
  const first = listing.at;
  at -= 7_200_000;
  await listing.refresh(0);
  assert.equal(listing.at, first);
});

test('directory: a pool the bot cannot manage is found by the search like the others, with its reason', () => {
  const v2: OtherPool = { chainId: '57073', address: `0x${'ab'.repeat(20)}`, venue: 'Uniswap V2', tokens: pool().tokens, symbols: pool().symbols, tvlUsd: 9_000, volumeUsd1d: 12, reason: 'V2' };
  const entry = otherEntry(v2)!;
  assert.deepEqual([entry.pair, entry.dex, entry.chain, entry.bot, entry.reason, entry.url], ['USDG/wSPYx', 'Uniswap V2', 'Ink', undefined, 'V2', `https://dexscreener.com/ink/${v2.address}`]);
  assert.equal(rankPools([entry], { group: 'etf', query: 'spyx ink' }).length, 1);
  assert.equal(rankPools([entry], { group: 'all', query: 'nvda' }).length, 0);
  // a reason this version of the app does not know
  const packed = JSON.parse(JSON.stringify(packDirectory({ at: 1, pools: [], others: [v2], solana: [], tokens: [] })));
  packed.chains['57073'].o[0][6] = 77;
  assert.equal(readDirectory(packed).others.length, 0);
});

test('finder: all pools of a fund on every chain it is on, by its addresses', () => {
  const here = directoryEntry(pool())!;
  const elsewhere = { ...here, id: 'x', chainId: '196' };
  const [, fund] = pool().tokens;
  const holding = { name: 'SPYx', at: new Set([`57073:${fund}`]) };
  assert.deepEqual(rankPools([here, elsewhere], { group: 'all', holding }).map((entry) => entry.id), [here.id]);
  assert.equal(rankPools([here, elsewhere], { group: 'all', holding: { name: 'SPYx', at: new Set([`57073:${fund}`, `196:${fund}`]) } }).length, 2);
});

test('DexScreener names of a DEX: its kind behind it, a factory address is no name', () => {
  assert.deepEqual([venueName('uniswap', ['v2']), venueName('metric'), venueName('aerodrome'), venueName('meteora', ['DLMM']), venueName('0x00a38533c68327abe0cc265436e036066e2d6b38')], ['Uniswap V2', 'Metric', 'Aerodrome (alt)', 'Meteora DLMM', 'DEX ohne Namen']);
});
