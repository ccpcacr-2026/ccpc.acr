// Teacher XP: the jar on a profile, the XP & Leaderboard page, and the Admin's
// XP pages and Study Zone Settings (with qz-setup.js). API: app/api/xp.
(function () {
  'use strict';
  const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => Math.round(Number(v) || 0).toLocaleString('en-US');
  const day = v => new Date(`${v}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  // tiny: on a phone the card is one slim line, so the profile below it gets the screen.
  function html(data, own, tiny) {
    const level = data.level;
    const rules = data.rules || [];
    const label = Object.fromEntries(rules.map(r => [r.key, r.label]));
    const slim = !tiny ? '' : `
      <button type="button" data-xp-more aria-expanded="false" aria-label="${own ? 'How I earn XP' : 'How this XP was earned'}" class="md:hidden w-full flex items-center gap-2 rounded-2xl text-white shadow" style="min-height:44px;padding:6px 12px 6px 7px;background:linear-gradient(135deg,#24124A,#6A3FD8)">
        <span class="grid place-items-center text-xs font-black shrink-0" style="width:30px;height:30px;border-radius:10px;background:#FACC15;color:#422006" aria-hidden="true">${level.number}</span>
        <span class="flex-1 min-w-0 text-left">
          <span class="flex items-baseline justify-between gap-2"><b class="text-xs font-black min-w-0">${esc(level.name)}</b><b class="text-xs font-black shrink-0" style="font-variant-numeric:tabular-nums">${num(data.total)} XP</b></span>
          <span class="block rounded-full overflow-hidden" style="height:4px;margin-top:3px;background:rgba(255,255,255,.22)"><span class="block h-full rounded-full" style="width:${level.progress}%;background:linear-gradient(90deg,#FACC15,#4ade80)"></span></span>
        </span>
        <span class="shrink-0 text-xs" style="opacity:.8" aria-hidden="true">▾</span>
      </button>`;
    return `${slim}
      <div class="${tiny ? 'max-md:hidden ' : ''}rounded-3xl p-4 md:p-5 text-white shadow-lg" style="background:linear-gradient(135deg,#24124A,#6A3FD8)">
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
      const tiny = el.id === 'xpCard';
      el.innerHTML = html(data, String(teacherId) === String(me), tiny);
      el.querySelectorAll('[data-xp-more]').forEach(b => b.addEventListener('click', () => {
        const detail = el.querySelector('[data-xp-detail]');
        detail.classList.toggle('hidden');
        el.querySelectorAll('[data-xp-more]').forEach(x => x.setAttribute('aria-expanded', String(!detail.classList.contains('hidden'))));
      }));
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

  // The crown a person holds, with the stars behind it, and every badge they have with the name of its highest star.
  const HEX = /^#[0-9a-f]{6}$/i;
  const crownSvg = (color, size = 16) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false" style="flex:none">
    <path d="M2.6 7.2 7.4 11 12 3.6 16.6 11l4.8-3.8-1.9 11.4h-15z" fill="${HEX.test(color) ? color : '#94a3b8'}" stroke="rgba(15,23,42,.55)" stroke-width="1.1" stroke-linejoin="round"/>
    <rect x="4.5" y="19.6" width="15" height="2.4" rx="1" fill="${HEX.test(color) ? color : '#94a3b8'}" stroke="rgba(15,23,42,.55)" stroke-width=".9"/></svg>`;
  const crownTag = r => (r.crown
    ? `<span class="inline-flex items-center gap-1 align-middle" title="${esc(r.crown.name)}, ${num(r.stars)} stars" data-crown>${crownSvg(r.crown.color, 16)}<small class="text-[10px] font-black text-slate-500">${esc(r.crown.name)} · ★${num(r.stars)}</small></span>`
    : (r.stars ? `<small class="text-[10px] font-black text-slate-500">★${num(r.stars)}</small>` : ''));
  const chips = r => {
    const list = [
      ...(r.badges || []).map(b => `<span class="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-900" data-badge>${esc(b.icon || '🏅')} ${esc(b.title)}${b.name ? ` · <b>${esc(b.name)}</b>` : ''} <i class="not-italic text-amber-500">${'★'.repeat(b.stars)}</i></span>`),
      ...(r.awards || []).map(a => `<span class="inline-flex items-center gap-1 rounded-full bg-fuchsia-50 border border-fuchsia-200 px-2 py-0.5 text-[10px] font-bold text-fuchsia-900" data-award ${a.reason ? `title="${esc(a.reason)}"` : ''}>${esc(a.icon || '🎖️')} ${esc(a.title)}</span>`),
    ];
    return list.length ? `<span class="flex flex-wrap gap-1 mt-1" data-chips>${list.join('')}</span>` : '';
  };

  function boardHtml(data, months, period) {
    const top = data.top || [];
    const me = data.me;
    const mine = data.me_row;
    const phoneRow = (r, extra) => `
      <li class="flex items-center gap-2 rounded-2xl border-2 p-2.5 ${r.me ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 bg-white'}" ${extra || ''}>
        <span class="w-8 shrink-0 text-center">${place(r)}</span>${avatar(r)}
        <span class="flex-1 min-w-0"><b class="block text-sm font-black text-slate-800 break-words">${esc(r.name)}${r.me ? ' (you)' : ''}</b><small class="block text-[11px] font-bold text-slate-400 break-words">${esc(r.about)}</small>${crownTag(r)}${chips(r)}</span>
        <b class="text-base font-black text-indigo-700 shrink-0" style="font-variant-numeric:tabular-nums">${num(r.xp)}</b>
      </li>`;
    const deskRow = (r, extra) => `
      <tr class="border-t border-slate-100 ${r.me ? 'bg-indigo-50' : ''}" ${extra || ''}>
        <td class="py-2.5 px-3 w-16 text-center">${place(r)}</td>
        <td class="py-2.5 px-3"><span class="flex items-center gap-3">${avatar(r)}<span class="min-w-0"><b class="text-sm font-black text-slate-800">${esc(r.name)}${r.me ? ' (you)' : ''}</b> ${crownTag(r)}${chips(r)}</span></span></td>
        <td class="py-2.5 px-3 text-xs font-bold text-slate-500">${esc(r.about)}</td>
        <td class="py-2.5 px-4 text-right text-base font-black text-indigo-700" style="font-variant-numeric:tabular-nums">${num(r.xp)}</td>
      </tr>`;
    // Further down than the list: the viewer's own place comes last, after a gap.
    const phone = top.map(r => phoneRow(r)).join('') + (mine ? `<li class="text-center text-slate-300 font-black leading-none" aria-hidden="true">⋮</li>${phoneRow(mine, 'data-board-me')}` : '');
    const desk = top.map(r => deskRow(r)).join('') + (mine ? `<tr class="border-t border-slate-100"><td colspan="4" class="py-1 text-center text-slate-300 font-black leading-none" aria-hidden="true">⋮</td></tr>${deskRow(mine, 'data-board-me')}` : '');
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
          <span class="flex-1 min-w-0"><b class="block text-sm font-black text-slate-800 break-words">${esc(r.name)}</b><small class="block text-[11px] font-bold text-slate-400 break-words">${esc(where(r))} · ${esc(r.student_id)}</small>${crownTag(r)}${chips(r)}</span>
          <b class="text-base font-black text-indigo-700 shrink-0" style="font-variant-numeric:tabular-nums">${num(r.xp)}</b>
        </li>`).join('')}</ol>
      <div class="max-md:hidden rounded-3xl border border-slate-200 bg-white overflow-hidden" data-students-desk>
        <table class="w-full text-left"><thead><tr class="text-[10px] font-black uppercase tracking-widest text-slate-400">
          <th class="py-3 px-3 text-center">Rank</th><th class="py-3 px-3">Student</th><th class="py-3 px-3">ID</th><th class="py-3 px-3">Class</th><th class="py-3 px-4 text-right">XP</th></tr></thead><tbody>${top.map(r => `
          <tr ${card(r)} class="border-t border-slate-100 cursor-pointer hover:bg-indigo-50">
            <td class="py-2.5 px-3 w-16 text-center">${r.xp > 0 ? place(r) : '<b class="text-sm font-black text-slate-300">–</b>'}</td>
            <td class="py-2.5 px-3"><span class="flex items-center gap-3">${avatar(r)}<span class="min-w-0"><b class="text-sm font-black text-slate-800">${esc(r.name)}</b> ${crownTag(r)}${chips(r)}</span></span></td>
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
        if (root.isConnected) root.querySelector('[data-xp-badges]').innerHTML = `<h3 class="text-sm font-black text-slate-700 mb-2">My badges</h3>${window.CCPCXpCounter.badgesHtml(data.tracks, data.awards)}`;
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

  // ── Study Zone Settings (Admin) ───────────────────────────────────────────

  const input = 'w-24 min-h-[40px] rounded-xl border border-slate-200 px-3 text-sm font-black text-slate-800';
  const field = (r, name, extra, look) => `<input type="number" step="1" inputmode="numeric" data-key="${esc(r.key)}" data-field="${name}" value="${r[name] === null ? '' : Number(r[name])}" class="${look || input}" ${extra}>`;
  const onBox = (r, look) => `<input type="checkbox" data-key="${esc(r.key)}" data-field="active" ${r.active ? 'checked' : ''} class="${look || 'w-6 h-6 accent-indigo-700'}" aria-label="Count ${esc(r.label)}">`;

  function rulesHtml(rules) {
    if (!rules.length) return note('No rules.');
    const phone = rules.map(r => `
      <li class="szs-rule">
        <label class="szs-rule-top"><b>${esc(r.label)}</b>${onBox(r, 'szs-switch')}</label>
        <div class="szs-rule-fields">
          <label><span>XP</span>${field(r, 'xp', '', 'szs-in szs-num')}</label>
          <label><span>Daily max</span>${field(r, 'daily_cap', 'min="0" placeholder="–"', 'szs-in szs-num')}</label>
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
      <ul class="md:hidden szs-list" data-rules-phone>${phone}</ul>
      <div class="max-md:hidden rounded-3xl border border-slate-200 bg-white overflow-hidden" data-rules-desk>
        <table class="w-full text-left"><thead><tr class="text-[10px] font-black uppercase tracking-widest text-slate-400">
          <th class="py-3 px-4">What is done</th><th class="py-3 px-3">XP</th><th class="py-3 px-3">Most XP per day</th><th class="py-3 px-4 text-center">Counted</th></tr></thead><tbody>${desk}</tbody></table>
      </div>`;
  }

  // The six badge measures: five goals and five badge names each.
  function goalsHtml(goals) {
    return goals.map(g => {
      const key = `${esc(g.audience)}/${esc(g.track)}`;
      return `
      <div class="szs-card" data-goal-card="${key}">
        <p class="szs-title">${esc(g.title)} <small>counted in ${esc(g.unit)}</small></p>
        <div class="szs-stars">${[1, 2, 3, 4, 5].map(n => `
          <div class="szs-star">
            <span aria-hidden="true">${'★'.repeat(n)}</span>
            <input type="text" maxlength="40" data-goal="${key}" data-gfield="name${n}" value="${esc(g[`name${n}`])}" aria-label="${esc(g.title)}: name of badge ${n}" class="szs-in">
            <input type="number" min="1" step="1" inputmode="numeric" data-goal="${key}" data-gfield="goal${n}" value="${g[`goal${n}`] === '' ? '' : Number(g[`goal${n}`])}" aria-label="${esc(g.title)}: goal for badge ${n}" class="szs-in szs-num">
          </div>`).join('')}</div>
      </div>`;
    }).join('');
  }

  // The settings page's own look. The app's phone rules make every checkbox and
  // button at least 44x44 and pad inputs heavily, so these are more specific.
  const SZS_CSS = `
    .szs{max-width:48rem;margin:0 auto;padding:6px 0 96px;display:flex;flex-direction:column;gap:10px}
    .szs button,.szs input,.szs select{min-width:0}
    .szs [data-part],.szs [data-goals],.szs section{display:flex;flex-direction:column;gap:8px}
    .szs-tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;padding:4px;border-radius:16px;background:rgba(100,116,139,.13)}
    .szs-tab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-height:52px;border:0;border-radius:12px;background:transparent;color:#475569;font-size:11px;font-weight:800;line-height:1.1;cursor:pointer}
    .szs-tab i{font-style:normal;font-size:17px;line-height:1}
    .szs-tab[aria-selected="true"]{background:#fff;color:#4338ca;box-shadow:0 1px 5px rgba(15,23,42,.14)}
    .szs-seg{display:flex;align-self:center;gap:2px;padding:3px;border-radius:999px;background:rgba(100,116,139,.13)}
    .szs-seg button{min-height:36px;padding:0 24px;border:0;border-radius:999px;background:transparent;color:#475569;font-size:12px;font-weight:800;cursor:pointer}
    .szs-seg button[aria-pressed="true"]{background:#4f46e5;color:#fff}
    .szs h3{margin:6px 0 0;font-size:15px;font-weight:900;color:#1e293b}
    .szs-help{margin:0;font-size:12px;line-height:1.45;font-weight:600;color:#64748b}
    .szs-card{border:1px solid #e2e8f0;border-radius:14px;background:#fff;padding:12px;min-width:0}
    .szs-card.editing{border-color:#a5b4fc}
    .szs-form{display:flex;flex-direction:column;gap:10px}
    .szs-title{margin:0;font-size:14px;font-weight:900;color:#1e293b;overflow-wrap:anywhere}
    .szs-title small{font-size:11px;font-weight:700;color:#94a3b8}
    .szs-label{display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:800;color:#64748b}
    .szs input.szs-in,.szs select.szs-in{width:100%;height:40px;min-height:40px!important;margin:0;padding:0 10px!important;border:1px solid #dbe3ee;border-radius:10px;background:#fff;color:#0f172a;font-size:14px!important;font-weight:700}
    .szs input.szs-in.szs-num{width:72px;flex:none;text-align:center;padding:0 4px!important}
    .szs input[type="checkbox"].szs-switch{-webkit-appearance:none;appearance:none;position:relative;flex:none;width:40px!important;height:24px!important;min-width:40px;min-height:24px;margin:0;padding:0;border:0;border-radius:999px;background:#cbd5e1;cursor:pointer;transition:background-color .15s}
    .szs input[type="checkbox"].szs-switch::after{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3);transition:transform .15s}
    .szs input[type="checkbox"].szs-switch:checked{background:#4f46e5}
    .szs input[type="checkbox"].szs-switch:checked::after{transform:translateX(16px)}
    .szs input[type="checkbox"].szs-switch:focus-visible{outline:2px solid #4f46e5;outline-offset:2px}
    .szs input[type="color"]{flex:none;width:40px;height:40px;min-height:40px;padding:0;border:0;border-radius:10px;background:none;cursor:pointer}
    .szs input[type="color"]::-webkit-color-swatch-wrapper{padding:0}
    .szs input[type="color"]::-webkit-color-swatch{border:1px solid rgba(15,23,42,.15);border-radius:10px}
    .szs-btn{flex:none;min-height:40px;padding:0 14px;border:1px solid #dbe3ee;border-radius:10px;background:#fff;color:#475569;font-size:12px;font-weight:800;cursor:pointer}
    .szs-btn.main{border-color:#4f46e5;background:#4f46e5;color:#fff}
    .szs-btn.danger{border-color:#fecdd3;color:#be123c}
    .szs-btn.add{width:100%;border:1px dashed #a5b4fc;background:rgba(238,242,255,.7);color:#4338ca}
    .szs-btn.save{width:100%;min-height:46px;font-size:14px}
    .szs-btn:disabled{opacity:.6}
    .szs-row{display:flex;align-items:center;gap:8px;min-width:0}
    .szs-row>.grow{flex:1;min-width:0}
    .szs-actions{display:flex;justify-content:flex-end;gap:8px}
    .szs-switch-line{display:flex;align-items:center;gap:8px;min-height:36px;font-size:13px;font-weight:700;color:#334155;cursor:pointer}
    .szs-list{list-style:none;margin:0;padding:0;border:1px solid #e2e8f0;border-radius:14px;background:#fff;overflow:hidden}
    .szs-rule{padding:10px 12px}
    .szs-rule+.szs-rule{border-top:1px solid #eef2f7}
    .szs-rule-top{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:30px;cursor:pointer}
    .szs-rule-top b{font-size:13px;line-height:1.35;font-weight:800;color:#1e293b}
    .szs-rule-fields{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:6px}
    .szs-rule-fields label{display:flex;align-items:center;gap:7px;font-size:11px;font-weight:800;color:#94a3b8}
    .szs-stars{display:flex;flex-direction:column;gap:6px;margin-top:8px}
    .szs-star{display:flex;align-items:center;gap:8px;min-width:0}
    .szs-star>span{flex:none;width:36px;font-size:11px;letter-spacing:-1px;color:#f59e0b}
    .szs-chips{display:flex;flex-wrap:wrap;gap:6px}
    .szs-chip{min-height:36px;min-width:44px;padding:0 12px;border:1px solid #dbe3ee;border-radius:999px;background:#fff;color:#475569;font-size:12px;font-weight:800;cursor:pointer}
    .szs-chip[aria-pressed="true"]{border-color:#4f46e5;background:#4f46e5;color:#fff}
    .szs-tag{display:inline-block;border-radius:999px;padding:2px 9px;background:#eef2ff;color:#4338ca;font-size:11px;font-weight:800}
    .szs-icons{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}
    .szs-icons button{min-height:40px;padding:0;border:1px solid #e2e8f0;border-radius:10px;background:#fff;font-size:18px;cursor:pointer}
    .szs-icons button[aria-pressed="true"]{border:2px solid #4f46e5;background:#eef2ff}
    .szs-error:empty{display:none}
    .szs-error{margin:0;font-size:13px;font-weight:700;color:#e11d48}
    @media (min-width:768px){
      .szs-tab{flex-direction:row;gap:8px;min-height:44px;font-size:13px}
      .szs-stars{flex-direction:row}
      .szs-star{flex:1;flex-direction:column;align-items:stretch;gap:6px}
      .szs-star>span{width:auto}
      .szs .szs-star input.szs-in.szs-num{width:100%}
      .szs-icons{grid-template-columns:repeat(12,minmax(0,1fr))}
      .szs-btn.save{width:auto;align-self:flex-end;padding:0 32px}
    }`;
  function addSettingsCss() {
    if (document.getElementById('szs-css')) return;
    const style = document.createElement('style');
    style.id = 'szs-css';
    style.textContent = SZS_CSS;
    document.head.appendChild(style);
  }

  // Study Zone Settings: points, badges, crowns and reviewers.
  // Class XP: regular classes and adjusted classes count only from the day the Admin starts it.
  async function classXpCall(action, payload) {
    const me = (window.APP_USER && window.APP_USER.user_id) || '';
    const res = await fetch('/api/distribute', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, user_id: me, payload: payload || {} }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.result !== 'success') throw new Error(j.message || 'Something went wrong. Please try again.');
    return j;
  }
  async function classXpCard(box) {
    if (!box) return;
    const dateText = v => new Date(`${v}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    let c;
    try { c = await classXpCall('class_xp_get'); } catch (err) { box.innerHTML = ''; return; }
    if (!box.isConnected) return;
    box.innerHTML = `<div class="rounded-3xl border border-slate-200 bg-white p-4 md:p-5">
      <h3 class="text-sm font-black text-slate-800">Counting class XP</h3>
      <p class="text-xs font-bold text-slate-500 mt-1" style="line-height:1.55">Every regular class in the routine earns the teacher its XP (rule above). An adjusted class earns more: the amount for "marked as taught", or the lower one when it is not marked. Holidays and periods where the teacher was absent are not counted. A rejected "taught" mark takes nothing back.</p>
      <p class="text-sm font-black mt-3 ${c.start_date ? 'text-emerald-700' : 'text-amber-700'}">${c.start_date ? `Counting since ${dateText(c.start_date)}` : 'Not started yet. No class XP is given.'}</p>
      <div class="flex flex-wrap items-end gap-3 mt-3">
        <label class="text-[11px] font-black text-slate-500 flex flex-col gap-1">${c.start_date ? 'Change the start date' : 'Start counting from'}<input type="date" data-cx-date value="${esc(c.start_date || c.today)}" class="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-800" style="min-height:44px"></label>
        <button type="button" data-cx-start class="szs-btn main" style="min-height:44px">${c.start_date ? 'Change date' : 'Start counting'}</button>
      </div>
      <p class="text-[11px] font-bold text-slate-400 mt-2" style="line-height:1.5">Days are counted once they are over. Dates before today use the routine as it is now. Setting the date again recounts from the new date.</p>
      <p class="text-sm font-bold mt-2" role="status" data-cx-msg></p></div>`;
    const btn = box.querySelector('[data-cx-start]'), msg = box.querySelector('[data-cx-msg]');
    btn.addEventListener('click', async () => {
      const d = box.querySelector('[data-cx-date]').value;
      if (!d) { msg.className = 'text-sm font-bold mt-2 text-rose-600'; msg.textContent = 'Pick a date first.'; return; }
      if (!window.confirm(`${c.start_date ? 'Change the start date to' : 'Start counting class XP from'} ${dateText(d)}? Teachers' XP totals will change.`)) return;
      btn.disabled = true;
      try { await classXpCall('class_xp_start', { start_date: d }); await classXpCard(box); } catch (err) { msg.className = 'text-sm font-bold mt-2 text-rose-600'; msg.textContent = err.message; btn.disabled = false; }
    });
  }

  // The adjustment policy (Admin): what each cause of an adjustment does to the teacher's own class XP.
  async function adjustPolicyCard(box) {
    if (!box) return;
    let r;
    try { r = await classXpCall('adjust_policy_get'); } catch (err) { box.innerHTML = ''; return; }
    if (!box.isConnected) return;
    const pol = r.policy;
    const row = c => `<div class="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 border-t border-slate-100">
        <span class="text-sm font-black text-slate-800" style="flex:1 1 190px">${esc(c.label)}</span>
        <label class="text-xs font-bold text-slate-600 flex items-center gap-2" style="min-height:44px"><input type="checkbox" data-ap-keep="${c.key}" ${pol.causes[c.key].keep_xp ? 'checked' : ''}> His own classes still count</label>
        ${c.duty ? `<label class="text-xs font-bold text-slate-600 flex items-center gap-2" style="min-height:44px"><input type="checkbox" data-ap-bonus="${c.key}" ${pol.causes[c.key].bonus ? 'checked' : ''}> Duty bonus</label>` : ''}
      </div>`;
    box.innerHTML = `<div class="rounded-3xl border border-slate-200 bg-white p-4 md:p-5">
      <h3 class="text-sm font-black text-slate-800">Adjustments and duty</h3>
      <p class="text-xs font-bold text-slate-500 mt-1" style="line-height:1.55">When Cord adjusts a teacher, the cause decides what happens to the teacher's own class XP. The covering teacher always gets the adjusted-class XP. The duty bonus amount is the rule "Bonus for an extra duty" above.</p>
      <div class="mt-2">${r.causes.map(row).join('')}</div>
      <div class="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
        <label class="text-xs font-bold text-slate-600 flex flex-col gap-1">The duty bonus is given
          <select data-ap-mode class="szs-in" style="min-height:44px"><option value="once" ${pol.duty_bonus_mode === 'once' ? 'selected' : ''}>once for the whole duty</option><option value="period" ${pol.duty_bonus_mode === 'period' ? 'selected' : ''}>for every period of the duty</option></select></label>
        <label class="text-xs font-bold text-slate-600 flex items-center gap-2" style="min-height:44px"><input type="checkbox" data-ap-exam ${pol.pause_on_exam ? 'checked' : ''}> A class sitting an exam has no regular classes that day (no class XP)</label>
      </div>
      <button type="button" data-ap-save class="szs-btn main" style="min-height:44px;margin-top:6px">Save</button>
      <p class="text-sm font-bold mt-2" role="status" data-ap-msg></p></div>`;
    const btn = box.querySelector('[data-ap-save]'), msg = box.querySelector('[data-ap-msg]');
    btn.addEventListener('click', async () => {
      const policy = { causes: {}, duty_bonus_mode: box.querySelector('[data-ap-mode]').value, pause_on_exam: box.querySelector('[data-ap-exam]').checked };
      r.causes.forEach(c => { policy.causes[c.key] = { keep_xp: box.querySelector(`[data-ap-keep="${c.key}"]`).checked, bonus: c.duty ? box.querySelector(`[data-ap-bonus="${c.key}"]`).checked : false }; });
      btn.disabled = true;
      try { await classXpCall('adjust_policy_set', { policy }); msg.className = 'text-sm font-bold mt-2 text-emerald-600'; msg.textContent = 'Saved. Days that are not counted yet follow this.'; }
      catch (err) { msg.className = 'text-sm font-bold mt-2 text-rose-600'; msg.textContent = err.message; }
      btn.disabled = false;
    });
  }

  function settings(container) {
    let audience = 'teacher';
    let tab = 'points';
    let rules = [];
    let goals = [];
    let setup = null;
    addSettingsCss();
    container.innerHTML = '<div class="szs" data-xp-settings></div>';
    const root = container.firstElementChild;

    const TABS = [['points', '⚡', 'Points'], ['badges', '🏅', 'Badges'], ['crowns', '👑', 'Crowns'], ['reviewers', '✅', 'Reviewers'], ['subjects', '📘', 'Questions & Lessons']];
    const who = (key, text) => `<button type="button" data-audience="${key}" aria-pressed="${audience === key}">${text}</button>`;
    const head = () => `
      <div class="szs-tabs" role="tablist" data-setup-tabs>${TABS.map(([key, icon, text]) => `<button type="button" role="tab" class="szs-tab" aria-selected="${tab === key}" data-setup="${key}"><i aria-hidden="true">${icon}</i>${text}</button>`).join('')}</div>
      ${tab === 'reviewers' || tab === 'subjects' ? '' : `<div class="szs-seg" role="group" aria-label="Whose settings">${who('teacher', 'Teachers')}${who('student', 'Students')}</div>`}`;

    // A fresh box each time, so a part never keeps an earlier part's listeners.
    function part(name) {
      const box = document.createElement('div');
      box.dataset.part = name;
      root.appendChild(box);
      window.CCPCStudySetup[name](box, {
        audience, data: setup, api,
        reload: async () => { setup = await api('get_setup'); const y = window.scrollY; render(); window.scrollTo(0, y); },
      });
    }

    function render(message, badgeMessage) {
      if (tab === 'crowns' || tab === 'reviewers' || tab === 'subjects') {
        root.innerHTML = head();
        part(tab);
        return;
      }
      if (tab === 'badges') {
        root.innerHTML = head() + `
          <h3>The six standard badges</h3>
          <p class="szs-help">Each has five stars. Each goal must be bigger than the one before.</p>
          <div data-goals>${goalsHtml(goals.filter(g => g.audience === audience))}</div>
          <p class="text-sm font-bold ${badgeMessage && badgeMessage.good ? 'text-emerald-600' : 'text-rose-600'}" role="status" data-goal-msg>${badgeMessage ? esc(badgeMessage.text) : ''}</p>
          <button type="button" data-save-goals class="szs-btn main save">Save standard badges</button>`;
        part('badges');
        return;
      }
      root.innerHTML = head() + `
        <p class="szs-help">${audience === 'teacher'
    ? 'Teacher XP is worked out from saved records, so a new value also applies to what was done before.'
    : 'Student rewards already given stay as they were. Quiz-mark and streak XP follow the new value.'} Leave the daily limit blank for no limit.</p>
        ${rulesHtml(rules.filter(r => r.audience === audience))}
        <p class="text-sm font-bold ${message && message.good ? 'text-emerald-600' : 'text-rose-600'}" role="status" data-msg>${message ? esc(message.text) : ''}</p>
        <button type="button" data-save class="szs-btn main save">Save changes</button>
        ${audience === 'teacher' ? '<div data-classxp class="mt-6"></div><div data-adjpolicy class="mt-4"></div>' : ''}`;
      if (audience === 'teacher') { classXpCard(root.querySelector('[data-classxp]')); adjustPolicyCard(root.querySelector('[data-adjpolicy]')); }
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
        const [r, g, s] = await Promise.all([api('get_rules'), api('get_goals'), api('get_setup')]);
        rules = r.rules;
        goals = g.goals;
        setup = s;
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
          goals: goals.map(g => ({ audience: g.audience, track: g.track, goals: [g.goal1, g.goal2, g.goal3, g.goal4, g.goal5], names: [g.name1, g.name2, g.name3, g.name4, g.name5] })),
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
      const b = e.target.closest('[data-setup], [data-audience], [data-save], [data-retry], [data-save-goals]');
      if (!b) return;
      if (b.dataset.setup) { tab = b.dataset.setup; render(); return; }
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
