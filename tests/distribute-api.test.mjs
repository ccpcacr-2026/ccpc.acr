// Run: node --test tests/distribute-api.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../lib/distribute-api.mjs';
import { makeDb } from './fake-db.mjs';
import { splitByTerm } from '../lib/distribute-syllabus.mjs';

const who = (id, roles) => ({ id, roles, isAdmin: roles.includes('Admin'), has: list => roles.some(r => list.includes(r)) });
const T10 = who('10', ['Teacher']), T11 = who('11', ['Teacher']), T12 = who('12', ['Teacher']), CORD = who('1', ['Cord', 'Teacher']);
const slot = (class_name, grade, version, day, period, ids, shorts, subject) => ({ class_name, grade, version, day_of_week: day, period_label: period, teacher_ids: ids, teacher_shortnames: shorts, subject, section: 'school' });

function setup(todayStr = '2027-01-01', opts = {}) {
  const rs = [];
  for (let d = 0; d <= 4; d++) rs.push(slot('VI-A', 'VI', 'A', d, '1st', ['10'], ['AB'], 'Math'));          // Sun..Thu
  for (const d of [0, 2]) rs.push(slot('VI-B', 'VI', 'B', d, '2nd', ['11'], ['CD'], 'Math'));
  rs.push(slot('VI-A', 'VI', 'A', 1, '2nd', ['12'], ['EF'], 'Science'));
  rs.push(slot('VII-A', 'VII', 'A', 0, '3rd', ['10', '12'], ['AB', 'EF'], 'Islam/Hindu'));
  const lect = n => Array.from({ length: n }, (_, i) => ({ lecture_number: i + 1, topic: 'Topic ' + (i + 1) }));
  const db = makeDb({
    routine_slots: rs,
    users_profile: [{ teacher_id: '10', full_name: 'Teacher Ten', shortname: 'AB' }, { teacher_id: '11', full_name: 'Teacher Eleven', shortname: 'CD' }, { teacher_id: '12', full_name: 'Teacher Twelve', shortname: 'EF' }],
    calendar_events: [{ id: 1, event_type: 'holiday', event_date: '2027-01-10', end_date: null, audience: { mode: 'all' }, is_observance: false },
      { id: 2, event_type: 'holiday', event_date: '2027-01-11', end_date: null, audience: { mode: 'all' }, is_observance: true }],
    lesson_curricula: [{ id: 1, class_name: 'Six', subject: 'Mathematics', version: 'English Version', chapter: 'Chapter 1', lectures: lect(3) },
      { id: 2, class_name: 'Six', subject: 'Mathematics', version: 'English Version', chapter: 'Chapter 2', lectures: lect(4) },
      { id: 3, class_name: 'Six', subject: 'Mathematics', version: 'English Version', chapter: 'Chapter 3', lectures: lect(3) }],
    app_users: [{ user_id: '1', role: 'Teacher,Cord' }, { user_id: '10', role: 'Teacher' }, { user_id: '11', role: 'Teacher' }],
    lesson_plans: [], routine_adjustment_days: [], routine_adjustments: [], notifications: [], ai_user_rules: [], ai_settings: [], ai_usage: [],
    students_data: [{ student_id: 'S1', student_name: 'Rahim', class: 'Six', section: 'A' }, { student_id: 'S2', student_name: 'Karim', class: 'Six', section: 'B' }],
  });
  const clock = { d: todayStr };
  const api = createApi(db.sb, { now: () => clock.d, askAi: opts.askAi });
  return { db, api, clock, run: (a, p, w) => api.run(a, p, w) };
}
async function approve(t, keep = () => true, grade = 'VI', part = 'Math', session = '2027') {
  const s = await t.run('syllabus_get', { grade, subject_part: part, session }, CORD);
  const items = s.items.map(i => ({ ...i, t: keep(i) ? s.terms[0].id : 0 }));
  const r = await t.run('syllabus_save', { grade, subject_part: part, session, calendar_id: s.calendar_id, items, submit: true }, CORD);
  assert.equal(r.status, 'submitted', r.error);
  assert.equal((await t.run('syllabus_decide', { id: r.id, approve: true }, CORD)).status, 'approved');
}
async function planned(t, reserve = 4, { keep, ...extra } = {}) {
  await t.run('calendar_save', { name: 'Regular', session: '2027', classes: ['VI'], terms: [{ name: '1st Term', start_date: '2027-01-03', end_date: '2027-02-04', exam_name: 'Half Yearly' }] }, CORD);
  await t.run('link_save', { routine_class: 'VI', subject_part: 'Math', syllabus_class: 'Six', book: 'Mathematics', version: 'English Version' }, T10);
  await approve(t, keep);
  const ctx = await t.run('plan_context', { class_name: 'VI-A', subject_part: 'Math' }, T10);
  const term = ctx.terms[0];
  const saved = await t.run('save', { class_name: 'VI-A', subject_part: 'Math', term_id: term.id, scope: 'shared', reserve, ...extra }, T10);
  return { ctx, term, saved };
}

test('only Cord, VP and Admin change term calendars; a teacher cannot', async () => {
  const t = setup();
  const r = await t.run('calendar_save', { name: 'X', session: '2027', classes: ['VI'], terms: [] }, T10);
  assert.match(r.error, /Only Cord, VP or Admin/);
});

test('calendar validation: dates, classes, name', async () => {
  const t = setup();
  assert.match((await t.run('calendar_save', { name: '', session: '2027', classes: ['VI'] }, CORD)).error, /name and a session/);
  assert.match((await t.run('calendar_save', { name: 'A', session: '2027', classes: [] }, CORD)).error, /at least one class/);
  assert.match((await t.run('calendar_save', { name: 'A', session: '2027', classes: ['VI'], terms: [{ name: 'T', start_date: '2027-02-01', end_date: '2027-01-01' }] }, CORD)).error, /ends before/);
});

test('subject link: a teacher of the subject may link, others may not, and the book must exist', async () => {
  const t = setup();
  assert.match((await t.run('link_save', { routine_class: 'VI', subject_part: 'Math', syllabus_class: 'Six', book: 'Mathematics', version: 'English Version' }, T12)).error, /Only a teacher of this subject/);
  assert.match((await t.run('link_save', { routine_class: 'VI', subject_part: 'Math', syllabus_class: 'Six', book: 'Nope', version: 'English Version' }, T10)).error, /not in the syllabus/);
  assert.equal((await t.run('link_save', { routine_class: 'VI', subject_part: 'Math', syllabus_class: 'Six', book: 'Mathematics', version: 'English Version' }, T10)).saved, true);
  const list = await t.run('link_list', {}, T10);
  assert.equal(list.links.length, 1);
  assert.ok(list.unlinked.some(u => u.subject_part === 'Science') && !list.unlinked.some(u => u.subject_part === 'Math'));
});

