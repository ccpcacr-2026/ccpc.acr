/* School/College Setup: every setup screen of the portal, in one place inside Administration.
   Nothing is rebuilt here. An item opens the module's own screen and clicks its own tab; while it is open,
   <body data-setup-item="…"> hides the module's tab bar, and outside it the same tabs are hidden in the module.
   A new setup screen is one line in GROUPS (plus its tab selector in MOVED if it is a tab of a module). */
(function () {
  'use strict';

  const app = () => window.CCPC_APP;
  const roles = () => window.USER_ROLES || [window.ACTIVE_ROLE];
  const activeAdmin = () => window.ACTIVE_ROLE === 'Admin';
  const has = key => () => app().hasModule(key);
  const portal = key => () => app().hasModule('student_portal') && (window._adminTabAccess || []).includes(key);
  const superAdmin = () => app().hasModule('accounts_admin') && app().superAdmin();
  const aiAdmin = () => app().hasModule('help_chat') && roles().includes('Admin');
  const hub = id => () => app().hub(id);
  const call = name => () => window[name]();

  const I = (id, label, desc, can, nav, open, click, words, wait) => ({ id, label, desc, can, navs: [].concat(nav), open, click: click || [], words: words || '', wait: wait || 15000 });
  const adm = (id, label, desc, click, words) => I(id, label, desc, has('admission_admin'), 'nav-admission-admin', call('loadAdmissionAdminView'), click, words, 180000);
  const admSub = sub => ['#adm-top-tabs [data-id="adm-cand-setup"]', '#adm-cand-setup-tabs [data-id="adm-cand-' + sub + '"]'];
  const invTab = () => window.innerWidth < 768 ? [`button[onclick*="_invOpenMobileSection('settings')"]`] : ['#invAdminTab_settings'];

  const GROUPS = [
    { title: 'School/College', icon: 'school', color: '#2563eb', items: [
      I('committees', 'Committees', 'Create committees and choose their members', activeAdmin, 'nav-dashboard', hub('adm-committees')),
      I('parameters', 'Parameters', 'Weights and limits for committee evaluation', activeAdmin, 'nav-dashboard', hub('adm-params')),
      I('routine-settings', 'Routine settings', 'Sheet links behind the class routines', activeAdmin, 'nav-dashboard', hub('sys-routine-settings')),
      I('appearance', 'Appearance', 'Colours of the portal for everyone', activeAdmin, 'nav-dashboard', hub('adm-theme'), [], 'theme color'),
      I('db-backups', 'Database backups', 'Daily backup and manual backup', has('db_backup'), 'nav-db-backup', call('loadDbBackupView')),
    ] },
    { title: 'Student Portal', icon: 'graduation-cap', color: '#7c3aed', items: [
      I('profile-fields', 'Fields students can edit', 'Which of their own details students may change', portal('setup'), 'nav-erp-setup', call('loadAdminSetupView'), [], 'profile'),
      I('house-colors', 'House colours', 'The colour each house sees in the student portal', portal('setup'), 'nav-erp-setup', call('loadAdminSetupView'), [], 'color'),
      I('student-login', 'Student login and PIN', 'Phone login options, reset a forgotten PIN', portal('setup'), 'nav-erp-setup', call('loadAdminSetupView'), [], 'password reset'),
      I('custom-forms', 'Student tabs and forms', 'Switch tabs on or off, edit existing forms', portal('setup'), ['nav-erp-setup', 'nav-erp-add_custom_form'], call('loadAdminSetupView'), [], 'custom permanent'),
      I('new-form', 'Add a custom form', 'Build a new tab or form for students', portal('add_custom_form'), ['nav-erp-add_custom_form', 'nav-erp-setup'], call('loadAdminAddCustomFormView'), [], 'create new'),
      I('class-teachers', 'Class teachers', 'Who is class teacher of each class and section', portal('access'), 'nav-erp-access', call('loadAdminAccessView'), [], 'sync sheet'),
    ] },
    { title: 'Exams', icon: 'clipboard-list', color: '#d97706', items: [
      I('exam-subjects', 'Subjects', 'Subjects, codes and exam parts for each class', portal('exams'), 'nav-erp-exams', call('loadAdminExamsView'), ['#extab-ex-subjects']),
      I('marks-teachers', 'Marks entry teachers', 'Who enters marks for which subject', portal('exams'), 'nav-erp-exams', call('loadAdminExamsView'), ['#extab-ex-teachers']),
      I('terms-exams', 'Terms and exams', 'Terms, exam patterns and the exams themselves', portal('exams'), 'nav-erp-exams', call('loadAdminExamsView'), ['#extab-ex-setup']),
      I('grade-scale', 'Grades', 'Which marks give which grade and GPA', portal('exams'), 'nav-erp-exams', call('loadAdminExamsView'), ['#extab-ex-grades'], 'gpa'),
    ] },
    { title: 'Attendance', icon: 'fingerprint', color: '#059669', items: [
      I('attendance-devices', 'Devices', 'Card readers and display boards', portal('attendance'), 'nav-erp-attendance', call('loadAdminAttendanceView'), ['#attab-att-devices'], 'nfc p10'),
    ] },
    { title: 'Fees', icon: 'wallet', color: '#65a30d', items: [
      I('fee-heads', 'Fee heads', 'The kinds of fee the school collects', has('accounts_admin'), 'nav-accounts-admin', () => app().openFees(), ['#fsetab-fees-types'], 'fee types'),
      I('fee-chart', 'Fee chart', 'How much each class pays, month by month', has('accounts_admin'), 'nav-accounts-admin', () => app().openFees(), ['#fsetab-fees-structures'], 'fee structure'),
      I('late-fees', 'Late fee rules', 'When a late fee is added and how much', superAdmin, 'nav-accounts-admin', () => app().openFees(), ['#fsetab-fees-late'], 'fine'),
    ] },
    { title: 'Payroll', icon: 'banknote', color: '#0d9488', items: [
      I('payroll-fields', 'Salary fields', 'Additions, deductions and special allowances', has('payroll_admin'), 'nav-payroll', call('loadAdminPayrollView'), ['#prtab-pr-fields']),
      I('payroll-grades', 'Pay grades', 'Grades and the pay scale', has('payroll_admin'), 'nav-payroll', call('loadAdminPayrollView'), ['#prtab-pr-grades'], 'scale'),
      I('payroll-sections', 'Bonus and leave rules', 'Sections, bonus payments, leave deductions', has('payroll_admin'), 'nav-payroll', call('loadAdminPayrollView'), ['#prtab-pr-sections'], 'sections'),
      I('payroll-people', 'People setup', 'Grade, fields and bank details of each person', has('payroll_admin'), 'nav-payroll', call('loadAdminPayrollView'), ['#prtab-pr-people']),
      I('payroll-tax', 'Income tax', 'Tax rates and who is taxed', has('payroll_admin'), 'nav-payroll', call('loadAdminPayrollView'), ['#prtab-pr-income-tax'], 'ait'),
    ] },
    { title: 'Transport', icon: 'bus', color: '#ea580c', items: [
      I('transport-routes', 'Routes and fees', 'Bus routes and what they cost', has('transport'), 'nav-transport', call('loadAdminTransportView'), ['#trtab-transport-routes-fees']),
      I('transport-gps', 'Buses and GPS', 'Buses, places and live tracking', has('transport'), 'nav-transport', call('loadAdminTransportView'), ['#trtab-transport-bus-config'], 'tracking'),
      I('transport-stops', 'Stoppages and fares', 'Stops on each route and their fares', has('transport'), 'nav-transport', call('loadAdminTransportView'), ['#trtab-transport-stoppages']),
      I('transport-staff', 'Staff-child bus fare', 'The fare for children of staff', has('transport'), 'nav-transport', call('loadAdminTransportView'), ['#trtab-transport-bus-fare']),
    ] },
    { title: 'Admission', icon: 'user-plus', color: '#db2777', items: [
      adm('admission-settings', 'Admission settings', 'Circular, form, admit card, payments, SMS', ['#adm-top-tabs [data-id="settings"]']),
      adm('admission-templates', 'Form and admit templates', 'Which template each class gets', admSub('templates')),
      adm('admission-committee', 'Admission committee', 'Who works on this circular and what they may do', admSub('committee')),
      adm('admission-printing', 'Admission printing', 'Admit cards, seat labels, room lists', admSub('print'), 'admit card'),
      adm('admission-photos', 'Applicant photos', 'Match photos to applicants', admSub('photos')),
    ] },
    { title: 'Inventory', icon: 'boxes', color: '#0284c7', items: [
      I('inventory-settings', 'Inventory settings', 'Categories, units, stores and suppliers', has('inventory_admin'), 'nav-inventory-admin', call('loadInventoryAdminView'), invTab),
    ] },
    { title: 'Study Zone', icon: 'trophy', color: '#ca8a04', items: [
      I('study-points', 'Points', 'How many XP each activity gives', has('xp_settings'), 'nav-xp-settings', call('loadXpSettingsView'), ['[data-setup-tabs] [data-setup="points"]'], 'xp'),
      I('study-badges', 'Badges', 'Badges and how they are earned', has('xp_settings'), 'nav-xp-settings', call('loadXpSettingsView'), ['[data-setup-tabs] [data-setup="badges"]']),
      I('study-crowns', 'Crowns', 'Crowns for the top places', has('xp_settings'), 'nav-xp-settings', call('loadXpSettingsView'), ['[data-setup-tabs] [data-setup="crowns"]']),
      I('study-reviewers', 'Reviewers', 'Who checks study material and flashcards', has('xp_settings'), 'nav-xp-settings', call('loadXpSettingsView'), ['[data-setup-tabs] [data-setup="reviewers"]']),
      I('rewards-settings', 'Rewards shop settings', 'Open or close the shop, Gyanix rules', has('rewards'), 'nav-rewards', call('loadRewardsView'), ['#view-container [role="tablist"] [data-tab="settings"]']),
    ] },
    { title: 'AI & Gyany', icon: 'sparkles', color: '#4f46e5', items: [
      I('ai-settings', 'AI settings', 'AI keys, models and daily limits', aiAdmin, 'nav-help-chat', call('loadHelpChatView'), ['#view-container [role="tablist"] [data-tab="aisettings"]']),
      I('ai-menus', 'AI menu access', 'Which menus Gyany may talk about', aiAdmin, 'nav-help-chat', call('loadHelpChatView'), ['#view-container [role="tablist"] [data-tab="menus"]']),
      I('ai-limits', 'Chat limits', 'How much each person can ask', aiAdmin, 'nav-help-chat', call('loadHelpChatView'), ['#view-container [role="tablist"] [data-tab="limits"]']),
      I('ai-topics', 'Help topics', 'What Gyany knows about the portal', aiAdmin, 'nav-help-chat', call('loadHelpChatView'), ['#view-container [role="tablist"] [data-tab="topics"]']),
    ] },
  ];
  const all = () => GROUPS.flatMap(g => g.items.map(it => Object.assign(it, { group: g })));
  const byId = id => all().find(it => it.id === id);
  const mine = () => GROUPS.map(g => Object.assign({}, g, { items: all().filter(it => it.group === g && it.can()) })).filter(g => g.items.length);

  // Menu items that hold nothing but setup: they leave the sidebar, and opening their screen any
  // other way (an old bookmark, a button) still shows it as a setup screen.
  const WHOLE = { 'nav-transport': 'transport-routes', 'nav-db-backup': 'db-backups', 'nav-xp-settings': 'study-points', 'nav-erp-setup': 'profile-fields', 'nav-erp-add_custom_form': 'new-form' };

  // Tabs that leave their module.
  const MOVED = [
    '#prtab-pr-fields', '#prtab-pr-grades', '#prtab-pr-people', '#prtab-pr-sections', '#prtab-pr-income-tax',
    '#attab-att-devices',
    '#extab-ex-subjects', '#extab-ex-teachers', '#extab-ex-setup', '#extab-ex-grades',
    '#fsetab-fees-types', '#fsetab-fees-structures', '#fsetab-fees-late',
    '#invAdminTab_settings', `button[onclick*="_invOpenMobileSection('settings')"]`,
    '#adm-top-tabs [data-id="settings"]', '#adm-top-tabs [data-id="adm-cand-setup"]',
    '[data-sp="class-teachers"]',
  ].map(s => 'body:not([data-setup-item]) ' + s)
    .concat(['settings'].map(t => `body[data-view-nav="nav-rewards"]:not([data-setup-item]) #view-container [role="tablist"] [data-tab="${t}"]`))
    .concat(['aisettings', 'menus', 'limits', 'topics'].map(t => `body[data-view-nav="nav-help-chat"]:not([data-setup-item]) #view-container [role="tablist"] [data-tab="${t}"]`));

  const TAB_BARS = [
    '[id^="prtab-"]', '[id^="trtab-"]', '[id^="attab-"]', '[id^="extab-"]', '[id^="fsetab-"]', '[id^="invAdminTab_"]',
    '#invAdminMobileBack', '#invAdminMobileGrid', '#adm-top-tabs', '#adm-cand-setup-tabs', '[data-setup-tabs]', '#hub-nav',
    '.ac-side', '#view-container [aria-label="AI and Gyany"]',
  ].map(s => 'body[data-setup-item]:not([data-setup-item="home"]) ' + s)
    .concat(['body[data-setup-item="rewards-settings"] #view-container [role="tablist"]']);

  const PARTS = [
    ['profile-fields', 'fields'], ['house-colors', 'house'], ['student-login', 'login'], ['custom-forms', 'forms'], ['class-teachers', 'class-teachers'],
  ].map(([id, part]) => `body[data-setup-item="${id}"] #view-container [data-sp]:not([data-sp="${part}"])`);

  const CSS = `
    ${MOVED.concat(TAB_BARS, PARTS).join(',\n    ')}{display:none !important}
    #setup-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:14px;padding:8px;background:#fff;border:1px solid #e2e8f0;border-radius:16px}
    #setup-bar .sb-back{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 14px;border-radius:11px;background:#eff6ff;color:#1d4ed8;font-size:13px;font-weight:800}
    #setup-bar .sb-back:hover{background:#dbeafe}
    #setup-bar .sb-group{font-size:11px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:.08em;margin:0 2px 0 6px}
    #setup-bar .sb-chip{min-height:36px;padding:0 12px;border-radius:10px;font-size:12.5px;font-weight:700;color:#475569;white-space:nowrap}
    #setup-bar .sb-chip:hover{background:#f1f5f9}
    #setup-bar .sb-chip.on{background:#1e293b;color:#fff}
    #setup-bar select{display:none}
    @media (max-width:767px){
      #hub-nav div:has(> [data-hub-group]){display:flex;width:100%}
      #hub-nav [data-hub-group]{flex:1 1 0;min-width:0;justify-content:center;gap:6px;padding:8px 6px;white-space:normal;line-height:1.2;text-align:center}
      #hub-nav [data-hub-group] svg{display:none}
      #setup-bar .sb-group,#setup-bar .sb-chip{display:none}
      #setup-bar select{display:block;flex:1;min-width:0;height:40px;padding:0 10px;border-radius:11px;border:1px solid #e2e8f0;background:#f8fafc;font-size:16px;font-weight:700;color:#1e293b}
    }
  `;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icons = () => { if (window.lucide) window.lucide.createIcons(); };
  const wait = ms => new Promise(r => setTimeout(r, ms));

  let cur = null;       // id of the setup screen on show, 'home', or null
  let opening = false;  // true while a module loader runs on our behalf
  let run = 0;

  function set(id) {
    cur = id;
    if (id) document.body.setAttribute('data-setup-item', id); else document.body.removeAttribute('data-setup-item');
    bar();
  }

  function bar() {
    let el = document.getElementById('setup-bar');
    const it = cur && cur !== 'home' ? byId(cur) : null;
    if (!it) { if (el) el.remove(); return; }
    const box = document.getElementById('view-container');
    if (!box) return;
    if (!el) {
      el = document.createElement('div');
      el.id = 'setup-bar';
      el.addEventListener('click', e => {
        const b = e.target.closest('[data-go]');
        if (b) { if (b.dataset.go === 'home') home(); else go(b.dataset.go); }
      });
      el.addEventListener('change', e => { if (e.target.matches('select')) go(e.target.value); });
    }
    if (el.nextElementSibling !== box) box.parentNode.insertBefore(el, box);
    const siblings = it.group.items.filter(x => x.can());
    el.innerHTML = `<button type="button" class="sb-back" data-go="home"><i data-lucide="arrow-left" class="h-4 w-4"></i>All setup</button>
      <span class="sb-group">${esc(it.group.title)}</span>
      ${siblings.map(x => `<button type="button" class="sb-chip${x.id === it.id ? ' on' : ''}" data-go="${x.id}">${esc(x.label)}</button>`).join('')}
      <select aria-label="Setup screen">${siblings.map(x => `<option value="${x.id}"${x.id === it.id ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>`;
    icons();
  }

  async function go(id) {
    const it = byId(id);
    if (!it || !it.can()) { if (window.showToast) window.showToast('You do not have access to this setup screen', 'error'); return; }
    const me = ++run;
    set(id);
    opening = true;
    try { it.open(); } finally { opening = false; }
    history.replaceState(null, '', '#setup?i=' + id);
    const steps = typeof it.click === 'function' ? it.click() : it.click;
    for (const sel of steps) {
      let el = null;
      for (let t = 0; t < it.wait / 150; t++) {
        if (me !== run || cur !== id) return;
        el = document.querySelector(sel);
        if (el && !el.closest('.hidden:not(.md\\:hidden)') ) break;
        el = null;
        await wait(150);
      }
      if (!el) { if (window.showToast) window.showToast('"' + it.label + '" is not available on this screen right now', 'error'); return; }
      await wait(250);   // let the screen finish picking its own default tab
      if (me !== run || cur !== id) return;
      (el.isConnected ? el : document.querySelector(sel) || el).click();
    }
  }

  function homeHtml() {
    const groups = mine();
    const row = it => `<button type="button" data-setup-go="${it.id}" data-find="${esc((it.label + ' ' + it.desc + ' ' + it.group.title + ' ' + it.words).toLowerCase())}"
        class="group/row w-full flex items-center gap-3 text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 min-h-[52px] transition-colors">
        <span class="flex-1 min-w-0">
          <span class="block text-[13.5px] font-bold text-slate-800 leading-snug">${esc(it.label)}</span>
          <span class="block text-[11.5px] font-medium text-slate-500 leading-snug mt-0.5">${esc(it.desc)}</span>
        </span>
        <i data-lucide="chevron-right" class="h-4 w-4 text-slate-300 group-hover/row:text-slate-600 shrink-0"></i>
      </button>`;
    const badge = g => `<span class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style="background:${g.color}14;color:${g.color}"><i data-lucide="${g.icon}" class="h-[18px] w-[18px]"></i></span>`;
    const desktop = `<div class="max-md:hidden" style="column-gap:16px;column-width:310px">${groups.map(g => `
      <section data-setup-group class="bg-white rounded-2xl border border-slate-200 p-2 mb-4" style="break-inside:avoid">
        <div class="flex items-center gap-3 px-2 pt-1.5 pb-2">${badge(g)}<h3 class="text-sm font-black text-slate-800">${esc(g.title)}</h3></div>
        ${g.items.map(row).join('')}
      </section>`).join('')}</div>`;
    const mobile = `<div class="md:hidden space-y-2.5">${groups.map(g => `
      <details data-setup-group class="bg-white rounded-2xl border border-slate-200"${groups.length < 3 ? ' open' : ''}>
        <summary class="flex items-center gap-3 p-3 min-h-[56px] cursor-pointer" style="list-style:none">${badge(g)}
          <span class="flex-1 text-sm font-black text-slate-800">${esc(g.title)}</span>
          <span class="text-[11px] font-black text-slate-400 bg-slate-100 rounded-lg px-2 py-0.5">${g.items.length}</span>
        </summary>
        <div class="px-1 pb-2">${g.items.map(row).join('')}</div>
      </details>`).join('')}</div>`;
    return `<div class="space-y-5 pb-10" id="setup-home">
      <div>
        <h2 class="text-2xl font-black text-slate-800 tracking-tight">${activeAdmin() ? 'Administration' : 'School/College Setup'}</h2>
        <p class="text-xs text-slate-400 font-bold uppercase tracking-widest mt-1">Everything you set up once, in one place</p>
        ${activeAdmin() ? app().hubNav('setup-home') : ''}
      </div>
      <input type="search" id="setup-find" placeholder="Find a setting…" autocomplete="off" name="ccpc-setup-search"
        class="w-full max-w-md h-11 px-4 bg-white border border-slate-200 rounded-xl text-base md:text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-blue-600">
      ${groups.length ? desktop + mobile : '<p class="py-16 text-center text-sm font-bold text-slate-400">There are no setup screens for your role.</p>'}
      <p id="setup-none" class="hidden py-10 text-center text-sm font-bold text-slate-400">Nothing found</p>
    </div>`;
  }

  function home() {
    const box = document.getElementById('view-container');
    if (!box) return;
    run++;
    set('home');
    opening = true;
    try { app().nav(activeAdmin() ? 'nav-dashboard' : 'nav-setup'); } finally { opening = false; }
    history.replaceState(null, '', '#setup');
    app().header(activeAdmin() ? 'Administration' : 'School/College Setup', 'settings-2');
    box.innerHTML = homeHtml();
    const root = box.firstElementChild;
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-setup-go]');
      if (b) go(b.dataset.setupGo);
    });
    root.querySelector('#setup-find').addEventListener('input', e => {
      const q = e.target.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      let any = false;
      root.querySelectorAll('[data-setup-group]').forEach(g => {
        let n = 0;
        g.querySelectorAll('[data-setup-go]').forEach(b => {
          const ok = q.every(t => b.dataset.find.includes(t));
          b.style.display = ok ? '' : 'none';
          if (ok) n++;
        });
        g.style.display = n ? '' : 'none';
        if (q.length && g.tagName === 'DETAILS') g.open = n > 0;
        any = any || n > 0;
      });
      root.querySelector('#setup-none').classList.toggle('hidden', any);
    });
    icons();
  }

  // #setup, #setup?i=<id> — also after a reload, when access lists may still be on their way.
  async function route() {
    const m = /[?&]i=([\w-]+)/.exec(location.hash);
    const it = m && byId(m[1]);
    if (!it) { home(); return; }
    const me = ++run;
    for (let t = 0; t < 30 && !it.can(); t++) { await wait(200); if (me !== run) return; }
    if (it.can()) go(it.id); else home();
  }

  // Called by the app each time a screen marks its menu item active.
  function onNav(id) {
    document.body.setAttribute('data-view-nav', id || '');
    if (opening) return;
    const it = cur && cur !== 'home' ? byId(cur) : null;
    if (it && it.navs.includes(id)) return;
    if (WHOLE[id]) { set(WHOLE[id]); return; }
    if (cur) set(null);
  }

  // Called by the app after it has decided which menu items this person sees.
  function refresh() {
    ['nav-transport', 'nav-db-backup', 'nav-xp-settings'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
    let link = document.getElementById('nav-setup');
    if (!link) {
      const after = document.getElementById('nav-system');
      if (!after) return;
      link = document.createElement('a');
      link.id = 'nav-setup';
      link.href = 'javascript:void(0)';
      link.className = 'nav-link';
      link.innerHTML = '<div class="nav-icon-box"><i data-lucide="settings-2" class="nav-icon"></i></div><span class="nav-text">School/College Setup</span>';
      link.addEventListener('click', () => { home(); if (window.closeMobileSidebar) window.closeMobileSidebar(); });
      after.parentNode.insertBefore(link, after.nextSibling);
      icons();
    }
    const show = !activeAdmin() && mine().length > 0;
    link.style.display = show ? '' : 'none';
    const host = document.getElementById('admin-links');
    if (show && host) host.classList.remove('hidden');
  }

  const style = document.createElement('style');
  style.textContent = CSS;
  (document.head || document.documentElement).appendChild(style);

  // A click on a menu item always means the module itself, not the setup screen that was open in it.
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('#main-sidebar a.nav-link');
    if (a && cur) set(null);
  }, true);

  window.CCPCSetup = {
    go, home, route, onNav, refresh,
    on: () => !!cur && cur !== 'home',
    items: () => mine().flatMap(g => g.items.map(it => ({ id: it.id, label: it.label, group: g.title, words: it.desc + ' ' + it.words }))),
  };
})();
