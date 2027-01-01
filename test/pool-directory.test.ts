import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkedPool } from '../src/pool-check.ts';
import { type DirectoryPool, type OtherPool, type SolanaDirectoryPool, directoryEntry, entryKey, keptOf, otherEntry, packDirectory, readDirectory, renewed, renewedOnSolana, solanaDirectoryEntry } from '../src/pool-directory.ts';
import { RWA_SOLANA } from '../src/rwa.ts';
import { PoolListing } from '../src/app/pool-listing.ts';
import { reasonText } from '../src/app/refusal-text.ts';
import { PoolFinder } from '../src/app/pool-finder.ts';
import { CatalogPools } from '../src/app/catalog-pools.ts';
import { DexPages } from '../src/app/dex-pages.ts';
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

const SOL = 'So11111111111111111111111111111111111111112';
const SOLANA_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const QUANTUM = 'QNTMzcEgmsTDz4wT7WPqRunJur6qWXUg4xDE2HWgC9M';
const onRaydium = (more: Partial<SolanaDirectoryPool> = {}): SolanaDirectoryPool => ({
  address: 'Br1S43TBmmsutYZJrcXHAHovZyeWEB9bvgwBSRhEd9pS',
  dex: 'raydium',
  fee: 2_500,
  tokens: [SOL, QUANTUM],
  symbols: ['SOL', 'QUANTUM'],
  tvlUsd: 6_000,
  volumeUsd1d: 4_000,
  feesUsd1d: 9.5,
  ...more,
});

test('directory: what is written is read again, with everything of a pool', () => {
  const hooked = keyOfListed();
  const { share: _share, ...whole } = pool();
  const pools = [pool(), { ...whole, ...hooked, recent: 0.5, weekUsd: 90_000, createdAt: 1_798_300_800_000, tvlUsd: 500_000 }];
  const solana = [{ address: '7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm', dex: 'meteora' as const, fee: 2_000, binStep: 20, tokens: ['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'] as [string, string] }];
  const others: OtherPool[] = [{ chainId: '57073', address: `0x${'ab'.repeat(20)}`, venue: 'Uniswap V2', tokens: pool().tokens, symbols: pool().symbols, tvlUsd: 9_000, volumeUsd1d: 12, reason: 'V2' }];
  const onSolana: SolanaDirectoryPool[] = [
    { address: solana[0]!.address, dex: 'meteora', fee: 2_000, binStep: 20, tokens: [SOL, SOLANA_USDC], symbols: ['SOL', 'USDC'], tvlUsd: 800_000, volumeUsd1d: 90_000, createdAt: 1_798_300_800_000 },
    onRaydium({ transferBps: [0, 50], weekUsd: 3_000 }),
  ];
  others.push({ chainId: 'solana', address: SOLANA_USDC, venue: 'Orca', tokens: [SOL, QUANTUM], symbols: ['SOL', 'QUANTUM'], tvlUsd: 2_000, volumeUsd1d: 0, reason: 'keine Range' });
  const read = readDirectory(JSON.parse(JSON.stringify(packDirectory({ at: 1_798_355_000_000, pools, others, onSolana: [onSolana[1]!, onSolana[0]!], solana, tokens: [] }))));
  assert.equal(read.at, 1_798_355_000_000);
  // the largest first
  assert.deepEqual(read.pools, [pools[1], pools[0]]);
  assert.deepEqual(read.solana, solana);
  assert.deepEqual(read.onSolana, onSolana);
  assert.deepEqual(read.others, others);
});

test('directory: pools on Solana that make no sense are left out, the addresses keep their capitals', () => {
  const packed = JSON.parse(JSON.stringify(packDirectory({ at: 1, pools: [], others: [], onSolana: [onRaydium()], solana: [], tokens: [] })));
  const row = packed.chains.solana.p[0];
  packed.chains.solana.t.push([POOL, 'EVM']);
  // another DEX, no address, the same token twice, one of another chain, no fee, a transfer that keeps nothing readable, no money
  packed.chains.solana.p.push(['uniswap-v3', ...row.slice(1)], [row[0], POOL, ...row.slice(2)], [...row.slice(0, 2), 0, 0, ...row.slice(4)], [...row.slice(0, 2), 0, 2, ...row.slice(4)], [...row.slice(0, 4), null, ...row.slice(5)], [...row.slice(0, 7), { x: [1] }], [...row.slice(0, 5), 'viel', 0], null);
  const read = readDirectory(packed);
  assert.deepEqual(read.onSolana, [onRaydium()]);
  assert.deepEqual(read.pools, []);
  // … and of the same rows on an EVM chain none
  packed.chains['57073'] = packed.chains.solana;
  assert.deepEqual(readDirectory(packed).pools, []);
});

