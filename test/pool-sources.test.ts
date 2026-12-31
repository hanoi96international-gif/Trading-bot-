import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ZeroAddress, getAddress } from 'ethers';
import { isWalletOrigin } from '../src/app/browser-wallet.ts';
import { DEXES } from '../src/dexes.ts';
import {
  DEXSCREENER_CHAINS,
  GECKO_PAGES,
  dexPoolUrl,
  dexscreenerPoolUrls,
  farmScreenerPools,
  feeInName,
  geckoPageUrls,
  geckoV4Entry,
  hasTwins,
  lpShare,
  kyberListUrls,
  mergePools,
  merklUrl,
  parseGeckoPage,
  parseGeckoPools,
  parseKyberPools,
  parseKyberV4Key,
  parseMerklPools,
  parseDexscreenerPools,
} from '../src/pool-sources.ts';
import { type FinderPool, type YieldPool, dailyPer1000, findPool, depositable, feesPerDay, finderPools, isGamble, poolTags, rankPools } from '../src/pools.ts';

const ZERO = '0x0000000000000000000000000000000000000000';
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

test('KyberSwap Earn: pools of the bot DEXes on app chains, native ETH as address 0, rewards apart from the fees', () => {
  const pools = parseKyberPools(fixture('kyber-earn-pools.json'));
  // not: PancakeSwap Infinity (no bot DEX), a pool on Monad (no app chain), an absurd APR (630,166 %, the fees of a
  // day say the same)
  assert.deepEqual(
    pools.map((pool) => `${pool.bot}@${pool.chain}`),
    ['uniswap-v3@Base', 'uniswap-v4@Robinhood Chain', 'pancake-v3@BNB Chain', 'uniswap-v4@BNB Chain', 'uniswap-v3@Ethereum'],
  );
  const [base, v4, pancake, trap, ethereum] = pools;
  assert.equal(base!.id, '8453:0xf79478d5a6bae4546f7e489e80b2fc690b558944', 'the same id whichever source names it');
  assert.equal(base!.address, '0xf79478d5a6bae4546f7e489e80b2fc690b558944');
  assert.equal(base!.pair, 'WETH/BASECAT');
  assert.equal(base!.fee, 10_000);
  assert.equal(base!.feesUsd1d, 2503.412524166667);
  assert.deepEqual(base!.sources, ['kyberswap']);
  assert.ok(isGamble(base!) && poolTags(base!).includes('gamble'));
  assert.deepEqual(v4!.tokens, [ZERO, '0x972b4d288f0ab603fa3c952ffb22b03712cfcd62'], 'natives ETH bleibt Adresse 0 (V4)');
  // KyberSwap's APR of the young V4 pool (1,410 %) is six times what its fees pay: 80 $ of a day on 12,810 $
  assert.ok(Math.abs(v4!.apy - (80.00876891 * 365 * 100) / 12810) < 1e-9, 'Gebühren eines Tages × 365 / TVL');
  assert.equal(v4!.apyBase, v4!.apy);
  // the week: 1 % of the 8,000 $ volume of the 7 days, a seventh of it a day
  assert.ok(Math.abs(v4!.apyBase7d! - ((0.01 * 8000.87689105) / 7) * 365 * 100 / 12810) < 1e-6);
  assert.equal(isGamble(v4!), false);
  // where KyberSwap's APR fits the fees, it stays (also its 7 days)
  assert.equal(base!.apy, 5191.122438614838);
  assert.equal(base!.apyBase7d, 359.29904693958355);
  assert.equal(pancake!.project, 'pancakeswap-amm-v3');
  assert.equal(pancake!.dex, 'PancakeSwap V3');
  // a fee of 93 %: listed by KyberSwap, but no pool for the bot
  assert.equal(trap!.fee, 930_070);
  assert.equal(depositable(trap!), false);
  assert.ok(depositable(base!) && depositable(v4!) && depositable(pancake!));
  // KyberSwap's APR holds the rewards of a campaign: fees and rewards apart
  assert.ok(Math.abs(ethereum!.apy - 6.079955454291203) < 1e-9);
  assert.equal(ethereum!.apyBase, 0.234814);
  assert.ok(Math.abs(ethereum!.apyReward! - 5.845141454291203) < 1e-9);
  assert.ok(poolTags(ethereum!).includes('farming'));
  // the coin of the chain against itself: KyberSwap does not know the second token (31.12.2026: ETH/NOICE as "ETH/ETH")
  const answer = fixture('kyber-earn-pools.json') as { data: { pools: any[] } };
  const native = pools.find((pool) => pool.project === 'uniswap-v4')!;
  const twins = structuredClone(answer);
  for (const pool of twins.data.pools) if (pool.address?.toLowerCase() === native.address) pool.tokens[1] = pool.tokens[0];
  assert.deepEqual(pools.filter(({ address }) => !parseKyberPools(twins).some((left) => left.address === address)).map(({ address }) => address), [native.address]);
  assert.throws(() => parseKyberPools({ code: 4000, message: 'error' }), /unerwartete Antwort/);
});

