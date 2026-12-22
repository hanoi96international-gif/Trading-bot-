// What staked SOL yields (src/solana/staking.ts), from entries as DefiLlama lists them (22.12.2026, shortened).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { YieldPool } from '../src/pools.ts';
import { isSolanaAddress } from '../src/solana/base.ts';
import { SOL_STAKE_TOKENS, solStaking } from '../src/solana/staking.ts';

const entry = (project: string, symbol: string, apy: number, apyMean30d: number | null, tvlUsd: number, chain = 'Solana') =>
  ({ pool: `${project}-${symbol}`, project, symbol, chain, apy, apyMean30d, tvlUsd, exposure: 'single' }) as unknown as YieldPool;

test('staked SOL: the known tokens with their 30-day mean, the best first', () => {
  const list = [
    entry('jito-liquid-staking', 'JITOSOL', 4.88, 4.97, 566_000_000),
    entry('jupiter-staked-sol', 'JUPSOL', 5.23, 5.22, 278_000_000),
    // no mean yet: the yield of today
    entry('phantom-sol', 'PSOL', 5.53, null, 96_000_000),
    // lent out, not staked; another chain; a mistake of the source
    entry('kamino-lend', 'JITOSOL', 0, 0, 61_000_000),
    entry('marinade-liquid-staking', 'MSOL', 5, 5, 125_000_000, 'Ethereum'),
    entry('blazestake', 'BSOL', 480, 480, 50_000_000),
  ];
  assert.deepEqual(
    solStaking(list).map((token) => [token.symbol, token.apy]),
    [
      ['PSOL', 5.53],
      ['JupSOL', 5.22],
      ['JitoSOL', 4.97],
    ],
  );
  assert.deepEqual(solStaking([]), []);
});

test('every staking token has a valid mint of its own', () => {
  assert.ok(SOL_STAKE_TOKENS.every((token) => isSolanaAddress(token.mint)));
  assert.equal(new Set(SOL_STAKE_TOKENS.map((token) => token.mint)).size, SOL_STAKE_TOKENS.length);
});
