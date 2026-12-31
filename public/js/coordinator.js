/* My Classes — the class coordinator's page: diary and homework, discipline, lesson plans, study materials
 * and lesson distribution of the classes given to them; Admin also chooses the coordinators here.
 * Desktop shows tables, a phone shows cards. */
(function () {
  'use strict';
  if (window.CCPC_COORD) return;
  var me = null, tab = 'diary', pick = '', pickSec = '', data = null;
  var el = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var phone = function () { return window.innerWidth < 768; };
  var uid = function () { return window.APP_USER && window.APP_USER.user_id; };
  var day = function (v) { var d = new Date(v); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
  function post(url, body) { return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }); }
  function call(action, extra) {
    var b = { action: action, class: pick || undefined, section: pickSec || undefined };
    for (var k in extra || {}) b[k] = extra[k];
    return post('/api/coordinator', b).then(function (j) { if (j.result !== 'success') throw new Error(j.message || 'Something went wrong.'); return j; });
  }
  function toast(t, kind) { if (window.showToast) window.showToast(t, kind); else window.alert(t); }

  function css() {
    if (el('coCss')) return;
    var s = document.createElement('style'); s.id = 'coCss';
    s.textContent = '#coPage{position:fixed;inset:0;z-index:80;background:#f1f5f9;display:flex;flex-direction:column;font-size:13px;color:#0f172a}'
      + '#coPage header{display:flex;gap:8px;align-items:center;padding:10px 14px;background:#0f766e;color:#fff;flex-wrap:wrap}#coPage header h2{font-size:16px;font-weight:900;margin:0 auto 0 0}'
      + '#coPage select,#coPage textarea{border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;background:#fff;color:#0f172a;font:inherit;min-height:44px}'
      + '#coTabs{display:flex;gap:6px;padding:8px 14px;overflow-x:auto;background:#fff;border-bottom:1px solid #e2e8f0;flex:0 0 auto}'
      + '.co-b{border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:10px;padding:8px 14px;font-weight:800;min-height:44px;white-space:nowrap;cursor:pointer}'
      + '.co-b.on,.co-b.go{background:#0f766e;border-color:#0f766e;color:#fff}.co-b.warn{border-color:#b45309;color:#b45309}'
      + '#coBody{flex:1;overflow:auto;padding:14px}.co-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px;margin-bottom:10px}'
      + '.co-t{width:100%;border-collapse:collapse;background:#fff}.co-t th{background:#334155;color:#fff;text-align:left;padding:8px;font-size:11px}.co-t td{border-bottom:1px solid #e2e8f0;padding:8px;vertical-align:top}'
      + '.co-chip{display:inline-block;border-radius:999px;padding:2px 9px;font-size:11px;font-weight:800;background:#e2e8f0;color:#334155}.co-chip.g{background:#dcfce7;color:#166534}.co-chip.a{background:#fef3c7;color:#92400e}.co-chip.r{background:#fee2e2;color:#991b1b}'
      + '.co-acts{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.co-empty{text-align:center;color:#64748b;padding:40px 10px;font-weight:700}';
    document.head.appendChild(s);
  }

  // one list, two looks: cards on a phone, a table on a wider screen
  function grid(cols, rows) {
    if (!rows.length) return '<div class="co-empty">Nothing here yet.</div>';
    if (phone()) return rows.map(function (r) { return '<div class="co-card">' + cols.map(function (c, i) { return r[i] ? '<div style="margin-bottom:4px">' + (c ? '<small style="color:#64748b;font-weight:800">' + c + ' </small>' : '') + r[i] + '</div>' : ''; }).join('') + '</div>'; }).join('');
    return '<div style="overflow-x:auto"><table class="co-t"><thead><tr>' + cols.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(function (r) { return '<tr>' + r.map(function (x) { return '<td>' + x + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  var chip = function (t, k) { return '<span class="co-chip ' + (k || '') + '">' + esc(t) + '</span>'; };
  var btn = function (label, act, id, cls) { return '<button type="button" class="co-b ' + (cls || '') + '" data-act="' + act + '" data-id="' + id + '">' + label + '</button>'; };
  var acts = function (h) { return '<div class="co-acts">' + h + '</div>'; };

  var VIEWS = {
    diary: function () { return diaryView(false); },
    discipline: function () { return diaryView(true); },
    plans: function () {
      var head = '<p style="font-weight:800;margin:0 0 8px">' + data.waiting + ' waiting of ' + data.total + ' shared lesson plans' + (data.waiting > data.items.length ? ' · showing the newest ' + data.items.length : '') + '</p>'
        + (data.items.length ? acts(btn('Approve all shown', 'approveAll', 0, 'go')) + '<div style="height:8px"></div>' : '');
      return head + grid(['Class', 'Subject', 'Lesson', 'Teacher', ''], data.items.map(function (p) {
        return [esc(p.class_name) + ' <small>' + esc(p.version || '') + '</small>', '<b>' + esc(p.subject) + '</b>', esc(p.chapter) + '<br>' + esc(p.lesson_number) + '. ' + esc(p.topic), esc(p.teacher) + ' · ' + day(p.updated_at),
          acts(btn('Open', 'open', p.id) + btn('Approve', 'approve', p.id, 'go') + btn('Send back', 'planBack', p.id, 'warn'))];
      }));
    },
    materials: function () {
      return grid(['Class', 'Material', 'From', 'Status', ''], data.items.map(function (m) {
        var safe = /^https?:\/\//i.test(m.url || '');
        return [esc(m.class_name), '<b>' + esc(m.title) + '</b><br><small>' + esc([m.subject, m.chapter].filter(Boolean).join(' · ')) + '</small>', esc(m.owner_name) + ' · ' + day(m.created_at), chip(m.status, m.status === 'approved' ? 'g' : 'a'),
          acts((safe ? '<a class="co-b" style="display:inline-flex;align-items:center" href="' + esc(m.url) + '" target="_blank" rel="noopener">View</a>' : '') + (m.status === 'pending' ? btn('Approve', 'matOk', m.id, 'go') + btn('Reject', 'matNo', m.id, 'warn') : ''))];
      }));
    },
    distribution: function () {
      var no = data.items.filter(function (x) { return !x.planned; }).length;
      var S = { approved: ['Approved', 'g'], submitted: ['Waiting for approval', 'a'], returned: ['Sent back', 'r'], draft: ['Draft', ''], none: ['Not made', 'r'] };
      return '<p style="font-weight:800;margin:0 0 8px">' + no + ' of ' + data.items.length + ' subjects have no lesson plan yet. Syllabuses are approved in Lesson Distribution.</p>'
        + grid(['Class', 'Subject', 'Teacher', 'A week', 'Syllabus', 'Plan'], data.items.map(function (x) {
          var s = S[x.syllabus] || S.none;
          return [esc(x.class_name), '<b>' + esc(x.subject) + '</b>', esc(x.teachers), x.periods, chip(s[0], s[1]), x.planned ? chip('Made', 'g') : chip('No plan', 'r')];
        }));
    },
    setup: function () {
      var opts = data.staff.map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.name + (s.short ? ' (' + s.short + ')' : '')) + '</option>'; }).join('');
      return '<div class="co-card"><b>Give a class to a coordinator</b><div class="co-acts"><select id="coWho" style="max-width:100%"><option value="">Teacher…</option>' + opts + '</select><select id="coCls"><option value="">Class…</option>'
        + data.classes.map(function (c) { return '<option>' + c.name + '</option>'; }).join('') + '</select></div><div id="coSecs" class="co-acts"></div><small style="color:#64748b">Tick no section to give the whole class.</small>'
        + acts(btn('Add', 'assign', 0, 'go')) + '</div>'
        + grid(['Coordinator', 'Class', 'Section', ''], data.assigned.map(function (a) { return ['<b>' + esc(a.name) + '</b>', esc(a.class), esc(a.section || 'All sections'), btn('Remove', 'unassign', a.id, 'warn')]; }));
    }
  };
  function diaryView(discipline) {
    var T = { homework: 'Homework', compliment: 'Compliment', wish: 'Wish', discipline: 'Discipline' };
    var items = data.items.filter(function (e) { return e.discipline === discipline; });
    return grid(['Class', 'Entry', 'Teacher', 'Checked', ''], items.map(function (e) {
      var v = e.review;
      return [esc(e.class + (e.section ? '-' + e.section : '')) + (e.students ? '<br><small>' + e.students + ' student(s)</small>' : ''),
        chip(T[e.type] || e.type, discipline ? 'r' : '') + (e.case_status ? ' ' + chip(e.case_status, 'a') : '') + '<br><b>' + esc(e.subject || '') + '</b><div style="white-space:pre-wrap">' + esc(e.message) + '</div>' + (e.due ? '<small>Due ' + day(e.due) + '</small>' : ''),
        esc(e.teacher) + ' · ' + day(e.at),
        v ? chip({ checked: 'Checked', returned: 'Sent back', remark: 'Remarked' }[v.decision] || v.decision, v.decision === 'checked' ? 'g' : 'a') + ' <small>' + esc(v.by) + (v.note ? ': ' + esc(v.note) : '') + '</small>' : chip('Not yet', ''),
        acts(discipline ? btn('Add remark', 'remark', e.id, 'go') : btn('Checked', 'checked', e.id, 'go') + btn('Send back', 'diaryBack', e.id, 'warn'))];
    }));
  }

  function tabs() {
    var t = [['diary', 'Diary & homework'], ['discipline', 'Discipline'], ['plans', 'Lesson plans'], ['materials', 'Materials'], ['distribution', 'Distribution']];
    if (me.admin) t.push(['setup', 'Coordinators']);
    el('coTabs').innerHTML = t.map(function (x) { return '<button type="button" class="co-b ' + (tab === x[0] ? 'on' : '') + '" data-tab="' + x[0] + '">' + x[1] + '</button>'; }).join('');
  }
  var seq = 0;
  function load() {
    var n = ++seq, body = el('coBody'); if (!body) return;
    tabs(); body.innerHTML = '<div class="co-empty">Loading…</div>';
    call(tab === 'discipline' ? 'diary' : tab).then(function (j) { if (n !== seq) return; data = j; paint(); })
      .catch(function (e) { if (n === seq) body.innerHTML = '<div class="co-empty">' + esc(e.message) + '</div>'; });
  }
  function paint() {
    var body = el('coBody'); if (!body || !data) return;
    body.innerHTML = VIEWS[tab]();
    var cls = el('coCls');
    if (cls) cls.onchange = function () {
      var c = data.classes.filter(function (x) { return x.name === cls.value; })[0];
      el('coSecs').innerHTML = (c ? c.sections : []).map(function (s) { return '<label class="co-b" style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" value="' + esc(s) + '">' + esc(s) + '</label>'; }).join('');
    };
  }

  function ask(title, done) {
    var o = document.createElement('div');
    o.style.cssText = 'position:fixed;inset:0;z-index:90;background:rgba(15,23,42,.5);display:flex;align-items:center;justify-content:center;padding:14px';
    o.innerHTML = '<div class="co-card" style="width:100%;max-width:420px;margin:0"><b>' + title + '</b><textarea rows="4" maxlength="500" style="width:100%;margin-top:8px" placeholder="Write your note"></textarea>' + acts('<button type="button" class="co-b go">Send</button><button type="button" class="co-b">Cancel</button>') + '</div>';
    el('coPage').appendChild(o);
    var b = o.querySelectorAll('button'), t = o.querySelector('textarea');
    b[1].onclick = function () { o.remove(); };
    b[0].onclick = function () { if (!t.value.trim()) { toast('Write a note first', 'error'); return; } o.remove(); done(t.value.trim()); };
    t.focus();
  }
  function decide(kind, ids, decision, note) {
    call('decide', { kind: kind, ids: ids, decision: decision, note: note }).then(function () { toast('Saved'); load(); }).catch(function (e) { toast(e.message, 'error'); });
  }
  function material(id, decision) {
    post('/api/study-admin', { action: 'review_material', user_id: uid(), payload: { id: id, decision: decision } })
      .then(function (j) { if (j.result !== 'success') throw new Error(j.message); toast('Saved'); load(); }).catch(function (e) { toast(e.message || 'Could not save', 'error'); });
  }
  var ACT = {
    checked: function (id) { decide('diary', [id], 'checked'); },
    diaryBack: function (id) { ask('Send back to the teacher', function (n) { decide('diary', [id], 'returned', n); }); },
    remark: function (id) { ask('Remark', function (n) { decide('diary', [id], 'remark', n); }); },
    approve: function (id) { decide('lesson_plan', [id], 'approved'); },
    approveAll: function () { if (window.confirm('Approve all ' + data.items.length + ' plans shown?')) decide('lesson_plan', data.items.map(function (p) { return p.id; }), 'approved'); },
    planBack: function (id) { ask('Send back to the teacher', function (n) { decide('lesson_plan', [id], 'returned', n); }); },
    open: function (id) {
      call('plan_open', { id: id }).then(function (j) {
        var p = j.plan, o = document.createElement('div');
        o.style.cssText = 'position:fixed;inset:0;z-index:90;background:rgba(15,23,42,.5);overflow:auto;padding:14px';
        var rows = [['Time', p.time_minutes], ['Teaching aids', p.teaching_aids], ['Method', p.method], ['Learning outcomes', p.learning_outcomes], ['Phases', p.phases], ['Self reflection', p.self_reflection]];
        var text = function (v) { if (Array.isArray(v)) return v.map(text).join('\n'); if (v && typeof v === 'object') return Object.keys(v).map(function (k) { return k + ': ' + text(v[k]); }).join(' · '); return v == null ? '' : String(v); };
        o.innerHTML = '<div class="co-card" style="max-width:640px;margin:0 auto"><b>' + esc(p.class_name + ' · ' + p.subject) + '</b><p>' + esc(p.chapter) + ' — ' + esc(p.topic) + '</p>'
          + rows.map(function (r) { var v = text(r[1]); return v ? '<p><small style="font-weight:900;color:#64748b">' + r[0] + '</small><br><span style="white-space:pre-wrap">' + esc(v) + '</span></p>' : ''; }).join('')
          + acts('<button type="button" class="co-b">Close</button>') + '</div>';
        o.querySelector('button').onclick = function () { o.remove(); };
        el('coPage').appendChild(o);
      }).catch(function (e) { toast(e.message, 'error'); });
    },
    matOk: function (id) { material(id, 'approve'); },
    matNo: function (id) { if (window.confirm('Reject this material?')) material(id, 'reject'); },
    assign: function () {
      var secs = [].slice.call(document.querySelectorAll('#coSecs input:checked')).map(function (i) { return i.value; });
      call('assign', { user_id: el('coWho').value, class: el('coCls').value, sections: secs }).then(function (j) { data = j; paint(); toast('Added'); }).catch(function (e) { toast(e.message, 'error'); });
    },
    unassign: function (id) { if (window.confirm('Remove this class from the coordinator?')) call('unassign', { id: id }).then(function (j) { data = j; paint(); }).catch(function (e) { toast(e.message, 'error'); }); }
  };

  function open() {
    css(); close();
    var p = document.createElement('div'); p.id = 'coPage';
    var mineText = me.classes.map(function (c) { return c.class + (c.section ? '-' + c.section : ''); }).join(', ');
    var names = ['Nursery', 'KG', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'BBA', 'Mgt'];
    if (me.all && !me.classes.length && !pick) pick = 'Six';
    p.innerHTML = '<header><h2>My Classes' + (mineText ? ' · ' + esc(mineText) : '') + '</h2>'
      + (me.all ? '<select id="coPick" aria-label="Class">' + (me.classes.length ? '<option value="">My classes</option>' : '') + names.map(function (n) { return '<option' + (n === pick ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select>' : '')
      + '<button type="button" class="co-b" id="coClose">Close</button></header><nav id="coTabs"></nav><div id="coBody"></div>';
    document.body.appendChild(p);
    el('coClose').onclick = close;
    if (el('coPick')) el('coPick').onchange = function () { pick = this.value; load(); };
    p.addEventListener('click', function (e) {
      var t = e.target.closest('[data-tab]'); if (t) { tab = t.getAttribute('data-tab'); load(); return; }
      var a = e.target.closest('[data-act]'); if (a) ACT[a.getAttribute('data-act')](Number(a.getAttribute('data-id')));
    });
    load();
  }
  function close() { var p = el('coPage'); if (p) p.remove(); }
  window.CCPC_COORD = { open: open };

  // The menu entry appears only for coordinators and for Admin, VP and Cord.
  var asked = '';
  setInterval(function () {
    var app = el('app-screen'), id = uid(), on = !!id && !!app && !app.classList.contains('hidden');
    if (!on) { asked = ''; me = null; close(); var old = el('nav-my-classes'); if (old) old.remove(); return; }
    if (asked !== String(id)) { asked = String(id); me = null; post('/api/coordinator', { action: 'me' }).then(function (j) { if (j.result === 'success') me = j; }).catch(function () { asked = ''; }); }
    var before = el('nav-marks-entry');
    if (me && (me.all || me.classes.length) && before && !el('nav-my-classes')) {
      var a = document.createElement('a'); a.href = 'javascript:void(0)'; a.className = 'nav-link'; a.id = 'nav-my-classes';
      a.innerHTML = '<span aria-hidden="true" style="display:inline-block;width:20px;text-align:center">👥</span><span class="nav-text">My Classes</span>';
      a.onclick = function () { open(); if (window.closeMobileSidebar) window.closeMobileSidebar(); };
      before.parentNode.insertBefore(a, before);
    }
  }, 1500);
})();
