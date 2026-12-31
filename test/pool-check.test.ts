// The finder's numbers against the chain and the trading of now (src/pool-check.ts), with what was measured on
// 23.12.2026, and the reader of DexScreener's live numbers (src/app/live-trading.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AbiCoder } from 'ethers';
import { LIVE_FRESH_MS, LIVE_SOLANA, LiveTradingReader, parseLiveTrading } from '../src/app/live-trading.ts';
import type { ApiRequest } from '../src/app/device.ts';
import { algebraFeeShare, ramsesFeeShare, slotFeeShare } from '../src/gauge-pools.ts';
import { checkedPool } from '../src/pool-check.ts';
import { mergePools } from '../src/pool-sources.ts';
import { type FinderPool, type YieldPool, dailyPer1000, feesPerDay, finderPools } from '../src/pools.ts';

const pool = (extra: Partial<FinderPool> = {}): FinderPool =>
  ({
    id: 'p',
    chain: 'Avalanche',
    chainId: '43114',
    project: 'uniswap-v3',
    dex: 'Uniswap V3',
    bot: 'uniswap-v3',
    pair: 'WAVAX/USDC',
    tokens: ['0x01', '0x02'],
    fee: 500,
    categories: ['crypto'],
    kind: 'Krypto',
    tvlUsd: 100_000,
    apy: 36.5,
    apyBase: 36.5,
    volumeUsd1d: 200_000,
    url: '',
    sources: ['defillama'],
    ...extra,
  }) as FinderPool;
const near = (value: number | undefined, wanted: number, share = 0.01) => assert.ok(Math.abs(value! / wanted - 1) < share, `${value} ≈ ${wanted}`);

test('a source that is about right stays as it is', () => {
  const one = pool();
  assert.equal(checkedPool(one, {}), one);
  assert.equal(checkedPool(one, { heldUsd: 85_000, live: { volumeUsd1d: 150_000, recent: 0.8 } }), one);
  // another TVL on the chain, but DexScreener counts what the source counts: the app's price of a token is off
  assert.equal(checkedPool(one, { heldUsd: 40_000, live: { volumeUsd1d: 190_000, recent: 1, tvlUsd: 98_000 } }), one);
  // nothing to go by
  const none = pool({ tvlUsd: 0 });
  assert.equal(checkedPool(none, { heldUsd: 5_000 }), none);
});

test('a TVL counted too high while the trading goes on: the same fees on less money (WAVAX/USDC, Avalanche)', () => {
  const now = checkedPool(pool({ tvlUsd: 3_600_000, apy: 9.5, apyBase: 9.5, volumeUsd1d: 1_900_000 }), { heldUsd: 1_060_000, live: { volumeUsd1d: 1_850_000, recent: 0.95, tvlUsd: 1_060_000 } });
  assert.equal(now.check!.emptied, false);
  assert.equal(now.check!.countedUsd, 3_600_000);
  assert.equal(now.check!.countedApy, 9.5);
  assert.equal(now.check!.countedVolumeUsd, undefined);
  near(now.apy, (9.5 * 3.6) / 1.06);
  near(feesPerDay(now), (0.095 * 3_600_000) / 365);
  // the quiet hours of every night take nothing off, a pool the trading leaves does
  const later = (recent: number) => checkedPool(pool({ tvlUsd: 3_600_000, apy: 9.5, apyBase: 9.5, volumeUsd1d: 1_900_000 }), { heldUsd: 1_060_000, live: { volumeUsd1d: 1_850_000, recent, tvlUsd: 1_060_000 } });
  near(later(0.3).apy, (9.5 * 3.6) / 1.06);
  near(later(0.05).apy, (9.5 * 3.6 * 0.2) / 1.06);
});

