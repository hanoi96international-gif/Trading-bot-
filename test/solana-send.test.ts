// Sending on Solana over nodes that go silent: a transaction that may be on its way is never called refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HttpResponse } from '../src/http.ts';
import { encodeBase58 } from '../src/solana/base.ts';
import { keypairFromSecret } from '../src/solana/keys.ts';
import { SolanaRpc, SolanaSendError, sendAndConfirm, sendSigned } from '../src/solana/rpc.ts';
import { compileLegacyMessage, parseTransaction, signTransaction, transactionId, unsignedTransaction } from '../src/solana/tx.ts';
import { useDelay } from '../src/timers.ts';

const pair = keypairFromSecret(new Uint8Array(32).fill(7));
const signed = signTransaction(parseTransaction(unsignedTransaction(compileLegacyMessage(pair.address, [{ programId: '11111111111111111111111111111111', keys: [{ pubkey: pair.address, isSigner: true, isWritable: true }], data: new Uint8Array([2, 0, 0, 0]) }], encodeBase58(new Uint8Array(32).fill(9))))), pair);
const id = transactionId(signed);

type Answer = { result?: unknown; error?: { code: number; message: string } } | 'silent' | number;
/** Two nodes; `answer` says what each tells to a call. */
function rpcWith(answer: (node: 'a' | 'b', method: string, count: number) => Answer) {
  const calls: string[] = [];
  const post = async (url: string, body: string): Promise<HttpResponse> => {
    const { method } = JSON.parse(body) as { method: string };
    const node = url.includes('//a.') ? 'a' : 'b';
    calls.push(`${node}:${method}`);
    const said = answer(node, method, calls.filter((call) => call.endsWith(method)).length);
    if (said === 'silent') throw new Error('timeout');
    if (typeof said === 'number') return { status: said, body: '' };
    return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...said }) };
  };
  return { rpc: new SolanaRpc(post, ['https://a.test', 'https://b.test']), calls };
}
const confirmed = { result: { value: [{ err: null, confirmationStatus: 'confirmed' }] } };
const unknown = { result: { value: [null] } };
const quick = async (work: () => Promise<void>) => {
  useDelay(() => Promise.resolve());
  try {
    await work();
  } finally {
    useDelay(undefined);
  }
};

test('the first node takes it and is silent, the second one refuses it for that: it is through, not refused', () =>
  quick(async () => {
    for (const message of ['Transaction simulation failed: This transaction has already been processed', 'Transaction simulation failed: insufficient lamports']) {
      const { rpc } = rpcWith((node, method) => {
        if (method === 'sendTransaction') return node === 'a' ? 'silent' : { error: { code: -32002, message } };
        return method === 'getBlockHeight' ? { result: 5 } : confirmed;
      });
      assert.equal(await sendAndConfirm(rpc, signed, 100), id, message);
    }
  }));

test('a refusal without any doubt is one, also behind a node that only wants a pause', () =>
  quick(async () => {
    const refusal = { error: { code: -32002, message: 'Blockhash not found' } };
    const plain = rpcWith(() => refusal);
    await assert.rejects(sendAndConfirm(plain.rpc, signed, 100), /Der Knoten lehnt die Transaktion ab: Blockhash not found/);
    const busy = rpcWith((node) => (node === 'a' ? 429 : refusal));
    await assert.rejects(sendAndConfirm(busy.rpc, signed, 100), SolanaSendError);
    assert.deepEqual(busy.calls, ['a:sendTransaction', 'b:sendTransaction']);
  }));

test('one that never lands expires: said that nothing happened', () =>
  quick(async () => {
    const { rpc } = rpcWith((_node, method, count) => (method === 'sendTransaction' ? (count <= 2 ? 'silent' : { result: id }) : method === 'getBlockHeight' ? { result: 101 } : unknown));
    await assert.rejects(sendAndConfirm(rpc, signed, 100), (error: SolanaSendError) => error.expired && /abgelaufen/.test(error.message));
  }));

test('sendSigned (for a page): looks for it and sends the same again; a refusal is thrown', () =>
  quick(async () => {
    const taken = rpcWith((_node, method) => (method === 'sendTransaction' ? { result: id } : unknown));
    assert.equal(await sendSigned(taken.rpc, signed), true);
    assert.equal(taken.calls.length, 1);
    const found = rpcWith((_node, method) => (method === 'sendTransaction' ? 'silent' : confirmed));
    assert.equal(await sendSigned(found.rpc, signed), true);
    const later = rpcWith((_node, method, count) => (method === 'sendTransaction' ? (count <= 2 ? 'silent' : { result: id }) : unknown));
    assert.equal(await sendSigned(later.rpc, signed), true);
    const dead = rpcWith(() => 'silent');
    assert.equal(await sendSigned(dead.rpc, signed, 3), false);
    await assert.rejects(sendSigned(rpcWith(() => ({ error: { code: -32602, message: 'invalid transaction' } })).rpc, signed), /invalid transaction/);
  }));

test('JSON without an answer in it (a bare word or number): the next node is asked', async () => {
  for (const body of ['"Forbidden"', '5', 'null', '{}']) {
    const rpc = new SolanaRpc(async (url) => ({ status: 200, body: url.includes('//a.') ? body : '{"jsonrpc":"2.0","id":1,"result":7}' }), ['https://a.test', 'https://b.test']);
    assert.equal(await rpc.call('getBlockHeight', []), 7, body);
    const alone = new SolanaRpc(async () => ({ status: 200, body }), ['https://a.test']);
    await assert.rejects(alone.call('getBlockHeight', []), /a\.test antwortet ohne Ergebnis/, body);
  }
});