test('planner context counts the real classes: holiday removed, observance kept, partners per class-section', async () => {
  const t = setup();
  const { ctx } = await planned(t);
  const term = ctx.terms[0];
  assert.equal(term.classes, 24);                    // 25 weekdays Sun-Thu in the term, minus the 10 Jan holiday
  assert.equal(term.lost.holiday, 1);
  assert.deepEqual(ctx.partners.map(p => p.id), ['10']);
  assert.equal(term.chapters.length, 3); assert.equal(ctx.link.book, 'Mathematics');
  assert.equal(ctx.may, true);
  const other = await t.run('plan_context', { class_name: 'VI-A', subject_part: 'Math' }, T12);
  assert.equal(other.may, false);
});

test('preview then save writes the plan; day view shows the lesson in the routine', async () => {
  const t = setup('2027-01-01');
  const { term, saved } = await planned(t, 4);
  assert.ok(saved.schedule_id);
  const prev = await t.run('preview', { class_name: 'VI-A', subject_part: 'Math', term_id: term.id, scope: 'shared', reserve: 4 }, T10);
  const tr = prev.tracks[0];
  assert.equal(tr.classes, 24); assert.equal(tr.lessons, 10); assert.equal(tr.spare, 10); assert.equal(tr.short, 0);
  assert.deepEqual(tr.cells.slice(-4).map(c => c.state), ['reserve', 'reserve', 'reserve', 'reserve']);
  const items = t.db.get('lesson_schedule_items');
  assert.equal(items.filter(i => i.kind === 'lesson').length, 10); assert.equal(items.filter(i => i.kind === 'reserve').length, 4);
  const firstLesson = items.filter(i => i.kind === 'lesson').sort((a, b) => a.class_date.localeCompare(b.class_date))[0];
  const day = await t.run('day', { date: firstLesson.class_date }, T10);
  const cell = day.rows[`VI-A|1st|math`];
  assert.equal(cell.state, 'planned'); assert.equal(cell.lessons[0].topic, 'Topic 1');
  assert.equal((await t.run('day', { date: '2027-01-08' }, T11)).rows['VI-A|1st|math'], undefined);     // not his class
});

test('saving a plan without a link or term gives a plain message', async () => {
  const t = setup();
  await t.run('calendar_save', { name: 'Regular', session: '2027', classes: ['VI'], terms: [{ name: '1st Term', start_date: '2027-01-03', end_date: '2027-02-04' }] }, CORD);
  const ctx = await t.run('plan_context', { class_name: 'VI-A', subject_part: 'Math' }, T10);
  assert.match((await t.run('preview', { class_name: 'VI-A', subject_part: 'Math', term_id: ctx.terms[0].id }, T10)).error, /Link this subject/);
});

test('hold: teachers of the subject, substitutes and Cord can; other teachers cannot', async () => {
  const t = setup('2027-01-04');
  const { saved } = await planned(t, 4);
  const items = t.db.get('lesson_schedule_items').filter(i => i.kind === 'lesson').sort((a, b) => a.class_date.localeCompare(b.class_date));
  const f = items.find(i => i.class_date >= '2027-01-05');
  const p = { schedule_id: saved.schedule_id, date: f.class_date, period: f.period_label };
  assert.match((await t.run('hold', p, T11)).error, /cannot change/);
  const r = await t.run('hold', p, T10);
  assert.equal(r.done, true);
  const cells = (await t.run('get_plan', { schedule_id: saved.schedule_id }, T10)).tracks[0].cells;
  const held = cells.find(c => c.date === f.class_date);
  assert.equal(held.state, 'held'); assert.equal(held.lessons.length, 0);
  // the substitute for that period may hold, too
  t.db.get('routine_adjustment_days').push({ id: 1, section: 'school', adjustment_date: items[2].class_date });
  t.db.get('routine_adjustments').push({ id: 1, day_id: 1, period_label: '1st', original_class_name: 'VI-A', original_subject: 'Math', substitute_teacher_shortname: 'CD' });
  const g = { schedule_id: saved.schedule_id, date: items[2].class_date, period: '1st' };
  const ok = await t.run('hold', g, T11);
  assert.equal(ok.done, true);
  assert.match((await t.run('hold', { ...g, date: items[3].class_date }, T11)).error, /cannot change/);   // not his adjusted day
});

test('hold on a class older than the last 2 classes is refused', async () => {
  const t = setup('2027-01-20');
  const { saved } = await planned(t, 4);
  // plan was saved "today" 2027-01-20, so earlier classes have no items; save before term start instead
  const t2 = setup('2027-01-01');
  const p2 = await planned(t2, 4);
  t2.clock.d = '2027-01-20';
  const old = t2.db.get('lesson_schedule_items').filter(i => i.kind === 'lesson').sort((a, b) => a.class_date.localeCompare(b.class_date))[0];
  assert.match((await t2.run('hold', { schedule_id: p2.saved.schedule_id, date: old.class_date, period: old.period_label }, T10)).error, /too old/);
  assert.ok(saved.schedule_id);
});

test('add next and move keep the plan whole; get_plan reports the editable window', async () => {
  const t = setup('2027-01-04');
  const { saved } = await planned(t, 4);
  const plan0 = await t.run('get_plan', { schedule_id: saved.schedule_id }, T10);
  const lessons0 = plan0.tracks[0].cells.reduce((n, c) => n + c.lessons.length, 0);
  const first = plan0.tracks[0].cells.find(c => c.lessons.length && c.date >= '2027-01-04');
  const r = await t.run('add_next', { schedule_id: saved.schedule_id, date: first.date, period: first.period }, T10);
  assert.ok(r.cells.find(c => c.date === first.date).lessons.length === 2);
  const plan1 = await t.run('get_plan', { schedule_id: saved.schedule_id }, T10);
  assert.equal(plan1.tracks[0].cells.reduce((n, c) => n + c.lessons.length, 0) + plan1.tracks[0].beyond, lessons0);
  assert.equal(plan1.today, '2027-01-04'); assert.ok(plan1.tracks[0].first_future >= 0);
  const spare = plan1.tracks[0].cells.find(c => c.state === 'spare' && c.date > first.date);
  const m = await t.run('move', { schedule_id: saved.schedule_id, date: first.date, period: first.period, entry: 1, to: { date: spare.date, period: spare.period } }, T10);
  assert.equal(m.cells.find(c => c.date === spare.date).lessons[0].pinned, true);
});

