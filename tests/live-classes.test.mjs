import test from 'node:test';
import assert from 'node:assert/strict';
import { studentFilter, classCounts, dayPlan, applyPunches, pairAll, deviceRooms } from '../lib/live-classes.mjs';
const pairTaps = (taps, anyElse, begun) => pairAll(taps, { anyElse, begun });
import { periodRange } from '../lib/period-times.mjs';

test('routine class names are read as student classes', () => {
  assert.deepEqual(studentFilter('IX-BS-EV'), { cls: 'Nine', section: 'BS-E', group: '', year: 'IX' });
  assert.deepEqual(studentFilter('NUR.-A').cls, 'Nursery');
  assert.deepEqual(studentFilter('XI-Sc-B'), { cls: 'Eleven', section: 'B', group: 'Science', year: 'XI' });
  assert.equal(studentFilter('One-A').cls, 'One');
  assert.equal(studentFilter('BBA-1'), null);
});

test('first and second year college use different sessions', () => {
  const r = (session, total) => ({ class: 'Eleven', section: 'A', grp: 'Science', session, total, present: 1, passed_out: 0 });
  const rows = [r('2025-2026', 90), r('2026-2027', 100)];
  assert.equal(classCounts(rows, studentFilter('XI-Sc-A')).total, 100);
  assert.equal(classCounts(rows, studentFilter('XII-Sc-A')).total, 90);
});

test('afternoon period times and the winter table', () => {
  assert.deepEqual(periodRange('school', '7th', 'winter', '2026-12-01'), { start: 795, end: 840 });
  assert.equal(periodRange('school', '1st', null, '2026-07-01').start, 465);
  assert.equal(periodRange('college', '1st', 'winter', '2026-12-01').start, 465);
});

const slot = (period_label, sn) => ({ class_name: 'VI-A', section: 'school', period_label, teacher_shortnames: [sn], subject: 'Math' });
const ctx = { season: 'summer', date: '2026-07-01' };

test('a covering teacher is expected instead; uncovered leave is shown', () => {
  const [c] = dayPlan({
    slots: [slot('2nd', 'BBB'), slot('1st', 'AAA')],
    adjustments: [{ absent_teacher_shortname: 'aaa', period_label: '1st', substitute_teacher_shortname: 'CCC' }],
    absences: [{ teacher_shortname: 'BBB', periods: ['2nd'] }],
  });
  assert.deepEqual(c.periods[0].teachers, [{ shortname: 'CCC', for: 'AAA' }]);
  assert.equal(c.periods[1].uncovered, true);
});

test('late after 15 minutes, missing without a tap, open punch closes at 45', () => {
  const classes = dayPlan({ slots: [slot('1st', 'AAA'), slot('2nd', 'BBB'), slot('3rd', 'CCC')] });
  const extra = applyPunches(classes, [{ shortname: 'aaa', at: 481, device: 'd1' }, { shortname: 'ZZZ', at: 600, device: 'd1' }, { shortname: 'ZZZ', at: 610, device: 'd1' }], { ...ctx, now: 530 });
  const [a, b, c] = classes[0].periods.map(p => p.teachers[0]);
  assert.deepEqual([a.state, a.out, a.auto], ['late', 526, true]);
  assert.equal(b.state, 'missing');
  assert.equal(c.state, 'upcoming');
  assert.equal(extra.length, 1);
});

test('one punch covers every class of a combined period', () => {
  const classes = dayPlan({ slots: [slot('1st', 'AAA'), { ...slot('1st', 'AAA'), class_name: 'VI-B' }] });
  const extra = applyPunches(classes, [{ shortname: 'AAA', at: 466, device: 'd1' }, { shortname: 'AAA', at: 505, device: 'd2' }], { ...ctx, now: 520 });
  assert.deepEqual(classes.map(c => c.periods[0].teachers[0].state), ['ok', 'ok']);
  assert.deepEqual(classes[0].periods[0].teachers[0].combined, ['VI-B']);
  assert.equal(extra.length, 0);
});

test('a tap on another device closes the class before it', () => {
  const t = (at, device) => ({ shortname: 'A', at, device });
  const out = pairTaps([t(465, 'd1'), t(466, 'd1'), t(500, 'd2'), t(530, 'd2'), t(531, 'd2'), t(600, 'd3'), t(700, 'd3')]);
  assert.deepEqual(out.map(p => [p.in, p.out, !!p.moved, !!p.auto]), [
    [465, 500, true, false], [500, 530, false, false], [600, 645, false, true], [700, null, false, false],
  ]);
});

