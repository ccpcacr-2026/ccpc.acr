/* Events & House Points — a committee's competitions, their events and participants, and the house totals.
 * Desktop shows tables, a phone shows cards. */
(function () {
  'use strict';
  if (window.CCPC_EVENTS) return;
  var me = null, tab = 'list', comps = [], comp = null, opts = null, boardData = null, year = new Date().getFullYear();
  var openEv = {}, filt = {}, pick = {}, form = {};
  var el = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var phone = function () { return window.innerWidth < 768; };
  var uid = function () { return window.APP_USER && window.APP_USER.user_id; };
  var day = function (v) { var d = new Date(v); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  var PLACE = ['', '1st', '2nd', '3rd'];
  function api(action, extra) {
    var b = { action: action };
    for (var k in extra || {}) b[k] = extra[k];
    return fetch('/api/house-events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j.result !== 'success') throw new Error(j.message || j.error || 'Something went wrong.'); return j; });
  }
  function toast(t, kind) { if (window.showToast) window.showToast(t, kind); else window.alert(t); }
  var fail = function (e) { toast(e.message, 'error'); };

  function css() {
    if (el('evCss')) return;
    var s = document.createElement('style'); s.id = 'evCss';
    s.textContent = '#evPage{position:fixed;inset:0;z-index:80;background:#f1f5f9;display:flex;flex-direction:column;font-size:13px;color:#0f172a}'
      + '#evPage header{display:flex;gap:8px;align-items:center;padding:10px 14px;background:#4338ca;color:#fff;flex-wrap:wrap}#evPage header h2{font-size:16px;font-weight:900;margin:0 auto 0 0}'
      + '#evPage select,#evPage input,#evPage textarea{border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;background:#fff;color:#0f172a;font:inherit;min-height:44px;max-width:100%}#evPage input[type=checkbox]{min-height:0;width:20px;height:20px}'
      + '.ev-b{border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:10px;padding:8px 14px;font-weight:800;min-height:44px;white-space:nowrap;cursor:pointer}'
      + '.ev-b.on,.ev-b.go{background:#4338ca;border-color:#4338ca;color:#fff}.ev-b.warn{border-color:#b91c1c;color:#b91c1c}'
      + '#evPage header .ev-b.on{background:#fde047;border-color:#fde047;color:#1e1b4b}'
      + '.ev-b.p1.on{background:#ca8a04;border-color:#ca8a04}.ev-b.p2.on{background:#64748b;border-color:#64748b}.ev-b.p3.on{background:#9a3412;border-color:#9a3412}'
      + '#evBody{flex:1;overflow:auto;padding:14px}.ev-wrap{max-width:1100px;margin:0 auto}.ev-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px;margin-bottom:10px}'
      + '.ev-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.ev-muted{color:#64748b;font-weight:700}.ev-empty{text-align:center;color:#64748b;padding:40px 10px;font-weight:700}'
      + '.ev-t{width:100%;border-collapse:collapse;background:#fff}.ev-t th{background:#334155;color:#fff;text-align:left;padding:8px;font-size:11px}.ev-t td{border-bottom:1px solid #e2e8f0;padding:6px 8px;vertical-align:middle}'
      + '.ev-chip{display:inline-block;border-radius:999px;padding:2px 9px;font-size:11px;font-weight:800;background:#e2e8f0;color:#334155}.ev-chip.g{background:#dcfce7;color:#166534}.ev-chip.a{background:#fef3c7;color:#92400e}.ev-chip.r{background:#fee2e2;color:#991b1b}'
      + '.ev-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}.ev-pts{font-size:30px;font-weight:900;line-height:1.1}'
      + 'details.ev-card>summary{cursor:pointer;min-height:44px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;list-style:none}'
      + '.ev-over{position:fixed;inset:0;z-index:90;background:rgba(15,23,42,.55);overflow:auto;padding:14px;display:flex;align-items:flex-start;justify-content:center}.ev-over>.ev-card{width:100%;max-width:560px}'
      + '.ev-f{display:block;margin-top:8px;font-weight:800;color:#475569}.ev-f>*{display:block;width:100%;margin-top:4px}';
    document.head.appendChild(s);
  }
  var chip = function (t, k) { return '<span class="ev-chip ' + (k || '') + '">' + esc(t) + '</span>'; };
  var btn = function (label, act, id, cls, extra) { return '<button type="button" class="ev-b ' + (cls || '') + '" data-act="' + act + '" data-id="' + (id == null ? '' : id) + '" ' + (extra || '') + '>' + label + '</button>'; };
  var option = function (v, label, sel) { return '<option value="' + esc(v) + '"' + (String(v) === String(sel == null ? '' : sel) ? ' selected' : '') + '>' + esc(label) + '</option>'; };

  function houses(rows) {
    if (!rows.length) return '<div class="ev-empty">No points yet.</div>';
    return '<div class="ev-grid">' + rows.map(function (h, i) {
      return '<div class="ev-card" style="margin:0"><div class="ev-muted">' + (i + 1) + '. ' + esc(h.house) + '</div><div class="ev-pts">' + h.points + '</div><div class="ev-row">' + chip('1st × ' + h.first, 'a') + chip('2nd × ' + h.second) + chip('3rd × ' + h.third, 'r') + '</div></div>';
    }).join('') + '</div>';
  }

  // ── the three screens ──
  function listView() {
    var head = me.can_add ? '<div class="ev-row" style="margin-bottom:10px">' + btn('+ New event / competition', 'newComp', '', 'go') + '</div>' : '';
    if (!comps.length) return head + '<div class="ev-empty">No competition yet.</div>';
    return head + '<div class="ev-grid">' + comps.map(function (c) {
      return '<div class="ev-card" style="margin:0;text-align:left;cursor:pointer" role="button" tabindex="0" data-act="openComp" data-id="' + c.id + '"><div style="font-weight:900;font-size:15px">' + esc(c.name) + '</div>'
        + '<div class="ev-muted">' + esc(c.committee) + '</div>' + (c.head ? '<div>' + esc(c.head_title) + ': <b>' + esc(c.head) + '</b></div>' : '')
        + '<div class="ev-row" style="margin-top:8px">' + chip(day(c.held_on)) + chip(c.events + ' event(s)') + chip(c.participants + ' participant(s)') + (c.winners ? chip(c.winners + ' winner(s)', 'g') : '') + (c.status === 'closed' ? chip('Closed', 'r') : '') + '</div>'
        + (c.manage ? '<div class="ev-row" style="margin-top:8px">' + (c.status !== 'closed' ? btn('Edit', 'editFromList', c.id) : '') + btn('Duplicate', 'copyComp', c.id) + btn('Delete', 'delComp', c.id, 'warn') + '</div>' : '') + '</div>';
    }).join('') + '</div>';
  }
  function boardView() {
    var b = boardData, y = new Date().getFullYear(), years = [y + 1, y, y - 1, y - 2];
    return '<div class="ev-row" style="margin-bottom:10px"><label class="ev-muted">Year <select id="evYear">' + years.map(function (n) { return option(n, n, year); }).join('') + '</select></label>' + (b.noHouse ? chip(b.noHouse + ' entry(ies) of students with no house are not counted', 'a') : '') + '</div>'
      + houses(b.houses)
      + b.competitions.map(function (c) { return '<div class="ev-card" style="margin-top:10px"><b>' + esc(c.name) + '</b><div class="ev-row" style="margin-top:6px">' + c.houses.map(function (h) { return chip(h.house + ': ' + h.points, 'g'); }).join('') + '</div></div>'; }).join('');
  }
  function compView() {
    var c = comp, can = c.edit && c.status !== 'closed';
    var head = '<div class="ev-card"><div class="ev-row">' + btn('← Back', 'back', '') + '<div style="margin-right:auto"><div style="font-weight:900;font-size:16px">' + esc(c.name) + '</div><div class="ev-muted">' + esc(c.committee) + ' · ' + day(c.held_on) + '</div>'
      + (c.head ? '<div>' + esc(c.head_title) + ': <b>' + esc(c.head) + '</b></div>' : '') + '</div>' + (c.status === 'closed' ? chip('Results closed', 'r') : '')
      + (c.manage ? (c.status !== 'closed' ? btn('Edit', 'editComp', c.id) + btn('Close results', 'closeComp', c.id) : btn('Reopen', 'reopenComp', c.id)) + btn('Duplicate', 'copyComp', c.id) + btn('Delete', 'delComp', c.id, 'warn') : '') + '</div>'
      + (c.description ? '<p style="white-space:pre-wrap;margin:8px 0 0">' + esc(c.description) + '</p>' : '')
      + '<div class="ev-muted" style="margin-top:8px">Points: 1st ' + c.points_first + ', 2nd ' + c.points_second + ', 3rd ' + c.points_third + (Number(c.points_participation) ? ', taking part ' + c.points_participation : '') + '</div></div>';
    if (c.grant) head += helpersCard(c);
    else if (!c.edit && !me.view_only) head += '<div class="ev-muted" style="margin-bottom:10px">You can look. To enter anything, ask this committee for permission.</div>';
    if (c.board.houses.length) head += houses(c.board.houses) + '<div style="height:10px"></div>';
    if (c.board.noHouse) head += '<div style="margin-bottom:10px">' + chip(c.board.noHouse + ' winner(s) or participant(s) have no house, so no house gets those points', 'a') + '</div>';
    if (can) head += '<div class="ev-row" style="margin-bottom:10px">' + btn('+ Add event', 'newEvent', '', 'go') + '</div>';
    if (!c.events.length) return head + '<div class="ev-empty">No event yet.</div>';
    return head + c.events.map(function (e) { return eventView(e, can); }).join('');
  }
  // The committee lets other staff enter events, participants and places here.
  function helpersCard(c) {
    return '<div class="ev-card"><b>Who can enter</b><div class="ev-muted">The committee can already. Add anyone else who should help.</div><div class="ev-row" style="margin-top:6px">'
      + c.helpers.map(function (h) { return '<span class="ev-chip g">' + esc(h.name) + ' <button type="button" data-act="unhelp" data-id="' + esc(h.id) + '" aria-label="Take back permission from ' + esc(h.name) + '" style="border:0;background:none;cursor:pointer;min-width:28px;min-height:28px;font-weight:900">✕</button></span>'; }).join('')
      + '</div><div class="ev-row" style="margin-top:6px"><input id="evHelp" list="evHelpList" placeholder="Type a name" style="flex:1;min-width:180px">' + btn('Give permission', 'help', c.id, 'go') + '</div>'
      + '<datalist id="evHelpList">' + opts.staff.map(function (s) { return '<option value="' + esc(s.name + ' (' + s.id + ')') + '">' + esc(s.designation) + '</option>'; }).join('') + '</datalist></div>';
  }
  function shown(e) {
    var f = filt[e.id] || 'all';
    return e.participants.filter(function (p) { return f === 'all' || (f === 'winners' ? p.position : p.status === f); });
  }
  function eventView(e, can) {
    var P = e.participants, n = function (s) { return P.filter(function (p) { return p.status === s; }).length; };
    var wins = P.filter(function (p) { return p.position; }).sort(function (a, b) { return a.position - b.position; });
    var out = '<details class="ev-card" data-ev="' + e.id + '"' + (openEv[e.id] ? ' open' : '') + '><summary><b style="font-size:14px">' + esc(e.name) + '</b>' + (e.category ? chip(e.category) : '') + '<span class="ev-muted">' + P.length + ' participant(s)</span>'
      + wins.map(function (p) { return chip(PLACE[p.position] + ' ' + p.student_name, 'g'); }).join('') + '</summary>';
    if (can) out += addPanel(e) + '<div class="ev-row" style="margin:8px 0">' + btn('Edit event', 'editEvent', e.id) + btn('Copy event', 'copyEvent', e.id) + (comp.manage ? btn('Delete event', 'delEvent', e.id, 'warn') : '') + '</div>';
    out += '<div class="ev-row" style="margin:8px 0">' + [['all', 'All ' + P.length], ['selected', 'Selected ' + n('selected')], ['reserve', 'Reserve ' + n('reserve')], ['winners', 'Winners ' + wins.length]]
      .map(function (x) { return btn(x[1], 'filter', e.id, (filt[e.id] || 'all') === x[0] ? 'on' : '', 'data-v="' + x[0] + '"'); }).join('') + '</div>';
    var rows = shown(e), sel = pick[e.id] || {};
    if (!rows.length) return out + '<div class="ev-empty">Nobody here yet.</div></details>';
    if (can) {
      var chosen = P.filter(function (p) { return sel[p.id]; }).length;
      out += '<div class="ev-row" style="margin-bottom:8px">' + btn('Tick all shown', 'tickAll', e.id) + (chosen ? '<b>' + chosen + ' ticked:</b>' + btn('Select', 'bulk', e.id, 'go', 'data-v="selected"') + btn('Reserve', 'bulk', e.id, '', 'data-v="reserve"') + btn('Back to list', 'bulk', e.id, '', 'data-v="listed"') + btn('Remove', 'bulk', e.id, 'warn', 'data-v="remove"') : '') + '</div>';
    }
    var box = function (p) { return can ? '<input type="checkbox" aria-label="Tick ' + esc(p.student_name) + '" data-tick="' + p.id + '" data-ev2="' + e.id + '"' + (sel[p.id] ? ' checked' : '') + '>' : ''; };
    var where = function (p) { return esc(p.class + (p.section ? ' ' + p.section : '') + ' · Roll ' + p.roll + (p.group_name ? ' · ' + p.group_name : '')); };
    var house = function (p) { return p.house ? esc(p.house) : chip('No house', 'a'); };
    var status = function (p) { return can ? '<select aria-label="Status" data-status="' + p.id + '">' + [['listed', 'Listed'], ['selected', 'Selected'], ['reserve', 'Reserve']].map(function (s) { return option(s[0], s[1], p.status); }).join('') + '</select>' : chip(p.status === 'selected' ? 'Selected' : p.status === 'reserve' ? 'Reserve' : 'Listed', p.status === 'selected' ? 'g' : p.status === 'reserve' ? 'a' : ''); };
    var places = function (p) { return can ? [1, 2, 3].map(function (i) { return btn(PLACE[i], 'place', p.id, 'p' + i + (p.position === i ? ' on' : ''), 'data-v="' + (p.position === i ? 0 : i) + '" aria-pressed="' + (p.position === i) + '"'); }).join(' ') : (p.position ? chip(PLACE[p.position], 'g') : ''); };
    var remove = function (p) { return can ? btn('✕', 'remove', p.id, 'warn', 'aria-label="Remove ' + esc(p.student_name) + '"') : ''; };
    if (phone()) out += rows.map(function (p) {
      return '<div class="ev-card"><div class="ev-row">' + box(p) + '<div style="margin-right:auto"><b>' + esc(p.student_name) + '</b><div class="ev-muted">' + where(p) + '</div><div>' + house(p) + ' <small class="ev-muted">' + esc(p.student_id) + '</small></div></div>' + remove(p) + '</div><div class="ev-row" style="margin-top:8px">' + status(p) + places(p) + '</div></div>';
    }).join('');
    else out += '<div style="overflow-x:auto"><table class="ev-t"><thead><tr>' + (can ? '<th></th>' : '') + '<th>Student</th><th>Class</th><th>House</th><th>Status</th><th>Place</th>' + (can ? '<th></th>' : '') + '</tr></thead><tbody>'
      + rows.map(function (p) { return '<tr>' + (can ? '<td>' + box(p) + '</td>' : '') + '<td><b>' + esc(p.student_name) + '</b><br><small class="ev-muted">' + esc(p.student_id) + '</small></td><td>' + where(p) + '</td><td>' + house(p) + '</td><td>' + status(p) + '</td><td style="white-space:nowrap">' + places(p) + '</td>' + (can ? '<td>' + remove(p) + '</td>' : '') + '</tr>'; }).join('') + '</tbody></table></div>';
    return out + '</details>';
  }
  function addPanel(e) {
    var f = form[e.id] || (form[e.id] = {}), cls = opts.classes.filter(function (c) { return c.name === f.cls; })[0];
    return '<div style="border-top:1px solid #e2e8f0;padding-top:10px;margin-top:8px"><div class="ev-row">' + btn('📷 Scan ID cards', 'scan', e.id, 'go')
      + '<input data-code="' + e.id + '" placeholder="Or scan / type student ID, then Enter" style="flex:1;min-width:200px"></div>'
      + '<div class="ev-row" style="margin-top:8px"><select data-f="cls" data-ev2="' + e.id + '" aria-label="Class">' + option('', 'Class…', f.cls) + opts.classes.map(function (c) { return option(c.name, c.name, f.cls); }).join('') + '</select>'
      + '<select data-f="sec" data-ev2="' + e.id + '" aria-label="Section">' + option('', 'Any section', f.sec) + (cls ? cls.sections : []).map(function (s) { return option(s, s, f.sec); }).join('') + '</select>'
      + (cls && cls.groups.length ? '<select data-f="grp" data-ev2="' + e.id + '" aria-label="Group">' + option('', 'Any group', f.grp) + cls.groups.map(function (s) { return option(s, s, f.grp); }).join('') + '</select>' : '')
      + '<input data-f="rolls" data-ev2="' + e.id + '" value="' + esc(f.rolls || '') + '" inputmode="numeric" placeholder="Roll(s): 3, 7, 12" style="width:170px">' + btn('Add', 'addRoll', e.id) + '</div></div>';
  }

  // ── loading and painting ──
  function paint() {
    var body = el('evBody'); if (!body) return;
    var top = body.scrollTop;
    [].forEach.call(el('evPage').querySelectorAll('header [data-tab]'), function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === tab); });
    body.innerHTML = '<div class="ev-wrap">' + (tab === 'board' ? (boardData ? boardView() : '') : comp ? compView() : listView()) + '</div>';
    body.scrollTop = top;
  }
  var seq = 0;
  function load(keep) {
    var n = ++seq, body = el('evBody'); if (!body) return Promise.resolve();
    if (!keep) { body.innerHTML = '<div class="ev-empty">Loading…</div>'; body.scrollTop = 0; }
    var job = tab === 'board' ? api('board', { year: year }).then(function (j) { boardData = j.board; })
      : comp ? Promise.all([api('detail', { id: comp.id }), opts ? null : api('options')]).then(function (r) { comp = r[0].competition; if (r[1]) opts = r[1]; })
      : api('home').then(function (j) { comps = j.competitions; });
    return job.then(function () { if (n === seq) paint(); }).catch(function (e) { if (n === seq && el('evBody')) el('evBody').innerHTML = '<div class="ev-empty">' + esc(e.message) + '</div>'; });
  }
  var refresh = function () { return load(true); };

  // ── dialogs ──
  function over(html) {
    var o = document.createElement('div'); o.className = 'ev-over';
    o.innerHTML = '<div class="ev-card">' + html + '</div>';
    el('evPage').appendChild(o);
    o.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) o.remove(); });
    return o;
  }
  var saveRow = '<div class="ev-row" style="margin-top:12px"><button type="button" class="ev-b go" data-save>Save</button><button type="button" class="ev-b" data-close>Cancel</button></div>';
  var field = function (label, control) { return '<label class="ev-f">' + label + control + '</label>'; };
  function compForm(c) {
    api('options').then(function (j) {
      opts = j; c = c || { points_first: 3, points_second: 2, points_third: 1, points_participation: 0, head_title: j.titles[0], held_on: new Date().toISOString().slice(0, 10) };
      var mine = j.committees;
      if (c.id && !mine.some(function (g) { return g.id === Number(c.committee_id); })) mine = mine.concat({ id: Number(c.committee_id), name: c.committee });
      var who = function (id) { var s = j.staff.filter(function (x) { return x.id === String(id); })[0]; return s ? s.name + ' (' + s.id + ')' : ''; };
      var points = function (id, label, v) { return '<label class="ev-f" style="width:100px">' + label + '<input type="number" min="0" max="100" step="0.5" id="' + id + '" value="' + v + '"></label>'; };
      var o = over('<b>' + (c.id ? 'Edit event / competition' : 'New event / competition') + '</b>'
        + field('Committee / sub-committee', '<select id="evC">' + mine.map(function (g) { return option(g.id, g.name, c.committee_id); }).join('') + '</select>')
        + field('Competition name', '<input id="evN" maxlength="150" value="' + esc(c.name || '') + '">')
        + field('Head’s title', '<select id="evT">' + j.titles.map(function (t) { return option(t, t, c.head_title); }).join('') + '</select>')
        + field('Head', '<input id="evH" list="evStaff" placeholder="Type a name" value="' + esc(who(c.head_user_id)) + '">')
        + '<datalist id="evStaff">' + j.staff.map(function (s) { return '<option value="' + esc(s.name + ' (' + s.id + ')') + '">'; }).join('') + '</datalist>'
        + field('Date', '<input type="date" id="evD" value="' + esc(c.held_on) + '">')
        + field('Details (optional)', '<textarea id="evX" rows="3" maxlength="1000">' + esc(c.description || '') + '</textarea>')
        + '<div class="ev-row">' + points('evP1', '1st', c.points_first) + points('evP2', '2nd', c.points_second) + points('evP3', '3rd', c.points_third) + points('evP0', 'Taking part', c.points_participation) + '</div>' + saveRow);
      var g = o.querySelector('#evC'), head = o.querySelector('#evH');
      // a new competition starts with that committee's chairman as head
      var suggest = function () { var m = mine.filter(function (x) { return String(x.id) === g.value; })[0]; head.value = m ? who(m.chairman) : ''; };
      if (!c.id) { g.onchange = suggest; suggest(); }
      o.querySelector('[data-save]').onclick = function () {
        var v = function (id) { return o.querySelector('#' + id).value.trim(); };
        var m = /\(([^()]*)\)\s*$/.exec(v('evH'));
        if (v('evH') && !m) { toast('Pick the head from the list', 'error'); return; }
        api('competition_save', { id: c.id, committee_id: v('evC'), name: v('evN'), head_title: v('evT'), head_user_id: m ? m[1] : '', held_on: v('evD'), description: v('evX'), points_first: v('evP1'), points_second: v('evP2'), points_third: v('evP3'), points_participation: v('evP0') })
          .then(function (r) { o.remove(); toast('Saved'); comp = { id: r.id }; load(); }).catch(fail);
      };
    }).catch(fail);
  }
  function eventForm(e) {
    var o = over('<b>' + (e ? 'Edit event' : 'New event') + '</b>' + field('Event name', '<input id="evEN" maxlength="150" value="' + esc(e ? e.name : '') + '" placeholder="Recitation">')
      + field('Category (optional)', '<input id="evEC" maxlength="80" value="' + esc(e ? e.category : '') + '" placeholder="Junior, Class 6-8">') + saveRow);
    o.querySelector('#evEN').focus();
    o.querySelector('[data-save]').onclick = function () {
      api('event_save', { id: e && e.id, competition_id: comp.id, name: o.querySelector('#evEN').value, category: o.querySelector('#evEC').value })
        .then(function (r) { o.remove(); openEv[r.id] = true; refresh(); }).catch(fail);
    };
  }
  var people = '<label class="ev-row" style="margin-top:10px"><input type="checkbox" id="evPeople"> Copy the student lists too (winners are not copied)</label>';
  var copyRow = '<div class="ev-row" style="margin-top:12px"><button type="button" class="ev-b go" data-save>Duplicate</button><button type="button" class="ev-b" data-close>Cancel</button></div>';
  function compCopyForm(id) {
    var o = over('<b>Duplicate with all its events</b>' + people + copyRow);
    o.querySelector('[data-save]').onclick = function () {
      this.disabled = true;
      api('competition_copy', { id: id, people: o.querySelector('#evPeople').checked }).then(function (r) { o.remove(); toast('Copied'); comp = { id: r.id }; load(); }).catch(function (e) { o.remove(); fail(e); });
    };
  }
  function eventCopyForm(e) {
    api('home').then(function (j) {
      var into = j.competitions.filter(function (c) { return c.edit && c.status === 'open'; });
      if (!into.length) { toast('There is no open competition you can copy into', 'error'); return; }
      var o = over('<b>Copy “' + esc(e.name) + '”</b>' + field('Into', '<select id="evInto">' + into.map(function (c) { return option(c.id, c.name, comp.id); }).join('') + '</select>') + people + copyRow);
      o.querySelector('[data-save]').onclick = function () {
        this.disabled = true;
        api('event_copy', { id: e.id, competition_id: Number(o.querySelector('#evInto').value), people: o.querySelector('#evPeople').checked })
          .then(function (r) { o.remove(); toast('Copied'); openEv[r.id] = true; comp = { id: r.competition_id }; load(); }).catch(function (x) { o.remove(); fail(x); });
      };
    }).catch(fail);
  }
  function chooser(eventId, choose) {
    var o = over('<b>More than one student has this roll. Tick the right one.</b>' + choose.map(function (c) {
      return '<p class="ev-muted" style="margin:10px 0 4px">Roll ' + c.roll + '</p>' + c.students.map(function (s) {
        return '<label class="ev-card ev-row" style="margin-bottom:6px"><input type="checkbox" value="' + esc(s.student_id) + '"><span><b>' + esc(s.name) + '</b><br><small class="ev-muted">' + esc([s.section, s.group, s.version, s.shift, s.session, s.student_id].filter(Boolean).join(' · ')) + '</small></span></label>';
      }).join('');
    }).join('') + '<div class="ev-row" style="margin-top:8px"><button type="button" class="ev-b go" data-save>Add ticked</button><button type="button" class="ev-b" data-close>Cancel</button></div>');
    o.querySelector('[data-save]').onclick = function () {
      var ids = [].map.call(o.querySelectorAll('input:checked'), function (i) { return i.value; });
      api('add_students', { event_id: eventId, student_ids: ids }).then(function (r) { o.remove(); toast(r.added + ' added'); refresh(); }).catch(fail);
    };
  }

  // ── adding ──
  function byCode(eventId, code) {
    return api('add_by_code', { event_id: eventId, code: code }).then(function (j) {
      var msg = j.added ? 'Added ' + j.student.name + ' (' + j.student.class + ' ' + j.student.section + ', roll ' + j.student.roll + ')' : j.student.name + ' is already on the list';
      toast(msg); return msg;
    }).catch(function (e) { toast(e.message, 'error'); return e.message; }).then(function (msg) {
      var note = document.querySelector('#scanCamOverlay [data-scancam-note]'); if (note) note.textContent = msg + ' — scan the next card';
      return refresh();
    });
  }
  function byRoll(eventId) {
    var f = form[eventId] || {};
    if (!f.cls || !f.rolls) { toast('Choose the class and type a roll number', 'error'); return; }
    api('add_by_roll', { event_id: eventId, class: f.cls, section: f.sec, group: f.grp, rolls: f.rolls }).then(function (j) {
      var parts = [j.added + ' added'];
      if (j.already) parts.push(j.already + ' already on the list');
      if (j.missing.length) parts.push('no student with roll ' + j.missing.join(', '));
      toast(parts.join(' · '), j.missing.length ? 'error' : undefined);
      f.rolls = '';
      refresh().then(function () { if (j.choose.length) chooser(eventId, j.choose); });
    }).catch(fail);
  }

  var eventBy = function (id) { return comp.events.filter(function (e) { return e.id === id; })[0]; };
  var ACT = {
    openComp: function (id) { comp = { id: id }; openEv = {}; filt = {}; pick = {}; load(); },
    back: function () { comp = null; load(); },
    newComp: function () { compForm(null); },
    editComp: function () { compForm(comp); },
    closeComp: function (id) { if (window.confirm('Close the results? Nothing can be changed until it is reopened.')) api('competition_status', { id: id, closed: true }).then(refresh).catch(fail); },
    reopenComp: function (id) { api('competition_status', { id: id, closed: false }).then(refresh).catch(fail); },
    editFromList: function (id) { api('detail', { id: id }).then(function (j) { compForm(j.competition); }).catch(fail); },
    copyComp: function (id) { compCopyForm(id); },
    copyEvent: function (id) { eventCopyForm(eventBy(id)); },
    delComp: function (id) { var name = (comp && comp.id === id ? comp : comps.filter(function (c) { return c.id === id; })[0] || {}).name; if (window.confirm('Delete "' + name + '" with all its events, lists and points? This cannot be undone.')) api('competition_delete', { id: id }).then(function () { comp = null; load(); }).catch(fail); },
    newEvent: function () { eventForm(null); },
    editEvent: function (id) { eventForm(eventBy(id)); },
    delEvent: function (id) { var e = eventBy(id); if (window.confirm('Delete "' + e.name + '" with its ' + e.participants.length + ' participant(s) and their points?')) api('event_delete', { id: id }).then(refresh).catch(fail); },
    filter: function (id, b) { filt[id] = b.getAttribute('data-v'); paint(); },
    tickAll: function (id) { var rows = shown(eventBy(id)), s = pick[id] || (pick[id] = {}); var every = rows.every(function (p) { return s[p.id]; }); rows.forEach(function (p) { s[p.id] = !every; }); paint(); },
    bulk: function (id, b) {
      var to = b.getAttribute('data-v'), ids = eventBy(id).participants.filter(function (p) { return (pick[id] || {})[p.id]; }).map(function (p) { return p.id; });
      if (to === 'remove' && !window.confirm('Remove ' + ids.length + ' participant(s) from this event?')) return;
      ids.reduce(function (chain, pid) { return chain.then(function () { return to === 'remove' ? api('participant_remove', { id: pid }) : api('participant_set', { id: pid, status: to }); }); }, Promise.resolve())
        .then(function () { pick[id] = {}; refresh(); }).catch(function (e) { fail(e); refresh(); });
    },
    place: function (id, b) { api('participant_set', { id: id, position: Number(b.getAttribute('data-v')) }).then(refresh).catch(fail); },
    remove: function (id) { if (window.confirm('Remove this student from the event?')) api('participant_remove', { id: id }).then(refresh).catch(fail); },
    scan: function (id) {
      if (!window.CCPC_SCAN) { toast('Reload the page to use the scanner', 'error'); return; }
      window.CCPC_SCAN({ title: 'Scan the student ID cards', onCode: function (v) { return byCode(id, v); } });
    },
    addRoll: function (id) { byRoll(id); },
    help: function (id) {
      var m = /\(([^()]*)\)\s*$/.exec(el('evHelp').value.trim());
      if (!m) { toast('Pick the person from the list', 'error'); return; }
      api('helper_set', { id: id, user_id: m[1], allow: true }).then(function () { toast('Permission given'); refresh(); }).catch(fail);
    },
    unhelp: function (id, b) { if (window.confirm('Take back the permission?')) api('helper_set', { id: comp.id, user_id: b.getAttribute('data-id'), allow: false }).then(refresh).catch(fail); }
  };

  function open() {
    css(); close();
    tab = 'list'; comp = null;
    var p = document.createElement('div'); p.id = 'evPage';
    p.innerHTML = '<header><h2>Events &amp; House Points</h2><button type="button" class="ev-b" data-tab="list">Competitions</button><button type="button" class="ev-b" data-tab="board">House points</button><button type="button" class="ev-b" id="evClose">Close</button></header><div id="evBody"></div>';
    document.body.appendChild(p);
    el('evClose').onclick = close;
    p.addEventListener('click', function (e) {
      var t = e.target.closest('header [data-tab]'); if (t) { tab = t.getAttribute('data-tab'); comp = null; load(); return; }
      var a = e.target.closest('[data-act]'); if (a) ACT[a.getAttribute('data-act')](Number(a.getAttribute('data-id')), a);
    });
    p.addEventListener('change', function (e) {
      var t = e.target, id = Number(t.getAttribute('data-ev2'));
      if (t.id === 'evYear') { year = Number(t.value); load(); }
      else if (t.hasAttribute('data-tick')) { (pick[id] || (pick[id] = {}))[Number(t.getAttribute('data-tick'))] = t.checked; paint(); }
      else if (t.hasAttribute('data-status')) api('participant_set', { id: Number(t.getAttribute('data-status')), status: t.value }).then(refresh).catch(fail);
      else if (t.getAttribute('data-f') && t.tagName === 'SELECT') { form[id][t.getAttribute('data-f')] = t.value; if (t.getAttribute('data-f') === 'cls') { form[id].sec = ''; form[id].grp = ''; paint(); } }
    });
    p.addEventListener('input', function (e) { if (e.target.getAttribute('data-f') === 'rolls') form[Number(e.target.getAttribute('data-ev2'))].rolls = e.target.value; });
    p.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var t = e.target;
      if (t.getAttribute('role') === 'button') { t.click(); return; }
      if (t.hasAttribute('data-code') && t.value.trim()) { var id = Number(t.getAttribute('data-code')), v = t.value.trim(); t.value = ''; byCode(id, v).then(function () { var i = document.querySelector('[data-code="' + id + '"]'); if (i) i.focus(); }); }
      else if (t.getAttribute('data-f') === 'rolls') byRoll(Number(t.getAttribute('data-ev2')));
    });
    // which events are unfolded is remembered across repaints
    p.addEventListener('toggle', function (e) { var id = e.target.getAttribute && e.target.getAttribute('data-ev'); if (id) openEv[id] = e.target.open; }, true);
    load();
  }
  function close() { var p = el('evPage'); if (p) p.remove(); }
  window.CCPC_EVENTS = { open: open };

  // The menu entry appears for all staff; what each person may change is decided by the server.
  var asked = '';
  setInterval(function () {
    var app = el('app-screen'), id = uid(), on = !!id && !!app && !app.classList.contains('hidden');
    if (!on) { asked = ''; me = null; opts = null; close(); var old = el('nav-events'); if (old) old.remove(); return; }
    if (asked !== String(id)) { asked = String(id); me = null; api('me').then(function (j) { me = j; }).catch(function () { asked = ''; }); }
    var before = el('nav-marks-entry') || el('nav-my-committees');
    if (me && me.show && before && !el('nav-events')) {
      var a = document.createElement('a'); a.href = 'javascript:void(0)'; a.className = 'nav-link'; a.id = 'nav-events';
      a.innerHTML = '<span aria-hidden="true" style="display:inline-block;width:20px;text-align:center">🏆</span><span class="nav-text">Events &amp; House Points</span>';
      a.onclick = function () { open(); if (window.closeMobileSidebar) window.closeMobileSidebar(); };
      before.parentNode.insertBefore(a, before);
    }
  }, 1500);
})();
