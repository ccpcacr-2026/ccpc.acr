// Events & House Points. A committee (or sub-committee) runs a competition; its members add events, choose
// participants from the student list and enter the places. Admin, VP and Cord may run any. Teachers of the committee
// and its chairman run its competitions. Non-teaching users, and everyone outside the committee, only look unless
// the committee gives them permission to enter things in one competition.
import { NextResponse } from 'next/server';
import { sessionFrom, signInRequired, unavailable } from '../../../lib/staff-session.mjs';
import { isOverseer, READ_ONLY_MESSAGE } from '../../../lib/overseer.mjs';
import { HEAD_TITLES, canRun, houseOf, isChairman, isHelper, isTeaching, parseRolls, tally } from '../../../lib/house-events.mjs';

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
const students = query => all(`students_data?${query}&select=student_id,student_name,class,section,roll,group,house,version,shift,session&order=student_id.asc`, { schema: 'student' });
const names = async ids => {
  const want = [...new Set(ids.filter(Boolean).map(String))];
  if (!want.length) return {};
  return Object.fromEntries(list(await db(`users_profile?teacher_id=${quoted(want)}&select=teacher_id,full_name`)).map(r => [String(r.teacher_id), r.full_name]));
};
const committeeRows = () => db('committee_groups?select=id,committee_name,sub_committee,members_list,status&order=committee_name.asc,sub_committee.asc').then(list);
const label = g => (g ? g.committee_name + (g.sub_committee ? ` · ${g.sub_committee}` : '') : 'Removed committee');
const competitionRows = () => all('house_competitions?select=*&order=held_on.desc,id.desc');

async function context(session) {
  const committees = await committeeRows();
  const everything = session.has(ALL);
  const viewOnly = !everything && isOverseer(session.roles);
  const headed = new Set(list(await db(`house_competitions?head_user_id=eq.${enc(session.id)}&select=id`)).map(r => r.id));
  const profile = list(await db(`users_profile?teacher_id=eq.${enc(session.id)}&select=category`))[0];
  const teaching = isTeaching(session.roles, profile && profile.category);
  const mayRun = g => !viewOnly && !!g && (everything || (canRun(committees, g, session.id) && (teaching || isChairman(committees, g, session.id))));
  const byId = new Map(committees.map(g => [g.id, g]));
  return { userId: session.id, committees, byId, everything, viewOnly, headed, mayRun };
}
// Who may see one competition, and who may change it.
const access = (ctx, c) => {
  const g = ctx.byId.get(Number(c.committee_id));
  const head = ctx.headed.has(c.id) && !ctx.viewOnly;
  const live = !(g && g.status !== 'active' && !ctx.everything);
  const manage = (ctx.mayRun(g) || head) && live;                                  // the whole competition
  const edit = manage || (live && !ctx.viewOnly && isHelper(c, ctx.userId));      // events, participants, places
  return { manage, edit, grant: ctx.mayRun(g) && live };
};

// `input`: a change that a person with permission may also make.
async function competitionOf(ctx, id, { change, input, open } = {}) {
  const c = list(await db(`house_competitions?id=eq.${int(id)}&select=*`))[0];
  if (!c) refuse('That competition is not there any more.');
  const a = access(ctx, c);
  if (change && !(input ? a.edit : a.manage)) refuse(ctx.viewOnly ? READ_ONLY_MESSAGE : 'You need permission from this committee to do that.');
  if (open && c.status === 'closed') refuse('The results are closed. Reopen the competition first.');
  return { ...c, ...a };
}
async function eventOf(ctx, id, opts) {
  const e = list(await db(`house_events?id=eq.${int(id)}&select=*`))[0];
  if (!e) refuse('That event is not there any more.');
  return { event: e, comp: await competitionOf(ctx, e.competition_id, opts) };
}

