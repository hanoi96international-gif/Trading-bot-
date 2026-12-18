import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BEAT_MS, FROZEN_MS, OperationWatch, REMINDER_TAG, frozenNote } from '../src/app/web-operation.ts';

function setup() {
  const world = {
    now: 1_000_000,
    bot: true,
    awake: false,
    visible: true,
    screen: [] as boolean[],
    reminders: [] as { title: string; text: string; tag: string }[],
    forgotten: [] as string[],
    frozen: [] as [number, number][],
  };
  const watch = new OperationWatch({
    now: () => world.now,
    botEnabled: () => world.bot,
    keepAwake: () => world.awake,
    visible: () => world.visible,
    setScreenOn: (on) => world.screen.push(on),
    remind: (title, text, tag) => world.reminders.push({ title, text, tag }),
    forget: (tag) => world.forgotten.push(tag),
    frozen: (from, to) => world.frozen.push([from, to]),
  });
  return { world, watch };
}

test('OperationWatch: the screen stays on while an operation is open, also without "Bildschirm anlassen"', () => {
  const { world, watch } = setup();
  watch.sync();
  assert.equal(world.screen.at(-1), false, 'nothing runs: the screen may go off');
  watch.setOperation(true, 'Rebalance USDC/ANTc');
  assert.equal(world.screen.at(-1), true, 'a rebalance runs: screen on');
  watch.setOperation(false, '');
  assert.equal(world.screen.at(-1), false, 'done: the screen may go off again');
  assert.ok(world.forgotten.includes(REMINDER_TAG), 'a reminder of it goes away');
  world.awake = true;
  watch.sync();
  assert.equal(world.screen.at(-1), true, '"Bildschirm anlassen" keeps it on anyway');
  world.awake = false;
  world.bot = false;
  watch.setOperation(true, 'Rebalance USDC/ANTc');
  assert.equal(world.screen.at(-1), false, 'with the bot off nothing goes on: no reason to keep the screen on');
});

test('OperationWatch: leaving the front during an operation reminds the user, coming back takes the reminder away', () => {
  const { world, watch } = setup();
  world.visible = false;
  watch.hidden();
  assert.equal(world.reminders.length, 0, 'nothing runs: no reminder');
  world.visible = true;
  watch.shown();
  watch.setOperation(true, 'Rebalance USDC/ANTc');
  world.visible = false;
  watch.hidden();
  assert.equal(world.screen.at(-1), false, 'in the background no wake lock');
  assert.equal(world.reminders.length, 1);
  assert.equal(world.reminders[0].tag, REMINDER_TAG);
  assert.match(world.reminders[0].text, /^Rebalance USDC\/ANTc läuft noch\. .*Öffne die App/);
  world.visible = true;
  world.forgotten.length = 0;
  watch.shown();
  assert.deepEqual(world.forgotten, [REMINDER_TAG]);
  assert.equal(world.screen.at(-1), true, 'in front again with the operation open: screen on');
});

test('OperationWatch: a long gap of the heartbeat is a stop of the page, reported once with its times', () => {
  const { world, watch } = setup();
  for (let i = 0; i < 10; i++) {
    world.now += BEAT_MS;
    watch.beat();
  }
  // a hidden tab of a desktop browser: timers once a minute
  world.now += 60_000;
  watch.beat();
  assert.equal(world.frozen.length, 0, 'slow timers are no stop');
  const from = world.now;
  world.visible = false;
  watch.hidden();
  world.now += 27 * 60_000;
  world.visible = true;
  watch.shown();
  assert.deepEqual(world.frozen, [[from, from + 27 * 60_000]]);
  world.now += BEAT_MS;
  watch.beat();
  assert.equal(world.frozen.length, 1, 'once');
  // a stop without a visibility event (the heartbeat notices it)
  const before = world.now;
  world.now += FROZEN_MS;
  watch.beat();
  assert.deepEqual(world.frozen.at(-1), [before, before + FROZEN_MS]);
});

test('frozenNote: from, to, how long and what waited', () => {
  const from = new Date(2026, 11, 18, 14, 12, 15).getTime();
  const to = new Date(2026, 11, 18, 14, 39, 10).getTime();
  const note = frozenNote(from, to, 'Rebalance, Schritt „neue Position anlegen“');
  assert.match(note, /^Die App lief von 14:12 bis 14:39 nicht \(27 min\)/);
  assert.match(note, /In dieser Zeit ging nichts weiter: Rebalance, Schritt „neue Position anlegen“\. Jetzt geht es weiter/);
  assert.match(frozenNote(from, from + 95_000, 'Compound'), /\(2 min\)/);
  assert.match(frozenNote(from, from + 25_000, 'Compound'), /\(25 s\)/);
});
