import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type HomeToken, homeRows, placesText, rowsUsd } from '../src/app/home-tokens.ts';

const token = (symbol: string, place: string, amount: number, usd?: number, coin?: string): HomeToken => ({
  symbol,
  place,
  amount,
  usd,
  coin,
  avatar: () => undefined as never,
  open: () => undefined,
});

test('the same coin on several chains is one line with the sum, the biggest place first', () => {
  const rows = homeRows([token('USDC', 'Solana', 75, 75, 'USDC'), token('ETH', 'Base', 1, 3000, 'ETH'), token('USDC', 'Base', 1000, 1000, 'USDC'), token('USDC', 'Arbitrum', 10, 10, 'USDC')]);
  assert.deepEqual(rows.map((row) => [row.tokens[0]!.symbol, row.amount, row.usd]), [['ETH', 1, 3000], ['USDC', 1085, 1085]]);
  assert.equal(placesText(rows[1]!.tokens), 'Base, Solana, Arbitrum');
  assert.equal(rowsUsd(rows), 4085);
});

test('a token that only calls itself USDC keeps a line of its own', () => {
  const rows = homeRows([token('USDC', 'Base', 1000, 1000, 'USDC'), token('USDC', 'Base', 5_000_000), token('USDC', 'HyperCore Perps', 600, 600)]);
  assert.deepEqual(rows.map((row) => [row.tokens.length, row.usd]), [[1, 1000], [1, 600], [1, undefined]]);
});

test('without any price a line has no worth, and the list says so', () => {
  const rows = homeRows([token('HYPE', 'HyperEVM', 2, undefined, 'HYPE'), token('HYPE', 'HyperCore', 1, undefined, 'HYPE')]);
  assert.deepEqual([rows.length, rows[0]!.amount, rows[0]!.usd, rowsUsd(rows)], [1, 3, undefined, undefined]);
  // one of them has a price: the line counts it (and says "über")
  assert.equal(homeRows([token('HYPE', 'HyperEVM', 2, undefined, 'HYPE'), token('HYPE', 'HyperCore', 1, 30, 'HYPE')])[0]!.usd, 30);
});

test('many chains are counted, not listed', () => {
  const places = ['Base', 'Ethereum', 'Arbitrum', 'OP Mainnet', 'Ink'];
  assert.equal(placesText(places.map((place, i) => token('ETH', place, 1, 10 - i, 'ETH'))), 'Base, Ethereum und 3 weitere');
});
