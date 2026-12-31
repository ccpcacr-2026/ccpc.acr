// Super Admin only: read an event programme from a PDF or photos with Gemini, then create the committees, events
// and competitions that were checked. Reading saves nothing. Saving again after a failure does not make doubles:
// a committee or item that is already there under the same name is used instead.
import { NextResponse } from 'next/server';
import { sessionFrom, signInRequired, forbidden, unavailable } from '../../../lib/staff-session.mjs';
import { isSuperAdmin } from '../../../lib/super-admin.mjs';
import { checkFiles, committeeKey, key, memberList } from '../../../lib/committee-import.mjs';
import { MAX_DEPTH, MAX_ITEMS, parseAnswer, prompt } from '../../../lib/event-import.mjs';
import { readPages } from '../../../lib/gemini-read.mjs';
import { HEAD_TITLES, chainOf } from '../../../lib/house-events.mjs';

export const dynamic = 'force-dynamic';
export const maxDuration = 200;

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
const staffList = async () => (await db('users_profile?select=teacher_id,full_name,name_bengali,designation&order=full_name.asc&limit=1000'))
  .filter(s => s.full_name).map(s => ({ id: String(s.teacher_id), name: s.full_name, bangla: s.name_bengali || '', designation: s.designation || '' }));
const committees = () => db('committee_groups?select=id,committee_name,sub_committee,members_list,status&order=committee_name.asc,sub_committee.asc&limit=1000');
const items = () => db('house_competitions?select=id,parent_id,name,held_on,status&order=id.asc&limit=1000');
const today = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10); // Bangladesh date

class Refused extends Error {}
const refuse = m => { throw new Refused(m); };
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const list = v => (Array.isArray(v) ? v : []);

