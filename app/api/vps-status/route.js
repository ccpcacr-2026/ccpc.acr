import { guarded } from '../../../lib/staff-session.mjs';
import { NextResponse } from 'next/server';
import fs from 'fs';
import os from 'os';

// ── Server (VPS) status for the top bar ──────────────────────────────────
// Read-only numbers about the machine this app runs on: memory, swap, disk,
// load and uptime. A Docker container sees the host's /proc/meminfo,
// /proc/loadavg and /proc/uptime, and statfs('/') of its overlay filesystem
// reports the host disk, so no host access, Docker socket or backup-agent
// change is needed. Admin-only (same role check as every admin route here,
// re-verified on each request, never trusted from the browser). Returns only
// numbers -- no paths, container names, tokens or environment.

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;

async function isAdmin(userId) {
  if (!userId || !SB_URL || !SB_KEY) return false;
  try {
    const res = await fetch(`${SB_URL}/rest/v1/app_users?user_id=eq.${encodeURIComponent(userId)}&select=role`, {
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'teacher_staff' },
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const rows = await res.json();
    const role = Array.isArray(rows) && rows[0] ? rows[0].role : '';
    return String(role || '').split(',').map(r => r.trim()).includes('Admin');
  } catch { return false; }
}

const readText = p => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };

function memory() {
  const kb = {};
  for (const line of readText('/proc/meminfo').split('\n')) {
    const m = /^(\w+):\s+(\d+)/.exec(line);
    if (m) kb[m[1]] = Number(m[2]);
  }
  // Outside Linux (a developer's own computer) fall back to what Node knows.
  const total = (kb.MemTotal || os.totalmem() / 1024) * 1024;
  const avail = (kb.MemAvailable !== undefined ? kb.MemAvailable * 1024 : os.freemem());
  return {
    total, available: avail, used: total - avail,
    swap_total: (kb.SwapTotal || 0) * 1024,
    swap_used: ((kb.SwapTotal || 0) - (kb.SwapFree || 0)) * 1024,
  };
}

function disk() {
  try {
    const s = fs.statfsSync('/');
    const total = s.blocks * s.bsize;
    const free = s.bavail * s.bsize;
    return { total, free, used: total - free };
  } catch { return null; }
}

function load() {
  const parts = readText('/proc/loadavg').split(/\s+/).slice(0, 3).map(Number);
  const l = parts.length === 3 && parts.every(Number.isFinite) ? parts : os.loadavg();
  return { one: l[0], five: l[1], fifteen: l[2], cpus: os.cpus().length || 1 };
}

function uptime() {
  const s = parseFloat(readText('/proc/uptime').split(/\s+/)[0]);
  return Number.isFinite(s) ? s : os.uptime();
}

// How many people were active in the last 5 minutes: staff (each open portal writes
// app_users.last_active every 2 minutes) and students (each signed-in student portal
// checks in to student.portal_presence every 2 minutes). Counts only: no names or ids
// leave the server. A missing table or a hiccup gives null, never an error.
async function countSince(table, column, profile) {
  if (!SB_URL || !SB_KEY) return null;
  try {
    const since = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const res = await fetch(`${SB_URL}/rest/v1/${table}?${column}=gte.${encodeURIComponent(since)}&select=${column}`, {
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': profile, Prefer: 'count=exact', Range: '0-0' },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const m = /\/(\d+)$/.exec(res.headers.get('content-range') || '');
    return m ? Number(m[1]) : null;
  } catch { return null; }
}

async function _POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ result: 'error', message: 'Bad request' }, { status: 400 }); }
  if (!(await isAdmin(String(body.user_id || '')))) {
    return NextResponse.json({ result: 'error', message: 'Admin access required.' }, { status: 403 });
  }
  return NextResponse.json({
    result: 'success',
    at: Date.now(),
    memory: memory(),
    disk: disk(),
    load: load(),
    uptime: uptime(),
    online: await Promise.all([
      countSince('app_users', 'last_active', 'teacher_staff'),
      countSince('portal_presence', 'last_seen_at', 'student'),
    ]).then(([staff, students]) => ({ staff, students })),
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export const POST = guarded(_POST);
