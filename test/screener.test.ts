import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { KyberClient } from '../src/app/aggregator.ts';
import { VeloraClient } from '../src/app/velora.ts';
import { CHAINS } from '../src/chains.ts';
import { marketPrices } from '../src/market-price.ts';
import { OWN_DEXES_CHAINS, appDex, bestPools, isSurer, isUnpriced, poolSide, provenUsd, withReserves } from '../src/screener.ts';
import { tokenChain } from './helpers/token-chain.ts';

// answers of DexScreener on 22.12.2026: "tokens/v1" for some stocks on Robinhood Chain, "token-pairs/v1" for AMC
const answers = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-stocks.json', import.meta.url), 'utf8')) as { tokens: any[]; amc: any[] };
const NVDA = '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec';
const AMC = '0x05a3d1cd21d0c88145e82600e62e7e496e0f222b';
const RGTI = '0x284358abc07f9359f19f4b5b4ac91901be2597ba';
const close = (actual: number | undefined, expected: number, share = 1e-4) => assert.ok(actual !== undefined && Math.abs(actual / expected - 1) < share, `${actual} statt ${expected}`);

test('one side of a pool: the price of the first token and of the second one', () => {
  const pool = answers.tokens.find((pair) => pair.baseToken.symbol === 'NVDA');
  assert.deepEqual(poolSide(pool, '4663', NVDA), {
    symbol: 'NVDA',
    name: pool.baseToken.name,
    liquidityUsd: 1_385_198.16,
    provenUsd: 1_385_198.16,
    volumeUsd: 5_692_255.99,
    priceUsd: 135.3,
    against: { token: pool.quoteToken.address, ratio: Number(pool.priceNative), main: true },
    counts: true,
    lopsided: false,
  });
  // the second token: its price follows from the first one's in dollars and in it (137.76 $ / 1.001394)
  const second = answers.tokens.find((pair) => pair.quoteToken.symbol === 'NVDA');
  const side = poolSide(second, '4663', NVDA)!;
  close(side.priceUsd, 137.568);
  assert.equal(side.symbol, 'NVDA');
  assert.equal(side.counts, true, 'die Aktie eines anderen Herausgebers');
  // what it costs in that one, which is no coin the app reckons prices with
  assert.deepEqual([side.against.token, side.against.main], [second.baseToken.address, false]);
  close(side.against.ratio, 1 / Number(second.priceNative));
  assert.equal(poolSide(pool, '4663', AMC), undefined, 'nicht in diesem Pool');
  assert.equal(poolSide(undefined, '4663', AMC), undefined);
});

