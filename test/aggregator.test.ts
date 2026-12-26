import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AggregatorError, KYBER_ROUTER, KyberClient, checkRouterCall, sourceName } from '../src/app/aggregator.ts';
import { VeloraClient } from '../src/app/velora.ts';

// a real route and transaction of KyberSwap (5 USDC to O on Base, for an example address)
const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/kyber-build.json', import.meta.url), 'utf8'));
const USER = '0x03508bb71268bba25ecacc8f620e01866650532c';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const O = '0x182FA643E5f29d5EcA75e7b9CF9336A3fe4620b2';
const DATA: string = FIXTURE.build.data.data;
const MIN = 4713922618969053408n; // what the transaction enforces (0.5 % below the quote)
const expect = { tokenIn: USDC, tokenOut: O, amountIn: 5_000_000n, recipient: USER, minOut: MIN };

test('a real KyberSwap transaction passes the checks and gives its minimum', () => {
  assert.equal(checkRouterCall(DATA, 0n, expect), MIN);
  assert.equal(checkRouterCall(DATA, 0n, { ...expect, minOut: MIN - 1000n }), MIN);
});

test('a transaction that does not match is refused', () => {
  const cases: [string, Parameters<typeof checkRouterCall>, RegExp][] = [
    ['other receiver', [DATA, 0n, { ...expect, recipient: '0x000000000000000000000000000000000000dEaD' }], /andere Adresse/],
    ['other amount', [DATA, 0n, { ...expect, amountIn: 6_000_000n }], /anderen Betrag/],
    ['other token', [DATA, 0n, { ...expect, tokenOut: USDC }], /andere Token/],
    ['gas coin instead of USDC', [DATA, 0n, { ...expect, tokenIn: undefined }], /andere Token/],
    ['coin sent with a token swap', [DATA, 1n, expect], /Coin-Betrag/],
    ['minimum below the agreed one', [DATA, 0n, { ...expect, minOut: MIN + 1n }], /schlechter als das Minimum/],
    ['something else', ['0x095ea7b3', 0n, expect], /unbekannte Transaktion/],
  ];
  for (const [name, args, message] of cases) {
    assert.throws(() => checkRouterCall(...args), (error: unknown) => error instanceof AggregatorError && message.test(error.message), name);
  }
});

test('route and build through the client, with the router checked', async () => {
  const calls: { method: string; url: string; headers?: Record<string, string> }[] = [];
  const client = new KyberClient(async (request) => {
    calls.push(request);
    return { status: 200, body: JSON.stringify(request.method === 'GET' ? FIXTURE.route : FIXTURE.build) };
  });
  assert.equal(client.supports('8453'), true);
  assert.equal(client.supports('57073'), false, 'Ink: not served by KyberSwap');
  const route = await client.route('8453', USDC, O, 5_000_000n);
  assert.ok(route && route.amountOut > MIN);
  assert.ok(route.sources.length > 0);
  assert.match(calls[0]!.url, /^https:\/\/aggregator-api\.kyberswap\.com\/base\/api\/v1\/routes\?tokenIn=0x833589/);
  assert.equal(calls[0]!.headers?.['x-client-id'], 'conan-money');
  const tx = await client.build(route, expect, 0.5, 2_000_000_000n);
  assert.equal(tx.to, KYBER_ROUTER);
  assert.equal(tx.minOut, MIN);
  assert.equal(calls[1]!.method, 'POST');
  assert.equal(JSON.parse((calls[1] as { body?: string }).body!).slippageTolerance, 50);
  // a route for another amount (or a router KyberSwap never used) is not taken
  assert.equal(await client.route('8453', USDC, O, 4_000_000n), undefined);
  const strange = new KyberClient(async () => ({ status: 200, body: JSON.stringify({ ...FIXTURE.route, data: { ...FIXTURE.route.data, routerAddress: USDC } }) }));
  await assert.rejects(strange.route('8453', USDC, O, 5_000_000n), /unbekannten Router/);
  assert.equal(sourceName('uniswap-v3'), 'Uniswap V3');
});

test('KyberSwap und Velora: „zu viele Anfragen“ oder eine Störung heißt nicht „kein Weg“', async () => {
  for (const status of [403, 429, 500, 503]) {
    const answer = async () => ({ status, body: '{"code":4030,"message":"Forbidden"}' });
    await assert.rejects(new KyberClient(answer).route('8453', undefined, USDC, 1n), new RegExp(`KyberSwap antwortet mit HTTP ${status}`));
    await assert.rejects(new VeloraClient(answer).route('8453', undefined, USDC, 1n, { in: 18, out: 6 }), new RegExp(`Velora antwortet mit HTTP ${status}`));
  }
  const none = new KyberClient(async () => ({ status: 400, body: '{"code":4008,"message":"route not found"}' }));
  assert.equal(await none.route('8453', undefined, USDC, 1n), undefined);
});
