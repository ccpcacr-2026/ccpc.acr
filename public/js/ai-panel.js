/* AI assistant panel (owner only). Talks to /api/ai-agent. The work itself is done by the
   worker running on the owner's PC (tools/ai-worker). Phone first: one column of cards. */
(function () {
  'use strict';
  const KEY = 'ccpc_ai_token';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const token = () => sessionStorage.getItem(KEY) || '';
  let timer = null, openId = null;

  async function call(action, payload, withToken = true) {
    let res;
    try {
      res = await fetch('/api/ai-agent', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, payload: payload || {}, token: withToken ? token() : undefined }),
      });
    } catch (_) { throw new Error('No connection. Check your internet and try again.'); }
    let body = null; try { body = await res.json(); } catch (_) { /* not JSON */ }
    if (!res.ok || !body || body.result !== 'success') {
      const err = new Error((body && body.message) || `Server error (${res.status}).`);
      err.status = res.status; throw err;
    }
    return body;
  }

  const STATUS = {
    queued: ['Waiting for your PC', 'bg-amber-100 text-amber-700'],
    running: ['Working…', 'bg-blue-100 text-blue-700'],
    ready: ['Answer ready', 'bg-emerald-100 text-emerald-700'],
    failed: ['Failed', 'bg-red-100 text-red-700'],
    cancelled: ['Cancelled', 'bg-slate-100 text-slate-500'],
  };
  const chip = st => { const [t, c] = STATUS[st] || [st, 'bg-slate-100 text-slate-500']; return `<span class="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${c}">${esc(t)}</span>`; };
  const ago = iso => { const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + ' min ago' : s < 86400 ? Math.floor(s / 3600) + ' h ago' : new Date(iso).toLocaleDateString(); };
  // answers are plain text with a little **bold** and `code`
  const fmt = t => esc(t).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/`([^`\n]+)`/g, '<code class="px-1 rounded bg-slate-100 text-[12px]">$1</code>');
  const icons = () => { if (window.lucide) window.lucide.createIcons(); };

  function loginView(root, note) {
    const uid = (window.APP_USER && window.APP_USER.user_id) || '';
    root.innerHTML = `
      <div class="max-w-md mx-auto bg-white rounded-3xl border border-slate-200 shadow-sm p-6">
        <div class="flex items-center gap-3 mb-4"><div class="w-10 h-10 rounded-xl bg-violet-100 text-violet-600 flex items-center justify-center"><i data-lucide="bot" class="h-5 w-5"></i></div>
          <div><p class="font-black text-slate-800 text-sm">AI assistant</p><p class="text-[11px] text-slate-400 font-bold">Sign in again to open it</p></div></div>
        ${note ? `<p class="mb-3 text-xs font-bold text-red-600">${esc(note)}</p>` : ''}
        <label class="text-[10px] font-black text-slate-400 uppercase tracking-widest">User id</label>
        <input id="aipUser" value="${esc(uid)}" autocomplete="username" class="w-full mt-1 mb-3 px-3 py-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-sm">
        <label class="text-[10px] font-black text-slate-400 uppercase tracking-widest">Password</label>
        <input id="aipPass" type="password" autocomplete="current-password" class="w-full mt-1 mb-4 px-3 py-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-sm">
        <button id="aipLogin" class="w-full py-3 bg-blue-600 text-white font-black text-[11px] rounded-xl uppercase tracking-widest">Sign in</button>
      </div>`;
    icons();
    const go = async () => {
      const btn = root.querySelector('#aipLogin'); btn.disabled = true; btn.textContent = 'Checking…';
      try {
        const r = await call('login', { user_id: root.querySelector('#aipUser').value, password: root.querySelector('#aipPass').value }, false);
        sessionStorage.setItem(KEY, r.token);
        mainView(root);
      } catch (e) { loginView(root, e.message); }
    };
    root.querySelector('#aipLogin').onclick = go;
    root.querySelector('#aipPass').onkeydown = e => { if (e.key === 'Enter') go(); };
  }

  function mainView(root) {
    root.innerHTML = `
      <div class="max-w-3xl mx-auto space-y-4">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div id="aipWorker" class="flex items-center gap-2 text-xs font-bold text-slate-500"></div>
          <button id="aipOut" class="text-[10px] font-black text-slate-400 uppercase tracking-widest">Sign out</button>
        </div>
        <div class="bg-white rounded-3xl border border-slate-200 shadow-sm p-4 sm:p-5">
          <label class="text-[10px] font-black text-slate-400 uppercase tracking-widest">Ask about the software</label>
          <textarea id="aipPrompt" rows="4" maxlength="4000" placeholder="For example: where is the Edit button on the profile page and what does it do?" class="w-full mt-2 px-3 py-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-sm"></textarea>
          <div class="mt-3 flex items-center gap-4 flex-wrap text-xs font-bold text-slate-600">
            <label class="flex items-center gap-1.5"><input type="checkbox" id="aipT" checked> Teachers app</label>
            <label class="flex items-center gap-1.5"><input type="checkbox" id="aipS"> Students app</label>
            <span class="ml-auto px-2 py-1 rounded-lg bg-slate-100 text-[10px] font-black uppercase tracking-wider text-slate-500" title="Changing the software comes in the next stage">Ask only (read-only)</span>
          </div>
          <button id="aipSend" class="mt-4 w-full sm:w-auto px-6 py-3 bg-blue-600 text-white font-black text-[11px] rounded-xl uppercase tracking-widest">Send</button>
          <p id="aipMsg" class="mt-2 text-xs font-bold text-red-600"></p>
        </div>
        <div id="aipJobs" class="space-y-3"></div>
      </div>`;
    root.querySelector('#aipOut').onclick = () => { sessionStorage.removeItem(KEY); stop(); loginView(root); };
    root.querySelector('#aipSend').onclick = async () => {
      const msg = root.querySelector('#aipMsg'); msg.textContent = '';
      const repos = [root.querySelector('#aipT').checked && 'teachers', root.querySelector('#aipS').checked && 'students'].filter(Boolean);
      try {
        const r = await call('create_job', { prompt: root.querySelector('#aipPrompt').value, mode: 'ask', repos });
        root.querySelector('#aipPrompt').value = ''; openId = r.job.id;
        refresh(root);
      } catch (e) { if (e.status === 401) { sessionStorage.removeItem(KEY); loginView(root, e.message); } else msg.textContent = e.message; }
    };
    refresh(root);
  }

  function stop() { if (timer) { clearInterval(timer); timer = null; } }

  async function refresh(root) {
    if (!root.isConnected) return stop();
    let data;
    try { data = await call('status'); }
    catch (e) { stop(); if (e.status === 401 || e.status === 403) { sessionStorage.removeItem(KEY); loginView(root, e.message); } return; }
    const w = root.querySelector('#aipWorker'), list = root.querySelector('#aipJobs');
    if (!w || !list) return;
    w.innerHTML = data.worker.online
      ? '<span class="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> Your PC is online'
      : '<span class="w-2.5 h-2.5 rounded-full bg-slate-300"></span> Your PC is offline — requests wait until the worker is started';
    list.innerHTML = data.jobs.length ? data.jobs.map(j => card(j)).join('') : '<p class="text-center text-xs font-bold text-slate-400 py-8">No requests yet.</p>';
    list.querySelectorAll('[data-open]').forEach(el => el.onclick = () => { const id = Number(el.dataset.open); openId = openId === id ? null : id; refresh(root); });
    list.querySelectorAll('[data-cancel]').forEach(el => el.onclick = async e => { e.stopPropagation(); try { await call('cancel_job', { id: Number(el.dataset.cancel) }); } catch (_) { /* shown on next refresh */ } refresh(root); });
    icons();
    const busy = data.jobs.some(j => j.status === 'queued' || j.status === 'running');
    if (busy && !timer) timer = setInterval(() => refresh(root), 3000);
    if (!busy) stop();
  }

  function card(j) {
    const open = openId === j.id;
    const live = j.status === 'queued' || j.status === 'running';
    return `<div class="bg-white rounded-2xl border border-slate-200 shadow-sm">
      <div data-open="${j.id}" class="p-4 cursor-pointer">
        <div class="flex items-center justify-between gap-2 mb-1.5">${chip(j.status)}<span class="text-[10px] font-bold text-slate-400">${ago(j.created_at)} · ${esc(j.repos.join(' + '))}</span></div>
        <p class="text-sm font-bold text-slate-700 ${open ? '' : 'line-clamp-2'}">${esc(j.prompt)}</p>
        ${j.status === 'running' && j.progress ? `<p class="mt-2 text-xs font-bold text-blue-600">${esc(j.progress)}</p>` : ''}
        ${j.status === 'queued' ? '<p class="mt-2 text-xs font-bold text-amber-600">Waiting for the worker on your PC to pick it up.</p>' : ''}
      </div>
      ${open ? `<div class="px-4 pb-4 border-t border-slate-100 pt-3">
        ${j.result ? `<div class="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap break-words">${fmt(j.result)}</div>` : ''}
        ${j.error ? `<p class="text-sm font-bold text-red-600 whitespace-pre-wrap break-words">${esc(j.error)}</p>` : ''}
        ${live ? `<button data-cancel="${j.id}" class="mt-3 px-4 py-2 bg-slate-100 text-slate-600 font-black text-[10px] rounded-lg uppercase tracking-widest">Cancel</button>` : ''}
      </div>` : ''}
    </div>`;
  }

  window.AIP = {
    mount(container) {
      stop();
      container.innerHTML = '<div id="aipRoot" class="p-1 sm:p-4"></div>';
      const root = container.querySelector('#aipRoot');
      token() ? mainView(root) : loginView(root);
    },
  };
})();
