import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../lib/duty-core.mjs';

const ev = [
  { title: 'Winter Vacation Starts', event_date: '2026-12-17', end_date: '2026-12-30', event_type: 'holiday', is_observance: false, audience: { mode: 'all', sections: ['college', 'honours'] } },
  { title: 'Victory Day', event_date: '2026-12-16', end_date: null, event_type: 'holiday', is_observance: false, audience: { mode: 'all' } },
  { title: 'Halloween', event_date: '2026-10-31', end_date: null, event_type: 'holiday', is_observance: true, audience: { mode: 'all' } },
];

test('working days: weekly holiday, calendar holiday, vacation by section, observance, make-up day', () => {
  assert.equal(core.dayOffReason('school', '2026-12-18', ev, []), 'Weekly holiday');            // Friday
  assert.equal(core.dayOffReason('school', '2026-12-16', ev, []), 'Victory Day');
  assert.equal(core.dayOffReason('school', '2026-12-20', ev, []), null);                         // the college vacation is not the school's
  assert.equal(core.dayOffReason('college', '2026-12-20', ev, []), 'Winter Vacation Starts');
  assert.equal(core.dayOffReason('school', '2026-10-31', ev, []), 'Weekly holiday');            // Saturday anyway
  assert.equal(core.dayOffReason('school', '2026-10-29', ev, []), null);
  assert.equal(core.dayOffReason('school', '2026-12-18', ev, [{ section: 'school', work_date: '2026-12-18' }]), null);
  assert.equal(core.dayOffReason('college', '2026-12-18', ev, [{ section: 'school', work_date: '2026-12-18' }]), 'Weekly holiday');
});

test('causes: leave takes every class, early leave from a period, short leave the ticked ones', () => {
  const mine = ['1st', '3rd', '5th', '7th'];
  assert.deepEqual(core.periodsForCause('leave', mine).periods, mine);
  assert.deepEqual(core.periodsForCause('early_leave', mine, { from: '5th' }).periods, ['5th', '7th']);
  assert.ok(core.periodsForCause('early_leave', mine, {}).error);
  assert.deepEqual(core.periodsForCause('short_leave', mine, { selected: ['3rd', '5th'] }).periods, ['3rd', '5th']);
  assert.deepEqual(core.periodsForCause('short_leave', mine, { selected: ['2nd', '3rd'] }).periods, ['2nd', '3rd']); // away in a free period too
  assert.deepEqual(core.periodsForCause('early_leave', mine, { from: '2nd' }).periods, ['2nd', '3rd', '5th', '7th']); // leaving from a free period
  assert.ok(core.periodsForCause('short_leave', mine, { selected: [] }).error);
  assert.deepEqual(core.periodsForCause('duty_outside', mine, { selected: ['1st', '2nd'] }).periods, ['1st', '2nd']); // a duty may start in a free period
  assert.ok(core.periodsForCause('nope', mine).error);
});

test('who is away: leave all day, early leave from the leaving period on, others the chosen periods', () => {
  assert.deepEqual(core.awayPeriods({ cause: 'leave', periods: ['3rd'] }), core.PERIODS);
  assert.deepEqual(core.awayPeriods({ cause: 'early_leave', periods: ['5th', '7th'] }), ['5th', '6th', '7th']);
  assert.deepEqual(core.awayPeriods({ cause: 'short_leave', periods: ['3rd', '2nd'] }), ['2nd', '3rd']);
  assert.deepEqual(core.awayPeriods({ cause: 'duty_campus', periods: ['6th'] }), ['6th']);
});

test('duty needs a description; policy defaults and overrides', () => {
  assert.ok(core.checkDuty('duty_campus', ' '));
  assert.equal(core.checkDuty('duty_campus', 'Exam hall'), null);
  assert.equal(core.checkDuty('leave', ''), null);
  const d = core.normalizePolicy(null);
  assert.equal(d.causes.leave.keep_xp, false);
  assert.equal(d.causes.duty_outside.keep_xp, true);
  assert.equal(d.causes.duty_campus.bonus, true);
  assert.equal(d.duty_bonus_mode, 'once');
  const p = core.normalizePolicy({ causes: { leave: { keep_xp: true }, duty_campus: { bonus: false } }, duty_bonus_mode: 'period', pause_on_exam: false });
  assert.equal(p.causes.leave.keep_xp, true);
  assert.equal(p.causes.duty_campus.bonus, false);
  assert.equal(p.causes.duty_campus.keep_xp, true);
  assert.equal(p.duty_bonus_mode, 'period');
  assert.equal(p.pause_on_exam, false);
});

test('a duty has a type and a place; text from an older page is split at the line break', () => {
  assert.deepEqual(core.dutyParts({ duty_type: '  Exam   duty ', duty_place: 'Room 302' }), { type: 'Exam duty', place: 'Room 302', text: 'Exam duty, Room 302' });
  assert.deepEqual(core.dutyParts({ description: 'Exam duty \nRoom 302' }), { type: 'Exam duty', place: 'Room 302', text: 'Exam duty, Room 302' });
  assert.equal(core.dutyParts({ duty_type: 'Books', duty_place: '' }).text, 'Books');
  assert.equal(core.dutyParts({}).type, '');
});
