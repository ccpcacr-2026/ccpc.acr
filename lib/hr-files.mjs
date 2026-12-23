// Applicant photos and signatures, kept in a private storage bucket. The applicant's browser shrinks the picture first; the server
// checks what arrives is really a JPEG or PNG of a sensible size, and files it under the applicant's mobile number.
// Anyone who needs to see a file (the applicant, HR) is given a short-lived signed link, never a public address.
import { randomBytes } from 'node:crypto';

const BUCKET = 'hr-applicants';
const MAX_BYTES = 350 * 1024;
const URL_ = () => process.env.SUPABASE_URL;
const KEY = () => process.env.SUPABASE_SERVICE_KEY;

async function storage(path, method, body, headers = {}) {
  const res = await fetch(`${URL_()}/storage/v1/${path}`, {
    method, cache: 'no-store',
    headers: { apikey: KEY(), Authorization: `Bearer ${KEY()}`, ...headers },
    body, signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { ok: res.ok, status: res.status, json, text };
}

let ready = false;
async function ensureBucket() {
  if (ready) return;
  const r = await storage(`bucket/${BUCKET}`, 'GET');
  if (!r.ok) {
    const made = await storage('bucket', 'POST', JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: MAX_BYTES + 1024, allowed_mime_types: ['image/jpeg', 'image/png'] }), { 'Content-Type': 'application/json' });
    if (!made.ok && !/exist|duplicate/i.test(made.text)) throw new Error('bucket: ' + made.text.slice(0, 200));
  }
  ready = true;
}

// "data:image/jpeg;base64,...." -> { buf, type, ext } or { error }
export function readImage(dataUrl) {
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return { error: 'Choose a JPEG or PNG picture.' };
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length < 500) return { error: 'That picture is too small to be real.' };
  if (buf.length > MAX_BYTES) return { error: 'That picture is too big. Choose a smaller one.' };
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff, png = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (!(jpeg || png)) return { error: 'That file is not a picture.' };
  return jpeg ? { buf, type: 'image/jpeg', ext: 'jpg' } : { buf, type: 'image/png', ext: 'png' };
}

export async function saveImage(phone, kind, dataUrl) {
  if (!/^\d{11}$/.test(phone) || !['photo', 'signature'].includes(kind)) return { ok: false, message: 'Bad request.' };
  const img = readImage(dataUrl);
  if (img.error) return { ok: false, message: img.error };
  const path = `${phone}/${kind}-${Date.now().toString(36)}${randomBytes(2).toString('hex')}.${img.ext}`;
  try {
    await ensureBucket();
    const r = await storage(`object/${BUCKET}/${path}`, 'POST', img.buf, { 'Content-Type': img.type, 'x-upsert': 'true' });
    if (!r.ok) return { ok: false, message: 'Could not save the picture. Please try again.' };
  } catch { return { ok: false, message: 'Could not save the picture. Please try again.' }; }
  return { ok: true, path };
}

// { path: signedUrl } for the paths given (6 hours).
export async function signedUrls(paths) {
  const unique = [...new Set((paths || []).filter(p => typeof p === 'string' && p))];
  if (!unique.length) return {};
  try {
    await ensureBucket();
    const r = await storage(`object/sign/${BUCKET}`, 'POST', JSON.stringify({ expiresIn: 6 * 3600, paths: unique }), { 'Content-Type': 'application/json' });
    const out = {};
    if (r.ok && Array.isArray(r.json)) for (const row of r.json) if (row.signedURL) out[row.path] = `${URL_()}/storage/v1${row.signedURL}`;
    return out;
  } catch { return {}; }
}

// the image paths inside a set of answers (profile values or application data)
export const imagePaths = (fields, data) => (fields || []).filter(f => (f.type === 'photo' || f.type === 'signature') && data && typeof data[f.id] === 'string' && data[f.id]).map(f => data[f.id]);
