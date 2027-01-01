import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, converse, failure, fit, redeem, scrub, ticket } from '../lib/gemini-agent.mjs';

const calls = [];
const portal = {
  me: 'T1',
  exec: async (fn, args) => {
    calls.push([fn, args]);
    if (fn === 'getAllStaffData') return [{ teacher_id: 'T2', full_name: 'Second Teacher', designation: 'Lecturer', phone: '0123', yearly_acr: [] }];
    if (fn === 'getUserCommittees') return [];
    return [{ ok: true }];
  },
  events: async () => ({ items: [] }),
};
const gemini = turns => { const sent = []; return { sent, fetcher: async (url, o) => { sent.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ candidates: [{ content: { role: 'model', parts: turns.shift() } }] }) }; } }; };
const ask = (g, text = 'hi') => converse({ apiKey: 'k', system: 's', history: [{ role: 'user', text }], c: portal, secret: 'x', fetcher: g.fetcher });

test('private fields never reach Gemini', () => {
  assert.deepEqual(scrub({ name: 'A', phone: '1', father_phone: '2', password: 'p', date_of_birth: 'd', nfc_uid: 'u', nid: 'n', yearly_acr: [1], email: 'e', designation: 'Lecturer' }), { name: 'A', designation: 'Lecturer' });
  assert.ok(JSON.stringify(fit(Array.from({ length: 5000 }, (_, i) => ({ name: 'x'.repeat(50), i })))).length <= 24000);
});

test('looking runs at once; a change only becomes a card', async () => {
  calls.length = 0;
  const g = gemini([
    [{ functionCall: { name: 'find_staff', args: {} } }],
    [{ functionCall: { name: 'send_message', args: { recipient_id: 'T2', message: 'Meeting at 3' } } }],
    [{ text: 'Ready to confirm.' }],
  ]);
  const out = await ask(g);
  assert.ok(!calls.some(([fn]) => fn === 'sendDirectMessage'), 'nothing is sent before Confirm');
  assert.deepEqual(out.proposals[0].rows, [['To', 'Second Teacher'], ['message', 'Meeting at 3']]);
  assert.ok(!JSON.stringify(g.sent[1]).includes('0123'), 'no phone number is sent to Gemini');
  const got = redeem('x', 'T1', out.proposals[0].token);
  assert.equal(got.tool, 'send_message');
  assert.equal(redeem('x', 'T1', out.proposals[0].token), null, 'one use only');
});

test('a confirm ticket cannot be forged, borrowed, kept or made for a look-up', () => {
  const t = ticket('x', 'T1', 'send_message', {}, 1000);
  assert.equal(redeem('x', 'T2', t, 2000), null);
  assert.equal(redeem('y', 'T1', t, 2000), null);
  assert.equal(redeem('x', 'T1', t, 1000 + 11 * 60e3), null);
  assert.equal(redeem('x', 'T1', ticket('x', 'T1', 'find_staff', {})), null);
});

test('no tool deletes, or touches passwords, roles, settings or money', () => {
  assert.ok(!TOOLS.some(t => /delete|remove|password|role|setting|pay/i.test(t.name)));
  assert.equal(failure({ result: 'error', message: 'No.' }), 'No.');
  assert.equal(failure([{ id: 1 }]), '');
});
