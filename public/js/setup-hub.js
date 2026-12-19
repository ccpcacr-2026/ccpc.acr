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
      I('club-management', 'Club management', 'Clubs, branches, club teachers, members and self-assignment', () => roles().some(r => r === 'Admin' || r === 'Cord'), 'nav-clubs', call('loadClubsView'), ['#clubsTabs [data-club-tab="manage"]'], 'clubs activity members'),
      I('routine-editor', 'Routine editor', 'Edit every class routine in a spreadsheet (computer only)', () => ['Admin', 'Cord'].includes(window.ACTIVE_ROLE), 'nav-dashboard', call('loadRoutineEditorView'), [], 'timetable periods classes teachers'),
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
  const mine = () => GROUPS.map(g => Object.assign({}, g, { items: all().filter(it => it.group === g && able(it)) })).filter(g => g.items.length);

  /* Access given to one person on one screen: 'view' = look, 'edit' = look and change, 'none' = nothing,
     no entry = their role decides. The server enforces it (lib/setup-access.mjs); here we only decide what to show. */
  let levels = {}, levelsFor = null, levelsReady = null;
  const userId = () => String((window.APP_USER && window.APP_USER.user_id) || '');
  const api = body => fetch('/api/setup-access', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(r => r.json()).then(r => { if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not reach the server'); return r; });

  function loadLevels() {
    const id = userId();
    if (!id) return Promise.resolve();
    if (levelsFor === id && levelsReady) return levelsReady;
    levelsFor = id; levels = {};
    levelsReady = api({ action: 'mine', user_id: id }).then(r => {
      if (levelsFor !== id) return;
      levels = r.levels || {};
      refresh();
      if (cur === 'home') home(); else bar();
    }).catch(() => { levelsFor = null; });
    return levelsReady;
  }

  const isAdmin = () => roles().includes('Admin');
  const ADMIN_BY_DEFAULT = ['payroll-people'];
  function able(it) {
    if (isAdmin()) return it.can();
    const l = levels[it.id];
    if (l === 'none') return false;
    if (l === 'view' || l === 'edit') return true;
    if (ADMIN_BY_DEFAULT.includes(it.id)) return false;
    return it.can();
  }
  const given = id => !isAdmin() && (levels[id] === 'view' || levels[id] === 'edit');

  // The module or tab permission each screen's own loader asks for.
  const KEY_OF = {
    'profile-fields': 'setup', 'house-colors': 'setup', 'student-login': 'setup', 'custom-forms': 'setup',
    'new-form': 'add_custom_form', 'class-teachers': 'access',
    'fee-heads': 'accounts_admin', 'fee-chart': 'accounts_admin',
    'payroll-fields': 'payroll_admin', 'payroll-grades': 'payroll_admin', 'payroll-sections': 'payroll_admin', 'payroll-people': 'payroll_admin', 'payroll-tax': 'payroll_admin',
    'transport-routes': 'transport', 'transport-gps': 'transport', 'transport-stops': 'transport', 'transport-staff': 'transport',
    'inventory-settings': 'inventory_admin',
    'study-points': 'xp_settings', 'study-badges': 'xp_settings', 'study-crowns': 'xp_settings', 'study-reviewers': 'xp_settings',
    'rewards-settings': 'rewards',
    'ai-menus': 'help_chat', 'ai-limits': 'help_chat', 'ai-topics': 'help_chat',
  };
  const opens = key => !!cur && given(cur) && KEY_OF[cur] === key;
  const AI_TABS = { menus: 'ai-menus', limits: 'ai-limits', topics: 'ai-topics' };
  const givenTab = tab => !!AI_TABS[tab] && cur === AI_TABS[tab] && given(cur);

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
    '#clubsTabs [data-club-tab="manage"]',
  ].map(s => 'body:not([data-setup-item]) ' + s)
    .concat(['settings'].map(t => `body[data-view-nav="nav-rewards"]:not([data-setup-item]) #view-container [role="tablist"] [data-tab="${t}"]`))
    .concat(['aisettings', 'menus', 'limits', 'topics'].map(t => `body[data-view-nav="nav-help-chat"]:not([data-setup-item]) #view-container [role="tablist"] [data-tab="${t}"]`));

  const TAB_BARS = [
    '[id^="prtab-"]', '[id^="trtab-"]', '[id^="attab-"]', '[id^="extab-"]', '[id^="fsetab-"]', '[id^="invAdminTab_"]',
    '#invAdminMobileBack', '#invAdminMobileGrid', '#adm-top-tabs', '#adm-cand-setup-tabs', '[data-setup-tabs]', '#hub-nav',
    '.ac-side', '#view-container [aria-label="AI and Gyany"]', '#clubsTabs',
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
    #setup-bar .sb-who{margin-left:auto;display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 12px;border-radius:11px;border:1px solid #e2e8f0;color:#475569;font-size:12.5px;font-weight:700}
    #setup-bar .sb-who:hover{background:#f8fafc;color:#1d4ed8}
    #setup-bar .sb-view{flex-basis:100%;display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:11px;background:#fffbeb;color:#92400e;font-size:12.5px;font-weight:700}
    .sh-row{display:flex;align-items:center;gap:2px}
    .sh-tag{font-size:10.5px;font-weight:800;color:#92400e;background:#fffbeb;border-radius:8px;padding:3px 8px;white-space:nowrap}
    .sh-who{position:relative;width:44px;height:44px;flex-shrink:0;display:flex;align-items:center;justify-content:center;border-radius:12px;color:#94a3b8}
    .sh-who:hover{background:#eff6ff;color:#1d4ed8}
    .sh-who b{position:absolute;top:3px;right:1px;min-width:17px;height:17px;padding:0 4px;border-radius:9px;background:#2563eb;color:#fff;font-size:10px;line-height:17px;text-align:center}
    .sh-who b:empty{display:none}
    #setup-who{position:fixed;inset:0;z-index:2147483200;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,.45)}
    #setup-who .sw-card{width:100%;max-width:520px;max-height:86vh;max-height:86dvh;display:flex;flex-direction:column;background:#fff;border-radius:22px;padding:18px;box-shadow:0 20px 50px rgba(15,23,42,.25)}
    #setup-who .sw-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
    #setup-who .sw-over{font-size:10.5px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:.09em}
    #setup-who h3{font-size:18px;font-weight:900;color:#1e293b;line-height:1.25}
    #setup-who .sw-x{width:40px;height:40px;flex-shrink:0;display:flex;align-items:center;justify-content:center;border-radius:12px;color:#64748b;background:#f1f5f9}
    #setup-who .sw-note{font-size:12.5px;font-weight:600;color:#64748b;line-height:1.45;margin:8px 0 12px}
    #setup-who .sw-find{width:100%;height:46px;padding:0 14px;border-radius:13px;border:1px solid #e2e8f0;background:#f8fafc;font-size:16px;font-weight:600;color:#1e293b;outline:none}
    #setup-who .sw-find:focus{border-color:#2563eb;background:#fff}
    #setup-who .sw-hits{display:flex;flex-direction:column;max-height:36vh;overflow-y:auto}
    #setup-who .sw-hit{display:flex;align-items:center;gap:10px;text-align:left;min-height:50px;padding:6px 10px;border-radius:12px}
    #setup-who .sw-hit:hover:not(:disabled){background:#eff6ff}
    #setup-who .sw-hit:disabled{opacity:.5}
    #setup-who .sw-hit em{font-style:normal;font-size:12px;font-weight:800;color:#2563eb;white-space:nowrap}
    #setup-who .sw-name{flex:1;min-width:0;display:flex;flex-direction:column}
    #setup-who .sw-name span{font-size:13.5px;font-weight:700;color:#1e293b;line-height:1.3}
    #setup-who .sw-name small{font-size:11px;font-weight:600;color:#94a3b8}
    #setup-who .sw-list{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:8px;margin-top:10px}
    #setup-who .sw-empty{padding:18px 6px;text-align:center;font-size:12.5px;font-weight:700;color:#94a3b8}
    #setup-who .sw-person{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px;border:1px solid #e2e8f0;border-radius:15px}
    #setup-who .sw-remove{min-height:36px;padding:0 10px;border-radius:10px;font-size:12px;font-weight:700;color:#94a3b8}
    #setup-who .sw-remove:hover{background:#fef2f2;color:#b91c1c}
    #setup-who .sw-seg{flex-basis:100%;display:flex;gap:4px;padding:4px;background:#f1f5f9;border-radius:12px}
    #setup-who .sw-seg button{flex:1;min-height:38px;border-radius:9px;font-size:12px;font-weight:800;color:#64748b}
    #setup-who .sw-seg button.on{color:#fff}
    #setup-who .sw-seg button.on.view{background:#2563eb}
    #setup-who .sw-seg button.on.edit{background:#059669}
    #setup-who .sw-seg button.on.none{background:#64748b}
    @media (max-width:767px){
      #setup-who{align-items:flex-end;padding:0}
      #setup-who .sw-card{max-width:none;border-radius:22px 22px 0 0;max-height:90vh;max-height:90dvh;padding-bottom:calc(18px + env(safe-area-inset-bottom))}
      #setup-bar .sb-who{width:40px;padding:0;justify-content:center}
      #setup-bar .sb-who span{display:none}
      #hub-nav div:has(> [data-hub-group]){display:flex;width:100%}
      #hub-nav [data-hub-group]{flex:1 1 0;min-width:0;justify-content:center;gap:6px;padding:8px 6px;white-space:normal;line-height:1.2;text-align:center}
      #hub-nav [data-hub-group] svg{display:none}
      /* the group's screens: a grid of buttons, not one squeezed line */
      #hub-nav div:has(> .hub-tab-btn){display:grid;grid-template-columns:1fr 1fr;gap:6px;overflow:visible;border-bottom:0}
      #hub-nav .hub-tab-btn{min-width:0;min-height:46px;margin:0;padding:6px 10px;gap:8px;justify-content:flex-start;text-align:left;white-space:normal;line-height:1.2;font-size:12.5px;background:#fff;border:1px solid #e2e8f0;border-radius:12px}
      #hub-nav .hub-tab-btn.border-blue-600{background:#eff6ff;border-color:#2563eb}
      #hub-nav .hub-tab-btn svg{display:block;width:17px;height:17px;flex-shrink:0}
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
        const w = e.target.closest('[data-who]');
        if (w) who(w.dataset.who);
      });
      el.addEventListener('change', e => { if (e.target.matches('select')) go(e.target.value); });
    }
    if (el.nextElementSibling !== box) box.parentNode.insertBefore(el, box);
    const siblings = it.group.items.filter(able);
    el.innerHTML = `<button type="button" class="sb-back" data-go="home"><i data-lucide="arrow-left" class="h-4 w-4"></i>All setup</button>
      <span class="sb-group">${esc(it.group.title)}</span>
      ${siblings.map(x => `<button type="button" class="sb-chip${x.id === it.id ? ' on' : ''}" data-go="${x.id}">${esc(x.label)}</button>`).join('')}
      <select aria-label="Setup screen">${siblings.map(x => `<option value="${x.id}"${x.id === it.id ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>
      ${isAdmin() ? `<button type="button" class="sb-who" data-who="${it.id}" aria-label="Who can access"><i data-lucide="user-cog" class="h-4 w-4"></i><span>Who can access</span></button>` : ''}
      ${!isAdmin() && levels[it.id] === 'view' ? '<p class="sb-view"><i data-lucide="eye" class="h-4 w-4"></i>View only. You can look here, but changes will not be saved.</p>' : ''}`;
    icons();
  }

  async function go(id) {
    const it = byId(id);
    if (!it || !able(it)) { if (window.showToast) window.showToast('You do not have access to this setup screen', 'error'); return; }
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
    const row = it => `<div class="sh-row" data-row data-find="${esc((it.label + ' ' + it.desc + ' ' + it.group.title + ' ' + it.words).toLowerCase())}">
      <button type="button" data-setup-go="${it.id}"
        class="group/row flex-1 min-w-0 flex items-center gap-3 text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 min-h-[52px] transition-colors">
        <span class="flex-1 min-w-0">
          <span class="block text-[13.5px] font-bold text-slate-800 leading-snug">${esc(it.label)}</span>
          <span class="block text-[11.5px] font-medium text-slate-500 leading-snug mt-0.5">${esc(it.desc)}</span>
        </span>
        ${!isAdmin() && levels[it.id] === 'view' ? '<span class="sh-tag">View only</span>' : ''}
        <i data-lucide="chevron-right" class="h-4 w-4 text-slate-300 group-hover/row:text-slate-600 shrink-0"></i>
      </button>
      ${isAdmin() ? `<button type="button" class="sh-who" data-who="${it.id}" title="Who can access" aria-label="Who can access ${esc(it.label)}"><i data-lucide="user-cog" class="h-[18px] w-[18px]"></i><b data-count="${it.id}"></b></button>` : ''}
    </div>`;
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
    loadLevels();
    opening = true;
    try { app().nav(activeAdmin() ? 'nav-dashboard' : 'nav-setup'); } finally { opening = false; }
    history.replaceState(null, '', '#setup');
    app().header(activeAdmin() ? 'Administration' : 'School/College Setup', 'settings-2');
    box.innerHTML = homeHtml();
    const root = box.firstElementChild;
    root.addEventListener('click', e => {
      const w = e.target.closest('[data-who]');
      if (w) { who(w.dataset.who); return; }
      const b = e.target.closest('[data-setup-go]');
      if (b) go(b.dataset.setupGo);
    });
    if (isAdmin()) people().then(counts).catch(() => {});
    root.querySelector('#setup-find').addEventListener('input', e => {
      const q = e.target.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      let any = false;
      root.querySelectorAll('[data-setup-group]').forEach(g => {
        let n = 0;
        g.querySelectorAll('[data-row]').forEach(b => {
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

  /* ── Admin: who can access one screen ── */
  const NOT_FROM_HERE = {
    'db-backups': 'Backups hold the whole database, so this stays with the Admin role.',
    'ai-settings': 'This screen holds the AI keys, so it stays with the Admin role.',
    'late-fees': 'Late fee rules stay with the main Admin account.',
    'club-management': 'Club management stays with the Admin and Cord roles.',
  };
  const ADMISSION_NOTE = 'Admission has its own access list. Open "Admission committee" and add the person there.';
  const LEVEL_NAMES = [['view', 'View'], ['edit', 'View & edit'], ['none', 'No access']];
  let roster = null;   // { grants, people }
  const people = () => roster ? Promise.resolve(roster) : api({ action: 'list' }).then(r => (roster = { grants: r.grants || {}, people: r.people || [] }));
  function counts() {
    document.querySelectorAll('#setup-home [data-count]').forEach(b => {
      const n = Object.keys((roster && roster.grants[b.dataset.count]) || {}).length;
      b.textContent = n || '';
    });
  }

  function who(id) {
    const it = byId(id);
    if (!it || document.getElementById('setup-who')) return;
    const fixed = NOT_FROM_HERE[id] || (/^admission-/.test(id) ? ADMISSION_NOTE : '');
    const box = document.createElement('div');
    box.id = 'setup-who';
    box.innerHTML = `<div class="sw-card" role="dialog" aria-modal="true" aria-labelledby="sw-title">
      <div class="sw-head">
        <div style="min-width:0"><p class="sw-over">Who can access</p><h3 id="sw-title">${esc(it.label)}</h3></div>
        <button type="button" class="sw-x" data-x aria-label="Close"><i data-lucide="x" class="h-5 w-5"></i></button>
      </div>
      ${fixed ? `<p class="sw-note">${esc(fixed)}</p>` : `
      <p class="sw-note">${ADMIN_BY_DEFAULT.includes(id)
        ? 'Only Admins can change this screen, unless you add a person here.'
        : 'Admins always have it. For everyone else their role decides, unless you add them here.'}</p>
      <input type="search" class="sw-find" placeholder="Add a person: type a name or ID" autocomplete="off" name="ccpc-setup-person">
      <div class="sw-hits"></div>
      <div class="sw-list"><p class="sw-empty">Loading…</p></div>`}
    </div>`;
    const close = () => { box.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(box);
    icons();
    const find = box.querySelector('.sw-find'), hits = box.querySelector('.sw-hits'), list = box.querySelector('.sw-list');
    const nameOf = p => p.name || p.id;
    const about = p => [p.designation, p.id].filter(Boolean).join(' · ');
    function drawList() {
      const here = roster.grants[id] || {};
      const rows = Object.keys(here).map(uid => ({ p: roster.people.find(x => x.id === uid) || { id: uid, name: '', designation: '' }, level: here[uid] }))
        .sort((a, b) => nameOf(a.p).localeCompare(nameOf(b.p)));
      list.innerHTML = rows.length ? rows.map(({ p, level }) => `<div class="sw-person" data-id="${esc(p.id)}">
          <div class="sw-name"><span>${esc(nameOf(p))}</span><small>${esc(about(p))}</small></div>
          <button type="button" class="sw-remove" data-level="">Remove</button>
          <div class="sw-seg" role="group" aria-label="Access for ${esc(nameOf(p))}">${LEVEL_NAMES.map(([v, t]) =>
            `<button type="button" data-level="${v}" class="${v === level ? 'on ' + v : ''}" aria-pressed="${v === level}">${t}</button>`).join('')}</div>
        </div>`).join('') : '<p class="sw-empty">Nobody has been added yet.</p>';
    }
    function drawHits() {
      const q = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (!q.length) { hits.innerHTML = ''; return; }
      const here = roster.grants[id] || {};
      const found = roster.people.filter(p => !here[p.id] && q.every(t => (p.name + ' ' + p.id + ' ' + p.designation).toLowerCase().includes(t))).slice(0, 8);
      hits.innerHTML = found.length ? found.map(p => {
        const admin = p.role.split(',').some(r => r.trim() === 'Admin');
        return `<button type="button" class="sw-hit" data-add="${esc(p.id)}"${admin ? ' disabled' : ''}>
          <span class="sw-name"><span>${esc(nameOf(p))}</span><small>${esc(about(p))}</small></span><em>${admin ? 'Admin, has it' : 'Add'}</em></button>`;
      }).join('') : '<p class="sw-empty">No one found with that name.</p>';
    }
    let busy = false;
    async function save(person, level, added) {
      if (busy) return;
      busy = true;
      try {
        roster.grants = (await api({ action: 'set', item: id, person, level })).grants || {};
        if (added) { find.value = ''; hits.innerHTML = ''; }
        drawList(); counts();
        if (window.showToast) window.showToast(added ? 'Added with View. Choose "View & edit" if they should be able to change it.' : 'Saved', 'success');
      } catch (e) {
        if (window.showToast) window.showToast(e.message, 'error');
      }
      busy = false;
    }
    box.addEventListener('click', e => {
      if (e.target === box || e.target.closest('[data-x]')) { close(); return; }
      if (!roster) return;
      const add = e.target.closest('[data-add]');
      if (add) { if (!add.disabled) save(add.dataset.add, 'view', true); return; }
      const b = e.target.closest('.sw-person [data-level]');
      if (b) save(b.closest('.sw-person').dataset.id, b.dataset.level);
    });
    if (fixed) return;
    find.addEventListener('input', () => { if (roster) drawHits(); });
    roster = null;
    people().then(() => { if (box.isConnected) { drawList(); drawHits(); counts(); } })
      .catch(e => { list.innerHTML = `<p class="sw-empty">${esc(e.message)}</p>`; });
  }

  // #setup, #setup?i=<id> — also after a reload, when access lists may still be on their way.
  async function route() {
    const m = /[?&]i=([\w-]+)/.exec(location.hash);
    const it = m && byId(m[1]);
    if (!it) { home(); return; }
    const me = ++run;
    for (let t = 0; t < 30; t++) {
      await loadLevels();
      if (me !== run) return;
      if (levelsFor && able(it)) break;
      await wait(200);
      if (me !== run) return;
    }
    if (able(it)) go(it.id); else home();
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
    loadLevels();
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
    go, home, route, onNav, refresh, opens, givenTab,
    on: () => !!cur && cur !== 'home',
    items: () => mine().flatMap(g => g.items.map(it => ({ id: it.id, label: it.label, group: g.title, words: it.desc + ' ' + it.words }))),
  };
})();