const ACTIONS = {
  async read(p) {
    const wrong = checkFiles(p.files);
    if (wrong) refuse(wrong);
    const [staff, existing, rows] = await Promise.all([staffList(), committees(), items()]);
    const live = existing.filter(g => g.status !== 'archived');
    let savedKey = '';
    try { savedKey = ((await db('system_settings?key=eq.ai_provider_keys&select=value'))[0].value || {})['gemini-flash'] || ''; } catch { /* use the server key */ }
    const answer = await readPages({ savedKey, files: p.files, question: prompt(staff, live, today()), tag: 'event-import', tokens: 65536, wait: 180000, refuse });
    const found = parseAnswer(answer, staff);
    if (!found) refuse('Gemini’s answer could not be understood. Try again, or send clearer photos.');
    if (!found.items.length && !found.committees.length) refuse('No committee, event or competition was found in these files.');
    return {
      ...found, staff, today: today(),
      existing: live.map(g => ({ id: g.id, name: g.committee_name, sub: g.sub_committee || '', members: list(g.members_list).map(m => String(m.user_id)) })),
      there: rows.map(r => ({ id: r.id, parent_id: r.parent_id, name: r.name })),
    };
  },

  // committees: [{ use, target, name, sub, description, head, members, add }]
  // items: parents first: [{ use, parent (position or -1), committee ('n3' from the file, 'e12' existing), kind, name, date, description, head_title, points }]
  async save(p, session) {
    const wantC = list(p.committees).slice(0, 200), wantI = list(p.items).slice(0, MAX_ITEMS);
    const [staff, existing, rows] = await Promise.all([staffList(), committees(), items()]);
    const nameOf = id => (staff.find(s => s.id === id) || {}).name || id;
    const known = new Set(staff.map(s => s.id));
    const live = existing.filter(g => g.status !== 'archived');
    const byId = new Map(rows.map(r => [r.id, r]));
    const under = p.parent_id ? byId.get(Number(p.parent_id)) : null;
    if (p.parent_id && !under) refuse('The event you are adding to is not there any more.');
    if (under && under.status === 'closed') refuse('That one is closed. Reopen it first.');
    const base = under ? chainOf(byId, under).length : 0;

    // check everything before writing anything
    const taken = new Set();
    const plan = wantC.map(c => {
      if (!c || !c.use) return null;
      let old = c.target ? live.find(g => g.id === Number(c.target)) : null;
      if (c.target && !old) refuse('One of the committees is not there any more. Read the files again.');
      const name = old ? old.committee_name : clip(c.name, 150), sub = old ? old.sub_committee || '' : clip(c.sub, 150);
      if (!name) refuse('Every committee needs a name.');
      const k = committeeKey(name, sub);
      if (taken.has(k)) refuse(`“${sub ? `${name} · ${sub}` : name}” is in the list twice. Untick one of them.`);
      taken.add(k);
      old = old || live.find(g => committeeKey(g.committee_name, g.sub_committee) === k) || null;
      const keep = new Set([...known, ...list(old && old.members_list).map(m => String(m.user_id))]);
      const ids = list(c.members).map(String).filter(i => keep.has(i)), head = keep.has(String(c.head)) ? String(c.head) : '';
      const add = !old || c.add !== false;
      return { old, name, sub, description: clip(c.description, 500), members: add ? memberList(old && old.members_list, ids, old ? '' : head, 'add', nameOf) : null };
    });
    const tree = [];
    for (const [i, it] of wantI.entries()) {
      tree[i] = null;
      if (!it || !it.use) continue;
      const parent = Number.isInteger(it.parent) && it.parent >= 0 && it.parent < i ? it.parent : -1;
      const name = clip(it.name, 150);
      if (!name) refuse('Every event and competition needs a name.');
      if (parent >= 0 && !tree[parent]) refuse(`Tick what “${name}” is inside, or untick it too.`);
      const m = /^([ne])(\d+)$/.exec(String(it.committee || ''));
      const ok = m && (m[1] === 'n' ? plan[Number(m[2])] : live.some(g => g.id === Number(m[2])));
      if (!ok) refuse(`Choose a committee for “${name}” (and keep that committee ticked).`);
      const depth = parent >= 0 ? tree[parent].depth + 1 : base + 1;
      if (depth > MAX_DEPTH) refuse(`“${name}” would be too many levels inside one another.`);
      tree[i] = { parent, name, depth, from: m[1], at: Number(m[2]), it };
    }
    if (!plan.some(Boolean) && !tree.some(Boolean)) refuse('Tick at least one thing to create.');

    const done = { committees: 0, updated: 0, items: 0, already: 0 };
    const groups = [];
    for (const [i, x] of plan.entries()) {
      if (!x) continue;
      if (x.old) {
        groups[i] = { id: x.old.id, members: x.members || list(x.old.members_list) };
        if (x.members && x.members.length !== list(x.old.members_list).length) {
          await db(`committee_groups?id=eq.${x.old.id}`, { method: 'PATCH', body: { members_list: x.members }, prefer: 'return=minimal' });
          done.updated += 1;
        }
      } else {
        const [made] = await db('committee_groups', { method: 'POST', prefer: 'return=representation', body: { committee_name: x.name, sub_committee: x.sub || null, members_list: x.members, description: x.description || null, status: 'active' } });
        groups[i] = { id: made.id, members: x.members };
        done.committees += 1;
      }
    }
    const made = [];
    const num = (v, d) => (v === null || v === undefined || v === '' || !(Number(v) >= 0 && Number(v) <= 100) ? d : Number(v));
    for (const [i, x] of tree.entries()) {
      if (!x) continue;
      const parent_id = x.parent >= 0 ? made[x.parent] : under ? under.id : null;
      const have = rows.find(r => (r.parent_id || null) === parent_id && key(r.name) === key(x.name));
      if (have) { made[i] = have.id; done.already += 1; continue; }
      const g = x.from === 'n' ? groups[x.at] : { id: x.at, members: list((live.find(c => c.id === x.at) || {}).members_list) };
      const chief = list(g.members)[0];
      const points = list(x.it.points);
      const [row] = await db('house_competitions', { method: 'POST', prefer: 'return=representation', body: {
        kind: x.it.kind === 'competition' ? 'competition' : 'event', parent_id, committee_id: g.id, name: x.name, description: clip(x.it.description, 1000),
        head_title: HEAD_TITLES.includes(x.it.head_title) ? x.it.head_title : HEAD_TITLES[0], head_user_id: chief ? String(chief.user_id) : '',
        points_first: num(points[0], 3), points_second: num(points[1], 2), points_third: num(points[2], 1), points_participation: 0, created_by: session.id,
        ...(/^\d{4}-\d{2}-\d{2}$/.test(x.it.date) ? { held_on: x.it.date } : {}),
      } });
      made[i] = row.id;
      done.items += 1;
    }
    return done;
  },
};

export async function POST(request) {
  let session;
  try { session = await sessionFrom(request); } catch (e) { console.error('[event-import]', e.message); return unavailable(); }
  if (!session) return signInRequired();
  if (!isSuperAdmin(session.id)) return forbidden('Only the Super Admin can create events from files.');
  try {
    const p = await request.json();
    const run = Object.prototype.hasOwnProperty.call(ACTIONS, p.action) && ACTIONS[p.action];
    if (!run) return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 400 });
    return NextResponse.json({ result: 'success', ...(await run(p, session)) });
  } catch (e) {
    if (e instanceof Refused) return NextResponse.json({ result: 'error', message: e.message });
    console.error('[event-import]', e);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Some may have been created: press Create again, nothing is made twice.' }, { status: 500 });
  }
}
