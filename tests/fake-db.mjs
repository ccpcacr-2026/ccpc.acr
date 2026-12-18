// A tiny in-memory stand-in for the PostgREST calls used by lib/distribute-api.mjs (tests only).
// Understands: eq. in. gte. gt. lt. is.null ilike. filters, select with nested embeds (alias:table(cols)),
// order, limit, POST / PATCH / DELETE with Prefer: return=representation.
const REL = {   // table -> embed name -> [other table, local key, foreign key, many]
  terms: { calendar: ['term_calendars', 'calendar_id', 'id', false] },
  term_calendars: { terms: ['terms', 'id', 'calendar_id', true] },
  lesson_schedules: { tracks: ['lesson_schedule_tracks', 'id', 'schedule_id', true], link: ['lesson_subject_links', 'link_id', 'id', false], term: ['terms', 'term_id', 'id', false] },
  lesson_schedule_items: { schedule: ['lesson_schedules', 'schedule_id', 'id', false] },
};

export function makeDb(seed = {}) {
  const tables = {};
  const ids = {};
  for (const [t, rows] of Object.entries(seed)) { tables[t] = rows.map(r => ({ ...r })); ids[t] = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0); }
  const get = t => (tables[t] ||= []);

  const splitTop = s => { const out = []; let d = 0, cur = ''; for (const c of s) { if (c === '(') d++; if (c === ')') d--; if (c === ',' && !d) { out.push(cur); cur = ''; } else cur += c; } if (cur) out.push(cur); return out; };
  function project(table, row, sel) {
    if (!sel || sel === '*') return { ...row };
    const out = {};
    for (const part of splitTop(sel)) {
      const m = part.match(/^(?:(\w+):)?(\w+)\((.*)\)$/);
      if (m) {
        const name = m[2], alias = m[1] || name, rel = (REL[table] || {})[name] || (REL[table] || {})[alias];
        if (!rel) throw new Error(`fake-db: no relation ${table}.${name}`);
        const [other, lk, fk, many] = rel;
        const found = get(other).filter(o => String(o[fk]) === String(row[lk]));
        out[alias] = many ? found.map(o => project(other, o, m[3])) : (found[0] ? project(other, found[0], m[3]) : null);
      } else if (part === '*') Object.assign(out, row);
      else out[part] = row[part];
    }
    return out;
  }
  const norm = v => (v == null ? v : String(v).slice(0, 10) === String(v) || /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v).slice(0, 10) : v);
  function test(row, key, expr) {
    const i = expr.indexOf('.'), op = expr.slice(0, i), val = expr.slice(i + 1), cell = row[key];
    if (op === 'eq') return String(cell) === val;
    if (op === 'in') return val.slice(1, -1).split(',').map(x => decodeURIComponent(x)).includes(String(cell));
    if (op === 'gte') return String(norm(cell)) >= val;
    if (op === 'lte') return String(norm(cell)) <= val;
    if (op === 'gt') return String(norm(cell)) > val;
    if (op === 'lt') return String(norm(cell)) < val;
    if (op === 'is') return val === 'null' ? cell == null : false;
    if (op === 'ilike') return String(cell || '').toLowerCase().includes(val.replace(/\*/g, '').toLowerCase());
    throw new Error('fake-db: filter ' + op);
  }
  const calls = [];
  async function sb(path, { schema, method = 'GET', body } = {}) {
    calls.push({ path, method });
    const [table, qs = ''] = path.split('?');
    const params = qs.split('&').filter(Boolean).map(p => { const j = p.indexOf('='); return [p.slice(0, j), decodeURIComponent(p.slice(j + 1))]; });
    const get1 = k => (params.find(p => p[0] === k) || [])[1];
    let rows = get(table);
    const filters = params.filter(([k]) => !['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k));
    const match = r => filters.every(([k, v]) => test(r, k, v));
    if (method === 'POST') {
      const list = Array.isArray(body) ? body : [body], made = [];
      for (const b of list) {
        const row = { ...b };
        if (!('id' in row) && (table !== 'student_group_members')) row.id = ids[table] = (ids[table] || 0) + 1;
        if (table === 'lesson_schedule_items') { if (get(table).some(r => r.track_id === row.track_id && r.class_date === row.class_date && r.period_label === row.period_label && r.slot_no === row.slot_no)) throw new Error('duplicate key ' + table); }
        if (table === 'term_calendars' && !row.session) row.session = String(new Date().getFullYear());
        get(table).push(row); made.push(row);
      }
      return made.map(r => ({ ...r }));
    }
    if (method === 'PATCH') { const hit = rows.filter(match); hit.forEach(r => Object.assign(r, body)); return hit.map(r => ({ ...r })); }
    if (method === 'DELETE') {
      const del = rows.filter(match); tables[table] = rows.filter(r => !del.includes(r));
      // cascade the way the real foreign keys do
      const cascade = { term_calendars: [['terms', 'calendar_id']], terms: [['lesson_schedules', 'term_id']], lesson_schedules: [['lesson_schedule_tracks', 'schedule_id'], ['lesson_schedule_items', 'schedule_id'], ['lesson_taught_marks', 'schedule_id'], ['lesson_schedule_log', 'schedule_id']], lesson_schedule_tracks: [['lesson_schedule_items', 'track_id']], student_groups: [['student_group_members', 'group_id']] };
      for (const [child, fk] of cascade[table] || []) for (const d of del) await sb(`${child}?${fk}=eq.${d.id}`, { method: 'DELETE' });
      return [];
    }
    rows = rows.filter(match);
    const order = get1('order');
    if (order) { const [col, dir] = order.split('.'); rows = rows.slice().sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (dir === 'desc' ? -1 : 1)); }
    const lim = get1('limit'); if (lim) rows = rows.slice(0, Number(lim));
    return rows.map(r => project(table, r, get1('select')));
  }
  return { sb, tables, calls, get };
}
