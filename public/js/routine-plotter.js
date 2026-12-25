// "Routine Plotter" in the menu: shown only to people with access. The plotter itself runs in a frame.
(function () {
  'use strict';
  if (window.CCPCPlotter) return;
  let forUser = '', level = null, manage = false;

  const uid = () => String((window.APP_USER && window.APP_USER.user_id) || '');
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function api(body) {
    const res = await fetch('/api/routine-plotter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ user_id: uid() }, body)), cache: 'no-store' });
    const j = await res.json().catch(() => ({}));
    if (j.result !== 'success') throw new Error(j.message || 'Could not reach the server.');
    return j;
  }
  const link = () => document.getElementById('nav-routine-plotter');

  async function check() {
    const id = uid();
    if (link()) link().style.display = level || manage ? '' : 'none';
    if (id === forUser) return;
    forUser = id; level = null; manage = false;
    if (link()) link().style.display = 'none';
    if (!id) return;
    try { const r = await api({ action: 'mine' }); level = r.level; manage = !!r.manage; } catch (_) { forUser = ''; return; }
    if (link()) link().style.display = level || manage ? '' : 'none';
  }

  async function open() {
    const app = window.CCPC_APP || {}, box = document.getElementById('view-container');
    if (!box) return;
    if (app.nav) app.nav('nav-routine-plotter');
    if (app.header) app.header('Routine Plotter', 'calendar-cog');
    box.innerHTML = '<p class="text-sm text-slate-400 p-6">Loading…</p>';
    try {
      const r = await api({ action: 'open' });
      const off = !r.level;
      box.innerHTML = `<div class="flex flex-wrap items-center gap-2 mb-2">
          <span class="text-xs font-bold px-3 py-1.5 rounded-full ${off ? 'bg-amber-100 text-amber-800' : r.level === 'edit' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}">${off ? 'Switched off' : r.level === 'edit' ? 'View &amp; edit' : 'View only'}</span>
          <span class="flex-1"></span>
          ${off ? '' : '<a href="/routine-plotter/index.html" target="_blank" rel="noopener" class="text-xs font-bold px-3 py-2 rounded-xl bg-slate-100 text-slate-700">Open full screen</a>'}
          ${r.manage ? '<button type="button" id="rpWho" class="text-xs font-bold px-3 py-2 rounded-xl bg-blue-600 text-white">Access settings</button>' : ''}
        </div>
        <div id="rpPeople" class="${off ? '' : 'hidden '}mb-3"></div>
        ${off ? '' : '<iframe title="Routine Plotter" src="/routine-plotter/index.html" class="w-full rounded-2xl border border-slate-200 bg-white" style="height:calc(100dvh - 170px);min-height:420px"></iframe>'}`;
      const panel = document.getElementById('rpPeople'), who = document.getElementById('rpWho');
      if (off) drawPeople(panel);
      if (who) who.onclick = () => { panel.classList.toggle('hidden'); if (!panel.classList.contains('hidden')) drawPeople(panel); };
    } catch (e) { box.innerHTML = `<p class="text-sm text-red-600 p-6">${esc(e.message)}</p>`; }
  }

  async function drawPeople(box) {
    box.innerHTML = '<p class="text-sm text-slate-400 p-3">Loading…</p>';
    let d;
    try { d = await api({ action: 'list' }); } catch (e) { box.innerHTML = `<p class="text-sm text-red-600 p-3">${esc(e.message)}</p>`; return; }
    const by = new Map(d.people.map(p => [p.id, p]));
    const label = id => { const p = by.get(id) || {}; return `<b class="text-slate-800">${esc(p.name || id)}</b> <span class="text-slate-400 text-xs">${esc(p.designation || id)}</span>`; };
    const chosen = Object.keys(d.picked);
    box.innerHTML = `<div class="bg-white border border-slate-200 rounded-2xl p-4 text-sm">
      <div class="flex items-center gap-3 pb-3 mb-3 border-b border-slate-100">
        <div class="flex-1 min-w-0"><b class="text-slate-800">Routine Plotter is ${d.enabled ? 'on' : 'off'}</b>
          <p class="text-xs text-slate-500">${d.enabled ? 'The people below can use it.' : 'Nobody can use it until you turn it on.'}</p></div>
        <button type="button" id="rpSwitch" class="px-4 py-2 rounded-xl font-bold whitespace-nowrap ${d.enabled ? 'bg-slate-100 text-slate-700' : 'bg-emerald-600 text-white'}">${d.enabled ? 'Turn off' : 'Turn on'}</button>
      </div>
      <p class="text-slate-500 text-xs mb-3">When on: Admins can use it. Members of a committee with “Routine” in its name can view and edit${d.committee.length ? ` (${d.committee.length} now)` : ' (there is no such committee yet)'}. Add anyone else here.</p>
      <div class="flex flex-col sm:flex-row gap-2 mb-3">
        <input id="rpName" list="rpList" placeholder="Type a name or ID" class="flex-1 px-3 py-2 rounded-xl border border-slate-200">
        <datalist id="rpList">${d.people.map(p => `<option value="${esc(p.id)}">${esc(p.name)} ${esc(p.designation)}</option>`).join('')}</datalist>
        <select id="rpLevel" class="px-3 py-2 rounded-xl border border-slate-200"><option value="edit">View &amp; edit</option><option value="view">View only</option></select>
        <button type="button" id="rpAdd" class="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold">Add</button>
      </div>
      <p id="rpMsg" class="text-xs text-red-600 mb-2"></p>
      ${chosen.length ? chosen.map(id => `<div class="flex items-center gap-2 py-2 border-t border-slate-100"><div class="flex-1 min-w-0">${label(id)}</div>
        <span class="text-xs text-slate-500 whitespace-nowrap">${d.picked[id] === 'edit' ? 'View &amp; edit' : 'View only'}</span>
        <button type="button" data-rp-remove="${esc(id)}" class="text-xs font-bold text-red-600 px-2 py-2">Remove</button></div>`).join('') : '<p class="text-slate-400 text-xs border-t border-slate-100 pt-2">Nobody added yet.</p>'}
    </div>`;
    const set = async (person, lvl) => {
      try { await api({ action: 'set', person, level: lvl, user_id: '' }); drawPeople(box); }
      catch (e) { box.querySelector('#rpMsg').textContent = e.message; }
    };
    box.querySelector('#rpSwitch').onclick = async () => {
      try { await api({ action: 'enable', on: !d.enabled }); open(); }
      catch (e) { box.querySelector('#rpMsg').textContent = e.message; }
    };
    box.querySelector('#rpAdd').onclick = () => {
      const typed = box.querySelector('#rpName').value.trim().toLowerCase();
      const p = d.people.find(x => x.id.toLowerCase() === typed) || d.people.find(x => x.name.toLowerCase() === typed);
      if (!p) { box.querySelector('#rpMsg').textContent = 'Pick a person from the list.'; return; }
      set(p.id, box.querySelector('#rpLevel').value);
    };
    box.querySelectorAll('[data-rp-remove]').forEach(b => { b.onclick = () => set(b.dataset.rpRemove, ''); });
  }

  window.CCPCPlotter = { open };
  setInterval(check, 1500);
})();
