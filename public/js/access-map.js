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
    textbooks:       { kind: 'none', text: 'Read only.' },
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
            <th class="px-4 py-2.5 font-bold">Name</th><th class="px-4 py-2.5 font-bold">Designation</th><th class="px-4 py-2.5 font-bold">Access</th><th class="px-4 py-2.5 font-bold">Why</th>
          </tr></thead>
          <tbody class="divide-y divide-slate-100">${rows.map(r => `
            <tr>
              <td class="px-4 py-2.5"><span class="block text-[13px] font-bold text-slate-800">${esc(r.u.name)}</span><span class="block text-[11px] text-slate-400">${esc(r.u.id)}</span></td>
              <td class="px-4 py-2.5 text-[12px] text-slate-600">${esc(r.u.designation)}</td>
              <td class="px-4 py-2.5">${badge(r.level)}</td>
              <td class="px-4 py-2.5 text-[12px] text-slate-600">${esc(r.why || (r.u.roles.join(', ') || 'No role'))}</td>
            </tr>`).join('')}</tbody>
        </table>
      </div>`;
    const cards = `
      <div class="md:hidden space-y-2">${rows.map(r => `
        <div class="bg-white border border-slate-200 rounded-2xl p-3">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="text-[13px] font-bold text-slate-800">${esc(r.u.name)}</p>
              <p class="text-[11px] text-slate-400">${esc([r.u.id, r.u.designation].filter(Boolean).join(' · '))}</p>
            </div>
            ${badge(r.level)}
          </div>
          <p class="text-[12px] text-slate-600 mt-1.5">${esc(r.why || (r.u.roles.join(', ') || 'No role'))}</p>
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
      <input type="search" data-q value="${esc(q)}" placeholder="Search a name, ID or role" autocomplete="off" class="w-full mt-3 px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-[13px] outline-none focus:ring-2 focus:ring-blue-600">
      <div class="mt-3" data-people>${peopleHtml(m)}</div>`;
  }

  function draw() {
    host.innerHTML = `
      <div class="pt-4 pb-10">
        ${data.failed.length ? `<p class="mb-3 px-3 py-2 rounded-xl bg-amber-50 text-amber-800 text-[12px]">Could not read: ${esc(data.failed.join(', '))}. Those grants are missing from the lists below.</p>` : ''}
        <p class="mb-3 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[12px] text-slate-600">This page only shows access. To change it use
          <button type="button" data-go="sys-modules" class="font-bold text-blue-600 underline">Module Access</button> (by role) or
          <button type="button" data-go="sys-user-perms" class="font-bold text-blue-600 underline">Per-Person Access</button> (one person).
          The Edit and Delete ticks in Per-Person Access are not checked by any module yet, so only its View tick counts here.</p>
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
    const t = e.target.closest('[data-mod],[data-filter],[data-back],[data-go],[data-retry]');
    if (!t || !host.contains(t)) return;
    if (t.dataset.mod) { sel = t.dataset.mod; filter = 'open'; q = ''; detailOpen = true; draw(); }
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
  function onInput(e) {
    if (e.target.matches('[data-q]')) {
      q = e.target.value;
      host.querySelector('[data-people]').innerHTML = peopleHtml(modules.find(x => x.id === sel));
    } else if (e.target.matches('[data-mq]')) {
      mq = e.target.value;
      host.querySelector('[data-list]').innerHTML = listHtml();
    }
  }

  function load() {
    host.innerHTML = '<p class="py-16 text-center text-sm text-slate-400">Loading…</p>';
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
      }
      load();   // re-read every time the tab is opened, so a change made a moment ago shows
    },
  };
})();
