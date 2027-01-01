import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isSilentService } from '../src/no-connection.ts';
import { useDelay } from '../src/timers.ts';
import { Interface, Wallet, ZeroAddress, verifyTypedData } from 'ethers';
import {
  ANSWER_LOST,
  HyperCoreError,
  sendAction,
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
  CORE_DEPOSIT_WALLET,
  SPOT_DEX,
  USDC_HYPEREVM,
  USD_CLASS_TRANSFER_FIELDS,
  bridgeToken,
  coreAmountOf,
  coreAmountToEvm,
  crossingWei,
  parsePerpAccount,
  systemAddress,
  toCoreTransferData,
  usdClassTransferAction,
  usdcDepositData,
  HLP_VAULT,
  parseVaultEquities,
  parseVaultRecord,
  floorTo,
  vaultTransferAction,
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
  assert.deepEqual(parseExchange({ status: 'err', response: null }), { ok: false, error: 'abgelehnt, ohne einen Grund zu nennen' });
  for (const body of [null, {}, { status: null, response: 'Insufficient balance' }, 'ok']) assert.throws(() => parseExchange(body), (error) => isSilentService(error));
  // taken, but no word of what became of it: lost, and not "not filled"
  for (const data of [undefined, null, {}, { statuses: [] }, { statuses: [null] }, { statuses: [{}] }, { statuses: [{ filled: null }] }, { statuses: [{ filled: { totalSz: null, avgPx: '3' } }] }]) assert.equal(parseOrderResult(data).lost, true, JSON.stringify(data));
  assert.equal(parseOrderResult({ statuses: [{ error: 'Order price cannot be more than 80% away.' }] }).lost, undefined);
  assert.deepEqual(parseOrderResult({ statuses: [{ resting: { oid: 7 } }] }), { resting: { oid: 7 } });
});

test('system addresses: HYPE 0x2222…2222, other tokens 0x20 and their index (UBTC 197 = 0x20…c5, seen on chain)', () => {
  assert.equal(systemAddress(150), HYPE_SYSTEM_ADDRESS);
  assert.equal(systemAddress(197).toLowerCase(), '0x20000000000000000000000000000000000000c5');
  assert.equal(systemAddress(268).toLowerCase(), '0x200000000000000000000000000000000000010c');
  assert.equal(systemAddress(0).toLowerCase(), '0x2000000000000000000000000000000000000000', 'USDC goes out through 0x2000…0000');
});

test('bridge tokens: decimals on both sides from evm_extra_wei_decimals; USDC is Circle\'s USDC on HyperEVM', () => {
  const ubtc = bridgeToken(market.tokens.get(197)!)!;
  assert.deepEqual([ubtc.name, ubtc.evmDecimals, ubtc.coreDecimals], ['UBTC', 8, 10]);
  assert.equal(ubtc.evm?.toLowerCase(), '0x9fdbda0a5e284c32744d2f17ee5c74b284993463');
  const usdt0 = bridgeToken(market.tokens.get(268)!)!;
  assert.deepEqual([usdt0.evmDecimals, usdt0.coreDecimals], [6, 8]);
  const usdc = bridgeToken(market.tokens.get(0)!)!;
  assert.deepEqual([usdc.evm, usdc.evmDecimals, usdc.coreDecimals], [USDC_HYPEREVM, 6, 8]);
  const hype = bridgeToken(market.tokens.get(150)!)!;
  assert.deepEqual([hype.evm, hype.evmDecimals], [undefined, 18], 'HYPE is the gas coin');
  // UETH: 9 decimals on HyperCore, 18 on HyperEVM; only whole HyperCore units cross
  const ueth = { index: 221, name: 'UETH', tokenId: '0x', evm: ZeroAddress, evmDecimals: 18, coreDecimals: 9 };
  assert.equal(crossingWei(ueth, 1_234_567_891_234n), 1_234_000_000_000n);
  assert.equal(coreAmountOf(ueth, 1_234_000_000_000n), '0.000001234');
  assert.equal(crossingWei(usdt0, 1_234_567n), 1_234_567n, 'fewer decimals on HyperEVM: everything crosses');
  assert.equal(coreAmountOf(usdt0, 1_234_567n), '1.234567');
  assert.equal(coreAmountToEvm(usdt0, 1.23456789), '1.234567', 'to HyperEVM: what both sides keep');
  assert.equal(coreAmountToEvm(ubtc, 0.0225551699), '0.02255516');
});

