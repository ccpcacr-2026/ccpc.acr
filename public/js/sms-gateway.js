/* Administration > People & access > SMS Gateway (Super Admin only).
   The one place the SMS service is set up. Everything that sends a text message (password reset codes, applicant codes)
   uses it, and Admission's SMS reads the same setting.
   Saved by the server (app/api/exec/route.js: getSmsGateway / saveSmsGateway / testSmsGateway), which refuses everyone else. */
(function () {
  'use strict';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let ctx = null, box = null, s = null, busy = false;
  let h = null; // the history on screen: { from, to, data, loading, error }

  const field = 'w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 outline-none focus:border-blue-500';
  const label = 'block text-[11px] font-black text-slate-600 mb-1';
  const hint = 'text-[10px] text-slate-400 leading-snug mt-1';

  function draw() {
    box.innerHTML = `
    <div class="max-w-3xl space-y-5">
      <div>
        <h3 class="text-base font-black text-slate-800">SMS Gateway</h3>
        <p class="text-xs text-slate-500 mt-1 leading-relaxed">Set up your SMS provider once. Password reset codes and applicant codes are sent through it, and Admission uses the same setting. Write <b>{phone}</b>, <b>{message}</b> and <b>{otp}</b> where the provider needs them. Your provider’s API page shows the exact form.</p>
      </div>
      <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-4">
        <div class="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-blue-50 border border-blue-100">
          <button type="button" data-sg="preset-bulksmsbd" class="px-4 py-2 rounded-lg bg-white border border-blue-200 text-blue-700 text-[11px] font-black">Fill in for BulkSMSBD</button>
          <p class="text-[10px] text-blue-800 leading-snug flex-1 min-w-[200px]">Fills the form for bulksmsbd.net. Then replace <b>YOUR_API_KEY</b> and <b>YOUR_SENDER_ID</b> in the address with the two values from your BulkSMSBD “Developers” page, and press Save.</p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div class="sm:col-span-1"><label class="${label}" for="sg-method">Method</label>
            <select id="sg-method" class="${field}"><option value="GET" ${s.method === 'GET' ? 'selected' : ''}>GET</option><option value="POST" ${s.method === 'POST' ? 'selected' : ''}>POST</option></select></div>
          <div class="sm:col-span-3"><label class="${label}" for="sg-url">Gateway address</label>
            <input id="sg-url" class="${field}" value="${esc(s.url)}" placeholder="https://sms.example.com/api?key=YOUR_KEY&to={phone}&text={message}" autocomplete="off" spellcheck="false">
            <p class="${hint}">Your API key can go in this address. It is saved on the server and is shown only to the Super Admin.</p></div>
        </div>
        <div><label class="${label}" for="sg-headers">Headers (optional, JSON)</label>
          <textarea id="sg-headers" rows="2" class="${field} font-mono text-xs" placeholder='{"Authorization":"Bearer YOUR_KEY"}' spellcheck="false">${esc(Object.keys(s.headers || {}).length ? JSON.stringify(s.headers) : '')}</textarea></div>
        <div><label class="${label}" for="sg-body">Body for POST (optional)</label>
          <textarea id="sg-body" rows="3" class="${field} font-mono text-xs" placeholder='{"to":"{phone}","message":"{message}"}' spellcheck="false">${esc(s.bodyTemplate)}</textarea></div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="${label}" for="sg-format">Number format sent to the provider</label>
            <select id="sg-format" class="${field}"><option value="local" ${s.phoneFormat === 'local' ? 'selected' : ''}>01XXXXXXXXX</option><option value="intl" ${s.phoneFormat === 'intl' ? 'selected' : ''}>8801XXXXXXXXX</option></select></div>
          <div><label class="${label}" for="sg-ok">Success text in the provider’s reply (optional)</label>
            <input id="sg-ok" class="${field}" value="${esc(s.successMatch)}" placeholder="202" autocomplete="off" spellcheck="false">
            <p class="${hint}">Some providers answer “OK” even when they refuse a message. If set, a message counts as sent only when the reply contains this text. BulkSMSBD: 202.</p></div>
          <div><label class="${label}" for="sg-cost">Price of one SMS part (Tk)</label>
            <input id="sg-cost" type="number" min="0" max="1000" step="0.0001" inputmode="decimal" class="${field}" value="${esc(s.costPerSms || '')}" placeholder="0.35">
            <p class="${hint}">From your provider’s rate page. One part is 160 English characters, or 70 when the text has Bangla. Used for the cost in the history below.</p></div>
        </div>
        <div><label class="${label}" for="sg-reset">Password reset message</label>
          <textarea id="sg-reset" rows="2" maxlength="300" class="${field}">${esc(s.resetTemplate)}</textarea>
          <p class="${hint}">Keep <b>{otp}</b> in the text. It becomes the 6-digit code.</p></div>
        <div>
          <p class="${label}">Password reset code limits</p>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
            ${[['userPerMinute', 'Per person, per minute'], ['userPerHour', 'Per person, per hour'], ['portalPerMinute', 'Whole portal, per minute'], ['portalPerHour', 'Whole portal, per hour']].map(([k, l]) => `
            <div><label class="text-[10px] font-bold text-slate-500 block mb-1" for="sg-${k}">${l}</label>
              <input id="sg-${k}" type="number" min="0" max="100000" inputmode="numeric" class="${field}" value="${esc((s.limits || {})[k])}"></div>`).join('')}
          </div>
          <p class="${hint}">How many codes may be sent. The most recent minute or hour is counted. Use 0 for no limit.</p>
        </div>
        <div class="flex flex-wrap items-center gap-3 pt-1">
          <button type="button" data-sg="save" class="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-[11px] font-black uppercase tracking-widest" ${busy ? 'disabled' : ''}>Save</button>
        </div>
      </div>
      <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
        <h4 class="text-sm font-black text-slate-800">Send a test message</h4>
        <p class="text-xs text-slate-500 mt-1">Save first, then send a code to your own number to check the setup.</p>
        <div class="mt-3 flex flex-col sm:flex-row gap-3">
          <input id="sg-test" inputmode="tel" class="${field} sm:max-w-xs" placeholder="01XXXXXXXXX" autocomplete="off">
          <button type="button" data-sg="test" class="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-[11px] font-black uppercase tracking-widest" ${busy ? 'disabled' : ''}>Send test</button>
        </div>
      </div>
      <div id="sg-hist"></div>
    </div>`;
    paintHist();
  }

  // ── Sent messages and cost ─────────────────────────────────────────────
  const dhaka = d => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const money = v => 'Tk ' + (Math.round(Number(v || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const when = iso => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
  function range(kind) {
    const now = new Date(), today = dhaka(now), y = today.slice(0, 4), m = today.slice(5, 7);
    if (kind === 'today') return [today, today];
    if (kind === 'last') { const first = new Date(Date.UTC(Number(y), Number(m) - 2, 1)), last = new Date(Date.UTC(Number(y), Number(m) - 1, 0)); return [first.toISOString().slice(0, 10), last.toISOString().slice(0, 10)]; }
    return [`${y}-${m}-01`, today];
  }
  function paintHist() {
    const el = box.querySelector('#sg-hist');
    if (!el) return;
    if (!h) { const [from, to] = range('month'); h = { from, to, data: null, loading: false, error: '' }; loadHist(); }
    const d = h.data, t = d && d.totals;
    const stat = (n, l, tone) => `<div class="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><p class="text-[10px] font-black uppercase tracking-widest text-slate-400">${l}</p><p class="text-lg font-black ${tone || 'text-slate-800'}">${n}</p></div>`;
    const status = r => r.ok ? '<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-black">Sent</span>' : `<span class="px-2 py-0.5 rounded-full bg-red-50 text-red-600 text-[10px] font-black" title="${esc(r.error)}">Failed</span>`;
    el.innerHTML = `
      <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-4">
        <div>
          <h4 class="text-sm font-black text-slate-800">Sent messages and cost</h4>
          <p class="text-xs text-slate-500 mt-1">Every message handed to the SMS provider, who it was for, and what it cost. Messages sent by Admission’s own SMS are not in this list.</p>
        </div>
        <div class="flex flex-wrap items-end gap-2">
          ${[['today', 'Today'], ['month', 'This month'], ['last', 'Last month']].map(([k, n]) => `<button type="button" data-sg="range-${k}" class="px-3 py-2 rounded-lg border border-slate-200 text-[11px] font-black text-slate-600 bg-slate-50">${n}</button>`).join('')}
          <div><label class="${label}" for="sg-from">From</label><input id="sg-from" type="date" class="${field} !py-2" value="${esc(h.from)}"></div>
          <div><label class="${label}" for="sg-to">To</label><input id="sg-to" type="date" class="${field} !py-2" value="${esc(h.to)}"></div>
          <button type="button" data-sg="hist" class="px-4 py-2.5 rounded-lg bg-blue-600 text-white text-[11px] font-black uppercase tracking-widest">Show</button>
        </div>
        ${h.loading ? '<p class="py-6 text-center text-xs font-bold text-slate-400">Loading…</p>' : h.error ? `<p class="py-4 text-sm font-bold text-red-600">${esc(h.error)}</p>` : !d ? '' : `
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          ${stat(t.sent, 'Messages sent')}${stat(t.parts, 'SMS parts')}${stat(t.failed, 'Failed', t.failed ? 'text-red-600' : '')}${stat(d.rate ? money(t.cost) : '—', 'Cost', 'text-emerald-700')}
        </div>
        ${d.rate ? '' : '<p class="text-[11px] font-bold text-amber-700">Set the price of one SMS part above and press Save to see the cost.</p>'}
        ${d.truncated ? '<p class="text-[11px] font-bold text-amber-700">More than 5,000 messages in this range. Narrow the dates for exact totals.</p>' : ''}
        ${d.byPurpose.length ? `<div class="rounded-xl border border-slate-100 divide-y divide-slate-100">${d.byPurpose.map(x => `<div class="flex items-center justify-between gap-3 px-3 py-2 text-xs"><span class="font-black text-slate-700">${esc(x.name)}</span><span class="text-slate-500">${x.sent} sent${x.failed ? `, <b class="text-red-600">${x.failed} failed</b>` : ''} · ${x.parts} parts${d.rate ? ' · <b class="text-slate-800">' + money(x.cost) + '</b>' : ''}</span></div>`).join('')}</div>` : ''}
        ${d.rows.length ? `
        <div class="flex items-center justify-between gap-2"><p class="text-[11px] font-black text-slate-600">${d.rows.length < t.messages ? `Latest ${d.rows.length} of ${t.messages}` : `${t.messages} messages`}</p><button type="button" data-sg="csv" class="px-3 py-1.5 rounded-lg border border-slate-200 text-[11px] font-black text-slate-600 bg-slate-50">Download CSV</button></div>
        <div class="hidden sm:block overflow-x-auto rounded-xl border border-slate-100">
          <table class="w-full text-xs"><thead class="bg-slate-50 text-[10px] uppercase tracking-widest text-slate-400"><tr>${['Time', 'Mobile', 'Name', 'Designation', 'For', 'Parts', 'Status'].map(c => `<th class="text-left px-3 py-2 font-black">${c}</th>`).join('')}</tr></thead>
            <tbody class="divide-y divide-slate-100">${d.rows.map(r => `<tr><td class="px-3 py-2 whitespace-nowrap text-slate-500">${esc(when(r.at))}</td><td class="px-3 py-2 font-mono font-bold text-slate-700">${esc(r.phone)}</td><td class="px-3 py-2 font-bold text-slate-800">${esc(r.user_name || '—')}</td><td class="px-3 py-2 text-slate-500">${esc(r.designation || '—')}</td><td class="px-3 py-2 text-slate-600">${esc(r.purpose || '—')}</td><td class="px-3 py-2 text-slate-600">${r.parts}</td><td class="px-3 py-2">${status(r)}</td></tr>`).join('')}</tbody></table>
        </div>
        <div class="sm:hidden space-y-2">${d.rows.map(r => `<div class="rounded-xl border border-slate-200 p-3"><div class="flex items-start justify-between gap-2"><div class="min-w-0"><p class="text-sm font-black text-slate-800 truncate">${esc(r.user_name || '—')}</p><p class="text-[11px] text-slate-500 truncate">${esc(r.designation || '—')}</p></div>${status(r)}</div><p class="mt-1.5 font-mono text-xs font-bold text-slate-700">${esc(r.phone)}</p><p class="mt-1 text-[11px] text-slate-400">${esc(when(r.at))} · ${esc(r.purpose || '—')} · ${r.parts} ${r.parts === 1 ? 'part' : 'parts'}</p>${r.ok ? '' : `<p class="mt-1 text-[11px] font-bold text-red-600">${esc(r.error)}</p>`}</div>`).join('')}</div>` : '<p class="py-6 text-center text-xs font-bold text-slate-400">No messages in this period.</p>'}`}
      </div>`;
  }
  async function loadHist() {
    h.loading = true; h.error = ''; paintHist();
    try {
      const r = await ctx.call('getSmsLog', ctx.me(), { from: h.from, to: h.to });
      if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not load the history.');
      h.data = r;
    } catch (e) { h.data = null; h.error = (e && e.message) || 'Could not load the history.'; }
    h.loading = false; paintHist();
  }
  function downloadCsv() {
    const rows = (h && h.data && h.data.rows) || [];
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const csv = '\uFEFF' + [['Time', 'Mobile', 'Name', 'Designation', 'For', 'Parts', 'Status', 'Error'].join(','), ...rows.map(r => [when(r.at), "'" + r.phone, r.user_name, r.designation, r.purpose, r.parts, r.ok ? 'Sent' : 'Failed', r.error].map(q).join(','))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `sms-history-${h.from}_to_${h.to}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
  }

  const val = id => { const e = box.querySelector('#' + id); return e ? e.value : ''; };

  const readLimits = () => Object.fromEntries(['userPerMinute', 'userPerHour', 'portalPerMinute', 'portalPerHour'].map(k => [k, val('sg-' + k)]));

  async function onClick(e) {
    const b = e.target.closest('[data-sg]');
    if (!b || busy) return;
    if (b.dataset.sg.startsWith('range-')) { const [f, tt] = range(b.dataset.sg.slice(6)); h.from = f; h.to = tt; loadHist(); return; }
    if (b.dataset.sg === 'hist') { h.from = val('sg-from') || h.from; h.to = val('sg-to') || h.to; loadHist(); return; }
    if (b.dataset.sg === 'csv') { downloadCsv(); return; }
    if (b.dataset.sg === 'preset-bulksmsbd') {
      // Only the shape of the provider's API. The key and sender ID are typed in by the Super Admin.
      const keep = /YOUR_API_KEY|YOUR_SENDER_ID/.test(val('sg-url')) || !val('sg-url').trim();
      if (!keep && !confirm('Replace the current address with the BulkSMSBD form?')) return;
      s = { ...s, method: 'GET', url: 'https://bulksmsbd.net/api/smsapi?api_key=YOUR_API_KEY&type=text&senderid=YOUR_SENDER_ID&number={phone}&message={message}',
        headers: {}, bodyTemplate: '', phoneFormat: 'intl', successMatch: '202', resetTemplate: 'Your CCPC OTP is {otp}. It works for 10 minutes. Do not share it with anyone.', limits: readLimits() };
      draw();
      ctx.toast('Now put your API key and sender ID in the address, then Save');
      return;
    }
    busy = true;
    try {
      if (b.dataset.sg === 'save') {
        if (/YOUR_API_KEY|YOUR_SENDER_ID/.test(val('sg-url'))) throw new Error('Replace YOUR_API_KEY and YOUR_SENDER_ID in the address with your real values first.');
        const r = await ctx.call('saveSmsGateway', ctx.me(), {
          url: val('sg-url'), method: val('sg-method'), headers: val('sg-headers'), bodyTemplate: val('sg-body'),
          phoneFormat: val('sg-format'), successMatch: val('sg-ok'), costPerSms: val('sg-cost'), resetTemplate: val('sg-reset'), limits: readLimits(),
        });
        if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not save.');
        s = { ...s, url: val('sg-url').trim(), method: val('sg-method'), bodyTemplate: val('sg-body'), phoneFormat: val('sg-format'), successMatch: val('sg-ok').trim(), costPerSms: Number(val('sg-cost')) || 0, resetTemplate: val('sg-reset'), limits: readLimits() };
        try { s.headers = val('sg-headers').trim() ? JSON.parse(val('sg-headers')) : {}; } catch (_) { /* the server already refused it */ }
        ctx.toast('SMS gateway saved');
      } else {
        const r = await ctx.call('testSmsGateway', ctx.me(), { phone: val('sg-test') });
        if (!r || r.result !== 'success') throw new Error((r && r.message) || 'The test message was not sent.');
        ctx.toast('Test message sent');
      }
    } catch (err) {
      ctx.toast((err && err.message) || 'Something went wrong', 'error');
    }
    busy = false;
  }

  async function mount(el, c) {
    ctx = c; box = el;
    box.innerHTML = '<p class="py-10 text-center text-xs font-bold text-slate-400">Loading…</p>';
    if (!box.dataset.sgWired) { box.dataset.sgWired = '1'; box.addEventListener('click', onClick); }
    try {
      const r = await ctx.call('getSmsGateway', ctx.me());
      if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Only the Super Admin can open this.');
      s = r.settings;
      draw();
    } catch (err) {
      box.innerHTML = `<p class="py-16 text-center text-sm font-bold text-red-600">${esc((err && err.message) || 'Could not load.')}</p>`;
    }
  }

  window.CCPCSmsGateway = { mount };
})();
