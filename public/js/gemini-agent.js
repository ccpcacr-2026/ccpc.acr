/* Gemini assistant inside the portal: for the Super Admin and the people they choose.
   Anything that would change something comes back as a card, and happens only on Confirm. */
(function () {
  'use strict';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var fmt = function (t) { return esc(t).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/`([^`\n]+)`/g, '<code>$1</code>'); };
  var who = '', isSuper = false, btn, win, chat = [], files = [], busy = false, people = null;

  function call(body) {
    return fetch('/api/gemini-agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { throw new Error('Server error (' + r.status + ').'); }); })
      .then(function (d) { if (d.result !== 'success') throw new Error(d.message || d.error || 'Something went wrong.'); return d; });
  }

  var css = '#gm-btn{position:fixed;right:1rem;bottom:5.5rem;z-index:9997;width:48px;height:48px;border-radius:50%;border:0;cursor:pointer;color:#fff;font-size:22px;background:linear-gradient(135deg,#0f766e,#1d4ed8);box-shadow:0 10px 26px rgba(29,78,216,.4)}'
    + '#gm-win{position:fixed;right:1rem;bottom:5.5rem;z-index:10001;width:420px;max-width:calc(100vw - 2rem);height:min(640px,calc(100dvh - 7rem));background:#fff;border:1px solid #e2e8f0;border-radius:18px;box-shadow:0 24px 70px rgba(15,23,42,.3);display:none;flex-direction:column;overflow:hidden;color:#0f172a}'
    + '#gm-win.open{display:flex}#gm-win header{display:flex;align-items:center;gap:.5rem;padding:.7rem .8rem;background:linear-gradient(135deg,#115e59,#1e40af);color:#fff}#gm-win header b{flex:1;font-size:14px}'
    + '#gm-win header button{border:0;border-radius:9px;background:rgba(255,255,255,.18);color:#fff;font-weight:800;font-size:12px!important;min-height:34px;padding:0 .7rem;cursor:pointer}'
    + '#gm-body{flex:1;overflow-y:auto;padding:.8rem;background:#f8fafc;display:flex;flex-direction:column;gap:.55rem}'
    + '.gm-m{max-width:90%;padding:.55rem .75rem;border-radius:14px;font-size:13.5px;line-height:1.5;white-space:pre-wrap;word-break:break-word;flex:none}'
    + '.gm-m.user{align-self:flex-end;background:#1d4ed8;color:#fff}.gm-m.model{align-self:flex-start;background:#fff;border:1px solid #e2e8f0}.gm-m.err{align-self:flex-start;background:#fef2f2;border:1px solid #fecaca;color:#b91c1c}'
    + '.gm-card{background:#fff;border:1px solid #99f6e4;border-radius:14px;padding:.65rem .75rem;font-size:13px;flex:none}.gm-card h5{margin:0 0 .35rem;font-size:12.5px;color:#115e59}'
    + '.gm-card dl{display:grid;grid-template-columns:auto 1fr;gap:.15rem .6rem;margin:0}.gm-card dt{color:#64748b;text-transform:capitalize}.gm-card dd{margin:0;white-space:pre-wrap;word-break:break-word;font-weight:600}'
    + '.gm-card.bad{border:2px solid #dc2626}.gm-card.bad h5{color:#b91c1c}.gm-card.bad button.go{background:#dc2626}.gm-card button:disabled{opacity:.45}.gm-sure{display:flex;align-items:center;gap:.4rem;min-height:38px;font-weight:700;width:100%}.gm-sure input{width:20px;height:20px}.gm-row{flex-wrap:wrap}'
    + '.gm-row{display:flex;gap:.45rem;margin-top:.55rem;align-items:center}.gm-card button{border:0;border-radius:9px;min-height:38px;padding:0 .9rem;font-weight:800;cursor:pointer;background:#f1f5f9;color:#475569}.gm-card button.go{background:#0f766e;color:#fff}'
    + '#gm-foot{border-top:1px solid #e2e8f0;padding:.55rem;background:#fff}#gm-files{font-size:12px;color:#475569;margin-bottom:.3rem}#gm-files span{cursor:pointer;color:#b91c1c;font-weight:800;margin-left:.4rem}'
    + '#gm-line{display:flex;gap:.4rem;align-items:flex-end}#gm-in{flex:1;resize:none;border:1px solid #cbd5e1;border-radius:12px;padding:.55rem .7rem;font-size:14px;max-height:120px;font-family:inherit;background:#f8fafc;color:#0f172a}'
    + '#gm-line button{width:42px;height:42px;flex:none;border-radius:12px;border:0;cursor:pointer;background:#f1f5f9;font-size:18px}#gm-send{background:#1d4ed8!important;color:#fff}'
    + '.gm-p{display:flex;gap:.6rem;align-items:center;padding:.5rem .6rem;background:#fff;border:1px solid #e2e8f0;border-radius:11px;font-size:13px;flex:none}.gm-p div{flex:1;min-width:0}.gm-p small{display:block;color:#64748b}.gm-p input{width:20px;height:20px}'
    + '#gm-q{border:1px solid #cbd5e1;border-radius:11px;padding:.55rem .7rem;font-size:14px;flex:none}'
    + '@media (max-width:767px){#gm-win{right:0;top:0;bottom:0;width:100%;max-width:none;height:100dvh;border-radius:0;border:0}#gm-btn{bottom:4.6rem;right:.9rem;width:44px;height:44px}#gm-in,#gm-q{font-size:16px}}';

  function render() {
    var box = win.querySelector('#gm-body'), foot = win.querySelector('#gm-foot');
    foot.style.display = people ? 'none' : '';
    win.querySelector('#gm-people').textContent = people ? 'Back' : 'Who can use';
    if (people) return renderPeople(box);
    var h = chat.length ? '' : '<div class="gm-m model">Ask me about staff, students, classes, routine, committees, the calendar or events, or ask me to prepare something. I can also read a PDF or photo you attach. ' + (isSuper ? 'I can do nearly everything you can do in the portal, except passwords, keys and database restores. ' : '') + 'Nothing changes until you press Confirm.</div>';
    chat.forEach(function (m, i) {
      if (m.hidden) return;
      if (m.card) {
        h += '<div class="gm-card' + (m.card.danger ? ' bad' : '') + '"><h5>' + esc(m.card.title) + '</h5><dl>' + m.card.rows.map(function (r) { return '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('') + '</dl><div class="gm-row">'
          + (m.state === 'done' ? '<b style="color:#15803d">✓ Done</b>' : m.state === 'no' ? '<span style="color:#64748b">Cancelled</span>' : m.state === 'busy' ? 'Working…'
            : (m.error ? '<span style="color:#b91c1c">' + esc(m.error) + '</span>' : (m.card.danger ? '<label class="gm-sure"><input type="checkbox" data-sure="' + i + '"' + (m.sure ? ' checked' : '') + '> I have checked this</label>' : '') + '<button class="go" data-yes="' + i + '"' + (m.card.danger && !m.sure ? ' disabled' : '') + '>Confirm</button><button data-no="' + i + '">Cancel</button>')) + '</div></div>';
      } else h += '<div class="gm-m ' + m.role + '">' + fmt(m.text) + '</div>';
    });
    if (busy) h += '<div class="gm-m model">Thinking…</div>';
    box.innerHTML = h;
    box.scrollTop = box.scrollHeight;
    box.querySelectorAll('[data-yes]').forEach(function (b) { b.onclick = function () { confirmCard(chat[b.dataset.yes]); }; });
    box.querySelectorAll('[data-sure]').forEach(function (b) { b.onchange = function () { chat[b.dataset.sure].sure = b.checked; box.querySelector('[data-yes="' + b.dataset.sure + '"]').disabled = !b.checked; }; });
    box.querySelectorAll('[data-no]').forEach(function (b) { b.onclick = function () { chat[b.dataset.no].state = 'no'; render(); }; });
    win.querySelector('#gm-files').innerHTML = files.map(function (f, i) { return '📎 ' + esc(f.name) + '<span data-drop="' + i + '">✕</span> '; }).join('');
    win.querySelectorAll('[data-drop]').forEach(function (s) { s.onclick = function () { files.splice(s.dataset.drop, 1); render(); }; });
    win.querySelector('#gm-send').disabled = busy;
  }

  function renderPeople(box) {
    box.innerHTML = '<input id="gm-q" placeholder="Search a name or designation"><div style="font-size:12px;color:#64748b">Ticked people can use Gemini here. It does only what their own account already allows.</div><div id="gm-list" style="display:flex;flex-direction:column;gap:.4rem"></div>';
    var q = box.querySelector('#gm-q'), out = box.querySelector('#gm-list');
    function fill() {
      var words = q.value.toLowerCase().split(/\s+/);
      var rows = people.filter(function (p) { var t = (p.name + ' ' + p.designation).toLowerCase(); return words.every(function (w) { return t.indexOf(w) >= 0; }); });
      rows.sort(function (a, b) { return (b.allowed - a.allowed) || a.name.localeCompare(b.name); });
      out.innerHTML = rows.slice(0, 80).map(function (p) { return '<label class="gm-p"><div>' + esc(p.name) + '<small>' + esc(p.designation) + '</small></div><input type="checkbox" data-id="' + esc(p.id) + '"' + (p.allowed ? ' checked' : '') + '></label>'; }).join('')
        + (rows.length > 80 ? '<small>Search to see more.</small>' : '');
      out.querySelectorAll('input').forEach(function (c) {
        c.onchange = function () {
          var p = people.filter(function (x) { return x.id === c.dataset.id; })[0];
          c.disabled = true;
          call({ action: 'allow', id: p.id, on: c.checked }).then(function () { p.allowed = c.checked; c.disabled = false; }, function (e) { c.checked = p.allowed; c.disabled = false; alert(e.message); });
        };
      });
    }
    q.oninput = fill;
    fill();
  }

  function confirmCard(m) {
    m.state = 'busy'; render();
    call({ action: 'confirm', token: m.card.token, sure: !!m.sure }).then(function (d) {
      m.state = 'done'; chat.push({ role: 'user', text: '(I confirmed: ' + m.card.title + '. It is done.' + (d.note ? ' The portal answered: ' + d.note : '') + ')', hidden: true });
    }, function (e) { m.state = ''; m.error = e.message; }).then(render);
  }

  function send() {
    var input = win.querySelector('#gm-in'), text = input.value.trim();
    if (busy || (!text && !files.length)) return;
    var attached = files, mine = who;
    chat.push({ role: 'user', text: text || 'Read the attached file.' });
    input.value = ''; input.style.height = 'auto'; files = []; busy = true; render();
    var history = chat.filter(function (m) { return m.role === 'user' || m.role === 'model'; }).map(function (m) { return { role: m.role, text: m.said || m.text }; });
    call({ action: 'ask', history: history, files: attached.map(function (f) { return { type: f.type, data: f.data }; }) }).then(function (d) {
      if (mine !== who) return;
      chat.push({ role: 'model', text: d.text, said: d.said });
      d.proposals.forEach(function (p) { chat.push({ card: p }); });
    }, function (e) {
      if (mine !== who) return;
      chat.push({ role: 'err', text: e.message }); files = attached;
    }).then(function () { busy = false; render(); });
  }

  function attach(picked) {
    window.CCPC_ATTACH.add(files, picked).then(function (problem) { if (problem) chat.push({ role: 'err', text: problem }); render(); });
  }

  function build() {
    if (!document.getElementById('gm-css')) { var s = document.createElement('style'); s.id = 'gm-css'; s.textContent = css; document.head.appendChild(s); }
    btn = document.createElement('button'); btn.id = 'gm-btn'; btn.title = 'Gemini assistant'; btn.setAttribute('aria-label', 'Open Gemini assistant'); btn.textContent = '✨';
    win = document.createElement('div'); win.id = 'gm-win'; win.setAttribute('role', 'dialog'); win.setAttribute('aria-label', 'Gemini assistant');
    win.innerHTML = '<header><b>✨ Gemini</b><button id="gm-people" type="button"></button><button id="gm-new" type="button">New</button><button id="gm-x" type="button" aria-label="Close">✕</button></header>'
      + '<div id="gm-body"></div><div id="gm-foot"><div id="gm-files"></div><div id="gm-line"><input id="gm-file" type="file" multiple hidden><input id="gm-cam" type="file" accept="image/*" capture="environment" hidden>'
      + '<button id="gm-clip" type="button" aria-label="Attach a photo or file" title="Attach a photo or file">📎</button><button id="gm-snap" type="button" aria-label="Take a photo" title="Take a photo">📷</button><textarea id="gm-in" rows="1" placeholder="Ask or tell Gemini…"></textarea><button id="gm-send" type="button" aria-label="Send">➤</button></div></div>';
    document.body.appendChild(btn); document.body.appendChild(win);
    var input = win.querySelector('#gm-in');
    btn.onclick = function () { win.classList.add('open'); btn.style.display = 'none'; render(); };
    win.querySelector('#gm-x').onclick = function () { win.classList.remove('open'); btn.style.display = ''; };
    win.querySelector('#gm-new').onclick = function () { chat = []; files = []; people = null; render(); };
    var pb = win.querySelector('#gm-people');
    pb.hidden = !isSuper;
    pb.onclick = function () {
      if (people) { people = null; return render(); }
      call({ action: 'people' }).then(function (d) { people = d.people; render(); }, function (e) { alert(e.message); });
    };
    win.querySelector('#gm-send').onclick = send;
    win.querySelector('#gm-clip').onclick = function () { win.querySelector('#gm-file').click(); };
    win.querySelector('#gm-file').accept = window.CCPC_ATTACH.accept;
    win.querySelector('#gm-snap').onclick = function () { win.querySelector('#gm-cam').click(); };
    ['#gm-file', '#gm-cam'].forEach(function (id) { win.querySelector(id).onchange = function (e) { attach(e.target.files); e.target.value = ''; }; });
    input.onpaste = function (e) { if (e.clipboardData && e.clipboardData.files.length) { e.preventDefault(); attach(e.clipboardData.files); } };
    input.oninput = function () { input.style.height = 'auto'; input.style.height = Math.min(120, input.scrollHeight) + 'px'; };
    input.onkeydown = function (e) { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 767) { e.preventDefault(); send(); } };
  }

  // Follow who is signed in: show, hide and forget the chat as that changes.
  function watch() {
    var u = window.APP_USER && window.APP_USER.user_id ? String(window.APP_USER.user_id) : '';
    if (u === who) return;
    who = u; chat = []; files = []; people = null; busy = false;
    if (btn) { btn.remove(); win.remove(); btn = win = null; }
    if (!u) return;
    call({ action: 'me' }).then(function (d) { if (who === u && d.allowed && !btn) { isSuper = d.super; build(); } }, function () { who = ''; });
  }
  setInterval(watch, 3000);
})();
