import test from 'node:test';
import assert from 'node:assert/strict';
import { reportDates, dayRows, teacherSummary, staffDays, MAX_REPORT_DAYS } from '../lib/live-report.mjs';

test('the date range is ordered, capped and never in the future', () => {
  assert.deepEqual(reportDates('2026-12-28', '2026-12-26', '2026-12-27'), ['2026-12-26', '2026-12-27']);
  assert.equal(reportDates('2026-01-01', '2026-12-28', '2026-12-28').length, MAX_REPORT_DAYS);
  assert.deepEqual(reportDates('', '', '2026-12-28'), ['2026-12-28']);
});

const cls = (name, teachers, present = 40) => ({ name, lastIn: null, off: '', counts: { total: 50, present, out: 1 }, periods: [{ period: '1st', start: 495, end: 540, subject: 'Math', teachers }] });

test('class and section filter, and a combined period counts once', () => {
  const t = { shortname: 'AAA', state: 'late', in: 520, for: 'BBB' };
  const day = dayRows('2026-12-27', [cls('X-D', [t]), cls('X-E', [{ ...t }]), cls('VI-A', [{ shortname: 'CCC', state: 'missing' }])], { cls: 'X' });
  assert.deepEqual(day.periods.map(r => r.class), ['X-D', 'X-E']);
  assert.equal(day.students.length, 2);
  assert.deepEqual(teacherSummary(day.periods), [{ teacher: 'AAA', name: '', periods: 1, taken: 1, late: 1, missed: 0, covered: 1 }]);
});

test('a day with no punches or no attendance is not counted against anyone', () => {
  const day = dayRows('2026-12-27', [cls('X-D', [{ shortname: 'AAA', state: 'missing' }], 0)]);
  assert.equal(day.periods[0].state, 'norecord');
  assert.deepEqual([day.students, teacherSummary(day.periods)], [[], []]);
});

test('staff arrival and leaving, on separate devices or one', () => {
  const t = (id, at, kind) => ({ id, date: '2026-12-27', at, kind });
  const rows = staffDays([t('1', 470, 'in'), t('1', 480, 'in'), t('1', 800, 'out'), t('2', 460, 'both'), t('2', 461, 'both'), t('3', 850, 'out')], new Map([['1', { name: 'A' }], ['2', { name: 'B' }], ['3', { name: 'C' }]]));
  assert.deepEqual(rows.map(r => [r.name, r.in, r.out, r.minutes]), [['A', 470, 800, 330], ['B', 460, null, null], ['C', null, 850, null]]);
});
