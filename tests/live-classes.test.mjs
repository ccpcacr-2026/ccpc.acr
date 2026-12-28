import test from 'node:test';
import assert from 'node:assert/strict';
import { studentFilter, classCounts, dayPlan, applyPunches } from '../lib/live-classes.mjs';
import { periodRange } from '../lib/period-times.mjs';

test('routine class names are read as student classes', () => {
  assert.deepEqual(studentFilter('IX-BS-EV'), { cls: 'Nine', section: 'BS-E', group: '', year: 'IX' });
  assert.deepEqual(studentFilter('NUR.-A').cls, 'Nursery');
  assert.deepEqual(studentFilter('XI-Sc-B'), { cls: 'Eleven', section: 'B', group: 'Science', year: 'XI' });
  assert.equal(studentFilter('One-A').cls, 'One');
  assert.equal(studentFilter('BBA-1'), null);
});

test('first and second year college use different sessions', () => {
  const r = (session, total) => ({ class: 'Eleven', section: 'A', grp: 'Science', session, total, present: 1, passed_out: 0 });
  const rows = [r('2025-2026', 90), r('2026-2027', 100)];
  assert.equal(classCounts(rows, studentFilter('XI-Sc-A')).total, 100);
  assert.equal(classCounts(rows, studentFilter('XII-Sc-A')).total, 90);
});

test('afternoon period times and the winter table', () => {
  assert.deepEqual(periodRange('school', '7th', 'winter', '2026-12-01'), { start: 795, end: 840 });
  assert.equal(periodRange('school', '1st', null, '2026-07-01').start, 465);
  assert.equal(periodRange('college', '1st', 'winter', '2026-12-01').start, 465);
});

const slot = (period_label, sn) => ({ class_name: 'VI-A', section: 'school', period_label, teacher_shortnames: [sn], subject: 'Math' });
const ctx = { season: 'summer', date: '2026-07-01' };

test('a covering teacher is expected instead; uncovered leave is shown', () => {
  const [c] = dayPlan({
    slots: [slot('2nd', 'BBB'), slot('1st', 'AAA')],
    adjustments: [{ absent_teacher_shortname: 'aaa', period_label: '1st', substitute_teacher_shortname: 'CCC' }],
    absences: [{ teacher_shortname: 'BBB', periods: ['2nd'] }],
  });
  assert.deepEqual(c.periods[0].teachers, [{ shortname: 'CCC', for: 'AAA' }]);
  assert.equal(c.periods[1].uncovered, true);
});

test('late after 15 minutes, missing without a tap, open punch closes at 45', () => {
  const classes = dayPlan({ slots: [slot('1st', 'AAA'), slot('2nd', 'BBB'), slot('3rd', 'CCC')] });
  const extra = applyPunches(classes, [{ shortname: 'aaa', in: 481, out: null }, { shortname: 'ZZZ', in: 600, out: 610 }], { ...ctx, now: 530 });
  const [a, b, c] = classes[0].periods.map(p => p.teachers[0]);
  assert.deepEqual([a.state, a.out, a.auto], ['late', 526, true]);
  assert.equal(b.state, 'missing');
  assert.equal(c.state, 'upcoming');
  assert.equal(extra.length, 1);
});

test('one punch covers every class of a combined period', () => {
  const classes = dayPlan({ slots: [slot('1st', 'AAA'), { ...slot('1st', 'AAA'), class_name: 'VI-B' }] });
  const extra = applyPunches(classes, [{ shortname: 'AAA', in: 466, out: 505 }], { ...ctx, now: 520 });
  assert.deepEqual(classes.map(c => c.periods[0].teachers[0].state), ['ok', 'ok']);
  assert.deepEqual(classes[0].periods[0].teachers[0].combined, ['VI-B']);
  assert.equal(extra.length, 0);
});
