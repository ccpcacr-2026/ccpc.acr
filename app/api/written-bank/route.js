import crypto from 'node:crypto';
import { guarded } from '../../../lib/staff-session.mjs';
import { NextResponse } from 'next/server';
import { chapterNames } from '../../../lib/book-chapters-db.mjs';
import { reviewScope, covers } from '../../../lib/review-scope.mjs';
import { isOverseer, READ_ONLY_MESSAGE } from '../../../lib/overseer.mjs';
import { onCommittee, mayOpen, passwordProblem, lockWith, unlocks, mayTry, wrongTry, rightTry } from '../../../lib/exam-papers.mjs';
import '../../../public/js/written-rules.js';

// Question Bank: creative (CQ) and short-answer (SQ) questions, teacher_staff.qbank_written.
// Same people and sharing rules as the MCQ bank (app/api/quiz-admin). Pictures go through its upload_image.
// Also the question sets sent to the Exam Committee, written or MCQ: teacher_staff.exam_papers.

export const dynamic = 'force-dynamic';

const W = globalThis.WRITTEN;
const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const PATTERN_KEY = 'written_patterns';
const READ_ACTIONS = new Set(['written_options', 'list_written', 'get_written', 'list_papers', 'get_paper']);
const PATTERN_ROLES = ['Admin', 'Cord', 'VP'];
const TAGS = ['class_name', 'subject', 'chapter', 'topic'];
const enc = encodeURIComponent;

class HttpError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

