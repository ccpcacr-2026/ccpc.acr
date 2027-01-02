// Admin only: text and picture suggestions for sharing an event in the newsfeed. It never posts: the Admin checks the
// result in the newsfeed's own post box. The picture model is paid for each picture (about US$0.03).
import { NextResponse } from 'next/server';
import { sessionFrom, signInRequired, forbidden, unavailable } from '../../../lib/staff-session.mjs';
import { readPages } from '../../../lib/gemini-read.mjs';
import { INFO_MAX, cleanEvent, findImage, parseText, picturePrompt, writePrompt } from '../../../lib/event-share.mjs';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const MODEL = 'gemini-nano-banana-3';
const INFO_KEY = 'event_share_info';
const PER_DAY = 40;
const used = { day: '', n: 0 };

async function db(path, { method = 'GET', body, prefer } = {}) {
  const k = process.env.SUPABASE_SERVICE_KEY;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method, cache: 'no-store',
    headers: { apikey: k, Authorization: `Bearer ${k}`, 'Accept-Profile': 'teacher_staff', 'Content-Profile': 'teacher_staff', 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} failed: ${res.status}`);
  const t = await res.text();
  return t ? JSON.parse(t) : [];
}
class Refused extends Error {}
const refuse = m => { throw new Refused(m); };
const today = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10); // Bangladesh date
const setting = async key => { const [row] = await db(`system_settings?key=eq.${key}&select=value`); return row && row.value; };
const savedKey = async () => { try { return ((await setting('ai_provider_keys')) || {})['gemini-flash'] || ''; } catch { return ''; } };
const info = async () => String(((await setting(INFO_KEY)) || {}).text || '');
const need = p => { const e = cleanEvent(p.event); if (!e.title) refuse('Choose an event first.'); return e; };

const ACTIONS = {
  async start() { return { info: await info() }; },

  async save_info(p) {
    const text = String(p.text || '').trim().slice(0, INFO_MAX);
    await db('system_settings?on_conflict=key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { key: INFO_KEY, value: { text } } });
    return { info: text };
  },

  async write(p) {
    const event = need(p);
    const question = writePrompt(event, { info: await info(), extra: p.extra, lang: p.lang, today: today() });
    const text = parseText(await readPages({ savedKey: await savedKey(), files: [], question, tag: 'event-share', tokens: 8192, wait: 60000, refuse }));
    if (!text) refuse('The AI answer could not be used. Try again, or write the post yourself.');
    return { text };
  },

  async picture(p) {
    const event = need(p);
    const key = String((await savedKey()) || process.env.GOOGLE_AI_API_KEY || '').trim();
    if (!key) refuse('No Gemini key is set. Add it in AI settings first, or use the college card.');
    if (used.day !== today()) { used.day = today(); used.n = 0; }
    if (used.n >= PER_DAY) refuse('Today’s limit for AI pictures is reached. Use the college card or your own photo.');
    used.n += 1;
    let res;
    try {
      res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
        body: JSON.stringify({
          model: MODEL, store: false,
          input: [{ type: 'text', text: picturePrompt(event, { info: await info(), extra: p.extra, style: p.style }) }],
          response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: '4:3', image_size: '1K' },
        }),
        signal: AbortSignal.timeout(100000),
      });
    } catch (e) {
      used.n -= 1;
      console.error('[event-share] picture', e.message);
      refuse('The picture took too long. Try again, or use the college card.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      used.n -= 1;
      console.error('[event-share] picture', res.status, data.error && data.error.message);
      refuse([402, 403, 429].includes(res.status)
        ? 'Google did not allow an AI picture with this key. AI pictures need a Gemini key with billing turned on. The college card is free.'
        : `The AI picture could not be made (error ${res.status}). Try again, or use the college card.`);
    }
    const image = findImage(data);
    if (!image) refuse('The AI did not return a picture. Change your wishes and try again, or use the college card.');
    return { image };
  },
};

export async function POST(request) {
  let session;
  try { session = await sessionFrom(request); } catch (e) { console.error('[staff-session]', e.message); return unavailable(); }
  if (!session) return signInRequired();
  if (!session.isAdmin) return forbidden('Only an Admin can share an event this way.');
  const body = (await request.json().catch(() => null)) || {};
  const run = Object.prototype.hasOwnProperty.call(ACTIONS, body.action) ? ACTIONS[body.action] : null;
  if (!run) return NextResponse.json({ result: 'error', message: 'Unknown request.' }, { status: 400 });
  try { return NextResponse.json({ result: 'success', ...(await run(body)) }); } catch (e) {
    if (e instanceof Refused) return NextResponse.json({ result: 'error', message: e.message });
    console.error('[event-share]', body.action, e.message);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
