import test from 'node:test';
import assert from 'node:assert/strict';
import { _powers, POWERS, DEFAULTS } from '../lib/feed-core.mjs';

const { has, cleanSettings } = _powers;
const staff = (id, roles, powers) => ({ id, kind: 'staff', isAdmin: false, roles, settings: { powers } });

test('an Admin has every power, a student none', () => {
  assert.ok(POWERS.every(([k]) => has({ isAdmin: true, kind: 'staff', roles: [], settings: {} }, k)));
  assert.equal(has({ id: 'student:1', kind: 'student', isAdmin: false, roles: [], settings: { powers: { pin: { levels: ['Staff'], people: [] } } } }, 'pin'), false);
});

test('a power goes to a role, to all staff, or to a named person', () => {
  const powers = { pin: { levels: ['VP'], people: [] }, publish: { levels: ['Staff'], people: [] }, block: { levels: [], people: ['77'] } };
  assert.equal(has(staff('1', ['VP'], powers), 'pin'), true);
  assert.equal(has(staff('1', ['Cord'], powers), 'pin'), false);
  assert.equal(has(staff('1', [], powers), 'publish'), true);
  assert.equal(has(staff('77', [], powers), 'block'), true);
  assert.equal(has(staff('78', [], powers), 'block'), false);
  assert.equal(has(staff('1', ['VP'], {}), 'reports'), false);
});

test('the saved powers are cleaned', () => {
  const out = cleanSettings({ powers: { pin: { levels: ['VP', 'Student', 'VP'], people: ['5', 'student:9', 5] }, bogus: { levels: ['HR'] } } }, { ...DEFAULTS });
  assert.deepEqual(out.powers.pin, { levels: ['VP'], people: ['5'] });
  assert.equal(out.powers.bogus, undefined);
  assert.deepEqual(out.powers.controls, { levels: [], people: [] });
});

import { _audience } from '../lib/feed-core.mjs';
test('the Class room is open to every teacher, the main feed is not', () => {
  const post = { author_id: '9', audience: { mode: 'selective', classes: [{ class: '6', section: 'A' }], clubs: [], staff: false, people: [] } };
  const teacher = { id: '5', kind: 'staff', isAdmin: false, roles: [] }, ctx = { mine: [], clubOk: () => false };
  assert.equal(_audience.mayView(teacher, post, ctx), false);
  assert.equal(_audience.mayView(teacher, post, ctx, true), true);
  const student = { id: 'student:1', kind: 'student', isAdmin: false, roles: [] };
  assert.equal(_audience.mayView(student, post, { mine: [{ class: '7', section: 'a' }], clubOk: () => false }, true), false);
  assert.equal(_audience.mayView(student, post, { mine: [{ class: '6', section: 'a' }], clubOk: () => false }, true), true);
});
