/* Events & House Points. An event has participants; a competition also has places that give house points.
 * Either can sit inside the other. Desktop shows tables, a phone shows cards. */
(function () {
  'use strict';
  if (window.CCPC_EVENTS) return;
  var COLLEGE = 'Chattogram Cantonment Public College';
  var me = null, tab = 'list', items = [], cur = null, curId = null, opts = null, boardData = null, year = new Date().getFullYear();
  var filt = {}, sel = {}, form = {};
  var el = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var phone = function () { return window.innerWidth < 768; };
  var uid = function () { return window.APP_USER && window.APP_USER.user_id; };
  var day = function (v) { var d = new Date(v); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  var PLACE = ['', '1st', '2nd', '3rd'];
  var KIND = { event: 'Event', competition: 'Competition' };
  var STATUS = [['listed', 'Listed'], ['selected', 'Selected'], ['reserve', 'Reserve']];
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
    s.textContent = '#evPage *{box-sizing:border-box}#evPage{position:fixed;inset:0;z-index:80;background:#f1f5f9;display:flex;flex-direction:column;font-size:13px;color:#0f172a}'
      + '#evPage header{display:flex;gap:8px;align-items:center;padding:10px 14px;background:#4338ca;color:#fff;flex-wrap:wrap}#evPage header h2{font-size:16px;font-weight:900;margin:0 auto 0 0}'
      + '#evPage select,#evPage input,#evPage textarea{border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;background:#fff;color:#0f172a;font:inherit;min-height:44px;max-width:100%}#evPage input[type=checkbox]{min-height:0;width:20px;height:20px}'
      + '.ev-b{border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:10px;padding:8px 14px;font-weight:800;min-height:44px;white-space:nowrap;cursor:pointer}'
      + '.ev-b.on,.ev-b.go{background:#4338ca;border-color:#4338ca;color:#fff}.ev-b.warn{border-color:#b91c1c;color:#b91c1c}'
      + '#evPage header .ev-b.on{background:#fde047;border-color:#fde047;color:#1e1b4b}'
      + '.ev-b.p1.on{background:#ca8a04;border-color:#ca8a04}.ev-b.p2.on{background:#64748b;border-color:#64748b}.ev-b.p3.on{background:#9a3412;border-color:#9a3412}'
      + '#evBody{flex:1;overflow:auto;padding:14px}.ev-wrap{max-width:1100px;margin:0 auto}.ev-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px;margin-bottom:10px}'
      + '.ev-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.ev-muted{color:#64748b;font-weight:700}.ev-empty{text-align:center;color:#64748b;padding:30px 10px;font-weight:700}'
      + '.ev-t{width:100%;border-collapse:collapse;background:#fff}.ev-t th{background:#334155;color:#fff;text-align:left;padding:8px;font-size:11px}.ev-t td{border-bottom:1px solid #e2e8f0;padding:6px 8px;vertical-align:middle}'
      + '.ev-chip{display:inline-block;border-radius:999px;padding:2px 9px;font-size:11px;font-weight:800;background:#e2e8f0;color:#334155}.ev-chip.g{background:#dcfce7;color:#166534}.ev-chip.a{background:#fef3c7;color:#92400e}.ev-chip.r{background:#fee2e2;color:#991b1b}.ev-chip.i{background:#e0e7ff;color:#3730a3}'
      + '.ev-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}.ev-pts{font-size:30px;font-weight:900;line-height:1.1}'
      + '.ev-over{position:fixed;inset:0;z-index:90;background:rgba(15,23,42,.55);overflow:auto;padding:14px;display:flex;align-items:flex-start;justify-content:center}.ev-over>.ev-card{width:100%;max-width:560px}'
      + '.ev-f{display:block;margin-top:8px;font-weight:800;color:#475569}.ev-f>*{display:block;width:100%;margin-top:4px}'
      + '@media(max-width:767px){#evPage header h2{width:100%}#evPage header .ev-b{flex:1}}';
    document.head.appendChild(s);
  }
  var chip = function (t, k) { return '<span class="ev-chip ' + (k || '') + '">' + esc(t) + '</span>'; };
  var btn = function (label, act, id, cls, extra) { return '<button type="button" class="ev-b ' + (cls || '') + '" data-act="' + act + '" data-id="' + (id == null ? '' : id) + '" ' + (extra || '') + '>' + label + '</button>'; };
  var option = function (v, label, s) { return '<option value="' + esc(v) + '"' + (String(v) === String(s == null ? '' : s) ? ' selected' : '') + '>' + esc(label) + '</option>'; };
  var field = function (label, control) { return '<label class="ev-f">' + label + control + '</label>'; };
  var staffId = function (text) { var m = /\(([^()]*)\)\s*$/.exec(String(text || '').trim()); return m ? m[1] : ''; };

  function houses(rows) {
    if (!rows.length) return '<div class="ev-empty">No points yet.</div>';
    return '<div class="ev-grid">' + rows.map(function (h, i) {
      return '<div class="ev-card" style="margin:0"><div class="ev-muted">' + (i + 1) + '. ' + esc(h.house) + '</div><div class="ev-pts">' + h.points + '</div><div class="ev-row">' + chip('1st × ' + h.first, 'a') + chip('2nd × ' + h.second) + chip('3rd × ' + h.third, 'r') + '</div></div>';
    }).join('') + '</div>';
  }

  // ── lists ──
  function cardsHtml(list) {
    return '<div class="ev-grid">' + list.map(function (c) {
      return '<div class="ev-card" style="margin:0;cursor:pointer" role="button" tabindex="0" data-act="openItem" data-id="' + c.id + '">' + chip(KIND[c.kind], c.kind === 'event' ? '' : 'i') + '<div style="font-weight:900;font-size:15px;margin-top:4px">' + esc(c.name) + '</div>'
        + '<div class="ev-muted">' + esc(c.committee) + '</div>' + (c.head ? '<div>' + esc(c.head_title) + ': <b>' + esc(c.head) + '</b></div>' : '')
        + '<div class="ev-row" style="margin-top:8px">' + chip(day(c.held_on)) + (c.inside ? chip(c.inside + ' inside') : '') + chip(c.participants + ' participant(s)') + (c.winners ? chip(c.winners + ' winner(s)', 'g') : '') + (c.status === 'closed' ? chip('Closed', 'r') : '') + '</div>'
        + (c.manage ? '<div class="ev-row" style="margin-top:8px">' + (c.status !== 'closed' ? btn('Edit', 'editItem', c.id) : '') + btn('Duplicate', 'copyItem', c.id) + btn('Delete', 'delItem', c.id, 'warn') + '</div>' : '') + '</div>';
    }).join('') + '</div>';
  }
  function listView() {
    var head = me.can_add || me.from_file ? '<div class="ev-row" style="margin-bottom:10px">' + (me.can_add ? btn('+ New event / competition', 'newItem', '', 'go') : '') + (me.from_file ? btn('📄 From PDF / photo', 'fromFile', '') : '') + '</div>' : '';
    return head + (items.length ? cardsHtml(items) : '<div class="ev-empty">Nothing here yet.</div>');
  }
  function boardView() {
    var b = boardData, y = new Date().getFullYear(), years = [y + 1, y, y - 1, y - 2];
    return '<div class="ev-row" style="margin-bottom:10px"><label class="ev-muted">Year <select id="evYear">' + years.map(function (n) { return option(n, n, year); }).join('') + '</select></label>' + (b.noHouse ? chip(b.noHouse + ' entry(ies) of students with no house are not counted', 'a') : '') + '</div>'
      + houses(b.houses)
      + b.competitions.map(function (c) { return '<div class="ev-card" style="margin-top:10px"><b>' + esc(c.name) + '</b><div class="ev-row" style="margin-top:6px">' + c.houses.map(function (h) { return chip(h.house + ': ' + h.points, 'g'); }).join('') + '</div></div>'; }).join('');
  }

  // ── one event or competition ──
  var canEnter = function () { return cur.edit && cur.status !== 'closed'; };
  var canShare = function () { return !!(window._feedOn && window.openEventShare && (window.USER_ROLES || [window.USER_ROLE]).indexOf('Admin') >= 0); };
  function itemView() {
    var c = cur, can = canEnter(), comp = c.kind !== 'event';
    var crumbs = '<div class="ev-row" style="margin-bottom:8px">' + btn('← Back', 'back', '') + c.path.map(function (p) { return btn(esc(p.name), 'openItem', p.id); }).join('<span class="ev-muted">›</span>') + '</div>';
    var head = '<div class="ev-card"><div class="ev-row"><div style="margin-right:auto">' + chip(KIND[c.kind], comp ? 'i' : '') + '<div style="font-weight:900;font-size:16px;margin-top:4px">' + esc(c.name) + '</div><div class="ev-muted">' + esc(c.committee) + ' · ' + day(c.held_on) + '</div>'
      + (c.head ? '<div>' + esc(c.head_title) + ': <b>' + esc(c.head) + '</b></div>' : '') + '</div>' + (c.status === 'closed' ? chip('Closed', 'r') : '')
      + (c.manage ? (c.status !== 'closed' ? btn('Edit', 'editItem', c.id) + btn('Close', 'closeItem', c.id) : btn('Reopen', 'reopenItem', c.id)) + btn('Duplicate', 'copyItem', c.id) + btn('Delete', 'delItem', c.id, 'warn') : (can ? btn('Copy', 'copyItem', c.id) : '')) + (canShare() ? btn('Share in newsfeed', 'shareItem', c.id) : '') + '</div>'
      + (c.description ? '<p style="white-space:pre-wrap;margin:8px 0 0">' + esc(c.description) + '</p>' : '')
      + (comp ? '<div class="ev-muted" style="margin-top:8px">Points: 1st ' + c.points_first + ', 2nd ' + c.points_second + ', 3rd ' + c.points_third + (Number(c.points_participation) ? ', taking part ' + c.points_participation : '') + '</div>' : '') + '</div>';
    if (c.grant) head += helpersCard(c);
    else if (!c.edit && !me.view_only) head += '<div class="ev-muted" style="margin-bottom:10px">You can look. To enter anything, ask this committee for permission.</div>';
    if (comp && c.board.houses.length) head += houses(c.board.houses) + '<div style="height:10px"></div>';
    var inside = (c.inside.length || can) ? '<div class="ev-row" style="margin:6px 0"><b style="font-size:14px;margin-right:auto">Inside this</b>' + (can ? btn('+ Event / competition inside', 'newInside', '', 'go') + (me.from_file ? btn('📄 From PDF / photo', 'fromFile', cur.id) : '') : '') + '</div>' + (c.inside.length ? cardsHtml(c.inside) : '') : '';
    return crumbs + head + inside
      + '<div class="ev-row" style="margin:14px 0 6px"><b style="font-size:14px;margin-right:auto">Participants (' + c.participants.length + ')</b></div>'
      + (can ? addPanel() : '') + filterBar() + '<div id="evList">' + listHtml() + '</div>';
  }
  function helpersCard(c) {
    return '<div class="ev-card"><b>Who can enter</b><div class="ev-muted">The committee can already. Add anyone else who should help.</div><div class="ev-row" style="margin-top:6px">'
      + c.helpers.map(function (h) { return '<span class="ev-chip g">' + esc(h.name) + ' <button type="button" data-act="unhelp" data-id="' + esc(h.id) + '" aria-label="Take back permission from ' + esc(h.name) + '" style="border:0;background:none;cursor:pointer;min-width:28px;min-height:28px;font-weight:900">✕</button></span>'; }).join('')
      + '</div><div class="ev-row" style="margin-top:6px"><input id="evHelp" list="evHelpList" placeholder="Type a name" style="flex:1;min-width:180px">' + btn('Give permission', 'help', c.id, 'go') + '</div>'
      + '<datalist id="evHelpList">' + opts.staff.map(function (s) { return '<option value="' + esc(s.name + ' (' + s.id + ')') + '">' + esc(s.designation) + '</option>'; }).join('') + '</datalist></div>';
  }
  function addPanel() {
    var cls = opts.classes.filter(function (c) { return c.name === form.cls; })[0];
    return '<div class="ev-card"><div class="ev-row">' + btn('📷 Scan QR', 'scan', '', 'go') + btn('💳 Tap NFC cards', 'nfc', '', 'go')
      + '<input data-code placeholder="Or type student ID, then Enter" style="flex:1;min-width:190px"></div>'
      + '<div class="ev-row" style="margin-top:8px"><select data-f="cls" aria-label="Class">' + option('', 'Class…', form.cls) + opts.classes.map(function (c) { return option(c.name, c.name, form.cls); }).join('') + '</select>'
      + '<select data-f="sec" aria-label="Section">' + option('', 'Any section', form.sec) + (cls ? cls.sections : []).map(function (s) { return option(s, s, form.sec); }).join('') + '</select>'
      + (cls && cls.groups.length ? '<select data-f="grp" aria-label="Group">' + option('', 'Any group', form.grp) + cls.groups.map(function (s) { return option(s, s, form.grp); }).join('') + '</select>' : '')
      + '<input data-f="rolls" value="' + esc(form.rolls || '') + '" inputmode="numeric" placeholder="Roll(s): 3, 7, 12" style="width:170px">' + btn('Add', 'addRoll', '') + '</div></div>';
  }

  // ── search, filters and the list ──
  var uniq = function (arr) { return arr.filter(function (v, i) { return v && arr.indexOf(v) === i; }).sort(function (a, b) { return String(a).localeCompare(String(b), undefined, { numeric: true }); }); };
  var tagsOf = function (p) { return Array.isArray(p.tags) ? p.tags : []; };
  var categories = function () { return uniq([].concat.apply([], cur.participants.map(tagsOf))); };
  function filterBar() {
    var P = cur.participants, pickf = function (key, any, values) { return values.length ? '<select data-flt="' + key + '" aria-label="' + any + '">' + option('', any, filt[key]) + values.map(function (v) { return option(v[0], v[1], filt[key]); }).join('') + '</select>' : ''; };
    var same = function (a) { return a.map(function (v) { return [v, v]; }); };
    var show = STATUS.concat(cur.kind === 'event' ? [] : [['winners', 'Winners']]);
    return '<div class="ev-row" style="margin-bottom:8px"><input data-flt="q" type="search" value="' + esc(filt.q || '') + '" placeholder="Search name, ID or roll" style="flex:1;min-width:170px">'
      + pickf('cls', 'All classes', same(uniq(P.map(function (p) { return p.class; })))) + pickf('sec', 'All sections', same(uniq(P.map(function (p) { return p.section; }))))
      + pickf('house', 'All houses', same(uniq(P.map(function (p) { return p.house; })))) + pickf('show', 'Everyone', show) + pickf('tag', 'All categories', same(categories())) + '</div>';
  }
  function shown() {
    var q = String(filt.q || '').toLowerCase().trim();
    return cur.participants.filter(function (p) {
      if (q && (p.student_name + ' ' + p.student_id).toLowerCase().indexOf(q) < 0 && String(p.roll) !== q) return false;
      if (filt.cls && p.class !== filt.cls) return false;
      if (filt.sec && p.section !== filt.sec) return false;
      if (filt.house && p.house !== filt.house) return false;
      if (filt.show && !(filt.show === 'winners' ? p.position : p.status === filt.show)) return false;
      if (filt.tag && tagsOf(p).indexOf(filt.tag) < 0) return false;
      return true;
    });
  }
  var ticked = function () { return cur.participants.filter(function (p) { return sel[p.id]; }); };
  function listHtml() {
    var rows = shown(), can = canEnter(), comp = cur.kind !== 'event', n = ticked().length, out = '';
    if (cur.edit) {
      out += '<div class="ev-row" style="margin-bottom:8px">' + btn('Tick all shown', 'tickAll', '') + (n ? '<b>' + n + ' ticked</b>' + btn('Untick', 'untick', '') : '')
        + btn('⬇ Excel', 'excel', '') + btn('🖨 Print / PDF', 'print', '') + '</div>';
    }
    if (can && n) {
      out += '<div class="ev-card ev-row">' + btn('Select', 'bulk', '', 'go', 'data-v="selected"') + btn('Reserve', 'bulk', '', '', 'data-v="reserve"') + btn('Back to list', 'bulk', '', '', 'data-v="listed"') + btn('Remove', 'bulk', '', 'warn', 'data-v="remove"')
        + '<input id="evTag" list="evTags" maxlength="40" placeholder="Your category" style="width:170px"><datalist id="evTags">' + categories().map(function (t) { return '<option value="' + esc(t) + '">'; }).join('') + '</datalist>' + btn('Put in category', 'tagAdd', '') + btn('Take out', 'tagRemove', '') + '</div>';
    }
    out += '<div class="ev-muted" style="margin-bottom:6px">Showing ' + rows.length + ' of ' + cur.participants.length + '</div>';
    if (!rows.length) return out + '<div class="ev-empty">Nobody here.</div>';
    var box = function (p) { return cur.edit ? '<input type="checkbox" aria-label="Tick ' + esc(p.student_name) + '" data-tick="' + p.id + '"' + (sel[p.id] ? ' checked' : '') + '>' : ''; };
    var where = function (p) { return esc(p.class + (p.section ? ' ' + p.section : '') + ' · Roll ' + p.roll + (p.group_name ? ' · ' + p.group_name : '')); };
    var house = function (p) { return p.house ? esc(p.house) : chip('No house', 'a'); };
    var status = function (p) { var t = p.status === 'selected' ? 'Selected' : p.status === 'reserve' ? 'Reserve' : 'Listed'; return chip(t, p.status === 'selected' ? 'g' : p.status === 'reserve' ? 'a' : '') + ' ' + tagsOf(p).map(function (x) { return chip(x, 'i'); }).join(' '); };
    var places = function (p) { return can ? [1, 2, 3].map(function (i) { return btn(PLACE[i], 'place', p.id, 'p' + i + (p.position === i ? ' on' : ''), 'data-v="' + (p.position === i ? 0 : i) + '" aria-pressed="' + (p.position === i) + '"'); }).join(' ') : (p.position ? chip(PLACE[p.position], 'g') : ''); };
    if (phone()) return out + rows.map(function (p) {
      return '<div class="ev-card"><div class="ev-row">' + box(p) + '<div style="margin-right:auto;min-width:0"><b>' + esc(p.student_name) + '</b><div class="ev-muted">' + where(p) + '</div><div>' + house(p) + ' <small class="ev-muted">' + esc(p.student_id) + '</small></div></div></div><div class="ev-row" style="margin-top:6px">' + status(p) + '</div>' + (comp ? '<div class="ev-row" style="margin-top:6px">' + places(p) + '</div>' : '') + '</div>';
    }).join('');
    return out + '<div style="overflow-x:auto"><table class="ev-t"><thead><tr>' + (cur.edit ? '<th></th>' : '') + '<th>Student</th><th>Class</th><th>House</th><th>Status / category</th>' + (comp ? '<th>Place</th>' : '') + '</tr></thead><tbody>'
      + rows.map(function (p) { return '<tr>' + (cur.edit ? '<td>' + box(p) + '</td>' : '') + '<td><b>' + esc(p.student_name) + '</b><br><small class="ev-muted">' + esc(p.student_id) + '</small></td><td>' + where(p) + '</td><td>' + house(p) + '</td><td>' + status(p) + '</td>' + (comp ? '<td style="white-space:nowrap">' + places(p) + '</td>' : '') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  var paintList = function () { var l = el('evList'); if (l) l.innerHTML = listHtml(); };

  // ── loading and painting ──
  function paint() {
    var body = el('evBody'); if (!body) return;
    var top = body.scrollTop;
    [].forEach.call(el('evPage').querySelectorAll('header [data-tab]'), function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === tab); });
    body.innerHTML = '<div class="ev-wrap">' + (tab === 'board' ? (boardData ? boardView() : '') : cur ? itemView() : listView()) + '</div>';
    body.scrollTop = top;
  }
  var seq = 0;
  function load(keep) {
    var n = ++seq, body = el('evBody'); if (!body) return Promise.resolve();
    if (!keep) { body.innerHTML = '<div class="ev-empty">Loading…</div>'; body.scrollTop = 0; }
    var job = tab === 'board' ? api('board', { year: year }).then(function (j) { boardData = j.board; })
      : curId ? Promise.all([api('detail', { id: curId }), opts ? null : api('options')]).then(function (r) { if (r[1]) opts = r[1]; cur = r[0].item; })
      : api('home').then(function (j) { cur = null; items = j.items; });
    return job.then(function () { if (n === seq) paint(); }).catch(function (e) { if (n === seq && el('evBody')) el('evBody').innerHTML = '<div class="ev-empty">' + esc(e.message) + '</div>'; });
  }
  var refresh = function () { return load(true); };
  function go(id) { curId = id || null; cur = null; filt = {}; sel = {}; load(); }

  // ── dialogs ──
  function over(html) {
    var o = document.createElement('div'); o.className = 'ev-over';
    o.innerHTML = '<div class="ev-card">' + html + '</div>';
    el('evPage').appendChild(o);
    o.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) { if (o.onDone) o.onDone(); o.remove(); } });
    return o;
  }
  var buttons = function (label) { return '<div class="ev-row" style="margin-top:12px"><button type="button" class="ev-b go" data-save>' + label + '</button><button type="button" class="ev-b" data-close>Cancel</button></div>'; };
  function itemForm(c, parent) {
    api('options').then(function (j) {
      opts = j;
      c = c || { kind: 'competition', committee_id: parent ? parent.committee_id : '', points_first: 3, points_second: 2, points_third: 1, points_participation: 0, head_title: j.titles[0], held_on: parent ? parent.held_on : new Date().toLocaleDateString('en-CA') };
      var mine = j.committees;
      var other = c.id ? c : parent;   // the committee it already has, or the one it sits in
      if (other && !mine.some(function (g) { return g.id === Number(other.committee_id); })) mine = mine.concat({ id: Number(other.committee_id), name: other.committee });
      var who = function (id) { var s = j.staff.filter(function (x) { return x.id === String(id); })[0]; return s ? s.name + ' (' + s.id + ')' : ''; };
      var points = function (id, label, v) { return '<label class="ev-f" style="width:100px">' + label + '<input type="number" min="0" max="100" step="0.5" id="' + id + '" value="' + v + '"></label>'; };
      var o = over('<b>' + (c.id ? 'Edit' : parent ? 'New, inside “' + esc(parent.name) + '”' : 'New event / competition') + '</b>'
        + field('Type', '<select id="evK">' + option('competition', 'Competition (has winners and house points)', c.kind) + option('event', 'Event (participants only)', c.kind) + '</select>')
        + field('Committee / sub-committee', '<select id="evC">' + mine.map(function (g) { return option(g.id, g.name, c.committee_id); }).join('') + '</select>')
        + field('Name', '<input id="evN" maxlength="150" value="' + esc(c.name || '') + '">')
        + field('Head’s title', '<select id="evT">' + j.titles.map(function (t) { return option(t, t, c.head_title); }).join('') + '</select>')
        + field('Head', '<input id="evH" list="evStaff" placeholder="Type a name" value="' + esc(who(c.head_user_id)) + '">')
        + '<datalist id="evStaff">' + j.staff.map(function (s) { return '<option value="' + esc(s.name + ' (' + s.id + ')') + '">'; }).join('') + '</datalist>'
        + field('Date', '<input type="date" id="evD" value="' + esc(c.held_on) + '">')
        + field('Details (optional)', '<textarea id="evX" rows="3" maxlength="1000">' + esc(c.description || '') + '</textarea>')
        + '<div class="ev-row" id="evPoints">' + points('evP1', '1st', c.points_first) + points('evP2', '2nd', c.points_second) + points('evP3', '3rd', c.points_third) + points('evP0', 'Taking part', c.points_participation) + '</div>' + buttons('Save'));
      var kind = o.querySelector('#evK'), g = o.querySelector('#evC'), head = o.querySelector('#evH');
      var showPoints = function () { o.querySelector('#evPoints').style.display = kind.value === 'event' ? 'none' : ''; };
      kind.onchange = showPoints; showPoints();
      // a new one starts with that committee's chairman as head
      var suggest = function () { var m = mine.filter(function (x) { return String(x.id) === g.value; })[0]; head.value = m && m.chairman ? who(m.chairman) : ''; };
      if (!c.id) { g.onchange = suggest; suggest(); }
      o.querySelector('[data-save]').onclick = function () {
        var v = function (id) { return o.querySelector('#' + id).value.trim(); };
        if (v('evH') && !staffId(v('evH'))) { toast('Pick the head from the list', 'error'); return; }
        if (c.id && c.kind !== 'event' && v('evK') === 'event' && !window.confirm('An event has no places. Any 1st / 2nd / 3rd already entered here will be cleared.')) return;
        var b = this; b.disabled = true;
        api('save', { id: c.id, parent_id: parent && parent.id, kind: v('evK'), committee_id: v('evC'), name: v('evN'), head_title: v('evT'), head_user_id: staffId(v('evH')), held_on: v('evD'), description: v('evX'), points_first: v('evP1'), points_second: v('evP2'), points_third: v('evP3'), points_participation: v('evP0') })
          .then(function (r) { o.remove(); toast('Saved'); go(r.id); }).catch(function (e) { b.disabled = false; fail(e); });
      };
    }).catch(fail);
  }
  function copyForm(id) {
    api('places').then(function (j) {
      var o = over('<b>Duplicate, with everything inside it</b>'
        + field('Put the copy', '<select id="evInto">' + option('', 'At the top') + j.places.map(function (p) { return option(p.id, 'Inside ' + p.name); }).join('') + '</select>')
        + '<label class="ev-row" style="margin-top:10px"><input type="checkbox" id="evPeople"> Copy the student lists too (winners are not copied)</label>' + buttons('Duplicate'));
      o.querySelector('[data-save]').onclick = function () {
        this.disabled = true;
        api('copy', { id: id, parent_id: Number(o.querySelector('#evInto').value) || null, people: o.querySelector('#evPeople').checked })
          .then(function (r) { o.remove(); toast('Copied'); go(r.id); }).catch(function (e) { o.remove(); fail(e); });
      };
    }).catch(fail);
  }
  function chooser(choose) {
    var o = over('<b>More than one student has this roll. Tick the right one.</b>' + choose.map(function (c) {
      return '<p class="ev-muted" style="margin:10px 0 4px">Roll ' + c.roll + '</p>' + c.students.map(function (s) {
        return '<label class="ev-card ev-row" style="margin-bottom:6px"><input type="checkbox" value="' + esc(s.student_id) + '"><span><b>' + esc(s.name) + '</b><br><small class="ev-muted">' + esc([s.section, s.group, s.version, s.shift, s.session, s.student_id].filter(Boolean).join(' · ')) + '</small></span></label>';
      }).join('');
    }).join('') + buttons('Add ticked'));
    o.querySelector('[data-save]').onclick = function () {
      var ids = [].map.call(o.querySelectorAll('input:checked'), function (i) { return i.value; });
      api('add_students', { id: curId, student_ids: ids }).then(function (r) { o.remove(); toast(r.added + ' added'); refresh(); }).catch(fail);
    };
  }

  // ── adding one after another ──
  var said = function (j) { var s = j.student; return (j.added ? '✓ ' : 'Already on the list: ') + s.name + ' (' + s['class'] + ' ' + s.section + ', roll ' + s.roll + ')'; };
  // Cards read quickly are sent one at a time, in the order they were read.
  function adder(id, show) {
    var chain = Promise.resolve(), count = 0;
    return function (what) {
      chain = chain.then(function () {
        return api('add_by_code', { id: id, code: what.code, uid: what.uid }).then(function (j) { if (j.added) count += 1; show(said(j), count, true); })
          .catch(function (e) { show('✗ ' + e.message, count, false); });
      });
      return chain;
    };
  }
  function scanQr() {
    if (!window.CCPC_SCAN) { toast('Reload the page to use the scanner', 'error'); return; }
    var add = adder(curId, function (msg, count) {
      var note = document.querySelector('#scanCamOverlay [data-scancam-note]');
      if (note) note.textContent = msg + ' — ' + count + ' added. Scan the next card, or press Close to stop.';
    });
    window.CCPC_SCAN({ title: 'Scan the ID cards one after another', onCode: function (v) { return add({ code: v }); }, onClose: refresh });
  }
  // Card after card until Stop: the phone app, a browser with NFC, or a USB reader typing into the box.
  function tapNfc() {
    var shell = window.parent && window.parent !== window, request = '', abort = null, live = true, listener = null, n = 0;
    var o = over('<b>Tap the ID cards one after another</b><p class="ev-muted" id="evNfcHint" style="margin:6px 0">Starting NFC…</p>'
      + '<div class="ev-pts" id="evNfcCount" aria-live="polite">0 added</div><div id="evNfcLog" aria-live="polite" style="max-height:40vh;overflow:auto;margin:8px 0"></div>'
      + '<input id="evNfcBox" placeholder="USB card reader or student ID, then Enter" style="width:100%"><div class="ev-row" style="margin-top:12px"><button type="button" class="ev-b go" data-close>Stop</button></div>');
    var hint = function (t) { var h = o.querySelector('#evNfcHint'); if (h) h.textContent = t; };
    var add = adder(curId, function (msg, count, ok) {
      o.querySelector('#evNfcCount').textContent = count + ' added';
      var line = document.createElement('div'); line.textContent = msg; line.style.fontWeight = '800'; line.style.color = ok ? '#166534' : '#b91c1c';
      var log = o.querySelector('#evNfcLog'); log.insertBefore(line, log.firstChild);
      if (log.childNodes.length > 40) log.removeChild(log.lastChild);
      if (navigator.vibrate) navigator.vibrate(ok ? 80 : [60, 60, 60]);
    });
    var arm = function () { if (!live) return; request = 'evnfc' + (++n) + '-' + Date.now(); window.parent.postMessage({ type: 'ccpc-nfc-start', requestId: request }, '*'); };
    var box = o.querySelector('#evNfcBox');
    box.addEventListener('keydown', function (e) { if (e.key === 'Enter' && box.value.trim()) { add({ code: box.value.trim() }); box.value = ''; } });
    var noNfc = function () { hint('NFC is not available here. Use the phone app, or plug in a USB card reader and keep the box below selected.'); box.focus(); };
    if (shell) {
      listener = function (ev) {
        var d = ev.data;
        if (!d || d.requestId !== request) return;
        if (d.type === 'ccpc-nfc-result') { request = ''; var u = String(d.uid || '').trim(); if (u) add({ uid: u }); setTimeout(arm, 900); }
        else if (d.type === 'ccpc-nfc-error') { if (d.error === 'failed') setTimeout(arm, 1000); else if (d.error !== 'cancelled') noNfc(); }
      };
      window.addEventListener('message', listener);
      hint('Hold each card to the back of the phone.'); arm();
    } else if (window.NDEFReader) {
      abort = new AbortController();
      var reader = new window.NDEFReader(), lastTag = '', lastAt = 0;
      reader.scan({ signal: abort.signal }).then(function () {
        hint('Hold each card to the back of the phone.');
        reader.onreading = function (e) { var u = e.serialNumber, now = Date.now(); if (!u || (u === lastTag && now - lastAt < 2500)) return; lastTag = u; lastAt = now; add({ uid: u }); };
      }).catch(noNfc);
    } else noNfc();
    var stop = function () {
      if (!live) return; live = false;
      if (listener) { window.removeEventListener('message', listener); if (request) window.parent.postMessage({ type: 'ccpc-nfc-stop', requestId: request }, '*'); }
      if (abort) abort.abort();
      stopNfc = null;
    };
    o.onDone = function () { stop(); refresh(); };
    stopNfc = stop;
  }
  var stopNfc = null;
  function byRoll() {
    if (!form.cls || !form.rolls) { toast('Choose the class and type a roll number', 'error'); return; }
    api('add_by_roll', { id: curId, class: form.cls, section: form.sec, group: form.grp, rolls: form.rolls }).then(function (j) {
      var parts = [j.added + ' added'];
      if (j.already) parts.push(j.already + ' already on the list');
      if (j.missing.length) parts.push('no student with roll ' + j.missing.join(', '));
      toast(parts.join(' · '), j.missing.length ? 'error' : undefined);
      form.rolls = '';
      refresh().then(function () { if (j.choose.length) chooser(j.choose); });
    }).catch(fail);
  }

  // ── export: the ticked ones, otherwise everyone shown ──
  var HEADS = ['SL', 'Name', 'Class', 'ID', 'Section', 'Roll', 'House', 'Father’s phone', 'Mother’s phone', 'Own phone', 'Remarks'];
  function exportData() {
    var list = ticked().length ? ticked() : shown();
    if (!list.length) return Promise.reject(new Error('There is nobody to export.'));
    return api('export', { id: curId, participant_ids: list.map(function (p) { return p.id; }) }).then(function (j) {
      j.sub = KIND[j.kind] + ': ' + j.title;
      j.line = j.committee + ' · ' + day(j.held_on) + ' · ' + j.rows.length + ' participant(s)';
      j.table = j.rows.map(function (r, i) { return [i + 1, r.name, r['class'], r.id, r.section, r.roll, r.house, r.father, r.mother, r.own, '']; });
      return j;
    });
  }
  var fileName = function (t) { return t.replace(/[\\/:*?"<>|›]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'participants'; };
  function xlsx() {
    if (window.XLSX) return Promise.resolve();
    return new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      s.onload = ok; s.onerror = function () { no(new Error('Could not load the Excel maker. Check the connection.')); };
      document.head.appendChild(s);
    });
  }
  function toExcel() {
    Promise.all([exportData(), xlsx()]).then(function (r) {
      var j = r[0], X = window.XLSX, ws = X.utils.aoa_to_sheet([[COLLEGE], [j.sub], [j.line], HEADS].concat(j.table));
      ws['!merges'] = [0, 1, 2].map(function (n) { return { s: { r: n, c: 0 }, e: { r: n, c: HEADS.length - 1 } }; });
      ws['!cols'] = [5, 28, 8, 14, 10, 7, 12, 15, 15, 15, 24].map(function (w) { return { wch: w }; });
      var wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Participants');
      X.writeFile(wb, fileName(j.title) + '.xlsx');
    }).catch(fail);
  }
  function toPrint() {
    exportData().then(function (j) {
      var f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
      var old = el('evPrint'); if (old) old.remove(); f.id = 'evPrint';
      document.body.appendChild(f);
      var d = f.contentDocument;
      d.open();
      d.write('<!doctype html><meta charset="utf-8"><title>' + esc(fileName(j.title)) + '</title><style>@page{size:A4 landscape;margin:10mm}body{font:11px Arial,sans-serif;color:#000}table{width:100%;border-collapse:collapse}th,td{border:1px solid #444;padding:4px 5px;text-align:left}thead{display:table-header-group}tr{page-break-inside:avoid}h1,h2,p{text-align:center;margin:0 0 4px}h1{font-size:18px}h2{font-size:14px}th.h{border:0;padding:0}</style>'
        + '<table><thead><tr><th class="h" colspan="' + HEADS.length + '"><h1>' + esc(COLLEGE) + '</h1><h2>' + esc(j.sub) + '</h2><p>' + esc(j.line) + '</p></th></tr><tr>' + HEADS.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>'
        + j.table.map(function (row) { return '<tr>' + row.map(function (v, i) { return '<td' + (i === HEADS.length - 1 ? ' style="width:16%"' : '') + '>' + esc(v) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>');
      d.close();
      setTimeout(function () { f.contentWindow.focus(); f.contentWindow.print(); }, 250);
    }).catch(fail);
  }

  function setMany(body, after) {
    var ids = ticked().map(function (p) { return p.id; });
    body.id = curId; body.participant_ids = ids;
    api(body.remove ? 'remove' : 'set', body).then(function () { if (after) sel = {}; refresh(); }).catch(function (e) { fail(e); refresh(); });
  }
  function tag(key) {
    var v = el('evTag').value.trim();
    if (!v) { toast('Type a category name', 'error'); return; }
    var b = {}; b[key] = v; setMany(b);
  }
  var find = function (id) { return (cur && cur.id === id) ? cur : (cur ? cur.inside : items).filter(function (c) { return c.id === id; })[0]; };
  var ACT = {
    openItem: go,
    back: function () { go(cur.path.length ? cur.path[cur.path.length - 1].id : null); },
    newItem: function () { itemForm(null, null); },
    newInside: function () { itemForm(null, cur); },
    fromFile: function (id) {
      if (!window.CCPC_EVENTIMPORT || !window.CCPC_COMMIMPORT) { toast('Reload the page to use this', 'error'); return; }
      window.CCPC_EVENTIMPORT.open(id ? { id: id, name: cur.name } : null, function () { go(curId); });
    },
    shareItem: function () {
      var c = cur;
      window.openEventShare({ title: c.name, kind: KIND[c.kind], date: String(c.held_on || '').slice(0, 10), committee: c.committee, head: c.head ? (c.head_title ? c.head_title + ': ' : '') + c.head : '', description: c.description }, { done: close });
    },
    editItem: function (id) { api('detail', { id: id }).then(function (j) { itemForm(j.item, null); }).catch(fail); },
    copyItem: function (id) { copyForm(id); },
    closeItem: function (id) { if (window.confirm('Close it? Nothing can be changed until it is reopened.')) api('status', { id: id, closed: true }).then(refresh).catch(fail); },
    reopenItem: function (id) { api('status', { id: id, closed: false }).then(refresh).catch(fail); },
    delItem: function (id) {
      var c = find(id) || {};
      if (!window.confirm('Delete "' + c.name + '" with everything inside it, its lists and points? This cannot be undone.')) return;
      api('delete', { id: id }).then(function () { if (cur && cur.id === id) go(cur.path.length ? cur.path[cur.path.length - 1].id : null); else refresh(); }).catch(fail);
    },
    tickAll: function () { shown().forEach(function (p) { sel[p.id] = true; }); paintList(); },
    untick: function () { sel = {}; paintList(); },
    excel: toExcel,
    print: toPrint,
    bulk: function (id, b) {
      var to = b.getAttribute('data-v');
      if (to === 'remove') { if (window.confirm('Remove ' + ticked().length + ' participant(s)?')) setMany({ remove: true }, true); }
      else setMany({ status: to });
    },
    tagAdd: function () { tag('tag_add'); },
    tagRemove: function () { tag('tag_remove'); },
    place: function (id, b) { api('set', { id: curId, participant_ids: [id], position: Number(b.getAttribute('data-v')) }).then(refresh).catch(fail); },
    scan: scanQr,
    nfc: tapNfc,
    addRoll: byRoll,
    help: function (id) {
      var who = staffId(el('evHelp').value);
      if (!who) { toast('Pick the person from the list', 'error'); return; }
      api('helper_set', { id: id, user_id: who, allow: true }).then(function () { toast('Permission given'); refresh(); }).catch(fail);
    },
    unhelp: function (id, b) { if (window.confirm('Take back the permission?')) api('helper_set', { id: curId, user_id: b.getAttribute('data-id'), allow: false }).then(refresh).catch(fail); }
  };

  function open() {
    css(); close();
    tab = 'list'; cur = null; curId = null; filt = {}; sel = {};
    var p = document.createElement('div'); p.id = 'evPage';
    p.innerHTML = '<header><h2>Events &amp; House Points</h2><button type="button" class="ev-b" data-tab="list">Events</button><button type="button" class="ev-b" data-tab="board">House points</button><button type="button" class="ev-b" id="evClose">Close</button></header><div id="evBody"></div>';
    document.body.appendChild(p);
    el('evClose').onclick = close;
    p.addEventListener('click', function (e) {
      var t = e.target.closest('header [data-tab]'); if (t) { tab = t.getAttribute('data-tab'); go(null); return; }
      var a = e.target.closest('[data-act]'); if (a) ACT[a.getAttribute('data-act')](Number(a.getAttribute('data-id')), a);
    });
    p.addEventListener('change', function (e) {
      var t = e.target;
      if (t.id === 'evYear') { year = Number(t.value); load(); }
      else if (t.hasAttribute('data-tick')) { sel[Number(t.getAttribute('data-tick'))] = t.checked; paintList(); }
      else if (t.getAttribute('data-flt') && t.tagName === 'SELECT') { filt[t.getAttribute('data-flt')] = t.value; sel = {}; paintList(); }
      else if (t.getAttribute('data-f') && t.tagName === 'SELECT') { form[t.getAttribute('data-f')] = t.value; if (t.getAttribute('data-f') === 'cls') { form.sec = ''; form.grp = ''; paint(); } }
    });
    p.addEventListener('input', function (e) {
      if (e.target.getAttribute('data-f') === 'rolls') form.rolls = e.target.value;
      else if (e.target.getAttribute('data-flt') === 'q') { filt.q = e.target.value; sel = {}; paintList(); }
    });
    p.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var t = e.target;
      if (t.getAttribute('role') === 'button') { t.click(); return; }
      if (t.hasAttribute('data-code') && t.value.trim()) {
        var v = t.value.trim(); t.value = '';
        adder(curId, function (msg, n, ok) { toast(msg, ok ? undefined : 'error'); })({ code: v }).then(refresh).then(function () { var i = document.querySelector('#evPage [data-code]'); if (i) i.focus(); });
      } else if (t.getAttribute('data-f') === 'rolls') byRoll();
    });
    load();
  }
  function close() { if (stopNfc) stopNfc(); var p = el('evPage'); if (p) p.remove(); }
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
