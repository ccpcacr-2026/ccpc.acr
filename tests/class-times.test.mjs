import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanClassTimes } from '../lib/class-times.mjs';

test('keeps good entries and allows none', () => {
  assert.deepEqual(cleanClassTimes(' Six-A=08:00-10:00, Nine-BS-E=10:00-12:30 '), { value: 'Six-A=08:00-10:00,Nine-BS-E=10:00-12:30' });
  assert.deepEqual(cleanClassTimes(''), { value: '' });
});

test('refuses half-filled, backwards and oversized input', () => {
  assert.match(cleanClassTimes('Six-A=08:00-').error, /both times/);
  assert.match(cleanClassTimes('Six-A=10:00-08:00').error, /after the start/);
  assert.match(cleanClassTimes(Array(30).fill('Eleven-Science=08:00-10:00').join(',')).error, /Too many/);
});
