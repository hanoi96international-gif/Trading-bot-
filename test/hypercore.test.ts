import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Wallet } from 'ethers';
import {
  HYPE_CORE,
  HYPE_SYSTEM_ADDRESS,
  CoreSwapError,
  actionHash,
  bigBlocksAction,
  findPair,
  hypeCoreAmount,
  msgpack,
  orderAction,
  parseBook,
  parseExchange,
  parseOrderResult,
  parseSpotBalances,
  parseSpotMarket,
  planCoreSwap,
  signL1Action,
  signUserAction,
  spotPrice,
  spotSendAction,
  swapTargets,
  tokenUsd,
  wireNumber,
} from '../src/hypercore.ts';

// the key of the tests in Hyperliquid's Python SDK (tests/signing_test.py)
const sdkKey = new Wallet('0x0123456789012345678901234567890123456789012345678901234567890123');
const market = parseSpotMarket(JSON.parse(readFileSync(new URL('./fixtures/hypercore-spot.json', import.meta.url), 'utf8')));
const book = parseBook(JSON.parse(readFileSync(new URL('./fixtures/hypercore-book.json', import.meta.url), 'utf8')));

const hexOf = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

test('MessagePack writes like msgpack.packb', () => {
  assert.equal(hexOf(msgpack({ a: 1 })), '81a16101');
  assert.equal(hexOf(msgpack([true, false, null])), '93c3c2c0');
  assert.equal(hexOf(msgpack(200)), 'cc' + 'c8');
  assert.equal(hexOf(msgpack(65_535)), 'cdffff');
  assert.equal(hexOf(msgpack(100_000_000_000)), 'cf000000174876e800');
  assert.equal(hexOf(msgpack(-1)), 'ff');
  assert.equal(hexOf(msgpack('x'.repeat(40))).slice(0, 4), 'd928');
  // keys with undefined are left out, the order of the keys stays
  assert.equal(hexOf(msgpack({ b: 2, a: undefined, c: 3 })), '82a16202a16303');
  assert.throws(() => msgpack(1.5));
});

test('the hash of an order is the SDK’s (phantom agent created in production)', () => {
  const action = {
    type: 'order',
    orders: [{ a: 4, b: true, p: '1670.1', s: '0.0147', r: false, t: { limit: { tif: 'Ioc' } } }],
    grouping: 'na',
  };
  assert.equal(actionHash(action, 1677777606040), '0x0fcbeda5ae3c4950a548021552a4fea2226858c4453571bf3f24ba017eac2908');
});

test('L1 actions are signed like the SDK (mainnet and testnet)', async () => {
  const dummy = { type: 'dummy', num: 100_000_000_000 };
  const main = await signL1Action(sdkKey, dummy, 0, true);
  assert.equal(BigInt(main.r), 0x53749d5b30552aeb2fca34b530185976545bb22d0b3ce6f62e31be961a59298n);
  assert.equal(BigInt(main.s), 0x755c40ba9bf05223521753995abb2f73ab3229be8ec921f350cb447e384d8ed8n);
  assert.equal(main.v, 27);
  const testnet = await signL1Action(sdkKey, dummy, 0, false);
  assert.equal(BigInt(testnet.r), 0x542af61ef1f429707e3c76c5293c80d01f74ef853e34b76efffcb57e574f9510n);
  assert.equal(testnet.v, 28);

  const order = { type: 'order', orders: [{ a: 1, b: true, p: '100', s: '100', r: false, t: { limit: { tif: 'Gtc' } } }], grouping: 'na' };
  const signed = await signL1Action(sdkKey, order, 0, true);
  assert.equal(BigInt(signed.r), 0xd65369825a9df5d80099e513cce430311d7d26ddf477f5b3a33d2806b100d78en);
  assert.equal(BigInt(signed.s), 0x2b54116ff64054968aa237c20ca9ff68000f977c93289157748a3162b6ea940en);
  assert.equal(signed.v, 28);
  // the app's own order has the same form, only immediate-or-cancel
  assert.deepEqual(orderAction(10_107, false, '63.1', '0.5'), {
    type: 'order',
    orders: [{ a: 10_107, b: false, p: '63.1', s: '0.5', r: false, t: { limit: { tif: 'Ioc' } } }],
    grouping: 'na',
  });
  assert.deepEqual(bigBlocksAction(false), { type: 'evmUserModify', usingBigBlocks: false });
});

test('transfers are signed like the SDK (usdSend on testnet)', async () => {
  const action = {
    type: 'usdSend',
    signatureChainId: '0x66eee',
    hyperliquidChain: 'Testnet',
    destination: '0x5e9ee1089755c3435139848e47e6635505d5a13a',
    amount: '1',
    time: 1687816341423,
  };
  const fields = [
    { name: 'hyperliquidChain', type: 'string' },
    { name: 'destination', type: 'string' },
    { name: 'amount', type: 'string' },
    { name: 'time', type: 'uint64' },
  ];
  const signature = await signUserAction(sdkKey, action, 'HyperliquidTransaction:UsdSend', fields);
  assert.equal(BigInt(signature.r), 0x637b37dd731507cdd24f46532ca8ba6eec616952c56218baeff04144e4a77073n);
  assert.equal(BigInt(signature.s), 0x11a6a24900e6e314136d2592e2f8d502cd89b7c15b198e1bee043c9589f9fad7n);
  assert.equal(signature.v, 27);
});

