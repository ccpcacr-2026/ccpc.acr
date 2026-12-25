// Applicant accounts for HR circulars: a mobile number and a password, made once after an SMS code. After that the applicant
// signs in with the password (no SMS, no cost) and sees all their applications and activity on one dashboard.
// Passwords are kept only as salted scrypt hashes. A sign-in is a signed token (phone.expiry.passwordVersion.mac); a new
// password changes the version, which signs the old devices out.
import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';
import { supabaseRequest } from './supabase.js';
import { sendApplicantCode, checkApplicantCode } from './hr-otp.mjs';
import { normalizePhone } from './sms.mjs';
import { TEACHER_TEMPLATE, validateAnswers } from './hr-form.mjs';
import { signedUrls, imagePaths, saveImage } from './hr-files.mjs';
import { paymentsFor } from './hr-pay.mjs';
import { getGateway, payable } from './sslcommerz.mjs';

const enc = encodeURIComponent;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
const key = () => process.env.SUPABASE_SERVICE_KEY || '';
const mac = s => createHmac('sha256', key()).update('applicant:' + s).digest('base64url');
const fails = globalThis.__hrLoginFails || (globalThis.__hrLoginFails = new Map()); // phone -> { n, until }

export function hashPassword(pw) {
  const salt = randomBytes(16);
  return 's1$' + salt.toString('hex') + '$' + scryptSync(String(pw), salt, 64).toString('hex');
}
export function checkPassword(pw, stored) {
  const [v, salt, hash] = String(stored || '').split('$');
  if (v !== 's1' || !salt || !hash) return false;
  const a = scryptSync(String(pw), Buffer.from(salt, 'hex'), 64), b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
const pwOk = pw => typeof pw === 'string' && pw.length >= 6 && pw.length <= 64;
const version = row => String(Date.parse(row.pw_changed_at) || 0);

export function issueSession(row, remember) {
  const exp = Date.now() + (remember ? 30 * 864e5 : 12 * 3600e3);
  const body = `${row.phone}.${exp}.${version(row)}`;
  return body + '.' + mac(body);
}

async function accountOf(phone) {
  const rows = await supabaseRequest(`hr_applicants?phone=eq.${enc(phone)}&select=*&limit=1`);
  return (Array.isArray(rows) && rows[0]) || null;
}

// The account a token belongs to, or null (forged, expired, or the password was changed since).
export async function sessionOf(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 4) return null;
  const body = parts.slice(0, 3).join('.');
  const a = Buffer.from(mac(body)), b = Buffer.from(parts[3]);
  if (a.length !== b.length || !timingSafeEqual(a, b) || Date.now() > Number(parts[1])) return null;
  const row = await accountOf(parts[0]);
  return row && version(row) === parts[2] ? row : null;
}

const who = row => ({ phone: row.phone, name: row.name });

// ── the applicant's saved profile ─────────────────────────────────────────
// The college's "Profile (for teacher)" details, kept once. profile = { "<field id>": { label, type, value } }.
// It fills every application form (by field id, or the same wording) and is updated from each application sent.
export const PROFILE_FIELDS = TEACHER_TEMPLATE.filter(f => f.id !== 'declaration');
const hasValue = (f, v) => (f.type === 'table' ? Array.isArray(v) && v.some(r => r && Object.values(r).some(x => String(x || '').trim())) : v !== '' && v != null && v !== false);
export function mergeProfile(existing, fields, data, replaceIds = []) {
  const out = { ...(existing && typeof existing === 'object' ? existing : {}) };
  for (const id of replaceIds) delete out[id];
  for (const f of fields || []) {
    if (f.type === 'heading' || f.type === 'checkbox' || f.id === 'declaration') continue;
    const v = data && data[f.id];
    if (hasValue(f, v)) out[f.id] = { label: f.label, type: f.type, value: v };
  }
  return out;
}
// Every picture named in these answers must be one this applicant uploaded (their number is the folder).
export const ownsFiles = (phone, fields, data) => imagePaths(fields, data).every(p => p.startsWith(phone + '/'));
export { saveImage };
const valuesOf = profile => Object.fromEntries(Object.entries(profile || {}).map(([k, e]) => [k, e && e.value]));
const profileScore = profile => {
  const req = PROFILE_FIELDS.filter(f => f.required);
  return { done: req.filter(f => profile && profile[f.id] && hasValue(f, profile[f.id].value)).length, total: req.length };
};
const bad = message => ({ ok: false, message });

function locked(phone) {
  const f = fails.get(phone);
  return f && f.until > Date.now();
}
function failed(phone) {
  const f = fails.get(phone) || { n: 0, until: 0 };
  f.n = f.until && f.until < Date.now() ? 1 : f.n + 1;
  if (f.n >= 5) { f.until = Date.now() + 15 * 60e3; f.n = 0; }
  fails.set(phone, f);
}

