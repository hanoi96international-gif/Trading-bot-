// What unstaked ranges of Fables' pools earn (src/fables-fees.ts): fee of the swaps, DexScreener's volume, the finder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, id } from 'ethers';
import { FABLES_LP_SHARE, fablesFees, meanSwapFees, parseScreenedPools, withFablesFees } from '../src/fables-fees.ts';
import { FABLES_HOOKS } from '../src/fables.ts';
import { finderPools, rangeApr } from '../src/pools.ts';

const SWAP = id('Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)');
const POOL = `0x${'a1'.repeat(32)}`;
const OTHER = `0x${'b2'.repeat(32)}`;
const USDG = '0x5fc5360d0400a0fd4f2af552add042d716f1d168';
const NVDA = `0x${'c3'.repeat(20)}`;
const SENDER = `0x${'0'.repeat(24)}${'d4'.repeat(20)}`;

const swap = (pool: string, amount0: bigint, fee: number) => ({
  topics: [SWAP, pool, SENDER],
  data: AbiCoder.defaultAbiCoder().encode(['int128', 'int128', 'uint160', 'uint128', 'int24', 'uint24'], [amount0, 1n, 2n ** 96n, 10n ** 18n, 0, fee]),
});

test('the fee of a pool: the mean of its swaps by their size', () => {
  const fees = meanSwapFees([swap(POOL, -3_000_000n, 800), swap(POOL, 1_000_000n, 1_600), swap(OTHER, 5n, 10_000), { topics: [id('Other()'), POOL], data: '0x' }]);
  assert.equal(fees.get(POOL), 1_000);
  assert.equal(fees.get(OTHER), 10_000);
  assert.equal(fees.size, 2);
});

test("DexScreener's answer: dollars of both tokens, rows without a price left out", () => {
  const pair = {
    pairAddress: POOL.toUpperCase().replace('0X', '0x'),
    baseToken: { address: NVDA, symbol: 'NVDA' },
    quoteToken: { address: USDG, symbol: 'USDG' },
    priceNative: '180.5',
    priceUsd: '180.41',
    liquidity: { usd: 93_873.48 },
    volume: { h24: 105_895.38 },
  };
  const pools = parseScreenedPools({ pairs: [pair, { ...pair, pairAddress: OTHER, priceUsd: null }] });
  assert.deepEqual([...pools.keys()], [POOL]);
  assert.equal(pools.get(POOL)!.usd.get(NVDA), 180.41);
  assert.ok(Math.abs(pools.get(POOL)!.usd.get(USDG)! - 0.9995) < 1e-4);
  assert.equal(parseScreenedPools({ pairs: null }).size, 0);
  assert.throws(() => parseScreenedPools({}), /unerwartete Antwort/);
});

test('fees of a day and the APR by range, less the claim fee; the finder shows them next to the FABLES', () => {
  const key = { currency0: USDG, currency1: NVDA, fee: 0x800000, tickSpacing: 10, hooks: `0x${'e5'.repeat(20)}` };
  // 1 USDG = 1/200 NVDA, 6 and 18 decimals
  const sqrtPriceX96 = BigInt(Math.round(Math.sqrt(1e12 / 200) * 2 ** 48)) * 2n ** 48n;
  const tick = Math.floor(Math.log(1e12 / 200) / Math.log(1.0001));
  const state = { tick, sqrtPriceX96, liquidity: 10n ** 17n, decimals0: 6, decimals1: 18 };
  const screened = {
    tvlUsd: 40_000,
    volumeUsd1d: 100_000,
    usd: new Map([[USDG, 1], [NVDA, 200]]),
    symbols: new Map([[USDG, 'USDG'], [NVDA, 'NVDA']]),
  };
  const fees = fablesFees({ key, poolId: POOL }, state, screened, 1_000)!;
  assert.equal(fees.feesUsd1d, 100_000 * 0.001 * FABLES_LP_SHARE);
  assert.deepEqual(fees.symbols, ['USDG', 'NVDA']);
  const aprs = [0.5, 1.5, 3.5, 10].map((width) => rangeApr(fees.gauge, width, 1_000, false)!);
  assert.ok(aprs.every((apr, index) => apr > 0 && (index === 0 || apr < aprs[index - 1]!)), aprs.join(' '));
  assert.equal(rangeApr(fees.gauge, 1.5, 1_000, true), undefined, 'ohne FABLES kein Ertrag fürs Staken');
  // no trading, no price at DexScreener, too small
  assert.equal(fablesFees({ key, poolId: POOL }, state, { ...screened, volumeUsd1d: 0 }, 1_000), undefined);
  assert.equal(fablesFees({ key, poolId: POOL }, state, undefined, 1_000), undefined);
  assert.equal(fablesFees({ key, poolId: POOL }, state, { ...screened, tvlUsd: 900 }, 1_000), undefined);

  const llama = finderPools([
    { pool: 'f1', chain: 'Robinhood Chain', project: 'fables', symbol: 'USDG-NVDA', tvlUsd: 35_944, apy: 145.6, apyReward: 145.6, underlyingTokens: [USDG, NVDA], exposure: 'multi' } as never,
  ]);
  assert.equal(llama.length, 1);
  const other = { ...fees, poolId: OTHER, tokens: [USDG, `0x${'f6'.repeat(20)}`] as [string, string], symbols: ['USDG', 'MU'] as [string, string] };
  const all = withFablesFees(llama, [fees, other]);
  assert.equal(all.length, 2);
  const [known, added] = all;
  assert.equal(known!.id, 'f1');
  assert.equal(known!.address, POOL);
  assert.equal(known!.apy, 145.6, 'die APR bleibt die der FABLES');
  assert.equal(rangeApr(known!.gauge!, 10, 1_000, true), 145.6);
  assert.equal(rangeApr(known!.gauge!, 1.5, 1_000, false), aprs[1]);
  assert.equal(added!.pair, 'USDG/MU');
  assert.deepEqual(added!.sources, ['chain']);
  assert.ok(Math.abs(added!.apy - (90 / 40_000) * 36_500) < 1e-9);
  assert.equal(added!.url, `https://www.fables.fi/deposit/${OTHER}`);
  // other sources name Fables' pools as what they are, Uniswap V4 with a hook: not a second time in the list
  const v4 = (address: string, tokens: [string, string], hook?: string) => ({
    ...known!, id: address, bot: 'uniswap-v4' as const, address, tokens, gauge: undefined, hook: hook ? { hook, lpPips: 1_000, hookPips: 0, totalPips: 1_000 } : undefined,
  });
  const NEXT = `0x${'77'.repeat(32)}`;
  const twins = [v4(POOL, [USDG, NVDA], FABLES_HOOKS[0]), v4(OTHER, other.tokens, FABLES_HOOKS[0]), v4(NEXT, [USDG, NVDA])];
  assert.deepEqual(withFablesFees([...llama, ...twins], [fees, other]).map((pool) => pool.address), [POOL, NEXT, OTHER]);
  // (the chain silent: DefiLlama's entry has no address, the hook and the pair tell)
  assert.deepEqual(withFablesFees([...llama, ...twins], []).map((pool) => pool.id), ['f1', OTHER, NEXT]);
});
