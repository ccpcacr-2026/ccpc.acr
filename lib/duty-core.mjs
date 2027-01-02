// Pure rules for working days and for the cause of an adjustment (leave, early leave, short leave, duty).
// Shared by the server and the tests; the SQL functions teacher_staff.day_off_reason / is_working_day follow the same rules.

export const PERIODS = ['1st', '2nd', '3rd', '4th/junior tiffin', '4th/senior tiffin', '5th', '6th', '7th'];

export const CAUSES = {
  leave:        { label: 'Leave',                       all: true,  needsText: false },
  early_leave:  { label: 'Early leave',                 all: false, needsText: false, fromPeriod: true },
  short_leave:  { label: 'Short leave',                 all: false, needsText: false },
  duty_campus:  { label: 'Other duty in campus',        all: false, needsText: true },
  duty_outside: { label: 'Other duty outside campus',   all: false, needsText: true },
};
export const isDuty = c => c === 'duty_campus' || c === 'duty_outside';

export const DEFAULT_POLICY = {
  causes: {
    leave: { keep_xp: false }, early_leave: { keep_xp: false }, short_leave: { keep_xp: false },
    duty_campus: { keep_xp: true, bonus: true }, duty_outside: { keep_xp: true, bonus: true },
  },
  duty_bonus_mode: 'once',
  pause_on_exam: true,
};

// Settings row `adjust_policy` merged over the defaults, so a missing key never breaks anything.
export function normalizePolicy(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const causes = {};
  for (const k of Object.keys(CAUSES)) {
    const d = DEFAULT_POLICY.causes[k], r = (p.causes && p.causes[k]) || {};
    causes[k] = { keep_xp: typeof r.keep_xp === 'boolean' ? r.keep_xp : d.keep_xp, bonus: typeof r.bonus === 'boolean' ? r.bonus : !!d.bonus };
  }
  return {
    causes,
    duty_bonus_mode: p.duty_bonus_mode === 'period' ? 'period' : 'once',
    pause_on_exam: typeof p.pause_on_exam === 'boolean' ? p.pause_on_exam : true,
  };
}

const iso = v => String(v || '').slice(0, 10);
const dow = d => new Date(iso(d) + 'T00:00:00Z').getUTCDay();

// Why a date is not a working day for a section, or null when it is one.
// events: calendar_events rows {event_date, end_date, event_type, is_observance, audience, title}; overrides: [{section, work_date}]
export function dayOffReason(section, date, events, overrides) {
  const d = iso(date);
  if ((overrides || []).some(o => o.section === section && iso(o.work_date) === d)) return null;
  if ([5, 6].includes(dow(d))) return 'Weekly holiday';
  const hit = (events || []).filter(e => e.event_type === 'holiday' && !e.is_observance
    && !(e.audience && Array.isArray(e.audience.sections) && !e.audience.sections.includes(section))
    && d >= iso(e.event_date) && d <= iso(e.end_date || e.event_date))
    .sort((a, b) => iso(b.event_date).localeCompare(iso(a.event_date)))[0];
  return hit ? hit.title : null;
}

// The periods a cause puts up for cover. `mine` = the periods where the teacher has a class that day and nobody covers yet.
// opts: { from: 'period label' (early leave), selected: [labels] (short leave and duties) }. Returns { periods } or { error }.
export function periodsForCause(cause, mine, opts = {}) {
  const meta = CAUSES[cause];
  if (!meta) return { error: 'Pick a cause.' };
  const order = PERIODS;
  const own = order.filter(p => (mine || []).includes(p));
  let periods;
  if (meta.all) periods = own;
  else if (meta.fromPeriod) {
    const i = order.indexOf(opts.from);
    if (i < 0) return { error: 'Pick the period he leaves from.' };
    // the leaving period is kept first even when it is free: it is where the teacher starts being away
    periods = [order[i], ...own.filter(p => order.indexOf(p) > i)];
  } else {
    const sel = Array.isArray(opts.selected) ? opts.selected : [];
    periods = order.filter(p => sel.includes(p));
    if (!periods.length) return { error: 'Tick at least one period.' };
  }
  if (!periods.length && !isDuty(cause)) return { error: 'He has no class left to adjust.' };
  return { periods };
}

// The periods in which a teacher with this cause is not there to cover anyone, free periods included:
// leave = the whole day, early leave = from the leaving period to the end, the others = the periods chosen.
export function awayPeriods(absence) {
  const cause = absence && absence.cause;
  const chosen = (absence && absence.periods) || [];
  if (cause === 'leave') return [...PERIODS];
  if (cause === 'early_leave') {
    const i = PERIODS.findIndex(p => chosen.includes(p));
    return i < 0 ? [] : PERIODS.slice(i);
  }
  return PERIODS.filter(p => chosen.includes(p));
}

