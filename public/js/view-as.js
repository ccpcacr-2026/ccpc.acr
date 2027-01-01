// "View as a user" for Admins (staff portal).
//  * mount(el)  draws the picker + recent sessions inside Administration > View as user.
//  * take(res)  called right after sign-in: if this browser tab was told to view as
//               someone, returns that person's session (and starts the guard + banner).
// The tab keeps the choice in sessionStorage only, so other tabs, and the Admin's own
// saved sign-in, are never touched. Closing the tab ends it.
// While viewing, every save is blocked until the Admin presses "Switch to Edit".
// Plain script (not obfuscated); talks to /api/view-as.
(function () {
  'use strict';
  if (window.CCPCViewAs) return;

  const KEY = 'ccpc_viewas';
  const STUDENT_ORIGIN = 'https://ccpc.portal.getinstigen.com';
  let state = null;            // { admin_id, log_id, mode, name, session }
  let started = new Set();     // student sessions opened from this tab (log ids)

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get: () => { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (_) { return null; } },
    set: v => { try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch (_) { /* private mode */ } },
    clear: () => { try { sessionStorage.removeItem(KEY); } catch (_) { /* ignore */ } },
  };

  // The Admin's own id and password, as the portal already keeps them for auto sign-in.
  // They go to /api/view-as so the server can check the caller really is that Admin.
  function creds() {
    let id = '', pass = '';
    try { id = localStorage.getItem('ccpc_user_id') || ''; pass = localStorage.getItem('ccpc_pass') || ''; } catch (_) { /* ignore */ }
    return { admin_id: id, admin_password: pass };
  }
  const realFetch = window.fetch.bind(window);
  async function api(action, payload) {
    const res = await realFetch('/api/view-as', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ action }, creds(), payload || {})),
    });
    const j = await res.json().catch(() => null);
    if (!j || j.result !== 'success') throw new Error((j && j.message) || 'Could not reach the server.');
    return j;
  }

  // ── The view-only guard ──────────────────────────────────────────────────
  // Reads go through; anything that looks like a save is stopped until "Switch to Edit".
  // The portal names its actions like getX / loadX / listX for reads, so a request is a
  // read when its name starts with a reading word and has no writing word after it.
  const READ_FIRST = new Set('get load list search find fetch read view check is has count lookup resolve preview export download stats stat summary report calc compute me whoami status history overview options filters filter directory show query validate verify exists available details detail leaderboard ranks badges mine my today dashboard info suggest autocomplete totals total tally compare analyse analyze audit'.split(' '));
  const WRITE_WORD = new Set('save set update create delete remove add mark submit send post upload record insert import reset change approve reject assign toggle publish touch beat ping track award claim redeem finish log visit login register enroll apply confirm cancel archive restore trigger generate issue pay transfer clear purge mute edit write store put patch rename replace reply react vote notify invite grant revoke block unblock enable disable activate deactivate promote demote upgrade finalize finalise reopen recalc recalculate'.split(' '));
  const wordsOf = n => String(n || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9]+/g, ' ').trim().toLowerCase().split(' ').filter(Boolean);
  // Study Zone screens name their reads with a plain noun, which the word rule cannot tell from a save.
  const READ_EXACT = new Set(['cards', 'materials', 'paths', 'path_progress', 'pending_count', 'opened_material']);
  function isRead(name) {
    if (READ_EXACT.has(name)) return true;
    const w = wordsOf(name);
    if (!w.length || !READ_FIRST.has(w[0])) return false;
    return !w.slice(1).some(x => WRITE_WORD.has(x));
  }
  // Blocked in either mode: these would make the viewed person look active, earn them XP,
  // or use their AI allowance, which is never what an Admin checking an account means.
  const ALWAYS = /heartbeat|lastactive|visit|portal_visit/i;

  let msgTimer = 0;
  function flash(text) {
    const el = document.getElementById('vas-msg');
    if (!el) return;
    el.textContent = text;
    el.style.opacity = '1';
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => { el.style.opacity = '0'; }, 6000);
  }
  const deny = (msg, name) => {
    flash(msg);
    const body = { result: 'error', success: false, error: msg, message: msg, blocked: name || true };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  };

  function installGuard() {
    if (window.__vasGuard) return;
    window.__vasGuard = true;
    window.fetch = function (input, init) {
      try {
        if (!state) return realFetch(input, init);
        const url = typeof input === 'string' ? input : (input && input.url) || String(input);
        const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
        let path = url;
        try { const u = new URL(url, location.href); path = u.origin === location.origin ? u.pathname : u.href; } catch (_) { /* keep */ }
        const sameOrigin = path.charAt(0) === '/';
        if (path === '/api/view-as') return realFetch(input, init);
        // The Study Zone preview only reads and opens a view-only tab, so it is safe in either mode.
        if (path === '/api/study-preview') return realFetch(input, init);

        let body = null;
        if (init && typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch (_) { body = null; } }
        const name = body ? (body.fn || body.action || body.op || '') : '';

        // always blocked (both modes)
        if (sameOrigin && (path === '/api/help-chat' || path === '/api/ai-agent' || path === '/api/gemini-agent')) return deny('Chat and AI helpers are switched off while viewing as someone else.', path);
        if (sameOrigin && path === '/api/xp' && !['status', 'details', 'history'].includes(String(name))) return deny('XP is not changed while viewing as someone else.', name);
        if (ALWAYS.test(String(name))) return deny('Activity tracking is paused while viewing as someone else.', name);
        if (sameOrigin && name === 'feedApi') {
          const what = String((body.args || [])[1] || '');
          // never recorded as the viewed person, in either mode
          if (what === 'seen' || what === 'views' || what === 'shared') return Promise.resolve(new Response('{"result":"success"}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
          if (['boot', 'unread', 'list', 'one', 'comments', 'profile', 'club_targets', 'reactors'].includes(what)) return realFetch(input, init);
        }

        if (state.mode === 'edit') return realFetch(input, init);
        if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return realFetch(input, init);
        if (!sameOrigin) return deny('Saving is blocked in View only mode. Press "Switch to Edit" to allow it.', 'upload');
        if (body && isRead(name)) return realFetch(input, init);
        return deny('Blocked in View only mode' + (name ? ' (' + name + ')' : '') + '. Press "Switch to Edit" to allow saving.', name);
      } catch (_) {
        return realFetch(input, init);
      }
    };
  }

  // ── Banner ───────────────────────────────────────────────────────────────
  function roleText() {
    const s = state && state.session;
    return s ? [].concat(s.roles || s.role || []).filter(Boolean).join(', ') : '';
  }
  function drawBanner() {
    const host = document.getElementById('app-screen');
    if (!host || !state) return;
    let b = document.getElementById('vas-banner');
    if (!b) {
      b = document.createElement('div');
      b.id = 'vas-banner';
      b.className = 'ccpc-keep-colors';
      host.insertBefore(b, host.firstChild);
    }
    const edit = state.mode === 'edit';
    b.style.cssText = 'flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;padding:6px 10px;font:700 12px/1.3 system-ui,sans-serif;color:#fff;z-index:60;background:' + (edit ? '#b91c1c' : '#b45309') + ';';
    b.innerHTML =
      '<span style="font-weight:900;letter-spacing:.04em;text-transform:uppercase;font-size:10px;background:rgba(255,255,255,.2);border-radius:99px;padding:3px 8px">' + (edit ? 'Editing' : 'View only') + '</span>' +
      '<span style="flex:1;min-width:140px">' + (edit ? 'Acting as ' : 'Viewing as ') + '<b>' + esc(state.name) + '</b> · ' + esc(state.session.user_id) + (roleText() ? ' · ' + esc(roleText()) : '') +
      (edit ? ' — everything you save is saved as them and logged.' : '') + '</span>' +
      '<span id="vas-msg" style="opacity:0;transition:opacity .4s;font-weight:600;max-width:340px"></span>' +
      (edit ? '<button type="button" data-vas="view" style="' + btnCss() + '">Back to view only</button>' : '<button type="button" data-vas="edit" style="' + btnCss() + '">Switch to Edit</button>') +
      '<button type="button" data-vas="exit" style="' + btnCss(true) + '">Exit</button>';
    b.querySelectorAll('button').forEach(x => x.addEventListener('click', onBannerClick));
  }
  const btnCss = strong => 'border:0;border-radius:8px;padding:5px 11px;font:800 11px system-ui,sans-serif;cursor:pointer;background:' + (strong ? '#fff' : 'rgba(255,255,255,.22)') + ';color:' + (strong ? '#7c2d12' : '#fff');

  async function onBannerClick(ev) {
    const what = ev.currentTarget.getAttribute('data-vas');
    if (what === 'exit') return exit();
    if (what === 'view') { state.mode = 'view'; store.set(state); drawBanner(); return; }
    if (what === 'edit') {
      if (!window.confirm('Switch to Edit?\n\nWhile editing, everything you save, send or change is saved as ' + state.name + ' and written to the view-as log.')) return;
      try { await api('edit', { log_id: state.log_id }); } catch (e) { flash(e.message); return; }
      state.mode = 'edit'; store.set(state); drawBanner();
    }
  }

  async function exit() {
    if (state) { try { await api('end', { log_id: state.log_id }); } catch (_) { /* the tab is closing the session anyway */ } }
    store.clear();
    location.reload();
  }

  // ── After sign-in: swap to the chosen person ─────────────────────────────
  function take(res) {
    const v = store.get();
    if (!v) return null;
    const roles = [].concat((res && (res.roles || res.role)) || []);
    if (!res || String(res.user_id) !== String(v.admin_id) || roles.indexOf('Admin') < 0 || !v.session) { store.clear(); return null; }
    state = v;
    window.REAL_ADMIN = res;
    window.VIEW_AS = state;
    installGuard();
    const tick = () => { if (state) drawBanner(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tick); else tick();
    setInterval(tick, 3000);   // keep it in place if a screen redraws the page shell
    return state.session;
  }

  // The student portal asks (from the tab it opened) to switch its session to editing.
  window.addEventListener('message', async ev => {
    if (ev.origin !== STUDENT_ORIGIN) return;
    const m = ev.data;
    if (!m || m.type !== 'vas-edit' || !started.has(Number(m.log))) return;
    const ok = window.confirm('Allow editing in the student view?\n\nEverything saved there will be saved as the student and written to the view-as log.');
    if (!ok) { ev.source.postMessage({ type: 'vas-denied' }, ev.origin); return; }
    try {
      const r = await api('edit', { log_id: Number(m.log) });
      ev.source.postMessage({ type: 'vas-ticket', ticket: r.ticket }, ev.origin);
    } catch (e) { ev.source.postMessage({ type: 'vas-denied', message: e.message }, ev.origin); }
  });

  // ── The picker (Administration > View as user) ───────────────────────────
  function mount(el) {
    if (!el) return;
    let portal = 'staff', timer = 0, seq = 0;
    el.innerHTML = `
      <div class="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div>
          <p class="font-black text-slate-800 text-sm">View as a user</p>
          <p class="text-xs text-slate-500 font-semibold mt-1 leading-relaxed">See the portal exactly as another person sees it, check their data and set things up for them. It opens in <b>View only</b>; you choose when to allow editing. Every session is written to the log below. Passwords are never shown.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" data-vp="staff" class="vas-seg px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest"></button>
          <button type="button" data-vp="student" class="vas-seg px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest"></button>
        </div>
        <input type="search" id="vas-q" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Search by name or ID…" class="w-full px-5 py-3 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none font-bold text-sm">
        <div id="vas-results" class="grid grid-cols-1 md:grid-cols-2 gap-2"></div>
        <p id="vas-note" class="text-[11px] font-bold text-slate-400"></p>
      </div>
      <div class="bg-white rounded-3xl border border-slate-200 shadow-sm mt-4 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <p class="font-black text-slate-800 text-sm">Recent sessions</p>
          <button type="button" id="vas-reload" class="px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-slate-500 text-[10px] font-black uppercase tracking-widest">Refresh</button>
        </div>
        <div id="vas-history" class="p-4 text-xs text-slate-400 font-bold">Loading…</div>
      </div>`;
    const q = el.querySelector('#vas-q'), results = el.querySelector('#vas-results'), note = el.querySelector('#vas-note');

    const paintSeg = () => el.querySelectorAll('.vas-seg').forEach(b => {
      const on = b.getAttribute('data-vp') === portal;
      b.textContent = b.getAttribute('data-vp') === 'staff' ? 'Teachers & staff' : 'Students';
      b.className = 'vas-seg px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all ' + (on ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20' : 'bg-white text-slate-400 border border-slate-200 hover:bg-slate-50');
    });
    paintSeg();
    el.querySelectorAll('.vas-seg').forEach(b => b.addEventListener('click', () => { portal = b.getAttribute('data-vp'); paintSeg(); results.innerHTML = ''; note.textContent = ''; if (q.value.trim().length >= 2) search(); }));

    async function search() {
      const mine = ++seq, text = q.value.trim();
      if (text.length < 2) { results.innerHTML = ''; note.textContent = 'Type at least 2 letters or an ID.'; return; }
      note.textContent = 'Searching…';
      try {
        const r = await api('search', { q: text, portal });
        if (mine !== seq) return;
        note.textContent = r.items.length ? '' : 'No one found.';
        results.innerHTML = r.items.map(p => `
          <div class="flex items-center justify-between gap-3 p-3 rounded-2xl border border-slate-200 bg-slate-50">
            <div class="min-w-0"><p class="font-black text-slate-800 text-sm truncate">${esc(p.name || p.id)}</p><p class="text-[11px] font-bold text-slate-400 truncate">${esc(p.id)}${p.detail ? ' · ' + esc(p.detail) : ''}</p></div>
            <button type="button" data-id="${esc(p.id)}" data-name="${esc(p.name || p.id)}" class="vas-go shrink-0 px-4 py-2.5 bg-blue-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-black">View as</button>
          </div>`).join('');
        results.querySelectorAll('.vas-go').forEach(b => b.addEventListener('click', () => go(b)));
      } catch (e) { if (mine === seq) { results.innerHTML = ''; note.textContent = e.message; } }
    }
    q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 300); });

    async function go(btn) {
      const id = btn.getAttribute('data-id');
      btn.disabled = true; btn.textContent = 'Opening…';
      // The student portal opens in a new tab; open it now (a click) so it is not blocked.
      const win = portal === 'student' ? window.open('about:blank', '_blank') : null;
      try {
        const r = await api('start', { target_id: id, portal, mode: 'view' });
        if (portal === 'student') {
          started.add(Number(r.log_id));
          if (win) win.location.href = r.url; else window.location.href = r.url;
          btn.disabled = false; btn.textContent = 'View as';
          note.textContent = 'Opened ' + r.name + ' in a new tab. Close that tab or press Exit there when you are done.';
          loadHistory();
        } else {
          store.set({ admin_id: creds().admin_id, log_id: r.log_id, mode: 'view', name: r.name, session: r.session });
          history.replaceState(null, '', location.pathname + '#home');
          location.reload();
        }
      } catch (e) {
        if (win) win.close();
        btn.disabled = false; btn.textContent = 'View as';
        note.textContent = e.message;
      }
    }

    const when = t => { try { return new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } };
    async function loadHistory() {
      const box = el.querySelector('#vas-history');
      try {
        const r = await api('history');
        if (!r.items.length) { box.textContent = 'No sessions yet.'; return; }
        const rows = r.items;
        box.innerHTML = `
          <div class="max-md:hidden overflow-x-auto"><table class="w-full text-left border-collapse text-xs">
            <thead><tr class="text-slate-400 font-bold uppercase tracking-widest border-b border-slate-100"><th class="py-2 pr-3">When</th><th class="py-2 pr-3">Admin</th><th class="py-2 pr-3">Viewed</th><th class="py-2 pr-3">Portal</th><th class="py-2 pr-3">Editing</th><th class="py-2">Ended</th></tr></thead>
            <tbody class="divide-y divide-slate-100 text-slate-700 font-bold">${rows.map(x => `<tr><td class="py-2 pr-3">${when(x.started_at)}</td><td class="py-2 pr-3">${esc(x.admin_id)}</td><td class="py-2 pr-3">${esc(x.target_name || x.target_id)} <span class="text-slate-400">${esc(x.target_id)}</span></td><td class="py-2 pr-3">${x.target_portal === 'student' ? 'Student' : 'Staff'}</td><td class="py-2 pr-3">${x.edit_at ? 'Yes, ' + when(x.edit_at) : 'No'}</td><td class="py-2">${x.ended_at ? when(x.ended_at) : '—'}</td></tr>`).join('')}</tbody></table></div>
          <div class="md:hidden space-y-2">${rows.map(x => `<div class="p-3 rounded-2xl border border-slate-200 bg-slate-50"><p class="font-black text-slate-800 text-sm">${esc(x.target_name || x.target_id)}</p><p class="text-[11px] font-bold text-slate-400">${esc(x.target_id)} · ${x.target_portal === 'student' ? 'Student' : 'Staff'}</p><p class="text-[11px] font-bold text-slate-500 mt-1">${when(x.started_at)} by ${esc(x.admin_id)} · Editing: ${x.edit_at ? 'yes' : 'no'} · ${x.ended_at ? 'ended ' + when(x.ended_at) : 'not ended'}</p></div>`).join('')}</div>`;
      } catch (e) { box.textContent = e.message; }
    }
    el.querySelector('#vas-reload').addEventListener('click', loadHistory);
    loadHistory();
  }

  window.CCPCViewAs = { take, mount, active: () => !!state };
})();
