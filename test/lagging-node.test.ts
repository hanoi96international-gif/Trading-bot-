// Simulations and gas estimates of the wallet right after its own transaction, against an RPC whose nodes lag a
// block behind now and then (Ink's public RPC went back a block within 25 requests, December 2026): a node that does
// not know the approval yet reverts. The provider asks again instead of failing the step ("execution reverted").
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { isError } from 'ethers';
import { PostRpcProvider } from '../src/app/platform.ts';
import { useDelay } from '../src/timers.ts';

const WALLET = '0x00000000000000000000000000000000000000ee';
const TOKEN = '0x00000000000000000000000000000000000000a1';

beforeEach(() => useDelay(async () => undefined));
afterEach(() => useDelay(undefined));

/**
 * A chain at block 100 where the wallet's approval was mined in block 100. `behind`: how many of the next answers
 * come from a node at block 99 (reverts at the newest block, "header not found" at block 100). `broken`: the call
 * reverts on every node (a real revert).
 */
function chain(options: { behind: number; broken?: boolean; pinned?: number | 'latest' }) {
  let behind = options.behind;
  const asked: string[] = [];
  const post = async (_url: string, body: string) => {
    const { id, method, params } = JSON.parse(body) as { id: number; method: string; params: unknown[] };
    const block = (params[1] as string | undefined) ?? 'latest';
    asked.push(`${method}@${block}`);
    const lagging = behind > 0;
    if (lagging) behind--;
    const reply = (answer: object) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, ...answer }) });
    if (lagging && block !== 'latest') return reply({ error: { code: -32000, message: 'header not found' } });
    if (lagging || options.broken) {
      return reply({ error: { code: 3, message: 'execution reverted: ERC20: insufficient allowance', data: '0x08c379a0' } });
    }
    return reply({ result: method === 'eth_estimateGas' ? '0x5208' : '0x01' });
  };
  const provider = new PostRpcProvider('https://rpc.example', post, 57073n, {
    retryPauseMs: 1,
    ownTxBlock: () => options.pinned ?? 100,
  });
  return { provider, asked };
}

test('an estimate on a node behind the wallet’s approval is asked again until a node knows it', async () => {
  const { provider, asked } = chain({ behind: 3 });
  const gas = await provider.send('eth_estimateGas', [{ from: WALLET, to: TOKEN, data: '0x' }]);
  assert.equal(gas, '0x5208');
  // newest (behind), at block 100 (behind: no such block), newest (behind), at block 100 (works), newest (works)
  assert.deepEqual(asked, ['eth_estimateGas@latest', 'eth_estimateGas@0x64', 'eth_estimateGas@latest', 'eth_estimateGas@0x64', 'eth_estimateGas@latest']);
});

test('a simulation of the wallet (eth_call with a sender) behind its approval goes through on the next node', async () => {
  const { provider } = chain({ behind: 1 });
  assert.equal(await provider.send('eth_call', [{ from: WALLET, to: TOKEN, data: '0x' }, 'latest']), '0x01');
});

test('a real revert fails at once: it reverts at the block of the wallet’s transaction too', async () => {
  const { provider, asked } = chain({ behind: 0, broken: true });
  await assert.rejects(provider.send('eth_estimateGas', [{ from: WALLET, to: TOKEN, data: '0x' }]), (error) => isError(error, 'CALL_EXCEPTION'));
  assert.deepEqual(asked, ['eth_estimateGas@latest', 'eth_estimateGas@0x64']);
});

test('long after the last transaction (no pinned block) a revert is not asked again', async () => {
  const { provider, asked } = chain({ behind: 1, pinned: 'latest' });
  await assert.rejects(provider.send('eth_estimateGas', [{ from: WALLET, to: TOKEN, data: '0x' }]));
  assert.deepEqual(asked, ['eth_estimateGas@latest']);
});

test('calls without a sender, at a fixed block or with a state override go out once', async () => {
  const { provider, asked } = chain({ behind: 5 });
  await assert.rejects(provider.send('eth_call', [{ from: WALLET, to: TOKEN, data: '0x' }, '0x10']));
  await assert.rejects(provider.send('eth_call', [{ from: WALLET, to: TOKEN, data: '0x' }, 'latest', {}]));
  assert.deepEqual(asked, ['eth_call@0x10', 'eth_call@latest']);
});

test('a node that lags for good: the revert comes after a few tries', async () => {
  const { provider, asked } = chain({ behind: 1000 });
  await assert.rejects(provider.send('eth_estimateGas', [{ from: WALLET, to: TOKEN, data: '0x' }]), (error) => isError(error, 'CALL_EXCEPTION'));
  assert.equal(asked.filter((each) => each.endsWith('@latest')).length, 7);
});

