import test from 'node:test';
import assert from 'node:assert/strict';
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost';
const { hashPassword, checkPassword, issueSession, statusText } = await import('../lib/hr-account.mjs');

test('passwords are kept as salted hashes and checked', () => {
  const a = hashPassword('secret1'), b = hashPassword('secret1');
  assert.notEqual(a, b);
  assert.ok(!a.includes('secret1'));
  assert.equal(checkPassword('secret1', a), true);
  assert.equal(checkPassword('Secret1', a), false);
  assert.equal(checkPassword('secret1', 'garbage'), false);
});

test('a sign-in token has the number, expiry, password version and a signature', () => {
  const t = issueSession({ phone: '01711111111', pw_changed_at: '2026-01-01T00:00:00.000Z' }, true).split('.');
  assert.equal(t.length, 4);
  assert.equal(t[0], '01711111111');
  assert.ok(Number(t[1]) - Date.now() > 29 * 864e5);
  assert.equal(t[2], String(Date.parse('2026-01-01T00:00:00.000Z')));
  const short = issueSession({ phone: '01711111111', pw_changed_at: '2026-01-01T00:00:00.000Z' }, false).split('.');
  assert.ok(Number(short[1]) - Date.now() < 13 * 3600e3);
});

test('status words the applicant sees', () => {
  assert.equal(statusText('submitted'), 'Received');
  assert.equal(statusText('rejected'), 'Not selected');
});

import vm from 'node:vm';
const { mergeProfile, PROFILE_FIELDS } = await import('../lib/hr-account.mjs');
const { FORM_JS } = await import('../lib/hr-apply-ui.mjs');

test('the profile keeps what was filled in, by field, and leaves out the declaration', () => {
  const p = mergeProfile({}, PROFILE_FIELDS, { applicant_name: 'Rahim', gender: 'Male', hobby: '', education: [{ board: 'Dhaka', result: 'A', year: '2010' }, {}, {}, {}, {}] });
  assert.equal(p.applicant_name.value, 'Rahim');
  assert.equal(p.gender.type, 'radio');
  assert.equal(p.hobby, undefined);
  assert.equal(p.education.value[0].board, 'Dhaka');
  assert.equal(mergeProfile(p, PROFILE_FIELDS, {}, ['gender']).gender, undefined);
  assert.equal(mergeProfile(p, PROFILE_FIELDS, {}).applicant_name.value, 'Rahim');
});

test('a circular form is filled from the profile by id, or by the same wording', () => {
  const ctx = { esc: s => s, $: () => null, document: { addEventListener() {} } }; vm.createContext(ctx); vm.runInContext(FORM_JS + ';this.Form=Form;', ctx);
  const profile = { applicant_name: { label: "Applicant's name", type: 'text', value: 'Rahim' }, gender: { label: 'Gender', type: 'radio', value: 'Male' }, hobby: { label: 'Hobby', type: 'text', value: 'Reading' } };
  const fields = [
    { id: 'applicant_name', type: 'text', label: "Applicant's name" },
    { id: 'sex', type: 'radio', label: 'Gender', options: ['Male', 'Female'] },
    { id: 'pastime', type: 'text', label: 'Hobby!' },
    { id: 'g2', type: 'radio', label: 'Gender', options: ['M', 'F'] },
    { id: 'declaration', type: 'checkbox', label: 'I declare' },
  ];
  const d = ctx.Form.fromProfile(fields, profile);
  assert.equal(d.applicant_name, 'Rahim');
  assert.equal(d.sex, 'Male');
  assert.equal(d.pastime, 'Reading');
  assert.equal(d.g2, undefined);
  assert.equal(d.declaration, undefined);
});
