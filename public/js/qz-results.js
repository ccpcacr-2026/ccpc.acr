// Quiz results: live monitor, ranks, question analysis, participation and exports.
// Needs qz-common.js, qz-editor.js and app.js's _prEnsureStyledXLSX, _prSanitizeSheetName
// and _ccpcExportCsvWithColumns.
(function () {
  'use strict';
  const QZ = window.QZ;
  const esc = QZ.esc;

  const STATE = {
    not_seen: ['Not seen', 'bg-slate-100 text-slate-600'],
    seen: ['Seen, not opened', 'bg-sky-100 text-sky-800'],
    opened: ['Opened, not started', 'bg-indigo-100 text-indigo-800'],
    in_progress: ['In progress', 'bg-amber-100 text-amber-800'],
    timed_out: ['Timed out', 'bg-rose-100 text-rose-700'],
    finished: ['Finished', 'bg-emerald-100 text-emerald-800'],
  };
  const WINDOW = { draft: ['Draft', 'bg-slate-200 text-slate-700'], scheduled: ['Scheduled', 'bg-sky-100 text-sky-800'], open: ['Open', 'bg-emerald-100 text-emerald-800'], closed: ['Closed', 'bg-rose-100 text-rose-700'] };
  const TABS = [['students', 'Students'], ['board', 'Leaderboard'], ['questions', 'Questions'], ['people', 'Participation']];
  const LIVE_EVERY = 10000, LIVE_FOR = 30 * 60000;

  let R = null; // the open results page

  const chip = pair => `<span class="qz-chip ${pair[1]}">${pair[0]}</span>`;
  const alive = r => r === R && r.root.isConnected;
  const number = v => (v === null || v === undefined ? '—' : Math.round(v * 100) / 100);
  const pct = v => (v === null || v === undefined ? '—' : `${Math.round(v)}%`);
  const when = v => (v ? QZ.fmtDateTime(v) : '—');
  const bySeat = (a, b) => String(a.class).localeCompare(String(b.class), undefined, { numeric: true })
    || String(a.section).localeCompare(String(b.section)) || String(a.roll).localeCompare(String(b.roll), undefined, { numeric: true })
    || String(a.student_name).localeCompare(String(b.student_name));
  const byRank = (a, b) => (a.rank || 1e9) - (b.rank || 1e9) || bySeat(a, b);
  const finished = s => !!s.counted;
  const seatText = s => [s.class, s.section].filter(Boolean).join(' ') + (s.roll ? ` · Roll ${s.roll}` : '');

  function clockLeft(r, student) {
    const deadline = student.live && student.live.deadline_at ? Date.parse(student.live.deadline_at) : null;
    if (!deadline) return '';
    const s = Math.max(0, Math.round((deadline - (Date.now() + r.skew)) / 1000));
    return ` · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} left`;
  }

  // ── Page ──────────────────────────────────────────────────────────────────

  async function open(host, id, onBack) {
    stopLive();
    const root = document.createElement('div');
    root.className = 'max-w-6xl mx-auto pt-3 pb-6 qz-page';
    host.innerHTML = '';
    host.appendChild(root);
    const r = (R = { host, root, id, onBack, data: null, tab: 'students', filter: { state: '', section: '', search: '' }, timer: null, liveUntil: 0, skew: 0, news: '' });
    const back = () => { stopLive(); QZ.dropBack(back); R = null; onBack(); };
    r.back = back;
    QZ.pushBack(back);
    root.innerHTML = '<div class="py-16 text-center text-xs font-black uppercase tracking-widest text-slate-400">Loading results…</div>';
    root.addEventListener('click', e => onClick(r, e));
    root.addEventListener('input', e => onFilter(r, e));
    root.addEventListener('change', e => onFilter(r, e));
    host.closest('.overflow-y-auto')?.scrollTo(0, 0);
    await load(r);
  }

  async function load(r) {
    try {
      const data = await QZ.api('get_quiz_results', { id: r.id });
      if (!alive(r)) return;
      r.data = data;
      r.skew = Date.parse(data.server_now) - Date.now();
      render(r);
    } catch (err) {
      if (!alive(r)) return;
      r.root.innerHTML = `<div class="text-center bg-white rounded-3xl border border-slate-200 py-10 px-5"><p class="text-sm font-bold text-red-600">${esc(err.message)}</p>
        <div class="flex justify-center gap-2 mt-4"><button type="button" data-act="back" class="qz-btn qz-btn-plain">Back</button><button type="button" data-act="reload" class="qz-btn qz-btn-primary">Try again</button></div></div>`;
    }
  }

  function render(r) {
    const quiz = r.data.quiz;
    r.root.innerHTML = `
      <div class="flex items-center gap-2 mb-3">
        <button type="button" data-act="back" class="qz-btn qz-btn-plain shrink-0">${QZ.icon('arrow-left')} Back</button>
        <h2 class="qz-font text-xl font-extrabold text-slate-800 min-w-0 break-words leading-tight grow">${esc(quiz.title)}</h2>
        <span data-window></span>
      </div>
      <div class="flex flex-wrap gap-2 mb-3" data-actions></div>
      <div data-news aria-live="polite"></div>
      <div class="qz-stats mb-3" data-stats></div>
      <div data-spread></div>
      <div class="qz-tabs mb-3" role="tablist" data-tabs></div>
      <div data-panel></div>`;
    refresh(r);
  }

  // Redraws everything that depends on the data, keeping the tab and filters.
  function refresh(r) {
    const { quiz, can_edit: canEdit, can_close: canClose, students } = r.data;
    r.root.querySelector('[data-window]').innerHTML = chip(WINDOW[quiz.state] || WINDOW.closed);

    const act = (name, icon, label, cls) => `<button type="button" data-act="${name}" class="qz-btn ${cls || 'qz-btn-plain'}">${QZ.icon(icon, 'h-3.5 w-3.5')} ${label}</button>`;
    const actions = [];
    if (quiz.state === 'open') actions.push(act('live', r.timer ? 'pause' : 'radio', r.timer ? 'Stop live' : 'Watch live', r.timer ? 'qz-btn-go' : 'qz-btn-fun'));
    else actions.push(act('reload', 'refresh-cw', 'Refresh'));
    if (canEdit) {
      if (quiz.result_visibility === 'manual') actions.push(act('release', quiz.results_released ? 'eye-off' : 'send', quiz.results_released ? 'Hide results' : 'Release results', quiz.results_released ? '' : 'qz-btn-primary'));
      if (quiz.state === 'open') actions.push(act('extend', 'clock', 'Change closing time'), act('close', 'square', 'Close now', 'qz-btn-danger'));
      if (quiz.state === 'closed') actions.push(act('extend', 'rotate-ccw', 'Reopen'));
    } else if (canClose && quiz.state === 'open') actions.push(act('close', 'square', 'Close now', 'qz-btn-danger'));
    actions.push(act('export', 'download', 'Export'));
    r.root.querySelector('[data-actions]').innerHTML = actions.join('');
    r.root.querySelector('[data-news]').innerHTML = r.news ? `<p class="qz-pop rounded-2xl bg-emerald-50 text-emerald-800 text-xs font-bold p-3 mb-3">${esc(r.news)}</p>` : '';

    const done = students.filter(finished);
    const scores = done.map(s => s.counted.percent);
    const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    const times = done.map(s => s.counted.time_taken_sec).filter(v => Number.isFinite(v)).sort((a, b) => a - b);
    const tile = (label, value, tone) => `<div class="bg-white rounded-2xl border border-slate-200 p-2 md:p-3 text-center"><b class="qz-font block text-lg md:text-2xl font-extrabold qz-num ${tone || 'text-slate-800'}">${value}</b><span class="block text-[9px] md:text-[10px] font-black uppercase md:tracking-widest text-slate-400">${label}</span></div>`;
    r.root.querySelector('[data-stats]').innerHTML = [
      tile('Students', students.length),
      tile('Finished', done.length, 'text-emerald-700'),
      tile('Taking it', students.filter(s => s.in_progress).length, 'text-amber-700'),
      tile('Average', pct(avg)),
      tile('Highest', scores.length ? pct(Math.max(...scores)) : '—'),
      tile('Middle time', times.length ? QZ.fmtDuration(times[Math.floor(times.length / 2)]) : '—'),
    ].join('');
    r.root.querySelector('[data-spread]').innerHTML = spreadHtml(scores);
    r.root.querySelector('[data-tabs]').innerHTML = TABS.map(([k, label]) => `<button type="button" role="tab" aria-selected="${r.tab === k}" data-act="tab" data-v="${k}" class="qz-tab ${r.tab === k ? 'on' : 'bg-white border border-slate-200'}">${label}</button>`).join('');
    renderPanel(r);
  }

  // How many students fall in each ten-percent band.
  function spreadHtml(scores) {
    if (!scores.length) return '';
    const bands = Array.from({ length: 10 }, () => 0);
    scores.forEach(v => { bands[Math.min(9, Math.max(0, Math.floor(v / 10)))]++; });
    const top = Math.max(...bands);
    return `<div class="bg-white rounded-2xl border border-slate-200 p-3 mb-3">
      <span class="qz-label">Scores of ${scores.length} finished</span>
      <div class="flex items-end gap-1" style="height:84px" role="img" aria-label="${bands.map((n, i) => `${i * 10} to ${i === 9 ? 100 : i * 10 + 9} percent: ${n}`).join(', ')}">
        ${bands.map((n, i) => `<div class="flex-1 flex flex-col justify-end items-center h-full" title="${i * 10}–${i === 9 ? 100 : i * 10 + 9}%: ${n}"><span class="text-[10px] font-black text-slate-500 qz-num">${n || ''}</span><span class="w-full rounded-t-md bg-indigo-500" style="height:${n ? Math.max(6, Math.round((n / top) * 62)) : 2}px;opacity:${n ? 1 : 0.25}"></span></div>`).join('')}
      </div>
      <div class="flex gap-1 text-[10px] font-bold text-slate-400 qz-num">${bands.map((_, i) => `<span class="flex-1 text-center">${i * 10}</span>`).join('')}</div>
    </div>`;
  }

  // ── Tabs ──────────────────────────────────────────────────────────────────

  function sections(r) {
    return [...new Set(r.data.students.map(s => [s.class, s.section].filter(Boolean).join(' ')).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  function filtered(r, list) {
    const f = r.filter, term = QZ.norm(f.search);
    return list.filter(s => (!f.section || [s.class, s.section].filter(Boolean).join(' ') === f.section)
      && (!term || QZ.norm(`${s.student_name} ${s.roll} ${s.student_id}`).includes(term)));
  }

  function filterBar(r, extra) {
    const list = sections(r);
    return `<div class="flex flex-wrap gap-2 mb-3">
      <input type="search" class="qz-input" style="max-width:260px" data-filter="search" placeholder="Name, roll or ID" aria-label="Search students" value="${esc(r.filter.search)}">
      ${list.length > 1 ? `<select class="qz-input" style="width:auto" data-filter="section" aria-label="Section"><option value="">All sections</option>${list.map(v => `<option ${r.filter.section === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>` : ''}
      ${extra || ''}
    </div>`;
  }

  const emptyBox = text => `<div class="text-center bg-white rounded-3xl border border-dashed border-slate-300 py-10 px-5 text-sm font-bold text-slate-400">${text}</div>`;

  function renderPanel(r) {
    const panel = r.root.querySelector('[data-panel]');
    // Keep the search box and its cursor while the list under it changes.
    const focused = panel.contains(document.activeElement) && document.activeElement.dataset.filter === 'search' ? document.activeElement.selectionStart : null;
    panel.innerHTML = { students: studentsTab, board: boardTab, questions: questionsTab, people: peopleTab }[r.tab](r);
    if (focused !== null) { const box = panel.querySelector('[data-filter="search"]'); if (box) { box.focus(); box.setSelectionRange(focused, focused); } }
    QZ.icons();
  }

  function studentsTab(r) {
    const started = r.data.students.filter(s => s.attempts_used > 0);
    if (!started.length) return emptyBox('Nobody has started yet. The Participation tab shows who has seen it.');
    const rows = filtered(r, started).sort(byRank);
    const canEdit = r.data.can_edit && r.data.quiz.max_attempts !== null;
    const scoreText = s => (s.counted ? `${number(s.counted.score)}/${number(s.counted.total)}` : '—');
    const live = s => (s.live ? `<span class="qz-chip bg-amber-100 text-amber-800">${s.live.answered}/${s.live.total} answered${clockLeft(r, s)}</span>` : '');
    const tries = s => `${s.attempts_used}${s.attempts_allowed === null ? '' : `/${s.attempts_allowed}`}`;
    const buttons = s => `${s.attempts.length ? `<button type="button" data-act="detail" data-id="${esc(s.student_id)}" class="qz-btn qz-btn-plain !min-h-[36px]">${QZ.icon('eye', 'h-3.5 w-3.5')} Answers</button>` : ''}${canEdit ? `<button type="button" data-act="extra" data-id="${esc(s.student_id)}" class="qz-btn qz-btn-plain !min-h-[36px]" title="Give one more try">+1 try</button>` : ''}`;
    return `${filterBar(r)}
      <div class="bg-white rounded-3xl border border-slate-200 overflow-x-auto max-md:hidden">
        <table class="w-full text-xs">
          <thead><tr class="text-left text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100">
            <th class="px-4 py-3">Rank</th><th class="px-2 py-3">Student</th><th class="px-2 py-3 text-center">Tries</th><th class="px-2 py-3 text-center">Score</th><th class="px-2 py-3 text-center">%</th><th class="px-2 py-3 text-center">Points</th><th class="px-2 py-3 text-center">Streak</th><th class="px-2 py-3">Time</th><th class="px-2 py-3 text-center">Left app</th><th class="px-4 py-3"></th></tr></thead>
          <tbody>${rows.map(s => `
            <tr class="border-b border-slate-50" data-student="${esc(s.student_id)}">
              <td class="px-4 py-2.5 qz-font text-sm font-extrabold qz-num">${s.rank || '—'}</td>
              <td class="px-2 py-2.5"><b class="text-slate-800">${esc(s.student_name)}</b><br><span class="text-slate-400 font-semibold">${esc(seatText(s))}</span> ${live(s)}${s.outside_audience ? '<span class="qz-chip bg-slate-100 text-slate-500">no longer in the group</span>' : ''}</td>
              <td class="px-2 py-2.5 text-center qz-num">${tries(s)}</td>
              <td class="px-2 py-2.5 text-center qz-num font-bold">${scoreText(s)}</td>
              <td class="px-2 py-2.5 text-center qz-num font-black">${s.counted ? pct(s.counted.percent) : '—'}</td>
              <td class="px-2 py-2.5 text-center qz-num">${s.counted ? s.counted.points ?? '—' : '—'}</td>
              <td class="px-2 py-2.5 text-center qz-num">${Math.max(0, ...s.attempts.map(a => a.best_streak || 0))}</td>
              <td class="px-2 py-2.5 qz-num">${s.counted ? QZ.fmtDuration(s.counted.time_taken_sec) : '—'}</td>
              <td class="px-2 py-2.5 text-center qz-num ${s.focus_lost ? 'text-rose-600 font-black' : 'text-slate-400'}">${s.focus_lost}</td>
              <td class="px-4 py-2.5"><div class="flex justify-end gap-1.5">${buttons(s)}</div></td>
            </tr>`).join('')}</tbody>
        </table>
      </div>
      <div class="md:hidden space-y-2">${rows.map(s => `
        <article class="bg-white rounded-2xl border border-slate-200 p-3" data-student="${esc(s.student_id)}">
          <div class="flex items-start gap-3">
            <span class="qz-font text-lg font-extrabold text-indigo-700 qz-num w-8 shrink-0">${s.rank || '—'}</span>
            <div class="grow min-w-0"><b class="text-sm text-slate-800 break-words">${esc(s.student_name)}</b><span class="block text-xs font-semibold text-slate-400">${esc(seatText(s))}</span></div>
            <div class="text-right shrink-0"><b class="qz-font text-lg font-extrabold qz-num">${s.counted ? pct(s.counted.percent) : '—'}</b><span class="block text-[11px] font-bold text-slate-500 qz-num">${scoreText(s)}</span></div>
          </div>
          <p class="text-[11px] font-bold text-slate-500 mt-1">Tries ${tries(s)}${s.counted ? ` · ${QZ.fmtDuration(s.counted.time_taken_sec)} · ${s.counted.points ?? 0} points` : ''}${s.focus_lost ? ` · left app ${s.focus_lost}×` : ''}</p>
          ${s.live ? `<p class="mt-1">${live(s)}</p>` : ''}
          <div class="flex justify-end gap-1.5 mt-2">${buttons(s)}</div>
        </article>`).join('')}</div>
      ${rows.length ? '' : emptyBox('No student matches.')}`;
  }

  // The profile picture over the first letter, which stays if there is none.
  const face = (s, size) => `<span class="${size} relative inline-flex items-center justify-center overflow-hidden rounded-full bg-indigo-100 text-indigo-700 font-black shrink-0" aria-hidden="true">${esc(String(s.student_name || '?').charAt(0))}${/^(https?:|data:image\/)/i.test(s.photo || '')
    ? `<img src="${esc(s.photo)}" alt="" loading="lazy" onerror="this.remove()" class="absolute inset-0 w-full h-full object-cover">` : ''}</span>`;

  function boardTab(r) {
    const rows = r.data.students.filter(finished).sort(byRank);
    if (!rows.length) return emptyBox('The podium fills as students finish.');
    const byPoints = r.data.quiz.rank_by === 'points';
    const value = s => (byPoints ? `${s.counted.points ?? 0} pts` : pct(s.counted.percent));
    const step = (s, place) => (s ? `
      <div class="flex-1 min-w-0 flex flex-col items-center text-center" style="max-width:180px">
        <span class="text-3xl" aria-hidden="true">${['🥇', '🥈', '🥉'][place - 1]}</span>
        ${face(s, 'w-12 h-12 text-base my-1')}
        <b class="qz-font text-sm font-extrabold text-slate-800 break-words leading-tight">${esc(s.student_name)}</b>
        <span class="text-[11px] font-bold text-slate-500">${esc(seatText(s))}</span>
        <div class="w-full mt-2 rounded-t-2xl flex items-start justify-center pt-2 qz-font font-extrabold ${place === 1 ? 'bg-amber-300 text-amber-950' : 'bg-indigo-100 text-indigo-900'}" style="height:${[96, 70, 52][place - 1]}px">${value(s)}</div>
      </div>` : '<div class="flex-1"></div>');
    return `
      <div class="bg-white rounded-3xl border border-slate-200 p-4">
        <div class="flex items-end justify-center gap-2">${step(rows[1], 2)}${step(rows[0], 1)}${step(rows[2], 3)}</div>
      </div>
      <ol class="mt-3 space-y-1.5">${rows.slice(3).map(s => `
        <li class="bg-white rounded-2xl border border-slate-200 px-3 py-2 flex items-center gap-3">
          <b class="qz-font w-8 text-slate-500 qz-num">${s.rank}</b>
          ${face(s, 'w-9 h-9 text-xs')}
          <span class="grow min-w-0"><b class="text-sm text-slate-800 break-words">${esc(s.student_name)}</b><span class="block text-[11px] font-bold text-slate-400">${esc(seatText(s))}</span></span>
          <b class="qz-num text-sm">${value(s)}</b>
        </li>`).join('')}</ol>`;
  }

  const labelsOf = quiz => QZ.LABELS[quiz.option_labels] || QZ.LABELS.ABCD;
  const letters = (quiz, q, ids) => (q.options || []).map((o, i) => (ids.includes(o.id) ? labelsOf(quiz)[i] : null)).filter(Boolean).join(', ');
  const share = (n, of) => (of ? Math.round((n / of) * 100) : 0);

  function questionsTab(r) {
    const { quiz, analysis } = r.data;
    if (!analysis || !analysis.some(a => a.shown)) return emptyBox('Question analysis appears once someone has finished.');
    const labels = labelsOf(quiz);
    return `<div class="space-y-3">${quiz.questions.map((q, i) => {
      const a = analysis.find(x => x.id === q.id) || { shown: 0, correct: 0, wrong: 0, skipped: 0, picks: {} };
      const part = (n, cls, name) => (n ? `<span class="${cls} text-white text-[10px] font-black text-center overflow-hidden whitespace-nowrap" style="width:${share(n, a.shown)}%" title="${name}: ${n}">${share(n, a.shown) >= 12 ? `${share(n, a.shown)}%` : ''}</span>` : '');
      return `
        <article class="bg-white rounded-3xl border ${a.check_key ? 'border-amber-400' : 'border-slate-200'} p-4">
          <div class="flex flex-wrap items-center gap-2 mb-1">
            <b class="qz-font text-indigo-700">Question ${i + 1}</b>
            ${q.voided ? '<span class="qz-chip bg-slate-200 text-slate-600">Not counted</span>' : ''}
            ${a.check_key ? '<span class="qz-chip bg-amber-100 text-amber-800">⚠️ Check the answer key</span>' : ''}
            <span class="text-[11px] font-bold text-slate-400 ml-auto">Shown to ${a.shown}${a.avg_time === null || a.avg_time === undefined ? '' : ` · ${a.avg_time}s on average`}</span>
          </div>
          <p class="text-sm font-bold text-slate-800 whitespace-pre-wrap break-words">${esc(q.text) || (q.image ? '(picture question)' : '(video question)')}</p>
          <div class="flex h-5 rounded-lg overflow-hidden bg-slate-100 mt-2" role="img" aria-label="${share(a.correct, a.shown)}% correct, ${share(a.wrong, a.shown)}% wrong, ${share(a.skipped, a.shown)}% skipped">
            ${part(a.correct, 'bg-emerald-600', 'Correct')}${part(a.wrong, 'bg-rose-600', 'Wrong')}${part(a.skipped, 'bg-slate-400', 'Skipped')}
          </div>
          <p class="text-[11px] font-bold mt-1"><span class="text-emerald-700">✓ ${a.correct} correct</span> · <span class="text-rose-700">✕ ${a.wrong} wrong</span> · <span class="text-slate-500">○ ${a.skipped} skipped</span></p>
          <ul class="grid md:grid-cols-2 gap-1.5 mt-2">${(q.options || []).map((o, k) => {
            const right = (q.correct || []).includes(o.id), n = a.picks[o.id] || 0;
            return `<li class="flex items-center gap-2 rounded-xl border px-2.5 py-1.5 ${right ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}">
              <b class="text-xs text-slate-500">${labels[k]}</b><span class="grow min-w-0 text-xs font-semibold break-words">${esc(o.text) || '(picture)'}${right ? ' ✓' : ''}</span>
              <span class="text-xs font-black qz-num shrink-0">${n} <span class="text-slate-400">(${share(n, a.shown)}%)</span></span></li>`;
          }).join('')}</ul>
        </article>`;
    }).join('')}</div>`;
  }

  function peopleList(r) {
    return filtered(r, r.data.students.filter(s => !r.filter.state || s.state === r.filter.state)).sort(bySeat);
  }

  function peopleTab(r) {
    const all = r.data.students;
    const count = k => all.filter(s => s.state === k).length;
    const chips = `<div class="qz-tabs mb-3">${[['', 'Everyone', all.length], ...Object.entries(STATE).map(([k, v]) => [k, v[0], count(k)])]
      .map(([k, label, n]) => `<button type="button" data-act="state" data-v="${k}" aria-pressed="${r.filter.state === k}" class="qz-tab ${r.filter.state === k ? 'on' : 'bg-white border border-slate-200'}">${label} <span class="qz-num">${n}</span></button>`).join('')}</div>`;
    const rows = peopleList(r);
    const sms = typeof window._smsExpCanUse === 'function' && window._smsExpCanUse() && rows.length
      ? `<button type="button" data-act="remind" class="qz-btn qz-btn-fun">${QZ.icon('send', 'h-3.5 w-3.5')} Remind ${rows.length} by SMS</button>` : '';
    const answered = s => (s.live ? `${s.live.answered}/${s.live.total}${clockLeft(r, s)}` : s.attempts.length ? `${Math.max(...s.attempts.map(a => (a.correct_count || 0) + (a.wrong_count || 0)))} answered` : '—');
    return `${chips}${filterBar(r, sms)}
      <div class="bg-white rounded-3xl border border-slate-200 overflow-x-auto max-md:hidden">
        <table class="w-full text-xs">
          <thead><tr class="text-left text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100">
            <th class="px-4 py-3">Student</th><th class="px-2 py-3">State</th><th class="px-2 py-3">First seen</th><th class="px-2 py-3">Opened</th><th class="px-2 py-3">Started</th><th class="px-2 py-3">Submitted</th><th class="px-2 py-3">Time spent</th><th class="px-2 py-3">Answered</th><th class="px-2 py-3 text-center">Tries</th><th class="px-3 py-3 text-center">Left app</th></tr></thead>
          <tbody>${rows.map(s => `
            <tr class="border-b border-slate-50" data-student="${esc(s.student_id)}">
              <td class="px-4 py-2.5"><b class="text-slate-800">${esc(s.student_name)}</b><br><span class="text-slate-400 font-semibold">${esc(seatText(s))}</span></td>
              <td class="px-2 py-2.5">${chip(STATE[s.state])}</td>
              <td class="px-2 py-2.5 qz-num">${when(s.first_listed_at)}</td>
              <td class="px-2 py-2.5 qz-num">${when(s.first_opened_at)}${s.open_count > 1 ? ` <span class="text-slate-400">×${s.open_count}</span>` : ''}</td>
              <td class="px-2 py-2.5 qz-num">${when(s.started_at)}</td>
              <td class="px-2 py-2.5 qz-num">${when(s.submitted_at)}</td>
              <td class="px-2 py-2.5 qz-num">${s.total_time_sec ? QZ.fmtDuration(s.total_time_sec) : '—'}</td>
              <td class="px-2 py-2.5 qz-num">${answered(s)}</td>
              <td class="px-2 py-2.5 text-center qz-num">${s.attempts_used || 0}</td>
              <td class="px-3 py-2.5 text-center qz-num">${s.focus_lost || 0}</td>
            </tr>`).join('')}</tbody>
        </table>
      </div>
      <div class="md:hidden space-y-2">${rows.map(s => `
        <article class="bg-white rounded-2xl border border-slate-200 p-3" data-student="${esc(s.student_id)}">
          <div class="flex items-start gap-2"><div class="grow min-w-0"><b class="text-sm text-slate-800 break-words">${esc(s.student_name)}</b><span class="block text-xs font-semibold text-slate-400">${esc(seatText(s))}</span></div>${chip(STATE[s.state])}</div>
          <p class="text-[11px] font-bold text-slate-500 mt-1 leading-relaxed">${[
            s.first_listed_at && `Seen ${when(s.first_listed_at)}`, s.first_opened_at && `Opened ${when(s.first_opened_at)}`, s.started_at && `Started ${when(s.started_at)}`,
            s.submitted_at && `Submitted ${when(s.submitted_at)}`, s.total_time_sec && `Spent ${QZ.fmtDuration(s.total_time_sec)}`, s.attempts_used && answered(s), s.focus_lost && `Left app ${s.focus_lost}×`,
          ].filter(Boolean).join(' · ') || 'No activity yet'}</p>
        </article>`).join('')}</div>
      ${rows.length ? '' : emptyBox('No student matches.')}`;
  }

  // ── One student's answers ─────────────────────────────────────────────────

  async function showDetail(r, student) {
    const modal = QZ.modal({ id: 'qzAttemptModal', title: student.student_name, size: 'lg', html: '<p class="text-xs font-bold text-slate-400">Loading…</p>' });
    const draw = async attemptId => {
      try {
        const res = await QZ.api('get_attempt_detail', { attempt_id: attemptId });
        if (!modal.el.isConnected) return;
        const quiz = r.data.quiz;
        const labels = labelsOf(quiz);
        const verdict = { correct: ['✓ Correct', 'bg-emerald-100 text-emerald-800'], wrong: ['✕ Wrong', 'bg-rose-100 text-rose-700'], skipped: ['○ Skipped', 'bg-slate-100 text-slate-600'], void: ['Not counted', 'bg-slate-100 text-slate-600'] };
        const a = res.attempt;
        modal.body.innerHTML = `
          ${student.attempts.length > 1 ? `<div class="flex flex-wrap gap-1 mb-3">${student.attempts.map(t => `<button type="button" data-try="${t.id}" class="qz-tab ${t.id === a.id ? 'on' : 'bg-slate-100'}">Try ${t.attempt_no}${t.status === 'in_progress' ? ' (running)' : ` · ${pct(t.percent)}`}</button>`).join('')}</div>` : ''}
          <p class="text-xs font-bold text-slate-500 mb-3">${a.status === 'in_progress' ? 'Still taking it' : `${number(a.score)}/${number(a.total)} marks · ${QZ.fmtDuration(a.time_taken_sec)}${a.status === 'auto_submitted' ? ' · submitted when time ran out' : ''}`} · started ${when(a.started_at)}</p>
          <div class="space-y-3">${res.questions.map((q, i) => `
            <div class="rounded-2xl border border-slate-200 p-3">
              <div class="flex flex-wrap items-center gap-2 mb-1"><b class="text-xs text-indigo-700">Question ${i + 1}</b>${a.status === 'in_progress' ? '' : chip(verdict[q.verdict] || verdict.skipped)}${q.lifeline ? '<span class="qz-chip bg-violet-100 text-violet-700">50:50</span>' : ''}<span class="text-[11px] font-bold text-slate-400 ml-auto qz-num">${q.time === null ? '' : `${Math.round(q.time)}s`}</span></div>
              <p class="text-sm font-bold text-slate-800 whitespace-pre-wrap break-words">${esc(q.text) || '(picture or video)'}</p>
              <ul class="mt-2 space-y-1">${q.options.map(o => {
                const index = (quiz.questions.find(x => x.id === q.id)?.options || q.options).findIndex(x => x.id === o.id);
                const right = (q.correct || []).includes(o.id), mine = q.selected.includes(o.id);
                return `<li class="flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-semibold ${right ? 'border-emerald-500 bg-emerald-50' : mine ? 'border-rose-400 bg-rose-50' : 'border-slate-200'}"><b class="text-slate-500">${labels[index]}</b><span class="grow min-w-0 break-words">${esc(o.text) || '(picture)'}</span><b class="shrink-0">${mine ? 'Chosen ' : ''}${right ? '✓' : mine ? '✕' : ''}</b></li>`;
              }).join('')}</ul>
            </div>`).join('')}</div>`;
      } catch (err) {
        if (modal.el.isConnected) modal.body.innerHTML = `<p class="text-sm font-bold text-red-600">${esc(err.message)}</p>`;
      }
    };
    modal.body.addEventListener('click', e => { const t = e.target.closest('[data-try]'); if (t) draw(Number(t.dataset.try)); });
    await draw(student.attempts[student.attempts.length - 1].id);
  }

  // ── Actions ───────────────────────────────────────────────────────────────

  function onFilter(r, e) {
    const key = e.target.dataset.filter;
    if (!key || r.filter[key] === e.target.value) return;
    r.filter[key] = e.target.value;
    renderPanel(r);
  }

  const localInput = ms => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };

  function askClosingTime(r) {
    const quiz = r.data.quiz;
    const reopen = quiz.state === 'closed';
    const modal = QZ.modal({
      id: 'qzClosingModal', title: reopen ? 'Reopen the quiz' : 'Change the closing time', size: 'sm',
      html: `<label class="block"><span class="qz-label">Closes at</span><input type="datetime-local" class="qz-input" data-when value="${localInput(Date.now() + 86400000)}"></label>
        <label class="flex items-center gap-2 mt-3 text-xs font-bold text-slate-600"><input type="checkbox" class="qz-check w-4 h-4" data-never> No closing time — I will close it myself</label>`,
      footer: `<button type="button" class="qz-btn qz-btn-go" data-go>${reopen ? 'Reopen' : 'Save'}</button>`,
    });
    modal.foot.querySelector('[data-go]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      const never = modal.body.querySelector('[data-never]').checked;
      const value = modal.body.querySelector('[data-when]').value;
      if (!never && !value) { QZ.toast('Pick a date and time.', 'error'); return; }
      try {
        await QZ.api('set_quiz_status', { id: r.id, op: 'reopen', closes_at: never ? null : new Date(value).toISOString() });
        modal.close();
        QZ.toast(reopen ? 'Quiz reopened.' : 'Closing time saved.');
        await load(r);
      } catch (err) { QZ.fail(err); }
    }));
  }

  async function onClick(r, e) {
    const button = e.target.closest('[data-act]');
    if (!button || !alive(r)) return;
    const name = button.dataset.act;
    if (name === 'back') return r.back();
    if (name === 'tab') { r.tab = button.dataset.v; return refresh(r); }
    if (name === 'state') { r.filter.state = button.dataset.v; return renderPanel(r); }
    if (name === 'reload') return QZ.busy(button, () => load(r));
    if (name === 'live') return r.timer ? (stopLive(), refresh(r)) : startLive(r);
    if (name === 'extend') return askClosingTime(r);
    if (name === 'export') return exportMenu(r);
    const student = button.dataset.id ? r.data.students.find(s => s.student_id === button.dataset.id) : null;
    if (name === 'detail' && student) return showDetail(r, student);
    try {
      if (name === 'close') {
        if (!(await QZ.confirm(`Close “${r.data.quiz.title}” now? Anyone still taking it is submitted with what they have answered.`))) return;
        await QZ.busy(button, () => QZ.api('set_quiz_status', { id: r.id, op: 'close' }));
        QZ.toast('Quiz closed.');
      } else if (name === 'release') {
        const released = !r.data.quiz.results_released;
        if (released && !(await QZ.confirm('Show every student their result now?'))) return;
        await QZ.busy(button, () => QZ.api('release_results', { id: r.id, released }));
        QZ.toast(released ? 'Results released.' : 'Results hidden again.');
      } else if (name === 'extra' && student) {
        if (!(await QZ.confirm(`Give ${student.student_name} one more try?`))) return;
        await QZ.busy(button, () => QZ.api('grant_extra_attempt', { id: r.id, student_id: student.student_id }));
        QZ.toast(`${student.student_name} has one more try.`);
      } else if (name === 'remind') {
        return remind(r);
      } else return;
      await load(r);
    } catch (err) { QZ.fail(err); }
  }

  function remind(r) {
    const rows = peopleList(r).map(s => ({
      student_id: s.student_id, student_name: s.student_name, class: s.class, section: s.section, roll: s.roll,
      phone_number: s.phone_number, father_phone: s.father_phone, mother_phone: s.mother_phone, fathers_name: s.fathers_name, mothers_name: s.mothers_name,
    }));
    stopLive();
    QZ.dropBack(r.back); // this page is replaced by SMS Export
    window._smsExpRemind(rows);
  }

  // ── Live monitor ──────────────────────────────────────────────────────────

  function stopLive() {
    if (R && R.timer) { clearInterval(R.timer); R.timer = null; }
  }

  function startLive(r) {
    r.liveUntil = Date.now() + LIVE_FOR;
    r.timer = setInterval(() => poll(r), LIVE_EVERY);
    refresh(r);
    poll(r);
  }

  // Only while the page is on screen and the tab is being looked at.
  async function poll(r) {
    if (!alive(r) || !r.root.offsetParent) { clearInterval(r.timer); r.timer = null; return; }
    if (document.hidden || r.polling) return;
    if (Date.now() > r.liveUntil) { stopLive(); refresh(r); QZ.toast('Live view paused after 30 minutes. Tap Watch live to continue.', 'info'); return; }
    r.polling = true;
    try {
      const data = await QZ.api('get_quiz_results', { id: r.id, lite: true });
      if (!alive(r) || !r.timer) return;
      const before = new Map(r.data.students.map(s => [s.student_id, s]));
      const fresh = data.students.filter(s => s.counted && !(before.get(s.student_id) || {}).counted);
      // The light answer has no phone numbers, questions or analysis: keep ours.
      r.data.students = data.students.map(s => ({ ...before.get(s.student_id), ...s }));
      Object.assign(r.data.quiz, data.quiz);
      r.skew = Date.parse(data.server_now) - Date.now();
      if (fresh.length) {
        r.news = fresh.length === 1 ? `🎉 ${fresh[0].student_name} finished — ${pct(fresh[0].counted.percent)}` : `🎉 ${fresh.length} more students finished`;
        const full = await QZ.api('get_quiz_results', { id: r.id });
        if (!alive(r)) return;
        r.data.analysis = full.analysis;
      }
      if (r.data.quiz.state !== 'open') stopLive();
      // Leave an open search box alone mid-typing.
      refresh(r);
    } catch (err) {
      console.error(err);
    } finally {
      r.polling = false;
    }
  }

  // ── Exports ───────────────────────────────────────────────────────────────

  function sheet(X, rows, widths) {
    const ws = X.utils.aoa_to_sheet(rows);
    ws['!cols'] = widths.map(wch => ({ wch }));
    rows[0].forEach((_, c) => {
      const cell = ws[X.utils.encode_cell({ r: 0, c })];
      if (cell) cell.s = { font: { bold: true }, fill: { fgColor: { rgb: 'E0E7FF' } }, alignment: { vertical: 'center', wrapText: true } };
    });
    return ws;
  }

  async function writeBook(name, sheets) {
    await _prEnsureStyledXLSX();
    const X = window.XLSX;
    const book = X.utils.book_new();
    const used = new Set();
    sheets.forEach(([title, rows, widths]) => X.utils.book_append_sheet(book, sheet(X, rows, widths), _prSanitizeSheetName(title, used)));
    X.writeFile(book, `${QZ.safeName(name)}.xlsx`);
  }

  const mmss = sec => (Number.isFinite(Number(sec)) && sec !== null ? `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}` : '');
  const at = v => (v ? new Date(v).toLocaleString('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
  const num = v => (v === null || v === undefined ? '' : Math.round(Number(v) * 100) / 100);

  // The attempt that stands for a student in the answer matrix.
  function standing(quiz, student) {
    const done = student.attempts.filter(a => a.status !== 'in_progress');
    if (!done.length) return null;
    return quiz.score_policy === 'latest' ? done[done.length - 1] : done.reduce((best, a) => (Number(a.percent) > Number(best.percent) ? a : best), done[0]);
  }

  const resultColumns = [
    ['Rank', s => s.rank || ''], ['Roll', s => s.roll || ''], ['Name', s => s.student_name], ['Student ID', s => s.student_id],
    ['Class', s => s.class || ''], ['Section', s => s.section || ''], ['Group', s => s.group || ''], ['Status', s => STATE[s.state][0]],
    ['Tries', s => s.attempts_used], ['Score', s => (s.counted ? num(s.counted.score) : '')], ['Out of', s => (s.counted ? num(s.counted.total) : '')],
    ['Percent', s => (s.counted ? num(s.counted.percent) : '')], ['Points', s => (s.counted ? s.counted.points ?? '' : '')],
    ['Best streak', s => (s.attempts.length ? Math.max(...s.attempts.map(a => a.best_streak || 0)) : '')], ['Time (m:ss)', s => (s.counted ? mmss(s.counted.time_taken_sec) : '')],
  ];
  const peopleColumns = [
    ['Roll', s => s.roll || ''], ['Name', s => s.student_name], ['Student ID', s => s.student_id], ['Class', s => s.class || ''], ['Section', s => s.section || ''],
    ['Status', s => STATE[s.state][0]], ['First seen', s => at(s.first_listed_at)], ['First opened', s => at(s.first_opened_at)], ['Last opened', s => at(s.last_opened_at)],
    ['Times opened', s => s.open_count || 0], ['Started', s => at(s.started_at)], ['Submitted', s => at(s.submitted_at)], ['Time spent (m:ss)', s => (s.total_time_sec ? mmss(s.total_time_sec) : '')],
    ['Tries', s => s.attempts_used || 0], ['Left app', s => s.focus_lost || 0],
    ['Student phone', s => s.phone_number || '', true], ['Father phone', s => s.father_phone || '', true], ['Mother phone', s => s.mother_phone || '', true],
  ];
  const table = (columns, rows) => [columns.map(c => c[0]), ...rows.map(row => columns.map(c => c[1](row)))];

  async function exportExcel(r) {
    const data = await QZ.api('get_quiz_results', { id: r.id, detail: true });
    const { quiz, students, analysis } = data;
    const ranked = [...students].sort(byRank);
    const seated = [...students].sort(bySeat);

    const attempts = [['Roll', 'Name', 'Class', 'Section', 'Try', 'Status', 'Score', 'Out of', 'Percent', 'Correct', 'Wrong', 'Skipped', 'Points', 'Time (m:ss)', 'Started', 'Submitted', ...quiz.questions.map((_, i) => `Q${i + 1} (s)`)]];
    seated.forEach(s => s.attempts.forEach(a => attempts.push([
      s.roll || '', s.student_name, s.class || '', s.section || '', a.attempt_no, a.status === 'in_progress' ? 'Running' : a.status === 'auto_submitted' ? 'Timed out' : 'Submitted',
      num(a.score), num(a.total), num(a.percent), a.correct_count ?? '', a.wrong_count ?? '', a.skipped_count ?? '', a.points ?? '', mmss(a.time_taken_sec), at(a.started_at), at(a.submitted_at),
      ...quiz.questions.map(q => num((a.question_times || {})[q.id])),
    ])));

    const questions = [['#', 'Question', 'Type', 'Marks', 'Correct answer', 'Shown to', 'Correct %', 'Wrong %', 'Skipped %', ...labelsOf(quiz).map(l => `Chose ${l}`), 'Average time (s)', 'Note']];
    quiz.questions.forEach((q, i) => {
      const a = (analysis || []).find(x => x.id === q.id) || { shown: 0, correct: 0, wrong: 0, skipped: 0, picks: {} };
      questions.push([
        i + 1, q.text || '(picture or video)', q.type === 'multi' ? 'Multiple answers' : 'Single answer', num(q.marks), letters(quiz, q, q.correct || []),
        a.shown, share(a.correct, a.shown), share(a.wrong, a.shown), share(a.skipped, a.shown),
        ...labelsOf(quiz).map((_, k) => (q.options[k] ? a.picks[q.options[k].id] || 0 : '')),
        num(a.avg_time), q.voided ? 'Not counted' : a.check_key ? 'Check the answer key' : '',
      ]);
    });

    const matrix = [['Roll', 'Name', 'Class', 'Section', 'Percent', ...quiz.questions.map((_, i) => `Q${i + 1}`)]];
    seated.forEach(s => {
      const a = standing(quiz, s);
      if (!a) return;
      matrix.push([s.roll || '', s.student_name, s.class || '', s.section || '', num(a.percent), ...quiz.questions.map(q => {
        if (!(a.question_ids || []).includes(q.id)) return '';
        const chosen = (a.answers || {})[q.id] || [];
        if (!chosen.length) return '—';
        const right = chosen.length === (q.correct || []).length && chosen.every(id => q.correct.includes(id));
        return `${letters(quiz, q, chosen)} ${right ? '✓' : '✗'}`;
      })]);
    });

    await writeBook(`${quiz.title} results ${QZ.today()}`, [
      ['Results', table(resultColumns, ranked), [6, 8, 28, 14, 8, 8, 12, 18, 6, 8, 8, 8, 8, 10, 10]],
      ['Participation', table(peopleColumns, seated), [8, 28, 14, 8, 8, 18, 17, 17, 17, 8, 17, 17, 12, 6, 8, 15, 15, 15]],
      ['Attempts', attempts, [8, 28, 8, 8, 4, 11, 7, 7, 8, 7, 7, 7, 7, 9, 17, 17, ...quiz.questions.map(() => 7)]],
      ['Questions', questions, [4, 60, 16, 6, 12, 8, 9, 8, 9, 8, 8, 8, 8, 8, 8, 10, 20]],
      ['Answers', matrix, [8, 28, 8, 8, 8, ...quiz.questions.map(() => 7)]],
    ]);
  }

  function csv(r, title, key, columns, rows) {
    _ccpcExportCsvWithColumns({
      title, storageKey: key, filename: `${QZ.safeName(`${r.data.quiz.title} ${title} ${QZ.today()}`)}.csv`,
      cols: columns.map(([header, get, isPhone]) => ({ header, get, isPhone: !!isPhone })), items: rows,
    });
  }

  function choose(title, options) {
    const modal = QZ.modal({
      id: 'qzExportModal', title, size: 'sm',
      html: `<div class="flex flex-col gap-2">${options.map(([key, icon, label, note]) => `<button type="button" data-pick="${key}" class="qz-btn qz-btn-plain !justify-start text-left !py-3 !whitespace-normal">${QZ.icon(icon, 'h-4 w-4 shrink-0')}<span><b class="block">${label}</b><span class="block text-[11px] font-semibold text-slate-400">${note}</span></span></button>`).join('')}</div>`,
    });
    return new Promise(resolve => {
      modal.body.addEventListener('click', e => {
        const picked = e.target.closest('[data-pick]');
        if (picked) { modal.close(); resolve(picked.dataset.pick); }
      });
    });
  }

  async function exportMenu(r) {
    const kind = await choose('Export results', [
      ['excel', 'sheet', 'Excel (everything)', 'Results, participation, every try, question analysis and answers'],
      ['results', 'file-text', 'CSV: results', 'Ranks and scores'],
      ['people', 'file-text', 'CSV: participation', 'Who has seen, opened, started and finished'],
    ]);
    try {
      if (kind === 'excel') { QZ.toast('Building the Excel file…', 'info'); await exportExcel(r); }
      else if (kind === 'results') csv(r, 'results', 'qz_results', resultColumns, [...r.data.students].sort(byRank));
      else csv(r, 'participation', 'qz_participation', peopleColumns, [...r.data.students].sort(bySeat));
    } catch (err) { QZ.fail(err); }
  }

  // ── Several quizzes together ──────────────────────────────────────────────

  function summarise(quizzes) {
    const students = new Map();
    quizzes.forEach((quiz, i) => quiz.students.forEach(s => {
      if (!students.has(s.student_id)) students.set(s.student_id, { ...s, scores: quizzes.map(() => null) });
      if (s.counted) students.get(s.student_id).scores[i] = s.counted.percent;
    }));
    const rows = [...students.values()].map(s => {
      const taken = s.scores.filter(v => v !== null);
      return { ...s, taken: taken.length, average: taken.length ? taken.reduce((a, b) => a + b, 0) / taken.length : null, rank: null };
    });
    const ordered = rows.filter(s => s.average !== null).sort((a, b) => b.average - a.average || b.taken - a.taken);
    ordered.forEach((s, i) => {
      const prev = ordered[i - 1];
      s.rank = prev && num(prev.average) === num(s.average) && prev.taken === s.taken ? prev.rank : i + 1;
    });
    // One quiz before the lesson and one after: show what the lesson added.
    const before = quizzes.findIndex(q => q.quiz_type === 'preparatory');
    const after = quizzes.findIndex(q => q.quiz_type === 'post_lesson');
    const gain = quizzes.length === 2 && before >= 0 && after >= 0;
    const columns = [
      ['Overall rank', s => s.rank || ''], ['Roll', s => s.roll || ''], ['Name', s => s.student_name], ['Student ID', s => s.student_id], ['Class', s => s.class || ''], ['Section', s => s.section || ''],
      ...quizzes.map((q, i) => [`${q.title} (%)`, s => num(s.scores[i])]),
      ['Quizzes taken', s => s.taken], ['Average %', s => num(s.average)],
      ...(gain ? [['Gain after lesson', s => (s.scores[before] === null || s.scores[after] === null ? '' : num(s.scores[after] - s.scores[before]))]] : []),
    ];
    return { columns, rows: rows.sort(byRank) };
  }

  async function exportCombined(ids) {
    const kind = await choose(`Export ${ids.length} quiz${ids.length === 1 ? '' : 'zes'} together`, [
      ['excel', 'sheet', 'Excel (summary and each quiz)', 'One row per student, then a sheet for every quiz'],
      ['csv', 'file-text', 'CSV: summary only', 'One row per student with a score for every quiz'],
    ]);
    const { quizzes } = await QZ.api('get_combined_results', { quiz_ids: ids });
    const { columns, rows } = summarise(quizzes);
    if (kind === 'csv') {
      _ccpcExportCsvWithColumns({
        title: 'combined results', storageKey: 'qz_combined', filename: `Combined_results_${QZ.today()}.csv`,
        cols: columns.map(([header, get]) => ({ header, get })), items: rows,
      });
      return;
    }
    const each = [
      ['Rank', s => s.rank || ''], ['Roll', s => s.roll || ''], ['Name', s => s.student_name], ['Class', s => s.class || ''], ['Section', s => s.section || ''],
      ['Status', s => STATE[s.state][0]], ['Tries', s => s.attempts_used], ['Score', s => (s.counted ? num(s.counted.score) : '')], ['Out of', s => (s.counted ? num(s.counted.total) : '')],
      ['Percent', s => (s.counted ? num(s.counted.percent) : '')], ['Points', s => (s.counted ? s.counted.points ?? '' : '')], ['Time spent (m:ss)', s => (s.total_time_sec ? mmss(s.total_time_sec) : '')],
    ];
    await writeBook(`Combined results ${QZ.today()}`, [
      ['Summary', table(columns, rows), [12, 8, 28, 14, 8, 8, ...quizzes.map(() => 18), 13, 10, 16]],
      ...quizzes.map(q => [q.title, table(each, [...q.students].sort(byRank)), [6, 8, 28, 8, 8, 18, 6, 8, 8, 8, 8, 14]]),
    ]);
  }

  QZ.results = { open, exportCombined };
})();
