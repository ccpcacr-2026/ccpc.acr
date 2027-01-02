/* Administration > People & access > Who has access.
   For each module: which staff can open it, which of them can edit, and why.
   View rules come from the same place the menu uses (role list + per-person View grants).
   Edit rules are written out below, because each module decides editing for itself.
   When a module's own role check changes, change its line in EDIT too. */
(function () {
  'use strict';

  const A = 'Admin', SZ = 'Study Zone Admin', SP = 'Student Portal Admin';
  // kind: all  = everyone who can open it can use it fully
  //       roles= only these roles can edit, the rest look
  //       own  = each person edits their own items; `roles` can edit everybody's
  //       none = nothing to edit
  //       from = only the people in this list of the server reply can edit
  const EDIT = {
    dashboard:       { kind: 'roles', roles: [A, 'HR', 'VP'], text: 'HR and VP can register and edit staff accounts. Every other setting here is Admin only.' },
    routine:         { kind: 'roles', roles: [A, 'Cord'], text: 'Admin and Cord get the Adjustment Board and print tools. Others look at routines.' },
    system:          { kind: 'roles', roles: [A, 'HR', 'VP'], text: 'Admin, HR and VP can add and edit staff accounts. Others only see the list.' },
    student_portal:  { kind: 'none', text: 'This only opens the Student Portal menu. Editing is decided tab by tab: see the "Student Portal ›" rows.' },
    inventory_admin: { kind: 'all', text: 'Full use for Admin and Inventory Admin. The server refuses other roles.', only: [A, 'Inventory Admin'] },
    payroll_admin:   { kind: 'all', text: 'Full use for Admin and Accounts Admin. The server refuses other roles.', only: [A, 'Accounts Admin'] },
    accounts_admin:  { kind: 'all', text: 'Full use for Admin and Accounts Admin. The server refuses other roles.', only: [A, 'Accounts Admin'] },
    announcements_admin: { kind: 'all', text: 'Admin, VP and Cord can announce to anyone. A Class Teacher can announce to their own class.', only: [A, 'VP', 'Cord', 'Class Teacher'] },
    sms_export:      { kind: 'all', text: 'Exporting numbers is the only action. A Class Teacher gets their own class only.' },
    my_payslips:     { kind: 'none', text: 'Read only. Each person sees their own payslips.' },
    inventory:       { kind: 'own', text: 'Each person works only with items given or assigned to them.' },
    ssc_result_analysis: { kind: 'none', text: 'A calculator for a result PDF. Nothing is saved in the portal.' },
    committees:      { kind: 'own', text: 'Each person fills in their own assignments.' },
    lesson_plan:     { kind: 'own', text: 'Each teacher edits their own lesson plans. The shared chapter and lecture list can be edited by any of them.' },
    syllabus:        { kind: 'from', from: 'subjects', text: 'Only a teacher assigned to the class and subject can import its syllabus. Admin is no exception.' },
    question_bank:   { kind: 'own', roles: [A, SZ], text: 'Each teacher edits their own questions. Admin and Study Zone Admin can edit anybody\'s.' },
    quizzes:         { kind: 'own', roles: [A, SZ], text: 'Each teacher edits their own quizzes. Admin and Study Zone Admin can edit anybody\'s.' },
    challenges:      { kind: 'own', roles: [A, SZ], text: 'Each teacher edits their own challenge rounds. Admin and Study Zone Admin can edit anybody\'s.' },
    rewards:         { kind: 'all', text: 'Admin, Study Zone Admin, VP, Cord and Principal manage the shop. The server refuses other roles.', only: [A, SZ, 'VP', 'Cord', 'Principal'] },
    ai_agent:        { kind: 'all', text: 'Admin only. The server refuses other roles.', only: [A] },
    help_chat:       { kind: 'own', roles: [A], text: 'People with access can review Gyany\'s questions and answers. Settings and access are Admin only.' },
    study_reviews:   { kind: 'own', roles: [A, SZ, 'VP'], text: 'Each teacher looks after their own material and what is assigned to them. Admin, Study Zone Admin and VP can handle all.' },
    flashcards:      { kind: 'own', roles: [A, SZ, 'VP'], text: 'Each teacher edits their own cards. Admin, Study Zone Admin and VP can see and manage all.' },
    xp_board:        { kind: 'none', text: 'Read only.' },
    xp_settings:     { kind: 'roles', roles: [A, SZ], text: 'Only Admin and Study Zone Admin can save these settings.' },
    forum:           { kind: 'own', roles: [A, 'Cord'], text: 'Each person edits their own posts. Admin and Cord can delete anybody\'s; VP can also pin posts.' },
    student_message_history: { kind: 'none', text: 'Read only.' },
    textbooks:       { kind: 'roles', roles: [A], text: 'Everyone reads. Only Admin can update the links from NCTB.' },
    bus_tracker:     { kind: 'none', text: 'Read only. The tracker\'s login details are kept to the super admin.' },
    transport:       { kind: 'roles', tab: 'transport', text: 'Editing follows the Student Portal "transport" tab access.' },
    messages:        { kind: 'own', text: 'Each person has their own conversations.' },
    notifications:   { kind: 'none', text: 'Each person sees their own notifications.' },
    users:           { kind: 'roles', roles: [A, 'HR', 'VP', 'Principal', 'Cord'], text: 'Admin, HR, VP, Principal and Cord can edit other people\'s career records. Everyone edits their own profile.' },
    analytics:       { kind: 'none', text: 'Read only.' },
    permissions:     { kind: 'roles', roles: [A], text: 'Admin only.' },
    registration_admin: { kind: 'all', text: 'Search students and download their photos.' },
    admission_admin: { kind: 'roles', roles: [A, 'Admission Admin'], text: 'Admin and Admission Admin have full control. A committee member gets only the circular and tabs ticked for them.' },
    omr_results:     { kind: 'roles', tab: 'omr_results', text: 'Editing follows the Student Portal "omr_results" tab access.' },
    clubs:           { kind: 'roles', roles: [A, 'Cord'], text: 'Admin and Cord manage all clubs. A club teacher manages their own club.' },
    calendar:        { kind: 'roles', roles: [A, 'VP', 'Cord'], text: 'Admin, VP and Cord add and change events. Others look.' },
    id_card_process: { kind: 'all', text: 'Anyone given access can use it fully. Only Admin and Cord can give or remove that access.' },
    db_backup:       { kind: 'all', text: 'Admin and DB Backup Admin only. The server refuses other roles.', only: [A, 'DB Backup Admin'] },
  };
  // Opens without a tick in Module Access, because the screen itself trusts these roles.
  const ALSO_VIEW = {
    announcements_admin: ['VP', 'Cord', 'Class Teacher'],
    sms_export: ['VP', 'Cord', 'Class Teacher'],
  };
  const TABS = [
    ['students', 'Students'], ['data', 'Data'], ['attendance', 'Attendance'], ['exams', 'Exams'], ['fees', 'Fees'],
    ['fees_setup', 'Fees setup'], ['setup', 'Setup'], ['add_custom_form', 'Add Custom Form'], ['group_forms', 'Group Forms'],
    ['photo', 'Photo'], ['notices', 'Notices'], ['import', 'Import'], ['access', 'Access'], ['history', 'History'],
  ];

  const LEVELS = {
    edit:    { label: 'Can edit',       cls: 'bg-emerald-50 text-emerald-700' },
    some:    { label: 'Can edit some',  cls: 'bg-amber-50 text-amber-700' },
    own:     { label: 'Own items only', cls: 'bg-sky-50 text-sky-700' },
    view:    { label: 'View only',      cls: 'bg-slate-100 text-slate-600' },
    none:    { label: 'No access',      cls: 'bg-rose-50 text-rose-600' },
  };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const short = list => (list.length > 3 ? list.slice(0, 3).join(', ') + ` +${list.length - 3} more` : list.join(', '));

  let host = null, cfg = null, data = null, modules = [], sel = null, filter = 'open', q = '', mq = '', detailOpen = false;

  function moduleRoles(key) {
    return (data.module_visibility || {})[key] || cfg.defaults[key] || cfg.allRoles;
  }
  function openWhy(u, key) {
    const why = [];
    if (u.roles.includes(A)) return ['Admin'];
    const allowed = moduleRoles(key);
    const via = u.roles.filter(r => allowed.includes(r) || (ALSO_VIEW[key] || []).includes(r));
    if (via.length) why.push('Role: ' + via.join(', '));
    const g = ((data.user_module_permissions || {})[u.id] || {})[key];
    if (g && g.view) why.push('Given to this person');
    if (key === 'admission_admin' && data.committee[u.id]) why.push('Committee: ' + short(data.committee[u.id]));
    return why;
  }
  function tabWhy(u, tab) {
    if (u.roles.includes(A)) return ['Admin'];
    const why = [];
    const via = u.roles.filter(r => (data.tab_roles[tab] || []).includes(r));
    if (via.length) why.push('Role: ' + via.join(', '));
    if (((data.tab_grants || {})[tab] || []).map(String).includes(u.id)) why.push('Given to this person');
    return why;
  }

  function rowsForModule(m) {
    const rule = EDIT[m.key] || { kind: 'all', text: 'No separate edit rule recorded for this module.' };
    return data.users.map(u => {
      const why = openWhy(u, m.key);
      if (!why.length) return { u, level: 'none', why: '' };
      const has = list => u.roles.some(r => (list || []).includes(r));
      let level = 'view', extra = '';
      if (rule.only && !has(rule.only)) { level = 'view'; extra = 'Menu opens, but the server refuses this role'; }
      else if (rule.kind === 'all') level = 'edit';
      else if (rule.kind === 'own') level = has(rule.roles) ? 'edit' : 'own';
      else if (rule.kind === 'from') {
        const list = data[rule.from][u.id];
        if (list) { level = 'some'; extra = short(list); }
      } else if (rule.kind === 'roles') {
        if (rule.tab ? tabWhy(u, rule.tab).length : has(rule.roles)) level = 'edit';
        else if (m.key === 'admission_admin' && data.committee[u.id]) level = 'some';
        else if (m.key === 'clubs' && data.clubs[u.id]) { level = 'some'; extra = 'Club teacher: ' + short(data.clubs[u.id]); }
      }
      return { u, level, why: why.join(' · ') + (extra ? ' · ' + extra : '') };
    });
  }

  function build() {
    modules = cfg.registry.map(m => {
      const rule = EDIT[m.key] || {};
      return { id: m.key, label: m.label, text: rule.text || '', rows: rowsForModule(m) };
    });
    const portal = modules.find(m => m.id === 'student_portal');
    const inPortal = new Set(portal.rows.filter(r => r.level !== 'none').map(r => r.u.id));
    TABS.forEach(([tab, label]) => {
      modules.push({
        id: 'tab:' + tab, label: 'Student Portal › ' + label,
        text: tab === 'history' ? 'Read only.' : 'Whoever has this tab can use all of it, including saving. The menu shows it only to people who can also open Student Portal.',
        rows: data.users.map(u => {
          const why = tabWhy(u, tab);
          if (!why.length) return { u, level: 'none', why: '' };
          return { u, level: tab === 'history' ? 'view' : 'edit', why: why.join(' · ') + (inPortal.has(u.id) ? '' : ' · Student Portal menu is hidden for them') };
        }),
      });
    });
    modules.push({
      id: 'student_data', label: 'Student Portal › Student Data',
      text: 'Given class by class or field by field from the Student Portal Access tab. Class teachers also see their own class automatically and are not listed here.',
      rows: data.users.map(u => {
        if (u.roles.includes(A)) return { u, level: 'edit', why: 'Admin' };
        const e = data.data_edit[u.id], v = data.data_view[u.id];
        if (e) return { u, level: 'some', why: 'Can edit: ' + short(e) };
        if (v) return { u, level: 'view', why: 'Can see: ' + short(v) };
        return { u, level: 'none', why: '' };
      }),
    });
    modules.forEach(m => {
      m.n = { open: 0, edit: 0, some: 0, own: 0, view: 0, none: 0 };
      m.rows.forEach(r => { m.n[r.level]++; if (r.level !== 'none') m.n.open++; });
    });
    if (!sel || !modules.some(m => m.id === sel)) sel = modules[0].id;
  }

  const badge = lv => `<span class="inline-block px-2 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap ${LEVELS[lv].cls}">${LEVELS[lv].label}</span>`;
  const summary = m => {
    const bits = [`${m.n.open} can open`];
    if (m.n.edit) bits.push(`${m.n.edit} can edit`);
    if (m.n.some) bits.push(`${m.n.some} edit some`);
    if (m.n.own) bits.push(`${m.n.own} own items`);
    return bits.join(' · ');
  };

  function listHtml() {
    const needle = mq.trim().toLowerCase();
    const shown = modules.filter(m => !needle || m.label.toLowerCase().includes(needle));
    if (!shown.length) return '<p class="px-3 py-8 text-center text-sm text-slate-400">No module by that name.</p>';
    return shown.map(m => `
      <button type="button" data-mod="${esc(m.id)}" class="w-full text-left px-3 py-2.5 rounded-xl border transition-colors ${m.id === sel ? 'md:bg-blue-50 md:border-blue-200 bg-white border-slate-200' : 'bg-white border-slate-200 hover:border-blue-200'}">
        <span class="block text-[13px] font-bold text-slate-800">${esc(m.label)}</span>
        <span class="block text-[11px] text-slate-500 mt-0.5">${summary(m)}</span>
      </button>`).join('');
  }

  function visibleRows(m) {
    const needle = q.trim().toLowerCase();
    const rank = { edit: 0, some: 1, own: 2, view: 3, none: 4 };
    return m.rows
      .filter(r => (filter === 'open' ? r.level !== 'none' : r.level === filter))
      .filter(r => !needle || [r.u.name, r.u.id, r.u.short, r.u.designation, r.u.roles.join(' ')].join(' ').toLowerCase().includes(needle))
      .sort((a, b) => rank[a.level] - rank[b.level] || a.u.name.localeCompare(b.u.name));
  }

  function peopleHtml(m) {
    const rows = visibleRows(m);
    if (!rows.length) return '<p class="py-10 text-center text-sm text-slate-400">Nobody here.</p>';
    const table = `
      <div class="max-md:hidden overflow-x-auto border border-slate-200 rounded-2xl bg-white">
        <table class="w-full text-left">
          <thead class="bg-slate-50 text-[11px] text-slate-500"><tr>
            <th class="px-4 py-2.5 font-bold">Name</th><th class="px-4 py-2.5 font-bold">Designation</th><th class="px-4 py-2.5 font-bold">Access</th><th class="px-4 py-2.5 font-bold">Why</th><th></th>
          </tr></thead>
          <tbody class="divide-y divide-slate-100">${rows.map(r => `
            <tr data-person="${esc(r.u.id)}" class="cursor-pointer hover:bg-blue-50/60 transition-colors">
              <td class="px-4 py-2.5"><span class="block text-[13px] font-bold text-slate-800">${esc(r.u.name)}</span><span class="block text-[11px] text-slate-400">${esc(r.u.id)}</span></td>
              <td class="px-4 py-2.5 text-[12px] text-slate-600">${esc(r.u.designation)}</td>
              <td class="px-4 py-2.5">${badge(r.level)}</td>
              <td class="px-4 py-2.5 text-[12px] text-slate-600">${esc(r.why || (r.u.roles.join(', ') || 'No role'))}</td>
              <td class="px-3 py-2.5 text-right"><button type="button" class="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-[12px] font-bold text-blue-600 hover:border-blue-300" aria-label="Change access for ${esc(r.u.name)}">Change</button></td>
            </tr>`).join('')}</tbody>
        </table>
      </div>`;
    const cards = `
      <div class="md:hidden space-y-2">${rows.map(r => `
        <div data-person="${esc(r.u.id)}" role="button" tabindex="0" class="bg-white border border-slate-200 rounded-2xl p-3 cursor-pointer active:bg-blue-50">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="text-[13px] font-bold text-slate-800">${esc(r.u.name)}</p>
              <p class="text-[11px] text-slate-400">${esc([r.u.id, r.u.designation].filter(Boolean).join(' · '))}</p>
            </div>
            ${badge(r.level)}
          </div>
          <p class="text-[12px] text-slate-600 mt-1.5">${esc(r.why || (r.u.roles.join(', ') || 'No role'))}</p>
          <p class="text-[12px] font-bold text-blue-600 mt-2">Change access ›</p>
        </div>`).join('')}</div>`;
    return table + cards;
  }

  function chipsHtml(m) {
    const chips = [['open', 'Has access', m.n.open]].concat(['edit', 'some', 'own', 'view', 'none'].map(k => [k, LEVELS[k].label, m.n[k]]));
    return chips.filter(c => c[2] || c[0] === 'open' || c[0] === filter).map(([k, label, n]) => `
      <button type="button" data-filter="${k}" class="px-3 py-2 rounded-xl text-[12px] font-bold whitespace-nowrap border transition-colors ${k === filter ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'}">${label} <span class="opacity-70">${n}</span></button>`).join('');
  }

  function detailHtml() {
    const m = modules.find(x => x.id === sel);
    return `
      <button type="button" data-back class="md:hidden mb-3 px-3 py-2 rounded-xl bg-white border border-slate-200 text-[12px] font-bold text-slate-600">← All modules</button>
      <h3 class="text-lg font-black text-slate-800">${esc(m.label)}</h3>
      ${m.text ? `<p class="text-[13px] text-slate-600 mt-1">${esc(m.text)}</p>` : ''}
      <div class="flex flex-wrap gap-2 mt-3" data-chips>${chipsHtml(m)}</div>
      <div class="flex flex-col md:flex-row gap-2 mt-3">
        <input type="search" data-q value="${esc(q)}" placeholder="Search a name, ID or role" autocomplete="off" class="w-full md:flex-1 px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-[13px] outline-none focus:ring-2 focus:ring-blue-600">
        ${m.id === 'student_data' ? '' : '<button type="button" data-add class="px-4 min-h-[42px] rounded-xl bg-blue-600 text-white text-[12px] font-bold whitespace-nowrap hover:bg-blue-700">+ Give access to someone</button>'}
      </div>
      <div class="mt-3" data-people>${peopleHtml(m)}</div>`;
  }

  // ── change one person's access, from any list on this page ────────────────
  const me = () => String((window.APP_USER && window.APP_USER.user_id) || '');
  const toast = (msg, kind) => { if (window.showToast) window.showToast(msg, kind); };

  async function exec(fn, args) {
    const r = await fetch('/api/exec', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fn, args }) });
    const j = await r.json().catch(() => null);
    if (!r.ok || (j && j.error)) throw new Error((j && (j.message || (typeof j.error === 'string' && j.error))) || 'Could not save. Try again.');
    return j;
  }
  async function portalApi(action, payload) {
    const r = await fetch('/api/student-admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, user_id: me(), payload: payload || {} }) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.result !== 'success') throw new Error((j && j.message) || 'Could not save. Try again.');
    return j;
  }

  // Reads the saved value again just before writing, so a change made elsewhere is not lost.
  async function setModuleGrant(uid, key, on) {
    const settings = await exec('getSystemSettings', []);
    const next = JSON.parse(JSON.stringify((settings && settings.user_module_permissions) || {}));
    const mine = next[uid] = next[uid] || {};
    if (on) mine[key] = Object.assign({ edit: false, delete: false }, mine[key], { view: true });
    else delete mine[key];
    if (!Object.keys(mine).length) delete next[uid];
    await exec('updateSystemSettings', [{ user_module_permissions: next }]);
    if (cfg.onPermissions) cfg.onPermissions(next);
  }
  async function setTabGrant(uid, tab, on) {
    const cur = (await portalApi('get_admin_tab_user_grants')).matrix || {};
    const list = (cur[tab] || []).map(String).filter(x => x !== uid);
    if (on) list.push(uid);
    await portalApi('save_admin_tab_user_grants', { matrix: Object.assign({}, cur, { [tab]: list }) });
  }

  function openPerson(uid) {
    const u = data.users.find(x => x.id === uid);
    const m = modules.find(x => x.id === sel);
    if (!u || !m) return;
    const isTab = m.id.startsWith('tab:'), tab = isTab ? m.id.slice(4) : '';
    const isData = m.id === 'student_data';
    const rule = EDIT[m.id] || {};
    const openers = isData ? [] : isTab ? (data.tab_roles[tab] || []) : moduleRoles(m.id).concat(ALSO_VIEW[m.id] || []);
    const editors = isTab || isData ? [] : (rule.only || rule.roles || []);
    const had = isData ? false : isTab
      ? ((data.tab_grants || {})[tab] || []).map(String).includes(uid)
      : !!((((data.user_module_permissions || {})[uid] || {})[m.id] || {}).view);
    const portalOpen = !isTab || openWhy(u, 'student_portal').length > 0;
    const state = { grant: had, roles: new Set(u.roles), busy: false, error: '' };

    const box = document.createElement('div');
    box.className = 'fixed inset-0 z-[10050] flex items-end md:items-center justify-center bg-slate-900/50 md:p-4';
    const roleList = [...new Set(cfg.allRoles.concat(u.roles))];

    function changes() {
      const rolesChanged = state.roles.size !== u.roles.length || u.roles.some(r => !state.roles.has(r));
      return { rolesChanged, grantChanged: !isData && state.grant !== had };
    }
    function paint() {
      const c = changes();
      const via = [...state.roles].filter(r => r === A || openers.includes(r));
      const makesAdmin = state.roles.has(A) && !u.roles.includes(A);
      let block = '';
      if (isData) {
        block = '<p class="text-[13px] text-slate-600">Student Data is given class by class or field by field. Change it in <b>Student Portal › Access</b>.</p>';
      } else {
        block = `
          ${via.length ? `<p class="mb-2 px-3 py-2 rounded-xl bg-emerald-50 text-emerald-800 text-[12px]">Already has this through the role <b>${esc(via.join(', '))}</b>.${state.roles.has(A) ? ' Admin opens everything.' : ' To take it away, untick that role below.'}</p>` : ''}
          <label style="flex-wrap:nowrap" class="flex items-center justify-between gap-3 p-3 rounded-2xl border ${state.grant ? 'border-blue-300 bg-blue-50' : 'border-slate-200 bg-white'} cursor-pointer min-h-[56px]">
            <span><span class="block text-[13px] font-bold text-slate-800">Give it to this person only</span>
            <span class="block text-[11px] text-slate-500 mt-0.5">Their roles stay the same and nobody else is affected.</span></span>
            <input type="checkbox" data-grant ${state.grant ? 'checked' : ''} style="width:24px;height:24px;min-width:24px;min-height:0;padding:0" class="shrink-0 accent-blue-600">
          </label>
          ${isTab && !portalOpen ? '<p class="mt-2 text-[12px] text-amber-700">They also need the <b>Student Portal</b> module, otherwise the menu stays hidden for them.</p>' : ''}
          ${rule.only && ![...state.roles].some(r => rule.only.includes(r)) ? `<p class="mt-2 px-3 py-2 rounded-xl bg-amber-50 text-amber-800 text-[12px]">This module only works for the role <b>${esc(rule.only.filter(r => r !== A).join(' or ') || A)}</b>. Giving it to them alone shows the menu but the module will refuse them: tick that role below instead.</p>`
            : editors.length ? `<p class="mt-2 text-[12px] text-slate-500">Editing here depends on the role: <b>${esc(editors.join(', '))}</b>.</p>` : ''}`;
      }
      box.innerHTML = `
        <div role="dialog" aria-modal="true" aria-label="Change access" class="bg-white w-full md:max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl md:rounded-3xl shadow-2xl">
          <div class="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100">
            <div class="min-w-0"><p class="text-[15px] font-black text-slate-800">${esc(u.name)}</p>
            <p class="text-[11px] text-slate-500 mt-0.5">${esc([u.id, u.designation].filter(Boolean).join(' · '))}</p></div>
            <button type="button" data-close class="w-10 h-10 shrink-0 rounded-xl bg-slate-100 text-slate-600 font-black" aria-label="Close">✕</button>
          </div>
          <div class="flex-1 overflow-y-auto px-5 py-4" data-scroll>
            <p class="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2">${esc(m.label)}</p>
            ${block}
            <p class="text-[11px] font-black uppercase tracking-wider text-slate-400 mt-6 mb-1">Roles</p>
            <p class="text-[11px] text-slate-500 mb-2">A role changes every module that uses it.${isData ? '' : ' A green dot marks the roles that open this one.'}</p>
            <div class="grid grid-cols-2 gap-2">${roleList.map(r => {
              const on = state.roles.has(r);
              const dot = !isData && (r === A || openers.includes(r));
              return `<label style="flex-wrap:nowrap" class="flex items-center gap-2 px-3 py-2 rounded-xl border min-h-[44px] cursor-pointer ${on ? 'border-blue-300 bg-blue-50' : 'border-slate-200 bg-white'}">
                <input type="checkbox" data-role="${esc(r)}" ${on ? 'checked' : ''} style="width:20px;height:20px;min-width:20px;min-height:0;padding:0" class="shrink-0 accent-blue-600">
                <span class="text-[12px] font-bold text-slate-700 leading-tight flex-1">${esc(r)}</span>
                ${dot ? '<span class="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Opens this module"></span>' : ''}</label>`;
            }).join('')}</div>
            ${makesAdmin ? '<p role="alert" class="mt-3 px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-[12px]"><b>This makes them a full Admin.</b> An Admin can see and change everything in the portal, including salaries and other people\'s access.</p>' : ''}
            ${state.error ? `<p role="alert" class="mt-3 px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-[12px]">${esc(state.error)}</p>` : ''}
          </div>
          <div class="flex gap-2 px-5 py-4 border-t border-slate-100">
            <button type="button" data-close class="px-4 min-h-[46px] rounded-xl bg-slate-100 text-slate-600 text-[13px] font-bold">Cancel</button>
            <button type="button" data-save ${state.busy || !(c.rolesChanged || c.grantChanged) ? 'disabled' : ''} class="flex-1 min-h-[46px] rounded-xl text-white text-[13px] font-bold disabled:opacity-40 ${makesAdmin ? 'bg-rose-600' : 'bg-blue-600'}">${state.busy ? 'Saving…' : makesAdmin ? 'Save and make Admin' : 'Save'}</button>
          </div>
        </div>`;
    }
    function repaint() {
      const top = box.querySelector('[data-scroll]')?.scrollTop || 0;
      paint();
      box.querySelector('[data-scroll]').scrollTop = top;
    }
    const close = () => { box.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape' && !state.busy) close(); };

    async function save() {
      const c = changes();
      state.error = '';
      if (c.rolesChanged && !state.roles.size) { state.error = 'Keep at least one role for this person.'; return repaint(); }
      if (c.rolesChanged && uid === me() && u.roles.includes(A) && !state.roles.has(A)) { state.error = 'You cannot remove your own Admin role. Ask another Admin to do it.'; return repaint(); }
      state.busy = true; repaint();
      try {
        if (c.grantChanged) await (isTab ? setTabGrant(uid, tab, state.grant) : setModuleGrant(uid, m.id, state.grant));
        if (c.rolesChanged) await exec('updateAppUserRole', [uid, roleList.filter(r => state.roles.has(r)).join(',')]);
        close();
        toast('Access updated for ' + u.name);
        load(true);
      } catch (e) {
        state.busy = false; state.error = e.message; repaint();
      }
    }
    box.addEventListener('click', e => {
      if (state.busy) return;
      if (e.target === box || e.target.closest('[data-close]')) close();
      else if (e.target.closest('[data-save]')) save();
    });
    box.addEventListener('change', e => {
      if (e.target.matches('[data-grant]')) state.grant = e.target.checked;
      else if (e.target.matches('[data-role]')) { if (e.target.checked) state.roles.add(e.target.dataset.role); else state.roles.delete(e.target.dataset.role); }
      repaint();
    });
    document.addEventListener('keydown', onKey);
    paint();
    document.body.appendChild(box);
  }

  function draw() {
    host.innerHTML = `
      <div class="pt-4 pb-10">
        ${data.failed.length ? `<p class="mb-3 px-3 py-2 rounded-xl bg-amber-50 text-amber-800 text-[12px]">Could not read: ${esc(data.failed.join(', '))}. Those grants are missing from the lists below.</p>` : ''}
        <p class="mb-3 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[12px] text-slate-600">Tap a person to give or remove their access, or to change their roles.
          To change what a whole role can open, use
          <button type="button" data-go="sys-modules" class="font-bold text-blue-600 underline">Module Access</button>.</p>
        <div class="grid grid-cols-1 md:grid-cols-[280px_minmax(0,1fr)] gap-4">
          <div class="${detailOpen ? 'max-md:hidden' : ''}">
            <input type="search" data-mq value="${esc(mq)}" placeholder="Search a module" autocomplete="off" class="w-full mb-2 px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-[13px] outline-none focus:ring-2 focus:ring-blue-600">
            <div class="space-y-1.5 md:max-h-[65vh] md:overflow-y-auto" data-list>${listHtml()}</div>
          </div>
          <div class="min-w-0 ${detailOpen ? '' : 'max-md:hidden'}" data-detail>${detailHtml()}</div>
        </div>
      </div>`;
  }

  function onClick(e) {
    const t = e.target.closest('[data-mod],[data-filter],[data-back],[data-go],[data-retry],[data-person],[data-add]');
    if (!t || !host.contains(t)) return;
    if (t.dataset.person) openPerson(t.dataset.person);
    else if ('add' in t.dataset) {
      filter = 'none'; q = '';
      const m = modules.find(x => x.id === sel);
      host.querySelector('[data-chips]').innerHTML = chipsHtml(m);
      host.querySelector('[data-people]').innerHTML = peopleHtml(m);
      const input = host.querySelector('[data-q]');
      input.value = ''; input.placeholder = 'Type the name of the person'; input.focus();
    }
    else if (t.dataset.mod) { sel = t.dataset.mod; filter = 'open'; q = ''; detailOpen = true; draw(); }
    else if (t.dataset.filter) {
      filter = t.dataset.filter;
      const m = modules.find(x => x.id === sel);
      host.querySelector('[data-chips]').innerHTML = chipsHtml(m);
      host.querySelector('[data-people]').innerHTML = peopleHtml(m);
    }
    else if ('back' in t.dataset) { detailOpen = false; draw(); }
    else if (t.dataset.go && window.hubGo) window.hubGo(t.dataset.go);
    else if ('retry' in t.dataset) load();
  }
  function onKeydown(e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('div[data-person]')) { e.preventDefault(); openPerson(e.target.dataset.person); }
  }
  function onInput(e) {
    if (e.target.matches('[data-q]')) {
      q = e.target.value;
      host.querySelector('[data-people]').innerHTML = peopleHtml(modules.find(x => x.id === sel));
    } else if (e.target.matches('[data-mq]')) {
      mq = e.target.value;
      host.querySelector('[data-list]').innerHTML = listHtml();
    }
  }

  function load(quiet) {
    if (quiet !== true) host.innerHTML = '<p class="py-16 text-center text-sm text-slate-400">Loading…</p>';
    const id = window.APP_USER && window.APP_USER.user_id;
    fetch('/api/access-map', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'get_access_map', user_id: id }),
    }).then(r => r.json()).then(res => {
      if (!res || res.result !== 'success') throw new Error((res && res.message) || 'Could not load access data.');
      data = res; build(); draw();
    }).catch(err => {
      host.innerHTML = `<div class="py-16 text-center"><p class="text-sm text-rose-600">${esc(err.message)}</p>
        <button type="button" data-retry class="mt-3 px-4 py-2 rounded-xl bg-blue-600 text-white text-[12px] font-bold">Try again</button></div>`;
    });
  }

  window.CCPCAccessMap = {
    // opts: { registry, defaults, allRoles } from app.js, so the module list and default roles stay in one place
    mount(el, opts) {
      if (!el) return;
      cfg = opts;
      if (host !== el) {
        host = el;
        el.addEventListener('click', onClick);
        el.addEventListener('input', onInput);
        el.addEventListener('keydown', onKeydown);
      }
      load();   // re-read every time the tab is opened, so a change made a moment ago shows
    },
  };
})();
