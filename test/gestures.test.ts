// A touch is followed to its end, also when the page is drawn anew under the finger.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followTouch } from '../src/app/gestures.ts';

const touch = (type: string, fingers: number) => Object.assign(new Event(type), { touches: Array.from({ length: fingers }, () => ({})) });

test('followTouch: told at the element itself until the last finger leaves', () => {
  const element = new EventTarget();
  const told: string[] = [];
  followTouch(element, (event) => told.push(`${event.type} ${event.touches.length}`));
  for (const [type, fingers] of [['touchmove', 1], ['touchend', 1], ['touchmove', 1], ['touchend', 0], ['touchmove', 1]] as const) element.dispatchEvent(touch(type, fingers));
  assert.deepEqual(told, ['touchmove 1', 'touchend 1', 'touchmove 1', 'touchend 0'], 'danach ist Schluss');
});

test('followTouch: stopped by hand, and ended by the system', () => {
  const element = new EventTarget();
  let told = 0;
  const stop = followTouch(element, () => told++);
  stop();
  element.dispatchEvent(touch('touchmove', 1));
  assert.equal(told, 0);
  followTouch(element, () => told++);
  element.dispatchEvent(touch('touchcancel', 0));
  element.dispatchEvent(touch('touchmove', 1));
  assert.equal(told, 1);
});
