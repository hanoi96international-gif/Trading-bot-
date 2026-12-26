import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { euroShown, fromShown, inShown, showEuros, shownSign } from '../src/currency.ts';
import { compactDollars, compactUsd, dollarMoney, money, priceMoney } from '../src/app/dom.ts';
import { reportText } from '../src/app/daily-report.ts';
import { dollars } from '../src/pool-health.ts';

afterEach(() => showEuros(undefined));

test('Beträge: Dollar, bis der Nutzer Euro will und ein Kurs da ist', () => {
  assert.equal(money(1234.5), '1.234,50 $');
  assert.equal(money(-0.0038, 'USD', true), '−0,0038 $');
  showEuros(0);
  assert.equal(shownSign(), '$', 'ein Kurs von 0 ist keiner');
  showEuros(1.25);
  assert.equal(euroShown(), 1.25);
  assert.equal(money(1234.5), '987,60 €');
  assert.equal(money(125, 'USD', true), '+100,00 €');
  assert.equal(money(-0.0038), '−0,003 €');
  assert.equal(money(undefined), '–');
  // an amount of a token is no money
  assert.equal(money(1.5, 'WETH'), '1,5 WETH');
  assert.equal(compactUsd(1_250_000), '1 Mio. €');
  assert.equal(compactUsd(1_249_000), '999 Tsd. €');
  assert.equal(priceMoney(125_000), '100.000 €');
  assert.equal(priceMoney(1.25), '1,00 €');
  assert.equal(priceMoney(0.0125, 4), '0,01 €');
  assert.equal(dollars(100), '80 €');
  assert.equal(inShown(fromShown(1000)), 1000);
});

test('Beträge: Bots, Grenzen und Filter bleiben in Dollar', () => {
  showEuros(1.25);
  assert.equal(dollarMoney(1234.5), '1.234,50 $');
  assert.equal(compactDollars(250_000), '250 Tsd. $');
});

test('Tagesbericht in Euro', () => {
  const input = { pnl: [{ key: 'tag', label: '24 h', amount: 12.5, percent: 1 }], earned: 2.5, value: 1250, inRange: 1, outOfRange: 0, done: new Map(), problems: [] } as unknown as Parameters<typeof reportText>[0];
  assert.equal(reportText(input), '24 h: +12,50 $ (+1 %). Gebühren und Rewards: 2,50 $. Eine Position, 1.250,00 $, in der Range.');
  showEuros(1.25);
  assert.equal(reportText(input), '24 h: +10,00 € (+1 %). Gebühren und Rewards: 2,00 €. Eine Position, 1.000,00 €, in der Range.');
});
