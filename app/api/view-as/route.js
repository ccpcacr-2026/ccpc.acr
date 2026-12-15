import { NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { signViewAs } from '../../../lib/viewas-token.mjs';

// ── "View as a user" (Admin only) ────────────────────────────────────────
// Lets an Admin open the portal as one chosen staff member or student, to check
// what that person sees and to set things up for them. Rules:
//  * The caller proves they are an Admin with their own id AND password, checked
//    here on every request (the portal's other routes only trust a typed id,
//    which is not enough for something this powerful).
//  * Every session is written to public.view_as_log (who, whose account, when,
//    whether editing was switched on). Nothing is ever deleted from it here.
//  * A person's password / PIN is never sent to the browser.
//  * Staff: returns the same session object a normal sign-in returns.
//    Students: returns a 3-minute signed ticket for the student portal to exchange.

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const STUDENT_URL = (process.env.STUDENT_PORTAL_URL || 'https://ccpc.portal.getinstigen.com').replace(/\/$/, '');

const enc = encodeURIComponent;
const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
const safeLike = q => clip(q, 40).replace(/[^\p{L}\p{N} ._@-]/gu, '').trim();
const sha = v => createHash('sha256').update(String(v)).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));

class Refusal extends Error {}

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

// Too many wrong passwords from one admin id: slow down guessing.
const fails = new Map();
function throttled(id) {
  const f = fails.get(id);
  if (f && f.until > Date.now()) return true;
  return false;
}
function failed(id) {
  const f = fails.get(id) || { n: 0, until: 0 };
  f.n += 1;
  if (f.n >= 5) { f.until = Date.now() + 10 * 60 * 1000; f.n = 0; }
  fails.set(id, f);
}

async function authAdmin(body) {
  const id = clip(body.admin_id, 60).trim();
  const pass = String(body.admin_password || '').trim();
  if (!id || !pass) throw new Refusal('Please sign in again.');
  if (throttled(id)) throw new Refusal('Too many wrong attempts. Try again in a few minutes.');
  const rows = await sb(`app_users?user_id=eq.${enc(id)}&select=user_id,password,role,email`, { schema: 'teacher_staff' });
  const u = Array.isArray(rows) ? rows[0] : null;
  const roles = u ? String(u.role || '').split(',').map(r => r.trim()) : [];
  if (!u || !same(u.password, pass) || !roles.includes('Admin')) { failed(id); throw new Refusal('Admin access required.'); }
  return u.user_id;
}

