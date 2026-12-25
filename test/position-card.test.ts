import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outText, spotAt } from '../src/app/position-card.ts';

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
