// Are two chapter names the same chapter? "Chapter 1", "Chapter One", "Ch-1" and "অধ্যায় ১", "প্রথম অধ্যায়" are read alike.
// Pure rules, no database. Only names that read exactly alike are joined without asking. Anything less certain becomes a
// pair for Gemini to look at and a teacher to confirm, because two books can use one number for different chapters.

const fix = s => String(s == null ? '' : s).normalize('NFC').replace(/[\u200b-\u200f\ufeff\u00ad]/g, '').toLowerCase();
const digits = s => s.replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));
const NUM = new Map();
const add = (n, words) => words.split(' ').forEach(w => NUM.set(fix(w), n));
['one first প্রথম ১ম এক', 'two second দ্বিতীয় ২য় দুই', 'three third তৃতীয় ৩য় তিন', 'four fourth চতুর্থ ৪র্থ চার', 'five fifth পঞ্চম ৫ম পাঁচ', 'six sixth ষষ্ঠ ৬ষ্ঠ ছয়',
  'seven seventh সপ্তম ৭ম সাত', 'eight eighth অষ্টম ৮ম আট', 'nine ninth নবম ৯ম নয়', 'ten tenth দশম ১০ম দশ', 'eleven eleventh একাদশ ১১দশ এগারো', 'twelve twelfth দ্বাদশ বারো',
  'thirteen thirteenth ত্রয়োদশ তেরো', 'fourteen fourteenth চতুর্দশ চৌদ্দ', 'fifteen fifteenth পঞ্চদশ পনেরো', 'sixteen sixteenth ষোড়শ ষষ্ঠদশ ষোল ষোলো', 'seventeen seventeenth সপ্তদশ সতেরো',
  'eighteen eighteenth অষ্টাদশ আঠারো', 'nineteen nineteenth ঊনবিংশ উনবিংশ ঊনিশ উনিশ', 'twenty twentieth বিংশ বিশ'].forEach((w, i) => add(i + 1, w));
['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'].forEach((w, i) => NUM.set(w, i + 1));
const KIND = new Map([['chapter', 'c'], ['chap', 'c'], ['ch', 'c'], ['অধ্যায়', 'c'], ['unit', 'u'], ['ইউনিট', 'u'], ['ইউনিয়ন', 'u'], ['ইউনিক', 'u'], ['একক', 'u'], ['section', 's'], ['পরিচ্ছেদ', 's'], ['lesson', 'l'], ['পাঠ', 'l'], ['part', 'p'], ['খণ্ড', 'p'], ['অংশ', 'p']].map(([a, b]) => [fix(a), b]));
const SMALL = new Set(['the', 'a', 'an', 'and', 'ও', 'এবং'].map(fix));

const numberOf = t => (t == null ? null : NUM.has(t) ? NUM.get(t) : /^\d+(st|nd|rd|th)?$/.test(t) ? parseInt(t, 10) : null);

/** { no, kind, prefix, title, key }. Two names with one key are the same chapter. */
export function readName(name) {
  // the ordinals written with a figure (১ম) are looked up before the figures are turned into 0-9
  const raw = fix(name).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  let t = raw.flatMap(w => (NUM.has(w) && !/^\d/.test(w) ? [w] : (/^\d+(st|nd|rd|th)$/.test(digits(w)) ? [digits(w)] : digits(w).replace(/(\p{L}|\p{M})(\d)/gu, '$1 $2').replace(/(\d)(\p{L})/gu, '$1 $2').split(' '))));
  let no = null, kind = '', prefix = [], title = t;
  const at = t.slice(0, 5).findIndex((w, i) => KIND.has(w) && (numberOf(t[i + 1]) != null || numberOf(t[i - 1]) != null));
  if (at >= 0) {
    kind = KIND.get(t[at]);
    const before = numberOf(t[at - 1]);
    if (before != null) { no = before; prefix = t.slice(0, at - 1); title = t.slice(at + 1); }
    else { no = numberOf(t[at + 1]); prefix = t.slice(0, at); title = t.slice(at + 2); }
  } else if (t.length > 1 && /^\d+$/.test(t[0])) { no = Number(t[0]); title = t.slice(1); }
  const words = title.filter(w => !SMALL.has(w)), text = (words.length ? words : title).join('');
  const pre = prefix.join(' ');
  return { no, kind, prefix: pre, title: text, key: text ? `${pre}|${no ?? ''}|${text}` : `${pre}|${kind}${no ?? ''}|` };
}