const STATUS = { submitted: 'Received', shortlisted: 'Shortlisted', interview: 'Called for interview', selected: 'Selected', rejected: 'Not selected' };
export const statusText = s => STATUS[s] || s;

export async function addEvent(applicationId, kind, text) {
  try { await supabaseRequest('hr_application_events', 'post', { application_id: applicationId, kind, text: String(text).slice(0, 300) }); } catch { /* the history is a convenience */ }
}

async function dashboard(row) {
  const apps = await supabaseRequest(`hr_applications?phone=eq.${enc(row.phone)}&select=id,circular_id,status,ref_no,created_at,updated_at,payment_state&order=created_at.desc`);
  const mine = Array.isArray(apps) ? apps : [];
  const ids = mine.map(a => a.id), cids = [...new Set(mine.map(a => a.circular_id))];
  const [circ, events, open] = await Promise.all([
    cids.length ? supabaseRequest(`hr_circulars?id=in.(${cids.join(',')})&select=id,title,post_name,deadline,status,fee`) : [],
    ids.length ? supabaseRequest(`hr_application_events?application_id=in.(${ids.join(',')})&order=at.desc&limit=80&select=application_id,at,kind,text`) : [],
    supabaseRequest('hr_circulars?status=eq.open&order=created_at.desc&limit=50&select=id,title,post_name,description,deadline,fee'),
  ]);
  const appOf = Object.fromEntries(mine.map(a => [a.circular_id, a]));
  const [pays, gate] = await Promise.all([paymentsFor(ids).catch(() => ({})), getGateway().catch(() => ({}))]);
  const byId = Object.fromEntries((Array.isArray(circ) ? circ : []).map(c => [c.id, c]));
  const t = today();
  const isOpen = c => c && c.status === 'open' && (!c.deadline || t <= c.deadline);
  const title = a => { const c = byId[a.circular_id]; return c ? (c.post_name || c.title) : 'Circular'; };
  return {
    ok: true, me: who(row), since: row.created_at,
    applications: mine.map(a => ({ id: a.id, circular_id: a.circular_id, title: title(a), circular: (byId[a.circular_id] || {}).title || '', ref: a.ref_no, status: a.status, status_text: statusText(a.status), applied: a.created_at, updated: a.updated_at, deadline: (byId[a.circular_id] || {}).deadline || null, payment_state: a.payment_state, amount: payable(Number((byId[a.circular_id] || {}).fee) || 0, gate), payment: pays[a.id] ? { status: pays[a.id].status, tran_id: pays[a.id].tran_id, paid_at: pays[a.id].paid_at, bank_tran_id: pays[a.id].bank_tran_id } : null, can_edit: a.status === 'submitted' && isOpen(byId[a.circular_id]) })),
    activity: [
      ...(Array.isArray(events) ? events : []).map(e => ({ at: e.at, text: e.text, title: title(mine.find(a => a.id === e.application_id) || {}) })),
      { at: row.created_at, text: 'You created your applicant account.', title: '' },
    ].sort((x, y) => (x.at < y.at ? 1 : -1)),
    profile: profileScore(row.profile),
    // every circular that is open to apply for, with what this person has done on it
    circulars: (Array.isArray(open) ? open : []).filter(c => !c.deadline || t <= c.deadline).map(c => ({ id: c.id, title: c.title, post: c.post_name, about: String(c.description || '').slice(0, 240), deadline: c.deadline, fee: Number(c.fee) > 0 ? payable(Number(c.fee), gate) : 0, applied: appOf[c.id] ? { status: appOf[c.id].status, text: statusText(appOf[c.id].status), ref: appOf[c.id].ref_no } : null })),
  };
}

