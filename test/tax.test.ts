// The year for a tax return: first in, first out, the holding period, positions in pools, income, and what is not known.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LedgerEntry, LedgerMove } from '../src/app/ledger.ts';
import { EuroRate } from '../src/app/tax-ui.ts';
import { assetOf, costProblem, overAYear, taxCsv, taxReport, taxYears } from '../src/tax.ts';

const BASE = '8453';
const at = (text: string) => new Date(text).getTime();
let number = 0;
/** "−1 ETH@3000" out, "+3000 USDC@1" in. */
function entry(time: string, kind: string, title: string, moves: string[], extra: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    at: at(time),
    chainId: BASE,
    hash: `0x${(++number).toString(16)}`,
    kind,
    title,
    moves: moves.map((text): LedgerMove => {
      const [, sign, amount, symbol, usd] = /^([+−])([\d.]+) ([^@]+)(?:@([\d.]+))?$/.exec(text)!;
      return { token: symbol === 'ETH' ? 'native' : `0x${symbol}`, symbol: symbol!, amount: Number(amount) * (sign === '−' ? -1 : 1), ...(usd ? { usd: Number(usd) } : {}) };
    }),
    ...extra,
  };
}
const ONE = { usdPerEur: 1 };
const near = (value: number, wanted: number, what = '') => assert.ok(Math.abs(value - wanted) < 0.006, `${what}: ${value} statt ${wanted}`);

test('Zuerst gekauft, zuerst verkauft; über ein Jahr gehalten steht getrennt; WETH ist ETH', () => {
  const entries = [
    entry('2025-01-10T12:00', 'Tausch', '1.000 USDC → 1 WETH', ['−1000 USDC@1', '+1 WETH@1000']),
    entry('2026-02-01T12:00', 'Tausch', '2.000 USDC → 1 ETH', ['−2000 USDC@1', '+1 ETH@2000']),
    entry('2026-03-01T12:00', 'Umgewandelt', '1 ETH → 1 WETH', ['−1 ETH@2500', '+1 WETH@2500']),
    // 1.5 ETH: the first one (a year and more) and half of the second
    entry('2026-03-02T12:00', 'Tausch', '1,5 WETH → 4.500 USDC', ['−1.5 WETH@3000', '+4500 USDC@1']),
  ];
  const report = taxReport(entries, 2026, ONE);
  const eth = report.sales.filter((sale) => sale.asset === 'ETH');
  assert.deepEqual(eth.map((sale) => [sale.amount, sale.long]), [[1, true], [0.5, false]]);
  near(report.longGain, 2000, 'steuerfrei');
  near(report.shortGain, 500, 'bis ein Jahr');
  assert.deepEqual(report.unknown, [], 'Dollar ohne bekannten Kauf haben einen Dollar gekostet');
  assert.deepEqual(taxYears(entries), [2026, 2025]);
  assert.equal(taxReport(entries, 2025, ONE).sales.length, 0);
  // by whole days, as the law counts: on the anniversary itself a sale is still within the year
  for (const [bought, sold, free] of [
    ['2025-03-01T10:00', '2026-03-01T09:00', false],
    ['2025-03-01T10:00', '2026-03-01T23:59', false],
    ['2025-03-01T10:00', '2026-03-02T00:00', true],
    ['2025-12-31T23:59', '2026-12-31T12:00', false],
    ['2025-12-31T23:59', '2027-01-01T00:00', true],
    ['2028-02-29T12:00', '2029-02-28T18:00', false],
    ['2028-02-29T12:00', '2029-03-01T00:00', true],
    ['2025-10-26T02:30', '2026-10-27T00:00', true],
  ] as const) assert.equal(overAYear(at(bought), at(sold)), free, `${bought} → ${sold}`);
  assert.equal(assetOf('792703809', { token: 'x', symbol: 'WSOL' }), 'SOL');
  assert.equal(assetOf('56', { token: 'x', symbol: 'WETH' }), 'WETH', 'auf der BNB Chain ist WETH kein Gas-Coin');
});

