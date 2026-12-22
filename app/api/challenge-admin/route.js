import { guarded } from '../../../lib/staff-session.mjs';
import { NextResponse } from 'next/server';
import * as Q from '../../../lib/quiz-core.mjs';
import * as C from '../../../lib/challenge-core.mjs';
import { settleChallenges, loadRules } from '../../../lib/challenge-settle.mjs';
import { isOverseer, READ_ONLY_MESSAGE } from '../../../lib/overseer.mjs';

// Challenge (Arena), teacher side: set up a round, watch the duels, crown the winner.
// The student side is in ccpc-students (/api/challenge). Rules both sides share:
// lib/challenge-core.mjs and lib/challenge-settle.mjs. Tables: migration_challenges.sql.

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const SEE_ALL_ROLES = ['Admin', 'Study Zone Admin', 'VP', 'Cord', 'Principal'];
// A Principal with no working role looks at everything and changes nothing (lib/overseer.mjs).
const READ_ACTIONS = new Set(['list_rounds', 'get_round', 'get_xp_rates']);
const THEMES = ['ocean', 'sunset', 'forest', 'galaxy', 'candy', 'ember'];
const enc = encodeURIComponent;
const nowIso = () => new Date().toISOString();

class HttpError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

async function sb(schema, path, { method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json',
      'Accept-Profile': schema, 'Content-Profile': schema,
      ...(method === 'GET' ? {} : { Prefer: prefer || 'return=representation' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error('challenge-admin database error', method, path.split('?')[0], res.status, text);
    throw new HttpError('Database error. Please try again.', 500);
  }
  return text ? JSON.parse(text) : [];
}
const sbStudent = (path, opts) => sb('student', path, opts);

async function loadUser(userId) {
  if (!userId) throw new HttpError('Please sign in again.', 401);
  const [rows, profile] = await Promise.all([
    sb('teacher_staff', `app_users?user_id=eq.${enc(userId)}&select=user_id,role,email`),
    sb('teacher_staff', `users_profile?teacher_id=eq.${enc(userId)}&select=full_name`),
  ]);
  const roles = String(rows[0]?.role || '').split(',').map(r => r.trim()).filter(Boolean);
  if (!rows[0] || !roles.length) throw new HttpError('You do not have access to challenges.', 403);
  return {
    id: rows[0].user_id,
    name: profile[0]?.full_name || rows[0].email || rows[0].user_id,
    isAdmin: roles.includes('Admin') || roles.includes('Study Zone Admin'),
    seesAll: roles.some(r => SEE_ALL_ROLES.includes(r)),
    readOnly: isOverseer(roles),
    bankAll: isOverseer(roles) || roles.some(r => r === 'Admin' || r === 'Study Zone Admin' || r === 'Cord' || r === 'VP'),
  };
}

const label = (v, n = 200) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, n);
const int = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return v === '' || v === null || v === undefined || !Number.isFinite(n) ? fallback : Math.min(max, Math.max(min, n));
};
const date = v => { const t = Q.toMs(v); return t === null ? null : new Date(t).toISOString(); };

function cleanAudience(a) {
  return {
    mode: 'sections',
    sections: (Array.isArray(a?.sections) ? a.sections : [])
      .map(s => ({ class: label(s?.class), section: String(s?.section ?? '').trim(), ...(label(s?.session) ? { session: label(s.session) } : {}) }))
      .filter(s => s.class).slice(0, 60),
    group: label(a?.group),
    session: label(a?.session),
    student_ids: [],
  };
}

const canManage = (round, user) => user.seesAll || round.created_by === user.id;

async function loadRound(id, user, { write = false } = {}) {
  const n = Number(id);
  const [round] = Number.isInteger(n) && n > 0 ? await sbStudent(`challenge_rounds?id=eq.${n}&select=*`) : [];
  if (!round) throw new HttpError('Round not found.', 404);
  if ((write || !user.seesAll) && !canManage(round, user)) throw new HttpError('This round belongs to another teacher.', 403);
  return round;
}

// What a question needs to keep in the round's pool: the same fields a quiz snapshot holds.
const FIELDS = ['class_name', 'subject', 'chapter', 'topic', 'type', 'text', 'image', 'media', 'options', 'correct', 'marks', 'explanation', 'fixed_order', 'time_sec'];
const snapshotOf = row => ({ id: Q.newId('q'), bank_id: row.id, ...Object.fromEntries(FIELDS.map(k => [k, row[k] ?? null])), voided: false });

