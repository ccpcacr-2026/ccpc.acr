/* Class Coordinator — the class coordinator's page: diary and homework, discipline, lesson plans, study materials
 * and lesson distribution of the classes given to them; Admin also chooses the coordinators here.
 * It opens on what still needs action, with a count on every tab. A phone gets cards and a bottom bar,
 * a wider screen gets tables. */
(function () {
  'use strict';
  if (window.CCPC_COORD) return;
  var me = null, tab = 'diary', pick = '', store = {}, errors = {}, only = '', show = 'todo', q = '';
  var el = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var phone = function () { return window.innerWidth < 768; };
  var uid = function () { return window.APP_USER && window.APP_USER.user_id; };
  var day = function (v) { var d = new Date(v); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
  function post(url, body) { return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }); }
  function call(action, extra) {
    var b = { action: action, class: pick || undefined };
    for (var k in extra || {}) b[k] = extra[k];
    return post('/api/coordinator', b).then(function (j) { if (j.result !== 'success') throw new Error(j.message || 'Something went wrong.'); return j; });
  }
  function toast(t, kind) { if (window.showToast) window.showToast(t, kind); else window.alert(t); }

  // tab: [key, data it reads, desktop name, phone name, icon]
  var TABS = [['diary', 'diary', 'Diary & homework', 'Diary', '📔'], ['discipline', 'diary', 'Discipline', 'Discipline', '⚠️'], ['plans', 'plans', 'Lesson plans', 'Plans', '📝'],
    ['materials', 'materials', 'Materials', 'Files', '📎'], ['distribution', 'distribution', 'Distribution', 'Term plan', '🗓️'], ['setup', 'setup', 'Coordinators', 'Manage', '👥']];
  var tabOf = function (k) { return TABS.filter(function (t) { return t[0] === k; })[0]; };

  function css() {
    if (el('coCss')) return;
    var s = document.createElement('style'); s.id = 'coCss';
    s.textContent = '#coPage{position:fixed;inset:0;z-index:80;background:#f1f5f9;display:flex;flex-direction:column;font-size:13px;color:#0f172a}'
      + '#coPage header{display:flex;gap:8px;align-items:center;padding:10px 14px;background:#0f766e;color:#fff}#coPage header .co-h{margin-right:auto;min-width:0}#coPage header h2{font-size:16px;font-weight:900;margin:0}#coPage header small{display:block;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
      + '#coPage select,#coPage textarea,#coPage input[type=search]{border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;background:#fff;color:#0f172a;font:inherit;min-height:44px}'
      + '#coTabs{display:flex;gap:6px;padding:8px 14px;overflow-x:auto;background:#fff;border-bottom:1px solid #e2e8f0;flex:0 0 auto}'
      + '.co-b{border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:10px;padding:8px 14px;font-weight:800;min-height:44px;white-space:nowrap;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px}'
      + '.co-b.on,.co-b.go{background:#0f766e;border-color:#0f766e;color:#fff}.co-b.warn{border-color:#b45309;color:#b45309}'
      + '.co-n{background:#dc2626;color:#fff;border-radius:999px;min-width:18px;padding:0 5px;font-size:10px;font-weight:900;line-height:18px;text-align:center}'
      + '#coBody{flex:1;overflow:auto;padding:14px;-webkit-overflow-scrolling:touch}.co-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px;margin-bottom:10px}'
      + '.co-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px}.co-bar input{flex:1;min-width:180px}.co-chips{display:flex;gap:6px;overflow-x:auto;flex:0 0 100%;padding-bottom:2px}.co-chips .co-b{border-radius:999px}'
      + '.co-t{width:100%;border-collapse:collapse;background:#fff}.co-t th{background:#334155;color:#fff;text-align:left;padding:8px;font-size:11px}.co-t td{border-bottom:1px solid #e2e8f0;padding:8px;vertical-align:top}'
      + '.co-chip{display:inline-block;border-radius:999px;padding:2px 9px;font-size:11px;font-weight:800;background:#e2e8f0;color:#334155}.co-chip.g{background:#dcfce7;color:#166534}.co-chip.a{background:#fef3c7;color:#92400e}.co-chip.r{background:#fee2e2;color:#991b1b}'
      + '.co-acts{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.co-empty{text-align:center;color:#64748b;padding:40px 10px;font-weight:700}'
      + '.co-msg{white-space:pre-wrap;overflow-wrap:anywhere}.co-msg.cut{display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}.co-more{border:0;background:none;color:#0f766e;font-weight:900;padding:8px 0;cursor:pointer}'
      + '.co-shade{position:fixed;inset:0;z-index:90;background:rgba(15,23,42,.5);display:flex;align-items:center;justify-content:center;padding:14px}.co-shade .co-card{width:100%;max-width:640px;max-height:100%;overflow:auto;margin:0}'
      // the phone's own look
      + '@media(max-width:767px){#coTabs{order:3;display:grid;grid-template-columns:repeat(5,1fr);gap:0;padding:4px 4px calc(4px + env(safe-area-inset-bottom));border-top:1px solid #e2e8f0;border-bottom:0;overflow:visible}'
      + '#coTabs button{position:relative;border:0;background:none;color:#64748b;font-size:10px;font-weight:800;display:flex;flex-direction:column;align-items:center;gap:2px;min-height:52px;padding:6px 0;border-radius:10px;cursor:pointer}#coTabs button i{font-style:normal;font-size:19px;line-height:22px}#coTabs button.on{background:#ccfbf1;color:#115e59}#coTabs .co-n{position:absolute;top:2px;left:54%}'
      + '#coPage header{padding:8px 10px}#coPage header .co-b{padding:6px 12px}#coPage select,#coPage input,#coPage textarea{font-size:16px}#coBody{padding:10px}.co-bar input{flex:0 0 100%}.co-acts .co-b{flex:1}'
      + '.co-shade{align-items:flex-end;padding:0}.co-shade .co-card{border-radius:18px 18px 0 0;max-height:85%;padding:16px 14px calc(16px + env(safe-area-inset-bottom))}}';
    document.head.appendChild(s);
  }

  var chip = function (t, k) { return '<span class="co-chip ' + (k || '') + '">' + esc(t) + '</span>'; };
  var btn = function (label, act, id, cls) { return '<button type="button" class="co-b ' + (cls || '') + '" data-act="' + act + '" data-id="' + id + '">' + label + '</button>'; };
  var long = function (t) {
    t = String(t || ''); var cut = t.length > 160 || t.split('\n').length > 4;
    return '<div class="co-msg' + (cut ? ' cut' : '') + '">' + esc(t) + '</div>' + (cut ? '<button type="button" class="co-more" data-more="1">Show all</button>' : '');
  };

  // Every list row, ready for both looks: card() on a phone, cells on a wider screen.
  var SYL = { approved: ['Approved', 'g'], submitted: ['Waiting for approval', 'a'], returned: ['Sent back', 'r'], draft: ['Draft', ''], none: ['Not made', 'r'] };
  var TYPE = { homework: 'Homework', compliment: 'Compliment', wish: 'Wish', discipline: 'Discipline' };
  var VERDICT = { checked: 'Checked', returned: 'Sent back', remark: 'Remarked', approved: 'Approved' };
  function diaryRow(e) {
    var v = e.review, cls = String(e.class || '') + (e.section ? '-' + e.section : '');
    var state = v ? chip(VERDICT[v.decision] || v.decision, v.decision === 'checked' ? 'g' : 'a') + ' <small>' + esc(v.by) + (v.note ? ': ' + esc(v.note) : '') + '</small>' : chip('Not checked');
    var kind = chip(TYPE[e.type] || e.type, e.discipline ? 'r' : '') + (e.case_status ? ' ' + chip(e.case_status, 'a') : '') + (e.students ? ' <small>' + e.students + ' student(s)</small>' : '');
    var text = (e.subject ? '<b>' + esc(e.subject) + '</b>' : '') + long(e.message) + (e.due ? '<small>Due ' + day(e.due) + '</small>' : '');
    return { id: e.id, cls: cls, todo: !v, hay: [cls, e.subject, e.message, e.teacher].join(' '), head: kind, when: day(e.at), text: text, who: e.teacher, state: v ? state : '',
      acts: e.discipline ? btn('Add remark', 'remark', e.id, 'go') : btn('✓ Checked', 'checked', e.id, 'go') + btn('Send back', 'diaryBack', e.id, 'warn'),
      cells: [esc(cls), kind + '<br>' + text, esc(e.teacher) + ' · ' + day(e.at), state] };
  }
  var VIEWS = {
    diary: { cols: ['Class', 'Entry', 'Teacher', 'Checked'], filter: ['To check', 'All'], rows: function (d) { return d.items.filter(function (e) { return !e.discipline; }).map(diaryRow); } },
    discipline: { cols: ['Class', 'Entry', 'Teacher', 'Remark'], filter: ['No remark yet', 'All'], rows: function (d) { return d.items.filter(function (e) { return e.discipline; }).map(diaryRow); } },
    plans: { cols: ['Class', 'Subject', 'Lesson', 'Teacher'], rows: function (d) {
      return d.items.map(function (p) {
        var lesson = esc(p.chapter) + '<br>' + esc(p.lesson_number) + '. ' + esc(p.topic);
        return { id: p.id, cls: p.class_name, todo: true, hay: [p.class_name, p.subject, p.chapter, p.topic, p.teacher].join(' '), head: chip(p.subject) + (p.version ? ' <small>' + esc(p.version) + '</small>' : ''), when: day(p.updated_at), text: lesson, who: p.teacher, state: '',
          acts: btn('Open', 'open', p.id) + btn('✓ Approve', 'approve', p.id, 'go') + btn('Send back', 'planBack', p.id, 'warn'),
          cells: [esc(p.class_name) + ' <small>' + esc(p.version || '') + '</small>', '<b>' + esc(p.subject) + '</b>', lesson, esc(p.teacher) + ' · ' + day(p.updated_at)] };
      });
    } },
    materials: { cols: ['Class', 'Material', 'From', 'Status'], filter: ['To approve', 'All'], rows: function (d) {
      return d.items.map(function (m) {
        var about = [m.subject, m.chapter].filter(Boolean).join(' · '), waiting = m.status === 'pending';
        var text = '<b>' + esc(m.title) + '</b><br><small>' + esc(about) + '</small>', state = chip(m.status, m.status === 'approved' ? 'g' : 'a');
        var view = /^https?:\/\//i.test(m.url || '') ? '<a class="co-b" href="' + esc(m.url) + '" target="_blank" rel="noopener">View</a>' : '';
        return { id: m.id, cls: m.class_name, todo: waiting, hay: [m.class_name, m.title, about, m.owner_name].join(' '), head: state, when: day(m.created_at), text: text, who: m.owner_name, state: '',
          acts: view + (waiting ? btn('✓ Approve', 'matOk', m.id, 'go') + btn('Reject', 'matNo', m.id, 'warn') : ''),
          cells: [esc(m.class_name), text, esc(m.owner_name) + ' · ' + day(m.created_at), state] };
      });
    } },
    distribution: { cols: ['Class', 'Subject', 'Teacher', 'A week', 'Syllabus', 'Plan'], filter: ['Needs attention', 'All'], rows: function (d) {
      return d.items.map(function (x) {
        var s = SYL[x.syllabus] || SYL.none, plan = x.planned ? chip('Plan made', 'g') : chip('No plan', 'r');
        return { cls: x.class_name, todo: !x.planned || x.syllabus !== 'approved', hay: [x.class_name, x.subject, x.teachers].join(' '), head: plan, when: x.periods + ' a week', text: '<b>' + esc(x.subject) + '</b>', who: x.teachers, state: '<small>Syllabus </small>' + chip(s[0], s[1]), acts: '',
          cells: [esc(x.class_name), '<b>' + esc(x.subject) + '</b>', esc(x.teachers), x.periods, chip(s[0], s[1]), plan] };
      });
    } }
  };

  var rowsOf = function (k) { var d = store[tabOf(k)[1]]; return d && VIEWS[k] ? VIEWS[k].rows(d) : []; };
  // how many are waiting on the coordinator; lesson plans are sent already filtered, the newest 100 of them
  var waiting = function (k) { if (k === 'setup') return 0; if (k === 'plans') return store.plans ? store.plans.waiting : 0; return rowsOf(k).filter(function (r) { return r.todo; }).length; };
  function shown() {
    var v = VIEWS[tab], words = q.toLowerCase();
    return rowsOf(tab).filter(function (r) { return (!v.filter || show === 'all' || r.todo) && (!only || r.cls === only) && (!words || r.hay.toLowerCase().indexOf(words) >= 0); });
  }

  function tabs() {
    var nav = el('coTabs'); if (!nav) return;
    var small = phone();
    nav.innerHTML = TABS.filter(function (t) { return t[0] !== 'setup' || (me.admin && !small); }).map(function (t) {
      var n = waiting(t[0]), badge = n ? '<span class="co-n">' + (n > 99 ? '99+' : n) + '</span>' : '';
      return '<button type="button" class="' + (small ? '' : 'co-b ') + (tab === t[0] ? 'on' : '') + '" data-tab="' + t[0] + '">' + (small ? '<i aria-hidden="true">' + t[4] + '</i>' + t[3] : t[2]) + badge + '</button>';
    }).join('');
  }

  var seq = 0;
  function fetchData(key, n) {
    delete errors[key];
    return call(key).then(function (j) { if (n !== seq) return; store[key] = j; }).catch(function (e) { if (n === seq) errors[key] = e.message; })
      .then(function () { if (n !== seq) return; tabs(); if (tabOf(tab)[1] === key) paint(); });
  }
  // all the lists are read together, so every tab can show how much is waiting
  function loadAll() { var n = ++seq; store = {}; errors = {}; only = ''; tabs(); paint(); ['diary', 'plans', 'materials', 'distribution'].forEach(function (k) { fetchData(k, n); }); if (tab === 'setup') fetchData('setup', n); }
  function go(k) { tab = k; only = ''; q = ''; show = 'todo'; tabs(); var key = tabOf(k)[1]; paint(); if (el('coBody')) el('coBody').scrollTop = 0; if (!store[key] && (key === 'setup' || errors[key])) fetchData(key, seq); }

  function paint() {
    var body = el('coBody'); if (!body) return;
    var key = tabOf(tab)[1];
    if (errors[key]) { body.innerHTML = '<div class="co-empty">' + esc(errors[key]) + '<br><br>' + btn('Try again', 'retry', 0) + '</div>'; return; }
    if (!store[key]) { body.innerHTML = '<div class="co-empty">Loading…</div>'; return; }
    if (tab === 'setup') { setupView(body); return; }
    var v = VIEWS[tab], all = rowsOf(tab), classes = [];
    all.forEach(function (r) { if (r.cls && classes.indexOf(r.cls) < 0) classes.push(r.cls); });
    classes.sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
    if (only && classes.indexOf(only) < 0) only = '';
    var bar = '';
    if (v.filter) bar += v.filter.map(function (label, i) { var k = i ? 'all' : 'todo'; return '<button type="button" class="co-b ' + (show === k ? 'on' : '') + '" data-show="' + k + '">' + label + ' (' + (i ? all.length : all.filter(function (r) { return r.todo; }).length) + ')</button>'; }).join('');
    bar += '<input type="search" id="coQ" placeholder="Search subject, teacher, words…" aria-label="Search" value="' + esc(q) + '">';
    if (classes.length > 1) bar += '<div class="co-chips">' + [''].concat(classes).map(function (c) { return '<button type="button" class="co-b ' + (only === c ? 'on' : '') + '" data-only="' + esc(c) + '">' + esc(c || 'All classes') + '</button>'; }).join('') + '</div>';
    var note = tab === 'plans' ? '<p style="font-weight:800;margin:0 0 8px">' + store.plans.waiting + ' waiting of ' + store.plans.total + ' shared lesson plans' + (store.plans.waiting > store.plans.items.length ? ' · showing the newest ' + store.plans.items.length : '') + '</p>' : '';
    if (tab === 'distribution') note = '<p style="font-weight:800;margin:0 0 8px">' + store.distribution.items.filter(function (x) { return !x.planned; }).length + ' of ' + store.distribution.items.length + ' subjects have no lesson plan yet. Syllabuses are approved in Lesson Distribution.</p>';
    body.innerHTML = note + '<div class="co-bar">' + bar + '</div><div id="coList"></div>';
    var box = el('coQ'); box.oninput = function () { q = box.value; list(); };
    list();
  }

  // only the list is redrawn while typing, so the search box keeps the keyboard open
  function list() {
    var box = el('coList'); if (!box) return;
    var v = VIEWS[tab], rows = shown(), bulk = '';
    if (tab === 'plans' && rows.length > 1) bulk = btn('✓ Approve all ' + rows.length + ' shown', 'approveAll', 0, 'go');
    if (tab === 'diary') { var n = rows.filter(function (r) { return r.todo; }).length; if (n > 1) bulk = btn('✓ Mark all ' + Math.min(n, 100) + ' checked', 'checkAll', 0, 'go'); }
    if (!rows.length) { box.innerHTML = '<div class="co-empty">' + (q || only ? 'Nothing matches.' : show === 'todo' && rowsOf(tab).length ? 'All done. Nothing is waiting here.' : 'Nothing here yet.') + '</div>'; return; }
    if (phone()) {
      box.innerHTML = (bulk ? '<div class="co-acts" style="margin:0 0 10px">' + bulk + '</div>' : '') + rows.map(function (r) {
        return '<div class="co-card"><div style="display:flex;gap:6px;justify-content:space-between;margin-bottom:6px"><span><b>' + esc(r.cls) + '</b> ' + r.head + '</span><small style="color:#64748b;white-space:nowrap">' + esc(r.when) + '</small></div>' + r.text
          + '<div style="color:#64748b;margin-top:4px">' + esc(r.who) + '</div>' + (r.state ? '<div style="margin-top:4px">' + r.state + '</div>' : '') + (r.acts ? '<div class="co-acts">' + r.acts + '</div>' : '') + '</div>';
      }).join('');
      return;
    }
    var acting = rows.some(function (r) { return r.acts; });
    box.innerHTML = (bulk ? '<div class="co-acts" style="margin:0 0 10px">' + bulk + '</div>' : '') + '<div style="overflow-x:auto"><table class="co-t"><thead><tr>' + v.cols.concat(acting ? [''] : []).map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr></thead><tbody>'
      + rows.map(function (r) { return '<tr>' + r.cells.concat(acting ? ['<div class="co-acts" style="margin:0">' + r.acts + '</div>'] : []).map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }

  function setupView(body) {
    var d = store.setup;
    var opts = d.staff.map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.name + (s.short ? ' (' + s.short + ')' : '')) + '</option>'; }).join('');
    var form = '<div class="co-card"><b>Give a class to a coordinator</b><div class="co-acts" style="' + (phone() ? 'flex-direction:column' : '') + '"><select id="coWho" style="max-width:100%" aria-label="Teacher"><option value="">Teacher…</option>' + opts + '</select><select id="coCls" aria-label="Class"><option value="">Class…</option>'
      + d.classes.map(function (c) { return '<option>' + c.name + '</option>'; }).join('') + '</select></div><div id="coSecs" class="co-acts"></div><small style="color:#64748b">Tick no section to give the whole class.</small><div class="co-acts">' + btn('Add', 'assign', 0, 'go') + '</div></div>';
    var people = {};
    d.assigned.forEach(function (a) { (people[a.name] = people[a.name] || []).push(a); });
    var given = !d.assigned.length ? '<div class="co-empty">No coordinator yet.</div>' : phone()
      ? Object.keys(people).sort().map(function (name) { return '<div class="co-card"><b>' + esc(name) + '</b>' + people[name].map(function (a) { return '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px"><span>' + esc(a.class) + ' · ' + esc(a.section || 'All sections') + '</span>' + btn('Remove', 'unassign', a.id, 'warn') + '</div>'; }).join('') + '</div>'; }).join('')
      : '<table class="co-t"><thead><tr><th>Coordinator</th><th>Class</th><th>Section</th><th></th></tr></thead><tbody>' + d.assigned.map(function (a) { return '<tr><td><b>' + esc(a.name) + '</b></td><td>' + esc(a.class) + '</td><td>' + esc(a.section || 'All sections') + '</td><td>' + btn('Remove', 'unassign', a.id, 'warn') + '</td></tr>'; }).join('') + '</tbody></table>';
    body.innerHTML = form + given;
    var cls = el('coCls');
    cls.onchange = function () {
      var c = d.classes.filter(function (x) { return x.name === cls.value; })[0];
      el('coSecs').innerHTML = (c ? c.sections : []).map(function (s) { return '<label class="co-b"><input type="checkbox" value="' + esc(s) + '">' + esc(s) + '</label>'; }).join('');
    };
  }

  // a box over the page: centred on a wide screen, a bottom sheet on a phone
  function sheet(html) {
    var o = document.createElement('div'); o.className = 'co-shade';
    o.innerHTML = '<div class="co-card">' + html + '</div>';
    o.addEventListener('click', function (e) { if (e.target === o || e.target.closest('[data-shut]')) o.remove(); });
    el('coPage').appendChild(o);
    return o;
  }
  function ask(title, done) {
    var o = sheet('<b>' + title + '</b><textarea rows="4" maxlength="500" style="width:100%;margin-top:8px" placeholder="Write your note"></textarea><div class="co-acts"><button type="button" class="co-b go">Send</button><button type="button" class="co-b" data-shut="1">Cancel</button></div>');
    var t = o.querySelector('textarea');
    o.querySelector('.go').onclick = function () { if (!t.value.trim()) { toast('Write a note first', 'error'); return; } o.remove(); done(t.value.trim()); };
    t.focus();
  }
  // the list is read again in place: no "Loading" screen, and the page stays where it was
  function again(key) { fetchData(key, seq); }
  function decide(kind, ids, decision, note) {
    call('decide', { kind: kind, ids: ids, decision: decision, note: note }).then(function () { toast('Saved'); again(kind === 'lesson_plan' ? 'plans' : 'diary'); }).catch(function (e) { toast(e.message, 'error'); });
  }
  function material(id, decision) {
    post('/api/study-admin', { action: 'review_material', user_id: uid(), payload: { id: id, decision: decision } })
      .then(function (j) { if (j.result !== 'success') throw new Error(j.message); toast('Saved'); again('materials'); }).catch(function (e) { toast(e.message || 'Could not save', 'error'); });
  }
  var ids = function (rows) { return rows.slice(0, 100).map(function (r) { return r.id; }); };
  var ACT = {
    retry: function () { var key = tabOf(tab)[1]; delete errors[key]; paint(); fetchData(key, seq); },
    checked: function (id) { decide('diary', [id], 'checked'); },
    checkAll: function () { var list = ids(shown().filter(function (r) { return r.todo; })); if (window.confirm('Mark ' + list.length + ' entries as checked?')) decide('diary', list, 'checked'); },
    diaryBack: function (id) { ask('Send back to the teacher', function (n) { decide('diary', [id], 'returned', n); }); },
    remark: function (id) { ask('Remark', function (n) { decide('diary', [id], 'remark', n); }); },
    approve: function (id) { decide('lesson_plan', [id], 'approved'); },
    approveAll: function () { var list = ids(shown()); if (window.confirm('Approve ' + list.length + ' plans shown?')) decide('lesson_plan', list, 'approved'); },
    planBack: function (id) { ask('Send back to the teacher', function (n) { decide('lesson_plan', [id], 'returned', n); }); },
    open: function (id) {
      call('plan_open', { id: id }).then(function (j) {
        var p = j.plan;
        var rows = [['Time', p.time_minutes], ['Teaching aids', p.teaching_aids], ['Method', p.method], ['Learning outcomes', p.learning_outcomes], ['Phases', p.phases], ['Self reflection', p.self_reflection]];
        var text = function (v) { if (Array.isArray(v)) return v.map(text).join('\n'); if (v && typeof v === 'object') return Object.keys(v).map(function (k) { return k + ': ' + text(v[k]); }).join(' · '); return v == null ? '' : String(v); };
        sheet('<b>' + esc(p.class_name + ' · ' + p.subject) + '</b><p>' + esc(p.chapter) + ' — ' + esc(p.topic) + '</p>'
          + rows.map(function (r) { var v = text(r[1]); return v ? '<p><small style="font-weight:900;color:#64748b">' + r[0] + '</small><br><span class="co-msg">' + esc(v) + '</span></p>' : ''; }).join('')
          + '<div class="co-acts"><button type="button" class="co-b" data-shut="1">Close</button><button type="button" class="co-b go" data-shut="1" data-act="approve" data-id="' + p.id + '">✓ Approve</button></div>');
      }).catch(function (e) { toast(e.message, 'error'); });
    },
    matOk: function (id) { material(id, 'approve'); },
    matNo: function (id) { if (window.confirm('Reject this material?')) material(id, 'reject'); },
    assign: function () {
      var secs = [].slice.call(document.querySelectorAll('#coSecs input:checked')).map(function (i) { return i.value; });
      call('assign', { user_id: el('coWho').value, class: el('coCls').value, sections: secs }).then(function (j) { store.setup = j; paint(); toast('Added'); }).catch(function (e) { toast(e.message, 'error'); });
    },
    unassign: function (id) { if (window.confirm('Remove this class from the coordinator?')) call('unassign', { id: id }).then(function (j) { store.setup = j; paint(); }).catch(function (e) { toast(e.message, 'error'); }); }
  };

  // the phone's Back button closes the open box, then the page
  var pushed = false;
  function onBack(e) {
    var p = el('coPage'); if (!p) return;
    e.stopImmediatePropagation();
    var box = p.querySelector('.co-shade');
    if (box) { box.remove(); history.pushState({ coPage: true }, ''); return; }
    pushed = false; drop();
  }
  var wasPhone = false;
  function onSize() { if (phone() !== wasPhone) { wasPhone = phone(); tabs(); paint(); } }
  function drop() { window.removeEventListener('popstate', onBack, true); window.removeEventListener('resize', onSize); var p = el('coPage'); if (p) p.remove(); }
  function close() { if (pushed && history.state && history.state.coPage) { history.back(); return; } pushed = false; drop(); }

  function open() {
    css(); drop(); pushed = false; wasPhone = phone();
    var p = document.createElement('div'); p.id = 'coPage';
    var mineText = me.classes.map(function (c) { return c.class + (c.section ? '-' + c.section : ''); }).join(', ');
    var names = ['Nursery', 'KG', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'BBA', 'Mgt'];
    if (me.all && !me.classes.length && !pick) pick = 'Six';
    if (tab === 'setup' && !me.admin) tab = 'diary';
    p.innerHTML = '<header><div class="co-h"><h2>Class Coordinator</h2>' + (mineText ? '<small>' + esc(mineText) + '</small>' : '') + '</div>'
      + (me.all ? '<select id="coPick" aria-label="Class">' + (me.classes.length ? '<option value="">My classes</option>' : '') + names.map(function (n) { return '<option' + (n === pick ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select>' : '')
      + (me.admin && phone() ? '<button type="button" class="co-b" data-tab="setup" aria-label="Choose coordinators">👥</button>' : '')
      + '<button type="button" class="co-b" id="coClose" aria-label="Close">✕</button></header><nav id="coTabs"></nav><div id="coBody"></div>';
    document.body.appendChild(p);
    el('coClose').onclick = close;
    if (el('coPick')) el('coPick').onchange = function () { pick = this.value; loadAll(); };
    p.addEventListener('click', function (e) {
      var t = e.target.closest('[data-tab]'); if (t) { go(t.getAttribute('data-tab')); return; }
      var s = e.target.closest('[data-show]'); if (s) { show = s.getAttribute('data-show'); paint(); return; }
      var o = e.target.closest('[data-only]'); if (o) { only = o.getAttribute('data-only'); paint(); return; }
      var m = e.target.closest('[data-more]'); if (m) { var full = m.previousElementSibling.classList.toggle('cut'); m.textContent = full ? 'Show all' : 'Show less'; return; }
      var a = e.target.closest('[data-act]'); if (a) ACT[a.getAttribute('data-act')](Number(a.getAttribute('data-id')));
    });
    window.addEventListener('resize', onSize);
    q = ''; show = 'todo';
    loadAll();
    // added a moment later: the phone menu that was just closed takes its own history entry back first
    setTimeout(function () { if (el('coPage') !== p || !phone()) return; history.pushState({ coPage: true }, ''); pushed = true; window.addEventListener('popstate', onBack, true); }, 400);
  }
  window.CCPC_COORD = { open: open };

  // The menu entry appears only for coordinators and for Admin, VP and Cord.
  var asked = '';
  setInterval(function () {
    var app = el('app-screen'), id = uid(), on = !!id && !!app && !app.classList.contains('hidden');
    if (!on) { asked = ''; me = null; pick = ''; drop(); var old = el('nav-my-classes'); if (old) old.remove(); return; }
    if (asked !== String(id)) { asked = String(id); me = null; post('/api/coordinator', { action: 'me' }).then(function (j) { if (j.result === 'success') me = j; }).catch(function () { asked = ''; }); }
    var before = el('nav-marks-entry');
    if (me && (me.all || me.classes.length) && before && !el('nav-my-classes')) {
      var a = document.createElement('a'); a.href = 'javascript:void(0)'; a.className = 'nav-link'; a.id = 'nav-my-classes';
      a.innerHTML = '<span aria-hidden="true" style="display:inline-block;width:20px;text-align:center">👥</span><span class="nav-text">Class Coordinator</span>';
      a.onclick = function () { open(); if (window.closeMobileSidebar) window.closeMobileSidebar(); };
      before.parentNode.insertBefore(a, before);
    }
  }, 1500);
})();