test('emptied: the money and the trading are gone (BROK/SOL on Meteora)', () => {
  const brok = pool({ solana: 'meteora', bot: undefined, chainId: undefined, tvlUsd: 10_365, apy: 112_266, apyBase: 112_266, volumeUsd1d: 1_896_595, fee: 10_000 });
  const now = checkedPool(brok, { heldUsd: 821, live: { volumeUsd1d: 525, recent: 0.15, tvlUsd: 821 } });
  assert.equal(now.check!.emptied, true);
  assert.equal(now.tvlUsd, 821);
  assert.ok(now.apy < 100, String(now.apy));
  assert.equal(now.volumeUsd1d, 525);
  // on Solana the sources count right: with money taken out the APR never rises, whatever was traded before
  const oblit = checkedPool(pool({ solana: 'meteora', bot: undefined, tvlUsd: 10_000, apy: 6_720, apyBase: 6_720, volumeUsd1d: 54_000 }), { heldUsd: 1_400, live: { volumeUsd1d: 64_000, recent: 0.9 } });
  assert.ok(oblit.check!.emptied && oblit.apy <= 6_720.1, String(oblit.apy));
  // no price from Jupiter: what DexScreener says is left
  assert.equal(checkedPool(brok, { live: { volumeUsd1d: 525, recent: 0.15, tvlUsd: 821 } }).check!.emptied, true);
  assert.equal(checkedPool(pool(), { live: { volumeUsd1d: 200_000, recent: 1, tvlUsd: 821 } }).check, undefined, 'nicht bei V3: dort nennt es die Chain');
  // Uniswap V4: no balance of its own on the chain (USDG/NET on Robinhood Chain, KyberSwap 961,975 $, by its ticks 407,804 $)
  const net = pool({ bot: 'uniswap-v4', chainId: '4663', sources: ['kyberswap'], fee: 3_000, tvlUsd: 961_975, apy: 38, apyBase: 38, volumeUsd1d: 334_000 });
  const real = checkedPool(net, { live: { volumeUsd1d: 334_000, recent: 1, tvlUsd: 410_618 } });
  assert.deepEqual([real.tvlUsd, real.check!.emptied], [410_618, false]);
  near(real.apy, 89);
  // USDC/QUADRA on Base: DexScreener and the source name 2.1 million $, not one position is in it (a price can be off, nothing is nothing)
  const quadra = pool({ bot: 'uniswap-v4', tvlUsd: 2_090_000, apy: 12, apyBase: 12 });
  const live = { volumeUsd1d: quadra.volumeUsd1d, recent: 1, tvlUsd: 2_090_000 };
  const gone = checkedPool(quadra, { heldUsd: 0, live });
  assert.deepEqual([gone.tvlUsd, gone.apy, gone.check!.emptied, gone.check!.countedUsd], [0, 0, true, 2_090_000]);
  assert.equal(checkedPool(quadra, { heldUsd: 40_000, live }).check, undefined, 'etwas liegt darin und zwei Quellen sind sich einig: dann ist der Kurs der App falsch');
  // the 1,000 $ join what is left
  assert.ok(dailyPer1000(now, '24h') < 1.5);
  // nothing left at all
  const empty = checkedPool(brok, { heldUsd: 0 });
  assert.ok(empty.check!.emptied && empty.apy === 0 && dailyPer1000(empty, '24h') === 0);
});

test('without any word on the trading: emptied only with next to nothing left, and the APR stays', () => {
  const half = checkedPool(pool(), { heldUsd: 48_000 });
  assert.equal(half.check!.emptied, false, 'ein einseitiger Pool, doppelt gezählt');
  near(half.apy, 36.5);
  assert.equal(checkedPool(pool(), { heldUsd: 14_000 }).check!.emptied, true);
  // a pool the source counts 30 times too high, but traded as it says
  const lives = checkedPool(pool({ tvlUsd: 103_517, volumeUsd1d: 1_436, apy: 1, apyBase: 1 }), { heldUsd: 3_534, live: { volumeUsd1d: 1_297, recent: 0.77 } });
  assert.equal(lives.check!.emptied, false);
  // below 1,000 $ there is no pool left to speak of
  assert.equal(checkedPool(pool(), { heldUsd: 900, live: { volumeUsd1d: 200_000, recent: 1 } }).check!.emptied, true);
});

test('more in the pool than counted: a lower APR', () => {
  const now = checkedPool(pool({ apyReward: 20, apy: 56.5 }), { heldUsd: 200_000 });
  assert.equal(now.check!.emptied, false);
  near(now.apyBase, 18.25);
  near(now.apyReward, 10);
  // an APR of more than the fees and rewards the source names keeps its rest
  near(checkedPool(pool({ apy: 56.5 }), { heldUsd: 200_000 }).apy, 28.25);
  // Merkl's APR is on the money Merkl counts
  near(checkedPool(pool({ apyReward: 20, apy: 56.5, merkl: { apr: 20 } }), { heldUsd: 200_000 }).apyReward, 20);
});

