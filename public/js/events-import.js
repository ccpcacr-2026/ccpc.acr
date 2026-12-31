/* Events & House Points → From PDF / photo (Super Admin). Gemini reads the programme; everything it found
 * (committees, and events and competitions inside one another) is checked on one screen and created at once.
 * The page chooser and camera are those of the committee reader. */
(function () {
  'use strict';
  if (window.CCPC_EVENTIMPORT) return;
  var data = null, ui = null, under = null, after = null, busy = false, open_ = {};
  var el = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var k = function (v) { return String(v || '').toLowerCase().replace(/[.,'’()\-–—]/g, ' ').replace(/\s+/g, ' ').trim(); };
  var phone = function () { return window.innerWidth < 768; };
  var toast = function (t, kind) { if (window.showToast) window.showToast(t, kind); else window.alert(t); };
  function api(body) {
    return fetch('/api/event-import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { throw new Error('The server did not answer (' + r.status + ').'); }); })
      .then(function (j) { if (j.result !== 'success') throw new Error(j.message || j.error || 'Something went wrong.'); return j; });
  }
  var byId = function (id) { return data.staff.filter(function (s) { return s.id === String(id); })[0]; };
  var label = function (s) { return s.name + ' (' + s.id + ')'; };
  var title = function (c) { return c.name + (c.sub ? ' · ' + c.sub : ''); };
  var option = function (v, text, on) { return '<option value="' + esc(v) + '"' + (String(v) === String(on) ? ' selected' : '') + '>' + esc(text) + '</option>'; };

  function prepare(j) {
    data = j; open_ = {};
    data.committees.forEach(function (c) {
      var old = data.existing.filter(function (g) { return k(g.name) === k(c.name) && k(g.sub) === k(c.sub); })[0];
      c.use = true; c.add = true; c.target = old ? String(old.id) : '';
      c.members.forEach(function (m) { var s = byId(m.id); m.typed = s ? label(s) : ''; });
    });
    data.items.forEach(function (it) {
      it.use = true;
      it.committee = it.committee >= 0 ? 'n' + it.committee : '';
      it.date = it.date || data.today;
    });
  }
  // the same name in the same place is not made twice
  function alreadyThere() {
    var at = [];
    data.items.forEach(function (it, i) {
      var parent = it.parent >= 0 ? at[it.parent] : (under ? under.id : null);
      var have = parent === undefined ? null : data.there.filter(function (r) { return (r.parent_id || null) === parent && k(r.name) === k(it.name); })[0];
      at[i] = have ? have.id : undefined;
      it.there = !!have;
    });
  }

  function committeeCard(c, i) {
    var chief = c.members.filter(function (m) { return m.head && m.id; })[0];
    var missing = c.members.filter(function (m) { return !m.id; }).length;
    var targets = option('', 'Create new', c.target) + data.existing.map(function (g) { return option(g.id, 'Already have: ' + title(g), c.target); }).join('');
    var chips = '<span class="ci-chip">' + c.members.length + ' member(s)</span> ' + (missing ? '<span class="ci-chip a">' + missing + ' not in staff list</span> ' : '')
      + (c.target ? '<span class="ci-chip g">Existing</span>' : chief ? '<span class="ci-chip g">Chairman: ' + esc((byId(chief.id) || {}).name) + '</span>' : '<span class="ci-chip r">No chairman</span>');
    var out = '<div class="ci-card' + (c.use ? '' : ' off') + '"><div class="ci-row"><input type="checkbox" data-cuse="' + i + '"' + (c.use ? ' checked' : '') + ' aria-label="Include ' + esc(title(c)) + '"><b style="margin-right:auto;font-size:14px">' + esc(title(c)) + '</b><select data-ctarget="' + i + '" aria-label="Create or use existing" style="max-width:100%">' + targets + '</select></div>'
      + '<div class="ci-row" style="margin-top:6px">' + chips + '<button type="button" class="ci-b" data-copen="' + i + '" style="margin-left:auto">' + (open_[i] ? 'Hide' : 'Check members') + '</button></div>';
    if (open_[i]) {
      if (!c.target) out += '<div class="ci-row" style="margin-top:8px"><input data-cname="' + i + '" value="' + esc(c.name) + '" style="flex:1;min-width:200px" aria-label="Committee name"><input data-csub="' + i + '" value="' + esc(c.sub) + '" placeholder="Sub-committee (optional)" style="flex:1;min-width:160px" aria-label="Sub-committee"></div>';
      else out += '<label class="ci-row" style="margin-top:8px"><input type="checkbox" data-cadd="' + i + '"' + (c.add ? ' checked' : '') + '> Add the people from the file to it (nobody is removed)</label>';
      out += c.members.map(function (m, n) {
        return '<div class="ci-m ci-row"><div style="flex:1;min-width:140px"><b>' + esc(m.written || 'Added') + '</b>' + (m.designation ? '<div class="ci-muted">' + esc(m.designation) + '</div>' : '') + '</div>'
          + '<input class="ci-p" list="eiStaff" data-who="' + i + '" data-m="' + n + '" value="' + esc(m.typed) + '" placeholder="Pick from the staff list" style="flex:2;min-width:' + (phone() ? '100%' : '260px') + '">'
          + (!m.id ? '<span class="ci-chip r">left out</span>' : m.check ? '<span class="ci-chip a">please check</span>' : '')
          + (c.target ? '' : '<label class="ci-row"><input type="radio" name="eiHead' + i + '" data-chead="' + i + '" data-m="' + n + '"' + (m.head ? ' checked' : '') + (m.id ? '' : ' disabled') + '> Chairman</label>') + '</div>';
      }).join('') + '<button type="button" class="ci-b" data-cmore="' + i + '">+ Add a person</button>';
    }
    return out + '</div>';
  }

  function itemRow(it, i) {
    var from = data.committees.map(function (c, n) { return c.use ? option('n' + n, title(c), it.committee) : ''; }).join('');
    var used = data.committees.map(function (c) { return String(c.target); });
    var others = data.existing.filter(function (g) { return used.indexOf(String(g.id)) < 0; }).map(function (g) { return option('e' + g.id, title(g), it.committee); }).join('');
    var missing = !it.committee || (it.committee[0] === 'n' && !data.committees[Number(it.committee.slice(1))].use);
    return '<div class="ci-card' + (it.use ? '' : ' off') + '" style="margin-left:' + Math.min(it.depth * (phone() ? 12 : 32), 96) + 'px;margin-bottom:6px;border-left:4px solid ' + (it.kind === 'competition' ? '#4338ca' : '#94a3b8') + '">'
      + '<div class="ci-row" style="flex-wrap:nowrap"><input type="checkbox" data-iuse="' + i + '"' + (it.use ? ' checked' : '') + ' aria-label="Include ' + esc(it.name) + '"><input data-iname="' + i + '" value="' + esc(it.name) + '" aria-label="Name" style="flex:1;font-weight:800"></div>'
      + '<div class="ci-row" style="margin-top:6px"><select data-ikind="' + i + '" aria-label="Type">' + option('event', 'Event', it.kind) + option('competition', 'Competition', it.kind) + '</select>'
      + '<input type="date" data-idate="' + i + '" value="' + esc(it.date) + '" aria-label="Date" style="min-height:44px">'
      + '<select data-icom="' + i + '" aria-label="Committee" style="flex:1;min-width:160px">' + option('', 'Choose a committee…', it.committee) + (from ? '<optgroup label="In this file">' + from + '</optgroup>' : '') + (others ? '<optgroup label="Other committees">' + others + '</optgroup>' : '') + '</select>'
      + (it.there ? '<span class="ci-chip">Already there — kept as it is</span>' : '') + (it.use && missing ? '<span class="ci-chip r">Needs a committee</span>' : '') + '</div>'
      + (it.description ? '<div class="ci-muted" style="margin-top:4px">' + esc(it.description) + '</div>' : '') + '</div>';
  }

  function counts() {
    return { c: data.committees.filter(function (c) { return c.use && !c.target; }).length, i: data.items.filter(function (it) { return it.use && !it.there; }).length };
  }
  function paint() {
    var body = ui.body, top = body.scrollTop;
    alreadyThere();
    var loose = data.items.filter(function (it) { return it.use && !it.committee; }).length;
    var anyCom = data.committees.map(function (c, n) { return c.use ? option('n' + n, title(c), '') : ''; }).join('') + data.existing.map(function (g) { return option('e' + g.id, title(g), ''); }).join('');
    var events = data.items.filter(function (it) { return it.kind === 'event'; }).length;
    body.innerHTML = '<div class="ci-wrap"><div class="ci-card"><b>Found ' + data.committees.length + ' committee(s), ' + events + ' event(s) and ' + (data.items.length - events) + ' competition(s).</b>'
      + '<div class="ci-muted">' + (under ? 'They will be created inside “' + esc(under.name) + '”. ' : '') + 'Check them against your paper. Nothing is created until you press the button below.</div>'
      + (loose ? '<div class="ci-row" style="margin-top:8px"><span class="ci-chip r">' + loose + ' without a committee</span><select id="eiAll" style="flex:1;min-width:200px">' + option('', 'Give all of them to…', '') + anyCom + '</select></div>' : '') + '</div>'
      + '<h3 style="font-size:14px;margin:0 0 8px">Committees and sub-committees</h3>' + (data.committees.map(committeeCard).join('') || '<p class="ci-muted">None in the file.</p>')
      + '<h3 style="font-size:14px;margin:14px 0 8px">Events and competitions, in order</h3>' + (data.items.map(itemRow).join('') || '<p class="ci-muted">None in the file.</p>')
      + '<datalist id="eiStaff">' + data.staff.map(function (s) { return '<option value="' + esc(label(s)) + '">' + esc(s.designation) + '</option>'; }).join('') + '</datalist></div>';
    body.scrollTop = top;
    var n = counts();
    ui.foot.style.display = 'flex';
    ui.foot.innerHTML = '<button type="button" class="ci-b" id="eiAgain">Choose other files</button><button type="button" class="ci-b go" id="eiSave"' + (busy ? ' disabled' : '') + '>Create ' + n.c + ' committee(s) and ' + n.i + ' event/competition(s)</button>';
    el('eiAgain').onclick = function () { if (window.confirm('Throw away this result?')) { data = null; ui.again(); } };
    el('eiSave').onclick = save;
  }
  // unticking an item unticks what is inside it; ticking one ticks what it is inside
  function tick(i, on) {
    data.items[i].use = on;
    if (on) for (var p = data.items[i].parent; p >= 0; p = data.items[p].parent) data.items[p].use = true;
    else data.items.forEach(function (it, n) { if (it.parent >= 0 && !data.items[it.parent].use && n > i) it.use = false; });
  }
  function change(e) {
    var t = e.target, n = function (a) { return Number(t.getAttribute(a)); };
    if (!data) return;
    if (t.id === 'eiAll') { data.items.forEach(function (it) { if (!it.committee) it.committee = t.value; }); }
    else if (t.hasAttribute('data-cuse')) data.committees[n('data-cuse')].use = t.checked;
    else if (t.hasAttribute('data-ctarget')) data.committees[n('data-ctarget')].target = t.value;
    else if (t.hasAttribute('data-cadd')) data.committees[n('data-cadd')].add = t.checked;
    else if (t.hasAttribute('data-cname')) data.committees[n('data-cname')].name = t.value.trim();
    else if (t.hasAttribute('data-csub')) data.committees[n('data-csub')].sub = t.value.trim();
    else if (t.hasAttribute('data-chead')) data.committees[n('data-chead')].members.forEach(function (m, x) { m.head = x === n('data-m'); });
    else if (t.hasAttribute('data-who')) {
      var m = data.committees[n('data-who')].members[n('data-m')], hit = /\(([^()]*)\)\s*$/.exec(t.value.trim()), s = hit && byId(hit[1]);
      m.id = s ? s.id : ''; m.typed = s ? label(s) : t.value; m.check = false;
      if (!m.id) m.head = false;
      if (!s && t.value.trim()) toast('Pick the person from the list', 'error');
    } else if (t.hasAttribute('data-iuse')) tick(n('data-iuse'), t.checked);
    else if (t.hasAttribute('data-iname')) data.items[n('data-iname')].name = t.value.trim();
    else if (t.hasAttribute('data-ikind')) data.items[n('data-ikind')].kind = t.value;
    else if (t.hasAttribute('data-idate')) data.items[n('data-idate')].date = t.value;
    else if (t.hasAttribute('data-icom')) data.items[n('data-icom')].committee = t.value;
    else return;
    paint();
  }
  function click(e) {
    var o = e.target.closest('[data-copen]'), a = e.target.closest('[data-cmore]');
    if (!data) return;
    if (o) { var i = o.getAttribute('data-copen'); open_[i] = !open_[i]; paint(); }
    else if (a) { data.committees[Number(a.getAttribute('data-cmore'))].members.push({ written: '', id: '', typed: '', check: false, head: false }); paint(); }
  }

  function save() {
    var committees = data.committees.map(function (c) {
      var head = c.members.filter(function (m) { return m.head && m.id; })[0];
      return { use: c.use, target: c.target, add: c.add, name: c.name, sub: c.sub, description: c.description, head: head ? head.id : '', members: c.members.map(function (m) { return m.id; }).filter(Boolean) };
    });
    var items = data.items.map(function (it) { return { use: it.use, parent: it.parent, committee: it.committee, kind: it.kind, name: it.name, date: it.date, description: it.description, points: it.points }; });
    var n = counts(), left = 0;
    data.committees.forEach(function (c) { if (c.use) c.members.forEach(function (m) { if (!m.id) left += 1; }); });
    if (!window.confirm('Create ' + n.c + ' committee(s) and ' + n.i + ' event/competition(s)?' + (left ? '\n\n' + left + ' person(s) not matched to staff will be left out.' : ''))) return;
    busy = true; el('eiSave').disabled = true;
    api({ action: 'save', parent_id: under && under.id, committees: committees, items: items }).then(function (j) {
      busy = false; data = null;
      toast(j.committees + ' committee(s) and ' + j.items + ' event/competition(s) created' + (j.already ? ', ' + j.already + ' were already there' : ''));
      ui.close();
      if (after) after();
      if (window.ccpcReloadCommittees) window.ccpcReloadCommittees();
    }).catch(function (e) { busy = false; toast(e.message, 'error'); if (el('eiSave')) el('eiSave').disabled = false; });
  }

  window.CCPC_EVENTIMPORT = {
    open: function (parent, done) {
      under = parent; after = done; data = null; busy = false;
      window.CCPC_COMMIMPORT.open({
        title: 'Events from PDF / photo',
        ask: 'Choose the event programme: a PDF, or photos of the pages.',
        read: function (files) { return api({ action: 'read', files: files }); },
        show: function (j, parts) {
          ui = parts;
          // once for each opened page, however often the files are read again
          if (!ui.page.eiBound) { ui.page.eiBound = true; ui.page.addEventListener('change', change); ui.page.addEventListener('click', click); }
          prepare(j); paint();
        }
      });
    }
  };
})();
