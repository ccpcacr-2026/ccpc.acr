// Reads the year's textbook list from nctb.gov.bd, opens every link, and makes the portal's book list from it.
// collect() is the whole job; the route (app/api/nctb-books) saves its result. Nothing here writes to the database.
//   books: { 'Six': [[name, bangla url, english url?], ...], ... }   sessions: { Eleven: '2026-27', Twelve: '2025-26' }
import https from 'node:https';
import http from 'node:http';
import tls from 'node:tls';

export const CLASSES = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine-Ten', 'Eleven', 'Twelve'];
const HOME = 'https://nctb.gov.bd/';
const BY_NUMBER = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine-Ten'];

// Our names for NCTB's Bangla titles. Saved lesson plans use these names, so keep them.
const NAMES = {
  'আমার বাংলা বই': 'Bangla', 'প্রাথমিক গণিত': 'Mathematics', 'প্রাথমিক বিজ্ঞান': 'Science', 'গণিত': 'Mathematics', 'বিজ্ঞান': 'Science',
  'বাংলাদেশ ও বিশ্বপরিচয়': 'Bangladesh and Global Studies', 'ইসলাম শিক্ষা': 'Islamic Studies', 'হিন্দুধর্ম শিক্ষা': 'Hindu Religion',
  'বৌদ্ধধর্ম শিক্ষা': 'Buddhist Religion', 'খ্রিষ্টধর্ম শিক্ষা': 'Christian Religion', 'খ্রীষ্টধর্ম শিক্ষা': 'Christian Religion', 'খ্রিস্টধর্ম শিক্ষা': 'Christian Religion',
  'খেলাধুলা': 'Sports', 'বাংলাদেশের সংস্কৃতি': 'Culture of Bangladesh', 'চারুপাঠ': 'Bangla (Charupath)', 'সপ্তবর্ণা': 'Bangla (Saptaborna)',
  'সাহিত্য-কণিকা': 'Bangla Shahitto Konika', 'আনন্দপাঠ': 'Bangla Anondo Path', 'বাংলা ব্যাকরণ ও নির্মিতি': 'Bangla Byakoron',
  'বাংলা ভাষার ব্যাকরণ ও নির্মিতি': 'Bangla Byakoron', 'English for Today': 'English for Today', 'English Grammar and Composition': 'English Grammar and Composition',
  'তথ্য ও যোগাযোগ প্রযুক্তি': 'Information and Communication Technology', 'শারীরিক শিক্ষা ও স্বাস্থ্য': 'Physical Education', 'কর্ম ও জীবনমুখী শিক্ষা': 'Work and Life',
  'কৃষিশিক্ষা': 'Agriculture Studies', 'গার্হস্থ্যবিজ্ঞান': 'Home Science', 'চারু ও কারুকলা': 'Arts and Crafts', 'সচিত্র আরবি পাঠ': 'Arabic Studies', 'সহজ আরবি পাঠ': 'Arabic Studies',
  'সংস্কৃত': 'Songskrito', 'পালি': 'Pali', 'সংগীত': 'Songit', 'আমার কারিগরি শিক্ষা': 'My Technical Education', 'লার্নিং উইথ হ্যাপিনেস': 'Learning with Happiness',
  'বাংলা সাহিত্য': 'Bangla Shahitto', 'বাংলা সহপাঠ': 'Bangla Shohopath', 'পদার্থবিজ্ঞান': 'Physics', 'রসায়ন': 'Chemistry', 'জীববিজ্ঞান': 'Biology', 'উচ্চতর গণিত': 'Higher Mathematics',
  'ভূগোল ও পরিবেশ': 'Geography and Environment', 'অর্থনীতি': 'Economics', 'পৌরনীতি ও নাগরিকতা': 'Civics and Citizenship', 'হিসাববিজ্ঞান': 'Accounting',
  'ফিন্যান্স ও ব্যাংকিং': 'Finance and Banking', 'ব্যবসায় উদ্যোগ': 'Business Entrepreneurship', 'ক্যারিয়ার শিক্ষা': 'Career Education',
  'বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা': 'History of Bangladesh and World Civilization', 'শারীরিক শিক্ষা, স্বাস্থ্যবিজ্ঞান ও খেলাধুলা': 'Physical Education, Health Science and Sports',
  'আরবি': 'Arabic', 'সাহিত্যপাঠ': 'Bangla Shahittopath', 'সহপাঠ': 'Bangla Shohopath',
};
const nameKey = s => String(s || '').normalize('NFC').replace(/[\s\-–—]+/g, '').toLowerCase();
const KNOWN = new Map(Object.entries(NAMES).map(([k, v]) => [nameKey(k), v]));
// A name goes into pages and buttons: no characters that could be read as code.
const plain = s => String(s || '').normalize('NFC').replace(/[<>"'`&\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90);

const digits = s => String(s || '').replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));
const entities = s => s.replace(/&#x([\da-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = h => entities(h.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const attr = (tag, name) => { const m = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag); return m ? entities(m[1]) : ''; };
const warn = message => Object.assign(new Error(message), { friendly: true });

/** The links of a piece of a page, one per address, with all the words that belong to it. */
export function linksOf(html, base = HOME) {
  const found = new Map();
  for (const m of html.matchAll(/(<a\s[^>]*>)([\s\S]*?)<\/a>((?:(?!<a\s|<\/p>|<\/td>|<\/li>)[\s\S]){0,300})/gi)) {
    let url; try { url = new URL(attr(m[1], 'href'), base).href; } catch { continue; }
    found.set(url, `${found.get(url) || ''} ${text(m[2] + ' ' + m[3])}`.trim());
  }
  return [...found].map(([url, words]) => ({ url, words }));
}

/** Tables as grids of cells; a cell that spans rows or columns stands in every place it covers. */
export function tablesOf(html) {
  return [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map(t => {
    const grid = [];
    [...t[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)].forEach((tr, r) => {
      grid[r] ||= [];
      let c = 0;
      for (const td of tr[0].matchAll(/(<t[dh]\b[^>]*>)([\s\S]*?)<\/t[dh]>/gi)) {
        while (grid[r][c]) c++;
        const cell = { html: td[2], text: text(td[2]) };
        const rows = Math.min(40, +attr(td[1], 'rowspan') || 1), cols = Math.min(20, +attr(td[1], 'colspan') || 1);
        for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) (grid[r + i] ||= [])[c + j] = cell;
        c += cols;
      }
    });
    return grid;
  });
}
const body = html => { const i = html.indexOf('<rt-renderer'), j = html.indexOf('</rt-renderer>', i); return i >= 0 && j > i ? html.slice(i, j) : html; };

/** "২০২৭ শিক্ষাবর্ষের ..." pages in the site's menu: [{ year, url }], newest first. */
export const yearPages = html => linksOf(html).map(l => ({ url: l.url, year: +(/^(20\d\d) শিক্ষাবর্ষের (?:সকল স্তরের )?পাঠ্যপুস্তক/.exec(digits(l.words.normalize('NFC')))?.[1] || 0) }))
  .filter(p => p.year && isNctb(p.url)).sort((a, b) => b.year - a.year);
export const isNctb = url => { try { const u = new URL(url); return u.protocol === 'https:' && /^(www\.)?nctb\.gov\.bd$/.test(u.hostname) && !u.port; } catch { return false; } };
export const yearOf = html => +(/<title>\s*(20\d\d) শিক্ষাবর্ষের/.exec(digits(html.normalize('NFC')))?.[1] || 0);

/** The class pages of the general school column, and the higher secondary pages by session ("2026-27"). */
export function classPages(html) {
  const pages = {}, sessions = {};
  for (const grid of tablesOf(body(html))) {
    const head = (grid[0] || []).map(c => (c ? c.text.normalize('NFC') : ''));
    const school = head.findIndex(h => /^(প্রাথমিক|মাধ্যমিক)( স্তর)?$/.test(h)), higher = head.findIndex(h => /^উচ্চ মাধ্যমিক/.test(h));
    for (const row of grid.slice(1)) {
      if (school >= 0 && row[school]) for (const l of linksOf(row[school].html)) {
        const n = +(/^(\d+)/.exec(digits(l.words))?.[1] || 0);
        if (BY_NUMBER[n] && isNctb(l.url)) pages[BY_NUMBER[n]] ||= l.url;
      }
      if (higher >= 0 && row[higher]) for (const l of linksOf(row[higher].html)) {
        const s = /(20\d\d)\s*[-–]\s*(?:20)?(\d\d)/.exec(digits(l.words));
        if (s && isNctb(l.url)) sessions[`${s[1]}-${s[2]}`] ||= l.url;
      }
    }
  }
  return { pages, sessions };
}

/** A book link we are willing to show: NCTB's Google Drive files, or a government address. */
export function bookUrl(url) {
  let u; try { u = new URL(url); } catch { return null; }
  const drive = u.hostname === 'drive.google.com' && /^\/file\/d\/([\w-]{10,})/.exec(u.pathname);
  if (drive) return `https://drive.google.com/file/d/${drive[1]}/view`;
  return u.protocol === 'https:' && /(^|\.)gov\.bd$/.test(u.hostname) && !u.port && /^[\w\-./?=%]+$/.test(u.pathname + u.search) ? u.origin + u.pathname + u.search : null;
}

/** The rows of a class page: [{ title, other, bn: [urls], en: [urls] }]. */
export function booksOf(html) {
  const out = [];
  for (const grid of tablesOf(body(html))) for (const row of grid) {
    if (row.length < 3 || !/^\d/.test(digits(row[0]?.text))) continue;
    const urls = cell => (cell ? [...new Set(linksOf(cell.html).map(l => bookUrl(l.url)).filter(Boolean))] : []);
    const title = row[1].text, ev = /\(?\s*(ইংলিশ|ইংরেজি) ভার্সন\s*\)?/;
    if (row.length < 5 && ev.test(title.normalize('NFC'))) { // higher secondary: the English version is a row of its own
      const base = nameKey(title.normalize('NFC').replace(ev, '')), first = out.find(b => nameKey(b.title) === base);
      if (first) { first.en = urls(row[2]); continue; }
    }
    out.push({ title, other: row[3]?.text || '', bn: urls(row[2]), en: urls(row[4]) });
  }
  return out;
}
const nameOf = b => KNOWN.get(nameKey(b.title)) || (/^[\x20-\x7e]+$/.test(b.other) ? plain(b.other) : plain(b.title));

const isEnglish = file => /(^|[^a-z])(ev|eng)([^a-z]|$)|english version/i.test(file);
const drive = url => url.includes('drive.google.com');
/**
 * One book's links from what was found behind them. files: url -> file name, or null if the link did not open.
 * NCTB sometimes puts the Bangla file in the English column (or the other way round); the file names show it.
 */
export function choose(book, files) {
  const opens = list => list.filter(u => files.get(u)).sort((a, b) => drive(b) - drive(a));
  const bnAll = opens(book.bn), enAll = opens(book.en);
  const split = enAll.some(u => isEnglish(files.get(u))) && !/^[\x20-\x7e]+$/.test(book.title);
  const bn = (split && bnAll.find(u => !isEnglish(files.get(u)))) || bnAll[0] || null;
  // Two versions may well have the same file name, so only the address tells them apart.
  const marked = opens([...new Set([...book.en, ...book.bn])]).find(u => u !== bn && isEnglish(files.get(u)));
  const en = bn ? (split && marked) || enAll.find(u => !book.bn.includes(u)) || null : enAll[0] || null;
  return { bn: bn || null, en };
}

// ── The network ─────────────────────────────────────────────────────────────
// nctb.gov.bd leaves out the middle certificate of its chain. We fetch that one from the address its own
// certificate names and then verify the site in full, as a browser does; checking is never switched off for a page.
const CA_HOSTS = /(^|\.)(sectigo\.com|usertrust\.com|comodoca\.com|digicert\.com|lencr\.org|globalsign\.com|pki\.goog|godaddy\.com|amazontrust\.com|entrust\.net|identrust\.com)$/;
let middle = []; // extra certificates, PEM
function fetchMiddle(host) {
  return new Promise((resolve, reject) => {
    const s = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: 15000 }, () => {
      const cert = s.getPeerCertificate(); s.destroy(); // only the issuer's address is read here, no page
      const from = cert?.infoAccess?.['CA Issuers - URI']?.[0];
      let u; try { u = new URL(from); } catch { return reject(new Error('no issuer address')); }
      if (u.protocol !== 'http:' || !CA_HOSTS.test(u.hostname)) return reject(new Error('unknown certificate issuer'));
      http.get(u, { timeout: 15000 }, r => {
        const parts = []; let size = 0;
        r.on('data', d => { size += d.length; if (size > 20000) r.destroy(new Error('too large')); else parts.push(d); });
        r.on('error', reject);
        r.on('end', () => {
          const raw = Buffer.concat(parts);
          resolve(raw.includes('BEGIN CERTIFICATE') ? raw.toString() : `-----BEGIN CERTIFICATE-----\n${raw.toString('base64').replace(/(.{64})/g, '$1\n').trim()}\n-----END CERTIFICATE-----\n`);
        });
      }).on('error', reject).on('timeout', function () { this.destroy(new Error('timeout')); });
    });
    s.on('error', reject).on('timeout', () => s.destroy(new Error('timeout')));
  });
}
function getOnce(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 30000, ca: middle.length ? [...tls.rootCertificates, ...middle] : undefined, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'text/html' } }, r => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) { r.resume(); return resolve({ to: new URL(r.headers.location, url).href }); }
      if (r.statusCode !== 200) { r.resume(); return reject(new Error(`answered ${r.statusCode}`)); }
      const parts = []; let size = 0;
      r.on('data', d => { size += d.length; if (size > 3e6) r.destroy(new Error('too large')); else parts.push(d); });
      r.on('error', reject);
      r.on('end', () => resolve({ html: Buffer.concat(parts).toString('utf8') }));
    });
    req.on('error', reject).on('timeout', () => req.destroy(new Error('timeout')));
  });
}
/** A page of nctb.gov.bd as text. */
export async function nctbPage(url) {
  for (let hop = 0, fixed = false, tries = 0; hop < 6;) {
    if (!isNctb(url)) throw new Error('left nctb.gov.bd');
    try {
      const got = await getOnce(url);
      if (got.html !== undefined) return got.html;
      url = got.to; hop++;
    } catch (e) {
      if (/UNABLE_TO_(VERIFY_LEAF_SIGNATURE|GET_ISSUER_CERT)/.test(e.code || '') && !fixed) { middle = [await fetchMiddle(new URL(url).hostname)]; fixed = true; continue; }
      if (++tries > 2) throw e;
      await new Promise(r => setTimeout(r, 800 * tries));
    }
  }
  throw new Error('too many redirects');
}
/** The file name behind a book link, or null if it does not open. */
export async function fileName(url) {
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(25000) });
      if (r.status === 404 || r.status === 403 || r.status === 410) return null;
      if (!r.ok) throw new Error(String(r.status));
      const html = await r.text();
      const m = drive(url) ? /<meta property="og:title" content="([^"]+)"/.exec(html) : /name="filename" value="([^"]+)"/.exec(html) || /data-filename="([^"]+)"/.exec(html);
      return m ? entities(m[1]).trim() : null;
    } catch { await new Promise(r => setTimeout(r, 700)); }
  }
  return null;
}
async function pool(list, size, work) {
  const queue = [...list];
  await Promise.all(Array.from({ length: size }, async () => { while (queue.length) await work(queue.shift()); }));
}

