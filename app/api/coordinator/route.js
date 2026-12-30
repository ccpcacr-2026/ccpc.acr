// Class coordinators: Admin says who watches which class; the coordinator sees that class's diary and homework,
// discipline entries, lesson plans, study materials and lesson distribution. Admin, VP and Cord may see any class.
import { NextResponse } from 'next/server';
import { sessionFrom, signInRequired, forbidden, unavailable } from '../../../lib/staff-session.mjs';
import { CLASS_NAMES, canon, covers, sectionKey, splitRoutineClass, classSpellings } from '../../../lib/coordinator.mjs';
import * as core from '../../../lib/distribute-core.mjs';

export const dynamic = 'force-dynamic';

const ALL_CLASSES = ['Admin', 'VP', 'Cord'];
const enc = encodeURIComponent;
const list = v => (Array.isArray(v) ? v : []);
const inList = values => `in.(${values.map(v => `"${enc(String(v).replace(/"/g, ''))}"`).join(',')})`;
const clip = (v, n) => String(v ?? '').trim().slice(0, n);

async function db(path, { schema = 'teacher_staff', method = 'GET', body, prefer } = {}) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method, cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': schema, 'Content-Profile': schema, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} failed: ${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}

const names = async ids => {
  const want = [...new Set(ids.filter(Boolean).map(String))];
  if (!want.length) return {};
  return Object.fromEntries(list(await db(`users_profile?teacher_id=${inList(want)}&select=teacher_id,full_name`)).map(r => [String(r.teacher_id), r.full_name]));
};
// The latest review of each item.
async function reviewsOf(kind) {
  const rows = list(await db(`coordinator_reviews?kind=eq.${kind}&select=item_id,user_id,decision,note,created_at&order=created_at.asc&limit=20000`));
  return new Map(rows.map(r => [r.item_id, r]));
}
const notify = (user_id, title, message, data) => db('notifications', { method: 'POST', prefer: 'return=minimal', body: { user_id, type: 'coordinator', title, message, data } }).catch(() => {});

const mine = id => db(`class_coordinators?user_id=eq.${enc(id)}&select=id,class,section&order=class.asc,section.asc`);
const diaryRows = async scope => list(await db(`student_diary_entries?entry_type=neq.counselling&audience->>class=${inList(classSpellings(scope))}&select=id,teacher_id,entry_type,case_type,status,audience,subject,message,due_date,created_at&order=created_at.desc&limit=300`))
  .filter(e => covers(scope, e.audience?.class, e.audience?.section));
const planRows = async (scope, select) => list(await db(`lesson_plans?is_shared=eq.true&class_name=${inList(classSpellings(scope))}&select=${select}&order=updated_at.desc&limit=3000`));
const isDiscipline = e => e.entry_type === 'discipline' || e.case_type === 'committee';

async function diary(scope) {
  const [rows, seen] = await Promise.all([diaryRows(scope), reviewsOf('diary')]);
  const who = await names(rows.map(r => r.teacher_id).concat([...seen.values()].map(r => r.user_id)));
  return rows.map(r => {
    const v = seen.get(String(r.id));
    return { id: r.id, type: r.entry_type, discipline: isDiscipline(r), case_status: r.status, class: r.audience?.class, section: r.audience?.section || '', students: r.audience?.mode === 'students' ? list(r.audience.student_ids).length : 0,
      subject: r.subject, message: r.message, due: r.due_date, at: r.created_at, teacher: who[r.teacher_id] || r.teacher_id,
      review: v ? { decision: v.decision, note: v.note, by: who[v.user_id] || v.user_id } : null };
  });
}

async function plans(scope) {
  const [rows, seen] = await Promise.all([planRows(scope, 'id,class_name,subject,version,chapter,lesson_number,topic,created_by,updated_at'), reviewsOf('lesson_plan')]);
  // a plan changed after its review waits again
  const waiting = rows.filter(r => { const v = seen.get(String(r.id)); return !v || String(v.created_at) < String(r.updated_at || ''); });
  const shown = waiting.slice(0, 100), who = await names(shown.map(r => r.created_by));
  return { total: rows.length, waiting: waiting.length, items: shown.map(r => ({ ...r, teacher: who[r.created_by] || r.created_by })) };
}

