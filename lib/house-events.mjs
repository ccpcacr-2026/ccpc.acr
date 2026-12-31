// Rules of Events & House Points that need no database, so they can be tested alone.
export const HEAD_TITLES = ['Chairman', 'Coordinator', 'Convener'];

export const houseOf = v => { const h = String(v ?? '').trim(); return /^[-–—]*$/.test(h) || /^(null|none|n\/a)$/i.test(h) ? '' : h; };

// May this person run the events of committee row `row`? Its own members, and the members of the main
// committee (same name, no sub-committee) above it.
export function canRun(committees, row, userId) {
  if (!row) return false;
  const has = g => Array.isArray(g.members_list) && g.members_list.some(m => String(m.user_id) === String(userId));
  if (has(row)) return true;
  const name = String(row.committee_name || '').trim().toLowerCase();
  return committees.some(g => !String(g.sub_committee || '').trim() && String(g.committee_name || '').trim().toLowerCase() === name && has(g));
}

// Non-teaching users enter nothing on membership alone; a teacher is known by the account role or staff category.
export const isTeaching = (roles, category) => (roles || []).includes('Teacher') || /^teach/i.test(String(category || '').trim());

// The chairman (first name) of this committee, or of the main committee above it.
export function isChairman(committees, row, userId) {
  const first = g => Array.isArray(g.members_list) && g.members_list[0] && String(g.members_list[0].user_id) === String(userId);
  if (!row) return false;
  const name = String(row.committee_name || '').trim().toLowerCase();
  return !!first(row) || committees.some(g => !String(g.sub_committee || '').trim() && String(g.committee_name || '').trim().toLowerCase() === name && first(g));
}

// Someone the committee has given permission to enter things in this competition.
export const isHelper = (comp, userId) => Array.isArray(comp && comp.helpers) && comp.helpers.map(String).includes(String(userId));

// "3, 7 12" → [3, 7, 12]
export const parseRolls = text => [...new Set(String(text ?? '').split(/[^0-9]+/).filter(Boolean).map(Number))].slice(0, 60);

// An item and everything above it, nearest first.
export function chainOf(byId, node) {
  const out = [];
  for (let n = node; n && out.length < 20 && !out.includes(n); n = byId.get(n.parent_id)) out.push(n);
  return out;
}

// The points one participant earns. Only competitions give points: a place counts as soon as it is entered,
// the participation point only once the competition has a winner. Reserves earn nothing.
export function pointsOf(comp, p, held) {
  if (comp.kind === 'event' || p.status === 'reserve') return 0;
  if (p.position) return Number(comp[['points_first', 'points_second', 'points_third'][p.position - 1]]) || 0;
  return held ? Number(comp.points_participation) || 0 : 0;
}

export function tally(items, participants) {
  const item = new Map(items.map(c => [c.id, c]));
  const held = new Set(participants.filter(p => p.position).map(p => p.node_id));
  const houses = new Map();
  let noHouse = 0;
  for (const p of participants) {
    const c = item.get(p.node_id);
    if (!c || c.kind === 'event') continue;
    const pts = pointsOf(c, p, held.has(p.node_id));
    if (!pts && !p.position) continue;
    const house = houseOf(p.house);
    if (!house) { noHouse += 1; continue; }
    const h = houses.get(house) || { house, points: 0, first: 0, second: 0, third: 0, joined: 0 };
    h.points += pts;
    if (p.position) h[['first', 'second', 'third'][p.position - 1]] += 1; else h.joined += 1;
    houses.set(house, h);
  }
  return { houses: [...houses.values()].sort((a, b) => b.points - a.points || b.first - a.first || b.second - a.second || a.house.localeCompare(b.house)), noHouse };
}
