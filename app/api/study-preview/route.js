import { NextResponse } from 'next/server';
import { guarded, sessionFrom } from '../../../lib/staff-session.mjs';
import { signViewAs } from '../../../lib/viewas-token.mjs';

// "See the Study Zone as a student": every signed-in teacher and the Principal can open the student portal's
// Study Zone as one chosen student, to check what that student really sees (flashcards, material, learning paths,
// quizzes, challenges, XP, shop). View only, Study Zone only, nothing is saved and nothing counts as the student's
// study time. Every opening is written to public.view_as_log under the teacher's own id, next to the Admin
// "View as user" sessions. The student portal enforces the limits: the ticket carries scope "study", which
// swaps the student's pass for a Study-Zone-only, read-only one (ccpc-students lib/quiz-token.mjs).

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const STUDENT_URL = (process.env.STUDENT_PORTAL_URL || 'https://ccpc.portal.getinstigen.com').replace(/\/$/, '');

const enc = encodeURIComponent;
const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
const safeLike = q => clip(q, 40).replace(/[^\p{L}\p{N} ._@-]/gu, '').trim();

async function sb(path, { method = 'GET', body, schema, prefer } = {}) {
  const headers = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' };
  if (schema) headers[method === 'GET' ? 'Accept-Profile' : 'Content-Profile'] = schema;
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!res.ok) throw new Error((json && (json.message || json.error)) || `Database error ${res.status}`);
  return json;
}

class Refusal extends Error {}

const ACTIONS = {
  // Students to pick from: name or id, with class, section and roll so the right one is easy to tell apart.
  async search(p) {
    const s = safeLike(p.q);
    if (s.length < 2) return { items: [] };
    const rows = await sb(`students_data?or=(student_name.ilike.*${enc(s)}*,student_id.eq.${enc(s)})&select=student_id,student_name,class,section,roll&order=class.asc,section.asc,roll.asc&limit=15`, { schema: 'student' });
    return { items: (rows || []).map(r => ({
      id: r.student_id, name: r.student_name,
      detail: ['Class ' + (r.class || '?'), r.section, r.roll && 'Roll ' + r.roll].filter(Boolean).join(' · '),
    })) };
  },

  // Students of one class, for picking without typing.
  async roster(p) {
    const cls = clip(p.class_name, 40).trim();
    if (!cls) return { items: [] };
    const sec = clip(p.section, 20).trim();
    const rows = await sb(`students_data?class=eq.${enc(cls)}${sec ? `&section=eq.${enc(sec)}` : ''}&select=student_id,student_name,class,section,roll&order=section.asc,roll.asc&limit=200`, { schema: 'student' });
    return { items: (rows || []).map(r => ({ id: r.student_id, name: r.student_name, detail: ['Class ' + r.class, r.section, r.roll && 'Roll ' + r.roll].filter(Boolean).join(' · ') })) };
  },

  async classes() {
    const rows = await sb('students_data?select=class,section&limit=10000', { schema: 'student' });
    const seen = new Set();
    const out = [];
    for (const r of rows || []) {
      const key = `${r.class}||${r.section || ''}`;
      if (!r.class || seen.has(key)) continue;
      seen.add(key);
      out.push({ class_name: r.class, section: r.section || '' });
    }
    return { items: out };
  },

  async start(p, staffId) {
    const target = clip(p.target_id, 60).trim();
    if (!target) throw new Refusal('Choose a student first.');
    const rows = await sb(`students_data?student_id=eq.${enc(target)}&select=student_id,student_name&limit=1`, { schema: 'student' });
    const s = Array.isArray(rows) ? rows[0] : null;
    if (!s) throw new Refusal('That student was not found.');
    const [log] = await sb('view_as_log', { method: 'POST', prefer: 'return=representation', body: { admin_id: staffId, target_id: s.student_id, target_portal: 'student', target_name: `${s.student_name} (Study Zone preview)`, mode: 'view', edit_at: null } });
    const ticket = signViewAs({ student: s.student_id, admin: staffId, mode: 'view', log: log.id, scope: 'study' });
    return { url: `${STUDENT_URL}/?viewas=${ticket}`, log_id: log.id, name: s.student_name };
  },
};

async function _POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ result: 'error', message: 'Bad request' }, { status: 400 }); }
  const fn = ACTIONS[body.action];
  if (!fn) return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 400 });
  try {
    // guarded() has already checked the sign-in; the person is taken from the pass, not from the body.
    const who = await sessionFrom(req);
    const out = await fn(body, who ? who.id : '');
    return NextResponse.json({ result: 'success', ...out }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    if (e instanceof Refusal) return NextResponse.json({ result: 'error', message: e.message }, { status: 200 });
    console.error('study-preview', body.action, e && e.message);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 200 });
  }
}

export const POST = guarded(_POST);
