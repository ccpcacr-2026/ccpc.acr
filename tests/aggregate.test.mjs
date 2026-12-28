import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateRecords, aggregateSubjects, paperSet } from '../lib/aggregate.mjs';

const scales = [['A+', 5, 80], ['A', 4, 70], ['A-', 3.5, 60], ['B', 3, 50], ['C', 2, 45], ['F', 0, 0]].map(([letter_grade, gp, min_mark]) => ({ letter_grade, gp, min_mark }));
const sub = (title, ct) => ({ title, subject: title, marks: { '+CT': ct } });
const student = (id, section, roll, list, extra = {}) => ({ student_id: id, section, roll, name: id, subjects: list, ...extra });

test('two papers are one subject', () => {
  assert.equal(paperSet('Bangla-I'), paperSet('Bangla-II'));
  assert.notEqual(paperSet('ICT'), paperSet('BGS'));
});

test('marks are averaged, papers are graded together and only passed students get merit', () => {
  const half = [student('1', 'A', '1', [sub('Bangla-I', 70), sub('Bangla-II', 40), sub('Math', 90), sub('WLO', 50)], { working_days: 50, present_days: 45 })];
  const yearly = [
    student('1', 'A', '1', [sub('Bangla-I', 87.2), sub('Bangla-II', 42), sub('Math', 70), sub('WLO', 40)], { working_days: 60, present_days: 50 }),
    student('2', 'A', '2', [sub('Bangla-I', 20), sub('Bangla-II', 10), sub('Math', 99), sub('WLO', 50)]),
  ];
  const subjects = aggregateSubjects([...half, ...yearly]);
  assert.deepEqual(subjects.map(s => [s.title, s.full, s.counted]), [['Bangla-I', 100, true], ['Bangla-II', 50, true], ['Math', 100, true], ['WLO', 50, false]]);
  const r = aggregateRecords({ half, yearly, subjects, scales });
  const [a, b] = r.students;
  // Bangla 78.6 + 41 = 119.6, rounded up to 120 of 150 = 80%
  assert.deepEqual([a.total, a.gp, a.gpa, a.grade, a.merit_class, a.working_days], [199.6, 10, 5, 'A+', 1, 110]);
  assert.deepEqual([a.subjects[0].grade, a.subjects[1].grade, a.subjects[3].grade], ['', 'A+', 'A+']);
  assert.deepEqual([b.gpa, b.grade, b.merit_class], [0, 'F', null]);
  assert.deepEqual([r.yearlyOnly.map(s => s.student_id), r.halfOnly], [['2'], []]);
});
