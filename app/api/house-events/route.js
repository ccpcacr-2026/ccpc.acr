// Events & House Points. An item is an event (participants only) or a competition (participants and places),
// and either may sit inside the other. Teachers of its committee and the chairman run it; Admin, VP and Cord may
// run any. Everyone else only looks, unless permission to enter things is given; permission and running a
// committee's item carry down to what is inside it.
import { NextResponse } from 'next/server';
import { sessionFrom, signInRequired, unavailable } from '../../../lib/staff-session.mjs';
import { isOverseer, READ_ONLY_MESSAGE } from '../../../lib/overseer.mjs';
import { isSuperAdmin } from '../../../lib/super-admin.mjs';
import { HEAD_TITLES, canRun, chainOf, houseOf, isChairman, isHelper, isTeaching, parseRolls, tally } from '../../../lib/house-events.mjs';

export const dynamic = 'force-dynamic';

const ALL = ['Admin', 'VP', 'Cord'];
const enc = encodeURIComponent;
const list = v => (Array.isArray(v) ? v : []);
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const int = v => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : 0; };
const num = (v, d) => { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) || n < 0 || n > 100 ? d : n; };
const quoted = values => `in.(${values.map(v => `"${enc(String(v).replace(/["\\]/g, ''))}"`).join(',')})`;
class Refused extends Error {}
const refuse = m => { throw new Refused(m); };

