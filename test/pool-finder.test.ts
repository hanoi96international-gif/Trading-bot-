import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PoolFinder } from '../src/app/pool-finder.ts';
import type { AppPlatform, ApiRequest } from '../src/app/device.ts';

const opportunities = readFileSync(new URL('./fixtures/merkl-opportunities.json', import.meta.url), 'utf8');
const BOLD = '0x5d0ed52610c76d7bf729130ce7ddc0488b2f4bd0a0db1f12adbe6a32deaff893';

function platform(asked: string[]): AppPlatform {
  const store = new Map<string, string>();
  return {
    storage: { get: (key: string) => store.get(key), set: (key: string, value: string) => void store.set(key, value), remove: (key: string) => void store.delete(key) },
    // Merkl answers, KyberSwap and the others do not
    request: async (request: ApiRequest) => {
      asked.push(request.url);
      return request.url.startsWith('https://api.merkl.xyz/') ? { status: 200, body: opportunities } : { status: 503, body: '' };
    },
  } as unknown as AppPlatform;
}

test("pool finder: Merkl's Uniswap V4 pools are checked on the chain, KyberSwap is not needed for them", async () => {
  const asked: string[] = [];
  const looked: string[] = [];
  const finder = new PoolFinder(platform(asked), () => undefined, undefined, undefined, async (chainId, poolId) => {
    looked.push(`${chainId}:${poolId}`);
    // BOLD/USDC without a hook, ETH/AUTO with one
    return poolId === BOLD ? '0x0000000000000000000000000000000000000000' : '0x0000000000000000000000000000000000000ac4';
  });
  await finder.refresh();
  assert.deepEqual(finder.state().pools.map((pool) => pool.pair).sort(), ['BOLD/USDC', 'PAXG/USDC', 'SPC/USDC']);
  assert.ok(looked.includes(`1:${BOLD}`));
  assert.equal(asked.filter((url) => url.includes('kyberswap') && url.toLowerCase().includes(BOLD)).length, 0, 'KyberSwap not asked for a pool the chain knows');

  // the chain does not know it and KyberSwap does not answer: left out, the others stay
  const without = new PoolFinder(platform([]), () => undefined, undefined, undefined, async () => {
    throw new Error('unknown pool');
  });
  await without.refresh();
  assert.deepEqual(without.state().pools.map((pool) => pool.pair).sort(), ['PAXG/USDC', 'SPC/USDC']);
});
