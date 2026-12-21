// Little of the gas coin in the wallet: the fee cap comes down to what the balance covers, and a transaction the
// balance cannot pay at all is not sent but named (GasShortError) instead of the node's raw "insufficient funds".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type JsonRpcApiProvider, Transaction, Wallet, makeError } from 'ethers';
import { Chain, GasShortError, fitFeeCap, gasAmountText, gasShortOf, minFeeCap } from '../src/chain.ts';

const TO = '0x5555555555555555555555555555555555555555';
const wallet = new Wallet(Wallet.createRandom().privateKey);
/** Arbitrum on 21.12.2026: base fee 0.02003 gwei, no tip. */
const BASE = 20_030_000n;

/** What Arbitrum's node answered the app (photo of 21.12.2026). */
const NODE_ANSWER =
  'insufficient funds for gas * price + value: address 0x0000000000000000000000000000000000000001 have 29980921885289 want 40176741769614';

function provider(options: { balance: bigint; estimate?: (tx: { maxFeePerGas?: bigint }) => bigint; refuse?: string }) {
  const broadcast: string[] = [];
  const p = {
    getBlockNumber: async () => 10,
    getBlock: async () => ({ baseFeePerGas: BASE }),
    send: async (method: string) => (method === 'eth_maxPriorityFeePerGas' ? '0x0' : null),
    getTransactionCount: async () => 3,
    getBalance: async () => options.balance,
    estimateGas: async (tx: { maxFeePerGas?: bigint }) => (options.estimate ? options.estimate(tx) : 770_000n),
    broadcastTransaction: async (raw: string) => {
      if (options.refuse) throw makeError(options.refuse, 'INSUFFICIENT_FUNDS');
      broadcast.push(raw);
      return { hash: Transaction.from(raw).hash };
    },
    getTransactionReceipt: async (hash: string) => ({ hash, blockNumber: 11, status: 1, logs: [] }),
  };
  return { provider: p as unknown as JsonRpcApiProvider, broadcast };
}

test('fitFeeCap keeps the usual cap when the balance covers it, else lowers it down to a quarter above the base fee', () => {
  const usual = BASE * 2n;
  assert.equal(fitFeeCap(10n ** 18n, 1_000_000n, 0n, BASE, 0n, usual), usual);
  // the case of the photo: 0.00002998 ETH, gas limit about 1 million
  const cap = fitFeeCap(29_980_921_885_289n, 1_000_000n, 0n, BASE, 0n, usual)!;
  assert.ok(cap < usual && cap >= minFeeCap(BASE, 0n));
  assert.ok(cap * 1_000_000n <= 29_980_921_885_289n);
  // too little even for a quarter above the base fee
  assert.equal(fitFeeCap(20_000_000_000_000n, 1_000_000n, 0n, BASE, 0n, usual), undefined);
  // the value counts as well
  assert.equal(fitFeeCap(30_000_000_000_000n, 1_000_000n, 30_000_000_000_000n, BASE, 0n, usual), undefined);
});

test('gasShortOf reads the node\'s answer (have, want) and leaves other errors alone', () => {
  const short = gasShortOf(makeError('insufficient funds for intrinsic transaction cost', 'INSUFFICIENT_FUNDS', { error: { message: NODE_ANSWER } } as never), 42161n);
  assert.ok(short instanceof GasShortError);
  assert.equal(short.have, 29_980_921_885_289n);
  assert.equal(short.want, 40_176_741_769_614n);
  assert.match(short.message, /Zu wenig ETH für Gas auf Arbitrum: im Wallet 0,00002998 ETH, die Transaktion braucht bis zu 0,00004018 ETH \(bezahlt wird meist weniger\)/);
  assert.equal(gasShortOf(new Error('execution reverted: STF'), 42161n), undefined);
  assert.equal(gasAmountText(30_000_000_000_000n, 'ETH'), '0,00003 ETH');
  assert.equal(gasAmountText(1_234_000_000_000_000_000n, 'ETH'), '1,234 ETH');
});

test('Chain.send lowers the fee cap to what the balance covers and sends', async () => {
  const lines: string[] = [];
  const { provider: p, broadcast } = provider({ balance: 29_980_921_885_289n });
  const chain = new Chain(p, wallet, 42161n, (line) => lines.push(line), 5);
  let stored: string | undefined;
  await chain.send({ to: TO, data: '0x' }, { label: 'Tausch', onSigned: (tx) => (stored = tx.maxFeePerGas), onBroadcastFailed: () => {} });
  assert.equal(broadcast.length, 1);
  const tx = Transaction.from(broadcast[0]!);
  assert.ok(tx.maxFeePerGas! < BASE * 2n, 'unter dem Üblichen');
  assert.ok(tx.maxFeePerGas! >= minFeeCap(BASE, 0n));
  assert.ok(tx.gasLimit * tx.maxFeePerGas! <= 29_980_921_885_289n, 'das Guthaben deckt die Obergrenze');
  assert.equal(stored, tx.maxFeePerGas!.toString(), 'gespeichert mit der gesendeten Obergrenze');
  assert.ok(lines.some((line) => /Gebühren-Obergrenze .* gesenkt/.test(line)));
});

