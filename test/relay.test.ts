import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Interface } from 'ethers';
import {
  type BridgeQuote,
  type BridgeRequest,
  NATIVE,
  RelayClient,
  RelayError,
  parseChains,
  parseQuote,
  isFinal,
  parseStatus,
  relayMessage,
} from '../src/app/relay.ts';
import { asQuoteV3 } from './helpers/relay-v3.ts';

// a real answer of /quote/v2 (5 USDC on Base to ETH on Arbitrum, for Relay's example address)
const QUOTE = JSON.parse(readFileSync(new URL('./fixtures/relay-quote-v2.json', import.meta.url), 'utf8'));
const CHAINS = JSON.parse(readFileSync(new URL('./fixtures/relay-chains.json', import.meta.url), 'utf8'));
const USER = '0x03508bb71268bba25ecacc8f620e01866650532c';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const DEPOSIT = '0x4cD00E387622C35bDDB9b4c962C136462338BC31';
const request: BridgeRequest = {
  user: USER,
  recipient: USER,
  fromChainId: '8453',
  toChainId: '42161',
  fromToken: USDC,
  toToken: NATIVE,
  amount: 5_000_000n,
};
const clone = () => JSON.parse(JSON.stringify(QUOTE));
const approve = new Interface(['function approve(address spender, uint256 amount)']);

test('a real quote: approval of exactly the amount to the deposit contract, then the deposit', () => {
  const quote = parseQuote(QUOTE, request);
  assert.equal(quote.txs.length, 2);
  assert.deepEqual(quote.txs[0]!.approve, { token: USDC, spender: DEPOSIT, amount: 5_000_000n });
  assert.equal(quote.txs[1]!.kind, 'deposit');
  assert.equal(quote.txs[1]!.to, DEPOSIT);
  assert.equal(quote.txs[1]!.value, 0n);
  assert.equal(quote.amountIn, 5_000_000n);
  assert.equal(quote.tokenOut.symbol, 'ETH');
  assert.ok(quote.minOut > 0n && quote.minOut < quote.amountOut);
  assert.match(quote.statusPath!, /^\/intents\/status\/v3\?requestId=0x/);
  assert.equal(quote.requestId?.startsWith('0x'), true);
  assert.ok(quote.fees.some((fee) => fee.label === 'Relay (gesamt)' && fee.symbol === 'USDC'));
  assert.equal(quote.seconds, 1);
  // what comes back if Relay cannot deliver: WETH as ETH, on the chain it left (live answer of 22.12.2026)
  assert.equal(quote.refund, undefined);
  const raw = clone();
  raw.details.refundCurrency = { currency: { chainId: 8453, address: NATIVE, symbol: 'ETH', name: 'Ether', decimals: 18 }, amount: '10000000000000000' };
  assert.deepEqual([parseQuote(raw, request).refund?.chainId, parseQuote(raw, request).refund?.address, parseQuote(raw, request).refund?.symbol], ['8453', NATIVE, 'ETH']);
});

test('the v3 form gives the same quote: transactions, way to the status, fees', () => {
  const v2 = parseQuote(QUOTE, request);
  const raw = asQuoteV3(QUOTE);
  assert.equal(raw.steps[0].items, undefined);
  assert.equal(raw.steps[0].requestId, undefined);
  const v3 = parseQuote(raw, request);
  // the sum is Relay's own in v2 and added up here for v3: a millionth of a dollar apart
  const rounded = (quote: BridgeQuote) => ({ ...quote, fees: quote.fees.map((fee) => ({ ...fee, usd: Number(fee.usd!.toFixed(5)) })) });
  assert.deepEqual(rounded(v3), rounded(v2));
  assert.equal(v3.txs.length, 2);
  assert.equal(v3.txs[1]!.to, DEPOSIT);
  assert.deepEqual(v3.fees.map((fee) => fee.label), ['Gas auf der Start-Chain', 'Relay (gesamt)', 'davon Gas am Ziel', 'davon Relay-Gebühr']);
  // what the review before sending names as Relay's fee
  assert.ok(Math.abs(v3.fees.find((fee) => fee.label.startsWith('Relay'))!.usd! - 0.024338) < 1e-5);
  assert.ok(v3.fees.every((fee) => fee.usd! > 0), 'a cost is shown without a minus');

  // what v3 may leave out or answer with null
  const bare = asQuoteV3(QUOTE);
  delete bare.originGas;
  bare.details.currencyIn.amountUsd = null;
  bare.details.totalImpact = null;
  bare.fees.platform.usd = null;
  bare.steps.forEach((step: { check?: unknown }) => delete step.check);
  const read = parseQuote(bare, request);
  assert.equal(read.usdIn, undefined);
  assert.equal(read.impactPercent, undefined);
  assert.equal(read.fees.some((fee) => fee.label.startsWith('Gas')), false);
  assert.equal(read.fees.find((fee) => fee.label.startsWith('Relay'))!.usd, undefined, 'half a sum would be wrong');
  assert.equal(read.requestId, v2.requestId);

  // the checks are the same ones
  const other = asQuoteV3(QUOTE);
  other.steps[1].data.from = '0x000000000000000000000000000000000000dEaD';
  assert.throws(() => parseQuote(other, request), /anderen Absenders/);
  const more = asQuoteV3(QUOTE);
  more.steps[0].data.data = approve.encodeFunctionData('approve', [DEPOSIT, 2n ** 256n - 1n]);
  assert.throws(() => parseQuote(more, request), /mehr freigeben/);
});