test("a volume of yesterday: today's counts, up only while the pool is traded", () => {
  const v4 = pool({ bot: 'uniswap-v4', chainId: '4663', tvlUsd: 800_000, apy: 1, apyBase: 1, volumeUsd1d: 20_000, fee: 3_000 });
  const up = checkedPool(v4, { live: { volumeUsd1d: 500_000, recent: 0.4, tvlUsd: 790_000 } });
  near(up.apy, 25);
  assert.equal(up.check!.countedVolumeUsd, 20_000);
  assert.equal(up.volumeUsd1d, 500_000);
  assert.equal(up.tvlUsd, 800_000);
  // 30 million $ in a day, but nobody in the last 6 hours (ORE/GLDX): the source's numbers stay
  assert.equal(checkedPool(v4, { live: { volumeUsd1d: 30_000_000, recent: 0, tvlUsd: 790_000 } }), v4);
  // a source without a volume: the fee tier gives the fees, less the protocol's part
  const none = pool({ chainId: '8453', tvlUsd: 72_466, apy: 0, apyBase: 0, volumeUsd1d: 0, fee: 3_000 });
  near(checkedPool(none, { live: { volumeUsd1d: 28_529, recent: 1 } }).apy, (28_529 * 0.003 * (5 / 6) * 36_500) / 72_466);
  // the fees of another source beside the APR's own do not mix in
  near(checkedPool({ ...v4, feesUsd1d: 900 }, { live: { volumeUsd1d: 500_000, recent: 0.4 } }).apy, 25);
  // Orca's and Raydium's own fees of the day
  near(checkedPool(pool({ solana: 'orca', bot: undefined }), { live: { feesUsd1d: 20 } }).apy, 7.3);
  // … count without a word where they are less than twice apart (ZEC/USDC on Orca: 14,496 $ a day, the list had 23,707 $)
  const zec = pool({ solana: 'orca', bot: undefined, tvlUsd: 2_238_916, apy: 386.5, apyBase: 386.5, volumeUsd1d: 9_806_565 });
  const today = checkedPool(zec, { heldUsd: 2_200_000, live: { feesUsd1d: 14_496, volumeUsd1d: 8_973_053, recent: 0.45, tvlUsd: 2_238_916 } });
  near(feesPerDay(today), 14_496);
  near(today.apy, (14_496 * 36_500) / 2_238_916);
  assert.equal(today.check, undefined);
  assert.equal(checkedPool(today, { heldUsd: 2_200_000, live: { feesUsd1d: 14_496, volumeUsd1d: 8_973_053, recent: 0.45 } }), today);
});

test('fees as the pool books them: volume of now, times its fee, times the share it leaves its positions', () => {
  // Uniswap V4 with Uniswap's own fee on top: the source counts 125 of 625 millionths too much
  const v4 = pool({ bot: 'uniswap-v4', chainId: '8453', tvlUsd: 1_000_000, apy: 22.8, apyBase: 22.8, volumeUsd1d: 1_000_000, fee: 500 });
  const now = checkedPool(v4, { fee: 500, lpFeeShare: 1, live: { volumeUsd1d: 1_020_000, recent: 0.4, tvlUsd: 1_000_000 } });
  near(now.apy, (1_020_000 * 0.0005 * 36_500) / 1_000_000);
  near(feesPerDay(now), 510);
  assert.deepEqual([now.check, now.tvlUsd, now.volumeUsd1d], [undefined, 1_000_000, 1_020_000], 'eine kleine Berichtigung, ohne Hinweis');
  // put right once, it stays
  assert.equal(checkedPool(now, { fee: 500, lpFeeShare: 1, live: { volumeUsd1d: 1_020_000, recent: 0.4, tvlUsd: 1_000_000 } }), now);
  // the rewards stay as the source has them
  near(checkedPool({ ...v4, apy: 32.8, apyReward: 10 }, { fee: 500, lpFeeShare: 1, live: { volumeUsd1d: 1_020_000, recent: 0.4 } }).apyReward, 10);
  // Uniswap V3: a quarter to the protocol, a source with a volume that is off by a third
  const v3 = checkedPool(pool({ chainId: '8453' }), { heldUsd: 100_000, fee: 500, lpFeeShare: 0.75, live: { volumeUsd1d: 134_000, recent: 0.4 } });
  near(feesPerDay(v3), 134_000 * 0.0005 * 0.75);
  assert.equal(v3.check, undefined);
  // twice as much or half of it is worth a word
  assert.ok(checkedPool(v4, { fee: 500, lpFeeShare: 1, live: { volumeUsd1d: 2_800_000, recent: 0.4 } }).check);
  // other DEXes: their voters or their protocol take what the fee alone does not tell
  const algebra = pool({ bot: 'blackhole-clmm' });
  assert.equal(checkedPool(algebra, { heldUsd: 100_000, fee: 500, lpFeeShare: 1, live: { volumeUsd1d: 150_000, recent: 0.4 } }), algebra);
  // the share in slot0: 1/n in 4 bits each (Uniswap), ten-thousandths in 16 (PancakeSwap), nothing
  const slot0 = (feeProtocol: number) => AbiCoder.defaultAbiCoder().encode(['uint160', 'int24', 'uint16', 'uint16', 'uint16', 'uint32', 'bool'], [1n << 96n, 0, 0, 1, 1, feeProtocol, true]);
  assert.deepEqual([0, 68, 0x40, 78_644_400, 216_272_100].map((word) => slotFeeShare(slot0(word))), [1, 0.75, 0.875, 0.88, 0.67]);
  near(slotFeeShare(slot0(102)), 5 / 6);
  assert.equal(slotFeeShare('0x'), undefined);
});

