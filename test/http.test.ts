import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PostFn, PostRpcProvider, fetchChainId } from '../src/app/platform.ts';
import { redact } from '../src/http.ts';
import { sendTelegram } from '../src/notify.ts';

const TOKEN = '123456789:AAHgeheimgeheimgeheimgeheim';
const RPC = 'https://base-mainnet.example.com/v2/geheimer-api-key';
/** A request that fails with the whole URL in the error text (as some HTTP stacks do). */
const failing = async (url: string): Promise<never> => {
  throw new Error(`unexpected end of stream on ${url}`);
};

test('redact removes the path of the URL, where keys and tokens are', () => {
  assert.equal(redact(`Fehler bei ${RPC}`, RPC), 'Fehler bei https://base-mainnet.example.com/…');
  assert.equal(redact('fetch failed', RPC), 'fetch failed');
  assert.equal(redact('Fehler bei https://rpc.example/', 'https://rpc.example/'), 'Fehler bei https://rpc.example/');
});

test('no Telegram token and no RPC key in error messages', async () => {
  const warnings: string[] = [];
  assert.equal(await sendTelegram(TOKEN, '42', 'Test', (message) => warnings.push(message), failing), false);
  assert.equal(warnings.length, 1);
  assert.ok(!warnings[0]!.includes('geheim'), warnings[0]);

  await assert.rejects(fetchChainId(RPC, failing), (error: Error) => !error.message.includes('geheim'));
  const provider = new PostRpcProvider(RPC, failing, 8453n);
  await assert.rejects(provider.getBlockNumber(), (error: Error) => !error.message.includes('geheim'));
  provider.destroy();
});

/** RPCs by URL: each answers eth_chainId with its chain and everything else with `status` (or HTTP 200). */
function rpcs(nodes: Record<string, { chain: bigint; status?: number }>): { post: PostFn; calls: string[] } {
  const calls: string[] = [];
  const post: PostFn = async (url, body) => {
    const { id, method } = JSON.parse(body) as { id: number; method: string };
    calls.push(`${new URL(url).host} ${method}`);
    const node = nodes[url];
    if (!node) throw new Error('unbekannter Host');
    if (method === 'eth_chainId') return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result: `0x${node.chain.toString(16)}` }) };
    if (node.status && node.status !== 200) return { status: node.status, body: '{"error":"too many requests"}' };
    const result = method === 'eth_sendRawTransaction' ? `0x${'ab'.repeat(32)}` : '0x10';
    return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result }) };
  };
  return { post, calls };
}

test('HTTP 429: the request goes to a backup RPC of the same chain at once, the limited one is left alone', async () => {
  const { post, calls } = rpcs({
    'https://limited.example': { chain: 8453n, status: 429 },
    'https://other-chain.example': { chain: 10n },
    'https://backup.example': { chain: 8453n },
  });
  const notes: string[] = [];
  const provider = new PostRpcProvider('https://limited.example', post, 8453n, {
    fallbacks: ['https://other-chain.example', 'https://backup.example'],
    onSwitch: (message) => notes.push(message),
    retryPauseMs: 1,
  });
  assert.equal(await provider.getBlockNumber(), 16);
  assert.deepEqual(calls, [
    'limited.example eth_blockNumber',
    'other-chain.example eth_chainId', // wrong chain: never asked for data
    'backup.example eth_chainId',
    'backup.example eth_blockNumber',
  ]);
  assert.equal(notes.length, 1);
  assert.match(notes[0]!, /limited\.example begrenzt die Anfragen \(HTTP 429\): Ich frage vorübergehend über backup\.example/);
  calls.length = 0;
  assert.equal(await provider.getBlockNumber(), 16);
  assert.deepEqual(calls, ['backup.example eth_blockNumber']);
  assert.equal(new URL(provider.currentUrl).host, 'backup.example');
  provider.destroy();
});

