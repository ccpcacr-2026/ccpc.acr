// The Live Classes dashboard: who should be in each class, who punched, and the student counts.
import { PERIOD_ORDER, periodRange } from './period-times.mjs';

export const LATE_AFTER = 15;  // minutes after the period starts
export const AUTO_CLOSE = 45;  // a punch with no exit is closed this long after it began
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
 * One teacher's taps (in time order) as in/out punches. A tap on another device means they have moved to the
 * next class: the earlier one closes there and a new one starts. A combined class has no fixed room, so
 * anyElse(in, at) says when a tap on another device is just the exit. begun(in, at) says whether a later
 * period of theirs has started: until then, a tap on the same device just after the auto close is a late exit.
 */
export function pairTaps(taps, anyElse = () => false, begun = () => false) {
  const punches = [];
  let open = null, lapsed = null, lastOut = -Infinity;
  const close = (out, how) => { punches.push({ ...open, out, ...how }); open = null; };
  [...taps].sort((a, b) => a.at - b.at).forEach(t => {
    if (open && t.at - open.in < DOUBLE) return;
    if (open && t.at - open.in > AUTO_CLOSE) {
      lapsed = { in: open.in, out: open.in + AUTO_CLOSE, device: open.device };
      close(lapsed.out, { auto: true });
    }
    if (!open) {
      const lateExit = lapsed && t.device === lapsed.device && t.at - lapsed.out < LATE_EXIT && !begun(lapsed.in, t.at);
      lapsed = null;
      if (!lateExit && t.at - lastOut >= DOUBLE) open = { shortname: t.shortname, in: t.at, device: t.device };
    } else if (t.device !== open.device && !anyElse(open.in, t.at)) {
      close(t.at, { moved: true });
      open = { shortname: t.shortname, in: t.at, device: t.device };
    } else { close(t.at); lastOut = t.at; }
  });
  if (open) punches.push({ ...open, out: null });
  return punches;
}

/**
 * Give every expected teacher a state from the day's punches.
 * taps: [{ shortname, at (minutes), device }]; now: minutes today (1440 past day, -1 future day).
 * Returns the punches that belong to no period.
 */
export function applyPunches(classes, taps, { season, date, now, carded }) {
  // A teacher down for two or more classes at the same time teaches them together, in whichever room:
  // one punch (from any device) counts for all of them.
  const wanted = new Map();
  classes.forEach(c => c.periods.forEach(period => {
    const range = periodRange(c.section, period.period, season, date);
    if (range) Object.assign(period, range);
    if (!range) return;
    period.teachers.forEach(t => {
      const key = `${up(t.shortname)}|${range.start}|${range.end}`;
      const w = wanted.get(key) || { name: up(t.shortname), start: range.start, end: range.end, seats: [] };
      wanted.set(key, w);
      w.seats.push({ t, cls: c.name });
    });
  }));
  const byTeacher = new Map();
  (taps || []).forEach(t => { const k = up(t.shortname); byTeacher.set(k, [...(byTeacher.get(k) || []), t]); });
  const list = [...byTeacher].flatMap(([name, mine]) => {
    const periods = [...wanted.values()].filter(w => w.name === name);
    const exit = (from, at) => {
      const now = periods.find(w => w.seats.length > 1 && from >= w.start - EARLY && from < w.end);
      // once the teacher's next period has begun, a tap elsewhere is the move to it
      return !!now && !periods.some(w => w.start > now.start && at >= w.start - 3 && at < w.end);
    };
    const begun = (from, at) => periods.some(w => w.start > from + EARLY && at >= w.start - 3);
    return pairTaps(mine, exit, begun);
  }).map(p => {
    const lapsed = p.out == null && now - p.in >= AUTO_CLOSE;
    return { ...p, out: lapsed ? p.in + AUTO_CLOSE : p.out, auto: !!p.auto || lapsed, moved: !!p.moved, used: false };
  });
  [...wanted.values()].sort((a, b) => a.start - b.start).forEach(({ name, start, end, seats }) => {
    const hit = list.filter(p => !p.used && up(p.shortname) === name && p.in >= start - EARLY && p.in < end)
      .sort((a, b) => Math.abs(a.in - start) - Math.abs(b.in - start))[0];
    if (hit) hit.used = true;
    seats.forEach(({ t, cls }) => {
      if (seats.length > 1) t.combined = seats.map(x => x.cls).filter(x => x !== cls);
      if (hit) Object.assign(t, { in: hit.in, out: hit.out, auto: hit.auto, moved: hit.moved, state: hit.in > start + LATE_AFTER ? 'late' : 'ok' });
      else t.state = now < start ? 'upcoming' : carded && !carded.has(name) ? 'nocard' : now > start + LATE_AFTER ? 'missing' : 'due';
    });
  });
  return list.filter(p => !p.used).map(({ used, device, ...p }) => p);
}
