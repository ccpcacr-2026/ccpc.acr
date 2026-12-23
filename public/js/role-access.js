/* Administration > People & access > Role Access (Super Admin only).
   For each role, what it may do in each module: None, View, Act, Edit own, Edit, Delete. Each level includes the
   ones before it. The Super Admin can also make custom roles and change the Admin role.
   Saved by the server (app/api/exec/route.js: getRoleAccess / saveRoleAccess / createCustomRole / deleteCustomRole),
   which refuses everyone else. Where it takes effect today:
     - the menu: a module is shown to a role when its level is View or higher (_isModuleVisibleForRole in app.js)
     - the server checks of the modules marked "Enforced" (ENFORCED below, and _roleAllows in the exec route)
   A cell nobody has set keeps its old behaviour (the old Module Access table), shown here as "default". */
(function () {
  'use strict';

  const LEVELS = [
    ['none', 'None', 'No access'],
    ['view', 'View', 'Can open and look'],
    ['act', 'Act', 'Can do the module’s actions (mark, submit, approve, send) but not change the records'],
    ['edit_own', 'Edit own', 'Can change what they created themselves'],
    ['edit', 'Edit', 'Can change anyone’s records'],
    ['delete', 'Delete', 'Everything, including deleting'],
  ];
  // Modules whose server checks read this table today. The others follow the menu only for now.
  const ENFORCED = new Set(['id_card_process', 'exam_committee', 'payroll_admin']);

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let ctx = null, box = null, perms = {}, custom = [], role = 'Teacher', drafts = {}, creating = false, busy = false;
  const opened = new Set();   // modules whose full list of names is expanded
  const LABEL = { 1: 'View', 2: 'Act', 3: 'Edit own', 4: 'Edit', 5: 'Delete' };
  const SHOW = 8;

  const allRoles = () => [...ctx.roles(), ...custom.filter(n => !ctx.roles().includes(n))];
  function effective(r, mod) {
    const explicit = perms[r] && perms[r][mod];
    if (explicit) return { level: explicit, isDefault: false };
    return { level: ctx.legacyVisible(mod, r) ? 'delete' : 'none', isDefault: true };
  }
  const shown = (r, mod) => ((drafts[r] || {})[mod]) || effective(r, mod).level;
  const changes = r => Object.keys(drafts[r] || {}).length;

  function chips() {
    return allRoles().map(r => {
      const on = r === role, dirty = changes(r) > 0, isCustom = custom.includes(r);
      return `<button type="button" data-ra-role="${esc(r)}" class="shrink-0 px-3 py-1.5 rounded-full text-[11px] font-black border ${on ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}">${esc(r)}${isCustom ? ' <span class="opacity-70">• custom</span>' : ''}${dirty ? ' <span class="text-amber-400">●</span>' : ''}</button>`;
    }).join('');
  }

  // Tiny line under a module: who can open it right now, grouped by level, using the levels as they are on screen
  // (unsaved changes included), so the effect of a change shows before saving.
  function people(mod) {
    if (!ctx.people) return '';
    const list = ctx.people(mod.key, r => shown(r, mod.key));
    if (!list.length) return '<p class="mt-1 text-[9.5px] leading-snug text-slate-400">Nobody has access.</p>';
    const all = opened.has(mod.key), cut = all ? list : list.slice(0, SHOW);
    const groups = {};
    cut.forEach(p => { (groups[p.level] = groups[p.level] || []).push(p.name); });
    const txt = [5, 4, 3, 2, 1].filter(l => groups[l]).map(l => `<b class="font-black text-slate-500">${LABEL[l]}</b> ${groups[l].map(esc).join(', ')}`).join(' \u00b7 ');
    const more = list.length > SHOW ? ` <button type="button" data-ra-more="${esc(mod.key)}" class="font-black text-blue-600">${all ? 'show less' : `+${list.length - SHOW} more`}</button>` : '';
    return `<p class="mt-1 text-[9.5px] leading-snug text-slate-400 break-words">${txt}${more}</p>`;
  }

  function row(mod) {
    const eff = effective(role, mod.key);
    const cur = shown(role, mod.key);
    const edited = !!(drafts[role] && drafts[role][mod.key]);
    const badge = ENFORCED.has(mod.key)
      ? '<span class="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700" title="The server checks this level">Enforced</span>'
      : '<span class="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-500" title="Today this only decides who sees the menu item">Menu only</span>';
    const seg = LEVELS.map(([k, label, tip]) => `<button type="button" title="${esc(tip)}" data-ra-set="${esc(mod.key)}" data-lvl="${k}" class="px-2.5 py-1.5 text-[10.5px] font-black border-y border-r first:border-l first:rounded-l-lg last:rounded-r-lg ${cur === k ? (k === 'none' ? 'bg-slate-700 text-white border-slate-700' : 'bg-blue-600 text-white border-blue-600') : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'}">${label}</button>`).join('');
    const sel = `<select data-ra-sel="${esc(mod.key)}" class="w-full px-2 py-1.5 rounded-lg border ${edited ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'} text-[11px] font-bold">${LEVELS.map(([k, label]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${label}</option>`).join('')}</select>`;
    return `<div class="px-3 py-2.5 border-t border-slate-100 first:border-t-0 ${edited ? 'bg-amber-50/50' : ''}">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div class="min-w-0 flex-1 basis-40">
          <p class="font-black text-slate-800 text-[13px] leading-tight">${esc(mod.label)}</p>
          <p class="mt-0.5 flex items-center gap-1.5">${badge}${eff.isDefault && !edited ? '<span class="text-[9px] font-bold uppercase tracking-wider text-slate-400">default</span>' : ''}</p>
          ${people(mod)}
        </div>
        <div class="flex max-md:hidden">${seg}</div>
        <div class="md:hidden w-36">${sel}</div>
      </div></div>`;
  }

  function render() {
    if (!box) return;
    const n = changes(role), isCustom = custom.includes(role);
    box.innerHTML = `
      <div class="bg-white rounded-3xl border border-slate-200 shadow-sm p-4 md:p-5">
        <div class="flex flex-wrap items-start justify-between gap-3 mb-3">
          <div>
            <p class="font-black text-slate-800 text-sm">Role Access</p>
            <p class="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">Super Admin only · what each role may do in each module</p>
          </div>
          <button type="button" data-ra-new class="px-3 py-2 rounded-xl bg-slate-900 text-white text-[11px] font-black">+ New custom role</button>
        </div>
        ${creating ? `<div class="mb-3 p-3 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-end gap-2">
          <label class="flex-1 min-w-[160px]"><span class="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Role name</span><input data-ra-name maxlength="40" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold" placeholder="e.g. Lab Assistant"></label>
          <label class="min-w-[160px]"><span class="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Start from</span><select data-ra-from class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold"><option value="">Nothing (all None)</option>${allRoles().map(r => `<option value="${esc(r)}">${esc(r)}</option>`).join('')}</select></label>
          <button type="button" data-ra-create class="px-4 py-2 rounded-xl bg-blue-600 text-white text-[11px] font-black">Create</button>
          <button type="button" data-ra-cancel class="px-3 py-2 rounded-xl text-[11px] font-black text-slate-500">Cancel</button>
        </div>` : ''}
        <div class="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1">${chips()}</div>
        ${role === 'Admin' ? '<div class="mt-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800">You are changing the Admin role. It decides which menus an Admin sees and the modules marked Enforced. Admins still keep their other server-side powers, and you are never limited by this table.</div>' : ''}
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <span class="text-[10px] font-black uppercase tracking-widest text-slate-400">Set every module to</span>
          <select data-ra-bulk class="px-2 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold bg-white"><option value="">Choose…</option>${LEVELS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
          <span class="text-[10px] text-slate-400 font-bold">${LEVELS.map(l => `<b>${l[1]}</b>: ${esc(l[2])}`).slice(1).join(' · ')}</span>
        </div>
        <div class="mt-3 rounded-2xl border border-slate-200 overflow-hidden">${ctx.registry.map(row).join('')}</div>
        <div class="sticky bottom-2 mt-3 flex flex-wrap items-center gap-2 p-2.5 rounded-2xl bg-white/95 border border-slate-200 shadow-lg">
          <span class="text-[11px] font-black ${n ? 'text-amber-600' : 'text-slate-400'}">${n ? `${n} unsaved change${n === 1 ? '' : 's'} for ${esc(role)}` : 'No changes'}</span>
          <span class="flex-1"></span>
          ${isCustom ? '<button type="button" data-ra-del class="px-3 py-2 rounded-xl text-[11px] font-black text-red-600 border border-red-200">Delete role</button>' : ''}
          <button type="button" data-ra-discard class="px-3 py-2 rounded-xl text-[11px] font-black text-slate-500 border border-slate-200" ${n ? '' : 'disabled'}>Discard</button>
          <button type="button" data-ra-save class="px-4 py-2 rounded-xl text-[11px] font-black bg-blue-600 text-white disabled:opacity-40" ${n && !busy ? '' : 'disabled'}>${busy ? 'Saving…' : 'Save ' + esc(role)}</button>
        </div>
      </div>`;
  }

  const setDraft = (mod, lvl) => {
    drafts[role] = drafts[role] || {};
    if (lvl === effective(role, mod).level) delete drafts[role][mod]; else drafts[role][mod] = lvl;
  };

  async function onClick(e) {
    const t = e.target;
    const pick = t.closest('[data-ra-role]');
    if (pick) { role = pick.dataset.raRole; render(); return; }
    const more = t.closest('[data-ra-more]');
    if (more) { const k = more.dataset.raMore; if (opened.has(k)) opened.delete(k); else opened.add(k); render(); return; }
    const set = t.closest('[data-ra-set]');
    if (set) { setDraft(set.dataset.raSet, set.dataset.lvl); render(); return; }
    if (t.closest('[data-ra-new]')) { creating = !creating; render(); return; }
    if (t.closest('[data-ra-cancel]')) { creating = false; render(); return; }
    if (t.closest('[data-ra-discard]')) { delete drafts[role]; render(); return; }
    if (t.closest('[data-ra-create]')) return create();
    if (t.closest('[data-ra-save]')) return save();
    if (t.closest('[data-ra-del]')) return remove();
  }
  function onChange(e) {
    const sel = e.target.closest('[data-ra-sel]');
    if (sel) { setDraft(sel.dataset.raSel, sel.value); render(); return; }
    const bulk = e.target.closest('[data-ra-bulk]');
    if (bulk && bulk.value) { ctx.registry.forEach(m => setDraft(m.key, bulk.value)); render(); }
  }

  async function save() {
    const levels = {};
    Object.entries(drafts[role] || {}).forEach(([m, l]) => { levels[m] = l; });
    if (!Object.keys(levels).length || busy) return;
    busy = true; render();
    try {
      const r = await ctx.call('saveRoleAccess', ctx.me(), { role, levels });
      if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not save.');
      perms = r.role_permissions || perms;
      delete drafts[role];
      ctx.onChange(perms, custom);
      ctx.toast(`${role} saved`);
    } catch (err) { ctx.toast((err && err.message) || 'Could not save.', 'error'); }
    busy = false; render();
  }

  async function create() {
    const name = (box.querySelector('[data-ra-name]').value || '').trim();
    const from = box.querySelector('[data-ra-from]').value;
    if (!name) { ctx.toast('Give the role a name.', 'error'); return; }
    const levels = {};
    if (from) ctx.registry.forEach(m => { levels[m.key] = shown(from, m.key); });
    try {
      const r = await ctx.call('createCustomRole', ctx.me(), { name, levels });
      if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not create the role.');
      custom = (r.custom_roles || []).map(c => c.name);
      perms = r.role_permissions || perms;
      role = name; creating = false;
      ctx.onChange(perms, custom);
      ctx.toast(`Role "${name}" created. Give it to people from Users.`);
    } catch (err) { ctx.toast((err && err.message) || 'Could not create the role.', 'error'); }
    render();
  }

  async function remove() {
    if (!window.confirm(`Delete the custom role "${role}"? This cannot be undone.`)) return;
    try {
      const r = await ctx.call('deleteCustomRole', ctx.me(), { name: role });
      if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not delete the role.');
      custom = (r.custom_roles || []).map(c => c.name);
      perms = r.role_permissions || perms;
      delete drafts[role]; role = 'Teacher';
      ctx.onChange(perms, custom);
      ctx.toast('Role deleted');
    } catch (err) { ctx.toast((err && err.message) || 'Could not delete the role.', 'error'); }
    render();
  }

  async function mount(el, c) {
    ctx = c; box = el;
    el.innerHTML = '<p class="py-16 text-center text-xs font-black uppercase tracking-widest text-slate-400">Loading…</p>';
    if (!el.dataset.raWired) {
      el.dataset.raWired = '1';
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
    }
    try {
      const r = await ctx.call('getRoleAccess', ctx.me());
      if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Only the Super Admin can open this.');
      perms = r.role_permissions || {};
      custom = (r.custom_roles || []).map(x => x.name);
      if (!allRoles().includes(role)) role = 'Teacher';
      render();
    } catch (err) {
      el.innerHTML = `<p class="py-16 text-center text-sm font-bold text-red-600">${esc((err && err.message) || 'Could not load.')}</p>`;
    }
  }

  window.CCPCRoleAccess = { mount };
})();
