import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Interface, getAddress } from 'ethers';
import { breathe } from '../src/breathe.ts';
import { addressIn, checksum, uintIn } from '../src/checksum.ts';
import { lazyInterface } from '../src/lazy-interface.ts';

test('breathe: long work lets others have their turn, short work does not wait', async () => {
  let turns = 0;
  const beat = setInterval(() => turns++, 1);
  const work = (ms: number) => {
    const end = performance.now() + ms;
    while (performance.now() < end);
  };
  try {
    await breathe();
    for (let i = 0; i < 20; i++) {
      work(5);
      await breathe();
    }
    assert.ok(turns >= 5, `${turns} turns in 100 ms of work`);
  } finally {
    clearInterval(beat);
  }
});

test('breathe: while the page is busy a piece takes as long as it had to wait, and no longer than a finger bears', async (t) => {
  // a clock of its own, and others that take `others` ms of every turn
  let now = 1_000_000;
  let others = 0;
  let worked = 0;
  let pieces: number[] = [];
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'setImmediate', (go: () => void) => {
    pieces.push(worked);
    worked = 0;
    now += others;
    queueMicrotask(go);
  });
  /** How long all of it took, and the longest piece of work between two turns of the others. */
  const run = async (ms: number) => {
    await breathe();
    const began = now;
    worked = 0;
    pieces = [];
    for (let done = 0; done < ms; done++) {
      now += 1;
      worked += 1;
      await breathe();
    }
    return { took: now - began, longest: Math.max(...pieces) };
  };
  assert.deepEqual(await run(400), { took: 400, longest: 8 }, 'nobody waits: short pieces');
  others = 30;
  now += 1_000;
  const shared = await run(900);
  assert.ok(shared.longest <= 30 && shared.took < 2_000, `half of the time each, not one piece of eight behind every answer: ${JSON.stringify(shared)}`);
  others = 500;
  now += 1_000;
  const slow = await run(1_000);
  assert.ok(slow.longest <= 50, JSON.stringify(slow));
  others = 0;
  now += 1_000;
  await run(60);
  assert.equal((await run(400)).longest, 8, 'short again as soon as nobody waits');
});

test('single values of an answer are read as ethers does, garbage is none', () => {
  const lower = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
  const word = `0x${'0'.repeat(24)}${lower.slice(2)}`;
  assert.equal(checksum(lower), getAddress(lower));
  assert.equal(checksum(lower), getAddress(lower), 'from the memory');
  assert.throws(() => checksum('0x12'));
  assert.equal(addressIn(word), getAddress(lower));
  assert.equal(addressIn(`${word}ff`), getAddress(lower));
  for (const none of [undefined, '0x', '0x12', `0x1${word.slice(3)}`, 'x'.repeat(66)]) assert.equal(addressIn(none), undefined);
  assert.equal(uintIn(word), BigInt(lower));
  assert.equal(uintIn(`0x${'f'.repeat(64)}`), 2n ** 256n - 1n);
  for (const none of [undefined, '0x', '0x1234', `0x${'g'.repeat(64)}`]) assert.equal(uintIn(none), undefined);
});

test('lazyInterface: the same calldata as ethers, also with overloads, structs and mistakes', () => {
  const abi = ['function a() view returns (uint256)', 'function b(address who, uint48[] ago) view', 'function c((address t, bool x, bytes d)[] calls)', 'function d(uint256)', 'function d(address)', 'function e(int24 tick) view'];
  const lazy = lazyInterface(abi);
  const real = new Interface(abi);
  const who = getAddress('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913');
  for (let round = 0; round < 2; round++) {
    assert.equal(lazy.encodeFunctionData('a'), real.encodeFunctionData('a'));
    assert.equal(lazy.encodeFunctionData('a', []), real.encodeFunctionData('a', []));
    assert.equal(lazy.encodeFunctionData('b', [who, [0, 86_400]]), real.encodeFunctionData('b', [who, [0, 86_400]]));
    assert.equal(lazy.encodeFunctionData('c', [[{ t: who, x: true, d: '0x1234' }]]), real.encodeFunctionData('c', [[{ t: who, x: true, d: '0x1234' }]]));
    assert.equal(lazy.encodeFunctionData('d(uint256)', [5]), real.encodeFunctionData('d(uint256)', [5]));
    assert.equal(lazy.encodeFunctionData('d(address)', [who]), real.encodeFunctionData('d(address)', [who]));
    assert.equal(lazy.encodeFunctionData('e', [-7]), real.encodeFunctionData('e', [-7]));
    assert.equal(lazy.encodeFunctionData(real.getFunction('e')!, [3]), real.encodeFunctionData('e', [3]));
    for (const [name, values] of [['a', [1]], ['b', [who]], ['e', []], ['nix', []], ['d', [{}]]] as const) assert.throws(() => lazy.encodeFunctionData(name, values), `${name} ${JSON.stringify(values)}`);
  }
});
