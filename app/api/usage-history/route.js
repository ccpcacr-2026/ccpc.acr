// Usage history (who used a portal, from when to when). Super Admin only, checked from the signed session.
import { NextResponse } from 'next/server';
import { sessionFrom, signInRequired, forbidden, unavailable } from '../../../lib/staff-session.mjs';
import { isSuperAdmin } from '../../../lib/super-admin.mjs';

export const dynamic = 'force-dynamic';

const PAGE = 1000, MOST = 50000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function rpc(fn, args, order) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const out = [];
  while (out.length < MOST) {
    const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/${fn}?order=${order}&limit=${PAGE}&offset=${out.length}`, {
      method: 'POST', cache: 'no-store', body: JSON.stringify(args),
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Content-Profile': 'teacher_staff' },
    });
    if (!res.ok) throw new Error(`${fn} failed: ${res.status}`);
    const rows = await res.json();
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export async function POST(request) {
  let session, body;
  try { session = await sessionFrom(request); } catch (e) { console.error('[usage-history]', e.message); return unavailable(); }
  if (!session) return signInRequired();
  if (!isSuperAdmin(session.id)) return forbidden('Only the Super Admin can see usage history.');
  try { body = await request.json(); } catch { return NextResponse.json({ result: 'error', message: 'Bad request' }, { status: 400 }); }
  const { action, kind, from, to, person } = body || {};
  if (!['staff', 'student'].includes(kind) || !DAY.test(from) || !DAY.test(to)) {
    return NextResponse.json({ result: 'error', message: 'Choose a valid period.' }, { status: 400 });
  }
  // Dates are Bangladesh days; "to" includes the whole day.
  const args = { p_kind: kind, p_from: `${from}T00:00:00+06:00`, p_to: new Date(Date.parse(`${to}T00:00:00+06:00`) + 86400000).toISOString() };
  try {
    let rows;
    if (action === 'summary') rows = await rpc('usage_summary', args, 'last_at.desc,user_id');
    else if (action === 'person' && person) rows = await rpc('usage_rows', { ...args, p_user: String(person) }, 'started_at.desc');
    else if (action === 'all') rows = await rpc('usage_rows', args, 'started_at.desc,user_id');
    else return NextResponse.json({ result: 'error', message: 'Bad request' }, { status: 400 });
    return NextResponse.json({ result: 'success', rows, cut: rows.length >= MOST }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[usage-history]', e.message);
    return unavailable();
  }
}
