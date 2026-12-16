// Who has what on each School/College Setup screen. Anyone signed in may ask for their own levels;
// only an Admin may see the whole list or change it. The rules themselves are in lib/setup-access.mjs.
import { NextResponse } from 'next/server';
import { sessionFrom, signInRequired, forbidden, unavailable } from '../../../lib/staff-session.mjs';
import { grantable, levelsOf, loadGrants, saveGrant, LEVELS } from '../../../lib/setup-access.mjs';

async function staff(query) {
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${query}`, {
    cache: 'no-store',
    headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, 'Accept-Profile': 'teacher_staff' },
  });
  if (!res.ok) throw new Error(`staff lookup failed: ${res.status}`);
  const rows = await res.json();
  return Array.isArray(rows) ? rows : [];
}

async function everyone(grants) {
  const [users, profiles] = await Promise.all([
    staff('app_users?select=user_id,role&order=user_id.asc'),
    staff('users_profile?select=teacher_id,full_name,designation'),
  ]);
  const byId = new Map(profiles.map(p => [String(p.teacher_id), p]));
  return {
    grants,
    people: users.map(u => {
      const p = byId.get(String(u.user_id)) || {};
      return { id: String(u.user_id), name: p.full_name || '', designation: p.designation || '', role: u.role || '' };
    }),
  };
}

export async function POST(request) {
  let session;
  try { session = await sessionFrom(request); } catch (e) { console.error('[staff-session]', e.message); return unavailable(); }
  if (!session) return signInRequired();
  const body = (await request.json().catch(() => null)) || {};
  const ok = data => NextResponse.json({ result: 'success', ...data });
  try {
    if (body.action === 'mine') {
      // An Admin may ask for somebody else's levels ("View as user").
      const id = session.isAdmin && body.user_id ? String(body.user_id) : session.id;
      return ok({ levels: levelsOf(await loadGrants(), id) });
    }
    if (!session.isAdmin) return forbidden('Only an Admin can decide who opens a setup screen.');
    if (body.action === 'list') return ok(await everyone(await loadGrants(true)));
    if (body.action === 'set') {
      const item = String(body.item || ''), person = String(body.person || ''), level = String(body.level || '');
      if (!grantable(item)) return forbidden('Access to this screen cannot be given from here.');
      if (level && !LEVELS.includes(level)) return forbidden('Choose View, View & edit, or No access.');
      if (level) {
        const [row] = await staff(`app_users?user_id=eq.${encodeURIComponent(person)}&select=user_id`);
        if (!row) return forbidden('That person has no staff account.');
      }
      return ok({ grants: await saveGrant(item, person, level) });
    }
    return forbidden('Unknown action.');
  } catch (e) {
    console.error('[api/setup-access]', e);
    return NextResponse.json({ result: 'error', message: 'Could not do that just now. Try again in a moment.' }, { status: 500 });
  }
}
