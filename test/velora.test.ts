import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AggregatorError } from '../src/app/aggregator.ts';
import { VELORA_AUGUSTUS, VeloraClient, checkVeloraCall } from '../src/app/velora.ts';

// a real route and transaction of Velora (0.1 WETH to USDC on Base, for an example address)
const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/velora-swap.json', import.meta.url), 'utf8'));
const USER = '0x03508bb71268bba25ecacc8f620e01866650532c';
const WETH = '0x4200000000000000000000000000000000000006';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const AMOUNT = 100_000_000_000_000_000n;
const MIN = BigInt(FIXTURE.minOut);
const QUOTED = BigInt(FIXTURE.price.priceRoute.destAmount);
const DATA: string = FIXTURE.build.data;
const expect = { tokenIn: WETH, tokenOut: USDC, amountIn: AMOUNT, recipient: USER, minOut: MIN, quoted: QUOTED };

test('a real Velora transaction passes the checks and gives its minimum', () => {
  assert.equal(checkVeloraCall(DATA, 0n, expect), MIN);
  assert.equal(checkVeloraCall(DATA, 0n, { ...expect, minOut: MIN - 1n }), MIN);
});

test('a Velora transaction that does not match is refused', () => {
  const cases: [string, Parameters<typeof checkVeloraCall>, RegExp][] = [
    ['other amount', [DATA, 0n, { ...expect, amountIn: AMOUNT + 1n }], /anderen Betrag/],
    ['other token', [DATA, 0n, { ...expect, tokenOut: WETH }], /andere Token/],
    ['gas coin instead of WETH', [DATA, 0n, { ...expect, tokenIn: undefined }], /andere Token/],
    ['coin sent with a token swap', [DATA, 1n, expect], /Coin-Betrag/],
    ['minimum above the transaction', [DATA, 0n, { ...expect, minOut: MIN + 1n }], /schlechter als das Minimum/],
    ['quote better than in the transaction', [DATA, 0n, { ...expect, quoted: QUOTED + 1n }], /schlechteren Kurs/],
    ['something else', ['0x095ea7b3', 0n, expect], /unbekannte Transaktion/],
  ];
  for (const [name, args, message] of cases) {
    assert.throws(() => checkVeloraCall(...args), (error: unknown) => error instanceof AggregatorError && message.test(error.message), name);
  }
});

test('route and build through the client, with the router checked', async () => {
  const calls: { method: string; url: string; body?: string }[] = [];
  const client = new VeloraClient(async (request) => {
    calls.push(request as { method: string; url: string; body?: string });
    return { status: 200, body: JSON.stringify(request.method === 'GET' ? FIXTURE.price : FIXTURE.build) };
  });
  assert.equal(client.supports('8453'), true);
  assert.equal(client.supports('57073'), false, 'Ink: not served');
  const route = await client.route('8453', WETH, USDC, AMOUNT, { in: 18, out: 6 });
  assert.ok(route);
  assert.equal(route.aggregator, 'velora');
  assert.equal(route.amountOut, QUOTED);
  assert.ok(route.gas > 0n);
  assert.match(calls[0]!.url, /^https:\/\/api\.paraswap\.io\/prices\/\?srcToken=0x4200/);
  assert.match(calls[0]!.url, /partner=conan-money/);
  const tx = await client.build(route, { tokenIn: WETH, tokenOut: USDC, amountIn: AMOUNT, recipient: USER, minOut: MIN }, 0.5, 2_000_000_000n);
  assert.equal(tx.to, VELORA_AUGUSTUS);
  assert.equal(tx.minOut, MIN);
  const body = JSON.parse(calls[1]!.body!);
  assert.equal(body.destAmount, MIN.toString(), 'the agreed minimum is what Augustus enforces');
  assert.equal(body.userAddress, USER);
  // another amount, or a router Velora never used, is not taken
  assert.equal(await client.route('8453', WETH, USDC, AMOUNT - 1n, { in: 18, out: 6 }), undefined);
  const strange = new VeloraClient(async () => ({
    status: 200,
    body: JSON.stringify({ priceRoute: { ...FIXTURE.price.priceRoute, contractAddress: USDC } }),
  }));
  await assert.rejects(strange.route('8453', WETH, USDC, AMOUNT, { in: 18, out: 6 }), /unbekannten Router/);
  // no route for the pair: 4xx with an error text
  const none = new VeloraClient(async () => ({ status: 400, body: JSON.stringify({ error: 'No routes found with enough liquidity' }) }));
  assert.equal(await none.route('8453', WETH, USDC, AMOUNT, { in: 18, out: 6 }), undefined);
});
