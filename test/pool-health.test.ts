// Pools that were emptied since their source counted them, and pools whose price is off the market: what the app says
// before money goes in (src/pool-health.ts), and what counts of the last day's fees (src/gauge-pools.ts leftShare).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTIED_FRESH_MS, RangeReader } from '../src/app/range-reader.ts';
import { type PoolDepth, binDepthGauge, heldDollars, leftShare, poolDepthGauge } from '../src/gauge-pools.ts';
import { emptiedText, emptiedWarning, isOffMarket, marketGap, offMarketText, poolLook } from '../src/pool-health.ts';
import { type FinderPool, dailyPer1000, isEmptied, rangeApr, rankPools } from '../src/pools.ts';

const pool = (extra: Partial<FinderPool> = {}): FinderPool =>
  ({
    id: 'p',
    chain: 'Base',
    chainId: '8453',
    project: 'uniswap-v3',
    dex: 'Uniswap V3',
    bot: 'uniswap-v3',
    pair: 'WETH/USDC',
    tokens: ['0x01', '0x02'],
    categories: ['crypto'],
    kind: 'ETH/Stable',
    tvlUsd: 100_000,
    apy: 365,
    apyBase: 365,
    feesUsd1d: 1_000,
    url: '',
    ...extra,
  }) as FinderPool;

/** WETH (18) / USDC (6) at 3.000 $ holding `share` of 100.000 $, half in each token. */
const depth = (share: number, extra: Partial<PoolDepth> = {}): PoolDepth => ({
  tick: Math.round(Math.log(3000e-12) / Math.log(1.0001)),
  sqrtPriceX96: BigInt(Math.round(Math.sqrt(3000e-12) * 2 ** 96)),
  tickSpacing: 10,
  liquidity: BigInt(Math.round(1e17 * share)),
  decimals0: 18,
  decimals1: 6,
  usd0: 3000,
  usd1: 1,
  held0: BigInt(Math.round((50_000 / 3000) * share * 1e9)) * 10n ** 9n,
  held1: BigInt(Math.round(50_000 * share * 1e6)),
  ...extra,
});

test('what is left of the money a source counted: small differences do not count', () => {
  assert.equal(leftShare(95_000, 100_000), 1);
  assert.equal(leftShare(80_000, 100_000), 1);
  assert.equal(leftShare(300_000, 100_000), 1);
  assert.equal(leftShare(50_000, 100_000), 0.5);
  assert.equal(leftShare(0, 100_000), 0);
  // not known (Uniswap V4, no prices) or nothing counted: nothing is taken off
  assert.equal(leftShare(undefined, 100_000), 1);
  assert.equal(leftShare(NaN, 100_000), 1);
  assert.equal(leftShare(10, 0), 1);
  // one price is enough, the other follows from the pool's
  const a = { amount: 2n * 10n ** 18n, decimals: 18 };
  const b = { amount: 1_000n * 10n ** 6n, decimals: 6 };
  assert.equal(heldDollars(a, { ...b, usd: 1 }, 3000), 7_000);
  assert.equal(heldDollars({ ...a, usd: 3000 }, b, 3000), 7_000);
  assert.equal(heldDollars(a, b, 3000), undefined);
});

test('an emptied pool: only the part of the fees that the money still there earned', () => {
  const full = poolDepthGauge(depth(1), pool(), { farm: false })!;
  assert.equal(full.drained, undefined);
  assert.equal(full.feesUsdYear, 365_000);
  const left = poolDepthGauge(depth(0.01), pool(), { farm: false })!;
  assert.ok(Math.abs(left.drained!.heldUsd - 1_000) < 1, String(left.drained!.heldUsd));
  assert.equal(left.drained!.countedUsd, 100_000);
  assert.ok(isEmptied(left.drained));
  assert.ok(Math.abs(left.feesUsdYear! / 3_650 - 1) < 0.01, String(left.feesUsdYear));
  // with all the fees of the day on the 1 % that is left the table would show many times the APR of the full pool
  const apr = rangeApr(left, 10, 1_000, false)!;
  const before = rangeApr(full, 10, 1_000, false)!;
  assert.ok(apr < before, `${apr} < ${before}`);
  // Uniswap V4 keeps its tokens elsewhere: not known, nothing taken off
  assert.equal(poolDepthGauge(depth(0.01, { held0: undefined, held1: undefined }), pool(), { farm: false })!.drained, undefined);
  // Meteora by its bins: the same, also with nothing left at the price
  const bins = binDepthGauge({ binStep: 20, binUsd: 10, heldUsd: 1_000 }, pool({ solana: 'meteora' }), { farm: false })!;
  assert.ok(Math.abs(bins.feesUsdYear! - 3_650) < 1e-6);
  assert.deepEqual(bins.drained, { heldUsd: 1_000, countedUsd: 100_000 });
  assert.equal(binDepthGauge({ binStep: 20, binUsd: 0, heldUsd: 0 }, pool(), { farm: false })!.feesUsdYear, 0);
  assert.equal(binDepthGauge({ binStep: 20, binUsd: 0, heldUsd: 100_000 }, pool(), { farm: false }), undefined);
  // 365 % a year are 10 $ a day on 1.000 $: joining 1.000 $ that are left they earn half, in the full pool 1 % less
  assert.ok(Math.abs(dailyPer1000(pool(), '24h', left.drained) - 5) < 0.01);
  assert.ok(Math.abs(dailyPer1000(pool(), '24h') - 10 / 1.01) < 1e-9);
});

