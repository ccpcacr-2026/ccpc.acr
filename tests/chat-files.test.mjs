import test from 'node:test';
import assert from 'node:assert/strict';
import { checkUpload, cleanAttachment, present, previewOf } from '../lib/chat-files.mjs';

const path = 'student_5/0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5f.pdf';

test('only allowed files within the size limit', () => {
  assert.equal(checkUpload({ type: 'application/pdf', size: 100 }), '');
  assert.match(checkUpload({ type: 'text/html', size: 100 }), /Only/);
  assert.match(checkUpload({ type: 'image/png', size: 11 * 1024 * 1024 }), /under/);
});

test('a message can only carry a file its sender uploaded', () => {
  const a = { path, type: 'application/pdf', name: 'a/b.pdf', size: 3 };
  assert.equal(cleanAttachment(a, 'student:5').name, 'a b.pdf');
  assert.equal(cleanAttachment(a, 'student:6'), null);
  assert.equal(cleanAttachment({ ...a, path: '../x' }, 'student:5'), null);
});

test('a deleted message keeps its place but not its words or file', async () => {
  const [m] = await present([{ id: 1, message: 'secret', attachment: { path }, deleted_at: 'now', deleted_by: 'x' }]);
  assert.deepEqual([m.deleted, m.message, 'attachment' in m], [true, '', false]);
  assert.equal(previewOf({ deleted_at: 'now', message: 'secret' }), 'This message was deleted');
  assert.equal(previewOf({ message: '', attachment: { name: 'a.pdf' } }), '📎 a.pdf');
});
