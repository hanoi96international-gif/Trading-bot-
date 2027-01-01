// A node in trouble does not always say so with an HTTP error: the app must ask the next one anyway. The answers are
// those of the real nodes (30.12.2026).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Contract, Interface, makeError } from 'ethers';
import { isDefinite } from '../src/apr.ts';
import { isNoAnswer, latestBaseFee } from '../src/chain.ts';
import { type PostFn, PostRpcProvider } from '../src/app/platform.ts';
import { MULTICALL3 } from '../src/multicall.ts';

const A = 'https://a.example';
const B = 'https://b.example';
type Reply = { status?: number; body?: string; result?: unknown; error?: unknown };

/** Two nodes of Unichain: A answers with `say`, B is well and at block 16. */
function pair(say: (method: string) => Reply | undefined, options: { fallbacks?: string[] } = {}) {
  const calls: string[] = [];
  const notes: string[] = [];
  const post: PostFn = async (url, body) => {
    const { id, method } = JSON.parse(body) as { id: number; method: string };
    const reply = (answer: Reply) => ({ status: answer.status ?? 200, body: answer.body ?? JSON.stringify({ jsonrpc: '2.0', id, ...('result' in answer ? { result: answer.result } : { error: answer.error }) }) });
    if (method === 'eth_chainId') return reply({ result: '0x82' });
    calls.push(`${new URL(url).host[0]} ${method}`);
    const own = url === A ? say(method) : undefined;
    return reply(own ?? { result: method === 'eth_blockNumber' ? '0x10' : '0x7' });
  };
  const provider = new PostRpcProvider(A, post, 130n, { fallbacks: options.fallbacks ?? [B], onSwitch: (note) => notes.push(note), retryPauseMs: 1 });
  return { provider, calls, notes };
}

test('Unichain, 30.12.2026: nothing behind the gateway, but HTTP 200 and block 0', async () => {
  const { provider, calls, notes } = pair((method) =>
    method === 'eth_blockNumber' ? { result: '0x0' } : { status: 503, error: { code: -32011, message: 'no backend is currently healthy to serve traffic' } },
  );
  assert.equal(await provider.getBlockNumber(), 16, 'nie Block 0');
  assert.deepEqual(calls, ['a eth_blockNumber', 'b eth_blockNumber']);
  assert.deepEqual(notes, ['RPC a.example ist gestört (nennt keinen Block): Ich frage vorübergehend über b.example und später wieder über a.example.']);
  provider.destroy();

  const alone = pair(() => ({ result: '0x0' }), { fallbacks: [] });
  await assert.rejects(alone.provider.getBlockNumber(), (error) => isNoAnswer(error) && /a\.example ist gestört \(nennt keinen Block\)/.test(String(error)));
  // and no balance of 0 either: it is the one of the chain's first block
  const empty = '0x00000000000000000000000000000000000000a1';
  await assert.rejects(alone.provider.getBalance(empty), (error) => isNoAnswer(error) && /nennt keinen Block/.test(String(error)));
  alone.provider.destroy();
  // from a node that has the chain 0 is a fine answer
  const well = pair((method) => ({ result: method === 'eth_blockNumber' ? '0x3e4c764' : '0x0' }));
  assert.equal(await well.provider.getBalance(empty), 0n);
  assert.deepEqual(well.calls, ['a eth_getBalance', 'a eth_blockNumber']);
  well.provider.destroy();
});

// ------------------------------------------------------------------ a gateway that has lost its nodes

/** What Ink's node says of the chain's first block (rpc-gel.inkonchain.com, 1 January 2027): Multicall3 is there, nothing else is. */
const INK_GENESIS = 0x6753162b;
const INK_NPM = '0xC0836E5B058BBE22ae2266e1AC488A1A0fD8DCE8';

