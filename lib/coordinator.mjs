// Matching a coordinator's classes against the many ways a class is written:
// student records "Six"/"BS-E", routine "VI-A"/"IX-BS-EV", lesson plans "Class Four"/"Nine-Ten".
export const CLASS_NAMES = ['Nursery', 'KG', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'BBA', 'Mgt'];
const ALIASES = { 'nur.': 'nursery', nur: 'nursery', ii: 'two', iii: 'three', iv: 'four', v: 'five', vi: 'six', vii: 'seven', viii: 'eight', ix: 'nine', x: 'ten', xi: 'eleven', xii: 'twelve', i: 'one' };

export const canon = label => { const s = String(label || '').toLowerCase().trim().replace(/^class\s+/, ''); return ALIASES[s] || s; };
/** "Nine-Ten" is a book shared by two classes. */
export const classKeysOf = label => String(label || '').split(/\s*(?:[-–/&,]|\band\b)\s*/).map(canon).filter(Boolean);
export const sectionKey = s => String(s || '').toUpperCase().replace(/\s+/g, '').replace(/^BS-EV$/, 'BS-E');

/** Does one of the assignments cover this class (and section, when both name one)? */
export const covers = (list, cls, section) => (list || []).some(a => classKeysOf(cls).includes(canon(a.class)) && (!a.section || !section || sectionKey(a.section) === sectionKey(section)));

/** "IX-BS-EV" -> { grade: "IX", section: "BS-EV" } */
export function splitRoutineClass(name) {
  const s = String(name || ''), i = s.indexOf('-');
  return i < 0 ? { grade: s, section: '' } : { grade: s.slice(0, i), section: s.slice(i + 1) };
}

/** Every spelling lesson plans and materials use for these assignments. */
export function classSpellings(list) {
  const out = new Set();
  for (const a of list || []) {
    const name = CLASS_NAMES.find(n => canon(n) === canon(a.class)) || a.class;
    out.add(name); out.add('Class ' + name);
    if (name === 'Nine' || name === 'Ten') out.add('Nine-Ten');
    if (name === 'Twelve') out.add('XII');
  }
  return [...out];
}
