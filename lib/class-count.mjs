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