test('HyperEVM → HyperCore calls: ERC-20 transfer to the system address; USDC deposit into the spot account', () => {
  const ubtc = bridgeToken(market.tokens.get(197)!)!;
  const transfer = new Interface(['function transfer(address,uint256)']).decodeFunctionData('transfer', toCoreTransferData(ubtc, 2_255_516n));
  assert.equal(String(transfer[0]).toLowerCase(), '0x20000000000000000000000000000000000000c5');
  assert.equal(transfer[1], 2_255_516n);
  const deposit = new Interface(['function deposit(uint256,uint32)']).decodeFunctionData('deposit', usdcDepositData(5_000_000n));
  assert.deepEqual([deposit[0], Number(deposit[1])], [5_000_000n, SPOT_DEX]);
  assert.equal(SPOT_DEX, 2 ** 32 - 1);
  assert.equal(CORE_DEPOSIT_WALLET.toLowerCase(), '0x6b9e773128f453f5c2c60935ee2de2cbc5390a24');
});

test('perps: usdClassTransfer signed like the SDK (HyperliquidTransaction:UsdClassTransfer), the account read from a real answer', async () => {
  const wallet = new Wallet('0x' + '22'.repeat(32));
  const action = usdClassTransferAction('12.5', true, 1_797_679_000_000);
  assert.deepEqual(Object.keys(action), ['type', 'signatureChainId', 'hyperliquidChain', 'amount', 'toPerp', 'nonce']);
  const signature = await signUserAction(wallet, action, 'HyperliquidTransaction:UsdClassTransfer', USD_CLASS_TRANSFER_FIELDS);
  const domain = { name: 'HyperliquidSignTransaction', version: '1', chainId: 42161, verifyingContract: ZeroAddress };
  assert.equal(verifyTypedData(domain, { 'HyperliquidTransaction:UsdClassTransfer': USD_CLASS_TRANSFER_FIELDS }, action, signature), wallet.address);
  const account = parsePerpAccount(JSON.parse(readFileSync(new URL('./fixtures/hl-clearinghouse.json', import.meta.url), 'utf8')));
  assert.ok(account.accountValue > 1_000_000 && account.withdrawable > 0 && account.withdrawable <= account.accountValue);
  assert.deepEqual(parsePerpAccount(null), { accountValue: 0, withdrawable: 0, positions: 0 });
  assert.throws(() => parsePerpAccount({ balances: [] }));
});

test('HLP: vaultTransfer in millionths of a dollar, signed as an L1 action', async () => {
  // the float error of a big number does not cost its last digit, and nothing is rounded up
  assert.equal(floorTo(269.20255, 5), 269.20255);
  assert.equal(floorTo(123456.78, 2), 123456.78);
  assert.equal(floorTo(1.2399999, 2), 1.23);
  const action = vaultTransferAction(HLP_VAULT, true, 12.345678);
  assert.deepEqual(action, { type: 'vaultTransfer', vaultAddress: HLP_VAULT, isDeposit: true, usd: 12_345_678 });
  assert.deepEqual(Object.keys(action), ['type', 'vaultAddress', 'isDeposit', 'usd'], 'order of the fields: they are hashed');
  // 0.29 * 1e6 is 289999.99999999994 in floating point
  assert.equal(vaultTransferAction(HLP_VAULT, false, 0.29).usd, 290_000);
  const wallet = new Wallet('0x' + '22'.repeat(32));
  const signature = await signL1Action(wallet, action, 1_797_679_000_000);
  const domain = { name: 'Exchange', version: '1', chainId: 1337, verifyingContract: ZeroAddress };
  const types = { Agent: [{ name: 'source', type: 'string' }, { name: 'connectionId', type: 'bytes32' }] };
  assert.equal(verifyTypedData(domain, types, { source: 'a', connectionId: actionHash(action, 1_797_679_000_000) }, signature), wallet.address);
});

