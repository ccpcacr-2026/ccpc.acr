// How a school or college student ID is made (10 digits), e.g. 2030 1 1 1 064:
//   1-4  year the batch sits SSC (school) or HSC (college), counted from the admitted session
//   5    wing: 1 school (Nursery-Ten), 2 college (Eleven, Twelve)
//   6    version: 1 Bangla, 2 English
//   7    category: 1 Army, 2 Teacher/Staff Child, 3 Retired Army, 4 Civil, 5 Defense
//   8-10 serial inside the same first seven digits
// Honours (BBA) IDs follow another scheme and are not made here.

const text = v => String(v ?? '').trim();
const key = v => text(v).toLowerCase().replace(/[^a-z0-9]/g, '');

const SCHOOL = ['Nursery', 'KG', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const CLASSES = [...SCHOOL, 'Eleven', 'Twelve'];
const CATEGORIES = ['Army', 'Teacher/Staff Child', 'Retired Army', 'Civil', 'Defense'];

export const className = v => CLASSES.find(c => key(c) === key(v).replace(/^class/, '')) || '';
export const versionName = v => ({ bangla: 'Bangla', banglaversion: 'Bangla', english: 'English', englishversion: 'English' })[key(v)] || '';
export const categoryName = v => CATEGORIES.find(c => key(c) === key(v)) || '';

// Session "2027" or "2027-2028". Ten admitted in 2027 sits SSC in 2028; Eleven of 2027-2028 sits HSC in 2029.
export function examYear(session, klass) {
  const start = Number(/^(20\d\d)(\s*-\s*(20)?\d\d)?$/.exec(text(session))?.[1]);
  const c = className(klass);
  if (!start || !c) return null;
  if (c === 'Eleven') return start + 2;
  if (c === 'Twelve') return start + 1;
  return start + SCHOOL.length - SCHOOL.indexOf(c);
}

// The first seven digits for a new student, or what is missing.
export function idPrefix(row) {
  const klass = className(row.class), version = versionName(row.version), category = categoryName(row.student_category);
  const missing = [];
  if (!klass) missing.push('class (Nursery to Twelve)');
  if (!version) missing.push('version');
  if (!category) missing.push('category');
  const year = klass ? examYear(row.session, klass) : null;
  if (!text(row.session) || (klass && !year)) missing.push('admitted session');
  if (missing.length) return { missing };
  const wing = klass === 'Eleven' || klass === 'Twelve' ? 2 : 1;
  return { prefix: `${year}${wing}${version === 'Bangla' ? 1 : 2}${CATEGORIES.indexOf(category) + 1}`, class: klass, version, student_category: category, session: text(row.session) };
}

// The same child twice: name, class, session and (when both have one) father's name.
export function samePerson(a, b) {
  if (!key(a.student_name) && !text(a.student_name)) return false;
  const flat = v => text(v).toLowerCase().replace(/\s+/g, ' ');
  return flat(a.student_name) === flat(b.student_name) && className(a.class) === className(b.class) && flat(a.session) === flat(b.session)
    && (!flat(a.fathers_name) || !flat(b.fathers_name) || flat(a.fathers_name) === flat(b.fathers_name));
}

// rows: new students without an ID ({ line, ...fields }). used: every ID already taken.
// existing: saved students who could be the same person.
export function assignIds(rows, used = [], existing = []) {
  const last = new Map();
  used.forEach(id => {
    const m = /^(20\d{5})(\d{3})$/.exec(text(id));
    if (m) last.set(m[1], Math.max(last.get(m[1]) || 0, Number(m[2])));
  });
  const assigned = [], problems = [], taken = [...existing];
  for (const row of rows) {
    const who = `Row ${row.line}${text(row.student_name) ? ` (${text(row.student_name)})` : ''}`;
    if (!text(row.student_name)) { problems.push(`${who}: no name.`); continue; }
    const p = idPrefix(row);
    if (p.missing) { problems.push(`${who}: needs ${p.missing.join(', ')}.`); continue; }
    const { prefix, ...fields } = p, full = { ...row, ...fields };
    const twin = taken.find(t => samePerson(full, t));
    if (twin) { problems.push(`${who}: already ${twin.student_id ? `saved as ${twin.student_id}` : 'listed above'}.`); continue; }
    const serial = (last.get(prefix) || 0) + 1;
    if (serial > 999) { problems.push(`${who}: no serial number left under ${prefix}.`); continue; }
    last.set(prefix, serial);
    const student_id = prefix + String(serial).padStart(3, '0');
    assigned.push({ ...full, student_id });
    taken.push(full);
  }
  return { assigned, problems };
}
