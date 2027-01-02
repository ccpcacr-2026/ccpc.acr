// NCTB Books: the Admin's "Update books from NCTB" button (api/nctb-books). The list itself is drawn by the page.
// mount(host, onList): reads the saved list, gives it to onList, and shows the button to an Admin.
window.CCPCBooks = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const call = async (action, more = {}) => {
    const r = await fetch('/api/nctb-books', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...more }) }).then(x => x.json()).catch(() => null);
    if (!r || r.result !== 'success') throw new Error((r && r.message) || 'No connection. Please try again.');
    return r;
  };
  const phone = window.matchMedia('(max-width: 767px)');
  const day = d => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const bar = job => `<div role="status"><p class="text-sm font-semibold text-slate-700">${esc(job.step)}</p>
    <div class="mt-2 h-2 rounded-full bg-slate-200 overflow-hidden"><div class="h-full bg-blue-600 transition-all" style="width:${Number(job.percent) || 0}%"></div></div></div>`;
  const lines = (title, list) => (list && list.length ? `<details class="mt-1"><summary class="cursor-pointer py-1 text-sm font-semibold text-slate-700">${title}: ${list.length}</summary><ul class="pl-4 text-sm text-slate-600">${list.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : '');
  function result(d) {
    const head = d.same ? `The books are already up to date (${d.year}). All links were checked.`
      : `The ${d.year} books are now in both portals: ${d.changed} ${d.changed === 1 ? 'link' : 'links'} changed, ${d.added.length} ${d.added.length === 1 ? 'book' : 'books'} added.`;
    return `<div role="status"><p class="text-sm font-bold text-emerald-700">${esc(head)}</p>
      ${lines('Added', d.added)}${lines('No longer on the NCTB list', d.removed)}${lines('Not found, earlier links kept', d.kept.map(c => 'Class ' + c))}${lines('Did not open, earlier link kept if there was one', d.broken)}</div>`;
  }

  const BTN = 'rounded-xl bg-blue-600 text-white font-bold disabled:opacity-50';
  const PLAIN = 'rounded-xl border border-slate-300 bg-white text-slate-700 font-bold disabled:opacity-50';
  const linkBox = cls => `<details class="${cls}" data-paste><summary class="cursor-pointer py-2 text-sm font-semibold text-slate-600">Paste NCTB's link</summary>
    <label class="block text-sm text-slate-600" for="nctbLink">Only needed if the button does not find the new year. Open the yearly book list on nctb.gov.bd and copy its address.</label>
    <input id="nctbLink" type="url" inputmode="url" placeholder="https://nctb.gov.bd/…" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base md:text-sm"></details>`;
  const info = s => `<b class="text-slate-800">${esc(s.year)} books</b><span class="text-slate-500"> · last checked ${esc(day(s.checked_at))}</span>`;
  // Two drawings: a strip with the buttons on the right, and for phones a stack with full-width buttons.
  const desk = s => `<div class="rounded-2xl border border-slate-200 bg-white p-4 mt-4">
    <div class="flex items-center gap-3"><p class="flex-1 text-sm">${info(s)}</p>
      ${s.can_undo ? `<button type="button" data-undo class="${PLAIN} px-4 py-2 text-sm">Undo, back to the earlier list</button>` : ''}
      <button type="button" data-go class="${BTN} px-4 py-2 text-sm">Update books from NCTB</button></div>
    ${linkBox('mt-1')}<div data-out class="mt-2"></div></div>`;
  const small = s => `<div class="rounded-2xl border border-slate-200 bg-white p-3 mt-3">
    <p class="text-sm">${info(s)}</p>
    <button type="button" data-go class="${BTN} mt-3 w-full text-base" style="min-height:48px">Update books from NCTB</button>
    <div data-out class="mt-3"></div>${linkBox('mt-1')}
    ${s.can_undo ? `<button type="button" data-undo class="${PLAIN} mt-2 w-full text-sm" style="min-height:44px">Undo, back to the earlier list</button>` : ''}</div>`;

  async function mount(host, onList) {
    let s = await call('list');
    if (s.books) onList(s);
    if (!s.manage || !host || !host.isConnected) return;
    let busy = false, last = '';
    const out = html => { last = html; const o = host.querySelector('[data-out]'); if (o) o.innerHTML = html; };
    const lock = on => { busy = on; host.querySelectorAll('button').forEach(b => { b.disabled = on; }); };
    const draw = () => {
      const typed = host.querySelector('#nctbLink')?.value || '', open = host.querySelector('[data-paste]')?.open;
      host.innerHTML = (phone.matches ? small : desk)(s);
      host.querySelector('#nctbLink').value = typed; host.querySelector('[data-paste]').open = !!open;
      out(last); lock(busy);
      host.querySelector('[data-go]').onclick = () => run(() => call('update_books', { link: host.querySelector('#nctbLink').value.trim() }));
      const u = host.querySelector('[data-undo]');
      if (u) u.onclick = undo;
    };
    const refresh = async () => { s = await call('list'); if (s.books) onList(s); if (host.isConnected) draw(); };
    const fail = e => out(`<p role="alert" class="text-sm font-semibold text-red-600">${esc(e.message)}</p>`);
    async function run(start) {
      lock(true);
      try {
        let { job } = await start();
        while (job && job.running) {
          out(bar(job));
          await new Promise(r => setTimeout(r, 1200));
          if (!host.isConnected) return;
          job = (await call('status')).job;
        }
        if (!job) throw new Error('The server was restarted. Please press the button again.');
        if (job.error) throw new Error(job.error);
        last = result(job.done); busy = false;
        host.querySelector('#nctbLink').value = '';
        await refresh();
      } catch (e) { fail(e); } finally { lock(false); }
    }
    async function undo() {
      lock(true);
      try { const r = await call('undo_books'); last = `<p role="status" class="text-sm font-bold text-emerald-700">The earlier ${esc(r.year)} list is back in both portals.</p>`; busy = false; await refresh(); } catch (e) { fail(e); } finally { lock(false); }
    }
    phone.addEventListener('change', () => { if (host.isConnected) draw(); });
    draw();
    if (s.running) run(() => call('status'));
  }
  return { mount, list: () => call('list') };
})();
