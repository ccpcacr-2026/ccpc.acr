// Shared parser/builder for uploaded Routine Plotter CSV timetable exports
// (export.py). Used by the upload action (parse once, store rows) and by the
// render actions (build a view from stored rows) so the logic lives in one
// place instead of being re-derived at each call site.
//
// Input shape (Routine Plotter's export.py):
// - Header row (57 columns): "Class", then "<Day> P1".."<Day> P8" for each
//   of the 7 days, Sunday..Saturday.
// - Two rows per class: row 1 (teacherRow) has the class name in column 0
//   and a teacher short name per period in columns 1..56 (composite teachers
//   look like "AHL/SBS"); row 2 (subjectRow) has an empty column 0 and the
//   subject name per period in columns 1..56.

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];

function parseCsvRows(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  // Drop fully-blank rows (trailing newlines, stray separator rows).
  return rows.filter(r => r.some(c => String(c || '').trim() !== ''));
}

function parseHeaderCell(text) {
  const m = String(text || '').trim().match(/^(.+?)\s*P\s*(\d+)$/i);
  if (!m) return null;
  const day = WEEKDAYS.find(d => d.toLowerCase() === m[1].trim().toLowerCase());
  const period = parseInt(m[2], 10);
  if (!day || !period) return null;
  return { day, period };
}

// Parses the raw CSV text into { classes, teachers, workingDays, cells }.
// - classes: class names (column 0 of each teacherRow), in order of appearance.
// - teachers: distinct teacher short names, atomized (composite split on
//   '/'), in order of first appearance.
// - workingDays: WEEKDAYS filtered to only the days that have >=1 non-empty
//   slot anywhere in the sheet.
// - cells: one entry per non-empty (class, day, period) slot —
//   { class, day, period, subject, teacherRaw, teachers: [atom, ...] }.
export function parseTimetableCsv(csvText) {
  const rows = parseCsvRows(csvText);
  if (!rows.length) return { classes: [], teachers: [], workingDays: [], cells: [] };

  const header = rows[0];
  const colMeta = header.map((h, idx) => (idx === 0 ? null : parseHeaderCell(h)));

  const classes = [];
  const classSeen = new Set();
  const teachers = [];
  const teacherSeen = new Set();
  const daysWithData = new Set();
  const cells = [];

  let i = 1;
  while (i < rows.length) {
    const teacherRow = rows[i] || [];
    const className = String(teacherRow[0] || '').trim();
    if (!className) { i++; continue; }
    const subjectRow = rows[i + 1] || [];
    if (!classSeen.has(className)) { classSeen.add(className); classes.push(className); }

    for (let c = 1; c < header.length; c++) {
      const meta = colMeta[c];
      if (!meta) continue;
      const teacherRaw = String(teacherRow[c] || '').trim();
      const subject = String(subjectRow[c] || '').trim();
      if (!teacherRaw || !subject) continue;
      const atoms = teacherRaw.split('/').map(s => s.trim()).filter(Boolean);
      atoms.forEach(a => { if (!teacherSeen.has(a)) { teacherSeen.add(a); teachers.push(a); } });
      daysWithData.add(meta.day);
      cells.push({ class: className, day: meta.day, period: meta.period, subject, teacherRaw, teachers: atoms });
    }
    i += 2; // the subject row belongs to this class too
  }

  const workingDays = WEEKDAYS.filter(d => daysWithData.has(d));
  return { classes, teachers, workingDays, cells };
}

function indexCellsByClass(cells) {
  const byClass = new Map(); // class -> Map("day|period" -> cell)
  cells.forEach(cell => {
    if (!byClass.has(cell.class)) byClass.set(cell.class, new Map());
    byClass.get(cell.class).set(`${cell.day}|${cell.period}`, cell);
  });
  return byClass;
}

// Class Routine (Weekday x Period) — one row per working day, columns
// Weekday, P1..P8. Cell = { teacher, subject } (the raw composite teacher
// string, e.g. "AHL/SBS", unsplit — this is the class's own view, not a
// single teacher's).
export function buildClassRoutine(parsed, className) {
  const slotMap = indexCellsByClass(parsed.cells).get(className) || new Map();
  const rows = (parsed.workingDays || []).map(day => {
    const row = { weekday: day, periods: {} };
    PERIODS.forEach(p => {
      const cell = slotMap.get(`${day}|${p}`);
      row.periods[p] = cell ? { subject: cell.subject, teacher: cell.teacherRaw } : null;
    });
    return row;
  });
  return { columns: ['Weekday', ...PERIODS.map(p => 'P' + p)], rows };
}