test('a signed transaction goes to a backup RPC only after a clear 429, not after a gateway error', async () => {
  const limited = rpcs({ 'https://a.example': { chain: 8453n, status: 429 }, 'https://b.example': { chain: 8453n } });
  const first = new PostRpcProvider('https://a.example', limited.post, 8453n, { fallbacks: ['https://b.example'], retryPauseMs: 1 });
  await first.send('eth_sendRawTransaction', ['0x02']);
  assert.ok(limited.calls.includes('b.example eth_sendRawTransaction'));
  first.destroy();

  const gateway = rpcs({ 'https://a.example': { chain: 8453n, status: 502 }, 'https://b.example': { chain: 8453n } });
  const second = new PostRpcProvider('https://a.example', gateway.post, 8453n, { fallbacks: ['https://b.example'], retryPauseMs: 1 });
  await assert.rejects(second.send('eth_sendRawTransaction', ['0x02']), /HTTP 502/);
  assert.deepEqual(gateway.calls, ['a.example eth_sendRawTransaction']);
  // reads go on over the backup
  assert.equal(await second.getBlockNumber(), 16);
  second.destroy();
});

test('one RPC only: one more try after a short pause, then the error; HTTP 4xx is the answer, no retry', async () => {
  let tries = 0;
  const provider = new PostRpcProvider(
    'https://only.example',
    async (_url, body) => {
      tries++;
      const { id } = JSON.parse(body) as { id: number };
      return tries === 1 ? { status: 503, body: '' } : { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result: '0x20' }) };
    },
    8453n,
    { retryPauseMs: 1 },
  );
  assert.equal(await provider.getBlockNumber(), 32);
  assert.equal(tries, 2);
  provider.destroy();

  let asked = 0;
  const bad = new PostRpcProvider(
    'https://only.example',
    async () => {
      asked++;
      return { status: 400, body: 'bad request' };
    },
    8453n,
    { fallbacks: ['https://b.example'], retryPauseMs: 1 },
  );
  await assert.rejects(bad.getBlockNumber(), /HTTP 400/);
  assert.equal(asked, 1);
  bad.destroy();
});

test('one RPC only, and it has just refused others: a new request is asked at once and again after a pause', async () => {
  // (Robinhood Chain has one node, it takes about 25 requests a second: an offer with 60 of them got "HTTP 429" at once)
  let [free, tries] = [false, 0];
  const provider = new PostRpcProvider(
    'https://only.example',
    async (_url, body) => {
      tries++;
      const { id } = JSON.parse(body) as { id: number };
      return free ? { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result: '0x20' }) } : { status: 429, body: '' };
    },
    8453n,
    { retryPauseMs: 5 },
  );
  await assert.rejects(provider.getBlockNumber(), /HTTP 429/);
  assert.equal(tries, 2);
  const [first, second] = [provider.getBlockNumber(), provider.getBlockNumber()];
  setTimeout(() => (free = true), 1);
  assert.deepEqual(await Promise.all([first, second]), [32, 32]);
  tries = 0;
  free = false;
  await assert.rejects(provider.getBlockNumber(), /HTTP 429/);
  assert.equal(tries, 2, 'nicht ohne Ende');
  provider.destroy();
});

test('HTTP 4xx with a JSON-RPC error: its message is kept (without the key in the URL)', async () => {
  const provider = new PostRpcProvider(
    RPC,
    async (_url, body) => {
      const { id } = JSON.parse(body) as { id: number };
      const message = body.includes('eth_getLogs') ? 'block range greater than 1000 max' : `bad key ${new URL(RPC).pathname}`;
      return { status: 400, body: JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32602, message } }) };
    },
    8453n,
  );
  const error = (await provider.getLogs({ fromBlock: 0, toBlock: 5000 }).then(
    () => assert.fail('keine Ablehnung'),
    (e: unknown) => e,
  )) as Error & { info?: { error?: { message?: string } } };
  assert.match(error.message, /HTTP 400: block range greater than 1000 max/);
  assert.equal(error.info?.error?.message, 'block range greater than 1000 max');
  const other = (await provider.getBlockNumber().then(
    () => assert.fail('keine Ablehnung'),
    (e: unknown) => e,
  )) as Error;
  assert.ok(!other.message.includes('geheimer-api-key'), other.message);
  provider.destroy();
});
