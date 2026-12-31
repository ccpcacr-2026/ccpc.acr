// Super Admin only: read a committee list from a PDF or photos with Gemini, then create or update the committees
// the Super Admin has checked. Reading saves nothing.
import { NextResponse } from 'next/server';
import { sessionFrom, signInRequired, forbidden, unavailable } from '../../../lib/staff-session.mjs';
import { isSuperAdmin } from '../../../lib/super-admin.mjs';
import { checkFiles, committeeKey, memberList, parseAnswer, prompt } from '../../../lib/committee-import.mjs';

export const dynamic = 'force-dynamic';
export const maxDuration = 180;

async function db(path, { method = 'GET', body, prefer } = {}) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method, cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': 'teacher_staff', 'Content-Profile': 'teacher_staff', 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} failed: ${res.status}`);
  const t = await res.text();
  return t ? JSON.parse(t) : [];
}
const staffList = async () => (await db('users_profile?select=teacher_id,full_name,name_bengali,designation&order=full_name.asc&limit=1000'))
  .filter(s => s.full_name).map(s => ({ id: String(s.teacher_id), name: s.full_name, bangla: s.name_bengali || '', designation: s.designation || '' }));
const committees = () => db('committee_groups?select=id,committee_name,sub_committee,members_list,status,description,date_of_creation&order=committee_name.asc,sub_committee.asc&limit=1000');

class Refused extends Error {}
const refuse = m => { throw new Refused(m); };

async function askGemini(files, question) {
  let apiKey = process.env.GOOGLE_AI_API_KEY || '';
  try {
    const [row] = await db('system_settings?key=eq.ai_provider_keys&select=value');
    if (row && row.value && row.value['gemini-flash']) apiKey = String(row.value['gemini-flash']).trim();
  } catch { /* use the server key */ }
  if (!apiKey) refuse('No Gemini key is set. Add it in AI settings first.');
  let res;
  try {
    res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent', {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [...files.flatMap((f, i) => [{ text: `Page ${i + 1}:` }, { inline_data: { mime_type: f.type, data: f.data } }]), { text: question }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 32768, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(150000),
    });
  } catch (e) {
    console.error('[committee-import] Gemini', e.message);
    refuse('Gemini did not answer in time. Try fewer pages.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[committee-import] Gemini', res.status, data.error && data.error.message);
    refuse(res.status === 429 ? 'Gemini is busy or its daily limit is used up. Try again later.' : `Gemini could not read the files (error ${res.status}).`);
  }
  const first = data.candidates && data.candidates[0];
  if (first && first.finishReason === 'MAX_TOKENS') refuse('The list is too long to read at once. Send fewer pages.');
  return ((first && first.content && first.content.parts) || []).map(p => p.text || '').join('');
}

const ACTIONS = {
  async read(p) {
    const wrong = checkFiles(p.files);
    if (wrong) refuse(wrong);
    const [staff, existing] = await Promise.all([staffList(), committees()]);
    const found = parseAnswer(await askGemini(p.files, prompt(staff, existing.filter(g => g.status !== 'archived'))), staff);
    if (!found) refuse('Gemini’s answer could not be understood. Try again, or send clearer photos.');
    if (!found.length) refuse('No committee was found in these files.');
    return {
      found,
      staff,
      existing: existing.filter(g => g.status !== 'archived').map(g => ({
        id: g.id, name: g.committee_name, sub: g.sub_committee || '',
        members: (Array.isArray(g.members_list) ? g.members_list : []).map(m => String(m.user_id)),
      })),
    };
  },

  async save(p) {
    const items = Array.isArray(p.items) ? p.items.slice(0, 200) : [];
    if (!items.length) refuse('Tick at least one committee.');
    const [staff, existing] = await Promise.all([staffList(), committees()]);
    const nameOf = id => (staff.find(s => s.id === id) || {}).name || id;
    const live = existing.filter(g => g.status !== 'archived');
    const clip = (v, n) => String(v ?? '').trim().slice(0, n);
    const taken = new Set();
    // check everything before writing anything
    const plan = items.map(it => {
      const old = it.id ? live.find(g => g.id === Number(it.id)) : null;
      if (it.id && !old) refuse('One of the committees is not there any more. Read the files again.');
      const name = old ? old.committee_name : clip(it.name, 150), sub = old ? old.sub_committee || '' : clip(it.sub, 150);
      const title = sub ? `${name} · ${sub}` : name;
      if (!name) refuse('Every committee needs a name.');
      const k = committeeKey(name, sub);
      if (taken.has(k)) refuse(`“${title}” is in the list twice. Untick one of them.`);
      taken.add(k);
      if (!old && live.some(g => committeeKey(g.committee_name, g.sub_committee) === k)) refuse(`“${title}” already exists. Choose it in the list instead of creating it again.`);
      // people already in the committee may be non-staff (students); keep them acceptable
      const known = new Set([...staff.map(s => s.id), ...((old && old.members_list) || []).map(m => String(m.user_id))]);
      const ids = (Array.isArray(it.members) ? it.members : []).map(String).filter(i => known.has(i));
      const head = known.has(String(it.head)) ? String(it.head) : '';
      const members = memberList(old && old.members_list, ids, head, it.mode === 'replace' ? 'replace' : 'add', nameOf);
      if (!members.length) refuse(`“${title}” has no member from the staff list.`);
      if (!old && !head) refuse(`Choose a chairman for “${title}”.`);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(it.date) ? it.date : null;
      return { old, name, sub, members, description: clip(it.description, 500), date };
    });
    let created = 0, updated = 0;
    for (const x of plan) {
      if (x.old) {
        const body = { members_list: x.members, ...(!x.old.description && x.description ? { description: x.description } : {}), ...(!x.old.date_of_creation && x.date ? { date_of_creation: x.date } : {}) };
        await db(`committee_groups?id=eq.${x.old.id}`, { method: 'PATCH', body, prefer: 'return=minimal' });
        updated += 1;
      } else {
        await db('committee_groups', { method: 'POST', prefer: 'return=minimal', body: { committee_name: x.name, sub_committee: x.sub || null, members_list: x.members, description: x.description || null, date_of_creation: x.date, status: 'active' } });
        created += 1;
      }
    }
    return { created, updated };
  },
};

export async function POST(request) {
  let session;
  try { session = await sessionFrom(request); } catch (e) { console.error('[committee-import]', e.message); return unavailable(); }
  if (!session) return signInRequired();
  if (!isSuperAdmin(session.id)) return forbidden('Only the Super Admin can read committee lists from files.');
  try {
    const p = await request.json();
    const run = Object.prototype.hasOwnProperty.call(ACTIONS, p.action) && ACTIONS[p.action];
    if (!run) return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 400 });
    return NextResponse.json({ result: 'success', ...(await run(p)) });
  } catch (e) {
    if (e instanceof Refused) return NextResponse.json({ result: 'error', message: e.message });
    console.error('[committee-import]', e);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Try again.' }, { status: 500 });
  }
}