/** Nodes of Ink; `lost()`: the gateway has no nodes behind it and answers at block 0. */
function ink(lost: Record<string, () => boolean>, options: { multicallAtGenesis?: boolean; quiet?: boolean; poor?: boolean } = {}) {
  const calls: string[] = [];
  const notes: string[] = [];
  const urls = Object.keys(lost);
  const post: PostFn = async (url, body) => {
    const { id, method, params } = JSON.parse(body) as { id: number; method: string; params: [{ to: string; data: string }] };
    const reply = (result: unknown) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', result, id }) });
    if (method === 'eth_chainId') return reply('0xdef1');
    calls.push(`${new URL(url).host[0]} ${method}`);
    const genesis = lost[url]!();
    const time = BigInt(genesis ? INK_GENESIS : now() - 1);
    if (method === 'eth_blockNumber') return reply(genesis ? '0x0' : '0x3e4c764');
    if (method === 'eth_getBlockByNumber') return reply({ number: genesis ? '0x0' : '0x3e4c764', timestamp: `0x${time.toString(16)}` });
    if (method === 'eth_getCode') return reply(genesis ? '0x' : '0x6080604052');
    if (method === 'eth_getBalance' || method === 'eth_getTransactionCount') return reply(genesis || options.poor ? '0x0' : '0x5');
    if (genesis && options.multicallAtGenesis === false) return reply('0x');
    const [list] = multicall.decodeFunctionData('aggregate3', params[0].data) as unknown as [[string, boolean, string][]];
    // a call to an address without code goes through and says nothing
    return reply(multicall.encodeFunctionResult('aggregate3', [list.map(([to]) => [true, to.toLowerCase() === MULTICALL3.toLowerCase() ? coder.encode(['uint256'], [time]) : genesis ? '0x' : coder.encode(['uint256'], [7n])])]));
  };
  const provider = new PostRpcProvider(urls[0]!, post, 57073n, { fallbacks: urls.slice(1), ...(options.quiet ? {} : { onSwitch: (note: string) => notes.push(note) }), retryPauseMs: 1 });
  const balance = (address: string) => new Contract(address, token, provider).balanceOf(MULTICALL3) as Promise<bigint>;
  const read = () => Promise.all([balance('0x00000000000000000000000000000000000000a1'), balance('0x00000000000000000000000000000000000000b2')]);
  return { provider, calls, notes, read };
}

test('Ink, 01.01.2027: a gateway without nodes reads at block 0: no contract, no money and no transaction is not the truth', async () => {
  const alone = ink({ [A]: () => true });
  for (const ask of [() => alone.provider.getCode(INK_NPM), () => alone.provider.getBalance(INK_NPM), () => alone.provider.getTransactionCount(INK_NPM), () => alone.provider.getBlock('latest')]) {
    await assert.rejects(ask(), (error) => isNoAnswer(error) && /a\.example ist gestört \(nennt keinen Block\)/.test(String(error)), String(ask));
  }
  alone.provider.destroy();

  const two = ink({ [A]: () => true, [B]: () => false });
  assert.equal(await two.provider.getCode(INK_NPM), '0x6080604052');
  assert.deepEqual(two.calls, ['a eth_getCode', 'a eth_blockNumber', 'b eth_getCode']);
  assert.deepEqual(two.notes, ['RPC a.example ist gestört (nennt keinen Block): Ich frage vorübergehend über b.example und später wieder über a.example.']);
  two.provider.destroy();
});

test('Ink, 01.01.2027: reads asked together at block 0 are no answer (an empty one would count as „no such contract“)', async () => {
  const alone = ink({ [A]: () => true });
  await assert.rejects(alone.read(), (error) => isNoAnswer(error) && !isDefinite(error) && /nennt keinen Block/.test(String(error)));
  alone.provider.destroy();

  const two = ink({ [A]: () => true, [B]: () => false });
  assert.deepEqual(await two.read(), [7n, 7n]);
  assert.deepEqual(two.calls, ['a eth_call', 'a eth_blockNumber', 'b eth_call']);
  two.provider.destroy();

  // its nodes come back between the answer and the question for the block: asked again all the same
  let answers = 0;
  const back = ink({ [A]: () => ++answers === 1 });
  assert.deepEqual(await back.read(), [7n, 7n]);
  assert.deepEqual(back.calls, ['a eth_call', 'a eth_blockNumber', 'a eth_call']);
  back.provider.destroy();
});

test('Ink, 01.01.2027: also with one node only, and nobody to tell, a bundle from block 0 is no answer', async () => {
  const alone = ink({ [A]: () => true }, { quiet: true });
  await assert.rejects(alone.read(), (error) => isNoAnswer(error) && /nennt keinen Block/.test(String(error)));
  alone.provider.destroy();
  // and a node that has just answered from a new block is not asked for its number as well
  const well = ink({ [A]: () => false }, { quiet: true, poor: true });
  await well.read();
  assert.equal(await well.provider.getBalance(INK_NPM), 0n);
  assert.deepEqual(well.calls, ['a eth_call', 'a eth_getBalance']);
  well.provider.destroy();
});

test('a chain whose first block had no Multicall3: the node is at fault, and the reads go together again once it is back', async () => {
  let lost = true;
  const { provider, calls, read } = ink({ [A]: () => lost }, { multicallAtGenesis: false });
  await assert.rejects(read(), (error) => isNoAnswer(error));
  lost = false;
  calls.length = 0;
  assert.deepEqual(await read(), [7n, 7n]);
  assert.deepEqual(calls, ['a eth_call']);
  provider.destroy();
});

