// Gemini as an agent inside the portal, for the Super Admin and the people they choose.
// It reaches the portal only through the portal's own API with the caller's token (lib/gemini-agent.mjs).
import { NextResponse } from 'next/server';
import { sessionFrom, signInRequired, unavailable } from '../../../lib/staff-session.mjs';
import { isSuperAdmin } from '../../../lib/super-admin.mjs';
import { converse, describe, failure, fit, instructions, redeem, runTool } from '../../../lib/gemini-agent.mjs';
import { actionList } from '../../../lib/agent-actions.mjs';
import ALL_ACTIONS from '../../../lib/agent-actions.json';
import { POST as execRoute } from '../exec/route.js';
import { POST as eventsRoute } from '../house-events/route.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// The Super Admin's assistant can use every admin page's own route.
const ROUTES = {
  exec: async () => ({ POST: execRoute }),
  'house-events': async () => ({ POST: eventsRoute }),
  'student-admin': () => import('../student-admin/route.js'),
  'payroll-admin': () => import('../payroll-admin/route.js'),
  'accounts-admin': () => import('../accounts-admin/route.js'),
  'inventory-admin': () => import('../inventory-admin/route.js'),
  'admission-admin': () => import('../admission-admin/route.js'),
  'admission-candidates': () => import('../admission-candidates/route.js'),
  'quiz-admin': () => import('../quiz-admin/route.js'),
  'written-bank': () => import('../written-bank/route.js'),
  'study-admin': () => import('../study-admin/route.js'),
  'challenge-admin': () => import('../challenge-admin/route.js'),
  'rewards-admin': () => import('../rewards-admin/route.js'),
  'announcements-admin': () => import('../announcements-admin/route.js'),
  'canteen-admin': () => import('../canteen-admin/route.js'),
  'help-admin': () => import('../help-admin/route.js'),
  coordinator: () => import('../coordinator/route.js'),
  'daily-value': () => import('../daily-value/route.js'),
  distribute: () => import('../distribute/route.js'),
  'setup-access': () => import('../setup-access/route.js'),
  syllabus: () => import('../syllabus/route.js'),
  xp: () => import('../xp/route.js'),
  'db-backup': () => import('../db-backup/route.js'),
};
const ACTIONS_LIST = actionList(ALL_ACTIONS.actions), AREAS = ALL_ACTIONS.areas;

const USERS_KEY = 'gemini_agent_users';
const PER_HOUR = 60;
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain'];
const list = v => (Array.isArray(v) ? v : []);
class Refused extends Error {}
const refuse = m => { throw new Refused(m); };
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });

async function db(path, { method = 'GET', body, prefer } = {}) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method, cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': 'teacher_staff', 'Content-Profile': 'teacher_staff', 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} failed: ${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}
const setting = async key => list(await db(`system_settings?key=eq.${key}&select=value`))[0]?.value;
const allowedIds = async () => list(await setting(USERS_KEY)).map(String);
const log = (user_id, kind, tool, detail) => db('gemini_agent_log', { method: 'POST', prefer: 'return=minimal', body: { user_id, kind, tool: tool || null, detail: String(detail || '').slice(0, 1000) } })
  .catch(e => console.error('[gemini-agent] log', e.message));

