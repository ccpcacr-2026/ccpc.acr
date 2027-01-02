// Whose results a staff member may ask Gyany about (lib/results-chat.mjs).
//   Admin, VP, Cord (any section) and Principal: everyone.
//   Class teacher: the students of their class. Subject teacher: the students of the classes they take in the routine.
//   Class coordinator: the students of the classes they coordinate.
import { studentFilter } from './live-classes.mjs';

export const SEES_ALL = ['Admin', 'Principal', 'VP', 'Cord', 'School Cord', 'College Cord', 'Honours Cord'];
const yearOf = v => { const y = new Date(v || 0).getFullYear(); return y > 2000 ? y : null; };   // the year a list was made for

/** classTeacher: [{ className, section, extraCriteria }], listedAt: when that list was saved, slots: routine_slots rows, coordinates: class_coordinators rows */
export function buildScope({ roles, classTeacher = [], listedAt, slots = [], coordinates = [] }) {
  const classes = new Map();
  const add = (f, more) => {
    if (!f || !f.cls) return;
    const k = [f.cls, f.section, f.group || '', JSON.stringify(more.extra || {})].join('|'), old = classes.get(k);
    classes.set(k, { cls: f.cls, section: f.section || '', group: f.group || '', extra: more.extra || {}, year: old && old.year ? Math.min(old.year, more.year || old.year) : more.year || null, teacher: !!(more.teacher || (old && old.teacher)) });
  };
  for (const c of classTeacher) {
    const f = studentFilter(`${c.className}-${c.section}`) || { cls: c.className, section: c.section };
    add({ ...f, group: '' }, { extra: c.extraCriteria || {}, year: yearOf(listedAt), teacher: true });
  }
  for (const s of slots) add(studentFilter(s.class_name), { year: yearOf(s.created_at) });
  for (const c of coordinates) add({ cls: c.class, section: c.section || '' }, { year: yearOf(c.created_at) });
  return { all: (roles || []).some(r => SEES_ALL.includes(r)), classes: [...classes.values()] };
}
