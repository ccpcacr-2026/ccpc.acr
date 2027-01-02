// The official chapter names of the NCTB books, and which of them a typed name means.
// Both versions have the same chapters under the same numbers: "Chapter 1: Patterns" (English Version) is
// "অধ্যায় ১: প্যাটার্ন" (Bangla Version). A book printed in one language has one name for both.
// Pure rules, no database. Anything not certain stays as it was typed and is offered as a guess.
import { readName, alike } from './chapter-match.mjs';

const BN = '০১২৩৪৫৬৭৮৯';
const toBn = n => String(n).replace(/\d/g, d => BN[d]);
const clean = s => String(s == null ? '' : s).normalize('NFC').replace(/[\u200b-\u200f\ufeff\u00ad]/g, '').replace(/\s+/g, ' ').trim();
const isBn = s => /[\u0980-\u09ff]/.test(s);

/** The list file -> rows { class_name, book, position, kind, no, name_bn, name_en }. */
export function parseList(text) {
  const rows = []; let cls, book, kind, no = 0, pos = 0;
  for (const raw of text.split(/\r?\n/)) {
    const l = clean(raw); if (!l || l.startsWith('//')) continue;
    if (l[0] === '#') { [cls, book, kind] = l.slice(1).split(';').map(s => s.trim()); no = pos = 0; continue; }
    if (l[0] === '@') { kind = l.slice(1).trim(); no = 0; continue; }
    const [a, b] = l.split(' | ').map(s => s.trim());
    rows.push({ class_name: cls, book, position: ++pos, kind, no: ++no, name_bn: b || isBn(a) ? a : null, name_en: b || (isBn(a) ? null : a) });
  }
  return rows;
}

/** The name as it is saved everywhere. */
export function officialName(row, version) {
  const bn = row.name_bn && (!row.name_en || /^(bangla|bv|বাংলা)/i.test(clean(version)));
  if (!bn) return `${row.kind} ${row.no}: ${row.name_en}`;
  return `${row.kind === 'Chapter' ? 'অধ্যায়' : row.kind} ${toBn(row.no)}: ${row.name_bn}`;
}

const CLASSES = { 1: 'One', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine-Ten', 10: 'Nine-Ten', 11: 'Eleven', 12: 'Twelve',
  i: 'One', ii: 'Two', iii: 'Three', iv: 'Four', v: 'Five', vi: 'Six', vii: 'Seven', viii: 'Eight', ix: 'Nine-Ten', x: 'Nine-Ten', xi: 'Eleven', xii: 'Twelve',
  nine: 'Nine-Ten', ten: 'Nine-Ten', 'nine-ten': 'Nine-Ten', '9-10': 'Nine-Ten', 'ix-x': 'Nine-Ten' };
export function classOf(name) {
  const k = clean(name).toLowerCase().replace(/^class\s+/, '').replace(/\s*(-|–|&|and)\s*/g, '-');
  return CLASSES[k] || (k ? k[0].toUpperCase() + k.slice(1) : '');
}

