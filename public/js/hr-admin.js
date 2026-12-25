/* HR Admin (sidebar): job circulars with a form HR designs, one public link people apply through with their mobile number
   and an SMS code, and the list of applicants. window.CCPCHrAdmin.mount(el, ctx).
   Server: app/api/exec/route.js (hrListCirculars, hrGetCircular, hrSaveCircular, hrSetCircularStatus, hrDeleteCircular,
   hrListApplications, hrSetApplication, hrSetPayment, hrTemplate, hrFileUrls). The applicant page: app/hr-apply/route.js.
   ctx: { call(fn, ...args), me(), toast(text, type), confirm(text) -> Promise<boolean>, origin, canEdit } */
(function () {
  'use strict';

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TYPES = [['text', 'Short answer'], ['textarea', 'Long answer'], ['radio', 'Choose one'], ['select', 'Dropdown'], ['checkbox', 'Tick box'], ['date', 'Date'], ['number', 'Number'], ['photo', 'Photo upload'], ['signature', 'Signature upload'], ['table', 'Table (grid)'], ['heading', 'Section title']];
  const QUICK = [['text', 'Short answer'], ['textarea', 'Long answer'], ['radio', 'Choose one'], ['select', 'Dropdown'], ['date', 'Date'], ['photo', 'Photo'], ['table', 'Table'], ['heading', 'Section title']];
  const COLTYPES = [['text', 'Text'], ['number', 'Number'], ['date', 'Date']];
  // stage: [label, chip colours, what it means, bar colour]
  const STATUS = {
    submitted: ['New', 'bg-slate-100 text-slate-700', 'Just received. Nobody has looked at it yet.', '#94a3b8'],
    shortlisted: ['Shortlisted', 'bg-blue-50 text-blue-700', 'Looks suitable. Keep these for the next round.', '#3b82f6'],
    interview: ['Interview', 'bg-amber-50 text-amber-700', 'Called for an interview.', '#f59e0b'],
    selected: ['Selected', 'bg-emerald-50 text-emerald-700', 'Offered the post.', '#10b981'],
    rejected: ['Not selected', 'bg-red-50 text-red-600', 'Will not continue. The applicant sees "Not selected".', '#ef4444'],
  };
  const CSTATUS = { draft: ['Draft', 'bg-slate-100 text-slate-600', 'Not visible to applicants yet'], open: ['Open', 'bg-emerald-50 text-emerald-700', 'Accepting applications'], closed: ['Closed', 'bg-red-50 text-red-600', 'No longer accepting applications'] };
  const inp = 'w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
  const btn = c => `inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold transition active:scale-[.98] ${c}`;
  const BLUE = 'bg-blue-600 text-white hover:bg-blue-700', GREEN = 'bg-emerald-600 text-white hover:bg-emerald-700', GREY = 'bg-slate-100 text-slate-700 hover:bg-slate-200', LINE = 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50';
  const IC = {
    plus: '<path d="M12 5v14M5 12h14"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>', qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v3M14 20h3M20 20v1"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.7l6.8-4.4M8.6 13.3l6.8 4.4"/>', ext: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    back: '<path d="M15 6l-6 6 6 6"/>', users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>', bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>', brief: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    dl: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', print: '<path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7"/>',
  };
  const ic = (k, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="shrink-0">${IC[k] || ''}</svg>`;

  let ctx = null, box = null;
  let view = 'list';              // list | edit | people
  let list = [], cur = null, apps = [], filter = '', q = '', open = null, busy = false, qrOpen = false;

  const LINK = () => `${ctx.origin}/hr-apply`; // one address for everyone: it lists every open circular, plus the applicant's profile and applications
  const chip = (map, k) => { const [t, c] = map[k] || [k, 'bg-slate-100 text-slate-600']; return `<span class="px-2.5 py-1 rounded-lg text-xs font-bold ${c}">${esc(t)}</span>`; };
  const call = async (fn, ...a) => { const r = await ctx.call(fn, ctx.me(), ...a); if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Something went wrong.'); return r; };
  const fail = e => ctx.toast((e && e.message) || 'Something went wrong.', 'error');
  const fmt = d => d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
  const daysLeft = d => { if (!d) return null; const t = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }); return Math.round((Date.parse(d) - Date.parse(t)) / 864e5); };
  const dlChip = (c) => {
    if (c.status !== 'open') return '';
    const n = daysLeft(c.deadline);
    if (n === null) return '<span class="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-600">No last date</span>';
    const cls = n < 0 ? 'bg-red-50 text-red-600' : n <= 3 ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600';
    return `<span class="px-2.5 py-1 rounded-lg text-xs font-bold ${cls}">${n < 0 ? 'Last date passed' : n === 0 ? 'Last day today' : n === 1 ? '1 day left' : n + ' days left'}</span>`;
  };
  const feeChip = c => (Number(c.fee) > 0 ? `<span class="px-2.5 py-1 rounded-lg text-xs font-bold bg-sky-50 text-sky-700">Fee Tk ${esc(Number(c.fee))}</span>` : '<span class="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-700">No fee</span>');

  /* ───────── circular list ───────── */
  function guide(openIt) {
    const steps = [
      ['Create a circular', 'Name the post, set the last date and the fee, and design the application form. The ready-made teacher form saves time.', 'doc'],
      ['Open it and share the link', 'Everyone applies through one link. They make an account with their mobile number and an SMS code.', 'share'],
      ['Review the applicants', 'Open each application, check the answers, then move it to Shortlisted, Interview, Selected or Not selected. Applicants see the progress.', 'users'],
      ['Close and download', 'The circular closes by itself after the last date. Download the list as a spreadsheet or print each application.', 'dl'],
    ];
    return `<details data-guide class="rounded-2xl border border-slate-200 bg-white shadow-sm" ${openIt ? 'open' : ''}>
      <summary class="cursor-pointer list-none flex items-center justify-between gap-3 px-4 py-3"><span class="text-sm font-black text-slate-800">How recruitment works <span class="font-semibold text-slate-400">· 4 simple steps</span></span><span class="text-xs font-bold text-blue-600">Show or hide</span></summary>
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 px-4 pb-4">${steps.map((s, i) => `
        <div class="rounded-xl bg-slate-50 border border-slate-100 p-3.5">
          <div class="flex items-center gap-2 mb-1.5"><span class="w-7 h-7 rounded-lg bg-blue-600 text-white grid place-items-center text-xs font-black">${i + 1}</span><span class="text-blue-600">${ic(s[2], 18)}</span></div>
          <p class="text-sm font-black text-slate-800">${s[0]}</p><p class="text-xs text-slate-500 mt-1 leading-relaxed">${s[1]}</p>
        </div>`).join('')}</div>
    </details>`;
  }

  function tile(label, value, hint, tone) {
    const tones = { blue: 'text-blue-700 bg-blue-50', green: 'text-emerald-700 bg-emerald-50', amber: 'text-amber-700 bg-amber-50', slate: 'text-slate-700 bg-slate-100' };
    return `<div class="rounded-2xl bg-white border border-slate-200 shadow-sm p-4"><div class="inline-block rounded-lg px-2 py-0.5 text-[11px] font-bold ${tones[tone]}">${label}</div><p class="text-3xl font-black text-slate-800 mt-2 leading-none">${value}</p><p class="text-xs text-slate-500 mt-1.5">${hint}</p></div>`;
  }

  function pipeline(c) {
    const by = c.by_status || {}, total = c.applications || 0;
    if (!total) return '<p class="text-xs text-slate-400 font-semibold">No applications yet.</p>';
    const order = ['submitted', 'shortlisted', 'interview', 'selected', 'rejected'];
    return `<div class="flex h-2.5 rounded-full overflow-hidden bg-slate-100" role="img" aria-label="Applicants by stage">${order.map(k => (by[k] ? `<span style="width:${(by[k] * 100 / total).toFixed(1)}%;background:${STATUS[k][3]}"></span>` : '')).join('')}</div>
      <p class="mt-2 text-xs text-slate-500 font-semibold flex flex-wrap gap-x-3 gap-y-1">${order.filter(k => by[k]).map(k => `<span><span class="inline-block w-2 h-2 rounded-full mr-1" style="background:${STATUS[k][3]}"></span>${by[k]} ${STATUS[k][0].toLowerCase()}</span>`).join('')}</p>`;
  }

  function circularCard(c) {
    const st = CSTATUS[c.status] || CSTATUS.draft;
    const border = c.status === 'open' ? 'border-l-emerald-500' : c.status === 'closed' ? 'border-l-red-300' : 'border-l-slate-300';
    return `
      <div class="bg-white rounded-2xl border border-slate-200 border-l-4 ${border} shadow-sm p-4 sm:p-5" data-card="${esc(c.id)}">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="font-black text-slate-800 text-base leading-snug">${esc(c.post_name || c.title)}</p>
            <p class="text-sm text-slate-500 font-semibold">${esc(c.title)}${c.deadline ? ' · last date ' + esc(fmt(c.deadline)) : ''}</p>
          </div>
          <div class="flex flex-wrap justify-end gap-1.5 shrink-0">${chip(CSTATUS, c.status)}${dlChip(c)}${feeChip(c)}</div>
        </div>
        <p class="mt-1 text-xs text-slate-400 font-semibold">${st[2]}${c.status === 'draft' ? '. Open it when the form is ready.' : ''}</p>
        <div class="mt-4">${pipeline(c)}</div>
        ${c.fees_due ? `<p class="mt-2 text-xs font-bold text-amber-700">${c.fees_due} applicant${c.fees_due === 1 ? '' : 's'} still need${c.fees_due === 1 ? 's' : ''} to pay the fee.</p>` : ''}
        <div class="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" data-act="people" data-id="${esc(c.id)}" class="${btn(BLUE)}">${ic('users', 17)} Review applicants (${c.applications})${c.unreviewed ? `<span class="ml-1 px-1.5 py-0.5 rounded-md bg-white/25 text-xs">${c.unreviewed} new</span>` : ''}</button>
          ${ctx.canEdit ? `<button type="button" data-act="edit" data-id="${esc(c.id)}" class="${btn(GREY)}">Edit circular</button>` : ''}
          ${ctx.canEdit && c.status === 'open' ? `<button type="button" data-act="status" data-to="closed" data-id="${esc(c.id)}" class="${btn('bg-amber-50 text-amber-700 hover:bg-amber-100')}">Close it</button>` : ''}
          ${ctx.canEdit && c.status !== 'open' ? `<button type="button" data-act="status" data-to="open" data-id="${esc(c.id)}" class="${btn('bg-emerald-50 text-emerald-700 hover:bg-emerald-100')}">${c.status === 'closed' ? 'Reopen' : 'Open for applications'}</button>` : ''}
          ${ctx.canEdit ? `<button type="button" data-act="del" data-id="${esc(c.id)}" class="ml-auto text-xs font-bold text-red-500 hover:text-red-700 px-2 py-2">Delete</button>` : ''}
        </div>
      </div>`;
  }

  function linkCard() {
    return `
      <div class="rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50 to-white p-4 sm:p-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-xs font-bold text-blue-700 flex items-center gap-1.5">${ic('link', 15)} Applicant link · the same for every circular</p>
            <p class="text-base font-black text-slate-800 break-all mt-0.5">${esc(LINK())}</p>
            <p class="text-xs text-slate-500 mt-1">Put it on your notice, Facebook page or WhatsApp. Applicants see every open post there.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button type="button" data-act="copy" class="${btn(BLUE)}">${ic('copy', 16)} Copy link</button>
            <button type="button" data-act="wa" class="${btn('bg-green-600 text-white hover:bg-green-700')}">${ic('share', 16)} WhatsApp</button>
            <button type="button" data-act="qr" class="${btn(LINE)}">${ic('qr', 16)} QR code</button>
            <a href="${esc(LINK())}" target="_blank" rel="noopener" class="${btn(LINE)}">${ic('ext', 16)} Preview</a>
          </div>
        </div>
      </div>`;
  }

  function drawList() {
    const order = { open: 0, draft: 1, closed: 2 };
    const sorted = [...list].sort((a, b) => (order[a.status] - order[b.status]));
    const openN = list.filter(c => c.status === 'open').length;
    const total = list.reduce((n, c) => n + c.applications, 0);
    const fresh = list.reduce((n, c) => n + c.unreviewed, 0);
    const fees = list.reduce((n, c) => n + (c.fees_due || 0), 0);
    box.innerHTML = `
      <div class="max-w-5xl space-y-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div><h3 class="text-xl font-black text-slate-800 tracking-tight">Recruitment</h3><p class="text-sm text-slate-500 mt-0.5">Post a job, share one link, and review the people who apply.</p></div>
          ${ctx.canEdit ? `<button type="button" data-act="new" class="${btn(GREEN)}">${ic('plus', 17)} New circular</button>` : ''}
        </div>
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          ${tile('Open circulars', openN, openN ? 'Taking applications now' : 'None open right now', 'green')}
          ${tile('Applications', total, 'Received so far, all circulars', 'blue')}
          ${tile('Waiting for review', fresh, fresh ? 'New, nobody has looked yet' : 'You are all caught up', fresh ? 'amber' : 'slate')}
          ${tile('Fees not paid', fees, fees ? 'Applicants who must still pay' : 'Nothing is waiting', fees ? 'amber' : 'slate')}
        </div>
        ${guide(!list.length)}
        ${linkCard()}
        <div class="space-y-3">
          <p class="text-sm font-black text-slate-700">Your circulars <span class="text-slate-400 font-semibold">(${list.length})</span></p>
          ${sorted.map(circularCard).join('') || `
            <div class="rounded-2xl border-2 border-dashed border-slate-300 bg-white py-14 px-6 text-center">
              <div class="mx-auto w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 grid place-items-center">${ic('brief', 28)}</div>
              <p class="mt-4 text-base font-black text-slate-800">No circulars yet</p>
              <p class="text-sm text-slate-500 mt-1 max-w-md mx-auto">Create your first circular. You will name the post, set the last date, and choose the questions applicants answer.</p>
              ${ctx.canEdit ? `<button type="button" data-act="new" class="${btn(GREEN)} mt-5">${ic('plus', 17)} Create the first circular</button>` : ''}
            </div>`}
        </div>
      </div>
      ${qrOpen ? qrModal() : ''}`;
    if (qrOpen) drawQr();
  }

  function qrModal() {
    return `<div class="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4" data-act="qrshut">
      <div class="bg-white rounded-3xl p-6 w-full max-w-sm text-center space-y-3" role="dialog" aria-label="QR code of the applicant link">
        <h4 class="text-base font-black text-slate-800">Scan to apply</h4>
        <p class="text-xs text-slate-500">Print this on the notice board. Phones open the applicant page when they scan it.</p>
        <canvas id="ha-qr" class="mx-auto rounded-xl border border-slate-100" width="260" height="260"></canvas>
        <p class="text-xs font-bold text-slate-500 break-all">${esc(LINK())}</p>
        <div class="flex justify-center gap-2"><button type="button" data-act="qrsave" class="${btn(BLUE)}">${ic('dl', 16)} Save picture</button><button type="button" data-act="qrshut" class="${btn(GREY)}">Close</button></div>
      </div></div>`;
  }
  function drawQr() {
    const c = box.querySelector('#ha-qr');
    if (!c) return;
    if (window.QRCode && window.QRCode.toCanvas) window.QRCode.toCanvas(c, LINK(), { width: 260, margin: 2 }, () => {});
    else c.replaceWith(Object.assign(document.createElement('p'), { className: 'text-xs font-bold text-red-500', textContent: 'The QR maker did not load. Check the internet connection and try again.' }));
  }

  /* ───────── form designer ───────── */
  const blank = () => ({ id: '', title: '', post_name: '', description: '', deadline: '', fee: '', status: 'draft', fields: [] });
  const newId = () => 'q' + Math.random().toString(36).slice(2, 7);

  function colEditor(f, fi) {
    const cols = (f.columns || []).map((c, ci) => `
      <div class="flex gap-2 items-center">
        <input class="${inp}" data-col="${fi}.${ci}.label" value="${esc(c.label)}" placeholder="Column name" aria-label="Column name">
        <select class="${inp} !w-28" data-col="${fi}.${ci}.type" aria-label="Column type">${COLTYPES.map(([v, l]) => `<option value="${v}" ${c.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button type="button" data-act="coldel" data-f="${fi}" data-c="${ci}" class="text-red-500 text-sm font-black px-2" aria-label="Remove column">✕</button>
      </div>`).join('');
    const fixed = Array.isArray(f.rowLabels) && f.rowLabels.length;
    return `
      <div class="mt-3 space-y-2">
        <p class="text-xs font-bold text-slate-600">Columns</p>${cols}
        ${(f.columns || []).length < 8 ? `<button type="button" data-act="coladd" data-f="${fi}" class="text-xs font-bold text-blue-600">+ Add column</button>` : ''}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div><p class="text-xs font-bold text-slate-600 mb-1">Rows</p>
            <select class="${inp}" data-rowmode="${fi}"><option value="count" ${fixed ? '' : 'selected'}>Applicant fills up to N lines</option><option value="labels" ${fixed ? 'selected' : ''}>Fixed named rows</option></select></div>
          <div>${fixed
            ? `<p class="text-xs font-bold text-slate-600 mb-1">Row names (one per line)</p><textarea rows="4" class="${inp}" data-rowlabels="${fi}">${esc(f.rowLabels.join('\n'))}</textarea>`
            : `<p class="text-xs font-bold text-slate-600 mb-1">Number of lines</p><input type="number" min="1" max="20" class="${inp}" data-rows="${fi}" value="${esc(f.rows || 3)}">`}</div>
        </div>
      </div>`;
  }

  function fieldCard(f, i) {
    const n = cur.fields.length;
    const choice = f.type === 'select' || f.type === 'radio';
    return `
      <div class="rounded-xl border border-slate-200 ${f.type === 'heading' ? 'bg-blue-50/50 border-l-4 border-l-blue-500' : 'bg-slate-50/60'} p-3">
        <div class="flex flex-wrap gap-2 items-center">
          <span class="text-xs font-black text-slate-400 w-5">${i + 1}</span>
          <select class="${inp} !w-44" data-ftype="${i}" aria-label="Question type">${TYPES.map(([v, l]) => `<option value="${v}" ${f.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <input class="${inp} flex-1 min-w-[180px]" data-flabel="${i}" value="${esc(f.label)}" placeholder="${f.type === 'heading' ? 'Section title, for example Education' : 'Type the question, for example Date of birth'}" aria-label="Question text">
          <span class="flex items-center gap-1 ml-auto">
            <button type="button" data-act="up" data-f="${i}" ${i === 0 ? 'disabled' : ''} class="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-sm font-black disabled:opacity-30" aria-label="Move up">↑</button>
            <button type="button" data-act="down" data-f="${i}" ${i === n - 1 ? 'disabled' : ''} class="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-sm font-black disabled:opacity-30" aria-label="Move down">↓</button>
            <button type="button" data-act="fdel" data-f="${i}" class="px-2.5 py-1.5 rounded-lg bg-white border border-red-200 text-red-500 text-sm font-black" aria-label="Delete question">✕</button>
          </span>
        </div>
        ${f.type === 'heading' ? '' : `
        <div class="mt-2 flex flex-wrap gap-3 items-center">
          <label class="flex items-center gap-1.5 text-xs font-bold text-slate-600"><input type="checkbox" data-freq="${i}" ${f.required ? 'checked' : ''}> Applicant must answer</label>
          <input class="${inp} flex-1 min-w-[180px]" data-fhelp="${i}" value="${esc(f.help || '')}" placeholder="Small hint under the question (optional)" aria-label="Hint">
        </div>`}
        ${choice ? `<div class="mt-2"><p class="text-xs font-bold text-slate-600 mb-1">Choices (one per line)</p><textarea rows="3" class="${inp}" data-fopts="${i}">${esc((f.options || []).join('\n'))}</textarea></div>` : ''}
        ${f.type === 'table' ? colEditor(f, i) : ''}
      </div>`;
  }

  function section(n, title, hint, body) {
    return `<section class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5">
      <div class="flex items-start gap-3 mb-4"><span class="w-8 h-8 rounded-xl bg-blue-600 text-white grid place-items-center text-sm font-black shrink-0">${n}</span><div><h4 class="text-base font-black text-slate-800">${title}</h4><p class="text-xs text-slate-500 mt-0.5">${hint}</p></div></div>${body}</section>`;
  }
  const lab = (id, t, extra) => `<label class="text-xs font-bold text-slate-600 block mb-1" for="${id}">${t}${extra || ''}</label>`;

  function drawEdit() {
    const qn = cur.fields.filter(f => f.type !== 'heading').length;
    const basics = `
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>${lab('ha-post', 'Name of the post')}<input id="ha-post" class="${inp}" value="${esc(cur.post_name)}" placeholder="e.g. Assistant Teacher (English)"></div>
        <div>${lab('ha-title', 'Circular title', ' <span class="text-red-500">*</span>')}<input id="ha-title" class="${inp}" value="${esc(cur.title)}" placeholder="e.g. Teacher recruitment 2027"></div>
        <div>${lab('ha-dead', 'Last date to apply')}<input id="ha-dead" type="date" class="${inp}" value="${esc(cur.deadline || '')}"><p class="text-xs text-slate-400 mt-1">The circular stops taking applications after this day.</p></div>
        <div>${lab('ha-fee', 'Application fee (BDT)')}<input id="ha-fee" type="number" min="0" max="100000" step="1" inputmode="decimal" class="${inp}" value="${esc(Number(cur.fee) > 0 ? cur.fee : '')}" placeholder="Leave empty for no fee"><p class="text-xs text-slate-400 mt-1">Paid online (SSLCommerz) after the applicant sends the form. Needs Administration → Payment Gateway to be on.</p></div>
      </div>
      <div class="mt-4">${lab('ha-desc', 'Notice for applicants (optional)')}<textarea id="ha-desc" rows="3" class="${inp}" placeholder="Requirements, how to apply, documents to bring to the interview">${esc(cur.description)}</textarea></div>`;
    const form = `
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p class="text-sm font-bold text-slate-700">${qn} question${qn === 1 ? '' : 's'}</p>
        <button type="button" data-act="template" class="${btn('bg-blue-50 text-blue-700 hover:bg-blue-100')}">Use the ready-made teacher form</button>
      </div>
      <p class="text-xs text-slate-500 mb-3">The applicant's name and mobile number come from their account, so you do not need to ask for them.</p>
      <div class="space-y-3">${cur.fields.map(fieldCard).join('') || '<p class="py-8 text-center text-sm font-semibold text-slate-400">No questions yet. Press a button below to add one, or use the ready-made teacher form.</p>'}</div>
      <div class="mt-4 rounded-xl bg-slate-50 border border-slate-100 p-3">
        <p class="text-xs font-bold text-slate-600 mb-2">Add to the form</p>
        <div class="flex flex-wrap gap-2">${QUICK.map(([t, l]) => `<button type="button" data-act="fadd" data-t="${t}" class="${btn(LINE)} !py-2 !px-3 !text-xs">${ic('plus', 13)} ${l}</button>`).join('')}</div>
      </div>`;
    const isOpen = cur.status === 'open';
    box.innerHTML = `
      <div class="max-w-3xl space-y-5">
        <button type="button" data-act="back" class="inline-flex items-center gap-1 text-sm font-bold text-blue-600 hover:text-blue-800">${ic('back', 16)} All circulars</button>
        <div><h3 class="text-xl font-black text-slate-800 tracking-tight">${cur.id ? 'Edit circular' : 'New circular'}</h3><p class="text-sm text-slate-500 mt-0.5">Three short parts. Nothing is visible to applicants until you open the circular.</p></div>
        ${section(1, 'Basic details', 'What the post is, and until when people can apply.', basics)}
        ${section(2, 'Application form', 'The questions applicants answer. Use the arrows to change their order.', form)}
        ${section(3, 'Publish', isOpen ? 'This circular is open. Changes are visible to applicants at once.' : 'Save a draft to keep working, or open the circular to start taking applications.', `
          <div class="flex flex-wrap gap-3 items-center">
            <button type="button" data-act="save" data-to="${isOpen ? 'open' : 'draft'}" class="${btn(isOpen ? GREEN : GREY)}" ${busy ? 'disabled' : ''}>${isOpen ? 'Save changes' : 'Save as draft'}</button>
            ${isOpen ? '' : `<button type="button" data-act="save" data-to="open" class="${btn(GREEN)}" ${busy ? 'disabled' : ''}>Save and open for applications</button>`}
            ${cur.id && cur.status !== 'draft' ? `<a href="${esc(LINK())}/${esc(cur.id)}" target="_blank" rel="noopener" class="${btn(LINE)}">${ic('ext', 16)} See it as an applicant</a>` : ''}
          </div>`)}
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

  const unpaid = a => (a.payment_state === 'due' ? ' <span class="ml-1 px-2 py-0.5 rounded-md text-xs font-bold bg-amber-50 text-amber-700">Fee unpaid</span>' : '');
  function payBox(a) {
    if (a.payment_state === 'paid' || !(Number(cur.fee) > 0 || a.payment_state === 'due')) return '';
    if (a.payment_state === 'due') return `<div class="rounded-xl bg-amber-50 border border-amber-200 px-3 py-3 flex flex-wrap items-center justify-between gap-2"><p class="text-sm font-bold text-amber-800">Waiting for the applicant to pay the fee (Tk ${esc(cur.fee)}).</p>${ctx.canEdit ? `<button type="button" data-act="paycancel" data-id="${esc(a.id)}" class="${btn(LINE)} !py-2">Cancel request</button>` : ''}</div>`;
    return ctx.canEdit ? `<div class="rounded-xl bg-slate-50 border border-slate-200 px-3 py-3 flex flex-wrap items-center justify-between gap-2"><p class="text-sm font-semibold text-slate-600">No fee has been asked from this applicant.</p><button type="button" data-act="payask" data-id="${esc(a.id)}" class="${btn('bg-amber-500 text-white hover:bg-amber-600')} !py-2">Ask for fee (Tk ${esc(cur.fee)})</button></div>` : '';
  }

  function drawPeople() {
    const rows = shownApps();
    const counts = apps.reduce((m, a) => (m[a.status] = (m[a.status] || 0) + 1, m), {});
    const sel = a => ctx.canEdit
      ? `<select data-astatus="${esc(a.id)}" aria-label="Stage of ${esc(nameOf(a))}" class="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-bold">${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}" ${a.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`
      : chip(STATUS, a.status);
    const table = rows.map(a => `
      <tr class="border-t border-slate-100 hover:bg-slate-50/60"><td class="py-3 px-4 text-sm font-bold text-slate-500">${esc(a.ref_no || '')}</td>
        <td class="py-3 px-4 text-sm font-black text-slate-800">${esc(nameOf(a))}${unpaid(a)}</td><td class="py-3 px-4 text-sm font-semibold text-slate-600">${esc(a.phone)}</td>
        <td class="py-3 px-4 text-sm text-slate-500">${esc(fmt(a.created_at))}</td><td class="py-3 px-4">${sel(a)}</td>
        <td class="py-3 px-4 text-right"><button type="button" data-act="view" data-id="${esc(a.id)}" class="${btn('bg-blue-50 text-blue-700 hover:bg-blue-100')} !py-2">Open</button></td></tr>`).join('');
    const cards = rows.map(a => `
      <div class="bg-white rounded-2xl border border-slate-200 p-4">
        <div class="flex items-start justify-between gap-2"><div class="min-w-0"><p class="font-black text-slate-800 text-base truncate">${esc(nameOf(a))}</p>${unpaid(a)}<p class="text-sm text-slate-500 font-semibold">${esc(a.phone)} · ${esc(a.ref_no || '')}</p><p class="text-xs text-slate-400">${esc(fmt(a.created_at))}</p></div>${sel(a)}</div>
        <button type="button" data-act="view" data-id="${esc(a.id)}" class="${btn('bg-blue-50 text-blue-700 hover:bg-blue-100')} mt-3 w-full">Open application</button>
      </div>`).join('');
    const stages = [['', 'All', apps.length, 'Everyone who applied.'], ...Object.entries(STATUS).map(([k, [l, , m]]) => [k, l, counts[k] || 0, m])];
    const help = filter ? STATUS[filter][2] : 'Pick a stage to see only those applicants. Change a stage from the list, or open an application.';
    box.innerHTML = `
      <div class="max-w-5xl space-y-4">
        <button type="button" data-act="back" class="inline-flex items-center gap-1 text-sm font-bold text-blue-600 hover:text-blue-800">${ic('back', 16)} All circulars</button>
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div><h3 class="text-xl font-black text-slate-800 tracking-tight">${esc(cur.post_name || cur.title)}</h3><p class="text-sm text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">${apps.length} application${apps.length === 1 ? '' : 's'} ${chip(CSTATUS, cur.status)}${cur.deadline ? `<span class="text-slate-400">· last date ${esc(fmt(cur.deadline))}</span>` : ''}</p></div>
          <div class="flex gap-2"><button type="button" data-act="csv" class="${btn(LINE)}">${ic('dl', 16)} Download spreadsheet</button></div>
        </div>
        <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">
          ${stages.map(([k, l, n]) => `<button type="button" data-act="filter" data-k="${k}" class="text-left rounded-xl border px-3 py-2.5 transition ${filter === k ? 'border-blue-600 bg-blue-600 text-white shadow' : 'border-slate-200 bg-white hover:border-slate-300'}"><span class="block text-xl font-black leading-none">${n}</span><span class="block text-xs font-bold mt-1 ${filter === k ? 'text-blue-100' : 'text-slate-500'}">${l}</span></button>`).join('')}
        </div>
        <p class="text-xs text-slate-500 font-semibold -mt-1">${esc(help)}</p>
        <input id="ha-q" type="search" class="${inp} sm:max-w-sm" placeholder="Search by name, mobile or reference" value="${esc(q)}" aria-label="Search applicants">
        ${rows.length ? `
        <div class="max-md:hidden bg-white rounded-2xl border border-slate-200 overflow-x-auto"><table class="w-full text-left"><thead><tr class="text-xs font-bold text-slate-400 bg-slate-50"><th class="py-2.5 px-4">Reference</th><th class="py-2.5 px-4">Name</th><th class="py-2.5 px-4">Mobile</th><th class="py-2.5 px-4">Applied</th><th class="py-2.5 px-4">Stage</th><th></th></tr></thead><tbody>${table}</tbody></table></div>
        <div class="md:hidden space-y-3">${cards}</div>` : `<div class="rounded-2xl border-2 border-dashed border-slate-300 bg-white py-12 text-center"><p class="text-base font-black text-slate-700">${apps.length ? 'No applicants match this view' : 'No applications yet'}</p><p class="text-sm text-slate-500 mt-1">${apps.length ? 'Try another stage or clear the search.' : cur.status === 'open' ? 'Share the applicant link to start receiving applications.' : 'Open the circular and share the link to start receiving applications.'}</p></div>`}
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

  function stageButtons(a) {
    if (!ctx.canEdit) return '';
    const go = [['shortlisted', 'Shortlist', 'bg-blue-600 text-white hover:bg-blue-700'], ['interview', 'Call for interview', 'bg-amber-500 text-white hover:bg-amber-600'], ['selected', 'Select', 'bg-emerald-600 text-white hover:bg-emerald-700'], ['rejected', 'Not selected', 'bg-white text-red-600 border border-red-200 hover:bg-red-50']];
    return `<div><p class="text-xs font-bold text-slate-500 mb-1.5">Move this applicant to</p><div class="flex flex-wrap gap-2">${go.map(([k, l, c]) => `<button type="button" data-act="stage" data-to="${k}" data-id="${esc(a.id)}" ${a.status === k ? 'disabled' : ''} class="${btn(c)} !py-2 disabled:opacity-40">${l}</button>`).join('')}${a.status !== 'submitted' ? `<button type="button" data-act="stage" data-to="submitted" data-id="${esc(a.id)}" class="${btn(GREY)} !py-2">Back to New</button>` : ''}</div></div>`;
  }

  function detail(a) {
    if (!a) return '';
    const body = (cur.fields || []).map(f => {
      if (f.type === 'heading') return `<p class="pt-4 pb-1 text-xs font-black text-blue-700 uppercase tracking-wide border-b border-blue-100">${esc(f.label)}</p>`;
      const v = a.data[f.id];
      if (isImg(f)) return `<div><p class="text-xs font-bold text-slate-500 mb-1">${esc(f.label)}</p>${imgTag(v, f.type === 'photo' ? 150 : 70) || '<span class="text-slate-300">—</span>'}</div>`;
      if (f.type === 'table') {
        const rows = Array.isArray(v) ? v : [];
        return `<div><p class="text-xs font-bold text-slate-500 mb-1">${esc(f.label)}</p><div class="overflow-x-auto"><table class="w-full text-xs border border-slate-200"><thead><tr class="bg-slate-50">${f.rowLabels ? '<th class="p-1.5 border border-slate-200"></th>' : ''}${f.columns.map(c => `<th class="p-1.5 border border-slate-200 text-left">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr>${f.rowLabels ? `<td class="p-1.5 border border-slate-200 font-black">${esc(f.rowLabels[i] || '')}</td>` : ''}${f.columns.map(c => `<td class="p-1.5 border border-slate-200">${esc(r[c.id])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
      }
      return `<div><p class="text-xs font-bold text-slate-500">${esc(f.label)}</p><p class="text-sm font-semibold text-slate-800 whitespace-pre-wrap break-words">${esc(cell(f, v)) || '<span class="text-slate-300">—</span>'}</p></div>`;
    }).join('');
    return `
      <div class="fixed inset-0 z-[80] bg-black/50 flex items-end sm:items-center justify-center" data-act="shut">
        <div class="bg-white w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-4" role="dialog" aria-label="Application">
          <div class="flex items-start justify-between gap-3">
            <div><h4 class="text-lg font-black text-slate-800">${esc(nameOf(a))}</h4><p class="text-sm font-semibold text-slate-500">${esc(a.phone)} · ${esc(a.ref_no || '')} · applied ${esc(fmt(a.created_at))}</p><div class="mt-1.5">${chip(STATUS, a.status)}</div>${a.payment && a.payment.status === 'paid' ? `<p class="text-xs font-bold text-emerald-700 mt-1.5">Fee paid: BDT ${esc(a.payment.amount)} · ${esc(a.payment.tran_id)}${a.payment.bank_tran_id ? ' · bank ' + esc(a.payment.bank_tran_id) : ''}</p>` : ''}</div>
            <button type="button" data-act="shut" class="text-slate-400 hover:text-slate-700 font-black text-xl px-2" aria-label="Close">✕</button>
          </div>
          ${stageButtons(a)}
          ${payBox(a)}
          <div class="space-y-3">${body}</div>
          <div class="pt-3 border-t border-slate-100">
            <label class="text-xs font-bold text-slate-600 block mb-1" for="ha-note">Private note (only HR sees this)</label>
            <textarea id="ha-note" rows="2" class="${inp}" ${ctx.canEdit ? '' : 'disabled'} placeholder="Anything to remember about this applicant">${esc(a.note)}</textarea>
            <div class="mt-3 flex flex-wrap gap-2">
              ${ctx.canEdit ? `<button type="button" data-act="note" data-id="${esc(a.id)}" class="${btn(GREEN)}">Save note</button>` : ''}
              <button type="button" data-act="print" data-id="${esc(a.id)}" class="${btn(GREY)}">${ic('print', 16)} Print</button>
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
    const r = await call('hrListCirculars'); list = r.circulars; view = 'list'; qrOpen = false; drawList();
  }
  async function openPeople(id) {
    const [c, a] = await Promise.all([call('hrGetCircular', id), call('hrListApplications', id)]);
    cur = c.circular; apps = a.applications; filter = ''; q = ''; open = null; view = 'people'; drawPeople();
  }

  async function onClick(e) {
    const t = e.target.closest('[data-act]');
    if (!t || busy) return;
    if ((t.dataset.act === 'shut' || t.dataset.act === 'qrshut') && e.target !== t && t.classList.contains('fixed')) return;   // a click inside the sheet is not a click on the backdrop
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
          try { await navigator.clipboard.writeText(url); ctx.toast('Link copied. You can paste it anywhere.'); } catch (_) { window.prompt('Copy this link', url); }
          break;
        }
        case 'wa': window.open('https://wa.me/?text=' + encodeURIComponent('Apply online for jobs at Chattogram Cantonment Public College: ' + LINK()), '_blank', 'noopener'); break;
        case 'qr': qrOpen = true; drawList(); break;
        case 'qrshut': qrOpen = false; drawList(); break;
        case 'qrsave': { const c = box.querySelector('#ha-qr'); if (c && c.toDataURL) { const l = document.createElement('a'); l.href = c.toDataURL('image/png'); l.download = 'ccpc-applicant-link-qr.png'; document.body.appendChild(l); l.click(); l.remove(); } break; }
        case 'status': {
          if (t.dataset.to === 'closed' && !(await ctx.confirm('Close this circular? People will no longer be able to apply or change their answers.'))) break;
          await call('hrSetCircularStatus', id, t.dataset.to); ctx.toast(t.dataset.to === 'open' ? 'Circular is open' : 'Circular closed'); await loadList(); break;
        }
        case 'del': if (await ctx.confirm('Delete this circular? This cannot be undone.')) { await call('hrDeleteCircular', id); ctx.toast('Deleted'); await loadList(); } break;
        case 'template': {
          if (cur.fields.length && !(await ctx.confirm('Replace the questions below with the teacher profile form?'))) break;
          cur.fields = (await call('hrTemplate')).fields; drawEdit(); break;
        }
        case 'fadd': cur.fields.push(t.dataset.t === 'table' ? { id: newId(), type: 'table', label: '', required: false, help: '', columns: [{ id: 'c1', label: 'Details', type: 'text' }], rows: 3 } : { id: newId(), type: t.dataset.t, label: '', required: false, help: '', options: (t.dataset.t === 'radio' || t.dataset.t === 'select') ? ['Option 1', 'Option 2'] : [] }); drawEdit();
          { const inputs = box.querySelectorAll('[data-flabel]'); const last = inputs[inputs.length - 1]; if (last) { last.focus(); last.scrollIntoView({ block: 'center' }); } } break;
        case 'fdel': cur.fields.splice(fi, 1); drawEdit(); break;
        case 'up': if (fi > 0) { [cur.fields[fi - 1], cur.fields[fi]] = [cur.fields[fi], cur.fields[fi - 1]]; drawEdit(); } break;
        case 'down': if (fi < cur.fields.length - 1) { [cur.fields[fi + 1], cur.fields[fi]] = [cur.fields[fi], cur.fields[fi + 1]]; drawEdit(); } break;
        case 'coladd': cur.fields[fi].columns.push({ id: 'c' + Math.random().toString(36).slice(2, 6), label: '', type: 'text' }); drawEdit(); break;
        case 'coldel': if (cur.fields[fi].columns.length > 1) { cur.fields[fi].columns.splice(ci, 1); drawEdit(); } break;
        case 'save': {
          if (!cur.title.trim()) return ctx.toast('Give the circular a title.', 'error');
          if (cur.fields.some(f => !String(f.label).trim())) return ctx.toast('Every question needs its text. Fill in or delete the empty ones.', 'error');
          busy = true;
          try { await call('hrSaveCircular', { ...cur, status: t.dataset.to }); ctx.toast(t.dataset.to === 'open' ? 'Saved. The circular is open for applications.' : 'Draft saved'); } finally { busy = false; }
          await loadList(); break;
        }
        case 'filter': filter = t.dataset.k; drawPeople(); break;
        case 'view': open = id; await ensureFiles(apps.find(x => x.id === id)); drawPeople(); break;
        case 'shut': open = null; drawPeople(); break;
        case 'stage': {
          const r = await call('hrSetApplication', id, { status: t.dataset.to });
          const a = apps.find(x => x.id === id); if (a) a.status = r.application.status;
          ctx.toast('Moved to ' + STATUS[t.dataset.to][0]); drawPeople(); break;
        }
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
        ctx.toast('Moved to ' + STATUS[el.value][0]); drawPeople(); return;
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
    box.innerHTML = '<p class="py-10 text-center text-sm font-bold text-slate-400">Loading…</p>';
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
