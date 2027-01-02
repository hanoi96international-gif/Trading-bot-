// What the swap of a rebalance may cost (src/swap-guard.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardedSlippage, isSteadyPair, swapCost, swapDoubt, swapLimit } from '../src/swap-guard.ts';

const USDC = { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', symbol: 'USDC' };
const EURC = { address: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42', symbol: 'EURC' };
const WETH = { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH' };

test('two coins of currencies are a steady pair, by their address', () => {
  assert.equal(isSteadyPair('8453', USDC, EURC), true);
  assert.equal(isSteadyPair('8453', USDC, WETH), false);
  assert.equal(isSteadyPair('8453', USDC, { address: '0x1111111111111111111111111111111111111111', symbol: 'USDT' }), false, 'der Name allein zählt nicht');
});

test('a swap of stablecoins may cost the fee and a tenth of a percent, of a high fee only a part, never what a thin pool takes', () => {
  assert.ok(Math.abs(swapLimit(true, 100).most - 0.0011) < 1e-12);
  assert.ok(Math.abs(swapLimit(true, 500).most - 0.0015) < 1e-12);
  assert.ok(Math.abs(swapLimit(true, 10_000).most - 0.0025) < 1e-12, 'ein 1-%-Pool macht den Tausch von Dollar nicht erlaubt');
  assert.ok(Math.abs(swapLimit(false, 3_000).most - 0.008) < 1e-12);
  assert.ok(Math.abs(swapLimit(false, 0x800000).most - 0.005) < 1e-12, 'das Zeichen für eine bewegliche Gebühr ist keine');
  // measured on 2 January 2027 with some 375 $: deep pools 0.01 to 0.07 %, thin ones 1 % and more
  const limit = swapLimit(true, 100);
  assert.equal(swapDoubt(0.0006, limit), undefined);
  assert.deepEqual(swapDoubt(swapCost(1000, 990.3), limit), { text: 'Der Tausch würde gerade 0,97 % kosten (Price Impact und Gebühr), höchstens 0,11 % sind erlaubt' });
  assert.match(swapDoubt(swapCost(1000, 0), limit)!.text, /gerade fast alles kosten/);
  assert.match(swapDoubt(NaN, limit)!.text, /kosten/, 'was sich nicht rechnen lässt, ist nicht erlaubt');
  assert.match(swapDoubt(swapCost(0, 5), limit)!.text, /kosten/);
});

test('others give clearly more than the pool: somebody pushed its price, only said of steady pairs', () => {
  assert.equal(swapDoubt(-0.003, swapLimit(true, 100)), undefined);
  assert.deepEqual(swapDoubt(-0.01, swapLimit(true, 100)), { text: 'Der Preis im Pool liegt 1,0 % neben dem, was andere zahlen' });
  assert.equal(swapDoubt(-0.01, swapLimit(false, 500)), undefined);
});

test('the slippage of a steady pair ends where the swap would be too dear, that of others stays the chosen one', () => {
  const limit = swapLimit(true, 100);
  assert.ok(Math.abs(guardedSlippage(0.0002, limit, 0.5) - 0.14) < 1e-9);
  assert.ok(Math.abs(guardedSlippage(-0.0005, limit, 0.5) - 0.16) < 1e-9);
  assert.ok(Math.abs(guardedSlippage(0.0011, limit, 0.5) - 0.05) < 1e-9);
  assert.equal(guardedSlippage(0.0002, limit, 0.01), 0.01);
  assert.equal(guardedSlippage(0.0002, swapLimit(false, 500), 0.5), 0.5);
});
