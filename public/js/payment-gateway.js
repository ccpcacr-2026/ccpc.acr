/* Administration > People & access > Payment Gateway (Super Admin only).
   SSLCommerz setup for the HR application fee: Store ID and password (the password is write-only), mode, what the applicant sees,
   the addresses to give SSLCommerz, and a connection test. Saved by the server (app/api/exec/route.js: getPaymentGateway /
   savePaymentGateway / testPaymentGateway), which refuses everyone else and never sends the password back. */
(function () {
  'use strict';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let ctx = null, box = null, s = null, urls = null, busy = false, result = null;
  let rp = null; // the payments report on screen: { from, to, data, loading, error }

  const field = 'w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 outline-none focus:border-blue-500';
  const label = 'block text-[11px] font-black text-slate-600 mb-1';
  const hint = 'text-[10px] text-slate-400 leading-snug mt-1';
  const card = 'bg-white rounded-2xl border border-slate-200 shadow-sm p-4';

  function chip(on, text, tone) {
    const c = tone === 'amber' ? 'bg-amber-50 text-amber-700' : on ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500';
    return `<span class="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${c}">${esc(text)}</span>`;
  }

  function draw() {
    const live = s.mode === 'live';
    box.innerHTML = `
    <div class="max-w-3xl space-y-5">
      <div>
        <div class="flex flex-wrap items-center gap-2"><h3 class="text-base font-black text-slate-800">Payment Gateway</h3>${chip(s.enabled, s.enabled ? 'Payments on' : 'Payments off')}${chip(!live, live ? 'Live' : 'Sandbox (test money)', live ? 'amber' : '')}</div>
        <p class="text-xs text-slate-500 mt-1 leading-relaxed">Set up SSLCommerz once here. Applicants then pay the application fee of a circular online. The fee of each circular is set in HR Admin. The Store Password is saved on the server and is never shown again.</p>
      </div>

      <div id="pg-pay"></div>

      <div class="${card} space-y-4">
        <div>
          <p class="${label}">Mode</p>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" data-pg="mode-sandbox" class="px-3 py-2.5 rounded-xl border text-xs font-black ${!live ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-500'}">Sandbox<br><span class="font-semibold text-[10px]">Test money. Use while building.</span></button>
            <button type="button" data-pg="mode-live" class="px-3 py-2.5 rounded-xl border text-xs font-black ${live ? 'border-amber-500 bg-amber-50 text-amber-700' : 'border-slate-200 text-slate-500'}">Live<br><span class="font-semibold text-[10px]">Real money, the college’s store.</span></button>
          </div>
          <p class="${hint}">Sandbox and live have different Store IDs and passwords. Change the mode and the credentials together.</p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="${label}" for="pg-id">Store ID</label>
            <input id="pg-id" class="${field}" value="${esc(s.storeId)}" autocomplete="off" spellcheck="false" placeholder="${live ? 'your live Store ID' : 'testbox…'}"></div>
          <div><label class="${label}" for="pg-pw">Store Password</label>
            <input id="pg-pw" type="password" class="${field}" value="" autocomplete="new-password" spellcheck="false" placeholder="${s.passwordSet ? s.passwordHint + ' (saved)' : 'paste the Store Password'}">
            <p class="${hint}">${s.passwordSet ? 'A password is saved. Leave this empty to keep it, or type a new one to replace it.' : 'Nobody can read it back after saving.'}</p></div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="${label}" for="pg-prod">Name shown on the payment page</label>
            <input id="pg-prod" class="${field}" maxlength="60" value="${esc(s.productName)}"></div>
          <div><label class="${label}" for="pg-phone">Support phone shown to applicants</label>
            <input id="pg-phone" class="${field}" inputmode="tel" maxlength="30" value="${esc(s.supportPhone)}" placeholder="01XXXXXXXXX"></div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="${label}" for="pg-charge">Gateway charge added to the fee (%)</label>
            <input id="pg-charge" type="number" min="0" max="10" step="0.01" inputmode="decimal" class="${field}" value="${esc(s.chargePercent)}">
            <p class="${hint}">0 means the college pays the gateway charge. Otherwise this percentage is added to the fee the applicant pays.</p></div>
          <div><label class="${label}" for="pg-methods">Only these payment methods (optional)</label>
            <input id="pg-methods" class="${field}" value="${esc(s.methods)}" autocomplete="off" spellcheck="false" placeholder="bkash,nagad,rocket">
            <p class="${hint}">Gateway codes separated by commas. Empty shows every method your store has.</p></div>
        </div>
        <div><label class="${label}" for="pg-refund">Refund policy shown to applicants</label>
          <textarea id="pg-refund" rows="2" maxlength="500" class="${field}">${esc(s.refundText)}</textarea></div>
        <button type="button" data-pg="on" role="switch" aria-checked="${s.enabled}" class="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border ${s.enabled ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200'}">
          <span class="text-left"><span class="block text-sm font-black text-slate-800">Accept payments</span><span class="block text-[10px] text-slate-500">While this is off, applicants are not asked to pay and circulars with a fee cannot be opened.</span></span>
          <span class="w-11 h-6 rounded-full ${s.enabled ? 'bg-emerald-500' : 'bg-slate-300'} relative flex-none"><span class="absolute top-0.5 ${s.enabled ? 'left-[22px]' : 'left-0.5'} w-5 h-5 rounded-full bg-white shadow"></span></span>
        </button>
        <div class="flex flex-wrap items-center gap-3 pt-1">
          <button type="button" data-pg="save" class="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-[11px] font-black uppercase tracking-widest" ${busy ? 'disabled' : ''}>Save</button>
          <button type="button" data-pg="test" class="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-[11px] font-black uppercase tracking-widest" ${busy ? 'disabled' : ''}>Test connection</button>
        </div>
        ${result ? `<div class="rounded-xl px-3 py-2.5 text-xs font-bold ${result.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}">${esc(result.text)}</div>` : ''}
        <p class="${hint}">The test opens a payment page for 10 BDT with the <b>saved</b> credentials, to prove SSLCommerz accepts them. Nobody is sent there and nothing is charged. Save first.</p>
      </div>

      <div class="${card} space-y-3">
        <h4 class="text-sm font-black text-slate-800">Give these to SSLCommerz</h4>
        <p class="text-xs text-slate-500 leading-relaxed">In the SSLCommerz merchant panel, open <b>My Stores → IPN Settings</b>, switch the HTTP listener on, and paste the IPN address below. The IPN is how SSLCommerz tells us about a payment even when the applicant closed the page, so it must be set. The other three addresses are sent automatically with every payment.</p>
        ${[['IPN address (paste this)', urls.ipn], ['Success address', urls.success], ['Fail address', urls.fail], ['Cancel address', urls.cancel]].map(([l, u]) => `
        <div><p class="${label}">${l}</p><div class="flex gap-2"><input readonly class="${field} font-mono text-xs" value="${esc(u)}" onclick="this.select()"><button type="button" data-copy="${esc(u)}" class="px-3 rounded-xl border border-slate-200 text-[11px] font-black text-slate-600 bg-slate-50">Copy</button></div></div>`).join('')}
      </div>

      <div class="${card}">
        <h4 class="text-sm font-black text-slate-800">Before going live</h4>
        <ol class="mt-2 text-xs text-slate-600 leading-relaxed list-decimal pl-4 space-y-1">
          <li>Test everything in Sandbox with the test cards and wallets from SSLCommerz, including closing the page in the middle of a payment.</li>
          <li>Ask SSLCommerz to add a store for this portal under the college’s merchant account (a separate store keeps its own IPN address and reports).</li>
          <li>Switch the mode to Live, enter the live Store ID and password, save, and press Test connection.</li>
          <li>Set the IPN address in the live store’s panel, then make one real payment of a small fee and check it in HR Admin.</li>
        </ol>
      </div>
    </div>`;
    paintPay();
  }

  // ── payments report ──────────────────────────────────────────────────
  const dhaka = d => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const money = v => 'Tk ' + (Math.round(Number(v || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const when = iso => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : '—');
  function range(kind) {
    const today = dhaka(new Date()), y = today.slice(0, 4), m = today.slice(5, 7);
    if (kind === 'today') return [today, today];
    if (kind === 'last') { const a = new Date(Date.UTC(Number(y), Number(m) - 2, 1)), b = new Date(Date.UTC(Number(y), Number(m) - 1, 0)); return [a.toISOString().slice(0, 10), b.toISOString().slice(0, 10)]; }
    return [`${y}-${m}-01`, today];
  }
  const STATUS = { paid: ['Paid', 'bg-emerald-50 text-emerald-700'], pending: ['Waiting', 'bg-amber-50 text-amber-700'], created: ['Waiting', 'bg-amber-50 text-amber-700'], failed: ['Failed', 'bg-red-50 text-red-600'], cancelled: ['Cancelled', 'bg-slate-100 text-slate-600'], expired: ['Not completed', 'bg-slate-100 text-slate-500'], duplicate: ['Duplicate', 'bg-purple-50 text-purple-700'], refunded: ['Refunded', 'bg-blue-50 text-blue-700'] };
  const pill = st => { const [l, c] = STATUS[st] || [st, 'bg-slate-100 text-slate-600']; return `<span class="px-2 py-0.5 rounded-full text-[10px] font-black ${c}">${esc(l)}</span>`; };
  function paintPay() {
    const el = box.querySelector('#pg-pay');
    if (!el) return;
    if (!rp) { const [from, to] = range('month'); rp = { from, to, data: null, loading: false, error: '' }; loadPay(); }
    const d = rp.data, t = d && d.totals, a = d && d.attention;
    const tile = (n, l, sub, tone) => `<div class="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><p class="text-[10px] font-black uppercase tracking-widest text-slate-400">${l}</p><p class="text-lg font-black ${tone || 'text-slate-800'}">${n}</p>${sub ? `<p class="text-[10px] text-slate-400">${sub}</p>` : ''}</div>`;
    const flags = !a ? [] : [
      a.waiting.length ? `${a.waiting.length} payment${a.waiting.length === 1 ? ' has' : 's have'} been waiting for more than 20 minutes (${a.waiting.map(x => esc(x.tran_id)).join(', ')}). Press “Check now”.` : '',
      a.unsettled.length ? `Paid in the payment record but not marked paid on the application: ${a.unsettled.map(esc).join(', ')}.` : '',
      a.duplicates.length ? `${a.duplicates.length} duplicate payment${a.duplicates.length === 1 ? '' : 's'} (the application was already paid): ${a.duplicates.map(x => esc(x.tran_id)).join(', ')}. These need a refund from the SSLCommerz panel.` : '',
      a.unknown.length ? `SSLCommerz reported ${a.unknown.length} transaction${a.unknown.length === 1 ? '' : 's'} we have no record of: ${a.unknown.map(esc).join(', ')}.` : '',
      ...a.events.filter(e => e.kind !== 'duplicate').map(e => `${when(e.at)}: ${e.kind === 'hold' ? 'a payment was held because the gateway marked it risky' : 'a payment did not match what we asked for'} (${esc(e.tran_id)}).`),
    ].filter(Boolean);
    el.innerHTML = `
      <div class="${card} space-y-4">
        <div>
          <h4 class="text-sm font-black text-slate-800">Payments</h4>
          <p class="text-xs text-slate-500 mt-1">Every application fee paid through SSLCommerz. The portal also checks every unfinished payment with SSLCommerz by itself every 2 minutes, so a payment is not missed even if the applicant closed the page.</p>
        </div>
        <div class="flex flex-wrap items-end gap-2">
          ${[['today', 'Today'], ['month', 'This month'], ['last', 'Last month']].map(([k, n]) => `<button type="button" data-pg="prange-${k}" class="px-3 py-2 rounded-lg border border-slate-200 text-[11px] font-black text-slate-600 bg-slate-50">${n}</button>`).join('')}
          <div><label class="${label}" for="pp-from">From</label><input id="pp-from" type="date" class="${field} !py-2" value="${esc(rp.from)}"></div>
          <div><label class="${label}" for="pp-to">To</label><input id="pp-to" type="date" class="${field} !py-2" value="${esc(rp.to)}"></div>
          <button type="button" data-pg="pshow" class="px-4 py-2.5 rounded-lg bg-blue-600 text-white text-[11px] font-black uppercase tracking-widest">Show</button>
          <button type="button" data-pg="pcheck" class="px-4 py-2.5 rounded-lg bg-amber-500 text-white text-[11px] font-black uppercase tracking-widest" ${busy ? 'disabled' : ''}>Check now</button>
        </div>
        ${rp.loading ? '<p class="py-6 text-center text-xs font-bold text-slate-400">Loading…</p>' : rp.error ? `<p class="py-4 text-sm font-bold text-red-600">${esc(rp.error)}</p>` : !d ? '' : `
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          ${tile(money(t.paid.amount), 'Received', t.paid.count + ' paid', 'text-emerald-700')}${tile(t.pending.count, 'Waiting', money(t.pending.amount), t.pending.count ? 'text-amber-600' : '')}${tile(t.failed.count + t.cancelled.count + t.expired.count, 'Not completed', 'failed, cancelled or left')}${tile(t.duplicate.count, 'Duplicates', money(t.duplicate.amount), t.duplicate.count ? 'text-purple-700' : '')}
        </div>
        ${flags.length ? `<div class="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 space-y-1">${flags.map(f => `<p class="text-xs font-bold text-amber-800">${f}</p>`).join('')}</div>` : '<p class="text-xs font-bold text-emerald-700">Everything is matched. No payment needs a look.</p>'}
        ${d.truncated ? '<p class="text-[11px] font-bold text-amber-700">More than 2,000 payments in this range. Narrow the dates for exact totals.</p>' : ''}
        ${d.rows.length ? `
        <div class="flex items-center justify-between gap-2"><p class="text-[11px] font-black text-slate-600">${d.rows.length} payment attempt${d.rows.length === 1 ? '' : 's'}</p><button type="button" data-pg="pcsv" class="px-3 py-1.5 rounded-lg border border-slate-200 text-[11px] font-black text-slate-600 bg-slate-50">Download CSV</button></div>
        <div class="max-md:hidden overflow-x-auto rounded-xl border border-slate-100">
          <table class="w-full text-xs"><thead class="bg-slate-50 text-[10px] uppercase tracking-widest text-slate-400"><tr>${['Time', 'Applicant', 'Post', 'Amount', 'Transaction', 'Bank ref', 'Status'].map(c => `<th class="text-left px-3 py-2 font-black">${c}</th>`).join('')}</tr></thead>
            <tbody class="divide-y divide-slate-100">${d.rows.map(r => `<tr><td class="px-3 py-2 whitespace-nowrap text-slate-500">${esc(when(r.created_at))}</td><td class="px-3 py-2"><b class="text-slate-800">${esc(r.name || '—')}</b><br><span class="font-mono text-slate-500">${esc(r.phone)}</span></td><td class="px-3 py-2 text-slate-600">${esc(r.circular || '—')}</td><td class="px-3 py-2 font-bold text-slate-800">${money(r.amount)}</td><td class="px-3 py-2 font-mono text-[11px] text-slate-600">${esc(r.tran_id)}</td><td class="px-3 py-2 font-mono text-[11px] text-slate-600">${esc(r.bank_tran_id || '—')}</td><td class="px-3 py-2">${pill(r.status)}${r.mode === 'sandbox' ? ' <span class="text-[9px] font-black text-slate-400">TEST</span>' : ''}</td></tr>`).join('')}</tbody></table>
        </div>
        <div class="md:hidden space-y-2">${d.rows.map(r => `<div class="rounded-xl border border-slate-200 p-3"><div class="flex items-start justify-between gap-2"><div class="min-w-0"><p class="text-sm font-black text-slate-800 truncate">${esc(r.name || '—')}</p><p class="text-[11px] text-slate-500 truncate">${esc(r.circular || '—')}</p></div>${pill(r.status)}</div><p class="mt-1 text-sm font-black text-slate-800">${money(r.amount)}${r.mode === 'sandbox' ? ' <span class="text-[9px] font-black text-slate-400">TEST</span>' : ''}</p><p class="font-mono text-[11px] text-slate-500 break-all">${esc(r.tran_id)}${r.bank_tran_id ? ' · ' + esc(r.bank_tran_id) : ''}</p><p class="mt-1 text-[11px] text-slate-400">${esc(when(r.created_at))} · ${esc(r.phone)}</p></div>`).join('')}</div>` : '<p class="py-6 text-center text-xs font-bold text-slate-400">No payments in this period.</p>'}`}
      </div>`;
  }
  async function loadPay() {
    rp.loading = true; rp.error = ''; paintPay();
    try {
      const r = await ctx.call('getPaymentReport', ctx.me(), { from: rp.from, to: rp.to });
      if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not load the payments.');
      rp.data = r;
    } catch (e) { rp.data = null; rp.error = (e && e.message) || 'Could not load the payments.'; }
    rp.loading = false; paintPay();
  }
  function payCsv() {
    const rows = (rp && rp.data && rp.data.rows) || [];
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const csv = '\uFEFF' + [['Time', 'Applicant', 'Mobile', 'Post', 'Reference', 'Amount', 'Status', 'Transaction', 'Bank reference', 'Card or wallet', 'Paid at', 'Mode'].join(','), ...rows.map(r => [when(r.created_at), r.name, "'" + r.phone, r.circular, r.ref, r.amount, r.status, r.tran_id, r.bank_tran_id, r.card_brand, r.paid_at ? when(r.paid_at) : '', r.mode].map(q).join(','))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `payments-${rp.from}_to_${rp.to}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
  }

  const val = id => { const e = box.querySelector('#' + id); return e ? e.value : ''; };
  const read = () => ({ mode: s.mode, enabled: s.enabled, storeId: val('pg-id'), storePasswd: val('pg-pw'), productName: val('pg-prod'), supportPhone: val('pg-phone'), chargePercent: val('pg-charge'), methods: val('pg-methods'), refundText: val('pg-refund') });
  // keep what is typed when the screen is drawn again (mode and switch buttons)
  const keepTyped = () => { const d = read(); s = { ...s, storeId: d.storeId, productName: d.productName, supportPhone: d.supportPhone, chargePercent: d.chargePercent, methods: d.methods, refundText: d.refundText }; return d.storePasswd; };

  async function onClick(e) {
    const c = e.target.closest('[data-copy]');
    if (c) { try { await navigator.clipboard.writeText(c.dataset.copy); ctx.toast('Copied'); } catch (_) { ctx.toast('Select the address and copy it', 'error'); } return; }
    const b = e.target.closest('[data-pg]');
    if (!b || busy) return;
    const k = b.dataset.pg;
    if (k.startsWith('prange-')) { const [f, tt] = range(k.slice(7)); rp.from = f; rp.to = tt; loadPay(); return; }
    if (k === 'pshow') { rp.from = val('pp-from') || rp.from; rp.to = val('pp-to') || rp.to; loadPay(); return; }
    if (k === 'pcsv') { payCsv(); return; }
    if (k === 'pcheck') {
      busy = true; ctx.toast('Checking with SSLCommerz…');
      try {
        const r = await ctx.call('runPaymentCheck', ctx.me());
        if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not check.');
        ctx.toast(r.checked ? `Checked ${r.checked}: ${r.paid} paid, ${r.still} still open${r.unreachable ? ', ' + r.unreachable + ' could not be reached' : ''}` : 'Nothing is waiting.');
      } catch (err) { ctx.toast((err && err.message) || 'Could not check', 'error'); }
      busy = false; loadPay(); return;
    }
    if (k === 'mode-sandbox' || k === 'mode-live' || k === 'on') {
      const pw = keepTyped();
      if (k === 'on') s.enabled = !s.enabled; else s.mode = k === 'mode-live' ? 'live' : 'sandbox';
      result = null; draw();
      if (pw) { const el = box.querySelector('#pg-pw'); if (el) el.value = pw; }
      return;
    }
    busy = true;
    try {
      if (k === 'save') {
        if (s.mode === 'live' && s.enabled && !window.confirm('Live mode takes real money from applicants. Save?')) { busy = false; return; }
        const r = await ctx.call('savePaymentGateway', ctx.me(), read());
        if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not save.');
        s = r.settings; result = { ok: true, text: 'Saved.' }; ctx.toast('Payment gateway saved'); draw();
      } else if (k === 'test') {
        result = { ok: true, text: 'Testing…' }; keepTyped(); draw();
        const r = await ctx.call('testPaymentGateway', ctx.me());
        result = r && r.result === 'success' ? { ok: true, text: 'Connected. SSLCommerz accepted the Store ID and password (' + (r.mode === 'live' ? 'live' : 'sandbox') + ').' } : { ok: false, text: (r && r.message) || 'The test failed.' };
        draw();
      }
    } catch (err) {
      result = { ok: false, text: (err && err.message) || 'Something went wrong' }; draw();
    }
    busy = false;
  }

  async function mount(el, c) {
    ctx = c; box = el; result = null;
    box.innerHTML = '<p class="py-10 text-center text-xs font-bold text-slate-400">Loading…</p>';
    if (!box.dataset.pgWired) { box.dataset.pgWired = '1'; box.addEventListener('click', onClick); }
    try {
      const r = await ctx.call('getPaymentGateway', ctx.me());
      if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Only the Super Admin can open this.');
      s = r.settings; urls = r.urls;
      draw();
    } catch (err) {
      box.innerHTML = `<p class="py-16 text-center text-sm font-bold text-red-600">${esc((err && err.message) || 'Could not load.')}</p>`;
    }
  }

  window.CCPCPayGateway = { mount };
})();
