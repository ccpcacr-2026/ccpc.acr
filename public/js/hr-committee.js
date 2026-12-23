/* Administration > People & access > HR Committee (Admin only).
   People who do part of the HR role's work without holding the HR role. Add them one by one or by picking an existing
   committee (the same way the Admission committee does), then choose for each person, area by area: None, View or Edit.
   Saved by the server (app/api/exec/route.js: getHrCommittee / saveHrCommitteeMember / removeHrCommitteeMember /
   pullHrCommitteeMembers), which also applies the areas on every request (_hrGrant in _execRefusal). */
(function () {
  'use strict';

  const LEVELS = [['none', 'None'], ['view', 'View'], ['edit', 'Edit']];
  const HINT = {
    accounts: 'Open Users and Register, create accounts, change roles and passwords (never an Admin’s).',
    registry: 'Open the staff registry and the ACR records.',
    personnel: 'Open anyone’s personnel record, edit profiles and photos.',
    categories: 'Change staff categories and designation groups.',
    committees: 'Create, edit, archive and delete committees, and read their chats.',
    recruitment: 'Open HR Admin: job circulars, the application form and the applicants. Edit also creates and changes circulars.',
  };
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let ctx = null, box = null, data = null, drafts = {}, pick = null;

  const shown = (m, k) => (drafts[m.user_id] && drafts[m.user_id][k]) || m.areas[k] || 'none';
  const dirty = m => !!drafts[m.user_id] && Object.keys(drafts[m.user_id]).some(k => drafts[m.user_id][k] !== (m.areas[k] || 'none'));

  function memberCard(m) {
    const d = dirty(m);
    const sel = Object.keys(data.areas).map(k => `
      <label class="flex flex-col gap-1 min-w-0">
        <span class="text-[11px] font-black text-slate-700 leading-tight">${esc(data.areas[k])}</span>
        <span class="text-[10px] text-slate-400 leading-snug">${esc(HINT[k] || '')}</span>
        <select data-hr-area="${esc(k)}" data-hr-user="${esc(m.user_id)}" class="mt-1 px-2.5 py-2 rounded-lg border text-xs font-black bg-white ${shown(m, k) === 'none' ? 'border-slate-200 text-slate-400' : shown(m, k) === 'edit' ? 'border-emerald-300 text-emerald-700' : 'border-blue-300 text-blue-700'}">
          ${LEVELS.map(([v, l]) => `<option value="${v}" ${shown(m, k) === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </label>`).join('');
    const none = Object.keys(data.areas).every(k => shown(m, k) === 'none');
    return `<div class="bg-white rounded-2xl border ${d ? 'border-amber-300' : 'border-slate-200'} shadow-sm p-4" data-hr-card="${esc(m.user_id)}">
      <div class="flex items-start justify-between gap-3 mb-3">
        <div class="min-w-0">
          <p class="font-black text-slate-800 text-sm truncate">${esc(m.name)}</p>
          <p class="text-[10px] text-slate-400 font-bold uppercase tracking-wide truncate">${esc(m.designation || '')} ${m.designation ? '· ' : ''}${esc(m.user_id)}</p>
          ${none ? '<p class="mt-1 text-[10px] font-bold text-amber-600">No permission yet. Choose below, then Save.</p>' : ''}
        </div>
        <button type="button" data-hr-remove="${esc(m.user_id)}" class="shrink-0 text-red-500 text-[11px] font-black">Remove</button>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-x-4 gap-y-3">${sel}</div>
      <div class="mt-3 flex items-center gap-3">
        <button type="button" data-hr-save="${esc(m.user_id)}" ${d ? '' : 'disabled'} class="px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest ${d ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-400'}">Save permissions</button>
        ${d ? '<span class="text-[10px] font-bold text-amber-600">Not saved yet</span>' : ''}
      </div>
    </div>`;
  }

  function staffMatches(text) {
    const t = String(text || '').trim().toLowerCase();
    if (t.length < 2) return [];
    const have = new Set(data.members.map(m => m.user_id));
    return (ctx.staff() || []).filter(s => !have.has(String(s.teacher_id)) && (String(s.full_name || '').toLowerCase().includes(t) || String(s.teacher_id).includes(t))).slice(0, 8);
  }

  function draw() {
    const committees = data.committees;
    box.innerHTML = `
      <div class="max-w-4xl space-y-5">
        <div>
          <h2 class="text-xl font-black text-slate-800 tracking-tight">HR Committee</h2>
          <p class="text-xs text-slate-500 font-semibold mt-1">People who do part of the HR work without holding the HR role. Add them, then choose for each person what they may do. The HR role itself does not change.</p>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-4">
          <div>
            <p class="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">Add the members of a committee</p>
            <div class="flex flex-col sm:flex-row gap-2">
              <select data-hr-committee class="flex-1 min-w-0 px-3 py-2.5 rounded-lg border border-slate-200 text-xs font-bold bg-white">
                <option value="">Pick a committee…</option>
                ${committees.map(c => `<option value="${c.id}">${esc(c.name)}${c.sub ? ' — ' + esc(c.sub) : ''} (${c.count} member${c.count === 1 ? '' : 's'})</option>`).join('')}
              </select>
              <button type="button" data-hr-pull class="px-4 py-2.5 rounded-lg bg-blue-600 text-white text-[10px] font-black uppercase tracking-widest whitespace-nowrap">Add its members</button>
            </div>
          </div>
          <div class="relative">
            <p class="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">Or add one person</p>
            <div class="flex flex-col sm:flex-row gap-2">
              <div class="relative flex-1 min-w-0">
                <input type="text" data-hr-search placeholder="Search staff by name or ID…" autocomplete="off" class="w-full px-3 py-2.5 rounded-lg border border-slate-200 text-xs font-bold bg-white outline-none focus:ring-2 focus:ring-blue-600" value="${pick ? esc(pick.full_name) : ''}">
                <div data-hr-drop class="hidden absolute z-30 top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-56 overflow-y-auto"></div>
              </div>
              <button type="button" data-hr-add class="px-4 py-2.5 rounded-lg bg-blue-600 text-white text-[10px] font-black uppercase tracking-widest whitespace-nowrap">Add to HR committee</button>
            </div>
          </div>
        </div>
        <div class="space-y-3">
          <p class="text-[10px] font-black uppercase tracking-widest text-slate-400">${data.members.length} member${data.members.length === 1 ? '' : 's'}</p>
          ${data.members.length ? data.members.map(memberCard).join('') : '<div class="bg-white rounded-2xl border border-dashed border-slate-300 text-center py-10 text-xs font-bold text-slate-400">Nobody yet. Add a committee or a person above.</div>'}
        </div>
      </div>`;
    if (window.lucide) window.lucide.createIcons();
  }

  async function load() {
    const r = await ctx.call('getHrCommittee', ctx.me());
    if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not load the HR committee.');
    data = r; drafts = {};
    draw();
  }

  async function act(fn, payload, okMsg) {
    try {
      const r = await ctx.call(fn, ctx.me(), payload);
      if (!r || r.result !== 'success') { ctx.toast((r && r.message) || 'That did not work.', 'error'); return null; }
      if (okMsg) ctx.toast(typeof okMsg === 'function' ? okMsg(r) : okMsg, 'success');
      return r;
    } catch (e) { ctx.toast((e && e.message) || 'Network error', 'error'); return null; }
  }

  function wire() {
    box.addEventListener('change', e => {
      const s = e.target.closest('[data-hr-area]');
      if (!s) return;
      const id = s.dataset.hrUser;
      (drafts[id] = drafts[id] || {})[s.dataset.hrArea] = s.value;
      const m = data.members.find(x => x.user_id === id);
      const card = box.querySelector(`[data-hr-card="${CSS.escape(id)}"]`);
      if (m && card) card.outerHTML = memberCard(m);
    });
    box.addEventListener('input', e => {
      const inp = e.target.closest('[data-hr-search]');
      if (!inp) return;
      pick = null;
      const drop = box.querySelector('[data-hr-drop]'), list = staffMatches(inp.value);
      drop.innerHTML = list.map(s => `<button type="button" data-hr-pick="${esc(s.teacher_id)}" class="w-full text-left px-3 py-2 hover:bg-slate-50 text-xs font-bold text-slate-700">${esc(s.full_name)} <span class="text-slate-400 font-semibold">· ${esc(s.teacher_id)}</span></button>`).join('');
      drop.classList.toggle('hidden', !list.length);
    });
    box.addEventListener('click', async e => {
      const p = e.target.closest('[data-hr-pick]');
      if (p) {
        pick = (ctx.staff() || []).find(s => String(s.teacher_id) === p.dataset.hrPick) || null;
        box.querySelector('[data-hr-search]').value = pick ? pick.full_name : '';
        box.querySelector('[data-hr-drop]').classList.add('hidden');
        return;
      }
      if (e.target.closest('[data-hr-add]')) {
        if (!pick) { ctx.toast('Pick a person from the list first.', 'error'); return; }
        const r = await act('saveHrCommitteeMember', { user_id: String(pick.teacher_id), areas: {} }, 'Added. Now choose what they may do.');
        if (r) { pick = null; await load(); }
        return;
      }
      if (e.target.closest('[data-hr-pull]')) {
        const id = box.querySelector('[data-hr-committee]').value;
        if (!id) { ctx.toast('Pick a committee first.', 'error'); return; }
        const r = await act('pullHrCommitteeMembers', { committee_ids: [id] }, r2 => `Added ${r2.added} member${r2.added === 1 ? '' : 's'}${r2.skipped ? `, ${r2.skipped} already on the list or without an account` : ''}. Now choose what each may do.`);
        if (r) await load();
        return;
      }
      const sv = e.target.closest('[data-hr-save]');
      if (sv && !sv.disabled) {
        const id = sv.dataset.hrSave, m = data.members.find(x => x.user_id === id);
        if (!m) return;
        const areas = {}; Object.keys(data.areas).forEach(k => { areas[k] = shown(m, k); });
        const r = await act('saveHrCommitteeMember', { user_id: id, areas }, 'Permissions saved.');
        if (r) { m.areas = areas; delete drafts[id]; draw(); if (ctx.onChange) ctx.onChange(); }
        return;
      }
      const rm = e.target.closest('[data-hr-remove]');
      if (rm) {
        const id = rm.dataset.hrRemove, m = data.members.find(x => x.user_id === id);
        if (!window.confirm(`Remove ${m ? m.name : id} from the HR committee? They lose these permissions at once.`)) return;
        const r = await act('removeHrCommitteeMember', { user_id: id }, 'Removed.');
        if (r) await load();
      }
    });
    document.addEventListener('click', e => { if (box && !e.target.closest('[data-hr-search],[data-hr-drop]')) { const d = box.querySelector('[data-hr-drop]'); if (d) d.classList.add('hidden'); } });
  }

  window.CCPCHrCommittee = {
    mount(el, c) {
      ctx = c;
      const fresh = box !== el;
      box = el;
      if (fresh) wire();
      box.innerHTML = '<p class="text-xs font-bold text-slate-400 py-10 text-center">Loading…</p>';
      return load().catch(e => { box.innerHTML = `<p class="text-xs font-bold text-red-500 py-10 text-center">${esc(e.message)}</p>`; });
    },
  };
})();
