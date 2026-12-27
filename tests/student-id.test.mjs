import test from 'node:test';
import assert from 'node:assert/strict';
import { assignIds, examYear, idPrefix } from '../lib/student-id.mjs';

test('the batch year is counted from the admitted session', () => {
  assert.deepEqual(['Nursery', 'KG', 'One', 'Seven', 'Ten'].map(c => examYear('2026', c)), [2038, 2037, 2036, 2030, 2027]);
  assert.equal(examYear('2025-2026', 'Eleven'), 2027);
  assert.equal(examYear('2026-2027', 'Twelve'), 2027);
  assert.equal(examYear('', 'Seven'), null);
});

test('wing, version and category digits', () => {
  assert.equal(idPrefix({ class: 'Seven', version: 'Bangla Version', student_category: 'army', session: '2026' }).prefix, '2030111');
  assert.equal(idPrefix({ class: 'class eleven', version: 'English', student_category: 'Civil', session: '2026-2027' }).prefix, '2028224');
  assert.deepEqual(idPrefix({ class: 'BBA Prof.', version: '', session: '2026' }).missing, ['class (Nursery to Twelve)', 'version', 'category']);
});

const child = (line, student_name, extra = {}) => ({ line, student_name, class: 'One', version: 'English', student_category: 'Civil', session: '2027', ...extra });

test('serials continue after the taken IDs, per first seven digits', () => {
  const r = assignIds([child(2, 'A'), child(3, 'B'), child(4, 'C', { student_category: 'Army' })], ['2037124007', '2037124002', '2037114099']);
  assert.deepEqual(r.assigned.map(s => s.student_id), ['2037124008', '2037124009', '2037121001']);
  assert.deepEqual(r.problems, []);
});

test('the same child is not added twice and missing details are reported', () => {
  const r = assignIds(
    [child(2, 'Old  Child'), child(3, 'New Child', { fathers_name: 'F' }), child(4, 'new child', { fathers_name: 'F' }), child(5, 'New Child', { fathers_name: 'G' }), child(6, 'X', { version: '' })],
    [], [{ student_id: '2037124001', student_name: 'old child', class: 'One', session: '2027' }]);
  assert.deepEqual(r.assigned.map(s => s.line), [3, 5]);
  assert.equal(r.problems.length, 3);
});