async function home(ctx) {
  const [comps, events, parts] = await Promise.all([competitionRows(), all('house_events?select=id,competition_id&order=id.asc'), all('house_event_participants?select=event_id,position,status&order=id.asc')]);
  const who = await names(comps.map(c => c.head_user_id));
  return comps.map(c => {
    const ev = new Set(events.filter(e => e.competition_id === c.id).map(e => e.id));
    const p = parts.filter(x => ev.has(x.event_id));
    const a = access(ctx, c);
    return { manage: a.manage, edit: a.edit, id: c.id, name: c.name, committee: label(ctx.byId.get(Number(c.committee_id))), head_title: c.head_title, head: who[c.head_user_id] || '', held_on: c.held_on, status: c.status, events: ev.size, participants: p.length, winners: p.filter(x => x.position).length };
  });
}

async function detail(ctx, id) {
  const c = await competitionOf(ctx, id);
  const events = list(await db(`house_events?competition_id=eq.${c.id}&select=*&order=id.asc`));
  const parts = events.length ? await all(`house_event_participants?event_id=in.(${events.map(e => e.id).join(',')})&select=*&order=class.asc,section.asc,roll.asc,id.asc`) : [];
  const who = await names([c.head_user_id, ...list(c.helpers)]);
  return { ...c, helpers: c.grant ? list(c.helpers).map(i => ({ id: String(i), name: who[i] || String(i) })) : [], committee: label(ctx.byId.get(Number(c.committee_id))), head: who[c.head_user_id] || '', events: events.map(e => ({ ...e, participants: parts.filter(p => p.event_id === e.id) })), board: tally([c], events, parts) };
}

// The house totals are for everyone on the page, whichever committee they are in.
async function board(year) {
  const y = int(year) || new Date().getFullYear();
  const comps = list(await competitionRows()).filter(c => String(c.held_on).startsWith(String(y)));
  const events = comps.length ? await all(`house_events?competition_id=in.(${comps.map(c => c.id).join(',')})&select=id,competition_id&order=id.asc`) : [];
  const parts = events.length ? await all(`house_event_participants?event_id=in.(${events.map(e => e.id).join(',')})&select=event_id,house,position,status&order=id.asc`) : [];
  return { year: y, ...tally(comps, events, parts), competitions: comps.map(c => ({ name: c.name, houses: tally([c], events, parts).houses })).filter(c => c.houses.length) };
}

// The events of one competition copied into another; the students too if asked, but never the places.
async function copyEvent(event, competitionId, name, people, by) {
  const made = await db('house_events', { method: 'POST', body: { competition_id: competitionId, name, category: event.category, created_by: by }, prefer: 'return=representation' });
  if (people) {
    const parts = await all(`house_event_participants?event_id=eq.${event.id}&select=student_id,student_name,class,section,roll,group_name,house,status&order=id.asc`);
    if (parts.length) await db('house_event_participants', { method: 'POST', prefer: 'return=minimal', body: parts.map(p => ({ ...p, event_id: made[0].id, added_by: by })) });
  }
  return made[0].id;
}

async function addStudents(eventId, rows, by) {
  if (!rows.length) return 0;
  const made = await db('house_event_participants?on_conflict=event_id,student_id', {
    method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation',
    body: rows.map(s => ({ event_id: eventId, student_id: s.student_id, student_name: s.student_name || '', class: s.class || '', section: s.section || '', roll: String(s.roll ?? ''), group_name: s.group || '', house: houseOf(s.house), added_by: by })),
  });
  return list(made).length;
}
const brief = s => ({ student_id: s.student_id, name: s.student_name, class: s.class, section: s.section || '', roll: s.roll ?? '', group: s.group || '', version: s.version || '', shift: s.shift || '', session: s.session || '' });

