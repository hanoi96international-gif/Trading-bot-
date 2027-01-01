// All accounts of a program (Byreal's pools): of the nodes without a key only the official one answers that, and all
// other questions stay with the node they were with.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NoConnectionError } from '../src/no-connection.ts';
import { encodeBase64 } from '../src/solana/base.ts';
import { clmmProgram } from '../src/solana/clmm-programs.ts';
import { SolanaRpc } from '../src/solana/rpc.ts';

const [PUBLIC, OFFICIAL] = ['https://public.node', 'https://official.node'];
const POOL = '27x6aSxcAm6SoazoxmmTtFg6fWMQuNmdKJmHagq1DUZy';

function nodes(official: unknown) {
  const calls: { url: string; method: string; params: unknown[] }[] = [];
  const rpc = new SolanaRpc(
    async (url, body) => {
      const { id, method, params } = JSON.parse(body) as { id: number; method: string; params: unknown[] };
      calls.push({ url, method, params });
      if (method === 'getBlockHeight') return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result: 7 }) };
      // (publicnode's words, HTTP 403)
      if (url === PUBLIC) return { status: 403, body: JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Indexed requests require a personal token.' } }) };
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result: official }) };
    },
    [PUBLIC, OFFICIAL],
  );
  return { rpc, calls };
}
const account = (bytes: number[]) => ({ pubkey: POOL, account: { lamports: 1, owner: clmmProgram('byreal'), executable: false, rentEpoch: 0, space: bytes.length, data: [encodeBase64(Uint8Array.from(bytes)), 'base64'] } });

test('Solana: all accounts of a program come from the node that knows them, the others keep theirs', async () => {
  const { rpc, calls } = nodes([account([1, 2, 3])]);
  assert.deepEqual(await rpc.programAccounts(clmmProgram('byreal'), 1_544), [{ address: POOL, data: Uint8Array.from([1, 2, 3]) }]);
  assert.deepEqual(calls.map(({ url }) => url), [PUBLIC, OFFICIAL]);
  assert.deepEqual(calls[1]!.params, [clmmProgram('byreal'), { encoding: 'base64', commitment: 'confirmed', filters: [{ dataSize: 1_544 }] }]);
  await rpc.blockHeight();
  assert.equal(calls.at(-1)!.url, PUBLIC, 'der offizielle Knoten hat von einem Handy bald genug');
});

test('Solana: no accounts at all, or a holey answer, is no answer', async () => {
  for (const answer of [[], [null], [{ pubkey: POOL, account: null }]]) await assert.rejects(nodes(answer).rpc.programAccounts(clmmProgram('byreal'), 1_544), NoConnectionError);
});
