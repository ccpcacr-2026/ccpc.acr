// Application fee payments by SSLCommerz. Every way a payment can be confirmed ends in settle(), and settle() is safe to repeat:
//   - the applicant's browser coming back to the success address,
//   - SSLCommerz's own server call (IPN), which arrives even if the applicant closed the page,
//   - a re-check of a payment that is still pending (checkPayment: the sweeper and the "Check my payment" button).
// The browser is never believed. A payment counts as paid only when SSLCommerz's Order Validation API says VALID for that val_id AND the
// transaction id and the amount match what we stored before sending the applicant to the gateway.
import { randomBytes, createHash } from 'node:crypto';
import { supabaseRequest } from './supabase.js';
import { getGateway, HOSTS, payable, money, openSession } from './sslcommerz.mjs';
import { addEvent } from './hr-account.mjs';

const enc = encodeURIComponent;
export const newTranId = () => ('HR' + Date.now().toString(36) + randomBytes(4).toString('hex')).toUpperCase();
const md5 = s => createHash('md5').update(s).digest('hex');
const hostOf = g => HOSTS[g.mode === 'live' ? 'live' : 'sandbox'];

// IPN signature: md5 of the fields named in verify_key (sorted, name=value joined by &) plus md5 of the store password.
export function verifySign(f, storePasswd) {
  if (!f || !f.verify_sign || !f.verify_key) return false;
  const data = {};
  for (const k of String(f.verify_key).split(',')) data[k] = f[k] == null ? '' : f[k];
  data.store_passwd = md5(String(storePasswd || ''));
  const str = Object.keys(data).sort().map(k => `${k}=${data[k]}`).join('&');
  return md5(str) === f.verify_sign;
}

// ── storage (the database), replaceable in tests ─────────────────────────
const first = r => (Array.isArray(r) && r[0]) || null;
export const dbStore = {
  async log(e) { try { await supabaseRequest('hr_payment_log', 'post', { tran_id: String(e.tranId || ''), kind: String(e.kind || ''), ip: String(e.ip || ''), payload: e.payload || {}, note: String(e.note || '').slice(0, 300) }); } catch { /* the log must never stop a payment */ } },
  async payment(tranId) { return first(await supabaseRequest(`hr_payments?tran_id=eq.${enc(tranId)}&select=*&limit=1`)); },
  async paidFor(applicationId) { return first(await supabaseRequest(`hr_payments?application_id=eq.${enc(applicationId)}&status=eq.paid&select=*&limit=1`)); },
  // Only one caller can move a payment to paid: the update is filtered on "not paid yet", and val_id is unique.
  async markPaid(id, fields) {
    const r = await supabaseRequest(`hr_payments?id=eq.${enc(id)}&status=neq.paid`, 'patch', { ...fields, status: 'paid' });
    return Array.isArray(r) ? r : [];
  },
  async markDuplicate(id, fields) { await supabaseRequest(`hr_payments?id=eq.${enc(id)}&status=neq.paid`, 'patch', { ...fields, status: 'duplicate' }); },
  async setStatus(id, status, extra = {}) { const r = await supabaseRequest(`hr_payments?id=eq.${enc(id)}&status=in.(created,pending,failed,cancelled,expired)`, 'patch', { status, last_checked_at: new Date().toISOString(), ...extra }); return Array.isArray(r) ? r : []; },
  async touch(id, extra = {}) { await supabaseRequest(`hr_payments?id=eq.${enc(id)}`, 'patch', { last_checked_at: new Date().toISOString(), ...extra }); },
  async applicationPaid(applicationId) { await supabaseRequest(`hr_applications?id=eq.${enc(applicationId)}&payment_state=neq.paid`, 'patch', { payment_state: 'paid', updated_at: new Date().toISOString() }); },
  async event(applicationId, text) { await addEvent(applicationId, 'payment', text); },
};

// ── asking SSLCommerz ────────────────────────────────────────────────────
async function getJson(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    const text = await res.text();
    if (res.status >= 500) return { ok: false, unreachable: true, error: 'The payment gateway is not answering (' + res.status + ').' };
    let j = null;
    try { j = JSON.parse(text); } catch { /* not JSON */ }
    return j ? { ok: true, data: j } : { ok: false, error: 'The gateway reply was not understood.' };
  } catch { return { ok: false, unreachable: true, error: 'Could not reach the payment gateway.' }; }
}

// Order Validation API: is this val_id a real, completed payment?
export async function validateWithGateway(valId) {
  const g = await getGateway();
  if (!g.storeId || !g.storePasswd) return { ok: false, error: 'The payment gateway is not set up.' };
  return getJson(`${hostOf(g)}/validator/api/validationserverAPI.php?val_id=${enc(valId)}&store_id=${enc(g.storeId)}&store_passwd=${enc(g.storePasswd)}&format=json`);
}