test('Chain.send sends nothing and names what is missing when the balance does not cover even a low cap', async () => {
  const { provider: p, broadcast } = provider({ balance: 5_000_000_000_000n });
  const chain = new Chain(p, wallet, 42161n, () => {}, 5);
  let signed = false;
  const error = await chain
    .send({ to: TO, data: '0x' }, { label: 'Tausch', onSigned: () => (signed = true), onBroadcastFailed: () => {} })
    .then(
      () => undefined,
      (e: unknown) => e,
    );
  assert.ok(error instanceof GasShortError);
  assert.equal(error.have, 5_000_000_000_000n);
  assert.ok(error.want! > error.have!);
  assert.equal(signed, false, 'nichts signiert');
  assert.equal(broadcast.length, 0);
});

test('an estimate the balance limits is asked again without fees: sent with a lower cap, or named as too little gas', async () => {
  // the node estimates with at most balance / fee cap gas: below 770,000 the call runs out of gas in the contract
  // (Aero's gauge guard "GL") or the node says the balance is too low
  const capped = (failure: 'revert' | 'funds') => (tx: { maxFeePerGas?: bigint }) => {
    if (tx.maxFeePerGas !== undefined && balance / tx.maxFeePerGas < 770_000n) {
      if (failure === 'revert') throw makeError('execution reverted: GL', 'CALL_EXCEPTION', { reason: 'GL' } as never);
      throw makeError('insufficient funds', 'INSUFFICIENT_FUNDS', { error: { message: 'gas required exceeds allowance (624063)' } } as never);
    }
    return 770_000n;
  };
  // enough for the gas limit at a lower cap: sent
  let balance = 29_980_921_885_289n;
  for (const failure of ['revert', 'funds'] as const) {
    const { provider: p, broadcast } = provider({ balance, estimate: capped(failure) });
    await new Chain(p, wallet, 42161n, () => {}, 5).send({ to: TO, data: '0x' }, { label: 'Staken', onSigned: () => {}, onBroadcastFailed: () => {} });
    assert.equal(broadcast.length, 1, failure);
    const tx = Transaction.from(broadcast[0]!);
    assert.ok(tx.gasLimit >= 770_000n && tx.gasLimit * tx.maxFeePerGas! <= balance, failure);
  }
  // too little even at the lowest cap: named with what it needs, nothing sent
  balance = 25_000_000_000_000n;
  const { provider: p, broadcast } = provider({ balance, estimate: capped('revert') });
  const error = await new Chain(p, wallet, 42161n, () => {}, 5).send({ to: TO, data: '0x' }, { label: 'Staken', onSigned: () => {}, onBroadcastFailed: () => {} }).catch((e: unknown) => e);
  assert.ok(error instanceof GasShortError, String(error));
  assert.equal(error.have, balance);
  assert.equal(broadcast.length, 0);

  // a revert without any fee stays the revert
  const { provider: q } = provider({
    balance: 10n ** 18n,
    estimate: () => {
      throw makeError('execution reverted', 'CALL_EXCEPTION', { reason: 'STF' } as never);
    },
  });
  const revert = await new Chain(q, wallet, 42161n, () => {}, 5)
    .send({ to: TO, data: '0x' }, { label: 'Tausch', onSigned: () => {}, onBroadcastFailed: () => {} })
    .catch((e: unknown) => e);
  assert.ok(!(revert instanceof GasShortError));
  assert.match(String((revert as Error).message), /STF|execution reverted/);
});

test('a node that refuses the transaction for lack of gas gives a GasShortError', async () => {
  const { provider: p } = provider({ balance: 10n ** 18n, refuse: NODE_ANSWER });
  let failed = false;
  const error = await new Chain(p, wallet, 42161n, () => {}, 5)
    .send({ to: TO, data: '0x' }, { label: 'Tausch', onSigned: () => {}, onBroadcastFailed: () => (failed = true) })
    .catch((e: unknown) => e);
  assert.ok(error instanceof GasShortError);
  assert.equal(error.want, 40_176_741_769_614n);
  assert.ok(failed, 'als nicht gesendet gespeichert');
});
