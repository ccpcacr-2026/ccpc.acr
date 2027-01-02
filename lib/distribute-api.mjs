// Lesson distribution: everything the server does, with the database passed in so it can be tested.
// app/api/distribute/route.js is the thin wrapper. Rules live in lib/distribute-core.mjs.
import { addSyllabusActions, chaptersFor } from './distribute-syllabus.mjs';
import { calendarsFor, higherCalendarsFor, sectionOfGrade, examName } from './term-from-calendar.mjs';
import * as core from './distribute-core.mjs';
import * as duty from './duty-core.mjs';
import { readName, makeSame, joinChapters } from './chapter-match.mjs';

const T = { schema: 'teacher_staff' };
const enc = encodeURIComponent;
const today = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10);   // Bangladesh date
const clean = (v, n = 200) => String(v == null ? '' : v).trim().slice(0, n);
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const keyOf = k => `${k.curriculum_id}:${k.lecture_number}`;
const MANAGERS = ['Admin', 'Cord', 'VP'];
const BEYOND = '9999-12-31';

export function createApi(sb, { now = today, notifyRows = null, askAi = null } = {}) {
  const cache = new Map();
  const cached = async (name, ttl, load) => {
    const hit = cache.get(name);
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    const value = await load(); cache.set(name, { at: Date.now(), value }); return value;
  };
  const drop = (...names) => names.forEach(n => cache.delete(n));

  // ── reading the routine, calendar, syllabus ───────────────────────────────────────────────────
  // School, college and honours together: class names never clash (VI-A, XI-Sc-A, BBA-7(F)). Honours plans by
  // semester year ("BBA-7"), because BBA-1 and BBA-7 share nothing.
  const allRoutine = () => cached('routine:all', 60e3, async () => (await paged('routine_slots?select=section,class_name,grade,version,day_of_week,period_label,teacher_ids,teacher_shortnames,subject&order=class_name.asc,day_of_week.asc,period_label.asc'))
    .map(r => (r.section === 'honours' ? { ...r, grade: String(r.class_name).replace(/\(.*\)$/, '') } : r)));
  const routineRows = async section => { const rows = await allRoutine(); return section ? rows.filter(r => (r.section || 'school') === section) : rows; };
  // Which book version a section reads: setting class_versions lists the English Version sections.
  const classVersions = () => cached('versions', 60e3, async () => {
    try { const [row] = await sb('system_settings?key=eq.class_versions&select=value', T); return (row && row.value) || {}; } catch { return {}; }
  });
  const versionOf = async className => ((await classVersions())[className] === 'English Version' ? 'English Version' : '');
  const people = () => cached('people', 120e3, async () => {
    const rows = await sb('users_profile?select=teacher_id,full_name,shortname&limit=3000', T);
    const byId = new Map(rows.map(r => [String(r.teacher_id), { name: r.full_name || '', short: r.shortname || '' }]));
    const byShort = new Map(rows.filter(r => r.shortname).map(r => [String(r.shortname).trim().toLowerCase(), String(r.teacher_id)]));
    return { byId, byShort };
  });
  const holidaySet = (section = 'school') => cached('holidays:' + section, 300e3, async () => {
    const rows = await sb('calendar_events?event_type=eq.holiday&select=event_date,end_date,audience,is_observance&limit=5000', T);
    const set = new Set();
    for (const r of rows) {
      if (r.is_observance) continue;
      const mode = r.audience && r.audience.mode;
      if (mode && mode !== 'all') continue;
      if (r.audience && Array.isArray(r.audience.sections) && !r.audience.sections.includes(section)) continue;   // a college holiday is not a school one
      const a = String(r.event_date).slice(0, 10), b = String(r.end_date || r.event_date).slice(0, 10);
      for (let ms = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10)); ms <= Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)); ms += 86400000)
        set.add(new Date(ms).toISOString().slice(0, 10));
    }
    return set;
  });

  // One routine row split into parts: [{ row, part:{part,teacher_ids,...} }]
  const partsOf = (r, date = null, rot = undefined) => core.subjectParts(r.subject, r.teacher_ids, r.teacher_shortnames, date, rot);
  // Rotating subjects (Library/PS, P.Edu./CE ...) and the days Admin, Cord or VP switched them: one setting row.
  const rotationSetting = () => cached('rotation', 30e3, async () => {
    try { const [row] = await sb(`system_settings?key=eq.${core.ROTATION_KEY}&select=value`, T); return row && row.value && Array.isArray(row.value.pairs) ? row.value : core.DEFAULT_ROTATION; } catch { return core.DEFAULT_ROTATION; }
  });
  const rotation = async () => core.makeRotation(await rotationSetting());

  async function weekdaySlotsFor(className, partKey, teacherId = null, section = null) {
    const rows = await routineRows(section), out = {}, rot = await rotation();
    for (const r of rows) {
      if (r.class_name !== className) continue;
      for (const p of partsOf(r)) {
        if (core.normKey(p.part) !== partKey) continue;
        if (teacherId && !p.teacher_ids.includes(String(teacherId))) continue;
        const d = out[r.day_of_week] ||= [];
        if (!d.includes(r.period_label)) d.push(r.period_label);
        if (core.rotationPair(String(r.subject || '').split('/').map(x => x.trim()).filter(Boolean), rot)) (out.rot ||= new Set()).add(`${r.day_of_week}|${r.period_label}`);
      }
    }
    return out;
  }
  async function partTeachers(className, partKey, section = null) {
    const rows = await routineRows(section), ppl = await people(), ids = new Set();
    for (const r of rows) if (r.class_name === className) for (const p of partsOf(r)) if (core.normKey(p.part) === partKey) p.teacher_ids.forEach(t => ids.add(String(t)));
    return [...ids].map(id => ({ id, name: (ppl.byId.get(id) || {}).name || id, short: (ppl.byId.get(id) || {}).short || '' }));
  }
  async function gradeOf(className, section = null) {
    const row = (await routineRows(section)).find(r => r.class_name === className);
    return row ? row.grade : null;
  }

  // Every lesson plan row of one book, read in pages (the API caps one answer).
  async function paged(path) {
    const out = [];
    for (let offset = 0; offset < 40000; offset += 1000) {
      const rows = await sb(`${path}&limit=1000&offset=${offset}`, T);
      out.push(...rows);
      if (rows.length < 1000) break;
    }
    return out;
  }
  const loose = v => String(v || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  // A chapter of the lesson plans has no row of its own, so its id is made from its book and name.
  const chapterId = text => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h >>> 1) || 1; };
  // Chapters in book order: by number ("Chapter Eight" is 8), a second numbered part (নির্মিতি, Composition) after the first.
  const byBookOrder = (a, b) => { const x = readName(a.chapter), y = readName(b.chapter); return (x.prefix ? 1 : 0) - (y.prefix ? 1 : 0) || (x.no ?? Infinity) - (y.no ?? Infinity) || a.first - b.first || 0; };
  // Chapters a teacher said are one chapter under two names (see chapters_check).
  const sameOf = async link => makeSame((await sb(`lesson_chapter_same?syllabus_class=eq.${enc(link.syllabus_class)}&book=eq.${enc(link.book)}&version=eq.${enc(link.version)}&source=eq.person&same=eq.true&select=key_a,key_b&limit=1000`, T)));
  // Chapter + topic of one book as the lesson plans have them. A topic comes from this subject's own teachers
  // first, then from shared plans; another teacher's private plan is never shown.
  async function planChapters(link, teacherIds = [], same = makeSame()) {
    const rows = await paged(`lesson_plans?class_name=eq.${enc(link.syllabus_class)}&subject=eq.${enc(link.book)}&version=eq.${enc(link.version)}&select=id,chapter,lesson_number,topic,is_shared,created_by&order=id.asc`);
    const mine = new Set(teacherIds.map(String)), chapters = new Map();
    for (const r of rows) {
      const name = clean(r.chapter, 300), n = Number(r.lesson_number), rank = mine.has(String(r.created_by)) ? 2 : r.is_shared ? 1 : 0;
      if (!name || !(n > 0) || !rank) continue;
      const k = same(name);                       // "Chapter 1" and "Chapter One" are one chapter
      const c = chapters.get(k) || { id: chapterId(`${link.syllabus_class}|${link.book}|${link.version}|${loose(name)}`), chapter: name, names: new Set(), first: Number(r.id), lessons: new Map() };
      c.names.add(name);
      const had = c.lessons.get(n), options = (had && had.options) || new Map();
      if (rank === 2) options.set(String(r.created_by), clean(r.topic, 160));
      c.lessons.set(n, { ...(!had || rank >= had.rank ? { n, topic: clean(r.topic, 160), rank } : had), options });
      chapters.set(k, c);
    }
    return [...chapters.values()]
      .sort(byBookOrder)
      .map(c => ({ id: c.id, chapter: c.chapter, names: [...c.names], lessons: [...c.lessons.values()].sort((a, b) => a.n - b.n).map(l => ({ n: l.n, topic: l.topic, planned: true, ...(l.options.size > 1 ? { options: [...l.options].map(([by, topic]) => ({ by, topic })) } : {}) })) }));
  }
  async function bookChapters(link, teacherIds = []) {
    if (!link) return [];
    const same = await sameOf(link), planned = await planChapters(link, teacherIds, same);
    if (planned.length) return planned;
    const rows = await sb(`lesson_curricula?class_name=eq.${enc(link.syllabus_class)}&subject=eq.${enc(link.book)}&version=eq.${enc(link.version)}&select=id,chapter,lectures&order=id.asc&limit=1000`, T);
    // a list imported in the other language is better than none
    const any = rows.length ? rows : await sb(`lesson_curricula?class_name=eq.${enc(link.syllabus_class)}&subject=eq.${enc(link.book)}&select=id,chapter,lectures&order=id.asc&limit=1000`, T);
    return joinChapters(any.map(r => ({
      id: r.id, chapter: r.chapter,
      lessons: (Array.isArray(r.lectures) ? r.lectures : []).map(l => ({ n: Number(l.lecture_number), topic: clean(l.topic, 160) })).filter(l => l.n > 0).sort((a, b) => a.n - b.n),
    })), same);
  }
  // The link of this version; a section with no link of its own version uses the common one.
  const linkFor = async (grade, partKey, version = '') => {
    const rows = await sb(`lesson_subject_links?routine_class=eq.${enc(grade)}&subject_key=eq.${enc(partKey)}&select=*&limit=10`, T);
    return rows.find(l => (l.for_version || '') === version) || rows.find(l => !l.for_version) || null;
  };

  // ── who may do what ───────────────────────────────────────────────────────────────────────────
  const isManager = who => who.has(MANAGERS);
  async function shortOf(id) { const p = await people(); return (p.byId.get(String(id)) || {}).short || ''; }
  async function teachesPart(who, className, partKey) {
    return (await partTeachers(className, partKey)).some(t => t.id === who.id);
  }
  async function isSubstitute(who, className, date, period) {
    const sn = (await shortOf(who.id)).trim().toLowerCase();
    if (!sn) return false;
    const days = await sb(`routine_adjustment_days?adjustment_date=eq.${enc(date)}&select=id`, T);
    if (!days.length) return false;
    const rows = await sb(`routine_adjustments?day_id=in.(${days.map(d => d.id).join(',')})&period_label=eq.${enc(period)}&select=original_class_name,substitute_teacher_shortname`, T);
    return rows.some(r => String(r.substitute_teacher_shortname || '').trim().toLowerCase() === sn && core.normKey(String(r.original_class_name || '').split(/[;(]/)[0]) === core.normKey(className));
  }
  async function mayChange(who, schedule, date, period) {
    if (isManager(who)) return true;
    if (await teachesPart(who, schedule.class_name, core.normKey(schedule.subject_part))) return true;
    return !!(date && period && await isSubstitute(who, schedule.class_name, date, period));
  }

  // ── plans in the database <-> core plan ───────────────────────────────────────────────────────
  const toItems = (plan, schedule, trackId, by) => {
    const rows = [];
    plan.slots.forEach((s, i) => {
      if (plan.held[i]) rows.push({ schedule_id: schedule.id, track_id: trackId, class_date: s.date, period_label: s.period, slot_no: 1, kind: 'held', changed_by: by });
      else if (plan.kind[i] === 'R' && !plan.cells[i].length) rows.push({ schedule_id: schedule.id, track_id: trackId, class_date: s.date, period_label: s.period, slot_no: 1, kind: 'reserve', changed_by: by });
      plan.cells[i].forEach((l, k) => rows.push({
        schedule_id: schedule.id, track_id: trackId, class_date: s.date, period_label: s.period, slot_no: k + 1, kind: 'lesson',
        lesson_key: l.lesson_key, topic: l.topic || null, chapter: l.chapter || null, pinned: !!l.pinned, added: !!l.added, ...(l.portion ? { portion: l.portion } : {}), changed_by: by,
      }));
    });
    // lessons pushed past the end of the term: kept on a far-future date so they are not lost
    (plan.overflow || []).forEach((l, k) => rows.push({
      schedule_id: schedule.id, track_id: trackId, class_date: BEYOND, period_label: 'beyond', slot_no: k + 1, kind: 'lesson',
      lesson_key: l.lesson_key, topic: l.topic || null, chapter: l.chapter || null, pinned: false, added: false, changed_by: by,
    }));
    return rows;
  };
  const fromItems = (slots, items) => {
    const idx = new Map(slots.map((s, i) => [s.date + '|' + s.period, i]));
    const plan = { slots, cells: slots.map(() => []), kind: slots.map(() => 'L'), held: slots.map(() => false), overflow: [] };
    const sorted = items.slice().sort((a, b) => (a.class_date + a.period_label).localeCompare(b.class_date + b.period_label) || a.slot_no - b.slot_no);
    for (const it of sorted) {
      const i = idx.get(String(it.class_date).slice(0, 10) + '|' + it.period_label);
      const lesson = it.kind === 'lesson' ? { key: keyOf(it.lesson_key), lesson_key: it.lesson_key, topic: it.topic, chapter: it.chapter, pinned: it.pinned || undefined, added: it.added || undefined, portion: it.portion || undefined } : null;
      if (i == null) { if (lesson) plan.overflow.push(lesson); continue; }   // routine changed since: re-flowed later
      if (it.kind === 'held') plan.held[i] = true;
      else if (it.kind === 'reserve') plan.kind[i] = 'R';
      else plan.cells[i].push(lesson);
    }
    return plan;
  };
  async function saveTrackItems(schedule, trackId, plan, by, fromDate = null) {
    const rows = toItems(plan, schedule, trackId, by).filter(r => !fromDate || r.class_date >= fromDate);
    await sb(`lesson_schedule_items?track_id=eq.${trackId}${fromDate ? `&class_date=gte.${fromDate}` : ''}`, { ...T, method: 'DELETE', prefer: 'return=minimal' });
    for (let i = 0; i < rows.length; i += 400) await sb('lesson_schedule_items', { ...T, method: 'POST', prefer: 'return=minimal', body: rows.slice(i, i + 400) });
  }
  async function logIt(scheduleId, actor, action, detail) {
    try { await sb('lesson_schedule_log', { ...T, method: 'POST', prefer: 'return=minimal', body: { schedule_id: scheduleId, actor, action, detail } }); } catch { /* the log is never a reason to fail */ }
  }

  async function termWithCalendar(termId) {
    const [t] = await sb(`terms?id=eq.${termId}&select=*,calendar:term_calendars(id,name,session,classes,group_id,section_key)`, T);
    return t || null;
  }
  async function slotsForTerm(term, className, partKey, teacherId = null) {
    const weekdaySlots = await weekdaySlotsFor(className, partKey, teacherId, (term.calendar && term.calendar.section_key) || 'school');
    const rot = await rotation();
    return core.termClassSlots({
      start: String(term.start_date).slice(0, 10), end: String(term.end_date).slice(0, 10), holidays: await holidaySet((term.calendar && term.calendar.section_key) || 'school'),
      examStart: term.exam_start, examEnd: term.exam_end, offDates: term.off_dates || [], weekdaySlots,
      onlyDay: (date, period, wd) => !(weekdaySlots.rot && weekdaySlots.rot.has(`${wd}|${period}`)) || core.libPsHappens(partKey, date, rot),
    });
  }

  // Who stands in each class of this section and subject: 'date|period' -> [teacher ids]
  async function whoByClass(term, className, partKey, teachers) {
    const by = new Map();
    for (const t of teachers) for (const s of (await slotsForTerm(term, className, partKey, t.id)).slots) { const k = `${s.date}|${s.period}`; (by.get(k) || by.set(k, []).get(k)).push(t.id); }
    return by;
  }
  const boardOut = (slots, who) => slots.map(s => ({ date: s.date, period: s.period, who: who.get(`${s.date}|${s.period}`) || [] }));
  // A teacher's track that was replaced keeps its past classes only; it is not a plan any more.
  const live = tr => (tr.lesson_keys || []).length > 0;
  const approvedChapters = async (syl, termId, link) => joinChapters(chaptersFor(syl && syl.approved, termId), await sameOf(link));

  // Lessons chosen in the planner -> ordered lesson objects
  function pickLessons(chapters, selection) {
    const want = new Map((selection || []).map(s => [Number(s.chapter_id), { only: s.lectures === 'all' || !s.lectures ? null : new Set(s.lectures.map(Number)), ai: Array.isArray(s.ai_lessons) ? s.ai_lessons : null }]));
    const out = [];
    for (const c of chapters) {
      if (!want.has(c.id)) continue;
      const { only, ai } = want.get(c.id);
      // a chapter with no lesson list yet can take the lessons Gemini drafted (kept as the topic of each class)
      const list = c.lessons.length || !ai ? c.lessons : ai.map((l, i) => ({ n: Number(l.n) || i + 1, topic: clean(l.topic, 160) })).filter(l => l.topic).slice(0, 30);
      for (const l of list) if (!only || only.has(l.n)) {
        const lesson_key = { curriculum_id: c.id, lecture_number: l.n };
        out.push({ key: keyOf(lesson_key), lesson_key, topic: l.topic, chapter: c.chapter });
      }
    }
    return out;
  }

  // ── actions ───────────────────────────────────────────────────────────────────────────────────
  const A = {};

  A.bootstrap = async (p, who) => {
    await ensureTerms(comingSession());
    const [cals, groups, members, rows] = await Promise.all([
      sb('term_calendars?select=*,terms(*)&order=session.desc,id.asc&limit=500', T),
      sb('student_groups?select=*&order=session.desc,id.asc&limit=500', T),
      sb('student_group_members?select=group_id&limit=20000', T),
      routineRows(),
    ]);
    const count = new Map(); members.forEach(m => count.set(m.group_id, (count.get(m.group_id) || 0) + 1));
    const grades = [...new Set(rows.map(r => r.grade).filter(Boolean))];
    const sessions = [...new Set([...cals.map(c => c.session), ...groups.map(g => g.session), String(now()).slice(0, 4)])].sort().reverse();
    cals.forEach(c => c.terms && c.terms.sort((a, b) => String(a.start_date).localeCompare(String(b.start_date))));
    // a class coordinator sees the syllabus approvals like a Class Cord
    let roles = who.roles;
    try { if ((await sb(`class_coordinators?user_id=eq.${enc(who.id)}&select=id&limit=1`, T)).length) roles = [...new Set([...roles, 'Class Cord'])]; } catch { /* no table yet */ }
    return { me: { id: who.id, manager: isManager(who), roles }, today: now(), sessions, calendars: cals, groups: groups.map(g => ({ ...g, count: count.get(g.id) || 0 })), grades };
  };

  // The terms of this year and the coming ones, for lists that only need names and dates (the class count on the Routine page).
  A.term_list = async () => {
    await ensureTerms(comingSession());
    const cals = await sb('term_calendars?select=id,name,session,classes,terms(id,name,start_date,end_date,exam_name)&group_id=is.null&order=session.desc,id.asc&limit=300', T);
    const year = String(now()).slice(0, 4);
    return { calendars: cals.filter(c => String(c.session).slice(0, 4) >= year).map(c => ({ ...c, terms: (c.terms || []).sort((a, b) => String(a.start_date).localeCompare(String(b.start_date))) })) };
  };

  const needManager = who => { if (!isManager(who)) throw new Failure('Only Cord, VP or Admin can change term calendars and student groups.'); };

  // The school's exams of one year from the academic calendar, "Starts" and "Ends" joined, for the term editor's search.
  A.exam_search = async (p, who) => {
    needManager(who);
    const year = clean(p.session, 20).slice(0, 4);
    if (!/^\d{4}$/.test(year)) return { exams: [] };
    const rows = await sb(`calendar_events?event_type=eq.exam&event_date=gte.${year}-01-01&event_date=lte.${year}-12-31&select=title,event_date,end_date,audience&order=event_date.asc&limit=1000`, T);
    const by = new Map();
    // the exams of the routine whose classes the calendar is for (school when none is ticked)
    const wanted = sectionOfGrade(Array.isArray(p.classes) ? p.classes[0] : '');
    for (const e of rows) {
      if (e.audience && Array.isArray(e.audience.sections) && !e.audience.sections.includes(wanted)) continue;
      const title = String(e.title || '').trim(); if (/result/i.test(title)) continue;
      const base = title.replace(/\s+(starts?|begins?|ends?)\.?$/i, ''), date = String(e.event_date).slice(0, 10);
      const x = by.get(base.toLowerCase()) || { title: base, start: null, end: null };
      if (/\bends?\.?$/i.test(title)) x.end = date; else x.start = date;
      if (e.end_date) x.end = String(e.end_date).slice(0, 10);
      by.set(base.toLowerCase(), x);
    }
    return { exams: [...by.values()].filter(x => x.start).map(x => ({ title: x.title, name: examName(x.title) || x.title, start: x.start, end: x.end && x.end >= x.start ? x.end : x.start })).sort((a, b) => a.start.localeCompare(b.start)) };
  };
  A.calendar_save = async (p, who) => {
    needManager(who);
    const name = clean(p.name, 80), session = clean(p.session, 20);
    if (!name || !session) return { error: 'Give the calendar a name and a session (year).' };
    const classes = (Array.isArray(p.classes) ? p.classes : []).map(c => clean(c, 30)).filter(Boolean);
    const group_id = p.group_id ? Number(p.group_id) : null;
    if (!group_id && !classes.length) return { error: 'Pick at least one class, or a student group.' };
    const terms = Array.isArray(p.terms) ? p.terms : [];
    for (const t of terms) {
      if (!clean(t.name) || !isDate(t.start_date) || !isDate(t.end_date)) return { error: 'Every term needs a name, a start date and an end date.' };
      if (t.end_date < t.start_date) return { error: `"${clean(t.name)}" ends before it starts.` };
      if ((t.exam_start && !isDate(t.exam_start)) || (t.exam_end && !isDate(t.exam_end))) return { error: 'Exam dates must be real dates.' };
    }
    let id = Number(p.id) || null;
    const body = { name, session, classes, group_id };
    if (id) await sb(`term_calendars?id=eq.${id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body });
    else id = (await sb('term_calendars', { ...T, method: 'POST', body: { ...body, section_key: sectionOfGrade(classes[0]), created_by: who.id } }))[0].id;
    for (const [i, t] of terms.entries()) {
      const row = { calendar_id: id, name: clean(t.name, 80), start_date: t.start_date, end_date: t.end_date, exam_name: clean(t.exam_name, 80) || null,
        exam_start: t.exam_start || null, exam_end: t.exam_end || null, off_dates: (t.off_dates || []).filter(isDate), sort: i };
      if (t.id) await sb(`terms?id=eq.${Number(t.id)}&calendar_id=eq.${id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body: row });
      else await sb('terms', { ...T, method: 'POST', prefer: 'return=minimal', body: row });
    }
    return { id };
  };
  const planCount = async (table, col, id) => (await sb(`lesson_schedules?${col}=eq.${id}&select=id`, T)).length;
  // Classes that are already over are the record of what was taught. They are kept for review, so a term
  // that has any of them cannot be deleted (its dates can still be edited).
  const keptHistory = async (termIds) => {
    if (!termIds.length) return 0;
    const sch = await sb(`lesson_schedules?term_id=in.(${termIds.join(',')})&select=id`, T);
    if (!sch.length) return 0;
    return (await sb(`lesson_schedule_items?schedule_id=in.(${sch.map(x => x.id).join(',')})&class_date=lt.${now()}&kind=in.(lesson,held)&select=id&limit=1`, T)).length;
  };
  const HISTORY_MSG = 'Classes that are already over are kept for review, so this cannot be deleted. You can change its dates or names instead.';
  A.term_delete = async (p, who) => {
    needManager(who);
    const id = Number(p.id), n = await planCount('lesson_schedules', 'term_id', id);
    if (await keptHistory([id])) return { error: HISTORY_MSG };
    if (n && !p.confirm) return { needs_confirm: true, plans: n };
    await sb(`terms?id=eq.${id}`, { ...T, method: 'DELETE', prefer: 'return=minimal' });
    return { deleted: true, plans: n };
  };
  A.calendar_delete = async (p, who) => {
    needManager(who);
    const id = Number(p.id), terms = await sb(`terms?calendar_id=eq.${id}&select=id`, T);
    if (await keptHistory(terms.map(t => t.id))) return { error: HISTORY_MSG };
    let n = 0; for (const t of terms) n += await planCount('lesson_schedules', 'term_id', t.id);
    if (n && !p.confirm) return { needs_confirm: true, plans: n };
    await sb(`term_calendars?id=eq.${id}`, { ...T, method: 'DELETE', prefer: 'return=minimal' });
    return { deleted: true, plans: n };
  };

  A.group_save = async (p, who) => {
    needManager(who);
    const name = clean(p.name, 80), session = clean(p.session, 20);
    if (!name || !session) return { error: 'Give the group a name and a session (year).' };
    const body = { name, session, note: clean(p.note, 300) || null };
    let id = Number(p.id) || null;
    if (id) await sb(`student_groups?id=eq.${id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body });
    else id = (await sb('student_groups', { ...T, method: 'POST', body: { ...body, created_by: who.id } }))[0].id;
    if (Array.isArray(p.student_ids)) {
      const ids = [...new Set(p.student_ids.map(s => clean(s, 40)).filter(Boolean))].slice(0, 2000);
      await sb(`student_group_members?group_id=eq.${id}`, { ...T, method: 'DELETE', prefer: 'return=minimal' });
      for (let i = 0; i < ids.length; i += 400) await sb('student_group_members', { ...T, method: 'POST', prefer: 'return=minimal', body: ids.slice(i, i + 400).map(s => ({ group_id: id, student_id: s, added_by: who.id })) });
    }
    return { id };
  };
  A.group_delete = async (p, who) => {
    needManager(who);
    const id = Number(p.id), used = await sb(`term_calendars?group_id=eq.${id}&select=id`, T);
    if (used.length && !p.confirm) return { needs_confirm: true, calendars: used.length };
    await sb(`student_groups?id=eq.${id}`, { ...T, method: 'DELETE', prefer: 'return=minimal' });
    return { deleted: true };
  };
  A.group_members = async (p, who) => {
    needManager(who);
    const members = await sb(`student_group_members?group_id=eq.${Number(p.id)}&select=student_id&limit=3000`, T);
    if (!members.length) return { students: [] };
    const ids = members.map(m => m.student_id);
    const out = [];
    for (let i = 0; i < ids.length; i += 100) {
      const rows = await sb(`students_data?student_id=in.(${ids.slice(i, i + 100).map(x => enc(x)).join(',')})&select=student_id,student_name,class,section&limit=200`, { schema: 'student' });
      out.push(...rows);
    }
    return { students: out.map(r => ({ id: r.student_id, name: r.student_name, class: r.class, section: r.section })) };
  };
  A.students_find = async (p, who) => {
    needManager(who);
    const q = [];
    if (clean(p.class)) q.push(`class=eq.${enc(clean(p.class))}`);
    if (clean(p.section)) q.push(`section=eq.${enc(clean(p.section))}`);
    if (clean(p.q, 60)) q.push(`student_name=ilike.*${enc(clean(p.q, 60).replace(/[*%]/g, ''))}*`);
    if (!q.length) return { students: [] };
    const rows = await sb(`students_data?${q.join('&')}&select=student_id,student_name,class,section&order=student_name.asc&limit=300`, { schema: 'student' });
    return { students: rows.map(r => ({ id: r.student_id, name: r.student_name, class: r.class, section: r.section })) };
  };

  // ── subject links ─────────────────────────────────────────────────────────────────────────────
  A.link_options = async () => {
    const books = await cached('books', 300e3, async () => {
      const [plans, rows] = await Promise.all([
        paged('lesson_plans?select=class_name,subject,version,chapter,lesson_number&order=id.asc'),
        sb('lesson_curricula?select=class_name,subject,version,chapter,lectures&limit=5000', T),
      ]);
      const by = new Map();
      const add = (r, numbers) => {
        const k = `${r.class_name}|${r.subject}|${r.version}`;
        const h = by.get(k) || { syllabus_class: r.class_name, book: r.subject, version: r.version, list: new Map() };
        const set = h.list.get(loose(r.chapter)) || new Set();
        numbers.forEach(n => set.add(Number(n))); h.list.set(loose(r.chapter), set); by.set(k, h);
      };
      plans.forEach(r => add(r, [r.lesson_number]));
      const fromPlans = new Set(by.keys());
      rows.filter(r => !fromPlans.has(`${r.class_name}|${r.subject}|${r.version}`)).forEach(r => add(r, (Array.isArray(r.lectures) ? r.lectures : []).map(l => l.lecture_number)));
      return [...by.values()].map(({ list, ...h }) => ({ ...h, chapters: list.size, lessons: [...list.values()].reduce((n, s) => n + s.size, 0) }));
    });
    return { books: books.slice().sort((a, b) => a.syllabus_class.localeCompare(b.syllabus_class) || a.book.localeCompare(b.book) || a.version.localeCompare(b.version)) };
  };
  // Every class and subject exactly as the routine has them: the routine decides the list and the names, a book link only adds the book.
  // A teacher sees the own subjects; Cord, VP, Admin and Class Cord see all.
  A.syllabus_classes = async (p, who) => {
    const [links, rows, versions] = await Promise.all([sb('lesson_subject_links?select=*&limit=2000', T), routineRows(), classVersions()]);
    const all = isManager(who) || who.has(['Class Cord']), groups = new Map(), spelt = new Map();      // "E. HW" and "E.HW": the commoner one
    for (const r of rows) for (const x of partsOf(r)) { const k = core.normKey(x.part), m = spelt.get(k) || new Map(); m.set(x.part, (m.get(x.part) || 0) + 1); spelt.set(k, m); }
    for (const r of rows) {
      if (!r.grade) continue;
      const version = versions[r.class_name] === 'English Version' ? 'English Version' : '', k = `${r.grade}|${version}`;
      for (const x of partsOf(r)) {
        if (!all && !x.teacher_ids.includes(who.id)) continue;
        const g = groups.get(k) || { grade: r.grade, version, sections: new Set(), subjects: new Set() }, key = core.normKey(x.part);
        g.sections.add(r.class_name); g.subjects.add(key); groups.set(k, g);
      }
    }
    return { groups: [...groups.values()].sort((a, b) => core.gradeRank(a.grade) - core.gradeRank(b.grade) || a.grade.localeCompare(b.grade) || a.version.localeCompare(b.version)).map(g => ({
      grade: g.grade, version: g.version, sections: [...g.sections].sort(),
      subjects: [...g.subjects].map(key => {
        const mine = links.filter(l => l.routine_class === g.grade && l.subject_key === key), link = mine.find(l => (l.for_version || '') === g.version) || mine.find(l => !l.for_version);
        return { name: [...spelt.get(key)].sort((a, b) => b[1] - a[1])[0][0], book: link ? link.book : null };
      }).sort((a, b) => core.subjectRank(a.name) - core.subjectRank(b.name) || a.name.localeCompare(b.name)),
    })) };
  };
  A.link_list = async () => {
    const [saved, rows] = await Promise.all([sb('lesson_subject_links?select=*&limit=2000', T), routineRows()]);
    const named = new Map(); for (const r of rows) for (const p of partsOf(r)) { const k = `${r.grade}|${core.normKey(p.part)}`; if (!named.has(k)) named.set(k, p.part); }
    const links = saved.map(l => ({ ...l, subject_part: named.get(`${l.routine_class}|${l.subject_key}`) || l.subject_part }))
      .sort((a, b) => core.gradeRank(a.routine_class) - core.gradeRank(b.routine_class) || core.subjectRank(a.subject_part) - core.subjectRank(b.subject_part) || a.subject_part.localeCompare(b.subject_part));
    const have = new Set(links.map(l => `${l.routine_class}|${l.subject_key}|${l.for_version || ''}`));
    const open = new Map(), versions = await classVersions();
    for (const r of rows) for (const p of partsOf(r)) {
      const version = versions[r.class_name] === 'English Version' ? 'English Version' : '';
      const key = `${r.grade}|${core.normKey(p.part)}|${version}`;
      if (have.has(key) || have.has(`${r.grade}|${core.normKey(p.part)}|`) || open.has(key)) continue;
      open.set(key, { routine_class: r.grade, subject_part: p.part, subject_key: core.normKey(p.part), for_version: version });
    }
    return { links, unlinked: [...open.values()].sort((a, b) => core.gradeRank(a.routine_class) - core.gradeRank(b.routine_class) || a.routine_class.localeCompare(b.routine_class) || a.subject_part.localeCompare(b.subject_part)) };
  };
  A.link_save = async (p, who) => {
    const routine_class = clean(p.routine_class, 30), subject_part = clean(p.subject_part, 80), subject_key = core.normKey(subject_part);
    if (!routine_class || !subject_key) return { error: 'Pick the class and subject to link.' };
    const rows = await routineRows();
    const teaches = rows.some(r => r.grade === routine_class && partsOf(r).some(x => core.normKey(x.part) === subject_key && x.teacher_ids.includes(who.id)));
    if (!isManager(who) && !teaches) return { error: 'Only a teacher of this subject, Cord, VP or Admin can link it.' };
    const syllabus_class = clean(p.syllabus_class, 60), book = clean(p.book, 120), version = clean(p.version, 40);
    const where = `class_name=eq.${enc(syllabus_class)}&subject=eq.${enc(book)}&version=eq.${enc(version)}&select=id&limit=1`;
    const found = (await sb(`lesson_plans?${where}`, T)).length || (await sb(`lesson_curricula?${where}`, T)).length;
    if (!found) return { error: 'That book is not in the syllabus or lesson plans yet.' };
    const for_version = p.for_version === 'English Version' ? 'English Version' : '';
    const body = { routine_class, subject_part, subject_key, syllabus_class, book, version, for_version, linked_by: who.id, updated_at: new Date().toISOString() };
    const all = await sb(`lesson_subject_links?routine_class=eq.${enc(routine_class)}&subject_key=eq.${enc(subject_key)}&select=id,for_version&limit=10`, T);
    const old = all.filter(l => (l.for_version || '') === for_version);
    if (old.length) await sb(`lesson_subject_links?id=eq.${old[0].id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body });
    else await sb('lesson_subject_links', { ...T, method: 'POST', prefer: 'return=minimal', body });
    return { saved: true };
  };
  A.link_delete = async (p, who) => {
    if (!isManager(who)) return { error: 'Only Cord, VP or Admin can remove a link.' };
    await sb(`lesson_subject_links?id=eq.${Number(p.id)}`, { ...T, method: 'DELETE', prefer: 'return=minimal' });
    return { deleted: true };
  };

  // ── my classes (for the routine and the planner) ──────────────────────────────────────────────
  A.my_classes = async (p, who) => {
    const rows = await routineRows(), ppl = await people();
    const tid = p.shortname ? (ppl.byShort.get(clean(p.shortname, 40).toLowerCase()) || '') : who.id;
    const links = await sb('lesson_subject_links?select=*&limit=2000', T);
    const linkBy = new Map(links.map(l => [`${l.routine_class}|${l.subject_key}`, l]));
    const mine = new Map(), flat = [];
    for (const r of rows) for (const part of partsOf(r)) {
      const key = core.normKey(part.part);
      part.teacher_ids.forEach((t, i) => flat.push({ grade: r.grade, subject_part: part.part, teacher_id: t, teacher_short: (r.teacher_shortnames || [])[i] || (ppl.byId.get(String(t)) || {}).short || t }));
      if (!part.teacher_ids.includes(tid)) continue;
      const k = `${r.class_name}|${key}`, e = mine.get(k) || { grade: r.grade, class_name: r.class_name, section: r.version, subject_part: part.part, subject_key: key, choose: part.choose, periods: 0, link: linkBy.get(`${r.grade}|${key}`) || null };
      e.periods++; mine.set(k, e);
    }
    const partners = core.partnersByClass(flat, tid);
    const waiting = await sb('lesson_plan_proposals?status=eq.pending&select=class_name,subject_part,approvals&limit=500', T);
    for (const e of mine.values()) {
      const open = waiting.filter(w => w.class_name === e.class_name && core.normKey(w.subject_part) === e.subject_key);
      if (open.length) e.proposal = open.some(w => !(w.approvals || {})[tid]) ? 'answer' : 'waiting';
    }
    return { classes: [...mine.values()].sort((a, b) => a.class_name.localeCompare(b.class_name) || a.subject_part.localeCompare(b.subject_part)), partners };
  };

  // ── Gemini: draft the lessons of a chapter ────────────────────────────────────────────────────
  // Same rules as the AI lesson-plan draft: an Admin can block one person or set a daily limit.
  async function aiAllowed(id) {
    const asker = 't:' + String(id), P = { schema: 'public' };
    try {
      const [rule] = await sb(`ai_user_rules?asker=eq.${enc(asker)}&select=lesson_blocked,lesson_per_day`, P);
      if (rule && rule.lesson_blocked) return 'AI drafts are switched off for your account. Please ask an Admin.';
      const [def] = await sb('ai_settings?key=eq.ai_use&select=value', P);
      const limit = rule && rule.lesson_per_day != null ? Number(rule.lesson_per_day) : Number(def && def.value && def.value.lesson_per_day);
      if (Number.isFinite(limit)) {
        const since = new Date(Date.now() - 24 * 3600e3).toISOString();
        const used = await sb(`ai_usage?asker=eq.${enc(asker)}&ok=eq.true&at=gte.${enc(since)}&select=id&limit=${limit + 1}`, P);
        if (used.length >= limit) return `You have used your ${limit} AI drafts for today. Please try again tomorrow, or ask an Admin to raise your limit.`;
      }
    } catch { /* if the rules cannot be read, do not stop teachers working */ }
    return null;
  }
  const aiLog = (id, ok, err, ctx) => sb('ai_usage', { schema: 'public', method: 'POST', prefer: 'return=minimal',
    body: { asker: 't:' + String(id), model: 'gemini-flash', ok, error: err ? String(err).slice(0, 300) : null, class_name: ctx.class_name, subject: ctx.subject, chapter: ctx.chapter } }).catch(() => {});

  A.suggest_lessons = async (p, who) => {
    const className = clean(p.class_name, 40), part = clean(p.subject_part, 80), partKey = core.normKey(part), chapter = clean(p.chapter, 200);
    if (!chapter) return { error: 'Pick a chapter first.' };
    if (!isManager(who) && !(await teachesPart(who, className, partKey))) return { error: 'Only a teacher of this subject can ask for lesson drafts.' };
    const grade = await gradeOf(className), link = grade ? await linkFor(grade, partKey, await versionOf(className)) : null;
    if (!link) return { error: 'Link this subject to its book first.' };
    if (!askAi) return { error: 'Gemini is not set up yet. Ask an Admin to add the Gemini key in AI settings.' };
    const blocked = await aiAllowed(who.id);
    if (blocked) return { error: blocked };
    const bangla = /bangla/i.test(link.version);
    const prompt = `You help teachers in Bangladesh plan lessons from the NCTB textbook. Book: "${link.book}", class ${link.syllabus_class}, ${link.version}. Chapter: "${chapter}".\n` +
      `List the lessons (class periods) needed to teach this chapter, in teaching order, from what the NCTB book teaches in that chapter. Between 2 and 12 lessons, one class period each.\n` +
      `Write each topic as a short title of 3 to 12 words${bangla ? ' in Bangla' : ' in English'}. No numbering inside the title, no extra words.\n` +
      `Answer with JSON only, in this shape: [{"n":1,"topic":"..."},{"n":2,"topic":"..."}]`;
    const ctx = { class_name: link.syllabus_class, subject: link.book, chapter };
    let text;
    try { text = await askAi(prompt); }
    catch (e) {
      if (e.message === 'NO_KEY') return { error: 'Gemini is not set up yet. Ask an Admin to add the Gemini key in AI settings.' };
      await aiLog(who.id, false, e.message, ctx); return { error: 'Gemini could not answer just now. Please try again in a minute.' };
    }
    let list;
    try { list = JSON.parse(String(text).replace(/```json\s*|```\s*/g, '').trim()); } catch { list = null; }
    list = (Array.isArray(list) ? list : []).map((l, i) => ({ n: i + 1, topic: clean(l && l.topic, 160) })).filter(l => l.topic).slice(0, 12);
    if (list.length < 2) { await aiLog(who.id, false, 'bad answer', ctx); return { error: 'Gemini gave an answer that could not be used. Please try again.' }; }
    await aiLog(who.id, true, null, ctx);
    return { lessons: list, source: 'gemini', note: 'Draft from Gemini. Check it against the book before you rely on it.' };
  };

  // ── planner ───────────────────────────────────────────────────────────────────────────────────
  // from October the next year's session is the one being prepared
  const comingSession = () => Number(String(now()).slice(0, 4)) + (String(now()).slice(5, 7) >= '10' ? 1 : 0);
  const sessionNow = async () => {
    await ensureTerms(comingSession());
    const cals = await sb('term_calendars?select=session,terms(start_date,end_date)&limit=500', T), t = now();
    const hit = cals.find(c => (c.terms || []).some(x => String(x.start_date).slice(0, 10) <= t && t <= String(x.end_date).slice(0, 10)));
    return hit ? hit.session : (cals.map(c => c.session).sort().pop() || String(t).slice(0, 4));
  };
  // A school class with no term calendar for a session gets one from the exam dates of the academic calendar.
  let filling = Promise.resolve();
  const ensureTerms = session => (filling = filling.then(() => fillTerms(String(session))).catch(e => console.error('terms from calendar', e.message)));
  async function fillTerms(session) {
    const year = session.slice(0, 4);
    if (!/^\d{4}$/.test(year) || Number(year) < comingSession()) return;            // past sessions are left alone
    for (const section of ['school', 'college', 'honours']) await fillSection(session, year, section);
  }
  async function fillSection(session, year, section) {
    const have = await sb(`term_calendars?section_key=eq.${section}&group_id=is.null&session=eq.${enc(session)}&select=classes&limit=200`, T);
    const covered = new Set(have.flatMap(c => c.classes || []));
    const grades = [...new Set((await routineRows(section)).map(r => r.grade).filter(g => g && !covered.has(g)))];
    if (!grades.length) return;
    const events = (await sb(`calendar_events?event_type=eq.exam&event_date=gte.${year}-01-01&event_date=lte.${year}-12-31&select=title,event_date,end_date,audience&order=event_date.asc&limit=1000`, T))
      .filter(e => !(e.audience && Array.isArray(e.audience.sections)) || e.audience.sections.includes(section));
    for (const c of (section === 'school' ? calendarsFor : higherCalendarsFor)(events, grades, session)) {
      const [made] = await sb('term_calendars', { ...T, method: 'POST', body: { name: c.name, session, classes: c.classes, group_id: null, section_key: section, created_by: 'calendar' } });
      await sb('terms', { ...T, method: 'POST', prefer: 'return=minimal', body: c.terms.map((t, i) => ({ calendar_id: made.id, ...t, off_dates: [], sort: i })) });
    }
  }
  const termsFor = async (grade, session) => {
    await ensureTerms(session);
    const cals = await sb(`term_calendars?section_key=eq.${sectionOfGrade(grade)}&group_id=is.null&session=eq.${enc(session)}&select=id,name,session,classes,terms(*)&limit=200`, T);
    const out = [];
    for (const c of cals) if ((c.classes || []).includes(grade)) for (const t of c.terms || []) out.push({ ...t, calendar: { id: c.id, name: c.name, session: c.session, classes: c.classes, section_key: 'school' } });
    return out.sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
  };

  A.plan_context = async (p, who) => {
    const className = clean(p.class_name, 40), part = clean(p.subject_part, 80), partKey = core.normKey(part);
    const grade = await gradeOf(className);
    if (!grade || !partKey) return { error: 'That class and subject are not in the routine.' };
    const teachers = await partTeachers(className, partKey);
    const may = isManager(who) || teachers.some(t => t.id === who.id);
    const session = clean(p.session, 20) || await sessionNow();
    const version = await versionOf(className);
    const [link, terms, schedules, sessionsRows] = await Promise.all([
      linkFor(grade, partKey, version), termsFor(grade, session),
      sb(`lesson_schedules?class_name=eq.${enc(className)}&subject_part=eq.${enc(part)}&select=*,tracks:lesson_schedule_tracks(id,teacher_id,scope,lesson_keys,reserve_count,mode)&limit=100`, T),
      sb(`term_calendars?section_key=eq.${sectionOfGrade(grade)}&group_id=is.null&select=session,classes&limit=500`, T),
    ]);
    const ppl = await people();
    const proposals = await sb(`lesson_plan_proposals?class_name=eq.${enc(className)}&subject_part=eq.${enc(part)}&select=*&order=id.desc&limit=100`, T);
    const claims = terms.length ? await sb(`lesson_claims?class_name=eq.${enc(className)}&subject_part=eq.${enc(part)}&select=term_id,teacher_id,lesson&limit=5000`, T) : [];
    const termOut = [];
    for (const t of terms) {
      const syl = await syllabus.rowFor(t.calendar.id, grade, syllabus.key(partKey, version));
      const all = await slotsForTerm(t, className, partKey);
      const partners = [];
      const t0 = now(), ahead = list => list.filter(s => s.date >= t0).length;
      for (const tc of teachers) { const own = (await slotsForTerm(t, className, partKey, tc.id)).slots; partners.push({ ...tc, classes: own.length, left: ahead(own) }); }
      const sched = schedules.find(s => s.term_id === t.id) || null, left = ahead(all.slots);
      if (sched) sched.tracks = (sched.tracks || []).filter(live);
      termOut.push({ id: t.id, name: t.name, session, calendar: t.calendar.name, start_date: t.start_date, end_date: t.end_date, exam_name: t.exam_name, exam_start: t.exam_start, exam_end: t.exam_end,
        classes: all.slots.length, left, together: Math.max(0, partners.reduce((n, x) => n + x.left, 0) - left), lost: all.lost, partners, schedule: sched,
        syllabus: { status: syl ? syl.status : 'new', approved: !!(syl && syl.approved), calendar_id: t.calendar.id }, chapters: link ? await approvedChapters(syl, t.id, link) : [],
        claims: claims.filter(c => c.term_id === t.id).map(c => ({ teacher_id: c.teacher_id, lesson: c.lesson })), ...proposalOut(proposals.find(x => x.term_id === t.id), teachers, ppl, who) });
    }
    // earlier plans of the same grade and subject (any section, any earlier session) to carry forward
    const earlier = await sb(`lesson_schedules?subject_part=eq.${enc(part)}&select=id,class_name,scope,reserve_count,created_at,term:terms(name,calendar:term_calendars(session,classes))&order=id.desc&limit=200`, T);
    const carry = earlier.filter(e => e.term && e.term.calendar && e.term.calendar.session < session && (e.term.calendar.classes || []).includes(grade))
      .map(e => ({ id: e.id, class_name: e.class_name, term: e.term.name, session: e.term.calendar.session, scope: e.scope, reserve: e.reserve_count }));
    return {
      class_name: className, subject_part: part, grade, session, today: now(), may, manager: isManager(who), me: who.id,
      sessions: [...new Set(sessionsRows.filter(r => (r.classes || []).includes(grade)).map(r => r.session).concat([session]))].sort().reverse(),
      link, for_version: version, terms: termOut, carry,
      chapters: [],
      partners: teachers.map(t => ({ ...t })), choose: false, me_short: (ppl.byId.get(who.id) || {}).short || '',
    };
  };

  // The lessons and settings of an earlier plan, as planner form values.
  A.carry_source = async (p, who) => {
    const [s] = await sb(`lesson_schedules?id=eq.${Number(p.schedule_id)}&select=*,tracks:lesson_schedule_tracks(teacher_id,scope,lesson_keys),link:lesson_subject_links(*)`, T);
    if (!s) return { error: 'That plan was not found.' };
    const byChapter = new Map(), owners = {};
    for (const t of s.tracks) for (const k of t.lesson_keys || []) {
      const set = byChapter.get(k.curriculum_id) || new Set(); set.add(k.lecture_number); byChapter.set(k.curriculum_id, set);
      if (t.teacher_id) owners[k.curriculum_id] = owners[k.curriculum_id] && owners[k.curriculum_id] !== t.teacher_id ? 'both' : t.teacher_id;
    }
    return { schedule_id: s.id, scope: s.scope, reserve: s.reserve_count, mode: s.mode, owners,
      selection: [...byChapter.entries()].map(([chapter_id, set]) => ({ chapter_id, lectures: [...set].sort((a, b) => a - b) })), link: s.link || null };
  };

  // Work out the plan(s) for a term from the planner form. Writes nothing.
  async function buildPlans(p, who) {
    const className = clean(p.class_name, 40), part = clean(p.subject_part, 80), partKey = core.normKey(part);
    const term = await termWithCalendar(Number(p.term_id));
    if (!term) throw new Failure('Pick a term first.');
    const grade = await gradeOf(className);
    if (!grade || !(term.calendar.classes || []).includes(grade)) throw new Failure('This term is not for this class.');
    const version = await versionOf(className);
    const link = await linkFor(grade, partKey, version);
    if (!link) throw new Failure('Link this subject to its book first.');
    const teachers = await partTeachers(className, partKey);
    const syl = await syllabus.rowFor(term.calendar.id, grade, syllabus.key(partKey, version));
    const chapters = await approvedChapters(syl, term.id, link);
    if (!syl || !syl.approved) throw new Failure('The syllabus of this subject is not approved yet. Prepare it and send it for approval first.');
    if (!chapters.length) throw new Failure('The approved syllabus has no lessons in this term.');
    const scope = ['shared', 'mine', 'split', 'partial'].includes(p.scope) ? p.scope : 'shared';
    const reserve = Math.max(0, Math.floor(num(p.reserve))), mode = p.mode === 'front' ? 'front' : 'even';
    // everything approved for the term is taught
    let selection = chapters.map(c => ({ chapter_id: c.id, lectures: 'all' }));
    const t0 = now();
    // "only my classes": one teacher's own chapters over that teacher's own classes; nobody else's classes are used
    const target = teachers.some(t => t.id === String(p.teacher_id || '')) ? String(p.teacher_id) : who.id;
    let defs = [];                                                   // [{teacher_id, lessons}]
    if (scope === 'shared') defs = [{ teacher_id: null, lessons: pickLessons(chapters, selection) }];
    else if (scope === 'mine') {
      if (!teachers.some(t => t.id === target)) throw new Failure('Only a teacher of this section has classes of their own here. Pick one of the partners.');
      selection = (Array.isArray(p.selection) ? p.selection : []).filter(s => chapters.some(c => c.id === Number(s.chapter_id)));
      const lessons = pickLessons(chapters, selection);
      if (!lessons.length) throw new Failure('Tick at least one chapter or lesson for these classes.');
      defs = [{ teacher_id: target, lessons }];
    }
    else {
      // an owner is named per lesson ("chapter:lesson") or else per chapter; 'both' (partly shared) goes in turn
      const owners = p.owners || {}, ids = teachers.map(t => t.id);
      if (scope === 'partial' && ids.length < 2) throw new Failure('Partly shared needs at least two partners.');
      const clash = claimClashes(await claimsOf(term.id, className, part), teachers);
      if (clash.length) throw new Failure(`${clash.length} lesson(s) are picked by two partners. One of them has to give each up first.`);
      const share = new Map(ids.map(id => [id, []]));
      let turn = 0, missing = 0;
      for (const l of pickLessons(chapters, selection)) {
        const owner = String(owners[l.key] || owners[l.lesson_key.curriculum_id] || '');
        if (owner === 'both' && scope === 'partial') share.get(ids[turn++ % ids.length]).push(l);
        else if (share.has(owner)) share.get(owner).push(l);
        else missing++;
      }
      if (missing) throw new Failure(`${missing} lesson(s) have no owner. Give each to a partner${scope === 'partial' ? ' or share it' : ''}.`);
      defs = ids.filter(id => share.get(id).length).map(id => ({ teacher_id: id, lessons: share.get(id) }));
    }
    const [old] = await sb(`lesson_schedules?term_id=eq.${term.id}&class_name=eq.${enc(className)}&subject_part=eq.${enc(part)}&select=id,scope,tracks:lesson_schedule_tracks(id,teacher_id,lesson_keys,reserve_count)&limit=1`, T);
    let existing = old ? await sb(`lesson_schedule_items?schedule_id=eq.${old.id}&class_date=lt.${t0}&kind=eq.lesson&select=track_id,lesson_key`, T) : [];
    // a lesson the partner taught in a plan of their own can still be planned for my classes
    if (scope === 'mine') existing = existing.filter(e => old.tracks.some(t => t.id === e.track_id && (!t.teacher_id || t.teacher_id === target)));
    const tracks = [];
    let totalSlots = 0; const raw = [];
    for (const d of defs) { const s = await slotsForTerm(term, className, partKey, d.teacher_id); raw.push(s); totalSlots += s.slots.filter(x => x.date >= t0).length; }
    for (const [i, d] of defs.entries()) {
      const slots = raw[i].slots.filter(x => x.date >= t0);
      const done = new Set(existing.map(e => keyOf(e.lesson_key)));
      const lessons = d.lessons.filter(l => !done.has(l.key));
      const share = (scope === 'split' || scope === 'partial') && totalSlots ? Math.round(reserve * slots.length / totalSlots) : reserve;
      const plan = core.makePlan(slots, lessons, Math.min(share, slots.length), mode);
      tracks.push({ teacher_id: d.teacher_id, teacher: d.teacher_id ? (await people()).byId.get(String(d.teacher_id)) : null, plan, lost: raw[i].lost, lessons: d.lessons, classes: slots.length, reserve: Math.min(share, slots.length) });
    }
    if (!totalSlots) throw new Failure(scope === 'mine' ? 'There are no classes of this teacher left in this term.' : 'There are no classes left in this term.');
    return { term, className, part, partKey, grade, link, scope, reserve, mode, tracks, chapters, selection, teachers, target, old: old || null, kept: existing.length };
  }
  const cellsOut = plan => plan.slots.map((s, i) => ({ i, date: s.date, period: s.period, state: core.cellState(plan, i), lessons: plan.cells[i].map(l => ({ key: l.key, topic: l.topic, chapter: l.chapter, pinned: !!l.pinned, added: !!l.added, portion: l.portion || null })) }));
  const statsOut = t => ({ teacher_id: t.teacher_id, teacher: t.teacher ? t.teacher.name : null, classes: t.classes, lessons: t.lessons.length, reserve: t.reserve, spare: t.plan.spare, short: t.plan.short, beyond: t.plan.overflow.length, lost: t.lost });

  A.preview = async (p, who) => {
    const b = await buildPlans(p, who), t0 = now(), ppl = await people();
    const tracks = b.tracks.map(t => ({ ...statsOut(t), cells: cellsOut(t.plan) })), overlap = [];
    // next to my own plan: what the partners already planned for their own classes
    if (b.scope === 'mine' && b.old && b.old.scope !== 'shared') {
      const keys = new Set(b.tracks[0].lessons.map(l => l.key));
      for (const tr of b.old.tracks.filter(t => live(t) && t.teacher_id && t.teacher_id !== b.target && b.teachers.some(x => x.id === t.teacher_id))) {
        const { plan } = await trackPlan({ term: b.term, class_name: b.className, subject_part: b.part }, tr);
        const cells = cellsOut(plan).filter(c => c.date >= t0), name = nameOf(ppl, tr.teacher_id);
        tracks.push({ teacher_id: tr.teacher_id, teacher: name, existing: true, classes: cells.length, lessons: cells.reduce((n, c) => n + c.lessons.length, 0), reserve: 0, spare: cells.filter(c => !c.lessons.length).length, short: 0, beyond: plan.overflow.length, lost: {}, cells });
        const both = (tr.lesson_keys || []).filter(k => keys.has(keyOf(k)));
        for (const c of b.chapters) { const n = both.filter(k => k.curriculum_id === c.id).length; if (n) overlap.push({ chapter: c.chapter, teacher: name, lessons: n }); }
      }
    }
    const all = (await slotsForTerm(b.term, b.className, b.partKey)).slots.filter(s => s.date >= t0);
    return { scope: b.scope, target: b.scope === 'mine' ? b.target : null, kept: b.kept, tracks, overlap, board: boardOut(all, await whoByClass(b.term, b.className, b.partKey, b.teachers)), needs: askedFor(b, who) };
  };

  // Whose OK a plan needs. A teacher's own classes are their own business, unless that would break a plan
  // the partners agreed for all classes together.
  function askedFor(b, who) {
    const agreed = b.old && b.old.scope !== 'mine' && b.old.tracks.some(live);
    return b.teachers.filter(t => t.id !== who.id && (b.scope !== 'mine' || agreed || t.id === b.target)).map(t => t.id);
  }
  // A replaced track loses its coming classes; the classes already over stay for review.
  async function retireTrack(id) {
    const past = await sb(`lesson_schedule_items?track_id=eq.${id}&class_date=lt.${now()}&select=id&limit=1`, T);
    if (!past.length) return sb(`lesson_schedule_tracks?id=eq.${id}`, { ...T, method: 'DELETE', prefer: 'return=minimal' });
    await sb(`lesson_schedule_items?track_id=eq.${id}&class_date=gte.${now()}`, { ...T, method: 'DELETE', prefer: 'return=minimal' });
    await sb(`lesson_schedule_tracks?id=eq.${id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body: { lesson_keys: [] } });
  }

  async function applyPlans(b, actor, carriedFrom) {
    const who = { id: String(actor) }, t0 = now();
    let [sch] = await sb(`lesson_schedules?term_id=eq.${b.term.id}&class_name=eq.${enc(b.className)}&subject_part=eq.${enc(b.part)}&select=*&limit=1`, T);
    const fields = { link_id: b.link.id, scope: b.scope, reserve_count: b.reserve, mode: b.mode, updated_at: new Date().toISOString(), carried_from: Number(carriedFrom) || (sch && sch.carried_from) || null };
    if (sch) await sb(`lesson_schedules?id=eq.${sch.id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body: fields });
    else [sch] = await sb('lesson_schedules', { ...T, method: 'POST', body: { ...fields, term_id: b.term.id, section_key: (b.term.calendar && b.term.calendar.section_key) || 'school', class_name: b.className, subject_part: b.part, created_by: who.id } });
    const have = await sb(`lesson_schedule_tracks?schedule_id=eq.${sch.id}&select=id,teacher_id`, T);
    const keep = new Set();
    for (const t of b.tracks) {
      let tr = have.find(h => (h.teacher_id || null) === (t.teacher_id || null));
      const body = { scope: b.scope, lesson_keys: t.lessons.map(l => l.lesson_key), reserve_count: t.reserve, mode: b.mode };
      if (tr) await sb(`lesson_schedule_tracks?id=eq.${tr.id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body });
      else [tr] = await sb('lesson_schedule_tracks', { ...T, method: 'POST', body: { ...body, schedule_id: sch.id, teacher_id: t.teacher_id } });
      keep.add(tr.id);
      await saveTrackItems(sch, tr.id, t.plan, who.id, t0);
    }
    // my own plan leaves the partners' own plans alone; a plan for everyone, or of somebody who left, makes way
    for (const h of have) if (!keep.has(h.id) && (b.scope !== 'mine' || !h.teacher_id || !b.teachers.some(t => t.id === h.teacher_id))) await retireTrack(h.id);
    await logIt(sch.id, who.id, 'save', { scope: b.scope, reserve: b.reserve, tracks: b.tracks.length, carried_from: fields.carried_from });
    const load = await checkLoad(sch.id, who);
    return { schedule_id: sch.id, load };
  }

  // ── agreement: the syllabus and its division count only when every partner has accepted ─────────────
  const nameOf = (ppl, id) => (ppl.byId.get(String(id)) || {}).name || String(id);
  async function tell(userIds, title, message, data) {
    const rows = [...new Set(userIds.map(String))].map(user_id => ({ user_id, type: 'lesson_agree', title, message, data }));
    if (!rows.length) return;
    try { notifyRows ? await notifyRows(rows) : await sb('notifications', { ...T, method: 'POST', prefer: 'return=minimal', body: rows }); } catch { /* a missed message must not undo the change */ }
  }
  // What the partner is asked to accept, in words.
  function summaryOf(b, ppl) {
    const owners = b.owners || {};
    return {
      scope: b.scope, reserve: b.reserve, mode: b.mode,
      chapters: b.chapters.filter(c => b.selection.some(s => Number(s.chapter_id) === c.id)).map(c => {
        const list = pickLessons(b.chapters, b.selection.filter(s => Number(s.chapter_id) === c.id));
        const each = new Map();
        for (const l of list) { const o = String(owners[l.key] || owners[c.id] || ''); each.set(o, (each.get(o) || 0) + 1); }
        const label = o => (o === 'both' ? 'Shared, lesson by lesson' : nameOf(ppl, o));
        const teacher = b.scope === 'shared' ? 'Everyone' : b.scope === 'mine' ? nameOf(ppl, b.tracks[0] && b.tracks[0].teacher_id) : each.size === 1 ? label([...each.keys()][0]) : [...each].map(([o, n]) => `${label(o)} (${n})`).join(', ');
        return { chapter: c.chapter, teacher, topics: list.map(l => l.topic).filter(Boolean), lessons: list.length };
      }),
    };
  }
  function proposalOut(x, teachers, ppl, who) {
    if (!x) return {};
    if (x.status === 'rejected') return { declined: { by_name: nameOf(ppl, x.decided_by), note: x.note || '' } };
    if (x.status !== 'pending') return {};
    const approvals = x.approvals || {};
    const list = asked(x, teachers).map(t => ({ id: t.id, name: t.name, done: !!approvals[t.id], by_name: (approvals[t.id] || {}).by_name || '', note: (approvals[t.id] || {}).note || '' }));
    return { proposal: {
      id: x.id, by: x.proposed_by, by_name: nameOf(ppl, x.proposed_by), at: x.created_at, summary: x.summary, payload: x.payload, approvals: list,
      mine: list.some(a => a.id === who.id && !a.done), can_override: isManager(who), can_withdraw: isManager(who) || x.proposed_by === who.id,
    } };
  }
  const asked = (x, teachers) => { const ids = x.payload && x.payload.ask; return Array.isArray(ids) ? teachers.filter(t => ids.includes(t.id)) : teachers; };
  const openProposal = async id => {
    const [x] = await sb(`lesson_plan_proposals?id=eq.${Number(id)}&select=*`, T);
    if (!x || x.status !== 'pending') throw new Failure('That proposal is no longer waiting. Open the plan again.');
    return x;
  };
  const patchProposal = (id, body) => sb(`lesson_plan_proposals?id=eq.${id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body });
  // Records the approvals and, once nobody is left, puts the plan into the routine.
  async function settle(x, approvals, teachers, decider) {
    const left = asked(x, teachers).filter(t => !approvals[t.id]);
    if (left.length) { await patchProposal(x.id, { approvals }); return { pending: true, waiting: left.map(t => t.name) }; }
    const b = await buildPlans(x.payload, { id: x.proposed_by });
    const out = await applyPlans(b, x.proposed_by, x.payload.carried_from);
    await patchProposal(x.id, { approvals, status: 'accepted', decided_by: decider, decided_at: new Date().toISOString() });
    await logIt(out.schedule_id, decider, 'agreed', { proposal: x.id, approvals });
    await tell(teachers.map(t => t.id).filter(id => id !== decider), 'Lesson plan agreed', `${x.class_name} ${x.subject_part}: the plan is agreed and now in the routine.`, { class_name: x.class_name, subject_part: x.subject_part });
    return out;
  }

  // ── lessons the partners pick for themselves; a lesson picked twice has to be given up by one ───────
  const claimsOf = (termId, className, part) => sb(`lesson_claims?term_id=eq.${Number(termId)}&class_name=eq.${enc(className)}&subject_part=eq.${enc(part)}&select=teacher_id,lesson&limit=5000`, T);
  function claimClashes(claims, teachers) {
    const by = new Map();
    for (const c of claims) if (teachers.some(t => t.id === c.teacher_id)) by.set(c.lesson, (by.get(c.lesson) || 0) + 1);
    return [...by].filter(([, n]) => n > 1).map(([lesson]) => lesson);
  }
  async function claimScope(p, who) {
    const className = clean(p.class_name, 40), part = clean(p.subject_part, 80), termId = Number(p.term_id);
    const teachers = await partTeachers(className, core.normKey(part));
    if (!teachers.some(t => t.id === who.id)) throw new Failure('Only the partners of this section pick lessons.');
    const lessons = [...new Set((Array.isArray(p.lessons) ? p.lessons : []).map(v => clean(v, 40)).filter(v => /^\d+:\d+$/.test(v)))].slice(0, 2000);
    if (!termId || !lessons.length) throw new Failure('Pick a term and a lesson.');
    return { className, part, termId, teachers, lessons, where: `lesson_claims?term_id=eq.${termId}&class_name=eq.${enc(className)}&subject_part=eq.${enc(part)}&lesson=in.(${lessons.map(enc).join(',')})` };
  }
  A.claim_set = async (p, who) => {
    const c = await claimScope(p, who);
    await sb(`${c.where}&teacher_id=eq.${enc(who.id)}`, { ...T, method: 'DELETE', prefer: 'return=minimal' });
    if (p.mine) await sb('lesson_claims', { ...T, method: 'POST', prefer: 'return=minimal', body: c.lessons.map(lesson => ({ term_id: c.termId, class_name: c.className, subject_part: c.part, teacher_id: who.id, lesson })) });
    const claims = await claimsOf(c.termId, c.className, c.part);
    if (p.mine && claimClashes(claims, c.teachers).some(l => c.lessons.includes(l))) await tell(c.teachers.map(t => t.id).filter(id => id !== who.id), 'A lesson is picked twice', `${c.className} ${c.part}: you and a partner picked the same lesson. Open Lesson Distribution to decide who takes it.`, { class_name: c.className, subject_part: c.part });
    return { claims };
  };
  // either of the two decides: the named teacher keeps the lesson, the others give it up
  A.claim_resolve = async (p, who) => {
    const c = await claimScope(p, who), keep = clean(p.teacher_id, 40);
    if (!c.teachers.some(t => t.id === keep)) return { error: 'Pick one of the partners.' };
    const before = await claimsOf(c.termId, c.className, c.part);
    for (const lesson of c.lessons) {
      const holders = before.filter(x => x.lesson === lesson).map(x => x.teacher_id);
      if (!holders.includes(who.id)) return { error: 'Only a teacher who picked this lesson can decide.' };
      if (!holders.includes(keep)) return { error: 'That teacher has not picked this lesson.' };
    }
    await sb(`${c.where}&teacher_id=in.(${c.teachers.map(t => t.id).filter(id => id !== keep).map(enc).join(',')})`, { ...T, method: 'DELETE', prefer: 'return=minimal' });
    return { claims: await claimsOf(c.termId, c.className, c.part) };
  };
  const syllabus = addSyllabusActions(A, { sb, T, enc, clean, core, Failure, now, routineRows, partsOf, people, isManager, tell, slotsForTerm, termsFor, linkFor, bookChapters, sessionNow, classVersions, askAi, aiAllowed, aiLog });

  A.save = async (p, who) => {
    const b = await buildPlans(p, who);
    if (!isManager(who) && !(await teachesPart(who, b.className, b.partKey))) return { error: 'Only a teacher of this subject, Cord, VP or Admin can plan it.' };
    if (b.scope === 'mine' && b.target !== who.id && !isManager(who)) return { error: 'You can plan your own classes only. Your partner plans theirs.' };
    b.owners = p.owners || {};
    const approvals = {}, need = askedFor(b, who);
    if (b.teachers.some(t => t.id === who.id)) approvals[who.id] = { at: new Date().toISOString() };
    // nobody else to ask
    const ppl = await people();
    if (!need.length) {
      const out = await applyPlans(b, who.id, p.carried_from);
      // the partners see what was taken, and can plan the rest
      if (b.scope === 'mine') await tell(b.teachers.map(t => t.id).filter(id => id !== who.id), 'Your partner planned their own classes', `${b.className} ${b.part}: ${nameOf(ppl, b.target)} planned ${b.tracks[0].lessons.length} lesson(s) for their own classes. Your classes are not changed. Open Lesson Distribution to see what is left.`, { class_name: b.className, subject_part: b.part });
      return out;
    }
    // a newer proposal replaces the one still waiting
    const open = await sb(`lesson_plan_proposals?term_id=eq.${b.term.id}&class_name=eq.${enc(b.className)}&subject_part=eq.${enc(b.part)}&status=eq.pending&select=id`, T);
    for (const o of open) await patchProposal(o.id, { status: 'withdrawn', decided_by: who.id, decided_at: new Date().toISOString() });
    const payload = { class_name: b.className, subject_part: b.part, term_id: b.term.id, scope: b.scope, reserve: b.reserve, mode: b.mode, selection: p.selection, owners: p.owners, carried_from: p.carried_from, teacher_id: b.scope === 'mine' ? b.target : undefined, ask: [...new Set([...need, ...Object.keys(approvals)])] };
    const [x] = await sb('lesson_plan_proposals', { ...T, method: 'POST', body: { term_id: b.term.id, class_name: b.className, subject_part: b.part, payload, summary: summaryOf(b, ppl), proposed_by: who.id, approvals, status: 'pending', created_at: new Date().toISOString() } });
    const waiting = b.teachers.filter(t => need.includes(t.id));
    await tell(waiting.map(t => t.id), 'Lesson plan needs your OK', `${b.className} ${b.part}: ${nameOf(ppl, who.id)} proposed a plan. Open Lesson Distribution to accept or decline.`, { class_name: b.className, subject_part: b.part, proposal_id: x.id });
    return { pending: true, proposal_id: x.id, waiting: waiting.map(t => t.name) };
  };
  A.proposal_answer = async (p, who) => {
    const x = await openProposal(p.proposal_id);
    const teachers = await partTeachers(x.class_name, core.normKey(x.subject_part));
    if (!asked(x, teachers).some(t => t.id === who.id)) return { error: 'Only the partners of this section answer a proposal.' };
    if (!p.accept) {
      await patchProposal(x.id, { status: 'rejected', decided_by: who.id, note: clean(p.note, 300) || null, decided_at: new Date().toISOString() });
      const ppl = await people();
      await tell([x.proposed_by].filter(id => id !== who.id), 'Lesson plan declined', `${x.class_name} ${x.subject_part}: ${nameOf(ppl, who.id)} declined the plan.${p.note ? ' ' + clean(p.note, 300) : ''}`, { class_name: x.class_name, subject_part: x.subject_part });
      return { declined: true };
    }
    return settle(x, { ...(x.approvals || {}), [who.id]: { at: new Date().toISOString() } }, teachers, who.id);
  };
  A.proposal_override = async (p, who) => {
    needManager(who);
    const note = clean(p.note, 300);
    if (!note) return { error: 'Write a note saying why you are approving for the partner.' };
    const x = await openProposal(p.proposal_id);
    const teachers = await partTeachers(x.class_name, core.normKey(x.subject_part));
    const ppl = await people(), approvals = { ...(x.approvals || {}) };
    for (const t of asked(x, teachers)) if (!approvals[t.id]) approvals[t.id] = { at: new Date().toISOString(), by: who.id, by_name: nameOf(ppl, who.id), note };
    return settle(x, approvals, teachers, who.id);
  };
  A.proposal_withdraw = async (p, who) => {
    const x = await openProposal(p.proposal_id);
    if (!isManager(who) && x.proposed_by !== who.id) return { error: 'Only the person who proposed it can withdraw it.' };
    await patchProposal(x.id, { status: 'withdrawn', decided_by: who.id, decided_at: new Date().toISOString() });
    return { withdrawn: true };
  };

  // ── reading and changing one plan ─────────────────────────────────────────────────────────────
  async function loadSchedule(id) {
    const [s] = await sb(`lesson_schedules?id=eq.${Number(id)}&select=*,tracks:lesson_schedule_tracks(*)`, T);
    if (!s) throw new Failure('That plan was not found.');
    s.term = await termWithCalendar(s.term_id);
    return s;
  }
  async function trackPlan(s, track) {
    const partKey = core.normKey(s.subject_part);
    const { slots } = await slotsForTerm(s.term, s.class_name, partKey, track.teacher_id);
    const items = await sb(`lesson_schedule_items?track_id=eq.${track.id}&select=*&limit=5000`, T);
    const t0 = now();
    const keepItems = items.filter(i => String(i.class_date).slice(0, 10) >= t0 || slots.some(x => x.date === String(i.class_date).slice(0, 10) && x.period === i.period_label));
    return { slots, plan: fromItems(slots, keepItems), items };
  }
  A.get_plan = async (p, who) => {
    const s = await loadSchedule(p.schedule_id), t0 = now();
    const marks = await sb(`lesson_taught_marks?schedule_id=eq.${s.id}&select=class_date,period_label,marked_by,status&limit=2000`, T);
    const tracks = [];
    const teachers = await partTeachers(s.class_name, core.normKey(s.subject_part));
    for (const tr of s.tracks.filter(live)) {
      const { plan } = await trackPlan(s, tr);
      const r = core.editableRange(plan, t0);
      tracks.push({ id: tr.id, teacher_id: tr.teacher_id, scope: tr.scope, floor: r.floor, first_future: r.firstFuture, cells: cellsOut(plan), beyond: plan.overflow.length, load: core.loadStatus(plan, t0, tr.reserve_count ?? s.reserve_count) });
    }
    return { schedule: { id: s.id, class_name: s.class_name, subject_part: s.subject_part, scope: s.scope, reserve: s.reserve_count, mode: s.mode, hidden: s.hidden, load_level: s.load_level, term: s.term.name }, today: t0, tracks, marks, board: boardOut((await slotsForTerm(s.term, s.class_name, core.normKey(s.subject_part))).slots, await whoByClass(s.term, s.class_name, core.normKey(s.subject_part), teachers)),
      can: await mayChange(who, s, null, null) };
  };
  A.set_hidden = async (p, who) => {
    const s = await loadSchedule(p.schedule_id);
    if (!(await mayChange(who, s, null, null))) return { error: 'You cannot change this plan.' };
    await sb(`lesson_schedules?id=eq.${s.id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body: { hidden: !!p.hidden } });
    return { hidden: !!p.hidden };
  };

  async function mutate(p, who, action, op) {
    const s = await loadSchedule(p.schedule_id);
    const date = clean(p.date, 10), period = clean(p.period, 40);
    if (!(await mayChange(who, s, date, period))) throw new Failure('You cannot change this plan.');
    const tr = s.tracks.find(t => t.id === Number(p.track_id)) || s.tracks.find(live);
    if (!tr) throw new Failure('This plan has no lessons yet.');
    const { plan } = await trackPlan(s, tr);
    const idx = plan.slots.findIndex(x => x.date === date && x.period === period);
    if (idx < 0) throw new Failure('That class is not in this plan.');
    const r = op(plan, idx, now());
    if (r.error) throw new Failure(r.error);
    const range = core.editableRange(plan, now());
    const from = plan.slots[Math.min(range.floor, plan.slots.length - 1)].date;
    await saveTrackItems(s, tr.id, r.plan, who.id, from);
    await logIt(s.id, who.id, action, { date, period, ...(p.to ? { to: p.to } : {}) });
    const load = await checkLoad(s.id, who);
    return { done: true, load, cells: cellsOut(r.plan).filter(c => c.date >= from), notes: { usedReserve: !!r.usedReserve, overflowed: !!r.overflowed } };
  }
  A.hold = (p, who) => mutate(p, who, 'hold', (plan, idx, t) => core.hold(plan, idx, t));
  A.add_next = (p, who) => mutate(p, who, 'add_next', (plan, idx, t) => core.addNext(plan, idx, t));
  A.add_next_part = (p, who) => mutate(p, who, 'add_next_part', (plan, idx, t) => core.addNextPart(plan, idx, t));
  A.move = (p, who) => mutate(p, who, 'move', (plan, idx, t) => {
    const to = plan.slots.findIndex(x => x.date === clean(p.to && p.to.date, 10) && x.period === clean(p.to && p.to.period, 40));
    if (to < 0) return { error: 'The class you are moving to is not in this plan.' };
    return core.move(plan, { cell: idx, entry: Number(p.entry) || 0 }, to, t);
  });
  A.redistribute = (p, who) => mutate(p, who, 'redistribute', (plan, idx, t) => core.redistribute(plan, idx, t, { mode: p.mode === 'front' ? 'front' : 'even' }));

  // ── is the plan running out of room? tell the subject teachers (and Cord / VP when it is over) ──
  async function checkLoad(scheduleId) {
    const s = await loadSchedule(scheduleId), t0 = now();
    let level = 'ok', worst = null;
    for (const tr of s.tracks.filter(live)) {
      const { plan } = await trackPlan(s, tr);
      const st = core.loadStatus(plan, t0, tr.reserve_count ?? s.reserve_count);
      if ((st.level === 'over') || (st.level === 'low' && level === 'ok')) { level = st.level; worst = st; }
    }
    const send = core.shouldNotify(s.load_level, level, s.load_notified_at);
    if (level !== s.load_level || send) {
      await sb(`lesson_schedules?id=eq.${s.id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body: { load_level: level, ...(send ? { load_notified_at: new Date().toISOString() } : {}) } });
    }
    if (send && worst) {
      const audience = core.loadAudience(level), ids = new Set();
      if (audience.includes('teachers')) (await partTeachers(s.class_name, core.normKey(s.subject_part))).forEach(t => ids.add(t.id));
      if (audience.includes('cord') || audience.includes('vp')) {
        const staff = await sb('app_users?select=user_id,role&limit=3000', T);
        staff.filter(u => /(^|,)\s*(Cord|VP)\s*(,|$)/.test(String(u.role || ''))).forEach(u => ids.add(String(u.user_id)));
      }
      const label = `${s.class_name} ${s.subject_part}`;
      const message = level === 'over'
        ? `${label}: ${worst.beyond ? `${worst.beyond} lesson(s) will fall after the term ends` : `${worst.needDouble} class(es) will need two lessons`}. Add classes or reduce the portion in the planner.`
        : `${label}: only ${worst.spare} spare class(es) left, ${worst.lessons} lesson(s) still to teach.`;
      const rows = [...ids].map(user_id => ({ user_id, type: 'lesson_load', title: level === 'over' ? 'Lessons will not fit' : 'Running low on spare classes', message, data: { schedule_id: s.id, class_name: s.class_name, subject_part: s.subject_part, level } }));
      if (rows.length) { try { notifyRows ? await notifyRows(rows) : await sb('notifications', { ...T, method: 'POST', prefer: 'return=minimal', body: rows }); } catch { /* a missed message must not undo the change */ } }
    }
    return { level, ...(worst || {}) };
  }
  A.check_load = async (p) => checkLoad(Number(p.schedule_id));

  // ── the routine's Lesson column for one day ───────────────────────────────────────────────────
  // For me, or (read only) for another teacher by short name. Periods I cover as a substitute are included.
  A.day = async (p, who) => {
    const date = clean(p.date, 10);
    if (!isDate(date)) return { error: 'Pick a date.' };
    const ppl = await people();
    const sn = clean(p.shortname, 40).toLowerCase();
    const teacherId = sn ? ppl.byShort.get(sn) : who.id;
    const out = {};
    if (!teacherId) return { date, rows: out };
    const rows = await routineRows(), wd = core.weekdayOf(date), mine = [], rot = await rotation();
    for (const r of rows) {
      if (r.day_of_week !== wd) continue;
      for (const part of partsOf(r, date, rot)) if (part.teacher_ids.includes(String(teacherId))) mine.push({ class_name: r.class_name, period: r.period_label, subject_part: part.part, key: core.normKey(part.part), grade: r.grade });
    }
    // periods this teacher covers for an absent colleague that day
    const short = ((ppl.byId.get(String(teacherId)) || {}).short || '').trim().toLowerCase();
    const adjIn = [];
    if (short) {
      const days = await sb(`routine_adjustment_days?adjustment_date=eq.${enc(date)}&select=id`, T);
      if (days.length) {
        const adj = await sb(`routine_adjustments?day_id=in.(${days.map(d => d.id).join(',')})&select=period_label,original_class_name,original_subject,absent_teacher_shortname,substitute_teacher_shortname&limit=2000`, T);
        for (const x of adj) {
          if (String(x.substitute_teacher_shortname || '').trim().toLowerCase() !== short) continue;
          const cls = String(x.original_class_name || '').split(/[;(]/)[0].trim();
          const grade = (rows.find(r => r.class_name === cls) || {}).grade || cls.split('-')[0];
          for (const part of String(x.original_subject || '').split('/').map(v => v.trim()).filter(Boolean)) {
            const m = { class_name: cls, period: x.period_label, subject_part: part, key: core.normKey(part), grade, adjusted: true, for: x.absent_teacher_shortname || '' };
            mine.push(m); adjIn.push(m);
          }
        }
      }
    }
    if (!mine.length) return { date, rows: out };
    const items = await sb(`lesson_schedule_items?class_date=eq.${date}&select=schedule_id,track_id,period_label,slot_no,kind,lesson_key,topic,chapter,pinned,added,portion,schedule:lesson_schedules(class_name,subject_part,hidden,term_id)&limit=3000`, T);
    const marks = await sb(`lesson_taught_marks?class_date=eq.${date}&select=id,schedule_id,period_label,marked_by,status&limit=500`, T);
    const links = await sb('lesson_subject_links?select=routine_class,subject_key&limit=2000', T);
    const linked = new Set(links.map(l => `${l.routine_class}|${l.subject_key}`));
    for (const m of mine) {
      const hit = items.filter(i => i.schedule && i.schedule.class_name === m.class_name && core.normKey(i.schedule.subject_part) === m.key && i.period_label === m.period);
      const k = `${m.class_name}|${m.period}|${m.key}`, extra = m.adjusted ? { adjusted: true, for: m.for } : {};
      if (!hit.length) { out[k] = { ...extra, state: linked.has(`${m.grade}|${m.key}`) ? 'noplan' : 'nolink', lessons: [], subject_part: m.subject_part }; continue; }
      const first = hit[0], lessons = hit.filter(i => i.kind === 'lesson').sort((a, b) => a.slot_no - b.slot_no).map(i => ({ topic: i.topic, chapter: i.chapter, added: i.added, pinned: i.pinned, portion: i.portion || null }));
      const taught = marks.find(x => x.schedule_id === first.schedule_id && x.period_label === m.period && x.status === 'confirmed');
      out[k] = { ...extra, schedule_id: first.schedule_id, track_id: first.track_id, subject_part: m.subject_part, state: taught ? 'taught' : hit.some(i => i.kind === 'held') ? 'held' : lessons.some(l => l.added) ? 'added' : lessons.length ? 'planned' : 'reserve', lessons, taught: !!taught, taught_by: taught ? taught.marked_by : null };
    }
    return { date, rows: out };
  };

  // Rotating subjects: the pairs (Library/PS, P.Edu./CE, any added) and the days or ranges of days set by hand.
  A.rotation_get = async () => ({ ...(await rotationSetting()), today: now() });
  A.rotation_set = async (p, who) => {
    if (!isManager(who)) return { error: 'Only Cord, VP or Admin can change the rotating subjects.' };
    const names = v => (Array.isArray(v) ? v : String(v || '').split(',')).map(x => clean(x, 40)).filter(Boolean).slice(0, 6);
    const pairs = (Array.isArray(p.pairs) ? p.pairs : []).slice(0, 20).map(x => ({ first: names(x.first), second: names(x.second) })).filter(x => x.first.length || x.second.length);
    if (pairs.some(x => !x.first.length || !x.second.length)) return { error: 'Each pair needs a subject for days 1 to 15 and a subject for the 16th onward.' };
    const days = [];
    for (const d of (Array.isArray(p.days) ? p.days : []).slice(0, 200)) {
      const from = clean(d.from, 10), to = clean(d.to || d.from, 10), subject = clean(d.subject, 40);
      if (!isDate(from) || !isDate(to) || !subject) return { error: 'Each special day needs a first day, a last day and a subject.' };
      if (to < from) return { error: 'The last day cannot be before the first day.' };
      if (to < now()) continue;                     // finished ranges are dropped so the setting stays small
      days.push({ from, to, subject });
    }
    const value = { pairs, days };
    const [have] = await sb(`system_settings?key=eq.${core.ROTATION_KEY}&select=key`, T);
    if (have) await sb(`system_settings?key=eq.${core.ROTATION_KEY}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body: { value } });
    else await sb('system_settings', { ...T, method: 'POST', prefer: 'return=minimal', body: { key: core.ROTATION_KEY, value } });
    drop('rotation', 'routine:all');
    return { ...value, today: now() };
  };

  // Everything already taught (or held) for one class-section and subject, across terms and sessions, for review.
  A.history = async (p, who) => {
    const className = clean(p.class_name, 40), part = clean(p.subject_part, 80), t0 = now();
    if (!isManager(who) && !(await teachesPart(who, className, core.normKey(part)))) return { error: 'Only a teacher of this subject, Cord, VP or Admin can review this.' };
    const sch = await sb(`lesson_schedules?class_name=eq.${enc(className)}&subject_part=eq.${enc(part)}&select=id,term:terms(name,start_date,calendar:term_calendars(session,name))&limit=100`, T);
    if (!sch.length) return { terms: [] };
    const items = await sb(`lesson_schedule_items?schedule_id=in.(${sch.map(x => x.id).join(',')})&class_date=lt.${t0}&kind=in.(lesson,held)&select=schedule_id,track_id,class_date,period_label,slot_no,kind,topic,chapter&order=class_date.asc&limit=5000`, T);
    const marks = await sb(`lesson_taught_marks?schedule_id=in.(${sch.map(x => x.id).join(',')})&status=eq.confirmed&select=schedule_id,class_date,period_label,marked_by&limit=3000`, T);
    const ppl = await people();
    const out = sch.map(s => {
      const mine = items.filter(i => i.schedule_id === s.id), by = new Map();
      for (const i of mine) {
        const k = `${String(i.class_date).slice(0, 10)}|${i.period_label}`, e = by.get(k) || { date: String(i.class_date).slice(0, 10), period: i.period_label, held: false, lessons: [], taught_by: null };
        if (i.kind === 'held') e.held = true; else e.lessons.push({ topic: i.topic, chapter: i.chapter });
        const m = marks.find(x => x.schedule_id === s.id && String(x.class_date).slice(0, 10) === e.date && x.period_label === i.period_label);
        if (m) e.taught_by = (ppl.byId.get(String(m.marked_by)) || {}).name || m.marked_by;
        by.set(k, e);
      }
      const rows = [...by.values()];
      return { schedule_id: s.id, term: s.term ? s.term.name : '', session: s.term && s.term.calendar ? s.term.calendar.session : '', taught: rows.filter(r => r.lessons.length).length, held: rows.filter(r => r.held).length, rows };
    }).sort((a, b) => String(b.session).localeCompare(String(a.session)) || a.term.localeCompare(b.term));
    return { class_name: className, subject_part: part, terms: out };
  };

  // ── printing and exporting a plan ─────────────────────────────────────────────────────────────
  // Every staff member can read any class's plan (read only). Students use their own route in the students portal.
  const periodNo = p => { const n = parseInt(String(p), 10); return Number.isFinite(n) ? n : 99; };
  const STATE_TEXT = { planned: 'Planned', held: 'Held', reserve: 'Reserve class', taught: 'Taught' };
  A.print_options = async (p, who) => {
    const rows = await routineRows(), ppl = await people();
    const classes = [...new Set(rows.map(r => r.class_name))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const subjects = new Set(), teachers = new Map();
    for (const r of rows) {
      partsOf(r).forEach(x => subjects.add(x.part));
      for (const id of r.teacher_ids || []) { const q = ppl.byId.get(String(id)); if (q) teachers.set(String(id), { id: String(id), name: q.name, short: q.short }); }
    }
    return { classes, subjects: [...subjects].sort((a, b) => a.localeCompare(b)), teachers: [...teachers.values()].sort((a, b) => a.name.localeCompare(b.name)), me: who.id, today: now() };
  };
  const MAX_PRINT_DAYS = 370, MAX_PRINT_ROWS = 5000;
  A.print_plan = async (p, who) => {
    const from = clean(p.from, 10), to = clean(p.to, 10);
    if (!isDate(from) || !isDate(to) || to < from) return { error: 'Pick the first and the last date to print.' };
    if (core.addDays(from, MAX_PRINT_DAYS) < to) return { error: 'Pick a shorter period (up to one year).' };
    const className = clean(p.class_name, 40), part = clean(p.subject_part, 80), teacherId = clean(p.teacher_id, 60);
    const all = await sb('lesson_schedules?select=id,class_name,subject_part,hidden,tracks:lesson_schedule_tracks(id,teacher_id)&limit=3000', T);
    const want = all.filter(s => (!className || s.class_name === className) && (!part || core.normKey(s.subject_part) === core.normKey(part)));
    if (!want.length) return { rows: [], truncated: false, from, to };
    const ppl = await people(), partCache = new Map();
    const teachersOf = async (s, track) => {
      if (track && track.teacher_id) return [track.teacher_id];
      const k = s.class_name + '|' + s.subject_part;
      if (!partCache.has(k)) partCache.set(k, (await partTeachers(s.class_name, core.normKey(s.subject_part))).map(t => t.id));
      return partCache.get(k);
    };
    const byId = new Map(want.map(s => [s.id, s]));
    const out = new Map(), ids = want.map(s => s.id);
    for (let i = 0; i < ids.length; i += 120) {
      const chunk = ids.slice(i, i + 120).join(',');
      const items = await sb(`lesson_schedule_items?schedule_id=in.(${chunk})&class_date=gte.${from}&class_date=lte.${to}&select=schedule_id,track_id,class_date,period_label,slot_no,kind,topic,chapter,portion&order=class_date.asc&limit=8000`, T);
      const marks = await sb(`lesson_taught_marks?schedule_id=in.(${chunk})&class_date=gte.${from}&class_date=lte.${to}&status=eq.confirmed&select=schedule_id,class_date,period_label&limit=8000`, T);
      const taught = new Set(marks.map(m => `${m.schedule_id}|${String(m.class_date).slice(0, 10)}|${m.period_label}`));
      for (const it of items) {
        const s = byId.get(it.schedule_id); if (!s) continue;
        const date = String(it.class_date).slice(0, 10), key = `${it.schedule_id}|${it.track_id}|${date}|${it.period_label}`;
        const track = (s.tracks || []).find(t => t.id === it.track_id);
        let row = out.get(key);
        if (!row) {
          const tids = await teachersOf(s, track);
          if (teacherId && !tids.includes(teacherId)) continue;
          row = { date, weekday: core.weekdayOf(date), period: it.period_label, class_name: s.class_name, subject: s.subject_part, teachers: tids.map(id => (ppl.byId.get(String(id)) || {}).name || id), lessons: [], state: 'reserve', hidden: !!s.hidden, taught: taught.has(`${it.schedule_id}|${date}|${it.period_label}`) };
          out.set(key, row);
        }
        if (it.kind === 'held') row.state = 'held';
        else if (it.kind === 'lesson') { row.lessons.push({ chapter: it.chapter || '', topic: it.topic || '', portion: it.portion || null }); if (row.state !== 'held') row.state = 'planned'; }
      }
    }
    const rows = [...out.values()].map(r => ({ ...r, state: r.taught ? 'taught' : r.state, state_text: STATE_TEXT[r.taught ? 'taught' : r.state] }))
      .sort((a, b) => a.date.localeCompare(b.date) || periodNo(a.period) - periodNo(b.period) || a.class_name.localeCompare(b.class_name, undefined, { numeric: true }) || a.subject.localeCompare(b.subject));
    return { rows: rows.slice(0, MAX_PRINT_ROWS), truncated: rows.length > MAX_PRINT_ROWS, from, to };
  };

  // ── class XP: the Admin starts the count (regular classes 12, adjusted 20 / 25; see migration_class_xp_and_parts.sql) ──
  A.class_xp_get = async () => {
    const [c] = await sb('class_xp_config?id=eq.1&select=start_date,frozen_through,set_by,set_at', T);
    return { start_date: c && c.start_date ? String(c.start_date).slice(0, 10) : null, frozen_through: c && c.frozen_through ? String(c.frozen_through).slice(0, 10) : null, set_by: c ? c.set_by : null, today: now() };
  };
  A.class_xp_start = async (p, who) => {
    if (!who.has(['Admin'])) throw new Failure('Only an Admin can start counting class XP.');
    const d = clean(p.start_date, 10) || now();
    if (!isDate(d)) throw new Failure('Pick the date to start counting from.');
    if (d < core.addDays(now(), -62)) throw new Failure('The start date can be at most about two months back.');
    await sb('regular_class_log?id=gt.0', { ...T, method: 'DELETE', prefer: 'return=minimal' });
    await sb('class_xp_config?id=eq.1', { ...T, method: 'PATCH', prefer: 'return=minimal', body: { start_date: d, frozen_through: core.addDays(d, -1), set_by: who.id, set_at: new Date().toISOString() } });
    return { start_date: d };
  };

  // The adjustment policy: per cause whether the teacher keeps his class XP, how the duty bonus is given, and whether
  // classes pause on exam days. The SQL class-XP views read the same settings row (adjust_policy).
  A.adjust_policy_get = async () => {
    const [r] = await sb('system_settings?key=eq.adjust_policy&select=value', T);
    return { policy: duty.normalizePolicy(r && r.value), causes: Object.entries(duty.CAUSES).map(([key, m]) => ({ key, label: m.label, duty: duty.isDuty(key) })) };
  };
  A.adjust_policy_set = async (p, who) => {
    if (!who.has(['Admin'])) throw new Failure('Only an Admin can change the adjustment policy.');
    const value = duty.normalizePolicy(p.policy);
    const [have] = await sb('system_settings?key=eq.adjust_policy&select=key', T);
    if (have) await sb('system_settings?key=eq.adjust_policy', { ...T, method: 'PATCH', prefer: 'return=minimal', body: { value } });
    else await sb('system_settings', { ...T, method: 'POST', prefer: 'return=minimal', body: { key: 'adjust_policy', value } });
    return { policy: value };
  };

  // After the routine is published again: lessons whose class no longer exists are put back into the
  // coming classes (nothing is lost). Plans where every lesson still has its class are left exactly as they are.
  A.reflow = async (p, who) => {
    needManager(who);
    drop('routine:all');
    const t0 = now(), sch = await sb(`lesson_schedules?select=id,term_id&limit=2000`, T);
    let fixed = 0, plans = 0;
    for (const x of sch) {
      const s = await loadSchedule(x.id);
      if (!s.term || String(s.term.end_date).slice(0, 10) < t0) continue;
      for (const tr of s.tracks) {
        const { plan } = await trackPlan(s, tr);
        if (!plan.slots.length || !plan.overflow.length) continue;
        const r = core.editableRange(plan, t0);
        const out = core.redistribute(plan, Math.min(r.firstFuture, plan.slots.length - 1), t0, {});
        if (out.error) continue;
        await saveTrackItems(s, tr.id, out.plan, who.id, plan.slots[Math.min(r.firstFuture, plan.slots.length - 1)].date);
        fixed++;
      }
      plans++;
      await logIt(s.id, who.id, 'reflow', { reason: 'routine published' });
      await checkLoad(s.id, who);
    }
    return { plans, fixed };
  };

  // Teachers of a subject in one class-section, by name (for the routine's "Partners" button)
  A.partners = async (p) => {
    const className = clean(p.class_name, 40), part = clean(p.subject_part, 80);
    const t = await partTeachers(className, core.normKey(part));
    return { partners: t };
  };

  // ── the adjusted teacher marks a lesson as taught ─────────────────────────────────────────────
  const TAUGHT_DAYS_BACK = 2;
  A.mark_taught = async (p, who) => {
    const date = clean(p.date, 10), per = clean(p.period, 40), t0 = now();
    if (!isDate(date)) return { error: 'Pick a date.' };
    if (date > t0) return { error: 'You can mark a lesson as taught on the day it is taught, not before.' };
    if (date < core.addDays(t0, -TAUGHT_DAYS_BACK)) return { error: `A lesson can be marked as taught for today and the last ${TAUGHT_DAYS_BACK} days only.` };
    const s = await loadSchedule(p.schedule_id);
    if (!(await isSubstitute(who, s.class_name, date, per))) return { error: 'Only the teacher who was adjusted into this period can mark it as taught.' };
    const there = await sb(`lesson_schedule_items?schedule_id=eq.${s.id}&class_date=eq.${date}&period_label=eq.${enc(per)}&select=topic,kind&limit=5`, T);
    if (!there.length) return { error: 'This class has no lesson in the plan.' };
    const old = await sb(`lesson_taught_marks?schedule_id=eq.${s.id}&class_date=eq.${date}&period_label=eq.${enc(per)}&marked_by=eq.${enc(who.id)}&select=id,status&limit=1`, T);
    if (old.length) return { already: true, status: old[0].status };
    await sb('lesson_taught_marks', { ...T, method: 'POST', prefer: 'return=minimal', body: { schedule_id: s.id, class_date: date, period_label: per, marked_by: who.id, status: 'confirmed' } });
    await logIt(s.id, who.id, 'taught', { date, period: per });
    const topic = there.filter(i => i.kind === 'lesson').map(i => i.topic).filter(Boolean).join(', ') || 'the lesson';
    const name = (await people()).byId.get(who.id) || {};
    const ids = new Set((await partTeachers(s.class_name, core.normKey(s.subject_part))).map(x => x.id));
    (await sb('app_users?select=user_id,role&limit=3000', T)).filter(u => /(^|,)\s*(Cord|VP)\s*(,|$)/.test(String(u.role || ''))).forEach(u => ids.add(String(u.user_id)));
    ids.delete(who.id);
    const rows = [...ids].map(user_id => ({ user_id, type: 'lesson_taught', title: 'Lesson taught by the adjusted teacher', message: `${name.name || name.short || 'A teacher'} taught ${s.class_name} ${s.subject_part} (${topic}) in period ${per} on ${date}.`, data: { schedule_id: s.id, date, period: per, by: who.id } }));
    if (rows.length) { try { notifyRows ? await notifyRows(rows) : await sb('notifications', { ...T, method: 'POST', prefer: 'return=minimal', body: rows }); } catch { /* a missed message must not undo the tick */ } }
    return { marked: true, notified: rows.length };
  };
  A.review_taught = async (p, who) => {
    const s = await loadSchedule(p.schedule_id), date = clean(p.date, 10), per = clean(p.period, 40);
    if (!isManager(who) && !(await teachesPart(who, s.class_name, core.normKey(s.subject_part)))) return { error: 'Only the subject teacher, Cord, VP or Admin can review this.' };
    const rows = await sb(`lesson_taught_marks?schedule_id=eq.${s.id}&class_date=eq.${date}&period_label=eq.${enc(per)}&select=id,status`, T);
    if (!rows.length) return { error: 'Nobody marked this lesson as taught.' };
    const status = p.reject ? 'rejected' : 'confirmed';
    for (const r of rows) await sb(`lesson_taught_marks?id=eq.${r.id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body: { status, reviewed_by: who.id, reviewed_at: new Date().toISOString() } });
    await logIt(s.id, who.id, p.reject ? 'taught_rejected' : 'taught_confirmed', { date, period: per });
    return { status };
  };

  return { run: async (action, payload, who) => {
    const fn = A[action];
    if (!fn) return { error: 'Unknown action.', status: 404 };
    try { return await fn(payload || {}, who); }
    catch (e) { if (e instanceof Failure) return { error: e.message }; throw e; }
  }, drop, _internal: { slotsForTerm, weekdaySlotsFor, partTeachers, bookChapters, linkFor, pickLessons, fromItems, toItems, saveTrackItems, termWithCalendar, mayChange, logIt, gradeOf, A, who: null, people, holidaySet, routineRows, isManager, keyOf } };
}

export class Failure extends Error {}
