import test from 'node:test';
import assert from 'node:assert/strict';
import { computeResultGroups } from '../lib/result-groups.mjs';

const scales = [
  { letter_grade: 'A+', min_mark: 80, max_mark: 100, gp: 5 }, { letter_grade: 'A', min_mark: 70, max_mark: 79.99, gp: 4 },
  { letter_grade: 'A-', min_mark: 60, max_mark: 69.99, gp: 3.5 }, { letter_grade: 'B', min_mark: 50, max_mark: 59.99, gp: 3 },
  { letter_grade: 'C', min_mark: 45, max_mark: 49.99, gp: 2 }, { letter_grade: 'F', min_mark: 0, max_mark: 44.99, gp: 0 },
];
const gradeFor = (sc, pct) => sc.find(s => pct >= s.min_mark && pct <= s.max_mark) || null;

// One exam's figures for a subject: CT (own exam, 20) and the written exam (raw 100 at 80%).
const ct = n => ({ final: n, full: 20, pass: true, pass_needed: 6.6, raw: n, raw_full: 20, parts: { CT: n }, part_full: { CT: 20 }, part_conv: { CT: n } });
const wr = (mcq, cq) => { const raw = mcq + cq; return { final: raw * 0.8, full: 80, pass: true, pass_needed: 26.4, raw, raw_full: 100, parts: { MCQ: mcq, CQ: cq }, part_full: { MCQ: 30, CQ: 70 }, part_conv: { MCQ: mcq * 0.8, CQ: cq * 0.8 } }; };

// Bangla 1st Paper from the printed Annual sheet: Half Yearly 14 + (21+59) and Annual 17 + (23+59).
const banglaSources = [ct(14), wr(21, 59), ct(17), wr(23, 59)];
const mk = (id, name, sources) => [id, { final: 0, full: 100, pass: true, sources }];

test('block totals add the CT exam and the written exam', () => {
  const subjects = [{ id: 1, name: 'Bangla 1st Paper' }];
  const results = [{ student_id: 'a', info: { section: 'D' }, subjects: Object.fromEntries([mk(1, 'b', banglaSources)]) }];
  computeResultGroups({ results, subjects, groups: [{ label: 'Half Yearly', sources: [0, 1] }, { label: 'Annual', sources: [2, 3] }, { label: 'Aggregated', of: [0, 1] }], scales, gradeFor });
  const g = results[0].subjects[1].grp;
  assert.equal(Math.round(g[0].final * 100) / 100, 78);
  assert.equal(Math.round(g[1].final * 100) / 100, 82.6);
  assert.equal(g[0].grade, 'A'); assert.equal(g[1].grade, 'A+'); assert.equal(g[1].gp, 5);
});

test('the aggregated block averages each part, as printed', () => {
  const subjects = [{ id: 1, name: 'Bangla 1st Paper' }];
  const results = [{ student_id: 'a', info: {}, subjects: Object.fromEntries([mk(1, 'b', banglaSources)]) }];
  computeResultGroups({ results, subjects, groups: [{ sources: [0, 1] }, { sources: [2, 3] }, { label: 'Aggregated', of: [0, 1] }], scales, gradeFor });
  const a = results[0].subjects[1].grp[2];
  assert.equal(a.part_conv.CT, 15.5);
  assert.equal(a.part_conv.MCQ, 17.6);
  assert.equal(a.part_conv.CQ, 47.2);
  assert.equal(Math.round(a.final * 100) / 100, 80.3);
  assert.equal(a.grade, 'A+');
});

test('a subject left out of the GPA is left out of the total, and 1st + 2nd papers count once', () => {
  const subjects = [{ id: 1, name: 'Bangla 1st Paper' }, { id: 2, name: 'Bangla 2nd Paper' }, { id: 3, name: 'Arts and Crafts' }];
  const sv = (f, full) => ({ final: 0, full, pass: true, sources: [{ final: f, full, pass: true, pass_needed: full * 0.33, raw: f, raw_full: full, parts: {}, part_full: {}, part_conv: {} }] });
  const results = [{ student_id: 'a', info: {}, subjects: { 1: sv(78, 100), 2: sv(39, 50), 3: sv(26, 50) } }];
  computeResultGroups({ results, subjects, groups: [{ label: 'HY', sources: [0] }], scales, gradeFor, excludeNames: ['arts and crafts'] });
  const t = results[0].grp[0];
  assert.equal(t.total, 117);            // Arts and Crafts is not in the total
  assert.equal(t.gpa_subjects, 1);       // Bangla 1st + 2nd = one subject
  assert.equal(t.gp_total, 4);           // 117 / 150 = 78% -> A -> 4.00
  assert.equal(t.gpa, 4);
  assert.equal(results[0].subjects[3].grp[0].grade, 'B'); // still printed with its own grade
});

test('positions and highest marks are worked out per group', () => {
  const subjects = [{ id: 1, name: 'Maths' }];
  const s = f => ({ final: 0, full: 100, pass: true, sources: [{ final: f, full: 100, pass: true, pass_needed: 33, raw: f, raw_full: 100, parts: {}, part_full: {}, part_conv: {} }] });
  const results = [
    { student_id: 'a', info: { section: 'A' }, subjects: { 1: s(60) } },
    { student_id: 'b', info: { section: 'A' }, subjects: { 1: s(90) } },
    { student_id: 'c', info: { section: 'B' }, subjects: { 1: s(75) } },
  ];
  computeResultGroups({ results, subjects, groups: [{ label: 'HY', sources: [0] }], scales, gradeFor });
  assert.deepEqual(results.map(r => r.grp[0].position), [3, 1, 2]);
  assert.deepEqual(results.map(r => r.grp[0].section_position), [2, 1, 1]);
  assert.equal(results[0].subjects[1].grp[0].highest, 90);
});

test('a failed subject gives F and no grade point', () => {
  const subjects = [{ id: 1, name: 'Maths' }];
  const results = [{ student_id: 'a', info: {}, subjects: { 1: { final: 0, full: 100, pass: false, sources: [{ final: 20, full: 100, pass: false, pass_needed: 33, raw: 20, raw_full: 100, parts: {}, part_full: {}, part_conv: {} }] } } }];
  computeResultGroups({ results, subjects, groups: [{ sources: [0] }], scales, gradeFor });
  assert.equal(results[0].subjects[1].grp[0].grade, 'F');
  assert.equal(results[0].grp[0].gpa, 0);
  assert.equal(results[0].grp[0].letter_grade, 'F');
});