test('load warning: one message per worse level, Cord and VP only when over', async () => {
  const t = setup('2027-01-04');
  const { saved } = await planned(t, 14);                                  // 10 lessons, 14 reserve classes, no gaps
  const notes = () => t.db.get('notifications');
  const items = () => t.db.get('lesson_schedule_items').filter(i => i.kind === 'lesson').sort((a, b) => a.class_date.localeCompare(b.class_date));
  let levels = [];
  for (let i = 0; i < 30; i++) {
    const f = items().find(x => x.class_date >= '2027-01-04'); if (!f) break;
    let r; try { r = await t.run('hold', { schedule_id: saved.schedule_id, date: f.class_date, period: f.period_label }, T10); } catch { break; }
    if (r.error) break;
    if (!levels.length || levels[levels.length - 1] !== r.load.level) levels.push(r.load.level);
  }
  assert.deepEqual(levels.slice(0, 3), ['ok', 'low', 'over']);
  const lowNotes = notes().filter(n => n.data.level === 'low'), overNotes = notes().filter(n => n.data.level === 'over');
  assert.equal(lowNotes.length, 1); assert.deepEqual(lowNotes.map(n => n.user_id), ['10']);
  assert.equal(overNotes.length, 2); assert.ok(overNotes.some(n => n.user_id === '1') && overNotes.some(n => n.user_id === '10'));
});

test('carry last year plan forward by picking one; sessions stay separate', async () => {
  const t = setup('2027-01-01');
  const first = await planned(t, 4, { keep: i => i.c === 1 || (i.c === 2 && i.n <= 2) });
  await t.run('calendar_save', { name: 'Regular', session: '2028', classes: ['VI'], terms: [{ name: '1st Term', start_date: '2028-01-02', end_date: '2028-02-03' }] }, CORD);
  await approve(t, i => i.c === 1 || (i.c === 2 && i.n <= 2), 'VI', 'Math', '2028');
  const ctx = await t.run('plan_context', { class_name: 'VI-A', subject_part: 'Math', session: '2028' }, T10);
  assert.equal(ctx.terms.length, 1); assert.equal(ctx.terms[0].start_date, '2028-01-02');
  assert.equal(ctx.carry.length, 1); assert.equal(ctx.carry[0].session, '2027');
  assert.deepEqual((await t.run('plan_context', { class_name: 'VI-A', subject_part: 'Math', session: '2027' }, T10)).carry, []);
  const src = await t.run('carry_source', { schedule_id: ctx.carry[0].id }, T10);
  assert.equal(src.reserve, 4); assert.equal(src.scope, 'shared');
  assert.deepEqual(src.selection.map(s => [s.chapter_id, s.lectures.length]), [[1, 3], [2, 2]]);
  const saved = await t.run('save', { class_name: 'VI-A', subject_part: 'Math', term_id: ctx.terms[0].id, scope: src.scope, reserve: src.reserve, selection: src.selection, carried_from: src.schedule_id }, T10);
  const row = t.db.get('lesson_schedules').find(s => s.id === saved.schedule_id);
  assert.equal(row.carried_from, first.saved.schedule_id);
  assert.equal(t.db.get('lesson_schedules').length, 2);                    // last year's plan is untouched
  assert.equal(t.db.get('lesson_schedule_items').filter(i => i.schedule_id === saved.schedule_id && i.kind === 'lesson').length, 5);
});

test('split among partners: every chapter owned once, tracks per partner', async () => {
  const t = setup('2027-01-01');
  // a second Math teacher in VI-A on Mon..Wed 3rd period
  for (const d of [1, 2, 3]) t.db.get('routine_slots').push(slot('VI-A', 'VI', 'A', d, '3rd', ['11'], ['CD'], 'Math'));
  await t.run('calendar_save', { name: 'Regular', session: '2027', classes: ['VI'], terms: [{ name: '1st Term', start_date: '2027-01-03', end_date: '2027-02-04' }] }, CORD);
  await t.run('link_save', { routine_class: 'VI', subject_part: 'Math', syllabus_class: 'Six', book: 'Mathematics', version: 'English Version' }, T10);
  await approve(t);
  const ctx = await t.run('plan_context', { class_name: 'VI-A', subject_part: 'Math' }, T10);
  assert.deepEqual(ctx.terms[0].partners.map(p => [p.id, p.classes]), [['10', 24], ['11', 15]]);
  assert.match((await t.run('preview', { class_name: 'VI-A', subject_part: 'Math', term_id: ctx.terms[0].id, scope: 'split', owners: { 1: '10' } }, T10)).error, /no owner/);
  const prev = await t.run('preview', { class_name: 'VI-A', subject_part: 'Math', term_id: ctx.terms[0].id, scope: 'split', owners: { 1: '10', 2: '10', 3: '11' }, reserve: 2 }, T10);
  assert.deepEqual(prev.tracks.map(x => [x.teacher_id, x.lessons]), [['10', 7], ['11', 3]]);
  const asked = await t.run('save', { class_name: 'VI-A', subject_part: 'Math', term_id: ctx.terms[0].id, scope: 'split', owners: { 1: '10', 2: '10', 3: '11' }, reserve: 2 }, T10);
  const saved = await t.run('proposal_answer', { proposal_id: asked.proposal_id, accept: true }, T11);
  assert.equal(t.db.get('lesson_schedule_tracks').filter(x => x.schedule_id === saved.schedule_id).length, 2);
  // "my chapters" later does not delete the partner's track
  const mine = await t.run('save', { class_name: 'VI-A', subject_part: 'Math', term_id: ctx.terms[0].id, scope: 'mine', selection: [{ chapter_id: 1, lectures: 'all' }] }, T10);
  await t.run('proposal_answer', { proposal_id: mine.proposal_id, accept: true }, T11);
  assert.equal(t.db.get('lesson_schedule_tracks').filter(x => x.schedule_id === saved.schedule_id).length, 2);
});

test('co-taught religion cell: each teacher has their own part and partners', async () => {
  const t = setup();
  const a = await t.run('my_classes', {}, T10), b = await t.run('my_classes', {}, T12);
  assert.deepEqual(a.classes.filter(c => c.class_name === 'VII-A').map(c => c.subject_part), ['Islam']);
  assert.deepEqual(b.classes.filter(c => c.class_name === 'VII-A').map(c => c.subject_part), ['Hindu']);
  assert.deepEqual(a.partners.VI.Math, ['CD']);
});

test('student groups and calendar delete ask before removing plans', async () => {
  const t = setup('2027-01-01');
  const g = await t.run('group_save', { name: 'Scholarship', session: '2027', student_ids: ['S1', 'S2'] }, CORD);
  assert.equal((await t.run('group_members', { id: g.id }, CORD)).students.length, 2);
  assert.equal((await t.run('students_find', { class: 'Six', section: 'A' }, CORD)).students.length, 1);
  assert.match((await t.run('group_save', { name: 'x', session: '2027' }, T10)).error, /Only Cord/);
  const { term } = await planned(t, 4);
  const cal = t.db.get('term_calendars')[0];
  const ask = await t.run('calendar_delete', { id: cal.id }, CORD);
  assert.equal(ask.needs_confirm, true); assert.ok(ask.plans >= 1);
  assert.ok(t.db.get('lesson_schedules').length >= 1);
  assert.equal((await t.run('calendar_delete', { id: cal.id, confirm: true }, CORD)).deleted, true);
  assert.equal(t.db.get('lesson_schedules').length, 0);
  assert.ok(term.id);
});