test('a phone whose clock is half a year ahead: the chain counts, asked about once', async () => {
  const { provider, calls, read } = clocks({ [A]: 180 * 86_400 });
  assert.equal(await read(), 'a');
  calls.length = 0;
  assert.equal(await read(), 'a');
  assert.deepEqual(calls, ['a eth_call']);
  provider.destroy();
  // also while nobody else can confirm it: no second and third request with every read
  const lonely = clocks({ [A]: 180 * 86_400, [B]: 'silent' });
  await lonely.read();
  lonely.calls.length = 0;
  await lonely.read();
  assert.deepEqual(lonely.calls, ['a eth_call']);
  lonely.provider.destroy();
});

test('a node that says with HTTP 200 (or 401, 403) that it is in trouble: the next one is asked', async () => {
  const troubles: Reply[] = [
    { error: { code: -32011, message: 'no backend is currently healthy to serve traffic' } },
    { error: { code: -32016, message: 'over rate limit' } },
    { error: { code: -32005, message: 'daily request count exceeded, request rate limited' } },
    { error: { code: 429, message: "Your app has exceeded its compute units per second capacity." } },
    { error: { code: -32001, message: "You've reached the usage limit for your current plan." } },
    { error: { code: 12, message: "Can't route your request to suitable provider" } },
    { status: 401, error: { code: -32000, message: 'Unauthorized: You must authenticate your request with an API key.' } },
    { status: 403, body: '<html><title>403 Forbidden</title></html>' },
    { status: 404, body: 'default backend - 404' },
    { status: 403, body: '{"title":"Error 1015","status":403}' },
    { body: '<!doctype html><title>This domain is for sale</title>' },
    { body: '' },
    { body: '{}' },
    // JSON, but no answer: a bare word or number
    { body: '"Forbidden"' },
    { body: '5' },
    { body: 'null' },
    // an answer with a hole where there always is a number
    { body: '{"jsonrpc":"2.0","id":1,"result":null}' },
    { body: '{"jsonrpc":"2.0","id":1,"result":null,"error":null}' },
    { body: `{"jsonrpc":"2.0","id":1,"result":"0x${'0'.repeat(5000)}` },
    // dRPC for Ink, 1 January 2027, as long as it had no node for the chain
    { status: 400, body: '{"id":1,"jsonrpc":"2.0","error":{"message":"the method eth_gasPrice does not exist/is not available","code":-32601}}' },
  ];
  for (const trouble of troubles) {
    const { provider, calls } = pair(() => trouble);
    assert.equal(await provider.send('eth_gasPrice', []), '0x7', JSON.stringify(trouble));
    await provider.send('eth_gasPrice', []);
    assert.deepEqual(calls, ['a eth_gasPrice', 'b eth_gasPrice', 'b eth_gasPrice'], `${JSON.stringify(trouble).slice(0, 90)}: danach eine Weile nicht mehr gefragt`);
    provider.destroy();
  }
});

test('a receipt, a transaction or a block by its number that is not there is an answer; the newest block is always there', async () => {
  const nothing: Reply = { body: '{"jsonrpc":"2.0","id":1,"result":null}' };
  for (const [method, params] of [['eth_getTransactionReceipt', [`0x${'ab'.repeat(32)}`]], ['eth_getTransactionByHash', [`0x${'ab'.repeat(32)}`]], ['eth_getBlockByNumber', ['0x5', false]]] as [string, unknown[]][]) {
    const { provider, calls } = pair(() => nothing);
    assert.equal(await provider.send(method, params), null);
    assert.deepEqual(calls, [`a ${method}`]);
    provider.destroy();
  }
  const { provider, calls } = pair(() => nothing);
  await provider.send('eth_getBlockByNumber', ['latest', false]);
  assert.deepEqual(calls, ['a eth_getBlockByNumber', 'b eth_getBlockByNumber']);
  provider.destroy();
});

