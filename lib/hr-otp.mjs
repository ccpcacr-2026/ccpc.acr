// Mobile number + SMS code for people applying to an HR circular (no portal account). Held in this server's memory:
// a code lives 10 minutes, so a restart only means asking again. The limits are the ones the Super Admin set in
// Administration > SMS Gateway (counted per number and for the whole applicant page).
import { randomInt, randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { sendSms, getSmsSettings, normalizePhone } from './sms.mjs';

const codes = globalThis.__hrOtps || (globalThis.__hrOtps = new Map());     // circularId:phone -> { salt, hash, exp, tries }
const sentBy = globalThis.__hrOtpLog || (globalThis.__hrOtpLog = new Map()); // phone -> when codes were sent
const sentAll = globalThis.__hrOtpAll || (globalThis.__hrOtpAll = []);

const DEFAULTS = { userPerMinute: 1, userPerHour: 5, portalPerMinute: 30, portalPerHour: 300 };
const limitsOf = s => {
  const out = {};
  for (const k of Object.keys(DEFAULTS)) { const n = Number(s && s.limits && s.limits[k]); out[k] = Number.isFinite(n) && n >= 0 ? n : DEFAULTS[k]; }
  return out;
};
const within = (list, ms, now) => list.filter(x => now - x < ms).length;
const hash = (salt, code) => createHash('sha256').update(salt + ':' + code).digest();
const key = () => process.env.SUPABASE_SERVICE_KEY || '';
const mac = s => createHmac('sha256', key()).update(s).digest('base64url');

export async function sendApplicantCode(circularId, rawPhone, title) {
  const s = await getSmsSettings().catch(() => ({}));
  if (!s.url) return { ok: false, message: 'SMS is not set up yet. Please try again later.' };
  const phone = normalizePhone(rawPhone);
  if (!phone) return { ok: false, message: 'Enter a valid mobile number, like 01XXXXXXXXX.' };
  const now = Date.now();
  while (sentAll.length && now - sentAll[0] > 3600e3) sentAll.shift();
  const lim = limitsOf(s);
  if ((lim.portalPerMinute && within(sentAll, 60e3, now) >= lim.portalPerMinute) || (lim.portalPerHour && sentAll.length >= lim.portalPerHour)) return { ok: false, message: 'Too many requests right now. Please try again later.' };
  const mine = (sentBy.get(phone) || []).filter(x => now - x < 3600e3);
  if (lim.userPerMinute && within(mine, 60e3, now) >= lim.userPerMinute) return { ok: false, message: 'A code was sent a moment ago. Please wait a minute before asking again.' };
  if (lim.userPerHour && mine.length >= lim.userPerHour) return { ok: false, message: 'Too many codes asked for this number. Please try again later.' };
  const code = String(randomInt(100000, 1000000));
  const sent = await sendSms(phone, `Your CCPC OTP is ${code}. It works for 10 minutes. Do not share it with anyone.`, { otp: code, purpose: 'Applicant code', who: { name: 'Applicant', designation: String(title || '').slice(0, 100) } });
  if (!sent.ok) return { ok: false, message: 'The code could not be sent. Please try again later.' };
  sentAll.push(now); mine.push(now); sentBy.set(phone, mine);
  const salt = randomBytes(8).toString('hex');
  codes.set(circularId + ':' + phone, { salt, hash: hash(salt, code), exp: now + 10 * 60e3, tries: 0 });
  return { ok: true, phone };
}

// Right code: a pass for this number and this circular, good for 3 hours.
export function checkApplicantCode(circularId, rawPhone, otp) {
  const phone = normalizePhone(rawPhone);
  const k = circularId + ':' + phone;
  const rec = phone && codes.get(k);
  const bad = { ok: false, message: 'That code is wrong or has expired.' };
  if (!rec || Date.now() > rec.exp) return bad;
  if (rec.tries >= 5) { codes.delete(k); return bad; }
  rec.tries++;
  if (!timingSafeEqual(hash(rec.salt, String(otp || '').replace(/\D/g, '')), rec.hash)) return bad;
  codes.delete(k);
  const exp = Date.now() + 3 * 3600e3;
  const body = `${circularId}.${phone}.${exp}`;
  return { ok: true, phone, pass: body + '.' + mac(body) };
}

// A pass given back by the applicant's browser: the number it was made for, or null.
export function readApplicantPass(circularId, pass) {
  const parts = String(pass || '').split('.');
  if (parts.length !== 4) return null;
  const body = parts.slice(0, 3).join('.');
  const a = Buffer.from(mac(body)), b = Buffer.from(parts[3]);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (parts[0] !== circularId || Date.now() > Number(parts[2])) return null;
  return parts[1];
}
