// Who is calling the staff API. Login hands out a signed token; every staff route checks it here.
// The token travels in the X-CCPC-Session header (not a cookie: the Android app shows this site in a
// cross-site iframe). It carries a fingerprint of the password, so changing the password ends it.
import crypto from 'node:crypto';
import { decide, runGranted } from './setup-access.mjs';

const TTL_SECONDS = 30 * 24 * 3600;
const HEADER = 'x-ccpc-session';

const key = () => {
  const secret = process.env.SUPABASE_SERVICE_KEY;
  if (!secret) throw new Error('SUPABASE_SERVICE_KEY is not set');
  return crypto.createHash('sha256').update('ccpc-staff-session:v1:' + secret).digest();
};
const mac = s => crypto.createHmac('sha256', key()).update(s).digest('base64url');
const fingerprint = password => mac('pw:' + String(password ?? '').trim()).slice(0, 16);

const cache = new Map(); // user_id -> { at, value }
async function account(userId, fresh = false) {
  const hit = cache.get(userId);
  if (!fresh && hit && Date.now() - hit.at < 30e3) return hit.value;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/app_users?user_id=eq.${encodeURIComponent(userId)}&select=user_id,role,password,email`, {
    cache: 'no-store',
    headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, 'Accept-Profile': 'teacher_staff' },
  });
  if (!res.ok) throw new Error(`account lookup failed: ${res.status}`);
  const rows = await res.json();
  const row = Array.isArray(rows) ? rows[0] : null;
  const value = row ? {
    id: String(row.user_id),
    email: String(row.email || ''),
    roles: String(row.role || '').split(',').map(r => r.trim()).filter(Boolean),
    fp: fingerprint(row.password),
  } : null;
  if (cache.size > 5000) cache.clear();
  cache.set(userId, { at: Date.now(), value });
  return value;
}

export async function rolesOf(userId) {
  const a = await account(String(userId), true);
  return a ? a.roles : null;
}

export async function issueToken(userId) {
  const a = await account(String(userId), true);
  if (!a) return null;
  const body = `${Buffer.from(a.id).toString('base64url')}.${Math.floor(Date.now() / 1000) + TTL_SECONDS}.${a.fp}`;
  return `${body}.${mac(body)}`;
}

/** { id, roles, isAdmin, has(roles) } for a valid token, otherwise null. */
export async function sessionFrom(request) {
  const token = request.headers.get(HEADER) || '';
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const body = parts.slice(0, 3).join('.');
  const given = Buffer.from(parts[3]), want = Buffer.from(mac(body));
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return null;
  if (!(Number(parts[1]) > Date.now() / 1000)) return null;
  const id = Buffer.from(parts[0], 'base64url').toString();
  let a = await account(id);
  if (!a || a.fp !== parts[2]) a = await account(id, true); // password may have changed a moment ago
  if (!a || a.fp !== parts[2]) return null;
  return { id: a.id, email: a.email, roles: a.roles, isAdmin: a.roles.includes('Admin'), has: list => a.roles.some(r => list.includes(r)) };
}

const json = (status, message, headers = {}) =>
  Response.json({ result: 'error', error: message, message }, { status, headers });
export const signInRequired = () => json(401, 'Please sign in again.', { 'x-ccpc-signin': '1' });
export const forbidden = (message = 'You do not have permission to do this.') => json(403, message);
export const unavailable = () => json(503, 'The server is busy. Try again in a moment.');

/**
 * Wrap a route handler: the caller must be signed in, and a user_id in the body must be their own
 * (Admin may pass another id, which is how "View as user" works).
 * exempt(body) -> true lets a request through untouched, for actions with their own authentication.
 */
export function guarded(handler, { exempt } = {}) {
  return async function (request, ctx) {
    let body = null;
    try { body = await request.clone().json(); } catch { /* the handler reports a bad body itself */ }
    if (exempt && exempt(body)) return handler(request, ctx);
    let s;
    try { s = await sessionFrom(request); } catch (e) { console.error('[staff-session]', e.message); return unavailable(); }
    if (!s) return signInRequired();
    const claimed = body && body.user_id;
    if (claimed != null && claimed !== '' && String(claimed).trim() !== s.id && !s.isAdmin) return forbidden();
    // Per-person access to setup screens (lib/setup-access.mjs).
    const route = new URL(request.url).pathname.replace(/^\/api\//, '').split('/')[0];
    let setup = null;
    try { setup = await decide(s, route, body && body.action); } catch (e) { console.error('[setup-access]', e.message); return unavailable(); }
    if (setup === 'grant') return runGranted(() => handler(request, ctx));
    if (setup) return forbidden(setup.deny);
    return handler(request, ctx);
  };
}