test('In Euro zum Kurs des Tages; ohne gespeicherten Kurs gilt der eingetragene', () => {
  const entries = [
    entry('2026-02-01T12:00', 'Tausch', 'a', ['−1200 USDC@1', '+1 ETH@1200'], { eur: 1.2 }),
    entry('2026-04-01T12:00', 'Tausch', 'b', ['−1 ETH@1200', '+1200 USDC@1']),
  ];
  const report = taxReport(entries, 2026, { usdPerEur: 1 });
  near(report.shortGain, 1200 - 1000, 'der Euro fiel');
  assert.deepEqual([report.count, report.withoutRate], [2, 1]);
});

test('Positionen: Einzahlen verkauft, Entnehmen kauft; Gewinn erst über dem Eingezahlten, Verlust erst beim Auflösen', () => {
  const start = [
    entry('2026-01-05T10:00', 'Tausch', '1.000 USDC → 0,5 WETH', ['−1000 USDC@1', '+0.5 WETH@2000']),
    entry('2026-01-05T10:05', 'Position angelegt', 'Position WETH/USDC CL100', ['−0.5 WETH@2000', '−1000 USDC@1']),
    // out of range below: everything is WETH, the loss waits
    entry('2026-02-01T10:00', 'Liquidität entnommen', 'Rebalance WETH/USDC', []),
    entry('2026-02-01T10:01', 'Gebühren eingesammelt', 'Rebalance WETH/USDC', ['+1.05 WETH@1800']),
    entry('2026-02-01T10:02', 'Tausch', 'Rebalance WETH/USDC', ['−0.525 WETH@1800', '+945 USDC@1']),
    entry('2026-02-01T10:03', 'Position angelegt', 'Rebalance WETH/USDC', ['−0.525 WETH@1800', '−945 USDC@1']),
  ];
  const open = taxReport(start, 2026, ONE);
  near(open.positionGain, 0, 'noch nichts entschieden');
  near(open.inPositionsEur, 2000, 'was hineinging und nicht zurückkam');
  const compound = [
    entry('2026-02-10T10:00', 'Gebühren eingesammelt', 'Compound WETH/USDC', ['+0.01 WETH@1800', '+18 USDC@1']),
    entry('2026-02-10T10:01', 'Position erhöht', 'Compound WETH/USDC', ['−0.01 WETH@1800', '−18 USDC@1']),
    entry('2026-02-11T10:00', 'Entstakt', 'Abholen WETH/USDC', ['+10 AERO@0.8']),
  ];
  const middle = taxReport([...start, ...compound], 2026, ONE);
  near(middle.incomeEur, 36 + 8, 'Gebühren und Rewards sind Erträge');
  near(middle.inPositionsEur, 2036);
  // closed with a loss: 1890 + 36 were in, 1700 come out in two steps
  const loss = [
    entry('2026-03-01T10:00', 'Liquidität entnommen', 'Auflösen WETH/USDC', ['+0.5 WETH@1600']),
    entry('2026-03-01T10:02', 'Gebühren eingesammelt', 'Auflösen WETH/USDC', ['+900 USDC@1']),
    entry('2026-03-01T10:03', 'Tausch', 'Auflösen WETH/USDC', ['−0.5 WETH@1600', '+800 USDC@1']),
  ];
  const closed = taxReport([...start, ...compound, ...loss], 2026, ONE);
  near(closed.positionGain, 1700 - 2036, 'Verlust');
  near(closed.inPositionsEur, 0);
  // all of it together is what the wallet has more or less: −1000 −1000 in, 1700 + 8 (AERO) out
  near(closed.shortGain + closed.longGain + closed.incomeEur, 1700 + 8 - 2000, 'Summe');
  // and with a gain
  const gain = taxReport([...start, entry('2026-03-01T10:00', 'Liquidität entnommen', 'Auflösen WETH/USDC', ['+2300 USDC@1'])], 2026, ONE);
  near(gain.positionGain, 300);
  // closed in the next year: the loss belongs there
  const next = [...start, entry('2027-01-03T10:00', 'Liquidität entnommen', 'Auflösen WETH/USDC', ['+1500 USDC@1'])];
  near(taxReport(next, 2026, ONE).positionGain, 0);
  near(taxReport(next, 2027, ONE).positionGain, -500);
});

