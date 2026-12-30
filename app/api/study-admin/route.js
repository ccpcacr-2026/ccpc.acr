import { guarded } from '../../../lib/staff-session.mjs';
import { NextResponse } from 'next/server';
import * as Q from '../../../lib/quiz-core.mjs';
import { reviewScope, covers } from '../../../lib/review-scope.mjs';
import { covers as coordinates } from '../../../lib/coordinator.mjs';
import { isOverseer, READ_ONLY_MESSAGE } from '../../../lib/overseer.mjs';

// Study Zone, teacher side: adding study material, and checking the flashcards,
// questions and material students send. The student side is ccpc-students
// /api/study. Tables: student.submissions, student.materials, student.xp_ledger
// (migration_study_cards.sql, migration_study_materials.sql).
//
// An approved card goes to the students of its class. An approved question goes
// into the question bank, shared with all teachers and marked with the student's
// name. The reviewer is the teacher the student chose; Admin and VP see all.
// The card and question reviewers of a class (Study Zone Settings) can check its
// work too, and card reviewers can correct or remove its published cards.

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const SEE_ALL_ROLES = ['Admin', 'Study Zone Admin', 'VP', 'Cord', 'Principal'];
// A Principal with no working role looks at everything and changes nothing (lib/overseer.mjs).
const READ_ACTIONS = new Set(['pending_count', 'list', 'cards', 'paths', 'path_progress', 'opened_material', 'materials']);
const WAITING = 'or=(card_status.eq.pending,question_status.eq.pending)';
const DECISIONS = { approve: 'approved', return: 'returned', reject: 'rejected' };
const TAG_LEVELS = ['class_name', 'subject', 'chapter', 'topic'];
const STORE = 'study';
const FILE_TYPES = { 'application/pdf': ['pdf', 20], 'video/mp4': ['mp4', 25], 'video/webm': ['webm', 25] };   // MB
const STORE_MAX = 3 * 1024 * 1024 * 1024;   // all uploads together; the server disk is small

class HttpError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const enc = encodeURIComponent;
const line = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const block = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);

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
    console.error('study-admin database error', method, path.split('?')[0], res.status, text);
    throw new HttpError('Database error. Please try again.', 500);
  }
  return text ? JSON.parse(text) : [];
}

// ── Cards in two languages ──────────────────────────────────────────────────
// public.card_twins pairs a Bangla Version card with its English Version twin;
// public.study_prefs keeps each person's choice of version
// (migration_card_twins.sql).
async function allTwins() {
  let out = [];
  for (let from = 0; ; from += 1000) {
    const rows = await sb('public', 'card_twins?select=bn_id,en_id&order=id.asc', { headers: { 'Range-Unit': 'items', Range: `${from}-${from + 999}` } });
    out = out.concat(rows);
    if (rows.length < 1000) return out;
  }
}

// Why two cards cannot be a pair, or null when they can.
function cardPairProblem(a, b) {
  const va = Q.versionOf(a.version), vb = Q.versionOf(b.version);
  if (!va || !vb) return 'Both cards need a Version (Bangla or English).';
  if (va === vb) return 'A pair is one Bangla Version card and one English Version card.';
  const same = (x, y) => String(x ?? '').trim().toLowerCase() === String(y ?? '').trim().toLowerCase();
  if (!same(a.class_name, b.class_name) || !same(a.subject, b.subject)) return 'The two cards must be in the same class and subject.';
  return null;
}

// Same trust model as the rest of this app's admin routes: the client sends
// user_id and the roles are read from the database.
// Any https address can be a video link (Drive, Facebook, Vimeo and so on). It opens from that website,
// and is stored as kind 'video' with vid 'link'; the screens show it as kind 'link'.
function videoLink(input) {
  let raw = String(input ?? '').trim();
  if (!raw || raw.length > 1000 || /\s/.test(raw)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || !/\.[a-z]{2,}$/i.test(url.hostname)) return null;
  return url.href;
}

// New material and flashcards are announced in the Activity feed, like lesson plans: one post per
// teacher, class and subject for six hours, so an import of 200 cards is one post that counts up.
async function announce(user, what, tags) {
  try {
    const key = `study:${what}:${tags.class_name}:${tags.subject}`.slice(0, 300);
    const since = new Date(Date.now() - 6 * 3600e3).toISOString();
    const [open] = await sb('teacher_staff', `forum_posts?author_id=eq.${enc(user.id)}&is_system=eq.true&section=eq.system&data->>key=eq.${enc(key)}&created_at=gte.${enc(since)}&select=id,data&order=created_at.desc&limit=1`);
    const count = (Number(open?.data?.count) || 0) + 1;
    const card = what === 'card';
    const word = card ? (count === 1 ? 'New flashcard' : `${count} new flashcards`) : (count === 1 ? 'New study material' : `${count} new study materials`);
    const name = card ? tags.topic : tags.title;
    const now = new Date().toISOString();
    const row = {
      body: `${card ? '🃏' : '📎'} ${word}: Class ${tags.class_name} · ${tags.subject}${count === 1 && name ? ` — ${name}` : ''}`,
      data: { action: card ? 'flashcards' : 'material', key, count },
      last_activity_at: now,
    };
    if (open) await sb('teacher_staff', `forum_posts?id=eq.${open.id}`, { method: 'PATCH', body: row });
    else {
      await sb('teacher_staff', 'forum_posts', {
        method: 'POST',
        body: { ...row, author_id: user.id, post_type: 'system', photo_urls: [], tagged_user_ids: [], is_system: true, is_pinned: false, section: 'system', created_at: now },
      });
    }
  } catch (e) {
    console.error('study-admin announce failed', e && e.message);   // the material or card itself is saved
  }
}

