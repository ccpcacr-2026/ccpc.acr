import test from 'node:test';
import assert from 'node:assert/strict';
import { readQuestion, askOwn, askStaff } from '../lib/results-chat.mjs';
import { buildScope } from '../lib/results-scope.mjs';

// made-up students
const sub = (subject, ct, grade = 'A', marks = {}) => ({ title: subject, subject, grade, marks: { CQ: 40, '+CT': ct, '+RT': ct + 10, ...marks } });
let n = 0;
const rec = (student_id, name, cls, section, roll, gpa, grade, more = {}) => ({ id: ++n, session: '2026', exam: 'Yearly', class: cls, section, roll: String(roll), student_id, name, total: gpa * 130, gpa, grade, merit_class: 9, merit_section: roll, subjects: [sub('Mathematics', gpa * 18, grade), sub('English-I', 60, ''), sub('English-II', 35, 'B')], ...more });
const RECORDS = [
  rec('2024100001', 'Testa Alpha', 'Six', 'A', 1, 5, 'A+'),
  rec('2024100001', 'Testa Alpha', 'Six', 'A', 1, 4, 'A', { exam: 'Half Yearly' }),
  rec('2024100002', 'Betul Gamma', 'Six', 'A', 2, 0, 'F', { subjects: [sub('Mathematics', 20, 'F', { MCQ: -1 })] }),
  rec('2024200001', 'Testa Delta', 'Six', 'B', 1, 4, 'A'),
  rec('2023100001', 'Omicron Sigma', 'Seven', 'A', 1, 3.5, 'A-'),
  rec('2022100001', 'Zeta Kappa', 'Eight', 'A', 1, 4.5, 'A'),
];
// everyone moved up one class for 2027
const NOW = { '2024100001': ['Seven', 'A', '1'], '2024100002': ['Seven', 'A', '2'], '2024200001': ['Seven', 'B', '1'], '2023100001': ['Eight', 'A', '7'], '2022100001': ['Nine', 'A', '1'] };
const calls = [];
const db = async path => {
  calls.push(path);
  const [table, qs] = path.split('?'), p = new URLSearchParams(qs), eq = k => (p.get(k) || '').replace(/^eq\./, '');
  const from = Number(p.get('offset') || 0);
  if (table === 'students_data') return from ? [] : Object.entries(NOW).filter(([, v]) => v[0] === eq('class') && (!eq('section') || v[1] === eq('section')) && !eq('session')).map(([student_id, v]) => ({ student_id, roll: v[2] }));
  if (table === 'class_records') {
    const cls = (p.get('class') || '').match(/^in\.\((.*)\)$/);
    return from ? [] : RECORDS.filter(r => ['student_id', 'session', 'exam'].every(k => !eq(k) || r[k] === eq(k)) && (!cls || cls[1].split(',').includes(r.class)));
  }
  throw new Error('unexpected table ' + table);
};
let k = 0;
const asker = scope => { const key = 'x' + ++k; return question => askStaff(db, { scope: async () => scope, key, question }); };
const all = buildScope({ roles: ['Teacher', 'VP'] });
const teacherOf = (...classes) => buildScope({ roles: ['Teacher'], slots: classes.map(class_name => ({ class_name, created_at: '2026-12-28' })) });

test('the question is read', () => {
  const r = q => { const a = readQuestion(q); return [a.cls, a.section, a.exam, a.roll, a.subjects.map(s => s.name).join()]; };
  assert.deepEqual(r('who failed in 7A?'), ['Seven', 'A', undefined, undefined, '']);
  assert.deepEqual(r('class VII-B half yearly math result'), ['Seven', 'B', 'Half Yearly', undefined, 'Mathematics']);
  assert.deepEqual(r('result of class nine bs-ev roll no 12'), ['Nine', 'BS-E', undefined, '12', '']);
  assert.deepEqual(r('ক্লাস ৭ এর বার্ষিক ফলাফল').slice(0, 3), ['Seven', '', 'Yearly']);
  assert.deepEqual(r('অর্ধবার্ষিক পরীক্ষার ফলাফল')[2], 'Half Yearly');
  assert.equal(readQuestion('top 5 A+ students').cls, undefined);
  assert.equal(readQuestion('result of X A Testa').cls, undefined);
  assert.equal(readQuestion('X-A result').cls, 'Ten');
  assert.equal(readQuestion('result of 2024100001').ids[0], '2024100001');
});

test('help questions stay with the help topics', async () => {
  const q = asker(all);
  for (const s of ['How do I enter marks for class 7 A?', 'Where do I see results?', 'What is result process?', 'how to publish omr result', 'quiz result of class 7', 'How do I mark attendance for my class today?', 'What is the dress code?', 'How do I see the grade sheet of 7A?'])
    assert.equal(await q(s), null, s);
});

