import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Interface } from 'ethers';
import {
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

test('the v3 form (transaction data on the step) is read the same way', () => {
  const raw = clone();
  raw.steps = raw.steps.map((step: { items: { data: unknown; check: unknown }[] }) => {
    const { items, ...rest } = step;
    return { ...rest, data: items[0]!.data, check: items[0]!.check };
  });
  const quote = parseQuote(raw, request);
  assert.equal(quote.txs.length, 2);
  assert.equal(quote.txs[1]!.to, DEPOSIT);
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
  assert.match(relayMessage(401, { message: 'Unauthorized' }), /API-Schlüssel/);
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
