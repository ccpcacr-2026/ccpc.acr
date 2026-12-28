// The Live Classes dashboard: who should be in each class, who punched, and the student counts.
import { PERIOD_ORDER, periodRange } from './period-times.mjs';

export const LATE_AFTER = 15;  // minutes after the period starts
export const AUTO_CLOSE = 45;  // a punch with no exit is closed this long after it began
export const VACANT_AFTER = 55; // a class with no punch-in for longer than this is flagged as having no teacher
const DOUBLE = 2;               // taps closer than this are one tap
const LATE_EXIT = 10;          // minutes after the auto close in which a tap is still the exit
const EARLY = 15;              // a tap this long before the bell still belongs to the period

const up = v => String(v == null ? '' : v).trim().toUpperCase();
const HEADS = { 'NUR.': 'Nursery', NUR: 'Nursery', KG: 'KG', I: 'One', II: 'Two', III: 'Three', IV: 'Four', V: 'Five', VI: 'Six', VII: 'Seven', VIII: 'Eight', IX: 'Nine', X: 'Ten', XI: 'Eleven', XII: 'Twelve' };
const STREAMS = { SC: 'Science', BS: 'Business Studies', HUM: 'Humanities' };

/** How a routine class ("VI-A", "IX-BS-EV", "XI-Sc-A") is written in the student records; null if it can't be told. */
export function studentFilter(className) {
  const parts = String(className || '').trim().split('-');
  // the routine writes some classes in words already ("One-A")
  const head = up(parts[0]), cls = HEADS[head] || Object.values(HEADS).find(w => up(w) === head);
  if (!cls || parts.length < 2) return null;
  if ((head === 'XI' || head === 'XII') && STREAMS[up(parts[1])]) return { cls, section: parts.slice(2).join('-'), group: STREAMS[up(parts[1])], year: head };
  const section = parts.slice(1).join('-');
  return { cls, section: section === 'BS-EV' ? 'BS-E' : section, group: '', year: head };
}

/** Counts for one routine class from live_class_counts rows: the newest session that has students.
 *  A second-year college class still recorded as "Eleven" is the older of the two Eleven sessions. */
export function classCounts(rows, filter) {
  if (!filter) return null;
  const match = cls => (rows || []).filter(r => r.class === cls && r.section === filter.section && (!filter.group || r.grp === filter.group));
  let found = match(filter.cls), older = false;
  if (filter.year === 'XII' && found.reduce((n, r) => n + Number(r.total), 0) < 5) { found = match('Eleven'); older = true; }
  const sessions = [...new Set(found.map(r => r.session).filter(Boolean))].sort();
  if (older && sessions.length < 2) return null;
  const session = older ? sessions[0] : sessions[sessions.length - 1] || '';
  const use = found.filter(r => r.session === session);
  if (!use.length) return null;
  const sum = k => use.reduce((n, r) => n + Number(r[k] || 0), 0);
  return { total: sum('total'), present: sum('present'), out: sum('passed_out'), cls: use[0].class, section: filter.section, group: filter.group, session };
}

/**
 * The day's periods per class, with the teachers expected in each.
 * slots: routine_slots rows of the weekday; adjustments / absences: the day's rows; postponed: [{period_label, class_name}];
 * isHeld(slot) false = no classes for that section today; isFree(slot, teacherIndex) = rotating subject not on.
 */
export function dayPlan({ slots, adjustments, absences, postponed, isHeld, isFree }) {
  const cover = new Map((adjustments || []).map(a => [`${up(a.absent_teacher_shortname)}|${a.period_label}`, a.substitute_teacher_shortname]));
  const away = new Set((absences || []).flatMap(a => (a.periods || []).map(p => `${up(a.teacher_shortname)}|${p}`)));
  const classes = new Map();
  (slots || []).forEach(slot => {
    const key = slot.class_name;
    const c = classes.get(key) || { name: key, section: slot.section, periods: [] };
    classes.set(key, c);
    if (isHeld && !isHeld(slot)) return;
    if ((postponed || []).some(x => x.period_label === slot.period_label && (!x.class_name || x.class_name === key))) return;
    const teachers = [];
    let uncovered = false;
    (slot.teacher_shortnames || []).forEach((sn, i) => {
      if (isFree && isFree(slot, i)) return;
      const id = `${up(sn)}|${slot.period_label}`;
      if (cover.has(id)) teachers.push({ shortname: cover.get(id), for: sn });
      else if (away.has(id)) uncovered = true;
      else teachers.push({ shortname: sn });
    });
    if (teachers.length || uncovered) c.periods.push({ period: slot.period_label, subject: slot.subject || '', teachers, uncovered: uncovered && !teachers.length });
  });
  classes.forEach(c => c.periods.sort((a, b) => PERIOD_ORDER.indexOf(a.period) - PERIOD_ORDER.indexOf(b.period)));
  return [...classes.values()];
}