test('HYPE to HyperEVM: spotSend to the system address, at most 8 decimals', () => {
  const action = spotSendAction(HYPE_SYSTEM_ADDRESS, HYPE_CORE, hypeCoreAmount(123_456_789_012_345_678n), 1_797_000_000_000);
  assert.deepEqual(action, {
    type: 'spotSend',
    signatureChainId: '0xa4b1',
    hyperliquidChain: 'Mainnet',
    destination: HYPE_SYSTEM_ADDRESS,
    token: 'HYPE:0x0d01dc56dcaaca66ad901c959b4011ec',
    amount: '0.12345678',
    time: 1_797_000_000_000,
  });
  assert.equal(hypeCoreAmount(10n ** 18n), '1');
  assert.equal(hypeCoreAmount(5n * 10n ** 17n), '0.5');
  assert.equal(hypeCoreAmount(9_999_999_999n), '0');
});

test('numbers as HyperCore reads them', () => {
  assert.equal(wireNumber(1.5, 8), '1.5');
  assert.equal(wireNumber(12, 2), '12');
  assert.equal(wireNumber(0.1 + 0.2, 8), '0.3');
  // 5 significant figures, at most 8 − size decimals
  assert.equal(spotPrice(63.77891, 2), '63.779');
  assert.equal(spotPrice(0.000123456, 0), '0.00012346');
  assert.throws(() => spotPrice(0.000123456, 5), /zu klein/);
  assert.equal(spotPrice(123_456.7, 5), '123457');
  assert.equal(spotPrice(0.99874, 2), '0.99874');
});

test('the market: tokens, pairs, dollar prices; balances and the order book', () => {
  assert.equal(market.tokens.get(150)?.name, 'HYPE');
  assert.equal(market.tokens.get(150)?.szDecimals, 2);
  assert.equal(findPair(market, 150, 0)?.coin, '@107');
  assert.equal(findPair(market, 0, 150)?.coin, '@107');
  assert.equal(findPair(market, 150, 268)?.coin, '@207');
  assert.equal(findPair(market, 197, 268), undefined);
  assert.ok(Math.abs(tokenUsd(market, 150)! - 63.78) < 0.01);
  assert.equal(tokenUsd(market, 0), 1);
  assert.equal(tokenUsd(market, 268), 1);
  assert.deepEqual(
    swapTargets(market, 150).map((token) => token.name),
    ['USDC', 'USDT0'],
  );
  assert.deepEqual(parseSpotBalances({ balances: [{ coin: 'HYPE', token: 150, total: '0.08421992', hold: '0.0', entryNtl: '5.3' }] }), [
    { token: 150, coin: 'HYPE', total: '0.08421992', hold: '0.0' },
  ]);
  // an account HyperCore does not know
  assert.deepEqual(parseSpotBalances({ balances: [] }), []);
  assert.equal(book.bids[0].px, 63.778);
  assert.equal(book.asks[0].px, 63.781);
});

test('swap on HyperCore: selling HYPE, buying HYPE, the minimum of 10 $', () => {
  const sell = planCoreSwap(market, book, 150, 0, 20.123, 1);
  assert.equal(sell.isBuy, false);
  assert.equal(sell.asset, 10_107);
  assert.equal(sell.size, '20.12');
  // 17.88 at 63.778, 0.77 at 63.771, the rest at 63.768: limit 1 % below the last level
  assert.equal(sell.limitPx, spotPrice(63.768 * 0.99, 2));
  assert.ok(sell.receive < 20.12 * 63.778 && sell.receive > 20.12 * 63.76 * 0.999);
  assert.ok(sell.minReceive < sell.receive);

  const buy = planCoreSwap(market, book, 0, 150, 3000, 0.5);
  assert.equal(buy.isBuy, true);
  // the size is cut so that it costs at most 3000 USDC even at the limit price
  assert.ok(Number(buy.size) * Number(buy.limitPx) <= 3000);
  assert.ok(Number(buy.size) > 46 && Number(buy.size) < 47.1);
  assert.equal(buy.receive, Number(buy.size) * (1 - 0.0007));

  assert.throws(() => planCoreSwap(market, book, 150, 0, 0.08, 1), (error: unknown) => error instanceof CoreSwapError && /ab 10 \$/.test(error.message));
  assert.throws(() => planCoreSwap(market, book, 197, 268, 1, 1), /kein Paar/);
  assert.throws(() => planCoreSwap(market, book, 0, 150, 1_000_000, 1), /zu dünn/);
});

test('answers of /exchange', () => {
  assert.deepEqual(parseExchange({ status: 'err', response: 'Insufficient balance' }), { ok: false, error: 'Insufficient balance' });
  const ok = parseExchange({ status: 'ok', response: { type: 'order', data: { statuses: [{ filled: { totalSz: '0.5', avgPx: '63.77', oid: 1 } }] } } });
  assert.ok(ok.ok);
  assert.deepEqual(parseOrderResult(ok.ok ? ok.data : undefined), { filled: { size: 0.5, avgPx: 63.77, oid: 1 } });
  assert.deepEqual(parseOrderResult({ statuses: [{ error: 'Order could not immediately match against any resting orders.' }] }), {
    error: 'Order could not immediately match against any resting orders.',
  });
  assert.deepEqual(parseExchange({ status: 'ok', response: { type: 'default' } }), { ok: true, data: undefined });
});
