import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Breather } from '../src/app/breather.ts';

test('drawings in a circle give the browser its turn, and are told once a round', () => {
  let circles = 0;
  const turns: (() => void)[] = [];
  const breather = new Breather(() => circles++, (done) => void turns.push(done), 3);
  breather.drawn();
  breather.drawn();
  assert.equal(breather.exhausted, false);
  breather.drawn();
  assert.equal(breather.exhausted, true);
  // (one drawn on demand, past the pause)
  breather.drawn();
  assert.equal(circles, 1);
  assert.equal(turns.length, 1, 'one timer a round');
  turns.shift()!();
  assert.equal(breather.exhausted, false);
  breather.drawn();
  assert.equal(turns.length, 1);
  assert.equal(circles, 1);
});

test('drawings with a turn of the browser in between are never held up', () => {
  let circles = 0;
  const breather = new Breather(() => circles++, (done) => done(), 3);
  for (let i = 0; i < 50; i++) breather.drawn();
  assert.equal(breather.exhausted, false);
  assert.equal(circles, 0);
});
