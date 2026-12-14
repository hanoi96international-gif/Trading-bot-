import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type YieldPool,
  betterPool,
  botDex,
  comparableApy,
  classify,
  dexName,
  findPool,
  finderPools,
  isSpike,
  keepBest,
  poolKeyOf,
  rankPools,
  steadyApy,
  tokensOf,
} from '../src/pools.ts';

const base = (overrides: Partial<YieldPool>): YieldPool => ({
  pool: 'id',
  chain: 'Base',
  project: 'aero-slipstream',
  symbol: 'WETH-USDC',
  tvlUsd: 1_000_000,
  apy: 20,
  apyBase: 5,
  apyReward: 15,
  exposure: 'multi',
  count: 100,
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
  assert.deepEqual(classify('AERO-USDC'), { categories: [], kind: 'Stable/Andere' }, 'nur unter „Alle“');
  assert.equal(classify('USDC'), undefined, 'ein einzelner Token ist kein Pool');
  assert.deepEqual(classify('WETH-AERO'), { categories: ['eth'], kind: 'ETH/Andere' });
});

test('DEX names, fee tiers and tick spacings', () => {
  assert.equal(dexName('aero-slipstream'), 'Aero Slipstream');
  assert.equal(dexName('uniswap-v3'), 'Uniswap V3');
  assert.equal(dexName('pancakeswap-amm-v3'), 'PancakeSwap V3');
  assert.equal(dexName('joe-v2.2'), 'Joe V2.2');
  assert.deepEqual(poolKeyOf('0.05%'), { fee: 500 });
  assert.deepEqual(poolKeyOf('1.00%'), { fee: 10_000 });
  assert.deepEqual(poolKeyOf('CL50 - dynamic fee'), { tickSpacing: 50 });
  assert.deepEqual(poolKeyOf('CL100 - 0.0169%'), { tickSpacing: 100, fee: 169 });
  assert.deepEqual(poolKeyOf(null), {});
});

