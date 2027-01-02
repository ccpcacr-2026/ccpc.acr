/* Before lesson plans are imported: which chapter names will be written as in the book, and which are not in the book.
   CCPCChapterCheck.show(box, rows, done): draws into box; done(apply) gets a function that puts the chosen names on the rows.
   The server settles certain names again when it saves. */
(function () {
  'use strict';
  if (window.CCPCChapterCheck) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const phone = () => window.matchMedia('(max-width: 767px)').matches;
  const keyOf = (r, chapter) => [r.class_name, r.subject, r.version || '', chapter].join('|');
  const css = `.chk{border:1px solid #e2e8f0;border-radius:12px;padding:.75rem;margin:.75rem 0;color:#334155;font-size:13px}.chk h4{margin:0 0 .15rem;font-size:14px;font-weight:800;color:#0f172a}.chk p{margin:0;color:#64748b}
  .chk summary{cursor:pointer;font-weight:700;color:#1d4ed8;padding:.5rem 0}.chk ul{margin:0;padding:0;list-style:none}.chk li{padding:.35rem 0;border-top:1px solid #f1f5f9}.chk s{color:#94a3b8}
  .chk select{width:100%;min-width:0;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#0f172a;font-size:13px;padding:.5rem}.chk select:focus-visible{outline:2px solid #2563eb;outline-offset:1px}
  .chk-row{display:grid;grid-template-columns:1fr 1fr;gap:.75rem;align-items:center;padding:.5rem 0;border-top:1px solid #f1f5f9}.chk-row small{display:block;color:#64748b}
  .chk-card{border:1px solid #e2e8f0;border-radius:12px;padding:.65rem;margin-top:.5rem}.chk-card b{display:block;margin-bottom:.1rem}.chk-card small{display:block;color:#64748b;margin-bottom:.45rem}.chk-card select{font-size:16px;min-height:44px}.chk .ai{color:#047857;font-weight:700}`;

  const apply = (rows, names) => rows.map(r => {
    const to = c => names.get(keyOf(r, c)) || c;
    return { ...r, chapter: to(r.chapter), lesson_refs: (r.lesson_refs || []).map(x => (x && x.chapter ? { ...x, chapter: to(x.chapter) } : x)) };
  });

  let turn = 0;
  function show(box, rows, done) {
    const mine = ++turn, seen = new Map();
    rows.forEach(r => { const k = keyOf(r, r.chapter); if (r.chapter && !seen.has(k)) seen.set(k, { class_name: r.class_name, subject: r.subject, version: r.version, chapter: r.chapter, n: 0 }); if (r.chapter) seen.get(k).n++; });
    const items = [...seen.values()].slice(0, 400), names = new Map(), finish = () => done(list => apply(list, names));
    if (!document.getElementById('chk-css')) { const s = document.createElement('style'); s.id = 'chk-css'; s.textContent = css; document.head.appendChild(s); }
    if (!items.length) { box.innerHTML = ''; finish(); return; }
    box.innerHTML = '<div class="chk" role="status"><p>Checking the chapter names against the book…</p></div>';
    const fail = () => { if (mine !== turn) return; box.innerHTML = '<div class="chk"><p>The chapter names could not be checked now. You can still import; names that are clearly in the book are corrected when saved.</p></div>'; finish(); };
    window.google.script.run.withSuccessHandler(res => {
      if (mine !== turn) return;
      if (!res || res.result !== 'success' || !Array.isArray(res.items)) { fail(); return; }
      const changed = [], open = []; let good = 0;
      items.forEach((x, i) => {
        const m = res.items[i] || {}; if (m.to && m.to !== x.chapter) names.set(keyOf(x, x.chapter), m.to);
        if (m.how === 'changed') changed.push([x, m.to]); else if (m.how === 'ai' || m.how === 'unknown') open.push([x, m]); else good++;
      });
      const where = x => `${esc(x.class_name)} · ${esc(x.subject)}${x.version ? ' · ' + esc(x.version) : ''} · ${x.n} lesson plan${x.n === 1 ? '' : 's'}`;
      const pick = (x, m, i) => `<select data-i="${i}" aria-label="Chapter of the book for ${esc(x.chapter)}"><option value="">Keep the name as typed</option>${(res.lists[[x.class_name, x.subject, x.version || ''].join('|')] || []).map(o => `<option ${o === m.to && m.how === 'ai' ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      const hint = m => (m.how === 'ai' ? '<span class="ai">Gemini chose this chapter. Please check it.</span>' : 'No chapter of the book matches this name.');
      const row = ([x, m], i) => (phone()
        ? `<div class="chk-card"><b>${esc(x.chapter)}</b><small>${where(x)}</small>${pick(x, m, i)}<small style="margin:.4rem 0 0">${hint(m)}</small></div>`
        : `<div class="chk-row"><div><b>${esc(x.chapter)}</b><small>${where(x)}</small></div><div>${pick(x, m, i)}<small>${hint(m)}</small></div></div>`);
      box.innerHTML = `<div class="chk"><h4>Chapter names</h4>
        <p>${[good ? `${good} already fine` : '', changed.length ? `${changed.length} will be written as in the book` : '', open.length ? `${open.length} to check below` : ''].filter(Boolean).join(', ')}.</p>
        ${changed.length ? `<details><summary>See the ${changed.length === 1 ? 'name' : changed.length + ' names'} that will change</summary><ul>${changed.map(([x, to]) => `<li><s>${esc(x.chapter)}</s><br>${esc(to)}</li>`).join('')}</ul></details>` : ''}
        ${open.map(row).join('')}</div>`;
      box.querySelectorAll('select[data-i]').forEach(s => s.addEventListener('change', () => { const x = open[+s.dataset.i][0], k = keyOf(x, x.chapter); if (s.value) names.set(k, s.value); else names.delete(k); }));
      finish();
    }).withFailureHandler(fail).matchChapterNames(window.APP_USER && window.APP_USER.user_id, items.map(({ n, ...x }) => x));
  }
  window.CCPCChapterCheck = { show };
})();