/**
 * Taps (any order) as in/out punches. Per teacher: a tap on another device means they have moved to the next
 * class, so the earlier punch closes there and a new one starts. Across teachers: a punch-in on a device
 * closes whoever else is still in on it (replacedBy), unless shares(open, tap) says both belong there.
 * anyElse(name, in, at): a tap on another device is just the exit (combined class, no fixed room).
 * begun(name, in, at): a later period of theirs has started; until then a same-device tap just after their
 * punch was closed for them is a late exit.
 */
export function pairAll(taps, { anyElse = () => false, begun = () => false, shares = () => false } = {}) {
  const punches = [], teachers = new Map();
  const of = name => teachers.get(name) || teachers.set(name, { open: null, lapsed: null, lastOut: -Infinity }).get(name);
  const close = (t, out, how) => { punches.push({ ...t.open, out, ...how }); t.open = null; };
  const shut = (t, out, how) => { t.lapsed = { in: t.open.in, out, device: t.open.device }; close(t, out, how); };
  const expire = (t, at) => { if (t.open && at - t.open.in > AUTO_CLOSE) shut(t, t.open.in + AUTO_CLOSE, { auto: true }); };
  const start = (name, tap) => {
    teachers.forEach((other, who) => {
      expire(other, tap.at);
      if (who !== name && other.open && tap.device && other.open.device === tap.device && !shares(other.open, tap)) {
        shut(other, tap.at, { replacedBy: tap.shortname });
      }
    });
    of(name).open = { shortname: tap.shortname, in: tap.at, device: tap.device };
  };
  [...taps].sort((a, b) => a.at - b.at).forEach(tap => {
    const name = up(tap.shortname), t = of(name);
    if (t.open && tap.at - t.open.in < DOUBLE) return;
    expire(t, tap.at);
    if (!t.open) {
      const late = t.lapsed && tap.device === t.lapsed.device && tap.at - t.lapsed.out < LATE_EXIT && !begun(name, t.lapsed.in, tap.at);
      t.lapsed = null;
      if (!late && tap.at - t.lastOut >= DOUBLE) start(name, tap);
    } else if (tap.device !== t.open.device && !anyElse(name, t.open.in, tap.at)) {
      close(t, tap.at, { moved: true });
      start(name, tap);
    } else { close(t, tap.at); t.lastOut = tap.at; }
  });
  teachers.forEach(t => { if (t.open) punches.push({ ...t.open, out: null }); });
  return punches.sort((a, b) => a.in - b.in);
}

const hm = v => { const [h, m] = String(v).split(':').map(Number); return h * 60 + m; };

/**
 * Which classes a device serves at a moment, from the device_health rows. A class with an activation time
 * ("Six-A=08:00-10:00") counts only inside it. Returns (deviceHash, at) => ['Six-A', ...].
 */