test('after a combined class, a tap in the next room is the next class; a teacher without a card is not "missing"', () => {
  const both = { ...slot('1st', 'AAA'), class_name: 'VI-B' };
  const classes = dayPlan({ slots: [slot('1st', 'AAA'), both, { ...slot('2nd', 'AAA'), class_name: 'VI-C' }, { ...slot('1st', 'NEW'), class_name: 'VI-D' }] });
  applyPunches(classes, [{ shortname: 'AAA', at: 466, device: 'd1' }, { shortname: 'AAA', at: 512, device: 'd2' }], { ...ctx, now: 540, carded: new Set(['AAA']) });
  const t = name => classes.find(c => c.name === name).periods[0].teachers[0];
  assert.deepEqual([t('VI-A').out, t('VI-A').moved, t('VI-C').in, t('VI-C').state], [511, false, 512, 'ok']);
  assert.equal(t('VI-D').state, 'nocard');
});

test('a tap just after the auto close is a late exit, unless it starts the next period', () => {
  const tap = (at, device = 'd1') => ({ shortname: 'AAA', at, device });
  assert.deepEqual(pairTaps([tap(466), tap(515)]).map(p => [p.in, p.out, p.auto]), [[466, 511, true]]);
  assert.deepEqual(pairTaps([tap(466), tap(515)], undefined, () => true).map(p => p.in), [466, 515]);
  assert.deepEqual(pairTaps([tap(466), tap(512, 'd2')]).map(p => p.in), [466, 512]);
});

const rooms = deviceRooms([
  { device_hash: 'x-d', assigned_class: 'Ten', assigned_section: 'D' },
  { device_hash: 'nur', assigned_class: 'Nursery', assigned_section: 'A', assigned_extra_classes: 'Nursery-B--' },
]);
const roomNames = (hash, at) => rooms(hash, at).map(k => ({ 'Ten-D': 'X-D', 'Nursery-A': 'NUR.-A', 'Nursery-B': 'NUR.-B' })[k]);
const cls = (name, ...list) => ({ name, section: 'school', periods: list });
const per = (period, ...who) => ({ period, subject: 'Math', teachers: who.map(shortname => ({ shortname })) });
const at = (shortname, at, device = 'x-d') => ({ shortname, at, device });

test('the next teacher punching in on a class closes the one still in', () => {
  const classes = [cls('X-D', per('5th', 'MRM'), per('6th', 'MRI'))];
  applyPunches(classes, [at('MRM', 690), at('MRI', 730)], { ...ctx, now: 732, rooms: roomNames });
  const [mrm, mri] = classes[0].periods.map(p => p.teachers[0]);
  assert.deepEqual([mrm.out, mrm.replacedBy, mri.in, mri.out], [730, 'MRI', 730, null]);
  assert.deepEqual(classes[0].active.map(x => x.shortname), ['MRI']);
  // MRM's own exit tap a moment later does not push MRI out
  const again = pairAll([at('MRM', 690), at('MRI', 730), at('MRM', 733)]);
  assert.deepEqual(again.map(p => [p.shortname, p.out]), [['MRM', 730], ['MRI', null]]);
});

test('two teachers of the same period, and two classes on one device, stay open', () => {
  const together = [cls('X-D', per('5th', 'AAA', 'BBB'))];
  applyPunches(together, [at('AAA', 690), at('BBB', 692)], { ...ctx, now: 700, rooms: roomNames });
  assert.deepEqual(together[0].active.map(x => x.shortname), ['AAA', 'BBB']);
  const two = [cls('NUR.-A', per('5th', 'AAA')), cls('NUR.-B', per('5th', 'BBB'))];
  applyPunches(two, [at('AAA', 690, 'nur'), at('BBB', 692, 'nur')], { ...ctx, now: 700, rooms: roomNames });
  assert.deepEqual(two.map(c => c.active.map(x => x.shortname)), [['AAA'], ['BBB']]);
});

test('a teacher outside the routine shows on the class of the device', () => {
  const classes = [cls('X-D', per('5th', 'MRM'))];
  applyPunches(classes, [at('ZZZ', 690)], { ...ctx, now: 700, rooms: roomNames });
  assert.deepEqual(classes[0].active.map(x => x.shortname), ['ZZZ']);
});

test('a class with no punch-in for more than 55 minutes is flagged, a break restarts the clock', () => {
  const day = () => [cls('X-D', per('1st', 'MRM'), per('2nd', 'MRI'), per('3rd', 'AAA'))];
  const run = (taps, now, extra) => { const c = day(); applyPunches(c, taps, { ...ctx, now, rooms: roomNames, ...extra }); return c[0].vacant; };
  assert.equal(run([], 465 + 55), 0);
  assert.equal(run([], 465 + 56), 56);
  assert.equal(run([at('MRM', 466)], 466 + 55), 0);
  assert.equal(run([at('MRM', 466)], 466 + 56), 56);
  assert.equal(run([], 465 + 56, { carded: new Set() }), 0);
  const college = [{ name: 'XI-Sc-A', section: 'college', periods: [per('3rd', 'AAA'), per('4th/senior tiffin', 'BBB')] }];
  applyPunches(college, [], { ...ctx, now: 640 });
  assert.equal(college[0].vacant, 0);
});
