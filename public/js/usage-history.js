// "Usage History" in the menu, Super Admin only (the server checks too): who used the portals, from when to when.
(function () {
  'use strict';
  if (window.CCPCUsage) return;
  const uid = () => String((window.APP_USER && window.APP_USER.user_id) || '');
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(ms);
  const fmt = (v, o) => new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'Asia/Dhaka' }, o)).format(new Date(v));
  const date = v => fmt(v, { day: '2-digit', month: 'short', year: 'numeric' });
  const time = v => fmt(v, { hour: '2-digit', minute: '2-digit', hour12: true });
  const span = s => { const m = Math.round(s / 60); return m < 1 ? 'under 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  const length = r => r.ended_at ? span((new Date(r.ended_at) - new Date(r.started_at)) / 1000) : '';
  const until = r => r.ended_at ? time(r.ended_at) : 'not recorded';

  // Puts each opened page under the session it happened in (newest session first in `sessions`).
  function withPages(sessions, pages) {
    const out = sessions.map(s => Object.assign({ pages: [] }, s));
    const byUser = new Map();
    out.forEach(s => { if (s.ended_at) (byUser.get(s.user_id) || byUser.set(s.user_id, []).get(s.user_id)).push(s); });
    pages.forEach(p => {
      const at = new Date(p.at);
      const s = (byUser.get(p.user_id) || []).find(x => at - new Date(x.started_at) >= -90000 && at - new Date(x.ended_at) <= 300000);
      if (s) s.pages.push(p);
    });
    return out;
  }
  const pageList = s => s.pages.map(p => `${time(p.at)} ${p.page}`);

  const state = { kind: 'staff', from: day(Date.now() - 6 * 86400000), to: day(Date.now()), find: '' };
  let rows = [], asked = 0;

  async function api(body) {
    const res = await fetch('/api/usage-history', { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(Object.assign({ user_id: uid(), kind: state.kind, from: state.from, to: state.to }, body)) });
    const j = await res.json().catch(() => ({}));
    if (j.result !== 'success') throw new Error(j.message || 'Could not reach the server.');
    return j;
  }

  const tab = (k, label) => `<button type="button" data-uh-kind="${k}" class="px-4 py-2 rounded-xl text-sm font-bold ${state.kind === k ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'}">${label}</button>`;
  const box = () => document.getElementById('view-container');

  function open() {
    const app = window.CCPC_APP || {};
    if (!box()) return;
    if (app.nav) app.nav('nav-usage-history');
    if (app.header) app.header('Usage History', 'history');
    box().innerHTML = `<div class="flex flex-wrap gap-2 mb-3">${tab('staff', 'Staff')}${tab('student', 'Students')}</div>
      <div class="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-2 mb-3">
        <label class="text-xs text-slate-500">From<input type="date" id="uhFrom" value="${state.from}" class="block w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-800"></label>
        <label class="text-xs text-slate-500">To<input type="date" id="uhTo" value="${state.to}" class="block w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-800"></label>
        <input id="uhFind" value="${esc(state.find)}" placeholder="Search name, class or ID" class="col-span-2 sm:flex-1 px-3 py-2 rounded-xl border border-slate-200 text-sm">
        <button type="button" id="uhCsv" class="col-span-2 px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-bold">Download CSV</button>
      </div>
      <p class="text-xs text-slate-500 mb-3">A session ends after 5 minutes of no activity, and times are accurate to about 2 minutes. Sign-ins from before session recording started have no end time or pages.</p>
      <div id="uhList"></div>`;
    box().querySelectorAll('[data-uh-kind]').forEach(b => { b.onclick = () => { state.kind = b.dataset.uhKind; open(); }; });
    document.getElementById('uhFrom').onchange = e => { state.from = e.target.value; load(); };
    document.getElementById('uhTo').onchange = e => { state.to = e.target.value; load(); };
    document.getElementById('uhFind').oninput = e => { state.find = e.target.value; draw(); };
    document.getElementById('uhCsv').onclick = csv;
    load();
  }

  async function load() {
    const list = document.getElementById('uhList'), mine = ++asked;
    if (!list) return;
    list.innerHTML = '<p class="text-sm text-slate-400 p-3">Loading…</p>';
    try {
      const r = await api({ action: 'summary' });
      if (mine !== asked) return;
      rows = r.rows; draw();
    } catch (e) { if (mine === asked) list.innerHTML = `<p class="text-sm text-red-600 p-3">${esc(e.message)}</p>`; }
  }

  function draw() {
    const list = document.getElementById('uhList');
    if (!list) return;
    const q = state.find.trim().toLowerCase();
    const shown = rows.filter(r => !q || `${r.name} ${r.info} ${r.user_id}`.toLowerCase().includes(q));
    if (!shown.length) { list.innerHTML = '<p class="text-sm text-slate-400 p-3">No use recorded for this period.</p>'; return; }
    const last = r => `${date(r.last_at)}, ${time(r.last_at)}`;
    const total = r => Number(r.seconds) ? span(Number(r.seconds)) : '–';
    list.innerHTML = `<p class="text-xs font-bold text-slate-500 mb-2">${shown.length} ${state.kind === 'staff' ? 'staff' : 'students'}</p>
      <div class="sm:hidden space-y-2">${shown.map(r => `<div class="bg-white border border-slate-200 rounded-2xl p-3">
          <button type="button" data-uh-person="${esc(r.user_id)}" class="w-full text-left">
            <b class="text-sm text-slate-800">${esc(r.name)}</b><span class="block text-xs text-slate-400">${esc(r.info)} · ${esc(r.user_id)}</span>
            <span class="block text-xs text-slate-600 mt-1">${r.sessions} sessions · ${total(r)} · last ${last(r)}</span>
          </button><div data-uh-detail="${esc(r.user_id)}" class="hidden mt-2"></div></div>`).join('')}</div>
      <div class="max-sm:hidden bg-white border border-slate-200 rounded-2xl overflow-x-auto"><table class="w-full text-sm">
        <thead><tr class="text-left text-xs text-slate-500 bg-slate-50"><th class="px-3 py-2">Name</th><th class="px-3 py-2">${state.kind === 'staff' ? 'Designation' : 'Class'}</th><th class="px-3 py-2">ID</th><th class="px-3 py-2 text-right">Sessions</th><th class="px-3 py-2 text-right">Time used</th><th class="px-3 py-2">Last used</th></tr></thead>
        <tbody>${shown.map(r => `<tr data-uh-person="${esc(r.user_id)}" tabindex="0" class="border-t border-slate-100 cursor-pointer hover:bg-slate-50">
          <td class="px-3 py-2 font-bold text-slate-800">${esc(r.name)}</td><td class="px-3 py-2 text-slate-500">${esc(r.info)}</td><td class="px-3 py-2 text-slate-500">${esc(r.user_id)}</td>
          <td class="px-3 py-2 text-right">${r.sessions}</td><td class="px-3 py-2 text-right whitespace-nowrap">${total(r)}</td><td class="px-3 py-2 whitespace-nowrap">${last(r)}</td></tr>
          <tr class="hidden"><td colspan="6" class="px-3 pb-3 bg-slate-50" data-uh-detail="${esc(r.user_id)}"></td></tr>`).join('')}</tbody></table></div>`;
    list.querySelectorAll('[data-uh-person]').forEach(el => {
      el.onclick = () => person(el);
      if (el.tagName === 'TR') el.onkeydown = e => { if (e.key === 'Enter') person(el); };
    });
  }

  async function person(el) {
    const row = el.tagName === 'TR';
    const target = row ? el.nextElementSibling : el.nextElementSibling;
    const cell = row ? target.firstElementChild : target;
    if (!target.classList.toggle('hidden') && !cell.dataset.done) {
      cell.innerHTML = '<p class="text-xs text-slate-400 py-2">Loading…</p>';
      try {
        const r = await api({ action: 'person', person: el.dataset.uhPerson });
        cell.dataset.done = '1';
        cell.innerHTML = withPages(r.rows, r.pages).map(s => `<div class="py-1.5 border-t border-slate-100 text-xs">
          <div class="flex flex-wrap gap-x-4"><b class="text-slate-700">${date(s.started_at)}</b><span class="text-slate-600">${time(s.started_at)} – ${until(s)}</span><span class="text-slate-400">${length(s)}</span></div>
          ${s.pages.length ? `<div class="flex flex-wrap gap-1 mt-1">${pageList(s).map(t => `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${esc(t)}</span>`).join('')}</div>` : ''}</div>`).join('');
      } catch (e) { cell.innerHTML = `<p class="text-xs text-red-600 py-2">${esc(e.message)}</p>`; }
    }
  }

  async function csv() {
    const btn = document.getElementById('uhCsv');
    btn.disabled = true; btn.textContent = 'Preparing…';
    try {
      const r = await api({ action: 'all' });
      // A leading = + - @ would be run as a formula by spreadsheet programs.
      const q = v => { const t = String(v == null ? '' : v); return `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
      const lines = [['Name', state.kind === 'staff' ? 'Designation' : 'Class', 'ID', 'Date', 'From', 'To', 'Minutes', 'Pages']].concat(withPages(r.rows, r.pages).map(s =>
        [s.name, s.info, s.user_id, date(s.started_at), time(s.started_at), until(s), s.ended_at ? Math.round((new Date(s.ended_at) - new Date(s.started_at)) / 60000) : '', pageList(s).join('; ')]));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + lines.map(l => l.map(q).join(',')).join('\r\n')], { type: 'text/csv' }));
      a.download = `usage-${state.kind}-${state.from}-to-${state.to}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      if (r.cut) alert('Only the newest 50,000 sessions were included. Choose a shorter period for the rest.');
    } catch (e) { alert(e.message); }
    btn.disabled = false; btn.textContent = 'Download CSV';
  }

  window.CCPCUsage = { open };

  // Tells the server which page is on screen (its title), when it changes.
  let seen = '';
  setInterval(() => {
    const t = document.getElementById('content-header-title');
    const page = t && t.offsetParent !== null ? t.textContent.trim() : '';
    if (!uid()) { seen = ''; return; }
    if (document.hidden || !page || seen === `${uid()}|${page}|${Math.floor(Date.now() / 120000)}`) return;
    seen = `${uid()}|${page}|${Math.floor(Date.now() / 120000)}`; // repeated every 2 minutes so a new session gets its page
    api({ action: 'page', page }).catch(() => {});
  }, 3000);
  setInterval(() => {
    const link = document.getElementById('nav-usage-history');
    if (link) link.style.display = uid() === '12019183' ? '' : 'none';
  }, 1500);
})();
