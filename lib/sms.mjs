// SMS sending for the whole portal: password reset codes, applicant codes, notices.
// One gateway, set once by the Super Admin (Administration > SMS Gateway). It is stored where Admission already keeps it
// (admission.admission_settings, key sms_settings), so Admission's own SMS keeps working from the same setting.
//   { url, method, headers, bodyTemplate, messageTemplate, resetTemplate, phoneFormat }
// url, headers and bodyTemplate may hold {phone}, {message} and {otp}.

const URL_ = () => process.env.SUPABASE_URL;
const KEY = () => process.env.SUPABASE_SERVICE_KEY;

async function rest(path, method = 'GET', body = null, schema = 'admission') {
  const res = await fetch(`${URL_()}/rest/v1/${path}`, {
    method, cache: 'no-store',
    headers: {
      apikey: KEY(), Authorization: `Bearer ${KEY()}`, 'Content-Type': 'application/json',
      Prefer: method === 'GET' ? 'return=representation' : schema === 'admission' ? 'return=minimal,resolution=merge-duplicates' : 'return=minimal',
      'Accept-Profile': schema, 'Content-Profile': schema,
    },
    body: body == null ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`sms settings ${method} -> ${res.status}`);
  return text ? JSON.parse(text) : [];
}

// How many SMS parts a text uses: 160 characters in one part (153 each when split), or 70 (67) when it has Bangla or other symbols.
export function smsParts(text) {
  const s = String(text == null ? '' : text), n = [...s].length;
  if (!n) return 1;
  const plain = /^[\x00-\x7F]*$/.test(s);
  const [one, many] = plain ? [160, 153] : [70, 67];
  return n <= one ? 1 : Math.ceil(n / many);
}

async function logSms(extra, phone, message, ok, error) {
  try {
    await rest('sms_log', 'POST', { purpose: String((extra && extra.purpose) || '').slice(0, 60), phone: String(phone || '').replace(/[^\d]/g, ''), user_id: String((extra && extra.who && extra.who.id) || '').slice(0, 60), user_name: String((extra && extra.who && extra.who.name) || '').slice(0, 120), designation: String((extra && extra.who && extra.who.designation) || '').slice(0, 120), chars: [...String(message || '')].length, parts: smsParts(message), ok: !!ok, error: ok ? '' : String(error || '').slice(0, 300) }, 'teacher_staff');
  } catch (e) { console.error('[sms] history not saved', e.message); } // the message is already sent; a missing table must not break sending
}

export const DEFAULT_RESET_TEXT = 'Your CCPC OTP is {otp}. It works for 10 minutes. Do not share it with anyone.';

export async function getSmsSettings() {
  const rows = await rest('admission_settings?key=eq.sms_settings&select=value');
  const v = rows[0] && rows[0].value;
  return v && typeof v === 'object' ? v : {};
}

export async function saveSmsSettings(value) {
  await rest('admission_settings?on_conflict=key', 'POST', { key: 'sms_settings', value });
}

// 01XXXXXXXXX, 8801XXXXXXXXX and +8801XXXXXXXXX all mean the same mobile; the gateway gets the form it wants.
export function normalizePhone(raw, format = 'local') {
  let d = String(raw == null ? '' : raw).replace(/[^\d]/g, '');
  if (d.startsWith('880')) d = d.slice(2);
  if (!/^01[3-9]\d{8}$/.test(d)) return null;
  return format === 'intl' ? '88' + d : d;
}
export const maskPhone = p => { const d = String(p || '').replace(/[^\d]/g, ''); return d.length < 6 ? '' : d.slice(0, 3) + '•'.repeat(d.length - 5) + d.slice(-2); };

const fill = (text, vars, enc) => String(text).replace(/\{(phone|otp|message)\}/g, (_, k) => (enc ? enc(vars[k] == null ? '' : vars[k]) : (vars[k] == null ? '' : vars[k])));

// Sends one SMS through the saved gateway. Returns { ok: true } or { ok: false, error }.
export async function sendSms(phone, message, extra = {}) {
  let s;
  try { s = await getSmsSettings(); } catch (e) { return { ok: false, error: 'The SMS settings could not be read.' }; }
  if (!s.url) return { ok: false, error: 'SMS is not set up yet.', notConfigured: true };
  const to = normalizePhone(phone, s.phoneFormat === 'intl' ? 'intl' : 'local');
  if (!to) return { ok: false, error: 'That is not a valid mobile number.' };
  if (/YOUR_API_KEY|YOUR_SENDER_ID/.test(s.url)) return { ok: false, error: 'The SMS address still has YOUR_API_KEY / YOUR_SENDER_ID. Put the real values in Administration → SMS Gateway.' };
  const vars = { phone: to, message, otp: extra.otp || '' };
  const method = String(s.method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
  const headers = { ...(s.headers && typeof s.headers === 'object' ? s.headers : {}) };
  let body;
  if (method === 'POST' && s.bodyTemplate) {
    const jsonSafe = v => JSON.stringify(String(v)).slice(1, -1);
    body = fill(s.bodyTemplate, vars, jsonSafe);
    if (!headers['Content-Type'] && !headers['content-type']) headers['Content-Type'] = 'application/json';
  }
  const done = async r => { await logSms(extra, to, message, r.ok, r.error); return r; };
  try {
    const res = await fetch(fill(s.url, vars, encodeURIComponent), { method, headers, body, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return done({ ok: false, error: `The SMS gateway answered ${res.status}.` });
    // Some providers answer 200 even when the message is refused and say so only in the reply (BulkSMSBD: code 202 = accepted).
    // When a "success text" is set, the reply must contain it.
    const want = String(s.successMatch || '').trim();
    if (want) {
      const reply = await res.text().catch(() => '');
      if (!reply.includes(want)) return done({ ok: false, error: `The SMS provider did not accept the message: ${reply.replace(/\s+/g, ' ').slice(0, 120) || 'no reply'}` });
    }
    return done({ ok: true });
  } catch (e) {
    return done({ ok: false, error: 'Could not reach the SMS gateway.' });
  }
}

// The text of a password reset message for this code.
export async function resetMessage(otp) {
  let s = {};
  try { s = await getSmsSettings(); } catch { /* the default text is used */ }
  return fill(s.resetTemplate || DEFAULT_RESET_TEXT, { otp });
}

// History for the Super Admin: rows between two instants, newest first, plus the settings' price per part.
export async function smsHistory(fromIso, toIso) {
  return rest(`sms_log?at=gte.${encodeURIComponent(fromIso)}&at=lt.${encodeURIComponent(toIso)}&order=at.desc&limit=5000&select=id,at,purpose,phone,user_id,user_name,designation,chars,parts,ok,error`, 'GET', null, 'teacher_staff');
}
