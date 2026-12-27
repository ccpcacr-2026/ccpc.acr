import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarsFor, examName } from '../lib/term-from-calendar.mjs';

const ev = (event_date, title) => ({ event_date, title });
const events = [
  ev('2027-03-30', 'CT-1 (I to IX) Starts'), ev('2027-04-07', 'CT-1 (I to IX) Ends'),
  ev('2027-04-21', 'Class-X 1st Term Exam Starts'), ev('2027-05-11', 'Class-X 1st Term Exam Ends'),
  ev('2027-06-22', 'Class (Nur-IX) Half-Yearly Exam Starts'), ev('2027-07-12', 'Class (Nur-IX) Half-Yearly Exam Ends'),
  ev('2027-07-22', 'Class (Nur-IX) Half-Yearly Exam Result Publication'),
  ev('2027-07-25', 'Class X Pre-Test Exam Starts'), ev('2027-08-17', 'Class X Pre-Test Exam Ends'),
  ev('2027-08-29', '2nd CT of Class I-IX Starts'), ev('2027-09-06', '2nd CT of Class I-IX Ends'),
  ev('2027-10-17', 'Class-X Test Exam Starts'), ev('2027-11-03', 'Class-X Test Exam Ends'),
  ev('2027-11-15', 'Class Nur-IX Annual Exam Starts'), ev('2027-12-06', 'Class Nur-IX Annual Exam Ends'),
];

test('exam names', () => {
  assert.deepEqual(['SSC Model Test Class X', 'Class X Pre-Test Exam', '2nd CT of Class I-IX', '2nd Monthly Test Class - XI'].map(examName), ['Model Test', 'Pre-Test', 'CT-2', null]);
});

test('each set of classes gets its own terms', () => {
  const cals = calendarsFor(events, ['NUR.', 'KG', 'One', 'VI', 'IX', 'X', 'XI'], '2027');
  assert.deepEqual(cals.map(c => [c.classes, c.terms.map(t => t.name)]), [
    [['NUR.', 'KG'], ['Half Yearly', 'Yearly']],
    [['One', 'VI', 'IX'], ['CT-1', 'Half Yearly', 'CT-2', 'Yearly']],
    [['X'], ['1st Term', 'Pre-Test', 'Test']],
  ]);
  const t = cals[1].terms;
  assert.deepEqual([t[0].start_date, t[0].end_date, t[1].start_date, t[1].end_date], ['2027-01-01', '2027-03-29', '2027-04-08', '2027-06-21']);
  assert.deepEqual(calendarsFor(events, ['VI'], '2028'), []);
});