test('only DEX pools on EVM chains with enough TVL and a sane APY; DefiLlama outliers stay', () => {
  const list: YieldPool[] = [
    base({ pool: 'ok' }),
    base({ pool: 'solana', chain: 'Solana', project: 'raydium-amm' }),
    base({ pool: 'tron', chain: 'Tron', project: 'sunswap-v2' }),
    base({ pool: 'nonevm', chain: 'Somewhere', project: 'uniswap-v3', underlyingTokens: ['So11111111111111111111111111111111111111112', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'] }),
    base({ pool: 'vault', project: 'beefy' }),
    base({ pool: 'lending', project: 'aave-v3', exposure: 'single', symbol: 'USDC' }),
    base({ pool: 'small', tvlUsd: 9_000 }),
    base({ pool: 'outlier', outlier: true, apy: 230 }),
    base({ pool: 'absurd', apy: 155_174 }),
    base({ pool: 'noapy', apy: null, apyBase: null, apyReward: null }),
    base({ pool: 'other', symbol: 'AERO-VIRTUAL' }),
    base({ pool: 'sum', apy: null, apyBase: 3, apyReward: 4 }),
    base({ pool: 'op', chain: 'OP Mainnet', project: 'velodrome-v3' }),
    base({ pool: 'uni', chain: 'Arbitrum', project: 'uniswap-v3', symbol: 'WBTC-WETH', poolMeta: '0.05%' }),
  ];
  const pools = finderPools(list);
  assert.deepEqual(
    pools.map((pool) => pool.id),
    ['ok', 'outlier', 'other', 'sum', 'op', 'uni'],
  );
  assert.equal(pools.find((pool) => pool.id === 'sum')?.apy, 7, 'APY aus Gebühren und Rewards');
  const uni = pools.find((pool) => pool.id === 'uni')!;
  assert.equal(uni.pair, 'WBTC/WETH');
  assert.equal(uni.dex, 'Uniswap V3');
  assert.equal(uni.fee, 500);
  assert.equal(uni.chainId, '42161');
  assert.deepEqual(uni.categories, ['btc', 'eth']);
  assert.equal(uni.bot, 'uniswap-v3');
  assert.equal(uni.url, 'https://defillama.com/yields/pool/uni');
});

test('pools the bot can manage: the new Aero, Uniswap V3 and PancakeSwap V3 on chains of the app', () => {
  assert.equal(botDex({ project: 'aero-slipstream', chain: 'Base' }), 'aero');
  assert.equal(botDex({ project: 'aero-slipstream', chain: 'Robinhood Chain' }), 'aero');
  assert.equal(botDex({ project: 'aero-slipstream', chain: 'OP Mainnet' }), 'aero');
  assert.equal(botDex({ project: 'aerodrome-slipstream', chain: 'Base' }), undefined, 'alte Aerodrome-Verträge');
  assert.equal(botDex({ project: 'velodrome-v3', chain: 'OP Mainnet' }), undefined);
  assert.equal(botDex({ project: 'pancakeswap-amm-v3', chain: 'Base' }), 'pancake-v3');
  assert.equal(botDex({ project: 'pancakeswap-amm-v3', chain: 'Arbitrum' }), 'pancake-v3');
  assert.equal(botDex({ project: 'pancakeswap-amm-v3', chain: 'OP Mainnet' }), undefined, 'PancakeSwap V3 gibt es dort nicht');
  assert.equal(botDex({ project: 'pancakeswap-amm-v3', chain: 'BSC' }), undefined, 'keine Chain der App');
  assert.equal(botDex({ project: 'aerodrome-v1', chain: 'Base' }), undefined);
  assert.equal(botDex({ project: 'uniswap-v3', chain: 'Base' }), 'uniswap-v3');
  assert.equal(botDex({ project: 'uniswap-v3', chain: 'Optimism' }), 'uniswap-v3');
  assert.equal(botDex({ project: 'uniswap-v3', chain: 'Polygon' }), undefined, 'Chain nicht in der App');
  assert.equal(botDex({ project: 'uniswap-v3', chain: 'Robinhood Chain' }), undefined, 'kein Uniswap dort');
  assert.equal(botDex({ project: 'uniswap-v4', chain: 'Base' }), undefined);
});

test('30-day mean only with enough history, spikes are marked', () => {
  const [young, steady, spike] = finderPools([
    base({ pool: 'young', count: 1, apy: 230, apyMean30d: 230 }),
    base({ pool: 'steady', apy: 30, apyMean30d: 28 }),
    base({ pool: 'spike', apy: 300, apyMean30d: 40 }),
  ]);
  assert.equal(steadyApy(young!), undefined);
  assert.equal(steadyApy(steady!), 28);
  assert.equal(isSpike(steady!), false);
  assert.equal(isSpike(spike!), true);
  assert.equal(isSpike(young!), false, 'ohne Verlauf kein Ausschlag');
});

test('ranking per group, filter and search; the kept list covers every filter', () => {
  const list: YieldPool[] = [
    base({ pool: 'a', symbol: 'cbBTC-USDC', apy: 40, apyMean30d: 10, apyBase: 2, tvlUsd: 200_000, volumeUsd1d: 10 }),
    base({ pool: 'b', symbol: 'cbBTC-WETH', apy: 30, apyMean30d: 28, apyBase: 25, tvlUsd: 5_000_000, volumeUsd1d: 30 }),
    base({ pool: 'c', symbol: 'WBTC-USDC', chain: 'Arbitrum', project: 'uniswap-v3', apy: 50, apyBase: 50, apyReward: null, tvlUsd: 80_000, volumeUsd1d: 20 }),
    base({ pool: 'd', symbol: 'USDC-USDT', apy: 8 }),
    base({ pool: 'e', symbol: 'EURC-USDC', project: 'pancakeswap-amm-v3', apy: 27 }),
    base({ pool: 'f', symbol: 'VIRTUAL-USDC', apy: 90 }),
  ];
  const pools = finderPools(list);
  const ids = (filter: Parameters<typeof rankPools>[1]) => rankPools(pools, filter).map((pool) => pool.id);
  assert.deepEqual(ids({ group: 'btc' }), ['c', 'a', 'b']);
  assert.deepEqual(ids({ group: 'btc', sort: 'apy30' }), ['c', 'b', 'a']);
  assert.deepEqual(ids({ group: 'btc', sort: 'tvl' }), ['b', 'a', 'c']);
  assert.deepEqual(ids({ group: 'btc', sort: 'fees' }), ['c', 'b', 'a']);
  assert.deepEqual(ids({ group: 'btc', sort: 'volume' }), ['b', 'c', 'a']);
  assert.deepEqual(ids({ group: 'btc', chain: 'Base' }), ['a', 'b']);
  assert.deepEqual(ids({ group: 'btc', dex: 'Uniswap V3' }), ['c']);
  assert.deepEqual(ids({ group: 'btc', minTvlUsd: 100_000 }), ['a', 'b']);
  assert.deepEqual(ids({ group: 'all', botOnly: true }), ['f', 'c', 'a', 'b', 'e', 'd'], 'PancakeSwap V3 auf Base ist bot-fähig');
  assert.deepEqual(ids({ group: 'eth' }), ['b']);
  assert.deepEqual(ids({ group: 'stable' }), ['e', 'd']);
  assert.deepEqual(ids({ group: 'xrp' }), []);
  assert.deepEqual(ids({ group: 'all' }), ['f', 'c', 'a', 'b', 'e', 'd']);
  assert.deepEqual(ids({ group: 'all', query: 'eurc' }), ['e']);
  assert.deepEqual(ids({ group: 'all', query: ' usdc  pancake' }), ['e']);
  assert.deepEqual(ids({ group: 'all', query: 'arbitrum' }), ['c']);
  assert.deepEqual(ids({ group: 'all', query: 'btc/usdc' }), ['c', 'a']);
  assert.deepEqual(keepBest(pools, 1).map((pool) => pool.id).sort(), ['b', 'c', 'd', 'e', 'f']);
});

test('better pool for the same two tokens: same chain, bot-capable, clearly more over 30 days', () => {
  const WETH = '0x4200000000000000000000000000000000000006';
  const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
  const pair = [WETH, USDC.toLowerCase()];
  const pools = finderPools([
    base({ pool: 'uni', project: 'uniswap-v3', symbol: 'WETH-USDC', poolMeta: '0.3%', apy: 48, apyMean30d: 103, underlyingTokens: pair }),
    base({ pool: 'aero50', project: 'aero-slipstream', symbol: 'WETH-USDC', poolMeta: 'CL50 - dynamic fee', apy: 146, apyMean30d: 168, underlyingTokens: pair }),
    base({ pool: 'aero100', project: 'aero-slipstream', symbol: 'WETH-USDC', poolMeta: 'CL100 - dynamic fee', apy: 60, apyMean30d: 110, underlyingTokens: pair }),
    // more APR, but too little money in it
    base({ pool: 'thin', project: 'pancakeswap-amm-v3', symbol: 'WETH-USDC', poolMeta: '0.01%', apy: 400, apyMean30d: 390, tvlUsd: 50_000, underlyingTokens: pair }),
    // the same tokens on another chain do not count
    base({ pool: 'arb', chain: 'Arbitrum', project: 'uniswap-v3', symbol: 'WETH-USDC', poolMeta: '0.05%', apy: 500, apyMean30d: 500, underlyingTokens: pair }),
    // an old Aerodrome pool: not for the bot
    base({ pool: 'old', project: 'aerodrome-slipstream', symbol: 'WETH-USDC', poolMeta: 'CL100', apy: 900, apyMean30d: 900, underlyingTokens: pair }),
  ]);
  const uni = { chainId: '8453', tokens: [USDC, WETH], dex: 'uniswap-v3' as const, fee: 3000 };
  assert.equal(findPool(pools, uni)?.id, 'uni', 'Reihenfolge und Groß-/Kleinschreibung der Adressen egal');
  const hint = betterPool(pools, uni);
  assert.equal(hint?.current.id, 'uni');
  assert.equal(hint?.better.id, 'aero50', 'der beste genug große Pool derselben Chain');
  assert.equal(comparableApy(hint!.better), 168);
  // from CL50 nothing is clearly better
  assert.equal(betterPool(pools, { chainId: '8453', tokens: pair, dex: 'aero', tickSpacing: 50 }), undefined);
  // CL100 (110 %): CL50 (168 %) is clearly better
  assert.equal(betterPool(pools, { chainId: '8453', tokens: pair, dex: 'aero', tickSpacing: 100 })?.better.id, 'aero50');
  // the finder does not know the pool: nothing to compare with
  assert.equal(betterPool(pools, { chainId: '8453', tokens: pair, dex: 'aero', tickSpacing: 200 }), undefined);
  // a quarter more is not enough when it is less than 5 points
  const small = finderPools([
    base({ pool: 'a', project: 'uniswap-v3', symbol: 'WETH-USDC', poolMeta: '0.05%', apy: 4, apyMean30d: 4, underlyingTokens: pair }),
    base({ pool: 'b', project: 'uniswap-v3', symbol: 'WETH-USDC', poolMeta: '0.3%', apy: 8, apyMean30d: 8, underlyingTokens: pair }),
  ]);
  assert.equal(betterPool(small, { chainId: '8453', tokens: pair, dex: 'uniswap-v3', fee: 500 }), undefined);
});
