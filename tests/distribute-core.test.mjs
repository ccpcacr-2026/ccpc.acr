// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../lib/distribute-core.mjs';
import {
  subjectParts, termClassSlots, spread, makePlan, editableRange, canEdit, hold, addNext, addNextPart, move, redistribute,
  loadStatus, shouldNotify, loadAudience, splitAmongPartners, partnersByClass, cellState, weekdayOf,
} from '../lib/distribute-core.mjs';

const L = n => Array.from({ length: n }, (_, i) => ({ key: 'L' + (i + 1), topic: 'Topic ' + (i + 1) }));
// 10 consecutive class days, one class each
const days = n => Array.from({ length: n }, (_, i) => ({ date: new Date(Date.UTC(2027, 0, 3 + i)).toISOString().slice(0, 10), period: '2nd' }));
const keys = plan => plan.cells.map(c => c.map(l => l.key).join('+') || '-').join(' ');

test('co-taught parts: pair 1-to-1, share, or let the teacher choose', () => {
  assert.deepEqual(subjectParts('Islam/Hindu', ['5', '9'], ['AB', 'CD']).map(p => [p.part, p.teacher_ids, p.choose]), [['Islam', ['5'], false], ['Hindu', ['9'], false]]);
  assert.deepEqual(subjectParts('Math', ['5', '9']).map(p => [p.part, p.teacher_ids, p.choose]), [['Math', ['5', '9'], false]]);
  const dm = subjectParts('Dance/Music', ['7']);
  assert.equal(dm.length, 2); assert.ok(dm.every(p => p.choose && p.teacher_ids[0] === '7'));
  assert.deepEqual(subjectParts('P.Edu./CE', ['1', '2']).map(p => p.part), ['P.Edu.', 'CE']);
  assert.deepEqual(subjectParts('', ['1']), []);
});

test('classes in a term skip holidays, exam days and off dates, and keep period order', () => {
  // Sunday=0 .. Thursday=4 have 2 periods; 2027-01-03 is a Sunday
  assert.equal(weekdayOf('2027-01-03'), 0);
  const weekdaySlots = { 0: ['3rd', '1st'], 1: ['1st'], 2: ['1st'], 3: ['1st'], 4: ['1st'] };
  const base = termClassSlots({ start: '2027-01-03', end: '2027-01-09', weekdaySlots });          // Sun..Sat
  assert.equal(base.slots.length, 6);                                                              // 2+1+1+1+1
  assert.deepEqual(base.slots.slice(0, 2).map(s => s.period), ['1st', '3rd']);
  const cut = termClassSlots({ start: '2027-01-03', end: '2027-01-09', weekdaySlots, holidays: new Set(['2027-01-04']), examStart: '2027-01-05', examEnd: '2027-01-05', offDates: ['2027-01-06'] });
  assert.equal(cut.slots.length, 3);
  assert.deepEqual(cut.lost, { holiday: 1, exam: 1, off: 1 });
  assert.equal(termClassSlots({ weekdaySlots }).slots.length, 0);
});

test('even spread: spare gaps when there is room, double classes when there is not', () => {
  const roomy = spread(L(5), 10, 0);
  assert.deepEqual(roomy.counts, [1, 0, 1, 0, 1, 0, 1, 0, 1, 0]); assert.equal(roomy.spare, 5); assert.equal(roomy.short, 0);
  const tight = spread(L(10), 6, 0);
  assert.equal(tight.counts.reduce((a, b) => a + b, 0), 10); assert.ok(tight.counts.every(c => c >= 1 && c <= 2)); assert.equal(tight.short, 4);
  const withReserve = spread(L(6), 10, 3);
  assert.deepEqual(withReserve.kind.slice(-3), ['R', 'R', 'R']); assert.equal(withReserve.counts.slice(7).reduce((a, b) => a + b, 0), 0);
  assert.equal(spread(L(4), 4, 0).overflow.length, 0);
  assert.equal(spread(L(4), 2, 2).overflow.length, 4);                                            // no usable class at all
  assert.deepEqual(spread(L(3), 6, 0, 'front').counts, [1, 1, 1, 0, 0, 0]);
});

