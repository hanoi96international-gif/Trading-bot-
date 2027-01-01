// An ABI read at its first use must pass for ethers' Interface everywhere (src/lazy-interface.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Contract, Interface, JsonRpcProvider } from 'ethers';
import { lazyInterface } from '../src/lazy-interface.ts';

const ABI = ['function balanceOf(address owner) view returns (uint256)', 'event Transfer(address indexed from, address indexed to, uint256 value)', 'error Paused()'];
const A = '0x5fc5360d0400a0fd4f2af552add042d716f1d168';

test('a lazy interface encodes, decodes and lists like the real one', () => {
  const real = new Interface(ABI);
  const lazy = lazyInterface(ABI);
  assert.ok(lazy instanceof Interface);
  assert.equal(Interface.from(lazy), lazy);
  assert.equal(lazy.encodeFunctionData('balanceOf', [A]), real.encodeFunctionData('balanceOf', [A]));
  assert.equal(lazy.getEvent('Transfer')!.topicHash, real.getEvent('Transfer')!.topicHash);
  assert.equal(lazy.decodeFunctionResult('balanceOf', `0x${'0'.repeat(63)}7`)[0], 7n);
  assert.equal(lazy.parseError(real.encodeErrorResult('Paused', []))!.name, 'Paused');
  assert.deepEqual(lazy.format(), real.format());
  assert.equal(lazy.fragments.length, 3);
  assert.throws(() => lazy.encodeFunctionData('nothing', []), /unknown function/);
});

test('ethers takes it for a contract', async () => {
  const contract = new Contract(A, lazyInterface(ABI), new JsonRpcProvider('http://127.0.0.1:9', 1, { staticNetwork: true }));
  const call = await contract.balanceOf!.populateTransaction(A);
  assert.equal(call.data, new Interface(ABI).encodeFunctionData('balanceOf', [A]));
  assert.equal(contract.interface.getFunction('balanceOf')!.selector, '0x70a08231');
});

test('the text is only read at the first use', () => {
  let reads = 0;
  const text = new Proxy(ABI, { get: (list, key) => (reads++, Reflect.get(list, key))});
  const lazy = lazyInterface(text);
  assert.ok(lazy instanceof Interface);
  assert.equal(reads, 0);
  assert.ok(lazy.getFunction('balanceOf'));
  assert.ok(reads > 0);
});

test('plain calls are written by hand exactly as ethers writes them, and wrong ones are refused as by ethers', () => {
  const abi = [
    'function f(address a, uint256 b, int24 c, uint8 d, int256 e) view returns (bool)',
    'function g(address a, uint32[] b)',
    'function h(bytes32 a)',
    'function i(bool a)',
    'function getPool(address, address, uint24) view returns (address)',
    'function twice(uint8 a)',
    'function twice(address a)',
  ];
  const [real, lazy] = [new Interface(abi), lazyInterface(abi)];
  const B = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
  const calls: [string, unknown[]][] = [
    ['f', [A, 0n, -1, 255, -(2n ** 255n)]],
    ['f', [B, 2n ** 256n - 1n, -8388608, 0, 2n ** 255n - 1n]],
    ['f', [B.toLowerCase(), 7, 8388607, 1n, 0]],
    ['f', [B, '12', 5, 1, 1]],
    ['g', [A, [0, 3600]]],
    ['h', [`0x${'ab'.repeat(32)}`]],
    ['i', [true]],
    ['getPool', [A, B, 3000]],
    ['getPool', [A, B, 3000n]],
    ['twice(uint8)', [3]],
    ['twice(address)', [B]],
  ];
  for (const [name, values] of calls) for (let time = 0; time < 2; time++) assert.equal(lazy.encodeFunctionData(name, values), real.encodeFunctionData(name, values), `${name} ${String(values)}`);
  const wrong: [string, unknown[]][] = [
    ['f', [A, -1, 0, 0, 0]],
    ['f', [A, 2n ** 256n, 0, 0, 0]],
    ['f', [A, 0, 8388608, 0, 0]],
    ['f', [A, 0, 0, 256, 0]],
    ['f', [A, 1.5, 0, 0, 0]],
    ['f', [A, 0, 0, 0]],
    ['f', [A, 0, 0, 0, 0, 0]],
    ['f', [`${B.slice(0, -1)}4`, 0, 0, 0, 0]],
    ['f', ['0x12', 0, 0, 0, 0]],
    ['f', [undefined, 0, 0, 0, 0]],
  ];
  for (const [name, values] of wrong) {
    let theirs: unknown;
    assert.throws(() => real.encodeFunctionData(name, values), (error) => ((theirs = error), true));
    assert.throws(() => lazy.encodeFunctionData(name, values), (error) => (error as Error).message === (theirs as Error).message, `${name} ${String(values)}`);
  }
});
