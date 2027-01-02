import { guarded } from '../../../lib/staff-session.mjs';
import { NextResponse } from 'next/server';
import { chapterNames } from '../../../lib/book-chapters-db.mjs';
import * as Q from '../../../lib/quiz-core.mjs';
import { reviewScope, covers } from '../../../lib/review-scope.mjs';
import { fetchPicture, PictureError } from '../../../lib/fetch-picture.mjs';
import { isOverseer, READ_ONLY_MESSAGE } from '../../../lib/overseer.mjs';

// Question Bank & Quizzes, teacher side. The student side is in ccpc-students
// (/api/portal). Rules both sides must agree on live in lib/quiz-core.mjs.
//
// Tables: teacher_staff.qbank_questions, student.quizzes, student.quiz_attempts,
// student.quiz_views, teacher_staff.qbank_sets (migration_quizzes.sql).
// Pictures: storage bucket "quiz". Videos and animations: "quiz-media".

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const BUCKET = 'quiz';
const MEDIA_BUCKET = 'quiz-media';
const SEE_ALL_ROLES = ['Admin', 'Study Zone Admin', 'VP', 'Cord', 'Principal'];
// A Principal with no working role looks at everything and changes nothing (lib/overseer.mjs).
const READ_ACTIONS = new Set(['get_bank_options', 'list_bank_questions', 'get_bank_questions', 'scan_bank_duplicates', 'twin_overview', 'get_bank_shares', 'list_sets', 'get_set', 'image_data', 'get_audience_options', 'get_audience_students', 'list_quizzes', 'get_quiz', 'get_quiz_results', 'get_attempt_detail', 'get_combined_results']);
const THEMES = ['ocean', 'sunset', 'forest', 'galaxy', 'candy', 'ember'];
const BANK_FIELDS = ['class_name', 'subject', 'version', 'chapter', 'topic', 'type', 'text', 'image', 'media', 'options', 'correct', 'marks', 'explanation', 'fixed_order', 'time_sec'];
const TAG_LEVELS = ['class_name', 'subject', 'chapter', 'topic'];
const STUDENT_COLUMNS = 'student_id,student_name,class,section,roll,group,session';
const CLASS_ORDER = ['nursery', 'kg', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

class HttpError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

// ── Supabase REST ───────────────────────────────────────────────────────────

const enc = encodeURIComponent;
// PostgREST in.(…) list; strings are quoted so commas inside them are safe.
const inList = values => `(${values.map(v => (typeof v === 'number' ? v : enc(`"${String(v).replace(/["\\]/g, '\\$&')}"`))).join(',')})`;
const nowIso = () => new Date().toISOString();

