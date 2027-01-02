// Question Bank: creative (CQ) and short-answer (SQ) questions. Needs qz-common.js, qz-editor.js (QZ.loadSuggest,
// QZ.classOptions), qz-bank.js (QZ.filterSelects) and written-rules.js. The paper maker is qz-written-paper.js.
// Phones and desktops are drawn by separate functions (phone* / desk*): a desktop keeps the paper beside the list,
// a phone has short rows, a question sheet, a + button and a paper bar at the bottom.
(function () {
  'use strict';
  const QZ = window.QZ, W = window.WRITTEN, esc = QZ.esc;
  const PAGE_SIZE = 20;
  const KINDS = [['mcq', 'MCQ', 'বহুনির্বাচনি'], ['cq', 'Creative', 'সৃজনশীল'], ['sq', 'Short', 'সংক্ষিপ্ত'], ['papers', 'Papers', 'প্রশ্নপত্র']];
  const BOARDS = ['Dhaka', 'Chattogram', 'Rajshahi', 'Cumilla', 'Jashore', 'Barishal', 'Sylhet', 'Dinajpur', 'Mymensingh'];
  const emptyFilters = () => ({ class_name: '', subject: '', chapter: '', topic: '' });

  const S = {
    host: null, root: null, kind: 'cq', scope: 'mine', filters: emptyFilters(), section: '', source: '', difficulty: '', archived: false, search: '',
    tags: [], sections: [], sources: [], patterns: {}, canSeeAll: false, canReview: false, canSetPatterns: false,
    rows: [], total: 0, page: 0, token: 0, open: new Set(), cache: new Map(), phone: false,
  };
  const alive = () => !!(S.root && S.root.isConnected);
  const narrow = () => window.matchMedia('(max-width: 900px)').matches;
  const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  async function api(action, payload) {
    let res, body = null;
    try {
      res = await fetch('/api/written-bank', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, payload: payload || {}, user_id: QZ.userId() }) });
    } catch (_) { throw new Error('No connection. Check your internet and try again.'); }
    try { body = await res.json(); } catch (_) { /* not JSON */ }
    if (!res.ok || !body || body.result !== 'success') throw new Error((body && body.message) || `Server error (${res.status}).`);
    return body;
  }

  // ── Maths and wording ─────────────────────────────────────────────────────
  const loadMath = async () => {
    try { await QZ.loadScript('/js/math.js', () => window.CCPC_MATH); await window.CCPC_MATH.ready(); return true; } catch (_) { return false; }
  };
  const mathText = text => `<span class="wq-text">${window.CCPC_MATH ? window.CCPC_MATH.toHtml(W.stackFractions(text)) : esc(text)}</span>`;
  const isBangla = q => { const text = [q.stem, ...q.parts.map(p => p.text)].join(''); return q.version ? q.version === 'Bangla Version' : !text.trim() || W.hasBangla(text); };
  const letters = q => W.LETTERS[isBangla(q) ? 'bn' : 'en'];
  const levelName = (id, bn) => { const l = W.LEVELS.find(x => x.id === id); return l ? (bn ? l.bn : l.en) : ''; };
  const pictureHtml = (url, alt) => (url ? `<img src="${esc(url)}" loading="lazy" alt="${alt}" class="wq-pic">` : '');

  // The question as it reads on a paper. answers: show the model answers too.
  function bodyHtml(q, { answers = false } = {}) {
    const bn = isBangla(q), L = letters(q);
    const answer = p => (answers && p.answer ? `<div class="wq-answer"><b>${bn ? 'উত্তর' : 'Answer'}:</b> ${mathText(p.answer)}</div>` : '');
    if (q.kind === 'sq') {
      const p = q.parts[0] || W.blankPart();
      return `<div class="qz-font wq-q">${mathText(p.text)}${pictureHtml(p.image, 'Question picture')}${answer(p)}</div>`;
    }
    return `<div class="qz-font wq-q">
      ${q.stem || q.image ? `<div class="wq-stem">${mathText(q.stem)}${pictureHtml(q.image, 'Stem picture')}</div>` : ''}
      <ol class="wq-parts">${q.parts.map((p, i) => `<li><b class="wq-letter">${L[i]}.</b><div class="wq-part">${mathText(p.text)}${pictureHtml(p.image, 'Part picture')}${answer(p)}</div>
        <span class="wq-mark" title="${esc(levelName(p.level, false))}">${bn ? W.bnNum(p.marks || 0) : p.marks || 0}</span></li>`).join('')}</ol>
    </div>`;
  }
  // A pair shows both versions, side by side on a desktop and one under the other on a phone.
  const pairBody = (q, opts) => (q.twin ? `<div class="wq-pair">${W.bothOf(q).map(x => `<section><p class="wq-quiet">${esc([x.version, x.chapter].join(' · '))}</p>${bodyHtml(x, opts)}</section>`).join('')}</div>` : bodyHtml(q, opts));
  const chip = (text, tone) => `<span class="qz-chip ${tone}">${esc(text)}</span>`;
  const chips = q => [
    chip(`${q.class_name} · ${q.subject}`, 'bg-indigo-50 text-indigo-700'),
    q.twin ? chip('BV + EV', 'bg-emerald-100 text-emerald-800') : q.version ? chip(q.version, 'bg-slate-100 text-slate-600') : '',
    chip([q.chapter, q.topic].filter(Boolean).join(' › '), 'bg-sky-50 text-sky-700'),
    q.section ? chip(q.section, 'bg-teal-50 text-teal-700') : '',
    q.source ? chip(q.source, 'bg-amber-50 text-amber-800') : '',
    q.difficulty ? chip(q.difficulty[0].toUpperCase() + q.difficulty.slice(1), 'bg-slate-100 text-slate-600') : '',
    chip(many(Number(W.totalMarks(q)), 'mark'), 'bg-amber-50 text-amber-800'),
    q.used_count ? chip(`In ${many(q.used_count, 'paper')}`, 'bg-slate-100 text-slate-600') : '',
    q.mine ? (q.is_shared ? chip('Shared with all teachers', 'bg-emerald-50 text-emerald-700') : chip('Private', 'bg-slate-100 text-slate-600')) : chip(`by ${q.created_by_name}`, 'bg-violet-50 text-violet-700'),
    q.archived ? chip('Archived', 'bg-red-50 text-red-700') : '',
  ].join('');

  // ── Switch between the three banks ────────────────────────────────────────
  const lastKind = () => { try { const k = localStorage.getItem('qzBankKind'); return KINDS.some(x => x[0] === k) ? k : 'mcq'; } catch (_) { return 'mcq'; } };
  const kinds = now => `<div class="wq-kinds" role="tablist" aria-label="Kind of question">${KINDS.map(([k, en, bn]) => `<button type="button" role="tab" aria-selected="${k === now}" data-kind="${k}" class="${k === now ? 'on' : ''}"><b>${en}</b><small class="qz-font">${bn}</small></button>`).join('')}</div>`;
  function bindKinds(root, host) {
    root.addEventListener('click', e => {
      const b = e.target.closest('.wq-kinds [data-kind]');
      if (!b || b.classList.contains('on')) return;
      try { localStorage.setItem('qzBankKind', b.dataset.kind); } catch (_) { /* private mode */ }
      QZ.bank.mount(host, b.dataset.kind);
    });
  }

  // ── Page ──────────────────────────────────────────────────────────────────
  const WORDS = {
    cq: { title: 'Creative questions', hint: 'A stem (উদ্দীপক) with its parts ক, খ, গ, ঘ, ready for a board-style paper.', one: 'creative question' },
    sq: { title: 'Short-answer questions', hint: 'Short questions with their answers, 2 marks each in the board pattern.', one: 'short question' },
  };
  const filterCount = () => Object.values(S.filters).filter(Boolean).length + ['section', 'source', 'difficulty', 'archived'].filter(k => S[k]).length;

  function showList() {
    if (QZ.readOnly() && S.scope === 'mine') S.scope = 'all';
    S.phone = narrow();
    S.root = document.createElement('div');
    S.root.className = `wq ${S.phone ? 'wq-phone' : 'wq-desk'} qz-page`;
    S.host.innerHTML = '';
    S.host.appendChild(S.root);
    S.root.innerHTML = S.phone ? phonePage() : deskPage();
    bind();
    renderTabs();
    renderFilters();
    QZ.writtenPaper.draw();
    QZ.icons();
    loadOptions();
    loadList();
  }
  const listSlot = '<div data-head></div><div data-list class="wq-list"></div><div data-pager class="wq-pager"></div>';
  const searchBox = '<input type="search" class="qz-input" data-search placeholder="Search words, chapter or board…" aria-label="Search questions">';

  function deskPage() {
    const ro = QZ.readOnly();
    return `${kinds(S.kind)}
      <header class="wq-top"><div><h2 class="qz-font">${WORDS[S.kind].title}</h2><p>${WORDS[S.kind].hint}</p></div>
        ${ro ? '' : `<div class="wq-actions"><button type="button" class="qz-btn qz-btn-plain" data-act="import">${QZ.icon('upload')} Import Excel</button>
          <button type="button" class="qz-btn qz-btn-primary" data-act="new">${QZ.icon('plus')} New question</button></div>`}</header>
      <div class="qz-tabs" data-tabs role="tablist"></div>
      <div class="wq-cols"><div class="wq-main"><div class="wq-filters">${searchBox}<div data-filters></div></div>${listSlot}</div>
        <aside class="wq-side" data-paper></aside></div>`;
  }
  function phonePage() {
    return `${kinds(S.kind)}
      <div class="wq-tabs-phone" data-tabs role="tablist"></div>
      <div class="wq-search-phone">${searchBox}<button type="button" class="qz-btn qz-btn-plain" data-act="filters" aria-label="Filters">${QZ.icon('sliders-horizontal')}<span data-count></span></button>
        ${QZ.readOnly() ? '' : `<button type="button" class="qz-btn qz-btn-plain" data-act="import" aria-label="Import Excel">${QZ.icon('upload')}</button>`}</div>
      ${listSlot}
      <div class="wq-dock"><div data-paper></div>${QZ.readOnly() ? '' : `<button type="button" class="qz-btn qz-btn-primary wq-add" data-act="new">${QZ.icon('plus')} New</button>`}</div>`;
  }

  function renderTabs() {
    const ro = QZ.readOnly();
    const tabs = ro ? [['all', 'All teachers']] : [['mine', 'Mine'], ['shared', 'Shared by others']];
    if (S.canReview && !ro) tabs.push(['review', 'To review']);
    if (S.canSeeAll && !ro) tabs.push(['all', 'All teachers']);
    S.root.querySelector('[data-tabs]').innerHTML = tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${S.scope === k}" data-act="scope" data-v="${k}" class="qz-tab ${S.scope === k ? 'on' : 'bg-white border border-slate-200'}">${l}</button>`).join('');
  }
  const pickList = (key, blank, values) => `<select class="qz-input" data-pick="${key}" aria-label="${blank}"><option value="">${blank}</option>${values.map(v => { const [id, l] = Array.isArray(v) ? v : [v, v]; return `<option value="${esc(id)}" ${S[key] === id ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
  const filterHtml = () => `<div class="wq-grid">${QZ.filterSelects(S.tags, S.filters)}
      ${pickList('section', 'All sections', S.sections)}${pickList('source', 'Any source', S.sources)}${pickList('difficulty', 'Any difficulty', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']])}</div>
    <div class="wq-more">${S.scope === 'mine' ? QZ.switchHtml('data-archived', S.archived, 'Show archived') : ''}${filterCount() ? '<button type="button" data-act="clear" class="wq-link">Clear filters</button>' : ''}</div>`;
  function renderFilters() {
    if (!alive()) return;
    const inline = S.root.querySelector('[data-filters]'), sheet = document.querySelector('#wqFilterModal [data-body]'), count = S.root.querySelector('[data-count]');
    if (inline) inline.innerHTML = filterHtml();
    if (sheet) sheet.innerHTML = filterHtml();
    if (count) count.textContent = filterCount() || '';
  }

  async function loadOptions() {
    try {
      const r = await api('written_options', { kind: S.kind, scope: S.scope });
      if (!alive()) return;
      Object.assign(S, { tags: r.tags, sections: r.sections, sources: r.sources, patterns: r.patterns, canSeeAll: r.can_see_all, canReview: r.can_review, canSetPatterns: r.can_set_patterns });
      renderTabs(); renderFilters(); QZ.writtenPaper.draw();
    } catch (err) { QZ.fail(err); }
  }
  async function loadList() {
    if (!alive()) return;
    const token = ++S.token, list = S.root.querySelector('[data-list]');
    if (S.rows.length) list.classList.add('opacity-50'); else list.innerHTML = '<div class="wq-wait"><span class="qz-spin"></span></div>';
    try {
      const [r] = await Promise.all([api('list_written', {
        kind: S.kind, scope: S.scope, filters: S.filters, section: S.section, source: S.source, difficulty: S.difficulty, archived: S.archived, search: S.search, page: S.page, page_size: PAGE_SIZE,
      }), loadMath()]);
      if (token !== S.token || !alive()) return;
      if (!r.questions.length && S.page > 0) { S.page = 0; loadList(); return; }
      S.rows = r.questions; S.total = r.total;
      r.questions.forEach(q => { S.cache.set(q.id, q); if (q.twin) S.cache.set(q.twin.id, q.twin); });
      renderList();
    } catch (err) {
      if (token !== S.token || !alive()) return;
      list.innerHTML = `<div class="wq-error" role="alert">${esc(err.message)} <button type="button" data-act="retry" class="wq-link">Try again</button></div>`;
    } finally { list.classList.remove('opacity-50'); }
  }
  const refresh = () => { loadOptions(); loadList(); };

  const btn = (act, id, icon, label, tone) => `<button type="button" data-act="${act}" data-id="${id}" class="qz-btn ${tone || 'qz-btn-plain'}">${QZ.icon(icon, 'h-3.5 w-3.5')} ${label}</button>`;
  function rowActions(q) {
    if (QZ.readOnly()) return '';
    return [
      q.mine ? btn('share', q.id, q.is_shared ? 'lock' : 'users', q.is_shared ? 'Make private' : 'Share') : btn('copy', q.id, 'copy-plus', 'Copy to my bank'),
      q.may_archive ? btn('archive', q.id, q.archived ? 'archive-restore' : 'archive', q.archived ? 'Restore' : 'Archive') : '',
      ...W.bothOf(q).map(x => (x.may_edit ? btn('edit', x.id, 'pencil', !q.twin ? 'Edit' : x.version === 'Bangla Version' ? 'Edit Bangla' : 'Edit English') : '')),
    ].join('');
  }
  const paperButton = q => (QZ.readOnly() || q.archived ? '' : QZ.writtenPaper.has(q.id) ? btn('paper', q.id, 'check', 'On the paper', 'qz-btn-go') : btn('paper', q.id, 'list-plus', 'Add to paper', 'qz-btn-primary'));

  const deskCard = q => {
    const open = S.open.has(q.id), has = W.bothOf(q).some(x => x.parts.some(p => p.answer));
    return `<article class="wq-card" data-row="${q.id}"><div class="wq-chips">${chips(q)}</div>${pairBody(q, { answers: open })}
      <footer>${has ? `<button type="button" class="wq-link" data-act="answers" data-id="${q.id}" aria-expanded="${open}">${open ? 'Hide answers' : 'Show answers'}</button>` : '<span class="wq-quiet">No answer written</span>'}<span class="wq-grow"></span>${rowActions(q)}${paperButton(q)}</footer></article>`;
  };
  const phoneRow = q => {
    const on = QZ.writtenPaper.has(q.id), first = q.kind === 'sq' ? (q.parts[0] || {}).text : q.stem || (q.parts[0] || {}).text;
    return `<div class="wq-row" data-row="${q.id}"><button type="button" class="wq-row-main" data-act="view" data-id="${q.id}"><span class="wq-row-text qz-font">${mathText(first)}</span>
      <small>${esc([q.class_name, q.subject, q.chapter].join(' · '))}</small><small>${esc([q.twin ? 'BV + EV' : '', many(W.totalMarks(q), 'mark'), q.source, q.mine ? (q.is_shared ? 'Shared' : 'Private') : q.created_by_name, q.archived ? 'Archived' : ''].filter(Boolean).join(' · '))}</small></button>
      ${QZ.readOnly() || q.archived ? '' : `<button type="button" class="wq-row-add ${on ? 'on' : ''}" data-act="paper" data-id="${q.id}" aria-pressed="${on}" aria-label="${on ? 'Take off the paper' : 'Add to paper'}">${QZ.icon(on ? 'check' : 'plus')}</button>`}</div>`;
  };
  function renderList() {
    if (!alive()) return;
    const list = S.root.querySelector('[data-list]'), filtered = filterCount() || S.search;
    list.innerHTML = S.rows.length ? S.rows.map(S.phone ? phoneRow : deskCard).join('') : `<div class="wq-empty"><p class="qz-font">${filtered ? 'Nothing matches' : S.scope === 'mine' ? `No ${WORDS[S.kind].one}s yet` : 'Nothing here yet'}</p>
      <small>${filtered ? 'Try fewer filters or another word.' : S.scope === 'mine' ? 'Write the first one, or bring many at once from Excel.' : 'Questions that teachers share are listed here.'}</small>
      ${filtered ? '<button type="button" class="qz-btn qz-btn-plain" data-act="clear">Clear filters</button>' : S.scope === 'mine' && !QZ.readOnly() ? '<button type="button" class="qz-btn qz-btn-primary" data-act="new">New question</button>' : ''}</div>`;
    S.root.querySelector('[data-head]').innerHTML = S.total ? `<p class="wq-quiet">${many(S.total, WORDS[S.kind].one)}${S.rows.some(q => q.twin) ? ' (a BV + EV pair counts once)' : ''}</p>` : '';
    const pages = Math.ceil(S.total / PAGE_SIZE);
    S.root.querySelector('[data-pager]').innerHTML = pages > 1 ? `<button type="button" class="qz-btn qz-btn-plain" data-act="page" data-v="-1" ${S.page ? '' : 'disabled'}>‹ Newer</button><span>Page ${S.page + 1} of ${pages}</span><button type="button" class="qz-btn qz-btn-plain" data-act="page" data-v="1" ${S.page < pages - 1 ? '' : 'disabled'}>Older ›</button>` : '';
    QZ.icons();
  }

  function viewSheet(q) {
    const m = QZ.modal({ id: 'wqViewModal', title: q.kind === 'cq' ? 'Creative question' : 'Short-answer question', size: 'lg', html: `<div class="wq"><div class="wq-chips">${chips(q)}</div>${pairBody(q, { answers: true })}</div>`, footer: `<div class="wq wq-sheet-foot">${rowActions(q)}${paperButton(q)}</div>` });
    m.foot.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b) return; if (b.dataset.act !== 'archive' && b.dataset.act !== 'share') m.close(); act(b, m.close); });
  }

  async function act(b, done) {
    const id = Number(b.dataset.id), q = S.cache.get(id), v = b.dataset.v;
    const change = (action, payload, said) => QZ.busy(b, async () => { const r = await api(action, payload); QZ.toast(said(r)); if (done) done(); refresh(); });
    switch (b.dataset.act) {
      case 'scope': S.scope = v; S.page = 0; S.rows = []; Object.assign(S, { filters: emptyFilters(), section: '', source: '', archived: false }); renderTabs(); refresh(); break;
      case 'page': S.page += Number(v); S.rows = []; loadList(); S.root.scrollIntoView({ block: 'start' }); break;
      case 'retry': loadList(); break;
      case 'clear': Object.assign(S, { filters: emptyFilters(), section: '', source: '', difficulty: '', archived: false, search: '', page: 0 }); S.root.querySelector('[data-search]').value = ''; renderFilters(); loadList(); break;
      case 'filters': { const m = QZ.modal({ id: 'wqFilterModal', title: 'Filters', html: '', footer: '<button type="button" class="qz-btn qz-btn-primary" data-x>Show questions</button>' }); m.body.classList.add('wq'); m.body.addEventListener('change', onFilter); m.body.addEventListener('click', e => { const x = e.target.closest('[data-act]'); if (x) act(x); }); renderFilters(); break; }
      case 'answers': if (S.open.has(id)) S.open.delete(id); else S.open.add(id); renderList(); break;
      case 'view': if (q) viewSheet(q); break;
      case 'new': openEditor(null); break;
      case 'edit': if (q) openEditor(q); break;
      case 'import': openImport(); break;
      case 'paper': if (q) { QZ.writtenPaper.toggle(q); renderList(); } break;
      case 'copy': change('copy_written', { ids: [id] }, () => 'Copied to your bank'); break;
      case 'share': change('share_written', { ids: [id], shared: !q.is_shared }, () => (q.is_shared ? 'Only you can see it now' : 'Every teacher can use it now')); break;
      case 'archive': change('archive_written', { ids: [id], archived: !q.archived }, () => (q.archived ? 'Restored' : 'Archived')); break;
      default: QZ.writtenPaper.act(b);
    }
  }
  function onFilter(e) {
    const t = e.target;
    if (t.dataset.filter) QZ.applyFilter(S.filters, t.dataset.filter, t.value, S.tags);
    else if (t.dataset.pick) S[t.dataset.pick] = t.value;
    else if (t.hasAttribute('data-archived')) S.archived = t.checked;
    else return;
    S.page = 0; renderFilters(); loadList();
  }
  function bind() {
    bindKinds(S.root, S.host);
    const search = QZ.debounce(v => { if (v !== S.search) { S.search = v; S.page = 0; loadList(); } }, 350);
    S.root.querySelector('[data-search]').value = S.search;
    S.root.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) { e.preventDefault(); act(b); } });
    S.root.addEventListener('input', e => { if (e.target.hasAttribute('data-search')) search(e.target.value.trim()); });
    S.root.addEventListener('change', onFilter);
  }
  // A turned phone or a resized window gets the other layout, but never in the middle of writing.
  window.matchMedia('(max-width: 900px)').addEventListener('change', () => { if (alive() && S.root.classList.contains('wq') && !document.querySelector('[data-wq-editor]')) showList(); });

  // ── Editor ────────────────────────────────────────────────────────────────
  const MATH_KEYS = [['<span class="wq-frac"><i>x</i><i>y</i></span>', 'fraction'], ['x²', '$x^{2}$'], ['x₁', '$x_{1}$'], ['√', '$\\sqrt{x}$'], ['∠', '$\\angle ABC$'], ['θ', '$\\theta$'], ['°', '°']];
  // Two boxes, one over the other with the line between, as the fraction will look. Selected text like x/y fills them.
  function askFraction(selected, put) {
    const [top = '', under = ''] = selected.replace(/\$/g, '').split('/').map(t => t.trim());
    const m = QZ.modal({ id: 'wqFractionModal', title: 'Fraction', size: 'sm', html: `<div class="wq wq-fraction"><input class="qz-input" data-top value="${esc(top)}" placeholder="x" aria-label="Top of the fraction" autocomplete="off"><hr><input class="qz-input" data-under value="${esc(under)}" placeholder="y" aria-label="Bottom of the fraction" autocomplete="off"></div>`, footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" data-ok>Insert</button>' });
    const a = m.body.querySelector('[data-top]'), b = m.body.querySelector('[data-under]');
    const ok = () => { const x = a.value.trim(), y = b.value.trim(); if (!x || !y) { (x ? b : a).focus(); return; } m.close(); put(`$\\frac{${x}}{${y}}$`); };
    m.foot.querySelector('[data-ok]').addEventListener('click', ok);
    m.body.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (e.target === a && !b.value.trim()) b.focus(); else ok(); } });
    (top ? b : a).focus();
  }
  const sources = () => [...new Set([...S.sources, ...BOARDS.map(b => `${b} Board ${new Date().getFullYear() - 1}`)])];

  function openEditor(q) {
    const phone = narrow(), filters = S.filters;
    const seed = q ? QZ.clone(q) : { kind: S.kind, ...filters, version: '', section: S.section, source: '', difficulty: '', stem: '', image: null, is_shared: false, parts: null };
    const pattern = () => W.patternFor(seed.class_name, seed.subject, S.patterns);
    const fresh = () => (S.kind === 'sq' ? [W.blankPart('', (pattern().sq || { marks: 2 }).marks)] : W.partsFor(pattern().format));
    delete seed.twin;
    if (!seed.parts) seed.parts = fresh();
    seed.kind = q ? q.kind : S.kind;
    let dirty = false, uploading = 0, touched = !!q, timer = null, suggest = { tags: [], classes: [] };
    const root = document.createElement('div');
    root.className = `wq wq-edit ${phone ? 'wq-phone' : 'wq-desk'} qz-page`;
    root.setAttribute('data-wq-editor', '');
    S.host.innerHTML = '';
    S.host.appendChild(root);
    const $ = s => root.querySelector(s);
    const field = (label, html, hint) => `<div class="wq-field"><span class="qz-label">${label}</span>${html}${hint ? `<small>${hint}</small>` : ''}</div>`;
    root.innerHTML = `
      <div class="wq-edit-head"><button type="button" class="qz-btn qz-btn-plain" data-e="back">‹ Back</button><h2 class="qz-font">${q ? 'Edit' : 'New'} ${WORDS[seed.kind].one}</h2>
        ${phone ? '<div class="wq-flip" role="tablist"><button type="button" class="on" data-e="tab" data-v="write">Write</button><button type="button" data-e="tab" data-v="look">Preview</button></div>' : ''}</div>
      <div class="wq-cols"><div class="wq-main" data-pane="write">
        <section class="wq-box"><div class="wq-grid">
          ${field('Class', '<div data-c="class_name"></div>')}${field('Subject', '<div data-c="subject"></div>')}${field('Chapter', '<div data-c="chapter"></div>')}${field('Topic (optional)', '<div data-c="topic"></div>')}
          ${field('Version', QZ.versionSelect('data-f="version"', seed.version || '', 'Not set'))}${field('Section (বিভাগ)', '<div data-c="section"></div>')}${field('Source', '<div data-c="source"></div>')}
          ${field('Difficulty', `<select class="qz-input" data-f="difficulty" aria-label="Difficulty"><option value="">Not set</option>${[['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']].map(([v, l]) => `<option value="${v}" ${seed.difficulty === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
        </div></section>
        <p class="wq-keys"><span>Maths:</span>${MATH_KEYS.map(([l, t]) => `<button type="button" data-e="key" data-v="${esc(t)}" title="${t === 'fraction' ? 'Fraction: x over y' : esc(t)}" aria-label="${t === 'fraction' ? 'Insert a fraction' : esc(t)}">${l}</button>`).join('')}<small>Equations go between $ signs: $x/y$ becomes a fraction.</small></p>
        <div data-body></div>
      </div><aside class="wq-side ${phone ? 'hidden' : ''}" data-pane="look"><div class="wq-box wq-look"><span class="qz-label">On the paper</span><div data-look></div></div></aside></div>
      <div class="wq-save"><span data-problem class="wq-quiet" role="status"></span>${!q || q.mine ? QZ.switchHtml('data-share', !!seed.is_shared, phone ? 'Share' : 'Share with all teachers') : ''}
        ${q ? '' : `<button type="button" class="qz-btn qz-btn-plain" data-e="again">${phone ? 'Save + next' : 'Save and add another'}</button>`}<button type="button" class="qz-btn qz-btn-primary" data-e="save">Save</button></div>`;

    const area = (attrs, value, rows, place) => `<textarea class="qz-input qz-font" rows="${rows}" ${attrs} placeholder="${esc(place)}" aria-label="${esc(place)}">${esc(value)}</textarea>`;
    const picture = (at, url) => `<div class="wq-pic-edit">${url ? `<span class="qz-thumb"><img src="${esc(url)}" alt="Picture"><button type="button" data-e="unpic" data-at="${at}" aria-label="Remove picture">✕</button></span>` : `<button type="button" class="wq-link" data-e="pic" data-at="${at}">${QZ.icon('image-plus', 'h-4 w-4')} Add picture</button>`}</div>`;
    function drawBody() {
      const L = letters(seed);
      const part = (p, i) => `<section class="wq-box" data-part="${i}"><div class="wq-part-head"><b class="wq-letter qz-font">${L[i]}</b>
          <select class="qz-input" data-p="level" data-i="${i}" aria-label="Skill of part ${L[i]}"><option value="">Skill not set</option>${W.LEVELS.map(l => `<option value="${l.id}" ${p.level === l.id ? 'selected' : ''}>${l.en} (${l.bn})</option>`).join('')}</select>
          <label class="wq-marks"><input type="number" class="qz-input" min="0.5" step="0.5" data-p="marks" data-i="${i}" value="${p.marks || ''}" aria-label="Marks of part ${L[i]}"> marks</label>
          ${seed.parts.length > 2 ? `<button type="button" class="wq-x" data-e="drop" data-i="${i}" aria-label="Remove part ${L[i]}">✕</button>` : ''}</div>
          ${area(`data-p="text" data-i="${i}"`, p.text, 2, 'Question')}${picture(i, p.image)}${area(`data-p="answer" data-i="${i}"`, p.answer, 2, 'Model answer or marking notes (optional)')}</section>`;
      const now = W.FORMATS.find(f => f.parts.length === seed.parts.length && f.parts.every(([l, m], i) => seed.parts[i].marks === m));
      $('[data-body]').innerHTML = seed.kind === 'sq' ? `<section class="wq-box">${area('data-p="text" data-i="0"', seed.parts[0].text, 3, 'Question')}${picture(0, seed.parts[0].image)}
          ${area('data-p="answer" data-i="0"', seed.parts[0].answer, 3, 'Model answer (optional)')}<label class="wq-marks"><input type="number" class="qz-input" min="0.5" step="0.5" data-p="marks" data-i="0" value="${seed.parts[0].marks || ''}" aria-label="Marks"> marks</label></section>`
        : `<section class="wq-box"><span class="qz-label">Stem (উদ্দীপক)</span>${area('data-f="stem"', seed.stem, 5, 'The passage, situation, data or figure')}${picture('stem', seed.image)}</section>
          <div class="wq-format"><label><span class="qz-label">How the marks are split</span><select class="qz-input" data-format aria-label="How the marks are split">${W.FORMATS.map(f => `<option value="${f.id}" ${now && now.id === f.id ? 'selected' : ''}>${f.label}</option>`).join('')}<option value="" ${now ? '' : 'selected'}>My own</option></select></label><span data-total></span></div>
          ${seed.parts.map(part).join('')}${seed.parts.length < 5 ? `<button type="button" class="wq-link" data-e="more">+ Add a part</button>` : ''}`;
      QZ.icons();
      look();
    }
    function look() {
      const total = $('[data-total]'), sum = W.totalMarks(seed), want = (pattern().cq || { marks: 10 }).marks;
      if (total) { total.textContent = `Total ${sum} of ${want}`; total.className = sum === want ? 'wq-ok' : 'wq-warn'; }
      root.querySelectorAll('.wq-part-head .wq-letter').forEach((el, i) => { el.textContent = letters(seed)[i]; });
      clearTimeout(timer);
      timer = setTimeout(() => { if (root.isConnected) $('[data-look]').innerHTML = bodyHtml(seed, { answers: true }); }, 200);
    }
    const changed = () => { dirty = true; $('[data-problem]').textContent = ''; look(); };

    // the dropdowns that also take a new name
    const combos = {};
    const combo = (key, options) => { combos[key] = QZ.combo($(`[data-c="${key}"]`), { value: seed[key], label: key.replace('_name', ''), placeholder: 'Choose or type', options, onChange: v => { seed[key] = v; changed(); if (key === 'class_name' || key === 'subject') repattern(); } }); };
    const known = level => QZ.tagValues([...suggest.tags, ...S.tags], level, { class_name: seed.class_name, subject: seed.subject, chapter: seed.chapter });
    combo('class_name', () => QZ.classOptions(suggest));
    combos.subject = QZ.subjectSelect($('[data-c="subject"]'), { value: seed.subject, className: () => seed.class_name, onChange: v => { seed.subject = v; changed(); repattern(); } });
    combo('chapter', () => known('chapter'));
    combo('topic', () => known('topic'));
    combo('section', () => [...new Set([...((pattern().cq || {}).sections || []).map(s => s.name), ...S.sections])]);
    combo('source', sources);
    // A new, still empty question follows the board's split for its subject.
    function repattern() { if (!touched && !seed.parts.some(p => p.text || p.answer)) { seed.parts = fresh(); drawBody(); } }

    async function save(again) {
      if (uploading) { QZ.toast('A picture is still uploading.', 'info'); return; }
      Object.keys(combos).forEach(k => { const v = combos[k].input.value.trim(); if (v !== (seed[k] || '')) seed[k] = v; });
      const why = W.problem(W.cleanWritten(seed));
      if (why) { $('[data-problem]').textContent = why; $('[data-problem]').className = 'wq-warn'; return; }
      const r = await api('save_written', { questions: [{ ...seed, id: q ? q.id : undefined }] });
      dirty = false;
      QZ.forgetSuggest();
      if (q) QZ.writtenPaper.reload();
      if (r.unpaired) QZ.toast('Saved. The two versions no longer match in parts or marks, so they are not a pair now.', 'info');
      else QZ.toast(again ? 'Saved. Write the next one.' : 'Saved');
      if (!again) { leave(); return; }
      Object.assign(seed, { stem: '', image: null, parts: seed.parts.map(p => W.blankPart(p.level, p.marks)) });
      drawBody();
      $('[data-body] textarea').focus();
    }
    const leave = () => { QZ.dropBack(goBack); showList(); };
    async function goBack() {
      if (!root.isConnected) return;
      if (dirty && !(await QZ.confirm('Leave without saving this question?'))) { QZ.pushBack(goBack); return; }
      leave();
    }
    QZ.pushBack(goBack);

    let lastBox = null;
    root.addEventListener('focusin', e => { if (e.target.tagName === 'TEXTAREA') lastBox = e.target; });
    root.addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.f) seed[t.dataset.f] = t.value;
      else if (t.dataset.p) { seed.parts[t.dataset.i][t.dataset.p] = t.dataset.p === 'marks' ? Number(t.value) || 0 : t.value; if (t.dataset.p === 'marks') { touched = true; const f = $('[data-format]'); if (f) f.value = (W.FORMATS.find(x => x.parts.length === seed.parts.length && x.parts.every(([, m], i) => m === seed.parts[i].marks)) || { id: '' }).id; } } else return;
      changed();
    });
    root.addEventListener('change', e => {
      const t = e.target;
      if (t.hasAttribute('data-share')) { seed.is_shared = t.checked; dirty = true; }
      if (t.hasAttribute('data-format') && t.value) {
        touched = true;
        const next = W.partsFor(t.value), lost = seed.parts.slice(next.length).some(p => p.text || p.answer);
        const go = () => { seed.parts = next.map((p, i) => ({ ...(seed.parts[i] || p), level: p.level, marks: p.marks })); dirty = true; drawBody(); };
        if (lost) QZ.confirm('This split has fewer parts. Remove the extra ones you wrote?').then(ok => (ok ? go() : drawBody())); else go();
      }
    });
    root.addEventListener('click', async e => {
      const b = e.target.closest('[data-e]');
      if (!b) return;
      const at = b.dataset.at, set = (key, url) => { if (key === 'stem') seed.image = url; else if (seed.parts[key]) seed.parts[key].image = url; };
      switch (b.dataset.e) {
        case 'back': goBack(); break;
        case 'tab': root.querySelectorAll('.wq-flip button').forEach(x => x.classList.toggle('on', x === b)); root.querySelectorAll('[data-pane]').forEach(x => x.classList.toggle('hidden', x.dataset.pane !== b.dataset.v)); break;
        case 'save': case 'again': QZ.busy(b, () => save(b.dataset.e === 'again')); break;
        case 'more': touched = true; seed.parts.push(W.blankPart('', 1)); dirty = true; drawBody(); break;
        case 'drop': touched = true; seed.parts.splice(Number(b.dataset.i), 1); dirty = true; drawBody(); break;
        case 'unpic': set(at, null); dirty = true; drawBody(); break;
        case 'pic': {
          const file = await QZ.pickFile('image/*');
          if (!file) break;
          uploading++; b.innerHTML = '<span class="qz-spin"></span> Uploading…';
          try { set(at, await QZ.uploadImage(file)); dirty = true; } catch (err) { QZ.fail(err); } finally { uploading--; if (root.isConnected) drawBody(); }
          break;
        }
        case 'key': {
          const box = lastBox && lastBox.isConnected ? lastBox : $('[data-body] textarea'), from = box.selectionStart, to = box.selectionEnd;
          const put = text => {
            // already between two $ signs: the new piece joins that equation
            const inside = (box.value.slice(0, from).split('\n').pop().match(/\$/g) || []).length % 2 === 1;
            box.focus(); box.setRangeText(inside ? text.replace(/^\$|\$$/g, '') : text, from, to, 'end'); box.dispatchEvent(new Event('input', { bubbles: true }));
          };
          if (b.dataset.v === 'fraction') askFraction(box.value.slice(from, to), put); else put(b.dataset.v);
          break;
        }
        default:
      }
    });
    drawBody();
    QZ.loadSuggest().then(r => { suggest = r; }).catch(() => { /* typing still works */ });
    loadMath().then(() => { if (root.isConnected) look(); });
    window.scrollTo({ top: 0 });
  }

  // ── Excel ─────────────────────────────────────────────────────────────────
  const HELP = [
    ['Sheet', 'Use "Creative" for questions with a stem and parts, "Short answer" for one-line questions. Delete the sample rows first.'],
    ['Must be filled', 'Class, Subject, Chapter and the question text. A creative question also needs its Stem and at least two parts.'],
    ['Pair', 'For a question in both versions: write it on two rows, one Bangla Version and one English Version, with the same code on both (P1 and P1, then P2 and P2). One tick then takes both for a paper. The two rows need the same Class, Subject, number of parts and marks. Leave empty for a question in one version.'],
    ['Marks', 'Left empty, 4 parts take 1, 2, 3, 4 and 3 parts take 2, 4, 4. A short question takes 2.'],
    ['Section', 'The board group, such as বীজগণিত, জ্যামিতি, গদ্য, কবিতা. Leave empty if the subject has none.'],
    ['Maths', 'Write equations between dollar signs: $x/y$ (drawn as a fraction), $x^{2}$, $\\sqrt{x}$.'],
    ['Source', 'For example: Dhaka Board 2025, Half Yearly 2026.'], ['Difficulty', 'easy, medium or hard.'],
    ['Pictures', 'Import the text first, then open the question and add its picture.'],
  ];
  const SAMPLES = {
    cq: [
      { pair: 'P1', kind: 'cq', class_name: 'Nine', subject: 'Physics', version: 'Bangla Version', chapter: 'গতি', topic: '', section: '', stem: 'একটি গাড়ি স্থির অবস্থান থেকে $2\\text{ m/s}^{2}$ সুষম ত্বরণে চলতে শুরু করল।', parts: [{ text: 'ত্বরণ কী?', marks: 1, answer: '' }, { text: 'সরণ ও দূরত্ব এক নয় কেন?', marks: 2, answer: '' }, { text: '5 সেকেন্ড পর গাড়িটির বেগ কত?', marks: 3, answer: '$10\\text{ m/s}$' }, { text: 'প্রথম 5 সেকেন্ডে গাড়িটি 30 m পথ পার হবে কি? বিশ্লেষণ কর।', marks: 4, answer: '' }], source: '', difficulty: 'medium' },
      { pair: 'P1', kind: 'cq', class_name: 'Nine', subject: 'Physics', version: 'English Version', chapter: 'Motion', topic: '', section: '', stem: 'A car starts from rest with a uniform acceleration of $2\\text{ m/s}^{2}$.', parts: [{ text: 'What is acceleration?', marks: 1, answer: '' }, { text: 'Why are displacement and distance not the same?', marks: 2, answer: '' }, { text: 'What is the velocity of the car after 5 seconds?', marks: 3, answer: '$10\\text{ m/s}$' }, { text: 'Will the car cover 30 m in the first 5 seconds? Analyse.', marks: 4, answer: '' }], source: '', difficulty: 'medium' },
      { kind: 'cq', class_name: 'Nine', subject: 'Mathematics', version: 'Bangla Version', chapter: 'বীজগাণিতিক রাশি', topic: '', section: 'বীজগণিত', stem: '$x+\\frac{1}{x}=4$ একটি বীজগাণিতিক সমীকরণ।', parts: [{ text: '$x^{2}-4x$ এর মান কত?', marks: 2, answer: '$-1$' }, { text: 'প্রমাণ কর যে, $x^{3}+\\frac{1}{x^{3}}=52$।', marks: 4, answer: '' }, { text: '$x^{4}+\\frac{1}{x^{4}}$ এর মান নির্ণয় কর।', marks: 4, answer: '$194$' }], source: '', difficulty: 'medium' },
      { kind: 'cq', class_name: 'Nine', subject: 'Biology', version: 'English Version', chapter: 'Cell and Tissue', topic: '', section: '', stem: 'Rafi looked at an onion peel and a cheek cell under a microscope.', parts: [{ text: 'What is a cell?', marks: 1, answer: '' }, { text: 'Why is the mitochondrion called the power house of the cell?', marks: 2, answer: '' }, { text: 'Draw and label the first cell Rafi saw.', marks: 3, answer: '' }, { text: 'Compare the two cells of the stem.', marks: 4, answer: '' }], source: '', difficulty: 'easy' },
    ],
    sq: [
      { pair: 'P1', kind: 'sq', class_name: 'Nine', subject: 'Physics', version: 'Bangla Version', chapter: 'গতি', topic: '', section: '', parts: [{ text: 'সরণ ও দূরত্বের মধ্যে দুটি পার্থক্য লেখ।', marks: 2, answer: '' }], source: '', difficulty: 'easy' },
      { pair: 'P1', kind: 'sq', class_name: 'Nine', subject: 'Physics', version: 'English Version', chapter: 'Motion', topic: '', section: '', parts: [{ text: 'Write two differences between displacement and distance.', marks: 2, answer: '' }], source: '', difficulty: 'easy' },
    ],
  };
  async function writeBook(cqRows, sqRows, name, help) {
    await ensureXLSX();
    const X = window.XLSX, wb = X.utils.book_new();
    const add = (title, columns, rows) => { const s = X.utils.aoa_to_sheet([columns, ...rows.map(W.toRow)]); s['!cols'] = columns.map(c => ({ wch: /Stem$|Question$|Answer$/.test(c) ? 42 : 15 })); X.utils.book_append_sheet(wb, s, title); };
    if (cqRows.length) add('Creative', W.CQ_COLUMNS, cqRows);
    if (sqRows.length) add('Short answer', W.SQ_COLUMNS, sqRows);
    if (help) { const s = X.utils.aoa_to_sheet([['Column', 'How to fill'], ...HELP]); s['!cols'] = [{ wch: 18 }, { wch: 110 }]; X.utils.book_append_sheet(wb, s, 'How to fill'); }
    X.writeFile(wb, `${QZ.safeName(name)}.xlsx`);
  }
  function openImport() {
    const m = QZ.modal({
      id: 'wqImportModal', title: 'Import creative and short questions', size: 'lg',
      html: `<div class="wq"><p>Fill the template, then choose the file. Nothing is saved until you press Save.</p><div class="wq-actions"><button type="button" class="qz-btn qz-btn-plain" data-t>${QZ.icon('download')} Download template</button><button type="button" class="qz-btn qz-btn-primary" data-p>${QZ.icon('upload')} Choose Excel file</button></div><div data-out></div></div>`,
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" data-go disabled>Save</button>',
    });
    let good = [], units = []; // a unit is one question, or a pair that must be saved together
    const go = m.foot.querySelector('[data-go]');
    m.body.querySelector('[data-t]').addEventListener('click', e => QZ.busy(e.currentTarget, () => writeBook(SAMPLES.cq, SAMPLES.sq, 'Creative_and_short_question_template', true)));
    m.body.querySelector('[data-p]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      const file = await QZ.pickFile('.xlsx,.xls,.csv');
      if (!file) return;
      await Promise.all([ensureXLSX(), loadMath()]);
      const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const found = wb.SheetNames.map(n => ({ name: n, ...(W.readSheet(window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' })) || { rows: [] }) })).filter(s => s.rows.length);
      const names = window.CCPC_SUBJECTS;
      await names.load();
      const rows = found.flatMap(s => s.rows.map(r => ({ ...r, sheet: s.name })));
      if (names.names('study').length) rows.forEach(r => { const x = r.question, hit = names.find(x.subject); if (hit) x.subject = hit; else if (!r.problem) r.problem = `“${x.subject}” is not on the subject list.`; });
      const bad = rows.filter(r => r.problem);
      good = rows.filter(r => !r.problem).map(r => r.question);
      const n = k => good.filter(x => x.kind === k).length;
      const { pairs, bad: loose } = W.findPairs(good), twin = new Map(pairs.map(([bn, en]) => [bn, en])), second = new Set(pairs.map(p => p[1]));
      units = good.filter(x => !second.has(x)).map(x => (twin.has(x) ? [x, twin.get(x)] : [x]));
      m.body.querySelector('[data-out]').innerHTML = rows.length ? `<p class="${good.length ? 'wq-ok' : 'wq-warn'}">Ready: ${many(n('cq'), 'creative question')} and ${many(n('sq'), 'short question')}.${pairs.length ? ` ${many(pairs.length, 'pair')} in both versions: one tick takes both.` : ''}</p>
        ${loose.length ? `<div class="wq-error"><b>Saved, but not paired:</b><ul>${loose.slice(0, 30).map(x => `<li>${x.kind === 'cq' ? 'Creative' : 'Short answer'}, pair ${esc(x.code)}: ${esc(x.why)}</li>`).join('')}</ul></div>` : ''}
        ${bad.length ? `<div class="wq-error"><b>${many(bad.length, 'row')} will be left out:</b><ul>${bad.slice(0, 30).map(r => `<li>${esc(r.sheet)}, row ${r.line}: ${esc(r.problem)}</li>`).join('')}</ul></div>` : ''}
        ${units.slice(0, 3).map(([x, y]) => `<div class="wq-card">${pairBody({ ...x, twin: y })}</div>`).join('')}${units.length > 3 ? `<p class="wq-quiet">and ${units.length - 3} more</p>` : ''}` : '<p class="wq-warn">No questions found. Use the template’s headings.</p>';
      go.disabled = !good.length;
      go.textContent = good.length ? `Save ${good.length}` : 'Save';
    }).catch(QZ.fail));
    go.addEventListener('click', () => QZ.busy(go, async () => {
      for (let i = 0; i < units.length; i += 50) await api('save_written', { questions: units.slice(i, i + 50).flat() });
      QZ.toast(`${many(good.length, 'question')} saved`); QZ.forgetSuggest(); m.close(); refresh();
    }).catch(QZ.fail));
  }

  // ── Look ──────────────────────────────────────────────────────────────────
  function style() {
    if (document.getElementById('wq-style')) return;
    const s = document.createElement('style');
    s.id = 'wq-style';
    s.textContent = `
.wq-kinds{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:4px;margin:0 0 12px;background:#e0e7ff;border-radius:16px;max-width:640px}
.wq-kinds button{min-height:46px;border-radius:12px;padding:4px 6px;color:#3730a3;line-height:1.15;display:flex;flex-direction:column;align-items:center;justify-content:center}
.wq-kinds b{font-size:13px}.wq-kinds small{font-size:12px;opacity:.85}.wq-kinds .on{background:#312e81;color:#fff}
.wq{color:#0f172a;max-width:1240px;margin:0 auto;padding:12px 0 24px;font-size:14px}.modal-box .wq,.modal-box.wq{padding:0;max-width:none}
.wq-top,.wq-actions,.wq-more,.wq-edit-head,.wq-pager,.wq-format,.wq-part-head,.wq-card footer{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.wq-top{justify-content:space-between;margin-bottom:12px}.wq-top h2,.wq-edit-head h2{font-size:24px;font-weight:800;line-height:1.2}.wq-top p{color:#475569;font-size:13px}
.wq-main,.wq-side{min-width:0}.wq-cols{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:16px;align-items:start;margin-top:12px}.wq-edit .wq-cols{grid-template-columns:minmax(0,1fr) minmax(300px,420px)}
.wq-side{position:sticky;top:12px;max-height:calc(100vh - 110px);overflow-y:auto}
.wq-filters,.wq-card,.wq-box{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:14px}.wq-box{margin-bottom:10px}
.wq-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:8px}.wq-box .wq-grid{margin-top:0;grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}
.wq-more{margin-top:8px;min-height:24px}.wq-list{display:grid;gap:10px;margin-top:8px}.wq-pager{justify-content:center;margin-top:14px;font-size:13px;font-weight:700;color:#475569}
.wq-pager button:disabled{opacity:.4}.wq-chips{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:10px}.wq-card footer{margin-top:12px;gap:6px}.wq-grow{flex:1}
.wq-q{font-size:16px;line-height:1.55;font-weight:500;overflow-wrap:anywhere}.wq-text{white-space:pre-wrap}.wq-stem{margin-bottom:8px}
.wq-parts{display:grid;gap:5px;list-style:none;margin:0;padding:0}.wq-parts li{display:grid;grid-template-columns:22px minmax(0,1fr) auto;gap:6px}.wq-mark{font-weight:700;min-width:18px;text-align:right}
.wq-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.wq-pair>section+section{border-left:1px solid #e2e8f0;padding-left:16px}.wq-pair .wq-quiet{margin-bottom:4px}@media (max-width:900px){.wq-pair{grid-template-columns:minmax(0,1fr)}.wq-pair>section+section{border-left:0;border-top:1px solid #e2e8f0;padding:12px 0 0}}
.wq-pic{display:block;max-width:100%;max-height:220px;margin:8px 0;border-radius:8px}.wq-answer{margin-top:4px;padding:6px 10px;border-radius:10px;background:#ecfdf5;color:#065f46;font-size:14px}
.wq-link{font-weight:800;font-size:13px;color:#4338ca;display:inline-flex;align-items:center;gap:5px;min-height:36px}.wq-quiet{color:#64748b;font-size:13px;font-weight:600}
.wq-ok{color:#047857;font-weight:700;font-size:13px}.wq-warn{color:#b45309;font-weight:700;font-size:13px}.wq-error{background:#fef2f2;color:#991b1b;border-radius:12px;padding:10px 12px;font-size:13px;margin:8px 0}.wq-error ul{margin:4px 0 0 18px;list-style:disc}
.wq-wait,.wq-empty{text-align:center;padding:44px 16px;color:#4338ca}.wq-empty{background:#fff;border:1px dashed #cbd5e1;border-radius:16px;color:#475569;display:grid;justify-items:center;gap:8px}.wq-empty p{font-size:18px;font-weight:800;color:#1e293b}
.wq-field small{color:#64748b;font-size:12px}.wq textarea.qz-input{resize:vertical;font-size:16px;line-height:1.5;font-weight:500;margin-bottom:6px}
.wq-letter{font-weight:800}.wq-part-head{margin-bottom:8px;flex-wrap:nowrap}.wq-part-head .wq-letter{flex:none;width:34px;height:34px;border-radius:10px;background:#312e81;color:#fff;display:flex;align-items:center;justify-content:center;font-size:17px}
.wq-marks{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:700;color:#475569;flex:none}.wq-marks input.qz-input{width:74px}.wq-x{flex:none;width:36px;height:36px;border-radius:10px;color:#64748b}.wq-x:hover{background:#fee2e2;color:#b91c1c}
.wq-keys{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:4px 0 10px;font-size:13px;font-weight:700;color:#475569}.wq-keys button{min-width:38px;min-height:36px;padding:2px 8px;border:1px solid #cbd5e1;border-radius:10px;background:#fff}.wq-keys small{font-weight:500}
.wq-papers{grid-template-columns:minmax(280px,380px) minmax(0,1fr)}.wq-paper-row{width:100%;text-align:left;align-items:center}.wq-paper-row.on{border-color:#4338ca;box-shadow:0 0 0 1px #4338ca}.wq-paper-state{flex:none;padding-right:10px}
.wq-secret{display:flex;gap:8px;align-items:center}.wq-secret input{flex:1;min-width:0}.wq-secret button{min-width:48px;justify-content:center;min-height:44px}.wq-dots:not(:placeholder-shown){-webkit-text-security:disc}
.wq-frac{display:inline-flex;flex-direction:column;line-height:1.05;font-size:13px}.wq-frac i:first-child{border-bottom:1.5px solid currentColor;padding:0 3px 1px}.wq-fraction{display:grid;gap:8px;max-width:220px!important;margin:0 auto}.wq-fraction input{text-align:center;font-size:18px!important}.wq-fraction hr{border:0;border-top:2px solid #0f172a;margin:0}
.wq-format{justify-content:space-between;margin:4px 0 10px}.wq-pic-edit{min-height:36px;margin-bottom:6px}
.wq-save{position:sticky;bottom:10px;z-index:20;display:flex;align-items:center;justify-content:flex-end;gap:10px;flex-wrap:wrap;background:#fff;border:1px solid #cbd5e1;border-radius:16px;padding:10px 14px;box-shadow:0 12px 28px -16px rgba(15,23,42,.5)}.wq-save [data-problem]{flex:1;min-width:120px}
.wq-flip{display:flex;background:#e2e8f0;border-radius:12px;padding:3px;width:100%}.wq-flip button{flex:1;min-height:40px;border-radius:9px;font-weight:800;font-size:13px;color:#475569}.wq-flip .on{background:#fff;color:#1e1b4b}
.wq-phone{padding:8px 0 150px}.wq-phone .wq-cols{display:block}.wq-phone .wq-side{position:static;max-height:none}.wq-phone .wq-box .wq-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.wq-phone .wq-edit-head h2{font-size:18px;flex:1}
.wq-tabs-phone{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px}.wq-tabs-phone .qz-tab{min-height:40px}.wq-search-phone{display:flex;gap:6px;margin:8px 0;position:sticky;top:0;z-index:10;background:inherit}
.wq-row{display:flex;background:#fff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden}.wq-row-main{flex:1;min-width:0;text-align:left;padding:10px 12px;display:grid;gap:3px}.wq-row-main small{color:#475569;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wq-row-text{font-size:16px;line-height:1.4;font-weight:600;max-height:2.9em;overflow:hidden;display:block}.wq-row-add{flex:none;width:52px;border-left:1px solid #e2e8f0;display:flex;align-items:center;justify-content:center;color:#4338ca}.wq-row-add.on{background:#16a34a;color:#fff}
.wq-dock{position:fixed;left:12px;right:12px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:30;display:flex;gap:8px;align-items:center;justify-content:flex-end;pointer-events:none}.wq-dock>*{pointer-events:auto}.wq-dock [data-paper]{flex:1;min-width:0}.wq-dock .qz-btn{min-height:48px}
.wq-sheet-foot{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;width:100%}.wq-phone .wq-save{bottom:calc(76px + env(safe-area-inset-bottom));justify-content:space-between}.wq-phone .wq-save [data-problem]:empty{display:none}.wq-phone .wq-save [data-problem]{flex-basis:100%}
.wq-paper h3{font-size:17px;font-weight:800}.wq-paper ol{margin:8px 0;display:grid;grid-template-columns:minmax(0,1fr);gap:4px}.wq-paper li{display:flex;gap:4px;align-items:center;font-size:13px;background:#f8fafc;border-radius:10px;padding:2px 2px 2px 10px}.wq-paper li>span{flex:1;padding:4px 0;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wq-paper li button{width:34px;height:36px;flex:none;color:#475569;font-weight:800}
.wq-checks{display:grid;gap:3px;margin:8px 0;font-size:13px}.wq-checks p{display:flex;gap:6px}.wq-checks .no{color:#b45309}.wq-checks .yes{color:#047857}
.wq-nums{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.wq-secs{display:grid;gap:6px;margin-top:8px}.wq-secs>div{display:grid;grid-template-columns:minmax(0,1fr) 64px 64px 36px;gap:6px}`;
    document.head.appendChild(s);
  }

  QZ.written = {
    S, api, narrow, kinds, bindKinds, lastKind, loadMath, mathText, bodyHtml, pairBody, isBangla, letters, many, writeBook, renderList, refresh, alive,
    mount(host, kind) {
      QZ.injectStyle(); style();
      if (kind === 'papers') { QZ.papers.mount(host); return; }
      if (S.kind !== kind) Object.assign(S, { kind, filters: emptyFilters(), section: '', source: '', difficulty: '', search: '', archived: false });
      Object.assign(S, { host, rows: [], page: 0 });
      showList();
      QZ.writtenPaper.reload();
    },
  };
  QZ.written.style = style;
  style(); // the switch is also on the MCQ page
})();
