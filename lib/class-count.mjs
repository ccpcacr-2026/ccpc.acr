// "Count classes in a period": the subject's total in a class, partners' classes included.
// A partner is anyone else the routine puts on the same subject in the same class-section.

const key = s => String(s || '').toLowerCase().replace(/\s+/g, '');

/** One entry per teacher of a routine slot, with that teacher's own slice of a split subject
 *  (same rule as getWeeklyRoutine). */
function teachersOf(slot) {
  const names = slot.teacher_shortnames || [];
  const parts = String(slot.subject || '').split('/').map(s => s.trim());
  const oneToOne = parts.length === (names.length || (slot.teacher_ids || []).length);
  return names.map((n, i) => ({ short: String(n).trim(), id: (slot.teacher_ids || [])[i], subj: oneToOne ? parts[i] : String(slot.subject || '').trim() }))
    .filter(t => t.short);
}

/**
 * rows:   [{cls: 'Nine-A' or 'Nine-A, Nine-B', subj}] the teacher's own rows
 * slots:  routine_slots rows of the section
 * days:   [{date, dow}] dow = the weekday whose routine that date follows
 * held:   (date, period, className) => was that class held?
 * Returns one group per class + subject that has a partner. Rows of the same subject that share a
 * class are one group, so nothing is counted twice.
 */
export function partnerTotals({ rows, slots, me, meId, days, held }) {
  const groups = [];
  for (const r of rows) {
    let g = { subj: r.subj, classes: new Set(String(r.cls).split(', ')) };
    for (let i = groups.length - 1; i >= 0; i--) {
      const o = groups[i];
      if (key(o.subj) !== key(g.subj) || ![...o.classes].some(c => g.classes.has(c))) continue;
      o.classes.forEach(c => g.classes.add(c));
      groups.splice(i, 1);
    }
    groups.push(g);
  }
  const mine = t => key(t.short) === key(me) || (!!meId && t.id === meId);
  const byDow = new Map();
  for (const s of slots) (byDow.get(s.day_of_week) || byDow.set(s.day_of_week, []).get(s.day_of_week)).push(s);

  const out = [];
  for (const g of groups) {
    const names = new Map();                                  // teacher key -> {short, periods}
    const all = new Set(), own = new Set();
    const touches = s => g.classes.has(s.class_name);
    // partners come from the whole weekly routine, so one with no class in this range still shows as 0
    for (const s of slots) if (touches(s)) for (const t of teachersOf(s)) {
      if (key(t.subj) === key(g.subj) && !mine(t) && !names.has(key(t.short))) names.set(key(t.short), { short: t.short, periods: new Set() });
    }
    if (!names.size) continue;
    for (const d of days) for (const s of byDow.get(d.dow) || []) {
      if (!touches(s) || !held(d.date, s.period_label, s.class_name)) continue;
      for (const t of teachersOf(s)) {
        if (key(t.subj) !== key(g.subj)) continue;
        const k = `${d.date}|${s.period_label}`;
        all.add(k);
        if (mine(t)) own.add(k); else names.get(key(t.short)).periods.add(k);
      }
    }
    out.push({
      cls: [...g.classes].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join(', '),
      subj: g.subj, mine: own.size, total: all.size,
      partners: [...names.values()].map(n => ({ short: n.short, held: n.periods.size })).sort((a, b) => a.short.localeCompare(b.short)),
    });
  }
  return out.sort((a, b) => a.cls.localeCompare(b.cls, undefined, { numeric: true }) || a.subj.localeCompare(b.subj));
}

/**
 * Classes of every teacher between two dates. A period counts once, also when two sections sit together in it.
 * slots: routine_slots rows (section too) · dates: ['2027-01-03'] · dowOf(section, date): the weekday whose routine is followed
 * held(slot, date): was that class held? · adjustments: [{date, period, from, to}]
 * -> Map(lower-case code -> { code, routine, lib, given, taken, total })
 *    routine = by the weekly routine, lib = Library/PS periods among them, given / taken = adjustments,
 *    total = routine - given + taken
 */
export function teacherTotals({ slots, dates, dowOf, held, adjustments }) {
  const out = new Map();
  const at = code => { const k = key(code); if (!out.has(k)) out.set(k, { code: String(code).trim(), own: new Map(), given: new Set(), taken: new Set() }); return out.get(k); };
  const byDow = new Map();
  for (const s of slots) {
    for (const n of s.teacher_shortnames || []) if (key(n)) at(n);
    const k = `${s.section}|${s.day_of_week}`;
    (byDow.get(k) || byDow.set(k, []).get(k)).push(s);
  }
  const sections = [...new Set(slots.map(s => s.section))];
  for (const d of dates) for (const sec of sections) for (const s of byDow.get(`${sec}|${dowOf(sec, d)}`) || []) {
    if (!held(s, d)) continue;
    const lib = /^library/i.test(String(s.subject || '').trim());
    for (const n of s.teacher_shortnames || []) {
      if (!key(n)) continue;
      const own = at(n).own, k = `${d}|${s.period_label}`;
      own.set(k, lib && own.get(k) !== false);   // a period with any other class in it is not a library period
    }
  }
  for (const a of adjustments || []) {
    const k = `${a.date}|${a.period}`;
    // a class that was not held, or that was not this teacher's by the routine, is not taken off
    if (at(a.from).own.has(k)) at(a.from).given.add(k);
    if (key(a.to)) at(a.to).taken.add(k);
  }
  for (const [k, t] of out) out.set(k, { code: t.code, routine: t.own.size, lib: [...t.own.values()].filter(Boolean).length, given: t.given.size, taken: t.taken.size, total: t.own.size - t.given.size + t.taken.size });
  return out;
}