const ACTIONS = {
  async me(ctx, p, session) {
    const run = ctx.committees.filter(g => ctx.mayRun(g) && (g.status === 'active' || (ctx.everything && g.status !== 'archived')));
    return { show: true, can_add: run.length > 0, view_only: ctx.viewOnly };
  },
  async home(ctx) { return { competitions: await home(ctx) }; },
  async board(ctx, p) { return { board: await board(p.year) }; },
  async detail(ctx, p) { return { competition: await detail(ctx, p.id) }; },
  // What the forms need: the committees I may use, the staff to pick a head from, the classes and sections.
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
  async competition_save(ctx, p, session) {
    const old = p.id ? await competitionOf(ctx, p.id, { change: true }) : null;
    const committee_id = int(p.committee_id);
    if (!(old && Number(old.committee_id) === committee_id) && !ctx.mayRun(ctx.byId.get(committee_id))) refuse(ctx.viewOnly ? READ_ONLY_MESSAGE : 'Pick a committee you belong to.');
    const row = {
      committee_id, name: clip(p.name, 150), head_title: HEAD_TITLES.includes(p.head_title) ? p.head_title : HEAD_TITLES[0], head_user_id: clip(p.head_user_id, 40), description: clip(p.description, 1000),
      points_first: num(p.points_first, 3), points_second: num(p.points_second, 2), points_third: num(p.points_third, 1), points_participation: num(p.points_participation, 0),
      ...(/^\d{4}-\d{2}-\d{2}$/.test(p.held_on) ? { held_on: p.held_on } : {}),
    };
    if (!row.name) refuse('Give the competition a name.');
    if (old) { await db(`house_competitions?id=eq.${old.id}`, { method: 'PATCH', body: row, prefer: 'return=minimal' }); return { id: old.id }; }
    const made = await db('house_competitions', { method: 'POST', body: { ...row, created_by: session.id }, prefer: 'return=representation' });
    return { id: made[0].id };
  },
  async competition_status(ctx, p) {
    const c = await competitionOf(ctx, p.id, { change: true });
    await db(`house_competitions?id=eq.${c.id}`, { method: 'PATCH', body: { status: p.closed ? 'closed' : 'open' }, prefer: 'return=minimal' });
    return { id: c.id };
  },
  async competition_delete(ctx, p) {
    const c = await competitionOf(ctx, p.id, { change: true });
    await db(`house_competitions?id=eq.${c.id}`, { method: 'DELETE', prefer: 'return=minimal' });
    return {};
  },
  // The committee gives or takes back permission to enter things in one competition.
  async helper_set(ctx, p) {
    const c = await competitionOf(ctx, p.id);
    if (!c.grant) refuse(ctx.viewOnly ? READ_ONLY_MESSAGE : 'Only the committee can give permission.');
    const id = clip(p.user_id, 40);
    if (!id) refuse('Pick a person from the list.');
    const helpers = list(c.helpers).map(String).filter(i => i !== id);
    if (p.allow) {
      if (!(await names([id]))[id]) refuse('Pick a person from the staff list.');
      helpers.push(id);
    }
    await db(`house_competitions?id=eq.${c.id}`, { method: 'PATCH', body: { helpers }, prefer: 'return=minimal' });
    return {};
  },
  async competition_copy(ctx, p, session) {
    const c = await competitionOf(ctx, p.id, { change: true });
    if (!ctx.mayRun(ctx.byId.get(Number(c.committee_id)))) refuse('Only the committee can copy this.');
    const made = await db('house_competitions', { method: 'POST', prefer: 'return=representation', body: {
      committee_id: c.committee_id, name: clip(`${c.name} (copy)`, 150), head_title: c.head_title, head_user_id: c.head_user_id, description: c.description,
      points_first: c.points_first, points_second: c.points_second, points_third: c.points_third, points_participation: c.points_participation, created_by: session.id,
    } });
    const events = list(await db(`house_events?competition_id=eq.${c.id}&select=*&order=id.asc`));
    for (const e of events) await copyEvent(e, made[0].id, e.name, !!p.people, session.id);
    return { id: made[0].id };
  },
  // Into the same competition (named “copy”) or into another one the person may enter things in.
  async event_copy(ctx, p, session) {
    const { event } = await eventOf(ctx, p.id);
    const target = await competitionOf(ctx, p.competition_id, { change: true, input: true, open: true });
    const name = target.id === event.competition_id ? clip(`${event.name} (copy)`, 150) : event.name;
    return { id: await copyEvent(event, target.id, name, !!p.people, session.id), competition_id: target.id };
  },
  async event_save(ctx, p, session) {
    const name = clip(p.name, 150), category = clip(p.category, 80);
    if (!name) refuse('Give the event a name.');
    if (p.id) {
      const { event } = await eventOf(ctx, p.id, { change: true, input: true, open: true });
      await db(`house_events?id=eq.${event.id}`, { method: 'PATCH', body: { name, category }, prefer: 'return=minimal' });
      return { id: event.id };
    }
    const c = await competitionOf(ctx, p.competition_id, { change: true, input: true, open: true });
    const made = await db('house_events', { method: 'POST', body: { competition_id: c.id, name, category, created_by: session.id }, prefer: 'return=representation' });
    return { id: made[0].id };
  },
  async event_delete(ctx, p) {
    const { event } = await eventOf(ctx, p.id, { change: true, open: true });
    await db(`house_events?id=eq.${event.id}`, { method: 'DELETE', prefer: 'return=minimal' });
    return {};
  },
  // A student ID card: its code is comma separated and the first value is the student ID.
  async add_by_code(ctx, p, session) {
    const { event } = await eventOf(ctx, p.event_id, { change: true, input: true, open: true });
    const id = clip(String(p.code ?? '').split(',')[0], 40);
    if (!id) refuse('Could not read a student ID from that code.');
    const s = (await students(`student_id=eq.${enc(id)}`))[0];
    if (!s) refuse(`No student found with ID ${id}.`);
    const added = await addStudents(event.id, [s], session.id);
    return { added, student: brief(s) };
  },
  // Class + section + roll (+ group). One student per roll is added at once; where several share a roll,
  // they are sent back so the person picks.
  async add_by_roll(ctx, p, session) {
    const { event } = await eventOf(ctx, p.event_id, { change: true, input: true, open: true });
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
    const added = await addStudents(event.id, sure, session.id);
    return { added, already: sure.length - added, choose, missing };
  },
  async add_students(ctx, p, session) {
    const { event } = await eventOf(ctx, p.event_id, { change: true, input: true, open: true });
    const ids = list(p.student_ids).map(i => clip(i, 40)).filter(Boolean).slice(0, 60);
    if (!ids.length) refuse('Pick a student.');
    return { added: await addStudents(event.id, await students(`student_id=${quoted(ids)}`), session.id) };
  },
  // status: listed / selected / reserve. position: 1, 2, 3 or 0 to clear.
  async participant_set(ctx, p) {
    const row = list(await db(`house_event_participants?id=eq.${int(p.id)}&select=id,event_id,student_id,house,position,status`))[0];
    if (!row) refuse('That student is not on the list any more.');
    await eventOf(ctx, row.event_id, { change: true, input: true, open: true });
    const body = {};
    if (['listed', 'selected', 'reserve'].includes(p.status)) { body.status = p.status; if (p.status === 'reserve') body.position = null; }
    if (p.position !== undefined) {
      body.position = [1, 2, 3].includes(Number(p.position)) ? Number(p.position) : null;
      if (body.position) {
        body.status = 'selected';
        const s = (await students(`student_id=eq.${enc(row.student_id)}`))[0];   // the house may have been set since
        if (s && houseOf(s.house)) body.house = houseOf(s.house);
      }
    }
    if (!Object.keys(body).length) refuse('Nothing to change.');
    await db(`house_event_participants?id=eq.${row.id}`, { method: 'PATCH', body, prefer: 'return=minimal' });
    return {};
  },
  async participant_remove(ctx, p) {
    const row = list(await db(`house_event_participants?id=eq.${int(p.id)}&select=id,event_id`))[0];
    if (!row) return {};
    await eventOf(ctx, row.event_id, { change: true, input: true, open: true });
    await db(`house_event_participants?id=eq.${row.id}`, { method: 'DELETE', prefer: 'return=minimal' });
    return {};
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
