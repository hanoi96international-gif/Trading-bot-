import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WORTH_KEEP_MS, WORTH_STEP_MS, addWorth, parseWorth, worthChange } from '../src/app/worth-history.ts';

const T0 = Date.UTC(2026, 11, 1);
const MIN = 60_000;

test('worth history: a point every half hour, the newest value moves along, a new key starts anew', () => {
  let history = addWorth(undefined, 'a', T0, 1000);
  history = addWorth(history, 'a', T0 + 5 * MIN, 1001);
  // within the half hour after the first point the last one moves along
  history = addWorth(history, 'a', T0 + 10 * MIN, 1002);
  assert.deepEqual(history.points, [
    [T0, 1000],
    [T0 + 10 * MIN, 1002],
  ]);
  history = addWorth(history, 'a', T0 + WORTH_STEP_MS + MIN, 1010);
  assert.equal(history.points.length, 3);
  // more chains read: a new line
  const other = addWorth(history, 'b', T0 + 40 * MIN, 5000);
  assert.deepEqual(other.points, [[T0 + 40 * MIN, 5000]]);
  // old points go
  const later = addWorth(history, 'a', T0 + WORTH_KEEP_MS + 20 * MIN, 1100);
  assert.ok(later.points.every(([t]) => t >= T0 + 20 * MIN));
  assert.deepEqual(parseWorth(JSON.stringify(history)), history);
  assert.equal(parseWorth('{bad'), undefined);
});

test('worth history: the change over a span, from the start of a younger line', () => {
  let history = addWorth(undefined, 'a', T0, 1000);
  for (let hour = 1; hour <= 72; hour++) history = addWorth(history, 'a', T0 + hour * 3_600_000, 1000 + hour);
  const now = T0 + 72 * 3_600_000;
  const day = worthChange(history, now, 24 * 3_600_000)!;
  assert.equal(day.from, 1048);
  assert.equal(day.to, 1072);
  assert.ok(Math.abs(day.share - 24 / 1048) < 1e-12);
  assert.equal(day.since, T0 + 48 * 3_600_000);
  // the line is younger than a week: from its first point
  const week = worthChange(history, now, 7 * 24 * 3_600_000)!;
  assert.equal(week.since, T0);
  assert.equal(week.change, 72);
  assert.equal(worthChange(addWorth(undefined, 'a', T0, 1), now, 1000), undefined);
});
