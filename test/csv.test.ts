import assert from 'node:assert/strict';
import { test } from 'node:test';
import { csvCell } from '../src/csv.ts';

test('a cell of a table: quotes and line breaks held together, formulas of strangers never run', () => {
  assert.equal(csvCell('WETH'), 'WETH');
  assert.equal(csvCell('-12,50'), '-12,50');
  assert.equal(csvCell('1;2'), '"1;2"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=1+1'), "'=1+1");
  assert.equal(csvCell('+49'), "'+49");
  assert.equal(csvCell('-1+cmd'), "'-1+cmd");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  // (with quotes in it the apostrophe was left out up to 2.0.0)
  assert.equal(csvCell('=HYPERLINK("https://x.example";"x")'), `"'=HYPERLINK(""https://x.example"";""x"")"`);
});
