// Terms of the school classes, read from the exam entries of the academic calendar
// ("CT-1 (I to IX) Starts", "Class X Pre-Test Exam Ends" ...). Each term runs from the day after the
// previous exam to the day before its own exam. Admin, Cord or VP can edit what is made here.

const LADDER = ['nur', 'kg', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
const rung = name => { const t = String(name || '').toLowerCase().replace(/[^a-z]/g, ''); return LADDER.indexOf(t === 'one' ? 'i' : t === 'nursery' ? 'nur' : t); };
const C = '(Nursery|Nur|KG|One|VIII|VII|VI|IV|IX|V|III|II|I|X)';
const RANGE = new RegExp(`\\b${C}\\s*(?:to|-|–)\\s*${C}\\b`, 'i');
const ONE = new RegExp(`\\bClass[\\s\\-(]*${C}\\b`, 'i');

export function examName(title) {
  const t = String(title || '');
  if (/pre[\s-]?test/i.test(t)) return 'Pre-Test';
  if (/model\s*test/i.test(t)) return 'Model Test';
  if (/half[\s-]*yearly/i.test(t)) return 'Half Yearly';
  if (/annual|yearly|final/i.test(t)) return 'Yearly';
  const mid = t.match(/\b(\d(?:st|nd|rd|th))\s*Mid[\s-]*Term\b/i);
  if (mid) return `${mid[1]} Mid Term`;
  const ct = t.match(/\bCT[\s-]*(\d)\b/i) || t.match(/\b(\d)(?:st|nd|rd|th)\s*CT\b/i);
  if (ct) return `CT-${ct[1]}`;
  const term = t.match(/\b(\d(?:st|nd|rd|th))\s*Term\b/i);
  if (term) return `${term[1]} Term`;
  return /\btest\b/i.test(t) && !/monthly|class\s*test/i.test(t) ? 'Test' : null;
}

/** [{name, from, to, start, end}] (from/to = class rungs) from exam events {title, event_date}. */
export function parseExams(events) {
  const found = new Map();
  for (const e of events || []) {
    const title = String(e.title || ''), name = examName(title);
    if (!name || /result/i.test(title)) continue;
    const range = title.match(RANGE), one = range ? null : title.match(ONE);
    if (!range && !one) continue;
    const from = rung(range ? range[1] : one[1]), to = rung(range ? range[2] : one[1]);
    const date = String(e.event_date).slice(0, 10), key = `${name}|${from}|${to}`;
    const x = found.get(key) || { name, from, to, start: null, end: null };
    if (/ends?\b/i.test(title)) x.end = date; else x.start = date;
    if (e.end_date) x.end = String(e.end_date).slice(0, 10);
    found.set(key, x);
  }
  return [...found.values()].filter(x => x.start).map(x => ({ ...x, end: x.end && x.end >= x.start ? x.end : x.start }));
}

const shift = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);

/** One calendar for each set of classes that sits the same exams: [{name, classes, terms}] */
export function calendarsFor(events, grades, session) {
  const exams = parseExams(events), groups = new Map();
  for (const grade of grades) {
    const r = rung(grade); if (r < 0) continue;
    addTerms(groups, grade, exams.filter(x => r >= x.from && r <= x.to), session);
  }
  return [...groups.values()].map(g => {
    const sorted = g.classes.sort((a, b) => rung(a) - rung(b));
    return { name: `Class ${sorted.length > 2 ? `${sorted[0]} to ${sorted[sorted.length - 1]}` : sorted.join(', ')}`, classes: sorted, terms: g.terms };
  });
}

// Each term runs from the day after the previous exam to the day before its own exam.
function addTerms(groups, grade, exams, session) {
  const year = String(session).slice(0, 4);
  const mine = exams.filter(x => x.start.startsWith(year)).sort((a, b) => a.start.localeCompare(b.start));
  const terms = []; let from = `${year}-01-01`;
  for (const x of mine) {
    const last = shift(x.start, -1);
    if (last >= from) terms.push({ name: x.name, start_date: from, end_date: last, exam_name: x.name, exam_start: x.start, exam_end: x.end });
    if (shift(x.end, 1) > from) from = shift(x.end, 1);
  }
  if (!terms.length) return;
  const key = JSON.stringify(terms);
  (groups.get(key) || groups.set(key, { classes: [], terms }).get(key)).classes.push(grade);
}

/** Which routine a class belongs to, by its planning grade. */
export const sectionOfGrade = grade => (/^(XI|XII)$/i.test(String(grade || '')) ? 'college' : /^(BBA|Mgt)\b/i.test(String(grade || '')) ? 'honours' : 'school');

/** College and honours: exam titles name the class ("Class-XI", "BBA-3 & BBA-7", "Mgt-1"). */
export function higherCalendarsFor(events, grades, session) {
  const groups = new Map();
  for (const grade of grades) {
    const names = /^(XI|XII)$/.test(grade) ? new RegExp(`Class[\\s\\-]*${grade}\\b`, 'i') : new RegExp(`\\b${String(grade).replace('-', '[\\s-]*')}\\b`, 'i');
    const found = new Map();
    for (const e of events || []) {
      const title = String(e.title || ''), name = examName(title);
      if (!name || /result/i.test(title) || !names.test(title)) continue;
      const date = String(e.event_date).slice(0, 10), x = found.get(name) || { name, start: null, end: null };
      if (/ends?\b/i.test(title)) x.end = date; else x.start = date;
      if (e.end_date) x.end = String(e.end_date).slice(0, 10);
      found.set(name, x);
    }
    addTerms(groups, grade, [...found.values()].filter(x => x.start).map(x => ({ ...x, end: x.end && x.end >= x.start ? x.end : x.start })), session);
  }
  return [...groups.values()].map(g => ({ name: g.classes.join(', '), classes: g.classes, terms: g.terms }));
}