test('a quote that does not match the request is refused', () => {
  const cases: [string, (raw: any) => void, RegExp][] = [
    ['other recipient', (raw) => (raw.details.recipient = '0x000000000000000000000000000000000000dEaD'), /andere Adresse/],
    ['other amount', (raw) => (raw.details.currencyIn.amount = '6000000'), /anderen Betrag/],
    ['other token', (raw) => (raw.details.currencyIn.currency.address = '0x4200000000000000000000000000000000000006'), /anderen Token/],
    ['other target chain', (raw) => (raw.details.currencyOut.currency.chainId = 10), /anderen Ziel-Token/],
    ['other sender', (raw) => (raw.steps[1].items[0].data.from = '0x000000000000000000000000000000000000dEaD'), /anderen Absenders/],
    ['other chain', (raw) => (raw.steps[1].items[0].data.chainId = 1), /anderen Chain/],
    [
      'approval for more',
      (raw) => (raw.steps[0].items[0].data.data = approve.encodeFunctionData('approve', [DEPOSIT, 2n ** 256n - 1n])),
      /mehr freigeben/,
    ],
    [
      'approval for a contract nothing goes to',
      (raw) => (raw.steps[0].items[0].data.data = approve.encodeFunctionData('approve', ['0x000000000000000000000000000000000000dEaD', 5_000_000n])),
      /an den dann nichts geht/,
    ],
    ['approval of another token', (raw) => (raw.steps[0].items[0].data.to = '0x4200000000000000000000000000000000000006'), /anderen Token freigeben/],
    ['coin with a token transfer', (raw) => (raw.steps[1].items[0].data.value = '1'), /mehr Coin/],
    ['a signature step', (raw) => (raw.steps[0].kind = 'signature'), /Signatur/],
    ['no steps', (raw) => (raw.steps = []), /keinen Weg/],
  ];
  for (const [name, change, message] of cases) {
    const raw = clone();
    change(raw);
    assert.throws(() => parseQuote(raw, request), (error: unknown) => error instanceof RelayError && message.test(error.message), name);
  }
});

test('the gas coin: at most the amount as value', () => {
  const raw = clone();
  raw.steps = [raw.steps[1]];
  raw.details.currencyIn.currency = { ...raw.details.currencyIn.currency, address: NATIVE, symbol: 'ETH', decimals: 18 };
  raw.details.currencyIn.amount = '1000000000000000';
  raw.steps[0].items[0].data.value = '1000000000000000';
  const native: BridgeRequest = { ...request, fromToken: NATIVE, amount: 1_000_000_000_000_000n };
  assert.equal(parseQuote(raw, native).txs[0]!.value, 1_000_000_000_000_000n);
  raw.steps[0].items[0].data.value = '1000000000000001';
  assert.throws(() => parseQuote(raw, native), /mehr Coin/);
});

test('chains: only EVM chains that are not switched off, with their gas coin and tokens', () => {
  const chains = parseChains(CHAINS);
  assert.deepEqual(chains.map((chain) => chain.id), ['1', '8453', '42161']);
  const base = chains.find((chain) => chain.id === '8453')!;
  assert.equal(base.name, 'Base');
  assert.equal(base.gas.address, NATIVE);
  assert.equal(base.gas.symbol, 'ETH');
  assert.ok(base.featured.some((token) => token.symbol === 'USDC' && token.address === USDC));
  assert.throws(() => parseChains({}), RelayError);
});