// Transaction query by our own transaction id: what does SSLCommerz know about this payment attempt?
export async function queryByTranId(tranId) {
  const g = await getGateway();
  if (!g.storeId || !g.storePasswd) return { ok: false, error: 'The payment gateway is not set up.' };
  const r = await getJson(`${hostOf(g)}/validator/api/merchantTransIDvalidationAPI.php?tran_id=${enc(tranId)}&store_id=${enc(g.storeId)}&store_passwd=${enc(g.storePasswd)}&format=json`);
  if (!r.ok) return r;
  const list = Array.isArray(r.data.element) ? r.data.element : [];
  return { ok: true, found: Number(r.data.no_of_trans_found) || list.length, elements: list };
}

const GOOD = new Set(['VALID', 'VALIDATED']);
const num = v => Number(String(v == null ? '' : v).replace(/,/g, ''));

// ── the one place a payment becomes paid ─────────────────────────────────
export function makeSettler({ store = dbStore, validate = validateWithGateway } = {}) {
  return async function settle({ tranId, valId, source, payload, ip, signOk }) {
    await store.log({ tranId, kind: source, ip, payload, note: signOk === false ? 'signature did not match' : '' });
    const p = tranId ? await store.payment(String(tranId)) : null;
    if (!p) return { ok: false, reason: 'unknown' };
    if (p.status === 'paid' || p.status === 'refunded') return { ok: true, already: true, payment: p };
    if (!valId) return { ok: false, reason: 'no_val_id', payment: p };
    const v = await validate(String(valId));
    if (!v.ok) { await store.touch(p.id); return { ok: false, reason: v.unreachable ? 'unreachable' : 'invalid', error: v.error, payment: p }; }
    const d = v.data || {};
    if (!GOOD.has(String(d.status || '').toUpperCase())) {
      await store.log({ tranId, kind: 'validate', payload: d, note: 'not valid: ' + d.status });
      await store.touch(p.id);
      return { ok: false, reason: 'not_valid', status: d.status, payment: p };
    }
    // what SSLCommerz says was paid must be exactly what we asked for
    const cur = String(d.currency_type || d.currency || 'BDT').toUpperCase();
    if (String(d.tran_id) !== p.tran_id || cur !== (p.currency || 'BDT') || Math.abs(num(d.currency_amount != null && cur !== 'BDT' ? d.currency_amount : d.amount) - num(p.amount)) > 0.009) {
      await store.log({ tranId, kind: 'mismatch', payload: d, note: `expected ${p.tran_id} ${p.currency} ${p.amount}` });
      return { ok: false, reason: 'mismatch', payment: p };
    }
    // a payment the gateway flags as risky is held until someone looks at it
    if (String(d.risk_level) === '1') {
      await store.log({ tranId, kind: 'hold', payload: d, note: 'risk level 1' });
      await store.touch(p.id, { risk_level: '1', raw: d });
      return { ok: false, reason: 'hold', payment: p };
    }
    const fields = { val_id: String(valId), bank_tran_id: d.bank_tran_id || null, card_type: d.card_type || null, card_brand: d.card_brand || null, risk_level: d.risk_level == null ? null : String(d.risk_level), source, raw: d, paid_at: new Date().toISOString(), last_checked_at: new Date().toISOString() };
    const other = await store.paidFor(p.application_id);
    if (other && other.id !== p.id) { await store.markDuplicate(p.id, fields); await store.log({ tranId, kind: 'duplicate', payload: d, note: 'application already paid by ' + other.tran_id }); return { ok: true, duplicate: true, payment: p }; }
    const rows = await store.markPaid(p.id, fields);
    if (!rows.length) return { ok: true, already: true, payment: p }; // another path settled it a moment earlier
    await store.applicationPaid(p.application_id);
    await store.event(p.application_id, `Application fee BDT ${money(p.amount)} paid. Transaction ${p.tran_id}.`);
    return { ok: true, paid: true, payment: rows[0] };
  };
}
export const settle = makeSettler();