test('Gemini drafts the lessons of a chapter: needs a key, the per-person limit and a usable answer', async () => {
  const noKey = setup('2027-01-01');
  await planned(noKey, 4);
  assert.match((await noKey.run('suggest_lessons', { class_name: 'VI-A', subject_part: 'Math', chapter: 'Chapter 4' }, T10)).error, /Gemini is not set up/);

  const good = setup('2027-01-01', { askAi: async prompt => { assert.match(prompt, /Mathematics/); return '```json\n[{"n":1,"topic":"What a fraction is"},{"n":2,"topic":"Adding like fractions"},{"n":3,"topic":"Subtracting like fractions"}]\n```'; } });
  await planned(good, 4);
  const r = await good.run('suggest_lessons', { class_name: 'VI-A', subject_part: 'Math', chapter: 'Chapter 4' }, T10);
  assert.deepEqual(r.lessons.map(l => l.topic), ['What a fraction is', 'Adding like fractions', 'Subtracting like fractions']);
  assert.equal(good.db.get('ai_usage').length, 1); assert.equal(good.db.get('ai_usage')[0].ok, true); assert.equal(good.db.get('ai_usage')[0].asker, 't:10');
  assert.match((await good.run('suggest_lessons', { class_name: 'VI-A', subject_part: 'Math', chapter: 'Chapter 4' }, T12)).error, /Only a teacher of this subject/);
  assert.match((await good.run('suggest_lessons', { class_name: 'VI-A', subject_part: 'Math', chapter: '' }, T10)).error, /Pick a chapter/);

  good.db.get('ai_settings').push({ key: 'ai_use', value: { lesson_per_day: 1 } });
  assert.match((await good.run('suggest_lessons', { class_name: 'VI-A', subject_part: 'Math', chapter: 'Chapter 4' }, T10)).error, /used your 1 AI drafts/);
  good.db.get('ai_user_rules').push({ asker: 't:10', lesson_blocked: true });
  assert.match((await good.run('suggest_lessons', { class_name: 'VI-A', subject_part: 'Math', chapter: 'Chapter 4' }, T10)).error, /switched off/);

  const bad = setup('2027-01-01', { askAi: async () => 'sorry, I cannot do that' });
  await planned(bad, 4);
  assert.match((await bad.run('suggest_lessons', { class_name: 'VI-A', subject_part: 'Math', chapter: 'Chapter 4' }, T10)).error, /could not be used/);
  assert.equal(bad.db.get('ai_usage')[0].ok, false);
  const down = setup('2027-01-01', { askAi: async () => { throw new Error('503'); } });
  await planned(down, 4);
  assert.match((await down.run('suggest_lessons', { class_name: 'VI-A', subject_part: 'Math', chapter: 'Chapter 4' }, T10)).error, /try again in a minute/);
});

test('adjusted teacher: sees the lesson on the day, marks it taught once, subject teacher can reject', async () => {
  const t = setup('2027-01-04');
  const { saved } = await planned(t, 4);
  const first = t.db.get('lesson_schedule_items').filter(i => i.kind === 'lesson').sort((a, b) => a.class_date.localeCompare(b.class_date))[0];
  const date = first.class_date;                                    // a class on or after today
  t.clock.d = date;                                                 // that day
  t.db.get('routine_adjustment_days').push({ id: 1, section: 'school', adjustment_date: date });
  t.db.get('routine_adjustments').push({ id: 1, day_id: 1, period_label: '1st', original_class_name: 'VI-A', original_subject: 'Math', absent_teacher_shortname: 'AB', substitute_teacher_shortname: 'CD' });
  const day = await t.run('day', { date }, T11);
  const cell = day.rows['VI-A|1st|math'];
  assert.equal(cell.adjusted, true); assert.equal(cell.for, 'AB'); assert.equal(cell.lessons[0].topic, 'Topic 1');
  // another teacher can look at AB's day (read only) by short name
  assert.equal((await t.run('day', { date, shortname: 'AB' }, T12)).rows['VI-A|1st|math'].state, 'planned');
  const p = { schedule_id: saved.schedule_id, date, period: '1st' };
  assert.match((await t.run('mark_taught', p, T12)).error, /Only the teacher who was adjusted/);
  assert.match((await t.run('mark_taught', { ...p, date: '2027-02-01' }, T11)).error, /not before/);
  const r = await t.run('mark_taught', p, T11);
  assert.equal(r.marked, true);
  const types = t.db.get('notifications').filter(n => n.type === 'lesson_taught').map(n => n.user_id).sort();
  assert.deepEqual(types, ['1', '10']);                             // subject teacher and Cord, not the marker
  assert.equal((await t.run('mark_taught', p, T11)).already, true);
  assert.equal((await t.run('day', { date }, T11)).rows['VI-A|1st|math'].state, 'taught');
  assert.match((await t.run('review_taught', { ...p, reject: true }, T12)).error, /Only the subject teacher/);
  assert.equal((await t.run('review_taught', { ...p, reject: true }, T10)).status, 'rejected');
  assert.equal((await t.run('day', { date }, T11)).rows['VI-A|1st|math'].state, 'planned');
  assert.equal(t.db.get('notifications').filter(n => n.type === 'lesson_taught').length, 2);
  t.clock.d = '2027-01-30';
  assert.match((await t.run('mark_taught', { ...p }, T11)).error, /last 2 days/);
});

test('classes already gone are kept per section and subject for review, and cannot be deleted away', async () => {
  const t = setup('2027-01-04');
  const { term, saved } = await planned(t, 4);
  t.clock.d = '2027-01-20';                                         // time passes: some classes are now over
  const h = await t.run('history', { class_name: 'VI-A', subject_part: 'Math' }, T10);
  assert.equal(h.terms.length, 1); assert.equal(h.terms[0].session, '2027');
  assert.ok(h.terms[0].taught >= 3 && h.terms[0].rows.every(r => r.date < '2027-01-20'));
  assert.equal(h.terms[0].rows[0].lessons[0].topic, 'Topic 1');
  assert.match((await t.run('history', { class_name: 'VI-A', subject_part: 'Math' }, T12)).error, /Only a teacher/);
  assert.match((await t.run('term_delete', { id: term.id, confirm: true }, CORD)).error, /kept for review/);
  const cal = t.db.get('term_calendars')[0];
  assert.match((await t.run('calendar_delete', { id: cal.id, confirm: true }, CORD)).error, /kept for review/);
  assert.equal(t.db.get('lesson_schedules').length, 1); assert.ok(saved.schedule_id);
});