async function sb(schema, path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method, cache: 'no-store',
    headers: {
      apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json', 'Accept-Profile': schema, 'Content-Profile': schema,
      ...(method === 'GET' ? {} : { Prefer: 'return=representation' }), ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) { console.error('written-bank database error', method, path.split('?')[0], res.status, text); throw new HttpError('Database error. Please try again.', 500); }
  return text ? JSON.parse(text) : [];
}
async function all(path) {
  let out = [];
  for (let from = 0; ; from += 1000) {
    const rows = await sb('teacher_staff', path, { headers: { 'Range-Unit': 'items', Range: `${from}-${from + 999}` } });
    out = out.concat(rows);
    if (rows.length < 1000) return out;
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
  if (!roles.length) throw new HttpError('You do not have access to the question bank.', 403);
  const seesAll = ['Admin', 'Study Zone Admin', 'Cord', 'VP'];
  return {
    id: String(rows[0].user_id), name: profile[0]?.full_name || rows[0].email || String(rows[0].user_id),
    roles, isAdmin: roles.includes('Admin') || roles.includes('Study Zone Admin'),
    readOnly: isOverseer(roles), bankAll: isOverseer(roles) || roles.some(r => seesAll.includes(r)),
    patterns: roles.some(r => PATTERN_ROLES.includes(r)), reviews: reviewScope(reviewing),
  };
}

const ids = v => [...new Set((Array.isArray(v) ? v : []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 300);
const kindOf = v => (v === 'sq' ? 'sq' : 'cq');
const bucket = () => `${SB_URL}/storage/v1/object/public/quiz/`;
const ownPicture = url => (typeof url === 'string' && url.startsWith(bucket()) ? url : null);
const reviews = (user, label) => covers(user.reviews.question, label);
const isMine = (r, user) => String(r.created_by) === user.id;
const maySee = (r, user) => isMine(r, user) || (r.is_shared && !r.archived) || user.bankAll || reviews(user, r.class_name);
const show = (r, user) => {
  const { search_text, pair_key, ...row } = r, mine = isMine(r, user), theirs = reviews(user, r.class_name);
  return { ...row, mine, may_edit: mine || theirs, may_archive: mine || user.isAdmin || theirs };
};
// A Bangla Version question and its English Version twin carry the same pair_key. Each row gets its twin, when this person may see it.
const withTwins = async (rows, user) => {
  const keys = [...new Set(rows.map(r => r.pair_key).filter(Boolean))];
  const mates = keys.length ? await sb('teacher_staff', `qbank_written?pair_key=in.(${keys.join(',')})&select=*`) : [];
  return rows.map(r => { const t = r.pair_key && mates.find(m => m.pair_key === r.pair_key && m.id !== r.id && m.archived === r.archived && maySee(m, user)); return { ...show(r, user), twin: t ? show(t, user) : null }; });
};
// The ids with the ids of their twins: a pair is shared, archived, copied and counted as one.
const pairIds = async list => {
  const rows = list.length ? await sb('teacher_staff', `qbank_written?id=in.(${list.join(',')})&select=id,pair_key`) : [], keys = [...new Set(rows.map(r => r.pair_key).filter(Boolean))];
  const mates = keys.length ? await sb('teacher_staff', `qbank_written?pair_key=in.(${keys.join(',')})&select=id,pair_key`) : [];
  return [...new Set([...list, ...mates.map(m => m.id)])];
};
const searchText = q => [q.stem, q.chapter, q.topic, q.source, ...q.parts.map(p => p.text)].filter(Boolean).join(' \n ').slice(0, 20000);

async function scopeFilter(payload, user, kind) {
  const scope = payload.scope === 'shared' ? 'shared' : payload.scope === 'all' && user.bankAll ? 'all'
    : payload.scope === 'review' && user.reviews.question.size ? 'review' : 'mine';
  if (scope === 'mine') return { scope, filter: `&created_by=eq.${enc(user.id)}` };
  if (scope === 'shared') return { scope, filter: `&is_shared=eq.true&created_by=neq.${enc(user.id)}` };
  if (scope === 'all') return { scope, filter: '' };
  const labels = [...new Set((await all(`qbank_written?kind=eq.${kind}&select=class_name&order=id.asc`)).map(r => r.class_name))].filter(c => reviews(user, c));
  return { scope, filter: labels.length ? `&class_name=in.(${labels.map(l => enc(`"${l.replace(/["\\]/g, '\\$&')}"`)).join(',')})` : '&id=eq.0' };
}

// A label that only differs in case or spacing takes the spelling already in use.
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
function settleTags(q, known) {
  let pool = known;
  TAGS.forEach(k => {
    const hit = pool.find(r => same(r[k], q[k]));
    if (hit && hit[k]) q[k] = hit[k];
    pool = pool.filter(r => same(r[k], q[k]));
  });
  known.push(Object.fromEntries(TAGS.map(k => [k, q[k]])));
  return q;
}
const committeeSettings = async () => Object.fromEntries((await sb('teacher_staff', 'system_settings?key=in.(user_module_permissions,role_permissions)&select=key,value')).map(r => [r.key, r.value || {}]));
const isCommittee = async user => onCommittee(user, await committeeSettings());
// An MCQ as it stands in a sent set.
const cleanMcq = (q, inner) => ({
  ...Object.fromEntries(['class_name', 'subject', 'version', 'chapter', 'topic'].map(k => [k, String(q?.[k] ?? '').trim().slice(0, 200)])),
  type: q?.type === 'multi' ? 'multi' : 'single', text: String(q?.text ?? '').trim().slice(0, 5000), image: ownPicture(q?.image),
  options: (Array.isArray(q?.options) ? q.options : []).slice(0, 6).map(o => ({ id: String(o?.id ?? '').slice(0, 12), text: String(o?.text ?? '').trim().slice(0, 1000), image: ownPicture(o?.image) })),
  correct: (Array.isArray(q?.correct) ? q.correct : []).map(String).slice(0, 6), marks: Math.min(100, Math.max(0, Number(q?.marks) || 0)), explanation: String(q?.explanation ?? '').trim().slice(0, 3000),
  ...(q?.alt && !inner ? { alt: (({ version, chapter, topic, text, image, options, explanation }) => ({ version, chapter, topic, text, image, options, explanation }))(cleanMcq(q.alt, true)) } : {}),
});
const paperCard = (r, user) => { const { questions, seen_by, created_by, password_hash, ...row } = r, mine = String(created_by) === user.id; return { ...row, mine, locked: !!password_hash, seen: (seen_by || []).some(s => s.id === user.id), seen_by: mine ? seen_by : undefined }; };

const savedPatterns = async () => (await sb('teacher_staff', `system_settings?key=eq.${PATTERN_KEY}&select=value`))[0]?.value || {};

const actions = {
  // Filters with their counts, and the question patterns in force.
  async written_options(payload, user) {
    const kind = kindOf(payload.kind), { scope, filter } = await scopeFilter(payload, user, kind);
    const [rows, patterns] = await Promise.all([
      all(`qbank_written?kind=eq.${kind}&archived=eq.false&select=${TAGS.join(',')},section,source${filter}&order=id.asc`), savedPatterns(),
    ]);
    const map = new Map();
    rows.forEach(r => { const k = JSON.stringify(TAGS.map(t => r[t])); if (!map.has(k)) map.set(k, { ...Object.fromEntries(TAGS.map(t => [t, r[t]])), count: 0 }); map.get(k).count++; });
    return {
      scope, tags: [...map.values()], patterns, sections: [...new Set(rows.map(r => r.section).filter(Boolean))], sources: [...new Set(rows.map(r => r.source).filter(Boolean))].sort(),
      can_see_all: user.bankAll, can_review: user.reviews.question.size > 0, can_set_patterns: user.patterns && !user.readOnly,
    };
  },

  // One page of questions. payload: kind, scope, filters, search, source, section, difficulty, archived, page
  async list_written(payload, user) {
    const kind = kindOf(payload.kind), { scope, filter } = await scopeFilter(payload, user, kind);
    const size = Math.min(100, Math.max(5, Number(payload.page_size) || 20)), page = Math.max(0, Number(payload.page) || 0);
    let path = `qbank_written?kind=eq.${kind}${filter}`;
    TAGS.forEach(k => { if (payload.filters?.[k]) path += `&${k}=eq.${enc(payload.filters[k])}`; });
    ['section', 'source', 'difficulty', 'version'].forEach(k => { if (payload[k]) path += `&${k}=eq.${enc(payload[k])}`; });
    if (!(scope === 'mine' && payload.archived)) path += '&archived=eq.false';
    const term = String(payload.search || '').trim().slice(0, 100);
    if (term) path += `&search_text=ilike.${enc(`*${term.replace(/[\\%_*]/g, '\\$&')}*`)}`;
    const seen = new Set();
    // a pair is one entry in the list
    const light = (await all(`${path}&select=id,pair_key&order=updated_at.desc,id.desc`)).filter(r => !r.pair_key || (!seen.has(r.pair_key) && seen.add(r.pair_key)));
    const now = light.slice(page * size, (page + 1) * size).map(r => r.id);
    const rows = now.length ? await sb('teacher_staff', `qbank_written?id=in.(${now.join(',')})&select=*`) : [];
    const by = new Map(rows.map(r => [r.id, r]));
    return { total: light.length, page, page_size: size, questions: await withTwins(now.map(id => by.get(id)).filter(Boolean), user) };
  },

  // Full questions by id, in the order asked for. payload: ids
  async get_written(payload, user) {
    const want = ids(payload.ids);
    const rows = want.length ? await sb('teacher_staff', `qbank_written?id=in.(${want.join(',')})&select=*`) : [];
    const by = new Map(rows.filter(r => maySee(r, user)).map(r => [r.id, r]));
    return { questions: await withTwins(want.map(id => by.get(id)).filter(Boolean), user) };
  },

  // New (no id) or edited questions. payload: questions [{id?, kind, class_name, subject, version, chapter, topic, section, stem, image,
  // parts:[{text, image, level, marks, answer}], source, difficulty, is_shared, pair}]. Two new questions with the same `pair` code,
  // one Bangla Version and one English Version, are stored as a pair.
  async save_written(payload, user) {
    const list = Array.isArray(payload.questions) ? payload.questions : [];
    if (!list.length) throw new HttpError('Nothing to save.');
    if (list.length > 300) throw new HttpError('Save at most 300 questions at a time.');
    const clean = list.map(q => W.cleanWritten(q, ownPicture));
    clean.forEach((q, i) => { const why = W.problem(q); if (why) throw new HttpError(list.length > 1 ? `Question ${i + 1}: ${why}` : why); });
    const book = await chapterNames(); clean.forEach(q => { q.chapter = book.name(q.class_name, q.subject, q.version, q.chapter); });
    const editing = ids(list.map(q => q.id));
    const [old, known] = await Promise.all([
      editing.length ? sb('teacher_staff', `qbank_written?id=in.(${editing.join(',')})&select=id,kind,created_by,is_shared,class_name,pair_key`) : [],
      Promise.all(['qbank_written', 'qbank_questions'].map(t => all(`${t}?select=${TAGS.join(',')}&order=id.asc`))).then(x => x.flat()),
    ]);
    const at = new Map(old.map(r => [r.id, r]));
    list.forEach((q, i) => {
      if (!Number(q.id)) return;
      const r = at.get(Number(q.id));
      if (!r || !(isMine(r, user) || (reviews(user, r.class_name) && reviews(user, clean[i].class_name)))) throw new HttpError('You can only edit your own questions, or those of a class you review. Copy it to your bank first.', 403);
    });
    const saved = [], fresh = [], pairOf = new Map();
    const { pairs, bad } = W.findPairs(clean.flatMap((q, i) => (Number(list[i].id) ? [] : [Object.assign(q, { pair: String(list[i].pair ?? '').trim().slice(0, 40) })])));
    pairs.forEach(p => { const k = crypto.randomUUID(); p.forEach(q => pairOf.set(q, k)); });
    clean.forEach(q => { delete q.pair; });
    for (let i = 0; i < list.length; i++) {
      const q = settleTags(clean[i], known), r = at.get(Number(list[i].id)), body = { ...q, search_text: searchText(q) };
      if (!r) { fresh.push({ ...body, pair_key: pairOf.get(q) || null, is_shared: !!list[i].is_shared, created_by: user.id, created_by_name: user.name }); continue; }
      // sharing stays the owner's choice
      const shared = isMine(r, user) && list[i].is_shared !== undefined ? !!list[i].is_shared : r.is_shared;
      saved.push(...await sb('teacher_staff', `qbank_written?id=eq.${r.id}`, { method: 'PATCH', body: { ...body, is_shared: shared, updated_at: new Date().toISOString() } }));
    }
    if (fresh.length) saved.push(...await sb('teacher_staff', 'qbank_written', { method: 'POST', body: fresh }));
    // an edited question that no longer matches its twin stands alone again
    let unpaired = 0;
    for (const k of new Set(old.map(r => r.pair_key).filter(Boolean))) {
      const two = await sb('teacher_staff', `qbank_written?pair_key=eq.${k}&select=*`);
      if (two.length !== 2 || W.pairProblem(two[0], two[1])) { await sb('teacher_staff', `qbank_written?pair_key=eq.${k}`, { method: 'PATCH', body: { pair_key: null } }); unpaired++; }
    }
    return { saved: saved.length, paired: pairs.length, not_paired: bad, unpaired, questions: saved.map(r => show(r, user)) };
  },

  // Share own questions with every teacher, or make them private. payload: ids, shared
  async share_written(payload, user) {
    const want = await pairIds(ids(payload.ids));
    if (!want.length) throw new HttpError('Select some questions first.');
    const rows = await sb('teacher_staff', `qbank_written?id=in.(${want.join(',')})&created_by=eq.${enc(user.id)}`, { method: 'PATCH', body: { is_shared: !!payload.shared, updated_at: new Date().toISOString() } });
    return { updated: rows.length, skipped: want.length - rows.length };
  },

  // Put questions away or bring them back (nothing is deleted). payload: ids, archived
  async archive_written(payload, user) {
    const want = await pairIds(ids(payload.ids));
    const rows = want.length ? await sb('teacher_staff', `qbank_written?id=in.(${want.join(',')})&select=id,created_by,class_name`) : [];
    const ok = rows.filter(r => show(r, user).may_archive).map(r => r.id);
    if (!ok.length) throw new HttpError('You can only archive your own questions.', 403);
    await sb('teacher_staff', `qbank_written?id=in.(${ok.join(',')})`, { method: 'PATCH', body: { archived: payload.archived !== false } });
    return { updated: ok.length, skipped: want.length - ok.length };
  },

  // Copy questions I can see into my own bank, private. payload: ids
  async copy_written(payload, user) {
    const want = await pairIds(ids(payload.ids));
    const rows = want.length ? (await sb('teacher_staff', `qbank_written?id=in.(${want.join(',')})&select=*`)).filter(r => maySee(r, user)) : [];
    if (!rows.length) throw new HttpError('Those questions could not be found.', 404);
    const keys = new Map();
    rows.forEach(r => { if (r.pair_key && rows.filter(x => x.pair_key === r.pair_key).length === 2 && !keys.has(r.pair_key)) keys.set(r.pair_key, crypto.randomUUID()); });
    const made = await sb('teacher_staff', 'qbank_written', {
      method: 'POST', body: rows.map(r => ({ ...W.cleanWritten(r, ownPicture), search_text: r.search_text, pair_key: keys.get(r.pair_key) || null, is_shared: false, created_by: user.id, created_by_name: user.name, copied_from: r.id })),
    });
    return { copied: made.length };
  },

  // Called when a paper is made, so a teacher sees what has been used before. payload: ids
  async mark_written_used(payload, user) {
    const want = await pairIds(ids(payload.ids));
    const rows = want.length ? (await sb('teacher_staff', `qbank_written?id=in.(${want.join(',')})&select=id,used_count,created_by,is_shared,archived,class_name`)).filter(r => maySee(r, user)) : [];
    const last_used_at = new Date().toISOString();
    await Promise.all(rows.map(r => sb('teacher_staff', `qbank_written?id=eq.${r.id}`, { method: 'PATCH', body: { used_count: (r.used_count || 0) + 1, last_used_at } })));
    return { updated: rows.length };
  },

  // Send a set of questions to the Exam Committee: nobody else can open it. With id, an earlier one is replaced.
  // payload: id?, kind ('written'|'mcq'), name, note, ids (written questions) or questions (MCQ), pattern, password? (empty: none, or the old one when replacing)
  async send_paper(payload, user) {
    const name = String(payload.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 200), kind = payload.kind === 'mcq' ? 'mcq' : 'written';
    if (!name) throw new HttpError('Give the paper a name, such as the exam and subject.');
    const weak = payload.password ? passwordProblem(payload.password) : '';
    if (weak) throw new HttpError(weak);
    let questions, pattern = null;
    if (kind === 'mcq') {
      questions = (Array.isArray(payload.questions) ? payload.questions : []).slice(0, 300).map(q => cleanMcq(q)).filter(q => (q.text || q.image) && q.options.length > 1);
    } else {
      const want = ids(payload.ids), rows = want.length ? await sb('teacher_staff', `qbank_written?id=in.(${want.join(',')})&select=*`) : [];
      const by = new Map(rows.filter(r => maySee(r, user)).map(r => [r.id, r]));
      questions = (await withTwins(want.map(id => by.get(id)).filter(Boolean), user)).map(r => ({ ...W.cleanWritten(r, ownPicture), ...(r.twin ? { twin: W.cleanWritten(r.twin, ownPicture) } : {}) }));
      const base = W.PATTERNS.find(p => p.id === payload.pattern?.id);
      if (base) pattern = { ...W.cleanPattern(payload.pattern, base), match: undefined };
    }
    if (!questions.length) throw new HttpError('There are no questions to send.');
    const one = k => { const v = [...new Set(questions.map(q => q[k]).filter(Boolean))]; return v.slice(0, 3).join(', '); };
    const body = {
      kind, name, note: String(payload.note ?? '').trim().slice(0, 1000), class_name: one('class_name'), subject: one('subject'), questions, question_count: questions.length,
      marks: pattern ? W.paperMarks(pattern) : questions.reduce((n, q) => n + (Number(q.marks) || 0), 0), pattern, seen_by: [], withdrawn: false, created_by_name: user.name, sent_at: new Date().toISOString(),
      ...(payload.password ? { password_hash: await lockWith(payload.password) } : {}),
    };
    const id = ids([payload.id])[0];
    const [row] = id ? await sb('teacher_staff', `exam_papers?id=eq.${id}&created_by=eq.${enc(user.id)}`, { method: 'PATCH', body }) : await sb('teacher_staff', 'exam_papers', { method: 'POST', body: { ...body, created_by: user.id } });
    if (!row) throw new HttpError('That paper could not be found.', 404);
    // the people on the committee's own list hear about it; Cord, VP and Admin find it on the page
    const perms = (await committeeSettings()).user_module_permissions || {};
    const to = Object.keys(perms).filter(u => perms[u]?.exam_committee?.view && u !== user.id);
    if (to.length) {
      await sb('teacher_staff', 'notifications', {
        method: 'POST', headers: { Prefer: 'return=minimal' },
        body: to.map(user_id => ({ user_id, type: 'exam_paper', title: id ? 'Question paper sent again' : 'New question paper', message: `${user.name}: ${name}`, data: { exam_paper_id: row.id } })),
      }).catch(() => {});   // the paper is sent either way
    }
    return { paper: paperCard(row, user), told: to.length };
  },

  // Papers I sent (box 'sent') or those sent to the Exam Committee (box 'committee'). payload: box, search, page
  async list_papers(payload, user) {
    const committee = user.readOnly || await isCommittee(user), box = payload.box === 'committee' && committee ? 'committee' : 'sent';
    const cols = 'id,kind,name,note,class_name,subject,question_count,marks,seen_by,withdrawn,created_by,created_by_name,sent_at,password_hash';
    const rows = await all(`exam_papers?select=${cols}${box === 'sent' ? `&created_by=eq.${enc(user.id)}` : '&withdrawn=eq.false'}&order=sent_at.desc,id.desc`);
    const word = String(payload.search || '').trim().toLowerCase();
    const list = rows.map(r => paperCard(r, user)).filter(r => !word || [r.name, r.class_name, r.subject, r.created_by_name].join(' ').toLowerCase().includes(word));
    const page = Math.max(0, Number(payload.page) || 0);
    return { box, committee, total: list.length, page, papers: list.slice(page * 30, page * 30 + 30) };
  },

  // One paper with its questions, for its sender and the Exam Committee. payload: id, password (if it is locked; without
  // it only the paper's name comes back, with needs_password)
  async get_paper(payload, user) {
    const id = ids([payload.id])[0];
    const [row] = id ? await sb('teacher_staff', `exam_papers?id=eq.${id}&select=*`) : [];
    const mine = row && String(row.created_by) === user.id;
    if (!mayOpen(row, user, !mine && await isCommittee(user))) throw new HttpError('This paper is not open to you, or it was taken back.', 404);
    if (!mine && row.password_hash) {
      if (!payload.password) return { needs_password: true, paper: paperCard(row, user) };
      if (!mayTry(id, user.id)) throw new HttpError('Too many wrong passwords. Try again in 10 minutes.', 429);
      if (!(await unlocks(payload.password, row.password_hash))) {
        const left = wrongTry(id, user.id);
        throw new HttpError(left ? `Wrong password. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Wrong password. Try again in 10 minutes.', 403);
      }
      rightTry(id, user.id);
    }
    if (!mine && !(row.seen_by || []).some(s => s.id === user.id)) {
      row.seen_by = [...(row.seen_by || []), { id: user.id, name: user.name, at: new Date().toISOString() }];
      await sb('teacher_staff', `exam_papers?id=eq.${id}`, { method: 'PATCH', body: { seen_by: row.seen_by } });
    }
    return { paper: { ...paperCard(row, user), questions: row.questions } };
  },

  // Set, change or remove (empty) the password of a paper I sent. payload: id, password
  async lock_paper(payload, user) {
    const id = ids([payload.id])[0], weak = payload.password ? passwordProblem(payload.password) : '';
    if (weak) throw new HttpError(weak);
    const rows = id ? await sb('teacher_staff', `exam_papers?id=eq.${id}&created_by=eq.${enc(user.id)}`, { method: 'PATCH', body: { password_hash: payload.password ? await lockWith(payload.password) : null } }) : [];
    if (!rows.length) throw new HttpError('You can only lock a paper you sent.', 403);
    return { locked: !!payload.password };
  },

  // Take a sent paper back: the committee can no longer open it. payload: id
  async withdraw_paper(payload, user) {
    const id = ids([payload.id])[0];
    const rows = id ? await sb('teacher_staff', `exam_papers?id=eq.${id}&created_by=eq.${enc(user.id)}`, { method: 'PATCH', body: { withdrawn: true } }) : [];
    if (!rows.length) throw new HttpError('You can only take back a paper you sent.', 403);
    return { withdrawn: true };
  },

  // The school's own numbers for one board pattern (Admin, Cord, VP). payload: id, pattern (null = back to the board's)
  async save_written_pattern(payload, user) {
    if (!user.patterns) throw new HttpError('Only Admin, Cord or VP can change the school pattern.', 403);
    const base = W.PATTERNS.find(p => p.id === payload.id);
    if (!base) throw new HttpError('Choose a pattern.');
    const value = { ...(await savedPatterns()) };
    if (payload.pattern) { const { cq, sq, format } = W.cleanPattern(payload.pattern, base); value[base.id] = { cq, sq, format }; } else delete value[base.id];
    await sb('teacher_staff', 'system_settings?on_conflict=key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: { key: PATTERN_KEY, value } });
    return { patterns: value };
  },
};

async function _POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ result: 'error', message: 'Bad request.' }, { status: 400 }); }
  const { action, payload, user_id } = body || {};
  if (!Object.prototype.hasOwnProperty.call(actions, action)) return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 400 });
  try {
    const user = await loadUser(user_id);
    if (user.readOnly && !READ_ACTIONS.has(action)) throw new HttpError(READ_ONLY_MESSAGE, 403);
    return NextResponse.json({ result: 'success', ...(await actions[action](payload || {}, user)) });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ result: 'error', message: e.message }, { status: e.status });
    console.error('written-bank', action, e);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}

export const POST = guarded(_POST);