test('hold: the lesson moves to the next class and the first spare class absorbs the shift', () => {
  const plan = makePlan(days(8), L(5), 1, 'front');                         // L1..L5, 2 spare, 1 reserve
  assert.equal(keys(plan), 'L1 L2 L3 L4 L5 - - -');
  const r = hold(plan, 1, '2027-01-04');                                    // class 2 (Mon) held
  assert.equal(keys(r.plan), 'L1 - L2 L3 L4 L5 - -');
  assert.equal(cellState(r.plan, 1), 'held');
  assert.equal(r.plan.kind[7], 'R');                                       // spare was used, reserve still there
  const r2 = hold(r.plan, 2, '2027-01-04');                                // hold again
  assert.equal(keys(r2.plan), 'L1 - - L2 L3 L4 L5 -');
  const r3 = hold(r2.plan, 3, '2027-01-04');                               // spare gone: the reserve class is used
  assert.equal(keys(r3.plan), 'L1 - - - L2 L3 L4 L5'); assert.equal(r3.usedReserve, true);
  const r4 = hold(r3.plan, 4, '2027-01-04');                               // nothing free any more: last lesson falls beyond the term
  assert.equal(keys(r4.plan), 'L1 - - - - L2 L3 L4'); assert.deepEqual(r4.plan.overflow.map(l => l.key), ['L5']); assert.equal(r4.overflowed, true);
  assert.equal(hold(plan, 6, '2027-01-04').error, 'There is no lesson in this class to hold.');
});

test('hold respects the editable window: today, future and the last 2 previous classes only', () => {
  const plan = makePlan(days(10), L(10), 0, 'front');                       // dates 2027-01-03 .. 2027-01-12, one lesson each
  const today = '2027-01-08';                                              // class index 5
  assert.deepEqual(editableRange(plan, today), { firstFuture: 5, floor: 3 });
  assert.equal(canEdit(plan, 3, today), true); assert.equal(canEdit(plan, 2, today), false);
  assert.ok(hold(plan, 2, today).error);                                    // 3rd previous class: refused
  assert.ok(!hold(plan, 4, today).error);                                   // 1st previous class: allowed
  assert.ok(!hold(plan, 3, today).error);                                   // 2nd previous class: allowed
});

test('holding a previous class does not rewrite the classes taught after it', () => {
  const plan = makePlan(days(9), L(6), 0, 'front');                        // L1..L6 then 3 spare; today = class index 5
  const r = hold(plan, 3, '2027-01-08');                                    // class 4 (index 3, already past) was not really taught
  const k = keys(r.plan).split(' ');
  assert.equal(k[0], 'L1'); assert.equal(k[1], 'L2'); assert.equal(k[2], 'L3');
  assert.equal(k[3], '-');                                                 // held
  assert.equal(k[4], 'L5');                                                // the class taught after it is untouched
  assert.equal(k[5], 'L4');                                                // the held lesson comes back first, today
  assert.equal(k[6], 'L6');
});

test('add next: this class teaches one more lesson, everything after comes earlier, a class frees up at the end', () => {
  const plan = makePlan(days(6), L(5), 0, 'front');                        // L1 L2 L3 L4 L5 -
  const r = addNext(plan, 1, '2027-01-04');
  assert.equal(keys(r.plan), 'L1 L2+L3 L4 L5 - -');
  assert.equal(r.plan.cells[1][1].added, true); assert.equal(cellState(r.plan, 1), 'added');
  const again = addNext(r.plan, 1, '2027-01-04');
  assert.equal(keys(again.plan), 'L1 L2+L3+L4 L5 - - -');
  assert.equal(addNext(makePlan(days(3), [], 0), 0, '2027-01-03').error, 'There is no next lesson left in this plan.');
});

