import { guarded } from '../../../lib/staff-session.mjs';
import { NextResponse } from 'next/server';
import * as XLSX from 'xlsx';

// VortiBD can reportedly take several minutes to respond on a slow request
// (not a bot-detection issue -- their own infrastructure is just sometimes
// slow) -- the function's own time budget needs raising to match, or Vercel
// kills it long before any of the longer per-request timeouts below matter.
// 300s is the actual hard ceiling Vercel enforces on this plan (Pro) for any
// one serverless function invocation, regardless of this value or the
// per-fetch AbortSignal timeouts below -- there is no way to give the
// export step a true, uncapped 5 minutes on a serverless function; this is
// as close as this architecture can get. If VortiBD genuinely needs longer
// than that end-to-end, the fix is a different architecture entirely
// (trigger-then-poll a background job), not a bigger number here.
export const maxDuration = 300;

// ── External-Candidate Exam Management ──────────────────────────────────
// Separate entity/domain from app/api/admission-admin/route.js's
// admission_applications: these candidates are never created in this
// system -- they arrive only as periodic Excel uploads from an external
// admission system, get room/seat-allocated here, and get printed/scanned
// here. Self-contained route (no shared lib/), same inline
// Accept-Profile/Content-Profile: admission REST pattern as
// admission-admin, duplicated rather than imported per this codebase's
// convention.

// ── Virtual columns (custom_merged_columns) for blind entry ─────────────
// The screen calculates these with _ccpcEvalCustomCol. This must give the same
// text, or a typed code would open another candidate's entry.
const VIRTUAL_UNREADABLE = /^(room_name|building|room_seat)$|phone|mobile|contact/i;
const blindCodeIndex = new Map();
const codeKey = s => String(s ?? '').replace(/\s+/g, '').toUpperCase();
function virtualSlice(str, mode, n, fromIdx, toIdx) {
  const s = String(str || '');
  if (mode === 'first') return s.slice(0, Math.max(1, n || 2));
  if (mode === 'last') return s.slice(-Math.max(1, n || 2));
  const start = Math.max(0, (parseInt(fromIdx, 10) || 1) - 1);
  const end = Math.max(start + 1, parseInt(toIdx, 10) || start + 2);
  return s.slice(start, end);
}
function virtualSource(header, row, { columns, combines, labels }) {
  const plain = v => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const combined = v => {
    if (v === null || v === undefined || v === '') return v;
    const rule = (combines[header] || []).find(r => Array.isArray(r.values) && r.values.some(x => String(x) === String(v)));
    return rule ? rule.label : v;
  };
  if (header === 'seat_no') return plain(row.seat_no);
  if (columns.has(header)) return plain(combined(header === 'tracking_id' ? row.tracking_id || row.token || row.external_key || '' : row[header]));
  const extra = row.extra_fields || {};
  const key = Object.keys(extra).find(k => {
    const label = labels[k] || k;
    return (columns.has(label) ? label + ' (imported field)' : label) === header;
  });
  return key !== undefined ? plain(combined(extra[key])) : plain(extra[header]);
}
function virtualValue(def, row, context) {
  const parts = def.parts || [];
  let out = '';
  parts.forEach((p, i) => {
    let val = '';
    if (p.kind === 'text') val = p.text || '';
    else {
      const raw = virtualSource(p.header, row, context);
      if (p.kind === 'cond') {
        const part = p.slice_mode && p.slice_mode !== 'full' ? virtualSlice(raw, p.slice_mode, p.slice_n, p.slice_from, p.slice_to) : raw;
        const norm = String(part || '').trim().toLowerCase();
        const match = (p.rules || []).find(r => String(r.when ?? '').trim().toLowerCase() === norm);
        if (match) val = String(match.then ?? '');
        else if (p.fallback !== undefined && p.fallback !== '') val = String(p.fallback);
        else if (p.keep_raw) val = part;
      } else val = p.kind === 'slice' ? virtualSlice(raw, p.slice_mode, p.slice_n, p.slice_from, p.slice_to) : raw;
    }
    out += val;
    if (i < parts.length - 1) out += p.sep !== undefined && p.sep !== null ? String(p.sep) : (def.delimiter ?? '');
  });
  return out;
}

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const VORTIBD_API = 'https://vortibdliveapi.cloudcampus24.com';

