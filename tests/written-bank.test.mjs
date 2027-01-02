import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/js/written-rules.js';
process.env.SUPABASE_URL = 'http://db.test'; process.env.SUPABASE_SERVICE_KEY = 'pretend';
const W = globalThis.WRITTEN;
const cq = (section = '', marks = [1, 2, 3, 4], more = {}) => ({ kind: 'cq', class_name: 'Nine', subject: 'Physics', chapter: 'Motion', stem: 'A car starts.', section, parts: marks.map((m, i) => ({ text: `Part ${i}`, marks: m })), ...more });
const sq = (marks = 2) => ({ kind: 'sq', class_name: 'Nine', subject: 'Physics', chapter: 'Motion', parts: [{ text: 'What is speed?', marks }] });

test('board patterns follow the class and subject', () => {
  const nums = (c, s) => { const p = W.patternFor(c, s); return [p.cq && [p.cq.set, p.cq.answer], p.sq && [p.sq.set, p.sq.answer], W.paperMarks(p)]; };
  assert.deepEqual(nums('Nine', 'G.Math'), [[8, 5], [15, 10], 70]);
  assert.deepEqual(nums('Ten', 'Higher Mathematics'), [[7, 4], [7, 5], 50]);
  assert.deepEqual(nums('Class 9', 'পদার্থবিজ্ঞান'), [[7, 4], [7, 5], 50]);
  assert.deepEqual(nums('Nine', 'Bangladesh and Global Studies'), [[8, 5], [15, 10], 70]);
  assert.deepEqual(nums('Nine', 'ICT'), [null, [8, 5], 10]);
  assert.deepEqual(nums('Eleven', 'Physics'), [[8, 5], null, 50]);
  assert.deepEqual(nums('Twelve', 'Economics'), [[11, 7], null, 70]);
  assert.equal(W.patternFor('Nine', 'Bangla').cq.sections.length, 2);
  assert.equal(W.patternFor('Nine', 'English').no_cq, true);
  assert.equal(W.patternFor('Seven', 'Science').borrowed, true);
  assert.equal(W.patternFor('Ten', 'Physical Education and Health').id, 'ssc-general');
  for (const p of W.PATTERNS) if (p.cq?.sections.length) assert.equal(p.cq.sections.reduce((n, s) => n + s.set, 0), p.cq.set, p.id);
});
test('the school can change a pattern, and bad numbers keep the board’s', () => {
  const p = W.patternFor('Nine', 'ICT', { 'ssc-ict': { cq: null, sq: null } });
  assert.equal(p.sq, null); assert.equal(p.changed, true);
  const q = W.cleanPattern({ cq: { set: 6, answer: 9, marks: 'x', sections: [{ name: '', set: 1 }] } }, W.PATTERNS[1]);
  assert.deepEqual([q.cq.set, q.cq.answer, q.cq.marks, q.cq.sections.length], [6, 6, 10, 0]);
});
test('what may be saved', () => {
  const why = q => W.problem(W.cleanWritten(q));
  assert.equal(why(cq()), ''); assert.equal(why(sq()), '');
  assert.match(why({ ...cq(), stem: '' }), /stem/);
  assert.equal(why({ ...cq(), stem: '', image: 'https://x/y.png' }), '');
  assert.match(why({ ...cq(), chapter: '' }), /chapter/);
  assert.match(why(cq('', [10])), /two parts/); assert.match(why(cq('', [1, 0])), /marks/);
  assert.equal(W.cleanWritten({ ...cq(), image: 'https://evil/x.png' }, () => null).image, null);
});
test('a paper is checked against its pattern', () => {
  const p = W.patternFor('Nine', 'Math'), names = p.cq.sections.map(s => s.name);
  const full = [...names.flatMap(n => [cq(n, [2, 4, 4]), cq(n, [2, 4, 4])]), ...Array.from({ length: 15 }, () => sq())];
  assert.ok(W.checkPaper(full, p).every(c => c.ok));
  const bad = W.checkPaper([...full.slice(1), cq('', [2, 4])], p).filter(c => !c.ok).map(c => c.text).join('\n');
  assert.match(bad, /বীজগণিত: 1 of 2/); assert.match(bad, /no section/); assert.match(bad, /add up to 10/);
  assert.equal(W.instruction(p.cq, 'cq', 'bn'), 'যেকোনো ৫টি প্রশ্নের উত্তর দাও। প্রতি বিভাগ থেকে কমপক্ষে ১টি।');
  assert.equal(W.arrange(full, p).cq.length, 4);
});
test('an Excel sheet goes out and comes back the same', () => {
  const q = W.cleanWritten({ ...cq('বীজগণিত', [2, 4, 4]), version: 'Bangla Version', source: 'Dhaka Board 2025' });
  const back = W.readSheet([W.CQ_COLUMNS, W.toRow(q), W.toRow({ ...q, chapter: '' })]);
  assert.equal(back.kind, 'cq'); assert.equal(back.rows[0].problem, ''); assert.equal(back.rows[1].line, 3); assert.match(back.rows[1].problem, /chapter/);
  assert.deepEqual([back.rows[0].question.stem, back.rows[0].question.marks, back.rows[0].question.version], [q.stem, 10, 'Bangla Version']);
  const s = W.readSheet([['notes'], W.SQ_COLUMNS, W.toRow(W.cleanWritten(sq()))]);
  assert.deepEqual([s.kind, s.rows[0].question.marks, s.rows[0].line], ['sq', 2, 3]);
  const blank = W.readSheet([['Class', 'Subject', 'Chapter', 'Stem', 'ক Question', 'খ Question', 'গ Question', 'ঘ Question'], ['Nine', 'Civics', 'One', 'S', 'a', 'b', 'c', 'd']]);
  assert.deepEqual(blank.rows[0].question.parts.map(p => p.marks), [1, 2, 3, 4]);
  assert.equal(W.readSheet([['No', 'Name']]), null);
});
test('x/y inside an equation becomes x over y', () => {
  const s = W.stackFractions;
  assert.equal(s('$x/y$'), '$\\frac{x}{y}$');
  assert.equal(s('মান $x+1/x=4$ কত?'), 'মান $x+\\frac{1}{x}=4$ কত?');
  assert.equal(s('$(a+b)/2$ ও $x^2/3$'), '$\\frac{a+b}{2}$ ও $\\frac{x^2}{3}$');
  assert.equal(s('$2(x+1)/\\sqrt{3}$'), '$\\frac{2(x+1)}{\\sqrt{3}}$');
  assert.equal(s('$$a/b$$'), '$$\\frac{a}{b}$$');
  for (const same of ['60 km/h, 1/2', '$60\\text{km/h}$', '$\\frac{a}{b}$', 'costs $5 and/or $10', '']) assert.equal(s(same), same);
});
test('a paper sent to the exam committee opens for the sender and the committee only', async () => {
  const { onCommittee, mayOpen } = await import('../lib/exam-papers.mjs');
  const settings = { user_module_permissions: { m1: { exam_committee: { view: true } }, t2: { system: { view: true } } }, role_permissions: { Teacher: { exam_committee: 'none' }, Examiner: { exam_committee: 'view' } } };
  const u = (id, ...roles) => ({ id, roles }), paper = { created_by: 't1', withdrawn: false };
  const opens = (user, p = paper) => mayOpen(p, user, onCommittee(user, settings));
  for (const yes of [u('t1', 'Teacher'), u('m1', 'Teacher'), u('c1', 'Cord'), u('e1', 'Examiner'), { ...u('p', 'Principal'), readOnly: true }]) assert.equal(opens(yes), true, yes.id);
  for (const no of [u('t2', 'Teacher'), u('s1', 'Staff'), u('z', 'Study Zone Admin'), u('n')]) assert.equal(opens(no), false, no.id);
  const back = { ...paper, withdrawn: true };
  assert.equal(opens(u('m1', 'Teacher'), back), false);
  assert.equal(opens(u('t1', 'Teacher'), back), true);
  assert.equal(mayOpen(undefined, u('c1', 'Cord'), true), false);
});
test('the password of a sent paper', async () => {
  const L = await import('../lib/exam-papers.mjs');
  assert.match(L.passwordProblem('abc'), /4 characters/); assert.equal(L.passwordProblem('পরীক্ষা'), '');
  const a = await L.lockWith('made-up-1'), b = await L.lockWith('made-up-1');
  assert.notEqual(a, b); assert.ok(!a.includes('made-up'));
  assert.equal(await L.unlocks(' made-up-1 ', a), true);
  for (const no of ['made-up-2', '', undefined]) assert.equal(await L.unlocks(no, a), false);
  for (const broken of [null, '', 'x', 'x.y']) assert.equal(await L.unlocks('made-up-1', broken), false);
  const t = 1e12;
  for (let i = 4; i >= 0; i--) { assert.equal(L.mayTry(1, 'u', t), true); assert.equal(L.wrongTry(1, 'u', t), i); }
  assert.equal(L.mayTry(1, 'u', t), false); assert.equal(L.mayTry(1, 'other', t), true); assert.equal(L.mayTry(2, 'u', t), true);
  assert.equal(L.mayTry(1, 'u', t + 601e3), true);
});
test('the same question in both versions is one pair', () => {
  const bn = W.cleanWritten({ ...cq(), version: 'Bangla Version', section: 'বীজগণিত' }), en = W.cleanWritten({ ...cq(), version: 'English Version' });
  const s = W.cleanWritten({ ...sq(), version: 'Bangla Version' }), t = W.cleanWritten({ ...sq(), version: 'English Version' });
  const back = W.readSheet([W.CQ_COLUMNS, W.toRow({ ...en, pair: 'P1' }), W.toRow({ ...bn, pair: 'p1 ' }), W.toRow(bn)]).rows.map(r => r.question);
  const both = W.findPairs([...back, { ...s, pair: 'P1' }, { ...t, pair: 'P1' }]);   // P1 on each sheet is two pairs
  assert.deepEqual([both.pairs.length, both.bad.length], [2, 0]);
  assert.deepEqual(both.pairs[0].map(q => q.version), ['Bangla Version', 'English Version']);
  const why = (...list) => W.findPairs(list.map(q => ({ ...q, pair: 'x' }))).bad[0]?.why || '';
  assert.match(why(bn), /one Bangla/); assert.match(why(bn, bn), /one Bangla/); assert.match(why(bn, en, en), /one Bangla/);
  assert.match(why(bn, { ...en, subject: 'Biology' }), /class and subject/); assert.match(why(bn, W.cleanWritten({ ...cq('', [2, 1, 3, 4]), version: 'English Version' })), /marks/);
  const paper = [{ ...en, twin: bn }, s];
  assert.deepEqual(W.inVersion(paper, 'Bangla Version').map(q => q.version), ['Bangla Version', 'Bangla Version']);
  assert.equal(W.inVersion([{ ...bn, twin: en }], 'English Version')[0].section, 'বীজগণিত');
  assert.deepEqual(W.bothOf(paper[0]).map(q => q.version), ['Bangla Version', 'English Version']);
});
