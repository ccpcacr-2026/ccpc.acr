import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone, maskPhone } from '../lib/sms.mjs';

test('mobile numbers in any common form become one', () => {
  assert.equal(normalizePhone('01712345678'), '01712345678');
  assert.equal(normalizePhone('+880 1712-345678'), '01712345678');
  assert.equal(normalizePhone('8801712345678', 'intl'), '8801712345678');
  assert.equal(normalizePhone('01712345678', 'intl'), '8801712345678');
});
test('things that are not mobile numbers are refused', () => {
  assert.equal(normalizePhone(''), null);
  assert.equal(normalizePhone('0171234567'), null);
  assert.equal(normalizePhone('02-9876543'), null);
  assert.equal(normalizePhone(null), null);
});
test('a masked number shows only the first 3 and last 2 digits', () => {
  assert.equal(maskPhone('01712345678'), '017••••••78');
  assert.equal(maskPhone('123'), '');
});

import { smsParts } from '../lib/sms.mjs';
test('SMS parts: 160 English characters per part, 70 with Bangla', () => {
  assert.equal(smsParts('Your CCPC OTP is 123456. It works for 10 minutes. Do not share it with anyone.'), 1);
  assert.equal(smsParts('a'.repeat(160)), 1);
  assert.equal(smsParts('a'.repeat(161)), 2);
  assert.equal(smsParts('আপনার কোড ১২৩৪৫৬'), 1);
  assert.equal(smsParts('আ'.repeat(71)), 2);
});
