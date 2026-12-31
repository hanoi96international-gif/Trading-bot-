import assert from 'node:assert/strict';
import test from 'node:test';
import { AbiCoder, Interface, id } from 'ethers';
import { GAIN, type RehearsalStep, gainPlaces, playAsWallet, refusalWords, rehearsalCall, rehearse, wordOf } from '../src/rehearsal.ts';
import { REHEARSAL_CODE } from '../src/rehearsal-code.ts';

const ME = '0x1111111111111111111111111111111111111111';
const TOKEN = '0x2222222222222222222222222222222222222222';
const ROUTER = '0x3333333333333333333333333333333333333333';
const NOBODY = `0x${'00'.repeat(20)}`;
const coder = AbiCoder.defaultAbiCoder();
const contract = new Interface(['function compare(tuple(address to, uint256 value, bytes data, bool soft, address gainOf, uint256[] gainAt)[][] ways) returns (bytes[] answers)']);
const done = (steps: [boolean, bigint, string][]) => coder.encode(['tuple(bool,uint256,bytes)[]'], [steps]);

test('gainPlaces: every place of the amount, at whole bytes only', () => {
  const swap = new Interface(['function swap(uint128 amount, address to, uint256 again)']).encodeFunctionData('swap', [GAIN, ME, GAIN]);
  assert.deepEqual(gainPlaces(swap), [4, 68]);
  assert.deepEqual(gainPlaces('0x'), []);
  // half a byte off it is another number
  assert.deepEqual(gainPlaces(`0x0${GAIN.toString(16).padStart(64, '0')}0`), []);
});

test('rehearsalCall: the wallet asks itself, with the code for this one call', () => {
  const steps: RehearsalStep[] = [
    { to: TOKEN, data: '0x01', soft: true },
    { to: ROUTER, data: `0x12345678${GAIN.toString(16).padStart(64, '0')}`, value: 5n, gainOf: TOKEN },
  ];
  const [call, block, override] = rehearsalCall(ME, [steps]) as [{ from: string; to: string; data: string }, string, Record<string, { code: string }>];
  assert.deepEqual([call.from, call.to, block], [ME, ME, 'latest']);
  assert.deepEqual(override, { [ME]: { code: REHEARSAL_CODE } });
  const [ways] = contract.decodeFunctionData('compare', call.data) as unknown as [{ to: string; value: bigint; soft: boolean; gainOf: string; gainAt: bigint[] }[][]];
  assert.deepEqual(ways[0]!.map(({ to, value, soft, gainOf, gainAt }) => [to, value, soft, gainOf, [...gainAt]]), [
    [TOKEN, 0n, true, NOBODY, []],
    [ROUTER, 5n, false, TOKEN, [4n]],
  ]);
});

test('rehearse: one answer per way; a way without a whole answer has none; a silent node throws', async () => {
  const steps: RehearsalStep[] = [{ to: TOKEN, data: '0x' }, { to: ROUTER, data: '0x' }];
  const answers = [done([[true, 21n, coder.encode(['uint256'], [7n])], [false, 0n, '0x']]), '0x', done([[true, 1n, '0x']])];
  const node = { send: async () => contract.encodeFunctionResult('compare', [answers]) };
  const [first, burned, short] = await rehearse(node, ME, [steps, steps, steps]);
  assert.deepEqual(first, [
    { ok: true, gas: 21n, data: coder.encode(['uint256'], [7n]) },
    { ok: false, gas: 0n, data: '0x' },
  ]);
  assert.equal(wordOf(first![0]), 7n);
  assert.equal(wordOf(first![1]), undefined, 'eine Absage ist keine Null');
  assert.equal(burned, undefined);
  assert.equal(short, undefined);
  assert.deepEqual(await rehearse(node, ME, []), []);
  await assert.rejects(rehearse({ send: async () => Promise.reject(new Error('still')) }, ME, [steps]), /still/);
  await assert.rejects(rehearse({ send: async () => '0x' }, ME, [steps]), 'ohne den Code antwortet die Wallet nichts');
});

