// Which classes a teacher reviews (set in Study Zone Settings), and whether a
// class label on a card, question or quiz falls inside them. Labels are typed by
// hand in places, so "Class Nine", "Nine" and "Nine-Ten" are all understood.

export const classKeys = label => String(label || '').toLowerCase().trim().replace(/^class\s+/, '')
  .split(/\s*(?:[-–/&,]|\band\b)\s*/).map(s => s.replace(/^class\s+/, '').trim()).filter(Boolean);

export function reviewScope(rows) {
  const scope = { card: new Set(), question: new Set(), quiz: new Set() };
  (rows || []).forEach(r => classKeys(r.class_name).forEach(k => scope[r.role]?.add(k)));
  return scope;
}

export const covers = (set, label) => !!set && set.size > 0 && classKeys(label).some(k => set.has(k));
