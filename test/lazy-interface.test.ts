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
