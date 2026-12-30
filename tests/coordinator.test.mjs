import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canon, covers, splitRoutineClass, classSpellings } from '../lib/coordinator.mjs';

test('one class written in different ways', () => {
  assert.equal(canon('VI'), 'six'); assert.equal(canon('Class Four'), 'four'); assert.equal(canon('NUR.'), 'nursery');
});
test('covers by class and section', () => {
  const a = [{ class: 'Six', section: 'A' }, { class: 'Nine', section: '' }];
  assert.ok(covers(a, 'VI', 'A')); assert.ok(!covers(a, 'Six', 'B')); assert.ok(covers(a, 'Six', ''));
  assert.ok(covers(a, 'Nine-Ten')); assert.ok(covers(a, 'IX', 'BS-EV')); assert.ok(!covers(a, 'Seven'));
  assert.ok(covers([{ class: 'Nine', section: 'BS-E' }], 'IX', 'BS-EV'));
});
test('routine names and spellings', () => {
  assert.deepEqual(splitRoutineClass('IX-BS-EV'), { grade: 'IX', section: 'BS-EV' });
  assert.ok(classSpellings([{ class: 'Nine' }]).includes('Nine-Ten'));
});
