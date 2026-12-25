// Who may use the Routine Plotter module, and how the portal talks to its container.
// 'edit' = look and change, 'view' = look only, null = no access.
// Switched OFF by default: nobody (Admin included) can open it until an Admin turns it on in the
// module's access settings (system_settings key routine_plotter_enabled).
//   Admin ................................. edit
//   picked by an Admin in the module ...... the level chosen (stored in system_settings)
//   member of a committee named "Routine" . edit
import crypto from 'node:crypto';
import { rolesOf } from './staff-session.mjs';

export const LEVELS = ['view', 'edit'];
export const COOKIE = 'ccpc_rp';
export const UPSTREAM = () => (process.env.ROUTINE_PLOTTER_URL || 'http://routine-plotter:8080').replace(/\/+$/, '');

async function db(path, init = {}, profile = 'teacher_staff') {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init, cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': profile, 'Content-Profile': profile, ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`routine plotter lookup failed: ${res.status}`);
  return res.status === 204 || init.method === 'POST' ? null : res.json();
}

export async function loadPicked() {
  const rows = await db('system_settings?key=eq.routine_plotter_access&select=value');
  return (rows[0] && rows[0].value) || {};
}

export async function savePicked(userId, level) {
  const all = { ...(await loadPicked()) };
  if (LEVELS.includes(level)) all[userId] = level; else delete all[userId];
  await db('system_settings?on_conflict=key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ key: 'routine_plotter_access', value: all }),
  });
  return all;
}

export async function isEnabled() {
  const rows = await db('system_settings?key=eq.routine_plotter_enabled&select=value');
  return !!rows[0] && rows[0].value === true;
}

export async function saveEnabled(on) {
  await db('system_settings?on_conflict=key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ key: 'routine_plotter_enabled', value: on === true }),
  });
  return on === true;
}

export async function committeeMembers() {
  const rows = await db('committee_groups?or=(committee_name.ilike.*routine*,sub_committee.ilike.*routine*)&select=committee_name,status,members_list,closed_at');
  const ids = new Set();
  for (const c of rows) {
    if (c.closed_at || /closed|archiv/i.test(c.status || '')) continue;
    for (const m of Array.isArray(c.members_list) ? c.members_list : []) if (m && m.user_id) ids.add(String(m.user_id));
  }
  return ids;
}

export async function levelFor(userId) {
  const roles = await rolesOf(userId);
  if (!roles || !(await isEnabled())) return null;
  if (roles.includes('Admin')) return 'edit';
  const [picked, members] = await Promise.all([loadPicked(), committeeMembers()]);
  if (members.has(String(userId))) return 'edit';
  return LEVELS.includes(picked[userId]) ? picked[userId] : null;
}

// The frame cannot send the sign-in header, so opening the module hands it a short-lived signed cookie.
const sign = s => crypto.createHmac('sha256', crypto.createHash('sha256').update('ccpc-routine-plotter:' + process.env.SUPABASE_SERVICE_KEY).digest()).update(s).digest('base64url');
export const TICKET_SECONDS = 12 * 3600;

export function makeTicket(userId) {
  const body = `${Buffer.from(String(userId)).toString('base64url')}.${Math.floor(Date.now() / 1000) + TICKET_SECONDS}`;
  return `${body}.${sign(body)}`;
}

export function readTicket(value) {
  const [id, exp, mac] = String(value || '').split('.');
  if (!mac) return null;
  const want = Buffer.from(sign(`${id}.${exp}`)), got = Buffer.from(mac);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  return Number(exp) > Date.now() / 1000 ? Buffer.from(id, 'base64url').toString() : null;
}

let secret = null;
export async function upstreamToken() {
  if (secret && Date.now() - secret.at < 5 * 60e3) return secret.value;
  const rows = await db('service_secrets?key=eq.routine_plotter_token&select=value');
  secret = { at: Date.now(), value: (rows[0] && rows[0].value) || '' };
  return secret.value;
}
