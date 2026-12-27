import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTabulation, sheetName } from '../lib/tabulation.mjs';

test('class, year and version come from the file name', () => {
  assert.deepEqual(sheetName('TabulationSheet_Seven_2026_Bangla_--.xlsx'), { class: 'Seven', session: '2026', version: 'Bangla' });
  assert.deepEqual(sheetName('marks.xlsx'), { class: '', session: '', version: '' });
});

const rows = [
  ['Student Info', '', '', '', '', '', '', 'Bangla-I', '', '', 'ICT'],
  ['SID', 'Roll', 'Sec', 'Name', 'Total', 'GPA', 'LG', 'Subject', 'CT', 'LG', 'Subject', 'CT', 'LG'],
  ['101', '1', 'C', 'A Student', 626.1, 4.71, 'A', 'Bangla-I', 18, '', 'ICT', 0, 'A+'],
  ['102', '2', 'B', 'B Student', 0, 0, 'F', 'Bangla-I', 0, '', 'ICT', 0, 'F'],
  ['101', '3', 'A', 'Again', 1, 1, 'F'],
  ['', '4', 'A', 'No id'],
];

test('students, subjects and problems are read', () => {
  const r = parseTabulation(rows);
  assert.equal(r.students.length, 2);
  const [a, b] = r.students;
  assert.deepEqual([a.student_id, a.roll, a.section, a.total, a.gpa, a.grade], ['101', '1', 'C', 626.1, 4.71, 'A']);
  assert.deepEqual(a.subjects, [{ subject: 'Bangla-I', grade: '', marks: { CT: 18 } }, { subject: 'ICT', grade: 'A+', marks: {} }]);
  assert.equal(b.total, 0);
  assert.equal(r.problems.length, 2);
});

test('another kind of sheet is refused', () => {
  assert.match(parseTabulation([['name', 'class']]).error, /tabulation/);
});
