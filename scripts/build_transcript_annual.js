// Builds the "Academic Transcript — Annual" result template and saves it.
// Three blocks on one sheet: Half Yearly, Annual, and Aggregated (their average),
// the way the printed Class Six annual transcript looks. Re-run it any time to
// rebuild the template from scratch (it replaces the one with the same name).
//
// It needs the Annual exams to exist (Exams > Term / Exam Setup): a term called
// "Annual Exam 2026" holding "CT-2 2026" and "Annual 2026". Until then the
// Annual and Aggregated blocks stay empty and the Half Yearly block still prints.
const fs = require('fs');
const root = 'E:/important/vs code/CCPC_ACR/ccpc-teachers';
const env = Object.fromEntries(fs.readFileSync(root + '/.env.local', 'utf8').split(/\r?\n/).filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
// The live portal runs on the self-hosted Supabase; the plain SUPABASE_URL/KEY in .env.local is the old cloud one.
const URL_ = env.SUPABASE_URL_SELFHOSTED || env.SUPABASE_URL, KEY = env.SUPABASE_SERVICE_KEY_SELFHOSTED || env.SUPABASE_SERVICE_KEY;
const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Accept-Profile': 'exam', 'Content-Profile': 'exam', 'Content-Type': 'application/json', Prefer: 'return=representation' };
const req = async (p, m = 'GET', b) => {
  const r = await fetch(URL_ + '/rest/v1/' + p, { method: m, headers: H, ...(b ? { body: JSON.stringify(b) } : {}) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${p} ${r.status} ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
};

const HY_TERM = 'Half Yearly Exam 2026', ANNUAL_TERM = 'Annual Exam 2026';
const t = (id, x, y, w, h, text, style) => ({ id, type: 'text', x, y, w, h, text, style: { size: 8.5, align: 'left', ...(style || {}) } });
const line = (id, x, y, w) => ({ id, type: 'line', x, y, w, h: 0.5, style: { border: 1 } });

// Result blocks. Sources 0,1 = CT-1 + Half Yearly; 2,3 = CT-2 + Annual.
const groups = [
  { label: 'Half Yearly', sources: [0, 1] },
  { label: 'Annual', sources: [2, 3] },
  { label: 'Aggregated', of: [0, 1] },
];

// ── marks table: widths in mm so the totals row below can line up ──
const W = { sub: '', full: '10mm', ct: '9mm', mcq: '8mm', cq: '8mm', pr: '8mm', tot: '9mm', conv: '10mm', tm: '12mm', hi: '12mm', lg: '9mm', gp: '9mm' };
const exam = (g, ctSrc, wrSrc, grp, label) => [
  { label: 'CT', path: `sub.@.src.${ctSrc}.partconv.CT`, group: label, width: W.ct },
  { label: 'MCQ', path: `sub.@.src.${wrSrc}.part.MCQ`, group: label, width: W.mcq },
  { label: 'CQ', path: `sub.@.src.${wrSrc}.part.CQ`, group: label, width: W.cq },
  { label: 'PR', path: `sub.@.src.${wrSrc}.part.Practical`, group: label, width: W.pr },
  { label: 'Total', path: `sub.@.src.${wrSrc}.raw`, group: label, width: W.tot },
  { label: 'Conv.', path: `sub.@.src.${wrSrc}.final`, decimals: 2, group: label, width: W.conv },
  { label: 'Total Marks', path: `sub.@.grp.${grp}.final`, decimals: 2, group: label, width: W.tm },
  { label: 'Highest Marks', path: `sub.@.grp.${grp}.highest`, decimals: 2, group: label, width: W.hi },
  { label: 'Letter Grade', path: `sub.@.grp.${grp}.grade`, group: label, width: W.lg },
  { label: 'Grade Point', path: `sub.@.grp.${grp}.gp`, decimals: 2, group: label, width: W.gp },
];
const agg = label => [
  { label: 'CT', path: 'sub.@.grp.2.partconv.CT', decimals: 2, group: label, width: '10mm' },
  { label: 'MCQ', path: 'sub.@.grp.2.partconv.MCQ', decimals: 2, group: label, width: '10mm' },
  { label: 'CQ', path: 'sub.@.grp.2.partconv.CQ', decimals: 2, group: label, width: '10mm' },
  { label: 'PR', path: 'sub.@.grp.2.partconv.Practical', decimals: 2, group: label, width: '8mm' },
  { label: 'Total', path: 'sub.@.grp.2.final', decimals: 2, group: label, width: '12mm' },
  { label: 'Highest Marks', path: 'sub.@.grp.2.highest', decimals: 2, group: label, width: '12mm' },
  { label: 'Letter Grade', path: 'sub.@.grp.2.grade', group: label, width: '9mm' },
  { label: 'Grade Point', path: 'sub.@.grp.2.gp', decimals: 2, group: label, width: '9mm' },
];
let n = 0;
const marksItems = [
  { label: 'Subjects', path: 'name', align: 'left', width: W.sub },
  { label: 'Full Marks', path: 'sub.@.grp.0.full', decimals: 0, width: W.full },
  ...exam(0, 0, 1, 0, 'Half Yearly Examination - 2026'),
  ...exam(1, 2, 3, 1, 'Annual Examination - 2026'),
  ...agg('Aggregated Result'),
].map(x => ({ id: 'm' + (++n), ...x }));

// x positions (mm) of the "Total Marks" / "Grade Point" columns, for the totals row.
// Table starts at x=10, width 336: subjects take what is left over.
const fixed = 10 + 94 + 94 + 80;              // every fixed column
const subW = 336 - fixed;                      // 58
const hyX = 10 + subW + 10;                    // Half Yearly starts
const anX = hyX + 94, agX = anX + 94;
const tm = (x0) => x0 + 9 + 8 + 8 + 8 + 9 + 10;     // x of Total Marks
const gpx = (x0) => x0 + 94 - 9;                    // x of Grade Point

const box = (id, x, y, w, title, g) => ({ id, type: 'table', x, y, w, h: 38, header: true, style: { size: 8, border: 1 },
  rows: [`${title} | `, `Grade Point Average | {result.grp.${g}.gpa}`, `Letter Grade | {result.grp.${g}.letter_grade}`, `Total Marks with Fraction | {result.grp.${g}.total}`,
    `Merit Position (All Section) | {result.grp.${g}.position} out of {students_count}`, `Merit Position (Section) | {result.grp.${g}.section_position}`].join('\n') });

const student = {
  page: 'Legal', orient: 'landscape',
  blocks: [
    t('h1', 10, 6, 336, 5, 'My Lord! Increase me in Knowledge', { size: 8, align: 'center', italic: true }),
    t('h2', 10, 11, 336, 8, 'Chattogram Cantonment Public College', { size: 18, bold: true, align: 'center' }),
    t('h3', 10, 19.5, 336, 5, 'Academic Transcript', { size: 11, bold: true, align: 'center' }),
    t('h4', 10, 25, 336, 5, 'School Section (Secondary)', { size: 9, align: 'center' }),
    t('s1', 10, 33, 120, 4.5, 'Student Name : {student_name}'),
    t('s2', 10, 37.5, 120, 4.5, 'Student ID : {student_id}'),
    t('s3', 10, 42, 120, 4.5, 'Class Roll : {roll}'),
    t('s4', 10, 46.5, 120, 4.5, 'Previous Result : 0.00'),
    t('s5', 132, 33, 60, 4.5, 'Class : {class}'),
    t('s6', 192, 33, 60, 4.5, 'Group : {group}'),
    t('s7', 132, 37.5, 60, 4.5, 'Section : {section}'),
    t('s8', 192, 37.5, 60, 4.5, 'Shift : {shift}'),
    t('s9', 132, 42, 60, 4.5, 'Session : {session}'),
    t('s10', 192, 42, 60, 4.5, 'Version : {version}'),
    t('s11', 132, 46.5, 60, 4.5, 'Category : {student_category}'),
    t('s12', 192, 46.5, 60, 4.5, 'House : {house}'),
    { id: 'photo', type: 'photo', x: 256, y: 31, w: 24, h: 29, style: { border: 1 } },
    { id: 'gkey', type: 'grades', x: 284, y: 31, w: 62, h: 32, style: { size: 7, border: 1 } },
    { id: 'marks', type: 'marksx', x: 10, y: 64, w: 336, h: 84, items: marksItems, subjects: 'all', style: { size: 7.5, border: 1 } },
    // totals, lined up under each block's Total Marks and Grade Point columns
    t('tot1', 10, 150, 68, 5, 'Total Marks & Total GP', { bold: true }),
    t('tot2', tm(hyX), 150, 12, 5, '{result.grp.0.total}', { bold: true, align: 'center', size: 7.5 }),
    t('tot3', gpx(hyX), 150, 9, 5, '{result.grp.0.gp_total}', { bold: true, align: 'center', size: 7.5 }),
    t('tot4', tm(anX), 150, 12, 5, '{result.grp.1.total}', { bold: true, align: 'center', size: 7.5 }),
    t('tot5', gpx(anX), 150, 9, 5, '{result.grp.1.gp_total}', { bold: true, align: 'center', size: 7.5 }),
    t('tot6', agX + 10 + 10 + 10 + 8, 150, 12, 5, '{result.grp.2.total}', { bold: true, align: 'center', size: 7.5 }),
    t('tot7', agX + 71, 150, 9, 5, '{result.grp.2.gp_total}', { bold: true, align: 'center', size: 7.5 }),
    // one result box per block, then attendance and promotion
    box('bx1', 10, 157, 74, 'Half Yearly Examination - 2026', 0),
    box('bx2', 87, 157, 74, 'Annual Examination - 2026', 1),
    box('bx3', 164, 157, 74, 'Aggregated Result', 2),
    { id: 'att', type: 'table', x: 241, y: 157, w: 105, h: 18, header: true, style: { size: 8, border: 1 },
      rows: ['Attendance | ', 'Present Days | {attendance_present}', 'Working Days | {attendance_days}', 'Present % | {attendance_percent}'].join('\n') },
    { id: 'promo', type: 'table', x: 241, y: 177, w: 105, h: 18, header: true, style: { size: 8, border: 1 },
      rows: ['Promotion Information | ', 'Program/Class | ', 'Section | ', 'Class Roll | ', 'Passed / Passed Under Consideration / Failed | '].join('\n') },
    t('rem1', 10, 197, 336, 4.5, 'Remarks :', { size: 8 }),
    { id: 'rembox', type: 'box', x: 10, y: 201.5, w: 228, h: 8, style: { border: 1 } },
    t('rem2', 12, 203, 224, 5, '{col.k10}', { size: 8 }),
    line('sg1l', 18, 213, 56), t('sg1', 18, 214, 56, 4, 'Class Teacher', { size: 8, align: 'center' }),
    line('sg2l', 104, 213, 56), t('sg2', 104, 214, 56, 4, 'Parents/Guardian', { size: 8, align: 'center' }),
    { id: 'sg3', type: 'signature', x: 190, y: 202, w: 56, h: 18, caption: 'Vice Principal', images: [], rules: [], def: '', style: { size: 8, align: 'center' } },
    { id: 'sg4', type: 'signature', x: 276, y: 202, w: 56, h: 18, caption: 'Principal', images: [], rules: [], def: '', style: { size: 8, align: 'center' } },
  ],
};

const klass = {
  page: 'Legal', orient: 'landscape',
  blocks: [
    t('c1', 10, 8, 336, 7, 'Chattogram Cantonment Public College', { size: 15, bold: true, align: 'center' }),
    t('c2', 10, 15.5, 336, 6, 'Annual Examination 2026 (Aggregated) — {class_name}', { size: 10, align: 'center' }),
    { id: 'c3', type: 'tabulation', x: 10, y: 24, w: 336, h: 182, style: { size: 7, border: 1 } },
  ],
};
const cols = [
  { id: 'k1', kind: 'value', path: 'result.grp.2.position', label: 'Pos', fmt: {} },
  { id: 'k2', kind: 'value', path: 'student.roll', label: 'Roll', fmt: {} },
  { id: 'k3', kind: 'value', path: 'student.student_name', label: 'Name', fmt: { align: 'left' } },
  { id: 'k4', kind: 'block', label: 'Subjects', subjects: 'all', items: [
    { id: 'kb1', kind: 'value', path: 'sub.@.grp.2.final', label: 'Marks', fmt: { decimals: 2 } },
    { id: 'kb2', kind: 'value', path: 'sub.@.grp.2.grade', label: 'Grade', fmt: {} },
  ], fmt: {} },
  { id: 'k5', kind: 'value', path: 'result.grp.2.total', label: 'Total', fmt: { bold: true, decimals: 2 } },
  { id: 'k6', kind: 'value', path: 'result.grp.2.gp_total', label: 'Total GP', fmt: { decimals: 2 } },
  { id: 'k7', kind: 'value', path: 'result.grp.2.gpa', label: 'GPA', fmt: { bold: true, decimals: 2 } },
  { id: 'k8', kind: 'value', path: 'result.grp.2.letter_grade', label: 'Grade', fmt: {} },
  { id: 'k9', kind: 'value', path: 'result.grp.2.pass', label: 'Result', fmt: {} },
  { id: 'k10', kind: 'virtual', label: 'Remarks', fmt: { visible: false }, vf: { mode: 'rules', rules: [
    { path: 'result.grp.2.pass', op: '==', value: 'Fail', then: 'Must Improve' },
    { path: 'result.grp.2.gpa', op: '>=', value: '5', then: 'Outstanding' },
    { path: 'result.grp.2.gpa', op: '>=', value: '4', then: 'Very Good' },
    { path: 'result.grp.2.gpa', op: '>=', value: '3.5', then: 'Good' },
    { path: 'result.grp.2.gpa', op: '>=', value: '3', then: 'Fair' },
  ], else: 'Need Improvement' } },
];

(async () => {
  const terms = await req('exam_terms?select=id,name');
  const hy = terms.find(x => x.name === HY_TERM), an = terms.find(x => x.name === ANNUAL_TERM);
  if (!hy) throw new Error(`Term "${HY_TERM}" not found`);
  if (!an) console.log(`Note: term "${ANNUAL_TERM}" does not exist yet — the Annual and Aggregated blocks stay empty until it does. Re-run this script afterwards.`);
  const sources = [
    { term_id: hy.id, exam_name: 'CT-1 2026', share: 0 }, { term_id: hy.id, exam_name: 'Half Yearly 2026', share: 0 },
    ...(an ? [{ term_id: an.id, exam_name: 'CT-2 2026', share: 0 }, { term_id: an.id, exam_name: 'Annual 2026', share: 0 }] : []),
  ];
  const patterns = await req('class_patterns?select=id,name,class_name,display_name,section,session');
  const school = ['Six', 'Seven', 'Eight', 'Nine', 'Ten'];
  const classes = patterns.filter(p => school.includes(p.class_name) && !p.section && !p.session).map(p => p.id);
  const config = {
    sources, method: 'sum', out_of: '', pass_rule: 'combined',
    attendance: { from: '2026-01-01', to: '2026-12-31' },
    gpa_pair_papers: true, gpa_skip_empty: true,
    gpa_exclude_names: ['Arts & Crafts', 'Arts and Crafts'],   // has marks and a grade, but is not in the total or the GPA
    groups, classes, cols,
    population: { filters: [], match: 'all', sort: [{ path: 'student.roll', dir: 'asc' }], limit: '' },
    layout: { student, class: klass },
  };
  const name = 'Academic Transcript — Annual';
  const existing = await req(`result_templates?name=eq.${encodeURIComponent(name)}&select=id`);
  const row = { name, config, updated_at: new Date().toISOString() };
  const saved = existing.length ? await req(`result_templates?id=eq.${existing[0].id}`, 'PATCH', row) : await req('result_templates', 'POST', row);
  console.log('template saved:', saved[0].id, '| classes:', classes.length, '| sources:', sources.length, '| marks columns:', marksItems.length);
})().catch(e => console.log('STOPPED:', e.message));
