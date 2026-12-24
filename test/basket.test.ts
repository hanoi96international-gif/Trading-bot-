// The basket of a savings plan: shares, amounts and how it stands.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { basketProblem, basketStand, buyShares, evenWeight, splitAmount } from '../src/basket.ts';

const parts = (...weights: number[]) => weights.map((weight, index) => ({ token: `0x${index}`, weight }));

test('Korb: gleiche Anteile und eigene, bei 100 %', () => {
  assert.equal(basketProblem(parts(evenWeight(3), evenWeight(3), evenWeight(3)), 'usdc'), undefined);
  assert.equal(basketProblem(parts(60, 20, 20), 'usdc'), undefined);
  assert.equal(basketProblem(parts(33.3, 33.3, 33.3), 'usdc'), undefined, 'gerundet getippt');
  assert.match(basketProblem(parts(60, 20), 'usdc')!, /80 % statt 100 %/);
  assert.match(basketProblem(parts(100), 'usdc')!, /mindestens 2/);
  assert.match(basketProblem(parts(99.5, 0.5), 'usdc')!, /mindestens 1 %/);
  assert.match(basketProblem([{ token: '0xA', weight: 50 }, { token: '0xa', weight: 50 }], 'usdc')!, /zweimal/);
  assert.match(basketProblem(parts(50, 50), '0x1')!, /nicht zahlen/);
  assert.match(basketProblem(Array.from({ length: 13 }, (_, i) => ({ token: `${i}`, weight: 100 / 13 })), 'usdc')!, /höchstens 12/);
});

test('Korb: ein Kauf geht ganz auf, auch mit ungeraden Anteilen', () => {
  for (const weights of [[1, 1, 1], [60, 20, 20], [7, 13, 80]]) {
    const amounts = splitAmount(100_000_001n, buyShares(parts(...weights)));
    assert.equal(amounts.reduce((sum, amount) => sum + amount, 0n), 100_000_001n);
  }
  assert.deepEqual(splitAmount(100n, [0.6, 0, 0.4]), [60n, 0n, 40n]);
  assert.deepEqual(splitAmount(100n, [1, 0]), [100n, 0n], 'der Rest geht nie an einen Token ohne Anteil');
});

test('Korb: „Aufteilung halten“ kauft, was zurückliegt, und verkauft nie', () => {
  // 60/40 wanted; it holds 90 of the first and 10 of the second, 20 come in: all of it goes to the second
  assert.deepEqual(buyShares(parts(60, 40), [90, 10], 20), [0, 1]);
  // on target it buys by the shares
  const even = buyShares(parts(60, 40), [60, 40], 10);
  assert.ok(Math.abs(even[0]! - 0.6) < 1e-9 && Math.abs(even[1]! - 0.4) < 1e-9);
  // a missing price: the plain shares, no guess
  assert.deepEqual(buyShares(parts(60, 40), [90, undefined], 20), [0.6, 0.4]);
  // the first buy of an empty basket
  assert.deepEqual(buyShares(parts(60, 40), [0, 0], 100), [0.6, 0.4]);
});

test('Korb: Stand mit Anteilen nur, wenn jeder Token einen Kurs hat', () => {
  const values = new Map([['0x0', 75], ['0x1', 25]]);
  assert.deepEqual(basketStand(parts(60, 40), (token) => values.get(token)).map((part) => part.share), [75, 25]);
  assert.deepEqual(basketStand(parts(60, 40), (token) => (token === '0x0' ? 75 : undefined)).map((part) => part.share), [undefined, undefined]);
});
