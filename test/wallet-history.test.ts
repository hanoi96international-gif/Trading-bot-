import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryStorage } from '../src/app/platform.ts';
import { keyLabel } from '../src/app/trader.ts';
import { type WalletTx, WalletHistory } from '../src/app/wallet-history.ts';

const hash = (n: number) => `0x${n.toString(16).padStart(64, '0')}`;
const tx = (n: number, patch: Partial<WalletTx> = {}): WalletTx => ({
  at: 1_700_000_000_000 + n,
  chainId: '8453',
  kind: 'send',
  title: `Überweisung ${n}`,
  hash: hash(n),
  status: 'pending',
  ...patch,
});

test('wallet history: newest first, status updated in place, at most 50 entries', () => {
  const storage = memoryStorage();
  const history = new WalletHistory(storage);
  assert.deepEqual(history.list(), []);
  history.add(tx(1));
  history.add(tx(2, { kind: 'swap' }));
  assert.deepEqual(history.list().map((entry) => entry.title), ['Überweisung 2', 'Überweisung 1']);
  history.setStatus('8453', hash(1), 'ok');
  history.setStatus('1', hash(2), 'failed'); // other chain: not this entry
  assert.deepEqual(history.list().map((entry) => entry.status), ['pending', 'ok']);
  // the same transaction again replaces the entry
  history.add(tx(1, { status: 'failed' }));
  assert.equal(history.list().length, 2);
  assert.equal(history.list()[0]!.status, 'failed');
  for (let n = 3; n < 60; n++) history.add(tx(n));
  assert.equal(history.list().length, 50);
  assert.equal(history.list()[0]!.title, 'Überweisung 59');
});

test('wallet history: broken or foreign data is ignored', () => {
  const storage = memoryStorage({ walletHistory: '{kaputt' });
  assert.deepEqual(new WalletHistory(storage).list(), []);
  storage.set('walletHistory', JSON.stringify([tx(1), { ...tx(2), hash: 'javascript:alert(1)' }, { ...tx(3), kind: 'other' }, null]));
  assert.deepEqual(new WalletHistory(storage).list().map((entry) => entry.title), ['Überweisung 1']);
});

test('trader: pool key for people', () => {
  assert.equal(keyLabel('aero', 100), 'CL100');
  assert.equal(keyLabel('uniswap-v3', 500), '0,05 %');
  assert.equal(keyLabel('pancake-v3', 2500), '0,25 %');
  assert.equal(keyLabel('uniswap-v3', 10_000), '1 %');
});
