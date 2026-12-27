import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarSections } from '../lib/routine-sections.mjs';

const got = (roles, taught = []) => { const s = calendarSections(roles, taught); return s && [...s].sort(); };

test('a teacher sees the sections they teach', () => {
  assert.deepEqual(got(['Teacher'], ['school', 'school']), ['school']);
  assert.deepEqual(got(['Teacher'], ['college', 'honours']), ['college', 'honours']);
});
test('a section coordinator also sees that section', () => {
  assert.deepEqual(got(['Teacher', 'Cord', 'College Cord'], ['school']), ['college', 'school']);
});
test('leaders and unknown staff see everything', () => {
  for (const r of [['Admin'], ['Principal'], ['Teacher', 'Cord'], ['VP'], ['Staff']]) assert.equal(calendarSections(r, r[0] === 'Staff' ? [] : ['school']), null);
});
