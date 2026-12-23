// Run: node --test tests/feed-poll.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { _tags } from '../lib/feed-core.mjs';
const { cleanPoll, pollView, pollClosed } = _tags;

test('a poll needs two different choices and at most eight', () => {
  assert.throws(() => cleanPoll({ options: ['Yes'] }), /at least two/);
  assert.throws(() => cleanPoll({ options: ['Yes', ' yes ', ''] }), /at least two/);
  assert.throws(() => cleanPoll({ options: Array.from({ length: 9 }, (_, i) => 'c' + i) }), /up to 8/);
  const p = cleanPoll({ options: [' Sunday ', 'Monday', 'sunday'], multiple: 1, days: 3 });
  assert.deepEqual(p.options, [{ id: 'o1', text: 'Sunday' }, { id: 'o2', text: 'Monday' }]);
  assert.equal(p.multiple, true);
  assert.ok(new Date(p.closes_at) > new Date());
});

test('closing time: only 1, 3 or 7 days are accepted, anything else never closes', () => {
  assert.equal(cleanPoll({ options: ['a', 'b'], days: 0 }).closes_at, null);
  assert.equal(cleanPoll({ options: ['a', 'b'], days: 30 }).closes_at, null);
  assert.equal(pollClosed({ closes_at: new Date(Date.now() - 1000).toISOString() }), true);
  assert.equal(pollClosed({ closes_at: null }), false);
});

test('poll view: counts, own choices, who may close or see names', () => {
  const post = { author_id: 'T1', poll: { options: [{ id: 'o1', text: 'A' }, { id: 'o2', text: 'B' }], multiple: false, closes_at: null } };
  const votes = [{ user_id: 'T1', option_id: 'o1' }, { user_id: 'student:9', option_id: 'o1' }, { user_id: 'T2', option_id: 'o2' }];
  const author = pollView({ id: 'T1', isAdmin: false }, post, votes);
  assert.deepEqual(author.options.map(o => o.votes), [2, 1]);
  assert.equal(author.voters, 3);
  assert.deepEqual(author.mine, ['o1']);
  assert.equal(author.can_close, true);
  assert.equal(author.can_see_voters, true);
  const other = pollView({ id: 'student:9', isAdmin: false }, post, votes);
  assert.equal(other.can_close, false);
  assert.equal(other.can_see_voters, false);
  assert.equal(pollView({ id: 'X', isAdmin: true }, post, []).can_close, true);
  const closed = pollView({ id: 'T1', isAdmin: false }, { ...post, poll: { ...post.poll, closes_at: new Date(Date.now() - 5).toISOString() } }, votes);
  assert.equal(closed.closed, true);
  assert.equal(closed.can_close, false);
  assert.equal(pollView({ id: 'T1' }, { author_id: 'T1' }, []), null);
});