// The portal's own API, as this person.
function portal(request, session) {
  const token = request.headers.get('x-ccpc-session') || '';
  const post = async (route, path, body) => {
    const res = await route(new Request(new URL(path, request.url), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-ccpc-session': token }, body: JSON.stringify(body) }));
    const data = await res.json().catch(() => { throw new Error('That one makes a file. Open its own screen for it.'); });
    if (!res.ok) throw new Error(data?.message || data?.error || 'The portal refused that.');
    return data;
  };
  return {
    me: session.id,
    ...(isSuperAdmin(session.id) ? {
      actions: ACTIONS_LIST, areas: AREAS,
      api: async (x, input) => {
        const { POST: route } = await ROUTES[x.area]();
        const body = x.area === 'exec' ? { fn: x.name, args: input } : x.flat ? { ...input, action: x.name } : { action: x.name, payload: input, user_id: session.id };
        return post(route, `/api/${x.area}`, body);
      },
    } : {}),
    exec: (fn, args) => post(execRoute, '/api/exec', { fn, args }),
    events: async body => {
      const out = await post(eventsRoute, '/api/house-events', body);
      if (out.result === 'error') throw new Error(out.message);
      return out;
    },
  };
}

const uses = new Map();
function limit(id) {
  const recent = (uses.get(id) || []).filter(t => Date.now() - t < 3600e3);
  if (recent.length >= PER_HOUR) refuse('You have asked a lot in the last hour. Try again a little later.');
  uses.set(id, [...recent, Date.now()]);
}

function filesOf(v) {
  const files = list(v).slice(0, 4).map(f => ({ type: String(f?.type || ''), data: String(f?.data || '') }));
  if (files.some(f => !FILE_TYPES.includes(f.type) || !f.data)) refuse('Only photos, PDF and text files can be attached.');
  if (files.reduce((n, f) => n + f.data.length, 0) > 12e6) refuse('Those files are too big. Send fewer or smaller ones.');
  return files;
}

const ACTIONS = {
  async ask(p, session, c) {
    const history = list(p.history).slice(-16).map(h => ({ role: h?.role === 'model' ? 'model' : 'user', text: String(h?.text || '').slice(0, 4000) })).filter(h => h.text);
    while (history.length && history[0].role !== 'user') history.shift();
    if (!history.length || history[history.length - 1].role !== 'user') refuse('Write what you need.');
    const files = filesOf(p.files);
    limit(session.id);
    const apiKey = String((await setting('ai_provider_keys'))?.['gemini-flash'] || process.env.GOOGLE_AI_API_KEY || '').trim();
    if (!apiKey) refuse('No Gemini key is set. Add it in AI settings first.');
    const me = list(await db(`users_profile?teacher_id=eq.${encodeURIComponent(session.id)}&select=full_name`))[0];
    await log(session.id, 'ask', null, history[history.length - 1].text);
    try {
      return await converse({ apiKey, system: instructions({ name: me?.full_name || session.id, roles: session.roles, today: today(), all: !!c.actions }), history, files, c, secret: process.env.SUPABASE_SERVICE_KEY });
    } catch (e) {
      console.error('[gemini-agent]', e.message);
      return refuse(e.name === 'TimeoutError' ? 'Gemini did not answer in time. Try again.' : e.message.startsWith('Gemini') ? e.message : 'Something went wrong. Try again.');
    }
  },
  async confirm(p, session, c) {
    const got = redeem(process.env.SUPABASE_SERVICE_KEY, session.id, p.token);
    if (!got) refuse('This one has expired or was already used. Ask again.');
    const { title, rows, danger } = await describe(got.tool, got.args, c);
    if (danger && p.sure !== true) refuse('Tick the box first, then ask for this again.');
    let error = '', result;
    try { result = await runTool(got.tool, got.args, c); error = failure(result); } catch (e) { error = String(e.message).slice(0, 300); }
    const name = got.tool === 'change' ? `${got.args.area}/${got.args.action}` : got.tool;
    await log(session.id, error ? 'failed' : 'done', name, error || rows.map(r => r.join(': ')).join('; '));
    if (error) refuse(error);
    // What came back (a new id, a count), so that the next step can use it. Private fields are left out.
    return { done: title, note: c.actions && result ? JSON.stringify(fit(result, 1500)).slice(0, 1500) : '' };
  },
  // Who may use it: chosen by the Super Admin only.
  async people(p, session) {
    if (!isSuperAdmin(session.id)) refuse('Only the Super Admin can choose who gets this.');
    const [staff, allowed] = await Promise.all([db('users_profile?select=teacher_id,full_name,designation&order=full_name.asc&limit=2000'), allowedIds()]);
    return { people: list(staff).filter(s => s.full_name && !isSuperAdmin(s.teacher_id)).map(s => ({ id: String(s.teacher_id), name: s.full_name, designation: s.designation || '', allowed: allowed.includes(String(s.teacher_id)) })) };
  },
  async allow(p, session) {
    if (!isSuperAdmin(session.id)) refuse('Only the Super Admin can choose who gets this.');
    const id = String(p.id || '').trim().slice(0, 40);
    if (!id) refuse('Pick a person.');
    const ids = (await allowedIds()).filter(x => x !== id);
    if (p.on) ids.push(id);
    await db('system_settings?on_conflict=key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { key: USERS_KEY, value: ids } });
    await log(session.id, p.on ? 'allowed' : 'removed', null, id);
    return {};
  },
};

export async function POST(request) {
  let session;
  try { session = await sessionFrom(request); } catch (e) { console.error('[gemini-agent]', e.message); return unavailable(); }
  if (!session) return signInRequired();
  try {
    const p = await request.json();
    const allowed = isSuperAdmin(session.id) || (await allowedIds()).includes(session.id);
    if (p.action === 'me') return NextResponse.json({ result: 'success', allowed, super: isSuperAdmin(session.id) });
    const run = Object.prototype.hasOwnProperty.call(ACTIONS, p.action) && ACTIONS[p.action];
    if (!run) return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 400 });
    if (!allowed) return NextResponse.json({ result: 'error', message: 'The Super Admin has not given you the Gemini assistant.' }, { status: 403 });
    return NextResponse.json({ result: 'success', ...(await run(p, session, portal(request, session))) });
  } catch (e) {
    if (e instanceof Refused) return NextResponse.json({ result: 'error', message: e.message });
    console.error('[gemini-agent]', e);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Try again.' }, { status: 500 });
  }
}