test('routine published again: lessons whose class vanished are put back, nothing is lost', async () => {
  const t = setup('2027-01-04');
  const { saved } = await planned(t, 4);
  const count = () => t.db.get('lesson_schedule_items').filter(i => i.kind === 'lesson' && i.schedule_id === saved.schedule_id).length;
  assert.equal(count(), 10);
  assert.deepEqual(await t.run('reflow', {}, CORD), { plans: 1, fixed: 0 });                 // nothing changed: left alone
  // Thursday classes are taken out of the routine
  const rows = t.db.get('routine_slots'); for (let i = rows.length - 1; i >= 0; i--) if (rows[i].class_name === 'VI-A' && rows[i].day_of_week === 4 && rows[i].subject === 'Math') rows.splice(i, 1);
  const r = await t.run('reflow', {}, CORD);
  assert.equal(r.fixed, 1);                                                                  // a lesson sat on a Thursday: it moved
  assert.equal(count(), 10);
  const left = t.db.get('lesson_schedule_items').filter(i => i.kind === 'lesson' && i.schedule_id === saved.schedule_id);
  assert.ok(left.every(i => new Date(i.class_date + 'T00:00:00Z').getUTCDay() !== 4 || i.class_date === '9999-12-31'));
  assert.deepEqual(await t.run('reflow', {}, CORD), { plans: 1, fixed: 0 });                 // second time: nothing left to fix
  assert.match((await t.run('reflow', {}, T10)).error, /Only Cord, VP or Admin/);
});

test('add next, partly: a teacher of the part may; another teacher may not; the lesson is finished in its own class', async () => {
  const t = setup('2027-01-01');
  const { saved } = await planned(t, 4);
  const items = () => t.db.get('lesson_schedule_items').filter(i => i.kind === 'lesson').sort((a, b) => a.class_date.localeCompare(b.class_date) || a.slot_no - b.slot_no);
  const first = items()[0];
  const p = { schedule_id: saved.schedule_id, date: String(first.class_date).slice(0, 10), period: first.period_label };
  assert.match((await t.run('add_next_part', p, T12)).error, /cannot change/);
  const r = await t.run('add_next_part', p, T10);
  assert.equal(r.done, true);
  const rows = items();
  const starts = rows.filter(i => i.portion === 'start'), rests = rows.filter(i => i.portion === 'rest');
  assert.equal(starts.length, 1); assert.equal(rests.length, 1);
  assert.equal(starts[0].class_date, first.class_date);
  assert.equal(starts[0].topic, rests[0].topic);
  assert.ok(String(rests[0].class_date) > String(first.class_date));
  const day = await t.run('day', { date: String(first.class_date).slice(0, 10) }, T10);
  assert.equal(day.rows['VI-A|1st|math'].lessons.length, 2);
  assert.equal(day.rows['VI-A|1st|math'].lessons[1].portion, 'start');
});

test('print: staff see any class by date, class, subject and teacher; wrong dates and huge ranges are refused', async () => {
  const t = setup('2027-01-01');
  const { saved } = await planned(t, 4);
  const opt = await t.run('print_options', {}, T12);
  assert.ok(opt.classes.includes('VI-A') && opt.subjects.includes('Math') && opt.teachers.some(x => x.id === '10'));
  const all = await t.run('print_plan', { from: '2027-01-03', to: '2027-01-31' }, T12);   // a teacher of another class may read it
  assert.ok(all.rows.length > 5);
  assert.ok(all.rows.every(r => r.class_name === 'VI-A' && r.subject === 'Math' && r.teachers.includes('Teacher Ten')));
  assert.ok(all.rows.every((r, i) => !i || all.rows[i - 1].date <= r.date));
  assert.equal((await t.run('print_plan', { from: '2027-01-03', to: '2027-01-31', class_name: 'VII-A' }, T12)).rows.length, 0);
  assert.equal((await t.run('print_plan', { from: '2027-01-03', to: '2027-01-31', subject_part: 'math', teacher_id: '11' }, T12)).rows.length, 0);
  assert.ok((await t.run('print_plan', { from: '2027-01-03', to: '2027-01-31', subject_part: 'Math', teacher_id: '10' }, T12)).rows.length > 5);
  const narrow = await t.run('print_plan', { from: '2027-01-04', to: '2027-01-05' }, T12);
  assert.ok(narrow.rows.length <= 2 && narrow.rows.every(r => r.date >= '2027-01-04' && r.date <= '2027-01-05'));
  assert.match((await t.run('print_plan', { from: '2027-02-01', to: '2027-01-01' }, T12)).error, /Pick the first/);
  assert.match((await t.run('print_plan', { from: '2027-01-01', to: '2029-01-01' }, T12)).error, /shorter/);
  // a taught class shows as taught
  const d = all.rows[0].date; t.clock.d = d;
  t.db.get('routine_adjustment_days').push({ id: 1, section: 'school', adjustment_date: d });
  t.db.get('routine_adjustments').push({ id: 1, day_id: 1, period_label: '1st', original_class_name: 'VI-A', original_subject: 'Math', absent_teacher_shortname: 'AB', substitute_teacher_shortname: 'CD' });
  await t.run('mark_taught', { schedule_id: saved.schedule_id, date: d, period: '1st' }, T11);
  assert.equal((await t.run('print_plan', { from: d, to: d }, T12)).rows[0].state, 'taught');
});

test('class XP: only an Admin starts the count; before that nothing is started', async () => {
  const t = setup('2027-01-05');
  t.db.tables.class_xp_config = [{ id: 1, start_date: null, frozen_through: null }];
  t.db.tables.regular_class_log = [{ id: 1, user_id: '10', class_date: '2027-01-02' }];
  assert.equal((await t.run('class_xp_get', {}, T10)).start_date, null);
  assert.match((await t.run('class_xp_start', {}, CORD)).error, /Only an Admin/);
  const ADMIN = who('99', ['Admin']);
  assert.match((await t.run('class_xp_start', { start_date: 'x' }, ADMIN)).error, /Pick the date/);
  assert.match((await t.run('class_xp_start', { start_date: '2020-01-01' }, ADMIN)).error, /two months/);
  const r = await t.run('class_xp_start', { start_date: '2027-01-05' }, ADMIN);
  assert.equal(r.start_date, '2027-01-05');
  const c = await t.run('class_xp_get', {}, T10);
  assert.equal(c.start_date, '2027-01-05'); assert.equal(c.frozen_through, '2027-01-04'); assert.equal(c.set_by, '99');
  assert.equal(t.db.get('regular_class_log').length, 0);       // days counted before are dropped when the date is set again
});