const ACTIONS = {
  // People the Admin may open the portal as.
  async search(p) {
    const s = safeLike(p.q);
    if (s.length < 2) return { items: [] };
    if (p.portal === 'student') {
      const rows = await sb(`students_data?or=(student_name.ilike.*${enc(s)}*,student_id.eq.${enc(s)})&select=student_id,student_name,class,section,roll&limit=12`, { schema: 'student' });
      return { items: (rows || []).map(r => ({
        id: r.student_id, name: r.student_name,
        detail: ['Student', r.class && 'Class ' + r.class, r.section, r.roll && 'Roll ' + r.roll].filter(Boolean).join(' · '),
      })) };
    }
    const profiles = await sb(`users_profile?or=(full_name.ilike.*${enc(s)}*,teacher_id.eq.${enc(s)})&select=teacher_id,full_name&limit=12`, { schema: 'teacher_staff' });
    const ids = (profiles || []).map(r => r.teacher_id).filter(Boolean);
    if (!ids.length) return { items: [] };
    const users = await sb(`app_users?user_id=in.(${ids.map(enc).join(',')})&select=user_id,role`, { schema: 'teacher_staff' });
    const roleOf = new Map((users || []).map(u => [u.user_id, u.role]));
    // Only people who actually have a portal account can be viewed.
    return { items: (profiles || []).filter(r => roleOf.has(r.teacher_id)).map(r => ({
      id: r.teacher_id, name: r.full_name, detail: String(roleOf.get(r.teacher_id) || '').split(',').map(x => x.trim()).filter(Boolean).join(', '),
    })) };
  },

  async start(p, admin) {
    const target = clip(p.target_id, 60).trim();
    const mode = p.mode === 'edit' ? 'edit' : 'view';
    if (!target) throw new Refusal('Choose a person first.');
    if (p.portal === 'student') {
      const rows = await sb(`students_data?student_id=eq.${enc(target)}&select=student_id,student_name&limit=1`, { schema: 'student' });
      const s = Array.isArray(rows) ? rows[0] : null;
      if (!s) throw new Refusal('That student was not found.');
      const [log] = await sb('view_as_log', { method: 'POST', prefer: 'return=representation', body: { admin_id: admin, target_id: s.student_id, target_portal: 'student', target_name: s.student_name, mode, edit_at: mode === 'edit' ? new Date().toISOString() : null } });
      const ticket = signViewAs({ student: s.student_id, admin, mode, log: log.id });
      return { portal: 'student', url: `${STUDENT_URL}/?viewas=${ticket}`, log_id: log.id, name: s.student_name };
    }
    if (target === admin) throw new Refusal('That is your own account.');
    const rows = await sb(`app_users?user_id=eq.${enc(target)}&select=user_id,email,phone,role`, { schema: 'teacher_staff' });
    const u = Array.isArray(rows) ? rows[0] : null;
    if (!u) throw new Refusal('That person has no portal account.');
    const roles = String(u.role || '').split(',').map(r => r.trim()).filter(Boolean);
    // Same shape a normal sign-in returns -- without the password.
    const session = { success: true, user_id: u.user_id, role: roles[0], roles, email: u.email, phone: u.phone || '' };
    let name = u.user_id;
    let prof = await sb(`users_profile?select=*&email=eq.${enc(u.email || '')}`, { schema: 'teacher_staff' });
    if (!Array.isArray(prof) || !prof.length) prof = await sb(`users_profile?select=*&teacher_id=eq.${enc(u.user_id)}`, { schema: 'teacher_staff' });
    if (Array.isArray(prof) && prof[0]) {
      name = prof[0].full_name || name;
      if (roles.some(r => ['Teacher', 'Staff'].includes(r))) session.profile = prof[0];
    }
    const [log] = await sb('view_as_log', { method: 'POST', prefer: 'return=representation', body: { admin_id: admin, target_id: u.user_id, target_portal: 'staff', target_name: name, mode, edit_at: mode === 'edit' ? new Date().toISOString() : null } });
    return { portal: 'staff', session, log_id: log.id, name };
  },

  // Switch a running session to editing (the Admin confirmed it on screen).
  async edit(p, admin) {
    const id = parseInt(p.log_id, 10);
    const rows = await sb(`view_as_log?id=eq.${id}&admin_id=eq.${enc(admin)}&ended_at=is.null&select=id,target_id,target_portal`);
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) throw new Refusal('That session has already ended.');
    await sb(`view_as_log?id=eq.${id}`, { method: 'PATCH', prefer: 'return=minimal', body: { mode: 'edit', edit_at: new Date().toISOString() } });
    if (row.target_portal === 'student') {
      const ticket = signViewAs({ student: row.target_id, admin, mode: 'edit', log: id });
      return { ticket };
    }
    return {};
  },

  async end(p, admin) {
    const id = parseInt(p.log_id, 10);
    if (!Number.isFinite(id)) return {};
    await sb(`view_as_log?id=eq.${id}&admin_id=eq.${enc(admin)}&ended_at=is.null`, { method: 'PATCH', prefer: 'return=minimal', body: { ended_at: new Date().toISOString() } });
    return {};
  },

  async history() {
    const rows = await sb('view_as_log?select=*&order=started_at.desc&limit=15');
    return { items: rows || [] };
  },
};

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ result: 'error', message: 'Bad request' }, { status: 400 }); }
  const fn = ACTIONS[body.action];
  if (!fn) return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 400 });
  try {
    const admin = await authAdmin(body);
    const out = await fn(body, admin);
    return NextResponse.json({ result: 'success', ...out }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    if (e instanceof Refusal) return NextResponse.json({ result: 'error', message: e.message }, { status: 200 });
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 200 });
  }
}
