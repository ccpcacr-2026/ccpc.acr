// College and Honours run as one routine (board key "college"). Their slots stay stored per section, because
// each has its own calendar and its own teachers for cover.
export const MERGED = ['college', 'honours'];
export const boardKey = s => (s === 'honours' ? 'college' : s);
export const slotSections = s => (MERGED.includes(s) ? MERGED : [s]);
export const sectionFilter = s => (MERGED.includes(s) ? `section=in.(${MERGED.join(',')})` : `section=eq.${encodeURIComponent(s)}`);

// Who is an Honours teacher: system_settings.honours_teachers = { departments: [...], shortnames: [...] }.
export const HONOURS_DEFAULT = { departments: ['Management', 'Business Administration'], shortnames: ['MAK'] };
const low = v => String(v == null ? '' : v).trim().toLowerCase();

/** Lower-case shortnames of the Honours teachers. */
export function honoursShortnames(setting, profiles) {
  const s = setting && typeof setting === 'object' ? setting : HONOURS_DEFAULT;
  const deps = new Set((s.departments || []).map(low));
  const out = new Set((s.shortnames || []).map(low));
  (profiles || []).forEach(p => { if (p.shortname && deps.has(low(p.department))) out.add(low(p.shortname)); });
  return out;
}

/** An Honours class is covered only by Honours teachers, a College class only by the others. */
export const mayCover = (shortname, classSection, honours) => honours.has(low(shortname)) === (classSection === 'honours');

// Which calendars a staff member sees: their own section(s), from the classes they teach and their section
// coordinator role. null = all of them (Admin, Principal, a Cord / VP of no particular section, or nothing known).
export function calendarSections(roles, taught) {
  const mine = ['school', 'college', 'honours'].filter(k => roles.includes({ school: 'School Cord', college: 'College Cord', honours: 'Honours Cord' }[k]));
  if (roles.includes('Admin') || roles.includes('Principal') || (!mine.length && (roles.includes('Cord') || roles.includes('VP')))) return null;
  const all = new Set([...mine, ...taught]);
  return all.size ? all : null;
}
