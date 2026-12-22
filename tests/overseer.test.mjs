// Run: node --test tests/overseer.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { isOverseer, WORKING_ROLES } from '../lib/overseer.mjs';

test('a Principal with no working role is read-only', () => {
  assert.equal(isOverseer(['Principal']), true);
  assert.equal(isOverseer(['Principal', 'HR']), true);
});

test('any working role keeps the normal rights', () => {
  for (const r of WORKING_ROLES) assert.equal(isOverseer(['Principal', r]), false, r);
});

test('other people are not affected', () => {
  assert.equal(isOverseer(['Teacher']), false);
  assert.equal(isOverseer(['VP']), false);
  assert.equal(isOverseer([]), false);
  assert.equal(isOverseer(null), false);
});
