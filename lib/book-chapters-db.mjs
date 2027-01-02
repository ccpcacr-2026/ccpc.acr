// The official chapters (teacher_staff.book_chapters), read from the database and kept for ten minutes.
import { chapterBook, officialName, classOf, bookOf, askPrompt, readPicks } from './book-chapters.mjs';
import { askGemini } from './distribute-db.mjs';

let kept = null, until = 0;
export async function chapterNames() {
  if (kept && Date.now() < until) return kept;
  try {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/book_chapters?select=class_name,book,position,kind,no,name_bn,name_en,aliases&order=id.asc&limit=1000&offset=${from}`, {
        cache: 'no-store', signal: AbortSignal.timeout(8000),
        headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, 'Accept-Profile': 'teacher_staff' },
      });
      if (!res.ok) throw new Error(`book_chapters ${res.status}`);
      const part = await res.json(); rows.push(...part); if (part.length < 1000) break;
    }
    kept = chapterBook(rows); until = Date.now() + 600000;
  } catch (err) {
    console.error('chapter list:', err.message);          // a name is then saved as typed; saving never waits for the list
    if (!kept) return chapterBook([]);
    until = Date.now() + 30000;
  }
  return kept;
}

/** A lesson plan's chapter and every chapter in lesson_refs, in their official form. */
export function settlePlan(book, p) {
  const name = c => book.name(p.class_name, p.subject, p.version, c);
  p.chapter = name(p.chapter);
  if (Array.isArray(p.lesson_refs)) p.lesson_refs = p.lesson_refs.map(r => (r && r.chapter ? { ...r, chapter: name(r.chapter) } : r));
  return p;
}

/**
 * Before an import: what each name will be saved as. items: [{ class_name, subject, version, chapter }]
 * -> { items: [{ to, how: 'same' | 'changed' | 'ai' | 'unknown' | 'nolist' }], lists: { 'class|subject|version': [official names] } }
 */
export async function matchNames(items, ask = askGemini) {
  const book = await chapterNames(), lists = {}, open = new Map();
  const out = items.map((x, i) => {
    const list = book.of(x.class_name, x.subject);
    if (!list.length) return { to: x.chapter, how: 'nolist' };
    const to = book.name(x.class_name, x.subject, x.version, x.chapter);
    if (book.find(x.class_name, x.subject, x.chapter).row) return { to, how: to === x.chapter ? 'same' : 'changed' };
    lists[[x.class_name, x.subject, x.version || ''].join('|')] = book.names(x.class_name, x.subject, x.version);
    const k = classOf(x.class_name) + '|' + bookOf(x.class_name, x.subject); if (!open.has(k)) open.set(k, { list, at: [] }); open.get(k).at.push(i);
    return { to: x.chapter, how: 'unknown' };
  });
  await Promise.all([...open].slice(0, 4).map(async ([k, { list, at }]) => {
    const some = at.slice(0, 60), names = some.map(i => items[i].chapter), [cls, name] = k.split('|');
    try {
      readPicks(await ask(askPrompt(cls, name, list, names)), list, names).forEach((row, j) => { if (row) out[some[j]] = { to: officialName(row, items[some[j]].version), how: 'ai' }; });
    } catch (err) { console.error('chapter match:', err.message); }   // without Gemini the teacher picks from the list
  }));
  return { items: out, lists };
}