test('Library/PS period: Library on days 1-15, Public Speaking after; Admin, Cord or VP can set a subject for a day or a range', async () => {
  const t = setup('2027-01-01');
  t.db.tables.system_settings = [];
  t.db.get('routine_slots').push(slot('VI-A', 'VI', 'A', 0, '5th', ['12'], ['EF'], 'Library/PS'));
  const part = async (api, d) => Object.values((await api.run('day', { date: d }, T12)).rows).map(r => r.subject_part);
  assert.deepEqual((await part(t.api, '2027-01-03')).filter(p => /lib|ps/i.test(p)), ['Library']);   // Sunday the 3rd
  assert.deepEqual((await part(t.api, '2027-01-17')).filter(p => /lib|ps/i.test(p)), ['PS']);        // Sunday the 17th
  assert.match((await t.run('rotation_set', { pairs: [], days: [] }, T12)).error, /Only Cord/);
  assert.match((await t.run('rotation_set', { pairs: [{ first: 'Art', second: '' }], days: [] }, CORD)).error, /Each pair/);
  assert.match((await t.run('rotation_set', { pairs: [], days: [{ from: '2027-01-20', to: '2027-01-18', subject: 'Math' }] }, CORD)).error, /cannot be before/);
  const cur = await t.run('rotation_get', {}, T12);
  assert.equal(cur.pairs.length, 2);
  const saved = await t.run('rotation_set', { pairs: cur.pairs, days: [{ from: '2027-01-17', to: '2027-01-24', subject: 'Math' }] }, CORD);
  assert.equal(saved.days.length, 1);
  const later = createApi(t.db.sb, { now: () => '2027-01-01' });          // a fresh cache, as on the next request
  assert.ok((await part(later, '2027-01-24')).includes('Math'));          // inside the range (Sunday the 24th)
  assert.ok(!(await part(later, '2027-01-31')).includes('Math'));         // after the range
  await later.run('rotation_set', { pairs: cur.pairs, days: [] }, CORD);  // cleared again
});

test('Library/PS with two teachers: only the teacher whose subject runs that half of the month has the period', async () => {
  const t = setup('2027-01-01');
  t.db.tables.system_settings = [];
  t.db.get('routine_slots').push(slot('VI-A', 'VI', 'A', 0, '5th', ['12', '11'], ['EF', 'CD'], 'Library/PS'));
  const mine = async (w, d) => Object.values((await t.run('day', { date: d }, w)).rows).map(r => r.subject_part).filter(p => /lib|ps/i.test(p));
  assert.deepEqual(await mine(T12, '2027-01-03'), ['Library']); assert.deepEqual(await mine(T11, '2027-01-03'), []);
  assert.deepEqual(await mine(T12, '2027-01-17'), []);          assert.deepEqual(await mine(T11, '2027-01-17'), ['PS']);
});

async function twoTeachers() {
  const t = setup('2027-01-01');
  for (const d of [1, 2, 3]) t.db.get('routine_slots').push(slot('VI-A', 'VI', 'A', d, '3rd', ['11'], ['CD'], 'Math'));
  await t.run('calendar_save', { name: 'Regular', session: '2027', classes: ['VI'], terms: [{ name: '1st Term', start_date: '2027-01-03', end_date: '2027-02-04' }] }, CORD);
  await t.run('link_save', { routine_class: 'VI', subject_part: 'Math', syllabus_class: 'Six', book: 'Mathematics', version: 'English Version' }, T10);
  await approve(t);
  const ctx = await t.run('plan_context', { class_name: 'VI-A', subject_part: 'Math' }, T10);
  const body = extra => ({ class_name: 'VI-A', subject_part: 'Math', term_id: ctx.terms[0].id, scope: 'shared', reserve: 2, ...extra });
  const look = async w => (await t.run('plan_context', { class_name: 'VI-A', subject_part: 'Math' }, w)).terms[0];
  return { ...t, ctx, body, look };
}

test('nothing reaches the routine until the partner accepts', async () => {
  const t = await twoTeachers();
  const a = await t.run('save', t.body(), T10);
  assert.deepEqual([a.pending, a.waiting], [true, ['Teacher Eleven']]);
  assert.equal(t.db.get('lesson_schedules').length, 0);
  assert.equal((await t.look(T11)).proposal.mine, true);
  assert.equal((await t.look(T10)).proposal.mine, false);
  assert.equal((await t.run('my_classes', {}, T11)).classes.find(c => c.class_name === 'VI-A').proposal, 'answer');
  assert.match((await t.run('proposal_answer', { proposal_id: a.proposal_id, accept: true }, T12)).error, /Only the partners/);
  const done = await t.run('proposal_answer', { proposal_id: a.proposal_id, accept: true }, T11);
  assert.ok(done.schedule_id);
  assert.equal((await t.look(T11)).proposal, undefined);
  assert.match((await t.run('proposal_answer', { proposal_id: a.proposal_id, accept: true }, T11)).error, /no longer waiting/);
});

test('a declined plan is not saved; a new proposal replaces the waiting one; the proposer may withdraw', async () => {
  const t = await twoTeachers();
  const a = await t.run('save', t.body(), T10);
  await t.run('proposal_answer', { proposal_id: a.proposal_id, accept: false, note: 'Too fast' }, T11);
  assert.equal(t.db.get('lesson_schedules').length, 0);
  assert.deepEqual((await t.look(T10)).declined, { by_name: 'Teacher Eleven', note: 'Too fast' });
  const b = await t.run('save', t.body(), T10), c = await t.run('save', t.body({ reserve: 3 }), T11);
  assert.match((await t.run('proposal_answer', { proposal_id: b.proposal_id, accept: true }, T11)).error, /no longer waiting/);
  assert.match((await t.run('proposal_withdraw', { proposal_id: c.proposal_id }, T10)).error, /Only the person/);
  assert.equal((await t.run('proposal_withdraw', { proposal_id: c.proposal_id }, T11)).withdrawn, true);
});

test('Cord can approve for a silent partner, with a note', async () => {
  const t = await twoTeachers();
  const a = await t.run('save', t.body(), T10);
  assert.match((await t.run('proposal_override', { proposal_id: a.proposal_id, note: 'x' }, T11)).error, /Only Cord/);
  assert.match((await t.run('proposal_override', { proposal_id: a.proposal_id }, CORD)).error, /Write a note/);
  assert.ok((await t.run('proposal_override', { proposal_id: a.proposal_id, note: 'On leave' }, CORD)).schedule_id);
  const [x] = t.db.get('lesson_plan_proposals');
  assert.deepEqual([x.status, x.approvals['11'].by, x.approvals['11'].note], ['accepted', '1', 'On leave']);
});

test('partly shared: own chapters stay whole, shared lessons go in turn', async () => {
  const t = await twoTeachers();
  assert.match((await t.run('preview', t.body({ scope: 'partial', owners: { 1: '10' } }), T10)).error, /no owner/);
  const prev = await t.run('preview', t.body({ scope: 'partial', owners: { 1: '10', 2: 'both', 3: '11' } }), T10);
  const got = Object.fromEntries(prev.tracks.map(x => [x.teacher_id, x.cells.flatMap(c => c.lessons.map(l => l.key))]));
  assert.deepEqual(got['10'], ['1:1', '1:2', '1:3', '2:1', '2:3']);
  assert.deepEqual(got['11'], ['2:2', '2:4', '3:1', '3:2', '3:3']);
});

