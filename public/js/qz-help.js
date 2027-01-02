// Gyany Help Chat, Admin side: every person's chat history, all questions, the saved (learned) answers,
// related-question links, the help topics the chat may use, and its limits.
// API: app/api/help-admin/route.js (Admin role only). Chat window for everyone: public/js/gyany.js.
(function () {
  'use strict';
  const QZ = (window.QZ = window.QZ || {});
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t) => (typeof showToast === 'function' ? showToast(esc(m), t || 'success') : console.log(m));
  const SOURCE = {
    suggestion: ['Idea', 'bg-violet-50 text-violet-700'], faq: ['Saved answer', 'bg-emerald-50 text-emerald-700'], ai: ['AI', 'bg-indigo-50 text-indigo-700'], general: ['Web answer', 'bg-cyan-50 text-cyan-800'], topic: ['Help topic', 'bg-sky-50 text-sky-700'], result: ['Result', 'bg-teal-50 text-teal-700'],
    chat: ['Small talk', 'bg-slate-100 text-slate-600'], unknown: ['Not answered', 'bg-amber-50 text-amber-800'], refused: ['Not allowed', 'bg-rose-50 text-rose-700'], limit: ['Too many', 'bg-slate-100 text-slate-600'], error: ['Error', 'bg-slate-100 text-slate-600'],
  };
  const STATUS = { auto: ['Learned', 'bg-sky-50 text-sky-700'], approved: ['Approved', 'bg-emerald-50 text-emerald-700'], blocked: ['Blocked', 'bg-rose-50 text-rose-700'] };
  const PORTAL = { teachers: 'Staff portal', students: 'Student portal', both: 'Both portals' };
  const srcOf = r => (r.source === 'ai' && r.ai_model === 'gemini-flash' ? ['AI (Gemini)', 'bg-indigo-50 text-indigo-700'] : r.source === 'ai' && r.ai_model === 'claude-haiku' ? ['AI (Haiku)', 'bg-indigo-50 text-indigo-700'] : (SOURCE[r.source] || ['Other', 'bg-slate-100 text-slate-600']));
  const badge = ([label, cls]) => `<span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${cls}">${esc(label)}</span>`;
  const when = iso => { try { return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } };
  const rate = r => (r === 1 ? '<span title="Helpful">👍</span>' : r === -1 ? '<span title="Not helpful">👎</span>' : '');
  const FB = { solved: 'Solved', unclear: 'Still not clear', mismatch: 'Screen looks different', steps: 'Needs more steps', wrong: 'Did not answer' };
  const ticked = r => String(r.feedback || '').split(',').filter(k => FB[k] && k !== 'solved').map(k => `<span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-50 text-rose-700 normal-case mr-1 mt-1">${FB[k]}</span>`).join('');
  const BTN = 'px-3 py-1.5 rounded-xl text-xs font-black border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 min-h-[36px]';
  const BTN_P = 'px-3 py-1.5 rounded-xl text-xs font-black bg-indigo-600 text-white hover:bg-indigo-700 min-h-[36px]';
  const INPUT = 'w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800 bg-white';

  let host = null;
  const S = { tab: 'overview', stats: null, people: [], peopleQ: '', peoplePortal: '', log: [], logMore: false, logFilter: 'unknown', logQ: '', logPortal: '',
    faq: [], faqFilter: 'all', faqQ: '', kb: [], rules: null, busy: false };

  async function api(action, payload) {
    const res = await fetch('/api/help-admin', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, payload: payload || {}, user_id: (window.APP_USER && window.APP_USER.user_id) || '' }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.result === 'error') throw new Error(j.message || 'Something went wrong.');
    return j;
  }
  const fail = e => toast(e.message || 'Something went wrong.', 'error');
  // Every list that shows a question can open the whole conversation it belongs to.
  const readBtn = r => `<button type="button" class="${BTN} whitespace-nowrap" data-read="${esc(r.asker)}" data-at="${esc(r.id || '')}">Read full chat</button>`;
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-read]');
    if (b && host && host.contains(b)) openChat(b.dataset.read, b.dataset.at);
  });

  // ── small modal ────────────────────────────────────────────────────────────
  function modal(title, inner, wide) {
    const m = document.createElement('div');
    m.className = 'fixed inset-0 z-[10050] flex items-end md:items-center justify-center bg-slate-900/50 p-0 md:p-4';
    m.innerHTML = `<div role="dialog" aria-label="${esc(title)}" class="bg-white w-full ${wide ? 'md:max-w-3xl' : 'md:max-w-xl'} max-h-[92dvh] overflow-y-auto rounded-t-3xl md:rounded-3xl shadow-2xl">
      <div class="sticky top-0 bg-white flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100 z-10"><b class="text-sm font-black text-slate-800">${esc(title)}</b>
      <button type="button" data-x class="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 font-black" aria-label="Close">✕</button></div><div class="p-4" data-body>${inner}</div></div>`;
    document.body.appendChild(m);
    const close = () => m.remove();
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-x]')) close(); });
    return { el: m, body: m.querySelector('[data-body]'), close };
  }

  // ── pages ──────────────────────────────────────────────────────────────────
  // [key, label, adminOnly]. The side menu groups them; on a phone the same list is one scrolling strip.
  const GROUPS = [
    ['Questions', [['overview', 'Overview'], ['toanswer', 'To answer'], ['people', 'History by person'], ['questions', 'All questions'], ['suggestions', 'Ideas to improve']]],
    ['AI', [['aisettings', 'AI settings', 1], ['menus', 'Menu access', 1], ['limits', 'Chat limits', 1], ['aiusers', 'AI by person', 1]]],
    ['Content', [['answers', 'Saved answers'], ['topics', 'Help topics', 1]]],
    ['Access', [['access', 'Who can open this', 1]]],
  ];
  const ICON = { overview: '▦', toanswer: '❓', people: '👥', questions: '💬', suggestions: '💡', aisettings: '✨', menus: '🧭', limits: '⏱', aiusers: '🧑', answers: '✅', topics: '📘', access: '🔑' };
  // A tab an Admin gave this person by name, through School/College Setup.
  const given = tab => !!(window.CCPCSetup && window.CCPCSetup.givenTab && window.CCPCSetup.givenTab(tab));
  const visibleGroups = () => GROUPS.map(([g, items]) => [g, items.filter(t => S.admin || !t[2] || given(t[0]))]).filter(([, items]) => items.length);

  function shell() {
    const badge = k => (k === 'toanswer' && S.stats && S.stats.unknown ? `<span class="ml-auto min-w-[20px] text-center px-1.5 rounded-full text-[10px] font-black bg-amber-500 text-white">${S.stats.unknown}</span>` : '');
    const side = visibleGroups().map(([g, items]) => `<div class="mb-3"><div class="px-3 mb-1 text-[10px] font-black uppercase tracking-widest text-slate-400">${g}</div>${items.map(([k, l]) =>
      `<button type="button" role="tab" data-tab="${k}" aria-selected="${S.tab === k}" class="w-full flex items-center gap-2.5 text-left px-3 py-2 rounded-xl text-[13px] font-black min-h-[40px] ${S.tab === k ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}"><span aria-hidden="true" class="w-5 text-center">${ICON[k]}</span><span>${l}</span>${badge(k)}</button>`).join('')}</div>`).join('');
    const strip = visibleGroups().flatMap(([, items]) => items).map(([k, l]) =>
      `<button type="button" role="tab" data-tab="${k}" aria-selected="${S.tab === k}" class="shrink-0 px-3.5 py-2 rounded-xl text-xs font-black whitespace-nowrap min-h-[40px] ${S.tab === k ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-600'}">${l}${S.stats && k === 'toanswer' && S.stats.unknown ? ` (${S.stats.unknown})` : ''}</button>`).join('');
    host.innerHTML = `<div class="max-w-7xl mx-auto md:grid md:grid-cols-[230px_1fr] md:gap-6">
      <nav class="max-md:hidden self-start sticky top-2 rounded-2xl border border-slate-200 bg-white p-2" role="tablist" aria-label="AI and Gyany">${side}</nav>
      <div class="md:hidden flex gap-1.5 overflow-x-auto pb-2 mb-3" role="tablist" aria-label="AI and Gyany">${strip}</div>
      <div class="min-w-0" data-page></div></div>`;
    host.onclick = e => { const b = e.target.closest('[data-tab]'); if (b) go(b.dataset.tab); };
  }
  const page = () => host.querySelector('[data-page]');
  const loading = () => { page().innerHTML = '<div class="py-12 text-center text-xs font-black uppercase tracking-widest text-slate-400">Loading…</div>'; };

  async function go(tab) {
    if (!S.admin && !given(tab) && GROUPS.every(([, it]) => it.every(t => t[0] !== tab || t[2]))) tab = 'overview';
    S.tab = tab; shell(); loading();
    try {
      if (tab === 'overview') { S.stats = await api('stats'); shell(); drawOverview(); }
      else if (tab === 'suggestions') { await loadSuggestions(); }
      else if (tab === 'people') { await loadPeople(); }
      else if (tab === 'aiusers') { await loadAiUsers(); }
      else if (tab === 'toanswer') { S.logFilter = 'unknown'; await loadLog(true); }
      else if (tab === 'questions') { if (S.logFilter === 'unknown') S.logFilter = 'all'; await loadLog(true); }
      else if (tab === 'aisettings') { drawAiSettings(); }
      else if (tab === 'menus') { await loadMenus(); }
      else if (tab === 'access') { S.access = await api('access_get'); drawAccess(); }
      else if (tab === 'answers') { await loadFaq(); }
      else if (tab === 'topics') { S.kb = (await api('kb_list')).items; drawTopics(); }
      else if (tab === 'limits') { S.rules = (await api('settings_get')).rules; drawSettings(); }
    } catch (e) { if (host.isConnected) page().innerHTML = `<div class="py-12 text-center text-sm font-bold text-red-600">${esc(e.message)}</div>`; }
  }

  // Overview
  function drawOverview() {
    const s = S.stats;
    // Each number opens the list behind it. `to` is a page, or a page:filter.
    const card = (to, n, label, hint, tone) => `<button type="button" data-go="${to}" class="group flex flex-col text-left rounded-2xl border border-slate-200 bg-white p-4 cursor-pointer transition-all hover:border-indigo-300 hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      <span class="flex items-start justify-between w-full"><span class="text-2xl font-black ${tone || 'text-slate-800'}" style="font-variant-numeric:tabular-nums">${n}</span><span aria-hidden="true" class="text-lg leading-none text-slate-300 transition-colors group-hover:text-indigo-500">›</span></span>
      <span class="text-xs font-black text-slate-700 mt-1">${label}</span><span class="text-[11px] font-semibold text-slate-400 mt-0.5">${hint}</span></button>`;
    const total = s.questions || 0, free = s.from_saved + s.from_topic;
    const ai = s.ai_status;
    const warn = ai && ai.ok === false ? `<div role="alert" class="rounded-2xl border border-rose-200 bg-rose-50 p-4 mb-4"><b class="text-sm font-black text-rose-800">The AI is not answering right now</b><p class="text-xs font-semibold text-rose-700 mt-1">${esc(ai.error || '')} (${when(ai.at)}).${/api[- ]?key|authentication|401/i.test(ai.error || '') ? ' The saved Claude key is not accepted. Open "AI settings" in the menu on the left and save a working key for Claude Haiku or Gemini Flash (a Gemini key is free to create at Google AI Studio). This also fixes the lesson plan AI draft.' : ''} Until then Gyany only uses saved answers and help topics.</p></div>` : '';
    page().innerHTML = `${warn}${ai && ai.off ? '<div class="rounded-2xl border border-slate-200 bg-slate-50 p-3 mb-4 text-xs font-bold text-slate-600">AI is switched off for the help chat. Gyany answers from saved answers and help topics only. Change this under "AI settings".</div>' : ''}<p class="text-xs font-bold text-slate-500 mb-3">Gyany, the last ${s.days} days. Every question and answer is kept, and you can read each person's whole chat under "History by person".</p>
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
        ${card('questions:all', total, 'Questions asked', 'All people, both portals')}
        ${card('questions:faq', s.from_saved, 'Answered from saved answers', total ? Math.round(100 * free / total) + '% needed no AI' : 'No AI cost', 'text-emerald-700')}
        ${card('questions:ai', s.from_ai, 'Answered by AI', 'New questions Gyany learned', 'text-indigo-700')}
        ${card('toanswer', s.unknown, 'Waiting for your answer', 'Gyany did not know these', s.unknown ? 'text-amber-700' : 'text-slate-800')}
        ${card('suggestions', s.suggestions, 'New ideas to improve', 'Suggestions and complaints from people', s.suggestions ? 'text-violet-700' : 'text-slate-800')}
        ${card('questions:helpful', s.helpful, 'Thumbs up', 'People who said it helped', 'text-emerald-700')}
        ${card('questions:unhelpful', s.not_helpful, 'Thumbs down', 'Check these answers', s.not_helpful ? 'text-rose-700' : 'text-slate-800')}
        ${card('answers:all', s.saved_answers, 'Saved answers', `${s.approved} approved by you · ${s.blocked} blocked`)}
        ${card('answers:all', s.served_without_ai, 'Free answers given', 'Saved answers shown instead of AI')}
      </div>
      <div class="mt-4 flex flex-wrap gap-2"><button type="button" class="${BTN_P}" data-go="toanswer">Answer waiting questions</button><button type="button" class="${BTN}" data-go="suggestions">Read the ideas</button><button type="button" class="${BTN}" data-go="people">Read people's chats</button><button type="button" class="${BTN}" data-go="answers">Review saved answers</button></div>`;
    page().onclick = e => {
      const b = e.target.closest('[data-go]'); if (!b) return;
      const [to, f] = b.dataset.go.split(':');
      if (to === 'questions') { S.logFilter = f || 'all'; S.logQ = ''; S.logPortal = ''; }
      else if (to === 'answers' && f) { S.faqFilter = f; S.faqQ = ''; }
      else if (to === 'suggestions') S.sugStatus = 'new';
      go(to);
    };
  }

  // Ideas to improve
  S.sugStatus = 'new'; S.sug = []; S.advice = null;
  async function loadSuggestions() {
    const [l, a] = await Promise.all([api('suggestion_list', { status: S.sugStatus }), api('advice_get')]);
    S.sug = l.items; S.advice = a.advice; drawSuggestions();
  }
  function drawSuggestions() {
    const F = [['new', 'New'], ['done', 'Done'], ['dismissed', 'Dismissed'], ['all', 'All']];
    const who = r => `<b class="text-slate-800">${esc(r.name || 'Unknown name')}</b> <span class="text-[11px] font-bold text-slate-400">${esc(r.role_label || '')} · ID ${esc(r.user_id)}</span>`;
    const ctl = r => `<div class="flex flex-wrap gap-1.5">${r.suggestion_status !== 'done' ? `<button type="button" class="${BTN}" data-st="done" data-id="${r.id}">Mark done</button>` : ''}${r.suggestion_status !== 'dismissed' ? `<button type="button" class="${BTN}" data-st="dismissed" data-id="${r.id}">Dismiss</button>` : ''}${r.suggestion_status !== 'new' ? `<button type="button" class="${BTN}" data-st="new" data-id="${r.id}">Reopen</button>` : ''}</div>`;
    const tone = { new: 'bg-violet-50 text-violet-700', done: 'bg-emerald-50 text-emerald-700', dismissed: 'bg-slate-100 text-slate-500' };
    const rows = S.sug, adv = S.advice;
    page().innerHTML = `<div class="rounded-2xl border border-violet-200 bg-violet-50/50 p-4 mb-4">
        <div class="flex flex-wrap items-center justify-between gap-2"><b class="text-sm font-black text-violet-900">What to improve: a summary</b><button type="button" class="${BTN_P}" data-advice>${adv ? 'Write a new summary' : 'Write a summary'}</button></div>
        ${adv ? `<p class="text-[11px] font-bold text-violet-700/70 mt-1">Written ${when(adv.at)} from ${adv.counts.suggestions} ideas, ${adv.counts.unknown} unanswered questions and ${adv.counts.disliked} thumbs-down answers.</p><div class="text-sm text-slate-700 mt-2 whitespace-pre-wrap break-words">${esc(adv.text)}</div>`
          : '<p class="text-sm font-semibold text-slate-500 mt-1">Press the button and the AI reads what people suggested, what Gyany could not answer and what got a thumbs down, then lists what to improve first.</p>'}</div>
      <div class="flex gap-1.5 overflow-x-auto pb-2">${F.map(([k, l]) => `<button type="button" data-f="${k}" class="shrink-0 px-3 py-1.5 rounded-full text-xs font-black min-h-[36px] ${S.sugStatus === k ? 'bg-slate-800 text-white' : 'bg-white border border-slate-200 text-slate-600'}">${l}</button>`).join('')}</div>
      ${rows.length ? `<div class="max-md:hidden rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 mt-2">${rows.map(r => `<div class="p-4 grid grid-cols-[1fr_auto] gap-4"><div class="min-w-0">
          <div class="flex items-center gap-2 mb-1"><span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${tone[r.suggestion_status] || tone.new}">${esc(r.suggestion_status === 'done' ? 'Done' : r.suggestion_status === 'dismissed' ? 'Dismissed' : 'New')}</span><span class="text-[11px] font-bold text-slate-400">${when(r.at)}</span></div>
          <div class="font-black text-slate-800 break-words">${esc(r.suggestion)}</div>${r.suggestion !== r.question ? `<div class="text-xs text-slate-500 mt-1 break-words">They wrote: ${esc(r.question)}</div>` : ''}<div class="mt-1 text-xs">${who(r)}</div></div><div class="self-start flex flex-col items-end gap-1.5">${readBtn(r)}${ctl(r)}</div></div>`).join('')}</div>
        <div class="md:hidden space-y-2 mt-2">${rows.map(r => `<div class="rounded-2xl border border-slate-200 bg-white p-3"><div class="flex items-center justify-between gap-2"><span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${tone[r.suggestion_status] || tone.new}">${esc(r.suggestion_status === 'done' ? 'Done' : r.suggestion_status === 'dismissed' ? 'Dismissed' : 'New')}</span><span class="text-[11px] font-bold text-slate-400">${when(r.at)}</span></div>
          <div class="font-black text-slate-800 text-sm mt-1.5 break-words">${esc(r.suggestion)}</div>${r.suggestion !== r.question ? `<div class="text-xs text-slate-500 mt-1 break-words">They wrote: ${esc(r.question)}</div>` : ''}<div class="mt-1 text-xs">${who(r)}</div><div class="mt-2 flex flex-wrap gap-1.5">${readBtn(r)}${ctl(r)}</div></div>`).join('')}</div>`
        : '<div class="py-12 text-center text-sm font-bold text-slate-400">No ideas here yet. When someone suggests something to Gyany, it appears here.</div>'}`;
    page().querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { S.sugStatus = b.dataset.f; loadSuggestions().catch(fail); }));
    page().onclick = async e => {
      const st = e.target.closest('[data-st]'), ad = e.target.closest('[data-advice]');
      try {
        if (st) { await api('suggestion_status', { id: st.dataset.id, status: st.dataset.st }); loadSuggestions().catch(fail); }
        else if (ad) { ad.disabled = true; ad.textContent = 'Writing…'; S.advice = (await api('advice_run')).advice; drawSuggestions(); }
      } catch (err) { fail(err); drawSuggestions(); }
    };
  }

  // AI by person: who uses the AI, and the personal rules an Admin set
  S.aiPeople = [];
  async function loadAiUsers() { S.aiPeople = (await api('ai_user_list')).items; drawAiUsers(); }
  function ruleBadges(r) {
    if (!r) return '<span class="text-[11px] font-bold text-slate-300">Default limits</span>';
    const b = [];
    if (r.chat_ai_blocked) b.push(['Chat AI blocked', 'bg-rose-50 text-rose-700']);
    if (r.chat_per_hour != null) b.push([`${r.chat_per_hour} questions/hour`, 'bg-sky-50 text-sky-700']);
    if (r.lesson_blocked) b.push(['Lesson AI blocked', 'bg-rose-50 text-rose-700']);
    if (r.lesson_per_day != null) b.push([`${r.lesson_per_day} lesson drafts/day`, 'bg-sky-50 text-sky-700']);
    if (r.note) b.push([r.note, 'bg-slate-100 text-slate-600']);
    return b.map(badge).join(' ');
  }
  function drawAiUsers() {
    const rows = S.aiPeople;
    const who = u => `<b class="text-slate-800">${esc(u.name || 'Unknown name')}</b><div class="text-[11px] font-bold text-slate-400">${u.asker.startsWith('t:') ? 'Staff' : 'Student'} · ID ${esc(u.user_id)}${u.detail ? ' · ' + esc(u.detail) : ''}</div>`;
    page().innerHTML = `<p class="text-[11px] font-bold text-slate-400 mb-3">Block the AI for one person, or give them their own limit. Blocked people can still use saved answers and help topics. Shown here: people with personal rules, and the heaviest AI users of the last 30 days.</p>
      <div class="relative mb-4 max-w-md"><label class="text-xs font-black text-slate-600" for="gh-find">Find any staff member or student</label><input id="gh-find" class="${INPUT} mt-1" placeholder="Type a name or ID…" autocomplete="off"><div data-found class="mt-1 rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 hidden"></div></div>
      ${rows.length ? `<div class="max-md:hidden rounded-2xl border border-slate-200 bg-white overflow-hidden"><table class="w-full text-sm"><thead class="bg-slate-50 text-[10px] font-black uppercase tracking-widest text-slate-400"><tr><th class="text-left px-4 py-2.5">Person</th><th class="text-right px-3">AI chat answers</th><th class="text-right px-3">Lesson drafts</th><th class="text-left px-3">Personal rules</th><th></th></tr></thead><tbody class="divide-y divide-slate-100">
        ${rows.map(u => `<tr><td class="px-4 py-2.5">${who(u)}</td><td class="px-3 text-right font-black">${u.chat_ai}</td><td class="px-3 text-right font-black">${u.lesson}</td><td class="px-3">${ruleBadges(u.rule)}</td><td class="px-3 text-right whitespace-nowrap">${u.chat_questions ? readBtn({ asker: u.asker }) + ' ' : ''}<button type="button" class="${BTN}" data-limit="${esc(u.asker)}">Set limits</button></td></tr>`).join('')}</tbody></table></div>
        <div class="md:hidden space-y-2">${rows.map(u => `<div class="rounded-2xl border border-slate-200 bg-white p-3"><div class="flex items-start justify-between gap-2"><div class="min-w-0">${who(u)}</div><button type="button" class="${BTN} shrink-0" data-limit="${esc(u.asker)}">Set limits</button></div>
        <div class="flex gap-4 mt-2 text-xs font-bold text-slate-500"><span>${u.chat_ai} AI chat answers</span><span>${u.lesson} lesson drafts</span></div><div class="mt-1.5 flex flex-wrap gap-1">${ruleBadges(u.rule)}</div>${u.chat_questions ? `<div class="mt-2">${readBtn({ asker: u.asker })}</div>` : ''}</div>`).join('')}</div>`
        : '<div class="py-10 text-center text-sm font-bold text-slate-400">No AI use yet, and no personal rules.</div>'}`;
    page().querySelectorAll('[data-limit]').forEach(b => b.addEventListener('click', () => limitsDialog(b.dataset.limit)));
    const find = page().querySelector('#gh-find'), box = page().querySelector('[data-found]'); let t;
    find.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        if (find.value.trim().length < 2) { box.classList.add('hidden'); return; }
        try {
          const r = await api('person_search', { q: find.value });
          box.innerHTML = r.items.map(p => `<button type="button" class="block w-full text-left px-3 py-2 hover:bg-slate-50 min-h-[40px]" data-pick="${esc(p.asker)}"><b class="text-sm text-slate-800">${esc(p.name || p.user_id)}</b> <span class="text-[11px] font-bold text-slate-400">${esc(p.detail)} · ID ${esc(p.user_id)}</span></button>`).join('') || '<div class="px-3 py-2 text-sm font-bold text-slate-400">No one found.</div>';
          box.classList.remove('hidden');
          box.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => { box.classList.add('hidden'); limitsDialog(b.dataset.pick); }));
        } catch (e) { fail(e); }
      }, 300);
    });
  }
  async function limitsDialog(asker) {
    try {
      const r = await api('ai_rule_get', { asker });
      const p = r.person, rule = r.rule || {}, staff = asker.startsWith('t:'), u = r.usage, d = r.defaults;
      const m = modal(`AI limits · ${p.name || 'Unknown name'}`, `
        <p class="text-xs font-bold text-slate-400 mb-3">${staff ? 'Staff' : 'Student'} · ID ${esc(p.user_id)}${p.detail ? ' · ' + esc(p.detail) : ''}<br>Last 30 days: ${u.chat_questions} chat questions (${u.chat_ai} answered by AI)${staff ? `, ${u.lesson} lesson drafts` : ''}.</p>
        <div class="space-y-4">
          <div class="rounded-2xl border border-slate-200 p-3"><b class="text-sm font-black text-slate-800">Help chat (Gyany)</b>
            <label class="flex items-center gap-2 mt-2 text-sm font-bold text-slate-700"><input type="checkbox" id="gl-cb" ${rule.chat_ai_blocked ? 'checked' : ''}> Block AI answers for this person (saved answers and help topics still work)</label>
            <label class="block mt-3 text-xs font-black text-slate-600" for="gl-ch">Questions per hour (empty = everyone's limit, now ${d.chat_per_hour})</label><input id="gl-ch" type="number" min="0" max="500" class="${INPUT} mt-1 md:max-w-[10rem]" value="${rule.chat_per_hour == null ? '' : esc(rule.chat_per_hour)}"></div>
          ${staff ? `<div class="rounded-2xl border border-slate-200 p-3"><b class="text-sm font-black text-slate-800">Lesson plan AI draft</b>
            <label class="flex items-center gap-2 mt-2 text-sm font-bold text-slate-700"><input type="checkbox" id="gl-lb" ${rule.lesson_blocked ? 'checked' : ''}> Block AI lesson drafts for this person</label>
            <label class="block mt-3 text-xs font-black text-slate-600" for="gl-ld">Drafts per day (empty = everyone's limit, now ${d.lesson_per_day})</label><input id="gl-ld" type="number" min="0" max="500" class="${INPUT} mt-1 md:max-w-[10rem]" value="${rule.lesson_per_day == null ? '' : esc(rule.lesson_per_day)}"></div>` : ''}
          <div><label class="text-xs font-black text-slate-600" for="gl-note">Note for admins (optional)</label><input id="gl-note" maxlength="200" class="${INPUT} mt-1" value="${esc(rule.note || '')}"></div>
        </div>
        <div class="flex justify-end gap-2 mt-4"><button type="button" class="${BTN}" data-x>Cancel</button><button type="button" class="${BTN_P}" data-save>Save</button></div>`);
      const val = id => { const el = m.body.querySelector('#' + id); return el ? el.value : ''; };
      m.body.querySelector('[data-save]').addEventListener('click', async () => {
        try {
          const res = await api('ai_rule_save', { asker, chat_ai_blocked: m.body.querySelector('#gl-cb').checked, chat_per_hour: val('gl-ch'), lesson_blocked: staff && m.body.querySelector('#gl-lb').checked, lesson_per_day: val('gl-ld'), note: val('gl-note') });
          toast(res.removed ? 'Back to the default limits.' : 'Saved.'); m.close();
          if (S.tab === 'aiusers') loadAiUsers().catch(fail);
        } catch (e) { fail(e); }
      });
    } catch (e) { fail(e); }
  }

  // People and history
  async function loadPeople() {
    const r = await api('user_list', { search: S.peopleQ, portal: S.peoplePortal });
    S.people = r.items; drawPeople(r.total);
  }
  function drawPeople(total) {
    const rows = S.people;
    const desktop = rows.length ? `<div class="max-md:hidden rounded-2xl border border-slate-200 bg-white overflow-hidden"><table class="w-full text-sm"><thead class="bg-slate-50 text-[10px] font-black uppercase tracking-widest text-slate-400"><tr>
      <th class="text-left px-4 py-2.5">Person</th><th class="text-left px-3">Portal</th><th class="text-right px-3">Questions</th><th class="text-right px-3">Not answered</th><th class="text-right px-3">👎</th><th class="text-left px-3">Last asked</th><th></th></tr></thead><tbody class="divide-y divide-slate-100">
      ${rows.map(u => `<tr><td class="px-4 py-2.5"><b class="text-slate-800">${esc(u.name || 'Unknown name')}</b><div class="text-[11px] font-bold text-slate-400">ID ${esc(u.user_id)}${u.detail ? ' · ' + esc(u.detail) : ''}</div></td>
      <td class="px-3 text-xs font-bold text-slate-600">${esc(u.role_label || '')}</td><td class="px-3 text-right font-black">${u.count}</td><td class="px-3 text-right font-black ${u.unknown ? 'text-amber-700' : 'text-slate-300'}">${u.unknown}</td><td class="px-3 text-right font-black ${u.not_helpful ? 'text-rose-700' : 'text-slate-300'}">${u.not_helpful}</td>
      <td class="px-3 text-xs font-bold text-slate-500">${when(u.last_at)}</td><td class="px-3 text-right whitespace-nowrap"><button type="button" class="${BTN}" data-chat="${esc(u.asker)}">Read chat</button> <button type="button" class="${BTN}" data-limit="${esc(u.asker)}">AI limits</button></td></tr>`).join('')}</tbody></table></div>` : '';
    const mobile = rows.length ? `<div class="md:hidden space-y-2">${rows.map(u => `<div class="rounded-2xl border border-slate-200 bg-white p-3">
      <div class="flex items-start justify-between gap-2"><div class="min-w-0"><b class="text-slate-800 text-sm">${esc(u.name || 'Unknown name')}</b><div class="text-[11px] font-bold text-slate-400">${esc(u.role_label || '')} · ID ${esc(u.user_id)}${u.detail ? '<br>' + esc(u.detail) : ''}</div></div>
      <div class="flex flex-col gap-1.5 shrink-0"><button type="button" class="${BTN}" data-chat="${esc(u.asker)}">Read chat</button><button type="button" class="${BTN}" data-limit="${esc(u.asker)}">AI limits</button></div></div>
      <div class="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs font-bold text-slate-500"><span>${u.count} questions</span>${u.unknown ? `<span class="text-amber-700">${u.unknown} not answered</span>` : ''}${u.not_helpful ? `<span class="text-rose-700">${u.not_helpful} 👎</span>` : ''}<span>${when(u.last_at)}</span></div></div>`).join('')}</div>` : '';
    page().innerHTML = `<div class="flex flex-wrap gap-2 mb-3"><input data-q class="${INPUT} md:max-w-xs" placeholder="Search name, ID, class…" value="${esc(S.peopleQ)}" aria-label="Search people">
      <select data-portal class="${INPUT} md:max-w-[11rem]" aria-label="Portal"><option value="">Both portals</option><option value="teachers"${S.peoplePortal === 'teachers' ? ' selected' : ''}>Staff portal</option><option value="students"${S.peoplePortal === 'students' ? ' selected' : ''}>Student portal</option></select></div>
      <p class="text-[11px] font-bold text-slate-400 mb-2">${total} ${total === 1 ? 'person' : 'people'} asked Gyany.</p>
      ${desktop}${mobile}${rows.length ? '' : '<div class="py-12 text-center text-sm font-bold text-slate-400">No one has asked yet.</div>'}`;
    const q = page().querySelector('[data-q]'); let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { S.peopleQ = q.value; loadPeople().catch(fail); }, 300); });
    page().querySelector('[data-portal]').addEventListener('change', e => { S.peoplePortal = e.target.value; loadPeople().catch(fail); });
    page().querySelectorAll('[data-chat]').forEach(b => b.addEventListener('click', () => openChat(b.dataset.chat)));
    page().querySelectorAll('[data-limit]').forEach(b => b.addEventListener('click', () => limitsDialog(b.dataset.limit)));
  }
  async function openChat(asker, at) {
    try {
      const r = await api('user_chat', { asker });
      const p = r.person;
      const m = modal(`${p.name || 'Unknown name'} · ID ${p.user_id}`, `<p class="text-[11px] font-bold text-slate-400 mb-3">${esc(p.detail || '')}${p.detail ? ' · ' : ''}${r.items.length} questions. Lines marked "cleared" were removed from the person's own screen only.</p>
        <div class="space-y-3">${r.items.map(h => `<div data-line="${esc(h.id)}" class="rounded-2xl ${at && String(h.id) === String(at) ? 'ring-2 ring-amber-400 ring-offset-2' : ''}">
          <div class="flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1"><span>${when(h.at)}</span>${badge(srcOf(h))}${rate(h.rating)}${ticked(h)}${h.user_cleared ? '<span class="text-slate-400">cleared by person</span>' : ''}</div>
          <div class="rounded-2xl rounded-tl-md bg-blue-600 text-white px-3 py-2 text-sm font-semibold whitespace-pre-wrap break-words">${esc(h.question)}</div>
          <div class="rounded-2xl rounded-tl-md bg-slate-100 text-slate-700 px-3 py-2 text-sm mt-1 whitespace-pre-wrap break-words">${esc(h.answer || '')}</div></div>`).join('') || '<p class="text-sm font-bold text-slate-400">No questions.</p>'}</div>`, true);
      // open on the message that was clicked, otherwise on the newest one
      const line = (at && m.body.querySelector('[data-line="' + String(at).replace(/\D/g, '') + '"]')) || m.body.querySelector('[data-line]:last-child');
      if (line) line.scrollIntoView({ block: at ? 'center' : 'end' });
    } catch (e) { fail(e); }
  }

  // All questions
  async function loadLog(reset) {
    const r = await api('log_list', { filter: S.logFilter, search: S.logQ, portal: S.logPortal, offset: reset ? 0 : S.log.length, limit: 40 });
    S.log = reset ? r.items : S.log.concat(r.items); S.logMore = r.more; drawLog();
  }
  function drawLog() {
    const F = [['unknown', 'Waiting for an answer'], ['all', 'All'], ['helpful', 'Thumbs up'], ['unhelpful', 'Thumbs down'], ['ai', 'AI answers'], ['general', 'Web answers'], ['faq', 'Saved answers'], ['refused', 'Not allowed']];
    const who = r => `<b class="text-slate-800">${esc(r.name || 'Unknown name')}</b> <span class="text-[11px] font-bold text-slate-400">${esc(r.role_label || '')} · ID ${esc(r.user_id)}</span>`;
    const act = r => `<span class="flex flex-wrap gap-1.5 md:flex-col md:items-end">${readBtn(r)}${r.source === 'unknown' && !r.resolved ? `<button type="button" class="${BTN_P}" data-answer="${r.id}">Write answer</button>` : ''}</span>`;
    const rows = S.log;
    const chips = S.tab === 'toanswer' ? '<p class="text-xs font-bold text-slate-500 mb-2">Gyany could not answer these. Write the answer once and Gyany will use it for everyone who asks again. Use "Not needed" for questions that need no answer.</p>'
      : `<div class="flex gap-1.5 overflow-x-auto pb-2">${F.map(([k, l]) => `<button type="button" data-f="${k}" class="shrink-0 px-3 py-1.5 rounded-full text-xs font-black min-h-[36px] ${S.logFilter === k ? 'bg-slate-800 text-white' : 'bg-white border border-slate-200 text-slate-600'}">${l}</button>`).join('')}</div>`;
    page().innerHTML = `${chips}
      <div class="flex flex-wrap gap-2 my-2"><input data-q class="${INPUT} md:max-w-xs" placeholder="Search the questions…" value="${esc(S.logQ)}" aria-label="Search questions">
      <select data-portal class="${INPUT} md:max-w-[11rem]" aria-label="Portal"><option value="">Both portals</option><option value="teachers"${S.logPortal === 'teachers' ? ' selected' : ''}>Staff portal</option><option value="students"${S.logPortal === 'students' ? ' selected' : ''}>Student portal</option></select></div>
      ${rows.length ? `<div class="max-md:hidden rounded-2xl border border-slate-200 bg-white overflow-hidden"><table class="w-full text-sm"><thead class="bg-slate-50 text-[10px] font-black uppercase tracking-widest text-slate-400"><tr><th class="text-left px-4 py-2.5 w-32">When</th><th class="text-left px-3">Person</th><th class="text-left px-3">Question and answer</th><th class="text-left px-3">How</th><th></th></tr></thead><tbody class="divide-y divide-slate-100">
      ${rows.map(r => `<tr class="align-top"><td class="px-4 py-2.5 text-xs font-bold text-slate-500">${when(r.at)}</td><td class="px-3 py-2.5">${who(r)}</td>
      <td class="px-3 py-2.5 max-w-md"><div class="font-bold text-slate-800 break-words">${esc(r.question)}</div><div class="text-xs text-slate-500 mt-1 line-clamp-3 break-words">${esc(r.answer || '')}</div></td>
      <td class="px-3 py-2.5 whitespace-nowrap">${badge(srcOf(r))} ${rate(r.rating)}<div class="whitespace-normal">${ticked(r)}</div>${r.resolved ? '<div class="text-[10px] font-black text-emerald-600 mt-1">ANSWERED</div>' : ''}</td><td class="px-3 py-2.5 text-right">${act(r)}</td></tr>`).join('')}</tbody></table></div>
      <div class="md:hidden space-y-2">${rows.map(r => `<div class="rounded-2xl border border-slate-200 bg-white p-3"><div class="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-400"><span>${when(r.at)}</span><span>${badge(srcOf(r))} ${rate(r.rating)}</span></div>${ticked(r) ? `<div>${ticked(r)}</div>` : ''}
      <div class="mt-1 text-xs">${who(r)}</div><div class="font-bold text-slate-800 text-sm mt-1.5 break-words">${esc(r.question)}</div><div class="text-xs text-slate-500 mt-1 line-clamp-3 break-words">${esc(r.answer || '')}</div>${act(r) ? `<div class="mt-2">${act(r)}</div>` : ''}</div>`).join('')}</div>`
      : '<div class="py-12 text-center text-sm font-bold text-slate-400">Nothing here.</div>'}
      ${S.logMore ? `<div class="text-center mt-3"><button type="button" class="${BTN}" data-more>Show more</button></div>` : ''}`;
    page().querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { S.logFilter = b.dataset.f; loadLog(true).catch(fail); }));
    const q = page().querySelector('[data-q]'); let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { S.logQ = q.value; loadLog(true).catch(fail); }, 300); });
    page().querySelector('[data-portal]').addEventListener('change', e => { S.logPortal = e.target.value; loadLog(true).catch(fail); });
    const more = page().querySelector('[data-more]'); if (more) more.addEventListener('click', () => loadLog(false).catch(fail));
    page().querySelectorAll('[data-answer]').forEach(b => b.addEventListener('click', () => answerDialog(S.log.find(r => String(r.id) === b.dataset.answer))));
  }
  function answerDialog(r) {
    if (!r) return;
    const m = modal('Write the answer', `<p class="text-xs font-bold text-slate-400 mb-1">The question</p><p class="font-bold text-slate-800 mb-3 break-words">${esc(r.question)}</p>
      <label class="text-xs font-black text-slate-600" for="gh-ans">Answer (plain words, no technical terms)</label><textarea id="gh-ans" rows="6" maxlength="1800" class="${INPUT} mt-1"></textarea>
      <div class="flex flex-wrap gap-2 justify-end mt-3"><button type="button" class="${BTN}" data-skip>Not needed</button><button type="button" class="${BTN_P}" data-save>Save as approved answer</button></div>`);
    m.body.querySelector('[data-skip]').addEventListener('click', async () => { try { await api('resolve_log', { log_id: r.id }); m.close(); loadLog(true).catch(fail); } catch (e) { fail(e); } });
    m.body.querySelector('[data-save]').addEventListener('click', async () => {
      try { await api('answer_log', { log_id: r.id, answer: m.body.querySelector('#gh-ans').value }); toast('Saved. Gyany will use this answer from now on.'); m.close(); loadLog(true).catch(fail); } catch (e) { fail(e); }
    });
  }

  // Saved answers
  async function loadFaq() { S.faq = (await api('faq_list', { filter: S.faqFilter, search: S.faqQ })).items; drawFaq(); }
  function drawFaq() {
    const F = [['all', 'All'], ['auto', 'Learned (not reviewed)'], ['approved', 'Approved'], ['disliked', 'Has thumbs down'], ['blocked', 'Blocked']];
    const ctl = f => `<div class="flex flex-wrap gap-1.5">${f.status !== 'approved' ? `<button type="button" class="${BTN}" data-st="approved" data-id="${f.id}">Approve</button>` : ''}${f.status !== 'blocked' ? `<button type="button" class="${BTN}" data-st="blocked" data-id="${f.id}">Block</button>` : `<button type="button" class="${BTN}" data-st="auto" data-id="${f.id}">Unblock</button>`}
      <button type="button" class="${BTN}" data-edit="${f.id}">Edit</button><button type="button" class="${BTN}" data-rel="${f.id}">Related</button><button type="button" class="${BTN} text-rose-700" data-del="${f.id}">Delete</button></div>`;
    const stats = f => `<span class="text-[11px] font-bold text-slate-400">asked ${f.ask_count}× · free ${f.served_count}× · 👍 ${f.up} · 👎 ${f.down}</span>`;
    const rows = S.faq;
    page().innerHTML = `<div class="flex gap-1.5 overflow-x-auto pb-2">${F.map(([k, l]) => `<button type="button" data-f="${k}" class="shrink-0 px-3 py-1.5 rounded-full text-xs font-black min-h-[36px] ${S.faqFilter === k ? 'bg-slate-800 text-white' : 'bg-white border border-slate-200 text-slate-600'}">${l}</button>`).join('')}</div>
      <div class="flex flex-wrap gap-2 my-2"><input data-q class="${INPUT} md:max-w-xs" placeholder="Search saved answers…" value="${esc(S.faqQ)}" aria-label="Search saved answers"><button type="button" class="${BTN_P}" data-new>Add a question and answer</button></div>
      <p class="text-[11px] font-bold text-slate-400 mb-2">Approved answers are always used. Learned answers are used after the same question is asked a few times with no thumbs down.</p>
      ${rows.length ? `<div class="max-md:hidden rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">${rows.map(f => `<div class="p-4 grid grid-cols-[1fr_auto] gap-4"><div class="min-w-0"><div class="flex items-center gap-2 mb-1">${badge(STATUS[f.status])}<span class="text-[10px] font-black uppercase tracking-wider text-slate-400">${PORTAL[f.portal]}${f.source === 'admin' ? ' · written by admin' : ''}</span></div>
        <div class="font-black text-slate-800 break-words">${esc(f.question)}</div><div class="text-sm text-slate-600 mt-1 whitespace-pre-wrap break-words">${esc(f.answer)}</div><div class="mt-1">${stats(f)}</div></div><div class="self-start">${ctl(f)}</div></div>`).join('')}</div>
        <div class="md:hidden space-y-2">${rows.map(f => `<div class="rounded-2xl border border-slate-200 bg-white p-3"><div class="flex items-center gap-2 mb-1">${badge(STATUS[f.status])}<span class="text-[10px] font-black uppercase text-slate-400">${PORTAL[f.portal]}</span></div>
        <div class="font-black text-slate-800 text-sm break-words">${esc(f.question)}</div><div class="text-xs text-slate-600 mt-1 whitespace-pre-wrap break-words line-clamp-4">${esc(f.answer)}</div><div class="my-1.5">${stats(f)}</div>${ctl(f)}</div>`).join('')}</div>`
        : '<div class="py-12 text-center text-sm font-bold text-slate-400">No saved answers here yet. They appear as people ask questions.</div>'}`;
    page().querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { S.faqFilter = b.dataset.f; loadFaq().catch(fail); }));
    const q = page().querySelector('[data-q]'); let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { S.faqQ = q.value; loadFaq().catch(fail); }, 300); });
    page().querySelector('[data-new]').addEventListener('click', () => faqDialog(null));
    page().onclick = async e => {
      const st = e.target.closest('[data-st]'), ed = e.target.closest('[data-edit]'), rl = e.target.closest('[data-rel]'), dl = e.target.closest('[data-del]');
      try {
        if (st) { await api('faq_status', { id: st.dataset.id, status: st.dataset.st }); loadFaq().catch(fail); }
        else if (ed) faqDialog(S.faq.find(f => String(f.id) === ed.dataset.edit));
        else if (rl) relatedDialog(S.faq.find(f => String(f.id) === rl.dataset.rel));
        else if (dl && confirm('Delete this saved answer? People asking it again will get a new AI answer.')) { await api('faq_delete', { id: dl.dataset.del }); loadFaq().catch(fail); }
      } catch (err) { fail(err); }
    };
  }
  function faqDialog(f) {
    const m = modal(f ? 'Edit saved answer' : 'Add a question and answer', `
      <label class="text-xs font-black text-slate-600" for="gh-q">Question</label><input id="gh-q" maxlength="400" class="${INPUT} mt-1 mb-3" value="${esc(f ? f.question : '')}">
      <label class="text-xs font-black text-slate-600" for="gh-a">Answer (plain words: menus, buttons, steps)</label><textarea id="gh-a" rows="7" maxlength="1800" class="${INPUT} mt-1 mb-3">${esc(f ? f.answer : '')}</textarea>
      <div class="grid grid-cols-2 gap-3"><div><label class="text-xs font-black text-slate-600" for="gh-p">Who sees it</label><select id="gh-p" class="${INPUT} mt-1">${Object.entries(PORTAL).map(([k, l]) => `<option value="${k}"${(f ? f.portal : 'both') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      <div><label class="text-xs font-black text-slate-600" for="gh-s">Status</label><select id="gh-s" class="${INPUT} mt-1">${[['approved', 'Approved (always used)'], ['auto', 'Learned (used after repeats)'], ['blocked', 'Blocked (never used)']].map(([k, l]) => `<option value="${k}"${(f ? f.status : 'approved') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div></div>
      <div class="flex justify-end gap-2 mt-4"><button type="button" class="${BTN}" data-x>Cancel</button><button type="button" class="${BTN_P}" data-save>Save</button></div>`);
    m.body.querySelector('[data-save]').addEventListener('click', async () => {
      try {
        await api('faq_save', { id: f && f.id, question: m.body.querySelector('#gh-q').value, answer: m.body.querySelector('#gh-a').value, portal: m.body.querySelector('#gh-p').value, status: m.body.querySelector('#gh-s').value });
        toast('Saved.'); m.close(); loadFaq().catch(fail);
      } catch (e) { fail(e); }
    });
  }
  async function relatedDialog(f) {
    try {
      const r = await api('link_list', { id: f.id });
      const others = S.faq.filter(x => x.id !== f.id && x.status !== 'blocked');
      const m = modal('Related questions', `<p class="text-xs font-bold text-slate-400 mb-1">After this answer, Gyany suggests these questions:</p><p class="font-black text-slate-800 mb-3 break-words">${esc(f.question)}</p>
        <div class="space-y-1.5 mb-4">${r.items.map(l => `<div class="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 ${l.hidden ? 'opacity-50' : ''}"><div class="flex-1 min-w-0 text-sm font-bold text-slate-700 break-words">${esc(l.question)}<div class="text-[10px] font-black uppercase tracking-wider text-slate-400">${l.manual ? 'added by admin' : 'learned, ' + l.strength + '×'}${l.hidden ? ' · hidden' : ''}</div></div>
          <button type="button" class="${BTN}" data-hide="${l.to_id}" data-h="${l.hidden ? 0 : 1}">${l.hidden ? 'Show' : 'Hide'}</button></div>`).join('') || '<p class="text-sm font-bold text-slate-400">No related questions yet. Gyany learns them from questions people ask one after another.</p>'}</div>
        <label class="text-xs font-black text-slate-600" for="gh-link">Link another question</label><div class="flex gap-2 mt-1"><select id="gh-link" class="${INPUT}">${others.map(x => `<option value="${x.id}">${esc(x.question.slice(0, 90))}</option>`).join('')}</select><button type="button" class="${BTN_P}" data-add>Link</button></div>`);
      m.body.addEventListener('click', async e => {
        const h = e.target.closest('[data-hide]'), a = e.target.closest('[data-add]');
        try {
          if (h) { await api('link_hide', { from_id: f.id, to_id: h.dataset.hide, hidden: h.dataset.h === '1' }); m.close(); relatedDialog(f); }
          else if (a) { await api('link_add', { from_id: f.id, to_id: m.body.querySelector('#gh-link').value }); m.close(); relatedDialog(f); }
        } catch (err) { fail(err); }
      });
    } catch (e) { fail(e); }
  }

  // Help topics
  function drawTopics() {
    const rows = S.kb;
    page().innerHTML = `<p class="text-[11px] font-bold text-slate-400 mb-2">Help topics are the only facts Gyany may use. Write them as screens, menus and buttons in plain words. Nothing about how the system is built.</p>
      <div class="mb-3"><button type="button" class="${BTN_P}" data-new>Add a help topic</button></div>
      <div class="max-md:hidden rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">${rows.map(k => `<div class="p-3 grid grid-cols-[1fr_auto] gap-3 ${k.active ? '' : 'opacity-50'}"><div class="min-w-0"><b class="text-slate-800">${esc(k.topic)}</b> <span class="text-[10px] font-black uppercase tracking-wider text-slate-400">${PORTAL[k.portal]}${k.active ? '' : ' · hidden'}</span>
        <div class="text-xs text-slate-500 mt-0.5 line-clamp-2 break-words">${esc(k.body)}</div></div><button type="button" class="${BTN} self-start" data-edit="${k.id}">Edit</button></div>`).join('')}</div>
      <div class="md:hidden space-y-2">${rows.map(k => `<div class="rounded-2xl border border-slate-200 bg-white p-3 ${k.active ? '' : 'opacity-50'}"><div class="flex justify-between gap-2"><b class="text-sm text-slate-800">${esc(k.topic)}</b><button type="button" class="${BTN}" data-edit="${k.id}">Edit</button></div>
        <div class="text-[10px] font-black uppercase tracking-wider text-slate-400">${PORTAL[k.portal]}${k.active ? '' : ' · hidden'}</div><div class="text-xs text-slate-500 mt-1 line-clamp-3 break-words">${esc(k.body)}</div></div>`).join('')}</div>`;
    page().querySelector('[data-new]').addEventListener('click', () => topicDialog(null));
    page().querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => topicDialog(S.kb.find(k => String(k.id) === b.dataset.edit))));
  }
  function topicDialog(k) {
    const m = modal(k ? 'Edit help topic' : 'Add a help topic', `
      <label class="text-xs font-black text-slate-600" for="gh-t">Topic name (the screen or feature)</label><input id="gh-t" maxlength="120" class="${INPUT} mt-1 mb-3" value="${esc(k ? k.topic : '')}">
      <label class="text-xs font-black text-slate-600" for="gh-b">What it is for and how to use it</label><textarea id="gh-b" rows="8" maxlength="3000" class="${INPUT} mt-1 mb-3">${esc(k ? k.body : '')}</textarea>
      <label class="text-xs font-black text-slate-600" for="gh-k">Other words people use (separate with spaces; English, Bangla, short forms)</label><input id="gh-k" maxlength="400" class="${INPUT} mt-1 mb-3" value="${esc(k ? k.keywords : '')}">
      <div class="grid grid-cols-2 gap-3"><div><label class="text-xs font-black text-slate-600" for="gh-pp">Portal</label><select id="gh-pp" class="${INPUT} mt-1">${Object.entries(PORTAL).map(([v, l]) => `<option value="${v}"${(k ? k.portal : 'teachers') === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      <label class="flex items-center gap-2 mt-6 text-sm font-bold text-slate-700"><input type="checkbox" id="gh-on" ${!k || k.active ? 'checked' : ''}> Gyany may use it</label></div>
      <div class="flex justify-between gap-2 mt-4">${k ? `<button type="button" class="${BTN} text-rose-700" data-del>Delete</button>` : '<span></span>'}<span class="flex gap-2"><button type="button" class="${BTN}" data-x>Cancel</button><button type="button" class="${BTN_P}" data-save>Save</button></span></div>`);
    m.body.querySelector('[data-save]').addEventListener('click', async () => {
      try {
        await api('kb_save', { id: k && k.id, topic: m.body.querySelector('#gh-t').value, body: m.body.querySelector('#gh-b').value, keywords: m.body.querySelector('#gh-k').value, portal: m.body.querySelector('#gh-pp').value, active: m.body.querySelector('#gh-on').checked });
        toast('Saved.'); m.close(); go('topics');
      } catch (e) { fail(e); }
    });
    const d = m.body.querySelector('[data-del]');
    if (d) d.addEventListener('click', async () => { if (!confirm('Delete this help topic?')) return; try { await api('kb_delete', { id: k.id }); m.close(); go('topics'); } catch (e) { fail(e); } });
  }

  // Settings
  function drawSettings() {
    const r = S.rules;
    const o = r.ai_order || [];
    const aiChoice = !o.length ? 'off' : o.length === 1 ? (o[0] === 'gemini-flash' ? 'gemini' : 'haiku') : o[0] === 'gemini-flash' ? 'gemini_first' : 'both';
    const num = (id, label, hint, v, min, max, step) => `<div><label class="text-xs font-black text-slate-600" for="${id}">${label}</label><input id="${id}" type="number" inputmode="decimal" min="${min}" max="${max}" step="${step || 1}" class="${INPUT} mt-1" value="${esc(v)}"><p class="text-[11px] font-semibold text-slate-400 mt-1">${hint}</p></div>`;
    page().innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-4 max-w-xl space-y-4">
      <label class="flex items-center gap-2 text-sm font-black text-slate-800"><input type="checkbox" id="gs-on" ${r.enabled ? 'checked' : ''}> Gyany is switched on</label>
      <p class="text-[11px] font-semibold text-slate-500">Which AI answers, and the keys, are under "AI settings".</p>
      <div><label class="flex items-start gap-2 text-sm font-black text-slate-800"><input type="checkbox" id="gs-screen" class="mt-1" ${r.screen_aware !== false ? 'checked' : ''}> Gyany may see the screen the person is on</label>
        <p class="text-[11px] font-semibold text-slate-400 mt-1 ml-6">Only the names of the menus, tabs and buttons (never records, table rows, numbers or typed text). This lets Gyany say "press Save at the top" and show people where to tap. Switch it off if you prefer Gyany to use only the written help topics.</p></div>
      <div><b class="text-sm font-black text-slate-800">General questions (not about the portal)</b><p class="text-[11px] font-semibold text-slate-400 mt-1">Gyany gives a one-sentence answer from a Google search, within the limit below, and asks the person to keep to portal questions. Uses the Gemini key.</p>
        <label class="flex items-center gap-2 mt-2 text-sm font-bold text-slate-700"><input type="checkbox" id="gs-gen-t" ${r.general_staff !== false ? 'checked' : ''}> Answer them for staff</label>
        <label class="flex items-center gap-2 mt-2 text-sm font-bold text-slate-700"><input type="checkbox" id="gs-gen-s" ${r.general_students === true ? 'checked' : ''}> Answer them for students</label>
        <p class="text-[11px] font-semibold text-rose-600 mt-1 ml-6">Google's Gemini terms do not allow it in a service that under-18s are likely to use. Leave this off unless you have checked that.</p>
        <div class="grid grid-cols-2 gap-3 mt-3">${num('gs-gen-n', 'General questions per person', '0 turns them off. Default 3.', r.general_limit ?? 3, 0, 50)}${num('gs-gen-h', 'In how many hours', 'Default 3.', r.general_hours ?? 3, 1, 72)}</div></div>
      ${num('gs-hour', 'Questions each person may ask per hour', 'Stops one person from using the chat too much.', r.per_person_hour, 3, 200)}
      ${num('gs-cap', 'AI answers allowed per day (all people)', 'A cost limit. After this, Gyany only uses saved answers and help topics.', r.ai_daily_cap, 0, 5000)}
      ${num('gs-reuse', 'Use a learned answer after it was asked this many times', 'Learned answers with no thumbs down are shown instead of asking AI again. Approved answers are always used.', r.reuse_after, 1, 20)}
      ${num('gs-match', 'How alike a question must be to reuse an answer (0.5 to 0.98)', 'Higher is stricter. Default 0.78.', r.match_min, 0.5, 0.98, 0.01)}
      <div class="flex justify-end"><button type="button" class="${BTN_P}" data-save>Save settings</button></div></div>`;
    page().querySelector('[data-save]').addEventListener('click', async () => {
      const v = id => page().querySelector('#' + id).value;
      try {
        S.rules = (await api('settings_save', { rules: { enabled: page().querySelector('#gs-on').checked, per_person_hour: v('gs-hour'), ai_daily_cap: v('gs-cap'), reuse_after: v('gs-reuse'), match_min: v('gs-match'), screen_aware: page().querySelector('#gs-screen').checked, general_staff: page().querySelector('#gs-gen-t').checked, general_students: page().querySelector('#gs-gen-s').checked, general_limit: v('gs-gen-n'), general_hours: v('gs-gen-h'), ai_choice: aiChoice } })).rules;
        toast('Settings saved.'); drawSettings();
      } catch (e) { fail(e); }
    });
  }

  // Menu access: which portal menus Gyany may help with. Everyone in a portal, one role, or one person.
  S.mscope = { scope: 'all', portal: 'teachers', role: 'Teacher', asker: '', askerName: '' }; S.m = null;
  async function loadMenus() {
    const sc = S.mscope;
    if (sc.scope === 'user' && !sc.asker) { S.m = null; S.sum = (await api('menus_get', { scope: 'all', portal: 'teachers' })).summary; drawMenus(); return; }
    S.m = await api('menus_get', sc); drawMenus();
  }
  function drawMenus() {
    const sc = S.mscope, m = S.m;
    const seg = (k, l) => `<button type="button" data-scope="${k}" class="px-3.5 py-2 rounded-xl text-xs font-black min-h-[40px] ${sc.scope === k ? 'bg-slate-800 text-white' : 'bg-white border border-slate-200 text-slate-600'}">${l}</button>`;
    const sum = m ? m.summary : S.sum;
    const rules = sum ? [
      ...(sum.all.teachers ? [`<button type="button" class="${BTN}" data-edit-all="teachers">Everyone on the staff portal · ${sum.all.teachers} off</button>`] : []),
      ...(sum.all.students ? [`<button type="button" class="${BTN}" data-edit-all="students">Everyone on the student portal · ${sum.all.students} off</button>`] : []),
      ...sum.roles.map(r => `<button type="button" class="${BTN}" data-edit-role="${esc(r.role)}">Role ${esc(r.role)} · ${r.count} off</button>`),
      ...sum.users.map(u => `<button type="button" class="${BTN}" data-edit-user="${esc(u.asker)}" data-name="${esc(u.name)}">${esc(u.name || 'ID ' + u.user_id)} · ${u.count} off</button>`),
    ] : [];
    let who = '';
    if (sc.scope === 'all') who = `<select data-portal class="${INPUT} max-w-[14rem]" aria-label="Portal"><option value="teachers"${sc.portal === 'teachers' ? ' selected' : ''}>Staff portal</option><option value="students"${sc.portal === 'students' ? ' selected' : ''}>Student portal</option></select>`;
    else if (sc.scope === 'role') who = `<select data-role class="${INPUT} max-w-[14rem]" aria-label="Role">${(m ? m.roles : ['Teacher']).map(r => `<option${r === sc.role ? ' selected' : ''}>${esc(r)}</option>`).join('')}</select>`;
    else who = `<div class="max-w-md"><label class="text-xs font-black text-slate-600" for="gm-q">Find a person (name or ID)</label><input id="gm-q" class="${INPUT} mt-1" autocomplete="off" placeholder="Type at least 2 letters" value="">
      <div data-found class="mt-2 space-y-1.5"></div>${sc.asker ? `<p class="mt-2 text-sm font-black text-slate-800">Chosen: ${esc(sc.askerName || 'ID ' + sc.asker.slice(2))} <span class="text-[11px] font-bold text-slate-400">${sc.asker.startsWith('s:') ? 'student' : 'staff'}</span></p>` : ''}</div>`;
    const inh = m ? new Set(m.inherited) : new Set(), own = m ? new Set(m.own) : new Set();
    const list = m ? `<div class="flex flex-wrap items-center gap-2 mt-4 mb-2"><b class="text-sm font-black text-slate-800">Gyany may help with</b><span class="flex-1"></span>
        <button type="button" class="${BTN}" data-all="1">Allow all</button><button type="button" class="${BTN}" data-all="0">Block all</button></div>
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">${m.menus.map(x => {
        const off = inh.has(x.key);
        return `<label class="flex items-start gap-2 rounded-xl border px-3 py-2 text-sm font-bold min-h-[44px] ${off ? 'border-slate-100 bg-slate-50 text-slate-400' : 'border-slate-200 bg-white text-slate-700'}"><input type="checkbox" class="mt-0.5" data-menu="${esc(x.key)}" ${off ? 'disabled' : (own.has(x.key) ? '' : 'checked')}>
          <span class="min-w-0">${esc(x.label)}${off ? '<span class="block text-[10px] font-bold text-slate-400">Already off for a wider group</span>' : ''}</span></label>`;
      }).join('')}</div>
      <div class="flex justify-end mt-4"><button type="button" class="${BTN_P}" data-save-menus>Save</button></div>` : (sc.scope === 'user' ? '<p class="text-sm font-bold text-slate-400 mt-3">Choose a person to see their menus.</p>' : '');
    page().innerHTML = `<div class="max-w-5xl space-y-4">
      <div class="rounded-2xl border border-slate-200 bg-white p-4"><b class="text-sm font-black text-slate-800">Which menus may Gyany help with?</b>
        <p class="text-xs font-semibold text-slate-500 mt-1">Untick a menu and Gyany will not explain it, will not mention it, and will not point to it for that group or person. Rules add up: a menu that is off for everyone stays off for each person. Gyany answers about everything else as usual.</p>
        <div class="flex flex-wrap gap-1.5 mt-3">${seg('all', 'Everyone')}${seg('role', 'A staff role')}${seg('user', 'One person')}</div>
        <div class="mt-3">${who}</div>${list}</div>
      ${rules.length ? `<div class="rounded-2xl border border-slate-200 bg-white p-4"><b class="text-sm font-black text-slate-800">Rules in use</b><p class="text-xs font-semibold text-slate-500 mt-1 mb-2">Tap one to change it.</p><div class="flex flex-wrap gap-2">${rules.join('')}</div></div>` : ''}</div>`;
    const pg = page();
    pg.onclick = async e => {
      const g = sel => e.target.closest(sel);
      try {
        if (g('[data-scope]')) { S.mscope = { ...sc, scope: g('[data-scope]').dataset.scope }; await loadMenus(); }
        else if (g('[data-all]')) pg.querySelectorAll('[data-menu]:not(:disabled)').forEach(cb => { cb.checked = g('[data-all]').dataset.all === '1'; });
        else if (g('[data-save-menus]')) {
          const blocked = [...pg.querySelectorAll('[data-menu]:not(:disabled)')].filter(cb => !cb.checked).map(cb => cb.dataset.menu);
          S.m = await api('menus_save', { ...sc, blocked }); toast(blocked.length ? 'Saved. Gyany will not help with the unticked menus.' : 'Saved. Gyany may help with every menu.'); drawMenus();
        }
        else if (g('[data-edit-all]')) { S.mscope = { ...sc, scope: 'all', portal: g('[data-edit-all]').dataset.editAll }; await loadMenus(); }
        else if (g('[data-edit-role]')) { S.mscope = { ...sc, scope: 'role', role: g('[data-edit-role]').dataset.editRole }; await loadMenus(); }
        else if (g('[data-edit-user]')) { const b = g('[data-edit-user]'); S.mscope = { ...sc, scope: 'user', asker: b.dataset.editUser, askerName: b.dataset.name }; await loadMenus(); }
        else if (g('[data-pick]')) { const b = g('[data-pick]'); S.mscope = { ...sc, asker: b.dataset.pick, askerName: b.dataset.name }; await loadMenus(); }
      } catch (err) { fail(err); }
    };
    const ps = pg.querySelector('[data-portal]'); if (ps) ps.addEventListener('change', async () => { S.mscope = { ...sc, portal: ps.value }; try { await loadMenus(); } catch (err) { fail(err); } });
    const rs = pg.querySelector('[data-role]'); if (rs) rs.addEventListener('change', async () => { S.mscope = { ...sc, role: rs.value }; try { await loadMenus(); } catch (err) { fail(err); } });
    const q = pg.querySelector('#gm-q'); let t;
    if (q) q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => {
      const box = pg.querySelector('[data-found]');
      if (q.value.trim().length < 2) { box.innerHTML = ''; return; }
      try {
        const r = await api('person_search', { q: q.value });
        box.innerHTML = r.items.map(i => `<button type="button" class="${BTN} w-full text-left" data-pick="${esc(i.asker)}" data-name="${esc(i.name)}">${esc(i.name)} <span class="text-[11px] font-bold text-slate-400">${esc(i.detail || '')} · ID ${esc(i.user_id)}</span></button>`).join('') || '<p class="text-xs font-bold text-slate-400">Nobody found.</p>';
      } catch (err) { fail(err); }
    }, 300); });
  }

  // AI settings: the same panel that used to sit in System. It lives in the portal's main script (it also needs the
  // lesson-plan AI and the keys), so ask it to draw itself here.
  function drawAiSettings() {
    page().innerHTML = '<div class="max-w-3xl"><div class="rounded-3xl border border-slate-200 bg-white p-5"><p class="font-black text-slate-800 text-sm">Where AI is used, and the keys</p><p class="text-[11px] text-slate-400 font-bold mt-1 mb-4">Pick the AI for the help chat and for lesson plan drafts. Keys are saved here and never shown again.</p><div id="aiSettingsBody"></div></div></div>';
    if (window.AI_CENTER && window.AI_CENTER.mountSettings) window.AI_CENTER.mountSettings(); else page().querySelector('#aiSettingsBody').innerHTML = '<p class="text-sm font-bold text-red-600">The AI settings could not load. Reload the page.</p>';
  }

  // Access: who may open this section. Roles here are the same list as System > Module Access.
  function drawAccess() {
    const a = S.access;
    page().innerHTML = `<div class="max-w-3xl space-y-4">
      <div class="rounded-2xl border border-slate-200 bg-white p-4"><b class="text-sm font-black text-slate-800">Admins</b><p class="text-xs font-semibold text-slate-500 mt-1">Admins can always open everything here. Everyone else you choose below can read the history and answer questions. Only Admins can change AI settings, help topics, limits and this list.</p></div>
      <div class="rounded-2xl border border-slate-200 bg-white p-4"><b class="text-sm font-black text-slate-800">Whole roles</b><p class="text-xs font-semibold text-slate-500 mt-1 mb-3">Everyone with a ticked role can open this section.</p>
        <div class="grid grid-cols-2 md:grid-cols-3 gap-2">${a.all_roles.map(r => `<label class="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 min-h-[40px]"><input type="checkbox" data-role="${esc(r)}" ${a.roles.includes(r) ? 'checked' : ''}> ${esc(r)}</label>`).join('')}</div>
        <div class="flex justify-end mt-3"><button type="button" class="${BTN_P}" data-save-roles>Save roles</button></div></div>
      <div class="rounded-2xl border border-slate-200 bg-white p-4"><b class="text-sm font-black text-slate-800">Named people</b><p class="text-xs font-semibold text-slate-500 mt-1 mb-3">Give one person access without changing their role.</p>
        <div class="space-y-1.5 mb-3">${a.people.map(u => `<div class="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2"><div class="flex-1 min-w-0 text-sm font-bold text-slate-700 break-words">${esc(u.name || 'Unknown name')} <span class="text-[11px] text-slate-400">ID ${esc(u.user_id)}</span></div><button type="button" class="${BTN}" data-remove="${esc(u.user_id)}">Remove</button></div>`).join('') || '<p class="text-sm font-bold text-slate-400">No one has been named yet.</p>'}</div>
        <label class="text-xs font-black text-slate-600" for="ga-q">Find a staff member (name or ID)</label><input id="ga-q" class="${INPUT} mt-1" autocomplete="off" placeholder="Type at least 2 letters"><div data-found class="mt-2 space-y-1.5"></div></div></div>`;
    const save = async body => { S.access = await api('access_save', body); toast('Saved.'); drawAccess(); };
    page().onclick = async e => {
      const sr = e.target.closest('[data-save-roles]'), rm = e.target.closest('[data-remove]'), ad = e.target.closest('[data-add]');
      try {
        if (sr) await save({ roles: [...page().querySelectorAll('[data-role]:checked')].map(c => c.dataset.role) });
        else if (rm) await save({ remove: rm.dataset.remove });
        else if (ad) await save({ add: ad.dataset.add });
      } catch (err) { fail(err); }
    };
    const q = page().querySelector('#ga-q'); let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => {
      const box = page().querySelector('[data-found]');
      if (q.value.trim().length < 2) { box.innerHTML = ''; return; }
      try {
        const r = await api('person_search', { q: q.value });
        const staff = r.items.filter(i => i.asker.startsWith('t:'));
        box.innerHTML = staff.map(i => `<div class="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2"><div class="flex-1 min-w-0 text-sm font-bold text-slate-700 break-words">${esc(i.name)} <span class="text-[11px] text-slate-400">ID ${esc(i.user_id)}</span></div><button type="button" class="${BTN_P}" data-add="${esc(i.user_id)}">Give access</button></div>`).join('') || '<p class="text-xs font-bold text-slate-400">No staff member found.</p>';
      } catch (err) { fail(err); }
    }, 300); });
  }

  QZ.help = { async mount(el) {
    host = el; S.admin = false; S.stats = null;
    host.innerHTML = '<div class="py-16 text-center text-xs font-black uppercase tracking-widest text-slate-400">Loading…</div>';
    try { const [me, st] = await Promise.all([api('me'), api('stats').catch(() => null)]); S.admin = !!me.admin; S.stats = st; } catch (e) { host.innerHTML = `<div class="py-16 text-center text-sm font-bold text-red-600">${esc(e.message)}</div>`; return; }
    go('overview');
  } };
})();
