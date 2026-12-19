// Exam routine upload: turns the rows of the two Excel sheets (exam routine, invigilation) into clean records.
// Pure functions, shared by the server and the tests. The periods are the school's period labels, so the class XP and
// the adjustment board can tell which classes are not held on an exam day.
import { PERIODS } from './duty-core.mjs';

const FOURTH = ['4th/junior tiffin', '4th/senior tiffin'];
const byNumber = n => (n === 4 ? FOURTH : [PERIODS.find(p => p.startsWith(`${n}`))]);

export const PAPER_HEADERS = ['Class', 'Date', 'Periods', 'Time', 'Subject', 'Room', 'Note'];
export const DUTY_HEADERS = ['Date', 'Periods', 'Time', 'Room', 'Class', 'Teacher', 'Note'];
export const SEAT_HEADERS = ['Class', 'Roll', 'Name', 'Room', 'Seat'];

const key = h => String(h == null ? '' : h).toLowerCase().replace(/[^a-z]/g, '');
const ALIAS = {
  class: ['class', 'classname', 'for'], date: ['date', 'examdate', 'day'], periods: ['periods', 'period'], time: ['time', 'timing', 'duration'],
  subject: ['subject', 'paper', 'exam'], room: ['room', 'hall', 'venue', 'location'], note: ['note', 'notes', 'remark', 'remarks'],
  teacher: ['teacher', 'shortname', 'invigilator', 'teachershortname'],
  roll: ['roll', 'rollno', 'rollnumber'], seat: ['seat', 'seatno', 'seatnumber'], studentname: ['name', 'studentname', 'student'],
};
function pick(row, field) {
  for (const [h, v] of Object.entries(row || {})) if (ALIAS[field].includes(key(h))) return v;
  return '';
}
const text = (v, n = 120) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

/** Excel date (a Date, a serial number, "2026-12-20", "20/12/2026", "20 Dec 2026") to YYYY-MM-DD, or null. */
export function parseDate(v) {
  if (v instanceof Date && !isNaN(v)) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  const s = text(v);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (m) return ok(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/);
  if (m) { const mo = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].slice(0, 3).toLowerCase()); if (mo >= 0) return ok(+m[3], mo + 1, +m[1]); }
  return null;
}
function ok(y, mo, d) {
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}

/** "1st-3rd", "1,2,3", "4th", "2nd and 3rd", "5th/junior" ... to the period labels. Blank = the whole day ([]). */
export function parsePeriods(v) {
  const s = text(v).toLowerCase();
  if (!s || /^(all|whole day|full day|any)$/.test(s)) return { periods: [] };
  const set = new Set();
  const parts = s.split(/[,;&]|\band\b/).map(x => x.trim()).filter(Boolean);
  for (const part of parts) {
    const range = part.match(/^(\d)\s*(?:st|nd|rd|th)?\s*(?:-|–|to)\s*(\d)\s*(?:st|nd|rd|th)?$/);
    if (range) {
      const a = +range[1], b = +range[2];
      if (a < 1 || b > 7 || a > b) return { error: `Bad period range "${part}"` };
      for (let n = a; n <= b; n++) byNumber(n).forEach(p => set.add(p));
      continue;
    }
    const one = part.match(/^(\d)\s*(?:st|nd|rd|th)?(?:\s*\/?\s*(junior|senior))?/);
    if (!one || +one[1] < 1 || +one[1] > 7) return { error: `Unknown period "${part}"` };
    const n = +one[1];
    if (n === 4 && one[2]) set.add(FOURTH.find(p => p.includes(one[2])));
    else byNumber(n).forEach(p => set.add(p));
  }
  return { periods: PERIODS.filter(p => set.has(p)) };
}