// A duty has a type and, if given, a place. An older page sends one text: its first line is the type, the rest the place.
export function dutyParts(p) {
  const tidy = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  const src = p || {}, [first, ...rest] = String(src.description || '').trim().split(/\r?\n/);
  const old = src.duty_type == null;
  const type = tidy(old ? first : src.duty_type, 120), place = tidy(old ? rest.join(' ') : src.duty_place, 80);
  return { type, place, text: [type, place].filter(Boolean).join(', ') };
}

export function checkDuty(cause, description) {
  const meta = CAUSES[cause];
  if (meta && meta.needsText && String(description || '').trim().length < 3) return 'Describe the duty.';
  return null;
}

// Which of a section's ready days the board opens on (first) and which ones can be changed (open, earliest first):
// today and every coming day. A day that has passed can only be looked at.
// Today; else the nearest coming day; else the last day that was made ready.
export function boardDays(rows, today) {
  const all = rows.map(r => ({ date: String(r.adjustment_date).slice(0, 10), row: r })).sort((a, b) => a.date.localeCompare(b.date));
  const coming = all.filter(x => x.date >= today), first = coming[0] || all[all.length - 1] || null;
  return { first: first && first.row, open: coming };
}

// ── Permanent adjustments: a class goes to another teacher every week until it is stopped ──
const lowSn = v => String(v == null ? '' : v).trim().toLowerCase();
const notHeld = v => /^(postponed|exam)$/i.test(v) || /\(free\)\s*$/i.test(v);
/** Which entries can be put on this day's board. board: as the page gets it; list: permanent_adjustments rows of its weekday. */
export function placePermanent(board, list) {
  const place = [], skipped = [], busy = new Set();
  const cell = (sn, p) => String((((board.rows || []).find(r => lowSn(r.shortname) === lowSn(sn)) || {}).periods || {})[p] || '').trim();
  for (const x of list) {
    const p = x.period_label, name = `${p} ${x.class_name}`;
    if (board.adjustments.some(a => lowSn(a.shortname) === lowSn(x.from_shortname) && a.period === p)) continue;   // that day's own choice stays
    const v = cell(x.from_shortname, p);
    if (!v || notHeld(v)) continue;   // no class that day
    const [cls, ...rest] = v.split(';');
    if (!rest.length || !x.class_name.split(' + ').includes(cls.trim())) { skipped.push(`${name}: the routine has changed`); continue; }
    const his = cell(x.to_shortname, p);
    if ((his && !notHeld(his)) || busy.has(lowSn(x.to_shortname) + '|' + p)) { skipped.push(`${name}: ${x.to_shortname} is not free`); continue; }
    busy.add(lowSn(x.to_shortname) + '|' + p);
    place.push({ id: x.id, from: x.from_shortname, to: x.to_shortname, period: p, cls: cls.trim(), subject: rest.join(';').trim() });
  }
  return { place, skipped };
}
/** form: { slots, teachers, honours }, active: the running entries, items: [{ dow, period }]. Returns { rows } to save or { error }. */
export function checkPermanent(form, active, from, to, items) {
  const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const known = sn => (form.teachers || []).find(t => lowSn(t) === lowSn(sn)), taker = known(to);
  if (!taker) return { error: 'Choose the teacher who takes the classes.' };
  if (lowSn(from) === lowSn(to)) return { error: 'Choose another teacher.' };
  if (!Array.isArray(items) || !items.length) return { error: 'Tick at least one class.' };
  const rows = [], seen = new Set();
  for (const it of items) {
    const at = form.slots.filter(s => s.dow === Number(it.dow) && s.period === it.period), key = `${it.dow}|${it.period}`, when = `${DAY[it.dow]} ${it.period}`;
    if (seen.has(key)) continue; seen.add(key);
    const own = at.filter(s => s.sn.some(n => lowSn(n) === lowSn(from)));
    if (!own.length) return { error: `${from} has no class on ${when}.` };
    if (active.some(a => a.day_of_week === Number(it.dow) && a.period_label === it.period && lowSn(a.from_shortname) === lowSn(from))) return { error: `${when} is already on the permanent list. Stop that one first.` };
    if (at.some(s => s.sn.some(n => lowSn(n) === lowSn(to))) || active.some(a => a.day_of_week === Number(it.dow) && a.period_label === it.period && lowSn(a.to_shortname) === lowSn(to))) return { error: `${taker} is not free on ${when}.` };
    if (form.honours && own.some(s => s.sec !== 'school' && form.honours.includes(lowSn(to)) !== (s.sec === 'honours'))) return { error: 'An Honours class goes only to an Honours teacher, and a College class only to a College teacher.' };
    const subj = s => { const l = s.subject.split('/').map(x => x.trim()); return l.length === s.sn.length ? l[s.sn.findIndex(n => lowSn(n) === lowSn(from))] : s.subject; };
    rows.push({ class_name: [...new Set(own.map(s => s.cls))].join(' + '), day_of_week: Number(it.dow), period_label: it.period, subject: [...new Set(own.map(subj))].join(', '), from_shortname: own[0].sn.find(n => lowSn(n) === lowSn(from)), to_shortname: taker });
  }
  return { rows };
}