test('chapters and topics come from the lesson plans; private plans of other teachers stay out', async () => {
  const t = await twoTeachers();
  const row = (id, chapter, n, topic, created_by, is_shared) => ({ id, class_name: 'Six', subject: 'Mathematics', version: 'English Version', chapter, lesson_number: n, topic, created_by, is_shared });
  t.db.get('lesson_plans').push(row(1, 'Chapter 10: Later', 1, 'Ten', '99', true), row(2, 'Chapter 2: First', 1, 'Shared topic', '99', true),
    row(3, 'Chapter 2: First', 1, 'Our topic', '11', false), row(4, 'Chapter 2: First', 2, 'Secret', '99', false));
  t.db.get('lesson_syllabi').length = 0;
  const syl = await t.run('syllabus_get', { grade: 'VI', subject_part: 'Math', session: '2027' }, T10);
  assert.deepEqual(syl.items.map(i => [i.chapter, i.topic]), [['Chapter 2: First', 'Our topic'], ['Chapter 10: Later', 'Ten']]);
  const books = (await t.run('link_options', {}, T10)).books;
  assert.equal(books.filter(b => b.book === 'Mathematics').length, 1);
});

test('nothing can be planned before the syllabus is approved', async () => {
  const t = await twoTeachers();
  t.db.get('lesson_syllabi').length = 0;
  assert.match((await t.run('save', t.body(), T10)).error, /not approved yet/);
});

test('lessons are divided over the terms in order, by the classes each term has', async () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ c: 1, n: i + 1, t: null }));
  items[9].t = 0;
  const out = splitByTerm(items, [{ id: 7, classes: 20 }, { id: 8, classes: 10 }]);
  assert.deepEqual(out.map(i => i.t), [7, 7, 7, 7, 7, 7, 8, 8, 8, 0]);
});

test('the approver the Admin chose decides; a returned syllabus keeps the approved one', async () => {
  const t = await twoTeachers();
  const ADMIN = who('2', ['Admin']), CLASS_CORD = who('12', ['Teacher', 'Class Cord']);
  assert.match((await t.run('approvers_save', { grade: 'VI', user_ids: ['12'] }, CORD)).error, /Only Admin/);
  await t.run('approvers_save', { grade: 'VI', user_ids: ['12'] }, ADMIN);
  const s = await t.run('syllabus_get', { grade: 'VI', subject_part: 'Math', session: '2027' }, T10);
  const sent = await t.run('syllabus_save', { grade: 'VI', subject_part: 'Math', session: '2027', items: s.items.slice().reverse(), submit: true }, T10);
  assert.equal(sent.status, 'submitted');
  assert.match((await t.run('syllabus_decide', { id: sent.id, approve: true }, who('13', ['Teacher', 'Class Cord']))).error, /not the approver/);   // Cord and VP may; another Class Cord may not
  assert.equal((await t.run('approvals_list', {}, CLASS_CORD)).waiting.length, 1);
  assert.match((await t.run('syllabus_decide', { id: sent.id, approve: false }, CLASS_CORD)).error, /Write what/);
  await t.run('syllabus_decide', { id: sent.id, approve: false, note: 'Order' }, CLASS_CORD);
  const [row] = t.db.get('lesson_syllabi');
  assert.deepEqual([row.status, row.approved[0].c, row.items[0].c], ['returned', 1, 3]);
});

test('two teachers wrote a plan for one lesson: one has to be chosen before sending', async () => {
  const t = await twoTeachers();
  const row = (id, n, topic, created_by) => ({ id, class_name: 'Six', subject: 'Mathematics', version: 'English Version', chapter: 'Chapter 1', lesson_number: n, topic, created_by, is_shared: false });
  t.db.get('lesson_plans').push(row(1, 1, 'By ten', '10'), row(2, 1, 'By eleven', '11'));
  t.db.get('lesson_syllabi').length = 0;
  const s = await t.run('syllabus_get', { grade: 'VI', subject_part: 'Math', session: '2027' }, T10);
  assert.deepEqual(s.items[0].options.map(o => o.topic), ['By ten', 'By eleven']);
  const send = items => t.run('syllabus_save', { grade: 'VI', subject_part: 'Math', session: '2027', items, submit: true }, T10);
  assert.match((await send(s.items)).error, /two teachers/);
  assert.equal((await send(s.items.map(i => ({ ...i, by: '11' })))).status, 'submitted');
  assert.equal(t.db.get('lesson_syllabi')[0].items[0].topic, 'By eleven');
});

test('a lesson picked by both partners must be given up by one before sending', async () => {
  const t = await twoTeachers();
  const pick = (w, lessons) => t.run('claim_set', { class_name: 'VI-A', subject_part: 'Math', term_id: t.ctx.terms[0].id, lessons, mine: true }, w);
  await pick(T10, ['1:1', '1:2']); await pick(T11, ['1:1']);
  const owners = { 1: '10', 2: '10', 3: '11' };
  assert.match((await t.run('preview', t.body({ scope: 'split', owners }), T10)).error, /picked by two/);
  const resolve = (w, teacher_id) => t.run('claim_resolve', { class_name: 'VI-A', subject_part: 'Math', term_id: t.ctx.terms[0].id, lessons: ['1:1'], teacher_id }, w);
  assert.match((await resolve(T12, '11')).error, /Only the partners/);
  assert.deepEqual((await resolve(T10, '11')).claims.map(c => c.teacher_id + ' ' + c.lesson).sort(), ['10 1:2', '11 1:1']);
  const prev = await t.run('preview', t.body({ scope: 'split', owners: { ...owners, '1:1': '11' } }), T10);
  assert.deepEqual(prev.tracks.map(x => [x.teacher_id, x.lessons]), [['10', 6], ['11', 4]]);
});

test('exam search joins Starts and Ends of the school exams in the chosen year', async () => {
  const t = setup();
  const ev = (id, title, event_date, sections) => ({ id, event_type: 'exam', title, event_date, end_date: null, audience: sections ? { sections } : null, is_observance: false });
  t.db.tables.calendar_events.push(ev(91, 'Half Yearly Examination Starts', '2027-06-22'), ev(92, 'Half Yearly Examination Ends', '2027-07-05'), ev(93, 'Half Yearly Result Publication', '2027-07-30'), ev(94, 'College Test Exam', '2027-08-01', ['college']), ev(95, 'CT-1 Starts', '2026-03-30'));
  const r = await t.run('exam_search', { session: '2027' }, CORD);
  assert.deepEqual(r.exams.map(x => [x.title, x.start, x.end]), [['Half Yearly Examination', '2027-06-22', '2027-07-05']]);
  assert.ok((await t.run('exam_search', { session: '2027' }, T10)).error);
});