async function _vortibdFetchAdmitcardPhotoDetailed(trackingId) {
  let id = String(trackingId || '').trim();
  if (!id) return { url: '', error: 'Empty tracking ID' };
  const urlMatch = /\/admitcard\/([^/?#]+)/i.exec(id);
  if (urlMatch) id = urlMatch[1].trim();
  try {
    const res = await fetch(`${VORTIBD_API}/api/v1/Profile/admitcard/${encodeURIComponent(id)}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { url: '', error: `HTTP ${res.status}` };
    const json = await res.json().catch(() => null);
    const raw = json && json.data && json.data.PhotoPathS;
    return { url: raw ? String(raw).trim().replace(/\\/g, '/') : '', error: null };
  } catch (err) {
    return { url: '', error: String((err && err.message) || err || 'Fetch failed') };
  }
}

async function _vortibdFetchAdmitcardPhoto(trackingId) {
  return (await _vortibdFetchAdmitcardPhotoDetailed(trackingId)).url;
}

async function sbAdmission(path, method = 'GET', body = null, extraHeaders = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      Prefer: method === 'POST' ? 'return=representation' : 'return=minimal',
      'Accept-Profile': 'admission',
      'Content-Profile': 'admission',
      ...extraHeaders,
    },
    ...(body !== null ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) return { error: text };
  return text ? JSON.parse(text) : null;
}

// Whole-roster reads go page by page: one statement for a few thousand
// candidates can pass the database's 8-second limit when the server is busy
// (57014). The path needs an order ending in a unique column and no limit.
// Same idea as app/api/admission-admin/route.js's sbAdmissionAllRows.
async function sbAdmissionAllRows(path) {
  const PAGE = 1000;
  const AT_ONCE = 3;
  let total = Infinity;
  const page = async (from) => {
    const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
      headers: {
        apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'admission',
        Range: `${from}-${from + PAGE - 1}`, ...(from === 0 ? { Prefer: 'count=exact' } : {}),
      },
    });
    if (!res.ok) throw new Error(await res.text());
    if (from === 0) total = Number(/\/(\d+)$/.exec(res.headers.get('content-range') || '')?.[1] ?? Infinity);
    return res.json();
  };
  try {
    let rows = await page(0);
    let last = rows.length;
    for (let from = PAGE; last === PAGE && from < total; from += PAGE * AT_ONCE) {
      const starts = Array.from({ length: AT_ONCE }, (_, i) => from + i * PAGE).filter(n => n < total);
      const pages = await Promise.all(starts.map(page));
      rows = rows.concat(...pages);
      last = pages[pages.length - 1].length;
    }
    return rows;
  } catch (e) {
    return { error: e.message };
  }
}

// Part 9: cross-schema read/write into the Inventory module's rooms/
// buildings tables -- the portal-wide Rooms registry this module's own
// Rooms tab now shares with the regular Exam module's Seat Plan feature and
// Inventory Admin itself. Self-contained copy of
// app/api/inventory-admin/route.js's own sbInventory() (no shared import,
// matching this repo's convention).
// Fields the Seat Allocation engine (and its UI) may filter/sort/group by --
// a fixed whitelist since these names get interpolated straight into a
// PostgREST query string (see runSeatAllocation below).
const ALLOC_FIELDS = ['class', 'category', 'version', 'session', 'status', 'source'];

async function sbInventory(path, method = 'GET', body = null) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      ...(method !== 'GET' ? { Prefer: 'return=representation' } : {}),
      'Accept-Profile': 'inventory',
      'Content-Profile': 'inventory',
    },
    ...(body !== null ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) return { error: text };
  return text ? JSON.parse(text) : null;
}

// Part 14: live auto-seat-allocation -- called right after a genuinely NEW
// admission_applications row is inserted (never on an update/edit, since an
// already-existing candidate may already be seated). Finds the first active
// rule whose filters all match this candidate and, if any room in its
// room_ids still has capacity, claims the next seat from the rule's own
// cursor (next_room_idx/next_seat_in_room) -- a monotonic pointer that only
// ever advances, so an already-seated candidate is never moved/renumbered
// by a later arrival. If every room is full, the candidate stays
// unallocated and the rule's overflow_count is bumped instead of spilling
// into an unrelated room. roomCapacityCache lets a caller processing many
// new rows in one request (an import batch) avoid refetching the same
// rule's room capacities on every single row.
async function _tryAutoAllocate(circularId, candidate, roomCapacityCache) {
  const rules = await sbAdmission(`seat_auto_allocation_rules?circular_id=eq.${circularId}&active=eq.true`);
  if (!Array.isArray(rules) || !rules.length) return;
  const rule = rules.find(r => {
    const filters = r.filters || {};
    const hasFilter = ALLOC_FIELDS.some(f => filters[f]);
    return hasFilter && ALLOC_FIELDS.every(f => !filters[f] || filters[f] === candidate[f]);
  });
  if (!rule) return;
  const roomIds = Array.isArray(rule.room_ids) ? rule.room_ids : [];
  if (!roomIds.length) return;

  let capacities = roomCapacityCache && roomCapacityCache[rule.id];
  if (!capacities) {
    const roomsRes = await sbInventory(`rooms?id=in.(${roomIds.join(',')})&select=id,capacity`);
    const byId = {};
    (Array.isArray(roomsRes) ? roomsRes : []).forEach(r => { byId[r.id] = r.capacity; });
    capacities = roomIds.map(id => byId[id] || 0);
    if (roomCapacityCache) roomCapacityCache[rule.id] = capacities;
  }

  let roomIdx = rule.next_room_idx || 0, seatInRoom = rule.next_seat_in_room || 0;
  while (roomIdx < roomIds.length && seatInRoom >= capacities[roomIdx]) { roomIdx++; seatInRoom = 0; }
  const now = new Date().toISOString();
  if (roomIdx >= roomIds.length) {
    await sbAdmission(`seat_auto_allocation_rules?id=eq.${rule.id}`, 'PATCH', { overflow_count: (rule.overflow_count || 0) + 1, updated_at: now });
    return;
  }

  const roomId = roomIds[roomIdx];
  const seatNo = String(seatInRoom + 1);
  await sbAdmission(`admission_applications?id=eq.${candidate.id}`, 'PATCH', { room_id: roomId, seat_no: seatNo, updated_at: now });

  seatInRoom++;
  if (seatInRoom >= capacities[roomIdx]) { roomIdx++; seatInRoom = 0; }
  await sbAdmission(`seat_auto_allocation_rules?id=eq.${rule.id}`, 'PATCH', { next_room_idx: roomIdx, next_seat_in_room: seatInRoom, updated_at: now });
}

// Fresh per-request check against teacher_staff.app_users -- never trust a cached role.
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
async function _isAdmissionAdmin(userId) {
  const roles = await _getUserRoles(userId);
  return roles.includes('Admin') || roles.includes('Admission Admin');
}

// ── Part 5: per-circular Admission Committee permissions ───────────────────
// Full Admins/Admission Admins bypass all of this (tabOk/scanOk below always
// pass them). A committee member has none of those roles -- their only
// access is whatever circular_committee_members.permissions grants them for
// THIS specific circular_id, re-checked fresh every request (never trusted
// from the client), same as every other role check in this codebase.
async function _getCommitteePerms(userId, circularId) {
  if (!circularId || !userId) return null;
  const rows = await sbAdmission(`circular_committee_members?circular_id=eq.${circularId}&user_id=eq.${encodeURIComponent(userId)}&select=permissions`);
  return (Array.isArray(rows) && rows[0] && rows[0].permissions) || null;
}
// The name saved next to a scan / marks entry: who typed it, as it was then.
// Looked up once per user and kept for ten minutes (a name changes rarely).
const _scanUserNames = new Map();
async function _scanUserName(userId) {
  if (!userId) return '';
  const hit = _scanUserNames.get(userId);
  if (hit && Date.now() - hit.at < 600000) return hit.name;
  let name = '';
  try {
    const res = await fetch(`${SB_URL}/rest/v1/users_profile?teacher_id=eq.${encodeURIComponent(userId)}&select=full_name&limit=1`, {
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'teacher_staff' },
    });
    const rows = res.ok ? await res.json() : [];
    name = (Array.isArray(rows) && rows[0] && rows[0].full_name) || '';
  } catch (e) { name = ''; }
  name = String(name || userId);
  _scanUserNames.set(userId, { name, at: Date.now() });
  return name;
}
function _tabOk(isFullAdmin, perms, tab, level) {
  if (isFullAdmin) return true;
  const have = (perms && perms.tabs && perms.tabs[tab]) || 'none';
  return level === 'edit' ? have === 'edit' : (have === 'view' || have === 'edit');
}
function _scanOk(isFullAdmin, perms, optionKey) {
  if (isFullAdmin) return true;
  return !!(perms && Array.isArray(perms.scan_options) && perms.scan_options.includes(optionKey));
}
function _forbidden() { return NextResponse.json({ error: 'Not permitted for your committee role.' }, { status: 403 }); }

// Part 3 (VortiBD-parity "Configure Downloads") fields shared by createCircular/updateCircular.
function _admCandDownloadsConfig(payload) {
  return {
    admit_instant: payload.admit_instant === undefined ? true : !!payload.admit_instant,
    admit_release_at: payload.admit_release_at ? String(payload.admit_release_at) : null,
    admit_instructions: payload.admit_instructions ? String(payload.admit_instructions) : null,
    apply_declaration: String(payload.apply_declaration || 'I hereby declare that the above-made information is true and correct to the best of my knowledge.'),
    sms_on_submit: !!payload.sms_on_submit,
    sms_template: String(payload.sms_template || 'Your application has been received. Your token is {token}.'),
  };
}

// Part 8: these candidates are now real admission_applications rows (same
// table app/api/admission-admin/route.js's native application editor
// uses), source: 'imported'. A mapped Excel column targets either a real
// column (CORE_FIELDS -- identity/classification fields that aren't part
// of the applicant-form vocabulary at all -- or a built-in Form Field,
// whose key IS the column name) or extra_fields[key] (a custom,
// admin-defined Form Field). BUILTIN_FORM_FIELD_KEYS is a bare duplicate of
// app/api/admission-admin/route.js's BUILTIN_FORM_FIELDS key list (per this
// codebase's no-shared-lib convention) -- keep both in sync if that list
// ever changes.
const CORE_FIELDS = ['token', 'class', 'category', 'version', 'mobile'];
const BUILTIN_FORM_FIELD_KEYS = new Set([
  'name_english', 'name_bangla', 'date_of_birth', 'gender', 'blood_group', 'religion', 'birth_reg_no', 'nationality',
  'emergency_contact', 'height', 'last_class', 'last_version', 'last_institute', 'present_address', 'permanent_address',
  'co_curricular', 'student_photo',
  'father_name', 'father_age', 'father_date_of_decease', 'father_profession', 'father_designation', 'father_education', 'father_contact', 'father_nid',
  'father_office_address', 'father_yearly_income', 'father_photo',
  'mother_name', 'mother_age', 'mother_date_of_decease', 'mother_profession', 'mother_designation', 'mother_education', 'mother_contact', 'mother_nid',
  'mother_office_address', 'mother_yearly_income', 'mother_photo',
  'guardian_name', 'guardian_relation', 'guardian_profession', 'guardian_designation', 'guardian_education',
  'guardian_contact', 'guardian_office_address', 'guardian_nid', 'guardian_photo',
]);
function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function _POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }); }
  const { action, payload = {}, user_id } = body;
  const isFullAdmin = await _isAdmissionAdmin(user_id);

  // getMyCommitteeAccess is the one deliberately ungated action -- its whole
  // purpose is letting a non-admin committee member discover their own
  // access (sidebar visibility, which circulars/tabs/scan-options they have).
  if (action === 'getMyCommitteeAccess') {
    const rows = user_id ? await sbAdmission(`circular_committee_members?user_id=eq.${encodeURIComponent(user_id)}&select=circular_id,permissions`) : [];
    const memberRows = Array.isArray(rows) ? rows : [];
    const circulars = {};
    if (memberRows.length) {
      const ids = memberRows.map(r => r.circular_id).join(',');
      const circRows = await sbAdmission(`exam_circulars?id=in.(${ids})&select=id,name,session_id`);
      const circList = Array.isArray(circRows) ? circRows : [];
      const sessIds = [...new Set(circList.map(c => c.session_id).filter(Boolean))];
      const sessRows = sessIds.length ? await sbAdmission(`exam_sessions?id=in.(${sessIds.join(',')})&select=id,name`) : [];
      const sessById = {}; (Array.isArray(sessRows) ? sessRows : []).forEach(s => { sessById[s.id] = s.name; });
      const circById = {}; circList.forEach(c => { circById[c.id] = c; });
      memberRows.forEach(r => {
        const c = circById[r.circular_id];
        circulars[r.circular_id] = { permissions: r.permissions || {}, name: c ? c.name : '', session_name: c ? (sessById[c.session_id] || '') : '' };
      });
    }
    return NextResponse.json({ is_full_admin: isFullAdmin, circulars });
  }

  // Export templates -- shared global pool with app/api/admission-admin/
  // route.js's own identical copy (same table, same shape; this repo's
  // established no-shared-lib convention means the logic is duplicated per
  // route rather than imported). Not circular-scoped, so handled here
  // before any circular_id resolution -- listing is open to any signed-in
  // user, saving/deleting is admin-only (ADMIN_ONLY_ACTIONS below).
  if (action === 'listExportTemplates') {
    if (!user_id) return NextResponse.json({ error: 'Not signed in.' }, { status: 403 });
    const rows = await sbAdmission('export_templates?select=*&order=name.asc');
    return NextResponse.json({ templates: Array.isArray(rows) ? rows : [] });
  }

  // Session/circular management + committee management itself + tag-
  // *definition* authoring stay full-admin-only -- a committee member must
  // never configure the circular, manage the committee, or create new scan
  // sections, only use what's already been granted to them.
  const ADMIN_ONLY_ACTIONS = new Set([
    'listSessions', 'createSession', 'updateSession', 'deleteSession', 'createCircular', 'updateCircular', 'getStudentFieldValues',
    'saveScanOption', 'deleteScanOption', 'addFormField', 'removeFormField', 'saveQrValuePattern',
    'saveExportTemplate', 'deleteExportTemplate',
    'listStaffForCommittee', 'listCommitteeMembers', 'saveCommitteeMember', 'removeCommitteeMember', 'listOrgCommittees', 'pullCommitteeMembers',
    'getVortibdCredentials', 'saveVortibdCredentials', 'listVortibdCirculars', 'getVortibdSyncConfig', 'saveVortibdSyncConfig', 'saveVortibdCircularLink', 'vortibdPullFile', 'syncVortibdNow',
  ]);
  if (ADMIN_ONLY_ACTIONS.has(action) && !isFullAdmin) {
    return NextResponse.json({ error: 'Admission Admin access required.' }, { status: 403 });
  }
  if (action === 'saveExportTemplate') {
    const name = String(payload.name || '').trim();
    if (!name) return NextResponse.json({ error: 'A template name is required.' });
    const columns = Array.isArray(payload.columns) ? payload.columns : [];
    const printSettings = (payload.print_settings && typeof payload.print_settings === 'object') ? payload.print_settings : {};
    const id = parseInt(payload.id, 10);
    const data = { name, columns, print_settings: printSettings, updated_at: new Date().toISOString() };
    if (id) {
      const res = await sbAdmission(`export_templates?id=eq.${id}`, 'PATCH', data);
      if (res?.error) return NextResponse.json({ error: res.error.includes('duplicate') ? 'A template with this name already exists.' : res.error });
      return NextResponse.json({ success: true, id });
    }
    data.created_by = user_id;
    const res = await sbAdmission('export_templates', 'POST', data);
    if (res?.error) return NextResponse.json({ error: res.error.includes('duplicate') ? 'A template with this name already exists.' : res.error });
    return NextResponse.json({ success: true, id: res?.[0]?.id });
  }
  if (action === 'deleteExportTemplate') {
    await sbAdmission(`export_templates?id=eq.${parseInt(payload.id, 10) || 0}`, 'DELETE');
    return NextResponse.json({ success: true });
  }
  // Reusable Excel-mapping templates aren't circular-scoped and aren't
  // sensitive candidate data -- any committee member (of any circular) may
  // read/save them, but a stranger with no committee role anywhere may not.
  if ((action === 'listCandidateImportTemplates' || action === 'saveCandidateImportTemplate' || action === 'deleteCandidateImportTemplate') && !isFullAdmin) {
    const anyRow = user_id ? await sbAdmission(`circular_committee_members?user_id=eq.${encodeURIComponent(user_id)}&select=id&limit=1`) : [];
    if (!Array.isArray(anyRow) || !anyRow.length) return _forbidden();
  }

  // ── Sessions + Circulars — a session (e.g. an admission year, typed
  // freely, like "2026") holds its own circulars; every action below that
  // takes circular_id is further scoped to that one circular, so the same
  // token/room name can recur across different circulars (and the same
  // circular name across different sessions) without colliding. A circular
  // can span several uploads over time (old+new data mixed across them). ──
  if (action === 'listSessions') {
    const rows = await sbAdmission('exam_sessions?select=*&order=created_at.desc');
    return NextResponse.json({ sessions: Array.isArray(rows) ? rows : [] });
  }
  if (action === 'createSession') {
    const name = String(payload.name || '').trim();
    if (!name) return NextResponse.json({ error: 'Name is required.' });
    const res = await sbAdmission('exam_sessions', 'POST', { name });
    if (res?.error) return NextResponse.json({ error: res.error.includes('duplicate') ? 'A session with this name already exists.' : res.error });
    return NextResponse.json({ id: res?.[0]?.id, name });
  }
  if (action === 'updateSession') {
    const id = parseInt(payload.id, 10);
    const name = String(payload.name || '').trim();
    if (!id) return NextResponse.json({ error: 'Missing session.' });
    if (!name) return NextResponse.json({ error: 'Name is required.' });
    const res = await sbAdmission(`exam_sessions?id=eq.${id}`, 'PATCH', { name });
    if (res?.error) return NextResponse.json({ error: res.error.includes('duplicate') ? 'A session with this name already exists.' : res.error });
    return NextResponse.json({ success: true, id, name });
  }
  if (action === 'deleteSession') {
    const id = parseInt(payload.id, 10);
    if (!id) return NextResponse.json({ error: 'Missing session.' });
    const circRows = await sbAdmission(`exam_circulars?session_id=eq.${id}&select=id`);
    const circIds = (Array.isArray(circRows) ? circRows : []).map(c => c.id);
    if (circIds.length) {
      const candRows = await sbAdmission(`admission_applications?circular_id=in.(${circIds.join(',')})&select=id&limit=1`);
      if (Array.isArray(candRows) && candRows.length) {
        return NextResponse.json({ error: 'This session has applications/candidates under it — remove them first before deleting the session.' });
      }
    }
    await sbAdmission(`exam_sessions?id=eq.${id}`, 'DELETE');
    return NextResponse.json({ success: true });
  }
  if (action === 'listCirculars') {
    const sessionId = parseInt(payload.session_id, 10);
    if (!sessionId) return NextResponse.json({ circulars: [] });
    const rows = await sbAdmission(`exam_circulars?select=*&session_id=eq.${sessionId}&order=created_at.desc`);
    let circulars = Array.isArray(rows) ? rows : [];
    if (!isFullAdmin) {
      const myRows = user_id ? await sbAdmission(`circular_committee_members?user_id=eq.${encodeURIComponent(user_id)}&select=circular_id`) : [];
      const myIds = new Set((Array.isArray(myRows) ? myRows : []).map(r => r.circular_id));
      circulars = circulars.filter(c => myIds.has(c.id));
    }
    return NextResponse.json({ circulars });
  }
  if (action === 'createCircular') {
    const sessionId = parseInt(payload.session_id, 10);
    if (!sessionId) return NextResponse.json({ error: 'Pick a session first.' });
    const name = String(payload.name || '').trim();
    if (!name) return NextResponse.json({ error: 'Name is required.' });
    const bounds = (payload.bounds && typeof payload.bounds === 'object') ? payload.bounds : {};
    const mode = payload.mode === 'online' ? 'online' : 'offline';
    const is_active = !!payload.is_active;
    const unique_fields = Array.isArray(payload.unique_fields) ? payload.unique_fields.map(String) : [];
    const downloads = _admCandDownloadsConfig(payload);
    const res = await sbAdmission('exam_circulars', 'POST', { session_id: sessionId, name, bounds, mode, is_active, unique_fields, ...downloads });
    if (res?.error) return NextResponse.json({ error: res.error.includes('duplicate') ? 'A circular with this name already exists in this session.' : res.error });
    return NextResponse.json({ id: res?.[0]?.id, name, bounds, mode, is_active, unique_fields, ...downloads });
  }
  if (action === 'updateCircular') {
    const id = parseInt(payload.id, 10);
    if (!id) return NextResponse.json({ error: 'Missing circular.' });
    const name = String(payload.name || '').trim();
    if (!name) return NextResponse.json({ error: 'Name is required.' });
    const bounds = (payload.bounds && typeof payload.bounds === 'object') ? payload.bounds : {};
    const mode = payload.mode === 'online' ? 'online' : 'offline';
    const is_active = !!payload.is_active;
    const unique_fields = Array.isArray(payload.unique_fields) ? payload.unique_fields.map(String) : [];
    const downloads = _admCandDownloadsConfig(payload);
    const res = await sbAdmission(`exam_circulars?id=eq.${id}`, 'PATCH', { name, bounds, mode, is_active, unique_fields, ...downloads });
    if (res?.error) return NextResponse.json({ error: res.error.includes('duplicate') ? 'A circular with this name already exists in this session.' : res.error });
    return NextResponse.json({ success: true, id, name, bounds, mode, is_active, unique_fields, ...downloads });
  }

  if (action === 'saveQrValuePattern') {
    const id = parseInt(payload.circular_id, 10);
    if (!id) return NextResponse.json({ error: 'Missing circular.' });
    const pattern = String(payload.pattern || '').trim();
    if (pattern) {
      try { new RegExp(pattern); } catch (e) { return NextResponse.json({ error: 'That is not a valid regular expression: ' + e.message }); }
    }
    const res = await sbAdmission(`exam_circulars?id=eq.${id}`, 'PATCH', { qr_value_pattern: pattern || null });
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ success: true });
  }

  if (action === 'saveCircularTemplateMap') {
    const id = parseInt(payload.id, 10);
    if (!id) return NextResponse.json({ error: 'Missing circular.' });
    if (!isFullAdmin && !_tabOk(isFullAdmin, await _getCommitteePerms(user_id, id), 'templates', 'edit')) return _forbidden();
    const template_map = (payload.template_map && typeof payload.template_map === 'object') ? payload.template_map : {};
    const res = await sbAdmission(`exam_circulars?id=eq.${id}`, 'PATCH', { template_map });
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ success: true, id, template_map });
  }

  // ── Distinct values from the school's own student roster (student schema,
  // students_data table) -- used to build a circular's Class/Version/
  // Category bounds from the REAL taxonomy already in use, not free text.
  // field is whitelisted, mirroring app/api/student-admin/route.js's own
  // get_field_values action (not called directly -- that route's _isAdmin
  // gate gates on 'Admin'/'Student Portal Admin' only, not 'Admission
  // Admin', so this is a small self-contained copy instead). ─────────────
  if (action === 'getStudentFieldValues') {
    const ALLOWED_FIELDS = ['class', 'version', 'student_category', 'section', 'shift', 'session'];
    const field = String(payload.field || '').trim();
    if (!ALLOWED_FIELDS.includes(field)) return NextResponse.json({ error: 'Invalid field.' });
    const res = await fetch(`${SB_URL}/rest/v1/students_data?select=${field}`, {
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'student' },
    });
    const rows = res.ok ? await res.json() : [];
    const values = [...new Set((Array.isArray(rows) ? rows : []).map(r => r[field]).filter(v => v !== null && v !== undefined && String(v).trim() !== ''))]
      .map(String).sort();
    return NextResponse.json({ values });
  }

  // ── Saved import-mapping templates ───────────────────────────────────────
  if (action === 'listCandidateImportTemplates') {
    const rows = await sbAdmission('candidate_import_templates?order=updated_at.desc&limit=200');
    return NextResponse.json({ templates: Array.isArray(rows) ? rows : [] });
  }
  if (action === 'saveCandidateImportTemplate') {
    const { name, header_signature, mapping, primary_key_field, field_labels } = payload;
    if (!name || !primary_key_field) return NextResponse.json({ error: 'Name and primary key are required.' });
    const existing = await sbAdmission(`candidate_import_templates?name=eq.${encodeURIComponent(name)}`);
    const data = { name, header_signature: header_signature || '', mapping: mapping || {}, primary_key_field, field_labels: field_labels || {}, updated_at: new Date().toISOString() };
    if (Array.isArray(existing) && existing.length) {
      const res = await sbAdmission(`candidate_import_templates?id=eq.${existing[0].id}`, 'PATCH', data);
      if (res?.error) return NextResponse.json({ error: res.error });
      return NextResponse.json({ id: existing[0].id });
    }
    const res = await sbAdmission('candidate_import_templates', 'POST', data);
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ id: res?.[0]?.id });
  }
  if (action === 'deleteCandidateImportTemplate') {
    const id = parseInt(payload.id, 10) || 0;
    if (!id) return NextResponse.json({ error: 'Missing id' });
    await sbAdmission(`candidate_import_templates?id=eq.${id}`, 'DELETE');
    return NextResponse.json({ success: true });
  }

  // ── Excel upload -> upsert-by-external_key ───────────────────────────────
  // Native PostgREST upsert (on_conflict + Prefer: resolution=merge-duplicates)
  // only overwrites the columns actually present in the posted JSON -- since
  // photo/room_id/seat_no/scan/status/tracking_id/index_id fields are never
  // included here, an existing application's allocation/photo/scan/
  // processing state survives re-imports untouched, while identity/form
  // fields + extra_fields get refreshed. Targets admission_applications
  // (Part 8 merge) -- status stays at the table default ('Pending') for a
  // brand-new row and is never touched on update.
  // Shared upsert core -- used by the manual uploadMappedCandidates action
  // below AND by the VortiBD automated sync path (_runVortibdSync), so both
  // ever only have ONE upsert implementation to keep correct.
  async function _upsertMappedRows(circularId, rows, meta) {
    if (!rows.length) return { error: 'No rows to import.' };
    // Was capped at 5000 to stay inside Vercel's serverless execution-time
    // limit; now self-hosted (no such limit), and every real DB write below
    // is already done in safe internal batches of 500/150, so this is just a
    // sanity ceiling against a truly malformed/giant paste, not a feature cap.
    if (rows.length > 50000) return { error: 'Import 50000 rows or fewer at a time.' };

    const circRows = await sbAdmission(`exam_circulars?id=eq.${circularId}&select=bounds`);
    const bounds = (Array.isArray(circRows) && circRows[0] && circRows[0].bounds) || {};
    // Maps a CORE_FIELD to the bounds key it's checked
    // against -- "category" here is whatever the admin mapped the Excel's
    // Category column to, checked against the circular's bound
    // student_category values (the school's own roster taxonomy).
    const BOUND_CHECKS = [['class', 'class'], ['category', 'student_category'], ['version', 'version']];

    const clean = [];
    const mismatches = [];
    let error_count = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const external_key = String(r.external_key || '').trim();
      if (!external_key) { error_count++; continue; }
      let mismatchReason = null;
      for (const [rowField, boundField] of BOUND_CHECKS) {
        const allowed = bounds[boundField];
        if (Array.isArray(allowed) && allowed.length && r[rowField] && !allowed.includes(r[rowField])) {
          mismatchReason = `${rowField} "${r[rowField]}" is not in this circular's allowed ${boundField.replace('student_', '')} list (${allowed.join(', ')})`;
          break;
        }
      }
      if (mismatchReason) {
        if (mismatches.length < 50) mismatches.push({ row: i + 1, external_key, reason: mismatchReason });
        continue;
      }
      // r's top-level keys (besides extra_fields/external_key) were already
      // routed by _applyTemplateMapping/the browser's _admCandBuildMappedRows
      // to be exactly CORE_FIELDS or BUILTIN_FORM_FIELD_KEYS -- i.e. real
      // column names -- so copying every one of them verbatim is safe here.
      const row = { circular_id: circularId, source: 'imported', external_key, updated_at: new Date().toISOString() };
      // PostgREST requires every object in a bulk-insert array to carry the
      // SAME set of keys (a differing key set across rows fails with
      // PGRST102 "Object keys must match"). r itself already has a uniform
      // key set across every row in this one file/sync (both
      // _applyTemplateMapping and the browser's _admCandBuildMappedRows
      // apply the identical mapping to every row), so copying a field only
      // when its value happens to be non-empty was the bug -- blank cells
      // on different rows produced different key sets. Copy every key r
      // actually has, blank value or not.
      Object.keys(r).forEach(f => { if (f !== 'extra_fields' && f !== 'external_key' && r[f] !== undefined) row[f] = r[f]; });
      row.extra_fields = (r.extra_fields && typeof r.extra_fields === 'object') ? r.extra_fields : {};
      clean.push(row);
    }
    if (!clean.length) {
      return mismatches.length
        ? { error: `No rows matched this circular's bounds (${mismatches.length} rejected).`, mismatches }
        : { error: 'No valid rows (primary key column was empty for every row).' };
    }

    // Existing-key lookup WITHIN this circular, chunked to keep each GET's URL short.
    const existingKeys = new Set();
    for (const part of chunk(clean.map(r => r.external_key), 150)) {
      const q = `admission_applications?circular_id=eq.${circularId}&external_key=in.(${part.map(k => encodeURIComponent(k)).join(',')})&select=external_key`;
      const res = await sbAdmission(q);
      if (Array.isArray(res)) res.forEach(x => existingKeys.add(x.external_key));
    }
    const newExternalKeys = clean.filter(r => !existingKeys.has(r.external_key)).map(r => r.external_key);
    const new_count = newExternalKeys.length;
    const updated_count = clean.length - new_count;

    for (const part of chunk(clean, 500)) {
      const upsertRes = await sbAdmission('admission_applications?on_conflict=circular_id,external_key', 'POST', part, { Prefer: 'resolution=merge-duplicates,return=minimal' });
      // This write's result was never checked before -- it silently failed
      // whenever the on_conflict target didn't resolve (e.g. a partial
      // unique index needs its WHERE predicate repeated in the ON CONFLICT
      // clause, which PostgREST's on_conflict=col,col param can't express),
      // while the caller still reported a confident success with counts.
      if (upsertRes?.error) return { error: `Could not save candidates to the database: ${upsertRes.error}` };
    }

    // Part 14: live auto-seat-allocation for genuinely NEW rows only (never
    // for updates to an already-existing candidate, who may already be
    // seated). return=minimal above means the upsert never gave back row
    // ids, so this is one small, targeted follow-up SELECT (just the fields
    // _tryAutoAllocate needs, chunked the same way the existingKeys lookup
    // above already is) -- not a select=*, consistent with keeping Supabase
    // egress lean.
    if (newExternalKeys.length) {
      const roomCapacityCache = {};
      for (const part of chunk(newExternalKeys, 150)) {
        const q = `admission_applications?circular_id=eq.${circularId}&external_key=in.(${part.map(k => encodeURIComponent(k)).join(',')})&select=id,external_key,class,category,version,session,status,source`;
        const newRows = await sbAdmission(q);
        if (!Array.isArray(newRows)) continue;
        for (const row of newRows) await _tryAutoAllocate(circularId, row, roomCapacityCache);
      }
    }

    const batch = await sbAdmission('candidate_import_batches', 'POST', {
      circular_id: circularId,
      template_id: (meta && meta.template_id) || null,
      file_name: (meta && meta.file_name) || null,
      mapping_used: (meta && meta.mapping_used) || {},
      primary_key_field: (meta && meta.primary_key_field) || null,
      row_count: rows.length, new_count, updated_count, error_count,
      uploaded_by: (meta && meta.uploaded_by) || null,
    });

    return {
      success: true, new_count, updated_count, error_count,
      mismatch_count: mismatches.length, mismatches,
      total: rows.length, batch_id: batch?.[0]?.id || null,
    };
  }
  if (action === 'uploadMappedCandidates') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'import', 'edit')) return _forbidden();
    const rows = Array.isArray(payload.rows) ? payload.rows : [];
    if (payload.fetch_vortibd_photos) {
      await _populateVortibdPhotos(rows, '_vortibd_photo_id', circularId);
    }
    rows.forEach(r => { if (r && typeof r === 'object') delete r._vortibd_photo_id; });
    const result = await _upsertMappedRows(circularId, rows, {
      template_id: payload.template_id, file_name: payload.file_name,
      mapping_used: payload.mapping_used, primary_key_field: payload.primary_key_field,
      uploaded_by: user_id,
    });
    return NextResponse.json(result);
  }

  // ── Candidate list ───────────────────────────────────────────────────────
  if (action === 'listCandidates') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ candidates: [] });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'candidates', 'view')) return _forbidden();
    let q = `admission_applications?select=*&circular_id=eq.${circularId}&order=created_at.desc,id.desc`;
    if (payload.class)    q += `&class=eq.${encodeURIComponent(payload.class)}`;
    if (payload.category) q += `&category=eq.${encodeURIComponent(payload.category)}`;
    if (payload.room_id)  q += `&room_id=eq.${parseInt(payload.room_id, 10) || 0}`;
    if (payload.unallocated_only) q += `&room_id=is.null`;
    if (payload.search) {
      const s = encodeURIComponent(payload.search.trim());
      q += `&or=(token.ilike.*${s}*,name_english.ilike.*${s}*,name_bangla.ilike.*${s}*,external_key.ilike.*${s}*)`;
    }
    const rows = await sbAdmissionAllRows(q);
    if (rows?.error) return NextResponse.json({ error: rows.error });
    return NextResponse.json({ candidates: rows || [] });
  }
  // Lightweight roster load for the Scan tab specifically (reloaded fresh
  // every time a scan session starts, see _admCandLoadScanRoster) --
  // deliberately NOT the same select=* as listCandidates above. Scanning
  // only ever needs: the 4 code-lookup fields, the 3 scope fields, and
  // name/photo/scan_values for the result card -- everything else
  // (extra_fields, academic_records, family info, addresses, etc.) is real
  // weight across a 1000+ row roster that a scan session never reads.
  if (action === 'listCandidatesForScan') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ candidates: [] });
    if (!isFullAdmin) {
      const perms = await _getCommitteePerms(user_id, circularId);
      if (!_tabOk(false, perms, 'scan', 'view')) return _forbidden();
      // someone who may only mark blind gets no names
      if (await _blindOnly(circularId, perms)) return NextResponse.json({ candidates: [] });
    }
    const rows = await sbAdmissionAllRows(`admission_applications?select=id,token,external_key,tracking_id,index_id,class,category,room_id,name_english,student_photo,scan_values&circular_id=eq.${circularId}&order=created_at.desc,id.desc`);
    if (rows?.error) return NextResponse.json({ error: rows.error });
    return NextResponse.json({ candidates: rows || [] });
  }
  if (action === 'deleteCandidate') {
    const candId = parseInt(payload.id, 10) || 0;
    if (!isFullAdmin) {
      const rows = await sbAdmission(`admission_applications?id=eq.${candId}&select=circular_id`);
      const circularId = (Array.isArray(rows) && rows[0]) ? rows[0].circular_id : null;
      if (!_tabOk(false, await _getCommitteePerms(user_id, circularId), 'candidates', 'edit')) return _forbidden();
    }
    await sbAdmission(`admission_applications?id=eq.${candId}`, 'DELETE');
    return NextResponse.json({ success: true });
  }
  if (action === 'deleteCandidates') {
    const circularId = parseInt(payload.circular_id, 10) || 0;
    const ids = Array.isArray(payload.ids) ? payload.ids.map(i => parseInt(i, 10)).filter(Boolean) : [];
    if (!ids.length) return NextResponse.json({ error: 'No candidates selected' });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'candidates', 'edit')) return _forbidden();
    await sbAdmission(`admission_applications?id=in.(${ids.join(',')})&circular_id=eq.${circularId}`, 'DELETE');
    return NextResponse.json({ success: true, count: ids.length });
  }

  // ── Rooms ────────────────────────────────────────────────────────────────
  // Part 9: rooms are no longer circular-scoped data on admission.exam_rooms
  // -- they're the portal-wide inventory.rooms/buildings registry, shared
  // with the regular Exam module's own Seat Plan feature and Inventory
  // Admin itself (see migration_admission_rooms_use_inventory.sql). Every
  // action here still requires circular_id, purely to gate the action
  // against that circular's own 'rooms' committee permission -- same as any
  // other shared, low-sensitivity resource already handled this way (see
  // the saved-import-template gate a few lines up).
  if (action === 'listRooms') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ rooms: [], room_layouts: {} });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'rooms', 'view')) return _forbidden();
    const [rooms, buildings, roomLayoutsSetting] = await Promise.all([
      sbInventory('rooms?select=id,name,capacity,building_id&order=name.asc'),
      sbInventory('buildings?select=id,name'),
      _getAdmissionSetting('seat_plan_room_layouts'),
    ]);
    if (rooms?.error) return NextResponse.json({ error: rooms.error });
    const buildingById = {};
    (Array.isArray(buildings) ? buildings : []).forEach(b => { buildingById[b.id] = b.name; });
    const mapped = (Array.isArray(rooms) ? rooms : []).map(r => ({
      id: r.id, room_name: r.name, capacity: r.capacity, building: r.building_id ? (buildingById[r.building_id] || null) : null,
    }));
    return NextResponse.json({ rooms: mapped, room_layouts: (roomLayoutsSetting && typeof roomLayoutsSetting === 'object') ? roomLayoutsSetting : {} });
  }
  if (action === 'saveRoom') {
    const { id, room_name, capacity, building } = payload;
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'rooms', 'edit')) return _forbidden();
    if (!room_name || !capacity) return NextResponse.json({ error: 'Room name and capacity are required.' });
    let building_id = null;
    const buildingName = String(building || '').trim();
    if (buildingName) {
      const existingB = await sbInventory(`buildings?name=eq.${encodeURIComponent(buildingName)}&select=id`);
      if (Array.isArray(existingB) && existingB[0]) building_id = existingB[0].id;
      else {
        const newB = await sbInventory('buildings', 'POST', { name: buildingName });
        if (newB?.error) return NextResponse.json({ error: newB.error });
        building_id = newB?.[0]?.id || null;
      }
    }
    const data = { name: room_name, capacity: parseInt(capacity, 10) || 0, building_id };
    if (id) {
      const res = await sbInventory(`rooms?id=eq.${parseInt(id, 10)}`, 'PATCH', data);
      if (res?.error) return NextResponse.json({ error: res.error });
      return NextResponse.json({ id });
    }
    const res = await sbInventory('rooms', 'POST', data);
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ id: res?.[0]?.id });
  }
  if (action === 'deleteRoom') {
    const roomId = parseInt(payload.id, 10) || 0;
    const circularId = parseInt(payload.circular_id, 10);
    if (!isFullAdmin) {
      if (!circularId || !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'rooms', 'edit')) return _forbidden();
    }
    // Standard FK integrity (not app-level checks) decides what happens if
    // this room is still in use -- an allocated candidate/student or an
    // Inventory holder-assignment record -- whatever each of those
    // constraints already specifies (ON DELETE SET NULL/CASCADE/restrict).
    const res = await sbInventory(`rooms?id=eq.${roomId}`, 'DELETE');
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ success: true });
  }
  if (action === 'bulkUpdateRoomsCapacity') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!isFullAdmin) {
      if (!circularId || !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'rooms', 'edit')) return _forbidden();
    }
    const roomIds = Array.isArray(payload.room_ids) ? [...new Set(payload.room_ids.map(n => parseInt(n, 10)).filter(Boolean))] : [];
    const capacity = payload.capacity !== undefined && payload.capacity !== null && payload.capacity !== '' ? parseInt(payload.capacity, 10) : null;
    const hasBuilding = payload.building !== undefined;
    if (!roomIds.length) return NextResponse.json({ error: 'Select at least one room.' });
    if (capacity !== null && (!capacity || capacity < 1)) return NextResponse.json({ error: 'Enter a valid seat capacity.' });
    if (capacity === null && !hasBuilding) return NextResponse.json({ error: 'Provide a seat capacity or building to update.' });
    const patch = {};
    if (capacity !== null) patch.capacity = capacity;
    if (hasBuilding) {
      const buildingName = String(payload.building || '').trim();
      let building_id = null;
      if (buildingName) {
        const existingB = await sbInventory(`buildings?name=eq.${encodeURIComponent(buildingName)}&select=id`);
        if (Array.isArray(existingB) && existingB[0]) building_id = existingB[0].id;
        else {
          const newB = await sbInventory('buildings', 'POST', { name: buildingName });
          if (newB?.error) return NextResponse.json({ error: newB.error });
          building_id = newB?.[0]?.id || null;
        }
      }
      patch.building_id = building_id;
    }
    for (const part of chunk(roomIds, 150)) {
      const res = await sbInventory(`rooms?id=in.(${part.join(',')})`, 'PATCH', patch);
      if (res?.error) return NextResponse.json({ error: res.error });
    }
    return NextResponse.json({ success: true, count: roomIds.length, capacity, building: hasBuilding ? String(payload.building || '').trim() : undefined });
  }
  if (action === 'bulkDeleteRooms') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!isFullAdmin) {
      if (!circularId || !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'rooms', 'edit')) return _forbidden();
    }
    const roomIds = Array.isArray(payload.room_ids) ? [...new Set(payload.room_ids.map(n => parseInt(n, 10)).filter(Boolean))] : [];
    if (!roomIds.length) return NextResponse.json({ error: 'Select at least one room.' });
    for (const part of chunk(roomIds, 150)) {
      const res = await sbInventory(`rooms?id=in.(${part.join(',')})`, 'DELETE');
      if (res?.error) return NextResponse.json({ error: res.error });
    }
    return NextResponse.json({ success: true, count: roomIds.length });
  }
  if (action === 'uploadRoomData') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'rooms', 'edit')) return _forbidden();
    const rows = Array.isArray(payload.rows) ? payload.rows : [];
    if (!rows.length) return NextResponse.json({ error: 'No rows to import.' });
    const clean = rows.map(r => ({
      name: String(r.room_name || '').trim(),
      capacity: parseInt(r.capacity, 10) || 0,
    })).filter(r => r.name && r.capacity > 0);
    if (!clean.length) return NextResponse.json({ error: 'No valid rows (need a room name and a positive capacity).' });
    // inventory.rooms has no unique constraint on name to upsert against via
    // on_conflict (it isn't this feature's own table) -- look existing rooms
    // up by name instead, splitting into updates (PATCH by id) and inserts
    // (POST), same net effect as an upsert.
    const existingByName = {};
    for (const part of chunk(clean.map(r => r.name), 150)) {
      const res = await sbInventory(`rooms?select=id,name&name=in.(${part.map(n => encodeURIComponent(n)).join(',')})`);
      if (Array.isArray(res)) res.forEach(r => { existingByName[r.name] = r.id; });
    }
    const toInsert = clean.filter(r => !existingByName[r.name]);
    const toUpdate = clean.filter(r => existingByName[r.name]);
    if (toInsert.length) {
      const res = await sbInventory('rooms', 'POST', toInsert);
      if (res?.error) return NextResponse.json({ error: res.error });
    }
    for (const r of toUpdate) {
      const res = await sbInventory(`rooms?id=eq.${existingByName[r.name]}`, 'PATCH', { capacity: r.capacity });
      if (res?.error) return NextResponse.json({ error: res.error });
    }
    return NextResponse.json({ success: true, count: clean.length });
  }

  // ── Seat allocation engine ───────────────────────────────────────────────
  // criteria: { sort_by: 'token'|'name_english'|one of ALLOC_FIELDS,
  //             sort_dir: 'asc'|'desc', group_by: ''|one of ALLOC_FIELDS,
  //             filters: {class?, category?, version?, session?, status?, source?},
  //             room_ids: [in fill order] }
  // Fills each room to capacity in room_ids order; when group_by is set,
  // candidates are grouped first (each group kept together, sorted groups by
  // group key) so a room is never split across two classes/categories unless
  // a single group overflows past one room's capacity, in which case the
  // overflow continues filling the next room.
  if (action === 'runSeatAllocation') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'edit')) return _forbidden();
    const criteria = payload.criteria || {};
    const roomIds = Array.isArray(criteria.room_ids) ? criteria.room_ids.map(n => parseInt(n, 10)).filter(Boolean) : [];
    if (!roomIds.length) return NextResponse.json({ error: 'Pick at least one room.' });

    const roomsRes = await sbInventory(`rooms?id=in.(${roomIds.join(',')})&select=id,capacity`);
    if (!Array.isArray(roomsRes) || !roomsRes.length) return NextResponse.json({ error: 'Rooms not found.' });
    const roomsById = {}; roomsRes.forEach(r => { roomsById[r.id] = r; });
    const orderedRooms = roomIds.map(id => roomsById[id]).filter(Boolean);

    // Whitelisted (never interpolate an arbitrary client-sent column name
    // into a query string) -- also the full set of fields the Seat
    // Allocation UI now offers for Filter/Sort/Group By (previously only
    // class/category were wired end-to-end here, even though the UI's
    // intent was always "any roster field").
    let q = `admission_applications?select=id,token,name_english,class,category,version,session,status,source,external_key&circular_id=eq.${circularId}&order=id.asc`;
    const filters = criteria.filters || {};
    for (const f of ALLOC_FIELDS) { if (filters[f]) q += `&${f}=eq.${encodeURIComponent(filters[f])}`; }
    const candidates = await sbAdmissionAllRows(q);
    if (candidates?.error) return NextResponse.json({ error: candidates.error });
    if (!Array.isArray(candidates) || !candidates.length) return NextResponse.json({ error: 'No matching candidates to allocate.' });

    const sortBy = ALLOC_FIELDS.concat(['token', 'name_english']).includes(criteria.sort_by) ? criteria.sort_by : 'token';
    const dir = criteria.sort_dir === 'desc' ? -1 : 1;
    const cmp = (a, b) => String(a[sortBy] ?? '').localeCompare(String(b[sortBy] ?? ''), undefined, { numeric: true }) * dir;

    let ordered;
    const groupBy = ALLOC_FIELDS.includes(criteria.group_by) ? criteria.group_by : '';
    if (groupBy) {
      const groups = {};
      candidates.forEach(c => { const k = c[groupBy] || ''; (groups[k] = groups[k] || []).push(c); });
      ordered = Object.keys(groups).sort().flatMap(k => groups[k].sort(cmp));
    } else {
      ordered = candidates.slice().sort(cmp);
    }

    const run = await sbAdmission('seat_allocation_runs', 'POST', {
      circular_id: circularId, criteria_json: criteria, room_ids: roomIds, candidate_count: ordered.length,
    });
    if (run?.error) return NextResponse.json({ error: run.error });
    const runId = run?.[0]?.id;

    let cursor = 0, roomIdx = 0, seatInRoom = 0, overflow = 0;
    const updates = []; // {ids, room_id, seat_start}
    while (cursor < ordered.length && roomIdx < orderedRooms.length) {
      const room = orderedRooms[roomIdx];
      const slice = ordered.slice(cursor, cursor + (room.capacity - seatInRoom));
      slice.forEach((c, i) => updates.push({ id: c.id, room_id: room.id, seat_no: String(seatInRoom + i + 1) }));
      cursor += slice.length;
      seatInRoom += slice.length;
      if (seatInRoom >= room.capacity) { roomIdx++; seatInRoom = 0; }
    }
    if (cursor < ordered.length) overflow = ordered.length - cursor;

    const now = new Date().toISOString();
    for (const u of updates) {
      await sbAdmission(`admission_applications?id=eq.${u.id}`, 'PATCH', {
        room_id: u.room_id, seat_no: u.seat_no, allocation_run_id: runId, updated_at: now,
      });
    }

    return NextResponse.json({ success: true, allocation_run_id: runId, allocated: updates.length, overflow });
  }
  if (action === 'clearAllocation') {
    const runId = parseInt(payload.allocation_run_id, 10);
    let circularId = parseInt(payload.circular_id, 10);
    if (!runId && !circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    if (!isFullAdmin) {
      if (!circularId && runId) {
        const runRows = await sbAdmission(`seat_allocation_runs?id=eq.${runId}&select=circular_id`);
        circularId = (Array.isArray(runRows) && runRows[0]) ? runRows[0].circular_id : null;
      }
      if (!_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'edit')) return _forbidden();
    }
    const q = runId ? `admission_applications?allocation_run_id=eq.${runId}` : `admission_applications?circular_id=eq.${circularId}&allocation_run_id=not.is.null`;
    await sbAdmission(q, 'PATCH', { room_id: null, seat_no: null, allocation_run_id: null, updated_at: new Date().toISOString() });
    if (runId) await sbAdmission(`seat_allocation_runs?id=eq.${runId}`, 'PATCH', { cleared_at: new Date().toISOString() });
    return NextResponse.json({ success: true });
  }

  // ── Live auto-seat-allocation (Part 14) ───────────────────────────────────
  // A persistent, per-filter "keep seating new arrivals" rule, separate from
  // the one-shot batch runSeatAllocation above. See
  // migration_admission_seat_auto_allocation.sql for the ordering/overflow
  // guarantees this encodes: the cursor only ever advances forward by one
  // slot per successful assignment (never recomputed from a scan), so an
  // already-seated candidate is never moved/renumbered by a later arrival,
  // and a full rule leaves the candidate unallocated + bumps overflow_count
  // rather than spilling into an unrelated room.
  if (action === 'listAutoAllocationRules') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ rules: [] });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'view')) return _forbidden();
    const rules = await sbAdmission(`seat_auto_allocation_rules?circular_id=eq.${circularId}&order=created_at.asc`);
    if (rules?.error) return NextResponse.json({ error: rules.error });
    const roomIds = [...new Set((rules || []).flatMap(r => r.room_ids || []))];
    const roomsById = {};
    if (roomIds.length) {
      const roomsRes = await sbInventory(`rooms?id=in.(${roomIds.join(',')})&select=id,name`);
      (Array.isArray(roomsRes) ? roomsRes : []).forEach(r => { roomsById[r.id] = r.name; });
    }
    const out = (rules || []).map(r => ({ ...r, room_names: (r.room_ids || []).map(id => roomsById[id] || `#${id}`) }));
    return NextResponse.json({ rules: out });
  }
  if (action === 'saveAutoAllocationRule') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'edit')) return _forbidden();
    const filters = {};
    for (const f of ALLOC_FIELDS) { if (payload.filters && payload.filters[f]) filters[f] = String(payload.filters[f]); }
    if (!Object.keys(filters).length) return NextResponse.json({ error: 'Pick at least one filter (e.g. Category) so this rule knows which new arrivals to seat.' });
    const roomIds = Array.isArray(payload.room_ids) ? payload.room_ids.map(n => parseInt(n, 10)).filter(Boolean) : [];
    if (!roomIds.length) return NextResponse.json({ error: 'Pick at least one room.' });
    const id = parseInt(payload.id, 10);
    if (id) {
      const r = await sbAdmission(`seat_auto_allocation_rules?id=eq.${id}`, 'PATCH', {
        filters, room_ids: roomIds, active: payload.active !== false, updated_at: new Date().toISOString(),
      });
      if (r?.error) return NextResponse.json({ error: r.error });
      return NextResponse.json({ success: true });
    }
    const r = await sbAdmission('seat_auto_allocation_rules', 'POST', {
      circular_id: circularId, filters, room_ids: roomIds, active: payload.active !== false,
    });
    if (r?.error) return NextResponse.json({ error: r.error });
    return NextResponse.json({ success: true, id: r?.[0]?.id });
  }
  if (action === 'toggleAutoAllocationRuleActive') {
    const id = parseInt(payload.id, 10);
    if (!id) return NextResponse.json({ error: 'Missing id.' });
    if (!isFullAdmin) {
      const rows = await sbAdmission(`seat_auto_allocation_rules?id=eq.${id}&select=circular_id`);
      const circularId = (Array.isArray(rows) && rows[0]) ? rows[0].circular_id : null;
      if (!_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'edit')) return _forbidden();
    }
    await sbAdmission(`seat_auto_allocation_rules?id=eq.${id}`, 'PATCH', { active: !!payload.active, updated_at: new Date().toISOString() });
    return NextResponse.json({ success: true });
  }
  if (action === 'deleteAutoAllocationRule') {
    const id = parseInt(payload.id, 10);
    if (!id) return NextResponse.json({ error: 'Missing id.' });
    if (!isFullAdmin) {
      const rows = await sbAdmission(`seat_auto_allocation_rules?id=eq.${id}&select=circular_id`);
      const circularId = (Array.isArray(rows) && rows[0]) ? rows[0].circular_id : null;
      if (!_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'edit')) return _forbidden();
    }
    await sbAdmission(`seat_auto_allocation_rules?id=eq.${id}`, 'DELETE');
    return NextResponse.json({ success: true });
  }

  // ── Live Seat Plan Studio (Multi-date schedules, live matrix, 6 sheets, BulkSMSBD) ──
  const BULKSMSBD_CODE_MEANINGS = {
    '202': 'SMS Submitted Successfully',
    '1001': 'Invalid Number',
    '1002': 'Sender ID not correct / disabled',
    '1003': 'Required fields missing',
    '1005': 'Internal Error',
    '1006': 'Balance Validity Not Available',
    '1007': 'Balance Insufficient',
    '1011': 'User ID not found',
    '1012': 'Masking SMS must be Bengali',
    '1013': 'Sender ID not found',
    '1014': 'Sender Type Name not found',
    '1015': 'Sender ID has no valid gateway',
    '1016': 'Sender Type Active Price Info not found',
    '1017': 'Sender Type Price Info not found',
    '1018': 'Account Owner Disabled',
    '1019': 'Sender Type Price Disabled',
    '1020': 'Parent Account not found',
    '1021': 'Parent Active Price not found',
    '1031': 'Account Not Verified',
    '1032': 'IP Not Whitelisted',
  };
  async function _upsertAdmissionSetting(key, value) {
    const existing = await sbAdmission(`admission_settings?key=eq.${encodeURIComponent(key)}&select=key`);
    const now = new Date().toISOString();
    if (Array.isArray(existing) && existing.length) {
      return await sbAdmission(`admission_settings?key=eq.${encodeURIComponent(key)}`, 'PATCH', { value, updated_at: now });
    }
    return await sbAdmission('admission_settings', 'POST', { key, value, updated_at: now });
  }
  async function _getAdmissionSetting(key) {
    const rows = await sbAdmission(`admission_settings?key=eq.${encodeURIComponent(key)}&select=value`);
    return (Array.isArray(rows) && rows[0]) ? rows[0].value : null;
  }

  if (action === 'getSeatPlanStudioData') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    const perms = isFullAdmin ? null : await _getCommitteePerms(user_id, circularId);
    if (!isFullAdmin && !_tabOk(false, perms, 'alloc', 'view')) return _forbidden();
    const canEdit = isFullAdmin || _tabOk(false, perms, 'alloc', 'edit');

    const candSelect = 'id,token,external_key,tracking_id,index_id,class,version,category,status,source,name_english,name_bangla,father_name,mother_name,mobile,father_contact,mother_contact,room_id,seat_no,scan_values,extra_fields,created_at';
    const [candRows, roomRows, bldgRows, schedSetting, customColsSetting, smsSetting, roomLayoutsSetting, campusMapSetting, receptionSetting, scanOptRows, circRows] = await Promise.all([
      sbAdmissionAllRows(`admission_applications?select=${candSelect}&circular_id=eq.${circularId}&order=id.asc`),
      sbInventory('rooms?select=id,name,capacity,building_id&order=name.asc'),
      sbInventory('buildings?select=id,name'),
      _getAdmissionSetting(`seat_plan_schedules_${circularId}`),
      _getAdmissionSetting('custom_merged_columns'),
      _getAdmissionSetting('seat_plan_sms_config'),
      _getAdmissionSetting('seat_plan_room_layouts'),
      _getAdmissionSetting('seat_plan_campus_map'),
      // Reception Plan (play-card lines grouping rooms for exam-day field
      // reception + guardian hand-over) is genuinely per-circular -- unlike
      // seat_plan_campus_map above (one shared physical campus, reused by
      // every circular's /seat/[code] link), different circulars test
      // different classes/rooms on different dates, so this can't live
      // inside that same global record.
      _getAdmissionSetting(`seat_plan_reception_${circularId}`),
      sbAdmission(`candidate_scan_options?circular_id=eq.${circularId}&order=sort_order.asc,id.asc`),
      sbAdmission(`exam_circulars?id=eq.${circularId}&select=id,name,session_id`),
    ]);
    if (candRows?.error) return NextResponse.json({ error: candRows.error });
    const bldgById = {};
    (Array.isArray(bldgRows) ? bldgRows : []).forEach(b => { bldgById[b.id] = b.name; });
    const rooms = (Array.isArray(roomRows) ? roomRows : []).map(r => ({
      id: r.id,
      room_name: r.name,
      capacity: parseInt(r.capacity, 10) || 0,
      building: r.building_id ? (bldgById[r.building_id] || null) : null,
    }));
    const schedules = Array.isArray(schedSetting?.schedules)
      ? schedSetting.schedules
      : (Array.isArray(schedSetting) ? schedSetting : []);
    const circ = (Array.isArray(circRows) && circRows[0]) || null;
    let sessionName = '';
    if (circ && circ.session_id) {
      const sRows = await sbAdmission(`exam_sessions?id=eq.${circ.session_id}&select=name`);
      if (Array.isArray(sRows) && sRows[0]) sessionName = sRows[0].name || '';
    }
    const smsCfg = (smsSetting && typeof smsSetting === 'object') ? smsSetting : {};
    return NextResponse.json({
      candidates: Array.isArray(candRows) ? candRows : [],
      rooms,
      schedules,
      room_layouts: (roomLayoutsSetting && typeof roomLayoutsSetting === 'object') ? roomLayoutsSetting : {},
      campus_map: (campusMapSetting && typeof campusMapSetting === 'object') ? campusMapSetting : null,
      reception_plan: (receptionSetting && typeof receptionSetting === 'object' && Array.isArray(receptionSetting.lines))
        ? receptionSetting
        : { lines: [], published: false },
      custom_columns: Array.isArray(customColsSetting) ? customColsSetting : [],
      scan_options: Array.isArray(scanOptRows) ? scanOptRows : [],
      sms_config: {
        sender_id: smsCfg.sender_id || '8809617611050',
        api_key: canEdit ? (smsCfg.api_key || '') : '',
        has_api_key: !!smsCfg.api_key,
      },
      circular_name: circ ? circ.name : '',
      session_name: sessionName,
      can_edit: canEdit,
    });
  }

  if (action === 'saveSeatPlanRoomLayouts') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!isFullAdmin) {
      if (!circularId || !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'edit')) return _forbidden();
    }
    const room_layouts = (payload.room_layouts && typeof payload.room_layouts === 'object') ? payload.room_layouts : {};
    const res = await _upsertAdmissionSetting('seat_plan_room_layouts', room_layouts);
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ success: true });
  }

  if (action === 'saveSeatPlanCampusMap') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!isFullAdmin) {
      if (!circularId || !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'edit')) return _forbidden();
    }
    const campus_map = (payload.campus_map && typeof payload.campus_map === 'object') ? payload.campus_map : {};
    const res = await _upsertAdmissionSetting('seat_plan_campus_map', campus_map);
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ success: true });
  }

  if (action === 'saveSeatPlanReceptionPlan') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    if (!isFullAdmin) {
      if (!_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'edit')) return _forbidden();
    }
    const lines = Array.isArray(payload.lines) ? payload.lines : [];
    const published = !!payload.published;
    const res = await _upsertAdmissionSetting(`seat_plan_reception_${circularId}`, { lines, published, updated_at: new Date().toISOString() });
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ success: true });
  }

  if (action === 'saveSeatPlanSchedules') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'edit')) return _forbidden();
    const schedules = Array.isArray(payload.schedules) ? payload.schedules : [];
    const res = await _upsertAdmissionSetting(`seat_plan_schedules_${circularId}`, { schedules, updated_at: new Date().toISOString() });
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ success: true });
  }

  if (action === 'applySeatPlanSchedule') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'edit')) return _forbidden();
    const schedules = Array.isArray(payload.schedules) ? payload.schedules : null;
    const assignments = Array.isArray(payload.assignments) ? payload.assignments : [];
    const clearIds = Array.isArray(payload.clear_ids) ? payload.clear_ids.map(n => parseInt(n, 10)).filter(Boolean) : [];
    const now = new Date().toISOString();

    if (schedules !== null) {
      const saveRes = await _upsertAdmissionSetting(`seat_plan_schedules_${circularId}`, { schedules, updated_at: now });
      if (saveRes?.error) return NextResponse.json({ error: saveRes.error });
    }
    for (const part of chunk(clearIds, 150)) {
      const res = await sbAdmission(`admission_applications?circular_id=eq.${circularId}&id=in.(${part.join(',')})`, 'PATCH', {
        room_id: null, room_no: null, seat_no: null, updated_at: now,
      });
      if (res?.error) return NextResponse.json({ error: res.error });
    }
    const cleanAssignments = assignments
      .map(a => ({ id: parseInt(a.id, 10), room_id: parseInt(a.room_id, 10), seat_no: String(a.seat_no ?? '') }))
      .filter(a => a.id && a.room_id);
    const roomNameById = {};
    const uniqRoomIds = [...new Set(cleanAssignments.map(a => a.room_id))];
    if (uniqRoomIds.length) {
      const rRows = await sbInventory(`rooms?id=in.(${uniqRoomIds.join(',')})&select=id,name`);
      if (Array.isArray(rRows)) rRows.forEach(r => { roomNameById[r.id] = r.name || ''; });
    }
    for (const part of chunk(cleanAssignments, 25)) {
      const results = await Promise.all(part.map(a =>
        sbAdmission(`admission_applications?id=eq.${a.id}&circular_id=eq.${circularId}`, 'PATCH', {
          room_id: a.room_id, room_no: roomNameById[a.room_id] || null, seat_no: a.seat_no, updated_at: now,
        })
      ));
      const err = results.find(r => r && r.error);
      if (err) return NextResponse.json({ error: err.error });
    }
    return NextResponse.json({ success: true, allocated: cleanAssignments.length, cleared: clearIds.length });
  }

  if (action === 'getSeatPlanPhotosByIds') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ photos: {} });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'view')) return _forbidden();
    const ids = Array.isArray(payload.ids) ? [...new Set(payload.ids.map(n => parseInt(n, 10)).filter(Boolean))] : [];
    const photos = {};
    for (const part of chunk(ids, 80)) {
      const rows = await sbAdmission(`admission_applications?circular_id=eq.${circularId}&id=in.(${part.join(',')})&select=id,student_photo`);
      if (Array.isArray(rows)) rows.forEach(r => { if (r.student_photo) photos[r.id] = r.student_photo; });
    }
    return NextResponse.json({ photos });
  }

  if (action === 'saveSeatPlanSmsConfig') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!isFullAdmin) {
      if (!circularId || !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'edit')) return _forbidden();
    }
    const existing = (await _getAdmissionSetting('seat_plan_sms_config')) || {};
    const api_key = payload.api_key !== undefined ? String(payload.api_key).trim() : (existing.api_key || '');
    const sender_id = payload.sender_id !== undefined ? String(payload.sender_id).trim() : (existing.sender_id || '');
    const res = await _upsertAdmissionSetting('seat_plan_sms_config', { api_key, sender_id });
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ success: true });
  }

  if (action === 'sendSeatPlanSmsBatch') {
    const circularId = parseInt(payload.circular_id, 10);
    const scheduleId = String(payload.schedule_id || '').trim();
    if (!circularId || !scheduleId) return NextResponse.json({ error: 'Missing circular or schedule.' });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'alloc', 'edit')) return _forbidden();
    const items = Array.isArray(payload.items) ? payload.items : [];
    if (!items.length) return NextResponse.json({ error: 'No SMS recipients in batch.' });

    const savedCfg = (await _getAdmissionSetting('seat_plan_sms_config')) || {};
    const apiKey = String(payload.api_key || savedCfg.api_key || '').trim();
    const senderId = String(payload.sender_id || savedCfg.sender_id || '').trim();
    if (!apiKey || !senderId) return NextResponse.json({ error: 'Configure BulkSMSBD API Key and Sender ID first.' });

    const schedSetting = await _getAdmissionSetting(`seat_plan_schedules_${circularId}`);
    const schedules = Array.isArray(schedSetting?.schedules)
      ? schedSetting.schedules
      : (Array.isArray(schedSetting) ? schedSetting : []);
    const sched = schedules.find(s => s && s.id === scheduleId);
    const smsLog = (sched && sched.sms_log && typeof sched.sms_log === 'object') ? { ...sched.sms_log } : {};
    const force = !!payload.force;

    let sent = 0, failed = 0, skipped = 0;
    const results = [];
    for (const item of items) {
      const appId = String(item.id || '');
      const phone = String(item.phone || '').replace(/\D/g, '');
      const message = String(item.message || '').trim();
      if (!force && appId && smsLog[appId] && String(smsLog[appId].code) === '202') {
        skipped++;
        results.push({ id: appId, skipped: true, ...smsLog[appId] });
        continue;
      }
      if (!phone || !message) {
        failed++;
        const entry = { code: '1003', meaning: 'Missing phone or message', sent_at: new Date().toISOString() };
        if (appId) smsLog[appId] = entry;
        results.push({ id: appId, ...entry });
        continue;
      }
      const normalizedPhone = phone.length === 10 ? ('880' + phone) : (phone.length === 11 && phone.startsWith('0') ? ('88' + phone) : phone);
      const url = `http://bulksmsbd.net/api/smsapi?api_key=${encodeURIComponent(apiKey)}&type=text&number=${encodeURIComponent(normalizedPhone)}&senderid=${encodeURIComponent(senderId)}&message=${encodeURIComponent(message)}`;
      try {
        const resp = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(15000) });
        const rawText = (await resp.text()).trim();
        let code = rawText;
        let extraMsg = '';
        try {
          const parsed = JSON.parse(rawText);
          if (parsed && parsed.response_code !== undefined) code = String(parsed.response_code);
          if (parsed && (parsed.success_message || parsed.error_message)) extraMsg = String(parsed.success_message || parsed.error_message);
        } catch {}
        const meaning = BULKSMSBD_CODE_MEANINGS[code] || extraMsg || `Response: ${rawText.slice(0, 80)}`;
        const entry = { code, meaning, phone: normalizedPhone, sent_at: new Date().toISOString() };
        if (code === '202') sent++; else failed++;
        if (appId) smsLog[appId] = entry;
        results.push({ id: appId, ...entry });
      } catch (err) {
        failed++;
        const entry = { code: 'ERR', meaning: String((err && err.message) || 'Network error'), phone: normalizedPhone, sent_at: new Date().toISOString() };
        if (appId) smsLog[appId] = entry;
        results.push({ id: appId, ...entry });
      }
    }

    if (sched) {
      sched.sms_log = smsLog;
      await _upsertAdmissionSetting(`seat_plan_schedules_${circularId}`, { schedules, updated_at: new Date().toISOString() });
    }
    return NextResponse.json({ success: true, sent, failed, skipped, results, sms_log: smsLog });
  }

  // ── Photo bulk upload by admin-selected match field ──────────────────────
  // VortiBD's own "download all candidate photos" export comes as four
  // separate folders (applicant/father/mother/local guardian), so the admin
  // uploads each folder's files as its own batch, picking which of the
  // native photo columns (shared with the native application editor) that
  // batch fills. Matching accepts any CORE_FIELD/built-in Form Field column
  // directly, or a custom (non-built-in) Form Field via "extra:<field key>"
  // read out of extra_fields via PostgREST's ->> operator.
  const PHOTO_FIELDS = ['student_photo', 'father_photo', 'mother_photo', 'guardian_photo'];
  if (action === 'bulkPhotoUploadByMatchKey') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'photos', 'edit')) return _forbidden();
    const photoField = PHOTO_FIELDS.includes(payload.photo_field) ? payload.photo_field : 'student_photo';
    const rawMatchField = String(payload.match_field || 'token');
    let filterKey;
    if (rawMatchField.startsWith('extra:')) {
      const key = rawMatchField.slice(6);
      if (!key) return NextResponse.json({ error: 'Invalid match field.' });
      filterKey = `extra_fields->>${encodeURIComponent(key)}`;
    } else if (CORE_FIELDS.includes(rawMatchField) || rawMatchField === 'external_key' || BUILTIN_FORM_FIELD_KEYS.has(rawMatchField)) {
      filterKey = rawMatchField;
    } else {
      return NextResponse.json({ error: 'Invalid match field.' });
    }
    const jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
    if (!jobs.length) return NextResponse.json({ error: 'No photos to upload.' });
    let succeeded = 0;
    const failed = [];
    for (const job of jobs) {
      const value = String(job.match_value || '').trim();
      if (!value || !job.photo_base64) { failed.push(job.match_value || '(blank)'); continue; }
      const res = await sbAdmission(`admission_applications?circular_id=eq.${circularId}&${filterKey}=eq.${encodeURIComponent(value)}`, 'PATCH',
        { [photoField]: job.photo_base64, updated_at: new Date().toISOString() });
      if (res && res.error) failed.push(value); else succeeded++;
    }
    return NextResponse.json({ success: true, succeeded, failed, total: jobs.length });
  }

  if (action === 'listCandidatesForPhotoSync') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    if (!isFullAdmin) {
      const perms = await _getCommitteePerms(user_id, circularId);
      if (!_tabOk(false, perms, 'photos', 'edit') && !_tabOk(false, perms, 'import', 'edit')) return _forbidden();
    }
    const overwrite = !!payload.overwrite;
    const rawMatchField = String(payload.match_field || 'auto').trim() || 'auto';
    let selectCols;
    let extraKey = '';
    if (rawMatchField === 'auto') {
      selectCols = 'id,token,tracking_id,external_key,student_photo';
    } else if (rawMatchField.startsWith('extra:')) {
      extraKey = rawMatchField.slice(6);
      if (!extraKey) return NextResponse.json({ error: 'Invalid tracking ID field.' });
      selectCols = 'id,extra_fields,student_photo';
    } else if (CORE_FIELDS.includes(rawMatchField) || rawMatchField === 'external_key' || rawMatchField === 'tracking_id' || BUILTIN_FORM_FIELD_KEYS.has(rawMatchField)) {
      selectCols = `id,${rawMatchField},student_photo`;
    } else {
      return NextResponse.json({ error: 'Invalid tracking ID field.' });
    }

    const allRows = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await sbAdmission(`admission_applications?circular_id=eq.${circularId}&select=${selectCols}&order=id.asc&limit=1000&offset=${offset}`);
      if (page?.error) return NextResponse.json({ error: page.error });
      const arr = Array.isArray(page) ? page : [];
      allRows.push(...arr);
      if (arr.length < 1000) break;
    }

    let already_have_photo = 0;
    let missing_tracking_id = 0;
    const items = [];
    for (const r of allRows) {
      const hasPhoto = String(r.student_photo || '').trim() !== '';
      if (hasPhoto) already_have_photo++;
      let tid = '';
      if (rawMatchField === 'auto') tid = String(r.token || r.tracking_id || r.external_key || '').trim();
      else if (extraKey) tid = String((r.extra_fields && r.extra_fields[extraKey]) || '').trim();
      else tid = String(r[rawMatchField] || '').trim();
      if (!tid) {
        missing_tracking_id++;
        continue;
      }
      if (overwrite || !hasPhoto) items.push({ id: r.id, tracking_id: tid });
    }

    return NextResponse.json({
      success: true,
      total_candidates: allRows.length,
      already_have_photo,
      missing_tracking_id,
      items,
    });
  }

  if (action === 'syncVortibdPhotosBatch') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    if (!isFullAdmin) {
      const perms = await _getCommitteePerms(user_id, circularId);
      if (!_tabOk(false, perms, 'photos', 'edit') && !_tabOk(false, perms, 'import', 'edit')) return _forbidden();
    }
    const rawItems = Array.isArray(payload.items) ? payload.items.slice(0, 50) : [];
    const items = rawItems
      .map(it => ({ id: parseInt(it && it.id, 10), tracking_id: String((it && it.tracking_id) || '').trim() }))
      .filter(it => it.id && it.tracking_id);

    const uniqueTids = [...new Set(items.map(it => it.tracking_id))];
    const photoCache = new Map();
    for (const part of chunk(uniqueTids, 10)) {
      const fetched = await Promise.all(part.map(async tid => [tid, await _vortibdFetchAdmitcardPhotoDetailed(tid)]));
      fetched.forEach(([tid, result]) => photoCache.set(tid, result));
    }

    let synced = 0;
    let not_found = 0;
    let api_errors = 0;
    let failed = 0;
    let sample_error = null;
    let sample_tracking_id = null;
    const toPatch = [];
    for (const it of items) {
      const result = photoCache.get(it.tracking_id) || { url: '', error: null };
      if (result.error) {
        api_errors++;
        if (!sample_error) {
          sample_error = result.error;
          sample_tracking_id = it.tracking_id;
        }
      } else if (!result.url) {
        not_found++;
      } else {
        toPatch.push({ id: it.id, photoUrl: result.url });
      }
    }

    const now = new Date().toISOString();
    for (const part of chunk(toPatch, 10)) {
      const results = await Promise.all(part.map(async p => {
        const res = await sbAdmission(`admission_applications?id=eq.${p.id}&circular_id=eq.${circularId}`, 'PATCH', {
          student_photo: p.photoUrl,
          updated_at: now,
        });
        return !(res && res.error);
      }));
      results.forEach(ok => { if (ok) synced++; else failed++; });
    }

    return NextResponse.json({
      success: true,
      synced,
      not_found,
      api_errors,
      failed,
      sample_error,
      sample_tracking_id,
      processed: items.length,
    });
  }

  // ── Printing ─────────────────────────────────────────────────────────────
  if (action === 'getSignatureSheetData') {
    const roomId = parseInt(payload.room_id, 10);
    const circularId = parseInt(payload.circular_id, 10);
    if (!roomId || !circularId) return NextResponse.json({ error: 'Missing room or circular.' });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'print', 'view')) return _forbidden();
    const room = await sbInventory(`rooms?id=eq.${roomId}&select=id,name,capacity`);
    // room_id alone isn't enough to scope this any more -- rooms are shared
    // portal-wide, so two different circulars could both have allocated
    // candidates into the same physical room at different times. Always
    // filter by this circular too, or a signature sheet could silently mix
    // in another circular's candidates.
    const cands = await sbAdmission(`admission_applications?room_id=eq.${roomId}&circular_id=eq.${circularId}&select=token,name_english,seat_no,student_photo,class,category&order=seat_no.asc`);
    const roomOut = room?.[0] ? { id: room[0].id, room_name: room[0].name, capacity: room[0].capacity } : null;
    return NextResponse.json({ room: roomOut, candidates: Array.isArray(cands) ? cands : [] });
  }
  if (action === 'getTokenListData') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ candidates: [] });
    if (!isFullAdmin && !_tabOk(false, await _getCommitteePerms(user_id, circularId), 'print', 'view')) return _forbidden();
    let q = `admission_applications?select=token,name_english,class,category,room_id,seat_no&circular_id=eq.${circularId}&order=token.asc,id.asc`;
    if (payload.class)    q += `&class=eq.${encodeURIComponent(payload.class)}`;
    if (payload.category) q += `&category=eq.${encodeURIComponent(payload.category)}`;
    if (payload.room_id)  q += `&room_id=eq.${parseInt(payload.room_id, 10) || 0}`;
    if (Array.isArray(payload.ids) && payload.ids.length) q += `&id=in.(${payload.ids.map(n => parseInt(n, 10)).filter(Boolean).join(',')})`;
    const rows = await sbAdmissionAllRows(q);
    if (rows?.error) return NextResponse.json({ error: rows.error });
    return NextResponse.json({ candidates: Array.isArray(rows) ? rows : [] });
  }

  // ── Dual QR scan ─────────────────────────────────────────────────────────
  // scope: {class?, category?, room_id?} -- re-validated server-side so a
  // scan whose candidate falls outside the admin's chosen scope is rejected,
  // not just hidden in the UI.
  function scopeMatches(c, scope) {
    if (!scope) return true;
    if (scope.class && c.class !== scope.class) return false;
    if (scope.category && c.category !== scope.category) return false;
    if (scope.room_id && String(c.room_id) !== String(scope.room_id)) return false;
    return true;
  }
  // Tries token -> external_key -> tracking_id -> index_id in turn, so the
  // same Scan tool works for both VortiBD-sourced and native, admin-created
  // applications (Part 8 merge) in one pass.
  async function findCandidateByCode(circularId, code) {
    const c = encodeURIComponent(String(code || '').trim());
    if (!c || !circularId) return null;
    for (const field of ['token', 'external_key', 'tracking_id', 'index_id']) {
      const rows = await sbAdmission(`admission_applications?circular_id=eq.${circularId}&${field}=eq.${c}&select=*`);
      if (Array.isArray(rows) && rows.length) return rows[0];
    }
    return null;
  }
  // Part 15: the client now resolves most scans against its own
  // already-loaded roster (_admCandAllCandidates, reloaded fresh whenever a
  // scan session starts) and sends the resolved candidate_id straight
  // through -- a primary-key lookup, always indexed, trivially cheap --
  // instead of forcing findCandidateByCode's by-code search (indexed as of
  // migration_admission_applications_scan_lookup_indexes.sql, but still a
  // real query) on every single scan. code-based lookup stays as the
  // fallback for a stale local cache (a candidate imported mid-session) or
  // manual entry misses -- correctness never depends on the client's
  // snapshot being perfectly fresh, only the common case gets fast-pathed.
  // circular_id is re-checked on the id path so a stale/forged candidate_id
  // can never resolve a row from a different circular.
  async function _resolveScanCandidate(circularId, payload) {
    const candidateId = parseInt(payload.candidate_id, 10);
    if (candidateId) {
      const rows = await sbAdmission(`admission_applications?id=eq.${candidateId}&circular_id=eq.${circularId}&select=*`);
      if (Array.isArray(rows) && rows[0]) return rows[0];
    }
    return findCandidateByCode(circularId, payload.code);
  }
  // ── Blind entry ─────────────────────────────────────────────────────────
  // A 'form' scan option with config.blind = { show, label, find } is marked by
  // code only: the chosen column is shown in place of the name and photo.
  // find 'show' = that column is also what is scanned or typed.
  function _blindColumn(key) {
    if (['token', 'tracking_id', 'index_id', 'external_key', 'seat_no'].includes(key)) return key;
    if (/^custom:[A-Za-z0-9_]+$/.test(String(key || ''))) return key;
    const extra = /^extra:([A-Za-z0-9_]+)$/.exec(String(key || ''));
    return extra ? `extra_fields->>${extra[1]}` : null;
  }
  async function _blindFor(circularId, optionKey) {
    const rows = await sbAdmission(`scan_options?circular_id=eq.${circularId}&key=eq.${encodeURIComponent(optionKey)}&select=behavior,config`);
    const option = Array.isArray(rows) ? rows[0] : null;
    const blind = option?.behavior === 'form' ? option.config?.blind : null;
    return blind && _blindColumn(blind.show) ? blind : null;
  }
  // True for a committee member whose only way to candidates is blind marking.
  async function _blindOnly(circularId, perms) {
    if (_tabOk(false, perms, 'candidates', 'view') || _tabOk(false, perms, 'applications', 'view')) return false;
    const mine = Array.isArray(perms?.scan_options) ? perms.scan_options : [];
    if (!mine.length) return false;
    const rows = await sbAdmission(`scan_options?circular_id=eq.${circularId}&select=key,behavior,config`);
    if (!Array.isArray(rows)) return true;
    return mine.every(key => {
      const option = rows.find(r => r.key === key);
      return !option || (option.behavior === 'form' && !!option.config?.blind);
    });
  }
  async function _virtualColumn(circularId, show) {
    const [defs, combines, fields, sample] = await Promise.all([
      _getAdmissionSetting('custom_merged_columns'),
      _getAdmissionSetting('field_value_combines'),
      _getAdmissionSetting('form_fields_json'),
      sbAdmission(`admission_applications?circular_id=eq.${circularId}&select=*&limit=1`),
    ]);
    const def = (Array.isArray(defs) ? defs : []).find(d => `custom:${d.id}` === show);
    if (!def) return { error: 'The virtual column chosen for blind entry no longer exists. Choose it again.' };
    const headers = (def.parts || []).filter(p => p.kind !== 'text').map(p => String(p.header || ''));
    const bad = headers.find(h => VIRTUAL_UNREADABLE.test(h));
    if (bad) return { error: `"${def.header}" uses ${bad}, which blind entry cannot calculate.` };
    const columns = new Set(Object.keys((Array.isArray(sample) && sample[0]) || {}).filter(k => k !== 'extra_fields'));
    const labels = Object.fromEntries((Array.isArray(fields) ? fields : []).map(f => [f.key, f.label]));
    const context = { columns, labels, combines: combines?.[circularId] || {} };
    return { def, headers, columns, read: row => virtualValue(def, row, context), signature: JSON.stringify([def, context.combines, labels]) };
  }
  // The codes are calculated, so the database cannot search them. They are
  // worked out for the whole circular and kept for a minute.
  async function _virtualMatches(circularId, virtual, code) {
    const want = codeKey(code);
    const cacheKey = `${circularId}:${virtual.signature}`;
    let cached = blindCodeIndex.get(cacheKey);
    const age = cached ? Date.now() - cached.at : Infinity;
    if (age > 60000 || (!cached.ids.has(want) && age > 5000)) {
      const select = new Set(['id', 'tracking_id', 'token', 'external_key', 'seat_no', ...virtual.headers.filter(h => virtual.columns.has(h))]);
      if (virtual.headers.some(h => !virtual.columns.has(h))) select.add('extra_fields');
      const rows = await sbAdmissionAllRows(`admission_applications?select=${[...select].join(',')}&circular_id=eq.${circularId}&order=id`);
      if (!Array.isArray(rows)) return [];
      const ids = new Map();
      rows.forEach(r => {
        const key = codeKey(virtual.read(r));
        if (!ids.has(key)) ids.set(key, []);
        ids.get(key).push(r.id);
      });
      cached = { at: Date.now(), ids };
      blindCodeIndex.set(cacheKey, cached);
    }
    const found = want ? cached.ids.get(want) : null;
    if (!found) return [];
    const rows = await sbAdmission(`admission_applications?circular_id=eq.${circularId}&id=in.(${found.slice(0, 50).join(',')})&select=*`);
    // checked again on the current row, in case it changed since
    return (Array.isArray(rows) ? rows : []).filter(r => codeKey(virtual.read(r)) === want);
  }
  // How to read one column of a candidate, calculated or stored. 'tracking_id'
  // falls back to the token, as it does on screen and on the printed pages.
  async function _blindReader(circularId, column) {
    if (!_blindColumn(column)) return { error: 'That column cannot be used for blind entry.' };
    if (column.startsWith('custom:')) return _virtualColumn(circularId, column);
    return {
      read: row => String((column.startsWith('extra:') ? row.extra_fields?.[column.slice(6)]
        : column === 'tracking_id' ? row.tracking_id || row.token || row.external_key : row[column]) ?? ''),
    };
  }
  // Which column is scanned or typed; null = token, index ID or tracking ID.
  function _blindFindColumn(blind) {
    if (blind.find === 'codes') return null;
    return !blind.find || blind.find === 'show' ? blind.show : blind.find;
  }
  async function _blindMatches(circularId, code, column) {
    if (!column) {
      const one = await findCandidateByCode(circularId, code);
      return { matches: one ? [one] : [] };
    }
    const reader = await _blindReader(circularId, column);
    if (reader.error) return reader;
    if (reader.def) return { matches: await _virtualMatches(circularId, reader, code) };
    const value = encodeURIComponent(`"${code.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);
    const filter = column === 'tracking_id'
      ? `or=(tracking_id.eq.${value},token.eq.${value},external_key.eq.${value})`
      : `${_blindColumn(column)}=eq.${encodeURIComponent(code)}`;
    const rows = await sbAdmission(`admission_applications?circular_id=eq.${circularId}&${filter}&select=*&limit=50`);
    return { matches: (Array.isArray(rows) ? rows : []).filter(r => reader.read(r) === code) };
  }
  async function _findBlind(circularId, payload, blind) {
    const code = String(payload.code || '').trim();
    if (!code) return { error: 'Scan or type a code.' };
    const shownAs = await _blindReader(circularId, blind.show);
    if (shownAs.error) return shownAs;
    const found = await _blindMatches(circularId, code, _blindFindColumn(blind));
    if (found.error) return found;
    const matches = found.matches;
    if (!matches.length) return { error: `No candidate matches "${code}".` };
    const inScope = matches.filter(c => scopeMatches(c, payload.scope));
    if (!inScope.length) return { error: 'This code is outside the selected scope.' };
    // never guess whose mark it is
    if (inScope.length > 1) return { error: `More than one candidate has the code "${code}". Lock the class or room under Scope first.` };
    const candidate = inScope[0];
    return { candidate, code: shownAs.read(candidate) };
  }
  function _blindView(candidate, code, optionKey) {
    return { id: candidate.id, blind_code: String(code ?? ''), scan_values: { [optionKey]: (candidate.scan_values || {})[optionKey] } };
  }
  if (action === 'lookupCandidateByToken') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    const perms = isFullAdmin ? null : await _getCommitteePerms(user_id, circularId);
    if (!isFullAdmin && !_tabOk(false, perms, 'scan', 'view')) return _forbidden();
    const optionKey = String(payload.option_key || '').trim();
    const blind = optionKey ? await _blindFor(circularId, optionKey) : null;
    if (blind) {
      // Blind entry: only the chosen code leaves the server, never who it is.
      if (!isFullAdmin && !_scanOk(false, perms, optionKey)) return _forbidden();
      const found = await _findBlind(circularId, payload, blind);
      if (found.error) return NextResponse.json({ error: found.error });
      return NextResponse.json({ candidate: _blindView(found.candidate, found.code, optionKey) });
    }
    if (!isFullAdmin && await _blindOnly(circularId, perms)) return _forbidden();
    const candidate = await _resolveScanCandidate(circularId, payload);
    if (!candidate) return NextResponse.json({ error: `No candidate matches "${payload.code}".` });
    if (!scopeMatches(candidate, payload.scope)) return NextResponse.json({ error: 'This candidate is outside the selected scope.', out_of_scope: true, candidate });
    return NextResponse.json({ candidate });
  }
  // ── Part 10: fully dynamic Scan Options -- replaces the old fixed
  // Submission/Attendance modes, Custom Tags (Part 4), and Marks Entry with
  // one admin-defined system. An option is 'status' (simple one-tap mark),
  // 'tag' (lock one field+value, then scan many), or 'form' (multi-field
  // entry per scan). Every scan is logged to scan_option_history
  // (append-only), generalized from the old candidate_tag_scans so ALL
  // behavior types get history, not just tags. migration_admission_scan_
  // options.sql seeded 'submission'/'attendance' as ordinary status options
  // (and migrated any existing Tags/Marks data) for every existing circular
  // -- nothing here treats them as special any more.
  function _slugifyTagKey(label) {
    return String(label || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'option';
  }
  if (action === 'listScanOptions') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ options: [] });
    // Low-sensitivity metadata (labels/behavior/config), not candidate data
    // -- readable by anyone with at least view on either tab that uses it.
    if (!isFullAdmin) {
      const perms = await _getCommitteePerms(user_id, circularId);
      if (!_tabOk(false, perms, 'scan', 'view') && !_tabOk(false, perms, 'candidates', 'view')) return NextResponse.json({ options: [] });
    }
    const rows = await sbAdmission(`scan_options?circular_id=eq.${circularId}&order=sort_order.asc,created_at.asc`);
    return NextResponse.json({ options: Array.isArray(rows) ? rows : [] });
  }
  if (action === 'saveScanOption') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    const label = String(payload.label || '').trim();
    if (!label) return NextResponse.json({ error: 'A name is required.' });
    const id = parseInt(payload.id, 10);
    if (id) {
      // behavior and key are immutable once created -- scan_values/history
      // already reference the key by value, and switching behavior would
      // make existing recorded values meaningless.
      const config = (payload.config && typeof payload.config === 'object') ? payload.config : {};
      // a column the server cannot read would silently show names again
      if (config.blind && !_blindColumn(config.blind.show)) return NextResponse.json({ error: 'That column cannot be used for blind entry.' });
      if (config.blind) {
        for (const column of [config.blind.show, _blindFindColumn(config.blind)].filter(Boolean)) {
          const reader = await _blindReader(parseInt(payload.circular_id, 10), String(column));
          if (reader.error) return NextResponse.json({ error: reader.error });
        }
      }
      const res = await sbAdmission(`scan_options?id=eq.${id}`, 'PATCH', { label, config });
      if (res?.error) return NextResponse.json({ error: res.error });
      return NextResponse.json({ success: true, id });
    }
    const behavior = ['status', 'tag', 'form'].includes(payload.behavior) ? payload.behavior : 'status';
    const config = behavior === 'tag'
      ? { type: ['toggle', 'text', 'dropdown'].includes(payload.type) ? payload.type : 'toggle', options: Array.isArray(payload.options) ? payload.options.map(String).filter(Boolean) : [] }
      : behavior === 'form' ? { fields: [] } : {};
    const key = _slugifyTagKey(label);
    const existing = await sbAdmission(`scan_options?circular_id=eq.${circularId}&select=id`);
    const sort_order = Array.isArray(existing) ? existing.length : 0;
    const data = { circular_id: circularId, key, label, behavior, config, sort_order };
    const res = await sbAdmission('scan_options', 'POST', data);
    if (res?.error) return NextResponse.json({ error: res.error.includes('duplicate') ? 'A scan option with this name already exists.' : res.error });
    return NextResponse.json({ id: res?.[0]?.id, ...data });
  }
  if (action === 'deleteScanOption') {
    await sbAdmission(`scan_options?id=eq.${parseInt(payload.id, 10) || 0}`, 'DELETE');
    return NextResponse.json({ success: true });
  }
  // Read-merge-write on one 'form'-behavior option's config.fields array --
  // same shape as the old dedicated candidate_marks_fields table, just
  // scoped to one option's config instead of a separate table/row-per-field.
  if (action === 'addFormField') {
    const optionId = parseInt(payload.option_id, 10);
    const label = String(payload.label || '').trim();
    if (!optionId || !label) return NextResponse.json({ error: 'Missing option or field name.' });
    const rows = await sbAdmission(`scan_options?id=eq.${optionId}&select=config`);
    const opt = Array.isArray(rows) && rows[0];
    if (!opt) return NextResponse.json({ error: 'Scan option not found.' });
    const fields = Array.isArray(opt.config?.fields) ? opt.config.fields : [];
    const key = _slugifyTagKey(label);
    if (fields.some(f => f.key === key)) return NextResponse.json({ error: 'A field with this name already exists.' });
    const input_type = payload.input_type === 'text' ? 'text' : 'number';
    // max_marks only means anything for a number field -- a text field has
    // no numeric ceiling to enforce, so it's silently dropped for those.
    const maxMarksNum = parseFloat(payload.max_marks);
    const max_marks = (input_type === 'number' && Number.isFinite(maxMarksNum)) ? maxMarksNum : null;
    fields.push({ key, label, input_type, max_marks });
    const res = await sbAdmission(`scan_options?id=eq.${optionId}`, 'PATCH', { config: { ...opt.config, fields } });
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ success: true, fields });
  }
  if (action === 'removeFormField') {
    const optionId = parseInt(payload.option_id, 10);
    const fieldKey = String(payload.field_key || '').trim();
    if (!optionId || !fieldKey) return NextResponse.json({ error: 'Missing option or field.' });
    const rows = await sbAdmission(`scan_options?id=eq.${optionId}&select=config`);
    const opt = Array.isArray(rows) && rows[0];
    if (!opt) return NextResponse.json({ error: 'Scan option not found.' });
    const fields = (Array.isArray(opt.config?.fields) ? opt.config.fields : []).filter(f => f.key !== fieldKey);
    const res = await sbAdmission(`scan_options?id=eq.${optionId}`, 'PATCH', { config: { ...opt.config, fields } });
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ success: true, fields });
  }
  async function _applyScanValue(candidateId, optionKey, value, userId) {
    const now = new Date().toISOString();
    const byName = await _scanUserName(userId);
    await sbAdmission('scan_option_history', 'POST', { candidate_id: candidateId, option_key: optionKey, value, entered_by: userId || null, entered_by_name: byName || null });
    const rows = await sbAdmission(`admission_applications?id=eq.${candidateId}&select=scan_values,scan_dates,scan_by`);
    const row = (Array.isArray(rows) && rows[0]) || {};
    const current = row.scan_values || {};
    const scan_values = { ...current, [optionKey]: value };
    // scan_dates[optionKey] is the full, append-only list of every scan
    // timestamp for this option (distinct from scan_values' own per-option
    // scanned_at, which only ever holds the CURRENT one, and from
    // last_scanned_at below, which is global across every option) -- lets
    // the Applications/Scan Data columns show every scan date, not just the
    // latest, when a candidate was scanned more than once under one option.
    const priorDates = row.scan_dates || {};
    const priorForKey = Array.isArray(priorDates[optionKey]) ? priorDates[optionKey] : [];
    const scan_dates = { ...priorDates, [optionKey]: [...priorForKey, now] };
    // last_scanned_at is a flat timestamp column, stamped on every scan
    // regardless of behavior so the Applications tab can sort/filter by
    // "most recently scanned" uniformly across all options at once.
    // who entered the current value of each option, and when
    const scan_by = { ...(row.scan_by && typeof row.scan_by === 'object' ? row.scan_by : {}), [optionKey]: { id: userId || null, name: byName || '', at: now } };
    await sbAdmission(`admission_applications?id=eq.${candidateId}`, 'PATCH', { scan_values, scan_dates, scan_by, last_scanned_at: now, updated_at: now });
    return { scan_values, scan_dates };
  }
  // The scan-triggered write, for 'status' and 'tag' behaviors (an
  // immediate mark on scan) -- 'form'-behavior options instead use
  // lookupCandidateByToken for the post-scan lookup and saveScanOptionValue
  // below for the submit, since they need a form filled in between the two.
  if (action === 'applyScanOption') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    const optionKey = String(payload.option_key || '').trim();
    if (!optionKey) return NextResponse.json({ error: 'Pick a scan option first.' });
    if (!isFullAdmin) {
      // Performing a scan (any behavior, including a 'form' option's marks
      // submit via saveScanOptionValue below) only ever needs 'view' on the
      // scan tab -- there is no committee-level "edit" capability for Scan
      // Options to distinguish against (defining/deleting options and their
      // fields is isFullAdmin-only, unconditionally, regardless of this tab
      // level), so requiring 'edit' here just meant a committee member had
      // to be over-granted to do the one thing this tab is actually for.
      const perms = await _getCommitteePerms(user_id, circularId);
      if (!_tabOk(false, perms, 'scan', 'view') || !_scanOk(false, perms, optionKey)) return _forbidden();
    }
    const candidate = await _resolveScanCandidate(circularId, payload);
    if (!candidate) return NextResponse.json({ error: `No candidate matches "${payload.code}".` });
    if (!scopeMatches(candidate, payload.scope)) return NextResponse.json({ error: 'This candidate is outside the selected scope.', out_of_scope: true, candidate });
    const value = payload.value !== undefined ? payload.value : { done: true, scanned_at: new Date().toISOString() };
    const { scan_values, scan_dates } = await _applyScanValue(candidate.id, optionKey, value, user_id);
    return NextResponse.json({ success: true, candidate: { ...candidate, scan_values, scan_dates } });
  }
  // The 'form'-behavior submit path (candidate already resolved via a prior
  // lookupCandidateByToken call) -- also doubles as the direct-admin
  // correction/restore-from-history path, same as the old setCandidateTagValue.
  if (action === 'saveScanOptionValue') {
    const candidateId = parseInt(payload.candidate_id, 10);
    const optionKey = String(payload.option_key || '').trim();
    if (!candidateId || !optionKey) return NextResponse.json({ error: 'Missing candidate or scan option.' });
    const candRows = await sbAdmission(`admission_applications?id=eq.${candidateId}&select=circular_id`);
    const circularId = (Array.isArray(candRows) && candRows[0]) ? candRows[0].circular_id : null;
    if (!isFullAdmin) {
      const perms = await _getCommitteePerms(user_id, circularId);
      if ((!_tabOk(false, perms, 'scan', 'view') || !_scanOk(false, perms, optionKey)) && !_tabOk(false, perms, 'candidates', 'edit')) return _forbidden();
    }
    // Authoritative max-marks check -- the client already blocks this, but
    // only the server's own check is trustworthy (a direct API call could
    // skip the UI entirely). Scoped to this candidate's own circular, since
    // scan_options' key is only unique per-circular, not globally.
    const optRows = await sbAdmission(`scan_options?circular_id=eq.${circularId}&key=eq.${encodeURIComponent(optionKey)}&select=config`);
    const blind = !!(Array.isArray(optRows) && optRows[0]?.config?.blind);
    const fields = (Array.isArray(optRows) && optRows[0] && optRows[0].config && optRows[0].config.fields) || [];
    const value = (payload.value && typeof payload.value === 'object') ? payload.value : {};
    for (const f of fields) {
      if (f.input_type !== 'number' || !Number.isFinite(f.max_marks)) continue;
      const raw = value[f.key];
      if (raw === undefined || raw === null || raw === '') continue;
      const num = parseFloat(raw);
      if (!Number.isFinite(num) || num > f.max_marks || num < 0) {
        return NextResponse.json({ error: `${f.label} must be between 0 and ${f.max_marks}.` });
      }
    }
    const { scan_values, scan_dates } = await _applyScanValue(candidateId, optionKey, payload.value, user_id);
    if (blind) return NextResponse.json({ success: true, scan_values: { [optionKey]: scan_values[optionKey] }, scan_dates: { [optionKey]: scan_dates[optionKey] } });
    return NextResponse.json({ success: true, scan_values, scan_dates });
  }
  if (action === 'bulkUpdateScanOptionValue') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Pick a circular first.' });
    const optionKey = String(payload.option_key || '').trim();
    if (!optionKey) return NextResponse.json({ error: 'Pick a scan option first.' });
    const ids = Array.isArray(payload.ids) ? [...new Set(payload.ids.map(n => parseInt(n, 10)).filter(Boolean))] : [];
    if (!ids.length) return NextResponse.json({ error: 'No applicants selected.' });
    if (ids.length > 5000) return NextResponse.json({ error: 'Select 5000 or fewer applicants at a time.' });

    if (!isFullAdmin) {
      const perms = await _getCommitteePerms(user_id, circularId);
      const canBulk = _tabOk(false, perms, 'applications', 'edit')
        || _tabOk(false, perms, 'candidates', 'edit')
        || (_tabOk(false, perms, 'scan', 'view') && _scanOk(false, perms, optionKey));
      if (!canBulk) return _forbidden();
    }

    const optRows = await sbAdmission(`scan_options?circular_id=eq.${circularId}&key=eq.${encodeURIComponent(optionKey)}&select=id,key,label,behavior,config`);
    const opt = Array.isArray(optRows) && optRows[0];
    if (!opt) return NextResponse.json({ error: 'Scan option not found.' });

    const clear = !!payload.clear;
    const mergeFormFields = payload.merge_form_fields !== false;
    let cleanValue = payload.value;
    // Form fields to empty out one by one (the marks sheet clears a single mark
    // without touching the others). Only used together with merge_form_fields.
    const clearFields = (opt.behavior === 'form' && mergeFormFields && Array.isArray(payload.clear_fields))
      ? [...new Set(payload.clear_fields.map(k => String(k)).filter(Boolean))].slice(0, 100) : [];

    if (!clear) {
      if (opt.behavior === 'form') {
        const fields = (opt.config && Array.isArray(opt.config.fields)) ? opt.config.fields : [];
        const obj = (payload.value && typeof payload.value === 'object' && !Array.isArray(payload.value)) ? payload.value : {};
        const cleaned = {};
        for (const [k, v] of Object.entries(obj)) {
          if (v !== undefined && v !== null && String(v).trim() !== '') cleaned[k] = String(v).trim();
        }
        if (!Object.keys(cleaned).length && !clearFields.length) return NextResponse.json({ error: 'Enter at least one field value to update.' });
        for (const f of fields) {
          if (f.input_type !== 'number' || !Number.isFinite(f.max_marks)) continue;
          const raw = cleaned[f.key];
          if (raw === undefined) continue;
          const num = parseFloat(raw);
          if (!Number.isFinite(num) || num > f.max_marks || num < 0) {
            return NextResponse.json({ error: `${f.label} must be between 0 and ${f.max_marks}.` });
          }
        }
        cleanValue = cleaned;
      } else if (opt.behavior === 'tag') {
        if (cleanValue === undefined || cleanValue === null || (typeof cleanValue === 'string' && !cleanValue.trim())) {
          return NextResponse.json({ error: 'Enter a tag value.' });
        }
        if (typeof cleanValue === 'string') cleanValue = cleanValue.trim();
      }
    }

    const existingRows = [];
    for (const part of chunk(ids, 150)) {
      const rows = await sbAdmission(`admission_applications?circular_id=eq.${circularId}&id=in.(${part.join(',')})&select=id,scan_values,scan_dates,scan_by`);
      if (rows?.error) return NextResponse.json({ error: rows.error });
      if (Array.isArray(rows)) existingRows.push(...rows);
    }
    if (!existingRows.length) return NextResponse.json({ error: 'No matching applicants found in this circular.' });

    const now = new Date().toISOString();
    const byName = await _scanUserName(user_id);
    const historyRows = [];
    const patches = existingRows.map(row => {
      const priorValues = (row.scan_values && typeof row.scan_values === 'object') ? row.scan_values : {};
      const priorDates = (row.scan_dates && typeof row.scan_dates === 'object') ? row.scan_dates : {};
      const scan_values = { ...priorValues };
      const scan_dates = { ...priorDates };
      const scan_by = { ...((row.scan_by && typeof row.scan_by === 'object') ? row.scan_by : {}) };
      let patchBody;
      if (clear) {
        delete scan_values[optionKey];
        delete scan_dates[optionKey];
        delete scan_by[optionKey];
        patchBody = { scan_values, scan_dates, scan_by, updated_at: now };
        historyRows.push({ candidate_id: row.id, option_key: optionKey, value: null, entered_by: user_id || null, entered_by_name: byName || null });
      } else {
        let finalVal;
        if (opt.behavior === 'status') {
          finalVal = { done: true, scanned_at: now };
        } else if (opt.behavior === 'form' && mergeFormFields) {
          const prevForm = (priorValues[optionKey] && typeof priorValues[optionKey] === 'object' && !Array.isArray(priorValues[optionKey]))
            ? priorValues[optionKey]
            : {};
          finalVal = { ...prevForm, ...cleanValue };
          clearFields.forEach(k => { delete finalVal[k]; });
        } else {
          finalVal = cleanValue;
        }
        scan_values[optionKey] = finalVal;
        const priorForKey = Array.isArray(priorDates[optionKey]) ? priorDates[optionKey] : [];
        scan_dates[optionKey] = [...priorForKey, now];
        scan_by[optionKey] = { id: user_id || null, name: byName || '', at: now };
        patchBody = { scan_values, scan_dates, scan_by, last_scanned_at: now, updated_at: now };
        historyRows.push({ candidate_id: row.id, option_key: optionKey, value: finalVal, entered_by: user_id || null, entered_by_name: byName || null });
      }
      return { id: row.id, body: patchBody };
    });

    for (const part of chunk(historyRows, 200)) {
      await sbAdmission('scan_option_history', 'POST', part, { Prefer: 'return=minimal' });
    }

    let updated = 0;
    let failed = 0;
    for (const part of chunk(patches, 10)) {
      const results = await Promise.all(part.map(async p => {
        const res = await sbAdmission(`admission_applications?id=eq.${p.id}&circular_id=eq.${circularId}`, 'PATCH', p.body);
        return !(res && res.error);
      }));
      results.forEach(ok => { if (ok) updated++; else failed++; });
    }

    return NextResponse.json({ success: true, updated, failed, option_key: optionKey, cleared: clear });
  }
  if (action === 'getScanOptionHistory') {
    const candidateId = parseInt(payload.candidate_id, 10);
    const optionKey = String(payload.option_key || '').trim();
    if (!candidateId || !optionKey) return NextResponse.json({ history: [] });
    if (!isFullAdmin) {
      const candRows = await sbAdmission(`admission_applications?id=eq.${candidateId}&select=circular_id`);
      const circularId = (Array.isArray(candRows) && candRows[0]) ? candRows[0].circular_id : null;
      const perms = await _getCommitteePerms(user_id, circularId);
      if (!_tabOk(false, perms, 'candidates', 'view') && !_tabOk(false, perms, 'scan', 'view')) return _forbidden();
    }
    const rows = await sbAdmission(`scan_option_history?candidate_id=eq.${candidateId}&option_key=eq.${encodeURIComponent(optionKey)}&order=scanned_at.desc&limit=50`);
    return NextResponse.json({ history: Array.isArray(rows) ? rows : [] });
  }

  // ── Part 5: committee management (all admin-only -- enforced above via
  // ADMIN_ONLY_ACTIONS already) ────────────────────────────────────────────
  const BASELINE_STAFF_ROLES = ['Teacher', 'Staff', 'HR', 'Principal', 'VP', 'Cord', 'Class Teacher'];
  async function _staffDirectory() {
    const hdrs = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'teacher_staff' };
    const [profRes, userRes] = await Promise.all([
      fetch(`${SB_URL}/rest/v1/users_profile?select=teacher_id,full_name`, { headers: hdrs }),
      fetch(`${SB_URL}/rest/v1/app_users?select=user_id,email,role&limit=1000`, { headers: hdrs }),
    ]);
    const profiles = profRes.ok ? await profRes.json() : [];
    const users = userRes.ok ? await userRes.json() : [];
    const nameById = {}; (Array.isArray(profiles) ? profiles : []).forEach(p => { nameById[p.teacher_id] = p.full_name; });
    return (Array.isArray(users) ? users : []).map(u => ({
      user_id: u.user_id, email: u.email, role: u.role,
      name: nameById[u.user_id] || u.email || u.user_id,
    }));
  }
  if (action === 'listStaffForCommittee') {
    const staff = await _staffDirectory();
    const eligible = staff.filter(u => String(u.role || '').split(',').map(r => r.trim()).some(r => BASELINE_STAFF_ROLES.includes(r)));
    return NextResponse.json({ staff: eligible });
  }
  if (action === 'listCommitteeMembers') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ members: [] });
    const rows = await sbAdmission(`circular_committee_members?circular_id=eq.${circularId}&order=created_at.asc`);
    const members = Array.isArray(rows) ? rows : [];
    if (!members.length) return NextResponse.json({ members: [] });
    const staff = await _staffDirectory();
    const byId = {}; staff.forEach(s => { byId[s.user_id] = s; });
    return NextResponse.json({ members: members.map(m => ({ ...m, staff: byId[m.user_id] || { user_id: m.user_id, name: m.user_id } })) });
  }
  if (action === 'saveCommitteeMember') {
    const circularId = parseInt(payload.circular_id, 10);
    const memberUserId = String(payload.user_id || '').trim();
    if (!circularId || !memberUserId) return NextResponse.json({ error: 'Pick a circular and a staff member.' });
    const permissions = (payload.permissions && typeof payload.permissions === 'object') ? payload.permissions : {};
    const res = await sbAdmission('circular_committee_members?on_conflict=circular_id,user_id', 'POST',
      { circular_id: circularId, user_id: memberUserId, permissions }, { Prefer: 'resolution=merge-duplicates,return=representation' });
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ id: res?.[0]?.id, success: true });
  }
  if (action === 'removeCommitteeMember') {
    await sbAdmission(`circular_committee_members?id=eq.${parseInt(payload.id, 10) || 0}`, 'DELETE');
    return NextResponse.json({ success: true });
  }
  // Lets an admin pick one of the portal's existing general-purpose
  // committees (teacher_staff.committee_groups -- an unrelated HR/evaluation
  // feature, not scoped to admission at all) and bulk-add every one of its
  // members onto this circular's Admission Committee in one go, instead of
  // re-adding each staff member one at a time through the normal picker.
  if (action === 'listOrgCommittees') {
    const hdrs = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'teacher_staff' };
    const res = await fetch(`${SB_URL}/rest/v1/committee_groups?select=id,committee_name,sub_committee,members_list&order=committee_name.asc`, { headers: hdrs });
    const rows = res.ok ? await res.json() : [];
    return NextResponse.json({ committees: (Array.isArray(rows) ? rows : []).map(c => ({ id: c.id, committee_name: c.committee_name, sub_committee: c.sub_committee, member_count: Array.isArray(c.members_list) ? c.members_list.length : 0 })) });
  }
  if (action === 'pullCommitteeMembers') {
    const circularId = parseInt(payload.circular_id, 10);
    const committeeId = parseInt(payload.committee_id, 10);
    if (!circularId || !committeeId) return NextResponse.json({ error: 'Pick a circular and a committee.' });
    const hdrs = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'teacher_staff' };
    const res = await fetch(`${SB_URL}/rest/v1/committee_groups?id=eq.${committeeId}&select=members_list`, { headers: hdrs });
    const rows = res.ok ? await res.json() : [];
    const memberIds = (Array.isArray(rows) && rows[0] && Array.isArray(rows[0].members_list) ? rows[0].members_list : []).map(m => m.user_id).filter(Boolean);
    if (!memberIds.length) return NextResponse.json({ error: 'That committee has no members to pull.' });
    // Only staff eligible for Admission Committee membership at all (same
    // baseline this module already enforces for the one-at-a-time picker)
    // gets pulled in -- a general committee can include students/guardians,
    // which this module never allows.
    const staff = await _staffDirectory();
    const eligibleIds = new Set(staff.filter(u => String(u.role || '').split(',').map(r => r.trim()).some(r => BASELINE_STAFF_ROLES.includes(r))).map(u => u.user_id));
    const existing = await sbAdmission(`circular_committee_members?circular_id=eq.${circularId}&select=user_id`);
    const existingIds = new Set((Array.isArray(existing) ? existing : []).map(r => r.user_id));
    const toAdd = memberIds.filter(id => eligibleIds.has(id) && !existingIds.has(id));
    if (!toAdd.length) return NextResponse.json({ added: 0, skipped: memberIds.length });
    const rowsToInsert = toAdd.map(user_id => ({ circular_id: circularId, user_id, permissions: { tabs: {}, scan_options: [] } }));
    const insRes = await sbAdmission('circular_committee_members?on_conflict=circular_id,user_id', 'POST', rowsToInsert, { Prefer: 'resolution=merge-duplicates,return=minimal' });
    if (insRes?.error) return NextResponse.json({ error: insRes.error });
    return NextResponse.json({ added: toAdd.length, skipped: memberIds.length - toAdd.length, added_user_ids: toAdd });
  }

  // ── Part 7: VortiBD integration — periodic Excel pull + import ──────────
  // VortiBD's own "Applied Candidates Excel" button turned out (confirmed by
  // live network inspection, not published docs) to be a plain REST API, not
  // page-scraping: POST .../api/UserAuth/login -> JWT bearer token (whose
  // own payload already carries our ClientId claim, so no extra lookup call
  // is needed), then POST .../api/v1/Profile/download-applied-candidates
  // with that token. Credentials are one global write-only secret
  // (admission_settings key 'vortibd_credentials' -- the stored password is
  // never read back to the browser, only {username, hasPassword}), while
  // which VortiBD circular feeds which of our circulars, the sync interval,
  // and the saved mapping template to auto-apply are per-circular columns
  // on exam_circulars.
  async function _populateVortibdPhotos(rows, trackingField, circularId) {
    if (!Array.isArray(rows) || !rows.length) return;
    const existingPhotos = new Map();
    const keys = [...new Set(rows.map(r => String((r && r.external_key) || '').trim()).filter(Boolean))];
    for (const part of chunk(keys, 150)) {
      const q = `admission_applications?circular_id=eq.${circularId}&external_key=in.(${part.map(k => encodeURIComponent(k)).join(',')})&select=external_key,student_photo`;
      const res = await sbAdmission(q);
      if (Array.isArray(res)) res.forEach(x => { if (x.student_photo) existingPhotos.set(x.external_key, x.student_photo); });
    }
    const cache = new Map();
    const toFetch = [];
    rows.forEach(r => {
      if (!r || typeof r !== 'object') return;
      if (r.student_photo) return;
      const extKey = String(r.external_key || '').trim();
      if (extKey && existingPhotos.has(extKey)) {
        r.student_photo = existingPhotos.get(extKey);
        return;
      }
      const tid = String(r[trackingField] || r.token || r.tracking_id || r.external_key || '').trim();
      if (tid && !cache.has(tid)) { cache.set(tid, null); toFetch.push(tid); }
    });
    for (const part of chunk(toFetch, 10)) {
      const results = await Promise.all(part.map(async tid => [tid, await _vortibdFetchAdmitcardPhoto(tid)]));
      results.forEach(([tid, url]) => cache.set(tid, url));
    }
    rows.forEach(r => {
      if (!r || typeof r !== 'object') return;
      if (!r.student_photo) {
        const tid = String(r[trackingField] || r.token || r.tracking_id || r.external_key || '').trim();
        r.student_photo = (tid && cache.get(tid)) || '';
      }
    });
  }
  // Every external VortiBD call goes through this so a timeout/network
  // failure says WHICH step it was (login vs. circular list vs. export vs.
  // file download) -- previously all four shared one generic "The operation
  // was aborted due to timeout" message with no way to tell them apart from
  // the resulting vortibd_last_sync_message alone.
  async function _vortibdFetch(label, url, opts) {
    try {
      return await fetch(url, opts);
    } catch (e) {
      if (e.name === 'TimeoutError' || e.name === 'AbortError') throw new Error(`${label} — VortiBD's server may be slow or unreachable right now.`);
      throw new Error(`${label} failed: ${e.message || e}`);
    }
  }
  async function _vortibdCredentials() {
    const rows = await sbAdmission('admission_settings?key=eq.vortibd_credentials');
    return (Array.isArray(rows) && rows[0] && rows[0].value) || null;
  }
  function _vortibdClientIdFromToken(token) {
    try {
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString('utf8'));
      return payload.ClientId || null;
    } catch (e) { return null; }
  }
  // The login response's exact field name for the JWT was never confirmed
  // (VortiBD's API docs aren't published) -- search for it structurally
  // instead of guessing a field name, since every field-name guess tried so
  // far turned out wrong and made a genuinely successful login look like a
  // failure (its generic success envelope's own "message" field then got
  // surfaced as if it were an error).
  function _findJwtString(value, depth) {
    if ((depth || 0) > 4 || value == null) return null;
    if (typeof value === 'string') return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value) ? value : null;
    if (Array.isArray(value)) { for (const v of value) { const f = _findJwtString(v, (depth || 0) + 1); if (f) return f; } return null; }
    if (typeof value === 'object') { for (const k of Object.keys(value)) { const f = _findJwtString(value[k], (depth || 0) + 1); if (f) return f; } return null; }
    return null;
  }
  async function _vortibdLogin() {
    const creds = await _vortibdCredentials();
    if (!creds || !creds.username || !creds.password) throw new Error('VortiBD credentials are not configured yet.');
    const res = await _vortibdFetch('VortiBD login timed out (20s)', `${VORTIBD_API}/api/UserAuth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: creds.username, password: creds.password, rememberMe: false }),
      signal: AbortSignal.timeout(20000),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || body.isError) {
      // Diagnostic-rich on purpose -- VortiBD's own "message" field turned
      // out to be a generic boilerplate string reused across success AND
      // failure responses, so it alone isn't enough to tell what's wrong.
      const detail = body ? JSON.stringify({ isError: body.isError, responseCode: body.responseCode, responseGroup: body.responseGroup, exceptionMessage: body.exceptionMessage, errors: body.errors }) : '(no JSON body)';
      throw new Error(`VortiBD login failed (HTTP ${res.status}): ${(body && body.message) || 'no message'} — ${detail}`);
    }
    const token = _findJwtString(body.data) || _findJwtString(body);
    if (!token) throw new Error('Logged in to VortiBD, but could not find the session token in the response: ' + JSON.stringify(body.data).slice(0, 300));
    const clientId = _vortibdClientIdFromToken(token);
    if (!clientId) throw new Error('Logged in to VortiBD, but could not determine the school/client ID from the session.');
    return { token, clientId };
  }
  async function _vortibdFetchCirculars(token, clientId) {
    const res = await _vortibdFetch('VortiBD circular list timed out (60s)', `${VORTIBD_API}/api/v1/CircularDashBoard/circulars-dashboard/${clientId}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60000),
    });
    const body = await res.json().catch(() => null);
    const list = body && body.data && Array.isArray(body.data.Circulars) ? body.data.Circulars : [];
    return list.map(c => ({ id: c.CircularId, name: c.CircularTitle || `Circular ${c.CircularId}` }));
  }
  // The export response shape (direct binary vs. a JSON envelope carrying a
  // file URL) was never fully confirmed during testing (repeated automated
  // attempts stopped reliably firing the request, likely VortiBD-side
  // throttling of rapid test traffic) -- handled defensively for both.
  //
  // A real run surfaced HTTP 524 (Cloudflare's own "A Timeout Occurred",
  // sent when the edge gives up waiting on VortiBD's origin) on one attempt,
  // then a second attempt ran out of its own share of the budget with no
  // response at all -- splitting one wait into two shorter ones didn't
  // help, it just gave each one less time. Per explicit confirmation: one
  // single attempt, given as much of the function's own 300s ceiling (see
  // maxDuration above) as can safely be spared, rather than splitting into
  // retries. If VortiBD's origin genuinely doesn't answer within that, nothing
  // on our side can wait longer -- 300s is Vercel's hard limit on this plan.
  async function _vortibdFetchExportBytes(token, clientId, vortibdCircularId) {
    const res = await _vortibdFetch('VortiBD export request timed out (250s)', `${VORTIBD_API}/api/v1/Profile/download-applied-candidates`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: Number(clientId) || 0, isOnlySuccess: true, circularId: Number(vortibdCircularId) || 0,
        circularDetailId: 0, tranStatus: 0, programID: 0, versionID: 0, shiftID: 0, studentCatID: 0,
        sessionID: 0, groupID: 0, gender: '', applyDateFrom: null, applyDateTo: null, applicantId: 0,
        contactNo: '', applicantName: '', bankTransactionId: '', orderBy: '',
      }),
      signal: AbortSignal.timeout(250000),
    });
    if (!res.ok) {
      const gatewayNote = [502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 528, 529].includes(res.status)
        ? ` — VortiBD's own server (behind Cloudflare) is timing out generating the export; this is on their end, not a limit on ours.`
        : '.';
      throw new Error(`VortiBD export request failed (status ${res.status})${gatewayNote}`);
    }
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('json')) {
      const body = await res.json();
      const fileUrl = body && (body.data?.fileUrl || body.data?.url || body.data?.Url || (typeof body.data === 'string' && body.data.startsWith('http') ? body.data : null));
      if (!fileUrl) throw new Error('VortiBD returned an unexpected response for the export — no file URL found.');
      const fileRes = await _vortibdFetch('Downloading the exported file from VortiBD timed out (20s)', fileUrl, { signal: AbortSignal.timeout(20000) });
      if (!fileRes.ok) throw new Error('Could not download the exported file from VortiBD.');
      return Buffer.from(await fileRes.arrayBuffer());
    }
    return Buffer.from(await res.arrayBuffer());
  }
  async function _notifyAdminsOfSyncFailure(circularName, message) {
    try {
      const hdrs = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'teacher_staff', 'Content-Profile': 'teacher_staff', 'Content-Type': 'application/json', Prefer: 'return=minimal' };
      const usersRes = await fetch(`${SB_URL}/rest/v1/app_users?select=user_id,role`, { headers: hdrs });
      const users = usersRes.ok ? await usersRes.json() : [];
      const recipients = (Array.isArray(users) ? users : [])
        .filter(u => String(u.role || '').split(',').map(r => r.trim()).some(r => ['Admin', 'Admission Admin'].includes(r)))
        .map(u => u.user_id);
      if (!recipients.length) return;
      const rows = recipients.map(uid => ({
        user_id: uid, type: 'vortibd_sync_failed', title: 'VortiBD sync failed',
        message: `${circularName}: ${message}`, data: { circularName, message }, is_read: false, created_at: new Date().toISOString(),
      }));
      await fetch(`${SB_URL}/rest/v1/notifications`, { method: 'POST', headers: hdrs, body: JSON.stringify(rows) });
    } catch (e) { /* best-effort -- never let a notification failure mask the original sync error */ }
  }
  // Server-side mirror of the browser's _admCandBuildMappedRows -- the saved
  // template stores {rowId: headerText} (by header TEXT, not column index,
  // so it survives column reordering across uploads), applied here against
  // freshly-parsed VortiBD headers/rows exactly the same way a manual
  // re-upload already applies a saved template today. rowId is now either a
  // CORE_FIELD/built-in Form Field key (a real admission_applications
  // column, written directly) or a custom Form Field's own key (goes to
  // extra_fields, keyed by that stable key -- field_labels is legacy, only
  // consulted for an old template saved before this scheme existed).
  // date_of_birth is stored as plain text (see
  // migration_admission_applications_date_gender_to_text.sql -- it used to
  // be a strict `date` column that rejected non-ISO formats outright), but
  // the native admin editor's <input type="date"> only ever DISPLAYS a
  // value that's already exactly YYYY-MM-DD -- anything else (e.g.
  // VortiBD's own DD-MM-YYYY) silently shows blank even though the data is
  // really there. Normalizing on the way in keeps every row's date in one
  // consistent, always-displayable format regardless of the source's own
  // convention.
  function _normalizeDateToISO(str) {
    const s = String(str || '').trim();
    if (!s || /^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/.exec(s);
    if (!m) return s;
    const day = parseInt(m[1], 10), month = parseInt(m[2], 10), year = parseInt(m[3], 10);
    if (day < 1 || day > 31 || month < 1 || month > 12) return s;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  function _applyTemplateMapping(headers, rows, template) {
    const mapping = template.mapping || {};
    const fieldLabels = template.field_labels || {};
    return rows.map(r => {
      const obj = { extra_fields: {} };
      for (const [rowId, headerText] of Object.entries(mapping)) {
        const colIdx = headers.indexOf(headerText);
        if (colIdx < 0) continue;
        const val = String(r[colIdx] ?? '').trim();
        if (CORE_FIELDS.includes(rowId) || BUILTIN_FORM_FIELD_KEYS.has(rowId)) obj[rowId] = rowId === 'date_of_birth' ? _normalizeDateToISO(val) : val;
        else obj.extra_fields[fieldLabels[rowId] || rowId] = val;
      }
      const pkHeader = mapping[template.primary_key_field];
      const pkIdx = pkHeader ? headers.indexOf(pkHeader) : -1;
      obj.external_key = pkIdx >= 0 ? String(r[pkIdx] ?? '').trim() : '';
      return obj;
    });
  }
  // VortiBD's own export column layout is the same regardless of which of
  // our circulars the data is headed into, so the mapping (and the rest of
  // the integration's behavior -- enabled, schedule, date range) is ONE
  // system-wide config, not repeated per circular. The only thing that
  // genuinely varies per circular is which VortiBD circular feeds it.
  const VORTIBD_SYNC_CONFIG_DEFAULT = { enabled: false, fetch_photos: false, schedule: [{ start: '00:00', end: '24:00', interval_minutes: 360 }], start_date: null, end_date: null, mapping_template_id: null };
  // One-time upgrade path: these settings used to live per-circular on
  // exam_circulars. The first time the new global row is read and doesn't
  // exist yet, seed it from whichever circular had actually been
  // configured (rather than silently resetting an admin's saved schedule
  // to the untouched default) and persist that as the new global config.
  async function _vortibdSyncConfigMigrateLegacy() {
    const legacyRows = await sbAdmission('exam_circulars?select=vortibd_sync_enabled,vortibd_sync_schedule,vortibd_sync_start_date,vortibd_sync_end_date,vortibd_mapping_template_id&order=id.asc');
    const seed = Array.isArray(legacyRows) && legacyRows.find(c => c.vortibd_sync_enabled || c.vortibd_mapping_template_id ||
      (Array.isArray(c.vortibd_sync_schedule) && c.vortibd_sync_schedule.length && !(c.vortibd_sync_schedule.length === 1 && c.vortibd_sync_schedule[0].start === '00:00' && c.vortibd_sync_schedule[0].end === '24:00' && c.vortibd_sync_schedule[0].interval_minutes === 360)));
    const config = seed ? {
      enabled: !!seed.vortibd_sync_enabled,
      schedule: (Array.isArray(seed.vortibd_sync_schedule) && seed.vortibd_sync_schedule.length) ? seed.vortibd_sync_schedule : VORTIBD_SYNC_CONFIG_DEFAULT.schedule,
      start_date: seed.vortibd_sync_start_date || null,
      end_date: seed.vortibd_sync_end_date || null,
      mapping_template_id: seed.vortibd_mapping_template_id || null,
    } : { ...VORTIBD_SYNC_CONFIG_DEFAULT };
    await sbAdmission('admission_settings', 'POST', { key: 'vortibd_sync_config', value: config, updated_at: new Date().toISOString() });
    return config;
  }
  async function _vortibdSyncConfig() {
    const rows = await sbAdmission('admission_settings?key=eq.vortibd_sync_config');
    if (Array.isArray(rows) && rows.length) return { ...VORTIBD_SYNC_CONFIG_DEFAULT, ...rows[0].value };
    return await _vortibdSyncConfigMigrateLegacy();
  }
  async function _runVortibdSync(circularId) {
    const circRows = await sbAdmission(`exam_circulars?id=eq.${circularId}&select=id,name,vortibd_circular_id`);
    const circ = Array.isArray(circRows) && circRows[0];
    if (!circ) return { error: 'Circular not found.' };
    if (!circ.vortibd_circular_id) return { error: 'No VortiBD circular is linked to this circular yet.' };
    const config = await _vortibdSyncConfig();
    if (!config.mapping_template_id) return { error: 'No saved mapping yet — use "Pull Now & Map" once first.' };
    const now = new Date().toISOString();
    try {
      const { token, clientId } = await _vortibdLogin();
      const bytes = await _vortibdFetchExportBytes(token, clientId, circ.vortibd_circular_id);
      const wb = XLSX.read(bytes, { type: 'buffer' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      if (!grid.length) throw new Error('The exported file came back empty.');
      const headers = grid[0].map(h => String(h || '').trim());
      const dataRows = grid.slice(1).filter(r => r.some(c => String(c || '').trim() !== ''));
      const tplRows = await sbAdmission(`candidate_import_templates?id=eq.${config.mapping_template_id}`);
      const template = Array.isArray(tplRows) && tplRows[0];
      if (!template) throw new Error('The saved mapping template no longer exists — re-map via "Pull Now & Map".');
      const mapped = _applyTemplateMapping(headers, dataRows, template);
      if (config.fetch_photos) {
        await _populateVortibdPhotos(mapped, 'external_key', circularId);
      }
      const result = await _upsertMappedRows(circularId, mapped, {
        template_id: template.id, file_name: 'vortibd-auto-sync.xlsx',
        mapping_used: template.mapping, primary_key_field: template.primary_key_field,
      });
      if (result.error) throw new Error(result.error);
      await sbAdmission(`exam_circulars?id=eq.${circularId}`, 'PATCH', {
        vortibd_last_sync_at: now, vortibd_last_sync_status: 'success',
        vortibd_last_sync_message: `${result.new_count} new, ${result.updated_count} updated`,
      });
      return result;
    } catch (e) {
      const message = e.message || 'Unknown error.';
      await sbAdmission(`exam_circulars?id=eq.${circularId}`, 'PATCH', {
        vortibd_last_sync_at: now, vortibd_last_sync_status: 'error', vortibd_last_sync_message: message,
      });
      await _notifyAdminsOfSyncFailure(circ.name, message);
      return { error: message };
    }
  }
  if (action === 'getVortibdCredentials') {
    const creds = await _vortibdCredentials();
    return NextResponse.json({ username: (creds && creds.username) || '', hasPassword: !!(creds && creds.password) });
  }
  if (action === 'saveVortibdCredentials') {
    const username = String(payload.username || '').trim();
    if (!username) return NextResponse.json({ error: 'Username is required.' });
    const existing = await _vortibdCredentials();
    const value = { username, password: payload.password ? String(payload.password) : ((existing && existing.password) || '') };
    if (!value.password) return NextResponse.json({ error: 'Password is required.' });
    const rows = await sbAdmission('admission_settings?key=eq.vortibd_credentials');
    if (Array.isArray(rows) && rows.length) await sbAdmission('admission_settings?key=eq.vortibd_credentials', 'PATCH', { value, updated_at: new Date().toISOString() });
    else await sbAdmission('admission_settings', 'POST', { key: 'vortibd_credentials', value, updated_at: new Date().toISOString() });
    return NextResponse.json({ success: true });
  }
  if (action === 'listVortibdCirculars') {
    try {
      const { token, clientId } = await _vortibdLogin();
      const circulars = await _vortibdFetchCirculars(token, clientId);
      return NextResponse.json({ circulars });
    } catch (e) { return NextResponse.json({ error: e.message || 'Could not reach VortiBD.' }); }
  }
  if (action === 'getVortibdSyncConfig') {
    return NextResponse.json({ config: await _vortibdSyncConfig() });
  }
  if (action === 'saveVortibdSyncConfig') {
    const HHMM = /^([01]\d|2[0-4]):([0-5]\d)$/;
    const rawSchedule = Array.isArray(payload.schedule) ? payload.schedule : [];
    const schedule = rawSchedule
      .map(w => ({ start: String(w.start || ''), end: String(w.end || ''), interval_minutes: parseInt(w.interval_minutes, 10) || 0 }))
      .filter(w => HHMM.test(w.start) && HHMM.test(w.end) && w.interval_minutes > 0);
    if (!schedule.length) return NextResponse.json({ error: 'Add at least one valid time window (HH:MM) with an interval.' });
    const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
    const config = {
      enabled: !!payload.enabled,
      fetch_photos: !!payload.fetch_photos,
      schedule,
      start_date: DATE_RE.test(payload.start_date || '') ? payload.start_date : null,
      end_date: DATE_RE.test(payload.end_date || '') ? payload.end_date : null,
      mapping_template_id: payload.mapping_template_id ? parseInt(payload.mapping_template_id, 10) : null,
    };
    const rows = await sbAdmission('admission_settings?key=eq.vortibd_sync_config');
    if (Array.isArray(rows) && rows.length) await sbAdmission('admission_settings?key=eq.vortibd_sync_config', 'PATCH', { value: config, updated_at: new Date().toISOString() });
    else await sbAdmission('admission_settings', 'POST', { key: 'vortibd_sync_config', value: config, updated_at: new Date().toISOString() });
    return NextResponse.json({ success: true });
  }
  // The one genuinely per-circular piece -- which VortiBD circular feeds
  // this one. Everything else about the sync is the global config above.
  if (action === 'saveVortibdCircularLink') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Missing circular.' });
    const res = await sbAdmission(`exam_circulars?id=eq.${circularId}`, 'PATCH', {
      vortibd_circular_id: payload.vortibd_circular_id ? parseInt(payload.vortibd_circular_id, 10) : null,
    });
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ success: true });
  }
  // Admin-defined "combine these categories into one row" groups for the
  // Submission Summary report -- shared across every admin/committee member
  // viewing this circular's Dashboard, not a per-browser preference, so it
  // persists on the circular itself (same PATCH pattern as saveVortibdCircularLink).
  if (action === 'saveSubmissionSummaryCombines') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Missing circular.' });
    if (!isFullAdmin && !_tabOk(isFullAdmin, await _getCommitteePerms(user_id, circularId), 'applications', 'edit')) return _forbidden();
    const combines = Array.isArray(payload.combines) ? payload.combines : [];
    const res = await sbAdmission(`exam_circulars?id=eq.${circularId}`, 'PATCH', { submission_summary_combines: combines });
    if (res?.error) return NextResponse.json({ error: res.error });
    return NextResponse.json({ success: true });
  }
  if (action === 'vortibdPullFile') {
    const circularId = parseInt(payload.circular_id, 10);
    const circRows = circularId ? await sbAdmission(`exam_circulars?id=eq.${circularId}&select=vortibd_circular_id`) : null;
    const vortibdCircularId = Array.isArray(circRows) && circRows[0] && circRows[0].vortibd_circular_id;
    if (!vortibdCircularId) return NextResponse.json({ error: 'Pick which VortiBD circular feeds this one first.' });
    try {
      const { token, clientId } = await _vortibdLogin();
      const bytes = await _vortibdFetchExportBytes(token, clientId, vortibdCircularId);
      return NextResponse.json({ success: true, file_base64: bytes.toString('base64') });
    } catch (e) { return NextResponse.json({ error: e.message || 'Could not pull from VortiBD.' }); }
  }
  if (action === 'syncVortibdNow') {
    const circularId = parseInt(payload.circular_id, 10);
    if (!circularId) return NextResponse.json({ error: 'Missing circular.' });
    const result = await _runVortibdSync(circularId);
    return NextResponse.json(result);
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
}

export const POST = guarded(_POST);