test('status and error texts', () => {
  assert.deepEqual(parseStatus({ status: 'success', txHashes: ['0x1'], inTxHashes: ['0x2'] }), {
    state: 'success',
    txHashes: ['0x1'],
    inTxHashes: ['0x2'],
    details: undefined,
    failReason: undefined,
  });
  assert.equal(parseStatus({ status: 'something new' }).state, 'unknown');
  assert.equal(parseStatus({ status: 'delayed' }).state, 'delayed');
  assert.equal(isFinal('delayed'), false);
  // v3 names a reason always, "N/A" without one
  assert.equal(parseStatus({ status: 'refund', failReason: 'N/A' }).failReason, undefined);
  assert.equal(parseStatus({ status: 'refund', failReason: 'SLIPPAGE' }).failReason, 'SLIPPAGE');
  assert.match(relayMessage(401, { message: 'Unauthorized' }), /verlangt einen API-Schlüssel/);
  // with a key saved the text must not ask for one: the user has it and it is the wrong one
  assert.match(relayMessage(401, { message: 'Unauthorized' }, true), /kennt deinen gespeicherten API-Schlüssel nicht\. Kopier ihn/);
  assert.match(relayMessage(403, { message: 'Forbidden' }, true), /lässt deinen gespeicherten API-Schlüssel hier nicht zu \(„Forbidden“\)/);
  assert.match(relayMessage(429, {}), /ohne API-Schlüssel drosselt/);
  assert.doesNotMatch(relayMessage(429, {}, true), /Schlüssel/);
  assert.match(relayMessage(400, { errorCode: 'AMOUNT_TOO_LOW', message: 'Amount too low' }), /zu klein/);
  assert.match(relayMessage(400, { message: 'Something else' }), /^Relay: Something else/);
});

test('the client asks v2 without a key and v3 with one, with the key in the header only', async () => {
  const seen: { url: string; headers?: Record<string, string> }[] = [];
  let key: string | undefined;
  const client = new RelayClient(async (call) => {
    seen.push({ url: call.url, headers: call.headers });
    return { status: 200, body: JSON.stringify(QUOTE) };
  }, () => key);
  await client.quote(request);
  key = 'test-key-123456';
  await client.quote(request);
  assert.equal(seen[0]!.url, 'https://api.relay.link/quote/v2');
  assert.equal(seen[0]!.headers?.['x-api-key'], undefined);
  assert.equal(seen[1]!.url, 'https://api.relay.link/quote/v3');
  assert.equal(seen[1]!.headers?.['x-api-key'], 'test-key-123456');
  const failing = new RelayClient(async () => ({ status: 401, body: '{"message":"Unauthorized"}' }), () => undefined);
  await assert.rejects(failing.quote(request), /API-Schlüssel/);
  await assert.rejects(new RelayClient(undefined, () => undefined).chains(), /aktualisieren/);
});

/** Relay as it answers since 11.12.2026: /quote/v3 only with a key it knows, /quote/v2 without looking at the key. */
function playedRelay(good: string, v2: { status: number; body: string } = { status: 200, body: JSON.stringify(QUOTE) }) {
  const calls: { path: string; key?: string; body?: string }[] = [];
  const requester = async (call: { url: string; headers?: Record<string, string>; body?: string }) => {
    const path = call.url.replace('https://api.relay.link', '');
    const key = call.headers?.['x-api-key'];
    calls.push({ path, key, body: call.body });
    if (path !== '/quote/v3') return v2;
    if (key === 'key-with-limits') return { status: 403, body: '{"message":"Origin not allowed","errorCode":"FORBIDDEN"}' };
    if (key !== good) return { status: 401, body: '{"message":"Unauthorized: Check API Key or API session","errorCode":"UNAUTHORIZED_QUOTE"}' };
    if (call.body === '{}') return { status: 400, body: '{"message":"body must have required property \'user\'","errorCode":"INVALID_REQUEST_PARAMS"}' };
    return { status: 200, body: JSON.stringify(asQuoteV3(QUOTE)) };
  };
  return { calls, requester };
}

