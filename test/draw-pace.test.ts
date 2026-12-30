// The page and what comes in from the background: drawn together, and with a pause after each drawing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DrawPace, PAUSE_MOST_MS } from '../src/app/draw-pace.ts';

/** A clock and timers the test moves by hand (setTimeout of the module). */
function clock(t: { mock: { timers: { enable(options: { apis: ['setTimeout'] }): void; tick(ms: number): void } } }) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  return {
    now: () => now,
    /** Time that goes by in a drawing: no timer comes meanwhile. */
    spend: (ms: number) => void (now += ms),
    /** Timers come when their time is there, one after the other. */
    pass: (ms: number) => {
      for (let step = 0; step < ms; step += 10) {
        now += 10;
        t.mock.timers.tick(10);
      }
    },
  };
}

test('six sources that answer one after the other: a long list is not drawn six times without a pause', (t) => {
  const time = clock(t);
  let drawn = 0;
  const pace = new DrawPace(() => undefined, time.now);
  const draw = () => {
    drawn++;
    time.spend(800);
  };
  for (let source = 0; source < 6; source++) {
    pace.ask(draw);
    time.pass(200);
  }
  assert.equal(drawn, 1, 'the first one soon');
  time.pass(3_500);
  assert.equal(drawn, 2, 'all the others at once, five times as long after the drawing as it took');
  time.pass(20_000);
  assert.equal(drawn, 2, 'nothing new: no drawing');
});

test('a short page is drawn right away, and never held up longer than a few seconds', (t) => {
  const time = clock(t);
  let drawn = 0;
  let takes = 2;
  const pace = new DrawPace(() => undefined, time.now);
  const draw = () => {
    drawn++;
    time.spend(takes);
  };
  for (let i = 0; i < 5; i++) {
    pace.ask(draw);
    time.pass(120);
  }
  assert.equal(drawn, 5);
  takes = 30_000;
  pace.ask(draw);
  time.pass(200);
  pace.ask(draw);
  time.pass(PAUSE_MOST_MS - 500);
  assert.equal(drawn, 6);
  time.pass(1_000);
  assert.equal(drawn, 7);
});

test('a drawing for another reason counts too, with what the browser needs to paint it', (t) => {
  const time = clock(t);
  const painted: (() => void)[] = [];
  const drawn: string[] = [];
  const pace = new DrawPace((done) => void painted.push(done), time.now);
  const list = () => void drawn.push('list');
  const prices = () => void drawn.push('prices');
  pace.ask(list);
  // the user tapped: the page is drawn at once (100 ms) and painted (300 ms) meanwhile
  const from = time.now();
  time.spend(100);
  pace.drew(from);
  time.spend(300);
  painted.shift()!();
  pace.ask(prices);
  time.pass(1_900);
  assert.deepEqual(drawn, [], 'waits five times the 400 ms');
  assert.equal(pace.waiting, true);
  time.pass(200);
  assert.deepEqual(drawn, ['list', 'prices']);
  assert.equal(pace.waiting, false);
});
