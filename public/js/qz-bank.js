// Question Bank page. Needs qz-common.js, qz-export.js and qz-editor.js.
(function () {
  'use strict';
  const QZ = window.QZ;
  const esc = QZ.esc;
  const PAGE_SIZE = 30;
  const emptyFilters = () => ({ class_name: '', subject: '', chapter: '', topic: '' });
  const PLURAL = { class_name: 'classes', subject: 'subjects', chapter: 'chapters', topic: 'topics' };

  const S = {
    host: null, root: null,
    scope: 'mine', filters: emptyFilters(), type: '', picture: false, search: '', archived: false,
    tags: [], canSeeAll: false, canReview: false, page: 0, total: 0, allIds: [], rows: [],
    selected: new Set(), cache: new Map(), token: 0, tagToken: 0,
    sets: null, // my saved sets
    view: (() => { try { return localStorage.getItem('qzBankView') || 'both'; } catch (_) { return 'both'; } })(), // how pairs show: both | en | bn
    flip: new Map(), // a card's own choice, over the page's
  };
  const alive = () => !!(S.root && S.root.isConnected);
  const isAdmin = () => QZ.roles().includes('Admin');

  // ── Pieces shared with the quiz editor ────────────────────────────────────

  QZ.tagChips = q => `
    <span class="qz-chip bg-indigo-50 text-indigo-700">${esc(q.class_name)} · ${esc(q.subject)}</span>
    ${q.version ? `<span class="qz-chip bg-slate-100 text-slate-600">${esc(String(q.version).replace(/ Version$/, ''))}</span>` : ''}
    <span class="qz-chip bg-sky-50 text-sky-700">${esc(q.chapter)}</span>
    <span class="qz-chip bg-teal-50 text-teal-700">${esc(q.topic)}</span>
    ${q.type === 'multi' ? '<span class="qz-chip bg-fuchsia-50 text-fuchsia-700">Multiple answers</span>' : ''}
    ${q.alt ? '<span class="qz-chip bg-emerald-100 text-emerald-800" title="Students read it in their own language">BV + EV</span>' : q.twin_id ? '<span class="qz-chip bg-emerald-50 text-emerald-700" title="Its Bangla / English twin is linked">↔ Twin linked</span>' : ''}
    <span class="qz-chip bg-amber-50 text-amber-800">${Number(q.marks)} mark${Number(q.marks) > 1 ? 's' : ''}</span>`;

  QZ.questionBody = function (q, opts) {
    const o = opts || {};
    const labels = QZ.LABELS[o.labels || (QZ.hasBangla(q.text) ? 'কখগঘ' : 'ABCD')] || QZ.LABELS.ABCD;
    // o.alt = the same question in the other language, shown in brackets after each wording.
    const alt = o.alt || null;
    const bracket = t => (t ? ` <span class="font-semibold text-slate-500">(${esc(t)})</span>` : '');
    return `
      ${q.text ? `<p class="qz-font text-[15px] font-bold text-slate-800 whitespace-pre-wrap break-words">${esc(q.text)}${alt ? bracket(alt.text) : ''}</p>` : ''}
      ${q.media ? `<div class="mt-2 max-w-sm">${QZ.mediaHtml(q.media)}</div>` : ''}
      ${q.image ? `<img src="${esc(q.image)}" loading="lazy" alt="Question picture" class="mt-2 max-h-40 max-w-full rounded-xl border border-slate-200">` : ''}
      <ul class="grid sm:grid-cols-2 gap-1.5 mt-2">
        ${(q.options || []).map((x, i) => {
          const right = (q.correct || []).includes(x.id);
          return `<li class="flex items-center gap-2 rounded-xl px-2 py-1.5 ${right ? 'bg-emerald-50 ring-1 ring-emerald-300' : 'bg-slate-50'}">
            <span class="qz-opt-letter qz-font" style="background:${QZ.COLORS[i]}">${labels[i]}</span>
            <span class="qz-font text-[13px] font-semibold text-slate-700 min-w-0 break-words">${esc(x.text)}${alt && alt.options && alt.options[i] ? bracket(alt.options[i].text) : ''}${x.image ? `<img src="${esc(x.image)}" loading="lazy" alt="Option picture" class="max-h-16 rounded-lg mt-1">` : ''}</span>
            ${right ? '<span class="ml-auto text-emerald-600 font-black" title="Correct answer" aria-label="Correct answer">✓</span>' : ''}
          </li>`;
        }).join('')}
      </ul>
      ${q.explanation && !o.noExplain ? `<p class="mt-2 text-xs text-slate-500 whitespace-pre-wrap"><b>Why:</b> ${esc(q.explanation)}${alt && alt.explanation ? ` (${esc(alt.explanation)})` : ''}</p>` : ''}`;
  };

  const sameTags = (row, want) => QZ.TAG_LEVELS.every(k => !want[k] || QZ.norm(row[k]) === QZ.norm(want[k]));
  const above = (filters, level) => Object.fromEntries(QZ.TAG_LEVELS.slice(0, QZ.TAG_LEVELS.indexOf(level)).map(k => [k, filters[k]]));

  // The four dependent dropdowns.
  QZ.filterSelects = function (tags, filters) {
    return QZ.TAG_LEVELS.map(level => {
      const parents = above(filters, level);
      const count = value => tags.filter(row => sameTags(row, { ...parents, [level]: value })).reduce((s, r) => s + r.count, 0);
      return `<select class="qz-input" data-filter="${level}" aria-label="${QZ.TAG_NAMES[level]}">
        <option value="">All ${PLURAL[level]}</option>
        ${QZ.tagValues(tags, level, parents).map(v => `<option value="${esc(v)}" ${filters[level] === v ? 'selected' : ''}>${esc(v)} (${count(v)})</option>`).join('')}
      </select>`;
    }).join('');
  };

  // Changing a higher level drops lower choices that no longer exist under it.
  QZ.applyFilter = function (filters, level, value, tags) {
    filters[level] = value;
    QZ.TAG_LEVELS.slice(QZ.TAG_LEVELS.indexOf(level) + 1).forEach(lower => {
      if (filters[lower] && !QZ.tagValues(tags, lower, above(filters, lower)).includes(filters[lower])) filters[lower] = '';
    });
  };

  // ── Page ──────────────────────────────────────────────────────────────────

  function showList() {
    if (QZ.readOnly()) S.scope = 'all';
    S.root = document.createElement('div');
    S.root.className = 'max-w-6xl mx-auto pt-3 pb-6 qz-page';
    S.host.innerHTML = '';
    S.host.appendChild(S.root);
    S.root.innerHTML = `
      ${QZ.written ? QZ.written.kinds('mcq') : ''}
      <div class="qz-hero qz-font p-5 md:p-7 mb-4" style="--t1:#7C3AED;--t2:#2563EB;--t3:#0E7490">
        ${window.SZFont ? SZFont.button('absolute right-3 top-3 z-10') : ''}
        <span class="qz-shape" style="right:5%;top:-20px" aria-hidden="true">▲</span>
        <span class="qz-shape" style="right:20%;bottom:-34px" aria-hidden="true">●</span>
        <span class="qz-shape" style="right:37%;top:-30px" aria-hidden="true">◆</span>
        <span class="qz-shape" style="right:-10px;bottom:-28px" aria-hidden="true">■</span>
        <div class="relative flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 class="text-2xl md:text-3xl font-extrabold leading-tight">Question Bank</h2>
            <p class="text-sm font-semibold text-white/80">Write a question once, reuse it in any quiz.</p>
            <div class="flex flex-wrap gap-2 mt-2" data-stats></div>
          </div>
          ${QZ.readOnly() ? '' : `<div class="flex flex-wrap gap-2">
            <button type="button" data-act="new" class="qz-btn qz-btn-fun">${QZ.icon('plus')} New questions</button>
            <button type="button" data-act="import" class="qz-btn qz-btn-glass">${QZ.icon('upload')} Import Excel</button>
            <button type="button" data-act="notebook" class="qz-btn qz-btn-glass">${QZ.icon('sparkles')} From NotebookLM</button>
            <button type="button" data-act="dupes" class="qz-btn qz-btn-glass">${QZ.icon('copy-check')} Find duplicates</button>
            <button type="button" data-act="twins" class="qz-btn qz-btn-glass">${QZ.icon('languages')} BV / EV twins</button>
          </div>`}
        </div>
      </div>
      <div class="qz-tabs mb-3" data-tabs role="tablist"></div>
      <div data-banner></div>
      <div class="bg-white rounded-2xl border border-slate-200 p-3 mb-3 ${S.scope === 'sets' ? 'hidden' : ''}" data-searchbox>
        <div class="flex gap-2">
          <input type="search" class="qz-input" data-search placeholder="Search questions, chapters or topics…" aria-label="Search" value="${esc(S.search)}">
          <button type="button" data-act="filters" class="qz-btn qz-btn-plain md:!hidden">${QZ.icon('sliders-horizontal')} Filter <span data-filter-count></span></button>
        </div>
        <div class="mt-2 max-md:hidden" data-filters></div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 mb-2" data-listhead></div>
      <div class="space-y-3" data-list></div>
      <div class="flex items-center justify-center gap-2 mt-4" data-pager></div>
      <div data-bulk></div>`;
    bind();
    renderTabs();
    renderFilters();
    QZ.icons();
    loadSets();
    if (S.scope !== 'sets') { loadTags(); loadList(); }
  }

  function renderTabs() {
    const tabs = QZ.readOnly() ? [['all', 'All teachers']] : [['mine', 'My questions'], ['sets', `My sets${S.sets && S.sets.length ? ` (${S.sets.length})` : ''}`], ['shared', 'Shared by others']];
    if (S.canReview && !QZ.readOnly()) tabs.push(['review', 'To review']);
    if (S.canSeeAll && !QZ.readOnly()) tabs.push(['all', 'All teachers']);
    S.root.querySelector('[data-tabs]').innerHTML = tabs.map(([key, label]) =>
      `<button type="button" role="tab" aria-selected="${S.scope === key}" data-act="scope" data-v="${key}" class="qz-tab ${S.scope === key ? 'on' : 'bg-white border border-slate-200'}">${label}</button>`).join('');
  }

  const filterControls = () => `
    <div class="grid grid-cols-1 md:grid-cols-4 gap-2">${QZ.filterSelects(S.tags, S.filters)}</div>
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2 mt-2">
      <select class="qz-input !w-auto" data-type aria-label="Question type">
        <option value="">Any type</option><option value="single" ${S.type === 'single' ? 'selected' : ''}>Single answer</option><option value="multi" ${S.type === 'multi' ? 'selected' : ''}>Multiple answers</option>
      </select>
      ${QZ.switchHtml('data-picture', S.picture, 'With pictures')}
      ${S.scope === 'mine' ? QZ.switchHtml('data-archived', S.archived, 'Show archived') : ''}
      ${activeFilters() ? '<button type="button" data-act="reset" class="text-xs font-black text-indigo-600">Clear filters</button>' : ''}
    </div>`;
  const activeFilters = () => Object.values(S.filters).filter(Boolean).length + (S.type ? 1 : 0) + (S.picture ? 1 : 0) + (S.archived ? 1 : 0);

  function renderFilters() {
    if (!alive()) return;
    S.root.querySelector('[data-searchbox]').classList.toggle('hidden', S.scope === 'sets');
    S.root.querySelector('[data-filters]').innerHTML = filterControls();
    S.root.querySelector('[data-filter-count]').textContent = activeFilters() ? `(${activeFilters()})` : '';
    const sheet = document.querySelector('#qzFilterModal [data-body]');
    if (sheet) sheet.innerHTML = filterControls();
  }

  function renderStats() {
    const total = S.tags.reduce((s, r) => s + r.count, 0);
    const chapters = new Set(S.tags.map(r => `${r.class_name}|${r.subject}|${r.chapter}`)).size;
    const classes = new Set(S.tags.map(r => r.class_name)).size;
    S.root.querySelector('[data-stats]').innerHTML = total ? [
      `${total} question${total > 1 ? 's' : ''}`, `${chapters} chapter${chapters > 1 ? 's' : ''}`, `${classes} class${classes > 1 ? 'es' : ''}`,
    ].map(t => `<span class="qz-pill qz-num">${t}</span>`).join('') : '';
  }

  async function loadTags() {
    const token = ++S.tagToken;
    try {
      const res = await QZ.api('get_bank_options', { scope: S.scope });
      if (token !== S.tagToken || !alive()) return;
      S.tags = res.tags;
      S.canSeeAll = res.can_see_all;
      S.canReview = res.can_review;
      renderTabs();
      renderFilters();
      renderStats();
    } catch (err) {
      QZ.fail(err);
    }
  }

  async function loadList() {
    if (!alive() || S.scope === 'sets') return;
    const token = ++S.token;
    const list = S.root.querySelector('[data-list]');
    if (!S.rows.length) list.innerHTML = '<div class="py-10 text-center text-indigo-500"><span class="qz-spin"></span></div>';
    else list.classList.add('opacity-50');
    try {
      const res = await QZ.api('list_bank_questions', {
        scope: S.scope, filters: S.filters, search: S.search, type: S.type, has_picture: S.picture, pair_view: true,
        include_archived: S.archived, page: S.page, page_size: PAGE_SIZE,
      });
      if (token !== S.token || !alive()) return;
      if (!res.questions.length && S.page > 0) { S.page = 0; loadList(); return; }
      S.total = res.total;
      S.allIds = res.all_ids;
      S.rows = res.questions;
      res.questions.forEach(q => S.cache.set(q.id, q));
      list.classList.remove('opacity-50');
      renderList();
    } catch (err) {
      if (token !== S.token || !alive()) return;
      list.classList.remove('opacity-50');
      list.innerHTML = `<div class="rounded-2xl bg-red-50 border border-red-200 p-4 text-sm font-bold text-red-700">${esc(err.message)} <button type="button" data-act="retry" class="underline ml-1">Try again</button></div>`;
    }
  }

  // A pair shows as one card: both languages side by side, or one at a time.
  const langOf = q => (QZ.versionOf(q.version) === 'Bangla Version' ? 'bn' : QZ.versionOf(q.version) === 'English Version' ? 'en' : '');
  function pairBody(q) {
    const mode = S.flip.get(q.id) || S.view;
    const en = langOf(q) === 'bn' ? q.twin : q, bn = langOf(q) === 'bn' ? q : q.twin;
    const col = (x, tag, tone) => `
      <div class="min-w-0 rounded-2xl ${tone} p-2.5 md:p-3">
        <p class="text-[10px] font-black uppercase tracking-widest opacity-70 mb-1">${tag} · ${esc(x.chapter)} › ${esc(x.topic)}</p>
        ${QZ.questionBody(x)}
      </div>`;
    const mixed = (first, second) => `<div class="min-w-0 rounded-2xl bg-slate-50 p-2.5 md:p-3">
        <p class="text-[10px] font-black uppercase tracking-widest opacity-70 mb-1">${first === en ? 'English with Bangla in brackets' : 'Bangla with English in brackets'} · ${esc(first.chapter)} › ${esc(first.topic)}</p>
        ${QZ.questionBody(first, { alt: second })}
      </div>`;
    const seg = (v, label) => `<button type="button" data-act="flip" data-id="${q.id}" data-v="${v}" aria-pressed="${mode === v}" class="qz-chip ${mode === v ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}" style="min-height:30px">${label}</button>`;
    return `
      <div class="flex flex-wrap items-center gap-1.5 mb-2" role="group" aria-label="Language">${seg('en', 'English')}${seg('bn', 'বাংলা')}${seg('both', 'Side by side')}${seg('en_bn', 'English (বাংলা)')}${seg('bn_en', 'বাংলা (English)')}</div>
      ${mode === 'both' ? `<div class="grid md:grid-cols-2 gap-2">${col(en, 'English', 'bg-sky-50/60')}${col(bn, 'Bangla', 'bg-amber-50/60')}</div>`
        : mode === 'en_bn' ? mixed(en, bn) : mode === 'bn_en' ? mixed(bn, en)
        : mode === 'bn' ? col(bn, 'Bangla', 'bg-amber-50/60') : col(en, 'English', 'bg-sky-50/60')}`;
  }

  function cardHtml(q) {
    const selected = S.selected.has(q.id);
    const own = q.mine
      ? (q.is_shared ? '<span class="qz-chip bg-emerald-50 text-emerald-700" title="Every teacher can find and copy it">Shared with all teachers</span>'
        : (q.shared_with || []).length ? `<span class="qz-chip bg-sky-50 text-sky-700" title="Only the teachers you chose can find and copy it">Shared with ${q.shared_with.length} teacher${q.shared_with.length === 1 ? '' : 's'}</span>`
        : '<span class="qz-chip bg-slate-100 text-slate-500">Private</span>')
      : `<span class="qz-chip bg-violet-50 text-violet-700">by ${esc(q.created_by_name)}</span>`;
    const from = q.contributed_by ? `<span class="qz-chip bg-amber-50 text-amber-800">Student: ${esc(q.contributed_by)}</span>` : '';
    const button = (act, icon, label, cls) => `<button type="button" data-act="${act}" data-id="${q.id}" class="qz-btn ${cls || 'qz-btn-plain'} !min-h-[36px]">${QZ.icon(icon, 'h-3.5 w-3.5')} ${label}</button>`;
    return `
      <article class="bg-white rounded-3xl border-2 ${selected ? 'border-indigo-500 shadow-md' : 'border-slate-200'} p-3 md:p-4" data-row="${q.id}">
        <div class="flex gap-3">
          ${QZ.readOnly() ? '' : `<label class="pt-0.5 cursor-pointer"><input type="checkbox" data-select="${q.id}" ${selected ? 'checked' : ''} class="qz-check w-5 h-5 rounded accent-indigo-600" aria-label="Select this question"></label>`}
          <div class="min-w-0 grow">
            <div class="flex flex-wrap gap-1 mb-2">
              ${QZ.tagChips(q)}${own}${from}
              ${q.used_count ? `<span class="qz-chip bg-slate-100 text-slate-500">Used in ${q.used_count} quiz${q.used_count > 1 ? 'zes' : ''}</span>` : ''}
              ${q.mine && q.locked && q.is_shared ? `<span class="qz-chip bg-orange-50 text-orange-700" title="Shared questions are hidden from other teachers while they are in a running exam">🔒 Hidden from others ${q.locked_until ? `until ${esc(QZ.fmtDateTime(q.locked_until))}` : 'while its quiz is open'}</span>` : ''}
              ${q.archived ? '<span class="qz-chip bg-red-50 text-red-600">Archived</span>' : ''}
            </div>
            ${q.twin ? pairBody(q) : QZ.questionBody(q)}
          </div>
        </div>
        <div class="flex flex-wrap justify-end gap-1.5 mt-3">
          ${button('preview', 'smartphone', 'Preview')}
          ${QZ.readOnly() ? '' : q.mine ? `
            ${button('share', 'users', 'Share…')}
            ${q.is_shared || (q.shared_with || []).length ? button('make-private', 'lock', 'Make private') : ''}
            ${button('duplicate', 'copy', 'Duplicate')}
            ${button('edit', 'pencil', 'Edit', 'qz-btn-primary')}` : `
            ${S.scope !== 'review' || q.is_shared ? button('copy', 'copy-plus', 'Copy to my bank', q.may_edit ? '' : 'qz-btn-primary') : ''}
            ${q.may_edit ? button('edit', 'pencil', 'Edit', 'qz-btn-primary') : ''}`}
          ${!QZ.readOnly() && (q.mine || q.may_archive || isAdmin()) ? button('archive', q.archived ? 'archive-restore' : 'archive', q.archived ? 'Restore' : 'Archive') : ''}
        </div>
      </article>`;
  }

  function renderList() {
    const list = S.root.querySelector('[data-list]');
    if (!S.rows.length) {
      const filtered = activeFilters() || S.search;
      list.innerHTML = `
        <div class="text-center bg-white rounded-3xl border border-dashed border-slate-300 py-12 px-5">
          <div class="qz-font text-5xl mb-2" aria-hidden="true">🧠</div>
          <p class="qz-font text-lg font-extrabold text-slate-700">${filtered ? 'Nothing matches these filters' : S.scope === 'mine' ? 'Your bank is empty — let\'s fill it!' : S.scope === 'review' ? 'No questions for your classes yet' : 'No shared questions yet'}</p>
          <p class="text-xs font-semibold text-slate-400 mt-1">${S.scope === 'shared' ? 'Questions other teachers share appear here once their exams are over.' : S.scope === 'review' ? 'Every question of the classes you review is listed here.' : 'Type questions one by one, or import many from Excel.'}</p>
          ${S.scope === 'mine' && !filtered ? `<div class="flex justify-center gap-2 mt-4"><button type="button" data-act="new" class="qz-btn qz-btn-fun">+ New questions</button><button type="button" data-act="template" class="qz-btn qz-btn-plain">Excel template</button></div>` : ''}
        </div>`;
    } else {
      list.innerHTML = S.rows.map(cardHtml).join('');
    }
    renderListHead();
    renderPager();
    renderBulk();
    QZ.icons();
  }

  function renderListHead() {
    const head = S.root.querySelector('[data-listhead]');
    if (!S.total) { head.innerHTML = ''; return; }
    const onPage = S.rows.length && S.rows.every(q => S.selected.has(q.id));
    head.innerHTML = `
      <label class="flex items-center gap-2 text-xs font-black text-slate-600 cursor-pointer"><input type="checkbox" data-select-page ${onPage ? 'checked' : ''} class="qz-check w-4 h-4 rounded accent-indigo-600"> Select page</label>
      <div class="flex items-center gap-3 text-xs font-bold text-slate-500">
        <span class="qz-num">${S.total} question${S.total > 1 ? 's' : ''}${S.rows.some(r => r.twin) ? ' (a Bangla / English pair counts once)' : ''}</span>
        ${S.rows.some(r => r.twin) ? `<label class="flex items-center gap-1.5">Show <select class="qz-input !w-auto !py-1 text-xs" data-view aria-label="Language of paired questions"><option value="both" ${S.view === 'both' ? 'selected' : ''}>Side by side</option><option value="en" ${S.view === 'en' ? 'selected' : ''}>English</option><option value="bn" ${S.view === 'bn' ? 'selected' : ''}>বাংলা</option><option value="en_bn" ${S.view === 'en_bn' ? 'selected' : ''}>English (বাংলা in brackets)</option><option value="bn_en" ${S.view === 'bn_en' ? 'selected' : ''}>বাংলা (English in brackets)</option></select></label>` : ''}
        ${S.total > S.rows.length ? `<button type="button" data-act="select-all" class="font-black text-indigo-600">Select all ${Math.min(S.total, 1000)}</button>` : ''}
        <button type="button" data-act="template" class="font-black text-slate-500 hover:text-slate-800">Excel template</button>
      </div>`;
  }

  function renderPager() {
    const pages = Math.ceil(S.total / PAGE_SIZE);
    S.root.querySelector('[data-pager]').innerHTML = pages > 1 ? `
      <button type="button" data-act="page" data-v="-1" ${S.page === 0 ? 'disabled' : ''} class="qz-btn qz-btn-plain disabled:opacity-40">‹ Newer</button>
      <span class="text-xs font-black text-slate-500 qz-num">Page ${S.page + 1} of ${pages}</span>
      <button type="button" data-act="page" data-v="1" ${S.page >= pages - 1 ? 'disabled' : ''} class="qz-btn qz-btn-plain disabled:opacity-40">Older ›</button>` : '';
  }

  function bulkButtons() {
    const rows = [...S.selected].map(id => S.cache.get(id));
    const mine = rows.some(r => (r ? r.mine : S.scope === 'mine'));
    const others = S.scope !== 'mine' && rows.some(r => !r || !r.mine);
    const archivedOnly = rows.every(r => r && r.archived);
    const items = [];
    if (QZ.quiz) items.push(['quiz-new', 'play', 'Create quiz', 'qz-btn-fun'], ['quiz-add', 'list-plus', 'Add to a draft quiz']);
    items.push(['to-set', 'bookmark', 'Save to a set'], ['word', 'file-text', 'Export Word'], ['excel', 'sheet', 'Export Excel']);
    if (mine) items.push(['share', 'users', 'Share…'], ['make-private', 'lock', 'Make private'], ['retag', 'tags', 'Change tags']);
    if (others) items.push(['copy-selected', 'copy-plus', 'Copy to my bank']);
    if (mine || isAdmin() || rows.some(r => r && r.may_archive)) items.push([archivedOnly ? 'restore-selected' : 'archive-selected', archivedOnly ? 'archive-restore' : 'archive', archivedOnly ? 'Restore' : 'Archive']);
    return items.map(([act, icon, label, cls]) => `<button type="button" data-act="${act}" class="qz-btn ${cls || 'qz-btn-plain'}">${QZ.icon(icon, 'h-3.5 w-3.5')} ${label}</button>`).join('');
  }

  function renderBulk() {
    const host = S.root.querySelector('[data-bulk]');
    const n = S.selected.size;
    if (!n) { host.innerHTML = ''; return; }
    const had = !!host.firstElementChild;
    host.innerHTML = `
      <div class="sticky bottom-0 z-30 pt-3">
        <div class="${had ? '' : 'qz-pop'} rounded-3xl shadow-xl p-2.5 text-white flex items-center gap-2" style="background:linear-gradient(135deg,#24124A,#4c1d95)">
          <span class="qz-font font-extrabold px-2 whitespace-nowrap qz-num">${n} selected</span>
          <div class="flex max-md:hidden flex-wrap gap-1.5 grow justify-end">${bulkButtons()}</div>
          <button type="button" data-act="bulk-menu" class="md:!hidden ml-auto qz-btn qz-btn-fun">Actions</button>
          <button type="button" data-act="clear" class="qz-btn qz-btn-glass" aria-label="Clear selection">✕</button>
        </div>
      </div>`;
    QZ.icons();
  }

  function syncSelection() {
    S.root.querySelectorAll('[data-row]').forEach(card => {
      const on = S.selected.has(Number(card.dataset.row));
      card.classList.toggle('border-indigo-500', on);
      card.classList.toggle('shadow-md', on);
      card.classList.toggle('border-slate-200', !on);
      card.querySelector('[data-select]').checked = on;
    });
    renderListHead();
    renderBulk();
  }

  // ── Saved sets ────────────────────────────────────────────────────────────

  const unfinished = set => !set.question_count || set.ready_count < set.question_count;

  async function loadSets() {
    try {
      const res = await QZ.api('list_sets');
      S.sets = res.sets;
    } catch (err) {
      if (S.scope === 'sets') QZ.fail(err);
      return;
    }
    if (!alive()) return;
    renderTabs();
    if (S.scope === 'sets') renderSets();
    renderBanner();
  }

  function renderBanner() {
    const open = (S.sets || []).filter(unfinished);
    S.root.querySelector('[data-banner]').innerHTML = S.scope === 'mine' && open.length ? `
      <div class="rounded-2xl bg-amber-50 border border-amber-200 p-3 mb-3 flex flex-wrap items-center gap-2">
        <span class="text-xs font-bold text-amber-900 grow">✏️ ${open.length === 1 ? `“${esc(open[0].name)}” is waiting to be finished.` : `${open.length} sets are waiting to be finished.`}</span>
        <button type="button" data-act="${open.length === 1 ? 'set-open' : 'scope'}" data-id="${open.length === 1 ? open[0].id : ''}" data-v="sets" class="qz-btn qz-btn-fun">Continue</button>
      </div>` : '';
  }

  function setCardHtml(set) {
    const h = set.header || {};
    const open = unfinished(set);
    const button = (act, icon, label, cls) => `<button type="button" data-act="${act}" data-id="${set.id}" class="qz-btn ${cls || 'qz-btn-plain'} !min-h-[36px]">${QZ.icon(icon, 'h-3.5 w-3.5')} ${label}</button>`;
    const share = set.question_count ? Math.round((set.ready_count / set.question_count) * 100) : 0;
    return `
      <article class="bg-white rounded-3xl border-2 border-slate-200 p-4 flex flex-col gap-2" data-set="${set.id}">
        <div class="flex items-start justify-between gap-2">
          <h3 class="qz-font text-lg font-extrabold text-slate-800 leading-snug break-words min-w-0">${esc(set.name)}</h3>
          <span class="qz-chip shrink-0 ${open ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}">${open ? 'Unfinished' : 'Ready'}</span>
        </div>
        <div class="flex flex-wrap gap-1">
          ${h.class_name || h.subject ? `<span class="qz-chip bg-indigo-50 text-indigo-700">${esc([h.class_name, h.subject].filter(Boolean).join(' · '))}</span>` : ''}
          ${h.chapter ? `<span class="qz-chip bg-sky-50 text-sky-700">${esc(h.chapter)}</span>` : ''}
        </div>
        <div>
          <p class="text-xs font-bold text-slate-500 qz-num">${set.question_count} question${set.question_count === 1 ? '' : 's'} · ${set.ready_count} ready · saved ${esc(QZ.fmtDateTime(set.updated_at))}</p>
          <div class="h-2 rounded-full bg-slate-100 overflow-hidden mt-1"><div class="h-full" style="width:${share}%;background:linear-gradient(90deg,#FACC15,#16A34A)"></div></div>
        </div>
        <div class="flex flex-wrap justify-end gap-1.5 mt-auto pt-2">
          ${button('set-delete', 'trash-2', 'Delete', 'qz-btn-danger')}
          ${button('set-duplicate', 'copy', 'Duplicate')}
          ${button('set-word', 'file-text', 'Word')}
          ${button('set-excel', 'sheet', 'Excel')}
          ${QZ.papers && set.ready_count ? button('set-committee', 'send', 'Exam committee') : ''}
          ${QZ.quiz && set.ready_count ? button('set-quiz', 'play', 'Create quiz', 'qz-btn-fun') : ''}
          ${button('set-open', 'pencil', open ? 'Continue' : 'Open', 'qz-btn-primary')}
        </div>
      </article>`;
  }

  function renderSets() {
    if (!alive() || S.scope !== 'sets') return;
    ['[data-listhead]', '[data-pager]', '[data-bulk]', '[data-stats]'].forEach(sel => { S.root.querySelector(sel).innerHTML = ''; });
    const list = S.root.querySelector('[data-list]');
    list.classList.remove('opacity-50');
    list.innerHTML = !S.sets ? '<div class="py-10 text-center text-indigo-500"><span class="qz-spin"></span></div>' : S.sets.length
      ? `<div class="grid md:grid-cols-2 gap-3">${S.sets.map(setCardHtml).join('')}</div>`
      : `<div class="text-center bg-white rounded-3xl border border-dashed border-slate-300 py-12 px-5">
          <div class="qz-font text-5xl mb-2" aria-hidden="true">🗂️</div>
          <p class="qz-font text-lg font-extrabold text-slate-700">No saved sets yet</p>
          <p class="text-xs font-semibold text-slate-400 mt-1">Start some questions and tap “Save for later”, or select questions in your bank and choose “Save to a set”.</p>
          <div class="flex justify-center mt-4"><button type="button" data-act="new" class="qz-btn qz-btn-fun">+ New questions</button></div>
        </div>`;
    QZ.icons();
  }

  // Remembers the set's id so saving twice from one editor doesn't make two.
  const saveSet = ref => async (set, toBank) => {
    const res = await QZ.api('save_set', { set: { ...set, id: ref.id }, to_bank: toBank });
    ref.id = res.set.id;
    if (toBank) QZ.confetti();
    QZ.toast(toBank ? `Saved to your bank and to the set “${res.set.name}”.` : `Saved for later as “${res.set.name}”. It's under My sets.`);
    S.scope = toBank ? 'mine' : 'sets';
    S.page = 0;
  };

  async function openSetEditor(id) {
    const res = await QZ.api('get_set', { id });
    if (res.unavailable) QZ.toast(`${plural(res.unavailable)} from other teachers cannot be shown right now. ${res.unavailable === 1 ? 'It stays' : 'They stay'} in the set.`, 'info');
    const ref = { id: res.set.id };
    openEditor({
      title: res.set.name,
      header: res.set.header,
      questions: res.questions,
      set: { id: res.set.id, name: res.set.name },
      saveLabel: 'Save to bank',
      onSaveSet: saveSet(ref),
    });
  }

  // The questions of a set that are complete enough to export or use.
  async function readySetQuestions(id) {
    const res = await QZ.api('get_set', { id });
    const ready = res.questions.filter(q => !QZ.problem(q));
    const left = res.questions.length - ready.length;
    if (left) QZ.toast(`${plural(left)} still unfinished and left out.`, 'info');
    if (!ready.length) QZ.toast('This set has no finished questions yet.', 'info');
    // a question with a twin brings its other version along; when both are in the set, the pair counts once
    const ids = ready.filter(q => q.bank_id && !q.edited).map(q => q.bank_id), alts = new Map();
    for (let i = 0; i < ids.length; i += 200) (await QZ.api('get_bank_questions', { ids: ids.slice(i, i + 200), with_twins: true })).questions.forEach(q => { if (q.alt && q.alt.options.every((o, k) => q.options[k].id === o.id)) alts.set(q.id, q); });
    const taken = new Set(), out = [];
    ready.forEach(q => {
      const full = !q.edited && alts.get(q.bank_id);
      if (full && taken.has(q.bank_id)) return;
      if (full && q.options.length === full.options.length && q.options.every((o, k) => o.id === full.options[k].id)) { taken.add(full.alt.bank_id); out.push({ ...q, alt: full.alt }); } else out.push(q);
    });
    return { set: res.set, questions: out };
  }

  async function setAction(name, id, button) {
    const set = (S.sets || []).find(x => x.id === id);
    if (!set) return;
    await QZ.busy(button, async () => {
      try {
        if (name === 'set-open') await openSetEditor(id);
        else if (name === 'set-delete') {
          if (!(await QZ.confirm(`Delete the set “${set.name}”? Unfinished questions in it are lost. Questions already in your bank stay there.`))) return;
          await QZ.api('delete_set', { id });
          QZ.toast('Set deleted.');
          await loadSets();
        } else if (name === 'set-duplicate') {
          const res = await QZ.api('get_set', { id });
          await QZ.api('save_set', { set: { name: `${set.name} (copy)`, header: res.set.header, items: res.questions } });
          QZ.toast('Set duplicated.');
          await loadSets();
        } else if (name === 'set-word' || name === 'set-excel') {
          const { questions } = await readySetQuestions(id);
          if (!questions.length) return;
          if (name === 'set-word') QZ.openWordExport(questions, { title: set.name });
          else await QZ.exportQuestionsExcel(questions, `${QZ.safeName(set.name)}_${QZ.today()}`);
        } else if (name === 'set-committee') {
          const { questions } = await readySetQuestions(id);
          if (questions.length) QZ.papers.send({ kind: 'mcq', questions, count: questions.length, name: set.name });
        } else if (name === 'set-quiz') {
          const { questions } = await readySetQuestions(id);
          if (questions.length) QZ.quiz.createFromQuestions(questions, set.name);
        }
      } catch (err) {
        QZ.fail(err);
      }
    });
  }

  // Put selected bank questions into a new set, or add them to an existing one.
  async function openSaveToSet(ids) {
    if (!S.sets) await loadSets();
    let name = '';
    const names = () => (S.sets || []).map(x => x.name);
    const modal = QZ.modal({
      id: 'qzToSetModal',
      title: `Save ${plural(ids.length)} to a set`,
      size: 'sm',
      html: `<span class="qz-label">Set name — pick one to add to it, or type a new one</span><div data-set-combo></div>
        <div style="min-height:200px"></div>`,
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" data-go>Save to set</button>',
    });
    QZ.combo(modal.body.querySelector('[data-set-combo]'), { value: '', placeholder: 'e.g. Half-yearly revision', label: 'Set name', options: names, onChange: v => { name = v; } });
    modal.foot.querySelector('[data-go]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      if (!name) { QZ.toast('Give the set a name.', 'info'); return; }
      try {
        const rows = (await fetchFull(ids)).map(q => ({ ...q, bank_id: q.id, edited: false }));
        const target = (S.sets || []).find(x => QZ.norm(x.name) === QZ.norm(name));
        const current = target ? await QZ.api('get_set', { id: target.id }) : null;
        const have = new Set((current ? current.questions : []).map(q => q.bank_id).filter(Boolean));
        const add = rows.filter(q => !have.has(q.bank_id));
        const items = [...(current ? current.questions : []), ...add];
        const one = key => (new Set(items.map(q => QZ.norm(q[key]))).size === 1 ? items[0][key] : '');
        const header = current ? { ...current.set.header } : {
          class_name: one('class_name'), subject: one('subject'), chapter: one('chapter'), topic: one('topic'),
          sameChapter: !!one('chapter'), sameTopic: !!one('topic'),
        };
        // Added questions may differ from what the set shared so far.
        ['chapter', 'topic'].forEach(level => {
          const flag = level === 'chapter' ? 'sameChapter' : 'sameTopic';
          if (header[flag] && items.some(q => QZ.norm(q[level]) !== QZ.norm(header[level]))) header[flag] = false;
        });
        await QZ.api('save_set', { set: { id: target && target.id, name: target ? target.name : name, header, items } });
        modal.close();
        S.selected.clear();
        syncSelection();
        QZ.toast(target ? `${plural(add.length)} added to “${target.name}”.` : `Set “${name}” created.`);
        loadSets();
      } catch (err) {
        QZ.fail(err);
      }
    }));
  }

  // ── Editing ───────────────────────────────────────────────────────────────

  async function openEditor(config) {
    let suggest;
    try { suggest = await QZ.loadSuggest(); } catch (err) { QZ.fail(err); suggest = { tags: [], classes: [] }; }
    if (!alive()) return;
    QZ.openGroupEditor({
      host: S.host,
      suggest,
      preview: () => ({ theme: 'galaxy' }),
      ...config,
      onClose: saved => { if (saved) QZ.forgetSuggest(); S.rows = []; showList(); },
    });
  }

  const saveToBank = async list => {
    const res = await QZ.api('save_bank_questions', { questions: list });
    QZ.confetti();
    QZ.toast(`${res.questions.length} question${res.questions.length > 1 ? 's' : ''} saved to your bank.`);
    S.scope = 'mine';
    S.page = 0;
  };

  const newQuestions = () => openEditor({
    title: 'New questions',
    header: { ...S.filters },
    saveLabel: 'Save to bank',
    draftKey: `qzBankDraft:${QZ.userId()}`,
    onSave: saveToBank,
    onSaveSet: saveSet({}),
  });

  // A pair opens as two cards, English first, so each can be changed next to the other.
  const editQuestion = row => {
    const pair = row.twin ? (langOf(row) === 'bn' ? [row.twin, row] : [row, row.twin]) : [row];
    return openEditor({
      title: pair.length > 1 ? 'Edit Bangla + English pair' : 'Edit question',
      questions: pair,
      single: true,
      pair: pair.length > 1,
      correcting: row.mine === false,
      saveLabel: 'Save changes',
      onSave: async list => {
        const res = await QZ.api('save_bank_questions', { questions: list });
        const broke = res.twin && res.twin.unlinked && res.twin.unlinked.length;
        QZ.toast(broke ? 'Saved. The two no longer line up (answer or options differ), so they are no longer paired. Link them again from BV / EV twins.' : pair.length > 1 ? 'Both questions saved.' : 'Question saved.', broke ? 'info' : 'success');
      },
    });
  };

  const duplicateQuestion = row => {
    const copy = { ...QZ.clone(row), is_shared: false };
    delete copy.id;
    openEditor({ title: 'Copy of a question', questions: [copy], saveLabel: 'Save to bank', onSave: saveToBank });
  };

  // ── Bulk actions ──────────────────────────────────────────────────────────

  async function change(action, payload, message) {
    try {
      const res = await QZ.api(action, payload);
      const done = res.updated !== undefined ? res.updated : res.copied;
      QZ.toast(`${message(done)}${res.skipped ? ` ${res.skipped} skipped (not yours or not available).` : ''}`, done ? 'success' : 'info');
      S.selected.clear();
      loadTags();
      loadList();
      return true;
    } catch (err) {
      QZ.fail(err);
      return false;
    }
  }
  const plural = n => `${n} question${n === 1 ? '' : 's'}`;
  const makePrivate = ids => change('set_bank_sharing', { ids, audience: 'private' }, n => `${plural(n)} now private.`);

  // Who may use my questions: only me, named teachers, or every teacher.
  let shareTargets = null;
  async function openShare(ids) {
    if (!ids.length) return;
    let info;
    try {
      if (!shareTargets) shareTargets = (await QZ.api('list_share_targets')).teachers;
      info = (await QZ.api('get_bank_shares', { ids })).questions;
    } catch (err) { QZ.fail(err); return; }
    if (!info.length) { QZ.toast('Only your own questions can be shared.', 'info'); return; }
    const union = new Set(info.flatMap(r => r.teachers));
    let audience = info.every(r => r.is_shared) ? 'public' : union.size ? 'teachers' : 'private';
    const chosen = new Set(union);
    let term = '';
    const choice = (value, icon, title, hint) => `
      <label class="flex items-start gap-3 rounded-2xl border-2 p-3 cursor-pointer min-h-[56px] ${audience === value ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'}" data-choice="${value}">
        <input type="radio" name="qzAudience" value="${value}" ${audience === value ? 'checked' : ''} class="mt-1 w-5 h-5 accent-indigo-600">
        <span class="min-w-0"><span class="flex items-center gap-1.5 font-extrabold text-slate-800 text-sm">${QZ.icon(icon, 'h-4 w-4')} ${title}</span><span class="block text-xs font-semibold text-slate-500">${hint}</span></span>
      </label>`;
    const modal = QZ.modal({
      id: 'qzShareModal',
      title: `Share ${plural(info.length)}`,
      size: 'md',
      html: `
        <div class="space-y-2" role="radiogroup" aria-label="Who can use these questions" data-choices></div>
        <div data-pick class="mt-3 hidden">
          <input type="search" class="qz-input" data-find placeholder="Find a teacher…" aria-label="Find a teacher">
          <div class="flex flex-wrap items-center gap-2 mt-2">
            <span class="text-xs font-black text-slate-500 grow" data-count></span>
            <button type="button" class="qz-btn qz-btn-plain !min-h-[36px]" data-all>Select shown</button>
            <button type="button" class="qz-btn qz-btn-plain !min-h-[36px]" data-none>Clear</button>
          </div>
          <ul class="mt-2 max-h-[38vh] overflow-y-auto rounded-2xl border border-slate-200 divide-y divide-slate-100" data-list></ul>
        </div>
        <p class="mt-3 text-[11px] font-semibold text-slate-500">A Bangla / English pair is shared together. Others cannot see a shared question while it is in a running exam.</p>`,
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" data-save>Save</button>',
    });
    const $ = sel => modal.body.querySelector(sel);
    const drawChoices = () => {
      $('[data-choices]').innerHTML = choice('private', 'lock', 'Only me', 'Nobody else can see them.')
        + choice('teachers', 'users', 'Specific teachers', 'Choose who may find and copy them.')
        + choice('public', 'globe', 'All teachers', 'Every teacher can find and copy them.');
      $('[data-pick]').classList.toggle('hidden', audience !== 'teachers');
      QZ.icons();
    };
    const shown = () => shareTargets.filter(t => !term || QZ.norm(`${t.name} ${t.id}`).includes(QZ.norm(term)));
    const drawList = () => {
      const list = shown();
      $('[data-count]').textContent = `${chosen.size} chosen`;
      $('[data-list]').innerHTML = list.length ? list.map(t => `
        <li><label class="flex items-center gap-3 px-3 min-h-[48px] cursor-pointer">
          <input type="checkbox" data-teacher="${esc(t.id)}" ${chosen.has(t.id) ? 'checked' : ''} class="w-5 h-5 accent-indigo-600">
          <span class="min-w-0 grow"><span class="block text-sm font-bold text-slate-800 truncate">${esc(t.name)}</span><span class="block text-[11px] font-semibold text-slate-400">ID ${esc(t.id)}</span></span>
        </label></li>`).join('') : '<li class="p-4 text-center text-xs font-bold text-slate-400">No teacher matches.</li>';
    };
    drawChoices(); drawList();
    modal.body.addEventListener('change', e => {
      if (e.target.name === 'qzAudience') { audience = e.target.value; drawChoices(); drawList(); }
      else if (e.target.matches('[data-teacher]')) { e.target.checked ? chosen.add(e.target.dataset.teacher) : chosen.delete(e.target.dataset.teacher); $('[data-count]').textContent = `${chosen.size} chosen`; }
    });
    modal.body.addEventListener('input', e => { if (e.target.matches('[data-find]')) { term = e.target.value; drawList(); } });
    modal.body.addEventListener('click', e => {
      if (e.target.closest('[data-all]')) { shown().forEach(t => chosen.add(t.id)); drawList(); }
      if (e.target.closest('[data-none]')) { chosen.clear(); drawList(); }
    });
    modal.el.querySelector('[data-save]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      if (audience === 'teachers' && !chosen.size) { QZ.toast('Choose at least one teacher, or pick "Only me".', 'error'); return; }
      const names = audience === 'teachers' ? chosen.size : 0;
      const ok = await change('set_bank_sharing', { ids, audience, teachers: [...chosen] }, n => (audience === 'public' ? `${plural(n)} shared with all teachers.`
        : audience === 'teachers' ? `${plural(n)} shared with ${names} teacher${names === 1 ? '' : 's'}.` : `${plural(n)} now private.`));
      if (ok) modal.close();
    }));
  }
  const copyToMine = ids => change('copy_to_my_bank', { ids }, n => `${plural(n)} copied to your bank.`);
  async function archive(ids, archived) {
    if (archived && !(await QZ.confirm(`Archive ${plural(ids.length)}? They stay in quizzes that already use them.`))) return;
    change('archive_bank_questions', { ids, archived }, n => `${plural(n)} ${archived ? 'archived' : 'restored'}.`);
  }

  async function fetchFull(ids, opts) {
    const out = [];
    let unavailable = 0;
    for (let i = 0; i < ids.length; i += 200) {
      const res = await QZ.api('get_bank_questions', { ids: ids.slice(i, i + 200), ...(opts && opts.withTwins ? { with_twins: true } : {}) });
      out.push(...res.questions);
      unavailable += res.unavailable || 0;
    }
    if (unavailable) QZ.toast(`${plural(unavailable)} no longer available to you and left out.`, 'info');
    return out;
  }
  QZ.fetchBankQuestions = fetchFull;

  async function openRetag(ids) {
    const suggest = await QZ.loadSuggest().catch(() => ({ tags: [], classes: [] }));
    const values = emptyFilters();
    const modal = QZ.modal({
      id: 'qzRetagModal',
      title: `Change tags of ${plural(ids.length)}`,
      html: `<p class="text-xs font-semibold text-slate-500 mb-3">Fill only what should change. Blank fields keep their current value. Only your own questions are changed.</p>
        <div class="grid grid-cols-2 gap-3" style="min-height:260px;align-content:start">${QZ.TAG_LEVELS.map(k => `<div><span class="qz-label">${QZ.TAG_NAMES[k]}</span><div data-tag="${k}"></div></div>`).join('')}</div>`,
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" data-go>Apply</button>',
    });
    modal.body.querySelectorAll('[data-tag]').forEach(el => {
      const level = el.dataset.tag;
      (level === 'subject' ? QZ.subjectSelect : QZ.combo)(el, {
        className: () => values.class_name, blank: 'Keep as is',
        value: '', placeholder: 'Keep as is', label: QZ.TAG_NAMES[level],
        options: () => (level === 'class_name' ? QZ.classOptions(suggest) : level === 'subject' ? QZ.subjectOptions(QZ.tagValues(suggest.tags, level, values), values.class_name) : QZ.tagValues(suggest.tags, level, values)),
        onChange: v => { values[level] = v; },
      });
    });
    modal.foot.querySelector('[data-go]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      if (!Object.values(values).some(Boolean)) { QZ.toast('Choose at least one new value.', 'info'); return; }
      if (!(await change('retag_bank_questions', { ids, tags: values }, n => `${plural(n)} updated.`))) return;
      QZ.forgetSuggest();
      modal.close();
    }));
  }

  // ── Excel import ──────────────────────────────────────────────────────────

  // `into` is given by the quiz editor: { defaults, add(questions) }. Without it
  // the questions are saved to the bank.
  // Rows that share a Pair code are one question in two languages.
  const pairKey = q => String(q.pair || '').trim();
  const rightSpots = q => q.options.map((o, i) => (q.correct.includes(o.id) ? i : -1)).filter(i => i >= 0).join();
  function pairReport(rows) {
    const groups = new Map();
    rows.filter(r => !r.errors.length && pairKey(r.question)).forEach(r => {
      const k = pairKey(r.question);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r.question);
    });
    let ok = 0;
    const bad = [];
    groups.forEach((qs, key) => {
      const en = qs.find(q => QZ.versionOf(q.version) === 'English Version'), bn = qs.find(q => QZ.versionOf(q.version) === 'Bangla Version');
      let why = '';
      if (qs.length !== 2 || !en || !bn) why = 'needs exactly one English and one Bangla row';
      else if (QZ.norm(en.class_name) !== QZ.norm(bn.class_name) || QZ.norm(en.subject) !== QZ.norm(bn.subject)) why = 'class and subject must be the same';
      else if (en.options.length !== bn.options.length) why = 'the two have a different number of options';
      else if (rightSpots(en) !== rightSpots(bn)) why = 'the right answer is not in the same place in both';
      if (why) bad.push({ key, why }); else ok++;
    });
    return { ok, bad };
  }
  // A pair is saved in one request so its two rows can find each other.
  function batches(list) {
    const order = [], groups = new Map();
    list.forEach(q => {
      const k = pairKey(q);
      if (!k) { order.push([q]); return; }
      if (!groups.has(k)) { groups.set(k, []); order.push(groups.get(k)); }
      groups.get(k).push(q);
    });
    const out = [[]];
    order.forEach(g => {
      if (out[out.length - 1].length && out[out.length - 1].length + g.length > 200) out.push([]);
      out[out.length - 1].push(...g);
    });
    return out.filter(b => b.length);
  }
  const notLinked = res => (res.skipped || []).slice(0, 3).map(s => (s.pair.startsWith('nb') ? s.why.replace(/Pair "[^"]*"/, 'A pair') : s.why)).join(' ');

  async function openImport(into, source) {
    const nb = source === 'notebook';
    const suggest = await QZ.loadSuggest().catch(() => ({ tags: [], classes: [] }));
    const defaults = { version: '', ...(into ? { ...emptyFilters(), ...into.defaults } : S.filters) };
    let file = null, text = '', rows = [], shared = false;
    const made = new Map(); // picture links already read
    const goText = n => (into ? `Add ${n} question${n === 1 ? '' : 's'} to the quiz` : `Import ${n} question${n === 1 ? '' : 's'}`);
    const modal = QZ.modal({
      id: 'qzImportModal',
      title: `${into ? 'Add' : 'Import'} questions from ${nb ? 'NotebookLM' : 'Excel'}`,
      size: 'lg',
      html: `
        ${nb ? '' : `<div class="rounded-2xl bg-indigo-50 border border-indigo-100 p-3 mb-3 flex flex-wrap items-center gap-2">
          <span class="text-xs font-bold text-indigo-900 grow">1. Fill the demo Excel, one question per row; pictures go in as web links. 2. Choose the file. 3. Check and import.</span>
          <button type="button" class="qz-btn qz-btn-primary" data-template>${QZ.icon('download', 'h-3.5 w-3.5')} Demo Excel</button>
        </div>`}
        <p class="qz-label">${nb ? 'Put in the prompt, and used where the reply leaves them out' : 'Used for rows where these cells are blank'}</p>
        <div class="grid grid-cols-2 md:grid-cols-5 gap-2 mb-3">${['class_name', 'subject'].map(k => `<div data-default="${k}"></div>`).join('')}${QZ.versionSelect('data-version', defaults.version)}${['chapter', 'topic'].map(k => `<div data-default="${k}"></div>`).join('')}</div>
        <div class="mb-3">${QZ.switchHtml('data-shared', false, 'Make the imported questions available to other teachers')}</div>
        ${nb ? '<div data-nb></div>' : `<label class="block rounded-2xl border-2 border-dashed border-slate-300 p-5 text-center cursor-pointer hover:border-indigo-400" data-zone>
          <input type="file" accept=".xlsx,.xls,.csv" class="hidden" data-file>
          <span class="qz-font text-base font-extrabold text-slate-700" data-filename>Choose or drop an .xlsx / .csv file</span>
        </label>`}
        <div class="mt-3" data-preview></div>`,
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-go hidden" data-go></button>',
    });
    const $ = sel => modal.el.querySelector(sel);

    const preview = () => {
      const good = rows.filter(r => !r.errors.length);
      const bad = rows.filter(r => r.errors.length);
      const correct = q => q.options.map((o, i) => (q.correct.includes(o.id) ? 'ABCDEF'[i] : null)).filter(Boolean).join(', ');
      const status = QZ.importStatus;
      const unsure = good.filter(r => r.warnings?.length).length;
      const ordered = QZ.importOrder(rows).slice(0, 200);
      const label = q => `${pairKey(q) ? (nb ? '↔ ' : `↔ ${pairKey(q)} · `) : ''}${q.media ? '▶ ' : ''}${q.image || q.options.some(o => o.image) ? '🖼 ' : ''}${q.text.slice(0, 90) || 'Picture question'}`;
      $('[data-preview]').innerHTML = rows.length ? `
        <p class="qz-font font-extrabold text-slate-700 mb-2">${good.length} ready${bad.length ? `, <span class="text-red-600">${bad.length} with problems (these are not imported)</span>` : ''}${unsure ? `, <span class="text-amber-700">${unsure} to check</span>` : ''}</p>
        ${(() => {
          const pr = pairReport(rows);
          if (!pr.ok && !pr.bad.length) return '';
          return `<p class="text-xs font-bold text-emerald-700 mb-2">↔ ${pr.ok} Bangla / English pair${pr.ok === 1 ? '' : 's'} will be linked${pr.bad.length ? `. <span class="text-amber-700">${pr.bad.length} will be saved without a link:</span>` : '.'}</p>${pr.bad.length ? `<ul class="text-xs font-semibold text-amber-800 mb-2 list-disc pl-5">${pr.bad.slice(0, 6).map(b => `<li>${nb ? 'A pair' : `Pair ${esc(b.key)}`}: ${esc(b.why)}</li>`).join('')}</ul>` : ''}`;
        })()}
        <table class="w-full text-xs max-md:hidden">
          <thead><tr class="text-left text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100"><th class="py-1 pr-2">${nb ? 'No.' : 'Row'}</th><th class="py-1 pr-2">Question</th><th class="py-1 pr-2">Class · Version · Subject › Chapter › Topic</th><th class="py-1 pr-2">Correct</th><th class="py-1">Check</th></tr></thead>
          <tbody>${ordered.map(r => `<tr class="border-b border-slate-50 align-top"><td class="py-1.5 pr-2 qz-num">${r.line}</td><td class="py-1.5 pr-2 font-semibold">${esc(label(r.question))}</td><td class="py-1.5 pr-2">${esc(QZ.tagLine(r.question))}</td><td class="py-1.5 pr-2">${esc(correct(r.question))}</td><td class="py-1.5 font-bold">${status(r)}</td></tr>`).join('')}</tbody>
        </table>
        <ul class="md:hidden space-y-2">${ordered.map(r => `<li class="rounded-xl border ${r.errors.length ? 'border-red-200 bg-red-50' : 'border-slate-200'} p-2 text-xs"><p class="font-bold">${nb ? 'No.' : 'Row'} ${r.line}: ${esc(label(r.question))}</p><p class="mt-0.5 text-slate-500 font-semibold">${esc(QZ.tagLine(r.question))}</p><p class="mt-1 font-bold">${status(r)}${r.errors.length ? '' : ` · Correct: ${esc(correct(r.question))}`}</p></li>`).join('')}</ul>
        ${rows.length > 200 ? `<p class="text-[11px] font-bold text-slate-400 mt-1">Showing 200 of ${rows.length}.</p>` : ''}` : (file || text.trim() ? `<p class="text-xs font-bold text-red-600">No questions found in that ${nb ? 'text. Paste the whole reply, with its { } brackets.' : 'file.'}</p>` : '');
      const go = $('[data-go]');
      go.classList.toggle('hidden', !good.length);
      go.textContent = goText(good.length);
    };

    const parse = async () => {
      if (!file && !nb) return;
      try {
        rows = nb ? QZ.notebook.questionRows(text, defaults) : await QZ.parseQuestionFile(file, defaults);
        rows.filter(r => !r.unread).forEach(r => QZ.checkImport(r.question, r, suggest));
      } catch (err) {
        rows = [];
        QZ.fail(err);
      }
      if (modal.el.isConnected) preview();
    };
    const choose = f => {
      if (!f) return;
      file = f;
      $('[data-filename]').textContent = f.name;
      parse();
    };

    modal.body.querySelectorAll('[data-default]').forEach(el => {
      const level = el.dataset.default;
      (level === 'subject' ? QZ.subjectSelect : QZ.combo)(el, {
        className: () => defaults.class_name,
        value: defaults[level], placeholder: QZ.TAG_NAMES[level], label: QZ.TAG_NAMES[level],
        options: () => (level === 'class_name' ? QZ.classOptions(suggest) : level === 'subject' ? QZ.subjectOptions(QZ.tagValues(suggest.tags, level, defaults), defaults.class_name) : QZ.tagValues(suggest.tags, level, defaults)),
        onChange: v => { defaults[level] = v; parse(); },
      });
    });
    $('[data-shared]').addEventListener('change', e => { shared = e.target.checked; });
    $('[data-version]').addEventListener('change', e => { defaults.version = e.target.value; parse(); });
    if (nb) {
      QZ.notebook.panel($('[data-nb]'), { kind: 'questions', classes: suggest.classes, defaults: () => defaults, onText: value => { text = value; parse(); } });
    } else {
      $('[data-template]').addEventListener('click', () => QZ.downloadTemplate().catch(QZ.fail));
      $('[data-file]').addEventListener('change', e => choose(e.target.files[0]));
      const zone = $('[data-zone]');
      zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('qz-drop'); });
      zone.addEventListener('dragleave', () => zone.classList.remove('qz-drop'));
      zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('qz-drop'); choose(e.dataTransfer.files[0]); });
    }
    $('[data-go]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      const button = $('[data-go]');
      const ready = rows.filter(r => !r.errors.length);
      const good = [];
      let failed = 0;
      for (let i = 0; i < ready.length; i++) {
        if (!modal.el.isConnected) return; // closed: nothing is saved
        const q = ready[i].question;
        if (q.image || q.options.some(o => o.image)) button.innerHTML = `<span class="qz-spin"></span> Reading pictures, question ${i + 1} of ${ready.length}`;
        try { good.push({ ...(await QZ.withPictures(q, made)), is_shared: shared }); } catch (err) { ready[i].errors.push(err.message); failed++; }
      }
      if (failed) {
        // Show which rows could not be read and let the teacher decide.
        QZ.toast(`${failed} row${failed === 1 ? ' has' : 's have'} a picture that could not be read. Nothing is saved yet.`, 'error');
        setTimeout(preview, 0); // after the button is restored
        return;
      }
      if (into) {
        const paired = good.filter(q => pairKey(q));
        if (!paired.length) { modal.close(); into.add(good); return; }
        // Paired rows are filed in the bank first, so the quiz can give each student their own language.
        try {
          const ids = [];
          for (const batch of batches(paired)) ids.push(...(await QZ.api('save_bank_questions', { questions: batch })).questions.map(r => r.id));
          const full = await fetchFull(ids, { withTwins: true });
          modal.close();
          into.add([...full, ...good.filter(q => !pairKey(q))]);
        } catch (err) { QZ.toast(err.message, 'error'); }
        return;
      }
      let saved = 0, linked = 0;
      const unlinked = [];
      try {
        for (const batch of batches(good)) {
          const res = await QZ.api('save_bank_questions', { questions: batch });
          saved += res.questions.length;
          if (res.twin) { linked += res.twin.linked || 0; unlinked.push(...(res.twin.skipped || [])); }
        }
        modal.close();
        QZ.confetti();
        QZ.toast(`${plural(saved)} imported${linked ? `, ${linked} Bangla / English pair${linked === 1 ? '' : 's'} linked` : ''}.`);
        if (unlinked.length) QZ.toast(`${unlinked.length} pair${unlinked.length === 1 ? '' : 's'} not linked: ${notLinked({ skipped: unlinked })}`, 'info');
      } catch (err) {
        QZ.toast(saved ? `${plural(saved)} imported, then: ${err.message}` : err.message, 'error');
      }
      if (saved) {
        QZ.forgetSuggest();
        Object.assign(S, { scope: 'mine', page: 0, filters: emptyFilters(), search: '', type: '', picture: false, archived: false });
        if (alive()) showList();
      }
    }));
  }

  // ── Events ────────────────────────────────────────────────────────────────

  async function act(button) {
    const name = button.dataset.act;
    const id = Number(button.dataset.id) || null;
    const row = id ? S.cache.get(id) : null;
    const ids = [...S.selected];
    switch (name) {
      case 'new': return newQuestions();
      case 'import': return openImport();
      case 'notebook': return openImport(null, 'notebook');
      case 'dupes': return QZ.dupes.open({
        isAdmin: isAdmin(),
        canSeeAll: QZ.roles().some(r => r === 'Admin' || r === 'Cord'),
        canReview: S.canReview,
        onChange: () => { if (alive() && S.scope !== 'sets') { S.selected.clear(); loadTags(); loadList(); } },
      });
      case 'twins': return QZ.twins.open({
        canSeeAll: QZ.roles().some(r => r === 'Admin' || r === 'Study Zone Admin' || r === 'Cord'),
        onChange: () => { if (alive() && S.scope !== 'sets') loadList(); },
      });
      case 'template': return QZ.downloadTemplate().catch(QZ.fail);
      case 'retry': return loadList();
      case 'scope':
        if (S.scope === button.dataset.v) return undefined;
        S.scope = button.dataset.v;
        Object.assign(S, { page: 0, filters: emptyFilters(), archived: false, rows: [], tags: [] });
        S.selected.clear();
        S.token++;
        renderTabs(); renderFilters(); renderBanner();
        if (S.scope === 'sets') { renderSets(); return loadSets(); }
        S.root.querySelector('[data-list]').innerHTML = '';
        loadTags();
        return loadList();
      case 'set-open':
      case 'set-delete':
      case 'set-duplicate':
      case 'set-word':
      case 'set-excel':
      case 'set-committee':
      case 'set-quiz': return setAction(name, id, button);
      case 'to-set': return openSaveToSet(ids);
      case 'filters': {
        const sheet = QZ.modal({
          id: 'qzFilterModal', title: 'Filter questions', size: 'sm', html: filterControls(),
          footer: '<button type="button" class="qz-btn qz-btn-primary w-full" data-x>Show results</button>',
        });
        sheet.el.addEventListener('change', onFilterChange);
        sheet.el.addEventListener('click', e => { if (e.target.closest('[data-act="reset"]')) resetFilters(); });
        return undefined;
      }
      case 'reset': return resetFilters();
      case 'page': S.page += Number(button.dataset.v); S.root.scrollIntoView(); return loadList();
      case 'preview': return QZ.showPhone(row.twin && (S.flip.get(id) || S.view) === (langOf(row.twin)) ? row.twin : row, { theme: 'galaxy', total: 1, showKey: true, labels: QZ.hasBangla(row.text) ? 'কখগঘ' : 'ABCD' });
      case 'flip': S.flip.set(id, button.dataset.v); return renderList();
      case 'edit': return editQuestion(row);
      case 'duplicate': return duplicateQuestion(row);
      case 'share': return openShare(id ? [id] : ids);
      case 'make-private': return makePrivate(id ? [id] : ids);
      case 'copy': return copyToMine([id]);
      case 'archive': return archive([id], !row.archived);
      case 'select-all': S.allIds.slice(0, 1000).forEach(x => S.selected.add(x)); return syncSelection();
      case 'clear': S.selected.clear(); return syncSelection();
      case 'bulk-menu': {
        const sheet = QZ.modal({ id: 'qzBulkModal', title: `${S.selected.size} selected`, size: 'sm', html: `<div class="flex flex-col gap-2">${bulkButtons()}</div>` });
        sheet.body.addEventListener('click', e => {
          const b = e.target.closest('[data-act]');
          if (b) { sheet.close(); act(b); }
        });
        return undefined;
      }
      case 'word':
      case 'excel':
        return QZ.busy(button, async () => {
          try {
            const questions = await fetchFull(ids, { withTwins: true });
            if (!questions.length) return;
            if (name === 'word') QZ.openWordExport(questions);
            else await QZ.exportQuestionsExcel(questions, `Questions_${QZ.today()}`);
          } catch (err) {
            QZ.fail(err);
          }
        });
      case 'retag': return openRetag(ids);
      case 'copy-selected': return copyToMine(ids);
      case 'archive-selected': return archive(ids, true);
      case 'restore-selected': return archive(ids, false);
      case 'quiz-new': return QZ.quiz.createFrom(ids);
      case 'quiz-add': return QZ.quiz.addToDraft(ids);
      default: return undefined;
    }
  }

  function resetFilters() {
    Object.assign(S, { filters: emptyFilters(), type: '', picture: false, archived: false, page: 0 });
    renderFilters();
    loadList();
  }

  function onFilterChange(e) {
    const t = e.target;
    if (t.dataset.filter) QZ.applyFilter(S.filters, t.dataset.filter, t.value, S.tags);
    else if (t.hasAttribute('data-type')) S.type = t.value;
    else if (t.hasAttribute('data-picture')) S.picture = t.checked;
    else if (t.hasAttribute('data-archived')) S.archived = t.checked;
    else return;
    S.page = 0;
    renderFilters();
    loadList();
  }

  function bind() {
    const search = QZ.debounce(value => {
      if (value === S.search) return;
      S.search = value;
      S.page = 0;
      loadList();
    }, 350);
    if (QZ.written) QZ.written.bindKinds(S.root, S.host);
    S.root.addEventListener('click', e => {
      const button = e.target.closest('[data-act]');
      if (button && S.root.contains(button)) { e.preventDefault(); act(button); }
    });
    S.root.addEventListener('input', e => { if (e.target.hasAttribute('data-search')) search(e.target.value.trim()); });
    S.root.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.select) {
        if (t.checked) S.selected.add(Number(t.dataset.select)); else S.selected.delete(Number(t.dataset.select));
        syncSelection();
      } else if (t.hasAttribute('data-view')) {
        S.view = t.value; S.flip.clear();
        try { localStorage.setItem('qzBankView', S.view); } catch (_) { /* private mode */ }
        renderList();
      } else if (t.hasAttribute('data-select-page')) {
        S.rows.forEach(q => { if (t.checked) S.selected.add(q.id); else S.selected.delete(q.id); });
        syncSelection();
      } else {
        onFilterChange(e);
      }
    });
  }

  QZ.bank = {
    openImport,
    // kind: mcq | cq | sq. Without one, the page opens where this person left it.
    mount(host, kind) {
      QZ.injectStyle();
      const open = QZ.written ? kind || QZ.written.lastKind() : 'mcq';
      if (open !== 'mcq') { QZ.written.mount(host, open); return; }
      S.host = host;
      S.selected.clear();
      S.rows = [];
      S.page = 0;
      showList();
    },
  };
})();
