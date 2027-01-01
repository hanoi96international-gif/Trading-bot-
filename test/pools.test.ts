import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dexInfo } from '../src/dexes.ts';
import { FINDER_RANGES, type GaugeAprs, bestRangeAprs, emptyAtPrice, hourApr, rangeApr, reclassify } from '../src/pools.ts';
import {
  type FinderPool,
  type SolanaPoolRef,
  type YieldPool,
  assetPair,
  betterPool,
  betterSolanaPool,
  betterPoolElsewhere,
  botDex,
  comparableApy,
  classify,
  dailyPer1000,
  dexName,
  findPool,
  findSolanaPool,
  finderPools,
  isSpike,
  meanDistorted,
  keepBest,
  pairName,
  poolKeyOf,
  poolTags,
  poolVenue,
  solanaPairName,
  rankPools,
  shownWindow,
  steadyApy,
  tokensOf,
  windowApy,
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
  assert.deepEqual(classify('cbBTC-USDC'), { categories: ['crypto'], kind: 'BTC/Stable' });
  assert.deepEqual(classify('cbBTC-WETH'), { categories: ['crypto'], kind: 'BTC/ETH' });
  assert.deepEqual(classify('WETH-wstETH'), { categories: ['crypto'], kind: 'ETH/ETH' });
  assert.deepEqual(classify('USDC-USDT'), { categories: ['stable'], kind: 'USD/USD' });
  assert.deepEqual(classify('EURC-USDC'), { categories: ['stable'], kind: 'EUR/USD' });
  assert.deepEqual(classify('DAI-USDC-USDT'), { categories: ['stable'], kind: 'USD/USD' });
  assert.deepEqual(classify('XRP-USDC'), { categories: ['crypto'], kind: 'XRP/Stable' });
  assert.deepEqual(classify('AERO-USDC'), { categories: ['crypto'], kind: 'Stable/Andere' }, 'auch andere Coins sind Krypto');
  assert.equal(classify('USDC'), undefined, 'ein einzelner Token ist kein Pool');
  assert.deepEqual(classify('WETH-AERO'), { categories: ['crypto'], kind: 'ETH/Andere' });
});

test('DEX names, fee tiers and tick spacings', () => {
  assert.equal(poolVenue({ dex: 'Uniswap V3', poolMeta: '0.30%' }), 'Uniswap V3 0,3\u00a0%');
  assert.equal(poolVenue({ dex: 'Aero', poolMeta: 'CL50 - dynamic fee' }), 'Aero CL50');
  assert.equal(dexName('aero-slipstream'), 'Aero');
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
    base({ pool: 'small', tvlUsd: 900 }),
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
  assert.deepEqual(uni.categories, ['crypto']);
  assert.equal(uni.bot, 'uniswap-v3');
  assert.equal(uni.url, 'https://defillama.com/yields/pool/uni');
});

