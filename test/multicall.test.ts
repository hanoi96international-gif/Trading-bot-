import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Contract, Interface, isError } from 'ethers';
import { isDefinite } from '../src/apr.ts';
import { PostRpcProvider } from '../src/app/platform.ts';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from '../src/multicall.ts';

const coder = AbiCoder.defaultAbiCoder();
const multicall = new Interface([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);
const token = new Interface(['function balanceOf(address) view returns (uint256)', 'error Nope(uint256 code)']);
const A = '0x00000000000000000000000000000000000000a1';
const B = '0x00000000000000000000000000000000000000b2';
const C = '0x00000000000000000000000000000000000000c3';
const OWNER = '0x00000000000000000000000000000000000000ee';
const BLOCK_TIME = '0x0f28c97d';

/**
 * A chain: A answers 7, B reverts with a custom error, C reverts without data inside the batch (as if it ran out of
 * gas there) but answers 9 alone. `multicall: false` = no Multicall3 (an empty answer).
 */
function chain(options: { multicall?: boolean; fail?: boolean } = {}) {
  const requests: { method: string; to?: string; calls?: number; from?: string }[] = [];
  const single = (to: string): { result?: string; error?: unknown } => {
    if (to === A) return { result: coder.encode(['uint256'], [7n]) };
    if (to === B) return { error: { code: 3, message: 'execution reverted', data: token.encodeErrorResult('Nope', [42n]) } };
    return { result: coder.encode(['uint256'], [9n]) };
  };
  const post = async (_url: string, body: string) => {
    const { id, method, params } = JSON.parse(body) as { id: number; method: string; params: [{ to: string; data: string; from?: string }] };
    if (options.fail) return { status: 503, body: '' };
    const reply = (answer: object) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, ...answer }) });
    if (method !== 'eth_call') return reply({ result: '0x1' });
    const [tx] = params;
    if (tx.to.toLowerCase() === MULTICALL3.toLowerCase()) {
      const [calls] = multicall.decodeFunctionData('aggregate3', tx.data) as unknown as [[string, boolean, string][]];
      // (each bundle also asks the time of its block, as the last call)
      assert.deepEqual([calls.at(-1)![0].toLowerCase(), calls.at(-1)![2]], [MULTICALL3.toLowerCase(), BLOCK_TIME]);
      requests.push({ method, to: 'multicall', calls: calls.length - 1 });
      if (options.multicall === false) return reply({ result: '0x' });
      const rows = calls.map(([target]) => {
        const to = target.toLowerCase();
        if (to === MULTICALL3.toLowerCase()) return [true, coder.encode(['uint256'], [BigInt(Math.floor(Date.now() / 1000))])];
        if (to === C) return [false, '0x'];
        const answer = single(to);
        return answer.result ? [true, answer.result] : [false, (answer.error as { data: string }).data];
      });
      return reply({ result: multicall.encodeFunctionResult('aggregate3', [rows]) });
    }
    requests.push({ method, to: tx.to.toLowerCase(), from: tx.from });
    return reply(single(tx.to.toLowerCase()));
  };
  const provider = new PostRpcProvider('https://rpc.example', post, 8453n, { retryPauseMs: 1 });
  const balance = (address: string) => new Contract(address, token, provider).balanceOf(OWNER) as Promise<bigint>;
  return { provider, requests, balance };
}

test('aggregate3 calldata and results round trip; an empty answer means no Multicall3', () => {
  const data = aggregate3Data([{ to: A, data: '0x1234' }]);
  const [calls] = multicall.decodeFunctionData('aggregate3', data);
  assert.deepEqual(
    (calls as [string, boolean, string][]).map(([to, allow, callData]) => [to.toLowerCase(), allow, callData]),
    [[A, true, '0x1234']],
  );
  const encoded = multicall.encodeFunctionResult('aggregate3', [[[true, '0xabcd'], [false, '0x']]]);
  assert.deepEqual(decodeAggregate3(encoded, 2), [
    { success: true, returnData: '0xabcd' },
    { success: false, returnData: '0x' },
  ]);
  assert.equal(decodeAggregate3(encoded, 3), undefined, 'falsche Anzahl');
  assert.equal(decodeAggregate3('0x', 2), undefined);
  assert.equal(decodeAggregate3(`0x${'00'.repeat(32)}`, 2), undefined);
});

