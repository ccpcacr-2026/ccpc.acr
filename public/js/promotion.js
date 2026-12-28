// Yearly promotion: upload the class lists, check what will change, apply, undo.
// Mounted on the Import page; the plan itself is made by the server.
(function () {
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PAGE = 60;
  const TABS = [['check', 'To check'], ['blocked', 'Cannot apply'], ['ready', 'Ready'], ['notListed', 'Not in any list'], ['done', 'Already done']];
  const TONE = { ready: 'text-emerald-600', check: 'text-amber-600', blocked: 'text-rose-600', done: 'text-slate-400', notListed: 'text-slate-600' };
  const BTN = 'px-4 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all disabled:opacity-40';
  const INPUT = 'px-3 rounded-xl border border-slate-200 text-xs font-bold';

  function place(p) {
    if (!p) return '—';
    return esc([p.class, p.group, p.section].filter(Boolean).join(' · ')) + ' · roll ' + esc(p.roll || '—');
  }

  function mount(root, io) {
    let sheets = [], plan = null, picked = new Set(), tab = 'check', shown = PAGE, busy = false;
    root.innerHTML = `
      <h3 class="text-base font-black text-slate-800">Yearly promotion</h3>
      <p class="text-xs text-slate-400 font-bold mt-1 mb-3">Choose all the promotion lists together. The sheet title gives the new class; each row gives the new section and roll. Nothing changes until you press Apply.</p>
      <div class="flex flex-wrap items-center gap-3">
        <input type="file" data-files multiple accept=".xlsx,.xls" class="text-xs font-bold" style="max-width:100%;min-height:36px">
        <input data-year inputmode="numeric" placeholder="New year" aria-label="New year" class="${INPUT}" style="min-height:40px;width:110px">
        <button data-check class="${BTN} bg-slate-800 text-white" style="min-height:40px">Check the lists</button>
      </div>
      <div data-out class="mt-3"></div>
      <p class="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-4 mb-1">Earlier promotions</p>
      <div data-history class="flex flex-col gap-2"></div>`;
    const q = s => root.querySelector(s);
    const out = q('[data-out]');
    const fail = msg => { out.innerHTML = `<p class="text-xs font-bold text-rose-600">${esc(msg)}</p>`; };

    async function readFiles(files) {
      await io.xlsx();
      const all = [];
      for (const f of files) {
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
        wb.SheetNames.forEach(n => all.push({ file: f.name, sheet: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }) }));
      }
      return all;
    }

    async function check() {
      const files = [...q('[data-files]').files];
      if (!files.length) return io.toast('Choose the list files first', 'error');
      if (busy) return;
      busy = true;
      out.innerHTML = '<p class="text-xs font-bold text-slate-400">Reading the lists…</p>';
      try {
        sheets = await readFiles(files);
        const res = await io.api('preview_promotion', { sheets, year: q('[data-year]').value.trim() });
        if (!res || res.result !== 'success') return fail(res?.message || 'Could not check the lists.');
        plan = res;
        q('[data-year]').value = res.year;
        picked = new Set(res.rows.filter(r => r.status === 'ready').map(r => r.sid));
        tab = res.tally.check ? 'check' : res.tally.blocked ? 'blocked' : 'ready';
        shown = PAGE;
        draw();
      } catch (e) { fail(e.message || 'Could not read these files.'); }
      finally { busy = false; }
    }

    const list = () => (tab === 'notListed' ? plan.notListed : plan.rows.filter(r => r.status === tab));
    const count = k => (k === 'notListed' ? plan.notListed.length : plan.tally[k]);
    const tickable = () => tab === 'ready' || tab === 'check';

    function rowHtml(r, mobile) {
      if (tab === 'notListed') {
        const where = place(r);
        return mobile
          ? `<div class="border border-slate-200 rounded-2xl p-3"><p class="text-xs font-black text-slate-800">${esc(r.name)}</p><p class="text-[11px] font-bold text-slate-400">${esc(r.sid)}</p><p class="text-xs font-bold text-slate-600 mt-1">${where}</p></div>`
          : `<tr class="border-t border-slate-100"><td></td><td class="py-2 pr-3"><b>${esc(r.name)}</b><div class="text-slate-400">${esc(r.sid)}</div></td><td class="pr-3">${where}</td><td>stays</td><td></td></tr>`;
      }
      const box = tickable() ? `<input type="checkbox" data-sid="${esc(r.sid)}" ${picked.has(r.sid) ? 'checked' : ''} aria-label="Apply ${esc(r.name)}" style="width:20px;height:20px;flex-shrink:0">` : '';
      const notes = r.notes.map(n => `<div class="${TONE[r.status]}">${esc(n)}</div>`).join('');
      const next = place(r.to) + (r.repeat ? ' · repeats' : '');
      return mobile
        ? `<label class="flex gap-3 border border-slate-200 rounded-2xl p-3">${box}<div class="min-w-0 text-xs font-bold"><p class="font-black text-slate-800">${esc(r.name)}</p><p class="text-[11px] text-slate-400">${esc(r.sid)}</p><p class="text-slate-400 mt-1">${place(r.from)}</p><p class="text-slate-800">→ ${next}</p><div class="text-[11px] mt-1">${notes}</div></div></label>`
        : `<tr class="border-t border-slate-100 align-top"><td class="py-2 pr-2">${box}</td><td class="py-2 pr-3"><b>${esc(r.name)}</b><div class="text-slate-400">${esc(r.sid)}</div></td><td class="py-2 pr-3 text-slate-400">${place(r.from)}</td><td class="py-2 pr-3">${next}</td><td class="py-2">${notes}</td></tr>`;
    }

    function draw() {
      const rows = list(), page = rows.slice(0, shown);
      out.innerHTML = `
        ${plan.problems.map(p => `<p class="text-xs font-bold text-rose-600">${esc(p)}</p>`).join('')}
        <div class="flex flex-wrap gap-2 my-2">${TABS.map(([k, label]) => `<button data-tab="${k}" class="${BTN} border ${tab === k ? 'bg-slate-800 text-white border-slate-800' : 'border-slate-200 ' + TONE[k]}" style="min-height:40px">${label} ${count(k)}</button>`).join('')}</div>
        ${tickable() && rows.length ? `<div class="flex gap-2 mb-2"><button data-all class="${BTN} border border-slate-200 text-slate-600" style="min-height:36px">Tick all here</button><button data-none class="${BTN} border border-slate-200 text-slate-600" style="min-height:36px">Untick all here</button></div>` : ''}
        ${!rows.length ? '<p class="text-xs font-bold text-slate-400">Nothing here.</p>' : `
          <div class="hidden md:block" style="max-height:60vh;overflow:auto"><table class="w-full text-left text-xs font-bold text-slate-700"><thead><tr class="text-[10px] uppercase tracking-widest text-slate-400"><th></th><th>Student</th><th>Now</th><th>After</th><th>Note</th></tr></thead><tbody>${page.map(r => rowHtml(r, false)).join('')}</tbody></table></div>
          <div class="md:hidden flex flex-col gap-2">${page.map(r => rowHtml(r, true)).join('')}</div>`}
        ${rows.length > shown ? `<button data-more class="${BTN} border border-slate-200 text-slate-600 mt-2" style="min-height:40px">Show more (${rows.length - shown})</button>` : ''}
        <div class="mt-3"><button data-apply class="${BTN} bg-blue-600 text-white w-full md:w-auto" style="min-height:44px" ${picked.size ? '' : 'disabled'}>Apply to ${picked.size} students</button></div>`;
    }

    async function apply(button) {
      if (busy || !picked.size) return;
      if (!window.confirm(`Move ${picked.size} students to their ${plan.year} class, section and roll? You can undo it from "Earlier promotions".`)) return;
      busy = true; button.disabled = true; button.textContent = 'Applying…';
      try {
        const res = await io.api('apply_promotion', { sheets, year: plan.year, ids: [...picked] });
        if (!res || res.result !== 'success') { io.toast(res?.message || 'Could not apply.', 'error'); draw(); return; }
        out.innerHTML = `<p class="text-sm font-black text-emerald-600">Done. ${esc(res.updated)} students moved.</p>`;
        plan = null;
        history();
      } catch (e) { io.toast('No answer from the server. Check "Earlier promotions" before trying again.', 'error'); history(); draw(); }
      finally { busy = false; }
    }

    async function history() {
      const box = q('[data-history]');
      const res = await io.api('list_promotions').catch(() => null);
      if (!res || res.result !== 'success') { box.innerHTML = `<p class="text-xs font-bold text-slate-400">${esc(res?.message || 'Could not load.')}</p>`; return; }
      box.innerHTML = res.batches.length ? res.batches.map(b => `
        <div class="flex flex-wrap items-center gap-2 border border-slate-200 rounded-2xl p-3">
          <div class="flex-1 min-w-0 text-xs font-bold"><p class="font-black text-slate-800">${esc(b.session)} · ${esc(b.students)} students</p><p class="text-slate-400">${esc(new Date(b.created_at).toLocaleString())} by ${esc(b.created_by)}</p></div>
          ${b.undone_at ? '<span class="text-[10px] font-black uppercase text-slate-400">Undone</span>' : `<button data-undo="${esc(b.id)}" data-n="${esc(b.students)}" class="${BTN} border border-rose-200 text-rose-600" style="min-height:40px">Undo</button>`}
        </div>`).join('') : '<p class="text-xs font-bold text-slate-400">None yet.</p>';
    }

    root.onclick = async e => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.hasAttribute('data-check')) return check();
      if (t.hasAttribute('data-undo')) {
        if (!window.confirm(`Put these ${t.dataset.n} students back where they were? Anyone moved since then is left alone.`)) return;
        t.disabled = true;
        const res = await io.api('undo_promotion', { batch: Number(t.dataset.undo) }).catch(() => null);
        if (res?.result === 'success') io.toast(`${res.restored} put back, ${res.kept} left as they are`, 'success');
        else io.toast(res?.message || 'Could not undo.', 'error');
        return history();
      }
      if (!plan) return;
      if (t.dataset.tab) { tab = t.dataset.tab; shown = PAGE; return draw(); }
      if (t.hasAttribute('data-more')) { shown += PAGE * 3; return draw(); }
      if (t.hasAttribute('data-all')) { list().forEach(r => picked.add(r.sid)); return draw(); }
      if (t.hasAttribute('data-none')) { list().forEach(r => picked.delete(r.sid)); return draw(); }
      if (t.hasAttribute('data-apply')) return apply(t);
    };
    // Table and cards both hold a box for the same student: keep them together.
    root.onchange = e => {
      const sid = e.target.dataset && e.target.dataset.sid;
      if (!sid) return;
      if (e.target.checked) picked.add(sid); else picked.delete(sid);
      root.querySelectorAll(`input[data-sid="${CSS.escape(sid)}"]`).forEach(i => { i.checked = e.target.checked; });
      const b = q('[data-apply]');
      b.textContent = `Apply to ${picked.size} students`;
      b.disabled = !picked.size;
    };
    history();
  }

  window.CCPC_PROMOTION = { mount };
})();