async function loadUser(userId) {
  if (!userId) throw new HttpError('Please sign in again.', 401);
  const [rows, profile, reviewing] = await Promise.all([
    sb('teacher_staff', `app_users?user_id=eq.${enc(userId)}&select=user_id,role,email`),
    sb('teacher_staff', `users_profile?teacher_id=eq.${enc(userId)}&select=full_name`),
    sb('student', `reviewers?teacher_id=eq.${enc(userId)}&select=role,class_name`),
  ]);
  const roles = String(rows[0]?.role || '').split(',').map(r => r.trim()).filter(Boolean);
  if (!rows[0] || !roles.length) throw new HttpError('You do not have access to student reviews.', 403);
  // A class coordinator reviews students' work and materials of their classes too.
  const coordinating = await sb('teacher_staff', `class_coordinators?user_id=eq.${enc(userId)}&select=class,section`).catch(() => []);
  return {
    coordinating,
    id: rows[0].user_id,
    name: profile[0]?.full_name || rows[0].email || rows[0].user_id,
    seesAll: roles.some(r => SEE_ALL_ROLES.includes(r)),
    readOnly: isOverseer(roles),
    reviews: reviewScope(reviewing.concat(coordinating.flatMap(c => ['card', 'question'].map(role => ({ role, class_name: c.class }))))),
  };
}

const classOf = row => row.class_name || row.student_class;
const reviews = (user, row, part) => covers(user.reviews[part], classOf(row));
// Whether this user may decide on the card, or the question, of an item.
const mayCheck = (user, row, part) => row.teacher_id === user.id || user.seesAll || reviews(user, row, part);
const withMay = (user, row) => ({ ...row, may: { card: mayCheck(user, row, 'card'), question: mayCheck(user, row, 'question') } });
const isClassReviewer = user => user.reviews.card.size + user.reviews.question.size > 0;
// Waiting work: the student chose me, or a part of it waits in a class I review.
const waitsForMe = (user, row) => row.teacher_id === user.id
  || ['card', 'question'].some(part => row[`${part}_status`] === 'pending' && reviews(user, row, part));

// The item, if this user may review it.
async function loadItem(id, user) {
  const [row] = await sb('student', `submissions?id=eq.${Number(id) || 0}&select=*`);
  if (!row) throw new HttpError('That item no longer exists.', 404);
  if (!mayCheck(user, row, 'card') && !mayCheck(user, row, 'question')) {
    throw new HttpError('The student asked another teacher to check this one.', 403);
  }
  return row;
}

// Writes only if nobody else changed the item since it was read.
async function saveItem(row, changes) {
  const rows = await sb('student', `submissions?id=eq.${row.id}&updated_at=eq.${enc(row.updated_at)}`, {
    method: 'PATCH', body: { ...changes, updated_at: new Date().toISOString() },
  });
  if (!rows.length) throw new HttpError('Someone else has just changed this item. Reload the list.', 409);
  return rows[0];
}

// A card side has up to three pictures, each with its own description, placed
// side by side, one below another, or in a random mix. A card saved before this
// has one picture in front_image / back_image.
const PICTURES_PER_SIDE = 3;
const SIDES = ['front', 'back'];
const LAYOUTS = ['horizontal', 'vertical', 'random'];
const layoutOf = v => (LAYOUTS.includes(v) ? v : 'vertical');
const picsOf = (card, side) => {
  const list = Array.isArray(card?.[`${side}_pics`]) ? card[`${side}_pics`]
    : card?.[`${side}_image`] ? [{ url: card[`${side}_image`] }] : [];
  return list.filter((p, i) => typeof p?.url === 'string' && p.url && list.findIndex(o => o?.url === p.url) === i);
};
const pictureCount = card => SIDES.reduce((n, side) => n + Math.min(picsOf(card, side).length, PICTURES_PER_SIDE), 0);