test("Ramses changes the fee of its pools: the chain's counts, not the one in the pool's name (PONS/WETH)", () => {
  const pons = pool({ bot: 'ramses-v3', chainId: '4663', sources: ['geckoterminal'], fee: 10_000, tvlUsd: 406_057, apy: 1_939, apyBase: 1_939, volumeUsd1d: 2_876_353 });
  near(checkedPool(pons, { heldUsd: 402_471, fee: 1_000, live: { volumeUsd1d: 2_793_701, recent: 1 } }).apy, 193.9);
  assert.equal(checkedPool(pons, { heldUsd: 402_471, fee: 10_000 }), pons);
  assert.equal(checkedPool(pons, { heldUsd: 402_471, fee: 10_000, lpFeeShare: 0.75 }), pons, 'the share the list reckons with');
  // QQQ/USDG: a half of the fee goes to the protocol there, not a quarter
  near(checkedPool(pons, { heldUsd: 402_471, fee: 10_000, lpFeeShare: 0.5 }).apy, 1_292.7);
  // slot0.feeProtocol in millionths
  const slot0 = (feeProtocol: number) => AbiCoder.defaultAbiCoder().encode(['uint160', 'int24', 'uint16', 'uint16', 'uint16', 'uint24', 'bool'], [1n << 96n, 0, 0, 1, 1, feeProtocol, true]);
  assert.deepEqual([250_000, 500_000, 1_000_000].map((share) => ramsesFeeShare(slot0(share))), [0.75, 0.5, 0]);
  assert.equal(ramsesFeeShare('0x'), undefined);
});

test('a pool put right stays as it is at the second look (the list first, then its card)', () => {
  // 29.12.2026: the directory put PONS/WETH right to 88.8 %, and reading its card made 7.1 % of it: the fee taken off twice
  const pons = pool({ bot: 'ramses-v3', chainId: '4663', sources: ['geckoterminal'], fee: 10_000, tvlUsd: 386_840, apy: 1_110, apyBase: 1_110, volumeUsd1d: 1_568_329 });
  const paid = (1_568_329 * 0.0008 * 36_500) / 386_840;
  for (const lpFeeShare of [0.75, 0.5]) {
    const now = { heldUsd: 386_000, fee: 800, lpFeeShare, live: { volumeUsd1d: 1_555_907, recent: 1.1, tvlUsd: 386_840 } };
    const first = checkedPool(pons, now);
    near(first.apy, paid * lpFeeShare);
    assert.deepEqual([first.fee, first.lpShare], [800, lpFeeShare]);
    near(checkedPool(first, now).apy, first.apy, 0.001);
    // … and a fee that changed since is counted from the last one
    near(checkedPool(first, { ...now, fee: 400 }).apy, first.apy / 2, 0.001);
  }

  // GROW/GULD: less in it than DefiLlama counted, and hardly traded: a part of the day's fees, at the second look the same part
  const quiet = pool({ bot: 'uniswap-v4', chainId: '8453', fee: 3_000, tvlUsd: 3_500_000, apy: 1, apyBase: 1, volumeUsd1d: 30_000 });
  const live = { volumeUsd1d: 29_985, recent: 0.13, tvlUsd: 1_840_347 };
  const part = checkedPool(quiet, { heldUsd: 1_840_347, fee: 3_000, lpFeeShare: 1, live });
  near(feesPerDay(part), (29_985 * 0.003 * 0.13) / 0.25);
  near(part.dayFeesUsd, 29_985 * 0.003);
  const { check: _, ...listed } = part;
  assert.equal(checkedPool(listed, { heldUsd: 1_840_347, fee: 3_000, lpFeeShare: 1, live }), listed);
  // DexScreener is silent as the card is read: the APR of the list stays, and the look after that goes on from it
  const mute = checkedPool(listed, { heldUsd: 1_840_347, fee: 3_000, lpFeeShare: 1 });
  assert.equal(mute, listed);
  const smaller = checkedPool(listed, { heldUsd: 1_200_000, fee: 3_000, lpFeeShare: 1 });
  assert.ok(feesPerDay(smaller) <= feesPerDay(listed) && smaller.dayFeesUsd! > feesPerDay(smaller), `${feesPerDay(smaller)} von ${smaller.dayFeesUsd}`);
  // traded as usual again: all of the fees, and nothing is left of the slow hours
  const lively = checkedPool(listed, { heldUsd: 1_840_347, fee: 3_000, lpFeeShare: 1, live: { ...live, recent: 0.9 } });
  near(feesPerDay(lively), 29_985 * 0.003);
  assert.equal(lively.dayFeesUsd, undefined);
  // a DEX whose fees are not booked: the part is not taken of the part
  const nest = pool({ bot: 'pharaoh-v3', tvlUsd: 3_500_000, apy: 1, apyBase: 1, volumeUsd1d: 30_000 });
  const { check: __, ...once } = checkedPool(nest, { heldUsd: 1_840_347, live });
  assert.ok(once.apy > 0 && once.dayFeesUsd! > feesPerDay(once));
  near(checkedPool(once, { heldUsd: 1_840_347, live }).apy, once.apy, 0.001);
});