test('KyberSwap Earn: the lists read and the key of a V4 pool from its details', () => {
  const all = kyberListUrls();
  assert.equal(all.length, 8);
  // the first Aerodrome has a list of its own: among the others its pools would be left out, and push some of them out
  const [urls, apart] = [all.slice(0, 7), new URL(all[7]!).searchParams];
  assert.deepEqual([apart.get('protocol'), apart.get('chainIds'), apart.get('sortBy'), apart.get('limit'), apart.get('page')], ['aerodromecl,aerodromecl2,aerodromecl3', '8453', 'earn_fee', '100', '1']);
  for (const url of urls) {
    const query = new URL(url).searchParams;
    assert.equal(new URL(url).host, 'earn-service.kyberswap.com');
    assert.equal(query.get('limit'), '100');
    assert.match(query.get('protocol')!, /uniswapv3,uniswap-v4,pancake-v3,sushiswap-v3/);
    assert.match(query.get('chainIds')!, /\b8453\b/);
    assert.doesNotMatch(query.get('protocol')!, /aerodrome/);
  }
  assert.deepEqual(
    urls.map((url) => `${new URL(url).searchParams.get('sortBy') || new URL(url).searchParams.get('tag')}#${new URL(url).searchParams.get('page')}`),
    ['apr#1', 'apr#2', 'apr#3', 'earn_fee#1', 'volume#1', 'low_volatility#1', 'farming_pool#1'],
  );
  const extra = JSON.stringify({ fee: 500, tS: 10, hooks: ZERO, '0x0': [false, false] });
  assert.deepEqual(parseKyberV4Key({ data: { staticExtra: extra } }), { fee: 500, tickSpacing: 10, hooks: ZERO });
  assert.equal(parseKyberV4Key({ data: { staticExtra: '{"fee":500}' } }), undefined);
  assert.equal(parseKyberV4Key({ data: {} }), undefined);
});