/** Which book of the list a subject name means. */
export function bookOf(cls, subject) {
  const s = clean(subject).toLowerCase(), c = classOf(cls), primary = ['One', 'Two', 'Three', 'Four', 'Five'].includes(c);
  if (/bangladesh and global|^bgs$|^social science$|বিশ্বপরিচয়/.test(s)) return 'Bangladesh and Global Studies';
  if (/history of bangladesh/.test(s)) return 'History of Bangladesh and World Civilization';
  if (/culture of bangladesh/.test(s)) return 'Culture of Bangladesh';
  if (/an[ao]nd[ao] ?path|আনন্দপাঠ/.test(s)) return 'Bangla Anondo Path';
  if (/sh?oho?path|সহপাঠ/.test(s)) return 'Bangla Shohopath';
  if (/bekaron|byakoron|ব্যাকরণ|bangla.*(grammar|2nd)/.test(s)) return 'Bangla Byakoron';
  if (/handwriting|rhymes/.test(s)) return '';
  if (/^bangla( 1st( paper)?| sahitto| boi)?$|sh?ahitto|^amar bangla|^(আমার )?বাংলা( বই)?$|charup?ath|saptabarna/.test(s)) return 'Bangla';
  if (/english.*(grammar|2nd)/.test(s)) return 'English Grammar and Composition';
  if (/^english( for today| 1st( paper)?)?$/.test(s)) return 'English for Today';
  if (/higher math|উচ্চতর গণিত/.test(s)) return 'Higher Mathematics';
  if (/^(elementary )?math(ematic)?s?$|^(প্রাথমিক |সাধারণ )?গণিত$/.test(s)) return 'Mathematics';
  if (/^(elementary |general )?science$|^বিজ্ঞান$/.test(s)) return 'Science';
  if (/^(ict|information and communication technology)$|তথ্য ও যোগাযোগ/.test(s)) return 'Information and Communication Technology';
  if (/^islam(ic)?( |$)(?!history)|ইসলাম/.test(s)) return 'Islamic Studies';
  if (/^hindu/.test(s)) return 'Hindu Religion'; if (/^buddhis/.test(s)) return 'Buddhist Religion'; if (/^christian/.test(s)) return 'Christian Religion';
  if (/^physical edu/.test(s) && !/\//.test(s)) return 'Physical Education';
  if (/^agricultur/.test(s)) return 'Agriculture Studies';
  if (/^home science/.test(s)) return 'Home Science';
  if (/arts and crafts|^arts? & crafts?/.test(s)) return 'Arts and Crafts';
  if (/^work and life/.test(s)) return 'Work and Life';
  if (/^civics/.test(s)) return 'Civics and Citizenship'; if (/^geography/.test(s)) return 'Geography and Environment';
  if (/^finance/.test(s)) return 'Finance and Banking';
  if (primary && /^sports$/.test(s)) return 'Sports';
  return clean(subject);
}

const PART = [['prose', /গদ্য|prose/i], ['poem', /কবিতা|পদ্য|poe(m|try)/i], ['writing', /নির্মিতি|composition/i]];
const partOf = s => (PART.find(p => p[1].test(s)) || [''])[0];
// letters that are typed for one another
const SWAP = { '\u09c0': '\u09bf', '\u09c2': '\u09c1', '\u09c8': '\u09c7', '\u09cc': '\u09cb', '\u0981': '', '\u09cd': '', '\u09bc': '', '\u09a3': '\u09a8', '\u09b6': '\u09b8', '\u09b7': '\u09b8', '\u0999': '\u0982', '\u098a': '\u0989', '\u0988': '\u0987' };
const loose = s => s.replace(/[\u0981\u0988\u098a\u0999\u09a3\u09b6\u09b7\u09bc\u09c0\u09c2\u09c8\u09cc\u09cd]/g, m => SWAP[m]);
const titleOf = s => loose(readName(s).title);

// [title, weight]: the printed title counts in full; without its brackets, or its first half, a little less
const ALONE = new Map();
const titlesOf = row => {
  let t = ALONE.get(row);
  if (!t) {
    const one = (s, w) => [loose(readName('1 ' + s).title), w];
    t = [row.name_bn, row.name_en].filter(Boolean).flatMap(n => [one(n, 1), one(n.replace(/\s*\([^)]*\)/g, ''), 0.95), one(n.replace(/^[^:]+:\s*/, ''), 0.95)]);
    ALONE.set(row, t = t.filter(x => x[0]).map(x => [...x, figures(x[0])]));
  }
  return t;
};
const figures = s => (s.match(/\d+/g) || []).join(',');
/** A name's title alone, as it is compared; other spellings of a chapter (aliases) are kept in this form. */
export const aliasKey = name => loose(readName(clean(name)).title);

// "অধ্যায় ৩: গতি (Motion)" and "জ্যামিতি (Chapter 12: Geometry)" say the title twice: each half is a title too
function said(typed, r) {
  const whole = typed.replace(/\([^()]*(chapter|unit|lesson|অধ্যায়|পাঠ)\s*[-\d০-৯][^()]*\)/gi, '').trim(), t = r.title ? [loose(r.title)] : [];
  for (const s of [whole, whole.replace(/^[^:]*:\s*/, ''), ...typed.split(/[()\/|]+/)]) { const x = readName(s); t.push(loose(x.title)); if (x.no == null) t.push(loose(readName('1 ' + s).title)); }
  return [...new Set(t)].filter(x => x && x.length > 1);
}

/**
 * Which chapter a typed name means. rows: one book's chapters.
 * { row, how: 'same' | 'title' | 'number' | 'alias' } when certain, otherwise { row: null, guesses: [rows, the likeliest first] }.
 */