const ROMAN = { NUR: 'Nursery', NURSERY: 'Nursery', KG: 'KG', I: 'One', II: 'Two', III: 'Three', IV: 'Four', V: 'Five', VI: 'Six', VII: 'Seven', VIII: 'Eight', IX: 'Nine', X: 'Ten', XI: 'Eleven', XII: 'Twelve' };
const NUMBER = { 1: 'One', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten', 11: 'Eleven', 12: 'Twelve' };
/** The class a paper is for, in the student portal's wording ("X", "Ten", "10", "Class Ten" -> "Ten"; "X-BS-EV" stays the section). */
export function studentClassOf(c) {
  const head = text(c).toUpperCase().replace(/^CLASS\s+/, '').split('-')[0].replace(/\./g, '').trim();
  return ROMAN[head] || NUMBER[head] || (head ? head[0] + head.slice(1).toLowerCase() : '');
}
/** Does a paper written for `paperClass` ("X", "VII", "X-BS-EV") cover the routine class `cls` ("X-BS-EV")? */
export function classCovers(paperClass, cls) {
  const p = text(paperClass).toUpperCase(), c = text(cls).toUpperCase();
  return !!p && (p === c || c.startsWith(p + '-'));
}

/** Rows of the two sheets (objects keyed by the column titles) to clean records plus a list of problems. */
export function parseExam(paperRows, dutyRows, seatRows) {
  const papers = [], duties = [], seats = [], errors = [], warnings = [];
  (paperRows || []).forEach((r, i) => {
    const line = i + 2;
    const cls = text(pick(r, 'class'), 40), subject = text(pick(r, 'subject'), 80);
    if (!cls && !subject && !text(pick(r, 'date'))) return;                       // an empty row
    const date = parseDate(pick(r, 'date')), per = parsePeriods(pick(r, 'periods'));
    if (!cls) errors.push(`Exam routine, row ${line}: the class is missing.`);
    if (!date) errors.push(`Exam routine, row ${line}: the date "${text(pick(r, 'date'))}" is not a date.`);
    if (per.error) errors.push(`Exam routine, row ${line}: ${per.error}.`);
    if (cls && date && !per.error) papers.push({ class_name: cls, exam_date: date, periods: per.periods, time_text: text(pick(r, 'time'), 40) || null, subject: subject || null, room: text(pick(r, 'room'), 40) || null, note: text(pick(r, 'note'), 200) || null });
  });
  (dutyRows || []).forEach((r, i) => {
    const line = i + 2;
    const teacher = text(pick(r, 'teacher'), 20);
    if (!teacher && !text(pick(r, 'date'))) return;
    const date = parseDate(pick(r, 'date')), per = parsePeriods(pick(r, 'periods'));
    if (!teacher) errors.push(`Invigilation, row ${line}: the teacher is missing.`);
    if (!date) errors.push(`Invigilation, row ${line}: the date "${text(pick(r, 'date'))}" is not a date.`);
    if (per.error) errors.push(`Invigilation, row ${line}: ${per.error}.`);
    else if (!per.periods.length) errors.push(`Invigilation, row ${line}: give the periods of the duty.`);
    if (teacher && date && !per.error && per.periods.length) duties.push({ exam_date: date, periods: per.periods, time_text: text(pick(r, 'time'), 40) || null, room: text(pick(r, 'room'), 40) || null, class_name: text(pick(r, 'class'), 40) || null, teacher_shortname: teacher, note: text(pick(r, 'note'), 200) || null });
  });
  (seatRows || []).forEach((r, i) => {
    const line = i + 2;
    const cls = text(pick(r, 'class'), 40), roll = text(pick(r, 'roll'), 20), room = text(pick(r, 'room'), 40), seat = text(pick(r, 'seat'), 20);
    if (!cls && !roll && !room && !seat) return;
    if (!cls) errors.push(`Seat plan, row ${line}: the class is missing.`);
    else if (!roll) errors.push(`Seat plan, row ${line}: the roll is missing.`);
    else if (!room && !seat) errors.push(`Seat plan, row ${line}: give the room or the seat.`);
    else seats.push({ class_name: cls, roll, student_name: text(pick(r, 'studentname'), 80) || null, room: room || null, seat_no: seat || null });
  });
  const seen = new Set();
  seats.forEach(x => { const k = studentClassOf(x.class_name) + '|' + x.roll.replace(/^0+/, ''); if (seen.has(k)) warnings.push(`Seat plan: ${x.class_name} roll ${x.roll} appears twice.`); seen.add(k); });
  if (!papers.length && !errors.length) warnings.push('The exam routine sheet has no rows.');
  return { papers, duties, seats, errors, warnings };
}