export function deviceRooms(rows) {
  const devices = new Map();
  (rows || []).forEach(d => {
    if (!d.device_hash || devices.has(d.device_hash)) return; // newest row first
    const clean = v => String(v || '').replace(/~/g, '-').trim();
    const keys = [];
    if (d.assigned_class && d.assigned_section) keys.push(`${clean(d.assigned_class)}-${clean(d.assigned_section)}`);
    String(d.assigned_extra_classes || '').split(',').forEach(e => {
      const [cls, sec] = e.trim().split('-');
      if (cls && sec) keys.push(`${clean(cls)}-${clean(sec)}`);
    });
    const times = new Map();
    String(d.assigned_class_times || '').split(',').forEach(x => {
      const m = x.trim().match(/^(.*)=(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/);
      if (m) times.set(clean(m[1]), [hm(m[2]), hm(m[3])]);
    });
    devices.set(d.device_hash, [...new Set(keys)].map(key => ({ key, time: times.get(key) })));
  });
  return (hash, at) => (devices.get(hash) || []).filter(c => !c.time || (at >= c.time[0] && at < c.time[1])).map(c => c.key);
}

/**
 * Give every expected teacher a state from the day's punches, and every class the teachers in it now
 * (active), its latest punch-in and whether it has been without a teacher too long (vacant).
 * taps: [{ shortname, at (minutes), device }]; now: minutes today (1440 past day, -1 future day);
 * rooms(device, at): the routine classes that device is in. Returns the punches that belong to no period.
 */
export function applyPunches(classes, taps, { season, date, now, carded, rooms = () => [] }) {
  // A teacher down for two or more classes at the same time teaches them together, in whichever room:
  // one punch (from any device) counts for all of them.
  const wanted = new Map();
  classes.forEach(c => c.periods.forEach(period => {
    const range = periodRange(c.section, period.period, season, date);
    if (!range) return;
    Object.assign(period, range);
    period.teachers.forEach(t => {
      const key = `${up(t.shortname)}|${range.start}|${range.end}`;
      const w = wanted.get(key) || { name: up(t.shortname), start: range.start, end: range.end, seats: [] };
      wanted.set(key, w);
      w.seats.push({ t, cls: c.name });
    });
  }));
  const periodsOf = name => [...wanted.values()].filter(w => w.name === name);
  // the period a teacher is in (or about to start) at that moment
  const current = (name, at) => periodsOf(up(name)).filter(w => at >= w.start - EARLY && at < w.end).sort((a, b) => b.start - a.start)[0];
  const list = pairAll(taps || [], {
    anyElse: (name, from, at) => {
      const now = periodsOf(name).find(w => w.seats.length > 1 && from >= w.start - EARLY && from < w.end);
      // once the teacher's next period has begun, a tap elsewhere is the move to it
      return !!now && !periodsOf(name).some(w => w.start > now.start && at >= w.start - 3 && at < w.end);
    },
    begun: (name, from, at) => periodsOf(name).some(w => w.start > from + EARLY && at >= w.start - 3),
    shares: (open, tap) => {
      const a = current(open.shortname, tap.at), b = current(tap.shortname, tap.at);
      const same = !!a && !!b && a.seats.some(x => b.seats.some(y => y.cls === x.cls));
      // one device for two classes at once: only a teacher of the same class takes over
      return rooms(tap.device, tap.at).length > 1 ? !same || a.start === b.start : same && a.start === b.start;
    },
  }).map(p => {
    const lapsed = p.out == null && now - p.in >= AUTO_CLOSE;
    return { ...p, out: lapsed ? p.in + AUTO_CLOSE : p.out, auto: !!p.auto || lapsed, moved: !!p.moved, used: false };
  });
  [...wanted.values()].sort((a, b) => a.start - b.start).forEach(({ name, start, end, seats }) => {
    const hit = list.filter(p => !p.used && up(p.shortname) === name && p.in >= start - EARLY && p.in < end)
      .sort((a, b) => Math.abs(a.in - start) - Math.abs(b.in - start))[0];
    if (hit) { hit.used = true; hit.seats = seats.map(x => x.cls); }
    seats.forEach(({ t, cls }) => {
      if (seats.length > 1) t.combined = seats.map(x => x.cls).filter(x => x !== cls);
      if (hit) {
        Object.assign(t, { in: hit.in, out: hit.out, auto: hit.auto, moved: hit.moved, state: hit.in > start + LATE_AFTER ? 'late' : 'ok' });
        if (hit.replacedBy) t.replacedBy = hit.replacedBy;
      } else t.state = now < start ? 'upcoming' : carded && !carded.has(name) ? 'nocard' : now > start + LATE_AFTER ? 'missing' : 'due';
    });
  });

  // Where each punch was made: all of a combined class, else the device's one class, else the routine's.
  const byName = new Map(classes.map(c => [c.name, Object.assign(c, { active: [], lastIn: null, vacant: 0 })]));
  list.forEach(p => {
    const room = rooms(p.device, p.in);
    const where = p.seats && p.seats.length > 1 ? p.seats : room.length === 1 ? room : p.seats || [];
    where.forEach(name => {
      const c = byName.get(name);
      if (!c) return;
      c.lastIn = Math.max(c.lastIn == null ? p.in : c.lastIn, p.in);
      if (p.out == null && p.in <= now) c.active.push({ shortname: p.shortname, in: p.in });
    });
  });
  classes.forEach(c => {
    // periods that follow each other without a break
    let block = null, end = -Infinity, running = null;
    c.periods.forEach(p => {
      if (p.start == null) return;
      if (p.start > end + 10) block = p.start;
      end = p.end;
      if (now >= p.start && now < p.end) running = { p, block };
    });
    if (!running || c.active.length) return;
    // a class whose teachers have no card yet cannot punch, so it is not flagged
    if (running.p.teachers.length && running.p.teachers.every(t => t.state === 'nocard')) return;
    const since = now - Math.max(running.block, c.lastIn == null ? -Infinity : c.lastIn);
    if (since > VACANT_AFTER) c.vacant = since;
  });
  return list.filter(p => !p.used).map(({ used, device, seats, ...p }) => p);
}