const pairsOf = s => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
/** 0 to 1: how much two titles share. */
export function alike(a, b) {
  if (!a || !b) return 0; if (a === b) return 1;
  const A = pairsOf(a), B = pairsOf(b); let both = 0, all = 0;
  A.forEach((n, k) => { both += Math.min(n, B.get(k) || 0); all += n; }); B.forEach(n => { all += n; });
  return all ? (2 * both) / all : 0;
}
const bangla = s => /[\u0980-\u09ff]/.test(s);

/** 'same' (reads alike) | 'likely' (worth showing even without Gemini) | 'ask' (only if Gemini says so) | '' (different) */
export function compareNames(x, y) {
  const a = readName(x), b = readName(y);
  if (a.key === b.key) return 'same';
  const s = alike(a.title, b.title);
  if (a.prefix !== b.prefix) return s >= 0.9 ? 'ask' : '';
  if (a.no != null && a.no === b.no) {
    if (!a.title || !b.title) return 'likely';
    return s >= 0.55 ? 'likely' : 'ask';
  }
  if (a.no != null && b.no != null) return s >= 0.85 && bangla(a.title) === bangla(b.title) ? 'ask' : '';
  return s >= 0.6 ? 'likely' : '';
}

/** Every pair of names that may be one chapter: [{ a, b, key_a, key_b, level }], the surest first. */
export function candidates(names, max = 60) {
  const by = new Map(); for (const n of names) { const k = readName(n).key; if (!by.has(k)) by.set(k, n); }
  const list = [...by], out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const level = compareNames(list[i][1], list[j][1]);
    if (level !== 'likely' && level !== 'ask') continue;
    const [p, q] = list[i][0] < list[j][0] ? [list[i], list[j]] : [list[j], list[i]];
    out.push({ a: p[1], b: q[1], key_a: p[0], key_b: q[0], level });
  }
  return out.sort((x, y) => (x.level === 'likely' ? 0 : 1) - (y.level === 'likely' ? 0 : 1)).slice(0, max);
}

/** Confirmed pairs -> name => the key its chapter goes by. */
export function makeSame(pairs = []) {
  const up = new Map(), top = k => { while (up.has(k)) k = up.get(k); return k; };
  for (const p of pairs) { const a = top(p.key_a), b = top(p.key_b); if (a !== b) up.set(b, a); }
  return name => top(readName(name).key);
}

/** Chapters with their own ids: a repeated chapter keeps only the lesson numbers the first one does not have. */
export function joinChapters(chapters, same) {
  const seen = new Map(), out = [];
  for (const c of chapters) {
    const k = same(c.chapter), had = seen.get(k) || new Set();
    const lessons = seen.has(k) ? c.lessons.filter(l => !had.has(l.n)) : c.lessons;
    lessons.forEach(l => had.add(l.n));
    const again = seen.has(k); seen.set(k, had);
    if (!again || lessons.length) out.push(lessons === c.lessons ? c : { ...c, lessons });
  }
  return out;
}

export function samePrompt(book, cls, pairs) {
  return `You compare chapter names typed by different teachers for one NCTB textbook in Bangladesh. Book: "${book}", class ${cls}.\n`
    + 'For each numbered pair say whether both names mean the SAME chapter of the book. Spelling, "1" or "One", "Unit" or "Chapter", a shortened title, or Bangla and English wording do not make them different. '
    + 'The same number with a clearly different subject matter is NOT the same chapter (teachers may use different editions). If you are not sure, answer false.\n'
    + pairs.map((p, i) => `${i + 1}. "${p.a}"  |  "${p.b}"`).join('\n')
    + '\nAnswer with JSON only, one entry per pair: [{"i":1,"same":true},{"i":2,"same":false}]';
}
/** Gemini's text -> [true | false | null] per pair, or null when it cannot be used. */
export function readAnswer(text, count) {
  let list; try { list = JSON.parse(String(text).replace(/```json\s*|```\s*/g, '').trim()); } catch { return null; }
  if (!Array.isArray(list)) return null;
  const out = new Array(count).fill(null);
  for (const x of list) { const i = Number(x && x.i) - 1; if (i >= 0 && i < count && typeof x.same === 'boolean') out[i] = x.same; }
  return out.some(v => v !== null) ? out : null;
}
