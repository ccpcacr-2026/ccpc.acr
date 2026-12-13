/* Floating AI chat (owner only). A round button at the bottom right of every page opens a chat window
   that knows which page you are on. The work is done by the worker on the owner's PC (tools/ai-worker).
   What is sent about the page: its address key, title and the NAMES of headings, buttons and fields.
   Never the records, table rows, typed values or passwords. */
(function () {
  'use strict';
  if (window.AIW) return;
  const KEY = 'ccpc_ai_token';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const token = () => sessionStorage.getItem(KEY) || '';
  const fmt = t => esc(t).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/`([^`\n]+)`/g, '<code>$1</code>');
  let win, btn, body, input, timer = null, jobs = [], worker = { online: false }, scope = ['teachers'], unread = false, sending = false, startAfter = 0;

  const css = `
  #aiw-btn{position:fixed;right:1rem;bottom:1rem;z-index:9998;width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;color:#fff;
    background:linear-gradient(135deg,#6d28d9,#2563eb);box-shadow:0 10px 28px rgba(79,70,229,.45);display:flex;align-items:center;justify-content:center;transition:transform .15s}
  #aiw-btn:hover{transform:scale(1.06)} #aiw-btn:active{transform:scale(.96)}
  #aiw-btn .dot{position:absolute;top:6px;right:6px;width:12px;height:12px;border-radius:50%;background:#ef4444;border:2px solid #fff;display:none}
  #aiw-btn.unread .dot{display:block}
  body.aiw-on #profileEditFab{right:5.25rem !important}
  #aiw-win{position:fixed;right:1rem;bottom:5rem;z-index:10000;width:400px;max-width:calc(100vw - 2rem);height:min(640px,calc(100dvh - 7rem));
    background:#fff;border:1px solid #e2e8f0;border-radius:20px;box-shadow:0 24px 70px rgba(15,23,42,.28);display:none;flex-direction:column;overflow:hidden;font-family:inherit}
  #aiw-win.open{display:flex}
  #aiw-win header{display:flex;align-items:center;gap:.6rem;padding:.75rem .9rem;background:linear-gradient(135deg,#4c1d95,#1d4ed8);color:#fff}
  #aiw-win header .t{font-weight:900;font-size:13px;letter-spacing:.02em;line-height:1.1}
  #aiw-win header .s{font-size:10px;font-weight:700;opacity:.85;display:flex;align-items:center;gap:.35rem;margin-top:2px}
  #aiw-win header .s i{width:8px;height:8px;border-radius:50%;background:#94a3b8;display:inline-block}
  #aiw-win header .s i.on{background:#4ade80}
  #aiw-win header button{background:rgba(255,255,255,.16);border:0;color:#fff;width:32px;height:32px;border-radius:10px;cursor:pointer;display:flex;align-items:center;justify-content:center}
  #aiw-chip{padding:.45rem .9rem;background:#f5f3ff;color:#5b21b6;font-size:11px;font-weight:800;border-bottom:1px solid #ede9fe;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #aiw-body{flex:1;overflow-y:auto;padding:.9rem;background:#f8fafc;display:flex;flex-direction:column;gap:.6rem}
  .aiw-m{max-width:88%;padding:.6rem .8rem;border-radius:16px;font-size:13px;line-height:1.5;white-space:pre-wrap;word-break:break-word}
  .aiw-m.u{align-self:flex-end;background:#2563eb;color:#fff;border-bottom-right-radius:5px;font-weight:600}
  .aiw-m.a{align-self:flex-start;background:#fff;color:#334155;border:1px solid #e2e8f0;border-bottom-left-radius:5px}
  .aiw-m.a code{background:#f1f5f9;padding:0 4px;border-radius:5px;font-size:12px}
  .aiw-m.e{align-self:flex-start;background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;font-weight:700}
  .aiw-m.p{align-self:flex-start;background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;font-weight:700;font-size:12px}
  .aiw-m.p .st{margin-left:.6rem;color:#64748b;text-decoration:underline;cursor:pointer;font-weight:800}
  .aiw-sug{display:flex;flex-wrap:wrap;gap:.4rem}
  .aiw-sug button{border:1px solid #ddd6fe;background:#fff;color:#5b21b6;font-size:12px;font-weight:800;padding:.4rem .7rem;border-radius:999px;cursor:pointer;text-align:left}
  #aiw-foot{border-top:1px solid #e2e8f0;background:#fff;padding:.6rem .7rem .7rem}
  #aiw-modes{display:flex;gap:.4rem;align-items:center;margin-bottom:.45rem;font-size:11px;font-weight:800;color:#64748b;flex-wrap:wrap}
  #aiw-modes .md{padding:.2rem .6rem;border-radius:999px;border:1px solid #e2e8f0;background:#fff;color:#64748b;cursor:default}
  #aiw-modes .md.on{background:#ede9fe;border-color:#c4b5fd;color:#5b21b6}
  #aiw-modes .md.off{opacity:.55}
  #aiw-modes select{border:1px solid #e2e8f0;border-radius:8px;padding:.15rem .3rem;font-size:11px;font-weight:800;color:#475569;background:#fff;margin-left:auto}
  #aiw-row{display:flex;gap:.5rem;align-items:flex-end}
  #aiw-in{flex:1;resize:none;border:1px solid #cbd5e1;border-radius:14px;padding:.6rem .75rem;font-size:14px;font-weight:600;max-height:120px;background:#f8fafc;font-family:inherit}
  #aiw-send{width:44px;height:44px;border-radius:14px;border:0;background:#2563eb;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;flex:none}
  #aiw-send:disabled{opacity:.5}
  #aiw-login{padding:1.1rem;display:flex;flex-direction:column;gap:.55rem;background:#f8fafc;flex:1}
  #aiw-login input{border:1px solid #cbd5e1;border-radius:12px;padding:.7rem .8rem;font-size:14px;font-weight:700;background:#fff}
  #aiw-login button{border:0;border-radius:12px;padding:.8rem;background:#2563eb;color:#fff;font-weight:900;font-size:12px;letter-spacing:.08em;text-transform:uppercase;cursor:pointer}
  #aiw-login p{font-size:12px;font-weight:700;color:#b91c1c;margin:0}
  @media (max-width:639px){
    #aiw-win{right:0;left:0;top:0;bottom:0;width:100%;max-width:none;height:100dvh;border-radius:0;border:0}
    #aiw-btn{bottom:.9rem;right:.9rem}
  }`;

  const ICON = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4"/><circle cx="12" cy="3" r="1"/><circle cx="9" cy="14" r="1" fill="currentColor"/><circle cx="15" cy="14" r="1" fill="currentColor"/></svg>';
  const SEND = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7z"/></svg>';
  const X = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  const NEW = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>';

  async function call(action, payload, withToken = true) {
    let res;
    try {
      res = await fetch('/api/ai-agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, payload: payload || {}, token: withToken ? token() : undefined }) });
    } catch (_) { throw new Error('No connection. Check your internet and try again.'); }
    let b = null; try { b = await res.json(); } catch (_) { /* not JSON */ }
    if (!res.ok || !b || b.result !== 'success') { const e = new Error((b && b.message) || `Server error (${res.status}).`); e.status = res.status; throw e; }
    return b;
  }

  // ── what page is the person on? names only, never records ──
  const clean = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const seen = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  function pageInfo() {
    const view = (location.hash || '').slice(1).split('?')[0] || 'home';
    const title = clean((document.getElementById('content-header-title') || {}).textContent) || view;
    return { view, title };
  }
  function pageContext() {
    const { view, title } = pageInfo();
    const root = document.getElementById('view-container') || document.querySelector('main') || document.body;
    const uniq = (list, max) => [...new Set(list.filter(Boolean))].slice(0, max);
    const heads = uniq([...root.querySelectorAll('h1,h2,h3,h4,.pcard-hdr')].filter(seen).map(e => clean(e.textContent)), 25);
    const tabs = uniq([...root.querySelectorAll('[role=tab],.ptab-btn,.tab-btn,.sub-tab')].filter(seen).map(e => clean(e.textContent)), 12);
    const buttons = uniq([...root.querySelectorAll('button,a[onclick],input[type=submit]')].filter(e => seen(e) && !e.closest('tbody') && !e.closest('#aiw-win')).map(e => clean(e.getAttribute('aria-label') || e.title || e.textContent || e.value)), 40);
    const fields = uniq([...root.querySelectorAll('input,select,textarea')].filter(e => !['password', 'hidden'].includes(e.type) && !e.closest('tbody') && !e.closest('#aiw-win')).map(e => {
      const lab = (e.id && root.querySelector(`label[for="${e.id}"]`)) || e.closest('label') || (e.parentElement && e.parentElement.querySelector('label'));
      return clean((lab && lab.textContent) || e.getAttribute('placeholder') || e.name || e.id);
    }), 40);
    const lines = [`Page title: ${title}`, `View key (address #): ${view}`, `Role: ${window.ACTIVE_ROLE || ''}`];
    if (heads.length) lines.push('Headings/sections: ' + heads.join(' | '));
    if (tabs.length) lines.push('Tabs: ' + tabs.join(' | '));
    if (buttons.length) lines.push('Buttons/links: ' + buttons.join(' | '));
    if (fields.length) lines.push('Fields: ' + fields.join(' | '));
    // the last few turns, so follow-up questions make sense
    const done = jobs.filter(j => j.status === 'ready' && j.result).slice(-3);
    if (done.length) lines.push('Earlier in this chat:\n' + done.map(j => `Q: ${j.prompt.slice(0, 200)}\nA: ${j.result.slice(0, 300)}`).join('\n'));
    return lines.join('\n').slice(0, 3900);
  }

  function atBottom() { return body.scrollHeight - body.scrollTop - body.clientHeight < 60; }

  function render() {
    if (!win) return;
    const { title } = pageInfo();
    win.querySelector('#aiw-chip').textContent = '📍 You are on: ' + title;
    win.querySelector('.s').innerHTML = `<i class="${worker.online ? 'on' : ''}"></i>${worker.online ? 'Your PC is online' : 'Your PC is offline — requests wait'}`;
    const stick = atBottom();
    const out = [];
    if (!jobs.length) {
      out.push('<div class="aiw-m a">Hi! I can see which page you are on. Ask me how it works, where something is, or what a button does. Changing the page comes in the next stage.</div>');
      out.push('<div class="aiw-sug">' + ['What can I do on this page?', 'Explain the buttons on this page', 'Where is the code for this page?'].map(t => `<button data-sug="${esc(t)}">${esc(t)}</button>`).join('') + '</div>');
    }
    for (const j of jobs) {
      out.push(`<div class="aiw-m u">${esc(j.prompt)}</div>`);
      if (j.status === 'ready') out.push(`<div class="aiw-m a">${fmt(j.result || '(no answer)')}</div>`);
      else if (j.status === 'failed') out.push(`<div class="aiw-m e">${esc(j.error || 'Failed.')}</div>`);
      else if (j.status === 'cancelled') out.push('<div class="aiw-m p">Stopped.</div>');
      else out.push(`<div class="aiw-m p">${j.status === 'queued' ? (worker.online ? 'Waiting in line…' : 'Waiting for your PC — start the worker there.') : esc(j.progress || 'Working…')}<span class="st" data-stop="${j.id}">Stop</span></div>`);
    }
    body.innerHTML = out.join('');
    body.querySelectorAll('[data-sug]').forEach(b => b.onclick = () => { input.value = b.dataset.sug; send(); });
    body.querySelectorAll('[data-stop]').forEach(b => b.onclick = async () => { try { await call('cancel_job', { id: Number(b.dataset.stop) }); } catch (_) { /* shown on refresh */ } refresh(); });
    if (stick || sending) body.scrollTop = body.scrollHeight;
  }

  async function refresh() {
    try {
      const d = await call('status');
      const before = jobs.map(j => j.id + j.status).join();
      jobs = d.jobs.slice().reverse().filter(j => j.mode === 'ask' && j.id > startAfter).slice(-12); worker = d.worker;
      const busy = jobs.some(j => j.status === 'queued' || j.status === 'running');
      if (!win.classList.contains('open') && before && before !== jobs.map(j => j.id + j.status).join() && !busy) { unread = true; btn.classList.add('unread'); }
      render();
      if (busy && !timer) timer = setInterval(refresh, 2500);
      if (!busy && timer) { clearInterval(timer); timer = null; }
    } catch (e) {
      if (timer) { clearInterval(timer); timer = null; }
      if (e.status === 401 || e.status === 403) { sessionStorage.removeItem(KEY); showLogin(e.status === 403 ? e.message : ''); }
    }
  }

  async function send() {
    const text = input.value.trim();
    if (text.length < 3 || sending) return;
    sending = true; win.querySelector('#aiw-send').disabled = true;
    try {
      await call('create_job', { prompt: text, mode: 'ask', repos: scope, context: pageContext() });
      input.value = ''; input.style.height = 'auto';
      await refresh();
    } catch (e) {
      if (e.status === 401) { sessionStorage.removeItem(KEY); showLogin(e.message); }
      else { jobs = jobs.concat([{ id: -1, prompt: text, status: 'failed', error: e.message }]); render(); jobs = jobs.filter(j => j.id !== -1); }
    } finally { sending = false; win.querySelector('#aiw-send').disabled = false; }
  }

  function showLogin(note) {
    const uid = (window.APP_USER && window.APP_USER.user_id) || '';
    win.querySelector('#aiw-main').style.display = 'none';
    let l = win.querySelector('#aiw-login'); if (l) l.remove();
    l = document.createElement('div'); l.id = 'aiw-login';
    l.innerHTML = `<p style="color:#475569">Sign in again to use the assistant.</p>${note ? `<p>${esc(note)}</p>` : ''}
      <input id="aiw-u" value="${esc(uid)}" placeholder="User id" autocomplete="username">
      <input id="aiw-p" type="password" placeholder="Password" autocomplete="current-password"><button id="aiw-go">Sign in</button>`;
    win.appendChild(l);
    const go = async () => {
      const b = l.querySelector('#aiw-go'); b.disabled = true; b.textContent = 'Checking…';
      try {
        const r = await call('login', { user_id: l.querySelector('#aiw-u').value, password: l.querySelector('#aiw-p').value }, false);
        sessionStorage.setItem(KEY, r.token); l.remove(); win.querySelector('#aiw-main').style.display = 'flex'; refresh();
      } catch (e) { showLogin(e.message); }
    };
    l.querySelector('#aiw-go').onclick = go; l.querySelector('#aiw-p').onkeydown = e => { if (e.key === 'Enter') go(); };
  }

  function open() {
    win.classList.add('open'); unread = false; btn.classList.remove('unread');
    if (!token()) showLogin(''); else { win.querySelector('#aiw-login') && win.querySelector('#aiw-login').remove(); win.querySelector('#aiw-main').style.display = 'flex'; refresh(); setTimeout(() => input.focus(), 50); }
    render();
  }
  const close = () => win.classList.remove('open');

  function build() {
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    btn = document.createElement('button'); btn.id = 'aiw-btn'; btn.title = 'AI assistant'; btn.setAttribute('aria-label', 'Open AI assistant');
    btn.innerHTML = ICON + '<span class="dot"></span>';
    win = document.createElement('div'); win.id = 'aiw-win'; win.setAttribute('role', 'dialog'); win.setAttribute('aria-label', 'AI assistant');
    win.innerHTML = `<header><div style="flex:1"><div class="t">AI Assistant</div><div class="s"></div></div>
        <button id="aiw-new" title="New chat" aria-label="New chat">${NEW}</button><button id="aiw-x" title="Close" aria-label="Close">${X}</button></header>
      <div id="aiw-chip"></div>
      <div id="aiw-main" style="display:flex;flex-direction:column;flex:1;min-height:0">
        <div id="aiw-body"></div>
        <div id="aiw-foot">
          <div id="aiw-modes"><span class="md on">Ask</span><span class="md off" title="Changing the page comes in the next stage">Change · soon</span>
            <select id="aiw-scope" aria-label="Which app to look at"><option value="t">Teachers app</option><option value="ts">Teachers + Students</option></select></div>
          <div id="aiw-row"><textarea id="aiw-in" rows="1" placeholder="Ask about this page…"></textarea><button id="aiw-send" aria-label="Send">${SEND}</button></div>
        </div></div>`;
    document.body.appendChild(btn); document.body.appendChild(win); document.body.classList.add('aiw-on');
    body = win.querySelector('#aiw-body'); input = win.querySelector('#aiw-in');
    btn.onclick = () => (win.classList.contains('open') ? close() : open());
    win.querySelector('#aiw-x').onclick = close;
    win.querySelector('#aiw-new').onclick = () => { startAfter = jobs.reduce((m, j) => Math.max(m, j.id), startAfter); jobs = []; render(); };   // fresh chat; past requests stay on the server
    win.querySelector('#aiw-send').onclick = send;
    win.querySelector('#aiw-scope').onchange = e => { scope = e.target.value === 'ts' ? ['teachers', 'students'] : ['teachers']; };
    input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 639) { e.preventDefault(); send(); } };
    input.oninput = () => { input.style.height = 'auto'; input.style.height = Math.min(120, input.scrollHeight) + 'px'; };
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && win.classList.contains('open')) close(); });
    window.addEventListener('hashchange', () => { if (win.classList.contains('open')) render(); });
  }

  window.AIW = { start() { if (!btn) build(); }, open: () => { if (!btn) build(); open(); } };
})();