test('add next, partly: the class starts the next lesson, nothing shifts, the lesson is finished in its own class', () => {
  const plan = makePlan(days(6), L(5), 0, 'front');                        // L1 L2 L3 L4 L5 -
  const r = addNextPart(plan, 1, '2027-01-04');
  assert.equal(keys(r.plan), 'L1 L2+L3 L3 L4 L5 -');                       // L3 starts in class 2, continues in class 3
  assert.equal(r.plan.cells[1][1].portion, 'start'); assert.equal(r.plan.cells[2][0].portion, 'rest');
  assert.equal(addNextPart(r.plan, 1, '2027-01-04').error, 'The next lesson is already started in an earlier class.');
  // partly started lessons are not extra work for the load numbers
  assert.equal(loadStatus(r.plan, '2027-01-03', 1).lessons, 5);
  assert.equal(loadStatus(r.plan, '2027-01-03', 1).doubles, 0);
  // holding the class puts the lesson back as a whole lesson in its own class
  const h = hold(r.plan, 1, '2027-01-04').plan;
  assert.ok(h.cells.flat().every(l => !l.portion));
  assert.equal(addNextPart(makePlan(days(3), [], 0), 0, '2027-01-03').error, 'There is no next lesson left in this plan.');
});

test('add next pulls from lessons beyond the term first', () => {
  let plan = makePlan(days(3), L(3), 0, 'front');
  plan = hold(plan, 0, '2027-01-03').plan;                                  // - L1 L2 ; L3 falls beyond
  assert.deepEqual(plan.overflow.map(l => l.key), ['L3']);
  const r = addNext(plan, 1, '2027-01-03');
  assert.equal(keys(r.plan), '- L1+L2 L3'); assert.equal(r.plan.overflow.length, 0);
});

test('move pins a lesson; re-distribute keeps pinned lessons and leaves earlier classes alone', () => {
  const plan = makePlan(days(8), L(4), 0, 'front');                        // L1 L2 L3 L4 - - - -
  const m = move(plan, { cell: 3, entry: 0 }, 6, '2027-01-03');
  assert.equal(keys(m.plan), 'L1 L2 L3 - - - L4 -'); assert.equal(m.plan.cells[6][0].pinned, true);
  const h = hold(m.plan, 1, '2027-01-03');                                  // pinned cell is skipped by the shift
  assert.equal(keys(h.plan), 'L1 - L2 L3 - - L4 -');
  const re = redistribute(m.plan, 1, '2027-01-03', { mode: 'even' });
  assert.equal(re.plan.cells[0][0].key, 'L1'); assert.equal(re.plan.cells[6][0].key, 'L4');
  assert.equal(re.plan.cells.reduce((n, c) => n + c.length, 0) + re.plan.overflow.length, 4);
  assert.ok(move(plan, { cell: 3, entry: 0 }, 6, '2027-02-01').error);                  // term is over: only the last 2 classes could change
  assert.ok(move(plan, { cell: 0, entry: 0 }, 6, '2027-01-09').error);                  // class 0 is older than 2 classes
  assert.ok(!move(plan, { cell: 3, entry: 0 }, 6, '2027-01-08').error);                 // 2nd previous class is still allowed
});

