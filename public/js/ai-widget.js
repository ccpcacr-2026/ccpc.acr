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
  let win, btn, body, input, timer = null, jobs = [], worker = { online: false }, scope = ['teachers'], unread = false, sending = false, startAfter = 0, files = [];
  let engine = 'claude', agyModels = ['hydrogen', 'neon', 'carbon'], agyDefaults = { ask: 'hydrogen', change: 'neon' };
  let mode = 'ask', gyany = false, modelPick = null, models = ['haiku', 'sonnet', 'opus'], defaults = { ask: 'haiku', change: 'sonnet' };
  const ui = {};   // per request: { diff, ask: 'approve'|'undo', err }
  const MODEL_LABEL = { haiku: 'Haiku · fast', sonnet: 'Sonnet · balanced', opus: 'Opus · strongest', hydrogen: 'Hydrogen · fast', neon: 'Neon · balanced', carbon: 'Carbon · strongest' };
  const choices = () => engine === 'agy' ? [agyModels, agyDefaults] : [models, defaults];
  const BUSY = ['queued', 'running', 'approved', 'deploying', 'revert_requested', 'reverting'];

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
  .aiw-m.a small.mt{display:block;margin-top:.35rem;font-size:10px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em}
  .aiw-card{align-self:stretch;background:#fff;border:1px solid #c4b5fd;border-radius:16px;padding:.75rem .85rem;font-size:13px;color:#334155}
  .aiw-card h5{margin:0 0 .35rem;font-size:11px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:#5b21b6}
  .aiw-card .sum{white-space:pre-wrap;word-break:break-word;line-height:1.5}
  .aiw-files{margin:.55rem 0 0;padding:0;list-style:none;font-size:12px;font-weight:700;color:#475569}
  .aiw-files li{display:flex;justify-content:space-between;gap:.5rem;padding:.2rem 0;border-top:1px solid #f1f5f9;word-break:break-all}
  .aiw-files .ad{color:#16a34a;font-weight:900;white-space:nowrap} .aiw-files .rm{color:#dc2626;font-weight:900;white-space:nowrap}
  .aiw-chk{margin-top:.5rem;font-size:12px;font-weight:800}
  .aiw-chk.ok{color:#15803d} .aiw-chk.bad{color:#b91c1c}
  .aiw-btns{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.65rem}
  .aiw-btns button{border:0;border-radius:10px;padding:.55rem .85rem;font-size:11px;font-weight:900;letter-spacing:.06em;text-transform:uppercase;cursor:pointer;background:#f1f5f9;color:#475569}
  .aiw-btns button.go{background:#16a34a;color:#fff} .aiw-btns button.no{background:#fee2e2;color:#b91c1c}
  .aiw-btns button:disabled{opacity:.5}
  .aiw-pw{display:flex;gap:.45rem;margin-top:.6rem}
  .aiw-pw input{flex:1;min-width:0;border:1px solid #cbd5e1;border-radius:10px;padding:.55rem .7rem;font-size:14px;font-weight:700}
  .aiw-pre{margin:.6rem 0 0;max-height:45vh;overflow:auto;background:#0f172a;color:#e2e8f0;border-radius:10px;padding:.6rem;font-size:11px;line-height:1.45;font-family:ui-monospace,Consolas,monospace;white-space:pre}
  .aiw-pre .p{color:#4ade80} .aiw-pre .m{color:#f87171} .aiw-pre .h{color:#93c5fd}
  .aiw-err{margin-top:.4rem;font-size:12px;font-weight:800;color:#b91c1c}
  .aiw-sug{display:flex;flex-wrap:wrap;gap:.4rem}
  .aiw-sug button{border:1px solid #ddd6fe;background:#fff;color:#5b21b6;font-size:12px;font-weight:800;padding:.4rem .7rem;border-radius:999px;cursor:pointer;text-align:left}
  #aiw-foot{border-top:1px solid #e2e8f0;background:#fff;padding:.6rem .7rem .7rem}
  #aiw-tabs{display:flex;gap:.3rem;padding:.4rem .6rem;background:#fff;border-bottom:1px solid #e2e8f0}
  #aiw-tabs .md{flex:1;min-height:38px;border-radius:11px;border:1px solid transparent;background:#f8fafc;color:#64748b;cursor:pointer;font-family:inherit;font-size:12px;font-weight:800}
  #aiw-tabs .md.on{background:#ede9fe;border-color:#c4b5fd;color:#5b21b6}
  #aiw-tabs .md[hidden]{display:none}
  #aiw-gy{display:none;flex-direction:column;flex:1;min-height:0;color:#334155}
  #aiw-modes{display:flex;gap:.4rem;align-items:center;margin-bottom:.45rem;font-size:11px;font-weight:800;color:#64748b;flex-wrap:wrap}
  #aiw-modes select{border:1px solid #e2e8f0;border-radius:8px;padding:.2rem .3rem;font-size:11px;font-weight:800;color:#475569;background:#fff}
  #aiw-modes #aiw-model{margin-left:auto}
  #aiw-row{display:flex;gap:.5rem;align-items:flex-end}
  #aiw-in{flex:1;resize:none;border:1px solid #cbd5e1;border-radius:14px;padding:.6rem .75rem;font-size:14px;font-weight:600;max-height:120px;background:#f8fafc;font-family:inherit}
  #aiw-send{width:44px;height:44px;border-radius:14px;border:0;background:#2563eb;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;flex:none}
  #aiw-send:disabled{opacity:.5}
  #aiw-row .aiw-add{width:38px;height:44px;flex:none;border:0;border-radius:12px;background:#f1f5f9;cursor:pointer;font-size:17px;padding:0}
  #aiw-files{font-size:12px;font-weight:700;color:#475569}#aiw-files div{margin-bottom:.35rem}#aiw-files span{color:#b91c1c;font-weight:900;cursor:pointer;margin:0 .6rem 0 .3rem}
  #aiw-login{padding:1.1rem;display:flex;flex-direction:column;gap:.55rem;background:#f8fafc;flex:1}
  #aiw-login input{border:1px solid #cbd5e1;border-radius:12px;padding:.7rem .8rem;font-size:14px;font-weight:700;background:#fff}
  #aiw-login button{border:0;border-radius:12px;padding:.8rem;background:#2563eb;color:#fff;font-weight:900;font-size:12px;letter-spacing:.08em;text-transform:uppercase;cursor:pointer}
  #aiw-login p{font-size:12px;font-weight:700;color:#b91c1c;margin:0}
  @media (max-width:639px){
    #aiw-win{right:0;left:0;top:0;bottom:0;width:100%;max-width:none;height:100dvh;border-radius:0;border:0}
    #aiw-btn{bottom:.9rem;right:.9rem}
    #aiw-in{font-size:16px}
  }
  @media (max-width:600px){
    #aiw-btn{width:46px;height:46px;touch-action:none;transition:transform .2s,opacity .2s}
    #aiw-btn svg{width:22px;height:22px}
    body.fab-typing #aiw-btn{opacity:0 !important;pointer-events:none !important}
    #aiw-btn.fab-peek{opacity:.55 !important;transform:translateX(var(--peek,58%)) !important}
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
    const done = jobs.filter(j => ['ready', 'deployed'].includes(j.status) && j.result).slice(-3);
    if (done.length) lines.push('Earlier in this chat:\n' + done.map(j => `Q: ${j.prompt.slice(0, 200)}\nA: ${j.result.slice(0, 300)}`).join('\n'));
    return lines.join('\n').slice(0, 3900);
  }

  function atBottom() { return body.scrollHeight - body.scrollTop - body.clientHeight < 60; }

  const modelName = m => (MODEL_LABEL[m] || m || '').split(' · ')[0];
  const by = j => (j.engine === 'agy' ? 'Antigravity ' : 'Claude ') + modelName(j.model);
  const diffHtml = t => esc(t).split('\n').map(l => l.startsWith('+++') || l.startsWith('---') || l.startsWith('=====') || l.startsWith('@@') || l.startsWith('diff ') ? `<span class="h">${l}</span>` : l.startsWith('+') ? `<span class="p">${l}</span>` : l.startsWith('-') ? `<span class="m">${l}</span>` : l).join('\n');

  function changeCard(j) {
    const st = ui[j.id] || (ui[j.id] = {});
    const cl = j.checks || {};
    const files = Object.entries(j.changes || {}).flatMap(([repo, list]) => list.filter(f => !/^public\/(app\.(js|html)|styles\.css|shim\.js)$/.test(f.path)).map(f => ({ repo, ...f })));
    const notes = Object.values(cl).filter(v => v && typeof v === 'object').flatMap(v => v.notes || []);
    let h = `<div class="aiw-card"><h5>Proposed change · ${esc(by(j))}</h5><div class="sum">${fmt(j.result || '')}</div>`;
    if (files.length) h += `<ul class="aiw-files">${files.map(f => `<li><span>${esc(f.repo === 'students' ? 'students: ' : '')}${esc(f.path)}</span><span><span class="ad">+${f.added}</span> <span class="rm">−${f.removed}</span></span></li>`).join('')}</ul>`;
    h += cl.ok ? '<div class="aiw-chk ok">✓ It builds without errors.</div>' : `<div class="aiw-chk bad">✗ ${esc(cl.reason || notes[0] || 'The checks did not pass.')}${notes.length > 1 ? '<br>' + notes.slice(1).map(esc).join('<br>') : ''}</div>`;
    if (st.diff) h += `<pre class="aiw-pre">${diffHtml(st.diff)}</pre>`;
    if (st.ask) h += `<div class="aiw-pw"><input type="password" data-pw="${j.id}" placeholder="Password to confirm" autocomplete="current-password"><button class="aiw-btns go" style="border:0;border-radius:10px;padding:0 .9rem;font-weight:900;font-size:11px;color:#fff;background:#16a34a" data-confirm="${j.id}">Confirm</button></div>${st.err ? `<div class="aiw-err">${esc(st.err)}</div>` : ''}`;
    h += '<div class="aiw-btns">';
    if (files.length) h += `<button data-diff="${j.id}">${st.diff ? 'Hide changes' : 'View changes'}</button>`;
    if (cl.ok) h += `<button class="go" data-ask="approve:${j.id}">Approve &amp; publish</button>`;
    h += `<button class="no" data-reject="${j.id}">${cl.ok ? 'Reject' : 'Dismiss'}</button></div></div>`;
    return h;
  }

  function render() {
    if (!win) return;
    const { title } = pageInfo();
    win.querySelector('#aiw-chip').textContent = '📍 You are on: ' + title;
    win.querySelector('.s').innerHTML = mode === 'help' ? 'How to use the portal' : `<i class="${worker.online ? 'on' : ''}"></i>${worker.online ? 'Your PC is online' : 'Your PC is offline — requests wait'}`;
    const stick = atBottom();
    const out = [];
    if (!jobs.length) {
      out.push('<div class="aiw-m a">Hi! I can see which page you are on. <b>Ask</b> explains how things work. <b>Change</b> edits the software: I build it, show you what changed, and nothing goes live until you approve it with your password.</div>');
      out.push('<div class="aiw-sug">' + (mode === 'change' ? ['Make the main button on this page green', 'Add a short help line under the page title'] : ['What can I do on this page?', 'Explain the buttons on this page', 'Where is the code for this page?']).map(t => `<button data-sug="${esc(t)}">${esc(t)}</button>`).join('') + '</div>');
    }
    for (const j of jobs) {
      out.push(`<div class="aiw-m u">${esc(j.prompt)}${(j.attachment_names || []).map(n => '<br>📎 ' + esc(n)).join('')}</div>`);
      const st = ui[j.id] || {};
      if (j.mode === 'change' && j.status === 'ready') out.push(changeCard(j));
      else if (j.status === 'ready') out.push(`<div class="aiw-m a">${fmt(j.result || '(no answer)')}<small class="mt">${esc(by(j))}</small></div>`);
      else if (j.status === 'failed') out.push(`<div class="aiw-m e">${esc(j.error || 'Failed.')}</div>`);
      else if (j.status === 'cancelled') out.push('<div class="aiw-m p">Stopped.</div>');
      else if (j.status === 'rejected') out.push('<div class="aiw-m p">Change rejected. Nothing was published.</div>');
      else if (j.status === 'deployed') out.push(`<div class="aiw-card"><h5>Published</h5><div class="sum">✓ Published. It goes live in about 4 minutes. If it looks wrong, undo it.</div>${st.ask === 'undo' ? `<div class="aiw-pw"><input type="password" data-pw="${j.id}" placeholder="Password to confirm" autocomplete="current-password"><button data-confirm="${j.id}" style="border:0;border-radius:10px;padding:0 .9rem;font-weight:900;font-size:11px;color:#fff;background:#dc2626">Undo</button></div>${st.err ? `<div class="aiw-err">${esc(st.err)}</div>` : ''}` : ''}<div class="aiw-btns"><button data-diff="${j.id}">${st.diff ? 'Hide changes' : 'View changes'}</button><button class="no" data-ask="undo:${j.id}">Undo this change</button></div>${st.diff ? `<pre class="aiw-pre">${diffHtml(st.diff)}</pre>` : ''}</div>`);
      else if (j.status === 'reverted') out.push('<div class="aiw-m p">Undone. The site returns to how it was in about 4 minutes.</div>');
      else out.push(`<div class="aiw-m p"><b>${esc(by(j))}:</b> ${j.status === 'queued' ? (worker.online ? 'Waiting in line…' : 'Waiting for your PC — start the worker there.') : esc(j.progress || 'Working…')}${['queued', 'running'].includes(j.status) ? `<span class="st" data-stop="${j.id}">Stop</span>` : ''}</div>`);
    }
    body.innerHTML = out.join('');
    body.querySelectorAll('[data-sug]').forEach(b => b.onclick = () => { input.value = b.dataset.sug; send(); });
    body.querySelectorAll('[data-stop]').forEach(b => b.onclick = async () => { try { await call('cancel_job', { id: Number(b.dataset.stop) }); } catch (_) { /* shown on refresh */ } refresh(); });
    body.querySelectorAll('[data-diff]').forEach(b => b.onclick = async () => {
      const id = Number(b.dataset.diff), st = ui[id] || (ui[id] = {});
      if (st.diff) { st.diff = ''; return render(); }
      try { st.diff = (await call('get_job', { id })).job.diff || '(no text changes to show)'; } catch (e) { st.diff = e.message; }
      render();
    });
    body.querySelectorAll('[data-ask]').forEach(b => b.onclick = () => { const [kind, id] = b.dataset.ask.split(':'); const st = ui[id] || (ui[id] = {}); st.ask = kind; st.err = ''; render(); const pw = body.querySelector(`[data-pw="${id}"]`); if (pw) pw.focus(); });
    body.querySelectorAll('[data-reject]').forEach(b => b.onclick = async () => { try { await call('reject', { id: Number(b.dataset.reject) }); } catch (_) { /* shown on refresh */ } refresh(); });
    body.querySelectorAll('[data-confirm]').forEach(b => {
      const id = Number(b.dataset.confirm), st = ui[id] || (ui[id] = {});
      const go = async () => {
        const pw = body.querySelector(`[data-pw="${id}"]`); b.disabled = true;
        try { await call(st.ask, { id, password: pw.value }); st.ask = ''; st.err = ''; await refresh(); }
        catch (e) { st.err = e.message; b.disabled = false; render(); }
      };
      b.onclick = go;
      const pw = body.querySelector(`[data-pw="${id}"]`); if (pw) pw.onkeydown = e => { if (e.key === 'Enter') go(); };
    });
    if (stick || sending) body.scrollTop = body.scrollHeight;
  }

  async function refresh() {
    try {
      const d = await call('status');
      const before = jobs.map(j => j.id + j.status).join();
      jobs = d.jobs.slice().reverse().filter(j => j.id > startAfter).slice(-12); worker = d.worker;
      if (d.agy_models) { agyModels = d.agy_models; agyDefaults = d.agy_default || agyDefaults; }
      if (d.models) { models = d.models; defaults = d.default_model || defaults; fillModels(); }
      const busy = jobs.some(j => BUSY.includes(j.status));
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
    const text = input.value.trim() || (files.length ? 'Look at the attached file.' : '');
    if (sending) return;
    if (text.length < 3) {   // say so instead of doing nothing
      const keep = input.placeholder; input.placeholder = 'Type a few words first…'; input.focus();
      setTimeout(() => { input.placeholder = keep; }, 1800); return;
    }
    sending = true; win.querySelector('#aiw-send').disabled = true;
    try {
      await call('create_job', { prompt: text, mode, engine, model: modelPick || choices()[1][mode], repos: scope, context: pageContext(), files });
      input.value = ''; input.style.height = 'auto'; files = []; showFiles();
      await refresh();
    } catch (e) {
      if (e.status === 401) { sessionStorage.removeItem(KEY); showLogin(e.message); }
      else { jobs = jobs.concat([{ id: -1, prompt: text, status: 'failed', error: e.message }]); render(); jobs = jobs.filter(j => j.id !== -1); }
    } finally { sending = false; win.querySelector('#aiw-send').disabled = false; }
  }

  function showFiles(problem) {
    const box = win.querySelector('#aiw-files');
    box.innerHTML = (files.length ? `<div>${files.map((f, i) => `📎 ${esc(f.name)}<span data-drop="${i}">✕</span>`).join('')}</div>` : '') + (problem ? `<div class="aiw-err">${esc(problem)}</div>` : '');
    box.querySelectorAll('[data-drop]').forEach(b => b.onclick = () => { files.splice(Number(b.dataset.drop), 1); showFiles(); });
  }
  // the file reader is shared with the Gemini chat; fetched the first time it is needed
  const attacher = () => window.CCPC_ATTACH ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/js/attach-files.js?v=1'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  function attach(picked) {
    const list = [...picked];
    attacher().then(() => window.CCPC_ATTACH.add(files, list)).then(showFiles, () => showFiles('Could not attach just now. Try again.'));
  }

  function showLogin(note) {
    if (mode === 'help') return;   // Gyany needs no extra sign-in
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

  function fillModels() {
    const sel = win && win.querySelector('#aiw-model'); if (!sel || mode === 'help') return;
    const [list, def] = choices(), want = modelPick || def[mode];
    sel.innerHTML = list.map(m => `<option value="${m}" ${m === want ? 'selected' : ''}>${esc(MODEL_LABEL[m] || m)}${m === def[mode] ? ' (default)' : ''}</option>`).join('');
  }
  function applyMode() {
    win.querySelectorAll('[data-mode]').forEach(m => m.classList.toggle('on', m.dataset.mode === mode));
    input.placeholder = mode === 'change' ? 'Describe the change…' : 'Ask about this page…';
    fillModels();
  }

  // Puts the right part of the window on screen for the current tab: Gyany, the sign-in form, or the AI chat.
  function show() {
    const help = mode === 'help', login = win.querySelector('#aiw-login');
    win.querySelector('#aiw-gy').style.display = help ? 'flex' : 'none';
    win.querySelector('#aiw-chip').style.display = help ? 'none' : '';
    if (help) {
      if (login) login.remove();
      win.querySelector('#aiw-main').style.display = 'none';
      if (win.classList.contains('open')) window.GYANY.shown();
    } else if (!token()) showLogin('');
    else {
      if (login) login.remove();
      win.querySelector('#aiw-main').style.display = 'flex';
      if (win.classList.contains('open')) { refresh(); setTimeout(() => input.focus(), 50); }
    }
    render();
  }
  function open(wanted) {
    win.classList.add('open'); unread = false; btn.classList.remove('unread');
    if (wanted && wanted !== mode) { mode = wanted; modelPick = null; applyMode(); }
    show();
  }
  function takeInGyany(tries) {
    const G = window.GYANY;
    if (G && G.dock && G.dock(win.querySelector('#aiw-gy'), { open: () => open('help'), close })) {
      gyany = true;
      win.querySelector('[data-mode=help]').hidden = false;
      win.querySelector('header .t').textContent = 'Gyany + AI Assistant';
      btn.title = 'Gyany + AI Assistant'; btn.setAttribute('aria-label', 'Open Gyany and the AI assistant');
      if (!win.classList.contains('open')) { mode = 'help'; applyMode(); }
    } else if (tries > 0) setTimeout(() => takeInGyany(tries - 1), 500);
  }
  const close = () => { win.classList.remove('open'); win.style.height = win.style.top = win.style.bottom = ''; };


  // Phone only: the round chat button can be dragged out of the way (the spot is remembered), slides half off the
  // screen edge when idle (first tap brings it back, the next tap opens the chat) and hides while a text box is
  // being typed in, so it never covers buttons the person needs.
  function fabMove(btn, key) {
    const mq = window.matchMedia('(max-width:600px)');
    let idle = null, st = null, quiet = 0;
    const place = (r, b) => { btn.style.right = r + 'px'; btn.style.bottom = b + 'px'; };
    const fit = () => {
      if (!mq.matches) return;
      const r = parseFloat(btn.style.right), b = parseFloat(btn.style.bottom); if (isNaN(r) || isNaN(b)) return;
      const w = btn.offsetWidth || 46, h = btn.offsetHeight || 46;
      place(Math.min(Math.max(4, r), innerWidth - w - 4), Math.min(Math.max(4, b), innerHeight - h - 4));
    };
    try { const p = JSON.parse(localStorage.getItem(key) || 'null'); if (p && mq.matches && isFinite(p.r) && isFinite(p.b)) place(p.r, p.b); } catch (_) { /* ignore */ }
    fit(); window.addEventListener('resize', fit);
    const chatOpen = () => !!document.querySelector('#gy-win.open,#aiw-win.open');
    const arm = () => {
      clearTimeout(idle); btn.classList.remove('fab-peek');
      if (!mq.matches) return;
      idle = setTimeout(() => {
        if (chatOpen() || btn.classList.contains('pulse') || st) return arm();
        btn.style.setProperty('--peek', (btn.getBoundingClientRect().left + 23 < innerWidth / 2 ? -58 : 58) + '%');
        btn.classList.add('fab-peek');
      }, 4500);
    };
    btn.addEventListener('pointerdown', e => {
      btn._wasPeek = btn.classList.contains('fab-peek'); arm();
      if (!mq.matches) return;
      const cs = getComputedStyle(btn);
      st = { x: e.clientX, y: e.clientY, r: parseFloat(cs.right) || 16, b: parseFloat(cs.bottom) || 16, moved: false, id: e.pointerId };
    });
    btn.addEventListener('pointermove', e => {
      if (!st || e.pointerId !== st.id) return;
      const dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.moved && Math.abs(dx) + Math.abs(dy) < 10) return;
      if (!st.moved) { st.moved = true; try { btn.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ } }
      place(st.r - dx, st.b - dy); fit();
    });
    const end = () => {
      if (st && st.moved) {
        quiet = Date.now() + 400;
        try { localStorage.setItem(key, JSON.stringify({ r: parseFloat(btn.style.right), b: parseFloat(btn.style.bottom) })); } catch (_) { /* ignore */ }
      }
      st = null; arm();
    };
    btn.addEventListener('pointerup', end); btn.addEventListener('pointercancel', end);
    btn.addEventListener('click', e => {
      if (Date.now() < quiet) { e.stopImmediatePropagation(); e.preventDefault(); return; }
      if (btn._wasPeek) { btn._wasPeek = false; e.stopImmediatePropagation(); e.preventDefault(); }
    }, true);
    if (!window._fabTyping) {
      window._fabTyping = 1;
      const TXT = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]):not([type=range]),textarea,select,[contenteditable=true]';
      const isField = el => !!(el && el.matches && el.matches(TXT) && !el.closest('#gy-win,#aiw-win,#gy-intro'));
      document.addEventListener('focusin', e => { if (isField(e.target) && mq.matches) document.body.classList.add('fab-typing'); });
      document.addEventListener('focusout', () => setTimeout(() => { if (!isField(document.activeElement)) document.body.classList.remove('fab-typing'); }, 150));
    }
    arm();
  }

  function build() {
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    btn = document.createElement('button'); btn.id = 'aiw-btn'; btn.title = 'AI assistant'; btn.setAttribute('aria-label', 'Open AI assistant');
    btn.innerHTML = ICON + '<span class="dot"></span>';
    win = document.createElement('div'); win.id = 'aiw-win'; win.setAttribute('role', 'dialog'); win.setAttribute('aria-label', 'AI assistant');
    win.innerHTML = `<header><div style="flex:1"><div class="t">AI Assistant</div><div class="s"></div></div>
        <button id="aiw-new" title="New chat" aria-label="New chat">${NEW}</button><button id="aiw-x" title="Close" aria-label="Close">${X}</button></header>
      <div id="aiw-tabs"><button class="md" data-mode="help" hidden title="Gyany explains how to use the portal.">Help</button><button class="md on" data-mode="ask" title="Explains. Cannot change anything.">Ask AI</button><button class="md" data-mode="change" title="Edits the software. You approve before it goes live.">Change</button></div>
      <div id="aiw-chip"></div>
      <div id="aiw-gy"></div>
      <div id="aiw-main" style="display:flex;flex-direction:column;flex:1;min-height:0">
        <div id="aiw-body"></div>
        <div id="aiw-foot">
          <div id="aiw-modes">
            <select id="aiw-engine" aria-label="Claude or Antigravity"><option value="claude">Claude</option><option value="agy">Antigravity</option></select>
            <select id="aiw-model" aria-label="Which AI model"></select>
            <select id="aiw-scope" aria-label="Which app to look at" style="margin-left:0"><option value="t">Teachers app</option><option value="ts">Teachers + Students</option></select></div>
          <div id="aiw-files"></div>
          <input id="aiw-file" type="file" multiple hidden><input id="aiw-cam" type="file" accept="image/*" capture="environment" hidden>
          <div id="aiw-row"><button type="button" class="aiw-add" id="aiw-clip" aria-label="Attach a photo or file" title="Attach a photo or file">📎</button><button type="button" class="aiw-add" id="aiw-snap" aria-label="Take a photo" title="Take a photo">📷</button><textarea id="aiw-in" rows="1" placeholder="Ask about this page…"></textarea><button id="aiw-send" aria-label="Send">${SEND}</button></div>
        </div></div>`;
    document.body.appendChild(btn); document.body.appendChild(win); document.body.classList.add('aiw-on');
    body = win.querySelector('#aiw-body'); input = win.querySelector('#aiw-in');
    fabMove(btn, 'aiw-fab-pos');
    btn.onclick = () => (win.classList.contains('open') ? close() : open());
    win.querySelector('#aiw-x').onclick = close;
    win.querySelector('#aiw-new').onclick = () => { if (mode === 'help') return window.GYANY.clear(); startAfter = jobs.reduce((m, j) => Math.max(m, j.id), startAfter); jobs = []; files = []; showFiles(); render(); };   // fresh chat; past requests stay on the server
    win.querySelector('#aiw-clip').onclick = () => win.querySelector('#aiw-file').click();
    win.querySelector('#aiw-snap').onclick = () => win.querySelector('#aiw-cam').click();
    ['#aiw-file', '#aiw-cam'].forEach(id => { win.querySelector(id).onchange = e => { attach(e.target.files); e.target.value = ''; }; });
    input.onpaste = e => { if (e.clipboardData && e.clipboardData.files.length) { e.preventDefault(); attach(e.clipboardData.files); } };
    const sendBtn = win.querySelector('#aiw-send');
    sendBtn.onclick = send;
    // Tapping Send must not pull focus off the text box: on a phone that closes the keyboard,
    // the layout jumps, and the tap lands on the wrong thing so nothing is sent.
    sendBtn.addEventListener('mousedown', e => e.preventDefault());
    sendBtn.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') e.preventDefault(); });
    // keep the chat (and its Send row) inside the part of the screen the keyboard leaves free
    const vv = window.visualViewport;
    if (vv) {
      const fit = () => {
        if (window.innerWidth < 640 && win.classList.contains('open')) { win.style.height = vv.height + 'px'; win.style.top = vv.offsetTop + 'px'; win.style.bottom = 'auto'; }
        else { win.style.height = ''; win.style.top = ''; win.style.bottom = ''; }
      };
      vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); win.addEventListener('focusin', () => setTimeout(fit, 50));
    }
    win.querySelectorAll('[data-mode]').forEach(m => m.onclick = () => { mode = m.dataset.mode; modelPick = null; applyMode(); show(); });
    win.querySelector('#aiw-model').onchange = e => { modelPick = e.target.value; };
    win.querySelector('#aiw-engine').onchange = e => { engine = e.target.value; modelPick = null; fillModels(); };
    applyMode(); fillModels();
    win.querySelector('#aiw-scope').onchange = e => { scope = e.target.value === 'ts' ? ['teachers', 'students'] : ['teachers']; };
    input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 639) { e.preventDefault(); send(); } };
    input.oninput = () => { input.style.height = 'auto'; input.style.height = Math.min(120, input.scrollHeight) + 'px'; };
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && win.classList.contains('open')) close(); });
    window.addEventListener('hashchange', () => { if (win.classList.contains('open')) win.querySelector('#aiw-chip').textContent = '📍 You are on: ' + pageInfo().title; });
  }

  const start = () => { if (!btn) { build(); takeInGyany(40); } };
  window.AIW = { start, open: wanted => { start(); open(wanted); } };
})();
