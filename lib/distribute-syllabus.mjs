// The syllabus of a class and subject for one term calendar: which lessons, in what order, in which term.
// It counts only after the class's approver (a Cord or Class Cord the Admin chose) or an Admin approves it.
// An item: {c: chapter id, n: lesson number, t: term id | 0 (left out) | null (not placed), chapter, topic, by}

import { covers } from './coordinator.mjs';
import { candidates, readName, readAnswer, samePrompt } from './chapter-match.mjs';

export const itemKey = i => `${i.c}:${i.n}`;

/** Places the lessons in order into the terms, in proportion to the classes each term has. Left-out ones stay out. */
export function splitByTerm(items, terms) {
  const live = items.filter(i => i.t !== 0);
  const total = terms.reduce((n, t) => n + (t.classes || 0), 0);
  const weights = terms.map(t => (total ? t.classes || 0 : 1));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const ends = []; let acc = 0;
  for (const w of weights) { acc += w; ends.push(Math.round((acc / sum) * live.length)); }
  let k = 0;
  return items.map(i => {
    if (i.t === 0 || !terms.length) return { ...i };
    let at = ends.findIndex(e => k < e); if (at < 0) at = terms.length - 1;
    k++;
    return { ...i, t: terms[at].id };
  });
}

/** The saved order and terms laid over the book as it is now: lessons that went are dropped, new ones wait at the end. */
export function mergeItems(saved, chapters) {
  const now = new Map();
  for (const c of chapters) for (const l of c.lessons) now.set(`${c.id}:${l.n}`, { c: c.id, n: l.n, chapter: c.chapter, topic: l.topic, options: l.options });
  // The id follows the book's and the chapter's name. After a name was corrected the lesson is found by its chapter instead.
  const nameKey = i => `${readName(i.chapter).key}:${i.n}`, byName = new Map([...now.values()].map(i => [nameKey(i), i]));
  const out = [];
  for (const s of saved || []) {
    const b = now.get(itemKey(s)) || (s.chapter && now.get(itemKey(byName.get(nameKey(s)) || s))); if (!b) continue;
    now.delete(itemKey(b));
    const chosen = s.by && b.options && b.options.find(o => o.by === s.by);
    out.push({ ...b, t: s.t ?? null, ...(chosen ? { by: s.by, topic: chosen.topic } : {}) });
  }
  return out.concat([...now.values()].map(b => ({ ...b, t: null })));
}

/** Items of one term as the planner's chapters, keeping the approved order. */
export function chaptersFor(items, termId) {
  const out = new Map();
  for (const i of items || []) {
    if (i.t !== termId) continue;
    const c = out.get(i.c) || { id: i.c, chapter: i.chapter, lessons: [] };
    c.lessons.push({ n: i.n, topic: i.topic, has_plan: true });
    out.set(i.c, c);
  }
  return [...out.values()];
}

