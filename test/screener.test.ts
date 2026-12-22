import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bestPools, poolSide } from '../src/screener.ts';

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
    volumeUsd: 5_692_255.99,
    priceUsd: 135.3,
    known: true,
    lopsided: false,
  });
  // the second token: its price follows from the first one's in dollars and in it (137.76 $ / 1.001394)
  const second = answers.tokens.find((pair) => pair.quoteToken.symbol === 'NVDA');
  const side = poolSide(second, '4663', NVDA)!;
  close(side.priceUsd, 137.568);
  assert.equal(side.symbol, 'NVDA');
  assert.equal(side.known, true, 'die Aktie eines anderen Herausgebers');
  assert.equal(poolSide(pool, '4663', AMC), undefined, 'nicht in diesem Pool');
  assert.equal(poolSide(undefined, '4663', AMC), undefined);
});

test('a pool in name only does not count: made-up counterpart, or hardly any of the stock', () => {
  // 6,128 $ of a token "DDD" and 8 $ of the stock
  const bait = answers.tokens.find((pair) => pair.quoteToken.symbol === 'RGTI');
  const side = poolSide(bait, '4663', RGTI)!;
  assert.equal(side.known, false);
  assert.equal(side.lopsided, true);
  close(side.liquidityUsd, 1.305 * (0.6128 / 0.09717) * 10);
  // the same against a coin the app knows: only ten times what is in it of the stock
  const thin = { ...bait, baseToken: { ...bait.baseToken, address: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168' } };
  assert.equal(poolSide(thin, '4663', RGTI)!.known, true);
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
  assert.throws(() => bestPools({ pairs: null }, '4663', [AMC]), /unerwartete Antwort/);
});
