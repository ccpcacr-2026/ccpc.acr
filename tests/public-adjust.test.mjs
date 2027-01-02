import test from 'node:test';
import assert from 'node:assert/strict';
import { publicSection } from '../lib/public-adjust.mjs';

test('the open page shows names, class, reason and duties in period order, and nothing else', () => {
  const r = publicSection('school', 'School', {
    adjustments: [
      { id: 9, shortname: 'AA', period: '5th', originalClass: 'V-A;Bangla', coveredBy: 'BB', cause: 'duty_campus', lesson: { topic: 'x' }, absenceId: 4 },
      { id: 8, shortname: 'AA', period: '1st', originalClass: 'V-B;', coveredBy: 'ZZ', cause: 'leave' }],
    absences: [{ id: 4, shortname: 'aa', cause: 'duty_campus', description: 'Exam, Room 1', duty_type: 'Exam', duty_place: 'Room 1', periods: ['5th'], time_from: '10:00', time_to: '11:00' }, { id: 5, shortname: 'BB', cause: 'leave', periods: [] }],
  }, [{ shortname: 'AA', fullName: 'Example One', designation: 'x' }, { shortname: 'BB', fullName: 'Example Two' }], { 'AA|5th': 'seen' });
  assert.deepEqual(r.list, [
    { period: '1st', cls: 'V-B', teacher: { code: 'AA', name: 'Example One' }, reason: 'Leave', by: { code: 'ZZ', name: 'ZZ' }, seen: 'none' },
    { period: '5th', cls: 'V-A · Bangla', teacher: { code: 'AA', name: 'Example One' }, reason: 'Duty in campus', by: { code: 'BB', name: 'Example Two' }, seen: 'seen' }]);
  assert.deepEqual(r.duties, [{ teacher: { code: 'aa', name: 'Example One' }, duty: 'Exam', where: 'In campus', place: 'Room 1', periods: ['5th'], time: '10:00–11:00' }]);
});

test('routine of a weekday: classes in routine order, only teachers with a class, nothing private', async () => {
  const { dayRoutine } = await import('../lib/public-adjust.mjs');
  const r = (class_name, day_of_week, period_label, subject, teacher_shortnames) => ({ class_name, day_of_week, period_label, subject, teacher_shortnames, teacher_ids: ['x1'] });
  const out = dayRoutine([r('KG-A', 0, '1st', 'Math', ['AA']), r('One-A', 0, '5th', 'Religion', ['aa', 'BB']), r('One-A', 1, 'odd', 'Math', ['DD'])],
    [{ shortname: 'CC', fullName: 'No Class' }, { shortname: 'BB', fullName: 'Sample Two' }, { shortname: 'AA', fullName: 'Sample One' }]);
  assert.deepEqual(out.classes, ['KG-A', 'One-A']);
  assert.deepEqual(out.teachers, [{ code: 'BB', name: 'Sample Two' }, { code: 'AA', name: 'Sample One' }]);
  assert.deepEqual(out.slots, [[0, 0, 0, 'Math', 'AA'], [0, 1, 5, 'Religion', 'aa/BB']]);
  assert.ok(!JSON.stringify(out).includes('x1'));
});
