// The Live Classes report: one row per expected teacher per period, and the students of each class per day.
const up = v => String(v == null ? '' : v).trim().toUpperCase();
export const MAX_REPORT_DAYS = 31;

/** The dates from `from` to `to`, never past `today`, at most MAX_REPORT_DAYS (the latest ones). */
export function reportDates(from, to, today) {
  const ok = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  let a = ok(from) ? from : today, b = ok(to) ? to : today;
  if (a > b) [a, b] = [b, a];
  if (b > today) b = today;
  const out = [];
  for (let d = new Date(b + 'T00:00:00Z'); out.length < MAX_REPORT_DAYS; d.setUTCDate(d.getUTCDate() - 1)) {
    const day = d.toISOString().slice(0, 10);
    if (day < a) break;
    out.push(day);
  }
  return out.reverse();
}

export const splitClass = name => {
  const parts = String(name).split('-');
  return { cls: parts[0], section: parts.slice(1).join('-') };
};

/**
 * Rows of one day from the dashboard's classes. A day on which nobody punched at all is taken as "not in
 * use": its unpunched periods are 'norecord', not missed. A day with no student attendance gives no
 * student rows (it would read as everyone absent).
 */
export function dayRows(date, classes, { cls = '', section = '' } = {}) {
  const want = name => { const c = splitClass(name); return (!cls || c.cls === cls) && (!section || c.section === section); };
  const punched = classes.some(c => c.lastIn != null || c.periods.some(p => p.teachers.some(t => t.in != null)));
  const marked = classes.some(c => c.counts && c.counts.present > 0);
  const periods = [], students = [];
  classes.filter(c => want(c.name)).forEach(c => {
    c.periods.forEach(p => {
      const base = { date, class: c.name, period: p.period, start: p.start ?? null, end: p.end ?? null, subject: p.subject };
      if (p.uncovered) periods.push({ ...base, teacher: '', state: 'uncovered' });
      p.teachers.forEach(t => {
        if (t.state === 'upcoming' || t.state === 'due') return;
        const state = t.in == null && !punched ? 'norecord' : t.state;
        periods.push({
          ...base, teacher: t.shortname, name: t.name || '', for: t.for || '', in: t.in ?? null, out: t.out ?? null, auto: !!t.auto, state,
        });
      });
    });
    if (marked && c.counts && !c.off) students.push({ date, class: c.name, total: c.counts.total, present: c.counts.present, out: c.counts.out });
  });
  return { periods, students };
}

/** Per teacher: periods held, late, missed and covered for others. A combined period counts once. */
export function teacherSummary(rows) {
  const teachers = new Map(), seen = new Set();
  rows.forEach(r => {
    if (!r.teacher || r.state === 'norecord' || r.state === 'nocard') return;
    const key = `${up(r.teacher)}|${r.date}|${r.start}`;
    if (seen.has(key)) return;
    seen.add(key);
    const t = teachers.get(up(r.teacher)) || { teacher: r.teacher, name: r.name, periods: 0, taken: 0, late: 0, missed: 0, covered: 0 };
    teachers.set(up(r.teacher), t);
    t.periods++;
    if (r.state === 'missing') t.missed++;
    else { t.taken++; if (r.state === 'late') t.late++; if (r.for) t.covered++; }
  });
  return [...teachers.values()].sort((a, b) => b.missed - a.missed || b.late - a.late || a.teacher.localeCompare(b.teacher));
}

/**
 * Arrival and leaving per person per day, from staff-device taps.
 * taps: [{ id, date, at (minutes), kind: 'in' | 'out' | 'both' }]; people: id -> { name, shortname, category }.
 * In is the first tap on an IN (or IN+OUT) device; out is the last tap on an OUT device, or the last on an
 * IN+OUT device when it is a different tap from the arrival.
 */
export function staffDays(taps, people) {
  const days = new Map();
  [...taps].sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at).forEach(t => {
    const key = `${t.date}|${t.id}`;
    const d = days.get(key) || { date: t.date, id: t.id, in: null, out: null };
    days.set(key, d);
    if (t.kind !== 'out' && d.in == null) d.in = t.at;
    else if (t.kind === 'out' || (t.kind === 'both' && t.at - d.in >= 2)) d.out = t.at;
  });
  return [...days.values()].map(d => ({
    ...d, ...(people.get(d.id) || { name: d.id, shortname: '', category: '' }),
    minutes: d.in != null && d.out != null && d.out > d.in ? d.out - d.in : null,
  })).sort((a, b) => a.date.localeCompare(b.date) || String(a.name).localeCompare(String(b.name)));
}
