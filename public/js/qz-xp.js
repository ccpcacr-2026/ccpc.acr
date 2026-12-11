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
        xpQuiet: action !== 'save_rules',
      });
      data = await res.json();
    } catch (_) {
      throw new Error('No connection. Check your internet and try again.');
    }
    if (!data || data.result !== 'success') throw new Error((data && data.message) || 'Something went wrong.');
    return data;
  }

  // ── XP & Leaderboard ──────────────────────────────────────────────────────

  const avatar = r => (safePhoto(r.photo)
    ? `<img src="${esc(safePhoto(r.photo))}" alt="" loading="lazy" class="w-10 h-10 rounded-full object-cover shrink-0">`
    : '');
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
        <span class="text-xs font-bold text-slate-600">${m.winners.map(w => `${MEDALS[w.place - 1] || ''} ${esc(w.name)} <small class="text-slate-400">${num(w.xp)}</small>`).join(' &nbsp; ')}</span>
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

  function board(container) {
    let period = 'all';
    let asked = 0;
    container.innerHTML = '<div class="max-w-3xl mx-auto space-y-3 pt-3 pb-24" data-xp-page><div data-xp-card></div><div class="space-y-3" data-xp-board></div></div>';
    const root = container.firstElementChild;
    mount(root.querySelector('[data-xp-card]'), myId());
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

  function settings(container) {
    let audience = 'teacher';
    let rules = [];
    container.innerHTML = '<div class="max-w-3xl mx-auto space-y-3 pt-3 pb-24" data-xp-settings></div>';
    const root = container.firstElementChild;

    function render(message) {
      root.innerHTML = `
        <div class="flex gap-2" role="group" aria-label="Whose rules">${button('Teachers', audience === 'teacher', 'data-audience="teacher"')}${button('Students', audience === 'student', 'data-audience="student"')}</div>
        <p class="text-xs font-bold text-slate-500">${audience === 'teacher'
    ? 'Teacher XP is worked out from saved records, so a new value also applies to what was done before.'
    : 'Student rewards already given stay as they were. Quiz-mark and streak XP follow the new value.'} Leave the daily limit blank for no limit.</p>
        ${rulesHtml(rules.filter(r => r.audience === audience))}
        <p class="text-sm font-bold ${message && message.good ? 'text-emerald-600' : 'text-rose-600'}" role="status" data-msg>${message ? esc(message.text) : ''}</p>
        <button type="button" data-save class="sticky bottom-2 w-full min-h-[48px] rounded-2xl bg-indigo-700 text-white text-sm font-black shadow-lg">Save changes</button>`;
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
        rules = (await api('get_rules')).rules;
        if (root.isConnected) render();
      } catch (err) {
        if (root.isConnected) root.innerHTML = note(`${esc(err.message)}<br><button type="button" data-retry class="mt-3 underline">Try again</button>`);
      }
    }

    root.addEventListener('input', e => { if (e.target.dataset.field) remember(e.target); });
    root.addEventListener('change', e => { if (e.target.dataset.field) remember(e.target); });
    root.addEventListener('click', async e => {
      const b = e.target.closest('[data-audience], [data-save], [data-retry]');
      if (!b) return;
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