test('load: ok -> low -> over as holds pile up; one message per worse level; Cord and VP only for over', () => {
  let plan = makePlan(days(14), L(8), 5, 'front');                          // 8 lessons, 1 spare... no: 14-5=9 usable
  const today = '2027-01-03';
  assert.equal(loadStatus(plan, today, 5).level, 'ok');
  let level = 'ok'; const seen = [];
  for (let i = 0; i < 8; i++) {
    const idx = plan.cells.findIndex((c, k) => c.length && !plan.held[k]);
    const r = hold(plan, idx, today); if (r.error) break; plan = r.plan;
    const s = loadStatus(plan, today, 5);
    if (s.level !== level) { seen.push(s.level); level = s.level; }
  }
  assert.deepEqual(seen, ['low', 'over']);
  assert.ok(loadStatus(plan, today, 5).beyond > 0 || loadStatus(plan, today, 5).lessons > loadStatus(plan, today, 5).classes);
  assert.equal(shouldNotify('ok', 'low', null), true);
  assert.equal(shouldNotify('low', 'low', null), false);
  assert.equal(shouldNotify('low', 'over', null), true);
  assert.equal(shouldNotify('over', 'over', new Date(Date.now() - 2 * 86400000).toISOString()), false);
  assert.equal(shouldNotify('over', 'over', new Date(Date.now() - 8 * 86400000).toISOString()), true);
  assert.equal(shouldNotify('over', 'low', null), false);
  assert.deepEqual(loadAudience('over'), ['teachers', 'cord', 'vp']); assert.deepEqual(loadAudience('low'), ['teachers']); assert.deepEqual(loadAudience('ok'), []);
});

test('heavy stretch: too many double classes in the next 4 weeks raises the level', () => {
  const plan = makePlan(days(20), L(30), 0);                                // 30 lessons in 20 classes: 10 doubles of the first 4 weeks
  const s = loadStatus(plan, '2027-01-03', 0);
  assert.equal(s.level, 'over');
  const calm = loadStatus(makePlan(days(20), L(8), 0), '2027-01-03', 0);
  assert.equal(calm.heavy, false);
});

test('split among partners: proportional, chapters whole, every lesson owned once', () => {
  const chapters = [{ id: 'c1', lessons: 6 }, { id: 'c2', lessons: 5 }, { id: 'c3', lessons: 7 }, { id: 'c4', lessons: 4 }, { id: 'c5', lessons: 8 }, { id: 'c6', lessons: 6 }];
  const total = 36;
  const two = splitAmongPartners(chapters, [{ id: 'A', classes: 30 }, { id: 'B', classes: 15 }]);
  assert.equal(Object.keys(two.owner).length, 6);
  const a = two.shares.find(s => s.id === 'A'), b = two.shares.find(s => s.id === 'B');
  assert.equal(a.lessons + b.lessons, total);
  assert.ok(a.lessons > b.lessons && Math.abs(a.lessons / total - 2 / 3) < 0.15);
  assert.ok(a.chapters.every((c, i, arr) => !i || chapters.findIndex(x => x.id === c) > chapters.findIndex(x => x.id === arr[i - 1])));   // neighbouring run, book order
  const three = splitAmongPartners(chapters, [{ id: 'A', classes: 10 }, { id: 'B', classes: 10 }, { id: 'C', classes: 10 }]);
  assert.ok(three.shares.every(s => s.lessons > 0)); assert.equal(three.shares.reduce((n, s) => n + s.lessons, 0), total);
  const idle = splitAmongPartners(chapters, [{ id: 'A', classes: 20 }, { id: 'B', classes: 0 }]);
  assert.equal(idle.shares.find(s => s.id === 'B').lessons, 0); assert.equal(idle.shares.find(s => s.id === 'A').lessons, total);
  assert.deepEqual(splitAmongPartners([], [{ id: 'A', classes: 3 }]).owner, {});
});

test('partners by class: other teachers of my subject in the same class (any section)', () => {
  const rows = [
    { grade: 'VI', subject_part: 'Math', teacher_id: '1', teacher_short: 'AB' }, { grade: 'VI', subject_part: 'Math', teacher_id: '2', teacher_short: 'CD' },
    { grade: 'VI', subject_part: 'Math', teacher_id: '3', teacher_short: 'EF' }, { grade: 'VI', subject_part: 'Science', teacher_id: '4', teacher_short: 'GH' },
    { grade: 'VII', subject_part: 'Math', teacher_id: '1', teacher_short: 'AB' }, { grade: 'VII', subject_part: 'Math', teacher_id: '2', teacher_short: 'CD' },
  ];
  assert.deepEqual(partnersByClass(rows, '1'), { VI: { Math: ['CD', 'EF'] }, VII: { Math: ['CD'] } });
  assert.deepEqual(partnersByClass(rows, '4'), {});
});

