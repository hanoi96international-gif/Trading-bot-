// Signs and tiny amounts: "+0,00 $" is no gain, and a cost too small to write is not nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signed, toneOf } from '../src/signed.ts';
import { dollarText } from '../src/bots.ts';
import { asShown } from '../src/app/page-memory.ts';

test('signed: no sign where the amount reads as zero', () => {
  assert.equal(signed(12.5, '12,50 $'), '+12,50 $');
  assert.equal(signed(-12.5, '12,50 $'), '−12,50 $');
  assert.equal(signed(0, '0,00 $'), '0,00 $');
  assert.equal(signed(-0.0001, '0,00 $'), '0,00 $');
  assert.equal(signed(0.2, '0 %'), '0 %');
});

test('dollarText: less than a cent with its own digits, zero stays zero', () => {
  const plain = (value: number) => dollarText(value).replace(/\u00a0/g, ' ');
  assert.equal(plain(0), '0,00 $');
  assert.equal(plain(0.002), '0,002 $');
  assert.equal(plain(0.00034), '0,00034 $');
  assert.equal(plain(0.0000001), '0,00 $');
  assert.equal(plain(0.02), '0,02 $');
  assert.equal(plain(250), '250 $');
});

test('asShown: the page is drawn anew for what one can see, not for the ninth digit', () => {
  const signature = (percent: number, value: number, at = 1798153574269) => JSON.stringify({ pnl: { percent, value }, at }, asShown);
  assert.equal(signature(0.3137190933, 5238.963681467744), signature(0.3137029506, 5238.963681467999));
  assert.notEqual(signature(0.31, 5238.96), signature(0.32, 5238.96));
  assert.notEqual(signature(0.31, 5238.96), signature(0.31, 5238.97));
  assert.notEqual(signature(0.31, 5238.96), signature(0.31, 5238.96, 1798153574270), 'Zeiten bleiben genau');
  // above a million a cent still counts
  assert.notEqual(signature(0.31, 31_816_377.19), signature(0.31, 31_816_377.2));
  // tiny shares are written with four digits
  assert.notEqual(signature(0.0012, 1), signature(0.0013, 1));
});

test('toneOf: the colour follows the sign that is written, zero has none', () => {
  assert.equal(toneOf(signed(0.4, '0,4 %')), 'good');
  assert.equal(toneOf(signed(-0.4, '0,4 %')), 'bad');
  assert.equal(toneOf(signed(-0.0004, '0 %')), '');
  assert.equal(toneOf('-3 %'), 'bad');
});