test('Admin, VP, Cord and Principal may ask about anyone', async () => {
  for (const role of ['Admin', 'VP', 'Cord', 'Principal', 'College Cord']) assert.equal(buildScope({ roles: ['Teacher', role] }).all, true, role);
  for (const role of ['Teacher', 'Staff', 'Accounts Admin', 'Student Portal Admin', 'Class Cord']) assert.equal(buildScope({ roles: [role] }).all, false, role);
  const q = asker(all);
  assert.match((await q('result of Zeta Kappa')).answer, /GPA 4\.5/);
  assert.match((await q('2023100001 result')).answer, /Omicron Sigma.*Seven A/s);
  assert.match((await q('class 6 A roll 2 result')).answer, /Betul Gamma[\s\S]*Failed in: Mathematics[\s\S]*absent \(MCQ\)/);
});

test('a teacher reaches only their own students', async () => {
  const q = asker(teacherOf('VII-A'));
  assert.match((await q('result of Testa Alpha')).answer, /Testa Alpha/, 'in the class now');
  assert.match((await q('result of Omicron Sigma')).answer, /Omicron Sigma/, 'was in the class in 2026');
  for (const s of ['result of Zeta Kappa', 'result of 2022100001', 'show me 2024200001 marks', 'result of class 8 A', 'who failed in 6B', 'class 8 A roll 1 result', 'result of Testa Delta of class 6 B']) {
    const r = await q(s);
    assert.ok(r && !/GPA|Kappa \(|Delta \(/.test(r.answer), s + ' -> ' + JSON.stringify(r));
    assert.ok(!(r.suggestions || []).length, s);
  }
});

test('a list made in 2027 no longer opens the 2026 class', async () => {
  const q = asker(buildScope({ roles: ['Teacher'], classTeacher: [{ className: 'VII', section: 'A' }], listedAt: '2027-02-01' }));
  assert.match((await q('result of Omicron Sigma')).answer, /could not find/);
  assert.match((await q('my class result')).answer, /in it now[\s\S]*2 students/);
});

test('a class teacher of one session only', async () => {
  const q = asker(buildScope({ roles: ['Teacher'], classTeacher: [{ className: 'Seven', section: 'A', extraCriteria: { session: '2025' } }], listedAt: '2026-12-29' }));
  assert.match((await q('result of Omicron Sigma')).answer, /could not find/);
  assert.match((await q('result of Testa Alpha')).answer, /could not find/);
});

test('after promotion a roll can belong to another student', async () => {
  const q = asker(all), r = await q('class 7 A roll 1 result');
  assert.match(r.answer, /Omicron Sigma[\s\S]*Another student has this class and roll now/);
  assert.match(r.suggestions[0].question, /Testa Alpha/);
  assert.match((await q('class 9 A roll 1 result')).answer, /Zeta Kappa/);
  assert.match((await q('class 8 A roll 1 result')).answer, /Zeta Kappa/);
});

test('someone with no class gets nothing', async () => {
  const r = await asker(buildScope({ roles: ['Staff'] }))('result of Testa Alpha');
  assert.match(r.answer, /No class is linked/);
  assert.equal(r.refused, true);
});

test('same name: asks which one, then the pick works; follow-ups keep the student', async () => {
  const q = asker(all);
  const r = await q('result of Testa');
  assert.equal(r.suggestions.length, 2);
  assert.match((await q(r.suggestions[0].question)).answer, /Testa/);
  await q('result of Testa Alpha');
  assert.match((await q('and english?')).answer, /Testa Alpha[\s\S]*English-I: 60[\s\S]*English-II: 35/);
  assert.match((await q('half yearly?')).answer, /GPA 4 /);
});

test('class answers', async () => {
  const q = asker(all);
  assert.match((await q('who failed in class 6 A?')).answer, /Failed: 1\nBetul Gamma \(roll 2\): Mathematics/);
  assert.match((await q('top 1 of class 6')).answer, /1\. Testa Alpha \(Six A, roll 1\): GPA 5/);
  assert.match((await q('average math marks of class 6')).answer, /Average [\d.]+ · Highest 90 · Lowest 20 · Failed 1/);
  const s = await q('result of class 6 A');
  assert.match(s.answer, /Passed 1 · Failed 1/);
  for (const c of s.suggestions) assert.ok((await q(c.question)).answer.includes('Yearly 2026'), c.question);
  assert.match((await q('class 2 A result')).answer, /no saved result/);
});

test('a student sees their own result and no one else’s', async () => {
  const own = q => askOwn(db, '2024100001', q);
  for (const s of ['my result', 'result', 'what did I get in math?', 'amar result koto', 'আমার ফলাফল', 'where do I see my result?', 'half yearly result']) assert.match((await own(s)).answer, /\d/, s);
  for (const s of ['result of 2024100002', "my friend's result", 'who is the topper of my class?', 'class 6 A result', 'result of roll 2', 'result of Betul']) {
    const r = await own(s);
    assert.ok(r.refused && !/GPA/.test(r.answer), s);
  }
  for (const s of ['how do I join a quiz?', 'quiz result', 'what is the rewards shop?', 'my attendance marks']) assert.equal(await own(s), null, s);
  calls.length = 0; await own('my result');
  assert.ok(calls.every(c => c.includes('student_id=eq.2024100001')));
});

test('a worrying message goes to the caring reply', async () => {
  assert.equal(await askOwn(db, '2024100001', 'my result is bad, I want to kill myself'), null);
});
