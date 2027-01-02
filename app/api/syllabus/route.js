import { guarded } from '../../../lib/staff-session.mjs';
import { canon } from '../../../lib/coordinator.mjs';
import { bookNames } from '../../../lib/book-map.mjs';
import { subjectParts } from '../../../lib/distribute-core.mjs';
// Syllabus: the chapter-and-lesson breakdown of each book (teacher_staff.lesson_curricula, which also
// feeds the Chapter & Lesson picker in My Lesson Plan).
// Importing is allowed only for a teacher assigned to that class and subject (the current routine). Everyone with the screen can look.
import { NextResponse } from 'next/server';
import { chapterNames, matchNames } from '../../../lib/book-chapters-db.mjs';

export const dynamic = 'force-dynamic';

const enc = encodeURIComponent;
async function sb(path, { schema = 'public', method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json', 'Accept-Profile': schema, 'Content-Profile': schema,
      ...(method === 'GET' ? {} : { Prefer: prefer || 'return=representation' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database error ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : [];
}

const CLASS_ORDER = ['Nursery', 'KG', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine-Ten', 'Eleven', 'Twelve', 'BBA-1', 'BBA-2', 'BBA-3', 'BBA-5', 'BBA-7', 'Mgt-1', 'Mgt-2', 'Mgt-3', 'Mgt-4'];
const VERSIONS = ['Bangla Version', 'English Version'];
// Nine and Ten (science and commerce) read from the same NCTB books.
const classKey = name => (/^(Nine|Ten)\b/i.test(String(name || '')) ? 'Nine-Ten' : String(name || '').trim());
const loose = v => String(v == null ? '' : v).normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

// The routine's name for a subject -> the book names it may import under (first = the usual one).
const BOOKS = {
  'bangla': ['Bangla', 'Amar Boi'], 'bang': ['Bangla', 'Amar Boi'], 'amar boi': ['Amar Boi', 'Bangla'],
  'bangla 1st paper': ['Bangla 1st Paper', 'Bangla'],
  'english': ['English for Today', 'English'], 'eng': ['English for Today', 'English'],
  'english 1st paper': ['English for Today', 'English 1st Paper'],
  'english 2nd paper': ['English 2nd Paper', 'English Grammar and Composition'],
  'mathematics': ['Mathematics'], 'math': ['Mathematics'], 'general mathematics': ['Mathematics', 'General Mathematics'],
  'h math': ['Higher Mathematics'],
  'science': ['Science', 'Elementary Science'], 'sci': ['Science', 'Elementary Science'],
  'social and elementary science': ['Elementary Science', 'Social Science', 'Social and Elementary Science'],
  'bangladesh and global studies': ['Bangladesh and Global Studies', 'Social Science'], 'hss': ['Bangladesh and Global Studies', 'Social Science'],
  'religion and moral education': ['Islamic Studies', 'Hindu Religion', 'Buddhist Religion', 'Christian Religion', 'Religion and Moral Education'],
  'rel': ['Islamic Studies', 'Hindu Religion', 'Buddhist Religion', 'Christian Religion', 'Religion and Moral Education'],
  'physical and mental health studies': ['Physical and Mental Health', 'Physical and Mental Health Studies'],
  'digital technology': ['Digital Technology', 'ICT'], 'ict': ['ICT', 'Digital Technology'],
  'arts & crafts': ['Arts', 'Arts & Crafts'], 'drawing': ['Arts', 'Drawing'],
};
const booksFor = subject => BOOKS[loose(subject)] || [String(subject).trim()];

let cache = null;
// Who teaches what comes from the current routine (school, college and honours), not from last year's lists.
const GRADE_WORDS = { nursery: 'Nursery', kg: 'KG', one: 'One', two: 'Two', three: 'Three', four: 'Four', five: 'Five', six: 'Six', seven: 'Seven', eight: 'Eight', nine: 'Nine-Ten', ten: 'Nine-Ten', eleven: 'Eleven', twelve: 'Twelve' };
const bookClass = r => (r.section === 'honours' ? String(r.class_name).replace(/\(.*\)$/, '') : GRADE_WORDS[canon(String(r.class_name).split('-')[0])]);
async function assignments() {
  if (cache && Date.now() - cache.at < 60e3) return cache.value;
  const rows = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const page = await sb(`routine_slots?select=section,class_name,subject,teacher_ids,teacher_shortnames&order=class_name.asc,day_of_week.asc,period_label.asc&limit=1000&offset=${offset}`, { schema: 'teacher_staff' });
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const who = new Map(), byKey = new Map();
  for (const r of rows) {
    const cls = bookClass(r);
    if (!cls) continue;
    (r.teacher_ids || []).forEach((t, i) => { if (t && (r.teacher_shortnames || [])[i]) who.set(String(t), r.teacher_shortnames[i]); });
    for (const p of subjectParts(r.subject, r.teacher_ids, r.teacher_shortnames, null)) {
      const key = `${cls}|${loose(p.part)}`;
      if (!byKey.has(key)) byKey.set(key, { class_name: cls, name: p.part, books: [...new Set([...booksFor(p.part), ...bookNames(p.part, cls)])], ids: new Set() });
      (p.teacher_ids || []).filter(Boolean).forEach(t => byKey.get(key).ids.add(String(t)));
    }
  }
  cache = { at: Date.now(), value: { list: [...byKey.values()], who } };
  return cache.value;
}

async function signedIn(userId) {
  const id = String(userId || '').trim().slice(0, 40);
  if (!id) return null;
  const [row] = await sb(`app_users?user_id=eq.${enc(id)}&select=user_id`, { schema: 'teacher_staff' });
  return row ? id : null;
}
const mayImport = (list, id, cls, book) => list.some(x => x.class_name === cls && x.ids.has(id) && x.books.some(b => loose(b) === loose(book)));

async function overview(id) {
  const { list, who } = await assignments();
  const rows = await sb('lesson_curricula?select=class_name,version,subject,lectures&limit=5000', { schema: 'teacher_staff' });
  const have = new Map();
  for (const r of rows) {
    const k = `${classKey(r.class_name)}|${loose(r.subject)}|${r.version || ''}`;
    const h = have.get(k) || { book: r.subject, version: r.version || '', chapters: 0, lessons: 0, cls: classKey(r.class_name) };
    h.chapters += 1; h.lessons += Array.isArray(r.lectures) ? r.lectures.length : 0;
    have.set(k, h);
  }
  const used = new Set();
  const cards = list.map(x => {
    const mine = [];
    for (const [k, h] of have) if (h.cls === x.class_name && x.books.some(b => loose(b) === loose(h.book))) { mine.push({ book: h.book, version: h.version, chapters: h.chapters, lessons: h.lessons }); used.add(k); }
    return { class_name: x.class_name, subject: x.name, books: x.books, mine: x.ids.has(id), teachers: [...x.ids].map(t => who.get(t) || t).sort(), have: mine };
  });
  // Books already in the portal that no routine subject points at: still shown, nobody can import them.
  for (const [k, h] of have) {
    if (used.has(k)) continue;
    let c = cards.find(y => y.class_name === h.cls && loose(y.subject) === loose(h.book));
    if (!c) { c = { class_name: h.cls, subject: h.book, books: [h.book], mine: false, teachers: [], have: [] }; cards.push(c); }
    c.have.push({ book: h.book, version: h.version, chapters: h.chapters, lessons: h.lessons });
  }
  const rank = c => { const i = CLASS_ORDER.indexOf(c); return i < 0 ? 99 : i; };
  cards.sort((a, b) => rank(a.class_name) - rank(b.class_name) || a.subject.localeCompare(b.subject));
  return { cards, versions: VERSIONS };
}

async function chaptersOf(p, id) {
  const cls = String(p.class_name || ''), book = String(p.book || ''), version = String(p.version || '');
  const rows = await sb(`lesson_curricula?class_name=eq.${enc(cls)}&subject=eq.${enc(book)}&version=eq.${enc(version)}&select=id,chapter,lectures,is_editable,created_by&order=id.asc&limit=1000`, { schema: 'teacher_staff' });
  return rows.map(r => ({ id: r.id, chapter: r.chapter, locked: !r.is_editable && String(r.created_by) !== id, lessons: (Array.isArray(r.lectures) ? r.lectures : []).map(l => ({ lecture_number: l.lecture_number, topic: l.topic || '', page_number: l.page_number || '', learning_outcome: l.learning_outcome || '' })) }));
}

const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
function cleanLessons(raw) {
  const out = [], seen = new Set();
  for (const l of Array.isArray(raw) ? raw.slice(0, 400) : []) {
    let n = Math.floor(Number(l && l.lecture_number));
    if (!Number.isFinite(n) || n < 1 || seen.has(n)) { n = 1; while (seen.has(n)) n++; }
    const row = { lecture_number: n, topic: str(l.topic, 500), learning_outcome: str(l.learning_outcome, 2000), page_number: str(l.page_number, 60), elaborate_summary: str(l.elaborate_summary, 6000), textbook_context: str(l.textbook_context, 6000) };
    if (!row.topic && !row.learning_outcome && !row.elaborate_summary) continue;
    seen.add(n); out.push(row);
  }
  return out.sort((a, b) => a.lecture_number - b.lecture_number);
}

async function importBook(p, id) {
  const cls = str(p.class_name, 40), book = str(p.book, 120), version = str(p.version, 40);
  if (!VERSIONS.includes(version)) return { error: 'Choose Bangla Version or English Version.' };
  const { list } = await assignments();
  if (!mayImport(list, id, cls, book)) return { error: `Only a teacher assigned to ${book} in Class ${cls} can import this syllabus.` };
  const chapters = Array.isArray(p.chapters) ? p.chapters.slice(0, 200) : [];
  if (!chapters.length) return { error: 'There is nothing to import.' };
  const T = { schema: 'teacher_staff' };
  const existing = await sb(`lesson_curricula?class_name=eq.${enc(cls)}&subject=eq.${enc(book)}&version=eq.${enc(version)}&select=*&order=id.asc&limit=1000`, T);
  const out = { added: 0, updated: 0, skipped: 0, lessons: 0, notes: [] };
  const names = await chapterNames();
  for (const c of chapters) {
    const name = names.name(cls, book, version, str(c.chapter, 300));
    const lessons = cleanLessons(c.lessons);
    if (!name || !lessons.length) { out.skipped++; out.notes.push(`${name || 'A chapter without a name'}: skipped, it has no ${name ? 'lessons' : 'name'}.`); continue; }
    const old = existing.find(r => loose(r.chapter) === loose(name));
    const log = (action, curriculumId, before) => sb('syllabus_import_log', { method: 'POST', prefer: 'return=minimal', body: { user_id: id, class_name: cls, version, subject: book, chapter: name, action, curriculum_id: curriculumId, before } });
    if (!old) {
      const [row] = await sb('lesson_curricula', { ...T, method: 'POST', body: { class_name: cls, subject: book, version, chapter: name, lectures: lessons, is_editable: true, created_by: id } });
      existing.push(row);
      await log('new', row.id, null);
      out.added++; out.lessons += lessons.length;
      continue;
    }
    const mode = c.mode;
    if (mode !== 'add' && mode !== 'replace') { out.skipped++; continue; }
    if (!old.is_editable && String(old.created_by) !== id) { out.skipped++; out.notes.push(`${name}: skipped, another teacher has locked this chapter.`); continue; }
    const before = Array.isArray(old.lectures) ? old.lectures : [];
    let next = lessons, gained = lessons.length;
    if (mode === 'add') {
      const have = new Set(before.map(l => Number(l.lecture_number)));
      const extra = lessons.filter(l => !have.has(l.lecture_number));
      if (!extra.length) { out.skipped++; continue; }
      next = [...before, ...extra].sort((a, b) => Number(a.lecture_number) - Number(b.lecture_number));
      gained = extra.length;
    }
    await log(mode, old.id, before);
    await sb(`lesson_curricula?id=eq.${old.id}`, { ...T, method: 'PATCH', prefer: 'return=minimal', body: { lectures: next, updated_at: new Date().toISOString() } });
    old.lectures = next;
    out.updated++; out.lessons += gained;
  }
  return out;
}

async function _POST(request) {
  try {
    const body = await request.json();
    const id = await signedIn(body.user_id);
    if (!id) return NextResponse.json({ result: 'error', message: 'Please sign in again.' }, { status: 401 });
    const p = body.payload || {};
    let out;
    switch (body.action) {
      case 'get_overview': out = await overview(id); break;
      case 'get_chapters': out = { chapters: await chaptersOf(p, id) }; break;
      case 'match_names': out = await matchNames((Array.isArray(p.names) ? p.names : []).slice(0, 200).map(n => ({ class_name: str(p.class_name, 40), subject: str(p.book, 120), version: str(p.version, 40), chapter: str(n, 300) }))); break;
      case 'save_import': out = await importBook(p, id); break;
      default: return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 404 });
    }
    if (out.error) return NextResponse.json({ result: 'error', message: out.error });
    return NextResponse.json({ result: 'success', ...out });
  } catch (err) {
    console.error('syllabus error', err.message);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}

export const POST = guarded(_POST);
