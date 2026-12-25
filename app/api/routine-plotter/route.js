// Routine Plotter module: ask for your own access, open the module, and (Admin) pick people.
import { NextResponse } from 'next/server';
import { sessionFrom, signInRequired, forbidden, unavailable } from '../../../lib/staff-session.mjs';
import { COOKIE, TICKET_SECONDS, LEVELS, levelFor, isEnabled, saveEnabled, loadPicked, savePicked, committeeMembers, makeTicket } from '../../../lib/routine-plotter.mjs';

export const dynamic = 'force-dynamic';

async function staff(query) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${query}`, {
    cache: 'no-store', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': 'teacher_staff' },
  });
  if (!res.ok) throw new Error(`staff lookup failed: ${res.status}`);
  return res.json();
}

async function people() {
  const [users, profiles, picked, members, enabled] = await Promise.all([

    staff('app_users?select=user_id&order=user_id.asc&limit=1000'),
    staff('users_profile?select=teacher_id,full_name,designation&limit=1000'),
    loadPicked(), committeeMembers(), isEnabled(),
  ]);
  const byId = new Map(profiles.map(p => [String(p.teacher_id), p]));
  return {
    enabled, picked, committee: [...members],
    people: users.map(u => {
      const p = byId.get(String(u.user_id)) || {};
      return { id: String(u.user_id), name: p.full_name || '', designation: p.designation || '' };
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
    // An Admin may look as somebody else ("View as user").
    const id = session.isAdmin && body.user_id ? String(body.user_id) : session.id;
    if (body.action === 'mine' || body.action === 'open') {
      const level = await levelFor(id);
      // "manage": a signed-in Admin always gets the settings, also while the module is off.
      const manage = session.isAdmin && id === session.id;
      if (body.action === 'mine') return ok({ level, manage });
      if (!level && manage) return ok({ level: null, manage });
      if (!level) return forbidden('You do not have access to the Routine Plotter. Ask an Admin.');
      const res = ok({ level, manage });
      res.headers.append('Set-Cookie', `${COOKIE}=${makeTicket(id)}; Path=/routine-plotter; Max-Age=${TICKET_SECONDS}; HttpOnly; Secure; SameSite=None; Partitioned`);
      return res;
    }
    if (!session.isAdmin) return forbidden('Only an Admin can decide who uses the Routine Plotter.');
    if (body.action === 'list') return ok(await people());
    if (body.action === 'enable') return ok({ enabled: await saveEnabled(body.on === true) });
    if (body.action === 'set') {
      const person = String(body.person || ''), level = String(body.level || '');
      if (level && !LEVELS.includes(level)) return forbidden('Choose View, or View & edit.');
      if (level) {
        const [row] = await staff(`app_users?user_id=eq.${encodeURIComponent(person)}&select=user_id`);
        if (!row) return forbidden('That person has no staff account.');
      }
      return ok({ picked: await savePicked(person, level) });
    }
    return forbidden('Unknown action.');
  } catch (e) {
    console.error('[api/routine-plotter]', e);
    return NextResponse.json({ result: 'error', message: 'Could not do that just now. Try again in a moment.' }, { status: 500 });
  }
}
