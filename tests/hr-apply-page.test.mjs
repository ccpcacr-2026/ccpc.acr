import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost';
const ui = await import('../lib/hr-apply-ui.mjs');
const { validateAnswers, cleanFields, TEACHER_TEMPLATE } = await import('../lib/hr-form.mjs');
const { readImage } = await import('../lib/hr-files.mjs');

const scriptOf = f => { const src = fs.readFileSync(f, 'utf8'); const i = src.indexOf('const SCRIPT = `') + 16; return src.slice(i, src.indexOf('`;', i)); };
const pages = { circular: scriptOf('app/hr-apply/[id]/route.js'), dashboard: scriptOf('app/hr-apply/route.js') };

// A top-level function or var with one of these names fails in a browser ("Identifier 'top' has already been declared") and the whole page stays empty.
const WINDOW_NAMES = new Set(['top', 'parent', 'self', 'window', 'document', 'name', 'status', 'length', 'location', 'history', 'event', 'open', 'close', 'stop', 'print', 'find', 'focus', 'blur', 'alert', 'confirm', 'prompt', 'scroll', 'screen', 'frames', 'opener', 'closed', 'origin', 'external', 'fetch', 'navigator', 'performance', 'crypto', 'caches', 'localStorage', 'sessionStorage']);

for (const [page, script] of Object.entries(pages)) {
  test(`the ${page} page script runs: it parses and declares no name the browser already owns`, () => {
    const all = ui.AUTH_JS + ui.FORM_JS + script.replace('__BOOT__', '{}');
    new Function(all);
    const names = [...all.matchAll(/^(?:function\s+([A-Za-z_$][\w$]*)|var\s+([A-Za-z_$][\w$]*)\s*=)/gm)].map(m => m[1] || m[2]);
    assert.ok(names.length > 5);
    assert.deepEqual(names.filter(n => WINDOW_NAMES.has(n)), []);
  });
}

test('the page scripts keep clear of backticks, template holes and backslashes', () => {
  for (const s of [ui.AUTH_JS, ui.FORM_JS, pages.circular, pages.dashboard]) assert.equal(/[`\\]/.test(s.replace(/\$\{BRAND\.\w+\}/g, '')), false);
});

test('photo and signature answers are the uploader’s own file paths', () => {
  const fields = cleanFields([{ id: 'photo', type: 'photo', label: 'Photo', required: true }, { id: 'signature', type: 'signature', label: 'Signature' }]);
  assert.equal(fields[0].type, 'photo');
  assert.ok(validateAnswers(fields, {}).error);
  assert.equal(validateAnswers(fields, { photo: '01712345678/photo-abc123xy.jpg' }).data.signature, '');
  assert.ok(validateAnswers(fields, { photo: '../etc/passwd' }).error);
  assert.ok(validateAnswers(fields, { photo: '01712345678/signature-abc123xy.jpg' }).error); // a signature cannot stand in for the photo
  assert.ok(TEACHER_TEMPLATE.some(f => f.type === 'photo' && f.required) && TEACHER_TEMPLATE.some(f => f.type === 'signature'));
});

test('uploaded pictures must be real JPEG or PNG files of a sensible size', () => {
  const jpg = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]).toString('base64');
  assert.equal(readImage(jpg).ext, 'jpg');
  assert.ok(readImage('data:image/jpeg;base64,' + Buffer.alloc(2000, 65).toString('base64')).error);        // not a picture
  assert.ok(readImage('data:image/jpeg;base64,' + Buffer.alloc(400 * 1024, 1).toString('base64')).error);   // too big
  assert.ok(readImage('data:text/html;base64,PGI+').error);
});
