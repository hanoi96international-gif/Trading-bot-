// Pools that were emptied since their source counted them, and pools whose price is off the market: what the app says
// before money goes in (src/pool-health.ts), and how the finder's list treats them (src/app/range-reader.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHECK_FRESH_MS, DEPTH_FRESH_MS, RangeReader } from '../src/app/range-reader.ts';
import { HookedPoolError } from '../src/app/trader.ts';
import { type PoolDepth, depthDollars, heldDollars } from '../src/gauge-pools.ts';
import { countedBefore, emptiedText, emptiedWarning, isOffMarket, marketGap, offMarketText, offMarketWarning, poolLook, priceDoubt } from '../src/pool-health.ts';
import { type FinderPool, rankPools } from '../src/pools.ts';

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

test('what a pool holds in dollars: one price is enough, the other follows from the pool', () => {
  const a = { amount: 2n * 10n ** 18n, decimals: 18 };
  const b = { amount: 1_000n * 10n ** 6n, decimals: 6 };
  assert.equal(heldDollars(a, { ...b, usd: 1 }, 3000), 7_000);
  assert.equal(heldDollars({ ...a, usd: 3000 }, b, 3000), 7_000);
  assert.equal(heldDollars(a, b, 3000), undefined);
  assert.ok(Math.abs(depthDollars(depth(0.5))! - 50_000) < 1);
  // Uniswap V4 keeps its tokens elsewhere: not known
  assert.equal(depthDollars(depth(1, { held0: undefined, held1: undefined })), undefined);
});

test('emptied pools rank last, whatever the order, and their table counts the fees of what is left', async () => {
  const pools = [pool({ id: 'gone', apy: 9_000, apyBase: 9_000 }), pool({ id: 'half', apy: 500, apyBase: 500 }), pool({ id: 'full', apy: 100, apyBase: 100 })];
  const shares: Record<string, number> = { gone: 0.05, half: 0.6, full: 1 };
  let at = 1_000_000_000;
  const reader = new RangeReader(async (one) => depth(shares[one.id]!), () => undefined, () => at);
  assert.equal(reader.checkedAll(pools), pools, 'noch nichts gelesen');
  reader.want(pools);
  await reader.settled();
  const checked = reader.checkedAll(pools);
  assert.deepEqual(checked.map((one) => one.check?.emptied), [true, false, undefined]);
  assert.equal(checked[2], pools[2], 'stimmt die Quelle, bleibt der Eintrag');
  // 60 % left and nothing known of the trading: the rest earns its part, the APR stays
  assert.ok(Math.abs(checked[1]!.tvlUsd - 60_000) < 1 && Math.abs(checked[1]!.apy - 500) < 0.1);
  const order = (ascending: boolean) => rankPools(checked, { group: 'all', sort: 'apy', ascending, gamble: true } as never).map((one) => one.id);
  assert.deepEqual(order(false), ['half', 'full', 'gone']);
  assert.deepEqual(order(true), ['full', 'half', 'gone']);
  // the table of a card is the same whether it is asked with the source's entry or the checked one
  const table = reader.gauge(pools[0]!)!;
  assert.deepEqual(reader.gauge(checked[0]!), table);
  assert.ok(Math.abs(table.feesUsdYear! / (9_000_000 * 0.05) - 1) < 0.01, String(table.feesUsdYear));
  at += CHECK_FRESH_MS + 1;
  assert.equal(reader.checkedAll(pools)[0], pools[0], 'danach wieder die Zahlen der Quelle, bis er neu gelesen ist');
});

test('a pool is read with the numbers of its source again, and one only a hook opens leaves the list', async () => {
  const pools = [pool({ id: 'gone' }), pool({ id: 'hook', bot: 'uniswap-v4' })];
  const asked: number[] = [];
  let at = 1_000_000_000;
  const reader = new RangeReader(
    async (one) => {
      asked.push(one.tvlUsd);
      if (one.id === 'hook') throw new HookedPoolError('gibt es ohne Hook nicht');
      return depth(0.05);
    },
    () => undefined,
    () => at,
  );
  reader.want(pools);
  await reader.settled();
  const checked = reader.checkedAll(pools);
  assert.deepEqual(checked.map((one) => one.id), ['gone']);
  at += DEPTH_FRESH_MS;
  reader.want(checked);
  await reader.settled();
  assert.deepEqual(asked, [100_000, 100_000, 100_000], 'nicht mit dem berichtigten TVL');
});