// While checking, a teacher can remove a picture or correct its description, not
// add one. A screen that sends no picture list leaves the pictures as they are.
function editedCard(row, input) {
  if (!input) return row.card;
  const card = { front: block(input.front, 600), back: block(input.back, 1500) };
  for (const side of SIDES) {
    const have = picsOf(row.card, side);
    const sent = input[`${side}_pics`];
    card[`${side}_pics`] = (Array.isArray(sent) ? picsOf(input, side).filter(p => have.some(h => h.url === p.url)) : have)
      .slice(0, PICTURES_PER_SIDE).map(p => ({ url: p.url, note: line(p.note, 200) }));
    card[`${side}_layout`] = layoutOf(input[`${side}_layout`] ?? row.card[`${side}_layout`]);
  }
  if (!card.front && !card.front_pics.length) throw new HttpError('The front of the card is empty.');
  if (!card.back && !card.back_pics.length) throw new HttpError('The back of the card is empty.');
  return card;
}

function editedQuestion(row, input) {
  if (!input) return row.question;
  const options = (Array.isArray(input.options) ? input.options : []).slice(0, 6)
    .map(o => ({ id: String(o?.id ?? ''), text: line(o?.text, 500) }))
    .filter(o => /^[a-f]$/.test(o.id) && o.text);
  const ids = new Set(options.map(o => o.id));
  return {
    text: block(input.text, 2000),
    options,
    correct: (Array.isArray(input.correct) ? input.correct : []).map(String).filter(id => ids.has(id)).slice(0, 1),
    explanation: block(input.explanation, 1000),
  };
}

const bankShape = (question, tags) => ({
  ...tags,
  type: 'single', text: question.text, options: question.options.map(o => ({ ...o, image: null })),
  correct: question.correct, explanation: question.explanation, marks: 1,
});

// "vectors " typed by a student takes the spelling the bank already uses.
async function bankTags(row) {
  const out = {};
  let filter = 'archived=eq.false';
  for (const level of TAG_LEVELS) {
    const rows = await sb('teacher_staff', `qbank_questions?${filter}&select=${level}&limit=2000`);
    const hit = rows.find(r => line(r[level], 200).toLowerCase() === line(row[level], 200).toLowerCase());
    out[level] = hit ? hit[level] : line(row[level], 200);
    filter += `&${level}=eq.${enc(out[level])}`;
  }
  return out;
}

// Material is filed for reuse by class, subject, chapter and topic, so a new item
// takes the spelling already used by other material or the question bank.
async function filedSpelling(tags) {
  const [filed, bank] = await Promise.all([
    sb('student', `materials?status=eq.approved&select=${TAG_LEVELS.join(',')}&order=id.asc&limit=2000`),
    sb('teacher_staff', `qbank_questions?archived=eq.false&select=${TAG_LEVELS.join(',')}&limit=2000`),
  ]);
  let rows = filed.concat(bank);
  const out = { ...tags };
  for (const level of TAG_LEVELS) {
    const want = String(tags[level]).toLowerCase();
    rows = rows.filter(r => line(r[level], 200).toLowerCase() === want);
    if (rows.length) out[level] = rows[0][level];
  }
  return out;
}

