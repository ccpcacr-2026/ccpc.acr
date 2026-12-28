import test from 'node:test';
import assert from 'node:assert/strict';
import { planPairing } from '../lib/device-pairing.mjs';

const terminals = [
  { device_hash: 'a', device_name: 'Ten-A', device_name_by_system: 'Gate A' },
  { device_hash: 'b', device_name: 'Nine-C' },
  { device_hash: 'c', device_name: 'Entrance-01' },
  { device_hash: 'd', device_name: 'Entrance-01' },
];
const displays = [
  { device_hash: 'p1', paired_device_name: 'Gate A' },
  { device_hash: 'p2', paired_device_name: 'Nine-C' },
  { device_hash: 'p3', paired_device_name: null },
];
const plan = o => planPairing({ terminals, displays, ...o });

test('choosing another P10 releases the old one', () => {
  assert.deepEqual(plan({ hash: 'a', name: 'Gate A', p10Hash: 'p3' }).patches, [{ hash: 'p1', paired: null }, { hash: 'p3', paired: 'Gate A' }]);
});

test('a P10 belongs to one device only', () => {
  assert.match(plan({ hash: 'a', name: 'Gate A', p10Hash: 'p2' }).error, /already used by "Nine-C"/);
});

test('renaming carries the P10 along; a taken name is refused', () => {
  assert.deepEqual(plan({ hash: 'a', name: 'Main Gate' }).patches, [{ hash: 'p1', paired: 'Main Gate' }]);
  assert.match(plan({ hash: 'a', name: 'Nine-C' }).error, /already named/);
});

test('a shared default name needs renaming before it can take a P10', () => {
  assert.match(plan({ hash: 'c', name: '', p10Hash: 'p3' }).error, /different name/);
  assert.deepEqual(plan({ hash: 'c', name: '', p10Hash: '' }).patches, []);
  assert.deepEqual(plan({ hash: 'c', name: 'Gate C', p10Hash: 'p3' }).patches, [{ hash: 'p3', paired: 'Gate C' }]);
});

test('no display releases only its own', () => {
  assert.deepEqual(plan({ hash: 'b', name: '', p10Hash: '' }).patches, [{ hash: 'p2', paired: null }]);
});
