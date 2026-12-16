/* Syllabus: the chapters and lessons of every book, with import from NotebookLM or Excel.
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
      </div>
      ${mineCount ? '' : '<p class="sy-note">You are not assigned to any class and subject, so you can read the syllabus but not import one. Assignments come from the class routine; an Admin can change them.</p>'}
      ${groups.length ? groups.map(g => `<div class="sy-h">${g === 'Nursery' || g === 'KG' ? esc(g) : 'Class ' + esc(g)}</div><div class="sy-grid">${list.filter(c => c.class_name === g).map(c => card(c, cards.indexOf(c))).join('')}</div>`).join('') : '<p class="sy-note">Nothing to show here.</p>'}`);
    on(el, '[data-mine]', 'click', b => { onlyMine = b.dataset.mine === '1'; drawHome(); });
    on(el, '[data-class]', 'change', s => { cls = s.value; drawHome(); });
    on(el, '[data-import]', 'click', b => start(cards[+b.dataset.import]));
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

  // ── the check screen: nothing is saved until Import is pressed ───────────
  async function check(chapters) {
    page('<p class="sy-note" style="padding:3rem 0;text-align:center">Checking against what is already in the portal…</p>');
    let have = [];
    try { have = (await call('get_chapters', { class_name: job.c.class_name, book: job.book, version: job.version })).chapters; }
    catch (e) { toast(e.message, 'error'); drawSource(); return; }
    job.have = have;
    job.chapters = chapters.map(c => ({ ...c, mode: 'add' }));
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
          </div>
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
    on(el, '[data-ch]', 'input', n => { job.chapters[n.dataset.ch].chapter = n.value; });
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
    _parseReply: parseReply, _parseRows: parseRows,
  };
})();