const folderOf = userId => `t/${String(userId).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
const publicFile = path => `${SB_URL}/storage/v1/object/public/${STORE}/${path}`;

function materialTags(input) {
  const tags = Object.fromEntries(TAG_LEVELS.map(k => [k, line(input?.[k], k === 'class_name' ? 60 : 200)]));
  const title = line(input?.title, 160);
  if (!title) throw new HttpError('Give it a title.');
  if (Object.values(tags).some(v => !v)) throw new HttpError('Choose the class, subject, chapter and topic.');
  return { ...tags, title };
}

async function loadMaterial(id, user) {
  const [row] = await sb('student', `materials?id=eq.${Number(id) || 0}&select=*`);
  if (!row) throw new HttpError('That item no longer exists.', 404);
  if (row.teacher_id !== user.id && !user.seesAll && !coordinates(user.coordinating, row.class_name)) throw new HttpError('Another teacher looks after this one.', 403);
  return row;
}

async function saveMaterial(row, changes) {
  const rows = await sb('student', `materials?id=eq.${row.id}&updated_at=eq.${enc(row.updated_at)}`, {
    method: 'PATCH', body: { ...changes, updated_at: new Date().toISOString() },
  });
  if (!rows.length) throw new HttpError('Someone else has just changed this item. Reload the list.', 409);
  return rows[0];
}

async function reward(studentId, kind, ref, times = 1) {
  if (!times) return;
  const [rule] = await sb('student', `xp_rules?key=eq.${kind}&active=eq.true&select=xp`);
  if (!rule) return;
  await sb('student', 'xp_ledger?on_conflict=student_id,kind,ref', {
    method: 'POST',
    body: { student_id: studentId, kind, ref: String(ref), xp: Number(rule.xp) * times },
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
  });
}

const actions = {
  async pending_count(payload, user) {
    const mine = isClassReviewer(user) ? '' : `teacher_id=eq.${enc(user.id)}&`;
    const [cards, materials] = await Promise.all([
      sb('student', `submissions?${mine}author_type=eq.student&${WAITING}&select=id,teacher_id,class_name,student_class,card_status,question_status&limit=1000`),
      sb('student', `materials?teacher_id=eq.${enc(user.id)}&status=eq.pending&select=id`),
    ]);
    return { count: cards.filter(r => waitsForMe(user, r)).length + materials.length };
  },

  async list(payload, user) {
    const done = payload.view === 'done';
    const everyone = user.seesAll && !!payload.everyone;
    const filters = [
      'author_type=eq.student',
      done ? 'card_status=neq.pending&question_status=neq.pending' : WAITING,
      done ? 'order=reviewed_at.desc,id.desc' : 'order=submitted_at.asc,id.asc',   // oldest waiting first
    ];
    const byClass = !everyone && isClassReviewer(user);   // narrowed below
    if (!everyone && !byClass) filters.push(`teacher_id=eq.${enc(user.id)}`);
    const sent = [
      'owner_type=eq.student',
      done ? 'status=neq.pending' : 'status=eq.pending',
      done ? 'order=reviewed_at.desc,id.desc' : 'order=created_at.asc,id.asc',
      ...(everyone ? [] : [`teacher_id=eq.${enc(user.id)}`]),
    ];
    const [rows, materials] = await Promise.all([
      sb('student', `submissions?${filters.join('&')}&select=*&limit=${byClass ? 1000 : 200}`),
      sb('student', `materials?${sent.join('&')}&select=*&limit=200`),
    ]);
    const items = byClass
      ? rows.filter(r => (done ? mayCheck(user, r, 'card') || mayCheck(user, r, 'question') : waitsForMe(user, r))).slice(0, 200)
      : rows;
    return { items: items.map(r => withMay(user, r)), materials, can_see_all: user.seesAll };
  },

  async review(payload, user) {
    const row = await loadItem(payload.id, user);
    const decided = {};
    for (const part of ['card', 'question']) {
      const choice = payload[`${part}_decision`];
      if (!choice) continue;
      if (!Object.prototype.hasOwnProperty.call(DECISIONS, choice)) throw new HttpError('Unknown decision.');
      if (!mayCheck(user, row, part)) throw new HttpError(`You do not review ${part === 'card' ? 'flashcards' : 'questions'} of this class.`, 403);
      if (row[`${part}_status`] !== 'pending') throw new HttpError(`The ${part} has already been decided.`, 409);
      decided[part] = DECISIONS[choice];
    }
    if (!Object.keys(decided).length) throw new HttpError('Choose Approve, Return or Reject.');
    const note = block(payload.note, 500);
    if (Object.values(decided).includes('returned') && !note) throw new HttpError('Tell the student what to change.');

    const card = decided.card ? editedCard(row, payload.card) : row.card;
    const question = decided.question ? editedQuestion(row, payload.question) : row.question;
    let tags = null;
    if (decided.question === 'approved') {
      tags = await bankTags(row);
      const problem = Q.validateQuestion(bankShape(question, tags));
      if (problem) throw new HttpError(problem);
    }

    const now = new Date().toISOString();
    // keep what was asked about the other part if this decision says nothing
    const asked = ['card', 'question'].some(part => !decided[part] && row[`${part}_status`] === 'returned');
    let saved = await saveItem(row, {
      card, question, note: note || (asked ? row.note : ''),
      card_status: decided.card || row.card_status,
      question_status: decided.question || row.question_status,
      reviewed_by: user.id, reviewed_by_name: user.name, reviewed_at: now,
      first_reviewed_by: row.first_reviewed_by || user.id,
      first_reviewed_at: row.first_reviewed_at || now,
    });

    if (decided.question === 'approved') {
      try {
        const [bank] = await sb('teacher_staff', 'qbank_questions', {
          method: 'POST',
          body: {
            ...bankShape(question, tags), version: row.version || null, is_shared: true, created_by: user.id, created_by_name: user.name,
            contributed_by: [row.student_name, [row.student_class, row.student_section].filter(Boolean).join(' ')].filter(Boolean).join(', '),
          },
        });
        saved = await saveItem(saved, { bank_question_id: bank.id });
      } catch (e) {
        await saveItem(saved, { question_status: 'pending' }).catch(() => {});
        throw e;
      }
      await reward(row.student_id, 'question_approved', row.id);
    }
    if (decided.card === 'approved') {
      await reward(row.student_id, 'card_approved', row.id);
      await reward(row.student_id, 'card_picture', row.id, pictureCount(saved.card));
    }
    return { item: withMay(user, saved) };
  },

  // ── Flashcards the teachers write ─────────────────────────────────────────

  // `shared`: every published card, teachers' and students'. Otherwise your own.
  async cards(payload, user) {
    const filters = ['card_status=eq.approved'];
    if (payload.shared) filters.push('order=class_name.asc,subject.asc,chapter.asc,topic.asc,created_at.desc,id.desc', 'limit=5000');
    else filters.push('author_type=eq.teacher', `student_id=eq.${enc(user.id)}`, 'order=created_at.desc,id.desc', 'limit=5000');
    const [rows, lists] = await Promise.all([
      sb('student', `submissions?${filters.join('&')}&select=id,author_type,student_id,student_name,student_class,class_name,subject,version,chapter,topic,card`),
      sb('student', 'rpc/card_form_lists', { method: 'POST', body: {} }),
    ]);
    const twins = await allTwins();
    const twinOf = new Map(twins.flatMap(t => [[Number(t.bn_id), Number(t.en_id)], [Number(t.en_id), Number(t.bn_id)]]));
    const shownIds = new Set(rows.map(r => Number(r.id)));
    const outside = [...new Set(rows.map(r => twinOf.get(Number(r.id))).filter(id => id && !shownIds.has(id)))];
    const outsideRows = outside.length ? await sb('student', `submissions?id=in.(${outside.join(',')})&select=id,version,card_status`) : [];
    const versionOfId = new Map([...rows, ...outsideRows].map(r => [Number(r.id), Q.versionOf(r.version)]));
    const [prefRow] = await sb('public', `study_prefs?audience=eq.teacher&user_id=eq.${enc(user.id)}&select=version`);
    const items = rows.map(r => ({
      id: r.id, class_name: r.class_name, subject: r.subject, version: r.version, chapter: r.chapter, topic: r.topic, ...r.card,
      twin_id: twinOf.get(Number(r.id)) || null, twin_version: versionOfId.get(twinOf.get(Number(r.id))) || null,
      by: r.student_name, by_class: r.author_type === 'teacher' ? '' : r.student_class,
      mine: r.author_type === 'teacher' && r.student_id === user.id,
      reviewing: reviews(user, r, 'card'),
      title: r.card.front, owner_name: r.student_name,
    }));
    return { items, classes: lists.classes, tags: lists.tags, can_see_all: user.seesAll, me: user.id, version_pref: prefRow?.version || null };
  },

  // Joins a Bangla Version card and its English Version twin.
  async link_cards(payload, user) {
    const a = Number(payload.a) || 0, b = Number(payload.b) || 0;
    if (!a || !b || a === b) throw new HttpError('Choose two different cards.');
    const rows = await sb('student', `submissions?id=in.(${a},${b})&select=id,author_type,student_id,class_name,subject,version,card_status,student_class`);
    const first = rows.find(r => Number(r.id) === a), second = rows.find(r => Number(r.id) === b);
    if (!first || !second) throw new HttpError('One of the cards no longer exists.', 404);
    for (const r of [first, second]) {
      if (r.card_status !== 'approved') throw new HttpError('Only published cards can be paired.');
      const own = r.author_type === 'teacher' && r.student_id === user.id;
      if (!own && !reviews(user, r, 'card')) throw new HttpError('You can pair your own cards, or cards of a class you review.', 403);
    }
    const problem = cardPairProblem(first, second);
    if (problem) throw new HttpError(problem);
    const [bn, en] = Q.versionOf(first.version) === 'Bangla Version' ? [first, second] : [second, first];
    const taken = await sb('public', `card_twins?or=(bn_id.in.(${a},${b}),en_id.in.(${a},${b}))&select=bn_id,en_id`);
    if (taken.length) {
      if (taken.some(t => Number(t.bn_id) === Number(bn.id) && Number(t.en_id) === Number(en.id))) return { linked: true };
      throw new HttpError('One of these cards is already paired. Unlink it first.');
    }
    await sb('public', 'card_twins', { method: 'POST', body: { bn_id: bn.id, en_id: en.id, linked_by: user.id } });
    return { linked: true };
  },

  async unlink_card(payload, user) {
    const id = Number(payload.id) || 0;
    const [row] = await sb('student', `submissions?id=eq.${id}&select=id,author_type,student_id,class_name,card_status`);
    if (!row) throw new HttpError('That card no longer exists.', 404);
    const own = row.author_type === 'teacher' && row.student_id === user.id;
    if (!own && !reviews(user, row, 'card')) throw new HttpError('You can unlink your own cards, or cards of a class you review.', 403);
    await sb('public', `card_twins?or=(bn_id.eq.${id},en_id.eq.${id})`, { method: 'DELETE' });
    return { linked: false };
  },

  // The version this teacher wants to see: Bangla, English or both (blank = both).
  async set_version(payload, user) {
    const word = String(payload.version ?? '').trim();
    if (!word || word === 'Both') {
      await sb('public', `study_prefs?audience=eq.teacher&user_id=eq.${enc(user.id)}`, { method: 'DELETE' });
      return { version_pref: null };
    }
    const version = Q.versionOf(word) ? Q.versionOf(word) : null;
    if (!version) throw new HttpError('Choose Bangla Version, English Version or Both.');
    await sb('public', 'study_prefs?on_conflict=audience,user_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: { audience: 'teacher', user_id: user.id, version, updated_at: new Date().toISOString() },
    });
    return { version_pref: version };
  },

  // A new card, or a change to your own (or, for a card reviewer, to one of their
  // classes; it stays the author's). It is published straight away.
  async save_card(payload, user) {
    const tags = await filedSpelling(materialTags({ ...payload, title: 'card' }));
    delete tags.title;
    const row = payload.id ? await loadItem(payload.id, user) : null;
    const storage = `${SB_URL}/storage/v1/object/public/`;
    const card = { front: block(payload.front, 600), back: block(payload.back, 1500) };
    for (const side of SIDES) {
      // A screen that sends no picture list (and no single picture) keeps what is there.
      const sent = Array.isArray(payload[`${side}_pics`]) || payload[`${side}_image`] ? picsOf(payload, side) : picsOf(row?.card, side);
      const pics = sent.filter(p => p.url.startsWith(storage) && p.url.length < 500);
      if (pics.length > PICTURES_PER_SIDE) throw new HttpError(`Use at most ${PICTURES_PER_SIDE} pictures on each side.`);
      card[`${side}_pics`] = pics.map(p => ({ url: p.url, note: line(p.note, 200) }));
      card[`${side}_layout`] = layoutOf(payload[`${side}_layout`] ?? row?.card?.[`${side}_layout`]);
    }
    if (!card.front && !card.front_pics.length) throw new HttpError('Write the front of the card.');
    if (!card.back && !card.back_pics.length) throw new HttpError('Write the back of the card.');
    // a screen that sends no version keeps what is there
    tags.version = payload.version === undefined ? row?.version ?? null : Q.versionOf(payload.version);

    if (row) {
      const own = row.author_type === 'teacher' && row.student_id === user.id;
      if ((!own && !reviews(user, row, 'card')) || row.card_status !== 'approved') {
        throw new HttpError('Only your own published cards, or those of a class you review, can be changed.', 403);
      }
      if (!own && !covers(user.reviews.card, tags.class_name)) throw new HttpError('Keep the card in a class you review.', 403);
      return { item: await saveItem(row, { ...tags, card }) };
    }
    const [item] = await sb('student', 'submissions', {
      method: 'POST',
      body: {
        ...tags, card, question: {}, card_status: 'approved', question_status: 'none',
        author_type: 'teacher', student_id: user.id, student_name: user.name, teacher_id: user.id, teacher_name: user.name,
      },
    });
    await announce(user, 'card', tags);
    return { item };
  },

  // A colleague opened someone's material: the owner earns XP for it (once).
  // ── Learning paths: material taken in a fixed order ───────────────────────

  async paths(payload, user) {
    const mine = user.seesAll && payload.everyone ? '' : `&created_by=eq.${enc(user.id)}`;
    const rows = await sb('student', `study_paths?archived=eq.false${mine}&select=*&order=created_at.desc,id.desc&limit=200`);
    return { items: rows, me: user.id, can_see_all: user.seesAll };
  },

  async save_path(payload, user) {
    const title = line(payload.title, 160);
    const className = line(payload.class_name, 60);
    const session = line(payload.session, 30) || null;
    if (!title) throw new HttpError('Give the path a title.');
    if (!className) throw new HttpError('Choose the class.');
    const asked = Array.isArray(payload.steps) ? payload.steps : [];
    if (!asked.length) throw new HttpError('Add at least one step.');
    if (asked.length > 40) throw new HttpError('A path can have at most 40 steps.');
    const steps = asked.map(s => ({ material_id: Number(s?.material_id) || 0, seconds: Math.round(Number(s?.seconds) || 0) }));
    if (steps.some(s => !s.material_id)) throw new HttpError('Choose the material of every step.');
    if (new Set(steps.map(s => s.material_id)).size !== steps.length) throw new HttpError('The same material is in two steps.');
    if (steps.some(s => s.seconds < 30 || s.seconds > 7200)) throw new HttpError('Each step needs between half a minute and 120 minutes.');
    const found = await sb('student', `materials?id=in.(${steps.map(s => s.material_id).join(',')})&status=eq.approved&select=id,title,vid,class_name,session`);
    for (const [i, s] of steps.entries()) {
      const m = found.find(x => Number(x.id) === s.material_id);
      if (!m) throw new HttpError(`Step ${i + 1}: that material is no longer in the library.`);
      if (m.vid === 'link') throw new HttpError(`Step ${i + 1}: "${m.title}" opens from another website, so its time cannot be counted. Choose a PDF, a YouTube video or an uploaded video.`);
      if (m.class_name !== className) throw new HttpError(`Step ${i + 1}: "${m.title}" is for class ${m.class_name}.`);
      if (m.session && m.session !== session) throw new HttpError(`Step ${i + 1}: "${m.title}" is only for session ${m.session}. Choose that session for the path.`);
    }
    const row = { title, class_name: className, session, steps, published: !!payload.published, updated_at: new Date().toISOString() };
    // published_at is set the first time only: the teacher's XP (t_path_step in
    // teacher_staff.xp_entries) stays while the path is hidden for a change.
    if (payload.id) {
      const [saved] = await sb('student', `study_paths?id=eq.${Number(payload.id) || 0}&archived=eq.false${user.seesAll ? '' : `&created_by=eq.${enc(user.id)}`}`, { method: 'PATCH', body: row });
      if (!saved) throw new HttpError('Only your own paths can be changed.', 403);
      if (saved.published && !saved.published_at) {
        const [stamped] = await sb('student', `study_paths?id=eq.${saved.id}`, { method: 'PATCH', body: { published_at: row.updated_at } });
        return { item: stamped };
      }
      return { item: saved };
    }
    const [saved] = await sb('student', 'study_paths', { method: 'POST', body: { ...row, published_at: row.published ? row.updated_at : null, created_by: user.id, created_by_name: user.name } });
    return { item: saved };
  },

  // Taken away from the students; what they finished is kept.
  async remove_path(payload, user) {
    const [saved] = await sb('student', `study_paths?id=eq.${Number(payload.id) || 0}${user.seesAll ? '' : `&created_by=eq.${enc(user.id)}`}`, {
      method: 'PATCH', body: { archived: true, published: false, updated_at: new Date().toISOString() },
    });
    if (!saved) throw new HttpError('Only your own paths can be removed.', 403);
    return { item: saved };
  },

  // How far each student of the class has got.
  async path_progress(payload, user) {
    const [path] = await sb('student', `study_paths?id=eq.${Number(payload.id) || 0}&select=*`);
    if (!path || (!user.seesAll && path.created_by !== user.id)) throw new HttpError('Only your own paths can be opened.', 403);
    const every = async query => {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const rows = await sb('student', query, { headers: { 'Range-Unit': 'items', Range: `${from}-${from + 999}` } });
        out.push(...rows);
        if (rows.length < 1000) return out;
      }
    };
    const ids = (path.steps || []).map(s => Number(s.material_id));
    const list = ids.join(',') || '0';
    const [materials, students, done, progress] = await Promise.all([
      sb('student', `materials?id=in.(${list})&select=id,title,status`),
      every(`students_data?class=eq.${enc(path.class_name)}${path.session ? `&session=eq.${enc(path.session)}` : ''}&select=student_id,student_name,section,roll&order=id.asc`),
      every(`study_step_done?path_id=eq.${path.id}&select=student_id,material_id,done_at&order=student_id.asc,material_id.asc`),
      every(`study_progress?item=in.(${(ids.length ? ids : [0]).map(i => `"m:${i}"`).join(',')})&select=student_id,item,seconds&order=student_id.asc,item.asc`),
    ]);
    const steps = (path.steps || []).map(s => {
      const m = materials.find(x => Number(x.id) === Number(s.material_id));
      return { material_id: Number(s.material_id), need: s.seconds, title: m?.title || 'Removed material', gone: m?.status !== 'approved' };
    }).filter(s => !s.gone);
    const spent = new Map(progress.map(p => [`${p.student_id}|${p.item}`, p.seconds]));
    const finished = new Map(done.map(d => [`${d.student_id}|${d.material_id}`, d.done_at]));
    const rows = students.map(st => {
      const each = steps.map(s => ({
        done: finished.get(`${st.student_id}|${s.material_id}`) || null,
        seconds: spent.get(`${st.student_id}|m:${s.material_id}`) || 0,
      }));
      return { student_id: st.student_id, name: st.student_name, section: st.section, roll: st.roll, steps: each };
    });
    rows.sort((a, b) => String(a.section).localeCompare(String(b.section)) || Number(a.roll) - Number(b.roll));
    return { path: { id: path.id, title: path.title, class_name: path.class_name, session: path.session }, steps, students: rows };
  },

  async opened_material(payload, user) {
    if (user.readOnly) return {};   // looking is not counted as a teacher opening it
    const [m] = await sb('student', `materials?id=eq.${Number(payload.id) || 0}&status=eq.approved&select=id,owner_type,owner_id`);
    if (m && m.owner_type === 'teacher' && m.owner_id !== user.id) {
      await sb('student', 'material_opens?on_conflict=material_id,user_id', {
        method: 'POST',
        body: { material_id: m.id, user_id: user.id },
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      });
    }
    return {};
  },

  // ── Study material ────────────────────────────────────────────────────────

  // `shared`: everything approved, from every teacher (and students), to reuse.
  // Otherwise the teacher's own; Admin and VP can list everyone's.
  async materials(payload, user) {
    const filters = ['status=eq.approved'];
    if (payload.shared) {
      filters.push('order=class_name.asc,subject.asc,chapter.asc,topic.asc,created_at.desc,id.desc', 'limit=1000');
    } else {
      filters.push('owner_type=eq.teacher', 'order=created_at.desc,id.desc', 'limit=300');
      if (!(user.seesAll && payload.everyone)) filters.push(`owner_id=eq.${enc(user.id)}`);
    }
    const [items, lists] = await Promise.all([
      sb('student', `materials?${filters.join('&')}&select=*`),
      sb('student', 'rpc/card_form_lists', { method: 'POST', body: {} }),
    ]);
    const tags = new Map(lists.tags.concat(items.map(m => TAG_LEVELS.map(k => m[k]))).map(t => [JSON.stringify(t), t]));
    return { items, classes: lists.classes, tags: [...tags.values()], can_see_all: user.seesAll, me: user.id };
  },

  // A one-off address to upload a file straight to storage.
  async upload_start(payload, user) {
    const type = FILE_TYPES[payload.mime];
    const size = Number(payload.size) || 0;
    if (!type) throw new HttpError('Use a PDF, or an MP4 or WebM video. Slides can be saved as PDF.');
    if (size <= 0 || size > type[1] * 1024 * 1024) {
      throw new HttpError(`That file is over ${type[1]} MB. A long video can go to YouTube (Unlisted is fine) and be added as a link.`);
    }
    const folder = folderOf(user.id);
    const used = await sb('student', 'rpc/study_storage', { method: 'POST', body: { p_folder: folder } });
    if (used.today >= 30) throw new HttpError('That is enough uploads for one day.');
    if (used.bytes + size > STORE_MAX) throw new HttpError('The library storage is full. Add a YouTube link, or remove old material.');
    const path = `${folder}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${type[0]}`;
    const res = await fetch(`${SB_URL}/storage/v1/object/upload/sign/${STORE}/${path}`, {
      method: 'POST',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const signed = res.ok ? await res.json() : null;
    if (!signed?.url) {
      console.error('study-admin upload sign failed', res.status);
      throw new HttpError('Could not start the upload. Please try again.', 500);
    }
    return { upload_url: `${SB_URL}/storage/v1${signed.url}`, url: publicFile(path) };
  },

  async add_material(payload, user) {
    const tags = await filedSpelling(materialTags(payload));
    let source;
    const file = String(payload.file_url || '');
    if (file) {
      const own = publicFile(`${folderOf(user.id)}/`);
      const ext = /^[\w-]+\.(pdf|mp4|webm)$/.exec(file.slice(own.length))?.[1];
      if (!file.startsWith(own) || !ext) throw new HttpError('Upload the file again.');
      source = { kind: ext === 'pdf' ? 'pdf' : 'video', url: file };
    } else {
      const video = Q.parseMediaUrl(String(payload.link || ''));
      const other = video?.type === 'youtube' ? null : videoLink(payload.link);
      if (video?.type !== 'youtube' && !other) throw new HttpError('That link does not look right. Paste the full address of the video (it starts with https://), or choose a file.');
      source = other ? { kind: 'video', url: other, vid: 'link' } : { kind: 'youtube', url: video.url, vid: video.vid };
    }
    const [item] = await sb('student', 'materials', {
      method: 'POST',
      body: { ...tags, ...source, session: line(payload.session, 30) || null, status: 'approved', owner_type: 'teacher', owner_id: user.id, owner_name: user.name, teacher_id: user.id, teacher_name: user.name },
    });
    await announce(user, 'material', tags);
    return { item };
  },

  async review_material(payload, user) {
    const row = await loadMaterial(payload.id, user);
    if (row.status !== 'pending') throw new HttpError('This one has already been decided.', 409);
    // A student cannot edit an upload, so there is no "send back": they upload again.
    const status = { approve: 'approved', reject: 'rejected' }[String(payload.decision)];
    if (!status) throw new HttpError('Choose Approve or Reject.');
    const note = block(payload.note, 500);
    const now = new Date().toISOString();
    const item = await saveMaterial(row, {
      ...(status === 'approved' ? await filedSpelling(materialTags({ ...row, ...payload })) : {}),
      status, note, reviewed_by: user.id, reviewed_by_name: user.name, reviewed_at: now,
      first_reviewed_by: row.first_reviewed_by || user.id, first_reviewed_at: row.first_reviewed_at || now,
    });
    if (status === 'approved') await reward(row.owner_id, 'material_approved', row.id);
    return { item };
  },

  async remove_material(payload, user) {
    const row = await loadMaterial(payload.id, user);
    if (row.status !== 'approved') throw new HttpError('This material is not in the library.');
    return { item: await saveMaterial(row, { status: 'removed' }) };
  },

  // Takes an approved card away from the students. XP already given stays.
  async remove_card(payload, user) {
    const row = await loadItem(payload.id, user);
    if (!mayCheck(user, row, 'card')) throw new HttpError('You do not review flashcards of this class.', 403);
    if (row.card_status !== 'approved') throw new HttpError('This card is not published.');
    return { item: await saveItem(row, { card_status: 'removed' }) };
  },
};

async function _POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ result: 'error', message: 'Bad request.' }, { status: 400 }); }
  const { action, payload = {}, user_id: userId } = body || {};
  if (!Object.prototype.hasOwnProperty.call(actions, action)) {
    return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 400 });
  }
  try {
    const user = await loadUser(userId);
    if (user.readOnly && !READ_ACTIONS.has(action)) throw new HttpError(READ_ONLY_MESSAGE, 403);
    return NextResponse.json({ result: 'success', ...(await actions[action](payload || {}, user)) });
  } catch (e) {
    if (!(e instanceof HttpError)) console.error('study-admin', action, e);
    return NextResponse.json({ result: 'error', message: e instanceof HttpError ? e.message : 'Something went wrong. Please try again.' }, { status: e.status || 500 });
  }
}

export const POST = guarded(_POST);
