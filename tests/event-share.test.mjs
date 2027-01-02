import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEvent, facts, findImage, parseText, picturePrompt, writePrompt } from '../lib/event-share.mjs';

const ev = { title: 'Study Tour', kind: 'Programme', date: '2027-01-07', end_date: '2027-01-08', who: 'School', junk: 'x' };
test('facts hold the event, its days and the college', () => {
  const f = facts(ev, 'Inside the cantonment', 'Bring water', '2027-01-02');
  for (const s of ['Study Tour', '7 January 2027 to Friday, 8 January 2027', 'Cantonment Public College', 'Inside the cantonment', 'Bring water', 'For: School']) assert.ok(f.includes(s), s);
});
test('empty facts are left out and odd input is safe', () => {
  assert.equal(cleanEvent(null).title, '');
  assert.equal(cleanEvent({ title: 'A', date: 'tomorrow' }).date, '');
  assert.ok(!facts({ title: 'A' }, '', '').includes('Date:'));
});
test('the language and the picture wishes reach the instructions', () => {
  assert.ok(writePrompt(ev, { lang: 'bn' }).includes('Bangla only'));
  assert.ok(writePrompt(ev, { lang: '??' }).includes('English only'));
  assert.ok(picturePrompt(ev, { style: 'a blue bus' }).includes('a blue bus'));
});
test('the written post is read, with or without a code fence', () => {
  assert.equal(parseText('{"text":" Hello "}'), 'Hello');
  assert.equal(parseText('```json\n{"text":"Hi"}\n```'), 'Hi');
  assert.equal(parseText('nothing'), null);
});
test('the last picture of an answer is found, and only pictures', () => {
  const d = { steps: [{ content: [{ type: 'text', text: 'a' }, { type: 'image', mime_type: 'image/png', data: 'AA' }] }, { type: 'model_output', content: [{ type: 'image', mime_type: 'image/jpeg', data: 'BB' }] }] };
  assert.deepEqual(findImage(d), { type: 'image/jpeg', data: 'BB' });
  assert.equal(findImage({ steps: [{ type: 'image', mime_type: 'text/html', data: 'x' }] }), null);
  assert.equal(findImage({}), null);
});
