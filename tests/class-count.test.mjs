import test from 'node:test';
import assert from 'node:assert/strict';
import { partnerTotals } from '../lib/class-count.mjs';

const slot = (day_of_week, period_label, class_name, subject, ...teacher_shortnames) => ({ day_of_week, period_label, class_name, subject, teacher_shortnames });
const days = [{ date: '2026-03-01', dow: 0 }, { date: '2026-03-02', dow: 1 }];
const run = (rows, slots, held = () => true) => partnerTotals({ rows, slots, me: 'AB', days, held });

test('partner classes are added to the subject total', () => {
  const [g] = run([{ cls: 'Nine-A', subj: 'Bangla' }], [
    slot(0, '1st', 'Nine-A', 'Bangla', 'AB'), slot(1, '2nd', 'Nine-A', 'Bangla', 'CD'), slot(1, '3rd', 'Nine-A', 'Bangla', 'cd'),
    slot(0, '2nd', 'Nine-B', 'Bangla', 'EF'), slot(0, '3rd', 'Nine-A', 'English', 'GH'),
  ]);
  assert.deepEqual([g.mine, g.total, g.partners], [1, 3, [{ short: 'CD', held: 2 }]]);
});

test('a period taught together counts once, and a split subject is not a partner', () => {
  const [g] = run([{ cls: 'Nine-A', subj: 'Physics' }], [slot(0, '1st', 'Nine-A', 'Physics', 'AB', 'CD')]);
  assert.deepEqual([g.mine, g.total, g.partners[0].held], [1, 1, 1]);
  assert.deepEqual(run([{ cls: 'Nine-A', subj: 'Library' }], [slot(0, '1st', 'Nine-A', 'Library/PS', 'AB', 'CD')]), []);
});

test('classes not held are left out, and overlapping rows make one group', () => {
  const slots = [slot(0, '1st', 'Six-A', 'Math', 'AB'), slot(0, '1st', 'Six-B', 'Math', 'AB'), slot(1, '1st', 'Six-A', 'Math', 'AB'), slot(1, '2nd', 'Six-B', 'Math', 'CD')];
  const out = run([{ cls: 'Six-A, Six-B', subj: 'Math' }, { cls: 'Six-A', subj: 'Math' }], slots, date => date !== '2026-03-02');
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].cls, out[0].mine, out[0].total, out[0].partners], ['Six-A, Six-B', 1, 1, [{ short: 'CD', held: 0 }]]);
});

test('no partner, nothing to show', () => {
  assert.deepEqual(run([{ cls: 'Six-A', subj: 'Math' }], [slot(0, '1st', 'Six-A', 'Math', 'AB')]), []);
});
