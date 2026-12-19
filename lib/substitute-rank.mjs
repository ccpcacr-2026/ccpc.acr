// Who can cover a period, and in what order to offer them. This is the rule of the old adjustment
// script ("dropdown builder"), kept in plain code so it can be tested:
//   free   = nothing in that period, or a rotating subject that is not running that day: the board marks the
//            cell "Class;Subject (free)" for the teacher whose subject (Library, PS, P.Edu., CE ...) is off that half of the month
//   inARow = how many classes in a row the teacher would have with this one added
//   inADay = classes already that day
//   given  = adjustments they have already covered (today and all earlier days)
//   libps  = Library / Public Speaking periods that day
// Order: fewest in a row first, then lightest day, then partners of the subject, then fewest given.
export const PERIODS = ['1st', '2nd', '3rd', '4th/junior tiffin', '4th/senior tiffin', '5th', '6th', '7th'];
export const isLibPs = subject => /\b(lib(rary)?|ps|public\s*speaking)\b|^l\.?\s*\/?\s*ps$/i.test(String(subject || '').trim());
const norm = s => String(s == null ? '' : s).trim().toLowerCase();

/** One cell of the board: "Class;Subject" (normal), "Class;Subject (ABS)" (covering for someone), or a bare name (covered by). */
function cellKind(val) {
  const v = String(val || '').trim();
  if (!v) return { kind: 'empty' };
  if (/^(postponed|exam)$/i.test(v)) return { kind: 'free' };   // the class is not held, so the teacher is free
  if (!v.includes(';')) return { kind: 'away' };            // this teacher's class is covered by someone else
  const raw = v.split(';')[1];
  const free = /\(free\)\s*$/i.test(raw), subject = raw.replace(/\s*\([^)]*\)\s*$/, '');
  return { kind: free ? 'free' : 'class', libps: isLibPs(subject) };
}

/**
 * @param rows   board rows: [{ shortname, periods: { '1st': 'VI-A;Math', ... } }]
 * @param period the period to cover
 * @param absent shortname of the teacher who is away (never offered)
 * @param given  { shortnameLower: number } adjustments covered so far
 * @param partners Set of lower-case shortnames who teach the same subject in that class
 */
export function rankSubstitutes({ rows, period, absent = '', given = {}, partners = new Set(), periods = PERIODS }) {
  const at = periods.indexOf(period);
  const out = [];
  for (const r of rows) {
    if (norm(r.shortname) === norm(absent)) continue;
    const here = cellKind(r.periods[period]);
    if (here.kind !== 'empty' && here.kind !== 'free') continue;
    const busy = p => cellKind(r.periods[p]).kind === 'class';
    let before = 0, after = 0;
    for (let i = at - 1; i >= 0 && busy(periods[i]); i--) before++;
    for (let i = at + 1; i < periods.length && busy(periods[i]); i++) after++;
    const inADay = periods.filter(busy).length, libps = periods.filter(p => cellKind(r.periods[p]).libps).length;
    out.push({ shortname: r.shortname, inARow: before + 1 + after, inADay, given: given[norm(r.shortname)] || 0, libps, partner: partners.has(norm(r.shortname)) });
  }
  out.sort((a, b) => a.inARow - b.inARow || a.inADay - b.inADay || Number(b.partner) - Number(a.partner) || a.given - b.given || a.shortname.localeCompare(b.shortname));
  return out.map(o => ({ ...o, label: `${o.shortname} (${o.inARow}, ${o.inADay}, ${o.given}, L./PS: ${o.libps})` }));
}
