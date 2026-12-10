import { NextResponse } from 'next/server';
import { levelFor } from '../../../lib/xp-core.mjs';

// Teacher XP. The database works the points out from the teacher's own records
// (teacher_staff.xp_entries in migration_study_xp.sql); nothing here adds points
// except the active-time ping, which the database limits to one minute a minute.

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;

async function sb(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      'Accept-Profile': 'teacher_staff',
      'Content-Profile': 'teacher_staff',
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database error ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const fail = (message, status = 400) => NextResponse.json({ result: 'error', message }, { status });

// Same trust model as the rest of this app's admin routes: the client sends
// user_id and the roles are read from the database.
export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return fail('Bad request.'); }
  const { action, payload = {}, user_id } = body || {};
  if (action !== 'ping' && action !== 'get_xp') return fail('Unknown action.');
  if (!user_id) return fail('Please sign in again.', 401);
  try {
    if (action === 'ping') {
      await sb('rpc/xp_ping', { method: 'POST', body: { p_user: String(user_id) } });
      return NextResponse.json({ result: 'success' });
    }
    const target = String(payload.teacher_id || user_id);
    if (target !== String(user_id)) {
      const [viewer] = await sb(`app_users?user_id=eq.${encodeURIComponent(user_id)}&select=role`);
      const roles = String(viewer?.role || '').split(',').map(r => r.trim());
      if (!roles.some(r => r === 'Admin' || r === 'VP')) return fail('You can only see your own XP.', 403);
    }
    const xp = await sb('rpc/xp_summary', { method: 'POST', body: { p_user: target } });
    return NextResponse.json({ result: 'success', ...xp, level: levelFor(xp.total, 'teacher') });
  } catch (e) {
    console.error('xp', action, e);
    return fail('XP is not available right now.', 500);
  }
}
