import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Loads the exam admin page the way a browser would and drives the "New exam" screen
// with a tiny fake page, so a broken script or a wrong request body shows up here.
function makeHost() {
  const handlers = {};
  return {
    innerHTML: '', _handlers: handlers,
    addEventListener(t, fn) { (handlers[t] = handlers[t] || []).push(fn); },
    querySelector() { return null; }, querySelectorAll() { return []; },
  };
}
function load() {
  const code = fs.readFileSync(new URL('../public/js/exam-admin.js', import.meta.url), 'utf8');
  const doc = { createElement: () => ({}), head: { appendChild() {} } };
  const ctx = { window: {}, document: doc, console };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx.window.CCPC_EXAMADMIN;
}
const info = {
  result: 'success', year: '2026',
  terms: [{ id: 1, name: 'Half Yearly Exam 2026', academic_year: '2026' }],
  exam_patterns: [{ id: 4, name: 'CT', active_component_type_ids: ['1'] }],
  parts: [{ id: 1, name: 'CT' }, { id: 5, name: 'CQ' }],
  classes: [{ id: 27, label: 'Six', students: 40, level: 'School' }, { id: 28, label: 'Seven', students: 38, level: 'School' }],
  previous: [{ term_id: 1, name: 'CT-1 2026', exam_pattern_id: 4, pattern_ids: [27, 28] }],
};

test('the exam admin script loads and offers open()', () => {
  assert.equal(typeof load().open, 'function');
});

test('New exam sends the name, classes and parts that were ticked', async () => {
  const api = load();
  const calls = [];
  const host = makeHost();
  const B = {
    api: async (a, p) => { calls.push([a, p]); if (a === 'get_exam_readiness') return { result: 'success', groups: [] }; if (a === 'get_exam_wizard_info') return info; if (a === 'create_exam_easy') return { result: 'success', created: 2, skipped: 0 }; return { result: 'success' }; },
    toast() {}, tabs: () => '', applyLook() {}, goto() {}, openSheet() {},
  };
  await api.open(host, B, 'exams');
  const click = async attrs => {
    const btn = { dataset: attrs, closest: () => btn };
    for (const fn of host._handlers.click) await fn({ target: btn });
  };
  const change = async (attrs, value) => {
    const el = { dataset: attrs, value };
    for (const fn of host._handlers.change) await fn({ target: el });
  };
  await click({ x: 'new' });
  await change({ x: 'like' }, '0');                         // copy classes + parts from CT-1 2026
  await click({ x: 'nm', v: 'CT-2' });                      // name chip
  await click({ x: 'part', id: '5' });                      // also tick CQ
  await click({ x: 'create' });
  const made = calls.find(c => c[0] === 'create_exam_easy');
  assert.ok(made, 'create_exam_easy was called');
  const body = JSON.parse(JSON.stringify(made[1]));
  assert.equal(body.name, 'CT-2 2026');
  assert.deepEqual(body.pattern_ids.sort(), [27, 28]);
  assert.deepEqual(body.part_ids.sort((a, b) => a - b), [1, 5]);
  assert.equal(body.entry, 'now');
  // CT-2 belongs to the annual period; none exists for 2026, so it is created by name
  assert.equal(body.new_term.name, 'Annual Exam 2026');
});
