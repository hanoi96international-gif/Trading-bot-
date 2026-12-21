// Transactions that wait for their block: sent again with higher fees (same nonce and content), every version
// watched, and a signed transaction goes to all public RPCs of the chain.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type JsonRpcApiProvider, Transaction, type TransactionReceipt, Wallet, makeError } from 'ethers';
import { PostRpcProvider } from '../src/app/platform.ts';
import { sendAndWait } from '../src/app/tx.ts';
import type { WalletHome } from '../src/app/wallet-home.ts';
import { Chain, PendingError, SendLock, type SignedTx, fasterFees } from '../src/chain.ts';
import { useDelay } from '../src/timers.ts';

const TO = '0x5555555555555555555555555555555555555555';
const wallet = new Wallet(Wallet.createRandom().privateKey);

async function signed(nonce: number, tip: bigint, maxFee: bigint): Promise<SignedTx> {
  const raw = await wallet.signTransaction({
    type: 2,
    chainId: 8453n,
    nonce,
    to: TO,
    data: '0x12345678',
    value: 5n,
    gasLimit: 200_000n,
    maxPriorityFeePerGas: tip,
    maxFeePerGas: maxFee,
  });
  return { hash: Transaction.from(raw).hash!, raw, nonce, maxFeePerGas: maxFee.toString(), maxPriorityFeePerGas: tip.toString() };
}

function receiptOf(hash: string, blockNumber = 100): TransactionReceipt {
  return { hash, blockNumber, status: 1, logs: [] } as unknown as TransactionReceipt;
}

test('fasterFees: a quarter more, at least the tip of the node and twice the base fee of now', () => {
  assert.deepEqual(fasterFees({ tip: 1n, maxFee: 2_000_001n }, { baseFee: 1_000_000n, tip: 1_000_000n }), { tip: 1_000_000n, maxFee: 3_000_000n });
  assert.deepEqual(fasterFees({ tip: 4_000_000n, maxFee: 40_000_000n }, { baseFee: 1_000_000n, tip: 1_000_000n }), {
    tip: 5_000_001n,
    maxFee: 50_000_001n,
  });
  // a chain without tips (Arbitrum, HyperEVM): the fee cap still rises
  assert.deepEqual(fasterFees({ tip: 0n, maxFee: 100n }, { baseFee: 10n, tip: 0n }), { tip: 1n, maxFee: 126n });
});

test('speedUp signs the same transaction (nonce, target, data, value, gas) with higher fees, stored before it goes out', async () => {
  const sent: string[] = [];
  let refuse = false;
  const provider = {
    getBlock: async () => ({ baseFeePerGas: 1_000_000n }),
    send: async (method: string) => (method === 'eth_maxPriorityFeePerGas' ? '0xf4240' : null),
    broadcastTransaction: async (raw: string) => {
      if (refuse) throw makeError('replacement transaction underpriced', 'REPLACEMENT_UNDERPRICED');
      sent.push(raw);
      return { hash: Transaction.from(raw).hash };
    },
  } as unknown as JsonRpcApiProvider;
  const chain = new Chain(provider, wallet, 8453n, () => {});
  // a swap with the minimal priority fee of 1 wei
  const tx = await signed(7, 1n, 2_000_001n);
  let stored: SignedTx | undefined;
  const result = await chain.speedUp(tx, (next) => {
    assert.equal(sent.length, 0, 'gespeichert, bevor sie rausgeht');
    stored = next;
  });
  assert.equal(result.status, 'sent');
  assert.equal(sent.length, 1);
  const again = Transaction.from(sent[0]!);
  const before = Transaction.from(tx.raw);
  assert.equal(again.nonce, 7);
  assert.equal(again.from, wallet.address);
  assert.equal(again.to, before.to);
  assert.equal(again.data, before.data);
  assert.equal(again.value, before.value);
  assert.equal(again.gasLimit, before.gasLimit);
  assert.equal(again.maxPriorityFeePerGas, 1_000_000n, 'die übliche Priority-Fee der Node');
  assert.equal(again.maxFeePerGas, 3_000_000n);
  assert.equal(stored?.hash, again.hash);
  assert.notEqual(again.hash, tx.hash);

  refuse = true;
  const refused = await chain.speedUp(tx, () => {});
  assert.equal(refused.status, 'refused');
});

test('checkPending finds the receipt of an older version and reports an earlier transaction that holds it back', async () => {
  const older = await signed(7, 1n, 2_000_001n);
  const newer = await signed(7, 1_000_000n, 3_000_000n);
  let latestNonce = 7;
  let mined: string | undefined;
  const rebroadcast: string[] = [];
  const provider = {
    getTransactionReceipt: async (hash: string) => (hash === mined ? receiptOf(hash, 123) : null),
    getTransactionCount: async () => latestNonce,
    broadcastTransaction: async (raw: string) => {
      rebroadcast.push(raw);
      return {};
    },
  } as unknown as JsonRpcApiProvider;
  const lock = new SendLock();
  const chain = new Chain(provider, wallet, 8453n, () => {}, 5, lock);
  const open = { ...newer, replaced: [older.hash] };

  // nothing mined, the nonce before it is mined: sent again, still waiting
  assert.deepEqual(await chain.checkPending(open, 0), { status: 'pending' });
  assert.deepEqual(rebroadcast, [newer.raw], 'die neueste Version geht noch einmal raus');

  // an earlier transaction of the wallet (nonce 5) is not mined: this one waits behind it
  latestNonce = 5;
  assert.deepEqual(await chain.checkPending(open, 0), { status: 'pending', waitsFor: 5 });

  // the older version made it into a block: that counts
  mined = older.hash;
  latestNonce = 8;
  const result = await chain.checkPending(open, 0);
  assert.equal(result.status, 'success');
  assert.equal(result.status === 'success' && result.receipt.hash, older.hash);
  assert.equal(lock.minNonce, 8);
  assert.equal(lock.minBlock, 123);
});

