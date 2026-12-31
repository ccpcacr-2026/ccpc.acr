/* Administration → Committees: read a committee list from a PDF or photos, check it, then save (Super Admin only).
 * Desktop shows a member table, a phone shows cards. */
(function () {
  'use strict';
  if (window.CCPC_COMMIMPORT) return;
  var found = null, staff = [], existing = [], busy = false, pages = [], other = null;
  var el = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var phone = function () { return window.innerWidth < 768; };
  var toast = function (t, kind) { if (window.showToast) window.showToast(t, kind); else window.alert(t); };
  var k = function (v) { return String(v || '').toLowerCase().replace(/[.,'’()\-–—]/g, ' ').replace(/\s+/g, ' ').trim(); };

  function api(body) {
    return fetch('/api/committee-import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { throw new Error('The server did not answer (' + r.status + ').'); }); })
      .then(function (j) { if (j.result !== 'success') throw new Error(j.message || j.error || 'Something went wrong.'); return j; });
  }

  function css() {
    if (el('ciCss')) return;
    var s = document.createElement('style'); s.id = 'ciCss';
    s.textContent = '#ciPage *{box-sizing:border-box}#ciPage{position:fixed;inset:0;z-index:80;background:#f1f5f9;display:flex;flex-direction:column;font-size:13px;color:#0f172a}'
      + '#ciPage header{display:flex;gap:8px;align-items:center;padding:10px 14px;background:#4338ca;color:#fff}#ciPage header h2{font-size:15px;font-weight:900;margin:0 auto 0 0}'
      + '#ciPage select,#ciPage input[type=text],#ciPage input:not([type]){border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;background:#fff;color:#0f172a;font:inherit;min-height:44px;max-width:100%;min-width:0}'
      + '#ciPage input[type=checkbox],#ciPage input[type=radio]{width:20px;height:20px}'
      + '.ci-b{border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:10px;padding:8px 14px;font-weight:800;min-height:44px;cursor:pointer}.ci-b.go{background:#4338ca;border-color:#4338ca;color:#fff}.ci-b.warn{color:#b91c1c;border-color:#b91c1c}.ci-b:disabled{opacity:.5}'
      + '#ciBody{flex:1;overflow:auto;padding:14px}.ci-wrap{max-width:900px;margin:0 auto}.ci-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px;margin-bottom:12px}.ci-card.off{opacity:.55}'
      + '.ci-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.ci-muted{color:#64748b;font-weight:700}.ci-chip{display:inline-block;border-radius:999px;padding:2px 9px;font-size:11px;font-weight:800;background:#e2e8f0}.ci-chip.a{background:#fef3c7;color:#92400e}.ci-chip.r{background:#fee2e2;color:#991b1b}.ci-chip.g{background:#dcfce7;color:#166534}'
      + '.ci-t{width:100%;border-collapse:collapse;margin-top:8px}.ci-t th{text-align:left;font-size:11px;color:#64748b;padding:4px 6px}.ci-t td{border-top:1px solid #e2e8f0;padding:5px 6px}.ci-t input.ci-p{width:100%}'
      + '.ci-pages{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;margin-top:10px}.ci-tile{border:1px solid #e2e8f0;border-radius:12px;padding:6px}'
      + '.ci-tile img,.ci-pdf{width:100%;height:170px;object-fit:contain;background:#f1f5f9;border-radius:8px;margin-bottom:6px;cursor:zoom-in}.ci-pdf{display:flex;flex-direction:column;align-items:center;justify-content:center;font-weight:900;cursor:default;overflow:hidden;text-align:center}'
      + '.ci-zoom{position:fixed;inset:0;z-index:95;background:rgba(15,23,42,.93);color:#fff;overflow:auto;padding:12px;text-align:center}.ci-zoom img{max-width:100%;margin-top:8px}'
      + '.ci-cam{position:fixed;inset:0;z-index:96;background:#000;color:#fff;display:flex;flex-direction:column;gap:8px;padding:10px;text-align:center;font-weight:800}.ci-cam video{flex:1;min-height:0;width:100%;object-fit:contain}'
      + '.ci-m{border-top:1px solid #e2e8f0;padding:8px 0}.ci-m input.ci-p{width:100%;margin:4px 0}'
      + '#ciFoot{padding:10px 14px;background:#fff;border-top:1px solid #e2e8f0;display:flex;gap:10px;align-items:center;justify-content:flex-end;flex-wrap:wrap}';
    document.head.appendChild(s);
  }

  var label = function (s) { return s.name + ' (' + s.id + ')'; };
  var byId = function (id) { return staff.filter(function (s) { return s.id === String(id); })[0]; };
  var shownName = function (id) { var s = byId(id); return s ? label(s) : id; };
  var oldOf = function (c) { return existing.filter(function (g) { return String(g.id) === String(c.target); })[0]; };

  // The chosen files in page order. Photos show a preview; tap one to see it large.
  function pickScreen(message) {
    el('ciFoot').style.display = 'none';
    var tiles = pages.map(function (p, i) {
      var pic = p.url ? '<img src="' + p.url + '" alt="Page ' + (i + 1) + '" data-zoom="' + i + '">' : '<div class="ci-pdf">PDF<br><small>' + esc(p.file.name) + '</small></div>';
      var nums = pages.map(function (x, n) { return '<option value="' + n + '"' + (n === i ? ' selected' : '') + '>Page ' + (n + 1) + '</option>'; }).join('');
      return '<div class="ci-tile">' + pic + '<div class="ci-row" style="flex-wrap:nowrap;gap:4px"><select data-page="' + i + '" aria-label="Page number" style="flex:1">' + nums + '</select><button type="button" class="ci-b warn" data-unpick="' + i + '" aria-label="Remove page ' + (i + 1) + '">✕</button></div></div>';
    }).join('');
    el('ciBody').innerHTML = '<div class="ci-wrap"><div class="ci-card"><p style="margin:0 0 8px"><b>' + (other ? other.ask : 'Choose the committee list: a PDF, or photos of the pages.') + '</b></p>'
      + '<label class="ci-b" style="display:inline-flex;align-items:center">' + (pages.length ? '+ Add files' : 'Choose files') + '<input type="file" id="ciFiles" accept="application/pdf,image/*" multiple style="display:none"></label> '
      + '<button type="button" class="ci-b" id="ciCam">📷 Take photos</button><input type="file" id="ciShot" accept="image/*" capture="environment" style="display:none">'
      + (pages.length ? '<div class="ci-pages">' + tiles + '</div>' + (pages.length > 1 ? '<p class="ci-muted">Check the order. Change a page number to move that page.</p>' : '') : '')
      + '<p class="ci-muted" style="margin:10px 0">The files, and the staff names (English and Bangla) and designations, are sent to Google Gemini to be read. Nothing is saved until you check the result and press Save.</p>'
      + (message ? '<p class="ci-chip r" style="white-space:normal">' + esc(message) + '</p>' : '')
      + '<div><button type="button" class="ci-b go" id="ciRead"' + (pages.length ? '' : ' disabled') + '>' + (other ? 'Read it' : 'Read the list') + '</button></div></div></div>';
    el('ciRead').onclick = read;
    el('ciCam').onclick = camera;
    el('ciShot').onchange = function () { if (this.files[0]) addPage(this.files[0]); pickScreen(); };
    el('ciFiles').onchange = function () {
      var more = [].slice.call(this.files || []).map(function (f) { return { file: f, url: f.type === 'application/pdf' ? '' : URL.createObjectURL(f) }; });
      // camera and scanner names usually run in page order
      more.sort(function (x, y) { return x.file.name.localeCompare(y.file.name, undefined, { numeric: true }); });
      pages = pages.concat(more);
      if (pages.length > 12) { dropPages(pages.splice(12)); toast('At most 12 files at a time', 'error'); }
      pickScreen();
    };
  }
  function addPage(file) {
    if (pages.length >= 12) { toast('At most 12 pages at a time', 'error'); return false; }
    pages.push({ file: file, url: URL.createObjectURL(file) });
    return true;
  }
  // Pages photographed one after another; each shot becomes the next page number.
  var stream = null;
  function stopCamera() {
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
    var o = el('ciCamera'); if (o) o.remove();
  }
  function camera() {
    var fallback = function () { el('ciShot').click(); };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { fallback(); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1920 } }, audio: false }).then(function (s) {
      if (!el('ciPage')) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stopCamera(); stream = s;
      var o = document.createElement('div'); o.id = 'ciCamera'; o.className = 'ci-cam';
      o.innerHTML = '<div id="ciShotInfo" aria-live="polite"></div><video autoplay playsinline muted></video><div class="ci-row" style="justify-content:center"><button type="button" class="ci-b go" id="ciSnap">📷 Capture</button><button type="button" class="ci-b" id="ciUndo">Retake last</button><button type="button" class="ci-b" id="ciDone">Done</button></div>';
      el('ciPage').appendChild(o);
      var v = o.querySelector('video'), shots = 0, info = function () { el('ciShotInfo').textContent = 'Next: page ' + (pages.length + 1) + (shots ? ' · ' + shots + ' taken' : ''); el('ciUndo').disabled = !shots; };
      v.srcObject = s; info();
      el('ciSnap').onclick = function () {
        if (!v.videoWidth) return;
        var f = Math.min(1, 2000 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas');
        c.width = Math.round(v.videoWidth * f); c.height = Math.round(v.videoHeight * f);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        el('ciSnap').disabled = true;
        c.toBlob(function (b) {
          if (!el('ciCamera')) return;
          el('ciSnap').disabled = false;
          if (b && addPage(new File([b], 'camera-' + (pages.length + 1) + '.jpg', { type: 'image/jpeg' }))) { shots += 1; info(); v.style.opacity = '.2'; setTimeout(function () { v.style.opacity = '1'; }, 150); }
        }, 'image/jpeg', 0.9);
      };
      el('ciUndo').onclick = function () { if (shots) { dropPages(pages.splice(pages.length - 1)); shots -= 1; info(); } };
      el('ciDone').onclick = function () { stopCamera(); pickScreen(); };
    }).catch(function () { toast('Could not open the camera here', 'error'); fallback(); });
  }
  function dropPages(list) { list.forEach(function (p) { if (p.url) URL.revokeObjectURL(p.url); }); }
  function zoom(i) {
    var o = document.createElement('div'); o.className = 'ci-zoom';
    o.innerHTML = '<b>Page ' + (i + 1) + ' — tap to close</b><img src="' + pages[i].url + '" alt="Page ' + (i + 1) + '">';
    o.onclick = function () { o.remove(); };
    el('ciPage').appendChild(o);
  }

  // Photos are made smaller before sending; a PDF goes as it is.
  function packed(file) {
    return new Promise(function (ok, no) {
      var bad = function () { no(new Error('Could not open ' + file.name + '. Use JPG, PNG or PDF.')); };
      var asData = function (blob, type) {
        var r = new FileReader();
        r.onload = function () { ok({ type: type, data: String(r.result).split(',')[1] || '' }); };
        r.onerror = bad;
        r.readAsDataURL(blob);
      };
      if (file.type === 'application/pdf') return asData(file, 'application/pdf');
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var f = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * f); c.height = Math.round(img.height * f);
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { if (b) asData(b, 'image/jpeg'); else bad(); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); bad(); };
      img.src = url;
    });
  }

  function read() {
    var files = pages.map(function (p) { return p.file; });
    if (!files.length) { toast('Choose a PDF or photos first', 'error'); return; }
    el('ciBody').innerHTML = '<div class="ci-wrap"><div class="ci-card" style="text-align:center;padding:40px"><b>Gemini is reading…</b><p class="ci-muted">This can take a minute or two.</p></div></div>';
    Promise.all(files.map(packed)).then(function (list) {
      if (list.reduce(function (n, f) { return n + f.data.length * 3 / 4; }, 0) > 7 * 1024 * 1024) throw new Error('The files are too big together (7 MB at most). Send fewer pages.');
      return other ? other.read(list) : api({ action: 'read', files: list });
    }).then(function (j) {
      if (!el('ciPage')) return;
      if (other) { found = true; other.show(j, { body: el('ciBody'), foot: el('ciFoot'), page: el('ciPage'), close: close, again: function () { found = null; pickScreen(); } }); return; }
      staff = j.staff; existing = j.existing;
      found = j.found.map(function (c) {
        var old = existing.filter(function (g) { return k(g.name) === k(c.name) && k(g.sub) === k(c.sub); })[0];
        c.use = true; c.target = old ? String(old.id) : ''; c.mode = 'add';
        c.members.forEach(function (m) { m.typed = m.id ? shownName(m.id) : ''; });
        return c;
      });
      review();
    }).catch(function (e) { if (el('ciPage')) pickScreen(e.message); });
  }

  var post = function (m) { var s = byId(m.id); return s && s.designation ? '<div class="ci-muted">' + esc(s.designation) + '</div>' : ''; };
  var asWritten = function (m) { return esc(m.written || 'Added') + (m.english && k(m.english) !== k(m.written) ? '<div>' + esc(m.english) + '</div>' : '') + (m.designation ? '<div class="ci-muted">' + esc(m.designation) + '</div>' : ''); };
  var note = function (m) { return !m.id ? '<span class="ci-chip r">Not in staff list — will be left out</span>' : m.check ? '<span class="ci-chip a">Please check</span>' : '<span class="ci-chip g">Matched</span>'; };
  function memberRows(c, i) {
    var input = function (m, n) { return '<input class="ci-p" list="ciStaff" data-c="' + i + '" data-m="' + n + '" value="' + esc(m.typed) + '" placeholder="Pick from the staff list" aria-label="Staff for ' + esc(m.written) + '">'; };
    var head = function (m, n) { return '<input type="radio" name="ciHead' + i + '" data-head="' + i + '" data-m="' + n + '"' + (m.head ? ' checked' : '') + (m.id ? '' : ' disabled') + '>'; };
    var drop = function (n) { return '<button type="button" class="ci-b warn" data-drop="' + i + '" data-m="' + n + '" aria-label="Remove">✕</button>'; };
    if (phone()) return c.members.map(function (m, n) {
      return '<div class="ci-m"><div class="ci-row"><b style="margin-right:auto">' + asWritten(m) + '</b>' + drop(n) + '</div>' + input(m, n) + post(m)
        + '<div class="ci-row">' + note(m) + '<label class="ci-row" style="margin-left:auto">' + head(m, n) + ' Chairman</label></div></div>';
    }).join('');
    return '<table class="ci-t"><thead><tr><th>Chairman</th><th>As written</th><th style="width:42%">Staff</th><th></th><th></th></tr></thead><tbody>' + c.members.map(function (m, n) {
      return '<tr><td>' + head(m, n) + '</td><td>' + asWritten(m) + '</td><td>' + input(m, n) + post(m) + '</td><td>' + note(m) + '</td><td>' + drop(n) + '</td></tr>';
    }).join('') + '</tbody></table>';
  }

  function card(c, i) {
    var old = oldOf(c);
    var targets = '<option value="">Create a new committee</option>' + existing.map(function (g) { return '<option value="' + g.id + '"' + (String(g.id) === c.target ? ' selected' : '') + '>Update: ' + esc(g.name + (g.sub ? ' · ' + g.sub : '')) + '</option>'; }).join('');
    var out = '<div class="ci-card' + (c.use ? '' : ' off') + '"><div class="ci-row"><label class="ci-row" style="margin-right:auto"><input type="checkbox" data-use="' + i + '"' + (c.use ? ' checked' : '') + '><b style="font-size:14px">' + esc(c.name + (c.sub ? ' · ' + c.sub : '')) + '</b></label>'
      + '<select data-target="' + i + '" aria-label="Create or update">' + targets + '</select></div>';
    if (!old) out += '<div class="ci-row" style="margin-top:8px"><input data-text="name" data-c="' + i + '" value="' + esc(c.name) + '" style="flex:1;min-width:200px" aria-label="Committee name"><input data-text="sub" data-c="' + i + '" value="' + esc(c.sub) + '" placeholder="Sub-committee (optional)" style="flex:1;min-width:160px" aria-label="Sub-committee"></div>';
    else {
      var now = c.members.map(function (m) { return m.id; });
      var gone = old.members.filter(function (id) { return now.indexOf(id) < 0; });
      out += '<div class="ci-row" style="margin-top:8px"><select data-mode="' + i + '" aria-label="How to update"><option value="add">Add new people, keep the others</option><option value="replace"' + (c.mode === 'replace' ? ' selected' : '') + '>Make it exactly this list</option></select></div>'
        + (gone.length ? '<p class="ci-muted" style="margin:6px 0 0">' + (c.mode === 'replace' ? '<span class="ci-chip r">Will be removed</span> ' : 'Already there, not in the file (they stay): ') + esc(gone.map(shownName).join(', ')) + '</p>' : '');
    }
    if (!old || c.description) out += '<input data-text="description" data-c="' + i + '" value="' + esc(c.description) + '" placeholder="Description (optional)" style="width:100%;margin-top:8px" aria-label="Description">';
    var chief = c.members.filter(function (m) { return m.head && m.id; })[0];
    if (old && old.members[0] && chief && chief.id !== old.members[0]) out += '<p style="margin:6px 0 0"><span class="ci-chip a" style="white-space:normal">Chairman will change from ' + esc(shownName(old.members[0])) + ' to ' + esc(shownName(chief.id)) + '</span></p>';
    return out + memberRows(c, i) + '<div style="margin-top:8px"><button type="button" class="ci-b" data-add="' + i + '">+ Add a person</button></div></div>';
  }

  function review() {
    var body = el('ciBody'), top = body.scrollTop;
    body.innerHTML = '<div class="ci-wrap"><p class="ci-muted">' + found.length + ' committee(s) found. Check the names against your paper before saving.</p>' + found.map(card).join('')
      + '<datalist id="ciStaff">' + staff.map(function (s) { return '<option value="' + esc(label(s)) + '">' + esc(s.designation) + '</option>'; }).join('') + '</datalist></div>';
    body.scrollTop = top;
    el('ciFoot').style.display = 'flex';
    var n = found.filter(function (c) { return c.use; }).length;
    el('ciFoot').innerHTML = '<button type="button" class="ci-b" id="ciAgain">Choose other files</button><button type="button" class="ci-b go" id="ciSave"' + (n && !busy ? '' : ' disabled') + '>Save ' + n + ' committee(s)</button>';
    el('ciAgain').onclick = function () { if (window.confirm('Throw away this result?')) { found = null; pickScreen(); } };
    el('ciSave').onclick = save;
  }

  function save() {
    var items = found.filter(function (c) { return c.use; }).map(function (c) {
      var head = c.members.filter(function (m) { return m.head && m.id; })[0];
      return { id: c.target, mode: c.mode, name: c.name, sub: c.sub, description: c.description, date: c.date, head: head ? head.id : '', members: c.members.map(function (m) { return m.id; }).filter(Boolean) };
    });
    var left = 0;
    found.forEach(function (c) { if (c.use) c.members.forEach(function (m) { if (!m.id) left += 1; }); });
    if (!window.confirm('Save ' + items.length + ' committee(s)?' + (left ? '\n\n' + left + ' person(s) not matched to staff will be left out.' : ''))) return;
    busy = true; el('ciSave').disabled = true;
    api({ action: 'save', items: items }).then(function (j) {
      busy = false;
      toast(j.created + ' committee(s) created, ' + j.updated + ' updated');
      found = null; close();
      if (window.ccpcReloadCommittees) window.ccpcReloadCommittees();
    }).catch(function (e) { busy = false; toast(e.message, 'error'); if (el('ciSave')) el('ciSave').disabled = false; });
  }

  // `reader`: { title, ask, read(files) -> Promise, show(answer, parts) } for another kind of list.
  function open(reader) {
    css(); close(); found = null; busy = false; pages = []; other = reader || null;
    var p = document.createElement('div'); p.id = 'ciPage';
    p.innerHTML = '<header><h2>' + (other ? other.title : 'Committees from PDF / photo') + '</h2><button type="button" class="ci-b" id="ciClose">Close</button></header><div id="ciBody"></div><div id="ciFoot"></div>';
    document.body.appendChild(p);
    el('ciClose').onclick = function () { if (!found || window.confirm('Close without saving?')) close(); };
    p.addEventListener('change', function (e) {
      var t = e.target, at = function (a) { return found[Number(t.getAttribute(a))]; };
      if (t.hasAttribute('data-page')) { pages.splice(Number(t.value), 0, pages.splice(Number(t.getAttribute('data-page')), 1)[0]); pickScreen(); return; }
      if (!found || other) return;
      if (t.hasAttribute('data-use')) at('data-use').use = t.checked;
      else if (t.hasAttribute('data-target')) at('data-target').target = t.value;
      else if (t.hasAttribute('data-mode')) at('data-mode').mode = t.value;
      else if (t.hasAttribute('data-head')) { at('data-head').members.forEach(function (m, n) { m.head = n === Number(t.getAttribute('data-m')); }); }
      else if (t.hasAttribute('data-text')) at('data-c')[t.getAttribute('data-text')] = t.value.trim();
      else if (t.classList.contains('ci-p')) {
        var m = at('data-c').members[Number(t.getAttribute('data-m'))], hit = /\(([^()]*)\)\s*$/.exec(t.value.trim());
        var s = hit && byId(hit[1]);
        m.id = s ? s.id : ''; m.typed = s ? label(s) : t.value; m.check = false;
        if (!m.id) m.head = false;
        if (!s && t.value.trim()) toast('Pick the person from the list', 'error');
      } else return;
      review();
    });
    p.addEventListener('click', function (e) {
      var d = e.target.closest('[data-drop]'), a = e.target.closest('[data-add]');
      var z = e.target.closest('[data-zoom]'), u = e.target.closest('[data-unpick]');
      if (other && !z && !u) return;
      if (z) zoom(Number(z.getAttribute('data-zoom')));
      else if (u) { dropPages(pages.splice(Number(u.getAttribute('data-unpick')), 1)); pickScreen(); }
      else if (d) { found[Number(d.getAttribute('data-drop'))].members.splice(Number(d.getAttribute('data-m')), 1); review(); }
      else if (a) { found[Number(a.getAttribute('data-add'))].members.push({ written: '', id: '', typed: '', check: false, head: false }); review(); }
    });
    pickScreen();
  }
  function close() { stopCamera(); var p = el('ciPage'); if (p) p.remove(); dropPages(pages); pages = []; }
  window.CCPC_COMMIMPORT = { open: open };
})();
