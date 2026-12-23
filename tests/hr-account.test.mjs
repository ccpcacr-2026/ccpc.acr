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
