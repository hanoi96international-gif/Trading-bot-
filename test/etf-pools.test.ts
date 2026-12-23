import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fundPools, fundsListed, sp500Funds, worldAsked } from '../src/etf-pools.ts';
import type { FinderPool } from '../src/pools.ts';
import { RWA_TOKENS, type RwaToken, rankRwa } from '../src/rwa.ts';

const token = (id: string, overrides: Partial<RwaToken>): RwaToken => ({ id, symbol: id.toUpperCase(), name: id, kind: 'usa', issuer: 'ondo', chains: [], ...overrides }) as RwaToken;
const pool = (id: string, overrides: Partial<FinderPool>): FinderPool =>
  ({ id, chain: 'Base', chainId: '8453', project: 'uniswap-v3', dex: 'Uniswap V3', pair: 'SPY/USDC', categories: ['etf'], kind: 'ETF/USD', tvlUsd: 500_000, apy: 10, bot: 'uniswap-v3', url: '', ...overrides }) as FinderPool;

test('ETF pools by APR: funds only without a choice, each pool once, the best first, by chain', () => {
  const spy = token('spy', { ticker: 'SPY' });
  const share = token('nvda', { kind: 'stock', ticker: 'NVDA' });
  const paxg = token('paxg', { kind: 'gold' });
  const gld = token('gld', { kind: 'gold', ticker: 'GLD' });
  const all = [spy, share, paxg, gld];
  assert.deepEqual(fundsListed(all, 'all', '').map((entry) => entry.id), ['spy', 'gld']);
  assert.equal(fundsListed(all, 'all', 'quanten').length, 4, 'a search takes all it finds');
  assert.equal(fundsListed(all, 'metals', undefined).length, 4);
  const both = pool('both', { apy: 50 });
  const pools: Record<string, FinderPool[]> = { spy: [pool('low', { apy: 5 }), both], gld: [both, pool('sol', { apy: 80, chainId: undefined, bot: undefined, solana: 'orca' }), pool('tiny', { apy: 900, tvlUsd: 100 })] };
  const found = fundPools([spy, gld], (entry) => pools[entry.id] ?? []);
  assert.deepEqual(found.map((entry) => [entry.pool.id, entry.token.id]), [['sol', 'gld'], ['both', 'spy'], ['low', 'spy']]);
  assert.deepEqual(fundPools([spy, gld], (entry) => pools[entry.id] ?? [], (entry) => entry.chainId === '8453').map((entry) => entry.pool.id), ['both', 'low']);
});

test('no pool on a world fund: the S&P 500 stands in for it', () => {
  const urth = token('urth', { kind: 'world', ticker: 'URTH' });
  const spy = token('spy', { ticker: 'SPY' });
  const lever = token('spyl', { ticker: 'SPY', leverage: 3 });
  assert.ok(worldAsked([], 'world') && worldAsked([urth], 'all'));
  assert.ok(!worldAsked([urth, spy], 'all') && !worldAsked([], 'all'));
  assert.deepEqual(sp500Funds([urth, spy, lever]).map((entry) => entry.id), ['spy']);
  assert.ok(sp500Funds(RWA_TOKENS).length >= 3);
});

test('the words "Künstliche Intelligenz" and "Quanten" find the baskets and funds on them', () => {
  const symbols = (query: string) => rankRwa({ group: 'all', tradableOnly: false, sort: 'liquidity', query }, new Map()).map((entry) => entry.token.symbol);
  const ai = symbols('Künstliche Intelligenz');
  for (const symbol of ['FRONTIER', 'gAIX', 'BUILDOUT']) assert.ok(ai.includes(symbol), symbol);
  assert.ok(symbols('Quanten').includes('QUANTUM'));
});
