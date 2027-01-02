// NCTB Books: the book links of both portals (teacher_staff.nctb_books, the newest row that is not undone).
// Everyone signed in reads the list. An Admin renews it from nctb.gov.bd with one button, or takes the last renewal back.
import { NextResponse } from 'next/server';
import { sessionFrom, signInRequired, forbidden, unavailable } from '../../../lib/staff-session.mjs';
import { collect } from '../../../lib/nctb-books.mjs';

export const dynamic = 'force-dynamic';

async function db(path, { method = 'GET', body } = {}) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method, cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': 'teacher_staff', 'Content-Profile': 'teacher_staff', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} failed: ${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
const saved = limit => db(`nctb_books?undone=is.false&order=id.desc&limit=${limit}&select=id,year,source_url,books,sessions,report,saved_at,checked_at`);

// One renewal at a time. It takes about half a minute, so it runs by itself and the page asks how far it is.
let job = null;
async function renew(link, who) {
  const mine = job = { running: true, step: 'Starting', percent: 0, at: Date.now() };
  try {
    const [now] = await saved(1);
    if (!now) throw new Error('no saved list');
    const got = await collect({ current: now, link, step: (step, percent) => Object.assign(mine, { step, percent }) });
    const same = JSON.stringify([got.year, got.books, got.sessions]) === JSON.stringify([now.year, now.books, now.sessions]);
    if (same) await db(`nctb_books?id=eq.${now.id}`, { method: 'PATCH', body: { checked_at: new Date().toISOString() } });
    else await db('nctb_books', { method: 'POST', body: { year: got.year, source_url: got.source_url, books: got.books, sessions: got.sessions, report: got.report, saved_by: who } });
    Object.assign(mine, { running: false, percent: 100, done: { year: got.year, same, ...got.report } });
  } catch (e) {
    if (!e.friendly) console.error('[nctb-books]', e);
    Object.assign(mine, { running: false, error: e.friendly ? e.message : 'The books could not be updated. Nothing was changed. Please try again later.' });
  }
}

export async function POST(request) {
  let session;
  try { session = await sessionFrom(request); } catch (e) { console.error('[staff-session]', e.message); return unavailable(); }
  if (!session) return signInRequired();
  const body = (await request.json().catch(() => null)) || {};
  const ok = data => NextResponse.json({ result: 'success', ...data });
  try {
    if (body.action === 'list') {
      const rows = await saved(2), now = rows[0];
      return ok({
        manage: session.isAdmin, year: now?.year, books: now?.books || null, sessions: now?.sessions || {},
        ...(session.isAdmin ? { source_url: now?.source_url, checked_at: now?.checked_at, can_undo: rows.length > 1, before: rows[1]?.year, running: !!job?.running } : {}),
      });
    }
    if (!session.isAdmin) return forbidden('Only an Admin can update the books.');
    if (body.action === 'status') return ok({ job });
    if (body.action === 'update_books') {
      if (!job?.running || Date.now() - job.at > 10 * 60e3) renew(String(body.link || '').trim().slice(0, 600), session.id);
      return ok({ job });
    }
    if (body.action === 'undo_books') {
      if (job?.running) return NextResponse.json({ result: 'error', message: 'The books are being updated. Wait until it finishes.' });
      const rows = await saved(2);
      if (rows.length < 2) return NextResponse.json({ result: 'error', message: 'There is nothing to undo.' });
      await db(`nctb_books?id=eq.${rows[0].id}`, { method: 'PATCH', body: { undone: true } });
      return ok({ year: rows[1].year });
    }
    return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 404 });
  } catch (e) {
    console.error('[api/nctb-books]', e);
    return NextResponse.json({ result: 'error', message: 'Could not do that. Please try again.' }, { status: 500 });
  }
}
