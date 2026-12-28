import test from 'node:test';
import assert from 'node:assert/strict';
import { readSheets, planPromotion, parseClassCode, parseSection } from '../lib/promotion.mjs';

const HEAD = ['Sl', 'Student ID', 'Previous Roll', 'Previous Section ', 'StudentName', 'Present Section', 'Present Roll', 'Category', 'Remarks'];
const sheet = (code, ...rows) => ({ file: 'f.xlsx', sheet: code, rows: [['', `College\nPromotion List-2027\nX to Y\nPresent Class : ${code}`], HEAD, ...rows, [20]] });
const row = (sid, oroll, osec, name, sec, roll, remarks = '') => [1, sid, oroll, osec, name, sec, roll, '', remarks];
const st = (student_id, student_name, cls, section, roll, extra = {}) => ({ student_id, student_name, class: cls, group: 'None', section, roll: String(roll), session: '2026', ...extra });
const plan = (sheets, students) => { const r = readSheets(sheets); return planPromotion(r.entries, students, r.year); };

test('class codes and section names', () => {
  assert.deepEqual(parseClassCode('IX-BS-E'), { class: 'Nine', group: 'Business Studies' });
  assert.deepEqual(parseClassCode('KG-A'), { class: 'KG', group: '' });
  assert.deepEqual(parseClassCode('5-C (SG)'), { class: 'Five', group: '' });
  assert.deepEqual(parseSection('Sc-A'), { section: 'A', group: 'Science' });
  assert.deepEqual(parseSection('BS-B'), { section: 'BS-B', group: 'Business Studies' });
});

test('reads the year, class and rows, ignoring empty numbered lines', () => {
  const r = readSheets([sheet('IX-Sc-A', row('1', 5, 'B', 'Rafi Ahmed', 'Sc-A', 1))]);
  assert.equal(r.year, '2027');
  assert.equal(r.entries.length, 1);
  assert.deepEqual([r.entries[0].class, r.entries[0].group, r.entries[0].section, r.entries[0].roll], ['Nine', 'Science', 'A', '1']);
});

test('moves a student up and into the new session', () => {
  const p = plan([sheet('II-A', row('1', 3, 'B', 'Rafi Ahmed', 'A', 1))], [st('1', 'RAFI AHMED', 'One', 'B', 3)]);
  assert.equal(p.rows[0].status, 'ready');
  assert.deepEqual(p.rows[0].to, { class: 'Two', group: '', section: 'A', roll: '1', session: '2027' });
});

test('a repeater stays in the class; an already applied row is done', () => {
  const p = plan([sheet('II-A', row('1', 3, 'B', 'Rafi Ahmed', 'A', 1, 'Repeater'), row('2', 4, 'B', 'Nila Das', 'A', 2))],
    [st('1', 'Rafi Ahmed', 'Two', 'B', 3), st('2', 'Nila Das', 'Two', 'A', 2, { session: '2027' })]);
  assert.deepEqual(p.rows.map(r => r.status), ['ready', 'done']);
});

test('blocks an unknown ID, a doubled ID, a shared seat and a two-class jump', () => {
  const p = plan([sheet('IV-A', row('9', 1, 'A', 'No One', 'A', 1), row('1', 1, 'A', 'Rafi', 'A', 2), row('1', 1, 'A', 'Rafi', 'A', 3), row('2', 1, 'A', 'Nila', 'A', 4), row('3', 2, 'A', 'Sami', 'A', 4), row('4', 2, 'A', 'Tuli', 'A', 5))],
    [st('1', 'Rafi', 'Three', 'A', 1), st('2', 'Nila', 'Three', 'A', 1), st('3', 'Sami', 'Three', 'A', 2), st('4', 'Tuli', 'One', 'A', 2)]);
  assert.deepEqual(p.rows.map(r => r.status), Array(6).fill('blocked'));
});

test('a shifted ID column is matched back by name and old seat, and left unticked', () => {
  const p = plan([sheet('KG-A', row('2', 1, 'A', 'Rafi Ahmed', 'A', 1), row('1', 2, 'A', 'Nila Das', 'A', 2))],
    [st('1', 'RAFI AHMED', 'Nursery', 'A', 1), st('2', 'NILA DAS', 'Nursery', 'A', 2)]);
  assert.deepEqual(p.rows.map(r => [r.sid, r.listedSid, r.status]), [['1', '2', 'check'], ['2', '1', 'check']]);
});

test('college keeps its session; unlisted classmates are reported', () => {
  const p = plan([sheet('XII-A', row('1', 1, 'A', 'Rafi', 'A', 1))],
    [st('1', 'Rafi', 'Eleven', 'A', 1, { session: '2026-2027' }), st('2', 'Nila', 'Eleven', 'A', 2, { session: '2026-2027' })]);
  assert.equal(p.rows[0].to.session, '2026-2027');
  assert.deepEqual(p.notListed.map(s => s.sid), ['2']);
});
