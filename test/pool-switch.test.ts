import assert from 'node:assert/strict';
import test from 'node:test';
import { type YieldPool, finderPools } from '../src/pools.ts';
import {
  SWITCH_HOLD_MS,
  moveAmounts,
  switchCandidate,
  switchEconomics,
  switchHeld,
} from '../src/pool-switch.ts';

const WETH = '0x4200000000000000000000000000000000000006';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const pair = [WETH, USDC.toLowerCase()];

const pool = (overrides: Partial<YieldPool>): YieldPool => ({
  pool: 'id',
  chain: 'Base',
  project: 'uniswap-v3',
  symbol: 'WETH-USDC',
  tvlUsd: 1_000_000,
  apy: 20,
  apyBase: 20,
  exposure: 'multi',
  count: 100,
  underlyingTokens: pair,
  ...overrides,
});

const pools = finderPools([
  pool({ pool: 'uni30', poolMeta: '0.3%', apy: 18, apyMean30d: 20 }),
  pool({ pool: 'uni05', poolMeta: '0.05%', apy: 30, apyMean30d: 32 }),
  // more, but too little money in it
  pool({ pool: 'thin', project: 'pancakeswap-amm-v3', poolMeta: '0.01%', apy: 90, apyMean30d: 90, tvlUsd: 100_000 }),
]);
const ref = { chainId: '8453', tokens: [USDC, WETH], dex: 'uniswap-v3' as const, fee: 3000 };

test('pool switch: the better pool needs a quarter and the points more, and enough TVL', () => {
  const found = switchCandidate(pools, ref);
  assert.equal(found?.current.id, 'uni30');
  assert.equal(found?.better.id, 'uni05');
  assert.equal(found?.currentApr, 20);
  assert.equal(found?.betterApr, 32);
  // 12 points more are not enough when 15 are asked for
  assert.equal(switchCandidate(pools, ref, 15), undefined);
  // from the better pool nothing is better (the thin one has too little in it)
  assert.equal(switchCandidate(pools, { ...ref, fee: 500 }), undefined);
  // the finder does not know the position's pool: nothing to compare
  assert.equal(switchCandidate(pools, { ...ref, fee: 10_000 }), undefined);
});

test('pool switch: a month of the gain must pay the move three times', () => {
  // 5.000 $ from 20 % to 32 %: 50 $ a month; gas 1 $ and half the value swapped at 0,05 % (+0,05 % impact): 3,50 $
  const good = switchEconomics(5000, 20, 32, 1, 500);
  assert.equal(Math.round(good.gainMonthUsd * 100) / 100, 50);
  assert.equal(Math.round(good.costUsd * 100) / 100, 3.5);
  assert.equal(good.pays, true);
  // 300 $ on Ethereum (gas 20 $): 3 $ a month do not pay 20 $
  const small = switchEconomics(300, 20, 32, 20, 500);
  assert.equal(small.pays, false);
  // no fee known: 0,3 % is assumed
  assert.equal(Math.round(switchEconomics(1000, 10, 40, 0).costUsd * 100) / 100, 1.75);
  // less APR there: no gain
  assert.equal(switchEconomics(1000, 40, 10, 0, 500).gainMonthUsd, 0);
});

test('pool switch: the other pool must stay the better one for a day', () => {
  const start = 1_000_000;
  const first = switchHeld({}, 'uni05', start);
  assert.deepEqual(first, { betterId: 'uni05', betterSince: start, held: false });
  const later = switchHeld(first, 'uni05', start + SWITCH_HOLD_MS - 1);
  assert.equal(later.held, false);
  assert.equal(switchHeld(first, 'uni05', start + SWITCH_HOLD_MS).held, true);
  // another pool starts the clock again, none forgets it
  assert.deepEqual(switchHeld(first, 'aero', start + SWITCH_HOLD_MS), { betterId: 'aero', betterSince: start + SWITCH_HOLD_MS, held: false });
  assert.deepEqual(switchHeld(first, undefined, start), { betterId: undefined, betterSince: undefined, held: false });
});

test('pool switch: the new position takes what the exit paid, never other money of the wallet', () => {
  // 1 WETH + 3.000 USDC paid; the wallet holds more of both: only what was paid
  const price = 3000 * 1e6 / 1e18; // raw USDC per raw WETH
  const full = moveAmounts(10n ** 18n, 3000n * 10n ** 6n, 5n * 10n ** 18n, 9000n * 10n ** 6n, price);
  assert.deepEqual(full, { amount0: 10n ** 18n, amount1: 3000n * 10n ** 6n });
  // an earlier try swapped 0,2 WETH into 600 USDC: the WETH missing is made up with USDC at the price (1 % room)
  const after = moveAmounts(10n ** 18n, 3000n * 10n ** 6n, 8n * 10n ** 17n, 3600n * 10n ** 6n, price);
  assert.equal(after.amount0, 8n * 10n ** 17n);
  assert.ok(after.amount1 > 3599n * 10n ** 6n && after.amount1 <= 3600n * 10n ** 6n, String(after.amount1));
  // without a price nothing is made up
  assert.deepEqual(moveAmounts(10n ** 18n, 0n, 5n * 10n ** 17n, 10n ** 9n, undefined), { amount0: 5n * 10n ** 17n, amount1: 0n });
  // the other way round: USDC spent, WETH made up within the balance
  const back = moveAmounts(0n, 3000n * 10n ** 6n, 2n * 10n ** 18n, 1500n * 10n ** 6n, price);
  assert.equal(back.amount1, 1500n * 10n ** 6n);
  assert.ok(back.amount0 > 4n * 10n ** 17n && back.amount0 < 6n * 10n ** 17n, String(back.amount0));
});
