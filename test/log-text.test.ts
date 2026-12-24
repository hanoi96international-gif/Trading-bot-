import assert from 'node:assert/strict';
import { test } from 'node:test';
import { logParts, readableAmounts, shortHex } from '../src/app/log-text.ts';

const HASH = '0x877415ea61cb9bde002f113539052da74fd7804edf8622715794a3f548953c01';
const ADDRESS = '0x84eA74d481Ee0A5332c457a4d796187F6Ba67fEB';

test('protocol: links to a transaction become "Tx 0x8774…3c01"', () => {
  const parts = logParts(`Position im Gauge staken: gesendet https://basescan.org/tx/${HASH}`);
  assert.deepEqual(parts, [
    { kind: 'text', text: 'Position im Gauge staken: gesendet ' },
    { kind: 'link', text: 'Tx 0x8774…3c01', url: `https://basescan.org/tx/${HASH}` },
  ]);
});

test('protocol: a full stop after a link is not part of it', () => {
  const parts = logParts(`Gesendet: https://basescan.org/tx/${HASH}.`);
  assert.equal(parts[1]?.kind, 'link');
  assert.equal((parts[1] as { url: string }).url, `https://basescan.org/tx/${HASH}`);
  assert.deepEqual(parts[2], { kind: 'text', text: '.' });
});

test('protocol: bare hashes and addresses are shortened, short hex stays', () => {
  const parts = logParts(`Freigabe für ${ADDRESS}: ${HASH} (Funktion 0x34887a58)`);
  assert.deepEqual(parts, [
    { kind: 'text', text: 'Freigabe für ' },
    { kind: 'hash', text: '0x84eA…7fEB', full: ADDRESS },
    { kind: 'text', text: ': ' },
    { kind: 'hash', text: '0x8774…3c01', full: HASH },
    { kind: 'text', text: ' (Funktion 0x34887a58)' },
  ]);
});

test('protocol: numbers with many decimals are rounded, others stay as written', () => {
  assert.deepEqual(logParts('Guthaben für Gas: 9999.992675194065514519'), [{ kind: 'text', text: 'Guthaben für Gas: 9.999,9927' }]);
  assert.deepEqual(logParts('Preis 3.172,76 USDC, Tick-Spacing 100'), [{ kind: 'text', text: 'Preis 3.172,76 USDC, Tick-Spacing 100' }]);
  assert.deepEqual(logParts('Rest 0.000000123456789 WETH'), [{ kind: 'text', text: 'Rest 0,00000012 WETH' }]);
});

test('protocol: other links show their host', () => {
  assert.deepEqual(logParts('siehe https://www.example.org/a/b'), [
    { kind: 'text', text: 'siehe ' },
    { kind: 'link', text: 'example.org', url: 'https://www.example.org/a/b' },
  ]);
  assert.equal(shortHex('0x1234'), '0x1234');
});

test('readableAmounts: long amounts with a point become German, German numbers stay', () => {
  assert.equal(readableAmounts('301.350867 USDC → 300.242842835173440355 AERO'), '301,3509 USDC → 300,2428 AERO');
  assert.equal(readableAmounts('0.173951140619455296 WETH'), '0,173951 WETH');
  assert.equal(readableAmounts('1.500 USDC · 0,699877 WETH · 1.192,48 $'), '1.500 USDC · 0,699877 WETH · 1.192,48 $');
  assert.equal(readableAmounts('12.345.678 Gas'), '12.345.678 Gas');
  // short ones too, as older versions stored them
  assert.equal(readableAmounts('0.02 WETH → 63.4 USDC'), '0,02 WETH → 63,4 USDC');
  assert.equal(readableAmounts('1500.0 USDC'), '1.500 USDC');
  assert.equal(readableAmounts('1.250 USDC am 24.12. um 9 Uhr · Version 1.70.1'), '1.250 USDC am 24.12. um 9 Uhr · Version 1.70.1');
  assert.equal(readableAmounts('0.3% Gebühr'), '0,3% Gebühr');
});
