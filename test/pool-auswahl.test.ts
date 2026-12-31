import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGAINST_COIN, AGAINST_FUND, Tally, amountsIn, countedNumbers, demandsOf, isAlive, largeEnough } from '../scripts/pool-scan/auswahl.ts';
import type { Coin, ScannedPool } from '../scripts/pool-scan/lesen.ts';
import type { PoolNumbers } from '../src/pool-numbers.ts';
import { fundAddresses } from '../src/fund-tokens.ts';
import { listedTokens } from '../src/token-list.ts';

const WETH = '0x4200000000000000000000000000000000000006';
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const NATIVE = `0x${'0'.repeat(40)}`;
const NOBODY = `0x${'ab'.repeat(20)}`;
const FUND = [...fundAddresses().values()].find(({ chainId }) => chainId === '8453')!.address;
const EURO = listedTokens('8453').find(({ symbol }) => symbol === 'EURC')!.address.toLowerCase();
const coins = new Map<string, Coin>([
  [WETH, { usd: 2_000, decimals: 18 }],
  [NATIVE, { usd: 2_000, decimals: 18 }],
  [USDC, { usd: 1, decimals: 6 }],
  [EURO, { decimals: 6 }],
  [FUND, { usd: 100, decimals: 18 }],
]);
const pool = (tokens: [string, string], held: [bigint, bigint]): ScannedPool => ({ dex: 'uniswap-v3', address: `0x${'12'.repeat(20)}`, tokens, key: 500, held });
const eth = (amount: number) => BigInt(Math.round(amount * 1e6)) * 10n ** 12n;
const usd = (amount: number) => BigInt(Math.round(amount * 1e6));

test('two known tokens: money is enough, nobody has to trade; one without a price needs half of it', () => {
  assert.equal(demandsOf('8453', [WETH, USDC]), undefined);
  assert.equal(largeEnough('8453', pool([WETH, USDC], [eth(0.25), usd(499)]), coins), false);
  assert.equal(largeEnough('8453', pool([WETH, USDC], [eth(0.25), usd(501)]), coins), true);
  // (nobody says what the euro costs: the dollars count, and the euros are worth about the same)
  assert.equal(largeEnough('8453', pool([EURO, USDC], [usd(9_000), usd(499)]), coins), false);
  assert.equal(largeEnough('8453', pool([EURO, USDC], [usd(9_000), usd(501)]), coins), true);
});

test('an unknown token: less is asked of a pool with a fund, a stock, a metal or a currency than of one with a coin', () => {
  assert.equal(demandsOf('8453', [WETH, NOBODY]), AGAINST_COIN);
  assert.equal(demandsOf('8453', [NATIVE, NOBODY]), AGAINST_COIN);
  assert.equal(demandsOf('8453', [FUND, NOBODY]), AGAINST_FUND);
  assert.equal(demandsOf('8453', [NOBODY, EURO]), AGAINST_FUND);
  assert.equal(largeEnough('8453', pool([USDC, NOBODY], [usd(2_499), 1n]), coins), false);
  assert.equal(largeEnough('8453', pool([USDC, NOBODY], [usd(2_501), 1n]), coins), true);
  assert.equal(largeEnough('8453', pool([FUND, NOBODY], [eth(5.01), 1n]), coins), true, '501 $ des Fonds');
  assert.equal(largeEnough('8453', pool([FUND, NOBODY], [eth(4.99), 1n]), coins), false);
});

test('a pool with an unknown token is alive with money, trading and some days behind it', () => {
  const now = Date.UTC(2026, 11, 31);
  const numbers: PoolNumbers = { symbols: new Map(), tvlUsd: 10_000, knownUsd: 2_500, volumeUsd1d: 1_000, createdAt: now - 3 * 86_400_000 };
  assert.equal(isAlive(numbers, AGAINST_COIN, now), true);
  for (const less of [{ tvlUsd: 9_999 }, { knownUsd: 2_499 }, { volumeUsd1d: 999 }, { createdAt: now - 2.9 * 86_400_000 }]) assert.equal(isAlive({ ...numbers, ...less }, AGAINST_COIN, now), false, JSON.stringify(less));
  assert.equal(isAlive({ ...numbers, createdAt: undefined }, AGAINST_COIN, now), true, 'niemand nennt den Tag');
  assert.equal(isAlive({ ...numbers, tvlUsd: 1_000, knownUsd: 500, volumeUsd1d: 100 }, AGAINST_FUND, now), true);
  assert.equal(isAlive({ ...numbers, tvlUsd: 1_000, knownUsd: 500, volumeUsd1d: 99 }, AGAINST_FUND, now), false);
});

test('what lies in a pool: in whole tokens, the own coin of the chain as the wrapped one, nothing where the decimals are unknown', () => {
  const digits = (token: string) => ({ [USDC]: 6, [NOBODY]: 9 })[token];
  assert.deepEqual([...amountsIn('8453', { tokens: [NATIVE, USDC], held: [eth(1.5), usd(20)] }, digits)!], [[WETH, 1.5], [USDC, 20]]);
  assert.deepEqual([...amountsIn('8453', { tokens: [USDC, NOBODY], held: [usd(20), 5_000_000_000n] }, digits)!], [[USDC, 20], [NOBODY, 5]]);
  assert.equal(amountsIn('8453', { tokens: [USDC, `0x${'cd'.repeat(20)}`], held: [usd(20), 1n] }, digits), undefined);
  assert.equal(amountsIn('8453', { tokens: [USDC, NOBODY] }, digits), undefined, 'kein Knoten hat es gesagt');
});

test('numbers of a pool only the chain knows: at the prices of the market, nothing where one is missing', () => {
  const [priceOf, symbolOf] = [(token: string) => coins.get(token)?.usd, (token: string) => (token === WETH ? 'WETH' : undefined)];
  const numbers = countedNumbers(new Map([[WETH, 1.5], [USDC, 20]]), priceOf, symbolOf)!;
  assert.deepEqual([numbers.tvlUsd, numbers.knownUsd, numbers.volumeUsd1d, numbers.gecko], [3_020, 3_020, 0, true]);
  assert.deepEqual([...numbers.symbols], [[WETH, 'WETH'], [USDC, '']]);
  assert.deepEqual([...numbers.prices!], [[WETH, 2_000], [USDC, 1]]);
  assert.equal(countedNumbers(new Map([[EURO, 5], [USDC, 20]]), priceOf, symbolOf), undefined);
});

test('the count of a chain: what is listed and why the rest is not', () => {
  const tally = new Tally();
  tally.listed('1');
  tally.listed('1');
  tally.out('1', 'Hook zu teuer', 9_000);
  for (const dollars of [1_000, 2_000]) tally.out('1', 'unbekannter Token', dollars);
  tally.out('10', 'unbekannter Token', 100_000);
  assert.deepEqual(tally.chain('1'), { listed: 2, out: [{ reason: 'unbekannter Token', count: 2, usd: 3_000 }, { reason: 'Hook zu teuer', count: 1, usd: 9_000 }] });
  assert.deepEqual(tally.reasons(), [{ reason: 'unbekannter Token', count: 3, usd: 103_000 }, { reason: 'Hook zu teuer', count: 1, usd: 9_000 }]);
  assert.deepEqual(tally.ids(), ['1', '10']);
});
