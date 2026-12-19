import test from 'node:test';
import assert from 'node:assert/strict';
import * as ex from '../lib/exam-core.mjs';

test('dates: iso, d/m/y, text month, Excel serial, Date object, bad', () => {
  assert.equal(ex.parseDate('2026-12-20'), '2026-12-20');
  assert.equal(ex.parseDate('20/12/2026'), '2026-12-20');
  assert.equal(ex.parseDate('20 Dec 2026'), '2026-12-20');
  assert.equal(ex.parseDate(46376), '2026-12-20');
  assert.equal(ex.parseDate(new Date(2026, 11, 20)), '2026-12-20');
  assert.equal(ex.parseDate('31/02/2026'), null);
  assert.equal(ex.parseDate('soon'), null);
});

test('periods: blank is the whole day, ranges, lists, both fourth periods, one fourth, errors', () => {
  assert.deepEqual(ex.parsePeriods('').periods, []);
  assert.deepEqual(ex.parsePeriods('1st-3rd').periods, ['1st', '2nd', '3rd']);
  assert.deepEqual(ex.parsePeriods('1, 2 and 5').periods, ['1st', '2nd', '5th']);
  assert.deepEqual(ex.parsePeriods('4th').periods, ['4th/junior tiffin', '4th/senior tiffin']);
  assert.deepEqual(ex.parsePeriods('4th/senior').periods, ['4th/senior tiffin']);
  assert.deepEqual(ex.parsePeriods('3-5').periods, ['3rd', '4th/junior tiffin', '4th/senior tiffin', '5th']);
  assert.ok(ex.parsePeriods('9th').error);
  assert.ok(ex.parsePeriods('5-2').error);
});

test('classes: paper class to the student portal name and to routine classes', () => {
  assert.equal(ex.studentClassOf('X'), 'Ten');
  assert.equal(ex.studentClassOf('Class VII'), 'Seven');
  assert.equal(ex.studentClassOf('10'), 'Ten');
  assert.equal(ex.studentClassOf('X-BS-EV'), 'Ten');
  assert.equal(ex.studentClassOf('XI'), 'Eleven');
  assert.ok(ex.classCovers('X', 'X-BS-EV'));
  assert.ok(ex.classCovers('X-BS-EV', 'X-BS-EV'));
  assert.ok(!ex.classCovers('X', 'XI-A'));
  assert.ok(!ex.classCovers('V', 'VI-A'));
});

test('parseExam: headers in any case, empty rows skipped, row numbers in errors', () => {
  const r = ex.parseExam(
    [{ class: 'X', DATE: '2026-12-20', 'Periods ': '1st-3rd', Subject: 'Math', Room: '12' }, {}, { Class: 'IX', Date: 'bad', Subject: 'Eng' }],
    [{ Date: '2026-12-20', Periods: '1st', Teacher: 'BSN', Room: '12', Class: 'X' }, { Date: '2026-12-20', Teacher: 'AB' }]);
  assert.equal(r.papers.length, 1);
  assert.deepEqual(r.papers[0].periods, ['1st', '2nd', '3rd']);
  assert.equal(r.duties.length, 1);
  assert.equal(r.duties[0].teacher_shortname, 'BSN');
  assert.equal(r.errors.length, 2);
  assert.match(r.errors[0], /row 4/);
  assert.match(r.errors[1], /Invigilation, row 3/);
});

test('seat plan rows: class + roll + room or seat, duplicates warned, problems with row numbers', () => {
  const r = ex.parseExam([], [], [{ Class: 'X', Roll: '01', Name: 'A', Room: '12', Seat: '5' }, { Class: 'Ten', Roll: '1', Room: '13' }, { Class: 'X', Roll: '', Room: '1' }, { Class: 'IX', Roll: '4' }, {}]);
  assert.equal(r.seats.length, 2);
  assert.equal(r.seats[0].seat_no, '5');
  assert.equal(r.errors.length, 2);
  assert.match(r.errors[0], /Seat plan, row 4/);
  assert.ok(r.warnings.some(w => /twice/.test(w)));
});
