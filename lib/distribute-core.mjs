// Lesson distribution: pure rules, no database. Used by app/api/distribute/route.js and tested in
// scripts/tests (node). A "plan" is one teacher-track of one class-section's subject part for one term:
//   { slots:[{date,period}], cells:[[lesson,...]], kind:['L'|'R',...], held:[bool,...], overflow:[lesson,...] }
// A lesson is an opaque object: { key, topic?, pinned?, added? }.  kind 'R' = reserve class.
// Everything returns a NEW plan; nothing is changed in place.

export const PERIOD_ORDER = ['1st', '2nd', '3rd', '4th/junior tiffin', '4th/senior tiffin', '5th', '6th', '7th'];
export const PAST_EDITABLE = 2;          // the last 2 previous classes can still be fixed
export const LOW_SHARE = 0.2;            // "low" when the spare left is 20% or less of the first reserve
export const HEAVY_SHARE = 0.25;         // "heavy" when more than 25% of the next 4 weeks need two lessons

const clone = v => JSON.parse(JSON.stringify(v));
export const normKey = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9ঀ-৿]+/g, '');
const periodRank = p => { const i = PERIOD_ORDER.indexOf(p); return i < 0 ? 99 : i; };

// ── dates ───────────────────────────────────────────────────────────────────────────────────────
const toUtc = iso => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d); };
const isoOf = ms => new Date(ms).toISOString().slice(0, 10);
export const weekdayOf = iso => new Date(toUtc(iso)).getUTCDay();      // 0 = Sunday, like routine_slots.day_of_week
const inRange = (d, a, b) => !!a && !!b && d >= String(a).slice(0, 10) && d <= String(b).slice(0, 10);

// ── Rotating pairs (Library/PS, P.Edu./CE, and any pair added in the routine settings) ──────────────
// One routine cell holds two subjects taught by two teachers. Days 1-15 of a month the "first" subject runs and
// the "second" subject's teacher is free; from the 16th the second runs and the first's teacher is free.
// Admin, Cord or VP can set a subject for one day or a range of days.
// Setting (teacher_staff.system_settings key rotating_subjects):
//   { pairs: [{ first: ['Library','Lib'], second: ['PS','Public Speaking'] }, ...], days: [{ from, to, subject }] }
export const ROTATION_KEY = 'rotating_subjects';
export const DEFAULT_ROTATION = {
  pairs: [{ first: ['Library', 'Lib'], second: ['PS', 'Public Speaking'] }, { first: ['P.Edu.', 'Physical Education'], second: ['CE'] }],
  days: [],
};
/** Setting -> ready to use: names are compared by normKey; every day of a range is looked up by date string. */
export function makeRotation(setting) {
  const src = setting && Array.isArray(setting.pairs) ? setting : DEFAULT_ROTATION;
  const keys = list => new Set((Array.isArray(list) ? list : String(list || '').split(',')).map(normKey).filter(Boolean));
  const pairs = src.pairs.map(p => ({ first: keys(p.first), second: keys(p.second) })).filter(p => p.first.size && p.second.size);
  const days = (Array.isArray(src.days) ? src.days : []).filter(d => d && d.from && d.subject).map(d => ({ from: String(d.from).slice(0, 10), to: String(d.to || d.from).slice(0, 10), subject: String(d.subject).trim() }));
  return { pairs, days };
}
const DEFAULT_ROT = makeRotation(DEFAULT_ROTATION);
/** The pair a two-part cell belongs to, as { first, second } part names, or null. */
export function rotationPair(parts, rot = DEFAULT_ROT) {
  if (!Array.isArray(parts) || parts.length !== 2) return null;
  const [a, b] = parts.map(normKey);
  for (const p of rot.pairs) {
    if (p.first.has(a) && p.second.has(b)) return { first: parts[0], second: parts[1] };
    if (p.first.has(b) && p.second.has(a)) return { first: parts[1], second: parts[0] };
  }
  return null;
}
/** The subject set for this date (the last range that covers it), or ''. */
export function daySubject(rot, date) {
  const d = String(date).slice(0, 10); let out = '';
  for (const r of rot.days) if (d >= r.from && d <= r.to) out = r.subject;
  return out;
}
/** The subject a rotating cell is on that date: one of its two parts, or the subject set for that day. */
export function activePart(parts, date, rot = DEFAULT_ROT) {
  const pair = rotationPair(parts, rot), set = daySubject(rot, date);
  if (set) return parts.find(p => normKey(p) === normKey(set)) || set;
  return pair ? (Number(String(date).slice(8, 10)) <= 15 ? pair.first : pair.second) : parts[0];
}
/** Does a class of this part (when it comes from a rotating cell) happen on this date? */
export function libPsHappens(part, date, rot = DEFAULT_ROT) {
  const k = normKey(part), inFirst = rot.pairs.some(p => p.first.has(k)), inSecond = rot.pairs.some(p => p.second.has(k));
  if (!inFirst && !inSecond) return true;
  const set = daySubject(rot, date);
  if (set) return normKey(set) === k;
  return Number(String(date).slice(8, 10)) <= 15 ? inFirst : inSecond;
}

