import test from 'node:test';
import assert from 'node:assert/strict';
import { canRun, houseOf, isChairman, isHelper, isTeaching, parseRolls, pointsOf, tally } from '../lib/house-events.mjs';

const comp = { id: 1, points_first: 3, points_second: 2, points_third: 1, points_participation: 0.5 };

test('house names: dashes and blanks are no house', () => {
  assert.equal(houseOf(' Nazrul '), 'Nazrul');
  for (const v of ['--', '', null, 'null']) assert.equal(houseOf(v), '');
});

test('a non-teaching user is not a teacher by membership; the chairman is known', () => {
  assert.ok(isTeaching(['Teacher', 'Cord'], ''));
  assert.ok(isTeaching(['Staff'], 'Teaching'));
  assert.ok(!isTeaching(['Staff'], 'Non-Teaching'));
  const rows = [{ committee_name: 'A', sub_committee: '', members_list: [{ user_id: '1' }, { user_id: '2' }] }, { committee_name: 'A', sub_committee: 'B', members_list: [{ user_id: '3' }] }];
  assert.ok(isChairman(rows, rows[1], '3') && isChairman(rows, rows[1], '1'));
  assert.ok(!isChairman(rows, rows[1], '2'));
});

test('only the people the committee added are helpers', () => {
  assert.ok(isHelper({ helpers: ['7'] }, 7));
  assert.ok(!isHelper({ helpers: ['7'] }, '8'));
  assert.ok(!isHelper({}, '7'));
});

test('rolls are read from free text', () => {
  assert.deepEqual(parseRolls('3, 7 12,3'), [3, 7, 12]);
  assert.deepEqual(parseRolls(''), []);
});

test('places, participation and reserve', () => {
  assert.equal(pointsOf(comp, { position: 1, status: 'selected' }, true), 3);
  assert.equal(pointsOf(comp, { status: 'listed' }, true), 0.5);
  assert.equal(pointsOf(comp, { status: 'listed' }, false), 0);
  assert.equal(pointsOf(comp, { status: 'reserve' }, true), 0);
});

test('house totals, with students of no house counted apart', () => {
  const t = tally([comp], [{ id: 10, competition_id: 1 }, { id: 11, competition_id: 1 }], [
    { event_id: 10, house: 'Nazrul', position: 1, status: 'selected' },
    { event_id: 10, house: 'Jahangir', position: 2, status: 'selected' },
    { event_id: 10, house: 'Jahangir', position: 3, status: 'selected' },
    { event_id: 10, house: '--', position: 3, status: 'selected' },
    { event_id: 10, house: 'Nazrul', status: 'listed' },
    { event_id: 11, house: 'Jahangir', status: 'listed' },   // event not held yet
  ]);
  assert.deepEqual(t.houses.map(h => [h.house, h.points]), [['Nazrul', 3.5], ['Jahangir', 3]]);
  assert.equal(t.noHouse, 1);
});

test('members of a committee and of its main committee may run a sub-committee', () => {
  const all = [
    { committee_name: 'Cultural', sub_committee: null, members_list: [{ user_id: 'a' }] },
    { committee_name: 'Cultural', sub_committee: 'Music', members_list: [{ user_id: 'b' }] },
  ];
  assert.ok(canRun(all, all[1], 'a'));
  assert.ok(canRun(all, all[1], 'b'));
  assert.ok(!canRun(all, all[0], 'b'));
  assert.ok(!canRun(all, all[1], 'c'));
});