test('Merkl: running campaigns as reward APR, fee from the name, too small pools and other chains left out', () => {
  assert.match(merklUrl(), /^https:\/\/api\.merkl\.xyz\/v4\/opportunities\?status=LIVE&action=POOL/);
  assert.equal(feeInName('Provide liquidity to UniswapV4 BOLD-USDC 0.05%'), 500);
  assert.equal(feeInName('SushiSwap SPC-USDC 0,3 %'), 3000);
  assert.equal(feeInName('no fee'), undefined);
  const pools = parseMerklPools(fixture('merkl-opportunities.json'));
  // not: ETH/BWLK (98 $ TVL), the copy on Monad
  assert.deepEqual(pools.map((pool) => pool.pair), ['BOLD/USDC', 'SPC/USDC', 'PAXG/USDC', 'ETH/AUTO']);
  const [bold, spc, paxg, auto] = pools;
  assert.equal(bold!.bot, 'uniswap-v4');
  assert.equal(bold!.fee, 500);
  assert.equal(bold!.address, '0x5d0ed52610c76d7bf729130ce7ddc0488b2f4bd0a0db1f12adbe6a32deaff893');
  assert.equal(bold!.apyReward, bold!.apy);
  assert.equal(bold!.merkl?.endsAt, 1797465600 * 1000);
  assert.equal(spc!.bot, 'sushi-v3');
  assert.equal(spc!.fee, 3000);
  assert.equal(paxg!.bot, 'pancake-v3');
  assert.equal(paxg!.chain, 'Base');
  assert.equal(auto!.tokens![0], ZERO, 'natives ETH');
  assert.match(bold!.url, /^https:\/\/app\.merkl\.xyz\/opportunities\//);
});

test('Merkl: HyperSwap on HyperEVM with its reward token; campaigns that need a subscription are left out', () => {
  // a real answer of 22.12.2026: HyperSwap WHYPE/USDC 0.3 % and a Uniswap V4 pool "(Subscribed)" on Polygon
  const pools = parseMerklPools(fixture('merkl-opportunities-2.json'));
  assert.equal(pools.length, 1);
  const [pool] = pools;
  assert.equal(pool!.bot, 'hyperswap-v3');
  assert.equal(pool!.chainId, '999');
  assert.equal(pool!.fee, 3000);
  assert.deepEqual(pool!.merkl?.symbols, ['xSWAP']);
  const asked = new URL(merklUrl()).searchParams;
  assert.ok(asked.get('chainId')!.split(',').includes('999'));
  assert.ok(asked.get('type')!.split(',').includes('HYPERSWAP'));
  assert.ok(!asked.get('type')!.includes('SUBSCRIPTION'));
});

test('GeckoTerminal: trending pools with the fee APR of the day, Aero and V4 only as marks', () => {
  const { pools, trending } = parseGeckoPools(fixture('gecko-trending-base.json'), 'base');
  assert.equal(trending.length, 4, 'jeder Pool der Liste ist ein Trend');
  assert.deepEqual(pools.map((pool) => pool.pair), ['xdp/USDC']);
  const [xdp] = pools;
  assert.equal(xdp!.bot, 'uniswap-v3');
  assert.equal(xdp!.fee, 100);
  assert.deepEqual(xdp!.tokens, ['0x07b3d902783c3c12b077508c3b5c00113d1291d0', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913']);
  // 3.26 M $ volume × 0.01 %, a quarter to the protocol, / 600 k $ TVL × 365
  assert.ok(Math.abs(xdp!.apy - (((3259294.83235795 * 100 * 0.75) / 1_000_000 / 599687.7893) * 365 * 100)) < 1e-6);
  assert.ok(xdp!.trending);
  assert.equal(xdp!.createdAt, Date.parse('2026-09-28T12:52:05Z'));
  assert.equal(parseGeckoPools(fixture('gecko-trending-base.json'), 'solana').pools.length, 0);
});

test('a pool of a token with itself is an empty entry of a list, however the address is written', () => {
  const usdc = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
  assert.deepEqual([[usdc, usdc], [usdc, usdc.toLowerCase()], [usdc, ZERO], [], [usdc]].map(hasTwins), [true, true, false, false, false]);
});

test('merge: DefiLlama first, others matched by address or pair and fee, Merkl rewards on top, only pools for the bot', () => {
  const kyber = parseKyberPools(fixture('kyber-earn-pools.json'));
  const merkl = parseMerklPools(fixture('merkl-opportunities.json'));
  const gecko = parseGeckoPools(fixture('gecko-trending-base.json'), 'base');
  const llamaPool = (overrides: Partial<YieldPool>): YieldPool => ({
    pool: 'id',
    chain: 'Ethereum',
    project: 'uniswap-v3',
    symbol: 'WETH-USDC',
    tvlUsd: 1_000_000,
    apy: 10,
    apyBase: 10,
    apyReward: null,
    exposure: 'multi',
    count: 100,
    ...overrides,
  });
  const llama = finderPools([
    // the same pool as KyberSwap's WETH/pufETH 0.3 % on Ethereum (DefiLlama has no address)
    llamaPool({ pool: 'llama-puf', symbol: 'WETH-PUFETH', poolMeta: '0.3%', apy: 3, apyBase: 3, underlyingTokens: ['0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', '0xD9A442856C234a39a81a089C06451EBAa4306a72'] }),
    // Merkl's BOLD/USDC V4 0.05 %
    llamaPool({ pool: 'llama-bold', project: 'uniswap-v4', symbol: 'BOLD-USDC', poolMeta: '0.05%', apy: 4, apyBase: 4, underlyingTokens: ['0x6440f144b7e50D6a8439336510312d2F54beB01D', '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'] }),
    // not for the bot: Curve
    llamaPool({ pool: 'llama-curve', project: 'curve-dex', symbol: 'USDC-USDT', apy: 50 }),
  ]);
  const merged = mergePools(llama, [kyber, gecko.pools, merkl], gecko.trending);
  const byId = new Map(merged.map((pool) => [pool.id, pool]));
  assert.ok(!byId.has('llama-curve'), 'nur Pools, in die der Bot einzahlen kann');
  assert.ok(![...byId.values()].some((pool) => pool.pair === 'USDT/GOAT COIN'), '93 % Gebühr fällt raus');
  const puf = byId.get('llama-puf')!;
  assert.deepEqual(puf.sources, ['defillama', 'kyberswap']);
  assert.equal(puf.address, '0xbdb04e915b94fbfd6e8552ff7860e59db7d4499a', 'Adresse von KyberSwap');
  assert.equal(puf.apy, 3, 'die Zahlen von DefiLlama bleiben');
  assert.equal(puf.feesUsd1d, 0.98764935);
  const bold = byId.get('llama-bold')!;
  assert.deepEqual(bold.sources, ['defillama', 'merkl']);
  assert.ok(Math.abs(bold.apy - (4 + 24.587884397733543)) < 1e-9, 'Merkl-Rewards zur APR von DefiLlama');
  assert.ok(Math.abs(bold.apyReward! - 24.587884397733543) < 1e-9);
  assert.ok(poolTags(bold).includes('farming'));
  // a Merkl campaign DefiLlama and KyberSwap do not know: the rewards alone
  const spc = merged.find((pool) => pool.pair === 'SPC/USDC')!;
  assert.deepEqual(spc.sources, ['merkl']);
  assert.ok(Math.abs(spc.apy - 154.01906655894942) < 1e-9);
  // GeckoTerminal's pool of its own, trending
  const xdp = merged.find((pool) => pool.pair === 'xdp/USDC')!;
  assert.deepEqual(xdp.sources, ['geckoterminal']);
  assert.ok(xdp.trending);
  // two tokens nobody knows, and dollars only GeckoTerminal counts (QUSD/M1: 2.9 billion $): not shown; another list's stay
  const foreign: FinderPool = { ...xdp, id: 'quoll', pair: 'QUSD/M1', address: `0x${'5b'.repeat(20)}`, tokens: [`0x${'a2'.repeat(20)}`, `0x${'af'.repeat(20)}`], tvlUsd: 2_853_067_473 };
  assert.deepEqual(mergePools([], [[foreign]]), []);
  const theirs: FinderPool = { ...foreign, sources: ['kyberswap'], tvlUsd: 900_000_000 };
  assert.equal(mergePools([], [[theirs]]).length, 1);
  // … as long as it is no sum a pool can hold
  assert.deepEqual(mergePools([], [[{ ...theirs, tvlUsd: 1_000_000_001 }]]), []);
  // … and a coin that only calls itself a dollar says no more about the other one ("Lydia USAD" on Base)
  assert.deepEqual(mergePools([], [[{ ...foreign, tokens: ['0x3d66e6fe9a3cf698db5af3d70830b299c9235151', foreign.tokens![1]!] }]]), []);
  assert.equal(mergePools([], [[{ ...theirs, sources: ['geckoterminal'], tokens: [foreign.tokens![0]!, xdp.tokens!.find((token) => /^0x833589/i.test(token))!] }]]).length, 1);
  // the order: by APR, a visible sort of its own
  const byApr = rankPools(merged, { group: 'all', sort: 'apy' });
  assert.equal(byApr[0]!.pair, 'WETH/BASECAT');
  assert.equal(rankPools(merged, { group: 'all', sort: 'apy', ascending: true })[0]!.pair, 'WETH/PUFETH');
  // not ETH/Up: its 1,410 % at KyberSwap are 228 % of fees
  assert.deepEqual(
    rankPools(merged, { group: 'all', tag: 'gamble', sort: 'apy' }).map((pool) => pool.pair),
    ['WETH/BASECAT', 'USDT/BR'],
  );
  // a pool KyberSwap and Merkl both name (same address): one entry
  const again = mergePools([], [kyber, merkl.map((pool) => ({ ...pool, address: kyber[0]!.address, id: kyber[0]!.id, chainId: '8453' }))]);
  assert.equal(again.filter((pool) => pool.id === kyber[0]!.id).length, 1);
});

test('earnings of 1,000 $ shrink in a small pool, fees a day, page of a pool at its DEX', () => {
  const [pool] = finderPools([
    { pool: 'p', chain: 'Base', project: 'uniswap-v3', symbol: 'WETH-USDC', tvlUsd: 10_000, apy: 365, apyBase: 365, exposure: 'multi' },
  ]);
  // the pool earns 100 $ a day; 1,000 $ more get 1/11 of it, not 1/10
  assert.ok(Math.abs(dailyPer1000(pool!, '24h') - 100 / 11) < 1e-9, '1.000 $ teilen sich die Erträge mit dem Pool');
  assert.ok(Math.abs(feesPerDay(pool!) - 100) < 1e-9);
  assert.ok(Math.abs(feesPerDay({ ...pool!, feesUsd1d: 42 }) - 42) < 1e-9, 'die Zahl von KyberSwap, wo es sie gibt');
  assert.equal(
    dexPoolUrl({ bot: 'uniswap-v3', chainId: '8453', address: '0xabc' }),
    'https://app.uniswap.org/explore/pools/base/0xabc',
  );
  assert.equal(dexPoolUrl({ bot: 'sushi-v3', chainId: '1', address: '0xabc' }), 'https://www.sushi.com/ethereum/pool/v3/0xabc');
  assert.equal(dexPoolUrl({ bot: 'aero', chainId: '8453', address: '0xabc' }), 'https://app.aero.xyz/pools/8453-0xabc');
  // PancakeSwap's new domain (the old one redirects there; in the app's browser that left the app before)
  assert.equal(dexPoolUrl({ bot: 'pancake-v3', chainId: '56', address: '0xabc' }), 'https://pancake.xyz/info/v3/pairs/0xabc');
  assert.equal(dexPoolUrl({ bot: 'camelot-v3', chainId: '42161', address: '0xabc' }), undefined);
  // a DEX whose page would have to ask for the wallet first: the pool at DexScreener, never that page
  for (const { id, url, chains } of Object.values(DEXES)) {
    if (isWalletOrigin(new URL(url).origin)) continue;
    for (const chainId of Object.keys(chains)) assert.equal(dexPoolUrl({ bot: id, chainId, address: '0xabc' }), `https://dexscreener.com/${DEXSCREENER_CHAINS[chainId]}/0xabc`, `${id} ${chainId}`);
  }
  assert.equal(dexPoolUrl({ bot: 'uniswap-v3', chainId: '8453' }), undefined);
});

test('CAKE farms: their volume of the day from DexScreener, the fees the liquidity keeps over the chain\'s TVL', () => {
  const USDT = '0x55d398326f99059fF775485246999027B3197955';
  const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
  // two farms as the chain reads them (src/gauge-pools.ts): USDT/WBNB 0.05 % (34 % of the fee to the protocol, read
  // at the pool) and 0.01 % (the share not read: PancakeSwap's as its pools start)
  const farm = (address: string, fee: number, tvlUsd: number, lpFeeShare?: number): FinderPool => ({
    id: `chain:56:${address.toLowerCase()}`,
    chain: 'BNB Chain',
    chainId: '56',
    project: 'pancakeswap-amm-v3',
    dex: 'PancakeSwap V3',
    pair: 'USDT/WBNB',
    tokens: [USDT, WBNB],
    tickSpacing: fee === 500 ? 10 : 1,
    fee,
    categories: ['crypto'],
    kind: 'BNB/Stable',
    tvlUsd,
    apy: 50,
    apyReward: 50,
    networkId: '56',
    bot: 'pancake-v3',
    url: 'x',
    address,
    sources: ['chain'],
    gauge: { rewardsUsdYear: 1000, ranges: [{ percent: 1.5, stakedUsd: 1000, activeUsd: 2000 }], stakedShare: 0.5, reward: 'CAKE', farm: 'masterchef', ...(lpFeeShare !== undefined ? { lpFeeShare } : {}) },
  });
  const chain = [farm('0x36696169C63e42cd08ce11f5deeBbCeBae652050', 500, 7_500_000, 0.66), farm('0x172fcD41E0913e95784454622d1c3724f546f849', 100, 3_300_000)];
  const known = farmScreenerPools(chain);
  assert.equal(known.size, 2);
  const urls = dexscreenerPoolUrls([...known.values()]);
  assert.equal(urls.length, 1, 'one call for both');
  assert.match(urls[0]!.url, /^https:\/\/api\.dexscreener\.com\/latest\/dex\/pairs\/bsc\/0x172f.*,0x3669/);
  const screened = parseDexscreenerPools(fixture('dexscreener-bsc-farms.json'), '56', known);
  assert.equal(screened.length, 2);
  const usdtWbnb = screened.find((pool) => pool.fee === 500)!;
  assert.equal(usdtWbnb.pair, 'USDT/WBNB', 'in the order of the pool');
  assert.deepEqual(usdtWbnb.sources, ['dexscreener']);
  // 1,557,548 $ of a day × 0.05 % × 66 %
  assert.ok(Math.abs(usdtWbnb.feesUsd1d! - 1557548.22 * 0.0005 * 0.66) < 1e-6, `${usdtWbnb.feesUsd1d}`);
  const small = screened.find((pool) => pool.fee === 100)!;
  assert.equal(lpShare('pancake-v3', 100, '56'), 0.67);
  assert.ok(Math.abs(small.feesUsd1d! - small.volumeUsd1d! * 0.0001 * 0.67) < 1e-6, 'without the share read: as the pool starts');
  assert.equal(lpShare('pancake-v3', 100, '8453'), 0.88, 'the other chains: 12 % to the protocol');
  // Uniswap's fee switch: a quarter up to 0.05 %, a sixth above, nothing on Avalanche
  assert.deepEqual([lpShare('uniswap-v3', 500, '1'), lpShare('uniswap-v3', 3000, '1'), lpShare('uniswap-v3', 500, '43114'), lpShare('uniswap-v3', 3000, '130')], [0.75, 5 / 6, 1, 1]);
  assert.deepEqual([lpShare('ramses-v3', 10_000, '4663'), lpShare('ramses-v3', 10_000, '999')], [0.75, 1]);
  assert.equal(lpShare('uniswap-v4', 500, '1'), 1, "V4: the protocol's fee comes on top");
  // joined: volume, fees, fee APR over the chain's TVL, the fees of the range table; the CAKE stay
  const merged = mergePools([], [chain, screened]);
  assert.equal(merged.length, 2);
  const joined = merged.find((pool) => pool.fee === 500)!;
  assert.equal(joined.id, chain[0]!.id);
  assert.deepEqual(joined.sources, ['chain', 'dexscreener']);
  assert.equal(joined.volumeUsd1d, 1557548.22);
  const feeApr = ((usdtWbnb.feesUsd1d! * 365) / 7_500_000) * 100;
  assert.ok(Math.abs(joined.apyBase! - feeApr) < 0.01, `${joined.apyBase} vs ${feeApr}`);
  assert.ok(Math.abs(joined.apy - (50 + joined.apyBase!)) < 1e-9);
  assert.equal(joined.apyReward, 50);
  assert.ok(Math.abs(joined.gauge!.feesUsdYear! - usdtWbnb.feesUsd1d! * 365) < 1e-6);
  // with the fee tier the finder tells the position's own farm from the other pool of the pair
  assert.equal(findPool(merged, { chainId: '56', dex: 'pancake-v3', tokens: [WBNB, USDT], fee: 100 })?.id, chain[1]!.id);
  assert.equal(findPool(merged, { chainId: '56', dex: 'pancake-v3', tokens: [USDT, WBNB], fee: 500 })?.id, chain[0]!.id);
});

test("GeckoTerminal's pages of the DEXes DefiLlama does not list: V3-style pools with their fee, V4 pools by the chain", () => {
  const pages = JSON.parse(readFileSync(new URL('./fixtures/gecko-pages.json', import.meta.url), 'utf8')) as Record<string, unknown>;
  const urls = geckoPageUrls();
  assert.ok(urls.length <= 20, 'a few calls: the API allows 30 a minute');
  assert.equal(urls[0]!.url, 'https://api.geckoterminal.com/api/v2/networks/robinhood/dexes/ramses-v3-robinhood/pools?page=1&sort=h24_volume_usd_desc');
  assert.ok(urls.findIndex(({ url }) => url.includes('page=2')) >= new Set(GECKO_PAGES.map(({ dex }) => dex)).size, 'every first page before the second ones');

  const robinhood = parseGeckoPage(pages.robinhood, 'robinhood');
  assert.deepEqual(robinhood.pools.map((pool) => [pool.pair, pool.bot, pool.chainId, pool.fee]), [
    ['PONS/WETH', 'ramses-v3', '4663', 10_000],
    ['SPY/USDG', 'ramses-v3', '4663', 100],
  ]);
  // 2,396,952 $ of a day × 1 %, a quarter to the protocol
  assert.ok(Math.abs(robinhood.pools[0]!.feesUsd1d! - 2_396_952.42 * 0.01 * 0.75) < 0.01);
  assert.ok(Math.abs(robinhood.pools[0]!.apy - ((robinhood.pools[0]!.feesUsd1d! * 365) / 397_148.6198) * 100) < 1e-6);
  assert.equal(robinhood.pools[0]!.trending, undefined);

  // the network's name has an underscore ("polygon_pos_0x…"); a pool whose fee is not named says nothing about its APR
  const polygon = parseGeckoPage(pages.polygon_pos, 'polygon_pos');
  assert.deepEqual(polygon.pools.map((pool) => [pool.pair, pool.bot, pool.tokens?.[1]]), [['GEOD/USDT', 'quickswap-v3', '0xc2132d05d31c914a87c6611c10748aeb04b58e8f']]);

  // Uniswap V4: the chain tells fee and hook; next to nothing in the pool ($Ooze): not even asked
  const ink = parseGeckoPage(pages.ink, 'ink');
  assert.equal(ink.pools.length, 0);
  assert.deepEqual(ink.v4.map((pool) => pool.symbols.join('/')), ['kBTC/USDC', 'khype/USDC']);
  const khype = ink.v4[1]!;
  const key = { currency0: getAddress(khype.tokens[1]), currency1: getAddress(khype.tokens[0]), fee: 2500, hooks: ZeroAddress };
  const entry = geckoV4Entry(khype, key)!;
  assert.deepEqual([entry.pair, entry.bot, entry.fee, entry.address], ['khype/USDC', 'uniswap-v4', 2500, khype.address]);
  assert.deepEqual(entry.tokens, khype.tokens);
  assert.ok(Math.abs(entry.feesUsd1d! - khype.volumeUsd1d * 0.0025) < 1e-6);
  assert.equal(geckoV4Entry(khype, { ...key, hooks: '0xe449E013004DB4a5681E9622ca10c5Ba0eA610cc' }), undefined, 'with a hook');
  // a hook the bot can live with: the APR counts the positions' part of the fee alone, the entry names what a swap costs
  const hook = { hook: '0xe449E013004DB4a5681E9622ca10c5Ba0eA610cc', lpPips: 1250, hookPips: 7000, totalPips: 8250 };
  const hooked = geckoV4Entry(khype, { ...key, fee: 0x800000, hooks: hook.hook, hook })!;
  assert.deepEqual(hooked.hook, hook);
  assert.equal(hooked.fee, 1250);
  assert.ok(Math.abs(hooked.apy - entry.apy / 2) < 1e-9);
  assert.equal(geckoV4Entry(khype, { ...key, currency0: getAddress(`0x${'12'.repeat(20)}`) }), undefined, 'other tokens');
  // the native coin, named as WETH by GeckoTerminal: the pool's own currency
  const weth = { ...khype, tokens: [khype.tokens[0], '0x4200000000000000000000000000000000000006'] as [string, string] };
  assert.deepEqual(geckoV4Entry(weth, { ...key, currency0: ZeroAddress })?.tokens, [khype.tokens[0], ZeroAddress]);
});

test('Uniswap V4 pools with a hook: the fee of now makes the APR; DefiLlama\'s entry is told by fee and money', async () => {
  const { mergePools, parseDexscreenerPools, withHookNow } = await import('../src/pool-sources.ts');
  const address = `0x${'ab'.repeat(32)}`;
  const tokens = ['0x5fc5360d0400a0fd4f2af552add042d716f1d168', '0x0a4be7073bc336e451082502d768e8d644ca780c'] as [string, string];
  const hook = { hook: '0x71b971dAbD4c91b3ED84E5e35d6237d5ef8550CC', lpPips: 3_000, hookPips: 7_000, totalPips: 10_000 };
  const known = new Map([[`4663:${address}`, { chainId: '4663', address, dex: 'uniswap-v4' as const, fee: 3_000, tokens, hook }]]);
  const answer = {
    pairs: [
      { pairAddress: address, baseToken: { address: tokens[1], symbol: 'gAIX' }, quoteToken: { address: tokens[0], symbol: 'USDG' }, priceUsd: '1.02', liquidity: { usd: 230_000 }, volume: { h24: 100_000 } },
    ],
  };
  const [pool] = parseDexscreenerPools(answer, '4663', known);
  // (no numbers of a pool DexScreener has no price for, nor of one with more money than any has)
  const other = (more: object) => parseDexscreenerPools({ pairs: [{ ...answer.pairs[0], ...more }] }, '4663', known).length;
  assert.deepEqual([other({}), other({ priceUsd: undefined }), other({ liquidity: { usd: 2.3e9 } })], [1, 0, 0]);
  assert.deepEqual([pool!.fee, pool!.hook], [3_000, hook]);
  assert.ok(Math.abs(pool!.apy - (300 / 230_000) * 36_500) < 1e-9, "the positions' part alone");
  const key = { currency0: tokens[0], currency1: tokens[1], fee: 0x800000, hooks: hook.hook };
  const now = withHookNow(pool!, { ...key, hook: { ...hook, lpPips: 6_000, totalPips: 13_000 } })!;
  assert.ok(Math.abs(now.apy - 2 * pool!.apy) < 1e-9);
  assert.equal(now.fee, 6_000);
  assert.equal(withHookNow(pool!, key), undefined, 'the hook takes too much by now');

  // a DefiLlama entry of the pair and fee with other money is another pool; with the same money it is this one
  const llama = (tvlUsd: number) => ({ ...pool!, id: 'llama', address: undefined, hook: undefined, sources: ['defillama' as const], tvlUsd });
  assert.equal(mergePools([llama(2_000_000)], [[pool!]]).length, 2);
  const merged = mergePools([llama(250_000)], [[pool!]]);
  assert.equal(merged.length, 1);
  assert.deepEqual([merged[0]!.id, merged[0]!.address, merged[0]!.hook], ['llama', address, hook]);
});

test('a Uniswap V4 pool stands in the list once: DefiLlama\'s rounded fee, a hook\'s own fee, two pools of one fee', async () => {
  const { mergePools, parseDexscreenerPools } = await import('../src/pool-sources.ts');
  const tokens = ['0x5fc5360d0400a0fd4f2af552add042d716f1d168', '0x0a4be7073bc336e451082502d768e8d644ca780c'] as [string, string];
  const pool = (digit: string, fee: number, usd: number, hook?: { hook: string; lpPips: number; hookPips: number; totalPips: number }) => {
    const address = `0x${digit.repeat(64)}`;
    const answer = {
      pairs: [{ pairAddress: address, baseToken: { address: tokens[1], symbol: 'B' }, quoteToken: { address: tokens[0], symbol: 'A' }, priceUsd: '1', liquidity: { usd }, volume: { h24: 10_000 } }],
    };
    return parseDexscreenerPools(answer, '4663', new Map([[`4663:${address}`, { chainId: '4663', address, dex: 'uniswap-v4' as const, fee, tokens, hook }]]))[0]!;
  };
  const llama = (id: string, fee: number, tvlUsd: number) => ({ ...pool('0', fee, tvlUsd), id, address: undefined, sources: ['defillama' as const] });
  const merged = (list: ReturnType<typeof llama>[], others: ReturnType<typeof pool>[]) => mergePools(list, [others]).map(({ id, address }) => `${id.slice(0, 1)}${address?.slice(2, 3) ?? ''}`);
  // 0.9987 % is "1.00%" at DefiLlama; 0.89 % is another pool
  assert.deepEqual(merged([llama('x', 10_000, 198_820), llama('y', 8_900, 99_000)], [pool('1', 9_987, 205_000)]), ['x1', 'y']);
  // its hook takes another fee by now than the one DefiLlama names: told by its money
  const hook = { hook: '0x71b971dAbD4c91b3ED84E5e35d6237d5ef8550CC', lpPips: 1_966, hookPips: 0, totalPips: 1_966 };
  assert.deepEqual(merged([llama('x', 1_300, 85_577)], [pool('1', 1_966, 85_636, hook)]), ['x1']);
  assert.equal(merged([llama('x', 1_300, 60_000)], [pool('1', 1_966, 85_636, hook)]).length, 2, 'other money: another pool');
  // two pools of the pair with the same fee: each entry gets the one with its money, in any order
  const two = [llama('x', 100, 4_600_000), llama('y', 100, 1_467_000)];
  assert.deepEqual(merged(two, [pool('1', 100, 1_472_000), pool('2', 100, 4_617_000)]), ['x2', 'y1']);
  assert.deepEqual(merged(two, [pool('2', 100, 4_617_000), pool('1', 100, 1_472_000)]), ['x2', 'y1']);
});

test('Solana pools of the ETF catalog: DexScreener\'s numbers, the part a token keeps of transfers, nothing twice', async () => {
  const { dexscreenerSolanaUrls, mergePools, parseDexscreenerSolana } = await import('../src/pool-sources.ts');
  const SOL = 'So11111111111111111111111111111111111111112';
  const QUANTUM = 'QNTMzcEgmsTDz4wT7WPqRunJur6qWXUg4xDE2HWgC9M';
  const address = 'Br1S43TBmmsutYZJrcXHAHovZyeWEB9bvgwBSRhEd9pS';
  const entry = { address, dex: 'raydium' as const, fee: 2_500, tokens: [SOL, QUANTUM] as [string, string], transferBps: [0, 50] as [number, number] };
  assert.deepEqual(dexscreenerSolanaUrls([entry, entry]), [`https://api.dexscreener.com/latest/dex/pairs/solana/${address}`]);
  const answer = {
    pairs: [
      { pairAddress: address, baseToken: { address: QUANTUM, symbol: 'QUANTUM' }, quoteToken: { address: SOL, symbol: 'SOL' }, priceUsd: '0.002', liquidity: { usd: 6_000 }, volume: { h24: 4_000 } },
      { pairAddress: 'another', baseToken: { address: QUANTUM, symbol: 'QUANTUM' }, quoteToken: { address: SOL, symbol: 'SOL' }, priceUsd: '0.002', liquidity: { usd: 6_000 }, volume: { h24: 4_000 } },
    ],
  };
  const pools = parseDexscreenerSolana(answer, new Map([[address, entry]]));
  assert.equal(pools.length, 1, 'only the catalog\'s');
  assert.deepEqual([{ priceUsd: undefined }, { liquidity: { usd: 2.3e9 } }].map((more) => parseDexscreenerSolana({ pairs: [{ ...answer.pairs[0], ...more }] }, new Map([[address, entry]])).length), [0, 0], 'ohne Preis, mehr Geld als es gibt');
  const [pool] = pools;
  assert.deepEqual([pool!.pair, pool!.solana, pool!.fee, pool!.address, pool!.transferFee], ['SOL/QUANTUM', 'raydium', 2_500, address, { symbol: 'QUANTUM', bps: 50 }]);
  assert.ok(Math.abs(pool!.apy - ((4_000 * 0.0025 * 0.84) / 6_000) * 36_500) < 0.01, `the positions' 84 % of the fee: ${pool!.apy}`);
  // DefiLlama has the same pool (Raydium: one of a pair and fee): one entry, with the address
  const llama = { ...pool!, id: 'llama', address: undefined, transferFee: undefined, sources: ['defillama' as const], apyMean30d: 40 };
  const merged = mergePools([llama], [pools]);
  assert.deepEqual(merged.map((found) => [found.id, found.address, found.transferFee]), [['llama', address, { symbol: 'QUANTUM', bps: 50 }]]);
  assert.deepEqual(mergePools([], [pools]).map((found) => found.id), [`solana:${address}`]);
});
