/* Administration > People & access > SMS Gateway (Super Admin only).
   The one place the SMS service is set up. Everything that sends a text message (password reset codes, applicant codes)
   uses it, and Admission's SMS reads the same setting.
   Saved by the server (app/api/exec/route.js: getSmsGateway / saveSmsGateway / testSmsGateway), which refuses everyone else. */
(function () {
  'use strict';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let ctx = null, box = null, s = null, busy = false;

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
    </div>`;
  }

  const val = id => { const e = box.querySelector('#' + id); return e ? e.value : ''; };

  const readLimits = () => Object.fromEntries(['userPerMinute', 'userPerHour', 'portalPerMinute', 'portalPerHour'].map(k => [k, val('sg-' + k)]));

  async function onClick(e) {
    const b = e.target.closest('[data-sg]');
    if (!b || busy) return;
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
          phoneFormat: val('sg-format'), successMatch: val('sg-ok'), resetTemplate: val('sg-reset'), limits: readLimits(),
        });
        if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not save.');
        s = { ...s, url: val('sg-url').trim(), method: val('sg-method'), bodyTemplate: val('sg-body'), phoneFormat: val('sg-format'), successMatch: val('sg-ok').trim(), resetTemplate: val('sg-reset'), limits: readLimits() };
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