test("the fee on a card is the pool's own once it is read", () => {
  // ETH/FOO on Uniswap V4: KyberSwap names 0.0625 %, of which 0.05 % are the positions'
  const kyber = pool({ bot: 'uniswap-v4', chainId: '1', fee: 625, sources: ['kyberswap'], apy: 18.25, apyBase: 18.25 });
  const read = checkedPool(kyber, { fee: 500, lpFeeShare: 1 });
  assert.deepEqual(read, { ...kyber, fee: 500 });
  assert.equal(checkedPool(read, { fee: 500, lpFeeShare: 1 }), read);
  assert.equal(checkedPool(kyber, { fee: 500, lpFeeShare: 1, live: { volumeUsd1d: 300_000, recent: 1 } }).fee, 500);
  // a source that names none leaves the card to the tick spacing
  assert.equal(checkedPool(pool({ fee: undefined, tickSpacing: 50 }), { fee: 500 }).fee, undefined);
});

test('a fee of 0 is a fee: the positions get nothing, whatever is traded', () => {
  // USDC/mUSD on Uniswap V4: KyberSwap names 0.0001 %, which is Uniswap's own part
  const free = pool({ bot: 'uniswap-v4', chainId: '1', fee: 1, tvlUsd: 2_492_528, apy: 0.038, apyBase: 0.038, volumeUsd1d: 2_579_944, sources: ['kyberswap'] });
  const now = checkedPool(free, { fee: 0, lpFeeShare: 1, live: { volumeUsd1d: 2_579_944, recent: 1, tvlUsd: 2_492_528 } });
  assert.deepEqual([now.apy, now.feesUsd1d], [0, 0]);
});