test('Eine Position von vor der Aufzeichnung ist kein Gewinn, sondern „unbekannt“; danach zählt sie richtig', () => {
  const entries = [
    entry('2026-02-01T10:01', 'Gebühren eingesammelt', 'Rebalance WETH/USDC', ['+1 WETH@2000', '+500 USDC@1']),
    entry('2026-02-01T10:03', 'Position angelegt', 'Rebalance WETH/USDC', ['−1 WETH@2000', '−500 USDC@1']),
    entry('2026-02-05T10:03', 'Gebühren eingesammelt', 'Auflösen WETH/USDC', ['+2600 USDC@1']),
  ];
  const report = taxReport(entries, 2026, ONE);
  assert.deepEqual(report.unknown, [{ asset: 'Position WETH/USDC (Einzahlung unbekannt)', amount: 1, proceeds: 2500 }]);
  near(report.positionGain, 100);
});

test('Kauf unbekannt: getrennt ausgewiesen, mit dem Kaufkurs des Nutzers gerechnet', () => {
  const entries = [entry('2026-05-01T10:00', 'Tausch', '2 ETH → 6.000 USDC', ['−2 ETH@3000', '+6000 USDC@1'], { gas: { symbol: 'ETH', amount: 0.001, usd: 3000 } })];
  const open = taxReport(entries, 2026, ONE);
  assert.deepEqual(open.unknown, [{ asset: 'ETH', amount: 2, proceeds: 6000 }]);
  near(open.shortGain, 0);
  near(open.feesEur, 3);
  const known = taxReport(entries, 2026, { usdPerEur: 1, known: { ETH: { price: 2000 } } });
  near(known.shortGain, 2000);
  assert.deepEqual(known.unknown, []);
  near(taxReport(entries, 2026, { usdPerEur: 1, known: { ETH: { price: 2000, long: true } } }).longGain, 2000);
});

test('Ein Dollar ohne bekannten Kauf hat einen Dollar gekostet, aber nur, wenn er auch für einen verkauft wurde', () => {
  const sale = (symbol: string, usd: number, extra: Partial<LedgerEntry> = {}) => entry('2026-05-01T10:00', 'Tausch', '', [`−1000 ${symbol}@${usd}`, `+${1000 * usd} USDC@1`], extra);
  for (const usd of [1, 0.98, 1.004]) assert.deepEqual(taxReport([sale('DAI', usd)], 2026, ONE).unknown, [], `DAI zu ${usd} $`);
  // the shares FXS are called FRAX now, and any coin can be called CASH: what they had cost nobody knows
  assert.deepEqual(taxReport([sale('FRAX', 0.24)], 2026, ONE).unknown, [{ asset: 'FRAX', amount: 1000, proceeds: 240 }]);
  assert.deepEqual(taxReport([sale('CASH', 4)], 2026, ONE).unknown, [{ asset: 'CASH', amount: 1000, proceeds: 4000 }]);
  near(taxReport([sale('FRAX', 0.24)], 2026, { usdPerEur: 1, known: { FRAX: { price: 0.5 } } }).shortGain, -260, 'mit dem Kaufkurs des Nutzers');
  // counted in dollars, whatever the euro cost on the day
  assert.deepEqual(taxReport([sale('DAI', 1, { eur: 1.25 })], 2026, ONE).unknown, []);
  assert.deepEqual(taxReport([sale('DAI', 1)], 2026, { usdPerEur: 1.25 }).unknown, []);
  assert.deepEqual(taxReport([sale('CASH', 1.25, { eur: 1.25 })], 2026, ONE).unknown, [{ asset: 'CASH', amount: 1000, proceeds: 1000 }], 'ein Euro ist kein Dollar');
});

