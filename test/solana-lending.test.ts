import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseLend } from '../src/solana/lending.ts';
import { SOLANA_DOLLARS } from '../src/app/solana-positions.ts';

// the real answer of lite-api.jup.ag/lend/v1/earn/tokens (22.12.2026, shortened to the fields read)
const answer = JSON.parse(readFileSync(new URL('./fixtures/jupiter-lend.json', import.meta.url), 'utf8')) as Record<string, unknown>[];

test('Jupiter Lend: only the dollars asked for, the best rate first, sizes in whole tokens', () => {
  const lend = parseLend(answer, SOLANA_DOLLARS);
  assert.deepEqual(lend.map((entry) => entry.assetSymbol), ['USDG', 'USDC', 'USDT']);
  const usdc = lend[1]!;
  assert.equal(usdc.mint, '9BEcn9aPEmhSPbPQeFGjidRiEKki46fVQDyPpSQXPA2D');
  assert.ok(usdc.apy > 3 && usdc.apy < 6 && usdc.rewardApy < usdc.apy);
  assert.ok(usdc.total > 300e6 && usdc.withdrawable < usdc.total);
  // a share is worth what the deposits are worth per share
  const raw = answer.find((entry) => entry.symbol === 'jlUSDC')!;
  assert.ok(Math.abs(usdc.sharePrice - Number(raw.totalAssets) / Number(raw.totalSupply)) < 1e-4);
});

test('Jupiter Lend: nonsense stays out', () => {
  assert.deepEqual(parseLend({ error: 'x' }, SOLANA_DOLLARS), []);
  const usdc = answer.find((entry) => entry.symbol === 'jlUSDC')!;
  assert.equal(parseLend([{ ...usdc, totalRate: '99999' }, { ...usdc, totalRate: '0' }, { ...usdc, asset: undefined }, null], SOLANA_DOLLARS).length, 0);
});