test('reverts the app knows get words: allowance, slippage, deadline (custom errors and require strings)', async () => {
  const { Interface } = await import('ethers');
  const { revertMeaning } = await import('../src/chain.ts');
  const errors = new Interface(['error ERC20InsufficientAllowance(address,uint256,uint256)', 'error V3TooLittleReceived()', 'error Error(string)']);
  const answers = [
    errors.encodeErrorResult('ERC20InsufficientAllowance', [WALLET, 0n, 5n]),
    errors.encodeErrorResult('V3TooLittleReceived', []),
    errors.encodeErrorResult('Error', ['STF']),
    errors.encodeErrorResult('Error', ['Transaction too old']),
    '0x12345678',
  ];
  let next = 0;
  const post = async (_url: string, body: string) => {
    const { id } = JSON.parse(body) as { id: number };
    const data = answers[next++];
    return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, error: { code: 3, message: 'execution reverted', data } }) };
  };
  const provider = new PostRpcProvider('https://rpc.example', post, 57073n, { retryPauseMs: 1 });
  const meanings: (string | undefined)[] = [];
  for (let i = 0; i < answers.length; i++) {
    try {
      await provider.call({ to: TOKEN, data: '0x', from: WALLET });
    } catch (error) {
      meanings.push(revertMeaning(error));
    }
  }
  assert.match(meanings[0]!, /Freigabe oder das Guthaben/);
  assert.match(meanings[1]!, /Slippage/);
  assert.match(meanings[2]!, /Freigabe oder das Guthaben/);
  assert.match(meanings[3]!, /Frist/);
  assert.equal(meanings[4], undefined);
});

test('a read at the block of the wallet’s transaction waits while a node does not have that block yet', async () => {
  let behind = 2;
  const asked: string[] = [];
  const post = async (_url: string, body: string) => {
    const { id, method, params } = JSON.parse(body) as { id: number; method: string; params: unknown[] };
    asked.push(`${method}@${String(params[1])}`);
    const reply = (answer: object) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, ...answer }) });
    if (behind-- > 0) return reply({ error: { code: -32000, message: 'header not found' } });
    return reply({ result: '0x05' });
  };
  const provider = new PostRpcProvider('https://rpc.example', post, 57073n, { retryPauseMs: 1, ownTxBlock: () => 100 });
  assert.equal(await provider.getBalance(WALLET, 100), 5n);
  assert.deepEqual(asked, ['eth_getBalance@0x64', 'eth_getBalance@0x64', 'eth_getBalance@0x64']);
  // an older block (pruned on the node) is not asked again
  behind = 1;
  await assert.rejects(provider.getBalance(WALLET, 50));
});

test('a batch of reads right after the wallet’s transaction is asked again while the node answers from a block before it', async () => {
  const { AbiCoder, Interface } = await import('ethers');
  const { MULTICALL3 } = await import('../src/multicall.ts');
  const coder = AbiCoder.defaultAbiCoder();
  const multicall = new Interface([
    'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
  ]);
  // the pool's tick: 7 at block 99 (before the bot's swap), 9 at block 100
  let lagging = 2;
  let batches = 0;
  const post = async (_url: string, body: string) => {
    const { id, params } = JSON.parse(body) as { id: number; params: [{ to: string; data: string }] };
    assert.equal(params[0].to.toLowerCase(), MULTICALL3.toLowerCase());
    const [calls] = multicall.decodeFunctionData('aggregate3', params[0].data) as unknown as [[string, boolean, string][]];
    batches++;
    const block = lagging-- > 0 ? 99n : 100n;
    const rows = calls.map(([, , data]) =>
      data === '0x0f28c97d' ? [true, coder.encode(['uint256'], [BigInt(Math.floor(Date.now() / 1000))])] : data === '0x42cbb15c' ? [true, coder.encode(['uint256'], [block])] : [true, coder.encode(['uint256'], [block === 100n ? 9n : 7n])],
    );
    return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result: multicall.encodeFunctionResult('aggregate3', [rows]) }) };
  };
  const provider = new PostRpcProvider('https://rpc.example', post, 8453n, { retryPauseMs: 1, ownTxBlock: () => 100 });
  const read = (to: string) => provider.call({ to, data: '0x3850c7bd' });
  const [a, b] = await Promise.all([read(TOKEN), read('0x00000000000000000000000000000000000000b2')]);
  assert.equal(BigInt(a), 9n);
  assert.equal(BigInt(b), 9n);
  assert.equal(batches, 3);
});

test('block numbers inside calls that count other blocks (Arbitrum) switch the check off', async () => {
  const { AbiCoder, Interface } = await import('ethers');
  const coder = AbiCoder.defaultAbiCoder();
  const multicall = new Interface([
    'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
  ]);
  let batches = 0;
  const post = async (_url: string, body: string) => {
    const { id, params } = JSON.parse(body) as { id: number; params: [{ to: string; data: string }] };
    const [calls] = multicall.decodeFunctionData('aggregate3', params[0].data) as unknown as [[string, boolean, string][]];
    batches++;
    const rows = calls.map(([, , data]) => [true, coder.encode(['uint256'], [data === '0x42cbb15c' ? 21_000_000n : data === '0x0f28c97d' ? BigInt(Math.floor(Date.now() / 1000)) : 5n])]);
    return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result: multicall.encodeFunctionResult('aggregate3', [rows]) }) };
  };
  const provider = new PostRpcProvider('https://rpc.example', post, 10n, { retryPauseMs: 1, ownTxBlock: () => 400_000_000 });
  assert.equal(BigInt(await provider.call({ to: TOKEN, data: '0x3850c7bd' })), 5n);
  assert.equal(batches, 1);
});