test('emptied pools rank last, whatever the order, for half an hour after they were read', async () => {
  const pools = [pool({ id: 'gone', apy: 9_000, apyBase: 9_000 }), pool({ id: 'half', apy: 500, apyBase: 500 }), pool({ id: 'full', apy: 100, apyBase: 100 })];
  const shares: Record<string, number> = { gone: 0.05, half: 0.6, full: 1 };
  let at = 1_000_000_000;
  const reader = new RangeReader(async (one) => depth(shares[one.id]!), () => undefined, () => at);
  assert.equal(reader.emptied(pools).size, 0, 'noch nichts gelesen');
  reader.want(pools);
  await reader.settled();
  // 60 % left: less counts, but the pool keeps its place
  assert.deepEqual([...reader.emptied(pools)], ['gone']);
  assert.ok(reader.gauge(pools[1]!)!.drained);
  const order = (ascending: boolean) => rankPools(pools, { group: 'all', sort: 'apy', ascending, gamble: true, emptied: reader.emptied(pools) } as never).map((one) => one.id);
  assert.deepEqual(order(false), ['half', 'full', 'gone']);
  assert.deepEqual(order(true), ['full', 'half', 'gone']);
  at += EMPTIED_FRESH_MS + 1;
  assert.equal(reader.emptied(pools).size, 0, 'danach wieder an seinem Platz, bis er neu gelesen ist');
});

test("a pool's price against the market's: more than its fee and 2 % off is said, either way", () => {
  assert.equal(marketGap(3000, 3000, 1), 0);
  assert.ok(Math.abs(marketGap(3300, 3000, 1)! - 0.1) < 1e-12);
  assert.equal(marketGap(3000, undefined, 1), undefined);
  assert.equal(marketGap(0, 3000, 1), undefined);
  assert.equal(isOffMarket(undefined), false);
  assert.equal(isOffMarket(0.015), false);
  assert.equal(isOffMarket(0.025), true);
  assert.equal(isOffMarket(-0.025), true);
  // a 1 % pool may be 3 % off; the flag of a dynamic fee is no fee
  assert.equal(isOffMarket(0.025, 10_000), false);
  assert.equal(isOffMarket(0.035, 10_000), true);
  assert.equal(isOffMarket(0.025, 0x800000), true);
  assert.equal(offMarketText(0.123), 'Der Preis im Pool liegt etwa 12 % über dem Marktpreis');
  assert.equal(offMarketText(-0.034), 'Der Preis im Pool liegt etwa 3,4 % unter dem Marktpreis');
  const look = poolLook(depth(0.5, { usd0: 2000 }));
  assert.ok(Math.abs(look.gap! - 0.5) < 1e-3, String(look.gap));
  assert.ok(Math.abs(look.heldUsd! - 41_667) < 50, String(look.heldUsd));
  assert.deepEqual(poolLook(depth(1, { usd0: undefined, usd1: undefined })), {});
  assert.equal(emptiedText(60, 12_857), 'Im Pool liegen nur noch 60 $ statt 12.857 $');
  assert.equal(emptiedText(9_000, 12_857), undefined);
  assert.equal(emptiedText(undefined, 12_857), undefined);
  assert.match(emptiedWarning(0.8, 12_857)!, /nur noch 0,8 \$ statt 12\.857 \$\. Das Geld, .* gilt nicht mehr\.$/);
});
