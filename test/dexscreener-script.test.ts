import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error a script without types
import { dexscreenerTokens } from '../scripts/dexscreener.mjs';
import { knownStables } from '../src/prices.ts';

const USDC = knownStables('1')[0]!;
const at = (pair: string) => `0x${pair.repeat(20)}`;

interface Counted {
  liquidity: number;
  known: number;
  proven: number;
}

/** A pool as DexScreener writes it (USDA/USDC on Base, 1 January 2027: 500 million of its maker's coins against 4 USDC). */
const pool = (pairAddress: string, token: string, other: string, base: number, quote: number, usd: number) => ({
  chainId: 'ethereum',
  dexId: 'uniswap',
  labels: ['v4'],
  pairAddress,
  baseToken: { address: token, name: 'Atlantis USD', symbol: 'USDA' },
  quoteToken: { address: other, name: 'USD Coin', symbol: 'USDC' },
  priceNative: '0.9999',
  priceUsd: '0.9999',
  liquidity: { usd, base, quote },
  volume: { h24: 24.82 },
});

test('a coin its maker alone put into a pool has next to nothing in it, whatever the sum says', async () => {
  const [bait, sound] = [at('a1'), at('a2')];
  const answers: Record<string, unknown[]> = { [bait]: [pool(at('b1'), bait, USDC, 500_009_993, 4, 499_960_427)], [sound]: [pool(at('b2'), sound, USDC, 60_000, 50_000, 110_000)] };
  const cached = async (_name: string, url: string) => url.split('/').pop()!.split(',').flatMap((address) => answers[address] ?? []);
  const tokens = (await dexscreenerTokens(cached, '1', [bait, sound])) as Map<string, Counted>;
  assert.equal(Math.round(tokens.get(bait)!.liquidity), 499_960_427);
  assert.ok(tokens.get(bait)!.proven < 100, String(tokens.get(bait)!.proven));
  assert.equal(tokens.get(sound)!.proven, 110_000);
});

test('where the first pool is enough, only one that holds both tokens is', async () => {
  const bait = at('a1');
  let asked = 0;
  const cached = async (name: string) => (name.startsWith('ds-pairs') && asked++, [pool(at('b1'), bait, USDC, 500_009_993, 4, 499_960_427)]);
  const tokens = (await dexscreenerTokens(cached, '1', [bait], undefined, 0, 25_000)) as Map<string, Counted>;
  assert.equal(asked, 1, 'its pools were looked at one by one');
  assert.ok(tokens.get(bait)!.proven < 100);
});