test('Library/PS: one period, Library to the 15th, Public Speaking after, a set day wins', () => {
  const set = core.makeRotation({ ...core.DEFAULT_ROTATION, days: [{ from: '2027-01-20', subject: 'Library' }] });
  const both = core.subjectParts('Library/PS', ['5'], ['EF']);
  assert.equal(both.length, 2); assert.ok(both.every(p => !p.choose));
  assert.deepEqual(core.subjectParts('Library/PS', ['5'], ['EF'], '2027-01-15').map(p => p.part), ['Library']);
  assert.deepEqual(core.subjectParts('Library/PS', ['5'], ['EF'], '2027-01-16').map(p => p.part), ['PS']);
  assert.deepEqual(core.subjectParts('Library/PS', ['5'], ['EF'], '2027-01-16', core.makeRotation({ ...core.DEFAULT_ROTATION, days: [{ from: '2027-01-16', subject: 'Science' }] })).map(p => p.part), ['Science']);
  assert.equal(core.libPsHappens('Library', '2027-01-10'), true);
  assert.equal(core.libPsHappens('Library', '2027-01-20'), false);
  assert.equal(core.libPsHappens('PS', '2027-01-20'), true);
  assert.equal(core.libPsHappens('Math', '2027-01-20'), true);
  assert.equal(core.libPsHappens('Library', '2027-01-20', set), true);
  const custom = core.makeRotation({ pairs: [{ first: ['Art'], second: ['Craft'] }], days: [] });   // a pair added in the routine settings
  assert.deepEqual(core.subjectParts('Art/Craft', ['A', 'B'], [], '2027-01-03', custom).map(p => p.part), ['Art']);
  assert.deepEqual(core.subjectParts('Art/Craft', ['A', 'B'], [], '2027-01-20', custom).map(p => p.part), ['Craft']);
  assert.equal(core.subjectParts('Library/PS', ['A', 'B'], [], '2027-01-03', custom).length, 2);   // not a pair here: both teach
});

test('rotating pair with two teachers: first teacher runs on days 1-15, second from the 16th; the other is free', () => {
  const run = (subject, d, days) => core.subjectParts(subject, ['A', 'B'], ['aa', 'bb'], d, days && core.makeRotation({ ...core.DEFAULT_ROTATION, days })).map(p => `${p.part}:${p.teacher_ids}`);
  assert.deepEqual(run('Library/PS', '2027-01-03'), ['Library:A']);
  assert.deepEqual(run('Library/PS', '2027-01-17'), ['PS:B']);
  assert.deepEqual(run('P.Edu./CE', '2027-01-03'), ['P.Edu.:A']);
  assert.deepEqual(run('P.Edu./CE', '2027-01-17'), ['CE:B']);
  assert.deepEqual(run('P.Edu./CE', '2027-01-17', [{ from: '2027-01-16', to: '2027-01-18', subject: 'P.Edu.' }]), ['P.Edu.:A']);   // switched for one day
  assert.deepEqual(run('Library/PS', '2027-01-17', [{ from: '2027-01-17', subject: 'Math' }]), ['Math:A,B']);     // any other subject: both teach it
  assert.equal(core.subjectParts('Library/PS', ['A', 'B'], []).length, 2);                         // no date: both parts
  assert.equal(core.subjectParts('Dance/Music', ['A', 'B'], []).length, 2);                        // not a rotating pair
  assert.equal(core.libPsHappens('P.Edu.', '2027-01-20'), false);
  assert.equal(core.libPsHappens('CE', '2027-01-20'), true);
});