test('a saved key Relay does not know: the bridge asks the older interface without it and says so', async () => {
  let key: string | undefined = 'wrong-key-1';
  const { calls, requester } = playedRelay('good-key-1');
  const client = new RelayClient(requester, () => key);
  assert.equal(client.keyProblem, undefined, 'not asked yet');
  const quote = await client.quote(request);
  assert.equal(quote.txs.length, 2);
  assert.deepEqual(calls.map(({ path, key: sent }) => [path, sent]), [['/quote/v3', 'wrong-key-1'], ['/quote/v2', undefined]]);
  assert.equal(calls[0]!.body, calls[1]!.body, 'the same request');
  assert.equal(client.keyProblem, 'unknown');
  // a key that may not be used from here
  key = 'key-with-limits';
  assert.equal(client.keyProblem, undefined, 'another key: not known yet');
  await client.quote(request);
  assert.equal(client.keyProblem, 'forbidden');
  // the right one: v3 alone, the hint is gone
  key = 'good-key-1';
  calls.length = 0;
  assert.equal((await client.quote(request)).txs.length, 2);
  assert.deepEqual(calls.map((call) => call.path), ['/quote/v3']);
  assert.equal(client.keyProblem, undefined);
  // without a key at all nothing changed
  key = undefined;
  calls.length = 0;
  await client.quote(request);
  assert.deepEqual(calls.map(({ path, key: sent }) => [path, sent]), [['/quote/v2', undefined]]);
  assert.equal(client.keyProblem, undefined);
});

test('a wrong key and the older interface throttled or switched off: the message names the key', async () => {
  for (const status of [429, 410, 401]) {
    const client = new RelayClient(playedRelay('good-key-1', { status, body: '{"message":"no"}' }).requester, () => 'wrong-key-1');
    await assert.rejects(client.quote(request), (error: unknown) => error instanceof RelayError && error.key === 'unknown' && /kennt deinen gespeicherten API-Schlüssel nicht/.test(error.message), String(status));
  }
  // what has nothing to do with the key is said as it is
  const none = new RelayClient(playedRelay('good-key-1', { status: 400, body: '{"message":"No routes found","errorCode":"NO_SWAP_ROUTES_FOUND"}' }).requester, () => 'wrong-key-1');
  await assert.rejects(none.quote(request), (error: unknown) => error instanceof RelayError && error.key === undefined && !/Schlüssel/.test(error.message));
  // an error of v3 with a good key is not asked again elsewhere
  let calls = 0;
  const small = new RelayClient(
    async () => {
      calls++;
      return { status: 400, body: '{"message":"Amount too low","errorCode":"AMOUNT_TOO_LOW"}' };
    },
    () => 'good-key-1',
  );
  await assert.rejects(small.quote(request), /zu klein/);
  assert.equal(calls, 1);
  assert.equal(small.keyProblem, undefined);
});

test('checkKey: asks with an empty request, so that no quote is made', async () => {
  let saved: string | undefined;
  const { calls, requester } = playedRelay('good-key-1');
  const client = new RelayClient(requester, () => saved);
  assert.equal(await client.checkKey('good-key-1'), 'ok');
  assert.deepEqual(calls, [{ path: '/quote/v3', key: 'good-key-1', body: '{}' }]);
  assert.equal(await client.checkKey('wrong-key-1'), 'unknown');
  assert.equal(await client.checkKey('key-with-limits'), 'forbidden');
  assert.equal(client.keyProblem, undefined, 'none of them is saved');
  // the saved one: the page hears of it, and of a key that works again
  saved = 'wrong-key-1';
  await client.checkKey(saved);
  assert.equal(client.keyProblem, 'unknown');
  let status = 200;
  const moody = new RelayClient(async () => ({ status, body: '{}' }), () => 'good-key-1');
  assert.equal(await moody.checkKey('good-key-1'), 'ok');
  status = 401;
  assert.equal(await moody.checkKey('good-key-1'), 'unknown');
  assert.equal(moody.keyProblem, 'unknown');
  // no clear answer: neither good nor bad, and the last known state stays
  for (status of [429, 500, 503]) await assert.rejects(moody.checkKey('good-key-1'), RelayError);
  assert.equal(moody.keyProblem, 'unknown');
  status = 400;
  assert.equal(await moody.checkKey('good-key-1'), 'ok');
  assert.equal(moody.keyProblem, undefined);
  const offline = new RelayClient(
    async () => {
      throw new Error('Zeitüberschreitung');
    },
    () => undefined,
  );
  await assert.rejects(offline.checkKey('good-key-1'), /nicht erreichbar/);
});
