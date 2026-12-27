// Before a sale: how many days until it is free of tax; in December: what stands below its price.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LedgerEntry } from '../src/app/ledger.ts';
import { losses, saleHint } from '../src/tax-hint.ts';
import { type OpenLot, openLots } from '../src/tax.ts';

const at = (text: string) => new Date(text).getTime();
const NOW = at('2026-12-27T15:00');
const lot = (bought: string, amount: number, cost: number): OpenLot => ({ at: at(bought), amount, cost });
const about = (hint: ReturnType<typeof saleHint>) => hint && [hint.kind, hint.days, Number(hint.amount.toFixed(6)), hint.whole, Math.round(hint.gain)];

test('Vor dem Verkauf: die Tage, bis er steuerfrei ist, nach ganzen Tagen und zuerst gekauft zuerst', () => {
  // bought on 7 January: the year ends with its anniversary, the day after is free
  assert.deepEqual(about(saleHint([lot('2026-01-07T09:00', 1, 2_000)], 0.5, 1_500, NOW)), ['wait', 12, 0.5, true, 500]);
  assert.equal(saleHint([lot('2026-01-07T09:00', 1, 2_000)], 0.5, 1_500, NOW)!.from, at('2027-01-08T00:00'));
  // free from tomorrow, and from today on
  assert.deepEqual(about(saleHint([lot('2025-12-27T23:59', 1, 2_000)], 1, 3_000, NOW)), ['wait', 1, 1, true, 1_000]);
  assert.deepEqual(about(saleHint([lot('2025-12-26T00:01', 1, 2_000)], 1, 3_000, NOW)), ['free', 0, 1, true, 1_000]);
  // the first buy is free, the second soon, the third not for months: only the second is worth a word
  const lots = [lot('2025-03-01T10:00', 1, 1_000), lot('2026-01-15T10:00', 1, 2_000), lot('2026-11-01T10:00', 1, 3_000)];
  assert.deepEqual(about(saleHint(lots, 3, 9_000, NOW)), ['wait', 20, 1, false, 1_000]);
  assert.equal(saleHint(lots.slice(2), 1, 9_000, NOW), undefined, 'erst in zehn Monaten: nichts');
  // a loss counts no longer than the year
  assert.deepEqual(about(saleHint([lot('2026-01-07T09:00', 1, 4_000)], 1, 3_000, NOW)), ['hurry', 12, 1, true, -1_000]);
  // a few euros, an unknown day, nothing typed
  assert.equal(saleHint([lot('2026-01-07T09:00', 1, 2_996)], 1, 3_000, NOW), undefined);
  assert.equal(saleHint([{ amount: 1, cost: 0 }], 1, 3_000, NOW), undefined);
  assert.equal(saleHint(lots, 0, 0, NOW), undefined);
  // more is sold than the app saw bought: only the part it knows
  assert.deepEqual(about(saleHint([lot('2026-01-07T09:00', 1, 2_000)], 2, 6_000, NOW)), ['wait', 12, 1, false, 1_000]);
});

test('Jahresende: was im Minus steht und noch zählt, das Größte zuerst, nur was im Wallet liegt', () => {
  const lots = new Map<string, OpenLot[]>([
    // the first buy won, the second lost more: both have to go
    ['ETH', [lot('2026-02-01T10:00', 1, 2_900), lot('2026-08-01T10:00', 1, 4_000), lot('2026-12-01T10:00', 1, 2_000)]],
    // more than a year old: counts no more
    ['SOL', [lot('2025-01-01T10:00', 10, 5_000)]],
    ['LINK', [lot('2026-05-01T10:00', 100, 1_500)]],
    ['AAVE', [lot('2026-05-01T10:00', 1, 103)]],
  ]);
  const held = [
    { asset: 'LINK', amount: 50, euros: 500 },
    { asset: 'ETH', amount: 3, euros: 9_000 },
    { asset: 'SOL', amount: 10, euros: 1_000 },
    { asset: 'AAVE', amount: 1, euros: 100 },
    { asset: 'BTC', amount: 1, euros: 80_000 },
  ];
  assert.deepEqual(losses(lots, held, NOW), [
    { asset: 'ETH', amount: 2, loss: 900 },
    { asset: 'LINK', amount: 50, loss: 250 },
  ]);
});

test('Was noch gehalten wird, kommt aus den Transaktionen: Verkauftes ist weg, WETH ist ETH', () => {
  const entry = (time: string, moves: [string, number, number][]): LedgerEntry => ({ at: at(time), chainId: '8453', hash: `0x${time}`, kind: 'Tausch', title: '', moves: moves.map(([symbol, amount, usd]) => ({ token: `0x${symbol}`, symbol, amount, usd })) });
  const lots = openLots([entry('2026-01-07T09:00', [['USDC', -4_000, 1], ['WETH', 2, 2_000]]), entry('2026-03-01T09:00', [['WETH', -0.5, 3_000], ['USDC', 1_500, 1]])], { usdPerEur: 1.25 }, NOW);
  assert.deepEqual(lots.get('ETH'), [{ at: at('2026-01-07T09:00'), amount: 1.5, cost: 2_400 }]);
});