test('a pool in name only does not count: made-up counterpart, or hardly any of the stock', () => {
  // 6,128 $ of a token "DDD" and 8 $ of the stock
  const bait = answers.tokens.find((pair) => pair.quoteToken.symbol === 'RGTI');
  const side = poolSide(bait, '4663', RGTI)!;
  assert.equal(side.counts, false);
  assert.equal(side.lopsided, true);
  close(side.liquidityUsd, 1.305 * (0.6128 / 0.09717) * 10);
  // the same against a coin the app knows: only ten times what is in it of the stock
  const thin = { ...bait, baseToken: { ...bait.baseToken, address: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168' } };
  assert.equal(poolSide(thin, '4663', RGTI)!.counts, true);
  assert.ok(poolSide(thin, '4663', RGTI)!.liquidityUsd < 100);
  // without amounts in the answer: the pool's own number
  assert.equal(poolSide({ ...thin, liquidity: { usd: 6128.3 } }, '4663', RGTI)!.liquidityUsd, 6128.3);
  // an empty pool (no liquidity at all) is nothing
  assert.equal(poolSide({ ...thin, liquidity: undefined }, '4663', RGTI)!.liquidityUsd, 0);
});

test('the best pool of each token; doubtful ones are named, to be asked for alone', () => {
  const asked = [NVDA, AMC, RGTI, '0x0000000000000000000000000000000000000001'];
  const { best, unsure } = bestPools(answers.tokens, '4663', asked);
  assert.equal(best.get(NVDA)!.liquidityUsd, 1_385_198.16, 'der größere der beiden Pools');
  // nearly all of the money in AMC's V4 pool is USDG: counted is ten times its 1,821 shares
  close(best.get(AMC)!.liquidityUsd, 1821.2043 * 3.65 * 10);
  assert.deepEqual([...unsure].sort(), [AMC, RGTI].sort());
  assert.equal(best.has(RGTI), false);
  assert.equal(best.size, 2);
  // all pools of AMC: the largest is against a meme coin, the fullest of those that count is the V3 one
  const all = bestPools(answers.amc, '4663', [AMC]);
  assert.equal(all.best.get(AMC)!.liquidityUsd, 104_017.82);
  assert.equal(all.best.get(AMC)!.priceUsd, 3.65);
  assert.deepEqual(bestPools([], '4663', [AMC]).best.size, 0);
  // a pool DexScreener has no price for says nothing: the token may have a better one
  const { pairs } = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-ohne-preis.json', import.meta.url), 'utf8'));
  const usdt0 = '0x779ded0c9e1022225f8e0630b35a9b54be713736';
  assert.deepEqual([bestPools(pairs, '5000', [usdt0]).best.size, [...bestPools(pairs, '5000', [usdt0]).unsure]], [0, [usdt0]]);
  // … nor one with more money than any pool has (31.12.2026: 2.3 billion $ in three coins on Curve)
  const [much] = answers.amc;
  const rich = (usd: number) => [{ ...much, liquidity: { ...much.liquidity, usd } }];
  assert.deepEqual([1e9, 1.01e9].map((usd) => isUnpriced(rich(usd)[0])), [false, true]);
  // … but what was traded counts where it has a price and only does not say what lies in the pool (118 of 3,262 that day)
  assert.deepEqual([{ priceUsd: '0.4096', volume: { h24: 19_201.12 } }, { priceUsd: '0.4096', liquidity: null }, { liquidity: null }, undefined].map(isUnpriced), [false, false, true, true]);
  assert.throws(() => bestPools({ pairs: null }, '4663', [AMC]), /unerwartete Antwort/);
});

test('the price comes from the pool with money on both sides, not from the one that holds nothing but the token', async () => {
  const sided = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-einseitig.json', import.meta.url), 'utf8')) as Record<string, any[]>;
  const [WYFI, USDX, GOOGLB] = ['0x9e7abd3c9139d14e4c86dce0e455aab7a0c2fb3e', '0x69633de1d26d6fbe7cf47b96bc12c410d50618d8', '0x3f53de71c126bdabae20f9cd64848d317f6c3238'];
  // 262.9 shares against 63 cents: the pool holds 1,949 $ at a price of 7.41 $ that 6 $ stand behind
  const alone = poolSide(sided.wyfi![0], '4663', WYFI)!;
  assert.deepEqual([alone.liquidityUsd, alone.counts, alone.lopsided], [1948.59, true, true]);
  close(alone.provenUsd, 6.292, 1e-3);
  // … seen from the dollar in it the same money stands behind the price
  close(poolSide(sided.wyfi![0], '4663', '0x5fc5360d0400a0fd4f2af552add042d716f1d168')!.provenUsd, 6.292, 1e-3);
  const best = (name: string, chainId: string, token: string) => bestPools(sided[name], chainId, [token]).best.get(token)!;
  assert.deepEqual([best('wyfi', '4663', WYFI).priceUsd, best('usdx', '56', USDX).priceUsd, best('googlb', '56', GOOGLB).priceUsd], [46.88, 0.7374, 280.41]);
  assert.ok(best('usdx', '56', USDX).provenUsd < 10_000 && best('usdx', '56', USDX).liquidityUsd > 12e6);
  // what the wallet, the bots and the watch of the stablecoins are told: 753 $ are not enough for a price
  const market = marketPrices(async (url: string) => ({ status: 200, body: JSON.stringify(url.endsWith(WYFI) ? sided.wyfi : url.endsWith(USDX) ? sided.usdx : sided.googlb) }));
  assert.equal(await market.on('4663')!(WYFI), undefined);
  const usdx = (await market.on('56')!(USDX))!;
  close(usdx.usd, 0.7374, 1e-3);
  close(usdx.liquidityUsd, 8_703, 1e-3);
  close((await market.on('56')!(GOOGLB))!.usd, 280.41, 1e-3);
  // … nor are 1,949 $ of the share itself with 63 cents against them (all that "tokens/v1" names: one pool a token)
  const lonely = marketPrices(async () => ({ status: 200, body: JSON.stringify(sided.wyfi!.slice(0, 1)) }));
  assert.equal(await lonely.on('4663')!(WYFI), undefined);
  // without amounts in the answer nothing speaks against a pool; an answer that is none has nothing in it
  assert.equal(provenUsd({ priceUsd: '2', priceNative: '2', liquidity: { usd: 5_000 } }), 5_000);
  assert.deepEqual([provenUsd(undefined), provenUsd({ priceUsd: '2' }), provenUsd({ liquidity: null })], [0, 0, 0]);
  // two with the same behind them: the one that holds more
  assert.deepEqual([isSurer({ provenUsd: 1, liquidityUsd: 5 }, { provenUsd: 1, liquidityUsd: 9 }), isSurer({ provenUsd: 2, liquidityUsd: 5 }, { provenUsd: 1, liquidityUsd: 9 }), isSurer({ provenUsd: 0, liquidityUsd: 0 }, undefined)], [false, true, true]);
});

test('a pool counts where the app gets there and DexScreener knows its price', () => {
  // NVDAB in a pool of Metric, 22.12.2026: the "price" is the ratio of the amounts in it
  const NVDAB = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436';
  const metric = {
    dexId: 'metric',
    baseToken: { address: NVDAB, symbol: 'NVDAB', name: 'NVIDIA' },
    quoteToken: { address: '0x55d398326f99059ff775485246999027b3197955', symbol: 'USDT', name: 'Tether' },
    priceUsd: '7875.31',
    priceNative: '7875.3153',
    liquidity: { usd: 2_023_433.18, base: 128.4668, quote: 1_011_716 },
  };
  assert.equal(poolSide(metric, '56', NVDAB)!.counts, false);
  // another one names the real price
  const real = { ...metric, priceUsd: '135.76', priceNative: '135.76' };
  assert.equal(poolSide(real, '56', NVDAB)!.counts, true);
  assert.equal(poolSide({ ...metric, dexId: 'pancakeswap', labels: ['v2'] }, '56', NVDAB)!.counts, true, 'nur bei Metric');
  assert.equal(poolSide({ ...metric, liquidity: { usd: 100 } }, '56', NVDAB)!.counts, false);
  // Robinhood Chain, whose aggregators are new: only pools of DEXes the app swaps in itself
  const direct = answers.tokens.find((pair) => pair.baseToken.symbol === 'NVDA');
  assert.equal(poolSide(direct, '4663', NVDA)!.counts, true);
  assert.equal(poolSide({ ...direct, dexId: 'metric' }, '4663', NVDA)!.counts, false);
  assert.equal(poolSide({ ...direct, dexId: 'uniswap', labels: ['v2'] }, '4663', NVDA)!.counts, false);
  const requester = async () => ({ status: 200, body: '' });
  // on every chain without an aggregator (X Layer, which DexScreener does not know, aside) only the own DEXes count
  const aggregators = [new KyberClient(requester), new VeloraClient(requester)];
  for (const { id } of CHAINS) assert.ok(id === '196' || OWN_DEXES_CHAINS.has(id) || aggregators.some((aggregator) => aggregator.supports(id)), id);
  assert.ok(appDex('aero', []) && appDex('uniswap', ['v4']) && !appDex('uniswap', ['v2']) && !appDex('metric', []));
});

test('what a pool holds comes from its contract, where DexScreener lost count', async () => {
  // ADBEc on Aero, 22.12.2026: 938.76 $ at DexScreener, 104,736 USDC and 512.87 shares on the chain
  const ADBE = '0xb20000000000000000000034533ed3961f222cd4';
  const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
  const POOL = '0x80997E422e1d03f8d41Fe831A306df674128050d';
  const pair = {
    chainId: 'base',
    dexId: 'aero',
    pairAddress: POOL,
    baseToken: { address: ADBE, symbol: 'ADBEc', name: 'Adobe Inc.' },
    quoteToken: { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', symbol: 'USDC', name: 'USD Coin' },
    priceNative: '205.80',
    priceUsd: '205.80',
    liquidity: { usd: 938.76, base: 2.6506, quote: 393.2877 },
  };
  const other = { ...pair, dexId: 'fluid', pairAddress: '0x1111111111111111111111111111111111111111' };
  const v4 = { ...pair, dexId: 'uniswap', labels: ['v4'], pairAddress: `0x${'ab'.repeat(32)}` };
  const unread = { ...pair, pairAddress: '0x2222222222222222222222222222222222222222' };
  const { call, asked } = tokenChain({
    decimals: { [ADBE]: 8, [USDC]: 6 },
    balances: { [`${ADBE} ${POOL.toLowerCase()}`]: 51_287_411_237n, [`${USDC} ${POOL.toLowerCase()}`]: 104_736_198_679n },
  });
  const raw = [pair, other, v4, unread];
  const read = (await withReserves(raw, call)) as (typeof pair)[];
  assert.equal(asked(), 1, 'ein Aufruf für alle Pools');
  close(read[0]!.liquidity.usd, 512.87411237 * 205.8 + 104_736.198679, 1e-9);
  close(read[0]!.liquidity.base, 512.87411237, 1e-9);
  close(read[0]!.liquidity.quote, 104_736.198679, 1e-9);
  assert.equal(pair.liquidity.usd, 938.76, 'die Antwort selbst bleibt, wie sie war');
  // tokens held elsewhere, a V4 pool without an address, a pool whose balance is not told: DexScreener's numbers
  assert.deepEqual(read.slice(1), raw.slice(1));
  close(bestPools(read, '8453', [ADBE]).best.get(ADBE)!.liquidityUsd, 210_285.7, 1e-4);
  // the same pool with the dollar as its first token
  const half = { ...pair, baseToken: pair.quoteToken, quoteToken: pair.baseToken, priceUsd: '1', priceNative: String(1 / 205.8), liquidity: { usd: 938.76, base: 393.2877, quote: 2.6506 } };
  close(((await withReserves([half], call)) as (typeof pair)[])[0]!.liquidity.usd, 210_285.7, 1e-4);
  // nothing to read: no call; an answer that is no list goes back as it came. A price that does not explain the sum is
  // none (an empty pool of AAPLon at the end of its scale)
  const before = asked();
  const absurd = { ...pair, priceUsd: '450203585649632976722584554', priceNative: '450203585649632976722584554', liquidity: undefined };
  const wrong = { ...pair, liquidity: { usd: 938.76, base: 26.506, quote: 393.2877 } };
  assert.deepEqual(await withReserves([absurd, wrong], call), [absurd, wrong]);
  assert.deepEqual(await withReserves([other, v4, { ...pair, priceUsd: undefined }], call), [other, v4, { ...pair, priceUsd: undefined }]);
  assert.deepEqual(await withReserves({ pairs: null }, call), { pairs: null });
  assert.equal(asked(), before);
  await assert.rejects(withReserves([pair], async () => '0x'), /unerwartete Antwort der Chain/);
});
