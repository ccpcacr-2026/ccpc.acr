// Reads a "tabulation sheet" (one class's aggregated yearly result) exported as Excel.
// Row with SID + Roll is the column header; the row above names the subject blocks; each block starts at a "Subject" column.

const CLASSES = ['Nursery', 'KG', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const text = v => String(v ?? '').trim();
const num = v => { if (text(v) === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

// The sheet itself has no class, year or version; the file name does ("TabulationSheet_Seven_2026_Bangla_--.xlsx").
export function sheetName(file) {
  const parts = text(file).replace(/\.(xlsx|xls|csv)$/i, '').split(/[\s_()]+/);
  const find = re => parts.find(p => re.test(p)) || '';
  return {
    class: CLASSES.find(c => parts.some(p => p.toLowerCase() === c.toLowerCase())) || '',
    session: find(/^20\d\d(-20\d\d)?$/),
    version: ['Bangla', 'English'].find(v => parts.some(p => p.toLowerCase() === v.toLowerCase())) || '',
  };
}

export function parseTabulation(rows) {
  const h = (rows || []).findIndex(r => (r || []).some(c => /^sid$/i.test(text(c))) && r.some(c => /^roll$/i.test(text(c))));
  if (h < 0) return { error: 'This does not look like a tabulation sheet: no row with the headings "SID" and "Roll".', students: [], problems: [] };
  const head = rows[h].map(text), above = h > 0 ? rows[h - 1] : [];
  const col = name => head.findIndex(x => x.toLowerCase() === name.toLowerCase());
  const at = { sid: col('SID'), roll: col('Roll'), section: col('Sec'), name: col('Name'), total: col('Total'), gpa: col('GPA'), gp: col('GP'), grade: col('LG'), merit_class: col('MC'), merit_section: col('MS'), working_days: col('WD'), present_days: col('PD') };
  if (at.section < 0) return { error: 'The sheet has no "Sec" column.', students: [], problems: [] };
  const starts = head.map((x, i) => /^subject$/i.test(x) ? i : -1).filter(i => i >= 0);
  const blocks = starts.map((from, k) => ({ from, to: starts[k + 1] ?? head.length, title: text(above[from]) }));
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
      return { subject: text(r[b.from]) || b.title, grade, marks };
    }).filter(s => s.subject && (s.grade || Object.keys(s.marks).length));
    students.push({
      student_id: id, roll: text(cell('roll')), section: text(cell('section')), name: text(cell('name')),
      total: num(cell('total')), gpa: num(cell('gpa')), gp: num(cell('gp')), grade: text(cell('grade')),
      merit_class: num(cell('merit_class')), merit_section: num(cell('merit_section')),
      working_days: num(cell('working_days')), present_days: num(cell('present_days')), subjects,
    });
  });
  return { students, problems };
}
