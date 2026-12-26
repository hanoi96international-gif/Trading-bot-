import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseUnits } from 'ethers';
import { plainAmount } from '../src/app/bridge.ts';
import { exactInput, numInput } from '../src/app/dom.ts';
import { dollarText } from '../src/bots.ts';
import { AmountError, amountHint, parseDecimal, tokenText, typedAmount, typedValue, typedNumber } from '../src/numbers.ts';

test('parseDecimal reads German and English input', () => {
  const cases: [string, number][] = [
    ['0,5', 0.5],
    ['0.5', 0.5],
    [' 1,25 ', 1.25],
    ['1.000', 1000],
    ['12.500', 12500],
    ['1.000.000', 1_000_000],
    ['1.000,5', 1000.5],
    ['1,000.5', 1000.5],
    ['0.125', 0.125],
    ['1.5', 1.5],
    ['1 500', 1500],
    ['30', 30],
    ['.5', 0.5],
  ];
  for (const [text, expected] of cases) assert.equal(parseDecimal(text), expected, text);
});

test('parseDecimal: empty and invalid text is NaN, never 0', () => {
  for (const text of ['', '   ', 'abc', '1,000,000', '1e3', '0x10', '-', '1.2.3,4,5']) {
    assert.ok(Number.isNaN(parseDecimal(text)), text);
  }
});

test('numInput writes what parseDecimal reads back exactly', () => {
  for (const value of [0.5, 1.5, 3.5, 10, 1000, 1500, 0.0123, 2500.25]) {
    const text = numInput(value, 4);
    assert.ok(!/\./.test(text), `no thousands dot in ${text}`);
    assert.equal(parseDecimal(text), value, text);
  }
});

test('typedAmount: one reading for money in every form, and no guess', () => {
  const cases: [string, string][] = [
    ['0,5', '0.5'],
    ['0.5', '0.5'],
    ['1000', '1000'],
    ['1.000,5', '1000.5'],
    ['1,000.5', '1000.5'],
    ['1.234.567', '1234567'],
    ['1,234', '1.234'],
    ['12.34', '12.34'],
    ['0.123', '0.123'],
    [' 1 000 ', '1000'],
    [',5', '.5'],
    ['', ''],
  ];
  for (const [text, amount] of cases) assert.equal(typedAmount(text), amount, text);
  for (const text of ['1.000', '12.500', '999.999']) {
    assert.throws(() => typedAmount(text), AmountError, text);
    assert.match(amountHint(text), /kann zweierlei heißen\. Meinst du \d+ oder \d+,\d{3}\?/);
    assert.equal(typedValue(text), undefined);
  }
  // no number stays what it is: the reader refuses it
  for (const text of ['1.2,3', '1,2,3', 'abc', '1.2.3']) {
    assert.equal(typedAmount(text), text);
    assert.equal(typedValue(text), undefined);
  }
  assert.equal(amountHint('1.000,5'), '');
  assert.equal(typedValue('1.234,5'), 1234.5);
});

test('typedNumber: a price that can be read in two ways is asked about, everything else is read', () => {
  for (const [text, value] of [['1234', 1234], ['1.234,5', 1234.5], ['1,234.5', 1234.5], ['0.123', 0.123], ['0,5', 0.5], ['1.2345', 1.2345], ['3000', 3000], ['1.000.000', 1_000_000]] as const) assert.equal(typedNumber(text), value, text);
  // a buy limit for a coin at 1.234 $ typed with a dot must not lie at 1,234 $ and buy at once
  for (const text of ['1.234', '3.250', '12.500']) assert.throws(() => typedNumber(text), /zweierlei/, text);
  for (const text of ['', 'abc', '-1', '1e3']) assert.ok(Number.isNaN(typedNumber(text)), text);
});

test('exactInput: a stored number survives its field, however small', () => {
  for (const value of [0.0000123, 0.00000000482, 0.0123, 0.004, 1.234, 3512.4, 98_765.4321, 100, 0.5, 1 / 3, 123_456_789.12]) {
    const text = exactInput(value);
    assert.ok(!text.includes('.'), text);
    assert.ok(Math.abs(typedNumber(text) / value - 1) < 1e-14, `${value} → ${text}`);
  }
});

test('what "Max" writes into a field is read back as the same amount', () => {
  for (const [raw, decimals] of [[4_461_000n, 6], [446_100_000_000_000n, 14], [1_000_000n, 6], [1_500_000_000_000_000_000n, 18], [1n, 18], [123_456_789n, 6], [100_125_000n, 6]] as const) {
    const text = plainAmount(raw, decimals);
    assert.equal(parseUnits(typedAmount(text), decimals), raw, text);
  }
});

test('dollars of a bot: a loss with a real minus, none where it reads as zero', () => {
  assert.equal(dollarText(-2.07), '−2,07 $');
  assert.equal(dollarText(-1500), '−1.500 $');
  assert.equal(dollarText(-0.0000001), '0,00\u00a0$');
  assert.equal(dollarText(0), '0,00 $');
  assert.equal(dollarText(-0.002), '−0,002\u00a0$');
});

test('an amount of a token: six digits, whole units never rounded away', () => {
  for (const [value, text] of [[0.000123456789, '0,000123457'], [12.3456789, '12,3457'], [999.98765, '999,988'], [1234.5678, '1.234,57'], [45_678.912, '45.678,91'], [1_234_567.89, '1.234.568'], [-1_234_567, '-1.234.567'], [0, '0']] as const) {
    assert.equal(tokenText(value), text);
  }
});
