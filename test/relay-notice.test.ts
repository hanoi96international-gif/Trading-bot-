import assert from 'node:assert/strict';
import test from 'node:test';
import { relayKeyNotice } from '../src/app/bridge-ui.ts';

test('relayKeyNotice: a hint before 11.12.2026, urgent after, nothing with a key', () => {
  assert.equal(relayKeyNotice(true, Date.UTC(2027, 2, 1)), undefined);
  assert.equal(relayKeyNotice(false, Date.UTC(2026, 11, 10))?.urgent, false);
  assert.match(relayKeyNotice(false, Date.UTC(2026, 11, 21))!.text, /drosselt .* seit dem 11\. Dezember 2026/);
  assert.match(relayKeyNotice(false, Date.UTC(2027, 1, 23))!.text, /abgeschaltet/);
});

test('relayKeyNotice: a saved key Relay does not take', () => {
  const unknown = relayKeyNotice(true, Date.UTC(2026, 11, 22), 'unknown')!;
  assert.equal(unknown.urgent, true);
  assert.match(unknown.text, /^Relay kennt deinen gespeicherten API-Schlüssel nicht\. Kopier ihn .* Bis dahin fragt die App ohne ihn/);
  assert.match(relayKeyNotice(true, Date.UTC(2026, 11, 22), 'forbidden')!.text, /lässt deinen .* nicht zu\. In deiner App bei dashboard\.relay\.link/);
  // after the shutdown there is no way around the key any more
  assert.match(relayKeyNotice(true, Date.UTC(2027, 1, 23), 'unknown')!.text, /Ohne gültigen Schlüssel geht die Bridge nicht\.$/);
});
