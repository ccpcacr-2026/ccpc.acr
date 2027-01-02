import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bookNames } from '../lib/book-map.mjs';
import { parseTabulation } from '../lib/tabulation.mjs';

test('the routine names Mathematics and Higher Mathematics find their books', () => {
  assert.ok(bookNames('Mathematics', 'Six').includes('Mathematics'));
  assert.ok(bookNames('Mathematics', 'Three').includes('Elementary Mathematics'));
  assert.deepEqual(bookNames('Higher Mathematics', 'Nine'), ['Higher Mathematics']);
});

test('a tabulation sheet that says Math is stored as Mathematics', () => {
  const top = ['', '', '', '', 'Math', '', 'Higher Math', '', 'Bangla-I', ''];
  const head = ['SID', 'Roll', 'Sec', 'Name', 'Subject', 'LG', 'Subject', 'LG', 'Subject', 'LG'];
  const r = parseTabulation([top, head, ['1001', '1', 'A', 'Made Up', 'G.Math', 'A', 'Higher Math (4th)', 'B', 'Bangla-I', 'A']]);
  assert.equal(r.students.length, 1, JSON.stringify(r));
  assert.deepEqual(r.students[0].subjects.map(s => [s.title, s.subject]), [['Mathematics', 'Mathematics'], ['Higher Mathematics', 'Higher Mathematics (4th)'], ['Bangla-I', 'Bangla-I']]);
});

test('no page has a box to type a subject in', () => {
  const app = readFileSync(new URL('../_src/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /Add another subject|Type the new subject/);
  for (const call of app.match(/_lpSelectHtml\('lp\w*Subject'.*$/gm)) assert.match(call, /true\)/);
  const common = readFileSync(new URL('../public/js/qz-written.js', import.meta.url), 'utf8');
  assert.doesNotMatch(common, /combo\('subject'/);
});
