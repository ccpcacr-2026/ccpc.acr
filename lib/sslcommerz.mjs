// SSLCommerz (v4) for the HR application fee. Settings live in system_settings key "payment_gateway" (server side only; the store
// password is never sent to a browser). Sandbox and live use the same calls on different hosts.
//   session: POST {host}/gwprocess/v4/api.php  -> { status, GatewayPageURL, sessionkey, failedreason }
import { supabaseRequest } from './supabase.js';

export const HOSTS = { sandbox: 'https://sandbox.sslcommerz.com', live: 'https://securepay.sslcommerz.com' };
export const baseUrl = () => String(process.env.PUBLIC_BASE_URL || 'https://ccpc.getinstigen.com').replace(/\/+$/, '');
export const DEFAULTS = { enabled: false, mode: 'sandbox', storeId: '', storePasswd: '', productName: 'Job application fee', supportPhone: '', methods: '', chargePercent: 0, refundText: 'The application fee is not refundable.' };

export async function getGateway() {
  const rows = await supabaseRequest('system_settings?key=eq.payment_gateway&select=value');
  let v = Array.isArray(rows) && rows[0] ? rows[0].value : {};
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = {}; } }
  return { ...DEFAULTS, ...(v && typeof v === 'object' ? v : {}) };
}

export async function saveGateway(value) {
  return supabaseRequest('system_settings?on_conflict=key', 'post', [{ key: 'payment_gateway', value }]);
}

// What the Super Admin sent -> what is stored. A blank password keeps the saved one. Returns { value } or { error }.
export function cleanGatewayInput(d, old) {
  d = d && typeof d === 'object' ? d : {};
  const out = { ...DEFAULTS, ...old };
  out.mode = d.mode === 'live' ? 'live' : 'sandbox';
  const storeId = String(d.storeId == null ? out.storeId : d.storeId).trim();
  if (storeId && !/^[A-Za-z0-9_.@-]{3,80}$/.test(storeId)) return { error: 'The Store ID has letters, numbers and - _ . @ only.' };
  out.storeId = storeId;
  const pw = String(d.storePasswd || '').trim();
  if (pw) {
    if (!/^[\x21-\x7e]{4,120}$/.test(pw)) return { error: 'The Store Password looks wrong (4 to 120 characters, no spaces).' };
    out.storePasswd = pw;
  }
  out.productName = String(d.productName == null ? out.productName : d.productName).trim().slice(0, 60) || DEFAULTS.productName;
  out.supportPhone = String(d.supportPhone == null ? out.supportPhone : d.supportPhone).trim().slice(0, 30);
  const methods = String(d.methods == null ? out.methods : d.methods).replace(/\s+/g, '');
  if (methods && !/^[A-Za-z0-9_,]{2,300}$/.test(methods)) return { error: 'Payment method codes are letters and numbers separated by commas.' };
  out.methods = methods;
  const pct = Number(d.chargePercent == null ? out.chargePercent : d.chargePercent);
  out.chargePercent = Number.isFinite(pct) ? Math.min(10, Math.max(0, Math.round(pct * 100) / 100)) : 0;
  out.refundText = String(d.refundText == null ? out.refundText : d.refundText).trim().slice(0, 500);
  out.enabled = !!d.enabled;
  if (out.enabled && (!out.storeId || !out.storePasswd)) return { error: 'Enter the Store ID and the Store Password before switching payments on.' };
  return { value: out };
}

// The screen's copy of the settings: everything except the password.
export const publicView = g => ({
  enabled: !!g.enabled, mode: g.mode, storeId: g.storeId, passwordSet: !!g.storePasswd, passwordHint: g.storePasswd ? '•••• •••• ' + g.storePasswd.slice(-2) : '',
  productName: g.productName, supportPhone: g.supportPhone, methods: g.methods, chargePercent: g.chargePercent, refundText: g.refundText,
});

export const money = n => (Math.round(Number(n) * 100) / 100).toFixed(2);
// The amount the applicant pays for a fee, with the gateway charge added when the Super Admin chose that.
export const payable = (fee, g) => Number(fee) > 0 ? Math.round(Number(fee) * (1 + (Number(g.chargePercent) || 0) / 100) * 100) / 100 : 0;

export const returnUrls = () => ({
  success: baseUrl() + '/hr-apply/pay/success', fail: baseUrl() + '/hr-apply/pay/fail', cancel: baseUrl() + '/hr-apply/pay/cancel', ipn: baseUrl() + '/hr-apply/pay/ipn',
});

export function sessionBody(g, o) {
  const u = returnUrls();
  const b = {
    store_id: g.storeId, store_passwd: g.storePasswd, total_amount: money(o.amount), currency: 'BDT', tran_id: o.tranId,
    success_url: u.success, fail_url: u.fail, cancel_url: u.cancel, ipn_url: u.ipn,
    cus_name: String(o.name || 'Applicant').slice(0, 50), cus_email: String(o.email || 'noreply@ccpc.edu.bd').slice(0, 50), cus_add1: String(o.address || 'Chattogram').slice(0, 50),
    cus_city: 'Chattogram', cus_postcode: '4000', cus_country: 'Bangladesh', cus_phone: String(o.phone || '01700000000').slice(0, 20),
    shipping_method: 'NO', num_of_item: '1', product_name: String(o.productName || g.productName).slice(0, 100), product_category: 'Recruitment', product_profile: 'non-physical-goods',
    value_a: String(o.valueA || ''),
  };
  if (g.methods) b.multi_card_name = g.methods;
  return b;
}

// Opens a payment session. Returns { ok, url, sessionKey } or { ok: false, error }.
export async function openSession(g, o) {
  if (!g.storeId || !g.storePasswd) return { ok: false, error: 'The store ID and password are not set yet.' };
  const body = new URLSearchParams(sessionBody(g, o));
  try {
    const res = await fetch(HOSTS[g.mode === 'live' ? 'live' : 'sandbox'] + '/gwprocess/v4/api.php', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(20000) });
    const text = await res.text();
    let j = null;
    try { j = JSON.parse(text); } catch { /* not JSON */ }
    if (!res.ok || !j) return { ok: false, error: `SSLCommerz answered ${res.status} and the reply was not understood.` };
    if (String(j.status).toUpperCase() !== 'SUCCESS' || !j.GatewayPageURL) return { ok: false, error: String(j.failedreason || 'SSLCommerz did not open a payment page.').slice(0, 300) };
    return { ok: true, url: j.GatewayPageURL, sessionKey: j.sessionkey || '' };
  } catch (e) {
    return { ok: false, error: 'Could not reach SSLCommerz.' };
  }
}
