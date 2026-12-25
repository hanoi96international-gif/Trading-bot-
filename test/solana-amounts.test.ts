// "Max" on Solana writes what the wallet holds, digit for digit, and reads it back as exactly that.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allOf } from '../src/app/solana-ui.ts';
import { rawAmount } from '../src/app/solana-wallet.ts';

const holding = (amount: bigint, decimals: number, scale = 1) => ({ amount, decimals, uiAmount: (Number(amount) / 10 ** decimals) * scale });

test('all of a balance: also dust and large amounts, and never more than there is', () => {
  for (const [amount, decimals, text] of [
    [1n, 9, '0,000000001'],
    [123_456_789_123_456n, 6, '123456789,123456'],
    [100_000_000n, 6, '100'],
    [1_234_000n, 6, '1,234'],
    [7n, 0, '7'],
  ] as const) {
    const held = holding(amount, decimals);
    assert.equal(allOf(held), text);
    assert.equal(rawAmount(allOf(held), held), amount);
  }
  const scaled = holding(123_456_789n, 8, 1.0123);
  const raw = rawAmount(allOf(scaled), scaled);
  assert.ok(raw <= scaled.amount && scaled.amount - raw < 5n, String(raw));
});

test('an unclear amount is asked back on Solana too', () => {
  assert.throws(() => rawAmount('1.000', holding(10n ** 12n, 6)), /kann zweierlei heißen/);
});
