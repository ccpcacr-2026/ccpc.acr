// Value of the day (staff): everyone signed in reads it; Admin / VP / Cord / Principal keep the list.
import { NextResponse } from 'next/server';
import { sessionFrom, signInRequired, forbidden, unavailable } from '../../../lib/staff-session.mjs';

export const dynamic = 'force-dynamic';

const MANAGERS = ['Admin', 'VP', 'Cord', 'Principal', 'School Cord', 'College Cord', 'Honours Cord'];

async function db(path, { method = 'GET', body, prefer } = {}) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method, cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': 'teacher_staff', 'Content-Profile': 'teacher_staff', 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} failed: ${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
const today = () => db('rpc/todays_value', { method: 'POST', body: {} });
const list = () => db('institution_values?select=id,position,title,title_bn,detail&order=position.asc,id.asc&limit=2000');
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const clean = r => ({ title: clip(r.title, 200) || clip(r.title_bn, 200), title_bn: clip(r.title_bn, 200), detail: clip(r.detail, 4000) });

export async function POST(request) {
  let session;
  try { session = await sessionFrom(request); } catch (e) { console.error('[staff-session]', e.message); return unavailable(); }
  if (!session) return signInRequired();
  const body = (await request.json().catch(() => null)) || {};
  const manage = session.has(MANAGERS);
  const ok = data => NextResponse.json({ result: 'success', ...data });
  const bad = message => NextResponse.json({ result: 'error', message });
  try {
    if (body.action === 'today') return ok({ value: await today(), manage });
    if (!manage) return forbidden('Only an Admin, the Principal, VP or a Coordinator can change the values.');
    if (body.action === 'list') return ok({ values: await list() });
    if (body.action === 'save') {
      const row = clean(body);
      if (!row.title) return bad('Write the value first.');
      let position = Math.round(Number(body.position));
      if (!Number.isFinite(position) || position < 1) {
        const last = await db('institution_values?select=position&order=position.desc&limit=1');
        position = (last[0]?.position || 0) + 1;
      }
      const data = { ...row, position, updated_at: new Date().toISOString() };
      if (body.id) await db(`institution_values?id=eq.${Number(body.id)}`, { method: 'PATCH', body: data });
      else await db('institution_values', { method: 'POST', body: { ...data, created_by: session.id } });
      return ok({ values: await list() });
    }
    if (body.action === 'remove') {
      await db(`institution_values?id=eq.${Number(body.id)}`, { method: 'DELETE' });
      return ok({ values: await list() });
    }
    if (body.action === 'import') {
      const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 1000);
      const old = await list();
      const base = body.mode === 'append' ? (old.length ? old[old.length - 1].position : 0) : 0;
      // the file's serial decides the order; rows without one keep the order of the file
      const data = rows.map((r, i) => ({ ...clean(r), serial: Number(r.serial) || i + 1, i })).filter(r => r.title)
        .sort((a, b) => a.serial - b.serial || a.i - b.i)
        .map(({ serial, i, ...r }, n) => ({ ...r, position: base + n + 1, created_by: session.id }));
      if (!data.length) return bad('No values were found in the file.');
      await db('institution_values', { method: 'POST', body: data });
      // the new list is saved before the old one is removed
      if (body.mode !== 'append' && old.length) await db(`institution_values?id=in.(${old.map(x => x.id).join(',')})`, { method: 'DELETE' });
      return ok({ values: await list(), added: data.length });
    }
    if (body.action === 'use_today') {
      const now = await today();
      if (!now || now.upcoming) return bad('Today is not a working day.');
      const [v] = await db(`institution_values?id=eq.${Number(body.id)}&select=id,position`);
      if (!v) return bad('That value is no longer in the list.');
      await db('institution_value_days?on_conflict=value_date', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { value_date: now.today, value_id: v.id, position: v.position } });
      return ok({ value: await today() });
    }
    return bad('Unknown action.');
  } catch (e) {
    console.error('[api/daily-value]', e);
    return NextResponse.json({ result: 'error', message: 'Could not do that just now. Try again in a moment.' }, { status: 500 });
  }
}