// Everything the applicant account page and the circular page can ask (POST /hr-apply).
export async function handleAccount(b) {
  const action = String(b.action || '');
  const phone = normalizePhone(b.phone);
  if (action === 'me' || action === 'dashboard' || action === 'change_password' || action === 'profile' || action === 'profile_save' || action === 'upload') {
    const row = await sessionOf(b.token);
    if (!row) return { ok: false, again: true, message: 'Please sign in again.' };
    if (action === 'me') return { ok: true, ...who(row) };
    if (action === 'dashboard') return dashboard(row);
    if (action === 'profile') { const data = valuesOf(row.profile); return { ok: true, fields: PROFILE_FIELDS, data, files: await signedUrls(imagePaths(PROFILE_FIELDS, data)) }; }
    if (action === 'upload') return saveImage(row.phone, String(b.kind || ''), b.data).then(async r => (r.ok ? { ok: true, path: r.path, files: await signedUrls([r.path]) } : r));
    if (action === 'profile_save') {
      // Saving the profile is lenient: nothing is required here, only what is filled in must be valid.
      const lenient = PROFILE_FIELDS.map(f => ({ ...f, required: false }));
      const v = validateAnswers(lenient, b.answers);
      if (v.error) return bad(v.error);
      if (!ownsFiles(row.phone, PROFILE_FIELDS, v.data)) return bad('Please upload the picture again.');
      const profile = mergeProfile(row.profile, PROFILE_FIELDS, v.data, PROFILE_FIELDS.map(f => f.id));
      const patch = { profile };
      const nm = String(v.data.applicant_name || '').trim();
      if (nm.length >= 2) patch.name = nm.slice(0, 80);
      const u = await supabaseRequest(`hr_applicants?phone=eq.${enc(row.phone)}`, 'patch', patch);
      if (!u || u.error) return bad('Could not save. Please try again.');
      return { ok: true, score: profileScore(profile), name: patch.name || row.name };
    }
    if (!checkPassword(b.current, row.password_hash)) return bad('Your current password is not right.');
    if (!pwOk(b.password)) return bad('The new password must be 6 to 64 characters.');
    const now = new Date().toISOString();
    const u = await supabaseRequest(`hr_applicants?phone=eq.${enc(row.phone)}`, 'patch', { password_hash: hashPassword(b.password), pw_changed_at: now });
    if (!u || u.error) return bad('Could not save. Please try again.');
    return { ok: true, token: issueSession({ phone: row.phone, pw_changed_at: now }, !!b.remember), message: 'Password changed.' };
  }
  if (action === 'open') {
    // The posts open for applications, shown on the welcome page before anyone signs in (the same facts the circular links already show).
    const [open, gate] = await Promise.all([
      supabaseRequest('hr_circulars?status=eq.open&order=created_at.desc&limit=30&select=id,title,post_name,description,deadline,fee'),
      getGateway().catch(() => ({})),
    ]);
    const t = today();
    return { ok: true, circulars: (Array.isArray(open) ? open : []).filter(c => !c.deadline || t <= c.deadline).map(c => ({ id: c.id, title: c.title, post: c.post_name, about: String(c.description || '').slice(0, 160), deadline: c.deadline, fee: Number(c.fee) > 0 ? payable(Number(c.fee), gate) : 0 })) };
  }
  if (!phone) return bad('Enter a valid mobile number, like 01XXXXXXXXX.');
  const row = await accountOf(phone);

  if (action === 'status') return { ok: true, exists: !!row };

  if (action === 'send_code') {
    const reset = b.purpose === 'reset';
    if (reset && !row) return bad('There is no account for this number. Create one instead.');
    if (!reset && row) return bad('This number already has an account. Sign in with your password.');
    return sendApplicantCode('account', phone, 'Applicant account');
  }

  if (action === 'login') {
    if (!row) return bad('There is no account for this number yet.');
    if (locked(phone)) return bad('Too many wrong passwords. Please wait 15 minutes, or reset your password with an SMS code.');
    if (!checkPassword(b.password, row.password_hash)) { failed(phone); return bad('That password is not right.'); }
    fails.delete(phone);
    supabaseRequest(`hr_applicants?phone=eq.${enc(phone)}`, 'patch', { last_login_at: new Date().toISOString() }).catch(() => {});
    return { ok: true, token: issueSession(row, !!b.remember), ...who(row) };
  }

  if (action === 'register' || action === 'reset') {
    if (action === 'register' && row) return bad('This number already has an account. Sign in with your password.');
    if (action === 'reset' && !row) return bad('There is no account for this number.');
    const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (action === 'register' && name.length < 2) return bad('Enter your full name.');
    if (!pwOk(b.password)) return bad('The password must be 6 to 64 characters.');
    const code = checkApplicantCode('account', phone, b.otp);
    if (!code.ok) return code;
    const now = new Date().toISOString();
    if (action === 'register') {
      const u = await supabaseRequest('hr_applicants', 'post', { phone, name, password_hash: hashPassword(b.password), pw_changed_at: now, last_login_at: now });
      if (!u || u.error) return bad('Could not create the account. Please try again.');
      return { ok: true, token: issueSession({ phone, pw_changed_at: now }, !!b.remember), phone, name };
    }
    const u = await supabaseRequest(`hr_applicants?phone=eq.${enc(phone)}`, 'patch', { password_hash: hashPassword(b.password), pw_changed_at: now, last_login_at: now });
    if (!u || u.error) return bad('Could not save. Please try again.');
    fails.delete(phone);
    return { ok: true, token: issueSession({ phone, pw_changed_at: now }, !!b.remember), phone, name: row.name };
  }
  return bad('Bad request.');
}
