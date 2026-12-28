import { guarded } from '../../../lib/staff-session.mjs';
import { setupGranted } from '../../../lib/setup-access.mjs';
import { computeResultGroups } from '../../../lib/result-groups.mjs';
import { parseTabulation, tabulationSheet, studentsFromResult, versionFromId } from '../../../lib/tabulation.mjs';
import { assignIds, idPrefix } from '../../../lib/student-id.mjs';
import { aggregateRecords, aggregateSubjects } from '../../../lib/aggregate.mjs';
import { NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { parseTimetableCsv, buildClassRoutine, buildPersonalRoutine, buildPersonalRoutineInline, buildAllInlineRoutines } from '@/lib/timetable-parser';
import { cleanClassTimes } from '@/lib/class-times.mjs';
import { planPairing } from '@/lib/device-pairing.mjs';
import { readSheets, planPromotion } from '../../../lib/promotion.mjs';

// Needed for the GET (bus-log cron) handler at the bottom of this file —
// it reads a fresh request header every invocation, so it must never be
// statically cached/optimized away. Same reasoning vortibd-cron/route.js
// already uses this exact declaration for.
export const dynamic = 'force-dynamic';

// ── Student Portal Admin (relocated from ccpc-students' own admin panel) ────
// This route re-implements, verbatim in logic, the admin-only actions that
// used to live in ccpc-students/app/api/portal/route.js. It targets the SAME
// Supabase project (wugeppgvmcmsnetksies) but the `student` schema, via
// Accept-Profile/Content-Profile headers — same project, same env vars this
// app already has, just a different schema than ccpc-teachers' own `teacher_staff`.
//
// Auth model: no separate admin login. The caller sends their OWN
// ccpc-teachers user_id (the one they already logged in with); every request
// is re-verified fresh against teacher_staff.app_users for the 'Admin' role, same
// pattern as _isCordOrAdmin() in ccpc-teachers' own /api/exec.
//
// NOT ported: manual_attendance_entry / bulk_attendance_import — grepped the
// entire ccpc-students frontend and found no caller for either action (their
// only UI, showManualAttendanceForm/showBulkAttendanceImport, is never
// invoked from any button) — nothing to relocate for unreachable code.
//
// Also NOT ported: set_student_pin and the self-service reset_pin action.
// Both are meant to be called by a logged-in STUDENT (from their own
// Personal Hub / the login screen's "Forgot PIN?"), but every action on this
// route requires an admin user_id (_isAdmin below) — a student calling
// through here would just get 403'd, so there's no reachable path to them.
// admin_reset_pin (an admin clearing a student's PIN) IS ported below, since
// that's a real admin action.

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;

// Text columns in students_data sensible as a shared-secret login password —
// see the matching comment in ccpc-students' route.js for the full
// reasoning (excludes categorical/shared columns like gender/house/blood
// that many students share the exact same value for).
const LOGIN_PASSWORD_CANDIDATES = ['phone_number', 'father_phone', 'mother_phone', 'fathers_name', 'mothers_name', 'nick_name', 'student_name'];

const GP_PROD_URL  = 'https://bluebird.grameenphone.com/alo-paas';
const GP_STAGE_URL = 'https://bluebird.grameenphone.com/alo-paas-stage';

async function sb(path, method = 'GET', body = null, extra = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      Prefer: method === 'POST' ? 'return=representation' : 'return=minimal',
      'Accept-Profile': 'student',
      'Content-Profile': 'student',
      ...extra,
    },
    ...(body !== null ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) return { error: text };
  return text ? JSON.parse(text) : null;
}

// ── Bus tracker live-viewer presence ─────────────────────────────────────
// One row per browser tab currently viewing the live map (shared count
// across the student and teacher portals — same bus_tracker_presence table,
// same 'student' schema as portal_settings). No cron: every get_bus_data
// call upserts its own heartbeat, prunes anything not refreshed in 90s
// (the real client poll is every ~15s — public/js/bus-tracking.js's
// busUpdateInterval — so 90s is a generous margin, not literally "3x"
// anything; a stale comment here used to claim a 30s poll), and counts
// what's left. Never lets a presence hiccup break the bus data itself.
// `label` is a client-supplied display string ("Name (Role)") stored
// alongside the heartbeat purely so an Admin can see WHO is watching, not
// just a count — convenience display, not an access-control surface, so
// it's trusted as-is rather than resolved server-side from user_id.
//
// The self-upsert and the stale-prune are independent of each other —
// run them together instead of one-after-another (this endpoint gets
// polled every ~15s per open tab, so shaving round-trips here matters;
// see the identical fix + its full rationale in ccpc-students' own
// app/api/portal/route.js, which accounted for the bulk of a Vercel
// Fluid-Compute usage pause this was found while diagnosing).
async function _trackPresence(trackerId, label) {
  if (!trackerId || typeof trackerId !== 'string') return { count: 0, watchers: [] };
  try {
    const id = trackerId.slice(0, 64);
    const nowIso = new Date().toISOString();
    const cutoffIso = new Date(Date.now() - 90000).toISOString();
    await Promise.all([
      sb('bus_tracker_presence?on_conflict=tracker_id', 'POST',
        { tracker_id: id, last_seen_at: nowIso, label: String(label || '').slice(0, 120) || null },
        { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      sb(`bus_tracker_presence?last_seen_at=lt.${encodeURIComponent(cutoffIso)}`, 'DELETE'),
    ]);
    const live = await sb('bus_tracker_presence?select=tracker_id,label,last_seen_at&order=last_seen_at.desc');
    const rows = Array.isArray(live) ? live : [];
    return { count: rows.length, watchers: rows.map(r => ({ label: r.label || 'Viewer', lastSeen: r.last_seen_at })) };
  } catch (_) {
    return { count: 0, watchers: [] };
  }
}

// Short-lived cache for the GP bus-location fetch — see the identical
// helper (and its full rationale) in ccpc-students' app/api/portal/
// route.js.
let _busDataCache = { key: '', data: null, expiresAt: 0 };
async function _getCachedBusLocations(creds, imeiList) {
  const key = (creds.api_key || '') + '|' + imeiList.join(',');
  const now = Date.now();
  if (_busDataCache.key === key && _busDataCache.expiresAt > now) return _busDataCache.data;
  const items = await queryGPLocations(creds, imeiList);
  _busDataCache = { key, data: items, expiresAt: now + 8000 };
  return items;
}

// PostgREST silently caps ANY select at this project's configured max_rows
// (3000) regardless of an explicit &limit= in the querystring — confirmed
// live: students_data has 3913 rows, and a plain `&limit=10000` GET was
// still only ever returning 3000 of them (whichever 3000 happened to come
// back first, with no guaranteed order), so entire classes could be
// partially or fully missing from any admin view built this way. Fetches
// in Range-paginated pages instead of trusting a single request to return
// everything past that cap.
// Roll numbers live in a text column, so the database sorts them as text
// ("10" before "2"). Every roster is re-sorted with this instead.
function _rollCompare(a, b) {
  const x = String((a && a.roll) ?? '').trim(), y = String((b && b.roll) ?? '').trim();
  if (x === y) return String((a && a.student_name) || '').localeCompare(String((b && b.student_name) || ''));
  if (x === '') return 1;
  if (y === '') return -1;
  return x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' });
}
function _sortByRoll(rows) { return Array.isArray(rows) ? rows.slice().sort(_rollCompare) : rows; }
function _sortByRollInPlace(rows) { if (Array.isArray(rows)) rows.sort(_rollCompare); return rows; }

async function sbAllRows(path) {
  const PAGE = 3000;
  let all = [];
  let offset = 0;
  while (true) {
    const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
      headers: {
        apikey: SB_KEY,
        Authorization: `Bearer ${SB_KEY}`,
        'Accept-Profile': 'student',
        Range: `${offset}-${offset + PAGE - 1}`,
      },
    });
    if (!res.ok) return { error: await res.text() };
    const page = await res.json();
    if (!Array.isArray(page)) return { error: 'Unexpected response shape' };
    all = all.concat(page);
    if (page.length < PAGE) break;
    offset += PAGE;
  }
  return all;
}

// Shared by both ESP32 fleets (student.device_health for NFC terminals,
// student.p10_display_devices for the LED displays) — each heartbeats a
// human-readable status string like "[V:1.0.7] [NM:attendance_esp32_t_
// display_modular] [2026-09-02 11:13:29] Act: Boot | Peer: NotInit |
// Sync: N/A | Temp: 53.3C | Up: 0d 0h 0m | In/Out: 53/38 | V: 4.84V |
// FS: 0.2/9.9MB | Q: 0" instead of separate columns. The THIRD bracketed
// value is this status line's own timestamp (set fresh on every heartbeat)
// — used for "last seen" instead of the row's created_at, which a Prefer:
// resolution=merge-duplicates upsert does not necessarily refresh on every
// conflict (only columns actually present in the upsert body get merged).
// rows may be {error} instead of an array (e.g. the p10_display_devices
// SELECT grant not applied yet) — degrades to an empty list with the error
// attached rather than failing the whole caller.
// The newest command sent to each unit, so the card can say whether the unit has taken it.
async function _attachLastCommands(devices) {
  const rows = await sb('device_commands?select=device_name,command,status,created_at&order=created_at.desc&limit=200');
  if (!Array.isArray(rows)) return;
  devices.forEach(d => { d.last_command = rows.find(r => r.device_name === d.device_hash) || null; });
}

function _decodeDeviceHealthList(rows, opts) {
  if (!Array.isArray(rows)) return { devices: [], error: (opts && opts.error) || (rows && rows.error) || null };
  const seen = new Set();
  const devices = [];
  rows.forEach(r => {
    const key = r.device_hash || `legacy-${r.id}`;
    if (seen.has(key)) return; // rows are newest-first; first hit per hash wins
    seen.add(key);
    const status = String(r.status || '');
    const num = re => { const m = status.match(re); return m ? Number(m[1]) : null; };
    const str = re => { const m = status.match(re); return m ? m[1] : null; };
    const lastSeenStr = str(/\[(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})\]/);
    const lastSeen = lastSeenStr ? new Date(lastSeenStr.replace(' ', 'T') + 'Z') : (r.created_at ? new Date(r.created_at) : null);
    const minutesAgo = lastSeen ? Math.round((Date.now() - lastSeen.getTime()) / 60000) : null;
    // Every column on the row, as-is (the UI shows the full row, not a
    // curated subset) plus the fields parsed out of the packed status
    // string for convenience — parsed fields never overwrite a real column
    // of the same name (status_ prefix keeps them distinct from raw_status).
    devices.push({
      ...r,
      raw_status: status,
      status_firmware_version: str(/\[V:([\d.]+)\]/),
      status_temp_c: num(/Temp:\s*([\d.]+)C/),
      status_battery_v: num(/\sV:\s*([\d.]+)V/),
      status_uptime: (str(/Up:\s*([^|]+)/) || '').trim() || null,
      status_in_out: str(/In\/Out:\s*(\d+\/\d+)/),
      status_queue: num(/Q:\s*(\d+)/),
      // Present whenever the device itself is reporting a sync failure (e.g.
      // "Err: A-1:connection refused") — the device can still be online and
      // counting real taps locally while every upload attempt fails, which
      // otherwise only shows up buried inside the truncated raw_status line.
      status_error: (str(/Err:\s*([^|]+)/) || '').trim() || null,
      last_seen: lastSeen ? lastSeen.toISOString() : null,
      minutes_ago: minutesAgo,
      offline: minutesAgo == null || minutesAgo > 20,
    });
  });
  return { devices, error: null };
}

// Same shape as sb(), scoped to the `teacher_staff` schema instead — used
// by Payroll/Leave Management, whose tables live alongside users_profile etc.
async function sbTeacher(path, method = 'GET', body = null) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      Prefer: method === 'POST' ? 'return=representation' : 'return=minimal',
      'Accept-Profile': 'teacher_staff',
      'Content-Profile': 'teacher_staff',
    },
    ...(body !== null ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) return { error: text };
  return text ? JSON.parse(text) : null;
}

// Same shape as sb()/sbTeacher(), scoped to the `exam` schema — Term/Class/
// Subject/Component/Exam Pattern/Exam/Entry-Sheet/Marks setup all live there
// (kept out of `student` so the exam-rebuild tables aren't mixed in with the
// student roster tables). `extraHeaders` lets a caller opt into upsert
// semantics (`Prefer: resolution=merge-duplicates`) for exam_marks' atomic
// save without forcing that header on every other exam-schema write.
async function sbExam(path, method = 'GET', body = null, extraHeaders = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      Prefer: method === 'POST' ? 'return=representation' : 'return=minimal',
      'Accept-Profile': 'exam',
      'Content-Profile': 'exam',
      ...extraHeaders,
    },
    ...(body !== null ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) return { error: text };
  return text ? JSON.parse(text) : null;
}

// Same as sbAllRows() but scoped to the `exam` schema — used by the
// Timetable feature's timetable_cells reads, which can run well past
// PostgREST's default row cap for a school-sized upload.
async function sbExamAllRows(path) {
  const PAGE = 3000;
  let all = [];
  let offset = 0;
  while (true) {
    const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'exam', Range: `${offset}-${offset + PAGE - 1}` },
    });
    if (!res.ok) return { error: await res.text() };
    const page = await res.json();
    if (!Array.isArray(page)) return { error: 'Unexpected response shape' };
    all = all.concat(page);
    if (page.length < PAGE) break;
    offset += PAGE;
  }
  return all;
}

// Part 9: cross-schema read/write into the Inventory module's rooms/
// buildings tables -- the portal-wide Rooms registry this module's new Seat
// Plan feature shares with Admission's own Rooms tab and Inventory Admin
// itself. Self-contained copy of app/api/inventory-admin/route.js's own
// sbInventory() (no shared import, matching this repo's convention).
async function sbInventory(path, method = 'GET', body = null, extraHeaders = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      ...(method !== 'GET' ? { Prefer: 'return=representation' } : {}),
      'Accept-Profile': 'inventory',
      'Content-Profile': 'inventory',
      ...extraHeaders,
    },
    ...(body !== null ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) return { error: text };
  return text ? JSON.parse(text) : null;
}
function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// Read-only window into the `accounts` schema, so a fee head can be linked
// to the real income ledger it posts to (see sync_fee_types_from_ledgers).
// Deliberately GET-only — Accounts owns its own writes via
// app/api/accounts-admin/route.js; this route only ever reads from it.
async function sbAccountsRead(path) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'accounts' },
  });
  const text = await res.text();
  if (!res.ok) return { error: text };
  return text ? JSON.parse(text) : null;
}

// The columns of the office's fee sheet, in sheet order: the three
// admission-cycle events, then the twelve monthly columns. Mirrored by
// FEE_CYCLES in _src/app.js — keep the two in step.
const FEE_CYCLES = [
  'Admission', 'Re-admission', 'Form Fillup',
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
// Cohort dimensions a chart row can be scoped by. Null/'' on a row means
// "any" for that dimension, so a row with every one null is a school-wide
// default and one with all of them set is as specific as a cohort row gets.
// `student_group` is students_data."group" (the reserved word is why the
// column is renamed here); student_category is Civil / Army / Retired
// Army / Defense / Teacher-Staff Child, which fees genuinely differ by.
const FEE_SCOPE_COLS = ['class', 'section', 'student_group', 'version', 'shift', 'session', 'student_category'];

// ── Shortname resolution for the staff-directory search ─────────────────────
// Shortnames aren't a DB column anywhere — they only exist in the routine
// Google Sheet's "Logged in info" tab (Full Name ↔ NAME IN SHORT), same
// source /api/exec's getRoutineDirectory reads. Local copies of the CSV
// fetch/parse helpers, matching the project's accepted cross-route
// duplication (ccpc-students carries its own copy too).
// This staff-directory search has no section (School/College/Honours)
// concept of its own — always reads the 'school' section's configured
// routine sheet (teacher_staff.system_settings, key routine_section_config,
// same table exec/route.js's _getRoutineSectionConfig uses), falling back
// to the original hardcoded sheet if nothing's been configured yet in
// System > Routine Settings. sb()'s extra-headers param crosses into the
// 'teacher_staff' schema for this one read — everything else in this file
// stays 'student'.
const ROUTINE_SHEET_ID_FALLBACK = '11l3oc1mpbR8UerpDxCatzuhcBNqkbdNzWzOTiPPdKgk';

async function _schoolRoutineSheetId() {
  try {
    const rows = await sb('system_settings?key=eq.routine_section_config', 'GET', null, { 'Accept-Profile': 'teacher_staff' });
    const cfg = (!rows?.error && rows[0] && rows[0].value && rows[0].value.school) || {};
    const raw = String(cfg.routineSheetUrl || '').trim();
    const idMatch = raw.match(/\/d\/([a-zA-Z0-9_-]+)/);
    return idMatch ? idMatch[1] : (raw || ROUTINE_SHEET_ID_FALLBACK);
  } catch { return ROUTINE_SHEET_ID_FALLBACK; }
}

function _parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function _normalizeName(name) {
  return String(name || '').toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
}

// normalized full_name -> shortname. Best-effort: any failure returns an
// empty map so the staff directory still works, just without shortnames.
async function _shortnameByName() {
  try {
    const sheetId = await _schoolRoutineSheetId();
    const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('Logged in info')}&_=${Date.now()}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
    if (!res.ok) return {};
    const rows = _parseCsv(await res.text());
    const header = rows[0] || [];
    const fnIdx = header.findIndex(h => String(h).trim() === 'Full Name');
    const snIdx = header.findIndex(h => String(h).trim() === 'NAME IN SHORT');
    if (fnIdx < 0 || snIdx < 0) return {};
    const out = {};
    for (let i = 1; i < rows.length; i++) {
      const key = _normalizeName(rows[i][fnIdx]);
      const sn = String(rows[i][snIdx] || '').trim();
      if (key && sn) out[key] = sn;
    }
    return out;
  } catch { return {}; }
}

async function psSave(key, value) {
  const existing = await sb(`portal_settings?key=eq.${encodeURIComponent(key)}`);
  if (existing?.error) return { ok: false, message: 'Lookup failed: ' + existing.error };
  const res = existing.length
    ? await sb(`portal_settings?key=eq.${encodeURIComponent(key)}`, 'PATCH', { value, updated_at: new Date().toISOString() })
    : await sb('portal_settings', 'POST', { key, value, updated_at: new Date().toISOString() });
  if (res?.error) return { ok: false, message: 'Write failed: ' + res.error };
  return { ok: true };
}

// NOTE: set_gp_credentials saves {api_key, environment, channel} (see
// get_tracking_config, which reads those same names back for display) --
// this used to read gp_api_key/gp_env/gp_channel instead, a leftover from
// an earlier naming, so credentials the admin saved were never actually
// found and this always threw "GP API credentials not configured."
async function getGPToken(settings) {
  const apiKey  = settings.api_key;
  const channel = settings.channel  || 'ALOEXT';
  const baseUrl = settings.environment === 'staging' ? GP_STAGE_URL : GP_PROD_URL;
  if (!apiKey) throw new Error('GP API credentials not configured.');

  const r = await fetch(`${baseUrl}/auth/token`, {
    headers: { 'api-key': apiKey, channel },
  });
  const data = await r.json();
  if (data?.data?.token) return { token: data.data.token, baseUrl };
  throw new Error('GP token fetch failed: ' + JSON.stringify(data));
}

// GP throttles rapid token requests, so reuse one across calls instead of
// minting fresh per request (module-scope — best-effort across a warm
// serverless instance, not a hard guarantee, but avoids the common case of
// two admin clicks in quick succession both hitting /auth/token). Refreshes
// a bit before GP's own ~30min expiry.
let _gpTokenCache = null; // { token, baseUrl, expiresAt }
async function _getGPTokenCached(settings) {
  const now = Date.now();
  if (_gpTokenCache && _gpTokenCache.expiresAt > now) return _gpTokenCache;
  const { token, baseUrl } = await getGPToken(settings);
  _gpTokenCache = { token, baseUrl, expiresAt: now + 25 * 60 * 1000 };
  return _gpTokenCache;
}

// Step 2 of the GP ALO PAAS contract (see [[bus-tracking-system]] memory):
// POST {baseUrl}/api/v1/vts/location/current-attributes with api-key +
// channel + Bearer token + {"imei":[...]} -> data[] with
// latitude/longitude/engineStatus/locationTime/speed/heading/address. This
// was referenced by get_bus_data/check_bus below but never actually written
// anywhere in this repo -- every call threw "queryGPLocations is not
// defined", surfaced to the user as "BUS NOT FOUND / OFFLINE".
async function queryGPLocations(settings, imeis, _retried = false) {
  const { token, baseUrl } = await _getGPTokenCached(settings);
  const r = await fetch(`${baseUrl}/api/v1/vts/location/current-attributes`, {
    method: 'POST',
    headers: {
      'api-key': settings.api_key,
      channel: settings.channel || 'ALOEXT',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ imei: imeis }),
  });
  const json = await r.json().catch(() => null);
  if (!Array.isArray(json?.data)) {
    // A cached token that's actually expired/revoked server-side shows up as
    // a 401 here -- drop the cache and retry once with a fresh one before
    // surfacing an error.
    if (r.status === 401 && !_retried) {
      _gpTokenCache = null;
      return queryGPLocations(settings, imeis, true);
    }
    throw new Error('GP location fetch failed: ' + JSON.stringify(json));
  }
  return json.data;
}

// Same conditional-tab evaluator as ccpc-students (used by get_tabs when a
// student_id is passed — admin's own caller always omits it and gets every
// tab back unfiltered, but porting the full function keeps behavior identical).
function normKey(s) { return String(s || '').toLowerCase().replace(/[\s_]/g, ''); }
async function evalRule(rule, profile, submissions) {
  const profileKeys = Object.keys(profile);
  const targetKey = profileKeys.find(k => normKey(k) === normKey(rule.column));
  const val = String(profile[targetKey || rule.column] || '').toLowerCase();
  const target = String(rule.value || '').toLowerCase();
  const targets = target.split(',').map(s => s.trim());
  switch (rule.operator) {
    case 'eq':       return targets.includes(val);
    case 'neq':      return !targets.includes(val);
    case 'contains': return targets.some(t => val.includes(t));
    case 'in_sheet': {
      const sid = profile.student_id;
      return submissions.some(s => s.student_id === sid && s.tab_name === rule.value);
    }
    case 'not_in_sheet': {
      const sid = profile.student_id;
      return !submissions.some(s => s.student_id === sid && s.tab_name === rule.value);
    }
    default: return true;
  }
}

// ── Group Form reviewer routing (server-side mirror of ccpc-students'
// gfMyBandName) — resolves which named class-band a value falls into, for
// the 'group' reviewer-rule dimension. Kept minimal: only the pieces the
// reviewer-routing check below actually needs, not the full client editor.
function gfMyBandNameServer(eligibilityJson, value) {
  let elig = {};
  try { elig = JSON.parse(eligibilityJson || '{}') || {}; } catch (e) {}
  if (elig.class_mode !== 'band' || !Array.isArray(elig.bands) || !value) return null;
  const bandValues = b => Array.isArray(b) ? b : (Array.isArray(b.classes) ? b.classes : []);
  const band = elig.bands.find(b => bandValues(b).includes(value));
  if (!band) return null;
  const name = Array.isArray(band) ? '' : String(band.name || '').trim();
  return name || bandValues(band).join('/');
}
// A reviewer-rule's `dimension` is 'all' | 'class' | 'house' | 'group' | an
// 'answer:<data_key>' referencing one of the form's own fields_json answers.
// The first three read the team LEADER's profile; 'group' additionally runs
// it through the form's own eligibility bands; 'answer:*' reads the team's
// own submitted group_data instead of any profile field.
function groupFormTeamMatchesRule(team, form, rule, leaderProfile) {
  if (rule.dimension === 'all') return true;
  if (rule.dimension === 'class') return String(leaderProfile?.class || '') === rule.value;
  if (rule.dimension === 'house') return String(leaderProfile?.house || '') === rule.value;
  if (rule.dimension === 'group') {
    let elig = {};
    try { elig = JSON.parse(form?.eligibility_json || '{}') || {}; } catch (e) {}
    const groupField = elig.group_field || 'class';
    return gfMyBandNameServer(form?.eligibility_json, leaderProfile?.[groupField]) === rule.value;
  }
  if (rule.dimension.startsWith('answer:')) {
    const key = rule.dimension.slice('answer:'.length);
    return String((team.group_data || {})[key] ?? '') === rule.value;
  }
  return false;
}
// First field (in fields_json order) whose NAME matches `pattern` and whose
// answer in group_data is non-empty — ports judge/[code]/route.js's own
// answerByName verbatim (that file deliberately shares no code with this
// one). Used to resolve a team's Category for rubric filter-matching below.
function answerByNameServer(fields, groupData, pattern) {
  for (const f of fields) {
    if (!f || !f.data_key || !pattern.test(f.name || '')) continue;
    const v = (groupData || {})[f.data_key];
    if (v !== undefined && v !== null && v !== '') return String(v);
  }
  return '';
}
// A rubric's filter is compound — House AND Category AND Group together
// (any dimension left empty is unconstrained), same shape and logic as the
// Judges Sheet print's own "Filter teams in this print" panel. At least
// one dimension must have a value, or this rubric matches nothing.
function teamMatchesRubricFilter(teamFacts, rubric) {
  const f = rubric.filters || {};
  const house = Array.isArray(f.house) ? f.house : [];
  const category = Array.isArray(f.category) ? f.category : [];
  const group = Array.isArray(f.group) ? f.group : [];
  if (!house.length && !category.length && !group.length) return false;
  if (house.length && !house.includes(teamFacts.house)) return false;
  if (category.length && !category.includes(teamFacts.category)) return false;
  if (group.length && !group.includes(teamFacts.group)) return false;
  return true;
}
// Which rubric (named score-column set) applies for a judge scoring a
// team — a rubric assigned directly to that judge always wins; otherwise
// a rubric whose filter matches the team's own house/category/group/
// answer value applies; otherwise the form's plain default rubric
// (judging_criteria_json). Mirrors judge/[code]/route.js's own
// resolveRubric exactly, duplicated here for the same reason as
// answerByNameServer above.
function resolveRubric(judgeId, teamFacts, rubricSets, defaultCriteria) {
  const judgeRubric = rubricSets.find(r => r.assign_type === 'judges' && Array.isArray(r.judge_ids) && r.judge_ids.map(String).includes(String(judgeId)));
  if (judgeRubric) return judgeRubric;
  const filterRubric = rubricSets.find(r => r.assign_type === 'filter' && teamMatchesRubricFilter(teamFacts, r));
  if (filterRubric) return filterRubric;
  return { id: 'default', name: 'Default', criteria: defaultCriteria };
}
// Whether a given teacher (by app_users.user_id) is the one this rule routes
// to — either a direct hand-picked assignment, or (only meaningful for the
// 'class' dimension) whoever is CURRENTLY the class teacher of that class,
// resolved live against student.class_teacher_assignments so a later
// reassignment there is reflected automatically.
async function groupFormRuleAppliesToTeacher(rule, teacherUserId) {
  if (rule.assign_mode === 'user') return rule.teacher_user_id === teacherUserId;
  if (rule.assign_mode === 'class_teacher' && rule.dimension === 'class') {
    const rows = await sb(`class_teacher_assignments?class=eq.${encodeURIComponent(rule.value)}&select=user_id`);
    return Array.isArray(rows) && rows.some(r => r.user_id === teacherUserId);
  }
  return false;
}

// Shared authorization for Group Forms team actions reachable by both a
// tab-based Group Forms admin AND a reviewer-rule holder (request_team_
// changes, set_team_review_status) — a Group Forms admin always passes;
// a reviewer only passes if one of their matching rules applies to this
// exact team, AND (when requireReviewerAdmin) that rule's permission is
// 'admin' rather than 'viewer'. Never trusts the client's own role claim —
// re-derives everything server-side, same as get_group_form_roster_for_rule.
async function _isAuthorizedForGroupFormTeam(team, actorId, requireReviewerAdmin) {
  const roles = await _getUserRoles(actorId);
  const [matrix, userGrants] = await Promise.all([_getAdminTabVisibility(), _getAdminTabUserGrants()]);
  if (_isSuperAdmin(actorId) || _isTabAllowed('group_forms', roles, matrix, actorId, userGrants)) return true;

  const formRows = await sb(`group_forms?id=eq.${encodeURIComponent(team.group_form_id)}`);
  const form = (!formRows?.error && formRows[0]) ? formRows[0] : null;
  if (!form) return false;
  const leaderRows = await sb(`group_form_team_members?team_id=eq.${encodeURIComponent(team.id)}&role=eq.leader&select=student_id`);
  const leaderId = (!leaderRows?.error && leaderRows[0]) ? leaderRows[0].student_id : null;
  const leaderProfRows = leaderId ? await sb(`students_data?student_id=eq.${encodeURIComponent(leaderId)}&select=*`) : [];
  const leaderProfile = (!leaderProfRows?.error && leaderProfRows[0]) ? leaderProfRows[0] : {};
  const rulesRows = await sb(`group_form_reviewer_rules?group_form_id=eq.${encodeURIComponent(team.group_form_id)}`);
  const rules = Array.isArray(rulesRows) ? rulesRows : [];
  for (const rule of rules) {
    if (!groupFormTeamMatchesRule(team, form, rule, leaderProfile)) continue;
    if (requireReviewerAdmin && rule.permission === 'viewer') continue;
    if (await groupFormRuleAppliesToTeacher(rule, actorId)) return true;
  }
  return false;
}

// Ports ccpc-students' own GROUP_RPC_ERRORS/rpcErrorMessage verbatim —
// group_team_accept_invite raises a plain-text code (ALREADY_IN_TEAM,
// TEAM_FULL, …) wrapped in Postgres's own error JSON; translates it into
// something worth showing an admin, same as the student-facing side.
const GROUP_RPC_ERRORS = {
  ALREADY_IN_TEAM: 'That student is already in a team for this form — remove them from it first.',
  TEAM_FULL: 'This team is already full.',
  TEAM_LOCKED: 'This team has been locked by the admin.',
  TEAM_NOT_ACTIVE: 'This team no longer exists.',
  INVITE_NOT_PENDING: 'This invite has already been answered.',
  INVITE_NOT_FOUND: 'Invite not found.',
  NOT_YOUR_INVITE: 'This is not your invite.',
};
function rpcErrorMessage(rawError) {
  let msg = rawError;
  try { msg = JSON.parse(rawError)?.message || rawError; } catch (_) {}
  return GROUP_RPC_ERRORS[msg] || msg || 'Something went wrong.';
}
// Same hard rule ccpc-students enforces before create_group/respond_to_invite
// — a team is never made up of unidentifiable students — re-checked here so
// the admin's "skip the pending request" shortcuts can't become a loophole
// around it.
async function hasProfilePhoto(studentId) {
  const rows = await sb(`students_data?student_id=eq.${encodeURIComponent(studentId)}&select=photo`);
  const photo = (!rows?.error && rows[0]) ? rows[0].photo : null;
  return !!(photo && String(photo).trim());
}

// ── Archiving a Group Form ───────────────────────────────────────────────
// Mirrors ccpc-students' own groupFormArchived/ARCHIVED_READONLY_MESSAGE —
// a form an admin has retired stays fully readable/printable/exportable,
// but every mutation here (admin AND reviewer) is refused until it's
// unarchived first. See migration_group_forms.sql for the column and the
// full reasoning.
const ARCHIVED_READONLY_MESSAGE = 'This form is archived — it is read-only until an admin unarchives it.';
async function groupFormArchived(groupFormId) {
  if (!groupFormId) return false;
  const rows = await sb(`group_forms?id=eq.${encodeURIComponent(groupFormId)}&select=archived`);
  return !!(!rows?.error && rows[0] && rows[0].archived);
}
// Ports ccpc-students' own _maybeAutoSubmitTeam verbatim — after the admin
// accepts/adds a member on a student's behalf, the team may already meet
// every requirement the leader's own Submit button checks (no pending
// invites, full if the form requires it, every member has a photo);
// rather than leave the leader a manual step they may not even know is
// needed, finish it right here. Silently no-ops if anything isn't ready —
// a convenience, never a requirement.
async function _maybeAutoSubmitTeam(team_id) {
  const teamRows = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`);
  const team = (!teamRows?.error && teamRows[0]) ? teamRows[0] : null;
  if (!team || team.status !== 'active' || team.is_locked || team.is_submitted) return;

  const [formRows, memberRows, pendingRows] = await Promise.all([
    sb(`group_forms?id=eq.${encodeURIComponent(team.group_form_id)}`),
    sb(`group_form_team_members?team_id=eq.${encodeURIComponent(team_id)}`),
    sb(`group_form_team_invites?team_id=eq.${encodeURIComponent(team_id)}&status=eq.pending`),
  ]);
  const form = (!formRows?.error && formRows[0]) ? formRows[0] : null;
  if (!form) return;
  const members = Array.isArray(memberRows) ? memberRows : [];
  const pending = Array.isArray(pendingRows) ? pendingRows : [];
  if (pending.length) return;
  if (form.members_required && members.length < form.max_team_size) return;
  if (missingRequiredFields(form.fields_json, team.group_data).length) return;

  const photoChecks = await Promise.all(members.map(m => hasProfilePhoto(m.student_id)));
  if (photoChecks.some(ok => !ok)) return;

  await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`, 'PATCH', {
    is_submitted: true, submitted_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    revision_comment: null, revision_requested_at: null, revision_requested_by: null, revision_requested_by_name: null,
  });
}
// Ports ccpc-students' own missingRequiredFields verbatim — a field the
// admin marked Mandatory (fields_json[].required) but that's hidden by its
// own show_if is never actually required, matching what the leader sees.
function missingRequiredFields(fieldsJsonStr, data) {
  let fields = [];
  try { fields = JSON.parse(fieldsJsonStr || '[]'); } catch (_) {}
  const d = data || {};
  const lookup = key => d[key];
  const matchSingle = (cond, val) => {
    const cur = String(val == null ? '' : val).toLowerCase().trim();
    const targets = Array.isArray(cond.value) ? cond.value : Array.isArray(cond.values) ? cond.values : [cond.value];
    return targets.some(t => String(t == null ? '' : t).toLowerCase().trim() === cur);
  };
  const matchShowIf = showIf => {
    if (!showIf) return true;
    let result;
    if (Array.isArray(showIf.all)) result = showIf.all.every(c => matchSingle(c, lookup(c.field)));
    else if (Array.isArray(showIf.any)) result = showIf.any.some(c => matchSingle(c, lookup(c.field)));
    else result = matchSingle(showIf, lookup(showIf.field));
    return showIf.negate ? !result : result;
  };
  const missing = [];
  fields.forEach(f => {
    if (!f.required) return;
    if (f.type === 'group_label' || f.type === 'profile_picture' || f.type === 'class_group') return;
    if (f.show_if && !matchShowIf(f.show_if)) return;
    const val = d[f.data_key];
    if (val === undefined || val === null || String(val).trim() === '') missing.push(f.name || f.data_key);
  });
  return missing;
}

// Fresh per-request check against teacher_staff.app_users — never trust a cached role.
async function _getUserRoles(userId) {
  if (!userId) return [];
  const res = await fetch(`${SB_URL}/rest/v1/app_users?user_id=eq.${encodeURIComponent(userId)}&select=role`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'teacher_staff' },
  });
  if (!res.ok) return [];
  const rows = await res.json();
  const role = Array.isArray(rows) && rows[0] ? rows[0].role : '';
  return String(role || '').split(',').map(r => r.trim()).filter(Boolean);
}

// 'Admin' (controls everything) OR 'Student Portal Admin' (delegated, this module only).
async function _isAdmin(userId) {
  const roles = await _getUserRoles(userId);
  return roles.includes('Admin') || roles.includes('Student Portal Admin');
}

// ── SUPER ADMIN (hardcoded account allowlist, not a role) ─────────────────
// A tier above 'Admin' for the handful of things too sensitive for the
// normal role/tab-visibility system: Fees & financial records, and the GP
// bus-tracker API credentials. Deliberately NOT a role in app_users.role —
// a plain membership check against designated login ids, so an Admin
// editing the role matrix (Permission Control) can never grant this to
// themselves or anyone else. Never trust a client-claimed identity here;
// user_id is only ever used to re-derive facts server-side. Add more ids
// here as needed — no other code changes required.
const SUPER_ADMIN_IDS = ['12019183'];
function _isSuperAdmin(userId) {
  return SUPER_ADMIN_IDS.includes(String(userId || '').trim());
}
// Actions requiring literal Super Admin — bypasses the normal 'Admin' pass-
// through in _isTabAllowed/_isAdmin entirely, checked BEFORE either.
const SUPER_ADMIN_ONLY_TABS = new Set(['fees']);
const SUPER_ADMIN_ONLY_ACTIONS = new Set(['set_gp_credentials', 'test_gp_connection']);
// Bus GPS positions/registry are useful to every teacher/staff account, not
// just admins — open to anyone with a recognized staff account (any role),
// distinct from both the tab-visibility matrix and the plain Admin gate.
// The Marks Entry sidebar page: every check (Admin / subject teacher / class
// teacher) is made per sheet inside the handlers (_marksWho).
const STAFF_OPEN_ACTIONS = new Set(['get_my_marks_sheets', 'get_marks_sheet', 'save_marks_sheet', 'get_marks_entry_settings', 'save_marks_entry_settings', 'get_tracking_config', 'get_bus_data', 'get_my_review_tabs', 'get_group_form_roster_for_rule', 'request_team_changes', 'set_team_review_status', 'admin_update_team_data', 'get_house_colors', 'admin_add_member_direct', 'admin_force_accept_invite', 'admin_cancel_invite', 'admin_remove_member', 'get_team_edit_history']);

// ── Per-tab module access (admin console nav pills) ──────────────────────
// Which roles can use each tab is admin-configurable (see
// get_admin_tab_visibility / save_admin_tab_visibility below), stored in
// teacher_staff.system_settings under key 'admin_tab_visibility' as
// { tabKey: [role, ...] }. 'Admin' always passes, same as the outer
// MODULE_REGISTRY matrix in _src/app.js. Originally only the 5 ERP tabs
// were covered here (everything else just needed _isAdmin) — extended to
// cover every Student Portal subnav item so an admin can grant a narrower
// role (e.g. "Class Teacher") access to just some of them. A shared
// backend action (e.g. get_staff_directory, used by Access/Data/Assign
// Class Teacher alike) may legitimately belong to more than one tab's set —
// the caller only needs to clear ONE of them, not all.
const ADMIN_TAB_ACTIONS = {
  fees: new Set(['get_fee_structures', 'save_fee_structure', 'delete_fee_structure', 'get_late_fee_rules', 'save_late_fee_rule', 'delete_late_fee_rule', 'generate_classwise_fees', 'generate_individual_fee', 'remove_individual_fee', 'set_discount', 'get_discounts', 'set_partial_split', 'record_payment', 'get_student_fees', 'get_defaulters_list', 'get_fees_collection_report', 'get_fee_accounts', 'save_fee_account', 'record_account_transaction', 'get_account_register']),
  // Fees SETUP (fee heads, the fee chart, remission) lives in Accounts Admin,
  // so it follows that module's audience (Admin / Accounts Admin) rather than
  // the super-admin-only wall on the rest of fees. It deliberately contains
  // NO action shared with another tab: the wall is "any super-admin tab =>
  // super admin required", so a shared action listed under `fees` (as
  // get_class_sections / get_scope_column_values / search_students once
  // were) silently locks every OTHER tab that uses it to the super admin.
  // The chart gets its own narrow lookups (fee_scope_options,
  // fee_search_students) instead of the full-record student search.
  fees_setup: new Set([
    'get_fee_types', 'save_fee_type', 'delete_fee_type', 'sync_fee_types_from_ledgers',
    'get_fee_chart', 'save_fee_chart_cell', 'bulk_save_fee_chart',
    'preview_fee_remission_split', 'get_fee_remission', 'save_fee_remission', 'delete_fee_remission',
    'fee_scope_options', 'fee_search_students',
  ]),
  attendance: new Set(['get_attendance_report', 'save_manual_attendance', 'save_bulk_manual_attendance', 'get_staff_attendance_report', 'get_attendance_devices', 'save_attendance_device', 'delete_attendance_device', 'get_punch_log', 'get_device_health_list', 'get_p10_device_health_list', 'save_device_class_assignment', 'save_device_config', 'get_class_sections', 'get_absent_fee_setting', 'save_absent_fee_setting', 'get_today_attendance_overview', 'send_device_command', 'get_device_command_log', 'set_devices_session']),
  exams: new Set([
    'get_exam_terms', 'save_exam_term', 'archive_exam_term',
    'get_class_pattern_setup', 'get_class_patterns', 'save_class_pattern', 'save_class_pattern_map',
    'get_class_pattern_usage', 'delete_class_pattern',
    'get_subjects', 'save_subject', 'delete_subject', 'get_subject_pattern_map', 'save_subject_pattern_map',
    'get_subject_class_matrix', 'toggle_subject_component', 'save_subject_part', 'save_class_scope', 'save_exam_part', 'copy_class_subjects', 'set_subject_part_active', 'apply_part_to_all', 'set_part_weights',
    'rename_exam_component_type', 'delete_exam_component_type',
    'get_subject_reference', 'sync_subject_reference', 'get_subject_teachers', 'sync_routine_teachers', 'save_routine_teacher_map', 'save_routine_subject_map', 'save_subject_teacher',
    'get_exam_component_types', 'save_exam_component_type', 'get_subject_components_setup', 'save_subject_component', 'delete_subject_component',
    'get_exam_patterns', 'save_exam_pattern', 'duplicate_exam_pattern', 'delete_exam_pattern',
    'get_exams', 'save_exam', 'save_exams_bulk', 'update_exam_group', 'save_exam_open_parts', 'lock_exam', 'archive_exam', 'duplicate_exam',
    'get_exam_wizard_info', 'create_exam_easy', 'get_exam_readiness', 'get_entry_owners', 'nudge_marks_teachers',
    'get_exam_usage', 'clear_exam_marks', 'delete_exam',
    'get_exam_entry_sheets', 'save_exam_entry_sheets_bulk', 'get_marks_entry_cards',
    'get_exam_marks_for_entry', 'save_exam_marks_bulk',
    'process_exam_result', 'prepare_result', 'export_tabulation', 'get_result_templates', 'save_result_template', 'delete_result_template',
    'get_grade_scales', 'save_grade_scale', 'delete_grade_scale',
    'save_board_exam_record', 'get_board_exam_records',
    // Seat Plan (Part 9) -- shares the Rooms registry with Admission's own
    // Rooms tab and Inventory Admin (inventory.rooms/buildings), and shares
    // global physical room layouts (admission.admission_settings -> seat_plan_room_layouts).
    'listExamRooms', 'saveExamRoom', 'deleteExamRoom', 'saveGlobalRoomLayouts',
    'runExamSeatAllocation', 'clearExamSeatAllocation', 'getExamSeatPlanData',
    // Timetable (uploaded Routine Plotter CSV) -- Class Routine + Personal
    // Routine, built from lib/timetable-parser.js.
    'upload_timetable', 'get_timetable_meta', 'get_class_routine', 'get_personal_routine',
    'get_personal_routine_matrix',
  ]),
  // Leave Management lives under the Payroll nav tab (its "Leave" sub-tab) —
  // one toggle controls both, matching what the tab actually shows.
  payroll: new Set(['get_leave_types', 'save_leave_type', 'get_leave_requests', 'approve_leave_request']),
  transport: new Set(['get_transport_routes', 'save_transport_route', 'get_transport_vehicles', 'save_transport_vehicle', 'get_pickup_points', 'save_pickup_point', 'assign_route_pickup_point', 'get_route_pickup_points', 'assign_vehicle_to_route', 'get_vehicle_assignments', 'get_transport_fee_master', 'save_transport_fee_master', 'generate_student_transport_fee', 'get_student_transport_fees']),
  registration_admin: new Set(['get_students_for_photo_download']),
  // The Exam Committee's Seat Plan (rooms, layouts, allocation, print sheets) - only the seat plan actions, so the committee
  // never reaches marks or results. Admin / Cord / VP by role; others when added to the committee (kept in step by ccpc-teachers).
  exam_seatplan: new Set(['get_exams', 'get_exam_component_types', 'get_exam_patterns', 'listExamRooms', 'saveExamRoom', 'deleteExamRoom', 'saveGlobalRoomLayouts', 'runExamSeatAllocation', 'clearExamSeatAllocation', 'getExamSeatPlanData']),
  omr_results: new Set(['save_omr_batch', 'get_omr_batches', 'set_omr_batch_published', 'delete_omr_batch', 'get_subject_class_matrix', 'get_omr_batch_detail', 'rescore_omr_batch']),
  setup: new Set(['get_tabs', 'get_profile_sections', 'get_student_data_headers', 'get_editable_fields', 'save_editable_fields', 'get_permanent_tabs_config', 'set_permanent_tabs_config', 'get_login_password_columns', 'set_login_password_columns', 'promote_tab_to_profile', 'unpromote_tab_from_profile', 'delete_tab', 'save_tab', 'admin_reset_pin', 'get_house_values', 'get_house_colors', 'save_house_colors']),
  add_custom_form: new Set(['get_tabs', 'get_student_data_headers', 'save_tab', 'delete_tab']),
  // Group Forms — team sign-up (e.g. Science Fair) in the student portal.
  // Admin CRUD only: the actual invite/accept/leave workflow only exists in
  // ccpc-students (where students log in); this app reads and writes the
  // exact same student.group_forms/group_form_teams/… tables directly via
  // sb(), same cross-app-shared-database pattern as get_tabs/save_tab above
  // for portal_tabs.
  group_forms: new Set(['get_group_forms', 'save_group_form', 'delete_group_form', 'get_group_form_roster', 'admin_create_team', 'set_team_lock', 'admin_disband_team', 'admin_delete_team', 'admin_delete_all_disbanded', 'get_class_house_options', 'get_student_data_headers', 'upload_group_form_cover', 'get_group_form_reviewer_rules', 'save_group_form_reviewer_rules', 'get_field_values', 'admin_update_team_data', 'admin_add_member_direct', 'admin_force_accept_invite', 'admin_cancel_invite', 'admin_remove_member', 'get_team_edit_history', 'admin_list_judges', 'admin_create_judge', 'admin_update_judge', 'admin_regenerate_judge_code', 'admin_delete_judge', 'admin_get_judge_scores', 'admin_save_judge_score']),
  data: new Set(['get_tabs', 'get_tab_data', 'get_tab_submission_status', 'get_staff_list', 'get_tab_data_access', 'set_tab_data_access', 'get_staff_directory', 'get_class_sections', 'get_tab_class_access', 'set_tab_class_access', 'get_field_categories', 'get_tab_category_link', 'set_tab_category_link']),
  // Class Teacher assignment (get_class_teacher_assignments/save_teacher_
  // class_assignment) lives here too, not its own tab key — it's part of
  // the same "Staff Access & Roles" unified panel as the field-category and
  // class-wide grants, sharing one staff picker in the frontend.
  access: new Set(['get_field_categories', 'get_student_data_headers', 'save_field_category', 'delete_field_category', 'get_staff_directory', 'get_field_access_grants', 'get_scope_column_values', 'set_field_access_grants', 'get_class_sections', 'get_class_access_grants', 'set_class_access_grants', 'download_students_by_category', 'get_class_teacher_assignments', 'save_teacher_class_assignment']),
  // Split out of Access so it can be granted/restricted independently —
  // e.g. a role that should be able to search/add/edit students but not
  // touch field-category grants, class-wide access, or class-teacher
  // assignments. get_student_data_headers stays listed under Access too
  // (shared utility read, same precedent as get_staff_directory elsewhere
  // in this file — only needs ONE of its tabs to clear).
  students: new Set(['get_student_data_headers', 'search_students', 'bulk_update_students', 'create_student', 'preview_rename_student_id_impact', 'get_students_full_for_filter']),
  history: new Set(['search_edit_history', 'list_portal_visits', 'list_student_portal_visits']),
  photo: new Set(['get_student_basic', 'upload_photo']),
  notices: new Set(['get_notices_admin', 'save_notice', 'delete_notice', 'reorder_notices']),
  import: new Set(['get_student_data_headers', 'preview_bulk_import', 'preview_new_ids', 'bulk_import_new_students', 'preview_class_records', 'save_class_records', 'list_class_records', 'delete_class_records', 'find_class_records', 'export_class_records', 'preview_aggregate', 'save_aggregate', 'preview_promotion', 'apply_promotion', 'list_promotions', 'undo_promotion']),
};

// Columns get_class_sections' dynamic (Assign Class Teacher) mode will never
// offer as a grouping column, plus class/section themselves (already the
// fixed base of every row). Two kinds excluded:
//  - identity/system/free-text columns that don't represent class
//    structure at all (student_id, phone numbers, photo, pin, etc).
//  - per-student personal attributes (gender, house, blood) — these vary
//    within literally every class+section (individual student traits, not
//    an administrative split), so offering them would show 5+ irrelevant
//    narrowing dropdowns on EVERY class+section instead of only the
//    columns that actually organize students into cohorts (group, shift,
//    version, session, or whatever else the school's data adds later).
const CT_EXCLUDED_COLS = new Set([
  'id', 'student_id', 'student_name', 'class', 'section', 'roll',
  'phone_number', 'father_phone', 'mother_phone', 'nfc_uid', 'submitted_at',
  'fathers_name', 'mothers_name', 'nick_name', 'balance', 'daily_limit',
  'monthly_limit', 'card_status', 'photo', 'pin',
  'gender', 'house', 'blood',
]);

// Salary/payslip data is HR-sensitive — a delegated "Student Portal Admin"
// has no business seeing it by default, unlike the rest of these, which
// default to the same Admin/Student Portal Admin pair the console has
// always required (so extending this list changes nothing until an admin
// actively widens or narrows one from the Access tab).
const ADMIN_TAB_DEFAULTS = {
  fees: ['Admin', 'Student Portal Admin'],
  fees_setup: ['Admin', 'Accounts Admin'],
  attendance: ['Admin', 'Student Portal Admin', 'VP', 'Cord'],
  exams: ['Admin', 'Student Portal Admin'],
  payroll: ['Admin', 'HR'],
  transport: ['Admin', 'Student Portal Admin'],
  setup: ['Admin', 'Student Portal Admin'],
  add_custom_form: ['Admin', 'Student Portal Admin'],
  group_forms: ['Admin', 'Student Portal Admin'],
  data: ['Admin', 'Student Portal Admin'],
  students: ['Admin', 'Student Portal Admin'],
  access: ['Admin', 'Student Portal Admin'],
  history: ['Admin', 'Student Portal Admin'],
  photo: ['Admin', 'Student Portal Admin'],
  notices: ['Admin', 'Student Portal Admin'],
  import: ['Admin', 'Student Portal Admin'],
  // Matches the client's MODULE_DEFAULTS.registration_admin — Admin always
  // passes regardless (see _isSuperAdmin/_isTabAllowed below), so this is
  // really just naming the one other role that should reach it.
  registration_admin: ['Registration Admin'],
  omr_results: ['Admin', 'Student Portal Admin'],
  exam_seatplan: ['Admin', 'Student Portal Admin', 'Cord', 'VP'],
};

// An action can legitimately belong to more than one tab's Set (shared
// utility reads like get_staff_directory) — the caller only needs to clear
// ONE of the tabs it appears in, checked by the caller of this function.
function _tabKeysForAction(action) {
  return Object.entries(ADMIN_TAB_ACTIONS).filter(([, set]) => set.has(action)).map(([tab]) => tab);
}

async function _getAdminTabVisibility() {
  const rows = await sbTeacher(`system_settings?key=eq.admin_tab_visibility&select=value`);
  if (rows?.error || !Array.isArray(rows) || !rows.length) return {};
  return rows[0].value || {};
}

// Per-person tab grants — additive to the role matrix above, same storage
// idiom (teacher_staff.system_settings, key 'admin_tab_user_grants'), shaped
// { tabKey: [user_id, ...] } so an Admin can hand one specific teacher the
// Students tab (or any other) without opening it to their whole role.
async function _getAdminTabUserGrants() {
  const rows = await sbTeacher(`system_settings?key=eq.admin_tab_user_grants&select=value`);
  if (rows?.error || !Array.isArray(rows) || !rows.length) return {};
  return rows[0].value || {};
}

function _isTabAllowed(tabKey, roles, matrix, userId, userGrants) {
  if (roles.includes('Admin')) return true;
  const allowed = (matrix && matrix[tabKey]) || ADMIN_TAB_DEFAULTS[tabKey] || [];
  if (allowed.some(r => roles.includes(r))) return true;
  if (userId && userGrants && Array.isArray(userGrants[tabKey])) {
    return userGrants[tabKey].includes(String(userId));
  }
  return false;
}

// ── Field-level access (viewers) ─────────────────────────────────────────
// A "viewer" is any non-admin user_id with at least one row in
// student.field_access_grants. Their visible fields = the union of every
// granted category's `fields` array. Full Admins/Student Portal Admins
// never consult this — they always see/edit every field, unchanged.
async function _getViewerCategories(userId) {
  if (!userId) return [];
  const rows = await sb(`field_access_grants?user_id=eq.${encodeURIComponent(userId)}&select=category_name`);
  if (rows?.error) return [];
  return rows.map(r => r.category_name);
}

async function _fieldsForCategories(categoryNames) {
  if (!categoryNames.length) return [];
  const rows = await sb(`field_categories?name=in.(${categoryNames.map(encodeURIComponent).join(',')})&select=fields`);
  if (rows?.error) return [];
  const union = new Set(['student_id']);
  rows.forEach(r => (Array.isArray(r.fields) ? r.fields : []).forEach(f => union.add(f)));
  return [...union];
}

async function _getViewerFields(userId) {
  return _fieldsForCategories(await _getViewerCategories(userId));
}

// Full per-category grant details (fields + can_edit + optional row_filter)
// — used wherever a category's row_filter needs to be enforced, not just
// its field list. row_filter shape: { column: [values] }, AND across
// columns, IN within each column's value list; null/missing = unrestricted.
async function _getViewerGrants(userId) {
  if (!userId) return [];
  const rows = await sb(`field_access_grants?user_id=eq.${encodeURIComponent(userId)}&select=category_name,can_edit,row_filter`);
  if (rows?.error || !rows.length) return [];
  const catNames = [...new Set(rows.map(r => r.category_name))];
  const cats = await sb(`field_categories?name=in.(${catNames.map(encodeURIComponent).join(',')})&select=name,fields`);
  const fieldsByName = {};
  (Array.isArray(cats) ? cats : []).forEach(c => { fieldsByName[c.name] = Array.isArray(c.fields) ? c.fields : []; });
  return rows.map(r => ({
    category_name: r.category_name,
    can_edit: !!r.can_edit,
    row_filter: (r.row_filter && typeof r.row_filter === 'object') ? r.row_filter : null,
    fields: [...new Set(['student_id', ...(fieldsByName[r.category_name] || [])])],
  }));
}
function _rowMatchesFilter(student, filter) {
  if (!filter) return true;
  return Object.entries(filter).every(([col, vals]) => {
    if (!Array.isArray(vals) || !vals.length) return true;
    const rawVal = col === 'group' ? (student.group || 'None') : student[col];
    return vals.includes(String(rawVal ?? '').trim());
  });
}

// An "editor" is a viewer whose grant additionally has can_edit=true — a
// strict subset of their viewable categories, never broader. Editable
// fields are the union of only those categories, same shape as viewer
// fields, so both can be enforced with the same field-membership check.
async function _getEditorCategories(userId) {
  if (!userId) return [];
  const rows = await sb(`field_access_grants?user_id=eq.${encodeURIComponent(userId)}&can_edit=eq.true&select=category_name`);
  if (rows?.error) return [];
  return rows.map(r => r.category_name);
}

async function _getEditorFields(userId) {
  return _fieldsForCategories(await _getEditorCategories(userId));
}

// ── Class-wide access (viewers) ──────────────────────────────────────────
// A stronger grant than a field category: covers EVERY core student field
// (same set an admin can edit, minus the same locked financial/security
// columns) AND every custom tab's submission data — but only for students
// inside the granted class+section+group combos. A user can hold any mix
// of field-category and class-wide grants at once; every VIEWER_SAFE_ACTIONS
// handler below unions whatever each type grants rather than picking one.
async function _getClassAccessGrants(userId) {
  if (!userId) return [];
  const rows = await sb(`class_access_grants?user_id=eq.${encodeURIComponent(userId)}&select=class,section,group,can_edit`);
  if (rows?.error) return [];
  return rows;
}
function _studentMatchesGrant(student, grant) {
  const grp = String(student.group || '').trim() || 'None';
  return String(student.class || '').trim() === grant.class
    && String(student.section || '').trim() === grant.section
    && grp === (grant.group || 'None');
}

// Shared chunked-PATCH used by both the full-admin bulk_update_students and
// the field-restricted viewer_bulk_update_students below.
// Import rows that have no Student ID; "line" is the row number in the file.
function _rowsWithoutId(rows, session) {
  return rows.map((r, i) => ({ ...r, line: i + 2, session: String(r.session || session || '').trim() })).filter(r => !String(r.student_id || '').trim());
}

// IDs for newly admitted students: next serials after every ID already used, and no child added twice.
async function _newStudentIds(rows) {
  const ok = rows.map(idPrefix).filter(p => p.prefix);
  const used = [], existing = [];
  for (const prefix of new Set(ok.map(p => p.prefix))) {
    const [a, b] = await Promise.all(['students_data', 'class_records'].map(t => sb(`${t}?student_id=like.${prefix}*&select=student_id&order=student_id.desc&limit=1000`)));
    if (a?.error || b?.error) return { error: 'Could not read the existing IDs.' };
    used.push(...a.map(x => x.student_id), ...b.map(x => x.student_id));
  }
  for (const pair of new Set(ok.map(p => `${p.class}|${p.session}`))) {
    const [klass, session] = pair.split('|');
    for (let from = 0; ; from += 1000) {
      const page = await sb(`students_data?class=eq.${encodeURIComponent(klass)}&session=eq.${encodeURIComponent(session)}&select=student_id,student_name,class,session,fathers_name&order=student_id.asc&limit=1000&offset=${from}`);
      if (page?.error) return { error: 'Could not check for students already added.' };
      existing.push(...page);
      if (page.length < 1000) break;
    }
  }
  return assignIds(rows, used, existing);
}

async function _bulkPatchStudents(ids, updates) {
  let updated = 0;
  const errors = [];
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20);
    const results = await Promise.all(chunk.map(id => sb(`students_data?student_id=eq.${encodeURIComponent(id)}`, 'PATCH', updates)));
    results.forEach((r, idx) => { if (r?.error) errors.push(`${chunk[idx]}: ${r.error}`); else updated++; });
  }
  return { updated, errors };
}

// Shared by both the viewer path above and the editor actions below.
// filters: { student_id?, class?, section?, roll?, group? } — any
// combination, all optional, AND-combined. projectFields, when given,
// limits the PostgREST `select=` to just those columns (used to enforce a
// viewer's field grant server-side); omit/empty for a full row (editors).
// extraFilter: { column: [values] } — an admin-configured row_filter from a
// Field Category grant (see _getViewerGrants) — AND-combined with the
// caller's own filters, IN-combined within each column's own value list.
// Trims and loosens a name search into a SUBSEQUENCE match — each typed
// character has to appear in order somewhere in the name, not necessarily
// consecutively — so searching "Nur" also surfaces "Nusrat" (n...u...r in
// order), not just names literally containing "nur" as consecutive
// letters. Built as PostgREST's own '*'-wildcard ilike pattern (one '*'
// between every character) rather than fetched client-side, so it's still
// a single indexed-ish DB query, not a full-table scan.
function _subsequenceIlikePattern(term) {
  const chars = String(term || '').trim().split('').filter(c => c.trim() !== '');
  if (!chars.length) return null;
  return '*' + chars.map(c => encodeURIComponent(c)).join('*') + '*';
}
// Ranks a candidate name against the search term so the DB's own ILIKE
// match order (arbitrary) can be replaced with something that actually
// reads as "best match first": exact > starts-with > starts a later word
// (catches a surname) > plain substring (earlier position wins) >
// subsequence match (tighter spread between the matched letters wins).
// -1 means not even a subsequence match — shouldn't happen for a row the
// DB's own pattern already matched, kept only as a safe floor.
function _nameMatchScore(name, term) {
  const n = String(name || '').toLowerCase();
  const t = String(term || '').trim().toLowerCase();
  if (!t) return 0;
  if (n === t) return 10000;
  if (n.startsWith(t)) return 9000;
  const wordIdx = n.indexOf(' ' + t);
  if (wordIdx >= 0) return 8000 - wordIdx;
  const subIdx = n.indexOf(t);
  if (subIdx >= 0) return 7000 - subIdx;
  let ni = 0, first = -1, last = -1;
  for (let ti = 0; ti < t.length; ti++) {
    const found = n.indexOf(t[ti], ni);
    if (found === -1) return -1;
    if (first === -1) first = found;
    last = found;
    ni = found + 1;
  }
  return 1000 - (last - first);
}
async function _searchStudents(filters, projectFields, extraFilter) {
  const f = filters || {};
  const clauses = [];
  if (f.student_id) clauses.push(`student_id=eq.${encodeURIComponent(f.student_id)}`);
  const nameTerm = f.student_name ? String(f.student_name).trim() : '';
  const namePattern = nameTerm ? _subsequenceIlikePattern(nameTerm) : null;
  if (namePattern) clauses.push(`student_name=ilike.${namePattern}`);
  if (f.class) clauses.push(`class=eq.${encodeURIComponent(f.class)}`);
  if (f.section) clauses.push(`section=eq.${encodeURIComponent(f.section)}`);
  if (f.roll) clauses.push(`roll=eq.${encodeURIComponent(f.roll)}`);
  if (f.group) clauses.push(`group=eq.${encodeURIComponent(f.group)}`);
  if (f.session) clauses.push(`session=eq.${encodeURIComponent(f.session)}`);
  if (extraFilter) {
    Object.entries(extraFilter).forEach(([col, vals]) => {
      if (Array.isArray(vals) && vals.length) clauses.push(`${encodeURIComponent(col)}=in.(${vals.map(encodeURIComponent).join(',')})`);
    });
  }
  const select = (Array.isArray(projectFields) && projectFields.length)
    ? projectFields.map(encodeURIComponent).join(',')
    : '*';
  const query = `students_data?${clauses.length ? clauses.join('&') + '&' : ''}select=${select}&order=class.asc,section.asc,roll.asc&limit=500`;
  const rows = await sb(query);
  if (!Array.isArray(rows)) return rows;
  // A name search ranks by match quality (best match first) instead of
  // the usual roster order — relevance is what actually matters once
  // you're searching by name rather than browsing a class/section.
  if (nameTerm) return rows.map(r => ({ r, s: _nameMatchScore(r.student_name, nameTerm) })).sort((a, b) => b.s - a.s).map(x => x.r);
  // roll is text in the database, so 10 sorts before 2 there — fix the order here.
  return rows.sort((a, b) => String(a.class || '').localeCompare(String(b.class || '')) || String(a.section || '').localeCompare(String(b.section || '')) || _rollCompare(a, b));
}

// Looks up a category's field list, then runs _searchStudents projected to
// exactly those fields (+ student_id, + any admin-picked extraColumns),
// returning CSV-ready {headers, rows} where rows are arrays in the same
// order as headers — this direct field-list-to-column mapping is what
// guarantees the downloaded file matches the selected category (plus
// whatever was explicitly added on top). extraFilter: see _searchStudents
// above. extraColumns: only ever passed by the full-admin caller — the
// viewer path below never supplies it, so a restricted viewer can't widen
// their download past their own granted category's columns.
async function _downloadByCategory(categoryName, filters, extraFilter, extraColumns) {
  const catRows = await sb(`field_categories?name=eq.${encodeURIComponent(categoryName)}&select=fields`);
  if (catRows?.error) return { result: 'error', message: catRows.error };
  if (!catRows.length) return { result: 'error', message: 'Category not found.' };
  const catFields = Array.isArray(catRows[0].fields) ? catRows[0].fields : [];
  const base = catFields.includes('student_id') ? catFields : ['student_id', ...catFields];
  const extra = (Array.isArray(extraColumns) ? extraColumns : []).map(c => String(c || '').trim()).filter(Boolean);
  const headers = [...new Set([...base, ...extra])];
  const rows = await _searchStudents(filters, headers, extraFilter);
  if (rows?.error) return { result: 'error', message: rows.error };
  return { result: 'success', headers, rows: rows.map(r => headers.map(h => r[h] ?? '')) };
}

// Actions a restricted viewer (not a full Admin) may call. Everything else
// on this route still requires _isAdmin, exactly as before this feature.
const VIEWER_SAFE_ACTIONS = new Set([
  'get_my_access', 'search_students', 'download_students_by_category', 'viewer_bulk_update_students',
  'get_class_tabs', 'get_class_student_tab_data', 'save_class_student_tab_data',
]);

// Device-to-server sync endpoint's actual logic — authenticated by matching
// ip+credentials against a registered attendance_devices row (see the
// ingest_punch_log bypass in POST, above the _isAdmin gate).
async function _ingestPunchLog(payload) {
  const { device_ip, api_username, api_password, punches } = payload; // punches: [{device_user_id, punch_time, verify_method}]
  const devRows = await sb(`attendance_devices?ip=eq.${encodeURIComponent(device_ip || '')}&is_active=eq.true`);
  if (devRows?.error || !devRows.length) return NextResponse.json({ result: 'error', message: 'Unknown or inactive device.' }, { status: 403 });
  const device = devRows[0];
  if (device.api_username && (device.api_username !== api_username || device.api_password !== api_password)) {
    return NextResponse.json({ result: 'error', message: 'Invalid device credentials.' }, { status: 403 });
  }
  if (!Array.isArray(punches) || !punches.length) return NextResponse.json({ result: 'error', message: 'No punches provided.' });
  const rows = await Promise.all(punches.map(async p => {
    // Best-effort match: try teacher_staff.app_users first, then students_data, by device_user_id.
    const staffMatch = await fetch(`${SB_URL}/rest/v1/app_users?user_id=eq.${encodeURIComponent(p.device_user_id)}&select=user_id`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'teacher_staff' } }).then(r => r.ok ? r.json() : []);
    let person_type = 'unmatched', person_id = null, matched = false;
    if (Array.isArray(staffMatch) && staffMatch.length) { person_type = 'staff'; person_id = p.device_user_id; matched = true; }
    else {
      const studentMatch = await sb(`students_data?student_id=eq.${encodeURIComponent(p.device_user_id)}&select=student_id`);
      if (!studentMatch?.error && studentMatch.length) { person_type = 'student'; person_id = p.device_user_id; matched = true; }
    }
    return { device_id: device.id, device_user_id: p.device_user_id, person_type, person_id, punch_time: p.punch_time || new Date().toISOString(), verify_method: p.verify_method || '', matched };
  }));
  const ins = await sb('attendance_punch_log', 'POST', rows);
  if (ins?.error) return NextResponse.json({ result: 'error', message: ins.error });
  await sb(`attendance_devices?id=eq.${encodeURIComponent(device.id)}`, 'PATCH', { last_sync_at: new Date().toISOString() });
  return NextResponse.json({ result: 'success', ingested: rows.length, unmatched: rows.filter(r => !r.matched).length });
}

async function _POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ result: 'error', message: 'Bad request' }, { status: 400 }); }
  const { action, payload = {}, user_id } = body;

  // A device calls this unattended — no teacher user_id, authenticated by
  // matching ip+credentials against a registered attendance_devices row
  // instead, so it must bypass the _isAdmin/viewer gate below entirely.
  if (action === 'ingest_punch_log') {
    return _ingestPunchLog(payload);
  }

  // Self-service: any authenticated caller (Admin included) may ask which
  // admin-console tabs THEIR OWN role currently opens, so the Faculty
  // Portal sidebar can show direct shortcuts to just those tabs — this
  // never reveals or lets anyone edit the matrix itself (that stays
  // Admin-only via get_admin_tab_visibility above).
  if (action === 'get_my_tab_access') {
    const roles = await _getUserRoles(user_id);
    const userGrants = await _getAdminTabUserGrants();
    const hasAnyUserGrant = Object.values(userGrants).some(list => Array.isArray(list) && list.includes(String(user_id)));
    if (!roles.length && !hasAnyUserGrant) return NextResponse.json({ result: 'success', tabs: [] });
    const matrix = await _getAdminTabVisibility();
    let tabs = Object.keys(ADMIN_TAB_ACTIONS).filter(tab => _isTabAllowed(tab, roles, matrix, user_id, userGrants));
    // Super-Admin-only tabs never come back for anyone else, regardless of
    // what the (Admin-editable) matrix says — see SUPER_ADMIN_ONLY_TABS.
    if (!_isSuperAdmin(user_id)) tabs = tabs.filter(tab => !SUPER_ADMIN_ONLY_TABS.has(tab));
    // fees_setup is an Accounts Admin screen, not a Student Portal tab - listing
    // it would flip the frontend's "has Student Portal access" flag for every
    // Accounts Admin user.
    tabs = tabs.filter(tab => tab !== 'fees_setup' && tab !== 'exam_seatplan');
    return NextResponse.json({ result: 'success', tabs });
  }

  // Any authenticated teacher/staff (not just Admin) may request their own
  // leave — scoped to their own user_id only, never trusting a teacher_id
  // the client might try to pass instead. (The old get_my_payslips branch
  // that used to live here was removed with the rest of the placeholder
  // payroll system — the client now calls get_my_payslips via
  // app/api/payroll-admin/route.js instead.)
  if (action === 'save_leave_request') {
    const selfRows = await fetch(`${SB_URL}/rest/v1/app_users?user_id=eq.${encodeURIComponent(user_id || '')}&select=user_id`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'teacher_staff' } }).then(r => r.ok ? r.json() : []);
    if (!Array.isArray(selfRows) || !selfRows.length) return NextResponse.json({ result: 'error', message: 'Not a recognized staff account.' }, { status: 403 });
    const { leave_type_id, start_date, end_date, reason } = payload;
    if (!start_date || !end_date) return NextResponse.json({ result: 'error', message: 'Start and end date required.' });
    const r = await sbTeacher('leave_requests', 'POST', { teacher_id: user_id, leave_type_id: leave_type_id || null, start_date, end_date, reason: reason || '' });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // Bus Stoppages registry — plain Admin-only (not part of the admin-tab
  // matrix below), lives in student.bus_stoppages so it's reusable later
  // for a full student bus fare list; Payroll's staff-child bus fare
  // entries look up fares from here by stoppage_id.
  if (action === 'get_bus_stoppages' || action === 'save_bus_stoppage' || action === 'delete_bus_stoppage') {
    if (!setupGranted() && !(await _isAdmin(user_id))) return NextResponse.json({ result: 'error', message: 'Admin access required.' }, { status: 403 });
    if (action === 'get_bus_stoppages') {
      const rows = await sb('bus_stoppages?select=*&order=name.asc');
      if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
      return NextResponse.json({ result: 'success', stoppages: rows });
    }
    if (action === 'save_bus_stoppage') {
      const { id, name, one_way_fare, round_trip_fare, is_active } = payload;
      if (!name) return NextResponse.json({ result: 'error', message: 'Name is required.' });
      const rowData = {
        name,
        one_way_fare: Number(one_way_fare) || 0,
        round_trip_fare: Number(round_trip_fare) || 0,
        is_active: is_active !== false,
      };
      const r = id
        ? await sb(`bus_stoppages?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
        : await sb('bus_stoppages', 'POST', rowData, { Prefer: 'return=representation' });
      if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
      return NextResponse.json({ result: 'success', stoppage: Array.isArray(r) ? r[0] : r });
    }
    if (action === 'delete_bus_stoppage') {
      const { id } = payload;
      if (!id) return NextResponse.json({ result: 'error', message: 'id required' });
      const r = await sb(`bus_stoppages?id=eq.${encodeURIComponent(id)}`, 'DELETE');
      if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
      return NextResponse.json({ result: 'success' });
    }
  }

  // Actions belonging to one of the admin-console tabs get gated by the
  // admin-configurable per-tab matrix instead of the plain _isAdmin check —
  // e.g. Payroll defaults to Admin/HR only, not Student Portal Admin, and
  // an Admin can widen/narrow any tab from the Access tab. An action shared
  // across several tabs (e.g. get_staff_directory) only needs ONE of them
  // to clear. Once cleared, treat the caller as admin for the rest of this
  // handler, same as the plain _isAdmin path below.
  //
  // A few of these (search_students, download_students_by_category) are
  // ALSO dual-purpose viewer-safe actions — a restricted viewer with a
  // Field Category grant calls the exact same action name the Access tab's
  // admin UI does, branching on `isAdmin` further down. Failing the tab
  // matrix must NOT hard-reject those — it must fall through with
  // isAdmin=false so the VIEWER_SAFE_ACTIONS check below gets a chance to
  // admit a genuine viewer, same as it always has.
  const tabKeys = _tabKeysForAction(action);
  let isAdmin;
  // Super-Admin-only wall — checked before the normal 'Admin' pass-through
  // both branches below give, so it can't be bypassed by any role or by
  // widening the (Admin-editable) tab-visibility matrix.
  if (tabKeys.some(tk => SUPER_ADMIN_ONLY_TABS.has(tk)) || SUPER_ADMIN_ONLY_ACTIONS.has(action)) {
    if (!_isSuperAdmin(user_id)) {
      return NextResponse.json({ result: 'error', message: 'Super Admin access required.' }, { status: 403 });
    }
    isAdmin = true;
  } else if (setupGranted()) {
    isAdmin = true;
  } else if (STAFF_OPEN_ACTIONS.has(action)) {
    const roles = await _getUserRoles(user_id);
    if (!roles.length) return NextResponse.json({ result: 'error', message: 'Not a recognized staff account.' }, { status: 403 });
    isAdmin = true;
  } else if (tabKeys.length) {
    const roles = await _getUserRoles(user_id);
    const [matrix, userGrants] = await Promise.all([_getAdminTabVisibility(), _getAdminTabUserGrants()]);
    isAdmin = _isSuperAdmin(user_id) || tabKeys.some(tk => _isTabAllowed(tk, roles, matrix, user_id, userGrants));
    if (!isAdmin && !VIEWER_SAFE_ACTIONS.has(action)) {
      return NextResponse.json({ result: 'error', message: 'This module requires additional permissions.' }, { status: 403 });
    }
  } else {
    isAdmin = await _isAdmin(user_id);
  }
  let viewerCategories = [];
  let classGrants = [];
  if (!isAdmin) {
    if (!VIEWER_SAFE_ACTIONS.has(action)) {
      return NextResponse.json({ result: 'error', message: 'Admin access required.' }, { status: 403 });
    }
    [viewerCategories, classGrants] = await Promise.all([_getViewerCategories(user_id), _getClassAccessGrants(user_id)]);
    if (!viewerCategories.length && !classGrants.length) {
      return NextResponse.json({ result: 'error', message: 'No data access has been granted to this account.' }, { status: 403 });
    }
  }

  // ── Viewer-only actions (isAdmin === false, viewerCategories/classGrants non-empty) ──
  if (!isAdmin && action === 'get_my_access') {
    const fields = await _getViewerFields(user_id);
    const editableFields = await _getEditorFields(user_id);
    return NextResponse.json({ result: 'success', categories: viewerCategories, fields, editable_fields: editableFields, classAccess: classGrants });
  }
  if (!isAdmin && action === 'search_students') {
    // Class-wide grants see every core field for matching students, taking
    // priority on overlap; each field-category grant then fills in the rest
    // (limited to its own fields, and — if it has a row_filter — limited to
    // students matching that filter too) for whoever isn't already covered.
    const results = [];
    const seen = new Set();
    if (classGrants.length) {
      const fullRows = await _searchStudents(payload, null);
      if (!fullRows?.error) {
        fullRows.forEach(r => { if (classGrants.some(g => _studentMatchesGrant(r, g))) { seen.add(r.student_id); results.push(r); } });
      }
    }
    const grants = await _getViewerGrants(user_id);
    for (const g of grants) {
      const catRows = await _searchStudents(payload, g.fields, g.row_filter);
      if (!catRows?.error) catRows.forEach(r => { if (!seen.has(r.student_id)) { seen.add(r.student_id); results.push(r); } });
    }
    const allKeys = new Set();
    results.forEach(r => Object.keys(r).forEach(k => allKeys.add(k)));
    const headers = allKeys.size ? [...allKeys] : [];
    return NextResponse.json({ result: 'success', headers, rows: results });
  }
  if (!isAdmin && action === 'download_students_by_category') {
    const { category_name } = payload;
    if (!viewerCategories.includes(category_name)) {
      return NextResponse.json({ result: 'error', message: 'That category has not been granted to this account.' }, { status: 403 });
    }
    const grants = await _getViewerGrants(user_id);
    const grant = grants.find(g => g.category_name === category_name);
    return NextResponse.json(await _downloadByCategory(category_name, payload, grant && grant.row_filter));
  }
  if (!isAdmin && action === 'get_class_tabs') {
    if (!classGrants.length) return NextResponse.json({ result: 'error', message: 'No class access granted.' }, { status: 403 });
    const tabRows = await sb('portal_tabs?select=tab_name,is_enabled&order=sort_order.asc,id.asc');
    if (tabRows?.error) return NextResponse.json({ result: 'error', message: tabRows.error });
    return NextResponse.json({ result: 'success', tabs: (tabRows || []).filter(t => t.is_enabled).map(t => ({ tab_name: t.tab_name })) });
  }
  if (!isAdmin && action === 'get_class_student_tab_data') {
    if (!classGrants.length) return NextResponse.json({ result: 'error', message: 'No class access granted.' }, { status: 403 });
    const { student_id, tab_name } = payload || {};
    if (!student_id || !tab_name) return NextResponse.json({ result: 'error', message: 'student_id and tab_name required.' });
    const studentRows = await sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}&select=*`);
    if (studentRows?.error || !studentRows.length) return NextResponse.json({ result: 'error', message: 'Student not found.' });
    const grant = classGrants.find(g => _studentMatchesGrant(studentRows[0], g));
    if (!grant) return NextResponse.json({ result: 'error', message: 'This student is outside your granted class access.' }, { status: 403 });
    const tabRows = await sb(`portal_tabs?tab_name=eq.${encodeURIComponent(tab_name)}&select=fields_json`);
    if (tabRows?.error || !tabRows.length) return NextResponse.json({ result: 'error', message: 'Tab not found.' });
    let fields = [];
    try { fields = JSON.parse(tabRows[0].fields_json || '[]'); } catch {}
    const subRows = await sb(`portal_submissions?student_id=eq.${encodeURIComponent(student_id)}&tab_name=eq.${encodeURIComponent(tab_name)}&select=data`);
    const data = (!subRows?.error && subRows.length) ? subRows[0].data : {};
    return NextResponse.json({ result: 'success', fields, data: data || {}, can_edit: !!grant.can_edit });
  }
  if (!isAdmin && action === 'save_class_student_tab_data') {
    if (!classGrants.length) return NextResponse.json({ result: 'error', message: 'No class access granted.' }, { status: 403 });
    const { student_id, tab_name, data } = payload || {};
    if (!student_id || !tab_name) return NextResponse.json({ result: 'error', message: 'student_id and tab_name required.' });
    const studentRows = await sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}&select=*`);
    if (studentRows?.error || !studentRows.length) return NextResponse.json({ result: 'error', message: 'Student not found.' });
    const grant = classGrants.find(g => _studentMatchesGrant(studentRows[0], g));
    if (!grant || !grant.can_edit) return NextResponse.json({ result: 'error', message: 'You do not have edit access for this student.' }, { status: 403 });
    const cleanData = (data && typeof data === 'object') ? data : {};
    const existing = await sb(`portal_submissions?student_id=eq.${encodeURIComponent(student_id)}&tab_name=eq.${encodeURIComponent(tab_name)}&select=id`);
    const r = (!existing?.error && existing.length)
      ? await sb(`portal_submissions?id=eq.${existing[0].id}`, 'PATCH', { data: cleanData, submitted_at: new Date().toISOString() })
      : await sb('portal_submissions', 'POST', { student_id, tab_name, data: cleanData });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (!isAdmin && action === 'viewer_bulk_update_students') {
    const { student_ids, updates } = payload;
    const ids = Array.isArray(student_ids) ? [...new Set(student_ids.map(s => String(s || '').trim()).filter(Boolean))] : [];
    if (!ids.length) return NextResponse.json({ result: 'error', message: 'Select at least one student.' });

    const rows = await sb(`students_data?student_id=in.(${ids.map(encodeURIComponent).join(',')})&select=*`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    const byId = {}; rows.forEach(r => { byId[r.student_id] = r; });

    const editorGrants = (await _getViewerGrants(user_id)).filter(g => g.can_edit);
    if (!editorGrants.length && !classGrants.some(g => g.can_edit)) {
      return NextResponse.json({ result: 'error', message: 'You do not have edit access to any category.' }, { status: 403 });
    }

    const rawUpdates = (updates && typeof updates === 'object') ? updates : {};
    let updated = 0; const errors = [];
    for (const id of ids) {
      const student = byId[id];
      if (!student) { errors.push(`${id}: not found`); continue; }
      // A student may be covered by several grants at once (class-wide,
      // and/or one or more field categories each with their own optional
      // row_filter) — the fields this specific student may have changed is
      // the union of every grant that actually applies to THEM, never
      // trusting the client's claim of what it's allowed to edit.
      const fullAccess = classGrants.some(g => g.can_edit && _studentMatchesGrant(student, g));
      const allowedFields = new Set();
      editorGrants.forEach(g => { if (_rowMatchesFilter(student, g.row_filter)) g.fields.forEach(f => allowedFields.add(f)); });
      const cleanUpdates = fullAccess
        ? Object.fromEntries(Object.entries(rawUpdates).filter(([k, v]) => k !== 'student_id' && k !== 'id' && v !== '' && v !== null && v !== undefined))
        : Object.fromEntries(Object.entries(rawUpdates).filter(([k, v]) => allowedFields.has(k) && k !== 'student_id' && v !== '' && v !== null && v !== undefined));
      if (!Object.keys(cleanUpdates).length) continue; // nothing this caller may change for this student — silently skip
      const r = await sb(`students_data?student_id=eq.${encodeURIComponent(id)}`, 'PATCH', cleanUpdates);
      if (r?.error) errors.push(`${id}: ${r.error}`); else updated++;
    }
    if (!updated && !errors.length) return NextResponse.json({ result: 'error', message: 'You do not have edit access to any of the fields you tried to change for these students.' });
    return NextResponse.json({ result: errors.length ? 'partial' : 'success', updated, errors });
  }

  // ── Notices ─────────────────────────────────────────────────────────────
  if (action === 'get_notices_admin') {
    const rows = await sb('portal_notices?order=sort_order.asc,id.asc');
    return NextResponse.json((rows && !rows.error) ? rows : []);
  }
  if (action === 'save_notice') {
    const { id, title, subtitle, body: noticeBody, is_enabled } = payload;
    const rowData = { title: title || '', subtitle: subtitle || '', body: noticeBody || '', is_enabled: is_enabled !== false, updated_at: new Date().toISOString() };
    if (id) {
      await sb(`portal_notices?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData);
      return NextResponse.json({ result: 'success', id });
    }
    const existing = await sb('portal_notices?select=sort_order&order=sort_order.desc&limit=1');
    const nextOrder = (existing && !existing.error && existing.length) ? existing[0].sort_order + 1 : 0;
    const created = await sb('portal_notices', 'POST', { ...rowData, sort_order: nextOrder });
    return NextResponse.json({ result: 'success', id: (created && !created.error && created[0]) ? created[0].id : null });
  }
  if (action === 'delete_notice') {
    const { id } = payload;
    if (!id) return NextResponse.json({ result: 'error', message: 'id required.' });
    await sb(`portal_notices?id=eq.${encodeURIComponent(id)}`, 'DELETE');
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'reorder_notices') {
    const { ids } = payload;
    if (!Array.isArray(ids)) return NextResponse.json({ result: 'error', message: 'ids array required.' });
    await Promise.all(ids.map((id, i) => sb(`portal_notices?id=eq.${encodeURIComponent(id)}`, 'PATCH', { sort_order: i })));
    return NextResponse.json({ result: 'success' });
  }

  // ── Tabs (builder) ──────────────────────────────────────────────────────
  if (action === 'get_tabs') {
    const { student_id } = payload;
    const tabRows = await sb('portal_tabs?order=sort_order.asc,id.asc');
    if (tabRows?.error) return NextResponse.json([]);
    const allTabs = (tabRows || []).map(t => ({
      tab_name: t.tab_name,
      fields_json: t.fields_json || '[]',
      is_enabled: t.is_enabled,
      condition_json: t.condition_json || '{}',
      icon_class: t.icon_class || 'bi-folder-fill',
      default_editable: t.default_editable || 'YES',
      include_fields_json: t.include_fields_json || '[]',
    }));
    if (!student_id || student_id === 'admin') return NextResponse.json(allTabs);

    const profileRows = await sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}&select=*`);
    const profile = (profileRows && !profileRows.error && profileRows[0]) ? profileRows[0] : { student_id };
    const subRows = await sb(`portal_submissions?student_id=eq.${encodeURIComponent(student_id)}&select=tab_name`);
    const submissions = subRows?.error ? [] : subRows;

    const visible = [];
    for (const tab of allTabs) {
      if (!tab.is_enabled) continue;
      let condObj = null;
      try { condObj = JSON.parse(tab.condition_json || '{}'); } catch {}
      if (!condObj || !(condObj.rules?.length)) { visible.push(tab); continue; }
      const results = await Promise.all(condObj.rules.map(r => evalRule(r, profile, submissions)));
      const pass = condObj.logic === 'OR' ? results.some(Boolean) : results.every(Boolean);
      if (pass) visible.push(tab);
    }
    return NextResponse.json(visible);
  }
  if (action === 'save_tab') {
    const { tab_name, fields_json, is_enabled, condition_json, icon_class, default_editable, include_fields_json } = payload;
    if (!tab_name) return NextResponse.json({ result: 'error', message: 'Tab name required.' });
    const existing = await sb(`portal_tabs?tab_name=eq.${encodeURIComponent(tab_name)}`);
    if (existing?.error) return NextResponse.json({ result: 'error', message: 'Could not look up existing tab: ' + existing.error });
    const rowData = { tab_name, fields_json, is_enabled, condition_json, icon_class, default_editable, include_fields_json };
    const writeRes = existing.length
      ? await sb(`portal_tabs?tab_name=eq.${encodeURIComponent(tab_name)}`, 'PATCH', rowData)
      : await sb('portal_tabs', 'POST', { ...rowData, sort_order: 0 });
    if (writeRes?.error) return NextResponse.json({ result: 'error', message: 'Save failed: ' + writeRes.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'delete_tab') {
    const r = await sb(`portal_tabs?tab_name=eq.${encodeURIComponent(payload.tab_name)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Group Forms — team sign-up (e.g. Science Fair) in the student portal.
  // Admin CRUD only, reading/writing the exact same student.group_forms /
  // group_form_teams / group_form_team_members / group_form_team_invites
  // tables ccpc-students owns (migration_group_forms.sql, run once in
  // Supabase) — the invite/accept/leave workflow itself only exists over
  // there, where students actually log in. "Group Form" is the admin-built
  // template; "Team" is the student-built roster inside one.
  // ══════════════════════════════════════════════════════════════════════════

  // ── Get Group Forms (admin — always the full list, enabled or not) ─────────
  if (action === 'get_group_forms') {
    const rows = await sb('group_forms?order=sort_order.asc,id.asc');
    if (rows?.error) return NextResponse.json([]);
    return NextResponse.json(Array.isArray(rows) ? rows : []);
  }

  // ── Save Group Form Config ───────────────────────────────────────────────
  if (action === 'save_group_form') {
    const { id, title, header, sub_header, description, icon_class, cover_photo_url, max_team_size, members_required, fields_json, eligibility_json, condition_json, accepting_condition_json, reference_number_json, judging_criteria_json, judging_rubric_sets_json, judges_sheet_layout_json, judges_combined_layout_json, judges_sort_json, judges_link_fields_json, is_enabled, accepting_new, lock_when_closed, archived, sort_order } = payload;

    if (id) {
      // Archived is the one thing an archived form can still change — every
      // other edit is refused until it's unarchived first, same reasoning as
      // every team-level action below (ARCHIVED_READONLY_MESSAGE). The one
      // other exception: remembering a Judges Sheet/Combined Result print
      // layout isn't really editing the form, it's a print preference —
      // archived forms stay fully printable by design, so a call that only
      // ever touches these two fields skips the block too.
      const onlyLayoutChange = (judges_sheet_layout_json !== undefined || judges_combined_layout_json !== undefined || judges_sort_json !== undefined || judges_link_fields_json !== undefined)
        && title === undefined && header === undefined && sub_header === undefined && description === undefined
        && icon_class === undefined && cover_photo_url === undefined && max_team_size === undefined
        && members_required === undefined && fields_json === undefined && eligibility_json === undefined
        && condition_json === undefined && accepting_condition_json === undefined && reference_number_json === undefined
        && judging_criteria_json === undefined && is_enabled === undefined && accepting_new === undefined
        && lock_when_closed === undefined && sort_order === undefined;
      const existingRow = await sb(`group_forms?id=eq.${encodeURIComponent(id)}&select=archived`);
      const wasArchived = !existingRow?.error && existingRow[0] && existingRow[0].archived;
      if (wasArchived && archived !== false && !onlyLayoutChange) {
        return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });
      }
      // Partial update — only touches fields actually sent. The admin
      // card's Active/Open switches call this with just {id, is_enabled}
      // or {id, accepting_new}; building a full row with fallback defaults
      // for everything else here would silently overwrite the title, icon
      // and — worst of all — reset fields_json to '[]', wiping every field
      // on a simple toggle click.
      const rowData = { updated_at: new Date().toISOString() };
      if (archived !== undefined) { rowData.archived = !!archived; rowData.archived_at = archived ? new Date().toISOString() : null; }
      if (title !== undefined) {
        if (!String(title).trim()) return NextResponse.json({ result: 'error', message: 'Title required.' });
        rowData.title = String(title).trim();
      }
      if (header !== undefined) rowData.header = header || null;
      if (sub_header !== undefined) rowData.sub_header = sub_header || null;
      if (description !== undefined) rowData.description = description || null;
      if (icon_class !== undefined) rowData.icon_class = icon_class || 'bi-people-fill';
      if (cover_photo_url !== undefined) rowData.cover_photo_url = cover_photo_url || null;
      if (max_team_size !== undefined) rowData.max_team_size = Math.max(1, Number(max_team_size) || 4);
      if (members_required !== undefined) rowData.members_required = !!members_required;
      if (fields_json !== undefined) rowData.fields_json = fields_json || '[]';
      if (eligibility_json !== undefined) rowData.eligibility_json = eligibility_json || '{}';
      if (condition_json !== undefined) rowData.condition_json = condition_json || '{}';
      if (accepting_condition_json !== undefined) rowData.accepting_condition_json = accepting_condition_json || '{}';
      if (reference_number_json !== undefined) rowData.reference_number_json = reference_number_json || '{"enabled":false,"parts":[],"seq_digits":3}';
      if (judging_criteria_json !== undefined) rowData.judging_criteria_json = judging_criteria_json || '[]';
      if (judging_rubric_sets_json !== undefined) rowData.judging_rubric_sets_json = judging_rubric_sets_json || '[]';
      // Written by the Judges Sheet / Combined Result modals themselves
      // (on Print, and from their own Save Layout button) — not part of
      // the admin's own form-editor fields above, just piggybacking on
      // this same partial-update action.
      if (judges_sheet_layout_json !== undefined) rowData.judges_sheet_layout_json = judges_sheet_layout_json || '{}';
      if (judges_combined_layout_json !== undefined) rowData.judges_combined_layout_json = judges_combined_layout_json || '{}';
      // Judges' default sort order (and whether it's locked) — set from the
      // roster's "Judges Sort" panel, consumed by the judge's own page.
      if (judges_sort_json !== undefined) rowData.judges_sort_json = judges_sort_json || '{}';
      // Which non-score info fields show on the judge's own page — set from
      // the roster's "Judge Link Columns" panel.
      if (judges_link_fields_json !== undefined) rowData.judges_link_fields_json = judges_link_fields_json || '[]';
      if (is_enabled !== undefined) rowData.is_enabled = !!is_enabled;
      if (accepting_new !== undefined) rowData.accepting_new = !!accepting_new;
      if (lock_when_closed !== undefined) rowData.lock_when_closed = !!lock_when_closed;
      if (sort_order !== undefined) rowData.sort_order = sort_order;
      const writeRes = await sb(`group_forms?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData);
      if (writeRes?.error) return NextResponse.json({ result: 'error', message: 'Save failed: ' + writeRes.error });
      return NextResponse.json({ result: 'success' });
    }

    // Create — every field gets a real default.
    if (!title || !String(title).trim()) return NextResponse.json({ result: 'error', message: 'Title required.' });
    const rowData = {
      title: String(title).trim(),
      header: header || null,
      sub_header: sub_header || null,
      description: description || null,
      icon_class: icon_class || 'bi-people-fill',
      cover_photo_url: cover_photo_url || null,
      max_team_size: Math.max(1, Number(max_team_size) || 4),
      members_required: !!members_required,
      fields_json: fields_json || '[]',
      eligibility_json: eligibility_json || '{}',
      condition_json: condition_json || '{}',
      accepting_condition_json: accepting_condition_json || '{}',
      reference_number_json: reference_number_json || '{"enabled":false,"parts":[],"seq_digits":3}',
      judging_criteria_json: judging_criteria_json || '[]',
      is_enabled: is_enabled !== false,
      accepting_new: accepting_new !== false,
      lock_when_closed: !!lock_when_closed,
      sort_order: sort_order || 0,
    };
    const writeRes = await sb('group_forms', 'POST', rowData);
    if (writeRes?.error) return NextResponse.json({ result: 'error', message: 'Save failed: ' + writeRes.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Upload a Group Form's cover photo ────────────────────────────────────
  // Returns a public URL for the admin to attach via save_group_form's
  // cover_photo_url — deliberately doesn't touch group_forms itself, so it
  // works the same whether editing an existing form or still filling in a
  // brand-new one that has no id yet. Same "students" storage bucket (and
  // its 130KB file-size limit) the profile-photo uploader already uses,
  // just a differently-prefixed, uniquely-named file — no new bucket needed.
  if (action === 'upload_group_form_cover') {
    const { photo_base64 } = payload;
    if (!photo_base64) return NextResponse.json({ result: 'error', message: 'Photo required.' });
    const raw = String(photo_base64).replace(/^data:[^;]+;base64,/, '');
    const binary = atob(raw);
    const buf = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) buf[i] = binary.charCodeAt(i);
    const contentType = (String(photo_base64).match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
    const key = `group_form_cover_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;

    const uploadRes = await fetch(`${SB_URL}/storage/v1/object/students/${key}`, {
      method: 'POST',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': contentType, 'x-upsert': 'true' },
      body: buf,
    });
    if (!uploadRes.ok) return NextResponse.json({ result: 'error', message: 'Upload failed: ' + (await uploadRes.text()).slice(0, 200) });

    const publicUrl = `${SB_URL}/storage/v1/object/public/students/${key}`;
    return NextResponse.json({ result: 'success', url: publicUrl });
  }

  // ── Delete Group Form ────────────────────────────────────────────────────
  // Cascades to every team/member/invite under it, same as delete_tab
  // cascading to portal_submissions above.
  if (action === 'delete_group_form') {
    const { id } = payload;
    if (!id) return NextResponse.json({ result: 'error', message: 'id required.' });
    await sb(`group_form_team_invites?group_form_id=eq.${encodeURIComponent(id)}`, 'DELETE');
    await sb(`group_form_team_members?group_form_id=eq.${encodeURIComponent(id)}`, 'DELETE');
    await sb(`group_form_teams?group_form_id=eq.${encodeURIComponent(id)}`, 'DELETE');
    const r = await sb(`group_forms?id=eq.${encodeURIComponent(id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── View every team under one Group Form ─────────────────────────────────
  if (action === 'get_group_form_roster') {
    const { group_form_id } = payload;
    if (!group_form_id) return NextResponse.json({ result: 'error', message: 'group_form_id required.' });
    const [teams, members, invites] = await Promise.all([
      sb(`group_form_teams?group_form_id=eq.${encodeURIComponent(group_form_id)}&order=created_at.asc,id.asc`),
      sb(`group_form_team_members?group_form_id=eq.${encodeURIComponent(group_form_id)}`),
      sb(`group_form_team_invites?group_form_id=eq.${encodeURIComponent(group_form_id)}&status=eq.pending`),
    ]);
    if (teams?.error) return NextResponse.json({ result: 'error', message: teams.error });
    const memberList = Array.isArray(members) ? members : [];
    const inviteList = Array.isArray(invites) ? invites : [];
    const ids = [...new Set([...memberList.map(m => m.student_id), ...inviteList.map(i => i.invited_student_id)])];
    const nameById = {};
    if (ids.length) {
      // Broader select than just enough to label a chip — powers the
      // roster card's clickable "full student info + call" popup.
      const profRows = await sb(`students_data?student_id=in.(${ids.map(encodeURIComponent).join(',')})&select=student_id,student_name,class,section,roll,house,session,phone_number,father_phone,mother_phone,fathers_name,mothers_name,photo`);
      (Array.isArray(profRows) ? profRows : []).forEach(p => { nameById[p.student_id] = p; });
    }
    const membersByTeam = {};
    memberList.forEach(m => { (membersByTeam[m.team_id] = membersByTeam[m.team_id] || []).push({ ...m, profile: nameById[m.student_id] || null }); });
    const invitesByTeam = {};
    inviteList.forEach(i => { (invitesByTeam[i.team_id] = invitesByTeam[i.team_id] || []).push({ ...i, profile: nameById[i.invited_student_id] || null }); });
    const teamRows = (Array.isArray(teams) ? teams : []).map(t => ({
      ...t,
      members: membersByTeam[t.id] || [],
      pending_invites: invitesByTeam[t.id] || [],
    }));
    return NextResponse.json({ result: 'success', teams: teamRows });
  }

  // ── Create a team directly (admin override) ──────────────────────────────
  // ccpc-students' own create_group checks is_enabled/accepting_new/
  // condition_json/accepting_condition_json/hasProfilePhoto before letting a
  // student start a team -- all of those are student-self-service gates, not
  // data-integrity rules, so an admin creating a team on someone's behalf
  // (e.g. a late registrant, or seeding teams before the form goes public)
  // deliberately skips every one of them. Still goes through the same
  // rpc/group_team_create RPC as the student flow, so the one rule that IS a
  // real integrity constraint -- a student can't be leader/member of two
  // active teams for the same form -- still applies via its own UNIQUE
  // constraint, same as it always has.
  //
  // Unlike create_group, this does NOT auto-assign a reference number --
  // that logic (buildReferenceNumber) only lives in ccpc-students' route.js.
  // If the form uses reference numbers, use ccpc-students' admin roster's
  // "Backfill Ref#" button afterward to fill it in.
  if (action === 'admin_create_team') {
    const { group_form_id, leader_student_id } = payload;
    if (!group_form_id || !leader_student_id) return NextResponse.json({ result: 'error', message: 'group_form_id and leader_student_id required.' });
    if (await groupFormArchived(group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });
    const studentRows = await sb(`students_data?student_id=eq.${encodeURIComponent(leader_student_id)}&select=student_id`);
    if (studentRows?.error) return NextResponse.json({ result: 'error', message: studentRows.error });
    if (!Array.isArray(studentRows) || !studentRows.length) return NextResponse.json({ result: 'error', message: 'No student found with that ID.' });
    const res = await sb('rpc/group_team_create', 'POST', { p_group_form_id: group_form_id, p_leader_id: leader_student_id, p_group_data: {} });
    if (res?.error) return NextResponse.json({ result: 'error', message: rpcErrorMessage(res.error) });
    return NextResponse.json({ result: 'success', team_id: res });
  }

  // ── Judges (digital scoring) ─────────────────────────────────────────────
  // A judge is NOT a staff account — access_code is their whole identity,
  // checked by the separate, unauthenticated app/api/judge-scoring/route.js
  // (never this file — that route can't reach any other action here). These
  // five actions are the admin-only management side: create/list/enable-
  // disable/regenerate-code/delete, plus a read of every score so the print
  // engine can pivot them client-side. Archiving only blocks a judge's own
  // write (judge-scoring/route.js checks that); every read here stays open
  // regardless, same as every other admin read on an archived form.
  if (action === 'admin_list_judges') {
    const { group_form_id } = payload;
    if (!group_form_id) return NextResponse.json({ result: 'error', message: 'group_form_id required.' });
    const rows = await sb(`group_form_judges?group_form_id=eq.${encodeURIComponent(group_form_id)}&order=sort_order.asc,created_at.asc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', judges: Array.isArray(rows) ? rows : [] });
  }
  if (action === 'admin_create_judge') {
    const { group_form_id, name } = payload;
    if (!group_form_id || !String(name || '').trim()) return NextResponse.json({ result: 'error', message: 'group_form_id and name required.' });
    // Collision odds on a 12-hex-char code are astronomically small, but the
    // UNIQUE constraint is the real guarantee — retry once on the rare miss
    // rather than trusting randomness alone.
    for (let attempt = 0; attempt < 3; attempt++) {
      const access_code = randomBytes(6).toString('hex');
      const ins = await sb('group_form_judges', 'POST', { group_form_id, name: String(name).trim(), access_code });
      if (!ins?.error) return NextResponse.json({ result: 'success', judge: Array.isArray(ins) ? ins[0] : ins });
      if (!/duplicate key|23505/i.test(ins.error)) return NextResponse.json({ result: 'error', message: ins.error });
    }
    return NextResponse.json({ result: 'error', message: 'Could not generate a unique access code — try again.' });
  }
  if (action === 'admin_update_judge') {
    const { id, name, is_enabled, scope_dimension, scope_value } = payload;
    if (!id) return NextResponse.json({ result: 'error', message: 'id required.' });
    const rowData = {};
    if (name !== undefined) {
      if (!String(name).trim()) return NextResponse.json({ result: 'error', message: 'Name required.' });
      rowData.name = String(name).trim();
    }
    if (is_enabled !== undefined) rowData.is_enabled = !!is_enabled;
    // Same dimension/value vocabulary as a reviewer rule — 'all' (the
    // default) sees every team on the form; anything else scopes this
    // judge to one slice (a class, a house, an eligibility band, or one
    // answer value), enforced both here (what get_roster returns) and in
    // the judge-scoring route's save_score (a judge can't score a team
    // outside their own scope even by guessing its team_id).
    if (scope_dimension !== undefined) rowData.scope_dimension = scope_dimension || 'all';
    if (scope_value !== undefined) rowData.scope_value = scope_value || null;
    const r = await sb(`group_form_judges?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'admin_regenerate_judge_code') {
    const { id } = payload;
    if (!id) return NextResponse.json({ result: 'error', message: 'id required.' });
    for (let attempt = 0; attempt < 3; attempt++) {
      const access_code = randomBytes(6).toString('hex');
      const r = await sb(`group_form_judges?id=eq.${encodeURIComponent(id)}`, 'PATCH', { access_code });
      if (!r?.error) return NextResponse.json({ result: 'success', access_code });
      if (!/duplicate key|23505/i.test(r.error)) return NextResponse.json({ result: 'error', message: r.error });
    }
    return NextResponse.json({ result: 'error', message: 'Could not generate a unique access code — try again.' });
  }
  if (action === 'admin_delete_judge') {
    const { id } = payload;
    if (!id) return NextResponse.json({ result: 'error', message: 'id required.' });
    await sb(`group_form_judge_scores?judge_id=eq.${encodeURIComponent(id)}`, 'DELETE');
    const r = await sb(`group_form_judges?id=eq.${encodeURIComponent(id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  // Every score row for the form, every judge — the print engine (per-judge
  // live mode and the Combined Result sheet) pivots this client-side rather
  // than needing a second, judge-scoped action.
  if (action === 'admin_get_judge_scores') {
    const { group_form_id } = payload;
    if (!group_form_id) return NextResponse.json({ result: 'error', message: 'group_form_id required.' });
    const rows = await sb(`group_form_judge_scores?group_form_id=eq.${encodeURIComponent(group_form_id)}`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', scores: Array.isArray(rows) ? rows : [] });
  }
  // ── Admin correcting a judge's own score for one team ───────────────────
  // Same validation as the judge's own save_score in app/judge/[code]/
  // route.js (every score within [0, that criterion's max]), just callable
  // by an admin directly instead of needing the judge to reopen their own
  // link — e.g. fixing a typo a judge reported, or entering a score for a
  // judge who scored on paper. Deliberately does NOT check the judge's own
  // scope_dimension/scope_value — an admin correcting a number isn't the
  // same thing as a judge browsing their own assigned slice, and the admin
  // already passed the tab-gate above to reach this action at all.
  if (action === 'admin_save_judge_score') {
    const { judge_id, team_id, scores } = payload;
    if (!judge_id || !team_id || !scores || typeof scores !== 'object' || Array.isArray(scores)) {
      return NextResponse.json({ result: 'error', message: 'judge_id, team_id and scores required.' });
    }
    const judgeRows = await sb(`group_form_judges?id=eq.${encodeURIComponent(judge_id)}&select=group_form_id`);
    const judge = Array.isArray(judgeRows) && judgeRows[0];
    if (!judge) return NextResponse.json({ result: 'error', message: 'Judge not found.' });
    if (await groupFormArchived(judge.group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });
    const teamRows = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}&group_form_id=eq.${encodeURIComponent(judge.group_form_id)}&select=id,group_data`);
    if (!Array.isArray(teamRows) || !teamRows.length) return NextResponse.json({ result: 'error', message: 'Invalid team.' });
    const team = teamRows[0];
    const formRows = await sb(`group_forms?id=eq.${encodeURIComponent(judge.group_form_id)}&select=judging_criteria_json,judging_rubric_sets_json,fields_json`);
    const form = Array.isArray(formRows) && formRows[0];
    let defaultCriteria = []; try { defaultCriteria = JSON.parse(form?.judging_criteria_json || '[]') || []; } catch (e) {}
    let rubricSets = []; try { rubricSets = JSON.parse(form?.judging_rubric_sets_json || '[]') || []; } catch (e) {}
    let fields = []; try { fields = JSON.parse(form?.fields_json || '[]') || []; } catch (e) {}
    const leaderRows = await sb(`group_form_team_members?team_id=eq.${encodeURIComponent(team_id)}&role=eq.leader&select=student_id`);
    const leaderId = Array.isArray(leaderRows) && leaderRows[0] ? leaderRows[0].student_id : null;
    const leaderProfRows = leaderId ? await sb(`students_data?student_id=eq.${encodeURIComponent(leaderId)}&select=house`) : [];
    const leaderProfile = (Array.isArray(leaderProfRows) && leaderProfRows[0]) || null;
    const teamFacts = {
      house: (leaderProfile && leaderProfile.house) || '',
      category: answerByNameServer(fields, team.group_data, /^category$/i) || '',
      group: (team.group_data || {}).group || '',
      group_data: team.group_data,
    };
    const rubric = resolveRubric(judge_id, teamFacts, rubricSets, defaultCriteria);
    const criteria = rubric.criteria || [];
    const byKey = {}; criteria.forEach(c => { byKey[c.key] = c; });
    const sanitized = {};
    for (const key of Object.keys(scores)) {
      const c = byKey[key];
      if (!c) return NextResponse.json({ result: 'error', message: 'Unknown criterion.' });
      const v = Number(scores[key]);
      if (!Number.isFinite(v) || v < 0 || v > Number(c.max)) {
        return NextResponse.json({ result: 'error', message: `"${c.label}" must be between 0 and ${c.max}.` });
      }
      sanitized[key] = v;
    }
    const r = await sb('group_form_judge_scores?on_conflict=judge_id,team_id', 'POST', {
      group_form_id: judge.group_form_id, judge_id, team_id, scores_json: JSON.stringify(sanitized), updated_at: new Date().toISOString(),
    }, { Prefer: 'resolution=merge-duplicates,return=minimal' });
    if (r?.error) return NextResponse.json({ result: 'error', message: 'Could not save: ' + r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Reviewer routing rules (admin-configured, group_forms tab) ───────────
  if (action === 'get_group_form_reviewer_rules') {
    const { group_form_id } = payload;
    if (!group_form_id) return NextResponse.json({ result: 'error', message: 'group_form_id required.' });
    const rows = await sb(`group_form_reviewer_rules?group_form_id=eq.${encodeURIComponent(group_form_id)}&order=created_at.asc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', rules: Array.isArray(rows) ? rows : [] });
  }
  // Full replace-all per form — same idiom set_class_access_grants/
  // save_teacher_class_assignment already use elsewhere in this file.
  if (action === 'save_group_form_reviewer_rules') {
    const { group_form_id, rules } = payload;
    if (!group_form_id) return NextResponse.json({ result: 'error', message: 'group_form_id required.' });
    const del = await sb(`group_form_reviewer_rules?group_form_id=eq.${encodeURIComponent(group_form_id)}`, 'DELETE');
    if (del?.error) return NextResponse.json({ result: 'error', message: del.error });
    const clean = (Array.isArray(rules) ? rules : [])
      .filter(r => r && r.dimension && (r.dimension === 'all' || String(r.value || '').trim()))
      .map(r => ({
        group_form_id,
        dimension: r.dimension,
        value: r.dimension === 'all' ? '' : String(r.value).trim(),
        assign_mode: r.assign_mode === 'class_teacher' ? 'class_teacher' : 'user',
        teacher_user_id: r.assign_mode === 'class_teacher' ? null : (r.teacher_user_id || null),
        // 'admin' can approve/reject and request changes; 'viewer' can only
        // look at their slice (read-only — no action buttons rendered for
        // them at all, server-side enforced in set_team_review_status and
        // request_team_changes, never just hidden client-side).
        permission: r.permission === 'viewer' ? 'viewer' : 'admin',
      }))
      .filter(r => r.assign_mode === 'class_teacher' ? r.dimension === 'class' : !!r.teacher_user_id);
    if (clean.length) {
      const ins = await sb('group_form_reviewer_rules', 'POST', clean);
      if (ins?.error) return NextResponse.json({ result: 'error', message: ins.error });
    }
    return NextResponse.json({ result: 'success' });
  }

  // ── Reviewer-facing: which slices am I assigned, across every Group Form?
  // Open to any recognized staff account (STAFF_OPEN_ACTIONS below) — a
  // reviewer doesn't need the group_forms tab itself, just to be named (or
  // resolved as a class teacher) on at least one rule. Each rule becomes one
  // tab on the reviewer's own review page (see the front-end's "all +group"
  // multi-slice request — one teacher can hold several rules at once).
  if (action === 'get_my_review_tabs') {
    const { teacher_user_id } = payload;
    if (!teacher_user_id) return NextResponse.json({ result: 'error', message: 'teacher_user_id required.' });
    const [rulesRows, formsRows] = await Promise.all([
      sb('group_form_reviewer_rules?select=*'),
      sb('group_forms?select=id,title'),
    ]);
    if (rulesRows?.error) return NextResponse.json({ result: 'error', message: rulesRows.error });
    const titleById = {};
    (Array.isArray(formsRows) ? formsRows : []).forEach(f => { titleById[f.id] = f.title; });
    const mine = [];
    for (const rule of (Array.isArray(rulesRows) ? rulesRows : [])) {
      if (await groupFormRuleAppliesToTeacher(rule, teacher_user_id)) {
        const dimLabel = rule.dimension.startsWith('answer:') ? rule.dimension.slice(7) : rule.dimension;
        mine.push({
          rule_id: rule.id,
          group_form_id: rule.group_form_id,
          form_title: titleById[rule.group_form_id] || 'Group Form',
          dimension: rule.dimension,
          value: rule.value,
          permission: rule.permission === 'viewer' ? 'viewer' : 'admin',
          label: rule.dimension === 'all' ? 'All Teams' : `${dimLabel}: ${rule.value}`,
        });
      }
    }
    return NextResponse.json({ result: 'success', tabs: mine });
  }
  // Roster filtered to exactly one rule's slice — re-validates the rule
  // actually belongs to this teacher server-side (never trusts the client's
  // own tab list), then reuses get_group_form_roster's own team-assembly
  // logic before filtering it down.
  if (action === 'get_group_form_roster_for_rule') {
    const { rule_id, teacher_user_id } = payload;
    if (!rule_id || !teacher_user_id) return NextResponse.json({ result: 'error', message: 'rule_id and teacher_user_id required.' });
    const ruleRows = await sb(`group_form_reviewer_rules?id=eq.${encodeURIComponent(rule_id)}`);
    const rule = (!ruleRows?.error && ruleRows[0]) ? ruleRows[0] : null;
    if (!rule) return NextResponse.json({ result: 'error', message: 'Rule not found.' });
    if (!(await groupFormRuleAppliesToTeacher(rule, teacher_user_id))) {
      return NextResponse.json({ result: 'error', message: 'Not authorized for this review.' }, { status: 403 });
    }

    const formRows = await sb(`group_forms?id=eq.${encodeURIComponent(rule.group_form_id)}`);
    const form = (!formRows?.error && formRows[0]) ? formRows[0] : null;
    if (!form) return NextResponse.json({ result: 'error', message: 'Group form not found.' });

    const [teams, members, invites] = await Promise.all([
      sb(`group_form_teams?group_form_id=eq.${encodeURIComponent(rule.group_form_id)}&order=created_at.asc,id.asc`),
      sb(`group_form_team_members?group_form_id=eq.${encodeURIComponent(rule.group_form_id)}`),
      sb(`group_form_team_invites?group_form_id=eq.${encodeURIComponent(rule.group_form_id)}&status=eq.pending`),
    ]);
    if (teams?.error) return NextResponse.json({ result: 'error', message: teams.error });
    const memberList = Array.isArray(members) ? members : [];
    const inviteList = Array.isArray(invites) ? invites : [];
    const ids = [...new Set([...memberList.map(m => m.student_id), ...inviteList.map(i => i.invited_student_id)])];
    const nameById = {};
    if (ids.length) {
      // Broader select than just enough to label a chip — powers the
      // roster card's clickable "full student info + call" popup.
      const profRows = await sb(`students_data?student_id=in.(${ids.map(encodeURIComponent).join(',')})&select=student_id,student_name,class,section,roll,house,session,phone_number,father_phone,mother_phone,fathers_name,mothers_name,photo`);
      (Array.isArray(profRows) ? profRows : []).forEach(p => { nameById[p.student_id] = p; });
    }
    const membersByTeam = {};
    memberList.forEach(m => { (membersByTeam[m.team_id] = membersByTeam[m.team_id] || []).push({ ...m, profile: nameById[m.student_id] || null }); });
    const invitesByTeam = {};
    inviteList.forEach(i => { (invitesByTeam[i.team_id] = invitesByTeam[i.team_id] || []).push({ ...i, profile: nameById[i.invited_student_id] || null }); });

    const allTeams = (Array.isArray(teams) ? teams : []).map(t => ({
      ...t,
      members: membersByTeam[t.id] || [],
      pending_invites: invitesByTeam[t.id] || [],
    }));
    const filtered = allTeams.filter(t => {
      const leader = (t.members.find(m => m.role === 'leader') || {}).profile || {};
      return groupFormTeamMatchesRule(t, form, rule, leader);
    });
    return NextResponse.json({ result: 'success', teams: filtered, form });
  }

  // ── Lock / Unlock one team ────────────────────────────────────────────────
  if (action === 'set_team_lock') {
    const { team_id, locked } = payload;
    if (!team_id) return NextResponse.json({ result: 'error', message: 'team_id required.' });
    const teamRowsLk = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}&select=group_form_id`);
    if (await groupFormArchived(teamRowsLk?.[0]?.group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });
    const r = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`, 'PATCH', { is_locked: !!locked, updated_at: new Date().toISOString() });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Force-disband a team ──────────────────────────────────────────────────
  if (action === 'admin_disband_team') {
    const { team_id } = payload;
    if (!team_id) return NextResponse.json({ result: 'error', message: 'team_id required.' });
    const teamRowsDb = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}&select=group_form_id`);
    if (await groupFormArchived(teamRowsDb?.[0]?.group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });
    await sb(`group_form_team_invites?team_id=eq.${encodeURIComponent(team_id)}&status=eq.pending`, 'PATCH', { status: 'cancelled', responded_at: new Date().toISOString() });
    await sb(`group_form_team_members?team_id=eq.${encodeURIComponent(team_id)}`, 'DELETE');
    const r = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`, 'PATCH', { status: 'disbanded', updated_at: new Date().toISOString() });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Permanently delete a team/entry (admin) ──────────────────────────────
  // Unlike admin_disband_team (which keeps the team on record as a disbanded
  // row, purely so members get freed to join elsewhere), this is a genuine
  // hard delete — every invite and member row plus the team row itself,
  // gone for good. For removing a mistaken/duplicate/test entry entirely,
  // not for freeing members from a real one. Tab-admin only (ADMIN_TAB_
  // ACTIONS.group_forms below) — never open to reviewers, same tier as
  // admin_disband_team itself.
  if (action === 'admin_delete_team') {
    const { team_id } = payload;
    if (!team_id) return NextResponse.json({ result: 'error', message: 'team_id required.' });
    const teamRowsDt = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}&select=group_form_id`);
    if (await groupFormArchived(teamRowsDt?.[0]?.group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });
    await sb(`group_form_team_invites?team_id=eq.${encodeURIComponent(team_id)}`, 'DELETE');
    await sb(`group_form_team_members?team_id=eq.${encodeURIComponent(team_id)}`, 'DELETE');
    const r = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Permanently delete EVERY disbanded team under one Group Form, in one
  // go — same hard delete as admin_delete_team (invites + members + the
  // team row itself), just scoped to status=disbanded instead of one
  // team_id at a time. A disbanded team already has no members left (that's
  // what disbanding does), so there's nothing left to free — it's pure
  // clutter on the roster/summary once the admin's done reviewing it.
  if (action === 'admin_delete_all_disbanded') {
    const { group_form_id } = payload;
    if (!group_form_id) return NextResponse.json({ result: 'error', message: 'group_form_id required.' });
    if (await groupFormArchived(group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });
    const rows = await sb(`group_form_teams?group_form_id=eq.${encodeURIComponent(group_form_id)}&status=eq.disbanded&select=id`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    const ids = (Array.isArray(rows) ? rows : []).map(r => r.id);
    if (!ids.length) return NextResponse.json({ result: 'success', deleted: 0 });
    const idList = ids.map(encodeURIComponent).join(',');
    await sb(`group_form_team_invites?team_id=in.(${idList})`, 'DELETE');
    await sb(`group_form_team_members?team_id=in.(${idList})`, 'DELETE');
    const r = await sb(`group_form_teams?id=in.(${idList})`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', deleted: ids.length });
  }

  // ── Send a submitted team back to the leader for edits, with a comment ──
  // STAFF_OPEN_ACTIONS (any recognized staff account can call this — the
  // dispatcher's blanket isAdmin=true for that set means THIS handler is
  // responsible for its own authorization, same as get_group_form_roster_
  // for_rule): allowed if the caller is a Group Forms admin OR a reviewer
  // whose rule actually matches this specific team — never trusts the
  // client's own role claim. Clears is_submitted/is_locked exactly like the
  // pre-submission state, so the leader's own view re-opens invites/editing/
  // member changes automatically (every one of those checks already just
  // reads !is_submitted && !is_locked) — nothing special needed to "reopen
  // member selection" since it was never a separate switch.
  if (action === 'request_team_changes') {
    const { team_id, comment, user_id: actorId } = payload;
    if (!team_id || !comment || !String(comment).trim()) return NextResponse.json({ result: 'error', message: 'team_id and a comment are required.' });
    if (!actorId) return NextResponse.json({ result: 'error', message: 'user_id required.' });

    const teamRows = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`);
    const team = (!teamRows?.error && teamRows[0]) ? teamRows[0] : null;
    if (!team) return NextResponse.json({ result: 'error', message: 'Team not found.' });
    if (await groupFormArchived(team.group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });

    if (!(await _isAuthorizedForGroupFormTeam(team, actorId, true))) {
      return NextResponse.json({ result: 'error', message: 'Not authorized for this team.' }, { status: 403 });
    }

    const actorProfRows = await sbTeacher(`users_profile?teacher_id=eq.${encodeURIComponent(actorId)}&select=full_name`);
    const actorName = (!actorProfRows?.error && actorProfRows[0]?.full_name) || actorId;

    const r = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`, 'PATCH', {
      is_submitted: false,
      submitted_at: null,
      is_locked: false,
      revision_comment: String(comment).trim(),
      revision_requested_at: new Date().toISOString(),
      revision_requested_by: actorId,
      revision_requested_by_name: actorName,
      updated_at: new Date().toISOString(),
    });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });

    // Notify every member of the team (not just the leader) — a comment's
    // not much use to teammates if only the leader ever finds out changes
    // were requested. Best-effort: a notification hiccup must never roll
    // back or mask the revision request that already succeeded above.
    try {
      const [memberRows, formRows] = await Promise.all([
        sb(`group_form_team_members?team_id=eq.${encodeURIComponent(team_id)}&select=student_id`),
        sb(`group_forms?id=eq.${encodeURIComponent(team.group_form_id)}&select=title`),
      ]);
      const members = Array.isArray(memberRows) ? memberRows : [];
      const formTitle = (!formRows?.error && formRows[0]?.title) || 'your team registration';
      if (members.length) {
        const now = new Date().toISOString();
        const rows = members.map(m => ({
          user_id: 'student:' + m.student_id,
          type: 'group_form_revision',
          title: `Changes requested — ${formTitle}`,
          message: `${actorName} asked for changes to your team's submission: ${String(comment).trim()}`,
          data: { team_id: Number(team_id), group_form_id: team.group_form_id },
          is_read: false,
          created_at: now,
        }));
        await sbTeacher('notifications', 'POST', rows);
      }
    } catch (e) {
      console.error('request_team_changes notification failed:', e);
    }

    return NextResponse.json({ result: 'success' });
  }

  // ── Approve / Reject a submission (reviewer 'admin' tier, or any Group
  // Forms admin) ──────────────────────────────────────────────────────────
  // Deliberately independent of is_submitted/is_locked/revision_comment —
  // this is the reviewer's own verdict, not a change to the team's editing
  // state. A team can be approved/rejected and later re-reviewed any number
  // of times; nothing here freezes or reopens it. status is 'approved' |
  // 'rejected' | null (null clears back to "not yet reviewed").
  if (action === 'set_team_review_status') {
    const { team_id, status, user_id: actorId } = payload;
    if (!team_id) return NextResponse.json({ result: 'error', message: 'team_id required.' });
    if (status !== 'approved' && status !== 'rejected' && status !== null) {
      return NextResponse.json({ result: 'error', message: "status must be 'approved', 'rejected', or null." });
    }
    if (!actorId) return NextResponse.json({ result: 'error', message: 'user_id required.' });

    const teamRows = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`);
    const team = (!teamRows?.error && teamRows[0]) ? teamRows[0] : null;
    if (!team) return NextResponse.json({ result: 'error', message: 'Team not found.' });
    if (await groupFormArchived(team.group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });

    if (!(await _isAuthorizedForGroupFormTeam(team, actorId, true))) {
      return NextResponse.json({ result: 'error', message: 'Not authorized for this team.' }, { status: 403 });
    }

    const r = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`, 'PATCH', {
      review_status: status,
      review_status_by: status ? actorId : null,
      review_status_at: status ? new Date().toISOString() : null,
    });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });

    // Notify every member of the team when a real verdict is set — not when
    // it's cleared back to null (Unapprove/Unreject is an administrative
    // correction, not news the student needs pushed to them). Same
    // best-effort pattern as request_team_changes just above.
    if (status === 'approved' || status === 'rejected') {
      try {
        // Deliberately no reviewer name in the message — just "the
        // authority", so an approval/rejection reads as the institution's
        // decision rather than a specific person's, regardless of which
        // admin or reviewer actually clicked the button.
        const [memberRows, formRows] = await Promise.all([
          sb(`group_form_team_members?team_id=eq.${encodeURIComponent(team_id)}&select=student_id`),
          sb(`group_forms?id=eq.${encodeURIComponent(team.group_form_id)}&select=title`),
        ]);
        const members = Array.isArray(memberRows) ? memberRows : [];
        const formTitle = (!formRows?.error && formRows[0]?.title) || 'your team registration';
        if (members.length) {
          const now = new Date().toISOString();
          const verb = status === 'approved' ? 'approved' : 'rejected';
          const rows = members.map(m => ({
            user_id: 'student:' + m.student_id,
            type: 'group_form_review_' + status,
            title: `${status === 'approved' ? 'Approved' : 'Rejected'} — ${formTitle}`,
            message: `The authority has ${verb} your team's submission for "${formTitle}".`,
            data: { team_id: Number(team_id), group_form_id: team.group_form_id },
            is_read: false,
            created_at: now,
          }));
          await sbTeacher('notifications', 'POST', rows);
        }
      } catch (e) {
        console.error('set_team_review_status notification failed:', e);
      }
    }

    return NextResponse.json({ result: 'success' });
  }

  // ── Admin/Reviewer: correct a team's already-submitted answers directly
  // (e.g. a "Group" value a leader typed before that field was fixed to a
  // controlled dropdown/class_group) without a raw DB edit. Same
  // authorization tier as request_team_changes/set_team_review_status: a
  // Group Forms admin always passes; a reviewer only if their own rule
  // actually matches this team AND isn't 'viewer' tier. Replaces group_data
  // wholesale with whatever the editor sent — the client always sends back
  // every field it rendered, pre-filled from the current value.
  if (action === 'admin_update_team_data') {
    const { team_id, group_data, user_id: actorId } = payload;
    if (!team_id) return NextResponse.json({ result: 'error', message: 'team_id required.' });
    if (!actorId) return NextResponse.json({ result: 'error', message: 'user_id required.' });
    if (!group_data || typeof group_data !== 'object' || Array.isArray(group_data)) {
      return NextResponse.json({ result: 'error', message: 'group_data must be an object.' });
    }

    const teamRows = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`);
    const team = (!teamRows?.error && teamRows[0]) ? teamRows[0] : null;
    if (!team) return NextResponse.json({ result: 'error', message: 'Team not found.' });
    if (await groupFormArchived(team.group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });

    if (!(await _isAuthorizedForGroupFormTeam(team, actorId, true))) {
      return NextResponse.json({ result: 'error', message: 'Not authorized for this team.' }, { status: 403 });
    }

    const r = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`, 'PATCH', {
      group_data, updated_at: new Date().toISOString(),
    });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Admin/Reviewer: a team's group_data edit history — populated by a DB
  // trigger on student.group_form_teams (migration_group_forms.sql), not
  // written here. Viewer-tier reviewers can see this too (requireReviewerAdmin
  // = false) since it's read-only diagnostic info, same tier as the roster
  // itself. Does not say WHO made each edit — the trigger has no reliable way
  // to know the acting user; see the migration's own comment for why.
  if (action === 'get_team_edit_history') {
    const { team_id } = payload;
    if (!team_id) return NextResponse.json({ result: 'error', message: 'team_id required.' });
    const teamRows = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`);
    const team = (!teamRows?.error && teamRows[0]) ? teamRows[0] : null;
    if (!team) return NextResponse.json({ result: 'error', message: 'Team not found.' });
    if (!(await _isAuthorizedForGroupFormTeam(team, user_id, false))) {
      return NextResponse.json({ result: 'error', message: 'Not authorized for this team.' }, { status: 403 });
    }
    const rows = await sb(`group_form_team_edit_history?team_id=eq.${encodeURIComponent(team_id)}&order=created_at.desc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', history: Array.isArray(rows) ? rows : [] });
  }

  // ── Admin/Reviewer: membership management for the Edit modal — lets an
  // admin fix a team's roster directly instead of waiting on students to
  // act, same authorization tier as admin_update_team_data throughout.

  // Adds a student straight to a team as a full member, skipping the
  // normal invite-then-wait-for-accept flow entirely: upserts a pending
  // invite row (reusing the exact on_conflict idiom invite_to_group uses
  // so re-adding after a prior decline just flips it back to pending) and
  // immediately accepts it via the same RPC a student's own acceptance
  // uses — so capacity/lock/already-in-a-team-for-this-form checks and the
  // "cancel every other pending invite for this student+form" cleanup all
  // run exactly as they would for a real acceptance.
  if (action === 'admin_add_member_direct') {
    const { team_id, student_id, user_id: actorId } = payload;
    if (!team_id || !student_id) return NextResponse.json({ result: 'error', message: 'team_id and student_id required.' });
    if (!actorId) return NextResponse.json({ result: 'error', message: 'user_id required.' });

    const teamRows = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`);
    const team = (!teamRows?.error && teamRows[0]) ? teamRows[0] : null;
    if (!team) return NextResponse.json({ result: 'error', message: 'Team not found.' });
    if (await groupFormArchived(team.group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });
    if (!(await _isAuthorizedForGroupFormTeam(team, actorId, true))) {
      return NextResponse.json({ result: 'error', message: 'Not authorized for this team.' }, { status: 403 });
    }
    if (String(student_id) === String(team.leader_student_id)) {
      return NextResponse.json({ result: 'error', message: 'This student is already the team leader.' });
    }

    const lookup = await sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}&select=student_id`);
    if (lookup?.error || !lookup.length) return NextResponse.json({ result: 'error', message: 'No student found with that ID.' });
    if (!(await hasProfilePhoto(student_id))) {
      return NextResponse.json({ result: 'error', message: 'This student has no profile picture on file yet — required before joining a team.' });
    }

    const upsertInvite = await sb(
      'group_form_team_invites?on_conflict=team_id,invited_student_id', 'POST',
      { group_form_id: team.group_form_id, team_id, invited_by: actorId, invited_student_id: student_id, status: 'pending', responded_at: null },
      { Prefer: 'resolution=merge-duplicates,return=representation' }
    );
    if (upsertInvite?.error) return NextResponse.json({ result: 'error', message: 'Could not add: ' + upsertInvite.error });
    const inviteId = Array.isArray(upsertInvite) && upsertInvite[0] ? upsertInvite[0].id : null;
    if (!inviteId) return NextResponse.json({ result: 'error', message: 'Could not create the membership record.' });

    const res = await sb('rpc/group_team_accept_invite', 'POST', { p_invite_id: inviteId, p_student_id: student_id });
    if (res?.error) return NextResponse.json({ result: 'error', message: rpcErrorMessage(res.error) });
    await _maybeAutoSubmitTeam(team_id);
    return NextResponse.json({ result: 'success' });
  }

  // Converts an already-pending invite into membership on the admin's say-
  // so, without the invited student ever logging in to accept it.
  if (action === 'admin_force_accept_invite') {
    const { invite_id, user_id: actorId } = payload;
    if (!invite_id) return NextResponse.json({ result: 'error', message: 'invite_id required.' });
    if (!actorId) return NextResponse.json({ result: 'error', message: 'user_id required.' });

    const inviteRows = await sb(`group_form_team_invites?id=eq.${encodeURIComponent(invite_id)}`);
    const invite = (!inviteRows?.error && inviteRows[0]) ? inviteRows[0] : null;
    if (!invite) return NextResponse.json({ result: 'error', message: 'Invite not found.' });
    if (invite.status !== 'pending') return NextResponse.json({ result: 'error', message: 'This invite has already been answered.' });

    const teamRows = await sb(`group_form_teams?id=eq.${encodeURIComponent(invite.team_id)}`);
    const team = (!teamRows?.error && teamRows[0]) ? teamRows[0] : null;
    if (!team) return NextResponse.json({ result: 'error', message: 'Team not found.' });
    if (await groupFormArchived(team.group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });
    if (!(await _isAuthorizedForGroupFormTeam(team, actorId, true))) {
      return NextResponse.json({ result: 'error', message: 'Not authorized for this team.' }, { status: 403 });
    }
    if (!(await hasProfilePhoto(invite.invited_student_id))) {
      return NextResponse.json({ result: 'error', message: 'This student has no profile picture on file yet — required before joining a team.' });
    }

    const res = await sb('rpc/group_team_accept_invite', 'POST', { p_invite_id: invite_id, p_student_id: invite.invited_student_id });
    if (res?.error) return NextResponse.json({ result: 'error', message: rpcErrorMessage(res.error) });
    await _maybeAutoSubmitTeam(invite.team_id);
    return NextResponse.json({ result: 'success' });
  }

  // Cancels a single pending invite (the leader's own cancel_invite, for
  // when the leader themselves can't/won't).
  if (action === 'admin_cancel_invite') {
    const { invite_id, user_id: actorId } = payload;
    if (!invite_id) return NextResponse.json({ result: 'error', message: 'invite_id required.' });
    if (!actorId) return NextResponse.json({ result: 'error', message: 'user_id required.' });

    const inviteRows = await sb(`group_form_team_invites?id=eq.${encodeURIComponent(invite_id)}`);
    const invite = (!inviteRows?.error && inviteRows[0]) ? inviteRows[0] : null;
    if (!invite) return NextResponse.json({ result: 'error', message: 'Invite not found.' });

    const teamRows = await sb(`group_form_teams?id=eq.${encodeURIComponent(invite.team_id)}`);
    const team = (!teamRows?.error && teamRows[0]) ? teamRows[0] : null;
    if (!team) return NextResponse.json({ result: 'error', message: 'Team not found.' });
    if (await groupFormArchived(team.group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });
    if (!(await _isAuthorizedForGroupFormTeam(team, actorId, true))) {
      return NextResponse.json({ result: 'error', message: 'Not authorized for this team.' }, { status: 403 });
    }
    if (invite.status !== 'pending') return NextResponse.json({ result: 'error', message: 'This invite has already been answered.' });

    const r = await sb(`group_form_team_invites?id=eq.${encodeURIComponent(invite_id)}`, 'PATCH', { status: 'cancelled', responded_at: new Date().toISOString() });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // Removes one member (not the leader — that's Disband, same as the
  // student-facing leave_group's own restriction) regardless of lock/
  // submitted state, since this is an explicit admin override.
  if (action === 'admin_remove_member') {
    const { team_id, student_id, user_id: actorId } = payload;
    if (!team_id || !student_id) return NextResponse.json({ result: 'error', message: 'team_id and student_id required.' });
    if (!actorId) return NextResponse.json({ result: 'error', message: 'user_id required.' });

    const teamRows = await sb(`group_form_teams?id=eq.${encodeURIComponent(team_id)}`);
    const team = (!teamRows?.error && teamRows[0]) ? teamRows[0] : null;
    if (!team) return NextResponse.json({ result: 'error', message: 'Team not found.' });
    if (await groupFormArchived(team.group_form_id)) return NextResponse.json({ result: 'error', message: ARCHIVED_READONLY_MESSAGE });
    if (!(await _isAuthorizedForGroupFormTeam(team, actorId, true))) {
      return NextResponse.json({ result: 'error', message: 'Not authorized for this team.' }, { status: 403 });
    }
    if (String(student_id) === String(team.leader_student_id)) {
      return NextResponse.json({ result: 'error', message: 'The leader cannot be removed this way — use Disband instead.' });
    }

    const r = await sb(`group_form_team_members?team_id=eq.${encodeURIComponent(team_id)}&student_id=eq.${encodeURIComponent(student_id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Distinct class/house values (the eligibility band builder) ─────────────
  // Full table scan via sbAllRows, not a single-page read — a class or house
  // that happens to sort past the first page must never silently be
  // unpickable when building a band.
  if (action === 'get_class_house_options') {
    const rows = await sbAllRows('students_data?select=class,house');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    const classes = [...new Set(rows.map(r => r.class).filter(Boolean))].sort();
    const houses = [...new Set(rows.map(r => r.house).filter(Boolean))].sort();
    return NextResponse.json({ result: 'success', classes, houses });
  }

  // ── Registration Admin: every student's photo + the fields its dynamic
  // filter chips are built from ─────────────────────────────────────────────
  // Full table scan (sbAllRows), not a single capped page — _searchStudents
  // deliberately caps at 500 for the Students module's own search results,
  // but this feature needs literally everyone up front so the filter chips
  // and "how many photos will this download" count are never silently
  // short a few thousand rows.
  if (action === 'get_students_for_photo_download') {
    const rows = await sbAllRows('students_data?select=student_id,student_name,class,section,roll,house,session,group,photo');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', rows });
  }

  // ── OMR exam results: upload a scored batch (Class + Subject + exam) ────
  // Scoring itself already happened client-side (the same algorithm
  // OptiMark Pro's own Answer Review export uses — match each student's Set
  // against that Set's answer key, per-question Correct/Wrong/Unanswered/No
  // Key, sum to a total) — this just persists the already-computed result.
  // Students never see it until a separate set_omr_batch_published call.
  if (action === 'save_omr_batch') {
    const { class: klass, subject, exam_title, exam_date, answer_keys_json, results, scoring_rule } = payload;
    const actorId = user_id;
    if (!klass || !subject || !exam_title) return NextResponse.json({ result: 'error', message: 'Class, Subject and Exam Title are required.' });
    if (!Array.isArray(results) || !results.length) return NextResponse.json({ result: 'error', message: 'No scored results to save.' });

    let createdByName = actorId || null;
    if (actorId) {
      const profRows = await sbTeacher(`users_profile?teacher_id=eq.${encodeURIComponent(actorId)}&select=full_name`);
      createdByName = (!profRows?.error && profRows[0]?.full_name) || actorId;
    }

    const totalQuestions = results[0] && results[0].answers_json ? Object.keys(JSON.parse(results[0].answers_json)).length : 0;
    const batchRows = await sb('omr_exam_batches', 'POST', [{
      class: klass, subject, exam_title,
      exam_date: exam_date || null,
      answer_keys_json: answer_keys_json || '{}',
      scoring_rule: ['subset', 'exact', 'partial'].includes(scoring_rule) ? scoring_rule : 'subset',
      total_questions: totalQuestions,
      total_students: results.length,
      warnings_json: JSON.stringify(payload.warnings || []),
      created_by: actorId || null,
      created_by_name: createdByName,
    }]);
    if (batchRows?.error) return NextResponse.json({ result: 'error', message: batchRows.error });
    const batchId = batchRows[0].id;

    const resultRows = results.map(r => ({
      batch_id: batchId,
      student_id: String(r.student_id),
      set_code: r.set_code || null,
      marks: r.marks || 0,
      total_questions: totalQuestions,
      answers_json: r.answers_json || '{}',
    }));
    const inserted = await sb('omr_exam_results', 'POST', resultRows);
    if (inserted?.error) {
      // Roll back the batch header rather than leave an empty, orphaned one.
      await sb(`omr_exam_batches?id=eq.${encodeURIComponent(batchId)}`, 'DELETE');
      return NextResponse.json({ result: 'error', message: inserted.error });
    }
    return NextResponse.json({ result: 'success', batch_id: batchId });
  }

  if (action === 'get_omr_batches') {
    const rows = await sb('omr_exam_batches?order=created_at.desc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', batches: Array.isArray(rows) ? rows : [] });
  }

  // Appends to publish_history_json rather than just flipping is_published —
  // "who published/unpublished/published again, and when" is a repeatable
  // history the single current-state flag + published_at can't represent.
  if (action === 'set_omr_batch_published') {
    const { batch_id, published } = payload;
    if (!batch_id) return NextResponse.json({ result: 'error', message: 'batch_id required.' });
    const actorId = user_id;
    let actorName = actorId || null;
    if (actorId) {
      const profRows = await sbTeacher(`users_profile?teacher_id=eq.${encodeURIComponent(actorId)}&select=full_name`);
      actorName = (!profRows?.error && profRows[0]?.full_name) || actorId;
    }
    const batchRows = await sb(`omr_exam_batches?id=eq.${encodeURIComponent(batch_id)}`);
    const batch = (!batchRows?.error && batchRows[0]) ? batchRows[0] : null;
    if (!batch) return NextResponse.json({ result: 'error', message: 'Batch not found.' });
    let history = [];
    try { history = JSON.parse(batch.publish_history_json || '[]'); } catch (e) {}
    history.push({ action: published ? 'published' : 'unpublished', by: actorId, by_name: actorName, at: new Date().toISOString() });

    const r = await sb(`omr_exam_batches?id=eq.${encodeURIComponent(batch_id)}`, 'PATCH', {
      is_published: !!published,
      published_at: published ? new Date().toISOString() : null,
      publish_history_json: JSON.stringify(history),
      updated_at: new Date().toISOString(),
    });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // Re-grades an already-uploaded batch under a different Scoring Rule —
  // the client already recomputed each result's marks/answers_json from
  // the stored marked-letters + the batch's own stored answer key (no CSV
  // re-upload needed), this just persists it and updates the batch's own
  // scoring_rule so the card/history reflect the rule actually in effect.
  if (action === 'rescore_omr_batch') {
    const { batch_id, scoring_rule, results } = payload;
    if (!batch_id) return NextResponse.json({ result: 'error', message: 'batch_id required.' });
    if (!['subset', 'exact', 'partial'].includes(scoring_rule)) return NextResponse.json({ result: 'error', message: 'Invalid scoring_rule.' });
    if (!Array.isArray(results) || !results.length) return NextResponse.json({ result: 'error', message: 'No results to rescore.' });

    const rows = results.map(r => ({
      batch_id,
      student_id: String(r.student_id),
      marks: r.marks || 0,
      answers_json: r.answers_json || '{}',
    }));
    const upserted = await sb('omr_exam_results?on_conflict=batch_id,student_id', 'POST', rows,
      { Prefer: 'resolution=merge-duplicates,return=minimal' });
    if (upserted?.error) return NextResponse.json({ result: 'error', message: upserted.error });

    const batchUpdate = await sb(`omr_exam_batches?id=eq.${encodeURIComponent(batch_id)}`, 'PATCH', {
      scoring_rule, updated_at: new Date().toISOString(),
    });
    if (batchUpdate?.error) return NextResponse.json({ result: 'error', message: batchUpdate.error });
    return NextResponse.json({ result: 'success', updated: rows.length });
  }

  if (action === 'delete_omr_batch') {
    const { batch_id } = payload;
    if (!batch_id) return NextResponse.json({ result: 'error', message: 'batch_id required.' });
    // omr_exam_results cascades via its own FK (ON DELETE CASCADE).
    const r = await sb(`omr_exam_batches?id=eq.${encodeURIComponent(batch_id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Full per-student, per-question detail for one batch (the admin's
  // "whole preview at a glance" grid, same data the PDF export shows) ─────
  if (action === 'get_omr_batch_detail') {
    const { batch_id } = payload;
    if (!batch_id) return NextResponse.json({ result: 'error', message: 'batch_id required.' });
    const batchRows = await sb(`omr_exam_batches?id=eq.${encodeURIComponent(batch_id)}`);
    const batch = (!batchRows?.error && batchRows[0]) ? batchRows[0] : null;
    if (!batch) return NextResponse.json({ result: 'error', message: 'Batch not found.' });
    const resultRows = await sb(`omr_exam_results?batch_id=eq.${encodeURIComponent(batch_id)}`);
    if (resultRows?.error) return NextResponse.json({ result: 'error', message: resultRows.error });
    const results = Array.isArray(resultRows) ? resultRows : [];
    const studentIds = [...new Set(results.map(r => r.student_id))];
    let profileById = {};
    if (studentIds.length) {
      const profRows = await sb(`students_data?student_id=in.(${studentIds.map(id => encodeURIComponent(id)).join(',')})&select=student_id,student_name,roll,class,section`);
      (Array.isArray(profRows) ? profRows : []).forEach(p => { profileById[p.student_id] = p; });
    }
    const withProfile = results.map(r => ({ ...r, profile: profileById[r.student_id] || null }));
    return NextResponse.json({ result: 'success', batch, results: withProfile });
  }

  // ── Distinct values of an arbitrary students_data column (Group Form
  // eligibility builder's "Group by" field — any header, not just class) ────
  // `field` becomes a raw column name in the PostgREST select — restricted to
  // identifier-safe characters so it can only ever reference a real column
  // (an unknown one just 400s from Postgres, not a security risk) rather than
  // any kind of query injection. Mirrors ccpc-students' own copy exactly.
  if (action === 'get_field_values') {
    const field = String(payload?.field || '').trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(field)) return NextResponse.json({ result: 'error', message: 'Invalid field name.' });
    const rows = await sbAllRows(`students_data?select=${field}`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: 'Could not read that column — ' + rows.error });
    const values = [...new Set(rows.map(r => r[field]).filter(v => v !== null && v !== undefined && String(v).trim() !== ''))]
      .map(String).sort();
    return NextResponse.json({ result: 'success', values });
  }

  // ── Login Password Columns (which students_data phone-like columns are
  // accepted as the login password) ────────────────────────────────────────
  if (action === 'get_login_password_columns') {
    const rows = await sb('portal_settings?key=eq.login_password_columns');
    const saved = (!rows?.error && rows[0]) ? rows[0].value : null;
    const selected = Array.isArray(saved) ? saved.filter(c => LOGIN_PASSWORD_CANDIDATES.includes(c)) : LOGIN_PASSWORD_CANDIDATES;
    return NextResponse.json({ candidates: LOGIN_PASSWORD_CANDIDATES, selected });
  }
  if (action === 'set_login_password_columns') {
    const columns = Array.isArray(payload?.columns) ? payload.columns.filter(c => LOGIN_PASSWORD_CANDIDATES.includes(c)) : [];
    if (!columns.length) return NextResponse.json({ result: 'error', message: 'Select at least one column — otherwise no student could log in.' });
    const r = await psSave('login_password_columns', columns);
    if (!r.ok) return NextResponse.json({ result: 'error', message: r.message });
    return NextResponse.json({ result: 'success' });
  }

  // ── Admin-triggered PIN reset (no phone verification — admin is already
  // authenticated) — for when a student is locked out. ───────────────────────
  if (action === 'admin_reset_pin') {
    const { student_id } = payload;
    if (!student_id) return NextResponse.json({ result: 'error', message: 'Student ID required.' });
    const rows = await sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}&select=student_id`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: 'Database error.' });
    if (!rows.length) return NextResponse.json({ result: 'error', message: 'Student ID not found.' });
    const r = await sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}`, 'PATCH', { pin: null });
    if (r?.error) return NextResponse.json({ result: 'error', message: 'Could not reset PIN.' });
    return NextResponse.json({ result: 'success', message: `PIN cleared for ${student_id} — they can log in with their phone number again.` });
  }

  // ── Minimal single-student lookup for the admin Photo tab (no existing
  // action returns a bare students_data row to the client — get_tabs only
  // uses it internally to evaluate tab conditions). ───────────────────────
  if (action === 'get_student_basic') {
    const { student_id } = payload;
    if (!student_id) return NextResponse.json({ result: 'error', message: 'Student ID required.' });
    const rows = await sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}&select=student_id,student_name,class,section,roll,photo`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: 'Database error.' });
    if (!rows.length) return NextResponse.json({ result: 'error', message: 'Student ID not found.' });
    return NextResponse.json({ result: 'success', student: rows[0] });
  }

  // ── Profile photo — admin-side upload into the public `students` Storage
  // bucket. Client sends an already square-cropped, already-compressed
  // (<=130KB, matching the bucket's own limit) JPEG data URL — see
  // handleStudentPhotoSelect in _src/app.js, copied from the equivalent
  // teacher-photo flow (handlePhotoSelect / uploadPhotoToDrive in
  // exec/route.js), just targeting a different bucket.
  if (action === 'upload_photo') {
    const { student_id, photo_base64 } = payload;
    if (!student_id || !photo_base64) return NextResponse.json({ result: 'error', message: 'Student ID and photo required.' });
    // Checked up front (not just left to the PATCH below) so a typo'd/
    // unmatched ID comes back as a clear error instead of silently
    // uploading an orphaned file to storage and "succeeding" with nothing
    // actually linked to a student — matters most for bulk upload, where
    // nothing else would ever catch a bad filename.
    const exists = await sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}&select=student_id`);
    if (exists?.error) return NextResponse.json({ result: 'error', message: exists.error });
    if (!Array.isArray(exists) || !exists.length) return NextResponse.json({ result: 'error', message: 'No student found with that ID.' });
    const raw = String(photo_base64).replace(/^data:[^;]+;base64,/, '');
    const binary = atob(raw);
    const buf = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) buf[i] = binary.charCodeAt(i);
    const contentType = (String(photo_base64).match(/data:([^;]+)/) || [])[1] || 'image/jpeg';

    const uploadRes = await fetch(`${SB_URL}/storage/v1/object/students/photo_${encodeURIComponent(student_id)}.jpg`, {
      method: 'POST',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': contentType, 'x-upsert': 'true' },
      body: buf,
    });
    if (!uploadRes.ok) return NextResponse.json({ result: 'error', message: 'Upload failed: ' + (await uploadRes.text()).slice(0, 200) });

    const publicUrl = `${SB_URL}/storage/v1/object/public/students/photo_${encodeURIComponent(student_id)}.jpg?v=${Date.now()}`;
    const patchRes = await sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}`, 'PATCH', { photo: publicUrl });
    if (patchRes?.error) return NextResponse.json({ result: 'error', message: 'Uploaded, but could not save to profile.' });
    return NextResponse.json({ result: 'success', photo: publicUrl });
  }

  // ── Edit History (admin-searchable audit trail, populated by a DB trigger
  // on every students_data UPDATE — see the edit_history table) ──────────────
  // Paginated server-side (offset/limit) rather than a single capped fetch —
  // the log grows unbounded, so a flat limit=200 silently hid everything
  // past it with no way to reach it. The `or=(...ilike...)` filter always
  // ran against the full table regardless (PostgREST, not a client-side
  // filter), so search already covered everything — it just couldn't show
  // more than the first page of matches. Prefer: count=exact + the
  // Content-Range response header give the true total so the UI can render
  // real page numbers instead of guessing whether more rows exist.
  if (action === 'search_edit_history') {
    const q = String(payload?.query || '').trim();
    const limit = Math.min(Math.max(Number(payload?.limit) || 50, 1), 100);
    const offset = Math.max(Number(payload?.offset) || 0, 0);
    let path = `edit_history?select=*&order=created_at.desc&limit=${limit}&offset=${offset}`;
    if (q) {
      const esc = encodeURIComponent(q);
      path += `&or=(student_id.ilike.*${esc}*,name.ilike.*${esc}*,class.ilike.*${esc}*,section.ilike.*${esc}*,roll.ilike.*${esc}*)`;
    }
    const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
      headers: {
        apikey: SB_KEY,
        Authorization: `Bearer ${SB_KEY}`,
        'Accept-Profile': 'student',
        Prefer: 'count=exact',
      },
    });
    const text = await res.text();
    if (!res.ok) return NextResponse.json({ result: 'error', message: text });
    const rows = text ? JSON.parse(text) : [];
    const total = Number((res.headers.get('content-range') || '').split('/')[1]) || rows.length;
    return NextResponse.json({ result: 'success', rows, total, offset, limit });
  }

  // ── Portal visit history (History tab's other two sub-views) ────────────
  // teacher_staff.portal_visit_log is written directly by this repo
  // (loginAndGetProfile in app/api/exec/route.js) on every successful
  // teacher/staff login. student.portal_visit_log is written by the
  // separate ccpc-students repo on every successful student login -- this
  // route only reads it. Both paginated the same way search_edit_history
  // is above (offset/limit + count=exact), since both logs grow unbounded.
  // See migration_portal_visit_logs.sql.
  if (action === 'list_portal_visits') {
    const limit = Math.min(Math.max(Number(payload?.limit) || 50, 1), 100);
    const offset = Math.max(Number(payload?.offset) || 0, 0);
    const q = String(payload?.query || '').trim();
    let path = `portal_visit_log?select=*&order=visited_at.desc&limit=${limit}&offset=${offset}`;
    if (q) path += `&user_id=ilike.*${encodeURIComponent(q)}*`;
    const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'teacher_staff', Prefer: 'count=exact' },
    });
    const text = await res.text();
    if (!res.ok) return NextResponse.json({ result: 'error', message: text });
    const rows = text ? JSON.parse(text) : [];
    const total = Number((res.headers.get('content-range') || '').split('/')[1]) || rows.length;
    const userIds = [...new Set(rows.map(r => r.user_id))];
    let names = {};
    if (userIds.length) {
      const nameRows = await sb(`users_profile?teacher_id=in.(${userIds.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`, 'GET', null, { 'Accept-Profile': 'teacher_staff' });
      (Array.isArray(nameRows) ? nameRows : []).forEach(n => { names[n.teacher_id] = n.full_name; });
    }
    rows.forEach(r => { r.full_name = names[r.user_id] || null; });
    return NextResponse.json({ result: 'success', rows, total, offset, limit });
  }
  if (action === 'list_student_portal_visits') {
    const limit = Math.min(Math.max(Number(payload?.limit) || 50, 1), 100);
    const offset = Math.max(Number(payload?.offset) || 0, 0);
    const q = String(payload?.query || '').trim();
    let path = `portal_visit_log?select=*&order=visited_at.desc&limit=${limit}&offset=${offset}`;
    if (q) path += `&student_id=ilike.*${encodeURIComponent(q)}*`;
    const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'student', Prefer: 'count=exact' },
    });
    const text = await res.text();
    if (!res.ok) return NextResponse.json({ result: 'error', message: text });
    const rows = text ? JSON.parse(text) : [];
    const total = Number((res.headers.get('content-range') || '').split('/')[1]) || rows.length;
    const studentIds = [...new Set(rows.map(r => r.student_id))];
    let names = {};
    if (studentIds.length) {
      const nameRows = await sb(`students_data?student_id=in.(${studentIds.map(encodeURIComponent).join(',')})&select=student_id,student_name,class,section,roll`);
      (Array.isArray(nameRows) ? nameRows : []).forEach(n => { names[n.student_id] = n; });
    }
    rows.forEach(r => { const n = names[r.student_id]; r.student_name = n?.student_name || null; r.class = n?.class || null; r.section = n?.section || null; r.roll = n?.roll || null; });
    return NextResponse.json({ result: 'success', rows, total, offset, limit });
  }

  // ── Permanent Tabs Visibility (Wallet/Canteen/Stationary/Teachers/Bus — the
  // built-in tabs, not the tab-builder's custom ones in portal_tabs) ──────────
  // Missing key or missing per-tab entry both mean "visible" — a fresh install
  // or a newly-added permanent tab should show up, not silently vanish.
  if (action === 'get_permanent_tabs_config') {
    const rows = await sb('portal_settings?key=eq.permanent_tabs_visibility');
    const cfg = (!rows?.error && rows[0]) ? rows[0].value : {};
    return NextResponse.json(cfg || {});
  }
  if (action === 'set_permanent_tabs_config') {
    const cfg = (payload && typeof payload === 'object') ? payload : {};
    const r = await psSave('permanent_tabs_visibility', cfg);
    if (!r.ok) return NextResponse.json({ result: 'error', message: r.message });
    return NextResponse.json({ result: 'success' });
  }

  // ── Delegated data access (who besides admins can view/export a tab's data) ──
  if (action === 'get_staff_list') {
    // teacher-schema read: faculty portal logins live in teacher_staff.app_users
    const res = await fetch(`${SB_URL}/rest/v1/app_users?select=user_id,email,role&order=user_id.asc`, {
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'teacher_staff' },
    });
    if (!res.ok) return NextResponse.json([]);
    return NextResponse.json(await res.json());
  }
  if (action === 'get_tab_data_access') {
    const rows = await sb(`portal_tabs?tab_name=eq.${encodeURIComponent(payload.tab_name)}&select=data_access_json`);
    let ids = [];
    try { ids = JSON.parse((rows && !rows.error && rows[0]?.data_access_json) || '[]'); } catch {}
    return NextResponse.json({ user_ids: Array.isArray(ids) ? ids : [] });
  }
  if (action === 'set_tab_data_access') {
    const { tab_name, user_ids } = payload;
    if (!tab_name) return NextResponse.json({ result: 'error', message: 'Tab name required.' });
    const clean = [...new Set((Array.isArray(user_ids) ? user_ids : []).map(String).filter(Boolean))];
    const r = await sb(`portal_tabs?tab_name=eq.${encodeURIComponent(tab_name)}`, 'PATCH', { data_access_json: JSON.stringify(clean) });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', count: clean.length });
  }

  // ── Class-scoped tab access (student.tab_class_access) — the per-class
  // counterpart to the global data_access_json grants above. An admin
  // searches staff by name/id/shortname/phone and checks off which
  // class-sections of one tab's data that person may see. ────────────────────
  if (action === 'get_staff_directory') {
    // Rich search list: name + phone from users_profile, account fields from
    // app_users. Shortname prefers each teacher's own self-set
    // users_profile.shortname; only falls back to the routine sheet's
    // "Logged in info" lookup for whoever hasn't set one yet — the sheet
    // stays the sole source of truth for actual routine/schedule matching
    // elsewhere (that's tied to the sheet's own literal abbreviations and
    // is untouched by this), this is purely the directory's display value.
    const hdrs = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'teacher_staff' };
    const [profRes, userRes, shortnames] = await Promise.all([
      fetch(`${SB_URL}/rest/v1/users_profile?select=teacher_id,full_name,designation,shortname,phone,whatsapp,photo_url&order=full_name.asc&limit=1000`, { headers: hdrs }),
      fetch(`${SB_URL}/rest/v1/app_users?select=user_id,email,role,phone&limit=1000`, { headers: hdrs }),
      _shortnameByName(),
    ]);
    const profiles = profRes.ok ? await profRes.json() : [];
    const users = userRes.ok ? await userRes.json() : [];
    const profById = {};
    profiles.forEach(p => { profById[p.teacher_id] = p; });
    const out = users.map(u => {
      const p = profById[u.user_id] || {};
      return {
        user_id: u.user_id,
        full_name: p.full_name || '',
        photo_url: p.photo_url || '',
        shortname: p.shortname || shortnames[_normalizeName(p.full_name)] || '',
        designation: p.designation || '',
        phone: p.phone || p.whatsapp || u.phone || '',
        email: u.email || '',
        role: u.role || '',
      };
    }).sort((a, b) => (a.full_name || a.user_id).localeCompare(b.full_name || b.user_id));
    return NextResponse.json(out);
  }
  if (action === 'get_class_sections') {
    // PostgREST has no distinct param on plain selects — fetch every student
    // row and tally per unique combo here (a few thousand tiny rows, fine).
    // `count` is real students in that exact combo.
    //
    // Two shapes, by whether `payload.dynamic` is set:
    //  - Unset (Class-Wide Access / Class Access pickers — unchanged since
    //    before the Assign Class Teacher combo-picker existed): breaks out
    //    by class, section and group only, `{class,section,group,count}`.
    //  - Set (Assign Class Teacher's combo picker): discovers every real
    //    students_data column except CT_EXCLUDED_COLS (identity/system
    //    columns) and fetches all of them at once, `{class,section,
    //    extras:{col:val,...},count}` — lets the picker figure out, once an
    //    admin has picked a class+section, which OTHER columns actually
    //    vary within it (only those are worth a further narrowing
    //    dropdown — most class+sections need none at all), with no
    //    hardcoded list of "the columns that matter" to keep in sync as
    //    students_data itself changes.
    if (!payload?.dynamic) {
      const rows = await sbAllRows('students_data?select=class,section,group');
      if (rows?.error) return NextResponse.json([]);
      const seen = new Map();
      rows.forEach(r => {
        const cls = String(r.class || '').trim(), sec = String(r.section || '').trim();
        const grp = String(r.group || '').trim() || 'None';
        if (!cls || !sec) return;
        const key = `${cls}|${sec}|${grp}`;
        if (!seen.has(key)) seen.set(key, { class: cls, section: sec, group: grp, count: 0 });
        seen.get(key).count++;
      });
      const out = [...seen.values()];
      out.sort((a, b) => a.class.localeCompare(b.class) || a.section.localeCompare(b.section) || a.group.localeCompare(b.group));
      return NextResponse.json(out);
    }

    const headerRows = await sb('students_data?limit=1');
    if (headerRows?.error || !headerRows.length) return NextResponse.json({ candidateCols: [], rows: [] });
    const candidateCols = Object.keys(headerRows[0]).filter(c => !CT_EXCLUDED_COLS.has(c));
    const rows = await sbAllRows(`students_data?select=${['class', 'section', ...candidateCols].join(',')}`);
    if (rows?.error) return NextResponse.json({ candidateCols, rows: [] });
    const seen = new Map();
    rows.forEach(r => {
      const cls = String(r.class || '').trim(), sec = String(r.section || '').trim();
      if (!cls || !sec) return;
      const extras = {};
      candidateCols.forEach(c => { extras[c] = String(r[c] || '').trim() || 'None'; });
      const key = JSON.stringify([cls, sec, extras]);
      if (!seen.has(key)) seen.set(key, { class: cls, section: sec, extras, count: 0 });
      seen.get(key).count++;
    });
    const out = [...seen.values()].sort((a, b) => a.class.localeCompare(b.class) || a.section.localeCompare(b.section));
    return NextResponse.json({ candidateCols, rows: out });
  }
  if (action === 'get_tab_class_access') {
    const { tab_name } = payload;
    if (!tab_name) return NextResponse.json({ result: 'error', message: 'Tab name required.' });
    const rows = await sb(`tab_class_access?tab_name=eq.${encodeURIComponent(tab_name)}&select=user_id,class,section,group&order=user_id.asc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    const byUser = {};
    rows.forEach(r => {
      (byUser[r.user_id] = byUser[r.user_id] || []).push({ class: r.class, section: r.section, group: r.group || 'None' });
    });
    return NextResponse.json({ grants: Object.entries(byUser).map(([user_id, class_sections]) => ({ user_id, class_sections })) });
  }
  if (action === 'set_tab_class_access') {
    const { tab_name, user_id: granteeId, class_sections } = payload;
    if (!tab_name || !granteeId) return NextResponse.json({ result: 'error', message: 'Tab name and user required.' });
    const clean = (Array.isArray(class_sections) ? class_sections : [])
      .map(cs => ({ class: String(cs.class || '').trim(), section: String(cs.section || '').trim(), group: String(cs.group || '').trim() || 'None' }))
      .filter(cs => cs.class && cs.section);
    // Replace-all semantics: delete existing rows for this (tab, user), then
    // insert the new set. An empty set = full revoke.
    const del = await sb(`tab_class_access?tab_name=eq.${encodeURIComponent(tab_name)}&user_id=eq.${encodeURIComponent(granteeId)}`, 'DELETE');
    if (del?.error) return NextResponse.json({ result: 'error', message: del.error });
    if (clean.length) {
      const ins = await sb('tab_class_access', 'POST', clean.map(cs => ({ tab_name, user_id: granteeId, class: cs.class, section: cs.section, group: cs.group })));
      if (ins?.error) return NextResponse.json({ result: 'error', message: ins.error });
    }
    return NextResponse.json({ result: 'success', count: clean.length });
  }

  // ── Tab ↔ Field Category live link — a simpler alternative to manually
  // picking users for Data Access / Class Access on this one tab: whoever
  // holds ANY of the linked categories (via field_access_grants)
  // automatically gets this tab's data too, re-evaluated fresh on every
  // request rather than copied once — a category grant with no row_filter
  // behaves like a global Data Access grant; one with a row_filter is
  // scoped exactly like that filter, live. A tab may link to several
  // categories at once (their grantees union together), same as one user
  // already holding several categories at once. Actually consumed by
  // exec/route.js's getMyTabDataAccess/getTabDataForUser (the self-service
  // "Student Data" card), the same consumer Data/Class Access already feed.
  if (action === 'get_tab_category_link') {
    const { tab_name } = payload || {};
    if (!tab_name) return NextResponse.json({ result: 'error', message: 'Tab name required.' });
    const rows = await sb(`portal_tabs?tab_name=eq.${encodeURIComponent(tab_name)}&select=linked_categories_json`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    let categories = [];
    try { categories = JSON.parse((rows[0] && rows[0].linked_categories_json) || '[]'); } catch {}
    return NextResponse.json({ result: 'success', categories: Array.isArray(categories) ? categories : [] });
  }
  if (action === 'set_tab_category_link') {
    const { tab_name, categories } = payload || {};
    if (!tab_name) return NextResponse.json({ result: 'error', message: 'Tab name required.' });
    const clean = [...new Set((Array.isArray(categories) ? categories : []).map(c => String(c || '').trim()).filter(Boolean))];
    const r = await sb(`portal_tabs?tab_name=eq.${encodeURIComponent(tab_name)}`, 'PATCH', { linked_categories_json: JSON.stringify(clean) });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', count: clean.length });
  }

  // ── Field categories (named, reusable groups of students_data columns) —
  // used both to scope a viewer's visible fields and to pick exactly which
  // columns a CSV export contains. Admin/editor-only management. ──────────
  if (action === 'get_field_categories') {
    const rows = await sb('field_categories?select=name,fields&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', categories: rows });
  }
  if (action === 'save_field_category') {
    const { name, fields } = payload;
    const cleanName = String(name || '').trim();
    if (!cleanName) return NextResponse.json({ result: 'error', message: 'Category name required.' });
    const cleanFields = Array.isArray(fields) ? [...new Set(fields.map(f => String(f || '').trim()).filter(Boolean))] : [];
    if (!cleanFields.length) return NextResponse.json({ result: 'error', message: 'Select at least one field.' });
    const existing = await sb(`field_categories?name=eq.${encodeURIComponent(cleanName)}`);
    if (existing?.error) return NextResponse.json({ result: 'error', message: existing.error });
    const rowData = { name: cleanName, fields: cleanFields, updated_at: new Date().toISOString() };
    const r = existing.length
      ? await sb(`field_categories?name=eq.${encodeURIComponent(cleanName)}`, 'PATCH', rowData)
      : await sb('field_categories', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'delete_field_category') {
    const { name } = payload;
    if (!name) return NextResponse.json({ result: 'error', message: 'Category name required.' });
    // Grants referencing this category cascade-delete via the FK — no
    // separate cleanup needed here.
    const r = await sb(`field_categories?name=eq.${encodeURIComponent(name)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Field access grants (which users are viewers of which categories) —
  // a viewer's visible fields = the union of every category they're granted.
  // Replace-all semantics per user_id, same idiom as set_tab_class_access. ──
  if (action === 'get_field_access_grants') {
    const rows = await sb('field_access_grants?select=user_id,category_name,can_edit,row_filter&order=user_id.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    const byUser = {};
    rows.forEach(r => { (byUser[r.user_id] = byUser[r.user_id] || []).push({ name: r.category_name, can_edit: !!r.can_edit, row_filter: r.row_filter || null }); });
    return NextResponse.json({ result: 'success', grants: Object.entries(byUser).map(([grant_user_id, categories]) => ({ user_id: grant_user_id, categories })) });
  }
  if (action === 'set_field_access_grants') {
    const { user_id: granteeId, categories } = payload;
    if (!granteeId) return NextResponse.json({ result: 'error', message: 'User required.' });
    const seen = new Set();
    const clean = (Array.isArray(categories) ? categories : [])
      .map(c => {
        // row_filter: { column: [values] } — only columns with >=1 selected
        // value are kept; an empty/missing column means "any value", so it's
        // dropped entirely rather than stored as an empty restriction.
        let rowFilter = null;
        if (c?.row_filter && typeof c.row_filter === 'object') {
          const clean_rf = {};
          Object.entries(c.row_filter).forEach(([col, vals]) => {
            if (Array.isArray(vals) && vals.length) clean_rf[col] = vals.map(v => String(v));
          });
          if (Object.keys(clean_rf).length) rowFilter = clean_rf;
        }
        return { name: String(c?.name || '').trim(), can_edit: !!c?.can_edit, row_filter: rowFilter };
      })
      .filter(c => c.name && !seen.has(c.name) && seen.add(c.name));
    const del = await sb(`field_access_grants?user_id=eq.${encodeURIComponent(granteeId)}`, 'DELETE');
    if (del?.error) return NextResponse.json({ result: 'error', message: del.error });
    if (clean.length) {
      const ins = await sb('field_access_grants', 'POST', clean.map(c => ({ user_id: granteeId, category_name: c.name, can_edit: c.can_edit, row_filter: c.row_filter })));
      if (ins?.error) return NextResponse.json({ result: 'error', message: 'One or more category names do not exist: ' + ins.error });
    }
    return NextResponse.json({ result: 'success', count: clean.length });
  }
  if (action === 'get_scope_column_values') {
    // Distinct values for the small set of categorical columns an admin can
    // scope a Field Category grant to (class/section/group/version) — shown
    // as checkboxes in the grant UI whenever a granted category includes
    // one of these columns.
    const rows = await sbAllRows('students_data?select=class,section,group,version');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    const sets = { class: new Set(), section: new Set(), group: new Set(), version: new Set() };
    rows.forEach(r => {
      if (r.class) sets.class.add(String(r.class).trim());
      if (r.section) sets.section.add(String(r.section).trim());
      sets.group.add(String(r.group || '').trim() || 'None');
      if (r.version) sets.version.add(String(r.version).trim());
    });
    const values = {};
    Object.entries(sets).forEach(([k, s]) => { values[k] = [...s].sort(); });
    return NextResponse.json({ result: 'success', values });
  }

  // ── Class-wide access grants (admin management) — a stronger, class-
  // scoped counterpart to the field categories above: every core field +
  // every custom tab's data for students in the granted class/section/
  // group combos, not just a named set of columns. Same replace-all-per-
  // user_id idiom as set_field_access_grants/set_tab_class_access. ────────
  if (action === 'get_class_access_grants') {
    const rows = await sb('class_access_grants?select=user_id,class,section,group,can_edit&order=user_id.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    const byUser = {};
    rows.forEach(r => { (byUser[r.user_id] = byUser[r.user_id] || []).push({ class: r.class, section: r.section, group: r.group || 'None', can_edit: !!r.can_edit }); });
    return NextResponse.json({ result: 'success', grants: Object.entries(byUser).map(([user_id, class_sections]) => ({ user_id, class_sections })) });
  }
  if (action === 'set_class_access_grants') {
    const { user_id: granteeId, class_sections } = payload;
    if (!granteeId) return NextResponse.json({ result: 'error', message: 'User required.' });
    const clean = (Array.isArray(class_sections) ? class_sections : [])
      .map(cs => ({ class: String(cs.class || '').trim(), section: String(cs.section || '').trim(), group: String(cs.group || '').trim() || 'None', can_edit: !!cs.can_edit }))
      .filter(cs => cs.class && cs.section);
    const del = await sb(`class_access_grants?user_id=eq.${encodeURIComponent(granteeId)}`, 'DELETE');
    if (del?.error) return NextResponse.json({ result: 'error', message: del.error });
    if (clean.length) {
      const ins = await sb('class_access_grants', 'POST', clean.map(cs => ({ user_id: granteeId, class: cs.class, section: cs.section, group: cs.group, can_edit: cs.can_edit })));
      if (ins?.error) return NextResponse.json({ result: 'error', message: ins.error });
    }
    return NextResponse.json({ result: 'success', count: clean.length });
  }

  // ── Class Teacher assignments (student.class_teacher_assignments) — a
  // database-backed fallback for the Google-Sheet-driven class-teacher
  // detection in exec/route.js's _getClassTeacherAssignments: the sheet
  // stays authoritative, but any class/section it can't resolve a name for
  // (or doesn't list at all) falls back to whatever's assigned here.
  //
  // Model: one teacher (user_id) holds ANY NUMBER of class+section+criteria
  // combos at once (e.g. Mr. X is class teacher of BOTH Ten/D and
  // Ten/BS-E) — but a given combo can only ever belong to ONE teacher, so
  // "assign" is teacher-centric (save_teacher_class_assignment replaces one
  // teacher's *entire* combo list in one call) rather than per-row. extra_
  // criteria is a jsonb {column:value} object for whichever columns beyond
  // class+section narrow this specific combo (e.g. {"group":"Science"}) —
  // {} means the combo is the whole class+section, no further narrowing.
  if (action === 'get_class_teacher_assignments') {
    const rows = await sb('class_teacher_assignments?select=class,section,extra_criteria,user_id&order=class.asc,section.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', assignments: rows });
  }
  if (action === 'save_teacher_class_assignment') {
    const { user_id: assigneeId, combos } = payload;
    const cleanAssignee = String(assigneeId || '').trim();
    if (!cleanAssignee) return NextResponse.json({ result: 'error', message: 'Teacher required.' });
    const cleanCombos = (Array.isArray(combos) ? combos : [])
      .map(c => ({
        class: String(c?.class || '').trim(),
        section: String(c?.section || '').trim(),
        extra_criteria: (c?.extra_criteria && typeof c.extra_criteria === 'object' && !Array.isArray(c.extra_criteria)) ? c.extra_criteria : {},
      }))
      .filter(c => c.class && c.section);

    if (!cleanCombos.length) {
      // No combos left — fully unassign this teacher.
      const del = await sb(`class_teacher_assignments?user_id=eq.${encodeURIComponent(cleanAssignee)}`, 'DELETE');
      if (del?.error) return NextResponse.json({ result: 'error', message: del.error });
      return NextResponse.json({ result: 'success' });
    }

    // Reject any combo already claimed by a DIFFERENT teacher — compare
    // extra_criteria by normalized (sorted-key) JSON since key order isn't
    // guaranteed to match between what's stored and what the client sent.
    const normJson = (o) => JSON.stringify(Object.fromEntries(Object.entries(o || {}).sort()));
    const existing = await sb('class_teacher_assignments?select=class,section,extra_criteria,user_id');
    if (existing?.error) return NextResponse.json({ result: 'error', message: existing.error });
    for (const c of cleanCombos) {
      const clash = existing.find(e =>
        e.user_id !== cleanAssignee && e.class === c.class && e.section === c.section &&
        normJson(e.extra_criteria) === normJson(c.extra_criteria)
      );
      if (clash) {
        const extraLabel = Object.values(c.extra_criteria).join('/');
        const label = extraLabel ? `${c.class}/${c.section}/${extraLabel}` : `${c.class}/${c.section}`;
        return NextResponse.json({ result: 'error', message: `${label} is already assigned to another teacher.` });
      }
    }

    const del = await sb(`class_teacher_assignments?user_id=eq.${encodeURIComponent(cleanAssignee)}`, 'DELETE');
    if (del?.error) return NextResponse.json({ result: 'error', message: del.error });
    const ins = await sb('class_teacher_assignments', 'POST', cleanCombos.map(c => ({ class: c.class, section: c.section, extra_criteria: c.extra_criteria, user_id: cleanAssignee })));
    if (ins?.error) return NextResponse.json({ result: 'error', message: ins.error });
    return NextResponse.json({ result: 'success' });
  }

  // Strictly 'Admin' only (not Student Portal Admin) — this matrix controls
  // Payroll visibility among the other 4 tabs, and a delegated Student
  // Portal Admin shouldn't be able to grant themselves or others access to
  // HR-sensitive salary data by editing the matrix that gates it.
  if (action === 'get_admin_tab_visibility' || action === 'save_admin_tab_visibility') {
    const roles = await _getUserRoles(user_id);
    if (!roles.includes('Admin')) {
      return NextResponse.json({ result: 'error', message: 'Only Admin can view or change module access.' }, { status: 403 });
    }
    if (action === 'get_admin_tab_visibility') {
      const matrix = await _getAdminTabVisibility();
      return NextResponse.json({ result: 'success', tabs: Object.keys(ADMIN_TAB_ACTIONS), defaults: ADMIN_TAB_DEFAULTS, matrix });
    }
    const { matrix } = payload;
    const clean = {};
    Object.keys(ADMIN_TAB_ACTIONS).forEach(tab => {
      const roleList = Array.isArray(matrix?.[tab]) ? matrix[tab].filter(r => typeof r === 'string') : ADMIN_TAB_DEFAULTS[tab];
      clean[tab] = [...new Set(['Admin', ...roleList])];
    });
    // sbTeacher()'s POST always sends Prefer: return=minimal — an upsert via
    // on_conflict needs resolution=merge-duplicates too, so this one goes
    // through a raw fetch instead (same reason generate_classwise_fees does).
    const upRes = await fetch(`${SB_URL}/rest/v1/system_settings?on_conflict=key`, {
      method: 'POST',
      headers: {
        apikey: SB_KEY,
        Authorization: `Bearer ${SB_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
        'Accept-Profile': 'teacher_staff',
        'Content-Profile': 'teacher_staff',
      },
      body: JSON.stringify({ key: 'admin_tab_visibility', value: clean }),
    });
    if (!upRes.ok) return NextResponse.json({ result: 'error', message: await upRes.text() });
    return NextResponse.json({ result: 'success', matrix: clean });
  }

  // Per-person tab grants — same Admin-only wall as the role matrix above,
  // additive to it (a grant only ever adds a tab for one specific user_id,
  // never removes what their role already gives them).
  if (action === 'get_admin_tab_user_grants' || action === 'save_admin_tab_user_grants') {
    const roles = await _getUserRoles(user_id);
    if (!roles.includes('Admin')) {
      return NextResponse.json({ result: 'error', message: 'Only Admin can view or change per-person tab access.' }, { status: 403 });
    }
    if (action === 'get_admin_tab_user_grants') {
      const matrix = await _getAdminTabUserGrants();
      return NextResponse.json({ result: 'success', tabs: Object.keys(ADMIN_TAB_ACTIONS), matrix });
    }
    const { matrix } = payload;
    const clean = {};
    Object.keys(ADMIN_TAB_ACTIONS).forEach(tab => {
      const userList = Array.isArray(matrix?.[tab]) ? matrix[tab].filter(u => typeof u === 'string' && u) : [];
      clean[tab] = [...new Set(userList)];
    });
    const upUserRes = await fetch(`${SB_URL}/rest/v1/system_settings?on_conflict=key`, {
      method: 'POST',
      headers: {
        apikey: SB_KEY,
        Authorization: `Bearer ${SB_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
        'Accept-Profile': 'teacher_staff',
        'Content-Profile': 'teacher_staff',
      },
      body: JSON.stringify({ key: 'admin_tab_user_grants', value: clean }),
    });
    if (!upUserRes.ok) return NextResponse.json({ result: 'error', message: await upUserRes.text() });
    return NextResponse.json({ result: 'success', matrix: clean });
  }

  // ── Fees & Dues ───────────────────────────────────────────────────────────
  if (action === 'get_fee_types') {
    const rows = await sb('fee_types?select=*&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', fee_types: rows });
  }
  if (action === 'save_fee_type') {
    const { id, name, code, description, is_active } = payload;
    if (!name || !code) return NextResponse.json({ result: 'error', message: 'Name and code required.' });
    const rowData = { name, code, description: description || '', is_active: is_active !== false };
    const r = id
      ? await sb(`fee_types?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
      : await sb('fee_types', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'delete_fee_type') {
    const r = await sb(`fee_types?id=eq.${encodeURIComponent(payload.id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  if (action === 'get_fee_structures') {
    const rows = await sb('fee_structures?select=*,fee_types(name,code)&order=academic_year.desc,class.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', fee_structures: rows });
  }
  if (action === 'save_fee_structure') {
    const { id, fee_type_id, class: cls, section, academic_year, amount, collection_mode } = payload;
    if (!fee_type_id || !cls || !academic_year) return NextResponse.json({ result: 'error', message: 'Fee type, class, and academic year required.' });
    const rowData = { fee_type_id, class: cls, section: section || null, academic_year, amount: Number(amount) || 0, collection_mode: collection_mode || 'Monthly' };
    const r = id
      ? await sb(`fee_structures?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
      : await sb('fee_structures', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'delete_fee_structure') {
    const r = await sb(`fee_structures?id=eq.${encodeURIComponent(payload.id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Fees chart (the Fee Structures screen's grid) ─────────────────────────
  // Rows = fee heads, columns = FEE_CYCLES, cells = amounts, all scoped to one
  // cohort (or one student). "Any" is stored as '' rather than null in the
  // scope columns — fee_structures was created by hand and `class` is
  // required by the pre-existing save_fee_structure, so it may well be NOT
  // NULL; '' satisfies either shape, and both '' and null are read back as
  // "any" so legacy rows keep working.
  const _feeAny = v => (v == null || v === '') ? '' : String(v);
  const _feeScopeOf = p => {
    const s = (p && p.scope) || {};
    const out = {};
    FEE_SCOPE_COLS.forEach(c => { out[c] = _feeAny(s[c]); });
    return out;
  };
  const _feeScopeEq = (row, scope) => FEE_SCOPE_COLS.every(c => _feeAny(row[c]) === scope[c]);
  // students_data calls the group column "group"; the chart column had to be
  // renamed student_group to dodge the SQL reserved word.
  const _feeStudentCol = c => (c === 'student_group' ? 'group' : c);
  const _feeScopeMatchesStudent = (row, stu) => FEE_SCOPE_COLS.every(c => {
    const want = _feeAny(row[c]);
    return want === '' || want === _feeAny(stu[_feeStudentCol(c)]);
  });
  const _feeScopeSpecificity = row => FEE_SCOPE_COLS.reduce((n, c) => n + (_feeAny(row[c]) === '' ? 0 : 1), 0);
  const _feePut = (obj, row) => {
    if (!row.cycle) return; // pre-chart legacy row: no column to put it in
    (obj[row.fee_type_id] = obj[row.fee_type_id] || {})[row.cycle] = Number(row.amount) || 0;
  };

  // Cohort tally for the fee screens' Class/Section/Group/... dropdowns: the
  // same {candidateCols, rows} shape as get_class_sections' dynamic mode, but
  // limited to the dimensions a fee chart can actually be scoped by, and only
  // counts - no student records.
  if (action === 'fee_scope_options') {
    const dims = ['group', 'version', 'shift', 'session', 'student_category'];
    const rows = await sbAllRows(`students_data?select=${['class', 'section', ...dims].join(',')}`);
    if (rows?.error) return NextResponse.json({ candidateCols: [], rows: [] });
    const seen = new Map();
    rows.forEach(r => {
      const cls = String(r.class || '').trim(), sec = String(r.section || '').trim();
      if (!cls || !sec) return;
      const extras = {};
      dims.forEach(c => { extras[c] = String(r[c] || '').trim() || 'None'; });
      const key = JSON.stringify([cls, sec, extras]);
      if (!seen.has(key)) seen.set(key, { class: cls, section: sec, extras, count: 0 });
      seen.get(key).count++;
    });
    return NextResponse.json({ candidateCols: dims, rows: [...seen.values()] });
  }

  // Student finder for per-student fees: only the fields needed to pick the
  // right student - not the full record search_students returns (phones,
  // parents' names), which the fees audience has no need to see.
  if (action === 'fee_search_students') {
    const { class: cls, section, student_category } = payload || {};
    if (!cls && !section && !student_category) return NextResponse.json({ result: 'error', message: 'Pick at least one filter.' });
    const rows = await _searchStudents({ class: cls, section }, ['student_id', 'student_name', 'class', 'section', 'roll', 'student_category'],
      student_category ? { student_category: [student_category] } : null);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', rows });
  }

  if (action === 'sync_fee_types_from_ledgers') {
    const ledgers = await sbAccountsRead('ledgers?select=id,name,group_id,account_groups(name)&order=id.asc');
    if (ledgers?.error) return NextResponse.json({ result: 'error', message: ledgers.error });
    const income = (Array.isArray(ledgers) ? ledgers : []).filter(l => l.account_groups && l.account_groups.name === 'Direct Income');
    const existing = await sb('fee_types?select=id,name,ledger_id');
    if (existing?.error) return NextResponse.json({ result: 'error', message: existing.error });
    const byLedger = new Set(), byName = new Map();
    (existing || []).forEach(f => {
      if (f.ledger_id != null) byLedger.add(String(f.ledger_id));
      byName.set(String(f.name).trim().toLowerCase(), f);
    });
    let created = 0, linked = 0;
    for (const l of income) {
      if (byLedger.has(String(l.id))) continue;
      const match = byName.get(String(l.name).trim().toLowerCase());
      if (match) {
        // Same name, no link yet — adopt the existing head rather than
        // creating a duplicate fee type beside it.
        const r = await sb(`fee_types?id=eq.${encodeURIComponent(match.id)}`, 'PATCH', { ledger_id: l.id });
        if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
        linked++;
        continue;
      }
      const code = String(l.name).replace(/-INC$/i, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase().slice(0, 40);
      const r = await sb('fee_types', 'POST', {
        name: l.name, code, description: 'Linked to Accounts ledger: ' + l.name,
        is_active: true, ledger_id: l.id, sort_order: l.id,
      });
      if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
      created++;
    }
    return NextResponse.json({ result: 'success', created, linked, ledger_count: income.length });
  }

  if (action === 'get_fee_chart') {
    const { academic_year, student_id } = payload || {};
    if (!academic_year) return NextResponse.json({ result: 'error', message: 'Academic year required.' });
    const scope = _feeScopeOf(payload);
    const [types, allRows] = await Promise.all([
      sb('fee_types?select=*&order=sort_order.asc,name.asc'),
      sbAllRows(`fee_structures?academic_year=eq.${encodeURIComponent(academic_year)}&select=*`),
    ]);
    if (types?.error) return NextResponse.json({ result: 'error', message: types.error });
    if (allRows?.error) return NextResponse.json({ result: 'error', message: allRows.error });
    const rows = Array.isArray(allRows) ? allRows : [];
    const cohortRows = rows.filter(r => !r.student_id);
    const base = {}, extra = {};
    let student = null;

    if (student_id) {
      const stuRows = await sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}&select=*&limit=1`);
      if (stuRows?.error) return NextResponse.json({ result: 'error', message: stuRows.error });
      if (!stuRows.length) return NextResponse.json({ result: 'error', message: 'Student not found.' });
      student = stuRows[0];
      // Most specific matching cohort row wins per (fee head × cycle): a
      // Class-6/Section-A row beats a Class-6 row beats a school-wide one.
      // Equal specificity falls back to the newest row.
      const best = {};
      cohortRows.forEach(r => {
        if (!_feeScopeMatchesStudent(r, student)) return;
        const k = r.fee_type_id + '|' + (r.cycle || '');
        const sp = _feeScopeSpecificity(r);
        const cur = best[k];
        if (!cur || sp > cur.sp || (sp === cur.sp && r.id > cur.row.id)) best[k] = { sp, row: r };
      });
      Object.values(best).forEach(b => _feePut(base, b.row));
      rows.filter(r => String(r.student_id) === String(student_id)).forEach(r => _feePut(extra, r));
    } else {
      cohortRows.filter(r => _feeScopeEq(r, scope)).forEach(r => _feePut(base, r));
    }
    return NextResponse.json({ result: 'success', cycles: FEE_CYCLES, fee_types: types || [], base, extra, student });
  }

  // One cell. Scope matching is done here in JS rather than as PostgREST
  // filters because "any" can be either '' or null on legacy rows, and
  // expressing that as a query string is far more fragile than comparing a
  // handful of candidate rows.
  async function _saveFeeChartCell(p) {
    const { academic_year, fee_type_id, cycle, student_id } = p;
    if (!academic_year || !fee_type_id || !cycle) return { error: 'Academic year, fee type and cycle are required.' };
    if (!FEE_CYCLES.includes(cycle)) return { error: `Unknown cycle "${cycle}".` };
    const scope = _feeScopeOf(p);
    const amt = Number(p.amount) || 0;
    const candidates = await sb(`fee_structures?academic_year=eq.${encodeURIComponent(academic_year)}&fee_type_id=eq.${encodeURIComponent(fee_type_id)}&cycle=eq.${encodeURIComponent(cycle)}&select=*`);
    if (candidates?.error) return { error: candidates.error };
    const match = (candidates || []).find(r => (
      student_id ? String(r.student_id || '') === String(student_id) : !r.student_id && _feeScopeEq(r, scope)
    ));
    // A zero/blank cell is an absent row, not a stored zero — keeps the
    // table to only the fees that actually apply.
    if (!(amt > 0)) {
      if (match) {
        const del = await sb(`fee_structures?id=eq.${encodeURIComponent(match.id)}`, 'DELETE');
        if (del?.error) return { error: del.error };
      }
      return { ok: true, amount: 0 };
    }
    if (match) {
      const upd = await sb(`fee_structures?id=eq.${encodeURIComponent(match.id)}`, 'PATCH', { amount: amt });
      if (upd?.error) return { error: upd.error };
      return { ok: true, amount: amt };
    }
    const row = {
      fee_type_id, academic_year, cycle, amount: amt,
      collection_mode: p.collection_mode || 'Monthly',
      student_id: student_id || null,
    };
    FEE_SCOPE_COLS.forEach(c => { row[c] = student_id ? '' : scope[c]; });
    const ins = await sb('fee_structures', 'POST', row);
    if (ins?.error) return { error: ins.error };
    return { ok: true, amount: amt };
  }

  if (action === 'save_fee_chart_cell') {
    const r = await _saveFeeChartCell(payload || {});
    if (r.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', amount: r.amount });
  }

  if (action === 'bulk_save_fee_chart') {
    const { rows } = payload || {};
    if (!Array.isArray(rows) || !rows.length) return NextResponse.json({ result: 'error', message: 'No rows to save.' });
    let saved = 0;
    const errors = [];
    for (let i = 0; i < rows.length; i++) {
      const r = await _saveFeeChartCell(rows[i] || {});
      if (r.error) errors.push({ row: i + 2, message: r.error });
      else saved++;
    }
    return NextResponse.json({ result: 'success', saved, errors });
  }

  // ── Remission ────────────────────────────────────────────────────────────
  // A lump sum waived for one student, split across their non-zero unpaid fee
  // heads in proportion to what each head is worth. Split in whole paisa with
  // largest-remainder distribution so the lines always add back to exactly the
  // lump sum — a plain per-line round can drift by a few paisa, which on a
  // financial record reads as a mistake.
  function _feeProRata(total, weights) {
    const totalPaisa = Math.round(Number(total) * 100);
    const sum = weights.reduce((a, w) => a + w, 0);
    if (!(sum > 0) || !(totalPaisa > 0)) return weights.map(() => 0);
    const raw = weights.map(w => (totalPaisa * w) / sum);
    const floors = raw.map(x => Math.floor(x));
    let left = totalPaisa - floors.reduce((a, b) => a + b, 0);
    const order = raw.map((x, i) => ({ i, frac: x - Math.floor(x) })).sort((a, b) => b.frac - a.frac);
    for (let k = 0; k < order.length && left > 0; k++, left--) floors[order[k].i]++;
    return floors.map(p => p / 100);
  }

  // Effective chart for one student = most-specific cohort match + their own
  // additive rows, minus any head already settled in student_fees.
  async function _feeEligibleHeads(student_id, academic_year, cycle) {
    const stuRows = await sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}&select=*&limit=1`);
    if (stuRows?.error) return { error: stuRows.error };
    if (!stuRows.length) return { error: 'Student not found.' };
    const student = stuRows[0];
    const allRows = await sbAllRows(`fee_structures?academic_year=eq.${encodeURIComponent(academic_year)}&select=*`);
    if (allRows?.error) return { error: allRows.error };
    const rows = Array.isArray(allRows) ? allRows : [];
    const best = {};
    rows.filter(r => !r.student_id).forEach(r => {
      if (!_feeScopeMatchesStudent(r, student)) return;
      const k = r.fee_type_id + '|' + (r.cycle || '');
      const sp = _feeScopeSpecificity(r);
      const cur = best[k];
      if (!cur || sp > cur.sp || (sp === cur.sp && r.id > cur.row.id)) best[k] = { sp, row: r };
    });
    const eff = {};
    const add = row => {
      if (!row.cycle) return;
      if (cycle && row.cycle !== cycle) return;
      eff[row.fee_type_id] = (eff[row.fee_type_id] || 0) + (Number(row.amount) || 0);
    };
    Object.values(best).forEach(b => add(b.row));
    rows.filter(r => String(r.student_id || '') === String(student_id)).forEach(add);

    // Heads already settled: every generated row for them is marked paid.
    const feeRows = await sb(`student_fees?student_id=eq.${encodeURIComponent(student_id)}&academic_year=eq.${encodeURIComponent(academic_year)}${cycle ? `&fee_month=eq.${encodeURIComponent(cycle)}` : ''}&select=fee_type_id,status`);
    if (feeRows?.error) return { error: feeRows.error };
    const seen = {}, unpaid = new Set();
    (feeRows || []).forEach(f => { seen[f.fee_type_id] = true; if (f.status !== 'paid') unpaid.add(String(f.fee_type_id)); });
    const heads = Object.keys(eff)
      .filter(ft => eff[ft] > 0)
      .filter(ft => !seen[ft] || unpaid.has(String(ft)))
      .map(ft => ({ fee_type_id: isNaN(Number(ft)) ? ft : Number(ft), amount: eff[ft] }));
    return { heads };
  }

  if (action === 'preview_fee_remission_split') {
    const { student_id, academic_year, cycle, total_amount } = payload || {};
    if (!student_id || !academic_year) return NextResponse.json({ result: 'error', message: 'Student and academic year required.' });
    const total = Number(total_amount) || 0;
    if (!(total > 0)) return NextResponse.json({ result: 'error', message: 'Remission amount must be greater than zero.' });
    const res = await _feeEligibleHeads(student_id, academic_year, cycle || null);
    if (res.error) return NextResponse.json({ result: 'error', message: res.error });
    const heads = res.heads;
    if (!heads.length) return NextResponse.json({ result: 'error', message: 'This student has no non-zero unpaid fees to apply a remission to.' });
    const payable = heads.reduce((a, h) => a + h.amount, 0);
    if (total > payable) return NextResponse.json({ result: 'error', message: `Remission (৳${total}) is more than the student's outstanding fees (৳${payable}).` });
    const split = _feeProRata(total, heads.map(h => h.amount));
    const lines = heads.map((h, i) => ({ fee_type_id: h.fee_type_id, payable: h.amount, amount: split[i] }));
    return NextResponse.json({ result: 'success', lines, payable, total });
  }

  if (action === 'get_fee_remission') {
    const { student_id, academic_year } = payload || {};
    if (!student_id) return NextResponse.json({ result: 'error', message: 'student_id required.' });
    const rows = await sb(`fee_remissions?student_id=eq.${encodeURIComponent(student_id)}${academic_year ? `&academic_year=eq.${encodeURIComponent(academic_year)}` : ''}&select=*&order=created_at.desc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', remissions: rows });
  }

  if (action === 'save_fee_remission') {
    const { id, student_id, academic_year, cycle, total_amount, lines, auto_split, reason } = payload || {};
    if (!student_id || !academic_year) return NextResponse.json({ result: 'error', message: 'Student and academic year required.' });
    const total = Number(total_amount) || 0;
    if (!(total > 0)) return NextResponse.json({ result: 'error', message: 'Remission amount must be greater than zero.' });
    const cleanLines = (Array.isArray(lines) ? lines : [])
      .map(l => ({ fee_type_id: l.fee_type_id, amount: Number(l.amount) || 0 }))
      .filter(l => l.fee_type_id != null && l.amount > 0);
    if (!cleanLines.length) return NextResponse.json({ result: 'error', message: 'The remission has no lines to apply.' });
    const lineSum = Math.round(cleanLines.reduce((a, l) => a + l.amount, 0) * 100) / 100;
    if (Math.abs(lineSum - total) > 0.01) {
      return NextResponse.json({ result: 'error', message: `The lines add up to ৳${lineSum}, which doesn't match the remission total of ৳${total}.` });
    }
    const rowData = {
      student_id, academic_year, cycle: cycle || null, total_amount: total,
      lines: cleanLines, auto_split: auto_split !== false, reason: reason || '',
      created_by: user_id || null, updated_at: new Date().toISOString(),
    };
    const r = id
      ? await sb(`fee_remissions?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
      : await sb('fee_remissions', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  if (action === 'delete_fee_remission') {
    const r = await sb(`fee_remissions?id=eq.${encodeURIComponent(payload.id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  if (action === 'get_late_fee_rules') {
    const rows = await sb('late_fee_rules?select=*&order=rule_name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', rules: rows });
  }
  if (action === 'save_late_fee_rule') {
    const { id, rule_name, amount, due_day_of_month, conditions, is_active } = payload;
    if (!rule_name || !amount) return NextResponse.json({ result: 'error', message: 'Rule name and amount required.' });
    const day = Number(due_day_of_month);
    if (!day || day < 1 || day > 31) return NextResponse.json({ result: 'error', message: 'Due day must be between 1 and 31.' });
    const rowData = { rule_name, amount: Number(amount), due_day_of_month: day, conditions: conditions || '', is_active: is_active !== false };
    const r = id
      ? await sb(`late_fee_rules?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
      : await sb('late_fee_rules', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'delete_late_fee_rule') {
    const r = await sb(`late_fee_rules?id=eq.${encodeURIComponent(payload.id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // Applies the late fee (a fixed one-time amount, per the rule) to any
  // still-due student_fees row whose fee_month has passed due_day_of_month —
  // idempotent: only touches rows that don't already carry this rule.
  async function _applyLateFees() {
    const today = new Date();
    const day = today.getDate();
    const rules = await sb('late_fee_rules?is_active=eq.true&select=*');
    if (rules?.error || !Array.isArray(rules)) return;
    for (const rule of rules) {
      if (day <= rule.due_day_of_month) continue;
      const due = await sb(`student_fees?status=eq.due&late_fee_rule_id=is.null&select=id,amount,active_amount`);
      if (due?.error || !Array.isArray(due)) continue;
      await Promise.all(due.map(f => sb(`student_fees?id=eq.${f.id}`, 'PATCH', {
        late_fee_rule_id: rule.id,
        amount: Number(f.amount) + Number(rule.amount),
        active_amount: Number(f.active_amount) + Number(rule.amount),
      })));
    }
  }

  if (action === 'generate_classwise_fees') {
    const { fee_type_id, class: cls, section, academic_year, fee_month, student_category } = payload;
    if (!fee_type_id || !cls || !academic_year || !fee_month) return NextResponse.json({ result: 'error', message: 'Fee type, class, academic year, and month required.' });
    const structRows = await sb(`fee_structures?fee_type_id=eq.${encodeURIComponent(fee_type_id)}&class=eq.${encodeURIComponent(cls)}&academic_year=eq.${encodeURIComponent(academic_year)}${section ? `&section=eq.${encodeURIComponent(section)}` : ''}`);
    if (structRows?.error || !structRows.length) return NextResponse.json({ result: 'error', message: 'No fee structure found for this class/year.' });
    const amount = Number(structRows[0].amount) || 0;
    const studentRows = await sb(`students_data?class=eq.${encodeURIComponent(cls)}${section ? `&section=eq.${encodeURIComponent(section)}` : ''}${student_category ? `&student_category=eq.${encodeURIComponent(student_category)}` : ''}&select=student_id`);
    if (studentRows?.error) return NextResponse.json({ result: 'error', message: studentRows.error });
    const rows = studentRows.map(s => ({ student_id: s.student_id, fee_type_id, academic_year, fee_month, amount, active_amount: amount, deferred_amount: 0 }));
    if (!rows.length) return NextResponse.json({ result: 'error', message: `No students found for this class${student_category ? ' in category ' + student_category : ''}.` });
    // on_conflict skip: a student already billed for this fee/month is left untouched.
    const ins = await fetch(`${SB_URL}/rest/v1/student_fees?on_conflict=student_id,fee_type_id,academic_year,fee_month`, {
      method: 'POST',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json', 'Content-Profile': 'student', Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify(rows),
    });
    const insText = await ins.text();
    if (!ins.ok) return NextResponse.json({ result: 'error', message: insText });
    const created = insText ? JSON.parse(insText) : [];
    return NextResponse.json({ result: 'success', generated: created.length, skipped: rows.length - created.length });
  }
  if (action === 'generate_individual_fee') {
    const { student_id, fee_type_id, academic_year, fee_month } = payload;
    if (!student_id || !fee_type_id || !academic_year || !fee_month) return NextResponse.json({ result: 'error', message: 'Student, fee type, academic year, and month required.' });
    const studentRows = await sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}&select=class,section`);
    if (studentRows?.error || !studentRows.length) return NextResponse.json({ result: 'error', message: 'Student not found.' });
    const { class: cls, section } = studentRows[0];
    const structRows = await sb(`fee_structures?fee_type_id=eq.${encodeURIComponent(fee_type_id)}&class=eq.${encodeURIComponent(cls)}&academic_year=eq.${encodeURIComponent(academic_year)}`);
    if (structRows?.error || !structRows.length) return NextResponse.json({ result: 'error', message: 'No fee structure found for this student\'s class/year.' });
    const amount = Number(structRows[0].amount) || 0;
    const r = await sb('student_fees', 'POST', { student_id, fee_type_id, academic_year, fee_month, amount, active_amount: amount, deferred_amount: 0 });
    if (r?.error) return NextResponse.json({ result: 'error', message: 'Already generated for this month, or: ' + r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'remove_individual_fee') {
    const { student_fee_id } = payload;
    if (!student_fee_id) return NextResponse.json({ result: 'error', message: 'student_fee_id required.' });
    const r = await sb(`student_fees?id=eq.${encodeURIComponent(student_fee_id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  if (action === 'set_discount') {
    const { student_id, fee_type_id, discount_type, value, reason } = payload;
    if (!student_id || !value) return NextResponse.json({ result: 'error', message: 'Student and value required.' });
    const r = await sb('fee_discounts', 'POST', { student_id, fee_type_id: fee_type_id || null, discount_type: discount_type || 'fixed', value: Number(value), reason: reason || '' });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'get_discounts') {
    const { student_id } = payload;
    const rows = await sb(`fee_discounts?${student_id ? `student_id=eq.${encodeURIComponent(student_id)}&` : ''}select=*&order=created_at.desc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', discounts: rows });
  }

  // Splits amount between the active (billable now) and deferred portions of
  // one student_fees row, per the demo's "Partial Payments" behaviour.
  if (action === 'set_partial_split') {
    const { student_fee_id, active_amount } = payload;
    const feeRows = await sb(`student_fees?id=eq.${encodeURIComponent(student_fee_id)}&select=amount`);
    if (feeRows?.error || !feeRows.length) return NextResponse.json({ result: 'error', message: 'Fee not found.' });
    const total = Number(feeRows[0].amount);
    const active = Number(active_amount);
    if (!(active > 0) || active > total) return NextResponse.json({ result: 'error', message: 'Active amount must be between 0 and the total fee.' });
    const r = await sb(`student_fees?id=eq.${encodeURIComponent(student_fee_id)}`, 'PATCH', { active_amount: active, deferred_amount: total - active });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  if (action === 'record_payment') {
    const { student_fee_id, amount, method, receipt_no } = payload;
    if (!student_fee_id || !amount) return NextResponse.json({ result: 'error', message: 'student_fee_id and amount required.' });
    const feeRows = await sb(`student_fees?id=eq.${encodeURIComponent(student_fee_id)}&select=*`);
    if (feeRows?.error || !feeRows.length) return NextResponse.json({ result: 'error', message: 'Fee not found.' });
    const fee = feeRows[0];
    const pay = Number(amount);
    const ins = await sb('fee_payments', 'POST', { student_fee_id, amount: pay, method: method || 'Manual', receipt_no: receipt_no || '' });
    if (ins?.error) return NextResponse.json({ result: 'error', message: ins.error });
    // Paying off the active portion in full activates the deferred portion
    // (moves it into active_amount) and marks the row paid if nothing is left.
    const remainingActive = Number(fee.active_amount) - pay;
    const patch = remainingActive > 0
      ? { active_amount: remainingActive }
      : (Number(fee.deferred_amount) > 0
          ? { active_amount: Number(fee.deferred_amount) + (remainingActive < 0 ? remainingActive : 0), deferred_amount: 0 }
          : { active_amount: 0, status: 'paid' });
    const upd = await sb(`student_fees?id=eq.${encodeURIComponent(student_fee_id)}`, 'PATCH', patch);
    if (upd?.error) return NextResponse.json({ result: 'error', message: upd.error });
    return NextResponse.json({ result: 'success' });
  }

  if (action === 'get_student_fees') {
    const { student_id } = payload;
    if (!student_id) return NextResponse.json({ result: 'error', message: 'student_id required.' });
    await _applyLateFees().catch(() => {});
    const rows = await sb(`student_fees?student_id=eq.${encodeURIComponent(student_id)}&select=*,fee_types(name,code)&order=academic_year.desc,fee_month.desc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', fees: rows });
  }

  if (action === 'get_defaulters_list') {
    const { class: cls, academic_year, student_category } = payload || {};
    const rows = await sb(`student_fees?status=eq.due&select=student_id,fee_type_id,academic_year,fee_month,active_amount,fee_types(name)&order=student_id.asc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    let filtered = rows.filter(r => Number(r.active_amount) > 0 && (!academic_year || r.academic_year === academic_year));
    // One roster lookup covers both filters — class and category narrow the
    // same student_id set, so they compose instead of needing two passes.
    if (cls || student_category) {
      let q = 'students_data?select=student_id';
      if (cls) q += `&class=eq.${encodeURIComponent(cls)}`;
      if (student_category) q += `&student_category=eq.${encodeURIComponent(student_category)}`;
      const roster = await sb(q);
      if (roster?.error) return NextResponse.json({ result: 'error', message: roster.error });
      const ids = new Set((roster || []).map(s => s.student_id));
      filtered = filtered.filter(r => ids.has(r.student_id));
    }
    return NextResponse.json({ result: 'success', defaulters: filtered });
  }
  if (action === 'get_fees_collection_report') {
    const { academic_year } = payload || {};
    const payRows = await sb(`fee_payments?select=amount,paid_at,student_fees(fee_type_id,academic_year,fee_types(name))&order=paid_at.desc`);
    if (payRows?.error) return NextResponse.json({ result: 'error', message: payRows.error });
    const filtered = academic_year ? payRows.filter(p => p.student_fees?.academic_year === academic_year) : payRows;
    const byType = {};
    filtered.forEach(p => {
      const name = p.student_fees?.fee_types?.name || 'Unknown';
      byType[name] = (byType[name] || 0) + Number(p.amount);
    });
    const total = filtered.reduce((s, p) => s + Number(p.amount), 0);
    return NextResponse.json({ result: 'success', total, by_fee_type: byType, transactions: filtered });
  }

  if (action === 'get_fee_accounts') {
    const rows = await sb('fee_accounts?select=*&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', accounts: rows });
  }
  if (action === 'save_fee_account') {
    const { id, name, type, opening_balance } = payload;
    if (!name) return NextResponse.json({ result: 'error', message: 'Name required.' });
    const rowData = { name, type: type || 'bank', opening_balance: Number(opening_balance) || 0 };
    const r = id
      ? await sb(`fee_accounts?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
      : await sb('fee_accounts', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'record_account_transaction') {
    const { account_id, direction, amount, counterparty_account_id, reference } = payload;
    if (!account_id || !direction || !amount) return NextResponse.json({ result: 'error', message: 'Account, direction, and amount required.' });
    const r = await sb('fee_account_transactions', 'POST', { account_id, direction, amount: Number(amount), counterparty_account_id: counterparty_account_id || null, reference: reference || '' });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'get_account_register') {
    const { account_id } = payload || {};
    const rows = await sb(`fee_account_transactions?${account_id ? `account_id=eq.${encodeURIComponent(account_id)}&` : ''}select=*&order=occurred_at.desc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', transactions: rows });
  }

  // ── Attendance ────────────────────────────────────────────────────────────
  // ESP32/NFC (student.attendance_records) stays the primary channel — a row
  // present for a student+date means present, no row means absent unless a
  // manual override says otherwise. Devices/punch-log below are for optional
  // additional hardware (e.g. ZKTeco), never a replacement for ESP32.
  if (action === 'get_attendance_report') {
    const { class: cls, section, date } = payload || {};
    if (!date) return NextResponse.json({ result: 'error', message: 'date required.' });
    const roster = await sb(`students_data?class=eq.${encodeURIComponent(cls || '')}${section ? `&section=eq.${encodeURIComponent(section)}` : ''}&select=student_id,student_name,roll,photo&order=roll.asc`);
    if (roster?.error) return NextResponse.json({ result: 'error', message: roster.error });
    _sortByRollInPlace(roster);
    // School-wide, unfiltered by class — plain sb() silently caps at
    // PostgREST's 3000-row max_rows with no guaranteed order (see
    // get_today_attendance_overview above), so must paginate.
    const [present, overrides] = await Promise.all([
      sbAllRows(`attendance_records?date=eq.${encodeURIComponent(date)}&select=student_id,entry_time,exit_time,pass`),
      sbAllRows(`manual_attendance_overrides?date=eq.${encodeURIComponent(date)}&select=student_id,status,reason`),
    ]);
    const presentByStudent = {};
    (Array.isArray(present) ? present : []).forEach(p => { presentByStudent[p.student_id] = p; });
    const overrideMap = {};
    (Array.isArray(overrides) ? overrides : []).forEach(o => { overrideMap[o.student_id] = o; });
    const rows = roster.map(s => {
      const ov = overrideMap[s.student_id];
      const pr = presentByStudent[s.student_id];
      const status = ov ? ov.status : (pr ? 'present' : 'absent');
      const pass = pr && pr.pass;
      const isOut = !!(pass && pass.status === 'out');
      const history = pass && Array.isArray(pass.history) ? pass.history : [];
      return {
        student_id: s.student_id, student_name: s.student_name, roll: s.roll, photo: s.photo, status,
        source: ov ? 'manual' : (pr ? 'device' : 'none'),
        entry_time: (pr && pr.entry_time) || null,
        exit_time: (pr && pr.exit_time) || null,
        is_out: isOut,
        out_since: isOut && history.length ? history[history.length - 1].out : null,
      };
    });
    const presentCount = rows.filter(r => r.status === 'present').length;
    return NextResponse.json({ result: 'success', date, rows, present_count: presentCount, absent_count: rows.length - presentCount });
  }
  if (action === 'save_manual_attendance') {
    const { student_id, date, status, marked_by, reason } = payload;
    if (!student_id || !date || !status) return NextResponse.json({ result: 'error', message: 'student_id, date, and status required.' });
    const rowData = { student_id, date, status, marked_by: marked_by || null, reason: reason || '' };
    const existing = await sb(`manual_attendance_overrides?student_id=eq.${encodeURIComponent(student_id)}&date=eq.${encodeURIComponent(date)}`);
    const r = (!existing?.error && existing.length)
      ? await sb(`manual_attendance_overrides?student_id=eq.${encodeURIComponent(student_id)}&date=eq.${encodeURIComponent(date)}`, 'PATCH', rowData)
      : await sb('manual_attendance_overrides', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'save_bulk_manual_attendance') {
    const { date, marked_by, entries } = payload; // entries: [{student_id, status}]
    if (!date || !Array.isArray(entries) || !entries.length) return NextResponse.json({ result: 'error', message: 'date and entries required.' });
    await Promise.all(entries.map(async e => {
      const existing = await sb(`manual_attendance_overrides?student_id=eq.${encodeURIComponent(e.student_id)}&date=eq.${encodeURIComponent(date)}`);
      const rowData = { student_id: e.student_id, date, status: e.status, marked_by: marked_by || null };
      return (!existing?.error && existing.length)
        ? sb(`manual_attendance_overrides?student_id=eq.${encodeURIComponent(e.student_id)}&date=eq.${encodeURIComponent(date)}`, 'PATCH', rowData)
        : sb('manual_attendance_overrides', 'POST', rowData);
    }));
    return NextResponse.json({ result: 'success', count: entries.length });
  }

  if (action === 'get_staff_attendance_report') {
    const { date } = payload || {};
    if (!date) return NextResponse.json({ result: 'error', message: 'date required.' });
    const dayStart = `${date}T00:00:00`, dayEnd = `${date}T23:59:59`;
    const rows = await sb(`attendance_punch_log?person_type=eq.staff&punch_time=gte.${encodeURIComponent(dayStart)}&punch_time=lte.${encodeURIComponent(dayEnd)}&select=*&order=punch_time.asc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', punches: rows });
  }

  if (action === 'get_attendance_devices') {
    const rows = await sb('attendance_devices?select=*&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', devices: rows });
  }
  if (action === 'save_attendance_device') {
    const { id, name, device_type, ip, port, firmware_password, api_username, api_password, sync_interval, is_active, description } = payload;
    if (!name || !ip) return NextResponse.json({ result: 'error', message: 'Device name and IP required.' });
    const rowData = { name, device_type: device_type || 'esp32', ip, port: Number(port) || null, firmware_password: firmware_password || null, api_username: api_username || null, api_password: api_password || null, sync_interval: Number(sync_interval) || 30, is_active: is_active !== false, description: description || '' };
    const r = id
      ? await sb(`attendance_devices?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
      : await sb('attendance_devices', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'delete_attendance_device') {
    const r = await sb(`attendance_devices?id=eq.${encodeURIComponent(payload.id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── ESP32 heartbeat devices (student.device_health) ─────────────────────
  // Distinct from attendance_devices above (manually-registered ZKTeco-style
  // terminals) — these rows are written automatically by each ESP32 unit's
  // own heartbeat (see device_health's upsert-by-device_hash contract), so
  // there's nothing to "add" here, only to assign: which class a given
  // physical unit is sitting in front of. One row per device_hash (the
  // table itself is a heartbeat log, not a device registry, so this
  // collapses it down to each hash's latest ping).
  if (action === 'get_device_health_list') {
    const rows = await sb('device_health?select=*&order=created_at.desc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    const { devices } = _decodeDeviceHealthList(rows);
    const students = await sbAllRows('students_data?select=session');
    const sessions = students?.error ? [] : [...new Set(students.map(r => String(r.session || '').trim()).filter(Boolean))].sort().reverse();
    await _attachLastCommands(devices);
    return NextResponse.json({ result: 'success', devices, sessions });
  }

  // One session for a group of terminals: the firmware applies it to all their classes.
  if (action === 'set_devices_session') {
    const hashes = [...new Set((Array.isArray(payload?.device_hashes) ? payload.device_hashes : []).map(String).filter(Boolean))];
    const session = String(payload?.session || '').trim();
    if (!hashes.length) return NextResponse.json({ result: 'error', message: 'Tick at least one device.' });
    if (session.length > 23) return NextResponse.json({ result: 'error', message: 'That session name is too long for the device.' });
    const filter = `device_hash=in.(${hashes.map(h => `"${encodeURIComponent(h.replace(/"/g, ''))}"`).join(',')})`;
    const r = await sb(`device_health?${filter}`, 'PATCH', { assigned_session: session || null });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    // Tell the admin about classes that have no student in this session: that device would get none of them.
    const empty = [];
    if (session) {
      const [rows, students] = await Promise.all([sb(`device_health?${filter}&select=assigned_class,assigned_section,assigned_extra_classes`), sbAllRows('students_data?select=class,section,session')]);
      if (!rows?.error && !students?.error) {
        const have = new Set(students.filter(x => String(x.session || '') === session).map(x => `${x.class}-${x.section}`));
        rows.forEach(d => {
          const keys = d.assigned_class && d.assigned_section ? [`${d.assigned_class}-${d.assigned_section}`] : [];
          String(d.assigned_extra_classes || '').split(',').forEach(e => {
            const [cls, sec] = e.trim().split('-').map(v => v.replace(/~/g, '-'));
            if (cls && sec) keys.push(`${cls}-${sec}`);
          });
          keys.forEach(k => { if (!have.has(k) && !empty.includes(k)) empty.push(k); });
        });
      }
    }
    return NextResponse.json({ result: 'success', updated: hashes.length, empty });
  }

  // ── P10 display fleet (student.p10_display_devices) ─────────────────────
  // Same shape/idiom as get_device_health_list above, separate fleet (the
  // LED count/announcement displays, not the NFC entry terminals). Needs
  // the Part 0 migration's `grant select on student.p10_display_devices to
  // service_role` — degrades to an empty list with an error message rather
  // than failing if that hasn't been run yet.
  if (action === 'get_p10_device_health_list') {
    const rows = await sb('p10_display_devices?select=*&order=created_at.desc');
    const { devices, error } = _decodeDeviceHealthList(rows);
    await _attachLastCommands(devices);
    return NextResponse.json({ result: 'success', devices, error });
  }
  if (action === 'save_device_class_assignment') {
    const { id, device_hash, assigned_class, assigned_section } = payload || {};
    if (!id && !device_hash) return NextResponse.json({ result: 'error', message: 'id or device_hash required.' });
    const filter = device_hash ? `device_hash=eq.${encodeURIComponent(device_hash)}` : `id=eq.${encodeURIComponent(id)}`;
    const r = await sb(`device_health?${filter}`, 'PATCH', {
      assigned_class: assigned_class || null,
      assigned_section: assigned_section || null,
    });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── General device config push (class/section, name, WiFi) ──────────────
  // Broader than save_device_class_assignment above (class/section only,
  // device_health only) — covers either ESP32 fleet and WiFi credentials,
  // applied to one device OR every device in that fleet at once
  // (apply_to_all — e.g. the school WiFi password changed). Every field is
  // optional; only what's provided gets patched, so this never blanks out
  // something the admin didn't touch. Looped one PATCH per device_hash for
  // apply_to_all rather than a single filterless PATCH — slower for a
  // large fleet, but there's no accidental "forgot the WHERE clause"
  // footgun, and this fleet is small (a handful of units).
  //
  // p10_display_devices.paired_device_name is NOT a free-typed name here —
  // it's what the P10 firmware sends as its own identity (currentPairedId()
  // in p10_display/src/main.cpp) and what an announcement's target_devices
  // entries are matched against (see _resolveTargetableDevices in
  // announcements-admin/route.js, which now targets by "<class>-<section>"
  // pulled from students_data). So for target 'p10' it's always DERIVED
  // from assigned_class+assigned_section, ignoring any client-submitted
  // name, to guarantee the two always agree — a device can never be
  // "assigned to Six-A" but self-identify as something else. device_health
  // (NFC terminals, never targeted by announcements) keeps its own
  // independently-settable name as before.
  if (action === 'save_device_config') {
    const { target, device_hash, apply_to_all, assigned_class, assigned_section, name, wifi_ssid, wifi_ssid_pass, assigned_group, assigned_session, assigned_extra_classes, assigned_class_times, p10_hash, device_role } = payload || {};
    const table = target === 'p10' ? 'p10_display_devices' : 'device_health';
    if (!apply_to_all && !device_hash) return NextResponse.json({ result: 'error', message: 'device_hash or apply_to_all required.' });
    if (apply_to_all && (name || assigned_class || assigned_extra_classes || p10_hash)) {
      return NextResponse.json({ result: 'error', message: 'Only WiFi can be applied to every device.' });
    }

    const patch = {};
    if (target === 'p10') {
      // A display gets only a name and WiFi here; which AD device it works with is chosen on that device's card.
      // Its own device_name is rewritten by the firmware on every check-in, so the given name has its own column.
      if (name !== undefined) patch.display_name = String(name || '').trim().slice(0, 40) || null;
    } else {
      if (assigned_class !== undefined) patch.assigned_class = assigned_class || null;
      if (assigned_section !== undefined) patch.assigned_section = assigned_section || null;
      // empty = class punches; the others make it a teacher / staff arrival and leaving device
      if (device_role !== undefined && !apply_to_all) patch.device_role = ['staff_in', 'staff_out', 'staff'].includes(device_role) ? device_role : null;
      // NFC-only: multi-class/group/session assignment (student.device_health
      // only — p10_display_devices has no such columns). See the migration
      // that added these for the full "HOW TO FILL THESE IN" format rules;
      // this route never parses/validates assigned_extra_classes itself,
      // it's opaque free text stored as-is — get_section_attendance_multi
      // (called by the firmware, not this route) is what actually parses it.
      if (name !== undefined) patch.device_name_by_system = name || null;
      if (assigned_group !== undefined) patch.assigned_group = assigned_group || null;
      if (assigned_session !== undefined) patch.assigned_session = assigned_session || null;
      if (assigned_extra_classes !== undefined) patch.assigned_extra_classes = assigned_extra_classes || null;
      if (assigned_class_times !== undefined) {
        const times = cleanClassTimes(assigned_class_times);
        if (times.error) return NextResponse.json({ result: 'error', message: times.error });
        patch.assigned_class_times = times.value || null;
      }
    }
    if (wifi_ssid !== undefined) patch.wifi_ssid = wifi_ssid || null;
    if (wifi_ssid_pass !== undefined) patch.wifi_ssid_pass = wifi_ssid_pass || null;
    if (!Object.keys(patch).length) return NextResponse.json({ result: 'error', message: 'Nothing to update.' });

    // The P10 finds its terminal by name: check the name and the chosen P10 before writing anything.
    let pairing = [];
    if (target !== 'p10' && !apply_to_all && (name !== undefined || p10_hash !== undefined)) {
      const [terminals, displays] = await Promise.all([
        sb('device_health?select=device_hash,device_name,device_name_by_system'),
        sb('p10_display_devices?select=device_hash,paired_device_name'),
      ]);
      if (terminals?.error || displays?.error) return NextResponse.json({ result: 'error', message: terminals?.error || displays.error });
      const plan = planPairing({ terminals, displays, hash: device_hash, name, p10Hash: p10_hash });
      if (plan.error) return NextResponse.json({ result: 'error', message: plan.error });
      pairing = plan.patches;
    }

    if (apply_to_all) {
      const rows = await sb(`${table}?select=device_hash&order=created_at.desc`);
      if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
      const hashes = Array.from(new Set((Array.isArray(rows) ? rows : []).map(r => r.device_hash).filter(Boolean)));
      const results = await Promise.all(hashes.map(h => sb(`${table}?device_hash=eq.${encodeURIComponent(h)}`, 'PATCH', patch)));
      const failed = results.filter(r => r?.error);
      if (failed.length) return NextResponse.json({ result: 'error', message: `${failed.length} of ${hashes.length} device(s) failed to update.` });
      return NextResponse.json({ result: 'success', updated: hashes.length });
    }

    const r = await sb(`${table}?device_hash=eq.${encodeURIComponent(device_hash)}`, 'PATCH', patch);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    for (const p of pairing) {
      const res = await sb(`p10_display_devices?device_hash=eq.${encodeURIComponent(p.hash)}`, 'PATCH', { paired_device_name: p.paired });
      if (res?.error) return NextResponse.json({ result: 'error', message: `Saved, but the P10 pairing failed: ${res.error}` });
    }
    return NextResponse.json({ result: 'success', updated: 1 });
  }

  // ── Server -> device "webhook" equivalent (student.device_commands) ─────
  // These classroom ESP32 units have no public IP/port-forward to receive an
  // inbound push, so this is a pull-based substitute: the device polls this
  // table for a pending row addressed to its own device_name (the raw
  // identity it already sends on every heartbeat/fetch — NOT the admin-
  // editable display name) and acks it done/failed on its own next poll
  // (~20-30s cadence in the firmware, not instant but far faster than
  // waiting on the hourly heartbeat/OTA check). Supported `command` values
  // depend on which firmware is targeted — Class_in_out: reboot / resync /
  // check_update / message (payload = text to flash on screen); p10_display:
  // reboot / refresh (payload unused).
  if (action === 'send_device_command') {
    const { device_hash, command, payload: cmdPayload } = payload || {};
    if (!device_hash || !command) return NextResponse.json({ result: 'error', message: 'device_hash and command are required.' });
    if (!['reboot', 'resync', 'check_update', 'reset_counts', 'message'].includes(command)) return NextResponse.json({ result: 'error', message: 'Unknown command.' });
    // device_name holds the unit's hash: names can repeat or change, the hash cannot.
    const r = await sb('device_commands', 'POST', { device_name: String(device_hash), command, payload: cmdPayload || null });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'get_device_command_log') {
    const { device_name } = payload || {};
    if (!device_name) return NextResponse.json({ result: 'error', message: 'device_name is required.' });
    const rows = await sb(`device_commands?device_name=eq.${encodeURIComponent(device_name)}&order=created_at.desc&limit=20`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', commands: Array.isArray(rows) ? rows : [] });
  }

  // ── Absent fee setting (teacher_staff.system_settings, key attendance_absent_fee) ─
  // A flat per-absent-day amount an Admin sets once here; the class-teacher
  // attendance report (getMyClassAttendanceReport, app/api/exec/route.js)
  // reads the same key to compute each student's fee total — one setting,
  // two readers.
  if (action === 'get_absent_fee_setting') {
    const rows = await sbTeacher('system_settings?key=eq.attendance_absent_fee&select=value');
    const amount = (!rows?.error && rows[0] && rows[0].value && Number(rows[0].value.amount)) || 0;
    return NextResponse.json({ result: 'success', amount });
  }
  if (action === 'save_absent_fee_setting') {
    const amount = Number(payload?.amount) || 0;
    const existing = await sbTeacher('system_settings?key=eq.attendance_absent_fee');
    const r = (!existing?.error && existing.length)
      ? await sbTeacher('system_settings?key=eq.attendance_absent_fee', 'PATCH', { value: { amount } })
      : await sbTeacher('system_settings', 'POST', [{ key: 'attendance_absent_fee', value: { amount } }]);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── School-wide "Today" overview (VP/Cord dashboard) ────────────────────
  // Distinct from get_attendance_report above (one class+section+date at a
  // time) — this covers every class/section for one date in a single pass,
  // plus who's currently out on a mid-day pass and ESP32 fleet health.
  // Reuses the exact present/absent/leave resolution getMyClassAttendance
  // Report (app/api/exec/route.js) and get_attendance_report already use:
  // a manual_attendance_overrides row wins, else presence = has an
  // attendance_records row for the date.
  if (action === 'get_today_attendance_overview') {
    // Only reached if a caller omits `date` — the admin UI always sends one
    // explicitly. The server process runs in UTC, not Bangladesh time, so a
    // plain new Date() default would resolve to yesterday for the first 6
    // hours of every Bangladesh day (UTC+6, no DST — a fixed +6h shift before
    // reading UTC date parts reliably lands on Bangladesh's actual calendar
    // date).
    const date = (payload && payload.date) || new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
    // attendance_records/manual_attendance_overrides here are school-wide,
    // unfiltered by class — plain sb() silently caps at PostgREST's
    // 3000-row max_rows with no guaranteed order, so on a normal school day
    // (~3900 students) whole classes' rows can be missing from the page and
    // show up as entirely absent. Must paginate like the roster already does.
    const [roster, presentRows, overrideRows, nfcDevices, p10Devices] = await Promise.all([
      sbAllRows('students_data?select=student_id,student_name,class,section'),
      sbAllRows(`attendance_records?date=eq.${encodeURIComponent(date)}&select=student_id,pass`),
      sbAllRows(`manual_attendance_overrides?date=eq.${encodeURIComponent(date)}&select=student_id,status`),
      sb('device_health?select=*&order=created_at.desc'),
      sb('p10_display_devices?select=*&order=created_at.desc'),
    ]);
    if (roster?.error) return NextResponse.json({ result: 'error', message: roster.error });
    if (presentRows?.error) return NextResponse.json({ result: 'error', message: presentRows.error });
    if (overrideRows?.error) return NextResponse.json({ result: 'error', message: overrideRows.error });

    const presentByStudent = {};
    (Array.isArray(presentRows) ? presentRows : []).forEach(p => { presentByStudent[p.student_id] = p; });
    const overrideByStudent = {};
    (Array.isArray(overrideRows) ? overrideRows : []).forEach(o => { overrideByStudent[o.student_id] = o.status; });

    const classMap = {};
    const currentlyOut = [];
    (Array.isArray(roster) ? roster : []).forEach(s => {
      const cls = String(s.class || '').trim(), sec = String(s.section || '').trim();
      if (!cls || !sec) return;
      const key = `${cls}||${sec}`;
      if (!classMap[key]) classMap[key] = { class: cls, section: sec, present: 0, absent: 0, leave: 0, total: 0 };
      const bucket = classMap[key];
      bucket.total++;
      const own = presentByStudent[s.student_id];
      const status = overrideByStudent[s.student_id] || (own ? 'present' : 'absent');
      if (status === 'leave') bucket.leave++;
      else if (status === 'present' || status === 'late') bucket.present++;
      else bucket.absent++;

      if (own && own.pass && own.pass.status === 'out') {
        const history = Array.isArray(own.pass.history) ? own.pass.history : [];
        const lastOut = history.length ? history[history.length - 1].out : null;
        currentlyOut.push({ student_id: s.student_id, student_name: s.student_name, class: cls, section: sec, out_since: lastOut });
      }
    });
    currentlyOut.sort((a, b) => String(a.out_since || '').localeCompare(String(b.out_since || '')));

    const classes = Object.values(classMap).sort((a, b) => a.class.localeCompare(b.class) || a.section.localeCompare(b.section));
    const totals = classes.reduce((acc, c) => {
      acc.present += c.present; acc.absent += c.absent; acc.leave += c.leave; acc.total += c.total;
      return acc;
    }, { present: 0, absent: 0, leave: 0, total: 0 });

    return NextResponse.json({
      result: 'success',
      date,
      classes,
      totals,
      currently_out: currentlyOut,
      nfc_devices: _decodeDeviceHealthList(nfcDevices),
      p10_devices: _decodeDeviceHealthList(p10Devices, { error: p10Devices?.error }),
    });
  }

  if (action === 'get_punch_log') {
    const { person_type, from_date, to_date } = payload || {};
    let q = 'attendance_punch_log?select=*&order=punch_time.desc&limit=500';
    if (person_type) q += `&person_type=eq.${encodeURIComponent(person_type)}`;
    if (from_date) q += `&punch_time=gte.${encodeURIComponent(from_date)}`;
    if (to_date) q += `&punch_time=lte.${encodeURIComponent(to_date)}`;
    const rows = await sb(q);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', punches: rows, unmatched_count: rows.filter(r => !r.matched).length });
  }

  // ── Exam & Assessment ─────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════
  // Exams — pattern-based curriculum setup + weighted multi-component
  // results. All tables live in the `exam` Postgres schema (sbExam), not
  // `student` — see the plan for the full rationale. Pipeline order:
  // Term Setup → Class Setup → Subject Setup → Class-Subject Marks Setup →
  // Exam Pattern Setup → Exam Setup → Marks Entry Setup → Marks Entry →
  // Result Process. Grade Setup / Board Exam Records are unrelated trailing
  // tabs, unchanged in behavior — only their table moved schema.
  // ══════════════════════════════════════════════════════════════════════

  function _gradeFor(scales, mark) {
    const m = Number(mark);
    const hit = scales.find(s => m >= Number(s.min_mark) && m <= Number(s.max_mark));
    return hit || null;
  }

  // ── Exam subject lists scoped to real students ───────────────────────
  // A subject list (class_patterns row) with class_name set covers the
  // students matching its scope: class + optional section / group / session
  // (null = any). When several fit a student, the list set up / edited most
  // recently (scope_updated_at) wins; automatic lists have none and rank
  // below every hand-made one, and among them the most specific wins
  // (section 4, session 2, group 1). Rows without class_name are
  // pre-migration / legacy lists that still use Class Setup's saved mapping.
  function _normGroup(g) {
    const v = String(g == null ? '' : g).trim();
    return /^(none|null|-|n\/a)?$/i.test(v) ? '' : v;
  }
  function _scopeLabel(p) {
    if (!p.class_name) return p.name;
    return p.class_name + (p.section ? `-${p.section}` : '') + (p.student_group ? ` · ${p.student_group}` : '') + (p.session ? ` · ${p.session}` : '');
  }
  function _scopeScore(p, st) {
    if (!p.class_name || p.class_name !== st.class) return -1;
    let score = 0;
    if (p.section) { if (p.section !== st.section) return -1; score += 4; }
    if (p.session) { if (p.session !== st.session) return -1; score += 2; }
    if (p.student_group) { if (p.student_group !== st.group) return -1; score += 1; }
    return score;
  }
  function _sessionMatches(session, year) {
    return !year || String(session || '').includes(String(year).trim());
  }
  async function _examYear(examOrId) {
    const exam = typeof examOrId === 'object' ? examOrId : (await sbExam(`exams?id=eq.${encodeURIComponent(examOrId)}&select=term_id`))?.[0];
    if (!exam || !exam.term_id) return '';
    const t = (await sbExam(`exam_terms?id=eq.${encodeURIComponent(exam.term_id)}&select=academic_year`))?.[0];
    return t && t.academic_year ? String(t.academic_year).trim() : '';
  }
  // Per-request caches: the roster and the list of subject lists are read
  // once however many helpers below need them.
  let _rosterMemo = null, _patternsMemo = null;
  async function _roster() {
    if (!_rosterMemo) {
      const rows = await sbAllRows('students_data?select=student_id,student_name,roll,class,section,group,session');
      if (rows?.error) return { error: rows.error };
      _rosterMemo = rows.filter(r => String(r.class || '').trim()).map(r => ({
        ...r, class: String(r.class).trim(), section: String(r.section || '').trim(),
        group: _normGroup(r.group), session: String(r.session || '').trim(),
      }));
    }
    return _rosterMemo;
  }
  async function _patterns(fresh) {
    if (fresh || !_patternsMemo) {
      const rows = await sbExam('class_patterns?select=*&order=id.asc');
      if (rows?.error || !Array.isArray(rows)) return { error: rows?.error || 'Failed to load classes.' };
      _patternsMemo = rows;
    }
    return _patternsMemo;
  }
  async function _patternById(patternId) {
    const all = await _patterns();
    return Array.isArray(all) ? (all.find(p => String(p.id) === String(patternId)) || null) : null;
  }
  // student_id -> id of the subject list they belong to.
  function _assignStudents(patterns, roster) {
    const scoped = patterns.filter(p => p.class_name);
    const out = new Map();
    roster.forEach(st => {
      let best = null, bestScore = -1;
      scoped.forEach(p => {
        const sc = _scopeScore(p, st);
        if (sc < 0) return;
        const t = p.scope_updated_at ? Date.parse(p.scope_updated_at) : 0;
        const bt = best && best.scope_updated_at ? Date.parse(best.scope_updated_at) : 0;
        if (!best || t > bt || (t === bt && (sc > bestScore || (sc === bestScore && p.id < best.id)))) { best = p; bestScore = sc; }
      });
      if (best && bestScore >= 0) out.set(st.student_id, best.id);
    });
    return out;
  }
  // Students of a scoped list, optionally one section / one academic year.
  // Only the students of this list's own class are read — which list a
  // student belongs to depends on their own class/section/group/session, so
  // the rest of the school can't change the answer.
  // Where a promoted student sat in the year that ended (empty before any promotion).
  const _placementMemo = new Map();
  async function _placements(year) {
    const y = String(year || '').trim();
    if (!/^20\d\d$/.test(y)) return new Map();
    if (!_placementMemo.has(y)) {
      const rows = await sbAllRows(`promotion_changes?from_year=eq.${y}&select=student_id,old_class,old_group,old_section,old_roll,old_session,promotion_batches!inner(undone_at)&promotion_batches.undone_at=is.null&order=batch_id.desc,student_id.asc`);
      // Newest first, so the earliest batch of the year wins.
      _placementMemo.set(y, new Map((Array.isArray(rows) ? rows : []).map(r => [r.student_id, {
        class: String(r.old_class || '').trim(), group: _normGroup(r.old_group), section: String(r.old_section || '').trim(),
        roll: r.old_roll, session: String(r.old_session || '').trim(),
      }])));
    }
    return _placementMemo.get(y);
  }
  // Keeps, from a class list read by today's class, the students who sat in this
  // subject list in the exam's year - adding back those promoted since.
  async function _sheetRoster(roster, examClass, section, examRow) {
    const year = await _examYear(examRow);
    const own = await _rosterForClass(examClass, section, year);
    const past = await _placements(year);
    if (!past.size) {
      const ids = new Set(own.map(r => r.student_id));
      return roster.filter(r => ids.has(r.student_id));
    }
    const shown = new Map(roster.map(r => [r.student_id, r]));
    const moved = own.filter(r => !shown.has(r.student_id)).map(r => r.student_id);
    const photos = new Map();
    for (let i = 0; i < moved.length; i += 100) {
      const rows = await sb(`students_data?student_id=in.(${moved.slice(i, i + 100).map(encodeURIComponent).join(',')})&select=student_id,photo`);
      if (Array.isArray(rows)) rows.forEach(r => photos.set(r.student_id, r.photo));
    }
    return own.map(r => ({ ...r, photo: shown.get(r.student_id)?.photo ?? photos.get(r.student_id) ?? null }));
  }
  const _classRosterMemo = new Map();
  async function _rosterForOneClass(className) {
    if (!_classRosterMemo.has(className)) {
      const rows = await sbAllRows(`students_data?class=eq.${encodeURIComponent(className)}&select=student_id,student_name,roll,class,section,group,session`);
      _classRosterMemo.set(className, (Array.isArray(rows) ? rows : []).map(r => ({
        ...r, class: String(r.class || '').trim(), section: String(r.section || '').trim(),
        group: _normGroup(r.group), session: String(r.session || '').trim(),
      })));
    }
    return _classRosterMemo.get(className);
  }
  async function _rosterForClass(p, sectionFilter, year) {
    const patterns = await _patterns();
    if (patterns.error) return [];
    const past = await _placements(year);
    let roster = past.size ? await _roster() : _rosterMemo || (p.class_name ? await _rosterForOneClass(p.class_name) : await _roster());
    if (roster.error) return [];
    if (past.size) roster = roster.map(st => (past.has(st.student_id) ? { ...st, ...past.get(st.student_id) } : st));
    const assigned = _assignStudents(patterns, roster);
    return _sortByRoll(roster.filter(st => assigned.get(st.student_id) === p.id
      && (!sectionFilter || st.section === String(sectionFilter).trim())
      && _sessionMatches(st.session, year)));
  }
  // Everything Subject Setup and the exam class pickers need. Creates the
  // default list for any class (or class + group, where the class has
  // groups) that has students but no list yet. needs_migration = the scope
  // columns don't exist yet.
  async function _examClassList() {
    let patterns = await _patterns(true);
    if (patterns.error) return { error: patterns.error };
    const migrated = patterns.length === 0 || Object.prototype.hasOwnProperty.call(patterns[0], 'class_name');
    if (!migrated) return { needs_migration: true, patterns: patterns.map(p => ({ ...p, label: p.name, default_label: p.name, students: null, orphan: false, can_delete: true })), scope_options: {} };
    const roster = await _roster();
    if (roster.error) return { error: roster.error };

    const byClass = new Map();
    roster.forEach(st => {
      if (!byClass.has(st.class)) byClass.set(st.class, { sections: new Set(), groups: new Set(), sessions: new Set(), noGroup: false });
      const c = byClass.get(st.class);
      if (st.section) c.sections.add(st.section);
      if (st.group) c.groups.add(st.group); else c.noGroup = true;
      if (st.session) c.sessions.add(st.session);
    });
    const isDefault = p => p.class_name && !p.section && !p.session;
    const wanted = [];
    byClass.forEach((c, cls) => {
      if (!c.groups.size) wanted.push({ class_name: cls, student_group: null });
      else {
        c.groups.forEach(g => wanted.push({ class_name: cls, student_group: g }));
        if (c.noGroup) wanted.push({ class_name: cls, student_group: null });
      }
    });
    const missing = wanted.filter(w => !patterns.some(p => isDefault(p) && p.class_name === w.class_name && (p.student_group || null) === w.student_group));
    if (missing.length) {
      await Promise.all(missing.map(w => sbExam('class_patterns', 'POST', { name: _scopeLabel(w), class_name: w.class_name, student_group: w.student_group })));
      patterns = await _patterns(true);
      if (patterns.error) return { error: patterns.error };
    }
    const [mapRows, compRows, examRows] = await Promise.all([
      sbExam('subject_pattern_map?select=pattern_id'),
      sbExam('subject_components?select=pattern_id'),
      sbExam('exams?select=pattern_id'),
    ]);
    const used = new Set([...(Array.isArray(mapRows) ? mapRows : []), ...(Array.isArray(compRows) ? compRows : [])].map(r => r.pattern_id));
    const inExam = new Set((Array.isArray(examRows) ? examRows : []).map(r => r.pattern_id));
    const counts = new Map();
    _assignStudents(patterns, roster).forEach(pid => counts.set(pid, (counts.get(pid) || 0) + 1));
    const out = [];
    patterns.forEach(p => {
      const students = counts.get(p.id) || 0;
      // Old unscoped lists nobody uses any more are simply not shown.
      if (!p.class_name && !used.has(p.id) && !inExam.has(p.id)) return;
      const defaultLabel = _scopeLabel(p);
      out.push({
        id: p.id, class_name: p.class_name || null, section: p.section || null, student_group: p.student_group || null, session: p.session || null,
        display_name: p.display_name || null, default_label: defaultLabel,
        label: (p.display_name && p.display_name.trim()) || defaultLabel,
        students, orphan: students === 0, in_exam: inExam.has(p.id), is_default: isDefault(p),
        // Narrower lists can go any time (their students fall back to the
        // broader list); a class's default list only once nobody is left in it.
        can_delete: !isDefault(p) || students === 0,
      });
    });
    // Per class: the values its own students have. `_all` holds every value
    // in the database, so a list can be set up ahead of students arriving
    // (e.g. Twelve · Science before this year's Eleven moves up).
    const scope_options = {};
    const sort = a => [...a].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
    const all = { sections: new Set(), groups: new Set(), sessions: new Set() };
    byClass.forEach((c, cls) => {
      scope_options[cls] = { sections: sort(c.sections), groups: sort(c.groups), sessions: sort(c.sessions) };
      c.sections.forEach(v => all.sections.add(v)); c.groups.forEach(v => all.groups.add(v)); c.sessions.forEach(v => all.sessions.add(v));
    });
    scope_options._all = { sections: sort(all.sections), groups: sort(all.groups), sessions: sort(all.sessions) };
    return { patterns: out, scope_options };
  }

  // A list's real class+section(+session) combos: from its students for
  // scoped lists, else Class Setup's saved mapping (legacy lists).
  async function _classPatternRowsForPattern(patternId, year) {
    const p = await _patternById(patternId);
    if (p && p.class_name) {
      const students = await _rosterForClass(p, null, year);
      return [...new Map(students.map(r => [`${r.class}||${r.section}||${r.session}`, { class: r.class, section: r.section, session: r.session }])).values()];
    }
    const rows = await sbExam(`class_pattern_map?pattern_id=eq.${encodeURIComponent(patternId)}&select=class,section,session`);
    return Array.isArray(rows) ? rows : [];
  }

  // Real students belonging to a list — scoped lists straight from the
  // roster; legacy lists grouped by class+section (one fetch per combo) then
  // filtered to the session(s) that combo was mapped under.
  async function _studentsForPattern(patternId, year) {
    const p = await _patternById(patternId);
    if (p && p.class_name) return _rosterForClass(p, null, year);
    const triples = await _classPatternRowsForPattern(patternId);
    if (!triples.length) return [];
    const groups = new Map();
    triples.forEach(t => {
      const key = `${t.class}||${t.section}`;
      if (!groups.has(key)) groups.set(key, { class: t.class, section: t.section, sessions: new Set() });
      groups.get(key).sessions.add(String(t.session || '').trim());
    });
    const list = [...groups.values()];
    const pages = await Promise.all(list.map(g =>
      sbAllRows(`students_data?class=eq.${encodeURIComponent(g.class)}&section=eq.${encodeURIComponent(g.section)}&select=student_id,student_name,roll,class,section,session`)
    ));
    const out = [];
    list.forEach((g, i) => {
      const rows = Array.isArray(pages[i]) ? pages[i] : [];
      rows.forEach(s => { if (g.sessions.has(String(s.session || '').trim())) out.push(s); });
    });
    return _sortByRoll(out);
  }

  async function _subjectsForPattern(patternId) {
    const rows = await sbExam(`subject_pattern_map?pattern_id=eq.${encodeURIComponent(patternId)}&select=subjects(id,name)`);
    if (rows?.error || !Array.isArray(rows)) return [];
    return rows.map(r => r.subjects).filter(Boolean);
  }

  // A new subject_components row at a part's defaults (Exam Parts). Parts
  // saved before migration_exam_part_defaults.sql fall back to 100 / 100 / 33.
  function _partDefaultRow(t, pattern_id, subject_id) {
    const n = (v, d) => (v === null || v === undefined || v === '' || !isFinite(Number(v)) ? d : Number(v));
    const row = {
      pattern_id, subject_id, component_type_id: t.id, sort_order: 0,
      full_marks: n(t.default_full_marks, 100), weight_percent: n(t.default_weight_percent, 100), pass_marks: n(t.default_pass_marks, 33),
    };
    const type = t.default_pass_type || 'number', basis = t.default_pass_basis || 'marks';
    if (type !== 'number' || basis !== 'marks') { row.pass_type = type; row.pass_basis = basis; }
    return row;
  }

  // A part's pass rule as the raw mark the student must reach on that part.
  // pass_type number|percent, pass_basis marks|weight (weighted mark =
  // marks × weight / 100). Rows from before the rule columns = number on marks.
  function _partIsOpen(examRow, componentTypeId) {
    const open = examRow && examRow.open_parts;
    if (open === null || open === undefined) return true;
    return (Array.isArray(open) ? open : []).map(String).includes(String(componentTypeId));
  }
  function _passMarksRaw(c) {
    const full = Number(c.full_marks) || 0, weight = Number(c.weight_percent) || 0, v = Number(c.pass_marks) || 0;
    if (c.pass_type === 'percent') return v / 100 * full; // same threshold on marks or on weight
    if (c.pass_basis === 'weight') return weight ? v * 100 / weight : 0;
    return v;
  }

  // Every subject's parts for one class in a single read (cached per
  // request) — subject by subject was a request each, which is what made
  // Marks Entry slow to fill its dropdowns.
  const _patternCompsMemo = new Map();
  async function _componentsForPattern(patternId) {
    const key = String(patternId);
    if (!_patternCompsMemo.has(key)) {
      const rows = await sbExam(`subject_components?pattern_id=eq.${encodeURIComponent(patternId)}&select=*,exam_component_types(id,name)&order=sort_order.asc`);
      const map = new Map();
      (Array.isArray(rows) ? rows : []).forEach(r => {
        if (r.is_active === false) return; // "not applicable" parts take no part
        const k = String(r.subject_id);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(r);
      });
      _patternCompsMemo.set(key, map);
    }
    return _patternCompsMemo.get(key);
  }
  async function _componentsForSubject(patternId, subjectId) {
    return (await _componentsForPattern(patternId)).get(String(subjectId)) || [];
  }

  // ── Term Setup ────────────────────────────────────────────────────────
  if (action === 'get_exam_terms') {
    const { include_archived } = payload || {};
    const rows = await sbExam(`exam_terms?${include_archived ? '' : 'is_archived=eq.false&'}select=*&order=id.desc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', terms: rows });
  }
  if (action === 'save_exam_term') {
    const { id, name, term_type, academic_year, medium } = payload;
    if (!name || !academic_year) return NextResponse.json({ result: 'error', message: 'Name and academic year required.' });
    const rowData = { name, term_type: term_type || 'Term', academic_year, medium: medium || null };
    const r = id
      ? await sbExam(`exam_terms?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
      : await sbExam('exam_terms', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'archive_exam_term') {
    const { id, archived } = payload;
    const r = await sbExam(`exam_terms?id=eq.${encodeURIComponent(id)}`, 'PATCH', { is_archived: archived !== false });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Class Setup — crosscheck-only class+section+session list from the
  // real roster, each assignable to a Class Pattern via dropdown ─────────
  if (action === 'get_class_pattern_setup') {
    const [studentRows, mapRows, patterns] = await Promise.all([
      sbAllRows('students_data?select=class,section,session'),
      sbExam('class_pattern_map?select=*'),
      sbExam('class_patterns?select=*&order=name.asc'),
    ]);
    if (studentRows?.error) return NextResponse.json({ result: 'error', message: studentRows.error });
    const seen = new Map();
    studentRows.forEach(r => {
      const cls = String(r.class || '').trim(), sec = String(r.section || '').trim();
      if (!cls || !sec) return;
      const session = String(r.session || '').trim();
      const key = `${cls}||${sec}||${session}`;
      if (!seen.has(key)) seen.set(key, { class: cls, section: sec, session, count: 0 });
      seen.get(key).count++;
    });
    const mapByKey = new Map((Array.isArray(mapRows) ? mapRows : []).map(m => [`${m.class}||${m.section}||${m.session}`, m]));
    const rows = [...seen.values()]
      .map(r => ({ ...r, pattern_id: mapByKey.get(`${r.class}||${r.section}||${r.session}`)?.pattern_id || null }))
      .sort((a, b) => a.class.localeCompare(b.class, undefined, { numeric: true }) || a.section.localeCompare(b.section));
    return NextResponse.json({ result: 'success', rows, patterns: Array.isArray(patterns) ? patterns : [] });
  }
  if (action === 'get_class_patterns') {
    const list = await _examClassList();
    if (list.error) return NextResponse.json({ result: 'error', message: list.error });
    return NextResponse.json({ result: 'success', patterns: list.patterns.map(p => ({ ...p, name: p.label })), scope_options: list.scope_options, needs_migration: !!list.needs_migration });
  }
  // Scope values must be ones that exist in the student database; empty =
  // any. copy_from (new lists only) starts it with another list's subjects
  // and marks setup.
  if (action === 'save_class_scope') {
    const { id, copy_from } = payload;
    const clean = v => { const t = String(v == null ? '' : v).trim(); return t || null; };
    const scope = { class_name: clean(payload.class_name), section: clean(payload.section), student_group: clean(payload.student_group), session: clean(payload.session) };
    const display_name = clean(payload.display_name);
    if (!scope.class_name) return NextResponse.json({ result: 'error', message: 'Pick a class.' });
    const list = await _examClassList();
    if (list.error) return NextResponse.json({ result: 'error', message: list.error });
    if (list.needs_migration) return NextResponse.json({ result: 'error', message: 'Run migration_exam_classes_from_students.sql first.' });
    if (!list.scope_options[scope.class_name]) return NextResponse.json({ result: 'error', message: `No students are in class "${scope.class_name}".` });
    // Section / group / session may come from any class, so a list can be
    // prepared before students with that value reach this class.
    const any = list.scope_options._all;
    if (scope.section && !any.sections.includes(scope.section)) return NextResponse.json({ result: 'error', message: `No student has section "${scope.section}".` });
    if (scope.student_group && !any.groups.includes(scope.student_group)) return NextResponse.json({ result: 'error', message: `No student has group "${scope.student_group}".` });
    if (scope.session && !any.sessions.includes(scope.session)) return NextResponse.json({ result: 'error', message: `No student has session "${scope.session}".` });
    const all = await _patterns(true);
    const clash = (Array.isArray(all) ? all : []).find(p => String(p.id) !== String(id || '') && p.class_name === scope.class_name
      && (p.section || null) === scope.section && (p.student_group || null) === scope.student_group && (p.session || null) === scope.session);
    if (clash) return NextResponse.json({ result: 'error', message: `A subject list for "${_scopeLabel(clash)}" already exists.` });
    // Only a new list or a changed scope becomes the "latest"; renaming alone
    // (e.g. Six -> Grade Six) must not change which list students use.
    const before = id ? (Array.isArray(all) ? all : []).find(p => String(p.id) === String(id)) : null;
    const scopeChanged = !before || ['class_name', 'section', 'student_group', 'session'].some(k => (before[k] || null) !== scope[k]);
    const row = { ...scope, display_name, name: display_name || _scopeLabel(scope), ...(scopeChanged ? { scope_updated_at: new Date().toISOString() } : {}) };
    const r = id
      ? await sbExam(`class_patterns?id=eq.${encodeURIComponent(id)}`, 'PATCH', row)
      : await sbExam('class_patterns', 'POST', row);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    const saved = Array.isArray(r) ? r[0] : r;
    if (!id && copy_from && saved && saved.id) {
      const [maps, comps] = await Promise.all([
        sbExam(`subject_pattern_map?pattern_id=eq.${encodeURIComponent(copy_from)}&select=subject_id`),
        sbExam(`subject_components?pattern_id=eq.${encodeURIComponent(copy_from)}&select=*`),
      ]);
      if (Array.isArray(maps) && maps.length) await sbExam('subject_pattern_map', 'POST', maps.map(m => ({ pattern_id: saved.id, subject_id: m.subject_id })));
      if (Array.isArray(comps) && comps.length) await sbExam('subject_components', 'POST', comps.map(({ id: _i, created_at, pattern_id, ...c }) => ({ ...c, pattern_id: saved.id })));
    }
    return NextResponse.json({ result: 'success', pattern: saved });
  }
  if (action === 'save_class_pattern') {
    const { id, name } = payload;
    if (!name) return NextResponse.json({ result: 'error', message: 'Name required.' });
    const r = id
      ? await sbExam(`class_patterns?id=eq.${encodeURIComponent(id)}`, 'PATCH', { name })
      : await sbExam('class_patterns', 'POST', { name });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', pattern: Array.isArray(r) ? r[0] : r });
  }
  if (action === 'save_class_pattern_map') {
    const { class: cls, section, session, pattern_id } = payload;
    if (!cls || !section) return NextResponse.json({ result: 'error', message: 'Class and section required.' });
    const sess = session || '';
    const existing = await sbExam(`class_pattern_map?class=eq.${encodeURIComponent(cls)}&section=eq.${encodeURIComponent(section)}&session=eq.${encodeURIComponent(sess)}`);
    const rowData = { class: cls, section, session: sess, pattern_id: pattern_id || null };
    const r = (!existing?.error && existing.length)
      ? await sbExam(`class_pattern_map?id=eq.${existing[0].id}`, 'PATCH', rowData)
      : await sbExam('class_pattern_map', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  // Counts what a delete would affect before the frontend commits to it —
  // class_pattern_map rows just get unassigned (pattern_id set null), but
  // subject_pattern_map/subject_components cascade-delete on the FK, and an
  // exam using this pattern would too, which is real result data. Deletion
  // is blocked outright when exams exist rather than silently cascading.
  if (action === 'get_class_pattern_usage') {
    const { id } = payload;
    const [mapRows, subjRows, examRows] = await Promise.all([
      sbExam(`class_pattern_map?pattern_id=eq.${encodeURIComponent(id)}&select=id`),
      sbExam(`subject_pattern_map?pattern_id=eq.${encodeURIComponent(id)}&select=id`),
      sbExam(`exams?pattern_id=eq.${encodeURIComponent(id)}&select=id`),
    ]);
    const examIds = (Array.isArray(examRows) ? examRows : []).map(e => e.id);
    const markRows = examIds.length ? await sbExam(`exam_marks?exam_id=in.(${examIds.join(',')})&select=id&limit=1`) : [];
    return NextResponse.json({
      result: 'success',
      class_sections: Array.isArray(mapRows) ? mapRows.length : 0,
      subjects: Array.isArray(subjRows) ? subjRows.length : 0,
      exams: examIds.length,
      exams_have_marks: Array.isArray(markRows) && markRows.length > 0,
    });
  }
  if (action === 'delete_class_pattern') {
    const { id } = payload;
    const target = await _patternById(id);
    if (target && target.class_name && !target.section && !target.session) {
      const left = await _rosterForClass(target);
      if (left.length) return NextResponse.json({ result: 'error', message: `${left.length} student(s) still use this list — a class's main list can only be deleted once it has none.` });
    }
    // Exams using the list block the delete, unless the caller confirmed
    // deleting them too (with_exams) AND none of them has a single mark.
    const examRows = await sbExam(`exams?pattern_id=eq.${encodeURIComponent(id)}&select=id`);
    if (Array.isArray(examRows) && examRows.length) {
      if (!payload.with_exams) return NextResponse.json({ result: 'error', message: `${examRows.length} exam(s) use this class — delete them too, or reassign them first.` });
      const ids = examRows.map(e => e.id).join(',');
      const marks = await sbExam(`exam_marks?exam_id=in.(${ids})&select=id&limit=1`);
      if (!Array.isArray(marks) || marks.length) return NextResponse.json({ result: 'error', message: 'Marks have been entered in an exam that uses this class — it cannot be deleted.' });
      const sheets = await sbExam(`exam_entry_sheets?exam_id=in.(${ids})`, 'DELETE');
      if (sheets?.error) return NextResponse.json({ result: 'error', message: sheets.error });
      const ex = await sbExam(`exams?id=in.(${ids})`, 'DELETE');
      if (ex?.error) return NextResponse.json({ result: 'error', message: ex.error });
    }
    const r = await sbExam(`class_patterns?id=eq.${encodeURIComponent(id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Subject Setup — global subject catalog + per-pattern checklist ────
  if (action === 'get_subjects') {
    const rows = await sbExam('subjects?select=*&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', subjects: rows });
  }
  if (action === 'save_subject') {
    const { id, name } = payload;
    if (!name) return NextResponse.json({ result: 'error', message: 'Name required.' });
    const r = id
      ? await sbExam(`subjects?id=eq.${encodeURIComponent(id)}`, 'PATCH', { name })
      : await sbExam('subjects', 'POST', { name });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', subject: Array.isArray(r) ? r[0] : r });
  }
  if (action === 'delete_subject') {
    const r = await sbExam(`subjects?id=eq.${encodeURIComponent(payload.id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'get_subject_pattern_map') {
    const [patterns, mapRows] = await Promise.all([
      sbExam('class_patterns?select=*&order=name.asc'),
      sbExam('subject_pattern_map?select=subject_id,pattern_id'),
    ]);
    return NextResponse.json({ result: 'success', patterns: Array.isArray(patterns) ? patterns : [], map: Array.isArray(mapRows) ? mapRows : [] });
  }
  if (action === 'save_subject_pattern_map') {
    const { subject_id, pattern_id, checked } = payload;
    if (!subject_id || !pattern_id) return NextResponse.json({ result: 'error', message: 'Subject and pattern required.' });
    if (checked) {
      const existing = await sbExam(`subject_pattern_map?subject_id=eq.${encodeURIComponent(subject_id)}&pattern_id=eq.${encodeURIComponent(pattern_id)}`);
      if (!existing?.error && !existing.length) {
        const r = await sbExam('subject_pattern_map', 'POST', { subject_id, pattern_id });
        if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
        // A subject newly added to a class starts with every exam part at
        // that part's defaults (Exam Parts), edited later. Parts it already
        // has here (from before it was removed) are kept.
        const [types, have] = await Promise.all([
          sbExam('exam_component_types?select=*'),
          sbExam(`subject_components?pattern_id=eq.${encodeURIComponent(pattern_id)}&subject_id=eq.${encodeURIComponent(subject_id)}&select=component_type_id`),
        ]);
        const got = new Set((Array.isArray(have) ? have : []).map(c => String(c.component_type_id)));
        const add = (Array.isArray(types) ? types : []).filter(t => !got.has(String(t.id))).map(t => _partDefaultRow(t, pattern_id, subject_id));
        if (add.length) {
          const ins = await sbExam('subject_components', 'POST', add);
          // Before migration_exam_pass_rule.sql the rule columns don't exist:
          // store the same threshold as a plain mark instead.
          if (ins?.error && /pass_type|pass_basis/.test(String(ins.error))) {
            await sbExam('subject_components', 'POST', add.map(({ pass_type, pass_basis, ...r }) => ({ ...r, pass_marks: _passMarksRaw({ ...r, pass_type, pass_basis }) })));
          }
        }
      }
    } else {
      // Deliberately does NOT touch subject_components — unchecking hides
      // the subject from this pattern's Marks Setup list, it never deletes
      // the component/weight config already entered for the pair.
      const r = await sbExam(`subject_pattern_map?subject_id=eq.${encodeURIComponent(subject_id)}&pattern_id=eq.${encodeURIComponent(pattern_id)}`, 'DELETE');
      if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    }
    return NextResponse.json({ result: 'success' });
  }

  // Everything the class-by-class Subject Setup view needs in one round trip:
  // each class pattern, the subjects ticked for it, and which parts
  // (CT/CQ/MCQ/Practical…) each of those subjects has there.
  // ── Subject teachers, read from the class routine ──────────────────────
  // The routine sheet writes each class as two rows: teacher short names on
  // the first, subjects on the second, one column per period. Teachers are
  // assigned per CLASS (all sections together), so all four Class Three
  // teachers of a subject may enter its marks for Class Three.
  const _ROUTINE_CLASS_ALIASES = {
    Nursery: ['NURSERY', 'NUR'], KG: ['KG'], One: ['ONE', 'I', '1'], Two: ['TWO', 'II', '2'], Three: ['THREE', 'III', '3'],
    Four: ['FOUR', 'IV', '4'], Five: ['FIVE', 'V', '5'], Six: ['SIX', 'VI', '6'], Seven: ['SEVEN', 'VII', '7'],
    Eight: ['EIGHT', 'VIII', '8'], Nine: ['NINE', 'IX', '9'], Ten: ['TEN', 'X', '10'], Eleven: ['ELEVEN', 'XI', '11'], Twelve: ['TWELVE', 'XII', '12'],
  };
  // Subject codes as the routine writes them → the subject's real name.
  const _ROUTINE_SUBJECT_NAMES = {
    'BANGLA': 'Bangla', 'BANGLA 1ST': 'Bangla 1st Paper', 'BANGLA 2ND': 'Bangla 2nd Paper', 'ENGLISH': 'English',
    'ENGLISH 1ST': 'English 1st Paper', 'ENGLISH 2ND': 'English 2nd Paper', 'MATH': 'Mathematics', 'G.MATH': 'General Mathematics',
    'H.MATH': 'Higher Mathematics', 'H MATH': 'Higher Mathematics', 'SCIENCE': 'Science', 'BGS': 'Bangladesh and Global Studies',
    'RELIGION': 'Religion and Moral Education', 'DT': 'Digital Technology', 'ICT': 'ICT', 'LIB/PS': 'Library / Public Speaking',
    'LIB': 'Library / Public Speaking', 'PS': 'Library / Public Speaking', 'WLE': 'Work and Life Oriented Education', 'WLF': 'Work and Life Oriented Education',
    'P. EDU.': 'Physical Education', 'P.EDU': 'Physical Education', 'PE': 'Physical Education', 'CE': 'CE',
    'P. EDU./CE': 'Physical / Career Education', 'P.EDU/CE': 'Physical / Career Education',
    'P.EDU/CE/BE': 'Physical Education / Career Education / Business Entrepreneurship', 'BE': 'Business Entrepreneurship',
    'F&B': 'Finance and Banking', 'ACCOUNTING': 'Accounting', 'H SCIENCE': 'Home Science', 'PHYSICS': 'Physics',
    'CHEMISTRY': 'Chemistry', 'BIOLOGY': 'Biology', 'DRAWING': 'Drawing', 'ARTS & CRAFTS': 'Arts & Crafts',
    'M&D': 'Music and Dance', 'ICR': 'I Can Read', 'PMHS': 'Physical and Mental Health Studies', 'SES': 'Social and Elementary Science',
    'E.HW': 'English Handwriting', 'B.HW': 'Bangla Handwriting', 'M.HW': 'Math Handwriting', 'ALS': 'Esho Likhte Shikhi',
    'AMAR BOI': 'Amar Boi', 'AEIB': 'Active English Introductory Book', 'AEWB': 'Active English Work Book', 'SBP': 'Sonamonider Bangla Pora (Kha)',
    'BCC(2)': 'Bichitra Charar Chhobi-2', 'B.RHYMES': 'Sonamonider Mojar Chhora (2)', 'E.RHYMES': "Samia's My Book of Rhymes",
    'B.ABC(COUNTING)': 'Bichitra - My Book of ABC Counting', 'B.ABC(RHYMES)': 'Bichitra - My Book of ABC Rhymes',
  };
  function _csvRows(text) {
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (c !== '\r') cell += c;
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  const _rtNorm = s => String(s || '').toUpperCase().replace(/[.\s]/g, '').trim();
  // A Google Sheets link → its CSV export link (keeps the chosen tab).
  function _sheetCsvUrl(url) {
    const m = String(url || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!m) return null;
    const gid = (String(url).match(/[#&?]gid=(\d+)/) || [])[1] || '0';
    return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}`;
  }
  async function _routineUrl() {
    const rows = await sbTeacher('system_settings?key=eq.exam_routine_url&select=value');
    return (Array.isArray(rows) && rows[0] && rows[0].value && rows[0].value.url) || '';
  }
  // Initials of a name, skipping the usual honorifics — "Md. Mamunur Rashid" → MMR.
  function _nameInitials(name) {
    const skip = new Set(['MD', 'MST', 'MRS', 'MR', 'MS', 'MOHAMMAD', 'MOHAMMED', 'MUHAMMAD', 'SYED', 'SK']);
    const parts = String(name || '').toUpperCase().replace(/[^A-Z\s]/g, ' ').split(/\s+/).filter(Boolean);
    const kept = parts.filter(p => !skip.has(p));
    return { full: parts.map(p => p[0]).join(''), kept: (kept.length ? kept : parts).map(p => p[0]).join('') };
  }
  // A row is a class only if its label reads like one (no times, no prose).
  function _looksLikeClassLabel(label) {
    const t = String(label || '').trim();
    return t.length <= 14 && !/s/.test(t) && !/[:]/.test(t) && /[A-Za-z]/.test(t);
  }
  // Exact label first, then a near match, so the routine's IX-BS-EV still
  // finds the roster's IX-BS-E section.
  function _resolveClassLabel(map, label) {
    const k = _rtNorm(label);
    if (map.has(k)) return map.get(k);
    if (!_looksLikeClassLabel(label)) return null;
    let hit = null;
    for (const [key, pid] of map) {
      if (Math.abs(key.length - k.length) > 2) continue;
      if (!key.startsWith(k) && !k.startsWith(key)) continue;
      if (hit && hit !== pid) return null; // ambiguous — leave it for the report
      hit = pid;
    }
    return hit;
  }
  async function _routineSync(rawUrl, apply) {
    const url = _sheetCsvUrl(rawUrl);
    if (!url) return { error: 'That does not look like a Google Sheets link.' };
    let text;
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) return { error: `Could not read the sheet (${res.status}). Make sure it is shared as "anyone with the link can view".` };
      text = await res.text();
    } catch (e) { return { error: `Could not read the sheet: ${e.message}` }; }
    if (/<html/i.test(text.slice(0, 200))) return { error: 'The sheet is not readable — share it as "anyone with the link can view".' };
    const rows = _csvRows(text);

    // class+section → the subject list (pattern) those students use
    const [roster, patterns, subjects, tMap, sMap, staff] = await Promise.all([
      _roster(), _patterns(true), sbExam('subjects?select=id,name'),
      sbExam('routine_teacher_map?select=*'), sbExam('routine_subject_map?select=*'),
      sbTeacher('users_profile?select=teacher_id,full_name,shortname'),
    ]);
    if (roster.error) return { error: roster.error };
    if (!Array.isArray(subjects)) return { error: 'Could not read subjects.' };
    const assigned = _assignStudents(patterns, roster);
    const labelToPattern = new Map();
    roster.forEach(st => {
      const pid = assigned.get(st.student_id);
      if (!pid) return;
      (_ROUTINE_CLASS_ALIASES[st.class] || [st.class.toUpperCase()]).forEach(al => {
        labelToPattern.set(_rtNorm(`${al}-${st.section}`), pid);
        labelToPattern.set(_rtNorm(`${al}${st.section}`), pid);
      });
    });
    const subjByName = new Map(subjects.map(s => [_rtNorm(s.name), s.id]));
    const subjOverride = new Map((Array.isArray(sMap) ? sMap : []).map(m => [_rtNorm(m.code), m.subject_id]));
    const teacherOverride = new Map((Array.isArray(tMap) ? tMap : []).map(m => [_rtNorm(m.short_name), m.teacher_id]));
    const staffRows = Array.isArray(staff) ? staff : [];
    const byShort = new Map();
    staffRows.forEach(t => { if (t.shortname) byShort.set(_rtNorm(t.shortname), t.teacher_id); });
    const byInitials = new Map();
    staffRows.forEach(t => {
      const { full, kept } = _nameInitials(t.full_name);
      [full, kept].forEach(k => { if (!k) return; if (byInitials.has(k) && byInitials.get(k) !== t.teacher_id) byInitials.set(k, null); else if (!byInitials.has(k)) byInitials.set(k, t.teacher_id); });
    });
    const resolveTeacher = short => {
      const k = _rtNorm(short);
      if (teacherOverride.has(k)) return teacherOverride.get(k) || null;
      if (byShort.has(k)) return byShort.get(k);
      return byInitials.get(k) || null;
    };
    const resolveSubject = code => {
      const k = _rtNorm(code);
      if (subjOverride.has(k)) return subjOverride.get(k) || null;
      if (subjByName.has(k)) return subjByName.get(k);
      const name = _ROUTINE_SUBJECT_NAMES[String(code).toUpperCase().trim()] || _ROUTINE_SUBJECT_NAMES[k];
      return name ? (subjByName.get(_rtNorm(name)) || null) : null;
    };

    const want = new Map();   // "pattern|subject|teacher"
    const unknownTeachers = new Map(), unknownSubjects = new Map(), unknownClasses = new Map();
    let cells = 0;
    for (let i = 0; i < rows.length; i++) {
      const label = String((rows[i] || [])[1] || '').trim();
      if (!label) continue;
      const pid = _resolveClassLabel(labelToPattern, label);
      const teacherRow = rows[i] || [], subjectRow = rows[i + 1] || [];
      let used = false;
      for (let c = 2; c < Math.max(teacherRow.length, subjectRow.length); c++) {
        const tShort = String(teacherRow[c] || '').trim(), sCode = String(subjectRow[c] || '').trim();
        if (!tShort || !sCode) continue;
        used = true; cells++;
        if (!pid) { if (_looksLikeClassLabel(label)) unknownClasses.set(label, (unknownClasses.get(label) || 0) + 1); continue; }
        const sid = resolveSubject(sCode);
        if (!sid) { unknownSubjects.set(sCode, (unknownSubjects.get(sCode) || 0) + 1); continue; }
        // One period can be shared: "MBU/MMG" or "MRM/AMS/DB" are all teachers of it.
        String(tShort).split(/[/,&+]/).map(x => x.trim()).filter(Boolean).forEach(one => {
          const tid = resolveTeacher(one);
          if (!tid) { unknownTeachers.set(one, (unknownTeachers.get(one) || 0) + 1); return; }
          want.set(`${pid}|${sid}|${tid}`, { pattern_id: pid, subject_id: sid, teacher_id: tid });
        });
      }
      if (used) i++; // the subject row belongs to this class too
    }
    const report = {
      periods: cells, pairs: want.size,
      unknown_teachers: [...unknownTeachers.entries()].map(([short, count]) => ({ short, count })).sort((a, b) => b.count - a.count),
      unknown_subjects: [...unknownSubjects.entries()].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count),
      unknown_classes: [...unknownClasses.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
    };
    if (!apply) return report;
    const del = await sbExam(`subject_teachers?source=eq.routine`, 'DELETE');
    if (del?.error) return { error: /subject_teachers/.test(String(del.error)) ? 'Run migration_exam_subject_teachers.sql in Supabase first.' : del.error };
    const list = [...want.values()];
    for (let i = 0; i < list.length; i += 200) {
      const r = await sbExam('subject_teachers', 'POST', list.slice(i, i + 200).map(x => ({ ...x, source: 'routine' })));
      if (r?.error) return { error: r.error };
    }
    return { ...report, applied: list.length };
  }

  if (action === 'get_subject_teachers') {
    const [rows, staff, tMap, sMap, url] = await Promise.all([
      sbExam('subject_teachers?select=*'),
      sbTeacher('users_profile?select=teacher_id,full_name,shortname,designation,department,school_college&order=full_name.asc'),
      sbExam('routine_teacher_map?select=*'), sbExam('routine_subject_map?select=*'), _routineUrl(),
    ]);
    if (rows?.error) return NextResponse.json({ result: 'error', message: /subject_teachers/.test(String(rows.error)) ? 'Run migration_exam_subject_teachers.sql in Supabase first.' : rows.error, needs_migration: true });
    return NextResponse.json({ result: 'success', rows, teachers: Array.isArray(staff) ? staff : [], teacher_map: Array.isArray(tMap) ? tMap : [], subject_map: Array.isArray(sMap) ? sMap : [], routine_url: url });
  }
  if (action === 'sync_routine_teachers') {
    const url = String(payload.url || '').trim() || await _routineUrl();
    if (!url) return NextResponse.json({ result: 'error', message: 'Paste the routine sheet link first.' });
    const out = await _routineSync(url, !!payload.apply);
    if (out.error) return NextResponse.json({ result: 'error', message: out.error });
    if (payload.url) {
      const existing = await sbTeacher('system_settings?key=eq.exam_routine_url&select=key');
      if (Array.isArray(existing) && existing.length) await sbTeacher('system_settings?key=eq.exam_routine_url', 'PATCH', { value: { url } });
      else await sbTeacher('system_settings', 'POST', { key: 'exam_routine_url', value: { url } });
    }
    return NextResponse.json({ result: 'success', ...out });
  }
  if (action === 'save_routine_teacher_map') {
    const short_name = String(payload.short_name || '').trim();
    if (!short_name) return NextResponse.json({ result: 'error', message: 'Short name required.' });
    const row = { short_name, teacher_id: String(payload.teacher_id || '').trim() || null, updated_at: new Date().toISOString() };
    const existing = await sbExam(`routine_teacher_map?short_name=eq.${encodeURIComponent(short_name)}&select=short_name`);
    const r = Array.isArray(existing) && existing.length
      ? await sbExam(`routine_teacher_map?short_name=eq.${encodeURIComponent(short_name)}`, 'PATCH', row)
      : await sbExam('routine_teacher_map', 'POST', row);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'save_routine_subject_map') {
    const code = String(payload.code || '').trim();
    if (!code) return NextResponse.json({ result: 'error', message: 'Subject code required.' });
    const row = { code, subject_id: payload.subject_id || null, updated_at: new Date().toISOString() };
    const existing = await sbExam(`routine_subject_map?code=eq.${encodeURIComponent(code)}&select=code`);
    const r = Array.isArray(existing) && existing.length
      ? await sbExam(`routine_subject_map?code=eq.${encodeURIComponent(code)}`, 'PATCH', row)
      : await sbExam('routine_subject_map', 'POST', row);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'save_subject_teacher') {
    const { pattern_id, subject_id, teacher_id, add } = payload;
    if (!pattern_id || !subject_id || !teacher_id) return NextResponse.json({ result: 'error', message: 'Class, subject and teacher required.' });
    const q = `pattern_id=eq.${encodeURIComponent(pattern_id)}&subject_id=eq.${encodeURIComponent(subject_id)}&teacher_id=eq.${encodeURIComponent(teacher_id)}`;
    if (!add) {
      const r = await sbExam(`subject_teachers?${q}`, 'DELETE');
      if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
      return NextResponse.json({ result: 'success' });
    }
    const existing = await sbExam(`subject_teachers?${q}&select=id`);
    if (Array.isArray(existing) && existing.length) return NextResponse.json({ result: 'success' });
    const r = await sbExam('subject_teachers', 'POST', { pattern_id, subject_id, teacher_id, source: 'manual' });
    if (r?.error) return NextResponse.json({ result: 'error', message: /subject_teachers/.test(String(r.error)) ? 'Run migration_exam_subject_teachers.sql in Supabase first.' : r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Timetable (uploaded Routine Plotter CSV) ────────────────────────────
  // Parsing/building logic lives in lib/timetable-parser.js, shared between
  // the upload action below and every render action — never re-derived here.
  // "The active timetable" is simply the most recently uploaded one; every
  // upload is kept (additive-only, same convention as everything else in
  // this codebase), never overwritten/deleted.
  async function _isTimetableAdmin(userId) {
    const roles = await _getUserRoles(userId);
    return roles.includes('Admin') || roles.includes('Executive');
  }
  async function _latestTimetableUpload() {
    const rows = await sbExam('timetable_uploads?select=*&order=created_at.desc&limit=1');
    if (rows?.error) return { error: /timetable_uploads/.test(String(rows.error)) ? 'Run migration_timetable.sql in Supabase first.' : rows.error };
    return (Array.isArray(rows) && rows[0]) || null;
  }
  async function _timetableParsedFor(upload) {
    const rows = await sbExamAllRows(`timetable_cells?upload_id=eq.${encodeURIComponent(upload.id)}&select=class_name,day,period,subject,teacher_raw,teachers`);
    if (rows?.error) return { error: rows.error };
    const cells = (Array.isArray(rows) ? rows : []).map(r => ({
      class: r.class_name, day: r.day, period: r.period, subject: r.subject,
      teacherRaw: r.teacher_raw, teachers: Array.isArray(r.teachers) ? r.teachers : [],
    }));
    return {
      classes: Array.isArray(upload.classes) ? upload.classes : [],
      teachers: Array.isArray(upload.teachers) ? upload.teachers : [],
      workingDays: Array.isArray(upload.working_days) ? upload.working_days : [],
      cells,
    };
  }

  if (action === 'upload_timetable') {
    if (!(await _isTimetableAdmin(user_id))) return NextResponse.json({ result: 'error', message: 'Only an Admin or Executive can upload a timetable.' });
    const csvText = String(payload.csv_text || '');
    if (!csvText.trim()) return NextResponse.json({ result: 'error', message: 'No file content received.' });
    const parsed = parseTimetableCsv(csvText);
    if (!parsed.cells.length) return NextResponse.json({ result: 'error', message: 'Could not find any class rows in this file — check it matches the Routine Plotter export format (a header row, then two rows per class: teacher short names, then subjects).' });
    const uploadRes = await sbExam('timetable_uploads', 'POST', {
      file_name: String(payload.file_name || '').trim() || null,
      working_days: parsed.workingDays, classes: parsed.classes, teachers: parsed.teachers,
      uploaded_by: user_id,
    });
    if (uploadRes?.error) return NextResponse.json({ result: 'error', message: /timetable_uploads/.test(String(uploadRes.error)) ? 'Run migration_timetable.sql in Supabase first.' : uploadRes.error });
    const upload = Array.isArray(uploadRes) ? uploadRes[0] : uploadRes;
    const rows = parsed.cells.map(c => ({
      upload_id: upload.id, class_name: c.class, day: c.day, period: c.period,
      subject: c.subject, teacher_raw: c.teacherRaw, teachers: c.teachers,
    }));
    for (let i = 0; i < rows.length; i += 500) {
      const r = await sbExam('timetable_cells', 'POST', rows.slice(i, i + 500));
      if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    }
    return NextResponse.json({ result: 'success', upload_id: upload.id, classes: parsed.classes, teachers: parsed.teachers, workingDays: parsed.workingDays, cellCount: rows.length });
  }

  if (action === 'get_timetable_meta') {
    const upload = await _latestTimetableUpload();
    if (upload?.error) return NextResponse.json({ result: 'error', message: upload.error });
    if (!upload) return NextResponse.json({ result: 'success', upload: null });
    return NextResponse.json({
      result: 'success',
      upload: { id: upload.id, file_name: upload.file_name, created_at: upload.created_at, classes: upload.classes || [], teachers: upload.teachers || [], workingDays: upload.working_days || [] },
      can_upload: await _isTimetableAdmin(user_id),
    });
  }

  if (action === 'get_class_routine') {
    const className = String(payload.class_name || '').trim();
    if (!className) return NextResponse.json({ result: 'error', message: 'Pick a class first.' });
    const upload = await _latestTimetableUpload();
    if (upload?.error) return NextResponse.json({ result: 'error', message: upload.error });
    if (!upload) return NextResponse.json({ result: 'error', message: 'No timetable has been uploaded yet.' });
    const parsed = await _timetableParsedFor(upload);
    if (parsed.error) return NextResponse.json({ result: 'error', message: parsed.error });
    const routine = buildClassRoutine(parsed, className);
    return NextResponse.json({ result: 'success', upload_id: upload.id, class_name: className, ...routine });
  }

  if (action === 'get_personal_routine') {
    const upload = await _latestTimetableUpload();
    if (upload?.error) return NextResponse.json({ result: 'error', message: upload.error });
    if (!upload) return NextResponse.json({ result: 'error', message: 'No timetable has been uploaded yet.' });
    let teacherShort = String(payload.teacher_short || '').trim();
    if (!teacherShort) {
      const rows = await sbTeacher(`users_profile?teacher_id=eq.${encodeURIComponent(user_id)}&select=shortname`);
      teacherShort = (Array.isArray(rows) && rows[0] && rows[0].shortname) || '';
    }
    if (!teacherShort) return NextResponse.json({ result: 'error', message: 'No short name is set for your profile yet — ask an Admin to set it in Staff Setup, or pick a short name from the list.' });
    const parsed = await _timetableParsedFor(upload);
    if (parsed.error) return NextResponse.json({ result: 'error', message: parsed.error });
    const grid = buildPersonalRoutine(parsed, teacherShort);
    const inline = buildPersonalRoutineInline(parsed, teacherShort);
    return NextResponse.json({ result: 'success', upload_id: upload.id, teacher_short: teacherShort, grid, inline });
  }

  if (action === 'get_personal_routine_matrix') {
    if (!(await _isTimetableAdmin(user_id))) return NextResponse.json({ result: 'error', message: 'Only an Admin or Executive can view the full In-Line Personal Routine.' });
    const upload = await _latestTimetableUpload();
    if (upload?.error) return NextResponse.json({ result: 'error', message: upload.error });
    if (!upload) return NextResponse.json({ result: 'error', message: 'No timetable has been uploaded yet.' });
    const parsed = await _timetableParsedFor(upload);
    if (parsed.error) return NextResponse.json({ result: 'error', message: parsed.error });
    const matrix = buildAllInlineRoutines(parsed);
    return NextResponse.json({ result: 'success', upload_id: upload.id, workingDays: parsed.workingDays, ...matrix });
  }

  // ── Subject reference sheet (codes ↔ real names, per class) ────────────
  // Columns Q:AE of the school's reference tab: Q is the code the routine
  // uses, R…AE are the subject's real names per class / medium. Reading it
  // fills routine_subject_map (code → subject), which is what lets the
  // routine be understood, and keeps every class-wise name for printing.
  const _REF_FIRST_COL = 16, _REF_LAST_COL = 30; // Q … AE
  // Close-enough name matching, so 'Bangla 1st' still finds 'Bangla 1st Paper'
  // and a spelling slip like 'Enterpreneurship' still lands.
  function _nameSim(a, b) {
    const x = _rtNorm(a), y = _rtNorm(b);
    if (!x || !y) return 0;
    if (x === y) return 1;
    if (x.startsWith(y) || y.startsWith(x)) return 0.95;
    const m = x.length, n = y.length;
    const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    return 1 - d[m][n] / Math.max(m, n);
  }
  async function _subjectRefUrl() {
    const rows = await sbTeacher('system_settings?key=eq.exam_subject_ref_url&select=value');
    return (Array.isArray(rows) && rows[0] && rows[0].value && rows[0].value.url) || '';
  }
  async function _subjectRefSync(rawUrl, apply) {
    const url = _sheetCsvUrl(rawUrl);
    if (!url) return { error: 'That does not look like a Google Sheets link.' };
    let text;
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) return { error: `Could not read the sheet (${res.status}). Share it as "anyone with the link can view".` };
      text = await res.text();
    } catch (e) { return { error: `Could not read the sheet: ${e.message}` }; }
    if (/<html/i.test(text.slice(0, 200))) return { error: 'The sheet is not readable — share it as "anyone with the link can view".' };
    const rows = _csvRows(text);
    const header = rows[0] || [];
    const scopes = [];
    for (let c = _REF_FIRST_COL + 1; c <= _REF_LAST_COL; c++) scopes.push({ col: c, label: String(header[c] || `Column ${c + 1}`).trim() });
    const subjects = await sbExam('subjects?select=id,name');
    if (!Array.isArray(subjects)) return { error: 'Could not read subjects.' };
    // Two subjects can share a name (an old duplicate like MATH vs
    // Mathematics) — the one actually used in a class setup wins.
    const mapRows = await sbExam('subject_pattern_map?select=subject_id');
    const inUse = new Set((Array.isArray(mapRows) ? mapRows : []).map(m => String(m.subject_id)));
    const nameIndex = new Map();
    subjects.forEach(su => { const k = _rtNorm(su.name); if (!nameIndex.has(k)) nameIndex.set(k, []); nameIndex.get(k).push(su.id); });
    const byName = { get: k => { const ids = nameIndex.get(k); return ids ? (ids.find(id => inUse.has(String(id))) ?? ids[0]) : undefined; } };
    // A code may be listed on more than one row, each row filling different
    // class columns — the rows are merged, the first name for a column wins.
    const byCode = new Map();
    let duplicates = 0;
    for (let i = 1; i < rows.length; i++) {
      const code = String((rows[i] || [])[_REF_FIRST_COL] || '').trim();
      if (!code) continue;
      const names = scopes.map(sc => ({ scope: sc.label, name: String((rows[i] || [])[sc.col] || '').trim() })).filter(x => x.name);
      if (!names.length) continue;
      const key = _rtNorm(code);
      if (!byCode.has(key)) byCode.set(key, { code, names: new Map() });
      else duplicates++;
      const entry = byCode.get(key);
      names.forEach(n => { if (!entry.names.has(n.scope)) entry.names.set(n.scope, n.name); });
    }
    const entries = [], codes = [];
    byCode.forEach(entry => {
      const names = [...entry.names.entries()].map(([scope, name]) => ({ scope, name }));
      // The code belongs to whichever subject one of its names matches: the
      // built-in code list first (the sheet itself has a couple of slips),
      // then the code as a name, then the class-wise names, then a close match.
      const built = _ROUTINE_SUBJECT_NAMES[String(entry.code).toUpperCase().trim()];
      let sid = (built ? byName.get(_rtNorm(built)) : null) || byName.get(_rtNorm(entry.code)) || null;
      if (!sid) for (const n of names) { const hit = byName.get(_rtNorm(n.name)); if (hit) { sid = hit; break; } }
      if (!sid) {
        const candidates = [entry.code, ...names.map(n => n.name)];
        let best = null, bestScore = 0.86;
        subjects.forEach(su => candidates.forEach(c => { const sc = _nameSim(c, su.name) + (inUse.has(String(su.id)) ? 0.02 : 0); if (sc > bestScore) { bestScore = sc; best = su.id; } }));
        sid = best;
      }
      codes.push({ code: entry.code, subject_id: sid, names: names.map(n => n.name) });
      names.forEach(n => entries.push({ code: entry.code, scope: n.scope, name: n.name, subject_id: sid }));
    });
    const matched = codes.filter(c => c.subject_id), unmatched = codes.filter(c => !c.subject_id);
    const report = { codes: codes.length, names: entries.length, matched: matched.length, duplicates, unmatched: unmatched.map(c => ({ code: c.code, names: c.names.slice(0, 3) })), scopes: scopes.map(s => s.label).filter(Boolean) };
    if (!apply) return report;
    const wipe = await sbExam('subject_name_ref?id=gt.0', 'DELETE');
    if (wipe?.error) return { error: /subject_name_ref/.test(String(wipe.error)) ? 'Run migration_exam_subject_reference.sql in Supabase first.' : wipe.error };
    for (let i = 0; i < entries.length; i += 200) {
      const r = await sbExam('subject_name_ref', 'POST', entries.slice(i, i + 200));
      if (r?.error) return { error: r.error };
    }
    // Codes the routine can now recognise, without losing hand-made links.
    const existing = await sbExam('routine_subject_map?select=code,subject_id');
    const have = new Set((Array.isArray(existing) ? existing : []).map(m => _rtNorm(m.code)));
    const add = matched.filter(c => !have.has(_rtNorm(c.code))).map(c => ({ code: c.code, subject_id: c.subject_id, updated_at: new Date().toISOString() }));
    if (add.length) {
      const r = await sbExam('routine_subject_map', 'POST', add);
      if (r?.error) return { error: r.error };
    }
    return { ...report, saved: entries.length, linked: add.length };
  }
  if (action === 'get_subject_reference') {
    const [rows, url, map] = await Promise.all([
      sbExam('subject_name_ref?select=code,scope,name,subject_id&order=code.asc'),
      _subjectRefUrl(), sbExam('routine_subject_map?select=*'),
    ]);
    return NextResponse.json({
      result: 'success', url,
      rows: Array.isArray(rows) ? rows : [], subject_map: Array.isArray(map) ? map : [],
      needs_migration: !Array.isArray(rows),
    });
  }
  if (action === 'sync_subject_reference') {
    const url = String(payload.url || '').trim() || await _subjectRefUrl();
    if (!url) return NextResponse.json({ result: 'error', message: 'Paste the subject reference sheet link first.' });
    const out = await _subjectRefSync(url, !!payload.apply);
    if (out.error) return NextResponse.json({ result: 'error', message: out.error });
    if (payload.url) {
      const existing = await sbTeacher('system_settings?key=eq.exam_subject_ref_url&select=key');
      if (Array.isArray(existing) && existing.length) await sbTeacher('system_settings?key=eq.exam_subject_ref_url', 'PATCH', { value: { url } });
      else await sbTeacher('system_settings', 'POST', { key: 'exam_subject_ref_url', value: { url } });
    }
    return NextResponse.json({ result: 'success', ...out });
  }

  if (action === 'get_subject_class_matrix') {
    const list = await _examClassList();
    if (list.error) return NextResponse.json({ result: 'error', message: list.error });
    const patterns = list.patterns;
    const [subjects, mapRows, comps, types] = await Promise.all([
      sbExam('subjects?select=id,name&order=name.asc'),
      sbExam('subject_pattern_map?select=subject_id,pattern_id'),
      sbExam('subject_components?select=*'),
      sbExam('exam_component_types?select=*&order=id.asc'),
    ]);
    const bad = [subjects, mapRows, comps, types].find(x => x?.error || !Array.isArray(x));
    if (bad) return NextResponse.json({ result: 'error', message: bad?.error || 'Failed to load subject setup.' });
    return NextResponse.json({ result: 'success', patterns, subjects, map: mapRows, components: comps, types, scope_options: list.scope_options, needs_migration: !!list.needs_migration });
  }
  // Tick = the subject has this part in this class (a component row with
  // zero marks until Marks Setup fills them in). Ticking also puts the
  // subject on the class. Unticking removes just that part's row.
  if (action === 'toggle_subject_component') {
    const { pattern_id, subject_id, component_type_id, checked } = payload;
    if (!pattern_id || !subject_id || !component_type_id) return NextResponse.json({ result: 'error', message: 'Class, subject and part required.' });
    const q = `pattern_id=eq.${encodeURIComponent(pattern_id)}&subject_id=eq.${encodeURIComponent(subject_id)}`;
    const existing = await sbExam(`subject_components?${q}&component_type_id=eq.${encodeURIComponent(component_type_id)}&select=id`);
    if (existing?.error) return NextResponse.json({ result: 'error', message: existing.error });
    if (!checked) {
      if (existing.length) {
        const r = await sbExam(`subject_components?${q}&component_type_id=eq.${encodeURIComponent(component_type_id)}`, 'DELETE');
        if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
      }
      return NextResponse.json({ result: 'success', component: null });
    }
    const mapped = await sbExam(`subject_pattern_map?${q}&select=id`);
    if (!mapped?.error && !mapped.length) {
      const m = await sbExam('subject_pattern_map', 'POST', { subject_id, pattern_id });
      if (m?.error) return NextResponse.json({ result: 'error', message: m.error });
    }
    if (existing.length) return NextResponse.json({ result: 'success', component: existing[0] });
    const r = await sbExam('subject_components', 'POST', { pattern_id, subject_id, component_type_id, full_marks: 0, pass_marks: 0, weight_percent: 0, sort_order: 0 });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', component: Array.isArray(r) ? r[0] : r });
  }
  // One part of one subject in one class: marks, weight and pass rule.
  // Upserts by (class, subject, part) and puts the subject on the class.
  if (action === 'save_subject_part') {
    const { pattern_id, subject_id, component_type_id, full_marks, weight_percent, pass_marks, pass_type, pass_basis } = payload;
    if (!pattern_id || !subject_id || !component_type_id) return NextResponse.json({ result: 'error', message: 'Class, subject and part required.' });
    if (pass_type && !['number', 'percent'].includes(pass_type)) return NextResponse.json({ result: 'error', message: 'Pass must be a number or a percentage.' });
    if (pass_basis && !['marks', 'weight'].includes(pass_basis)) return NextResponse.json({ result: 'error', message: 'Pass must be on marks or on weight.' });
    const q = `pattern_id=eq.${encodeURIComponent(pattern_id)}&subject_id=eq.${encodeURIComponent(subject_id)}`;
    const mapped = await sbExam(`subject_pattern_map?${q}&select=id`);
    if (!mapped?.error && !mapped.length) {
      const m = await sbExam('subject_pattern_map', 'POST', { subject_id, pattern_id });
      if (m?.error) return NextResponse.json({ result: 'error', message: m.error });
    }
    const rowData = { pattern_id, subject_id, component_type_id, full_marks: Number(full_marks) || 0, weight_percent: Number(weight_percent) || 0, pass_marks: Number(pass_marks) || 0 };
    const ruleCols = {};
    if (pass_type) ruleCols.pass_type = pass_type;
    if (pass_basis) ruleCols.pass_basis = pass_basis;
    const existing = await sbExam(`subject_components?${q}&component_type_id=eq.${encodeURIComponent(component_type_id)}&select=id`);
    if (existing?.error) return NextResponse.json({ result: 'error', message: existing.error });
    const write = data => existing.length
      ? sbExam(`subject_components?id=eq.${existing[0].id}`, 'PATCH', data)
      : sbExam('subject_components', 'POST', { ...data, sort_order: 0 });
    let r = await write({ ...rowData, ...ruleCols });
    // Before migration_exam_pass_rule.sql is run the two rule columns don't
    // exist. A plain "number on marks" rule is what the old columns already
    // mean, so save without them; anything else needs the migration.
    if (r?.error && /pass_type|pass_basis/.test(String(r.error))) {
      const isDefault = (!pass_type || pass_type === 'number') && (!pass_basis || pass_basis === 'marks');
      if (!isDefault) return NextResponse.json({ result: 'error', message: 'Percentage / on-weight pass needs the database update (migration_exam_pass_rule.sql) to be run first.' });
      r = await write(rowData);
    }
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    const savedPart = Array.isArray(r) ? r[0] : r;
    if (payload.activate && savedPart && savedPart.is_active === false) await sbExam(`subject_components?id=eq.${savedPart.id}`, 'PATCH', { is_active: true });
    return NextResponse.json({ result: 'success', component: savedPart ? { ...savedPart, is_active: payload.activate ? true : savedPart.is_active } : savedPart });
  }

  // ── Class-Subject Marks Setup — the standing per-(pattern,subject)
  // component/weight breakdown, reused across every term until changed ──
  if (action === 'get_exam_component_types') {
    const rows = await sbExam('exam_component_types?select=*&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', types: rows });
  }
  if (action === 'save_exam_component_type') {
    const { name } = payload;
    if (!name) return NextResponse.json({ result: 'error', message: 'Name required.' });
    const existing = await sbExam(`exam_component_types?name=eq.${encodeURIComponent(name)}`);
    if (!existing?.error && existing.length) return NextResponse.json({ result: 'success', type: existing[0] });
    const r = await sbExam('exam_component_types', 'POST', { name });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', type: Array.isArray(r) ? r[0] : r });
  }
  // Add or edit an exam part: its name and the default setup new subjects
  // get for it.
  if (action === 'save_exam_part') {
    const { id } = payload;
    const name = String(payload.name || '').trim();
    if (!name) return NextResponse.json({ result: 'error', message: 'Part name required.' });
    const clash = await sbExam(`exam_component_types?name=ilike.${encodeURIComponent(name)}${id ? `&id=neq.${encodeURIComponent(id)}` : ''}&select=id`);
    if (Array.isArray(clash) && clash.length) return NextResponse.json({ result: 'error', message: `A part named "${name}" already exists.` });
    const num = (v, label) => { const x = Number(v); if (v === '' || v === null || v === undefined || !isFinite(x) || x < 0) throw new Error(`${label} must be a number of 0 or more.`); return x; };
    let defaults;
    try {
      defaults = {
        default_full_marks: num(payload.default_full_marks, 'Marks'),
        default_weight_percent: num(payload.default_weight_percent, 'Weight'),
        default_pass_marks: num(payload.default_pass_marks, 'Pass'),
        default_pass_type: payload.default_pass_type === 'percent' ? 'percent' : 'number',
        default_pass_basis: payload.default_pass_basis === 'weight' ? 'weight' : 'marks',
      };
    } catch (e) { return NextResponse.json({ result: 'error', message: e.message }); }
    if (defaults.default_pass_type === 'percent' && defaults.default_pass_marks > 100) return NextResponse.json({ result: 'error', message: "A percentage pass can't be over 100." });
    const row = { name, ...defaults };
    let r = id ? await sbExam(`exam_component_types?id=eq.${encodeURIComponent(id)}`, 'PATCH', row) : await sbExam('exam_component_types', 'POST', row);
    let warning = '';
    if (r?.error && /default_/.test(String(r.error))) {
      r = id ? await sbExam(`exam_component_types?id=eq.${encodeURIComponent(id)}`, 'PATCH', { name }) : await sbExam('exam_component_types', 'POST', { name });
      warning = 'Name saved. Defaults need migration_exam_part_defaults.sql to be run first.';
    }
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', type: Array.isArray(r) ? r[0] : r, warning });
  }
  // Switch one part of one subject in one class on or off. Off keeps the
  // row (and its numbers) with is_active=false; on restores it, or creates
  // it from the part's defaults if the subject never had it.
  if (action === 'set_subject_part_active') {
    const { pattern_id, subject_id, component_type_id, active } = payload;
    if (!pattern_id || !subject_id || !component_type_id) return NextResponse.json({ result: 'error', message: 'Class, subject and part required.' });
    const q = `pattern_id=eq.${encodeURIComponent(pattern_id)}&subject_id=eq.${encodeURIComponent(subject_id)}&component_type_id=eq.${encodeURIComponent(component_type_id)}`;
    const existing = await sbExam(`subject_components?${q}&select=*`);
    if (existing?.error) return NextResponse.json({ result: 'error', message: existing.error });
    if (existing.length) {
      const r = await sbExam(`subject_components?id=eq.${existing[0].id}`, 'PATCH', { is_active: !!active });
      if (r?.error) return NextResponse.json({ result: 'error', message: /is_active/.test(String(r.error)) ? 'Run migration_exam_part_active.sql in Supabase first.' : r.error });
      return NextResponse.json({ result: 'success', component: Array.isArray(r) ? r[0] : r });
    }
    if (!active) return NextResponse.json({ result: 'success', component: null });
    const t = (await sbExam(`exam_component_types?id=eq.${encodeURIComponent(component_type_id)}&select=*`))?.[0] || { id: component_type_id };
    const mapped = await sbExam(`subject_pattern_map?pattern_id=eq.${encodeURIComponent(pattern_id)}&subject_id=eq.${encodeURIComponent(subject_id)}&select=id`);
    if (Array.isArray(mapped) && !mapped.length) await sbExam('subject_pattern_map', 'POST', { pattern_id, subject_id });
    const row = _partDefaultRow(t, pattern_id, subject_id);
    let r = await sbExam('subject_components', 'POST', row);
    if (r?.error && /pass_type|pass_basis/.test(String(r.error))) {
      const { pass_type, pass_basis, ...plain } = row;
      r = await sbExam('subject_components', 'POST', { ...plain, pass_marks: _passMarksRaw(row) });
    }
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', component: Array.isArray(r) ? r[0] : r });
  }
  // Give one part to every subject in every class: created from the part's
  // defaults where a subject doesn't have it, switched back on where it was
  // set to not applicable. Existing numbers are never overwritten.
  if (action === 'apply_part_to_all') {
    const { component_type_id } = payload;
    if (!component_type_id) return NextResponse.json({ result: 'error', message: 'Part required.' });
    const [t, maps, have] = await Promise.all([
      sbExam(`exam_component_types?id=eq.${encodeURIComponent(component_type_id)}&select=*`),
      sbExam('subject_pattern_map?select=pattern_id,subject_id'),
      sbExam(`subject_components?component_type_id=eq.${encodeURIComponent(component_type_id)}&select=pattern_id,subject_id`),
    ]);
    if (!Array.isArray(t) || !t.length) return NextResponse.json({ result: 'error', message: 'Part not found.' });
    if (!Array.isArray(maps) || !Array.isArray(have)) return NextResponse.json({ result: 'error', message: 'Could not read the subject setup.' });
    const got = new Set(have.map(c => `${c.pattern_id}|${c.subject_id}`));
    const add = [...new Map(maps.map(m => [`${m.pattern_id}|${m.subject_id}`, m])).values()]
      .filter(m => !got.has(`${m.pattern_id}|${m.subject_id}`))
      .map(m => _partDefaultRow(t[0], m.pattern_id, m.subject_id));
    if (add.length) {
      let r = await sbExam('subject_components', 'POST', add);
      if (r?.error && /pass_type|pass_basis/.test(String(r.error))) r = await sbExam('subject_components', 'POST', add.map(({ pass_type, pass_basis, ...x }) => ({ ...x, pass_marks: _passMarksRaw({ ...x, pass_type, pass_basis }) })));
      if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    }
    const re = await sbExam(`subject_components?component_type_id=eq.${encodeURIComponent(component_type_id)}&is_active=eq.false`, 'PATCH', { is_active: true });
    const reactivated = Array.isArray(re) ? re.length : 0; // 0 as well if the is_active column doesn't exist yet
    return NextResponse.json({ result: 'success', added: add.length, reactivated });
  }
  // Set part weights in bulk: scope 'class' = every subject of one class
  // list; scope 'subject' = one subject in every class. weights is
  // { component_type_id: percent }; parts left out are unchanged.
  if (action === 'set_part_weights') {
    const { scope, id, weights } = payload;
    if (!['class', 'subject'].includes(scope) || !id || !weights || typeof weights !== 'object') return NextResponse.json({ result: 'error', message: 'Scope, target and weights required.' });
    const col = scope === 'class' ? 'pattern_id' : 'subject_id';
    // Each entry is either a plain weight (older callers) or an object with
    // any of full_marks / weight_percent / pass_marks / pass_type / pass_basis.
    let changed = 0;
    for (const [tid, raw] of Object.entries(weights)) {
      const vals = raw !== null && typeof raw === 'object' ? raw : { weight_percent: raw };
      const patch = {};
      for (const k of ['full_marks', 'weight_percent', 'pass_marks']) {
        const v = vals[k];
        if (v === '' || v === null || v === undefined) continue;
        const x = Number(v);
        if (!isFinite(x) || x < 0) return NextResponse.json({ result: 'error', message: 'Marks, weight and pass must be numbers of 0 or more.' });
        patch[k] = x;
      }
      if (vals.pass_type === 'number' || vals.pass_type === 'percent') patch.pass_type = vals.pass_type;
      if (vals.pass_basis === 'marks' || vals.pass_basis === 'weight') patch.pass_basis = vals.pass_basis;
      if (patch.pass_type === 'percent' && patch.pass_marks > 100) return NextResponse.json({ result: 'error', message: "A percentage pass can't be over 100." });
      if (!Object.keys(patch).length) continue;
      const r = await sbExam(`subject_components?${col}=eq.${encodeURIComponent(id)}&component_type_id=eq.${encodeURIComponent(tid)}`, 'PATCH', patch);
      if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
      changed += Array.isArray(r) ? r.length : 0;
    }
    return NextResponse.json({ result: 'success', changed });
  }
  // Copy a whole class's subjects (and every part's marks setup) onto other
  // classes. mode 'merge': each copied subject is made to match the source,
  // subjects only the target has are kept. mode 'replace': the target ends
  // up with exactly the source's list.
  if (action === 'copy_class_subjects') {
    const { from_id, to_ids, mode } = payload;
    const targets = (Array.isArray(to_ids) ? to_ids : []).map(Number).filter(t => t && String(t) !== String(from_id));
    if (!from_id || !targets.length) return NextResponse.json({ result: 'error', message: 'Pick the classes to copy to.' });
    const [maps, comps] = await Promise.all([
      sbExam(`subject_pattern_map?pattern_id=eq.${encodeURIComponent(from_id)}&select=subject_id`),
      sbExam(`subject_components?pattern_id=eq.${encodeURIComponent(from_id)}&select=*`),
    ]);
    if (!Array.isArray(maps) || !Array.isArray(comps)) return NextResponse.json({ result: 'error', message: 'Could not read the source class.' });
    if (!maps.length) return NextResponse.json({ result: 'error', message: 'The source class has no subjects to copy.' });
    const subjectIds = [...new Set(maps.map(m => m.subject_id))];
    const errors = [];
    for (const to of targets) {
      const q = `pattern_id=eq.${to}`;
      const dels = mode === 'replace'
        ? [sbExam(`subject_components?${q}`, 'DELETE'), sbExam(`subject_pattern_map?${q}`, 'DELETE')]
        : [sbExam(`subject_components?${q}&subject_id=in.(${subjectIds.join(',')})`, 'DELETE')];
      const delRes = await Promise.all(dels);
      const delErr = delRes.find(r => r?.error);
      if (delErr) { errors.push(delErr.error); continue; }
      const have = mode === 'replace' ? [] : await sbExam(`subject_pattern_map?${q}&select=subject_id`);
      const haveSet = new Set((Array.isArray(have) ? have : []).map(m => String(m.subject_id)));
      const newMaps = subjectIds.filter(s => !haveSet.has(String(s))).map(s => ({ pattern_id: to, subject_id: s }));
      if (newMaps.length) { const r = await sbExam('subject_pattern_map', 'POST', newMaps); if (r?.error) { errors.push(r.error); continue; } }
      const newComps = comps.map(({ id: _i, created_at, pattern_id, ...c }) => ({ ...c, pattern_id: to }));
      if (newComps.length) { const r = await sbExam('subject_components', 'POST', newComps); if (r?.error) errors.push(r.error); }
    }
    if (errors.length) return NextResponse.json({ result: 'error', message: `Copied with ${errors.length} error(s): ${errors[0]}` });
    return NextResponse.json({ result: 'success', subjects: subjectIds.length, classes: targets.length });
  }
  if (action === 'rename_exam_component_type') {
    const { id, name } = payload;
    const clean = String(name || '').trim();
    if (!id || !clean) return NextResponse.json({ result: 'error', message: 'Part name required.' });
    const clash = await sbExam(`exam_component_types?name=ilike.${encodeURIComponent(clean)}&id=neq.${encodeURIComponent(id)}&select=id`);
    if (Array.isArray(clash) && clash.length) return NextResponse.json({ result: 'error', message: `A part named "${clean}" already exists.` });
    const r = await sbExam(`exam_component_types?id=eq.${encodeURIComponent(id)}`, 'PATCH', { name: clean });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  // Refuses while any entered marks use the part; otherwise removes the part
  // from every subject/class first so nothing is left pointing at it.
  if (action === 'delete_exam_component_type') {
    const { id } = payload;
    if (!id) return NextResponse.json({ result: 'error', message: 'Part required.' });
    const marks = await sbExam(`exam_marks?component_type_id=eq.${encodeURIComponent(id)}&select=id&limit=1`);
    if (Array.isArray(marks) && marks.length) return NextResponse.json({ result: 'error', message: 'Marks have already been entered for this part — it cannot be deleted.' });
    const sheets = await sbExam(`exam_entry_sheets?component_type_id=eq.${encodeURIComponent(id)}`, 'DELETE');
    if (sheets?.error) return NextResponse.json({ result: 'error', message: sheets.error });
    const comps = await sbExam(`subject_components?component_type_id=eq.${encodeURIComponent(id)}`, 'DELETE');
    if (comps?.error) return NextResponse.json({ result: 'error', message: comps.error });
    const r = await sbExam(`exam_component_types?id=eq.${encodeURIComponent(id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'get_subject_components_setup') {
    const { pattern_id } = payload;
    if (!pattern_id) return NextResponse.json({ result: 'error', message: 'Pattern required.' });
    const subjects = await _subjectsForPattern(pattern_id);
    const comps = await Promise.all(subjects.map(s => _componentsForSubject(pattern_id, s.id)));
    const out = subjects.map((s, i) => ({ ...s, components: comps[i] }));
    return NextResponse.json({ result: 'success', subjects: out });
  }
  if (action === 'save_subject_component') {
    const { id, pattern_id, subject_id, component_type_id, full_marks, pass_marks, weight_percent, sort_order } = payload;
    if (!pattern_id || !subject_id || !component_type_id) return NextResponse.json({ result: 'error', message: 'Pattern, subject and component type required.' });
    const rowData = { pattern_id, subject_id, component_type_id, full_marks: Number(full_marks) || 0, pass_marks: Number(pass_marks) || 0, weight_percent: Number(weight_percent) || 0, sort_order: Number(sort_order) || 0 };
    const r = id
      ? await sbExam(`subject_components?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
      : await sbExam('subject_components', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'delete_subject_component') {
    const r = await sbExam(`subject_components?id=eq.${encodeURIComponent(payload.id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Exam Pattern Setup — reusable subset-of-components-per-occasion ────
  if (action === 'get_exam_patterns') {
    const rows = await sbExam('exam_patterns?select=*&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', patterns: rows });
  }
  if (action === 'save_exam_pattern') {
    const { id, name, active_component_type_ids, enforce_component_pass_gate } = payload;
    if (!name) return NextResponse.json({ result: 'error', message: 'Name required.' });
    const rowData = { name, active_component_type_ids: Array.isArray(active_component_type_ids) ? active_component_type_ids : [], enforce_component_pass_gate: enforce_component_pass_gate !== false };
    const r = id
      ? await sbExam(`exam_patterns?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
      : await sbExam('exam_patterns', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'duplicate_exam_pattern') {
    const { id } = payload;
    const rows = await sbExam(`exam_patterns?id=eq.${encodeURIComponent(id)}`);
    if (rows?.error || !rows.length) return NextResponse.json({ result: 'error', message: 'Exam pattern not found.' });
    const src = rows[0];
    const r = await sbExam('exam_patterns', 'POST', { name: `Copy of ${src.name}`, active_component_type_ids: src.active_component_type_ids, enforce_component_pass_gate: src.enforce_component_pass_gate });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', pattern: Array.isArray(r) ? r[0] : r });
  }
  if (action === 'delete_exam_pattern') {
    const r = await sbExam(`exam_patterns?id=eq.${encodeURIComponent(payload.id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Exam Setup — one row per (Term × Class Pattern) sitting ───────────
  if (action === 'get_exams') {
    const { include_archived } = payload || {};
    const rows = await sbExam(`exams?${include_archived ? '' : 'is_archived=eq.false&'}select=*,exam_terms(name,term_type,academic_year,is_archived),class_patterns(name),exam_patterns(name)&order=id.desc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', exams: rows });
  }
  // Part 20 (Calendar): exam dates are the one calendar source living in the
  // exam schema, so this read lives here (alongside sbExam()) rather than in
  // exec/route.js — the frontend calls both getCalendarEvents and this action
  // and merges the two lists client-side.
  if (action === 'get_exam_calendar_events') {
    const { from_date, to_date } = payload || {};
    const rows = await sbExam(`exams?exam_date=gte.${from_date}&exam_date=lte.${to_date}&is_archived=eq.false&select=id,name,exam_date,exam_end_date,class_patterns(name),exam_patterns(name)`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    const events = (Array.isArray(rows) ? rows : []).map(e => ({
      id: `exam:${e.id}`,
      title: e.name || e.exam_patterns?.name || 'Exam',
      description: e.class_patterns?.name || null,
      date: e.exam_date, end_date: e.exam_end_date || null,
      type: 'exam', source: 'exam', ref: e.id,
    }));
    return NextResponse.json({ result: 'success', events });
  }
  // One exam per class for a term + exam pattern (e.g. Half Yearly for every
  // class at once). Classes that already have an exam in that term with the
  // same exam pattern are skipped, not duplicated.
  // A term can hold several exams per class, told apart by name (Class
  // Test 1, Half Yearly …). A class that already has an exam with this name
  // in this term is skipped.
  if (action === 'save_exams_bulk') {
    const { term_id, exam_pattern_id } = payload;
    const name = String(payload.name || '').trim() || null;
    const ids = [...new Set((Array.isArray(payload.pattern_ids) ? payload.pattern_ids : []).map(Number).filter(Boolean))];
    if (!term_id || !ids.length) return NextResponse.json({ result: 'error', message: 'Pick a term and at least one class.' });
    const existing = await sbExam(`exams?term_id=eq.${encodeURIComponent(term_id)}&select=*`);
    if (existing?.error) return NextResponse.json({ result: 'error', message: existing.error });
    const have = new Set(existing.filter(e => (e.name || null) === name).map(e => String(e.pattern_id)));
    const rows = ids.filter(pid => !have.has(String(pid))).map(pid => ({ term_id, pattern_id: pid, exam_pattern_id: exam_pattern_id || null, ...(name ? { name } : {}) }));
    if (rows.length) {
      const r = await sbExam('exams', 'POST', rows);
      if (r?.error) return NextResponse.json({ result: 'error', message: _examWriteError(r.error) });
    }
    return NextResponse.json({ result: 'success', created: rows.length, skipped: ids.length - rows.length });
  }
  function _examWriteError(err) {
    const t = String(err || '');
    if (/exams_term_id_pattern_id_key/.test(t) || /column .*name.* does not exist|'name' column/i.test(t)) return 'A class can only have one exam per term until migration_exam_multiple_per_term.sql is run in Supabase.';
    if (/exams_term_class_name_uidx/.test(t)) return 'One of these classes already has an exam with this name in this term — use a different name.';
    return t;
  }
  // Edit an exam group (one exam per class): new term / exam pattern for all
  // of them, classes ticked in are added, classes ticked out are deleted —
  // except ones with marks entered, which are kept and reported.
  if (action === 'update_exam_group') {
    const { term_id, exam_pattern_id } = payload;
    const name = String(payload.name || '').trim() || null;
    const ids = (Array.isArray(payload.ids) ? payload.ids : []).map(Number).filter(Boolean);
    const want = new Set((Array.isArray(payload.pattern_ids) ? payload.pattern_ids : []).map(String));
    if (!ids.length || !term_id || !want.size) return NextResponse.json({ result: 'error', message: 'Pick a term and at least one class.' });
    const group = await sbExam(`exams?id=in.(${ids.join(',')})&select=*`);
    if (!Array.isArray(group) || !group.length) return NextResponse.json({ result: 'error', message: 'Exam not found.' });
    if (group.some(e => e.is_locked)) return NextResponse.json({ result: 'error', message: 'Unlock this exam for all classes before editing it.' });
    const marks = await sbExam(`exam_marks?exam_id=in.(${ids.join(',')})&select=exam_id`);
    const withMarks = new Set((Array.isArray(marks) ? marks : []).map(m => String(m.exam_id)));
    const keep = group.filter(e => want.has(String(e.pattern_id)));
    const drop = group.filter(e => !want.has(String(e.pattern_id)));
    const kept = drop.filter(e => withMarks.has(String(e.id)));
    const dropIds = drop.filter(e => !withMarks.has(String(e.id))).map(e => e.id);
    const have = new Set(group.map(e => String(e.pattern_id)));
    const others = await sbExam(`exams?term_id=eq.${encodeURIComponent(term_id)}&select=*`);
    const clash = new Set((Array.isArray(others) ? others : []).filter(o => !ids.includes(o.id) && (o.name || null) === name).map(o => String(o.pattern_id)));
    const add = [...want].filter(pid => !have.has(pid) && !clash.has(pid)).map(pid => ({ term_id, pattern_id: Number(pid), exam_pattern_id: exam_pattern_id || null, ...(name ? { name } : {}) }));
    const moveIds = [...keep, ...kept].map(e => e.id);
    if (moveIds.length) {
      const r = await sbExam(`exams?id=in.(${moveIds.join(',')})`, 'PATCH', { term_id, exam_pattern_id: exam_pattern_id || null, ...(name || group.some(e => e.name) ? { name } : {}) });
      if (r?.error) return NextResponse.json({ result: 'error', message: _examWriteError(r.error) });
    }
    if (dropIds.length) {
      await sbExam(`exam_entry_sheets?exam_id=in.(${dropIds.join(',')})`, 'DELETE');
      const r = await sbExam(`exams?id=in.(${dropIds.join(',')})`, 'DELETE');
      if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    }
    if (add.length) {
      const r = await sbExam('exams', 'POST', add);
      if (r?.error) return NextResponse.json({ result: 'error', message: _examWriteError(r.error) });
    }
    return NextResponse.json({ result: 'success', added: add.length, removed: dropIds.length, kept_with_marks: kept.length, skipped_existing: [...want].filter(pid => !have.has(pid) && clash.has(pid)).length });
  }
  if (action === 'save_exam') {
    const { id, term_id, pattern_id, exam_pattern_id } = payload;
    if (!term_id || !pattern_id) return NextResponse.json({ result: 'error', message: 'Term and class pattern required.' });
    const rowData = { term_id, pattern_id, exam_pattern_id: exam_pattern_id || null };
    const r = id
      ? await sbExam(`exams?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
      : await sbExam('exams', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  // Which parts of an exam accept marks. null = all open, [] = closed.
  if (action === 'save_exam_open_parts') {
    const ids = (Array.isArray(payload.ids) ? payload.ids : []).map(Number).filter(Boolean);
    if (!ids.length) return NextResponse.json({ result: 'error', message: 'Exam required.' });
    const open_parts = payload.open_parts === null ? null : (Array.isArray(payload.open_parts) ? payload.open_parts.map(Number).filter(Boolean) : []);
    const r = await sbExam(`exams?id=in.(${ids.join(',')})`, 'PATCH', { open_parts });
    if (r?.error) return NextResponse.json({ result: 'error', message: /open_parts/.test(String(r.error)) ? 'Run migration_exam_open_parts.sql in Supabase first.' : r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'lock_exam') {
    const { id, locked } = payload;
    const r = await sbExam(`exams?id=eq.${encodeURIComponent(id)}`, 'PATCH', { is_locked: locked !== false });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'archive_exam') {
    const { id, archived } = payload;
    const r = await sbExam(`exams?id=eq.${encodeURIComponent(id)}`, 'PATCH', { is_archived: archived !== false });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  // Clones exam_pattern_id + every entry-sheet's subject+component+open+
  // assigned "intent" (deduped across sections, since bulk-open applies the
  // same intent to every section anyway) onto the TARGET pattern's own real
  // sections — not a literal row copy, so this still works correctly even
  // when duplicating into a different Class Pattern than the source exam.
  if (action === 'duplicate_exam') {
    const { id, term_id, pattern_id } = payload;
    if (!term_id || !pattern_id) return NextResponse.json({ result: 'error', message: 'Target term and pattern required.' });
    const rows = await sbExam(`exams?id=eq.${encodeURIComponent(id)}`);
    if (rows?.error || !rows.length) return NextResponse.json({ result: 'error', message: 'Source exam not found.' });
    const src = rows[0];
    const created = await sbExam('exams', 'POST', { term_id, pattern_id, exam_pattern_id: src.exam_pattern_id, ...(src.name ? { name: src.name } : {}) });
    if (created?.error) return NextResponse.json({ result: 'error', message: _examWriteError(created.error) });
    const newExam = Array.isArray(created) ? created[0] : created;

    const srcSheets = await sbExam(`exam_entry_sheets?exam_id=eq.${encodeURIComponent(id)}&select=subject_id,component_type_id,is_open,assigned_user_id`);
    const intents = new Map();
    (Array.isArray(srcSheets) ? srcSheets : []).forEach(s => intents.set(`${s.subject_id}||${s.component_type_id}`, s));
    const newSections = [...new Map((await _classPatternRowsForPattern(pattern_id, await _examYear({ term_id }))).map(s => [`${s.class}||${s.section}`, s])).values()];
    const newRows = [];
    intents.forEach(intent => newSections.forEach(sec => newRows.push({
      exam_id: newExam.id, subject_id: intent.subject_id, component_type_id: intent.component_type_id,
      class: sec.class, section: sec.section, is_open: intent.is_open, assigned_user_id: intent.assigned_user_id,
    })));
    if (newRows.length) await Promise.all(newRows.map(r => sbExam('exam_entry_sheets', 'POST', r)));
    return NextResponse.json({ result: 'success', exam: newExam });
  }
  // Deleting an exam is only allowed once it has zero entered marks — real
  // result data shouldn't disappear as a side effect of deleting the exam
  // record, so clearing marks is a separate, explicit step the admin must
  // do first. exam_entry_sheets (just open/closed + assignment config, not
  // academic data) still cascades away with the exam itself.
  if (action === 'get_exam_usage') {
    const { id } = payload;
    const [marksRows, sheetsRows] = await Promise.all([
      sbExam(`exam_marks?exam_id=eq.${encodeURIComponent(id)}&select=id`),
      sbExam(`exam_entry_sheets?exam_id=eq.${encodeURIComponent(id)}&select=id`),
    ]);
    return NextResponse.json({
      result: 'success',
      marks: Array.isArray(marksRows) ? marksRows.length : 0,
      entry_sheets: Array.isArray(sheetsRows) ? sheetsRows.length : 0,
    });
  }
  if (action === 'clear_exam_marks') {
    const { exam_id } = payload;
    const r = await sbExam(`exam_marks?exam_id=eq.${encodeURIComponent(exam_id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'delete_exam') {
    const { id } = payload;
    const marksRows = await sbExam(`exam_marks?exam_id=eq.${encodeURIComponent(id)}&select=id`);
    if (Array.isArray(marksRows) && marksRows.length) {
      return NextResponse.json({ result: 'error', message: `${marksRows.length} mark(s) still entered — clear them first.` });
    }
    const r = await sbExam(`exams?id=eq.${encodeURIComponent(id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Seat Plan (Part 9) ───────────────────────────────────────────────────
  // Rooms are the portal-wide inventory.rooms/buildings registry -- the same
  // one Admission's own Rooms tab now uses (see
  // migration_admission_rooms_use_inventory.sql) and Inventory Admin always
  // has -- a room added from any of the three shows up in all of them.
  // Allocation itself (who sits where for THIS exam) is this module's own:
  // exam.exam_seat_assignments/exam_seat_allocation_runs (see
  // migration_exam_seat_plan.sql).
  async function _getGlobalRoomLayouts() {
    try {
      const res = await fetch(`${SB_URL}/rest/v1/admission_settings?key=eq.seat_plan_room_layouts&select=value`, {
        headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'admission' },
      });
      if (!res.ok) return {};
      const rows = await res.json();
      return (Array.isArray(rows) && rows[0] && rows[0].value && typeof rows[0].value === 'object') ? rows[0].value : {};
    } catch { return {}; }
  }
  async function _saveGlobalRoomLayouts(room_layouts) {
    const hdrs = {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      'Accept-Profile': 'admission',
      'Content-Profile': 'admission',
    };
    const now = new Date().toISOString();
    const check = await fetch(`${SB_URL}/rest/v1/admission_settings?key=eq.seat_plan_room_layouts&select=key`, { headers: hdrs });
    const existing = check.ok ? await check.json() : [];
    const method = (Array.isArray(existing) && existing.length) ? 'PATCH' : 'POST';
    const url = method === 'PATCH'
      ? `${SB_URL}/rest/v1/admission_settings?key=eq.seat_plan_room_layouts`
      : `${SB_URL}/rest/v1/admission_settings`;
    const body = method === 'PATCH'
      ? { value: room_layouts, updated_at: now }
      : { key: 'seat_plan_room_layouts', value: room_layouts, updated_at: now };
    const res = await fetch(url, { method, headers: { ...hdrs, Prefer: 'return=minimal' }, body: JSON.stringify(body) });
    if (!res.ok) return { error: await res.text() };
    return { success: true };
  }
  if (action === 'listExamRooms') {
    const [rooms, buildings, room_layouts] = await Promise.all([
      sbInventory('rooms?select=id,name,capacity,building_id&order=name.asc'),
      sbInventory('buildings?select=id,name'),
      _getGlobalRoomLayouts(),
    ]);
    if (rooms?.error) return NextResponse.json({ result: 'error', message: rooms.error });
    const buildingById = {};
    (Array.isArray(buildings) ? buildings : []).forEach(b => { buildingById[b.id] = b.name; });
    const mapped = (Array.isArray(rooms) ? rooms : []).map(r => ({
      id: r.id, room_name: r.name, capacity: r.capacity, building: r.building_id ? (buildingById[r.building_id] || null) : null,
    }));
    return NextResponse.json({ result: 'success', rooms: mapped, room_layouts });
  }
  if (action === 'saveGlobalRoomLayouts') {
    const layouts = (payload.room_layouts && typeof payload.room_layouts === 'object') ? payload.room_layouts : {};
    const res = await _saveGlobalRoomLayouts(layouts);
    if (res?.error) return NextResponse.json({ result: 'error', message: res.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'saveExamRoom') {
    const { id, room_name, capacity, building } = payload;
    if (!room_name || !capacity) return NextResponse.json({ result: 'error', message: 'Room name and capacity are required.' });
    let building_id = null;
    const buildingName = String(building || '').trim();
    if (buildingName) {
      const existingB = await sbInventory(`buildings?name=eq.${encodeURIComponent(buildingName)}&select=id`);
      if (Array.isArray(existingB) && existingB[0]) building_id = existingB[0].id;
      else {
        const newB = await sbInventory('buildings', 'POST', { name: buildingName });
        if (newB?.error) return NextResponse.json({ result: 'error', message: newB.error });
        building_id = newB?.[0]?.id || null;
      }
    }
    const data = { name: room_name, capacity: parseInt(capacity, 10) || 0, building_id };
    if (id) {
      const res = await sbInventory(`rooms?id=eq.${parseInt(id, 10)}`, 'PATCH', data);
      if (res?.error) return NextResponse.json({ result: 'error', message: res.error });
      return NextResponse.json({ result: 'success', id });
    }
    const res = await sbInventory('rooms', 'POST', data);
    if (res?.error) return NextResponse.json({ result: 'error', message: res.error });
    return NextResponse.json({ result: 'success', id: res?.[0]?.id });
  }
  if (action === 'deleteExamRoom') {
    const roomId = parseInt(payload.id, 10) || 0;
    const res = await sbInventory(`rooms?id=eq.${roomId}`, 'DELETE');
    if (res?.error) return NextResponse.json({ result: 'error', message: res.error });
    return NextResponse.json({ result: 'success' });
  }
  // Every student currently matching this exam's class pattern scope --
  // same resolution _examClassList/get_exams' student counts already use,
  // just for one exam instead of every pattern at once. No roster/
  // registration table exists or is created here; membership is always
  // computed fresh from students_data.
  async function _resolveExamRoster(examId) {
    const examRows = await sbExam(`exams?id=eq.${encodeURIComponent(examId)}&select=id,pattern_id`);
    const exam = Array.isArray(examRows) && examRows[0];
    if (!exam) return { error: 'Exam not found.' };
    const pattern = await _patternById(exam.pattern_id);
    if (!pattern) return { error: "This exam's class list no longer exists." };
    const year = await _examYear(exam);
    const roster = await _rosterForClass(pattern, null, year);
    if (roster && roster.error) return { error: roster.error };
    return { roster };
  }
  if (action === 'runExamSeatAllocation') {
    const examId = parseInt(payload.exam_id, 10);
    if (!examId) return NextResponse.json({ result: 'error', message: 'Pick an exam first.' });
    const criteria = payload.criteria || {};
    const roomIds = Array.isArray(criteria.room_ids) ? criteria.room_ids.map(n => parseInt(n, 10)).filter(Boolean) : [];
    if (!roomIds.length) return NextResponse.json({ result: 'error', message: 'Pick at least one room.' });

    const roomsRes = await sbInventory(`rooms?id=in.(${roomIds.join(',')})&select=id,capacity`);
    if (!Array.isArray(roomsRes) || !roomsRes.length) return NextResponse.json({ result: 'error', message: 'Rooms not found.' });
    const roomsById = {}; roomsRes.forEach(r => { roomsById[r.id] = r; });
    const orderedRooms = roomIds.map(id => roomsById[id]).filter(Boolean);

    const { error: rosterErr, roster } = await _resolveExamRoster(examId);
    if (rosterErr) return NextResponse.json({ result: 'error', message: rosterErr });
    if (!roster || !roster.length) return NextResponse.json({ result: 'error', message: 'No matching students for this exam.' });

    const sortBy = criteria.sort_by || 'roll';
    const dir = criteria.sort_dir === 'desc' ? -1 : 1;
    const cmp = (a, b) => String(a[sortBy] ?? '').localeCompare(String(b[sortBy] ?? ''), undefined, { numeric: true }) * dir;

    let ordered;
    if (criteria.group_by) {
      const groups = {};
      roster.forEach(st => { const k = st[criteria.group_by] || ''; (groups[k] = groups[k] || []).push(st); });
      ordered = Object.keys(groups).sort().flatMap(k => groups[k].sort(cmp));
    } else {
      ordered = roster.slice().sort(cmp);
    }

    const run = await sbExam('exam_seat_allocation_runs', 'POST', {
      exam_id: examId, criteria_json: criteria, room_ids: roomIds, student_count: ordered.length,
    });
    if (run?.error) return NextResponse.json({ result: 'error', message: run.error });
    const runId = run?.[0]?.id;

    let cursor = 0, roomIdx = 0, seatInRoom = 0, overflow = 0;
    const assignments = [];
    while (cursor < ordered.length && roomIdx < orderedRooms.length) {
      const room = orderedRooms[roomIdx];
      const slice = ordered.slice(cursor, cursor + (room.capacity - seatInRoom));
      slice.forEach((st, i) => assignments.push({
        exam_id: examId, student_id: st.student_id, room_id: room.id, seat_no: String(seatInRoom + i + 1),
        allocation_run_id: runId, updated_at: new Date().toISOString(),
      }));
      cursor += slice.length;
      seatInRoom += slice.length;
      if (seatInRoom >= room.capacity) { roomIdx++; seatInRoom = 0; }
    }
    if (cursor < ordered.length) overflow = ordered.length - cursor;

    for (const part of chunk(assignments, 500)) {
      const res = await sbExam('exam_seat_assignments?on_conflict=exam_id,student_id', 'POST', part, { Prefer: 'resolution=merge-duplicates,return=minimal' });
      if (res?.error) return NextResponse.json({ result: 'error', message: res.error });
    }
    return NextResponse.json({ result: 'success', allocation_run_id: runId, allocated: assignments.length, overflow });
  }
  if (action === 'clearExamSeatAllocation') {
    const examId = parseInt(payload.exam_id, 10);
    const runId = parseInt(payload.allocation_run_id, 10);
    if (!examId && !runId) return NextResponse.json({ result: 'error', message: 'Pick an exam first.' });
    const q = runId ? `exam_seat_assignments?allocation_run_id=eq.${runId}` : `exam_seat_assignments?exam_id=eq.${examId}`;
    await sbExam(q, 'DELETE');
    if (runId) await sbExam(`exam_seat_allocation_runs?id=eq.${runId}`, 'PATCH', { cleared_at: new Date().toISOString() });
    else await sbExam(`exam_seat_allocation_runs?exam_id=eq.${examId}&cleared_at=is.null`, 'PATCH', { cleared_at: new Date().toISOString() });
    return NextResponse.json({ result: 'success' });
  }
  // Printing: one room's seated students for this exam (Signature Sheet),
  // or every seated student for the exam (Token/Room list).
  if (action === 'getExamSeatPlanData') {
    const examId = parseInt(payload.exam_id, 10);
    if (!examId) return NextResponse.json({ result: 'error', message: 'Pick an exam first.' });
    let q = `exam_seat_assignments?exam_id=eq.${examId}&select=student_id,room_id,seat_no&order=seat_no.asc`;
    if (payload.room_id) q += `&room_id=eq.${parseInt(payload.room_id, 10) || 0}`;
    const [assignments, room] = await Promise.all([
      sbExam(q),
      payload.room_id ? sbInventory(`rooms?id=eq.${parseInt(payload.room_id, 10) || 0}&select=id,name,capacity`) : Promise.resolve(null),
    ]);
    if (assignments?.error) return NextResponse.json({ result: 'error', message: assignments.error });
    const rows = Array.isArray(assignments) ? assignments : [];
    if (!rows.length) return NextResponse.json({ result: 'success', room: room?.[0] ? { id: room[0].id, room_name: room[0].name, capacity: room[0].capacity } : null, students: [] });
    const roster = await sbAllRows(`students_data?student_id=in.(${rows.map(r => encodeURIComponent(r.student_id)).join(',')})&select=student_id,student_name,roll,class,section`);
    const byId = {}; (Array.isArray(roster) ? roster : []).forEach(s => { byId[s.student_id] = s; });
    const students = rows.map(r => ({ ...byId[r.student_id], student_id: r.student_id, seat_no: r.seat_no, room_id: r.room_id }));
    return NextResponse.json({
      result: 'success',
      room: room?.[0] ? { id: room[0].id, room_name: room[0].name, capacity: room[0].capacity } : null,
      students,
    });
  }

  // ── Marks Entry Setup — which subject+component+section sheets are open
  // for this exam, and who's assigned to each ────────────────────────────
  if (action === 'get_exam_entry_sheets') {
    const { exam_id } = payload;
    const examRows = await sbExam(`exams?id=eq.${encodeURIComponent(exam_id)}&select=*,exam_patterns(active_component_type_ids)`);
    if (examRows?.error || !examRows.length) return NextResponse.json({ result: 'error', message: 'Exam not found.' });
    const examRow = examRows[0];
    const activeTypeIds = new Set((examRow.exam_patterns?.active_component_type_ids || []).map(String));
    const [subjects, sectionRows, existing] = await Promise.all([
      _subjectsForPattern(examRow.pattern_id),
      _classPatternRowsForPattern(examRow.pattern_id, await _examYear(examRow)),
      sbExam(`exam_entry_sheets?exam_id=eq.${encodeURIComponent(exam_id)}&select=*`),
    ]);
    const uniqueSections = [...new Map(sectionRows.map(s => [`${s.class}||${s.section}`, s])).values()];
    const existingMap = new Map((Array.isArray(existing) ? existing : []).map(e => [`${e.subject_id}||${e.component_type_id}||${e.class}||${e.section}`, e]));
    const rows = [];
    for (const sub of subjects) {
      const comps = (await _componentsForSubject(examRow.pattern_id, sub.id)).filter(c => activeTypeIds.has(String(c.component_type_id)));
      for (const c of comps) {
        for (const sec of uniqueSections) {
          const ex = existingMap.get(`${sub.id}||${c.component_type_id}||${sec.class}||${sec.section}`);
          // Open comes from the exam's own open parts (Term / Exam Setup).
          const open = _partIsOpen(examRow, c.component_type_id);
          rows.push({ subject_id: sub.id, subject_name: sub.name, component_type_id: c.component_type_id, component_name: c.exam_component_types?.name || '', class: sec.class, section: sec.section, is_open: open, assigned_user_id: ex ? ex.assigned_user_id : null });
        }
      }
    }
    return NextResponse.json({ result: 'success', rows });
  }
  // What the signed-in user can fill in for one exam: a card per subject +
  // part, each listing its sections with how many students already have
  // marks. Teachers see only the subjects assigned to them (Marks Entry
  // Teachers); anyone with no assignment at all sees every subject.
  // Everything the signed-in user can fill in right now: one group per
  // exam (its class), holding a card per subject and part that is open,
  // each with a chip per section showing how many marks are already in.
  // Teachers see only the subjects assigned to them (Marks Entry Teachers);
  // an account with no assignment anywhere sees every subject.
  if (action === 'get_marks_entry_cards') {
    const [exams, mineRows, patterns] = await Promise.all([
      sbExam('exams?is_archived=eq.false&select=*,exam_patterns(active_component_type_ids),exam_terms(name,academic_year)&order=id.desc'),
      sbExam(`subject_teachers?teacher_id=eq.${encodeURIComponent(user_id)}&select=pattern_id,subject_id`),
      _patterns(),
    ]);
    if (!Array.isArray(exams)) return NextResponse.json({ result: 'error', message: exams?.error || 'Could not read exams.' });
    const mine = Array.isArray(mineRows) ? mineRows : [];
    const filtered = mine.length > 0;
    const allowed = new Map();
    mine.forEach(m => { const k = String(m.pattern_id); if (!allowed.has(k)) allowed.set(k, new Set()); allowed.get(k).add(String(m.subject_id)); });
    const wanted = exams.filter(e => !filtered || allowed.has(String(e.pattern_id)));
    if (!wanted.length) return NextResponse.json({ result: 'success', groups: [], filtered });
    const marksRows = await sbExam(`exam_marks?exam_id=in.(${wanted.map(e => e.id).join(',')})&select=exam_id,subject_id,component_type_id,student_id,marks_obtained`);
    const marksByExam = new Map();
    (Array.isArray(marksRows) ? marksRows : []).forEach(m => {
      if (m.marks_obtained === null || m.marks_obtained === undefined) return;
      if (!marksByExam.has(String(m.exam_id))) marksByExam.set(String(m.exam_id), []);
      marksByExam.get(String(m.exam_id)).push(m);
    });
    const groups = [];
    for (const examRow of wanted) {
      const activeTypeIds = new Set((examRow.exam_patterns?.active_component_type_ids || []).map(String));
      const [subjects, students] = await Promise.all([
        _subjectsForPattern(examRow.pattern_id),
        _studentsForPattern(examRow.pattern_id, await _examYear(examRow)),
      ]);
      if (!students.length) continue;
      const sections = [...new Map(students.map(s => [`${s.class}||${s.section}`, { class: s.class, section: s.section }])).values()]
        .sort((a, b) => String(a.section).localeCompare(String(b.section), undefined, { numeric: true }));
      const sectionOf = new Map(students.map(s => [s.student_id, `${s.class}||${s.section}`]));
      const totals = new Map();
      students.forEach(s => { const k = sectionOf.get(s.student_id); totals.set(k, (totals.get(k) || 0) + 1); });
      const done = new Map();
      (marksByExam.get(String(examRow.id)) || []).forEach(m => {
        const sec = sectionOf.get(m.student_id);
        if (!sec) return;
        const k = `${m.subject_id}||${m.component_type_id}||${sec}`;
        done.set(k, (done.get(k) || 0) + 1);
      });
      const cards = [];
      for (const sub of subjects) {
        if (filtered && !(allowed.get(String(examRow.pattern_id)) || new Set()).has(String(sub.id))) continue;
        const comps = (await _componentsForSubject(examRow.pattern_id, sub.id)).filter(c => activeTypeIds.has(String(c.component_type_id)));
        for (const c of comps) {
          if (!_partIsOpen(examRow, c.component_type_id)) continue;
          cards.push({
            subject_id: sub.id, subject_name: sub.name,
            component_type_id: c.component_type_id, component_name: c.exam_component_types?.name || '',
            full_marks: c.full_marks, pass_marks: _passMarksRaw(c),
            sections: sections.map(sec => {
              const k = `${sec.class}||${sec.section}`;
              return { class: sec.class, section: sec.section, total: totals.get(k) || 0, entered: done.get(`${sub.id}||${c.component_type_id}||${k}`) || 0 };
            }),
          });
        }
      }
      if (!cards.length) continue;
      const cls = (Array.isArray(patterns) ? patterns : []).find(p => String(p.id) === String(examRow.pattern_id));
      groups.push({
        exam_id: examRow.id, locked: !!examRow.is_locked,
        exam_name: examRow.name || examRow.exam_terms?.name || 'Exam',
        term: examRow.exam_terms?.name || '', year: examRow.exam_terms?.academic_year || '',
        class_label: (cls && (cls.display_name || cls.name)) || '',
        cards,
      });
    }
    groups.sort((a, b) => String(a.class_label).localeCompare(String(b.class_label), undefined, { numeric: true }) || String(a.exam_name).localeCompare(String(b.exam_name)));
    return NextResponse.json({ result: 'success', groups, filtered });
  }
  if (action === 'save_exam_entry_sheets_bulk') {
    const { exam_id, subject_id, component_type_id, sections, is_open, assigned_user_id } = payload; // sections: [{class,section}]
    if (!exam_id || !subject_id || !component_type_id || !Array.isArray(sections)) return NextResponse.json({ result: 'error', message: 'exam_id, subject_id, component_type_id, sections required.' });
    const results = await Promise.all(sections.map(async sec => {
      const existing = await sbExam(`exam_entry_sheets?exam_id=eq.${encodeURIComponent(exam_id)}&subject_id=eq.${encodeURIComponent(subject_id)}&component_type_id=eq.${encodeURIComponent(component_type_id)}&class=eq.${encodeURIComponent(sec.class)}&section=eq.${encodeURIComponent(sec.section)}`);
      const rowData = { exam_id, subject_id, component_type_id, class: sec.class, section: sec.section, is_open: !!is_open, assigned_user_id: assigned_user_id || null };
      return (!existing?.error && existing.length)
        ? sbExam(`exam_entry_sheets?id=eq.${existing[0].id}`, 'PATCH', rowData)
        : sbExam('exam_entry_sheets', 'POST', rowData);
    }));
    const errors = results.filter(r => r?.error);
    return NextResponse.json({ result: errors.length ? 'partial' : 'success' });
  }

  // ── Marks Entry page (sidebar) — one sheet per subject + section, every
  // open part a column. Open to any staff account; what a person can see and
  // write is decided here, per sheet: Admin sees and writes everything; a
  // subject teacher (Marks Entry Teachers) their own subjects; a class
  // teacher the whole class when the admin switched that on in the page's
  // settings. Replaces nothing yet: the older per-part actions stay.
  const MARKS_THEMES = ['classic', 'contrast', 'paper', 'mint', 'night', 'large', 'cvd', 'custom'];
  async function _marksSettings() {
    const rows = await sbTeacher('system_settings?key=eq.marks_entry_settings&select=value');
    const v = (!rows?.error && Array.isArray(rows) && rows[0] && rows[0].value) || {};
    return {
      class_teacher_enter: v.class_teacher_enter === true,
      theme: MARKS_THEMES.includes(v.theme) ? v.theme : 'classic',
      custom: v.custom && typeof v.custom === 'object' ? v.custom : null,
    };
  }
  // Who the signed-in user is for marks entry, and which sheets they own.
  async function _marksWho() {
    const norm = v => String(v || '').trim().toLowerCase();
    const roles = await _getUserRoles(user_id);
    const full = _isSuperAdmin(user_id) || roles.includes('Admin') || roles.includes('Student Portal Admin');
    let tab = full;
    if (!tab) {
      const [matrix, grants] = await Promise.all([_getAdminTabVisibility(), _getAdminTabUserGrants()]);
      tab = _isTabAllowed('exams', roles, matrix, user_id, grants);
    }
    const [mineRows, ctRows, settings] = await Promise.all([
      sbExam(`subject_teachers?teacher_id=eq.${encodeURIComponent(user_id)}&select=pattern_id,subject_id`),
      sb(`class_teacher_assignments?user_id=eq.${encodeURIComponent(user_id)}&select=class,section`),
      _marksSettings(),
    ]);
    const mine = Array.isArray(mineRows) ? mineRows : [];
    const ct = settings.class_teacher_enter && Array.isArray(ctRows) ? ctRows : [];
    const allowed = new Map();
    mine.forEach(m => { const k = String(m.pattern_id); if (!allowed.has(k)) allowed.set(k, new Set()); allowed.get(k).add(String(m.subject_id)); });
    const filtered = mine.length > 0 || ct.length > 0;
    return {
      full, tab, settings, roles,
      sees: full || (tab && !filtered) || filtered,
      owns(patternId, subjectId, cls, section) {
        if (full || (tab && !filtered)) return true;
        const subs = allowed.get(String(patternId));
        if (subs && subs.has(String(subjectId))) return true;
        return ct.some(c => norm(c.class) === norm(cls) && norm(c.section) === norm(section));
      },
      ownsPattern(patternId, className) {
        if (full || (tab && !filtered)) return true;
        if (allowed.has(String(patternId))) return true;
        if (!ct.length) return false;
        return !className || ct.some(c => norm(c.class) === norm(className));
      },
    };
  }
  async function _marksPartsFor(examRow, subjectId) {
    const active = new Set((examRow.exam_patterns?.active_component_type_ids || []).map(String));
    const comps = await _componentsForSubject(examRow.pattern_id, subjectId);
    return comps.filter(c => !active.size || active.has(String(c.component_type_id))).map(c => ({
      id: c.component_type_id, name: c.exam_component_types?.name || '',
      full: Number(c.full_marks) || 0, pass: Math.round(_passMarksRaw(c) * 100) / 100,
      open: _partIsOpen(examRow, c.component_type_id),
    }));
  }
  async function _marksSheetRoster(examRow, cls, section) {
    let roster = await sb(`students_data?class=eq.${encodeURIComponent(cls)}${section ? `&section=eq.${encodeURIComponent(section)}` : ''}&select=student_id,student_name,roll,photo&order=roll.asc`);
    if (roster?.error) return roster;
    _sortByRollInPlace(roster);
    const examClass = await _patternById(examRow.pattern_id);
    if (examClass && examClass.class_name) {
      roster = await _sheetRoster(roster, examClass, section, examRow);
    }
    return roster;
  }
  if (action === 'get_marks_entry_settings') {
    return NextResponse.json({ result: 'success', settings: await _marksSettings() });
  }
  if (action === 'save_marks_entry_settings') {
    const who = await _marksWho();
    if (!who.full) return NextResponse.json({ result: 'error', message: 'Only an Admin can change these.' }, { status: 403 });
    const cur = await _marksSettings();
    const hex = v => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : null);
    const next = { ...cur };
    if (payload.class_teacher_enter !== undefined) next.class_teacher_enter = payload.class_teacher_enter === true;
    if (payload.theme !== undefined) next.theme = MARKS_THEMES.includes(payload.theme) ? payload.theme : 'classic';
    if (payload.custom && typeof payload.custom === 'object') {
      const c = {};
      ['head', 'stripe', 'input', 'focus', 'text'].forEach(k => { const h = hex(payload.custom[k]); if (h) c[k] = h; });
      next.custom = c;
    }
    const existing = await sbTeacher('system_settings?key=eq.marks_entry_settings&select=key');
    const r = (Array.isArray(existing) && existing.length)
      ? await sbTeacher('system_settings?key=eq.marks_entry_settings', 'PATCH', { value: next })
      : await sbTeacher('system_settings', 'POST', [{ key: 'marks_entry_settings', value: next }]);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', settings: next });
  }
  // ── Exam admin, in plain words: create an exam in one go, check it is ready,
  // see how far marks entry has got, and nudge the teachers who are behind.
  // The term / exam pattern / exam records still exist underneath; these
  // actions find or create them so a person never has to know the words.
  const _examLevel = name => {
    const t = String(name || '');
    if (/bba|honou?rs|b\.?sc|\bba\b|mba|prof|mang/i.test(t)) return 'Honours';
    if (/^(eleven|twelve|xi|xii)\b/i.test(t)) return 'College';
    return 'School';
  };
  if (action === 'get_exam_wizard_info') {
    const [terms, eps, types, list, exams] = await Promise.all([
      sbExam('exam_terms?is_archived=eq.false&select=*&order=id.desc'),
      sbExam('exam_patterns?select=*&order=name.asc'),
      sbExam('exam_component_types?select=id,name,default_full_marks&order=id.asc'),
      _examClassList(),
      sbExam('exams?is_archived=eq.false&select=term_id,name,exam_pattern_id,pattern_id,open_parts&order=id.desc'),
    ]);
    if (list.error) return NextResponse.json({ result: 'error', message: list.error });
    const classes = (list.patterns || []).filter(p => !p.orphan || p.in_exam).map(p => ({
      id: p.id, label: p.label, students: p.students || 0, level: _examLevel(p.class_name || p.label),
    }));
    // what was set up before, so "like last time" can copy it
    const groups = new Map();
    (Array.isArray(exams) ? exams : []).forEach(e => {
      const k = `${e.term_id}|${e.name || ''}|${e.exam_pattern_id || ''}`;
      if (!groups.has(k)) groups.set(k, { term_id: e.term_id, name: e.name || '', exam_pattern_id: e.exam_pattern_id, pattern_ids: [] });
      groups.get(k).pattern_ids.push(e.pattern_id);
    });
    return NextResponse.json({
      result: 'success',
      terms: Array.isArray(terms) ? terms : [], exam_patterns: Array.isArray(eps) ? eps : [],
      parts: Array.isArray(types) ? types : [], classes, previous: [...groups.values()],
      year: String(new Date().getFullYear()),
    });
  }
  if (action === 'create_exam_easy') {
    const who = await _marksWho();
    if (!who.tab) return NextResponse.json({ result: 'error', message: 'Only the exam admin can create an exam.' }, { status: 403 });
    const name = String(payload.name || '').trim();
    const ids = [...new Set((Array.isArray(payload.pattern_ids) ? payload.pattern_ids : []).map(Number).filter(Boolean))];
    const partIds = [...new Set((Array.isArray(payload.part_ids) ? payload.part_ids : []).map(Number).filter(Boolean))];
    if (!name) return NextResponse.json({ result: 'error', message: 'Give the exam a name.' });
    if (!ids.length) return NextResponse.json({ result: 'error', message: 'Tick at least one class.' });
    if (!partIds.length) return NextResponse.json({ result: 'error', message: 'Tick at least one thing that is marked (CT, CQ, MCQ ...).' });
    // 1. the period it belongs to (term): an existing one, or find / create by name
    let termId = Number(payload.term_id) || null, madeTerm = false;
    if (!termId) {
      const nt = payload.new_term || {};
      const tname = String(nt.name || '').trim(), year = String(nt.academic_year || '').trim();
      if (!tname || !year) return NextResponse.json({ result: 'error', message: 'Pick which exam period this belongs to.' });
      const all = await sbExam('exam_terms?select=id,name,academic_year');
      const hit = (Array.isArray(all) ? all : []).find(t => String(t.name).trim().toLowerCase() === tname.toLowerCase() && String(t.academic_year) === year);
      if (hit) termId = hit.id;
      else {
        const r = await sbExam('exam_terms', 'POST', { name: tname, term_type: String(nt.term_type || 'Term'), academic_year: year });
        if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
        termId = (Array.isArray(r) ? r[0] : r).id; madeTerm = true;
      }
    }
    // 2. the set of marked parts (exam pattern): the same set if one exists, else a new one
    const types = await sbExam('exam_component_types?select=id,name&order=id.asc');
    const typeList = Array.isArray(types) ? types : [];
    const wantSet = partIds.map(String).sort().join(',');
    const eps = await sbExam('exam_patterns?select=*');
    let ep = (Array.isArray(eps) ? eps : []).find(p => (p.active_component_type_ids || []).map(String).sort().join(',') === wantSet);
    if (!ep) {
      const label = partIds.map(id => (typeList.find(t => Number(t.id) === id) || {}).name).filter(Boolean).join(' + ');
      const r = await sbExam('exam_patterns', 'POST', { name: label || 'Parts', active_component_type_ids: partIds.map(String), enforce_component_pass_gate: true });
      if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
      ep = Array.isArray(r) ? r[0] : r;
    }
    // 3. one exam per class; a class that already has this name in this period is left alone
    const existing = await sbExam(`exams?term_id=eq.${termId}&select=pattern_id,name`);
    if (existing?.error) return NextResponse.json({ result: 'error', message: existing.error });
    const have = new Set(existing.filter(e => (e.name || '') === name).map(e => String(e.pattern_id)));
    const rows = ids.filter(pid => !have.has(String(pid))).map(pid => ({
      term_id: termId, pattern_id: pid, exam_pattern_id: ep.id, name,
      ...(payload.entry === 'later' ? { open_parts: [] } : {}),
    }));
    if (rows.length) {
      const r = await sbExam('exams', 'POST', rows);
      if (r?.error) return NextResponse.json({ result: 'error', message: _examWriteError(r.error) });
    }
    return NextResponse.json({ result: 'success', created: rows.length, skipped: ids.length - rows.length, term_id: termId, made_term: madeTerm, exam_pattern_id: ep.id });
  }
  // Is each exam ready for marks? One sentence per problem, with where to fix it.
  if (action === 'get_exam_readiness') {
    const who = await _marksWho();
    if (!who.tab) return NextResponse.json({ result: 'error', message: 'Only the exam admin can see this.' }, { status: 403 });
    const exams = await sbExam('exams?is_archived=eq.false&select=*,exam_patterns(name,active_component_type_ids),exam_terms(name,academic_year)&order=id.desc');
    if (!Array.isArray(exams)) return NextResponse.json({ result: 'error', message: exams?.error || 'Could not read exams.' });
    const [teacherRows, patList, marksCount] = await Promise.all([
      sbExamAllRows('subject_teachers?select=pattern_id,subject_id'),
      _patterns(),
      sbExamAllRows('exam_marks?select=exam_id'),
    ]);
    const hasTeacher = new Set((Array.isArray(teacherRows) ? teacherRows : []).map(r => `${r.pattern_id}|${r.subject_id}`));
    const marksByExam = new Map();
    (Array.isArray(marksCount) ? marksCount : []).forEach(m => marksByExam.set(String(m.exam_id), (marksByExam.get(String(m.exam_id)) || 0) + 1));
    const pats = Array.isArray(patList) ? patList : [];
    const uniquePatterns = [...new Set(exams.map(e => e.pattern_id))];
    const perPattern = new Map();
    await Promise.all(uniquePatterns.map(async pid => {
      const exSample = exams.find(e => e.pattern_id === pid);
      const [subjects, students] = await Promise.all([_subjectsForPattern(pid), _studentsForPattern(pid, await _examYear(exSample))]);
      const comps = await _componentsForPattern(pid);
      perPattern.set(String(pid), { subjects, students: students.length, comps });
    }));
    const classLabel = pid => { const p = pats.find(x => String(x.id) === String(pid)); return (p && (p.display_name || p.label || p.name)) || ('Class ' + pid); };
    const cap = (arr, n = 6) => arr.length > n ? arr.slice(0, n).join(', ') + ` and ${arr.length - n} more` : arr.join(', ');
    const groups = new Map();
    exams.forEach(e => {
      const k = `${e.term_id}|${e.name || ''}|${e.exam_pattern_id || ''}`;
      if (!groups.has(k)) groups.set(k, { key: k, term_id: e.term_id, term: e.exam_terms?.name || '', year: e.exam_terms?.academic_year || '', name: e.name || e.exam_terms?.name || 'Exam', exam_pattern_id: e.exam_pattern_id, parts: e.exam_patterns?.name || '', exams: [] });
      groups.get(k).exams.push(e);
    });
    const out = [];
    for (const g of groups.values()) {
      const active = new Set((g.exams[0].exam_patterns?.active_component_type_ids || []).map(String));
      const noStudents = [], weightBad = [], totalOff = [], noMarksSetup = [], noTeacher = [];
      let entered = 0;
      for (const e of g.exams) {
        const info = perPattern.get(String(e.pattern_id)); const label = classLabel(e.pattern_id);
        entered += marksByExam.get(String(e.id)) || 0;
        if (!info || !info.students) { noStudents.push(label); continue; }
        info.subjects.forEach(sub => {
          const all = info.comps.get(String(sub.id)) || [];
          const used = all.filter(c => !active.size || active.has(String(c.component_type_id)));
          if (!used.length) { noMarksSetup.push(`${label} · ${sub.name}`); return; }
          if (used.some(c => !(Number(c.full_marks) > 0))) { weightBad.push(`${label} · ${sub.name} (a part has no full marks)`); return; }
          // Each part counts full marks × weight%, so a subject's parts should add up to a
          // round 100 when an exam marks several parts together (a single part, such as a
          // class test out of 20, is its own thing).
          if (used.length > 1) {
            const total = Math.round(used.reduce((n, c) => n + (Number(c.full_marks) || 0) * (Number(c.weight_percent) || 0) / 100, 0) * 100) / 100;
            if (Math.abs(total - 100) > 0.01) totalOff.push(`${label} · ${sub.name} counts out of ${total}`);
          }
          if (!hasTeacher.has(`${e.pattern_id}|${sub.id}`)) noTeacher.push(`${label} · ${sub.name}`);
        });
      }
      const closed = g.exams.every(e => Array.isArray(e.open_parts) && e.open_parts.length === 0);
      const locked = g.exams.filter(e => e.is_locked).length;
      const checks = [];
      checks.push(noStudents.length
        ? { id: 'students', level: 'fail', text: `${noStudents.length} class${noStudents.length === 1 ? ' has' : 'es have'} no students: ${cap(noStudents)}.`, fix: 'classes' }
        : { id: 'students', level: 'ok', text: g.exams.length === 1 ? 'The class has students.' : `All ${g.exams.length} classes have students.` });
      checks.push(weightBad.length
        ? { id: 'marks', level: 'fail', text: `Marks setup needs fixing — ${cap(weightBad)}.`, fix: 'subjects' }
        : { id: 'marks', level: 'ok', text: 'Full marks are set for every subject.' });
      if (totalOff.length) checks.push({ id: 'total', level: 'warn', text: `${totalOff.length} subject${totalOff.length === 1 ? ' does' : 's do'} not add up to 100 when the parts are counted with their weights (${cap(totalOff, 4)}). Check the weights, or drop a part you do not want counted.`, fix: 'subjects' });
      if (noMarksSetup.length) checks.push({ id: 'noparts', level: 'warn', text: `${noMarksSetup.length} subject${noMarksSetup.length === 1 ? ' has' : 's have'} none of the ticked parts, so nothing is marked for ${noMarksSetup.length === 1 ? 'it' : 'them'}: ${cap(noMarksSetup, 4)}.`, fix: 'subjects' });
      checks.push(noTeacher.length
        ? { id: 'teachers', level: 'warn', text: `${noTeacher.length} subject${noTeacher.length === 1 ? ' has' : 's have'} no teacher to enter marks: ${cap(noTeacher, 5)}. Only the exam admin can fill ${noTeacher.length === 1 ? 'it' : 'them'}.`, fix: 'teachers' }
        : { id: 'teachers', level: 'ok', text: 'Every subject has a teacher to enter marks.' });
      checks.push(closed
        ? { id: 'entry', level: 'fail', text: 'Marks entry is closed — teachers cannot type yet.', fix: 'open' }
        : { id: 'entry', level: 'ok', text: 'Marks entry is open.' });
      if (locked) checks.push({ id: 'locked', level: 'warn', text: `${locked} class${locked === 1 ? ' is' : 'es are'} locked — marks cannot change.`, fix: 'unlock' });
      const rank = { ok: 0, warn: 1, fail: 2 };
      const status = checks.reduce((m, c) => rank[c.level] > rank[m] ? c.level : m, 'ok');
      out.push({ key: g.key, term_id: g.term_id, term: g.term, year: g.year, name: g.name, parts: g.parts, classes: g.exams.length,
        exam_ids: g.exams.map(e => e.id), entered, status, checks });
    }
    out.sort((a, b) => b.exam_ids[0] - a.exam_ids[0]);
    return NextResponse.json({ result: 'success', groups: out });
  }
  // Who owns a sheet — for the progress board.
  if (action === 'get_entry_owners') {
    const who = await _marksWho();
    if (!who.tab) return NextResponse.json({ result: 'error', message: 'Only the exam admin can see this.' }, { status: 403 });
    const examRow = (await sbExam(`exams?id=eq.${encodeURIComponent(payload.exam_id)}&select=pattern_id`))?.[0];
    if (!examRow) return NextResponse.json({ result: 'error', message: 'Exam not found.' });
    const rows = await sbExam(`subject_teachers?pattern_id=eq.${examRow.pattern_id}&subject_id=eq.${encodeURIComponent(payload.subject_id)}&select=teacher_id`);
    const ids = (Array.isArray(rows) ? rows : []).map(r => r.teacher_id);
    const staff = ids.length ? await sbTeacher(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name,shortname`) : [];
    return NextResponse.json({ result: 'success', teachers: (Array.isArray(staff) ? staff : []).map(t => ({ id: t.teacher_id, name: t.full_name, short: t.shortname })) });
  }
  // A reminder to the teachers of the sheets that are behind.
  if (action === 'nudge_marks_teachers') {
    const who = await _marksWho();
    if (!who.tab) return NextResponse.json({ result: 'error', message: 'Only the exam admin can send reminders.' }, { status: 403 });
    const items = (Array.isArray(payload.items) ? payload.items : []).slice(0, 200)
      .map(i => ({ exam_id: Number(i.exam_id), subject_id: Number(i.subject_id) })).filter(i => i.exam_id && i.subject_id);
    if (!items.length) return NextResponse.json({ result: 'error', message: 'Nothing to remind about.' });
    const exams = await sbExam(`exams?id=in.(${[...new Set(items.map(i => i.exam_id))].join(',')})&select=id,pattern_id,name,exam_terms(name)`);
    const subs = await sbExam(`subjects?id=in.(${[...new Set(items.map(i => i.subject_id))].join(',')})&select=id,name`);
    const pats = await _patterns();
    const exById = new Map((Array.isArray(exams) ? exams : []).map(e => [e.id, e]));
    const subName = new Map((Array.isArray(subs) ? subs : []).map(s => [s.id, s.name]));
    const st = await sbExam(`subject_teachers?pattern_id=in.(${[...new Set((Array.isArray(exams) ? exams : []).map(e => e.pattern_id))].join(',')})&select=pattern_id,subject_id,teacher_id`);
    const byTeacher = new Map(); let noOwner = 0;
    items.forEach(i => {
      const ex = exById.get(i.exam_id); if (!ex) return;
      const owners = (Array.isArray(st) ? st : []).filter(r => r.pattern_id === ex.pattern_id && r.subject_id === i.subject_id);
      if (!owners.length) { noOwner++; return; }
      const cp = (Array.isArray(pats) ? pats : []).find(p => p.id === ex.pattern_id);
      const line = `${subName.get(i.subject_id) || 'Subject'} (${(cp && (cp.display_name || cp.name)) || 'class'}, ${ex.name || ex.exam_terms?.name || 'exam'})`;
      owners.forEach(o => { if (!byTeacher.has(o.teacher_id)) byTeacher.set(o.teacher_id, new Set()); byTeacher.get(o.teacher_id).add(line); });
    });
    const now = new Date().toISOString();
    const notes = [...byTeacher.entries()].map(([tid, lines]) => ({
      user_id: tid, type: 'marks_reminder', title: 'Please finish your marks entry',
      message: `The exam office is waiting for marks: ${[...lines].slice(0, 6).join(', ')}${lines.size > 6 ? ` and ${lines.size - 6} more` : ''}. Open Marks Entry in the menu.`,
      data: { link: '#marks_entry' }, is_read: false, created_at: now,
    }));
    if (notes.length) {
      const r = await sbTeacher('notifications', 'POST', notes);
      if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    }
    return NextResponse.json({ result: 'success', teachers: notes.length, no_owner: noOwner });
  }

  // The to-do list: every exam this person can fill in, a subject per row
  // group, each with its parts and a count of marks already in per section.
  if (action === 'get_my_marks_sheets') {
    const who = await _marksWho();
    const base = { is_admin: who.full, can_setup: !!who.tab, settings: who.settings };
    if (!who.sees) return NextResponse.json({ result: 'success', ...base, exams: [] });
    const [exams, patterns] = await Promise.all([
      sbExam('exams?is_archived=eq.false&select=*,exam_patterns(active_component_type_ids),exam_terms(name,academic_year)&order=id.desc'),
      _patterns(),
    ]);
    if (!Array.isArray(exams)) return NextResponse.json({ result: 'error', message: exams?.error || 'Could not read exams.' });
    const patList = Array.isArray(patterns) ? patterns : [];
    const wanted = exams.filter(e => {
      const p = patList.find(x => String(x.id) === String(e.pattern_id));
      return who.ownsPattern(e.pattern_id, p && p.class_name);
    });
    if (!wanted.length) return NextResponse.json({ result: 'success', ...base, exams: [] });
    const marksRows = await sbExamAllRows(`exam_marks?exam_id=in.(${wanted.map(e => e.id).join(',')})&select=exam_id,subject_id,component_type_id,student_id,marks_obtained`);
    const marksByExam = new Map();
    (Array.isArray(marksRows) ? marksRows : []).forEach(m => {
      if (m.marks_obtained === null || m.marks_obtained === undefined) return;
      const k = String(m.exam_id);
      if (!marksByExam.has(k)) marksByExam.set(k, []);
      marksByExam.get(k).push(m);
    });
    const out = [];
    for (const examRow of wanted) {
      const [subjects, students] = await Promise.all([
        _subjectsForPattern(examRow.pattern_id),
        _studentsForPattern(examRow.pattern_id, await _examYear(examRow)),
      ]);
      if (!students.length) continue;
      const sections = [...new Map(students.map(s => [`${s.class}||${s.section}`, { class: s.class, section: s.section }])).values()]
        .sort((a, b) => String(a.section).localeCompare(String(b.section), undefined, { numeric: true }));
      const sectionOf = new Map(students.map(s => [s.student_id, `${s.class}||${s.section}`]));
      const totals = new Map();
      students.forEach(s => { const k = sectionOf.get(s.student_id); totals.set(k, (totals.get(k) || 0) + 1); });
      const done = new Map();
      (marksByExam.get(String(examRow.id)) || []).forEach(m => {
        const sec = sectionOf.get(m.student_id);
        if (!sec) return;
        const k = `${m.subject_id}||${m.component_type_id}||${sec}`;
        done.set(k, (done.get(k) || 0) + 1);
      });
      const subjectCards = [];
      for (const sub of subjects) {
        const parts = (await _marksPartsFor(examRow, sub.id)).filter(p => p.open);
        if (!parts.length) continue;
        const secs = sections.filter(sec => who.owns(examRow.pattern_id, sub.id, sec.class, sec.section)).map(sec => {
          const k = `${sec.class}||${sec.section}`;
          const entered = {};
          parts.forEach(p => { entered[p.id] = done.get(`${sub.id}||${p.id}||${k}`) || 0; });
          return { class: sec.class, section: sec.section, total: totals.get(k) || 0, entered };
        });
        if (!secs.length) continue;
        subjectCards.push({ subject_id: sub.id, name: sub.name, parts, sections: secs });
      }
      if (!subjectCards.length) continue;
      const cls = patList.find(p => String(p.id) === String(examRow.pattern_id));
      out.push({
        exam_id: examRow.id, locked: !!examRow.is_locked,
        exam_name: examRow.name || examRow.exam_terms?.name || 'Exam',
        term: examRow.exam_terms?.name || '', year: examRow.exam_terms?.academic_year || '',
        class_label: (cls && (cls.display_name || cls.name)) || '',
        subjects: subjectCards,
      });
    }
    out.sort((a, b) => String(a.class_label).localeCompare(String(b.class_label), undefined, { numeric: true }) || String(a.exam_name).localeCompare(String(b.exam_name)));
    return NextResponse.json({ result: 'success', ...base, exams: out });
  }
  // One sheet: the roster with every part's marks, and the rules to check against.
  if (action === 'get_marks_sheet') {
    const { exam_id, subject_id, class: cls, section } = payload;
    if (!exam_id || !subject_id || !cls) return NextResponse.json({ result: 'error', message: 'exam_id, subject_id and class required.' });
    const examRow = (await sbExam(`exams?id=eq.${encodeURIComponent(exam_id)}&select=*,exam_patterns(active_component_type_ids),exam_terms(name,academic_year)`))?.[0];
    if (!examRow) return NextResponse.json({ result: 'error', message: 'Exam not found.' });
    const who = await _marksWho();
    if (!who.owns(examRow.pattern_id, subject_id, cls, section)) return NextResponse.json({ result: 'error', message: 'This sheet is not assigned to you.' });
    const [parts, roster, marksRows, subjRow, pat] = await Promise.all([
      _marksPartsFor(examRow, subject_id),
      _marksSheetRoster(examRow, cls, section),
      sbExamAllRows(`exam_marks?exam_id=eq.${encodeURIComponent(exam_id)}&subject_id=eq.${encodeURIComponent(subject_id)}&select=student_id,component_type_id,marks_obtained`),
      sbExam(`subjects?id=eq.${encodeURIComponent(subject_id)}&select=name`),
      _patternById(examRow.pattern_id),
    ]);
    if (roster?.error) return NextResponse.json({ result: 'error', message: roster.error });
    const byStudent = new Map();
    (Array.isArray(marksRows) ? marksRows : []).forEach(m => {
      if (!byStudent.has(m.student_id)) byStudent.set(m.student_id, {});
      byStudent.get(m.student_id)[m.component_type_id] = m.marks_obtained;
    });
    return NextResponse.json({
      result: 'success',
      sheet: {
        exam_id: examRow.id, subject_id, class: cls, section,
        exam_name: examRow.name || examRow.exam_terms?.name || 'Exam', term: examRow.exam_terms?.name || '',
        class_label: (pat && (pat.display_name || pat.name)) || cls,
        subject_name: (Array.isArray(subjRow) && subjRow[0] && subjRow[0].name) || '',
        locked: !!examRow.is_locked, parts,
        roster: roster.map(s => ({ student_id: s.student_id, roll: s.roll, student_name: s.student_name, photo: s.photo || '', marks: byStudent.get(s.student_id) || {} })),
      },
    });
  }
  // Writes the changed cells of one sheet. Every cell is checked on its own, so
  // one wrong mark never blocks the rest; the refused ones come back with a reason.
  if (action === 'save_marks_sheet') {
    const { exam_id, subject_id, class: cls, section, entries } = payload;
    if (!exam_id || !subject_id || !cls || !Array.isArray(entries)) return NextResponse.json({ result: 'error', message: 'exam_id, subject_id, class and entries required.' });
    const examRow = (await sbExam(`exams?id=eq.${encodeURIComponent(exam_id)}&select=*,exam_patterns(active_component_type_ids)`))?.[0];
    if (!examRow) return NextResponse.json({ result: 'error', message: 'Exam not found.' });
    if (examRow.is_locked) return NextResponse.json({ result: 'error', message: 'This exam is locked.' });
    const who = await _marksWho();
    if (!who.owns(examRow.pattern_id, subject_id, cls, section)) return NextResponse.json({ result: 'error', message: 'This sheet is not assigned to you.' }, { status: 403 });
    const [parts, roster] = await Promise.all([_marksPartsFor(examRow, subject_id), _marksSheetRoster(examRow, cls, section)]);
    if (roster?.error) return NextResponse.json({ result: 'error', message: roster.error });
    const partById = new Map(parts.map(p => [String(p.id), p]));
    const ids = new Set(roster.map(r => String(r.student_id)));
    const rows = [], refused = [];
    for (const e of entries) {
      const part = partById.get(String(e.component_type_id));
      const why = reason => refused.push({ student_id: e.student_id, component_type_id: e.component_type_id, reason });
      if (!part) { why('Not a part of this subject'); continue; }
      if (!part.open) { why('This part is closed'); continue; }
      if (!ids.has(String(e.student_id))) { why('Student is not in this section'); continue; }
      const raw = e.marks === undefined || e.marks === null ? '' : String(e.marks).trim();
      let val = null;
      if (raw !== '') {
        val = Number(raw);
        if (!isFinite(val)) { why('Not a number'); continue; }
        if (val < 0) { why('Below 0'); continue; }
        if (val > part.full) { why(`More than ${part.full}`); continue; }
        val = Math.round(val * 100) / 100;
      }
      rows.push({ exam_id, subject_id, component_type_id: e.component_type_id, student_id: e.student_id, marks_obtained: val, updated_by: user_id });
    }
    if (rows.length) {
      const r = await sbExam('exam_marks?on_conflict=exam_id,subject_id,component_type_id,student_id', 'POST', rows, { Prefer: 'resolution=merge-duplicates,return=minimal' });
      if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    }
    return NextResponse.json({ result: 'success', saved: rows.length, refused });
  }

  // ── Marks Entry — component-scoped, atomic upsert, trigger-maintained
  // history (see exam._exam_marks_history in the schema) ────────────────
  if (action === 'get_exam_marks_for_entry') {
    const { exam_id, subject_id, component_type_id, class: cls, section } = payload;
    let roster = await sb(`students_data?class=eq.${encodeURIComponent(cls)}${section ? `&section=eq.${encodeURIComponent(section)}` : ''}&select=student_id,student_name,roll,photo,group,session&order=roll.asc`);
    if (roster?.error) return NextResponse.json({ result: 'error', message: roster.error });
    _sortByRollInPlace(roster);
    const examRow = (await sbExam(`exams?id=eq.${encodeURIComponent(exam_id)}&select=*`))?.[0];
    if (examRow && !_partIsOpen(examRow, component_type_id)) return NextResponse.json({ result: 'error', message: 'Marks entry for this part is closed — open it in Term / Exam Setup.' });
    const examClass = examRow ? await _patternById(examRow.pattern_id) : null;
    if (examClass && examClass.class_name) {
      roster = await _sheetRoster(roster, examClass, section, examRow);
    }
    roster = roster.map(({ group, session, ...r }) => r);
    const marksRows = await sbExam(`exam_marks?exam_id=eq.${encodeURIComponent(exam_id)}&subject_id=eq.${encodeURIComponent(subject_id)}&component_type_id=eq.${encodeURIComponent(component_type_id)}&select=student_id,marks_obtained,update_history`);
    const marksMap = {};
    (Array.isArray(marksRows) ? marksRows : []).forEach(m => { marksMap[m.student_id] = m; });
    return NextResponse.json({ result: 'success', roster: roster.map(s => ({ ...s, marks_obtained: marksMap[s.student_id]?.marks_obtained ?? '', update_history: marksMap[s.student_id]?.update_history || [] })) });
  }
  if (action === 'save_exam_marks_bulk') {
    const { exam_id, subject_id, component_type_id, marks } = payload; // marks: [{student_id, marks_obtained}]
    if (!exam_id || !subject_id || !component_type_id || !Array.isArray(marks)) return NextResponse.json({ result: 'error', message: 'exam_id, subject_id, component_type_id and marks required.' });
    const examForSave = (await sbExam(`exams?id=eq.${encodeURIComponent(exam_id)}&select=*`))?.[0];
    if (examForSave && examForSave.is_locked) return NextResponse.json({ result: 'error', message: 'This exam is locked.' });
    if (examForSave && !_partIsOpen(examForSave, component_type_id)) return NextResponse.json({ result: 'error', message: 'Marks entry for this part is closed — open it in Term / Exam Setup.' });
    // Same rules as the Marks Entry page: only the subject's own teacher (or the exam admin)
    // may write, and every mark must be a number from 0 up to the part's full marks.
    if (examForSave) {
      const who = await _marksWho();
      if (!who.full) {
        const first = marks.find(m => m && m.student_id);
        const stu = first ? (await sb(`students_data?student_id=eq.${encodeURIComponent(first.student_id)}&select=class,section`))?.[0] : null;
        if (!who.owns(examForSave.pattern_id, subject_id, stu && stu.class, stu && stu.section)) return NextResponse.json({ result: 'error', message: 'This subject is not assigned to you.' }, { status: 403 });
      }
      const part = (await _componentsForSubject(examForSave.pattern_id, subject_id)).find(c => String(c.component_type_id) === String(component_type_id));
      const full = part ? Number(part.full_marks) : null;
      const bad = marks.filter(m => {
        if (m.marks_obtained === '' || m.marks_obtained === undefined || m.marks_obtained === null) return false;
        const n = Number(m.marks_obtained);
        return !isFinite(n) || n < 0 || (full !== null && n > full);
      });
      if (bad.length) return NextResponse.json({ result: 'error', message: `${bad.length} mark${bad.length === 1 ? ' is' : 's are'} not a number between 0 and ${full === null ? 'the full marks' : full}. Nothing was saved.` });
    }
    const rows = marks.map(m => ({
      exam_id, subject_id, component_type_id, student_id: m.student_id,
      marks_obtained: m.marks_obtained === '' || m.marks_obtained === undefined ? null : Number(m.marks_obtained),
      updated_by: user_id,
    }));
    const r = await sbExam(
      'exam_marks?on_conflict=exam_id,subject_id,component_type_id,student_id',
      'POST', rows,
      { Prefer: 'resolution=merge-duplicates,return=minimal' }
    );
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', saved: marks.length });
  }

  // ── Result Process — weighted component blend per subject, then the
  // same total/percentage/grade/pass-fail/position aggregation as before ─
  // ── One exam's per-subject results ─────────────────────────────────────
  // For each student and subject: the weighted total (marks × weight%), its
  // full marks, the pass mark it needed, and whether it passed. Parts come
  // from the exam's Exam Pattern (all active parts if it has none).
  async function _examSubjectResults(examRow, year) {
    const ep = examRow.exam_patterns || null;
    const activeTypeIds = ep ? new Set((ep.active_component_type_ids || []).map(String)) : null;
    const [subjects, students, marksRows] = await Promise.all([
      _subjectsForPattern(examRow.pattern_id),
      _studentsForPattern(examRow.pattern_id, year),
      sbExam(`exam_marks?exam_id=eq.${encodeURIComponent(examRow.id)}&select=subject_id,component_type_id,student_id,marks_obtained`),
    ]);
    if (marksRows?.error) return { error: marksRows.error };
    const compsBySubject = {};
    await Promise.all(subjects.map(async sub => {
      const all = await _componentsForSubject(examRow.pattern_id, sub.id);
      compsBySubject[sub.id] = activeTypeIds && activeTypeIds.size ? all.filter(c => activeTypeIds.has(String(c.component_type_id))) : all;
    }));
    const marksMap = {};
    (Array.isArray(marksRows) ? marksRows : []).forEach(m => {
      ((marksMap[m.subject_id] = marksMap[m.subject_id] || {})[m.component_type_id] = marksMap[m.subject_id][m.component_type_id] || {})[m.student_id] = m.marks_obtained;
    });
    const per = new Map();
    students.forEach(stu => {
      const bySubject = new Map();
      subjects.forEach(sub => {
        const comps = compsBySubject[sub.id] || [];
        if (!comps.length) return;
        let final = 0, full = 0, passNeeded = 0, gateFail = false;
        const parts = comps.map(c => {
          const marks = Number((marksMap[sub.id]?.[c.component_type_id]?.[stu.student_id]) ?? 0);
          const f = Number(c.full_marks) || 0, w = Number(c.weight_percent) || 0, p = _passMarksRaw(c);
          final += marks * w / 100; full += f * w / 100; passNeeded += p * w / 100;
          if (marks < p) gateFail = true;
          return { name: c.exam_component_types?.name || '', marks, full: f, weight: w, pass: p };
        });
        const pass = ep && ep.enforce_component_pass_gate ? !gateFail : final >= passNeeded;
        bySubject.set(sub.id, { final, full, passNeeded, pass, parts });
      });
      per.set(stu.student_id, bySubject);
    });
    return { subjects, students, per };
  }

  // ── Result preparation (Result Process) ─────────────────────────────────
  // config: {
  //   sources: [{ term_id, exam_name, share }]   exams to combine, by term + name
  //   method: 'weighted' | 'sum' | 'average' | 'best'
  //   out_of: number | ''                        subject full marks shown (not for 'sum');
  //                                              blank = the largest full marks among the exams
  //   pass_rule: 'combined' | 'each'             combined result vs pass every exam
  //   columns: { sources, grade, gp, total, percent, gpa, position }
  // }
  const _r2 = n => Math.round(n * 100) / 100;
  async function _prepareResult(patternId, cfg) {
    const sources = (Array.isArray(cfg.sources) ? cfg.sources : []).filter(s => s && s.term_id);
    if (!sources.length) return { error: 'Add at least one exam to the result.' };
    const method = ['weighted', 'sum', 'average', 'best'].includes(cfg.method) ? cfg.method : 'weighted';
    const examRows = await sbExam(`exams?pattern_id=eq.${encodeURIComponent(patternId)}&select=*,exam_terms(name,academic_year),exam_patterns(id,name,active_component_type_ids,enforce_component_pass_gate)`);
    if (!Array.isArray(examRows)) return { error: examRows?.error || 'Could not read exams.' };
    const warnings = [];
    const resolved = [];
    for (const src of sources) {
      const nm = String(src.exam_name || '').trim() || null;
      const ex = examRows.find(e => String(e.term_id) === String(src.term_id) && (e.name || null) === nm);
      const label = `${nm || ''}${nm ? ' · ' : ''}${ex?.exam_terms?.name || ''}`.trim() || 'Exam';
      if (!ex) { warnings.push(`This class has no exam "${nm || '(unnamed)'}" in the chosen term — left out.`); continue; }
      resolved.push({ ex, share: Number(src.share) || 0, label });
    }
    if (!resolved.length) return { error: 'None of the chosen exams exist for this class.' };
    if (method === 'weighted' && !resolved.some(r => r.share > 0)) return { error: 'Give the exams a share % (e.g. 30 and 70).' };
    const year = await _examYear(resolved[resolved.length - 1].ex);
    const perExam = [];
    for (const r of resolved) {
      const res = await _examSubjectResults(r.ex, year);
      if (res.error) return { error: res.error };
      perExam.push(res);
    }
    // Subjects in order of first appearance; students = the class this year.
    const subjects = [];
    perExam.forEach(pe => pe.subjects.forEach(s => { if (!subjects.some(x => x.id === s.id)) subjects.push({ id: s.id, name: s.name }); }));
    const students = await _studentsForPattern(patternId, year);
    const scalesRows = await sbExam('grade_scales?category=eq.default&select=*');
    const scales = Array.isArray(scalesRows) ? scalesRows : [];
    const outOfCfg = Number(cfg.out_of) > 0 ? Number(cfg.out_of) : null;

    const results = students.map(stu => {
      let total = 0, fullTotal = 0, anyFail = false, gpSum = 0, gpCount = 0;
      const subjOut = {};
      subjects.forEach(sub => {
        const entries = perExam.map((pe, i) => ({ r: resolved[i], v: pe.per.get(stu.student_id)?.get(sub.id) || null })).filter(e => e.v);
        if (!entries.length) return;
        let final, full, passMarks;
        const pctOf = v => (v.full ? v.final / v.full : 0);
        const passPctOf = v => (v.full ? v.passNeeded / v.full : 0);
        const outFull = outOfCfg || Math.max(...entries.map(e => e.v.full));
        if (method === 'sum') {
          final = entries.reduce((a, e) => a + e.v.final, 0);
          full = entries.reduce((a, e) => a + e.v.full, 0);
          passMarks = entries.reduce((a, e) => a + e.v.passNeeded, 0);
        } else if (method === 'best') {
          const best = entries.reduce((b, e) => (pctOf(e.v) > pctOf(b.v) ? e : b));
          full = outFull; final = pctOf(best.v) * full; passMarks = passPctOf(best.v) * full;
        } else {
          const shares = entries.map(e => (method === 'average' ? 1 : e.r.share));
          const sumShare = shares.reduce((a, s) => a + s, 0) || 1;
          const pct = entries.reduce((a, e, i) => a + pctOf(e.v) * shares[i], 0) / sumShare;
          const ppct = entries.reduce((a, e, i) => a + passPctOf(e.v) * shares[i], 0) / sumShare;
          full = outFull; final = pct * full; passMarks = ppct * full;
        }
        const pass = cfg.pass_rule === 'each' ? entries.every(e => e.v.pass) : final + 1e-9 >= passMarks;
        const pctVal = full ? final / full * 100 : 0;
        const g = _gradeFor(scales, pctVal);
        if (!pass) anyFail = true;
        total += final; fullTotal += full;
        const gp = pass && g ? Number(g.gp) || 0 : 0;
        gpSum += gp; gpCount++;
        subjOut[sub.id] = {
          final: _r2(final), full: _r2(full), percent: _r2(pctVal), pass,
          grade: pass ? (g ? g.letter_grade : '') : 'F', gp,
          by_source: perExam.map((pe, i) => { const v = pe.per.get(stu.student_id)?.get(sub.id); return v ? _r2(v.final) : null; }),
          // Each included exam's own subject result and part marks, for the
          // result column builder (e.g. "Half Yearly · CQ").
          sources: perExam.map(pe => {
            const v = pe.per.get(stu.student_id)?.get(sub.id);
            if (!v) return null;
            const parts = {}, part_full = {}, part_conv = {}, part_weight = {};
            let raw = 0, raw_full = 0;
            v.parts.forEach(p => {
              parts[p.name] = p.marks;
              part_full[p.name] = p.full;
              part_weight[p.name] = p.weight;
              part_conv[p.name] = _r2(p.marks * p.weight / 100);
              raw += Number(p.marks) || 0;
              raw_full += Number(p.full) || 0;
            });
            return { final: _r2(v.final), full: _r2(v.full), pass: v.pass, pass_needed: _r2(v.passNeeded), percent: v.full ? _r2(v.final / v.full * 100) : 0, raw: _r2(raw), raw_full: _r2(raw_full), parts, part_full, part_conv, part_weight };
          }),
        };
      });
      const pct = fullTotal ? total / fullTotal * 100 : 0;
      const overall = _gradeFor(scales, pct);
      return {
        student_id: stu.student_id, student_name: stu.student_name, roll: stu.roll, section: stu.section,
        subjects: subjOut, total: _r2(total), full: _r2(fullTotal), percentage: _r2(pct),
        gpa: anyFail ? 0 : _r2(gpCount ? gpSum / gpCount : 0),
        letter_grade: anyFail ? 'F' : (overall ? overall.letter_grade : ''), pass: !anyFail,
      };
    }).sort((a, b) => b.total - a.total).map((r, i) => ({ ...r, position: i + 1 }));
    // Highest mark in the class for each subject (printed beside a student's own).
    subjects.forEach(sub => {
      let top = null;
      results.forEach(r => { const v = r.subjects[sub.id]; if (v && (top === null || v.final > top)) top = v.final; });
      results.forEach(r => { if (r.subjects[sub.id]) r.subjects[sub.id].highest = top === null ? '' : _r2(top); });
    });
    // GPA: 1st and 2nd papers of the same subject count as one subject
    // (their marks add up), and a subject nobody sat is left out — the way a
    // Bangladeshi transcript totals its grade points.
    const pairPapers = cfg.gpa_pair_papers !== false;
    const baseName = n => String(n || '').replace(/\s*\d+(st|nd|rd|th)\s*paper\s*$/i, '').trim().toLowerCase();
    const groups = new Map();
    subjects.forEach(sub => {
      const key = pairPapers ? (baseName(sub.name) || String(sub.id)) : String(sub.id);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(sub.id);
    });
    const excluded = new Set((Array.isArray(cfg.gpa_exclude) ? cfg.gpa_exclude : []).map(String));
    { const exNames = new Set((Array.isArray(cfg.gpa_exclude_names) ? cfg.gpa_exclude_names : []).map(x => String(x).trim().toLowerCase())); subjects.forEach(s => { if (exNames.has(String(s.name || '').trim().toLowerCase())) excluded.add(String(s.id)); }); }
    results.forEach(r => {
      let gpSum = 0, counted = 0, anyFail = false;
      groups.forEach(ids => {
        const parts = ids.filter(id => !excluded.has(String(id))).map(id => r.subjects[id]).filter(Boolean);
        if (!parts.length) return;
        const final = parts.reduce((a, v) => a + Number(v.final || 0), 0);
        const full = parts.reduce((a, v) => a + Number(v.full || 0), 0);
        if (!full || (cfg.gpa_skip_empty !== false && final <= 0 && parts.every(v => !v.final))) return;
        const pct = full ? final / full * 100 : 0;
        const g = _gradeFor(scales, pct);
        const pass = parts.every(v => v.pass);
        const gp = pass && g ? Number(g.gp) || 0 : 0;
        if (!pass) anyFail = true;
        gpSum += gp; counted++;
      });
      r.gp_total = _r2(gpSum);
      r.gpa = anyFail ? 0 : _r2(counted ? gpSum / counted : 0);
      r.gpa_subjects = counted;
      const overall = _gradeFor(scales, counted ? gpSum / counted / 5 * 100 : 0);
      void overall; // the letter grade below stays based on the total percentage
    });
    if (!scales.length) warnings.push('No grade scale is set up yet (Grade Setup) — grades and GP are blank.');
    // Personal details for the result sheet's fields and photo (no PIN, card
    // UID, balance or spending limits).
    const INFO_COLS = 'student_id,student_name,class,section,roll,gender,version,shift,session,group,student_category,fathers_name,mothers_name,nick_name,house,blood,photo,phone_number,father_phone,mother_phone';
    const ids = results.map(r => r.student_id);
    const info = {};
    for (let i = 0; i < ids.length; i += 150) {
      const chunk = ids.slice(i, i + 150).map(x => `"${String(x).replace(/"/g, '')}"`).join(',');
      const rows = await sbAllRows(`students_data?student_id=in.(${encodeURIComponent(chunk)})&select=${INFO_COLS}`);
      (Array.isArray(rows) ? rows : []).forEach(row => { info[row.student_id] = row; });
    }
    results.forEach(r => { r.info = info[r.student_id] || {}; });
    // Position within the student's own section (by total, like the class position).
    const bySection = new Map();
    results.forEach(r => { const k = String(r.info.section ?? r.section ?? ''); if (!bySection.has(k)) bySection.set(k, []); bySection.get(k).push(r); });
    bySection.forEach(list => list.sort((a, b) => b.total - a.total).forEach((r, i) => { r.section_position = i + 1; }));
    // Several result blocks on one transcript (Half Yearly / Annual / Aggregated).
    const groupLabels = computeResultGroups({
      results, subjects, groups: Array.isArray(cfg.groups) ? cfg.groups : [], scales, gradeFor: _gradeFor, passRule: cfg.pass_rule,
      pairPapers: cfg.gpa_pair_papers, skipEmpty: cfg.gpa_skip_empty,
      excludeIds: Array.isArray(cfg.gpa_exclude) ? cfg.gpa_exclude : [], excludeNames: Array.isArray(cfg.gpa_exclude_names) ? cfg.gpa_exclude_names : [],
    });
    // Attendance over the template's date range: a day with a record = present;
    // working days = days on which anyone in this class was recorded.
    const att = cfg.attendance || {};
    if (att.from && att.to && /^\d{4}-\d{2}-\d{2}$/.test(att.from) && /^\d{4}-\d{2}-\d{2}$/.test(att.to)) {
      const days = new Map(), allDays = new Set();
      for (let i = 0; i < ids.length; i += 150) {
        const chunk = ids.slice(i, i + 150).map(x => `"${String(x).replace(/"/g, '')}"`).join(',');
        const rows = await sbAllRows(`attendance_records?student_id=in.(${encodeURIComponent(chunk)})&date=gte.${att.from}&date=lte.${att.to}&select=student_id,date`);
        (Array.isArray(rows) ? rows : []).forEach(a => { if (!days.has(a.student_id)) days.set(a.student_id, new Set()); days.get(a.student_id).add(a.date); allDays.add(a.date); });
      }
      const total = allDays.size;
      results.forEach(r => {
        const present = days.has(r.student_id) ? days.get(r.student_id).size : 0;
        r.attendance = { present, days: total, absent: Math.max(0, total - present), percent: total ? _r2(present / total * 100) : 0 };
      });
    }
    return { subjects, sources: resolved.map(r => ({ label: r.label, share: r.share })), groups: groupLabels, results, warnings, scales: scales.map(x => ({ letter_grade: x.letter_grade, min_mark: x.min_mark, max_mark: x.max_mark, gp: x.gp, label: x.label })) };
  }

  if (action === 'export_tabulation') {
    const { pattern_id, config } = payload;
    if (!pattern_id) return NextResponse.json({ result: 'error', message: 'Pick a class.' });
    const out = await _prepareResult(pattern_id, config || {});
    if (out.error) return NextResponse.json({ result: 'error', message: out.error });
    // one sheet, or one for each block (Half Yearly / Annual / Aggregated) of the template
    const blocks = out.groups.length ? out.groups.map((label, i) => [label, i]) : [['Sheet1', null]];
    return NextResponse.json({ result: 'success', sheets: blocks.map(([name, i]) => ({ name, ...tabulationSheet(studentsFromResult(out, i)) })) });
  }
  if (action === 'prepare_result') {
    const { pattern_id, config } = payload;
    if (!pattern_id) return NextResponse.json({ result: 'error', message: 'Pick a class.' });
    const out = await _prepareResult(pattern_id, config || {});
    if (out.error) return NextResponse.json({ result: 'error', message: out.error });
    return NextResponse.json({ result: 'success', ...out });
  }
  if (action === 'get_result_templates') {
    const rows = await sbExam('result_templates?select=*&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: /result_templates/.test(String(rows.error)) ? 'Run migration_exam_result_templates.sql in Supabase to save templates.' : rows.error });
    return NextResponse.json({ result: 'success', templates: rows });
  }
  if (action === 'save_result_template') {
    const { id, config } = payload;
    const name = String(payload.name || '').trim();
    if (!name) return NextResponse.json({ result: 'error', message: 'Template name required.' });
    const clash = await sbExam(`result_templates?name=ilike.${encodeURIComponent(name)}${id ? `&id=neq.${encodeURIComponent(id)}` : ''}&select=id`);
    if (Array.isArray(clash) && clash.length) return NextResponse.json({ result: 'error', message: `A template named "${name}" already exists.` });
    const row = { name, config: config || {}, updated_at: new Date().toISOString(), created_by: user_id };
    const r = id ? await sbExam(`result_templates?id=eq.${encodeURIComponent(id)}`, 'PATCH', row) : await sbExam('result_templates', 'POST', row);
    if (r?.error) return NextResponse.json({ result: 'error', message: /result_templates/.test(String(r.error)) ? 'Run migration_exam_result_templates.sql in Supabase to save templates.' : r.error });
    return NextResponse.json({ result: 'success', template: Array.isArray(r) ? r[0] : r });
  }
  if (action === 'delete_result_template') {
    const r = await sbExam(`result_templates?id=eq.${encodeURIComponent(payload.id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  if (action === 'process_exam_result') {
    const { exam_id } = payload;
    const examRows = await sbExam(`exams?id=eq.${encodeURIComponent(exam_id)}&select=*,exam_patterns(id,name,active_component_type_ids,enforce_component_pass_gate)`);
    if (examRows?.error || !examRows.length) return NextResponse.json({ result: 'error', message: 'Exam not found.' });
    const examRow = examRows[0];
    if (examRow.is_locked) return NextResponse.json({ result: 'error', message: 'Exam is locked — unlock it first.' });
    const ep = examRow.exam_patterns;
    if (!ep) return NextResponse.json({ result: 'error', message: 'This exam has no Exam Pattern attached — set one in Exam Setup first.' });
    const activeTypeIds = new Set((ep.active_component_type_ids || []).map(String));
    if (!activeTypeIds.size) return NextResponse.json({ result: 'error', message: 'The attached Exam Pattern has no active component types selected.' });

    const [subjects, students, marksRows, scales] = await Promise.all([
      _subjectsForPattern(examRow.pattern_id),
      _studentsForPattern(examRow.pattern_id, await _examYear(examRow)),
      sbExam(`exam_marks?exam_id=eq.${encodeURIComponent(exam_id)}&select=subject_id,component_type_id,student_id,marks_obtained`),
      sbExam('grade_scales?category=eq.default&select=*'),
    ]);
    if (!subjects.length) return NextResponse.json({ result: 'error', message: 'No subjects are set up for this pattern yet.' });
    if (!students.length) return NextResponse.json({ result: 'error', message: "No students found for this pattern's classes." });
    if (marksRows?.error) return NextResponse.json({ result: 'error', message: marksRows.error });

    const componentsBySubject = {};
    await Promise.all(subjects.map(async sub => {
      const all = await _componentsForSubject(examRow.pattern_id, sub.id);
      componentsBySubject[sub.id] = all.filter(c => activeTypeIds.has(String(c.component_type_id)));
    }));

    const marksMap = {};
    (Array.isArray(marksRows) ? marksRows : []).forEach(m => {
      marksMap[m.subject_id] = marksMap[m.subject_id] || {};
      marksMap[m.subject_id][m.component_type_id] = marksMap[m.subject_id][m.component_type_id] || {};
      marksMap[m.subject_id][m.component_type_id][m.student_id] = m.marks_obtained;
    });
    const scaleRows = Array.isArray(scales) ? scales : [];

    const results = students.map(stu => {
      let total = 0, fullTotal = 0, anyFail = false;
      const breakdown = [];
      subjects.forEach(sub => {
        const comps = componentsBySubject[sub.id] || [];
        if (!comps.length) return; // no active components for this subject this occasion — excluded
        // Each part counts marks × weight% toward the subject, and its full
        // marks count the same way: CT 20 @100% + CQ 70 @80% + MCQ 30 @80%
        // is a subject out of 20 + 56 + 24 = 100.
        let subjectFinal = 0, subjectFullMarks = 0, passNeeded = 0, gateFail = false;
        const compBreakdown = comps.map(c => {
          const marks = Number((marksMap[sub.id]?.[c.component_type_id]?.[stu.student_id]) ?? 0);
          const full = Number(c.full_marks) || 0, weight = Number(c.weight_percent) || 0;
          const pass = _passMarksRaw(c);
          subjectFinal += marks * weight / 100;
          subjectFullMarks += full * weight / 100;
          passNeeded += pass * weight / 100;
          if (marks < pass) gateFail = true;
          return { name: c.exam_component_types?.name || '', marks, full, weight, pass, counted: Math.round(marks * weight) / 100 };
        });
        const weightedPct = subjectFullMarks ? (subjectFinal / subjectFullMarks * 100) : 0;
        const subjectPass = ep.enforce_component_pass_gate ? !gateFail : subjectFinal >= passNeeded;
        if (!subjectPass) anyFail = true;
        total += subjectFinal;
        fullTotal += subjectFullMarks;
        breakdown.push({ subject: sub.name, components: compBreakdown, weighted_pct: Math.round(weightedPct * 100) / 100, subject_final: Math.round(subjectFinal * 100) / 100, subject_full_marks: subjectFullMarks, pass: subjectPass });
      });
      const pct = fullTotal ? (total / fullTotal) * 100 : 0;
      const grade = _gradeFor(scaleRows, pct);
      return {
        student_id: stu.student_id, student_name: stu.student_name, roll: stu.roll,
        total: Math.round(total * 100) / 100, percentage: Math.round(pct * 100) / 100,
        gpa: grade ? grade.gp : 0, letter_grade: anyFail ? 'F' : (grade ? grade.letter_grade : ''),
        pass: !anyFail, breakdown,
      };
    }).sort((a, b) => b.total - a.total).map((r, i) => ({ ...r, position: i + 1 }));

    return NextResponse.json({ result: 'success', results });
  }

  // ── Grade Setup (unchanged behavior, table moved to `exam` schema) ─────
  if (action === 'get_grade_scales') {
    const { category } = payload || {};
    const rows = await sbExam(`grade_scales?${category ? `category=eq.${encodeURIComponent(category)}&` : ''}select=*&order=min_mark.desc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', scales: rows });
  }
  if (action === 'save_grade_scale') {
    const { id, category, gp, min_mark, max_mark, letter_grade, label } = payload;
    if (gp === undefined || min_mark === undefined || max_mark === undefined || !letter_grade) return NextResponse.json({ result: 'error', message: 'GP, mark range, and letter grade required.' });
    const rowData = { category: category || 'default', gp: Number(gp), min_mark: Number(min_mark), max_mark: Number(max_mark), letter_grade, label: label || '' };
    const r = id
      ? await sbExam(`grade_scales?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
      : await sbExam('grade_scales', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'delete_grade_scale') {
    const r = await sbExam(`grade_scales?id=eq.${encodeURIComponent(payload.id)}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Board Exam Records (unchanged behavior, table moved to `exam` schema;
  // roster lookup stays against `student` — students_data didn't move) ────
  if (action === 'save_board_exam_record') {
    const { id, student_id, board_exam_type, registration_number, roll_number, academic_year } = payload;
    if (!student_id || !board_exam_type) return NextResponse.json({ result: 'error', message: 'Student and board exam type required.' });
    const rowData = { student_id, board_exam_type, registration_number: registration_number || null, roll_number: roll_number || null, academic_year: academic_year || null };
    const r = id
      ? await sbExam(`board_exam_records?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData)
      : await sbExam('board_exam_records', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'get_board_exam_records') {
    const { class: cls, section } = payload || {};
    let studentIds = null;
    if (cls) {
      const roster = await sb(`students_data?class=eq.${encodeURIComponent(cls)}${section ? `&section=eq.${encodeURIComponent(section)}` : ''}&select=student_id,student_name,roll`);
      if (!roster?.error) studentIds = roster;
    }
    const rows = await sbExam('board_exam_records?select=*');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    if (studentIds) {
      const idSet = new Set(studentIds.map(s => s.student_id));
      return NextResponse.json({ result: 'success', roster: studentIds, records: rows.filter(r => idSet.has(r.student_id)) });
    }
    return NextResponse.json({ result: 'success', roster: [], records: rows });
  }

  // ── HRM & Payroll ─────────────────────────────────────────────────────────
  // People-data (users_profile, family_details, faculty_attributes,
  // bank_accounts) already exists — this is payroll specifically, kept
  // separate from teacher_staff.bonus_penalty (performance eval, not salary).
  // NOTE: the old placeholder payroll system (salary_structures/
  // payroll_runs/payslips in the `teacher_staff` schema, and its
  // get_salary_structures/save_salary_structure/get_payroll_runs/
  // run_payroll/get_payslips/mark_payroll_paid actions) was removed here —
  // fully superseded by the dynamic Payroll Admin module (its own `payroll`
  // schema, app/api/payroll-admin/route.js). Confirmed zero client
  // references to any of those action names before removal. The three
  // now-orphaned tables still need dropping manually in Supabase.

  if (action === 'get_leave_types') {
    const rows = await sbTeacher('leave_types?select=*&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', types: rows });
  }
  if (action === 'save_leave_type') {
    const { name, days_allowed } = payload;
    if (!name) return NextResponse.json({ result: 'error', message: 'Name required.' });
    const r = await sbTeacher('leave_types', 'POST', { name, days_allowed: Number(days_allowed) || 0 });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'get_leave_requests') {
    const { status } = payload || {};
    const rows = await sbTeacher(`leave_requests?${status ? `status=eq.${encodeURIComponent(status)}&` : ''}select=*,leave_types(name)&order=created_at.desc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', requests: rows });
  }
  if (action === 'approve_leave_request') {
    const { id, status } = payload; // status: 'approved' | 'rejected'
    const r = await sbTeacher(`leave_requests?id=eq.${encodeURIComponent(id)}`, 'PATCH', { status });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  // ── Transport Mgmt (admin side only — live GPS stays in the standalone bus-
  // tracking app; this is routes/vehicles/pickup-points/fees administration) ──
  if (action === 'get_transport_routes') {
    const rows = await sb('transport_routes?select=*&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', routes: rows });
  }
  if (action === 'save_transport_route') {
    const { id, name, description, is_active } = payload;
    if (!name) return NextResponse.json({ result: 'error', message: 'Name required.' });
    const rowData = { name, description: description || '', is_active: is_active !== false };
    const r = id ? await sb(`transport_routes?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData) : await sb('transport_routes', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  if (action === 'get_transport_vehicles') {
    const rows = await sb('transport_vehicles?select=*&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', vehicles: rows });
  }
  if (action === 'save_transport_vehicle') {
    const { id, name, registration_no, capacity, driver_name, driver_phone, is_active } = payload;
    if (!name) return NextResponse.json({ result: 'error', message: 'Name required.' });
    const rowData = { name, registration_no: registration_no || '', capacity: Number(capacity) || null, driver_name: driver_name || '', driver_phone: driver_phone || '', is_active: is_active !== false };
    const r = id ? await sb(`transport_vehicles?id=eq.${encodeURIComponent(id)}`, 'PATCH', rowData) : await sb('transport_vehicles', 'POST', rowData);
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }

  if (action === 'get_pickup_points') {
    const rows = await sb('pickup_points?select=*&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', points: rows });
  }
  if (action === 'save_pickup_point') {
    const { name, landmark } = payload;
    if (!name) return NextResponse.json({ result: 'error', message: 'Name required.' });
    const r = await sb('pickup_points', 'POST', { name, landmark: landmark || '' });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'assign_route_pickup_point') {
    const { route_id, pickup_point_id, sequence_order } = payload;
    if (!route_id || !pickup_point_id) return NextResponse.json({ result: 'error', message: 'Route and pickup point required.' });
    const r = await sb('route_pickup_points', 'POST', { route_id, pickup_point_id, sequence_order: Number(sequence_order) || 0 });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'get_route_pickup_points') {
    const { route_id } = payload;
    const rows = await sb(`route_pickup_points?route_id=eq.${encodeURIComponent(route_id)}&select=*,pickup_points(name,landmark)&order=sequence_order.asc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', stops: rows });
  }

  if (action === 'assign_vehicle_to_route') {
    const { route_id, vehicle_id } = payload;
    if (!route_id || !vehicle_id) return NextResponse.json({ result: 'error', message: 'Route and vehicle required.' });
    const r = await sb('vehicle_assignments', 'POST', { route_id, vehicle_id });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'get_vehicle_assignments') {
    const rows = await sb('vehicle_assignments?select=*,transport_routes(name),transport_vehicles(name,registration_no)');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', assignments: rows });
  }

  if (action === 'get_transport_fee_master') {
    const rows = await sb('transport_fee_master?select=*,transport_routes(name)&order=name.asc');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', fees: rows });
  }
  if (action === 'save_transport_fee_master') {
    const { route_id, name, amount, collection_mode } = payload;
    if (!name || !amount) return NextResponse.json({ result: 'error', message: 'Name and amount required.' });
    const r = await sb('transport_fee_master', 'POST', { route_id: route_id || null, name, amount: Number(amount), collection_mode: collection_mode || 'Monthly' });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  // Mirrors generate_individual_fee from Fees & Dues (Phase 1) exactly, just
  // against transport_fee_master/student_transport_fees instead.
  if (action === 'generate_student_transport_fee') {
    const { student_id, transport_fee_master_id, academic_year, fee_month } = payload;
    if (!student_id || !transport_fee_master_id || !academic_year || !fee_month) return NextResponse.json({ result: 'error', message: 'All fields required.' });
    const feeRows = await sb(`transport_fee_master?id=eq.${encodeURIComponent(transport_fee_master_id)}&select=amount`);
    if (feeRows?.error || !feeRows.length) return NextResponse.json({ result: 'error', message: 'Transport fee not found.' });
    const amount = Number(feeRows[0].amount);
    const r = await sb('student_transport_fees', 'POST', { student_id, transport_fee_master_id, academic_year, fee_month, amount });
    if (r?.error) return NextResponse.json({ result: 'error', message: 'Already generated for this month, or: ' + r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'get_student_transport_fees') {
    const { student_id } = payload;
    if (!student_id) return NextResponse.json({ result: 'error', message: 'student_id required.' });
    const rows = await sb(`student_transport_fees?student_id=eq.${encodeURIComponent(student_id)}&select=*,transport_fee_master(name)&order=academic_year.desc,fee_month.desc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', fees: rows });
  }

  if (action === 'get_tab_data') {
    const { tab_name } = payload;
    // Not at risk today (comfortably under the 3000-row PostgREST cap for
    // every tab so far), but paginated anyway so a popular tab crossing that
    // line later doesn't silently start dropping submissions the same way
    // the students_data roster fetches above did.
    const rows = await sbAllRows(`portal_submissions?tab_name=eq.${encodeURIComponent(tab_name)}&order=submitted_at.asc`);
    if (rows?.error || !rows.length) return NextResponse.json({ headers: ['student_id'], rows: [] });

    // Column order follows the tab's configuration (profile include-fields first,
    // then the form fields as arranged in the builder). Extra keys found only in
    // older submissions are appended at the end so no data is ever hidden.
    const tabRow = await sb(`portal_tabs?tab_name=eq.${encodeURIComponent(tab_name)}`);
    const cfg = (!tabRow?.error && tabRow[0]) ? tabRow[0] : null;
    const ordered = ['student_id'];
    if (cfg) {
      try {
        JSON.parse(cfg.include_fields_json || '[]').forEach(k => { if (k && !ordered.includes(k)) ordered.push(k); });
      } catch {}
      try {
        JSON.parse(cfg.fields_json || '[]').forEach(f => {
          const k = f?.data_key || f?.id;
          if (k && f.type !== 'group_label' && !ordered.includes(k)) ordered.push(k);
        });
      } catch {}
    }
    const extras = new Set();
    rows.forEach(r => Object.keys(r.data || {}).forEach(k => { if (!ordered.includes(k)) extras.add(k); }));
    const headers = [...ordered, ...extras];
    const dataRows = rows.map(r => headers.map(h => h === 'student_id' ? r.student_id : (r.data?.[h] ?? '')));
    return NextResponse.json({ headers, rows: dataRows });
  }
  // Admin's own version of the "who filled it in / who hasn't" view a class
  // teacher gets automatically for their own class (see getMyClassTabTable
  // in exec/route.js, whose field-pruning/labeling logic this mirrors) --
  // scoped to the WHOLE roster instead of one class-teacher's class, since
  // an admin needs to check across the school. Class/section/group/shift
  // narrowing happens client-side against this one fetch (same pattern as
  // every other filter/sort control already built for this feature family)
  // rather than a param here, so toggling checkboxes needs no round-trip.
  if (action === 'get_tab_submission_status') {
    const { tab_name } = payload;
    if (!tab_name) return NextResponse.json({ result: 'error', message: 'Tab required.' });
    // Filterable columns are discovered the same way Assign Class Teacher's
    // dynamic combo picker does (get_class_sections above, CT_EXCLUDED_COLS)
    // — every real students_data column except identity/system/free-text
    // ones and per-student personal traits, so a school adding e.g. a new
    // "session" or "department" column shows up here automatically, with no
    // hardcoded list of "the columns that matter" to keep in sync.
    const headerRows = await sb('students_data?limit=1');
    if (headerRows?.error || !headerRows.length) return NextResponse.json({ result: 'error', message: 'No students found.' });
    const filterCols = Object.keys(headerRows[0]).filter(c => !CT_EXCLUDED_COLS.has(c));
    const [roster, subRows, tabRow] = await Promise.all([
      sbAllRows(`students_data?select=student_id,student_name,class,section,roll,gender,${filterCols.map(encodeURIComponent).join(',')}`),
      sbAllRows(`portal_submissions?tab_name=eq.${encodeURIComponent(tab_name)}&select=student_id,data`),
      sb(`portal_tabs?tab_name=eq.${encodeURIComponent(tab_name)}&select=fields_json`),
    ]);
    if (roster?.error) return NextResponse.json({ result: 'error', message: roster.error });
    const rosterArr = Array.isArray(roster) ? roster : [];
    const cfg = (!tabRow?.error && Array.isArray(tabRow) && tabRow[0]) ? tabRow[0] : null;
    let fields = [];
    try { fields = JSON.parse(cfg?.fields_json || '[]'); } catch {}
    let currentGroup = '';
    const dataFields = [];
    fields.forEach(f => {
      if (f.type === 'group_label') { currentGroup = f.label || ''; return; }
      if (f.data_key) dataFields.push({ ...f, _group: currentGroup });
    });
    const bareLabel = f => f.name || f.label || f.data_key;
    const subByStudent = {};
    (Array.isArray(subRows) ? subRows : []).forEach(s => { subByStudent[s.student_id] = s.data || {}; });
    const usedFields = dataFields.filter(f => rosterArr.some(s => {
      const v = (subByStudent[s.student_id] || {})[f.data_key];
      return v !== undefined && v !== null && v !== '';
    }));
    const labelCounts = {};
    usedFields.forEach(f => { const l = bareLabel(f); labelCounts[l] = (labelCounts[l] || 0) + 1; });
    const labelFor = f => (labelCounts[bareLabel(f)] > 1 && f._group) ? `${f._group}: ${bareLabel(f)}` : bareLabel(f);
    const headers = ['Roll', 'Name', 'Class', 'Section', ...usedFields.map(labelFor)];
    const dataRows2 = rosterArr.map(s => {
      const data = subByStudent[s.student_id] || {};
      return [s.roll || '', s.student_name || '', s.class || '', s.section || '', ...usedFields.map(f => data[f.data_key] ?? '')];
    });
    const sortMeta = rosterArr.map(s => {
      const meta = { roll: s.roll, student_name: s.student_name, class: s.class || '', section: s.section || '', gender: s.gender };
      filterCols.forEach(c => { meta[c] = s[c] || 'None'; });
      return meta;
    });
    const filled = rosterArr.map(s => subByStudent.hasOwnProperty(s.student_id));
    return NextResponse.json({ result: 'success', headers, rows: dataRows2, sort_meta: sortMeta, filled, filter_cols: filterCols });
  }
  if (action === 'get_student_data_headers') {
    const rows = await sb('students_data?limit=1');
    if (!rows?.error && rows.length) return NextResponse.json(Object.keys(rows[0]));
    return NextResponse.json(['student_id', 'student_name', 'class', 'section', 'roll']);
  }
  // Full roster, every column — backs the Students screen's Advanced
  // Filters panel, which needs to build per-column operator lists (and
  // "is any of" chip values) from the REAL data rather than a fixed field
  // list, then filter entirely client-side. Admin-only (not in
  // VIEWER_SAFE_ACTIONS) since an all-column, all-row dump bypasses the
  // field/row restrictions a category-viewer grant is supposed to enforce.
  if (action === 'get_students_full_for_filter') {
    const rows = await sbAllRows('students_data?select=*');
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', rows });
  }

  // ── Search / bulk-update / category download — editor (full-admin) path.
  // The viewer-only equivalents of search_students and
  // download_students_by_category live earlier, right after the access
  // gate, and return before execution ever reaches here. ──────────────────
  if (action === 'search_students') {
    const { student_id, student_name, class: cls, section, roll, group, student_category } = payload || {};
    // student_category rides in through extraFilter rather than becoming
    // another named clause — _searchStudents already handles arbitrary
    // column IN-filters, and this keeps its signature from growing a
    // parameter per students_data column.
    const extra = student_category ? { student_category: [student_category] } : null;
    const rows = await _searchStudents({ student_id, student_name, class: cls, section, roll, group }, null, extra);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', rows });
  }
  // Yearly promotion lists. The plan is always worked out here again from the
  // uploaded sheets; the screen only says which rows were ticked.
  if (action === 'preview_promotion' || action === 'apply_promotion') {
    const read = readSheets(payload?.sheets);
    const year = String(payload?.year || read.year || '').trim();
    if (!read.entries.length) return NextResponse.json({ result: 'error', message: read.problems[0] || 'No students found in these files.' });
    if (!/^20\d\d$/.test(year)) return NextResponse.json({ result: 'error', message: 'The files do not agree on the new year. Type it in the New year box.' });
    const students = await sbAllRows('students_data?select=student_id,student_name,class,group,section,roll,session&order=student_id.asc');
    if (students?.error) return NextResponse.json({ result: 'error', message: 'Could not read the students.' });
    const plan = planPromotion(read.entries, students, year);
    if (action === 'preview_promotion') return NextResponse.json({ result: 'success', year, problems: read.problems, ...plan });
    const picked = new Set((Array.isArray(payload?.ids) ? payload.ids : []).map(String));
    const rows = plan.rows.filter(r => picked.has(r.sid) && (r.status === 'ready' || r.status === 'check'))
      .map(r => ({ sid: r.sid, class: r.to.class, group: r.to.group, section: r.to.section, roll: r.to.roll, session: r.to.session }));
    if (!rows.length) return NextResponse.json({ result: 'error', message: 'Nothing is ticked.' });
    const files = [...new Set(payload.sheets.map(x => String(x.file || '')))].join(', ').slice(0, 500);
    const r = await sb('rpc/apply_promotion', 'POST', { p_by: String(user_id), p_year: year, p_files: files, p_rows: rows }, { Prefer: 'return=representation' });
    if (r?.error) return NextResponse.json({ result: 'error', message: 'Nothing was changed. ' + r.error });
    return NextResponse.json({ result: 'success', updated: r?.updated ?? rows.length });
  }
  if (action === 'list_promotions') {
    const rows = await sb('promotion_batches?select=id,session,files,created_by,created_at,undone_at,promotion_changes(count)&order=id.desc&limit=20');
    if (rows?.error) return NextResponse.json({ result: 'error', message: 'Promotion is not set up in the database yet.' });
    const ids = [...new Set(rows.map(b => b.created_by))];
    const people = ids.length ? await sbTeacher(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`) : [];
    const names = new Map((Array.isArray(people) ? people : []).map(p => [p.teacher_id, p.full_name]));
    return NextResponse.json({ result: 'success', batches: rows.map(b => ({ ...b, created_by: names.get(b.created_by) || b.created_by, students: b.promotion_changes?.[0]?.count || 0, promotion_changes: undefined })) });
  }
  if (action === 'undo_promotion') {
    const id = Number(payload?.batch);
    if (!Number.isInteger(id)) return NextResponse.json({ result: 'error', message: 'Which promotion?' });
    const r = await sb('rpc/undo_promotion', 'POST', { p_batch: id, p_by: String(user_id) }, { Prefer: 'return=representation' });
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success', ...r });
  }

  if (action === 'bulk_update_students') {
    const { student_ids, updates } = payload;
    const ids = Array.isArray(student_ids) ? [...new Set(student_ids.map(s => String(s || '').trim()).filter(Boolean))] : [];
    if (!ids.length) return NextResponse.json({ result: 'error', message: 'Select at least one student.' });

    const rawUpdates = (updates && typeof updates === 'object') ? updates : {};
    const newStudentId = String(rawUpdates.student_id || '').trim();
    const cleanUpdates = Object.fromEntries(
      Object.entries(rawUpdates).filter(([k, v]) => k !== 'student_id' && k !== 'id' && v !== '' && v !== null && v !== undefined)
    );

    // Renaming the Student ID itself is a separate, atomic operation (cascades
    // across every table that references it — see student.rename_student_id)
    // and only makes sense for exactly one student at a time.
    let targetIds = ids;
    if (newStudentId && newStudentId !== ids[0]) {
      if (ids.length !== 1) return NextResponse.json({ result: 'error', message: 'Select exactly one student to change their Student ID.' });
      const renameRes = await sb('rpc/rename_student_id', 'POST', { p_old_id: ids[0], p_new_id: newStudentId });
      if (renameRes?.error) {
        let msg = 'Could not change Student ID.';
        try { const e = JSON.parse(renameRes.error); msg = e.code === '23505' ? `Student ID "${newStudentId}" is already in use by another student.` : (e.message || msg); } catch {}
        return NextResponse.json({ result: 'error', message: msg });
      }
      targetIds = [newStudentId];
    }

    if (!Object.keys(cleanUpdates).length) {
      return NextResponse.json({ result: 'success', updated: newStudentId ? 1 : 0, errors: [] });
    }
    // students_data's UPDATE trigger writes to student.edit_history automatically — no extra audit code needed here.
    const { updated, errors } = await _bulkPatchStudents(targetIds, cleanUpdates);
    return NextResponse.json({ result: errors.length ? 'partial' : 'success', updated, errors });
  }
  if (action === 'preview_rename_student_id_impact') {
    const { student_id } = payload || {};
    if (!student_id) return NextResponse.json({ result: 'error', message: 'Student ID required.' });
    const impact = await sb('rpc/preview_rename_student_id_impact', 'POST', { p_old_id: student_id });
    if (impact?.error) return NextResponse.json({ result: 'error', message: 'Could not check impact.' });
    return NextResponse.json({ result: 'success', impact: impact || {} });
  }
  if (action === 'create_student') {
    const { student_id, ...fields } = payload || {};
    let cleanId = String(student_id || '').trim();
    const cleanFields = Object.fromEntries(Object.entries(fields).filter(([k, v]) => k !== 'id' && v !== '' && v !== null && v !== undefined));
    if (!cleanId) {
      // a newly admitted student: make the ID from class, version, category and admitted session
      const made = await _newStudentIds([{ line: 1, ...cleanFields }]);
      if (made.error) return NextResponse.json({ result: 'error', message: made.error });
      if (!made.assigned.length) return NextResponse.json({ result: 'error', message: made.problems[0].replace(/^Row 1/, 'No ID made') });
      const { line, student_id: newId, ...filled } = made.assigned[0];
      cleanId = newId;
      Object.assign(cleanFields, filled);
    }
    const r = await sb('students_data', 'POST', { student_id: cleanId, ...cleanFields });
    if (r?.error) {
      let msg = 'Could not create student.';
      try { const e = JSON.parse(r.error); msg = e.code === '23505' ? `Student ID "${cleanId}" already exists.` : (e.message || msg); } catch {}
      return NextResponse.json({ result: 'error', message: msg });
    }
    return NextResponse.json({ result: 'success', student_id: cleanId });
  }
  if (action === 'download_students_by_category') {
    const { category_name, student_id, class: cls, section, roll, group, extra_columns, extra_filter } = payload || {};
    if (!category_name) return NextResponse.json({ result: 'error', message: 'Category required.' });
    let cleanExtraFilter = null;
    if (extra_filter && typeof extra_filter === 'object') {
      const entries = Object.entries(extra_filter).filter(([, v]) => Array.isArray(v) && v.length);
      if (entries.length) cleanExtraFilter = Object.fromEntries(entries);
    }
    const out = await _downloadByCategory(category_name, { student_id, class: cls, section, roll, group }, cleanExtraFilter, extra_columns);
    return NextResponse.json(out);
  }

  // ── Profile: editable fields + promote/unpromote tabs ──────────────────
  if (action === 'get_editable_fields') {
    const setRows = await sb('portal_settings?key=eq.editable_profile_fields');
    let fields = [];
    try { fields = JSON.parse((setRows && !setRows.error && setRows[0]?.value) || '[]'); } catch (_) {}
    return NextResponse.json({ fields: Array.isArray(fields) ? fields : [] });
  }
  if (action === 'save_editable_fields') {
    const fields = Array.isArray(payload.fields) ? payload.fields : [];
    const r = await psSave('editable_profile_fields', JSON.stringify(fields));
    if (!r.ok) return NextResponse.json({ result: 'error', message: r.message });
    return NextResponse.json({ result: 'success' });
  }

  // ── House colors — same student.portal_settings row ccpc-students' own
  // Setup page reads/writes (house_colors key); this app's Setup is a
  // second front end over the identical cross-app-shared tables, same
  // pattern as get_editable_fields/save_editable_fields right above.
  if (action === 'get_house_values') {
    const rows = await sb('students_data?select=house&limit=10000');
    const values = new Set();
    (Array.isArray(rows) ? rows : []).forEach(r => { const h = String(r.house || '').trim(); if (h) values.add(h); });
    return NextResponse.json({ values: Array.from(values).sort() });
  }
  if (action === 'get_house_colors') {
    const rows = await sb('portal_settings?key=eq.house_colors');
    let colors = {};
    try { colors = JSON.parse((rows && !rows.error && rows[0]?.value) || '{}'); } catch (_) {}
    return NextResponse.json({ result: 'success', colors: (colors && typeof colors === 'object' && !Array.isArray(colors)) ? colors : {} });
  }
  if (action === 'save_house_colors') {
    const colors = payload.colors;
    if (!colors || typeof colors !== 'object' || Array.isArray(colors)) {
      return NextResponse.json({ result: 'error', message: 'colors must be an object.' });
    }
    const clean = {};
    Object.entries(colors).forEach(([house, color]) => {
      const h = String(house || '').trim();
      const c = String(color || '').trim();
      if (h && /^#[0-9a-fA-F]{6}$/.test(c)) clean[h] = c;
    });
    const r = await psSave('house_colors', JSON.stringify(clean));
    if (!r.ok) return NextResponse.json({ result: 'error', message: r.message });
    return NextResponse.json({ result: 'success' });
  }

  // ── SMS Export — named Message Templates, same portal_settings JSON-row
  // pattern as house_colors/editable_profile_fields right above. Shared
  // across every admin using SMS Export (not per-browser like the earlier
  // localStorage-only draft it replaces).
  if (action === 'get_sms_export_templates') {
    const rows = await sb('portal_settings?key=eq.sms_export_templates');
    let templates = [];
    try { templates = JSON.parse((rows && !rows.error && rows[0]?.value) || '[]'); } catch (_) {}
    return NextResponse.json({ result: 'success', templates: Array.isArray(templates) ? templates : [] });
  }
  if (action === 'save_sms_export_templates') {
    const templates = Array.isArray(payload.templates) ? payload.templates : null;
    if (!templates) return NextResponse.json({ result: 'error', message: 'templates must be an array.' });
    const clean = templates
      .map(t => ({ id: String(t?.id || '').trim(), name: String(t?.name || '').trim(), body: String(t?.body || '') }))
      .filter(t => t.id && t.name);
    const r = await psSave('sms_export_templates', JSON.stringify(clean));
    if (!r.ok) return NextResponse.json({ result: 'error', message: r.message });
    return NextResponse.json({ result: 'success', templates: clean });
  }

  if (action === 'get_profile_sections') {
    const rows = await sb('portal_settings?key=eq.profile_sections');
    let sections = [];
    try { sections = JSON.parse((rows && !rows.error && rows[0]?.value) || '[]'); } catch (_) {}
    return NextResponse.json({ sections: Array.isArray(sections) ? sections : [] });
  }
  if (action === 'promote_tab_to_profile') {
    const { tab_name } = payload;
    if (!tab_name) return NextResponse.json({ result: 'error', message: 'tab_name required.' });
    const tabRows = await sb(`portal_tabs?tab_name=eq.${encodeURIComponent(tab_name)}`);
    if (tabRows?.error || !tabRows.length) return NextResponse.json({ result: 'error', message: 'Tab not found.' });
    let fields = [];
    try { fields = JSON.parse(tabRows[0].fields_json || '[]'); } catch (_) {}
    const valid = /^[a-z][a-z0-9_]{0,62}$/;
    const inputFields = fields.filter(f => f.type !== 'group_label' && f.data_key && valid.test(f.data_key));
    const cols = inputFields.map(f => f.data_key);
    if (cols.length === 0) return NextResponse.json({ result: 'error', message: 'No valid fields to add.' });

    const addRes = await sb('rpc/add_profile_columns', 'POST', { cols });
    if (addRes?.error) return NextResponse.json({ result: 'error', message: 'Could not add columns: ' + (addRes.error.message || addRes.error) });
    const syncRes = await sb('rpc/sync_tab_to_columns', 'POST', { p_tab: tab_name, keys: cols });
    if (syncRes?.error) return NextResponse.json({ result: 'error', message: 'Columns added but backfill failed: ' + (syncRes.error.message || syncRes.error) });

    const secRows = await sb('portal_settings?key=eq.profile_sections');
    let sections = [];
    try { sections = JSON.parse((secRows && !secRows.error && secRows[0]?.value) || '[]'); } catch (_) {}
    const fieldMeta = inputFields.map(f => ({ data_key: f.data_key, label: f.name || f.data_key, type: f.type || 'text', options: f.options || [], show_if: f.show_if || null }));
    const title = tab_name.charAt(0).toUpperCase() + tab_name.slice(1).replace(/_/g, ' ');
    sections = (Array.isArray(sections) ? sections : []).filter(s => s.tab_name !== tab_name);
    sections.push({ tab_name, title, fields: fieldMeta });
    const secSave = await psSave('profile_sections', JSON.stringify(sections));
    if (!secSave.ok) return NextResponse.json({ result: 'error', message: 'Columns added but profile section save failed: ' + secSave.message });

    return NextResponse.json({ result: 'success', added: cols.length, columns: cols });
  }
  if (action === 'unpromote_tab_from_profile') {
    const { tab_name } = payload;
    if (!tab_name) return NextResponse.json({ result: 'error', message: 'tab_name required.' });
    const secRows = await sb('portal_settings?key=eq.profile_sections');
    let sections = [];
    try { sections = JSON.parse((secRows && !secRows.error && secRows[0]?.value) || '[]'); } catch (_) {}
    sections = (Array.isArray(sections) ? sections : []).filter(s => s.tab_name !== tab_name);
    const r = await psSave('profile_sections', JSON.stringify(sections));
    if (!r.ok) return NextResponse.json({ result: 'error', message: r.message });
    return NextResponse.json({ result: 'success' });
  }

  // ── Bulk import students ─────────────────────────────────────────────────
  // ── Previous class records, from the yearly tabulation sheets ──
  if (action === 'preview_class_records' || action === 'save_class_records') {
    const session = String(payload.session || '').trim(), klass = String(payload.class || '').trim();
    if (!/^20\d\d(-20\d\d)?$/.test(session)) return NextResponse.json({ result: 'error', message: 'Enter the session year, for example 2026.' });
    if (!klass) return NextResponse.json({ result: 'error', message: 'Choose the class of this sheet.' });
    const exam = ['Half Yearly', 'Yearly'].includes(payload.exam) ? payload.exam : '';   // Aggregated is made by the software
    if (!exam) return NextResponse.json({ result: 'error', message: 'Choose the exam of this sheet.' });
    if (!Array.isArray(payload.rows) || payload.rows.length > 3000) return NextResponse.json({ result: 'error', message: 'The sheet is empty or too large.' });
    const { students, problems, error } = parseTabulation(payload.rows);
    if (error) return NextResponse.json({ result: 'error', message: error });
    if (!students.length) return NextResponse.json({ result: 'error', message: 'No students in this sheet.' });
    const now = new Map(), saved = new Map();
    for (let i = 0; i < students.length; i += 200) {
      const ids = students.slice(i, i + 200).map(s => encodeURIComponent(s.student_id)).join(',');
      const [a, b] = await Promise.all([
        sb(`students_data?student_id=in.(${ids})&select=student_id,student_name,class,section,roll,version`),
        sb(`class_records?session=eq.${encodeURIComponent(session)}&exam=eq.${encodeURIComponent(exam)}&student_id=in.(${ids})&select=student_id,class`),
      ]);
      if (a?.error || b?.error) return NextResponse.json({ result: 'error', message: a?.error || b?.error });
      a.forEach(r => now.set(String(r.student_id), r)); b.forEach(r => saved.set(String(r.student_id), r));
    }
    const versionOfStudent = s => versionFromId(s.student_id, now.get(s.student_id)?.version);
    if (action === 'preview_class_records') {
      const brief = s => ({ student_id: s.student_id, name: s.name, section: s.section, roll: s.roll });
      const otherClass = students.filter(s => saved.has(s.student_id) && saved.get(s.student_id).class !== klass);
      return NextResponse.json({
        result: 'success', total: students.length, problems,
        versions: ['Bangla', 'English', ''].map(v => ({ version: v, count: students.filter(s => versionOfStudent(s) === v).length })).filter(v => v.count),
        versionDiffers: students.filter(s => now.get(s.student_id)?.version && now.get(s.student_id).version !== versionOfStudent(s)).map(brief),
        sections: [...new Set(students.map(s => s.section))].sort().map(x => ({ section: x, count: students.filter(s => s.section === x).length })),
        unknown: students.filter(s => !now.has(s.student_id)).map(brief),
        noMarks: students.filter(s => !s.total).map(brief),
        replaces: students.filter(s => saved.has(s.student_id)).length,
        otherClass: otherClass.map(s => ({ ...brief(s), saved_class: saved.get(s.student_id).class })),
        sample: students.slice(0, 5).map(s => ({ ...brief(s), total: s.total, gpa: s.gpa, grade: s.grade, subjects: s.subjects.length })),
      });
    }
    const at = new Date().toISOString();
    const rows = students.map(s => ({ ...s, session, exam, class: klass, version: versionOfStudent(s), source_file: String(payload.file || '').slice(0, 200), uploaded_by: String(user_id), uploaded_at: at }));
    for (let i = 0; i < rows.length; i += 200) {
      const r = await sb('class_records?on_conflict=session,exam,student_id', 'POST', rows.slice(i, i + 200), { Prefer: 'resolution=merge-duplicates,return=minimal' });
      if (r?.error) return NextResponse.json({ result: 'error', message: `Saved ${i} of ${rows.length}, then: ${r.error}` });
    }
    return NextResponse.json({ result: 'success', saved: rows.length });
  }
  // Aggregated = Half Yearly + Yearly, for the whole class (both versions rank together).
  if (action === 'preview_aggregate' || action === 'save_aggregate') {
    const session = String(payload.session || '').trim(), klass = String(payload.class || '').trim();
    if (!session || !klass) return NextResponse.json({ result: 'error', message: 'Choose the year and the class.' });
    const where = `session=eq.${encodeURIComponent(session)}&class=eq.${encodeURIComponent(klass)}`;
    const all = [];
    for (let from = 0; ; from += 1000) {
      const page = await sb(`class_records?${where}&exam=in.(%22Half%20Yearly%22,Yearly)&order=id.asc&limit=1000&offset=${from}`);
      if (page?.error) return NextResponse.json({ result: 'error', message: page.error });
      all.push(...page);
      if (page.length < 1000) break;
    }
    const half = all.filter(r => r.exam === 'Half Yearly'), yearly = all.filter(r => r.exam === 'Yearly');
    if (!half.length || !yearly.length) return NextResponse.json({ result: 'error', message: `Save the ${!half.length ? 'Half Yearly' : 'Yearly'} result of Class ${klass} ${session} first.` });
    const scales = await sbExam('grade_scales?category=eq.default&select=*');
    if (scales?.error || !scales.length) return NextResponse.json({ result: 'error', message: 'Set up the grade scale first (Grade Setup).' });
    const chosen = new Map((Array.isArray(payload.subjects) ? payload.subjects : []).map(s => [String(s.title), s]));
    const subjects = aggregateSubjects(all).map(s => ({ ...s, full: Number(chosen.get(s.title)?.full) || s.full, counted: chosen.has(s.title) ? !!chosen.get(s.title).counted : s.counted }));
    const made = aggregateRecords({ half, yearly, subjects, scales });
    if (action === 'preview_aggregate') {
      return NextResponse.json({
        result: 'success', subjects, total: made.students.length, half: half.length, yearly: yearly.length,
        passed: made.students.filter(s => s.gpa > 0).length, halfOnly: made.halfOnly, yearlyOnly: made.yearlyOnly,
      });
    }
    const version = new Map(all.map(r => [String(r.student_id), r.version]));
    const at = new Date().toISOString();
    const rows = made.students.map(s => ({ ...s, session, exam: 'Aggregated', class: klass, version: version.get(s.student_id) || '', source_file: 'Made from Half Yearly and Yearly', uploaded_by: String(user_id), uploaded_at: at }));
    const old = await sb(`class_records?${where}&exam=eq.Aggregated`, 'DELETE');
    if (old?.error) return NextResponse.json({ result: 'error', message: old.error });
    for (let i = 0; i < rows.length; i += 200) {
      const r = await sb('class_records', 'POST', rows.slice(i, i + 200), { Prefer: 'return=minimal' });
      if (r?.error) return NextResponse.json({ result: 'error', message: `Saved ${i} of ${rows.length}, then: ${r.error}. Press Save again.` });
    }
    return NextResponse.json({ result: 'success', saved: rows.length });
  }
  if (action === 'list_class_records') {
    const sets = new Map();
    for (let from = 0; ; from += 1000) {
      const page = await sb(`class_records?select=session,exam,class,version,source_file,uploaded_at&order=id.asc&limit=1000&offset=${from}`);
      if (page?.error) return NextResponse.json({ result: 'error', message: page.error });
      page.forEach(r => { const k = [r.session, r.exam, r.class, r.version].join('|'), x = sets.get(k) || { session: r.session, exam: r.exam, class: r.class, version: r.version, count: 0, file: r.source_file, at: r.uploaded_at }; x.count++; sets.set(k, x); });
      if (page.length < 1000) break;
    }
    return NextResponse.json({ result: 'success', sets: [...sets.values()].sort((a, b) => b.session.localeCompare(a.session) || String(b.at).localeCompare(String(a.at))) });
  }
  if (action === 'export_class_records' || action === 'delete_class_records') {
    const { session, exam, class: klass, version } = payload;
    if (!session || !exam || !klass) return NextResponse.json({ result: 'error', message: 'Session, exam and class are required.' });
    const where = `session=eq.${encodeURIComponent(session)}&exam=eq.${encodeURIComponent(exam)}&class=eq.${encodeURIComponent(klass)}&version=eq.${encodeURIComponent(version || '')}`;
    if (action === 'export_class_records') {
      const all = [];
      for (let from = 0; ; from += 1000) {
        const page = await sb(`class_records?${where}&order=id.asc&limit=1000&offset=${from}`);
        if (page?.error) return NextResponse.json({ result: 'error', message: page.error });
        all.push(...page);
        if (page.length < 1000) break;
      }
      if (!all.length) return NextResponse.json({ result: 'error', message: 'Nothing saved for this choice.' });
      return NextResponse.json({ result: 'success', sheets: [{ name: 'Sheet1', ...tabulationSheet(all) }] });
    }
    const r = await sb(`class_records?${where}`, 'DELETE');
    if (r?.error) return NextResponse.json({ result: 'error', message: r.error });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'find_class_records') {
    const id = String(payload.student_id || '').trim();
    if (!id) return NextResponse.json({ result: 'error', message: 'Enter a student ID.' });
    const rows = await sb(`class_records?student_id=eq.${encodeURIComponent(id)}&order=session.desc`);
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', records: rows });
  }
  if (action === 'preview_bulk_import') {
    const ids = Array.isArray(payload.student_ids) ? [...new Set(payload.student_ids.map(String).filter(Boolean))] : [];
    if (ids.length === 0) return NextResponse.json({ result: 'error', message: 'No Student IDs found in the mapped file.' });
    const existing = new Set();
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const rows = await sb(`students_data?student_id=in.(${chunk.map(encodeURIComponent).join(',')})&select=student_id`);
      if (!rows?.error) rows.forEach(r => existing.add(String(r.student_id)));
    }
    return NextResponse.json({
      result: 'success',
      totalCount: ids.length,
      existingCount: existing.size,
      newCount: ids.length - existing.size,
    });
  }
  if (action === 'preview_new_ids') {
    const rows = Array.isArray(payload.rows) ? payload.rows : [];
    if (rows.length > 3000) return NextResponse.json({ result: 'error', message: 'Too many rows at once.' });
    const made = await _newStudentIds(_rowsWithoutId(rows, payload.session));
    if (made.error) return NextResponse.json({ result: 'error', message: made.error });
    return NextResponse.json({ result: 'success', problems: made.problems, assigned: made.assigned.map(s => ({ line: s.line, student_id: s.student_id, name: s.student_name, class: s.class })) });
  }
  if (action === 'bulk_import_new_students') {
    let rows = Array.isArray(payload.rows) ? payload.rows : [];
    const updateExisting = !!payload.update_existing;
    if (rows.length === 0) return NextResponse.json({ result: 'error', message: 'No rows to import.' });

    const schemaRows = await sb('students_data?limit=1');
    if (schemaRows?.error || !schemaRows.length) return NextResponse.json({ result: 'error', message: 'Could not read student schema.' });
    const allowedCols = new Set(Object.keys(schemaRows[0]).filter(c => c !== 'id'));

    let generated = [], idProblems = [];
    if (payload.generate_ids) {
      const made = await _newStudentIds(_rowsWithoutId(rows, payload.session));
      if (made.error) return NextResponse.json({ result: 'error', message: made.error });
      generated = made.assigned; idProblems = made.problems;
      const byLine = new Map(made.assigned.map(({ line, ...s }) => [line, s]));
      rows = rows.map((r, i) => byLine.get(i + 2) || r);
    }

    let skippedMissingId = 0;
    const seenInFile = new Set();
    let skippedDuplicateInFile = 0;
    const clean = [];
    for (const row of rows) {
      const sid = String(row.student_id || '').trim();
      if (!sid) { skippedMissingId++; continue; }
      if (seenInFile.has(sid)) { skippedDuplicateInFile++; continue; }
      seenInFile.add(sid);
      const cleanRow = {};
      for (const [k, v] of Object.entries(row)) {
        if (allowedCols.has(k) && v !== '' && v !== null && v !== undefined) cleanRow[k] = v;
      }
      cleanRow.student_id = sid;
      clean.push(cleanRow);
    }

    const ids = clean.map(r => r.student_id);
    const existing = new Set();
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const existRows = await sb(`students_data?student_id=in.(${chunk.map(encodeURIComponent).join(',')})&select=student_id`);
      if (!existRows?.error) existRows.forEach(r => existing.add(String(r.student_id)));
    }
    const toInsert = clean.filter(r => !existing.has(r.student_id));
    const toUpdate = updateExisting ? clean.filter(r => existing.has(r.student_id)) : [];

    let inserted = 0;
    const insertErrors = [];
    // PostgREST wants every row of one insert to have the same columns
    const shapes = new Map();
    toInsert.forEach(r => { const k = Object.keys(r).sort().join(); (shapes.get(k) || shapes.set(k, []).get(k)).push(r); });
    const chunks = [...shapes.values()].flatMap(g => Array.from({ length: Math.ceil(g.length / 200) }, (_, i) => g.slice(i * 200, i * 200 + 200)));
    for (const chunk of chunks) {
      const res = await sb('students_data', 'POST', chunk);
      if (res?.error) insertErrors.push(res.error);
      else inserted += chunk.length;
    }

    let updated = 0;
    const updateErrors = [];
    for (let i = 0; i < toUpdate.length; i += 20) {
      const chunk = toUpdate.slice(i, i + 20);
      const results = await Promise.all(chunk.map(row => {
        const { student_id, ...fields } = row;
        if (Object.keys(fields).length === 0) return Promise.resolve({ skipped: true });
        return sb(`students_data?student_id=eq.${encodeURIComponent(student_id)}`, 'PATCH', fields);
      }));
      results.forEach(r => { if (r?.error) updateErrors.push(r.error); else if (!r?.skipped) updated++; });
    }

    return NextResponse.json({
      result: (insertErrors.length || updateErrors.length) ? 'partial' : 'success',
      inserted, updated,
      skipped_existing: updateExisting ? 0 : existing.size,
      skipped_missing_id: skippedMissingId,
      generated: generated.filter(g => toInsert.some(r => r.student_id === g.student_id)).map(g => ({ student_id: g.student_id, name: g.student_name, class: g.class })),
      id_problems: idProblems,
      skipped_duplicate_in_file: skippedDuplicateInFile,
      errors: [...insertErrors, ...updateErrors],
    });
  }

  // ── Tracking config: GP credentials + bus/place registry ────────────────
  if (action === 'get_tracking_config') {
    const rows = await sb('portal_settings?key=in.(bus_registry,place_registry,gp_credentials)');
    if (rows?.error) return NextResponse.json({});
    const map = {};
    rows.forEach(r => { map[r.key] = r.value; });
    const creds = map.gp_credentials || {};
    // This action is now open to any staff account (STAFF_OPEN_ACTIONS) so
    // the live bus map works for everyone — but the credentials themselves
    // (including the raw api_key, previously returned unmasked here) stay
    // Super-Admin-only. Everyone else gets the bus/place registries only.
    const credentials = _isSuperAdmin(user_id)
      ? { username: creds.username || '', password: creds.password ? '********' : '', environment: creds.environment || 'production', apiKey: creds.api_key || '' }
      : { username: '', password: '', environment: creds.environment || 'production', apiKey: '' };
    return NextResponse.json({
      busRegistry:   (map.bus_registry   || []).map(r => [r.name, r.plate_number || '', r.imei]),
      placeRegistry: (map.place_registry || []).map(r => [r.name, r.coords, r.radius]),
      credentials,
    });
  }
  if (action === 'save_bus_registry') {
    const value = (payload.rows || []).map(r => ({ name: r[0], plate_number: r[1], imei: r[2] }));
    const r = await psSave('bus_registry', value);
    if (!r.ok) return NextResponse.json({ result: 'error', message: r.message });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'save_place_registry') {
    const value = (payload.rows || []).map(r => ({ name: r[0], coords: r[1], radius: r[2] }));
    const r = await psSave('place_registry', value);
    if (!r.ok) return NextResponse.json({ result: 'error', message: r.message });
    return NextResponse.json({ result: 'success' });
  }
  if (action === 'set_gp_credentials') {
    const { username, password, channel, environment, apiKey } = payload;
    const existing = await sb('portal_settings?key=eq.gp_credentials');
    const prevPass = (!existing?.error && existing[0]) ? existing[0].value?.password || '' : '';
    const pass = (password === '********' || !password) ? prevPass : password;
    const api_key = apiKey || (username && pass ? btoa(`${username}:${pass}`) : '');
    const value = { username, password: pass, channel: channel || 'ALOEXT', environment: environment || 'production', api_key };
    const r = await psSave('gp_credentials', value);
    if (!r.ok) return NextResponse.json({ result: 'error', message: r.message });
    return NextResponse.json({ result: 'success', message: `Credentials updated. Environment: ${(environment || 'production').toUpperCase()}` });
  }
  if (action === 'test_gp_connection') {
    try {
      const rows = await sb('portal_settings?key=eq.gp_credentials');
      const settings = (!rows?.error && rows[0]) ? rows[0].value : {};
      await getGPToken(settings);
      return NextResponse.json({ result: 'success', message: 'Connection verified. Token received.' });
    } catch (e) {
      return NextResponse.json({ result: 'error', message: e.message });
    }
  }
  // get_bus_data: not admin-exclusive (the student-facing bus tracker uses it
  // too), but showAdminPanel()'s own "Bus Tracker" nav pane calls
  // BusTracking.initBusMap() -> this same action, so the ported console needs
  // it too or that pane silently shows nothing.
  if (action === 'get_bus_data') {
    try {
      const [{ count: trackers, watchers }, rows] = await Promise.all([
        _trackPresence(payload.tracker_id, payload.label),
        sb('portal_settings?key=in.(gp_credentials,bus_registry)'),
      ]);
      if (rows?.error) return NextResponse.json({ result: 'error', message: 'Settings not found.' });
      const sm = {};
      rows.forEach(r => { sm[r.key] = r.value; });
      const creds = sm.gp_credentials || {};
      const busRegistry = sm.bus_registry || [];
      if (!busRegistry.length) return NextResponse.json({ result: 'success', data: [], trackers, watchers, dataAge: 0 });

      const items = await _getCachedBusLocations(creds, busRegistry.map(b => String(b.imei)));
      const dataMap = {};
      items.forEach(d => { dataMap[d.imei] = d; });

      const buses = busRegistry.map(b => {
        const d = dataMap[b.imei] || {};
        const spd = parseFloat(d.speed || 0);
        return {
          name: b.name, imei: b.imei,
          lat: parseFloat(d.latitude || 0),
          lng: parseFloat(d.longitude || 0),
          speed: String(Math.round(spd)), isMoving: spd > 2,
          engine: !!d.engineStatus,
          address: d.address || 'Unknown location',
          time: d.locationTime || '',
          heading: d.heading || 0,
        };
      });

      return NextResponse.json({ result: 'success', data: buses, trackers, watchers, dataAge: 0 });
    } catch (e) {
      return NextResponse.json({ result: 'error', message: e.message });
    }
  }

  // Admin-only: the route a bus actually drove on one day, plotted from
  // student.bus_location_history — the same table the background poller
  // (ccpc-students /api/bus-log) already writes a point to every time a
  // bus moves >20m, so this needs no separate "journey" storage of its
  // own. That table only keeps a rolling 3 days (see the poller's own
  // cleanup), so `date` outside that window will just come back empty.
  if (action === 'get_bus_route_history') {
    if (!(await _isAdmin(user_id))) return NextResponse.json({ result: 'error', message: 'Admin access required.' }, { status: 403 });
    const { imei, date } = payload || {};
    if (!imei || !date) return NextResponse.json({ result: 'error', message: 'imei and date required.' });
    const dayStart = `${date} 00:00:00`, dayEnd = `${date} 23:59:59`;
    const rows = await sb(
      `bus_location_history?imei=eq.${encodeURIComponent(imei)}&location_time=gte.${encodeURIComponent(dayStart)}&location_time=lte.${encodeURIComponent(dayEnd)}&select=lat,lng,speed,heading,engine,location_time&order=location_time.asc&limit=5000`
    );
    if (rows?.error) return NextResponse.json({ result: 'error', message: rows.error });
    return NextResponse.json({ result: 'success', points: Array.isArray(rows) ? rows : [] });
  }

  if (action === 'check_bus') {
    try {
      const rows = await sb('portal_settings?key=eq.gp_credentials');
      const settings = (!rows?.error && rows[0]) ? rows[0].value : {};
      const items = await queryGPLocations(settings, [String(payload.imei)]);
      const d = items[0];
      if (d && (d.latitude || d.longitude)) {
        return NextResponse.json({ result: 'success', data: { address: d.address || 'Unknown', speed: d.speed || 0, engine: d.engineStatus ? 'ON' : 'OFF', time: d.locationTime || '' } });
      }
      return NextResponse.json({ result: 'error', message: d ? 'Device found but has no location fix yet.' : 'No data returned for this IMEI.' });
    } catch (e) {
      return NextResponse.json({ result: 'error', message: e.message });
    }
  }

  return NextResponse.json({ result: 'error', message: 'Unknown action' }, { status: 400 });
}

// ── Bus-location history cron — replaces ccpc-students' own /api/bus-log ───
// That route needed its OWN separately-deployed BUS_LOG_KEY env var on a
// different app (ccpc-students) than the admin ever manages anything else
// through — it drifted out of sync with Coolify's actual deployed value at
// some point and silently 403'd every single poll for ~2 days before anyone
// noticed Route History had gone empty (see .agents/LOG.md, 2026-12-01).
// Moved here instead: the only credential this needs to match is
// CRON_SECRET, already proven correctly synced for this app's other 4 VPS
// crontab jobs (/api/vortibd-cron etc.), and every other Bus Tracker admin
// control (GP credentials, bus registry) already lives in THIS app's own
// portal — so does this now. Reuses queryGPLocations/_getGPTokenCached
// already defined above (same GP credentials row, same portal_settings
// table) instead of a second, separately-maintained copy of the GP polling
// logic. The VPS crontab's existing 15s-cadence sleep-loop line just needs
// repointing at this URL with an Authorization: Bearer <CRON_SECRET> header
// instead of a ?key= query param — a one-time terminal edit, not an
// ongoing "do two env vars still match" maintenance burden.
//
// Trip-aware logging (not just "moved >20m"): a bus stopped at a light or
// stuck in a jam mid-trip is still ON that trip and must keep getting
// (throttled) points, or the route shows a straight-line jump across the
// stop and/or the gap exceeds the frontend's own trip-boundary window
// (ROUTE_TRIP_GAP_MINUTES=15, public/js/bus-tracking.js), wrongly splitting
// one real trip into two. A bus with NO recent point (genuinely parked,
// not on a trip right now) logs nothing while stationary — that's what
// actually keeps depot/overnight GPS jitter from turning into fake trips.
export async function GET(req) {
  const auth = req.headers.get('authorization');
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }
  try {
    const rows = await sb('portal_settings?key=in.(gp_credentials,bus_registry)');
    if (rows?.error) return NextResponse.json({ error: 'settings unavailable' }, { status: 500 });
    const sm = {};
    rows.forEach(r => { sm[r.key] = r.value; });
    const creds = sm.gp_credentials || {};
    const registry = Array.isArray(sm.bus_registry) ? sm.bus_registry : [];
    if (!creds.api_key || !registry.length) {
      return NextResponse.json({ ok: true, logged: 0, note: 'no credentials or buses configured' });
    }

    const items = await queryGPLocations(creds, registry.map(b => String(b.imei)));

    const TRIP_GAP_MS = 15 * 60000;      // matches ROUTE_TRIP_GAP_MINUTES
    const STOPPED_HEARTBEAT_MS = 60000;  // while stopped mid-trip, log at most once/minute

    let logged = 0;
    for (const d of items) {
      const lat = parseFloat(d.latitude || 0);
      const lng = parseFloat(d.longitude || 0);
      if (!lat && !lng) continue;

      // 2 km/h matches the Moving/Idle threshold already used elsewhere in
      // this file (get_bus_data's own isMoving: spd > 2) and in
      // public/js/bus-tracking.js's Route History "Waiting/Stopped" bucket.
      const speed = parseFloat(d.speed || 0);
      const moving = speed > 2;

      const lastRows = await sb(`bus_location_history?imei=eq.${encodeURIComponent(d.imei)}&order=recorded_at.desc&limit=1&select=lat,lng,recorded_at`);
      const last = (!lastRows?.error && lastRows[0]) ? lastRows[0] : null;
      const lastAgeMs = last ? (Date.now() - new Date(last.recorded_at).getTime()) : Infinity;
      const onTrip = lastAgeMs <= TRIP_GAP_MS;

      if (moving) {
        if (last) {
          // equirectangular approximation in meters; 20 m gate de-dupes
          // closely-spaced fixes even while genuinely moving (slow crawl).
          const distM = 111320 * Math.sqrt(
            Math.pow(lat - last.lat, 2) +
            Math.pow((lng - last.lng) * Math.cos(lat * Math.PI / 180), 2)
          );
          if (distM <= 20) continue;
        }
      } else {
        // Not moving right now: only keep logging if this is a pause
        // within an already-active trip, throttled so a long jam doesn't
        // flood the table with near-duplicate points every ~15s.
        if (!onTrip || lastAgeMs < STOPPED_HEARTBEAT_MS) continue;
      }

      const bus = registry.find(b => String(b.imei) === String(d.imei));
      const ins = await sb('bus_location_history', 'POST', {
        imei: String(d.imei),
        name: bus?.name || null,
        lat, lng,
        speed: String(d.speed ?? '0'),
        engine: !!d.engineStatus,
        heading: parseFloat(d.heading || 0),
        address: d.address || '',
        location_time: d.locationTime || '',
      });
      if (!ins?.error) logged++;
    }

    return NextResponse.json({ ok: true, buses: items.length, logged });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

// Attendance devices post their punches unattended and authenticate with their own credentials.
export const POST = guarded(_POST, { exempt: b => !!b && b.action === 'ingest_punch_log' });
