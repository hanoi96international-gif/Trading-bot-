import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STAGE_MS, Stages, type StageTiming } from '../src/app/stages.ts';

/** Just enough of a page: a list whose marks are replaced or taken out. */
function page() {
  const list: unknown[] = [];
  const createComment = () => {
    const mark = {
      get parentNode() {
        return list.includes(mark) ? {} : null;
      },
      replaceWith: (node: unknown) => list.splice(list.indexOf(mark), 1, node),
      remove: () => list.splice(list.indexOf(mark), 1),
    };
    return mark;
  };
  (globalThis as { document?: unknown }).document = { createComment };
  return list;
}

/** Time that passes only when something is built; what waits for a picture or a turn is run by hand. */
function clock() {
  let now = 0;
  const waiting: [string, () => void][] = [];
  const timing: StageTiming = { now: () => now, frame: (run) => void waiting.push(['frame', run]), turn: (run) => void waiting.push(['turn', run]) };
  return {
    timing,
    pass: (ms: number) => void (now += ms),
    next: () => {
      const [kind, run] = waiting.shift() ?? ['nothing', () => undefined];
      run();
      return kind;
    },
  };
}

test('stages: what is on the screen at once, the rest after the first picture, a few at a time', () => {
  const list = page();
  const { timing, pass, next } = clock();
  const stages = new Stages(timing);
  const built: string[] = [];
  const card = (name: string, ms: number) => () => {
    built.push(name);
    pass(ms);
    return name as unknown as Node;
  };
  let done = 0;
  stages.begin(true);
  list.push('oben', stages.later(card('a', 5)), stages.later(card('b', 5)), stages.later(card('c', 1)), stages.later(() => null), 'unten');
  stages.finish(() => done++, () => assert.fail('nothing fails'));
  assert.deepEqual([built, stages.pending], [[], true]);
  assert.equal(next(), 'frame');
  assert.deepEqual(built, ['a', 'b'], `stops once ${STAGE_MS} ms are over`);
  assert.equal(done, 0);
  assert.equal(next(), 'turn');
  // each in its place, one that has nothing to show leaves nothing behind
  assert.deepEqual(list, ['oben', 'a', 'b', 'c', 'unten']);
  assert.deepEqual([done, stages.pending], [1, false]);
  assert.equal(next(), 'nothing');
});

test('stages: a page drawn where it stands is whole at once', () => {
  page();
  const { timing, next } = clock();
  const stages = new Stages(timing);
  stages.begin(false);
  assert.equal(stages.later(() => 'Karte'), 'Karte');
  stages.finish(() => assert.fail('nothing was left'), () => undefined);
  assert.equal(stages.pending, false);
  assert.equal(next(), 'nothing');
});

test('stages: a new drawing ends the one before, a list drawn anew by itself keeps its own', () => {
  const list = page();
  const { timing, next } = clock();
  const stages = new Stages(timing);
  const built: string[] = [];
  const card = (name: string) => () => {
    built.push(name);
    return name as unknown as Node;
  };
  let ended = 0;
  stages.begin(true);
  list.push(stages.later(card('alt')));
  stages.finish(() => ended++, () => undefined);
  // drawn again before the rest came
  list.length = 0;
  stages.begin(true);
  list.push(stages.later(card('neu')), stages.later(card('weg')));
  stages.finish(() => (ended += 10), () => undefined);
  // the second mark is gone: its list was replaced (a search typed meanwhile)
  list.length = 1;
  next();
  next();
  assert.deepEqual([built, list, ended], [['neu'], ['neu'], 10]);
});

test('stages: a card that cannot be built does not hold up the others', () => {
  const list = page();
  const { timing, next } = clock();
  const stages = new Stages(timing);
  const told: string[] = [];
  stages.begin(true);
  list.push(
    stages.later(() => {
      throw new Error('kaputt');
    }),
    stages.later(() => 'heil' as unknown as Node),
  );
  stages.finish(() => told.push('fertig'), (error) => told.push((error as Error).message));
  next();
  assert.deepEqual([list, told], [['heil'], ['kaputt', 'fertig']]);
});
