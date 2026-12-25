import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LogBuffer } from '../src/app/engine.ts';
import { DEFAULT_CONTRACTS, defaultSettings, loadContracts, loadSettings, newSlot } from '../src/app/settings.ts';
import { savedEntries, savedPairs, withoutNulls } from '../src/saved.ts';

const memory = (entries: Record<string, string>) => {
  const data = new Map(Object.entries(entries));
  return { get: (key: string) => data.get(key), set: (key: string, value: string) => void data.set(key, value), remove: (key: string) => void data.delete(key) };
};
const BROKEN = ['', 'null', '[]', '{}', '123', '"x"', '[null,1,"x",{}]', '{"a":', '[[]]'];

test('saved lists: whole entries stay, broken ones are left out', () => {
  type Row = { id: string; at: number; list?: unknown[] };
  assert.deepEqual(savedEntries<Row>([{ id: 'a', at: 1 }, null, 3, 'x', [], { id: 'b' }, { id: 4, at: 1 }, { id: 'c', at: NaN }], { id: 'string', at: 'number' }), [{ id: 'a', at: 1 }]);
  for (const value of [null, undefined, 'x', 3, {}]) assert.deepEqual(savedEntries<Row>(value, { id: 'string' }), []);
  assert.deepEqual(savedPairs<Row>([['k', { id: 'a', at: 1 }], ['k'], [1, { id: 'a' }], null, ['z', null]], { id: 'string' }), [['k', { id: 'a', at: 1 }]]);
});

test('withoutNulls: empty fields go, at every depth; the rest stays as it is', () => {
  assert.deepEqual(withoutNulls({ a: null, b: { c: null, d: 0, e: '' }, f: [{ g: null }, 1, null], h: false }), { b: { d: 0, e: '' }, f: [{}, 1, null], h: false });
  assert.equal(withoutNulls(null), null);
});

test('a broken log or broken contracts never keep the app from starting', () => {
  for (const text of BROKEN) {
    const log = new LogBuffer(memory({ protokoll: text }));
    log.push('info', undefined, 'gestartet');
    assert.equal(log.since(0).length, 1, text);
    assert.deepEqual(loadContracts(memory({ vertraege: text })), text === '{}' || text === '' ? { ...DEFAULT_CONTRACTS } : loadContracts(memory({})), text);
  }
});

test('one broken position does not throw away the settings', () => {
  const slot = newSlot('8453', '7');
  const settings = { ...defaultSettings(), slots: [null, slot, { id: 'x' }, 5], chains: null, intervalSeconds: 90 };
  const loaded = loadSettings(memory({ einstellungen: JSON.stringify(settings) }));
  assert.deepEqual([loaded.slots.map((entry) => entry.id), loaded.chains, loaded.intervalSeconds], [[slot.id], {}, 90]);
  assert.throws(() => loadSettings(memory({ einstellungen: 'null' })), /Unbekanntes Format/);
});
