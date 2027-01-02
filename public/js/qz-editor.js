// Question Bank & Quizzes: the question group editor (used by the bank page and
// the quiz editor). Needs qz-common.js.
(function () {
  'use strict';
  const QZ = window.QZ;
  const esc = QZ.esc;

  // Back button on phones (app.js keeps a stack of "one level back" handlers).
  QZ.pushBack = fn => { if (typeof _invPushNavLevel === 'function') _invPushNavLevel(fn); };
  QZ.dropBack = fn => {
    if (typeof _invNavStack === 'undefined') return;
    const i = _invNavStack.indexOf(fn);
    if (i >= 0) _invNavStack.splice(i, 1);
  };

  QZ.classOptions = suggest => {
    const classes = (suggest && suggest.classes) || [];
    const known = new Set(classes.map(c => QZ.norm(c)));
    const extra = QZ.tagValues((suggest && suggest.tags) || [], 'class_name', {})
      .filter(c => !known.has(QZ.norm(c)) && !known.has(QZ.norm(c).replace(/^class\s+/, '')));
    return [...classes, ...extra];
  };

  // Suggestions for the add-new dropdowns: the bank, lesson plans, student records.
  let suggestCache = null;
  QZ.loadSuggest = async function (force) {
    if (!suggestCache || force) {
      const res = await QZ.api('get_bank_options', { scope: 'mine', suggest: true });
      suggestCache = { tags: res.suggest || [], classes: res.classes || [], syllabus: res.syllabus || [] };
    }
    return suggestCache;
  };
  QZ.forgetSuggest = () => { suggestCache = null; };

  // One question as the API expects it.
  const shape = (q, tags, shared) => ({
    ...tags,
    version: q.version || null,
    type: q.type,
    text: String(q.text || '').trim(),
    image: q.image || null,
    media: q.media ? { ...q.media } : null,
    options: q.options.map(o => ({ id: o.id, text: String(o.text || '').trim(), image: o.image || null })),
    correct: q.correct.filter(id => q.options.some(o => o.id === id)),
    marks: Number(q.marks),
    explanation: String(q.explanation || '').trim(),
    fixed_order: q.tf ? true : !!q.fixed_order,
    time_sec: Number(q.time_sec) >= 5 ? Math.min(600, Math.round(Number(q.time_sec))) : null,
    is_shared: shared,
  });

  const prepare = q => ({
    ...QZ.blankQuestion(),
    ...QZ.clone(q),
    key: q.key || QZ.uid(),
    tf: QZ.isTrueFalse(q),
    shared: q.is_shared === undefined ? undefined : !!q.is_shared,
    showExplain: !!q.explanation,
  });

  // 95 → "1:35"
  const clock = v => (Number(v) > 0 ? `${Math.floor(v / 60)}:${String(Math.round(v) % 60).padStart(2, '0')}` : '');

  /*
   * cfg: { host, title, header, questions, suggest, saveLabel, single,
   *        lockStructure, draftKey, preview: () => ({theme, labels, ...}),
   *        onSave(questions) → Promise, onClose(saved),
   *        set: {id, name}, onSaveSet({name, header, items}, toBank) → Promise }
   * Each returned question keeps the extra fields it came in with (id, bank_id…).
   * With onSaveSet the group can be named and saved unfinished.
   */
  QZ.openGroupEditor = function (cfg) {
    QZ.injectStyle();
    const host = cfg.host;
    const first = (cfg.questions || [])[0];
    const uniq = k => new Set((cfg.questions || []).map(q => QZ.norm(q[k])).filter(Boolean)).size;
    const given = cfg.header || {};
    const mixed = { class_name: uniq('class_name') > 1, subject: uniq('subject') > 1 };
    const withSets = !!cfg.onSaveSet && !cfg.single;
    const E = {
      header: {
        class_name: '', subject: '', chapter: '', topic: '', shared: false,
        ...(first ? { class_name: first.class_name || '', subject: first.subject || '', version: first.version || '', chapter: first.chapter || '', topic: first.topic || '', shared: !!first.is_shared } : {}),
        ...given,
        sameClass: !mixed.class_name,
        sameSubject: !mixed.subject,
        sameChapter: given.sameChapter !== undefined ? !!given.sameChapter : uniq('chapter') <= 1,
        sameTopic: given.sameTopic !== undefined ? !!given.sameTopic : uniq('topic') <= 1,
      },
      name: (cfg.set && cfg.set.name) || '',
      baseline: new Map(), // card key → content as it came in
      questions: (cfg.questions && cfg.questions.length ? cfg.questions : [QZ.blankQuestion()]).map(prepare),
      originals: new Map(), // card key → the question as it came in
      active: null,
      uploading: 0,
      dirty: false,
      theme: (cfg.preview && cfg.preview().theme) || 'galaxy',
      showKey: true,
    };
    (cfg.questions || []).forEach((q, i) => { E.originals.set(E.questions[i].key, q); });
    E.active = E.questions[0].key;

    const root = document.createElement('div');
    root.className = 'max-w-6xl mx-auto pt-3 pb-6 qz-page';
    host.innerHTML = '';
    host.appendChild(root);
    const $ = sel => root.querySelector(sel);
    const byKey = key => E.questions.find(q => q.key === key);
    const indexOf = q => E.questions.indexOf(q);

    const tagsFor = q => ({
      class_name: E.header.sameClass ? E.header.class_name : q.class_name,
      subject: E.header.sameSubject ? E.header.subject : q.subject,
      chapter: E.header.sameChapter ? E.header.chapter : q.chapter,
      topic: E.header.sameTopic ? E.header.topic : q.topic,
    });
    const problemFor = q => {
      const tags = tagsFor(q);
      const missing = QZ.TAG_LEVELS.find(level => !String(tags[level] || '').trim());
      return missing ? `Pick a ${QZ.TAG_NAMES[missing].toLowerCase()}.` : QZ.problem(q);
    };
    const pool = () => [...((cfg.suggest && cfg.suggest.tags) || []), ...E.questions.map(tagsFor)];
    const optionsFor = (level, q) => {
      if (level === 'class_name') return QZ.classOptions(cfg.suggest);
      const above = q ? tagsFor(q) : E.header;
      const values = QZ.tagValues(pool(), level, { class_name: above.class_name, subject: above.subject, chapter: above.chapter });
      return level === 'subject' ? QZ.subjectOptions(values, above.class_name) : values;
    };
    const contentKey = q => JSON.stringify(shape(q, tagsFor(q), false));
    E.questions.forEach(q => E.baseline.set(q.key, contentKey(q)));
    const isEdited = q => !!(E.originals.get(q.key) || {}).edited || (E.baseline.has(q.key) && E.baseline.get(q.key) !== contentKey(q));
    const fromOther = q => (E.originals.get(q.key) || {}).mine === false;

    // ── Drafts (new questions survive a reload or a wrong tap) ──────────────
    const hasContent = () => E.questions.some(q => !QZ.isBlank(q));
    const saveDraft = QZ.debounce(() => {
      if (!cfg.draftKey) return;
      try {
        if (hasContent()) localStorage.setItem(cfg.draftKey, JSON.stringify({ at: Date.now(), name: E.name, header: E.header, questions: E.questions }));
        else localStorage.removeItem(cfg.draftKey);
      } catch (_) { /* storage full or blocked */ }
    }, 700);
    const clearDraft = () => { saveDraft.cancel(); try { if (cfg.draftKey) localStorage.removeItem(cfg.draftKey); } catch (_) { /* ignore */ } };
    const readDraft = () => {
      try { return cfg.draftKey ? JSON.parse(localStorage.getItem(cfg.draftKey) || 'null') : null; } catch (_) { return null; }
    };

    // ── Rendering ───────────────────────────────────────────────────────────

    function thumb(url, uploading, act, optionId, small) {
      if (uploading) return `<span class="inline-flex items-center gap-2 text-xs font-bold text-indigo-600"><span class="qz-spin"></span> Uploading…</span>`;
      if (!url) return '';
      return `<span class="qz-thumb"><img src="${esc(url)}" alt="" ${small ? 'style="max-height:56px"' : ''}><button type="button" data-act="${act}" ${optionId ? `data-opt="${optionId}"` : ''} aria-label="Remove picture">✕</button></span>`;
    }

    function mediaHtml(q) {
      if (q.mediaUploading !== undefined) {
        return `<div class="mt-3 rounded-2xl border border-indigo-200 bg-indigo-50 p-3">
          <p class="text-xs font-black text-indigo-700"><span class="qz-spin"></span> Uploading… <span class="qz-num" data-progress-text>${q.mediaUploading}%</span></p>
          <div class="h-2 rounded-full bg-white overflow-hidden mt-2"><div class="h-full bg-indigo-500" style="width:${q.mediaUploading}%" data-progress-bar></div></div></div>`;
      }
      if (q.media) {
        const m = q.media;
        const timed = m.type === 'youtube' || m.type === 'file';
        const box = (field, label, value, hint, type) => `<label class="block"><span class="qz-label">${label}</span><input type="${type || 'text'}" class="qz-input qz-num !w-24" data-field="${field}" value="${esc(value)}" placeholder="${hint}" ${type === 'number' ? 'min="0" max="600"' : 'inputmode="numeric"'}></label>`;
        return `<div class="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 flex flex-col md:flex-row gap-3">
          <div class="md:w-64 shrink-0">${QZ.mediaHtml(m)}</div>
          <div class="min-w-0 grow">
            <div class="flex items-center gap-2">
              <span class="qz-chip bg-rose-50 text-rose-700">${QZ.mediaName(m)}</span>
              <span class="text-[11px] font-semibold text-slate-400 truncate grow" title="${esc(m.url)}">${esc(m.url)}</span>
              <button type="button" data-act="media-remove" class="text-xs font-black text-red-500 shrink-0">Remove</button>
            </div>
            <div class="flex flex-wrap gap-2 mt-2">
              ${timed ? box('media_start', 'Start at', clock(m.start), '0:00') + box('media_end', 'Stop at', clock(m.end), 'end') : ''}
              ${box('media_watch', 'Watch seconds', m.watch_sec || '', '0', 'number')}
            </div>
            <p class="text-[11px] font-semibold text-slate-500 mt-1">Watch seconds are added to the question's time in a per-question timer.${m.type === 'drive' ? ' The Drive file must be shared with “Anyone with the link”.' : ''}</p>
          </div></div>`;
      }
      if (!q.showMedia) return '';
      return `<div class="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
        <span class="qz-label">Video or animation for this question</span>
        <div class="flex gap-2">
          <input type="url" class="qz-input" data-field="media_url" value="${esc(q.mediaDraft || '')}" placeholder="Paste a YouTube, Vimeo, Google Drive or .mp4 link" aria-label="Video link">
          <button type="button" data-act="media-add" class="qz-btn qz-btn-primary shrink-0">Add</button>
        </div>
        <div class="flex flex-wrap items-center gap-2 mt-2">
          <button type="button" data-act="media-upload" class="qz-btn qz-btn-plain">${QZ.icon('upload', 'h-3.5 w-3.5')} Upload a video or GIF</button>
          <span class="text-[11px] font-semibold text-slate-500">MP4, WebM or GIF up to 25 MB. For longer videos use YouTube.</span>
        </div></div>`;
    }

    function cardHtml(q) {
      const i = indexOf(q);
      const color = QZ.COLORS[i % 6];
      const bn = QZ.hasBangla(q.text) || q.options.some(o => QZ.hasBangla(o.text));
      const labels = QZ.LABELS[bn ? 'কখগঘ' : 'ABCD'];
      const kind = q.tf ? 'tf' : q.type;
      const locked = cfg.lockStructure;
      const chip = (value, text) => `<button type="button" data-act="type" data-v="${value}" ${locked ? 'disabled' : ''} class="qz-chip ${kind === value ? 'text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}" style="${kind === value ? `background:${color}` : ''}">${text}</button>`;
      const tool = (act, icon, title, off) => `<button type="button" data-act="${act}" title="${title}" aria-label="${title}" ${off ? 'disabled' : ''} class="w-9 h-9 rounded-xl inline-flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25">${QZ.icon(icon)}</button>`;
      const rows = q.options.map((o, n) => {
        const right = q.correct.includes(o.id);
        return `
          <div class="mb-2" data-opt-row="${o.id}">
            <div class="flex items-center gap-1.5 md:gap-2">
              <span class="qz-opt-letter qz-font" style="background:${QZ.COLORS[n]}">${labels[n]}</span>
              <input type="text" class="qz-input qz-font" data-field="option" data-opt="${o.id}" value="${esc(o.text)}" placeholder="Option ${labels[n]}" aria-label="Option ${labels[n]} text" ${q.tf ? 'readonly' : ''}>
              <button type="button" data-act="o-image" data-opt="${o.id}" class="shrink-0 w-9 h-9 rounded-xl inline-flex items-center justify-center text-slate-400 hover:bg-slate-100" aria-label="Picture for option ${labels[n]}" title="Picture">${QZ.icon('image')}</button>
              <button type="button" data-act="correct" data-opt="${o.id}" class="qz-correct-btn ${right ? 'on' : ''}" aria-pressed="${right}" aria-label="Mark option ${labels[n]} as correct" title="${right ? 'Correct answer' : 'Mark as correct'}">✓</button>
              ${!q.tf && !locked && q.options.length > 2 ? `<button type="button" data-act="o-remove" data-opt="${o.id}" class="shrink-0 w-7 h-9 rounded-lg text-slate-300 hover:text-red-500 text-lg" aria-label="Remove option ${labels[n]}">×</button>` : '<span class="shrink-0 w-7"></span>'}
            </div>
            ${o.image || o.uploading ? `<div class="pl-9 pt-2">${thumb(o.image, o.uploading, 'o-image-remove', o.id, true)}</div>` : ''}
          </div>`;
      }).join('');

      return `
        <section class="bg-white rounded-3xl border-2 ${E.active === q.key ? 'border-indigo-300 shadow-md' : 'border-slate-200'} p-3 md:p-4 mb-3" data-card="${q.key}">
          <header class="flex flex-wrap items-center gap-2 mb-3">
            <span class="qz-font shrink-0 w-9 h-9 rounded-2xl text-white font-extrabold inline-flex items-center justify-center cursor-grab" style="background:${color}" draggable="${!cfg.single}" data-drag="${q.key}" title="Drag to reorder">${i + 1}</span>
            ${cfg.pair ? `<span class="qz-chip ${QZ.versionOf(q.version) === 'Bangla Version' ? 'bg-amber-100 text-amber-900' : 'bg-sky-100 text-sky-900'}">${QZ.versionOf(q.version) === 'Bangla Version' ? 'বাংলা · Bangla' : 'English'}</span>` : ''}
            <div class="flex flex-wrap gap-1">${chip('single', 'Single answer')}${chip('multi', 'Multiple answers')}${chip('tf', 'True / False')}</div>
            <div class="ml-auto flex">
              ${tool('preview', 'smartphone', 'Preview as student')}
              ${cfg.single ? '' : tool('up', 'chevron-up', 'Move up', i === 0)}
              ${cfg.single ? '' : tool('down', 'chevron-down', 'Move down', i === E.questions.length - 1)}
              ${cfg.single || locked ? '' : tool('dup', 'copy', 'Duplicate')}
              ${cfg.single || locked ? '' : tool('del', 'trash-2', 'Delete question', E.questions.length === 1)}
            </div>
          </header>
          <div class="flex items-start gap-2">
            <textarea class="qz-input qz-font" data-field="text" rows="2" style="font-size:16px;resize:vertical" placeholder="Type your question… (you can paste a picture too)" aria-label="Question ${i + 1} text">${esc(q.text)}</textarea>
            <div class="flex flex-col gap-1.5 shrink-0">
              <button type="button" data-act="q-image" class="qz-btn qz-btn-plain" title="Add a picture" aria-label="Add a picture to the question">${QZ.icon('image-plus')}</button>
              <button type="button" data-act="q-media" class="qz-btn qz-btn-plain" title="Add a video or animation" aria-label="Add a video or animation to the question">${QZ.icon('video')}</button>
            </div>
          </div>
          ${mediaHtml(q)}
          ${q.image || q.uploading ? `<div class="pt-3">${thumb(q.image, q.uploading, 'q-image-remove')}</div>` : ''}
          ${perCard().length ? `<div class="grid grid-cols-2 gap-2 mt-3">${perCard().map(level => `<div><span class="qz-label">${QZ.TAG_NAMES[level]}</span><div data-card-combo="${level}"></div></div>`).join('')}</div>` : ''}
          <p class="qz-label mt-3">Options — tap ✓ on the right answer${q.type === 'multi' ? 's' : ''}</p>
          ${rows}
          ${!q.tf && !locked && q.options.length < 6 ? '<button type="button" data-act="o-add" class="text-xs font-black text-indigo-600 hover:text-indigo-800 py-1">+ Add option</button>' : ''}
          <div class="flex flex-wrap items-center gap-x-4 gap-y-2 mt-3 pt-3 border-t border-slate-100">
            <div class="flex items-center gap-1.5">
              <span class="qz-label !mb-0">Marks</span>
              <button type="button" data-act="marks-" class="w-8 h-8 rounded-lg bg-slate-100 font-black text-slate-600" aria-label="Less marks">−</button>
              <input type="number" min="0.25" max="100" step="0.25" class="qz-input qz-num !w-16 text-center" data-field="marks" value="${esc(q.marks)}" aria-label="Marks">
              <button type="button" data-act="marks+" class="w-8 h-8 rounded-lg bg-slate-100 font-black text-slate-600" aria-label="More marks">+</button>
            </div>
            <label class="flex items-center gap-1.5"><span class="qz-label !mb-0" title="Used only when a quiz has a per-question timer">Seconds</span>
              <input type="number" min="5" max="600" class="qz-input qz-num !w-20" data-field="time_sec" value="${esc(q.time_sec || '')}" placeholder="auto"></label>
            ${q.tf ? '' : QZ.switchHtml('data-field="fixed_order"', q.fixed_order, 'Keep option order')}
            ${fromOther(q) ? `<span class="text-[11px] font-bold text-violet-600">Another teacher's question — ${cfg.correcting ? 'your changes are saved to it' : 'changing it makes your own copy'}</span>` : QZ.switchHtml('data-field="shared"', q.shared === undefined ? E.header.shared : q.shared, 'Share')}
            <button type="button" data-act="explain" class="text-xs font-black text-slate-500 hover:text-slate-800">${QZ.icon('lightbulb', 'h-3.5 w-3.5 inline')} Explanation</button>
          </div>
          ${q.showExplain ? `<textarea class="qz-input mt-2" rows="2" data-field="explanation" placeholder="Why is this the answer? Students see it with the answers." aria-label="Explanation">${esc(q.explanation)}</textarea>` : ''}
          <p class="text-xs font-bold text-red-600 mt-2 ${q.error ? '' : 'hidden'}" data-error role="alert">${esc(q.error || '')}</p>
        </section>`;
    }

    // Tag levels that are chosen on each card rather than once at the top.
    function perCard() {
      const flag = { class_name: 'sameClass', subject: 'sameSubject', chapter: 'sameChapter', topic: 'sameTopic' };
      return QZ.TAG_LEVELS.filter(level => !E.header[flag[level]]);
    }

    function wireCardCombos(card, q) {
      card.querySelectorAll('[data-card-combo]').forEach(el => {
        const level = el.dataset.cardCombo;
        if (level === 'subject') { QZ.subjectSelect(el, { value: q.subject, className: () => tagsFor(q).class_name, onChange: v => { q.subject = v; changed(q); } }); return; }
        QZ.combo(el, { value: q[level], placeholder: QZ.TAG_NAMES[level], options: () => optionsFor(level, q), onChange: v => { q[level] = v; changed(q); } });
      });
    }

    function renderCard(q) {
      const old = $(`[data-card="${q.key}"]`);
      if (!old) return;
      const focused = old.contains(document.activeElement) ? document.activeElement : null;
      const mark = focused && focused.dataset.field ? [focused.dataset.field, focused.dataset.opt || ''] : null;
      const holder = document.createElement('div');
      holder.innerHTML = cardHtml(q);
      const card = holder.firstElementChild;
      old.replaceWith(card);
      wireCardCombos(card, q);
      QZ.icons();
      if (mark) {
        const again = card.querySelector(`[data-field="${mark[0]}"]${mark[1] ? `[data-opt="${mark[1]}"]` : ''}`);
        if (again) again.focus();
      }
    }

    function renderCards() {
      const box = $('[data-cards]');
      box.innerHTML = E.questions.map(cardHtml).join('');
      box.querySelectorAll('[data-card]').forEach(card => wireCardCombos(card, byKey(card.dataset.card)));
      QZ.icons();
    }

    function renderHeader() {
      const box = $('[data-head]');
      const field = (level, label, extra) => `<div><span class="qz-label">${label}</span><div data-head-combo="${level}"></div>${extra || ''}</div>`;
      const same = (key, text) => `<div class="mt-1.5">${QZ.switchHtml(`data-head-switch="${key}"`, E.header[key], text)}</div>`;
      box.innerHTML = `
        <div class="rounded-3xl p-4 mb-3 border border-indigo-100" style="background:linear-gradient(135deg,#eef2ff,#fdf4ff)">
          ${withSets ? `<label class="block mb-3"><span class="qz-label">Set name — to keep these together for later</span><input type="text" class="qz-input qz-font" data-set-name maxlength="200" value="${esc(E.name)}" placeholder="e.g. Vectors revision"></label>` : ''}
          <p class="qz-font font-extrabold text-indigo-950 mb-2">${cfg.pair ? 'One question in two languages' : cfg.single ? 'Where does this question belong?' : 'What are these questions about?'}</p>
          ${cfg.pair ? '<p class="text-xs font-semibold text-slate-600 mb-3">The English and Bangla cards are one question. Keep the same number of options and the right answer in the same place in both, or they stop being a pair. Each card keeps its own chapter and topic.</p>' : ''}
          <div class="grid grid-cols-2 gap-3">
            ${field('class_name', E.header.sameClass ? 'Class' : 'Class for new cards', mixed.class_name ? same('sameClass', 'Same class for all') : '')}
            ${field('subject', E.header.sameSubject ? 'Subject' : 'Subject for new cards', mixed.subject ? same('sameSubject', 'Same subject for all') : '')}
            ${cfg.pair ? '' : field('chapter', E.header.sameChapter ? 'Chapter' : 'Chapter for new cards', cfg.single ? '' : `<div class="mt-1.5">${QZ.switchHtml('data-head-switch="sameChapter"', E.header.sameChapter, 'Same chapter for all')}</div>`)}
            ${cfg.pair ? '' : field('topic', E.header.sameTopic ? 'Topic' : 'Topic for new cards', cfg.single ? '' : `<div class="mt-1.5">${QZ.switchHtml('data-head-switch="sameTopic"', E.header.sameTopic, 'Same topic for all')}</div>`)}
            ${cfg.pair ? '<span data-head-version-off hidden></span>' : `<label class="block col-span-2"><span class="qz-label">Version</span>${QZ.versionSelect('data-head-version', E.header.version, 'Not set')}</label>`}
          </div>
          <div class="mt-3 pt-3 border-t border-indigo-100 flex flex-wrap items-center gap-2">
            ${QZ.switchHtml('data-head-switch="shared"', E.header.shared, 'Make available to other teachers')}
            <span class="text-[11px] font-semibold text-slate-500">They can reuse them only when no exam using them is running.</span>
          </div>
        </div>`;
      if (!cfg.pair) box.querySelector('[data-head-version]').addEventListener('change', e => {
        const before = E.header.version;
        E.header.version = e.target.value;
        E.questions.forEach(q => { if (!q.version || q.version === before) q.version = e.target.value; });
        changed();
      });
      box.querySelectorAll('[data-head-combo]').forEach(el => {
        const level = el.dataset.headCombo;
        (level === 'subject' ? QZ.subjectSelect : QZ.combo)(el, {
          className: () => E.header.class_name,
          value: E.header[level],
          label: QZ.TAG_NAMES[level],
          placeholder: `Pick or type a ${QZ.TAG_NAMES[level].toLowerCase()}`,
          options: () => optionsFor(level),
          onChange: v => {
            const before = E.header[level];
            E.header[level] = v;
            // Cards that still carry the old default follow the new one.
            E.questions.forEach(q => { if (!q[level] || q[level] === before) q[level] = v; });
            if (perCard().length) renderCards();
            changed();
          },
        });
      });
    }

    function updateMeter() {
      const counted = E.questions.length > 1 ? E.questions.filter(q => !QZ.isBlank(q)) : E.questions;
      const ready = counted.filter(q => !problemFor(q)).length;
      const total = Math.max(1, counted.length);
      $('[data-meter-text]').textContent = ready === counted.length && ready ? `All ${ready} ready 🎉` : `${ready} of ${counted.length || E.questions.length} ready`;
      $('[data-meter-bar]').style.width = `${Math.round((ready / total) * 100)}%`;
    }

    const updatePreview = QZ.debounce(() => {
      const phone = $('[data-phone]');
      const q = byKey(E.active) || E.questions[0];
      if (!phone || !q) return;
      phone.innerHTML = QZ.phoneHtml(q, { ...(cfg.preview ? cfg.preview() : {}), theme: E.theme, index: indexOf(q), total: E.questions.length, showKey: E.showKey });
    }, 120);

    function renderThemes() {
      $('[data-themes]').innerHTML = Object.entries(QZ.THEMES).map(([key, t]) =>
        `<button type="button" data-act="theme" data-v="${key}" title="${t[2]} theme" aria-label="${t[2]} theme" class="w-7 h-7 rounded-full border-2 ${E.theme === key ? 'border-slate-900 scale-110' : 'border-white'}" style="background:linear-gradient(135deg,${t[0]},${t[1]})"></button>`).join('');
    }

    function changed(q) {
      E.dirty = true;
      if (q && q.error) {
        q.error = problemFor(q) || '';
        const line = $(`[data-card="${q.key}"] [data-error]`);
        if (line) { line.textContent = q.error; line.classList.toggle('hidden', !q.error); }
      }
      updateMeter();
      updatePreview();
      saveDraft();
    }

    function setActive(key) {
      if (E.active === key || !byKey(key)) return;
      E.active = key;
      root.querySelectorAll('[data-card]').forEach(c => {
        const on = c.dataset.card === key;
        c.classList.toggle('border-indigo-300', on);
        c.classList.toggle('shadow-md', on);
        c.classList.toggle('border-slate-200', !on);
      });
      updatePreview();
    }

    function addQuestion(after) {
      if (cfg.single || cfg.lockStructure) return;
      const prev = after || E.questions[E.questions.length - 1];
      const q = prepare({ ...QZ.blankQuestion({ chapter: prev.chapter || E.header.chapter, topic: prev.topic || E.header.topic }), class_name: prev.class_name || E.header.class_name, subject: prev.subject || E.header.subject, version: prev.version || E.header.version });
      q.marks = prev.marks;
      E.questions.splice(E.questions.indexOf(prev) + 1, 0, q);
      E.active = q.key;
      renderCards();
      changed();
      const card = $(`[data-card="${q.key}"]`);
      card.classList.add('qz-pop');
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.querySelector('[data-field="text"]').focus({ preventScroll: true });
    }

    async function attachImage(q, optionId, file) {
      if (!file) return;
      // Shrinking a GIF would freeze it, so on a question it is kept as an animation.
      if (!optionId && file.type === 'image/gif') { await attachMedia(q, file); return; }
      const target = () => (optionId ? q.options.find(o => o.id === optionId) : q);
      if (!target()) return;
      E.uploading++;
      target().uploading = true;
      renderCard(q);
      try {
        const url = await QZ.uploadImage(file);
        if (target()) target().image = url;
      } catch (err) {
        QZ.fail(err);
      } finally {
        E.uploading--;
        if (target()) target().uploading = false;
        if (root.isConnected && E.questions.includes(q)) { renderCard(q); changed(q); }
      }
    }

    async function attachMedia(q, file) {
      if (!file || q.mediaUploading !== undefined) return;
      E.uploading++;
      q.mediaUploading = 0;
      renderCard(q);
      const progress = share => {
        q.mediaUploading = Math.round(share * 100);
        const card = $(`[data-card="${q.key}"]`);
        if (!card) return;
        const bar = card.querySelector('[data-progress-bar]'), text = card.querySelector('[data-progress-text]');
        if (bar) bar.style.width = `${q.mediaUploading}%`;
        if (text) text.textContent = `${q.mediaUploading}%`;
      };
      try {
        const res = await QZ.uploadMedia(file, progress);
        q.media = QZ.newMedia(QZ.parseMedia(res.url), res.duration);
        if (res.unplayable) QZ.toast('Uploaded, but this browser cannot play that file. Save it as a standard MP4 (H.264) so all students can watch it.', 'info');
      } catch (err) {
        QZ.fail(err);
      } finally {
        E.uploading--;
        delete q.mediaUploading;
        if (root.isConnected && E.questions.includes(q)) { renderCard(q); changed(q); }
      }
    }

    // A pasted link becomes the question's video.
    function addMediaLink(q, value, quiet) {
      if (q.media) return;
      const found = QZ.parseMedia(value);
      if (!found) {
        if (!quiet && String(value || '').trim()) QZ.toast('That link cannot be played here. Use YouTube, Vimeo, Google Drive, or a direct https link to an MP4, WebM or GIF.', 'error');
        return;
      }
      q.media = QZ.newMedia(found);
      q.mediaDraft = '';
      renderCard(q);
      changed(q);
      if (found.type !== 'file') return;
      const guess = q.media.watch_sec;
      QZ.videoDuration(found.url).then(seconds => {
        if (!seconds || !q.media || q.media.url !== found.url || q.media.watch_sec !== guess) return;
        q.media = QZ.newMedia({ ...q.media }, seconds);
        if (root.isConnected && E.questions.includes(q)) { renderCard(q); changed(q); }
      });
    }

    async function setType(q, value) {
      if (cfg.lockStructure) return;
      if (value === 'tf') {
        if (q.tf) return;
        if (q.options.some(o => o.text || o.image) && !(await QZ.confirm('Replace the options with True and False?'))) return;
        const words = QZ.hasBangla(q.text) ? ['সত্য', 'মিথ্যা'] : ['True', 'False'];
        q.options = words.map((text, i) => ({ id: QZ.OPTION_IDS[i], text, image: null }));
        q.correct = [];
        q.tf = true;
        q.type = 'single';
      } else {
        if (q.tf) {
          q.tf = false;
          q.options = [0, 1, 2, 3].map(i => ({ id: QZ.OPTION_IDS[i], text: '', image: null }));
          q.correct = [];
        }
        q.type = value;
        if (value === 'single') q.correct = q.correct.slice(0, 1);
      }
      renderCard(q);
      changed(q);
    }

    function move(q, delta) {
      const i = indexOf(q), j = i + delta;
      if (j < 0 || j >= E.questions.length) return;
      E.questions.splice(i, 1);
      E.questions.splice(j, 0, q);
      renderCards();
      changed();
      $(`[data-card="${q.key}"]`).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    async function act(button) {
      const name = button.dataset.act;
      const card = button.closest('[data-card]');
      const q = card ? byKey(card.dataset.card) : null;
      const opt = button.dataset.opt;
      if (name === 'back') return back();
      if (name === 'save') return save(button);
      if (name === 'later') return saveLater(button);
      if (name === 'add') return addQuestion();
      if (name === 'theme') { E.theme = button.dataset.v; renderThemes(); return updatePreview(); }
      if (name === 'restore') {
        const draft = readDraft();
        if (draft) {
          Object.assign(E.header, draft.header);
          E.questions = draft.questions.map(d => ({ ...d, uploading: false, mediaUploading: undefined, options: d.options.map(o => ({ ...o, uploading: false })) }));
          E.name = draft.name || E.name;
          E.active = E.questions[0].key;
          E.dirty = true;
          renderHeader(); renderCards(); updateMeter(); updatePreview();
        }
        $('[data-draft]').innerHTML = '';
        return undefined;
      }
      if (name === 'discard') { clearDraft(); $('[data-draft]').innerHTML = ''; return undefined; }
      if (!q) return undefined;
      setActive(q.key);
      switch (name) {
        case 'type': return setType(q, button.dataset.v);
        case 'correct':
          if (q.type === 'multi') q.correct = q.correct.includes(opt) ? q.correct.filter(x => x !== opt) : [...q.correct, opt];
          else q.correct = [opt];
          renderCard(q);
          return changed(q);
        case 'o-add': {
          const id = QZ.OPTION_IDS.find(x => !q.options.some(o => o.id === x));
          if (!id) return undefined;
          q.options.push({ id, text: '', image: null });
          renderCard(q);
          $(`[data-card="${q.key}"] [data-field="option"][data-opt="${id}"]`).focus();
          return changed(q);
        }
        case 'o-remove':
          q.options = q.options.filter(o => o.id !== opt);
          q.correct = q.correct.filter(x => x !== opt);
          renderCard(q);
          return changed(q);
        case 'q-media':
          if (q.media) return undefined;
          q.showMedia = !q.showMedia;
          renderCard(q);
          if (q.showMedia) $(`[data-card="${q.key}"] [data-field="media_url"]`).focus();
          return undefined;
        case 'media-add': return addMediaLink(q, q.mediaDraft);
        case 'media-upload': return attachMedia(q, await QZ.pickFile('video/mp4,video/webm,image/gif,image/webp'));
        case 'media-remove': q.media = null; q.showMedia = true; renderCard(q); return changed(q);
        case 'q-image': return attachImage(q, null, await QZ.pickFile('image/*'));
        case 'o-image': return attachImage(q, opt, await QZ.pickFile('image/*'));
        case 'q-image-remove': q.image = null; renderCard(q); return changed(q);
        case 'o-image-remove': q.options.find(o => o.id === opt).image = null; renderCard(q); return changed(q);
        case 'marks-':
        case 'marks+': {
          const next = (Number(q.marks) || 0) + (name === 'marks+' ? 1 : -1);
          q.marks = next > 0 ? Math.min(100, next) : 0.5;
          renderCard(q);
          return changed(q);
        }
        case 'explain':
          q.showExplain = !q.showExplain;
          renderCard(q);
          if (q.showExplain) $(`[data-card="${q.key}"] [data-field="explanation"]`).focus();
          return undefined;
        case 'preview':
          return QZ.showPhone(q, { ...(cfg.preview ? cfg.preview() : {}), theme: E.theme, index: indexOf(q), total: E.questions.length, showKey: true });
        case 'up': return move(q, -1);
        case 'down': return move(q, 1);
        case 'dup': {
          const copy = { ...QZ.clone(q), key: QZ.uid(), error: '' };
          delete copy.id;
          delete copy.bank_id;
          E.questions.splice(indexOf(q) + 1, 0, copy);
          E.active = copy.key;
          renderCards();
          return changed();
        }
        case 'del':
          if (E.questions.length === 1) return undefined;
          if (!QZ.isBlank(q) && !(await QZ.confirm(`Delete question ${indexOf(q) + 1}?`))) return undefined;
          E.questions.splice(indexOf(q), 1);
          if (E.active === q.key) E.active = E.questions[0].key;
          renderCards();
          return changed();
        default: return undefined;
      }
    }

    // ── Saving and leaving ──────────────────────────────────────────────────

    const built = q => ({
      ...(E.originals.get(q.key) || {}),
      ...shape(q, tagsFor(q), q.shared === undefined ? E.header.shared : q.shared),
      key: q.key,
      edited: isEdited(q),
    });
    const setPayload = (name, list) => ({
      name,
      header: { class_name: E.header.class_name, subject: E.header.subject, version: E.header.version, chapter: E.header.chapter, topic: E.header.topic, shared: E.header.shared, sameChapter: E.header.sameChapter, sameTopic: E.header.sameTopic },
      items: list.map(built),
    });
    const stillUploading = () => {
      if (E.uploading) QZ.toast('Wait for the uploads to finish.', 'info');
      return !!E.uploading;
    };
    const finish = () => { clearDraft(); E.dirty = false; close(true); };

    async function save(button) {
      if (stillUploading()) return;
      const list = E.questions.length > 1 ? E.questions.filter(q => !QZ.isBlank(q)) : E.questions;
      if (!list.length) { QZ.toast('Write at least one question.', 'info'); return; }
      E.questions.forEach(q => { q.error = list.includes(q) ? problemFor(q) || '' : ''; });
      const bad = list.find(q => q.error);
      renderCards();
      if (bad) {
        const card = $(`[data-card="${bad.key}"]`);
        setActive(bad.key);
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card.classList.add('qz-wiggle');
        QZ.toast(`Question ${indexOf(bad) + 1}: ${bad.error}`, 'error');
        return;
      }
      const asSet = withSets && (E.name.trim() || (cfg.set && cfg.set.id));
      await QZ.busy(button, async () => {
        try {
          if (asSet) await cfg.onSaveSet(setPayload(E.name.trim() || cfg.set.name, list), true);
          else await cfg.onSave(list.map(built));
          finish();
        } catch (err) {
          QZ.fail(err);
        }
      });
    }

    // Unfinished is fine: the set is stored on the server and nothing is published.
    async function saveLater(button) {
      if (stillUploading()) return false;
      const list = E.questions.filter(q => !QZ.isBlank(q));
      if (!list.length) { QZ.toast('Write something first — there is nothing to save yet.', 'info'); return false; }
      const name = E.name.trim() || `${[E.header.subject, E.header.chapter].filter(Boolean).join(' · ') || 'Questions'} — ${QZ.fmtDate(Date.now())}`;
      let saved = false;
      await QZ.busy(button, async () => {
        try {
          await cfg.onSaveSet(setPayload(name, list), false);
          saved = true;
          finish();
        } catch (err) {
          QZ.fail(err);
        }
      });
      return saved;
    }

    function close(saved) {
      QZ.dropBack(goBack);
      saveDraft.cancel();
      updatePreview.cancel();
      document.getElementById('qzLeaveModal')?.remove();
      if (cfg.onClose) cfg.onClose(saved);
    }

    const askLeave = () => new Promise(resolve => {
      let answer = 'stay';
      const modal = QZ.modal({
        id: 'qzLeaveModal', title: 'Leave without finishing?', size: 'sm',
        html: '<p class="text-sm font-semibold text-slate-600">Save these questions for later, or throw away your changes?</p>',
        footer: '<button type="button" class="qz-btn qz-btn-plain" data-v="stay">Keep editing</button><button type="button" class="qz-btn qz-btn-danger" data-v="discard">Discard changes</button><button type="button" class="qz-btn qz-btn-primary" data-v="later">Save for later</button>',
        onClose: () => resolve(answer),
      });
      modal.foot.addEventListener('click', e => {
        const button = e.target.closest('[data-v]');
        if (button) { answer = button.dataset.v; modal.close(); }
      });
    });

    async function back() {
      const worth = E.dirty && (hasContent() || (cfg.set && cfg.set.id));
      if (worth && withSets) {
        const answer = await askLeave();
        if (answer === 'stay') return;
        if (answer === 'later') { await saveLater($('[data-act="later"]')); return; }
        clearDraft();
      } else if (E.dirty && !(await QZ.confirm('Leave without saving your changes?'))) {
        return;
      }
      close(false);
    }
    const goBack = () => {
      if (!root.isConnected) return;
      back().then(() => { if (root.isConnected) QZ.pushBack(goBack); });
    };

    // ── Shell and events ────────────────────────────────────────────────────

    root.innerHTML = `
      <div class="flex items-center gap-2 mb-3">
        <button type="button" data-act="back" class="qz-btn qz-btn-plain">${QZ.icon('arrow-left')} Back</button>
        <h2 class="qz-font text-xl md:text-2xl font-extrabold text-slate-800">${esc(cfg.title)}</h2>
      </div>
      <div data-draft></div>
      ${cfg.lockStructure ? '<div class="rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold p-3 mb-3">Students have already started this quiz. You can fix wording, pictures, answers and marks; scores are recalculated automatically. Options cannot be added or removed.</div>' : ''}
      <div class="flex gap-5 items-start">
        <div class="grow min-w-0">
          <div data-head></div>
          <div data-cards></div>
          ${cfg.single || cfg.lockStructure ? '' : `<button type="button" data-act="add" class="w-full rounded-3xl border-2 border-dashed border-indigo-300 text-indigo-600 font-black py-4 hover:bg-indigo-50 qz-font text-base">+ Add question <span class="max-md:hidden text-xs text-indigo-400">(Ctrl + Enter)</span></button>`}
        </div>
        <aside class="max-lg:hidden shrink-0 sticky top-2" style="width:320px">
          <div class="flex justify-center gap-1.5 mb-2" data-themes></div>
          <div class="qz-phone" data-phone></div>
          <div class="flex justify-center mt-2">${QZ.switchHtml('data-show-key', true, 'Show the correct answer')}</div>
        </aside>
      </div>
      <div class="sticky bottom-0 z-30 pt-3">
        <div class="qz-foot qz-solid border border-slate-200 rounded-3xl shadow-lg p-3 flex flex-wrap items-center justify-end gap-2 md:gap-3">
          <div class="grow min-w-0 max-md:basis-full">
            <div class="qz-font text-sm font-extrabold text-slate-700" data-meter-text></div>
            <div class="qz-foot-track h-2.5 rounded-full bg-slate-100 overflow-hidden mt-1"><div class="h-full rounded-full transition-all" style="width:0;background:linear-gradient(90deg,#FACC15,#16A34A)" data-meter-bar></div></div>
          </div>
          ${withSets ? `<button type="button" data-act="later" class="qz-btn qz-btn-plain max-md:flex-1">${QZ.icon('bookmark')} Save for later</button>` : ''}
          <button type="button" data-act="save" class="qz-btn qz-btn-go max-md:flex-1">${QZ.icon('check')} ${esc(cfg.saveLabel || 'Save')}</button>
        </div>
      </div>`;

    root.addEventListener('click', e => {
      const button = e.target.closest('[data-act]');
      if (button && root.contains(button)) { e.preventDefault(); act(button); return; }
      const card = e.target.closest('[data-card]');
      if (card) setActive(card.dataset.card);
    });
    root.addEventListener('focusin', e => { const card = e.target.closest('[data-card]'); if (card) setActive(card.dataset.card); });
    root.addEventListener('input', e => {
      if (e.target.hasAttribute('data-set-name')) { E.name = e.target.value; E.dirty = true; saveDraft(); return; }
      const card = e.target.closest('[data-card]');
      const field = e.target.dataset.field;
      if (!card || !field || e.target.type === 'checkbox') return;
      const q = byKey(card.dataset.card);
      if (field === 'option') q.options.find(o => o.id === e.target.dataset.opt).text = e.target.value;
      else if (field === 'marks') q.marks = e.target.value;
      else if (field === 'time_sec') q.time_sec = e.target.value ? Number(e.target.value) : null;
      else if (field === 'media_url') { q.mediaDraft = e.target.value; if (e.inputType === 'insertFromPaste') addMediaLink(q, e.target.value, true); return; }
      else if (field === 'media_watch') { if (q.media) q.media = { ...q.media, watch_sec: Math.min(600, Math.max(0, Math.round(Number(e.target.value) || 0))) }; }
      else if (field === 'media_start' || field === 'media_end') return;   // read when the box is left
      else q[field] = e.target.value;
      changed(q);
    });
    root.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.headSwitch) {
        const key = t.dataset.headSwitch;
        E.header[key] = t.checked;
        if (key === 'shared') E.questions.forEach(q => { q.shared = undefined; });
        else {
          const level = { sameClass: 'class_name', sameSubject: 'subject', sameChapter: 'chapter', sameTopic: 'topic' }[key];
          if (!t.checked) E.questions.forEach(q => { q[level] = q[level] || E.header[level]; });
          else if (!E.header[level]) E.header[level] = E.questions[0][level] || '';
          renderHeader();
        }
        renderCards();
        changed();
        return;
      }
      if (t.hasAttribute('data-show-key')) { E.showKey = t.checked; updatePreview(); return; }
      const card = t.closest('[data-card]');
      if (card && (t.dataset.field === 'media_start' || t.dataset.field === 'media_end')) {
        const q = byKey(card.dataset.card);
        if (!q.media) return;
        const key = t.dataset.field === 'media_start' ? 'start' : 'end';
        const media = { ...q.media, [key]: QZ.parseClock(t.value) || null };
        if (media.end && media.end <= (media.start || 0)) { QZ.toast('“Stop at” must be after “Start at”.', 'info'); media.end = null; }
        if (media.end) media.watch_sec = Math.min(600, media.end - (media.start || 0));
        q.media = media;
        // Update in place: redrawing the card would swallow the tap on the next box.
        t.value = clock(media[key]);
        const end = card.querySelector('[data-field="media_end"]');
        if (!media.end && key === 'end') end.value = '';
        card.querySelector('[data-field="media_watch"]').value = media.watch_sec || '';
        const player = card.querySelector('.qz-media');
        if (player) player.outerHTML = QZ.mediaHtml(media);
        changed(q);
        return;
      }
      if (card && t.type === 'checkbox' && t.dataset.field) {
        const q = byKey(card.dataset.card);
        q[t.dataset.field] = t.checked;
        changed(q);
      }
    });
    root.addEventListener('keydown', e => {
      const card = e.target.closest('[data-card]');
      if (!card || e.key !== 'Enter') return;
      const q = byKey(card.dataset.card);
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); addQuestion(q); return; }
      if (e.target.dataset.field === 'media_url') { e.preventDefault(); addMediaLink(q, e.target.value); return; }
      if (e.target.dataset.field === 'option') {
        e.preventDefault();
        const i = q.options.findIndex(o => o.id === e.target.dataset.opt);
        const next = q.options[i + 1];
        if (next) card.querySelector(`[data-field="option"][data-opt="${next.id}"]`).focus();
        else if (q.options.length < 6 && !q.tf && !cfg.lockStructure && e.target.value.trim()) card.querySelector('[data-act="o-add"]').click();
      }
    });
    root.addEventListener('paste', e => {
      const card = e.target.closest('[data-card]');
      if (!card) return;
      const file = QZ.imageFromEvent(e);
      if (!file) return;
      e.preventDefault();
      attachImage(byKey(card.dataset.card), e.target.dataset.opt || null, file);
    });

    // Drag a number badge to reorder; drop a picture file on a card or option.
    let dragKey = null;
    const clearDrop = () => root.querySelectorAll('.qz-drop').forEach(el => el.classList.remove('qz-drop'));
    root.addEventListener('dragstart', e => {
      const handle = e.target.closest && e.target.closest('[data-drag]');
      if (!handle) return;
      dragKey = handle.dataset.drag;
      e.dataTransfer.setData('text/plain', dragKey);
      e.dataTransfer.effectAllowed = 'move';
    });
    root.addEventListener('dragend', () => { dragKey = null; clearDrop(); });
    root.addEventListener('dragover', e => {
      const card = e.target.closest('[data-card]');
      if (!card) return;
      const files = [...(e.dataTransfer.types || [])].includes('Files');
      if (!dragKey && !files) return;
      e.preventDefault();
      clearDrop();
      (files ? e.target.closest('[data-opt-row]') || card : card).classList.add('qz-drop');
    });
    root.addEventListener('dragleave', e => { if (!root.contains(e.relatedTarget)) clearDrop(); });
    root.addEventListener('drop', e => {
      const card = e.target.closest('[data-card]');
      clearDrop();
      if (!card) return;
      e.preventDefault();
      const q = byKey(card.dataset.card);
      if (dragKey) {
        const moved = byKey(dragKey);
        dragKey = null;
        if (moved && moved !== q) {
          const to = indexOf(q);
          E.questions.splice(indexOf(moved), 1);
          E.questions.splice(to, 0, moved);
          renderCards();
          changed();
        }
        return;
      }
      const row = e.target.closest('[data-opt-row]');
      const video = [...((e.dataTransfer && e.dataTransfer.files) || [])].find(f => /^video\//.test(f.type));
      if (video && !row) attachMedia(q, video);
      else attachImage(q, row ? row.dataset.optRow : null, QZ.imageFromEvent(e));
    });

    renderHeader();
    renderCards();
    renderThemes();
    updateMeter();
    updatePreview();
    QZ.icons();
    QZ.pushBack(goBack);

    const draft = readDraft();
    if (draft && draft.questions && draft.questions.some(q => !QZ.isBlank(q))) {
      $('[data-draft]').innerHTML = `
        <div class="rounded-2xl bg-sky-50 border border-sky-200 p-3 mb-3 flex flex-wrap items-center gap-2">
          <span class="text-xs font-bold text-sky-900 grow">You have ${draft.questions.length} unsaved question(s) from ${esc(QZ.fmtDateTime(draft.at))}.</span>
          <button type="button" data-act="restore" class="qz-btn qz-btn-primary">Restore them</button>
          <button type="button" data-act="discard" class="qz-btn qz-btn-plain">Discard</button>
        </div>`;
    }
    const firstText = $('[data-field="text"]');
    if (!QZ.isMobile() && E.header.class_name && firstText) firstText.focus();
    host.closest('.overflow-y-auto')?.scrollTo(0, 0);
  };
})();
