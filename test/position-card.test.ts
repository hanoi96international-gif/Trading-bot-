import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterTitle, outText, spotAt } from '../src/app/position-card.ts';

test('the price stands in the band of the range, or beside it on the side where it left', () => {
  assert.equal(spotAt({ price: 100, lower: 90, upper: 110 }), 50);
  assert.equal(spotAt({ price: 90, lower: 90, upper: 110 }), 12);
  assert.equal(spotAt({ price: 110, lower: 90, upper: 110 }), 88);
  assert.ok(spotAt({ price: 110.01, lower: 90, upper: 110 }) > 88);
  assert.ok(spotAt({ price: 89.99, lower: 90, upper: 110 }) < 12);
  // a range without a width (not read yet) breaks nothing
  assert.equal(spotAt({ price: 5, lower: 5, upper: 5 }), 50);
});

test('out of its range a position says on which side, and that it earns nothing', () => {
  assert.equal(outText(120, 90, 110), 'Über dem Bereich: verdient nichts');
  assert.equal(outText(80, 90, 110), 'Unter dem Bereich: verdient nichts');
  // the tick decides, not the rounded price: at the very edge it says no side
  assert.equal(outText(110, 90, 110), 'Außerhalb: verdient nichts');
});

test('a line of the history does not say its title twice', () => {
  assert.equal(afterTitle('Compound', 'Compound gestartet.'), 'Gestartet.');
  assert.equal(afterTitle('Rebalance', 'Rebalance gestartet: der Preis liegt außerhalb der Range.'), 'Gestartet: der Preis liegt außerhalb der Range.');
  assert.equal(afterTitle('Fehler', 'Fehler: kein Netz. Neuer Versuch in 5 min.'), 'Kein Netz. Neuer Versuch in 5 min.');
  assert.equal(afterTitle('Fehler', 'Fehler: api.example.com ist gerade nicht erreichbar.'), 'api.example.com ist gerade nicht erreichbar.');
  assert.equal(afterTitle('Fehler', 'Die Transaktion ist gescheitert.'), 'Die Transaktion ist gescheitert.');
  assert.equal(afterTitle('Compound', 'Compound'), 'Compound');
  assert.equal(afterTitle('Abgeholt', 'Abgeholtes bleibt'), 'Abgeholtes bleibt');
});
