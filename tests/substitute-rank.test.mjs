// Run: node --test tests/substitute-rank.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { rankSubstitutes, isLibPs } from '../lib/substitute-rank.mjs';

const row = (shortname, periods) => ({ shortname, periods });
const rows = [
  row('AB', { '1st': 'VI-A;Math', '2nd': 'VI-B;Math', '3rd': '', '4th/junior tiffin': 'VII-A;Sci' }),   // busy right before and after the 3rd
  row('CD', { '1st': 'VI-A;Eng' }),                                                                      // light day
  row('EF', { '1st': 'VI-A;Eng', '2nd': 'VI-A;Eng', '3rd': 'VI-A;Lib (free)' }),                          // Library is not running this half of the month: free
  row('GH', { '3rd': 'VI-C;Math' }),                                                                     // busy in the 3rd
  row('IJ', { '3rd': 'ZZ' }),                                                                            // class covered by someone else
  row('XY', { '1st': 'VI-A;Math' }),                                                                     // the absent teacher
];

test('a rotating subject that is off this half of the month is free, a running one is not', () => {
  assert.ok(isLibPs('Lib') && isLibPs('L./PS') && isLibPs('Public Speaking') && isLibPs('PS') && !isLibPs('Math') && !isLibPs('Physics'));
  const r = rankSubstitutes({ rows, period: '3rd', absent: 'XY' });
  assert.deepEqual(r.map(x => x.shortname).sort(), ['AB', 'CD', 'EF']);
  const on = rankSubstitutes({ rows: [row('EF', { '3rd': 'VI-A;Lib' })], period: '3rd' });      // Library running: busy
  assert.equal(on.length, 0);
});

test('numbers: in a row, in a day, Library periods', () => {
  const r = Object.fromEntries(rankSubstitutes({ rows, period: '3rd', absent: 'XY' }).map(x => [x.shortname, x]));
  assert.equal(r.AB.inARow, 4); assert.equal(r.AB.inADay, 3);          // 1st, 2nd, [3rd], 4th in a row
  assert.equal(r.CD.inARow, 1); assert.equal(r.CD.inADay, 1);
  assert.equal(r.EF.inARow, 3); assert.equal(r.EF.libps, 1); assert.equal(r.EF.inADay, 2);
  assert.equal(r.CD.label, 'CD (1, 1, 0, L./PS: 0)');
});

test('order: fewest in a row, then lightest day, then partners, then fewest given', () => {
  const r = rankSubstitutes({ rows, period: '3rd', absent: 'XY' });
  assert.deepEqual(r.map(x => x.shortname), ['CD', 'EF', 'AB']);
  const tie = [row('P', { '1st': 'A;x' }), row('Q', { '1st': 'A;x' }), row('R', { '1st': 'A;x' })];
  const t = rankSubstitutes({ rows: tie, period: '5th', partners: new Set(['q']), given: { p: 3, q: 5, r: 1 } });
  assert.deepEqual(t.map(x => x.shortname), ['Q', 'R', 'P']);           // partner first, then fewest given
});

test('the absent teacher is never offered, and neither is someone already away that period', () => {
  const r = rankSubstitutes({ rows, period: '1st', absent: 'cd' });
  assert.ok(!r.some(x => x.shortname === 'CD'));
  assert.ok(!rankSubstitutes({ rows, period: '3rd' }).some(x => x.shortname === 'IJ'));
});

test('a teacher whose class is postponed is free to cover another class', () => {
  const rows = [{ shortname: 'AAA', periods: { '2nd': 'Postponed' } }, { shortname: 'BBB', periods: { '2nd': 'VI-A;Math' } }];
  const out = rankSubstitutes({ rows, period: '2nd', absent: 'ZZZ' });
  assert.deepEqual(out.map(o => o.shortname), ['AAA']);
});
