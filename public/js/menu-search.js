/* Search box at the top of the sidebar: finds menu items, sub-menu items and the tabs inside each module.
   Menu and sub-menu items are read from the sidebar itself, so a new one is searchable without touching this file.
   Tabs inside a module are listed in INNER below; a tab is offered only if the person can see its menu item.
   When a module gets a new tab, add one line to INNER. */
(function () {
  'use strict';

  const roles = () => window.USER_ROLES || [window.ACTIVE_ROLE];
  const has = list => roles().some(r => list.includes(r));
  const isAdmin = () => has(['Admin']);
  const activeAdmin = () => window.ACTIVE_ROLE === 'Admin';
  const superAdmin = () => !!(window.APP_USER && String(window.APP_USER.user_id) === '12019183');
  const hub = id => () => window.hubGo(id);

  // [label, steps, options]
  // steps: what to click once the module is open, in order. A step starting with # . or [ is a selector,
  //        anything else is the text on the tab. A function is run instead of opening the module.
  // options: { if: () => bool, words: 'extra words to match' }
  const INNER = {
    'nav-my-classes': [
      ['Diary & homework', ['#coTabs [data-tab="diary"]'], { words: 'class coordinator check' }], ['Discipline', ['#coTabs [data-tab="discipline"]'], { words: 'class coordinator remark' }],
      ['Lesson plans', ['#coTabs [data-tab="plans"]'], { words: 'class coordinator approve' }], ['Materials', ['#coTabs [data-tab="materials"]'], { words: 'class coordinator approve' }],
      ['Distribution', ['#coTabs [data-tab="distribution"]'], { words: 'class coordinator syllabus' }], ['Coordinators', ['#coTabs [data-tab="setup"]'], { if: isAdmin, words: 'add assign class coordinator' }],
    ],
    'nav-events': [
      ['New competition', ['#evPage [data-act="newComp"]'], { words: 'event committee contest' }], ['House points', ['#evPage [data-tab="board"]'], { words: 'winner result score' }],
    ],
    'nav-marks-entry': [
      ['Progress', ['[data-a="tab"][data-v="progress"]'], { if: () => has(['Admin', 'VP', 'Cord']), words: 'marks remind' }], ['Exams', ['[data-a="tab"][data-v="exams"]'], { if: () => has(['Admin', 'VP', 'Cord']), words: 'new exam open close entry' }],
    ],
    'nav-syllabus': [['Import many at once', ['>[data-bulk]'], { words: 'csv excel chapters lessons upload' }]],
    'nav-dashboard': [
      ['Users', hub('sys-users'), { words: 'staff accounts' }],
      ['Register', hub('sys-register'), { if: () => ['HR', 'VP', 'Admin'].includes(window.ACTIVE_ROLE), words: 'add new teacher staff' }],
      ['Module Access', hub('sys-modules'), { if: activeAdmin, words: 'permission role' }],
      ['Per-Person Access', hub('sys-user-perms'), { if: activeAdmin, words: 'permission grant' }],
      ['Who has access', hub('sys-access-map'), { if: activeAdmin, words: 'permission view edit' }],
      ['SMS Gateway', hub('sys-sms-gateway'), { if: superAdmin, words: 'message provider password reset' }],
      ['Payment Gateway', hub('sys-payment-gateway'), { if: superAdmin, words: 'sslcommerz online fee' }],
      ['Profile Privacy', hub('sys-profile-fields'), { if: activeAdmin }],
      ['View as user', hub('sys-view-as'), { if: activeAdmin, words: 'impersonate check' }],
    ],
    'nav-admission-admin': [
      ['Dashboard', ['#adm-top-tabs [data-id="dashboard"]']],
      ['Applications', ['#adm-top-tabs [data-id="applist"]'], { words: 'applicants candidates' }],
      ['Import & Mapping', ['#adm-top-tabs [data-id="adm-cand-import"]'], { words: 'excel' }],
      ['Rooms', ['#adm-top-tabs [data-id="adm-cand-rooms"]']],
      ['Seat Allocation', ['#adm-top-tabs [data-id="adm-cand-alloc"]'], { words: 'seat plan' }],
      ['Scan', ['#adm-top-tabs [data-id="adm-cand-scan"]'], { words: 'qr' }],
      ['Marks Sheet', ['#adm-top-tabs [data-id="adm-cand-marks"]'], { words: 'result' }],
    ],
    'nav-payroll': [
      ['MPO', ['MPO'], { words: 'bill' }], ['Run & Payslips', ['Run & Payslips'], { words: 'salary sheet' }], ['Export', ['Export']],
      ['Remarks Log', ['Remarks Log']], ['Audit Log', ['Audit Log']],
    ],
    'nav-accounts-admin': [
      ['Chart of Accounts', ['Chart of Accounts'], { words: 'ledger' }], ['Chequebooks', ['Chequebooks'], { words: 'cheque check' }],
      ['Fees', ['Fees']],
      ['Generate Fees', ['Fees', '#fsetab-fees-generate'], { if: superAdmin }],
      ['Student Fees / Discounts', ['Fees', '#fsetab-fees-student'], { if: superAdmin, words: 'waiver remission' }],
      ['New Voucher', ['New Voucher'], { words: 'payment receipt journal' }], ['New Bill', ['New Bill']], ['Day Book', ['Day Book']],
      ['Trial Balance', ['Trial Balance']], ['Profit & Loss', ['Profit & Loss']], ['Balance Sheet', ['Balance Sheet']], ['Ledger Statement', ['Ledger Statement']],
    ],
    'nav-inventory-admin': [
      ['Stock', ['#invAdminTab_stock']], ['Registry', ['#invAdminTab_registry']], ['Distribute', ['#invAdminTab_distribute']],
      ['Reports', ['#invAdminTab_reports']], ['History', ['#invAdminTab_history']],
    ],
    'nav-announcements': [
      ['Class Device', ['.ann-type-tab[data-type="device"]'], { words: 'speaker' }],
      ['General (All)', ['.ann-type-tab[data-type="general"]'], { words: 'notice' }],
      ['Specific Student', ['.ann-type-tab[data-type="student"]']],
    ],
    'nav-calendar': [
      ['Month', ['Month']], ['List', ['List'], { words: 'events holiday' }],
      ['Manage', ['Manage'], { if: () => has(['Admin', 'VP', 'Cord']), words: 'add event holiday import' }],
    ],
    'nav-clubs': [
      ['Club Notices', ['Club Notices']],
    ],
    'nav-erp-import': [
      ['Yearly promotion', ['>#promotionCard'], { words: 'promote new class section roll session excel upload' }],
      ['Upload tabulation sheet', ['>#classRecords'], { words: 'tabulution previous class results half yearly excel' }],
      ['Aggregated result', ['>#crAgg'], { words: 'half yearly combine' }],
      ['Bulk import students', ['>#importFileInput'], { words: 'excel csv admit new upload' }],
    ],
    'nav-live-classes': [
      ['Attendance report', ['[data-report]'], { words: 'periods teachers students date' }],
      ['Staff in/out report', ['[data-report]', '[data-tab="staff"]'], { words: 'teacher punch attendance' }],
      ['Staff cards', ['>[data-cards]'], { if: () => has(['Admin', 'VP', 'Cord']), words: 'teacher nfc tag' }],
    ],
    'nav-exam-committee': [
      ['Exam routine', ['Exam routine']], ['Rooms & invigilators', ['Rooms & invigilators'], { words: 'duty' }],
      ['Seat plan', ['Seat plan']],
    ],
    'nav-distribution': [
      ['Syllabus', ['[data-tab="syllabus"]']], ['Print plan', ['[data-tab="print"]'], { words: 'lesson distribution' }],
      ['My classes', ['[data-tab="mine"]']], ['Subject links', ['[data-tab="links"]'], { words: 'book' }],
      ['Approvals', ['[data-tab="approvals"]'], { words: 'approve syllabus' }], ['Approvers', ['[data-tab="approvers"]'], { if: isAdmin }],
      ['Term calendars', ['[data-tab="calendars"]'], { if: () => has(['Admin', 'VP', 'Cord']) }], ['Student groups', ['[data-tab="groups"]'], { if: () => has(['Admin', 'VP', 'Cord']) }],
    ],
    'nav-id-card-process': [
      ['Teacher / Staff cards', ['[data-kind="teacher"]'], { if: () => has(['Admin', 'VP', 'Cord']), words: 'nfc tag add' }],
      ['Student cards', ['[data-kind="student"]'], { words: 'nfc tag bind' }],
      ['Scan & Bind', ['Scan & Bind'], { words: 'nfc qr' }],
      ['Manage Access', ['Manage Access'], { if: () => has(['Admin', 'Cord']) }],
    ],
    'nav-routine': [
      ['School', ['School']], ['College', ['College']], ['Honours', ['Honours']],
      ['Adjustment Board', ['#routineTopTabAdjust'], { if: () => has(['Admin', 'Cord']), words: 'substitute proxy class' }],
    ],
    'nav-lesson-plan': [
      ['My Plans', ['#lpTabMine']], ['Shared Library', ['#lpTabShared']], ['Favorites', ['#lpTabFavorites']],
      ['All Plans', ['#lpTabAll'], { if: isAdmin }],
      ['Bulk Import', ['[title="Bulk Import"]']], ['Import from NotebookLM', ['[title="Import from NotebookLM"]']],
      ['Duplicates', ['[title="Find lesson plans that look like duplicates"]']],
    ],
    'nav-question-bank': [
      ['My questions', ['My questions']], ['My sets', ['My sets']], ['Shared by others', ['Shared by others']],
    ],
    'nav-rewards': [
      ['Orders', ['[data-tab="orders"]']], ['Rewards', ['[data-tab="rewards"]'], { words: 'items prizes' }],
    ],
    'nav-help-chat': [
      ['Overview', ['[data-tab="overview"]']], ['To answer', ['[data-tab="toanswer"]']], ['History by person', ['[data-tab="people"]']],
      ['All questions', ['[data-tab="questions"]']], ['Ideas to improve', ['[data-tab="suggestions"]']], ['Saved answers', ['[data-tab="answers"]'], { words: 'faq' }],
      ['AI by person', ['[data-tab="aiusers"]'], { if: isAdmin }], ['Who can open this', ['[data-tab="access"]'], { if: isAdmin }],
    ],
    'nav-study-reviews': [
      ['Waiting', ['[data-study] [data-view="waiting"]'], { words: 'approve review' }], ['Checked', ['[data-study] [data-view="done"]']],
      ['Flashcards', ['[data-study] [data-view="cards"]']], ['My material', ['[data-study] [data-view="material"]'], { words: 'pdf video upload' }],
      ['All material', ['[data-study] [data-view="all"]']], ['Learning paths', ['[data-study] [data-view="paths"]']],
    ],
    'nav-forum': [
      ['Teacher', ['Teacher']], ['Student', ['Student']], ['System', ['System']],
    ],
    'nav-bus-tracker': [
      ['Bus list', ['#bt-tab-btn-list']], ['Route history', ['#bt-tab-btn-route']],
    ],
    'nav-erp-attendance': [
      ['Today', ['Today']], ['Daily Report', ['Daily Report']], ['Punch Log', ['Punch Log']],
      ['Devices', ['#attab-att-devices'], { words: 'device health esp32 wifi firmware' }],
      ['AD Devices', ['#attab-att-devices', '[data-dh-tab="nfc"]'], { words: 'attendance nfc terminal' }],
      ['P10 Displays', ['#attab-att-devices', '[data-dh-tab="p10"]'], { words: 'led board' }],
      ['Institute Devices', ['#attab-att-devices', '[data-dh-tab="inst"]'], { words: 'teacher staff punch in out' }],
    ],
    'nav-erp-exams': [
      ['Marks Entry', ['#extab-ex-marks'], { words: 'number result' }], ['Result Process', ['#extab-ex-process']],
      ['Board Exam Records', ['#extab-ex-board'], { words: 'ssc hsc' }], ['Seat Plan', ['#extab-ex-seatplan']], ['Timetable', ['#extab-ex-timetable'], { words: 'exam routine' }],
    ],
    'nav-erp-student_diary': [
      ['My Entries', ['#diaryTabMine']], ['Oversight', ['#diaryTabOversight']], ['My Cases', ['#diaryTabMyCases']], ['Committees', ['#diaryTabCommittees']],
    ],
  };
  // Options inside a module (buttons and actions). A step starting with > is not clicked: the person is
  // taken to it and it is highlighted, so searching never creates, saves or deletes anything.
  const OPTIONS = {
    'nav-db-backup': [['Backup Now', ['>[onclick="_dbBackupTriggerNow()"]'], { words: 'database' }]],
    'nav-registration-admin': [['Download photos as ZIP', ['>#regAdminDownloadBtn'], { words: 'picture' }]],
    'nav-lesson-plan': [['New Lesson Plan', ['>New Lesson Plan'], { words: 'add create write' }]],
    'nav-quizzes': [['New quiz', ['>[data-act="new"]'], { words: 'add create test' }]],
    'nav-question-bank': [['New questions', ['>[data-act="new"]'], { words: 'add create' }], ['Import questions from Excel', ['>[data-act="import"]'], { words: 'upload' }]],
    'nav-challenges': [['New challenge round', ['>+ New round'], { words: 'add create' }]],
    'nav-rewards': [['New reward', ['[data-tab="rewards"]', '>[data-new]'], { words: 'add create item' }]],
    'nav-routine': [['Class routine', ['[onclick="_openClassRoutine()"]'], { words: 'any class full week' }], ['Print Routines', ['>Print Routines'], { if: () => has(['Admin', 'Cord']) }]],
    'nav-calendar': [['Add event', ['Manage', '>Add Event'], { if: () => has(['Admin', 'VP', 'Cord']), words: 'new holiday' }]],
    'nav-admission-admin': [['Export templates', ['#adm-top-tabs [data-id="applist"]', 'details.adm-more summary', '>Export templates'], { words: 'excel print' }]],
    'nav-erp-students': [
      ['Add Student', ['>Add Student'], { words: 'new admit create' }], ['Choose columns', ['>Columns']],
      ['Edit many students at once', ['>#stuBulkEditBtn'], { words: 'bulk' }],
    ],
    'nav-erp-access': [
      ['New field category', ['>+ New Category'], { words: 'add student data access' }],
    ],
    'nav-erp-student_diary': [['Write a diary entry', ['>#diarySubmitBtn'], { words: 'homework add new complaint' }]],
  };
  Object.keys(OPTIONS).forEach(k => { INNER[k] = (INNER[k] || []).concat(OPTIONS[k]); });

  // Extra words that find a whole menu item.
  const WORDS = {
    'nav-payroll': 'salary', 'nav-my-payslips': 'salary pay', 'nav-accounts-admin': 'money finance fees', 'nav-routine': 'class schedule timetable',
    'nav-calendar': 'holiday event', 'nav-my-classes': 'class coordinator cord monitor my classes', 'nav-my-class': 'class teacher my class attendance students guardian', 'nav-events': 'competition committee house points winner participant', 'nav-distribution': 'syllabus term plan college honours', 'nav-live-classes': 'running period teacher punch', 'nav-hr-admin': 'recruitment job circular applicant', 'nav-marks-entry': 'exam number result', 'nav-system': 'staff accounts permission', 'nav-users-directory': 'staff teachers list phone',
    'nav-textbooks': 'book pdf curriculum', 'nav-sms-export': 'phone numbers message', 'nav-bus-tracker': 'gps location',
    'nav-erp-students': 'pupil roll', 'nav-erp-attendance': 'present absent', 'nav-erp-exams': 'result marks', 'nav-erp-photo': 'picture image',
  };

  const aside = () => document.getElementById('main-sidebar');
  const clean = s => String(s || '').toLowerCase().replace(/&/g, ' ').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function allowed(link, nav) {
    for (let n = link; n && n !== nav; n = n.parentElement) {
      if (n.style.display === 'none' || n.classList.contains('hidden')) return false;
    }
    return true;
  }
  const textOf = link => ((link.querySelector('.nav-text') || link).textContent || '').trim();

  function buildIndex() {
    const nav = aside().querySelector('nav');
    const out = [];
    const profile = aside().querySelector('#role-switcher:not(.hidden) .nav-link');
    if (profile) out.push({ label: 'Profile', path: '', link: profile, words: 'my information education photo' });
    const pass = document.getElementById('chg-pass-btn');
    if (pass && visible(pass)) out.push({ label: 'Change password', path: '', link: pass, words: '' });
    nav.querySelectorAll('a.nav-link').forEach(link => {
      if (!allowed(link, nav)) return;
      const label = textOf(link);
      if (!label) return;
      const sub = link.classList.contains('nav-sublink');
      const path = sub ? 'Student Portal' : '';
      if (link.id !== 'nav-student-portal') out.push({ label, path, link, words: WORDS[link.id] || '' });
      else out.push({ label, path, link, expand: true, words: '' });
      (INNER[link.id] || []).forEach(([name, steps, opt]) => {
        if (opt && opt.if && !opt.if()) return;
        out.push({ label: name, path: path ? path + ' › ' + label : label, link, steps, words: (opt && opt.words) || '' });
      });
    });
    if (window.CCPC_VALUE) out.push({ label: 'Value of the day', path: '', steps: () => window.CCPC_VALUE.show(), words: 'quote moving line' });
    if (window.CCPCSetup && window.CCPC_APP) window.CCPCSetup.items().forEach(s => {
      out.push({ label: s.label, path: 'Setup › ' + s.group, steps: () => window.CCPCSetup.go(s.id), words: 'setup settings ' + s.words });
    });
    return out;
  }

  function search(q) {
    const tokens = clean(q).split(' ').filter(Boolean);
    if (!tokens.length) return [];
    const scored = [];
    buildIndex().forEach((it, i) => {
      const label = clean(it.label), rest = clean(it.path + ' ' + it.words);
      let score = 0;
      for (const t of tokens) {
        if (label.startsWith(t)) score += 0;
        else if ((' ' + label).includes(' ' + t)) score += 1;
        else if (label.includes(t)) score += 2;
        else if ((' ' + rest).includes(' ' + t)) score += 4;
        else return;
      }
      if (label === tokens.join(' ')) score -= 2;   // the exact name always wins over a longer one
      scored.push({ it, score: score + (it.steps ? 0.5 : 0), i });
    });
    return scored.sort((a, b) => a.score - b.score || a.i - b.i).slice(0, 40).map(x => x.it);
  }

  // ── opening a result ──────────────────────────────────────────────────────
  let run = 0;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const visible = el => !!(el && el.getClientRects().length);
  const isSelector = s => /^[#.[]/.test(s);

  function find(step, old, point) {
    const fresh = el => !old.has(el) && !el.closest('#main-sidebar');
    if (isSelector(step) || /^details/.test(step)) {
      const all = [...document.querySelectorAll(step)].filter(fresh);
      return all.find(visible) || (point ? null : all[0]) || null;
    }
    const want = clean(step);
    const all = [...document.querySelectorAll(point ? 'button, summary, a, p, h3, h4' : 'button, [role="tab"]')].filter(el => fresh(el) && visible(el));
    return all.find(el => clean(el.textContent) === want)
      || all.find(el => clean(el.textContent).replace(/ \d+$/, '') === want) || null;
  }

  async function open(it) {
    const mine = ++run;
    reset();
    if (typeof it.steps === 'function') { it.steps(); closeDrawer(); return; }
    if (it.expand) {
      const host = document.getElementById('erp-links');
      if (host && host.classList.contains('collapsed')) it.link.click();
      it.link.scrollIntoView({ block: 'start' });
      return;
    }
    // Remember what is on the page now, so a tab with the same name in the old screen is not clicked.
    const box = document.getElementById('view-container');
    let old = new Set(box ? box.querySelectorAll('*') : []);
    it.link.click();
    closeDrawer();
    for (const raw of it.steps || []) {
      const point = raw[0] === '>';
      const step = point ? raw.slice(1) : raw;
      let el = null;
      for (let t = 0; t < 60 && !el; t++) {          // up to ~9 s for a screen that loads its data first
        if (mine !== run) return;
        el = find(step, t < 25 ? old : new Set(), point);
        if (!el) await wait(150);
      }
      if (!el) { if (window.showToast) window.showToast('Opened ' + textOf(it.link) + '. "' + it.label + '" is not on this screen right now.', 'error'); return; }
      await wait(350);                               // let the screen finish picking its own default tab
      if (mine !== run) return;
      if (!el.isConnected) el = find(step, new Set(), point);
      if (!el) return;
      if (point) { highlight(el); return; }
      el.click();
      old = new Set();
    }
  }

  function highlight(el) {
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    el.classList.add('ms-found');
    const off = () => { el.classList.remove('ms-found'); document.removeEventListener('pointerdown', off, true); };
    setTimeout(() => document.addEventListener('pointerdown', off, true), 400);
    setTimeout(off, 6000);
  }

  function closeDrawer() { if (window.closeMobileSidebar && window.innerWidth < 768) window.closeMobileSidebar(); }

  // ── the box ───────────────────────────────────────────────────────────────
  let input, list, nav, results = [], active = 0;

  function draw() {
    const q = input.value.trim();
    nav.style.display = q ? 'none' : '';
    list.style.display = q ? 'block' : 'none';
    if (!q) return;
    results = search(q);
    active = 0;
    list.innerHTML = results.length
      ? results.map((r, i) => `<button type="button" class="ms-row${i ? '' : ' on'}" data-i="${i}"><span class="ms-label">${esc(r.label)}</span>${r.path ? `<span class="ms-path">${esc(r.path)}</span>` : ''}</button>`).join('')
      : '<p class="ms-empty">Nothing found</p>';
    list.scrollTop = 0;
  }
  function move(d) {
    if (!results.length) return;
    active = (active + d + results.length) % results.length;
    list.querySelectorAll('.ms-row').forEach((b, i) => b.classList.toggle('on', i === active));
    const on = list.querySelector('.ms-row.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  }
  function reset() { if (input) { input.value = ''; draw(); input.blur(); } }

  const CSS = `
    .ms-found{outline:3px solid #f59e0b !important;outline-offset:3px !important;animation:ms-pulse 1s ease-in-out infinite}
    @keyframes ms-pulse{0%,100%{box-shadow:0 0 0 3px rgba(245,158,11,.15)}50%{box-shadow:0 0 0 10px rgba(245,158,11,.38)}}
    @media (prefers-reduced-motion:reduce){.ms-found{animation:none}}
    #menu-search{position:relative;flex-shrink:0;padding:8px 10px 2px}
    #menu-search svg{position:absolute;left:21px;top:19px;width:15px;height:15px;color:#64748b;pointer-events:none}
    #menu-search input{width:100%;height:38px;padding:0 10px 0 34px;border-radius:12px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);color:#f1f5f9;font-size:13px;font-weight:600;outline:none}
    #menu-search input::placeholder{color:#64748b}
    #menu-search input:focus{border-color:rgba(99,102,241,.6);background:rgba(255,255,255,.08)}
    #menu-search input::-webkit-search-cancel-button{filter:invert(.6)}
    #menu-search-results{display:none;flex:1;min-height:0;overflow-y:auto;padding:6px 8px}
    #menu-search-results .ms-row{display:block;width:100%;text-align:left;padding:9px 10px;margin-bottom:2px;border-radius:12px;border:1px solid transparent;background:transparent;min-height:40px}
    #menu-search-results .ms-row:hover{background:rgba(255,255,255,.05)}
    #menu-search-results .ms-row.on{background:rgba(99,102,241,.18);border-color:rgba(99,102,241,.35)}
    #menu-search-results .ms-label{display:block;color:#e2e8f0;font-size:13px;font-weight:700;line-height:1.3}
    #menu-search-results .ms-path{display:block;color:#818cf8;font-size:10.5px;font-weight:600;margin-top:1px}
    #menu-search-results .ms-empty{color:#64748b;font-size:12px;text-align:center;padding:24px 0}
    @media (max-width:767px){#menu-search input{font-size:16px}}
    @media (min-width:768px){#main-sidebar.sidebar-collapsed #menu-search,#main-sidebar.sidebar-collapsed #menu-search-results{display:none !important}
      #main-sidebar.sidebar-collapsed nav{display:block !important}}
  `;

  // ── on a phone: a search button, opening a small pop-up of icons and results ──
  const GLASS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>';
  // the id ends in "Overlay" on purpose: the app closes anything named so on the
  // phone's Back button (see _modalBackStack in app.js), so there is no history code here
  let sheet = null;

  function closeSheet(then) {
    if (sheet) sheet.remove();
    sheet = null;
    if (then) then();
  }

  function openSheet() {
    if (!aside()) return;
    if (sheet && sheet.isConnected && !sheet.classList.contains('hidden')) return;
    if (sheet) sheet.remove();
    sheet = document.createElement('div');
    sheet.id = 'menuSearchOverlay';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', 'Search the menu');
    sheet.innerHTML = `<div class="ms-card">
        <div class="ms-top">
          <label>${GLASS}<input type="search" placeholder="Search menus and settings…" aria-label="Search menu" autocomplete="off" spellcheck="false" enterkeyhint="search" name="ccpc-menu-search-phone"></label>
          <button type="button" class="ms-back" aria-label="Close search">&#10005;</button>
        </div><div class="ms-body"></div></div>`;
    document.body.appendChild(sheet);
    const box = sheet.querySelector('input'), body = sheet.querySelector('.ms-body');
    let shown = [];
    // the menu's own icon where there is one, otherwise the first letter, on a tint that repeats down the list
    const icon = (it, i) => {
      const own = it.link && it.link.querySelector('svg, i, [aria-hidden="true"]');
      return `<span class="ms-ic t${i % 6}" aria-hidden="true">${own ? own.outerHTML : esc(String(it.label).charAt(0))}</span>`;
    };
    const paint = () => {
      const q = box.value.trim();
      shown = (q ? search(q) : buildIndex().filter(it => it.link && !it.steps)).filter(it => !it.expand);
      body.className = 'ms-body' + (q ? '' : ' ms-grid');
      body.innerHTML = shown.length
        ? shown.map((r, i) => `<button type="button" class="ms-item" data-i="${i}">${icon(r, i)}<span class="ms-t"><b>${esc(r.label)}</b>${q && r.path ? `<small>${esc(r.path)}</small>` : ''}</span></button>`).join('')
        : '<p class="ms-none">Nothing found. Try another word.</p>';
      body.scrollTop = 0;
    };
    box.addEventListener('input', paint);
    box.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && box.value.trim() && shown[0]) { e.preventDefault(); const it = shown[0]; closeSheet(() => open(it)); }
    });
    sheet.addEventListener('click', e => {
      if (e.target === sheet || e.target.closest('.ms-back')) { closeSheet(); return; }
      const b = e.target.closest('.ms-item');
      if (b) { const it = shown[Number(b.dataset.i)]; closeSheet(() => open(it)); }
    });
    paint();
    // the keyboard stays down until the box is tapped, so the whole grid can be seen first
  }

  function addPhoneButton() {
    const nav = document.getElementById('mobileTopBarNavBtn');
    if (!nav || document.getElementById('ms-phone-btn')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'ms-phone-btn';
    b.className = nav.className + ' md:hidden';
    b.setAttribute('aria-label', 'Search the menu');
    b.innerHTML = GLASS;
    b.addEventListener('click', openSheet);
    nav.after(b);
    const style = document.createElement('style');
    style.textContent = `
      #ms-phone-btn svg{width:17px;height:17px}
      @media (max-width:419px){#mobileTopBarNavBtn ~ div:has(> h1){display:none !important}}
      #menuSearchOverlay{position:fixed;inset:0;z-index:2147483100;display:flex;align-items:flex-start;justify-content:center;padding:calc(52px + env(safe-area-inset-top)) 10px 10px;background:rgba(15,23,42,.5)}
      #menuSearchOverlay .ms-card{display:flex;flex-direction:column;width:100%;max-width:420px;max-height:min(68vh,520px);background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 24px 50px -12px rgba(15,23,42,.55);animation:ms-in .16s ease-out}
      @keyframes ms-in{from{opacity:0;transform:translateY(-8px) scale(.97)}}
      #menuSearchOverlay .ms-top{display:flex;align-items:center;gap:6px;padding:8px;border-bottom:1px solid #eef2f7}
      #menuSearchOverlay .ms-back{width:34px;height:34px;min-width:34px;min-height:34px;flex-shrink:0;border:0;border-radius:10px;background:#f1f5f9;color:#475569;font-size:13px;font-weight:900}
      #menuSearchOverlay label{position:relative;flex:1;min-width:0;margin:0}
      #menuSearchOverlay label svg{position:absolute;left:11px;top:10px;width:15px;height:15px;color:#6366f1;pointer-events:none}
      #menuSearchOverlay input{width:100%;height:36px;min-height:36px !important;padding:0 8px 0 32px !important;border-radius:10px;border:1px solid #e2e8f0;background:#f8fafc;color:#0f172a;font-size:16px !important;font-weight:600;outline:none}
      #menuSearchOverlay input::placeholder{font-size:13px;font-weight:500}
      #menuSearchOverlay input:focus{border-color:#6366f1;background:#fff}
      #menuSearchOverlay .ms-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:6px}
      #menuSearchOverlay .ms-none{padding:24px 10px;text-align:center;font-size:12px;font-weight:600;color:#94a3b8}
      #menuSearchOverlay .ms-item{display:flex;align-items:center;gap:9px;width:100%;min-height:38px;padding:4px 6px;text-align:left;border:0;background:none;border-radius:10px}
      #menuSearchOverlay .ms-item:active{background:#eef2ff}
      #menuSearchOverlay .ms-t{min-width:0;line-height:1.25}
      #menuSearchOverlay .ms-t b{display:block;font-size:12.5px;font-weight:700;color:#1e293b}
      #menuSearchOverlay .ms-t small{display:block;font-size:10px;font-weight:600;color:#6366f1}
      #menuSearchOverlay .ms-ic{display:flex;align-items:center;justify-content:center;flex:none;width:30px;height:30px;border-radius:9px;font-size:14px;font-weight:900;overflow:hidden}
      #menuSearchOverlay .ms-ic svg,#menuSearchOverlay .ms-ic i{width:16px !important;height:16px !important;color:inherit !important}
      #menuSearchOverlay .ms-ic *{margin:0}
      #menuSearchOverlay .t0{background:#e0e7ff;color:#4338ca}#menuSearchOverlay .t1{background:#fce7f3;color:#be185d}#menuSearchOverlay .t2{background:#dcfce7;color:#15803d}
      #menuSearchOverlay .t3{background:#ffedd5;color:#c2410c}#menuSearchOverlay .t4{background:#e0f2fe;color:#0369a1}#menuSearchOverlay .t5{background:#f3e8ff;color:#7e22ce}
      #menuSearchOverlay .ms-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:2px;align-content:start}
      #menuSearchOverlay .ms-grid .ms-item{flex-direction:column;justify-content:flex-start;gap:4px;padding:7px 2px;text-align:center}
      #menuSearchOverlay .ms-grid .ms-ic{width:38px;height:38px;border-radius:12px}
      #menuSearchOverlay .ms-grid .ms-ic svg,#menuSearchOverlay .ms-grid .ms-ic i{width:19px !important;height:19px !important}
      #menuSearchOverlay .ms-grid .ms-t{width:100%}
      #menuSearchOverlay .ms-grid .ms-t b{font-size:10px;line-height:1.2;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
      #menuSearchOverlay .ms-grid .ms-none{grid-column:1/-1}`;
    document.head.appendChild(style);
  }

  function init() {
    addPhoneButton();
    const side = aside();
    nav = side && side.querySelector('nav');
    if (!nav || document.getElementById('menu-search')) return;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    const wrap = document.createElement('div');
    wrap.id = 'menu-search';
    wrap.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>'
      + '<input type="search" placeholder="Search menu…" aria-label="Search menu" autocomplete="off" spellcheck="false" name="ccpc-menu-search" readonly>';
    list = document.createElement('div');
    list.id = 'menu-search-results';
    list.className = 'custom-scrollbar';
    nav.parentNode.insertBefore(wrap, nav);
    nav.parentNode.insertBefore(list, nav);
    input = wrap.querySelector('input');
    // read-only until it is used: a browser never auto-fills a read-only box (it was filling the logged-in ID here)
    const arm = () => input.removeAttribute('readonly');
    input.addEventListener('focus', arm); input.addEventListener('pointerdown', arm);
    input.addEventListener('input', draw);
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (input.value.trim() && results[active]) open(results[active]); }
      else if (e.key === 'Escape') reset();
    });
    list.addEventListener('click', e => {
      const b = e.target.closest('.ms-row');
      if (b) open(results[Number(b.dataset.i)]);
    });
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && String(e.key).toLowerCase() === 'k' && visible(input)) {
        e.preventDefault(); input.focus(); input.select();
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
