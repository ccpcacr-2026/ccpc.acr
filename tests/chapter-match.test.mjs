// Run: node --test tests/chapter-match.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readName, compareNames, joinChapters, makeSame, readAnswer } from '../lib/chapter-match.mjs';

test('one chapter written in different ways', () => {
  for (const [a, b] of [['Chapter 1', 'chapter one'], ['Ch-1', 'Chapter 01'], ['অধ্যায় ১', 'প্রথম অধ্যায়'], ['১ম অধ্যায়: ভাষা', 'অধ্যায়-১ : ভাষা'], ['Unit Eight: News! News! News!', 'Unit 8: News! News! News!'],
    ["Unit Eleven: Women's Role in Uprisings", 'Unit 11: Women’s Role in Uprisings'], ['Chapter IV: Matter', 'Chapter 4. Matter']]) assert.equal(compareNames(a, b), 'same', `${a} / ${b}`);
});
test('different chapters stay different', () => {
  assert.notEqual(compareNames('Chapter Eight: Disasters in Bangladesh', 'Chapter Eight: Diverse Ethnic Groups in Bangladesh'), 'same');
  assert.equal(compareNames('Chapter 1: Force', 'Chapter 2: Sound'), '');
  assert.equal(compareNames('প্রথম পরিচ্ছেদ: ভাষা', 'নির্মিতি প্রথম পরিচ্ছেদ: অনুধাবন শক্তি'), '');
  assert.equal(readName('Two Friends').no, null);
});
test('joining keeps every lesson number once', () => {
  const same = makeSame([{ key_a: readName('Chapter 1: A').key, key_b: readName('Chapter 1: Ab').key }]);
  const out = joinChapters([{ id: 1, chapter: 'Chapter 1: A', lessons: [{ n: 1 }] }, { id: 2, chapter: 'Chapter One: Ab', lessons: [{ n: 1 }, { n: 2 }] }, { id: 3, chapter: 'Chapter 2', lessons: [] }], same);
  assert.deepEqual(out.map(c => [c.id, c.lessons.map(l => l.n)]), [[1, [1]], [2, [2]], [3, []]]);
});
test('an answer that is not the asked list is not used', () => {
  assert.equal(readAnswer('sorry', 2), null);
  assert.deepEqual(readAnswer('```json\n[{"i":2,"same":true}]```', 2), [null, true]);
});