async function materials(scope) {
  const rows = list(await db(`materials?class_name=${inList(classSpellings(scope))}&status=neq.rejected&select=id,class_name,subject,chapter,title,kind,url,status,owner_name,owner_type,created_at&order=created_at.desc&limit=200`, { schema: 'student' }));
  return rows.sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1));
}

// School, college and honours routines, read in pages (the database answers at most 1000 rows at once).
async function routine(select) {
  const out = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const rows = list(await db(`routine_slots?select=section,${select}&order=class_name.asc,day_of_week.asc,period_label.asc&limit=1000&offset=${offset}`));
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

async function distribution(scope) {
  const [rows, versions] = await Promise.all([routine('class_name,subject,teacher_ids,teacher_shortnames'), db('system_settings?key=eq.class_versions&select=value')]);
  const english = versions[0]?.value || {};
  const found = new Map();
  for (const r of rows) {
    const { grade, section } = splitRoutineClass(r.class_name);
    if (!covers(scope, grade, section)) continue;
    for (const p of core.subjectParts(r.subject, r.teacher_ids, r.teacher_shortnames, null)) {
      const key = `${r.class_name}|${core.normKey(p.part)}`;
      const e = found.get(key) || { class_name: r.class_name, grade: r.section === 'honours' ? r.class_name.replace(/\(.*\)$/, '') : grade, subject: p.part, key: core.normKey(p.part), teachers: new Set(), periods: 0 };
      (p.teacher_ids || []).forEach(id => { const i = list(r.teacher_ids).map(String).indexOf(String(id)); e.teachers.add(list(r.teacher_shortnames)[i] || String(id)); });
      e.periods++; found.set(key, e);
    }
  }
  const [made, syl] = await Promise.all([
    db('lesson_schedules?select=class_name,subject_part&limit=5000'),
    db('lesson_syllabi?select=grade,subject_key,status,updated_at&order=updated_at.asc&limit=5000'),
  ]);
  const planned = new Set(list(made).map(s => `${s.class_name}|${core.normKey(s.subject_part)}`));
  const status = new Map(list(syl).map(s => [`${s.grade}|${s.subject_key}`, s.status]));
  return [...found.values()].map(e => ({ class_name: e.class_name, subject: e.subject, teachers: [...e.teachers].join(', '), periods: e.periods, planned: planned.has(`${e.class_name}|${e.key}`), syllabus: status.get(`${e.grade}|${e.key}${english[e.class_name] === 'English Version' ? '@en' : ''}`) || 'none' }))
    .sort((a, b) => a.class_name.localeCompare(b.class_name, undefined, { numeric: true }) || a.subject.localeCompare(b.subject));
}

async function setup() {
  const [rows, staff, slots] = await Promise.all([
    db('class_coordinators?select=id,user_id,class,section&order=class.asc,section.asc&limit=2000'),
    db('users_profile?select=teacher_id,full_name,shortname&order=full_name.asc&limit=3000'),
    routine('class_name'),
  ]);
  const sections = {};
  for (const r of slots) {
    const { grade, section } = splitRoutineClass(r.class_name);
    const cls = CLASS_NAMES.find(n => canon(n) === canon(grade));
    if (cls && section) (sections[cls] ||= new Set()).add(sectionKey(section));
  }
  const who = Object.fromEntries(list(staff).map(s => [String(s.teacher_id), s.full_name]));
  return {
    assigned: list(rows).map(r => ({ ...r, name: who[r.user_id] || r.user_id })),
    staff: list(staff).filter(s => s.full_name).map(s => ({ id: String(s.teacher_id), name: s.full_name, short: s.shortname || '' })),
    classes: CLASS_NAMES.map(n => ({ name: n, sections: [...(sections[n] || [])].sort() })),
  };
}

export async function POST(request) {
  let session;
  try { session = await sessionFrom(request); } catch (e) { console.error('[staff-session]', e.message); return unavailable(); }
  if (!session) return signInRequired();
  const body = (await request.json().catch(() => null)) || {};
  const ok = data => NextResponse.json({ result: 'success', ...data });
  const bad = message => NextResponse.json({ result: 'error', message });
  try {
    const all = session.has(ALL_CLASSES), own = list(await mine(session.id));
    if (body.action === 'me') return ok({ classes: own, all, admin: session.isAdmin });
    if (!all && !own.length) return forbidden('You are not a class coordinator.');

    if (['setup', 'assign', 'unassign'].includes(body.action)) {
      if (!session.isAdmin) return forbidden('Only an Admin chooses the coordinators.');
      if (body.action === 'assign') {
        const user_id = clip(body.user_id, 40), cls = CLASS_NAMES.find(n => n === body.class);
        const sections = list(body.sections).map(s => clip(s, 10)).filter(Boolean);
        if (!user_id || !cls) return bad('Pick a teacher and a class.');
        await db('class_coordinators?on_conflict=user_id,class,section', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: (sections.length ? sections : ['']).map(section => ({ user_id, class: cls, section, created_by: session.id })) });
      }
      if (body.action === 'unassign') await db(`class_coordinators?id=eq.${Number(body.id) || 0}`, { method: 'DELETE' });
      return ok(await setup());
    }

    // The classes this request is about: a coordinator's own; Admin, VP and Cord may name any one class.
    let scope = own;
    if (all && CLASS_NAMES.includes(body.class)) scope = [{ class: body.class, section: clip(body.section, 10) }];
    else if (all && !own.length) scope = [{ class: CLASS_NAMES[7], section: '' }];

    if (body.action === 'diary') return ok({ items: await diary(scope) });
    if (body.action === 'plans') return ok(await plans(scope));
    if (body.action === 'materials') return ok({ items: await materials(scope) });
    if (body.action === 'distribution') return ok({ items: await distribution(scope) });
    // Decisions are checked against every class the person may act on, not the one being viewed.
    const may = all ? CLASS_NAMES.map(c => ({ class: c, section: '' })) : own;
    if (body.action === 'plan_open') {
      const [plan] = await planRows(may, `*&id=eq.${Number(body.id) || 0}`);
      return plan ? ok({ plan }) : bad('That lesson plan is not in your classes.');
    }
    if (body.action === 'decide') {
      const note = clip(body.note, 500), decision = body.decision, ids = [...new Set((list(body.ids).length ? body.ids : [body.id]).map(Number).filter(Boolean))].slice(0, 100);
      const kind = body.kind === 'lesson_plan' ? 'lesson_plan' : 'diary';
      const allowed = kind === 'diary' ? ['checked', 'returned', 'remark'] : ['approved', 'returned'];
      if (!ids.length || !allowed.includes(decision)) return bad('Nothing to do.');
      if (decision !== 'checked' && decision !== 'approved' && !note) return bad('Write a note first.');
      const rows = kind === 'diary' ? (await diaryRows(may)).filter(r => ids.includes(Number(r.id))) : (await planRows(may, 'id,class_name,subject,topic,created_by')).filter(r => ids.includes(Number(r.id)));
      if (rows.length !== ids.length) return forbidden('Some of these are not in your classes.');
      // discipline is for viewing and remarking only
      if (kind === 'diary' && decision !== 'remark' && rows.some(isDiscipline)) return bad('A discipline entry can only be remarked on.');
      await db('coordinator_reviews', { method: 'POST', prefer: 'return=minimal', body: rows.map(r => ({ kind, item_id: String(r.id), user_id: session.id, decision, note: note || null })) });
      if (decision === 'returned' || decision === 'remark') {
        for (const r of rows) await notify(r.teacher_id || r.created_by, decision === 'returned' ? 'Sent back by the class coordinator' : 'Remark from the class coordinator',
          `${kind === 'diary' ? r.subject || r.entry_type : `${r.class_name} ${r.subject}: ${r.topic}`}: ${note}`.slice(0, 500), { kind, id: r.id });
      }
      return ok({ done: rows.length });
    }
    return bad('Unknown action.');
  } catch (e) {
    console.error('[coordinator]', e.message);
    return bad('Something went wrong. Please try again.');
  }
}