test('pools the bot can manage: the new Aero, Uniswap V3/V4 and PancakeSwap V3 on chains of the app', () => {
  assert.equal(botDex({ project: 'aero-slipstream', chain: 'Base' }), 'aero');
  assert.equal(botDex({ project: 'aero-slipstream', chain: 'Robinhood Chain' }), 'aero');
  assert.equal(botDex({ project: 'aero-slipstream', chain: 'OP Mainnet' }), 'aero');
  assert.equal(botDex({ project: 'aerodrome-slipstream', chain: 'Base' }), undefined, 'alte Aerodrome-Verträge');
  assert.equal(botDex({ project: 'velodrome-v3', chain: 'OP Mainnet' }), undefined);
  assert.equal(botDex({ project: 'pancakeswap-amm-v3', chain: 'Base' }), 'pancake-v3');
  assert.equal(botDex({ project: 'pancakeswap-amm-v3', chain: 'Arbitrum' }), 'pancake-v3');
  assert.equal(botDex({ project: 'pancakeswap-amm-v3', chain: 'OP Mainnet' }), undefined, 'PancakeSwap V3 gibt es dort nicht');
  assert.equal(botDex({ project: 'pancakeswap-amm-v3', chain: 'BSC' }), 'pancake-v3', 'BNB Chain');
  assert.equal(botDex({ project: 'pancakeswap-amm-v3', chain: 'Polygon' }), undefined, 'kein PancakeSwap V3 auf Polygon');
  assert.equal(botDex({ project: 'aerodrome-v1', chain: 'Base' }), undefined);
  assert.equal(botDex({ project: 'uniswap-v3', chain: 'Base' }), 'uniswap-v3');
  assert.equal(botDex({ project: 'uniswap-v3', chain: 'Optimism' }), 'uniswap-v3');
  assert.equal(botDex({ project: 'uniswap-v3', chain: 'Polygon' }), 'uniswap-v3');
  assert.equal(botDex({ project: 'uniswap-v3', chain: 'Celo' }), undefined, 'Chain nicht in der App');
  assert.equal(botDex({ project: 'uniswap-v3', chain: 'Robinhood Chain' }), 'uniswap-v3', 'Uniswap V3 auf Robinhood Chain');
  assert.equal(botDex({ project: 'pancakeswap-amm-v3', chain: 'Robinhood Chain' }), 'pancake-v3', 'PancakeSwap dort ab 1.54.0 (eigener Quoter)');
  assert.equal(botDex({ project: 'uniswap-v4', chain: 'Base', poolMeta: '0.05%' }), 'uniswap-v4');
  assert.equal(botDex({ project: 'uniswap-v4', chain: 'Unichain', poolMeta: '0.30%' }), 'uniswap-v4');
  assert.equal(botDex({ project: 'uniswap-v4', chain: 'Ethereum', poolMeta: 'Dynamic fee (hook)' }), undefined, 'Pool mit Hook');
  assert.equal(botDex({ project: 'uniswap-v4', chain: 'Base', poolMeta: '0.30% (hook)' }), undefined, 'Pool mit Hook');
  assert.equal(botDex({ project: 'uniswap-v4', chain: 'Celo', poolMeta: '0.05%' }), undefined, 'Chain nicht in der App');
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

test('a 30-day mean far above the last days does not count: the APR of the last days is shown and named', () => {
  // Blackhole AUSD/USDC as DefiLlama listed it: 2.89 % now, a mean of 15,787 % from days the pool held next to nothing
  const [distorted, ended, fits, noWeek] = finderPools([
    base({ pool: 'ausd', apy: 2.89378, apyBase: 0, apyReward: 2.89378, apyBase7d: 0, apyMean30d: 15786.69552, count: 286 }),
    // rewards that ended: 5 % now and over the week, 80 % in the mean
    base({ pool: 'ended', apy: 5, apyBase: 5, apyReward: 0, apyBase7d: 5, apyMean30d: 80 }),
    // a mean up to twice the last days (plus 10 points) still counts
    base({ pool: 'fits', apy: 20, apyBase: 20, apyBase7d: 22, apyMean30d: 54 }),
    base({ pool: 'noweek', apy: 3, apyMean30d: 40 }),
  ]);
  assert.equal(meanDistorted(distorted!), true);
  assert.equal(steadyApy(distorted!), undefined);
  assert.equal(windowApy(distorted!, '30d'), 2.89378, 'die APR der letzten 7 Tage');
  assert.equal(shownWindow(distorted!, '30d'), '7d', 'die Karte nennt „APR 7 T“');
  assert.equal(comparableApy(distorted!), 2.89378);
  assert.ok(dailyPer1000(distorted!, '30d') < 0.1, 'nicht 411 $ am Tag');
  assert.equal(isSpike(distorted!), false);
  assert.equal(meanDistorted(ended!), true);
  assert.equal(windowApy(ended!, '30d'), 5);
  assert.equal(meanDistorted(fits!), false);
  assert.equal(windowApy(fits!, '30d'), 54);
  assert.equal(shownWindow(fits!, '30d'), '30d');
  assert.equal(meanDistorted(noWeek!), true);
  assert.equal(windowApy(noWeek!, '30d'), 3);
  assert.equal(shownWindow(noWeek!, '30d'), '24h', 'ohne 7-Tage-Wert die APR von heute');
  // sorted by the 30-day APR, the distorted mean no longer puts the pool first
  assert.deepEqual(
    rankPools([distorted!, ended!, fits!, noWeek!], { group: 'all', window: '30d' }).map((pool) => pool.id),
    ['fits', 'ended', 'noweek', 'ausd'],
  );
  assert.deepEqual(
    rankPools([distorted!, ended!, fits!, noWeek!], { group: 'all', sort: 'apy30' }).map((pool) => pool.id),
    ['fits', 'ended', 'noweek', 'ausd'],
  );
  // a young pool has no mean that counts, so none that is distorted
  const [young] = finderPools([base({ pool: 'young', count: 3, apy: 2, apyMean30d: 900 })]);
  assert.equal(meanDistorted(young!), false);
});

test('ranking per group, filter and search; the kept list covers every filter', async () => {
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
  assert.deepEqual(ids({ group: 'crypto', query: 'btc' }), ['c', 'a', 'b']);
  assert.deepEqual(ids({ group: 'crypto', query: 'btc', sort: 'apy30' }), ['c', 'b', 'a']);
  assert.deepEqual(ids({ group: 'crypto', query: 'btc', sort: 'tvl' }), ['b', 'a', 'c']);
  assert.deepEqual(ids({ group: 'crypto', query: 'btc', sort: 'fees' }), ['c', 'b', 'a']);
  assert.deepEqual(ids({ group: 'crypto', query: 'btc', sort: 'volume' }), ['b', 'c', 'a']);
  assert.deepEqual(ids({ group: 'crypto', query: 'btc', chain: 'Base' }), ['a', 'b']);
  assert.deepEqual(ids({ group: 'crypto', dex: 'Uniswap V3' }), ['c']);
  assert.deepEqual(ids({ group: 'crypto', query: 'btc', minTvlUsd: 100_000 }), ['a', 'b']);
  assert.deepEqual(ids({ group: 'all', botOnly: true }), ['f', 'c', 'a', 'b', 'e', 'd'], 'PancakeSwap V3 auf Base ist bot-fähig');
  assert.deepEqual(ids({ group: 'crypto' }), ['f', 'c', 'a', 'b']);
  assert.deepEqual(ids({ group: 'stable' }), ['e', 'd']);
  assert.deepEqual(ids({ group: 'stock' }), []);
  assert.deepEqual(ids({ group: 'all' }), ['f', 'c', 'a', 'b', 'e', 'd']);
  assert.deepEqual(ids({ group: 'all', query: 'eurc' }), ['e']);
  assert.deepEqual(ids({ group: 'all', query: ' usdc  pancake' }), ['e']);
  assert.deepEqual(ids({ group: 'all', query: 'arbitrum' }), ['c']);
  assert.deepEqual(ids({ group: 'all', query: 'btc/usdc' }), ['c', 'a']);
  assert.deepEqual((await keepBest(pools, 1)).map((pool) => pool.id).sort(), ['b', 'c', 'd', 'e', 'f']);
  // (the page has its turn in between)
  let turn = false;
  setImmediate(() => (turn = true));
  await keepBest(Array.from({ length: 3_000 }, (_, n) => ({ ...pools[n % pools.length]!, id: `p${n}` })), 1);
  assert.ok(turn);
});

test('better pool for the same two tokens: same chain, bot-capable, clearly more over 30 days', () => {
  const ZERO = '0x0000000000000000000000000000000000000000';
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
    base({ pool: 'arb', chain: 'Arbitrum', project: 'uniswap-v3', symbol: 'WETH-USDC', poolMeta: '0.05%', apy: 500, apyMean30d: 500, underlyingTokens: ['0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'] }),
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
  // on another chain: the same assets (WETH = ETH, USDC.e = USDC), much more APR, enough TVL
  assert.equal(assetPair(pools.find((pool) => pool.id === 'arb')!), 'ETH/USDC');
  assert.equal(betterPoolElsewhere(pools, uni)?.better.id, 'arb');
  assert.equal(betterPoolElsewhere(pools, uni, 1e12), undefined, 'zu wenig TVL');
  const bridged = finderPools([
    base({ pool: 'uni', project: 'uniswap-v3', symbol: 'WETH-USDC', poolMeta: '0.3%', apy: 48, apyMean30d: 103, underlyingTokens: pair }),
    base({ pool: 'poly', chain: 'Polygon', project: 'uniswap-v3', symbol: 'WETH-USDC.E', poolMeta: '0.05%', apy: 130, apyMean30d: 160, underlyingTokens: ['0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619', '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174'] }),
    // a "USDC" that only bears the name: more APR than any, and never a place to move to
    base({ pool: 'fake', chain: 'Polygon', project: 'uniswap-v3', symbol: 'WETH-USDC', poolMeta: '0.05%', apy: 2_000, apyMean30d: 2_000, underlyingTokens: ['0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619', '0x5555555555555555555555555555555555555555'] }),
    base({ pool: 'avax', chain: 'Avalanche', project: 'uniswap-v3', symbol: 'WETH.E-USDT', poolMeta: '0.05%', apy: 900, apyMean30d: 900, underlyingTokens: pair }),
  ]);
  assert.equal(betterPoolElsewhere(bridged, uni)?.better.id, 'poly', 'USDC.e zählt als USDC, USDT nicht');
  // Uniswap V4 with native ETH (address 0 at DefiLlama) is the same pair as WETH/USDC; a hook pool is not for the bot
  const withV4 = pools;
  const v4 = finderPools([
    base({ pool: 'v4', project: 'uniswap-v4', symbol: 'ETH-USDC', poolMeta: '0.05%', apy: 200, apyMean30d: 220, underlyingTokens: [ZERO, USDC.toLowerCase()] }),
    base({ pool: 'hook', project: 'uniswap-v4', symbol: 'ETH-USDC', poolMeta: 'Dynamic fee (hook)', apy: 900, apyMean30d: 900, underlyingTokens: [ZERO, USDC.toLowerCase()] }),
  ]);
  assert.equal(betterPool([...withV4, ...v4], uni)?.better.id, 'v4', 'natives ETH zählt als WETH');
  assert.equal(findPool(v4, { chainId: '8453', tokens: [WETH, USDC], dex: 'uniswap-v4', fee: 500 })?.id, 'v4', 'V4-Position (als WETH gebucht) findet ihren Pool');
  // a quarter more is not enough when it is less than 5 points
  const small = finderPools([
    base({ pool: 'a', project: 'uniswap-v3', symbol: 'WETH-USDC', poolMeta: '0.05%', apy: 4, apyMean30d: 4, underlyingTokens: pair }),
    base({ pool: 'b', project: 'uniswap-v3', symbol: 'WETH-USDC', poolMeta: '0.3%', apy: 8, apyMean30d: 8, underlyingTokens: pair }),
  ]);
  assert.equal(betterPool(small, { chainId: '8453', tokens: pair, dex: 'uniswap-v3', fee: 500 }), undefined);
});

test('quick selections like on KyberSwap: highlighted, high APR, solid, steady, farming', () => {
  const [big, high, young, steady, fees] = finderPools([
    base({ pool: 'big', tvlUsd: 5_000_000, apy: 25, apyMean30d: 22, volumeUsd1d: 2_000_000, sigma: 0.4 }),
    base({ pool: 'high', tvlUsd: 80_000, apy: 120, apyMean30d: 30 }),
    base({ pool: 'young', tvlUsd: 3_000_000, apy: 25, apyMean30d: 25, count: 3, volumeUsd1d: 1e6 }),
    base({ pool: 'steady', symbol: 'USDC-USDT', tvlUsd: 2_000_000, apy: 6, apyBase: 6, apyReward: 0, apyMean30d: 6, sigma: 0.05 }),
    base({ pool: 'fees', project: 'uniswap-v3', tvlUsd: 400_000, apy: 9, apyBase: 9, apyReward: 0, apyMean30d: 9, sigma: 0.3 }),
  ]);
  assert.deepEqual(poolTags(big!), ['highlight', 'solid', 'farming']);
  assert.deepEqual(poolTags(high!), ['high', 'farming']);
  assert.ok(!poolTags(young!).includes('highlight') && !poolTags(young!).includes('solid'), 'too little history');
  assert.deepEqual(poolTags(steady!), ['steady']);
  assert.deepEqual(poolTags(fees!), [], 'too little TVL for "solid", no rewards');
  const all = [big!, high!, young!, steady!, fees!];
  assert.deepEqual(rankPools(all, { group: 'all', tag: 'farming' }).map((pool) => pool.id), ['high', 'big', 'young']);
  assert.deepEqual(rankPools(all, { group: 'all', tag: 'favorites', favorites: new Set(['fees', 'steady']) }).map((pool) => pool.id), ['fees', 'steady']);
  assert.deepEqual(rankPools(all, { group: 'all', tag: 'favorites' }), []);
  // "Empfohlen": a steady APR with much money before a short spike in a small pool
  assert.equal(rankPools(all, { group: 'all', sort: 'score' })[0]!.id, 'big');
});

test('APR over 24 h, 7 days or 30 days; earnings of 1,000 $ a day', () => {
  const [pool] = finderPools([base({ apy: 40, apyBase: 10, apyReward: 30, apyBase7d: 6, apyMean30d: 33 })]);
  assert.equal(windowApy(pool!, '24h'), 40);
  assert.equal(windowApy(pool!, '7d'), 36);
  assert.equal(windowApy(pool!, '30d'), 33);
  // 1,000 $ join the 1,000,000 $ of the pool
  assert.ok(Math.abs(dailyPer1000(pool!, '24h') - (400 / 365) * (1_000_000 / 1_001_000)) < 1e-9);
  const [noWeek] = finderPools([base({ apy: 40 })]);
  assert.equal(windowApy(noWeek!, '7d'), 40, 'without 7-day data: the APR now');
  assert.equal(shownWindow(noWeek!, '7d'), '24h');
  assert.equal(shownWindow(noWeek!, '30d'), '24h');
  assert.equal(shownWindow(pool!, '7d'), '7d');
  assert.equal(shownWindow(pool!, '30d'), '30d');
  assert.equal(shownWindow(pool!, undefined), '24h');
});

test('search by token address, SushiSwap V3 for the bot, chain ids for logos everywhere', () => {
  const usdc = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
  const pools = finderPools([
    base({ pool: 'a', underlyingTokens: ['0x4200000000000000000000000000000000000006', usdc] }),
    base({ pool: 'b', symbol: 'WETH-DAI', underlyingTokens: ['0x4200000000000000000000000000000000000006', '0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb'] }),
    base({ pool: 'c', chain: 'Sonic', project: 'shadow-exchange-clmm', symbol: 'WS-USDC', underlyingTokens: ['0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38', '0x29219dd400f2Bf60E5a23d13Be72B486D4038894'] }),
    base({ pool: 'd', project: 'sushiswap-v3', poolMeta: '0.05%' }),
  ]);
  assert.deepEqual(rankPools(pools, { group: 'all', query: usdc.slice(0, 10) }).map((pool) => pool.id), ['a']);
  assert.deepEqual(rankPools(pools, { group: 'all', query: usdc.toLowerCase() }).map((pool) => pool.id), ['a']);
  assert.equal(pools.find((pool) => pool.id === 'c')!.networkId, '146');
  assert.equal(pools.find((pool) => pool.id === 'c')!.chainId, undefined, 'Sonic is no chain of the app');
  assert.equal(pools.find((pool) => pool.id === 'd')!.bot, 'sushi-v3');
  assert.equal(botDex({ project: 'sushiswap-v3', chain: 'BSC' }), 'sushi-v3');
  assert.equal(botDex({ project: 'sushiswap-v3', chain: 'Avalanche' }), undefined, 'SushiSwap V3 dort nicht geprüft');
});

test('the pools of a token that earn (tab ETF): only pools of the bot, enough TVL, the best APR first', async () => {
  const { earningPools, ETF_POOL_MIN_TVL } = await import('../src/pools.ts');
  const pool = (id: string, overrides: Record<string, unknown>) =>
    ({
      id,
      chain: 'Robinhood Chain',
      chainId: '4663',
      project: 'uniswap-v3',
      dex: 'Uniswap V3',
      pair: 'SPY/USDG',
      categories: ['etf'],
      kind: 'ETF/USD',
      tvlUsd: 500_000,
      apy: 10,
      bot: 'uniswap-v3',
      url: '',
      ...overrides,
    }) as unknown as Parameters<typeof earningPools>[0][number];
  const found = earningPools([
    pool('small', { tvlUsd: ETF_POOL_MIN_TVL - 1, apy: 90 }),
    pool('notbot', { bot: undefined, apy: 80 }),
    // much trading over little money: listed, the views mark it
    pool('gamble', { apy: 500 }),
    pool('weth', { pair: 'WETH/SPY', apy: 40 }),
    pool('aero', { project: 'aero-slipstream', dex: 'Aero', bot: 'aero', apy: 83 }),
    pool('none', { apy: 0 }),
    // a token that keeps a part of every transfer: up to 3 % on Raydium and Orca, not on Meteora
    pool('taking', { bot: undefined, solana: 'raydium', apy: 30, transferFee: { symbol: 'QUANTUM', bps: 50 } }),
    pool('taking-much', { bot: undefined, solana: 'orca', apy: 70, transferFee: { symbol: 'SEAS', bps: 1_000 } }),
    pool('taking-meteora', { bot: undefined, solana: 'meteora', apy: 70, transferFee: { symbol: 'OPENAI', bps: 100 } }),
  ]);
  assert.deepEqual(found.map((entry) => entry.pool.id), ['gamble', 'aero', 'weth', 'taking']);
  assert.equal(found[1]!.stable, true);
  assert.equal(found[2]!.stable, false);
  assert.equal(found[1]!.apr, 83);
});

test('Solana in the finder: Orca whirlpools and Raydium concentrated pools, funds by their mint', () => {
  const SOL = 'So11111111111111111111111111111111111111112';
  const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const SPYX = 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';
  const solana = (overrides: Partial<YieldPool>): YieldPool =>
    base({ chain: 'Solana', project: 'orca-dex', symbol: 'SOL-USDC', underlyingTokens: [SOL, USDC], apyReward: 0, ...overrides });
  const [orca, raydium, spy, meteora] = finderPools([
    solana({ pool: 'orca' }),
    solana({ pool: 'raydium', project: 'raydium-amm', poolMeta: 'Concentrated - 0.05%' }),
    solana({ pool: 'spy', symbol: 'SPYx-USDC', underlyingTokens: [SPYX, USDC] }),
    solana({ pool: 'meteora', project: 'meteora-dlmm', poolMeta: '0.1% - binStep 10' }),
    // the constant-product AMM of Raydium and EVM-style addresses are not for the app
    solana({ pool: 'standard', project: 'raydium-amm', poolMeta: 'Standard - 0.25%' }),
    solana({ pool: 'bad', underlyingTokens: ['0x0000000000000000000000000000000000000001', USDC] }),
  ]);
  assert.equal(meteora?.solana, 'meteora');
  assert.equal(orca?.solana, 'orca');
  // DefiLlama counts Orca's whole fee, but at Meteora what the positions get already
  assert.ok(Math.abs(orca!.apyBase! / meteora!.apyBase! - 0.87) < 1e-9, `${orca!.apyBase} ${meteora!.apyBase}`);
  assert.equal(meteora!.apyBase, base({}).apyBase);
  assert.equal(orca?.chain, 'Solana');
  assert.equal(orca?.chainId, undefined);
  assert.equal(orca?.bot, undefined);
  assert.deepEqual(orca?.tokens, [SOL, USDC]);
  assert.equal(orca?.dex, 'Orca');
  assert.equal(raydium?.solana, 'raydium');
  assert.equal(raydium?.fee, 500);
  assert.ok(spy?.categories.includes('etf'));
  assert.equal(spy?.kind, 'ETF/Stable');
  assert.equal(finderPools([solana({ pool: 'x', project: 'raydium-amm', poolMeta: 'Standard - 0.25%' })]).length, 0);
  // "Nur Bot-fähige" keeps them: the app can open a position there
  assert.equal(rankPools([orca!], { group: 'all', botOnly: true }).length, 1);
});

test('a better pool on Solana: the same pair on another DEX, only against a pool that is surely the position\'s', () => {
  const SOL = 'So11111111111111111111111111111111111111112';
  const CBBTC = 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij';
  const pool = (id: string, project: string, poolMeta: string | null, apy: number, tvlUsd: number): YieldPool =>
    base({ pool: id, chain: 'Solana', project, symbol: 'SOL-CBBTC', underlyingTokens: [SOL, CBBTC], poolMeta, apyBase: apy, apyReward: 0, apy, apyMean30d: apy, apyBase7d: apy, tvlUsd } as Partial<YieldPool>);
  const orca = pool('orca', 'orca-dex', null, 49, 3_400_000);
  const step2 = pool('m2', 'meteora-dlmm', '0.03% - binStep 2', 176, 300_000);
  const tiny = pool('m9', 'meteora-dlmm', '0.1% - binStep 9', 900, 20_000);
  const raydium = pool('ray', 'raydium-amm', 'Concentrated - 0.05%', 60, 900_000);
  const pools = finderPools([orca, step2, tiny, raydium]);
  const mints = [CBBTC, SOL] as const;
  // Orca's only pool of the pair is the position's, whatever its fee; the tiny pool does not count
  const found = betterSolanaPool(pools, { dex: 'orca', mints, feeRate: 400 });
  assert.deepEqual([found?.current.id, found?.better.id], ['orca', 'm2']);
  // Raydium by its fee, Meteora by its bin step; nothing is better than the best
  assert.equal(betterSolanaPool(pools, { dex: 'raydium', mints, feeRate: 500 })?.better.id, 'm2');
  assert.equal(betterSolanaPool(pools, { dex: 'raydium', mints, feeRate: 2500 }), undefined);
  assert.equal(betterSolanaPool(pools, { dex: 'meteora', mints, binStep: 2 }), undefined);
  // a second pool on Orca: which one is the position's is not known
  const two = finderPools([orca, pool('orca2', 'orca-dex', null, 10, 500_000), step2]);
  assert.equal(betterSolanaPool(two, { dex: 'orca', mints, feeRate: 400 }), undefined);
  // another pair does not count
  assert.equal(betterSolanaPool(pools, { dex: 'orca', mints: [SOL, SOL] }), undefined);
  // bins of 0.02 % end at ±0.7 %: a wide position takes the next best pool that holds its range, or none
  assert.equal(betterSolanaPool(pools, { dex: 'orca', mints, feeRate: 400, rangePercent: 0.7 })?.better.id, 'm2');
  assert.equal(betterSolanaPool(pools, { dex: 'orca', mints, feeRate: 400, rangePercent: 3 }), undefined);
  const wide = finderPools([orca, step2, pool('m20', 'meteora-dlmm', '0.2% - binStep 20', 95, 500_000)]);
  assert.equal(betterSolanaPool(wide, { dex: 'orca', mints, feeRate: 400, rangePercent: 3 })?.better.id, 'm20');
});

test('the position\'s own pool on Solana: by its address, else only where fee or bin step leave no doubt', () => {
  const mints = ['So11111111111111111111111111111111111111112', 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij'] as const;
  const at = (id: string, solana: FinderPool['solana'], more: Partial<FinderPool> = {}) => ({ id, solana, tokens: [...mints], tvlUsd: 1, ...more }) as FinderPool;
  const of = (pools: FinderPool[], ref: Omit<SolanaPoolRef, 'mints'>) => findSolanaPool(pools, { mints, ...ref })?.id;
  // the directory names the addresses: that one is it, whatever else fits
  const pools = [at('a', 'orca', { address: 'A', fee: 400 }), at('b', 'orca', { address: 'B', fee: 400 }), at('c', 'orca', { fee: 400 })];
  assert.equal(of(pools, { dex: 'orca', address: 'B', feeRate: 400 }), 'b');
  // the position's own is missing: one with another address is another pool, one without may be it
  assert.equal(of(pools, { dex: 'orca', address: 'X', feeRate: 400 }), 'c');
  assert.equal(of(pools.slice(0, 1), { dex: 'orca', address: 'X', feeRate: 400 }), undefined);
  // two that fit are none
  assert.equal(of(pools, { dex: 'orca', feeRate: 400 }), undefined);
  assert.equal(of([at('a', 'raydium', { fee: 500 }), at('b', 'raydium', { fee: 2_500 })], { dex: 'raydium', feeRate: 2_500 }), 'b');
  // Meteora by the bin step alone: neither another one nor one that says none is taken for it
  const meteora = (step?: number) => at(`m${step ?? ''}`, 'meteora', { poolMeta: step ? `0.1% - binStep ${step}` : undefined });
  assert.equal(of([meteora(4), meteora(10)], { dex: 'meteora', binStep: 10 }), 'm10');
  assert.equal(of([meteora(4)], { dex: 'meteora', binStep: 10 }), undefined);
  assert.equal(of([meteora()], { dex: 'meteora', binStep: 10 }), undefined);
  assert.equal(of([meteora(10)], { dex: 'meteora' }), undefined);
});

test('the name of a pair: two names, one slash, whatever the tokens call themselves', () => {
  assert.equal(pairName(['WETH', 'USDC']), 'WETH/USDC');
  // (a token named "A/B" would look like a pair of its own, a line of advertising like a text of the app)
  assert.equal(pairName(['A/B', 'USDC']), 'A-B/USDC');
  assert.equal(pairName(['claim your reward at example.com now', 'USDC']).length <= 'claim your reward at exa…/USDC'.length, true);
  assert.equal(pairName(['X\n<b>Y</b>', 'USDC']).includes('\n'), false);
});

test('HyperEVM: DefiLlama\'s "Hyperliquid L1" shows by the app\'s name, the search finds it as Hyperliquid', () => {
  const whype = '0x5555555555555555555555555555555555555555';
  const usdc = '0xb88339CB7199b77E23DB6E890353E22632Ba630f';
  const pools = finderPools([
    base({ pool: 'h', chain: 'Hyperliquid L1', project: 'project-x', symbol: 'WHYPE-USDC', poolMeta: '0.05%', underlyingTokens: [whype, usdc] }),
    base({ pool: 'x', chain: 'Xlayer', project: 'uniswap-v3', symbol: 'WOKB-USDC', poolMeta: '0.3%', underlyingTokens: ['0xe538905cf8410324e03a5a23c1c177a474d59b2b', '0x74b7f16337b8972027f6196a17a631ac6de26d22'] }),
  ]);
  const hype = pools.find((pool) => pool.id === 'h')!;
  assert.equal(hype.chain, 'HyperEVM');
  assert.equal(hype.chainId, '999');
  assert.equal(hype.networkId, '999');
  assert.equal(hype.bot, 'project-x');
  assert.equal(pools.find((pool) => pool.id === 'x')!.chain, 'X Layer');
  assert.deepEqual(rankPools(pools, { group: 'all', query: 'hyperliquid' }).map((pool) => pool.id), ['h']);
  assert.deepEqual(rankPools(pools, { group: 'all', chain: 'HyperEVM' }).map((pool) => pool.id), ['h']);
  assert.deepEqual(rankPools(pools, { group: 'all', query: 'okx' }).map((pool) => pool.id), ['x']);
});

test('tokenized stocks by their address: group "Aktien"', () => {
  const NVDA = '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec';
  const USDG = '0x5fc5360d0400a0fd4f2af552add042d716f1d168';
  assert.deepEqual(classify('NVDA-USDG', '4663', [NVDA, USDG]), { categories: ['stock'], kind: 'Aktie/Stable' });
  // (nor does a dollar's name make a dollar, on a chain whose tokens the app has a list of)
  for (const symbol of ['USDG', 'CASH', 'USDM']) assert.deepEqual(classify(`NVDA-${symbol}`, '4663', [NVDA, '0x0000000000000000000000000000000000000001']), { categories: ['crypto', 'stock'], kind: 'Aktie/Andere' });
  assert.deepEqual(classify('NVDA-WETH', '4663', [NVDA, '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73']), { categories: ['crypto', 'stock'], kind: 'ETH/Aktie' });
  // (nor is a "WETH" at any other address ether)
  assert.deepEqual(classify('NVDA-WETH', '4663', [NVDA, '0x0000000000000000000000000000000000000001']), { categories: ['crypto', 'stock'], kind: 'Aktie/Andere' });
  // the name alone is no stock (fakes)
  assert.deepEqual(classify('NVDA-USDG', '4663', ['0x0000000000000000000000000000000000000002', USDG]), { categories: ['crypto'], kind: 'Stable/Andere' });
});

test('APR der letzten Stunde: ihr Handel mit der Gebühr und Liquidität von jetzt, sonst nichts', () => {
  // SPCX/USDG on the Robinhood Chain (24.12.2026): the day's mean 0.0435 %, now 0.0281 %, and 2.2 times the liquidity
  const gauge: GaugeAprs = { feesUsdYear: 515_628, ranges: [{ percent: 3.5, stakedUsd: 1, activeUsd: 400_000 }], stakedShare: 0.998, reward: 'AERO', usual: true, momentShare: 2.2, feeKept: 0.000281 };
  const day = rangeApr(gauge, 3.5, 1, false)!;
  const hour = hourApr(gauge, 3.5, 1, 104_780)!;
  assert.ok(Math.abs(day - 128.9) < 0.1, String(day));
  assert.ok(Math.abs(hour - 29.3) < 0.1, String(hour));
  assert.ok(Math.abs(hourApr(gauge, 7, 1, 104_780)! - hour / 2) < 0.01, 'doppelt so breit: halb so viel');
  assert.equal(hourApr(gauge, 3.5, 1, 0), 0, 'niemand hat gehandelt');
  assert.equal(hourApr(gauge, 3.5, 1, undefined), undefined, 'nicht bekannt ist nicht null');
  assert.equal(hourApr({ ...gauge, feeKept: undefined }, 3.5, 1, 100), undefined);
  assert.equal(hourApr({ ...gauge, feeKept: undefined }, 3.5, 1, 100, 0.0005)! > 0, true, 'die Gebühr aus einer anderen Quelle');
  assert.equal(hourApr(gauge, 3.5, 1, 100, 0.5), undefined, 'so viel behält kein Pool');
});

test('the APR by range on a closed card: the better way of holding a position, one number per width', () => {
  const ranges = [
    { percent: 0.5, stakedUsd: 100_000, activeUsd: 200_000 },
    { percent: 1.5, stakedUsd: 300_000, activeUsd: 600_000 },
    { percent: 10, stakedUsd: 2_000_000, activeUsd: 4_000_000 },
  ];
  const aero: GaugeAprs = { rewardsUsdYear: 300_000, feesUsdYear: 60_000, ranges, stakedShare: 0.5, reward: 'AERO' };
  // Aero's gauge: staked the rewards or unstaked the fees, never both
  const staked = bestRangeAprs(aero, 1_000)!;
  assert.equal(staked.way, 'staked');
  assert.deepEqual(staked.aprs.map(({ percent }) => percent), [0.5, 1.5, 10]);
  assert.deepEqual(staked.aprs.map(({ percent, apr }) => apr === rangeApr(aero, percent, 1_000, true)), [true, true, true]);
  const fees = bestRangeAprs({ ...aero, rewardsUsdYear: 100 }, 1_000)!;
  assert.equal(fees.way, 'fees');
  assert.equal(fees.aprs[1]!.apr, rangeApr(aero, 1.5, 1_000, false));
  // a farm that leaves the fees (PancakeSwap): both together
  const farm: GaugeAprs = { ...aero, farm: 'masterchef', reward: 'CAKE' };
  const both = bestRangeAprs(farm, 1_000)!;
  assert.equal(both.way, 'both');
  assert.equal(both.aprs[0]!.apr, rangeApr(farm, 0.5, 1_000, true)! + rangeApr(farm, 0.5, 1_000, false)!);
  // only fees known (Uniswap), only rewards, and nothing at all
  assert.equal(bestRangeAprs({ feesUsdYear: 60_000, ranges, stakedShare: 0, reward: '', plain: 'position' }, 1_000)?.way, 'fees');
  assert.equal(bestRangeAprs({ rewardsUsdYear: 60_000, ranges, stakedShare: 1, reward: 'BLACK', farm: 'algebra' }, 1_000)?.way, 'staked');
  assert.equal(bestRangeAprs({ ranges, stakedShare: 0, reward: '' }, 1_000), undefined);
});

test('SOL has one name in the pools of Solana', () => {
  assert.equal(solanaPairName(['WSOL', 'USDC']), 'SOL/USDC');
  assert.equal(solanaPairName(['SOL', 'ZEC']), 'SOL/ZEC');
  assert.equal(solanaPairName(['stWSOL', 'WSOL']), 'stWSOL/SOL');
});

test('one name for each DEX and each chain, whatever the source calls it: the choices of the finder list nothing twice', () => {
  // the names on the cards are those of the app, also for pools saved under an older name
  const saved = (project: string, chain: string, dex: string) =>
    reclassify({ id: project, project, chain, dex, pair: 'WETH/USDC', categories: [], kind: '', tvlUsd: 1, apy: 1, url: '' });
  assert.deepEqual(
    [saved('aero-slipstream', 'Base', 'Aero Slipstream'), saved('sushiswap-v3', 'BSC', 'Sushiswap V3'), saved('pancakeswap-amm-v3', 'BSC', 'PancakeSwap V3')].map(({ dex, chain }) => `${dex} · ${chain}`),
    ['Aero · Base', 'SushiSwap V3 · BNB Chain', 'PancakeSwap V3 · BNB Chain'],
  );
  assert.equal(dexName('thena-integral'), dexInfo('thena-integral').name);
  assert.equal(dexName('blackhole-clmm'), dexInfo('blackhole-clmm').name);
});

test('nobody at the price: no APR of the fees, whatever was traded in the last day', () => {
  const nobody = FINDER_RANGES.map((percent) => ({ percent, stakedUsd: 0, activeUsd: 0 }));
  const empty: GaugeAprs = { feesUsdYear: 258_000, ranges: nobody, stakedShare: 1, reward: '', plain: 'position' };
  assert.equal(rangeApr(empty, 3.5, 1_000, false), undefined, 'sonst stünden 25.800 % da');
  assert.equal(hourApr({ ...empty, feeKept: 0.003 }, 3.5, 1_000, 5_000), undefined);
  assert.deepEqual([bestRangeAprs(empty, 1_000), emptyAtPrice(empty)], [undefined, true]);
  // rewards flow all the same, and the one who comes gets them all
  const paid = bestRangeAprs({ ...empty, rewardsUsdYear: 500, reward: 'Merkl' }, 1_000)!;
  assert.deepEqual([paid.way, paid.aprs[0]!.apr], ['staked', 50]);
  // the pool's books of the last day say what a position got, also where the price just left the liquidity
  const booked: GaugeAprs = { ...empty, ranges: nobody.map((range) => ({ ...range, bookedApr: 40 / range.percent })) };
  assert.ok(rangeApr(booked, 3.5, 1_000, false)! > 0 && !emptyAtPrice(booked));
  assert.equal(emptyAtPrice({ ranges: nobody, stakedShare: 1, reward: 'FABLES', farm: 'fables', flatApr: 30 }), false);
});
