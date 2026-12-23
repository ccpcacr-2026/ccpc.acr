import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanFields, validateAnswers, TEACHER_TEMPLATE } from '../lib/hr-form.mjs';

test('the teacher profile form is complete and valid', () => {
  assert.ok(TEACHER_TEMPLATE.length > 20);
  assert.equal(new Set(TEACHER_TEMPLATE.map(f => f.id)).size, TEACHER_TEMPLATE.length);
  const edu = TEACHER_TEMPLATE.find(f => f.id === 'education');
  assert.deepEqual(edu.rowLabels, ['SSC', 'HSC', 'Degree / Honors', 'Masters', 'Others']);
  assert.equal(JSON.stringify(cleanFields(TEACHER_TEMPLATE)), JSON.stringify(TEACHER_TEMPLATE));
});

test('cleanFields drops empty questions, fixes ids and choices', () => {
  const f = cleanFields([{ label: 'A', type: 'nope' }, { label: '' }, { id: 'A', label: 'B', type: 'select', options: ['x'] }, { id: 'A', label: 'C' }, null]);
  assert.equal(f.length, 3);
  assert.equal(f[0].type, 'text');
  assert.equal(new Set(f.map(x => x.id)).size, 3);
  assert.equal(f[1].options.length, 2);
});

test('answers are checked against the form', () => {
  const fields = cleanFields([
    { id: 'name', label: 'Name', required: true },
    { id: 'age', type: 'number', label: 'Age' },
    { id: 'sex', type: 'radio', label: 'Sex', options: ['Male', 'Female'] },
    { id: 'ok', type: 'checkbox', label: 'Declaration', required: true },
    { id: 'edu', type: 'table', label: 'Education', required: true, rowLabels: ['SSC', 'HSC'], columns: [{ id: 'yr', label: 'Year', type: 'number' }] },
  ]);
  assert.match(validateAnswers(fields, {}).error, /Name is required/);
  assert.match(validateAnswers(fields, { name: 'A', ok: true, edu: [{ yr: '' }, { yr: '' }] }).error, /Education is required/);
  assert.match(validateAnswers(fields, { name: 'A', ok: true, age: 'x', edu: [{ yr: '2010' }] }).error, /number/);
  assert.match(validateAnswers(fields, { name: 'A', ok: true, sex: 'Other', edu: [{ yr: '2010' }] }).error, /pick one/);
  assert.match(validateAnswers(fields, { name: 'A', ok: false, edu: [{ yr: '2010' }] }).error, /Declaration is required/);
  const good = validateAnswers(fields, { name: ' Rahim ', ok: 'true', sex: 'Male', evil: 'x', edu: [{ yr: '2010', z: 1 }, { yr: '' }, { yr: '9' }] });
  assert.equal(good.error, undefined);
  assert.equal(good.data.name, 'Rahim');
  assert.equal(good.data.evil, undefined);
  assert.equal(good.data.edu.length, 2);
});
