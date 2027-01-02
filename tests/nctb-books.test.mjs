import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, yearPages, classPages, booksOf, choose, bookUrl, isNctb } from '../lib/nctb-books.mjs';

const D = id => `https://drive.google.com/file/d/${id.padEnd(12, 'x')}/view`;
const a = (url, words) => `<a href="${url}">${words}</a>`;
const P = id => `/pages/static-pages/${id}`;
const row = (...c) => `<tr>${c.map(x => `<td>${x}</td>`).join('')}</tr>`;
const wrap = (title, html) => `<title>${title} | পাতা</title><rt-renderer>${html}</rt-renderer>`;
const five = (n, list) => wrap('', `<table>${row('ক্রমিক', 'বাংলা', 'ডাউনলোড', 'ইংরেজি', 'ডাউনলোড')}${list.map((b, i) => row('১২৩৪৫৬৭৮৯'[i], b[0], a(D(b[1]), 'লিংক-১'), b[2] || b[0], b[3] ? a(D(b[3]), 'লিংক-১') : '')).join('')}</table>`);

function site({ year = '২০২৮', hsc = true, six } = {}) {
  const home = `<ul><li>${a(P('y28'), `${year} শিক্ষাবর্ষের সকল স্তরের পাঠ্যপুস্তক`)}</li><li>${a(P('y27'), '২০২৭ শিক্ষাবর্ষের সকল স্তরের পাঠ্যপুস্তক')}</li></ul>`;
  const second = (own, hs) => wrap(`${own} শিক্ষাবর্ষের মাধ্যমিক স্তর`, `<table>${row('মাধ্যমিক স্তর', 'দাখিল স্তর', 'উচ্চ মাধ্যমিক স্তর')}
    <tr><td>${a(P('six'), '৬ষ্ঠ শ্রেণি')}</td><td>${a(P('dakhil'), '৬ষ্ঠ শ্রেণি')}</td><td rowspan="2">${hs}</td></tr>${row(a(P('nine'), '৯ম-১০ম শ্রেণি'), a(P('dakhil'), '৯ম শ্রেণি'))}</table>`);
  const pages = {
    '/': home,
    [P('y28')]: wrap(`${year} শিক্ষাবর্ষের পাঠ্যপুস্তকের তালিকা`, `<table>${row(a(P('s28'), 'মাধ্যমিক ও উচ্চ মাধ্যমিক স্তর'))}</table>`),
    [P('y27')]: wrap('২০২৭ শিক্ষাবর্ষের পাঠ্যপুস্তকের তালিকা', `<table>${row(a(P('s27'), 'মাধ্যমিক ও উচ্চ মাধ্যমিক স্তর'))}</table>`),
    [P('s28')]: second(year, hsc ? `<p>${a(P('h28'), '<b>উচ্চ মাধ্যমিক</b>')}<b> (২০২৭-২৮ শিক্ষাবর্ষ)</b></p>` : 'উচ্চ মাধ্যমিক (২০২৭-২৮ শিক্ষাবর্ষ)'),
    [P('s27')]: second('২০২৭', `<p>${a(P('h27'), 'উচ্চ মাধ্যমিক (২০২৬-২৭ শিক্ষাবর্ষ)')}</p>`),
    [P('six')]: six || five(6, [['চারুপাঠ', 'charu', null, 'charu'], ['গণিত', 'math-bn', 'Mathematics', 'math-en'], ['নতুন বই', 'new-bn', 'New <b>Book</b>', 'new-en']]),
    [P('nine')]: five(9, [['পদার্থবিজ্ঞান', 'phy-bn', 'Physics', 'phy-en']]),
    [P('dakhil')]: five(6, [['দাখিল বই', 'wrong', null, 'wrong']]),
    [P('h28')]: wrap('', `<table>${row('১', 'সাহিত্যপাঠ', a(D('sp28'), 'লিংক'))}${row('২', 'তথ্য ও যোগাযোগ প্রযুক্তি', a(D('ict28'), 'লিংক'))}${row('৩', 'তথ্য ও যোগাযোগ প্রযুক্তি (ইংলিশ ভার্সন)', a(D('ict28e'), 'লিংক'))}</table>`),
    [P('h27')]: wrap('', `<table>${row('১', 'সাহিত্যপাঠ', a(D('sp27'), 'লিংক'))}</table>`),
  };
  return async url => { const html = pages[new URL(url).pathname]; if (!html) throw new Error('404 ' + url); return html; };
}
const current = () => ({ year: 2027, source_url: 'https://nctb.gov.bd' + P('y27'), sessions: { Eleven: '2026-27', Twelve: '2025-26' }, books: {
  One: [['Bangla', D('one')]], Six: [['Bangla (Charupath)', D('old')], ['Mathematics', D('oldm'), D('oldme')], ['Work and Life', D('wl')]],
  'Nine-Ten': [['Physics', D('oldp'), D('oldpe')]], Eleven: [['Bangla Shahittopath', D('sp27old')]], Twelve: [['Bangla Shahittopath', D('sp26')]] } });
