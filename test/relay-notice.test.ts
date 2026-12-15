import assert from 'node:assert/strict';
import test from 'node:test';
import { relayKeyNotice } from '../src/app/bridge-ui.ts';

test('relayKeyNotice: a hint before 9.1.2027, urgent after, nothing with a key', () => {
  assert.equal(relayKeyNotice(true, Date.UTC(2027, 2, 1)), undefined);
  assert.equal(relayKeyNotice(false, Date.UTC(2026, 11, 15))?.urgent, false);
  assert.match(relayKeyNotice(false, Date.UTC(2027, 0, 10))!.text, /drosselt .* seit dem 9\. Januar/);
  assert.match(relayKeyNotice(false, Date.UTC(2027, 1, 23))!.text, /abgeschaltet/);
});
