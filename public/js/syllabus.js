/* Syllabus: the chapters and lessons of every book, with import from NotebookLM or Excel, one book at a time or many at once (CSV/Excel with Class, Book and Version columns).
   Only a teacher assigned to a class and subject sees Import for it; /api/syllabus checks the same thing again.
   Opened by loadSyllabusView() in app.js: CCPCSyllabus.mount(container). */
(function () {
  'use strict';
  if (window.CCPCSyllabus) return;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t) => (window.showToast ? window.showToast(m, t) : console.log(m));
  const loose = v => String(v == null ? '' : v).normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  const phone = () => window.matchMedia('(max-width: 767px)').matches;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;

  const css = `
  .sy{max-width:1100px;margin:0 auto;padding:1rem 0 3rem;color:#334155}
  .sy-bar{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin-bottom:1rem}
  .sy-seg{display:inline-flex;background:#eef2f7;border-radius:12px;padding:3px}
  .sy-seg button{border:0;background:transparent;border-radius:10px;padding:.45rem .9rem;font-size:13px;font-weight:700;color:#64748b;cursor:pointer;min-height:36px}
  .sy-seg button.on{background:#fff;color:#1d4ed8;box-shadow:0 1px 3px rgba(15,23,42,.12)}
  .sy select,.sy input,.sy textarea{border:1px solid #e2e8f0;border-radius:10px;background:#fff;color:#0f172a;font:inherit;font-size:13px;padding:.5rem .65rem;min-width:0}
  .sy input:focus,.sy select:focus,.sy textarea:focus,.sy button:focus-visible{outline:2px solid #2563eb;outline-offset:1px}
  .sy-h{font-size:12px;font-weight:800;color:#64748b;margin:1.25rem 0 .5rem}
  .sy-grid{display:grid;gap:.65rem;grid-template-columns:repeat(auto-fill,minmax(260px,1fr))}
  .sy-card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:.85rem;display:flex;flex-direction:column;gap:.55rem}
  .sy-card h4{margin:0;font-size:14px;font-weight:800;color:#0f172a}
  .sy-who{font-size:11px;font-weight:600;color:#94a3b8;margin-top:2px}
  .sy-have{display:flex;flex-direction:column;gap:.3rem}
  .sy-book{display:flex;justify-content:space-between;align-items:center;gap:.5rem;text-align:left;border:1px solid #d1fae5;background:#f0fdf4;color:#065f46;border-radius:10px;padding:.4rem .6rem;font-size:12px;font-weight:700;cursor:pointer;min-height:36px}
  .sy-book:hover{background:#dcfce7}
  .sy-book small{font-weight:600;color:#047857;white-space:nowrap}
  .sy-empty{font-size:12px;font-weight:600;color:#b45309;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:.45rem .6rem}
  .sy-btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;border:1px solid #e2e8f0;background:#fff;color:#334155;border-radius:12px;padding:.55rem .95rem;font-size:13px;font-weight:700;cursor:pointer;min-height:40px}
  .sy-btn:hover{background:#f8fafc}
  .sy-btn.pri{background:#2563eb;border-color:#2563eb;color:#fff}
  .sy-btn.pri:hover{background:#1d4ed8}
  .sy-btn:disabled{opacity:.5;cursor:default}
  .sy-btn.sm{min-height:34px;padding:.35rem .7rem;font-size:12px;border-radius:10px}
  .sy-x{border:0;background:transparent;color:#ef4444;cursor:pointer;border-radius:10px;width:36px;height:36px;font-size:18px;line-height:1}
  .sy-x:hover{background:#fef2f2}
  .sy-panel{background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:1rem;max-width:760px}
  .sy-panel h3{margin:0 0 .2rem;font-size:16px;font-weight:800;color:#0f172a}
  .sy-panel .sub{font-size:12px;font-weight:600;color:#64748b;margin-bottom:1rem}
  .sy-f{display:grid;gap:.75rem;grid-template-columns:1fr 1fr;margin-bottom:1rem}
  .sy-f label{display:flex;flex-direction:column;gap:.3rem;font-size:11px;font-weight:800;color:#64748b}
  .sy-src{display:grid;gap:.6rem;grid-template-columns:1fr 1fr}
  .sy-src button{text-align:left;border:1px solid #e2e8f0;background:#f8fafc;border-radius:14px;padding:.85rem;cursor:pointer}
  .sy-src button:hover{border-color:#93c5fd;background:#eff6ff}
  .sy-src b{display:block;font-size:14px;color:#0f172a} .sy-src span{display:block;font-size:12px;color:#64748b;margin-top:.25rem;line-height:1.4}
  .sy-step{display:flex;gap:.65rem;margin-bottom:1rem}
  .sy-step i{flex:none;width:26px;height:26px;border-radius:50%;background:#dbeafe;color:#1d4ed8;display:flex;align-items:center;justify-content:center;font-style:normal;font-weight:800;font-size:12px}
  .sy-step div{flex:1;min-width:0;font-size:13px;line-height:1.5} .sy-step p{margin:.15rem 0 .5rem}
  .sy-step textarea{width:100%;min-height:150px;resize:vertical;box-sizing:border-box}
  .sy-ch{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:.75rem;margin-bottom:.75rem}
  .sy-ch.off{opacity:.6}
  .sy-ch-h{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin-bottom:.6rem}
  .sy-ch-h input{flex:1;min-width:200px;font-weight:700}
  .sy-tag{font-size:11px;font-weight:800;border-radius:999px;padding:.25rem .6rem}
  .sy-tag.new{background:#dcfce7;color:#166534} .sy-tag.old{background:#fef3c7;color:#92400e} .sy-tag.lock{background:#fee2e2;color:#991b1b}
  .sy-t{width:100%;border-collapse:collapse}
  .sy-t th{font-size:10px;font-weight:800;color:#94a3b8;text-align:left;padding:.2rem .25rem}
  .sy-t td{padding:.2rem .25rem;vertical-align:top}
  .sy-t td input,.sy-t td textarea{width:100%;box-sizing:border-box} .sy-t td textarea{resize:vertical;min-height:38px}
  .sy-m{border:1px solid #f1f5f9;background:#f8fafc;border-radius:12px;padding:.55rem;margin-bottom:.5rem;display:flex;flex-direction:column;gap:.4rem}
  .sy-m .top{display:flex;gap:.4rem;align-items:center} .sy-m .top input{flex:1}
  .sy-m .top input.no{flex:none;width:64px}
  .sy-foot{position:sticky;bottom:0;display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;background:rgba(248,250,252,.96);border:1px solid #e2e8f0;border-radius:16px;padding:.6rem;margin-top:.75rem}
  .sy-foot .n{flex:1;font-size:12px;font-weight:700;color:#475569;min-width:150px}
  .sy-note{font-size:12px;font-weight:600;color:#64748b}
  .sy-err{font-size:13px;font-weight:600;color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:.6rem .75rem;margin-top:.75rem}
  .sy-bk{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:.8rem;margin-bottom:.65rem;display:flex;flex-direction:column;gap:.5rem}
  .sy-bk.off{opacity:.55}
  .sy-bk-h{display:flex;gap:.6rem;align-items:flex-start}
  .sy-bk-h input[type=checkbox]{width:20px;height:20px;margin-top:2px;flex:none}
  .sy-bk-h h4{margin:0;font-size:14px;font-weight:800;color:#0f172a;flex:1;min-width:0}
  .sy-tag.warn{background:#fef3c7;color:#92400e} .sy-tag.ok{background:#dcfce7;color:#166534}
  .sy-bk ul{margin:.2rem 0 0;padding-left:1.1rem;font-size:12px;color:#64748b;line-height:1.5}
  .sy-bk details summary{cursor:pointer;font-size:12px;font-weight:700;color:#2563eb;min-height:28px}
  .sy-bk .row{display:flex;justify-content:space-between;gap:.5rem;font-size:12px;padding:.3rem 0;border-top:1px solid #f1f5f9}
  .sy-bk select{max-width:100%}
  .sy-bk .sy-tag{align-self:flex-start}
  .sy-bk .row span:first-child{min-width:0;overflow-wrap:anywhere} .sy-bk .row span:last-child{flex:none;white-space:nowrap} .sy-bk li{overflow-wrap:anywhere}
  @media(max-width:767px){.sy-f,.sy-src{grid-template-columns:1fr}.sy-grid{grid-template-columns:1fr}.sy-ch-h input{min-width:100%}}`;

  let root = null, cards = [], versions = [], onlyMine = true, cls = '', job = null;

  async function call(action, payload) {
    const me = window.APP_USER && window.APP_USER.user_id;
    const res = await fetch('/api/syllabus', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, user_id: me, payload: payload || {} }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.result !== 'success') throw new Error(j.message || 'Something went wrong. Please try again.');
    return j;
  }
  const page = html => { root.innerHTML = '<div class="sy">' + html + '</div>'; return root.firstElementChild; };
  const on = (el, sel, ev, fn) => el.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => fn(n, e)));

  // ── the list of classes and subjects ─────────────────────────────────────
  async function home() {
    job = null;
    page('<p class="sy-note" style="padding:3rem 0;text-align:center">Loading…</p>');
    try { const r = await call('get_overview'); cards = r.cards; versions = r.versions; }
    catch (e) { page(`<div class="sy-err">${esc(e.message)}</div>`); return; }
    if (!cards.some(c => c.mine)) onlyMine = false;
    drawHome();
  }
  function drawHome() {
    const mineCount = cards.filter(c => c.mine).length;
    const classes = [...new Set(cards.map(c => c.class_name))];
    if (cls && !classes.includes(cls)) cls = '';
    const list = cards.filter(c => (!onlyMine || c.mine) && (!cls || c.class_name === cls));
    const groups = [...new Set(list.map(c => c.class_name))];
    const card = (c, i) => `<div class="sy-card">
        <div><h4>${esc(c.subject)}</h4><div class="sy-who">${c.teachers.length ? 'Assigned: ' + esc(c.teachers.slice(0, 6).join(', ')) + (c.teachers.length > 6 ? ' and ' + (c.teachers.length - 6) + ' more' : '') : 'No teacher assigned'}</div></div>
        ${c.have.length ? `<div class="sy-have">${c.have.map((h, k) => `<button type="button" class="sy-book" data-view="${i}:${k}"><span>${esc(h.book)} · ${esc(h.version.replace(' Version', '') || 'No version')}</span><small>${plural(h.chapters, 'chapter')}, ${plural(h.lessons, 'lesson')}</small></button>`).join('')}</div>` : '<div class="sy-empty">No syllabus yet</div>'}
        ${c.mine ? `<div><button type="button" class="sy-btn pri sm" data-import="${i}">Import</button></div>` : ''}
      </div>`;
    const el = page(`
      <div class="sy-bar">
        <div class="sy-seg"><button type="button" data-mine="1" class="${onlyMine ? 'on' : ''}">My subjects (${mineCount})</button><button type="button" data-mine="0" class="${onlyMine ? '' : 'on'}">All subjects</button></div>
        <select aria-label="Class" data-class><option value="">All classes</option>${classes.map(c => `<option ${c === cls ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        ${mineCount ? '<button type="button" class="sy-btn pri sm" data-bulk>Import many at once (CSV / Excel)</button>' : ''}
      </div>
      ${mineCount ? '' : '<p class="sy-note">You are not assigned to any class and subject, so you can read the syllabus but not import one. Assignments come from the class routine; an Admin can change them.</p>'}
      ${groups.length ? groups.map(g => `<div class="sy-h">${g === 'Nursery' || g === 'KG' ? esc(g) : 'Class ' + esc(g)}</div><div class="sy-grid">${list.filter(c => c.class_name === g).map(c => card(c, cards.indexOf(c))).join('')}</div>`).join('') : '<p class="sy-note">Nothing to show here.</p>'}`);
    on(el, '[data-mine]', 'click', b => { onlyMine = b.dataset.mine === '1'; drawHome(); });
    on(el, '[data-class]', 'change', s => { cls = s.value; drawHome(); });
    on(el, '[data-import]', 'click', b => start(cards[+b.dataset.import]));
    on(el, '[data-bulk]', 'click', drawBulk);
    on(el, '[data-view]', 'click', b => { const [i, k] = b.dataset.view.split(':').map(Number); view(cards[i], cards[i].have[k]); });
  }

  // ── reading a book that is already in the portal ────────────────────────
  async function view(c, h) {
    page('<p class="sy-note" style="padding:3rem 0;text-align:center">Loading…</p>');
    let chapters;
    try { chapters = (await call('get_chapters', { class_name: c.class_name, book: h.book, version: h.version })).chapters; }
    catch (e) { page(`<div class="sy-err">${esc(e.message)}</div>`); return; }
    const el = page(`
      <div class="sy-bar"><button type="button" class="sy-btn sm" data-back>&larr; Back</button></div>
      <div class="sy-panel"><h3>${esc(h.book)} · Class ${esc(c.class_name)}</h3><div class="sub">${esc(h.version)} · ${plural(chapters.length, 'chapter')}</div>
      ${chapters.map(ch => `<details class="sy-ch"><summary style="cursor:pointer;font-size:13px;font-weight:700">${esc(ch.chapter)} <span class="sy-note">(${plural(ch.lessons.length, 'lesson')})</span></summary>
        ${ch.lessons.map(l => `<div style="padding:.5rem 0;border-top:1px solid #f1f5f9;font-size:13px"><b>${esc(l.lecture_number)}. ${esc(l.topic)}</b>${l.page_number ? ` <span class="sy-note">page ${esc(l.page_number)}</span>` : ''}${l.learning_outcome ? `<div class="sy-note" style="margin-top:.2rem">${esc(l.learning_outcome)}</div>` : ''}</div>`).join('')}
      </details>`).join('')}</div>`);
    on(el, '[data-back]', 'click', drawHome);
  }

  // ── import: book and source ─────────────────────────────────────────────
  function start(c) {
    job = { c, book: (c.have[0] && c.have[0].book) || c.books[0], version: versions[0], chapters: [] };
    drawSource();
  }
  function drawSource() {
    const el = page(`
      <div class="sy-bar"><button type="button" class="sy-btn sm" data-back>&larr; Back</button></div>
      <div class="sy-panel"><h3>Import syllabus</h3><div class="sub">Class ${esc(job.c.class_name)} · ${esc(job.c.subject)}</div>
        <div class="sy-f">
          <label>Book<select data-book>${job.c.books.map(b => `<option ${b === job.book ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
          <label>Version<select data-version>${versions.map(v => `<option ${v === job.version ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        </div>
        <div class="sy-src">
          <button type="button" data-src="notebook"><b>From NotebookLM</b><span>Give NotebookLM the NCTB book, paste its answer here.</span></button>
          <button type="button" data-src="excel"><b>From Excel</b><span>Download the template, fill one row per lesson, upload it.</span></button>
        </div></div>`);
    on(el, '[data-back]', 'click', drawHome);
    on(el, '[data-book]', 'change', s => { job.book = s.value; });
    on(el, '[data-version]', 'change', s => { job.version = s.value; });
    on(el, '[data-src]', 'click', b => (b.dataset.src === 'excel' ? drawExcel() : drawNotebook()));
  }

  function prompt() {
    const bn = /bangla/i.test(job.version);
    return `I have uploaded the NCTB textbook for Class ${job.c.class_name}, subject "${job.book}" (${job.version}).

Make the complete syllabus of this book: every chapter in order, and inside each chapter every lesson a teacher would teach in one class period.

RULES
- Use only this book. Keep the book's own chapter names and order. Do not skip or sample chapters.
- Write chapter names, topics, learning outcomes and summaries in ${bn ? 'Bangla (বাংলা লিপিতে)' : 'English'}.
- lecture_number starts at 1 in each chapter and counts up.
- page_number is the printed page or page range of the book, for example "12" or "12-14". Leave it "" if you cannot see it. Never guess a page.
- learning_outcome is one or two sentences: what the student will be able to do after that lesson.
- elaborate_summary is 2 to 4 sentences on what the lesson covers, with the real terms, examples or formulas from the book.

OUTPUT
Reply with one JSON array and nothing else, in exactly this shape:
[
  {
    "chapter": "Chapter 1: ...",
    "lessons": [
      { "lecture_number": 1, "topic": "...", "page_number": "3-5", "learning_outcome": "...", "elaborate_summary": "..." }
    ]
  }
]
If the answer is too long, stop cleanly after a whole chapter, close the array, and write on the last line: Continue with the next chapter.`;
  }

  // NotebookLM replies are often several arrays with prose between them: read every one that parses.
  function parseReply(text) {
    const s = String(text || '').replace(/```(?:json)?/gi, '').replace(/[“”]/g, '"');
    const found = [];
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== '[') continue;
      let depth = 0, str = false, esc_ = false, j = i;
      for (; j < s.length; j++) {
        const ch = s[j];
        if (str) { if (esc_) esc_ = false; else if (ch === '\\') esc_ = true; else if (ch === '"') str = false; continue; }
        if (ch === '"') str = true;
        else if (ch === '[') depth++;
        else if (ch === ']' && --depth === 0) break;
      }
      if (j >= s.length) continue;
      try {
        const arr = JSON.parse(s.slice(i, j + 1).replace(/,\s*([\]}])/g, '$1'));
        if (Array.isArray(arr) && arr.some(x => x && x.chapter && Array.isArray(x.lessons))) { found.push(...arr); i = j; }
      } catch (_) { /* not the JSON we want: keep looking */ }
    }
    const clean = v => String(v == null ? '' : v).replace(/\s*\[[\d০-৯,\s–-]+\]/g, '').trim();   // NotebookLM citation marks
    const byName = new Map();
    found.forEach(c => {
      if (!c || !c.chapter || !Array.isArray(c.lessons)) return;
      const name = clean(c.chapter), key = loose(name);
      if (!byName.has(key)) byName.set(key, { chapter: name, lessons: [] });
      const into = byName.get(key).lessons;
      c.lessons.forEach(l => {
        if (!l) return;
        into.push({ lecture_number: Number(l.lecture_number) || into.length + 1, topic: clean(l.topic), page_number: clean(l.page_number), learning_outcome: clean(l.learning_outcome), elaborate_summary: clean(l.elaborate_summary) });
      });
    });
    return [...byName.values()];
  }

  function drawNotebook() {
    const el = page(`
      <div class="sy-bar"><button type="button" class="sy-btn sm" data-back>&larr; Back</button></div>
      <div class="sy-panel"><h3>From NotebookLM</h3><div class="sub">Class ${esc(job.c.class_name)} · ${esc(job.book)} · ${esc(job.version)}</div>
        <div class="sy-step"><i>1</i><div><p>Copy the instructions for NotebookLM.</p><button type="button" class="sy-btn sm" data-copy>Copy prompt</button></div></div>
        <div class="sy-step"><i>2</i><div><p>Open NotebookLM, add the textbook PDF as a source, paste the prompt and send it.</p><a class="sy-btn sm" href="https://notebooklm.google.com" target="_blank" rel="noopener" style="text-decoration:none">Open NotebookLM</a></div></div>
        <div class="sy-step"><i>3</i><div><p>Paste its whole answer here. If it stopped part way, tell it to continue and paste the next answer below the first.</p><textarea data-paste placeholder="Paste NotebookLM's answer here"></textarea></div></div>
        <button type="button" class="sy-btn pri" data-read>Check it</button>
        <div data-err></div></div>`);
    on(el, '[data-back]', 'click', drawSource);
    on(el, '[data-copy]', 'click', () => navigator.clipboard.writeText(prompt()).then(() => toast('Prompt copied', 'success'), () => { el.querySelector('[data-paste]').value = prompt(); toast('Could not copy by itself. The prompt is in the box: copy it from there.', 'error'); }));
    on(el, '[data-read]', 'click', () => {
      const chapters = parseReply(el.querySelector('[data-paste]').value);
      if (!chapters.length) { el.querySelector('[data-err]').innerHTML = '<div class="sy-err">I could not find any chapters in that text. Make sure you pasted the whole answer, starting with [ and ending with ].</div>'; return; }
      check(chapters);
    });
  }

  // ── Excel ────────────────────────────────────────────────────────────────
  const COLS = ['Chapter', 'Lesson No', 'Topic', 'Page', 'Learning Outcome', 'Summary (optional)'];
  function xlsx() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      sc.onload = () => resolve(window.XLSX);
      sc.onerror = () => { sc.remove(); reject(new Error('Could not load the Excel reader. Check your connection and try again.')); };
      document.head.appendChild(sc);
    });
  }
  function parseRows(rows) {
    const byName = new Map();
    let chapter = '';
    const head = (rows[0] || []).map(loose);
    const col = (re, fallback) => { const i = head.findIndex(h => re.test(h)); return i < 0 ? fallback : i; };
    const at = { ch: col(/chapter|অধ্যায়/, 0), no: col(/lesson no|lesson number|পাঠ নং|^no/, 1), topic: col(/topic|বিষয়|শিরোনাম/, 2), page: col(/page|পৃষ্ঠা/, 3), out: col(/outcome|শিখনফল/, 4), sum: col(/summary|সারসংক্ষেপ/, 5) };
    rows.slice(1).forEach(r => {
      const t = i => String(r[i] == null ? '' : r[i]).trim();
      if (t(at.ch)) chapter = t(at.ch);
      if (!chapter || !(t(at.topic) || t(at.out))) return;
      const key = loose(chapter);
      if (!byName.has(key)) byName.set(key, { chapter, lessons: [] });
      const into = byName.get(key).lessons;
      const bnDigits = t(at.no).replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));
      into.push({ lecture_number: parseInt(bnDigits, 10) || into.length + 1, topic: t(at.topic), page_number: t(at.page), learning_outcome: t(at.out), elaborate_summary: t(at.sum) });
    });
    return [...byName.values()];
  }
  function drawExcel() {
    const el = page(`
      <div class="sy-bar"><button type="button" class="sy-btn sm" data-back>&larr; Back</button></div>
      <div class="sy-panel"><h3>From Excel</h3><div class="sub">Class ${esc(job.c.class_name)} · ${esc(job.book)} · ${esc(job.version)}</div>
        <div class="sy-step"><i>1</i><div><p>Download the template.</p><button type="button" class="sy-btn sm" data-template>Download template</button></div></div>
        <div class="sy-step"><i>2</i><div><p>Fill one row for each lesson. You only need to write the chapter name on its first row. Delete the two example rows.</p></div></div>
        <div class="sy-step"><i>3</i><div><p>Choose your filled file.</p><input type="file" data-file accept=".xlsx,.xls,.csv"></div></div>
        <div data-err></div></div>`);
    const fail = m => { el.querySelector('[data-err]').innerHTML = `<div class="sy-err">${esc(m)}</div>`; };
    on(el, '[data-back]', 'click', drawSource);
    on(el, '[data-template]', 'click', () => xlsx().then(X => {
      const ws = X.utils.aoa_to_sheet([COLS, ['Chapter 1: Example', 1, 'First lesson (example)', '3-5', 'Students will be able to…', ''], ['', 2, 'Second lesson (example)', '6-8', 'Students will be able to…', '']]);
      ws['!cols'] = [{ wch: 32 }, { wch: 10 }, { wch: 40 }, { wch: 10 }, { wch: 50 }, { wch: 50 }];
      const wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, ws, 'Syllabus');
      X.writeFile(wb, `syllabus_${job.c.class_name}_${job.book}.xlsx`.replace(/\s+/g, '_'));
    }, e => fail(e.message)));
    on(el, '[data-file]', 'change', inp => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      Promise.all([xlsx(), file.arrayBuffer()]).then(([X, buf]) => {
        const wb = X.read(buf, { type: 'array' });
        const chapters = parseRows(X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }));
        if (!chapters.length) { fail('I could not find any lessons in that file. It needs a Chapter column and a Topic column, as in the template.'); return; }
        check(chapters);
      }).catch(e => fail(e.message || 'Could not read that file.'));
    });
  }

  // The chapters of a pasted table, with the names as they stand in the book. Two spellings of one chapter become one.
  async function bookNames(chapters, where) {
    let out; try { out = (await call('match_names', { ...where, names: chapters.map(c => c.chapter) })).items; } catch { return chapters; }
    const by = new Map();
    chapters.forEach((c, i) => {
      const m = out[i] || { to: c.chapter }, k = loose(m.to), same = by.get(k);
      if (!same) { by.set(k, { ...c, chapter: m.to, typed: m.to !== c.chapter ? c.chapter : '', how: m.how }); return; }
      const had = new Set(same.lessons.map(l => Number(l.lecture_number)));
      same.lessons = [...same.lessons, ...c.lessons.map(l => { let n = Number(l.lecture_number) || 1; while (had.has(n)) n++; had.add(n); return { ...l, lecture_number: n }; })].sort((a, b) => a.lecture_number - b.lecture_number);
    });
    return [...by.values()];
  }
  const nameNote = c => (c.typed ? `<div class="sy-note">${c.how === 'ai' ? 'Gemini matched it to the book, please check. ' : ''}Typed as: ${esc(c.typed)}</div>` : c.how === 'unknown' ? '<div class="sy-note">This chapter is not in the book list. Check the name.</div>' : '');

  // ── the check screen: nothing is saved until Import is pressed ───────────
  async function check(chapters) {
    page('<p class="sy-note" style="padding:3rem 0;text-align:center">Checking against what is already in the portal…</p>');
    let have = [];
    try { have = (await call('get_chapters', { class_name: job.c.class_name, book: job.book, version: job.version })).chapters; }
    catch (e) { toast(e.message, 'error'); drawSource(); return; }
    job.have = have;
    job.chapters = (await bookNames(chapters, { class_name: job.c.class_name, book: job.book, version: job.version })).map(c => ({ ...c, mode: 'add' }));
    drawCheck();
  }
  const existing = name => job.have.find(h => loose(h.chapter) === loose(name));
  function lessonRows(c, ci) {
    const f = (l, li, key, ph, area) => area
      ? `<textarea rows="1" data-l="${ci}:${li}:${key}" placeholder="${ph}" aria-label="${ph}">${esc(l[key])}</textarea>`
      : `<input data-l="${ci}:${li}:${key}" ${key === 'lecture_number' ? 'type="number" min="1" class="no"' : ''} placeholder="${ph}" aria-label="${ph}" value="${esc(l[key])}">`;
    const del = li => `<button type="button" class="sy-x" data-del="${ci}:${li}" aria-label="Remove this lesson">×</button>`;
    if (phone()) return c.lessons.map((l, li) => `<div class="sy-m"><div class="top">${f(l, li, 'lecture_number', 'No')}${f(l, li, 'page_number', 'Page')}${del(li)}</div>${f(l, li, 'topic', 'Topic', true)}${f(l, li, 'learning_outcome', 'Learning outcome', true)}</div>`).join('');
    return `<table class="sy-t"><thead><tr><th style="width:64px">No</th><th style="width:32%">Topic</th><th style="width:84px">Page</th><th>Learning outcome</th><th style="width:36px"></th></tr></thead><tbody>${c.lessons.map((l, li) => `<tr><td>${f(l, li, 'lecture_number', 'No')}</td><td>${f(l, li, 'topic', 'Topic', true)}</td><td>${f(l, li, 'page_number', 'Page')}</td><td>${f(l, li, 'learning_outcome', 'Learning outcome', true)}</td><td>${del(li)}</td></tr>`).join('')}</tbody></table>`;
  }
  function drawCheck() {
    const keepY = window.scrollY;
    const el = page(`
      <div class="sy-bar"><button type="button" class="sy-btn sm" data-back>&larr; Back</button><span class="sy-note">Class ${esc(job.c.class_name)} · ${esc(job.book)} · ${esc(job.version)}. Fix anything that is wrong. Nothing is saved until you press Import.</span></div>
      ${job.chapters.map((c, ci) => {
        const old = existing(c.chapter);
        const off = old && (old.locked || c.mode === 'skip');
        return `<div class="sy-ch${off ? ' off' : ''}">
          <div class="sy-ch-h">
            <input data-ch="${ci}" value="${esc(c.chapter)}" aria-label="Chapter name">
            ${!old ? '<span class="sy-tag new">New chapter</span>' : old.locked ? '<span class="sy-tag lock">Locked by another teacher</span>' : `<span class="sy-tag old">Already has ${plural(old.lessons.length, 'lesson')}</span>
            <select data-mode="${ci}" aria-label="What to do with this chapter"><option value="add" ${c.mode === 'add' ? 'selected' : ''}>Add only the missing lessons</option><option value="skip" ${c.mode === 'skip' ? 'selected' : ''}>Keep the old one, skip this</option><option value="replace" ${c.mode === 'replace' ? 'selected' : ''}>Replace the old lessons with these</option></select>`}
            <button type="button" class="sy-x" data-delch="${ci}" aria-label="Remove this chapter">×</button>
          </div>${nameNote(c)}
          ${lessonRows(c, ci)}
          <button type="button" class="sy-btn sm" data-add="${ci}" style="margin-top:.4rem">+ Add a lesson</button>
        </div>`;
      }).join('')}
      <button type="button" class="sy-btn" data-addch>+ Add a chapter</button>
      <div class="sy-foot"><span class="n" data-count></span><button type="button" class="sy-btn pri" data-save>Import</button></div>`);
    const count = () => {
      const use = job.chapters.filter(c => { const o = existing(c.chapter); return !o || (!o.locked && c.mode !== 'skip'); });
      el.querySelector('[data-count]').textContent = `${plural(use.length, 'chapter')}, ${plural(use.reduce((n, c) => n + c.lessons.length, 0), 'lesson')} ready`;
      el.querySelector('[data-save]').disabled = !use.length;
    };
    count();
    on(el, '[data-back]', 'click', () => { if (confirm('Leave without importing? Your changes on this screen will be lost.')) drawSource(); });
    on(el, '[data-l]', 'input', n => { const [ci, li, k] = n.dataset.l.split(':'); job.chapters[ci].lessons[li][k] = k === 'lecture_number' ? Number(n.value) : n.value; });
    on(el, '[data-ch]', 'input', n => { const c = job.chapters[n.dataset.ch]; c.chapter = n.value; c.typed = c.how = ''; });
    on(el, '[data-ch]', 'change', drawCheck);
    on(el, '[data-mode]', 'change', n => { job.chapters[n.dataset.mode].mode = n.value; drawCheck(); });
    on(el, '[data-del]', 'click', n => { const [ci, li] = n.dataset.del.split(':').map(Number); job.chapters[ci].lessons.splice(li, 1); drawCheck(); });
    on(el, '[data-delch]', 'click', n => { job.chapters.splice(+n.dataset.delch, 1); drawCheck(); });
    on(el, '[data-add]', 'click', n => { const L = job.chapters[n.dataset.add].lessons; L.push({ lecture_number: L.reduce((m, l) => Math.max(m, Number(l.lecture_number) || 0), 0) + 1, topic: '', page_number: '', learning_outcome: '', elaborate_summary: '' }); drawCheck(); });
    on(el, '[data-addch]', 'click', () => { job.chapters.push({ chapter: '', mode: 'add', lessons: [{ lecture_number: 1, topic: '', page_number: '', learning_outcome: '', elaborate_summary: '' }] }); drawCheck(); });
    on(el, '[data-save]', 'click', save);
    window.scrollTo(0, keepY);
  }

  async function save(btn) {
    const replacing = job.chapters.filter(c => { const o = existing(c.chapter); return o && !o.locked && c.mode === 'replace'; });
    if (replacing.length && !confirm(`This replaces the lessons of ${plural(replacing.length, 'chapter')} that ${replacing.length === 1 ? 'is' : 'are'} already in the portal:\n\n${replacing.map(c => c.chapter).join('\n')}\n\nContinue?`)) return;
    btn.disabled = true; btn.textContent = 'Importing…';
    try {
      const r = await call('save_import', { class_name: job.c.class_name, book: job.book, version: job.version, chapters: job.chapters });
      const el = page(`<div class="sy-panel"><h3>Imported</h3><div class="sub">Class ${esc(job.c.class_name)} · ${esc(job.book)} · ${esc(job.version)}</div>
        <p style="font-size:14px">${plural(r.added, 'new chapter')}, ${plural(r.updated, 'chapter')} updated, ${plural(r.lessons, 'lesson')} saved${r.skipped ? `, ${plural(r.skipped, 'chapter')} skipped` : ''}.</p>
        ${(r.notes || []).map(n => `<p class="sy-note">${esc(n)}</p>`).join('')}
        <p class="sy-note">These chapters now appear in My Lesson Plan under Chapter &amp; Lesson(s).</p>
        <button type="button" class="sy-btn pri" data-done>Done</button></div>`);
      on(el, '[data-done]', 'click', home);
    } catch (e) {
      toast(e.message, 'error');
      btn.disabled = false; btn.textContent = 'Import';
    }
  }

  // ── bulk import: one CSV or Excel for many books, chapters and classes at once ─────────────
  const BULK_HEADER = ['Class', 'Book', 'Version', 'Chapter', 'Lesson No', 'Topic', 'Page', 'Learning Outcome', 'Summary', 'Textbook Context'];
  // A little above the limits the prompt gives NotebookLM. Going over only shows a warning, it never blocks.
  const LIMITS = { chapter: 18, topic: 12, out: 32, sum: 85, ctx: 45 };
  // The rules are long (about 4,500 letters). They go into NotebookLM's "Customize chat" box; the chat message is short so Send stays on.
  const BULK_MESSAGE = 'Follow the custom instructions saved for this notebook exactly (the CCPC syllabus table rules). Your first reply is only the PLAN. Then stop and wait until I type "next".';
  const BULK_PROMPT = `You are building lesson plans for a school portal from the NCTB textbook(s) in this notebook's sources. The result is a CSV table that the portal imports by itself, so the format and the word limits below are strict. Read everything first.

SCOPE
Every textbook in this notebook, every chapter in book order, every lesson. Do not skip or sample. Use only the books. If something is not in the book, leave the cell empty. Never guess a page number.

HOW WE WORK, A FEW ROWS AT A TIME
1. Your first reply is only a PLAN: one line per book (Class, Book, Version, number of chapters, expected number of lesson rows). Then stop and wait.
2. Each time I type "next", reply with the next chunk: one code block of CSV only, about 60 rows. Never split a chapter between two chunks unless the chapter alone has more than 60 lessons. Start every chunk with the header line. After the code block write one line: "Chunk X of Y. Type next."
3. After the last chunk write: "DONE, N rows in total."

CSV FORMAT
Header line, exactly:
Class,Book,Version,Chapter,Lesson No,Topic,Page,Learning Outcome,Summary,Textbook Context
- One row for each lesson. Ten cells in every row.
- Put every cell in double quotes. Do not use a double quote inside a cell (use a single quote). No line breaks inside a cell.
- Repeat Class, Book, Version and Chapter in every row. Do not leave them empty.
- Class is exactly one of: Nursery, KG, One, Two, Three, Four, Five, Six, Seven, Eight, Nine-Ten.
- Version is exactly "Bangla Version" or "English Version". If the notebook has both versions of a book, write both, one after the other.
- Book is the English title of the textbook, for example: Bangla, Amar Boi, English for Today, Mathematics, Elementary Science, Science, Bangladesh and Global Studies, Islamic Studies, Hindu Religion, Buddhist Religion, Christian Religion, Physical and Mental Health, Digital Technology, ICT, Arts, Higher Mathematics.
- Write the text cells (Chapter, Topic, Learning Outcome, Summary, Textbook Context) in the language of the Version: Bangla script for "Bangla Version", English for "English Version". Lesson No and Page use ordinary digits.
- No markdown, no bullets, no emojis, no citation marks like [1], no "etc.".

WHAT A LESSON IS
One lesson is what a teacher can teach in one class period of about 40 minutes. Follow the book's own sections and activities. A chapter normally has 3 to 8 lessons. Lesson No starts at 1 in every chapter.

WORD LIMITS (hard limits, count the words before you send)
- Chapter: the book's own chapter title, at most 14 words.
- Topic: 3 to 10 words. A short noun phrase. No full stop at the end.
- Page: the printed page or range, for example 12 or 12-14. Empty if you cannot see it.
- Learning Outcome: ONE sentence of 12 to 25 words. Start with an action verb (Explain, Identify, Compare, Solve, Draw). In Bangla use the usual textbook form "... করতে পারবে।". Say what the student can do, not what the teacher does.
- Summary: 2 or 3 short sentences, 40 to 65 words in all. Give the key idea, the main terms, formula or example from the book, and what the class does. Do not start with "In this lesson" or "Students will learn".
- Textbook Context: 10 to 30 words. The section heading, activity, figure or exercise numbers where this lesson sits in the book.
If a cell is over its limit, shorten it. If it is under, add the missing book detail. Never pad.

WRITING STYLE
Plain words that suit the class. Short sentences. Do not repeat the Topic word for word in the Learning Outcome. Use the same wording pattern in every row. Every row must be ready to use exactly as written, with no further editing.

CHECK BEFORE YOU SEND EACH CHUNK
- Every row has 10 cells and the right Class, Book and Version.
- All word limits are met.
- Lesson numbers run 1, 2, 3 in each chapter. No chapter is missing or repeated.
- No invented pages or facts.

EXAMPLE ROW
"Four","Elementary Science","English Version","Chapter 1: Growth and Reproduction of Living Things","1","Conditions needed for seed germination","1-3","Describe the conditions a gram seed needs to germinate and explain why each one is needed.","A seed grows into a new plant when it gets water, air and warmth. Students set up three seeds with different conditions and compare which ones sprout. They record what they see and say why the seed with all three conditions grows best.","Activity: Seeds 1, 2 and 3 and the germination table on pages 2 and 3."`;
  const wc = v => (String(v == null ? '' : v).match(/\S+/g) || []).length;
  const cite = v => String(v == null ? '' : v).replace(/\s*\[[\d০-৯,\s–-]+\]/g, '').trim();   // NotebookLM citation marks
  const bnDigits = v => String(v == null ? '' : v).replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));
  let bulk = null;

  // Small CSV reader: quotes, "" inside quotes, line breaks inside quotes, comma or tab. Also ignores ``` lines and NotebookLM's chat lines.
  function parseCsv(text) {
    const s = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[“”]/g, '"').split('\n').filter(l => !/^\s*```/.test(l)).join('\n');
    const first = s.split('\n', 1)[0] || '';
    const d = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : ',';
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
      if (c === '"' && cell === '') q = true;
      else if (c === d) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(x => String(x).trim() !== ''));
  }

  const CLASS_WORDS = { one: 'One', two: 'Two', three: 'Three', four: 'Four', five: 'Five', six: 'Six', seven: 'Seven', eight: 'Eight', nine: 'Nine-Ten', ten: 'Nine-Ten', 'nine-ten': 'Nine-Ten', 'nine ten': 'Nine-Ten', '9-10': 'Nine-Ten', nursery: 'Nursery', kg: 'KG' };
  const CLASS_NUMS = { 1: 'One', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine-Ten', 10: 'Nine-Ten' };
  function normClass(v) {
    const s = loose(bnDigits(v)).replace(/^class\s*/, '').replace(/[–—]/g, '-').replace(/\s*-\s*/g, '-');
    return CLASS_NUMS[s] || CLASS_WORDS[s] || CLASS_WORDS[s.replace('-', ' ')] || String(v == null ? '' : v).trim();
  }
  function normVersion(v) {
    const s = loose(v);
    if (/bangla|বাংলা|\bbv\b/.test(s)) return 'Bangla Version';
    if (/english|ইংরেজি|\bev\b/.test(s)) return 'English Version';
    return '';
  }

  // rows (array of arrays, possibly several tables one after another, each with its own header line) -> books
  function parseBulkRows(rows) {
    let at = null;
    const cur = { cls: '', book: '', ver: '', ch: '' };
    const groups = new Map();
    let n = 0;
    // A header row has whole-cell labels (not "starts with"), so a lesson called "Topic A" or a chapter called "Chapter 1" is never mistaken for one.
    const headerOf = r => {
      const h = r.map(x => loose(x).replace(/[:.]+$/, ''));
      const col = re => h.findIndex(x => re.test(x));
      const a = { cls: col(/^class$|^শ্রেণি$/), book: col(/^(book|subject)( name)?$|^বই$/), ver: col(/^version$|^সংস্করণ$/), ch: col(/^chapter( name)?$|^অধ্যায়$/), no: col(/^(lesson )?(no|number)$|^পাঠ( নং)?$/), topic: col(/^topic( name)?$|^শিরোনাম$/), page: col(/^pages?( no)?$|^পৃষ্ঠা$/), out: col(/^(learning )?outcomes?$|^শিখনফল$/), sum: col(/^summary( \(optional\))?$|^সারসংক্ষেপ$/), ctx: col(/^(textbook )?context$|^প্রসঙ্গ$/) };
      return a.ch >= 0 && a.topic >= 0 && Object.values(a).filter(i => i >= 0).length >= 4 ? a : null;
    };
    rows.forEach(r => {
      const h = headerOf(r);
      if (h) { at = h; return; }
      if (!at) return;
      const t = i => (i < 0 || i >= r.length ? '' : cite(r[i]));
      if (t(at.cls)) cur.cls = t(at.cls);
      if (t(at.book)) cur.book = t(at.book);
      if (t(at.ver)) cur.ver = t(at.ver);
      if (t(at.ch)) cur.ch = t(at.ch);
      const topic = t(at.topic), out = t(at.out);
      if (!(topic || out) || !cur.ch) return;
      const key = [loose(cur.cls), loose(cur.book), loose(cur.ver)].join('|');
      if (!groups.has(key)) groups.set(key, { clsRaw: cur.cls, bookRaw: cur.book, verRaw: cur.ver, chapters: new Map() });
      const g = groups.get(key), ck = loose(cur.ch);
      if (!g.chapters.has(ck)) g.chapters.set(ck, { chapter: cur.ch, lessons: [] });
      const L = g.chapters.get(ck).lessons;
      const no = parseInt(bnDigits(t(at.no)), 10);
      L.push({ lecture_number: no > 0 ? no : L.length + 1, topic, page_number: t(at.page), learning_outcome: out, elaborate_summary: t(at.sum), textbook_context: t(at.ctx) });
      n++;
    });
    return { n, groups: [...groups.values()].map(g => ({ ...g, chapters: [...g.chapters.values()].map(c => ({ ...c, lessons: c.lessons.sort((a, b) => a.lecture_number - b.lecture_number) })) })) };
  }

  // which class/subject card does this group belong to, and may this person import it?
  function resolveGroup(g) {
    const cls = normClass(g.clsRaw), version = normVersion(g.verRaw);
    const classCards = cards.filter(c => c.class_name === cls);
    const b = loose(g.bookRaw);
    const bookOf = c => c.books.find(x => loose(x) === b) || '';
    let hits = classCards.filter(c => bookOf(c) || loose(c.subject) === b);
    if (!hits.length && b) hits = classCards.filter(c => [c.subject, ...c.books].some(x => { const y = loose(x); return y && (y.includes(b) || b.includes(y)); }));
    const mine = hits.filter(c => c.mine);
    const pick = mine.length === 1 ? mine[0] : hits.length === 1 ? hits[0] : null;
    const r = { cls, version, card: pick, book: pick ? (bookOf(pick) || pick.books[0]) : '', status: 'ok', choices: classCards.filter(c => c.mine) };
    if (!classCards.length) r.status = 'noclass';
    else if (!version) r.status = 'noversion';
    else if (!pick) r.status = 'choose';
    else if (!pick.mine) r.status = 'notmine';
    return r;
  }

  function lessonWarn(g) {
    const w = { long: 0, noOut: 0, noSum: 0, dup: 0, samples: [] };
    const bad = (c, l, what) => { w.long++; if (w.samples.length < 6) w.samples.push(`${c.chapter}${l ? ' · lesson ' + l.lecture_number : ''}: ${what}`); };
    g.chapters.forEach(c => {
      const seen = new Set();
      if (wc(c.chapter) > LIMITS.chapter) bad(c, null, `chapter name has ${wc(c.chapter)} words`);
      c.lessons.forEach(l => {
        const over = [];
        if (wc(l.topic) > LIMITS.topic) over.push(`topic ${wc(l.topic)} words`);
        if (wc(l.learning_outcome) > LIMITS.out) over.push(`outcome ${wc(l.learning_outcome)} words`);
        if (wc(l.elaborate_summary) > LIMITS.sum) over.push(`summary ${wc(l.elaborate_summary)} words`);
        if (wc(l.textbook_context) > LIMITS.ctx) over.push(`context ${wc(l.textbook_context)} words`);
        if (over.length) bad(c, l, over.join(', ') + ', too long');
        if (!l.learning_outcome) w.noOut++;
        if (!l.elaborate_summary) w.noSum++;
        if (seen.has(l.lecture_number)) w.dup++;
        seen.add(l.lecture_number);
      });
    });
    return w;
  }

  async function loadHave(x) {
    try { x.have = (await call('get_chapters', { class_name: x.r.card.class_name, book: x.r.book, version: x.r.version })).chapters; x.haveErr = ''; }
    catch (e) { x.have = []; x.haveErr = e.message; }
    x.g.chapters = await bookNames(x.g.chapters, { class_name: x.r.card.class_name, book: x.r.book, version: x.r.version });
  }
  const oldOf = (x, c) => x.have.find(h => loose(h.chapter) === loose(c.chapter));
  function stat(x) {
    const s = { newC: 0, oldC: 0, lockC: 0, useC: 0, useL: 0 };
    x.g.chapters.forEach(c => {
      const old = oldOf(x, c);
      if (!old) { s.newC++; s.useC++; s.useL += c.lessons.length; }
      else if (old.locked) s.lockC++;
      else { s.oldC++; if (bulk.policy !== 'skip') { s.useC++; s.useL += c.lessons.length; } }
    });
    return s;
  }
  const bookTitle = x => {
    const cl = x.r.cls ? (x.r.cls === 'Nursery' || x.r.cls === 'KG' ? x.r.cls : 'Class ' + x.r.cls) : (x.g.clsRaw || 'No class');
    return `${cl} · ${x.r.book || x.g.bookRaw || 'No book'} · ${x.r.version ? x.r.version.replace(' Version', '') : (x.g.verRaw || 'No version')}`;
  };

  function csvCell(v) { return '"' + String(v).replace(/"/g, '""') + '"'; }
  function downloadExample() {
    const rows = [BULK_HEADER,
      ['Four', 'Elementary Science', 'English Version', 'Chapter 1: Growth and Reproduction of Living Things', 1, 'Conditions needed for seed germination', '1-3', 'Describe the conditions a gram seed needs to germinate and explain why each one is needed.', 'A seed grows into a new plant when it gets water, air and warmth. Students set up three seeds with different conditions and compare which ones sprout.', 'Activity: Seeds 1, 2 and 3 on pages 2 and 3.'],
      ['Four', 'Elementary Science', 'English Version', 'Chapter 1: Growth and Reproduction of Living Things', 2, 'Parts of a flower', '4-6', 'Name the four parts of a flower and tell what each part does.', 'A flower has a calyx, petals, stamens and a carpel. Stamens make pollen and the carpel becomes the fruit. Students label a flower drawing.', 'Figure of a flower, page 5.'],
      ['Four', 'Elementary Science', 'English Version', 'Chapter 2: Health Protection', 1, 'Preventing infectious diseases', '13-15', 'Explain three ways to stop germs from spreading.', 'Germs spread through air, water and touch. Washing hands, wearing a mask and drinking clean water stop them. Students act out hand washing.', 'Section: How diseases spread, page 14.']];
    const blob = new Blob(['\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'lesson_plans_example.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  function drawBulk() {
    const el = page(`
      <div class="sy-bar"><button type="button" class="sy-btn sm" data-back>&larr; Back</button></div>
      <div class="sy-panel" style="max-width:860px"><h3>Import many lesson plans at once</h3><div class="sub">One file can hold many chapters, subjects and classes. You can only import the subjects you are assigned to.</div>
        <div class="sy-step"><i>1</i><div><p>Copy the rules for NotebookLM. They fix the table layout and the word limits, so the lessons come out short, clear and ready to use. They are too long for the chat box, so they go into <b>Customize chat</b>.</p><button type="button" class="sy-btn sm" data-copy>1. Copy the rules</button> <button type="button" class="sy-btn sm" data-copymsg>2. Copy the short message</button></div></div>
        <div class="sy-step"><i>2</i><div><p>Open NotebookLM, add the textbook PDF(s) as sources. Open <b>Customize chat</b>, choose <b>Custom</b>, paste the rules and Save. Then paste the short message in the chat and send it. It first answers with a plan. Type <b>next</b> to get each part of the table and copy every part.</p><a class="sy-btn sm" href="https://notebooklm.google.com" target="_blank" rel="noopener" style="text-decoration:none">Open NotebookLM</a></div></div>
        <div class="sy-step"><i>3</i><div><p>Choose a CSV or Excel file, or paste the tables here (all the parts together is fine).</p>
          <input type="file" data-file accept=".csv,.txt,.xlsx,.xls">
          <textarea data-paste placeholder="…or paste the CSV tables here" style="margin-top:.5rem"></textarea>
          <div class="sy-bar" style="margin:.5rem 0 0"><button type="button" class="sy-btn pri" data-read>Check it</button><button type="button" class="sy-btn sm" data-example>Download an example CSV</button></div></div></div>
        <div data-err></div></div>`);
    const fail = m => { el.querySelector('[data-err]').innerHTML = `<div class="sy-err">${esc(m)}</div>`; };
    const go = rows => {
      const p = parseBulkRows(rows);
      if (!p.n) { fail('I could not find any lessons. The first line of the table must be: ' + BULK_HEADER.join(', ') + '.'); return; }
      bulkCheck(p);
    };
    on(el, '[data-back]', 'click', drawHome);
    const copyText = (text, ok) => navigator.clipboard.writeText(text).then(() => toast(ok, 'success'), () => { el.querySelector('[data-paste]').value = text; toast('Could not copy by itself. The text is in the box: copy it from there.', 'error'); });
    on(el, '[data-copy]', 'click', () => copyText(BULK_PROMPT, 'Rules copied. Paste them in NotebookLM: Customize chat, Custom'));
    on(el, '[data-copymsg]', 'click', () => copyText(BULK_MESSAGE, 'Message copied. Paste it in the NotebookLM chat and send'));
    on(el, '[data-example]', 'click', downloadExample);
    on(el, '[data-read]', 'click', () => { const t = el.querySelector('[data-paste]').value; if (!t.trim()) { fail('Paste the tables first, or choose a file.'); return; } go(parseCsv(t)); });
    on(el, '[data-file]', 'change', inp => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      if (/\.(csv|txt)$/i.test(file.name)) { file.text().then(t => go(parseCsv(t)), e => fail(e.message || 'Could not read that file.')); return; }
      Promise.all([xlsx(), file.arrayBuffer()]).then(([X, buf]) => {
        const wb = X.read(buf, { type: 'array' });
        go(wb.SheetNames.flatMap(n => X.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '', raw: false })));
      }).catch(e => fail(e.message || 'Could not read that file.'));
    });
  }

  async function bulkCheck(p) {
    page('<p class="sy-note" style="padding:3rem 0;text-align:center">Checking against what is already in the portal…</p>');
    bulk = { policy: 'add', groups: p.groups.map(g => ({ g, r: resolveGroup(g), have: [], use: true, warn: lessonWarn(g) })) };
    await Promise.all(bulk.groups.filter(x => x.r.status === 'ok').map(loadHave));
    drawBulkCheck();
  }

  function bulkCard(x, i) {
    const st = x.r.status, s = st === 'ok' ? stat(x) : null;
    const w = x.warn, lessons = x.g.chapters.reduce((n, c) => n + c.lessons.length, 0);
    const warns = [];
    if (w.long) warns.push(`${plural(w.long, 'cell')} longer than the word limits`);
    if (w.noOut) warns.push(`${plural(w.noOut, 'lesson')} without a learning outcome`);
    if (w.noSum) warns.push(`${plural(w.noSum, 'lesson')} without a summary`);
    if (w.dup) warns.push(`${plural(w.dup, 'repeated lesson number', 'repeated lesson numbers')} (they will be renumbered)`);
    if (x.haveErr) warns.push('Could not read what is already in the portal: ' + x.haveErr);
    let status = '';
    if (st === 'ok') status = `<span class="sy-tag ok">Ready</span>`;
    else if (st === 'notmine') status = `<div class="sy-err" style="margin:0">You are not assigned to ${esc(x.r.card.subject)} in Class ${esc(x.r.cls)}, so you cannot import it. Only an assigned teacher can.</div>`;
    else if (st === 'noclass') status = `<div class="sy-err" style="margin:0">I do not know the class "${esc(x.g.clsRaw)}". Use one of: Nursery, KG, One, Two, Three, Four, Five, Six, Seven, Eight, Nine-Ten. Fix the file and check it again.</div>`;
    else if (st === 'noversion') status = `<label class="sy-note">Which version is this?<br><select data-ver="${i}"><option value="">Choose…</option>${versions.map(v => `<option>${esc(v)}</option>`).join('')}</select></label>`;
    else status = x.r.choices.length
      ? `<label class="sy-note">I could not tell which of your subjects "${esc(x.g.bookRaw)}" is. Choose:<br><select data-pick="${i}"><option value="">Choose the subject…</option>${x.r.choices.map(c => `<option value="${cards.indexOf(c)}">${esc(c.subject)}</option>`).join('')}</select></label>`
      : `<div class="sy-err" style="margin:0">I could not match "${esc(x.g.bookRaw)}" to any subject you are assigned to in Class ${esc(x.r.cls)}.</div>`;
    return `<div class="sy-bk${x.use && st === 'ok' ? '' : ' off'}">
      <div class="sy-bk-h">${st === 'ok' ? `<input type="checkbox" data-use="${i}" ${x.use ? 'checked' : ''} aria-label="Import this book">` : ''}<h4>${esc(bookTitle(x))}</h4></div>
      <div class="sy-note">${plural(x.g.chapters.length, 'chapter')}, ${plural(lessons, 'lesson')} in the file${s ? `. In the portal: ${plural(s.newC, 'new chapter')}${s.oldC ? `, ${plural(s.oldC, 'chapter')} already there` : ''}${s.lockC ? `, ${plural(s.lockC, 'locked chapter')} (skipped)` : ''}` : ''}</div>
      ${status}
      ${warns.length ? `<ul>${warns.map(m => `<li>${esc(m)}</li>`).join('')}${w.samples.map(m => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
      <details><summary>Chapters</summary>${x.g.chapters.map(c => { const o = st === 'ok' ? oldOf(x, c) : null; return `<div class="row"><span>${esc(c.chapter)}${nameNote(c)}</span><span class="sy-note">${plural(c.lessons.length, 'lesson')}${st === 'ok' ? (!o ? ' · new' : o.locked ? ' · locked' : ' · already there') : ''}</span></div>`; }).join('')}</details>
    </div>`;
  }

  function drawBulkCheck() {
    const keepY = window.scrollY;
    const ready = () => bulk.groups.filter(x => x.use && x.r.status === 'ok');
    const el = page(`
      <div class="sy-bar"><button type="button" class="sy-btn sm" data-back>&larr; Back</button><span class="sy-note">Nothing is saved until you press Import. Cells over the word limits only show a warning.</span></div>
      <div class="sy-panel" style="max-width:none;margin-bottom:.75rem"><label class="sy-note" style="display:flex;flex-wrap:wrap;gap:.5rem;align-items:center">If a chapter is already in the portal:
        <select data-policy><option value="add" ${bulk.policy === 'add' ? 'selected' : ''}>Add missing lessons (safe)</option><option value="skip" ${bulk.policy === 'skip' ? 'selected' : ''}>Skip it, keep the old one</option><option value="replace" ${bulk.policy === 'replace' ? 'selected' : ''}>Replace with these</option></select></label></div>
      ${bulk.groups.map(bulkCard).join('')}
      <div class="sy-foot"><span class="n" data-count></span><button type="button" class="sy-btn pri" data-go>Import</button></div>`);
    const count = () => {
      const r = ready(), tot = r.reduce((a, x) => { const s = stat(x); a.c += s.useC; a.l += s.useL; return a; }, { c: 0, l: 0 });
      el.querySelector('[data-count]').textContent = r.length ? `${plural(r.length, 'book')}, ${plural(tot.c, 'chapter')}, up to ${plural(tot.l, 'lesson')} ready` : 'Nothing ready to import';
      el.querySelector('[data-go]').disabled = !tot.c;
    };
    count();
    on(el, '[data-back]', 'click', () => { if (confirm('Leave without importing? This check will be lost.')) drawBulk(); });
    on(el, '[data-policy]', 'change', s => { bulk.policy = s.value; drawBulkCheck(); });
    on(el, '[data-use]', 'change', n => { bulk.groups[+n.dataset.use].use = n.checked; drawBulkCheck(); });
    on(el, '[data-ver]', 'change', async n => { const x = bulk.groups[+n.dataset.ver]; if (!n.value) return; x.r.version = n.value; x.r.status = x.r.card ? (x.r.card.mine ? 'ok' : 'notmine') : 'choose'; if (x.r.status === 'ok') await loadHave(x); drawBulkCheck(); });
    on(el, '[data-pick]', 'change', async n => { const x = bulk.groups[+n.dataset.pick], c = cards[+n.value]; if (!c) return; x.r.card = c; x.r.book = c.books[0]; x.r.status = x.r.version ? 'ok' : 'noversion'; if (x.r.status === 'ok') await loadHave(x); drawBulkCheck(); });
    on(el, '[data-go]', 'click', n => runBulk(n, ready()));
    window.scrollTo(0, keepY);
  }

  async function importGroup(x) {
    const use = x.g.chapters.filter(c => { const o = oldOf(x, c); return !o || (!o.locked && bulk.policy !== 'skip'); })
      .map(c => ({ chapter: c.chapter, mode: bulk.policy === 'replace' ? 'replace' : 'add', lessons: c.lessons }));
    const tot = { added: 0, updated: 0, skipped: 0, lessons: 0, notes: [] };
    for (let i = 0; i < use.length; i += 10) {
      const r = await call('save_import', { class_name: x.r.card.class_name, book: x.r.book, version: x.r.version, chapters: use.slice(i, i + 10) });
      tot.added += r.added || 0; tot.updated += r.updated || 0; tot.skipped += r.skipped || 0; tot.lessons += r.lessons || 0; tot.notes.push(...(r.notes || []));
    }
    return tot;
  }

  async function runBulk(btn, todo) {
    if (bulk.policy === 'replace') {
      const names = todo.flatMap(x => x.g.chapters.filter(c => { const o = oldOf(x, c); return o && !o.locked; }).map(c => `${bookTitle(x)}: ${c.chapter}`));
      if (names.length && !confirm(`This replaces the lessons of ${plural(names.length, 'chapter')} that ${names.length === 1 ? 'is' : 'are'} already in the portal:\n\n${names.slice(0, 15).join('\n')}${names.length > 15 ? '\n…and ' + (names.length - 15) + ' more' : ''}\n\nContinue?`)) return;
    }
    btn.disabled = true;
    for (let i = 0; i < todo.length; i++) {
      btn.textContent = `Importing ${i + 1} of ${todo.length}…`;
      try { todo[i].res = await importGroup(todo[i]); } catch (e) { todo[i].err = e.message || 'Failed.'; }
    }
    const good = todo.filter(x => x.res), sum = good.reduce((a, x) => { a.c += x.res.added + x.res.updated; a.l += x.res.lessons; return a; }, { c: 0, l: 0 });
    const el = page(`<div class="sy-panel" style="max-width:860px"><h3>Import finished</h3><div class="sub">${plural(good.length, 'book')} done${todo.length > good.length ? `, ${todo.length - good.length} failed` : ''}. ${plural(sum.c, 'chapter')} saved with ${plural(sum.l, 'lesson')}.</div>
      ${todo.map(x => `<div class="sy-bk" style="margin-bottom:.5rem"><div class="sy-bk-h"><h4>${esc(bookTitle(x))}</h4>${x.res ? '<span class="sy-tag ok">Done</span>' : '<span class="sy-tag lock">Failed</span>'}</div>
        ${x.res ? `<div class="sy-note">${plural(x.res.added, 'new chapter')}, ${plural(x.res.updated, 'chapter')} updated, ${plural(x.res.lessons, 'lesson')} saved${x.res.skipped ? `, ${plural(x.res.skipped, 'chapter')} skipped` : ''}.</div>${x.res.notes.map(n => `<div class="sy-note">${esc(n)}</div>`).join('')}` : `<div class="sy-err" style="margin:0">${esc(x.err)} Nothing from this book may have been saved; check it in the list and try again.</div>`}</div>`).join('')}
      <p class="sy-note">These chapters now appear in My Lesson Plan under Chapter &amp; Lesson(s).</p>
      <button type="button" class="sy-btn pri" data-done>Done</button></div>`);
    on(el, '[data-done]', 'click', home);
  }

  window.CCPCSyllabus = {
    mount(container) {
      if (!document.getElementById('sy-css')) {
        const st = document.createElement('style');
        st.id = 'sy-css'; st.textContent = css;
        document.head.appendChild(st);
      }
      root = container;
      home();
    },
    _parseReply: parseReply, _parseRows: parseRows, _parseCsv: parseCsv, _parseBulkRows: parseBulkRows, _bulkPrompt: BULK_PROMPT, _wc: wc, _normClass: normClass, _normVersion: normVersion,
    _setCards: c => { cards = c; }, _resolveGroup: resolveGroup, _lessonWarn: lessonWarn,
  };
})();
