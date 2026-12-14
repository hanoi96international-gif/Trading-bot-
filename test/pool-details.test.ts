import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PoolDetailsClient, addressIn, parseDetails } from '../src/app/pool-details.ts';

const ADDRESS = '0x4A7af46bC8aBc00048c6c7920a1488DAF568366c';

test('parseDetails: link of the pool and the address from the old id', () => {
  const answer = {
    status: 'success',
    data: [{ pool: 'uuid', url: `https://app.aero.xyz/pools/8453-${ADDRESS}`, pool_old: `${ADDRESS.toLowerCase()}-base` }],
  };
  assert.deepEqual(parseDetails(answer), { url: `https://app.aero.xyz/pools/8453-${ADDRESS}`, address: ADDRESS.toLowerCase() });
  // the address from the link if the old id has none (Morpho: "morpho-vault-v2-0x…-base" has one, a token list not)
  assert.equal(parseDetails({ data: [{ url: `https://app.morpho.org/base/vault/${ADDRESS}`, pool_old: 'USDC-WETH' }] }).address, ADDRESS);
  assert.deepEqual(parseDetails({ data: [] }), {});
  assert.deepEqual(parseDetails(undefined), {});
  // only https links
  assert.equal(parseDetails({ data: [{ url: 'javascript:alert(1)' }] }).url, undefined);
  assert.equal(parseDetails({ data: [{ url: 'http://example.org/pool' }] }).url, undefined);
  assert.equal(parseDetails({ data: [{ url: 42 }] }).url, undefined);
});

test('addressIn: a 20-byte address, not the start of a longer id', () => {
  assert.equal(addressIn(`morpho-vault-v2-${ADDRESS}-base`), ADDRESS);
  assert.equal(addressIn(`ethereum_${ADDRESS}`), ADDRESS);
  // Morpho market ids and Uniswap V4 pool ids are 32 bytes
  assert.equal(addressIn(`https://app.morpho.org/base/market/0x${'ab'.repeat(32)}`), undefined);
  assert.equal(addressIn('USDC'), undefined);
  assert.equal(addressIn(null), undefined);
});

test('PoolDetailsClient: asks once per pool, a failure again at the next tap', async () => {
  const urls: string[] = [];
  let fail = true;
  const client = new PoolDetailsClient(async (request) => {
    urls.push(request.url);
    if (fail) return { status: 500, body: '' };
    return { status: 200, body: JSON.stringify({ data: [{ url: 'https://app.uniswap.org/explore/pools/base/0x1' }] }) };
  });
  await assert.rejects(client.details('747c1d2a-c668-4682-b9f9-296708a3dd90'), /DefiLlama/);
  fail = false;
  const first = await client.details('747c1d2a-c668-4682-b9f9-296708a3dd90');
  const second = await client.details('747c1d2a-c668-4682-b9f9-296708a3dd90');
  assert.equal(first.url, 'https://app.uniswap.org/explore/pools/base/0x1');
  assert.equal(second, first);
  assert.deepEqual(urls, [
    'https://yields.llama.fi/poolsEnriched?pool=747c1d2a-c668-4682-b9f9-296708a3dd90',
    'https://yields.llama.fi/poolsEnriched?pool=747c1d2a-c668-4682-b9f9-296708a3dd90',
  ]);
  // odd ids are not sent
  await assert.rejects(client.details('../x?y'), /Kennung/);
  await assert.rejects(new PoolDetailsClient(undefined).details('747c1d2a-c668-4682-b9f9-296708a3dd90'), /Version der App/);
});
