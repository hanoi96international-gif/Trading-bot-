import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type YieldPool, classify, dexName, finderPools, keepBest, rankPools, tokensOf } from '../src/pools.ts';

const base = (overrides: Partial<YieldPool>): YieldPool => ({
  pool: 'id',
  chain: 'Base',
  project: 'aerodrome-slipstream',
  symbol: 'WETH-USDC',
  tvlUsd: 1_000_000,
  apy: 20,
  apyBase: 5,
  apyReward: 15,
  exposure: 'multi',
  ...overrides,
});

test('tokens and categories of a symbol', () => {
  assert.deepEqual(tokensOf('cbBTC-USDC'), ['cbBTC', 'USDC']);
  assert.deepEqual(tokensOf('WETH / USDC'), ['WETH', 'USDC']);
  assert.deepEqual(classify('cbBTC-USDC'), { categories: ['btc'], kind: 'BTC/Stable' });
  assert.deepEqual(classify('cbBTC-WETH'), { categories: ['btc', 'eth'], kind: 'BTC/ETH' });
  assert.deepEqual(classify('WETH-wstETH'), { categories: ['eth'], kind: 'ETH/ETH' });
  assert.deepEqual(classify('USDC-USDT'), { categories: ['stable'], kind: 'USD/USD' });
  assert.deepEqual(classify('EURC-USDC'), { categories: ['stable'], kind: 'EUR/USD' });
  assert.deepEqual(classify('DAI-USDC-USDT'), { categories: ['stable'], kind: 'USD/USD' });
  assert.deepEqual(classify('XRP-USDC'), { categories: ['xrp'], kind: 'XRP/Stable' });
  assert.equal(classify('AERO-USDC'), undefined, 'keine der Kategorien');
  assert.equal(classify('USDC'), undefined, 'ein einzelner Token ist kein Pool');
  assert.deepEqual(classify('WETH-AERO'), { categories: ['eth'], kind: 'ETH/Andere' });
});

test('DEX names', () => {
  assert.equal(dexName('aerodrome-slipstream'), 'Aerodrome Slipstream');
  assert.equal(dexName('uniswap-v3'), 'Uniswap V3');
});

test('only DEX pools on EVM chains with enough TVL and a sane APY', () => {
  const list: YieldPool[] = [
    base({ pool: 'ok' }),
    base({ pool: 'solana', chain: 'Solana', project: 'raydium-amm' }),
    base({ pool: 'tron', chain: 'Tron', project: 'sunswap-v2' }),
    base({ pool: 'vault', project: 'beefy' }),
    base({ pool: 'lending', project: 'aave-v3', exposure: 'single', symbol: 'USDC' }),
    base({ pool: 'small', tvlUsd: 10_000 }),
    base({ pool: 'outlier', outlier: true }),
    base({ pool: 'noapy', apy: null, apyBase: null, apyReward: null }),
    base({ pool: 'other', symbol: 'AERO-VIRTUAL' }),
    base({ pool: 'sum', apy: null, apyBase: 3, apyReward: 4 }),
    base({ pool: 'uni', chain: 'Arbitrum', project: 'uniswap-v3', symbol: 'WBTC-WETH', poolMeta: '0.05%' }),
  ];
  const pools = finderPools(list);
  assert.deepEqual(
    pools.map((pool) => pool.id),
    ['ok', 'sum', 'uni'],
  );
  assert.equal(pools.find((pool) => pool.id === 'sum')?.apy, 7, 'APY aus Gebühren und Rewards');
  const uni = pools.find((pool) => pool.id === 'uni')!;
  assert.equal(uni.pair, 'WBTC/WETH');
  assert.equal(uni.dex, 'Uniswap V3');
  assert.deepEqual(uni.categories, ['btc', 'eth']);
  assert.equal(uni.managed, false);
  assert.equal(uni.url, 'https://defillama.com/yields/pool/uni');
});

test('Aero pools on chains of the app are marked as usable by the bot', () => {
  const pools = finderPools([
    base({ pool: 'cl' }),
    base({ pool: 'v1', project: 'aerodrome-v1' }),
    base({ pool: 'op', chain: 'Optimism', project: 'velodrome-slipstream' }),
    base({ pool: 'poly', chain: 'Polygon', project: 'aerodrome-slipstream' }),
    base({ pool: 'meta', project: 'aerodrome-v1', poolMeta: 'CL100' }),
  ]);
  const managed = Object.fromEntries(pools.map((pool) => [pool.id, pool.managed]));
  assert.deepEqual(managed, { cl: true, v1: false, op: true, poly: false, meta: true });
});

test('ranking per category and filter, the kept list covers every filter', () => {
  const list: YieldPool[] = [
    base({ pool: 'a', symbol: 'cbBTC-USDC', apy: 40, apyMean30d: 10, tvlUsd: 200_000 }),
    base({ pool: 'b', symbol: 'cbBTC-WETH', apy: 30, apyMean30d: 28, tvlUsd: 5_000_000 }),
    base({ pool: 'c', symbol: 'WBTC-USDC', chain: 'Arbitrum', project: 'uniswap-v3', apy: 50, tvlUsd: 80_000 }),
    base({ pool: 'd', symbol: 'USDC-USDT', apy: 8 }),
  ];
  const pools = finderPools(list);
  assert.deepEqual(rankPools(pools, { category: 'btc' }).map((pool) => pool.id), ['c', 'a', 'b']);
  assert.deepEqual(rankPools(pools, { category: 'btc', sort: 'apy30' }).map((pool) => pool.id), ['c', 'b', 'a']);
  assert.deepEqual(rankPools(pools, { category: 'btc', sort: 'tvl' }).map((pool) => pool.id), ['b', 'a', 'c']);
  assert.deepEqual(rankPools(pools, { category: 'btc', chain: 'Base' }).map((pool) => pool.id), ['a', 'b']);
  assert.deepEqual(rankPools(pools, { category: 'btc', minTvlUsd: 100_000 }).map((pool) => pool.id), ['a', 'b']);
  assert.deepEqual(rankPools(pools, { category: 'btc', managedOnly: true }).map((pool) => pool.id), ['a', 'b']);
  assert.deepEqual(rankPools(pools, { category: 'eth' }).map((pool) => pool.id), ['b']);
  assert.deepEqual(rankPools(pools, { category: 'stable' }).map((pool) => pool.id), ['d']);
  assert.deepEqual(rankPools(pools, { category: 'xrp' }), []);
  assert.equal(keepBest(pools, 1).length, 4);
});
