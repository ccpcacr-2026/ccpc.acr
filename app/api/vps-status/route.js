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

// Who was active in the last 5 minutes: staff (each open portal writes app_users.last_active
// every 2 minutes) and students (each signed-in student portal checks in to
// student.portal_presence every 2 minutes). Names are looked up only when the Admin has
// the details box open. A missing table or a hiccup gives null, never an error.
async function read(path, profile) {
  if (!SB_URL || !SB_KEY) return null;
  try {
    const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': profile },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return Array.isArray(rows) ? rows : null;
  } catch { return null; }
}

const inList = ids => ids.map(id => encodeURIComponent(`"${String(id).replace(/["\\]/g, '')}"`)).join(',');

async function onlineNow(withNames) {
  const since = encodeURIComponent(new Date(Date.now() - 5 * 60 * 1000).toISOString());
  const [staffRows, studentRows] = await Promise.all([
    read(`app_users?last_active=gte.${since}&select=user_id&order=last_active.desc&limit=1000`, 'teacher_staff'),
    read(`portal_presence?last_seen_at=gte.${since}&select=student_id&order=last_seen_at.desc&limit=1000`, 'student'),
  ]);
  const out = { staff: staffRows && staffRows.length, students: studentRows && studentRows.length };
  if (!withNames) return out;

  const staffIds = (staffRows || []).map(r => r.user_id).slice(0, 100);
  const studentIds = (studentRows || []).map(r => r.student_id).slice(0, 100);
  const [profiles, pupils] = await Promise.all([
    staffIds.length ? read(`users_profile?teacher_id=in.(${inList(staffIds)})&select=teacher_id,full_name,designation`, 'teacher_staff') : [],
    studentIds.length ? read(`students_data?student_id=in.(${inList(studentIds)})&select=student_id,student_name,class,section,roll`, 'student') : [],
  ]);
  const byStaff = new Map((profiles || []).map(p => [String(p.teacher_id), p]));
  const byPupil = new Map((pupils || []).map(p => [String(p.student_id), p]));
  out.staff_list = staffIds.map(id => {
    const p = byStaff.get(String(id)) || {};
    return { id: String(id), name: p.full_name || String(id), info: p.designation || '' };
  });
  out.student_list = studentIds.map(id => {
    const p = byPupil.get(String(id)) || {};
    return { id: 'student:' + id, name: p.student_name || String(id), info: [p.class, p.section, p.roll && `Roll ${p.roll}`].filter(Boolean).join(' · ') };
  });
  return out;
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
    online: await onlineNow(body.names === true),
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export const POST = guarded(_POST);