/**
 * The whole job. current: { year, source_url, books, sessions } in use now. link: NCTB's list page, if the Admin gave one.
 * A class or book that cannot be read keeps its present links and is named in `kept`.
 */
export async function collect({ current, link, page = nctbPage, file = fileName, step = () => {} }) {
  step('Looking for the newest list on nctb.gov.bd', 2);
  if (link && !isNctb(link)) throw warn('Paste a link that starts with https://nctb.gov.bd/');
  let menu = [];
  try { menu = yearPages(await page(HOME)); } catch (e) { if (!link && !current.source_url) throw warn('nctb.gov.bd did not open. Please try again later.'); }
  const newest = menu[0];
  const source_url = link || (newest && newest.year > current.year ? newest.url : current.source_url) || newest?.url;
  let main;
  try { main = await page(source_url); } catch { throw warn('nctb.gov.bd did not open. Please try again later.'); }
  const year = yearOf(main) || menu.find(p => p.url === source_url)?.year || (source_url === current.source_url ? current.year : 0);
  if (!year) throw warn('That page is not the yearly book list. Open the list on nctb.gov.bd and copy its link.');
  if (year < current.year) throw warn(`That is the ${year} list. The portal already has ${current.year}.`);

  step(`Reading the ${year} list`, 6);
  const levels = async html => {
    const pages = {}, sessions = {};
    const inner = linksOf(body(html)).filter(l => isNctb(l.url) && /স্তর|মাধ্যমিক/.test(l.words.normalize('NFC')));
    for (const h of [html, ...(await Promise.all(inner.slice(0, 6).map(l => page(l.url).catch(() => ''))))]) {
      const got = classPages(h);
      for (const c in got.pages) pages[c] ||= got.pages[c];
      for (const s in got.sessions) sessions[s] ||= got.sessions[s];
    }
    return { pages, sessions };
  };
  const { pages, sessions } = await levels(main);
  // Class Eleven reads the newest session's books, Class Twelve those of the session before.
  const session = back => `${year - back}-${String(year - back + 1).slice(2)}`;
  const want = { Eleven: session(1), Twelve: session(2) };
  // The new list is often put up before its higher secondary links: last year's list has them.
  for (const old of menu.filter(p => p.url !== source_url && p.year < year).slice(0, 2)) {
    if (Object.values(want).every(s => sessions[s])) break;
    try { const more = (await levels(await page(old.url))).sessions; for (const s in more) sessions[s] ||= more[s]; } catch { /* the saved books stay */ }
  }
  const rows = {}, kept = [];
  await pool(CLASSES, 4, async c => {
    const url = want[c] ? sessions[want[c]] : pages[c];
    if (!url) return;
    try { rows[c] = booksOf(await page(url)).filter(b => b.bn.length || b.en.length); } catch { /* kept below */ }
  });
  if (!Object.keys(rows).some(c => rows[c].length)) throw warn('No books could be read from that page. NCTB may have changed its website.');

  const files = new Map(Object.values(rows).flat().flatMap(b => [...b.bn, ...b.en]).map(u => [u, null]));
  let done = 0;
  await pool(files.keys(), 10, async u => { files.set(u, await file(u)); done++; step(`Opening the books: ${done} of ${files.size}`, 10 + Math.round(88 * done / files.size)); });

  const books = {}, used = {}, added = [], removed = [], broken = [];
  let changed = 0;
  for (const c of CLASSES) {
    const before = (want[c] ? CLASSES.slice(-2).find(k => current.sessions?.[k] === want[c]) : c) || c;
    const old = current.books[before] || [];
    const fresh = [];
    for (const b of rows[c] || []) {
      const name = nameOf(b);
      if (!name || fresh.some(x => x[0] === name)) continue;
      const was = old.find(x => x[0] === name), got = choose(b, files);
      if (!got.bn && !got.en) { broken.push(`Class ${c}: ${name}`); if (was) fresh.push(was); continue; }
      const main = got.bn || (was && was[1]) || got.en;
      if (b.en.length && !got.en && b.en.some(u => !b.bn.includes(u) && !files.get(u))) { broken.push(`Class ${c}: ${name} (English)`); if (was && was[2]) got.en = was[2]; }
      fresh.push(got.en && got.en !== main ? [name, main, got.en] : [name, main]);
    }
    // A page that gives far fewer books than before was not read properly.
    if (!fresh.length || (old.length && fresh.length < old.length * 0.6)) {
      if (old.length) { books[c] = old; kept.push(c); if (want[c]) used[c] = current.sessions?.[before] || null; }
      continue;
    }
    books[c] = fresh;
    if (want[c]) used[c] = want[c];
    const mine = current.books[c] || [];
    for (const b of fresh) { const was = mine.find(x => x[0] === b[0]); if (!was) added.push(`Class ${c}: ${b[0]}`); else if (was[1] !== b[1] || (was[2] || '') !== (b[2] || '')) changed++; }
    for (const b of mine) if (!fresh.some(x => x[0] === b[0])) removed.push(`Class ${c}: ${b[0]}`);
  }
  step('Saving', 99);
  return { year, source_url, books, sessions: used, report: { total: Object.values(books).flat().length, checked: files.size, changed, added, removed, kept, broken } };
}
