import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { guardConfig } from '../src/app/browser-guard.ts';
import { sha256Hex } from '../src/inpage/sha256.ts';

test('guard: its own SHA-256 is the right one', () => {
  for (const text of ['', 'abc', 'ä€😀', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'y'.repeat(1000)]) assert.equal(sha256Hex(text), createHash('sha256').update(text).digest('hex'), String(text.length));
});

test('guard: the page gets hashes of the keys, never the keys, and other ones each time', () => {
  const evm = `0x${'AB'.repeat(32)}`;
  const keys = { evm, solana: 'S'.repeat(88), phrase: 'geheim', accounts: [{ evm: `0x${'cd'.repeat(32)}` }] };
  const first = guardConfig(keys);
  const text = JSON.stringify(first);
  assert.equal(first.keys.length, 3);
  // (long enough that random hashes never hold it by chance)
  assert.ok(!/(ab){8}|(cd){8}|S{8}|geheim/i.test(text));
  assert.notEqual(text, JSON.stringify(guardConfig(keys)));
  assert.equal(first.keys[0], sha256Hex(first.salt + 'ab'.repeat(32)));
  assert.deepEqual(guardConfig(undefined).keys, []);
});
