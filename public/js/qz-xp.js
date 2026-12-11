// Teacher XP: the jar on a profile, the XP & Leaderboard page, and the Admin's
// XP Settings page. Self-contained (no other qz files needed). API: app/api/xp.
(function () {
  'use strict';
  const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => Math.round(Number(v) || 0).toLocaleString('en-US');
  const day = v => new Date(`${v}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  function html(data, own) {
    const level = data.level;
    const rules = data.rules || [];
    const label = Object.fromEntries(rules.map(r => [r.key, r.label]));
    return `
      <div class="rounded-3xl p-4 md:p-5 text-white shadow-lg" style="background:linear-gradient(135deg,#24124A,#6A3FD8)">
        <div class="flex items-center gap-3">
          <div class="w-14 h-14 rounded-2xl grid place-items-center text-2xl font-black shrink-0" style="background:#FACC15;color:#422006" aria-hidden="true">${level.number}</div>
          <div class="flex-1 min-w-0">
            <div class="flex flex-wrap items-baseline justify-between gap-x-3">
              <b class="text-lg font-black">${esc(level.name)}</b>
              <b class="text-2xl font-black" style="font-variant-numeric:tabular-nums" data-xp-total>${num(data.total)} XP</b>
            </div>
            <div class="h-2.5 rounded-full overflow-hidden my-1" style="background:rgba(255,255,255,.22)" role="progressbar" aria-valuenow="${level.progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Progress to the next level">
              <div class="h-full rounded-full" style="width:${level.progress}%;background:linear-gradient(90deg,#FACC15,#4ade80)"></div>
            </div>
            <p class="text-[11px] font-bold" style="opacity:.9">${level.next === null ? 'Top level reached' : `${num(level.next - data.total)} XP to ${esc(level.next_name)}`} · ${num(data.month)} this month · ${num(data.today)} today</p>
          </div>
        </div>
        <button type="button" data-xp-more aria-expanded="false" class="mt-3 w-full py-2 rounded-xl text-[11px] font-black uppercase tracking-widest" style="background:rgba(255,255,255,.16)">${own ? 'How I earn XP' : 'How this XP was earned'}</button>
      </div>
      <div data-xp-detail class="hidden mt-2 rounded-3xl border border-slate-200 bg-white p-4">
        <ul class="divide-y divide-slate-100">${rules.map(r => `
          <li class="flex items-center gap-3 py-2">
            <div class="flex-1 min-w-0">
              <p class="text-sm font-bold text-slate-800">${esc(r.label)}</p>
              <p class="text-[11px] font-bold text-slate-400">+${num(r.xp)} XP${r.daily_cap === null ? '' : ` · up to ${num(r.daily_cap)} a day`}</p>
            </div>
            <b class="text-sm font-black shrink-0 ${data.by_kind[r.key] ? 'text-indigo-700' : 'text-slate-300'}" style="font-variant-numeric:tabular-nums">${num(data.by_kind[r.key])}</b>
          </li>`).join('')}</ul>
        <p class="text-[10px] font-black uppercase tracking-widest text-slate-400 mt-3 mb-1">Recently earned</p>
        ${(data.recent || []).length ? `<ul class="space-y-1">${data.recent.map(r => `
          <li class="flex gap-3 text-xs font-bold text-slate-600"><span class="w-14 shrink-0 text-slate-400">${day(r.day)}</span><span class="flex-1 min-w-0">${esc(label[r.kind] || r.kind)}${r.times > 1 && r.kind !== 't_active' ? ` ×${r.times}` : ''}</span><b class="text-emerald-600 shrink-0">+${num(r.xp)}</b></li>`).join('')}</ul>`
          : '<p class="text-xs font-bold text-slate-400">Nothing yet. Your XP appears here as you work in the portal.</p>'}
      </div>`;
  }

  async function mount(el, teacherId) {
    const me = (window.APP_USER && window.APP_USER.user_id) || '';
    try {
      const res = await fetch('/api/xp', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'get_xp', payload: { teacher_id: teacherId }, user_id: me }),
      });
      const data = await res.json();
      if (!el.isConnected) return;
      if (data.result !== 'success') { el.remove(); return; }
      el.innerHTML = html(data, String(teacherId) === String(me));
      el.querySelector('[data-xp-more]').addEventListener('click', e => {
        const detail = el.querySelector('[data-xp-detail]');
        detail.classList.toggle('hidden');
        e.currentTarget.setAttribute('aria-expanded', String(!detail.classList.contains('hidden')));
      });
    } catch (err) {
      console.error(err);
      el.remove(); // the profile itself must never depend on this card
    }
  }

  // ── Shared by the two pages ───────────────────────────────────────────────

  const MEDALS = ['🥇', '🥈', '🥉'];
  const safePhoto = v => (/^(https?:|data:image\/)/i.test(String(v || '')) ? String(v) : '');
  const monthName = v => new Date(`${v}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const myId = () => (window.APP_USER && window.APP_USER.user_id) || '';
  const note = text => `<div class="py-12 text-center text-sm font-bold text-slate-500">${text}</div>`;
  const button = (label, on, data) => `<button type="button" ${data} aria-pressed="${on}" class="min-h-[40px] px-4 rounded-xl text-xs font-black border-2 transition-colors ${on ? 'bg-indigo-700 border-indigo-700 text-white' : 'bg-white border-slate-200 text-slate-600'}">${label}</button>`;

  async function api(action, payload) {
    let data;
    try {
      const res = await fetch('/api/xp', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, payload: payload || {}, user_id: myId() }),
        xpQuiet: !action.startsWith('save_'),
      });
      data = await res.json();
    } catch (_) {
      throw new Error('No connection. Check your internet and try again.');
    }
    if (!data || data.result !== 'success') throw new Error((data && data.message) || 'Something went wrong.');
    return data;
  }

  // ── XP & Leaderboard ──────────────────────────────────────────────────────

  // The profile picture over the first letter, which stays if there is none.
  const avatar = (r, size = 'w-10 h-10 text-sm') => `<span class="${size} relative inline-flex items-center justify-center overflow-hidden rounded-full bg-indigo-100 text-indigo-700 font-black shrink-0" aria-hidden="true">${esc(String(r.name || '?').charAt(0))}${safePhoto(r.photo)
    ? `<img src="${esc(safePhoto(r.photo))}" alt="" loading="lazy" onerror="this.remove()" class="absolute inset-0 w-full h-full object-cover">` : ''}</span>`;
  const place = r => (r.place <= 3 ? `<span class="text-2xl" aria-label="Place ${r.place}">${MEDALS[r.place - 1]}</span>` : `<b class="text-sm font-black text-slate-500">${r.place}</b>`);

  function boardHtml(data, months, period) {
    const top = data.top || [];
    const me = data.me;
    const phone = top.map(r => `
      <li class="flex items-center gap-2 rounded-2xl border-2 p-2.5 ${r.me ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 bg-white'}">
        <span class="w-8 shrink-0 text-center">${place(r)}</span>${avatar(r)}
        <span class="flex-1 min-w-0"><b class="block text-sm font-black text-slate-800 break-words">${esc(r.name)}${r.me ? ' (you)' : ''}</b><small class="block text-[11px] font-bold text-slate-400 break-words">${esc(r.about)}</small></span>
        <b class="text-base font-black text-indigo-700 shrink-0" style="font-variant-numeric:tabular-nums">${num(r.xp)}</b>
      </li>`).join('');
    const desk = top.map(r => `
      <tr class="border-t border-slate-100 ${r.me ? 'bg-indigo-50' : ''}">
        <td class="py-2.5 px-3 w-16 text-center">${place(r)}</td>
        <td class="py-2.5 px-3"><span class="flex items-center gap-3">${avatar(r)}<b class="text-sm font-black text-slate-800">${esc(r.name)}${r.me ? ' (you)' : ''}</b></span></td>
        <td class="py-2.5 px-3 text-xs font-bold text-slate-500">${esc(r.about)}</td>
        <td class="py-2.5 px-4 text-right text-base font-black text-indigo-700" style="font-variant-numeric:tabular-nums">${num(r.xp)}</td>
      </tr>`).join('');
    const winners = (months || []).map(m => `
      <li class="flex flex-col md:flex-row md:gap-4 py-2 border-t border-slate-100 first:border-t-0">
        <b class="text-xs font-black text-slate-800 md:w-36 shrink-0">${esc(monthName(m.month))}</b>
        <span class="flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold text-slate-600">${m.winners.map(w => `<span class="inline-flex items-center gap-1.5">${MEDALS[w.place - 1] || ''} ${avatar(w, 'w-6 h-6 text-[10px]')} ${esc(w.name)} <small class="text-slate-400">${num(w.xp)}</small></span>`).join('')}</span>
      </li>`).join('');
    return `
      <div class="flex gap-2" role="group" aria-label="Period">${button('All time', period === 'all', 'data-period="all"')}${button('This month', period === 'month', 'data-period="month"')}</div>
      ${me ? `<p class="rounded-2xl p-3 text-white font-black text-sm" style="background:linear-gradient(135deg,#24124A,#6A3FD8)">Your rank: <span class="text-xl">#${me.place}</span> of ${num(data.count)} teachers · ${num(me.xp)} XP${period === 'month' ? ' this month' : ''}</p>` : ''}
      ${top.length ? `
        <ol class="md:hidden space-y-2" data-board-phone>${phone}</ol>
        <div class="max-md:hidden rounded-3xl border border-slate-200 bg-white overflow-hidden" data-board-desk>
          <table class="w-full text-left"><thead><tr class="text-[10px] font-black uppercase tracking-widest text-slate-400">
            <th class="py-3 px-3 text-center">Rank</th><th class="py-3 px-3">Teacher</th><th class="py-3 px-3">Position</th><th class="py-3 px-4 text-right">XP</th></tr></thead><tbody>${desk}</tbody></table>
        </div>` : note(period === 'month' ? 'Nobody has earned XP this month yet.' : 'Nobody has earned XP yet.')}
      ${winners ? `<h3 class="text-sm font-black text-slate-700 pt-2">Past monthly winners</h3><ul class="rounded-3xl border border-slate-200 bg-white px-4 py-1">${winners}</ul>` : ''}`;
  }

  // ── How the students rank (every member of staff may look) ────────────────

  const CLASS_ORDER = ['Play', 'Nursery', 'KG', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
  const classRank = name => { const i = CLASS_ORDER.indexOf(name); return i < 0 ? CLASS_ORDER.length : i; };
  const select = 'min-h-[44px] w-full rounded-xl border-2 border-slate-200 bg-white px-3 text-sm font-black text-slate-800';

  function studentRows(data) {
    const top = data.top || [];
    const where = r => [r.class, r.section, r.roll].filter(v => v && v !== '--').join('-');
    const card = r => `role="button" tabindex="0" data-person="${esc(r.student_id)}" data-name="${esc(r.name)}" data-photo="${esc(r.photo || '')}" data-sub="${esc(where(r))}"`;
    if (!top.length) return note('Nobody here has earned XP yet.');
    return `
      <ol class="md:hidden space-y-2" data-students-phone>${top.map(r => `
        <li ${card(r)} class="flex items-center gap-2 rounded-2xl border-2 border-slate-200 bg-white p-2.5 cursor-pointer">
          <span class="w-8 shrink-0 text-center">${r.xp > 0 ? place(r) : '<b class="text-sm font-black text-slate-300">–</b>'}</span>${avatar(r)}
          <span class="flex-1 min-w-0"><b class="block text-sm font-black text-slate-800 break-words">${esc(r.name)}</b><small class="block text-[11px] font-bold text-slate-400 break-words">${esc(where(r))} · ${esc(r.student_id)}</small></span>
          <b class="text-base font-black text-indigo-700 shrink-0" style="font-variant-numeric:tabular-nums">${num(r.xp)}</b>
        </li>`).join('')}</ol>
      <div class="max-md:hidden rounded-3xl border border-slate-200 bg-white overflow-hidden" data-students-desk>
        <table class="w-full text-left"><thead><tr class="text-[10px] font-black uppercase tracking-widest text-slate-400">
          <th class="py-3 px-3 text-center">Rank</th><th class="py-3 px-3">Student</th><th class="py-3 px-3">ID</th><th class="py-3 px-3">Class</th><th class="py-3 px-4 text-right">XP</th></tr></thead><tbody>${top.map(r => `
          <tr ${card(r)} class="border-t border-slate-100 cursor-pointer hover:bg-indigo-50">
            <td class="py-2.5 px-3 w-16 text-center">${r.xp > 0 ? place(r) : '<b class="text-sm font-black text-slate-300">–</b>'}</td>
            <td class="py-2.5 px-3"><span class="flex items-center gap-3">${avatar(r)}<b class="text-sm font-black text-slate-800">${esc(r.name)}</b></span></td>
            <td class="py-2.5 px-3 text-xs font-bold text-slate-500">${esc(r.student_id)}</td>
            <td class="py-2.5 px-3 text-xs font-bold text-slate-500">${esc(where(r))}</td>
            <td class="py-2.5 px-4 text-right text-base font-black text-indigo-700" style="font-variant-numeric:tabular-nums">${num(r.xp)}</td>
          </tr>`).join('')}</tbody></table>
      </div>`;
  }

  function students(root) {
    let scope = 'all', period = 'all', groups = null, group = 0, section = '', asked = 0;
    root.innerHTML = '<div class="space-y-3" data-students-pick></div><div class="space-y-3" data-students-list></div>';
    const pick = root.querySelector('[data-students-pick]');
    const list = root.querySelector('[data-students-list]');
    const classes = () => groups.filter(g => g.class !== 'Test')
      .sort((a, b) => classRank(a.class) - classRank(b.class) || a.class.localeCompare(b.class) || String(b.session).localeCompare(String(a.session)));

    // Scope: a wing is written "wing:College" in the button.
    let wing = '';
    function drawPick() {
      const all = classes();
      const wings = ['School', 'College', 'BBA'].filter(w => all.some(g => g.wing === w));
      const many = name => all.filter(g => g.class === name).length > 1;
      const chosen = all[group];
      const sections = chosen ? [...chosen.sections].sort() : [];
      if (!sections.includes(section)) section = sections[0] || '';
      const on = (s, w) => scope === s && (s !== 'wing' || wing === w);
      pick.innerHTML = `
        <div class="flex flex-wrap gap-2" role="group" aria-label="Who is ranked">
          ${button('Whole institution', on('all'), 'data-scope="all"')}
          ${wings.map(w => button(w, on('wing', w), `data-scope="wing" data-wing="${w}"`)).join('')}
          ${button('Class', on('class'), 'data-scope="class"')}
          ${button('Section', on('section'), 'data-scope="section"')}
        </div>
        ${scope === 'class' || scope === 'section' ? `
          <div class="grid grid-cols-2 gap-2">
            <label class="text-[10px] font-black uppercase tracking-wider text-slate-400 min-w-0">Class
              <select data-pick="group" class="${select}">${all.map((g, i) => `<option value="${i}" ${i === group ? 'selected' : ''}>${esc(g.class)}${many(g.class) ? ` (${esc(g.session || 'no session')})` : ''}</option>`).join('')}</select></label>
            ${scope === 'section' ? `<label class="text-[10px] font-black uppercase tracking-wider text-slate-400 min-w-0">Section
              <select data-pick="section" class="${select}">${sections.map(s => `<option ${s === section ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>` : ''}
          </div>` : ''}
        <div class="flex gap-2" role="group" aria-label="Period">${button('All time', period === 'all', 'data-period="all"')}${button('This month', period === 'month', 'data-period="month"')}</div>`;
    }

    async function load() {
      const mine = ++asked;
      list.innerHTML = note('Loading…');
      try {
        if (!groups) {
          groups = (await api('student_groups')).groups;
          if (!root.isConnected) return;
          drawPick();
        }
        const chosen = classes()[group];
        const narrow = scope === 'class' || scope === 'section';
        const data = await api('student_board', {
          scope, period, wing: scope === 'wing' ? wing : null,
          class_name: narrow && chosen ? chosen.class : null, session: narrow && chosen ? chosen.session : null,
          section: scope === 'section' ? section : null,
        });
        if (mine !== asked || !root.isConnected) return;
        const shown = (data.top || []).length;
        const cut = narrow ? data.size > shown : data.earning > shown;
        list.innerHTML = `
          <p class="text-xs font-bold text-slate-500" data-students-sum>${num(data.size)} students · ${num(data.earning)} with XP${period === 'month' ? ' this month' : ''}${cut ? ` · showing the first ${num(shown)}` : ''}</p>
          ${studentRows(data)}`;
      } catch (err) {
        if (mine === asked && root.isConnected) list.innerHTML = note(`${esc(err.message)}<br><button type="button" data-retry class="mt-3 underline">Try again</button>`);
      }
    }

    const openCard = el => {
      if (!window._showPersonCard) return;
      const d = el.dataset;
      window._showPersonCard({ id: `student:${d.person}`, name: d.name, photo: d.photo, sub: d.sub, about: `Student · ID ${d.person}` });
    };
    root.addEventListener('keydown', e => { const row = e.target.closest('[data-person]'); if (row && e.key === 'Enter') openCard(row); });
    root.addEventListener('click', e => {
      const row = e.target.closest('[data-person]');
      if (row) { openCard(row); return; }
      const b = e.target.closest('[data-scope], [data-period], [data-retry]');
      if (!b) return;
      if (b.dataset.scope) { scope = b.dataset.scope; wing = b.dataset.wing || ''; }
      if (b.dataset.period) period = b.dataset.period;
      if (groups) drawPick();
      load();
    });
    root.addEventListener('change', e => {
      const name = e.target.dataset.pick;
      if (!name) return;
      if (name === 'group') { group = Number(e.target.value); section = ''; } else section = e.target.value;
      drawPick();
      load();
    });
    load();
  }

  function board(container) {
    let period = 'all';
    let asked = 0;
    // The XP popup's leaderboard button asks for the ranking straight away.
    let tab = window.CCPCXpPageTab === 'ranks' ? 'ranks' : 'stars';
    window.CCPCXpPageTab = '';
    container.innerHTML = `<div class="max-w-3xl mx-auto space-y-3 pt-3 pb-24" data-xp-page>
      <div class="gap-2" style="display:grid;grid-template-columns:1fr 1fr" role="tablist" data-tabs>
        <button type="button" role="tab" data-tab-page="stars">⭐ My stars</button>
        <button type="button" role="tab" data-tab-page="ranks">🏆 Leaderboard</button>
      </div>
      <a href="/xp-guide/teachers" target="_blank" rel="noopener" data-xp-guide class="flex items-center justify-center min-h-[44px] rounded-xl border-2 border-dashed border-indigo-200 text-xs font-black text-indigo-700">📘 How XP works: read the guide</a>
      <div class="space-y-3" data-xp-mine><div data-xp-card></div><div data-xp-badges></div></div>
      <div class="space-y-3" data-xp-ranks>
        <div class="flex gap-2" role="group" aria-label="Whose ranking" data-who></div>
        <div class="space-y-3" data-xp-board></div>
        <div class="space-y-3 hidden" data-xp-students></div>
      </div></div>`;
    const root = container.firstElementChild;
    const who = root.querySelector('[data-who]');
    let shown = 'teachers', studentsOpened = false;
    const draw = () => {
      root.querySelectorAll('[data-tab-page]').forEach(el => {
        const on = el.dataset.tabPage === tab;
        el.setAttribute('aria-selected', String(on));
        el.className = `min-h-[48px] rounded-2xl border-2 text-sm font-black transition-colors ${on ? 'bg-indigo-700 border-indigo-700 text-white shadow-lg' : 'bg-white border-slate-200 text-slate-600'}`;
      });
      root.querySelector('[data-xp-mine]').classList.toggle('hidden', tab !== 'stars');
      root.querySelector('[data-xp-ranks]').classList.toggle('hidden', tab !== 'ranks');
      who.innerHTML = button('Teachers', shown === 'teachers', 'data-show="teachers"') + button('Students', shown === 'students', 'data-show="students"');
      root.querySelector('[data-xp-board]').classList.toggle('hidden', shown !== 'teachers');
      root.querySelector('[data-xp-students]').classList.toggle('hidden', shown !== 'students');
    };
    draw();
    root.querySelector('[data-tabs]').addEventListener('click', e => {
      const el = e.target.closest('[data-tab-page]');
      if (el) { tab = el.dataset.tabPage; draw(); }
    });
    who.addEventListener('click', e => {
      const el = e.target.closest('[data-show]');
      if (!el) return;
      shown = el.dataset.show;
      draw();
      if (shown === 'students' && !studentsOpened) { studentsOpened = true; students(root.querySelector('[data-xp-students]')); }
    });
    mount(root.querySelector('[data-xp-card]'), myId());
    // The six badges with their stars (drawn by xp-counter.js).
    if (window.CCPCXpCounter && window.CCPCXpCounter.badgesHtml) {
      api('status').then(data => {
        if (root.isConnected) root.querySelector('[data-xp-badges]').innerHTML = `<h3 class="text-sm font-black text-slate-700 mb-2">My badges</h3>${window.CCPCXpCounter.badgesHtml(data.tracks)}`;
      }).catch(err => console.error(err));
    }
    const target = root.querySelector('[data-xp-board]');
    async function load() {
      const mine = ++asked;
      target.innerHTML = note('Loading…');
      try {
        const [data, past] = await Promise.all([api('leaderboard', { period }), api('winners').catch(() => ({ months: [] }))]);
        if (mine === asked && root.isConnected) target.innerHTML = boardHtml(data, past.months, period);
      } catch (err) {
        if (mine === asked && root.isConnected) target.innerHTML = note(`${esc(err.message)}<br><button type="button" data-retry class="mt-3 underline">Try again</button>`);
      }
    }
    target.addEventListener('click', e => {
      const b = e.target.closest('[data-period], [data-retry]');
      if (!b) return;
      if (b.dataset.period) period = b.dataset.period;
      load();
    });
    load();
  }

  // ── XP Settings (Admin) ───────────────────────────────────────────────────

  const input = 'w-24 min-h-[40px] rounded-xl border border-slate-200 px-3 text-sm font-black text-slate-800';
  const field = (r, name, extra) => `<input type="number" step="1" inputmode="numeric" data-key="${esc(r.key)}" data-field="${name}" value="${r[name] === null ? '' : Number(r[name])}" class="${input}" ${extra}>`;
  const onBox = r => `<input type="checkbox" data-key="${esc(r.key)}" data-field="active" ${r.active ? 'checked' : ''} class="w-6 h-6 accent-indigo-700" aria-label="Count ${esc(r.label)}">`;

  function rulesHtml(rules) {
    if (!rules.length) return note('No rules.');
    const phone = rules.map(r => `
      <li class="rounded-2xl border-2 border-slate-200 bg-white p-3">
        <label class="flex items-start gap-3">${onBox(r)}<b class="text-sm font-black text-slate-800">${esc(r.label)}</b></label>
        <div class="flex gap-3 mt-2">
          <label class="text-[10px] font-black uppercase tracking-wider text-slate-400">XP<br>${field(r, 'xp', '')}</label>
          <label class="text-[10px] font-black uppercase tracking-wider text-slate-400">Most per day<br>${field(r, 'daily_cap', 'min="0" placeholder="no limit"')}</label>
        </div>
      </li>`).join('');
    const desk = rules.map(r => `
      <tr class="border-t border-slate-100">
        <td class="py-2 px-4 text-sm font-bold text-slate-800">${esc(r.label)}</td>
        <td class="py-2 px-3">${field(r, 'xp', `aria-label="XP for ${esc(r.label)}"`)}</td>
        <td class="py-2 px-3">${field(r, 'daily_cap', `min="0" placeholder="no limit" aria-label="Daily limit for ${esc(r.label)}"`)}</td>
        <td class="py-2 px-4 text-center">${onBox(r)}</td>
      </tr>`).join('');
    return `
      <ul class="md:hidden space-y-2" data-rules-phone>${phone}</ul>
      <div class="max-md:hidden rounded-3xl border border-slate-200 bg-white overflow-hidden" data-rules-desk>
        <table class="w-full text-left"><thead><tr class="text-[10px] font-black uppercase tracking-widest text-slate-400">
          <th class="py-3 px-4">What is done</th><th class="py-3 px-3">XP</th><th class="py-3 px-3">Most XP per day</th><th class="py-3 px-4 text-center">Counted</th></tr></thead><tbody>${desk}</tbody></table>
      </div>`;
  }

  // The six badge measures: three goals and three badge names each.
  function goalsHtml(goals) {
    return goals.map(g => `
      <div class="rounded-2xl border-2 border-slate-200 bg-white p-3" data-goal-card="${esc(g.audience)}/${esc(g.track)}">
        <p class="text-sm font-black text-slate-800">${esc(g.title)} <small class="font-bold text-slate-400">counted in ${esc(g.unit)}</small></p>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-2 mt-2">${[1, 2, 3].map(n => `
          <fieldset class="rounded-xl bg-slate-50 p-2 min-w-0">
            <legend class="text-amber-500 text-sm" aria-label="${n} star${n === 1 ? '' : 's'}">${'★'.repeat(n)}</legend>
            <div class="flex md:flex-col gap-2">
              <input type="text" maxlength="40" data-goal="${esc(g.audience)}/${esc(g.track)}" data-gfield="name${n}" value="${esc(g[`name${n}`])}" aria-label="${esc(g.title)}: name of badge ${n}" class="${input} !w-full min-w-0">
              <input type="number" min="1" step="1" inputmode="numeric" data-goal="${esc(g.audience)}/${esc(g.track)}" data-gfield="goal${n}" value="${g[`goal${n}`] === '' ? '' : Number(g[`goal${n}`])}" aria-label="${esc(g.title)}: goal for badge ${n}" class="${input} md:!w-full">
            </div>
          </fieldset>`).join('')}</div>
      </div>`).join('');
  }

  function settings(container) {
    let audience = 'teacher';
    let rules = [];
    let goals = [];
    container.innerHTML = '<div class="max-w-3xl mx-auto space-y-3 pt-3 pb-24" data-xp-settings></div>';
    const root = container.firstElementChild;

    function render(message, badgeMessage) {
      root.innerHTML = `
        <div class="flex gap-2" role="group" aria-label="Whose rules">${button('Teachers', audience === 'teacher', 'data-audience="teacher"')}${button('Students', audience === 'student', 'data-audience="student"')}</div>
        <p class="text-xs font-bold text-slate-500">${audience === 'teacher'
    ? 'Teacher XP is worked out from saved records, so a new value also applies to what was done before.'
    : 'Student rewards already given stay as they were. Quiz-mark and streak XP follow the new value.'} Leave the daily limit blank for no limit.</p>
        ${rulesHtml(rules.filter(r => r.audience === audience))}
        <p class="text-sm font-bold ${message && message.good ? 'text-emerald-600' : 'text-rose-600'}" role="status" data-msg>${message ? esc(message.text) : ''}</p>
        <button type="button" data-save class="w-full min-h-[48px] rounded-2xl bg-indigo-700 text-white text-sm font-black shadow-lg">Save changes</button>
        <h3 class="text-base font-black text-slate-800 pt-4">Badges and goals</h3>
        <p class="text-xs font-bold text-slate-500">Each measure has three stars. Each goal must be bigger than the one before.</p>
        <div class="space-y-2" data-goals>${goalsHtml(goals.filter(g => g.audience === audience))}</div>
        <p class="text-sm font-bold ${badgeMessage && badgeMessage.good ? 'text-emerald-600' : 'text-rose-600'}" role="status" data-goal-msg>${badgeMessage ? esc(badgeMessage.text) : ''}</p>
        <button type="button" data-save-goals class="w-full min-h-[48px] rounded-2xl bg-amber-500 text-white text-sm font-black shadow-lg">Save badges</button>`;
    }

    // Phone and desktop each have their own inputs: keep both and the data in step.
    function remember(el) {
      const rule = rules.find(r => r.key === el.dataset.key);
      if (!rule) return;
      const name = el.dataset.field;
      rule[name] = name === 'active' ? el.checked : el.value === '' ? (name === 'daily_cap' ? null : '') : el.value;
      root.querySelectorAll(`[data-key="${el.dataset.key}"][data-field="${name}"]`).forEach(other => {
        if (other === el) return;
        if (name === 'active') other.checked = el.checked; else other.value = el.value;
      });
    }

    async function load() {
      root.innerHTML = note('Loading…');
      try {
        const [r, g] = await Promise.all([api('get_rules'), api('get_goals')]);
        rules = r.rules;
        goals = g.goals;
        if (root.isConnected) render();
      } catch (err) {
        if (root.isConnected) root.innerHTML = note(`${esc(err.message)}<br><button type="button" data-retry class="mt-3 underline">Try again</button>`);
      }
    }

    const rememberGoal = el => {
      const row = goals.find(g => `${g.audience}/${g.track}` === el.dataset.goal);
      if (row) row[el.dataset.gfield] = el.value;
    };
    async function saveGoals(b) {
      b.disabled = true;
      b.textContent = 'Saving…';
      try {
        const data = await api('save_goals', {
          goals: goals.map(g => ({ audience: g.audience, track: g.track, goals: [g.goal1, g.goal2, g.goal3], names: [g.name1, g.name2, g.name3] })),
        });
        goals = data.goals;
        if (root.isConnected) render(null, { good: true, text: data.changed ? `Saved. ${data.changed} badge${data.changed === 1 ? '' : 's'} changed.` : 'Nothing to change.' });
      } catch (err) {
        if (root.isConnected) render(null, { text: err.message });
      }
      root.querySelector('[data-save-goals]')?.scrollIntoView({ block: 'nearest' });
    }

    root.addEventListener('input', e => { if (e.target.dataset.field) remember(e.target); if (e.target.dataset.goal) rememberGoal(e.target); });
    root.addEventListener('change', e => { if (e.target.dataset.field) remember(e.target); });
    root.addEventListener('click', async e => {
      const b = e.target.closest('[data-audience], [data-save], [data-retry], [data-save-goals]');
      if (!b) return;
      if (b.hasAttribute('data-save-goals')) { saveGoals(b); return; }
      if (b.dataset.audience) { audience = b.dataset.audience; render(); return; }
      if (b.hasAttribute('data-retry')) { load(); return; }
      b.disabled = true;
      b.textContent = 'Saving…';
      try {
        const data = await api('save_rules', { rules });
        rules = data.rules;
        if (root.isConnected) render({ good: true, text: data.changed ? `Saved. ${data.changed} rule${data.changed === 1 ? '' : 's'} changed.` : 'Nothing to change.' });
      } catch (err) {
        if (root.isConnected) render({ text: err.message });
      }
    });
    load();
  }

  window.CCPCTeacherXp = { mount, board, settings };
})();