test('QuickSwap and Camelot: what the liquidity gets of the fees is read from the pool', () => {
  // USDC/USDT0 on Polygon: KyberSwap names the whole fees, 15 % of them go to the DEX
  const whole = pool({ bot: 'quickswap-v3', chainId: '137', sources: ['kyberswap'], fee: undefined, tvlUsd: 142_418, apy: 2.374, apyBase: 2.374, volumeUsd1d: 926_354, feesUsd1d: 9.2636 });
  const now = checkedPool(whole, { heldUsd: 142_000, fee: 10, lpFeeShare: 0.85, live: { volumeUsd1d: 926_354, recent: 0.4 } });
  near(now.apy, 2.374 * 0.85, 0.001);
  near(feesPerDay(now), 9.2636 * 0.85, 0.001);
  assert.equal(now.check, undefined, 'ohne Hinweis');
  // put right once, it stays; with other trading only the trading counts
  assert.equal(checkedPool(now, { heldUsd: 142_000, fee: 10, lpFeeShare: 0.85 }), now);
  near(checkedPool(now, { lpFeeShare: 0.85, live: { volumeUsd1d: 3 * 926_354, recent: 0.4 } }).apyBase, 3 * 2.374 * 0.85);
  // MYST/USDC: nothing goes to the DEX there, the list reckoned with the usual 85 %
  const all = pool({ bot: 'quickswap-v3', chainId: '137', sources: ['geckoterminal'], fee: undefined, tvlUsd: 90_088, apy: 8.317, apyBase: 8.317, volumeUsd1d: 11_839 });
  near(checkedPool(all, { lpFeeShare: 1 }).apy, 8.317 / 0.85, 0.001);
  // Camelot at DefiLlama: its part is off already
  const camelot = pool({ bot: 'camelot-v3', chainId: '42161', fee: 100, tvlUsd: 101_864, apy: 9.119, apyBase: 9.119, volumeUsd1d: 299_414 });
  assert.equal(checkedPool(camelot, { heldUsd: 100_000, fee: 100, lpFeeShare: 0.85 }), camelot);
  // the share could not be read: the source's numbers stay
  assert.equal(checkedPool(whole, { heldUsd: 142_000, fee: 10 }), whole);

  // globalState: 7 words in Algebra 1.0 (QuickSwap), 8 with a fee for each direction (Camelot); others name none
  const state = (types: string[], values: unknown[]) => algebraFeeShare(AbiCoder.defaultAbiCoder().encode(types, values));
  const quick = (community0: number, community1: number) =>
    state(['uint160', 'int24', 'uint16', 'uint16', 'uint8', 'uint8', 'bool'], [1n << 96n, -5, 2037, 7, community0, community1, true]);
  assert.deepEqual([quick(150, 150), quick(0, 0), quick(100, 200)], [0.85, 1, 0.85]);
  assert.equal(state(['uint160', 'int24', 'uint16', 'uint16', 'uint16', 'uint8', 'uint8', 'bool'], [1n << 96n, 12, 100, 90, 7, 150, 150, true]), 0.85);
  // Algebra Integral (Nest, Alandale, Blackhole …): six words, the community's part in thousandths
  const integral = (community: number) => state(['uint160', 'int24', 'uint16', 'uint8', 'uint16', 'bool'], [1n << 96n, 12, 100, 7, community, true]);
  assert.deepEqual([integral(1000), integral(150), integral(0)], [0, 0.85, 1]);
  assert.deepEqual([algebraFeeShare('0x'), algebraFeeShare(undefined)], [undefined, undefined]);
});

test('a pool whose fees all go to the voters earns its positions none (Alandale, 27.12.2026: WETH/SPY showed 27 %)', () => {
  const spy = pool({ bot: 'alandale', chainId: '4663', sources: ['defillama'], fee: undefined, tvlUsd: 22_074, apy: 64, apyBase: 27, apyReward: 37, volumeUsd1d: 40_000, feesUsd1d: 16 });
  const now = checkedPool(spy, { heldUsd: 22_000, fee: 1_000, lpFeeShare: 0, live: { volumeUsd1d: 40_000, recent: 0.5 } });
  assert.deepEqual([now.apyBase, feesPerDay(now)], [0, 0]);
  near(now.apy, 37, 0.5);
  assert.equal(now.check?.emptied, undefined);
});

