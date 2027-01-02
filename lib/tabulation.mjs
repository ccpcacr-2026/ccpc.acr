// Reads a "tabulation sheet" (one class's Half Yearly or Yearly result) exported as Excel.
// Row with SID + Roll is the column header; the row above names the subject blocks; each block starts at a "Subject" column.

const CLASSES = ['Nursery', 'KG', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const text = v => String(v ?? '').trim();
// One name for a subject, however the sheet writes it.
const oneName = v => text(v).replace(/^(G\.? ?|General )?Math(s|ematics)?(?= \(|$)/i, 'Mathematics').replace(/^(H\.? ?|Higher )Math(s|ematics)?(?= \(|$)/i, 'Higher Mathematics');
const num = v => { if (text(v) === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

// A student's version belongs to the ID: in a 10-digit ID the 6th digit is 1 (Bangla) or 2 (English).
// Other IDs carry no version, so what the student list says is used.
export function versionFromId(id, recorded = '') {
  const d = /^20\d{3}([12])\d{4}$/.exec(text(id))?.[1];
  return d === '1' ? 'Bangla' : d === '2' ? 'English' : text(recorded);
}

// The sheet itself has no class or year; the file name does ("TabulationSheet_Seven_2026_Bangla_--.xlsx").
export function sheetName(file) {
  const base = text(file).replace(/\.(xlsx|xls|csv)$/i, ''), parts = base.split(/[\s_()]+/);
  const find = re => parts.find(p => re.test(p)) || '';
  return {
    class: CLASSES.find(c => parts.some(p => p.toLowerCase() === c.toLowerCase())) || '',
    session: find(/^20\d\d(-20\d\d)?$/),
    exam: /half[\s_-]*yearly/i.test(base) ? 'Half Yearly' : /yearly|annual/i.test(base) ? 'Yearly' : '',
  };
}

export function parseTabulation(rows) {
  const h = (rows || []).findIndex(r => (r || []).some(c => /^sid$/i.test(text(c))) && r.some(c => /^roll$/i.test(text(c))));
  if (h < 0) return { error: 'This does not look like a tabulation sheet: no row with the headings "SID" and "Roll".', students: [], problems: [] };
  const head = rows[h].map(text), above = h > 0 ? rows[h - 1] : [];
  const col = name => head.findIndex(x => x.toLowerCase() === name.toLowerCase());
  const at = { contact: col('Contact'), gender: col('Gender'), pre_exam: col('PreExam'), pre_result: col('PreResult'), sid: col('SID'), roll: col('Roll'), section: col('Sec'), name: col('Name'), total: col('Total'), gpa: col('GPA'), gp: col('GP'), grade: col('LG'), merit_class: col('MC'), merit_section: col('MS'), working_days: col('WD'), present_days: col('PD') };
  if (at.section < 0) return { error: 'The sheet has no "Sec" column.', students: [], problems: [] };
  const starts = head.map((x, i) => /^subject$/i.test(x) ? i : -1).filter(i => i >= 0);
  const blocks = starts.map((from, k) => ({ from, to: starts[k + 1] ?? head.length, title: oneName(above[from]) }));
  // "LG" and "GP" also appear inside subject blocks; the student's own are the ones before the first block.
  const students = [], problems = [], seen = new Set();
  rows.slice(h + 1).forEach((r, i) => {
    if (!r || r.every(c => text(c) === '')) return;
    const line = h + i + 2, cell = k => at[k] < 0 ? '' : r[at[k]];
    const id = text(cell('sid'));
    if (!id) { problems.push(`Row ${line}: no student ID, left out.`); return; }
    if (seen.has(id)) { problems.push(`Row ${line}: ID ${id} appears twice; the first one is kept.`); return; }
    seen.add(id);
    const subjects = blocks.map(b => {
      const marks = {};
      let grade = '';
      for (let c = b.from + 1; c < b.to; c++) {
        if (/^lg$/i.test(head[c])) grade = text(r[c]);
        else if (num(r[c])) marks[head[c]] = num(r[c]);      // empty and zero columns are not kept
      }
      return { title: b.title, subject: oneName(r[b.from]) || b.title, grade, marks };    // every block is kept, so the sheet can be printed again
    });
    students.push({
      contact: text(cell('contact')), gender: text(cell('gender')), pre_exam: text(cell('pre_exam')), pre_result: text(cell('pre_result')),
      student_id: id, roll: text(cell('roll')), section: text(cell('section')), name: text(cell('name')),
      total: num(cell('total')), gpa: num(cell('gpa')), gp: num(cell('gp')), grade: text(cell('grade')),
      merit_class: num(cell('merit_class')), merit_section: num(cell('merit_section')),
      working_days: num(cell('working_days')), present_days: num(cell('present_days')), subjects,
    });
  });
  return { students, problems };
}

// ── writing a sheet in the same layout ──
const INFO = ['SID', 'Roll', 'Sec', 'Name', 'Contact', 'Gender', 'PreExam', 'PreResult', 'Total', 'GPA', 'GP', 'LG', 'MC', 'MS', 'WD', 'PD'];
const PARTS = ['AT', 'CT', 'MT', 'MCQ', 'CQ', 'PR/MT', 'MTMCQ', 'WTCQ', 'WTMCQ', '+RT', '+CT'];
const partName = n => PARTS.find(p => p.toLowerCase() === text(n).toLowerCase()) || text(n);
const blank = v => v ?? '';

// students: saved records, or the shape studentsFromResult() gives. Returns the cells and the merged heading ranges of row 1.
export function tabulationSheet(students) {
  const count = Math.max(0, ...students.map(s => (s.subjects || []).length));
  const extra = [...new Set(students.flatMap(s => (s.subjects || []).flatMap(x => Object.keys(x.marks || {}).map(partName))))].filter(p => !PARTS.includes(p));
  const parts = [...PARTS, ...extra], width = parts.length + 2;
  const titles = Array.from({ length: count }, (_, i) => students.map(s => s.subjects?.[i]?.title || s.subjects?.[i]?.subject).find(Boolean) || '');
  const top = ['Student Info', ...Array(INFO.length - 1).fill('')], head = [...INFO];
  titles.forEach(t => { top.push(t, ...Array(width - 1).fill('')); head.push('Subject', ...parts, 'LG'); });
  const merges = [[0, INFO.length - 1], ...titles.map((_, i) => [INFO.length + i * width, INFO.length + (i + 1) * width - 1])];
  const roll = s => Number(s.roll) || 0;
  const rows = [...students].sort((a, b) => roll(a) - roll(b)).map(s => {
    const row = [s.student_id, blank(s.roll), blank(s.section), blank(s.name), blank(s.contact), blank(s.gender), s.pre_exam || '--', Number(s.pre_result) || 0,
      Number(s.total) || 0, Number(s.gpa) || 0, Number(s.gp) || 0, blank(s.grade), blank(s.merit_class), blank(s.merit_section), blank(s.working_days), blank(s.present_days)];
    for (let i = 0; i < count; i++) {
      const x = s.subjects?.[i];
      if (!x || !x.subject) { row.push(...Array(width).fill('')); continue; }
      const marks = {}; Object.entries(x.marks || {}).forEach(([k, v]) => { marks[partName(k)] = Number(v) || 0; });
      row.push(x.subject, ...parts.map(p => marks[p] ?? (p === '+CT' ? '' : 0)), blank(x.grade));
    }
    return row;
  });
  return { rows: [top, head, ...rows], merges };
}

// A prepared result (Result Process) as sheet students. `group` picks one block of a multi-block transcript.
export function studentsFromResult({ results, subjects }, group = null) {
  const round = n => Math.round(n * 100) / 100;
  return results.map(r => {
    const own = group === null ? r : r.grp?.[group] || {};
    return {
      student_id: r.student_id, roll: r.roll, section: r.info?.section ?? r.section, name: r.student_name,
      contact: r.info?.phone_number || '', gender: r.info?.gender || '', total: own.total, gpa: own.gpa, gp: own.gp_total, grade: own.letter_grade,
      merit_class: own.position, merit_section: own.section_position, working_days: r.attendance?.days, present_days: r.attendance?.present,
      subjects: subjects.map(sub => {
        const v = r.subjects?.[sub.id], cell = group === null ? v : v?.grp?.[group];
        if (!cell) return { title: sub.name, subject: '', grade: '', marks: {} };
        let parts = cell.parts, raw = cell.raw;
        if (!parts) {                                   // the whole result: add up the part marks of every included exam
          parts = {}; raw = 0;
          (cell.sources || []).filter(Boolean).forEach(src => { raw += Number(src.raw) || 0; Object.entries(src.parts || {}).forEach(([k, m]) => { parts[k] = round((parts[k] || 0) + (Number(m) || 0)); }); });
        }
        return { title: sub.name, subject: sub.name, grade: cell.grade, marks: { ...parts, '+RT': round(raw || 0), '+CT': cell.final } };
      }),
    };
  });
}