async function db(path, { schema = 'teacher_staff', method = 'GET', body, prefer } = {}) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method, cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': schema, 'Content-Profile': schema, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} failed: ${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}
// The database answers at most 1000 rows at once.
async function all(path, opts) {
  const out = [];
  for (let offset = 0; offset < 50000; offset += 1000) {
    const rows = list(await db(`${path}&limit=1000&offset=${offset}`, opts));
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}
const students = (query, extra = '') => all(`students_data?${query}&select=student_id,student_name,class,section,roll,group,house,version,shift,session${extra}&order=student_id.asc`, { schema: 'student' });
const names = async ids => {
  const want = [...new Set(ids.filter(Boolean).map(String))];
  if (!want.length) return {};
  return Object.fromEntries(list(await db(`users_profile?teacher_id=${quoted(want)}&select=teacher_id,full_name`)).map(r => [String(r.teacher_id), r.full_name]));
};
const committeeRows = () => db('committee_groups?select=id,committee_name,sub_committee,members_list,status&order=committee_name.asc,sub_committee.asc').then(list);
const label = g => (g ? g.committee_name + (g.sub_committee ? ` · ${g.sub_committee}` : '') : 'Removed committee');
const itemRows = () => all('house_competitions?select=*&order=held_on.desc,id.desc');
const partsOf = (ids, select = '*') => (ids.length ? all(`house_event_participants?node_id=in.(${ids.join(',')})&select=${select}&order=class.asc,section.asc,roll.asc,id.asc`) : Promise.resolve([]));

async function context(session) {
  const [committees, items] = await Promise.all([committeeRows(), itemRows()]);
  const everything = session.has(ALL);
  const viewOnly = !everything && isOverseer(session.roles);
  const profile = list(await db(`users_profile?teacher_id=eq.${enc(session.id)}&select=category`))[0];
  const teaching = isTeaching(session.roles, profile && profile.category);
  const mayRun = g => !viewOnly && !!g && (everything || (canRun(committees, g, session.id) && (teaching || isChairman(committees, g, session.id))));
  return { userId: session.id, committees, byId: new Map(committees.map(g => [g.id, g])), items, item: new Map(items.map(n => [n.id, n])), everything, viewOnly, mayRun };
}
// What this person may do with one item.
function access(ctx, node) {
  const chain = chainOf(ctx.item, node);
  const g = ctx.byId.get(Number(node.committee_id));
  const live = !(g && g.status !== 'active' && !ctx.everything);
  const runs = chain.some(n => ctx.mayRun(ctx.byId.get(Number(n.committee_id))));
  const head = !ctx.viewOnly && chain.some(n => String(n.head_user_id) === String(ctx.userId));
  const manage = (runs || head) && live;                                                  // the whole item
  const edit = manage || (live && !ctx.viewOnly && chain.some(n => isHelper(n, ctx.userId)));   // what is in it
  return { manage, edit, grant: runs && live };
}

// `input`: a change that a person with permission may also make.
function itemOf(ctx, id, { change, input, open } = {}) {
  const n = ctx.item.get(int(id));
  if (!n) refuse('That event or competition is not there any more.');
  const a = access(ctx, n);
  if (change && !(input ? a.edit : a.manage)) refuse(ctx.viewOnly ? READ_ONLY_MESSAGE : 'You need permission from this committee to do that.');
  if (open && n.status === 'closed') refuse('This one is closed. Reopen it first.');
  return { ...n, ...a };
}

// What is inside an item, in the order it happens.
const inOrder = (ctx, id) => ctx.items.filter(x => x.parent_id === id).sort((a, b) => String(a.held_on).localeCompare(String(b.held_on)) || a.id - b.id);

// One card in a list.
async function cards(ctx, nodes) {
  if (!nodes.length) return [];
  const [who, parts] = await Promise.all([names(nodes.map(n => n.head_user_id)), partsOf(nodes.map(n => n.id), 'node_id,position')]);
  return nodes.map(n => {
    const p = parts.filter(x => x.node_id === n.id);
    const a = access(ctx, n);
    return {
      id: n.id, kind: n.kind, name: n.name, committee: label(ctx.byId.get(Number(n.committee_id))), head_title: n.head_title, head: who[n.head_user_id] || '',
      held_on: n.held_on, status: n.status, inside: ctx.items.filter(x => x.parent_id === n.id).length, participants: p.length, winners: p.filter(x => x.position).length, manage: a.manage, edit: a.edit,
    };
  });
}

async function detail(ctx, id) {
  const n = itemOf(ctx, id);
  const [parts, who, inside] = await Promise.all([partsOf([n.id]), names([n.head_user_id, ...list(n.helpers)]), cards(ctx, inOrder(ctx, n.id))]);
  return {
    ...n, committee: label(ctx.byId.get(Number(n.committee_id))), head: who[n.head_user_id] || '',
    helpers: n.grant ? list(n.helpers).map(i => ({ id: String(i), name: who[i] || String(i) })) : [],
    path: chainOf(ctx.item, ctx.item.get(n.id)).slice(1).reverse().map(x => ({ id: x.id, name: x.name })),
    inside, participants: parts, board: tally([n], parts),
  };
}

// The house totals are for everyone on the page.
async function board(ctx, year) {
  const y = int(year) || new Date().getFullYear();
  const comps = ctx.items.filter(c => c.kind !== 'event' && String(c.held_on).startsWith(String(y)));
  const parts = await partsOf(comps.map(c => c.id), 'node_id,house,position,status');
  return { year: y, ...tally(comps, parts), competitions: comps.map(c => ({ name: c.name, houses: tally([c], parts).houses })).filter(c => c.houses.length) };
}

async function addStudents(nodeId, rows, by) {
  if (!rows.length) return 0;
  const made = await db('house_event_participants?on_conflict=node_id,student_id', {
    method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation',
    body: rows.map(s => ({ node_id: nodeId, student_id: s.student_id, student_name: s.student_name || '', class: s.class || '', section: s.section || '', roll: String(s.roll ?? ''), group_name: s.group || '', house: houseOf(s.house), added_by: by })),
  });
  return list(made).length;
}
const brief = s => ({ student_id: s.student_id, name: s.student_name, class: s.class, section: s.section || '', roll: s.roll ?? '', group: s.group || '', version: s.version || '', shift: s.shift || '', session: s.session || '' });

// The participants picked (ticked) in one item. Long lists go to the database 200 at a time.
const batches = arr => { const out = []; for (let i = 0; i < arr.length; i += 200) out.push(arr.slice(i, i + 200)); return out; };
async function picked(ctx, p, opts) {
  const n = itemOf(ctx, p.id, opts);
  const ids = [...new Set(list(p.participant_ids).map(int).filter(Boolean))].slice(0, 3000);
  if (!ids.length) refuse('Tick at least one participant.');
  const rows = [];
  for (const part of batches(ids)) rows.push(...list(await db(`house_event_participants?node_id=eq.${n.id}&id=in.(${part.join(',')})&select=*`)));
  const each = async (method, body) => {
    for (const part of batches(rows.map(r => r.id))) await db(`house_event_participants?id=in.(${part.join(',')})`, { method, body, prefer: 'return=minimal' });
  };
  return { n, rows, each };
}

// A copy of an item with everything inside it; the students too if asked, but never the places.
async function copyTree(ctx, source, parentId, name, people, by, depth = 0) {
  const made = await db('house_competitions', { method: 'POST', prefer: 'return=representation', body: {
    kind: source.kind, parent_id: parentId, committee_id: source.committee_id, name, head_title: source.head_title, head_user_id: source.head_user_id, description: source.description,
    points_first: source.points_first, points_second: source.points_second, points_third: source.points_third, points_participation: source.points_participation, created_by: by,
  } });
  if (people) {
    const parts = await partsOf([source.id], 'student_id,student_name,class,section,roll,group_name,house,status,tags');
    if (parts.length) await db('house_event_participants', { method: 'POST', prefer: 'return=minimal', body: parts.map(x => ({ ...x, node_id: made[0].id, added_by: by })) });
  }
  if (depth < 6) for (const child of inOrder(ctx, source.id)) await copyTree(ctx, child, made[0].id, child.name, people, by, depth + 1);
  return made[0].id;
}

const ACTIONS = {
  async me(ctx) {
    return { show: true, can_add: ctx.committees.some(g => ctx.mayRun(g) && g.status === 'active') || ctx.everything, view_only: ctx.viewOnly, from_file: isSuperAdmin(ctx.userId) };
  },
  async home(ctx) { return { items: await cards(ctx, ctx.items.filter(n => !n.parent_id)) }; },
  async board(ctx, p) { return { board: await board(ctx, p.year) }; },
  async detail(ctx, p) { return { item: await detail(ctx, p.id) }; },
  // Where a copy may be put.
  async places(ctx) {
    return { places: ctx.items.filter(n => n.status === 'open' && access(ctx, n).edit).map(n => ({ id: n.id, name: chainOf(ctx.item, n).reverse().map(x => x.name).join(' › ') })) };
  },
  // What the forms need: the committees I may use, the staff to pick from, the classes and sections.
  async options(ctx) {
    const [staff, roster] = await Promise.all([all('users_profile?select=teacher_id,full_name,designation&order=full_name.asc'), students('class=not.is.null')]);
    const classes = {};
    for (const s of roster) {
      const c = classes[s.class] || (classes[s.class] = { sections: new Set(), groups: new Set() });
      if (s.section) c.sections.add(s.section);
      if (s.group) c.groups.add(s.group);
    }
    return {
      titles: HEAD_TITLES,
      committees: ctx.committees.filter(g => ctx.mayRun(g) && g.status !== 'archived' && (ctx.everything || g.status === 'active'))
        .map(g => ({ id: g.id, name: label(g), chairman: String(list(g.members_list)[0]?.user_id || '') })),
      staff: staff.filter(s => s.full_name).map(s => ({ id: String(s.teacher_id), name: s.full_name, designation: s.designation || '' })),
      classes: Object.entries(classes).map(([name, c]) => ({ name, sections: [...c.sections].sort(), groups: [...c.groups].sort() })),
    };
  },
  async save(ctx, p, session) {
    const old = p.id ? itemOf(ctx, p.id, { change: true, open: true }) : null;
    const parent = !old && p.parent_id ? itemOf(ctx, p.parent_id, { change: true, input: true, open: true }) : null;
    if (parent && chainOf(ctx.item, ctx.item.get(parent.id)).length >= 6) refuse('That is too many levels inside one another.');
    const committee_id = int(p.committee_id);
    const same = (old && Number(old.committee_id) === committee_id) || (parent && Number(parent.committee_id) === committee_id);
    if (!same && !ctx.mayRun(ctx.byId.get(committee_id))) refuse(ctx.viewOnly ? READ_ONLY_MESSAGE : 'Pick a committee you belong to.');
    const row = {
      committee_id, kind: p.kind === 'event' ? 'event' : 'competition', name: clip(p.name, 150), head_title: HEAD_TITLES.includes(p.head_title) ? p.head_title : HEAD_TITLES[0], head_user_id: clip(p.head_user_id, 40), description: clip(p.description, 1000),
      points_first: num(p.points_first, 3), points_second: num(p.points_second, 2), points_third: num(p.points_third, 1), points_participation: num(p.points_participation, 0),
      ...(/^\d{4}-\d{2}-\d{2}$/.test(p.held_on) ? { held_on: p.held_on } : {}),
    };
    if (!row.name) refuse('Give it a name.');
    if (old) {
      await db(`house_competitions?id=eq.${old.id}`, { method: 'PATCH', body: row, prefer: 'return=minimal' });
      if (row.kind === 'event' && old.kind !== 'event') await db(`house_event_participants?node_id=eq.${old.id}`, { method: 'PATCH', body: { position: null }, prefer: 'return=minimal' });
      return { id: old.id };
    }
    const made = await db('house_competitions', { method: 'POST', body: { ...row, parent_id: parent ? parent.id : null, created_by: session.id }, prefer: 'return=representation' });
    return { id: made[0].id };
  },
  async status(ctx, p) {
    const n = itemOf(ctx, p.id, { change: true });
    await db(`house_competitions?id=eq.${n.id}`, { method: 'PATCH', body: { status: p.closed ? 'closed' : 'open' }, prefer: 'return=minimal' });
    return { id: n.id };
  },
  async delete(ctx, p) {
    const n = itemOf(ctx, p.id, { change: true });
    await db(`house_competitions?id=eq.${n.id}`, { method: 'DELETE', prefer: 'return=minimal' });
    return { parent_id: n.parent_id };
  },
  async copy(ctx, p, session) {
    const source = itemOf(ctx, p.id);
    const parent = p.parent_id ? itemOf(ctx, p.parent_id, { change: true, input: true, open: true }) : null;
    if (!parent && !ctx.mayRun(ctx.byId.get(Number(source.committee_id)))) refuse('Only the committee can make a copy of its own at the top.');
    const name = (parent ? parent.id : null) === source.parent_id ? clip(`${source.name} (copy)`, 150) : source.name;
    return { id: await copyTree(ctx, source, parent ? parent.id : null, name, !!p.people, session.id) };
  },
  // Permission to enter things in one item and what is inside it.
  async helper_set(ctx, p) {
    const n = itemOf(ctx, p.id);
    if (!n.grant) refuse(ctx.viewOnly ? READ_ONLY_MESSAGE : 'Only the committee can give permission.');
    const id = clip(p.user_id, 40);
    if (!id) refuse('Pick a person from the list.');
    const helpers = list(n.helpers).map(String).filter(i => i !== id);
    if (p.allow) {
      if (!(await names([id]))[id]) refuse('Pick a person from the staff list.');
      helpers.push(id);
    }
    await db(`house_competitions?id=eq.${n.id}`, { method: 'PATCH', body: { helpers }, prefer: 'return=minimal' });
    return {};
  },
  // A student ID card: its code is comma separated and the first value is the student ID. `uid` is a tapped card.
  async add_by_code(ctx, p, session) {
    const n = itemOf(ctx, p.id, { change: true, input: true, open: true });
    let s;
    if (p.uid) {
      const uid = String(p.uid).replace(/[^0-9a-zA-Z]/g, '').slice(0, 40);
      for (const u of new Set([uid.toLowerCase(), uid.toUpperCase(), uid])) if (u && !s) s = (await students(`nfc_uid=eq.${enc(u)}`))[0];
      if (!s) refuse('No student has this card.');
    } else {
      const code = clip(String(p.code ?? '').split(',')[0], 40);
      if (!code) refuse('Could not read a student ID from that code.');
      s = (await students(`student_id=eq.${enc(code)}`))[0];
      // a USB card reader types the card number instead of an ID
      if (!s && /^[0-9a-f]{8,20}$/i.test(code)) s = (await students(`nfc_uid=eq.${enc(code.toLowerCase())}`))[0];
      if (!s) refuse(`No student found with ID ${code}.`);
    }
    const added = await addStudents(n.id, [s], session.id);
    return { added, student: brief(s) };
  },
  // Class + section + roll (+ group). One student per roll is added at once; where several share a roll,
  // they are sent back so the person picks.
  async add_by_roll(ctx, p, session) {
    const n = itemOf(ctx, p.id, { change: true, input: true, open: true });
    const cls = clip(p.class, 40), rolls = parseRolls(p.rolls);
    if (!cls || !rolls.length) refuse('Choose the class and type a roll number.');
    let query = `class=eq.${enc(cls)}`;
    if (p.section) query += `&section=eq.${enc(clip(p.section, 40))}`;
    if (p.group) query += `&group=eq.${enc(clip(p.group, 40))}`;
    const roster = await students(query);
    const sure = [], choose = [], missing = [];
    for (const roll of rolls) {
      const hit = roster.filter(s => String(s.roll ?? '').trim() !== '' && Number(s.roll) === roll);
      if (hit.length === 1) sure.push(hit[0]); else if (hit.length) choose.push({ roll, students: hit.map(brief) }); else missing.push(roll);
    }
    const added = await addStudents(n.id, sure, session.id);
    return { added, already: sure.length - added, choose, missing };
  },
  async add_students(ctx, p, session) {
    const n = itemOf(ctx, p.id, { change: true, input: true, open: true });
    const ids = list(p.student_ids).map(i => clip(i, 40)).filter(Boolean).slice(0, 60);
    if (!ids.length) refuse('Pick a student.');
    return { added: await addStudents(n.id, await students(`student_id=${quoted(ids)}`), session.id) };
  },
  // Ticked participants: status, a category put on or taken off. One participant: a place (0 clears it).
  async set(ctx, p) {
    const { n, rows, each } = await picked(ctx, p, { change: true, input: true, open: true });
    if (!rows.length) refuse('Those students are not on the list any more.');
    const patch = body => each('PATCH', body);
    if (['listed', 'selected', 'reserve'].includes(p.status)) await patch(p.status === 'reserve' ? { status: 'reserve', position: null } : { status: p.status });
    if (p.position !== undefined) {
      if (n.kind === 'event') refuse('An event has no places.');
      const position = [1, 2, 3].includes(Number(p.position)) ? Number(p.position) : null;
      const s = position && rows.length === 1 ? (await students(`student_id=eq.${enc(rows[0].student_id)}`))[0] : null;   // the house may have been set since
      await patch({ position, ...(position ? { status: 'selected' } : {}), ...(s && houseOf(s.house) ? { house: houseOf(s.house) } : {}) });
    }
    const tag = clip(p.tag_add || p.tag_remove, 40);
    if (tag) {
      for (const r of rows) {
        const tags = list(r.tags).filter(t => t !== tag);
        if (p.tag_add) tags.push(tag);
        if (tags.length !== list(r.tags).length) await db(`house_event_participants?id=eq.${r.id}`, { method: 'PATCH', body: { tags }, prefer: 'return=minimal' });
      }
    }
    return {};
  },
  async remove(ctx, p) {
    const { rows, each } = await picked(ctx, p, { change: true, input: true, open: true });
    await each('DELETE');
    return { removed: rows.length };
  },
  // Phone numbers leave the server only here, for people who may enter things in this item.
  async export(ctx, p) {
    const { n, rows } = await picked(ctx, p, { change: true, input: true });
    const info = new Map();
    for (let i = 0; i < rows.length; i += 200) {
      for (const s of await students(`student_id=${quoted(rows.slice(i, i + 200).map(r => r.student_id))}`, ',father_phone,mother_phone,phone_number')) info.set(String(s.student_id), s);
    }
    const order = new Map(list(p.participant_ids).map((id, i) => [Number(id), i]));
    rows.sort((a, b) => order.get(a.id) - order.get(b.id));
    return {
      title: chainOf(ctx.item, ctx.item.get(n.id)).reverse().map(x => x.name).join(' › '), kind: n.kind, committee: label(ctx.byId.get(Number(n.committee_id))), held_on: n.held_on,
      rows: rows.map(r => {
        const s = info.get(String(r.student_id)) || {};
        return { name: r.student_name, class: r.class, id: r.student_id, section: r.section, roll: r.roll, house: r.house, father: s.father_phone || '', mother: s.mother_phone || '', own: s.phone_number || '' };
      }),
    };
  },
};

export async function POST(request) {
  let session;
  try { session = await sessionFrom(request); } catch (e) { console.error('[house-events]', e.message); return unavailable(); }
  if (!session) return signInRequired();
  try {
    const p = await request.json();
    const run = Object.prototype.hasOwnProperty.call(ACTIONS, p.action) && ACTIONS[p.action];
    if (!run) return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 400 });
    const ctx = await context(session);
    return NextResponse.json({ result: 'success', ...(await run(ctx, p, session)) });
  } catch (e) {
    if (e instanceof Refused) return NextResponse.json({ result: 'error', message: e.message });
    console.error('[house-events]', e);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Try again.' }, { status: 500 });
  }
}