test("DefiLlama's fee APRs of Orca and Raydium are the whole swap fee: the finder shows the liquidity's part", () => {
  const entry = (project: string, extra: Partial<YieldPool> = {}): YieldPool => ({
    pool: project,
    chain: 'Solana',
    project,
    symbol: 'SOL-USDC',
    tvlUsd: 3_000_000,
    apy: 50,
    apyBase: 40,
    apyReward: 10,
    apyMean30d: 60,
    apyBase7d: 20,
    exposure: 'multi',
    count: 100,
    underlyingTokens: ['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
    ...extra,
  });
  const [orca, raydium, meteora] = finderPools([
    entry('orca-dex'),
    entry('raydium-amm', { poolMeta: 'Concentrated - 0.04%' }),
    entry('meteora-dlmm', { poolMeta: '0.1% - binStep 10' }),
  ]);
  near(orca!.apyBase, 34.8);
  near(orca!.apy, 44.8);
  near(orca!.apyBase7d, 17.4);
  // the mean holds fees and rewards: the fees' part of it as today
  near(orca!.apyMean30d, (60 * 44.8) / 50);
  near(raydium!.apyBase, 33.6);
  assert.equal(raydium!.apyReward, 10);
  assert.deepEqual([meteora!.apyBase, meteora!.apy, meteora!.apyMean30d], [40, 50, 60]);
});

test("a pool read from the chain: its TVL and APRs count, not DefiLlama's of another day (WETH/VVV, Aero)", () => {
  const tokens = ['0x4200000000000000000000000000000000000006', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'];
  const llama = pool({ id: 'llama', chain: 'Base', chainId: '8453', project: 'aero-slipstream', bot: 'aero', tokens, fee: undefined, tickSpacing: 100, tvlUsd: 4_684_215, apy: 122.9, apyBase: 1.9, apyReward: 121 });
  const chain = (tvlUsd: number) =>
    pool({ id: 'chain', chain: 'Base', chainId: '8453', project: 'aero-slipstream', bot: 'aero', tokens, fee: undefined, tickSpacing: 100, address: '0xdeBAEbE5B2729f7D62072b2eA40472d78d2C1626', tvlUsd, apy: 233, apyBase: 3, apyReward: 230, sources: ['chain'], gauge: { ranges: [], stakedShare: 0.9, reward: 'AERO' } });
  const [taken] = mergePools([llama], [[chain(2_471_293)]]);
  assert.equal(taken!.id, 'llama');
  assert.deepEqual([taken!.tvlUsd, taken!.apy, taken!.apyReward], [2_471_293, 233, 230]);
  // fees the chain's reading does not know: over more money they pay less, over less money never more
  const noFees = (tvlUsd: number) => mergePools([llama], [[{ ...chain(tvlUsd), apy: 230, apyBase: undefined }]])[0]!;
  assert.equal(noFees(2_342_107).apyBase, 1.9);
  assert.equal(noFees(9_368_430).apyBase, 0.95);
  assert.equal(noFees(9_368_430).apy, 230.95);
  // about the same money: DefiLlama's numbers stay
  const [kept] = mergePools([llama], [[chain(4_500_000)]]);
  assert.deepEqual([kept!.tvlUsd, kept!.apy], [4_684_215, 122.9]);
});

test("a pool read from the chain: the gauge's rewards count where DefiLlama's are days old or wrong (HYBR/WHYPE)", () => {
  const tokens = ['0x4200000000000000000000000000000000000006', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'];
  const at = { chain: 'Ethereum', chainId: '1', project: 'aero-slipstream', bot: 'aero' as const, tokens, fee: undefined, tickSpacing: 50, tvlUsd: 11_571 };
  const llama = pool({ ...at, id: 'llama', apy: 420, apyBase: 4, apyReward: 416 });
  const chain = (rewardsUsdYear: number | undefined) =>
    pool({ ...at, id: 'chain', address: '0x0BA17E3F3fAbc26Da2819c162C9e2298B8667275', apy: 0, apyBase: undefined, apyReward: undefined, sources: ['chain'], gauge: { ranges: [], stakedShare: 0.9, reward: 'AERO', rewardsUsdYear } });
  const taken = mergePools([llama], [[chain(7_218)]])[0]!;
  assert.ok(Math.abs(taken.apyReward! - 62.4) < 0.1 && Math.abs(taken.apy - 66.4) < 0.1, `${taken.apyReward} ${taken.apy}`);
  // about the same, or no rate (the hour before the new week's): DefiLlama's stay
  for (const year of [46_000, 0, undefined]) assert.equal(mergePools([llama], [[chain(year)]])[0]!.apyReward, 416);
});

test('Pharaoh and Ramses: rewards, fee and the share of the positions from the chain, not DefiLlama, and no mean of its own (SAVAX/WAVAX)', () => {
  const tokens = ['0x2b2c81e08f1af8835a78bb2a90ae924ace0ea4be', '0xb31f66aa3c1e785363f0875a1b74e27b85fd66c7'];
  const at = { chain: 'Avalanche', chainId: '43114', project: 'pharaoh-v3', bot: 'pharaoh-v3' as const, tokens, tvlUsd: 1_167_294 };
  const llama = pool({ ...at, id: 'llama', fee: 100, tickSpacing: undefined, apy: 42.46, apyBase: 12.37, apyReward: 30.09, apyMean30d: 1434.5, apyBase7d: 0, volumeUsd1d: 80_654 });
  const chain = (lpFeeShare: number) =>
    pool({ ...at, id: 'chain', address: '0x65B9016c376604Fe0aF38c1E336Ffcec0F8ecBbD', fee: undefined, tickSpacing: 1, apy: 0.5, apyBase: undefined, apyReward: 0.5, volumeUsd1d: undefined, sources: ['chain'], gauge: { ranges: [], stakedShare: 1, reward: 'PHAR', plain: 'position', rewardsFromChain: true, rewardsUsdYear: 5_835, swapFee: 100, lpFeeShare } });
  const kept = mergePools([llama], [[chain(0.75)]])[0]!;
  // 80,654 $ × 0.01 % × 75 % a day
  assert.ok(Math.abs(kept.apyBase! - 0.189) < 0.001 && Math.abs(kept.apyReward! - 0.5) < 0.001 && Math.abs(kept.apy - 0.689) < 0.001, `${kept.apyBase} ${kept.apyReward}`);
  assert.ok(Math.abs(kept.gauge!.feesUsdYear! - 2_208) < 1);
  assert.deepEqual([kept.apyMean30d, kept.apyBase7d], [undefined, undefined]);
  // the chain not read: DefiLlama's numbers alone are not shown
  assert.deepEqual(mergePools([llama], []), []);
  // all fees to the voters
  const none = mergePools([llama], [[chain(0)]])[0]!;
  assert.deepEqual([none.apyBase, none.feesUsd1d, none.gauge!.feesUsdYear], [0, 0, undefined]);
});

test("DexScreener's live numbers: one call for the pools of a chain, kept for a while, no answer is no number", async () => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-pairs.json', import.meta.url), 'utf8'));
  const parsed = parseLiveTrading(raw);
  const pair = raw.pairs[0];
  assert.deepEqual(parsed.get(pair.pairAddress.toLowerCase()), { volumeUsd1d: pair.volume.h24, recent: (pair.volume.h6 * 4) / pair.volume.h24, hourUsd: pair.volume.h1 ?? 0, tvlUsd: pair.liquidity.usd });
  assert.equal(parseLiveTrading({ pairs: null }).size, 0);
  assert.equal(parseLiveTrading({ pairs: [{ pairAddress: 'x', volume: {} }, null] }).size, 0);
  // a pool it has no price for: its volume is that of the hours with one, here a tenth of the day's
  const bare = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-ohne-preis.json', import.meta.url), 'utf8'));
  assert.equal(parseLiveTrading(bare).size, 0);
  assert.equal(parseLiveTrading({ pairs: [{ ...bare.pairs[0], priceUsd: '1' }] }).size, 1);

  let now = 1_000_000;
  let status = 200;
  const asked: ApiRequest[] = [];
  const reader = new LiveTradingReader(
    async (request) => {
      asked.push(request);
      return { status, body: JSON.stringify(raw) };
    },
    () => now,
  );
  const [first, second, unknown] = await Promise.all([reader.of('4663', pair.pairAddress), reader.of('4663', raw.pairs[1]?.pairAddress ?? pair.pairAddress), reader.of('4663', '0xabc')]);
  assert.ok(first && second && unknown === undefined);
  assert.equal(asked.length, 1);
  assert.ok(asked[0]!.url.startsWith('https://api.dexscreener.com/latest/dex/pairs/robinhood/') && asked[0]!.url.includes(','));
  await reader.of('4663', pair.pairAddress.toUpperCase().replace('0X', '0x'));
  assert.equal(asked.length, 1, 'behalten');
  assert.ok(reader.answered('4663', '0xABC'), 'kennt den Pool nicht: auch eine Antwort');
  now += LIVE_FRESH_MS;
  status = 429;
  assert.equal(await reader.of('4663', pair.pairAddress), undefined);
  assert.equal(reader.answered('4663', pair.pairAddress), false, 'keine Antwort');
  assert.ok(reader.answered('196', '0xabc') && reader.answered('8453', undefined), 'niemand zu fragen');
  status = 200;
  assert.ok(await reader.of('4663', pair.pairAddress), 'gleich wieder gefragt');
  // wanted again while the question is on its way: that answer serves both
  let slow = 0;
  const waits = new LiveTradingReader(async () => {
    slow++;
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { status: 200, body: JSON.stringify(raw) };
  });
  const early = waits.of('4663', pair.pairAddress);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(slow, 1);
  assert.deepEqual(await Promise.all([early, waits.of('4663', pair.pairAddress)]), [first, first]);
  assert.equal(slow, 1);
  // 31 pools: two calls; a chain DexScreener does not know, or no address: none
  asked.length = 0;
  await Promise.all(Array.from({ length: 31 }, (_, i) => reader.of(LIVE_SOLANA, `pool${i}`)));
  assert.equal(asked.length, 2);
  assert.equal(await reader.of('196', '0xabc'), undefined);
  assert.equal(await reader.of('8453', undefined), undefined);
  assert.equal(await new LiveTradingReader(undefined).of('8453', '0xabc'), undefined);
  assert.equal(asked.length, 2);
});
