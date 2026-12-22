// Quizzes page: the list and the quiz editor.
// Needs qz-common.js, qz-export.js, qz-editor.js and qz-bank.js.
(function () {
  'use strict';
  const QZ = window.QZ;
  const esc = QZ.esc;

  const STATES = {
    draft: ['Draft', 'bg-slate-200 text-slate-700'],
    scheduled: ['Scheduled', 'bg-sky-100 text-sky-800'],
    open: ['Open', 'bg-emerald-100 text-emerald-800'],
    closed: ['Closed', 'bg-rose-100 text-rose-700'],
  };
  const TYPES = { preparatory: ['Preparatory', 'bg-violet-100 text-violet-700'], post_lesson: ['Post-lesson', 'bg-amber-100 text-amber-800'] };
  const emptyFilter = () => ({ status: '', type: '', cls: '', subject: '', search: '' });
  const CONTENT = ['class_name', 'subject', 'chapter', 'topic', 'type', 'text', 'image', 'media', 'options', 'correct', 'marks', 'explanation', 'fixed_order', 'time_sec'];

  const S = { host: null, root: null, scope: 'mine', canSeeAll: false, canReview: false, archived: false, quizzes: null, filter: emptyFilter(), selected: new Set(), token: 0 };
  let pending = null; // what to open when the page is next mounted

  const alive = () => !!(S.root && S.root.isConnected);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const statePill = state => `<span class="qz-chip ${STATES[state][1]}">${STATES[state][0]}</span>`;
  const typePill = type => `<span class="qz-chip ${TYPES[type][1]}">${TYPES[type][0]}</span>`;
  const themeDot = theme => { const t = QZ.THEMES[theme] || QZ.THEMES.ocean; return `<span class="inline-block w-3.5 h-3.5 rounded-full shrink-0" style="background:linear-gradient(135deg,${t[0]},${t[1]})" aria-hidden="true"></span>`; };

  function audienceText(a) {
    if (!a) return '';
    if (a.mode === 'students') return plural((a.student_ids || []).length, 'picked student');
    const classes = new Map();
    const sessionOf = new Map();
    (a.sections || []).forEach(s => {
      if (!classes.has(s.class)) classes.set(s.class, []);
      if (s.section) classes.get(s.class).push(s.section);
      if (s.session) sessionOf.set(s.class, s.session);
    });
    const text = [...classes].map(([c, sections]) => `${c}${sections.length ? ` ${sections.join(', ')}` : ''}${sessionOf.has(c) ? ` (${sessionOf.get(c)})` : ''}`).join(' · ');
    return [text, a.group, a.session].filter(Boolean).join(' · ');
  }
  function windowText(q) {
    if (!q.opens_at && !q.closes_at) return q.status === 'draft' ? 'No dates yet' : 'Until you close it';
    return `${q.opens_at ? QZ.fmtDateTime(q.opens_at) : 'Now'} → ${q.closes_at ? QZ.fmtDateTime(q.closes_at) : 'open'}`;
  }
  const classesOf = q => (q.audience && q.audience.sections ? [...new Set(q.audience.sections.map(s => s.class))] : []);

  // ── List ──────────────────────────────────────────────────────────────────

  function showList() {
    if (QZ.readOnly()) S.scope = 'all';
    S.root = document.createElement('div');
    S.root.className = 'max-w-6xl mx-auto pt-3 pb-6 qz-page';
    S.host.innerHTML = '';
    S.host.appendChild(S.root);
    S.root.innerHTML = `
      <div class="qz-hero qz-font p-5 md:p-7 mb-4" style="--t1:#4F46E5;--t2:#C026D3;--t3:#EA580C">
        ${window.SZFont ? SZFont.button('absolute right-3 top-3 z-10') : ''}
        <span class="qz-shape" style="right:6%;top:-22px" aria-hidden="true">★</span>
        <span class="qz-shape" style="right:22%;bottom:-34px" aria-hidden="true">▲</span>
        <span class="qz-shape" style="right:40%;top:-30px" aria-hidden="true">●</span>
        <div class="relative flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 class="text-2xl md:text-3xl font-extrabold leading-tight">Quizzes</h2>
            <p class="text-sm font-semibold text-white/80">Preparation before a lesson, a check after it.</p>
          </div>
          <div class="flex flex-wrap gap-2">${QZ.previewButton()}${QZ.readOnly() ? '' : `<button type="button" data-act="new" class="qz-btn qz-btn-fun">${QZ.icon('plus')} New quiz</button>`}</div>
        </div>
      </div>
      <div class="qz-tabs mb-3" data-scope></div>
      <div class="bg-white rounded-2xl border border-slate-200 p-3 mb-3">
        <div class="flex gap-2">
          <input type="search" class="qz-input" data-search placeholder="Search by title, chapter or topic…" aria-label="Search quizzes" value="${esc(S.filter.search)}">
          <button type="button" data-act="filters" class="qz-btn qz-btn-plain md:!hidden">${QZ.icon('sliders-horizontal')} Filter</button>
        </div>
        <div class="flex gap-1 overflow-x-auto mt-2" data-status></div>
        <div class="flex flex-wrap items-center gap-3 mt-2 max-md:hidden" data-filters></div>
      </div>
      <div data-list></div>
      <div data-bulk></div>`;
    bindList();
    renderControls();
    QZ.icons();
    loadList();
  }

  const options = (values, current, all) => `<option value="">${all}</option>${values.map(v => `<option value="${esc(v)}" ${v === current ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;

  function filterControls() {
    const list = S.quizzes || [];
    const classes = [...new Set(list.flatMap(classesOf))].sort();
    const subjects = [...new Set(list.flatMap(q => String(q.subject || '').split(', ')).filter(Boolean))].sort();
    return `
      <select class="qz-input !w-auto max-md:!w-full" data-f="type" aria-label="Quiz type"><option value="">Any type</option><option value="preparatory" ${S.filter.type === 'preparatory' ? 'selected' : ''}>Preparatory</option><option value="post_lesson" ${S.filter.type === 'post_lesson' ? 'selected' : ''}>Post-lesson</option></select>
      <select class="qz-input !w-auto max-md:!w-full" data-f="cls" aria-label="Class">${options(classes, S.filter.cls, 'All classes')}</select>
      <select class="qz-input !w-auto max-md:!w-full" data-f="subject" aria-label="Subject">${options(subjects, S.filter.subject, 'All subjects')}</select>
      ${QZ.switchHtml('data-f-archived', S.archived, 'Show archived')}`;
  }

  function renderControls() {
    if (!alive()) return;
    const scopes = QZ.readOnly() ? [] : [['mine', 'My quizzes'], ...(S.canReview ? [['review', 'To review']] : []), ...(S.canSeeAll ? [['all', 'All teachers']] : [])];
    S.root.querySelector('[data-scope]').innerHTML = scopes.length > 1
      ? scopes.map(([v, label]) => `<button type="button" data-act="scope" data-v="${v}" class="qz-tab ${S.scope === v ? 'on' : 'bg-white border border-slate-200'}">${label}</button>`).join('')
      : '';
    S.root.querySelector('[data-status]').innerHTML = [['', 'All'], ...Object.entries(STATES).map(([k, v]) => [k, v[0]])].map(([v, label]) => {
      const n = (S.quizzes || []).filter(q => !v || q.state === v).length;
      return `<button type="button" data-act="status" data-v="${v}" class="qz-tab ${S.filter.status === v ? 'on' : 'bg-slate-50'}">${label}${S.quizzes ? ` <span class="qz-num opacity-70">${n}</span>` : ''}</button>`;
    }).join('');
    S.root.querySelector('[data-filters]').innerHTML = filterControls();
  }

  async function loadList() {
    if (!alive()) return;
    const token = ++S.token;
    const list = S.root.querySelector('[data-list]');
    if (!S.quizzes) list.innerHTML = '<div class="py-10 text-center text-indigo-500"><span class="qz-spin"></span></div>';
    try {
      const res = await QZ.api('list_quizzes', { scope: S.scope, show_archived: S.archived });
      if (token !== S.token || !alive()) return;
      S.quizzes = res.quizzes;
      S.canSeeAll = res.can_see_all;
      S.canReview = res.can_review;
      renderControls();
      renderList();
    } catch (err) {
      if (token !== S.token || !alive()) return;
      list.innerHTML = `<div class="rounded-2xl bg-red-50 border border-red-200 p-4 text-sm font-bold text-red-700">${esc(err.message)} <button type="button" data-act="retry" class="underline ml-1">Try again</button></div>`;
    }
  }

  function visible() {
    const f = S.filter;
    const term = QZ.norm(f.search);
    return (S.quizzes || []).filter(q => (!f.status || q.state === f.status)
      && (!f.type || q.quiz_type === f.type)
      && (!f.cls || classesOf(q).includes(f.cls))
      && (!f.subject || String(q.subject).split(', ').includes(f.subject))
      && (!term || QZ.norm(`${q.title} ${q.chapter} ${q.topics} ${q.created_by_name}`).includes(term)));
  }

  function rowActions(q, labelled) {
    const button = (act, icon, label, cls) => `<button type="button" data-act="${act}" data-id="${q.id}" title="${label}" aria-label="${label}" class="qz-btn ${cls || 'qz-btn-plain'} !min-h-[36px] ${labelled ? '' : '!px-2.5'}">${QZ.icon(icon, 'h-3.5 w-3.5')}${labelled ? ` ${label}` : ''}</button>`;
    const out = [];
    const full = q.mine || QZ.roles().includes('Admin');
    const editable = full || !!q.may_change;
    if (QZ.results && q.status !== 'draft') out.push(button('results', 'bar-chart-3', 'Results', 'qz-btn-primary'));
    out.push(button('edit', editable ? 'pencil' : 'eye', editable ? 'Edit' : 'View', QZ.results && q.status !== 'draft' ? '' : 'qz-btn-primary'));
    if (!QZ.readOnly()) out.push(button('duplicate', 'copy', 'Duplicate'));
    if (editable && !QZ.readOnly()) {
      if (q.state === 'open') out.push(button('close', 'square', 'Close now'));
      if (q.state === 'scheduled') {
        if (full) out.push(button('start', 'play', 'Start now'));
        out.push(button('unschedule', 'calendar-x', 'Unschedule'));
      }
      if (full && q.state === 'closed' && !q.archived) out.push(button('reopen', 'rotate-ccw', 'Reopen'));
      if (q.attempted === 0) out.push(button('delete', 'trash-2', 'Delete', 'qz-btn-danger'));
      else out.push(button('archive', q.archived ? 'archive-restore' : 'archive', q.archived ? 'Restore' : 'Archive'));
    }
    return out.join('');
  }

  const taken = q => (q.state === 'draft' ? '—' : `<b class="qz-num">${q.attempted}</b><span class="text-slate-400 qz-num">/${q.eligible}</span>`);

  function renderList() {
    if (!alive()) return;
    const list = S.root.querySelector('[data-list]');
    const rows = visible();
    if (!rows.length) {
      const none = !(S.quizzes || []).length;
      list.innerHTML = `
        <div class="text-center bg-white rounded-3xl border border-dashed border-slate-300 py-12 px-5">
          <div class="qz-font text-5xl mb-2" aria-hidden="true">🎯</div>
          <p class="qz-font text-lg font-extrabold text-slate-700">${none ? 'No quizzes yet' : 'Nothing matches these filters'}</p>
          <p class="text-xs font-semibold text-slate-400 mt-1">${none ? 'Pick questions from your bank and give your class a game to play.' : 'Try another status or clear the search.'}</p>
          ${none && !QZ.readOnly() ? '<div class="flex justify-center mt-4"><button type="button" data-act="new" class="qz-btn qz-btn-fun">+ New quiz</button></div>' : ''}
        </div>`;
      renderBulk();
      QZ.icons();
      return;
    }
    const check = q => (QZ.results ? `<input type="checkbox" class="qz-check w-4 h-4 accent-indigo-600" data-pick="${q.id}" ${S.selected.has(q.id) ? 'checked' : ''} ${q.status === 'draft' ? 'disabled' : ''} aria-label="Select ${esc(q.title)} for a combined export">` : '');
    list.innerHTML = `
      <div class="bg-white rounded-3xl border border-slate-200 overflow-x-auto max-md:hidden">
        <table class="w-full text-xs">
          <thead><tr class="text-left text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100">
            ${QZ.results ? '<th class="pl-4 py-3"></th>' : ''}<th class="px-4 py-3">Quiz</th><th class="px-2 py-3">For</th><th class="px-2 py-3">When</th><th class="px-2 py-3">Status</th><th class="px-2 py-3 text-center">Taken</th><th class="px-2 py-3 text-center">Average</th><th class="px-4 py-3"></th></tr></thead>
          <tbody>${rows.map(q => `
            <tr class="border-b border-slate-50 align-middle" data-quiz="${q.id}">
              ${QZ.results ? `<td class="pl-4">${check(q)}</td>` : ''}
              <td class="px-4 py-3 max-w-[280px]">
                <div class="flex items-center gap-2">${themeDot(q.theme)}<button type="button" data-act="edit" data-id="${q.id}" class="qz-font text-sm font-extrabold text-slate-800 text-left break-words hover:text-indigo-700">${esc(q.title)}</button></div>
                <div class="flex flex-wrap gap-1 mt-1">${typePill(q.quiz_type)}<span class="text-slate-400 font-semibold">${esc([q.subject, q.chapter].filter(Boolean).join(' · '))}</span>${q.mine ? '' : `<span class="qz-chip bg-violet-50 text-violet-700">by ${esc(q.created_by_name)}</span>`}</div>
              </td>
              <td class="px-2 py-3 font-semibold text-slate-600 max-w-[170px]">${esc(audienceText(q.audience)) || '—'}</td>
              <td class="px-2 py-3 font-semibold text-slate-500 whitespace-nowrap">${esc(windowText(q))}</td>
              <td class="px-2 py-3">${statePill(q.state)}</td>
              <td class="px-2 py-3 text-center">${taken(q)}</td>
              <td class="px-2 py-3 text-center font-black qz-num">${q.avg_percent === null ? '—' : `${q.avg_percent}%`}</td>
              <td class="px-4 py-3"><div class="flex justify-end gap-1.5">${rowActions(q)}</div></td>
            </tr>`).join('')}</tbody>
        </table>
      </div>
      <div class="md:hidden space-y-3">${rows.map(q => `
        <article class="bg-white rounded-3xl border border-slate-200 p-4" data-quiz="${q.id}">
          <div class="flex items-start gap-2">
            ${check(q)}${themeDot(q.theme)}
            <h3 class="qz-font text-base font-extrabold text-slate-800 grow min-w-0 break-words leading-snug">${esc(q.title)}</h3>
            ${statePill(q.state)}
          </div>
          <div class="flex flex-wrap gap-1 mt-2">${typePill(q.quiz_type)}${q.subject ? `<span class="qz-chip bg-indigo-50 text-indigo-700">${esc(q.subject)}</span>` : ''}${q.mine ? '' : `<span class="qz-chip bg-violet-50 text-violet-700">by ${esc(q.created_by_name)}</span>`}</div>
          <p class="text-xs font-semibold text-slate-500 mt-2">${esc(audienceText(q.audience)) || 'No students chosen'}<br>${esc(windowText(q))}</p>
          ${q.state === 'draft' ? `<p class="text-xs font-bold text-slate-400 mt-1">${plural(q.question_count, 'question')}</p>` : `<p class="text-xs font-bold text-slate-600 mt-1">Taken by ${taken(q)}${q.avg_percent === null ? '' : ` · average <b class="qz-num">${q.avg_percent}%</b>`}</p>`}
          <div class="flex flex-wrap justify-end gap-1.5 mt-3">${rowActions(q, true)}</div>
        </article>`).join('')}</div>`;
    renderBulk();
    QZ.icons();
  }

  function renderBulk() {
    const host = S.root.querySelector('[data-bulk]');
    const n = S.selected.size;
    host.innerHTML = n && QZ.results ? `
      <div class="sticky bottom-0 z-30 pt-3">
        <div class="rounded-3xl shadow-xl p-2.5 text-white flex items-center gap-2" style="background:linear-gradient(135deg,#0B3D91,#1E88E5)">
          <span class="qz-font font-extrabold px-2 qz-num">${n} selected</span>
          <button type="button" data-act="combined" class="qz-btn qz-btn-fun ml-auto">${QZ.icon('sheet', 'h-3.5 w-3.5')} Export combined results</button>
          <button type="button" data-act="clear" class="qz-btn qz-btn-glass" aria-label="Clear selection">✕</button>
        </div>
      </div>` : '';
    QZ.icons();
  }

  function askClosing(title, current) {
    return new Promise(resolve => {
      let answer;
      const modal = QZ.modal({
        id: 'qzReopenModal', title, size: 'sm',
        html: `<label class="block"><span class="qz-label">New closing time (leave empty to close it yourself later)</span><input type="datetime-local" class="qz-input" data-closes value="${esc(toLocal(current))}"></label>`,
        footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-go" data-go>Reopen</button>',
        onClose: () => resolve(answer),
      });
      modal.foot.querySelector('[data-go]').addEventListener('click', () => { answer = { closes_at: fromLocal(modal.body.querySelector('[data-closes]').value) }; modal.close(); });
    });
  }

  async function changeSchedule(id, title, startNow) {
    const question = startNow ? `Start “${title}” now? Students can take it at once.`
      : `Call off the schedule of “${title}”? It goes back to draft and students no longer see it.`;
    if (!(await QZ.confirm(question))) return null;
    const res = await QZ.api('set_quiz_status', { id, op: startNow ? 'start_now' : 'unschedule' });
    QZ.toast(startNow ? 'Quiz started.' : 'Back to draft.');
    return res.quiz;
  }

  async function quizAction(name, id, button) {
    const quiz = S.quizzes.find(q => q.id === id);
    if (!quiz) return;
    if (name === 'results') { QZ.results.open(S.host, id, () => showList()); return; }
    await QZ.busy(button, async () => {
      try {
        if (name === 'edit') await openExisting(id);
        else if (name === 'duplicate') { const res = await QZ.api('duplicate_quiz', { id }); QZ.toast('Copied. Set the dates and publish when ready.'); await openExisting(res.quiz.id); }
        else if (name === 'close') {
          if (!(await QZ.confirm(`Close “${quiz.title}” now? Anyone still taking it is submitted with what they have answered.`))) return;
          await QZ.api('set_quiz_status', { id, op: 'close' });
          QZ.toast('Quiz closed.');
          await loadList();
        } else if (name === 'start' || name === 'unschedule') {
          if (await changeSchedule(id, quiz.title, name === 'start')) await loadList();
        } else if (name === 'reopen') {
          const answer = await askClosing(`Reopen “${quiz.title}”`, null);
          if (!answer) return;
          await QZ.api('set_quiz_status', { id, op: 'reopen', closes_at: answer.closes_at });
          QZ.toast('Quiz reopened.');
          await loadList();
        } else if (name === 'delete') {
          if (!(await QZ.confirm(`Delete “${quiz.title}”? The questions stay in the bank.`))) return;
          await QZ.api('delete_quiz', { id });
          QZ.toast('Quiz deleted.');
          await loadList();
        } else if (name === 'archive') {
          if (!quiz.archived && !(await QZ.confirm(`Archive “${quiz.title}”? Students no longer see it; results are kept.`))) return;
          await QZ.api('archive_quiz', { id, archived: !quiz.archived });
          await loadList();
        }
      } catch (err) {
        QZ.fail(err);
      }
    });
  }

  function bindList() {
    const search = QZ.debounce(value => { S.filter.search = value; renderList(); }, 200);
    const onChange = e => {
      const t = e.target;
      if (t.dataset.f) { S.filter[t.dataset.f] = t.value; renderList(); }
      else if (t.hasAttribute('data-f-archived')) { S.archived = t.checked; loadList(); }
      else if (t.dataset.pick) { if (t.checked) S.selected.add(Number(t.dataset.pick)); else S.selected.delete(Number(t.dataset.pick)); renderList(); }
    };
    S.root.addEventListener('change', onChange);
    S.root.addEventListener('input', e => { if (e.target.hasAttribute('data-search')) search(e.target.value); });
    S.root.addEventListener('click', e => {
      const button = e.target.closest('[data-act]');
      if (!button || !S.root.contains(button)) return;
      e.preventDefault();
      const name = button.dataset.act;
      if (name === 'new') openEditor();
      else if (name === 'retry') loadList();
      else if (name === 'scope') { S.scope = button.dataset.v; S.quizzes = null; S.selected.clear(); renderControls(); loadList(); }
      else if (name === 'status') { S.filter.status = button.dataset.v; renderControls(); renderList(); }
      else if (name === 'clear') { S.selected.clear(); renderList(); }
      else if (name === 'combined') QZ.busy(button, () => QZ.results.exportCombined([...S.selected]).catch(QZ.fail));
      else if (name === 'filters') {
        const sheet = QZ.modal({ id: 'qzQuizFilterModal', title: 'Filter quizzes', size: 'sm', html: `<div class="flex flex-col gap-3">${filterControls()}</div>`, footer: '<button type="button" class="qz-btn qz-btn-primary w-full" data-x>Show results</button>' });
        sheet.el.addEventListener('change', onChange);
      } else quizAction(name, Number(button.dataset.id), button);
    });
  }

  // ── Editor: state ─────────────────────────────────────────────────────────

  const toLocal = iso => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const fromLocal = value => (value ? new Date(value).toISOString() : null);

  const blankQuiz = () => ({
    id: null, title: '', quiz_type: 'post_lesson', class_dates: [], lesson_plan_ids: [], instructions: '',
    audience: { mode: 'sections', sections: [], group: '', session: '', student_ids: [] },
    questions: [], draw_count: null, balance_topics: false, opens_at: null, closes_at: null,
    timer_mode: 'quiz', time_limit_min: 10, question_time_sec: 30, max_attempts: 1, score_policy: 'best',
    shuffle_questions: true, shuffle_options: true, negative_mark: 0, option_labels: 'ABCD',
    result_visibility: 'immediate', show_answers: 'after_close', leaderboard: 'top10', rank_by: 'points',
    theme: Object.keys(QZ.THEMES)[Math.floor(Math.random() * 6)], feedback_mode: 'end', lifelines: 0, status: 'draft',
  });

  // A bank row or set question, copied into a quiz.
  const quizQuestion = q => ({
    ...Object.fromEntries(CONTENT.map(k => [k, q[k] === undefined ? null : QZ.clone(q[k])])),
    id: QZ.qid(),
    bank_id: q.bank_id || (q.created_by ? q.id : null),
    edited: !!q.edited,
    is_shared: !!q.is_shared,
    voided: false,
    ...(q.alt ? { alt: QZ.clone(q.alt) } : {}),
  });

  let Z = null; // the quiz being edited
  let ED = null; // editor extras: { root, dirty, hasAttempts, canEdit, audience, count, preset, sessionFor }
  const draftKey = () => `qzQuizDraft:${QZ.userId()}`;

  function adopt(quiz) {
    Z = { ...blankQuiz(), ...quiz, audience: { ...blankQuiz().audience, ...(quiz.audience || {}) } };
    // The older one-for-all session moves onto each chosen section.
    const { session, sections } = Z.audience;
    if (session) Z.audience = { ...Z.audience, session: '', sections: sections.map(x => ({ ...x, session: x.session || session })) };
  }

  async function openExisting(id, extra) {
    const res = await QZ.api('get_quiz', { id });
    adopt(res.quiz);
    ED = { dirty: false, hasAttempts: res.has_attempts, canEdit: res.can_edit, reviewing: !!res.reviewing, preset: null, sessionFor: {} };
    const added = extra && extra.length ? addQuestions(extra) : 0;
    render();
    // "Add to a draft quiz" from the bank is saved at once, not left on screen.
    if (!extra || !extra.length) return;
    if (!added) QZ.toast('Those questions are already in this quiz.', 'info');
    else if (await save(false, null)) { render(); QZ.toast(`${plural(added, 'question')} added to “${Z.title}”.`); }
  }

  function openEditor(seed) {
    adopt(blankQuiz());
    ED = { dirty: false, hasAttempts: false, canEdit: true, preset: null, sessionFor: {} };
    if (seed) {
      if (seed.title) Z.title = seed.title;
      if (seed.questions) addQuestions(seed.questions);
    }
    render();
    if (!seed) offerDraft();
  }

  const contentKey = q => JSON.stringify([q.text || '', q.image || null, (q.media && q.media.url) || null, (q.options || []).map(o => [o.text || '', o.image || null])]);

  // Skips what the quiz already holds, by bank question or by identical content.
  function addQuestions(list) {
    const ids = new Set(Z.questions.flatMap(q => [q.bank_id, q.alt && q.alt.bank_id]).filter(Boolean));
    const contents = new Set(Z.questions.map(contentKey));
    // A question and its translation count once: the second of a pair is skipped.
    const fresh = [];
    list.map(quizQuestion).forEach(q => {
      if ((q.bank_id && ids.has(q.bank_id)) || contents.has(contentKey(q))) return;
      fresh.push(q);
      [q.bank_id, q.alt && q.alt.bank_id].filter(Boolean).forEach(id => ids.add(id));
    });
    if (!Z.questions.length && fresh.some(q => QZ.hasBangla(q.text))) Z.option_labels = 'কখগঘ';
    Z.questions.push(...fresh);
    if (fresh.length) ED.dirty = true;
    return fresh.length;
  }

  function offerDraft() {
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(draftKey()) || 'null'); } catch (_) { /* ignore */ }
    const box = ED.root.querySelector('[data-draft]');
    if (!draft || !draft.quiz) return;
    box.innerHTML = `
      <div class="rounded-2xl bg-sky-50 border border-sky-200 p-3 mb-3 flex flex-wrap items-center gap-2">
        <span class="text-xs font-bold text-sky-900 grow">You have an unsaved quiz from ${esc(QZ.fmtDateTime(draft.at))}${draft.quiz.title ? `: “${esc(draft.quiz.title)}”` : ''}.</span>
        <button type="button" data-act="restore" class="qz-btn qz-btn-primary">Restore it</button>
        <button type="button" data-act="drop-draft" class="qz-btn qz-btn-plain">Discard</button>
      </div>`;
  }

  const keepDraft = QZ.debounce(() => {
    if (!Z || Z.id || !ED.dirty) return;
    try { localStorage.setItem(draftKey(), JSON.stringify({ at: Date.now(), quiz: Z })); } catch (_) { /* storage full */ }
  }, 800);
  const clearDraft = () => { keepDraft.cancel(); try { localStorage.removeItem(draftKey()); } catch (_) { /* ignore */ } };

  // ── Editor: checks ────────────────────────────────────────────────────────

  const live = () => Z.questions.filter(q => !q.voided);
  const questionProblem = q => (QZ.TAG_LEVELS.some(k => !String(q[k] || '').trim()) ? 'Pick a class, subject, chapter and topic.' : QZ.problem(q));
  const drawn = () => (Z.draw_count ? Math.min(Z.draw_count, live().length) : live().length);
  const watchTotal = () => live().reduce((s, q) => s + ((q.media && Number(q.media.watch_sec)) || 0), 0);

  // What stops publishing (the server checks the same things again).
  function blockers() {
    const out = [];
    if (!Z.title.trim()) out.push('Give the quiz a title');
    if (!live().length) out.push('Add questions');
    const bad = Z.questions.findIndex(q => !q.voided && questionProblem(q));
    if (bad >= 0) out.push(`Finish question ${bad + 1}`);
    if (!ED.hasAttempts && Z.draw_count && Z.draw_count > live().length) out.push(`“Questions per student” is more than the ${live().length} in the quiz`);
    if (Z.timer_mode === 'quiz' && !(Number(Z.time_limit_min) > 0)) out.push('Set the time limit');
    if (Z.opens_at && Z.closes_at && Date.parse(Z.closes_at) <= Date.parse(Z.opens_at)) out.push('Closing time must be after opening time');
    if (Z.status !== 'published' && Z.closes_at && Date.parse(Z.closes_at) <= Date.now()) out.push('The closing time is already past');
    const a = Z.audience;
    if (a.mode === 'students' ? !a.student_ids.length : !a.sections.length) out.push('Choose who takes it');
    return out;
  }

  function warnings() {
    const out = [];
    const marks = new Set(live().map(q => Number(q.marks)));
    if (Z.draw_count && Z.draw_count < live().length && marks.size > 1) out.push('Questions carry different marks, so students drawing different sets get different totals.');
    if (Z.max_attempts === null && Z.show_answers === 'after_submit' && !Z.closes_at) out.push('With no limit on tries and no closing time, students see the answers only after you close the quiz.');
    if (Z.max_attempts !== 1) {
      const pool = live().length;
      const each = Z.draw_count && Z.draw_count < pool ? Z.draw_count : pool;
      const repeats = Math.max(0, 2 * each - pool);
      if (pool && repeats === each) out.push('A second try gets the same questions. For different ones, add more questions than each student gets.');
      else if (repeats) out.push(`A second try repeats ${repeats} of ${each} questions. Add ${repeats} more to the pool for a completely new set.`);
    }
    if (Z.timer_mode === 'quiz' && Z.closes_at && Number(Z.time_limit_min) > 0) {
      const room = (Date.parse(Z.closes_at) - Math.max(Date.now(), Z.opens_at ? Date.parse(Z.opens_at) : 0)) / 60000;
      if (room > 0 && room < Number(Z.time_limit_min)) out.push('The quiz closes before the full time limit can be used.');
    }
    if (Z.timer_mode === 'quiz' && watchTotal() > 0) out.push(`Videos take about ${QZ.fmtDuration(watchTotal())} to watch — include that in the time limit.`);
    return out;
  }

  // ── Editor: screen ────────────────────────────────────────────────────────

  const section = (icon, title, body, key) => `
    <section class="bg-white rounded-3xl border border-slate-200 p-4 md:p-5 mb-3" data-section="${key}">
      <h3 class="qz-font text-lg font-extrabold text-slate-800 flex items-center gap-2 mb-3">${QZ.icon(icon, 'h-5 w-5 text-indigo-500')} ${title}</h3>
      ${body}
    </section>`;

  const field = (label, control, hint) => `<label class="block"><span class="qz-label">${label}</span>${control}${hint ? `<span class="block text-[11px] font-semibold text-slate-400 mt-1">${hint}</span>` : ''}</label>`;
  const select = (key, value, list, disabled) => `<select class="qz-input" data-set="${key}" ${disabled ? 'disabled' : ''}>${list.map(([v, label]) => `<option value="${v}" ${String(value) === String(v) ? 'selected' : ''}>${label}</option>`).join('')}</select>`;
  const choice = (key, value, list, disabled) => `<div class="flex flex-wrap gap-1.5" role="radiogroup">${list.map(([v, label]) => `<button type="button" role="radio" aria-checked="${value === v}" data-act="choose" data-key="${key}" data-v="${v}" ${disabled ? 'disabled' : ''} class="qz-tab ${value === v ? 'on' : 'bg-slate-100'} disabled:opacity-50">${label}</button>`).join('')}</div>`;

  function basicsHtml() {
    return `
      <div class="space-y-3">
        ${field('Title', `<input type="text" class="qz-input qz-font !text-base" data-set="title" maxlength="200" value="${esc(Z.title)}" placeholder="e.g. Vectors — quick check">`)}
        <div><span class="qz-label">Kind of quiz</span>${choice('quiz_type', Z.quiz_type, [['preparatory', '🚀 Preparatory (before the lesson)'], ['post_lesson', '✅ Post-lesson (after it)']])}</div>
        <div>
          <span class="qz-label">Class days it covers</span>
          <div class="flex flex-wrap items-center gap-1.5">
            ${Z.class_dates.map(d => `<span class="qz-chip bg-sky-50 text-sky-800">${esc(QZ.fmtDate(`${d}T00:00`))}<button type="button" data-act="date-remove" data-v="${d}" class="qz-thumb-x font-black ml-1" aria-label="Remove ${d}">×</button></span>`).join('')}
            <input type="date" class="qz-input !w-44" data-add-date aria-label="Add a class day">
            <button type="button" data-act="plans" class="qz-btn qz-btn-plain">${QZ.icon('notebook-pen', 'h-3.5 w-3.5')} Link lesson plans${Z.lesson_plan_ids.length ? ` (${Z.lesson_plan_ids.length})` : ''}</button>
          </div>
        </div>
        ${field('Instructions for students (optional)', `<textarea class="qz-input" rows="2" data-set="instructions" placeholder="e.g. Read chapter 3 first.">${esc(Z.instructions)}</textarea>`)}
      </div>`;
  }

  function poolChips() {
    const count = new Map();
    live().forEach(q => { const key = [q.chapter, q.topic].filter(Boolean).join(' › '); count.set(key, (count.get(key) || 0) + 1); });
    return [...count].map(([name, n], i) => `<span class="qz-chip text-white" style="background:${QZ.COLORS[i % 6]}">${esc(name || 'No topic')} · ${n}</span>`).join('');
  }

  // When some questions carry both a Bangla and an English wording, say who reads what.
  function languageNote() {
    const all = live();
    const both = all.filter(q => q.alt).length;
    if (!both) return '';
    const missing = all.length - both;
    return `<p class="rounded-2xl ${missing ? 'bg-amber-50 border border-amber-200 text-amber-900' : 'bg-emerald-50 border border-emerald-200 text-emerald-900'} text-xs font-bold p-3 mb-3">${missing
      ? `${both} of ${all.length} questions have both a Bangla and an English wording. Students read each in their own language (set by their section); the other ${missing} stay as written, in one language.`
      : `All ${all.length} questions have both a Bangla and an English wording. Each student reads them in their own language, set by their section.`}</p>`;
  }

  function questionRow(q, i) {
    const problem = !q.voided && questionProblem(q);
    const button = (act, icon, label, off) => `<button type="button" data-act="${act}" data-id="${q.id}" title="${label}" aria-label="${label}" ${off ? 'disabled' : ''} class="w-9 h-9 rounded-xl inline-flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25">${QZ.icon(icon)}</button>`;
    return `
      <li class="flex items-start gap-2 rounded-2xl border ${problem ? 'border-red-300 bg-red-50' : 'border-slate-200'} p-2.5 ${q.voided ? 'opacity-50' : ''}" data-q="${q.id}">
        <span class="qz-font shrink-0 w-7 h-7 rounded-xl text-white font-extrabold text-sm inline-flex items-center justify-center" style="background:${QZ.COLORS[i % 6]}">${i + 1}</span>
        <div class="min-w-0 grow">
          <p class="qz-font text-sm font-bold text-slate-800 break-words ${q.voided ? 'line-through' : ''}" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(q.text) || (q.media ? '▶ Video question' : '🖼 Picture question')}</p>
          <div class="flex flex-wrap gap-1 mt-1">
            <span class="qz-chip bg-teal-50 text-teal-700">${esc(q.topic || 'No topic')}</span>
            <span class="qz-chip bg-amber-50 text-amber-800">${Number(q.marks)} mark${Number(q.marks) > 1 ? 's' : ''}</span>
            ${q.type === 'multi' ? '<span class="qz-chip bg-fuchsia-50 text-fuchsia-700">Multiple</span>' : ''}
            ${q.media ? `<span class="qz-chip bg-rose-50 text-rose-700">▶ ${QZ.mediaName(q.media)}</span>` : ''}
            ${q.image ? '<span class="qz-chip bg-slate-100 text-slate-500">Picture</span>' : ''}
            ${q.alt ? `<span class="qz-chip bg-emerald-100 text-emerald-800" title="Students read it in their own language">BV + EV</span>` : ''}
            ${q.voided ? '<span class="qz-chip bg-slate-200 text-slate-600">Voided — not counted</span>' : ''}
          </div>
          ${problem ? `<p class="text-xs font-bold text-red-600 mt-1">${esc(problem)}</p>` : ''}
        </div>
        <div class="flex flex-wrap justify-end shrink-0 max-md:flex-col">
          ${button('q-preview', 'smartphone', 'Preview')}
          ${button('q-edit', 'pencil', 'Edit')}
          ${ED.hasAttempts ? button('q-void', q.voided ? 'rotate-ccw' : 'ban', q.voided ? 'Count this question again' : 'Void this question') : `
            ${button('q-up', 'chevron-up', 'Move up', i === 0)}
            ${button('q-down', 'chevron-down', 'Move down', i === Z.questions.length - 1)}
            ${button('q-remove', 'x', 'Remove from this quiz')}`}
        </div>
      </li>`;
  }

  function questionsHtml() {
    const marks = Math.round(live().reduce((s, q) => s + (Number(q.marks) || 0), 0) * 100) / 100;
    return `
      ${ED.hasAttempts ? '<p class="rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold p-3 mb-3">Students have started this quiz. You can fix wording, answers and marks, or void a question; scores are recalculated. Questions cannot be added or removed.</p>' : `
        <div class="flex flex-wrap gap-2 mb-3">
          <button type="button" data-act="from-bank" class="qz-btn qz-btn-primary">${QZ.icon('library', 'h-3.5 w-3.5')} Add from bank</button>
          <button type="button" data-act="from-set" class="qz-btn qz-btn-plain">${QZ.icon('bookmark', 'h-3.5 w-3.5')} Add from a set</button>
          <button type="button" data-act="write" class="qz-btn qz-btn-plain">${QZ.icon('plus', 'h-3.5 w-3.5')} Write new</button>
          <button type="button" data-act="from-excel" class="qz-btn qz-btn-plain">${QZ.icon('upload', 'h-3.5 w-3.5')} Import Excel</button>
          <button type="button" data-act="from-notebook" class="qz-btn qz-btn-plain">${QZ.icon('sparkles', 'h-3.5 w-3.5')} From NotebookLM</button>
        </div>`}
      ${Z.questions.length ? `
        <p class="text-xs font-black text-slate-500 mb-2 qz-num">${plural(live().length, 'question')} · ${marks} marks</p>
        <div class="flex flex-wrap gap-1 mb-3">${poolChips()}</div>
        ${languageNote()}
        <ul class="space-y-2">${Z.questions.map(questionRow).join('')}</ul>` : `
        <div class="text-center rounded-2xl border-2 border-dashed border-slate-200 py-8 px-4">
          <p class="qz-font font-extrabold text-slate-600">No questions yet</p>
          <p class="text-xs font-semibold text-slate-400 mt-1">Add more than each student will answer, and everyone gets a different mix.</p>
        </div>`}`;
  }

  function audienceHtml() {
    const a = Z.audience;
    if (!ED.options) return '<p class="text-indigo-500 py-3"><span class="qz-spin"></span></p>';
    const chosen = (cls, sec) => a.sections.some(s => s.class === cls && s.section === sec);
    const used = ED.options.filter(c => a.sections.some(s => s.class === c.name));
    const groups = [...new Set(used.flatMap(c => c.groups))].sort();
    return `
      <div class="space-y-2">
        ${ED.options.map(c => {
          const session = sessionOfClass(c.name);
          const shownSections = sectionsIn(c, session).filter(s => s.count || chosen(c.name, s.name));
          const all = shownSections.length > 0 && shownSections.every(s => chosen(c.name, s.name));
          // Each class has its own sessions ("2026" here, "2025-2026" there).
          const sessions = session && !c.sessions.includes(session) ? [...c.sessions, session] : c.sessions;
          const picker = sessions.length > 1 || session
            ? `<select class="qz-input !w-auto !py-1 text-xs" data-class-session="${esc(c.name)}" aria-label="Session of class ${esc(c.name)}">${[['', 'All sessions']].concat(sessions.map(s => [s, `${s} · ${c.session_counts[s] || 0}`])).map(([value, word]) => `<option value="${esc(value)}" ${value === session ? 'selected' : ''}>${esc(word)}</option>`).join('')}</select>`
            : '';
          return `
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" data-act="class-all" data-class="${esc(c.name)}" aria-pressed="${all}" class="qz-tab ${all ? 'on' : 'bg-slate-100'} !min-w-[88px] text-left">${esc(c.name)}</button>
              ${picker}
              ${shownSections.map(s => `<button type="button" data-act="section" data-class="${esc(c.name)}" data-section-name="${esc(s.name)}" aria-pressed="${chosen(c.name, s.name)}" class="qz-chip ${chosen(c.name, s.name) ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}" style="min-height:32px">${esc(s.name || 'No section')} <span class="opacity-70 qz-num">${s.count}</span></button>`).join('')}
            </div>`;
        }).join('')}
      </div>
      ${a.sections.length ? `
        <div class="grid md:grid-cols-2 gap-3 mt-3 pt-3 border-t border-slate-100">
          ${field('Group', `<select class="qz-input" data-aud="group">${options(groups, a.group, 'All groups')}</select>`)}
          <div><span class="qz-label">Who exactly</span>${`<div class="flex gap-1.5"><button type="button" data-act="aud-mode" data-v="sections" class="qz-tab ${a.mode === 'sections' ? 'on' : 'bg-slate-100'}">Everyone</button><button type="button" data-act="aud-mode" data-v="students" class="qz-tab ${a.mode === 'students' ? 'on' : 'bg-slate-100'}">Pick students</button></div>`}</div>
        </div>` : ''}
      <p class="qz-font font-extrabold text-indigo-700 mt-3" data-count></p>`;
  }

  // The session chosen for a class: what its picked sections carry, or the
  // choice made before any section was picked.
  const sessionOfClass = name => Z.audience.sections.find(s => s.class === name)?.session ?? (ED.sessionFor[name] || '');
  // A class's sections with the head count of one session, or of all of them.
  const sectionsIn = (c, session) => c.sections.map(s => ({ name: s.name, count: session ? (s.by_session[session] || 0) : s.count }));
  const sectionEntry = (name, section, session) => ({ class: name, section, ...(session ? { session } : {}) });

  async function setClassSession(name, session) {
    const a = Z.audience;
    const c = ED.options.find(x => x.name === name);
    if (!c) return;
    ED.sessionFor[name] = session;
    const there = new Set(sectionsIn(c, session).filter(s => s.count).map(s => s.name));
    a.sections = a.sections.flatMap(s => (s.class !== name ? [s] : there.has(s.section) ? [sectionEntry(name, s.section, session)] : []));
    renderSection('audience');
    changed();
    // Hand-picked students outside the new choice are dropped.
    if (a.mode !== 'students' || !a.student_ids.length) return;
    try {
      const res = await QZ.api('get_audience_students', { audience: { ...a, mode: 'sections' } });
      const valid = new Set(res.students.map(s => String(s.student_id)));
      a.student_ids = a.student_ids.filter(id => valid.has(String(id)));
      renderSection('audience');
      changed();
    } catch (err) {
      QZ.fail(err);
    }
  }

  function settingsHtml() {
    const locked = ED.hasAttempts;
    const perQ = Z.timer_mode === 'per_question';
    const timerBox = Z.timer_mode === 'quiz'
      ? field('Time limit (minutes)', `<input type="number" class="qz-input qz-num" data-set="time_limit_min" min="0.5" max="600" step="0.5" value="${esc(Z.time_limit_min ?? '')}">`)
      : perQ ? field('Seconds per question', `<input type="number" class="qz-input qz-num" data-set="question_time_sec" min="5" max="600" value="${esc(Z.question_time_sec)}">`, 'A question with its own seconds keeps them. Video time is added.')
        : '';
    return `
      <div class="grid md:grid-cols-2 gap-x-6 gap-y-4">
        <div class="md:col-span-2 rounded-2xl bg-indigo-50 p-3">
          <div class="flex flex-wrap items-center gap-3">
            ${QZ.switchHtml(`data-draw ${locked ? 'disabled' : ''}`, !!Z.draw_count, 'Give each student a random selection')}
            ${Z.draw_count ? `<span class="flex items-center gap-2 text-xs font-bold text-slate-600"><input type="number" class="qz-input qz-num !w-20" data-set="draw_count" min="1" value="${Z.draw_count}" ${locked ? 'disabled' : ''} aria-label="Questions per student"> of <b class="qz-num" data-pool>${live().length}</b> questions</span>
              ${QZ.switchHtml('data-flag="balance_topics"', Z.balance_topics, 'Balance across topics')}` : ''}
          </div>
        </div>
        <div><span class="qz-label">Timer</span>${choice('timer_mode', Z.timer_mode, [['quiz', 'Whole quiz'], ['per_question', 'Each question'], ['none', 'No timer']], locked)}</div>
        <div>${timerBox}</div>
        ${field('Attempts allowed', select('max_attempts', Z.max_attempts === null ? 'all' : Z.max_attempts, [[1, 'Once'], [2, 'Twice'], [3, '3 times'], [5, '5 times'], ['all', 'No limit']]))}
        ${Z.max_attempts === 1 ? '<div></div>' : field('Score that counts', select('score_policy', Z.score_policy, [['best', 'Best attempt'], ['latest', 'Latest attempt'], ['average', 'Average of attempts']]))}
        ${field('Marks lost for a wrong answer', `<input type="number" class="qz-input qz-num" data-set="negative_mark" min="0" max="100" step="0.25" value="${esc(Z.negative_mark)}">`)}
        ${field('Option letters', select('option_labels', Z.option_labels, [['ABCD', 'A B C D'], ['কখগঘ', 'ক খ গ ঘ']]))}
        <div class="flex flex-col gap-2">${QZ.switchHtml('data-flag="shuffle_questions"', Z.shuffle_questions, 'Shuffle questions')}${QZ.switchHtml('data-flag="shuffle_options"', Z.shuffle_options, 'Shuffle options')}</div>
        <div></div>
        ${field('Students see their score', select('result_visibility', Z.result_visibility, [['immediate', 'Right after submitting'], ['after_close', 'After the quiz closes'], ['manual', 'When I release it']]))}
        ${field('Students see the answers', select('show_answers', Z.show_answers, [['after_close', 'After the quiz closes'], ['after_submit', 'After their last try'], ['never', 'Never']]), 'Correct answers stay hidden while a student still has a try left.')}
        ${field('Leaderboard', select('leaderboard', Z.leaderboard, [['top10', 'Top 10'], ['full', 'Everyone'], ['off', 'Off']]))}
        ${Z.leaderboard === 'off' ? '<div></div>' : field('Ranked by', select('rank_by', Z.rank_by, [['points', 'Game points (rewards speed and streaks)'], ['marks', 'Marks only']]))}
      </div>`;
  }

  // Plain words for a stretch of time: "45 minutes", "3 hours", "2 days 4 hours".
  function span(ms) {
    const minutes = Math.max(1, Math.round(ms / 60000));
    const d = Math.floor(minutes / 1440), h = Math.floor((minutes % 1440) / 60), m = minutes % 60;
    return [d && plural(d, 'day'), h && plural(h, 'hour'), !d && m && plural(m, 'minute')].filter(Boolean).join(' ');
  }

  function scheduleText() {
    const now = Date.now();
    const start = Z.opens_at ? Date.parse(Z.opens_at) : null;
    const end = Z.closes_at ? Date.parse(Z.closes_at) : null;
    if (Z.status === 'closed') return 'Closed. Use Reopen to run it again.';
    if (Z.status === 'published' && end && end <= now) return `Closed by itself ${QZ.fmtDateTime(Z.closes_at)}.`;
    const first = start > now ? `Starts by itself ${QZ.fmtDateTime(Z.opens_at)} (in ${span(start - now)})`
      : Z.status === 'published' ? 'Open to students now' : 'Starts as soon as you publish';
    let last = 'stays open until you close it';
    if (end && end <= Math.max(now, start || 0)) last = 'the closing time is before it can start';
    else if (end) last = `closes by itself ${QZ.fmtDateTime(Z.closes_at)}, after ${span(end - Math.max(now, start || 0))}`;
    return `${first}; ${last}.`;
  }

  // A preset start time, rounded to five minutes.
  function startPreset(name) {
    const d = new Date();
    if (name === '1h') return new Date(Math.ceil((Date.now() + 3600000) / 300000) * 300000);
    if (name === 'tonight') d.setHours(20, 0, 0, 0);
    else { d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); }
    return d;
  }

  // Moving the start keeps the quiz open for as long as before.
  function setStart(date) {
    const before = Math.max(Date.now(), Z.opens_at ? Date.parse(Z.opens_at) : 0);
    const length = Z.closes_at ? Date.parse(Z.closes_at) - before : null;
    Z.opens_at = date ? date.toISOString() : null;
    if (length > 0) Z.closes_at = new Date(Math.max(Date.now(), date ? date.getTime() : 0) + length).toISOString();
  }

  function scheduleHtml() {
    const chip = (act, v, label) => `<button type="button" data-act="${act}" data-v="${v}" class="qz-chip bg-slate-100 text-slate-600" style="min-height:32px">${label}</button>`;
    const mode = (act, on, list) => `<div class="flex flex-wrap gap-1.5 mb-2" role="radiogroup">${list.map(([v, label]) => `<button type="button" role="radio" aria-checked="${on === v}" data-act="${act}" data-v="${v}" class="qz-tab ${on === v ? 'on' : 'bg-slate-100'}">${label}</button>`).join('')}</div>`;
    const starts = Z.opens_at ? 'at' : 'now';
    const ends = Z.closes_at ? 'at' : 'manual';
    return `
      <div class="grid md:grid-cols-2 gap-x-6 gap-y-4">
        <div>
          <span class="qz-label">Start</span>
          ${mode('start-mode', starts, [['now', 'When I publish'], ['at', 'At a set time']])}
          ${starts === 'at' ? `
            <input type="datetime-local" class="qz-input" data-when="opens_at" value="${toLocal(Z.opens_at)}" aria-label="Start date and time">
            <div class="flex flex-wrap gap-1 mt-1.5">${chip('starts-at', '1h', 'In 1 hour')}${startPreset('tonight') > new Date() ? chip('starts-at', 'tonight', 'Today 8 PM') : ''}${chip('starts-at', 'tomorrow', 'Tomorrow 8 AM')}</div>` : ''}
        </div>
        <div>
          <span class="qz-label">Close</span>
          ${mode('end-mode', ends, [['manual', 'When I close it'], ['at', 'At a set time']])}
          ${ends === 'at' ? `
            <input type="datetime-local" class="qz-input" data-when="closes_at" value="${toLocal(Z.closes_at)}" aria-label="Closing date and time">
            <div class="flex flex-wrap items-center gap-1 mt-1.5"><span class="text-[11px] font-bold text-slate-400">After start:</span>${[[30, '30 min'], [60, '1 hour'], [180, '3 hours'], [1440, '1 day'], [10080, '1 week']].map(([m, label]) => chip('closes-in', m, label)).join('')}</div>` : ''}
        </div>
      </div>
      <p class="rounded-2xl bg-indigo-50 text-indigo-900 text-xs font-bold p-3 mt-3" data-schedule-text aria-live="polite">${esc(scheduleText())}</p>`;
  }

  function gameHtml() {
    return `
      <div class="grid md:grid-cols-2 gap-x-6 gap-y-4">
        <div><span class="qz-label">Theme</span><div class="flex flex-wrap gap-2">${Object.entries(QZ.THEMES).map(([key, t]) => `<button type="button" data-act="choose" data-key="theme" data-v="${key}" aria-label="${t[2]} theme" aria-pressed="${Z.theme === key}" title="${t[2]}" class="w-11 h-11 rounded-2xl border-4 ${Z.theme === key ? 'border-slate-900' : 'border-white'}" style="background:linear-gradient(135deg,${t[0]},${t[1]})"></button>`).join('')}</div></div>
        <div><span class="qz-label">Feedback</span>${choice('feedback_mode', Z.feedback_mode, [['end', 'At the end (exam)'], ['instant', 'After each question (practice)']], ED.hasAttempts)}</div>
        ${field('50:50 lifelines per attempt', select('lifelines', Z.lifelines, [[0, 'None'], [1, '1'], [2, '2'], [3, '3']]), 'Removes half the wrong options; that question then earns half.')}
      </div>`;
  }

  function renderSection(key) {
    const box = ED.root.querySelector(`[data-body="${key}"]`);
    if (!box) return;
    const html = { basics: basicsHtml, questions: questionsHtml, audience: audienceHtml, schedule: scheduleHtml, settings: settingsHtml, game: gameHtml }[key]();
    box.innerHTML = html;
    QZ.icons();
    if (key === 'audience') updateCount();
    renderFooter();
  }

  function renderFooter() {
    const left = blockers();
    const foot = ED.root.querySelector('[data-foot-text]');
    if (!foot) return;
    foot.innerHTML = !ED.canEdit ? '<span class="text-slate-500">You can view this quiz; only its author, an admin or its class reviewer can change it.</span>'
      : left.length ? `<span class="text-slate-700">${esc(left[0])}${left.length > 1 ? ` <span class="text-slate-400">+ ${left.length - 1} more</span>` : ''}</span>`
        : `<span class="text-emerald-700">${Z.status !== 'draft' ? 'All set' : Z.opens_at && Date.parse(Z.opens_at) > Date.now() ? 'Ready to schedule 🎉' : 'Ready to publish 🎉'}</span> <span class="text-slate-400 qz-num">${plural(drawn(), 'question')}${Z.timer_mode === 'quiz' ? ` · ${Z.time_limit_min} min` : ''}</span>`;
    const steps = [!!Z.title.trim(), live().length > 0, Z.audience.mode === 'students' ? Z.audience.student_ids.length > 0 : Z.audience.sections.length > 0, left.length === 0];
    ED.root.querySelector('[data-foot-bar]').style.width = `${(steps.filter(Boolean).length / steps.length) * 100}%`;
    const sentence = ED.root.querySelector('[data-schedule-text]');
    if (sentence) sentence.textContent = scheduleText();
    const publish = ED.root.querySelector('[data-act="publish"] [data-label]');
    if (publish) publish.textContent = Z.opens_at && Date.parse(Z.opens_at) > Date.now() ? 'Schedule' : 'Publish';
    const warn = warnings();
    ED.root.querySelector('[data-warnings]').innerHTML = warn.length ? `<ul class="rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold p-3 mb-3 space-y-1">${warn.map(w => `<li>⚠️ ${esc(w)}</li>`).join('')}</ul>` : '';
  }

  function changed() {
    ED.dirty = true;
    renderFooter();
    keepDraft();
  }

  function render() {
    const root = document.createElement('div');
    root.className = 'max-w-4xl mx-auto pt-3 pb-6 qz-page';
    S.host.innerHTML = '';
    S.host.appendChild(root);
    S.root = null;
    ED.root = root;
    const published = Z.status === 'published' && !(Z.closes_at && Date.parse(Z.closes_at) <= Date.now());
    const button = (act, cls, icon, label) => `<button type="button" data-act="${act}" class="qz-btn ${cls} max-md:flex-1 max-md:!px-2"><span class="max-md:hidden">${QZ.icon(icon, 'h-3.5 w-3.5')}</span> <span data-label>${label}</span></button>`;
    const actions = [button('preview', 'qz-btn-plain', 'smartphone', 'Preview'), button('word', 'qz-btn-plain', 'file-text', 'Word')];
    if (ED.canEdit) {
      if (Z.status === 'draft') actions.push(button('save', 'qz-btn-plain', 'save', 'Save draft'), button('publish', 'qz-btn-go', 'rocket', 'Publish'));
      else {
        if (published && Z.opens_at && Date.parse(Z.opens_at) > Date.now()) {
          actions.push(button('unschedule', 'qz-btn-plain', 'calendar-x', 'Unschedule'));
          if (!ED.reviewing) actions.push(button('start-now', 'qz-btn-primary', 'play', 'Start now'));
        } else if (published) actions.push(button('close-now', 'qz-btn-danger', 'square', 'Close now'));
        else if (!ED.reviewing) actions.push(button('reopen', 'qz-btn-plain', 'rotate-ccw', 'Reopen'));
        actions.push(button('save', 'qz-btn-go', 'check', 'Save changes'));
      }
    }
    const lock = ED.canEdit ? '' : 'disabled';
    root.innerHTML = `
      <div class="flex flex-wrap items-center gap-2 mb-3">
        <button type="button" data-act="back" class="qz-btn qz-btn-plain">${QZ.icon('arrow-left')} Back</button>
        <h2 class="qz-font text-xl md:text-2xl font-extrabold text-slate-800">${Z.id ? 'Edit quiz' : 'New quiz'}</h2>
        ${Z.id ? statePill(Z.status === 'published' ? (Z.closes_at && Date.parse(Z.closes_at) <= Date.now() ? 'closed' : Z.opens_at && Date.parse(Z.opens_at) > Date.now() ? 'scheduled' : 'open') : Z.status) : ''}
      </div>
      <div data-draft></div>
      <fieldset ${lock} class="contents">
        ${section('flag', 'The quiz', '<div data-body="basics"></div>', 'basics')}
        ${section('list-checks', 'Questions', '<div data-body="questions"></div>', 'questions')}
        ${section('users', 'Who takes it', '<div data-body="audience"></div>', 'audience')}
        ${section('calendar-clock', 'Schedule', '<div data-body="schedule"></div>', 'schedule')}
        ${section('timer', 'Time, attempts and results', '<div data-body="settings"></div>', 'settings')}
        ${section('gamepad-2', 'Game feel', '<div data-body="game"></div>', 'game')}
      </fieldset>
      <div data-warnings></div>
      <div class="sticky bottom-0 z-30 pt-3">
        <div class="qz-foot qz-solid border border-slate-200 rounded-3xl shadow-lg p-3 flex flex-wrap items-center justify-end gap-2">
          <div class="grow min-w-0 max-md:basis-full">
            <div class="qz-font text-sm font-extrabold" data-foot-text></div>
            <div class="qz-foot-track h-2.5 rounded-full bg-slate-100 overflow-hidden mt-1"><div class="h-full rounded-full transition-all" style="width:0;background:linear-gradient(90deg,#FACC15,#16A34A)" data-foot-bar></div></div>
          </div>
          ${actions.join('')}
        </div>
      </div>`;
    bindEditor(root);
    ['basics', 'questions', 'audience', 'schedule', 'settings', 'game'].forEach(renderSection);
    QZ.icons();
    S.host.closest('.overflow-y-auto')?.scrollTo(0, 0);
    QZ.dropBack(goBack);
    QZ.pushBack(goBack);
    if (!ED.options) loadAudienceOptions();
  }

  // ── Editor: audience ──────────────────────────────────────────────────────

  async function loadAudienceOptions() {
    const owner = ED;
    try {
      const res = await QZ.api('get_audience_options');
      owner.options = res.classes;
      if (ED === owner && owner.root.isConnected) renderSection('audience');
    } catch (err) {
      QZ.fail(err);
    }
  }

  let countToken = 0;
  async function updateCount() {
    const line = ED.root.querySelector('[data-count]');
    if (!line) return;
    const a = Z.audience;
    const token = ++countToken;
    if (!a.sections.length) { line.textContent = 'Tap a class or section to choose students.'; return; }
    if (a.mode === 'students') {
      line.innerHTML = `${plural(a.student_ids.length, 'student')} picked <button type="button" data-act="pick-students" class="qz-btn qz-btn-primary ml-2">Choose students</button>`;
      return;
    }
    line.textContent = 'Counting…';
    try {
      const res = await QZ.api('get_audience_students', { audience: a });
      if (token === countToken && line.isConnected) line.textContent = `${plural(res.students.length, 'student')} will get this quiz`;
    } catch (err) {
      if (token === countToken) line.textContent = err.message;
    }
  }

  async function pickStudents() {
    const res = await QZ.api('get_audience_students', { audience: { ...Z.audience, mode: 'sections' } });
    const picked = new Set(Z.audience.student_ids.map(String));
    let term = '';
    const modal = QZ.modal({
      id: 'qzStudentsModal', title: 'Choose students', size: 'md',
      html: `<div class="flex gap-2 mb-2"><input type="search" class="qz-input" data-find placeholder="Name or roll" aria-label="Find a student"><button type="button" class="qz-btn qz-btn-plain" data-all>Select shown</button></div><ul class="divide-y divide-slate-100" data-people></ul>`,
      footer: '<span class="mr-auto text-xs font-black text-slate-500 qz-num" data-n></span><button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" data-go>Use these students</button>',
    });
    const shown = () => res.students.filter(s => !term || QZ.norm(`${s.student_name} ${s.roll} ${s.student_id}`).includes(term));
    const draw = () => {
      modal.body.querySelector('[data-people]').innerHTML = shown().map(s => `
        <li><label class="flex items-center gap-3 py-2 cursor-pointer">
          <input type="checkbox" class="qz-check w-5 h-5 accent-indigo-600" value="${esc(s.student_id)}" ${picked.has(String(s.student_id)) ? 'checked' : ''}>
          <span class="min-w-0"><span class="block text-sm font-bold text-slate-800">${esc(s.student_name)}</span><span class="block text-[11px] font-semibold text-slate-400">${esc(s.class)} ${esc(s.section)} · Roll ${esc(s.roll)}</span></span>
        </label></li>`).join('') || '<li class="py-4 text-xs font-bold text-slate-400">No student matches.</li>';
      modal.foot.querySelector('[data-n]').textContent = `${picked.size} picked`;
    };
    modal.body.querySelector('[data-find]').addEventListener('input', e => { term = QZ.norm(e.target.value); draw(); });
    modal.body.querySelector('[data-all]').addEventListener('click', () => { shown().forEach(s => picked.add(String(s.student_id))); draw(); });
    modal.body.addEventListener('change', e => {
      if (e.target.type !== 'checkbox') return;
      if (e.target.checked) picked.add(e.target.value); else picked.delete(e.target.value);
      modal.foot.querySelector('[data-n]').textContent = `${picked.size} picked`;
    });
    modal.foot.querySelector('[data-go]').addEventListener('click', () => {
      // Only students of the sections now chosen.
      const valid = new Set(res.students.map(s => String(s.student_id)));
      Z.audience.student_ids = [...picked].filter(id => valid.has(id));
      modal.close();
      renderSection('audience');
      changed();
    });
    draw();
  }

  // ── Editor: adding questions ──────────────────────────────────────────────

  async function pickFromBank() {
    const P = { scope: 'mine', filters: { class_name: '', subject: '', chapter: '', topic: '' }, version: '', showTwins: false, search: '', tags: [], rows: [], allIds: [], total: 0, page: 0, picked: new Set(), canSeeAll: false, token: 0 };
    const modal = QZ.modal({
      id: 'qzPickerModal', title: 'Add questions from the bank', size: 'xl',
      html: `<div class="flex gap-1 overflow-x-auto mb-2" data-tabs></div><div class="flex flex-wrap gap-2 mb-2 [&>*]:flex-1 [&>*]:min-w-0 [&>*]:basis-[45%] md:[&>*]:basis-[22%]" data-filters></div><input type="search" class="qz-input mb-2" data-find placeholder="Search…" aria-label="Search the bank"><div class="flex flex-wrap items-center gap-3 mb-2"><label class="flex items-center gap-1.5 text-xs font-bold text-slate-600">Language ${QZ.versionSelect('data-pick-version', '', 'Both', 'qz-input !w-auto !py-1 text-xs')}</label><label class="flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer"><input type="checkbox" class="w-4 h-4 accent-indigo-600" data-show-twins> List a question and its translation separately</label></div><p class="text-[11px] font-semibold text-slate-400 -mt-1 mb-2">A question that has a Bangla / English twin is shown once. Adding it adds both wordings, and each student reads their own.</p><div class="flex flex-wrap items-center justify-between gap-2 mb-2" data-head></div><ul class="space-y-2" data-rows style="min-height:220px"></ul><div class="text-center mt-2" data-more></div>`,
      footer: '<span class="mr-auto text-xs font-black text-slate-500 qz-num" data-n></span><button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" data-go>Add to quiz</button>',
    });
    const $ = sel => modal.el.querySelector(sel);
    const inQuiz = new Set(Z.questions.flatMap(q => [q.bank_id, q.alt && q.alt.bank_id]).filter(Boolean));
    const count = () => { $('[data-n]').textContent = `${P.picked.size} selected`; };
    const tabs = () => {
      const list = [['mine', 'My questions'], ['shared', 'Shared by others']];
      if (P.canSeeAll) list.push(['all', 'All teachers']);
      $('[data-tabs]').innerHTML = list.map(([v, label]) => `<button type="button" data-scope="${v}" class="qz-tab ${P.scope === v ? 'on' : 'bg-slate-100'}">${label}</button>`).join('');
    };
    const rows = () => {
      $('[data-rows]').innerHTML = P.rows.map(q => {
        const used = inQuiz.has(q.id);
        return `
          <li class="rounded-2xl border ${P.picked.has(q.id) ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'} p-3">
            <label class="flex gap-3 cursor-pointer">
              <input type="checkbox" class="qz-check w-5 h-5 accent-indigo-600" value="${q.id}" ${used ? 'disabled checked' : P.picked.has(q.id) ? 'checked' : ''} aria-label="Select this question">
              <div class="min-w-0 grow"><div class="flex flex-wrap gap-1 mb-1">${QZ.tagChips(q)}${used ? '<span class="qz-chip bg-slate-200 text-slate-600">Already in quiz</span>' : ''}${q.mine ? '' : `<span class="qz-chip bg-violet-50 text-violet-700">by ${esc(q.created_by_name)}</span>`}</div>
                <p class="qz-font text-sm font-bold text-slate-800 break-words">${esc(q.text) || (q.media ? '▶ Video question' : '🖼 Picture question')}</p>
                <details class="mt-1"><summary class="text-[11px] font-black text-indigo-600 cursor-pointer">Show options</summary>${QZ.questionBody({ ...q, text: '' })}</details></div>
            </label>
          </li>`;
      }).join('') || '<li class="text-center text-xs font-bold text-slate-400 py-8">No questions here.</li>';
      const free = P.allIds.filter(id => !inQuiz.has(id));
      $('[data-head]').innerHTML = P.total ? `<span class="text-xs font-bold text-slate-500 qz-num">${plural(P.total, 'question')}</span>${free.length ? `<button type="button" data-all class="text-xs font-black text-indigo-600">Select all ${Math.min(free.length, 500)} matching</button>` : ''}` : '';
      $('[data-more]').innerHTML = P.rows.length < P.total ? '<button type="button" data-load class="qz-btn qz-btn-plain">Show more</button>' : '';
      QZ.icons();
      count();
    };
    const load = async more => {
      const token = ++P.token;
      if (!more) { P.page = 0; $('[data-rows]').innerHTML = '<li class="text-center py-8 text-indigo-500"><span class="qz-spin"></span></li>'; }
      try {
        const res = await QZ.api('list_bank_questions', { scope: P.scope, filters: P.filters, search: P.search, version: P.version, one_per_pair: !P.showTwins, page: P.page, page_size: 30 });
        if (token !== P.token) return;
        P.rows = more ? P.rows.concat(res.questions) : res.questions;
        P.allIds = res.all_ids;
        P.total = res.total;
        rows();
      } catch (err) { QZ.fail(err); }
    };
    const filters = () => { $('[data-filters]').innerHTML = QZ.filterSelects(P.tags, P.filters); };
    const loadTags = async () => {
      try {
        const res = await QZ.api('get_bank_options', { scope: P.scope });
        P.tags = res.tags;
        P.canSeeAll = res.can_see_all;
        // Linked lesson plans pre-select their chapter, where the bank has it.
        if (ED.preset) {
          QZ.TAG_LEVELS.some(level => {
            const want = QZ.norm(ED.preset[level]).replace(/^class\s+/, '');
            const hit = want && QZ.tagValues(P.tags, level, P.filters).find(v => QZ.norm(v).replace(/^class\s+/, '') === want);
            if (hit) P.filters[level] = hit;
            return !hit;
          });
        }
        tabs();
        filters();
      } catch (err) { QZ.fail(err); }
    };

    const find = QZ.debounce(value => { P.search = value; load(); }, 300);
    modal.body.addEventListener('input', e => { if (e.target.hasAttribute('data-find')) find(e.target.value.trim()); });
    modal.body.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.filter) { QZ.applyFilter(P.filters, t.dataset.filter, t.value, P.tags); filters(); load(); }
      else if (t.hasAttribute('data-pick-version')) { P.version = t.value; load(); }
      else if (t.hasAttribute('data-show-twins')) { P.showTwins = t.checked; load(); }
      else if (t.type === 'checkbox') { const id = Number(t.value); if (t.checked) P.picked.add(id); else P.picked.delete(id); t.closest('li').classList.toggle('border-indigo-500', t.checked); t.closest('li').classList.toggle('bg-indigo-50', t.checked); count(); }
    });
    modal.body.addEventListener('click', e => {
      const scope = e.target.closest('[data-scope]');
      if (scope) { P.scope = scope.dataset.scope; P.filters = { class_name: '', subject: '', chapter: '', topic: '' }; tabs(); loadTags().then(() => load()); }
      else if (e.target.closest('[data-all]')) { P.allIds.filter(id => !inQuiz.has(id)).slice(0, 500).forEach(id => P.picked.add(id)); rows(); }
      else if (e.target.closest('[data-load]')) { P.page++; load(true); }
    });
    modal.foot.querySelector('[data-go]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      if (!P.picked.size) { QZ.toast('Tick the questions to add.', 'info'); return; }
      try {
        const full = await QZ.fetchBankQuestions([...P.picked], { withTwins: !P.showTwins });
        const n = addQuestions(full);
        modal.close();
        renderSection('questions');
        renderSection('settings');
        changed();
        QZ.toast(`${plural(n, 'question')} added.`);
      } catch (err) { QZ.fail(err); }
    }));
    tabs();
    count();
    await loadTags();
    load();
  }

  // Rows of an Excel file straight into this quiz. Saving the quiz also files
  // them in the question bank, like any question written here.
  function importFromExcel(source) {
    const first = Z.questions[0] || {};
    return QZ.bank.openImport({
      defaults: { class_name: first.class_name || '', subject: first.subject || '', version: first.version || '', chapter: first.chapter || '', topic: first.topic || '' },
      add(list) {
        const n = addQuestions(list);
        renderSection('questions');
        renderSection('settings');
        changed();
        QZ.toast(n ? `${plural(n, 'question')} added.` : 'Those questions are already in this quiz.', n ? 'success' : 'info');
      },
    }, source);
  }

  async function pickFromSet() {
    const res = await QZ.api('list_sets');
    const modal = QZ.modal({
      id: 'qzSetPickModal', title: 'Add a saved set', size: 'sm',
      html: res.sets.length ? `<ul class="space-y-2">${res.sets.map(s => `<li><button type="button" data-set-id="${s.id}" ${s.ready_count ? '' : 'disabled'} class="w-full text-left rounded-2xl border border-slate-200 p-3 hover:border-indigo-400 disabled:opacity-50"><span class="qz-font block font-extrabold text-slate-800">${esc(s.name)}</span><span class="block text-xs font-bold text-slate-400">${s.ready_count} of ${s.question_count} ready</span></button></li>`).join('')}</ul>`
        : '<p class="text-xs font-bold text-slate-500">You have no saved sets yet. Make one on the Question Bank page.</p>',
    });
    modal.body.addEventListener('click', async e => {
      const button = e.target.closest('[data-set-id]');
      if (!button) return;
      try {
        const set = await QZ.api('get_set', { id: Number(button.dataset.setId) });
        const ready = set.questions.filter(q => !questionProblem(q));
        const n = addQuestions(ready);
        const left = set.questions.length - ready.length;
        modal.close();
        renderSection('questions');
        renderSection('settings');
        changed();
        QZ.toast(`${plural(n, 'question')} added from “${set.set.name}”.${left ? ` ${left} unfinished left out.` : ''}`);
      } catch (err) { QZ.fail(err); }
    });
  }

  async function openQuestionEditor(question) {
    let suggest;
    try { suggest = await QZ.loadSuggest(); } catch (_) { suggest = { tags: [], classes: [] }; }
    const owner = ED;
    const scroll = S.host.closest('.overflow-y-auto');
    const at = scroll ? scroll.scrollTop : 0;
    const base = Z.questions[0];
    QZ.dropBack(goBack);
    QZ.openGroupEditor({
      host: S.host,
      suggest,
      preview: () => ({ theme: Z.theme, labels: Z.option_labels, timerMode: Z.timer_mode, seconds: Z.question_time_sec, minutes: Z.time_limit_min }),
      ...(question ? {
        title: `Question ${Z.questions.indexOf(question) + 1}`,
        questions: [question],
        single: true,
        lockStructure: owner.hasAttempts,
        saveLabel: 'Update in quiz',
        onSave: async ([next]) => {
          const i = Z.questions.indexOf(question);
          const { key, mine, ...clean } = next;
          Z.questions[i] = { ...question, ...clean, id: question.id, bank_id: question.bank_id };
          owner.dirty = true;
        },
      } : {
        title: 'New questions for this quiz',
        header: base ? { class_name: base.class_name, subject: base.subject, chapter: base.chapter, topic: base.topic } : (owner.preset || {}),
        saveLabel: 'Add to quiz',
        onSave: async list => {
          list.forEach(q => { const { key, ...clean } = q; Z.questions.push({ ...clean, id: QZ.qid(), bank_id: null, voided: false, edited: false }); });
          owner.dirty = true;
        },
      }),
      onClose: () => {
        render();
        keepDraft();
        const box = S.host.closest('.overflow-y-auto');
        if (box) box.scrollTop = at;
      },
    });
  }

  function linkPlans() {
    const picked = new Set(Z.lesson_plan_ids.map(String));
    let plans = [];
    const modal = QZ.modal({
      id: 'qzPlansModal', title: 'Link lesson plans', size: 'md',
      html: '<input type="search" class="qz-input mb-2" data-find placeholder="Search topic or chapter" aria-label="Search lesson plans"><ul class="space-y-2" data-plans style="min-height:200px"></ul>',
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" data-go>Use these</button>',
    });
    const list = modal.body.querySelector('[data-plans]');
    const draw = () => {
      list.innerHTML = plans.map(p => `
        <li><label class="flex gap-3 rounded-2xl border border-slate-200 p-3 cursor-pointer">
          <input type="checkbox" class="qz-check w-5 h-5 accent-indigo-600" value="${esc(p.id)}" ${picked.has(String(p.id)) ? 'checked' : ''}>
          <span class="min-w-0"><span class="block text-sm font-bold text-slate-800">${esc(p.topic || p.chapter || 'Lesson')}</span>
          <span class="block text-[11px] font-semibold text-slate-400">${esc([p.class_name, p.subject, p.chapter, p.class_date ? QZ.fmtDate(`${String(p.class_date).slice(0, 10)}T00:00`) : ''].filter(Boolean).join(' · '))}</span></span>
        </label></li>`).join('') || '<li class="text-xs font-bold text-slate-400 py-6 text-center">No lesson plans of yours found.</li>';
    };
    const load = search => {
      list.innerHTML = '<li class="text-center py-8 text-indigo-500"><span class="qz-spin"></span></li>';
      google.script.run
        .withSuccessHandler(res => { plans = (res && res.plans) || []; if (modal.el.isConnected) draw(); })
        .withFailureHandler(() => { if (modal.el.isConnected) list.innerHTML = '<li class="text-xs font-bold text-red-600">Could not load lesson plans.</li>'; })
        .getLessonPlans(QZ.userId(), 'mine', search ? { search } : {});
    };
    const find = QZ.debounce(load, 350);
    modal.body.querySelector('[data-find]').addEventListener('input', e => find(e.target.value.trim()));
    modal.body.addEventListener('change', e => { if (e.target.type === 'checkbox') { if (e.target.checked) picked.add(e.target.value); else picked.delete(e.target.value); } });
    modal.foot.querySelector('[data-go]').addEventListener('click', () => {
      Z.lesson_plan_ids = [...picked];
      const chosen = plans.filter(p => picked.has(String(p.id)));
      const days = chosen.map(p => String(p.class_date || '').slice(0, 10)).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d));
      Z.class_dates = [...new Set([...Z.class_dates, ...days])].sort();
      if (chosen[0]) ED.preset = { class_name: chosen[0].class_name, subject: chosen[0].subject, chapter: chosen[0].chapter, topic: chosen.length === 1 ? chosen[0].topic : '' };
      modal.close();
      renderSection('basics');
      changed();
    });
    load();
  }

  // ── Editor: preview, export, save ─────────────────────────────────────────

  function preview() {
    const list = live();
    if (!list.length) { QZ.toast('Add a question first.', 'info'); return; }
    let at = 0;
    const modal = QZ.modal({
      id: 'qzQuizPreviewModal', title: 'Student view', size: 'sm',
      html: '<div class="qz-phone" data-phone></div>',
      footer: '<button type="button" class="qz-btn qz-btn-plain mr-auto" data-step="-1">‹ Previous</button><button type="button" class="qz-btn qz-btn-primary" data-step="1">Next ›</button>',
    });
    const draw = () => {
      modal.body.querySelector('[data-phone]').innerHTML = QZ.phoneHtml(list[at], { theme: Z.theme, labels: Z.option_labels, index: at, total: list.length, timerMode: Z.timer_mode, seconds: Z.question_time_sec, minutes: Z.time_limit_min });
    };
    modal.foot.addEventListener('click', e => {
      const b = e.target.closest('[data-step]');
      if (b) { at = (at + Number(b.dataset.step) + list.length) % list.length; draw(); }
    });
    draw();
  }

  function exportPaper() {
    const list = live();
    if (!list.length) { QZ.toast('Add a question first.', 'info'); return; }
    QZ.openWordExport(list, { title: Z.title.trim() || undefined, labels: Z.option_labels, time: Z.timer_mode === 'quiz' && Z.time_limit_min ? `${Z.time_limit_min} minutes` : '' });
  }

  async function save(publish, button) {
    if (!Z.title.trim()) {
      QZ.toast('Give the quiz a title first.', 'info');
      ED.root.querySelector('[data-set="title"]').focus();
      return false;
    }
    if (publish) {
      const left = blockers();
      if (left.length) { QZ.toast(left[0], 'error'); return false; }
      const later = Z.opens_at && Date.parse(Z.opens_at) > Date.now();
      if (!(await QZ.confirm(`${later ? 'Schedule' : 'Publish'} “${Z.title.trim()}” for ${audienceText(Z.audience)}? ${scheduleText()}`))) return false;
    }
    let done = false;
    await QZ.busy(button, async () => {
      try {
        const res = await QZ.api('save_quiz', { quiz: Z, publish });
        clearDraft();
        const wasNew = !Z.id;
        adopt(res.quiz);
        ED.dirty = false;
        if (res.rescored) QZ.toast(`${plural(res.rescored, 'attempt')} rescored.`, 'info');
        if (publish) { QZ.confetti(160); QZ.toast(Z.opens_at && Date.parse(Z.opens_at) > Date.now() ? `Scheduled! It starts ${QZ.fmtDateTime(Z.opens_at)}.` : 'Published! Students can see it in their portal.'); }
        else QZ.toast(wasNew || Z.status === 'draft' ? 'Draft saved. Nothing is visible to students yet.' : 'Changes saved.');
        QZ.forgetSuggest();
        done = true;
      } catch (err) {
        QZ.fail(err);
      }
    });
    return done;
  }

  function leaveToList() {
    QZ.dropBack(goBack);
    keepDraft.cancel();
    Z = null;
    S.quizzes = null;
    showList();
  }

  async function back() {
    if (ED.dirty && ED.canEdit) {
      const answer = await new Promise(resolve => {
        let value = 'stay';
        const label = Z.status === 'draft' ? 'Save draft' : 'Save changes';
        const modal = QZ.modal({
          id: 'qzLeaveModal', title: 'Leave this quiz?', size: 'sm',
          html: '<p class="text-sm font-semibold text-slate-600">You have changes that are not saved.</p>',
          footer: `<button type="button" class="qz-btn qz-btn-plain" data-v="stay">Keep editing</button><button type="button" class="qz-btn qz-btn-danger" data-v="discard">Discard changes</button><button type="button" class="qz-btn qz-btn-primary" data-v="save">${label}</button>`,
          onClose: () => resolve(value),
        });
        modal.foot.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { value = b.dataset.v; modal.close(); } });
      });
      if (answer === 'stay') return;
      if (answer === 'save' && !(await save(false, null))) return;
      if (answer === 'discard') clearDraft();
    }
    leaveToList();
  }
  function goBack() {
    if (!ED || !ED.root || !ED.root.isConnected) return;
    back().then(() => { if (ED.root.isConnected) QZ.pushBack(goBack); });
  }

  function bindEditor(root) {
    root.addEventListener('input', e => {
      const t = e.target;
      const key = t.dataset.set;
      if (!key || t.tagName === 'SELECT') return;
      if (['time_limit_min', 'question_time_sec', 'negative_mark', 'draw_count'].includes(key)) Z[key] = t.value === '' ? null : Number(t.value);
      else Z[key] = t.value;
      changed();
    });
    root.addEventListener('change', e => {
      const t = e.target;
      if (t.tagName === 'SELECT' && t.dataset.set) {
        const key = t.dataset.set;
        if (key === 'max_attempts') Z.max_attempts = t.value === 'all' ? null : Number(t.value);
        else if (key === 'lifelines') Z.lifelines = Number(t.value);
        else Z[key] = t.value;
        if (key === 'max_attempts' || key === 'leaderboard') renderSection('settings');
        changed();
      } else if (t.dataset.flag) {
        Z[t.dataset.flag] = t.checked;
        changed();
      } else if (t.hasAttribute('data-draw')) {
        Z.draw_count = t.checked ? Math.max(1, Math.min(10, live().length || 10)) : null;
        renderSection('settings');
        changed();
      } else if (t.dataset.when) {
        Z[t.dataset.when] = fromLocal(t.value);
        changed();
      } else if (t.hasAttribute('data-add-date')) {
        if (t.value && !Z.class_dates.includes(t.value)) { Z.class_dates = [...Z.class_dates, t.value].sort(); renderSection('basics'); changed(); }
      } else if (t.dataset.classSession !== undefined) {
        setClassSession(t.dataset.classSession, t.value);
      } else if (t.dataset.aud) {
        Z.audience[t.dataset.aud] = t.value;
        updateCount();
        changed();
      }
    });
    root.addEventListener('click', e => {
      const button = e.target.closest('[data-act]');
      if (!button || !root.contains(button)) return;
      e.preventDefault();
      act(button);
    });
  }

  async function act(button) {
    const name = button.dataset.act;
    const id = button.dataset.id;
    const question = id ? Z.questions.find(q => q.id === id) : null;
    const index = question ? Z.questions.indexOf(question) : -1;
    const a = Z.audience;
    const redraw = (...keys) => { keys.forEach(renderSection); changed(); };
    try {
      switch (name) {
        case 'back': return back();
        case 'restore': {
          const draft = JSON.parse(localStorage.getItem(draftKey()) || 'null');
          if (draft) { adopt(draft.quiz); ED.dirty = true; render(); }
          return undefined;
        }
        case 'drop-draft': clearDraft(); ED.root.querySelector('[data-draft]').innerHTML = ''; return undefined;
        case 'choose': {
          Z[button.dataset.key] = button.dataset.v;
          return redraw(button.dataset.key === 'quiz_type' ? 'basics' : ['theme', 'feedback_mode'].includes(button.dataset.key) ? 'game' : 'settings');
        }
        case 'date-remove': Z.class_dates = Z.class_dates.filter(d => d !== button.dataset.v); return redraw('basics');
        case 'plans': return linkPlans();
        case 'from-bank': return pickFromBank();
        case 'from-set': return pickFromSet();
        case 'write': return openQuestionEditor(null);
        case 'from-excel': return importFromExcel();
        case 'from-notebook': return importFromExcel('notebook');
        case 'q-edit': return openQuestionEditor(question);
        case 'q-preview': return QZ.showPhone(question, { theme: Z.theme, labels: Z.option_labels, index, total: Z.questions.length, timerMode: Z.timer_mode, seconds: Z.question_time_sec, minutes: Z.time_limit_min, showKey: true });
        case 'q-void': question.voided = !question.voided; return redraw('questions');
        case 'q-remove': Z.questions.splice(index, 1); return redraw('questions', 'settings');
        case 'q-up':
        case 'q-down': {
          const to = index + (name === 'q-up' ? -1 : 1);
          if (to < 0 || to >= Z.questions.length) return undefined;
          Z.questions.splice(index, 1);
          Z.questions.splice(to, 0, question);
          return redraw('questions');
        }
        case 'class-all': {
          const cls = ED.options.find(c => c.name === button.dataset.class);
          const session = sessionOfClass(cls.name);
          const there = sectionsIn(cls, session).filter(s => s.count);
          const all = there.every(s => a.sections.some(x => x.class === cls.name && x.section === s.name));
          ED.sessionFor[cls.name] = session;
          a.sections = a.sections.filter(x => x.class !== cls.name);
          if (!all) a.sections.push(...there.map(s => sectionEntry(cls.name, s.name, session)));
          return redraw('audience');
        }
        case 'section': {
          const { class: name, sectionName: section } = button.dataset;
          const session = sessionOfClass(name);
          const had = a.sections.some(x => x.class === name && x.section === section);
          ED.sessionFor[name] = session;
          a.sections = had ? a.sections.filter(x => !(x.class === name && x.section === section)) : [...a.sections, sectionEntry(name, section, session)];
          return redraw('audience');
        }
        case 'aud-mode':
          a.mode = button.dataset.v;
          redraw('audience');
          return a.mode === 'students' && !a.student_ids.length ? pickStudents() : undefined;
        case 'pick-students': return pickStudents();
        case 'start-mode':
          if (button.dataset.v === 'now') setStart(null);
          else if (!Z.opens_at) setStart(startPreset('tomorrow'));
          return redraw('schedule');
        case 'starts-at': setStart(startPreset(button.dataset.v)); return redraw('schedule');
        case 'end-mode': {
          if (button.dataset.v === 'manual') Z.closes_at = null;
          else if (!Z.closes_at) Z.closes_at = new Date(Math.max(Date.now(), Z.opens_at ? Date.parse(Z.opens_at) : 0) + 86400000).toISOString();
          return redraw('schedule');
        }
        case 'closes-in': {
          const from = Math.max(Date.now(), Z.opens_at ? Date.parse(Z.opens_at) : 0);
          Z.closes_at = new Date(from + Number(button.dataset.v) * 60000).toISOString();
          return redraw('schedule');
        }
        case 'start-now':
        case 'unschedule': {
          const saved = await changeSchedule(Z.id, Z.title, name === 'start-now');
          if (!saved) return undefined;
          if (ED.reviewing && saved.status === 'draft') return showList();   // back with its teacher
          Z.status = saved.status;
          Z.opens_at = saved.opens_at;
          return render();
        }
        case 'preview': return preview();
        case 'word': return exportPaper();
        case 'save': return (await save(false, button)) && render();
        case 'publish': return (await save(true, button)) && render();
        case 'close-now': {
          if (!(await QZ.confirm('Close this quiz now? Anyone still taking it is submitted with what they have answered.'))) return undefined;
          const res = await QZ.api('set_quiz_status', { id: Z.id, op: 'close' });
          Z.status = res.quiz.status;
          QZ.toast('Quiz closed.');
          return render();
        }
        case 'reopen': {
          const answer = await askClosing('Reopen this quiz', null);
          if (!answer) return undefined;
          const res = await QZ.api('set_quiz_status', { id: Z.id, op: 'reopen', closes_at: answer.closes_at });
          Z.status = res.quiz.status;
          Z.closes_at = res.quiz.closes_at;
          QZ.toast('Quiz reopened.');
          return render();
        }
        default: return undefined;
      }
    } catch (err) {
      return QZ.fail(err);
    }
  }

  // ── Entry points ──────────────────────────────────────────────────────────

  // The bank page hands over questions; the app then switches to this page.
  function go(job) {
    pending = job;
    if (typeof loadQuizzesView === 'function') loadQuizzesView();
    else QZ.quiz.mount(document.getElementById('view-container'));
  }

  QZ.quiz = {
    mount(host) {
      QZ.injectStyle();
      S.host = host;
      S.selected.clear();
      S.quizzes = null;
      Z = null;
      const job = pending;
      pending = null;
      if (!job) { showList(); return; }
      if (job.id) openExisting(job.id, job.questions).catch(err => { QZ.fail(err); showList(); });
      else openEditor(job);
    },
    async createFrom(ids) {
      try { go({ questions: await QZ.fetchBankQuestions(ids, { withTwins: true }) }); } catch (err) { QZ.fail(err); }
    },
    createFromQuestions(questions, name) {
      go({ questions, title: name });
    },
    async addToDraft(ids) {
      try {
        const res = await QZ.api('list_quizzes', {});
        const drafts = res.quizzes.filter(q => q.status === 'draft');
        const modal = QZ.modal({
          id: 'qzDraftPickModal', title: 'Add to which draft quiz?', size: 'sm',
          html: drafts.length ? `<ul class="space-y-2">${drafts.map(q => `<li><button type="button" data-quiz-id="${q.id}" class="w-full text-left rounded-2xl border border-slate-200 p-3 hover:border-indigo-400"><span class="qz-font block font-extrabold text-slate-800">${esc(q.title)}</span><span class="block text-xs font-bold text-slate-400">${plural(q.question_count, 'question')}</span></button></li>`).join('')}</ul>`
            : '<p class="text-xs font-bold text-slate-500">You have no draft quizzes. Use “Create quiz” instead.</p>',
        });
        modal.body.addEventListener('click', async e => {
          const button = e.target.closest('[data-quiz-id]');
          if (!button) return;
          try {
            const questions = await QZ.fetchBankQuestions(ids, { withTwins: true });
            modal.close();
            go({ id: Number(button.dataset.quizId), questions });
          } catch (err) { QZ.fail(err); }
        });
      } catch (err) { QZ.fail(err); }
    },
  };
})();