// Every (day, period) slot a given teacher short name appears in, across
// every class — one entry per distinct (class, subject) pair, deduplicated,
// in order of first appearance (so re-teaching the same subject to the same
// class twice in one slot — shouldn't happen, but defensively — never
// double-counts).
function slotsForTeacher(cells, teacherShort) {
  const key = String(teacherShort || '').trim().toLowerCase();
  const bySlot = new Map(); // "day|period" -> [{class, subject}]
  cells.forEach(cell => {
    if (!cell.teachers.some(t => t.toLowerCase() === key)) return;
    const slotKey = `${cell.day}|${cell.period}`;
    if (!bySlot.has(slotKey)) bySlot.set(slotKey, []);
    const list = bySlot.get(slotKey);
    if (!list.some(x => x.class === cell.class && x.subject === cell.subject)) {
      list.push({ class: cell.class, subject: cell.subject });
    }
  });
  return bySlot;
}

// Formats one slot's (class, subject) pairs per the spec:
// - single pair: classLine = the class, subjectLine = the subject.
// - multiple (combined classes, same teacher, same slot): classLine = every
//   distinct class joined by ',' (order of appearance); subjectLine = every
//   distinct subject joined by '/' (deduplicated, order of appearance).
function formatCombinedSlot(pairs) {
  if (!pairs || !pairs.length) return null;
  if (pairs.length === 1) return { classLine: pairs[0].class, subjectLine: pairs[0].subject };
  const classes = [];
  pairs.forEach(p => { if (!classes.includes(p.class)) classes.push(p.class); });
  const subjects = [];
  pairs.forEach(p => { if (!subjects.includes(p.subject)) subjects.push(p.subject); });
  return { classLine: classes.join(','), subjectLine: subjects.join('/') };
}

// Normal Personal Routine (Weekday x Period) for one teacher short name.
// Cell = null | { classLine, subjectLine } — render as "classLine\nsubjectLine".
export function buildPersonalRoutine(parsed, teacherShort) {
  const bySlot = slotsForTeacher(parsed.cells, teacherShort);
  const rows = (parsed.workingDays || []).map(day => {
    const row = { weekday: day, periods: {} };
    PERIODS.forEach(p => { row.periods[p] = formatCombinedSlot(bySlot.get(`${day}|${p}`)); });
    return row;
  });
  return { columns: ['Weekday', ...PERIODS.map(p => 'P' + p)], rows };
}

// In-Line Personal Routine (AA:CH format) for one teacher short name:
// { teacher, cells: [{day, period, text}], classes: [distinct classes, in
// order of first appearance], total: occupied-slot count }. Cell text is
// "class;sub" or "class1,class2;sub1/sub2", matching the Class Routine's own
// ";" separator convention.
export function buildPersonalRoutineInline(parsed, teacherShort) {
  const bySlot = slotsForTeacher(parsed.cells, teacherShort);
  const cells = [];
  const classesTaught = [];
  let total = 0;
  (parsed.workingDays || []).forEach(day => {
    PERIODS.forEach(p => {
      const pairs = bySlot.get(`${day}|${p}`);
      const combined = formatCombinedSlot(pairs);
      if (combined) {
        total++;
        pairs.forEach(pr => { if (!classesTaught.includes(pr.class)) classesTaught.push(pr.class); });
        cells.push({ day, period: p, text: `${combined.classLine};${combined.subjectLine}` });
      } else {
        cells.push({ day, period: p, text: '' });
      }
    });
  });
  return { teacher: teacherShort, cells, classes: classesTaught, total };
}

// Every teacher's In-Line Personal Routine in one table — one row per
// teacher, columns: Teacher | <Day> P1..P8 (per working day) | Class 1..N
// (N = the largest distinct-class count across all teachers, minimum 19
// per spec) | Total.
export function buildAllInlineRoutines(parsed) {
  const perTeacher = (parsed.teachers || []).map(t => buildPersonalRoutineInline(parsed, t));
  const maxClasses = Math.max(19, ...perTeacher.map(r => r.classes.length), 0);
  const dayPeriodCols = [];
  (parsed.workingDays || []).forEach(day => PERIODS.forEach(p => dayPeriodCols.push(`${day} P${p}`)));
  const classCols = Array.from({ length: maxClasses }, (_, i) => `Class ${i + 1}`);
  const header = ['Teacher', ...dayPeriodCols, ...classCols, 'Total'];
  const rows = perTeacher.map(r => {
    const cellTexts = dayPeriodCols.map((_, idx) => (r.cells[idx] ? r.cells[idx].text : ''));
    const classVals = classCols.map((_, idx) => r.classes[idx] || '');
    return [r.teacher, ...cellTexts, ...classVals, String(r.total)];
  });
  return { header, rows };
}
