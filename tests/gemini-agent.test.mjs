import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, converse, describe, failure, fit, redeem, runTool, scrub, ticket } from '../lib/gemini-agent.mjs';
import { actionList, inputOf, vault } from '../lib/agent-actions.mjs';
import { AREAS, collect } from '../scripts/agent-actions.mjs';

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

test('no everyday tool deletes, or touches passwords, roles, settings or money', () => {
  assert.ok(!TOOLS.some(t => /delete|remove|password|role|setting|pay/i.test(t.name)));
  assert.equal(failure({ result: 'error', message: 'No.' }), 'No.');
  assert.equal(failure([{ id: 1 }]), '');
});

// ── the Super Admin's assistant: every action of the portal ─────────────────
const RAW = collect(), LIST = actionList(RAW);
const sentToPortal = [];
const boss = { ...portal, actions: LIST, areas: AREAS, api: async (x, input) => { sentToPortal.push([x.area, x.name, input]); return x.reads ? { students: [{ student_id: 'S1', student_name: 'Test Student', father_phone: '01700', note: 'n'.repeat(900) }] } : { result: 'success', id: 9 }; } };
const askBoss = g => converse({ apiKey: 'k', system: 's', history: [{ role: 'user', text: 'x' }], c: boss, secret: 'x', fetcher: g.fetcher });
const call = (name, args) => [{ functionCall: { name, args } }];

test('the list covers every area and finds actions by plain words', () => {
  for (const area of Object.keys(AREAS)) assert.ok(LIST.all.some(a => a.area === area), area + ' has no actions');
  assert.ok(LIST.all.length > 900);
  for (const [words, name] of [['create exam', 'save_exam'], ['delete club', 'deleteClub'], ['create student', 'create_student']]) assert.ok(LIST.search(words, AREAS).some(a => a.action === name), words);
});

test('nothing that changes data counts as a look', () => {
  const verbs = /^(add|apply|approve|archive|assign|bulk|clear|close|create|delete|edit|generate|import|lock|mark|process|promote|publish|record|release|remove|rename|reset|revert|review|run|save|send|set|submit|sync|toggle|undo|unlock|update|upload)(?=[A-Z_]|$)/;
  assert.deepEqual(LIST.all.filter(a => a.reads && verbs.test(a.name)).map(a => a.name), []);
  assert.equal(LIST.get('house-events', 'status').reads, false);
  assert.equal(LIST.get('student-admin', 'delete_exam').serious, true);
});

test('passwords, keys, private chats and database restores stay out of reach', () => {
  for (const [area, name] of [['exec', 'updateAppUserPassword'], ['exec', 'saveAiProviderKey'], ['exec', 'getPaymentGateway'], ['exec', 'getConversation'], ['db-backup', 'restoreBackup'], ['student-admin', 'set_gp_credentials']]) assert.throws(() => LIST.get(area, name), /by hand/);
  const settings = LIST.get('exec', 'updateSystemSettings');
  assert.throws(() => inputOf(settings, '[{"gemini_agent_users":["9"]}]', 'T1'), /by hand/);
  assert.throws(() => inputOf(LIST.get('student-admin', 'create_student'), '{"a":[{"password":"x"}]}', 'T1'), /by hand/);
});

test('an action always runs as the person, never as somebody else', () => {
  assert.equal(inputOf(LIST.get('exec', 'createClub'), '["SOMEONE",{"name":"A"}]', 'T1')[0], 'T1');
});

test('a hidden value moves without Gemini seeing it, and the card shows the real one', async () => {
  const g = gemini([
    call('look', { area: 'student-admin', action: 'get_student_basic', input_json: '{}' }),
    call('change', { area: 'student-admin', action: 'delete_exam', input_json: '{"id":5,"phone":"[hidden 0]","note":"' + 'n'.repeat(600) + '… [cut 1]"}', summary: 'Deletes an exam' }),
    [{ text: 'His number is [hidden 0].' }],
  ]);
  const out = await askBoss(g);
  assert.ok(!JSON.stringify(g.sent).includes('01700'));
  assert.equal(out.text, 'His number is 01700.');
  assert.equal(out.said, 'His number is [hidden 0].');
  const [p] = out.proposals;
  assert.equal(p.danger, true);
  assert.ok(p.rows.some(r => r[0] === 'phone' && r[1] === '01700'));
  sentToPortal.length = 0;
  const got = redeem('x', 'T1', p.token);
  await runTool(got.tool, got.args, boss);
  assert.deepEqual(sentToPortal, [['student-admin', 'delete_exam', { id: 5, phone: '01700', note: 'n'.repeat(900) }]]);
});

test('a shortened or unknown value is never saved back', () => {
  const v = vault();
  assert.throws(() => v.restore({ a: ['x', '(40 more not shown: search more narrowly)'] }), /lose data/);
  assert.throws(() => v.restore('[hidden 7]'), /Look it up again/);
});

test('look refuses a change, and other people do not get these tools', async () => {
  assert.throws(() => runTool('look', { area: 'student-admin', action: 'delete_exam', input_json: '{}' }, boss), /changes something/);
  assert.throws(() => runTool('change', {}, portal), /no such tool/);
  await assert.rejects(describe('change', {}, portal), /no such tool/);
  const g = gemini([[{ text: 'ok' }]]);
  await ask(g);
  assert.ok(!JSON.stringify(g.sent[0].tools).includes('find_actions'));
});
