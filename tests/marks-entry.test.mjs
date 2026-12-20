// The Excel round trip of the Marks Entry page: a sheet is written the way a teacher
// downloads it, filled in, read back, and compared with what is saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

const ctx = { window: {}, document: {}, localStorage: {}, console };
ctx.window.matchMedia = () => ({ matches: false });
ctx.window.window = ctx.window;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../public/js/marks-entry.js', import.meta.url), 'utf8'), ctx);
const T = ctx.window.CCPC_MARKS._test;
const plain = x => JSON.parse(JSON.stringify(x)); // results are built inside a vm, so compare them as plain data

const sheet = () => ({
  exam_id: 7, subject_id: 3, class: 'Six', section: 'A', exam_name: 'Half Yearly', class_label: 'Class Six', subject_name: 'Bangla', locked: false,
  parts: [{ id: 1, name: 'CT', full: 20, pass: 7, open: true }, { id: 2, name: 'CQ', full: 60, pass: 20, open: true }],
  roster: [
    { student_id: '1001', roll: 1, student_name: 'Rahim', photo: '', marks: { 1: 15 } },
    { student_id: '1002', roll: 2, student_name: 'করিম', photo: '', marks: {} },
    { student_id: '1003', roll: 3, student_name: 'Salma', photo: '', marks: { 1: 9, 2: 33 } },
  ],
});
// what Excel hands back after the teacher edits the downloaded sheet
const roundTrip = (sh, edit) => {
  const ws = T.buildWorksheet(XLSX, sh, false);
  edit(ws);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'S');
  const back = XLSX.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  return XLSX.utils.sheet_to_json(back.Sheets.S, { header: 1, defval: '', raw: true });
};
const set = (ws, ref, v) => { ws[ref] = typeof v === 'number' ? { t: 'n', v } : { t: 's', v }; };

test('an untouched download changes nothing', () => {
  const sh = sheet();
  const c = T.compareRows(roundTrip(sh, () => {}), sh);
  assert.equal(c.changes.length, 0);
  assert.equal(c.problems.length, 0);
  assert.equal(c.same, 3);          // 15, 9 and 33 are unchanged
  assert.equal(c.clears.length, 0);
});

test('typed marks become changes, with the old value kept for the preview', () => {
  const sh = sheet();
  const rows = roundTrip(sh, ws => { set(ws, 'E6', 40); set(ws, 'D7', 18); set(ws, 'D8', 12); });
  const c = T.compareRows(rows, sh);
  assert.deepEqual(plain(c.changes.map(x => [x.stu.student_id, x.part.name, x.old, x.val])), [['1001', 'CQ', '', '40'], ['1002', 'CT', '', '18'], ['1003', 'CT', '9', '12']]);
});

test('a mark above the full marks is a problem, not a change', () => {
  const sh = sheet();
  const c = T.compareRows(roundTrip(sh, ws => set(ws, 'D7', 25)), sh);
  assert.equal(c.changes.length, 0);
  assert.match(c.problems[0], /করিম.*25.*Out of 20/);
});

test('an emptied box is only a clear when asked for; it never counts as a change', () => {
  const sh = sheet();
  const c = T.compareRows(roundTrip(sh, ws => { delete ws.D8; }), sh);
  assert.equal(c.changes.length, 0);
  assert.deepEqual(plain(c.clears.map(x => [x.stu.student_id, x.part.name, x.old])), [['1003', 'CT', '9']]);
});

test('Bangla digits and commas are read as numbers', () => {
  assert.equal(T.ascii('১৮'), '18');
  assert.equal(T.ascii('১২,৫'), '12.5');
  assert.equal(T.checkVal({ full: 20 }, T.ascii('১৮')), '');
});

test('a row whose ID is not in the section is reported', () => {
  const sh = sheet();
  const rows = roundTrip(sh, ws => set(ws, 'A7', '9999'));
  const c = T.compareRows(rows, sh);
  assert.match(c.problems[0], /9999.*not in this section/);
});

test('roll is the fallback when the ID cell is empty', () => {
  const sh = sheet();
  const rows = roundTrip(sh, ws => { set(ws, 'A7', ''); set(ws, 'D7', 11); });
  const c = T.compareRows(rows, sh);
  assert.deepEqual(plain(c.changes.map(x => [x.stu.student_id, x.val])), [['1002', '11']]);
});

test('a file with no ID heading is refused with a reason', () => {
  const c = T.compareRows([['a', 'b'], [1, 2]], sheet());
  assert.match(c.problems[0], /ID column/);
});
