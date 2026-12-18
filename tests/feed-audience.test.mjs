// Run: node --test tests/feed-audience.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { _audience } from '../lib/feed-core.mjs';
const { mayView, audienceLabel, isSelective } = _audience;

const post = (audience, author = 'A1') => ({ author_id: author, audience });
const student = { id: 'student:S1', kind: 'student', isAdmin: false, roles: [] };
const teacher = { id: 'T9', kind: 'staff', isAdmin: false, roles: ['Teacher'] };
const admin = { id: 'X', kind: 'staff', isAdmin: true, roles: ['Admin'] };
const ctx = (mine = [], clubs = []) => ({ mine, clubOk: n => clubs.some(c => c.club_id === n.club_id && (n.branch_id == null || c.branch_id === n.branch_id)) });

test('a post for the whole CCPC (or with no audience) is seen by everyone', () => {
  assert.equal(mayView(student, post(undefined), ctx()), true);
  assert.equal(mayView(student, post({ mode: 'ccpc' }), ctx()), true);
  assert.equal(isSelective(post({ mode: 'ccpc' })), false);
});
test('author and Admin always see their post', () => {
  const p = post({ mode: 'selective', classes: [{ class: 'Six', section: 'A' }] }, 'T9');
  assert.equal(mayView(teacher, p, ctx()), true);
  assert.equal(mayView(admin, p, ctx()), true);
  assert.equal(mayView(student, p, ctx()), false);
});
test('class and section: a whole class matches every section, a section only its own', () => {
  const whole = post({ mode: 'selective', classes: [{ class: 'Six', section: '' }] });
  const secA = post({ mode: 'selective', classes: [{ class: 'Six', section: 'A' }] });
  assert.equal(mayView(student, whole, ctx([{ class: 'six', section: 'b' }])), true);
  assert.equal(mayView(student, secA, ctx([{ class: 'six', section: 'b' }])), false);
  assert.equal(mayView(student, secA, ctx([{ class: 'six', section: 'a' }])), true);
  assert.equal(mayView(student, secA, ctx([{ class: 'seven', section: 'a' }])), false);
  assert.equal(mayView(teacher, secA, ctx([{ class: 'six', section: '' }])), true);   // class teacher of the whole class
});
test('staff flag is for staff only; chosen people see it; clubs follow membership', () => {
  assert.equal(mayView(teacher, post({ mode: 'selective', staff: true }), ctx()), true);
  assert.equal(mayView(student, post({ mode: 'selective', staff: true }), ctx()), false);
  assert.equal(mayView(student, post({ mode: 'selective', people: [{ id: 'student:S1', name: 'x' }] }), ctx()), true);
  assert.equal(mayView(teacher, post({ mode: 'selective', people: [{ id: 'student:S1' }] }), ctx()), false);
  const club = post({ mode: 'selective', clubs: [{ club_id: 5, branch_id: null, label: 'Science' }] });
  assert.equal(mayView(student, club, ctx([], [{ club_id: 5, branch_id: 2 }])), true);
  assert.equal(mayView(student, club, ctx([], [{ club_id: 6, branch_id: 2 }])), false);
});
test('the label says who it is for', () => {
  assert.equal(audienceLabel(undefined), 'CCPC');
  assert.equal(audienceLabel({ mode: 'selective', classes: [{ class: 'Six', section: 'A' }], staff: true, people: [{ id: 1 }, { id: 2 }] }), 'Class Six A, Staff, 2 people');
  assert.match(audienceLabel({ mode: 'selective', classes: [{ class: 'Six' }, { class: 'Seven' }, { class: 'Eight' }, { class: 'Nine' }] }), /\+1$/);
});
