// The Adjustment Board's reading of a day: who still needs a teacher, what is given, and what needs choosing again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const win = {};
vm.runInNewContext(fs.readFileSync(new URL('../public/js/adjust-board.js', import.meta.url), 'utf8'), { window: win, document: {} });
const { model, suggest, people, level } = win.CCPC_ADJUST;
const P = ['1st', '2nd', '3rd'];
const day = (over = {}) => ({
  isoDate: '2027-01-03', periods: P,
  rows: [
    { shortname: 'AA', periods: { '1st': 'V-A;Bangla', '2nd': 'BB', '3rd': 'V-B;Library (free)' } },
    { shortname: 'BB', periods: { '1st': '', '2nd': 'V-C;Bangla (AA)', '3rd': 'Postponed' } },
  ],
  adjustments: [{ shortname: 'AA', period: '2nd', originalClass: 'V-C;Bangla', coveredBy: 'BB', lesson: null }],
  absences: [{ id: 1, shortname: 'AA', cause: 'leave', periods: P }], ...over,
});
const kinds = t => Array.from(t.lines, l => `${l.period}:${l.kind}`).join(' ');

test('a teacher on leave: one class waits, one is given, a subject that is off needs nobody', () => {
  const m = model(day()), t = m.away[0];
  assert.equal(kinds(t), '1st:need 2nd:given 3rd:notheld');
  assert.deepEqual([t.done, t.need, t.total, m.waiting, m.list.length], [1, 1, 2, 1, 1]);
  assert.equal(kinds(m.teacher('BB')), '2nd:taken 3rd:notheld');
});
test('no reason yet: nothing counts as waiting', () => {
  const t = model(day({ absences: [], adjustments: [] })).teacher('AA');
  assert.equal(t.lines[0].kind, 'noReason'); assert.equal(t.need, 0);
});
test('a teacher away for some periods keeps the other classes', () => {
  const t = model(day({ absences: [{ id: 1, shortname: 'AA', cause: 'short_leave', periods: ['2nd'] }] })).teacher('AA');
  assert.equal(kinds(t), '1st:stays 2nd:given 3rd:notheld');
});
test('the teacher who took a class goes away too: it must be chosen again, counted once', () => {
  const m = model(day({ absences: [{ id: 1, shortname: 'AA', cause: 'leave', periods: P }, { id: 2, shortname: 'BB', cause: 'leave', periods: P }] }));
  assert.equal(m.teacher('AA').lines[1].kind, 'again');
  assert.equal(m.teacher('BB').lines[0].kind, 'takenAway');
  assert.equal(m.list[0].again, true); assert.equal(m.waiting, 2);
});
test('suggestions: a different teacher for each class when possible, and a hand pick always wins', () => {
  const o = (...a) => a.map(shortname => ({ shortname })), s = (...a) => JSON.parse(JSON.stringify(suggest(...a)));
  assert.deepEqual(s(['1st', '2nd', '3rd'], { '1st': o('A', 'B'), '2nd': o('A', 'B'), '3rd': o('A') }, {}), { '1st': 'A', '2nd': 'B', '3rd': 'A' });
  assert.deepEqual(s(['1st', '2nd'], { '1st': o('A', 'B'), '2nd': o('A', 'B') }, { '2nd': 'A' }), { '1st': 'B', '2nd': 'A' });
  assert.deepEqual(s(['1st', '2nd'], { '1st': o('A'), '2nd': [] }, { '1st': '' }), { '1st': '', '2nd': '' });
  assert.deepEqual(s(['1st'], { '1st': o('A') }, { '1st': 'GONE' }), { '1st': 'A' });
});
test('a code with no person is offered last; counts are green under 3, violet at 3, red over 3', () => {
  const l = people([{ shortname: 'XX' }, { shortname: 'A' }, { shortname: 'B' }], sn => (sn === 'XX' ? '' : sn));
  assert.deepEqual(Array.from(l, x => x.shortname), ['A', 'B', 'XX']);
  assert.deepEqual([0, 2, 3, 4].map(level), ['lo', 'lo', 'mid', 'hi']);
});
test('duties of the day keep their details, periods and time; leave is not a duty', () => {
  const d = model(day({ absences: [{ id: 1, shortname: 'AA', cause: 'duty_outside', description: ' Board office ', periods: ['1st', '2nd'], time_from: '09:00', time_to: '11:00' }, { id: 2, shortname: 'BB', cause: 'leave', periods: P }] })).duties;
  assert.deepEqual(JSON.parse(JSON.stringify(d)), [{ shortname: 'AA', cause: 'duty_outside', text: 'Board office', periods: ['1st', '2nd'], time: '09:00–11:00', given: 1 }]);
});

test('duty dropdowns: only this kind of duty, and the one in use is always listed', () => {
  const all = [{ cause: 'duty_campus', kind: 'type', label: 'Exam duty' }, { cause: 'duty_outside', kind: 'type', label: 'Board office' }, { cause: 'duty_campus', kind: 'place', label: 'Hall' }];
  const l = (...a) => Array.from(win.CCPC_ADJUST.dutyList(all, ...a));
  assert.deepEqual(l('duty_campus', 'type', 'exam duty'), ['Exam duty']);
  assert.deepEqual(l('duty_campus', 'place', 'Lab'), ['Lab', 'Hall']);
  assert.deepEqual(l('duty_outside', 'place', ''), []);
});
