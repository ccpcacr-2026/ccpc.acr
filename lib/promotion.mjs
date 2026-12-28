// Yearly promotion lists (one sheet per new class-section) -> what changes for each student.
// Sheet: title "... Promotion List-2027 ... Present Class : IX-Sc-A", then a header row with
// Student ID, Previous Roll, Previous Section, StudentName, Present Section, Present Roll, Remarks.

export const CLASS_ORDER = ['Nursery', 'KG', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const GROUPS = { sc: 'Science', sci: 'Science', science: 'Science', bs: 'Business Studies', hu: 'Humanities', hum: 'Humanities', humanities: 'Humanities' };

const text = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
const key = v => text(v).toLowerCase().replace(/[^a-z0-9]/g, '');

export function classFromToken(token) {
  const t = text(token);
  if (/^nur(sery)?$/i.test(t)) return 'Nursery';
  if (/^kg$/i.test(t)) return 'KG';
  const r = ROMAN.indexOf(t.toUpperCase());
  if (r >= 0) return CLASS_ORDER[r + 2];
  if (/^\d{1,2}$/.test(t)) return CLASS_ORDER[Number(t) + 1] || '';
  return CLASS_ORDER.find(c => c.toLowerCase() === t.toLowerCase()) || '';
}

// "IX-BS-E" -> Nine, Business Studies. Also reads a sheet name like "5-C (SG)".
export function parseClassCode(code) {
  const parts = text(code).replace(/\(.*?\)/g, '').split('-').map(text).filter(Boolean);
  return { class: classFromToken(parts[0] || ''), group: GROUPS[(parts[1] || '').toLowerCase()] || '' };
}

// "Sc-A" -> A in Science; "BS-E" stays BS-E (that is how Business Studies sections are named).
export function parseSection(value) {
  const s = text(value).replace(/\s*-\s*/g, '-');
  const sc = s.match(/^sci?(?:ence)?-(.+)$/i);
  if (sc) return { section: sc[1].toUpperCase(), group: 'Science' };
  if (/^bs-/i.test(s)) return { section: s.toUpperCase(), group: 'Business Studies' };
  const hu = s.match(/^hu(?:m|manities)?-(.+)$/i);
  if (hu) return { section: hu[1].toUpperCase(), group: 'Humanities' };
  return { section: s.toUpperCase(), group: '' };
}

const HEADERS = { studentid: 'sid', id: 'sid', previousroll: 'prevRoll', previoussection: 'prevSection', studentname: 'name', name: 'name', presentsection: 'section', presentroll: 'roll', remarks: 'remarks' };

// sheets: [{ file, sheet, rows: [[cell, ...], ...] }]
export function readSheets(sheets) {
  const entries = [], problems = [], years = new Set();
  for (const s of Array.isArray(sheets) ? sheets : []) {
    const where = `${text(s.file)} / ${text(s.sheet)}`;
    const rows = Array.isArray(s.rows) ? s.rows : [];
    const head = rows.findIndex(r => (r || []).some(c => key(c) === 'studentid'));
    if (head < 0) { if (rows.some(r => (r || []).some(c => text(c)))) problems.push(`${where}: no "Student ID" column, sheet skipped.`); continue; }
    const title = rows.slice(0, head).map(r => (r || []).map(c => String(c ?? '')).join(' ')).join('\n');
    const year = title.match(/promotion\s*list\s*[-:]?\s*(20\d\d)/i);
    if (year) years.add(year[1]);
    const code = title.match(/present\s*class\s*:?\s*([A-Za-z0-9 ()-]+)/i);
    let target = parseClassCode(code ? code[1] : '');
    if (!target.class) target = parseClassCode(s.sheet);
    if (!target.class) { problems.push(`${where}: could not tell the new class, sheet skipped.`); continue; }
    const col = {};
    rows[head].forEach((c, i) => { const k = HEADERS[key(c)]; if (k && col[k] === undefined) col[k] = i; });
    if (col.section === undefined || col.roll === undefined) { problems.push(`${where}: needs "Present Section" and "Present Roll" columns, sheet skipped.`); continue; }
    rows.slice(head + 1).forEach((r, i) => {
      const get = k => (col[k] === undefined ? '' : text((r || [])[col[k]]));
      const sid = get('sid').replace(/\.0$/, '');
      if (!sid && !get('name')) return; // empty numbered lines at the bottom of a list
      const sec = parseSection(get('section'));
      entries.push({
        where: `${where} row ${head + i + 2}`, sid, name: get('name'),
        class: target.class, group: sec.group || target.group, section: sec.section, roll: get('roll').replace(/\.0$/, ''),
        prevSection: parseSection(get('prevSection')).section, prevRoll: get('prevRoll').replace(/\.0$/, ''), remarks: get('remarks'),
      });
    });
  }
  return { year: years.size === 1 ? [...years][0] : '', years: [...years], entries, problems };
}

const group = g => (/^(none|null|-|n\/a)?$/i.test(text(g)) ? '' : text(g));
const words = n => text(n).toLowerCase().replace(/[^a-z ]/g, ' ').split(' ').filter(w => w.length > 2 && !['mst', 'mohammad', 'mohammed', 'muhammad'].includes(w));
const sameName = (a, b) => {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return true;
  return x.some(w => y.some(z => w === z || w.slice(0, 4) === z.slice(0, 4)));
};

// Same person for certain: two name words in common, or the same letters.
const strongName = (a, b) => {
  const x = words(a), y = words(b);
  if (key(a) === key(b)) return true;
  const common = x.filter(w => y.some(z => w === z || w.slice(0, 4) === z.slice(0, 4))).length;
  return common >= Math.min(2, x.length, y.length) && common > 0;
};

// The list's ID points at someone else: find who sits at the old section and roll with that name.
function findByOldSeat(e, students) {
  if (!e.name || !e.prevRoll || !e.prevSection) return null;
  const step = CLASS_ORDER.indexOf(e.class);
  const from = /repeat/i.test(e.remarks) ? e.class : CLASS_ORDER[step - 1];
  const found = students.filter(s => text(s.class) === from && text(s.roll) === e.prevRoll && text(s.section).toUpperCase() === e.prevSection && strongName(e.name, s.student_name));
  return found.length === 1 ? String(found[0].student_id) : null;
}

// School classes move to the list's year; college students keep their admitted session.
export const newSession = (cls, current, year) => (CLASS_ORDER.indexOf(cls) <= CLASS_ORDER.indexOf('Ten') ? String(year) : text(current));

// status: ready (ticked) | check (left unticked) | blocked | done
export function planPromotion(entries, students, year) {
  const byId = new Map(students.map(s => [String(s.student_id), s]));
  const count = list => list.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
  entries = entries.map(e => {
    const s = byId.get(e.sid);
    if (s && (!e.name || strongName(e.name, s.student_name))) return e;
    const right = findByOldSeat(e, students);
    return right && right !== e.sid ? { ...e, sid: right, listedSid: e.sid } : e;
  });
  const ids = count(entries.map(e => e.sid));
  const seat = e => [e.class, e.group, e.section, e.roll].join('|');
  const seats = count(entries.map(seat));

  const rows = entries.map(e => {
    const s = byId.get(e.sid);
    const row = { sid: e.sid, name: s?.student_name || e.name, where: e.where, remarks: e.remarks, status: 'ready', notes: [], to: { class: e.class, group: e.group, section: e.section, roll: e.roll }, from: null, repeat: false };
    const block = note => { row.status = 'blocked'; row.notes.push(note); };
    const check = note => { if (row.status === 'ready') row.status = 'check'; row.notes.push(note); };
    if (e.listedSid !== undefined) {
      row.listedSid = e.listedSid;
      check(`ID in the list (${e.listedSid || 'blank'}) is not ${e.name}. Matched by name and old section and roll to ${e.sid}.`);
    }
    if (!e.sid) block('No Student ID in the list.');
    else if (ids.get(e.sid) > 1) block('This Student ID is listed more than once.');
    if (!e.section || !e.roll) block('New section or roll is missing.');
    else if (seats.get(seat(e)) > 1) block('Two students are given this same section and roll.');
    if (!s) { if (e.sid) block('This Student ID is not in the software.'); return row; }

    row.from = { class: text(s.class), group: group(s.group), section: text(s.section), roll: text(s.roll), session: text(s.session) };
    row.to.session = newSession(e.class, s.session, year);
    const now = row.from, to = row.to;
    if (row.status !== 'blocked' && now.class === to.class && now.group === to.group && now.section === to.section && now.roll === to.roll && now.session === to.session) {
      row.status = 'done'; return row;
    }
    const step = CLASS_ORDER.indexOf(to.class) - CLASS_ORDER.indexOf(now.class);
    const repeats = /repeat/i.test(e.remarks);
    row.repeat = step === 0;
    if (step !== 0 && step !== 1) block(`Is in class ${now.class || '(none)'} now, so cannot go to ${to.class}.`);
    else if (step === 0 && !repeats) check(`Already in class ${to.class} and not marked Repeat.`);
    else if (step === 1 && repeats) check('Marked Repeat but would move up a class.');
    if (step === 1 && e.prevRoll && (e.prevRoll !== now.roll || (e.prevSection && e.prevSection !== now.section.toUpperCase()))) {
      row.notes.push(`List says old section ${e.prevSection || '?'} roll ${e.prevRoll}; software has ${now.section || '?'} roll ${now.roll || '?'}.`);
    }
    if (e.listedSid === undefined && e.name && !sameName(e.name, s.student_name)) check(`Name in the list is "${e.name}".`);
    return row;
  });

  // Someone outside the list who already sits in a seat of the new year.
  const listed = new Set(entries.map(e => e.sid));
  const taken = new Map();
  students.forEach(s => {
    if (!listed.has(String(s.student_id))) taken.set([text(s.class), group(s.group), text(s.section), text(s.roll), text(s.session)].join('|'), s);
  });
  rows.forEach(r => {
    if (r.status !== 'ready' || !r.to.session) return;
    const other = taken.get([r.to.class, r.to.group, r.to.section, r.to.roll, r.to.session].join('|'));
    if (other) r.notes.push(`${other.student_name} (${other.student_id}) already has this section and roll.`);
  });

  // School students of the classes being promoted who are in no list: left as they are.
  const touched = new Set(rows.filter(r => r.from).map(r => `${r.from.class}|${r.from.session}`));
  const notListed = students.filter(s => !listed.has(String(s.student_id)) && touched.has(`${text(s.class)}|${text(s.session)}`) && text(s.session) !== String(year))
    .map(s => ({ sid: s.student_id, name: s.student_name, class: s.class, section: s.section, roll: s.roll }));

  const tally = { ready: 0, check: 0, blocked: 0, done: 0 };
  rows.forEach(r => tally[r.status]++);
  return { rows, notListed, tally };
}
