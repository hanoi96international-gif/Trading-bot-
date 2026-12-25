import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Interface } from 'ethers';
import { aggregate3Data, decodeAggregate3 } from '../src/multicall.ts';

const iface = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)']);
let seed = 7;
const random = (max: number) => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed % max;
};
const bytes = (length: number) => `0x${Array.from({ length }, () => random(256).toString(16).padStart(2, '0')).join('')}`;

test('Multicall3 by hand: the same calldata and the same results as ethers, for every length', () => {
  for (let round = 0; round < 300; round++) {
    const calls = Array.from({ length: random(round < 40 ? 3 : 30) }, () => ({ to: bytes(20), data: bytes(random(3) ? random(140) : 0) }));
    assert.equal(aggregate3Data(calls), iface.encodeFunctionData('aggregate3', [calls.map((call) => [call.to, true, call.data])]));
    const rows = calls.map(() => ({ success: random(4) > 0, returnData: bytes(random(3) ? random(200) : 0) }));
    const answer = iface.encodeFunctionResult('aggregate3', [rows.map((row) => [row.success, row.returnData])]);
    assert.deepEqual(decodeAggregate3(answer, rows.length), rows);
    assert.equal(decodeAggregate3(answer, rows.length + 1), undefined, 'another number of rows');
  }
});

test('Multicall3 by hand: an answer that is none, cut or bent gives nothing, never a wrong row', () => {
  for (const none of ['', '0x', '0x00', 'kaputt', undefined as unknown as string, `0x${'f'.repeat(640)}`, `0x${'0'.repeat(640)}`]) assert.equal(decodeAggregate3(none, 1), undefined, String(none).slice(0, 12));
  const rows = [{ success: true, returnData: bytes(64) }, { success: false, returnData: '0x' }, { success: true, returnData: bytes(33) }];
  const answer = iface.encodeFunctionResult('aggregate3', [rows.map((row) => [row.success, row.returnData])]);
  // (the last bytes are padding: without them ethers says no as well)
  for (let cut = 2; cut < answer.length - 62; cut += 7) assert.equal(decodeAggregate3(answer.slice(0, cut), 3), undefined, `cut at ${cut}`);
  for (let round = 0; round < 2000; round++) {
    const at = 2 + random(answer.length - 2);
    const bent = answer.slice(0, at) + '0123456789abcdefx'[random(17)] + answer.slice(at + 1);
    let theirs: { success: boolean; returnData: string }[] | undefined;
    try {
      theirs = (iface.decodeFunctionResult('aggregate3', bent)[0] as [boolean, string][]).map(([success, returnData]) => ({ success, returnData }));
    } catch {
      theirs = undefined;
    }
    const ours = decodeAggregate3(bent, 3);
    if (ours) assert.deepEqual(ours, theirs, bent);
  }
  assert.throws(() => aggregate3Data([{ to: '0x12', data: '0x' }]), /Kein Aufruf/);
  assert.throws(() => aggregate3Data([{ to: bytes(20), data: '0x1' }]), /Kein Aufruf/);
});

test('Multicall3 by hand: a large answer takes milliseconds', () => {
  const rows = Array.from({ length: 1500 }, () => ({ success: true, returnData: bytes(224) }));
  const answer = iface.encodeFunctionResult('aggregate3', [rows.map((row) => [row.success, row.returnData])]);
  const start = performance.now();
  assert.equal(decodeAggregate3(answer, 1500)!.length, 1500);
  const took = performance.now() - start;
  const theirs = performance.now();
  iface.decodeFunctionResult('aggregate3', answer)[0].length;
  console.log(`# eigener Leser ${took.toFixed(1)} ms, ethers ${(performance.now() - theirs).toFixed(1)} ms`);
  assert.ok(took < 100, `${took} ms`);
});
