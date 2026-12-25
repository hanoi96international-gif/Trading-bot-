import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inDollars } from '../src/app/dollar-view.ts';
import type { PositionView } from '../src/rebalancer.ts';

const view = (patch: Partial<PositionView>): PositionView => ({ token0: 'WETH', token1: 'USDC', price: 3000, amount0: 1, amount1: 500, unit: 'USDC', totalValue: 3500, ...patch }) as PositionView;

test('a position without dollar prices counts its stablecoin as a dollar, whichever side it is on', () => {
  const last = inDollars(view({}));
  assert.deepEqual([last.usd0, last.usd1, last.unit, last.totalValue], [3000, 1, 'USD', 3500]);
  // USDC first: the pool's price is WETH per USDC, the value was counted in WETH
  const first = inDollars(view({ token0: 'USDC', token1: 'WETH', price: 1 / 3000, unit: 'WETH', totalValue: 2 }));
  assert.equal(first.usd0, 1);
  assert.ok(Math.abs(first.usd1! - 3000) < 1e-6 && Math.abs(first.totalValue! - 6000) < 1e-6);
});

test('real prices stay, and a pair without a stablecoin stays as it is', () => {
  const real = view({ unit: 'USD', usd0: 2990, usd1: 0.9995, totalValue: 3489.75 });
  assert.equal(inDollars(real), real);
  const coins = view({ token1: 'AERO', price: 6000, unit: 'AERO' });
  assert.equal(inDollars(coins), coins);
  const none = view({ price: 0 });
  assert.equal(inDollars(none), none);
});