/**
 * Co-taught cells. "Islam/Hindu" taught by two teachers -> one part each, in order.
 * Same number of parts and teachers: pair 1-to-1. One part: every teacher shares it.
 * Anything else (e.g. "Dance/Music" with one teacher): every part is offered to every teacher and
 * `choose` is true: the teacher says once which part(s) they teach.
 */
const GRADES = ['nur', 'kg', 'one', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
/** Class order: Nursery, KG, One ... XII, then the honours classes. */
export const gradeRank = g => { const i = GRADES.indexOf(String(g || '').toLowerCase().replace(/[^a-z].*$/, '').replace(/^nursery$/, 'nur')); return i < 0 ? GRADES.length : i; };
const SUBJECTS = ['bangla', 'english', 'mathematics', 'higher math', 'religion', 'science', 'physics', 'chemistry', 'biology', 'bgs', 'ict'];
/** The usual order of subjects; the rest follow by name. */
export const subjectRank = s => { const n = String(s || '').toLowerCase(), i = SUBJECTS.findIndex(x => n.startsWith(x)); return i < 0 ? SUBJECTS.length : i; };

export function subjectParts(subject, teacherIds = [], teacherShorts = [], date = null, rot = DEFAULT_ROT) {
  const parts = String(subject || '').split('/').map(s => s.trim()).filter(Boolean);
  const ids = (teacherIds || []).map(String), sh = teacherShorts || [];
  if (!parts.length) return [];
  // Rotating pairs (Library/PS, P.Edu./CE ...): with a date only the subject that runs that day is returned.
  if (rotationPair(parts, rot)) {
    const pairs = ids.length === parts.length
      ? parts.map((part, i) => ({ part, teacher_ids: [ids[i]], teacher_shorts: sh[i] ? [sh[i]] : [], choose: false }))
      : parts.map(part => ({ part, teacher_ids: ids, teacher_shorts: sh, choose: false }));
    if (!date) return pairs;
    const on = activePart(parts, date, rot), hit = pairs.filter(p => p.part === on);
    return hit.length ? hit : [{ part: on, teacher_ids: ids, teacher_shorts: sh, choose: false }];
  }
  if (parts.length === 1) return [{ part: parts[0], teacher_ids: ids, teacher_shorts: sh, choose: false }];
  if (parts.length === ids.length) return parts.map((part, i) => ({ part, teacher_ids: [ids[i]], teacher_shorts: sh[i] ? [sh[i]] : [], choose: false }));
  return parts.map(part => ({ part, teacher_ids: ids, teacher_shorts: sh, choose: true }));
}

/**
 * Every class of one class-section + subject part in a term.
 * weekdaySlots: { 0:[period labels], 1:[...], ... } (0 = Sunday).
 * Not counted: holidays (institution-wide), the term's exam days and its extra off dates.
 */
export function termClassSlots({ start, end, holidays = new Set(), examStart = null, examEnd = null, offDates = [], weekdaySlots = {}, onlyDay = null }) {
  const off = new Set((offDates || []).map(d => String(d).slice(0, 10)));
  const hol = holidays instanceof Set ? holidays : new Set(holidays || []);
  const slots = [], lost = { holiday: 0, exam: 0, off: 0 };
  if (!start || !end) return { slots, lost };
  for (let ms = toUtc(start); ms <= toUtc(end); ms += 86400000) {
    const date = isoOf(ms);
    const wd = new Date(ms).getUTCDay();
    const periods = (weekdaySlots[wd] || []).filter(p => !onlyDay || onlyDay(date, p, wd)).sort((a, b) => periodRank(a) - periodRank(b));   // e.g. Library only runs in the first half of the month
    if (!periods.length) continue;
    if (hol.has(date)) { lost.holiday += periods.length; continue; }
    if (inRange(date, examStart, examEnd)) { lost.exam += periods.length; continue; }
    if (off.has(date)) { lost.off += periods.length; continue; }
    for (const period of periods) slots.push({ date, period });
  }
  return { slots, lost };
}

// ── first spread ────────────────────────────────────────────────────────────────────────────────
const lessonObj = l => (typeof l === 'object' && l ? { ...l } : { key: String(l) });

/**
 * Put `lessons` over `n` classes keeping the last `reserve` classes as reserve.
 * mode 'even' spreads them over all usable classes; 'front' teaches them one per class from the start.
 * Returns { counts, kind, overflow, spare, short } where counts[i] = lessons in class i.
 */
export function spread(lessons, n, reserve = 0, mode = 'even') {
  const L = lessons.length;
  const R = Math.max(0, Math.min(Number(reserve) || 0, n));
  const A = n - R;
  const counts = new Array(n).fill(0);
  const kind = new Array(n).fill('L').map((v, i) => (i >= A ? 'R' : v));
  const out = new Array(n).fill(null).map(() => []);
  let overflow = [];
  if (L && A > 0) {
    if (mode === 'front' && L <= A) lessons.forEach((l, i) => out[i].push(lessonObj(l)));
    else lessons.forEach((l, i) => out[Math.floor((i * A) / L)].push(lessonObj(l)));
  } else if (L) overflow = lessons.map(lessonObj);
  out.forEach((c, i) => { counts[i] = c.length; });
  return { cells: out, counts, kind, overflow, spare: Math.max(0, A - L), short: Math.max(0, L - A) };
}

export function makePlan(slots, lessons, reserve = 0, mode = 'even') {
  const s = spread(lessons, slots.length, reserve, mode);
  return { slots: clone(slots), cells: s.cells, kind: s.kind, held: new Array(slots.length).fill(false), overflow: s.overflow, spare: s.spare, short: s.short };
}

// ── editable window ─────────────────────────────────────────────────────────────────────────────
/** today = 'YYYY-MM-DD'. firstFuture = first class today or later. floor = the oldest class still editable. */
export function editableRange(plan, today, past = PAST_EDITABLE) {
  const n = plan.slots.length;
  let firstFuture = plan.slots.findIndex(s => s.date >= today);
  if (firstFuture < 0) firstFuture = n;
  return { firstFuture, floor: Math.max(0, firstFuture - past) };
}
export function canEdit(plan, idx, today, past = PAST_EDITABLE) {
  return idx >= 0 && idx < plan.slots.length && idx >= editableRange(plan, today, past).floor;
}

const hasPinned = c => c.some(l => l.pinned);
function chainFrom(plan, idx, firstFuture) {
  const P = [idx];
  for (let k = Math.max(idx + 1, firstFuture); k < plan.slots.length; k++) {
    if (plan.held[k] || hasPinned(plan.cells[k])) continue;
    P.push(k);
  }
  return P;
}
const isFree = (plan, k) => plan.kind[k] === 'R' || plan.cells[k].length === 0;

/** Hold: this class's lesson(s) are carried to the next class(es). The first spare or reserve class absorbs the shift. */
export function hold(plan, idx, today, past = PAST_EDITABLE) {
  if (!canEdit(plan, idx, today, past)) return { error: 'This class is too old to change.' };
  if (!plan.cells[idx].length) return { error: 'There is no lesson in this class to hold.' };
  const { firstFuture } = editableRange(plan, today, past);
  const p = clone(plan), P = chainFrom(p, idx, firstFuture);
  // a started-but-not-taught next lesson goes back to being a whole lesson in its own class
  const starts = p.cells[idx].filter(l => l.portion === 'start');
  if (starts.length) {
    p.cells[idx] = p.cells[idx].filter(l => l.portion !== 'start');
    for (const s of starts) for (const l of [...p.cells.flat(), ...p.overflow]) if (l.key === s.key && l.portion === 'rest') delete l.portion;
    if (!p.cells[idx].length) return { error: 'There is no lesson in this class to hold.' };
  }
  p.cells[idx].forEach(l => { delete l.pinned; });
  let m = -1;
  for (let j = 1; j < P.length; j++) if (isFree(p, P[j])) { m = j; break; }
  if (m < 0) {
    const last = P.length - 1;
    p.overflow = [...p.cells[P[last]], ...p.overflow];
    for (let j = last; j >= 1; j--) p.cells[P[j]] = p.cells[P[j - 1]];
  } else {
    for (let j = m; j >= 1; j--) p.cells[P[j]] = p.cells[P[j - 1]];
    p.kind[P[m]] = 'L';
  }
  p.cells[idx] = [];
  p.held[idx] = true;
  return { plan: p, usedReserve: m >= 0 && plan.kind[P[m]] === 'R', overflowed: m < 0 };
}

/** Add next: this class also teaches the next lesson; later lessons come one lesson earlier, a class frees up at the end. */
export function addNext(plan, idx, today, past = PAST_EDITABLE) {
  if (!canEdit(plan, idx, today, past)) return { error: 'This class is too old to change.' };
  const { firstFuture } = editableRange(plan, today, past);
  const p = clone(plan), P = chainFrom(p, idx, firstFuture), rest = P.slice(1);
  const seq = rest.flatMap(k => p.cells[k]);
  const counts = rest.map(k => p.cells[k].length);
  let e, seqAfter, countsAfter = counts.slice();
  if (seq.length) {
    e = seq[0]; seqAfter = seq.slice(1).concat(p.overflow);
    if (!p.overflow.length) {                          // no overflow: the last teaching class loses one lesson
      let last = -1; counts.forEach((c, i) => { if (c > 0) last = i; });
      countsAfter[last] -= 1;
    }
  } else if (p.overflow.length) { e = p.overflow[0]; seqAfter = p.overflow.slice(1); }
  else return { error: 'There is no next lesson left in this plan.' };
  e.added = true; delete e.pinned;
  p.cells[idx].push(e);
  let at = 0;
  rest.forEach((k, i) => { p.cells[k] = seqAfter.slice(at, at + countsAfter[i]); at += countsAfter[i]; });
  p.overflow = seqAfter.slice(at);
  return { plan: p, added: e };
}

/**
 * Add next, partly: this class starts the next lesson (only the first part of it). The lesson keeps its own class and is
 * finished there, so nothing shifts. The start is pinned here, the lesson in its own class is marked "rest" (continued).
 */
export function addNextPart(plan, idx, today, past = PAST_EDITABLE) {
  if (!canEdit(plan, idx, today, past)) return { error: 'This class is too old to change.' };
  const { firstFuture } = editableRange(plan, today, past);
  const p = clone(plan), P = chainFrom(p, idx, firstFuture);
  let target = null;
  for (const k of P.slice(1)) if (p.cells[k].length) { target = p.cells[k][0]; break; }
  if (!target && p.overflow.length) target = p.overflow[0];
  if (!target) return { error: 'There is no next lesson left in this plan.' };
  if (target.portion === 'rest') return { error: 'The next lesson is already started in an earlier class.' };
  if (p.cells[idx].some(l => l.key === target.key)) return { error: 'This class already has that lesson.' };
  target.portion = 'rest';
  const start = { ...target, portion: 'start', added: true, pinned: true };
  p.cells[idx].push(start);
  return { plan: p, added: start };
}

/** Move one lesson to another class (pinned there, kept by later shifts and re-distributions). */
export function move(plan, from, to, today, past = PAST_EDITABLE) {
  if (!canEdit(plan, from.cell, today, past) || !canEdit(plan, to, today, past)) return { error: 'One of those classes is too old to change.' };
  const p = clone(plan), src = p.cells[from.cell];
  if (!src || !src[from.entry]) return { error: 'That lesson was not found.' };
  const [e] = src.splice(from.entry, 1);
  e.pinned = true;
  p.cells[to].push(e);
  if (p.kind[to] === 'R') p.kind[to] = 'L';
  return { plan: p };
}
export function unpin(plan, cell, entry) {
  const p = clone(plan);
  if (p.cells[cell] && p.cells[cell][entry]) delete p.cells[cell][entry].pinned;
  return { plan: p };
}

/** Re-spread every lesson that is still ahead (unpinned) over the classes from `idx` on. Earlier classes are not touched. */
export function redistribute(plan, idx, today, { reserve = null, mode = 'even', past = PAST_EDITABLE } = {}) {
  if (!canEdit(plan, idx, today, past)) return { error: 'This class is too old to change.' };
  const p = clone(plan);
  const usable = [];
  for (let k = idx; k < p.slots.length; k++) if (!p.held[k] && !hasPinned(p.cells[k])) usable.push(k);
  const lessons = usable.flatMap(k => p.cells[k]).concat(p.overflow);
  const keepReserve = reserve == null ? usable.filter(k => p.kind[k] === 'R').length : reserve;
  const s = spread(lessons, usable.length, keepReserve, mode);
  usable.forEach((k, i) => { p.cells[k] = s.cells[i]; p.kind[k] = s.kind[i]; });
  p.overflow = s.overflow;
  return { plan: p, spare: s.spare, short: s.short };
}

// ── load ────────────────────────────────────────────────────────────────────────────────────────
/**
 * How much room is left. level: 'ok' | 'low' | 'over'.
 *  over  = lessons still ahead do not fit (overflow, or more lessons than classes ahead)
 *  low   = spare classes ahead are 20% or less of the reserve the plan started with
 *  heavy = more than 25% of the next 4 weeks' classes carry two lessons
 */
export function loadStatus(plan, today, reserve0 = 0) {
  const { firstFuture } = editableRange(plan, today);
  const ahead = plan.slots.slice(firstFuture), cells = plan.cells.slice(firstFuture), kind = plan.kind.slice(firstFuture);
  const whole = c => c.filter(l => l.portion !== 'start');     // a lesson only started in an earlier class is not extra work
  const lessons = cells.reduce((n, c) => n + whole(c).length, 0) + plan.overflow.length;
  const doubles = cells.filter(c => whole(c).length >= 2).length;
  const spare = cells.filter((c, i) => c.length === 0 && !plan.held[firstFuture + i]).length;
  const over = plan.overflow.length > 0 || lessons > ahead.length;
  const limit = Math.max(1, Math.floor((reserve0 || 0) * LOW_SHARE));
  const level = over ? 'over' : (spare <= limit && reserve0 > 0 ? 'low' : 'ok');
  const horizon = isoOf(toUtc(today) + 28 * 86400000);
  const month = ahead.map((s, i) => ({ s, c: cells[i] })).filter(x => x.s.date <= horizon);
  const heavy = month.length > 0 && month.filter(x => whole(x.c).length >= 2).length / month.length > HEAVY_SHARE;
  const beyond = plan.overflow.length;
  const needDouble = over && !beyond ? Math.max(0, lessons - ahead.length) : doubles;
  return { level: heavy && level === 'ok' ? 'low' : level, heavy, lessons, classes: ahead.length, spare, doubles, beyond, needDouble };
}
const RANK = { ok: 0, low: 1, over: 2 };
/** Send a message only when the level gets worse, or once a week while it stays "over". */
export function shouldNotify(prevLevel, nextLevel, lastNotifiedAt, nowMs = Date.now()) {
  const worse = (RANK[nextLevel] || 0) > (RANK[prevLevel] || 0);
  if (worse) return true;
  if (nextLevel === 'over' && prevLevel === 'over') return !lastNotifiedAt || nowMs - new Date(lastNotifiedAt).getTime() >= 7 * 86400000;
  return false;
}
/** Who hears about it: low -> subject teachers; over -> subject teachers + Cord + VP. */
export function loadAudience(level) { return level === 'over' ? ['teachers', 'cord', 'vp'] : level === 'low' ? ['teachers'] : []; }

// ── split the whole syllabus between partners ───────────────────────────────────────────────────
/**
 * chapters: [{id, lessons:n}] in book order.  partners: [{id, classes:n}] (classes in the term).
 * Chapters stay whole and each partner gets a run of neighbouring chapters, sized to their classes.
 * Returns { owner: {chapterId: partnerId}, shares:[{id, chapters:[ids], lessons, classes, perClass}] }.
 */
export function splitAmongPartners(chapters, partners) {
  const live = partners.filter(p => p.classes > 0);
  const total = chapters.reduce((n, c) => n + c.lessons, 0), classes = live.reduce((n, p) => n + p.classes, 0);
  const owner = {};
  const shares = partners.map(p => ({ id: p.id, chapters: [], lessons: 0, classes: p.classes, perClass: 0 }));
  if (!live.length || !total) return { owner, shares };
  const bounds = []; let acc = 0;
  live.forEach(p => { acc += (total * p.classes) / classes; bounds.push(acc); });
  let cum = 0;
  for (const c of chapters) {
    const mid = cum + c.lessons / 2;
    let pi = bounds.findIndex(b => mid <= b + 1e-9); if (pi < 0) pi = live.length - 1;
    owner[c.id] = live[pi].id;
    cum += c.lessons;
  }
  for (const c of chapters) {
    const s = shares.find(x => x.id === owner[c.id]);
    s.chapters.push(c.id); s.lessons += c.lessons;
  }
  shares.forEach(s => { s.perClass = s.classes ? Math.round((s.lessons / s.classes) * 100) / 100 : 0; });
  return { owner, shares };
}

// ── what a class-day looks like ─────────────────────────────────────────────────────────────────
/** Short text for one class: "Ch 2 · 3 Seed germination" (+ "+1 more"). */
export function lessonLabel(cell) {
  if (!cell || !cell.length) return '';
  const first = cell[0], more = cell.length > 1 ? ` +${cell.length - 1}` : '';
  return `${first.topic || first.key}${more}`;
}
export function cellState(plan, idx) {
  if (plan.held[idx]) return 'held';
  const c = plan.cells[idx];
  if (c.some(l => l.taught)) return 'taught';
  if (c.some(l => l.added)) return 'added';
  if (c.length) return 'planned';
  return plan.kind[idx] === 'R' ? 'reserve' : 'spare';
}

// ── partners block under the weekly routine ─────────────────────────────────────────────────────
/**
 * rows: routine slots { grade, subject_part, teacher_id, teacher_short } (one per teacher per slot).
 * me: teacher id. Returns { grade: { subject_part: [short names of OTHER teachers] } } for my classes only.
 */
export function partnersByClass(rows, me) {
  const mine = new Set(rows.filter(r => String(r.teacher_id) === String(me)).map(r => `${r.grade}|${normKey(r.subject_part)}`));
  const out = {};
  for (const r of rows) {
    const key = `${r.grade}|${normKey(r.subject_part)}`;
    if (!mine.has(key) || String(r.teacher_id) === String(me)) continue;
    out[r.grade] ||= {}; out[r.grade][r.subject_part] ||= new Set();
    out[r.grade][r.subject_part].add(r.teacher_short || r.teacher_id);
  }
  const res = {};
  for (const g of Object.keys(out)) { res[g] = {}; for (const s of Object.keys(out[g])) res[g][s] = [...out[g][s]].sort(); }
  return res;
}

/** A date (YYYY-MM-DD) moved by n days. */
export function addDays(date, n) { return isoOf(toUtc(date) + n * 86400000); }
