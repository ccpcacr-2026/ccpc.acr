/* Administration > People & access > Payment Gateway (Super Admin only).
   SSLCommerz setup for the HR application fee: Store ID and password (the password is write-only), mode, what the applicant sees,
   the addresses to give SSLCommerz, and a connection test. Saved by the server (app/api/exec/route.js: getPaymentGateway /
   savePaymentGateway / testPaymentGateway), which refuses everyone else and never sends the password back. */
(function () {
  'use strict';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let ctx = null, box = null, s = null, urls = null, busy = false, result = null;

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
