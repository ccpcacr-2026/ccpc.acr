import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFiles, memberList, parseAnswer, prompt } from '../lib/committee-import.mjs';

const staff = [{ id: 'T1', name: 'Md. Alpha', designation: 'Lecturer' }, { id: 'T2', name: 'Beta Khan', designation: 'Teacher' }, { id: 'T3', name: 'Gamma', designation: '' }];

test('only PDFs and pictures within the size limit are sent', () => {
  assert.equal(checkFiles([{ type: 'application/pdf', data: 'aGVsbG8=' }]), '');
  assert.match(checkFiles([]), /Choose/);
  assert.match(checkFiles([{ type: 'text/html', data: 'aGVsbG8=' }]), /Only PDF/);
  assert.match(checkFiles([{ type: 'image/png', data: 'A'.repeat(10 * 1024 * 1024) }]), /too big/);
});

test('the AI is given names by line number, not staff ids', () => {
  const p = prompt(staff);
  assert.ok(p.includes('1 | Md. Alpha |  | Lecturer'));
  assert.ok(!p.includes('T1'));
});

test('a Bangla name matches through its English spelling, and existing committees are given to the AI', () => {
  const out = parseAnswer(JSON.stringify({ committees: [{ committee_name: 'Sports', members: [{ name: 'গামা', name_en: 'Gamma', position: 'head' }] }] }), staff);
  assert.deepEqual([out[0].members[0].id, out[0].members[0].check], ['T3', false]);
  assert.ok(prompt(staff, [{ committee_name: 'Discipline Committee', sub_committee: null }]).includes('Discipline Committee | '));
});

test('the answer is matched to staff, head first, repeats dropped', () => {
  const out = parseAnswer(JSON.stringify({ committees: [{ committee_name: 'Sports', sub_committee: '', date: 'soon', members: [
    { name: 'বিটা', position: 'member', staff_no: 2, sure: false },
    { name: 'Md Alpha', position: 'head', staff_no: 0 },
    { name: 'Md. Alpha', position: 'member', staff_no: 1 },
    { name: 'Nobody Known', position: 'member', staff_no: 99 },
  ] }, { committee_name: '', members: [] }] }), staff);
  assert.equal(out.length, 1);
  assert.equal(out[0].date, '');
  assert.deepEqual(out[0].members.map(m => [m.id, m.head, m.check]), [['T1', true, false], ['T2', false, true], ['', false, false]]);
  assert.equal(parseAnswer('not json', staff), null);
});

test('namesakes are told apart by designation, and two people never share one staff entry', () => {
  const two = [{ id: 'A', name: 'Delta', designation: 'Lecturer' }, { id: 'B', name: 'Delta', designation: 'Teacher' }];
  const read = members => parseAnswer(JSON.stringify({ committees: [{ committee_name: 'X', members }] }), two)[0].members;
  assert.equal(read([{ name: 'Delta', designation: 'Teacher', staff_no: 1, sure: true }])[0].id, 'B');
  assert.deepEqual(read([{ name: 'ডেল্টা', staff_no: 1, sure: true }, { name: 'ডেলটা', staff_no: 1, sure: true }]).map(m => m.id), ['A', '']);
});

test('a Bangla name saved in the profile matches by itself', () => {
  const m = parseAnswer(JSON.stringify({ committees: [{ committee_name: 'X', members: [{ name: 'আলফা' }] }] }), [{ id: 'Z', name: 'Alpha', bangla: 'আলফা' }])[0].members[0];
  assert.deepEqual([m.id, m.check], ['Z', false]);
});

const nameOf = id => id;
const old = [{ user_id: 'T1', role: 'chairman', name: 'a' }, { user_id: 'T2', role: 'member', name: 'b', is_sorter: true }];

test('adding keeps everyone and their settings, and can move the chairman', () => {
  const list = memberList(old, ['T3'], 'T2', 'add', nameOf);
  assert.deepEqual(list.map(m => [m.user_id, m.role]), [['T2', 'chairman'], ['T1', 'member'], ['T3', 'member']]);
  assert.equal(list[0].is_sorter, true);
});

test('replacing keeps only the reviewed people', () => {
  assert.deepEqual(memberList(old, ['T2', 'T3'], 'T3', 'replace', nameOf).map(m => m.user_id), ['T3', 'T2']);
});

test('without a chairman in the file the present one stays first', () => {
  assert.deepEqual(memberList(old, ['T3'], '', 'add', nameOf).map(m => [m.user_id, m.role])[0], ['T1', 'chairman']);
});
