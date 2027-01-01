import assert from 'node:assert/strict';
import test from 'node:test';
import { rangeShare } from '../src/math.ts';

// price 1 (raw units), range ±10 %: sqrt of the bounds
const sqrtA = Math.sqrt(0.9);
const sqrtB = Math.sqrt(1.1);

test('rangeShare: the position takes all of a budget in the ratio of the range, little of a one-sided one', () => {
  // amounts per unit of liquidity at price 1
  const per0 = 1 - 1 / sqrtB;
  const per1 = 1 - sqrtA;
  assert.ok(Math.abs(rangeShare(per0 * 1000, per1 * 1000, 1, sqrtA, sqrtB) - 1) < 1e-9, 'im Verhältnis: alles');
  assert.equal(rangeShare(0, 1000, 1, sqrtA, sqrtB), 0, 'nur ein Token: nichts');
  // a tenth of the right amount of token0: liquidity 100 of 1000, (per0 + per1) / (per0 + 10 per1) of the value
  const share = rangeShare(per0 * 100, per1 * 1000, 1, sqrtA, sqrtB);
  assert.ok(Math.abs(share - (per0 + per1) / (per0 + 10 * per1)) < 1e-9, String(share));
  // nothing to put in
  assert.equal(rangeShare(0, 0, 1, sqrtA, sqrtB), 1);
});

test('wayNote: explains a way taken that brings fewer tokens than another one (its gas costs less)', async () => {
  const { wayNote } = await import('../src/app/trader.ts');
  // 18 decimals, ETH at 1.500 $: KyberSwap brings 0,0000004 ETH more, but its gas costs 0,0000008 ETH more
  const quotes = [
    { id: 'velora', via: 'velora' as const, label: 'Velora', amountOut: 993_879_000_000_000n, net: 992_879_000_000_000n, gasUsd: 0.0015, best: true, chosen: true },
    { id: 'pool:pancake-v3:0x1', via: 'pool' as const, label: 'PancakeSwap V3 0,01 %', amountOut: 993_925_000_000_000n, net: 992_525_000_000_000n, gasUsd: 0.0021, best: false, chosen: false },
    { id: 'kyberswap', via: 'kyberswap' as const, label: 'KyberSwap', amountOut: 994_279_000_000_000n, net: 992_479_000_000_000n, gasUsd: 0.0027, best: false, chosen: false },
  ];
  const note = wayNote(quotes, 18, 'ETH', 1500);
  assert.equal(note, 'Velora bringt nach Abzug des Gases am meisten: KyberSwap gibt 0,0006 $ mehr, sein Gas kostet aber 0,0012 $ mehr.');
  // without a price of the token bought: in the token
  assert.equal(
    wayNote(quotes, 18, 'ETH'),
    'Velora bringt nach Abzug des Gases am meisten: KyberSwap gibt 0,0000004 ETH mehr, sein Gas kostet aber 0,0000008 ETH mehr.',
  );
  // the way taken brings the most anyway, or the gas was not weighed: nothing to explain
  assert.equal(wayNote([{ ...quotes[2]!, best: true }, { ...quotes[0]!, best: false }], 18, 'ETH', 1500), undefined);
  assert.equal(wayNote(quotes.map((quote) => ({ ...quote, net: undefined })), 18, 'ETH', 1500), undefined);
  // a way without an answer does not count
  assert.equal(wayNote([quotes[0]!, { id: 'kyberswap', via: 'kyberswap' as const, label: 'KyberSwap', error: 'kein Weg', best: false, chosen: false }], 18, 'ETH', 1500), undefined);
});
