import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barShift, keyboardOpen, opensKeyboard } from '../src/app/web-viewport.ts';

// an iPhone 16 Pro Max in CSS pixels; the tab bar is 78 px high
const FULL = { offsetTop: 0, offsetLeft: 0, height: 932, width: 430, scale: 1 };
const BAR = { bottom: 932, left: 0, height: 78, shiftX: 0, shiftY: 0 };

test('tab bar: stays where it is when iOS put it at the bottom', () => {
  assert.deepEqual(barShift(FULL, BAR), { x: 0, y: 0 });
  // a pixel of rounding is no reason to move it
  assert.deepEqual(barShift(FULL, { ...BAR, bottom: 931 }), { x: 0, y: 0 });
});

test('tab bar: left in the middle after the keyboard closed, moved back to the bottom', () => {
  // as on the photo of the user: the bar ends at 61 % of the screen, the page goes on below it
  const stuck = { ...BAR, bottom: 570 };
  assert.deepEqual(barShift(FULL, stuck), { x: 0, y: 362 });
  // measured again with the shift applied: it stays
  assert.deepEqual(barShift(FULL, { ...BAR, bottom: 932, shiftY: 362 }), { x: 0, y: 362 });
  // iOS put it right again: the shift goes away
  assert.deepEqual(barShift(FULL, { ...BAR, bottom: 1294, shiftY: 362 }), { x: 0, y: 0 });
  // the visible area scrolled within the layout viewport (offsetTop): the bar follows its bottom
  assert.deepEqual(barShift({ ...FULL, offsetTop: 40 }, BAR), { x: 0, y: 40 });
});

test('tab bar: never moved up, not while zoomed in, not when hidden', () => {
  // the visible area ends above the bar: the open keyboard (the bar is hidden then)
  assert.deepEqual(barShift({ ...FULL, height: 560 }, BAR), { x: 0, y: 0 });
  // the user pinched in: iOS places fixed elements itself
  assert.deepEqual(barShift({ ...FULL, scale: 1.07, offsetLeft: 27 }, { ...BAR, bottom: 570 }), { x: 0, y: 0 });
  // a dialog is open (display: none)
  assert.deepEqual(barShift(FULL, { ...BAR, bottom: 0, height: 0 }), { x: 0, y: 0 });
  // shifted to the left at scale 1: back to the visible left edge
  assert.deepEqual(barShift(FULL, { ...BAR, left: -27 }), { x: 27, y: 0 });
});

test('tab bar: the keyboard is open only with a field in focus and a much shorter visible area', () => {
  const keyboard = { ...FULL, height: 560 };
  assert.equal(keyboardOpen(true, 932, keyboard), true);
  assert.equal(keyboardOpen(false, 932, keyboard), false);
  // a computer: the field has the focus, there is no keyboard
  assert.equal(keyboardOpen(true, 932, FULL), false);
  // a short layout viewport (the bug) is no keyboard
  assert.equal(keyboardOpen(true, 570, FULL), false);
});

test('tab bar: fields that open the keyboard', () => {
  const element = (tagName: string, type?: string, editable = false) =>
    ({ tagName, type, isContentEditable: editable }) as unknown as Element;
  assert.equal(opensKeyboard(element('INPUT')), true);
  assert.equal(opensKeyboard(element('INPUT', 'text')), true);
  assert.equal(opensKeyboard(element('INPUT', 'number')), true);
  assert.equal(opensKeyboard(element('INPUT', 'search')), true);
  assert.equal(opensKeyboard(element('TEXTAREA')), true);
  assert.equal(opensKeyboard(element('DIV', undefined, true)), true);
  assert.equal(opensKeyboard(element('INPUT', 'checkbox')), false);
  assert.equal(opensKeyboard(element('INPUT', 'range')), false);
  assert.equal(opensKeyboard(element('BUTTON')), false);
  assert.equal(opensKeyboard(element('SELECT')), false);
  assert.equal(opensKeyboard(null), false);
});