test('playAsWallet: the wallet as it is, the second block an hour later; undefined where the node cannot', async () => {
  const asked: [string, unknown[]][] = [];
  const answer = [
    { calls: [{ status: '0x1', gasUsed: '0x5208', returnData: '0x01' }] },
    { calls: [{ status: '0x0', gasUsed: '0x1', returnData: '0x', error: { data: '0x08c379a0' } }] },
  ];
  const node = { send: async (method: string, params: unknown[]) => (asked.push([method, params]), answer) };
  const blocks = await playAsWallet(node, ME, [[{ to: TOKEN, data: '0xaa', value: 256n }], [{ to: ROUTER, data: '0xbb' }]], 1_000_000);
  assert.deepEqual(blocks, [[{ ok: true, gas: 21000n, data: '0x01' }], [{ ok: false, gas: 1n, data: '0x08c379a0' }]]);
  const [method, [call, block]] = asked[0]! as [string, [{ blockStateCalls: { blockOverrides?: { time: string }; calls: object[] }[]; validation: boolean }, string]];
  assert.deepEqual([method, block, call.validation], ['eth_simulateV1', 'latest', false]);
  // (numbers without leading zeros: nodes refuse "0x0100")
  assert.deepEqual(call.blockStateCalls, [
    { calls: [{ from: ME, to: TOKEN, data: '0xaa', value: '0x100' }] },
    { blockOverrides: { time: `0x${(1000 + 3600).toString(16)}` }, calls: [{ from: ME, to: ROUTER, data: '0xbb', value: '0x0' }] },
  ]);
  assert.equal(await playAsWallet({ send: async () => Promise.reject(new Error('the method eth_simulateV1 does not exist')) }, ME, [[]]), undefined);
  assert.equal(await playAsWallet({ send: async () => [] }, ME, [[{ to: TOKEN, data: '0x' }]]), undefined, 'eine halbe Antwort ist keine');
});

test('refusalWords: why the chain refuses, in words; a stranger\'s text stays short and on one line', () => {
  const errors = new Interface([
    'error Error(string)',
    'error CurrencyNotSettled()',
    'error V4TooLittleReceived(uint256,uint256)',
    'error UnexpectedRevertBytes(bytes)',
    'error WrappedError(address target, bytes4 selector, bytes reason, bytes details)',
    'error ExecutionFailed(uint256 commandIndex, bytes message)',
    'error Paused()',
  ]);
  const said = (text: string) => refusalWords(errors.encodeErrorResult('Error', [text]));
  const tax = 'der Token behält beim Überweisen einen Teil, damit kommt dieser Pool nicht zurecht';
  const little = 'es käme weniger an, als die Slippage erlaubt';
  assert.equal(refusalWords('0x'), 'ohne Angabe eines Grundes abgelehnt');
  assert.equal(refusalWords(undefined), 'ohne Angabe eines Grundes abgelehnt');
  assert.equal(refusalWords(errors.encodeErrorResult('CurrencyNotSettled', [])), tax);
  assert.equal(said('IIA'), tax);
  assert.equal(said('Too little received'), little);
  assert.equal(said('STF'), 'der Token lehnt die Überweisung ab');
  assert.equal(said('Trading not open'), 'abgelehnt (Trading not open)');
  assert.equal(said(''), 'ohne Angabe eines Grundes abgelehnt');
  // the quoter and the router wrap what the pool said
  assert.equal(refusalWords(errors.encodeErrorResult('ExecutionFailed', [0, errors.encodeErrorResult('V4TooLittleReceived', [2, 1])])), little);
  assert.equal(refusalWords(errors.encodeErrorResult('UnexpectedRevertBytes', [errors.encodeErrorResult('CurrencyNotSettled', [])])), tax);
  const hook = (reason: string) => errors.encodeErrorResult('WrappedError', [ROUTER, '0x575e24b4', reason, id('HookCallFailed()').slice(0, 10)]);
  assert.equal(refusalWords(hook(errors.encodeErrorResult('Paused', []))), `der Hook des Pools lehnt ab (${id('Paused()').slice(0, 10)})`);
  assert.equal(refusalWords(hook(errors.encodeErrorResult('Error', ['only router']))), 'der Hook des Pools lehnt ab (only router)');
  assert.equal(refusalWords(hook('0x')), 'der Hook des Pools lehnt ab');
  assert.equal(refusalWords('0x12345678'), 'abgelehnt (0x12345678)');
  // a known selector over data that does not fit it must not throw
  assert.equal(refusalWords('0x08c379a0ff'), 'abgelehnt (0x08c379a0)');
  const long = said(`Tausche hier:\nhttps://boese.example/${'x'.repeat(200)}`);
  assert.ok(!long.includes('\n') && long.length < 80, long);
});