const file = async u => `${/d\/([\w-]+?)x*\//.exec(u)[1]}.pdf`;

test('one press: finds the new year, reads the general classes, moves the college sessions on', async () => {
  const r = await collect({ current: current(), page: site(), file });
  assert.equal(r.year, 2028);
  assert.deepEqual(r.books.Six, [['Bangla (Charupath)', D('charu')], ['Mathematics', D('math-bn'), D('math-en')], ['New Book', D('new-bn'), D('new-en')]]);
  assert.deepEqual(r.books['Nine-Ten'], [['Physics', D('phy-bn'), D('phy-en')]]);
  assert.deepEqual(r.sessions, { Eleven: '2027-28', Twelve: '2026-27' });
  assert.deepEqual(r.books.Eleven, [['Bangla Shahittopath', D('sp28')], ['Information and Communication Technology', D('ict28'), D('ict28e')]]);
  assert.deepEqual(r.books.Twelve, [['Bangla Shahittopath', D('sp27')]]);
  assert.deepEqual(r.books.One, current().books.One); // not on the page: stays
  assert.deepEqual(r.report.kept, ['One']);
  assert.deepEqual(r.report.removed, ['Class Six: Work and Life']);
  assert.ok(!JSON.stringify(r.books).includes('wrong')); // the madrasah column is not ours
});
test('higher secondary without a link yet: Class Eleven keeps its books and says which session they are', async () => {
  const r = await collect({ current: current(), page: site({ hsc: false }), file });
  assert.deepEqual(r.books.Twelve, [['Bangla Shahittopath', D('sp27')]]);
  assert.deepEqual(r.books.Eleven, current().books.Eleven);
  assert.equal(r.sessions.Eleven, '2026-27');
});
test('a link that does not open keeps the earlier one and is reported', async () => {
  const r = await collect({ current: current(), page: site(), file: async u => (u.includes('math-') ? null : file(u)) });
  assert.deepEqual(r.books.Six[1], ['Mathematics', D('oldm'), D('oldme')]);
  assert.deepEqual(r.report.broken, ['Class Six: Mathematics']);
});
test('a page read badly does not empty a class', async () => {
  const r = await collect({ current: current(), page: site({ six: five(6, [['চারুপাঠ', 'charu']]) }), file });
  assert.deepEqual(r.books.Six, current().books.Six);
  assert.ok(r.report.kept.includes('Six'));
});
test('refuses an older list, other websites and a site that is down', async () => {
  await assert.rejects(collect({ current: { ...current(), year: 2030 }, link: 'https://nctb.gov.bd' + P('y27'), page: site(), file }), /2027 list/);
  await assert.rejects(collect({ current: current(), link: 'https://example.com/a', page: site(), file }), /nctb\.gov\.bd/);
  await assert.rejects(collect({ current: current(), page: async () => { throw new Error('down'); }, file }), /did not open/);
});
test('swapped files are put right by their names', () => {
  const f = new Map([[D('g1'), '2. PDF Math G_1.pdf'], [D('g2'), 'G1_M_EV_All.pdf'], ['https://drive.egovcloud.gov.bd/s/1', '2. PDF Math G_1.pdf']]);
  assert.deepEqual(choose({ title: 'প্রাথমিক গণিত', bn: [D('g1'), D('g2')], en: ['https://drive.egovcloud.gov.bd/s/1', D('g2')] }, f), { bn: D('g1'), en: D('g2') });
});
test('both versions with the same file name are still two books', () => {
  const f = new Map([[D('b1'), 'Math_compressed.pdf'], [D('e1'), 'Math_compressed.pdf']]);
  assert.deepEqual(choose({ title: 'গণিত', bn: [D('b1')], en: [D('e1')] }, f), { bn: D('b1'), en: D('e1') });
  assert.deepEqual(choose({ title: 'চারুপাঠ', bn: [D('b1')], en: [D('b1')] }, f), { bn: D('b1'), en: null });
});
test('only NCTB pages and NCTB book addresses are accepted', () => {
  for (const u of ['http://nctb.gov.bd/', 'https://nctb.gov.bd.evil.com/', 'https://nctb.gov.bd@evil.com/', 'https://127.0.0.1/']) assert.equal(isNctb(u), false, u);
  for (const u of ['javascript:alert(1)', 'https://evil.com/file/d/123456789012/view', "https://x.gov.bd/'onclick=", 'https://10.0.0.1/a']) assert.equal(bookUrl(u), null, u);
  assert.equal(yearPages('').length + booksOf('').length + Object.keys(classPages('').pages).length, 0);
});