// ── re-checking a payment that is still open ─────────────────────────────
export function makeChecker({ store = dbStore, query = queryByTranId, settleFn = settle, now = () => Date.now() } = {}) {
  return async function checkPayment(p) {
    if (!p || ['paid', 'refunded', 'duplicate'].includes(p.status)) return { ok: true, status: p && p.status };
    const q = await query(p.tran_id);
    if (!q.ok) return { ok: false, status: p.status, unreachable: !!q.unreachable };
    const good = q.elements.find(e => GOOD.has(String(e.status || '').toUpperCase()) && e.val_id);
    if (good) { const r = await settleFn({ tranId: p.tran_id, valId: good.val_id, source: 'check', payload: good }); return { ok: true, status: r.paid || r.already ? 'paid' : p.status, result: r }; }
    const states = q.elements.map(e => String(e.status || '').toUpperCase());
    if (states.length && states.every(s => ['FAILED', 'CANCELLED', 'EXPIRED', 'UNATTEMPTED'].includes(s))) {
      const st = states.includes('CANCELLED') ? 'cancelled' : 'failed';
      await store.setStatus(p.id, st);
      return { ok: true, status: st };
    }
    // SSLCommerz has no record at all and it has been a while: the applicant never reached the payment page
    if (!q.found && now() - Date.parse(p.created_at) > 60 * 60e3) { await store.setStatus(p.id, 'expired'); return { ok: true, status: 'expired' }; }
    await store.touch(p.id);
    return { ok: true, status: p.status };
  };
}
export const checkPayment = makeChecker();

// ── starting a payment ───────────────────────────────────────────────────
// application: a row of hr_applications that is waiting for payment. The amount comes from the circular's fee, never from the browser.
export async function startPayment({ account, circular, application }) {
  const g = await getGateway();
  if (!g.enabled) return { ok: false, message: 'Online payment is not open yet. Please try again later.' };
  const fee = Number(circular.fee) || 0;
  if (fee <= 0) return { ok: false, message: 'This application has no fee to pay.' };
  if (application.payment_state === 'paid') return { ok: false, message: 'The fee for this application is already paid.' };
  const amount = payable(fee, g);
  const tranId = newTranId();
  const made = await supabaseRequest('hr_payments', 'post', { application_id: application.id, circular_id: circular.id, phone: account.phone, tran_id: tranId, amount, currency: 'BDT', mode: g.mode, status: 'created' });
  const row = first(made);
  if (!row) return { ok: false, message: 'Could not start the payment. Please try again.' };
  const s = await openSession(g, { tranId, amount, name: account.name, phone: account.phone, productName: g.productName, valueA: application.id });
  await dbStore.log({ tranId, kind: 'session', payload: { amount, ok: s.ok, error: s.error || '' } });
  if (!s.ok) { await dbStore.setStatus(row.id, 'failed', { raw: { error: s.error } }); return { ok: false, message: 'The payment page could not be opened. Please try again in a moment.' }; }
  await supabaseRequest(`hr_payments?id=eq.${enc(row.id)}`, 'patch', { status: 'pending', session_key: s.sessionKey || null });
  return { ok: true, url: s.url, amount };
}

// The latest attempts for some applications, for the dashboard and HR.
export async function paymentsFor(applicationIds) {
  if (!applicationIds.length) return {};
  const rows = await supabaseRequest(`hr_payments?application_id=in.(${applicationIds.map(enc).join(',')})&select=application_id,tran_id,amount,status,bank_tran_id,card_brand,paid_at,created_at&order=created_at.desc`);
  const out = {};
  for (const r of Array.isArray(rows) ? rows : []) { const k = r.application_id; if (!out[k] || (r.status === 'paid' && out[k].status !== 'paid')) out[k] = r; }
  return out;
}

// ── never miss a payment: look again at every payment that is still open ──────────────────────────────────────
// The IPN and the browser return normally settle a payment in seconds. This is the safety net behind them: a background check (see
// lib/pay-sweeper.mjs) and the "Check now" button ask SSLCommerz about every attempt that has not ended, young ones often and old ones rarely.
const OPEN = ['created', 'pending'];
const ENDED_RECENT = ['failed', 'cancelled', 'expired'];

// When is a payment attempt due for another look?
export function dueForCheck(p, now = Date.now()) {
  const age = now - Date.parse(p.created_at);
  const last = p.last_checked_at ? Date.parse(p.last_checked_at) : 0;
  if (!(age >= 0) || age > 7 * 864e5) return false;
  if (OPEN.includes(p.status)) {
    const gap = age < 15 * 60e3 ? 90e3 : age < 2 * 3600e3 ? 10 * 60e3 : age < 24 * 3600e3 ? 60 * 60e3 : 6 * 3600e3;
    return now - last >= gap;
  }
  // an attempt that ended as failed, cancelled or expired is looked at again for a day, in case the gateway only settled it later
  if (ENDED_RECENT.includes(p.status)) return age < 24 * 3600e3 && now - last >= 30 * 60e3;
  return false;
}

