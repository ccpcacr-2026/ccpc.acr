import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTabulation, sheetName, tabulationSheet, studentsFromResult, versionFromId } from '../lib/tabulation.mjs';

test('class and year come from the file name', () => {
  assert.deepEqual(sheetName('TabulationSheet_Seven_2026_Bangla_--.xlsx'), { class: 'Seven', session: '2026', exam: '' });
  assert.equal(sheetName('TabulationSheet_Six_2027_HalfYearly.xlsx').exam, 'Half Yearly');
  assert.deepEqual(sheetName('marks.xlsx'), { class: '', session: '', exam: '' });
  assert.equal(sheetName('Aggregated_Six_2027.xlsx').exam, 'Aggregated');
});

test('the version comes from the student ID', () => {
  assert.equal(versionFromId('2030111064'), 'Bangla');
  assert.equal(versionFromId('2030124089', 'Bangla'), 'English');
  assert.equal(versionFromId('20281234567', 'English'), 'English');
  assert.equal(versionFromId('101'), '');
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
  assert.deepEqual(a.subjects, [{ title: 'Bangla-I', subject: 'Bangla-I', grade: '', marks: { CT: 18 } }, { title: 'ICT', subject: 'ICT', grade: 'A+', marks: {} }]);
  assert.equal(b.total, 0);
  assert.equal(r.problems.length, 2);
});

test('another kind of sheet is refused', () => {
  assert.match(parseTabulation([['name', 'class']]).error, /tabulation/);
});

test('a sheet written from parsed students reads back the same', () => {
  const first = parseTabulation(rows).students;
  const sheet = tabulationSheet(first);
  assert.equal(sheet.rows[1].length, 16 + 2 * 13);
  assert.deepEqual(sheet.merges, [[0, 15], [16, 28], [29, 41]]);
  assert.deepEqual(parseTabulation(sheet.rows).students.map(s => [s.student_id, s.total, s.subjects]), first.map(s => [s.student_id, s.total, s.subjects]));
});

test('a prepared result becomes the same layout', () => {
  const result = { subjects: [{ id: 1, name: 'Mathematics' }], results: [{ student_id: '7', roll: '1', section: 'A', student_name: 'X', total: 80, gpa: 5, gp_total: 5, letter_grade: 'A+', position: 1, section_position: 1, info: { phone_number: '017' },
    subjects: { 1: { final: 80, grade: 'A+', sources: [{ raw: 40, parts: { cq: 30, MCQ: 10 } }, { raw: 40, parts: { cq: 25, HW: 15 } }] } } }] };
  const sheet = tabulationSheet(studentsFromResult(result));
  const [head, row] = [sheet.rows[1], sheet.rows[2]], at = name => row[head.indexOf(name)];
  assert.deepEqual([at('SID'), at('Contact'), at('CQ'), at('MCQ'), at('HW'), at('+RT'), at('+CT')], ['7', '017', 55, 10, 15, 80, 80]);
});