test('HLP: record of the exchange (22.12.2026) and the own deposit', () => {
  const body = JSON.parse(readFileSync(new URL('./fixtures/hl-hlp.json', import.meta.url), 'utf8')) as Record<string, unknown>;
  const now = Date.UTC(2026, 11, 22);
  const record = parseVaultRecord(body, now);
  assert.ok(record.tvl > 100e6 && record.open && record.profit === undefined);
  assert.ok(record.year! > 0.07 && record.year! < 0.13, `Jahr ${record.year}`);
  assert.ok(record.month! > 0.02 && record.month! < 0.2, `Monat ${record.month}`);
  assert.ok(record.fall! >= 0 && record.fall! < 0.06, `Rückgang ${record.fall}`);
  assert.equal(parseVaultRecord({ ...body, followerState: { allTimePnl: '-1.5' }, allowDeposits: false }, now).profit, -1.5);
  assert.equal(parseVaultRecord({ ...body, allowDeposits: false }, now).open, false);
  assert.throws(() => parseVaultRecord({ status: 'err' }));
  assert.deepEqual(parseVaultEquities([{ vaultAddress: '0xDFc24b077bc1425ad1dea75bcb6f8158e10df303', equity: '100.5', lockedUntilTimestamp: 1_797_679_000_000 }, { vaultAddress: '0x1', equity: '0.0' }]), [
    { vault: HLP_VAULT, equity: 100.5, lockedUntil: 1_797_679_000_000 },
  ]);
  assert.deepEqual(parseVaultEquities(null), []);
  assert.throws(() => parseVaultEquities({}));
});

test('sendAction: an answer that got lost is asked for with the same action, and never becomes a second one', async () => {
  useDelay(() => Promise.resolve());
  try {
    const ok = { status: 'ok', response: { type: 'order', data: { statuses: [{ filled: { totalSz: '1', avgPx: '2' } }] } } };
    const refused = (response: string) => ({ status: 'err', response });
    /** What the exchange says each time; an Error: nothing. */
    const run = async (answers: unknown[], clear = (error: unknown) => /zu viele/.test(String(error))) => {
      let calls = 0;
      const result = await sendAction(async () => {
        const answer = answers[Math.min(calls++, answers.length - 1)];
        if (answer instanceof Error) throw answer;
        return answer;
      }, clear).catch((error: Error) => error);
      return { result, calls };
    };
    assert.deepEqual(await run([ok]), { result: ok.response.data, calls: 1 });
    // the connection broke before it arrived: taken at the second try
    assert.deepEqual(await run([new Error('timeout'), ok]), { result: ok.response.data, calls: 2 });
    // it had arrived: its number is used up
    assert.deepEqual(await run([new Error('timeout'), new Error('timeout'), refused('Invalid nonce: duplicate nonce')]), { result: ANSWER_LOST, calls: 3 });
    // a refusal at once is one, also about the number
    for (const text of ['Invalid nonce: too old', 'Insufficient margin to place order.']) {
      const { result, calls } = await run([refused(text)]);
      assert.ok(result instanceof HyperCoreError && calls === 1, text);
    }
    // an answer with a hole says nothing either: the same once more, never "refused"
    assert.deepEqual(await run([{ ...ok, status: null }, refused('Invalid nonce: duplicate nonce')]), { result: ANSWER_LOST, calls: 2 });
    assert.deepEqual(await run([null, ok]), { result: ok.response.data, calls: 2 });
    // surely not taken: said at once; nobody answers at all: open, and no "failed"
    assert.deepEqual((await run([new Error('zu viele Anfragen')])).calls, 1);
    const silent = await run([new Error('timeout')]);
    assert.equal(silent.calls, 4);
    assert.match((silent.result as Error).message, /Keine Bestätigung.*unklar.*bevor du ihn noch einmal gibst/);
  } finally {
    useDelay(undefined);
  }
});
