import test from 'node:test';
import assert from 'node:assert/strict';
import { canRun, chainOf, houseOf, isChairman, isHelper, isTeaching, parseRolls, pointsOf, tally } from '../lib/house-events.mjs';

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

test('house totals from competitions only, with students of no house counted apart', () => {
  const t = tally([comp, { id: 2, kind: 'event', points_participation: 5 }], [
    { node_id: 1, house: 'Nazrul', position: 1, status: 'selected' },
    { node_id: 1, house: 'Jahangir', position: 2, status: 'selected' },
    { node_id: 1, house: 'Jahangir', position: 3, status: 'selected' },
    { node_id: 1, house: '--', position: 3, status: 'selected' },
    { node_id: 1, house: 'Nazrul', status: 'listed' },
    { node_id: 1, house: 'Nazrul', status: 'reserve' },
    { node_id: 2, house: 'Jahangir', status: 'listed' },
  ]);
  assert.deepEqual(t.houses.map(h => [h.house, h.points]), [['Nazrul', 3.5], ['Jahangir', 3]]);
  assert.equal(t.noHouse, 1);
});

test('the items above one are found, and a loop does not run for ever', () => {
  const a = { id: 1, parent_id: null }, b = { id: 2, parent_id: 1 };
  assert.deepEqual(chainOf(new Map([[1, a], [2, b]]), b).map(n => n.id), [2, 1]);
  a.parent_id = 2;
  assert.equal(chainOf(new Map([[1, a], [2, b]]), b).length, 2);
});
