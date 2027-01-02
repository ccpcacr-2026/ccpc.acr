import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseList, addAliases, chapterBook, officialName, findChapter, bookOf, classOf, askPrompt, readPicks } from '../lib/book-chapters.mjs';
const read = f => fs.readFileSync(new URL('../data/' + f, import.meta.url), 'utf8');
const rows = addAliases(parseList(read('book-chapters-2027.txt')), read('book-chapter-aliases.txt')), book = chapterBook(rows);
const B = 'Bangla Version', E = 'English Version';
const same = (cls, sub, v, typed, want) => assert.equal(book.name(cls, sub, v, typed), want);

test('every spelling of one chapter is saved with one name, in the language of the version', () => {
  for (const t of ['Chapter 1: Patterns', 'chapter one: patterns', 'Ch-1 Pattern', 'Patterns', 'Chapter 1', 'অধ্যায় ১: প্যাটার্ন']) same('Eight', 'Mathematics', E, t, 'Chapter 1: Patterns');
  for (const t of ['প্রথম অধ্যায়: প্যাটার্ন', '১ম অধ্যায় প্যাটার্ন', 'অধ্যায়-১', 'Chapter 1: Patterns']) same('Class Eight', 'Mathematics', B, t, 'অধ্যায় ১: প্যাটার্ন');
});
test('a book in one language has one name for both versions', () => {
  for (const v of [B, E]) {
    same('Five', 'English for Today', v, 'ইউনিট ১: এট দ্য লাইব্রেরি', 'Unit 1: At the Library');
    same('Six', 'Bangla', v, 'গদ্য ২য় অধ্যায়: মিনু', 'গদ্য পাঠ ২: মিনু');
    same('Eight', 'Sahitto Konika', v, 'Prose - Chapter 3', 'গদ্য পাঠ ৩: ভাব ও কাজ');
  }
});
test('the title decides, not the number: another edition numbers its chapters otherwise', () => {
  same('Three', 'Elementary Mathematics', E, 'Chapter 4: Multiplication', 'Chapter 5: Multiplication');
  same('Nine-Ten', 'Bangladesh and Global Studies', E, 'Chapter 3: Solar System and the Earth', 'Chapter 4: The Solar System and the Earth');
});
test('an uncertain name stays as it was typed and is offered as a guess', () => {
  for (const [c, s, t] of [['Six', 'English for Today', 'Lesson 26: Our Country'], ['Six', 'English for Today', 'Lesson 31: An Unseen Beauty of Bangladesh-2'], ['Six', 'Bangla', 'Chapter 2'], ['Eight', 'Bangladesh and Global Studies', 'Chapter Eight: Disasters in Bangladesh']]) {
    same(c, s, E, t, t); assert.equal(book.find(c, s, t).row, null);
  }
  same('KG', 'Mathematics', E, 'Chapter 1: Numbers', 'Chapter 1: Numbers');
  assert.equal(findChapter('অধ্যায় ৩: জ্যামিতি', book.of('Nine-Ten', 'Mathematics')).row, null);
});
test('figures in a title must agree', () => {
  same('One', 'Mathematics', E, 'Chapter 14: Numbers (41 to 100)', 'Chapter 10: Numbers (41 to 100)');
  same('Six', 'English for Today', E, 'Lesson 22: Wonders of the World-2', 'Lesson 22: Wonders of the World-2');
});
test('every official name reads back as itself, in both versions', () => {
  for (const r of rows) for (const v of [B, E]) { const n = officialName(r, v); assert.equal(book.name(r.class_name, r.book, v, n), n, r.class_name + ' ' + r.book); }
});
test('the list: whole books, both titles of a chapter in their own language', () => {
  assert.equal(new Set(rows.map(r => r.class_name + r.book)).size, 141);
  for (const r of rows) { if (r.name_bn) assert.match(r.name_bn, /[\u0980-\u09ff]/); if (r.name_en) assert.doesNotMatch(r.name_en, /[\u0980-\u09ff]/); if (r.kind === 'Chapter') assert.ok(r.name_bn && r.name_en, r.class_name + r.book + r.no); }
});
test('subject and class names', () => {
  assert.deepEqual([bookOf('Six', 'ICT'), bookOf('Six', 'Islam and Moral Education'), bookOf('Two', 'আমার বাংলা বই'), bookOf('Nine', 'Bangla 2nd Paper'), bookOf('Ten', 'H. Math')].slice(0, 4), ['Information and Communication Technology', 'Islamic Studies', 'Bangla', 'Bangla Byakoron']);
  assert.deepEqual(['Nine', 'Class 10', 'IX', 'class six', 'KG'].map(classOf), ['Nine-Ten', 'Nine-Ten', 'Nine-Ten', 'Six', 'Kg']);
});
test("Gemini's answer is used only when it fits the question", () => {
  const list = book.of('Eight', 'Mathematics'); assert.match(askPrompt('Eight', 'Mathematics', list, ['x']), /11\. Information and Data/);
  assert.deepEqual(readPicks('```json\n[2,0,99]\n```', list, ['a', 'b', 'c']).map(r => r && r.no), [2, null, null]);
  assert.deepEqual(readPicks('[1]', list, ['a', 'b']), [null, null]); assert.deepEqual(readPicks('sorry', list, ['a']), [null]);
});
test('a submitted syllabus keeps its order when a chapter or book is renamed', async () => {
  const { mergeItems } = await import('../lib/distribute-syllabus.mjs');
  const now = [{ id: 900, chapter: 'Unit 1: Sense of Self', lessons: [{ n: 1, topic: 'a' }, { n: 2, topic: 'b' }] }];
  const out = mergeItems([{ c: 5, n: 2, t: 8, chapter: 'Unit One: Sense of Self' }, { c: 5, n: 1, t: 7, chapter: 'Unit One: Sense of Self' }], now);
  assert.deepEqual(out.map(i => [i.c, i.n, i.t]), [[900, 2, 8], [900, 1, 7]]);
});