test('a sent transaction not mined in time is handed back as pending (the caller speeds it up)', async () => {
  let signedRaw: string | undefined;
  const provider = {
    getBlockNumber: async () => 10,
    getBlock: async () => ({ baseFeePerGas: 1_000_000n }),
    send: async (method: string) => (method === 'eth_maxPriorityFeePerGas' ? '0x1' : null),
    getTransactionCount: async () => 3,
    getBalance: async () => 10n ** 18n,
    estimateGas: async () => 100_000n,
    broadcastTransaction: async (raw: string) => ({ hash: Transaction.from(raw).hash }),
    getTransactionReceipt: async () => null,
  } as unknown as JsonRpcApiProvider;
  const chain = new Chain(provider, wallet, 8453n, () => {}, 5);
  chain.speedUpMs = 30;
  const started = Date.now();
  await assert.rejects(
    chain.send({ to: TO, data: '0x' }, { label: 'Test', onSigned: (tx) => (signedRaw = tx.raw), onBroadcastFailed: () => {} }),
    PendingError,
  );
  assert.ok(Date.now() - started < 2000, 'nicht drei Minuten warten');
  assert.equal(Transaction.from(signedRaw!).nonce, 3);
});

test('a signed transaction goes to every public RPC of the chain, other requests to one', async () => {
  const seen: { url: string; method: string }[] = [];
  const post = async (url: string, body: string) => {
    const { id, method } = JSON.parse(body) as { id: number; method: string };
    seen.push({ url, method });
    const result = method === 'eth_chainId' ? '0x2105' : method === 'eth_sendRawTransaction' ? `0x${'ab'.repeat(32)}` : '0x1';
    return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result }) };
  };
  const relaying = new PostRpcProvider('https://a.test', post, 8453n, { fallbacks: ['https://b.test', 'https://c.test'], relayTransactions: true });
  await relaying.send('eth_getBalance', [TO, 'latest']);
  await relaying.send('eth_sendRawTransaction', ['0x02']);
  for (let i = 0; i < 20 && seen.filter((each) => each.method === 'eth_sendRawTransaction').length < 3; i++) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(
    seen.filter((each) => each.method === 'eth_sendRawTransaction').map((each) => each.url).sort(),
    ['https://a.test', 'https://b.test', 'https://c.test'],
  );
  assert.deepEqual(seen.filter((each) => each.method === 'eth_getBalance').map((each) => each.url), ['https://a.test']);
  relaying.destroy();

  // an own RPC (maybe a private one): the transaction goes there only
  seen.length = 0;
  const own = new PostRpcProvider('https://own.test', post, 8453n, { fallbacks: ['https://b.test'] });
  await own.send('eth_sendRawTransaction', ['0x02']);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(seen.map((each) => each.url), ['https://own.test']);
  own.destroy();
});

test('sendAndWait (swaps, bots, bridge) sends a waiting transaction again with higher fees and takes the version mined', async () => {
  useDelay(() => new Promise((resolve) => setTimeout(resolve, 5)));
  try {
    const raws: string[] = [];
    const lock = new SendLock();
    const provider = {
      send: async (method: string, params: unknown[]) => {
        if (method === 'eth_estimateGas') return '0x186a0';
        if (method === 'eth_sendRawTransaction') {
          raws.push(params[0] as string);
          return Transaction.from(params[0] as string).hash;
        }
        throw new Error(method);
      },
      getTransactionCount: async () => 9,
      getBalance: async () => 10n ** 18n,
      // only the faster version gets into a block (the first one waits with too low a fee)
      getTransactionReceipt: async (hash: string) => (raws.length > 1 && hash === Transaction.from(raws[1]!).hash ? receiptOf(hash, 55) : null),
    };
    const home = {
      requireEngine: () => ({ address: wallet.address, sendLock: () => lock, signerOn: () => wallet }),
      provider: () => provider,
      fees: async () => ({ tip: 1_000_000n, maxFee: 3_000_000n }),
    } as unknown as WalletHome;
    const receipt = await sendAndWait(home, '8453', { to: TO, data: '0x' }, (message) => new Error(message), 60_000, 1);
    assert.equal(raws.length, 2);
    const [first, second] = raws.map((raw) => Transaction.from(raw));
    assert.equal(first!.nonce, second!.nonce);
    assert.ok(second!.maxPriorityFeePerGas! > first!.maxPriorityFeePerGas!);
    assert.ok(second!.maxFeePerGas! > first!.maxFeePerGas!);
    assert.equal(receipt.hash, second!.hash);
    assert.equal(lock.minNonce, 10);
  } finally {
    useDelay(undefined);
  }
});
