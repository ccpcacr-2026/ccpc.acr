import { handleFeed } from '../../../lib/feed-core.mjs';
import { rolesOf as _feedRolesOf } from '../../../lib/staff-session.mjs';
import { issueToken, sessionFrom, rolesOf, signInRequired, forbidden, unavailable } from '../../../lib/staff-session.mjs';
import { isSuperAdmin } from '../../../lib/super-admin.mjs';
import { present, previewOf, cleanAttachment, uploadAddress, DELETED_TEXT } from '../../../lib/chat-files.mjs';
import { cleanFields as _hrCleanFields, TEACHER_TEMPLATE as _HR_TEMPLATE } from '../../../lib/hr-form.mjs';
import { addEvent, statusText } from '../../../lib/hr-account.mjs';
import { signedUrls } from '../../../lib/hr-files.mjs';
import { FILE_PATH } from '../../../lib/hr-form.mjs';
import { paymentsFor, paymentReport, sweepPayments } from '../../../lib/hr-pay.mjs';
import { getGateway, saveGateway, cleanGatewayInput, publicView, openSession, returnUrls, HOSTS } from '../../../lib/sslcommerz.mjs';
import { sendSms, smsHistory, getSmsSettings, saveSmsSettings, normalizePhone, maskPhone, resetMessage, DEFAULT_RESET_TEXT } from '../../../lib/sms.mjs';
import { randomInt as _randomInt, randomBytes as _randomBytes, createHash as _createHash, timingSafeEqual as _timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { rankSubstitutes } from '../../../lib/substitute-rank.mjs';
import { chapterNames as _chapterNames, settlePlan as _settlePlan, matchNames as _matchChapterNames } from '../../../lib/book-chapters-db.mjs';
import { isOverseer as _isOverseerRoles, READ_ONLY_MESSAGE as _READ_ONLY } from '../../../lib/overseer.mjs';
import * as _duty from '../../../lib/duty-core.mjs';
import { publicSection, dayRoutine } from '../../../lib/public-adjust.mjs';
import * as _rs from '../../../lib/routine-sections.mjs';
import * as _exam from '../../../lib/exam-core.mjs';
import * as _live from '../../../lib/live-classes.mjs';
import * as _liveReport from '../../../lib/live-report.mjs';
import * as _classCount from '../../../lib/class-count.mjs';
import * as _distCore from '../../../lib/distribute-core.mjs';
import { makeApi as _makeDistributeApi } from '../../../lib/distribute-db.mjs';
import { decide, runGranted, setupGranted } from '../../../lib/setup-access.mjs';
import { supabaseRequest, castToArray, supabaseStorageUpload, supabaseStoragePublicUrl, supabaseStorageRemove, supabaseCreateSignedUploadUrl } from '@/lib/supabase';

// A "#" in a query path would silently drop every filter after it.
function _restUrl(path) {
  if (String(path).includes('#')) throw new Error('Invalid characters in request.');
  return `${process.env.SUPABASE_URL}/rest/v1/${path}`;
}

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


// A full-day routine reseed (runDailyRoutineSetup) can legitimately take a
// few minutes on the external Apps Script side — this raises the platform's
// own kill switch to accommodate that. 60s is the highest value that's
// guaranteed to work on every Vercel plan (Hobby's hard ceiling); even that
// isn't always enough, which is why runDailyRoutineSetup below aborts its
// own upstream call well before this fires and reports "still working"
// instead of erroring — see _callRoutineGas's timedOut handling.
export const maxDuration = 60;

// Helper: convert empty/blank strings to null (used for date fields throughout)
function d(val) { return (val && String(val).trim() !== '') ? val : null; }

// Normalize blank/placeholder emails. Pass teacherId as fallback to generate a unique placeholder
// so NOT NULL and UNIQUE constraints on app_users.email are always satisfied.
function _sanitizeEmail(e, teacherId) {
  if (e) {
    const s = String(e).trim();
    if (s && s !== '-' && s.toLowerCase() !== 'n/a' && s.toLowerCase() !== 'none') return s;
  }
  return teacherId ? `${teacherId}@no-email.local` : null;
}

// What the profile completion % counts. ONE rule, used by the owner's own
// progress bar (updateProfileProgress in _src/app.js) and by the Users
// Directory, so the two always agree:
//  - only fields a person can actually fill on the form count; hidden fields,
//    HR-managed fields (joining date, career notes, Staff ID, login) and
//    optional ones (caste, alternate address, short name, parents' occupation,
//    TIN/BIN, own income, additional qualification, publications) do not;
//  - each parent counts once (present age OR date of decease);
//  - marriage date counts only for Married / Widow / Divorcee, and the spouse
//    block (name, Bengali name, date of birth, NID, nationality) only for Married;
//  - passport type and expiry count only once a passport number is given;
//  - the education list counts once, as filled when at least one row exists.
const PROFILE_COMPLETION_CORE = [
  'full_name', 'name_bengali', 'designation', 'category', 'school_college',
  'national_id', 'date_of_birth', 'place_of_birth', 'height_feet', 'height_inches',
  'blood_group', 'identification_marks', 'religion', 'nationality',
  'mobile', 'emergency_contact', 'personal_email', 'permanent_address', 'present_address',
  'father_name', 'mother_name', 'marital_status',
];
const PARENT_STATUS_FIELDS = [['father_present_age', 'father_date_of_decease'], ['mother_present_age', 'mother_date_of_decease']];
const MARRIAGE_DATE_STATUSES = ['Married', 'Widow', 'Divorcee'];
const PASSPORT_FIELDS = ['passport_number', 'passport_type', 'passport_date_expiry'];
// [form field name, spouse_details column name] - counted only when Married
const SPOUSE_FIELD_MAP = [
  ['spouse_name_en', 'name_english'], ['spouse_name_bn', 'name_bengali'], ['spouse_dob', 'date_of_birth'],
  ['spouse_nid', 'national_id'], ['spouse_nationality', 'nationality'],
];
// Columns the completion rule reads from users_profile (plus spouse_details and education_records).
const PROFILE_COMPLETION_COLUMNS = ['teacher_id', ...PROFILE_COMPLETION_CORE, ...PARENT_STATUS_FIELDS.flat(), 'marriage_divorce_date', ...PASSPORT_FIELDS];
function _isFilled(v) { return v !== null && v !== undefined && String(v).trim() !== ''; }
function _computeProfileCompletion(row) {
  if (!row) return 0;
  let total = 0, filled = 0;
  const count = v => { total++; if (_isFilled(v)) filled++; };
  PROFILE_COMPLETION_CORE.forEach(f => count(row[f]));
  PARENT_STATUS_FIELDS.forEach(([age, died]) => count(_isFilled(row[age]) ? row[age] : row[died]));
  if (MARRIAGE_DATE_STATUSES.includes(row.marital_status)) count(row.marriage_divorce_date);
  if (row.marital_status === 'Married') {
    const sp = (Array.isArray(row.spouse_details) && row.spouse_details[0]) || {};
    SPOUSE_FIELD_MAP.forEach(([, col]) => count(sp[col]));
  }
  if (_isFilled(row.passport_number)) PASSPORT_FIELDS.forEach(f => count(row[f]));
  count(Array.isArray(row.education_records) && row.education_records.length ? 'yes' : '');
  return total ? Math.round((filled / total) * 100) : 0;
}

// Fallback used by getColleagueProfile when no admin override has been
// saved yet (system_settings key "profile_public_fields") — a reasonable,
// low-sensitivity starting point (contact/work info + education), leaving
// national ID, address, family, financial, and medical fields hidden from
// non-privileged viewers until an admin explicitly opts them in via the
// System > Profile Privacy panel.
const PROFILE_PUBLIC_FIELDS_DEFAULT = [
  'name_bengali', 'designation', 'category', 'school_college', 'joining_date',
  'personal_email', 'mobile', 'tt_phone', 'additional_qualification', 'education_records',
];

// Who sees a colleague's full personnel record when viewing their card.
const PRIVILEGED_ROLES = ['HR', 'VP', 'Admin', 'Principal', 'Cord'];
// Who may EDIT another teacher's Career tab fields (institution/civil
// law-breaking notes) — deliberately never includes the record's own
// owner, even if they hold one of these roles themselves: see
// saveColleagueCareer, which also hard-blocks self-edits server-side.
const CAREER_EDIT_ROLES = ['HR', 'VP', 'Principal', 'Cord', 'Admin'];
const CAREER_FIELDS = ['institution_law_breaking', 'civil_law_breaking'];
// 'counselling' is a staff-only record: the student and guardian are never
// notified and never see it (ccpc-students filters it out too).
const DIARY_ENTRY_TYPES = ['discipline', 'compliment', 'wish', 'homework', 'counselling'];
const DIARY_LABELS = { discipline: 'Discipline Report', compliment: 'Compliment / Good Report', wish: 'Wish / Greeting', homework: 'Homework / To-do', counselling: 'Counselling' };

// Field Category row_filter check (student.field_access_grants.row_filter,
// { column: [values] }, AND across columns, IN within each) — local copy
// of student-admin/route.js's _rowMatchesFilter, used by getTabDataForUser
// below to live-evaluate a tab's linked-category access; same cross-route
// duplication convention already used for the CSV/sheet helpers in this file.
function _matchesRowFilter(student, filter) {
  if (!filter) return true;
  return Object.entries(filter).every(([col, vals]) => {
    if (!Array.isArray(vals) || !vals.length) return true;
    const rawVal = col === 'group' ? (student.group || 'None') : student[col];
    return vals.includes(String(rawVal ?? '').trim());
  });
}

// Helper: average an array of evaluation objects by their .marks field
function avg(evals) {
  if (!evals || !evals.length) return 0;
  return evals.reduce((s, e) => s + parseFloat(e.marks || 0), 0) / evals.length;
}

// Broadcast a real-time event to a specific user's Supabase Realtime channel.
// Fire-and-forget — messaging still works even if broadcast fails.
function _rtBroadcast(userId, event, payload = {}) {
  const url  = `${process.env.SUPABASE_URL}/realtime/v1/api/broadcast`;
  const key  = process.env.SUPABASE_SERVICE_KEY;
  fetch(url, {
    method:  'POST',
    headers: { 'apikey': key, 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ topic: `user:${userId}`, event, payload }] }),
    signal: AbortSignal.timeout(4000)
  }).catch(() => {}); // ignore errors — delivery is best-effort
}

// ── ROUTINE / CLASS ADJUSTMENT ("Cut & Toss") ────────────────────────────────
// Reads from the master scheduling Google Sheet (same spreadsheet the legacy
// Kodular app + Apps Script web app use) and proxies writes to that same
// deployed Apps Script web app, so both systems stay in sync on one source
// of truth. We never reimplement the swap logic itself — only compute which
// row/column to target and hand off to the already-live endpoint.
//
// The institution actually runs three divisions — School, College, Honours —
// each with its own spreadsheet + Apps Script deployment. These two constants
// are now only the fallback for the "school" section when an Admin hasn't
// configured anything yet in System > Routine Settings (see
// _getRoutineSectionConfig below, and routine_section_config in
// system_settings). Never referenced directly anywhere else in this file.
const ROUTINE_SHEET_ID = '11l3oc1mpbR8UerpDxCatzuhcBNqkbdNzWzOTiPPdKgk';
const ROUTINE_GAS_URL  = 'https://script.google.com/macros/s/AKfycbyLXrJdZTvPrGYzt9fhBYa3IEUx5G5MrpyqBraVJR4RrDu0FFukdI8u7PupakA5an5AKA/exec';
const ROUTINE_SECTIONS = ['school', 'college', 'honours'];
const PERIOD_LABELS = ['1st','2nd','3rd','4th/junior tiffin','4th/senior tiffin','5th','6th','7th'];
const WEEKDAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

// Accepts whatever an Admin pastes into a Routine Settings address field — a
// full "https://docs.google.com/spreadsheets/d/{ID}/edit?gid={GID}" link, a
// link without a gid, or a bare spreadsheet ID — and extracts {sheetId, gid}.
// Storing only the raw pasted string (not separate ID/gid fields) means
// there's nothing to keep in sync; this is the single place that ever parses it.
function _parseSheetUrlOrId(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const idMatch = s.match(/\/d\/([a-zA-Z0-9_-]+)/);
  const gidMatch = s.match(/[#&?]gid=(\d+)/);
  return { sheetId: idMatch ? idMatch[1] : s, gid: gidMatch ? gidMatch[1] : null };
}

// Resolves one section's {routineSheetId, gasUrl, archiveSheetId, archiveGid}
// from system_settings' routine_section_config, falling back to the original
// hardcoded school sheet/GAS URL for 'school' when nothing has been
// configured yet (so this ships without breaking the one section already in
// live use). College/Honours have no such fallback — an unconfigured section
// returns nulls, and callers show a "not set up yet" state instead of erroring.
async function _getRoutineSectionConfig(sectionKey) {
  const key = ROUTINE_SECTIONS.includes(sectionKey) ? sectionKey : 'school';
  const settingsRows = await supabaseRequest('system_settings?key=eq.routine_section_config');
  const cfg = (Array.isArray(settingsRows) && settingsRows[0] && settingsRows[0].value) || {};
  const section = cfg[key] || {};
  const routine = _parseSheetUrlOrId(section.routineSheetUrl) || (key === 'school' ? { sheetId: ROUTINE_SHEET_ID, gid: null } : null);
  const archive = _parseSheetUrlOrId(section.archiveSheetUrl);
  const gasUrl = section.gasUrl || (key === 'school' ? ROUTINE_GAS_URL : '');
  return {
    routineSheetId: routine ? routine.sheetId : null,
    gasUrl: gasUrl || null,
    archiveSheetId: archive ? archive.sheetId : null,
    archiveGid: archive ? archive.gid : null,
  };
}

// ── CLASS TEACHER → STUDENT ROSTER ──────────────────────────────────────────
// Authoritative class→teacher list lives in a separate Google Sheet (not the
// routine one above). Same live-fetch-per-request convention as the routine
// feature — no stored table, no cron, always re-derived from the sheet.
const CLASS_TEACHER_SHEET_ID  = '1QSpqo2tq9aWnrJGr4o-EP5F8Y4FQhRck9BCY2IqjZSk';
const CLASS_TEACHER_SHEET_GID = '383089794';

// The sheet's "Class" column uses Roman-numeral/abbreviated internal codes
// (NUR., KG, I..X) but student.students_data.class stores spelled-out English
// words (Nursery, KG, One..Ten) — confirmed by comparing the sheet against the
// live distinct class/section values. Section is otherwise identical except
// one alias ("BS-EV" in the sheet, stored as "BS-E").
const CLASS_TEACHER_NAME_TO_STUDENT_CLASS = {
  'NUR.': 'Nursery', 'KG': 'KG', 'I': 'One', 'II': 'Two', 'III': 'Three', 'IV': 'Four',
  'V': 'Five', 'VI': 'Six', 'VII': 'Seven', 'VIII': 'Eight', 'IX': 'Nine', 'X': 'Ten',
};
const CLASS_TEACHER_SECTION_ALIASES = { 'BS-EV': 'BS-E' };

// Manual per-student overrides a class teacher can apply on top of the
// ESP32-device-derived present/absent baseline (see getMyClassTodayAttendance).
const MY_CLASS_ATTENDANCE_STATUSES = new Set(['present', 'absent', 'late', 'missing', 'late_absent', 'leave']);

// This server process runs in UTC, not Bangladesh time — a plain
// new Date().toISOString() "today" would resolve to yesterday for the
// first 6 hours of every Bangladesh day (UTC+6, no DST), hiding today's
// real device punches behind a "today" that's actually still yesterday.
function _todayBdIso() {
  return new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
}

// Authorization gate for the per-student attendance-marking endpoints below:
// re-derives the caller's own class-teacher assignments (never trusts a
// class from the client) and confirms the target student actually sits in
// one of them, so a teacher can only ever mark their own students.
async function _isCallerStudentAuthorized(userId, studentId) {
  const assignments = await _getClassTeacherAssignments();
  const mine = assignments.filter(a => a.resolvedUserId === userId);
  for (const { className, section, extraCriteria } of mine) {
    const studentClass = CLASS_TEACHER_NAME_TO_STUDENT_CLASS[className] || className;
    const studentSection = CLASS_TEACHER_SECTION_ALIASES[section] || section;
    const rows = await _sbStudent(
      `students_data?student_id=eq.${encodeURIComponent(studentId)}&class=eq.${encodeURIComponent(studentClass)}&section=eq.${encodeURIComponent(studentSection)}${_extraCriteriaQS(extraCriteria)}&select=student_id`
    );
    if (Array.isArray(rows) && rows.length) return true;
  }
  return false;
}

// Minimal RFC4180 CSV parser — gviz always quotes every field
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

// Cache-bust with a timestamp — Google's gviz CSV export can otherwise return a
// cached copy for a short window, which would hide a write that just happened.
// `selector` is { name } to pick a tab by name (every routine/adjustment tab)
// or { gid } to pick it by tab id (the archive tab, which may live in a
// wholly different spreadsheet than the section's main routine sheet).
async function _fetchSheetRows(sheetId, selector, timeoutMs = 15000) {
  const tabParam = selector && selector.gid != null
    ? `gid=${encodeURIComponent(selector.gid)}`
    : `sheet=${encodeURIComponent((selector && selector.name) || '')}`;
  const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&${tabParam}&_=${Date.now()}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
  if (!res.ok) throw new Error(`Could not read sheet (HTTP ${res.status})`);
  return _parseCsv(await res.text());
}

function _findPeriodCols(headerRow) {
  const cols = [];
  (headerRow || []).forEach((h, i) => {
    const norm = String(h || '').trim().toLowerCase();
    if (PERIOD_LABELS.some(k => k.toLowerCase() === norm)) cols.push({ idx: i, label: String(h).trim() });
  });
  return cols;
}

// The "Classes" sheet's gviz CSV export has a leading blank column not present
// in the sheet's visual layout, so column positions must never be hardcoded —
// find the "Weekday" column by its header text (it's fully populated on every
// row, unlike the neighboring "first row of the day" grouping column).
function _findWeekdayCol(headerRow) {
  return (headerRow || []).findIndex(h => String(h).trim() === 'Weekday');
}

// Same cache-busted/no-store convention as _fetchSheetRows, but by gid — the
// class-teacher sheet isn't the routine spreadsheet and its tab is referenced
// by gid, not name.
async function _fetchCsvByGid(sheetId, gid, timeoutMs = 15000) {
  const url = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}&_=${Date.now()}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
  if (!res.ok) throw new Error(`Could not read class-teacher sheet (HTTP ${res.status})`);
  return _parseCsv(await res.text());
}

// Exact row count for a filtered query, without fetching the rows
// themselves — supabaseRequest() only ever returns the parsed body, so this
// does its own minimal fetch (Range: 0-0, just one row) with
// Prefer: count=exact and reads the total off the Content-Range response
// header (PostgREST's format: "0-0/1234"). Used so a capped/paginated list
// (e.g. Lesson Plan's 500-row cap) can still show "Showing 500 of 1234"
// instead of silently pretending 500 is everything.
async function _countRows(path) {
  try {
    const res = await fetch(_restUrl(path), {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
        'Accept-Profile': 'teacher_staff',
        Prefer: 'count=exact',
        Range: '0-0',
      },
    });
    const range = res.headers.get('content-range'); // "0-0/1234"
    const total = range && range.includes('/') ? Number(range.split('/')[1]) : null;
    return Number.isFinite(total) ? total : null;
  } catch (e) { return null; }
}

// Cross-schema GET into the `student` schema (same Supabase project, service
// key, Accept-Profile header) — same pattern as student-admin/route.js's own
// sb() helper. Free-standing so it's shared by every class-teacher handler
// below without duplicating the fetch/header boilerplate each time.
// "Nine-B-12": class, section and roll under a student's name.
const _studentSeat = s => [s.class, s.section, s.roll].filter(v => v && v !== '--').join('-');

// Adds who wrote each forum post or reply: name, profile picture, the line under
// the name and more about them, for staff and for students ("student:<id>").
async function _forumWithAuthors(rows) {
  const ids = [...new Set(rows.map(r => r.author_id).filter(Boolean))];
  const pupilIds = ids.filter(i => i.startsWith('student:')).map(i => i.slice('student:'.length));
  const staffIds = ids.filter(i => !i.startsWith('student:'));
  const list = a => a.map(encodeURIComponent).join(',');
  const [staff, pupils] = await Promise.all([
    staffIds.length ? supabaseRequest(`users_profile?teacher_id=in.(${list(staffIds)})&select=teacher_id,full_name,photo_url,designation,category`) : [],
    pupilIds.length ? _sbStudent(`students_data?student_id=in.(${list(pupilIds)})&select=student_id,student_name,photo,class,section,roll`) : [],
  ]);
  const who = new Map();
  if (Array.isArray(staff)) staff.forEach(p => who.set(p.teacher_id, { name: p.full_name, photo: p.photo_url, sub: p.designation, about: p.category }));
  if (Array.isArray(pupils)) pupils.forEach(s => who.set('student:' + s.student_id, {
    name: s.student_name, photo: s.photo, sub: _studentSeat(s), about: `Student · ID ${s.student_id}`,
  }));
  rows.forEach(r => {
    const author = who.get(r.author_id);
    if (author) {
      r.author_name = author.name || null;
      r.author_photo = author.photo || null;
      r.author_sub = author.sub || null;
      r.author_about = author.about || null;
    }
  });
  return rows;
}

async function _sbStudent(path) {
  const res = await fetch(_restUrl(path), {
    headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, 'Accept-Profile': 'student' },
  });
  return res.ok ? res.json() : [];
}

// A database function in the student schema.
async function _studentRpc(name, body) {
  const res = await fetch(_restUrl(`rpc/${name}`), {
    method: 'POST',
    headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json', 'Content-Profile': 'student' },
    body: JSON.stringify(body),
  });
  return res.ok ? res.json() : [];
}

// Live Classes dashboard: Admin / VP / Cord / Principal, or a role given the module in Role Access.
async function _canSeeLiveClasses(callerId) {
  if (!callerId) return false;
  if (await _isCordVpOrAdmin(callerId)) return true;
  const roles = await rolesOf(String(callerId));
  return roles.includes('Principal') || _roleAllows(roles, 'live_classes', 'view');
}

const _rows = v => (Array.isArray(v) ? v : []);
const _hm = t => { const m = String(t || '').match(/^(\d\d):(\d\d)/); return m ? +m[1] * 60 + +m[2] : null; };

async function _liveDay(date) {
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
  const [slots, allClasses, days, postponed, events, overrides, settings, punches, profiles, counts, devices] = await Promise.all([
    supabaseRequest(`routine_slots?day_of_week=eq.${weekday}&select=section,class_name,period_label,teacher_shortnames,subject&limit=3000`),
    supabaseRequest('routine_slots?day_of_week=eq.0&select=section,class_name&limit=3000'),
    supabaseRequest(`routine_adjustment_days?adjustment_date=eq.${date}&select=id`),
    supabaseRequest(`postponed_periods?class_date=eq.${date}&select=section,period_label,class_name`),
    supabaseRequest(`calendar_events?event_type=eq.holiday&event_date=lte.${date}&or=(end_date.gte.${date},and(end_date.is.null,event_date.eq.${date}))&select=title,event_date,end_date,event_type,is_observance,audience`),
    supabaseRequest(`working_day_overrides?work_date=eq.${date}&select=section,work_date`),
    supabaseRequest(`system_settings?key=in.(routine_season,${_distCore.ROTATION_KEY},adjust_policy)&select=key,value`),
    supabaseRequest(`teacher_punches?punch_date=eq.${date}&kind=is.null&select=teacher_id,in_time,device_hash&order=in_time.asc&limit=3000`),
    supabaseRequest('users_profile?select=teacher_id,full_name,shortname,nfc_uid&limit=2000'),
    _studentRpc('live_class_counts', { p_date: date }),
    _sbStudent('device_health?select=device_hash,assigned_class,assigned_section,assigned_extra_classes,assigned_class_times&order=created_at.desc&limit=500'),
  ]);
  const ids = _rows(days).map(d => d.id);
  const [adjustments, absences] = ids.length ? await Promise.all([
    supabaseRequest(`routine_adjustments?day_id=in.(${ids.join(',')})&select=absent_teacher_shortname,period_label,substitute_teacher_shortname`),
    supabaseRequest(`routine_absences?day_id=in.(${ids.join(',')})&select=teacher_shortname,periods`),
  ]) : [[], []];
  const setting = {}; _rows(settings).forEach(r => { setting[r.key] = r.value; });

  let examPapers = [];
  if (_duty.normalizePolicy(setting.adjust_policy || null).pause_on_exam) {
    const sets = _rows(await supabaseRequest('exam_routine_sets?active=eq.true&select=id'));
    if (sets.length) examPapers = _rows(await supabaseRequest(`exam_routine_papers?set_id=in.(${sets.map(x => x.id).join(',')})&exam_date=eq.${date}&select=class_name,periods`));
  }
  const offReason = {};
  const why = section => (section in offReason ? offReason[section] : (offReason[section] = _duty.dayOffReason(section, date, _rows(events), _rows(overrides))));
  const rot = _distCore.makeRotation(setting[_distCore.ROTATION_KEY] || null);
  const isFree = (slot, i) => {
    const parts = String(slot.subject || '').split('/').map(x => x.trim());
    if (parts.length !== (slot.teacher_shortnames || []).length || !_distCore.rotationPair(parts, rot)) return false;
    const on = _distCore.normKey(_distCore.activePart(parts, date, rot));
    return parts.some(p => _distCore.normKey(p) === on) && _distCore.normKey(parts[i]) !== on;
  };
  const classes = _live.dayPlan({
    slots: _rows(slots), adjustments: _rows(adjustments), absences: _rows(absences), postponed: _rows(postponed), isFree,
    isHeld: slot => !why(slot.section) && !examPapers.some(x => _exam.classCovers(x.class_name, slot.class_name) && (!(x.periods || []).length || x.periods.includes(slot.period_label))),
  });
  const have = new Set(classes.map(c => c.name));
  _rows(allClasses).forEach(c => { if (!have.has(c.class_name)) { have.add(c.class_name); classes.push({ name: c.class_name, section: c.section, periods: [] }); } });

  const shortOf = {}; _rows(profiles).forEach(p => { if (p.shortname) shortOf[String(p.teacher_id)] = String(p.shortname).trim(); });
  const today = _todayBdIso();
  const bd = new Date(Date.now() + 6 * 3600 * 1000);
  const now = date < today ? 1440 : date > today ? -1 : bd.getUTCHours() * 60 + bd.getUTCMinutes();
  // which routine classes each device is in, by its assigned class and section
  const byKey = {};
  classes.forEach(c => { const f = _live.studentFilter(c.name); if (f) byKey[`${f.cls}-${f.section}`] = c.name; });
  const deviceAt = _live.deviceRooms(_rows(devices));
  const rooms = (hash, at) => deviceAt(hash, at).map(k => byKey[k]).filter(Boolean);
  const others = _live.applyPunches(classes, _rows(punches).map(p => ({ shortname: shortOf[String(p.teacher_id)] || String(p.teacher_id), at: _hm(p.in_time), device: p.device_hash || '' })),
    { season: (setting.routine_season && setting.routine_season.school) || null, date, now,
      rooms, carded: new Set(_rows(profiles).filter(p => p.nfc_uid && p.shortname).map(p => String(p.shortname).trim().toUpperCase())) });
  const fullName = {}; _rows(profiles).forEach(p => { if (p.shortname && p.full_name) fullName[String(p.shortname).trim().toUpperCase()] = p.full_name; });
  const named = t => { t.name = fullName[String(t.shortname).toUpperCase()] || ''; };
  classes.forEach(c => { c.active.forEach(named); c.periods.forEach(p => p.teachers.forEach(named)); });
  classes.forEach(c => { c.counts = _live.classCounts(_rows(counts), _live.studentFilter(c.name)); c.off = why(c.section) || ''; });
  // the school timetable the period times came from (as on the Routine page)
  const chosen = setting.routine_season && setting.routine_season.school;
  const season = chosen || (Number(date.slice(5, 7)) >= 11 || Number(date.slice(5, 7)) <= 3 ? 'winter' : 'summer');
  return { classes, others, now, today, season };
}

// PostgREST silently caps ANY select at this project's configured max_rows
// (3000) with no explicit Range header — confirmed live: students_data has
// 3913 rows, so a plain unbounded _sbStudent() fetch against it only ever
// returns 3000 of them (whichever happened to come back first, no
// guaranteed order), silently missing entire classes' worth of students.
// Paginates with Range instead of trusting one request for a table that
// can legitimately exceed that cap.
async function _sbStudentAllRows(path) {
  const PAGE = 3000;
  let all = [];
  let offset = 0;
  while (true) {
    const res = await fetch(_restUrl(path), {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
        'Accept-Profile': 'student',
        Range: `${offset}-${offset + PAGE - 1}`,
      },
    });
    if (!res.ok) return [];
    const page = await res.json();
    if (!Array.isArray(page)) return all;
    all = all.concat(page);
    if (page.length < PAGE) break;
    offset += PAGE;
  }
  return all;
}

// Single-round-trip upsert — path must include `?on_conflict=<cols>`.
// Cuts the check-then-PATCH-or-POST pattern used elsewhere down to one
// request, which matters for the My Students toggle: that round trip
// happens on every single tap, so shaving it to one call (plus the
// authorization check) is the difference between "instant" and "laggy".
async function _sbStudentUpsert(path, payload) {
  const res = await fetch(_restUrl(path), {
    method: 'POST',
    headers: {
      apikey: process.env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      'Accept-Profile': 'student',
      'Content-Profile': 'student',
      Prefer: 'resolution=merge-duplicates,return=representation',
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (res.status >= 400) return { error: 'Supabase Error', details: text, status: res.status };
  return text ? JSON.parse(text) : null;
}

// Write counterpart to _sbStudent (GET-only above) — needed by
// applyClassTeacherSync below, the only exec/route.js handler that writes
// into the `student` schema directly rather than through student-admin/route.js.
async function _sbStudentWrite(path, method, payload) {
  const res = await fetch(_restUrl(path), {
    method,
    headers: {
      apikey: process.env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      'Accept-Profile': 'student',
      'Content-Profile': 'student',
      Prefer: 'return=representation',
    },
    body: payload != null ? JSON.stringify(payload) : undefined,
  });
  const text = await res.text();
  if (res.status >= 400) return { error: 'Supabase Error', details: text, status: res.status };
  if (!text) return null;
  try { return JSON.parse(text); } catch { return { error: 'Parse Error', details: text }; }
}

// Resolves every row of the class-teacher sheet to a real ccpc-teachers
// user_id: try the sheet's own ID column first (most rows are "#N/A" in
// practice), then fall back to the same shortname→full_name→teacher_id chain
// _resolveUserIdsByShortnames already uses for the unrelated routine feature
// (the two sheets share the same shortname vocabulary, confirmed against the
// "Logged in info" tab). Free-standing (not a `handlers` property) since it's
// an internal building block only the validated handlers below should call.
// The class-teacher list is rebuilt from a Google Sheet plus three tables, which took several seconds on every call
// (the Calendar and the Dashboard waited 10+ s for anyone who is not Admin/Cord/VP). It changes a few times a year,
// so one copy is kept for a minute; the admin save below clears it at once.
// Google Sheets is read only when an Admin presses a pull button. It can take 12
// seconds or not answer at all, so every screen reads the database copy instead.
async function _googleRows(read) {
  for (let i = 1; ; i++) {
    try { return await read(); } catch (e) { if (i >= 3) throw new Error('Google Sheets did not answer. Please try again in a minute.'); }
  }
}
// What screens use is the copy in system_settings. It is filled from Google the
// first time it is missing, and after that only by a pull button.
async function _savedCopy(key) {
  const rows = await supabaseRequest(`system_settings?key=eq.${encodeURIComponent(key)}&select=value`);
  if (!Array.isArray(rows)) throw new Error('Could not read the saved copy.');
  return rows[0] ? rows[0].value : null;
}
async function _saveCopy(key, value) {
  const saved = await supabaseRequest('system_settings?on_conflict=key', 'post', [{ key, value }]);
  if (saved && saved.error) throw new Error('Could not save the copy.');
}
const _firstPulls = new Map();
function _firstPull(key, pull) {
  if (!_firstPulls.has(key)) _firstPulls.set(key, pull().finally(() => _firstPulls.delete(key)));
  return _firstPulls.get(key);
}
// Staff names and short names. Only these three columns of the tab are kept.
const STAFF_SHEET_COLUMNS = ['Full Name', 'NAME IN SHORT', 'Designation'];
async function _staffDirectoryRows(sheetId) {
  const key = 'staff_sheet_' + sheetId;
  const saved = await _savedCopy(key);
  if (saved) return saved.rows || [];
  await _firstPull(key, () => _pullStaffSheet(sheetId, 'first use'));
  return (await _savedCopy(key))?.rows || [];
}
// The class-teacher sheet, until a reviewed list has been saved from the sync screen.
const CLASS_SHEET_COLUMNS = ['Classes', 'ID', 'Sort Names', 'Class', 'Section'];
async function _readClassSheet() {
  const rows = await _googleRows(() => _fetchCsvByGid(CLASS_TEACHER_SHEET_ID, CLASS_TEACHER_SHEET_GID, 30000));
  const header = (rows[0] || []).map(h => String(h).trim());
  const at = CLASS_SHEET_COLUMNS.map(c => header.indexOf(c));
  if (at[0] < 0) throw new Error('The class teacher sheet has no "Classes" column.');
  return [CLASS_SHEET_COLUMNS, ...rows.slice(1).map(r => at.map(i => (i < 0 ? '' : String(r[i] || '').trim())))];
}
async function _classTeacherSheetRows() {
  const saved = await _savedCopy('class_teacher_sheet');
  if (saved) return saved.rows || [];
  return _firstPull('class_teacher_sheet', async () => {
    const rows = await _readClassSheet();
    await _saveCopy('class_teacher_sheet', { rows, pulled_at: new Date().toISOString() });
    return rows;
  });
}
async function _pullStaffSheet(sheetId, by) {
  const rows = await _googleRows(() => _fetchSheetRows(sheetId, { name: 'Logged in info' }, 30000));
  const header = (rows[0] || []).map(h => String(h).trim());
  const at = STAFF_SHEET_COLUMNS.map(c => header.indexOf(c));
  if (at[0] < 0 || at[1] < 0) throw new Error('The "Logged in info" tab has no Full Name / NAME IN SHORT columns.');
  const kept = rows.slice(1).map(r => at.map(i => (i < 0 ? '' : String(r[i] || '').trim()))).filter(r => r[0] && r[1]);
  if (!kept.length) throw new Error('The sheet gave no names, so the saved list was left as it is.');
  await _saveCopy('staff_sheet_' + sheetId, { rows: [STAFF_SHEET_COLUMNS, ...kept], pulled_at: new Date().toISOString(), by });
  return kept.length;
}
let _ctaCache = null;
async function _getClassTeacherAssignments() {
  if (_ctaCache && Date.now() - _ctaCache.at < 60e3) return structuredClone(await _ctaCache.p);
  const p = _getClassTeacherAssignmentsFresh();
  _ctaCache = { at: Date.now(), p };
  p.catch(() => { if (_ctaCache && _ctaCache.p === p) _ctaCache = null; });
  return structuredClone(await p);
}
async function _getClassTeacherAssignmentsFresh() {
  return _mergeClassTeachers(await _classTeacherSheetRows().catch(() => []));
}
// The sheet's rows merged over the database.
async function _mergeClassTeachers(sheetRows) {
  const [profiles, dbAssignments] = await Promise.all([
    supabaseRequest('users_profile?select=teacher_id,full_name'),
    // Admin-assignable fallback (student.class_teacher_assignments, managed
    // from the "Assign Class Teacher" admin view) — only ever fills in for a
    // class/section the sheet itself couldn't resolve a user for, never
    // overrides a real sheet match. Keyed in the student DB's own class/
    // section spelling (e.g. "Six"/"A"), not the sheet's internal codes.
    // extra_criteria narrows a combo beyond class+section (e.g.
    // {"session":"2026"} or {"group":"Science"}) — one class+section can
    // have several rows here, each scoped to a different teacher, whenever
    // the sheet's single-teacher-per-section model doesn't fit (overlapping
    // cohorts sharing a class+section, group-split sections, etc).
    _sbStudent('class_teacher_assignments?select=class,section,user_id,extra_criteria'),
  ]);

  // Class teachers have no section of their own, so this is pinned to 'school'.
  const directory = await handlers.getRoutineDirectory(['school']);

  const dbRows = Array.isArray(dbAssignments) ? dbAssignments : [];
  const isPlainCombo = (ec) => !ec || typeof ec !== 'object' || Array.isArray(ec) || !Object.keys(ec).length;
  // Only a PLAIN (no extra_criteria) DB row can silently fill in for a sheet
  // row the sheet itself couldn't resolve a teacher for — a scoped combo
  // (session/group-specific) has no equivalent single-teacher meaning at
  // the sheet-row level, so it's never used for this particular fallback.
  const plainDbByKey = new Map();
  dbRows.forEach(r => { if (isPlainCombo(r.extra_criteria)) plainDbByKey.set(`${r.class}||${r.section}`, r.user_id); });
  // A class+section with ANY scoped DB row means an admin deliberately split
  // its teaching by some criterion (overlapping cohorts sharing a section,
  // a group-split section, etc) — the sheet's own flat single-teacher
  // resolution for that EXACT combo must be suppressed entirely below, even
  // a real id/shortname match, or that unscoped roster gets unioned back
  // in with the scoped one and silently erases the narrowing (confirmed
  // live: this was still pulling in students from the wrong session).
  const scopedSectionKeys = new Set(dbRows.filter(r => !isPlainCombo(r.extra_criteria)).map(r => `${r.class}||${r.section}`));
  const consumedPlainKeys = new Set();

  const header = sheetRows[0] || [];
  const classesIdx = header.findIndex(h => String(h).trim() === 'Classes'); // first occurrence
  const idIdx       = header.findIndex(h => String(h).trim() === 'ID');
  const snIdx        = header.findIndex(h => String(h).trim() === 'Sort Names');
  const classIdx     = header.findIndex(h => String(h).trim() === 'Class');   // second table's split column
  const sectionIdx   = header.findIndex(h => String(h).trim() === 'Section');

  const teacherIdSet = new Set();
  const nameByNormalized = {};
  (Array.isArray(profiles) ? profiles : []).forEach(p => {
    if (p.teacher_id) teacherIdSet.add(String(p.teacher_id));
    const key = _normalizeName(p.full_name);
    if (key) nameByNormalized[key] = p.teacher_id;
  });
  const shortnameToFullName = {};
  directory.forEach(d => { shortnameToFullName[d.shortname.toLowerCase()] = d.fullName; });

  const out = [];
  const seenKeys = new Set();
  if (classesIdx >= 0) {
    for (let i = 1; i < sheetRows.length; i++) {
      const row = sheetRows[i];
      const classKey = String(row[classesIdx] || '').trim();
      if (!classKey || classKey === '-') break; // sheet trails off into unrelated tables after the class list

      const idVal = String(row[idIdx] || '').trim();
      let resolvedUserId = null, resolvedVia = null;
      if (idVal && idVal !== '#N/A' && teacherIdSet.has(idVal)) {
        resolvedUserId = idVal; resolvedVia = 'id';
      } else {
        const shortname = String(row[snIdx] || '').trim();
        const fullName = shortname ? shortnameToFullName[shortname.toLowerCase()] : '';
        const normalized = fullName ? _normalizeName(fullName) : '';
        if (normalized && nameByNormalized[normalized]) {
          resolvedUserId = nameByNormalized[normalized]; resolvedVia = 'shortname';
        }
      }

      const className = classIdx >= 0 ? String(row[classIdx] || '').trim() : '';
      const section = sectionIdx >= 0 ? String(row[sectionIdx] || '').trim() : '';
      const dbKey = `${CLASS_TEACHER_NAME_TO_STUDENT_CLASS[className] || className}||${CLASS_TEACHER_SECTION_ALIASES[section] || section}`;
      seenKeys.add(dbKey);
      if (scopedSectionKeys.has(dbKey)) {
        // Deliberately split by the DB's scoped combos — never let even a
        // real id/shortname sheet match stand in for "the whole section."
        resolvedUserId = null; resolvedVia = null;
      } else if (!resolvedUserId && plainDbByKey.has(dbKey)) {
        resolvedUserId = plainDbByKey.get(dbKey); resolvedVia = 'db';
        consumedPlainKeys.add(dbKey);
      }

      out.push({ classKey, className, section, resolvedUserId, resolvedVia, extraCriteria: {} });
    }
  }

  // Every DB row not already surfaced above gets its own entry: any SCOPED
  // (non-plain) combo always does, since the sheet has no way to represent
  // those at all — plus any plain combo for a class/section the sheet never
  // listed, or didn't consume as a gap-fill above. className/section here
  // are already in the student DB's own spelling, so the
  // CLASS_TEACHER_NAME_TO_STUDENT_CLASS/SECTION_ALIASES lookups downstream
  // (keyed by the sheet's internal codes) pass them through unchanged.
  dbRows.forEach(r => {
    const key = `${r.class}||${r.section}`;
    const plain = isPlainCombo(r.extra_criteria);
    if (plain && (seenKeys.has(key) || consumedPlainKeys.has(key))) return;
    out.push({
      classKey: `${r.class} ${r.section}`,
      className: r.class,
      section: r.section,
      resolvedUserId: r.user_id,
      resolvedVia: 'db',
      extraCriteria: plain ? {} : r.extra_criteria,
    });
  });

  return out;
}

// Turns a class-teacher assignment's extra_criteria ({"session":"2026"} etc)
// into an additional PostgREST exact-match querystring suffix — shared by
// every roster query below so a scoped combo actually narrows who's in it,
// instead of the extra_criteria being resolved and then silently dropped.
function _extraCriteriaQS(extraCriteria) {
  return Object.entries(extraCriteria || {})
    .map(([k, v]) => `&${encodeURIComponent(k)}=eq.${encodeURIComponent(v)}`)
    .join('');
}

async function _callRoutineGas(gasUrl, params, timeoutMs = 20000) {
  const qs = new URLSearchParams(params).toString();
  try {
    const res = await fetch(`${gasUrl}?${qs}`, { signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch (e) {
    // AbortSignal.timeout() rejects with a DOMException named 'TimeoutError'
    // — distinguished from a real HTTP-level failure so a caller that can
    // tolerate a slow-but-still-running script (runDailyRoutineSetup) can
    // report "still working" instead of a hard failure. The Apps Script
    // execution itself isn't stopped by us giving up on the HTTP response —
    // it keeps running on Google's side regardless.
    const timedOut = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return { ok: false, status: 0, text: timedOut ? '' : String((e && e.message) || e), timedOut };
  }
}

async function _isCordOrAdmin(callerId) {
  if (!callerId) return false;
  const users = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerId)}&select=role`);
  const role = Array.isArray(users) && users[0] ? users[0].role : '';
  const roles = String(role || '').split(',').map(r => r.trim());
  return roles.some(r => ['Cord', 'Admin'].includes(r));
}

// A Principal with no working role looks at everyone's routine, lesson plans, quizzes and study material and
// changes nothing (lib/overseer.mjs). "Sees every lesson plan" = Admin, Cord, or that Principal.
async function _isOverseerCaller(callerId) {
  if (!callerId) return false;
  const users = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerId)}&select=role`);
  const role = Array.isArray(users) && users[0] ? users[0].role : '';
  return _isOverseerRoles(String(role || '').split(',').map(r => r.trim()).filter(Boolean));
}
async function _canSeeEveryPlan(callerId) {
  return (await _isCordOrAdmin(callerId)) || (await _isOverseerCaller(callerId));
}

// Cord, VP and Admin run the adjustment board (set up a day, cover a period).
// Keeps a duty type or place for next time. The same words in other capitals use the spelling saved first. Never stops the save.
async function _rememberDuty(cause, kind, label, callerId) {
  if (!label) return label;
  try {
    const rows = await supabaseRequest(`duty_options?cause=eq.${cause}&kind=eq.${kind}&label_key=eq.${encodeURIComponent(label.toLowerCase())}&select=id,label`);
    if (Array.isArray(rows) && rows[0]) {
      await supabaseRequest(`duty_options?id=eq.${rows[0].id}`, 'PATCH', { last_used: new Date().toISOString() });
      return rows[0].label;
    }
    await supabaseRequest('duty_options', 'POST', { cause, kind, label, created_by: callerId });
  } catch { /* only a suggestion */ }
  return label;
}
async function _isCordVpOrAdmin(callerId) {
  if (!callerId) return false;
  const users = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerId)}&select=role`);
  const role = Array.isArray(users) && users[0] ? users[0].role : '';
  return String(role || '').split(',').map(r => r.trim()).some(r => ['Cord', 'VP', 'Admin'].includes(r));
}

// ── Section coordinators ────────────────────────────────────────────────────
// A Cord / VP may run the routine (adjustment board, causes, postponed periods, set-up of a day, routine import) of the
// sections named by their roles in Users & Access: 'School Cord', 'College Cord', 'Honours Cord' (given on top of Cord).
// A Cord / VP who has none of those roles keeps every section (as before); the Admin always has every section.
const _SECTION_DENIED = 'You are not a coordinator of this section.';
const ROUTINE_CORD_ROLES = { school: 'School Cord', college: 'College Cord', honours: 'Honours Cord' };
async function _routineScope(callerId) {
  if (!callerId) return { ok: false };
  const users = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerId)}&select=role`);
  const roles = String((Array.isArray(users) && users[0] && users[0].role) || '').split(',').map(r => r.trim());
  if (roles.includes('Admin')) return { ok: true, all: true, admin: true, cord: true };
  const cord = roles.includes('Cord');
  const mine = ROUTINE_SECTIONS.filter(k => roles.includes(ROUTINE_CORD_ROLES[k]));
  if (!cord && !roles.includes('VP') && !mine.length) return { ok: false };
  return mine.length ? { ok: true, all: false, sections: new Set(mine), cord } : { ok: true, all: true, cord };
}
// opts.cordOnly: the routine import / export, which a VP never had.
async function _canRunSection(callerId, section, opts) {
  const sc = await _routineScope(callerId);
  if (!sc.ok) return false;
  if (opts && opts.cordOnly && !sc.cord) return false;
  // Importing and editing the stored routine stays with that section's own Cord; the shared day board is open to either.
  return sc.all || (opts && opts.cordOnly ? [section] : _rs.slotSections(section)).some(k => sc.sections.has(k));
}

// ID Card Process is deliberately NOT a role (no "ID Card Admin" role
// string) — access is the Admin role (unconditional, mirrors the client's
// own _isModuleVisibleForRole bypass) OR an explicit per-person grant on the
// 'id_card_process' module key, stored in the same system_settings
// 'user_module_permissions' key-value row every other per-person module
// grant already uses (e.g. Admission's Committee tab additively granting
// 'admission_admin'). Re-checked fresh on every action below — the sidebar
// link hiding is convenience only, never the real boundary.
// ── ROLE ACCESS (Super Admin): what each role may do in each module ────────────────────────────────────
// system_settings.role_permissions = { role: { moduleKey: level } }, levels in this order, each including the ones
// before it: none < view < act (do the module's actions) < edit_own < edit < delete. The menu reads it (client), and
// the modules below that check access on the server read it too; a role or module it says nothing about works as
// it always did. system_settings.custom_roles = [{ name, created_at, created_by }]: roles made by the Super Admin.
const _RANK = { none: 0, view: 1, act: 2, edit_own: 3, edit: 4, delete: 5 };
const _BUILTIN_ROLES = ['Teacher', 'Staff', 'HR', 'Principal', 'VP', 'Admin', 'Cord', 'Admission Admin', 'Student Portal Admin', 'Canteen Admin', 'Inventory Admin', 'Accounts Admin', 'Class Teacher', 'Registration Admin', 'Study Zone Admin', 'School Cord', 'College Cord', 'Honours Cord', 'Class Cord'];
const _ROLE_NAME = /^[A-Za-z0-9][A-Za-z0-9 .&'()-]{0,38}[A-Za-z0-9.)]$/;
const _SUPER_ONLY = new Set(['getRoleAccess', 'saveRoleAccess', 'createCustomRole', 'deleteCustomRole', 'getSmsGateway', 'saveSmsGateway', 'testSmsGateway', 'getSmsLog', 'getPaymentGateway', 'savePaymentGateway', 'testPaymentGateway', 'getPaymentReport', 'runPaymentCheck']);

// ── PASSWORD RESET BY SMS CODE ────────────────────────────────────────────────────────────────────────
// Kept in this server's memory (a code lives ten minutes, so a restart only means asking again).
// A code can be wrong 5 times, one person can ask once a minute and 5 times an hour, and the whole portal 300 times an hour.
const _otps = globalThis.__pwOtps || (globalThis.__pwOtps = new Map());
const _otpHash = (salt, code) => _createHash('sha256').update(salt + ':' + code).digest();
const _otpAsk = globalThis.__pwOtpAsk || (globalThis.__pwOtpAsk = []);   // when codes were sent, newest last
const _otpLog = globalThis.__pwOtpLog || (globalThis.__pwOtpLog = new Map());   // user id -> when their codes were sent
// The limits are set by the Super Admin (Administration > SMS Gateway). 0 means no limit.
const _LIMIT_DEFAULTS = { userPerMinute: 1, userPerHour: 5, portalPerMinute: 30, portalPerHour: 300 };
const _cleanLimits = d => {
  const out = {};
  for (const k of Object.keys(_LIMIT_DEFAULTS)) {
    const n = Number(d && d[k]);
    out[k] = Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 100000) : _LIMIT_DEFAULTS[k];
  }
  return out;
};
const _within = (list, ms, now) => list.filter(x => now - x < ms).length;
// Who a staff account is (name and designation), kept with every SMS in the history.
async function _whoIs(userId) {
  const id = String(userId || '');
  try {
    const r = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(id)}&select=full_name,designation&limit=1`);
    const row = Array.isArray(r) && r[0];
    return { id, name: (row && row.full_name) || id, designation: (row && row.designation) || '' };
  } catch (e) { return { id, name: id, designation: '' }; }
}async function _phoneOf(user) {
  if (user.phone) return user.phone;
  const rows = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(user.user_id)}&select=mobile,phone`);
  const p = Array.isArray(rows) && rows[0];
  return (p && (p.mobile || p.phone)) || '';
}

// ── HR COMMITTEE (Admin only) ─────────────────────────────────────────────────────────────────────────
// People who do some of the HR role's work without having the HR role. system_settings.hr_committee =
// { members: [{ user_id, areas: { area: 'none'|'view'|'edit' }, added_at }] }. Each area is one set of things the HR role
// may do on the server (see _execRefusal): View lets the member read, Edit lets them change. The role itself is untouched.
const _HR_AREAS = {
  accounts: 'Staff accounts (Users, Register, roles)',
  registry: 'Staff registry and ACR records',
  personnel: 'Personnel records and profiles',
  categories: 'Staff categories',
  committees: 'Committee management',
  recruitment: 'HR Admin (job circulars and applicants)',
};
// HR Admin: job circulars with a designed form, and the applications that come in. HR role, or an HR committee member given the recruitment area.
const _HR_ADMIN_READ = new Set(['hrListCirculars', 'hrGetCircular', 'hrListApplications', 'hrTemplate', 'hrFileUrls']);
const _HR_ADMIN_WRITE = new Set(['hrSaveCircular', 'hrSetCircularStatus', 'hrDeleteCircular', 'hrSetApplication', 'hrSetPayment']);
const _HR_ONLY = new Set(['getHrCommittee', 'saveHrCommitteeMember', 'removeHrCommitteeMember', 'pullHrCommitteeMembers']);
const _hrNone = () => Object.fromEntries(Object.keys(_HR_AREAS).map(k => [k, 'none']));
function _cleanHrAreas(a) {
  const out = _hrNone();
  for (const k of Object.keys(out)) if (a && (a[k] === 'view' || a[k] === 'edit')) out[k] = a[k];
  return out;
}
async function _hrMembers() {
  const rows = await supabaseRequest('system_settings?key=eq.hr_committee&select=value');
  const v = Array.isArray(rows) && rows[0] && rows[0].value;
  return Array.isArray(v && v.members) ? v.members.filter(m => m && m.user_id) : [];
}
async function _hrAreasOf(userId) {
  const m = (await _hrMembers()).find(x => String(x.user_id) === String(userId));
  return m ? _cleanHrAreas(m.areas) : _hrNone();
}
// May this signed-in person do this much in this HR area? (View = read, Edit = read and change.) Looked up once per request.
async function _hrGrant(session, area, need = 'edit') {
  if (!session._hr) session._hr = await _hrAreasOf(session.id);
  const lv = session._hr[area];
  return need === 'view' ? lv === 'view' || lv === 'edit' : lv === 'edit';
}
const _hrSees = (session, area) => !!session._hr && (session._hr[area] === 'view' || session._hr[area] === 'edit');
// The committee page itself unlocks the Users & access screen for its members (the same additive View grant Admission uses).
async function _grantSystemView(userId) {
  const rows = await supabaseRequest('system_settings?key=eq.user_module_permissions&select=value');
  const perms = (Array.isArray(rows) && rows[0] && rows[0].value) || {};
  perms[userId] = perms[userId] || {};
  perms[userId].system = Object.assign({ view: true, edit: false, delete: false }, perms[userId].system, { view: true });
  await supabaseRequest('system_settings?on_conflict=key', 'post', [{ key: 'user_module_permissions', value: perms }]);
}
let _rpCache = null;
async function _rolePerms() {
  if (_rpCache && Date.now() - _rpCache.at < 20e3) return _rpCache.v;
  const rows = await supabaseRequest('system_settings?key=eq.role_permissions&select=value');
  const v = (Array.isArray(rows) && rows[0] && rows[0].value && typeof rows[0].value === 'object') ? rows[0].value : {};
  _rpCache = { at: Date.now(), v };
  return v;
}
// The highest level the table gives these roles on a module, or null when it says nothing about any of them.
async function _roleLevel(roles, moduleKey) {
  const rp = await _rolePerms();
  let best = null;
  for (const r of roles || []) {
    const l = rp[r] && rp[r][moduleKey];
    if (typeof l === 'string' && l in _RANK && (best === null || _RANK[l] > _RANK[best])) best = l;
  }
  return best;
}
async function _roleAllows(roles, moduleKey, atLeast) {
  const l = await _roleLevel(roles, moduleKey);
  return l !== null && _RANK[l] >= _RANK[atLeast];
}
async function _roleSettings() {
  const rows = await supabaseRequest('system_settings?key=in.(role_permissions,custom_roles)&select=key,value');
  const m = {};
  if (Array.isArray(rows)) rows.forEach(r => { m[r.key] = r.value; });
  return { perms: (m.role_permissions && typeof m.role_permissions === 'object' && !Array.isArray(m.role_permissions)) ? m.role_permissions : {}, custom: Array.isArray(m.custom_roles) ? m.custom_roles : [] };
}
async function _saveSetting(key, value) {
  _rpCache = null;
  return supabaseRequest('system_settings?on_conflict=key', 'post', [{ key, value }]);
}
function _cleanLevels(levels) {
  const out = {};
  for (const [k, v] of Object.entries(levels && typeof levels === 'object' ? levels : {})) {
    if (/^[a-z0-9_]{2,40}$/.test(k) && typeof v === 'string' && v in _RANK) out[k] = v;
  }
  return out;
}

async function _isIdCardAdmin(callerId) {
  if (!callerId) return false;
  const users = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerId)}&select=role`);
  const role = Array.isArray(users) && users[0] ? users[0].role : '';
  const roles = String(role || '').split(',').map(r => r.trim());
  if (roles.includes('Admin')) return true;
  if (await _roleAllows(roles, 'id_card_process', 'view')) return true;
  const rows = await supabaseRequest(`system_settings?key=eq.user_module_permissions&select=value`);
  const perms = (Array.isArray(rows) && rows[0] && rows[0].value) || {};
  const grant = perms[callerId] && perms[callerId].id_card_process;
  return !!(grant && grant.view);
}

// Shared read-merge-write for granting 'id_card_process' view access to one
// or more user_ids in a single round trip (used by both the one-at-a-time
// picker and the bulk "pull from committee" action below) — additive, never
// downgrades an existing Edit/Delete grant a future screen might add.
// The Exam Committee: Cord / VP / Admin, or anyone given the 'exam_committee' module by an Admin or Cord (same per-person
// grant as the ID Card process, kept in system_settings 'user_module_permissions'). Checked fresh on every action.
async function _isExamCommittee(callerId) {
  if (!callerId) return false;
  if (await _isCordVpOrAdmin(callerId)) return true;
  if (await _roleAllows(await rolesOf(String(callerId)), 'exam_committee', 'view')) return true;
  const rows = await supabaseRequest(`system_settings?key=eq.user_module_permissions&select=value`);
  const perms = (Array.isArray(rows) && rows[0] && rows[0].value) || {};
  const grant = perms[callerId] && perms[callerId].exam_committee;
  return !!(grant && grant.view);
}
// The committee's Seat Plan lives in the student-admin route, which has its own per-person tab grants.
async function _syncExamSeatplanGrants(userIds, add) {
  const rows = await supabaseRequest('system_settings?key=eq.admin_tab_user_grants&select=value');
  const grants = (Array.isArray(rows) && rows[0] && rows[0].value) || {};
  const set = new Set((Array.isArray(grants.exam_seatplan) ? grants.exam_seatplan : []).map(String));
  userIds.forEach(u => (add ? set.add(String(u)) : set.delete(String(u))));
  grants.exam_seatplan = [...set];
  return supabaseRequest('system_settings?on_conflict=key', 'post', [{ key: 'admin_tab_user_grants', value: grants }]);
}
async function _grantExamCommitteeMany(userIds) {
  await _syncExamSeatplanGrants(userIds, true);
  if (!Array.isArray(userIds) || !userIds.length) return;
  const rows = await supabaseRequest(`system_settings?key=eq.user_module_permissions&select=value`);
  const perms = (Array.isArray(rows) && rows[0] && rows[0].value) || {};
  userIds.forEach(uid => {
    perms[uid] = perms[uid] || {};
    perms[uid].exam_committee = Object.assign({ view: true, edit: false, delete: false }, perms[uid].exam_committee, { view: true });
  });
  return supabaseRequest('system_settings?on_conflict=key', 'post', [{ key: 'user_module_permissions', value: perms }]);
}
async function _grantIdCardAccessMany(userIds) {
  if (!Array.isArray(userIds) || !userIds.length) return;
  const rows = await supabaseRequest(`system_settings?key=eq.user_module_permissions&select=value`);
  const perms = (Array.isArray(rows) && rows[0] && rows[0].value) || {};
  userIds.forEach(uid => {
    perms[uid] = perms[uid] || {};
    perms[uid].id_card_process = Object.assign({ view: true, edit: false, delete: false }, perms[uid].id_card_process, { view: true });
  });
  return supabaseRequest('system_settings?on_conflict=key', 'post', [{ key: 'user_module_permissions', value: perms }]);
}

// Part 19 (Clubs) — is this user an assigned club teacher for this exact club?
// branchId omitted: "is this user a teacher of this club at all" (any
// branch, or whole-club). branchId given: also matches a whole-club
// (branch_id null) assignment, since that covers every branch.
async function _isClubTeacherOf(userId, clubId, branchId) {
  if (!userId || !clubId) return false;
  const rows = await supabaseRequest(`club_teachers?club_id=eq.${encodeURIComponent(clubId)}&user_id=eq.${encodeURIComponent(userId)}&select=branch_id`);
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return false;
  if (branchId === undefined) return true;
  return list.some(r => r.branch_id == null || String(r.branch_id) === String(branchId));
}

// Part 19 (Clubs) — who may lock/unlock student self-assignment. Narrower
// than the general PRIVILEGED_ROLES set (no HR/Principal) -- matches
// exactly what was asked for this specific control.
async function _isClubLockAdmin(callerId) {
  if (!callerId) return false;
  const users = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerId)}&select=role`);
  const role = Array.isArray(users) && users[0] ? users[0].role : '';
  const roles = String(role || '').split(',').map(r => r.trim());
  return roles.some(r => ['Admin', 'VP', 'Cord'].includes(r));
}

// Admin/VP/Cord, or a Principal with no working role (read-only, lib/overseer.mjs): sees every club.
async function _canSeeAllClubs(callerId) {
  return (await _isClubLockAdmin(callerId)) || (await _isOverseerCaller(callerId));
}

// "My Class" for the Principal, VP, Cord and Admin: they have no class of their own, so they pick one. `pick` is
// { className, section } sent by the class picker; anybody else asking for a pick is ignored and gets their own class.
async function _classesFor(userId, pick) {
  const all = await _getClassTeacherAssignments();
  if (pick && pick.className) {
    const users = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(userId)}&select=role`);
    const roles = String((Array.isArray(users) && users[0] && users[0].role) || '').split(',').map(r => r.trim());
    if (roles.some(r => ['Principal', 'VP', 'Cord', 'Admin'].includes(r))) {
      return all.filter(a => a.className === pick.className && String(a.section || '') === String(pick.section || ''));
    }
  }
  return all.filter(a => a.resolvedUserId === userId);
}

// Part 19 (Club Notices) — is this user the verified class teacher of ANY
// class (not a specific one)? Reuses the same resolver getMyClassRoster
// already relies on for its own, narrower per-class check.
async function _isAnyClassTeacher(userId) {
  if (!userId) return false;
  const assignments = await _getClassTeacherAssignments();
  return assignments.some(a => a.resolvedUserId === userId);
}

// Who may post/view a given club's notice feed: that club's own Club
// Teacher, ANY class teacher, or Admin/VP/Cord -- confirmed via
// AskUserQuestion (broader than the roster-view gate on purpose).
// Which of a club's notices this person may read, write and remove: 'all' of them (Admin, VP, Cord,
// a whole-club teacher), a Set of branch ids (a teacher of those branches), or null (none).
async function _clubNoticeScope(userId, clubId) {
  if (!userId || !clubId) return null;
  if (await _canSeeAllClubs(userId)) return 'all';
  const rows = await supabaseRequest(`club_teachers?club_id=eq.${encodeURIComponent(clubId)}&user_id=eq.${encodeURIComponent(userId)}&select=branch_id`);
  if (!Array.isArray(rows) || !rows.length) return null;
  if (rows.some(r => r.branch_id == null)) return 'all';
  return new Set(rows.map(r => String(r.branch_id)));
}

// ── DIARY COMMITTEE helpers ──────────────────────────────────────────────
// 'chairman' | 'member' | null -- never trusts anything client-held, same
// fresh-per-request discipline as every other permission check in this file.
async function _diaryCommitteeRole(userId, committeeId) {
  if (!userId || !committeeId) return null;
  const rows = await supabaseRequest(`diary_committee_members?committee_id=eq.${encodeURIComponent(committeeId)}&user_id=eq.${encodeURIComponent(userId)}&select=is_chairman`);
  const row = Array.isArray(rows) && rows[0];
  return row ? (row.is_chairman ? 'chairman' : 'member') : null;
}

// Committee "sorters": plain members the chairman/Admin lets triage incoming
// cases (pick subtype + handler). Stored in public (the committee tables are
// owned by supabase_admin). Fails closed: any error means "not a sorter".
async function _pubReq(path, method = 'GET', body = null, prefer = 'return=representation,resolution=merge-duplicates') {
  try {
    const res = await fetch(_restUrl(path), {
      method,
      headers: {
        apikey: process.env.SUPABASE_SERVICE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: method === 'GET' ? undefined : prefer,
        'Accept-Profile': 'public',
        'Content-Profile': 'public',
      },
      ...(body !== null ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    if (res.status >= 300) return { error: 'Supabase Error', details: text };
    return text ? JSON.parse(text) : null;
  } catch (err) { return { error: 'Network Error', details: String(err) }; }
}
async function _diaryIsSorter(userId, committeeId) {
  if (!userId || !committeeId) return false;
  const rows = await _pubReq(`diary_committee_sorters?committee_id=eq.${encodeURIComponent(committeeId)}&user_id=eq.${encodeURIComponent(userId)}&select=user_id`);
  return Array.isArray(rows) && rows.length > 0;
}
// Who may sort (triage) this committee's incoming cases.
async function _diaryCanSort(userId, committeeId) {
  const role = await _diaryCommitteeRole(userId, committeeId);
  if (role === 'chairman') return true;
  if (await _isCordOrAdmin(userId)) return true;
  return role === 'member' && await _diaryIsSorter(userId, committeeId);
}
// ── Administration <-> Diary committee link ────────────────────────────────
// Committees are created/managed in Administration (committee_groups, members
// in members_list: [{name, role:'chairman'|'member', user_id}]). The Diary
// keeps a mirror (diary_committees + diary_committee_members) so cases,
// subtypes, rules and sorters have real foreign keys. This keeps the mirror
// equal to Administration; Diary-side member edits are written back to it.
async function _diarySyncCommittees() {
  try {
    const [groups, links] = await Promise.all([
      supabaseRequest('committee_groups?select=id,committee_name,members_list,status&order=id.asc'),
      _pubReq('diary_committee_links?select=group_id,diary_committee_id'),
    ]);
    if (!Array.isArray(groups) || !Array.isArray(links)) return;
    const linkOf = {};
    links.forEach(l => { linkOf[l.group_id] = Number(l.diary_committee_id); });
    for (const g of groups) {
      if (linkOf[g.id] || String(g.status || 'active') === 'closed') continue;
      const created = await supabaseRequest('diary_committees', 'post', { name: g.committee_name });
      const row = Array.isArray(created) && created[0];
      if (!row) continue;
      const linked = await _pubReq('diary_committee_links', 'POST', { group_id: g.id, diary_committee_id: row.id }, 'return=representation');
      if (linked && linked.error) { await supabaseRequest(`diary_committees?id=eq.${encodeURIComponent(row.id)}`, 'delete'); continue; } // lost a race: someone else linked it
      linkOf[g.id] = Number(row.id);
    }
    const linkedGroups = groups.filter(g => linkOf[g.id]);
    if (!linkedGroups.length) return;
    const dids = linkedGroups.map(g => linkOf[g.id]);
    const [dcs, dms] = await Promise.all([
      supabaseRequest(`diary_committees?id=in.(${dids.join(',')})&select=id,name`),
      supabaseRequest(`diary_committee_members?committee_id=in.(${dids.join(',')})&select=id,committee_id,user_id,is_chairman`),
    ]);
    if (!Array.isArray(dcs) || !Array.isArray(dms)) return;
    for (const g of linkedGroups) {
      const did = linkOf[g.id];
      const dc = dcs.find(x => Number(x.id) === did);
      if (dc && dc.name !== g.committee_name) await supabaseRequest(`diary_committees?id=eq.${encodeURIComponent(did)}`, 'patch', { name: g.committee_name });
      const want = {};
      (Array.isArray(g.members_list) ? g.members_list : []).forEach(m => { if (m && m.user_id) want[String(m.user_id)] = (want[String(m.user_id)] || false) || m.role === 'chairman'; });
      const have = dms.filter(m => Number(m.committee_id) === did);
      const haveBy = {}; have.forEach(m => { haveBy[m.user_id] = m; });
      for (const uid of Object.keys(want)) {
        const cur = haveBy[uid];
        if (!cur) await supabaseRequest('diary_committee_members', 'post', { committee_id: did, user_id: uid, is_chairman: want[uid] });
        else if (!!cur.is_chairman !== want[uid]) await supabaseRequest(`diary_committee_members?id=eq.${encodeURIComponent(cur.id)}`, 'patch', { is_chairman: want[uid] });
      }
      if (Object.keys(want).length) {
        for (const m of have) {
          if (want[m.user_id] === undefined) {
            await supabaseRequest(`diary_committee_members?id=eq.${encodeURIComponent(m.id)}`, 'delete');
            await _pubReq(`diary_committee_sorters?committee_id=eq.${encodeURIComponent(did)}&user_id=eq.${encodeURIComponent(m.user_id)}`, 'DELETE');
          }
        }
      }
    }
  } catch (err) { console.error('[diary sync]', err); }
}
async function _diaryGroupIdFor(diaryCommitteeId) {
  const rows = await _pubReq(`diary_committee_links?diary_committee_id=eq.${encodeURIComponent(diaryCommitteeId)}&select=group_id`);
  return Array.isArray(rows) && rows[0] ? rows[0].group_id : null;
}
// Mirror a Diary-side member change back into Administration's members_list.
async function _diaryGroupWriteback(diaryCommitteeId, userId, change) { // change: 'chairman' | 'member' | 'remove'
  const gid = await _diaryGroupIdFor(diaryCommitteeId);
  if (!gid) return;
  const rows = await supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(gid)}&select=members_list`);
  const group = Array.isArray(rows) && rows[0];
  if (!group) return;
  let list = Array.isArray(group.members_list) ? group.members_list.slice() : [];
  if (change === 'remove') list = list.filter(m => String(m.user_id) !== String(userId));
  else {
    const hit = list.find(m => String(m.user_id) === String(userId));
    if (hit) hit.role = change;
    else {
      const prof = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(userId)}&select=full_name,designation`);
      const p0 = Array.isArray(prof) && prof[0];
      list.push({ name: p0 ? (p0.designation ? `${p0.full_name} — ${p0.designation}` : p0.full_name) : userId, role: change, user_id: userId });
    }
  }
  await supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(gid)}`, 'patch', { members_list: list });
}

// Suggested subtype + handler for each case, from the committee's assignment
// rules (most specific rule first: named students, then class+section, then
// whole class). Returns { [entryId]: [{subtype_id, subtype_label, member_user_id, member_name}] }.
async function _diarySuggestFor(committeeId, entries) {
  const out = {};
  const list = (entries || []).filter(e => e && e.id);
  list.forEach(e => { out[e.id] = []; });
  if (!list.length) return out;
  const rules = await supabaseRequest(`diary_committee_assignment_rules?committee_id=eq.${encodeURIComponent(committeeId)}&select=subtype_id,member_user_id,scope`);
  const ruleList = Array.isArray(rules) ? rules : [];
  if (!ruleList.length) return out;
  const studentOf = e => (e.audience && e.audience.student_ids && e.audience.student_ids[0]) || null;
  const ids = [...new Set(list.map(studentOf).filter(Boolean).map(String))];
  if (!ids.length) return out;
  const studentRows = await _sbStudent(`students_data?student_id=in.(${ids.map(encodeURIComponent).join(',')})&select=student_id,class,section,session`);
  const byId = {};
  (Array.isArray(studentRows) ? studentRows : []).forEach(st => { byId[String(st.student_id)] = st; });
  const subIds = [...new Set(ruleList.map(r => r.subtype_id).filter(Boolean))];
  const memIds = [...new Set(ruleList.map(r => r.member_user_id).filter(Boolean))];
  const [subs, profiles] = await Promise.all([
    subIds.length ? supabaseRequest(`diary_committee_subtypes?id=in.(${subIds.join(',')})&select=id,label`) : [],
    memIds.length ? supabaseRequest(`users_profile?teacher_id=in.(${memIds.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`) : [],
  ]);
  const labelById = {}; (Array.isArray(subs) ? subs : []).forEach(x => { labelById[x.id] = x.label; });
  const nameById = {}; (Array.isArray(profiles) ? profiles : []).forEach(x => { nameById[x.teacher_id] = x.full_name; });
  const rank = r => { const m = (r.scope && r.scope.mode) || 'class'; return m === 'students' ? 0 : (m === 'class_section' ? 1 : 2); };
  list.forEach(e => {
    const st = byId[String(studentOf(e))];
    if (!st) return;
    out[e.id] = ruleList.filter(r => _diaryScopeMatchesStudent(st, r.scope)).sort((a, b) => rank(a) - rank(b))
      .map(r => ({ subtype_id: r.subtype_id, subtype_label: labelById[r.subtype_id] || '', member_user_id: r.member_user_id, member_name: nameById[r.member_user_id] || r.member_user_id }));
  });
  return out;
}

// Is this user the verified class teacher of ANY student this diary
// entry actually targets (via the diary_entry_students expansion index) —
// the broadened viewer bar for a case's referral trail, confirmed via
// explicit request that a student's class teacher should see "all
// activity ... with conversations" for anything filed about their student.
async function _isDiaryEntryClassTeacherOf(userId, diaryEntryId) {
  if (!userId || !diaryEntryId) return false;
  const links = await supabaseRequest(`diary_entry_students?diary_entry_id=eq.${encodeURIComponent(diaryEntryId)}&select=student_id`);
  const studentIds = (Array.isArray(links) ? links : []).map(l => l.student_id);
  if (!studentIds.length) return false;
  const students = await _sbStudent(`students_data?student_id=in.(${studentIds.map(encodeURIComponent).join(',')})&select=class,section`);
  const rows = Array.isArray(students) ? students : [];
  if (!rows.length) return false;
  const assignments = await _getClassTeacherAssignments();
  return rows.some(s => assignments.some(a => a.resolvedUserId === userId
    && (CLASS_TEACHER_NAME_TO_STUDENT_CLASS[a.className] || a.className) === s.class
    && (CLASS_TEACHER_SECTION_ALIASES[a.section] || a.section) === s.section));
}
// Matches the SAME {mode, session, class, section, student_ids} shape
// createDiaryEntry's own audience resolution uses, so an assignment rule's
// `scope` and a diary entry's `audience` are always interpreted identically.
function _diaryScopeMatchesStudent(student, scope) {
  if (!scope) return false;
  const mode = scope.mode || 'class';
  if (mode === 'students') return (scope.student_ids || []).map(String).includes(String(student.student_id));
  if (!scope.class || student.class !== scope.class) return false;
  if (mode === 'class_section' && scope.section && student.section !== scope.section) return false;
  if (scope.session && String(student.session || '') !== String(scope.session)) return false;
  return true;
}

// ── FORUM helpers ────────────────────────────────────────────────────────
// Shared by the human-post RPCs below and by the system-post hooks inside
// saveLessonPlan/bulkImportLessonPlans further down this file.

// Every signed-in user is a forum recipient for a broadcast post — reuses
// the same app_users source the committee-closed notification fan-out uses
// (route.js ~1594) rather than introducing a separate "all staff" query.
async function _forumAllUserIds() {
  const users = await supabaseRequest('app_users?select=user_id');
  return (Array.isArray(users) ? users : []).map(u => u.user_id).filter(Boolean);
}

async function _forumNotify(recipientIds, notif) {
  const ids = [...new Set((recipientIds || []).filter(Boolean))];
  if (!ids.length) return;
  const rows = ids.map(uid => ({
    user_id: uid, type: notif.type, title: notif.title, message: notif.message,
    data: notif.data || {}, is_read: false, created_at: new Date().toISOString(),
  }));
  await supabaseRequest('notifications', 'post', rows);
}

// A new club notice tells that club's members, its club teachers (a branch notice stays with
// that branch) and every VP and Cord. Never allowed to fail the post itself.
async function _notifyClubNotice(callerId, notice) {
  try {
    const club = encodeURIComponent(notice.club_id);
    const branch = notice.branch_id == null ? null : encodeURIComponent(notice.branch_id);
    const [clubs, branches, teachers, leaders, members] = await Promise.all([
      supabaseRequest(`clubs?id=eq.${club}&select=name`),
      branch ? supabaseRequest(`club_branches?id=eq.${branch}&select=name`) : [],
      supabaseRequest(`club_teachers?club_id=eq.${club}&select=user_id,branch_id`),
      supabaseRequest('app_users?or=(role.ilike.*VP*,role.ilike.*Cord*)&select=user_id,role'),
      _sbStudent(`club_memberships?club_id=eq.${club}${branch ? `&branch_id=eq.${branch}` : ''}&select=student_id`),
    ]);
    const rows = v => (Array.isArray(v) ? v : []);
    const ids = [
      ...rows(members).map(m => 'student:' + m.student_id),
      ...rows(teachers).filter(t => !branch || t.branch_id == null || String(t.branch_id) === String(notice.branch_id)).map(t => String(t.user_id)),
      ...rows(leaders).filter(u => String(u.role || '').split(',').some(r => ['VP', 'Cord'].includes(r.trim()))).map(u => String(u.user_id)),
    ].filter(id => id !== String(callerId));
    const name = [rows(clubs)[0]?.name || 'Club', rows(branches)[0]?.name].filter(Boolean).join(' · ');
    await _forumNotify(ids, {
      type: 'club_notice', title: `${name}: new notice`, message: String(notice.message || '').slice(0, 180),
      data: { club_notice_id: String(notice.id) },
    });
  } catch (e) { console.error('[clubs] notify', e.message); }
}

// System posts (auto-generated when a lesson plan is created/imported/
// exported) are attributed to the real teacher who triggered them
// (is_system:true styles them distinctly client-side) but deliberately
// never call _forumNotify — the whole point is a quiet audit-trail post,
// not another notification for everyone to dismiss.
async function _createSystemForumPost(callerId, body, meta) {
  if (!callerId || !body) return;
  try {
    await supabaseRequest('forum_posts', 'post', {
      author_id: callerId, post_type: 'system', body,
      photo_urls: [], tagged_user_ids: [], is_system: true,
      is_pinned: false, section: 'system', data: meta || {},
      last_activity_at: new Date().toISOString(), created_at: new Date().toISOString(),
    });
  } catch (e) { /* best-effort — a failed system post must never fail the caller's real action */ }
}

// Pin permission is deliberately broader than _isCordOrAdmin (delete/edit
// gate elsewhere in Forum) — Admin/VP/Cord can highlight a post, but that
// doesn't imply they can delete someone else's content.
async function _isForumModerator(callerId) {
  if (!callerId) return false;
  const users = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerId)}&select=role`);
  const role = Array.isArray(users) && users[0] ? users[0].role : '';
  const roles = String(role || '').split(',').map(r => r.trim());
  return roles.some(r => ['Admin', 'VP', 'Cord'].includes(r));
}

// A section='student' post is visible to: Admin/VP/Cord (see everything),
// the post's own author, or a class teacher whose class_teacher_assignments
// row matches the post's targeted class (and section, when the audience is
// narrowed to one). class_teacher_assignments columns confirmed at the
// existing get_class_teacher_assignments handler: class, section,
// extra_criteria, user_id.
async function _forumFilterStudentVisible(callerId, posts) {
  const studentPosts = posts.filter(p => p.section === 'student');
  if (!studentPosts.length) return posts;
  if (await _isForumModerator(callerId)) return posts;
  const assignments = await supabaseRequest(`class_teacher_assignments?user_id=eq.${encodeURIComponent(callerId)}&select=class,section`);
  const myAssignments = Array.isArray(assignments) ? assignments : [];
  const ownsClass = (cls, sec) => myAssignments.some(a =>
    a.class === cls && (!sec || !a.section || a.section === sec));
  return posts.filter(p => {
    if (p.section !== 'student') return true;
    if (p.author_id === callerId) return true;
    const aud = p.audience || {};
    return !!aud.class && ownsClass(aud.class, aud.section);
  });
}

// The owner's name on each lesson plan in a list.
async function _addPlanOwnerNames(list) {
  const ids = [...new Set(list.map(r => r.created_by).filter(Boolean))];
  if (!ids.length) return;
  const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`);
  const nameById = {};
  if (Array.isArray(profiles)) profiles.forEach(p => { nameById[p.teacher_id] = p.full_name; });
  list.forEach(r => { r.uploaded_by_name = nameById[r.created_by] || (r.created_by === 'notebooklm_import' ? 'NotebookLM import' : r.created_by); });
}

function _forumLessonPlanSummary(row) {
  const cls = row.class_name || '?', subj = row.subject || '?';
  const chapter = row.chapter || (Array.isArray(row.lesson_refs) && row.lesson_refs[0] && row.lesson_refs[0].chapter) || '';
  return chapter ? `${cls} · ${subj} — ${chapter}` : `${cls} · ${subj}`;
}

// Stricter than _isCordOrAdmin above — API keys are more sensitive than the
// things Cord is normally trusted with, so this gates AI provider setup to
// the top Admin role only, matching the client's adminOnly = role==='Admin'
// gate on the Module Access / Profile Fields / Routine Settings panels.
async function _isAdmin(callerId) {
  if (!callerId) return false;
  const users = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerId)}&select=role`);
  const role = Array.isArray(users) && users[0] ? users[0].role : '';
  return String(role || '').split(',').map(r => r.trim()).includes('Admin');
}

// ── AI lesson-plan draft generation ─────────────────────────────────────────
// Pluggable across providers so adding a new one later is just: write one
// _callXxx function below, add its entry to AI_PROVIDERS/AI_PROVIDER_FN, add
// its API key — the Super Admin dropdown and the client's "Generate" button
// don't need to change. API keys are never returned to the client: they're
// stored in system_settings under a key ('ai_provider_keys') that only the
// handlers below ever read, separate from ai_model_settings (the active
// model + enabled list, which IS safe to return — no secret material in it).
// A provider's key can also come from an env var as a zero-UI-setup fallback
// (checked only if nothing's stored in the DB for that provider).
const AI_PROVIDERS = {
  'claude-haiku': { label: 'Claude Haiku', envKey: 'ANTHROPIC_API_KEY' },
  'gemini-flash': { label: 'Gemini Flash', envKey: 'GOOGLE_AI_API_KEY' },
  'gpt-4o-mini':  { label: 'GPT-4o Mini',  envKey: 'OPENAI_API_KEY' },
};

async function _getAiProviderKeys() {
  const rows = await supabaseRequest(`system_settings?key=eq.ai_provider_keys&select=value`);
  return (Array.isArray(rows) && rows[0] && rows[0].value) || {};
}

async function _getAiProviderKey(provider) {
  const stored = await _getAiProviderKeys();
  const meta = AI_PROVIDERS[provider];
  return (stored && stored[provider]) || (meta && process.env[meta.envKey]) || null;
}

function _lessonPlanDraftPrompt(ctx) {
  const c = ctx || {};
  const reference = [
    c.book_url ? `Official textbook: ${c.book_url}` : '',
    c.page_number ? `Page(s) covered by this lesson: ${c.page_number}` : '',
  ].filter(Boolean).join('\n');
  return `You are helping a Bangladeshi school teacher draft a lesson plan in the Bloom's Taxonomy + 5E Model format used by NCTB schools.
Class: ${c.class_name || ''}
Subject: ${c.subject || ''}
Chapter: ${c.chapter || ''}
Topic: ${c.topic || '(not given — infer a reasonable topic for this chapter)'}
${c.learning_outcomes ? `Existing learning outcomes to build on: ${c.learning_outcomes}` : ''}
${reference ? `\n${reference}\nUse the textbook and page(s) above as the precise source — align content, terminology, and (for Math/Physics/Chemistry) exact equations to what's actually on those pages rather than inventing generic content.` : ''}
${c.elaborate_summary ? `\nTeacher's Guide content for this lesson (pedagogical approach, activities, examples used — treat as ground truth, not a suggestion):\n${c.elaborate_summary}` : ''}
${c.textbook_context ? `\nStudent textbook page content for this lesson (the exact examples, numbers, exercises, and images printed on the referenced page(s) — treat as ground truth, not a suggestion):\n${c.textbook_context}` : ''}

If — and only if — you are confident you know a real, specific, well-established educational YouTube video genuinely relevant to this exact topic (e.g. from a well-known educational channel), include its full URL as "youtube_video_url". The teacher will see an embedded preview of whatever URL you give before deciding to attach it, so a wrong or fabricated link is not harmful — it will simply fail to preview and get ignored — but do not put effort into guessing when you have no real candidate in mind; use null in that case rather than inventing a plausible-looking URL.

Return ONLY valid JSON, no markdown fencing, no commentary, in exactly this shape:
{
  "topic": "string",
  "learning_outcomes": "string",
  "teaching_aids": "string",
  "method": "string",
  "youtube_video_url": "string or null",
  "phases": [
    {"phase": "Greetings", "teacher_activity": "string", "learner_activity": "string", "duration_minutes": number},
    {"phase": "Engagement", "teacher_activity": "string", "learner_activity": "string", "duration_minutes": number},
    {"phase": "Exploration", "teacher_activity": "string", "learner_activity": "string", "duration_minutes": number},
    {"phase": "Explanation and Elaboration", "teacher_activity": "string", "learner_activity": "string", "duration_minutes": number},
    {"phase": "Evaluation", "teacher_activity": "string", "learner_activity": "string", "duration_minutes": number},
    {"phase": "Summarization", "teacher_activity": "string", "learner_activity": "string", "duration_minutes": number},
    {"phase": "Assignment/Homework", "teacher_activity": "string", "learner_activity": "string", "duration_minutes": number},
    {"phase": "Closing", "teacher_activity": "string", "learner_activity": "string", "duration_minutes": number}
  ]
}`;
}

// ── Non-AI translation (free Google Translate web endpoint, no API key) ───
// Used by the Lesson Plan import's auto-translate flow — deliberately NOT
// routed through this app's Admin-configured AI providers above, since that
// requires an Admin to have set up a key and costs per call. This is plain
// machine translation (same engine translate.google.com's web UI itself
// calls), field-by-field, with a small concurrency cap so a chapter-sized
// batch (~8 lessons) doesn't hammer the endpoint or the request all at once.

async function _googleTranslateOne(text, targetLangCode) {
  const s = String(text || '').trim();
  if (!s) return '';
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLangCode)}&dt=t&q=${encodeURIComponent(s)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error('Translate request failed (' + res.status + ')');
  const data = await res.json();
  return Array.isArray(data) && Array.isArray(data[0]) ? data[0].map(seg => seg[0]).join('') : s;
}

// Runs `fn` over `items` with at most `limit` in flight at once — a minimal
// concurrency pool since no queue/throttle library is otherwise used in
// this codebase, just enough to avoid firing 100+ requests simultaneously.
async function _mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// Which text fields actually get translated on a lesson object — chapter/
// topic/teaching_aids/method/learning_outcomes plus every phase's
// teacher_activity/learner_activity. Deliberately excludes class_name and
// subject (this app's existing convention keeps those in English even on
// Bangla-medium rows — "Six" / "Science" — only the content changes
// language) and the phase "name" itself (Greetings/Engagement/etc. stay
// fixed English keys the rest of the app matches against by exact string).
function _translatableFieldPaths(item) {
  const paths = ['chapter', 'topic', 'teaching_aids', 'method', 'learning_outcomes'];
  const phases = Array.isArray(item.phases) ? item.phases : [];
  const phasePaths = [];
  phases.forEach((_, i) => { phasePaths.push(`phases.${i}.teacher_activity`, `phases.${i}.learner_activity`); });
  return [...paths, ...phasePaths];
}

function _getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}
function _setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
  o[keys[keys.length - 1]] = value;
}

// AI use records and per-person AI rules live in schema public (tables: migration_ai_use_control.sql).
async function _pub(path, method = 'GET', body) {
  const res = await fetch(_restUrl(path), {
    method, cache: 'no-store', signal: AbortSignal.timeout(8000),
    headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json', ...(method === 'GET' ? {} : { Prefer: 'return=minimal' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text.slice(0, 200));
  return text ? JSON.parse(text) : [];
}

async function _logAiGeneration(userId, model, ctx, success, errorMessage) {
  try {
    await _pub('ai_usage', 'POST', [{
      asker: 't:' + String(userId || ''), model: model || null, ok: !!success, error: errorMessage ? String(errorMessage).slice(0, 300) : null,
      class_name: ctx.class_name || null, subject: ctx.subject || null, chapter: ctx.chapter || null,
    }]);
  } catch (_) { /* logging failures must never block generation */ }
}

// An Admin can block the lesson-plan AI for one person or give them their own daily limit; everyone else gets the default.
async function _lessonAiAllowed(userId) {
  const asker = 't:' + String(userId);
  try {
    const [rule] = await _pub(`ai_user_rules?asker=eq.${encodeURIComponent(asker)}&select=lesson_blocked,lesson_per_day`);
    if (rule && rule.lesson_blocked) return 'AI lesson drafts are switched off for your account. Please ask an Admin.';
    const [def] = await _pub('ai_settings?key=eq.ai_use&select=value');
    const limit = rule && rule.lesson_per_day != null ? rule.lesson_per_day : Number(def && def.value && def.value.lesson_per_day);
    if (Number.isFinite(limit)) {
      const since = new Date(Date.now() - 24 * 3600e3).toISOString();
      const used = await _pub(`ai_usage?asker=eq.${encodeURIComponent(asker)}&ok=eq.true&at=gte.${encodeURIComponent(since)}&select=id&limit=${limit + 1}`);
      if (used.length >= limit) return `You have used your ${limit} AI lesson drafts for today. Please try again tomorrow, or ask an Admin to raise your limit.`;
    }
  } catch (_) { /* if the rules cannot be read, do not stop teachers working */ }
  return null;
}

function _parseAiJson(text) {
  const cleaned = String(text || '').replace(/```json\s*|```\s*/g, '').trim();
  return JSON.parse(cleaned);
}

async function _callClaudeHaiku(apiKey, prompt) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: 2000, messages: [{ role: 'user', content: prompt }] }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error((data && data.error && data.error.message) || 'Claude request failed');
  return data.content[0].text;
}

async function _callGeminiFlash(apiKey, prompt) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error((data && data.error && data.error.message) || 'Gemini request failed');
  return data.candidates[0].content.parts[0].text;
}

async function _callGpt4oMini(apiKey, prompt) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: prompt }] }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error((data && data.error && data.error.message) || 'OpenAI request failed');
  return data.choices[0].message.content;
}

const AI_PROVIDER_FN = {
  'claude-haiku': _callClaudeHaiku,
  'gemini-flash': _callGeminiFlash,
  'gpt-4o-mini': _callGpt4oMini,
};

// A routine shortname (e.g. "SR") only means something against the "Logged in
// info" sheet, which cross-references reliably to Supabase only by full_name
// (its own "Teacher's ID"/email columns don't match app_users/users_profile
// at all) — so notifying someone by shortname means: shortname -> full_name
// (sheet) -> full_name -> teacher_id (users_profile, which equals app_users
// .user_id by construction in saveAppUser/bulkCreateUsersFromProfiles).
// Normalizes a full name for cross-referencing the sheet against Supabase:
// lowercases, trims, collapses whitespace, and strips periods — the sheet
// writes "Md." while profiles store "Md" for the same person, and a bare
// period-strip can't create a false match the way fuzzy/substring matching
// could, so it's safe to apply unconditionally.
function _normalizeName(name) {
  return String(name || '').toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
}

async function _resolveUserIdsByShortnames(shortnames) {
  const [directory, profiles] = await Promise.all([
    handlers.getRoutineDirectory(['school']),
    supabaseRequest('users_profile?select=teacher_id,full_name'),
  ]);
  const profileByName = {};
  (Array.isArray(profiles) ? profiles : []).forEach(p => {
    const key = _normalizeName(p.full_name);
    if (key) profileByName[key] = p.teacher_id;
  });
  const out = {};
  shortnames.forEach(sn => {
    const entry = directory.find(d => d.shortname.toLowerCase() === String(sn || '').trim().toLowerCase());
    const fullNameKey = entry ? _normalizeName(entry.fullName) : '';
    out[sn] = fullNameKey ? (profileByName[fullNameKey] || null) : null;
  });
  return out;
}

// What decides if a class was held between two dates: holidays, make-up days, postponed periods and exam papers.
async function _rangeCalendar(section, from_date, to_date) {
  const [events, overrides, postponed, pol] = await Promise.all([
    supabaseRequest(`calendar_events?event_type=eq.holiday&or=(and(event_date.gte.${from_date},event_date.lte.${to_date}),and(end_date.gte.${from_date},event_date.lte.${to_date}))&select=title,event_date,end_date,event_type,is_observance,audience&limit=2000`),
    supabaseRequest(`working_day_overrides?${_rs.sectionFilter(section)}&work_date=gte.${from_date}&work_date=lte.${to_date}&select=section,work_date,follow_dow`),
    supabaseRequest(`postponed_periods?${_rs.sectionFilter(section)}&class_date=gte.${from_date}&class_date=lte.${to_date}&select=class_date,period_label,class_name&limit=5000`).catch(() => []),
    supabaseRequest('system_settings?key=eq.adjust_policy&select=value').catch(() => []),
  ]);
  let papers = [];
  try {
    if (_duty.normalizePolicy(Array.isArray(pol) && pol[0] ? pol[0].value : null).pause_on_exam) {
      const sets = await supabaseRequest(`exam_routine_sets?${_rs.sectionFilter(section)}&active=eq.true&select=id`);
      if (Array.isArray(sets) && sets.length) {
        const pp = await supabaseRequest(`exam_routine_papers?set_id=in.(${sets.map(x => x.id).join(',')})&exam_date=gte.${from_date}&exam_date=lte.${to_date}&select=class_name,periods,exam_date&limit=5000`);
        if (Array.isArray(pp)) papers = pp;
      }
    }
  } catch { /* no exam pause */ }
  const ev = Array.isArray(events) ? events : [], ov = Array.isArray(overrides) ? overrides : [];
  const post = Array.isArray(postponed) ? postponed : [];
  return { ev, ov, post, papers };
}

// Teachers of a section's published routine, from the database. Cached for a short time (cleared when a routine is published).
const _teachCache = {};
async function _routineTeachersFast(sectionKey) {
  if (!ROUTINE_SECTIONS.includes(sectionKey)) return [];
  const hit = _teachCache[sectionKey];
  if (hit && Date.now() - hit.t < 20000) return hit.v;
  const [slots, profs] = await Promise.all([
    supabaseRequest(`routine_slots?${_rs.sectionFilter(sectionKey)}&select=teacher_shortnames,teacher_ids&limit=10000`),
    supabaseRequest('users_profile?select=teacher_id,full_name,shortname,designation'),
  ]);
  const byId = {}, byShort = {};
  (Array.isArray(profs) ? profs : []).forEach(p => {
    byId[String(p.teacher_id)] = p;
    const k = String(p.shortname || '').trim().toUpperCase();
    if (k) byShort[k] = k in byShort ? null : p;
  });
  const seen = {};
  (Array.isArray(slots) ? slots : []).forEach(r => (r.teacher_shortnames || []).forEach((sn, i) => {
    const key = String(sn).trim(); if (!key) return;
    const e = seen[key.toUpperCase()] || (seen[key.toUpperCase()] = { shortname: key, id: '' });
    const id = (r.teacher_ids || [])[i]; if (id && !e.id) e.id = id;
  }));
  const out = [];
  Object.values(seen).forEach(e => {
    const p = (e.id && byId[e.id]) || byShort[e.shortname.toUpperCase()] || null;
    // vacant posts (NT-1 ... NT-8) stay in the list: the owner wants them shown and usable
    out.push({ shortname: e.shortname, fullName: (p && p.full_name) || e.shortname, designation: (p && p.designation) || '' });
  });
  _teachCache[sectionKey] = { t: Date.now(), v: out };
  return out;
}

// Same shortname -> full_name -> teacher_id chain as _resolveUserIdsByShortnames
// above, but genuinely section-aware (school/college/honours each have their
// own "Logged in info" directory) -- used by the Routine Printer's publish
// step, which (unlike class-teacher assignment) does need to resolve
// College/Honours shortnames against the right directory, not always 'school'.
async function _resolveShortnamesForSection(sectionKey, shortnames, fast) {
  // fast: the directory comes from the published routine in the database (cached), not the live staff sheet.
  const [directory, profiles, cur] = await Promise.all([
    fast ? _routineTeachersFast(sectionKey) : handlers.getRoutineDirectory([sectionKey]),
    supabaseRequest('users_profile?select=teacher_id,full_name,shortname'),
    supabaseRequest(`routine_slots?${_rs.sectionFilter(sectionKey)}&select=teacher_shortnames,teacher_ids&limit=10000`).catch(() => null),
  ]);
  const profileByName = {};
  (Array.isArray(profiles) ? profiles : []).forEach(p => {
    const key = _normalizeName(p.full_name);
    if (key) profileByName[key] = p.teacher_id;
  });
  // Fallbacks for a section with no staff sheet (college, honours): a shortname that belongs to exactly one profile,
  // then the person this shortname already is in that section's published routine (so an edit never loses a match).
  const profileByShort = {};
  (Array.isArray(profiles) ? profiles : []).forEach(p => {
    const k = String(p.shortname || '').trim().toUpperCase();
    if (!k) return;
    profileByShort[k] = k in profileByShort ? null : p.teacher_id;
  });
  const knownByShort = {};
  (Array.isArray(cur) ? cur : []).forEach(r => (r.teacher_shortnames || []).forEach((sn, i) => {
    const id = (r.teacher_ids || [])[i];
    if (id) knownByShort[String(sn).trim().toUpperCase()] = id;
  }));
  const out = {};
  shortnames.forEach(sn => {
    const entry = (directory || []).find(d => d.shortname.toLowerCase() === String(sn || '').trim().toLowerCase());
    const fullNameKey = entry ? _normalizeName(entry.fullName) : '';
    const key = String(sn || '').trim().toUpperCase();
    out[sn] = (fullNameKey && profileByName[fullNameKey]) || knownByShort[key] || profileByShort[key] || null;
  });
  return out;
}

// Checks an exam upload against the real school: teacher shortnames, classes of the routine and working days.
async function _examCheck(section, parsed) {
  try {
    const dir = await handlers.getRoutineDirectory([section]);
    const known = new Set((Array.isArray(dir) ? dir : []).map(d => String(d.shortname).trim().toLowerCase()));
    if (known.size) {
      const bad = [...new Set(parsed.duties.map(d => d.teacher_shortname).filter(n => !known.has(n.toLowerCase())))];
      if (bad.length) parsed.errors.push(`Unknown teacher${bad.length > 1 ? 's' : ''} in the invigilation sheet: ${bad.slice(0, 10).join(', ')}. Use the shortname of the routine.`);
    }
    const slots = await supabaseRequest(`routine_slots?${_rs.sectionFilter(section)}&select=class_name&limit=5000`);
    const classes = [...new Set((Array.isArray(slots) ? slots : []).map(x => x.class_name))];
    if (classes.length) {
      const bad = [...new Set(parsed.papers.map(x => x.class_name).filter(c => !classes.some(k => _exam.classCovers(c, k))))];
      if (bad.length) parsed.warnings.push(`No class in the routine matches: ${bad.slice(0, 10).join(', ')}. Students of that class will still see it, but no regular classes are paused.`);
    }
    const dates = [...new Set([...parsed.papers.map(x => x.exam_date), ...parsed.duties.map(x => x.exam_date)])].sort();
    if (dates.length && dates.length <= 120) {
      const ev = await supabaseRequest(`calendar_events?event_type=eq.holiday&event_date=lte.${dates[dates.length - 1]}&or=(end_date.gte.${dates[0]},end_date.is.null)&event_date=gte.${new Date(new Date(dates[0]).getTime() - 120 * 86400000).toISOString().slice(0, 10)}&select=title,event_date,end_date,event_type,is_observance,audience`);
      const ov = await supabaseRequest(`working_day_overrides?section=eq.${encodeURIComponent(section)}&select=section,work_date`);
      const off = dates.map(d => ({ d, r: _duty.dayOffReason(section, d, Array.isArray(ev) ? ev : [], Array.isArray(ov) ? ov : []) })).filter(x => x.r);
      if (off.length) parsed.warnings.push(`Not working days: ${off.slice(0, 6).map(x => `${x.d} (${x.r})`).join(', ')}.`);
    }
  } catch (e) { console.error('exam check failed', e && e.message); }
}

// Shared by getTodayRoutineBoard/getArchivedAdjustmentDay/getSubstituteOptions/
// submitClassAdjustment — resolves one day's board (today, when dateStr is
// null, meaning "the most recently set-up day for this section", or a
// specific past date) by joining the published weekly routine
// (routine_slots, for that date's weekday) with whatever substitutions
// exist for that one day (routine_adjustments) — no physical snapshot is
// ever kept, which is also what makes a past date "the archive" for free.
// Has each teacher who was given a class opened the notice? { 'AWAY|period': 'seen' | 'unseen' | 'none' }
async function _adjustSeen(board, isoDate) {
  const adjs = board.adjustments || [];
  if (!adjs.length) return {};
  const from = new Date(Date.parse(isoDate + 'T00:00:00Z') - 10 * 86400000).toISOString();
  const to = new Date(Date.parse(isoDate + 'T00:00:00Z') + 2 * 86400000).toISOString();
  const notes = await supabaseRequest(`notifications?type=eq.class_adjusted&created_at=gte.${from}&created_at=lte.${to}&select=user_id,is_read,data,created_at&order=created_at.desc&limit=3000`);
  const list = (Array.isArray(notes) ? notes : []).filter(n => n.data && n.data.covering);   // the covering teacher's notice, not the absent teacher's
  const low = v => String(v || '').trim().toLowerCase();
  const out = {}, loose = [];
  adjs.forEach(a => {
    const key = `${a.shortname}|${a.period}`;
    const hit = list.find(n => n.data.adj_date === isoDate && low(n.data.covering) === low(a.shortname) && n.data.period === a.period && (!n.data.substitute || low(n.data.substitute) === low(a.coveredBy)));
    if (hit) out[key] = hit.is_read ? 'seen' : 'unseen'; else loose.push(a);
  });
  if (loose.length) {   // notices sent before the date was stored: match by the person and the period
    const ids = await _resolveUserIdsByShortnames([...new Set(loose.map(a => a.coveredBy))]).catch(() => ({}));
    loose.forEach(a => {
      const uid = ids[a.coveredBy];
      const hit = uid && list.find(n => !n.data.adj_date && n.user_id === uid && low(n.data.covering) === low(a.shortname) && n.data.period === a.period && String(n.created_at).slice(0, 10) <= isoDate);
      out[`${a.shortname}|${a.period}`] = hit ? (hit.is_read ? 'seen' : 'unseen') : 'none';
    });
  }
  return out;
}
const _dayRoutine = new Map(); // section -> { t, job }: the routine shown on the Routine page and the open page
let _openAdjust = null; // the last answer for the open adjustments page
// The days a section has ready. The board opens on today; without it on the nearest coming day; without that on the last one.
// Today and all coming days can be changed at any time; a day that has passed can only be looked at.
async function _readyDays(sectionKey) {
  const r = await supabaseRequest(`routine_adjustment_days?section=eq.${encodeURIComponent(_rs.boardKey(sectionKey))}&select=*&order=adjustment_date.desc&limit=200`);
  return _duty.boardDays(Array.isArray(r) ? r : [], _todayBdIso());
}
// The classes that go to another teacher every week until stopped.
async function _permanentList(sectionKey) {
  const r = await supabaseRequest(`permanent_adjustments?section=eq.${encodeURIComponent(_rs.boardKey(sectionKey))}&stopped_at=is.null&select=*&order=day_of_week.asc,period_label.asc,class_name.asc&limit=1000`);
  return Array.isArray(r) ? r : [];
}
// Put the permanent adjustments of its weekday on a ready day as normal adjustments. Returns what could not be placed, in words.
async function _applyPermanent(sectionKey, isoDate, callerId, only) {
  const row = ((await _readyDays(sectionKey)).open.find(x => x.date === isoDate) || {}).row;
  const list = row ? (only || await _permanentList(sectionKey)).filter(p => WEEKDAYS[p.day_of_week] === row.weekday && String(p.started_on).slice(0, 10) <= isoDate) : [];
  if (!list.length) return [];
  const board = await _buildRoutineBoard(sectionKey, isoDate);
  if (board.error) return [board.error];
  const { place, skipped } = _duty.placePermanent(board, list);
  for (const x of place) {
    const res = await supabaseRequest('routine_adjustments', 'POST', { day_id: row.id, absent_teacher_shortname: x.from, period_label: x.period, original_class_name: x.cls, original_subject: x.subject, substitute_teacher_shortname: x.to, created_by: callerId, permanent_id: x.id });
    if (res && res.error) { skipped.push(`${x.period} ${x.cls}: not saved`); continue; }
    await _notifyAdjustment({ section: sectionKey, originalShortname: x.from, substituteShortname: x.to, periodLabel: x.period, oldValue: `${x.cls};${x.subject}`, adjDate: isoDate, permanent: true });
  }
  return skipped;
}
async function _openBoard(sectionKey, isoDate) {
  const d = await _readyDays(sectionKey);
  if (d.first && (isoDate ? !d.open.some(x => x.date === isoDate) : !d.open.length)) return { error: 'This day has passed or is not ready. Press Add days.' };
  return _buildRoutineBoard(sectionKey, isoDate || null);
}
async function _buildRoutineBoard(sectionKey, dateStr) {
  sectionKey = _rs.boardKey(sectionKey);
  let dayRow;
  if (dateStr) {
    const rows = await supabaseRequest(`routine_adjustment_days?section=eq.${encodeURIComponent(sectionKey)}&adjustment_date=eq.${encodeURIComponent(dateStr)}&select=*`);
    dayRow = Array.isArray(rows) && rows[0];
    if (!dayRow) return { error: 'Could not find that date in the archive.' };
  } else {
    dayRow = (await _readyDays(sectionKey)).first;
    if (!dayRow) return { error: 'This section has not been set up yet. Use "Setup New Day".' };
  }

  const dayIdx = WEEKDAYS.indexOf(dayRow.weekday);
  const [slotsRes, adjRes, absRes] = await Promise.all([
    supabaseRequest(`routine_slots?${_rs.sectionFilter(sectionKey)}&day_of_week=eq.${encodeURIComponent(dayIdx)}&select=*`),
    supabaseRequest(`routine_adjustments?day_id=eq.${encodeURIComponent(dayRow.id)}&select=*`),
    supabaseRequest(`routine_absences?day_id=eq.${encodeURIComponent(dayRow.id)}&select=*&order=id.asc`),
  ]);
  let slots = Array.isArray(slotsRes) ? slotsRes : [];
  // College and Honours have their own calendars: the one that is off that day has no classes on the shared board.
  if (_rs.slotSections(sectionKey).length > 1) {
    const d = dayRow.adjustment_date;
    const [events, overrides] = await Promise.all([
      supabaseRequest(`calendar_events?event_type=eq.holiday&or=(and(event_date.gte.${d},event_date.lte.${d}),and(end_date.gte.${d},event_date.lte.${d}))&select=title,event_date,end_date,event_type,is_observance,audience`),
      supabaseRequest(`working_day_overrides?${_rs.sectionFilter(sectionKey)}&work_date=eq.${d}&select=section,work_date`),
    ]);
    if (!(Array.isArray(overrides) && overrides.length)) slots = slots.filter(x => !_duty.dayOffReason(x.section, d, Array.isArray(events) ? events : [], []));
  }
  const classSection = {};
  slots.forEach(x => { classSection[x.class_name] = x.section; });
  const adjustments = Array.isArray(adjRes) ? adjRes : [];
  const absences = (Array.isArray(absRes) ? absRes : []).map(a => ({
    id: a.id, shortname: a.teacher_shortname, cause: a.cause, description: a.description || '', duty_type: a.duty_type || '', duty_place: a.duty_place || '', periods: a.periods || [],
    time_from: a.time_from || '', time_to: a.time_to || '', source: a.source || 'manual',
  }));
  const absById = {};
  absences.forEach(a => { absById[a.id] = a; });

  // Flatten routine_slots' co-teacher arrays into one row per shortname,
  // same shape the old Sheet's Name+period columns had ("Class;Subject").
  // Rotating subjects (Library/PS, P.Edu./CE ...): days 1-15 the first subject runs and the second one's teacher is free,
  // from the 16th the other way round; a day or range set in the routine settings wins. A free cell is marked "(free)".
  let rot = _distCore.makeRotation(null);
  const byTeacher = {};
  // Periods Cord has postponed for this section and date: the class is not held (nobody earns class XP for it).
  let postponed = [];
  // Classes sitting an exam on this date have no regular classes (when the Admin's policy says so).
  let examPapers = [];
  // The three lookups do not depend on each other, so they run together (the board used to wait for them one by one).
  await Promise.all([
    (async () => {
      try {
        const set = await supabaseRequest(`system_settings?key=eq.${_distCore.ROTATION_KEY}&select=value`);
        if (Array.isArray(set) && set[0] && set[0].value && Array.isArray(set[0].value.pairs)) rot = _distCore.makeRotation(set[0].value);
      } catch { /* the built-in pairs apply */ }
    })(),
    (async () => {
      try {
        const pp = await supabaseRequest(`postponed_periods?${_rs.sectionFilter(sectionKey)}&class_date=eq.${encodeURIComponent(dayRow.adjustment_date)}&select=period_label,class_name`);
        if (Array.isArray(pp)) postponed = pp;
      } catch { /* none */ }
    })(),
    (async () => {
      try {
        const pol = await supabaseRequest('system_settings?key=eq.adjust_policy&select=value');
        if (_duty.normalizePolicy(Array.isArray(pol) && pol[0] ? pol[0].value : null).pause_on_exam) {
          const sets = await supabaseRequest(`exam_routine_sets?${_rs.sectionFilter(sectionKey)}&active=eq.true&select=id`);
          if (Array.isArray(sets) && sets.length) {
            const pp = await supabaseRequest(`exam_routine_papers?set_id=in.(${sets.map(x => x.id).join(',')})&exam_date=eq.${encodeURIComponent(dayRow.adjustment_date)}&select=class_name,periods`);
            if (Array.isArray(pp)) examPapers = pp;
          }
        }
      } catch { /* no exam pause */ }
    })(),
  ]);
  const isExam = (cls, per) => examPapers.some(x => _exam.classCovers(x.class_name, cls) && (!(x.periods || []).length || x.periods.includes(per)));
  const isPostponed = (cls, per) => postponed.some(x => x.period_label === per && (!x.class_name || x.class_name === cls));
  slots.forEach(slot => {
    const shortnames = slot.teacher_shortnames || [];
    const subjParts = String(slot.subject || '').split('/').map(s => s.trim());
    const oneToOne = subjParts.length === shortnames.length;
    const rotates = _distCore.rotationPair(subjParts, rot) ? _distCore.activePart(subjParts, dayRow.adjustment_date, rot) : null;
    shortnames.forEach((sn, i) => {
      byTeacher[sn] = byTeacher[sn] || {};
      let subj = oneToOne ? subjParts[i] : (slot.subject || '');
      if (rotates) {
        const mine = oneToOne ? subjParts[i] : '';
        if (!subjParts.some(p => _distCore.normKey(p) === _distCore.normKey(rotates))) subj = rotates;                       // another subject set for the day
        else if (oneToOne && _distCore.normKey(mine) !== _distCore.normKey(rotates)) subj = `${mine} (free)`;                // my subject is off today
        else subj = rotates;
      }
      byTeacher[sn][slot.period_label] = { class: slot.class_name, subject: subj, special: /\(free\)\s*$/i.test(subj) ? '' : (isPostponed(slot.class_name, slot.period_label) ? 'Postponed' : (isExam(slot.class_name, slot.period_label) ? 'Exam' : '')) };
    });
  });

  const adjByAbsent = {};     // "shortname|period" -> adjustment row
  const adjBySubPeriod = {};  // substitute shortname -> { period: adjustment row }
  adjustments.forEach(a => {
    adjByAbsent[a.absent_teacher_shortname.toLowerCase() + '|' + a.period_label] = a;
    adjBySubPeriod[a.substitute_teacher_shortname] = adjBySubPeriod[a.substitute_teacher_shortname] || {};
    adjBySubPeriod[a.substitute_teacher_shortname][a.period_label] = a;
  });

  const allShortnames = new Set([...Object.keys(byTeacher), ...Object.keys(adjBySubPeriod)]);
  const rows = [];
  allShortnames.forEach(sn => {
    const periods = {};
    let adjustedCount = 0, gottenCount = 0;
    PERIOD_LABELS.forEach(p => {
      const absentAdj = adjByAbsent[sn.toLowerCase() + '|' + p];
      if (absentAdj) { periods[p] = absentAdj.substitute_teacher_shortname; adjustedCount++; return; }
      const subAdj = (adjBySubPeriod[sn] || {})[p];
      const normal = (byTeacher[sn] || {})[p];
      if (subAdj && !normal) {
        periods[p] = `${subAdj.original_class_name};${subAdj.original_subject} (${subAdj.absent_teacher_shortname})`;
        gottenCount++;
        return;
      }
      periods[p] = normal ? (normal.special ? normal.special : `${normal.class};${normal.subject}`) : '';
    });
    rows.push({ shortname: sn, periods, adjustedCount, gottenCount });
  });

  // The lesson planned for each adjusted class (Lesson Distribution), so the covering teacher knows what to teach.
  let lessonOf = () => null;
  try {
    if (adjustments.length) {
      const date = dayRow.adjustment_date;
      const [items, marks] = await Promise.all([
        supabaseRequest(`lesson_schedule_items?class_date=eq.${encodeURIComponent(date)}&kind=eq.lesson&select=schedule_id,track_id,period_label,slot_no,topic,chapter,schedule:lesson_schedules(class_name,subject_part)&limit=3000`),
        supabaseRequest(`lesson_taught_marks?class_date=eq.${encodeURIComponent(date)}&status=eq.confirmed&select=schedule_id,period_label&limit=500`),
      ]);
      const key = v => String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9ঀ-৿]+/g, '');
      const list = Array.isArray(items) ? items : [], done = new Set((Array.isArray(marks) ? marks : []).map(m => `${m.schedule_id}|${m.period_label}`));
      lessonOf = a => {
        const parts = String(a.original_subject || '').split('/').map(key).filter(Boolean);
        const hit = list.filter(i => i.schedule && i.period_label === a.period_label && i.schedule.class_name === String(a.original_class_name || '').trim() && parts.includes(key(i.schedule.subject_part))).sort((x, y) => x.slot_no - y.slot_no);
        if (!hit.length) return null;
        return { schedule_id: hit[0].schedule_id, track_id: hit[0].track_id, topic: hit.map(h => h.topic).filter(Boolean).join(' + '), chapter: hit[0].chapter || '', taught: done.has(`${hit[0].schedule_id}|${a.period_label}`) };
      };
    }
  } catch { /* the board still works without lessons */ }
  const adjustmentsList = adjustments.map(a => ({
    shortname: a.absent_teacher_shortname, period: a.period_label,
    originalClass: `${a.original_class_name};${a.original_subject}`,
    coveredBy: a.substitute_teacher_shortname,
    lesson: lessonOf(a),
    absenceId: a.absence_id || null, permanent: !!a.permanent_id,
    cause: a.absence_id && absById[a.absence_id] ? absById[a.absence_id].cause : null,
  }));

  return {
    dateLabel: dayRow.adjustment_date, isoDate: dayRow.adjustment_date, weekday: dayRow.weekday,
    periods: PERIOD_LABELS, rows, adjustments: adjustmentsList, absences, postponed, classSection,
  };
}

// Lower-case shortnames of the teachers who are away in a period of a date, whichever section's board the cause was set on.
async function _awayOn(isoDate, periodLabel) {
  const days = await supabaseRequest(`routine_adjustment_days?adjustment_date=eq.${encodeURIComponent(isoDate)}&select=id`);
  const ids = (Array.isArray(days) ? days : []).map(d => d.id);
  if (!ids.length) return new Set();
  const list = await supabaseRequest(`routine_absences?day_id=in.(${ids.join(',')})&select=teacher_shortname,cause,periods`);
  return new Set((Array.isArray(list) ? list : []).filter(a => _duty.awayPeriods(a).includes(periodLabel)).map(a => String(a.teacher_shortname).trim().toLowerCase()));
}

// On the shared College & Honours board: which side the class in this cell belongs to, and who the Honours teachers are.
async function _coverSide(sectionKey, board, cell) {
  if (_rs.slotSections(sectionKey).length < 2 || !String(cell || '').includes(';')) return null;
  const section = (board.classSection || {})[String(cell).split(';')[0].trim()];
  if (!section) return null;
  const [set, profs] = await Promise.all([
    supabaseRequest('system_settings?key=eq.honours_teachers&select=value'),
    supabaseRequest('users_profile?select=shortname,department&limit=2000'),
  ]);
  return { section, honours: _rs.honoursShortnames(Array.isArray(set) && set[0] ? set[0].value : null, Array.isArray(profs) ? profs : []) };
}

// Best-effort — an adjustment having gone through is the important part, so a
// notification lookup/insert failure is logged and swallowed, never thrown.
async function _adjustIds(sectionKey, names) {
  const list = [...new Set(names.filter(Boolean))];
  // A code can belong to two different people at school and at college, so the board's own section is asked first.
  const own = await _resolveShortnamesForSection(sectionKey, list, true).catch(() => ({}));
  const rest = sectionKey === 'school' ? list.filter(n => !(own || {})[n]) : [];
  return { ...(rest.length ? await _resolveUserIdsByShortnames(rest) : {}), ...Object.fromEntries(Object.entries(own || {}).filter(([, v]) => v)) };
}
const _adjDayText = iso => iso === _todayBdIso() ? 'today' : `on ${String(iso).split('-').reverse().join('-')}`;
async function _notifyAdjustment({ section, originalShortname, substituteShortname, periodLabel, oldValue, cause, adjDate, permanent }) {
  const why = permanent ? ' (permanent adjustment)' : cause && _duty.CAUSES[cause] ? ` (${_duty.CAUSES[cause].label.toLowerCase()})` : '';
  const cls = String(oldValue || 'scheduled class').replace(';', ', '), day = _adjDayText(adjDate);
  try {
    const ids = await _adjustIds(section, [originalShortname, substituteShortname]);
    const now = new Date().toISOString();
    const notifs = [];
    if (ids[originalShortname] && !permanent) {   // told once, when the permanent adjustment was made
      notifs.push({
        user_id: ids[originalShortname],
        type: 'class_adjusted',
        title: 'Your class was adjusted',
        message: `${substituteShortname} takes your ${periodLabel} period class (${cls}) ${day}${why}.`,
        data: { period: periodLabel, coveredBy: substituteShortname, originalClass: oldValue || '', adj_date: adjDate || null },
        is_read: false,
        created_at: now,
      });
    }
    if (ids[substituteShortname] && ids[substituteShortname] !== ids[originalShortname]) {
      notifs.push({
        user_id: ids[substituteShortname],
        type: 'class_adjusted',
        title: 'You have a new adjustment',
        message: `Please take ${originalShortname}'s ${periodLabel} period class (${cls}) ${day}${why}.`,
        data: { period: periodLabel, covering: originalShortname, substitute: substituteShortname, originalClass: oldValue || '', adj_date: adjDate || null },
        is_read: false,
        created_at: now,
      });
    }
    if (notifs.length) await supabaseRequest('notifications', 'post', notifs);
  } catch (err) {
    console.error('[_notifyAdjustment] failed:', err);
  }
}

// Tell the teachers that adjustments were taken back. rows: routine_adjustments rows; onlySubstitute = the class went to
// another teacher, so the absent teacher gets the new notice instead. Nothing is sent for a day that is over.
async function _notifyAdjustmentCancelled(section, rows, adjDate, onlySubstitute) {
  if (!rows.length || String(adjDate) < _todayBdIso()) return;
  try {
    const ids = await _adjustIds(section, rows.flatMap(a => [a.substitute_teacher_shortname, a.absent_teacher_shortname]));
    const day = _adjDayText(adjDate), now = new Date().toISOString(), by = {};
    const add = (sn, text, period) => { if (ids[sn]) (by[ids[sn]] = by[ids[sn]] || []).push({ text, period }); };
    rows.forEach(a => {
      const cls = `${a.period_label} period (${a.original_class_name}, ${a.original_subject})`;
      add(a.substitute_teacher_shortname, `you do not need to take ${a.absent_teacher_shortname}'s ${cls}`, a.period_label);
      if (!onlySubstitute) add(a.absent_teacher_shortname, `your ${cls} is yours again`, a.period_label);
    });
    const notifs = Object.entries(by).map(([uid, l]) => ({
      user_id: uid, type: 'class_adjusted', title: 'Adjustment cancelled',
      message: `Cancelled ${day}: ${l.map(x => x.text).join('; ')}.`,
      data: { cancelled: true, period: l.map(x => x.period).join(', '), adj_date: adjDate }, is_read: false, created_at: now,
    }));
    if (notifs.length) await supabaseRequest('notifications', 'post', notifs);
  } catch (err) { console.error('[_notifyAdjustmentCancelled] failed:', err); }
}

// One notice for each of the two teachers when a permanent adjustment starts, stops or is deleted.
async function _notifyPermanent(sectionKey, list, what) {
  try {
    const { from_shortname: from, to_shortname: to } = list[0], ids = await _adjustIds(sectionKey, [from, to]);
    const text = list.map(p => `${WEEKDAYS[p.day_of_week].slice(0, 3)} ${p.period_label} ${p.class_name}${p.subject ? ', ' + p.subject : ''}`).join('; ');
    const when = what === 'stop' ? 'from tomorrow' : 'from today', start = what === 'start', at = new Date().toISOString();
    const say = { [from]: [start ? 'Permanent adjustment' : 'Permanent adjustment stopped', start ? `${to} takes these classes of yours every week until further notice: ${text}.` : `You take this class yourself again ${when}: ${text}.`],
      [to]: [start ? 'Permanent adjustment' : 'Permanent adjustment stopped', start ? `You take these classes of ${from} every week until further notice: ${text}.` : `You do not take this class of ${from} any more ${when}: ${text}.`] };
    const rows = Object.entries(say).filter(([sn]) => ids[sn]).map(([sn, [title, message]]) => ({ user_id: ids[sn], type: 'class_adjusted', title, message, data: { permanent: true }, is_read: false, created_at: at }));
    if (rows.length) await supabaseRequest('notifications', 'post', rows);
  } catch (err) { console.error('[_notifyPermanent] failed:', err); }
}

// One day of the board with its adjustment rows. isoDate = the day the person is looking at.
async function _boardDay(sectionKey, isoDate) {
  const day = ((await _readyDays(sectionKey)).open.find(x => x.date === String(isoDate || '').slice(0, 10)) || {}).row;
  if (!day) return { error: 'This day has passed or is not ready. Look again and retry.' };
  const rows = await supabaseRequest(`routine_adjustments?day_id=eq.${day.id}&select=*`);
  if (!Array.isArray(rows)) return { error: 'Could not read the adjustments.' };
  return { id: day.id, date: String(day.adjustment_date).slice(0, 10), rows };
}

// Cross-schema request into `inventory` (same Supabase project, service key,
// Accept/Content-Profile headers) — kept as a free-standing function, NOT a
// `handlers` property, specifically so it can never be reached directly via
// {fn:"_invReq", args:[...]} from the client. Only the actual action
// handlers below (which validate their own inputs) may call it.
async function _invReq(path, method = 'GET', body = null) {
  const res = await fetch(_restUrl(path), {
    method,
    headers: {
      apikey: process.env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: method === 'GET' ? undefined : 'return=representation',
      'Accept-Profile': 'inventory',
      'Content-Profile': 'inventory',
    },
    ...(body !== null ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  try {
    const json = JSON.parse(text);
    if (res.status >= 300) return { error: json?.message || 'Inventory request failed', details: json };
    return json;
  } catch {
    return { error: 'Parse error', details: text };
  }
}

// Same accountable-receiver resolution as ccpc-inventory's /api/distribute
// (necessarily duplicated — separate app, no shared package) — committee ->
// chairman, room/building -> its assigned distributor, teacher/staff -> their
// own reference_id, student/others -> no ccpc-teachers identity.
async function _invResolveReceiver(consumer) {
  if (consumer.type === 'committee') {
    const rows = await _invReq(`committees?id=eq.${encodeURIComponent(consumer.reference_id)}&select=chairman_user_id`);
    return (Array.isArray(rows) && rows[0]?.chairman_user_id) || null;
  }
  if (consumer.type === 'room' || consumer.type === 'building') {
    const rows = await _invReq(`distributor_assignments?holder_type=eq.${encodeURIComponent(consumer.type)}&holder_id=eq.${encodeURIComponent(consumer.reference_id)}&select=assignee_user_id&limit=1`);
    return (Array.isArray(rows) && rows[0]?.assignee_user_id) || null;
  }
  if (consumer.type === 'teacher' || consumer.type === 'staff') return consumer.reference_id || null;
  return null;
}

// Google's public, read-only, no-API-key-needed country-holiday calendar
// feed. Shared core used by both the Admin-triggered manual "Sync Now"
// button (handlers.syncGoogleHolidays) and the opportunistic auto-refresh
// below (handlers.getCalendarEvents) — the latter has no admin gate since
// it only ever adds/reads Google's own public holiday data, never anything
// user-sensitive. Upserts on (event_date, title) so re-running is safe.
//
// The feed itself mixes two kinds of day under one block shape: a real
// public holiday, and an "observance" it merely notes (Mother's Day,
// Valentine's Day, Ashtami, etc.) that isn't a day off at all — confirmed
// live by inspecting the raw feed, where DESCRIPTION reads either "Public
// holiday" or "Observance\n...". is_observance carries that distinction
// through so the dashboard/calendar can tell them apart.
async function _syncGoogleHolidaysCore(triggeredBy) {
  const res = await fetch('https://calendar.google.com/calendar/ical/en.bd%23holiday%40group.v.calendar.google.com/public/basic.ics');
  if (!res.ok) throw new Error(`Google feed returned ${res.status}`);
  const ics = await res.text();
  const blocks = ics.split('BEGIN:VEVENT').slice(1);
  const holidays = [];
  for (const block of blocks) {
    const summaryMatch = block.match(/SUMMARY:(.+)/);
    const dtstartMatch = block.match(/DTSTART(?:;VALUE=DATE)?:(\d{8})/);
    if (!summaryMatch || !dtstartMatch) continue;
    const raw = dtstartMatch[1];
    const date = `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
    const isObservance = /DESCRIPTION:Observance/.test(block);
    holidays.push({ title: summaryMatch[1].trim(), event_date: date, is_observance: isObservance });
  }
  if (!holidays.length) throw new Error('No events parsed from the Google feed — it may have changed format.');
  let added = 0, corrected = 0;
  for (const h of holidays) {
    // 2027 comes from the school / college / honours academic calendar PDFs (imported as-is), so Google's
    // guesses for that year are not added. The rest of 2026 is only the school's: college and honours have
    // their own entries from the calendar PDFs.
    if (h.event_date >= '2027-01-01' && h.event_date < '2028-01-01') continue;
    const existing = await supabaseRequest(`calendar_events?event_date=eq.${encodeURIComponent(h.event_date)}&title=eq.${encodeURIComponent(h.title)}&select=id,is_observance`);
    if (Array.isArray(existing) && existing.length) {
      // Self-heals rows imported by an earlier version of this sync, before
      // is_observance existed — everything back then landed as a plain
      // holiday regardless of what the feed actually said about it.
      if (!!existing[0].is_observance !== h.is_observance) {
        await supabaseRequest(`calendar_events?id=eq.${encodeURIComponent(existing[0].id)}`, 'patch', { is_observance: h.is_observance });
        corrected++;
      }
      continue;
    }
    await supabaseRequest('calendar_events', 'post', {
      title: h.title, event_date: h.event_date, event_type: 'holiday',
      audience: h.event_date >= '2026-07-01' && h.event_date < '2027-01-01' ? { mode: 'all', sections: ['school'] } : { mode: 'all' },
      source: 'google_holiday', created_by: triggeredBy || null, is_observance: h.is_observance,
    });
    added++;
  }
  await handlers.updateSystemSettings([{ calendar_last_google_sync_at: new Date().toISOString() }]);
  return { fetched: holidays.length, added, corrected };
}

// Re-syncs at most once a week, so a normal dashboard/calendar load never
// pays for a Google fetch beyond that cadence — holidays don't change often
// enough to need anything tighter, and this avoids needing a dedicated cron.
async function _ensureGoogleHolidaysFresh(callerId) {
  try {
    const rows = await supabaseRequest(`system_settings?key=eq.calendar_last_google_sync_at&select=value`);
    const last = Array.isArray(rows) && rows[0] && rows[0].value;
    const staleMs = 7 * 24 * 60 * 60 * 1000;
    if (last && (Date.now() - new Date(last).getTime()) < staleMs) return;
    await _syncGoogleHolidaysCore(callerId);
  } catch (e) {
    // Best-effort — a dashboard load should never fail just because Google's
    // feed is slow/unreachable/changed shape.
  }
}

// Every student with a birth date, kept for ten minutes: the Calendar and the Dashboard read it on every open.
let _birthdayCache = null;
async function _birthdayStudents() {
  if (_birthdayCache && Date.now() - _birthdayCache.at < 600e3) return _birthdayCache.rows;
  const rows = await _sbStudent('students_data?select=student_id,student_name,class,section,date_of_birth&date_of_birth=not.is.null');
  _birthdayCache = { at: Date.now(), rows: Array.isArray(rows) ? rows : [] };
  return _birthdayCache.rows;
}

// ─── All handler functions ────────────────────────────────────────────────────

// A committee's chat as stored (files without addresses), for reading and for writing back.
async function _rawCommitteeChat(committeeId) {
  const res = await supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(committeeId)}&select=chat_messages,member_aliases,members_list,status`);
  if (!Array.isArray(res) || !res.length) return { chat_messages: [], member_aliases: {}, members_list: [], status: 'active' };
  return res[0];
}

const handlers = {

  // ── AUTH & USER MANAGEMENT ─────────────────────────────────────────────────

  async attemptLogin([idOrEmail, password]) {
    const clean = String(idOrEmail).trim();
    const cleanPass = String(password).trim();
    if (/[,()"\\&#*]/.test(clean)) return { success: false };
    const res = await supabaseRequest(`app_users?or=(user_id.eq.${encodeURIComponent(clean)},email.eq.${encodeURIComponent(clean)})`);
    if (Array.isArray(res) && res.length) {
      const user = res[0];
      if (String(user.password).trim() === cleanPass) {
        const rolesArr = user.role.split(',').map(r => r.trim()).filter(Boolean);
        return { success: true, user_id: user.user_id, role: rolesArr[0], roles: rolesArr, email: user.email };
      }
    }
    return { success: false };
  },

  // Each user also carries `sections`: the sections (school / college / honours) whose published routine they teach in.
  async getAppUsers() {
    const [users, slots, profs] = await Promise.all([
      supabaseRequest('app_users?select=*&order=created_at.desc'),
      supabaseRequest('routine_slots?select=section,teacher_ids,teacher_shortnames&limit=20000'),
      supabaseRequest('users_profile?select=teacher_id,shortname&limit=2000'),
    ]);
    if (!Array.isArray(users)) return users;
    const shortOf = {}; (Array.isArray(profs) ? profs : []).forEach(p => { if (p.shortname) shortOf[String(p.teacher_id)] = String(p.shortname).trim().toUpperCase(); });
    const byId = {}, byShort = {};
    (Array.isArray(slots) ? slots : []).forEach(r => {
      (r.teacher_ids || []).forEach(id => { if (id) (byId[id] ||= new Set()).add(r.section); });
      (r.teacher_shortnames || []).forEach(sn => { const k = String(sn).trim().toUpperCase(); if (k) (byShort[`${r.section}|${k}`] = true); });
    });
    return users.map(u => {
      const set = new Set(byId[u.user_id] || []);
      const sn = shortOf[String(u.user_id)];
      if (sn) ROUTINE_SECTIONS.forEach(sec => { if (byShort[`${sec}|${sn}`]) set.add(sec); });
      return { ...u, sections: ROUTINE_SECTIONS.filter(k => set.has(k)) };
    });
  },

  async saveAppUser([data]) {
    const cleanEmail = _sanitizeEmail(data.email, data.user_id);
    // Only real app_users columns go here — data may also carry
    // users_profile-only fields (full_name, category, department, ...)
    // from the fuller admin "Add Staff" form, which must never be spread
    // blindly into this table (PGRST204: column not found).
    const userRow = { user_id: data.user_id, email: cleanEmail, password: data.password, role: data.role };
    if (data.phone) userRow.phone = data.phone;
    const userRes = await supabaseRequest('app_users?on_conflict=user_id', 'post', userRow);
    if (userRes && userRes.error) throw new Error(userRes.details || 'Failed to create user');
    const roleTokens = (data.role || '').split(',').map(r => r.trim());
    const profileCategory = roleTokens.find(r => r === 'Teacher' || r === 'Staff');
    if (profileCategory || data.full_name || data.category || data.department || data.designation || data.joining_date) {
      await supabaseRequest('users_profile?on_conflict=teacher_id', 'post', {
        teacher_id: data.user_id,
        email: cleanEmail,
        category: data.category || profileCategory || null,
        full_name: data.full_name || null,
        department: data.department || null,
        designation: data.designation || null,
        joining_date: data.joining_date || null,
      });
    }
    return userRes;
  },

  async getProfilesWithoutUsers() {
    const [profiles, users] = await Promise.all([
      supabaseRequest('users_profile?select=teacher_id,full_name,email,designation,category&order=full_name.asc'),
      supabaseRequest('app_users?select=user_id')
    ]);
    if (!Array.isArray(profiles)) return { error: true, message: 'users_profile table not found or inaccessible' };
    const existingIds = new Set(Array.isArray(users) ? users.map(u => String(u.user_id).trim()) : []);
    return profiles.filter(p => p.teacher_id && !existingIds.has(String(p.teacher_id).trim()));
  },

  async bulkCreateUsersFromProfiles([profiles, defaultPassword]) {
    const results = { created: [], failed: [], firstError: null };
    for (const p of profiles) {
      const cleanEmail = _sanitizeEmail(p.email, p.teacher_id);
      const res = await supabaseRequest('app_users?on_conflict=user_id', 'post', {
        user_id: p.teacher_id,
        email: cleanEmail,
        password: defaultPassword,
        role: p.role
      });
      if (res && res.error) {
        results.failed.push(p.teacher_id);
        if (!results.firstError) {
          try { results.firstError = JSON.parse(res.details)?.message || res.details; }
          catch { results.firstError = res.details; }
        }
      } else {
        results.created.push(p.teacher_id);
        const roleTokens = (p.role || '').split(',').map(r => r.trim());
        const cat = roleTokens.find(r => r === 'Teacher' || r === 'Staff');
        if (cat) {
          await supabaseRequest('users_profile?on_conflict=teacher_id', 'post', {
            teacher_id: p.teacher_id,
            email: cleanEmail,
            category: cat
          });
        }
      }
    }
    return results;
  },

  async toggleEvaluatable([teacherId, status]) {
    return supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(teacherId)}`, 'patch', { is_evaluatable: status });
  },

  async deleteAppUser([userId]) {
    return supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(userId)}`, 'delete');
  },

  async updateAppUserPassword([userId, newPassword]) {
    const result = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(userId)}`, 'patch', { password: newPassword });
    if (result && result.error) throw new Error(result.details || 'Password update failed');
    return result;
  },

  async changeMyPassword([userId, currentPassword, newPassword]) {
    const rows = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(userId)}&select=password`);
    if (!rows || rows.error || !rows.length) return { success: false, reason: 'user_not_found' };
    if (String(rows[0].password).trim() !== String(currentPassword).trim()) return { success: false, reason: 'wrong_password' };
    const result = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(userId)}`, 'patch', { password: newPassword });
    if (result && result.error) return { success: false, reason: 'update_failed' };
    return { success: true };
  },

  async updateAppUserRole([userId, newRole]) {
    return supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(userId)}`, 'patch', { role: newRole });
  },

  // How many rows in each linked table hold this exact user_id/teacher_id
  // today — shown to the admin as a confirmation popup before a rename, so
  // they know what's actually getting relinked (attendance history, leave
  // requests, family/education records, evaluation grants, etc.).
  async previewRenameTeacherIdImpact([oldUserId]) {
    const impact = await supabaseRequest('rpc/preview_rename_teacher_id_impact', 'post', { p_old_id: oldUserId });
    if (impact && impact.error) return { error: true, message: 'Could not check impact.' };
    return impact || {};
  },

  // Full edit of an EXISTING account — unlike saveAppUser (create-only,
  // upsert keyed on user_id), this can also rename the id itself (cascading
  // via teacher_staff.rename_teacher_id across every table that references it —
  // profile, payroll, leave, family/education records, evaluation grants,
  // ...) and checks the separate email-uniqueness constraint before writing,
  // neither of which the simple create path needs to worry about.
  async saveAppUserFull([oldUserId, data]) {
    const newUserId = String(data.user_id || '').trim();
    if (!newUserId) return { error: true, message: 'User ID is required.' };

    if (newUserId !== oldUserId) {
      const renameRes = await supabaseRequest('rpc/rename_teacher_id', 'post', { p_old_id: oldUserId, p_new_id: newUserId });
      if (renameRes && renameRes.error) {
        let msg = 'Could not change User ID.';
        try { const e = JSON.parse(renameRes.details); msg = e.code === '23505' ? `User ID "${newUserId}" is already in use.` : (e.message || msg); } catch {}
        return { error: true, message: msg };
      }
    }

    const cleanEmail = _sanitizeEmail(data.email, newUserId);
    if (cleanEmail) {
      const [dupUser, dupProfile] = await Promise.all([
        supabaseRequest(`app_users?email=eq.${encodeURIComponent(cleanEmail)}&user_id=neq.${encodeURIComponent(newUserId)}&select=user_id`),
        supabaseRequest(`users_profile?email=eq.${encodeURIComponent(cleanEmail)}&teacher_id=neq.${encodeURIComponent(newUserId)}&select=teacher_id`),
      ]);
      if (Array.isArray(dupUser) && dupUser.length) return { error: true, message: `Email "${cleanEmail}" is already used by another account (${dupUser[0].user_id}).` };
      if (Array.isArray(dupProfile) && dupProfile.length) return { error: true, message: `Email "${cleanEmail}" is already used by another profile (${dupProfile[0].teacher_id}).` };
    }

    const userPatch = { email: cleanEmail, phone: data.phone || null };
    if (data.role) userPatch.role = data.role;
    const userRes = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(newUserId)}`, 'patch', userPatch);
    if (userRes && userRes.error) return { error: true, message: userRes.details || 'Failed to update account.' };

    const roleTokens = (data.role || '').split(',').map(r => r.trim());
    const profileCategory = roleTokens.find(r => r === 'Teacher' || r === 'Staff');
    const profilePatch = {
      email: cleanEmail,
      full_name: data.full_name || null,
      category: data.category || profileCategory || null,
      department: data.department || null,
      designation: data.designation || null,
      joining_date: data.joining_date || null,
    };
    const existingProfile = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(newUserId)}&select=teacher_id`);
    if (Array.isArray(existingProfile) && existingProfile.length) {
      await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(newUserId)}`, 'patch', profilePatch);
    } else {
      await supabaseRequest('users_profile?on_conflict=teacher_id', 'post', { teacher_id: newUserId, ...profilePatch });
    }

    return { success: true, user_id: newUserId };
  },

  // ── AUTH + PROFILE ────────────────────────────────────────────────────────────

  // Single round-trip login: authenticate the user AND return their scalar profile.
  // This eliminates the sequential attemptLogin → getMyProfile chain on login.
  async loginAndGetProfile([idOrEmail, password]) {
    const clean     = String(idOrEmail).trim();
    const cleanPass = String(password).trim();
    if (/[,()"\\&#*]/.test(clean)) return { success: false };
    const userRes   = await supabaseRequest(`app_users?or=(user_id.eq.${encodeURIComponent(clean)},email.eq.${encodeURIComponent(clean)})`);
    if (!Array.isArray(userRes) || !userRes.length) return { success: false };
    const user = userRes[0];
    if (String(user.password).trim() !== cleanPass)  return { success: false };

    const rolesArr = user.role.split(',').map(r => r.trim()).filter(Boolean);
    const auth = { success: true, user_id: user.user_id, role: rolesArr[0], roles: rolesArr, email: user.email, phone: user.phone || '' };

    // Best-effort visit log for the admin "History" view (Student Portal
    // module, Teacher Visits tab) -- awaited so it actually completes before
    // this serverless invocation ends, but never allowed to fail the login
    // itself. migration_portal_visit_logs.sql.
    try { await supabaseRequest('portal_visit_log', 'post', { user_id: user.user_id }); } catch (e) {}

    // For Teacher / Staff: fetch scalar profile in the same serverless invocation
    if (rolesArr.some(r => ['Teacher','Staff'].includes(r))) {
      let pRes = await supabaseRequest(`users_profile?select=*&email=eq.${encodeURIComponent(user.email)}`);
      if (!Array.isArray(pRes) || !pRes.length) {
        pRes = await supabaseRequest(`users_profile?select=*&teacher_id=eq.${encodeURIComponent(user.user_id)}`);
      }
      auth.profile = (Array.isArray(pRes) && pRes.length) ? pRes[0] : null;
    }
    return auth;
  },

  // ── FACULTY PROFILE ─────────────────────────────────────────────────────────

  // Scalar-only profile fetch (fallback: manual tab switch, HR view, etc.)
  async getMyProfile([userEmail, userId]) {
    let res = await supabaseRequest(`users_profile?select=*&email=eq.${encodeURIComponent(userEmail)}`);
    if ((!Array.isArray(res) || !res.length) && userId) {
      res = await supabaseRequest(`users_profile?select=*&teacher_id=eq.${encodeURIComponent(userId)}`);
    }
    return (Array.isArray(res) && res.length > 0) ? res[0] : null;
  },

  // All child tables in one background query — called after the profile form renders.
  async getMyProfileSections([teacherId]) {
    const sel = [
      'family_details(*)', 'faculty_attributes(*)', 'countries_visited(*)',
      'language_skills(*)', 'siblings_info(*)', 'spouse_details(*)',
      'children_info(*)', 'chronic_diseases(*)', 'education_records(*)'
    ].join(',');
    const res = await supabaseRequest(`users_profile?select=${sel}&teacher_id=eq.${encodeURIComponent(teacherId)}`);
    // A failed query must not look like "no saved details": the form would then save
    // empty sections over the real ones. Report it so the client keeps saving locked.
    if (!Array.isArray(res)) return { error: (res && (res.error || res.details)) ? String(res.error || res.details) : 'Could not load profile sections' };
    return res.length > 0 ? res[0] : {};
  },

  // ── COLLEAGUE PROFILE VIEWER (Users Directory card click) ───────────────────
  // Any teacher/staff can view any colleague's profile card — but the depth
  // shown depends on the VIEWER's own role, enforced here server-side (never
  // trust a client-side toggle for data this sensitive): HR/VP/Admin/
  // Principal/Cord get the full personnel record, same as the owner's own
  // edit form; everyone else gets a curated, Facebook-style summary (photo,
  // designation, department, contact info, education highlights) with no
  // national ID, address, family, financial, or medical fields. Completion %
  // is always computed from the FULL record regardless of viewer privilege —
  // it's a property of the profile itself, not of what this viewer may see.
  async getColleagueProfile([viewerUserId, targetTeacherId]) {
    if (!viewerUserId || !targetTeacherId) return { error: 'Missing parameters.' };
    const viewerRows = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(viewerUserId)}&select=role`);
    const viewerRole = (Array.isArray(viewerRows) && viewerRows[0]) ? viewerRows[0].role : '';
    const viewerRoles = String(viewerRole || '').split(',').map(r => r.trim());
    const isSelf = viewerUserId === targetTeacherId;
    const isPrivilegedRole = viewerRoles.some(r => PRIVILEGED_ROLES.includes(r));
    const isPrivileged = isPrivilegedRole || isSelf;
    // Career fields are only ever editable for SOMEONE ELSE's record, by a
    // role in CAREER_EDIT_ROLES — never your own, regardless of role.
    const canEditCareer = viewerRoles.some(r => CAREER_EDIT_ROLES.includes(r)) && !isSelf;

    const fullSel = [
      '*', 'family_details(*)', 'faculty_attributes(*)', 'countries_visited(*)',
      'language_skills(*)', 'siblings_info(*)', 'spouse_details(*)',
      'children_info(*)', 'chronic_diseases(*)', 'education_records(*)'
    ].join(',');
    const fullRes = await supabaseRequest(`users_profile?select=${fullSel}&teacher_id=eq.${encodeURIComponent(targetTeacherId)}`);
    const full = (Array.isArray(fullRes) && fullRes.length) ? fullRes[0] : null;
    if (!full) return { error: 'Profile not found.' };

    const completion = _computeProfileCompletion(full);

    if (isPrivileged) {
      return { result: 'success', isPrivileged: true, canEditCareer, completion, profile: full };
    }

    // Which fields count as "public" (visible to any teacher, not just the
    // privileged roles above) is admin-configurable — see
    // saveProfilePublicFields/PROFILE_PUBLIC_FIELDS_DEFAULT below. Name and
    // photo are always shown regardless (a card with neither isn't usable).
    const cfgRows = await supabaseRequest('system_settings?key=eq.profile_public_fields&select=value');
    const cfg = (Array.isArray(cfgRows) && cfgRows[0]) ? cfgRows[0].value : null;
    const publicFields = (cfg && Array.isArray(cfg.fields)) ? cfg.fields : PROFILE_PUBLIC_FIELDS_DEFAULT;

    const curated = { teacher_id: full.teacher_id, full_name: full.full_name, photo_url: full.photo_url };
    publicFields.forEach(f => {
      curated[f] = f === 'education_records' ? (full.education_records || []) : full[f];
    });
    return { result: 'success', isPrivileged: false, canEditCareer: false, completion, profile: curated };
  },

  // Update someone ELSE's Career tab fields (institution/civil law-breaking
  // notes) — never your own, even if you hold one of CAREER_EDIT_ROLES;
  // both checks are re-verified here, never trusted from the client. Every
  // actually-changed field is logged to career_edit_log (who, when, old →
  // new) — see getCareerEditHistory to read it back. Only the two fields
  // named here are ever touched; nothing else on the profile.
  async saveColleagueCareer([callerUserId, targetTeacherId, institution_law_breaking, civil_law_breaking]) {
    if (!callerUserId || !targetTeacherId) return { error: 'Missing parameters.' };
    if (callerUserId === targetTeacherId) return { error: 'You cannot edit your own career record.' };
    const rows = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerUserId)}&select=role`);
    const role = (Array.isArray(rows) && rows[0]) ? rows[0].role : '';
    const roles = String(role || '').split(',').map(r => r.trim());
    if (!roles.some(r => CAREER_EDIT_ROLES.includes(r))) return { error: 'Not authorized to edit career records.' };

    const curRows = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(targetTeacherId)}&select=${CAREER_FIELDS.join(',')}`);
    if (!Array.isArray(curRows) || !curRows.length) return { error: 'Profile not found.' };
    const cur = curRows[0];

    const incoming = { institution_law_breaking, civil_law_breaking };
    const updates = {};
    const logs = [];
    CAREER_FIELDS.forEach(field => {
      const newVal = incoming[field] != null ? String(incoming[field]).trim() : '';
      const oldVal = cur[field] || '';
      if (newVal !== oldVal) {
        updates[field] = newVal || null;
        logs.push({ target_teacher_id: targetTeacherId, editor_user_id: callerUserId, field, old_value: oldVal || null, new_value: newVal || null });
      }
    });
    if (!logs.length) return { result: 'success', changed: false };

    const upd = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(targetTeacherId)}`, 'patch', updates);
    if (upd && upd.error) return { error: 'DB error saving career record: ' + (upd.details || upd.error) };
    await supabaseRequest('career_edit_log', 'post', logs);
    return { result: 'success', changed: true };
  },

  // Read-only audit trail for one teacher's Career tab — viewable by the
  // owner themselves (transparency: you can always see what's on record
  // about you, even though you can't change it) or by a CAREER_EDIT_ROLES
  // holder viewing someone else's.
  async getCareerEditHistory([callerUserId, targetTeacherId]) {
    if (!callerUserId || !targetTeacherId) return { error: 'Missing parameters.' };
    if (callerUserId !== targetTeacherId) {
      const rows = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerUserId)}&select=role`);
      const role = (Array.isArray(rows) && rows[0]) ? rows[0].role : '';
      const roles = String(role || '').split(',').map(r => r.trim());
      if (!roles.some(r => CAREER_EDIT_ROLES.includes(r))) return { error: 'Not authorized.' };
    }
    const logRows = await supabaseRequest(`career_edit_log?target_teacher_id=eq.${encodeURIComponent(targetTeacherId)}&select=*&order=created_at.desc&limit=50`);
    return { result: 'success', history: Array.isArray(logRows) ? logRows : [] };
  },

  // Admin-only — which profile fields a non-privileged viewer sees on a
  // colleague's card (see getColleagueProfile above). Deliberately a
  // dedicated action rather than reusing the generic updateSystemSettings
  // (which has no role gate) — this setting controls the privacy of every
  // teacher's personal data, so it needs its own server-side enforcement
  // regardless of what the client-side admin-only UI shows.
  async saveProfilePublicFields([callerUserId, fields]) {
    const rows = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerUserId || '')}&select=role`);
    const role = (Array.isArray(rows) && rows[0]) ? rows[0].role : '';
    const roles = String(role || '').split(',').map(r => r.trim());
    if (!roles.includes('Admin')) return { error: 'Only Admin can change profile field privacy.' };
    const clean = Array.isArray(fields) ? fields.filter(f => typeof f === 'string') : [];
    await supabaseRequest('system_settings?on_conflict=key', 'post', [{ key: 'profile_public_fields', value: { fields: clean } }]);
    return { result: 'success' };
  },

  async savePersonalProfile([data]) {
    const tid = data.teacher_id;
    if (!tid) return { error: 'Profile did not load correctly (teacher_id missing). Please refresh and try again.' };

    // Helper: extract readable message from a Supabase error response
    function sbErr(res) {
      if (!res || !res.error) return null;
      try { const e = JSON.parse(res.details); return e.message || res.details; } catch { return res.details || res.error; }
    }

    // Login email and account phone live on app_users, not users_profile —
    // validated and written separately below, BEFORE the profile fields, so
    // a rejected email (already used by another account) fails the whole
    // save instead of silently leaving the profile and credentials
    // inconsistent with each other.
    if (data.email !== undefined) {
      const newEmail = String(data.email || '').trim();
      if (newEmail) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) return { error: 'Enter a valid email address.' };
        const dupe = await supabaseRequest(`app_users?email=eq.${encodeURIComponent(newEmail)}&user_id=neq.${encodeURIComponent(tid)}&select=user_id`);
        if (Array.isArray(dupe) && dupe.length) return { error: 'That email is already used by another account.' };
      }
      const acctPayload = { email: newEmail || null };
      if (data.phone !== undefined) acctPayload.phone = String(data.phone || '').trim() || null;
      const acctRes = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(tid)}`, 'patch', acctPayload);
      const acctErr = sbErr(acctRes);
      if (acctErr) return { error: 'DB error saving account info: ' + acctErr };
    } else if (data.phone !== undefined) {
      const acctRes = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(tid)}`, 'patch', { phone: String(data.phone || '').trim() || null });
      const acctErr = sbErr(acctRes);
      if (acctErr) return { error: 'DB error saving account info: ' + acctErr };
    }

    // 1. Core profile scalar fields
    // email excluded — it is managed by app_users, not the personal profile form
    // spouse_name excluded — stored in the spouse_details child table
    const profilePayload = {
      teacher_id: tid,
      full_name: data.full_name || null,
      category: data.category || null,
      designation: data.designation || null,
      shortname: data.shortname || null,
      // joining_date is not written here: it is set by HR/Admin from the staff screen, never from the personal form.
      national_id: data.national_id || null,
      auth_ref: data.auth_ref || null,
      name_bengali: data.name_bengali || null,
      school_college: data.school_college || null,
      date_of_birth: d(data.date_of_birth),
      place_of_birth: data.place_of_birth || null,
      birth_certificate_no: data.birth_certificate_no || null,
      height_feet: data.height_feet || null,
      height_inches: data.height_inches || null,
      weight_kg: data.weight_kg || null,
      blood_group: data.blood_group || null,
      religion: data.religion || null,
      caste: data.caste || null,
      nationality: data.nationality || null,
      permanent_address: data.permanent_address || null,
      present_address: data.present_address || null,
      alternate_address: data.alternate_address || null,
      personal_email: data.personal_email || null,
      tt_phone: data.tt_phone || null,
      mobile: data.mobile || null,
      passport_number: data.passport_number || null,
      passport_date_issue: d(data.passport_date_issue),
      passport_place_issue: data.passport_place_issue || null,
      passport_date_expiry: d(data.passport_date_expiry),
      passport_type: data.passport_type || null,
      passport_issuing_auth: data.passport_issuing_auth || null,
      father_name: data.father_name || null,
      father_nationality: data.father_nationality || null,
      father_prev_nationality: data.father_prev_nationality || null,
      father_citizenship_auth: data.father_citizenship_auth || null,
      father_present_age: data.father_present_age || null,
      father_date_of_decease: d(data.father_date_of_decease),
      father_occupation: data.father_occupation || null,
      father_annual_income: data.father_annual_income || null,
      mother_name: data.mother_name || null,
      mother_nationality: data.mother_nationality || null,
      mother_prev_nationality: data.mother_prev_nationality || null,
      mother_citizenship_auth: data.mother_citizenship_auth || null,
      mother_present_age: data.mother_present_age || null,
      mother_date_of_decease: d(data.mother_date_of_decease),
      mother_occupation: data.mother_occupation || null,
      position_in_siblings: data.position_in_siblings || null,
      marital_status: data.marital_status || null,
      marriage_divorce_date: d(data.marriage_divorce_date),
      marriage_authority: data.marriage_authority || null,
      own_income: data.own_income || null,
      // institution_law_breaking / civil_law_breaking deliberately excluded
      // here — no one may edit their own Career tab, not even via a crafted
      // request to this endpoint. Only saveColleagueCareer (below) may set
      // these, gated to HR/VP/Principal/Cord/Admin editing someone ELSE's
      // record, with every change logged to career_edit_log.
      identification_marks: data.identification_marks || null,
      tid_bin_no: data.tid_bin_no || null,
      additional_qualification: data.additional_qualification || null,
      emergency_contact: data.emergency_contact || null,
      publications: data.publications || null,
      photo_url: data.photo_url || null,
      spouse_name: data.spouse_name_en || null
    };
    // Use PATCH (UPDATE) rather than upsert POST — avoids firing any legacy INSERT
    // trigger in the database that might reference the old "teachers_profile" table.
    const upsertRes = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(tid)}`, 'patch', profilePayload);
    const upsertErr = sbErr(upsertRes);
    if (upsertErr) return { error: 'DB error saving profile: ' + upsertErr };

    // 2. family_details
    await supabaseRequest(`family_details?teacher_id=eq.${encodeURIComponent(tid)}`, 'delete');
    if (data['fam_type[]']) {
      const types = castToArray(data['fam_type[]']);
      const names = castToArray(data['fam_name[]']);
      const dates = castToArray(data['fam_date[]']);
      const rows = [];
      for (let i = 0; i < types.length; i++) {
        if (names[i]) rows.push({ teacher_id: tid, member_type: types[i], name: names[i], marriage_date: d(dates[i]) });
      }
      if (rows.length) await supabaseRequest('family_details', 'post', rows);
    }

    // 3. faculty_attributes
    await supabaseRequest(`faculty_attributes?teacher_id=eq.${encodeURIComponent(tid)}`, 'delete');
    if (data['attr_header[]']) {
      const headers = castToArray(data['attr_header[]']);
      const subheaders = castToArray(data['attr_subheader[]']);
      const values = castToArray(data['attr_value[]']);
      const rows = [];
      for (let i = 0; i < headers.length; i++) {
        if (values[i]) rows.push({ teacher_id: tid, header: headers[i], subheader: subheaders[i] || '', value: values[i] });
      }
      if (rows.length) await supabaseRequest('faculty_attributes', 'post', rows);
    }

    // 4. Spouse Details
    // spouse_details has no unique key on teacher_id, so the old "upsert on teacher_id" was refused by the
    // database every time (and the refusal was ignored): the spouse details never saved. Replace the row
    // the same way the other sections do, and report a failure instead of hiding it.
    if (data.spouse_name_en || data.spouse_name_bn) {
      await supabaseRequest(`spouse_details?teacher_id=eq.${encodeURIComponent(tid)}`, 'delete');
      const spouseRes = await supabaseRequest('spouse_details', 'post', {
        teacher_id: tid,
        name_english: data.spouse_name_en || null,
        name_bengali: data.spouse_name_bn || null,
        date_of_birth: d(data.spouse_dob),
        place_of_birth: data.spouse_pob || null,
        birth_reg_number: data.spouse_birth_reg || null,
        nationality: data.spouse_nationality || null,
        prev_nationality: data.spouse_prev_nationality || null,
        citizenship_auth: data.spouse_citizenship_auth || null,
        national_id: data.spouse_nid || null,
        educational_qualification: data.spouse_education || null,
        occupation: data.spouse_occupation || null,
        occupation_designation: data.spouse_occ_designation || null,
        occupation_address: data.spouse_occ_address || null,
        previous_occupation: data.spouse_prev_occupation || null,
        tid_bin_no: data.spouse_tid_bin || null
      });
      const spouseErr = sbErr(spouseRes);
      if (spouseErr) return { error: 'DB error saving spouse details: ' + spouseErr };
    }

    // 5. Dynamic tables — delete & reinsert
    const cv = key => { const a = castToArray(data[key] || []); return i => a[i] || null; };
    const dc = key => { const a = castToArray(data[key] || []); return i => d(a[i]); };

    const saveRows = async (table, firstKey, buildRow) => {
      await supabaseRequest(`${table}?teacher_id=eq.${encodeURIComponent(tid)}`, 'delete');
      const anchors = castToArray(data[firstKey] || []);
      const rows = [];
      for (let i = 0; i < anchors.length; i++) {
        if (anchors[i] && String(anchors[i]).trim() !== '') rows.push(buildRow(i));
      }
      if (rows.length) {
        const r = await supabaseRequest(table, 'post', rows);
        const e = sbErr(r);
        if (e) return { error: `DB error saving ${table}: ${e}` };
      }
      return null;
    };

    const subErrs = (await Promise.all([
      saveRows('countries_visited', 'country_name[]', i => ({
        teacher_id: tid, country_name: cv('country_name[]')(i),
        duration_from: dc('duration_from[]')(i), duration_to: dc('duration_to[]')(i),
        reasons: cv('visit_reasons[]')(i)
      })),
      saveRows('language_skills', 'language[]', i => ({
        teacher_id: tid, language: cv('language[]')(i), efficiency: cv('efficiency[]')(i)
      })),
      saveRows('siblings_info', 'sibling_name[]', i => ({
        teacher_id: tid, name: cv('sibling_name[]')(i), age: cv('sibling_age[]')(i),
        nationality: cv('sibling_nationality[]')(i), occupation_address: cv('sibling_occ_addr[]')(i),
        dependency: cv('sibling_dependency[]')(i)
      })),
      saveRows('children_info', 'child_name[]', i => ({
        teacher_id: tid, name: cv('child_name[]')(i), sex: cv('child_sex[]')(i),
        date_of_birth: dc('child_dob[]')(i), occupation: cv('child_occupation[]')(i),
        present_address: cv('child_address[]')(i), disease_notes: cv('child_disease_notes[]')(i)
      })),
      saveRows('chronic_diseases', 'disease_name[]', i => ({
        teacher_id: tid, disease_name: cv('disease_name[]')(i), nature: cv('disease_nature[]')(i),
        date_of_illness: dc('disease_date[]')(i), present_condition: cv('disease_condition[]')(i)
      })),
      saveRows('education_records', 'edu_school[]', i => ({
        teacher_id: tid, from_date: cv('edu_from[]')(i), to_date: cv('edu_to[]')(i),
        school_college: cv('edu_school[]')(i), group_subject: cv('edu_group[]')(i), exam_passed: cv('edu_exam[]')(i),
        division_gpa: cv('edu_gpa[]')(i), year_of_passing: cv('edu_year[]')(i),
        remarks: cv('edu_remarks[]')(i)
      }))
    ])).filter(Boolean);

    if (subErrs.length) return subErrs[0];
    return { success: true };
  },

  // ── STAFF / LEADERSHIP DATA ─────────────────────────────────────────────────

  async getAllStaffData([applyFilter, summaryOnly]) {
    const sel = summaryOnly
      ? 'teacher_id,full_name,category,designation,tt_phone,phone,whatsapp,is_evaluatable,yearly_acr(io_marks,rv_marks,rp_marks,year_num)'
      : '*,family_details(*),faculty_attributes(*),yearly_acr(*)';
    const res = await supabaseRequest(`users_profile?select=${sel}&order=full_name.asc`);
    if (applyFilter && Array.isArray(res)) {
      return res.filter(p => p.is_evaluatable === true && p.full_name && p.full_name.trim() !== '');
    }
    return res;
  },

  async getStaffDetails([teacherId]) {
    const res = await supabaseRequest(`users_profile?select=*,family_details(*),faculty_attributes(*)&teacher_id=eq.${encodeURIComponent(teacherId)}`);
    return (Array.isArray(res) && res.length > 0) ? res[0] : null;
  },

  // ── Category Groups / Sub-groups (admin-managed hierarchy) ──────────────
  // Not fixed in code — the school's real structure may have more than the
  // Teaching{School,College} / Non-Teaching{Administration,3rd-4th Class}
  // starting tree, so both levels are addable/renameable/removable from the
  // "Manage Categories" panel. designation_category_map.category and
  // users_profile.category both just store the sub-group's NAME as plain
  // text (no FK) — deleting or renaming a sub-group here does not touch
  // those already-saved values, only what future assignments can pick from.
  async getStaffCategoryTree() {
    const [groups, subgroups] = await Promise.all([
      supabaseRequest('staff_category_groups?select=*&order=sort_order.asc,name.asc'),
      supabaseRequest('staff_category_subgroups?select=*&order=sort_order.asc,name.asc'),
    ]);
    if (!Array.isArray(groups) || !Array.isArray(subgroups)) return { result: 'error', message: 'Could not load categories.' };
    const tree = groups.map(g => ({ ...g, subgroups: subgroups.filter(s => s.group_id === g.id) }));
    return { result: 'success', groups: tree };
  },

  async saveStaffCategoryGroup([id, name]) {
    const n = String(name || '').trim();
    if (!n) return { result: 'error', message: 'Name is required.' };
    const res = id
      ? await supabaseRequest(`staff_category_groups?id=eq.${encodeURIComponent(id)}`, 'patch', { name: n })
      : await supabaseRequest('staff_category_groups', 'post', { name: n, sort_order: 0 });
    if (res && res.error) return { result: 'error', message: res.details || res.error };
    return { result: 'success' };
  },

  async deleteStaffCategoryGroup([id]) {
    if (!id) return { result: 'error', message: 'id required.' };
    const res = await supabaseRequest(`staff_category_groups?id=eq.${encodeURIComponent(id)}`, 'delete');
    if (res && res.error) return { result: 'error', message: res.details || res.error };
    return { result: 'success' };
  },

  // id set = rename only (group_id untouched); id unset = create under groupId.
  async saveStaffCategorySubgroup([id, groupId, name]) {
    const n = String(name || '').trim();
    if (!n) return { result: 'error', message: 'Name is required.' };
    if (id) {
      const res = await supabaseRequest(`staff_category_subgroups?id=eq.${encodeURIComponent(id)}`, 'patch', { name: n });
      if (res && res.error) return { result: 'error', message: res.details || res.error };
      return { result: 'success' };
    }
    if (!groupId) return { result: 'error', message: 'group_id is required for a new sub-group.' };
    const res = await supabaseRequest('staff_category_subgroups', 'post', { group_id: groupId, name: n, sort_order: 0 });
    if (res && res.error) return { result: 'error', message: res.details || res.error };
    return { result: 'success' };
  },

  async deleteStaffCategorySubgroup([id]) {
    if (!id) return { result: 'error', message: 'id required.' };
    const res = await supabaseRequest(`staff_category_subgroups?id=eq.${encodeURIComponent(id)}`, 'delete');
    if (res && res.error) return { result: 'error', message: res.details || res.error };
    return { result: 'success' };
  },

  // ── Designation -> Category mapping ─────────────────────────────────────
  // Admin-curated, not inferred: every Designation gets assigned to exactly
  // one sub-group from the tree above, and every staff member with that
  // Designation inherits it.
  async getDesignationCategoryMap() {
    const rows = await supabaseRequest('designation_category_map?select=*&order=designation.asc');
    if (rows && rows.error) return { result: 'error', message: rows.details || rows.error };
    return { result: 'success', map: Array.isArray(rows) ? rows : [] };
  },

  async saveDesignationCategoryMap([designation, category]) {
    const d = String(designation || '').trim();
    const c = String(category || '').trim();
    if (!d || !c) return { result: 'error', message: 'Designation and category are required.' };
    const res = await supabaseRequest('designation_category_map?on_conflict=designation', 'post', {
      designation: d, category: c, updated_at: new Date().toISOString(),
    });
    if (res && res.error) return { result: 'error', message: res.details || res.error };
    return { result: 'success' };
  },

  // Retroactively pushes the mapping onto every existing staff member whose
  // current category disagrees with (or is missing) what their Designation
  // now maps to — the one-time catch-up after setting up (or changing) the
  // mapping table, since staff.category itself stays a plain stored column
  // for fast display/grouping elsewhere (Payroll's People Setup roster)
  // rather than being computed on every read.
  async applyDesignationCategoryMapToAllStaff() {
    const [mapRows, staffRows] = await Promise.all([
      supabaseRequest('designation_category_map?select=*'),
      supabaseRequest('users_profile?select=teacher_id,designation,category'),
    ]);
    if (!Array.isArray(mapRows) || !Array.isArray(staffRows)) return { result: 'error', message: 'Could not load data.' };
    const map = {};
    mapRows.forEach(r => { map[String(r.designation || '').trim().toLowerCase()] = r.category; });
    let updated = 0;
    for (const s of staffRows) {
      const desig = String(s.designation || '').trim().toLowerCase();
      const cat = map[desig];
      if (!cat || cat === s.category) continue;
      const res = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(s.teacher_id)}`, 'patch', { category: cat });
      if (!(res && res.error)) updated++;
    }
    return { result: 'success', updated, total: staffRows.length };
  },

  async getTeacherAcr([teacherId]) {
    return (await supabaseRequest(`yearly_acr?teacher_id=eq.${encodeURIComponent(teacherId)}&order=year_num.asc`)) || [];
  },

  async updateMarks([teacherId, marks, field]) {
    const payload = {
      teacher_id: teacherId,
      year_num: 1,
      calendar_year: String(new Date().getFullYear())
    };
    payload[field] = parseFloat(marks);
    return supabaseRequest('yearly_acr?on_conflict=teacher_id,year_num', 'post', payload);
  },

  // ── TRACE REPORT ────────────────────────────────────────────────────────────

  async getTeacherTraceReport([teacherId]) {
    const [profile, acrYears, courses, committeeOld, bonusPenalty, settingsRaw, committeeGroups, evaluations] =
      await Promise.all([
        supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(teacherId)}`),
        supabaseRequest(`yearly_acr?teacher_id=eq.${encodeURIComponent(teacherId)}&order=year_num.asc`),
        supabaseRequest(`course_marks?teacher_id=eq.${encodeURIComponent(teacherId)}`),
        supabaseRequest(`committee_eval?teacher_id=eq.${encodeURIComponent(teacherId)}`),
        supabaseRequest(`bonus_penalty?teacher_id=eq.${encodeURIComponent(teacherId)}`),
        supabaseRequest('system_settings'),
        supabaseRequest('committee_groups?select=*'),
        supabaseRequest(`committee_evaluations_new?evaluated_id=eq.${encodeURIComponent(teacherId)}`)
      ]);

    const settings = {};
    if (Array.isArray(settingsRaw)) settingsRaw.forEach(s => { settings[s.key] = s.value; });

    const report = {
      profile: (Array.isArray(profile) && profile.length) ? profile[0] : {},
      yearlyData: Array.isArray(acrYears) ? acrYears : [],
      courses: Array.isArray(courses) ? courses : [],
      committee: (Array.isArray(committeeOld) && committeeOld.length)
        ? committeeOld[0]
        : { input_1: 0, input_2: 0, input_3: 0, input_4: 0 },
      bonusPenalty: Array.isArray(bonusPenalty) ? bonusPenalty : [],
      summary: { acrScore: 0, petScore: 0, courseScore: 0, commScore: 0, bonusTotal: 0, penaltyTotal: 0, finalTotal: 0 }
    };

    // A. ACR (60%) & PET (10%)
    let totalAcrMks = 0, totalPetMks = 0, activeYears = 0;
    report.yearlyData.forEach(yr => {
      if (!yr.is_exempt) {
        activeYears++;
        totalAcrMks += parseFloat(yr.io_marks || 0) + parseFloat(yr.rv_marks || 0) + parseFloat(yr.rp_marks || 0);
        totalPetMks += parseFloat(yr.pet_marks || 0);
      }
    });
    if (activeYears > 0) {
      report.summary.acrScore = (totalAcrMks / activeYears / 100) * 60;
      report.summary.petScore  = (totalPetMks / activeYears / 10) * 10;
    }

    // B. Courses (28%)
    report.courses.forEach(c => {
      report.summary.courseScore += (parseFloat(c.obtained_marks || 0) / parseFloat(c.full_marks || 100)) * parseFloat(c.weight_allotted || 0);
    });

    // C. New Committee Calculation (2%)
    const threshold = parseInt(settings.committee_threshold || 2);
    const weights   = settings.committee_weights || { member_eval: 20, chairman_eval: 30, admin_eval: 50 };
    const committeeScores = [];

    if (Array.isArray(committeeGroups) && Array.isArray(evaluations)) {
      committeeGroups.forEach(group => {
        const members = group.members_list || [];
        if (!members.some(m => m.user_id === teacherId)) return;

        const groupEvals  = evaluations.filter(e => e.committee_id === group.id);
        const memberAvg   = avg(groupEvals.filter(e => e.evaluator_role === 'member'));
        const chairAvg    = avg(groupEvals.filter(e => e.evaluator_role === 'chairman'));
        const adminEvals  = groupEvals.filter(e => ['Principal', 'VP', 'HR'].includes(e.evaluator_role));
        const adminMark   = parseFloat(
          (adminEvals.find(e => e.evaluator_role === 'Principal') ||
           adminEvals.find(e => e.evaluator_role === 'VP') ||
           adminEvals.find(e => e.evaluator_role === 'HR') ||
           { marks: 0 }
          ).marks || 0
        );

        const committeeTotal =
          (memberAvg * 20) * (weights.member_eval   / 100) +
          (chairAvg  * 20) * (weights.chairman_eval  / 100) +
          adminMark        * (weights.admin_eval     / 100);
        committeeScores.push(committeeTotal);
      });
    }

    if (committeeScores.length > 0) {
      const raw = committeeScores.length <= threshold
        ? committeeScores.reduce((s, v) => s + v, 0)
        : committeeScores.reduce((s, v) => s + v, 0) / committeeScores.length;
      report.summary.commScore   = (raw / 100) * 2;
      report.committeeScores     = committeeScores;
    }

    // D. Bonus & Penalty
    report.bonusPenalty.forEach(bp => {
      if (bp.type === 'Bonus')   report.summary.bonusTotal   += parseFloat(bp.amount || 0);
      if (bp.type === 'Penalty') report.summary.penaltyTotal += parseFloat(bp.amount || 0);
    });

    report.summary.finalTotal =
      report.summary.acrScore + report.summary.petScore +
      report.summary.courseScore + report.summary.commScore +
      report.summary.bonusTotal - report.summary.penaltyTotal;

    return report;
  },

  // ── SYSTEM SETTINGS ─────────────────────────────────────────────────────────

  async getSystemSettings() {
    const res = await supabaseRequest('system_settings');
    const settings = {};
    if (Array.isArray(res)) res.forEach(s => { settings[s.key] = s.value; });
    delete settings.ai_provider_keys; // server-side only
    Object.keys(settings).filter(k => k.startsWith('staff_sheet_') || k === 'class_teacher_sheet').forEach(k => delete settings[k]);
    delete settings.hr_committee;     // read through getHrCommittee / getMyHrAreas only
    delete settings.payment_gateway;  // holds the SSLCommerz store password: Payment Gateway screen only
    return settings;
  },

  // ── PAYMENT GATEWAY: SSLCommerz (Super Admin only) ──
  async getPaymentGateway() {
    return { result: 'success', settings: publicView(await getGateway()), urls: returnUrls() };
  },

  async savePaymentGateway([, d]) {
    const old = await getGateway();
    const r = cleanGatewayInput(d, old);
    if (r.error) return { result: 'error', message: r.error };
    const u = await saveGateway(r.value);
    if (u && u.error) return { result: 'error', message: 'Could not save.' };
    return { result: 'success', settings: publicView(r.value) };
  },

  // Payments between two dates (Dhaka time): totals, what needs a look, and every payment with who paid and the bank reference.
  async getPaymentReport([, d]) {
    d = d || {};
    const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
    const from = day(d.from), to = day(d.to);
    if (!from || !to || to < from) return { result: 'error', message: 'Choose a start and an end date.' };
    if ((Date.parse(to) - Date.parse(from)) / 864e5 > 400) return { result: 'error', message: 'Choose a range of at most 400 days.' };
    try {
      const r = await paymentReport(new Date(Date.parse(from + 'T00:00:00+06:00')).toISOString(), new Date(Date.parse(to + 'T00:00:00+06:00') + 864e5).toISOString());
      return { result: 'success', ...r };
    } catch (e) { console.error('[pay report]', e && e.message); return { result: 'error', message: 'Could not load the payments.' }; }
  },

  // "Check now": asks SSLCommerz about every payment that has not ended (the background check does the same every two minutes).
  async runPaymentCheck() {
    const r = await sweepPayments({ limit: 60, force: true });
    return r.ok ? { result: 'success', ...r } : { result: 'error', message: r.message || 'Could not check.' };
  },

  // Opens a payment page for 10 BDT with the saved store, to prove the Store ID and password are accepted. Nobody is sent there and nothing is charged.
  async testPaymentGateway() {
    const g = await getGateway();
    const r = await openSession(g, { tranId: 'TEST' + Date.now().toString(36).toUpperCase(), amount: 10, name: 'Connection test', phone: '01700000000', productName: 'Connection test' });
    if (!r.ok) return { result: 'error', message: r.error };
    return { result: 'success', mode: g.mode, host: HOSTS[g.mode === 'live' ? 'live' : 'sandbox'] };
  },

  // ── SMS GATEWAY (Super Admin only) ──

  async getSmsGateway() {
    const s = await getSmsSettings();
    return { result: 'success', settings: { url: s.url || '', method: String(s.method || 'GET').toUpperCase(), headers: s.headers || {}, bodyTemplate: s.bodyTemplate || '', messageTemplate: s.messageTemplate || '', resetTemplate: s.resetTemplate || DEFAULT_RESET_TEXT, phoneFormat: s.phoneFormat === 'intl' ? 'intl' : 'local', successMatch: s.successMatch || '', costPerSms: Number(s.costPerSms) > 0 ? Number(s.costPerSms) : 0, limits: _cleanLimits(s.limits) } };
  },

  async saveSmsGateway([, d]) {
    d = d || {};
    const url = String(d.url || '').trim();
    if (url && !/^https?:\/\//i.test(url)) return { result: 'error', message: 'The gateway address must start with http:// or https://' };
    if (url.length > 2000) return { result: 'error', message: 'The gateway address is too long.' };
    let headers = d.headers;
    if (typeof headers === 'string') { try { headers = headers.trim() ? JSON.parse(headers) : {}; } catch { return { result: 'error', message: 'Headers must be JSON, for example {"Authorization":"Bearer KEY"}.' }; } }
    if (!headers || typeof headers !== 'object' || Array.isArray(headers)) headers = {};
    const clean = {};
    for (const [k, v] of Object.entries(headers)) if (/^[\w-]{1,60}$/.test(k) && typeof v === 'string' && v.length <= 500) clean[k] = v;
    const old = await getSmsSettings();
    const value = {
      ...old, url,
      method: String(d.method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET',
      headers: clean,
      bodyTemplate: String(d.bodyTemplate || '').slice(0, 4000),
      messageTemplate: String(d.messageTemplate || '').slice(0, 300),
      resetTemplate: String(d.resetTemplate || '').slice(0, 300) || DEFAULT_RESET_TEXT,
      phoneFormat: d.phoneFormat === 'intl' ? 'intl' : 'local',
      successMatch: String(d.successMatch || '').trim().slice(0, 100),
      costPerSms: Math.min(1000, Math.max(0, Math.round((Number(d.costPerSms) || 0) * 10000) / 10000)),
      limits: _cleanLimits(d.limits),
    };
    await saveSmsSettings(value);
    return { result: 'success' };
  },

  async testSmsGateway([callerId, d]) {
    const code = String(_randomInt(100000, 1000000));
    const r = await sendSms(String((d && d.phone) || ''), await resetMessage(code), { otp: code, purpose: 'Test message', who: await _whoIs(callerId) });
    return r.ok ? { result: 'success' } : { result: 'error', message: r.error };
  },

  // Sent messages between two dates (Dhaka time), with the number of SMS parts and the cost at the price set in the gateway.
  async getSmsLog([, d]) {
    d = d || {};
    const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
    const from = day(d.from), to = day(d.to);
    if (!from || !to || to < from) return { result: 'error', message: 'Choose a start and an end date.' };
    if ((Date.parse(to) - Date.parse(from)) / 864e5 > 400) return { result: 'error', message: 'Choose a range of at most 400 days.' };
    const end = new Date(Date.parse(to + 'T00:00:00+06:00') + 864e5).toISOString();
    let rows;
    try { rows = await smsHistory(new Date(Date.parse(from + 'T00:00:00+06:00')).toISOString(), end); }
    catch (e) { return { result: 'error', message: 'The SMS history is not ready yet. Ask for the SMS history database step to be applied.' }; }
    const settings = await getSmsSettings().catch(() => ({}));
    const rate = Number(settings.costPerSms) > 0 ? Number(settings.costPerSms) : 0;
    const dhakaDay = iso => new Date(Date.parse(iso) + 6 * 3600e3).toISOString().slice(0, 10);
    const sum = list => ({ messages: list.length, sent: list.filter(r => r.ok).length, failed: list.filter(r => !r.ok).length, parts: list.filter(r => r.ok).reduce((n, r) => n + r.parts, 0) });
    const withCost = o => ({ ...o, cost: Math.round(o.parts * rate * 100) / 100 });
    const group = keyOf => { const m = new Map(); for (const r of rows) { const k = keyOf(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
    return {
      result: 'success', rate, truncated: rows.length >= 5000,
      totals: withCost(sum(rows)),
      byPurpose: [...group(r => r.purpose || 'Other')].map(([k, l]) => ({ name: k, ...withCost(sum(l)) })).sort((a, b) => b.messages - a.messages),
      byDay: [...group(r => dhakaDay(r.at))].map(([k, l]) => ({ day: k, ...withCost(sum(l)) })).sort((a, b) => (a.day < b.day ? 1 : -1)),
      rows: rows.slice(0, 300),
    };
  },

  // The two functions below are open to people who cannot sign in. They say the same thing whether or not the ID exists.
  async requestPasswordOtp([idOrEmail]) {
    const generic = { success: true, message: 'If this ID has a registered mobile number, a code has been sent to it.' };
    const clean = String(idOrEmail || '').trim();
    if (!clean || /[,()"\\&#*]/.test(clean) || clean.length > 120) return generic;
    const now = Date.now();
    while (_otpAsk.length && now - _otpAsk[0] > 3600e3) _otpAsk.shift();
    const s = await getSmsSettings().catch(() => ({}));
    const lim = _cleanLimits(s.limits);
    if ((lim.portalPerMinute && _within(_otpAsk, 60e3, now) >= lim.portalPerMinute) || (lim.portalPerHour && _otpAsk.length >= lim.portalPerHour)) return { success: false, message: 'Too many requests right now. Please try again later.' };
    const rows = await supabaseRequest(`app_users?or=(user_id.eq.${encodeURIComponent(clean)},email.eq.${encodeURIComponent(clean)})&select=user_id,phone`);
    const user = Array.isArray(rows) && rows[0];
    if (!user) return generic;
    const mine = (_otpLog.get(user.user_id) || []).filter(x => now - x < 3600e3);
    if (lim.userPerMinute && _within(mine, 60e3, now) >= lim.userPerMinute) return { success: false, message: 'A code was sent a moment ago. Please wait a minute before asking again.' };
    if (lim.userPerHour && mine.length >= lim.userPerHour) return { success: false, message: 'Too many codes asked for this ID. Please try again later.' };
    const phone = await _phoneOf(user);
    const to = normalizePhone(phone, s.phoneFormat === 'intl' ? 'intl' : 'local');
    if (!s.url) return { success: false, message: 'Password reset by SMS is not set up yet. Please ask an Admin.' };
    if (!to) return generic;
    const code = String(_randomInt(100000, 1000000));
    const salt = _randomBytes(8).toString('hex');
    const sent = await sendSms(to, await resetMessage(code), { otp: code, purpose: 'Password reset', who: await _whoIs(user.user_id) });
    if (!sent.ok) return { success: false, message: 'The code could not be sent. Please try again later or ask an Admin.' };
    _otpAsk.push(now);
    mine.push(now);
    _otpLog.set(user.user_id, mine);
    _otps.set(user.user_id, { salt, hash: _otpHash(salt, code), exp: now + 10 * 60e3, tries: 0 });
    return { ...generic, hint: maskPhone(to) };
  },

  async resetPasswordWithOtp([idOrEmail, otp, newPassword]) {
    const bad = { success: false, message: 'That code is wrong or has expired.' };
    const clean = String(idOrEmail || '').trim();
    const pass = String(newPassword || '').trim();
    if (pass.length < 6 || pass.length > 64) return { success: false, message: 'The new password must be 6 to 64 characters.' };
    if (!clean || /[,()"\\&#*]/.test(clean) || clean.length > 120) return bad;
    const rows = await supabaseRequest(`app_users?or=(user_id.eq.${encodeURIComponent(clean)},email.eq.${encodeURIComponent(clean)})&select=user_id`);
    const user = Array.isArray(rows) && rows[0];
    const rec = user && _otps.get(user.user_id);
    if (!rec || Date.now() > rec.exp) return bad;
    if (rec.tries >= 5) { _otps.delete(user.user_id); return bad; }
    rec.tries++;
    const mine = _otpHash(rec.salt, String(otp || '').replace(/\D/g, ''));
    if (!_timingSafeEqual(mine, rec.hash)) return bad;
    const result = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(user.user_id)}`, 'patch', { password: pass });
    if (result && result.error) return { success: false, message: 'The password could not be changed. Please try again.' };
    _otps.delete(user.user_id);
    return { success: true, message: 'Your password has been changed. You can sign in now.' };
  },

  // ── HR ADMIN (see _HR_ADMIN_READ / _HR_ADMIN_WRITE in _execRefusal) ──
  async hrTemplate() { return { result: 'success', fields: _HR_TEMPLATE }; },

  async hrListCirculars() {
    const [list, apps] = await Promise.all([
      supabaseRequest('hr_circulars?select=id,title,post_name,deadline,status,fee,created_at&order=created_at.desc&limit=200'),
      supabaseRequest('hr_applications?select=circular_id,status,payment_state&limit=20000'),
    ]);
    if (!Array.isArray(list)) return { result: 'error', message: 'Could not load the circulars.' };
    const n = {};
    for (const a of Array.isArray(apps) ? apps : []) {
      const o = n[a.circular_id] = n[a.circular_id] || { total: 0, new: 0, due: 0, by: {} };
      o.total++; if (a.status === 'submitted') o.new++; if (a.payment_state === 'due') o.due++;
      o.by[a.status] = (o.by[a.status] || 0) + 1;
    }
    return { result: 'success', circulars: list.map(c => ({ ...c, applications: (n[c.id] || { total: 0 }).total, unreviewed: (n[c.id] || { new: 0 }).new, fees_due: (n[c.id] || { due: 0 }).due, by_status: (n[c.id] || { by: {} }).by })) };
  },

  async hrGetCircular([, id]) {
    const rows = await supabaseRequest(`hr_circulars?id=eq.${encodeURIComponent(String(id || ''))}&select=*`);
    return Array.isArray(rows) && rows[0] ? { result: 'success', circular: rows[0] } : { result: 'error', message: 'Circular not found.' };
  },

  async hrSaveCircular([callerId, d]) {
    d = d || {};
    const title = String(d.title || '').trim().slice(0, 200);
    if (!title) return { result: 'error', message: 'Give the circular a title.' };
    const fields = _hrCleanFields(d.fields);
    const status = ['draft', 'open', 'closed'].includes(d.status) ? d.status : 'draft';
    if (status === 'open' && !fields.some(f => f.type !== 'heading')) return { result: 'error', message: 'Add at least one question to the form before opening it.' };
    const deadline = /^\d{4}-\d{2}-\d{2}$/.test(String(d.deadline || '')) ? d.deadline : null;
    const fee = Math.min(100000, Math.max(0, Math.round((Number(d.fee) || 0) * 100) / 100));
    if (status === 'open' && fee > 0 && !(await getGateway()).enabled) return { result: 'error', message: 'This circular has a fee. Switch payments on in Administration → Payment Gateway first.' };
    const row = { title, post_name: String(d.post_name || '').trim().slice(0, 200), description: String(d.description || '').trim().slice(0, 4000), deadline, fee, status, fields, updated_at: new Date().toISOString() };
    const id = String(d.id || '');
    const res = id
      ? await supabaseRequest(`hr_circulars?id=eq.${encodeURIComponent(id)}`, 'patch', row)
      : await supabaseRequest('hr_circulars', 'post', { ...row, created_by: String(callerId || '') });
    if (!Array.isArray(res) || !res[0]) return { result: 'error', message: 'Could not save the circular.' };
    return { result: 'success', circular: res[0] };
  },

  async hrSetCircularStatus([, id, status]) {
    if (!['draft', 'open', 'closed'].includes(status)) return { result: 'error', message: 'Unknown status.' };
    const cur = await supabaseRequest(`hr_circulars?id=eq.${encodeURIComponent(String(id || ''))}&select=fields,fee`);
    if (!Array.isArray(cur) || !cur[0]) return { result: 'error', message: 'Circular not found.' };
    if (status === 'open' && Number(cur[0].fee) > 0 && !(await getGateway()).enabled) return { result: 'error', message: 'This circular has a fee. Switch payments on in Administration → Payment Gateway first.' };
    if (status === 'open' && !(cur[0].fields || []).some(f => f.type !== 'heading')) return { result: 'error', message: 'Add at least one question to the form before opening it.' };
    const res = await supabaseRequest(`hr_circulars?id=eq.${encodeURIComponent(String(id))}`, 'patch', { status, updated_at: new Date().toISOString() });
    return Array.isArray(res) ? { result: 'success' } : { result: 'error', message: 'Could not change the status.' };
  },

  async hrDeleteCircular([, id]) {
    const sid = encodeURIComponent(String(id || ''));
    const apps = await supabaseRequest(`hr_applications?circular_id=eq.${sid}&select=id&limit=1`);
    if (Array.isArray(apps) && apps.length) return { result: 'error', message: 'This circular has applications. Close it instead of deleting it.' };
    const res = await supabaseRequest(`hr_circulars?id=eq.${sid}`, 'delete');
    return res && res.error ? { result: 'error', message: 'Could not delete.' } : { result: 'success' };
  },

  // Short-lived links to applicants' photos and signatures (paths look like 01712345678/photo-xxxx.jpg).
  async hrFileUrls([, paths]) {
    const ok = (Array.isArray(paths) ? paths : []).filter(p => typeof p === 'string' && FILE_PATH.test(p)).slice(0, 40);
    return { result: 'success', urls: await signedUrls(ok) };
  },

  async hrListApplications([, id]) {
    const rows = await supabaseRequest(`hr_applications?circular_id=eq.${encodeURIComponent(String(id || ''))}&select=*&order=created_at.asc&limit=5000`);
    if (!Array.isArray(rows)) return { result: 'error', message: 'Could not load the applications.' };
    // the name the applicant gave when making their account
    const phones = [...new Set(rows.map(r => r.phone))];
    const accts = phones.length ? await supabaseRequest(`hr_applicants?phone=in.(${phones.map(encodeURIComponent).join(',')})&select=phone,name`) : [];
    const nameBy = Object.fromEntries((Array.isArray(accts) ? accts : []).map(a => [a.phone, a.name]));
    const pays = await paymentsFor(rows.map(r => r.id)).catch(() => ({}));
    return { result: 'success', applications: rows.map(r => ({ ...r, applicant_name: nameBy[r.phone] || '', payment: pays[r.id] || null })) };
  },

  async hrSetApplication([, id, d]) {
    const patch = { updated_at: new Date().toISOString() };
    const appId = encodeURIComponent(String(id || ''));
    const before = d && d.status ? await supabaseRequest(`hr_applications?id=eq.${appId}&select=status`) : null;
    if (d && ['submitted', 'shortlisted', 'interview', 'selected', 'rejected'].includes(d.status)) patch.status = d.status;
    if (d && typeof d.note === 'string') patch.note = d.note.trim().slice(0, 1000);
    const res = await supabaseRequest(`hr_applications?id=eq.${encodeURIComponent(String(id || ''))}`, 'patch', patch);
    if (Array.isArray(res) && res[0] && patch.status && Array.isArray(before) && before[0] && before[0].status !== patch.status) await addEvent(res[0].id, 'status', 'Your application status is now: ' + statusText(patch.status) + '.');
    return Array.isArray(res) && res[0] ? { result: 'success', application: res[0] } : { result: 'error', message: 'Could not save.' };
  },

  // HR asks an applicant who sent the form before the fee existed (or whose fee was waived) to pay, or takes the request back.
  // 'request' needs a fee on the circular and the gateway switched on; 'cancel' is refused once any payment has gone through.
  async hrSetPayment([, id, action]) {
    const appId = encodeURIComponent(String(id || ''));
    const apps = await supabaseRequest(`hr_applications?id=eq.${appId}&select=id,circular_id,payment_state`);
    const a = Array.isArray(apps) && apps[0];
    if (!a) return { result: 'error', message: 'Application not found.' };
    if (a.payment_state === 'paid') return { result: 'error', message: 'The fee is already paid.' };
    if (action === 'request') {
      if (a.payment_state === 'due') return { result: 'success', payment_state: 'due' };
      const c = await supabaseRequest(`hr_circulars?id=eq.${encodeURIComponent(a.circular_id)}&select=fee`);
      const fee = Number(Array.isArray(c) && c[0] && c[0].fee) || 0;
      if (!(fee > 0)) return { result: 'error', message: 'This circular has no application fee. Set one in Edit first.' };
      const g = await getGateway();
      if (!g || !g.enabled || !g.storeId || !g.storePasswd) return { result: 'error', message: 'Switch the payment gateway on in Administration first.' };
      const res = await supabaseRequest(`hr_applications?id=eq.${appId}&payment_state=eq.none`, 'patch', { payment_state: 'due', updated_at: new Date().toISOString() });
      if (!(Array.isArray(res) && res[0])) return { result: 'error', message: 'Could not save.' };
      await addEvent(a.id, 'payment', 'Please pay the application fee of Tk ' + fee + '. Open My applications and press Pay.');
      return { result: 'success', payment_state: 'due' };
    }
    if (action === 'cancel') {
      if (a.payment_state !== 'due') return { result: 'success', payment_state: a.payment_state };
      const open = await supabaseRequest(`hr_payments?application_id=eq.${appId}&status=in.(created,pending)&select=id&limit=1`);
      if (Array.isArray(open) && open.length) return { result: 'error', message: 'A payment is in progress. Wait for it to finish, or use Check now in the payment report.' };
      const res = await supabaseRequest(`hr_applications?id=eq.${appId}&payment_state=eq.due`, 'patch', { payment_state: 'none', updated_at: new Date().toISOString() });
      if (!(Array.isArray(res) && res[0])) return { result: 'error', message: 'Could not save.' };
      await addEvent(a.id, 'payment', 'The application fee is no longer needed for this application.');
      return { result: 'success', payment_state: 'none' };
    }
    return { result: 'error', message: 'Unknown action.' };
  },

  // ── HR COMMITTEE (Admin only: see _HR_ONLY / _execRefusal) ──
  async getHrCommittee() {
    const members = await _hrMembers();
    const ids = members.map(m => String(m.user_id));
    const [profiles, groups] = await Promise.all([
      ids.length ? supabaseRequest(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name,designation`) : [],
      supabaseRequest('committee_groups?select=id,committee_name,sub_committee,members_list,status&order=committee_name.asc'),
    ]);
    const byId = {};
    (Array.isArray(profiles) ? profiles : []).forEach(p => { byId[p.teacher_id] = p; });
    return {
      result: 'success', areas: _HR_AREAS,
      members: members.map(m => ({ user_id: String(m.user_id), name: (byId[m.user_id] && byId[m.user_id].full_name) || String(m.user_id), designation: (byId[m.user_id] && byId[m.user_id].designation) || '', areas: _cleanHrAreas(m.areas) })),
      committees: (Array.isArray(groups) ? groups : []).filter(g => g.status !== 'archived' && g.status !== 'closed').map(g => ({ id: g.id, name: g.committee_name, sub: g.sub_committee || '', count: Array.isArray(g.members_list) ? g.members_list.length : 0 })),
    };
  },

  async saveHrCommitteeMember([, d]) {
    const uid = String((d && d.user_id) || '').trim();
    if (!/^[\w.-]{1,40}$/.test(uid)) return { result: 'error', message: 'Pick a staff member.' };
    const known = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(uid)}&select=user_id`);
    if (!Array.isArray(known) || !known[0]) return { result: 'error', message: 'That person has no portal account.' };
    const members = await _hrMembers();
    const areas = _cleanHrAreas(d.areas);
    const at = members.findIndex(m => String(m.user_id) === uid);
    if (at >= 0) members[at] = { ...members[at], areas }; else members.push({ user_id: uid, areas, added_at: new Date().toISOString() });
    await _saveSetting('hr_committee', { members });
    if (Object.values(areas).some(l => l !== 'none')) await _grantSystemView(uid);
    return { result: 'success' };
  },

  async removeHrCommitteeMember([, d]) {
    const uid = String((d && d.user_id) || '').trim();
    const members = (await _hrMembers()).filter(m => String(m.user_id) !== uid);
    await _saveSetting('hr_committee', { members });
    return { result: 'success' };
  },

  // Adds everyone on one or more existing committees as HR members (with no permission yet; the Admin sets those per person).
  async pullHrCommitteeMembers([, d]) {
    const ids = (Array.isArray(d && d.committee_ids) ? d.committee_ids : []).map(i => parseInt(i, 10)).filter(Boolean);
    if (!ids.length) return { result: 'error', message: 'Pick a committee first.' };
    const groups = await supabaseRequest(`committee_groups?id=in.(${ids.join(',')})&select=members_list`);
    const want = new Set();
    (Array.isArray(groups) ? groups : []).forEach(g => (Array.isArray(g.members_list) ? g.members_list : []).forEach(m => { if (m && /^[\w.-]{1,40}$/.test(String(m.user_id || ''))) want.add(String(m.user_id)); }));
    if (!want.size) return { result: 'error', message: 'That committee has no members to add.' };
    const accounts = await supabaseRequest(`app_users?user_id=in.(${[...want].map(encodeURIComponent).join(',')})&select=user_id`);
    const real = new Set((Array.isArray(accounts) ? accounts : []).map(a => String(a.user_id)));
    const members = await _hrMembers();
    const have = new Set(members.map(m => String(m.user_id)));
    let added = 0;
    for (const uid of want) if (real.has(uid) && !have.has(uid)) { members.push({ user_id: uid, areas: _hrNone(), added_at: new Date().toISOString() }); added++; }
    if (added) await _saveSetting('hr_committee', { members });
    return { result: 'success', added, skipped: want.size - added };
  },

  // What the signed-in person may do as an HR committee member (their own row only).
  async getMyHrAreas([callerId]) {
    return { result: 'success', areas: await _hrAreasOf(callerId) };
  },

  // ── ROLE ACCESS (Super Admin only: see _SUPER_ONLY / _execRefusal) ──
  async getRoleAccess() {
    const { perms, custom } = await _roleSettings();
    return { result: 'success', role_permissions: perms, custom_roles: custom, built_in: _BUILTIN_ROLES };
  },

  async saveRoleAccess([, d]) {
    const role = String((d && d.role) || '').trim();
    const { perms, custom } = await _roleSettings();
    if (!_BUILTIN_ROLES.includes(role) && !custom.some(c => c && c.name === role)) return { result: 'error', message: 'Unknown role.' };
    const levels = _cleanLevels(d && d.levels);
    if (!Object.keys(levels).length) return { result: 'error', message: 'Nothing to save.' };
    perms[role] = { ...(perms[role] || {}), ...levels };
    await _saveSetting('role_permissions', perms);
    return { result: 'success', role_permissions: perms };
  },

  async createCustomRole([callerId, d]) {
    const name = String((d && d.name) || '').trim().replace(/\s+/g, ' ');
    if (!_ROLE_NAME.test(name)) return { result: 'error', message: 'Give the role a name of 2 to 40 letters, numbers or spaces.' };
    const { perms, custom } = await _roleSettings();
    if ([..._BUILTIN_ROLES, ...custom.map(c => c && c.name)].some(n => String(n).toLowerCase() === name.toLowerCase())) return { result: 'error', message: 'A role with this name already exists.' };
    custom.push({ name, created_at: new Date().toISOString(), created_by: String(callerId || '') });
    const levels = _cleanLevels(d && d.levels);
    if (Object.keys(levels).length) perms[name] = levels;
    await _saveSetting('custom_roles', custom);
    if (perms[name]) await _saveSetting('role_permissions', perms);
    return { result: 'success', custom_roles: custom, role_permissions: perms };
  },

  async deleteCustomRole([, d]) {
    const name = String((d && d.name) || '').trim();
    const { perms, custom } = await _roleSettings();
    if (!custom.some(c => c && c.name === name)) return { result: 'error', message: 'Only a custom role can be deleted.' };
    const users = await supabaseRequest(`app_users?role=ilike.*${encodeURIComponent(name)}*&select=user_id,role`);
    const holders = (Array.isArray(users) ? users : []).filter(u => String(u.role || '').split(',').map(r => r.trim()).includes(name));
    if (holders.length) return { result: 'error', message: `${holders.length} account${holders.length === 1 ? ' still has' : 's still have'} this role. Take it off first.` };
    delete perms[name];
    const rest = custom.filter(c => c && c.name !== name);
    await _saveSetting('custom_roles', rest);
    await _saveSetting('role_permissions', perms);
    return { result: 'success', custom_roles: rest, role_permissions: perms };
  },

  // The only setting the sign-in screen needs; safe to answer before anyone signs in.
  async getLoginTheme() {
    const res = await supabaseRequest('system_settings?key=eq.theme_gradient&select=value');
    return { theme_gradient: Array.isArray(res) && res[0] ? res[0].value : null };
  },

  async updateSystemSettings([data]) {
    const payloads = Object.entries(data).map(([key, value]) => ({ key, value }));
    return supabaseRequest('system_settings?on_conflict=key', 'post', payloads);
  },

  // ── CALENDAR (Part 20) ──────────────────────────────────────────────────────
  // One new table (calendar_events) for the two sources with nowhere else to
  // live — manual entries + holidays. Diary due-dates and dated announcements
  // are never copied in here; they're resolved live from their own tables on
  // every read, same "resolve live, don't cache stale copies" discipline the
  // Admission scan-resolution (Part 15) already established. Exam dates are a
  // separate action (getExamCalendarEvents, student-admin/route.js) since
  // exam.exams lives in a different Postgres schema this file has no helper
  // for — the frontend calls both and merges client-side.

  async getCalendarEvents([callerId, { from_date, to_date }]) {
    await _ensureGoogleHolidaysFresh(callerId);
    const from = from_date, to = to_date;
    if (![from, to].every(v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')))) throw new Error('Bad date range.');
    const [manual, homework, announcements, caller] = await Promise.all([
      supabaseRequest(`calendar_events?or=(and(event_date.gte.${from},event_date.lte.${to}),and(end_date.gte.${from},event_date.lte.${to}))&order=event_date.asc`),
      supabaseRequest(`student_diary_entries?due_date=gte.${encodeURIComponent(from)}&due_date=lte.${encodeURIComponent(to)}&entry_type=eq.homework&select=id,subject,message,due_date,audience`),
      fetch(`${process.env.SUPABASE_URL}/rest/v1/announcements?event_date=gte.${encodeURIComponent(from)}&event_date=lte.${encodeURIComponent(to)}&active=eq.true&select=id,title,body,announcement_type,event_date`, {
        headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}` },
      }).then(r => r.ok ? r.json() : []).catch(() => []),
      supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerId)}&select=role`),
    ]);
    const roles = String((Array.isArray(caller) && caller[0] && caller[0].role) || '').split(',').map(r => r.trim());
    // by account id only: the same shortname can be two different people in school and college
    const taught = await supabaseRequest(`routine_slots?teacher_ids=cs.{${encodeURIComponent(String(callerId).replace(/[(),{}"]/g, ''))}}&select=section&limit=1000`).catch(() => []);
    const mySections = _rs.calendarSections(roles, (Array.isArray(taught) ? taught : []).map(r => r.section));
    const forMe = e => !mySections || !(e.audience && Array.isArray(e.audience.sections)) || e.audience.sections.some(k => mySections.has(k));

    const events = [];
    (Array.isArray(manual) ? manual : []).filter(forMe).forEach(e => events.push({
      id: `manual:${e.id}`, title: e.title, description: e.description, date: e.event_date, end_date: e.end_date,
      type: e.event_type, source: 'manual', color: e.color, ref: e.id, is_observance: !!e.is_observance,
      sections: e.audience && Array.isArray(e.audience.sections) ? e.audience.sections : null,
    }));
    (Array.isArray(homework) ? homework : []).forEach(e => events.push({
      id: `homework:${e.id}`, title: e.subject || 'Homework', description: e.message, date: e.due_date, end_date: null,
      type: 'homework', source: 'diary', ref: e.id,
    }));
    (Array.isArray(announcements) ? announcements : []).forEach(e => events.push({
      id: `announcement:${e.id}`, title: e.title, description: e.body, date: e.event_date, end_date: null,
      type: 'announcement', source: 'announcement', ref: e.id,
    }));

    // Birthdays: never stored, computed live, and only ever shown to the
    // student's own class teacher or Admin/VP/Cord -- a schoolwide broadcast
    // of every student's birthdate would be a real privacy regression.
    const isBroad = roles.some(r => ['Admin', 'Cord', 'VP', 'Principal'].includes(r));
    let myClassKeys = null;
    if (!isBroad) {
      const assignments = await _getClassTeacherAssignments();
      myClassKeys = new Set(assignments
        .filter(a => a.resolvedUserId === callerId)
        .map(a => `${CLASS_TEACHER_NAME_TO_STUDENT_CLASS[a.className] || a.className}||${CLASS_TEACHER_SECTION_ALIASES[a.section] || a.section}`));
    }
    if (isBroad || (myClassKeys && myClassKeys.size)) {
      const students = await _birthdayStudents();
      students.forEach(s => {
        if (!s.date_of_birth) return;
        if (!isBroad && !myClassKeys.has(`${s.class}||${s.section}`)) return;
        const md = s.date_of_birth.slice(5); // 'MM-DD'
        // Walk each day in [from,to] (always a short range -- the Dashboard/
        // Calendar only ever asks for a couple of weeks at a time) looking
        // for a month-day match, so a birthday surfaces on its real date
        // every year regardless of which year date_of_birth itself stores.
        for (let d = new Date(from); d <= new Date(to); d.setDate(d.getDate() + 1)) {
          if (d.toISOString().slice(5, 10) === md) {
            events.push({
              id: `birthday:${s.student_id}:${d.toISOString().slice(0, 10)}`,
              title: `${s.student_name}'s Birthday`, description: `${s.class}${s.section ? '/' + s.section : ''}`,
              date: d.toISOString().slice(0, 10), end_date: null, type: 'birthday', source: 'birthday', ref: s.student_id,
            });
            break;
          }
        }
      });
    }

    events.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    return { result: 'success', events };
  },

  // event_type 'holiday'/'exam'/'other' or a schoolwide audience ({mode:'all'})
  // is Admin/VP/Cord-only; a Class Teacher may additionally create a
  // 'programme' event scoped to their OWN class/section — re-derived and
  // verified from _getClassTeacherAssignments(), never trusted from the
  // client, same discipline createDiaryEntry/assignStudentToClub already use.
  async saveCalendarEvent([callerId, payload]) {
    const isAdmin = await _isCordOrAdmin(callerId);
    const audience = payload.audience || { mode: 'all' };
    if (!isAdmin) {
      if (payload.event_type !== 'programme' || audience.mode === 'all') {
        return { result: 'error', message: 'Only Admin/VP/Cord can create this kind of event.' };
      }
      const assignments = await _getClassTeacherAssignments();
      const ownsClass = assignments.some(a => a.resolvedUserId === callerId &&
        (CLASS_TEACHER_NAME_TO_STUDENT_CLASS[a.className] || a.className) === audience.class &&
        (!audience.section || (CLASS_TEACHER_SECTION_ALIASES[a.section] || a.section) === audience.section));
      if (!ownsClass) return { result: 'error', message: 'You can only create events for your own class.' };
    }
    if (!payload.title || !payload.event_date) return { result: 'error', message: 'Title and date are required.' };
    const row = {
      title: payload.title, description: payload.description || null,
      event_date: payload.event_date, end_date: payload.end_date || null,
      event_type: payload.event_type || 'programme', audience, source: 'manual',
      color: payload.color || null, created_by: callerId,
    };
    if (payload.id) { delete row.source; delete row.created_by; if (!payload.audience) delete row.audience; }   // an edit keeps who made the event and where it came from
    const res = payload.id
      ? await supabaseRequest(`calendar_events?id=eq.${encodeURIComponent(payload.id)}`, 'patch', row)
      : await supabaseRequest('calendar_events', 'post', row);
    if (res?.error) return { result: 'error', message: res.details || res.error };
    return { result: 'success', event: Array.isArray(res) ? res[0] : res };
  },

  async deleteCalendarEvent([callerId, id]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin/VP/Cord only.' };
    await supabaseRequest(`calendar_events?id=eq.${encodeURIComponent(id)}`, 'delete');
    return { result: 'success' };
  },

  // Every saved event of one section (or all), for the Manage tab: see, edit, delete. Admin/VP/Cord only.
  async listCalendarManage([callerId, { section, from_date, to_date }]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin/VP/Cord only.' };
    const okDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
    const from = okDate(from_date) ? from_date : '2026-07-01', to = okDate(to_date) ? to_date : '2027-12-31';
    const rows = await supabaseRequest(`calendar_events?or=(and(event_date.gte.${from},event_date.lte.${to}),and(end_date.gte.${from},event_date.lte.${to}))&order=event_date.asc&select=id,title,description,event_date,end_date,event_type,is_observance,audience,source&limit=2000`);
    if (rows && rows.error) return { result: 'error', message: rows.details || rows.error };
    const all = ['school', 'college', 'honours'];
    const list = (Array.isArray(rows) ? rows : []).map(e => ({
      id: e.id, title: e.title, description: e.description, date: e.event_date, end_date: e.end_date, type: e.event_type,
      observance: !!e.is_observance, source: e.source,
      sections: e.audience && Array.isArray(e.audience.sections) ? e.audience.sections : all,
      audience_mode: e.audience && e.audience.mode || 'all',
    })).filter(e => !section || section === 'all' || e.sections.includes(section));
    return { result: 'success', events: list };
  },

  // The saved calendar events of one section (school, college or honours) for a date range, for the Export option.
  // Only the calendar's own rows: no birthdays, homework or exam dates.
  async exportCalendarEvents([callerId, { from_date, to_date, section }]) {
    if (![from_date, to_date].every(v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')))) return { result: 'error', message: 'Bad date range.' };
    if (!['school', 'college', 'honours'].includes(section)) return { result: 'error', message: 'Pick school, college or honours.' };
    const rows = await supabaseRequest(`calendar_events?or=(and(event_date.gte.${from_date},event_date.lte.${to_date}),and(end_date.gte.${from_date},event_date.lte.${to_date}))&order=event_date.asc,id.asc&limit=2000`);
    const list = (Array.isArray(rows) ? rows : [])
      .filter(e => !(e.audience && Array.isArray(e.audience.sections)) || e.audience.sections.includes(section))
      .map(e => ({ date: e.event_date, end_date: e.end_date, title: e.title, type: e.event_type, observance: !!e.is_observance }));
    return { result: 'success', events: list };
  },

  async importCalendarEventsExcel([callerId, { rows }]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin/VP/Cord only.' };
    const list = (Array.isArray(rows) ? rows : [])
      .filter(r => r.title && r.event_date)
      .map(r => ({
        title: r.title, description: r.description || null, event_date: r.event_date, end_date: r.end_date || null,
        event_type: ['holiday', 'programme', 'exam', 'other'].includes(r.event_type) ? r.event_type : 'programme',
        audience: { mode: 'all' }, source: 'manual', created_by: callerId,
      }));
    if (!list.length) return { result: 'error', message: 'No valid rows (each needs at least a title and a date).' };
    const res = await supabaseRequest('calendar_events', 'post', list);
    if (res?.error) return { result: 'error', message: res.details || res.error };
    return { result: 'success', imported: list.length };
  },

  // Manual "Sync Now" button — Admin/VP/Cord only. getCalendarEvents above
  // also calls the same core automatically (no gate there) on a weekly
  // staleness check, so this button is for an on-demand refresh, not the
  // only way the data ever updates.
  async syncGoogleHolidays([callerId]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin/VP/Cord only.' };
    try {
      const { fetched, added, corrected } = await _syncGoogleHolidaysCore(callerId);
      return { result: 'success', fetched, added, corrected };
    } catch (err) {
      return { result: 'error', message: err.message };
    }
  },

  // ── AI lesson-plan draft generation (Admin-only setup, any teacher can generate) ──
  async getAiModelSettings([callerId]) {
    if (!(await _isAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const rows = await supabaseRequest(`system_settings?key=in.(ai_model_settings,ai_provider_keys)&select=key,value`);
    const map = {};
    if (Array.isArray(rows)) rows.forEach(r => { map[r.key] = r.value; });
    const modelSettings = map.ai_model_settings || {};
    const storedKeys = map.ai_provider_keys || {};
    const providers = Object.entries(AI_PROVIDERS).map(([id, meta]) => ({
      id, label: meta.label,
      configured: !!(storedKeys[id] || process.env[meta.envKey]),
      source: storedKeys[id] ? 'database' : (process.env[meta.envKey] ? 'env' : null),
    }));
    let lessonPerDay = 20;
    try { const [u] = await _pub('ai_settings?key=eq.ai_use&select=value'); if (u && u.value && Number.isFinite(Number(u.value.lesson_per_day))) lessonPerDay = Number(u.value.lesson_per_day); } catch (_) { /* default */ }
    return { result: 'success', active: modelSettings.active || 'claude-haiku', enabled: modelSettings.enabled && modelSettings.enabled.length ? modelSettings.enabled : Object.keys(AI_PROVIDERS), providers, lesson_per_day: lessonPerDay };
  },

  async saveAiModelSettings([callerId, settings]) {
    if (!(await _isAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const s = settings || {};
    const value = { active: s.active || null, enabled: Array.isArray(s.enabled) ? s.enabled : [] };
    const saved = await supabaseRequest('system_settings?on_conflict=key', 'post', [{ key: 'ai_model_settings', value }]);
    if (saved?.error) return { result: 'error', message: saved.details || saved.error };
    if (s.lesson_per_day !== undefined && s.lesson_per_day !== null && s.lesson_per_day !== '') {
      const n = Math.min(Math.max(Math.round(Number(s.lesson_per_day)), 0), 500);
      if (!Number.isFinite(n)) return { result: 'error', message: 'The daily limit must be a number.' };
      try {
        const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/ai_settings?on_conflict=key`, { method: 'POST', cache: 'no-store',
          headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({ key: 'ai_use', value: { lesson_per_day: n }, updated_at: new Date().toISOString() }) });
        if (!res.ok) return { result: 'error', message: 'Could not save the daily limit.' };
      } catch (_) { return { result: 'error', message: 'Could not save the daily limit.' }; }
    }
    return { result: 'success' };
  },

  // apiKey === '' clears a stored key (falls back to the env var, if any).
  async saveAiProviderKey([callerId, provider, apiKey]) {
    if (!(await _isAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    if (!AI_PROVIDERS[provider]) return { result: 'error', message: 'Unknown provider.' };
    const existing = await _getAiProviderKeys();
    if (apiKey) existing[provider] = apiKey; else delete existing[provider];
    const saved = await supabaseRequest('system_settings?on_conflict=key', 'post', [{ key: 'ai_provider_keys', value: existing }]);
    if (saved?.error) return { result: 'error', message: saved.details || saved.error };
    return { result: 'success' };
  },

  // Auto-translates a batch of already-parsed NotebookLM lesson objects to
  // the other language via the free (no API key) Google Translate endpoint
  // — see _googleTranslateOne above. Quality is plain machine translation,
  // not NCTB-terminology-aware like the careful manual translations done
  // elsewhere in this app — good enough for a fast side-by-side preview the
  // teacher reviews before importing, not a substitute for one.
  async translateLessonPlanBatch([callerId, items, targetVersion]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const list = Array.isArray(items) ? items : [];
    if (!list.length) return { result: 'error', message: 'Nothing to translate.' };
    const targetLangCode = targetVersion === 'Bangla Version' ? 'bn' : 'en';

    // Flatten every (item, field path) pair across the whole batch into one
    // job list so the concurrency cap applies globally, not per-lesson.
    const jobs = [];
    const translated = list.map(item => JSON.parse(JSON.stringify(item)));
    translated.forEach((item, itemIdx) => {
      _translatableFieldPaths(item).forEach(path => {
        const text = _getPath(item, path);
        if (text) jobs.push({ itemIdx, path, text });
      });
    });

    try {
      await _mapWithConcurrency(jobs, 6, async job => {
        const result = await _googleTranslateOne(job.text, targetLangCode);
        _setPath(translated[job.itemIdx], job.path, result);
      });
    } catch (err) {
      return { result: 'error', message: 'Translation failed: ' + (err.message || err) };
    }

    translated.forEach(item => { item.version = targetVersion; });
    return { result: 'success', items: translated };
  },

  async generateLessonPlanDraft([callerId, context]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const rows = await supabaseRequest(`system_settings?key=eq.ai_model_settings&select=value`);
    const active = (Array.isArray(rows) && rows[0] && rows[0].value && rows[0].value.active) || 'claude-haiku';
    const c = context || {};
    const blocked = await _lessonAiAllowed(callerId);
    if (blocked) return { result: 'error', message: blocked };
    if (!active || !AI_PROVIDER_FN[active]) {
      await _logAiGeneration(callerId, active, c, false, 'No AI model is set up yet');
      return { result: 'error', message: 'No AI model is set up yet — ask an Admin to configure one under Settings.' };
    }
    const apiKey = await _getAiProviderKey(active);
    if (!apiKey) {
      await _logAiGeneration(callerId, active, c, false, 'No API key configured');
      return { result: 'error', message: `No API key configured for ${(AI_PROVIDERS[active] || {}).label || active}.` };
    }
    try {
      const prompt = _lessonPlanDraftPrompt(c);
      const raw = await AI_PROVIDER_FN[active](apiKey, prompt);
      const draft = _parseAiJson(raw);
      await _logAiGeneration(callerId, active, c, true, null);
      return { result: 'success', draft };
    } catch (err) {
      await _logAiGeneration(callerId, active, c, false, String(err.message || err).slice(0, 500));
      return { result: 'error', message: 'AI generation failed: ' + (err.message || err) };
    }
  },

  async getAiGenerationLog([callerId, limit]) {
    if (!(await _isAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const n = Math.min(Number(limit) || 50, 200);
    const [logRows, profiles] = await Promise.all([
      _pub(`ai_usage?select=*&order=id.desc&limit=${n}`).catch(() => []),
      supabaseRequest('users_profile?select=teacher_id,full_name'),
    ]);
    const nameMap = {};
    (Array.isArray(profiles) ? profiles : []).forEach(p => { nameMap[p.teacher_id] = p.full_name; });
    const items = (Array.isArray(logRows) ? logRows : []).map(r => { const uid = String(r.asker || '').replace(/^t:/, ''); return { created_at: r.at, user_id: uid, user_name: nameMap[uid] || uid, model: r.model, class_name: r.class_name, subject: r.subject, chapter: r.chapter, success: r.ok, error_message: r.error }; });
    return { result: 'success', items };
  },

  // ── COMMITTEES ──────────────────────────────────────────────────────────────

  async createCommittee([data]) {
    return supabaseRequest('committee_groups', 'post', data);
  },

  async updateCommittee([id, data]) {
    return supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(id)}`, 'patch', data);
  },

  async deleteCommittee([id]) {
    return supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(id)}`, 'delete');
  },

  async getUserCommittees() {
    return supabaseRequest('committee_groups?select=*&order=create_date.desc');
  },

  // committee_groups' own members_list stores {user_id, name} snapshots
  // taken at add-time, but that name is only ever resolved from the STAFF
  // directory client-side -- a committee whose members are students (e.g.
  // a "Student Councilling Committee") has no way to resolve those names,
  // showing/saving the raw student_id instead. Any signed-in user may call
  // this (names aren't sensitive) to look up real student names for a
  // given id list.
  async getStudentNamesByIds([ids]) {
    const list = [...new Set((Array.isArray(ids) ? ids : []).filter(Boolean).map(String))];
    if (!list.length) return {};
    const rows = await _sbStudent(`students_data?student_id=in.(${list.map(encodeURIComponent).join(',')})&select=student_id,student_name,class,section`);
    const map = {};
    (Array.isArray(rows) ? rows : []).forEach(s => { map[s.student_id] = s; });
    return map;
  },

  // What the members of one committee have been marked, for the Principal's read-only Committees page (and Admin / VP / HR).
  async getCommitteeActivity([callerId, committeeId]) {
    const users = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerId || '')}&select=role`);
    const roles = String((Array.isArray(users) && users[0] && users[0].role) || '').split(',').map(r => r.trim());
    if (!roles.some(r => ['Admin', 'VP', 'HR', 'Principal'].includes(r))) return { result: 'error', message: 'Only the Principal, VP, HR or an Admin can see committee evaluations.' };
    if (!committeeId) return { result: 'error', message: 'Missing committee.' };
    const rows = await supabaseRequest(`committee_evaluations_new?committee_id=eq.${encodeURIComponent(committeeId)}&select=evaluated_id,evaluated_by_id,evaluator_role,marks,date&order=date.desc`);
    const list = Array.isArray(rows) ? rows : [];
    const ids = [...new Set(list.flatMap(r => [r.evaluated_id, r.evaluated_by_id]).filter(Boolean))];
    const names = {};
    if (ids.length) {
      const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`);
      (Array.isArray(profiles) ? profiles : []).forEach(p => { names[p.teacher_id] = p.full_name; });
    }
    return { result: 'success', evaluations: list.map(r => ({ evaluated: names[r.evaluated_id] || r.evaluated_id, by: names[r.evaluated_by_id] || r.evaluated_by_id, role: r.evaluator_role, marks: r.marks, date: r.date })) };
  },

  async getCommitteeChat([committeeId]) {
    const chat = await _rawCommitteeChat(committeeId);
    return { ...chat, chat_messages: await present(chat.chat_messages) };
  },

  async sendCommitteeMessage([committeeId, msg, mentions, senderName]) {
    const file = cleanAttachment(msg && msg.attachment, msg && msg.user_id);
    if (msg && msg.attachment && !file) return { result: 'error', message: 'The file did not upload properly. Please choose it again.' };
    const { deleted, deleted_at, attachment, ...clean } = msg || {};
    msg = { ...clean, ...(file ? { attachment: file } : {}) };
    if (!String(msg.text || '').trim() && !file) return { result: 'error', message: 'Write a message first.' };
    const data = await _rawCommitteeChat(committeeId);
    // Chat is read-only once the committee is closed or archived
    if (data.status === 'closed' || data.status === 'archived') {
      return { error: 'closed', message: 'This committee activity is closed — chat is read-only.' };
    }
    const msgs = Array.isArray(data.chat_messages) ? data.chat_messages : [];
    msgs.push(msg);
    const result = await supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(committeeId)}`, 'patch', { chat_messages: msgs });

    // Notify any @mentioned members (mentions = array of user_ids resolved on the client)
    if (Array.isArray(mentions) && mentions.length) {
      const senderId = msg && msg.user_id;
      const recips = [...new Set(mentions.filter(id => id && id !== senderId))];
      if (recips.length) {
        const c = await supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(committeeId)}&select=committee_name`);
        const commName = (Array.isArray(c) && c[0]) ? c[0].committee_name : 'a committee';
        const who = senderName || senderId || 'Someone';
        const preview = previewOf(msg).slice(0, 120);
        const notifs = recips.map(uid => ({
          user_id: uid,
          type: 'mention',
          title: 'You were mentioned',
          message: `${who} mentioned you in "${commName}": ${preview}`,
          data: { committee_id: committeeId, committee_name: commName },
          is_read: false,
          created_at: new Date().toISOString()
        }));
        await supabaseRequest('notifications', 'post', notifs);
      }
    }
    return result;
  },

  async deleteLastOwnMessage([committeeId, userId]) {
    const data = await _rawCommitteeChat(committeeId);
    const msgs = Array.isArray(data.chat_messages) ? data.chat_messages : [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].user_id !== userId || msgs[i].deleted) continue;
      const { id, user_id, ts } = msgs[i];
      msgs[i] = { id, user_id, ts, text: '', deleted: true, deleted_at: Date.now() };   // the place stays
      for (const m of msgs) if (m.reply_to && m.reply_to.id === id) m.reply_to = { ...m.reply_to, text: DELETED_TEXT };
      break;
    }
    return supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(committeeId)}`, 'patch', { chat_messages: msgs });
  },

  async updateMemberAliases([committeeId, aliases]) {
    return supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(committeeId)}`, 'patch', { member_aliases: aliases });
  },

  async closeCommitteeActivity([id]) {
    // 1. Mark committee as closed
    const result = await supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(id)}`, 'patch', {
      status: 'closed',
      closed_at: new Date().toISOString()
    });

    // 2. Fetch committee details and all users
    const [comm, allUsers] = await Promise.all([
      supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(id)}&select=committee_name,members_list`),
      supabaseRequest('app_users?select=user_id,role')
    ]);

    if (!Array.isArray(comm) || !comm.length) return result;

    const c = comm[0];
    const memberIds = (c.members_list || []).map(m => m.user_id);

    // 3. Collect Admin/HR/VP/Principal user IDs
    const privileged = (Array.isArray(allUsers) ? allUsers : [])
      .filter(u => /Admin|HR|VP|Principal/.test(u.role || ''))
      .map(u => u.user_id);

    const recipients = [...new Set([...memberIds, ...privileged])];

    // 4. Post notifications for all recipients
    const notifs = recipients.map(uid => ({
      user_id: uid,
      type: 'committee_closed',
      title: 'Committee Activity Closed',
      message: `"${c.committee_name}" has been marked as closed.`,
      data: { committee_id: id, committee_name: c.committee_name },
      is_read: false,
      created_at: new Date().toISOString()
    }));

    if (notifs.length) await supabaseRequest('notifications', 'post', notifs);
    return result;
  },

  // Archive a closed committee (admins) — moves it out of the active list for later review
  async archiveCommittee([id]) {
    return supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(id)}`, 'patch', { status: 'archived' });
  },

  // Restore an archived committee back to closed state
  async unarchiveCommittee([id]) {
    return supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(id)}`, 'patch', { status: 'closed' });
  },

  // ── NOTIFICATIONS ────────────────────────────────────────────────────────────

  async getMyNotifications([userId]) {
    const result = await supabaseRequest(`notifications?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=50`);
    return Array.isArray(result) ? result : [];
  },

  async markNotificationRead([id]) {
    return supabaseRequest(`notifications?id=eq.${encodeURIComponent(id)}`, 'patch', { is_read: true });
  },

  async markAllNotificationsRead([userId]) {
    return supabaseRequest(`notifications?user_id=eq.${encodeURIComponent(userId)}&is_read=eq.false`, 'patch', { is_read: true });
  },

  // ── PRESENCE ────────────────────────────────────────────────────────────────

  async updateLastActive([userId]) {
    try {
      return await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(userId)}`, 'patch', {
        last_active: new Date().toISOString()
      });
    } catch { return null; } // column may not exist yet — fail silently
  },

  // Profile completion % for every person, for the Users Directory. Only the
  // roles that may open a full personnel record (PRIVILEGED_ROLES: Admin, HR,
  // VP, Cord, Principal) get it; the viewer's role is read from the database
  // here, never taken from the browser.
  async getProfileCompletionList([viewerUserId]) {
    if (!viewerUserId) return { result: 'error', error: 'Not signed in.' };
    const rows = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(viewerUserId)}&select=role`);
    const role = (Array.isArray(rows) && rows[0]) ? rows[0].role : '';
    const roles = String(role || '').split(',').map(r => r.trim());
    if (!roles.some(r => PRIVILEGED_ROLES.includes(r))) return { result: 'error', error: 'Not allowed.' };
    const res = await supabaseRequest(`users_profile?select=${PROFILE_COMPLETION_COLUMNS.join(',')},spouse_details(*),education_records(id)&limit=2000`);
    if (!Array.isArray(res)) return { result: 'error', error: 'Could not load profiles.' };
    const out = {};
    res.forEach(r => { if (r.teacher_id) out[r.teacher_id] = _computeProfileCompletion(r); });
    return { result: 'success', completion: out };
  },

  async getAllUsersWithPresence() {
    // Use users_profile as the source of truth (all 243 staff/faculty)
    // Merge app_users (role, email, last_active) for those who have accounts
    const [profiles, users, slots] = await Promise.all([
      supabaseRequest('users_profile?select=teacher_id,full_name,shortname,designation,photo_url,category,whatsapp,phone&order=full_name.asc&limit=1000'),
      supabaseRequest('app_users?select=user_id,role,email,last_active&limit=1000'),
      supabaseRequest('routine_slots?section=in.(college,honours)&select=teacher_ids,teacher_shortnames&limit=10000')
    ]);
    // some college and honours teachers have their short name only in the routine
    const routineSn = {};
    (Array.isArray(slots) ? slots : []).forEach(r => (r.teacher_ids || []).forEach((id, i) => { if (id && (r.teacher_shortnames || [])[i]) routineSn[id] = r.teacher_shortnames[i]; }));
    const userMap = {};
    if (Array.isArray(users)) users.forEach(u => { userMap[u.user_id] = u; });
    const arr = Array.isArray(profiles) ? profiles : [];
    return arr
      .filter(p => p.teacher_id) // skip rows with no ID
      .map(p => {
        const u = userMap[p.teacher_id] || {};
        return {
          user_id:     p.teacher_id,
          full_name:   p.full_name   || null,
          shortname:   String(p.shortname || '').trim() || routineSn[p.teacher_id] || null,
          designation: p.designation || null,
          photo_url:   p.photo_url   || null,
          whatsapp:    p.whatsapp    || null,
          phone:       p.phone       || null,
          email:       u.email       || null,
          role:        u.role        || p.category || null,
          last_active: u.last_active || null,
          has_account: !!userMap[p.teacher_id]
        };
      })
      .sort((a, b) => {
        // Active users first, then alphabetical
        if (a.last_active && b.last_active) return new Date(b.last_active) - new Date(a.last_active);
        if (a.last_active) return -1;
        if (b.last_active) return 1;
        return (a.full_name || '').localeCompare(b.full_name || '');
      });
  },

  // ── EVALUATIONS ─────────────────────────────────────────────────────────────

  async saveCommitteeEvalNew([data]) {
    return supabaseRequest('committee_evaluations_new', 'post', data);
  },

  async saveYearlyAcr([data]) {
    return supabaseRequest('yearly_acr?on_conflict=teacher_id,year_num', 'post', data);
  },

  async saveCourseMark([data]) {
    return supabaseRequest('course_marks', 'post', data);
  },

  async deleteCourseMark([id]) {
    return supabaseRequest(`course_marks?id=eq.${encodeURIComponent(id)}`, 'delete');
  },

  async saveCommitteeEval([data]) {
    return supabaseRequest('committee_eval?on_conflict=teacher_id', 'post', data);
  },

  async saveBonusPenalty([data]) {
    return supabaseRequest('bonus_penalty', 'post', data);
  },

  async deleteBonusPenalty([id]) {
    return supabaseRequest(`bonus_penalty?id=eq.${encodeURIComponent(id)}`, 'delete');
  },

  async getCourseMarks([teacherId]) {
    return (await supabaseRequest(`course_marks?teacher_id=eq.${encodeURIComponent(teacherId)}&order=id.asc`)) || [];
  },

  async getBonusPenalty([teacherId]) {
    return (await supabaseRequest(`bonus_penalty?teacher_id=eq.${encodeURIComponent(teacherId)}&order=id.asc`)) || [];
  },

  // ── PHOTO UPLOAD ─────────────────────────────────────────────────────────────

  async uploadPhotoToDrive([base64Data, fileName, teacherId]) {
    const raw = base64Data.replace(/^data:[^;]+;base64,/, '');
    const binary = atob(raw);
    const buf = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) buf[i] = binary.charCodeAt(i);
    const contentType = (base64Data.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
    const SB_URL = process.env.SUPABASE_URL;
    const SB_KEY = process.env.SUPABASE_SERVICE_KEY;

    // Bucket is 'teacher_staff', not 'photos' -- the VPS self-hosting
    // migration (Nov 2026) recreated storage buckets per-module instead of
    // the old Supabase Cloud project's generic 'photos' bucket (its 130KB
    // file_size_limit matches this function's own JPEG compression target),
    // but this call site was never updated to match -- every upload 404'd.
    const uploadRes = await fetch(`${SB_URL}/storage/v1/object/teacher_staff/${fileName}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SB_KEY}`,
        'Content-Type': contentType,
        'x-upsert': 'true'
      },
      body: buf
    });
    if (!uploadRes.ok) return { success: false, error: await uploadRes.text() };

    // Storage object path is constant per teacher (overwritten via x-upsert) — no duplicate files.
    // Cache-bust the stored URL so the freshly overwritten image is shown instead of a CDN-cached one.
    const publicUrl = `${SB_URL}/storage/v1/object/public/teacher_staff/${fileName}?v=${Date.now()}`;
    if (teacherId) {
      await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(teacherId)}`, 'patch', { photo_url: publicUrl });
    }
    return { success: true, fileId: publicUrl };
  },

  // Legacy alias — shim may call 'uploadPhoto' from the old dispatch table
  async uploadPhoto([base64Data, fileName, teacherId]) {
    return handlers.uploadPhotoToDrive([base64Data, fileName, teacherId]);
  },

  // ── STUDENT MESSAGE HISTORY (oversight) ────────────────────────────────────────
  // Student-side sending happens in the separate ccpc-students app, writing
  // into this same direct_messages table with the same 'student:<id>' prefix
  // convention _forumUserName-style code elsewhere in this codebase uses to
  // namespace a student identity distinct from app_users.user_id. This is
  // the read-only oversight side: Admin/VP/Cord see every student thread;
  // a plain Teacher only sees threads for students in a class they're the
  // class teacher of (class_teacher_assignments).

  async getStudentMessageThreads([callerId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const isModerator = await _isForumModerator(callerId);
    let studentIdFilter = null;
    if (!isModerator) {
      const assignments = await supabaseRequest(`class_teacher_assignments?user_id=eq.${encodeURIComponent(callerId)}&select=class,section`);
      const myAssignments = Array.isArray(assignments) ? assignments : [];
      if (!myAssignments.length) return { result: 'success', threads: [] };
      const orClauses = myAssignments.map(a => a.section ? `and(class.eq.${encodeURIComponent(a.class)},section.eq.${encodeURIComponent(a.section)})` : `class.eq.${encodeURIComponent(a.class)}`).join(',');
      // students_data lives in the `student` schema, not `teacher_staff`.
      const students = await _sbStudent(`students_data?or=(${orClauses})&select=student_id`);
      studentIdFilter = new Set((Array.isArray(students) ? students : []).map(s => String(s.student_id)));
      if (!studentIdFilter.size) return { result: 'success', threads: [] };
    }
    const msgs = await supabaseRequest(`direct_messages?or=(sender_id.like.student:*,recipient_id.like.student:*)&order=created_at.desc&limit=1000`);
    if (msgs?.error) return { result: 'error', message: msgs.details || msgs.error };
    const list = Array.isArray(msgs) ? msgs : [];
    const seen = new Map();
    list.forEach(m => {
      const studentSide = String(m.sender_id || '').startsWith('student:') ? m.sender_id : m.recipient_id;
      if (!String(studentSide || '').startsWith('student:')) return;
      const studentId = studentSide.slice('student:'.length);
      if (studentIdFilter && !studentIdFilter.has(studentId)) return;
      if (!seen.has(studentId)) seen.set(studentId, { student_id: studentId, last_message: previewOf(m), last_at: m.created_at, unread: 0 });
      if (!m.is_read && m.recipient_id !== studentSide) seen.get(studentId).unread++;
    });
    const studentIds = [...seen.keys()];
    if (studentIds.length) {
      const profiles = await _sbStudent(`students_data?student_id=in.(${studentIds.map(encodeURIComponent).join(',')})&select=student_id,student_name,class,section,roll`);
      (Array.isArray(profiles) ? profiles : []).forEach(p => {
        const t = seen.get(String(p.student_id));
        if (t) Object.assign(t, { student_name: p.student_name, class: p.class, section: p.section, roll: p.roll });
      });
    }
    return { result: 'success', threads: [...seen.values()].sort((a, b) => new Date(b.last_at) - new Date(a.last_at)) };
  },

  async getStudentMessageThread([callerId, studentId]) {
    if (!callerId || !studentId) return { result: 'error', message: 'Missing student id.' };
    if (!(await _isForumModerator(callerId))) {
      const [assignments, studentRows] = await Promise.all([
        supabaseRequest(`class_teacher_assignments?user_id=eq.${encodeURIComponent(callerId)}&select=class,section`),
        _sbStudent(`students_data?student_id=eq.${encodeURIComponent(studentId)}&select=class,section`),
      ]);
      const myAssignments = Array.isArray(assignments) ? assignments : [];
      const student = Array.isArray(studentRows) && studentRows[0];
      const owns = student && myAssignments.some(a => a.class === student.class && (!a.section || !student.section || a.section === student.section));
      if (!owns) return { result: 'error', message: 'You are not the class teacher for this student.' };
    }
    const sid = 'student:' + studentId;
    const msgs = await supabaseRequest(`direct_messages?or=(sender_id.eq.${encodeURIComponent(sid)},recipient_id.eq.${encodeURIComponent(sid)})&order=created_at.asc&limit=500`);
    if (msgs?.error) return { result: 'error', message: msgs.details || msgs.error };
    return { result: 'success', messages: await present(msgs) };
  },

  // ── STUDENT DIARY ────────────────────────────────────────────────────────
  // Any teacher can report a diary entry (discipline case, compliment/good
  // report, wish/greeting) or assign homework/a to-do straight to a student,
  // a whole class, or a class+section — same audience shape as the Forum's
  // Student section (mode/session/class/section/student_ids), reusing
  // searchStudentsForAudience for the picker. Entries live in a new
  // `student_diary_entries` table; the actual student-side reading happens
  // in the separate ccpc-students app via the shared `notifications` table
  // (same 'student:<id>' identity prefix convention used everywhere else
  // student-facing). See DIARY_ENTRY_TYPES/DIARY_LABELS near the top of
  // this file.

  async createDiaryEntry([callerId, payload]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const p = payload || {};
    const entryType = DIARY_ENTRY_TYPES.includes(p.entry_type) ? p.entry_type : null;
    if (!entryType) return { result: 'error', message: 'Pick an entry type.' };
    const message = String(p.message || '').trim();
    if (!message) return { result: 'error', message: 'Write a message first.' };
    const a = p.audience || {};
    if (!a.class) return { result: 'error', message: 'Pick a Class (and optionally Section/Student) this entry is for.' };
    const audience = {
      mode: a.mode || 'class', session: a.session || null, class: a.class, section: a.section || null,
      student_ids: Array.isArray(a.student_ids) ? a.student_ids.map(String) : [],
    };
    if (audience.mode === 'students' && !audience.student_ids.length) return { result: 'error', message: 'Pick at least one student.' };
    const isCounselling = entryType === 'counselling';
    if (isCounselling && audience.mode !== 'students') return { result: 'error', message: 'Counselling is recorded for named students. Pick the student(s).' };
    // Case type: 'notify' (today's existing behavior, default) vs
    // 'committee' (routes into a committee's untriaged queue). A committee
    // case must target exactly one student — every part of this feature
    // (QR scan, triage, referral) is framed around a single student; a
    // whole-class committee referral has no clear handler/triage meaning.
    const caseType = p.case_type === 'committee' && !isCounselling ? 'committee' : 'notify';
    let committeeId = null;
    if (caseType === 'committee') {
      if (audience.mode !== 'students' || audience.student_ids.length !== 1) {
        return { result: 'error', message: 'A Committee case must target exactly one student.' };
      }
      committeeId = parseInt(p.committee_id, 10) || null;
      if (!committeeId) return { result: 'error', message: 'Pick a committee for this case.' };
      const committeeRows = await supabaseRequest(`diary_committees?id=eq.${encodeURIComponent(committeeId)}&select=id`);
      if (!Array.isArray(committeeRows) || !committeeRows.length) return { result: 'error', message: 'That committee no longer exists.' };
    }
    const row = {
      teacher_id: callerId, entry_type: entryType, audience,
      subject: (p.subject || '').trim() || null, message,
      due_date: p.due_date || null, created_at: new Date().toISOString(),
      case_type: caseType, committee_id: committeeId,
      status: caseType === 'committee' ? 'untriaged' : null,
      scanned_from_qr: !!p.scanned_from_qr,
    };
    const created = await supabaseRequest('student_diary_entries', 'post', row);
    if (created?.error) return { result: 'error', message: created.details || created.error };
    const entry = created[0];

    // Resolve the actual targeted students (explicit list for "students"
    // mode, or every student_id matching class/class+section otherwise) —
    // same resolution createForumPost already does for its Student section.
    let targetStudentIds = audience.student_ids;
    if (audience.mode !== 'students') {
      let path = `students_data?select=student_id&class=eq.${encodeURIComponent(audience.class)}`;
      if (audience.section) path += `&section=eq.${encodeURIComponent(audience.section)}`;
      const students = await _sbStudent(path);
      targetStudentIds = (Array.isArray(students) ? students : []).map(s => String(s.student_id));
    }
    // Per-student expansion index — same resolution as above, never a
    // second divergent one. Lets the QR-scan popup (and anything else)
    // cheaply answer "every diary entry touching student X" regardless of
    // whether it was filed class-wide, section-wide, or student-specific.
    if (targetStudentIds.length) {
      await supabaseRequest('diary_entry_students', 'post', targetStudentIds.map(sid => ({ diary_entry_id: entry.id, student_id: sid })));
    }
    const label = DIARY_LABELS[entryType];
    const preview = message.length > 100 ? message.slice(0, 100) + '…' : message;
    if (targetStudentIds.length) {
      _forumNotify(targetStudentIds.map(id => 'student:' + id), {
        type: caseType === 'committee' ? 'diary_case_committee' : 'diary_entry',
        title: `${label} — ${audience.class}${audience.section ? '/' + audience.section : ''}`,
        message: preview, data: { diary_entry_id: entry.id, entry_type: entryType },
      });
    }
    // The class's own teacher(s) are notified for EVERY diary entry — any
    // entry_type, any case_type (notify or committee) — not just discipline
    // reports. Confirmed via explicit request: "when any diary/report/
    // councilling is enlisted for a student, the class teacher should also
    // [be] notified." Uses the full merged resolver (Google Sheet + DB
    // fallback), not the class_teacher_assignments table alone, so a
    // sheet-only-resolved class teacher is never silently missed the way
    // the old discipline-only version here did.
    const classTeacherAssignments = await _getClassTeacherAssignments();
    const classTeacherIds = [...new Set(classTeacherAssignments
      .filter(a2 => {
        if (!a2.resolvedUserId) return false;
        const cls = CLASS_TEACHER_NAME_TO_STUDENT_CLASS[a2.className] || a2.className;
        const sec = CLASS_TEACHER_SECTION_ALIASES[a2.section] || a2.section;
        if (cls !== audience.class) return false;
        if (audience.section && sec !== audience.section) return false;
        return true;
      })
      .map(a2 => a2.resolvedUserId))].filter(id => id !== callerId);
    if (classTeacherIds.length) {
      _forumNotify(classTeacherIds, {
        type: caseType === 'committee' ? 'diary_case_committee' : (entryType === 'discipline' ? 'diary_discipline' : 'diary_entry'),
        title: `${label} Filed — ${audience.class}${audience.section ? '/' + audience.section : ''}`,
        message: preview, data: { diary_entry_id: entry.id, entry_type: entryType },
      });
    }
    // Discipline reports ALSO alert Admin/VP/Cord specifically — the one
    // diary type where broader oversight matters at the moment it's filed,
    // not just whenever someone next opens the oversight list. Compliments/
    // wishes/homework don't need this — they'd just be inbox noise.
    if (entryType === 'discipline') {
      const allUsers = await supabaseRequest(`app_users?select=user_id,role`);
      const moderatorIds = (Array.isArray(allUsers) ? allUsers : [])
        .filter(u => String(u.role || '').split(',').map(r => r.trim()).some(r => ['Admin', 'VP', 'Cord'].includes(r)))
        .map(u => u.user_id).filter(id => id !== callerId);
      if (moderatorIds.length) {
        _forumNotify(moderatorIds, {
          type: 'diary_discipline', title: `Discipline Report Filed — ${audience.class}${audience.section ? '/' + audience.section : ''}`,
          message: preview, data: { diary_entry_id: entry.id },
        });
      }
    }
    // Committee cases additionally alert every chairman of the targeted
    // committee — the chairman's own queue/notification is how an
    // "untriaged" case is ever discovered; no one is polling the queue
    // blind.
    if (caseType === 'committee') {
      const chairmen = await supabaseRequest(`diary_committee_members?committee_id=eq.${encodeURIComponent(committeeId)}&is_chairman=eq.true&select=user_id`);
      const sorterRows = await _pubReq(`diary_committee_sorters?committee_id=eq.${encodeURIComponent(committeeId)}&select=user_id`);
      const chairmanIds = [...new Set([...(Array.isArray(chairmen) ? chairmen : []), ...(Array.isArray(sorterRows) ? sorterRows : [])].map(c => c.user_id))].filter(id => id !== callerId);
      if (chairmanIds.length) {
        _forumNotify(chairmanIds, {
          type: 'diary_case_untriaged', title: 'New Committee Case',
          message: preview, data: { diary_entry_id: entry.id, committee_id: committeeId },
        });
      }
    }
    return { result: 'success', entry };
  },

  // Content-only edit (subject/message/due_date) — never audience,
  // case_type, or committee_id. Once a Type-2 case has entered a
  // committee's workflow (possibly already triaged/referred), silently
  // letting the author re-target who/what it's about would conflict with
  // the triage trail's integrity; delete-and-refile covers a real re-target.
  async updateDiaryEntry([callerId, payload]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const p = payload || {};
    const id = p.id;
    if (!id) return { result: 'error', message: 'Missing entry id.' };
    const rows = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(id)}&select=teacher_id`);
    if (rows?.error) return { result: 'error', message: rows.details || rows.error };
    const entry = Array.isArray(rows) && rows[0];
    if (!entry) return { result: 'error', message: 'Entry not found.' };
    if (entry.teacher_id !== callerId && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only the author (or an Admin) can edit this entry.' };
    }
    const patch = {};
    if (p.subject !== undefined) patch.subject = String(p.subject || '').trim() || null;
    if (p.message !== undefined) {
      const message = String(p.message || '').trim();
      if (!message) return { result: 'error', message: 'Write a message first.' };
      patch.message = message;
    }
    if (p.due_date !== undefined) patch.due_date = p.due_date || null;
    const updated = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(id)}`, 'patch', patch);
    if (updated?.error) return { result: 'error', message: updated.details || updated.error };
    return { result: 'success', entry: updated[0] };
  },

  // scope: 'mine' (entries this teacher authored) | 'oversight' (Admin/VP/
  // Cord see everything, a plain Teacher sees entries for classes they're
  // the class teacher of — empty list otherwise, same access rule as
  // getStudentMessageThreads).
  async getDiaryEntries([callerId, scope, filters]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const f = filters || {};
    let path = 'student_diary_entries?select=*';
    if (scope === 'oversight') {
      if (!(await _isForumModerator(callerId))) {
        const assignments = await supabaseRequest(`class_teacher_assignments?user_id=eq.${encodeURIComponent(callerId)}&select=class,section`);
        const myAssignments = Array.isArray(assignments) ? assignments : [];
        if (!myAssignments.length) return { result: 'success', entries: [] };
        const classes = [...new Set(myAssignments.map(a => a.class))];
        path += `&audience->>class=in.(${classes.map(encodeURIComponent).join(',')})`;
      }
    } else {
      path += `&teacher_id=eq.${encodeURIComponent(callerId)}`;
    }
    if (f.entry_type) path += `&entry_type=eq.${encodeURIComponent(f.entry_type)}`;
    path += '&order=created_at.desc&limit=300';
    const rows = await supabaseRequest(path);
    if (rows?.error) return { result: 'error', message: rows.details || rows.error };
    const list = Array.isArray(rows) ? rows : [];
    if (scope === 'oversight' && list.length) {
      const ids = [...new Set(list.map(r => r.teacher_id))];
      const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`);
      const nameById = {};
      if (Array.isArray(profiles)) profiles.forEach(p2 => { nameById[p2.teacher_id] = p2.full_name; });
      list.forEach(r => { r.teacher_name = nameById[r.teacher_id] || r.teacher_id; });
    }
    return { result: 'success', entries: list };
  },

  async deleteDiaryEntry([callerId, id]) {
    if (!callerId || !id) return { result: 'error', message: 'Missing entry id.' };
    const rows = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(id)}&select=teacher_id`);
    if (rows?.error) return { result: 'error', message: rows.details || rows.error };
    const entry = Array.isArray(rows) && rows[0];
    if (!entry) return { result: 'error', message: 'Entry not found.' };
    if (entry.teacher_id !== callerId && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only the author (or an Admin) can delete this entry.' };
    }
    const deleted = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(id)}`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    return { result: 'success' };
  },

  // ── DIARY: QR-SCAN STUDENT LOOKUP ─────────────────────────────────────────
  // Any signed-in teacher/staff can scan any student's card (confirmed
  // access level — same bar the Diary composer itself already uses). The
  // server, never the client, parses the scanned payload — the QR's own
  // format is "comma-separated values, first = student_id", the rest
  // ignored/unused for now.
  async getStudentForScan([callerId, rawCode]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const studentId = String(rawCode || '').split(',')[0].trim();
    if (!studentId) return { result: 'error', message: 'Could not read a student ID from that code.' };
    const rows = await _sbStudent(`students_data?student_id=eq.${encodeURIComponent(studentId)}&select=*`);
    const student = Array.isArray(rows) && rows[0];
    if (!student) return { result: 'error', message: `No student found with ID ${studentId}.` };
    delete student.pin;
    delete student.nfc_uid;
    const openCases = await supabaseRequest(`diary_entry_students?student_id=eq.${encodeURIComponent(studentId)}&select=diary_entry_id`);
    let openCommitteeCases = 0;
    if (Array.isArray(openCases) && openCases.length) {
      const entryIds = openCases.map(c => c.diary_entry_id);
      const cases = await supabaseRequest(`student_diary_entries?id=in.(${entryIds.join(',')})&case_type=eq.committee&status=neq.closed&select=id`);
      openCommitteeCases = Array.isArray(cases) ? cases.length : 0;
    }
    return { result: 'success', student, open_committee_cases: openCommitteeCases };
  },

  // Sibling of getStudentForScan above, for an NFC tap instead of a QR/
  // barcode scan — looked up by nfc_uid (students_data's existing canteen-
  // card column) rather than student_id. Same "any signed-in teacher/staff,
  // full case history" access level; the caller never reaches this at all
  // while logged out, since the client only starts listening for NFC taps
  // once window.APP_USER is set (see _diaryNfcScanStart's call site).
  // Normalizes case/whitespace/colons the same way ccpc-students' own
  // nfc_login action already does, so the same physical card reads
  // consistently on both portals.
  async getStudentByNfcUid([callerId, rawUid]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const clean = String(rawUid || '').replace(/[\s:]/g, '').toLowerCase();
    if (!clean) return { result: 'error', message: 'No student found.' };
    let student = null;
    for (const uid of [rawUid, clean, clean.toUpperCase()]) {
      if (!uid) continue;
      const rows = await _sbStudent(`students_data?nfc_uid=eq.${encodeURIComponent(uid)}&select=*`);
      if (Array.isArray(rows) && rows[0]) { student = rows[0]; break; }
    }
    if (!student) return { result: 'error', message: 'No student found.' };
    delete student.pin;
    delete student.nfc_uid;
    const openCases = await supabaseRequest(`diary_entry_students?student_id=eq.${encodeURIComponent(student.student_id)}&select=diary_entry_id`);
    let openCommitteeCases = 0;
    if (Array.isArray(openCases) && openCases.length) {
      const entryIds = openCases.map(c => c.diary_entry_id);
      const cases = await supabaseRequest(`student_diary_entries?id=in.(${entryIds.join(',')})&case_type=eq.committee&status=neq.closed&select=id`);
      openCommitteeCases = Array.isArray(cases) ? cases.length : 0;
    }
    return { result: 'success', student, open_committee_cases: openCommitteeCases };
  },

  // Full case/diary history for one student — any signed-in teacher/staff
  // sees full message text (confirmed access level), not a restricted
  // summary. committee_id/subtype_id/current_handler_id ride along here
  // too (staff-only surface); the thinning for ccpc-students happens on
  // ITS OWN read action (get_student_diary_entries), not here.
  async getStudentDiaryHistory([callerId, studentId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    if (!studentId) return { result: 'error', message: 'Missing student id.' };
    const links = await supabaseRequest(`diary_entry_students?student_id=eq.${encodeURIComponent(studentId)}&select=diary_entry_id`);
    const entryIds = (Array.isArray(links) ? links : []).map(l => l.diary_entry_id);
    if (!entryIds.length) return { result: 'success', entries: [] };
    const rows = await supabaseRequest(`student_diary_entries?id=in.(${entryIds.join(',')})&select=*&order=created_at.desc`);
    let list = Array.isArray(rows) ? rows : [];
    // Counselling records: only the counsellor, the student's class teacher and
    // Admin / VP / Cord.
    if (list.some(r => r.entry_type === 'counselling') && !(await _isForumModerator(callerId))) {
      const allowed = await Promise.all(list.map(async r => r.entry_type !== 'counselling'
        || r.teacher_id === callerId || _isDiaryEntryClassTeacherOf(callerId, r.id)));
      list = list.filter((r, i) => allowed[i]);
    }
    if (!list.length) return { result: 'success', entries: [] };
    const teacherIds = [...new Set(list.map(r => r.teacher_id).filter(Boolean))];
    const committeeIds = [...new Set(list.map(r => r.committee_id).filter(Boolean))];
    const subtypeIds = [...new Set(list.map(r => r.subtype_id).filter(Boolean))];
    const handlerIds = [...new Set(list.map(r => r.current_handler_id).filter(Boolean))];
    const nameIds = [...new Set([...teacherIds, ...handlerIds])];
    const [profiles, committees, subtypes] = await Promise.all([
      nameIds.length ? supabaseRequest(`users_profile?teacher_id=in.(${nameIds.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`) : [],
      committeeIds.length ? supabaseRequest(`diary_committees?id=in.(${committeeIds.join(',')})&select=id,name`) : [],
      subtypeIds.length ? supabaseRequest(`diary_committee_subtypes?id=in.(${subtypeIds.join(',')})&select=id,label`) : [],
    ]);
    const nameById = {};
    (Array.isArray(profiles) ? profiles : []).forEach(p2 => { nameById[p2.teacher_id] = p2.full_name; });
    const committeeNameById = {};
    (Array.isArray(committees) ? committees : []).forEach(c => { committeeNameById[c.id] = c.name; });
    const subtypeLabelById = {};
    (Array.isArray(subtypes) ? subtypes : []).forEach(s => { subtypeLabelById[s.id] = s.label; });
    list.forEach(r => {
      r.teacher_name = nameById[r.teacher_id] || r.teacher_id;
      if (r.committee_id) r.committee_name = committeeNameById[r.committee_id] || null;
      if (r.subtype_id) r.subtype_label = subtypeLabelById[r.subtype_id] || null;
      if (r.current_handler_id) r.current_handler_name = nameById[r.current_handler_id] || r.current_handler_id;
    });
    return { result: 'success', entries: list };
  },

  // ── ID CARD PROCESS: scan a card's QR, bind a fresh NFC tag to it ─────────
  // Sibling of getStudentForScan (Diary, above) but for this module
  // specifically — deliberately keeps nfc_uid in the response (Diary's own
  // version strips it) so the UI can warn before overwriting an already-
  // bound card. Access per _isIdCardAdmin, re-checked on every call.

  async getStudentForIdCardScan([callerId, rawCode]) {
    if (!(await _isIdCardAdmin(callerId))) return { result: 'error', message: 'ID Card Admin access required.' };
    const studentId = String(rawCode || '').split(',')[0].trim();
    if (!studentId) return { result: 'error', message: 'Could not read a student ID from that code.' };
    const rows = await _sbStudent(`students_data?student_id=eq.${encodeURIComponent(studentId)}&select=*`);
    const student = Array.isArray(rows) && rows[0];
    if (!student) return { result: 'error', message: `No student found with ID ${studentId}.` };
    delete student.pin;
    return { result: 'success', student };
  },

  // Writes the just-tapped NFC tag's UID onto this student's row. Normalizes
  // the same way ccpc-students' own nfc_login/register_nfc actions do (strip
  // spaces/colons, lowercase) so the identical physical card reads
  // consistently on both portals. Refuses to silently steal a tag already
  // bound to a DIFFERENT student — that card needs to be unbound there first.
  async bindNfcToStudent([callerId, payload]) {
    if (!(await _isIdCardAdmin(callerId))) return { result: 'error', message: 'ID Card Admin access required.' };
    const p = payload || {};
    const studentId = String(p.student_id || '').trim();
    const clean = String(p.nfc_uid || '').replace(/[\s:]/g, '').toLowerCase();
    if (!studentId || !clean) return { result: 'error', message: 'Missing student or tag.' };
    const existing = await _sbStudent(`students_data?nfc_uid=eq.${encodeURIComponent(clean)}&select=student_id,student_name`);
    const conflict = (Array.isArray(existing) ? existing : []).find(s => s.student_id !== studentId);
    if (conflict) return { result: 'error', message: `This tag is already bound to ${conflict.student_name || conflict.student_id} (${conflict.student_id}). Unbind it there first.` };
    const staff = _rows(await supabaseRequest(`users_profile?nfc_uid=ilike.${encodeURIComponent(clean)}&select=teacher_id,full_name&limit=1`));
    if (staff.length) return { result: 'error', message: `This tag belongs to ${staff[0].full_name || staff[0].teacher_id} (teacher / staff).` };
    const updated = await _sbStudentWrite(`students_data?student_id=eq.${encodeURIComponent(studentId)}`, 'PATCH', { nfc_uid: clean });
    if (updated && updated.error) return { result: 'error', message: updated.details || updated.error };
    return { result: 'success' };
  },

  // Teacher / staff cards from ID Card Process. A card is how a teacher punches, so only Admin / VP / Cord
  // (the same people as Live Classes > Staff cards) may give one out; the save is shared with that screen.
  async findTeacherForCard([callerId, code]) {
    if (!(await _isCordVpOrAdmin(callerId))) return { result: 'error', message: 'Only an Admin / VP / Cord can give teacher cards.' };
    const all = _rows(await supabaseRequest('users_profile?select=teacher_id,full_name,shortname,category,nfc_uid&order=full_name.asc&limit=2000'))
      .map(t => ({ teacher_id: String(t.teacher_id), full_name: t.full_name || '', shortname: t.shortname || '', category: t.category || '', nfc_uid: t.nfc_uid || '' }));
    const want = String(code || '').split(',')[0].trim().toLowerCase();
    if (!want) return { result: 'success', teachers: all };
    const teacher = all.find(t => t.teacher_id.toLowerCase() === want) || all.find(t => t.shortname.toLowerCase() === want);
    return teacher ? { result: 'success', teacher } : { result: 'error', message: `No teacher or staff found for ${want}.` };
  },

  // ── ID CARD PROCESS: Manage Access (Admin/Cord only) ───────────────────────
  // A grantee must never be able to grant themselves or anyone else more
  // access — same principle this codebase already enforces for every other
  // committee-style grant (e.g. Admission's circular_committee_members).

  async listIdCardAdmins([callerId]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const rows = await supabaseRequest(`system_settings?key=eq.user_module_permissions&select=value`);
    const perms = (Array.isArray(rows) && rows[0] && rows[0].value) || {};
    const userIds = Object.keys(perms).filter(uid => perms[uid] && perms[uid].id_card_process && perms[uid].id_card_process.view);
    if (!userIds.length) return { result: 'success', admins: [] };
    const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${userIds.map(encodeURIComponent).join(',')})&select=teacher_id,full_name,designation`);
    const byId = {};
    (Array.isArray(profiles) ? profiles : []).forEach(p => { byId[p.teacher_id] = p; });
    const admins = userIds.map(uid => ({ user_id: uid, full_name: (byId[uid] && byId[uid].full_name) || uid, designation: byId[uid] && byId[uid].designation }));
    return { result: 'success', admins };
  },

  async addIdCardAdmin([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const userId = String((payload || {}).user_id || '').trim();
    if (!userId) return { result: 'error', message: 'Pick a staff member.' };
    await _grantIdCardAccessMany([userId]);
    return { result: 'success' };
  },

  async removeIdCardAdmin([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const userId = String((payload || {}).user_id || '').trim();
    if (!userId) return { result: 'error', message: 'Missing user id.' };
    const rows = await supabaseRequest(`system_settings?key=eq.user_module_permissions&select=value`);
    const perms = (Array.isArray(rows) && rows[0] && rows[0].value) || {};
    if (perms[userId]) {
      delete perms[userId].id_card_process;
      if (!Object.keys(perms[userId]).length) delete perms[userId];
    }
    await supabaseRequest('system_settings?on_conflict=key', 'post', [{ key: 'user_module_permissions', value: perms }]);
    return { result: 'success' };
  },

  // Bulk-adds every member of one OR MORE existing general-purpose HR
  // committees (teacher_staff.committee_groups — the same system Admission's
  // own Committee tab already pulls single committees from) as ID Card
  // Admins in one go, instead of re-adding each staff member individually.
  async pullIdCardAdminsFromCommittees([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const committeeIds = Array.isArray((payload || {}).committee_ids) ? payload.committee_ids.map(id => parseInt(id, 10)).filter(Boolean) : [];
    if (!committeeIds.length) return { result: 'error', message: 'Pick at least one committee.' };
    const rows = await supabaseRequest(`committee_groups?id=in.(${committeeIds.join(',')})&select=members_list`);
    const memberIds = new Set();
    (Array.isArray(rows) ? rows : []).forEach(c => (Array.isArray(c.members_list) ? c.members_list : []).forEach(m => { if (m && m.user_id) memberIds.add(m.user_id); }));
    if (!memberIds.size) return { result: 'error', message: 'Those committees have no members to pull.' };
    await _grantIdCardAccessMany([...memberIds]);
    return { result: 'success', added: memberIds.size };
  },

  // ── EXAM COMMITTEE: Manage members (Admin/Cord only) ───────────────────────
  async listExamCommittee([callerId]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const rows = await supabaseRequest(`system_settings?key=eq.user_module_permissions&select=value`);
    const perms = (Array.isArray(rows) && rows[0] && rows[0].value) || {};
    const userIds = Object.keys(perms).filter(uid => perms[uid] && perms[uid].exam_committee && perms[uid].exam_committee.view);
    if (!userIds.length) return { result: 'success', members: [] };
    const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${userIds.map(encodeURIComponent).join(',')})&select=teacher_id,full_name,designation`);
    const byId = {};
    (Array.isArray(profiles) ? profiles : []).forEach(p => { byId[p.teacher_id] = p; });
    return { result: 'success', members: userIds.map(uid => ({ user_id: uid, full_name: (byId[uid] && byId[uid].full_name) || uid, designation: byId[uid] && byId[uid].designation })) };
  },

  async addExamCommitteeMember([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const userId = String((payload || {}).user_id || '').trim();
    if (!userId) return { result: 'error', message: 'Pick a staff member.' };
    await _grantExamCommitteeMany([userId]);
    return { result: 'success' };
  },

  async removeExamCommitteeMember([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const userId = String((payload || {}).user_id || '').trim();
    if (!userId) return { result: 'error', message: 'Missing user id.' };
    const rows = await supabaseRequest(`system_settings?key=eq.user_module_permissions&select=value`);
    const perms = (Array.isArray(rows) && rows[0] && rows[0].value) || {};
    if (perms[userId]) {
      delete perms[userId].exam_committee;
      if (!Object.keys(perms[userId]).length) delete perms[userId];
    }
    await supabaseRequest('system_settings?on_conflict=key', 'post', [{ key: 'user_module_permissions', value: perms }]);
    await _syncExamSeatplanGrants([userId], false);
    return { result: 'success' };
  },

  async pullExamCommitteeFromCommittees([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const committeeIds = Array.isArray((payload || {}).committee_ids) ? payload.committee_ids.map(id => parseInt(id, 10)).filter(Boolean) : [];
    if (!committeeIds.length) return { result: 'error', message: 'Pick at least one committee.' };
    const rows = await supabaseRequest(`committee_groups?id=in.(${committeeIds.join(',')})&select=members_list`);
    const memberIds = new Set();
    (Array.isArray(rows) ? rows : []).forEach(c => (Array.isArray(c.members_list) ? c.members_list : []).forEach(m => { if (m && m.user_id) memberIds.add(m.user_id); }));
    if (!memberIds.size) return { result: 'error', message: 'Those committees have no members to pull.' };
    await _grantExamCommitteeMany([...memberIds]);
    return { result: 'success', added: memberIds.size };
  },

  // Can the signed-in person open the Exam Committee page (upload the routine and the seat plan)?
  async getExamAccess([callerId]) {
    return { result: 'success', committee: await _isExamCommittee(callerId), manager: await _isCordOrAdmin(callerId) };
  },

  // ── DIARY COMMITTEES ───────────────────────────────────────────────────────
  // Deliberately separate from teacher_staff.committee_groups (unrelated
  // HR/evaluation-chat feature) — new, Diary-scoped tables, not reused ones.

  async listDiaryCommittees([callerId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    await _diarySyncCommittees();
    const committees = await supabaseRequest('diary_committees?select=id,name&order=name.asc');
    const list = Array.isArray(committees) ? committees : [];
    if (!list.length) return { result: 'success', committees: [] };
    const memberships = await supabaseRequest(`diary_committee_members?user_id=eq.${encodeURIComponent(callerId)}&select=committee_id,is_chairman`);
    const roleByCommittee = {};
    (Array.isArray(memberships) ? memberships : []).forEach(m => { roleByCommittee[m.committee_id] = m.is_chairman ? 'chairman' : 'member'; });
    const sorterRows = await _pubReq(`diary_committee_sorters?user_id=eq.${encodeURIComponent(callerId)}&select=committee_id`);
    const sortsIn = new Set((Array.isArray(sorterRows) ? sorterRows : []).map(r => Number(r.committee_id)));
    const admin = await _isCordOrAdmin(callerId);
    // which Administration committee (committee_groups row) each one is linked to
    const linkRows = await _pubReq('diary_committee_links?select=group_id,diary_committee_id');
    const groupOf = new Map((Array.isArray(linkRows) ? linkRows : []).map(r => [Number(r.diary_committee_id), Number(r.group_id)]));
    list.forEach(c => {
      c.group_id = groupOf.get(Number(c.id)) || null;
      c.my_role = roleByCommittee[c.id] || null;
      c.i_sort = !!c.my_role && sortsIn.has(Number(c.id));
      c.can_sort = c.my_role === 'chairman' || admin || c.i_sort;
    });
    return { result: 'success', committees: list };
  },

  async createDiaryCommittee([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Only an Admin/Cord can create a committee.' };
    const name = String((payload || {}).name || '').trim();
    if (!name) return { result: 'error', message: 'Name is required.' };
    const created = await supabaseRequest('diary_committees', 'post', { name, created_by: callerId });
    if (created?.error) return { result: 'error', message: created.details || created.error };
    // Also create it in Administration (committee_groups) and link the two.
    const group = await supabaseRequest('committee_groups', 'post', { committee_name: name, members_list: [], status: 'active', date_of_creation: new Date().toISOString().slice(0, 10) });
    const g = Array.isArray(group) && group[0];
    const linked = g ? await _pubReq('diary_committee_links', 'POST', { group_id: g.id, diary_committee_id: created[0].id }, 'return=representation') : { error: 'x' };
    if (!g || (linked && linked.error)) {
      if (g) await supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(g.id)}`, 'delete');
      await supabaseRequest(`diary_committees?id=eq.${encodeURIComponent(created[0].id)}`, 'delete');
      return { result: 'error', message: 'Could not create the committee in Administration.' };
    }
    return { result: 'success', committee: created[0] };
  },

  async updateDiaryCommittee([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Only an Admin/Cord can edit a committee.' };
    const p = payload || {};
    if (!p.id) return { result: 'error', message: 'Missing committee id.' };
    const name = String(p.name || '').trim();
    if (!name) return { result: 'error', message: 'Name is required.' };
    const updated = await supabaseRequest(`diary_committees?id=eq.${encodeURIComponent(p.id)}`, 'patch', { name });
    if (updated?.error) return { result: 'error', message: updated.details || updated.error };
    const gid = await _diaryGroupIdFor(p.id);
    if (gid) await supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(gid)}`, 'patch', { committee_name: name });
    return { result: 'success', committee: updated[0] };
  },

  async deleteDiaryCommittee([callerId, id]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Only an Admin/Cord can delete a committee.' };
    if (!id) return { result: 'error', message: 'Missing committee id.' };
    const gid = await _diaryGroupIdFor(id);
    if (gid) {
      const grp = await supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(gid)}&select=id`);
      if (Array.isArray(grp) && grp.length) return { result: 'error', message: 'This committee is managed in Administration. Close or delete it there.' };
      await _pubReq(`diary_committee_links?group_id=eq.${encodeURIComponent(gid)}`, 'DELETE');
    }
    const deleted = await supabaseRequest(`diary_committees?id=eq.${encodeURIComponent(id)}`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    return { result: 'success' };
  },

  async listDiaryCommitteeMembers([callerId, committeeId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    if (!committeeId) return { result: 'error', message: 'Missing committee id.' };
    const rows = await supabaseRequest(`diary_committee_members?committee_id=eq.${encodeURIComponent(committeeId)}&select=*&order=created_at.asc`);
    const list = Array.isArray(rows) ? rows : [];
    if (list.length) {
      const ids = [...new Set(list.map(m => m.user_id))];
      const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`);
      const nameById = {};
      (Array.isArray(profiles) ? profiles : []).forEach(p2 => { nameById[p2.teacher_id] = p2.full_name; });
      list.forEach(m => { m.full_name = nameById[m.user_id] || m.user_id; });
      const sorterRows = await _pubReq(`diary_committee_sorters?committee_id=eq.${encodeURIComponent(committeeId)}&select=user_id`);
      const sorters = new Set((Array.isArray(sorterRows) ? sorterRows : []).map(r => r.user_id));
      list.forEach(m => { m.is_sorter = sorters.has(m.user_id); });
    }
    return { result: 'success', members: list };
  },

  // Upsert by (committee_id, user_id) — an Admin/Cord, OR that same
  // committee's own chairman, can add/promote/demote a member (confirmed
  // via explicit request: "admin or chairman can make any member in
  // charge/chairman"). A plain member still can't touch this. Every
  // add/promote/demote is logged (diary_committee_activity_log) — "all
  // activity should be noted".
  async saveDiaryCommitteeMember([callerId, payload]) {
    const p = payload || {};
    if (!p.committee_id || !p.user_id) return { result: 'error', message: 'Missing committee or user.' };
    const isChairman = (await _diaryCommitteeRole(callerId, p.committee_id)) === 'chairman';
    if (!isChairman && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only an Admin/Cord or this committee\'s own chairman can manage members.' };
    }
    const existing = await supabaseRequest(`diary_committee_members?committee_id=eq.${encodeURIComponent(p.committee_id)}&user_id=eq.${encodeURIComponent(p.user_id)}`);
    const wasChairman = Array.isArray(existing) && existing.length ? !!existing[0].is_chairman : null;
    const data = { committee_id: p.committee_id, user_id: p.user_id, is_chairman: !!p.is_chairman };
    let result;
    if (Array.isArray(existing) && existing.length) {
      const updated = await supabaseRequest(`diary_committee_members?id=eq.${encodeURIComponent(existing[0].id)}`, 'patch', { is_chairman: data.is_chairman });
      if (updated?.error) return { result: 'error', message: updated.details || updated.error };
      result = { result: 'success', member: updated[0] };
    } else {
      const created = await supabaseRequest('diary_committee_members', 'post', data);
      if (created?.error) return { result: 'error', message: created.details || created.error };
      result = { result: 'success', member: created[0] };
    }
    await _diaryGroupWriteback(p.committee_id, p.user_id, data.is_chairman ? 'chairman' : 'member').catch(() => {});
    const action = wasChairman === null ? 'added_member' : (data.is_chairman && !wasChairman ? 'promoted_to_chairman' : (!data.is_chairman && wasChairman ? 'demoted_from_chairman' : null));
    if (action) {
      supabaseRequest('diary_committee_activity_log', 'post', { committee_id: p.committee_id, actor_id: callerId, target_user_id: p.user_id, action }).catch(() => {});
    }
    return result;
  },

  // Admin/Cord or the committee's chairman picks which members may sort
  // (triage) incoming cases. The chairman and Admins can always sort.
  async setDiaryCommitteeSorter([callerId, payload]) {
    const p = payload || {};
    if (!p.committee_id || !p.user_id) return { result: 'error', message: 'Missing committee or user.' };
    const isChairman = (await _diaryCommitteeRole(callerId, p.committee_id)) === 'chairman';
    if (!isChairman && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only an Admin/Cord or this committee\'s own chairman can choose who sorts cases.' };
    }
    const targetRole = await _diaryCommitteeRole(p.user_id, p.committee_id);
    if (!targetRole) return { result: 'error', message: 'That person is not a member of this committee.' };
    const cid = encodeURIComponent(p.committee_id), uid = encodeURIComponent(p.user_id);
    const res = p.is_sorter
      ? await _pubReq('diary_committee_sorters?on_conflict=committee_id,user_id', 'POST', { committee_id: p.committee_id, user_id: p.user_id, set_by: callerId })
      : await _pubReq(`diary_committee_sorters?committee_id=eq.${cid}&user_id=eq.${uid}`, 'DELETE');
    if (res && res.error) return { result: 'error', message: 'Could not save.' };
    if (p.is_sorter && p.user_id !== callerId) {
      _forumNotify([p.user_id], {
        type: 'diary_sorter_set', title: 'You can now sort committee cases',
        message: 'You were made a case sorter: you can pick the subtype and handler for incoming cases.', data: { committee_id: p.committee_id },
      });
    }
    return { result: 'success' };
  },

  async removeDiaryCommitteeMember([callerId, id]) {
    if (!id) return { result: 'error', message: 'Missing member id.' };
    const rows = await supabaseRequest(`diary_committee_members?id=eq.${encodeURIComponent(id)}&select=committee_id,user_id`);
    const member = Array.isArray(rows) && rows[0];
    if (!member) return { result: 'error', message: 'Member not found.' };
    const isChairman = (await _diaryCommitteeRole(callerId, member.committee_id)) === 'chairman';
    if (!isChairman && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only an Admin/Cord or this committee\'s own chairman can manage members.' };
    }
    const deleted = await supabaseRequest(`diary_committee_members?id=eq.${encodeURIComponent(id)}`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    _pubReq(`diary_committee_sorters?committee_id=eq.${encodeURIComponent(member.committee_id)}&user_id=eq.${encodeURIComponent(member.user_id)}`, 'DELETE').catch(() => {});
    await _diaryGroupWriteback(member.committee_id, member.user_id, 'remove').catch(() => {});
    supabaseRequest('diary_committee_activity_log', 'post', { committee_id: member.committee_id, actor_id: callerId, target_user_id: member.user_id, action: 'removed_member' }).catch(() => {});
    return { result: 'success' };
  },

  // Committee member/chairman/Admin only — same bar as the referral trail.
  async listCommitteeActivityLog([callerId, committeeId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    if (!committeeId) return { result: 'error', message: 'Missing committee id.' };
    const role = await _diaryCommitteeRole(callerId, committeeId);
    if (!role && !(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Only committee members or an Admin can view this log.' };
    const rows = await supabaseRequest(`diary_committee_activity_log?committee_id=eq.${encodeURIComponent(committeeId)}&select=*&order=created_at.desc`);
    const list = Array.isArray(rows) ? rows : [];
    if (list.length) {
      const ids = [...new Set([...list.map(r => r.actor_id), ...list.map(r => r.target_user_id)].filter(Boolean))];
      const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`);
      const nameById = {};
      (Array.isArray(profiles) ? profiles : []).forEach(p2 => { nameById[p2.teacher_id] = p2.full_name; });
      list.forEach(r => { r.actor_name = r.actor_id ? (nameById[r.actor_id] || r.actor_id) : null; r.target_name = nameById[r.target_user_id] || r.target_user_id; });
    }
    return { result: 'success', log: list };
  },

  async listDiaryCommitteeSubtypes([callerId, committeeId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    if (!committeeId) return { result: 'error', message: 'Missing committee id.' };
    const rows = await supabaseRequest(`diary_committee_subtypes?committee_id=eq.${encodeURIComponent(committeeId)}&select=*&order=created_at.asc`);
    return { result: 'success', subtypes: Array.isArray(rows) ? rows : [] };
  },

  async saveDiaryCommitteeSubtype([callerId, payload]) {
    const p = payload || {};
    const role = await _diaryCommitteeRole(callerId, p.committee_id);
    if (role !== 'chairman' && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only the committee chairman (or an Admin) can manage subtypes.' };
    }
    const label = String(p.label || '').trim();
    if (!label) return { result: 'error', message: 'Label is required.' };
    const key = label.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'subtype';
    if (p.id) {
      const updated = await supabaseRequest(`diary_committee_subtypes?id=eq.${encodeURIComponent(p.id)}`, 'patch', { label });
      if (updated?.error) return { result: 'error', message: updated.details || updated.error };
      return { result: 'success', subtype: updated[0] };
    }
    const created = await supabaseRequest('diary_committee_subtypes', 'post', { committee_id: p.committee_id, key, label });
    if (created?.error) return { result: 'error', message: created.details && String(created.details).includes('duplicate') ? 'A subtype with this name already exists.' : (created.details || created.error) };
    return { result: 'success', subtype: created[0] };
  },

  async deleteDiaryCommitteeSubtype([callerId, payload]) {
    const p = payload || {};
    const role = await _diaryCommitteeRole(callerId, p.committee_id);
    if (role !== 'chairman' && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only the committee chairman (or an Admin) can manage subtypes.' };
    }
    if (!p.id) return { result: 'error', message: 'Missing subtype id.' };
    const deleted = await supabaseRequest(`diary_committee_subtypes?id=eq.${encodeURIComponent(p.id)}`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    return { result: 'success' };
  },

  // ── ASSIGNMENT RULES (subtype + member + scope) ────────────────────────────
  // One row per (subtype, member, scope) — a subtype may have many rows
  // (many members), a member may appear in many rows (different subtypes
  // and/or different scopes), per the user's explicit confirmed shape.

  async listAssignmentRules([callerId, committeeId]) {
    const role = await _diaryCommitteeRole(callerId, committeeId);
    if (!role && !(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Not a member of this committee.' };
    const rows = await supabaseRequest(`diary_committee_assignment_rules?committee_id=eq.${encodeURIComponent(committeeId)}&select=*&order=created_at.asc`);
    const list = Array.isArray(rows) ? rows : [];
    if (list.length) {
      const subtypeIds = [...new Set(list.map(r => r.subtype_id))];
      const memberIds = [...new Set(list.map(r => r.member_user_id))];
      const [subtypes, profiles] = await Promise.all([
        supabaseRequest(`diary_committee_subtypes?id=in.(${subtypeIds.join(',')})&select=id,label`),
        supabaseRequest(`users_profile?teacher_id=in.(${memberIds.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`),
      ]);
      const labelById = {};
      (Array.isArray(subtypes) ? subtypes : []).forEach(s => { labelById[s.id] = s.label; });
      const nameById = {};
      (Array.isArray(profiles) ? profiles : []).forEach(p2 => { nameById[p2.teacher_id] = p2.full_name; });
      list.forEach(r => { r.subtype_label = labelById[r.subtype_id] || r.subtype_id; r.member_name = nameById[r.member_user_id] || r.member_user_id; });
    }
    return { result: 'success', rules: list };
  },

  // Also the "Duplicate" entry point — a duplicate is just this same
  // action called with no `id`, so it always inserts a brand-new row and
  // never mutates the row it was copied from.
  async saveAssignmentRule([callerId, payload]) {
    const p = payload || {};
    const role = await _diaryCommitteeRole(callerId, p.committee_id);
    if (role !== 'chairman' && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only the committee chairman (or an Admin) can manage assignment rules.' };
    }
    if (!p.subtype_id || !p.member_user_id) return { result: 'error', message: 'Subtype and member are required.' };
    const data = { committee_id: p.committee_id, subtype_id: p.subtype_id, member_user_id: p.member_user_id, scope: p.scope || {} };
    if (p.id) {
      const updated = await supabaseRequest(`diary_committee_assignment_rules?id=eq.${encodeURIComponent(p.id)}`, 'patch', { subtype_id: data.subtype_id, member_user_id: data.member_user_id, scope: data.scope });
      if (updated?.error) return { result: 'error', message: updated.details || updated.error };
      return { result: 'success', rule: updated[0] };
    }
    const created = await supabaseRequest('diary_committee_assignment_rules', 'post', data);
    if (created?.error) return { result: 'error', message: created.details || created.error };
    return { result: 'success', rule: created[0] };
  },

  async deleteAssignmentRule([callerId, payload]) {
    const p = payload || {};
    const role = await _diaryCommitteeRole(callerId, p.committee_id);
    if (role !== 'chairman' && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only the committee chairman (or an Admin) can manage assignment rules.' };
    }
    if (!p.id) return { result: 'error', message: 'Missing rule id.' };
    const deleted = await supabaseRequest(`diary_committee_assignment_rules?id=eq.${encodeURIComponent(p.id)}`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    return { result: 'success' };
  },

  // Resolves the case's single student against its committee's assignment
  // rules, scope-matched via _diaryScopeMatchesStudent — the chairman can
  // still override to literally anyone regardless of what this suggests.
  async suggestHandlersForCase([callerId, diaryEntryId]) {
    const entryRows = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(diaryEntryId)}&select=id,committee_id,audience`);
    const entry = Array.isArray(entryRows) && entryRows[0];
    if (!entry || !entry.committee_id) return { result: 'error', message: 'Case not found.' };
    if (!(await _diaryCanSort(callerId, entry.committee_id))) return { result: 'error', message: 'Only the committee chairman, a case sorter (or an Admin) can triage cases.' };
    const map = await _diarySuggestFor(entry.committee_id, [entry]);
    return { result: 'success', suggestions: map[entry.id] || [] };
  },

  // ── TRIAGE / REFERRAL ───────────────────────────────────────────────────────

  async getIncomingCommitteeCases([callerId, committeeId]) {
    const role = await _diaryCommitteeRole(callerId, committeeId);
    if (!role && !(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Not a member of this committee.' };
    const rows = await supabaseRequest(`student_diary_entries?committee_id=eq.${encodeURIComponent(committeeId)}&status=eq.untriaged&select=*&order=created_at.asc`);
    const cases = Array.isArray(rows) ? rows : [];
    const [map, canSort] = await Promise.all([_diarySuggestFor(committeeId, cases), _diaryCanSort(callerId, committeeId)]);
    cases.forEach(c => { c.suggestions = map[c.id] || []; c.suggestion = c.suggestions[0] || null; });
    return { result: 'success', cases, can_sort: canSort };
  },

  async triageCase([callerId, payload]) {
    const p = payload || {};
    const entryRows = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(p.diary_entry_id)}&select=committee_id`);
    const entry = Array.isArray(entryRows) && entryRows[0];
    if (!entry) return { result: 'error', message: 'Case not found.' };
    if (!(await _diaryCanSort(callerId, entry.committee_id))) return { result: 'error', message: 'Only the committee chairman, a case sorter (or an Admin) can triage cases.' };
    if (!p.subtype_id || !p.handler_user_id) return { result: 'error', message: 'Pick a subtype and a handler.' };
    const updated = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(p.diary_entry_id)}`, 'patch', {
      subtype_id: p.subtype_id, status: 'in_progress', current_handler_id: p.handler_user_id,
    });
    if (updated?.error) return { result: 'error', message: updated.details || updated.error };
    await supabaseRequest('diary_case_referrals', 'post', {
      diary_entry_id: p.diary_entry_id, from_user_id: callerId, to_user_id: p.handler_user_id,
      action: 'triaged', subtype_id: p.subtype_id,
    });
    if (p.handler_user_id !== callerId) {
      _forumNotify([p.handler_user_id], {
        type: 'diary_case_assigned', title: 'A case has been assigned to you',
        message: 'A committee case needs your attention.', data: { diary_entry_id: p.diary_entry_id },
      });
    }
    return { result: 'success', entry: updated[0] };
  },

  async referCase([callerId, payload]) {
    const p = payload || {};
    const entryRows = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(p.diary_entry_id)}&select=committee_id,current_handler_id`);
    const entry = Array.isArray(entryRows) && entryRows[0];
    if (!entry) return { result: 'error', message: 'Case not found.' };
    const role = await _diaryCommitteeRole(callerId, entry.committee_id);
    const isHandler = entry.current_handler_id === callerId;
    if (!isHandler && role !== 'chairman' && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only the current handler (or the committee chairman/Admin) can refer this case.' };
    }
    if (!p.to_user_id) return { result: 'error', message: 'Pick who to refer this case to.' };
    const updated = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(p.diary_entry_id)}`, 'patch', { current_handler_id: p.to_user_id });
    if (updated?.error) return { result: 'error', message: updated.details || updated.error };
    await supabaseRequest('diary_case_referrals', 'post', {
      diary_entry_id: p.diary_entry_id, from_user_id: callerId, to_user_id: p.to_user_id,
      action: 'referred', note: (p.note || '').trim() || null,
    });
    if (p.to_user_id !== callerId) {
      _forumNotify([p.to_user_id], {
        type: 'diary_case_assigned', title: 'A case has been referred to you',
        message: (p.note || '').trim() || 'A committee case has been referred to you.', data: { diary_entry_id: p.diary_entry_id },
      });
    }
    return { result: 'success', entry: updated[0] };
  },

  async closeCase([callerId, diaryEntryId]) {
    const entryRows = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(diaryEntryId)}&select=committee_id,current_handler_id`);
    const entry = Array.isArray(entryRows) && entryRows[0];
    if (!entry) return { result: 'error', message: 'Case not found.' };
    const role = await _diaryCommitteeRole(callerId, entry.committee_id);
    if (entry.current_handler_id !== callerId && role !== 'chairman' && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only the current handler (or the committee chairman/Admin) can close this case.' };
    }
    const updated = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(diaryEntryId)}`, 'patch', { status: 'closed' });
    if (updated?.error) return { result: 'error', message: updated.details || updated.error };
    return { result: 'success', entry: updated[0] };
  },

  // Deliberately gated tighter than getCaseDetail below — the filer sees
  // status/handler, never the internal deliberation trail.
  async getCaseReferralTrail([callerId, diaryEntryId]) {
    const entryRows = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(diaryEntryId)}&select=committee_id`);
    const entry = Array.isArray(entryRows) && entryRows[0];
    if (!entry) return { result: 'error', message: 'Case not found.' };
    const role = await _diaryCommitteeRole(callerId, entry.committee_id);
    if (!role && !(await _isCordOrAdmin(callerId)) && !(await _isDiaryEntryClassTeacherOf(callerId, diaryEntryId))) {
      return { result: 'error', message: 'Only committee members, the student\'s class teacher, or an Admin can view the referral trail.' };
    }
    const rows = await supabaseRequest(`diary_case_referrals?diary_entry_id=eq.${encodeURIComponent(diaryEntryId)}&select=*&order=created_at.desc`);
    const list = Array.isArray(rows) ? rows : [];
    if (list.length) {
      const ids = [...new Set([...list.map(r => r.from_user_id), ...list.map(r => r.to_user_id)].filter(Boolean))];
      const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`);
      const nameById = {};
      (Array.isArray(profiles) ? profiles : []).forEach(p2 => { nameById[p2.teacher_id] = p2.full_name; });
      list.forEach(r => { r.from_name = r.from_user_id ? (nameById[r.from_user_id] || r.from_user_id) : null; r.to_name = nameById[r.to_user_id] || r.to_user_id; });
    }
    return { result: 'success', trail: list };
  },

  // Any signed-in teacher/staff — matches getStudentDiaryHistory's same
  // "full history to any scanner" bar (confirmed access level for this
  // feature). Broader than Admission's per-circular committee gating on
  // purpose: a diary_discipline notification already reaches Admin/VP/Cord
  // AND relevant class teachers who are neither the author nor a committee
  // member, and they need to be able to open what they were notified about.
  async getCaseDetail([callerId, diaryEntryId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const rows = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(diaryEntryId)}&select=*`);
    const entry = Array.isArray(rows) && rows[0];
    if (!entry) return { result: 'error', message: 'Case not found.' };
    if (entry.committee_id) {
      const [committeeRows, subtypeRows] = await Promise.all([
        supabaseRequest(`diary_committees?id=eq.${encodeURIComponent(entry.committee_id)}&select=name`),
        entry.subtype_id ? supabaseRequest(`diary_committee_subtypes?id=eq.${encodeURIComponent(entry.subtype_id)}&select=label`) : null,
      ]);
      entry.committee_name = Array.isArray(committeeRows) && committeeRows[0] ? committeeRows[0].name : null;
      entry.can_sort = await _diaryCanSort(callerId, entry.committee_id);
      if (entry.status === 'untriaged' && entry.can_sort) {
        const map = await _diarySuggestFor(entry.committee_id, [entry]);
        entry.suggestion = (map[entry.id] || [])[0] || null;
      }
      entry.subtype_label = Array.isArray(subtypeRows) && subtypeRows[0] ? subtypeRows[0].label : null;
    }
    if (entry.current_handler_id) {
      const handlerRows = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(entry.current_handler_id)}&select=full_name`);
      entry.current_handler_name = Array.isArray(handlerRows) && handlerRows[0] ? handlerRows[0].full_name : entry.current_handler_id;
    }
    return { result: 'success', entry };
  },

  async getMyCommitteeCases([callerId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const rows = await supabaseRequest(`student_diary_entries?current_handler_id=eq.${encodeURIComponent(callerId)}&status=neq.closed&select=*&order=created_at.desc`);
    return { result: 'success', cases: Array.isArray(rows) ? rows : [] };
  },

  // ── DIARY REPLIES (two-way thread: guardian <-> filing teacher) ───────────
  // A guardian replies via ccpc-students' own add_diary_reply (validated
  // there against diary_entry_students); this is the staff-side half.
  async addDiaryEntryReply([callerId, payload]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const p = payload || {};
    const diaryEntryId = p.diary_entry_id;
    if (!diaryEntryId) return { result: 'error', message: 'Missing entry id.' };
    const message = String(p.message || '').trim();
    if (!message) return { result: 'error', message: 'Write a message first.' };
    const entryRows = await supabaseRequest(`student_diary_entries?id=eq.${encodeURIComponent(diaryEntryId)}&select=teacher_id,current_handler_id,entry_type`);
    const entry = Array.isArray(entryRows) && entryRows[0];
    if (!entry) return { result: 'error', message: 'Entry not found.' };
    const created = await supabaseRequest('diary_entry_replies', 'post', {
      diary_entry_id: diaryEntryId, author_role: 'teacher', author_id: callerId, message,
    });
    if (created?.error) return { result: 'error', message: created.details || created.error };
    const links = await supabaseRequest(`diary_entry_students?diary_entry_id=eq.${encodeURIComponent(diaryEntryId)}&select=student_id`);
    const studentIds = (Array.isArray(links) ? links : []).map(l => l.student_id);
    const preview = message.length > 100 ? message.slice(0, 100) + '…' : message;
    if (studentIds.length) {
      _forumNotify(studentIds.map(id => 'student:' + id), {
        type: 'diary_reply', title: 'The school replied to a diary entry',
        message: preview, data: { diary_entry_id: diaryEntryId },
      });
    }
    if (entry.current_handler_id && entry.current_handler_id !== callerId) {
      _forumNotify([entry.current_handler_id], {
        type: 'diary_reply', title: 'New reply on a case you handle',
        message: preview, data: { diary_entry_id: diaryEntryId },
      });
    }
    return { result: 'success', reply: created[0] };
  },

  async getDiaryEntryReplies([callerId, diaryEntryId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    if (!diaryEntryId) return { result: 'error', message: 'Missing entry id.' };
    const rows = await supabaseRequest(`diary_entry_replies?diary_entry_id=eq.${encodeURIComponent(diaryEntryId)}&select=*&order=created_at.asc`);
    const list = Array.isArray(rows) ? rows : [];
    const teacherIds = [...new Set(list.filter(r => r.author_role === 'teacher').map(r => r.author_id))];
    if (teacherIds.length) {
      const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${teacherIds.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`);
      const nameById = {};
      (Array.isArray(profiles) ? profiles : []).forEach(p2 => { nameById[p2.teacher_id] = p2.full_name; });
      list.forEach(r => { if (r.author_role === 'teacher') r.author_name = nameById[r.author_id] || r.author_id; });
    }
    return { result: 'success', replies: list };
  },

  // ── CONNECTION TEST ───────────────────────────────────────────────────────────

  async testConnection() {
    const res = await supabaseRequest('app_users?select=count');
    return Array.isArray(res) ? { ok: true } : { ok: false };
  },

  // ── DIRECT MESSAGING ──────────────────────────────────────────────────────────

  // Where to upload a file or picture before sending it in a chat.
  async getChatUploadUrl([callerId, file]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    return uploadAddress(callerId, file || {});
  },

  async sendDirectMessage([senderId, recipientId, message, attachment]) {
    const file = cleanAttachment(attachment, senderId);
    if (attachment && !file) return { result: 'error', message: 'The file did not upload properly. Please choose it again.' };
    message = String(message || '');
    if (!message.trim() && !file) return { result: 'error', message: 'Write a message first.' };
    const row = { sender_id: senderId, recipient_id: recipientId, message, is_read: false, created_at: new Date().toISOString(), ...(file ? { attachment: file } : {}) };
    const res = await supabaseRequest('direct_messages', 'post', row);
    // Push a real-time ping to the recipient so their browser updates instantly
    _rtBroadcast(recipientId, 'new_message', { from: senderId });
    // Staff-to-staff DMs rely on the real-time ping above (ccpc-teachers has
    // its own in-app presence) and don't need a row here. A student recipient
    // has no such channel — their side only ever polls the shared
    // notifications bell — so a teacher messaging a student also drops one
    // there, with enough in `data` for the student app's click-through to
    // jump straight to that conversation (see _notifNavigate's
    // 'direct_message' case in ccpc-students/public/index.html).
    if (String(recipientId || '').startsWith('student:')) {
      try {
        const senderProfRows = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(senderId)}&select=full_name`);
        const senderName = (Array.isArray(senderProfRows) && senderProfRows[0]?.full_name) || senderId;
        const text = previewOf(row);
        const preview = text.length > 100 ? text.slice(0, 100) + '…' : text;
        await supabaseRequest('notifications', 'post', [{
          user_id: recipientId, type: 'direct_message', title: `New message from ${senderName}`,
          message: preview, data: { teacher_id: senderId, teacher_name: senderName, dm_id: Array.isArray(res) && res[0] ? res[0].id : null },
          is_read: false, created_at: new Date().toISOString(),
        }]);
      } catch (e) {
        console.error('sendDirectMessage notification failed:', e);
      }
    }
    return res;
  },

  async getConversation([userId, otherId]) {
    if (![userId, otherId].every(v => /^[\w:.@-]+$/.test(String(v || '')))) return [];
    const res = await supabaseRequest(
      `direct_messages?or=(and(sender_id.eq.${userId},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${userId}))&order=created_at.desc&limit=200`
    );
    return Array.isArray(res) ? present(res.reverse()) : [];   // the latest 200, oldest first
  },

  async getMyDmInbox([userId]) {
    // Latest message per conversation partner
    const res = await supabaseRequest(
      `direct_messages?or=(sender_id.eq.${userId},recipient_id.eq.${userId})&order=created_at.desc&limit=200`
    );
    if (!Array.isArray(res)) return [];
    const seen = new Map();
    res.forEach(m => {
      const other = m.sender_id === userId ? m.recipient_id : m.sender_id;
      if (!seen.has(other)) seen.set(other, m);
    });
    return present(Array.from(seen.values()));
  },

  async markDmRead([myId, otherId]) {
    return supabaseRequest(
      `direct_messages?sender_id=eq.${encodeURIComponent(otherId)}&recipient_id=eq.${encodeURIComponent(myId)}&is_read=eq.false`,
      'patch', { is_read: true }
    );
  },

  async countUnreadDms([userId]) {
    const res = await supabaseRequest(`direct_messages?recipient_id=eq.${encodeURIComponent(userId)}&is_read=eq.false&deleted_at=is.null&select=id`);
    return Array.isArray(res) ? res.length : 0;
  },

  // Inbox enriched with partner profile, presence, last-message preview and unread count.
  // One call powers the whole conversation list in the Messages center.
  async getMessagingOverview([userId]) {
    const [msgs, profiles, users] = await Promise.all([
      supabaseRequest(`direct_messages?or=(sender_id.eq.${userId},recipient_id.eq.${userId})&order=created_at.desc&limit=500`),
      supabaseRequest('users_profile?select=teacher_id,full_name,designation,photo_url,whatsapp,phone&limit=1000'),
      supabaseRequest('app_users?select=user_id,last_active&limit=1000')
    ]);
    const profileMap = {};
    if (Array.isArray(profiles)) profiles.forEach(p => { profileMap[p.teacher_id] = p; });
    const activeMap = {};
    if (Array.isArray(users)) users.forEach(u => { activeMap[u.user_id] = u.last_active; });

    const convMap = new Map();  // insertion order = latest-message-first (msgs are desc)
    let totalUnread = 0;
    if (Array.isArray(msgs)) {
      for (const m of msgs) {
        const partner = m.sender_id === userId ? m.recipient_id : m.sender_id;
        if (!convMap.has(partner)) {
          convMap.set(partner, {
            partner_id: partner,
            last_message: previewOf(m),
            last_message_at: m.created_at,
            last_sender_id: m.sender_id,
            unread: 0
          });
        }
        const c = convMap.get(partner);
        if (m.recipient_id === userId && !m.is_read && !m.deleted_at) { c.unread++; totalUnread++; }
      }
    }
    // A student partner's id carries the 'student:<id>' prefix (same
    // convention as every other student-aimed recipient in this file) and
    // has no row in users_profile (that table is staff/teacher-only) -- the
    // old code fell through to `full_name: c.partner_id`, which is exactly
    // why a student's own messages showed only their raw "student:12345"
    // id instead of a name. Resolve those separately against students_data,
    // bounded to just this conversation list's own student partners.
    const studentIds = Array.from(convMap.keys())
      .filter(id => String(id).startsWith('student:'))
      .map(id => String(id).slice('student:'.length));
    const studentMap = {};
    if (studentIds.length) {
      const rows = await _sbStudent(`students_data?student_id=in.(${studentIds.map(encodeURIComponent).join(',')})&select=student_id,student_name,class,section,roll`);
      if (Array.isArray(rows)) rows.forEach(s => { studentMap[s.student_id] = s; });
    }
    const conversations = Array.from(convMap.values()).map(c => {
      const isStudent = String(c.partner_id).startsWith('student:');
      if (isStudent) {
        const s = studentMap[String(c.partner_id).slice('student:'.length)] || {};
        const csr = [s.class, s.section].filter(Boolean).join('-') + (s.roll ? `, Roll ${s.roll}` : '');
        return {
          ...c,
          full_name:   s.student_name ? `${s.student_name}${csr ? ` (${csr})` : ''}` : c.partner_id,
          designation: 'Student',
          photo_url:   null,
          whatsapp:    null,
          phone:       null,
          last_active: activeMap[c.partner_id] || null
        };
      }
      const p = profileMap[c.partner_id] || {};
      return {
        ...c,
        full_name:   p.full_name   || c.partner_id,
        designation: p.designation || null,
        photo_url:   p.photo_url   || null,
        whatsapp:    p.whatsapp    || null,
        phone:       p.phone       || null,
        last_active: activeMap[c.partner_id] || null
      };
    });
    return { conversations, totalUnread };
  },

  async deleteDirectMessage([msgId, userId]) {
    // Only the sender can delete their own message. The row stays, marked, so both sides see that it was there.
    const rows = await supabaseRequest(`direct_messages?id=eq.${encodeURIComponent(msgId)}&sender_id=eq.${encodeURIComponent(userId)}&deleted_at=is.null&select=id,recipient_id`);
    const row = Array.isArray(rows) && rows[0];
    if (!row) return { result: 'error', message: 'That message cannot be deleted.' };
    await supabaseRequest(`direct_messages?id=eq.${row.id}`, 'patch', { deleted_at: new Date().toISOString(), deleted_by: userId });
    // the bell notice a student got must not keep the words either
    await supabaseRequest(`notifications?type=eq.direct_message&data->>dm_id=eq.${encodeURIComponent(row.id)}`, 'patch', { message: DELETED_TEXT }).catch(() => {});
    _rtBroadcast(row.recipient_id, 'new_message', { from: userId });
    return { result: 'success' };
  },

  // ── ROUTINE / CLASS ADJUSTMENT ("Cut & Toss") ───────────────────────────────
  // Every handler below takes a leading sectionKey ('school'|'college'|
  // 'honours') and resolves that section's own sheet/GAS addresses via
  // _getRoutineSectionConfig before doing anything else — see System >
  // Routine Settings for where an Admin configures those addresses.

  // Full staff directory with shortname mapping, sourced from the "Logged in info" sheet.
  // The people the client lists (the "Other's" picker, the adjustment board, the cover list): only teachers who are in
  // the section's published routine and, at school, who are a real person (a vacant post such as NT-1 is left out).
  // Read from the database and cached for a short time, so it is much faster than the staff sheet below.
  // Every class of the published routines (school, college, honours), for the "Class routine" picker. Any staff may read.
  async getClassRoutineList() {
    const rows = await supabaseRequest('routine_slots?select=section,class_name&limit=10000');
    const seen = {};
    (Array.isArray(rows) ? rows : []).forEach(r => { seen[`${r.section}|${r.class_name}`] = { section: r.section, class_name: r.class_name }; });
    return Object.values(seen);
  },

  // The week of one class: days[day][period] = [{subject, teachers}].
  async getClassWeek([sectionKey, className]) {
    const name = String(className || '').trim();
    if (!ROUTINE_SECTIONS.includes(sectionKey) || !name) return { periods: PERIOD_LABELS, days: {} };
    const rows = await supabaseRequest(`routine_slots?section=eq.${sectionKey}&class_name=eq.${encodeURIComponent(name)}&select=day_of_week,period_label,subject,teacher_shortnames`);
    const days = {};
    (Array.isArray(rows) ? rows : []).forEach(r => {
      const day = WEEKDAYS[r.day_of_week];
      if (!day) return;
      days[day] = days[day] || {};
      (days[day][r.period_label] = days[day][r.period_label] || []).push({ subject: r.subject || '', teachers: (r.teacher_shortnames || []).join('/') });
    });
    return { periods: PERIOD_LABELS, days };
  },

  async getRoutineTeachers([sectionKey]) {
    return _routineTeachersFast(sectionKey);
  },

  async getRoutineDirectory([sectionKey]) {
    const cfg = await _getRoutineSectionConfig(sectionKey);
    if (!cfg.routineSheetId) {
      // A section with no staff sheet (college, honours): the people are the teachers of its published routine,
      // named from their profile when the shortname belongs to exactly one profile or the routine already knows the id.
      if (!ROUTINE_SECTIONS.includes(sectionKey)) return [];
      const [slots, profs] = await Promise.all([
        supabaseRequest(`routine_slots?${_rs.sectionFilter(sectionKey)}&select=teacher_shortnames,teacher_ids&limit=10000`),
        supabaseRequest('users_profile?select=teacher_id,full_name,shortname,designation'),
      ]);
      const byId = {}, byShort = {};
      (Array.isArray(profs) ? profs : []).forEach(p => {
        byId[String(p.teacher_id)] = p;
        const k = String(p.shortname || '').trim().toUpperCase();
        if (k) byShort[k] = k in byShort ? null : p;
      });
      const seen = {};
      (Array.isArray(slots) ? slots : []).forEach(r => (r.teacher_shortnames || []).forEach((sn, i) => {
        const key = String(sn).trim(); if (!key) return;
        const e = seen[key.toUpperCase()] || (seen[key.toUpperCase()] = { shortname: key, id: '' });
        const id = (r.teacher_ids || [])[i]; if (id && !e.id) e.id = id;
      }));
      return Object.values(seen).map(e => {
        const p = (e.id && byId[e.id]) || byShort[e.shortname.toUpperCase()] || null;
        return { shortname: e.shortname, fullName: (p && p.full_name) || e.shortname, designation: (p && p.designation) || '' };
      });
    }
    const rows = await _staffDirectoryRows(cfg.routineSheetId);
    const header = rows[0] || [];
    const fnIdx = header.findIndex(h => String(h).trim() === 'Full Name');
    const snIdx = header.findIndex(h => String(h).trim() === 'NAME IN SHORT');
    const desigIdx = header.findIndex(h => String(h).trim() === 'Designation');
    if (fnIdx < 0 || snIdx < 0) return [];
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const shortname = String(r[snIdx] || '').trim();
      const fullName = String(r[fnIdx] || '').trim();
      if (!shortname || !fullName) continue;
      out.push({ shortname, fullName, designation: desigIdx >= 0 ? String(r[desigIdx] || '').trim() : '' });
    }
    // teachers of the published routine whom the saved staff sheet does not have yet: named from their own account
    const have = new Set(out.map(d => d.shortname.toLowerCase()));
    (await _routineTeachersFast(sectionKey).catch(() => [])).forEach(d => { if (d.fullName !== d.shortname && !have.has(d.shortname.toLowerCase())) out.push(d); });
    return out;
  },

  // Full week routine for one teacher — Postgres-backed (teacher_staff.
  // routine_slots), replacing the old "Classes" master-sheet read. Same
  // {periods, days} shape the frontend (_loadMyRoutinePeriods/
  // _openWeeklyRoutineModal) already expects, so no frontend change was
  // needed to switch backends. shortname -> teacher_id is re-resolved fresh
  // every call (not read off routine_slots' own stored teacher_ids blindly)
  // so a teacher renamed/re-shortnamed since the last publish still matches.
  async getWeeklyRoutine([sectionKey, shortname]) {
    const target = String(shortname || '').trim();
    if (!target) return { periods: PERIOD_LABELS, days: {} };
    const resolved = await _resolveShortnamesForSection(sectionKey, [target], true);
    const teacherId = resolved[target];
    // A teacher the routine could not link to an account yet (many college teachers) is still found by the shortname in the cell.
    const safeSn = target.replace(/[(),{}"]/g, '');
    const cond = (teacherId ? `teacher_ids.cs.{${encodeURIComponent(teacherId)}},` : '') + `teacher_shortnames.cs.{${encodeURIComponent(safeSn)}}`;
    const rows = await supabaseRequest(`routine_slots?${_rs.sectionFilter(sectionKey)}&or=(${cond})&select=*`);
    const days = {};
    (Array.isArray(rows) ? rows : []).forEach(r => {
      const dayName = WEEKDAYS[r.day_of_week];
      if (!dayName) return;
      days[dayName] = days[dayName] || {};
      // This teacher's own subject out of a co-taught cell: a 1-to-1 split
      // (same count of '/' parts in teacher_shortnames and subject) picks
      // their own slice; otherwise the whole subject text is shared as-is
      // (same rule the Routine Printer's Personal Routine print already uses).
      let idx = (r.teacher_shortnames || []).findIndex(s => String(s).trim().toLowerCase() === target.toLowerCase());
      if (idx < 0) idx = (r.teacher_ids || []).indexOf(teacherId);
      const subjParts = String(r.subject || '').split('/').map(s => s.trim());
      const oneToOne = subjParts.length === (r.teacher_shortnames || r.teacher_ids || []).length;
      const subj = (oneToOne && idx >= 0) ? subjParts[idx] : (r.subject || '');
      const cell = r.class_name + (subj ? ' — ' + subj : '');
      // two classes at the same time (sections taught together): both are shown
      days[dayName][r.period_label] = days[dayName][r.period_label] ? days[dayName][r.period_label] + ' + ' + cell : cell;
    });
    return { periods: PERIOD_LABELS, days };
  },

  // Admin/Cord-only: parses already happened client-side (Routine module's
  // "Print Routines" tool) -- this takes the SAME parsed {className,
  // teacherCells[56], subjectCells[56]}[] rows, resolves every teacher
  // shortname against this section's own directory, and replaces that
  // section's whole routine_slots in one shot (delete-then-bulk-insert, not
  // a merge -- a stale slot from a dropped class/period must not linger).
  async publishRoutineImport([userId, payload]) {
    if (!(await _isCordOrAdmin(userId))) return { success: false, message: 'Only an Admin/Cord can publish a routine.' };
    const section = ROUTINE_SECTIONS.includes(payload && payload.section) ? payload.section : null;
    if (section && !(await _canRunSection(userId, section, { cordOnly: true }))) return { success: false, message: _SECTION_DENIED };
    if (!section) return { success: false, message: 'Pick a section (School/College/Honours).' };
    const rows = Array.isArray(payload && payload.rows) ? payload.rows : [];
    if (!rows.length) return { success: false, message: 'No parsed rows to publish.' };

    // Subjects come from the school's subject list; other spellings (Math, H.Math) become the listed name.
    const subjectList = await supabaseRequest('subject_names?select=name,aliases');
    if (Array.isArray(subjectList) && subjectList.length) {
      const nameOf = new Map();
      subjectList.forEach(s => (s.aliases || []).forEach(a => nameOf.set(a, s.name)));
      subjectList.forEach(s => nameOf.set(s.name.toLowerCase(), s.name));
      const find = v => nameOf.get(v.replace(/\s+/g, ' ').trim().toLowerCase());
      const unknown = new Set();
      rows.forEach(row => {
        row.subjectCells = (row.subjectCells || []).map(cell => {
          const v = String(cell || '').trim();
          return !v ? '' : find(v) || v.split('/').map(x => { const hit = find(x); if (!hit && x.trim()) unknown.add(x.trim()); return hit || x.trim(); }).join('/');
        });
      });
      if (unknown.size) return { success: false, message: `Not on the subject list: ${[...unknown].slice(0, 12).join(', ')}. Correct them, or ask an Admin to add them in Study Zone Settings > Questions & Lessons (Routine).` };
    }

    const allShortnames = new Set();
    rows.forEach(row => {
      (row.teacherCells || []).forEach(cell => {
        String(cell || '').split('/').map(s => s.trim()).filter(Boolean).forEach(sn => allShortnames.add(sn));
      });
    });
    const resolved = await _resolveShortnamesForSection(section, Array.from(allShortnames));

    const slots = [];
    const unmatched = new Set();
    rows.forEach(row => {
      const nameParts = String(row.className || '').split('-');
      const grade = nameParts[0] || '';
      const version = nameParts.slice(1).join('-');
      for (let d = 0; d < 7; d++) {
        for (let p = 0; p < 8; p++) {
          const idx = d * 8 + p;
          const teacherCell = String((row.teacherCells || [])[idx] || '').trim();
          if (!teacherCell) continue;
          const subjectCell = String((row.subjectCells || [])[idx] || '').trim();
          const shortnames = teacherCell.split('/').map(s => s.trim()).filter(Boolean);
          const teacherIds = shortnames.map(sn => {
            const id = resolved[sn];
            if (!id) unmatched.add(sn);
            return id || '';
          });
          slots.push({
            section, class_name: row.className, grade, version,
            day_of_week: d, period_idx: p, period_label: PERIOD_LABELS[p],
            teacher_shortnames: shortnames, teacher_ids: teacherIds, subject: subjectCell,
          });
        }
      }
    });

    // Teachers' regular-class XP is worked out from the routine of the day: freeze the days so far with the OLD routine first,
    // so publishing a new one never changes XP already earned. (Does nothing until the Admin starts the count.)
    try {
      const fr = await supabaseRequest('rpc/regular_class_freeze', 'POST', {}, 20000);
      if (fr && fr.error) console.error('regular class freeze failed', fr.details || fr.error);
    } catch (e) { console.error('regular class freeze failed', e && e.message); }
    delete _teachCache[section];
    const delRes = await supabaseRequest(`routine_slots?section=eq.${encodeURIComponent(section)}`, 'DELETE', null, 20000);
    if (delRes && delRes.error) return { success: false, message: 'Could not clear the old routine: ' + (delRes.details || delRes.error) };
    const CHUNK = 500;
    for (let i = 0; i < slots.length; i += CHUNK) {
      const res = await supabaseRequest('routine_slots', 'POST', slots.slice(i, i + CHUNK), 20000);
      if (res && res.error) return { success: false, message: 'Publish failed partway through (some rows may be missing): ' + (res.details || res.error) };
    }
    const matchedTeacherIds = new Set();
    slots.forEach(s => s.teacher_ids.forEach(id => { if (id) matchedTeacherIds.add(id); }));
    await supabaseRequest('routine_imports', 'POST', {
      section, imported_by: userId, row_count: rows.length,
      matched_teacher_count: matchedTeacherIds.size, unmatched_shortnames: Array.from(unmatched),
    });
    // Lesson plans follow the real routine: lessons whose class was taken away are put back into the coming classes.
    let lessonPlans = null;
    try { lessonPlans = await _makeDistributeApi().run('reflow', {}, { id: String(userId), roles: ['Admin'], isAdmin: true, has: () => true }); } catch (e) { console.error('lesson reflow after publish failed', e.message); }
    return { success: true, matched_teacher_count: matchedTeacherIds.size, unmatched_shortnames: Array.from(unmatched), lesson_plans: lessonPlans };
  },

  // Inverse of publishRoutineImport: rebuilds the exact same {className,
  // teacherCells[56], subjectCells[56]} shape the Routine Printer tool
  // parses from a pasted/uploaded CSV, but reads it back out of this
  // section's currently published routine_slots instead -- lets an Admin
  // "pull" the live routine in the same format they'd paste/upload to
  // replace it (edit in Excel, re-upload). Read-only; same Admin/Cord gate
  // as the publish side, since this exposes every class's full routine.
  // Which sections this person may run (adjustment board, causes, postponements, import): {all:true} or {sections:[...]}.
  // Also `visible`: the sections whose routine this person sees — the ones they teach in plus the ones they coordinate
  // (an Admin, and a Cord / VP without a section of their own, see all of them). Someone teaching in none sees all.
  async getMyRoutineSections([callerId]) {
    const [sc, prof, sea] = await Promise.all([
      _routineScope(callerId),
      callerId ? supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(callerId)}&select=shortname`) : Promise.resolve(null),
      supabaseRequest('system_settings?key=eq.routine_season&select=value'),
    ]);
    const mine = sc.ok ? (sc.all ? ROUTINE_SECTIONS.slice() : ROUTINE_SECTIONS.filter(k => sc.sections.has(k))) : [];
    let teaching = [], mySn = '';
    if (callerId) {
      const sn = String((Array.isArray(prof) && prof[0] && prof[0].shortname) || '').trim().replace(/[(),{}"]/g, '');
      mySn = sn;
      const cond = `teacher_ids.cs.{${encodeURIComponent(callerId)}}` + (sn ? `,teacher_shortnames.cs.{${encodeURIComponent(sn)}}` : '');
      const rows = await supabaseRequest(`routine_slots?or=(${cond})&select=section&limit=2000`);
      teaching = ROUTINE_SECTIONS.filter(k => (Array.isArray(rows) ? rows : []).some(r => r.section === k));
    }
    const visible = (sc.ok && sc.all) || (!teaching.length && !mine.length) ? ROUTINE_SECTIONS.slice() : ROUTINE_SECTIONS.filter(k => teaching.includes(k) || mine.includes(k));
    const season = (Array.isArray(sea) && sea[0] && sea[0].value && sea[0].value.school) || null;
    // my_shortname comes from the server by account id: the profile sent at sign-in exists only for Teacher / Staff
    // logins, so a Cord, VP or Admin account (for example MA) would otherwise never find its own routine.
    const one = list => [...new Set(list.map(_rs.boardKey))];
    return { all: !!(sc.ok && sc.all), sections: one(mine), stored: mine, teaching: one(teaching), visible: one(visible), season: season === 'summer' || season === 'winter' ? season : null, my_shortname: mySn };
  },
  // School period times follow a summer or a winter timetable; the Cord / VP / Admin of the school picks which one.
  async setRoutineSeason([callerId, season]) {
    if (!(await _canRunSection(callerId, 'school'))) return { success: false, message: _SECTION_DENIED };
    if (season !== 'summer' && season !== 'winter') return { success: false, message: 'Pick summer or winter.' };
    const res = await supabaseRequest('system_settings?on_conflict=key', 'post', [{ key: 'routine_season', value: { school: season } }]);
    if (res && res.error) return { success: false, message: res.details || res.error };
    return { success: true, season };
  },

  // Teacher punches and student counts over a date range, for one class / section or all.
  async getLiveReport([callerId, from, to, cls, section]) {
    if (!(await _canSeeLiveClasses(callerId))) return { success: false, message: 'You do not have access to Live Classes.' };
    const dates = _liveReport.reportDates(from, to, _todayBdIso());
    const periods = [], students = [], names = new Set();
    for (let i = 0; i < dates.length; i += 4) {
      const days = await Promise.all(dates.slice(i, i + 4).map(async date => ({ date, ...(await _liveDay(date)) })));
      days.forEach(d => {
        d.classes.forEach(c => names.add(c.name));
        const rows = _liveReport.dayRows(d.date, d.classes, { cls: String(cls || ''), section: String(section || '') });
        periods.push(...rows.periods); students.push(...rows.students);
      });
    }
    // arrivals and leaving from the staff devices (not tied to a class, so the class filter does not apply)
    let staff = [];
    if (dates.length) {
      const [taps, profiles] = await Promise.all([
        supabaseRequest(`teacher_punches?punch_date=gte.${dates[0]}&punch_date=lte.${dates[dates.length - 1]}&kind=not.is.null&select=teacher_id,punch_date,in_time,kind&order=punch_date.asc,in_time.asc&limit=20000`),
        supabaseRequest('users_profile?select=teacher_id,full_name,shortname,category&limit=2000'),
      ]);
      const people = new Map(_rows(profiles).map(p => [String(p.teacher_id), { name: p.full_name || String(p.teacher_id), shortname: p.shortname || '', category: p.category || '' }]));
      staff = _liveReport.staffDays(_rows(taps).map(t => ({ id: String(t.teacher_id), date: t.punch_date, at: _hm(t.in_time), kind: t.kind })), people);
    }
    return { success: true, from: dates[0] || '', to: dates[dates.length - 1] || '', classes: [...names], periods, students, staff, teachers: _liveReport.teacherSummary(periods) };
  },

  async getLiveClasses([callerId, date]) {
    if (!(await _canSeeLiveClasses(callerId))) return { success: false, message: 'You do not have access to Live Classes.' };
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? date : _todayBdIso();
    return { success: true, date: day, canEdit: await _isCordVpOrAdmin(callerId), ...(await _liveDay(day)) };
  },

  async getLiveClassStudents([callerId, date, className]) {
    if (!(await _canSeeLiveClasses(callerId))) return { success: false, message: 'You do not have access to Live Classes.' };
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? date : _todayBdIso();
    const counts = _live.classCounts(_rows(await _studentRpc('live_class_counts', { p_date: day })), _live.studentFilter(className));
    if (!counts) return { success: true, absent: [], passedOut: [], session: '' };
    const q = [`class=eq.${encodeURIComponent(counts.cls)}`, `section=eq.${encodeURIComponent(counts.section)}`];
    if (counts.group) q.push(`group=eq.${encodeURIComponent(counts.group)}`);
    if (counts.session) q.push(`session=eq.${encodeURIComponent(counts.session)}`);
    const students = _rows(await _sbStudent(`students_data?${q.join('&')}&select=student_id,student_name,roll&limit=1000`));
    const list = students.map(x => `"${String(x.student_id).replace(/"/g, '')}"`).join(',');
    const [records, marks] = list ? await Promise.all([
      _sbStudent(`attendance_records?date=eq.${day}&student_id=in.(${encodeURIComponent(list)})&select=student_id,entry_time,pass`),
      _sbStudent(`manual_attendance_overrides?date=eq.${day}&student_id=in.(${encodeURIComponent(list)})&select=student_id,status`),
    ]) : [[], []];
    const rec = {}; _rows(records).forEach(r => { rec[r.student_id] = r; });
    const mark = {}; _rows(marks).forEach(r => { mark[r.student_id] = r.status; });
    const byRoll = (a, b) => String(a.roll || '').localeCompare(String(b.roll || ''), undefined, { numeric: true });
    const row = (x, extra) => ({ roll: x.roll || '', name: x.student_name || x.student_id, ...extra });
    return {
      success: true, session: counts.session,
      absent: students.filter(x => !['present', 'late'].includes(mark[x.student_id] || (rec[x.student_id] ? 'present' : ''))).sort(byRoll).map(x => row(x, { mark: mark[x.student_id] || '' })),
      passedOut: students.filter(x => rec[x.student_id]?.pass?.status === 'out').sort(byRoll).map(x => row(x, {})),
    };
  },

  async getTeacherCards([callerId]) {
    if (!(await _isCordVpOrAdmin(callerId))) return { success: false, message: 'Only an Admin / VP / Cord can manage teacher cards.' };
    const [profiles, unknown] = await Promise.all([
      supabaseRequest('users_profile?select=teacher_id,full_name,shortname,category,nfc_uid&order=full_name.asc&limit=2000'),
      supabaseRequest('unknown_card_taps?select=uid,tapped_at&order=tapped_at.desc&limit=12'),
    ]);
    return { success: true, teachers: _rows(profiles), unknown: _rows(unknown) };
  },

  async saveTeacherCard([callerId, teacherId, uid]) {
    if (!(await _isCordVpOrAdmin(callerId))) return { success: false, message: 'Only an Admin / VP / Cord can manage teacher cards.' };
    const card = String(uid || '').replace(/[^0-9a-f]/gi, '').toUpperCase();
    if (String(uid || '').trim() && (card.length < 8 || card.length > 20)) return { success: false, message: 'A card ID is 8 to 20 letters/digits (0-9, A-F).' };
    if (!teacherId) return { success: false, message: 'Pick a teacher.' };
    if (card) {
      const [student, other] = await Promise.all([
        _sbStudent(`students_data?nfc_uid=ilike.${card}&select=student_id&limit=1`),
        supabaseRequest(`users_profile?nfc_uid=ilike.${card}&select=teacher_id,full_name&limit=1`),
      ]);
      if (_rows(student).length) return { success: false, message: 'That card already belongs to a student.' };
      if (_rows(other).length && String(other[0].teacher_id) !== String(teacherId)) return { success: false, message: `That card already belongs to ${other[0].full_name || other[0].teacher_id}.` };
    }
    const res = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(teacherId)}`, 'patch', { nfc_uid: card || null });
    if (res && res.error) return { success: false, message: res.details || res.error };
    if (card) await supabaseRequest(`unknown_card_taps?uid=eq.${card}`, 'delete');
    return { success: true, uid: card };
  },

  async exportRoutineRows([userId, sectionKey]) {
    if (!(await _isCordOrAdmin(userId))) return { error: 'Only an Admin/Cord can export a routine.' };
    const section = ROUTINE_SECTIONS.includes(sectionKey) ? sectionKey : null;
    if (!section) return { error: 'Pick a section (School/College/Honours).' };
    if (!(await _canRunSection(userId, section, { cordOnly: true }))) return { error: _SECTION_DENIED };
    const rows = await supabaseRequest(`routine_slots?section=eq.${encodeURIComponent(section)}&select=class_name,day_of_week,period_idx,teacher_shortnames,subject`);
    const byClass = {};
    (Array.isArray(rows) ? rows : []).forEach(r => {
      const cls = byClass[r.class_name] || (byClass[r.class_name] = { className: r.class_name, teacherCells: new Array(56).fill(''), subjectCells: new Array(56).fill('') });
      const idx = r.day_of_week * 8 + r.period_idx;
      if (idx >= 0 && idx < 56) {
        cls.teacherCells[idx] = (r.teacher_shortnames || []).join('/');
        cls.subjectCells[idx] = r.subject || '';
      }
    });
    const out = Object.values(byClass).sort((a, b) => a.className.localeCompare(b.className));
    return { rows: out };
  },

  // Today's (or any past, i.e. "archive") live schedule + derived
  // adjustments — Postgres-backed (teacher_staff.routine_adjustment_days +
  // routine_adjustments), replacing the old "Selected" sheet. No physical
  // copy/snapshot is kept: the base schedule is resolved LIVE from
  // routine_slots for that day's weekday, with any routine_adjustments rows
  // overlaid on top — which is also what makes a past date "the archive"
  // with no separate table (see getArchivedAdjustmentDay below).
  async getTodayRoutineBoard([sectionKey, isoDate]) {
    const d = await _readyDays(sectionKey), want = d.open.some(x => x.date === isoDate) ? isoDate : null;   // a day that was deleted: back to the first one
    const board = await _buildRoutineBoard(sectionKey, want);
    return board.error ? board : { ...board, days: d.open.map(x => x.date), permanent: (await _permanentList(sectionKey)).map(p => ({ id: p.id, cls: p.class_name, dow: p.day_of_week, period: p.period_label, subject: p.subject || '', from: p.from_shortname, to: p.to_shortname, since: String(p.started_on).slice(0, 10) })) };
  },

  // One past day's board — same {periods, rows, adjustments, isoDate,
  // weekday} shape as getTodayRoutineBoard, since it's the exact same query
  // against a specific date instead of "whichever day was set up last".
  async getArchivedAdjustmentDay([sectionKey, dateStr]) {
    if (!dateStr) return { error: 'No date given.' };
    return _buildRoutineBoard(sectionKey, dateStr);
  },

  // List of every date this section has ever been "set up" for — newest
  // first. Replaces the old Archive sheet's per-day blocks; there's nothing
  // further to parse per entry since getArchivedAdjustmentDay resolves the
  // actual board live from routine_slots + routine_adjustments.
  async getArchivedAdjustmentDaysIndex([sectionKey]) {
    sectionKey = _rs.boardKey(sectionKey);
    const rows = await supabaseRequest(`routine_adjustment_days?section=eq.${encodeURIComponent(sectionKey)}&select=adjustment_date,weekday&order=adjustment_date.desc`);
    return (Array.isArray(rows) ? rows : []).map(r => ({ date: r.adjustment_date, dateLabel: r.adjustment_date, weekday: r.weekday }));
  },

  // For the printed adjustment list: has each covering teacher opened the "You have a new adjustment" notice?
  // Returns { "<absent shortname>|<period>": "seen" | "unseen" | "none" } ("none" = no notice was sent, e.g. a post with no person).
  async getAdjustmentSeen([callerId, sectionKey, isoDate]) {
    sectionKey = _rs.boardKey(sectionKey);
    if (!(await _canRunSection(callerId, sectionKey))) return { result: 'error', message: _SECTION_DENIED };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ''))) return { result: 'error', message: 'Bad date.' };
    const board = await _buildRoutineBoard(sectionKey, isoDate);
    if (board.error) return { result: 'error', message: board.error };
    return { result: 'success', seen: await _adjustSeen(board, isoDate) };
  },

  // Free-teacher candidates for a given period = every shortname in this
  // section's directory that has no class (and isn't already covering
  // someone else's) at that exact period in today's board.
  async getSubstituteOptions([sectionKey, periodLabel, absentShortname, isoDate]) {
    sectionKey = _rs.boardKey(sectionKey);
    const board = await _openBoard(sectionKey, isoDate);
    if (board.error) return { options: [], lesson: null };
    // everything each teacher has already covered, today and on earlier days
    const history = await supabaseRequest('routine_adjustments?permanent_id=is.null&select=substitute_teacher_shortname&limit=50000');
    const given = {};
    (Array.isArray(history) ? history : []).forEach(h => { const k = String(h.substitute_teacher_shortname || '').trim().toLowerCase(); if (k) given[k] = (given[k] || 0) + 1; });
    // the class being covered: its lesson, and the other teachers of that subject in that class (partners)
    const absentRow = (board.rows || []).find(r => r.shortname.toLowerCase() === String(absentShortname || '').trim().toLowerCase());
    let cell = absentRow ? String(absentRow.periods[periodLabel] || '') : '';
    // changing the teacher of a class that is already adjusted: the cell holds a name, the class is on the adjustment
    if (!cell.includes(';')) {
      const was = (board.adjustments || []).find(x => x.shortname.toLowerCase() === String(absentShortname || '').trim().toLowerCase() && x.period === periodLabel);
      if (was) cell = was.originalClass;
    }
    const partners = new Set();
    let lesson = null;
    if (cell.includes(';')) {
      const [cls, subj] = cell.split(';').map(x => x.trim());
      const slots = await supabaseRequest(`routine_slots?${_rs.sectionFilter(sectionKey)}&class_name=eq.${encodeURIComponent(cls)}&select=subject,teacher_shortnames&limit=200`);
      const want = String(subj).toLowerCase().replace(/\s+/g, '');
      (Array.isArray(slots) ? slots : []).forEach(sl => { if (String(sl.subject || '').toLowerCase().replace(/\s+/g, '') === want) (sl.teacher_shortnames || []).forEach(n => partners.add(String(n).trim().toLowerCase())); });
      const adj = { original_class_name: cls, original_subject: subj, period_label: periodLabel };
      const found = (board.adjustments || []).find(x => x.shortname === absentShortname && x.period === periodLabel);
      lesson = found ? found.lesson : null;
      if (!lesson) {
        try {
          const items = await supabaseRequest(`lesson_schedule_items?class_date=eq.${encodeURIComponent(board.isoDate)}&period_label=eq.${encodeURIComponent(periodLabel)}&kind=eq.lesson&select=topic,chapter,slot_no,schedule:lesson_schedules(class_name,subject_part)&limit=50`);
          const key = v => String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9ঀ-৿]+/g, '');
          const hit = (Array.isArray(items) ? items : []).filter(i => i.schedule && i.schedule.class_name === adj.original_class_name && String(adj.original_subject).split('/').map(key).includes(key(i.schedule.subject_part))).sort((x, y) => x.slot_no - y.slot_no);
          if (hit.length) lesson = { topic: hit.map(h => h.topic).filter(Boolean).join(' + '), chapter: hit[0].chapter || '' };
        } catch { /* no lesson shown */ }
      }
    }
    // only teachers who are in the present routine of this section (a name that is in the directory but in no routine row is left out)
    const inRoutine = new Set();
    const routineRows = await supabaseRequest(`routine_slots?${_rs.sectionFilter(sectionKey)}&select=teacher_shortnames&limit=10000`);
    (Array.isArray(routineRows) ? routineRows : []).forEach(r => (r.teacher_shortnames || []).forEach(n => inRoutine.add(String(n).trim().toLowerCase())));
    const directory = (await _routineTeachersFast(sectionKey) || []).filter(d => !inRoutine.size || inRoutine.has(String(d.shortname).trim().toLowerCase()));
    const known = new Set((Array.isArray(directory) ? directory : []).map(d => String(d.shortname).trim().toLowerCase()));
    // every teacher of the section, including ones with no class on this day
    const rows = (board.rows || []).filter(r => known.has(r.shortname.toLowerCase()));
    rows.push(...(Array.isArray(directory) ? directory : []).filter(d => !rows.some(r => r.shortname.toLowerCase() === String(d.shortname).trim().toLowerCase())).map(d => ({ shortname: d.shortname, periods: {} })));
    // a teacher who is himself away in this period (leave, short leave, a duty) cannot cover it
    const away = await _awayOn(board.isoDate, periodLabel);
    const side = await _coverSide(sectionKey, board, cell);
    const options = rankSubstitutes({ rows: rows.filter(r => !away.has(r.shortname.toLowerCase()) && (!side || _rs.mayCover(r.shortname, side.section, side.honours))), period: periodLabel, absent: absentShortname, given, partners, periods: board.periods });
    return { options, lesson };
  },

  // Reassign one period to a substitute — Cord/Admin only. Postgres-backed:
  // one INSERT into routine_adjustments for today's set-up day, instead of
  // writing a Sheet cell through the (now-retired) Apps Script web app.
  async submitClassAdjustment([sectionKey, callerId, teacherShortname, periodLabel, substituteValue, replaceOld, isoDate]) {
    sectionKey = _rs.boardKey(sectionKey);
    if (!(await _canRunSection(callerId, sectionKey))) return { success: false, message: _SECTION_DENIED };
    const board = await _openBoard(sectionKey, isoDate);
    if (board.error) return { success: false, message: board.error };
    const row = board.rows.find(r => r.shortname.toLowerCase() === String(teacherShortname || '').trim().toLowerCase());
    if (!row) return { success: false, message: `Could not find ${teacherShortname} in today's schedule.` };
    let current = row.periods[periodLabel] || '';
    // replaceOld = the teacher who has the class now: give it to somebody else in one step
    const had = (board.adjustments || []).find(a => a.shortname.toLowerCase() === row.shortname.toLowerCase() && a.period === periodLabel);
    if (had) {
      if (!replaceOld) return { success: false, message: `${row.shortname}'s ${periodLabel} period is already given to ${had.coveredBy}.` };
      if (String(replaceOld).trim().toLowerCase() !== String(had.coveredBy).toLowerCase()) return { success: false, message: `Somebody changed this class a moment ago: ${had.coveredBy} has it now.` };
      current = had.originalClass;
    } else if (replaceOld) return { success: false, message: 'This adjustment was already removed.' };
    if (!current.includes(';')) return { success: false, message: current ? `This class is not held (${current.toLowerCase()}).` : `${row.shortname} has no class in ${periodLabel}.` };
    const [origClass, origSubject] = current.split(';');

    // Defensive: strip any load-info annotation (e.g. "MMU (1,1,0, L./PS: 0)")
    // down to the bare shortname, matching the Dropdown-era behavior.
    const sto = String(substituteValue || '').split(' (')[0].trim();
    if (!sto) return { success: false, message: 'No substitute selected.' };
    if ((await _awayOn(board.isoDate, periodLabel)).has(sto.toLowerCase())) return { success: false, message: `${sto} is away in ${periodLabel} (leave or duty).` };
    const side = await _coverSide(sectionKey, board, current);
    if (side && (await _routineTeachersFast(sectionKey)).some(d => String(d.shortname).trim().toLowerCase() === sto.toLowerCase()) && !_rs.mayCover(sto, side.section, side.honours)) {
      return { success: false, message: `${side.section === 'honours' ? 'An Honours' : 'A College'} class can only be given to ${side.section === 'honours' ? 'an Honours' : 'a College'} teacher.` };
    }
    // the teacher must be free in that period (a class that is not held, or a rotating subject off that day, counts as free)
    const his = ((board.rows.find(r => r.shortname.toLowerCase() === sto.toLowerCase()) || {}).periods || {})[periodLabel] || '';
    if (his && !/^(postponed|exam)$/i.test(his) && !/\(free\)\s*$/i.test(his)) return { success: false, message: `${sto} is not free in ${periodLabel} any more. Choose another teacher.` };

    const dayRows = await supabaseRequest(`routine_adjustment_days?section=eq.${encodeURIComponent(sectionKey)}&adjustment_date=eq.${encodeURIComponent(board.isoDate)}&select=id`);
    const dayId = Array.isArray(dayRows) && dayRows[0] && dayRows[0].id;
    if (!dayId) return { success: false, message: "Could not resolve today's set-up day — try Setup New Day again." };

    // The cause: the absence of this teacher that covers this period. Once he has any cause set, only its periods can be adjusted.
    const mine = (board.absences || []).filter(a => a.shortname.toLowerCase() === row.shortname.toLowerCase());
    const abs = mine.find(a => (a.periods || []).includes(periodLabel));
    if (mine.length && !abs && !(had && had.permanent)) return { success: false, message: `${periodLabel} is not in the periods ${row.shortname} is away. Change the reason first.` };
    if (had) {
      const old = await supabaseRequest(`routine_adjustments?day_id=eq.${dayId}&absent_teacher_shortname=eq.${encodeURIComponent(had.shortname)}&period_label=eq.${encodeURIComponent(periodLabel)}&substitute_teacher_shortname=eq.${encodeURIComponent(had.coveredBy)}&select=*`);
      const one = Array.isArray(old) && old[0];
      if (!one) return { success: false, message: 'This adjustment was changed a moment ago. Look again.' };
      const up = await supabaseRequest(`routine_adjustments?id=eq.${one.id}`, 'PATCH', { substitute_teacher_shortname: sto, created_by: callerId, ...(abs && !one.permanent_id ? { absence_id: abs.id } : {}) });
      if (up && up.error) return { success: false, message: up.details || up.error };
      await _notifyAdjustmentCancelled(sectionKey, [one], board.isoDate, true);
      await _notifyAdjustment({ section: sectionKey, originalShortname: row.shortname, substituteShortname: sto, periodLabel, oldValue: current, cause: abs && abs.cause, adjDate: board.isoDate });
      return { success: true, message: 'Adjustment changed.', oldValue: current };
    }
    const res = await supabaseRequest('routine_adjustments', 'POST', {
      day_id: dayId, absent_teacher_shortname: row.shortname, period_label: periodLabel,
      original_class_name: (origClass || '').trim(), original_subject: (origSubject || '').trim(),
      substitute_teacher_shortname: sto, created_by: callerId, ...(abs ? { absence_id: abs.id } : {}),
    });
    if (res && res.error) return { success: false, message: res.details || res.error };
    await _notifyAdjustment({ section: sectionKey, originalShortname: row.shortname, substituteShortname: sto, periodLabel, oldValue: current, cause: abs && abs.cause, adjDate: board.isoDate });
    return { success: true, message: 'Adjustment saved.', oldValue: current };
  },

  // Take back one adjustment: the class belongs to its own teacher again, and both teachers are told.
  async removeClassAdjustment([sectionKey, callerId, isoDate, teacherShortname, periodLabel]) {
    sectionKey = _rs.boardKey(sectionKey);
    if (!(await _canRunSection(callerId, sectionKey))) return { success: false, message: _SECTION_DENIED };
    const day = await _boardDay(sectionKey, isoDate);
    if (day.error) return { success: false, message: day.error };
    const low = v => String(v || '').trim().toLowerCase();
    const one = day.rows.find(a => low(a.absent_teacher_shortname) === low(teacherShortname) && a.period_label === periodLabel);
    if (!one) return { success: false, message: 'This adjustment was already removed.' };
    const passed = day.rows.find(a => low(a.absent_teacher_shortname) === low(one.substitute_teacher_shortname) && a.period_label === periodLabel);
    if (passed) return { success: false, message: `${one.substitute_teacher_shortname} passed this class on to ${passed.substitute_teacher_shortname}. Remove that adjustment first.` };
    const del = await supabaseRequest(`routine_adjustments?id=eq.${one.id}`, 'DELETE');
    if (del && del.error) return { success: false, message: del.details || del.error };
    await _notifyAdjustmentCancelled(sectionKey, [one], day.date);
    return { success: true };
  },

  // A teacher is not away after all: the reason and every adjustment of that teacher on the board's day go.
  async clearTeacherAdjustments([sectionKey, callerId, isoDate, teacherShortname]) {
    sectionKey = _rs.boardKey(sectionKey);
    if (!(await _canRunSection(callerId, sectionKey))) return { success: false, message: _SECTION_DENIED };
    const day = await _boardDay(sectionKey, isoDate);
    if (day.error) return { success: false, message: day.error };
    const low = v => String(v || '').trim().toLowerCase();
    const mine = day.rows.filter(a => !a.permanent_id && low(a.absent_teacher_shortname) === low(teacherShortname));   // a permanent adjustment does not depend on being away
    for (const a of mine) {
      const passed = day.rows.find(x => low(x.absent_teacher_shortname) === low(a.substitute_teacher_shortname) && x.period_label === a.period_label);
      if (passed) return { success: false, message: `${a.substitute_teacher_shortname} passed the ${a.period_label} class on to ${passed.substitute_teacher_shortname}. Remove that adjustment first.` };
    }
    if (mine.length) {
      const del = await supabaseRequest(`routine_adjustments?id=in.(${mine.map(a => a.id).join(',')})`, 'DELETE');
      if (del && del.error) return { success: false, message: del.details || del.error };
    }
    const all = await supabaseRequest(`routine_absences?day_id=eq.${day.id}&select=id,teacher_shortname`);
    const ids = (Array.isArray(all) ? all : []).filter(a => low(a.teacher_shortname) === low(teacherShortname)).map(a => a.id);
    if (ids.length) {
      const del = await supabaseRequest(`routine_absences?id=in.(${ids.join(',')})`, 'DELETE');
      if (del && del.error) return { success: false, message: del.details || del.error };
    }
    await _notifyAdjustmentCancelled(sectionKey, mine, day.date);
    return { success: true, removed: mine.length };
  },

  // The permanent list's form: every class of the section's week, its teachers, and who may take which class.
  async getPermanentAdjust([sectionKey, callerId]) {
    sectionKey = _rs.boardKey(sectionKey);
    if (!(await _canRunSection(callerId, sectionKey))) return { success: false, message: _SECTION_DENIED };
    const [slots, teachers] = await Promise.all([supabaseRequest(`routine_slots?${_rs.sectionFilter(sectionKey)}&select=section,class_name,day_of_week,period_label,subject,teacher_shortnames&limit=10000`), _routineTeachersFast(sectionKey)]);
    if (!Array.isArray(slots)) return { success: false, message: 'Could not read the routine.' };
    const any = slots.find(x => x.section !== 'school');
    const side = any ? await _coverSide(sectionKey, { classSection: { x: any.section } }, 'x;') : null;
    return { success: true, teachers: (teachers || []).map(t => t.shortname), honours: side ? [...side.honours] : null,
      slots: slots.map(x => ({ sec: x.section, cls: x.class_name, dow: x.day_of_week, period: x.period_label, subject: x.subject || '', sn: x.teacher_shortnames || [] })) };
  },
  // Give ticked classes of one teacher to another one every week. items: [{ dow, period }]. Days already ready get them at once.
  async setPermanentAdjust([sectionKey, callerId, from, to, items]) {
    sectionKey = _rs.boardKey(sectionKey);
    const form = await handlers.getPermanentAdjust([sectionKey, callerId]);
    if (!form.success) return form;
    const now = await _permanentList(sectionKey), chk = _duty.checkPermanent(form, now, from, to, items);
    if (chk.error) return { success: false, message: chk.error };
    const made = await supabaseRequest('permanent_adjustments', 'POST', chk.rows.map(r => ({ ...r, section: sectionKey, started_on: _todayBdIso(), created_by: callerId })));
    if (!Array.isArray(made)) return { success: false, message: (made && (made.details || made.error)) || 'Could not save.' };
    const skipped = [];
    for (const d of (await _readyDays(sectionKey)).open) (await _applyPermanent(sectionKey, d.date, callerId, made)).forEach(t => skipped.push(`${d.date.split('-').reverse().join('-')}: ${t}`));
    await _notifyPermanent(sectionKey, made, 'start');
    return { success: true, added: made.length, skipped };
  },
  // mode 'stop' = no more from tomorrow on; 'delete' = today's goes as well. Days that have passed keep what they had.
  async stopPermanentAdjust([sectionKey, callerId, id, mode]) {
    sectionKey = _rs.boardKey(sectionKey);
    if (!(await _canRunSection(callerId, sectionKey))) return { success: false, message: _SECTION_DENIED };
    if (!['stop', 'delete'].includes(mode)) return { success: false, message: 'Bad request.' };
    const one = (await _permanentList(sectionKey)).find(p => String(p.id) === String(id));
    if (!one) return { success: false, message: 'This one was already stopped.' };
    const days = (await _readyDays(sectionKey)).open.filter(d => mode === 'delete' || d.date > _todayBdIso()), low = v => String(v || '').trim().toLowerCase();
    const drop = [];
    for (const d of days) {
      const rows = await supabaseRequest(`routine_adjustments?day_id=eq.${d.row.id}&select=*`);
      if (!Array.isArray(rows)) return { success: false, message: 'Could not read the adjustments.' };
      for (const a of rows.filter(r => r.permanent_id === one.id)) {
        const passed = rows.find(x => low(x.absent_teacher_shortname) === low(a.substitute_teacher_shortname) && x.period_label === a.period_label);
        if (passed) return { success: false, message: `On ${d.date.split('-').reverse().join('-')} ${a.substitute_teacher_shortname} passed this class on to ${passed.substitute_teacher_shortname}. Remove that adjustment first.` };
        drop.push(a.id);
      }
    }
    const up = await supabaseRequest(`permanent_adjustments?id=eq.${one.id}`, 'PATCH', { stopped_at: new Date().toISOString(), stopped_by: callerId });
    if (up && up.error) return { success: false, message: up.details || up.error };
    if (drop.length) {
      const del = await supabaseRequest(`routine_adjustments?id=in.(${drop.join(',')})`, 'DELETE');
      if (del && del.error) return { success: false, message: 'Stopped, but some ready days still show it: ' + (del.details || del.error) };
    }
    await _notifyPermanent(sectionKey, [one], mode);
    return { success: true };
  },

  // Start the board's day again. mode 'clear' = take away every adjustment and reason, the day stays (duties that came from the
  // exam roster stay too); mode 'delete' = the day itself goes as well (set up by mistake), so the board shows the day before it.
  // Postponed classes are kept in both.
  async resetAdjustmentDay([sectionKey, callerId, isoDate, mode]) {
    sectionKey = _rs.boardKey(sectionKey);
    if (!(await _canRunSection(callerId, sectionKey))) return { success: false, message: _SECTION_DENIED };
    if (!['clear', 'delete'].includes(mode)) return { success: false, message: 'Bad request.' };
    const day = await _boardDay(sectionKey, isoDate);
    if (day.error) return { success: false, message: day.error };
    const steps = mode === 'delete' ? [`routine_adjustment_days?id=eq.${day.id}`]
      : [`routine_adjustments?day_id=eq.${day.id}&permanent_id=is.null`, `routine_absences?day_id=eq.${day.id}&source=eq.manual`];
    for (const q of steps) {
      const del = await supabaseRequest(q, 'DELETE');
      if (del && del.error) return { success: false, message: del.details || del.error };
    }
    const gone = mode === 'delete' ? day.rows : day.rows.filter(a => !a.permanent_id);
    await _notifyAdjustmentCancelled(sectionKey, gone, day.date);
    if (mode === 'clear') await _applyPermanent(sectionKey, day.date, callerId);
    return { success: true, removed: gone.length };
  },

  // The days of a range with their working-day status for one section (weekly holiday, calendar holiday or vacation, make-up day),
  // the classes of the section's routine and the periods — for the Setup New Day box and the Postpone dialog.
  // Why one date has no classes (calendar holiday or weekly holiday), or null. Any signed-in staff may ask.
  async getDayOff([callerId, section, date]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return { off: null };
    const [events, overrides] = await Promise.all([
      supabaseRequest(`calendar_events?event_type=eq.holiday&event_date=lte.${date}&or=(event_date.eq.${date},end_date.gte.${date})&select=title,event_date,end_date,event_type,is_observance,audience`),
      supabaseRequest(`working_day_overrides?${_rs.sectionFilter(section)}&work_date=eq.${date}&select=section,work_date,follow_dow`),
    ]);
    const ev = Array.isArray(events) ? events : [], ov = Array.isArray(overrides) ? overrides : [];
    return { off: _rs.slotSections(section).map(k => _duty.dayOffReason(k, date, ev, ov)).reduce((all, r) => all && r) || null };
  },

  async getWorkingDays([callerId, { section, from_date, to_date }]) {
    if (!(await _canRunSection(callerId, section))) return { result: 'error', message: _SECTION_DENIED };
    const ok = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
    if (!['school', 'college', 'honours'].includes(section) || !ok(from_date) || !ok(to_date) || to_date < from_date) return { result: 'error', message: 'Bad request.' };
    const span = (new Date(to_date) - new Date(from_date)) / 86400000;
    if (span > 62) return { result: 'error', message: 'At most 62 days at a time.' };
    const [events, overrides, slots] = await Promise.all([
      supabaseRequest(`calendar_events?event_type=eq.holiday&or=(and(event_date.gte.${from_date},event_date.lte.${to_date}),and(end_date.gte.${from_date},event_date.lte.${to_date}))&select=title,event_date,end_date,event_type,is_observance,audience`),
      supabaseRequest(`working_day_overrides?${_rs.sectionFilter(section)}&work_date=gte.${from_date}&work_date=lte.${to_date}&select=section,work_date,follow_dow`),
      supabaseRequest(`routine_slots?${_rs.sectionFilter(section)}&select=class_name&limit=5000`),
    ]);
    const ev = Array.isArray(events) ? events : [], ov = Array.isArray(overrides) ? overrides : [];
    const days = [];
    for (let i = 0; i <= span; i++) {
      const d = new Date(new Date(from_date + 'T00:00:00Z').getTime() + i * 86400000).toISOString().slice(0, 10);
      const o = ov.find(x => String(x.work_date).slice(0, 10) === d);
      days.push({ date: d, weekday: WEEKDAYS[new Date(d + 'T00:00:00Z').getUTCDay()], off: _rs.slotSections(section).map(k => _duty.dayOffReason(k, d, ev, ov)).reduce((all, r) => all && r), makeup: !!o, follow_dow: o ? o.follow_dow : null });
    }
    const classes = [...new Set((Array.isArray(slots) ? slots : []).map(x => x.class_name))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return { result: 'success', days, classes, periods: PERIOD_LABELS };
  },

  // Periods a week of each class + subject of a teacher, with the subject's total in that class and each partner's share.
  async getWeeklyTogether([sectionKey, shortname]) {
    const name = String(shortname || '').trim();
    if (!['school', 'college', 'honours'].includes(sectionKey) || !name) return { result: 'error', message: 'Pick a teacher.' };
    const wk = await handlers.getWeeklyRoutine([sectionKey, name]);
    if (!wk || !wk.days) return { result: 'error', message: 'Could not read the routine.' };
    const rows = new Map(), classes = new Set();
    for (const cells of Object.values(wk.days)) for (const cell of Object.values(cells)) {
      for (const part of String(cell || '').split(' + ')) {
        const i = part.indexOf(' — ');
        if (i < 0) continue;
        const cls = part.slice(0, i).trim(), subj = part.slice(i + 3).trim();
        rows.set(cls + '|' + subj, { cls, subj });
        classes.add(cls);
      }
    }
    if (!classes.size) return { result: 'success', together: [] };
    const inList = [...classes].map(c => `"${c.replace(/["\\]/g, '')}"`).join(',');
    const slots = await supabaseRequest(`routine_slots?${_rs.sectionFilter(sectionKey)}&class_name=in.(${encodeURIComponent(inList)})&select=day_of_week,period_label,class_name,subject,teacher_shortnames,teacher_ids&limit=10000`).catch(() => null);
    if (!Array.isArray(slots)) return { result: 'error', message: 'Could not read the routine.' };
    const meId = (await _resolveShortnamesForSection(sectionKey, [name], true))[name];
    const days = [0, 1, 2, 3, 4, 5, 6].map(dow => ({ date: 'w' + dow, dow }));
    return { result: 'success', together: _classCount.partnerTotals({ rows: [...rows.values()], slots, me: name, meId, days, held: () => true }) };
  },

  // How many classes of each class + subject of one teacher's routine fall in a date range, following the calendar:
  // weekly holidays, calendar holidays and vacations (for this section), make-up days (which follow another weekday's routine),
  // postponed periods and periods paused for an exam are not counted. Returns what was held and what was lost, and why.
  async countClassesInRange([callerId, p]) {
    const { section, shortname, from_date, to_date } = p || {};
    const ok = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
    if (!['school', 'college', 'honours'].includes(section) || !String(shortname || '').trim() || !ok(from_date) || !ok(to_date) || to_date < from_date) return { result: 'error', message: 'Pick a teacher and a valid date range.' };
    const span = Math.round((Date.parse(to_date + 'T00:00:00Z') - Date.parse(from_date + 'T00:00:00Z')) / 86400000);
    if (span > 400) return { result: 'error', message: 'At most 13 months at a time.' };
    const wk = await handlers.getWeeklyRoutine([section, String(shortname).trim()]);
    if (!wk || !wk.days) return { result: 'error', message: 'Could not read the routine.' };
    const q = encodeURIComponent;
    // on the shared College & Honours routine each class follows its own section's calendar
    const secRows = _rs.slotSections(section).length > 1 ? await supabaseRequest(`routine_slots?${_rs.sectionFilter(section)}&select=section,class_name&limit=10000`) : [];
    const secOfClass = {};
    (Array.isArray(secRows) ? secRows : []).forEach(x => { secOfClass[x.class_name] = x.section; });
    const { ev, ov, post, papers } = await _rangeCalendar(section, from_date, to_date);
    const parse = cell => String(cell || '').split(' + ').map(s => s.trim()).filter(Boolean).map(s => { const i = s.indexOf(' — '); return i < 0 ? null : { cls: s.slice(0, i).trim(), subj: s.slice(i + 3).trim() }; }).filter(Boolean);
    const offOn = (d, cls) => _duty.dayOffReason(secOfClass[cls] || section, d, ev, ov);
    const isPostponed = (d, per, cl) => post.some(x => String(x.class_date).slice(0, 10) === d && x.period_label === per && (!x.class_name || String(x.class_name).trim() === cl));
    const inExam = (d, per, cl) => papers.some(x => String(x.exam_date).slice(0, 10) === d && _exam.classCovers(x.class_name, cl) && (!(x.periods || []).length || x.periods.includes(per)));
    const rows = {}, lostDays = [], routineDays = [];
    const row = (cls, subj) => rows[cls + '|' + subj] || (rows[cls + '|' + subj] = { cls, subj, held: 0, holiday: 0, postponed: 0, exam: 0, dates: [] });
    for (let i = 0; i <= span; i++) {
      const d = new Date(Date.parse(from_date + 'T00:00:00Z') + i * 86400000).toISOString().slice(0, 10);
      const natural = new Date(d + 'T00:00:00Z').getUTCDay();
      const o = ov.find(x => String(x.work_date).slice(0, 10) === d);
      const offOf = cls => offOn(d, cls);
      const dow = o && o.follow_dow != null ? o.follow_dow : natural;
      routineDays.push({ date: d, dow });
      const dayCells = wk.days[WEEKDAYS[dow]] || {};
      const lostHere = [];
      for (const per of PERIOD_LABELS) {
        // sections taught together in one period (same subject) are one class, not one per section
        const bySubj = {};
        for (const c of parse(dayCells[per])) (bySubj[c.subj] = bySubj[c.subj] || []).push(c.cls);
        for (const subj of Object.keys(bySubj)) {
          const clsList = [...new Set(bySubj[subj])];
          const r = row(clsList.join(', '), subj);
          const off = offOf(clsList[0]);
          if (off) { r.holiday++; lostHere.push(r.cls + '|' + subj); continue; }
          if (clsList.every(cl => isPostponed(d, per, cl))) { r.postponed++; continue; }
          if (clsList.every(cl => inExam(d, per, cl))) { r.exam++; continue; }
          r.held++; r.dates.push(d);
        }
      }
      if (lostHere.length) lostDays.push({ date: d, reason: offOf(lostHere[0].split('|')[0].split(', ')[0]), items: lostHere });
    }
    const list = Object.values(rows).sort((a, b) => a.cls.localeCompare(b.cls, undefined, { numeric: true }) || a.subj.localeCompare(b.subj));
    // the same subject's total with the partners who also teach it in that class
    const myClasses = [...new Set(list.flatMap(r => r.cls.split(', ')))].map(c => `"${c.replace(/["\\]/g, '')}"`).join(',');
    const allSlots = !myClasses ? [] : await supabaseRequest(`routine_slots?${_rs.sectionFilter(section)}&class_name=in.(${q(myClasses)})&select=day_of_week,period_label,class_name,subject,teacher_shortnames,teacher_ids&limit=10000`).catch(() => null);
    const name = String(shortname).trim();
    const meId = (await _resolveShortnamesForSection(section, [name], true))[name];
    const together = Array.isArray(allSlots) ? _classCount.partnerTotals({
      rows: list, slots: allSlots, me: name, meId, days: routineDays,
      held: (d, per, cl) => !offOn(d, cl) && !isPostponed(d, per, cl) && !inExam(d, per, cl),
    }) : null;
    return { result: 'success', rows: list, lost_days: lostDays, together, from_date, to_date };
  },

  // Classes of every teacher of a section between two dates: by the routine, given to others, taken for others, and the total.
  async getTeacherClassCounts([sectionKey, from_date, to_date]) {
    const ok = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !isNaN(Date.parse(v + 'T00:00:00Z'));
    if (!['school', 'college', 'honours'].includes(sectionKey) || !ok(from_date) || !ok(to_date) || to_date < from_date) return { success: false, message: 'Pick a valid date range.' };
    const section = _rs.boardKey(sectionKey), t0 = Date.parse(from_date + 'T00:00:00Z'), span = Math.round((Date.parse(to_date + 'T00:00:00Z') - t0) / 86400000);
    if (span > 400) return { success: false, message: 'At most 13 months at a time.' };
    const [slots, dir, cal, days] = await Promise.all([
      supabaseRequest(`routine_slots?${_rs.sectionFilter(section)}&select=section,class_name,day_of_week,period_label,subject,teacher_shortnames&limit=10000`),
      handlers.getRoutineDirectory([section]).catch(() => []),
      _rangeCalendar(section, from_date, to_date),
      supabaseRequest(`routine_adjustment_days?section=eq.${section}&adjustment_date=gte.${from_date}&adjustment_date=lte.${to_date}&select=id,adjustment_date&limit=1000`),
    ]);
    if (!Array.isArray(slots) || !Array.isArray(days)) return { success: false, message: 'Could not read the routine.' };
    const dateOf = new Map(days.map(d => [d.id, String(d.adjustment_date).slice(0, 10)])), adjustments = [];
    const ids = [...dateOf.keys()];
    for (let i = 0; i < ids.length; i += 25) {
      const l = await supabaseRequest(`routine_adjustments?day_id=in.(${ids.slice(i, i + 25).join(',')})&select=day_id,period_label,absent_teacher_shortname,substitute_teacher_shortname&limit=10000`);
      if (!Array.isArray(l)) return { success: false, message: 'Could not read the adjustments.' };
      l.forEach(a => adjustments.push({ date: dateOf.get(a.day_id), period: a.period_label, from: a.absent_teacher_shortname, to: a.substitute_teacher_shortname }));
    }
    const { ev, ov, post, papers } = cal, day10 = v => String(v).slice(0, 10), off = new Map();
    const offOn = (sec, d) => { const k = sec + d; if (!off.has(k)) off.set(k, _duty.dayOffReason(sec, d, ev, ov)); return off.get(k); };
    const held = (s, d) => !offOn(s.section, d)
      && !post.some(x => day10(x.class_date) === d && x.period_label === s.period_label && (!x.class_name || String(x.class_name).trim() === s.class_name))
      && !papers.some(x => day10(x.exam_date) === d && _exam.classCovers(x.class_name, s.class_name) && (!(x.periods || []).length || x.periods.includes(s.period_label)));
    const dowOf = (sec, d) => { const o = ov.find(x => x.section === sec && day10(x.work_date) === d); return o && o.follow_dow != null ? o.follow_dow : new Date(d + 'T00:00:00Z').getUTCDay(); };
    const dates = Array.from({ length: span + 1 }, (_, i) => new Date(t0 + i * 86400000).toISOString().slice(0, 10));
    const totals = _classCount.teacherTotals({ slots, dates, dowOf, held, adjustments });
    const rows = [], low = v => String(v || '').toLowerCase().replace(/\s+/g, '');
    (Array.isArray(dir) ? dir : []).forEach(d => { const t = totals.get(low(d.shortname)); if (t) { rows.push({ ...t, name: d.fullName || t.code }); totals.delete(low(d.shortname)); } });
    [...totals.values()].sort((x, y) => x.code.localeCompare(y.code)).forEach(t => rows.push({ ...t, name: t.code }));
    const secs = [...new Set(slots.map(s => s.section))];
    return { success: true, rows, working_days: dates.filter(d => secs.some(s => !offOn(s, d))).length, from_date, to_date };
  },

  // Cord / VP / Admin: the selected periods of the selected working days are not held. Nobody earns class XP for them, an
  // adjustment already made for them is removed, and the lesson planned for each goes on to the next class (lesson plan "hold").
  async savePostponement([callerId, p]) {
    if (!(await _canRunSection(callerId, (p || {}).section))) return { result: 'error', message: _SECTION_DENIED };
    const section = _rs.boardKey((p || {}).section);
    if (!['school', 'college', 'honours'].includes(section)) return { result: 'error', message: 'Pick a section.' };
    const today = new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10);
    const dates = [...new Set((Array.isArray(p.dates) ? p.dates : []).map(String))].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const periods = (Array.isArray(p.periods) ? p.periods : []).filter(x => PERIOD_LABELS.includes(x));
    const classes = (Array.isArray(p.class_names) ? p.class_names : []).map(x => String(x).trim()).filter(Boolean).slice(0, 80);
    if (!dates.length) return { result: 'error', message: 'Pick at least one day.' };
    if (!periods.length) return { result: 'error', message: 'Pick at least one period.' };
    if (dates.length > 31) return { result: 'error', message: 'At most 31 days at once.' };
    if (dates.some(d => d < today)) return { result: 'error', message: 'Only today and later days can be postponed.' };
    const reason = String(p.reason || '').trim().slice(0, 200) || null;
    const wd = await handlers.getWorkingDays([callerId, { section, from_date: dates[0], to_date: dates[dates.length - 1] }]);
    if (wd.result !== 'success') return wd;
    const off = dates.filter(d => { const x = wd.days.find(y => y.date === d); return !x || x.off; });
    if (off.length) return { result: 'error', message: `${off.join(', ')} ${off.length > 1 ? 'are' : 'is'} not a working day.` };
    const existing = await supabaseRequest(`postponed_periods?${_rs.sectionFilter(section)}&class_date=in.(${dates.join(',')})&select=class_date,period_label,class_name`);
    const have = new Set((Array.isArray(existing) ? existing : []).map(x => `${String(x.class_date).slice(0, 10)}|${x.period_label}|${x.class_name || ''}`));
    const rows = [];
    for (const d of dates) for (const per of periods) for (const c of (classes.length ? classes : [null])) {
      if (!have.has(`${d}|${per}|${c || ''}`)) rows.push({ section, class_date: d, period_label: per, class_name: c, reason, created_by: callerId });
    }
    if (rows.length) {
      const res = await supabaseRequest('postponed_periods', 'POST', rows);
      if (res && res.error) return { result: 'error', message: res.details || res.error };
    }
    // adjustments already made for those periods are not needed any more
    let removed = 0;
    const dayRows = await supabaseRequest(`routine_adjustment_days?section=eq.${section}&adjustment_date=in.(${dates.join(',')})&select=id`);
    for (const dr of (Array.isArray(dayRows) ? dayRows : [])) {
      const adj = await supabaseRequest(`routine_adjustments?day_id=eq.${dr.id}&period_label=in.(${periods.map(x => encodeURIComponent('"' + x + '"')).join(',')})&select=id,original_class_name`);
      const ids = (Array.isArray(adj) ? adj : []).filter(a => !classes.length || classes.includes(String(a.original_class_name).trim())).map(a => a.id);
      if (ids.length) { await supabaseRequest(`routine_adjustments?id=in.(${ids.join(',')})`, 'DELETE'); removed += ids.length; }
    }
    // the planned lesson of each postponed class moves on to the next class
    let held = 0;
    try {
      const api = _makeDistributeApi(), who = { id: String(callerId), roles: ['Admin'], isAdmin: true, has: () => true };
      for (const d of dates) for (const per of periods) {
        const items = await supabaseRequest(`lesson_schedule_items?class_date=eq.${d}&period_label=eq.${encodeURIComponent(per)}&kind=eq.lesson&select=schedule_id,track_id,schedule:lesson_schedules(class_name)`);
        const seen = new Set();
        for (const it of (Array.isArray(items) ? items : [])) {
          const cls = it.schedule && it.schedule.class_name;
          if (classes.length && !classes.includes(cls)) continue;
          const key = `${it.schedule_id}|${it.track_id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          try { await api.run('hold', { schedule_id: it.schedule_id, track_id: it.track_id, date: d, period: per }, who); held++; } catch (e) { console.error('postpone hold failed', e && e.message); }
        }
      }
    } catch (e) { console.error('postpone lesson hold failed', e && e.message); }
    return { result: 'success', added: rows.length, removed_adjustments: removed, lessons_moved: held };
  },

  async listPostponements([callerId, { section, from_date }]) {
    if (!(await _canRunSection(callerId, section))) return { result: 'error', message: _SECTION_DENIED };
    if (!['school', 'college', 'honours'].includes(section)) return { result: 'error', message: 'Pick a section.' };
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(from_date || '')) ? from_date : new Date().toISOString().slice(0, 10);
    const rows = await supabaseRequest(`postponed_periods?${_rs.sectionFilter(section)}&class_date=gte.${from}&order=class_date.asc,period_label.asc&limit=1000`);
    return { result: 'success', rows: (Array.isArray(rows) ? rows : []).map(r => ({ id: r.id, date: String(r.class_date).slice(0, 10), period: r.period_label, class_name: r.class_name, reason: r.reason })) };
  },

  async removePostponement([callerId, ids]) {
    if (!(await _isCordVpOrAdmin(callerId))) return { result: 'error', message: 'Not authorized.' };
    const list = (Array.isArray(ids) ? ids : [ids]).map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 500);
    if (!list.length) return { result: 'error', message: 'Nothing to remove.' };
    {
      const rows = await supabaseRequest(`postponed_periods?id=in.(${list.join(',')})&select=section`);
      for (const sec of new Set((Array.isArray(rows) ? rows : []).map(r => r.section))) if (!(await _canRunSection(callerId, sec))) return { result: 'error', message: _SECTION_DENIED };
    }
    await supabaseRequest(`postponed_periods?id=in.(${list.join(',')})`, 'DELETE');
    return { result: 'success' };
  },

  // ── Exam routine (Cord / VP / Admin): one Excel file with the exam routine of the students and the invigilation roster ──
  async previewExamRoutine([callerId, { section, papers, duties, seats }]) {
    if (!(await _isExamCommittee(callerId))) return { result: 'error', message: 'Not authorized.' };
    if (!['school', 'college', 'honours'].includes(section)) return { result: 'error', message: 'Pick a section.' };
    const parsed = _exam.parseExam(Array.isArray(papers) ? papers.slice(0, 3000) : [], Array.isArray(duties) ? duties.slice(0, 3000) : [], Array.isArray(seats) ? seats.slice(0, 8000) : []);
    await _examCheck(section, parsed);
    return { result: 'success', papers: parsed.papers.length, duties: parsed.duties.length, seats: parsed.seats.length, errors: parsed.errors.slice(0, 60), warnings: parsed.warnings.slice(0, 60),
      dates: [...new Set(parsed.papers.map(x => x.exam_date))].sort(), classes: [...new Set(parsed.papers.map(x => x.class_name))] };
  },

  // Replaces the section's active exam routine (the old set is kept, switched off) and tells every invigilator.
  async publishExamRoutine([callerId, { section, name, papers, duties, seats }]) {
    if (!(await _isExamCommittee(callerId))) return { result: 'error', message: 'Not authorized.' };
    if (!['school', 'college', 'honours'].includes(section)) return { result: 'error', message: 'Pick a section.' };
    const parsed = _exam.parseExam(Array.isArray(papers) ? papers.slice(0, 3000) : [], Array.isArray(duties) ? duties.slice(0, 3000) : [], Array.isArray(seats) ? seats.slice(0, 8000) : []);
    await _examCheck(section, parsed);
    if (parsed.errors.length) return { result: 'error', message: parsed.errors[0], errors: parsed.errors.slice(0, 60) };
    if (!parsed.papers.length) return { result: 'error', message: 'The exam routine has no papers.' };
    const title = String(name || '').trim().slice(0, 80) || `Exam routine ${new Date().toISOString().slice(0, 10)}`;
    const made = await supabaseRequest('exam_routine_sets', 'POST', { section, name: title, active: false, published_by: callerId });
    const setId = Array.isArray(made) && made[0] && made[0].id;
    if (!setId) return { result: 'error', message: (made && (made.details || made.error)) || 'Could not save.' };
    for (const [table, rows] of [['exam_routine_papers', parsed.papers]]) {
      for (let i = 0; i < rows.length; i += 500) {
        const res = await supabaseRequest(table, 'POST', rows.slice(i, i + 500).map(r => ({ ...r, set_id: setId })), 20000);
        if (res && res.error) { await supabaseRequest(`exam_routine_sets?id=eq.${setId}`, 'DELETE'); return { result: 'error', message: res.details || res.error }; }
      }
    }
    // the invigilators already picked per room stay with the new routine
    const oldSets = await supabaseRequest(`exam_routine_sets?${_rs.sectionFilter(section)}&active=eq.true&select=id`);
    if (Array.isArray(oldSets) && oldSets.length) {
      const keep = await supabaseRequest(`exam_invigilation?set_id=in.(${oldSets.map(x => x.id).join(',')})&select=exam_date,periods,time_text,room,class_name,teacher_shortname,note&limit=5000`);
      if (Array.isArray(keep) && keep.length) await supabaseRequest('exam_invigilation', 'POST', keep.map(r => ({ ...r, set_id: setId })), 20000);
    }
    await supabaseRequest(`exam_routine_sets?${_rs.sectionFilter(section)}&active=eq.true`, 'PATCH', { active: false });
    await supabaseRequest(`exam_routine_sets?id=eq.${setId}`, 'PATCH', { active: true });
    try {
      const names = [...new Set(parsed.duties.map(d => d.teacher_shortname))];
      const ids = names.length ? await _resolveUserIdsByShortnames(names) : {};
      const now = new Date().toISOString();
      const notifs = [];
      for (const n of names) if (ids[n]) {
        const mine = parsed.duties.filter(d => d.teacher_shortname === n).sort((a, b) => a.exam_date.localeCompare(b.exam_date));
        notifs.push({ user_id: ids[n], type: 'exam_duty', title: 'You have exam duties', message: `${mine.length} invigilation ${mine.length > 1 ? 'duties' : 'duty'}, from ${mine[0].exam_date}. See My exam duties on your dashboard.`, data: { set_id: setId }, is_read: false, created_at: now });
      }
      if (notifs.length) await supabaseRequest('notifications', 'POST', notifs);
    } catch (e) { console.error('exam duty notifications failed', e && e.message); }
    return { result: 'success', set_id: setId, papers: parsed.papers.length, duties: parsed.duties.length, seats: parsed.seats.length, warnings: parsed.warnings };
  },

  // Invigilators picked per room (the Exam Committee's "Rooms and invigilators"): replaces the room's duty of that date.
  // Each becomes an extra duty when the day is set up, with the duty bonus.
  async saveRoomInvigilators([callerId, p]) {
    if (!(await _isExamCommittee(callerId))) return { result: 'error', message: 'Not authorized.' };
    const { section } = p || {};
    if (!['school', 'college', 'honours'].includes(section)) return { result: 'error', message: 'Pick a section.' };
    const date = String(p.date || ''), room = String(p.room || '').trim().slice(0, 40);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { result: 'error', message: 'Pick the exam day.' };
    if (!room) return { result: 'error', message: 'Pick the room.' };
    const periods = (Array.isArray(p.periods) ? p.periods : []).filter(x => PERIOD_LABELS.includes(x));
    if (!periods.length) return { result: 'error', message: 'Pick the periods.' };
    const teachers = [...new Set((Array.isArray(p.teachers) ? p.teachers : []).map(x => String(x).trim()).filter(Boolean))].slice(0, 12);
    const sets = await supabaseRequest(`exam_routine_sets?${_rs.sectionFilter(section)}&active=eq.true&select=id&limit=1`);
    const setId = Array.isArray(sets) && sets[0] && sets[0].id;
    if (!setId) return { result: 'error', message: 'Publish the exam routine of this section first.' };
    const dir = await handlers.getRoutineDirectory([section]);
    const known = new Set((Array.isArray(dir) ? dir : []).map(d => String(d.shortname).trim().toLowerCase()));
    const bad = teachers.filter(t => known.size && !known.has(t.toLowerCase()));
    if (bad.length) return { result: 'error', message: `Unknown teacher: ${bad.join(', ')}.` };
    await supabaseRequest(`exam_invigilation?set_id=eq.${setId}&exam_date=eq.${date}&room=eq.${encodeURIComponent(room)}`, 'DELETE');
    if (teachers.length) {
      const rows = teachers.map(t => ({ set_id: setId, exam_date: date, periods, time_text: String(p.time_text || '').trim().slice(0, 40) || null, room, class_name: String(p.class_name || '').trim().slice(0, 40) || null, teacher_shortname: t, note: null }));
      const res = await supabaseRequest('exam_invigilation', 'POST', rows);
      if (res && res.error) return { result: 'error', message: res.details || res.error };
      try {
        const ids = await _resolveUserIdsByShortnames(teachers);
        const now = new Date().toISOString();
        const notifs = teachers.filter(t => ids[t]).map(t => ({ user_id: ids[t], type: 'exam_duty', title: 'You have an exam duty', message: `Invigilation on ${date}, room ${room}, ${periods.join(', ')}.`, data: { set_id: setId }, is_read: false, created_at: now }));
        if (notifs.length) await supabaseRequest('notifications', 'POST', notifs);
      } catch (e) { console.error('room duty notifications failed', e && e.message); }
    }
    return { result: 'success', saved: teachers.length };
  },

  // The routine directory (shortname + full name) for the invigilator picker.
  async getExamTeacherList([callerId, { section }]) {
    if (!(await _isExamCommittee(callerId))) return { result: 'error', message: 'Not authorized.' };
    const dir = await handlers.getRoutineDirectory([section || 'school']);
    return { result: 'success', teachers: (Array.isArray(dir) ? dir : []).map(d => ({ shortname: d.shortname, name: d.fullName || '' })) };
  },

  async getExamRoutine([callerId, { section }]) {
    if (!(await _isExamCommittee(callerId))) return { result: 'error', message: 'Not authorized.' };
    const sets = await supabaseRequest(`exam_routine_sets?${_rs.sectionFilter(section)}&active=eq.true&select=id,name,published_at&limit=1`);
    const set = Array.isArray(sets) && sets[0];
    if (!set) return { result: 'success', set: null, papers: [], duties: [] };
    const [papers, duties, seatCount] = await Promise.all([
      supabaseRequest(`exam_routine_papers?set_id=eq.${set.id}&order=exam_date.asc,class_name.asc&limit=3000`),
      supabaseRequest(`exam_invigilation?set_id=eq.${set.id}&order=exam_date.asc,teacher_shortname.asc&limit=3000`),
      Promise.resolve([]),
    ]);
    return { result: 'success', set, papers: Array.isArray(papers) ? papers : [], duties: Array.isArray(duties) ? duties : [], seats: Array.isArray(seatCount) ? seatCount.length : 0 };
  },

  async removeExamRoutine([callerId, { section }]) {
    if (!(await _isExamCommittee(callerId))) return { result: 'error', message: 'Not authorized.' };
    await supabaseRequest(`exam_routine_sets?${_rs.sectionFilter(section)}&active=eq.true`, 'PATCH', { active: false });
    return { result: 'success' };
  },

  // The invigilation duties of the signed-in teacher from today on (any staff).
  async getMyExamDuties([callerId]) {
    if (!callerId) return { result: 'success', duties: [] };
    const mine = await supabaseRequest(`routine_slots?teacher_ids=cs.${encodeURIComponent('{' + String(callerId).replace(/[{},"]/g, '') + '}')}&select=teacher_ids,teacher_shortnames&limit=1`);
    const slot = Array.isArray(mine) && mine[0];
    const sn = slot ? (slot.teacher_shortnames || [])[(slot.teacher_ids || []).findIndex(x => String(x) === String(callerId))] : '';
    if (!sn) return { result: 'success', duties: [] };
    const today = _todayBdIso();
    const sets = await supabaseRequest('exam_routine_sets?active=eq.true&select=id');
    if (!Array.isArray(sets) || !sets.length) return { result: 'success', duties: [] };
    const rows = await supabaseRequest(`exam_invigilation?set_id=in.(${sets.map(x => x.id).join(',')})&teacher_shortname=ilike.${encodeURIComponent(sn)}&exam_date=gte.${today}&order=exam_date.asc&limit=100`);
    return { result: 'success', duties: (Array.isArray(rows) ? rows : []).map(r => ({ date: String(r.exam_date).slice(0, 10), periods: r.periods || [], time: r.time_text || '', room: r.room || '', class_name: r.class_name || '', note: r.note || '' })) };
  },

  // Why a teacher is being adjusted today: leave (all his classes), early leave (from a period), short leave (chosen periods),
  // or a duty in / outside campus (description + periods + optional time). Saved so it prints on the adjustment list and
  // drives class XP. One cause per teacher per day; saving again changes it.
  async saveAbsence([callerId, p]) {
    if (!(await _canRunSection(callerId, (p || {}).section))) return { success: false, message: _SECTION_DENIED };
    const { shortname, cause } = p || {};
    const section = _rs.boardKey((p || {}).section);
    if (!_duty.CAUSES[cause]) return { success: false, message: 'Pick a cause.' };
    const duty = _duty.isDuty(cause) ? _duty.dutyParts(p) : null;
    const dutyErr = _duty.checkDuty(cause, duty && duty.type);
    if (dutyErr) return { success: false, message: dutyErr };
    const board = await _openBoard(section, p.date);
    if (board.error) return { success: false, message: board.error };
    const row = board.rows.find(r => r.shortname.toLowerCase() === String(shortname || '').trim().toLowerCase());
    if (!row) return { success: false, noClass: true, message: `${shortname} has no class on this day.` };
    // periods where he has (or had, before it was covered) a class today
    const mine = board.periods.filter(per => !(board.adjustments || []).some(a => String(a.coveredBy).toLowerCase() === row.shortname.toLowerCase() && a.period === per) && (String(row.periods[per] || '').includes(';') || (board.adjustments || []).some(a => a.shortname.toLowerCase() === row.shortname.toLowerCase() && a.period === per)));
    const pick = _duty.periodsForCause(cause, mine, { from: p.from_period, selected: p.periods });
    if (pick.error) return { success: false, message: pick.error };
    const dayRows = await supabaseRequest(`routine_adjustment_days?section=eq.${encodeURIComponent(section)}&adjustment_date=eq.${encodeURIComponent(board.isoDate)}&select=id`);
    const dayId = Array.isArray(dayRows) && dayRows[0] && dayRows[0].id;
    if (!dayId) return { success: false, message: "Could not resolve today's set-up day." };
    const clean = v => { const t = String(v == null ? '' : v).trim(); return t ? t.slice(0, 300) : null; };
    if (duty) { duty.type = await _rememberDuty(cause, 'type', duty.type, callerId); duty.place = await _rememberDuty(cause, 'place', duty.place, callerId); duty.text = [duty.type, duty.place].filter(Boolean).join(', '); }
    const body = {
      day_id: dayId, teacher_shortname: row.shortname, cause, description: duty ? duty.text : null, duty_type: duty ? duty.type : null, duty_place: (duty && duty.place) || null,
      periods: pick.periods, time_from: _duty.isDuty(cause) ? clean(p.time_from) : null, time_to: _duty.isDuty(cause) ? clean(p.time_to) : null,
      source: 'manual', created_by: callerId,
    };
    // a change of cause replaces the old one, as long as none of its periods was covered yet for a different reason
    const old = (board.absences || []).filter(a => a.shortname.toLowerCase() === row.shortname.toLowerCase());
    const covered = (board.adjustments || []).filter(a => !a.permanent && a.shortname.toLowerCase() === row.shortname.toLowerCase());
    const dropped = covered.filter(a => !pick.periods.includes(a.period));
    if (dropped.length) return { success: false, message: `${dropped.map(a => a.period).join(', ')} ${dropped.length > 1 ? 'are' : 'is'} already given to another teacher. Remove that adjustment first.` };
    let res;
    if (old.length) {
      for (const a of old.slice(1)) await supabaseRequest(`routine_absences?id=eq.${a.id}`, 'DELETE');
      res = await supabaseRequest(`routine_absences?id=eq.${old[0].id}`, 'PATCH', body);
    } else res = await supabaseRequest('routine_absences', 'POST', body);
    if (res && res.error) return { success: false, message: res.details || res.error };
    const id = Array.isArray(res) && res[0] ? res[0].id : (old[0] && old[0].id);
    // covers already given belong to this cause now
    if (id) await supabaseRequest(`routine_adjustments?day_id=eq.${dayId}&permanent_id=is.null&absent_teacher_shortname=ilike.${encodeURIComponent(row.shortname)}`, 'PATCH', { absence_id: id });
    // periods the teacher was already given to cover and will now miss
    const gone = _duty.awayPeriods({ cause, periods: pick.periods });
    const covering = (board.adjustments || []).filter(a => String(a.coveredBy).toLowerCase() === row.shortname.toLowerCase() && gone.includes(a.period)).map(a => `${a.period} (for ${a.shortname})`);
    return { success: true, message: 'Saved.', id, periods: pick.periods, covering };
  },

  // The open page /adjustments (no sign-in): today's list only, whatever the caller sends. Kept for 20 seconds.
  async getPublicAdjustments() {
    const date = _todayBdIso(), now = Date.now();
    if (!_openAdjust || _openAdjust.date !== date || now - _openAdjust.t > 20000) {
      const job = (async () => {
        const days = await supabaseRequest(`routine_adjustment_days?adjustment_date=eq.${date}&select=section`);
        if (!Array.isArray(days)) throw new Error('Could not load the adjustments.');
        const sections = [];
        for (const [key, label] of [['school', 'School'], ['college', 'College & Honours']]) {
          if (!days.some(d => d.section === key)) continue;
          const [board, dir] = await Promise.all([_buildRoutineBoard(key, date), handlers.getRoutineDirectory([key])]);
          if (!board.error) sections.push(publicSection(key, label, board, dir, await _adjustSeen(board, date).catch(() => ({}))));
        }
        return { success: true, date, at: new Date().toLocaleTimeString('en-US', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit' }), sections };
      })();
      const mine = _openAdjust = { date, t: now, job };
      job.catch(() => { if (_openAdjust === mine) _openAdjust = null; });
    }
    return _openAdjust.job;
  },

  // The published week of one section, for the routine by weekday (Routine page and the open page /adjustments).
  // Open to everybody: names, short names, classes and subjects only, no ids. Kept for a minute.
  async getDayRoutine([sectionKey]) {
    const key = sectionKey === 'school' ? 'school' : sectionKey === 'college' || sectionKey === 'honours' ? 'college' : '';
    if (!key) return { success: false, message: 'Bad section' };
    const had = _dayRoutine.get(key);
    if (had && Date.now() - had.t < 60000) return had.job;
    const job = (async () => {
      const [slots, dir] = await Promise.all([
        supabaseRequest(`routine_slots?${_rs.sectionFilter(key)}&select=class_name,day_of_week,period_label,subject,teacher_shortnames&order=id.asc&limit=10000`),
        handlers.getRoutineDirectory([key]).catch(() => []),
      ]);
      if (!Array.isArray(slots)) throw new Error('Could not load the routine.');
      return { success: true, ...dayRoutine(slots, dir) };
    })();
    const mine = { t: Date.now(), job };
    _dayRoutine.set(key, mine);
    job.catch(() => { if (_dayRoutine.get(key) === mine) _dayRoutine.delete(key); });
    return job;
  },

  // Duty types and places entered before, latest first: the two dropdowns of the duty form.
  async getDutyOptions([callerId]) {
    if (!(await _isCordVpOrAdmin(callerId))) return { success: false, message: 'Not authorized.' };
    const rows = await supabaseRequest('duty_options?select=cause,kind,label&order=last_used.desc&limit=400');
    if (!Array.isArray(rows)) return { success: false, message: 'Could not load the earlier duties.' };
    return { success: true, options: rows };
  },

  // Take a cause away again (a mistake): his covers of today are removed with it, so the periods go back to him.
  async removeAbsence([callerId, id]) {
    if (!(await _isCordVpOrAdmin(callerId))) return { success: false, message: 'Not authorized.' };
    const n = Number(id);
    if (!Number.isInteger(n) || n <= 0) return { success: false, message: 'Bad request.' };
    {
      const ab = await supabaseRequest(`routine_absences?id=eq.${n}&select=day_id`);
      const dd = Array.isArray(ab) && ab[0] ? await supabaseRequest(`routine_adjustment_days?id=eq.${ab[0].day_id}&select=section`) : null;
      const sec = Array.isArray(dd) && dd[0] ? dd[0].section : null;
      if (sec && !(await _canRunSection(callerId, sec))) return { success: false, message: _SECTION_DENIED };
    }
    const del = await supabaseRequest(`routine_adjustments?absence_id=eq.${n}`, 'DELETE');
    if (del && del.error) return { success: false, message: del.details || del.error };
    const res = await supabaseRequest(`routine_absences?id=eq.${n}`, 'DELETE');
    if (res && res.error) return { success: false, message: res.details || res.error };
    return { success: true };
  },

  // "Seed" today's working day — Postgres-backed, this now only records
  // which date/weekday is "active" (routine_adjustment_days), since the
  // actual schedule is always resolved live from routine_slots; nothing to
  // physically copy, so this is near-instant (no more "pending"/polling
  // case — kept success/message-only for the existing client contract).
  // Idempotent: re-running it for an already-set-up date is a no-op that
  // still reports success, never wiping that day's existing adjustments.
  async runDailyRoutineSetup([sectionKey, callerId, dateStr, makeupDow]) {
    sectionKey = _rs.boardKey(sectionKey);
    if (!(await _canRunSection(callerId, sectionKey))) return { success: false, message: _SECTION_DENIED };
    const date = dateStr || new Date().toISOString().slice(0, 10);
    const d = new Date(date + 'T00:00:00');
    if (isNaN(d)) return { success: false, message: 'Invalid date.' };
    let weekday = WEEKDAYS[d.getDay()];
    const existing = await supabaseRequest(`routine_adjustment_days?section=eq.${encodeURIComponent(sectionKey)}&adjustment_date=eq.${encodeURIComponent(date)}&select=id`);
    if (Array.isArray(existing) && existing.length) return { success: true, message: 'Already set up for this date.' };
    // Only a working day can be set up: not a weekly holiday, a calendar holiday or a vacation of this section.
    // Admin / Cord can run an off day as a make-up day that follows another weekday's routine (makeupDow 0 = Sunday ... 4 = Thursday).
    if (['school', 'college', 'honours'].includes(sectionKey)) {
      const wd = await handlers.getWorkingDays([callerId, { section: sectionKey, from_date: date, to_date: date }]);
      const day = wd && wd.days && wd.days[0];
      if (day && day.makeup && day.follow_dow != null) weekday = WEEKDAYS[day.follow_dow];
      else if (day && day.off) {
        if (makeupDow === undefined || makeupDow === null || makeupDow === '') return { success: false, offDay: true, message: `${date} is not a working day (${day.off}).` };
        if (!(await _isCordOrAdmin(callerId))) return { success: false, message: 'Only Admin or Cord can run an off day as a make-up day.' };
        const dow = Number(makeupDow);
        if (!Number.isInteger(dow) || dow < 0 || dow > 4) return { success: false, message: 'Pick the weekday whose routine to follow (Sunday to Thursday).' };
        const ov = await supabaseRequest('working_day_overrides?on_conflict=section,work_date', 'POST', { section: sectionKey, work_date: date, follow_dow: dow, note: `Make-up day (${day.off})`, created_by: callerId });
        if (ov && ov.error) return { success: false, message: ov.details || ov.error };
        weekday = WEEKDAYS[dow];
      }
    }
    const res = await supabaseRequest('routine_adjustment_days', 'POST', { section: sectionKey, adjustment_date: date, weekday, setup_by: callerId });
    if (res && res.error) return { success: false, message: res.details || res.error };
    // Exam invigilation of the day becomes a duty (in campus) for each invigilator: his clashing classes show up for cover and the duty bonus applies.
    let examDuties = 0;
    try {
      const dayId = Array.isArray(res) && res[0] && res[0].id;
      const sets = await supabaseRequest(`exam_routine_sets?${_rs.sectionFilter(sectionKey)}&active=eq.true&select=id`);
      if (dayId && Array.isArray(sets) && sets.length) {
        const duties = await supabaseRequest(`exam_invigilation?set_id=in.(${sets.map(x => x.id).join(',')})&exam_date=eq.${encodeURIComponent(date)}&select=*`);
        const by = {};
        (Array.isArray(duties) ? duties : []).forEach(d => { (by[d.teacher_shortname.toLowerCase()] = by[d.teacher_shortname.toLowerCase()] || { sn: d.teacher_shortname, list: [] }).list.push(d); });
        const rows = Object.values(by).map(g => {
          const periods = _duty.PERIODS.filter(p => g.list.some(d => (d.periods || []).includes(p)));
          const t = (g.list.find(d => d.time_text) || {}).time_text || '';
          const [tf, tt] = t.split(/\s*[-–]\s*/);
          const desc = g.list.map(d => `Exam invigilation${d.class_name ? ', ' + d.class_name : ''}${d.room ? ', room ' + d.room : ''}`).join('; ').slice(0, 300);
          return { day_id: dayId, teacher_shortname: g.sn, cause: 'duty_campus', description: desc, periods, time_from: tf || null, time_to: tt || null, source: 'exam', created_by: callerId };
        }).filter(r => r.periods.length);
        if (rows.length) { const ins = await supabaseRequest('routine_absences', 'POST', rows); if (!(ins && ins.error)) examDuties = rows.length; }
      }
    } catch (e) { console.error('exam duties for the day failed', e && e.message); }
    // the permanent list fills its classes of this weekday
    let skipped = [];
    try { skipped = await _applyPermanent(sectionKey, date, callerId); } catch (e) { console.error('permanent adjustments for the day failed', e && e.message); skipped = ['The permanent adjustments could not be added.']; }
    return { success: true, skipped, message: examDuties ? `Day set up. ${examDuties} exam duty entr${examDuties > 1 ? 'ies were' : 'y was'} added.` : 'Day set up.' };
  },

  // PDF generation (Drive-hosted, via the now-retired Apps Script) is
  // replaced by a direct client-side print (_printAdjustmentsList, reusing
  // _gfOpenPrintWindow the same way the Routine Printer already does) — no
  // server action needed for that anymore. getAdjustmentPdfHistory has
  // nothing to browse in the new model (no persisted files), so it's left
  // in place returning empty rather than removed, in case anything still
  // calls it.
  async getAdjustmentPdfHistory() {
    return [];
  },

  // ── STUDENT TAB DATA (delegated access) ──────────────────────────────────────
  // Admins pick teachers/staff per custom tab (portal_tabs.data_access_json in the
  // student schema); those users can view + export that tab's submissions here.

  async getMyTabDataAccess([userId]) {
    if (!userId) return [];
    // Four independent grant paths: the global per-tab allowlist
    // (portal_tabs.data_access_json), admin-given class-scoped grants
    // (tab_class_access), being a verified class teacher (automatic, every
    // enabled tab, scoped to their own class(es), no explicit grant
    // needed — sheet resolution is best-effort so explicit grants keep
    // working if the sheet is down), and holding a Field Category grant
    // for ANY category this tab is live-linked to
    // (portal_tabs.linked_categories_json) — any one of them counts,
    // filtered or not.
    const [tabs, scoped, assignments, catGrants] = await Promise.all([
      _sbStudent(`portal_tabs?select=tab_name,data_access_json,is_enabled,linked_categories_json&order=sort_order.asc`),
      _sbStudent(`tab_class_access?user_id=eq.${encodeURIComponent(userId)}&select=tab_name`),
      _getClassTeacherAssignments().catch(() => []),
      _sbStudent(`field_access_grants?user_id=eq.${encodeURIComponent(userId)}&select=category_name`),
    ]);
    const scopedNames = new Set((Array.isArray(scoped) ? scoped : []).map(r => r.tab_name));
    const isClassTeacher = assignments.some(a => a.resolvedUserId === userId);
    const myCategories = new Set((Array.isArray(catGrants) ? catGrants : []).map(g => g.category_name));
    const names = [];
    (Array.isArray(tabs) ? tabs : []).forEach(t => {
      let global = false;
      try { global = JSON.parse(t.data_access_json || '[]').includes(String(userId)); } catch {}
      let linkedCats = [];
      try { linkedCats = JSON.parse(t.linked_categories_json || '[]'); } catch {}
      const linkedMatch = Array.isArray(linkedCats) && linkedCats.some(c => myCategories.has(c));
      if (global || scopedNames.has(t.tab_name) || (isClassTeacher && t.is_enabled !== false) || linkedMatch) names.push(t.tab_name);
    });
    return names.map(tab_name => ({ tab_name }));
  },

  async getTabDataForUser([userId, tabName]) {
    if (!userId || !tabName) return { error: 'Not authorized.' };
    // authorization: the caller must be on this tab's global access list, or
    // hold class-scoped grants for it — checked server-side on every request,
    // never trusted from the client
    const tabRow = await _sbStudent(`portal_tabs?tab_name=eq.${encodeURIComponent(tabName)}`);
    const cfg = (Array.isArray(tabRow) && tabRow[0]) ? tabRow[0] : null;
    let allowed = [];
    try { allowed = JSON.parse(cfg?.data_access_json || '[]'); } catch {}
    const isGlobal = allowed.includes(String(userId));

    // Live-linked Field Categories (portal_tabs.linked_categories_json) —
    // a category grant with NO row_filter acts exactly like a global Data
    // Access grant; one WITH a row_filter is re-evaluated against the live
    // roster below rather than copied into a static list, so it tracks
    // both roster changes and any later edit to the category's own filter.
    // Holding grants in several linked categories at once unions together
    // (OR) — a student needs to match only one of them.
    let linkedCats = [];
    try { linkedCats = JSON.parse(cfg?.linked_categories_json || '[]'); } catch {}
    let linkedRowFilters = []; // [] = no link/no grant; entries can be null (unfiltered/global) or a filter object
    let isLinkedGlobal = false;
    if (!isGlobal && Array.isArray(linkedCats) && linkedCats.length) {
      const grantRows = await _sbStudent(`field_access_grants?user_id=eq.${encodeURIComponent(userId)}&category_name=in.(${linkedCats.map(encodeURIComponent).join(',')})&select=row_filter`);
      if (Array.isArray(grantRows) && grantRows.length) {
        linkedRowFilters = grantRows.map(g => (g.row_filter && typeof g.row_filter === 'object') ? g.row_filter : null);
        isLinkedGlobal = linkedRowFilters.some(f => f === null);
      }
    }

    // Class-scoped path: global grantees see everything (as always); a
    // scoped-only grantee sees just their granted class-sections' students,
    // with class/section columns prepended so multi-class views stay readable.
    // Grant sources merged here: explicit admin grants (tab_class_access) +
    // being the verified class teacher of a class (automatic, enabled tabs
    // only — no explicit grant needed; sheet resolution is best-effort so
    // explicit grants keep working if the sheet is down) + a live-linked
    // category's row_filter, matched per-student rather than via combos.
    let allowedStudentIds = null; // null = unrestricted (global grant)
    let roster; // student_id,student_name,roll,class,section,gender — the full
                // universe this call can ever show, submitted or not, so
                // non-submitters appear as blank/"not filled" rows instead of
                // silently vanishing from the list.
    if (!isGlobal && !isLinkedGlobal) {
      const [grants, assignments] = await Promise.all([
        _sbStudent(`tab_class_access?tab_name=eq.${encodeURIComponent(tabName)}&user_id=eq.${encodeURIComponent(userId)}&select=class,section,group`),
        cfg?.is_enabled !== false ? _getClassTeacherAssignments().catch(() => []) : Promise.resolve([]),
      ]);
      const seen = new Set();
      const filters = [];
      // grp === null means "no group constraint" (matches every group) — used
      // for sheet-resolved class teachers, since the routine sheet has no
      // concept of group. Explicit admin grants always carry a specific group
      // (defaulting to the literal value 'None'), matched exactly — that's the
      // whole point of making Class Access group-aware.
      const addFilter = (cls, sec, grp) => {
        if (!cls || !sec) return;
        const key = `${cls}|${sec}|${grp === null ? '*' : grp}`;
        if (seen.has(key)) return;
        seen.add(key);
        filters.push(grp !== null
          ? `and(class.eq.${encodeURIComponent(cls)},section.eq.${encodeURIComponent(sec)},group.eq.${encodeURIComponent(grp)})`
          : `and(class.eq.${encodeURIComponent(cls)},section.eq.${encodeURIComponent(sec)})`);
      };
      (Array.isArray(grants) ? grants : []).forEach(g => addFilter(g.class, g.section, g.group || 'None'));
      assignments.filter(a => a.resolvedUserId === userId).forEach(a => addFilter(
        CLASS_TEACHER_NAME_TO_STUDENT_CLASS[a.className] || a.className,
        CLASS_TEACHER_SECTION_ALIASES[a.section] || a.section,
        null
      ));
      let comboStudents = [];
      if (filters.length) {
        const orFilter = filters.join(',');
        const r = await _sbStudent(`students_data?or=(${orFilter})&select=student_id,student_name,roll,class,section,group,gender&order=roll.asc`);
        comboStudents = _sortByRoll(Array.isArray(r) ? r : []);
      }
      let linkedStudents = [];
      const activeFilters = linkedRowFilters.filter(f => f && Object.keys(f).length);
      if (activeFilters.length) {
        const all = await _sbStudentAllRows(`students_data?select=student_id,student_name,roll,class,section,group,gender,version`);
        linkedStudents = (Array.isArray(all) ? all : []).filter(s => activeFilters.some(f => _matchesRowFilter(s, f)));
      }
      const merged = {};
      [...comboStudents, ...linkedStudents].forEach(s => { merged[s.student_id] = s; });
      roster = Object.values(merged);
      if (!roster.length) return { error: 'Not authorized for this tab.' };
      allowedStudentIds = new Set(roster.map(s => String(s.student_id)));
    } else {
      const all = await _sbStudentAllRows(`students_data?select=student_id,student_name,roll,class,section,group,gender&order=class.asc,section.asc,roll.asc`);
      roster = (Array.isArray(all) ? all : []).sort((a, b) => String(a.class || '').localeCompare(String(b.class || '')) || String(a.section || '').localeCompare(String(b.section || '')) || _rollCompare(a, b));
    }
    const scopedCols = allowedStudentIds ? ['class', 'section', 'group'] : [];
    if (!roster.length) return { headers: ['student_id', ...scopedCols], rows: [], sort_meta: {}, filled: {} };

    let subRows = await _sbStudent(`portal_submissions?tab_name=eq.${encodeURIComponent(tabName)}`);
    if (!Array.isArray(subRows)) subRows = [];
    if (allowedStudentIds) subRows = subRows.filter(r => allowedStudentIds.has(String(r.student_id)));
    const subByStudent = {};
    subRows.forEach(r => { subByStudent[String(r.student_id)] = r.data || {}; });

    // Sort metadata (roll/name/class/section/gender per student) — always
    // returned so the teacher's own view can offer a "Sort by" control at
    // view-time rather than an admin pre-configuring one; none of these
    // live on the submission row itself. Keyed by student_id so the client
    // can re-sort without a round-trip regardless of display-column config.
    const sortMeta = {};
    roster.forEach(s => { sortMeta[String(s.student_id)] = s; });
    // Same keying — whether this student actually has a portal_submissions
    // row for this tab, independent of which individual fields are blank.
    const filled = {};
    roster.forEach(s => { filled[String(s.student_id)] = subByStudent.hasOwnProperty(String(s.student_id)); });

    // same config-ordered columns as the admin Data view
    const ordered = ['student_id', ...scopedCols];
    if (cfg) {
      try { JSON.parse(cfg.include_fields_json || '[]').forEach(k => { if (k && !ordered.includes(k)) ordered.push(k); }); } catch {}
      try {
        JSON.parse(cfg.fields_json || '[]').forEach(f => {
          const k = f?.data_key || f?.id;
          if (k && f.type !== 'group_label' && !ordered.includes(k)) ordered.push(k);
        });
      } catch {}
    }
    const extras = new Set();
    subRows.forEach(r => Object.keys(r.data || {}).forEach(k => { if (!ordered.includes(k)) extras.add(k); }));
    const headers = [...ordered, ...extras];
    const dataRows = roster.map(s => headers.map(h => {
      if (h === 'student_id') return s.student_id;
      const data = subByStudent[String(s.student_id)];
      if (scopedCols.includes(h)) return (data && data[h]) || s[h] || '';
      return data ? (data[h] ?? '') : '';
    }));
    return { headers, rows: dataRows, sort_meta: sortMeta, filled };
  },

  // ── CLASS TEACHER → STUDENT ROSTER ────────────────────────────────────────
  // _getClassTeacherAssignments (free-standing, above) does the actual sheet
  // resolution; these two handlers only ever look up by the CALLER's own
  // userId — a class/section is never accepted from the client.
  async getMyClassAssignments([userId, every]) {
    if (!userId) return { classes: [] };
    const assignments = await _getClassTeacherAssignments();
    if (every) {
      // the class picker of the Principal / VP / Cord / Admin: every class and section once, with its class teacher
      const users = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(userId)}&select=role`);
      const roles = String((Array.isArray(users) && users[0] && users[0].role) || '').split(',').map(r => r.trim());
      if (!roles.some(r => ['Principal', 'VP', 'Cord', 'Admin'].includes(r))) return { classes: [] };
      const names = {};
      const ids = [...new Set(assignments.map(a => a.resolvedUserId).filter(Boolean))];
      if (ids.length) {
        const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`);
        (Array.isArray(profiles) ? profiles : []).forEach(p => { names[p.teacher_id] = p.full_name; });
      }
      const seen = new Set();
      const classes = [];
      assignments.forEach(a => {
        const key = a.className + '||' + (a.section || '');
        if (seen.has(key)) return;
        seen.add(key);
        classes.push({ className: a.className, section: a.section || '', teacher: a.resolvedUserId ? (names[a.resolvedUserId] || a.resolvedUserId) : '' });
      });
      return { classes };
    }
    const classes = assignments
      .filter(a => a.resolvedUserId === userId)
      .map(({ classKey, className, section, extraCriteria }) => ({ classKey, className, section, extraCriteria: extraCriteria || {} }));
    return { classes };
  },

  async getMyClassRoster([userId, pick]) {
    if (!userId) return { classes: [] };
    const mine = await _classesFor(userId, pick);
    if (!mine.length) return { classes: [] };

    const classes = await Promise.all(mine.map(async ({ classKey, className, section, extraCriteria }) => {
      const studentClass = CLASS_TEACHER_NAME_TO_STUDENT_CLASS[className] || className;
      const studentSection = CLASS_TEACHER_SECTION_ALIASES[section] || section;
      const students = await _sbStudent(
        `students_data?class=eq.${encodeURIComponent(studentClass)}&section=eq.${encodeURIComponent(studentSection)}${_extraCriteriaQS(extraCriteria)}` +
        `&select=student_id,student_name,roll,gender,group,version,shift,phone_number,father_phone,mother_phone,photo&order=roll.asc`
      );
      return { classKey, className, section, students: _sortByRoll(Array.isArray(students) ? students : []) };
    }));

    // Part 19 (Clubs) — additive: load the club+branch list + each rostered
    // student's current membership so the "My Class" cards can show/assign
    // a club/branch inline, with no extra round-trip from the client.
    // Students are mainly assigned to a BRANCH (club is implied by it); a
    // club with no branches defined falls back to a club-only assignment.
    const [clubs, branchRows] = await Promise.all([
      supabaseRequest('clubs?select=id,name,description,badge_url&order=name.asc'),
      supabaseRequest('club_branches?select=id,club_id,name&order=name.asc'),
    ]);
    const clubList = Array.isArray(clubs) ? clubs : [];
    const branchNameById = {};
    const branchClubById = {};
    const branchesByClub = {};
    (Array.isArray(branchRows) ? branchRows : []).forEach(b => {
      branchNameById[b.id] = b.name; branchClubById[b.id] = b.club_id;
      (branchesByClub[b.club_id] = branchesByClub[b.club_id] || []).push({ id: b.id, name: b.name });
    });
    const clubNameById = {};
    clubList.forEach(c => { clubNameById[c.id] = c.name; c.branches = branchesByClub[c.id] || []; });
    const allStudentIds = classes.flatMap(c => c.students.map(s => s.student_id));
    if (allStudentIds.length) {
      const membershipByStudent = {};
      for (let i = 0; i < allStudentIds.length; i += 150) {
        const part = allStudentIds.slice(i, i + 150);
        const rows = await _sbStudent(`club_memberships?student_id=in.(${part.map(encodeURIComponent).join(',')})&select=student_id,club_id,branch_id`);
        (Array.isArray(rows) ? rows : []).forEach(r => { membershipByStudent[r.student_id] = r; });
      }
      classes.forEach(c => c.students.forEach(s => {
        const m = membershipByStudent[s.student_id];
        s.club_id = (m && m.club_id) || null;
        s.club_name = s.club_id ? (clubNameById[s.club_id] || null) : null;
        s.branch_id = (m && m.branch_id) || null;
        s.branch_name = s.branch_id ? (branchNameById[s.branch_id] || null) : null;
      }));
    }
    return { classes, clubs: clubList };
  },

  // ── CLUBS (Part 19) ───────────────────────────────────────────────────────
  // Admin creates clubs + assigns teachers as "club teacher"; a class
  // teacher assigns their own students (one club each, _getClassTeacherAssignments
  // scopes this exactly like getMyClassRoster above); a club teacher sees a
  // filterable roster of their club's members. clubs/club_teachers live in
  // this file's default teacher_staff profile (supabaseRequest); club
  // membership lives in the student profile (_sbStudent/_sbStudentWrite/
  // _sbStudentUpsert), same split class_teacher_assignments already uses.

  async listClubs([callerId]) {
    if (!(await _isCordOrAdmin(callerId)) && !(await _isOverseerCaller(callerId))) return { result: 'error', message: 'Only an Admin/Cord can manage clubs.' };
    const clubs = await supabaseRequest('clubs?select=id,name,description,badge_url&order=name.asc');
    const list = Array.isArray(clubs) ? clubs : [];
    if (!list.length) return { result: 'success', clubs: [] };
    const [memberRows, teacherRows, branchRows] = await Promise.all([
      _sbStudent('club_memberships?select=club_id'),
      supabaseRequest('club_teachers?select=id,club_id,user_id,branch_id'),
      supabaseRequest(`club_branches?club_id=in.(${list.map(c => c.id).join(',')})&select=id,club_id,name&order=name.asc`),
    ]);
    const countByClub = {};
    (Array.isArray(memberRows) ? memberRows : []).forEach(r => { countByClub[r.club_id] = (countByClub[r.club_id] || 0) + 1; });
    const branchNameById = {};
    const branchesByClub = {};
    (Array.isArray(branchRows) ? branchRows : []).forEach(b => { branchNameById[b.id] = b.name; (branchesByClub[b.club_id] = branchesByClub[b.club_id] || []).push({ id: b.id, name: b.name }); });
    const teacherRowsByClub = {};
    (Array.isArray(teacherRows) ? teacherRows : []).forEach(r => { (teacherRowsByClub[r.club_id] = teacherRowsByClub[r.club_id] || []).push(r); });
    const allTeacherIds = [...new Set((Array.isArray(teacherRows) ? teacherRows : []).map(r => r.user_id))];
    let nameById = {};
    if (allTeacherIds.length) {
      const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${allTeacherIds.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`);
      (Array.isArray(profiles) ? profiles : []).forEach(p => { nameById[p.teacher_id] = p.full_name; });
    }
    list.forEach(c => {
      c.member_count = countByClub[c.id] || 0;
      c.teachers = (teacherRowsByClub[c.id] || []).map(r => ({
        user_id: r.user_id, full_name: nameById[r.user_id] || r.user_id,
        branch_id: r.branch_id || null, branch_name: r.branch_id ? (branchNameById[r.branch_id] || null) : null,
      }));
      c.branches = branchesByClub[c.id] || [];
    });
    return { result: 'success', clubs: list };
  },

  async saveClubBranch([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Only an Admin/Cord can manage club branches.' };
    const p = payload || {};
    if (!p.club_id) return { result: 'error', message: 'Missing club.' };
    const name = String(p.name || '').trim();
    if (!name) return { result: 'error', message: 'Name is required.' };
    if (p.id) {
      const updated = await supabaseRequest(`club_branches?id=eq.${encodeURIComponent(p.id)}`, 'patch', { name });
      if (updated?.error) return { result: 'error', message: updated.details || updated.error };
      return { result: 'success', branch: updated[0] };
    }
    const created = await supabaseRequest('club_branches', 'post', { club_id: p.club_id, name });
    if (created?.error) return { result: 'error', message: created.details || created.error };
    return { result: 'success', branch: created[0] };
  },

  async deleteClubBranch([callerId, id]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Only an Admin/Cord can manage club branches.' };
    if (!id) return { result: 'error', message: 'Missing branch id.' };
    const members = await _sbStudent(`club_memberships?branch_id=eq.${encodeURIComponent(id)}&select=student_id`);
    if (Array.isArray(members) && members.length) {
      return { result: 'error', message: `Remove all ${members.length} member(s) from this branch first.` };
    }
    const deleted = await supabaseRequest(`club_branches?id=eq.${encodeURIComponent(id)}`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    return { result: 'success' };
  },

  // Students self-assign their own club/branch on the Student Portal until
  // an Admin/VP/Cord locks it (default OPEN — matches "students can fill
  // until locked", not the other way round); re-opened anytime, same flag.
  // Stored in the existing generic system_settings key-value table (no new
  // migration needed) under 'club_self_assign_locked'.
  async getClubSelfAssignLock() {
    const rows = await supabaseRequest(`system_settings?key=eq.club_self_assign_locked&select=value`);
    const row = Array.isArray(rows) && rows[0];
    return { result: 'success', locked: row ? !!row.value : false };
  },

  async setClubSelfAssignLock([callerId, locked]) {
    if (!(await _isClubLockAdmin(callerId))) return { result: 'error', message: 'Only an Admin/VP/Cord can lock/unlock club selection.' };
    const saved = await supabaseRequest('system_settings?on_conflict=key', 'post', { key: 'club_self_assign_locked', value: !!locked });
    if (saved?.error) return { result: 'error', message: saved.details || saved.error };
    return { result: 'success', locked: !!locked };
  },

  async createClub([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Only an Admin/Cord can create a club.' };
    const p = payload || {};
    const name = String(p.name || '').trim();
    if (!name) return { result: 'error', message: 'Name is required.' };
    const created = await supabaseRequest('clubs', 'post', {
      name, created_by: callerId,
      description: p.description != null ? String(p.description).trim() || null : null,
      badge_url: p.badge_url != null ? String(p.badge_url).trim() || null : null,
    });
    if (created?.error) return { result: 'error', message: created.details || created.error };
    return { result: 'success', club: created[0] };
  },

  async updateClub([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Only an Admin/Cord can edit a club.' };
    const p = payload || {};
    if (!p.id) return { result: 'error', message: 'Missing club id.' };
    const name = String(p.name || '').trim();
    if (!name) return { result: 'error', message: 'Name is required.' };
    const patch = { name };
    if (p.description !== undefined) patch.description = String(p.description).trim() || null;
    if (p.badge_url !== undefined) patch.badge_url = String(p.badge_url).trim() || null;
    const updated = await supabaseRequest(`clubs?id=eq.${encodeURIComponent(p.id)}`, 'patch', patch);
    if (updated?.error) return { result: 'error', message: updated.details || updated.error };
    return { result: 'success', club: updated[0] };
  },

  async deleteClub([callerId, id]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Only an Admin/Cord can delete a club.' };
    if (!id) return { result: 'error', message: 'Missing club id.' };
    const members = await _sbStudent(`club_memberships?club_id=eq.${encodeURIComponent(id)}&select=student_id`);
    if (Array.isArray(members) && members.length) {
      return { result: 'error', message: `Remove all ${members.length} member(s) from this club first.` };
    }
    const deleted = await supabaseRequest(`clubs?id=eq.${encodeURIComponent(id)}`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    return { result: 'success' };
  },

  // branch_id is optional -- a teacher can now be scoped to one specific
  // branch (e.g. just "Astronomy") instead of always the whole club, and
  // can hold several such assignments (one per branch) plus optionally a
  // separate whole-club one. Each (club, teacher, branch-or-whole-club)
  // combination is its own row, checked for first to stay idempotent.
  async assignClubTeacher([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Only an Admin/Cord can assign a club teacher.' };
    const p = payload || {};
    if (!p.club_id || !p.user_id) return { result: 'error', message: 'Missing club or user.' };
    const branchId = p.branch_id || null;
    const branchFilter = branchId ? `branch_id=eq.${encodeURIComponent(branchId)}` : 'branch_id=is.null';
    const existing = await supabaseRequest(`club_teachers?club_id=eq.${encodeURIComponent(p.club_id)}&user_id=eq.${encodeURIComponent(p.user_id)}&${branchFilter}&select=id`);
    if (Array.isArray(existing) && existing.length) return { result: 'success' };
    const created = await supabaseRequest('club_teachers', 'post', { club_id: p.club_id, user_id: p.user_id, branch_id: branchId });
    if (created?.error) return { result: 'error', message: created.details || created.error };
    return { result: 'success' };
  },

  async removeClubTeacher([callerId, payload]) {
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Only an Admin/Cord can remove a club teacher.' };
    const p = payload || {};
    if (!p.club_id || !p.user_id) return { result: 'error', message: 'Missing club or user.' };
    let q = `club_teachers?club_id=eq.${encodeURIComponent(p.club_id)}&user_id=eq.${encodeURIComponent(p.user_id)}`;
    q += p.branch_id ? `&branch_id=eq.${encodeURIComponent(p.branch_id)}` : '&branch_id=is.null';
    const deleted = await supabaseRequest(q, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    return { result: 'success' };
  },

  async getMyClubTeacherClubs([callerId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const myRows = await supabaseRequest(`club_teachers?user_id=eq.${encodeURIComponent(callerId)}&select=club_id,branch_id`);
    const myList = Array.isArray(myRows) ? myRows : [];
    const clubIds = [...new Set(myList.map(r => r.club_id))];
    if (!clubIds.length) return { result: 'success', clubs: [] };
    // Whole-club assignment (branch_id null) for a club means null here too
    // (no branch restriction) -- a club teacher only ever has SOME branch
    // ids here when every one of their rows for that club is branch-specific.
    const myBranchIdsByClub = {};
    clubIds.forEach(cid => {
      const rowsForClub = myList.filter(r => r.club_id === cid);
      myBranchIdsByClub[cid] = rowsForClub.some(r => !r.branch_id) ? null : rowsForClub.map(r => r.branch_id);
    });
    const clubs = await supabaseRequest(`clubs?id=in.(${clubIds.join(',')})&select=id,name,description,badge_url&order=name.asc`);
    const list = Array.isArray(clubs) ? clubs : [];
    if (list.length) {
      const branchRows = await supabaseRequest(`club_branches?club_id=in.(${clubIds.join(',')})&select=id,club_id,name&order=name.asc`);
      const branchesByClub = {};
      (Array.isArray(branchRows) ? branchRows : []).forEach(b => { (branchesByClub[b.club_id] = branchesByClub[b.club_id] || []).push({ id: b.id, name: b.name }); });
      list.forEach(c => { c.branches = branchesByClub[c.id] || []; c.my_branch_ids = myBranchIdsByClub[c.id]; });
    }
    return { result: 'success', clubs: list };
  },

  // Low-sensitivity directory (club names/badges aren't secret) so any
  // signed-in teacher can pick which club to post/read a notice for, even
  // if they're not that club's own Club Teacher — the Club Notices tab's picker.
  async listAllClubsBasic([callerId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const [clubs, branches, mine] = await Promise.all([
      supabaseRequest('clubs?select=id,name,badge_url&order=name.asc'),
      supabaseRequest('club_branches?select=id,club_id,name&order=name.asc'),
      supabaseRequest(`club_teachers?user_id=eq.${encodeURIComponent(callerId)}&select=club_id,branch_id`),
    ]);
    const rows = Array.isArray(mine) ? mine : [];
    const everyClub = await _canSeeAllClubs(callerId);
    const list = (Array.isArray(clubs) ? clubs : []).filter(c => everyClub || rows.some(r => r.club_id === c.id));
    list.forEach(c => {
      const own = rows.filter(r => r.club_id === c.id);
      const whole = everyClub || own.some(r => r.branch_id == null);
      c.branches = (Array.isArray(branches) ? branches : []).filter(b => b.club_id === c.id && (whole || own.some(r => r.branch_id === b.id))).map(b => ({ id: b.id, name: b.name }));
      c.my_branch_ids = own.filter(r => r.branch_id).map(r => r.branch_id);
    });
    return { result: 'success', clubs: list };
  },

  async listClubNotices([callerId, clubId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    if (!clubId) return { result: 'error', message: 'Missing club id.' };
    const scope = await _clubNoticeScope(callerId, clubId);
    if (!scope) return { result: 'error', message: 'Only this club\'s teachers, VP, Cord or an Admin can view its notices.' };
    const rows = await supabaseRequest(`club_notices?club_id=eq.${encodeURIComponent(clubId)}&select=*&order=created_at.desc`);
    const list = (Array.isArray(rows) ? rows : []).filter(n => scope === 'all' || n.branch_id == null || scope.has(String(n.branch_id)));
    if (list.length) {
      const ids = [...new Set(list.map(n => n.posted_by).filter(Boolean))];
      if (ids.length) {
        const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`);
        const nameById = {};
        (Array.isArray(profiles) ? profiles : []).forEach(p => { nameById[p.teacher_id] = p.full_name; });
        list.forEach(n => { n.posted_by_name = nameById[n.posted_by] || n.posted_by; });
      }
    }
    return { result: 'success', notices: list };
  },

  async postClubNotice([callerId, payload]) {
    const p = payload || {};
    const scope = await _clubNoticeScope(callerId, p.club_id);
    if (!scope) return { result: 'error', message: 'Only this club\'s teachers, VP, Cord or an Admin can post a notice for this club.' };
    if (scope !== 'all' && !scope.has(String(p.branch_id || ''))) return { result: 'error', message: 'You can post only in the branch you teach. Choose your branch.' };
    const message = String(p.message || '').trim();
    if (!message) return { result: 'error', message: 'Write a message first.' };
    // No branch = for the whole club.
    let branchId = null;
    if (p.branch_id) {
      const branches = await supabaseRequest(`club_branches?id=eq.${encodeURIComponent(p.branch_id)}&select=id,club_id`);
      const branch = Array.isArray(branches) && branches[0];
      if (!branch || String(branch.club_id) !== String(p.club_id)) return { result: 'error', message: 'That branch does not belong to this club.' };
      branchId = branch.id;
    }
    const created = await supabaseRequest('club_notices', 'post', { club_id: p.club_id, branch_id: branchId, posted_by: callerId, message });
    if (created?.error) return { result: 'error', message: created.details || created.error };
    if (created[0]) await _notifyClubNotice(callerId, created[0]);
    return { result: 'success', notice: created[0] };
  },

  // The original poster may always remove their own notice; otherwise the
  // same broadened permission as posting (never trusts a client-sent
  // club_id — re-derives it from the notice row itself).
  async deleteClubNotice([callerId, id]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    if (!id) return { result: 'error', message: 'Missing notice id.' };
    const rows = await supabaseRequest(`club_notices?id=eq.${encodeURIComponent(id)}&select=club_id,branch_id,posted_by`);
    const notice = Array.isArray(rows) && rows[0];
    if (!notice) return { result: 'error', message: 'Notice not found.' };
    const scope = notice.posted_by === callerId ? 'all' : await _clubNoticeScope(callerId, notice.club_id);
    if (!scope || (scope !== 'all' && !scope.has(String(notice.branch_id)))) {
      return { result: 'error', message: 'You cannot delete this notice.' };
    }
    const deleted = await supabaseRequest(`club_notices?id=eq.${encodeURIComponent(id)}`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    return { result: 'success' };
  },

  // Any signed-in user may call this, but it only ever returns data for a
  // club they're actually assigned to (or an Admin/Cord) — checked fresh
  // server-side every time, never trusted from the client.
  async getClubRoster([callerId, clubId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    if (!clubId) return { result: 'error', message: 'Missing club id.' };
    const isAdmin = (await _isCordOrAdmin(callerId)) || (await _isOverseerCaller(callerId));
    if (!isAdmin && !(await _isClubTeacherOf(callerId, clubId))) {
      return { result: 'error', message: 'You are not a teacher for this club.' };
    }
    let memberships = await _sbStudent(`club_memberships?club_id=eq.${encodeURIComponent(clubId)}&select=student_id,assigned_at,branch_id`);
    // If the caller's own assignment(s) for this club are ALL branch-specific
    // (no whole-club row), restrict the roster to just those branches --
    // Admin/Cord and whole-club-assigned teachers still see everyone.
    if (!isAdmin) {
      const myRows = await supabaseRequest(`club_teachers?club_id=eq.${encodeURIComponent(clubId)}&user_id=eq.${encodeURIComponent(callerId)}&select=branch_id`);
      const myList = Array.isArray(myRows) ? myRows : [];
      const isWholeClub = myList.some(r => !r.branch_id);
      if (!isWholeClub) {
        const myBranchIds = new Set(myList.map(r => String(r.branch_id)));
        memberships = (Array.isArray(memberships) ? memberships : []).filter(m => m.branch_id && myBranchIds.has(String(m.branch_id)));
      }
    }
    const rows = Array.isArray(memberships) ? memberships : [];
    if (!rows.length) return { result: 'success', students: [] };
    const infoByStudent = {};
    rows.forEach(r => { infoByStudent[r.student_id] = { assigned_at: r.assigned_at, branch_id: r.branch_id }; });
    const branchIds = [...new Set(rows.map(r => r.branch_id).filter(Boolean))];
    let branchNameById = {};
    if (branchIds.length) {
      const branches = await supabaseRequest(`club_branches?id=in.(${branchIds.join(',')})&select=id,name`);
      (Array.isArray(branches) ? branches : []).forEach(b => { branchNameById[b.id] = b.name; });
    }
    const ids = rows.map(r => r.student_id);
    let students = [];
    for (let i = 0; i < ids.length; i += 150) {
      const part = ids.slice(i, i + 150);
      const chunkRows = await _sbStudent(
        `students_data?student_id=in.(${part.map(encodeURIComponent).join(',')})` +
        `&select=student_id,student_name,roll,class,section,session,group,photo`
      );
      if (Array.isArray(chunkRows)) students = students.concat(chunkRows);
    }
    students.forEach(s => {
      const info = infoByStudent[s.student_id] || {};
      s.assigned_at = info.assigned_at || null;
      s.branch_id = info.branch_id || null;
      s.branch_name = info.branch_id ? (branchNameById[info.branch_id] || null) : null;
    });
    return { result: 'success', students: _sortByRoll(students) };
  },

  // Caller must be the verified class teacher of this exact student's
  // class/section (re-derived server-side via _getClassTeacherAssignments,
  // same posture as getMyClassRoster/getMyClassTodayAttendance — never
  // trusts a client-sent class), or an Admin/Cord.
  // Students are mainly assigned to a specific BRANCH, not just the bare
  // club — when branch_id is given, club_id is always re-derived from the
  // branch's own row server-side (never trusts a client-sent club_id to
  // match), so a branch can never silently record the wrong club.
  async assignStudentToClub([userId, payload]) {
    if (!userId) return { result: 'error', message: 'Not signed in.' };
    const p = payload || {};
    let clubId = p.club_id || null;
    let branchId = p.branch_id || null;
    if (branchId) {
      const branchRows = await supabaseRequest(`club_branches?id=eq.${encodeURIComponent(branchId)}&select=club_id`);
      const branch = Array.isArray(branchRows) && branchRows[0];
      if (!branch) return { result: 'error', message: 'Branch not found.' };
      clubId = branch.club_id;
    }
    if (!p.student_id || !clubId) return { result: 'error', message: 'Missing student or club.' };
    const isAdmin = await _isCordOrAdmin(userId);
    if (!isAdmin) {
      const studentRows = await _sbStudent(`students_data?student_id=eq.${encodeURIComponent(p.student_id)}&select=class,section`);
      const student = Array.isArray(studentRows) && studentRows[0];
      if (!student) return { result: 'error', message: 'Student not found.' };
      const assignments = await _getClassTeacherAssignments();
      const owns = assignments.some(a => a.resolvedUserId === userId
        && (CLASS_TEACHER_NAME_TO_STUDENT_CLASS[a.className] || a.className) === student.class
        && (CLASS_TEACHER_SECTION_ALIASES[a.section] || a.section) === student.section);
      if (!owns) return { result: 'error', message: 'You are not the class teacher for this student.' };
    }
    const upserted = await _sbStudentUpsert('club_memberships?on_conflict=student_id', {
      student_id: p.student_id, club_id: clubId, branch_id: branchId, assigned_by: userId, assigned_at: new Date().toISOString(),
    });
    if (upserted?.error) return { result: 'error', message: upserted.details || upserted.error };
    return { result: 'success' };
  },

  async removeStudentFromClub([userId, payload]) {
    if (!userId) return { result: 'error', message: 'Not signed in.' };
    const p = payload || {};
    if (!p.student_id) return { result: 'error', message: 'Missing student.' };
    const isAdmin = await _isCordOrAdmin(userId);
    if (!isAdmin) {
      const studentRows = await _sbStudent(`students_data?student_id=eq.${encodeURIComponent(p.student_id)}&select=class,section`);
      const student = Array.isArray(studentRows) && studentRows[0];
      if (!student) return { result: 'error', message: 'Student not found.' };
      const assignments = await _getClassTeacherAssignments();
      const owns = assignments.some(a => a.resolvedUserId === userId
        && (CLASS_TEACHER_NAME_TO_STUDENT_CLASS[a.className] || a.className) === student.class
        && (CLASS_TEACHER_SECTION_ALIASES[a.section] || a.section) === student.section);
      if (!owns) return { result: 'error', message: 'You are not the class teacher for this student.' };
    }
    const deleted = await _sbStudentWrite(`club_memberships?student_id=eq.${encodeURIComponent(p.student_id)}`, 'DELETE');
    if (deleted && deleted.error) return { result: 'error', message: deleted.error };
    return { result: 'success' };
  },

  // ── CLASS TEACHER → TODAY'S ATTENDANCE (mark/revert) ─────────────────────
  // "Present" by default means the ESP32/NFC device logged them today
  // (student.attendance_records) — a class teacher can override that per
  // student to any of MY_CLASS_ATTENDANCE_STATUSES, which writes/overwrites
  // a row in manual_attendance_overrides. Reverting just DELETEs that
  // override row rather than trying to restore a remembered "previous"
  // value — the device-derived status underneath was never touched, so
  // deleting the override naturally falls back to it. This mirrors (and
  // shares the roster query with) getMyClassRoster; a student outside every
  // one of the caller's own assigned classes is never a valid target,
  // checked server-side, never trusted from the client.
  async getMyClassTodayAttendance([userId, pick]) {
    if (!userId) return { classes: [] };
    const today = _todayBdIso();
    const mine = await _classesFor(userId, pick);
    if (!mine.length) return { classes: [] };

    // School-wide, unfiltered by class — must paginate (plain _sbStudent
    // silently caps at PostgREST's 3000-row max_rows with no guaranteed
    // order; on a school with ~3900 students, a normal school day's present
    // count can exceed that, silently dropping whichever classes' rows
    // didn't make the cut and showing them as entirely absent).
    const [presentRows, overrideRows] = await Promise.all([
      _sbStudentAllRows(`attendance_records?date=eq.${encodeURIComponent(today)}&select=student_id,pass`),
      _sbStudentAllRows(`manual_attendance_overrides?date=eq.${encodeURIComponent(today)}&select=student_id,status`),
    ]);
    const presentByStudent = {};
    (Array.isArray(presentRows) ? presentRows : []).forEach(p => { presentByStudent[p.student_id] = p; });
    const overrideMap = {};
    (Array.isArray(overrideRows) ? overrideRows : []).forEach(o => { overrideMap[o.student_id] = o.status; });

    const classes = await Promise.all(mine.map(async ({ classKey, className, section, extraCriteria }) => {
      const studentClass = CLASS_TEACHER_NAME_TO_STUDENT_CLASS[className] || className;
      const studentSection = CLASS_TEACHER_SECTION_ALIASES[section] || section;
      const students = await _sbStudent(
        `students_data?class=eq.${encodeURIComponent(studentClass)}&section=eq.${encodeURIComponent(studentSection)}${_extraCriteriaQS(extraCriteria)}` +
        `&select=student_id,student_name,roll,phone_number,father_phone,mother_phone,photo&order=roll.asc`
      );
      const roster = _sortByRoll(Array.isArray(students) ? students : []).map(s => {
        const override = overrideMap[s.student_id];
        const status = override || (presentByStudent[s.student_id] ? 'present' : 'absent');
        // Mid-day "left campus" tap — student.attendance_records.pass is
        // populated by the att_fill_pass trigger as
        // {count, status, history:[{out,in,status}]}; status === 'out' means
        // they tapped out and haven't tapped back in yet today. Same field
        // get_today_attendance_overview reads for the VP/Cord "currently out"
        // list — a Class Teacher wants the same signal for their own roster.
        const pass = presentByStudent[s.student_id] && presentByStudent[s.student_id].pass;
        const isOut = !!(pass && pass.status === 'out');
        const history = pass && Array.isArray(pass.history) ? pass.history : [];
        const outSince = isOut && history.length ? history[history.length - 1].out : null;
        return { ...s, status, is_override: !!override, is_out: isOut, out_since: outSince };
      });
      return { classKey, className, section, students: roster };
    }));
    return { classes, date: today };
  },

  async setMyClassStudentAttendance([userId, studentId, status]) {
    if (!userId || !studentId) return { success: false, message: 'Missing student.' };
    if (!MY_CLASS_ATTENDANCE_STATUSES.has(status)) return { success: false, message: 'Invalid status.' };
    if (!(await _isCallerStudentAuthorized(userId, studentId))) return { success: false, message: 'Not your student.' };
    const today = _todayBdIso();
    const r = await _sbStudentUpsert('manual_attendance_overrides?on_conflict=student_id,date', {
      student_id: studentId, date: today, status, marked_by: userId,
    });
    if (r && r.error) return { success: false, message: r.error };
    return { success: true, status };
  },

  // Batch counterpart to setMyClassStudentAttendance/revertMyClassStudentAttendance
  // — the "Save Changes" button in My Students commits every pending edit in
  // one request instead of one round trip per toggle. Each entry is checked
  // against the SAME per-student authorization as the single-student version
  // (never trusts a class/roster the client claims); an unauthorized entry is
  // skipped rather than failing the whole batch, so one bad id can't block
  // every other legitimate edit in the same save.
  async setMyClassBulkAttendance([userId, entries]) {
    if (!userId) return { success: false, message: 'Not logged in.' };
    if (!Array.isArray(entries) || !entries.length) return { success: false, message: 'Nothing to save.' };
    const today = _todayBdIso();
    const results = await Promise.all(entries.map(async (e) => {
      const studentId = e && e.studentId;
      const status = e && e.status;
      if (!studentId) return { studentId, ok: false };
      if (!(await _isCallerStudentAuthorized(userId, studentId))) return { studentId, ok: false };
      if (status === '__revert__') {
        const r = await _sbStudentWrite(`manual_attendance_overrides?student_id=eq.${encodeURIComponent(studentId)}&date=eq.${encodeURIComponent(today)}`, 'DELETE');
        if (r && r.error) return { studentId, ok: false };
        const presentRows = await _sbStudent(`attendance_records?date=eq.${encodeURIComponent(today)}&student_id=eq.${encodeURIComponent(studentId)}&select=student_id`);
        return { studentId, ok: true, status: (Array.isArray(presentRows) && presentRows.length) ? 'present' : 'absent' };
      }
      if (!MY_CLASS_ATTENDANCE_STATUSES.has(status)) return { studentId, ok: false };
      const r = await _sbStudentUpsert('manual_attendance_overrides?on_conflict=student_id,date', {
        student_id: studentId, date: today, status, marked_by: userId,
      });
      if (r && r.error) return { studentId, ok: false };
      return { studentId, ok: true, status };
    }));
    return { success: true, results };
  },

  async revertMyClassStudentAttendance([userId, studentId]) {
    if (!userId || !studentId) return { success: false, message: 'Missing student.' };
    if (!(await _isCallerStudentAuthorized(userId, studentId))) return { success: false, message: 'Not your student.' };
    const today = _todayBdIso();
    const r = await _sbStudentWrite(`manual_attendance_overrides?student_id=eq.${encodeURIComponent(studentId)}&date=eq.${encodeURIComponent(today)}`, 'DELETE');
    if (r && r.error) return { success: false, message: r.error };
    const presentRows = await _sbStudent(`attendance_records?date=eq.${encodeURIComponent(today)}&student_id=eq.${encodeURIComponent(studentId)}&select=student_id`);
    return { success: true, status: (Array.isArray(presentRows) && presentRows.length) ? 'present' : 'absent' };
  },

  // "Mark All Present" quick action (the top checkbox) — forces every
  // student in every one of the caller's own classes to an explicit
  // 'present' override, one write per student. Scoped the same way as
  // everything else here: only the caller's OWN resolved classes, never a
  // class/roster supplied by the client.
  async setMyClassAllPresent([userId]) {
    if (!userId) return { success: false, message: 'Not logged in.' };
    const assignments = await _getClassTeacherAssignments();
    const mine = assignments.filter(a => a.resolvedUserId === userId);
    if (!mine.length) return { success: false, message: 'You are not currently assigned as a class teacher.' };
    const today = _todayBdIso();

    const rosters = await Promise.all(mine.map(async ({ className, section, extraCriteria }) => {
      const studentClass = CLASS_TEACHER_NAME_TO_STUDENT_CLASS[className] || className;
      const studentSection = CLASS_TEACHER_SECTION_ALIASES[section] || section;
      const students = await _sbStudent(
        `students_data?class=eq.${encodeURIComponent(studentClass)}&section=eq.${encodeURIComponent(studentSection)}${_extraCriteriaQS(extraCriteria)}&select=student_id`
      );
      return Array.isArray(students) ? students.map(s => s.student_id) : [];
    }));
    const studentIds = Array.from(new Set(rosters.flat()));
    if (!studentIds.length) return { success: true, count: 0 };

    // One batched upsert instead of one request per student — a single
    // POST with on_conflict handles the whole roster's insert-or-update in
    // one round trip.
    const rows = studentIds.map(sid => ({ student_id: sid, date: today, status: 'present', marked_by: userId }));
    const r = await _sbStudentUpsert('manual_attendance_overrides?on_conflict=student_id,date', rows);
    if (r && r.error) return { success: false, message: r.error };
    return { success: true, count: studentIds.length };
  },

  // ── CLASS TEACHER → ATTENDANCE REPORT ─────────────────────────────────────
  // Same authorization shape as getMyClassRoster: class/section is never
  // accepted from the client, only re-derived from the CALLER's own
  // class-teacher assignments. For each of the caller's classes, pulls the
  // roster plus every attendance_records/manual_attendance_overrides row in
  // [fromDate, toDate] and folds it into one present/absent count per
  // student — the report itself (day-by-day breakdown, CSV, printing) is
  // built client-side from this summary, nothing is persisted here.
  async getMyClassAttendanceReport([userId, fromDate, toDate, pick]) {
    if (!userId) return { classes: [] };
    if (!fromDate || !toDate) return { classes: [], error: 'fromDate and toDate required.' };
    const mine = await _classesFor(userId, pick);
    if (!mine.length) return { classes: [] };

    const feeRows = await supabaseRequest('system_settings?key=eq.attendance_absent_fee&select=value').catch(() => null);
    const absentFeeAmount = (Array.isArray(feeRows) && feeRows[0] && feeRows[0].value && Number(feeRows[0].value.amount)) || 0;

    const classes = await Promise.all(mine.map(async ({ classKey, className, section, extraCriteria }) => {
      const studentClass = CLASS_TEACHER_NAME_TO_STUDENT_CLASS[className] || className;
      const studentSection = CLASS_TEACHER_SECTION_ALIASES[section] || section;
      const [students, presentRows, overrideRows] = await Promise.all([
        _sbStudent(
          `students_data?class=eq.${encodeURIComponent(studentClass)}&section=eq.${encodeURIComponent(studentSection)}${_extraCriteriaQS(extraCriteria)}` +
          `&select=student_id,student_name,roll&order=roll.asc`
        ),
        // Same school-wide unbounded-query risk as getMyClassTodayAttendance
        // above, worse here since it spans a whole date range — must paginate.
        _sbStudentAllRows(`attendance_records?date=gte.${encodeURIComponent(fromDate)}&date=lte.${encodeURIComponent(toDate)}&select=student_id,date,entry_time,exit_time,pass`),
        _sbStudentAllRows(`manual_attendance_overrides?date=gte.${encodeURIComponent(fromDate)}&date=lte.${encodeURIComponent(toDate)}&select=student_id,date,status`),
      ]);
      const roster = Array.isArray(students) ? students : [];
      const rosterIds = new Set(roster.map(s => s.student_id));

      // "Was this a school day at all" is judged school-wide (any student's
      // device punch or manual override that date), not just this one
      // class's roster — a class where every single student happened to be
      // absent on a real school day must still count that day, not silently
      // drop it because nobody in the roster has a row for it.
      const allPresentRows = Array.isArray(presentRows) ? presentRows : [];
      const allOverrideRows = Array.isArray(overrideRows) ? overrideRows : [];
      const allDates = Array.from(new Set([
        ...allPresentRows.map(p => p.date),
        ...allOverrideRows.map(o => o.date),
      ])).sort();

      // date -> Set(student_id) present via device; overrides win per (student,date)
      const presentByDate = {};
      allPresentRows.forEach(p => {
        if (!rosterIds.has(p.student_id)) return;
        (presentByDate[p.date] = presentByDate[p.date] || new Set()).add(p.student_id);
      });
      const overrideByStudentDate = {};
      allOverrideRows.forEach(o => {
        if (!rosterIds.has(o.student_id)) return;
        overrideByStudentDate[`${o.student_id}||${o.date}`] = o.status;
      });

      // Mid-day "left campus / came back" taps — student.attendance_records.
      // pass is populated by the att_fill_pass trigger as
      // {count, status, history:[{out,in,status}]}. Flattened to one entry
      // per (student, date, pass) rather than nested under each day, since
      // most days have none at all and a Class Teacher mainly wants "did
      // this happen, and when" — not a full day-by-day grid.
      const passEventsByStudent = {};
      allPresentRows.forEach(p => {
        if (!rosterIds.has(p.student_id)) return;
        const history = p.pass && Array.isArray(p.pass.history) ? p.pass.history : [];
        if (!history.length) return;
        (passEventsByStudent[p.student_id] = passEventsByStudent[p.student_id] || [])
          .push(...history.map(h => ({ date: p.date, out: h.out || null, in: h.in || null, status: h.status || null })));
      });

      const students_summary = roster.map(s => {
        // "absent" here means fee-liable absence — a class teacher marking
        // specific days 'leave' (via My Students → Leave Apply) pulls those
        // days out of the fee entirely without touching the attendance %,
        // which still treats a leave day as not-present. late/missing/
        // late_absent are still fee-liable, same as a plain absence.
        let present = 0, absent = 0, leave = 0;
        allDates.forEach(dt => {
          const ov = overrideByStudentDate[`${s.student_id}||${dt}`];
          const status = ov || (presentByDate[dt] && presentByDate[dt].has(s.student_id) ? 'present' : 'absent');
          if (status === 'present') present++;
          else if (status === 'leave') leave++;
          else absent++;
        });
        const total = allDates.length;
        return {
          student_id: s.student_id, student_name: s.student_name, roll: s.roll,
          present, absent, leave, total,
          percentage: total ? Math.round((present / total) * 1000) / 10 : 0,
          absent_fee: Math.round(absent * absentFeeAmount * 100) / 100,
          pass_events: passEventsByStudent[s.student_id] || [],
        };
      });

      return { classKey, className, section, dates: allDates, students: students_summary };
    }));
    return { classes, absentFeeAmount };
  },

  // ── CLASS TEACHER SYNC (bulk admin tool, "Staff Access & Roles" panel) ──
  // Surfaces _getClassTeacherAssignments' own sheet+DB merge for manual
  // review instead of silent internal resolution: every class/section the
  // sheet lists, translated into the student DB's own class/section spelling
  // (so it matches Class-Wide Access and can be written straight back), with
  // whichever teacher got resolved — sheet ID match, sheet shortname match,
  // or an existing DB row filling a gap the sheet couldn't resolve.
  // Fetches the staff short names from the routine sheet into the database.
  async pullStaffSheet([callerId]) {
    if (!setupGranted() && !(await _isCordOrAdmin(callerId))) return { success: false, message: 'Not authorized.' };
    const cfg = await _getRoutineSectionConfig('school');
    try {
      const count = await _pullStaffSheet(cfg.routineSheetId, String(callerId));
      _ctaCache = null;
      return { success: true, count };
    } catch (e) { return { success: false, message: e.message }; }
  },

  async previewClassTeacherSync() {
    // Read from Google now, so the screen shows the sheet as it is today.
    const rows = await _mergeClassTeachers(await _readClassSheet());
    return {
      rows: rows.map(r => ({
        class: CLASS_TEACHER_NAME_TO_STUDENT_CLASS[r.className] || r.className,
        section: CLASS_TEACHER_SECTION_ALIASES[r.section] || r.section,
        user_id: r.resolvedUserId,
        source: r.resolvedVia, // 'id' | 'shortname' | 'db' | null (sheet listed it but nobody could be resolved)
      })),
    };
  },

  // Admin-only: replaces student.class_teacher_assignments wholesale with
  // the reviewed list (a row with no teacher picked is simply omitted, not
  // written as a blank assignment). The sheet has no concept of narrowing a
  // combo further than class+section, so this bulk replace never invents
  // extra_criteria of its own — but it MUST NOT blank out extra_criteria a
  // Cord/Admin already set manually via the per-teacher combo builder
  // elsewhere in the same panel (e.g. a session/group-scoped assignment) for
  // a class+section+teacher triple this sync leaves otherwise unchanged.
  async applyClassTeacherSync([callerId, rows]) {
    if (!setupGranted() && !(await _isCordOrAdmin(callerId))) return { success: false, message: 'Not authorized.' };
    const clean = (Array.isArray(rows) ? rows : [])
      .map(r => ({ class: String(r.class || '').trim(), section: String(r.section || '').trim(), user_id: String(r.user_id || '').trim() }))
      .filter(r => r.class && r.section && r.user_id);
    const existing = await _sbStudent('class_teacher_assignments?select=class,section,user_id,extra_criteria');
    const existingCriteria = new Map();
    (Array.isArray(existing) ? existing : []).forEach(r => existingCriteria.set(`${r.class}||${r.section}||${r.user_id}`, r.extra_criteria || {}));
    const cleanWithCriteria = clean.map(r => ({ ...r, extra_criteria: existingCriteria.get(`${r.class}||${r.section}||${r.user_id}`) || {} }));
    _ctaCache = null;
    const del = await _sbStudentWrite('class_teacher_assignments?id=gt.0', 'DELETE');
    if (del && del.error) return { success: false, message: del.error };
    if (cleanWithCriteria.length) {
      const ins = await _sbStudentWrite('class_teacher_assignments', 'POST', cleanWithCriteria);
      if (ins && ins.error) return { success: false, message: ins.error };
    }
    // The list has been reviewed: from here on the database alone decides.
    await _saveCopy('class_teacher_sheet', { rows: [], reviewed_at: new Date().toISOString(), by: String(callerId) });
    _ctaCache = null;
    return { success: true, count: cleanWithCriteria.length };
  },

  // Bare tab list for the "My Class" button row — tab NAMES aren't sensitive
  // (only submission data is, gated per-tab below), so no per-user filtering
  // needed here.
  async getEnabledPortalTabs() {
    const rows = await _sbStudent(`portal_tabs?is_enabled=eq.true&select=tab_name,icon_class&order=sort_order.asc`);
    return { tabs: Array.isArray(rows) ? rows : [] };
  },

  // Whole-class, at-a-glance table for one custom tab: one row per student in
  // the caller's own resolved class(es), one column per tab field. Same
  // authorization model as getMyClassRoster/getStudentDetail — the roster is
  // re-derived server-side from the caller's own resolved classes, never
  // from client input, and submissions are queried scoped to just those
  // student_ids.
  async getMyClassTabTable([userId, tabName, pick]) {
    if (!userId || !tabName) return { error: 'Not authorized.' };
    const mine = (await _classesFor(userId, pick))
      .map(a => ({
        classKey: a.classKey,
        studentClass: CLASS_TEACHER_NAME_TO_STUDENT_CLASS[a.className] || a.className,
        studentSection: CLASS_TEACHER_SECTION_ALIASES[a.section] || a.section,
        extraCriteria: a.extraCriteria || {},
      }));
    if (!mine.length) return { error: 'Not authorized.' };

    const rosterLists = await Promise.all(mine.map(async (m) => {
      const students = await _sbStudent(
        `students_data?class=eq.${encodeURIComponent(m.studentClass)}&section=eq.${encodeURIComponent(m.studentSection)}${_extraCriteriaQS(m.extraCriteria)}&select=student_id,student_name,roll,class,section,group,gender&order=roll.asc`
      );
      return _sortByRoll(Array.isArray(students) ? students : []).map(s => ({ ...s, classKey: m.classKey }));
    }));
    const roster = rosterLists.flat();
    if (!roster.length) return { headers: [], rows: [], sort_meta: [], filled: [] };

    const studentIds = roster.map(s => s.student_id);
    const [tabRows, subRows] = await Promise.all([
      _sbStudent(`portal_tabs?tab_name=eq.${encodeURIComponent(tabName)}&select=fields_json`),
      _sbStudent(`portal_submissions?tab_name=eq.${encodeURIComponent(tabName)}&student_id=in.(${studentIds.map(encodeURIComponent).join(',')})&select=student_id,data`),
    ]);
    const cfg = Array.isArray(tabRows) && tabRows[0];
    let fields = [];
    try { fields = JSON.parse(cfg?.fields_json || '[]'); } catch {}
    // Track each field's nearest preceding group_label (e.g. "Father's
    // Information") so same-named fields in different branches of a form
    // (three separate "Occupation Type" fields, one per parent/guardian) can
    // be disambiguated in the table header instead of all showing identically.
    let currentGroup = '';
    const dataFields = [];
    fields.forEach(f => {
      if (f.type === 'group_label') { currentGroup = f.label || ''; return; }
      if (f.data_key) dataFields.push({ ...f, _group: currentGroup });
    });
    const bareLabel = f => f.name || f.label || f.data_key;

    const subByStudent = {};
    (Array.isArray(subRows) ? subRows : []).forEach(s => { subByStudent[s.student_id] = s.data || {}; });
    const submittedIds = new Set((Array.isArray(subRows) ? subRows : []).map(s => String(s.student_id)));

    // Prune to only fields that at least one student actually filled in —
    // forms like this routinely define 40+ conditional sub-fields (Father's
    // Info / Mother's Info / Local Guardian branches), and showing every one
    // as a column defeats "at a glance" with a wall of empty, duplicate-
    // labelled cells (e.g. three separate "Occupation Type" columns).
    const usedFields = dataFields.filter(f => roster.some(s => {
      const v = (subByStudent[s.student_id] || {})[f.data_key];
      return v !== undefined && v !== null && v !== '';
    }));
    const labelCounts = {};
    usedFields.forEach(f => { const l = bareLabel(f); labelCounts[l] = (labelCounts[l] || 0) + 1; });
    const labelFor = f => (labelCounts[bareLabel(f)] > 1 && f._group) ? `${f._group}: ${bareLabel(f)}` : bareLabel(f);

    const multiClass = mine.length > 1;
    const headers = ['Roll', 'Name', ...(multiClass ? ['Class'] : []), ...usedFields.map(labelFor)];
    const rows = roster.map(s => {
      const data = subByStudent[s.student_id] || {};
      return [s.roll || '', s.student_name || '', ...(multiClass ? [s.classKey] : []), ...usedFields.map(f => data[f.data_key] ?? '')];
    });
    // Index-aligned with `rows` (not keyed by student_id — it isn't a visible
    // column here) so the teacher's "Sort by" control can re-order both
    // together without another round-trip; Roll/Name are already visible
    // columns, class/section/gender are not.
    const sortMeta = roster.map(s => ({ roll: s.roll, student_name: s.student_name, class: s.class, section: s.section, group: s.group, gender: s.gender }));
    // Index-aligned with `rows`, same reasoning as sort_meta above — lets the
    // teacher filter to Filled/Not Filled client-side with no extra round-trip.
    const filled = roster.map(s => submittedIds.has(String(s.student_id)));
    return { headers, rows, tab_name: tabName, sort_meta: sortMeta, filled };
  },

  // Full read-only detail panel for one student — canteen, attendance, custom
  // tab submissions, and base profile. Authorization is NOT "the roster only
  // links to your own students" (that's just UI convenience) — this handler
  // independently re-derives the caller's resolved classes and checks the
  // requested student actually belongs to one of them before returning
  // anything, so a tampered studentId can never leak another class's data.
  // Custom-tab visibility here deliberately bypasses each tab's own global
  // data_access_json allowlist: being this student's verified class teacher
  // is itself sufficient authorization, per an explicit product decision —
  // it is not, and should not become, a way to read another tab's global
  // allowlist or grant access beyond this one student.
  async getStudentDetail([callerUserId, studentId]) {
    if (!callerUserId || !studentId) return { error: 'Not authorized.' };

    const assignments = await _getClassTeacherAssignments();
    const mine = assignments
      .filter(a => a.resolvedUserId === callerUserId)
      .map(a => ({
        studentClass: CLASS_TEACHER_NAME_TO_STUDENT_CLASS[a.className] || a.className,
        studentSection: CLASS_TEACHER_SECTION_ALIASES[a.section] || a.section,
        extraCriteria: a.extraCriteria || {},
      }));
    if (!mine.length) return { error: 'Not authorized for this student.' };

    const studentRows = await _sbStudent(`students_data?student_id=eq.${encodeURIComponent(studentId)}&select=*`);
    const student = Array.isArray(studentRows) && studentRows[0];
    if (!student) return { error: 'Student not found.' };

    // A scoped combo (e.g. {"session":"2026"}) means this teacher is only
    // authorized for students matching that value too -- not every student
    // in the raw class+section, which can span multiple overlapping cohorts.
    const isMine = mine.some(m => m.studentClass === student.class && m.studentSection === student.section &&
      Object.entries(m.extraCriteria).every(([k, v]) => String(student[k] ?? '') === String(v)));
    if (!isMine) return { error: 'Not authorized for this student.' };

    const { pin, nfc_uid, ...profile } = student;

    const [attendance, orders, recharges, tabs, submissions, history] = await Promise.all([
      _sbStudent(`attendance_records?student_id=eq.${encodeURIComponent(studentId)}&select=date,entry_time,exit_time&order=date.desc&limit=30`),
      _sbStudent(`canteen_orders?student_id=eq.${encodeURIComponent(studentId)}&select=orders,price,is_delivered,invoice_number,created_at&order=created_at.desc&limit=20`),
      _sbStudent(`recharge_history?student_id=eq.${encodeURIComponent(studentId)}&select=amount,gateway,confirmation,created_at&order=created_at.desc&limit=10`),
      _sbStudent(`portal_tabs?is_enabled=eq.true&select=tab_name,fields_json,icon_class&order=sort_order.asc`),
      _sbStudent(`portal_submissions?student_id=eq.${encodeURIComponent(studentId)}&select=tab_name,data,updated_at`),
      _sbStudent(`class_records?student_id=eq.${encodeURIComponent(studentId)}&order=session.desc`),
    ]);

    const submissionByTab = {};
    (Array.isArray(submissions) ? submissions : []).forEach(s => { submissionByTab[s.tab_name] = s; });
    const customTabs = (Array.isArray(tabs) ? tabs : [])
      .filter(t => submissionByTab[t.tab_name])
      .map(t => {
        let fields = [];
        try { fields = JSON.parse(t.fields_json || '[]'); } catch {}
        const sub = submissionByTab[t.tab_name];
        return { tab_name: t.tab_name, icon_class: t.icon_class, updated_at: sub.updated_at, fields, data: sub.data || {} };
      });

    return {
      profile,
      attendance: Array.isArray(attendance) ? attendance : [],
      canteen: {
        orders: Array.isArray(orders) ? orders : [],
        recharges: Array.isArray(recharges) ? recharges : [],
      },
      customTabs,
      classRecords: Array.isArray(history) ? history : [],
      resultsAvailable: Array.isArray(history) && history.length > 0,
    };
  },

  // ── INVENTORY (chain-of-custody: receive at ccpc-inventory's central store,
  // then any room/building/person/committee that received something can hand
  // it onward themselves) — cross-schema against the `inventory` schema on
  // the same Supabase project, same pattern as the student-tab-data handlers
  // above (bare id strings, no cross-schema FK, re-verified server-side on
  // every call). "Person" consumer rows are expected to carry the holder's
  // real ccpc-teachers user_id in `reference_id` — see ccpc-inventory's
  // Settings > Consumer Info field hint. _invReq/_invResolveReceiver are
  // free-standing helpers above (not handlers properties), so they can't be
  // reached directly via {fn:"_invReq",...} from the client. ─────────────────

  // Everything this user holds AS THEMSELVES (their own "person" consumer
  // record) plus their full personal receipt history.
  async getMyHolderStock([userId]) {
    if (!userId) return { holdings: [] };
    const consumerRows = await _invReq(
      `consumers?reference_id=eq.${encodeURIComponent(userId)}&type=in.(teacher,staff)&select=id`
    );
    if (!Array.isArray(consumerRows) || !consumerRows.length) return { holdings: [] };
    const consumerId = consumerRows[0].id;
    const holdings = await _invReq(
      `holder_stock?consumer_id=eq.${encodeURIComponent(consumerId)}&quantity=gt.0&select=*,products(name,code,unit_id)`
    );
    return { holdings: Array.isArray(holdings) ? holdings : [], consumerId };
  },

  async getMyDistributionHistory([userId]) {
    if (!userId) return { rows: [] };
    const rows = await _invReq(
      `distributions?receiver_user_id=eq.${encodeURIComponent(userId)}&select=*,distribution_items(quantity,total_price,products(name,code)),consumers!distributions_consumer_id_fkey(name,type)&order=created_at.desc`
    );
    return { rows: Array.isArray(rows) ? rows : [] };
  },

  // Rooms/buildings/committees this user has been made a distributor for —
  // each with its own current holder_stock (resolved via the matching
  // consumer row for that holder).
  async getAssignedHolders([userId]) {
    if (!userId) return { holders: [] };
    const assignments = await _invReq(`distributor_assignments?assignee_user_id=eq.${encodeURIComponent(userId)}&select=*`);
    if (!Array.isArray(assignments) || !assignments.length) return { holders: [] };

    const holders = await Promise.all(assignments.map(async (a) => {
      const consumerRows = await _invReq(
        `consumers?type=eq.${encodeURIComponent(a.holder_type)}&reference_id=eq.${encodeURIComponent(String(a.holder_id))}&select=id,name`
      );
      const consumer = Array.isArray(consumerRows) && consumerRows[0];
      if (!consumer) return { ...a, consumer_id: null, name: null, holdings: [] };
      const holdings = await _invReq(`holder_stock?consumer_id=eq.${encodeURIComponent(consumer.id)}&quantity=gt.0&select=*,products(name,code)`);
      return { ...a, consumer_id: consumer.id, name: consumer.name, holdings: Array.isArray(holdings) ? holdings : [] };
    }));
    return { holders };
  },

  // Recipient picker data for the embedded Distribute form — same shape the
  // standalone ccpc-inventory app's own Distribute page reads directly from
  // Supabase; here it's proxied through _invReq since this app has no direct
  // DB access into the inventory schema.
  async getConsumerOptions() {
    const [consumers, committees, assignments] = await Promise.all([
      _invReq(`consumers?select=id,name,type,reference_id&order=name.asc`),
      _invReq(`committees?select=id,name,chairman_user_id&order=name.asc`),
      _invReq(`distributor_assignments?select=assignee_user_id,holder_type,holder_id`),
    ]);
    return {
      consumers: Array.isArray(consumers) ? consumers : [],
      committees: Array.isArray(committees) ? committees : [],
      assignments: Array.isArray(assignments) ? assignments : [],
    };
  },

  // Second-hop transfer: userId distributes from something they hold — either
  // their own received stock, or stock held by a room/building/committee
  // they're an assigned distributor for. Validates the live balance
  // server-side (never trusts a client-sent quantity) before moving anything.
  async createDistribution([userId, fromHolderType, fromHolderId, productId, toConsumerId, quantity, remarks]) {
    if (!userId) return { result: 'error', message: 'Not authorized.' };
    const qty = Number(quantity);
    if (!productId || !toConsumerId || !qty || qty <= 0) {
      return { result: 'error', message: 'Product, recipient, and a positive quantity are required.' };
    }

    let fromConsumerId;
    if (!fromHolderType || fromHolderType === 'self') {
      const own = await _invReq(`consumers?reference_id=eq.${encodeURIComponent(userId)}&type=in.(teacher,staff)&select=id`);
      if (!Array.isArray(own) || !own.length) return { result: 'error', message: 'No inventory record found for you.' };
      fromConsumerId = own[0].id;
    } else {
      const assigned = await _invReq(
        `distributor_assignments?assignee_user_id=eq.${encodeURIComponent(userId)}&holder_type=eq.${encodeURIComponent(fromHolderType)}&holder_id=eq.${encodeURIComponent(fromHolderId)}&select=id&limit=1`
      );
      if (!Array.isArray(assigned) || !assigned.length) return { result: 'error', message: 'You are not an assigned distributor for that holder.' };
      const consumerRows = await _invReq(`consumers?type=eq.${encodeURIComponent(fromHolderType)}&reference_id=eq.${encodeURIComponent(String(fromHolderId))}&select=id`);
      if (!Array.isArray(consumerRows) || !consumerRows.length) return { result: 'error', message: 'That holder has no inventory record yet.' };
      fromConsumerId = consumerRows[0].id;
    }

    const stockRows = await _invReq(`holder_stock?consumer_id=eq.${encodeURIComponent(fromConsumerId)}&product_id=eq.${encodeURIComponent(productId)}&select=*`);
    const stock = Array.isArray(stockRows) && stockRows[0];
    const available = Number(stock?.quantity || 0);
    if (available < qty) return { result: 'error', message: `Only ${available} on hand — cannot distribute ${qty}.` };

    const toConsumerRows = await _invReq(`consumers?id=eq.${encodeURIComponent(toConsumerId)}&select=*`);
    const toConsumer = Array.isArray(toConsumerRows) && toConsumerRows[0];
    if (!toConsumer) return { result: 'error', message: 'Recipient not found.' };
    const receiverUserId = await _invResolveReceiver(toConsumer);
    const productRows = await _invReq(`products?id=eq.${encodeURIComponent(productId)}&select=name`);
    const productName = (Array.isArray(productRows) && productRows[0]?.name) || 'item';

    const distribution = await _invReq('distributions', 'POST', {
      distribute_no: `DIST-${Date.now()}`,
      consumer_id: toConsumerId,
      from_consumer_id: fromConsumerId,
      receiver_user_id: receiverUserId,
      remarks: remarks || (toConsumer.type === 'committee' ? `Committee: ${toConsumer.name}` : null),
    });
    if (distribution?.error) return { result: 'error', message: distribution.error };
    const distributionId = distribution[0].id;

    await _invReq('distribution_items', 'POST', { distribution_id: distributionId, product_id: productId, quantity: qty });
    await _invReq(`holder_stock?id=eq.${encodeURIComponent(stock.id)}`, 'PATCH', { quantity: available - qty, updated_at: new Date().toISOString() });

    const toExisting = await _invReq(`holder_stock?consumer_id=eq.${encodeURIComponent(toConsumerId)}&product_id=eq.${encodeURIComponent(productId)}&select=*`);
    if (Array.isArray(toExisting) && toExisting.length) {
      await _invReq(`holder_stock?id=eq.${encodeURIComponent(toExisting[0].id)}`, 'PATCH', { quantity: Number(toExisting[0].quantity) + qty, updated_at: new Date().toISOString() });
    } else {
      await _invReq('holder_stock', 'POST', { consumer_id: toConsumerId, product_id: productId, quantity: qty });
    }

    // Both sides get notified here (unlike ccpc-inventory's anonymous admin
    // tool, the granter is a real identified user in this flow).
    await _invReq('inventory_notifications', 'POST', {
      user_id: userId,
      message: `You distributed ${qty} × ${productName} to ${toConsumer.name}.`,
      distribution_id: distributionId,
    });
    if (receiverUserId && receiverUserId !== userId) {
      await _invReq('inventory_notifications', 'POST', {
        user_id: receiverUserId,
        message: `You received ${qty} × ${productName}${toConsumer.type === 'committee' ? ` on behalf of ${toConsumer.name}` : ''}.`,
        distribution_id: distributionId,
      });
    }

    return { result: 'success', distribution_id: distributionId };
  },

  async getMyInventoryNotifications([userId]) {
    if (!userId) return { rows: [] };
    const rows = await _invReq(`inventory_notifications?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=30`);
    return { rows: Array.isArray(rows) ? rows : [] };
  },

  async markInventoryNotificationRead([id]) {
    if (!id) return { result: 'error' };
    const r = await _invReq(`inventory_notifications?id=eq.${encodeURIComponent(id)}`, 'PATCH', { is_read: true });
    return { result: r?.error ? 'error' : 'success' };
  },

  // ── LESSON PLAN ──────────────────────────────────────────────────────────
  // Teacher-authored lesson plans (Bloom's Taxonomy + 5E Model format). Any
  // teacher can mark their own plan "shared" so others can browse and reuse
  // it — but editing someone ELSE's shared plan always forks into a new row
  // under the editor's own name (see saveLessonPlan) rather than overwriting
  // the original author's plan. Enforced here server-side, not trusted to
  // the client, matching this file's usual authorization pattern.

  async getLessonPlans([callerId, scope, filters]) {
    if (!callerId) return { error: 'Not signed in.' };
    const f = filters || {};
    // 'all' is Admin/Cord-only — every plan regardless of author/shared
    // status, so Admin can search, review, and manage the whole school's
    // lesson plans (duplicate cleanup, ownership reassignment, etc.), not
    // just their own + whatever's been explicitly shared.
    const wantsAll = scope === 'all';
    if (wantsAll && !(await _canSeeEveryPlan(callerId))) return { error: 'Admin access required.' };
    let path = 'lesson_plans?select=id,class_name,subject,version,chapter,lesson_number,lesson_refs,topic,is_shared,created_by,forked_from_id,updated_at,youtube_url,lesson_code,class_date,period';
    if (wantsAll) {
      // no visibility filter — every row
    } else {
      path += scope === 'shared'
        ? `&is_shared=eq.true&created_by=neq.${encodeURIComponent(callerId)}`
        : `&created_by=eq.${encodeURIComponent(callerId)}`;
    }
    if (f.class_name) path += `&class_name=eq.${encodeURIComponent(f.class_name)}`;
    if (f.version) path += `&version=eq.${encodeURIComponent(f.version)}`;
    if (f.subject) path += `&subject=eq.${encodeURIComponent(f.subject)}`;
    if (f.chapter) path += `&chapter=eq.${encodeURIComponent(f.chapter)}`;
    if (f.owner) path += `&created_by=eq.${encodeURIComponent(f.owner)}`;
    if (f.search) {
      const term = String(f.search).trim();
      if (term) path += `&or=(topic.ilike.*${encodeURIComponent(term)}*,chapter.ilike.*${encodeURIComponent(term)}*,lesson_code.ilike.*${encodeURIComponent(term)}*)`;
    }
    const countPath = path.replace('select=id,class_name,subject,version,chapter,lesson_number,lesson_refs,topic,is_shared,created_by,forked_from_id,updated_at,youtube_url,lesson_code,class_date,period', 'select=id');
    path += '&order=updated_at.desc&limit=500';
    const [rows, totalCount] = await Promise.all([supabaseRequest(path), _countRows(countPath)]);
    if (rows?.error) return { error: rows.details || rows.error };
    const list = Array.isArray(rows) ? rows : [];

    await _addPlanOwnerNames(list);
    return { result: 'success', plans: list, total: totalCount != null ? totalCount : list.length };
  },

  // Owner dropdown for the search-by-owner filter and the Admin ownership
  // reassignment picker — distinct authors among lesson plans this caller
  // can see (their own + shared) for regular teachers, or literally every
  // author school-wide for Admin/Cord.
  async getLessonPlanOwners([callerId, scope]) {
    if (!callerId) return { error: 'Not signed in.' };
    const isAdmin = await _canSeeEveryPlan(callerId);
    const visibility = (scope === 'all' && isAdmin)
      ? ''
      : `&or=(created_by.eq.${encodeURIComponent(callerId)},is_shared.eq.true)`;
    const rows = await supabaseRequest(`lesson_plans?select=created_by${visibility}`);
    if (rows?.error) return { error: rows.details || rows.error };
    const ids = [...new Set((Array.isArray(rows) ? rows : []).map(r => r.created_by).filter(Boolean))];
    if (!ids.length) return { result: 'success', owners: [] };
    const profiles = await supabaseRequest(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`);
    const nameById = {};
    if (Array.isArray(profiles)) profiles.forEach(p => { nameById[p.teacher_id] = p.full_name; });
    const owners = ids.map(id => ({ id, name: nameById[id] || id })).sort((a, b) => a.name.localeCompare(b.name));
    return { result: 'success', owners };
  },

  // Admin/Cord-only: reassign an existing lesson plan to a different owner,
  // e.g. correcting a plan that was authored/imported under the wrong
  // teacher's account. Plain patch of created_by — the plan's content is
  // untouched.
  async reassignLessonPlanOwner([callerId, planId, newOwnerId]) {
    if (!callerId || !planId || !newOwnerId) return { result: 'error', message: 'Missing plan or new owner.' };
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const updated = await supabaseRequest(`lesson_plans?id=eq.${encodeURIComponent(planId)}`, 'patch', { created_by: newOwnerId });
    if (updated?.error) return { result: 'error', message: updated.details || updated.error };
    if (!updated[0]) return { result: 'error', message: 'Lesson plan not found.' };
    return { result: 'success', plan: updated[0] };
  },

  // Duplicate-lesson-plan finder. Two plans are treated as duplicates when
  // they share Class+Subject+Version+Chapter+Lesson Number (the natural key
  // a lesson plan should be unique on) — a common artifact of repeated JSON/
  // Excel bulk imports or the same lesson entered twice by hand. Admin/Cord
  // see duplicates across the whole school; a regular teacher only sees
  // duplicates among their own plans, since that's the only set they're
  // allowed to clean up themselves.
  async getLessonPlanDuplicates([callerId]) {
    if (!callerId) return { error: 'Not signed in.' };
    const isAdmin = await _isCordOrAdmin(callerId);
    const visibility = isAdmin ? '' : `&created_by=eq.${encodeURIComponent(callerId)}`;
    const rows = await supabaseRequest(`lesson_plans?select=id,class_name,subject,version,chapter,lesson_number,topic,created_by,updated_at,is_shared${visibility}`);
    if (rows?.error) return { error: rows.details || rows.error };
    const list = Array.isArray(rows) ? rows : [];
    const groups = {};
    list.forEach(r => {
      if (!r.class_name || !r.subject || !r.chapter || !r.lesson_number) return;
      const key = [r.class_name, r.subject, r.version || '', r.chapter, r.lesson_number].join('||');
      (groups[key] = groups[key] || []).push(r);
    });
    const dupGroups = Object.values(groups).filter(g => g.length > 1);
    if (!dupGroups.length) return { result: 'success', groups: [] };
    const ids = [...new Set(dupGroups.flat().map(r => r.created_by).filter(Boolean))];
    const profiles = ids.length ? await supabaseRequest(`users_profile?teacher_id=in.(${ids.map(encodeURIComponent).join(',')})&select=teacher_id,full_name`) : [];
    const nameById = {};
    if (Array.isArray(profiles)) profiles.forEach(p => { nameById[p.teacher_id] = p.full_name; });
    dupGroups.forEach(g => g.forEach(r => { r.owner_name = nameById[r.created_by] || r.created_by; }));
    dupGroups.sort((a, b) => b.length - a.length);
    return { result: 'success', groups: dupGroups.map(g => ({
      class_name: g[0].class_name, subject: g[0].subject, version: g[0].version,
      chapter: g[0].chapter, lesson_number: g[0].lesson_number, count: g.length, plans: g,
    })) };
  },

  async getLessonPlan([callerId, id]) {
    if (!callerId || !id) return { error: 'Missing plan id.' };
    const rows = await supabaseRequest(`lesson_plans?id=eq.${encodeURIComponent(id)}&select=*`);
    if (rows?.error) return { error: rows.details || rows.error };
    const plan = Array.isArray(rows) && rows[0];
    if (!plan) return { error: 'Lesson plan not found.' };
    if (plan.created_by !== callerId && !plan.is_shared && !(await _isOverseerCaller(callerId))) return { error: 'This lesson plan is private to its author.' };
    return { result: 'success', plan };
  },

  // Distinct values already in use, scoped to whatever this caller can see
  // (their own plans + anyone's shared ones) — powers the Class/Subject/
  // Version/Chapter autocomplete instead of a separate master-data table
  // (mirrors _productAttributeOptions in the Inventory module).
  async getLessonPlanFieldOptions([callerId]) {
    if (!callerId) return { error: 'Not signed in.' };
    const rows = await supabaseRequest(`lesson_plans?or=(created_by.eq.${encodeURIComponent(callerId)},is_shared.eq.true)&select=class_name,subject,version,chapter`);
    if (rows?.error) return { error: rows.details || rows.error };
    const list = Array.isArray(rows) ? rows : [];
    const uniq = key => [...new Set(list.map(r => r[key]).filter(Boolean))].sort();
    return {
      result: 'success',
      class_name: uniq('class_name'),
      subject: uniq('subject'),
      version: uniq('version'),
      chapter: uniq('chapter'),
    };
  },

  // Cascading list-filter options — Class → Version → Subject → Chapter,
  // each level's dropdown scoped to only the values that actually appear
  // among lesson plans matching the levels already picked (and the current
  // scope: 'mine' or 'shared', same visibility rule as getLessonPlans
  // itself) — never a static/global list, so a filter never offers a combo
  // with zero results. Four small parallel queries rather than one big
  // fetch-everything-and-slice-client-side, since the visible list can run
  // into the hundreds of rows (see getLessonPlans' limit=500).
  async getLessonPlanFilterOptions([callerId, scope, filters]) {
    if (!callerId) return { error: 'Not signed in.' };
    const f = filters || {};
    const everyone = scope === 'all' && await _canSeeEveryPlan(callerId);
    const visibility = everyone ? 'created_by=not.is.null'
      : scope === 'shared'
        ? `is_shared=eq.true&created_by=neq.${encodeURIComponent(callerId)}`
        : `created_by=eq.${encodeURIComponent(callerId)}`;
    const buildPath = (col, precedingFilters) => {
      let path = `lesson_plans?select=${col}&${visibility}`;
      precedingFilters.forEach(([k, v]) => { if (v) path += `&${k}=eq.${encodeURIComponent(v)}`; });
      return path;
    };
    const uniq = (rows, key) => Array.isArray(rows) ? [...new Set(rows.map(r => r[key]).filter(Boolean))].sort() : [];

    const classRows = await supabaseRequest(buildPath('class_name', []));
    if (classRows?.error) return { error: classRows.details || classRows.error };
    const result = { result: 'success', class_name: uniq(classRows, 'class_name'), version: [], subject: [], chapter: [] };
    if (!f.class_name) return result;

    // The order of the filters is Class, Subject, Chapter, Version: Version comes last.
    const subjectRows = await supabaseRequest(buildPath('subject', [['class_name', f.class_name]]));
    if (subjectRows?.error) return { error: subjectRows.details || subjectRows.error };
    result.subject = uniq(subjectRows, 'subject');
    if (!f.subject) return result;

    const chapterRows = await supabaseRequest(buildPath('chapter', [['class_name', f.class_name], ['subject', f.subject]]));
    if (chapterRows?.error) return { error: chapterRows.details || chapterRows.error };
    result.chapter = uniq(chapterRows, 'chapter');

    // Versions are listed for the class and subject (and the chapter once one is picked), so a subject with no
    // chapters still reaches its version.
    const versionRows = await supabaseRequest(buildPath('version', [['class_name', f.class_name], ['subject', f.subject], ['chapter', f.chapter]]));
    if (versionRows?.error) return { error: versionRows.details || versionRows.error };
    result.version = uniq(versionRows, 'version');
    return result;
  },

  // One-time cleanup for lesson plans imported BEFORE the JSON-import
  // pipeline started stripping NotebookLM's inline citation markers (e.g.
  // "...আলোচনা করা [১০৪]।" or "...discussed [104]."; see _lpStripRefNumbers
  // client-side, which now strips these going forward). Re-runs the same
  // strip against every already-saved row's free-text fields, patching only
  // rows that actually had a marker — safe to re-run any time, a no-op once
  // the data's clean. Admin/Cord-only since it rewrites other teachers'
  // plans too.
  async cleanupLessonPlanReferenceNumbers([callerId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    if (!(await _isCordOrAdmin(callerId))) return { result: 'error', message: 'Admin access required.' };
    const strip = s => (typeof s === 'string' ? s.replace(/\s*\[[0-9০-৯]+\]/g, '').trim() : s);
    const rows = await supabaseRequest('lesson_plans?select=id,topic,chapter,teaching_aids,method,learning_outcomes,phases');
    if (rows?.error) return { result: 'error', message: rows.details || rows.error };
    const list = Array.isArray(rows) ? rows : [];
    let fixed = 0;
    for (const r of list) {
      const patch = {};
      const topic = strip(r.topic); if (topic !== r.topic) patch.topic = topic;
      const chapter = strip(r.chapter); if (chapter !== r.chapter) patch.chapter = chapter;
      const teachingAids = strip(r.teaching_aids); if (teachingAids !== r.teaching_aids) patch.teaching_aids = teachingAids;
      const method = strip(r.method); if (method !== r.method) patch.method = method;
      const outcomes = strip(r.learning_outcomes); if (outcomes !== r.learning_outcomes) patch.learning_outcomes = outcomes;
      if (Array.isArray(r.phases)) {
        let phasesChanged = false;
        const phases = r.phases.map(p => {
          const ta = strip(p && p.teacher_activity), la = strip(p && p.learner_activity);
          if (p && (ta !== p.teacher_activity || la !== p.learner_activity)) { phasesChanged = true; return { ...p, teacher_activity: ta, learner_activity: la }; }
          return p;
        });
        if (phasesChanged) patch.phases = phases;
      }
      if (Object.keys(patch).length) {
        const updated = await supabaseRequest(`lesson_plans?id=eq.${encodeURIComponent(r.id)}`, 'patch', patch);
        if (!updated?.error) fixed++;
      }
    }
    return { result: 'success', scanned: list.length, fixed };
  },

  // Chapter dropdown options for the web form's cascading picker — scoped to
  // one Class+Subject+Version combo (unlike getLessonPlanFieldOptions above,
  // which returns every chapter ever used, globally). Sourced from
  // lesson_curricula (the authoritative breakdown table) unioned with
  // whatever's already in lesson_plans for that combo, so the dropdown works
  // even before a formal curriculum breakdown exists.
  async getChapterOptions([callerId, class_name, subject, version]) {
    if (!callerId) return { error: 'Not signed in.' };
    if (!class_name || !subject) return { result: 'success', chapters: [] };
    const versionFilter = version ? `&version=eq.${encodeURIComponent(version)}` : '';
    const [curricula, plans] = await Promise.all([
      supabaseRequest(`lesson_curricula?class_name=eq.${encodeURIComponent(class_name)}&subject=eq.${encodeURIComponent(subject)}${versionFilter}&select=chapter`),
      supabaseRequest(`lesson_plans?class_name=eq.${encodeURIComponent(class_name)}&subject=eq.${encodeURIComponent(subject)}${versionFilter}&or=(created_by.eq.${encodeURIComponent(callerId)},is_shared.eq.true)&select=chapter`),
    ]);
    // The book's own chapters first, in book order; then any saved chapter that is not in the book.
    const book = await _chapterNames(), chapters = new Set(book.names(class_name, subject, version)), official = chapters.size;
    if (Array.isArray(curricula)) curricula.forEach(r => { if (r.chapter) chapters.add(r.chapter); });
    if (Array.isArray(plans)) plans.forEach(r => { if (r.chapter) chapters.add(r.chapter); });
    const all = [...chapters];
    return { result: 'success', chapters: [...all.slice(0, official), ...all.slice(official).sort()], official };
  },

  // Before an import: the official name of every chapter in the file, and what is not in the book.
  async matchChapterNames([callerId, items]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const list = (Array.isArray(items) ? items : []).slice(0, 400).map(x => ({ class_name: String(x?.class_name || '').slice(0, 40), subject: String(x?.subject || '').slice(0, 120), version: String(x?.version || '').slice(0, 40), chapter: String(x?.chapter || '').slice(0, 300) }));
    return { result: 'success', ...(await _matchChapterNames(list)) };
  },

  async saveLessonPlan([callerId, planId, payload]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const p = payload || {};
    // lesson_refs (new, multi-chapter-capable UI) is the source of truth when
    // present: [{ chapter, lesson_numbers: [1,2] }, ...]. chapter/lesson_number
    // stay as flat columns, auto-derived from the first ref, so every existing
    // display/filter/autocomplete path (and older callers like bulk import that
    // still send flat chapter/lesson_number directly) keeps working unchanged.
    const lessonRefs = Array.isArray(p.lesson_refs) ? p.lesson_refs.filter(r => r && r.chapter) : [];
    const primaryChapter = p.chapter || (lessonRefs[0] && lessonRefs[0].chapter) || '';
    const primaryLessonNumber = p.lesson_number || (lessonRefs[0] && Array.isArray(lessonRefs[0].lesson_numbers) && lessonRefs[0].lesson_numbers[0]) || null;
    if (!p.class_name || !p.subject || !primaryChapter) {
      return { result: 'error', message: 'Class, Subject, and Chapter are required.' };
    }
    const row = {
      class_name: p.class_name, subject: p.subject, version: p.version || null,
      chapter: primaryChapter, lesson_number: primaryLessonNumber, topic: p.topic || null,
      time_minutes: p.time_minutes || null, teaching_aids: p.teaching_aids || null,
      method: p.method || null, learning_outcomes: p.learning_outcomes || null,
      phases: p.phases || null, self_reflection: p.self_reflection || null,
      is_shared: !!p.is_shared, source: p.source || 'web', lesson_refs: lessonRefs,
      youtube_url: p.youtube_url || null, lesson_code: (p.lesson_code || '').trim() || null,
      class_date: p.class_date || null, period: (p.period || '').trim() || null,
      updated_at: new Date().toISOString(),
    };
    _settlePlan(await _chapterNames(), row);

    if (!planId) {
      // p.forked_from_id is set by the client's "Duplicate" action (teacher
      // voluntarily starting a new plan from an existing one, own or shared) —
      // distinct from the automatic fork below, which triggers on editing
      // someone else's plan without an explicit duplicate step.
      const created = await supabaseRequest('lesson_plans', 'post', { ...row, created_by: callerId, forked_from_id: p.forked_from_id || null });
      if (created?.error) return { result: 'error', message: created.details || created.error };
      _createSystemForumPost(callerId, `📝 New lesson plan created: ${_forumLessonPlanSummary(row)}`, { lesson_plan_id: created[0] && created[0].id, action: 'created' });
      return { result: 'success', plan: created[0], forked: false };
    }

    const existingRows = await supabaseRequest(`lesson_plans?id=eq.${encodeURIComponent(planId)}&select=id,created_by`);
    if (existingRows?.error) return { result: 'error', message: existingRows.details || existingRows.error };
    const existing = Array.isArray(existingRows) && existingRows[0];
    if (!existing) return { result: 'error', message: 'Lesson plan not found.' };

    // Admin/Cord editing someone else's plan (e.g. fixing a duplicate or a
    // data-entry mistake flagged in the Duplicates view) edits in place,
    // same as the author would — an Admin correction isn't a new plan.
    if (existing.created_by === callerId || await _isCordOrAdmin(callerId)) {
      // an edit does not change where the plan came from (imported stays imported)
      const patch = { ...row };
      if (!p.source) delete patch.source;
      const updated = await supabaseRequest(`lesson_plans?id=eq.${encodeURIComponent(planId)}`, 'patch', patch);
      if (updated?.error) return { result: 'error', message: updated.details || updated.error };
      return { result: 'success', plan: updated[0], forked: false };
    }

    // Editing a plan that isn't the caller's own — never overwrite the
    // original author's row. Fork it: a brand new row owned by the caller,
    // starting private (they can choose to share their own copy).
    const forked = await supabaseRequest('lesson_plans', 'post', {
      ...row, is_shared: false, created_by: callerId, forked_from_id: planId,
    });
    if (forked?.error) return { result: 'error', message: forked.details || forked.error };
    _createSystemForumPost(callerId, `📝 New lesson plan created: ${_forumLessonPlanSummary(row)}`, { lesson_plan_id: forked[0] && forked[0].id, action: 'forked' });
    return { result: 'success', plan: forked[0], forked: true };
  },

  async deleteLessonPlan([callerId, id]) {
    if (!callerId || !id) return { result: 'error', message: 'Missing plan id.' };
    const rows = await supabaseRequest(`lesson_plans?id=eq.${encodeURIComponent(id)}&select=created_by`);
    if (rows?.error) return { result: 'error', message: rows.details || rows.error };
    const plan = Array.isArray(rows) && rows[0];
    if (!plan) return { result: 'error', message: 'Lesson plan not found.' };
    if (plan.created_by !== callerId && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only the author (or an Admin) can delete this lesson plan.' };
    }
    const deleted = await supabaseRequest(`lesson_plans?id=eq.${encodeURIComponent(id)}`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    return { result: 'success' };
  },

  // Multi-select delete — used by the Duplicates view's "select all" +
  // delete flow, so cleaning up a whole batch of near-identical imported
  // plans doesn't take one confirm-click per row. Same per-row permission
  // rule as the single-delete RPC (author or Admin/Cord); ids the caller
  // isn't allowed to delete are silently skipped and reported back rather
  // than failing the whole batch.
  async deleteLessonPlansBulk([callerId, ids]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const list = Array.isArray(ids) ? ids.filter(Boolean) : [];
    if (!list.length) return { result: 'error', message: 'No lesson plans selected.' };
    const isAdmin = await _isCordOrAdmin(callerId);
    const rows = await supabaseRequest(`lesson_plans?id=in.(${list.map(encodeURIComponent).join(',')})&select=id,created_by`);
    if (rows?.error) return { result: 'error', message: rows.details || rows.error };
    const allowedIds = (Array.isArray(rows) ? rows : []).filter(r => isAdmin || r.created_by === callerId).map(r => r.id);
    if (!allowedIds.length) return { result: 'error', message: 'You are not allowed to delete any of the selected plans.' };
    const deleted = await supabaseRequest(`lesson_plans?id=in.(${allowedIds.map(encodeURIComponent).join(',')})`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    return { result: 'success', deletedCount: allowedIds.length, skippedCount: list.length - allowedIds.length };
  },

  // Bulk import (100-1000+ plans from a single Excel file, one row per
  // plan — see the client's _lpBulk* functions for the column-mapping UI).
  // Chunked so a single huge file can't blow past PostgREST/Vercel payload
  // or timeout limits; each chunk's failure is reported without aborting
  // the rest, so one bad row doesn't sink the whole import.
  async bulkImportLessonPlans([callerId, rows]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    let list = Array.isArray(rows) ? rows : [];
    if (!list.length) return { result: 'error', message: 'No rows to import.' };

    const CHUNK_SIZE = 200;
    let inserted = 0, failed = 0;
    const errors = [];
    // Rows whose subject is not on the school's list are left out and named (the database would refuse the whole batch).
    const listed = await supabaseRequest('subject_names?select=name,aliases');
    if (Array.isArray(listed) && listed.length) {
      const known = new Set(listed.flatMap(x => [x.name.toLowerCase(), ...(x.aliases || [])])), unknown = new Map();
      list = list.filter(p => {
        const subject = String((p && p.subject) || '').normalize('NFC').replace(/\s+/g, ' ').trim();
        if (!subject || known.has(subject.toLowerCase())) return true;
        unknown.set(subject, (unknown.get(subject) || 0) + 1);
        return false;
      });
      unknown.forEach((n, name) => { failed += n; errors.push(`${n} row(s): "${name}" is not on the subject list`); });
    }
    const book = await _chapterNames();
    const importSummary = {}; // { 'Class · Subject': { Chapter: count, ... } }
    for (let i = 0; i < list.length; i += CHUNK_SIZE) {
      const chunk = list.slice(i, i + CHUNK_SIZE)
        .filter(p => p && p.class_name && p.subject && p.chapter)
        .map(p => _settlePlan(book, {
          class_name: p.class_name, subject: p.subject, version: p.version || null,
          chapter: p.chapter, lesson_number: p.lesson_number || null,
          lesson_refs: Array.isArray(p.lesson_refs) ? p.lesson_refs : [],
          topic: p.topic || null, time_minutes: p.time_minutes || null,
          teaching_aids: p.teaching_aids || null, method: p.method || null,
          learning_outcomes: p.learning_outcomes || null, phases: p.phases || null,
          self_reflection: p.self_reflection || null, is_shared: !!p.is_shared,
          source: p.source || 'bulk_excel', created_by: callerId,
        }));
      if (!chunk.length) continue;
      const created = await supabaseRequest('lesson_plans', 'post', chunk);
      if (created?.error) {
        failed += chunk.length;
        errors.push(`Rows ${i + 1}-${i + chunk.length}: ${created.details || created.error}`);
      } else {
        inserted += Array.isArray(created) ? created.length : chunk.length;
        (Array.isArray(created) ? created : []).forEach(r => {
          const key = `${r.class_name || '?'} · ${r.subject || '?'}`;
          const chapter = r.chapter || '?';
          if (!importSummary[key]) importSummary[key] = {};
          importSummary[key][chapter] = (importSummary[key][chapter] || 0) + 1;
        });
      }
    }
    // One summary post for the whole import, not one per row — e.g.
    // "📥 Imported 81 lesson plan(s): Six · Science: Chapter One (9), ..."
    if (inserted > 0) {
      const parts = Object.entries(importSummary).map(([key, chapters]) =>
        `${key}: ${Object.entries(chapters).map(([c, n]) => `${c} (${n})`).join(', ')}`);
      const isNotebookLm = list.some(r => r && r.source === 'notebooklm_import');
      _createSystemForumPost(callerId, `${isNotebookLm ? '🤖' : '📥'} Imported ${inserted} lesson plan(s) — ${parts.join(' | ')}`, { action: 'imported', inserted, source: isNotebookLm ? 'notebooklm_import' : 'bulk_excel' });
    }
    return { result: failed ? 'partial' : 'success', inserted, failed, errors };
  },

  // ── FORUM ────────────────────────────────────────────────────────────────
  // A staff-wide social feed: posts (post/question/fact/birthday/thanks/
  // greeting), threaded replies (one level of nesting via parent_reply_id),
  // emoji reactions, @mentions, and photos (client pre-compresses to ~130KB
  // before calling uploadForumPhoto). Human posts broadcast a notification
  // to every user (plus an extra @mention notification for tagged users);
  // system posts (is_system:true, created via _createSystemForumPost above)
  // never do. Posts "expire" after 4 months with no reply/reaction — see
  // getForumPosts' activity filter and cleanupExpiredForumPosts below; there
  // is no cron in this app, so cleanup runs opportunistically, throttled
  // client-side to once/day (see _forumMaybeCleanup in _src/app.js).

  // General file attachments (any type, up to 50MB, expire after 1 month —
  // independent of the post's own 4-month reply/reaction-inactivity expiry,
  // see cleanupExpiredForumPosts). Large files can't go through the base64-
  // JSON /api/exec gateway (Vercel body-size limit), so this only issues a
  // signed upload URL — the browser does the actual PUT straight to
  // Supabase Storage via _sbClient.storage.from('forum').uploadToSignedUrl().
  // Newsfeed, shared with the student portal. The rules live in lib/feed-core.mjs.
  async feedApi([callerId, action, payload]) {
    const roles = (await _feedRolesOf(callerId)) || [];
    let mine = null;
    const canReviewStudent = async (student) => {
      if (!mine) mine = (await _getClassTeacherAssignments()).filter(a => String(a.resolvedUserId) === String(callerId));
      return mine.some(a =>
        (CLASS_TEACHER_NAME_TO_STUDENT_CLASS[a.className] || a.className) === student.class
        && (CLASS_TEACHER_SECTION_ALIASES[a.section] || a.section) === student.section
        && Object.entries(a.extraCriteria || {}).every(([k, v]) => String(student[k] ?? '').trim() === String(v).trim()));
    };
    const visibleClassPosts = rows => _forumFilterStudentVisible(String(callerId), rows);
    return handleFeed({ id: String(callerId), kind: 'staff', isAdmin: roles.includes('Admin'), roles, canReviewStudent, visibleClassPosts }, action, payload);
  },

  async getForumFileUploadUrl([callerId, filename, sizeBytes]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const MAX_BYTES = 50 * 1024 * 1024;
    if (Number(sizeBytes) > MAX_BYTES) return { result: 'error', message: 'Files must be 50MB or smaller.' };
    const safeName = String(filename || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
    const path = `${callerId}/files/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
    const signed = await supabaseCreateSignedUploadUrl('forum', path);
    if (signed?.error) return { result: 'error', message: signed.details || signed.error };
    return { result: 'success', path: signed.path, token: signed.token, url: supabaseStoragePublicUrl('forum', path) };
  },

  // Powers the Student-section composer's audience picker — live search over
  // students_data (columns confirmed via class_teacher_assignments/portal
  // code elsewhere: student_id, student_name, class, section, roll,
  // session), returning just enough to render "id — name" checkboxes.
  async searchStudentsForAudience([callerId, filters]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const f = filters || {};
    if (!f.class) return { result: 'success', students: [] };
    let path = `students_data?select=student_id,student_name,class,section,roll,session&class=eq.${encodeURIComponent(f.class)}&order=roll.asc&limit=300`;
    if (f.section) path += `&section=eq.${encodeURIComponent(f.section)}`;
    if (f.session) path += `&session=eq.${encodeURIComponent(f.session)}`;
    if (f.roll) path += `&roll=eq.${encodeURIComponent(f.roll)}`;
    // students_data lives in the separate `student` Postgres schema, not
    // `teacher_staff` — supabaseRequest() always targets `teacher_staff`, so
    // this needs the cross-schema helper (_sbStudent, already used by the
    // class-teacher handlers elsewhere in this file) instead.
    const rows = await _sbStudent(path);
    return { result: 'success', students: Array.isArray(rows) ? rows : [] };
  },

  // Distinct Class → [Sections] straight from real student records, for
  // audience-picker dropdowns (Diary, and anywhere else that targets a
  // class/section) — never a static list, so a class with no students
  // enrolled yet just doesn't appear rather than offering a dead end.
  async getClassSectionOptions([callerId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const rows = await _sbStudent('students_data?select=class,section&limit=10000');
    if (rows?.error) return { result: 'error', message: rows.details || rows.error };
    const byClass = {};
    (Array.isArray(rows) ? rows : []).forEach(r => {
      if (!r.class) return;
      const set = byClass[r.class] || (byClass[r.class] = new Set());
      if (r.section) set.add(r.section);
    });
    const classes = Object.keys(byClass).sort();
    const sections = {};
    classes.forEach(c => { sections[c] = [...byClass[c]].sort(); });
    return { result: 'success', classes, sections };
  },

  async uploadForumPhoto([callerId, dataUrl, filename]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const match = /^data:([^;]+);base64,(.+)$/.exec(String(dataUrl || ''));
    if (!match) return { result: 'error', message: 'Invalid image data.' };
    const [, contentType, base64] = match;
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length > 200 * 1024) return { result: 'error', message: 'Photo is larger than expected after compression — please retry.' };
    const safeName = String(filename || 'photo').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-60);
    const path = `${callerId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
    const uploaded = await supabaseStorageUpload('forum', path, buffer, contentType);
    if (uploaded?.error) return { result: 'error', message: uploaded.details || uploaded.error };
    return { result: 'success', url: supabaseStoragePublicUrl('forum', path), path };
  },

  async createForumPost([callerId, payload]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const p = payload || {};
    const body = String(p.body || '').trim();
    const photoUrls = Array.isArray(p.photo_urls) ? p.photo_urls.slice(0, 6) : [];
    const fileAttachments = Array.isArray(p.file_attachments) ? p.file_attachments.slice(0, 5).map(f => ({
      name: f.name, path: f.path, url: f.url, size_bytes: f.size_bytes, uploaded_at: new Date().toISOString(),
    })) : [];
    if (!body && !photoUrls.length && !fileAttachments.length) return { result: 'error', message: 'Write something, or add a photo/file first.' };

    // Light anti-spam guard — one post per 10 seconds per user, not a hard
    // rate limit, just enough to stop accidental double-submits/spam-clicks.
    const recent = await supabaseRequest(`forum_posts?author_id=eq.${encodeURIComponent(callerId)}&is_system=eq.false&order=created_at.desc&limit=1&select=created_at`);
    if (Array.isArray(recent) && recent[0] && (Date.now() - new Date(recent[0].created_at).getTime()) < 10000) {
      return { result: 'error', message: 'Please wait a few seconds before posting again.' };
    }

    const taggedIds = Array.isArray(p.tagged_user_ids) ? [...new Set(p.tagged_user_ids.filter(Boolean))] : [];
    // 'system' is reserved for _createSystemForumPost — a human-authored
    // post can never claim that section, no matter what the client sends.
    const section = ['teacher', 'student'].includes(p.section) ? p.section : 'teacher';
    const audience = (section === 'student' && p.audience && p.audience.class) ? {
      mode: p.audience.mode || 'class', session: p.audience.session || null,
      class: p.audience.class, section: p.audience.section || null,
      student_ids: Array.isArray(p.audience.student_ids) ? p.audience.student_ids.map(String) : [],
    } : {};
    if (section === 'student' && !audience.class) return { result: 'error', message: 'Pick a Class (and optionally Section) for who this post is for.' };
    const now = new Date().toISOString();
    const created = await supabaseRequest('forum_posts', 'post', {
      author_id: callerId, post_type: p.post_type || 'post', body: body || null,
      photo_urls: photoUrls, file_attachments: fileAttachments, tagged_user_ids: taggedIds,
      is_system: false, is_pinned: false, section, audience,
      last_activity_at: now, created_at: now,
    });
    if (created?.error) return { result: 'error', message: created.details || created.error };
    const post = created[0];

    // Broadcast to everyone for a Teacher-section post (plus a distinct
    // @mention notification for tagged users); a Student-section post only
    // notifies whoever can actually see it — Admin/VP/Cord plus the class
    // teacher(s) of the targeted class/section — never a school-wide blast
    // about one class's content. Fire-and-forget either way.
    const bodyPreview = body ? (body.length > 100 ? body.slice(0, 100) + '…' : body) : 'shared a photo';
    if (section === 'student') {
      const [moderatorIds, classTeacherRows] = await Promise.all([
        supabaseRequest(`app_users?select=user_id,role`).then(rows => (Array.isArray(rows) ? rows : []).filter(u => String(u.role || '').split(',').map(r => r.trim()).some(r => ['Admin', 'VP', 'Cord'].includes(r))).map(u => u.user_id)),
        supabaseRequest(`class_teacher_assignments?class=eq.${encodeURIComponent(audience.class)}&select=user_id,section`),
      ]);
      const relevantTeacherIds = (Array.isArray(classTeacherRows) ? classTeacherRows : [])
        .filter(a => !audience.section || !a.section || a.section === audience.section)
        .map(a => a.user_id);
      const recipients = [...new Set([...moderatorIds, ...relevantTeacherIds, ...taggedIds])].filter(id => id !== callerId);
      _forumNotify(recipients, {
        type: 'forum_post', title: `New Student Forum Post — ${audience.class}${audience.section ? '/' + audience.section : ''}`,
        message: bodyPreview, data: { post_id: post.id },
      });

      // Also notify the actual targeted students — resolved from the
      // audience (explicit student_ids for "students" mode, or every
      // student_id matching the class/class+section for the other two
      // modes) — using the same 'student:<id>' identity prefix
      // getStudentMessageThreads/direct_messages already rely on. Student-
      // side notification reading happens in the separate ccpc-students
      // app; this just writes the row with the same data.post_id a click-
      // through needs, in the same shared `notifications` table.
      let targetStudentIds = audience.student_ids || [];
      if (audience.mode !== 'students') {
        let path = `students_data?select=student_id&class=eq.${encodeURIComponent(audience.class)}`;
        if (audience.section) path += `&section=eq.${encodeURIComponent(audience.section)}`;
        const students = await _sbStudent(path);
        targetStudentIds = (Array.isArray(students) ? students : []).map(s => String(s.student_id));
      }
      if (targetStudentIds.length) {
        _forumNotify(targetStudentIds.map(id => 'student:' + id), {
          type: 'forum_post', title: `New Forum Post — ${audience.class}${audience.section ? '/' + audience.section : ''}`,
          message: bodyPreview, data: { post_id: post.id },
        });
      }
    } else {
      const allIds = await _forumAllUserIds();
      const others = allIds.filter(id => id !== callerId);
      _forumNotify(others.filter(id => !taggedIds.includes(id)), {
        type: 'forum_post', title: 'New Forum Post', message: bodyPreview, data: { post_id: post.id },
      });
      if (taggedIds.length) {
        _forumNotify(taggedIds, {
          type: 'forum_mention', title: 'You were tagged in a forum post',
          message: body ? (body.length > 100 ? body.slice(0, 100) + '…' : body) : 'tagged you in a photo post',
          data: { post_id: post.id },
        });
      }
    }
    return { result: 'success', post };
  },

  async editForumPost([callerId, postId, body]) {
    if (!callerId || !postId) return { result: 'error', message: 'Missing post id.' };
    const rows = await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(postId)}&select=author_id,is_system`);
    const post = Array.isArray(rows) && rows[0];
    if (!post) return { result: 'error', message: 'Post not found.' };
    if (post.author_id !== callerId) return { result: 'error', message: 'Only the author can edit this post.' };
    const updated = await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(postId)}`, 'patch', {
      body: String(body || '').trim() || null, edited_at: new Date().toISOString(),
    });
    if (updated?.error) return { result: 'error', message: updated.details || updated.error };
    return { result: 'success', post: updated[0] };
  },

  async deleteForumPost([callerId, postId]) {
    if (!callerId || !postId) return { result: 'error', message: 'Missing post id.' };
    const rows = await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(postId)}&select=author_id,photo_urls,file_attachments`);
    const post = Array.isArray(rows) && rows[0];
    if (!post) return { result: 'error', message: 'Post not found.' };
    if (post.author_id !== callerId && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only the author (or an Admin) can delete this post.' };
    }
    const deleted = await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(postId)}`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    const paths = [...(post.photo_urls || []), ...(post.file_attachments || [])].map(u => (u.path || u)).filter(p => typeof p === 'string');
    if (paths.length) supabaseStorageRemove('forum', paths);
    return { result: 'success' };
  },

  // Admin/VP/Cord only — pins float to the top of the feed regardless of activity,
  // for durable announcements (school holiday notices etc).
  async pinForumPost([callerId, postId, pinned]) {
    if (!(await _isForumModerator(callerId))) return { result: 'error', message: 'Only an Admin, VP, or Cord can pin posts.' };
    const updated = await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(postId)}`, 'patch', { is_pinned: !!pinned });
    if (updated?.error) return { result: 'error', message: updated.details || updated.error };
    return { result: 'success' };
  },

  // cursor = ISO timestamp of the last-seen post's created_at (or null for
  // page 1) — simple keyset pagination, newest first, pinned posts always
  // surface on page 1 above the fold regardless of recency.
  // sort: 'recent' (default, cursor-paginated on created_at) or 'popular'
  // (ordered by reaction_count/reply_count, offset-paginated instead — a
  // popularity ranking isn't a stable cursor key the way created_at is, so
  // switching sort modes switches pagination strategy too). Pinned posts
  // always come first regardless of sort. section='student' posts are
  // audience-restricted (see _forumCanSeeStudentPost) and filtered in JS
  // after the fetch since the visibility check needs the caller's own
  // class_teacher_assignments, which PostgREST can't join into one query.
  async getForumPosts([callerId, filters]) {
    const f = filters || {};
    const cutoff = new Date(Date.now() - 122 * 24 * 60 * 60 * 1000).toISOString(); // ~4 months
    const wantSection = f.section || null;
    const fetchLimit = wantSection === 'student' ? (f.limit || 20) * 3 : (f.limit || 20); // over-fetch since some rows get filtered out by visibility
    let path = `forum_posts?last_activity_at=gte.${encodeURIComponent(cutoff)}&select=*&limit=${fetchLimit}`;
    if (f.post_type) path += `&post_type=eq.${encodeURIComponent(f.post_type)}`;
    if (wantSection) path += `&section=eq.${encodeURIComponent(wantSection)}`;
    if (f.q) path += `&body=ilike.*${encodeURIComponent(String(f.q).replace(/[*]/g, ''))}*`;
    if (f.sort === 'popular') {
      path += `&order=is_pinned.desc,reaction_count.desc,reply_count.desc,created_at.desc&offset=${f.offset || 0}`;
    } else {
      path += `&order=is_pinned.desc,created_at.desc`;
      if (f.cursor) path += `&created_at=lt.${encodeURIComponent(f.cursor)}`;
    }
    const posts = await supabaseRequest(path);
    if (posts?.error) return { result: 'error', message: posts.details || posts.error };
    let list = Array.isArray(posts) ? posts : [];
    list = await _forumFilterStudentVisible(callerId, list);
    if (wantSection === 'student') list = list.slice(0, f.limit || 20);
    return { result: 'success', posts: await _forumWithAuthors(list) };
  },

  // Fetches a single post by id — used when a notification click needs to
  // jump straight to the post it's about, which might be many pages back in
  // the normal feed's pagination.
  async getForumPost([postId]) {
    if (!postId) return { result: 'error', message: 'Missing post id.' };
    const rows = await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(postId)}&select=*`);
    if (rows?.error) return { result: 'error', message: rows.details || rows.error };
    const post = Array.isArray(rows) && rows[0];
    if (!post) return { result: 'error', message: 'This post no longer exists.' };
    await _forumWithAuthors([post]);
    return { result: 'success', post };
  },

  async getForumReplies([postId]) {
    if (!postId) return { result: 'error', message: 'Missing post id.' };
    const replies = await supabaseRequest(`forum_replies?post_id=eq.${encodeURIComponent(postId)}&select=*&order=created_at.asc`);
    if (replies?.error) return { result: 'error', message: replies.details || replies.error };
    return { result: 'success', replies: await _forumWithAuthors(Array.isArray(replies) ? replies : []) };
  },

  // The card that opens from a name: numbers to call and, for a student, their
  // diary and attendance. Any member of staff may open it; counselling notes
  // keep their own limit (getStudentDiaryHistory).
  async getPersonCard([callerId, personId, withHistory]) {
    if (!callerId || !personId) return { result: 'error', message: 'Not signed in.' };
    const me = await supabaseRequest(`app_users?user_id=eq.${encodeURIComponent(callerId)}&select=user_id`);
    if (!Array.isArray(me) || !me.length) return { result: 'error', message: 'Only staff can see this.' };
    const numbers = pairs => {
      const seen = new Set();
      return pairs.map(([label, value]) => ({ label, number: String(value || '').trim() }))
        .filter(p => {
          const digits = p.number.replace(/\D/g, '');
          if (digits.length < 6 || seen.has(digits)) return false;
          seen.add(digits);
          return true;
        });
    };
    if (!String(personId).startsWith('student:')) {
      const rows = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(personId)}&select=phone,mobile,whatsapp,tt_phone`);
      const p = (Array.isArray(rows) && rows[0]) || {};
      return { result: 'success', student: false, phones: numbers([['Mobile', p.mobile], ['Phone', p.phone], ['WhatsApp', p.whatsapp], ['College phone', p.tt_phone]]) };
    }
    const sid = String(personId).slice('student:'.length);
    const rows = await _sbStudent(`students_data?student_id=eq.${encodeURIComponent(sid)}&select=student_id,phone_number,father_phone,mother_phone`);
    const s = Array.isArray(rows) && rows[0];
    if (!s) return { result: 'error', message: 'Student not found.' };
    const card = { result: 'success', student: true, phones: numbers([['Father', s.father_phone], ['Mother', s.mother_phone], ['Registered', s.phone_number]]) };
    // Asked for on its own: working out who the class teacher is reads the
    // class-teacher sheet, too slow to hold the diary back for.
    if (withHistory === 'profile') {
      const profile = await handlers.getStudentDetail([callerId, sid]);
      return { result: 'success', full_profile: !profile.error };
    }
    if (withHistory) {
      const [diary, attendance] = await Promise.all([
        handlers.getStudentDiaryHistory([callerId, sid]),
        _sbStudent(`attendance_records?student_id=eq.${encodeURIComponent(sid)}&select=date,entry_time,exit_time&order=date.desc&limit=30`),
      ]);
      card.diary = (diary.entries || []).map(e => ({ type: e.entry_type, subject: e.subject, message: e.message, by: e.teacher_name, at: e.created_at }));
      card.attendance = Array.isArray(attendance) ? attendance : [];
    }
    return card;
  },

  // What a teacher's Subject drop-downs offer: what the routine has them
  // teaching, their department, and every subject they have used before (so one
  // added by hand stays in their list).
  async getMySubjects([callerId]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const id = encodeURIComponent(callerId);
    const [slots, profile, ...used] = await Promise.all([
      supabaseRequest(`routine_slots?teacher_ids=cs.{${id}}&select=subject,teacher_ids`),
      supabaseRequest(`users_profile?teacher_id=eq.${id}&select=department`),
      supabaseRequest(`lesson_plans?created_by=eq.${id}&select=subject&limit=500`),
      supabaseRequest(`lesson_curricula?created_by=eq.${id}&select=subject&limit=200`),
      supabaseRequest(`qbank_questions?created_by=eq.${id}&contributed_by=is.null&select=subject&limit=500`),
      supabaseRequest(`student_diary_entries?teacher_id=eq.${id}&entry_type=eq.homework&select=subject&limit=200`),
      _sbStudent(`materials?owner_type=eq.teacher&owner_id=eq.${id}&select=subject&limit=200`),
      _sbStudent(`submissions?author_type=eq.teacher&student_id=eq.${id}&select=subject&limit=200`),
    ]);
    const seen = new Map();
    const add = value => {
      const name = String(value || '').trim().replace(/\s+/g, ' ');
      if (name.length > 1 && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
    };
    // A shared period ("Bangla/English" with two teachers) gives each their own part.
    (Array.isArray(slots) ? slots : []).forEach(r => {
      const ids = r.teacher_ids || [];
      const parts = String(r.subject || '').split('/').map(v => v.trim());
      add(parts.length === ids.length && ids.length > 1 ? parts[ids.indexOf(callerId)] : r.subject);
    });
    const department = String((Array.isArray(profile) && profile[0] && profile[0].department) || '').replace(/^(Demonstrator|Instructor)-/i, '');
    if (department !== 'ED') add(department);
    used.forEach(rows => (Array.isArray(rows) ? rows : []).forEach(r => String(r.subject || '').split(', ').forEach(add)));
    return { result: 'success', subjects: [...seen.values()] };
  },

  // Unread posts in each part of the forum. Naming a section (and a post type,
  // '' for all of it) first marks that part as read.
  async getForumUnread([callerId, section, type]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    if (section) {
      await supabaseRequest('forum_seen?on_conflict=user_id,segment', 'post', {
        user_id: callerId, segment: `${section}/${type || '*'}`, seen_at: new Date().toISOString(),
      });
    }
    const day = 24 * 60 * 60 * 1000;
    const since = new Date(Date.now() - 30 * day).toISOString();
    const [marks, posts] = await Promise.all([
      supabaseRequest(`forum_seen?user_id=eq.${encodeURIComponent(callerId)}&select=segment,seen_at`),
      supabaseRequest(`forum_posts?created_at=gte.${encodeURIComponent(since)}&author_id=neq.${encodeURIComponent(callerId)}&select=section,post_type,author_id,audience,created_at&order=created_at.desc&limit=500`),
    ]);
    const seen = new Map((Array.isArray(marks) ? marks : []).map(m => [m.segment, Date.parse(m.seen_at)]));
    const visible = await _forumFilterStudentVisible(callerId, Array.isArray(posts) ? posts : []);
    const counts = {};
    for (const p of visible) {
      const where = p.section || 'teacher';
      const marked = [seen.get(`${where}/*`), seen.get(`${where}/${p.post_type}`)].filter(Boolean);
      // never looked: only the last week counts as new
      const from = marked.length ? Math.max(...marked) : Date.now() - 7 * day;
      if (Date.parse(p.created_at) <= from) continue;
      counts[where] = counts[where] || { total: 0 };
      counts[where].total += 1;
      counts[where][p.post_type] = (counts[where][p.post_type] || 0) + 1;
    }
    return { result: 'success', counts };
  },

  async createForumReply([callerId, postId, parentReplyId, body, photoUrls, taggedUserIds]) {
    if (!callerId || !postId) return { result: 'error', message: 'Missing post id.' };
    const text = String(body || '').trim();
    const photos = Array.isArray(photoUrls) ? photoUrls.slice(0, 4) : [];
    if (!text && !photos.length) return { result: 'error', message: 'Write a reply first.' };
    const taggedIds = Array.isArray(taggedUserIds) ? [...new Set(taggedUserIds.filter(Boolean))] : [];
    const now = new Date().toISOString();
    const created = await supabaseRequest('forum_replies', 'post', {
      post_id: postId, parent_reply_id: parentReplyId || null, author_id: callerId,
      body: text, photo_urls: photos, tagged_user_ids: taggedIds, created_at: now,
    });
    if (created?.error) return { result: 'error', message: created.details || created.error };

    const postRows = await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(postId)}&select=author_id,reply_count`);
    const post = Array.isArray(postRows) && postRows[0];
    await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(postId)}`, 'patch', {
      reply_count: ((post && post.reply_count) || 0) + 1, last_activity_at: now,
    });

    const notifyIds = new Set(taggedIds);
    if (post && post.author_id && post.author_id !== callerId) notifyIds.add(post.author_id);
    notifyIds.delete(callerId);
    if (notifyIds.size) {
      _forumNotify([...notifyIds], {
        type: 'forum_reply', title: 'New reply on a forum post',
        message: text ? (text.length > 100 ? text.slice(0, 100) + '…' : text) : 'replied with a photo',
        data: { post_id: postId },
      });
    }
    return { result: 'success', reply: created[0] };
  },

  async editForumReply([callerId, replyId, body]) {
    if (!callerId || !replyId) return { result: 'error', message: 'Missing reply id.' };
    const rows = await supabaseRequest(`forum_replies?id=eq.${encodeURIComponent(replyId)}&select=author_id`);
    const reply = Array.isArray(rows) && rows[0];
    if (!reply) return { result: 'error', message: 'Reply not found.' };
    if (reply.author_id !== callerId) return { result: 'error', message: 'Only the author can edit this reply.' };
    const updated = await supabaseRequest(`forum_replies?id=eq.${encodeURIComponent(replyId)}`, 'patch', {
      body: String(body || '').trim(), edited_at: new Date().toISOString(),
    });
    if (updated?.error) return { result: 'error', message: updated.details || updated.error };
    return { result: 'success', reply: updated[0] };
  },

  async deleteForumReply([callerId, replyId]) {
    if (!callerId || !replyId) return { result: 'error', message: 'Missing reply id.' };
    const rows = await supabaseRequest(`forum_replies?id=eq.${encodeURIComponent(replyId)}&select=author_id,post_id,photo_urls`);
    const reply = Array.isArray(rows) && rows[0];
    if (!reply) return { result: 'error', message: 'Reply not found.' };
    if (reply.author_id !== callerId && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only the author (or an Admin) can delete this reply.' };
    }
    const deleted = await supabaseRequest(`forum_replies?id=eq.${encodeURIComponent(replyId)}`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    const postRows = await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(reply.post_id)}&select=reply_count`);
    const post = Array.isArray(postRows) && postRows[0];
    if (post) await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(reply.post_id)}`, 'patch', { reply_count: Math.max(0, (post.reply_count || 1) - 1) });
    const paths = (reply.photo_urls || []).map(u => (u.path || u)).filter(p => typeof p === 'string');
    if (paths.length) supabaseStorageRemove('forum', paths);
    return { result: 'success' };
  },

  // Toggle: reacting again with the same emoji removes it (matches the
  // unique(post_id,reply_id,user_id,emoji) constraint) — one click adds,
  // a second click of the same emoji retracts it.
  async toggleForumReaction([callerId, postId, replyId, emoji]) {
    if (!callerId || (!postId && !replyId)) return { result: 'error', message: 'Missing target.' };
    const targetCol = postId ? 'post_id' : 'reply_id';
    const targetId = postId || replyId;
    const existing = await supabaseRequest(`forum_reactions?${targetCol}=eq.${encodeURIComponent(targetId)}&user_id=eq.${encodeURIComponent(callerId)}&emoji=eq.${encodeURIComponent(emoji)}&select=id`);
    if (existing?.error) return { result: 'error', message: existing.details || existing.error };
    const table = postId ? 'forum_posts' : 'forum_replies';
    const countRows = await supabaseRequest(`${table}?id=eq.${encodeURIComponent(targetId)}&select=${postId ? 'reaction_count' : 'id'}`);
    if (countRows?.error) return { result: 'error', message: countRows.details || countRows.error };
    const current = postId ? ((Array.isArray(countRows) && countRows[0] && countRows[0].reaction_count) || 0) : null;
    let removed = false;
    if (Array.isArray(existing) && existing.length) {
      const del = await supabaseRequest(`forum_reactions?id=eq.${encodeURIComponent(existing[0].id)}`, 'delete');
      if (del?.error) return { result: 'error', message: del.details || del.error };
      removed = true;
    } else {
      const ins = await supabaseRequest('forum_reactions', 'post', { post_id: postId || null, reply_id: replyId || null, user_id: callerId, emoji: emoji || '👍' });
      if (ins?.error) return { result: 'error', message: ins.details || ins.error };
    }
    if (postId) {
      await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(postId)}`, 'patch', {
        reaction_count: Math.max(0, current + (removed ? -1 : 1)), last_activity_at: new Date().toISOString(),
      });
    }
    return { result: 'success', removed };
  },

  // Client calls this at most once/day (localStorage-throttled) the first
  // time the Forum view mounts — actually deletes posts past the 4-month
  // inactivity cutoff and their Storage photos, reclaiming space. Expired
  // posts are already invisible via getForumPosts' activity filter before
  // this ever runs, so this is cleanup, not a correctness requirement.
  async cleanupExpiredForumPosts() {
    const postCutoff = new Date(Date.now() - 122 * 24 * 60 * 60 * 1000).toISOString(); // ~4 months
    const fileCutoff = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();  // 1 month

    // Pass 1: whole posts past the 4-month inactivity cutoff — delete the
    // post (cascades to its replies/reactions) and every photo/file it held.
    const expired = await supabaseRequest(`forum_posts?last_activity_at=lt.${encodeURIComponent(postCutoff)}&select=id,photo_urls,file_attachments`);
    let removedPosts = 0;
    if (Array.isArray(expired) && expired.length) {
      const allPaths = expired.flatMap(p => [...(p.photo_urls || []), ...(p.file_attachments || [])].map(u => (u.path || u)).filter(x => typeof x === 'string'));
      if (allPaths.length) await supabaseStorageRemove('forum', allPaths);
      for (const p of expired) await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(p.id)}`, 'delete');
      removedPosts = expired.length;
    }

    // Pass 2: files attached to still-active posts, but the file itself is
    // past its own 1-month clock — strip just the file_attachments entry
    // and remove the object from Storage, leaving the rest of the post
    // (text, photos, replies) intact. Photos are exempt — they follow the
    // post's own 4-month activity clock, handled in Pass 1 above.
    const activePosts = await supabaseRequest(`forum_posts?last_activity_at=gte.${encodeURIComponent(postCutoff)}&select=id,file_attachments`);
    const withFiles = (Array.isArray(activePosts) ? activePosts : []).filter(p => Array.isArray(p.file_attachments) && p.file_attachments.length);
    let removedFiles = 0;
    for (const post of withFiles) {
      const keep = [], drop = [];
      for (const f of (post.file_attachments || [])) (new Date(f.uploaded_at).toISOString() < fileCutoff ? drop : keep).push(f);
      if (!drop.length) continue;
      const dropPaths = drop.map(f => f.path).filter(Boolean);
      if (dropPaths.length) await supabaseStorageRemove('forum', dropPaths);
      await supabaseRequest(`forum_posts?id=eq.${encodeURIComponent(post.id)}`, 'patch', { file_attachments: keep });
      removedFiles += drop.length;
    }

    return { result: 'success', removed: removedPosts, removedFiles };
  },

  // Fired client-side when a teacher uses Print/Export on a lesson plan
  // (that action never round-trips through the server otherwise, so this
  // is the one lesson-plan system-post hook that lives in the client rather
  // than inside saveLessonPlan/bulkImportLessonPlans).
  async logLessonPlanExport([callerId, planSummary]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const s = planSummary || {};
    _createSystemForumPost(callerId, `🖨️ Lesson plan exported/printed: ${_forumLessonPlanSummary(s)}`, { action: 'exported', lesson_plan_id: s.id || null });
    return { result: 'success' };
  },

  // ── LESSON CURRICULA ─────────────────────────────────────────────────────
  // The lecture-by-lecture breakdown of a chapter (class+version+subject+
  // chapter -> [{lecture_number, topic}]), used to power the Lecture picker
  // in the Lesson Plan form. Unlike lesson_plans (fork on any non-owner
  // edit), a curriculum row can be edited in place by ANY teacher while
  // is_editable=true — the whole point is collaborative refinement of a
  // shared syllabus breakdown. Only once it's marked not-editable (locked
  // by whoever set that) does a non-owner's edit fork into their own copy,
  // same mechanic as lesson_plans just gated on the flag instead of
  // ownership. Multiple curricula can exist for the same class+version+
  // subject+chapter (e.g. one locked "official" one plus teachers' own
  // variants) — the client shows a picker when more than one matches.

  async getLessonCurricula([callerId, filters]) {
    if (!callerId) return { error: 'Not signed in.' };
    const f = filters || {};
    let path = 'lesson_curricula?select=*';
    if (f.class_name) path += `&class_name=eq.${encodeURIComponent(f.class_name)}`;
    if (f.version) path += `&version=eq.${encodeURIComponent(f.version)}`;
    if (f.subject) path += `&subject=eq.${encodeURIComponent(f.subject)}`;
    if (f.chapter) path += `&chapter=eq.${encodeURIComponent(f.chapter)}`;
    path += '&order=created_at.asc';
    const rows = await supabaseRequest(path);
    if (rows?.error) return { error: rows.details || rows.error };
    return { result: 'success', curricula: Array.isArray(rows) ? rows : [] };
  },

  async saveLessonCurriculum([callerId, id, payload]) {
    if (!callerId) return { result: 'error', message: 'Not signed in.' };
    const p = payload || {};
    if (!p.class_name || !p.subject || !p.chapter) {
      return { result: 'error', message: 'Class, Subject, and Chapter are required.' };
    }
    const row = {
      class_name: p.class_name, subject: p.subject, version: p.version || null,
      chapter: (await _chapterNames()).name(p.class_name, p.subject, p.version, p.chapter), lectures: p.lectures || [], is_editable: p.is_editable !== false,
      updated_at: new Date().toISOString(),
    };

    if (!id) {
      const created = await supabaseRequest('lesson_curricula', 'post', { ...row, created_by: callerId });
      if (created?.error) return { result: 'error', message: created.details || created.error };
      return { result: 'success', curriculum: created[0], forked: false };
    }

    const existingRows = await supabaseRequest(`lesson_curricula?id=eq.${encodeURIComponent(id)}&select=id,created_by,is_editable`);
    if (existingRows?.error) return { result: 'error', message: existingRows.details || existingRows.error };
    const existing = Array.isArray(existingRows) && existingRows[0];
    if (!existing) return { result: 'error', message: 'Curriculum entry not found.' };

    if (existing.is_editable || existing.created_by === callerId) {
      const updated = await supabaseRequest(`lesson_curricula?id=eq.${encodeURIComponent(id)}`, 'patch', row);
      if (updated?.error) return { result: 'error', message: updated.details || updated.error };
      return { result: 'success', curriculum: updated[0], forked: false };
    }

    // Locked by someone else — fork into a new row instead of editing
    // theirs. Starts not-editable-by-others (only the forker owns it) until
    // they choose to open it up.
    const forked = await supabaseRequest('lesson_curricula', 'post', {
      ...row, is_editable: false, created_by: callerId, forked_from_id: id,
    });
    if (forked?.error) return { result: 'error', message: forked.details || forked.error };
    return { result: 'success', curriculum: forked[0], forked: true };
  },

  async deleteLessonCurriculum([callerId, id]) {
    if (!callerId || !id) return { result: 'error', message: 'Missing id.' };
    const rows = await supabaseRequest(`lesson_curricula?id=eq.${encodeURIComponent(id)}&select=created_by`);
    if (rows?.error) return { result: 'error', message: rows.details || rows.error };
    const row = Array.isArray(rows) && rows[0];
    if (!row) return { result: 'error', message: 'Curriculum entry not found.' };
    if (row.created_by !== callerId && !(await _isCordOrAdmin(callerId))) {
      return { result: 'error', message: 'Only the author (or an Admin) can delete this.' };
    }
    const deleted = await supabaseRequest(`lesson_curricula?id=eq.${encodeURIComponent(id)}`, 'delete');
    if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    return { result: 'success' };
  },

  // ── LESSON PLAN FAVORITES ────────────────────────────────────────────────
  // Bookmarks a lesson plan or curriculum entry (someone else's shared item,
  // or the caller's own) into the caller's personal "quick access" list —
  // independent of ownership, so a teacher can build up a working set of
  // useful plans/breakdowns without forking or copying anything.

  async toggleLessonFavorite([callerId, itemType, itemId, favorited]) {
    if (!callerId || !itemType || !itemId) return { result: 'error', message: 'Missing parameters.' };
    if (favorited) {
      const created = await supabaseRequest('lesson_favorites?on_conflict=user_id,item_type,item_id', 'post', {
        user_id: callerId, item_type: itemType, item_id: itemId,
      });
      if (created?.error) return { result: 'error', message: created.details || created.error };
    } else {
      const deleted = await supabaseRequest(`lesson_favorites?user_id=eq.${encodeURIComponent(callerId)}&item_type=eq.${encodeURIComponent(itemType)}&item_id=eq.${encodeURIComponent(itemId)}`, 'delete');
      if (deleted?.error) return { result: 'error', message: deleted.details || deleted.error };
    }
    return { result: 'success' };
  },

  async getMyLessonFavorites([callerId]) {
    if (!callerId) return { error: 'Not signed in.' };
    const favRows = await supabaseRequest(`lesson_favorites?user_id=eq.${encodeURIComponent(callerId)}&select=item_type,item_id&order=created_at.desc`);
    if (favRows?.error) return { error: favRows.details || favRows.error };
    const favs = Array.isArray(favRows) ? favRows : [];
    const planIds = favs.filter(f => f.item_type === 'lesson_plan').map(f => f.item_id);
    const curriculumIds = favs.filter(f => f.item_type === 'curriculum').map(f => f.item_id);

    const [plans, curricula] = await Promise.all([
      planIds.length
        ? supabaseRequest(`lesson_plans?id=in.(${planIds.join(',')})&select=id,class_name,subject,version,chapter,lesson_number,topic,is_shared,created_by,updated_at`)
        : Promise.resolve([]),
      curriculumIds.length
        ? supabaseRequest(`lesson_curricula?id=in.(${curriculumIds.join(',')})&select=*`)
        : Promise.resolve([]),
    ]);
    if (plans?.error) return { error: plans.details || plans.error };
    if (curricula?.error) return { error: curricula.details || curricula.error };
    await _addPlanOwnerNames(Array.isArray(plans) ? plans : []);
    return { result: 'success', plans: Array.isArray(plans) ? plans : [], curricula: Array.isArray(curricula) ? curricula : [] };
  },

  // ── LEGACY COMPAT ─────────────────────────────────────────────────────────────
  // getInitialDashboardData was used by old shim before role-specific views were added

  async getInitialDashboardData([role, userEmail]) {
    if (['Teacher', 'Staff'].includes(role)) {
      return { html: null, initialData: await handlers.getMyProfile([userEmail]) };
    }
    return {
      html: null,
      initialData: await handlers.getAllStaffData([role === 'Principal' || role === 'VP', true])
    };
  }
};

// ─── Route entry point ────────────────────────────────────────────────────────

// ── Who may call what ───────────────────────────────────────────────────────
// Every function needs a signed-in staff member except the two that do the signing in.
const PUBLIC_FNS = new Set(['attemptLogin', 'loginAndGetProfile', 'getLoginTheme', 'requestPasswordOtp', 'resetPasswordWithOtp', 'getPublicAdjustments', 'getDayRoutine']);
const ACCOUNT_MANAGERS = ['Admin', 'HR', 'VP'];
const _hasAdminRole = v => String(v || '').split(',').some(r => r.trim() === 'Admin');

// Admin passes every check. The lists follow who is shown the matching screen:
// Staff Registry = HR, Principal, VP; grading grid = Principal, VP; committee management = HR, VP.
const REGISTRY_ROLES = ['HR', 'Principal', 'VP'];
const GRADING_ROLES = ['Principal', 'VP'];
const PERSONNEL_ROLES = ['HR', 'VP', 'Principal', 'Cord'];
const COMMITTEE_MANAGERS = ['HR', 'VP'];
const COMMITTEE_OVERSEERS = ['HR', 'VP', 'Principal'];
const _inCommittee = (members, id) => (Array.isArray(members) ? members : []).some(m => m && String(m.user_id) === id);
async function _committeeMembers(id) {
  if (!/^\d+$/.test(String(id))) return null;
  const rows = await supabaseRequest(`committee_groups?id=eq.${encodeURIComponent(id)}&select=members_list`);
  if (!Array.isArray(rows) || !rows[0]) return null;
  return Array.isArray(rows[0].members_list) ? rows[0].members_list : [];
}
async function _maySetStaffCategories(session) {
  if (session.has(['HR', 'VP', 'Accounts Admin'])) return true;
  if (await _hrGrant(session, 'categories')) return true;
  const rows = await supabaseRequest('system_settings?key=in.(module_visibility,user_module_permissions)&select=key,value');
  const map = {};
  if (Array.isArray(rows)) rows.forEach(r => { map[r.key] = r.value; });
  const roles = (map.module_visibility || {}).payroll_admin;
  if (Array.isArray(roles) && session.has(roles)) return true;
  if (await _roleAllows(session.roles, 'payroll_admin', 'edit')) return true;
  const grant = ((map.user_module_permissions || {})[session.id] || {}).payroll_admin;
  return !!(grant && grant.edit);
}

// Everything a Principal with no working role may NOT do in the routine and lesson plan screens.
const _OVERSEER_BLOCKED = new Set([
  'publishRoutineImport', 'setRoutineSeason', 'submitClassAdjustment', 'removeClassAdjustment', 'clearTeacherAdjustments', 'resetAdjustmentDay', 'setPermanentAdjust', 'stopPermanentAdjust', 'runDailyRoutineSetup', 'savePostponement', 'removePostponement',
  'postClubNotice', 'deleteClubNotice', 'sendCommitteeMessage', 'saveAbsence', 'removeAbsence', 'publishExamRoutine', 'removeExamRoutine', 'saveRoomInvigilators',
  'saveLessonPlan', 'deleteLessonPlan', 'deleteLessonPlansBulk', 'bulkImportLessonPlans', 'reassignLessonPlanOwner',
  'cleanupLessonPlanReferenceNumbers', 'translateLessonPlanBatch', 'generateLessonPlanDraft', 'saveLessonCurriculum', 'deleteLessonCurriculum',
]);

async function _execRefusal(fn, args, session) {
  // Role Access belongs to the Super Admin alone, even against another Admin.
  if (_SUPER_ONLY.has(fn) && !isSuperAdmin(session.id)) return 'Only the Super Admin can change role access.';
  if (fn === 'updateSystemSettings' && !isSuperAdmin(session.id) && Object.keys((args && args[0]) || {}).some(k => k === 'role_permissions' || k === 'custom_roles' || k === 'gemini_agent_users')) return 'Only the Super Admin can change role access.';
  if (session.isAdmin) return null;
  if (_HR_ONLY.has(fn)) return 'Only an Admin can manage the HR committee.';
  if (_HR_ADMIN_READ.has(fn) || _HR_ADMIN_WRITE.has(fn)) {
    const write = _HR_ADMIN_WRITE.has(fn);
    return session.has(['HR']) || await _hrGrant(session, 'recruitment', write ? 'edit' : 'view') ? null : (write ? 'You can look at HR Admin but not change it.' : 'HR Admin is for the HR role and HR committee members.');
  }
  if (_OVERSEER_BLOCKED.has(fn) && _isOverseerRoles(session.roles)) return _READ_ONLY;
  const targetIsAdmin = async id => { const r = await rolesOf(String(id || '')); return !!(r && r.includes('Admin')); };
  // Staff accounts: the HR, VP and Admin roles, or an HR committee member given this area (View = read, Edit = change).
  const mgr = async (need = 'edit') => session.has(ACCOUNT_MANAGERS) || await _hrGrant(session, 'accounts', need);
  const noManager = 'Only Admin, HR or VP can manage staff accounts.';
  const noAdmin = 'Only an Admin can change an Admin account or give the Admin role.';
  switch (fn) {
    case 'saveAppUser': {
      if (!(await mgr())) return noManager;
      const d = args[0] || {};
      return _hasAdminRole(d.role) || await targetIsAdmin(d.user_id) ? noAdmin : null;
    }
    case 'bulkCreateUsersFromProfiles': {
      if (!(await mgr())) return noManager;
      for (const p of Array.isArray(args[0]) ? args[0] : []) if (_hasAdminRole(p.role) || await targetIsAdmin(p.teacher_id)) return noAdmin;
      return null;
    }
    case 'deleteAppUser':
    case 'updateAppUserPassword':
      if (!(await mgr())) return noManager;
      return await targetIsAdmin(args[0]) ? noAdmin : null;
    case 'updateAppUserRole':
      if (!(await mgr())) return noManager;
      return _hasAdminRole(args[1]) || await targetIsAdmin(args[0]) ? noAdmin : null;
    case 'saveAppUserFull': {
      if (!(await mgr())) return noManager;
      const d = args[1] || {};
      return _hasAdminRole(d.role) || await targetIsAdmin(args[0]) || await targetIsAdmin(d.user_id) ? noAdmin : null;
    }
    case 'changeMyPassword':
      return String(args[0]) === session.id ? null : 'You can only change your own password here.';
    case 'savePersonalProfile': {
      const tid = String((args[0] || {}).teacher_id || '');
      if (tid === session.id) return null;
      if (!session.has(['HR', 'VP', 'Principal', 'Cord']) && !(await _hrGrant(session, 'personnel'))) return 'You can only edit your own profile.';
      return await targetIsAdmin(tid) ? noAdmin : null;
    }
    case 'uploadPhoto':
    case 'uploadPhotoToDrive': {
      const tid = String(args[2] || '');
      if (!/^[\w.-]+$/.test(tid) || String(args[1]) !== `photo_${tid}.jpg`) return 'That photo cannot be saved.';
      if (tid === session.id) return null;
      if (!session.has(['HR', 'VP', 'Principal', 'Cord']) && !(await _hrGrant(session, 'personnel'))) return 'You can only change your own photo.';
      return await targetIsAdmin(tid) ? noAdmin : null;
    }
    case 'updateSystemSettings': {
      const keys = Object.keys(args[0] || {});
      if (session.has(['Admission Admin']) && keys.length === 1 && keys[0] === 'user_module_permissions') return null;
      return 'Only an Admin can change portal settings.';
    }

    // ── ACR, marks, personnel records ──
    case 'getTeacherAcr':
    case 'saveYearlyAcr':
      return session.has(GRADING_ROLES) ? null : 'Only the Principal or VP can see or give ACR marks.';
    case 'getTeacherTraceReport':
    case 'getCourseMarks':
    case 'getBonusPenalty':
      return session.has(REGISTRY_ROLES) || await _hrGrant(session, 'registry', 'view') ? null : 'Only HR, the Principal or VP can see ACR records.';
    case 'saveCourseMark':
    case 'deleteCourseMark':
    case 'saveBonusPenalty':
    case 'deleteBonusPenalty':
    case 'toggleEvaluatable':
      return session.has(REGISTRY_ROLES) || await _hrGrant(session, 'registry') ? null : 'Only HR, the Principal or VP can change ACR records.';
    case 'updateMarks':
    case 'saveCommitteeEval':
    case 'getInitialDashboardData':
      return 'Only an Admin can do this.';
    case 'getStaffDetails':
    case 'getMyProfileSections':
      return String(args[0] || '') === session.id || session.has(PERSONNEL_ROLES) || await _hrGrant(session, 'personnel', 'view') ? null : 'You can only open your own personnel record.';
    case 'getProfilesWithoutUsers':
    case 'previewRenameTeacherIdImpact':
      return (await mgr('view')) ? null : noManager;
    case 'saveStaffCategoryGroup':
    case 'deleteStaffCategoryGroup':
    case 'saveStaffCategorySubgroup':
    case 'deleteStaffCategorySubgroup':
    case 'saveDesignationCategoryMap':
    case 'applyDesignationCategoryMapToAllStaff':
      return await _maySetStaffCategories(session) ? null : 'You are not allowed to change staff categories.';

    // ── Committees ──
    case 'createCommittee':
    case 'deleteCommittee':
    case 'archiveCommittee':
    case 'unarchiveCommittee':
      return session.has(COMMITTEE_MANAGERS) || await _hrGrant(session, 'committees') ? null : 'Only Admin, HR or VP can manage committees.';
    case 'updateCommittee':
    case 'closeCommitteeActivity': {
      if (session.has(COMMITTEE_MANAGERS) || await _hrGrant(session, 'committees')) return null;
      const members = await _committeeMembers(args[0]);
      return members && members[0] && String(members[0].user_id) === session.id ? null : "Only the committee's chairman, Admin, HR or VP can do this.";
    }
    case 'getCommitteeChat':
    case 'sendCommitteeMessage':
    case 'updateMemberAliases':
    case 'deleteLastOwnMessage': {
      if (session.has(COMMITTEE_OVERSEERS) || await _hrGrant(session, 'committees', 'view')) return null;
      return _inCommittee(await _committeeMembers(args[0]), session.id) ? null : 'This chat is only for members of the committee.';
    }
    case 'saveCommitteeEvalNew': {
      const d = args[0] || {};
      const members = await _committeeMembers(d.committee_id);
      const target = String(d.evaluated_id || '');
      if (!_inCommittee(members, session.id) || !_inCommittee(members, target) || target === session.id) return 'You can only evaluate other members of your own committee.';
      const marks = Number(d.marks);
      if (!['member', 'chairman'].includes(d.evaluator_role) || !(marks >= 0 && marks <= 5)) return 'That evaluation cannot be saved.';
      return null;
    }

    // ── Notifications: only your own ──
    case 'markNotificationRead':
    case 'markInventoryNotificationRead': {
      const table = fn === 'markNotificationRead' ? 'notifications' : 'inventory_notifications';
      const path = `${table}?id=eq.${encodeURIComponent(args[0])}&select=user_id`;
      const rows = fn === 'markNotificationRead' ? await supabaseRequest(path) : await _invReq(path);
      return Array.isArray(rows) && rows[0] && String(rows[0].user_id) === session.id ? null : 'That notification is not yours.';
    }
    default:
      return null;
  }
}

// What a non-Admin gets back from two shared lists, minus the parts that are not theirs to read.
function _forCaller(fn, result, session) {
  if (session.isAdmin || !Array.isArray(result)) return result;
  if (fn === 'getAllStaffData' && !session.has(REGISTRY_ROLES) && !_hrSees(session, 'registry')) {
    return result.map(({ yearly_acr, ...rest }) => rest);
  }
  if (fn === 'getUserCommittees' && !session.has(COMMITTEE_OVERSEERS) && !_hrSees(session, 'committees')) {
    return result.map(g => {
      if (_inCommittee(g.members_list, session.id)) return g;
      const { chat_messages, member_aliases, ...rest } = g;
      return rest;
    });
  }
  return result;
}

// Which argument of each function says who is calling. The browser fills these in, so for anyone
// but an Admin they are overwritten with the id from the signed token (Admin keeps theirs: View as user).
// A new function that takes the caller's id as an argument must be added here.
const CALLER_ARG = {
  getChatUploadUrl: 0,
  getLiveClasses: 0, getLiveReport: 0, getLiveClassStudents: 0, getTeacherCards: 0, saveTeacherCard: 0,
  hrSaveCircular: 0, feedApi: 0, getCommitteeActivity: 0, getMyHrAreas: 0, getHrCommittee: 0, saveHrCommitteeMember: 0, removeHrCommitteeMember: 0, pullHrCommitteeMembers: 0,
  getColleagueProfile: 0, saveColleagueCareer: 0, getCareerEditHistory: 0, saveProfilePublicFields: 0, getCalendarEvents: 0, exportCalendarEvents: 0, listCalendarManage: 0, saveAbsence: 0, getDutyOptions: 0, removeAbsence: 0, getWorkingDays: 0, getAdjustmentSeen: 0, getDayOff: 0, countClassesInRange: 0, previewExamRoutine: 0, saveRoomInvigilators: 0, getExamTeacherList: 0, listExamCommittee: 0, addExamCommitteeMember: 0, removeExamCommitteeMember: 0, pullExamCommitteeFromCommittees: 0, getExamAccess: 0, publishExamRoutine: 0, getExamRoutine: 0, removeExamRoutine: 0, getMyExamDuties: 0, savePostponement: 0, listPostponements: 0, removePostponement: 0, saveCalendarEvent: 0,
  deleteCalendarEvent: 0, importCalendarEventsExcel: 0, syncGoogleHolidays: 0, getAiModelSettings: 0, saveAiModelSettings: 0, saveAiProviderKey: 0,
  translateLessonPlanBatch: 0, generateLessonPlanDraft: 0, getAiGenerationLog: 0, deleteLastOwnMessage: 1, getMyNotifications: 0,
  markAllNotificationsRead: 0, updateLastActive: 0, getProfileCompletionList: 0, getStudentMessageThreads: 0, getStudentMessageThread: 0,
  createDiaryEntry: 0, updateDiaryEntry: 0, getDiaryEntries: 0, deleteDiaryEntry: 0, getStudentForScan: 0, getStudentByNfcUid: 0,
  getStudentDiaryHistory: 0, getStudentForIdCardScan: 0, bindNfcToStudent: 0, findTeacherForCard: 0, listIdCardAdmins: 0, addIdCardAdmin: 0, removeIdCardAdmin: 0,
  pullIdCardAdminsFromCommittees: 0, listDiaryCommittees: 0, createDiaryCommittee: 0, updateDiaryCommittee: 0, deleteDiaryCommittee: 0,
  listDiaryCommitteeMembers: 0, saveDiaryCommitteeMember: 0, setDiaryCommitteeSorter: 0, removeDiaryCommitteeMember: 0, listCommitteeActivityLog: 0,
  listDiaryCommitteeSubtypes: 0, saveDiaryCommitteeSubtype: 0, deleteDiaryCommitteeSubtype: 0, listAssignmentRules: 0, saveAssignmentRule: 0,
  deleteAssignmentRule: 0, suggestHandlersForCase: 0, getIncomingCommitteeCases: 0, triageCase: 0, referCase: 0, closeCase: 0,
  getCaseReferralTrail: 0, getCaseDetail: 0, getMyCommitteeCases: 0, addDiaryEntryReply: 0, getDiaryEntryReplies: 0, sendDirectMessage: 0,
  getConversation: 0, getMyDmInbox: 0, markDmRead: 0, countUnreadDms: 0, getMessagingOverview: 0, deleteDirectMessage: 1, publishRoutineImport: 0,
  exportRoutineRows: 0, getMyRoutineSections: 0, setRoutineSeason: 0, submitClassAdjustment: 1, removeClassAdjustment: 1, clearTeacherAdjustments: 1, resetAdjustmentDay: 1, getPermanentAdjust: 1, setPermanentAdjust: 1, stopPermanentAdjust: 1, runDailyRoutineSetup: 1, getMyTabDataAccess: 0, getTabDataForUser: 0, getMyClassAssignments: 0,
  getMyClassRoster: 0, listClubs: 0, saveClubBranch: 0, deleteClubBranch: 0, setClubSelfAssignLock: 0, createClub: 0, updateClub: 0, deleteClub: 0,
  assignClubTeacher: 0, removeClubTeacher: 0, getMyClubTeacherClubs: 0, listAllClubsBasic: 0, listClubNotices: 0, postClubNotice: 0,
  deleteClubNotice: 0, getClubRoster: 0, assignStudentToClub: 0, removeStudentFromClub: 0, getMyClassTodayAttendance: 0,
  setMyClassStudentAttendance: 0, setMyClassBulkAttendance: 0, revertMyClassStudentAttendance: 0, setMyClassAllPresent: 0,
  getMyClassAttendanceReport: 0, applyClassTeacherSync: 0, pullStaffSheet: 0, getMyClassTabTable: 0, getStudentDetail: 0, getMyHolderStock: 0,
  getMyDistributionHistory: 0, getAssignedHolders: 0, createDistribution: 0, getMyInventoryNotifications: 0, getLessonPlans: 0,
  getLessonPlanOwners: 0, reassignLessonPlanOwner: 0, getLessonPlanDuplicates: 0, getLessonPlan: 0, getLessonPlanFieldOptions: 0,
  getLessonPlanFilterOptions: 0, cleanupLessonPlanReferenceNumbers: 0, getChapterOptions: 0, matchChapterNames: 0, saveLessonPlan: 0, deleteLessonPlan: 0,
  deleteLessonPlansBulk: 0, bulkImportLessonPlans: 0, getForumFileUploadUrl: 0, searchStudentsForAudience: 0, getClassSectionOptions: 0,
  uploadForumPhoto: 0, createForumPost: 0, editForumPost: 0, deleteForumPost: 0, pinForumPost: 0, getForumPosts: 0, getPersonCard: 0,
  getMySubjects: 0, getForumUnread: 0, createForumReply: 0, editForumReply: 0, deleteForumReply: 0, toggleForumReaction: 0, logLessonPlanExport: 0,
  getLessonCurricula: 0, saveLessonCurriculum: 0, deleteLessonCurriculum: 0, toggleLessonFavorite: 0, getMyLessonFavorites: 0,
};

async function _asCaller(fn, args, session) {
  // Being online is only ever one's own: an Admin using View-as must not mark the other person online.
  if (fn === 'updateLastActive') { args[0] = session.id; return; }
  if (Object.prototype.hasOwnProperty.call(CALLER_ARG, fn)) {
    const i = CALLER_ARG[fn];
    if (!session.isAdmin || args[i] == null || args[i] === '') args[i] = session.id;
    return;
  }
  if (session.isAdmin) return;
  if (fn === 'getAllStaffData') {
    args[1] = true; // the full-record form of this list is Admin only
  } else if (fn === 'saveCommitteeEvalNew') {
    const d = args[0];
    args[0] = { committee_id: d.committee_id, evaluated_id: d.evaluated_id, evaluated_by_id: session.id, evaluator_role: d.evaluator_role, marks: Number(d.marks) };
  } else if (fn === 'updateCommittee') {
    const d = args[1] || {}, out = {};
    for (const k of ['committee_name', 'sub_committee', 'members_list', 'description', 'date_of_creation']) if (k in d) out[k] = d[k];
    args[1] = out;
  } else if (fn === 'getMyProfile') {
    args[0] = session.email || '-';
    args[1] = session.id;
  } else if (fn === 'sendCommitteeMessage') {
    args[1] = { ...(args[1] || {}), user_id: session.id };
    const rows = await supabaseRequest(`users_profile?teacher_id=eq.${encodeURIComponent(session.id)}&select=full_name`);
    args[3] = (Array.isArray(rows) && rows[0] && rows[0].full_name) || session.id;
  }
}

// An account row never leaves the server with its password on it.
function _withoutPasswords(value) {
  if (Array.isArray(value)) return value.map(_withoutPasswords);
  if (value && typeof value === 'object' && value.constructor === Object) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === 'password' && 'user_id' in value && ('role' in value || 'email' in value)) continue;
      out[k] = _withoutPasswords(v);
    }
    return out;
  }
  return value;
}

export async function POST(request) {
  try {
    const { fn, args } = await request.json();
    const handler = handlers[fn];
    if (!handler) {
      return NextResponse.json({ error: `Unknown function: ${fn}` }, { status: 400 });
    }
    const list = args || [];
    let session = null, setup = null;
    if (!PUBLIC_FNS.has(fn)) {
      try { session = await sessionFrom(request); } catch (e) { console.error('[staff-session]', e.message); return unavailable(); }
      if (!session) return signInRequired();
      try { setup = await decide(session, 'exec', fn, list); } catch (e) { console.error('[setup-access]', e.message); return unavailable(); }
      if (setup && setup !== 'grant') return forbidden(setup.deny);
      const refused = setup === 'grant' ? null : await _execRefusal(fn, list, session);
      if (refused) return forbidden(refused);
      await _asCaller(fn, list, session);
    }
    let result = setup === 'grant' ? await runGranted(() => handler(list)) : await handler(list);
    if (session && (fn === 'getAllStaffData' || fn === 'getUserCommittees') && !session._hr) session._hr = await _hrAreasOf(session.id);
    if (session) result = _forCaller(fn, result, session);
    if (PUBLIC_FNS.has(fn) && result && result.success && result.user_id) {
      result = { ...result, session: await issueToken(result.user_id) };
    }
    return NextResponse.json(_withoutPasswords(result ?? null));
  } catch (err) {
    console.error('[api/exec]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// ─── Daily cron: tomorrow's diary reminders + tomorrow's birthdays ─────────
// Runs once a day (see vercel.json, "0 12 * * *" = 6pm Bangladesh time) and
// sends each affected student ONE digest notification listing every diary
// entry (in practice always 'homework', the only type with a due_date) due
// the next calendar day — not a reminder per entry, one combined message per
// student. Same audience -> student_ids resolution createDiaryEntry already
// does at creation time, just re-run here against tomorrow's date instead of
// trusting a snapshot (a class's roster can change between creation and the
// reminder firing).
//
// Part 20: the same invocation also notifies each class teacher of their own
// students' birthdays tomorrow — folded into this existing daily run rather
// than a new route file + new cron schedule, since the alternative would
// mean duplicating _getClassTeacherAssignments()'s large sheet/DB-merge logic
// into a second file (a real drift risk for a big stateful function, unlike
// this codebase's usual duplicated *small* leaf helpers).
async function _runBirthdayDigest(tomorrow) {
  const students = await _sbStudent('students_data?select=student_id,student_name,class,section,date_of_birth');
  const md = tomorrow.slice(5); // 'MM-DD'
  const matches = (Array.isArray(students) ? students : []).filter(s => s.date_of_birth && s.date_of_birth.slice(5) === md);
  if (!matches.length) return { birthdays: 0, teachers_notified: 0 };

  const assignments = await _getClassTeacherAssignments();
  const teacherFor = (cls, sec) => {
    const hit = assignments.find(a => a.resolvedUserId &&
      (CLASS_TEACHER_NAME_TO_STUDENT_CLASS[a.className] || a.className) === cls &&
      (CLASS_TEACHER_SECTION_ALIASES[a.section] || a.section) === sec);
    return hit ? hit.resolvedUserId : null;
  };

  const byTeacher = new Map();
  matches.forEach(s => {
    const teacherId = teacherFor(s.class, s.section);
    if (!teacherId) return;
    if (!byTeacher.has(teacherId)) byTeacher.set(teacherId, []);
    byTeacher.get(teacherId).push(s);
  });

  let notified = 0;
  for (const [teacherId, kids] of byTeacher) {
    const names = kids.map(k => `${k.student_name} (${k.class}${k.section ? '/' + k.section : ''})`);
    await _forumNotify([teacherId], {
      type: 'calendar_birthday',
      title: `${kids.length === 1 ? "A student's birthday" : kids.length + ' students\' birthdays'} tomorrow`,
      message: names.join('\n'),
      data: { date: tomorrow, student_ids: kids.map(k => k.student_id) },
    });
    notified++;
  }
  return { birthdays: matches.length, teachers_notified: notified };
}

export async function GET(req) {
  const auth = req.headers.get('authorization');
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ result: 'error', message: 'Unauthorized' }, { status: 401 });
  }
  try {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const rows = await supabaseRequest(`student_diary_entries?due_date=eq.${encodeURIComponent(tomorrow)}&entry_type=neq.counselling&select=*`);
    if (!Array.isArray(rows)) return NextResponse.json({ result: 'error', message: rows?.error || 'Query failed' }, { status: 500 });

    const entriesByStudent = new Map();
    for (const entry of rows) {
      const a = entry.audience || {};
      let ids = Array.isArray(a.student_ids) ? a.student_ids.map(String) : [];
      if (a.mode !== 'students' && a.class) {
        let path = `students_data?select=student_id&class=eq.${encodeURIComponent(a.class)}`;
        if (a.section) path += `&section=eq.${encodeURIComponent(a.section)}`;
        const students = await _sbStudent(path);
        ids = (Array.isArray(students) ? students : []).map(s => String(s.student_id));
      }
      ids.forEach(id => {
        if (!entriesByStudent.has(id)) entriesByStudent.set(id, []);
        entriesByStudent.get(id).push(entry);
      });
    }

    let notified = 0;
    for (const [studentId, entries] of entriesByStudent) {
      const lines = entries.map(e => {
        const label = DIARY_LABELS[e.entry_type] || e.entry_type;
        const preview = e.message.length > 80 ? e.message.slice(0, 80) + '…' : e.message;
        return `${label}${e.subject ? ' — ' + e.subject : ''}: ${preview}`;
      });
      await _forumNotify(['student:' + studentId], {
        type: 'diary_reminder',
        title: `${entries.length} ${entries.length === 1 ? 'diary entry is' : 'diary entries are'} due tomorrow`,
        message: lines.join('\n'),
        data: { due_date: tomorrow, entry_ids: entries.map(e => e.id) },
      });
      notified++;
    }

    const birthdayResult = await _runBirthdayDigest(tomorrow).catch(err => {
      console.error('[api/exec cron birthday-digest]', err);
      return { birthdays: 0, teachers_notified: 0, error: err.message };
    });

    return NextResponse.json({
      result: 'success', due_date: tomorrow, entries: rows.length, students_notified: notified,
      ...birthdayResult,
    });
  } catch (err) {
    console.error('[api/exec cron diary-reminders]', err);
    return NextResponse.json({ result: 'error', message: err.message }, { status: 500 });
  }
}