export function findChapter(name, rows) {
  const typed = clean(name); if (!typed || !rows.length) return { row: null, guesses: [] };
  let r = readName(typed); const half = r.no == null && typed.match(/\(([^()]*(?:chapter|unit|lesson)\s*-?\d[^()]*)\)/i); if (half) r = { ...r, no: readName(half[1]).no };
  const part = partOf(typed.split(/[:(]/)[0].replace(/[^\d০-৯]*$/, '')) || partOf(r.prefix);
  const parted = rows.some(x => partOf(x.kind)), pool = part && parted ? rows.filter(x => partOf(x.kind) === part) : rows;
  const key = aliasKey(typed), other = key ? pool.filter(x => (x.aliases || []).includes(key)) : []; if (other.length === 1) return { row: other[0], how: 'alias' };
  if (!r.title) {
    const hit = r.no == null ? [] : pool.filter(x => x.no === r.no);
    // a bare number is certain only in a book with one numbering, or when the part is named
    return hit.length === 1 && (!parted || part) ? { row: hit[0], how: 'number' } : { row: null, guesses: hit };
  }
  const mine = said(typed, r).map(t => [t, figures(t)]);
  const score = row => Math.max(0, ...mine.flatMap(([a, fa]) => titlesOf(row).map(([b, w, fb]) => w * alike(a, b) * (fa && fa !== fb ? 0.6 : 1))));
  const scored = pool.map(row => ({ row, s: score(row), at: row.no === r.no })).sort((a, b) => b.s - a.s || b.at - a.at);
  const top = scored[0], numbered = scored.find(x => x.at), next = scored[1] ? scored[1].s : 0;
  if (top.s > 0.999) {
    const ties = scored.filter(x => x.s > 0.999), pick = ties.length === 1 ? ties[0] : ties.find(x => x.at);
    return pick ? { row: pick.row, how: pick.at || r.no == null ? 'same' : 'title', s: 1 } : { row: null, guesses: ties.map(x => x.row) };
  }
  if (numbered && numbered.s >= 0.6 && numbered.s >= top.s - 0.1) return { row: numbered.row, how: 'same', s: numbered.s };
  // another number: another edition of the book, so the title must be nearly the whole proof
  if (top.s >= 0.82 && top.s - next >= 0.15 && r.title.length >= 12) return { row: top.row, how: 'title', s: top.s };
  const guesses = [...(numbered ? [numbered] : []), ...scored.filter(x => x.s >= 0.35 && x !== numbered)].slice(0, 4).map(x => x.row);
  return { row: null, guesses };
}

/** All chapters of the school -> a finder by class and subject. */
export function chapterBook(rows) {
  const by = new Map(); for (const r of rows) { const k = r.class_name + '|' + r.book; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  by.forEach(l => l.sort((a, b) => a.position - b.position));
  const of = (cls, subject) => by.get(classOf(cls) + '|' + bookOf(cls, subject)) || [];
  const memo = new Map();
  return {
    of,
    find(cls, subject, name) { const k = [cls, subject, name].join('|'); if (!memo.has(k)) memo.set(k, findChapter(name, of(cls, subject))); return memo.get(k); },
    /** The saved form of a name: the official one when certain, otherwise as typed. Without a version, the language it was typed in. */
    name(cls, subject, version, name) { const f = name ? this.find(cls, subject, name) : null; return f && f.row ? officialName(f.row, version || (isBn(name) ? 'Bangla Version' : '')) : name; },
    names: (cls, subject, version) => of(cls, subject).map(r => officialName(r, version)),
  };
}

/** Other wordings ("class ; book ; place = wording" lines) put on their chapters. */
export function addAliases(rows, text) {
  const at = new Map(rows.map(r => [`${r.class_name}|${r.book}|${r.position}`, r]));
  for (const l of text.split(/\r?\n/)) {
    const m = l.match(/^([^;/]+);([^;]+);\s*(\d+)\s*=\s*(.+)$/); if (!m) continue;
    const r = at.get([m[1].trim(), m[2].trim(), Number(m[3])].join('|')), k = aliasKey(m[4]);
    if (r && k) r.aliases = [...new Set([...(r.aliases || []), k])];
  }
  return rows;
}

/** Gemini's question for the names the rules could not settle, and its answer as one chapter (or null) for each name. */
export function askPrompt(cls, book, list, names) {
  return `You match chapter names typed by teachers to the chapters of one NCTB textbook in Bangladesh. Class ${cls}, book "${book}".\nChapters of the book:\n`
    + list.map((r, i) => `${i + 1}. ${[r.name_en, r.name_bn].filter(Boolean).join(' / ')}`).join('\n')
    + '\n\nTyped names:\n' + names.map((n, i) => `${String.fromCharCode(97 + (i / 26 | 0))}${String.fromCharCode(97 + i % 26)}. ${clean(n)}`).join('\n')
    + '\n\nFor each typed name give the number of the chapter that teaches the same thing. Spelling, short forms, Bangla or English wording and the chapter number do not matter; the subject matter does. '
    + 'If no chapter of the list is clearly the same, give 0. Older editions have chapters this book does not have.\nAnswer with JSON only, in the order of the typed names: [3,0,7]';
}
export function readPicks(text, list, names) {
  const m = String(text || '').match(/\[[\s\d,]*\]/); let a; try { a = JSON.parse(m[0]); } catch { return names.map(() => null); }
  return a.length === names.length ? a.map(n => list[n - 1] || null) : names.map(() => null);
}