// Topics students can pick from: each topic with enough questions for one duel.
function topicsOf(questions, perDuel) {
  const groups = new Map();
  questions.forEach(q => {
    const name = label(q.topic) || label(q.chapter);
    if (!name) return;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(q.id);
  });
  return [...groups].map(([name, ids]) => ({ name, count: ids.length, question_ids: ids })).filter(t => t.count >= perDuel);
}

const summary = round => ({
  id: round.id, title: round.title, audience: round.audience, subject: round.subject, chapter: round.chapter, pick_mode: round.pick_mode,
  per_duel: round.per_duel, question_sec: round.question_sec, pair_hours: round.pair_hours, max_sent: round.max_sent, live: round.live, theme: round.theme,
  opens_at: round.opens_at, closes_at: round.closes_at, status: round.status, state: C.roundState(round, Date.now()), champions: round.champions,
  pool: (round.questions || []).length, topics: (round.topics || []).map(t => ({ name: t.name, count: t.count })),
  created_by: round.created_by, created_by_name: round.created_by_name, created_at: round.created_at,
});

async function settleRound(roundId) {
  const [rules, list] = await Promise.all([loadRules(sbStudent), sbStudent(`challenges?round_id=eq.${roundId}&select=*&order=id.asc`)]);
  return settleChallenges({ sb: sbStudent, challenges: list, rules });
}

function duelRow(c, total) {
  const done = c.status === 'done' || c.status === 'expired';
  return {
    id: c.id, challenger_id: c.challenger_id, opponent_id: c.opponent_id, challenger_name: c.challenger_name, opponent_name: c.opponent_name,
    class: c.class, section: c.section, topic: c.topic, status: c.status, live: c.live, created_at: c.created_at, expires_at: c.expires_at, decided_at: c.decided_at,
    winner_id: c.winner_id, draw: c.draw, reason: c.reason, questions: total,
    // Scores stay sealed until the duel is decided.
    result: done ? Object.fromEntries(Object.entries(c.result || {}).filter(([k]) => k !== '_pay')) : null,
  };
}

async function roundDetail(round) {
  const duels = await settleRound(round.id);
  const names = {};
  duels.forEach(c => { names[c.challenger_id] = c.challenger_name; names[c.opponent_id] = c.opponent_name; });
  const total = Math.min(round.per_duel, (round.questions || []).length);
  const board = C.standings(duels, names);
  // Flags need the attempts: only for decided duels.
  const flags = [];
  duels.filter(c => c.status === 'done').forEach(c => {
    const r = c.result || {};
    [c.challenger_id, c.opponent_id].forEach(id => {
      const x = r[id]; if (!x) return;
      if (x.answered < Math.ceil(total / 2)) flags.push({ duel_id: c.id, student_id: id, name: names[id], why: 'Answered fewer than half the questions' });
      else if (x.points === 0) flags.push({ duel_id: c.id, student_id: id, name: names[id], why: 'Scored zero' });
    });
  });
  return {
    round: { ...summary(round), questions: undefined },
    standings: board,
    champions: round.status === 'closed' ? round.champions : C.champion(board).map(r => ({ student_id: r.student_id, name: r.name, xp: r.xp })),
    duels: duels.map(c => duelRow(c, total)).sort((a, b) => b.id - a.id),
    flags,
    counts: duels.reduce((m, c) => { m[c.status] = (m[c.status] || 0) + 1; return m; }, {}),
  };
}

