// The APR on a position's card: a number or the reason, "…" only while it is read for the first time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PositionResult } from '../src/pnl.ts';
import { cardApr } from '../src/app/position-card.ts';
import { signClass } from '../src/app/result-ui.ts';
import { earningsView, observe } from '../src/earnings.ts';

const result = (early?: number, unit = 'USD') => ({ unit, value: 1000, since: 0, pnl: [], earnings: { early } }) as unknown as PositionResult;

test('APR an der Karte: live, gemessen, Grund; „…“ nur beim ersten Lesen', () => {
  assert.deepEqual(cardApr({ live: 36.5, perDayUsd: 1, reading: false, earns: true }), { aprLabel: 'APR live', apr: '36,5 %'.replace(' ', cardApr({ live: 36.5, reading: false, earns: true }).apr!.at(-2)!), earning: true, perDayUsd: 1, note: undefined });
  assert.deepEqual([cardApr({ live: 0, perDayUsd: 5, reading: true, earns: false }).earning, cardApr({ live: 0, perDayUsd: 5, reading: true, earns: false }).perDayUsd], [false, undefined]);
  assert.equal(cardApr({ reading: true, earns: true, result: result(50) }).apr, undefined, 'die erste Antwort steht noch aus');
  const measured = cardApr({ reading: false, earns: true, result: result(73) });
  assert.deepEqual([measured.aprLabel, measured.earning, measured.perDayUsd], ['APR gemessen', true, 2]);
  assert.equal(cardApr({ reading: false, earns: true, result: result(73, 'WETH') }).perDayUsd, undefined);
  for (const open of [cardApr({ reading: false, earns: true, why: 'Umsatz unbekannt' }), cardApr({ reading: false, earns: false, result: result(73), why: 'Umsatz unbekannt' })]) {
    assert.deepEqual([open.apr, open.note], ['–', 'Umsatz unbekannt']);
  }
  assert.ok(cardApr({ reading: false, earns: true }).note, 'nie ohne Grund');
});

test('Selbst verdient: ab einer Stunde für die Karte, ab sechs Stunden in „Verdient … im Jahr“', () => {
  const look = (fees0: number) => ({ open: { id: 'a', fees0, fees1: 0, rewards: 0 }, total0: 1000, total1: 0, price0: 1, price1: 1, value: 1000 });
  const HOUR = 3_600_000;
  const at = (hours: number) => {
    const record = observe(undefined, look(0), 0, 0, 0);
    observe(record, look(hours * 0.1), hours * HOUR, 0, 0);
    return earningsView(record, 1000, 0, 0, hours * HOUR)!;
  };
  assert.deepEqual([at(0.5).early, at(0.5).apr], [undefined, undefined]);
  // 0.10 $ an hour with 1,000 $: 87.6 % a year
  assert.ok(Math.abs(at(2).early! - 87.6) < 0.01 && at(2).apr === undefined);
  assert.ok(Math.abs(at(7).apr! - 87.6) < 0.01 && at(7).early === at(7).apr);
});

test('Was als 0 dasteht, ist weder rot noch grün', () => {
  assert.deepEqual([signClass(-1e-9), signClass(0), signClass(undefined), signClass(-0.0032), signClass(0.0001)], ['', '', '', 'bad', 'good']);
});