test('a refusal of the request itself is an answer: no other node is asked', async () => {
  const refusals: Reply[] = [
    { status: 400, error: { code: -32602, message: 'block range greater than 1000 max' } },
    { status: 413, error: { code: -32614, message: 'eth_getLogs is limited to a 10,000 range' } },
    { error: { code: -32000, message: 'logs matched by query exceeds limit of 10000' } },
    { error: { code: -32701, message: 'exceed maximum block range: 50000' } },
    { status: 403, error: { code: -32602, message: 'Archive requests require a personal token. Get one at: https://crypto.allnodes.com/publicnode' } },
    { status: 403, error: { code: -32601, message: 'rpc method is not whitelisted' } },
    { error: { code: -32000, message: 'historical state 6116c1 is not available' } },
    { error: { code: -32001, message: 'block not found: 0xfffffffffff' } },
    { error: { code: -32000, message: 'insufficient funds for gas * price + value' } },
    { error: { code: 3, message: 'execution reverted: Unauthorized', data: '0x82b42900' } },
    { error: { code: -32000, message: 'execution reverted: rate limit exceeded' } },
  ];
  for (const refusal of refusals) {
    const { provider, calls } = pair(() => refusal);
    await assert.rejects(provider.send('eth_getLogs', [{}]));
    assert.deepEqual(calls, ['a eth_getLogs'], JSON.stringify(refusal));
    provider.destroy();
  }
  // a contract that refuses with such words has refused
  const { provider } = pair(() => refusals.at(-1));
  await assert.rejects(provider.call({ to: '0x00000000000000000000000000000000000000a1', from: '0x00000000000000000000000000000000000000ee', data: '0x' }), (error) => isDefinite(error) && !isNoAnswer(error));
  provider.destroy();
});

test('what a node says to a signed transaction goes to the sender, whatever it is', async () => {
  const { provider, calls } = pair(() => ({ error: { code: -32005, message: 'rate limited' } }));
  await assert.rejects(provider.send('eth_sendRawTransaction', ['0x02']), /rate limited/);
  assert.deepEqual(calls, ['a eth_sendRawTransaction']);
  provider.destroy();
});

// ------------------------------------------------------------------ a node that stands still

const coder = AbiCoder.defaultAbiCoder();
const multicall = new Interface([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
  'function getCurrentBlockTimestamp() view returns (uint256)',
]);
const token = new Interface(['function balanceOf(address) view returns (uint256)']);
const now = () => Math.floor(Date.now() / 1000);

/** Nodes with the age of their newest block (s); each answers a balance with its own number. */
function clocks(ages: Record<string, number | (() => number) | 'silent'>, urls = Object.keys(ages)) {
  const calls: string[] = [];
  const notes: string[] = [];
  const post: PostFn = async (url, body) => {
    const { id, method, params } = JSON.parse(body) as { id: number; method: string; params: [{ to: string; data: string }] };
    const name = new URL(url).host[0]!;
    const reply = (result: unknown) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result }) });
    if (method === 'eth_chainId') return reply('0x2105');
    calls.push(`${name} ${method}`);
    const age = ages[url]!;
    if (age === 'silent') return { status: 503, body: '' };
    const time = BigInt(now() - (typeof age === 'function' ? age() : age));
    if (method === 'eth_blockNumber') return reply('0x10');
    if (method === 'eth_getBlockByNumber') return reply({ timestamp: `0x${time.toString(16)}` });
    const [list] = multicall.decodeFunctionData('aggregate3', params[0].data) as unknown as [[string, boolean, string][]];
    const rows = list.map(([to]) => [true, coder.encode(['uint256'], [to.toLowerCase() === MULTICALL3.toLowerCase() ? time : BigInt(name.charCodeAt(0))])]);
    return reply(multicall.encodeFunctionResult('aggregate3', [rows]));
  };
  const provider = new PostRpcProvider(urls[0]!, post, 8453n, { fallbacks: urls.slice(1), onSwitch: (note) => notes.push(note), retryPauseMs: 1 });
  const read = async () => {
    const balance = (address: string) => new Contract(address, token, provider).balanceOf(MULTICALL3) as Promise<bigint>;
    const [one, two] = await Promise.all([balance('0x00000000000000000000000000000000000000a1'), balance('0x00000000000000000000000000000000000000b2')]);
    assert.equal(one, two);
    return String.fromCharCode(Number(one));
  };
  return { provider, calls, notes, read };
}

test('a node that stands still: the same reads come from the next one, and it is left alone', async () => {
  const { provider, calls, notes, read } = clocks({ [A]: 3 * 3600, [B]: 2 });
  assert.equal(await read(), 'b', 'nicht die drei Stunden alten Stände');
  assert.deepEqual(calls, ['a eth_call', 'a eth_getBlockByNumber', 'b eth_getBlockByNumber', 'b eth_call']);
  assert.deepEqual(notes, ['RPC a.example hinkt 3 h hinterher: Ich frage vorübergehend über b.example und später wieder über a.example.']);
  calls.length = 0;
  assert.equal(await read(), 'b');
  assert.deepEqual(calls, ['b eth_call']);
  provider.destroy();
});

