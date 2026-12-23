import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLING_MS, HANDLED_MS, HELD_MS, PageMemory, SELECTED_MS, SETTLE_MS } from '../src/app/page-memory.ts';

// the DOM parts (save, restore) run in the app test; here the rule when a drawing waits
test('PageMemory: no drawing while a finger is on the screen or the page still scrolls', () => {
  let now = 1_000_000;
  const memory = new PageMemory({} as HTMLElement, () => now, () => false);
  assert.equal(memory.busy(), false, 'nothing touched yet');
  memory.touched(1);
  now += 5_000;
  assert.equal(memory.busy(), true, 'a finger rests on the screen');
  memory.touched(0);
  assert.equal(memory.busy(), true, 'just let go');
  now += SETTLE_MS;
  memory.scrolled();
  now += SETTLE_MS - 1;
  assert.equal(memory.busy(), true, 'the swipe goes on as a fling');
  memory.scrolled();
  now += SETTLE_MS - 1;
  assert.equal(memory.busy(), true, 'still flinging');
  now += 1;
  assert.equal(memory.busy(), false, 'over');
  now += FLING_MS;
  memory.scrolled();
  assert.equal(memory.busy(), false, 'a scroll without a touch before (one of the app itself) holds nothing');
});

test('PageMemory: a finger put down right after the last key holds the page', () => {
  let now = 0;
  const memory = new PageMemory({} as HTMLElement, () => now, () => false);
  memory.handled();
  assert.equal(memory.busy(), false, 'what is typed is drawn at once');
  now += HANDLED_MS / 2;
  memory.touched(1);
  assert.equal(memory.busy(), true, 'the button under the finger stays');
  memory.touched(0);
  memory.handled();
  assert.equal(memory.busy(), false, 'and its tap is answered');
});

test('PageMemory: a touch whose end never came counts for a while only', () => {
  let now = 0;
  const memory = new PageMemory({} as HTMLElement, () => now, () => false);
  memory.touched(2);
  now += HELD_MS - 1;
  assert.equal(memory.busy(), true);
  now += 1;
  assert.equal(memory.busy(), false, 'the end went elsewhere (a dialog of the system): the page is drawn again');
  memory.touched(1);
  memory.reset();
  now += SETTLE_MS;
  assert.equal(memory.busy(), false, 'the app went to the background: the touch is over');
});

test('PageMemory: the answer to a tap comes at once, a selected text holds the page', () => {
  let now = 0;
  let selected = false;
  const memory = new PageMemory({} as HTMLElement, () => now, () => selected);
  memory.touched(1);
  memory.touched(0);
  memory.handled();
  assert.equal(memory.busy(), false, 'the tap itself (click) draws its answer at once, though the finger just left');
  now += HANDLED_MS;
  assert.equal(memory.busy(), true, 'a drawing of the background after that still waits for the touch to settle');
  now += SETTLE_MS;
  assert.equal(memory.busy(), false);
  // a long press selects a text: it stays until it is copied, the page is not drawn over it
  selected = true;
  assert.equal(memory.busy(), true, 'a text is selected');
  now += SELECTED_MS - SETTLE_MS - HANDLED_MS - 1;
  assert.equal(memory.busy(), true, 'still selected');
  now += 1;
  assert.equal(memory.busy(), false, 'forgotten: the page is drawn again after a while');
  memory.touched(0);
  selected = false;
  now += SETTLE_MS;
  assert.equal(memory.busy(), false, 'copied (the selection is gone)');
  selected = true;
  memory.handled();
  assert.equal(memory.busy(), false, 'a tap is answered even with a text selected');
});
