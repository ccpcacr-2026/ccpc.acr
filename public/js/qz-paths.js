// Learning paths: material a class takes in a fixed order. A step finishes by
// itself once the student has studied its material for the time set here.
// Opened from Study Material; API: app/api/study-admin/route.js.
(function () {
  'use strict';
  const QZ = window.QZ;
  const esc = QZ.esc;
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174';
  const field = 'qz-input';
  const KIND = { pdf: 'PDF', video: 'Video', youtube: 'YouTube', link: 'Video link' };

  let host = null;
  let api = null;
  let items = [];
  let canSeeAll = false;
  let me = '';
  let everyone = false;
  const lengths = new Map();   // material id → what its length allows

  const mins = seconds => Math.round((seconds / 60) * 10) / 10;
  const total = steps => `${mins(steps.reduce((n, s) => n + Number(s.seconds), 0))} min`;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // ── The list ──────────────────────────────────────────────────────────────

  function render(message) {
    host.innerHTML = `
      <div class="space-y-3">
        <p class="text-xs font-bold text-slate-500">Students take the steps in order. A step completes by itself when they have studied its material for the time you set; the clock stops while they are not really reading or watching.</p>
        <div class="flex flex-wrap items-center justify-between gap-2">
          ${QZ.readOnly() ? '<span></span>' : `<button type="button" class="qz-btn qz-btn-go" data-path-new>${QZ.icon('plus', 'h-3.5 w-3.5')} New learning path</button>`}
          ${canSeeAll ? QZ.switchHtml('data-path-everyone', everyone, 'All teachers') : ''}
        </div>
        ${message ? `<div class="py-10 text-center text-sm font-bold text-slate-500">${message}</div>`
    : items.map(p => `
          <article class="bg-white rounded-3xl border-2 border-slate-200 p-3 md:p-4 flex flex-col md:flex-row md:items-center gap-3" data-path="${p.id}">
            <div class="min-w-0 grow">
              <p class="text-[11px] font-bold text-slate-400 break-words">Class ${esc(p.class_name)}${p.session ? ` (${esc(p.session)})` : ''}</p>
              <p class="font-black text-slate-800 text-sm break-words">${esc(p.title)}</p>
              <p class="text-xs font-bold text-slate-500">${plural(p.steps.length, 'step')} · ${total(p.steps)}${String(p.created_by) === String(me) ? '' : ` · ${esc(p.created_by_name)}`}</p>
              <span class="qz-chip mt-1 ${p.published ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}">${p.published ? 'Students can see it' : 'Draft'}</span>
            </div>
            <div class="flex flex-wrap gap-2 md:shrink-0">
              <button type="button" class="qz-btn qz-btn-primary grow md:grow-0" data-path-progress="${p.id}">${QZ.icon('users', 'h-3.5 w-3.5')} Progress</button>
              ${QZ.readOnly() ? '' : `<button type="button" class="qz-btn qz-btn-plain" data-path-edit="${p.id}">${QZ.icon('pencil', 'h-3.5 w-3.5')} Edit</button>
              <button type="button" class="qz-btn qz-btn-plain" data-path-remove="${p.id}">${QZ.icon('trash-2', 'h-3.5 w-3.5')} Remove</button>`}
            </div>
          </article>`).join('') || '<div class="py-10 text-center text-sm font-bold text-slate-500">No learning path yet. Upload the material first, then put it in order here.</div>'}
      </div>`;
    QZ.icons();
  }

  async function load() {
    const target = host;
    render('<span class="qz-spin"></span>');
    try {
      const data = await api('paths', { everyone });
      if (target !== host || !host.isConnected) return;
      items = data.items;
      canSeeAll = data.can_see_all;
      me = data.me;
      render();
    } catch (err) {
      if (target === host) render(esc(err.message));
    }
  }

  // ── How long a step may ask for ───────────────────────────────────────────

  // The study clock counts a PDF page for at most 3 minutes and each part of a
  // video once, so a step must not ask for more than the material can give.
  async function measure(m) {
    if (m.kind === 'pdf') {
      await QZ.loadScript(`${PDFJS}/pdf.min.js`, () => window.pdfjsLib);
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS}/pdf.worker.min.js`;
      const doc = await window.pdfjsLib.getDocument({ url: m.url, isEvalSupported: false }).promise;
      const pages = doc.numPages;
      doc.destroy();
      return { max: Math.min(7200, pages * 150), text: plural(pages, 'page') };
    }
    const seconds = m.kind === 'video' ? await videoLength(m.url) : await youTubeLength(m.vid);
    if (!seconds) return null;
    // a little under the full length: each pause loses a few seconds
    const max = Math.floor((seconds * 0.8) / 30) * 30;
    return { max: Math.min(7200, Math.max(30, max)), text: `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')} long` };
  }

  const videoLength = url => new Promise(done => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : 0);
    v.onerror = () => done(0);
    setTimeout(() => done(0), 8000);
    v.src = url;
  });

  async function youTubeLength(id) {
    if (!(window.YT && window.YT.Player)) {
      await new Promise((resolve, reject) => {
        const before = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => { if (before) before(); resolve(); };
        QZ.loadScript('https://www.youtube.com/iframe_api').catch(reject);
        setTimeout(resolve, 8000);
      });
    }
    if (!(window.YT && window.YT.Player)) return 0;
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:-9999px;top:0;width:200px;height:120px';
    box.appendChild(document.createElement('div'));
    document.body.appendChild(box);
    return new Promise(done => {
      let player = null;
      const finish = seconds => { try { player.destroy(); } catch (_) { /* gone */ } box.remove(); done(seconds); };
      const timer = setTimeout(() => finish(0), 8000);
      player = new window.YT.Player(box.firstChild, {
        videoId: id,
        events: { onReady: () => { clearTimeout(timer); finish(player.getDuration() || 0); } },
      });
    });
  }

  function lengthOf(m) {
    if (!lengths.has(m.id)) lengths.set(m.id, measure(m).catch(() => null));
    return lengths.get(m.id);
  }

  // ── Making or changing a path ─────────────────────────────────────────────

  async function edit(path) {
    const [library, audience] = await Promise.all([api('materials', { shared: true }), QZ.api('get_audience_options')]);
    const materials = library.items.filter(m => m.vid !== 'link');   // a link to another website cannot be timed
    const withMaterial = [...new Set(materials.map(m => m.class_name))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!withMaterial.length) { QZ.toast('Upload study material first, then put it in order.', 'info'); return; }
    const state = {
      title: path?.title || '', class_name: path?.class_name || (withMaterial.length === 1 ? withMaterial[0] : ''),
      session: path?.session || '', published: !!path?.published,
      steps: (path?.steps || []).map(s => ({ material_id: s.material_id, seconds: s.seconds })),
    };
    if (!state.steps.length) state.steps.push({ material_id: 0, seconds: 300 });
    const box = QZ.modal({
      id: 'studyPathModal',
      title: path ? 'Edit learning path' : 'New learning path',
      size: 'lg',
      html: '<div class="space-y-3" data-body></div><p class="text-sm font-bold text-rose-600 mt-2" role="alert" data-error></p>',
      footer: `<button type="button" class="qz-btn qz-btn-plain grow md:grow-0" data-save="draft">${path?.published ? 'Hide from students' : 'Save as draft'}</button>
        <button type="button" class="qz-btn qz-btn-go grow md:grow-0" data-save="publish">${path?.published ? 'Save' : 'Publish to students'}</button>`,
    });
    const body = box.body.querySelector('[data-body]');
    const error = box.body.querySelector('[data-error]');
    // what this class and session can be given
    const choices = () => materials.filter(m => m.class_name === state.class_name && (!m.session || m.session === state.session));

    function paintLength(i) {
      const step = state.steps[i];
      const note = body.querySelector(`[data-length="${i}"]`);
      const m = materials.find(x => x.id === step.material_id);
      if (!note) return;
      note.textContent = m ? 'Checking its length…' : '';
      if (!m) return;
      lengthOf(m).then(found => {
        if (!note.isConnected || state.steps[i] !== step || step.material_id !== m.id) return;
        if (!found) { note.textContent = 'Length not known. Ask for less than it takes to finish it.'; return; }
        note.textContent = `${found.text}: at most ${mins(found.max)} min`;
        const input = body.querySelector(`[data-minutes="${i}"]`);
        input.max = mins(found.max);
        if (step.seconds > found.max) { step.seconds = found.max; input.value = mins(found.max); }
      });
    }

    function paint() {
      const sessions = audience.classes.find(c => c.name === state.class_name)?.sessions || [];
      const list = choices();
      body.innerHTML = `
        <label class="block"><span class="qz-label">Title</span><input class="${field}" maxlength="160" data-title value="${esc(state.title)}" placeholder="e.g. Motion, step by step"></label>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
          <label class="block"><span class="qz-label">Class</span><select class="${field}" data-class><option value="">Choose a class</option>${withMaterial.map(c => `<option ${c === state.class_name ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
          ${sessions.length ? `<label class="block"><span class="qz-label">Session</span><select class="${field}" data-session><option value="">All sessions</option>${sessions.map(s => `<option ${s === state.session ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>` : ''}
        </div>
        <p class="qz-label">Steps, in the order students take them</p>
        ${state.steps.map((step, i) => `
          <div class="rounded-2xl border border-slate-200 p-2.5 space-y-2" data-step="${i}">
            <div class="flex items-center gap-2">
              <b class="qz-font text-indigo-700 shrink-0">${i + 1}</b>
              <select class="${field}" data-material="${i}" aria-label="Material of step ${i + 1}"><option value="0">${state.class_name ? 'Choose material' : 'Choose the class first'}</option>${list.map(m => `<option value="${m.id}" ${m.id === step.material_id ? 'selected' : ''}>${esc(`${m.title} · ${KIND[m.kind]} · ${m.subject}`)}</option>`).join('')}</select>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <label class="flex items-center gap-1.5 text-xs font-black text-slate-600">Study time <input type="number" min="0.5" max="120" step="0.5" class="${field} qz-num !w-24" data-minutes="${i}" value="${mins(step.seconds)}"> min</label>
              <span class="grow text-[11px] font-bold text-slate-400" data-length="${i}"></span>
              <button type="button" class="qz-btn qz-btn-plain" data-up="${i}" ${i ? '' : 'disabled'} aria-label="Move step ${i + 1} up">${QZ.icon('arrow-up', 'h-3.5 w-3.5')}</button>
              <button type="button" class="qz-btn qz-btn-plain" data-down="${i}" ${i < state.steps.length - 1 ? '' : 'disabled'} aria-label="Move step ${i + 1} down">${QZ.icon('arrow-down', 'h-3.5 w-3.5')}</button>
              <button type="button" class="qz-btn qz-btn-plain" data-drop="${i}" ${state.steps.length > 1 ? '' : 'disabled'} aria-label="Remove step ${i + 1}">${QZ.icon('x', 'h-3.5 w-3.5')}</button>
            </div>
          </div>`).join('')}
        <button type="button" class="qz-btn qz-btn-plain w-full" data-more>${QZ.icon('plus', 'h-3.5 w-3.5')} Add a step</button>`;
      state.steps.forEach((s, i) => paintLength(i));
      QZ.icons();
    }

    body.addEventListener('input', e => {
      if (e.target.matches('[data-title]')) state.title = e.target.value;
      if (e.target.dataset.minutes !== undefined) state.steps[Number(e.target.dataset.minutes)].seconds = Math.round(Number(e.target.value) * 60) || 0;
    });
    body.addEventListener('change', e => {
      const t = e.target;
      if (t.matches('[data-class]')) {
        state.class_name = t.value;
        state.session = '';
        state.steps.forEach(s => { s.material_id = 0; });
        paint();
      } else if (t.matches('[data-session]')) {
        state.session = t.value;
        const allowed = new Set(choices().map(m => m.id));
        state.steps.forEach(s => { if (!allowed.has(s.material_id)) s.material_id = 0; });
        paint();
      } else if (t.dataset.material !== undefined) {
        state.steps[Number(t.dataset.material)].material_id = Number(t.value);
        paintLength(Number(t.dataset.material));
      } else if (t.dataset.minutes !== undefined) {
        const i = Number(t.dataset.minutes);
        const max = Number(t.max) || 120;
        const value = Math.min(max, Math.max(0.5, Number(t.value) || 0.5));
        t.value = value;
        state.steps[i].seconds = Math.round(value * 60);
      }
    });
    body.addEventListener('click', e => {
      const t = e.target.closest('[data-up], [data-down], [data-drop], [data-more]');
      if (!t) return;
      const move = (i, by) => { const [s] = state.steps.splice(i, 1); state.steps.splice(i + by, 0, s); };
      if (t.dataset.up !== undefined) move(Number(t.dataset.up), -1);
      else if (t.dataset.down !== undefined) move(Number(t.dataset.down), 1);
      else if (t.dataset.drop !== undefined) state.steps.splice(Number(t.dataset.drop), 1);
      else state.steps.push({ material_id: 0, seconds: 300 });
      paint();
    });
    box.foot.querySelectorAll('[data-save]').forEach(button => button.addEventListener('click', () => QZ.busy(button, async () => {
      error.textContent = '';
      try {
        await api('save_path', { id: path?.id, ...state, published: button.dataset.save === 'publish' });
      } catch (err) { error.textContent = err.message; return; }
      box.close();
      QZ.toast(button.dataset.save === 'publish' ? 'Students can see it now' : 'Saved, hidden from students');
      load();
    })));
    paint();
  }

  // ── Who has got how far ───────────────────────────────────────────────────

  async function progress(id) {
    const data = await api('path_progress', { id });
    const { path, steps, students } = data;
    const count = i => students.filter(s => s.steps[i].done).length;
    const finished = students.filter(s => s.steps.every(x => x.done)).length;
    const cell = (x, i) => (x.done ? '<span class="text-emerald-600">✓</span>'
      : x.seconds ? `<span class="text-amber-700 qz-num">${mins(x.seconds)}/${mins(steps[i].need)}</span>` : '<span class="text-slate-300">–</span>');
    const done = s => s.steps.filter(x => x.done).length;
    const box = QZ.modal({
      id: 'studyPathProgressModal',
      title: path.title,
      size: 'lg',
      html: `
        <p class="text-xs font-bold text-slate-500 mb-2">Class ${esc(path.class_name)}${path.session ? ` (${esc(path.session)})` : ''} · ${finished} of ${plural(students.length, 'student')} finished every step</p>
        <ol class="space-y-1 mb-3">${steps.map((s, i) => `<li class="text-xs font-bold text-slate-600 break-words">${i + 1}. ${esc(s.title)} · ${mins(s.need)} min · <span class="text-emerald-700">${count(i)} done</span></li>`).join('')}</ol>
        <input type="search" class="${field} mb-2" placeholder="Search name, roll or section" aria-label="Search students" data-find>
        <div data-rows></div>`,
      footer: `<button type="button" class="qz-btn qz-btn-plain" data-x>Close</button><button type="button" class="qz-btn qz-btn-primary" data-excel>${QZ.icon('download', 'h-3.5 w-3.5')} Excel</button>`,
    });
    const rows = box.body.querySelector('[data-rows]');
    const paint = words => {
      const found = students.filter(s => !words || `${s.name} ${s.roll} ${s.section}`.toLowerCase().includes(words));
      const shown = [...found].sort((a, b) => done(b) - done(a)).slice(0, 300);
      rows.innerHTML = `
        <div class="overflow-x-auto max-md:hidden"><table class="w-full text-xs">
          <thead><tr class="text-left text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100"><th class="py-1 pr-2">Section · Roll</th><th class="py-1 pr-2">Name</th>${steps.map((s, i) => `<th class="py-1 pr-2 text-center">${i + 1}</th>`).join('')}<th class="py-1">Done</th></tr></thead>
          <tbody>${shown.map(s => `<tr class="border-b border-slate-50"><td class="py-1 pr-2 qz-num">${esc(s.section)} · ${esc(s.roll)}</td><td class="py-1 pr-2 font-bold">${esc(s.name)}</td>${s.steps.map((x, i) => `<td class="py-1 pr-2 text-center font-bold">${cell(x, i)}</td>`).join('')}<td class="py-1 font-black qz-num">${done(s)}/${steps.length}</td></tr>`).join('')}</tbody>
        </table></div>
        <ul class="md:hidden space-y-2">${shown.map(s => `<li class="rounded-xl border border-slate-200 p-2 text-xs"><p class="font-bold break-words">${esc(s.name)} <span class="text-slate-400">· ${esc(s.section)} ${esc(s.roll)}</span></p><p class="flex flex-wrap gap-2 mt-1 font-bold">${s.steps.map((x, i) => `<span>${i + 1}: ${cell(x, i)}</span>`).join('')}<span class="ml-auto font-black">${done(s)}/${steps.length}</span></p></li>`).join('')}</ul>
        ${found.length > shown.length ? `<p class="text-[11px] font-bold text-slate-400 mt-1">Showing ${shown.length} of ${found.length}. The Excel file has everyone.</p>` : ''}
        ${found.length ? '' : '<p class="py-6 text-center text-xs font-bold text-slate-500">No student found.</p>'}`;
    };
    box.body.querySelector('[data-find]').addEventListener('input', e => paint(e.target.value.trim().toLowerCase()));
    box.foot.querySelector('[data-excel]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      await ensureXLSX();
      const X = window.XLSX;
      const head = ['Student ID', 'Name', 'Section', 'Roll', ...steps.flatMap((s, i) => [`Step ${i + 1}: ${s.title} (completed on)`, `Step ${i + 1} minutes studied`]), 'Steps completed'];
      const body = students.map(s => [s.student_id, s.name, s.section, s.roll, ...s.steps.flatMap(x => [x.done ? QZ.fmtDateTime(x.done) : '', mins(x.seconds)]), done(s)]);
      const book = X.utils.book_new();
      const sheet = X.utils.aoa_to_sheet([head, ...body]);
      sheet['!cols'] = head.map((h, i) => ({ wch: i === 1 ? 26 : 16 }));
      X.utils.book_append_sheet(book, sheet, 'Progress');
      X.writeFile(book, `${QZ.safeName(path.title)}_progress.xlsx`);
    }));
    paint('');
    QZ.icons();
  }

  // ── Events ────────────────────────────────────────────────────────────────

  async function onClick(e) {
    const t = e.target.closest('[data-path-new], [data-path-edit], [data-path-progress], [data-path-remove]');
    if (!t) return;
    const find = id => items.find(p => p.id === Number(id));
    if (t.hasAttribute('data-path-new')) QZ.busy(t, () => edit(null).catch(QZ.fail));
    else if (t.dataset.pathEdit) QZ.busy(t, () => edit(find(t.dataset.pathEdit)).catch(QZ.fail));
    else if (t.dataset.pathProgress) QZ.busy(t, () => progress(Number(t.dataset.pathProgress)).catch(QZ.fail));
    else if (await QZ.confirm('Remove this learning path? The material stays in the library, and finished steps are remembered.')) {
      try { await api('remove_path', { id: Number(t.dataset.pathRemove) }); QZ.toast('Removed'); } catch (err) { QZ.fail(err); }
      load();
    }
  }

  QZ.paths = {
    // `box` is an empty element inside the Study Material page.
    mount(box, call) {
      host = box;
      api = call;
      if (QZ.readOnly()) everyone = true;
      box.addEventListener('click', onClick);
      box.addEventListener('change', e => {
        if (e.target.matches('[data-path-everyone]')) { everyone = e.target.checked; load(); }
      });
      load();
    },
  };
})();