test('reads started together go out as one Multicall3 call; reverts behave as when asked alone', async () => {
  const { provider, requests, balance } = chain();
  const results = await Promise.allSettled([balance(A), balance(B), balance(C), balance(A.replace('a1', 'a2'))]);
  assert.deepEqual(
    requests.map((r) => r.to),
    ['multicall', C],
    'ein Bündel, dazu der Revert ohne Daten noch einmal allein',
  );
  assert.equal(requests[0]!.calls, 4);
  assert.deepEqual(results[0], { status: 'fulfilled', value: 7n });
  assert.equal(results[1]!.status, 'rejected');
  const reverted = (results[1] as PromiseRejectedResult).reason;
  assert.ok(isError(reverted, 'CALL_EXCEPTION'), String(reverted));
  assert.equal(reverted.revert?.name, 'Nope', 'eigener Fehler dekodiert');
  assert.ok(isDefinite(reverted), 'ein Revert ist endgültig, kein Netzfehler');
  assert.deepEqual(results[2], { status: 'fulfilled', value: 9n }, 'allein gefragt: die echte Antwort');
  assert.deepEqual(results[3], { status: 'fulfilled', value: 9n });

  // one call alone and calls with a sender are not batched
  requests.length = 0;
  assert.equal(await balance(A), 7n);
  await provider.call({ to: A, from: OWNER, data: token.encodeFunctionData('balanceOf', [OWNER]) });
  await Promise.all([provider.call({ to: A, from: OWNER, data: '0x70a08231' }), provider.call({ to: A, from: OWNER, data: '0x70a08232' })]);
  assert.deepEqual(
    requests.map((r) => [r.to, r.from]),
    [
      [A, undefined],
      [A, OWNER.toLowerCase()],
      [A, OWNER.toLowerCase()],
      [A, OWNER.toLowerCase()],
    ],
  );
  provider.destroy();
});

test('more than 50 reads: several batches', async () => {
  const { provider, requests, balance } = chain();
  const values = await Promise.all(Array.from({ length: 120 }, () => balance(A)).concat(Array.from({ length: 3 }, (_, i) => balance(`0x${(0xd0 + i).toString(16).padStart(40, '0')}`))));
  assert.equal(values.length, 123);
  assert.deepEqual(
    requests.map((r) => r.calls),
    [50, 50, 23],
  );
  provider.destroy();
});

test('no Multicall3 on the chain: the reads go out alone, from then on without trying again', async () => {
  const { provider, requests, balance } = chain({ multicall: false });
  assert.deepEqual(await Promise.all([balance(A), balance(C)]), [7n, 9n]);
  assert.deepEqual(
    requests.map((r) => r.to),
    ['multicall', A, C],
  );
  requests.length = 0;
  await Promise.all([balance(A), balance(C)]);
  assert.deepEqual(
    requests.map((r) => r.to),
    [A, C],
  );
  provider.destroy();
});

test('no Multicall3, perhaps only for a node in trouble: asked again after ten minutes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const options = { multicall: false };
  const { provider, requests, balance } = chain(options);
  await Promise.all([balance(A), balance(C)]);
  options.multicall = true;
  for (const [minutes, asked] of [[9, [A, A]], [2, ['multicall']]] as const) {
    requests.length = 0;
    t.mock.timers.tick(minutes * 60_000);
    await Promise.all([balance(A), balance(A)]);
    assert.deepEqual(requests.map((r) => r.to), asked, `nach weiteren ${minutes} Minuten`);
  }
  provider.destroy();
});

test('no answer for the batch: every read fails with the network error, nothing is asked twice per read', async () => {
  const { provider, balance } = chain({ fail: true });
  const results = await Promise.allSettled([balance(A), balance(B)]);
  for (const result of results) {
    assert.equal(result.status, 'rejected');
    assert.match(String((result as PromiseRejectedResult).reason), /HTTP 503/);
  }
  provider.destroy();
});

test('batchCalls: false sends every read alone', async () => {
  const requests: string[] = [];
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id, params } = JSON.parse(body) as { id: number; params: [{ to: string }] };
      requests.push(params[0].to);
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result: coder.encode(['uint256'], [1n]) }) };
    },
    8453n,
    { batchCalls: false },
  );
  const contract = (address: string) => new Contract(address, token, provider).balanceOf(OWNER) as Promise<bigint>;
  await Promise.all([contract(A), contract(B)]);
  assert.deepEqual(requests, [A, B]);
  provider.destroy();
});

test('a batch that fails in an unexpected way still answers every call (an open call held the bot for good)', async () => {
  const { provider, balance } = chain();
  // a bug while answering a revert: before 1.11.1 the calls of the batch stayed open forever
  (provider as unknown as { getRpcError: () => never }).getRpcError = () => {
    throw new Error('kaputt');
  };
  const timeout = new Promise<'offen'>((resolve) => setTimeout(() => resolve('offen'), 2000).unref());
  const results = await Promise.race([Promise.allSettled([balance(A), balance(B)]), timeout]);
  assert.notEqual(results, 'offen', 'jeder Aufruf bekommt eine Antwort');
  const [a, b] = results as PromiseSettledResult<bigint>[];
  assert.equal(a!.status, 'fulfilled');
  assert.equal(b!.status, 'rejected');
  assert.match(String((b as PromiseRejectedResult).reason), /kaputt/);
});