async function sb(schema, path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      'Accept-Profile': schema,
      'Content-Profile': schema,
      ...(method === 'GET' ? {} : { Prefer: 'return=representation' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const text = await res.text();
  if (!res.ok) {
    console.error('quiz-admin database error', method, path.split('?')[0], res.status, text);
    throw new HttpError('Database error. Please try again.', 500);
  }
  return text ? JSON.parse(text) : [];
}

// Every row, in pages. `path` must carry an order= so pages don't overlap.
async function sbAll(schema, path) {
  const PAGE = 1000;
  let out = [];
  for (let from = 0; ; from += PAGE) {
    const rows = await sb(schema, path, { headers: { 'Range-Unit': 'items', Range: `${from}-${from + PAGE - 1}` } });
    out = out.concat(rows);
    if (rows.length < PAGE) return out;
  }
}

async function inBatches(list, size, fn) {
  for (let i = 0; i < list.length; i += size) await Promise.all(list.slice(i, i + size).map(fn));
}

// ── Users ───────────────────────────────────────────────────────────────────
// Same trust model as the rest of this app's admin routes: the client sends
// user_id and the roles are read from the database.

async function loadUser(userId) {
  if (!userId) throw new HttpError('Please sign in again.', 401);
  const [rows, profile, reviewing] = await Promise.all([
    sb('teacher_staff', `app_users?user_id=eq.${enc(userId)}&select=user_id,role,email`),
    sb('teacher_staff', `users_profile?teacher_id=eq.${enc(userId)}&select=full_name`),
    sb('student', `reviewers?teacher_id=eq.${enc(userId)}&select=role,class_name`),
  ]);
  const roles = String(rows[0]?.role || '').split(',').map(r => r.trim()).filter(Boolean);
  if (!rows[0] || !roles.length) throw new HttpError('You do not have access to quizzes.', 403);
  return {
    id: rows[0].user_id,
    name: profile[0]?.full_name || rows[0].email || rows[0].user_id,
    isAdmin: roles.includes('Admin') || roles.includes('Study Zone Admin'),
    seesAll: roles.some(r => SEE_ALL_ROLES.includes(r)),
    readOnly: isOverseer(roles),
    bankAll: isOverseer(roles) || roles.some(r => r === 'Admin' || r === 'Study Zone Admin' || r === 'Cord' || r === 'VP'),
    reviews: reviewScope(reviewing),   // classes this teacher reviews (Study Zone Settings)
  };
}

// ── Cleaning input ──────────────────────────────────────────────────────────

const cleanLabel = v => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 200);
const labelKey = v => cleanLabel(v).toLowerCase();
const missingTags = q => TAG_LEVELS.some(k => !q[k]);
const pick = (obj, keys) => Object.fromEntries(keys.map(k => [k, obj[k]]));
const cleanIds = ids => [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 1000);
const imagePrefix = () => `${SB_URL}/storage/v1/object/public/${BUCKET}/`;
const cleanImage = url => (typeof url === 'string' && url.startsWith(imagePrefix()) ? url : null);

function cleanQuestion(raw) {
  const used = new Set();
  const options = (Array.isArray(raw?.options) ? raw.options : []).slice(0, 6).map((o, i) => {
    let id = String(o?.id ?? '');
    if (!/^[a-z0-9_]{1,12}$/i.test(id) || used.has(id)) id = ['a', 'b', 'c', 'd', 'e', 'f'].find(x => !used.has(x)) || `o${i}`;
    used.add(id);
    return { id, text: String(o?.text ?? '').trim().slice(0, 1000), image: cleanImage(o?.image) };
  });
  const optionIds = new Set(options.map(o => o.id));
  const time = Math.round(Number(raw?.time_sec));
  return {
    type: raw?.type === 'multi' ? 'multi' : 'single',
    text: String(raw?.text ?? '').trim().slice(0, 5000),
    image: cleanImage(raw?.image),
    media: Q.cleanMedia(raw?.media),
    options,
    correct: [...new Set((Array.isArray(raw?.correct) ? raw.correct : []).map(String))].filter(id => optionIds.has(id)),
    marks: Math.min(100, Math.max(0, Number(raw?.marks ?? 1) || 0)),
    explanation: String(raw?.explanation ?? '').trim().slice(0, 3000),
    fixed_order: !!raw?.fixed_order,
    time_sec: time >= 5 && time <= 600 ? time : null,
    class_name: cleanLabel(raw?.class_name),
    subject: cleanLabel(raw?.subject),
    version: Q.versionOf(raw?.version),
    chapter: cleanLabel(raw?.chapter),
    topic: cleanLabel(raw?.topic),
  };
}

// A newly typed label that only differs in case or spacing from one already in
// use takes the existing spelling, so "Vectors" and "vectors " don't split.
function canonicalTags(q, known) {
  const out = {};
  let pool = known;
  for (const level of TAG_LEVELS) {
    const value = cleanLabel(q[level]);
    const hit = pool.find(r => labelKey(r[level]) === labelKey(value));
    out[level] = hit ? cleanLabel(hit[level]) : value;
    pool = pool.filter(r => labelKey(r[level]) === labelKey(value));
  }
  known.push({ ...out });
  return out;
}

// Bangla / English twins (public.qbank_twins): every link, as maps in both directions.
async function twinMaps() {
  const rows = await sbAll('public', 'qbank_twins?select=bn_id,en_id&order=id.asc');
  const of = new Map();
  rows.forEach(r => { of.set(r.bn_id, r.en_id); of.set(r.en_id, r.bn_id); });
  return { rows, of };
}

// Questions shared with named teachers (public.qbank_shares). Everyone-sharing
// stays the is_shared flag; a row also counts as shared with a viewer who is listed here.
async function shareMaps() {
  const rows = await sbAll('public', 'qbank_shares?select=question_id,teacher_id&order=question_id.asc,teacher_id.asc');
  const by = new Map();
  rows.forEach(r => {
    if (!by.has(r.question_id)) by.set(r.question_id, []);
    by.get(r.question_id).push(String(r.teacher_id));
  });
  return by;
}
// Puts `shared_with` (teacher ids) on each row; the output only shows it to the owner.
async function attachShares(rows) {
  const list = (Array.isArray(rows) ? rows : [rows]).filter(Boolean);
  if (!list.length) return rows;
  const by = await shareMaps();
  list.forEach(r => { r.shared_with = by.get(r.id) || []; });
  return rows;
}
const sharedToMe = async user => (await sbAll('public', `qbank_shares?teacher_id=eq.${enc(user.id)}&select=question_id&order=question_id.asc`)).map(r => r.question_id);

// What a quiz question stores about its translation, or null when the twin is
// missing, cannot be used by this person, or no longer lines up.
function altFor(base, twin) {
  if (!twin || Q.twinProblem(base, twin)) return null;
  return Q.buildAlt(base, twin);
}

// The questions plus their twins (a pair is archived, shared and so on as one).
async function withTwinIds(ids) {
  const { of } = await twinMaps();
  return [...new Set(ids.flatMap(id => [id, of.get(id)]).filter(Boolean))];
}

// After questions are saved: link the ones an import marked as a pair, and drop
// the link of any pair an edit made unequal (answer moved, option added…).
async function settleTwins(saved, list, user) {
  const out = { linked: 0, unlinked: [], skipped: [] };
  const rows = saved.filter(Boolean);
  const twins = await twinMaps();
  // pairs named by an import (same "pair" text on one Bangla and one English row)
  const groups = new Map();
  saved.forEach((row, i) => {
    const key = row && String(list[i]?.pair ?? '').trim().slice(0, 100);
    if (!key) return;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  });
  const toLink = [];
  groups.forEach((rs, key) => {
    const en = rs.find(r => Q.versionOf(r.version) === 'English Version'), bn = rs.find(r => Q.versionOf(r.version) === 'Bangla Version');
    const why = rs.length !== 2 || !en || !bn ? `Pair "${key}" needs one English and one Bangla row.` : Q.twinProblem(en, bn);
    if (why) { out.skipped.push({ pair: key, why }); return; }
    if (twins.of.has(en.id) || twins.of.has(bn.id)) { out.skipped.push({ pair: key, why: 'One of them already has a twin.' }); return; }
    toLink.push({ en_id: en.id, bn_id: bn.id, linked_by: user.id });
  });
  if (toLink.length) { await sb('public', 'qbank_twins', { method: 'POST', body: toLink }); out.linked = toLink.length; }
  // an edited question whose twin no longer lines up
  const byId = new Map(rows.map(r => [r.id, r]));
  const other = rows.map(r => twins.of.get(r.id)).filter(id => id && !byId.has(id));
  const more = other.length ? await sb('teacher_staff', `qbank_questions?id=in.(${[...new Set(other)].join(',')})&select=*`) : [];
  more.forEach(r => byId.set(r.id, r));
  const broken = [];
  twins.rows.forEach(t => {
    const a = byId.get(t.en_id), b = byId.get(t.bn_id);
    if ((a && rows.some(r => r.id === a.id)) || (b && rows.some(r => r.id === b.id))) {
      if (a && b && Q.twinProblem(a, b)) broken.push(t);
    }
  });
  if (broken.length) {
    const ids = broken.flatMap(t => [t.en_id, t.bn_id]).join(',');
    await sb('public', `qbank_twins?or=(en_id.in.(${ids}),bn_id.in.(${ids}))`, { method: 'DELETE' });
    out.unlinked = broken.flatMap(t => [t.en_id, t.bn_id]);
  }
  return out;
}

// Only an `alt` whose options line up with the question's own is kept.
function cleanAlt(raw, q) {
  if (!raw || typeof raw !== 'object') return null;
  const version = Q.versionOf(raw.version);
  const options = Array.isArray(raw.options) ? raw.options : [];
  if (!version || version === q.version || options.length !== q.options.length) return null;
  return {
    bank_id: Number(raw.bank_id) || null,
    version,
    text: String(raw.text ?? '').trim().slice(0, 5000),
    image: cleanImage(raw.image),
    media: Q.cleanMedia(raw.media),
    explanation: String(raw.explanation ?? '').trim().slice(0, 3000),
    options: options.map((o, i) => ({ id: q.options[i].id, text: String(o?.text ?? '').trim().slice(0, 1000), image: cleanImage(o?.image) })),
  };
}

const knownTags = () => sbAll('teacher_staff', `qbank_questions?select=${TAG_LEVELS.join(',')}&order=id.asc`);

function cleanAudience(a) {
  const mode = a?.mode === 'students' ? 'students' : 'sections';
  return {
    mode,
    sections: (Array.isArray(a?.sections) ? a.sections : [])
      .map(s => ({
        class: cleanLabel(s?.class),
        section: String(s?.section ?? '').trim(),
        ...(cleanLabel(s?.session) ? { session: cleanLabel(s.session) } : {}),
      }))
      .filter(s => s.class),
    group: cleanLabel(a?.group),
    session: cleanLabel(a?.session),
    student_ids: mode === 'students' ? [...new Set((a?.student_ids || []).map(String).filter(Boolean))].slice(0, 3000) : [],
  };
}

function cleanSettings(input) {
  const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
  const num = (v, min, max, fallback) => {
    const n = Number(v);
    return v === '' || v === null || v === undefined || !Number.isFinite(n) ? fallback : Math.min(max, Math.max(min, n));
  };
  const date = v => { const t = Q.toMs(v); return t === null ? null : new Date(t).toISOString(); };
  const draw = num(input.draw_count, 1, 500, null);
  return {
    quiz_type: oneOf(input.quiz_type, ['preparatory', 'post_lesson'], 'post_lesson'),
    class_dates: (Array.isArray(input.class_dates) ? input.class_dates : []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 60),
    lesson_plan_ids: (Array.isArray(input.lesson_plan_ids) ? input.lesson_plan_ids : []).slice(0, 100),
    instructions: String(input.instructions ?? '').trim().slice(0, 3000),
    draw_count: draw === null ? null : Math.round(draw),
    balance_topics: !!input.balance_topics,
    opens_at: date(input.opens_at),
    closes_at: date(input.closes_at),
    timer_mode: oneOf(input.timer_mode, ['none', 'quiz', 'per_question'], 'quiz'),
    time_limit_min: num(input.time_limit_min, 0.5, 600, null),
    question_time_sec: Math.round(num(input.question_time_sec, 5, 600, 30)),
    max_attempts: input.max_attempts === null ? null : Math.round(num(input.max_attempts, 1, 50, 1)),
    score_policy: oneOf(input.score_policy, ['best', 'latest', 'average'], 'best'),
    shuffle_questions: input.shuffle_questions !== false,
    shuffle_options: input.shuffle_options !== false,
    negative_mark: num(input.negative_mark, 0, 100, 0),
    option_labels: oneOf(input.option_labels, ['ABCD', 'কখগঘ'], 'ABCD'),
    result_visibility: oneOf(input.result_visibility, ['immediate', 'after_close', 'manual'], 'immediate'),
    show_answers: oneOf(input.show_answers, ['never', 'after_submit', 'after_close'], 'after_close'),
    leaderboard: oneOf(input.leaderboard, ['off', 'top10', 'full'], 'top10'),
    rank_by: oneOf(input.rank_by, ['points', 'marks'], 'points'),
    theme: oneOf(input.theme, THEMES, 'ocean'),
    feedback_mode: oneOf(input.feedback_mode, ['end', 'instant'], 'end'),
    lifelines: Math.round(num(input.lifelines, 0, 3, 0)),
  };
}

// New and edited questions go to the teacher's bank; editing someone else's
// question makes the editor's own copy. Incomplete ones are left alone.
// Sets bank_id (and canonical tag spelling) on the objects passed in.
// `shareOwn` also applies each question's sharing switch to the owner's rows.
// A "new" question the owner already has, word for word, is linked, not copied.
const sameQuestionKey = q => JSON.stringify([
  ...TAG_LEVELS.map(k => q[k]), q.version || null, q.type, q.text || '', q.image || null, q.media?.url || null,
  (q.options || []).map(o => [o.id, o.text || '', o.image || null]), [...(q.correct || [])].sort(),
]);

async function syncToBank(list, user, bankById, { shareOwn = false } = {}) {
  const known = await knownTags(), book = await chapterNames();
  const inserts = [], targets = [];
  const base = { created_by: user.id, created_by_name: user.name };
  const mine = list.some(q => !bankById.get(q.bank_id))
    ? new Map((await sbAll('teacher_staff', `qbank_questions?created_by=eq.${enc(user.id)}&archived=eq.false&select=id,is_shared,${BANK_FIELDS.join(',')}&order=id.asc`))
      .map(r => [sameQuestionKey(r), r]))
    : new Map();
  for (const q of list) {
    if (!missingTags(q)) { q.chapter = book.name(q.class_name, q.subject, q.version, q.chapter); Object.assign(q, canonicalTags(q, known)); }
    const complete = !missingTags(q) && !Q.validateQuestion(q);
    const row = bankById.get(q.bank_id);
    if (!row) {
      q.bank_id = null;
      const twin = complete ? mine.get(sameQuestionKey(q)) : null;
      if (twin) {
        q.bank_id = twin.id;
        if (shareOwn && q.is_shared && !twin.is_shared) await sb('teacher_staff', `qbank_questions?id=eq.${twin.id}`, { method: 'PATCH', body: { is_shared: true, updated_at: nowIso() } });
      } else if (complete) { inserts.push({ ...pick(q, BANK_FIELDS), ...base, is_shared: q.is_shared, forked_from_id: null }); targets.push(q); }
      continue;
    }
    if (!complete) continue;
    const own = row.created_by === user.id;
    const reshare = own && shareOwn && !!row.is_shared !== !!q.is_shared;
    if (own && (q.edited || reshare)) {
      await sb('teacher_staff', `qbank_questions?id=eq.${row.id}`, {
        method: 'PATCH',
        body: { ...(q.edited ? pick(q, BANK_FIELDS) : {}), ...(shareOwn ? { is_shared: !!q.is_shared } : {}), updated_at: nowIso() },
      });
    } else if (!own && q.edited) {
      inserts.push({ ...pick(q, BANK_FIELDS), ...base, is_shared: false, forked_from_id: row.id });
      targets.push(q);
    }
  }
  if (inserts.length) {
    const rows = await sb('teacher_staff', 'qbank_questions', { method: 'POST', body: inserts });
    rows.forEach((row, k) => { targets[k].bank_id = row.id; });
  }
}

const bankRowsFor = async ids => new Map((ids.length
  ? await attachShares(await sb('teacher_staff', `qbank_questions?id=in.(${ids.join(',')})&select=*`)) : []).map(r => [r.id, r]));

// ── Saved sets ──────────────────────────────────────────────────────────────

async function loadSet(id, user) {
  const n = Number(id);
  const [row] = Number.isInteger(n) && n > 0
    ? await sb('teacher_staff', `qbank_sets?id=eq.${n}&created_by=eq.${enc(user.id)}&select=*`) : [];
  if (!row) throw new HttpError('That set was not found.', 404);
  return row;
}

function cleanHeader(h) {
  return {
    ...Object.fromEntries(TAG_LEVELS.map(k => [k, cleanLabel(h?.[k])])),
    version: Q.versionOf(h?.version) || '',
    shared: !!h?.shared,
    sameChapter: h?.sameChapter !== false,
    sameTopic: h?.sameTopic !== false,
  };
}

// Stored items → the questions the editor works with. Someone else's question
// is kept only as a reference and shown while the sharing rule still allows it.
// The teacher's own unchanged questions follow the bank.
async function openSet(set, user) {
  const items = Array.isArray(set.items) ? set.items : [];
  const [bankById, locks] = await Promise.all([bankRowsFor(cleanIds(items.map(i => i.bank_id))), currentLocks()]);
  const visible = row => {
    const v = row && Q.bankVisibility(row, user.id, locks);
    return v === 'own' || v === 'shared' || (!!row && user.bankAll);
  };
  const questions = [], hidden = [];
  items.forEach((item, at) => {
    const row = bankById.get(item.bank_id);
    if (item.ref) {
      if (!visible(row)) { hidden.push({ at, item }); return; }
      questions.push({ ...pick(row, BANK_FIELDS), bank_id: row.id, is_shared: !!row.is_shared, mine: row.created_by === user.id, edited: false });
    } else if (row && row.created_by === user.id && !item.edited) {
      questions.push({ ...pick(row, BANK_FIELDS), bank_id: row.id, is_shared: !!row.is_shared, mine: true, edited: false });
    } else {
      questions.push({ ...item, bank_id: row ? row.id : null, mine: !row || row.created_by === user.id, edited: row ? !!item.edited : false });
    }
  });
  return { questions, hidden };
}

const setSummary = set => pick(set, ['id', 'name', 'header', 'question_count', 'ready_count', 'created_at', 'updated_at']);

// ── Students ────────────────────────────────────────────────────────────────

const classRank = c => { const i = CLASS_ORDER.indexOf(String(c).toLowerCase()); return i < 0 ? 99 : i; };
const compareStudents = (a, b) =>
  classRank(a.class) - classRank(b.class) ||
  String(a.class).localeCompare(String(b.class)) ||
  String(a.section).localeCompare(String(b.section)) ||
  String(a.roll ?? '').localeCompare(String(b.roll ?? ''), undefined, { numeric: true }) ||
  String(a.student_name ?? '').localeCompare(String(b.student_name ?? ''));

// student_id is left exactly as stored; class/section/group are trimmed (the
// data has a few stray line breaks).
const tidyStudent = s => ({ ...s, class: String(s.class ?? '').trim(), section: String(s.section ?? '').trim(), group: String(s.group ?? '').trim() });

async function audienceStudents(audience, columns = STUDENT_COLUMNS) {
  const a = audience || {};
  let rows = [];
  if (a.mode === 'students') {
    const ids = a.student_ids || [];
    for (let i = 0; i < ids.length; i += 150) {
      rows = rows.concat(await sb('student', `students_data?student_id=in.${inList(ids.slice(i, i + 150))}&select=${columns}`));
    }
  } else {
    const classes = [...new Set((a.sections || []).map(s => s.class))];
    if (!classes.length) return [];
    rows = await sbAll('student', `students_data?class=in.${inList(classes)}&select=${columns}&order=id.asc`);
    rows = rows.filter(r => Q.isEligible({ audience: a }, r));
  }
  return rows.map(tidyStudent).sort(compareStudents);
}

// ── Quizzes: shared helpers ─────────────────────────────────────────────────

const AUDIENCE_COLUMNS = 'student_id,class,section,group,session';

async function audienceClasses(audience) {
  const list = audience?.mode === 'students'
    ? (await audienceStudents(audience, AUDIENCE_COLUMNS)).map(s => s.class)
    : (audience?.sections || []).map(s => s.class);
  return [...new Set(list.filter(Boolean))];
}

// A quiz reviewer sees a published quiz that is for one of their classes, and may
// change it only when every class it is for is one of theirs.
async function quizReview(quiz, user) {
  if (!user.reviews.quiz.size || quiz.status === 'draft') return { see: false, change: false };
  const classes = await audienceClasses(quiz.audience);
  const theirs = classes.filter(c => covers(user.reviews.quiz, c));
  return { see: theirs.length > 0, change: classes.length > 0 && theirs.length === classes.length };
}

// review: this write is one a quiz reviewer may make (edit, close, archive, delete).
async function loadQuiz(id, user, { write = false, review = false } = {}) {
  const quizId = Number(id);
  if (!Number.isInteger(quizId) || quizId <= 0) throw new HttpError('Quiz not found.', 404);
  const [quiz] = await sb('student', `quizzes?id=eq.${quizId}&select=*`);
  if (!quiz) throw new HttpError('Quiz not found.', 404);
  if (quiz.created_by === user.id || (write ? user.isAdmin : user.seesAll)) return quiz;
  if (!write || review) {
    const may = await quizReview(quiz, user);
    if (write ? may.change : may.see) return quiz;
    if (may.see) throw new HttpError('This quiz is also for classes you do not review.', 403);
  }
  throw new HttpError('This quiz belongs to another teacher.', 403);
}

const hasAttempts = async quizId => (await sb('student', `quiz_attempts?quiz_id=eq.${quizId}&select=id&limit=1`)).length > 0;

// Bank ids that are in a scheduled or open quiz right now.
async function currentLocks() {
  const rows = await sbAll('student',
    `quizzes?status=eq.published&archived=eq.false&or=(closes_at.is.null,closes_at.gt.${enc(nowIso())})&select=id,status,archived,opens_at,closes_at,bank_ids&order=id.asc`);
  return Q.lockedBankIds(rows);
}

async function bumpUsage(bankIds) {
  if (!bankIds.length) return;
  const rows = await sb('teacher_staff', `qbank_questions?id=in.(${bankIds.join(',')})&select=id,used_count`);
  await inBatches(rows, 10, r => sb('teacher_staff', `qbank_questions?id=eq.${r.id}`, {
    method: 'PATCH', body: { used_count: (r.used_count || 0) + 1, last_used_at: nowIso() },
  }));
}

function publishProblem(quiz, { poolLocked = false, publishingNow = false } = {}) {
  const live = quiz.questions.filter(q => !q.voided);
  if (!live.length) return 'Add at least one question.';
  for (let i = 0; i < quiz.questions.length; i++) {
    const q = quiz.questions[i];
    if (q.voided) continue;
    const problem = Q.validateQuestion(q) || (missingTags(q) ? 'Pick a class, subject, chapter and topic.' : null);
    if (problem) return `Question ${i + 1}: ${problem}`;
  }
  if (!poolLocked && quiz.draw_count && quiz.draw_count > live.length) {
    return `"Questions per student" is ${quiz.draw_count}, but the pool has only ${live.length}.`;
  }
  if (quiz.timer_mode === 'quiz' && !quiz.time_limit_min) return 'Set the time limit in minutes, or choose another timer option.';
  if (quiz.opens_at && quiz.closes_at && Date.parse(quiz.closes_at) <= Date.parse(quiz.opens_at)) return 'The closing time must be after the opening time.';
  if (publishingNow && quiz.closes_at && Date.parse(quiz.closes_at) <= Date.now()) return 'The closing time is already past.';
  const a = quiz.audience || {};
  if (a.mode === 'students' ? !a.student_ids?.length : !a.sections?.length) return 'Choose who takes this quiz.';
  return null;
}

// Ends attempts whose time is over (or all of them once a quiz is closed by
// hand), grading what was last autosaved. Returns the up-to-date list.
async function finalizeStale(quiz, attempts, now = Date.now()) {
  const forced = quiz.status === 'closed' || quiz.archived;
  const closes = Q.toMs(quiz.closes_at);
  const windowOver = closes !== null && now > closes + Q.GRACE_MS;
  const out = [];
  for (const attempt of attempts) {
    if (attempt.status !== 'in_progress') { out.push(attempt); continue; }
    let current = attempt;
    let clockDone = false;
    if (quiz.timer_mode === 'per_question') {
      const clock = Q.advanceQuestionClock(quiz, attempt, now);
      current = { ...attempt, q_index: clock.q_index, q_started_at: clock.q_started_at, question_times: clock.question_times };
      clockDone = clock.done;
    }
    if (!(forced || windowOver || clockDone || Q.isExpired(current, now))) { out.push(current); continue; }
    const rows = await sb('student', `quiz_attempts?id=eq.${attempt.id}&status=eq.in_progress`, {
      method: 'PATCH', body: Q.finalizeAttempt(quiz, current, { now, status: 'auto_submitted' }),
    });
    out.push(rows[0] || (await sb('student', `quiz_attempts?id=eq.${attempt.id}&select=*`))[0] || attempt);
  }
  return out;
}

const answeredCount = a => Object.values(a.answers || {}).filter(v => Array.isArray(v) && v.length).length;

// Roster + attempts + views folded into one row per student.
function studentRows(quiz, roster, attempts, views, now, detail = false) {
  const byStudent = new Map();
  attempts.forEach(a => { if (!byStudent.has(a.student_id)) byStudent.set(a.student_id, []); byStudent.get(a.student_id).push(a); });
  const viewBy = new Map(views.map(v => [v.student_id, v]));
  const inRoster = new Set(roster.map(s => s.student_id));
  const outsiders = [...byStudent.keys()].filter(id => !inRoster.has(id)).map(id => {
    const a = byStudent.get(id)[0];
    return { student_id: id, student_name: a.student_name, class: a.class, section: a.section, roll: a.roll, group: a.group, session: a.session, outside_audience: true };
  });

  const rows = [...roster, ...outsiders].map(student => {
    const mine = (byStudent.get(student.student_id) || []).sort((a, b) => a.attempt_no - b.attempt_no);
    const view = viewBy.get(student.student_id) || null;
    const part = Q.participationState(view, mine, now);
    const live = mine.find(a => a.status === 'in_progress');
    const counted = Q.countedResult(mine, quiz.score_policy);
    const allowed = Q.attemptsAllowed(quiz, student.student_id);
    return {
      ...student,
      state: part.state,
      in_progress: part.in_progress,
      total_time_sec: part.total_time_sec,
      first_listed_at: view?.first_listed_at || null,
      first_opened_at: view?.first_opened_at || null,
      last_opened_at: view?.last_opened_at || null,
      open_count: view?.open_count || 0,
      attempts_used: mine.length,
      attempts_allowed: Number.isFinite(allowed) ? allowed : null,
      focus_lost: mine.reduce((s, a) => s + (a.focus_lost_count || 0), 0),
      started_at: mine[0]?.started_at || null,
      submitted_at: mine.map(a => a.submitted_at).filter(Boolean).sort().pop() || null,
      last_activity_at: [view?.last_opened_at, ...mine.flatMap(a => [a.last_saved_at, a.submitted_at, a.started_at])].filter(Boolean).sort().pop() || null,
      counted,
      live: live ? { answered: answeredCount(live), total: (live.question_ids || []).length, started_at: live.started_at, deadline_at: live.deadline_at } : null,
      attempts: mine.map(a => pick(a, ['id', 'attempt_no', 'status', 'score', 'total', 'percent', 'points', 'best_streak', 'time_taken_sec', 'started_at', 'submitted_at', 'focus_lost_count', 'correct_count', 'wrong_count', 'skipped_count', ...(detail ? ['question_ids', 'answers', 'question_times'] : [])])),
    };
  });

  const ranked = Q.rankRows(rows.filter(r => r.counted).map(r => ({ student_id: r.student_id, ...r.counted })), quiz.rank_by);
  const rankBy = new Map(ranked.map(r => [r.student_id, r.rank]));
  rows.forEach(r => { r.rank = rankBy.get(r.student_id) || null; });
  return rows;
}

function questionAnalysis(quiz, attempts) {
  const finished = attempts.filter(a => a.status !== 'in_progress');
  return quiz.questions.map(q => {
    const shown = finished.filter(a => (a.question_ids || []).includes(q.id));
    let correct = 0, wrong = 0, skipped = 0, time = 0, timed = 0;
    const picks = {};
    shown.forEach(a => {
      const selected = Q.cleanAnswer(q, a.answers?.[q.id]);
      if (!selected.length) skipped++;
      else {
        if (Q.isCorrect(q, selected)) correct++; else wrong++;
        selected.forEach(id => { picks[id] = (picks[id] || 0) + 1; });
      }
      const t = Number(a.question_times?.[q.id]);
      if (Number.isFinite(t)) { time += t; timed++; }
    });
    // "Check the key": most of the strongest students chose something else.
    const top = shown.slice().sort((x, y) => Number(y.percent) - Number(x.percent)).slice(0, Math.max(1, Math.round(shown.length * 0.27)));
    const tally = {};
    top.forEach(a => {
      const selected = Q.cleanAnswer(q, a.answers?.[q.id]);
      if (selected.length) { const key = selected.slice().sort().join(','); tally[key] = (tally[key] || 0) + 1; }
    });
    const [modal, count] = Object.entries(tally).sort((x, y) => y[1] - x[1])[0] || [];
    return {
      id: q.id, shown: shown.length, correct, wrong, skipped, picks,
      avg_time: timed ? Math.round((time / timed) * 10) / 10 : null,
      check_key: !q.voided && shown.length >= 8 && !!modal && count > top.length / 2 && modal !== [...q.correct].sort().join(','),
    };
  });
}

async function resultsFor(quiz, { phones = false, detail = false } = {}) {
  const now = Date.now();
  let attempts = await sbAll('student', `quiz_attempts?quiz_id=eq.${quiz.id}&select=*&order=id.asc`);
  attempts = await finalizeStale(quiz, attempts, now);
  const columns = phones ? `${STUDENT_COLUMNS},photo,phone_number,father_phone,mother_phone,fathers_name,mothers_name` : `${STUDENT_COLUMNS},photo`;
  const [roster, views] = await Promise.all([
    audienceStudents(quiz.audience, columns),
    sbAll('student', `quiz_views?quiz_id=eq.${quiz.id}&select=*&order=student_id.asc`),
  ]);
  return { now, attempts, students: studentRows(quiz, roster, attempts, views, now, detail) };
}

// ── Question bank actions ───────────────────────────────────────────────────

const bankScope = (payload, user) =>
  payload.scope === 'shared' ? 'shared' : payload.scope === 'all' && user.bankAll ? 'all'
    : payload.scope === 'review' && user.reviews.question.size ? 'review' : 'mine';

// Question reviewers: every question of their classes, whoever wrote it.
const reviewsClass = (user, label) => covers(user.reviews.question, label);
async function reviewedFilter(user) {
  const rows = await sbAll('teacher_staff', 'qbank_questions?select=class_name&order=id.asc');
  const labels = [...new Set(rows.map(r => r.class_name))].filter(c => reviewsClass(user, c));
  return labels.length ? `class_name=in.${inList(labels)}` : 'id=eq.0';
}
const bankRights = (row, user) => {
  const mine = row.created_by === user.id;
  const theirs = reviewsClass(user, row.class_name);
  return { mine, may_edit: mine || theirs, may_archive: mine || user.isAdmin || theirs, shared_with: mine ? row.shared_with : undefined };
};

const tallyTags = rows => {
  const map = new Map();
  rows.forEach(r => {
    const key = TAG_LEVELS.map(k => r[k]).join('\u0001');
    if (!map.has(key)) map.set(key, { ...pick(r, TAG_LEVELS), count: 0 });
    map.get(key).count++;
  });
  return [...map.values()];
};

const actions = {
  async get_bank_options(payload, user) {
    const scope = bankScope(payload, user);
    let path = `qbank_questions?archived=eq.false&select=id,${TAG_LEVELS.join(',')}`;
    if (scope === 'mine') path += `&created_by=eq.${enc(user.id)}`;
    if (scope === 'shared') {
      const mineIds = await sharedToMe(user);
      path += mineIds.length ? `&or=(is_shared.eq.true,id.in.(${mineIds.join(',')}))&created_by=neq.${enc(user.id)}` : `&is_shared=eq.true&created_by=neq.${enc(user.id)}`;
    }
    if (scope === 'review') path += `&${await reviewedFilter(user)}`;
    let rows = await sbAll('teacher_staff', `${path}&order=id.asc`);
    if (scope === 'shared') {
      const locks = await currentLocks();
      rows = rows.filter(r => !locks.has(r.id));
    }
    const out = { scope, tags: tallyTags(rows), can_see_all: user.bankAll, can_review: user.reviews.question.size > 0 };
    if (payload.suggest) {
      const [bank, plans, students, curricula] = await Promise.all([
        sbAll('teacher_staff', `qbank_questions?archived=eq.false&select=version,${TAG_LEVELS.join(',')}&order=id.asc`),
        sbAll('teacher_staff', `lesson_plans?or=(created_by.eq.${enc(user.id)},is_shared.eq.true)&select=version,${TAG_LEVELS.join(',')}&order=id.asc`),
        sbAll('student', 'students_data?select=class&order=id.asc'),
        sbAll('teacher_staff', 'lesson_curricula?select=class_name,version,subject,chapter&order=id.asc'),
      ]);
      // what an import is checked against: the chapters and topics already known
      out.syllabus = [...new Map([...curricula, ...plans, ...bank].map(r => {
        const row = pick(r, ['class_name', 'version', 'subject', 'chapter', 'topic']);
        return [JSON.stringify(row), row];
      })).values()];
      const classes = [...new Set(students.map(s => String(s.class ?? '').trim()).filter(Boolean))]
        .sort((a, b) => classRank(a) - classRank(b) || a.localeCompare(b));
      out.suggest = tallyTags([...bank, ...plans]);
      out.classes = classes;
    }
    return out;
  },

  async list_bank_questions(payload, user) {
    const scope = bankScope(payload, user);
    const size = Math.min(100, Math.max(10, Number(payload.page_size) || 30));
    const page = Math.max(0, Number(payload.page) || 0);
    const filters = payload.filters || {};
    const params = [];
    TAG_LEVELS.forEach(k => { if (filters[k]) params.push(`${k}=eq.${enc(filters[k])}`); });
    if (payload.type === 'single' || payload.type === 'multi') params.push(`type=eq.${payload.type}`);
    const wantVersion = Q.versionOf(payload.version);
    if (wantVersion) params.push(`version=eq.${enc(wantVersion)}`);
    if (!(scope === 'mine' && payload.include_archived)) params.push('archived=eq.false');
    if (scope === 'mine') params.push(`created_by=eq.${enc(user.id)}`);
    if (scope === 'shared') params.push(`created_by=neq.${enc(user.id)}`);
    if (scope === 'review') params.push(await reviewedFilter(user));
    const term = String(payload.search || '').trim().slice(0, 100);
    if (term) {
      const value = enc(`"*${term.replace(/["\\]/g, '\\$&')}*"`);
      params.push(`or=(text.ilike.${value},chapter.ilike.${value},topic.ilike.${value})`);
    }
    const locks = await currentLocks();
    if (scope === 'shared' && locks.size) params.push(`id=not.in.(${[...locks.keys()].join(',')})`);

    const pull = extra => sbAll('teacher_staff',
      `qbank_questions?${[...params, ...extra].join('&')}&select=id,updated_at${payload.has_picture ? ',image,options' : ''}&order=updated_at.desc,id.desc`);
    let light;
    if (scope === 'shared') {
      // shared with everyone, plus the ones shared with me by name
      const mineIds = await sharedToMe(user);
      const [open, named] = await Promise.all([pull(['is_shared=eq.true']), mineIds.length ? pull([`id=in.(${mineIds.join(',')})`]) : []]);
      const seen = new Set(open.map(r => r.id));
      light = [...open, ...named.filter(r => !seen.has(r.id))]
        .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)) || b.id - a.id);
    } else light = await pull([]);
    const twins = await twinMaps();
    const matching = (payload.has_picture ? light.filter(r => r.image || (r.options || []).some(o => o.image)) : light).map(r => r.id);
    // The quiz picker shows a question and its translation once (the older one).
    const here = new Set(matching);
    const onePer = payload.one_per_pair || payload.pair_view;
    const ids = !onePer ? matching : matching.filter(id => !(twins.of.has(id) && here.has(twins.of.get(id)) && twins.of.get(id) < id));
    const pageIds = ids.slice(page * size, (page + 1) * size);
    const rows = pageIds.length ? await attachShares(await sb('teacher_staff', `qbank_questions?id=in.(${pageIds.join(',')})&select=*`)) : [];
    const byId = new Map(rows.map(r => [r.id, r]));
    // The bank list shows each pair as one card, with the twin's own wording along.
    const twinRows = new Map();
    if (payload.pair_view) {
      const want = [...new Set(pageIds.map(id => twins.of.get(id)).filter(id => id && !byId.has(id)))];
      (want.length ? await attachShares(await sb('teacher_staff', `qbank_questions?id=in.(${want.join(',')})&select=*`)) : []).forEach(r => twinRows.set(r.id, r));
    }
    const twinOf = r => {
      const t = byId.get(twins.of.get(r.id)) || twinRows.get(twins.of.get(r.id));
      if (!payload.pair_view || !t) return undefined;
      const v = Q.bankVisibility(t, user.id, locks);
      return v === 'own' || v === 'shared' || user.bankAll || reviewsClass(user, t.class_name) ? { ...t, ...bankRights(t, user) } : undefined;
    };
    return {
      total: ids.length,
      all_ids: ids,
      page,
      page_size: size,
      questions: pageIds.map(id => byId.get(id)).filter(Boolean).map(r => ({
        ...r,
        ...bankRights(r, user),
        twin: twinOf(r),
        twin_id: twins.of.get(r.id) || null,
        locked: locks.has(r.id),
        locked_until: locks.has(r.id) && locks.get(r.id) !== null ? new Date(locks.get(r.id)).toISOString() : null,
      })),
    };
  },

  // Full rows for editing, previewing and exporting, with the sharing rule applied.
  async get_bank_questions(payload, user) {
    const ids = cleanIds(payload.ids);
    if (!ids.length) return { questions: [] };
    const [rows, locks] = await Promise.all([
      sb('teacher_staff', `qbank_questions?id=in.(${ids.join(',')})&select=*`).then(attachShares),
      currentLocks(),
    ]);
    const byId = new Map(rows.map(r => [r.id, r]));
    const questions = ids.map(id => byId.get(id)).filter(Boolean).filter(r => {
      const v = Q.bankVisibility(r, user.id, locks);
      return v === 'own' || v === 'shared' || user.bankAll || reviewsClass(user, r.class_name);
    }).map(r => ({ ...r, ...bankRights(r, user) }));
    // A quiz takes a question together with its translation, when this person may use it.
    if (payload.with_twins && questions.length) {
      const twins = await twinMaps();
      const wanted = [...new Set(questions.map(q => twins.of.get(q.id)).filter(Boolean))];
      const have = new Map(questions.map(q => [q.id, q]));
      const more = wanted.filter(id => !have.has(id));
      const rows2 = more.length ? await attachShares(await sb('teacher_staff', `qbank_questions?id=in.(${more.join(',')})&select=*`)) : [];
      rows2.forEach(r => have.set(r.id, r));
      questions.forEach(q => {
        const twin = have.get(twins.of.get(q.id));
        const v = twin ? Q.bankVisibility(twin, user.id, locks) : 'hidden';
        if (twin && !twin.archived && (v === 'own' || v === 'shared' || user.bankAll || reviewsClass(user, twin.class_name))) {
          const alt = altFor(q, twin);
          if (alt) q.alt = { ...alt, chapter: twin.chapter, topic: twin.topic };
        }
      });
    }
    return { questions, unavailable: ids.length - questions.length };
  },

  // Everything the duplicate finder compares. The matching runs in the browser
  // (public/js/qz-dupes.js).
  async scan_bank_duplicates(payload, user) {
    const scope = bankScope(payload, user);
    let path = 'qbank_questions?archived=eq.false&select=id,class_name,subject,chapter,topic,type,text,image,media,options,correct,marks,is_shared,created_by,created_by_name,used_count,created_at';
    // "shared" here means my own and everyone's shared ones together
    if (scope === 'mine') path += `&created_by=eq.${enc(user.id)}`;
    if (scope === 'shared') {
      const mineIds = await sharedToMe(user);
      path += `&or=(created_by.eq.${enc(user.id)},is_shared.eq.true${mineIds.length ? `,id.in.(${mineIds.join(',')})` : ''})`;
    }
    if (scope === 'review') path += `&${await reviewedFilter(user)}`;
    const [rows, locks] = await Promise.all([sbAll('teacher_staff', `${path}&order=id.asc`).then(attachShares), currentLocks()]);
    const visible = scope === 'shared' ? rows.filter(r => ['own', 'shared'].includes(Q.bankVisibility(r, user.id, locks))) : rows;
    return { questions: visible.map(({ created_by, ...r }) => ({ ...r, ...bankRights({ ...r, created_by }, user) })) };
  },

  async save_bank_questions(payload, user) {
    const list = Array.isArray(payload.questions) ? payload.questions : [];
    if (!list.length) throw new HttpError('Nothing to save.');
    if (list.length > 500) throw new HttpError('Save at most 500 questions at a time.');
    const cleaned = list.map(cleanQuestion);
    cleaned.forEach((q, i) => {
      const problem = missingTags(q) ? 'Pick a class, subject, chapter and topic.' : Q.validateQuestion(q);
      if (problem) throw new HttpError(`Question ${i + 1}: ${problem}`);
    });
    const editIds = cleanIds(list.map(q => q.id));
    const existing = editIds.length ? await sb('teacher_staff', `qbank_questions?id=in.(${editIds.join(',')})&select=id,created_by,is_shared,class_name`) : [];
    // Your own, or one of a class you review (which then stays in those classes).
    const refused = list.some((q, i) => {
      if (!Number(q.id)) return false;
      const row = existing.find(r => r.id === Number(q.id));
      return !row || (row.created_by !== user.id && !(reviewsClass(user, row.class_name) && reviewsClass(user, cleaned[i].class_name)));
    });
    if (refused) throw new HttpError('You can only edit your own questions, or those of a class you review. Copy it to your bank first.', 403);
    const known = await knownTags(), book = await chapterNames();
    cleaned.forEach(q => { q.chapter = book.name(q.class_name, q.subject, q.version, q.chapter); });
    const saved = new Array(list.length);
    const inserts = [], insertAt = [];
    for (let i = 0; i < list.length; i++) {
      const q = { ...cleaned[i], ...canonicalTags(cleaned[i], known) };
      const id = Number(list[i].id) || null;
      if (id) {
        const row = existing.find(r => r.id === id);
        // sharing stays the owner's choice
        const shared = row.created_by !== user.id || list[i].is_shared === undefined ? row.is_shared : !!list[i].is_shared;
        [saved[i]] = await sb('teacher_staff', `qbank_questions?id=eq.${id}`, {
          method: 'PATCH', body: { ...pick(q, BANK_FIELDS), is_shared: shared, updated_at: nowIso() },
        });
      } else {
        inserts.push({ ...pick(q, BANK_FIELDS), is_shared: !!list[i].is_shared, created_by: user.id, created_by_name: user.name, forked_from_id: null });
        insertAt.push(i);
      }
    }
    if (inserts.length) {
      const rows = await sb('teacher_staff', 'qbank_questions', { method: 'POST', body: inserts });
      rows.forEach((row, k) => { saved[insertAt[k]] = row; });
    }
    const twin = await settleTwins(saved, list, user);
    return { questions: saved, twin };
  },

  // Who may use my questions: "public" (all teachers), "private" (only me) or
  // "teachers" (only the named ones). A pair is always shared as one.
  async set_bank_sharing(payload, user) {
    const ids = await withTwinIds(cleanIds(payload.ids));
    if (!ids.length) throw new HttpError('Select some questions first.');
    const audience = payload.audience || (payload.shared ? 'public' : 'private');
    if (!['public', 'private', 'teachers'].includes(audience)) throw new HttpError('Choose who may use these questions.');
    let teachers = [];
    if (audience === 'teachers') {
      const want = [...new Set((Array.isArray(payload.teachers) ? payload.teachers : []).map(String))].filter(t => t && t !== String(user.id)).slice(0, 300);
      if (!want.length) throw new HttpError('Choose at least one teacher.');
      const known = await sbAll('teacher_staff', 'app_users?select=user_id&order=user_id.asc');
      const ok = new Set(known.map(r => String(r.user_id)));
      teachers = want.filter(t => ok.has(t));
      if (!teachers.length) throw new HttpError('Those teachers could not be found.');
    }
    const rows = await sb('teacher_staff', `qbank_questions?id=in.(${ids.join(',')})&created_by=eq.${enc(user.id)}`, {
      method: 'PATCH', body: { is_shared: audience === 'public', updated_at: nowIso() },
    });
    const mine = rows.map(r => r.id);
    if (mine.length) {
      await sb('public', `qbank_shares?question_id=in.(${mine.join(',')})`, { method: 'DELETE' });
      if (audience === 'teachers') {
        await sb('public', 'qbank_shares', { method: 'POST', body: mine.flatMap(id => teachers.map(t => ({ question_id: id, teacher_id: t, shared_by: String(user.id) }))) });
      }
    }
    return { updated: rows.length, skipped: ids.length - rows.length, audience, teachers: teachers.length };
  },

  // The other teachers a question can be shared with, for the picker.
  async list_share_targets(payload, user) {
    const [accounts, profiles] = await Promise.all([
      sbAll('teacher_staff', 'app_users?select=user_id,role,email&order=user_id.asc'),
      sbAll('teacher_staff', 'users_profile?select=teacher_id,full_name&order=teacher_id.asc'),
    ]);
    const names = new Map(profiles.map(p => [String(p.teacher_id), p.full_name]));
    const teachers = accounts
      .filter(a => String(a.user_id) !== String(user.id) && String(a.role || '').trim())
      .map(a => ({ id: String(a.user_id), name: names.get(String(a.user_id)) || a.email || String(a.user_id) }))
      .sort((x, y) => String(x.name).localeCompare(String(y.name)));
    return { teachers };
  },

  // Who my chosen questions are shared with now (to fill in the sharing window).
  async get_bank_shares(payload, user) {
    const ids = cleanIds(payload.ids);
    if (!ids.length) return { questions: [] };
    const rows = await sb('teacher_staff', `qbank_questions?id=in.(${ids.join(',')})&created_by=eq.${enc(user.id)}&select=id,is_shared`);
    const by = await shareMaps();
    return { questions: rows.map(r => ({ id: r.id, is_shared: !!r.is_shared, teachers: by.get(r.id) || [] })) };
  },

  async retag_bank_questions(payload, user) {
    const ids = cleanIds(payload.ids);
    if (!ids.length) throw new HttpError('Select some questions first.');
    const known = await knownTags();
    const patch = {};
    TAG_LEVELS.forEach(level => {
      const value = cleanLabel(payload.tags?.[level]);
      if (!value) return;
      patch[level] = cleanLabel(known.find(r => labelKey(r[level]) === labelKey(value))?.[level] || value);
    });
    if (!Object.keys(patch).length) throw new HttpError('Choose a new chapter or topic.');
    const rows = await sb('teacher_staff', `qbank_questions?id=in.(${ids.join(',')})&created_by=eq.${enc(user.id)}`, {
      method: 'PATCH', body: { ...patch, updated_at: nowIso() },
    });
    return { updated: rows.length, skipped: ids.length - rows.length };
  },

  async copy_to_my_bank(payload, user) {
    const ids = await withTwinIds(cleanIds(payload.ids));
    const [rows, locks] = await Promise.all([
      ids.length ? sb('teacher_staff', `qbank_questions?id=in.(${ids.join(',')})&select=*`).then(attachShares) : [],
      currentLocks(),
    ]);
    const copies = rows.filter(r => Q.bankVisibility(r, user.id, locks) === 'shared').map(r => ({
      ...pick(r, BANK_FIELDS), is_shared: false, created_by: user.id, created_by_name: user.name, forked_from_id: r.id,
    }));
    if (!copies.length) throw new HttpError('None of the selected questions can be copied.');
    const made = await sb('teacher_staff', 'qbank_questions', { method: 'POST', body: copies });
    // a copied pair stays a pair
    const twins = await twinMaps();
    const copyOf = new Map(made.map(m => [m.forked_from_id, m]));
    const again = [];
    twins.rows.forEach(t => { const en = copyOf.get(t.en_id), bn = copyOf.get(t.bn_id); if (en && bn) again.push({ en_id: en.id, bn_id: bn.id, linked_by: user.id }); });
    if (again.length) await sb('public', 'qbank_twins', { method: 'POST', body: again });
    return { copied: copies.length, skipped: ids.length - copies.length };
  },

  // ── Bangla / English twins ────────────────────────────────────────────────
  // Who can link two questions: the owner of both, a class reviewer, or an admin.
  // The screen shows the linked pairs and the unlinked ones with likely matches.
  async twin_overview(payload, user) {
    const all = payload.scope === 'all' && user.bankAll;
    const rows = await sbAll('teacher_staff',
      `qbank_questions?archived=eq.false&version=not.is.null${all ? '' : `&created_by=eq.${enc(user.id)}`}&select=id,class_name,subject,chapter,topic,version,type,text,image,options,correct,created_by&order=id.asc`);
    const twins = await twinMaps();
    const brief = r => ({
      id: r.id, class_name: r.class_name, subject: r.subject, chapter: r.chapter, topic: r.topic, version: r.version, text: r.text, picture: !!(r.image || (r.options || []).some(o => o.image)),
      options: (r.options || []).map(o => o.text || (o.image ? '🖼' : '')), correct: (r.options || []).map((o, i) => ((r.correct || []).includes(o.id) ? i : -1)).filter(i => i >= 0),
    });
    const byId = new Map(rows.map(r => [r.id, r]));
    const linked = twins.rows.filter(t => byId.has(t.en_id) && byId.has(t.bn_id));
    const free = rows.filter(r => !twins.of.has(r.id));
    const suggested = Q.suggestTwins(free).filter(p => !Q.twinProblem(byId.get(p.en_id), byId.get(p.bn_id)));
    return {
      linked: linked.slice(0, 400).map(t => ({ en: brief(byId.get(t.en_id)), bn: brief(byId.get(t.bn_id)) })),
      linked_count: linked.length,
      suggestions: suggested.slice(0, 400).map(p => ({ en: brief(byId.get(p.en_id)), bn: brief(byId.get(p.bn_id)) })),
      suggestion_count: suggested.length,
      unlinked: { en: free.filter(r => Q.versionOf(r.version) === 'English Version').map(brief).slice(0, 600), bn: free.filter(r => Q.versionOf(r.version) === 'Bangla Version').map(brief).slice(0, 600) },
    };
  },

  async link_twins(payload, user) {
    const pairs = (Array.isArray(payload.pairs) ? payload.pairs : []).slice(0, 500)
      .map(p => [Number(p?.en_id), Number(p?.bn_id)]).filter(([a, b]) => Number.isInteger(a) && Number.isInteger(b) && a > 0 && b > 0);
    if (!pairs.length) throw new HttpError('Choose an English question and its Bangla twin.');
    const ids = [...new Set(pairs.flat())];
    const rows = await sb('teacher_staff', `qbank_questions?id=in.(${ids.join(',')})&select=id,class_name,subject,version,type,options,correct,created_by,archived`);
    const byId = new Map(rows.map(r => [r.id, r]));
    const twins = await twinMaps();
    const use = new Set();
    const toLink = [];
    const skipped = [];
    for (const [en, bn] of pairs) {
      const a = byId.get(en), b = byId.get(bn);
      let why = !a || !b || a.archived || b.archived ? 'Not found.'
        : Q.versionOf(a.version) !== 'English Version' || Q.versionOf(b.version) !== 'Bangla Version' ? 'Pick one English and one Bangla question.'
        : !(user.bankAll || (a.created_by === user.id && b.created_by === user.id) || (reviewsClass(user, a.class_name) && reviewsClass(user, b.class_name))) ? 'You can only link your own questions.'
        : twins.of.has(en) || twins.of.has(bn) || use.has(en) || use.has(bn) ? 'One of them already has a twin.'
        : Q.twinProblem(a, b);
      if (why) { skipped.push({ en_id: en, bn_id: bn, why }); continue; }
      use.add(en); use.add(bn); toLink.push({ en_id: en, bn_id: bn, linked_by: user.id });
    }
    if (!toLink.length) throw new HttpError(skipped[0]?.why || 'Nothing to link.');
    await sb('public', 'qbank_twins', { method: 'POST', body: toLink.map(({ en_id, bn_id, linked_by }) => ({ en_id, bn_id, linked_by })) });
    return { linked: toLink.length, skipped };
  },

  async unlink_twins(payload, user) {
    const ids = cleanIds(payload.ids);
    if (!ids.length) throw new HttpError('Choose the questions to unlink.');
    const rows = await sb('teacher_staff', `qbank_questions?id=in.(${ids.join(',')})&select=id,created_by,class_name`);
    const allowed = rows.filter(r => user.bankAll || r.created_by === user.id || reviewsClass(user, r.class_name)).map(r => r.id);
    if (!allowed.length) throw new HttpError('You can only unlink your own questions.', 403);
    const list = allowed.join(',');
    const gone = await sb('public', `qbank_twins?or=(en_id.in.(${list}),bn_id.in.(${list}))`, { method: 'DELETE' });
    return { unlinked: gone.length };
  },

  async archive_bank_questions(payload, user) {
    const ids = await withTwinIds(cleanIds(payload.ids));
    if (!ids.length) throw new HttpError('Select some questions first.');
    let allowed = ids;
    if (!user.isAdmin) {
      const found = await sb('teacher_staff', `qbank_questions?id=in.(${ids.join(',')})&select=id,created_by,class_name`);
      allowed = found.filter(r => bankRights(r, user).may_archive).map(r => r.id);
    }
    const rows = allowed.length ? await sb('teacher_staff', `qbank_questions?id=in.(${allowed.join(',')})`, {
      method: 'PATCH', body: { archived: payload.archived !== false, updated_at: nowIso() },
    }) : [];
    return { updated: rows.length, skipped: ids.length - rows.length };
  },

  async upload_image(payload, user) {
    const match = String(payload.base64 || '').match(/^data:(image\/(jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
    if (!match) throw new HttpError('Only JPEG, PNG, WebP or GIF pictures can be used.');
    const buffer = Buffer.from(match[3], 'base64');
    if (buffer.length > 300 * 1024) throw new HttpError('That picture is still over 300 KB after shrinking. Try a smaller one.');
    const folder = String(user.id).replace(/[^a-zA-Z0-9_-]/g, '_');
    const key = `${folder}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${match[2] === 'jpeg' ? 'jpg' : match[2]}`;
    const res = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${key}`, {
      method: 'POST',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': match[1] },
      body: buffer,
    });
    if (!res.ok) {
      console.error('quiz-admin upload failed', res.status, await res.text());
      throw new HttpError('Could not upload the picture. Please try again.', 500);
    }
    return { url: `${imagePrefix()}${key}` };
  },

  // A picture link from an Excel import. The browser shrinks what comes back and
  // uploads it like any other picture.
  async fetch_image(payload) {
    const link = String(payload.link || '').trim().slice(0, 1000);
    if (cleanImage(link)) return { url: link }; // already one of ours (a re-imported export)
    try {
      const { buffer, mime } = await fetchPicture(link);
      return { base64: `data:${mime};base64,${buffer.toString('base64')}` };
    } catch (e) {
      if (e instanceof PictureError) throw new HttpError(e.message);
      throw e;
    }
  },

  // Videos are too big to pass through this route, so the browser sends the file
  // straight to storage with a one-off signed address.
  async create_media_upload(payload, user) {
    const mime = String(payload.mime || '');
    const size = Number(payload.size) || 0;
    if (!Q.MEDIA_MIME.includes(mime)) throw new HttpError('Use an MP4 or WebM video, or a GIF animation.');
    if (size <= 0 || size > Q.MEDIA_MAX_BYTES) {
      throw new HttpError('That file is over 25 MB. Upload it to YouTube (it can be Unlisted) and paste the link instead.');
    }
    const folder = String(user.id).replace(/[^a-zA-Z0-9_-]/g, '_');
    const key = `${folder}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${mime.split('/')[1]}`;
    const res = await fetch(`${SB_URL}/storage/v1/object/upload/sign/${MEDIA_BUCKET}/${key}`, {
      method: 'POST',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const signed = res.ok ? await res.json() : null;
    if (!signed?.url) {
      console.error('quiz-admin media sign failed', res.status);
      throw new HttpError('Could not start the upload. Please try again.', 500);
    }
    return { upload_url: `${SB_URL}/storage/v1${signed.url}`, url: `${SB_URL}/storage/v1/object/public/${MEDIA_BUCKET}/${key}` };
  },

  // ── Saved sets ────────────────────────────────────────────────────────────

  async list_sets(payload, user) {
    const sets = await sbAll('teacher_staff',
      `qbank_sets?created_by=eq.${enc(user.id)}&select=id,name,header,question_count,ready_count,created_at,updated_at&order=updated_at.desc,id.desc`);
    return { sets };
  },

  async get_set(payload, user) {
    const set = await loadSet(payload.id, user);
    const { questions, hidden } = await openSet(set, user);
    return { set: setSummary(set), questions, unavailable: hidden.length };
  },

  // Saving a set never publishes anything. Unfinished questions are welcome;
  // with `to_bank` every question must be complete and is written to the bank.
  async save_set(payload, user) {
    const input = payload.set || {};
    const name = cleanLabel(input.name);
    if (!name) throw new HttpError('Give the set a name.');
    const incoming = Array.isArray(input.items) ? input.items : [];
    if (incoming.length > 500) throw new HttpError('A set can hold at most 500 questions.');
    const existing = input.id ? await loadSet(input.id, user) : null;
    const bankById = await bankRowsFor(cleanIds(incoming.map(q => q.bank_id)));

    const items = incoming.map(raw => {
      const bankId = Number(raw?.bank_id) || null;
      const row = bankById.get(bankId);
      if (row && row.created_by !== user.id && !raw.edited) return { bank_id: row.id, ref: true };
      return { ...cleanQuestion(raw), bank_id: row ? row.id : null, edited: !!(row && raw.edited), is_shared: !!raw.is_shared };
    });

    if (payload.to_bank) {
      if (!items.length) throw new HttpError('Add some questions first.');
      items.forEach((q, i) => {
        if (q.ref) return;
        const problem = missingTags(q) ? 'Pick a class, subject, chapter and topic.' : Q.validateQuestion(q);
        if (problem) throw new HttpError(`Question ${i + 1}: ${problem}`);
      });
      const full = items.filter(q => !q.ref);
      await syncToBank(full, user, bankById, { shareOwn: true });
      full.forEach(q => { q.edited = false; });
    }

    // Questions that were hidden from the editor (their owner stopped sharing
    // them, or they are in a running exam) stay in the set where they were.
    if (existing) {
      const kept = new Set(items.map(q => q.bank_id).filter(Boolean));
      const { hidden } = await openSet(existing, user);
      hidden.forEach(({ at, item }) => { if (!kept.has(item.bank_id)) items.splice(Math.min(at, items.length), 0, item); });
    }

    const row = {
      name,
      header: cleanHeader(input.header),
      items,
      question_count: items.length,
      ready_count: items.filter(q => q.ref || (!missingTags(q) && !Q.validateQuestion(q))).length,
      updated_at: nowIso(),
    };
    const [saved] = existing
      ? await sb('teacher_staff', `qbank_sets?id=eq.${existing.id}`, { method: 'PATCH', body: row })
      : await sb('teacher_staff', 'qbank_sets', { method: 'POST', body: { ...row, created_by: user.id, created_by_name: user.name } });
    const { questions, hidden } = await openSet(saved, user);
    return { set: setSummary(saved), questions, unavailable: hidden.length };
  },

  async delete_set(payload, user) {
    const set = await loadSet(payload.id, user);
    await sb('teacher_staff', `qbank_sets?id=eq.${set.id}`, { method: 'DELETE' });
    return { deleted: true };
  },

  // Used by the Word export only if the browser cannot read a picture itself.
  async image_data(payload) {
    const url = cleanImage(payload.url);
    if (!url) throw new HttpError('Unknown picture.');
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new HttpError('Could not read the picture.', 404);
    return { base64: Buffer.from(await res.arrayBuffer()).toString('base64'), mime: res.headers.get('content-type') || 'image/jpeg' };
  },

  // ── Audience ──────────────────────────────────────────────────────────────

  async get_audience_options() {
    const rows = await sbAll('student', 'students_data?select=class,section,group,session&order=id.asc');
    const classes = new Map();
    rows.forEach(r => {
      const name = String(r.class ?? '').trim();
      if (!name) return;
      if (!classes.has(name)) classes.set(name, { name, sections: new Map(), groups: new Set(), sessions: new Map() });
      const c = classes.get(name);
      const section = String(r.section ?? '').trim();
      if (!c.sections.has(section)) c.sections.set(section, { count: 0, by_session: {} });
      const tally = c.sections.get(section);
      tally.count += 1;
      const group = String(r.group ?? '').trim();
      if (group && !['--', 'None'].includes(group)) c.groups.add(group);
      const session = String(r.session ?? '').trim();
      if (session) {
        c.sessions.set(session, (c.sessions.get(session) || 0) + 1);
        tally.by_session[session] = (tally.by_session[session] || 0) + 1;
      }
    });
    return {
      classes: [...classes.values()]
        .sort((a, b) => classRank(a.name) - classRank(b.name) || a.name.localeCompare(b.name))
        .map(c => ({
          name: c.name,
          sections: [...c.sections].map(([name, tally]) => ({ name, ...tally })).sort((a, b) => a.name.localeCompare(b.name)),
          groups: [...c.groups].sort(),
          sessions: [...c.sessions.keys()].sort(),
          session_counts: Object.fromEntries(c.sessions),
        })),
    };
  },

  async get_audience_students(payload) {
    return { students: await audienceStudents(cleanAudience(payload.audience)) };
  },

  // ── Quizzes ───────────────────────────────────────────────────────────────

  async list_quizzes(payload, user) {
    const everyone = user.seesAll && payload.scope === 'all';
    const reviewing = payload.scope === 'review' && user.reviews.quiz.size > 0;
    const rights = { can_see_all: user.seesAll, can_review: user.reviews.quiz.size > 0 };
    let path = 'quizzes?select=id,title,quiz_type,subject,chapter,topics,class_dates,audience,question_count,total_marks,draw_count,opens_at,closes_at,timer_mode,time_limit_min,max_attempts,score_policy,rank_by,theme,status,archived,results_released,result_visibility,created_by,created_by_name,published_at,updated_at';
    path += '&kind=eq.quiz';   // duels (Challenge) are played on hidden quizzes
    if (reviewing) path += `&status=neq.draft&created_by=neq.${enc(user.id)}`;
    else if (!everyone) path += `&created_by=eq.${enc(user.id)}`;
    if (!payload.show_archived) path += '&archived=eq.false';
    let quizzes = await sbAll('student', `${path}&order=updated_at.desc,id.desc`);
    const review = new Map();
    if (reviewing) {
      await inBatches(quizzes, 8, async q => { review.set(q.id, await quizReview(q, user)); });
      quizzes = quizzes.filter(q => review.get(q.id).see);
    }
    if (!quizzes.length) return { quizzes: [], ...rights };

    const ids = quizzes.map(q => q.id);
    const classes = [...new Set(quizzes.flatMap(q => (q.audience?.mode === 'students' ? [] : (q.audience?.sections || []).map(s => s.class))))];
    const [attempts, roster] = await Promise.all([
      sbAll('student', `quiz_attempts?quiz_id=in.(${ids.join(',')})&select=quiz_id,student_id,attempt_no,status,percent,points,score,total,time_taken_sec,submitted_at,deadline_at&order=id.asc`),
      classes.length ? sbAll('student', `students_data?class=in.${inList(classes)}&select=student_id,class,section,group,session&order=id.asc`) : [],
    ]);
    const byQuiz = new Map();
    attempts.forEach(a => {
      if (!byQuiz.has(a.quiz_id)) byQuiz.set(a.quiz_id, new Map());
      const students = byQuiz.get(a.quiz_id);
      if (!students.has(a.student_id)) students.set(a.student_id, []);
      students.get(a.student_id).push(a);
    });
    return {
      ...rights,
      quizzes: quizzes.map(q => {
        const students = [...(byQuiz.get(q.id)?.values() || [])];
        const counted = students.map(list => Q.countedResult(list, q.score_policy)).filter(Boolean);
        return {
          ...q,
          mine: q.created_by === user.id,
          may_change: q.created_by === user.id || user.isAdmin || !!review.get(q.id)?.change,
          state: Q.windowState(q),
          eligible: q.audience?.mode === 'students' ? (q.audience.student_ids || []).length : roster.filter(s => Q.isEligible(q, s)).length,
          attempted: students.length,
          finished: counted.length,
          avg_percent: counted.length ? Math.round((counted.reduce((s, r) => s + r.percent, 0) / counted.length) * 10) / 10 : null,
        };
      }),
    };
  },

  async get_quiz(payload, user) {
    const quiz = await loadQuiz(payload.id, user);
    const full = quiz.created_by === user.id || user.isAdmin;
    const reviewing = !full && (await quizReview(quiz, user)).change;
    return { quiz, has_attempts: await hasAttempts(quiz.id), can_edit: full || reviewing, reviewing };
  },

  async save_quiz(payload, user) {
    const input = payload.quiz || {};
    const existing = input.id ? await loadQuiz(input.id, user, { write: true, review: true }) : null;
    // A reviewer corrects a colleague's quiz: it stays the colleague's, and new or
    // changed questions go to the colleague's bank.
    const reviewing = !!existing && existing.created_by !== user.id && !user.isAdmin;
    const owner = reviewing ? { id: existing.created_by, name: existing.created_by_name } : user;
    const poolLocked = existing ? await hasAttempts(existing.id) : false;
    const title = cleanLabel(input.title);
    if (!title) throw new HttpError('Give the quiz a title.');
    const settings = cleanSettings(input);
    const audience = cleanAudience(input.audience);

    const incoming = Array.isArray(input.questions) ? input.questions : [];
    if (incoming.length > 500) throw new HttpError('A quiz can hold at most 500 questions.');
    const used = new Set();
    const snapshot = incoming.map(raw => {
      let id = String(raw.id || '');
      if (!/^q_[a-z0-9]{4,16}$/i.test(id) || used.has(id)) id = Q.newId('q');
      used.add(id);
      const clean = cleanQuestion(raw);
      const alt = cleanAlt(raw.alt, clean);
      return { id, bank_id: Number(raw.bank_id) || null, ...clean, ...(alt ? { alt } : {}), voided: !!raw.voided, edited: !!raw.edited, is_shared: !!raw.is_shared };
    });

    const previous = new Map((existing?.questions || []).map(q => [q.id, q]));
    if (poolLocked) {
      const optionKey = q => q.options.map(o => o.id).sort().join();
      const unchanged = snapshot.length === previous.size && snapshot.every(q => {
        const p = previous.get(q.id);
        return p && p.type === q.type && optionKey(p) === optionKey(q);
      });
      if (!unchanged) {
        throw new HttpError('Students have already started this quiz, so questions and options cannot be added, removed or retyped. You can still edit wording, pictures, answers and marks, or void a question.');
      }
      settings.draw_count = existing.draw_count;
      settings.timer_mode = existing.timer_mode;
      settings.feedback_mode = existing.feedback_mode;
    }

    // Check everything that could reject the quiz before touching the bank.
    const draft = { ...settings, audience, questions: snapshot };
    const publishing = !!payload.publish;
    const live = existing && existing.status === 'published';
    if (reviewing) {
      if (publishing && !live) throw new HttpError('Only its teacher can publish this quiz.', 403);
      if (!(await quizReview({ status: existing.status, audience }, user)).change) {
        throw new HttpError('Keep the quiz for classes you review.', 403);
      }
    }
    if (publishing || live) {
      const problem = publishProblem(draft, { poolLocked, publishingNow: publishing && !live });
      if (problem) throw new HttpError(problem);
      if (publishing && !(await audienceStudents(audience, 'student_id,class,section,group,session')).length) {
        throw new HttpError('No students match the chosen class and section.');
      }
    }

    // New and edited questions go to the teacher's bank. Editing someone
    // else's question makes the editor's own copy.
    const bankIds = cleanIds(snapshot.map(q => q.bank_id));
    const bankRows = bankIds.length ? await attachShares(await sb('teacher_staff', `qbank_questions?id=in.(${bankIds.join(',')})&select=*`)) : [];
    const bankById = new Map(bankRows.map(r => [r.id, r]));
    const previousBank = new Set((existing?.bank_ids || []).map(Number));
    const locks = await currentLocks();
    snapshot.forEach(q => {
      const row = bankById.get(q.bank_id);
      if (!row || previousBank.has(row.id)) return;
      const available = [owner.id, user.id].some(id => ['own', 'shared'].includes(Q.bankVisibility(row, id, locks)));
      if (!available) {
        throw new HttpError('One of the added questions is no longer available (its owner stopped sharing it, or it is in a running exam). Remove it and try again.');
      }
    });

    await syncToBank(snapshot, owner, bankById);

    const questions = snapshot.map(({ edited, is_shared, ...q }) => q);
    const row = {
      title,
      ...settings,
      audience,
      questions,
      bank_ids: cleanIds(questions.flatMap(q => [q.bank_id, q.alt?.bank_id])),
      ...Q.quizTotals(questions),
      ...Q.summariseTags(questions),
      updated_at: nowIso(),
    };
    if (publishing && !live) Object.assign(row, { status: 'published', published_at: existing?.published_at || nowIso(), closed_at: null });

    const [saved] = existing
      ? await sb('student', `quizzes?id=eq.${existing.id}`, { method: 'PATCH', body: row })
      : await sb('student', 'quizzes', { method: 'POST', body: { ...row, created_by: user.id, created_by_name: user.name } });

    if (saved.status === 'published') {
      // A quiz that was unscheduled and published again counts only new questions.
      await bumpUsage(existing?.published_at ? saved.bank_ids.filter(id => !previousBank.has(id)) : saved.bank_ids);
    }

    let rescored = 0;
    const answerKey = z => JSON.stringify([Number(z.negative_mark),
      z.questions.map(q => [q.id, [...q.correct].sort(), Number(q.marks), !!q.voided]).sort((a, b) => a[0].localeCompare(b[0]))]);
    if (poolLocked && answerKey(existing) !== answerKey(saved)) {
      const done = await sbAll('student', `quiz_attempts?quiz_id=eq.${saved.id}&status=in.(submitted,auto_submitted)&select=*&order=id.asc`);
      await inBatches(done, 10, a => sb('student', `quiz_attempts?id=eq.${a.id}`, { method: 'PATCH', body: Q.rescoreAttempt(saved, a) }));
      rescored = done.length;
    }
    return { quiz: saved, rescored, has_attempts: poolLocked };
  },

  async set_quiz_status(payload, user) {
    const quiz = await loadQuiz(payload.id, user, { write: true, review: ['close', 'unschedule'].includes(payload.op) });
    let patch;
    if (payload.op === 'publish') {
      const problem = publishProblem(quiz, { publishingNow: true, poolLocked: await hasAttempts(quiz.id) });
      if (problem) throw new HttpError(problem);
      patch = { status: 'published', published_at: quiz.published_at || nowIso(), closed_at: null };
    } else if (payload.op === 'close') {
      patch = { status: 'closed', closed_at: nowIso() };
    } else if (payload.op === 'start_now' || payload.op === 'unschedule') {
      // Only while it is still waiting for its start time.
      if (Q.windowState(quiz) !== 'scheduled') throw new HttpError('This quiz is not waiting to start.');
      patch = payload.op === 'start_now' ? { opens_at: nowIso() } : { status: 'draft' };
    } else if (payload.op === 'reopen') {
      const closes = Q.toMs(payload.closes_at);
      if (closes !== null && closes <= Date.now()) throw new HttpError('Choose a closing time in the future.');
      patch = { status: 'published', closes_at: closes === null ? null : new Date(closes).toISOString(), closed_at: null };
    } else {
      throw new HttpError('Unknown status change.');
    }
    const [saved] = await sb('student', `quizzes?id=eq.${quiz.id}`, { method: 'PATCH', body: { ...patch, updated_at: nowIso() } });
    if (payload.op === 'publish' && quiz.status === 'draft' && !quiz.published_at) await bumpUsage(saved.bank_ids || []);
    if (payload.op === 'close') {
      await finalizeStale(saved, await sb('student', `quiz_attempts?quiz_id=eq.${quiz.id}&status=eq.in_progress&select=*`));
    }
    return { quiz: saved };
  },

  async release_results(payload, user) {
    const quiz = await loadQuiz(payload.id, user, { write: true });
    const [saved] = await sb('student', `quizzes?id=eq.${quiz.id}`, {
      method: 'PATCH', body: { results_released: payload.released !== false, updated_at: nowIso() },
    });
    return { quiz: saved };
  },

  async grant_extra_attempt(payload, user) {
    const quiz = await loadQuiz(payload.id, user, { write: true });
    const studentId = String(payload.student_id || '');
    if (!studentId) throw new HttpError('Choose a student.');
    const extra = { ...(quiz.extra_attempts || {}) };
    extra[studentId] = (Number(extra[studentId]) || 0) + 1;
    await sb('student', `quizzes?id=eq.${quiz.id}`, { method: 'PATCH', body: { extra_attempts: extra, updated_at: nowIso() } });
    return { extra: extra[studentId] };
  },

  async duplicate_quiz(payload, user) {
    const source = await loadQuiz(payload.id, user);
    const { id, created_at, updated_at, published_at, closed_at, ...rest } = source;
    const [copy] = await sb('student', 'quizzes', {
      method: 'POST',
      body: {
        ...rest, title: `${source.title} (copy)`.slice(0, 200), status: 'draft', archived: false,
        opens_at: null, closes_at: null, extra_attempts: {}, results_released: false,
        created_by: user.id, created_by_name: user.name,
      },
    });
    return { quiz: copy };
  },

  async archive_quiz(payload, user) {
    const quiz = await loadQuiz(payload.id, user, { write: true, review: true });
    await sb('student', `quizzes?id=eq.${quiz.id}`, { method: 'PATCH', body: { archived: payload.archived !== false, updated_at: nowIso() } });
    return {};
  },

  async delete_quiz(payload, user) {
    const quiz = await loadQuiz(payload.id, user, { write: true, review: true });
    if (await hasAttempts(quiz.id)) throw new HttpError('Students have taken this quiz, so it cannot be deleted. Archive it instead.');
    await sb('student', `quizzes?id=eq.${quiz.id}`, { method: 'DELETE' });
    return {};
  },

  // ── Results ───────────────────────────────────────────────────────────────

  // lite = the live monitor's poll: no questions, analysis or phone numbers.
  // detail = every attempt's answers and times, for the Excel export.
  async get_quiz_results(payload, user) {
    const quiz = await loadQuiz(payload.id, user);
    const phones = !payload.lite && (quiz.created_by === user.id || user.seesAll);   // not for class reviewers
    const { now, attempts, students } = await resultsFor(quiz, { phones, detail: !!payload.detail && !payload.lite });
    const meta = { ...quiz };
    delete meta.questions;
    return {
      server_now: new Date(now).toISOString(),
      quiz: { ...(payload.lite ? meta : quiz), state: Q.windowState(quiz, now) },
      can_edit: quiz.created_by === user.id || user.isAdmin,
      can_close: quiz.created_by === user.id || user.isAdmin || (await quizReview(quiz, user)).change,
      students,
      analysis: payload.lite ? undefined : questionAnalysis(quiz, attempts),
    };
  },

  async get_attempt_detail(payload, user) {
    const attemptId = Number(payload.attempt_id);
    if (!Number.isInteger(attemptId)) throw new HttpError('Attempt not found.', 404);
    const [attempt] = await sb('student', `quiz_attempts?id=eq.${attemptId}&select=*`);
    if (!attempt) throw new HttpError('Attempt not found.', 404);
    const quiz = await loadQuiz(attempt.quiz_id, user);
    const byId = new Map(quiz.questions.map(q => [q.id, q]));
    const grade = Q.gradeAttempt(quiz, attempt);
    const points = Q.scorePoints(quiz, attempt);
    return {
      attempt,
      questions: (attempt.question_ids || []).map(id => {
        const q = byId.get(id);
        if (!q) return null;
        const order = attempt.option_orders?.[id] || q.options.map(o => o.id);
        return {
          ...q,
          options: order.map(oid => q.options.find(o => o.id === oid)).filter(Boolean),
          selected: Q.cleanAnswer(q, attempt.answers?.[id]),
          verdict: grade.per[id],
          points: points.per[id] || 0,
          time: attempt.question_times?.[id] ?? null,
          lifeline: !!attempt.lifelines_used?.[id],
        };
      }).filter(Boolean),
    };
  },

  async get_combined_results(payload, user) {
    const ids = cleanIds(payload.quiz_ids);
    if (!ids.length) throw new HttpError('Select at least one quiz.');
    if (ids.length > 30) throw new HttpError('Combine at most 30 quizzes at a time.');
    const quizzes = [];
    for (const id of ids) {
      const quiz = await loadQuiz(id, user);
      const { students } = await resultsFor(quiz);
      quizzes.push({
        ...pick(quiz, ['id', 'title', 'quiz_type', 'subject', 'chapter', 'topics', 'class_dates', 'opens_at', 'closes_at', 'published_at', 'total_marks', 'score_policy', 'rank_by']),
        students: students.map(s => pick(s, ['student_id', 'student_name', 'class', 'section', 'roll', 'group', 'state', 'counted', 'rank', 'attempts_used', 'total_time_sec'])),
      });
    }
    return { quizzes };
  },
};

async function _POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ result: 'error', message: 'Bad request.' }, { status: 400 }); }
  const { action, payload = {}, user_id } = body || {};
  if (!Object.prototype.hasOwnProperty.call(actions, action)) {
    return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 400 });
  }
  try {
    const user = await loadUser(user_id);
    if (user.readOnly && !READ_ACTIONS.has(action)) throw new HttpError(READ_ONLY_MESSAGE, 403);
    return NextResponse.json({ result: 'success', ...(await actions[action](payload, user)) });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ result: 'error', message: e.message }, { status: e.status });
    console.error('quiz-admin', action, e);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}

export const POST = guarded(_POST);
