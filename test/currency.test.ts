import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { euroShown, fromShown, inShown, showEuros, shownSign } from '../src/currency.ts';
import { compactDollars, compactUsd, dailyText, dollarMoney, money, priceMoney } from '../src/app/dom.ts';
import { reportText } from '../src/app/daily-report.ts';
import { dollars } from '../src/pool-health.ts';
import { describe, feeLine } from '../src/app/bridge.ts';
import { depositLine, wrapText } from '../src/app/trader.ts';
import { readFileSync, readdirSync } from 'node:fs';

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

test('Tag je 1.000: weniger als ein Cent steht als das da, nicht mit sechs Nachkommastellen', () => {
  // (360 points wide the card cut "≈ 0,000018 $" off)
  assert.deepEqual([0, 0.000018, 0.0099, 0.01, 0.16, 2.5].map(dailyText), ['≈ 0,00 $', '< 0,01 $', '< 0,01 $', '≈ 0,01 $', '≈ 0,16 $', '≈ 2,50 $']);
  // 1,000 euros earn as many euros as 1,000 dollars earn dollars
  showEuros(1.25);
  assert.deepEqual([0.000018, 2.5].map(dailyText), ['< 0,01 €', '≈ 2,50 €']);
});

test('Beträge: Bots, Grenzen und Filter bleiben in Dollar', () => {
  showEuros(1.25);
  assert.equal(dollarMoney(1234.5), '1.234,50 $');
  assert.equal(compactDollars(250_000), '250 Tsd. $');
});

test('Bridge: Beträge und Gebühr in der gewählten Währung', () => {
  const token = (chainId: string, symbol: string) => ({ chainId, symbol, decimals: 6, address: '0x1', name: symbol });
  const quote = {
    tokenIn: token('8453', 'USDC'), tokenOut: token('1', 'USDC'), amountIn: 100_000_000n, amountOut: 99_000_000n, minOut: 98_000_000n,
    usdIn: 100, usdOut: 99, fees: [{ label: 'Relay (gesamt)', amount: '1', symbol: 'USDC', usd: 1 }], txs: [{}], request: { recipient: '0x2' },
  } as unknown as Parameters<typeof describe>[0];
  const lines = () => describe(quote, false, 'höchstens 0,0001 ETH').lines.map((line) => line.replace(/\s/g, ' '));
  assert.deepEqual([lines()[0], lines()[1], lines().find((line) => line.startsWith('Relay'))], ['100 USDC auf Base (≈ 100,00 $)', '→ etwa 99 USDC auf Ethereum (≈ 99,00 $)', 'Relay-Gebühr: 1,00 $']);
  showEuros(1.25);
  assert.deepEqual([lines()[0], lines()[1], lines().find((line) => line.startsWith('Relay'))], ['100 USDC auf Base (≈ 80,00 €)', '→ etwa 99 USDC auf Ethereum (≈ 79,20 €)', 'Relay-Gebühr: 0,80 €']);
});

test('Bridge und Anlegen: jede Gebühr und der Einsatz in der gewählten Währung, Umwandeln mit dem Coin der Chain', () => {
  const plain = (text: string) => text.replace(/\s/g, ' ');
  const fee = { label: 'Gas', amount: '0.0243', symbol: 'USDC', usd: 0.0243 };
  const [weth, usdc] = [{ address: '0x1', symbol: 'WETH', decimals: 18 }, { address: '0x2', symbol: 'USDC', decimals: 6 }];
  const deposit = (usd?: number) => plain(depositLine([5n * 10n ** 16n, 100_000_000n], [weth, usdc], usd));
  assert.deepEqual([plain(feeLine(fee)), deposit(250)], ['Gas: 0,0243 USDC (0,024 $)', 'Einsatz: 0,05 WETH + 100 USDC (≈ 250,00 $)']);
  showEuros(1.25);
  assert.deepEqual([plain(feeLine(fee)), deposit(250)], ['Gas: 0,0243 USDC (0,019 €)', 'Einsatz: 0,05 WETH + 100 USDC (≈ 200,00 €)']);
  // what nobody has a price for stays without one
  assert.deepEqual([plain(feeLine({ ...fee, usd: undefined })), deposit()], ['Gas: 0,0243 USDC', 'Einsatz: 0,05 WETH + 100 USDC']);
  assert.deepEqual([wrapText('56', 10n ** 17n, 'WBNB'), wrapText('8453', 10n ** 17n, 'WETH')].map(plain), ['0,1 BNB in WBNB umwandeln …', '0,1 ETH in WETH umwandeln …']);
});

test('Geld schreibt nur money und seine Verwandten, sonst bliebe es bei Euro in Dollar stehen', () => {
  let read = 0;
  for (const file of readdirSync(new URL('../src/', import.meta.url), { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts')) continue;
    read++;
    assert.ok(!/style: 'currency'/.test(readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')), file);
  }
  assert.ok(read > 150, String(read));
});

test('Tagesbericht in Euro', () => {
  const input = { pnl: [{ key: 'tag', label: '24 h', amount: 12.5, percent: 1 }], earned: 2.5, value: 1250, inRange: 1, outOfRange: 0, done: new Map(), problems: [] } as unknown as Parameters<typeof reportText>[0];
  assert.equal(reportText(input), '24 h: +12,50 $ (+1 %). Gebühren und Rewards: 2,50 $. Eine Position, 1.250,00 $, in der Range.');
  showEuros(1.25);
  assert.equal(reportText(input), '24 h: +10,00 € (+1 %). Gebühren und Rewards: 2,00 €. Eine Position, 1.000,00 €, in der Range.');
});