test('it stands still only later, with a phone whose clock is wrong: found by comparing with before', async () => {
  let age = -900; // the phone is 15 minutes slow: blocks seem to come from the future
  const { provider, read } = clocks({ [A]: () => age, [B]: -898 });
  assert.equal(await read(), 'a');
  age = -600;
  assert.equal(await read(), 'b', '5 Minuten zurück, auch wenn der Block „neuer“ als die Uhr ist');
  provider.destroy();
});

test('a wrong clock, a quiet chain and a halted one are no reason to leave a node', async () => {
  const fast = clocks({ [A]: 900, [B]: 901 });
  assert.equal(await fast.read(), 'a', 'die Uhr des Handys geht 15 Minuten vor');
  fast.calls.length = 0;
  assert.equal(await fast.read(), 'a');
  assert.deepEqual(fast.calls, ['a eth_call'], 'nicht jedes Mal nachgefragt');
  assert.deepEqual(fast.notes, [], 'keine Meldung: Es steht nichts');
  fast.provider.destroy();

  let age = 1;
  const halted = clocks({ [A]: () => age, [B]: () => age });
  assert.equal(await halted.read(), 'a');
  age = 1500;
  assert.equal(await halted.read(), 'a');
  assert.deepEqual(halted.notes, ['Der neueste Block ist 25 min alt, bei allen Knoten: So lange die Chain steht, gelten Kurse und Guthaben von da.']);
  await halted.read();
  assert.equal(halted.notes.length, 1);
  halted.provider.destroy();
});

test('nobody else answers: the old answer is better than none, and the others are asked again soon', async () => {
  const { provider, notes, read } = clocks({ [A]: 3600, [B]: 'silent' });
  assert.equal(await read(), 'a');
  assert.deepEqual(notes, []);
  provider.destroy();
  const only = clocks({ [A]: 3600 });
  assert.equal(await only.read(), 'a');
  only.provider.destroy();
});

test('one of many machines behind the same address is old: asked again, the address is not left alone', async () => {
  const ages = [600, 1, 1];
  const { provider, notes, read } = clocks({ [A]: () => ages.shift() ?? 1, [B]: 1 });
  assert.equal(await read(), 'a');
  assert.deepEqual(notes, []);
  assert.equal(new URL(provider.currentUrl).host, 'a.example');
  provider.destroy();
});

test('HyperEVM, 01.01.2027: a node that does not find its own newest block is passed over; for a block by its number it is only behind', async () => {
  const lost = { error: { code: -32603, message: 'invalid block height: 55452717' } };
  const { provider, calls } = pair((method) => (method === 'eth_chainId' ? undefined : lost));
  assert.equal(await provider.send('eth_getBlockByNumber', ['latest', false]), '0x7');
  assert.deepEqual(calls, ['a eth_getBlockByNumber', 'b eth_getBlockByNumber']);
  provider.destroy();
  const pinned = pair(() => lost);
  await assert.rejects(pinned.provider.send('eth_getBlockByNumber', ['0x34e23ed', false]), /invalid block height/);
  assert.ok(pinned.calls.every((call) => call.startsWith('a ')), pinned.calls.join());
  pinned.provider.destroy();
  // a contract may say the same words
  const contract = pair(() => ({ error: { code: 3, message: 'execution reverted: unknown block', data: '0x' } }));
  await assert.rejects(contract.provider.send('eth_call', [{ to: MULTICALL3, data: '0x12345678' }, 'latest']), /unknown block|reverted/);
  assert.ok(contract.calls.every((call) => call.startsWith('a ')));
  contract.provider.destroy();
});

test('the base fee, where nobody finds the newest block: the gas price; a real refusal is none', async () => {
  const lost = makeError('could not coalesce error', 'UNKNOWN_ERROR', { error: { code: -32603, message: 'invalid block height: 55452717' } } as never);
  const asked: string[] = [];
  const node = (block: () => Promise<unknown>) => ({ getBlock: block, send: async (method: string) => (asked.push(method), '0x64') }) as never;
  assert.equal(await latestBaseFee(node(async () => Promise.reject(lost))), 100n);
  assert.deepEqual(asked, ['eth_gasPrice']);
  assert.equal(await latestBaseFee(node(async () => ({ baseFeePerGas: 7n }))), 7n);
  assert.equal(await latestBaseFee(node(async () => null)), 0n);
  await assert.rejects(latestBaseFee(node(async () => Promise.reject(new Error('method not supported')))), /not supported/);
  assert.equal(asked.length, 1);
});
