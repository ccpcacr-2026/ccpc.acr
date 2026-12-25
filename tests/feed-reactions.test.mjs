import test from 'node:test';
import assert from 'node:assert/strict';
import { reactionKind } from '../lib/feed-core.mjs';

test('the six named reactions are accepted as they are', () => {
  for (const k of ['like', 'love', 'haha', 'wow', 'sad', 'clap']) assert.equal(reactionKind(k), k);
});

test('any single emoji typed from the keyboard is accepted', () => {
  for (const e of ['🔥', '😍', '🙏🏽', '👨‍👩‍👧‍👦', '🇧🇩', '1️⃣', '❤️', '🎉']) assert.equal(reactionKind(e), e, e);
});

test('text, digits, several emoji and empty values are refused', () => {
  for (const v of ['', 'GG', 'nice', '12', 'a🔥', '🔥🔥', '🔥 🔥', '🔥x', null, undefined, '<b>', 'x'.repeat(40)]) assert.equal(reactionKind(v), null, String(v));
});