// ── own classes or all classes, and chapters under two names ──
const mineBody = (t, ids, extra) => t.body({ scope: 'mine', selection: ids.map(chapter_id => ({ chapter_id, lectures: 'all' })), ...extra });
test('only my classes: saved at once, uses my classes only, the partner is told and keeps theirs', async () => {
  const t = await twoTeachers();
  const term = t.ctx.terms[0];
  assert.deepEqual([term.left, term.partners.map(p => p.left), term.together], [39, [24, 15], 0]);
  assert.match((await t.run('preview', mineBody(t, []), T10)).error, /Tick at least one/);
  const a = await t.run('save', mineBody(t, [1]), T10);
  assert.ok(a.schedule_id, a.error); assert.equal(a.pending, undefined);
  assert.equal(t.db.get('notifications').filter(n => n.user_id === '11').length, 1);
  assert.ok(t.db.get('lesson_schedule_items').every(i => i.period_label === '1st'));
  const pv = await t.run('preview', mineBody(t, [1, 2]), T11);
  assert.deepEqual(pv.tracks.map(x => [x.teacher_id, !!x.existing]), [['11', false], ['10', true]]);
  assert.deepEqual(pv.overlap, [{ chapter: 'Chapter 1', teacher: 'Teacher Ten', lessons: 3 }]);
  assert.equal(pv.board.length, 39); assert.deepEqual(pv.needs, []);
  await t.run('save', mineBody(t, [2, 3], { reserve: 5 }), T11);
  const plan = await t.run('get_plan', { schedule_id: a.schedule_id }, T10);
  assert.deepEqual(plan.tracks.map(x => x.teacher_id).sort(), ['10', '11']);
  assert.deepEqual(t.db.get('lesson_schedule_tracks').map(x => x.reserve_count).sort(), [2, 5]);
});
test('leaving an agreed plan for everyone needs the partner; past classes are kept', async () => {
  const t = await twoTeachers();
  const a = await t.run('save', t.body(), T10); await t.run('proposal_answer', { proposal_id: a.proposal_id, accept: true }, T11);
  t.clock.d = '2027-01-20';
  const past = t.db.get('lesson_schedule_items').filter(i => i.class_date < '2027-01-20').length;
  const m = await t.run('save', mineBody(t, [3]), T10);
  assert.equal(m.pending, true);
  const done = await t.run('proposal_answer', { proposal_id: m.proposal_id, accept: true }, T11);
  assert.ok(done.schedule_id);
  assert.equal(t.db.get('lesson_schedule_items').filter(i => i.class_date < '2027-01-20').length, past);
  const plan = await t.run('get_plan', { schedule_id: done.schedule_id }, T10);
  assert.deepEqual(plan.tracks.map(x => x.teacher_id), ['10']);
  assert.equal(t.db.get('lesson_schedule_items').some(i => i.class_date >= '2027-01-20' && i.period_label === '3rd'), false);
});
test('a teacher cannot plan the partner\'s own classes; Cord can, with that teacher\'s OK only', async () => {
  const t = await twoTeachers();
  assert.match((await t.run('save', mineBody(t, [1], { teacher_id: '11' }), T10)).error, /your own classes only/);
  assert.match((await t.run('preview', mineBody(t, [1]), CORD)).error, /Pick one of the partners/);
  const c = await t.run('save', mineBody(t, [1], { teacher_id: '11' }), CORD);
  assert.deepEqual(c.waiting, ['Teacher Eleven']);
  assert.match((await t.run('proposal_answer', { proposal_id: c.proposal_id, accept: true }, T10)).error, /Only the partners/);
  assert.ok((await t.run('proposal_answer', { proposal_id: c.proposal_id, accept: true }, T11)).schedule_id);
  assert.deepEqual(t.db.get('lesson_schedule_tracks').map(x => x.teacher_id), ['11']);
});
test('no classes left in the term is said plainly', async () => {
  const t = await twoTeachers(); t.clock.d = '2027-02-10';
  assert.match((await t.run('preview', t.body(), T10)).error, /no classes left/);
});
test('chapters under two names: alike ones are one, Gemini is asked once about the rest, a teacher joins them', async () => {
  let asked = 0;
  const t = setup('2027-01-01', { askAi: async q => { asked++; assert.match(q, /Chapter Three: Force/); return '[{"i":1,"same":true},{"i":2,"same":false}]'; } });
  await t.run('link_save', { routine_class: 'VI', subject_part: 'Math', syllabus_class: 'Six', book: 'Mathematics', version: 'English Version' }, T10);
  await t.run('calendar_save', { name: 'Regular', session: '2027', classes: ['VI'], terms: [{ name: '1st Term', start_date: '2027-01-03', end_date: '2027-02-04' }] }, CORD);
  const row = (id, chapter, n) => ({ id, class_name: 'Six', subject: 'Mathematics', version: 'English Version', chapter, lesson_number: n, topic: 'T' + n, created_by: '99', is_shared: true });
  t.db.get('lesson_plans').push(row(1, 'Chapter One: Number', 1), row(2, 'Chapter 1 - Number', 2), row(3, 'Chapter 3: Force and Motion', 1), row(4, 'Chapter Three: Force', 1), row(5, 'Chapter Three: Force', 2), row(6, 'Chapter 2: Sets', 1), row(7, 'Chapter Two: Ratio', 1));
  const q = { grade: 'VI', subject_part: 'Math', session: '2027' };
  const names = async () => [...new Set((await t.run('syllabus_get', q, T10)).items.map(i => i.chapter))];
  assert.equal((await names()).length, 5);
  const c = await t.run('chapters_check', q, T10);
  assert.deepEqual(c.pairs.map(p => p.by), ['gemini']);
  await t.run('chapters_check', q, T10); assert.equal(asked, 1);
  assert.match((await t.run('chapters_same_set', { ...q, ...c.pairs[0], same: true }, T12)).error, /Only a teacher/);
  assert.equal((await t.run('chapters_same_set', { ...q, ...c.pairs[0], same: true }, T10)).saved, true);
  assert.equal((await names()).length, 4);
  assert.equal((await t.run('chapters_check', q, T10)).joined.length, 1);
});

test('syllabus list: the classes and subject names come from the routine, in class order, with or without a book', async () => {
  const t = setup();
  await t.run('link_save', { routine_class: 'VI', subject_part: 'Math', syllabus_class: 'Six', book: 'Mathematics', version: 'English Version' }, T10);
  const all = (await t.run('syllabus_classes', {}, CORD)).groups;
  assert.deepEqual(all.map(g => [g.grade, g.sections, g.subjects.map(s => [s.name, s.book])]), [['VI', ['VI-A', 'VI-B'], [['Science', null], ['Math', 'Mathematics']]], ['VII', ['VII-A'], [['Hindu', null], ['Islam', null]]]]);
  assert.deepEqual((await t.run('syllabus_classes', {}, T11)).groups.map(g => [g.grade, g.sections, g.subjects.map(s => s.name)]), [['VI', ['VI-B'], ['Math']]]);
});
test('class order follows the school, not the alphabet', async () => {
  const { gradeRank } = await import('../lib/distribute-core.mjs');
  assert.deepEqual(['BBA-1', 'XI', 'IX', 'One', 'V', 'KG', 'NUR.', 'II'].sort((a, b) => gradeRank(a) - gradeRank(b)), ['NUR.', 'KG', 'One', 'II', 'V', 'IX', 'XI', 'BBA-1']);
});