test('Gesendet, Bridge, Freigaben, ohne Kurs und nur eine Richtung', () => {
  const entries = [
    entry('2026-05-01T10:00', 'Tausch', 'a', ['−2000 USDC@1', '+1 ETH@2000']),
    entry('2026-05-02T10:00', 'Freigabe', 'USDC', []),
    entry('2026-05-03T10:00', 'Bridge', '100 USDC nach Arbitrum', ['−100 USDC@1']),
    entry('2026-05-04T10:00', 'Gesendet', '0,5 ETH', ['−0.5 ETH@2100']),
    // the new token has no price: the paid side tells
    entry('2026-05-05T10:00', 'Tausch', 'b', ['−100 USDC@1', '+5 NEU']),
    entry('2026-05-06T10:00', 'Tausch', 'c', ['−5 NEU', '+150 USDC@1']),
    entry('2026-05-07T10:00', 'Im Browser', 'Aufruf', ['−10 USDC@1']),
    entry('2026-05-08T10:00', 'Verzinsung', 'USDC einzahlen', ['−100 USDC@1', '+95 mwUSDC']),
    entry('2026-06-08T10:00', 'Verzinsung', 'USDC abheben', ['−95 mwUSDC', '+101 USDC@1']),
    entry('2026-06-09T10:00', 'Erträge abgeholt', 'Merkl', ['+3 XYZ']),
  ];
  const report = taxReport(entries, 2026, ONE);
  near(report.shortGain, 50 + 1);
  near(report.sentEur, 1050);
  assert.equal(report.bridges, 1);
  assert.deepEqual(report.unclear.map((line) => line.kind), ['Im Browser']);
  assert.deepEqual(report.income.map((line) => [line.asset, line.value]), [['XYZ', undefined]]);
  const csv = taxCsv(report);
  assert.ok(csv.startsWith('\ufeffArt;Datum;Token'));
  assert.match(csv, /Verkauf;06\.05\.2026;NEU;5;150;05\.05\.2026;100;50;nein;c/);
  assert.match(csv, /Ertrag;09\.06\.2026;XYZ;3;ohne Kurs/);
  assert.match(csv, /Summe Gewinn bis 1 Jahr;2026;;;;;;51;/);
  assert.ok(!taxCsv({ ...report, shortGain: -0.0001 }).includes(';-0;'), 'kein „-0“');
});

test('Euro-Kurs: alle sechs Stunden gelesen, ohne Antwort gilt der letzte, Unsinn nie', async () => {
  const kept = new Map<string, string>();
  const storage = { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value), remove: (key: string) => void kept.delete(key) };
  let now = 1_800_000_000_000;
  let answer: number | undefined = 1.08;
  let asked = 0;
  let second: number | undefined;
  const euro = new EuroRate(storage, [async () => (asked++, answer), async () => second], () => now);
  assert.equal(euro.last, undefined);
  assert.equal(await euro.now(), 1.08);
  answer = 1.1;
  assert.equal(await euro.now(), 1.08);
  assert.equal(asked, 1);
  now += 7 * 3_600_000;
  assert.equal(await euro.now(), 1.1);
  now += 7 * 3_600_000;
  answer = 0.02;
  assert.equal(await euro.now(), 1.1, 'ein kaputter Pool');
  answer = undefined;
  assert.equal(await euro.now(), 1.1);
  second = 1.12;
  assert.equal(await euro.now(), 1.12, 'die zweite Quelle springt ein');
  now += 7 * 3_600_000;
  second = undefined;
  assert.equal(await new EuroRate(storage, [], () => now).now(), 1.12);
});

test('Kaufkurs: was nicht stimmen kann, wird gesagt, bevor es in der Rechnung steht', () => {
  for (const fine of ['', '  ', '0,82', '95000', '1.234,5', '10000000']) assert.equal(costProblem(fine), undefined, fine);
  assert.match(costProblem('1.000')!, /kann zweierlei heißen/);
  for (const none of ['0', '-5', '1e99', 'abc']) assert.match(costProblem(none)!, /über 0/, none);
  // (the random clicker on 1 January 2027: minus 29 quadrillion euros, wider than the screen)
  assert.match(costProblem('99999999999999')!, /So viel kostet kein Token/);
});