export async function sweepPayments({ limit = 25, force = false, checker = checkPayment, now = Date.now() } = {}) {
  const g = await getGateway().catch(() => null);
  if (!g || !g.storeId || !g.storePasswd) return { ok: false, checked: 0, message: 'The payment gateway is not set up.' };
  const since = new Date(now - 7 * 864e5).toISOString();
  const rows = await supabaseRequest(`hr_payments?status=in.(created,pending,failed,cancelled,expired)&mode=eq.${enc(g.mode)}&created_at=gte.${enc(since)}&order=created_at.asc&limit=400&select=*`);
  const list = (Array.isArray(rows) ? rows : []).filter(p => (force ? now - Date.parse(p.created_at) < 7 * 864e5 : dueForCheck(p, now))).slice(0, limit);
  const out = { ok: true, checked: 0, paid: 0, unreachable: 0, still: 0 };
  for (const p of list) {
    try {
      const r = await checker(p);
      out.checked++;
      if (r.unreachable) out.unreachable++;
      else if (r.status === 'paid') out.paid++;
      else out.still++;
    } catch (e) { console.error('[pay sweep]', p.tran_id, e && e.message); }
  }
  return out;
}

// ── the report for the Super Admin ───────────────────────────────────────────────────────────────────────────
export async function paymentReport(fromIso, toIso) {
  const range = `created_at=gte.${enc(fromIso)}&created_at=lt.${enc(toIso)}`;
  const rows = await supabaseRequest(`hr_payments?${range}&order=created_at.desc&limit=2000&select=*`);
  const pays = Array.isArray(rows) ? rows : [];
  const appIds = [...new Set(pays.map(p => p.application_id))].slice(0, 400), cIds = [...new Set(pays.map(p => p.circular_id))].slice(0, 100), phones = [...new Set(pays.map(p => p.phone))].slice(0, 400);
  const [apps, circs, accts, logs, seen] = await Promise.all([
    appIds.length ? supabaseRequest(`hr_applications?id=in.(${appIds.map(enc).join(',')})&select=id,ref_no,payment_state`) : [],
    cIds.length ? supabaseRequest(`hr_circulars?id=in.(${cIds.map(enc).join(',')})&select=id,title,post_name`) : [],
    phones.length ? supabaseRequest(`hr_applicants?phone=in.(${phones.map(enc).join(',')})&select=phone,name`) : [],
    supabaseRequest(`hr_payment_log?kind=in.(mismatch,hold,duplicate)&at=gte.${enc(fromIso)}&at=lt.${enc(toIso)}&order=at.desc&limit=60&select=at,tran_id,kind,note`),
    supabaseRequest(`hr_payment_log?kind=in.(ipn,success)&at=gte.${enc(fromIso)}&at=lt.${enc(toIso)}&limit=1500&select=tran_id`),
  ]);
  const by = (list, k) => Object.fromEntries((Array.isArray(list) ? list : []).map(x => [x[k], x]));
  const appBy = by(apps, 'id'), circBy = by(circs, 'id'), nameBy = by(accts, 'phone');
  const sum = list => ({ count: list.length, amount: Math.round(list.reduce((n, p) => n + Number(p.amount || 0), 0) * 100) / 100 });
  const of = s => pays.filter(p => p.status === s);
  const known = new Set(pays.map(p => p.tran_id));
  // a callback that arrived for a transaction we have no record of
  const unknown = [...new Set((Array.isArray(seen) ? seen : []).map(r => r.tran_id).filter(t => t && !known.has(t)))].slice(0, 30);
  const now = Date.now();
  const waiting = pays.filter(p => OPEN.includes(p.status) && now - Date.parse(p.created_at) > 20 * 60e3);
  return {
    totals: { paid: sum(of('paid')), pending: sum(pays.filter(p => OPEN.includes(p.status))), failed: sum(of('failed')), cancelled: sum(of('cancelled')), expired: sum(of('expired')), duplicate: sum(of('duplicate')), refunded: sum(of('refunded')) },
    attention: {
      waiting: waiting.map(p => ({ tran_id: p.tran_id, amount: p.amount, created_at: p.created_at, phone: p.phone })),
      duplicates: of('duplicate').map(p => ({ tran_id: p.tran_id, amount: p.amount, phone: p.phone, bank_tran_id: p.bank_tran_id })),
      events: (Array.isArray(logs) ? logs : []).map(l => ({ at: l.at, tran_id: l.tran_id, kind: l.kind, note: l.note })),
      unknown,
      // paid in the payment record but the application is not marked paid (should never happen)
      unsettled: pays.filter(p => p.status === 'paid' && appBy[p.application_id] && appBy[p.application_id].payment_state !== 'paid').map(p => p.tran_id),
    },
    rows: pays.slice(0, 300).map(p => ({ id: p.id, tran_id: p.tran_id, amount: p.amount, status: p.status, mode: p.mode, created_at: p.created_at, paid_at: p.paid_at, bank_tran_id: p.bank_tran_id, card_brand: p.card_brand, source: p.source, phone: p.phone, name: (nameBy[p.phone] || {}).name || '', ref: (appBy[p.application_id] || {}).ref_no || '', circular: (circBy[p.circular_id] || {}).post_name || (circBy[p.circular_id] || {}).title || '' })),
    truncated: pays.length >= 2000,
  };
}
