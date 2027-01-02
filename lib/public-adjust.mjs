// What the open page /adjustments may show of a day's board: names, classes, reason and duties. No ids or lessons. seen: has the teacher who takes the class opened the notice.
import { CAUSES, PERIODS, isDuty } from './duty-core.mjs';

const REASON = { duty_campus: 'Duty in campus', duty_outside: 'Duty outside campus' };
export function publicSection(key, label, board, directory, seen = {}) {
  const low = v => String(v || '').trim().toLowerCase();
  const names = new Map((directory || []).map(d => [low(d.shortname), d.fullName]));
  const who = sn => ({ code: String(sn || ''), name: names.get(low(sn)) || String(sn || '') });
  const at = p => { const i = PERIODS.indexOf(p); return i < 0 ? 99 : i; };
  const list = (board.adjustments || []).map(a => ({
    period: a.period, cls: String(a.originalClass || '').split(';').filter(Boolean).join(' · '), teacher: who(a.shortname),
    reason: a.permanent ? 'Permanent' : REASON[a.cause] || (CAUSES[a.cause] || {}).label || '', by: who(a.coveredBy), seen: seen[`${a.shortname}|${a.period}`] || 'none',
  })).sort((a, b) => at(a.period) - at(b.period) || a.cls.localeCompare(b.cls, undefined, { numeric: true }));
  const duties = (board.absences || []).filter(a => isDuty(a.cause)).map(a => ({
    teacher: who(a.shortname), duty: a.duty_type || a.description || '', where: a.cause === 'duty_outside' ? 'Outside campus' : 'In campus', place: a.duty_place || '',
    periods: a.periods || [], time: a.time_from || a.time_to ? `${a.time_from || ''}–${a.time_to || ''}` : '',
  }));
  return { key, label, list, duties };
}

// A section's week in a small form: classes in routine order, teachers in directory order (only those with a class),
// slots as [weekday, class index, period index, subject, 'AB/CD'].
export function dayRoutine(rows, directory) {
  const low = v => String(v || '').trim().toLowerCase();
  const classes = [], at = new Map(), used = new Map(), slots = [];
  (rows || []).forEach(r => {
    const p = PERIODS.indexOf(r.period_label), codes = (r.teacher_shortnames || []).map(c => String(c).trim()).filter(Boolean);
    if (p < 0) return;
    if (!at.has(r.class_name)) { at.set(r.class_name, classes.length); classes.push(r.class_name); }
    codes.forEach(c => { if (!used.has(low(c))) used.set(low(c), c); });
    slots.push([r.day_of_week, at.get(r.class_name), p, r.subject || '', codes.join('/')]);
  });
  const teachers = [], seen = new Set();
  (directory || []).forEach(d => { const k = low(d.shortname); if (used.has(k) && !seen.has(k)) { seen.add(k); teachers.push({ code: used.get(k), name: d.fullName || used.get(k) }); } });
  [...used].filter(([k]) => !seen.has(k)).sort((a, b) => a[1].localeCompare(b[1])).forEach(([, c]) => teachers.push({ code: c, name: c }));
  return { classes, teachers, slots };
}
