// The only way in to the Routine Plotter container. Every request is checked against the signed
// ticket cookie and the person's access as it stands now, then passed on with their role.
import { COOKIE, UPSTREAM, readTicket, levelFor, upstreamToken } from '../../../lib/routine-plotter.mjs';

export const dynamic = 'force-dynamic';

const PASS = ['content-type', 'content-disposition', 'content-security-policy', 'cache-control', 'x-content-type-options', 'referrer-policy'];
const seen = new Map(); // userId -> { at, level }, so one page load is not twenty lookups

const plain = (status, message) => new Response(JSON.stringify({ ok: false, error: message }), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

async function handle(request, { params }) {
  const userId = readTicket(request.cookies.get(COOKIE)?.value);
  if (!userId) return plain(401, 'Your session has ended. Open Routine Plotter from the portal menu again.');
  try {
    let hit = seen.get(userId);
    if (!hit || Date.now() - hit.at > 15e3) { hit = { at: Date.now(), level: await levelFor(userId) }; seen.set(userId, hit); }
    if (!hit.level) return plain(403, 'You do not have access to the Routine Plotter.');

    const parts = (await params).path || [];
    if (parts.some(p => p === '..' || p === '.')) return plain(404, 'Not found.');
    const path = parts.join('/') === 'index.html' ? '' : parts.map(encodeURIComponent).join('/');

    const headers = { 'X-Routine-Token': await upstreamToken(), 'X-Routine-Role': hit.level === 'edit' ? 'editor' : 'viewer' };
    for (const h of ['content-type', 'x-routine-plotter']) { const v = request.headers.get(h); if (v) headers[h] = v; }
    const res = await fetch(`${UPSTREAM()}/${path}${new URL(request.url).search}`, {
      method: request.method, headers, cache: 'no-store', redirect: 'manual',
      body: request.method === 'POST' ? await request.arrayBuffer() : undefined,
    });
    const out = new Headers();
    for (const h of PASS) { const v = res.headers.get(h); if (v) out.set(h, v); }
    return new Response(res.body, { status: res.status, headers: out });
  } catch (e) {
    console.error('[routine-plotter]', e.message);
    return plain(502, 'The Routine Plotter is not running just now. Try again in a minute.');
  }
}

export const GET = handle;
export const POST = handle;
