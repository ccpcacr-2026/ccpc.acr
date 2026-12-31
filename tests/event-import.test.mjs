import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_DEPTH, parseAnswer, prompt } from '../lib/event-import.mjs';

const staff = [{ id: 'T1', name: 'Md. Abdul Karim', bangla: 'মোঃ আব্দুল করিম', designation: 'Lecturer' }, { id: 'T2', name: 'Rina Akter', bangla: '', designation: 'Senior Teacher' }];

test('the question carries the staff, the committees there are and how to match them', () => {
  const q = prompt(staff, [{ committee_name: 'Sports Committee', sub_committee: '' }], '2027-01-01');
  assert.match(q, /Sports Committee \| /);
  assert.match(q, /1 \| Md\. Abdul Karim \| মোঃ আব্দুল করিম \| Lecturer/);
  assert.match(q, /staff_no is the number/);
  assert.match(q, /today is 2027-01-01/);
});

test('the tree comes back parents first, with committees joined up and inherited', () => {
  const r = parseAnswer(JSON.stringify({
    committees: [
      { committee_name: 'Sports Committee', sub_committee: '', members: [{ name: 'মোঃ আব্দুল করিম', staff_no: 0, position: 'head' }] },
      { committee_name: 'Sports Committee', sub_committee: '', members: [{ name: 'Rina Akter', staff_no: 2 }] },
    ],
    items: [{ kind: 'event', name: 'Annual Sports', committee_name: 'Sports Committee', date: '2027-02-01', children: [
      { kind: 'competition', name: '100m race', points_first: 5, children: [] },
      { kind: 'event', name: 'March past', committee_name: 'Discipline Committee', sub_committee: '', children: [{ kind: 'competition', name: 'Best platoon' }] },
    ] }, { name: 'Closing', date: 'soon' }],
  }), staff);
  assert.deepEqual(r.committees.map(c => [c.name, c.members.map(m => m.id)]), [['Sports Committee', ['T1', 'T2']], ['Discipline Committee', []]]);
  assert.deepEqual(r.items.map(i => [i.name, i.parent, i.depth, i.committee]), [
    ['Annual Sports', -1, 0, 0], ['100m race', 0, 1, 0], ['March past', 0, 1, 1], ['Best platoon', 2, 2, 1], ['Closing', -1, 0, -1],
  ]);
  assert.deepEqual(r.items[1].points, [5, null, null]);
  assert.equal(r.items[4].kind, 'event');
  assert.equal(r.items[4].date, '');
});

test('nonsense is refused and very deep nesting stops at the limit', () => {
  assert.equal(parseAnswer('not json', staff), null);
  assert.equal(parseAnswer('{"committees":[]}', staff), null);
  let child = { name: 'L9' };
  for (let i = 8; i > 0; i--) child = { name: `L${i}`, children: [child] };
  const r = parseAnswer(JSON.stringify({ items: [child] }), staff);
  assert.equal(r.items.length, 9);
  assert.equal(Math.max(...r.items.map(i => i.depth)), MAX_DEPTH - 1);
});

test('a heading takes the first day inside it, and what has no day takes its heading\'s', () => {
  const r = parseAnswer(JSON.stringify({ items: [{ name: 'Week', children: [{ name: 'Day 2', date: '2027-02-04' }, { name: 'Day 1', date: '2027-02-03', children: [{ name: 'Race' }] }] }, { name: 'Alone' }] }), staff);
  assert.deepEqual(r.items.map(i => i.date), ['2027-02-03', '2027-02-04', '2027-02-03', '2027-02-03', '']);
});