export function addSyllabusActions(A, k) {
  const { sb, T, enc, clean, core, Failure, routineRows, partsOf, people, isManager, tell, slotsForTerm, termsFor, linkFor, bookChapters, sessionNow, classVersions, askAi, aiAllowed, aiLog } = k;
  const APPROVER_ROLES = ['Cord', 'Class Cord'];
  const nameOf = (ppl, id) => (ppl.byId.get(String(id)) || {}).name || String(id);

  // who teaches this subject anywhere in the class, and in which sections
  // English Version sections have their own book, so their own syllabus.
  const key = (partKey, version) => (version === 'English Version' ? `${partKey}@en` : partKey);
  async function gradeSubject(grade, partKey, version = '') {
    const teachers = new Set(), sections = new Set(), versions = await classVersions();
    for (const r of await routineRows()) if (r.grade === grade && (versions[r.class_name] === 'English Version') === (version === 'English Version')) for (const p of partsOf(r)) if (core.normKey(p.part) === partKey) { sections.add(r.class_name); p.teacher_ids.forEach(t => teachers.add(String(t))); }
    return { teachers: [...teachers], sections: [...sections] };
  }
  const assigned = async grade => (await sb(`lesson_approvers?grade=eq.${enc(grade)}&select=user_id`, T)).map(r => String(r.user_id));
  // Class coordinators (the My Classes page) approve their classes too.
  const coordinators = async grade => {
    try { return (await sb('class_coordinators?select=user_id,class&limit=2000', T)).filter(r => covers([{ class: r.class }], grade)).map(r => String(r.user_id)); } catch { return []; }
  };
  // Cord and VP may always approve; with nobody assigned to a class, so may any Cord.
  async function mayApprove(who, grade) {
    if (who.isAdmin || who.has(['Cord', 'VP'])) return true;
    if ((await coordinators(grade)).includes(who.id)) return true;
    const ids = await assigned(grade);
    return ids.length ? ids.includes(who.id) && who.has(APPROVER_ROLES) : who.has(['Cord']);
  }
  async function approverIds(grade) {
    const ids = [...new Set([...await assigned(grade), ...await coordinators(grade)])];
    if (ids.length) return ids;
    const staff = await sb('app_users?select=user_id,role&limit=3000', T);
    return staff.filter(u => /(^|,)\s*Cord\s*(,|$)/.test(String(u.role || ''))).map(u => String(u.user_id));
  }
  const rowFor = async (calendarId, grade, partKey) => (await sb(`lesson_syllabi?calendar_id=eq.${Number(calendarId)}&grade=eq.${enc(grade)}&subject_key=eq.${enc(partKey)}&select=*`, T))[0] || null;

  async function termClasses(terms, sections, partKey) {
    const out = [];
    for (const t of terms) {
      const counts = [];
      for (const s of sections) { const n = (await slotsForTerm(t, s, partKey)).slots.length; if (n) counts.push(n); }
      // the section with the fewest classes sets how much fits
      out.push({ id: t.id, name: t.name, exam_name: t.exam_name, start_date: t.start_date, end_date: t.end_date, classes: counts.length ? Math.min(...counts) : 0 });
    }
    return out;
  }

  async function context(p, who) {
    const grade = clean(p.grade, 30), part = clean(p.subject_part, 80), partKey = core.normKey(part);
    const version = p.version === 'English Version' ? 'English Version' : '';
    const session = clean(p.session, 20) || await sessionNow();
    const all = await termsFor(grade, session);
    const calendars = [...new Map(all.map(t => [t.calendar.id, { id: t.calendar.id, name: t.calendar.name }])).values()];
    const calendarId = calendars.some(c => c.id === Number(p.calendar_id)) ? Number(p.calendar_id) : calendars.length ? calendars[0].id : null;
    const info = await gradeSubject(grade, partKey, version);
    if (!info.sections.length) throw new Failure('That class and subject are not in the routine.');
    const terms = all.filter(t => t.calendar.id === calendarId);
    return { grade, version, part, partKey, session, calendars, calendarId, info, terms };
  }

  A.syllabus_get = async (p, who) => {
    const x = await context(p, who);
    const link = await linkFor(x.grade, x.partKey, x.version);
    const base = { grade: x.grade, version: x.version, subject_part: x.part, session: x.session, calendars: x.calendars, calendar_id: x.calendarId, linked: !!link,
      may_edit: isManager(who) || x.info.teachers.includes(who.id) };
    if (!link || !x.calendarId) return { ...base, terms: [], items: [] };
    const [chapters, row, ppl] = await Promise.all([bookChapters(link, x.info.teachers), rowFor(x.calendarId, x.grade, key(x.partKey, x.version)), people()]);
    const terms = await termClasses(x.terms, x.info.sections, x.partKey);
    let items = mergeItems(row && row.items, chapters);
    if (!row) items = splitByTerm(items, terms);                       // first time: already divided over the terms
    for (const i of items) if (i.options) i.options = i.options.map(o => ({ ...o, name: nameOf(ppl, o.by) }));
    const approvers = (await assigned(x.grade)).map(id => nameOf(ppl, id));
    return { ...base, book: link.book, terms, items, approvers,
      id: row ? row.id : null, status: row ? row.status : 'new', note: row ? row.note || '' : '',
      has_approved: !!(row && row.approved), decided_by: row && row.decided_by ? nameOf(ppl, row.decided_by) : '',
      may_approve: !!row && row.status === 'submitted' && await mayApprove(who, x.grade) };
  };

  // ── chapters that teachers typed under two names ──────────────────────────────────────────────
  // Names that read alike ("Chapter 1", "Chapter One") are already one chapter. What is left is looked at by Gemini,
  // once per pair, and joined only when a teacher of the subject says yes.
  const sameWhere = link => `lesson_chapter_same?syllabus_class=eq.${enc(link.syllabus_class)}&book=eq.${enc(link.book)}&version=eq.${enc(link.version)}`;
  async function sameScope(p, who) {
    const grade = clean(p.grade, 30), partKey = core.normKey(clean(p.subject_part, 80)), version = p.version === 'English Version' ? 'English Version' : '';
    const info = await gradeSubject(grade, partKey, version), link = await linkFor(grade, partKey, version);
    if (!link) throw new Failure('Link this subject to its book first.');
    return { link, info, may: isManager(who) || info.teachers.includes(who.id) };
  }
  A.chapters_check = async (p, who) => {
    const x = await sameScope(p, who);
    const names = [...new Set((await bookChapters(x.link, x.info.teachers)).flatMap(c => c.names || [c.chapter]))];
    const known = await sb(`${sameWhere(x.link)}&select=*&limit=1000`, T), by = new Map(known.map(r => [r.key_a + '\n' + r.key_b, r]));
    const joined = known.filter(r => r.source === 'person' && r.same).map(r => ({ a: r.name_a, b: r.name_b }));
    if (!x.may) return { pairs: [], joined, may: false };
    const open = candidates(names).filter(c => (by.get(c.key_a + '\n' + c.key_b) || {}).source !== 'person');
    const ask = open.filter(c => !by.has(c.key_a + '\n' + c.key_b));
    let checked = true;
    if (ask.length) {
      let said = null;
      if (askAi && !(await aiAllowed(who.id))) {
        const ctx = { class_name: x.link.syllabus_class, subject: x.link.book, chapter: 'chapter names' };
        try { said = readAnswer(await askAi(samePrompt(x.link.book, x.link.syllabus_class, ask)), ask.length); await aiLog(who.id, !!said, said ? null : 'bad answer', ctx); }
        catch (e) { if (e.message !== 'NO_KEY') await aiLog(who.id, false, e.message, ctx); }
      }
      if (said) {
        const rows = ask.map((c, i) => ({ syllabus_class: x.link.syllabus_class, book: x.link.book, version: x.link.version, key_a: c.key_a, key_b: c.key_b, name_a: c.a, name_b: c.b, same: said[i], source: 'gemini', decided_by: null, decided_at: new Date().toISOString() })).filter(r => r.same !== null);
        rows.forEach(r => by.set(r.key_a + '\n' + r.key_b, r));
        try { await sb('lesson_chapter_same', { ...T, method: 'POST', prefer: 'return=minimal', body: rows }); } catch { /* somebody else asked at the same moment */ }
      } else checked = false;
    }
    // Gemini's yes is shown; without an answer only the names that look alike by themselves
    const pairs = open.map(c => ({ c, r: by.get(c.key_a + '\n' + c.key_b) })).filter(({ c, r }) => (r ? r.same : c.level === 'likely')).map(({ c, r }) => ({ a: c.a, b: c.b, by: r ? 'gemini' : 'name' }));
    return { pairs, joined, may: true, checked };
  };
  A.chapters_same_set = async (p, who) => {
    const x = await sameScope(p, who);
    if (!x.may) return { error: 'Only a teacher of this subject, Cord, VP or Admin can join chapters.' };
    const names = (await bookChapters(x.link, x.info.teachers)).flatMap(c => c.names || [c.chapter]);
    const known = await sb(`${sameWhere(x.link)}&select=id,key_a,key_b,name_a,name_b&limit=1000`, T);
    const all = new Set([...names, ...known.flatMap(r => [r.name_a, r.name_b])]);
    let a = clean(p.a, 300), b = clean(p.b, 300);
    if (!all.has(a) || !all.has(b)) return { error: 'Those chapters are not in this book any more. Open the page again.' };
    let ka = readName(a).key, kb = readName(b).key;
    if (ka === kb) return { error: 'These two names already count as one chapter.' };
    if (ka > kb) [a, b, ka, kb] = [b, a, kb, ka];
    const body = { same: !!p.same, source: 'person', decided_by: who.id, decided_at: new Date().toISOString() };
    const old = known.find(r => r.key_a === ka && r.key_b === kb);
    if (old) await sb(`lesson_chapter_same?id=eq.${old.id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body });
    else await sb('lesson_chapter_same', { ...T, method: 'POST', prefer: 'return=minimal', body: { ...body, syllabus_class: x.link.syllabus_class, book: x.link.book, version: x.link.version, key_a: ka, key_b: kb, name_a: a, name_b: b } });
    return { saved: true };
  };

  A.syllabus_split = async (p, who) => {
    const x = await context(p, who);
    const terms = await termClasses(x.terms, x.info.sections, x.partKey);
    return { items: splitByTerm(Array.isArray(p.items) ? p.items : [], terms) };
  };

  A.syllabus_save = async (p, who) => {
    const x = await context(p, who);
    if (!isManager(who) && !x.info.teachers.includes(who.id)) return { error: 'Only a teacher of this subject, Cord, VP or Admin can change its syllabus.' };
    const link = await linkFor(x.grade, x.partKey, x.version);
    if (!link || !x.calendarId) return { error: 'Link the book and make the term calendar first.' };
    const book = mergeItems([], await bookChapters(link, x.info.teachers));
    const known = new Map(book.map(i => [itemKey(i), i])), termIds = new Set(x.terms.map(t => t.id)), seen = new Set(), items = [];
    for (const i of Array.isArray(p.items) ? p.items.slice(0, 3000) : []) {
      const b = known.get(itemKey(i)); if (!b || seen.has(itemKey(i))) continue;
      seen.add(itemKey(i));
      const chosen = i.by && b.options && b.options.find(o => o.by === String(i.by));
      items.push({ c: b.c, n: b.n, t: i.t === 0 ? 0 : termIds.has(Number(i.t)) ? Number(i.t) : null, chapter: b.chapter, topic: chosen ? chosen.topic : b.topic, ...(chosen ? { by: chosen.by } : {}), ...(b.options && !chosen ? { open: true } : {}) });
    }
    if (!items.length) return { error: 'There are no lessons to save.' };
    if (p.submit) {
      const unplaced = items.filter(i => i.t === null).length, open = items.filter(i => i.open && i.t !== 0).length;
      if (unplaced) return { error: `${unplaced} lesson(s) have no term. Put them in a term or leave them out.` };
      if (open) return { error: `${open} lesson(s) have a plan from two teachers. Choose whose to use.` };
      if (!items.some(i => i.t)) return { error: 'Put at least one lesson in a term.' };
    }
    const old = await rowFor(x.calendarId, x.grade, key(x.partKey, x.version));
    const fields = { link_id: link.id, items, status: p.submit ? 'submitted' : 'draft', note: null, updated_by: who.id, updated_at: new Date().toISOString(), ...(p.submit ? { submitted_by: who.id, submitted_at: new Date().toISOString() } : {}) };
    let id = old && old.id;
    if (old) await sb(`lesson_syllabi?id=eq.${old.id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body: fields });
    else [{ id }] = await sb('lesson_syllabi', { ...T, method: 'POST', body: { ...fields, calendar_id: x.calendarId, grade: x.grade, subject_key: key(x.partKey, x.version), subject_part: x.part, session: x.session } });
    if (p.submit) await tell((await approverIds(x.grade)).filter(u => u !== who.id), 'Syllabus waiting for approval', `Class ${x.grade} ${x.part}: a syllabus is waiting for your approval in Lesson Distribution.`, { syllabus_id: id });
    return { id, status: fields.status };
  };

  A.syllabus_decide = async (p, who) => {
    const [row] = await sb(`lesson_syllabi?id=eq.${Number(p.id)}&select=*`, T);
    if (!row || row.status !== 'submitted') return { error: 'That syllabus is no longer waiting. Open it again.' };
    if (!await mayApprove(who, row.grade)) return { error: `You are not the approver of class ${row.grade}.` };
    const note = clean(p.note, 300);
    if (!p.approve && !note) return { error: 'Write what needs to change.' };
    const status = p.approve ? 'approved' : 'returned';
    await sb(`lesson_syllabi?id=eq.${row.id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body: { status, note: note || null, decided_by: who.id, decided_at: new Date().toISOString(), ...(p.approve ? { approved: row.items } : {}) } });
    await tell([row.submitted_by].filter(u => u && u !== who.id), p.approve ? 'Syllabus approved' : 'Syllabus returned', `Class ${row.grade} ${row.subject_part}: ${p.approve ? 'the syllabus is approved.' : 'the syllabus was returned. ' + note}`, { syllabus_id: row.id });
    return { status };
  };

  A.approvals_list = async (p, who) => {
    const rows = await sb('lesson_syllabi?status=eq.submitted&select=id,grade,subject_part,session,calendar_id,submitted_by,submitted_at&order=submitted_at.asc&limit=500', T);
    const ppl = await people(), out = [];
    for (const r of rows) if (await mayApprove(who, r.grade)) out.push({ ...r, version: (await sb(`lesson_syllabi?id=eq.${r.id}&select=subject_key`, T))[0]?.subject_key?.endsWith('@en') ? 'English Version' : '', by_name: nameOf(ppl, r.submitted_by) });
    return { waiting: out };
  };

  const needAdmin = who => { if (!who.isAdmin) throw new Failure('Only Admin chooses the approvers.'); };
  A.approvers_get = async (p, who) => {
    needAdmin(who);
    const [rows, staff, mine, ppl] = await Promise.all([routineRows(), sb('app_users?select=user_id,role&limit=3000', T), sb('lesson_approvers?select=grade,user_id&limit=2000', T), people()]);
    const people_ = staff.filter(u => String(u.role || '').split(',').some(r => APPROVER_ROLES.includes(r.trim())))
      .map(u => ({ id: String(u.user_id), name: nameOf(ppl, u.user_id), roles: String(u.role).split(',').map(r => r.trim()).filter(r => APPROVER_ROLES.includes(r)) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { grades: [...new Set(rows.map(r => r.grade).filter(Boolean))], people: people_, chosen: mine };
  };
  A.approvers_save = async (p, who) => {
    needAdmin(who);
    const grade = clean(p.grade, 30);
    if (!grade) return { error: 'Pick a class.' };
    const ids = [...new Set((Array.isArray(p.user_ids) ? p.user_ids : []).map(v => clean(v, 40)).filter(Boolean))].slice(0, 20);
    await sb(`lesson_approvers?grade=eq.${enc(grade)}`, { ...T, method: 'DELETE', prefer: 'return=minimal' });
    if (ids.length) await sb('lesson_approvers', { ...T, method: 'POST', prefer: 'return=minimal', body: ids.map(user_id => ({ grade, user_id })) });
    return { saved: true };
  };

  return { rowFor, key };
}