test('directory: a DEX\'s fee pool goes with the entry of the fee pool, not with the one with the farm', () => {
  const HYPE = '0x5555555555555555555555555555555555555555';
  const USDC = '0xb88339cb7199b77e23db6e890353e22632ba630f';
  const listed = pool({ chainId: '999', dex: 'kittenswap', fee: 1_000, share: 0.5, tokens: [HYPE, USDC], symbols: ['WHYPE', 'USDC'], tvlUsd: 1_070_000, feePool: true });
  const [read] = readDirectory(JSON.parse(JSON.stringify(packDirectory({ at: 1, pools: [listed], others: [], onSolana: [], solana: [], tokens: [] })))).pools;
  assert.equal(read!.feePool, true);
  const entry = directoryEntry(read!)!;
  const llama = (id: string, tvlUsd: number, feePool?: boolean): FinderPool => ({ ...entry, id, address: undefined, sources: ['defillama'], tvlUsd, feePool });
  const merged = mergePools([llama('farm', 207_000), llama('fees', 1_068_000, true)], [[entry]]);
  assert.deepEqual(merged.map((one) => [one.id, one.address]), [['farm', undefined], ['fees', POOL]]);
});

test('directory: entries that make no sense are left out, another file is refused', () => {
  const packed = packDirectory({ at: 1, pools: [pool()], others: [], onSolana: [], solana: [], tokens: [] });
  const broken = structuredClone(packed) as unknown as { chains: Record<string, { p: unknown[][] }> };
  const row = broken.chains['57073']!.p[0]!;
  broken.chains['57073']!.p.push(['kein-dex', ...row.slice(1)], [row[0], '0x12', ...row.slice(2)], [...row.slice(0, 2), 0, 0, ...row.slice(4)], [...row.slice(0, 2), 0, 9, ...row.slice(4)], [...row.slice(0, 5), -1, 0], null as never);
  assert.equal(readDirectory(broken).pools.length, 1);
  assert.throws(() => readDirectory({ v: 99, at: 1, chains: {} }), /unlesbar/);
  assert.throws(() => readDirectory('404: Not Found'), /unlesbar/);
  // a pool of a DEX the app has no contracts of on that chain
  assert.equal(readDirectory(packDirectory({ at: 1, pools: [pool({ dex: 'ramses-v3' })], others: [], onSolana: [], solana: [], tokens: [] })).pools.length, 0);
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

test('directory: on Solana the DEX says itself what its positions got, and a pool of another source gets it', () => {
  const entry = solanaDirectoryEntry(onRaydium({ transferBps: [0, 50], weekUsd: 3_000 }))!;
  assert.deepEqual([entry.id, entry.pair, entry.solana, entry.fee, entry.address, entry.chain, entry.chainId, entry.transferFee], [`solana:${onRaydium().address}`, 'SOL/QUANTUM', 'raydium', 2_500, onRaydium().address, 'Solana', undefined, { symbol: 'QUANTUM', bps: 50 }]);
  // 9.50 $ a day on 6,000 $, not 4,000 $ traded at 0.25 % and Raydium's usual share (8.40 $)
  assert.ok(Math.abs(entry.apy - (9.5 * 36_500) / 6_000) < 1e-9);
  assert.ok(Math.abs(entry.apyBase7d! - entry.apy * 0.75) < 1e-9, 'die Woche zum selben Satz');
  assert.equal(entry.volumeUsd7d, 21_000);
  // without the DEX's own word: volume, fee and share
  assert.ok(Math.abs(solanaDirectoryEntry(onRaydium({ feesUsd1d: undefined }))!.apy - (4_000 * 0.0025 * 0.84 * 36_500) / 6_000) < 1e-9);
  // (where nobody names the fees, Meteora keeps a tenth of them)
  assert.ok(Math.abs(solanaDirectoryEntry(onRaydium({ dex: 'meteora', binStep: 10, feesUsd1d: undefined }))!.apy - (4_000 * 0.0025 * 0.9 * 36_500) / 6_000) < 1e-9);
  assert.equal(solanaDirectoryEntry(onRaydium({ tvlUsd: 90 })), undefined, 'zu klein');
  // the link below a pool: DexScreener does not know Byreal
  const link = (dex: SolanaDirectoryPool['dex']) => (({ url, sources }) => [new URL(url).host, sources])(solanaDirectoryEntry(onRaydium({ dex }))!);
  assert.deepEqual([link('pancake'), link('byreal')], [['dexscreener.com', ['dexscreener']], ['www.geckoterminal.com', ['geckoterminal']]]);
  const llama: FinderPool = { ...entry, id: 'llama', sources: ['defillama'], address: undefined, fee: undefined, tvlUsd: 7_000, volumeUsd1d: 9_000, feesUsd1d: 25, apy: 130, apyBase: 130, apyMean30d: 42 };
  const now = renewedOnSolana(llama, onRaydium());
  assert.deepEqual([now.id, now.fee, now.volumeUsd1d, now.apyMean30d, now.check], ['llama', 2_500, 4_000, 42, undefined]);
  assert.ok(Math.abs((now.apy * now.tvlUsd) / 36_500 - 9.5) < 1e-6);
  // the money is gone since the source counted it
  assert.equal(renewedOnSolana(llama, onRaydium({ tvlUsd: 1_100, volumeUsd1d: 0, feesUsd1d: 0 })).check?.emptied, true);
});

test('directory: how many pools of a chain are listed, and why the others are not', () => {
  const counts = [
    { chainId: '1', listed: 2_904, out: [{ reason: 'unbekannter Token', count: 911, tvlUsd: 1_234_567 }, { reason: 'Hook redet mit', count: 3, tvlUsd: 0 }] },
    { chainId: RWA_SOLANA, listed: 1_678, out: [] },
  ];
  const file = (of: object) => JSON.parse(JSON.stringify(packDirectory({ at: 1, pools: [], others: [], onSolana: [], solana: [], tokens: [], ...of }))) as { counts?: unknown[] };
  assert.deepEqual(readDirectory(file({ counts })).counts, counts);
  // a file of the program before 2.3.3 has none
  assert.equal(readDirectory(file({})).counts, undefined);
  // what is broken in it is left out, the rest stays
  const torn = file({ counts });
  torn.counts!.push(['56', -1, []], ['10'], 'x', null);
  (torn.counts![0] as [string, number, unknown[]])[2].push(['<b>böse</b>', 1, 1], ['zu wenig'], 7);
  assert.deepEqual(readDirectory(torn).counts, counts);
});

test('listing: what was found on each chain comes with the directory, and every reason has words', async () => {
  const counts = [{ chainId: '1', listed: 2, out: [{ reason: 'Hook redet mit', count: 3, tvlUsd: 0 }, { reason: 'Nachahmer', count: 1, tvlUsd: 9 }] }];
  const { platform } = platformOf((url) => (url.endsWith('/pools.json') ? answer(packDirectory({ at: Date.now(), pools: [], others: [], onSolana: [], solana: [], tokens: [], counts })) : answer('', 503)));
  const listing = new PoolListing(platform);
  assert.deepEqual(listing.counts(), [], 'vor dem ersten Lesen');
  await listing.refresh();
  assert.deepEqual(listing.counts(), counts);
  // one of the bot's own reasons, one of the program's, and one a later program came up with
  assert.deepEqual(['Hook redet mit', 'Nachahmer', 'etwas Neues'].map((reason) => reasonText(reason)[1]), ['Hook könnte dein Geld festhalten', 'Nachahmer', 'etwas Neues']);
  assert.match(reasonText('Nachahmer')[0], /^Einer seiner Token heißt nur so/);
});

test("directory: its own entries have these numbers already and are not reckoned again (the finder puts its list together many times)", () => {
  const hook = { hook: `0x${'8'.repeat(40)}`, lpPips: 1_800, hookPips: 200, totalPips: 2_000 };
  for (const now of [pool(), pool({ volumeUsd1d: 0, recent: 0 }), pool({ dex: 'uniswap-v4', share: undefined }), pool({ dex: 'uniswap-v4', share: undefined, fee: 1_800, hook })]) {
    const own = directoryEntry(now)!;
    assert.equal(renewed(own, now), own, now.dex);
    // with the rewards of another source on top as well
    const rewarded = { ...own, apyReward: 5, apy: own.apy + 5 };
    assert.equal(renewed(rewarded, now), rewarded);
    // one number of another day is enough to look again
    for (const other of [{ tvlUsd: now.tvlUsd * 3 }, { volumeUsd1d: now.volumeUsd1d + 50_000 }, { fee: now.fee * 2 }]) assert.notEqual(renewed(own, { ...now, hook: undefined, ...other }), own, JSON.stringify(other));
  }
  // a hook whose fee was read later than the directory's
  const later = pool({ dex: 'uniswap-v4', share: undefined, fee: 3_000, hook: { ...hook, lpPips: 3_000 } });
  assert.equal(renewed({ ...directoryEntry(later)!, hook }, later).fee, 1_800);
  const own = solanaDirectoryEntry(onRaydium())!;
  assert.equal(renewedOnSolana(own, onRaydium()), own);
  assert.notEqual(renewedOnSolana(own, onRaydium({ feesUsd1d: 30 })), own);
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
  const file = packDirectory({ at: now - 3_600_000, pools: [pool(), pool({ ...keyOfListed(), tokens: [USDG, WQQQX], symbols: ['USDG', 'wQQQx'] })], others: [], onSolana: [], solana: [], tokens: [] });
  const { platform, calls } = platformOf((url) => (url.endsWith('/pools.json') ? answer(file) : answer('', 503)));
  const listing = new PoolListing(platform);
  const finder = new PoolFinder(platform, () => undefined, new CatalogPools(platform, undefined, [], undefined, listing), undefined, undefined, undefined, undefined, 60_000, listing);
  await finder.refresh();
  assert.deepEqual(finder.state().pools.map((entry) => entry.pair).sort(), ['USDG/wQQQx', 'USDG/wSPYx']);
  assert.deepEqual(finder.state().sources.find((source) => source.source === 'dexscreener'), { source: 'dexscreener', count: 2 });
  assert.equal(finder.state().error, undefined, 'eine Quelle hat geantwortet');
  assert.equal(finder.poolsWith('57073', WSPYX).length, 1);
  assert.equal(calls.filter((url) => url.includes('dexscreener.com')).length, 0);
});

test('listing: the pools on Solana come with their numbers, nobody else is asked, and what DefiLlama says of them is put right', async () => {
  const other = { address: '7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm', symbols: ['SOL', 'USDC'] as [string, string], tokens: [SOL, SOLANA_USDC] as [string, string] };
  const orca = onRaydium({ ...other, dex: 'orca', fee: 400, tvlUsd: 100_000, volumeUsd1d: 50_000, feesUsd1d: 17.4 });
  const file = (at: number, onSolana: SolanaDirectoryPool[]) => packDirectory({ at, pools: [], others: [], onSolana, solana: [{ address: onRaydium().address, dex: 'raydium', fee: 2_500, tokens: [SOL, QUANTUM] }], tokens: [] });
  const llama = (pool: string, tokens: string[], symbol: string, tvlUsd: number, project = 'orca-dex', poolMeta?: string) => ({ pool, chain: 'Solana', project, ...(poolMeta ? { poolMeta } : {}), symbol, underlyingTokens: tokens, tvlUsd, apyBase: 80, apyReward: 0, apy: 80, apyMean30d: 33, volumeUsd1d: 40_000, exposure: 'multi', count: 90 });
  const yields = [
    llama('lebt', [SOLANA_USDC, SOL], 'USDC-SOL', 90_000),
    // DefiLlama counted money that is no longer there, at each of the DEXes; the last one's token nobody vouches for
    llama('leer', [SOL, QUANTUM], 'SOL-QUANTUM', 48_000),
    llama('leer-raydium', [SOL, QUANTUM], 'SOL-QUANTUM', 48_000, 'raydium-amm', 'Concentrated - 0.05%'),
    llama('leer-meteora', [SOL, QUANTUM], 'SOL-QUANTUM', 48_000, 'meteora-dlmm', '0.2% - binStep 20'),
    llama('leer-fremd', [SOL, '36AZNsJTtKTsE4jU7VPvvKwFX5x7LLAsbvcchoBxNUSD'], 'SOL-TRC20', 289_974, 'raydium-amm', 'Concentrated - 0.01%'),
    // (on the EVM chains the chain itself says what lies in a pool, once its row is shown)
    { ...llama('base', ['0x4200000000000000000000000000000000000006', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'], 'WETH-USDC', 500_000, 'uniswap-v3', '0.05%'), chain: 'Base' },
  ];
  const run = async (packed: unknown) => {
    const { platform, calls } = platformOf((url) => (url.endsWith('/pools.json') ? answer(packed) : answer('', 503)));
    const withYields = { ...platform, yieldPools: async () => answer(yields) } as unknown as AppPlatform;
    const listing = new PoolListing(withYields);
    const finder = new PoolFinder(withYields, () => undefined, new CatalogPools(withYields, [], [], undefined, listing), undefined, undefined, undefined, undefined, 60_000, listing);
    await finder.refresh();
    return { listing, calls, pools: finder.state().pools };
  };
  const { listing, calls, pools } = await run(file(Date.now() - 3_600_000, [orca, onRaydium()]));
  assert.equal(calls.filter((url) => url.includes('dexscreener.com')).length, 0);
  assert.deepEqual(pools.map(({ id }) => id).sort(), ['base', 'lebt', `solana:${onRaydium().address}`]);
  const alive = pools.find(({ id }) => id === 'lebt')!;
  assert.deepEqual([alive.address, alive.fee, alive.volumeUsd1d], [orca.address, 400, 50_000]);
  assert.ok(Math.abs(alive.apyMean30d! - 33 * 0.87) < 1e-9, 'der Verlauf von DefiLlama bleibt, ohne den Anteil, den Orca behält');
  assert.equal(listing.has('solana', orca.address), true);
  assert.equal(listing.has('solana', orca.address.toLowerCase()), false);
  // a directory of the program before this one knows Solana by the funds' pools alone: all stay, and DexScreener is asked
  const before = await run(file(Date.now() - 3_600_000, []));
  assert.deepEqual(before.pools.map(({ id }) => id).sort(), ['base', 'lebt', 'leer', 'leer-fremd', 'leer-meteora', 'leer-raydium']);
  const asked = () => before.calls.some((url) => url.includes('/pairs/solana/') && url.includes(onRaydium().address));
  for (let turn = 0; turn < 50 && !asked(); turn++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(asked());
  // … and what one of the day before yesterday did not have may be there by now
  const old = await run(file(Date.now() - 48 * 3_600_000, [orca, onRaydium()]));
  assert.deepEqual(old.pools.map(({ id }) => id).filter((id) => id.startsWith('leer')).sort(), ['leer', 'leer-fremd', 'leer-meteora', 'leer-raydium']);
  // … nor do they come back with the list of the last start of the app, when DefiLlama does not answer this time
  let [llamaUp, listed] = [true, false];
  const { platform } = platformOf((url) => (url.endsWith('/pools.json') && listed ? answer(file(Date.now() - 3_600_000, [orca, onRaydium()])) : answer('', 503)));
  const turning = { ...platform, yieldPools: async () => (llamaUp ? answer(yields) : answer('', 503)) } as unknown as AppPlatform;
  const started = async () => {
    const listing = new PoolListing(turning);
    const finder = new PoolFinder(turning, () => undefined, new CatalogPools(turning, [], undefined, undefined, listing), undefined, undefined, undefined, undefined, 0, listing);
    await finder.refresh();
    return finder.state().pools.map(({ id }) => id).sort();
  };
  assert.deepEqual(await started(), ['base', 'lebt', 'leer', 'leer-fremd', 'leer-meteora', 'leer-raydium']);
  [llamaUp, listed] = [false, true];
  assert.deepEqual(await started(), ['base', `solana:${orca.address}`, `solana:${onRaydium().address}`].sort());
});

test('finder: a pool GeckoTerminal alone names against a token nobody knows is shown once somebody has looked at it', async () => {
  // GeckoTerminal's answer for PancakeSwap V3 on Robinhood Chain (31.12.2026): U/USDG and SMK2/WETH are real, and "Pilly/USDG" with 1,009 million $ holds 500 million Pilly and not one cent
  const [u, smk2, pilly] = ['0x090f2f033c16fe92e28f0204435590548aedc3f0', '0xd8c884ee4f20cd48186c0ee83047371a6e752a85', '0x5df5668238176e10476662318cc6fc0f4a6dcff9'].map((address) => `4663:${address}`) as [string, string, string];
  const page = readFileSync(new URL('./fixtures/gecko-hoerensagen.json', import.meta.url), 'utf8');
  const listed = pool({ chainId: '4663', dex: 'pancake-v3', address: smk2.slice(5), fee: 10_000, tokens: ['0x0bd7d308f8e1639fab988df18a8011f41eacad73', '0x0d6b6f604c1bf5b3533c445334bb4e1044145688'], symbols: ['WETH', 'SMK2'], tvlUsd: 64_000, volumeUsd1d: 1_029 });
  const run = async (at: number | undefined, withListing = true, blanks: string[] = []) => {
    const { platform } = platformOf((url) => (url.endsWith('/pools.json') ? (at ? answer(packDirectory({ at, pools: [listed], others: [], onSolana: [], solana: [], tokens: [], blanks })) : answer('', 503)) : url.includes('pancakeswap-v3-robinhood') ? { status: 200, body: page } : answer('', 503)));
    const listing = withListing ? new PoolListing(platform) : undefined;
    const pages = new DexPages(platform, async () => assert.fail('kein Pool von Uniswap V4'), { between: 0, retry: 0 });
    const finder = new PoolFinder(platform, () => undefined, undefined, undefined, undefined, pages, undefined, 60_000, listing);
    await finder.refresh();
    await pages.refresh();
    return { finder, pages, ids: () => finder.state().pools.map(({ id }) => id).sort() };
  };
  const DAY = 24 * 3_600_000;
  // the directory of two days ago: its numbers do not count any more, which pools there are it still knows
  const { finder, ids } = await run(Date.now() - 2 * DAY);
  assert.deepEqual(ids(), [u, smk2].sort());
  // without a directory only what has two known tokens
  const { finder: without, ids: idsWithout } = await run(undefined);
  assert.deepEqual(idsWithout(), [u]);
  // one the user looked up is there: the app has read it on its chain, and its number counts where the others' is far off
  const own = (tvlUsd: number, id = smk2) => ({ ...finder.state().pools.find(({ id }) => id === smk2)!, id, address: id.slice(5), tvlUsd, sources: ['dexscreener' as const] });
  const money = (of: PoolFinder, id = smk2) => of.state().pools.find((pool) => pool.id === id)?.tvlUsd;
  without.add([own(63_000)]);
  assert.deepEqual([idsWithout(), Math.round(money(without)!)], [[u, smk2].sort(), 64_802], 'beide sagen dasselbe');
  without.add([own(9_000), own(2_400, pilly)]);
  assert.deepEqual([idsWithout(), money(without), money(without, pilly)], [[u, smk2, pilly].sort(), 9_000, 2_400]);
  // … also of one the directory hides for what another source says of it
  const hiding = await run(Date.now(), true, [u]);
  await hiding.pages.refresh();
  assert.deepEqual(hiding.ids(), [smk2]);
  for (const usd of [1_500, 4_000_000]) {
    hiding.finder.add([own(usd, u)]);
    assert.deepEqual([hiding.ids(), money(hiding.finder, u)], [[u, smk2].sort(), usd]);
  }
  // the program that makes the directory has none and judges them all (but the billion no pool holds)
  assert.deepEqual((await run(undefined, false)).ids(), [u, smk2].sort());
});

test('directory: what tells a pool without an address is what its DEX goes by, in any order of the tokens', () => {
  const [upper, other] = [WSPYX.replace('a1', 'A1').replace('0xe7', '0xE7'), USDG];
  const entry = (bot: DirectoryPool['dex'] | undefined, more: Partial<FinderPool> = {}) => entryKey({ chainId: '57073', bot, tokens: [upper, other], fee: 500, tickSpacing: 60, ...more } as FinderPool);
  const both = [USDG, WSPYX].sort().join('|');
  assert.equal(entry('uniswap-v3'), `57073|uniswap-v3|${both}|500`);
  assert.equal(entry('uniswap-v3', { tokens: [other, upper] }), entry('uniswap-v3'));
  assert.equal(entry('aerodrome-2'), `57073|aerodrome-2|${both}|60`, 'nach dem Abstand der Ticks');
  assert.deepEqual([entry('kittenswap'), entry('kittenswap', { feePool: true })], [`57073|kittenswap|${both}|0`, `57073|kittenswap|${both}|1`], 'ein Pool je Paar, dazu der Gebühren-Pool');
  for (const without of [entry(undefined), entry('uniswap-v3', { tokens: [USDG] as never }), entry('uniswap-v3', { chainId: undefined })]) assert.equal(without, undefined);
});

test('listing: what other sources name and is empty or made up leaves the finder, as long as the directory is of today', async () => {
  const [ether, usdc, usd3] = ['0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', '0x056b269eb1f75477a8666ae8c7fe01b64dd55ecc'];
  const entry = (more: object = {}) => ({ id: 'x', chainId: '1', bot: 'uniswap-v4', project: 'uniswap-v4', tokens: [usd3, usdc], fee: 20_000, ...more }) as unknown as FinderPool;
  const [invented, id] = [`0x${'ab'.repeat(20)}`, `0x${'cd'.repeat(32)}`];
  const HOUR = 3_600_000;
  const listed = async (at: number, blanks?: string[], pools: DirectoryPool[] = [pool()]) => {
    const file = JSON.parse(JSON.stringify(packDirectory({ at, pools, others: [], onSolana: [], solana: [], tokens: [], ...(blanks ? { blanks } : {}) })));
    const listing = new PoolListing(platformOf(() => answer(file)).platform);
    await listing.refresh();
    return listing;
  };
  const old = pool({ chainId: '8453', dex: 'aerodrome', address: `0x${'ef'.repeat(20)}`, fee: 400, tickSpacing: 100 });
  const listing = await listed(Date.now() - HOUR, [entryKey(entry())!, `56:${invented}`, `1:${id}`], [pool(), old]);
  assert.equal(listing.gone(entry()), true, 'ohne Adresse: nach dem, was seinen Pool ausmacht');
  assert.equal(listing.gone(entry({ tokens: [usdc, usd3] })), true);
  assert.equal(listing.gone(entry({ fee: 500 })), false, 'die andere Gebührenstufe ist ein anderer Pool');
  assert.equal(listing.gone(entry({ chainId: '56', bot: 'pancake-v3', address: `0x${'AB'.repeat(20)}` })), true);
  assert.equal(listing.gone(entry({ address: invented })), false, 'dieselbe Adresse auf einer anderen Chain');
  assert.equal(listing.gone(entry({ address: id })), true, 'Uniswap V4: die Nummer des Pools');
  assert.equal(listing.gone(entry({ bot: 'uniswap-v3', tokens: [ether, usdc], fee: 500 })), false, 'nichts gegen ihn gesagt');
  // rewards of its own bring people to a pool with little in it
  assert.equal(listing.gone(entry({ merkl: { apr: 12 } })), false);
  assert.equal(listing.gone(entry({ chainId: '56', address: invented, gauge: {} })), false);
  // DefiLlama's rows of the first Aerodrome name neither pool nor factory, and an APR far too low: where the directory has its pools
  const llama = (project: string, chainId: string) => entry({ project, chainId, bot: undefined });
  assert.deepEqual([listing.gone(llama('aerodrome-slipstream', '8453')), listing.gone(llama('velodrome-v3', '10')), listing.gone(llama('aerodrome-v1', '8453'))], [true, false, false]);
  // … and none of this from a directory of the day before yesterday, or one of the program before
  const before = await listed(Date.now() - 48 * HOUR, [entryKey(entry())!], [old]);
  assert.deepEqual([before.gone(entry()), before.gone(llama('aerodrome-slipstream', '8453'))], [false, false]);
  assert.equal((await listed(Date.now() - HOUR)).gone(entry()), false);
});

test('directory: entries that name no pool are not among those to leave out', () => {
  const file = packDirectory({ at: 1, pools: [], others: [], onSolana: [], solana: [], tokens: [], blanks: [`1:${POOL}`] }) as { blanks?: unknown };
  const good = [`1:${POOL}`, `4663:0x${'ab'.repeat(32)}`, `8453|aerodrome-3|${USDG}|${WSPYX}|100`, `56|pancake-v3|${USDG}|${WSPYX}|undefined`];
  const blanksOf = (blanks: unknown) => readDirectory({ ...file, blanks })!.blanks;
  assert.deepEqual(blanksOf([...good, 5, null, 'x', `1:${POOL.slice(2)}`, `1:${POOL}00`, `1|uniswap-v3|${USDG}|500`, `1|uniswap-v3|${USDG}|${WSPYX}|500|x`, `1:${POOL.toUpperCase()}`]), good);
  assert.equal(blanksOf('alles'), undefined);
  assert.equal('blanks' in packDirectory({ at: 1, pools: [], others: [], onSolana: [], solana: [], tokens: [], blanks: [] }), false);
});

test('listing: an old directory still names the pools, their numbers come from DexScreener', async () => {
  const file = packDirectory({ at: Date.now() - 30 * 3_600_000, pools: [pool()], others: [], onSolana: [], solana: [], tokens: [] });
  const pair = { pairAddress: POOL, baseToken: { address: WSPYX, symbol: 'wSPYx' }, quoteToken: { address: USDG, symbol: 'USDG' }, priceUsd: '690', liquidity: { usd: 50_000 }, volume: { h24: 100_000 } };
  const { platform, calls } = platformOf((url) => (url.endsWith('/pools.json') ? answer(file) : url.includes('/pairs/ink/') ? answer({ pairs: [pair] }) : answer('', 503)));
  const listing = new PoolListing(platform);
  const finder = new PoolFinder(platform, () => undefined, new CatalogPools(platform, [], [], undefined, listing), undefined, undefined, undefined, undefined, 60_000, listing);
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
  const { platform, calls } = platformOf(() => (down ? answer('', 503) : answer(packDirectory({ at: now - 30 * 3_600_000, pools: [small, pool(), pool({ address: `0x${'9'.repeat(40)}`, tokens: [USDG, WQQQX] })], others: [], onSolana: [], solana: [], tokens: [] }))));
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
  const { platform } = platformOf(() => answer(packDirectory({ at, pools: [pool()], others: [], onSolana: [], solana: [], tokens: [] })));
  const listing = new PoolListing(platform);
  assert.equal(await listing.refresh(), undefined);
  const first = listing.at;
  at -= 7_200_000;
  await listing.refresh(0);
  assert.equal(listing.at, first);
});

test('listing: what lies in all pools of a fund together, without those in which a swap costs too much; nothing of an old directory', async () => {
  const [v2, dear] = [`0x${'ab'.repeat(20)}`, `0x${'cd'.repeat(32)}`];
  const unmanaged = (address: string, reason: OtherPool['reason'], tvlUsd: number, tokens = pool().tokens): OtherPool => ({ chainId: '57073', address, venue: 'Uniswap V2', tokens, symbols: pool().symbols, tvlUsd, volumeUsd1d: 12, reason });
  let at = Date.now() - 3_600_000;
  const { platform } = platformOf(() =>
    answer(
      packDirectory({
        at,
        pools: [pool(), pool({ ...keyOfListed(), tokens: [WSPYX, WQQQX], symbols: ['wSPYx', 'wQQQx'], tvlUsd: 90_000, volumeUsd1d: 5_000 }), pool({ chainId: '196', address: `0x${'9'.repeat(40)}`, tvlUsd: 700 })],
        others: [
          unmanaged(v2, 'V2', 9_000),
          ...(['Hook zu teuer', 'Gebühr zu hoch', 'Hook nicht messbar', 'Schlüssel unbekannt'] as const).map((reason, index) => unmanaged(dear.slice(0, -1) + index, reason, 400_000)),
          // the bot stays away from it, but one swaps there like anywhere else
          unmanaged(dear, 'Hook redet mit', 20_000, [USDG, WQQQX]),
        ],
        onSolana: [],
        solana: [],
        tokens: [],
      }),
    ),
  );
  const listing = new PoolListing(platform);
  assert.equal(listing.counted().size, 0);
  await listing.refresh();
  const sums = [...listing.counted()].map(([key, { liquidityUsd, volumeUsd, pool: largest }]) => [key, liquidityUsd, volumeUsd, largest?.pair] as const);
  assert.deepEqual(sums.sort((a, b) => b[1] - a[1]), [
    [`57073:${WSPYX}`, 159_000, 205_012, 'wSPYx/wQQQx'],
    [`57073:${WQQQX}`, 110_000, 5_012, 'wSPYx/wQQQx'],
    [`196:${WSPYX}`, 700, 200_000, 'USDG/wSPYx'],
  ], 'der Dollar ist kein Fonds');
  assert.equal(listing.counted(), listing.counted());
  at = Date.now() - 30 * 3_600_000;
  const old = new PoolListing(platform);
  await old.refresh();
  assert.deepEqual([old.pools().length, old.counted().size], [3, 0]);
});

test('listing: while a page shows it, it is read again after an hour, and a minute after a failure', async () => {
  let now = Date.now();
  let down = true;
  let older = 0;
  const { platform, calls } = platformOf(() => (down ? answer('', 503) : answer(packDirectory({ at: now - older, pools: [pool()], others: [], onSolana: [], solana: [], tokens: [] }))));
  const listing = new PoolListing(platform, () => now);
  /** How often it was read by then, looked after twice that much later. */
  const after = async (ms: number) => {
    now += ms;
    for (let turn = 0; turn < 2; turn++) {
      listing.keepFresh();
      await new Promise((resolve) => setImmediate(resolve));
    }
    return calls.length;
  };
  assert.deepEqual([await after(0), await after(59_000), await after(1_000)], [1, 1, 2]);
  down = false;
  assert.deepEqual([await after(59_000), listing.pools().length, await after(1_000), listing.pools().length], [2, 0, 3, 1]);
  assert.deepEqual([await after(59 * 60_000), await after(60_000)], [3, 4]);
  // an older copy of GitHub's counts as read too
  const { at } = listing;
  older = 5 * 3_600_000;
  assert.deepEqual([await after(60 * 60_000), await after(60_000), listing.at], [5, 5, at]);
  // an app too old for requests
  new PoolListing({ storage: platform.storage } as unknown as AppPlatform).keepFresh();
});

test('finder: a directory that comes late takes the error off its line, and its pools are counted', async () => {
  let now = Date.now();
  let down = true;
  const { platform } = platformOf((url) => (url.endsWith('/pools.json') && !down ? answer(packDirectory({ at: now, pools: [pool()], others: [], onSolana: [], solana: [], tokens: [] })) : answer('', 503)));
  const listing = new PoolListing(platform, () => now);
  const finder = new PoolFinder(platform, () => undefined, undefined, undefined, undefined, undefined, undefined, 60_000, listing);
  await finder.refresh();
  const line = () => finder.state().sources.find(({ source }) => source === 'dexscreener');
  assert.deepEqual(line(), { source: 'dexscreener', error: 'HTTP 503' });
  down = false;
  now += 60_000;
  listing.keepFresh();
  await listing.refresh(Infinity);
  assert.deepEqual(line(), { source: 'dexscreener', count: 1 });
  assert.deepEqual(finder.state().sources.find(({ source }) => source === 'kyberswap'), { source: 'kyberswap', error: 'HTTP 503' }, 'die übrigen wie zuvor');
});

test('directory: a pool the bot cannot manage is found by the search like the others, with its reason', () => {
  const v2: OtherPool = { chainId: '57073', address: `0x${'ab'.repeat(20)}`, venue: 'Uniswap V2', tokens: pool().tokens, symbols: pool().symbols, tvlUsd: 9_000, volumeUsd1d: 12, reason: 'V2' };
  const entry = otherEntry(v2)!;
  assert.deepEqual([entry.pair, entry.dex, entry.chain, entry.bot, entry.reason, entry.url], ['USDG/wSPYx', 'Uniswap V2', 'Ink', undefined, 'V2', `https://dexscreener.com/ink/${v2.address}`]);
  assert.equal(rankPools([entry], { group: 'etf', query: 'spyx ink' }).length, 1);
  assert.equal(rankPools([entry], { group: 'all', query: 'nvda' }).length, 0);
  // a reason this version of the app does not know
  const packed = JSON.parse(JSON.stringify(packDirectory({ at: 1, pools: [], others: [v2], onSolana: [], solana: [], tokens: [] })));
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

test('directory: taken in by pieces, and nobody sees half of one', async (t) => {
  // (every look at the clock finds a piece of work done, whatever machine this is)
  let time = 0;
  t.mock.method(performance, 'now', () => (time += 10));
  const many = (from: number, usd: number) => Array.from({ length: 150 }, (_, index) => pool({ address: `0x${(from + index).toString(16).padStart(40, '0')}`, tvlUsd: usd }));
  const file = (at: number, pools: DirectoryPool[]) => JSON.stringify(packDirectory({ at, pools, others: [], onSolana: [onRaydium()], solana: [], tokens: [] }));
  const now = Date.now();
  let clock = now;
  let body = file(now, many(1, 60_000));
  const listing = new PoolListing({ storage: { get: () => undefined, set: () => undefined, remove: () => undefined }, request: async () => ({ status: 200, body }) } as unknown as AppPlatform, () => clock);
  const seen = new Set<string>();
  let turns = 0;
  const look = () => {
    turns++;
    const usd = new Set(listing.entries().filter((entry) => entry.chainId === '57073').map((entry) => entry.tvlUsd));
    seen.add(`${listing.pools().length} ${listing.entries().length} ${[...usd].join()}`);
  };
  const reading = async () => {
    let done = false;
    const end = listing.refresh(0).then((said) => ((done = true), said));
    while (!done) {
      look();
      await new Promise((resolve) => setImmediate(resolve));
    }
    look();
    return end;
  };
  assert.equal(await reading(), undefined);
  assert.deepEqual([...seen], ['0 0 ', '150 151 60000']);
  // the next one: fewer pools with other numbers, and the old ones stay whole until it is there
  seen.clear();
  clock += 3_600_000;
  body = file(now + 60_000, many(9_000, 70_000).slice(0, 120));
  turns = 0;
  await reading();
  assert.deepEqual([...seen], ['150 151 60000', '120 121 70000']);
  assert.ok(turns > 240, `${turns} Blicke: in einem Stück gelesen`);
});
