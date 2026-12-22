import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Transaction, Wallet } from 'ethers';
import { SendLock, nextNonce } from '../src/chain.ts';
import { PostRpcProvider } from '../src/app/platform.ts';
import { hideable, privateRouteOf } from '../src/private-rpc.ts';
import { defaultSettings, privateRouteFor } from '../src/app/settings.ts';

const wallet = new Wallet(`0x${'11'.repeat(32)}`);
const ROUTER = '0x2626664c2603336E57B271c5C0b26F421741e481';
const sign = (data: string, nonce = 7) =>
  wallet.signTransaction({ to: ROUTER, data, nonce, chainId: 1, gasLimit: 100_000, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n, type: 2 });
const SWAP = '0x04e45aaf00';

/** Answers like an RPC; `private.*` hosts can refuse, the receipt can be missing. */
function network(options: { refuse?: string[]; mined?: boolean } = {}) {
  const sent: string[] = [];
  const post = async (url: string, body: string) => {
    const request = JSON.parse(body) as { id: number; method: string; params: string[] };
    if (request.method === 'eth_sendRawTransaction') {
      const host = new URL(url).host;
      sent.push(host);
      if (options.refuse?.includes(host)) return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message: 'nein' } }) };
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: request.id, result: Transaction.from(request.params[0]).hash }) };
    }
    const result = request.method === 'eth_getTransactionReceipt' ? (options.mined ? { blockNumber: '0x1' } : null) : '0x1';
    return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) };
  };
  return { sent, post };
}

const route = { urls: ['https://private.one', 'https://private.two'], waitMs: 20 };
const settle = () => new Promise((resolve) => setTimeout(resolve, 90));

test('only what a swap is worth hiding goes privately: no transfer, no approval, no plain coins', async () => {
  assert.equal(hideable(await sign(SWAP))!.nonce, 7);
  assert.equal(hideable(await sign('0x')), undefined);
  assert.equal(hideable(await sign(`0xa9059cbb${'00'.repeat(64)}`)), undefined);
  assert.equal(hideable(await sign(`0x095ea7b3${'00'.repeat(64)}`)), undefined);
  assert.equal(hideable('0x1234'), undefined);
});

test('a swap goes to the private RPC only, and publicly as well when no block took it in time', async () => {
  for (const mined of [true, false]) {
    const { sent, post } = network({ mined });
    const nonces: number[] = [];
    const provider = new PostRpcProvider('https://public.rpc', post as never, 1n, { privateRoute: () => route, onPrivate: (nonce) => nonces.push(nonce) });
    const raw = await sign(SWAP);
    assert.equal(await provider.send('eth_sendRawTransaction', [raw]), Transaction.from(raw).hash);
    assert.deepEqual(sent, ['private.one']);
    assert.deepEqual(nonces, [7]);
    await settle();
    assert.deepEqual(sent, mined ? ['private.one'] : ['private.one', 'public.rpc']);
    // the same nonce again (higher fees, sent once more): the public way at once
    await provider.send('eth_sendRawTransaction', [raw]);
    assert.equal(sent.at(-1), 'public.rpc');
    provider.destroy();
  }
});

test('a private RPC that refuses is passed over; none takes it: the public way', async () => {
  const first = network({ refuse: ['private.one'], mined: true });
  const provider = new PostRpcProvider('https://public.rpc', first.post as never, 1n, { privateRoute: () => route });
  await provider.send('eth_sendRawTransaction', [await sign(SWAP)]);
  assert.deepEqual(first.sent, ['private.one', 'private.two']);
  const second = network({ refuse: ['private.one', 'private.two'] });
  const other = new PostRpcProvider('https://public.rpc', second.post as never, 1n, { privateRoute: () => route });
  await other.send('eth_sendRawTransaction', [await sign(SWAP)]);
  assert.deepEqual(second.sent, ['private.one', 'private.two', 'public.rpc']);
  provider.destroy();
  other.destroy();
});

test('the next transaction does not reuse the nonce of one that only a private RPC knows', async () => {
  const lock = new SendLock();
  const provider = { getTransactionCount: async () => 7 } as never;
  assert.equal(await nextNonce(provider, wallet.address, lock), 7);
  lock.sentPrivately(7);
  assert.equal(await nextNonce(provider, wallet.address, lock), 8);
});

test('private routes: Ethereum and the BNB Chain, not with an own RPC URL or switched off', () => {
  const settings = defaultSettings();
  assert.ok(privateRouteOf('1') && privateRouteOf('56') && !privateRouteOf('8453'));
  assert.ok(privateRouteFor(settings, '1'));
  assert.equal(privateRouteFor({ ...settings, privateSend: false }, '1'), undefined);
  assert.equal(privateRouteFor({ ...settings, chains: { '1': { rpcUrl: 'https://eigene.rpc/x' } } }, '1'), undefined);
});