test('a price nobody can hold against the market is said before money goes in: a missing number switches no check off', () => {
  assert.equal(priceDoubt(0.015, 0, [['WETH', 3000], ['USDC', 1]]), undefined);
  assert.equal(priceDoubt(0.025, 10_000, [['WETH', 3000], ['USDC', 1]]), undefined, 'so weit wie seine Gebühr');
  assert.deepEqual(priceDoubt(0.12, 500, [['WETH', 3000], ['USDC', 1]]), { text: offMarketText(0.12), warning: offMarketWarning(0.12) });
  const one = 'Den Marktkurs von QTO kennt die App gerade nicht: Ob der Preis im Pool stimmt, kann sie nicht prüfen';
  assert.deepEqual(priceDoubt(undefined, 500, [['QTO', undefined], ['USDT', 1]]), { text: one, warning: `${one}. Vergleich ihn vorher mit dem Kurs auf einer anderen Seite.` });
  assert.equal(priceDoubt(undefined, 500, [['QTO', 0], ['USDT', 1]])?.text, one, 'ein Kurs von null ist keiner');
  assert.match(priceDoubt(undefined, 500, [['QTO', undefined], ['XYZ', undefined]])!.text, /^Die Marktkurse von QTO und XYZ kennt die App gerade nicht: /);
  // the pool itself is where the only price comes from: nobody could speak against it. Said, but no alarm
  const alone = 'Außer diesem Pool nennt niemand einen brauchbaren Kurs von QTO: Ob sein Preis stimmt, kann die App nicht prüfen';
  assert.deepEqual(priceDoubt(undefined, 500, [['QTO', undefined, 0.4], ['USDT', 1, 1]]), { text: alone, warning: `${alone}. Vergleich ihn vorher mit dem Kurs auf einer anderen Seite.`, alone: true });
  const half = priceDoubt(undefined, 500, [['QTO', undefined, 0.4], ['XYZ', undefined]])!;
  assert.deepEqual([half.alone, half.text.startsWith('Die Marktkurse von QTO und XYZ kennt ')], [undefined, true], 'von XYZ nennt nicht einmal er einen');
  // both have a price and the pool names none: said all the same
  assert.match(priceDoubt(marketGap(0, 3000, 1), 500, [['WETH', 3000], ['USDC', 1]])!.text, /^Die Marktkurse von WETH und USDC /);
});

test("a pool's price against the market's: more than its fee and 2 % off is said, either way", () => {
  assert.equal(marketGap(3000, 3000, 1), 0);
  assert.ok(Math.abs(marketGap(3300, 3000, 1)! - 0.1) < 1e-12);
  assert.equal(marketGap(3000, undefined, 1), undefined);
  assert.equal(marketGap(0, 3000, 1), undefined);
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
  // the prices the others name count for the distance, the app's own for the money in it: the pool may be behind those itself
  const pushed = poolLook(depth(0.5, { usd0: 2000, elsewhere: [4000, 1] }));
  assert.ok(Math.abs(pushed.gap! + 0.25) < 1e-3 && pushed.heldUsd === look.heldUsd, String(pushed.gap));
  assert.equal(poolLook(depth(0.5, { usd0: 2000, elsewhere: [undefined, 1] })).gap, undefined);
  assert.equal(emptiedText(60, 12_857), 'Im Pool liegen nur noch 60 $ statt 12.857 $');
  assert.equal(emptiedText(9_000, 12_857), undefined);
  assert.equal(emptiedText(undefined, 12_857), undefined);
  assert.match(emptiedWarning(0.8, 12_857)!, /nur noch 0,8 \$ statt 12\.857 \$\. Das Geld, .* gilt nicht mehr\.$/);
  // the source counted too much and the pool lives: nothing is said before money goes in
  assert.equal(countedBefore(pool()), 100_000);
  assert.equal(countedBefore(pool({ tvlUsd: 30_000, check: { countedUsd: 100_000, countedApy: 365, emptied: false } })), undefined);
  assert.equal(countedBefore(pool({ tvlUsd: 3_000, check: { countedUsd: 100_000, countedApy: 365, emptied: true } })), 100_000);
});