const ACTIONS = {
  async list_rounds(payload, user) {
    const mine = user.seesAll && payload.all ? '' : `&created_by=eq.${enc(user.id)}`;
    const rounds = await sbStudent(`challenge_rounds?select=*${mine}&order=id.desc&limit=200`);
    const ids = rounds.map(r => r.id);
    const duels = ids.length ? await sbStudent(`challenges?round_id=in.(${ids.join(',')})&select=round_id,status`) : [];
    return {
      can_see_all: user.seesAll,
      rounds: rounds.map(r => ({
        ...summary(r), questions: undefined,
        duels: duels.filter(d => d.round_id === r.id).reduce((m, d) => { m[d.status] = (m[d.status] || 0) + 1; return m; }, {}),
      })),
    };
  },

  async get_round(payload, user) {
    const round = await loadRound(payload.id, user);
    const detail = await roundDetail(round);
    // The pool for editing: the questions with their keys, only for those who manage it.
    if (canManage(round, user)) detail.pool = (round.questions || []).map(q => ({ id: q.id, bank_id: q.bank_id, text: q.text, topic: q.topic, chapter: q.chapter, subject: q.subject, class_name: q.class_name, image: q.image, options: q.options, correct: q.correct }));
    return detail;
  },

  async save_round(payload, user) {
    const input = payload.round || {};
    const existing = input.id ? await loadRound(input.id, user, { write: true }) : null;
    if (existing && existing.status === 'closed') throw new HttpError('This round is closed and cannot be edited.');
    const title = label(input.title);
    if (!title) throw new HttpError('Give the round a title.');
    const audience = cleanAudience(input.audience);
    if (!audience.sections.length) throw new HttpError('Choose the class and section that may play.');
    const perDuel = int(input.per_duel, 3, 30, C.DEFAULTS.per_duel);
    const pickMode = input.pick_mode === 'student' ? 'student' : 'system';

    // The pool: always read from the bank, never taken from the browser.
    let questions = existing ? existing.questions : [];
    const ids = [...new Set((Array.isArray(input.bank_ids) ? input.bank_ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 500);
    let skipped = 0;
    if (Array.isArray(input.bank_ids)) {
      const rows = ids.length ? await sb('teacher_staff', `qbank_questions?id=in.(${ids.join(',')})&archived=eq.false&select=*`) : [];
      const byId = new Map(rows.map(r => [r.id, r]));
      const kept = new Map((existing?.questions || []).map(q => [q.bank_id, q]));
      questions = [];
      ids.forEach(id => {
        const row = byId.get(id);
        if (!row || !(row.created_by === user.id || row.is_shared || user.bankAll || kept.has(id))) { skipped++; return; }
        if (Q.validateQuestion(row)) { skipped++; return; }
        questions.push(kept.get(id) || snapshotOf(row));
      });
    }
    if (questions.length < perDuel) throw new HttpError(`The pool has ${questions.length} usable question${questions.length === 1 ? '' : 's'}, but one duel uses ${perDuel}. Add more questions (twice as many is better, so duels differ).`);
    const topics = topicsOf(questions, perDuel);
    if (pickMode === 'student' && !topics.length) throw new HttpError(`No topic has ${perDuel} or more questions, so students would have nothing to pick. Add questions to a topic, or let the system choose.`);

    const closes = date(input.closes_at);
    if (!closes) throw new HttpError('Set the date the round closes.');
    const opens = date(input.opens_at);
    if (opens && Date.parse(opens) >= Date.parse(closes)) throw new HttpError('The round must close after it opens.');
    if (!existing && Date.parse(closes) <= Date.now()) throw new HttpError('The closing date has already passed.');

    const first = questions[0] || {};
    const row = {
      title, audience,
      subject: label(input.subject) || first.subject || '', chapter: label(input.chapter) || '',
      pick_mode: pickMode, topics, questions, bank_ids: questions.map(q => q.bank_id).filter(Boolean),
      per_duel: perDuel, question_sec: int(input.question_sec, 5, 300, C.DEFAULTS.question_sec),
      pair_hours: int(input.pair_hours, 1, 720, C.DEFAULTS.pair_hours), max_sent: int(input.max_sent, 1, 50, C.DEFAULTS.max_sent),
      live: input.live !== false, theme: THEMES.includes(input.theme) ? input.theme : 'ocean',
      opens_at: opens, closes_at: closes,
      status: input.publish === false ? 'draft' : (existing && existing.status !== 'draft' ? existing.status : 'open'),
      updated_at: nowIso(),
    };
    const [saved] = existing
      ? await sbStudent(`challenge_rounds?id=eq.${existing.id}`, { method: 'PATCH', body: row })
      : await sbStudent('challenge_rounds', { method: 'POST', body: { ...row, created_by: user.id, created_by_name: user.name } });
    return { round: { ...summary(saved), questions: undefined }, skipped, topics: topics.length };
  },

  async set_round_status(payload, user) {
    const round = await loadRound(payload.id, user, { write: true });
    const status = payload.status;
    if (!['draft', 'open', 'paused', 'closed'].includes(status)) throw new HttpError('Unknown status.');
    if (round.status === 'closed' && status !== 'closed') throw new HttpError('A closed round cannot be reopened. Make a new round.');
    const patch = { status, updated_at: nowIso() };
    if (status === 'closed') {
      // Settle everything, then crown the ultimate winner(s): the most challenge XP.
      const duels = await settleRound(round.id);
      // Open duels end with the round.
      for (const c of duels.filter(d => d.status === 'pending' || d.status === 'accepted')) {
        await sbStudent(`challenges?id=eq.${c.id}&status=in.(pending,accepted)`, { method: 'PATCH', body: { expires_at: nowIso() } });
      }
      const final = await settleRound(round.id);
      const names = {};
      final.forEach(c => { names[c.challenger_id] = c.challenger_name; names[c.opponent_id] = c.opponent_name; });
      patch.champions = C.champion(C.standings(final, names)).map(r => ({ student_id: r.student_id, name: r.name, xp: r.xp, wins: r.wins }));
      patch.closed_at = nowIso();
    }
    const [saved] = await sbStudent(`challenge_rounds?id=eq.${round.id}`, { method: 'PATCH', body: patch });
    return { round: { ...summary(saved), questions: undefined } };
  },

  async extend_round(payload, user) {
    const round = await loadRound(payload.id, user, { write: true });
    const closes = date(payload.closes_at);
    if (!closes || Date.parse(closes) <= Date.now()) throw new HttpError('Choose a closing date in the future.');
    if (round.status === 'closed') throw new HttpError('This round is closed.');
    const old = round.closes_at;
    const [saved] = await sbStudent(`challenge_rounds?id=eq.${round.id}`, { method: 'PATCH', body: { closes_at: closes, updated_at: nowIso() } });
    // Duels that were cut short by the old closing date get the new one.
    if (old) await sbStudent(`challenges?round_id=eq.${round.id}&status=in.(pending,accepted)&expires_at=eq.${enc(old)}`, { method: 'PATCH', body: { expires_at: closes } });
    return { round: { ...summary(saved), questions: undefined } };
  },

  async cancel_duel(payload, user) {
    const [duel] = await sbStudent(`challenges?id=eq.${Number(payload.id) || 0}&select=*`);
    if (!duel) throw new HttpError('Duel not found.', 404);
    await loadRound(duel.round_id, user, { write: true });
    if (['done', 'cancelled'].includes(duel.status)) throw new HttpError(duel.status === 'done' ? 'A finished duel cannot be cancelled.' : 'Already cancelled.');
    await sbStudent(`challenges?id=eq.${duel.id}&status=in.(pending,accepted,declined,expired)`, { method: 'PATCH', body: { status: 'cancelled', decided_at: nowIso(), paid: true, reason: 'Cancelled by the teacher.' } });
    if (duel.quiz_id) await sbStudent(`quizzes?id=eq.${duel.quiz_id}`, { method: 'PATCH', body: { status: 'closed', closed_at: nowIso() } });
    return { ok: true };
  },

  async delete_round(payload, user) {
    const round = await loadRound(payload.id, user, { write: true });
    const duels = await sbStudent(`challenges?round_id=eq.${round.id}&select=id,status,quiz_id`);
    if (duels.some(d => d.status === 'done') && !user.isAdmin) throw new HttpError('Students have already earned XP in this round. Close it instead, or ask an admin to delete it.', 403);
    const quizIds = duels.map(d => d.quiz_id).filter(Boolean);
    await sbStudent(`challenges?round_id=eq.${round.id}`, { method: 'DELETE' });
    if (quizIds.length) await sbStudent(`quizzes?id=in.(${quizIds.join(',')})&kind=eq.duel`, { method: 'DELETE' });
    await sbStudent(`challenge_rounds?id=eq.${round.id}`, { method: 'DELETE' });
    return { ok: true };
  },

  async get_xp_rates() {
    const rates = C.xpRates(await loadRules(sbStudent));
    return { play: rates.play.xp, win: rates.win.xp, teacher: rates.teacher.xp };
  },
};

async function _POST(request) {
  try {
    const { action, payload = {}, user_id } = await request.json();
    const handler = Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : null;
    if (!handler) throw new HttpError('Unknown action.', 404);
    const user = await loadUser(user_id);
    if (user.readOnly && !READ_ACTIONS.has(action)) throw new HttpError(READ_ONLY_MESSAGE, 403);
    const out = await handler(payload, user);
    return NextResponse.json({ result: 'success', ...out });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ result: 'error', message: err.message }, { status: err.status });
    console.error('challenge-admin error', err);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}

export const POST = guarded(_POST);
