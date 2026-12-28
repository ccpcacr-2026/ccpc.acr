// The Aggregated result: the software makes it from the saved Half Yearly and Yearly records.
// Same rule as the annual transcript template: each subject's marks are the average of the two exams;
// 1st and 2nd papers count as one subject for the grade; WLO-type subjects stay out of the total and GPA.
const r2 = n => Math.round(n * 100) / 100;
const text = v => String(v ?? '').trim();

export const paperSet = title => text(title).replace(/(\s*-\s*|\s+)(II|I|1st(\s*paper)?|2nd(\s*paper)?)$/i, '').toLowerCase();

const taken = s => (s.subjects || []).filter(x => text(x.subject));

// The sheets carry no full marks, so they are proposed from the highest mark and can be corrected on screen.
export function aggregateSubjects(records) {
  const top = new Map();
  records.forEach(s => taken(s).forEach(x => top.set(x.title, Math.max(top.get(x.title) || 0, Number(x.marks?.['+CT']) || 0))));
  return [...top].map(([title, max]) => ({ title, highest: r2(max), full: max > 50 ? 100 : 50, counted: !/^wlo$/i.test(title) }));
}

const band = (scales, pct) => [...scales].sort((a, b) => b.min_mark - a.min_mark).find(s => r2(pct) >= Number(s.min_mark)) || null;
const bandOfGpa = (scales, gpa) => [...scales].sort((a, b) => b.gp - a.gp).find(s => gpa >= Number(s.gp)) || null;

function averageSubject(title, cells) {
  const marks = {};
  cells.forEach(c => Object.entries(c.marks || {}).forEach(([k, v]) => { marks[k] = (marks[k] || 0) + (Number(v) || 0); }));
  Object.keys(marks).forEach(k => { marks[k] = r2(marks[k] / cells.length); });
  return { title, subject: cells[cells.length - 1].subject, grade: '', marks };
}

export function aggregateRecords({ half, yearly, subjects, scales }) {
  const setup = new Map(subjects.map(s => [s.title, s]));
  const titles = [...new Set([...yearly, ...half].flatMap(s => (s.subjects || []).map(x => x.title)))];
  const byId = list => new Map(list.map(s => [text(s.student_id), s]));
  const h = byId(half), y = byId(yearly);
  const students = [...new Set([...y.keys(), ...h.keys()])].map(id => {
    const own = [h.get(id), y.get(id)].filter(Boolean), info = own[own.length - 1];
    const out = titles.map(title => {
      const cells = own.map(s => taken(s).find(x => x.title === title)).filter(Boolean);
      return cells.length ? averageSubject(title, cells) : { title, subject: '', grade: '', marks: {} };
    });
    const sets = new Map();
    out.forEach(x => { if (x.subject) { const k = paperSet(x.title); sets.set(k, [...(sets.get(k) || []), x]); } });
    let total = 0, gp = 0, n = 0, failed = false;
    sets.forEach(list => {
      const full = list.reduce((a, x) => a + (Number(setup.get(x.title)?.full) || 0), 0);
      const got = list.reduce((a, x) => a + (x.marks['+CT'] || 0), 0);
      const g = full ? band(scales, (list.length > 1 ? Math.ceil(got - 1e-6) : got) / full * 100) : null;   // two papers: the sum is rounded up, as on the school sheets
      list[list.length - 1].grade = g?.letter_grade || '';
      if (!list.some(x => setup.get(x.title)?.counted !== false)) return;
      total += got; n++;
      gp += Number(g?.gp) || 0;
      if (!Number(g?.gp)) failed = true;
    });
    const gpa = failed || !n ? 0 : r2(gp / n);
    const days = k => own.some(s => s[k] != null) ? own.reduce((a, s) => a + (Number(s[k]) || 0), 0) : null;
    return {
      student_id: id, section: info.section, roll: info.roll, name: info.name, contact: info.contact || '', gender: info.gender || '', pre_exam: '', pre_result: '',
      total: r2(total), gp: r2(gp), gpa, grade: bandOfGpa(scales, gpa)?.letter_grade || (gpa ? '' : 'F'),
      working_days: days('working_days'), present_days: days('present_days'), subjects: out,
    };
  });
  // merit: passed students only, by GPA then total (failed students get none), as on the school sheets
  const rank = (list, key) => { students.forEach(s => { s[key] ??= null; }); list.filter(s => s.gpa > 0).sort((a, b) => b.gpa - a.gpa || b.total - a.total || Number(a.roll) - Number(b.roll)).forEach((s, i) => { s[key] = i + 1; }); };
  rank(students, 'merit_class');
  [...new Set(students.map(s => s.section))].forEach(sec => rank(students.filter(s => s.section === sec), 'merit_section'));
  const brief = s => ({ student_id: text(s.student_id), name: s.name, section: s.section, roll: s.roll });
  return { students, halfOnly: half.filter(s => !y.has(text(s.student_id))).map(brief), yearlyOnly: yearly.filter(s => !h.has(text(s.student_id))).map(brief) };
}
