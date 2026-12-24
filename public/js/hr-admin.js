/* HR Admin (sidebar): job circulars with a form HR designs, a public link people apply through with their mobile number
   and an SMS code, and the list of applicants. window.CCPCHrAdmin.mount(el, ctx).
   Server: app/api/exec/route.js (hrListCirculars, hrGetCircular, hrSaveCircular, hrSetCircularStatus, hrDeleteCircular,
   hrListApplications, hrSetApplication, hrTemplate). The applicant page: app/hr-apply/[id]/route.js.
   ctx: { call(fn, ...args), me(), toast(text, type), confirm(text) -> Promise<boolean>, origin, canEdit } */
(function () {
  'use strict';

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TYPES = [['text', 'Short answer'], ['textarea', 'Long answer'], ['number', 'Number'], ['date', 'Date'], ['select', 'Dropdown'], ['radio', 'Choose one'], ['checkbox', 'Tick box'], ['photo', 'Photo upload'], ['signature', 'Signature upload'], ['table', 'Table (grid)'], ['heading', 'Section title']];
  const COLTYPES = [['text', 'Text'], ['number', 'Number'], ['date', 'Date']];
  const STATUS = { submitted: ['New', 'bg-slate-100 text-slate-600'], shortlisted: ['Shortlisted', 'bg-blue-50 text-blue-700'], interview: ['Interview', 'bg-amber-50 text-amber-700'], selected: ['Selected', 'bg-emerald-50 text-emerald-700'], rejected: ['Not selected', 'bg-red-50 text-red-600'] };
  const CSTATUS = { draft: ['Draft', 'bg-slate-100 text-slate-600'], open: ['Open', 'bg-emerald-50 text-emerald-700'], closed: ['Closed', 'bg-red-50 text-red-600'] };
  const inp = 'w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-800 outline-none focus:border-blue-500';
  const btn = (c) => `px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-widest ${c}`;

  let ctx = null, box = null;
  let view = 'list';              // list | edit | people
  let list = [], cur = null, apps = [], filter = '', q = '', open = null, busy = false;

  const LINK = () => `${ctx.origin}/hr-apply`; // one address for everyone: it lists every open circular, plus the applicant's profile and applications
  const chip = (map, k) => { const [t, c] = map[k] || [k, 'bg-slate-100 text-slate-600']; return `<span class="px-2 py-0.5 rounded-md text-[10px] font-black ${c}">${esc(t)}</span>`; };
  const call = async (fn, ...a) => { const r = await ctx.call(fn, ctx.me(), ...a); if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Something went wrong.'); return r; };
  const fail = e => ctx.toast((e && e.message) || 'Something went wrong.', 'error');
  const fmt = d => d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';

  /* ───────── circular list ───────── */
  function drawList() {
    const rows = list.map(c => `
      <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4" data-card="${esc(c.id)}">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="font-black text-slate-800 text-sm truncate">${esc(c.post_name || c.title)}</p>
            <p class="text-[11px] text-slate-400 font-bold truncate">${esc(c.title)}${c.deadline ? ' · last date ' + esc(fmt(c.deadline)) : ''}</p>
          </div>
          ${chip(CSTATUS, c.status)}
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" data-act="people" data-id="${esc(c.id)}" class="${btn('bg-blue-600 text-white')}">Applicants (${c.applications}${c.unreviewed ? ', ' + c.unreviewed + ' new' : ''})</button>
          ${ctx.canEdit ? `<button type="button" data-act="edit" data-id="${esc(c.id)}" class="${btn('bg-slate-100 text-slate-700')}">Edit</button>` : ''}
          ${ctx.canEdit && c.status === 'open' ? `<button type="button" data-act="status" data-to="closed" data-id="${esc(c.id)}" class="${btn('bg-amber-50 text-amber-700')}">Close</button>` : ''}
          ${ctx.canEdit && c.status !== 'open' ? `<button type="button" data-act="status" data-to="open" data-id="${esc(c.id)}" class="${btn('bg-emerald-50 text-emerald-700')}">${c.status === 'closed' ? 'Reopen' : 'Open'}</button>` : ''}
          ${ctx.canEdit ? `<button type="button" data-act="del" data-id="${esc(c.id)}" class="text-[11px] font-black text-red-500 px-2">Delete</button>` : ''}
        </div>
      </div>`).join('');
    box.innerHTML = `
      <div class="max-w-4xl space-y-4">
        <div class="flex items-center justify-between gap-3">
          <div><h3 class="text-base font-black text-slate-800">Job circulars</h3><p class="text-xs text-slate-500">Every open circular appears on one applicant page. People sign in with their mobile number to choose a post, fill their profile and apply.</p></div>
          ${ctx.canEdit ? `<button type="button" data-act="new" class="${btn('bg-emerald-600 text-white')} shrink-0">New circular</button>` : ''}
        </div>
        <div class="rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0"><p class="text-[11px] font-black text-blue-700 uppercase tracking-wide">Applicant link (always the same)</p><p class="text-sm font-black text-slate-800 break-all">${esc(LINK())}</p></div>
          <button type="button" data-act="copy" class="${btn('bg-blue-600 text-white')} shrink-0">Copy link</button>
        </div>
        ${rows || '<p class="py-16 text-center text-sm font-bold text-slate-400">No circulars yet.</p>'}
      </div>`;
  }

  /* ───────── form designer ───────── */
  const blank = () => ({ id: '', title: '', post_name: '', description: '', deadline: '', fee: '', status: 'draft', fields: [] });
  const newId = () => 'q' + Math.random().toString(36).slice(2, 7);

  function colEditor(f, fi) {
    const cols = (f.columns || []).map((c, ci) => `
      <div class="flex gap-2 items-center">
        <input class="${inp}" data-col="${fi}.${ci}.label" value="${esc(c.label)}" placeholder="Column name" aria-label="Column name">
        <select class="${inp} !w-28" data-col="${fi}.${ci}.type" aria-label="Column type">${COLTYPES.map(([v, l]) => `<option value="${v}" ${c.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button type="button" data-act="coldel" data-f="${fi}" data-c="${ci}" class="text-red-500 text-xs font-black px-1" aria-label="Remove column">✕</button>
      </div>`).join('');
    const fixed = Array.isArray(f.rowLabels) && f.rowLabels.length;
    return `
      <div class="mt-3 space-y-2">
        <p class="text-[11px] font-black text-slate-600">Columns</p>${cols}
        ${(f.columns || []).length < 8 ? `<button type="button" data-act="coladd" data-f="${fi}" class="text-[11px] font-black text-blue-600">+ Add column</button>` : ''}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div><p class="text-[11px] font-black text-slate-600 mb-1">Rows</p>
            <select class="${inp}" data-rowmode="${fi}"><option value="count" ${fixed ? '' : 'selected'}>Applicant fills up to N lines</option><option value="labels" ${fixed ? 'selected' : ''}>Fixed named rows</option></select></div>
          <div>${fixed
            ? `<p class="text-[11px] font-black text-slate-600 mb-1">Row names (one per line)</p><textarea rows="4" class="${inp}" data-rowlabels="${fi}">${esc(f.rowLabels.join('\n'))}</textarea>`
            : `<p class="text-[11px] font-black text-slate-600 mb-1">Number of lines</p><input type="number" min="1" max="20" class="${inp}" data-rows="${fi}" value="${esc(f.rows || 3)}">`}</div>
        </div>
      </div>`;
  }

  function fieldCard(f, i) {
    const n = cur.fields.length;
    const choice = f.type === 'select' || f.type === 'radio';
    return `
      <div class="rounded-xl border border-slate-200 bg-slate-50/60 p-3 ${f.type === 'heading' ? 'border-l-4 border-l-blue-500' : ''}">
        <div class="flex flex-wrap gap-2 items-center">
          <span class="text-[10px] font-black text-slate-400 w-5">${i + 1}</span>
          <select class="${inp} !w-40" data-ftype="${i}" aria-label="Question type">${TYPES.map(([v, l]) => `<option value="${v}" ${f.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <input class="${inp} flex-1 min-w-[160px]" data-flabel="${i}" value="${esc(f.label)}" placeholder="${f.type === 'heading' ? 'Section title' : 'Question'}" aria-label="Question text">
          <span class="flex items-center gap-1 ml-auto">
            <button type="button" data-act="up" data-f="${i}" ${i === 0 ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-black disabled:opacity-30" aria-label="Move up">↑</button>
            <button type="button" data-act="down" data-f="${i}" ${i === n - 1 ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-black disabled:opacity-30" aria-label="Move down">↓</button>
            <button type="button" data-act="fdel" data-f="${i}" class="px-2 py-1 rounded-lg bg-white border border-red-200 text-red-500 text-xs font-black" aria-label="Delete question">✕</button>
          </span>
        </div>
        ${f.type === 'heading' ? '' : `
        <div class="mt-2 flex flex-wrap gap-3 items-center">
          <label class="flex items-center gap-1.5 text-[11px] font-black text-slate-600"><input type="checkbox" data-freq="${i}" ${f.required ? 'checked' : ''}> Required</label>
          <input class="${inp} flex-1 min-w-[160px]" data-fhelp="${i}" value="${esc(f.help || '')}" placeholder="Small hint under the question (optional)" aria-label="Hint">
        </div>`}
        ${choice ? `<div class="mt-2"><p class="text-[11px] font-black text-slate-600 mb-1">Choices (one per line)</p><textarea rows="3" class="${inp}" data-fopts="${i}">${esc((f.options || []).join('\n'))}</textarea></div>` : ''}
        ${f.type === 'table' ? colEditor(f, i) : ''}
      </div>`;
  }

  function drawEdit() {
    box.innerHTML = `
      <div class="max-w-3xl space-y-4">
        <button type="button" data-act="back" class="text-[11px] font-black text-blue-600">← All circulars</button>
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
          <h3 class="text-base font-black text-slate-800">${cur.id ? 'Edit circular' : 'New circular'}</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label class="text-[11px] font-black text-slate-600 block mb-1" for="ha-post">Name of the post</label><input id="ha-post" class="${inp}" value="${esc(cur.post_name)}" placeholder="e.g. Assistant Teacher (English)"></div>
            <div><label class="text-[11px] font-black text-slate-600 block mb-1" for="ha-title">Circular title</label><input id="ha-title" class="${inp}" value="${esc(cur.title)}" placeholder="e.g. Teacher recruitment 2027"></div>
            <div><label class="text-[11px] font-black text-slate-600 block mb-1" for="ha-dead">Last date to apply</label><input id="ha-dead" type="date" class="${inp}" value="${esc(cur.deadline || '')}"></div>
            <div><label class="text-[11px] font-black text-slate-600 block mb-1" for="ha-fee">Application fee (BDT)</label><input id="ha-fee" type="number" min="0" max="100000" step="1" inputmode="decimal" class="${inp}" value="${esc(Number(cur.fee) > 0 ? cur.fee : '')}" placeholder="0 = free"><p class="text-[10px] text-slate-400 mt-1">Paid online by SSLCommerz after the applicant sends the form. Needs Administration → Payment Gateway to be on.</p></div>
          </div>
          <div><label class="text-[11px] font-black text-slate-600 block mb-1" for="ha-desc">Notice for applicants (optional)</label><textarea id="ha-desc" rows="3" class="${inp}" placeholder="Requirements, how to apply, documents to bring to the interview">${esc(cur.description)}</textarea></div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h4 class="text-sm font-black text-slate-800">Application form <span class="text-slate-400 font-bold">(${cur.fields.filter(f => f.type !== 'heading').length} questions)</span></h4>
            <button type="button" data-act="template" class="${btn('bg-blue-50 text-blue-700')}">Use the teacher profile form</button>
          </div>
          <p class="text-[11px] text-slate-500 mb-3">The applicant’s mobile number is checked by the SMS code and saved automatically, so do not ask for it.</p>
          <div class="space-y-3">${cur.fields.map(fieldCard).join('') || '<p class="py-8 text-center text-xs font-bold text-slate-400">No questions yet. Add one below or use the teacher profile form.</p>'}</div>
          <div class="mt-3 flex flex-wrap gap-2">
            <button type="button" data-act="fadd" data-t="text" class="${btn('bg-slate-100 text-slate-700')}">+ Question</button>
            <button type="button" data-act="fadd" data-t="table" class="${btn('bg-slate-100 text-slate-700')}">+ Table</button>
            <button type="button" data-act="fadd" data-t="heading" class="${btn('bg-slate-100 text-slate-700')}">+ Section title</button>
          </div>
        </div>
        <div class="flex flex-wrap gap-3 items-center">
          <button type="button" data-act="save" data-to="${cur.status === 'open' ? 'open' : 'draft'}" class="${btn('bg-emerald-600 text-white')}" ${busy ? 'disabled' : ''}>${cur.status === 'open' ? 'Save changes' : 'Save draft'}</button>
          ${cur.status === 'open' ? '' : `<button type="button" data-act="save" data-to="open" class="${btn('bg-blue-600 text-white')}" ${busy ? 'disabled' : ''}>Save and open for applications</button>`}
        </div>
      </div>`;
  }

  function syncHead() {
    const g = id => { const e = box.querySelector('#' + id); return e ? e.value : null; };
    if (g('ha-title') !== null) { cur.title = g('ha-title'); cur.post_name = g('ha-post'); cur.deadline = g('ha-dead'); cur.description = g('ha-desc'); cur.fee = g('ha-fee'); }
  }

  /* ───────── applicants ───────── */
  const nameOf = (a) => {
    const f = (cur.fields || []).find(x => /^(applicant_name|name|full_name)$/.test(x.id)) || (cur.fields || []).find(x => x.type === 'text');
    return (f && a.data && a.data[f.id]) || a.applicant_name || '—';
  };
  const cell = (f, v) => {
    if (f.type === 'checkbox') return v ? 'Yes' : 'No';
    if (f.type === 'table') {
      const rows = Array.isArray(v) ? v : [];
      return rows.map((r, i) => (f.rowLabels ? f.rowLabels[i] + ': ' : '') + f.columns.map(c => r[c.id]).filter(Boolean).join(', ')).filter(s => s.replace(/^[^:]*:\s*/, '')).join(' | ');
    }
    return v == null ? '' : String(v);
  };

  function shownApps() {
    const t = q.trim().toLowerCase();
    return apps.filter(a => (!filter || a.status === filter) && (!t || (nameOf(a) + ' ' + a.phone + ' ' + (a.ref_no || '')).toLowerCase().includes(t)));
  }

  const unpaid = a => (a.payment_state === 'due' ? ' <span class="ml-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-amber-50 text-amber-700">Fee unpaid</span>' : '');
  function payBox(a) {
    if (a.payment_state === 'paid' || !(Number(cur.fee) > 0 || a.payment_state === 'due')) return '';
    if (a.payment_state === 'due') return `<div class="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"><p class="text-xs font-bold text-amber-800">Waiting for the applicant to pay the fee (Tk ${esc(cur.fee)}).</p>${ctx.canEdit ? `<button type="button" data-act="paycancel" data-id="${esc(a.id)}" class="${btn('bg-white text-slate-700 border border-slate-200')}">Cancel request</button>` : ''}</div>`;
    return ctx.canEdit ? `<div class="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"><p class="text-xs font-bold text-slate-600">No fee has been asked from this applicant.</p><button type="button" data-act="payask" data-id="${esc(a.id)}" class="${btn('bg-amber-500 text-white')}">Ask for fee (Tk ${esc(cur.fee)})</button></div>` : '';
  }

  function drawPeople() {
    const rows = shownApps();
    const counts = apps.reduce((m, a) => (m[a.status] = (m[a.status] || 0) + 1, m), {});
    const sel = a => ctx.canEdit
      ? `<select data-astatus="${esc(a.id)}" class="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-black">${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}" ${a.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`
      : chip(STATUS, a.status);
    const table = rows.map(a => `
      <tr class="border-t border-slate-100"><td class="py-2 px-3 text-xs font-black text-slate-500">${esc(a.ref_no || '')}</td>
        <td class="py-2 px-3 text-sm font-black text-slate-800">${esc(nameOf(a))}${unpaid(a)}</td><td class="py-2 px-3 text-xs font-bold text-slate-600">${esc(a.phone)}</td>
        <td class="py-2 px-3 text-xs text-slate-500">${esc(fmt(a.created_at))}</td><td class="py-2 px-3">${sel(a)}</td>
        <td class="py-2 px-3 text-right"><button type="button" data-act="view" data-id="${esc(a.id)}" class="${btn('bg-blue-50 text-blue-700')}">Open</button></td></tr>`).join('');
    const cards = rows.map(a => `
      <div class="bg-white rounded-xl border border-slate-200 p-3">
        <div class="flex items-start justify-between gap-2"><div class="min-w-0"><p class="font-black text-slate-800 text-sm truncate">${esc(nameOf(a))}</p>${unpaid(a)}<p class="text-[11px] text-slate-500 font-bold">${esc(a.phone)} · ${esc(a.ref_no || '')}</p><p class="text-[10px] text-slate-400">${esc(fmt(a.created_at))}</p></div>${sel(a)}</div>
        <button type="button" data-act="view" data-id="${esc(a.id)}" class="${btn('bg-blue-50 text-blue-700')} mt-2 w-full">Open application</button>
      </div>`).join('');
    box.innerHTML = `
      <div class="max-w-5xl space-y-4">
        <button type="button" data-act="back" class="text-[11px] font-black text-blue-600">← All circulars</button>
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div><h3 class="text-base font-black text-slate-800">${esc(cur.post_name || cur.title)}</h3><p class="text-xs text-slate-500">${apps.length} application${apps.length === 1 ? '' : 's'} ${chip(CSTATUS, cur.status)}</p></div>
          <div class="flex gap-2"><button type="button" data-act="copy" data-id="${esc(cur.id)}" class="${btn('bg-slate-100 text-slate-700')}">Copy link</button><button type="button" data-act="csv" class="${btn('bg-slate-100 text-slate-700')}">Download CSV</button></div>
        </div>
        <div class="flex flex-wrap gap-2 items-center">
          <input id="ha-q" type="search" class="${inp} sm:max-w-xs" placeholder="Search name, mobile or reference" value="${esc(q)}" aria-label="Search applicants">
          ${[['', 'All'], ...Object.entries(STATUS).map(([k, [l]]) => [k, l])].map(([k, l]) => `<button type="button" data-act="filter" data-k="${k}" class="px-3 py-1.5 rounded-full text-[11px] font-black ${filter === k ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'}">${l}${k ? ' ' + (counts[k] || 0) : ''}</button>`).join('')}
        </div>
        ${rows.length ? `
        <div class="max-md:hidden bg-white rounded-2xl border border-slate-200 overflow-x-auto"><table class="w-full text-left"><thead><tr class="text-[10px] font-black text-slate-400 uppercase tracking-wide"><th class="py-2 px-3">Ref</th><th class="py-2 px-3">Name</th><th class="py-2 px-3">Mobile</th><th class="py-2 px-3">Applied</th><th class="py-2 px-3">Status</th><th></th></tr></thead><tbody>${table}</tbody></table></div>
        <div class="md:hidden space-y-2">${cards}</div>` : '<p class="py-16 text-center text-sm font-bold text-slate-400">No applications to show.</p>'}
      </div>
      ${open ? detail(apps.find(a => a.id === open)) : ''}`;
  }

  // photos and signatures: signed links are asked for when an application is opened or printed
  const urls = {};
  const isImg = f => f.type === 'photo' || f.type === 'signature';
  async function ensureFiles(a) {
    if (!a) return;
    const need = (cur.fields || []).filter(isImg).map(f => a.data && a.data[f.id]).filter(p => p && !urls[p]);
    if (!need.length) return;
    try { const r = await call('hrFileUrls', need); Object.assign(urls, (r && r.urls) || {}); } catch (_) { /* the picture just stays missing */ }
  }
  const imgTag = (v, h) => (v && urls[v] ? `<img src="${esc(urls[v])}" alt="" style="max-height:${h}px;max-width:100%;object-fit:contain;border:1px solid #ddd;border-radius:6px">` : '');

  function detail(a) {
    if (!a) return '';
    const body = (cur.fields || []).map(f => {
      if (f.type === 'heading') return `<p class="pt-3 text-[11px] font-black text-blue-700 uppercase tracking-wide">${esc(f.label)}</p>`;
      const v = a.data[f.id];
      if (isImg(f)) return `<div><p class="text-[11px] font-black text-slate-500 mb-1">${esc(f.label)}</p>${imgTag(v, f.type === 'photo' ? 150 : 70) || '<span class="text-slate-300">—</span>'}</div>`;
      if (f.type === 'table') {
        const rows = Array.isArray(v) ? v : [];
        return `<div><p class="text-[11px] font-black text-slate-500 mb-1">${esc(f.label)}</p><div class="overflow-x-auto"><table class="w-full text-xs border border-slate-200"><thead><tr class="bg-slate-50">${f.rowLabels ? '<th class="p-1.5 border border-slate-200"></th>' : ''}${f.columns.map(c => `<th class="p-1.5 border border-slate-200 text-left">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr>${f.rowLabels ? `<td class="p-1.5 border border-slate-200 font-black">${esc(f.rowLabels[i] || '')}</td>` : ''}${f.columns.map(c => `<td class="p-1.5 border border-slate-200">${esc(r[c.id])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
      }
      return `<div><p class="text-[11px] font-black text-slate-500">${esc(f.label)}</p><p class="text-sm font-semibold text-slate-800 whitespace-pre-wrap break-words">${esc(cell(f, v)) || '<span class="text-slate-300">—</span>'}</p></div>`;
    }).join('');
    return `
      <div class="fixed inset-0 z-[80] bg-black/50 flex items-end sm:items-center justify-center" data-act="shut">
        <div class="bg-white w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 space-y-3" role="dialog" aria-label="Application">
          <div class="flex items-start justify-between gap-3">
            <div><h4 class="text-base font-black text-slate-800">${esc(nameOf(a))}</h4><p class="text-xs font-bold text-slate-500">${esc(a.phone)} · ${esc(a.ref_no || '')} · ${esc(fmt(a.created_at))}</p>${a.payment && a.payment.status === 'paid' ? `<p class="text-[11px] font-black text-emerald-700">Fee paid: BDT ${esc(a.payment.amount)} · ${esc(a.payment.tran_id)}${a.payment.bank_tran_id ? ' · bank ' + esc(a.payment.bank_tran_id) : ''}</p>` : ''}</div>
            <button type="button" data-act="shut" class="text-slate-400 font-black text-lg px-2" aria-label="Close">✕</button>
          </div>
          ${payBox(a)}
          <div class="space-y-3">${body}</div>
          <div class="pt-3 border-t border-slate-100">
            <label class="text-[11px] font-black text-slate-600 block mb-1" for="ha-note">Note (only HR sees this)</label>
            <textarea id="ha-note" rows="2" class="${inp}" ${ctx.canEdit ? '' : 'disabled'}>${esc(a.note)}</textarea>
            <div class="mt-3 flex flex-wrap gap-2">
              ${ctx.canEdit ? `<button type="button" data-act="note" data-id="${esc(a.id)}" class="${btn('bg-emerald-600 text-white')}">Save note</button>` : ''}
              <button type="button" data-act="print" data-id="${esc(a.id)}" class="${btn('bg-slate-100 text-slate-700')}">Print</button>
            </div>
          </div>
        </div>
      </div>`;
  }

  function printApp(a) {
    const rows = (cur.fields || []).map(f => {
      if (f.type === 'heading') return `<tr><th colspan="2" style="text-align:left;background:#eee">${esc(f.label)}</th></tr>`;
      const v = a.data[f.id];
      if (isImg(f)) return `<tr><td style="width:36%"><b>${esc(f.label)}</b></td><td>${imgTag(v, f.type === 'photo' ? 150 : 60)}</td></tr>`;
      if (f.type === 'table') {
        const r = Array.isArray(v) ? v : [];
        return `<tr><td colspan="2"><b>${esc(f.label)}</b><table style="width:100%;border-collapse:collapse;margin-top:4px"><tr>${f.rowLabels ? '<td style="border:1px solid #444"></td>' : ''}${f.columns.map(c => `<td style="border:1px solid #444"><b>${esc(c.label)}</b></td>`).join('')}</tr>${r.map((x, i) => `<tr>${f.rowLabels ? `<td style="border:1px solid #444"><b>${esc(f.rowLabels[i] || '')}</b></td>` : ''}${f.columns.map(c => `<td style="border:1px solid #444;padding:3px 5px">${esc(x[c.id])}</td>`).join('')}</tr>`).join('')}</table></td></tr>`;
      }
      return `<tr><td style="width:36%"><b>${esc(f.label)}</b></td><td>${esc(cell(f, v))}</td></tr>`;
    }).join('');
    const w = window.open('', '_blank');
    if (!w) return ctx.toast('Allow pop-ups to print.', 'error');
    w.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(nameOf(a))}</title><style>body{font:13px/1.45 Arial,sans-serif;margin:24px;color:#000}table{border-collapse:collapse}td,th{padding:4px 6px;vertical-align:top}.m td{border-bottom:1px solid #bbb}</style>
      <h2 style="text-align:center;margin:0">Chattagram Cantonment Public College</h2><h3 style="text-align:center;margin:4px 0 12px">Profile${cur.post_name ? '' : ''}</h3>
      <p><b>Name of the post:</b> ${esc(cur.post_name || cur.title)} &nbsp;&nbsp; <b>Mobile no:</b> ${esc(a.phone)} &nbsp;&nbsp; <b>Ref:</b> ${esc(a.ref_no || '')}</p>
      <table class="m" style="width:100%">${rows}</table><p style="margin-top:40px">Date: ${esc(fmt(a.created_at))} <span style="float:right">Signature: ______________________</span></p>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  }

  function csv() {
    const fs = (cur.fields || []).filter(f => f.type !== 'heading');
    const e = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const lines = [['Reference', 'Mobile', 'Status', 'Applied', ...fs.map(f => f.label), 'Note'].map(e).join(',')];
    for (const a of apps) lines.push([a.ref_no, a.phone, (STATUS[a.status] || [a.status])[0], fmt(a.created_at), ...fs.map(f => cell(f, a.data[f.id])), a.note].map(e).join(','));
    const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const l = document.createElement('a'); l.href = url; l.download = 'applications-' + (cur.post_name || cur.title || 'circular').replace(/[^\w-]+/g, '_') + '.csv';
    document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /* ───────── actions ───────── */
  async function loadList() {
    const r = await call('hrListCirculars'); list = r.circulars; view = 'list'; drawList();
  }
  async function openPeople(id) {
    const [c, a] = await Promise.all([call('hrGetCircular', id), call('hrListApplications', id)]);
    cur = c.circular; apps = a.applications; filter = ''; q = ''; open = null; view = 'people'; drawPeople();
  }

  async function onClick(e) {
    const t = e.target.closest('[data-act]');
    if (!t || busy) return;
    if (t.dataset.act === 'shut' && e.target !== t && t.classList.contains('fixed')) return;   // a click inside the sheet is not a click on the backdrop
    const act = t.dataset.act, id = t.dataset.id, fi = Number(t.dataset.f), ci = Number(t.dataset.c);
    try {
      if (view === 'edit') syncHead();
      switch (act) {
        case 'new': cur = blank(); view = 'edit'; drawEdit(); break;
        case 'back': await loadList(); break;
        case 'edit': { const r = await call('hrGetCircular', id); cur = r.circular; cur.deadline = cur.deadline || ''; view = 'edit'; drawEdit(); break; }
        case 'people': await openPeople(id); break;
        case 'copy': {
          const url = LINK();
          try { await navigator.clipboard.writeText(url); ctx.toast('Link copied'); } catch (_) { window.prompt('Copy this link', url); }
          break;
        }
        case 'status': {
          if (t.dataset.to === 'closed' && !(await ctx.confirm('Close this circular? People will no longer be able to apply or change their answers.'))) break;
          await call('hrSetCircularStatus', id, t.dataset.to); ctx.toast(t.dataset.to === 'open' ? 'Circular is open' : 'Circular closed'); await loadList(); break;
        }
        case 'del': if (await ctx.confirm('Delete this circular? This cannot be undone.')) { await call('hrDeleteCircular', id); ctx.toast('Deleted'); await loadList(); } break;
        case 'template': {
          if (cur.fields.length && !(await ctx.confirm('Replace the questions below with the teacher profile form?'))) break;
          cur.fields = (await call('hrTemplate')).fields; drawEdit(); break;
        }
        case 'fadd': cur.fields.push(t.dataset.t === 'table' ? { id: newId(), type: 'table', label: '', required: false, help: '', columns: [{ id: 'c1', label: 'Details', type: 'text' }], rows: 3 } : { id: newId(), type: t.dataset.t, label: '', required: false, help: '', options: [] }); drawEdit(); break;
        case 'fdel': cur.fields.splice(fi, 1); drawEdit(); break;
        case 'up': if (fi > 0) { [cur.fields[fi - 1], cur.fields[fi]] = [cur.fields[fi], cur.fields[fi - 1]]; drawEdit(); } break;
        case 'down': if (fi < cur.fields.length - 1) { [cur.fields[fi + 1], cur.fields[fi]] = [cur.fields[fi], cur.fields[fi + 1]]; drawEdit(); } break;
        case 'coladd': cur.fields[fi].columns.push({ id: 'c' + Math.random().toString(36).slice(2, 6), label: '', type: 'text' }); drawEdit(); break;
        case 'coldel': if (cur.fields[fi].columns.length > 1) { cur.fields[fi].columns.splice(ci, 1); drawEdit(); } break;
        case 'save': {
          if (!cur.title.trim()) return ctx.toast('Give the circular a title.', 'error');
          if (cur.fields.some(f => !String(f.label).trim())) return ctx.toast('Every question needs its text.', 'error');
          busy = true;
          try { await call('hrSaveCircular', { ...cur, status: t.dataset.to }); ctx.toast(t.dataset.to === 'open' ? 'Saved. The circular is open.' : 'Saved'); } finally { busy = false; }
          await loadList(); break;
        }
        case 'filter': filter = t.dataset.k; drawPeople(); break;
        case 'view': open = id; await ensureFiles(apps.find(x => x.id === id)); drawPeople(); break;
        case 'shut': open = null; drawPeople(); break;
        case 'note': {
          const note = box.querySelector('#ha-note').value;
          const r = await call('hrSetApplication', id, { note });
          const a = apps.find(x => x.id === id); if (a) a.note = r.application.note; ctx.toast('Note saved'); break;
        }
        case 'payask': case 'paycancel': {
          const r = await call('hrSetPayment', id, t.dataset.act === 'payask' ? 'request' : 'cancel');
          const a = apps.find(x => x.id === id); if (a) a.payment_state = r.payment_state;
          ctx.toast(t.dataset.act === 'payask' ? 'The applicant has been asked to pay.' : 'Fee request cancelled.'); drawPeople(); break;
        }
        case 'print': { const a = apps.find(x => x.id === id); await ensureFiles(a); printApp(a); break; }
        case 'csv': csv(); break;
      }
    } catch (err) { busy = false; fail(err); }
  }

  // Typing and choosing change the working copy without redrawing, so the cursor stays where it is.
  function onInput(e) {
    const el = e.target;
    if (view === 'people') {
      if (el.id === 'ha-q') { q = el.value; const pos = el.selectionStart; drawPeople(); const n = box.querySelector('#ha-q'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }
      return;
    }
    if (view !== 'edit') return;
    const d = el.dataset;
    if (d.flabel != null) cur.fields[+d.flabel].label = el.value;
    else if (d.fhelp != null) cur.fields[+d.fhelp].help = el.value;
    else if (d.fopts != null) cur.fields[+d.fopts].options = el.value.split('\n');
    else if (d.rowlabels != null) cur.fields[+d.rowlabels].rowLabels = el.value.split('\n');
    else if (d.rows != null) cur.fields[+d.rows].rows = Number(el.value);
    else if (d.col) { const [f, c, k] = d.col.split('.'); cur.fields[+f].columns[+c][k] = el.value; }
  }

  async function onChange(e) {
    const el = e.target, d = el.dataset;
    try {
      if (view === 'people' && d.astatus) {
        const r = await call('hrSetApplication', d.astatus, { status: el.value });
        const a = apps.find(x => x.id === d.astatus); if (a) a.status = r.application.status;
        ctx.toast('Status saved'); drawPeople(); return;
      }
      if (view !== 'edit') return;
      if (d.freq != null) cur.fields[+d.freq].required = el.checked;
      else if (d.ftype != null) {
        syncHead();
        const f = cur.fields[+d.ftype]; f.type = el.value;
        if (f.type === 'table' && !f.columns) { f.columns = [{ id: 'c1', label: 'Details', type: 'text' }]; f.rows = 3; }
        if ((f.type === 'select' || f.type === 'radio') && !(f.options || []).length) f.options = ['Option 1', 'Option 2'];
        drawEdit();
      } else if (d.rowmode != null) {
        syncHead();
        const f = cur.fields[+d.rowmode];
        if (el.value === 'labels') { f.rowLabels = ['Row 1', 'Row 2', 'Row 3']; delete f.rows; } else { delete f.rowLabels; f.rows = 3; }
        drawEdit();
      } else if (d.col) { const [f, c, k] = d.col.split('.'); cur.fields[+f].columns[+c][k] = el.value; }
    } catch (err) { fail(err); }
  }

  async function mount(el, c) {
    ctx = c; box = el; view = 'list';
    box.innerHTML = '<p class="py-10 text-center text-xs font-bold text-slate-400">Loading…</p>';
    if (!box.dataset.haWired) {
      box.dataset.haWired = '1';
      box.addEventListener('click', onClick);
      box.addEventListener('input', onInput);
      box.addEventListener('change', onChange);
    }
    try { await loadList(); } catch (err) { box.innerHTML = `<p class="py-16 text-center text-sm font-bold text-red-600">${esc(err.message)}</p>`; }
  }

  window.CCPCHrAdmin = { mount };
})();
